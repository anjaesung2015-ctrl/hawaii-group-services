const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const express = require('express');
const cookieParser = require('cookie-parser');
const Database = require('better-sqlite3');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const createReportRoutes = require('../report-simple');
const { loadApp } = require('./apphost');

// 일일보고 사진 — 매니저가 보고에 붙인다 (선택). 사장님은 보기만.
const SECRET = 'test-secret';
const TODAY = '2026-12-01', YDAY = '2026-11-30', OLD = '2026-11-28';
const JOBS = [
  { key: '피트-매니저', site: '피트니스', role: '매니저', label_ko: 'a', label_mn: 'a', tasks: [] },
  { key: '피트-리셉션', site: '피트니스', role: '리셉션', label_ko: 'b', label_mn: 'b', tasks: [] },
  { key: '센터-매니저', site: '센터', role: '매니저', label_ko: 'c', label_mn: 'c', tasks: [] },
  { key: '총매니저', site: '전체', role: '총매니저', label_ko: 'd', label_mn: 'd', tasks: [] },
];
const JPEG = 'data:image/jpeg;base64,' + Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]).toString('base64');

function makeServer() {
  const sent = [];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dphoto-'));
  const db = new Database(':memory:');
  db.exec(`CREATE TABLE report_users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, pin_hash TEXT NOT NULL, is_active INTEGER DEFAULT 1)`);
  for (const n of ['바트', '미가', '구엔', '총']) db.prepare("INSERT INTO report_users (name, pin_hash) VALUES (?,?)").run(n, bcrypt.hashSync('x', 4));
  const app = express();
  app.use(express.json({ limit: '8mb' }));
  app.use(cookieParser());
  app.use('/api/report', createReportRoutes(db, { secret: SECRET, bossPw: 'b', today: () => TODAY, jobs: JOBS, photoDir: dir,
    clock: () => '21:05', notify: async (id, text) => { sent.push(text); return true; } }));
  db.prepare("UPDATE report_users SET job='피트-매니저' WHERE id=1").run();
  db.prepare("UPDATE report_users SET job='피트-리셉션' WHERE id=2").run();
  db.prepare("UPDATE report_users SET job='센터-매니저' WHERE id=3").run();
  db.prepare("UPDATE report_users SET job='총매니저' WHERE id=4").run();
  const server = app.listen(0);
  return { db, dir, sent, server, base: `http://127.0.0.1:${server.address().port}/api/report` };
}
const as = (id) => 'report_sess=' + jwt.sign({ staff_id: id, name: 'x', isBoss: false }, SECRET, { expiresIn: '1d' });
const boss = () => 'report_sess=' + jwt.sign({ isBoss: true }, SECRET, { expiresIn: '1d' });
const req = (base, method, q, c, body) => fetch(`${base}${q}`, { method, headers: { 'Content-Type': 'application/json', cookie: c }, body: body ? JSON.stringify(body) : undefined });
const FIT = () => as(1), REC = () => as(2), CEN = () => as(3), GM = () => as(4);

test('매니저가 사진을 올리면 보고에 붙고, 사장님·자기 사업장만 본다', async () => {
  const { server, base, dir } = makeServer();
  try {
    const r = await req(base, 'POST', '/daily/photo', FIT(), { date: TODAY, data: JPEG });
    assert.strictEqual(r.status, 200);
    const { id, at } = await r.json();
    assert.strictEqual(at, '21:05');
    assert.ok(fs.existsSync(path.join(dir, 'daily', TODAY, `${id}.jpg`)));

    const b = await (await req(base, 'GET', `/daily?date=${TODAY}`, boss())).json();
    assert.deepStrictEqual(b.sites.find(s => s.site === '피트니스').photos, [{ id, at: '21:05' }]);
    assert.deepStrictEqual(b.sites.find(s => s.site === '센터').photos, []);

    assert.strictEqual((await req(base, 'GET', `/daily/photo/${id}`, boss())).status, 200);
    assert.strictEqual((await req(base, 'GET', `/daily/photo/${id}`, FIT())).status, 200);
    assert.strictEqual((await req(base, 'GET', `/daily/photo/${id}`, CEN())).status, 403);   // 다른 사업장
    assert.strictEqual((await req(base, 'GET', `/daily/photo/${id}`, REC())).status, 403);   // 매니저 아님
  } finally { server.close(); }
});

test('사장님·일반 직원은 못 올리고, 지난 날짜·5장 넘게·jpeg 아닌 건 거절', async () => {
  const { server, base } = makeServer();
  try {
    assert.strictEqual((await req(base, 'POST', '/daily/photo', boss(), { date: TODAY, data: JPEG })).status, 403);
    assert.strictEqual((await req(base, 'POST', '/daily/photo', REC(), { date: TODAY, data: JPEG })).status, 403);
    assert.strictEqual((await req(base, 'POST', '/daily/photo', FIT(), { date: OLD, data: JPEG })).status, 403);
    assert.strictEqual((await req(base, 'POST', '/daily/photo', FIT(), { date: YDAY, data: JPEG })).status, 200);   // 어제 것은 된다
    assert.strictEqual((await req(base, 'POST', '/daily/photo', FIT(), { date: TODAY, data: 'data:image/png;base64,AAAA' })).status, 400);
    for (let i = 0; i < 5; i++) assert.strictEqual((await req(base, 'POST', '/daily/photo', FIT(), { date: TODAY, data: JPEG })).status, 200);
    const r = await req(base, 'POST', '/daily/photo', FIT(), { date: TODAY, data: JPEG });
    assert.strictEqual(r.status, 400);
    assert.strictEqual((await r.json()).error, 'too_many');
  } finally { server.close(); }
});

test('사진 지우기는 그 사업장 매니저만, 파일도 지워진다', async () => {
  const { server, base, dir } = makeServer();
  try {
    const { id } = await (await req(base, 'POST', '/daily/photo', FIT(), { date: TODAY, data: JPEG })).json();
    assert.strictEqual((await req(base, 'DELETE', `/daily/photo/${id}`, boss())).status, 403);
    assert.strictEqual((await req(base, 'DELETE', `/daily/photo/${id}`, CEN())).status, 403);
    assert.strictEqual((await req(base, 'DELETE', `/daily/photo/${id}`, FIT())).status, 200);
    assert.ok(!fs.existsSync(path.join(dir, 'daily', TODAY, `${id}.jpg`)));
    assert.strictEqual((await req(base, 'GET', `/daily/photo/${id}`, boss())).status, 404);
  } finally { server.close(); }
});

test('사진 없이도 보고 제출되고, 사진이 있으면 알림에 장수가 붙는다', async () => {
  const { server, base, sent } = makeServer();
  try {
    assert.strictEqual((await req(base, 'PUT', '/daily', CEN(), { date: TODAY, cash: 1000 })).status, 200);
    assert.ok(!sent[0].includes('📷'));
    await req(base, 'POST', '/daily/photo', FIT(), { date: TODAY, data: JPEG });
    await req(base, 'POST', '/daily/photo', FIT(), { date: TODAY, data: JPEG });
    assert.strictEqual((await req(base, 'PUT', '/daily', FIT(), { date: TODAY, cash: 1000 })).status, 200);
    assert.ok(sent[1].includes('📷 사진 2장'));
  } finally { server.close(); }
});

test('화면: 매니저는 추가 버튼·지우기, 사장님은 사진만, 사진 없으면 사장님 화면엔 안 나온다', () => {
  const ctx = loadApp();
  const block = vm.runInContext('repPhotoBlock', ctx);
  const pics = [{ id: 7, at: '21:05' }];
  const m = block('피트니스', pics, true);
  assert.ok(m.includes('class="repCam"'));
  assert.ok(m.includes('data-dph="7"'));
  assert.ok(m.includes('/daily/photo/7'));
  const b = block('피트니스', pics, false);
  assert.ok(!b.includes('repCam'));
  assert.ok(!b.includes('data-dph'));
  assert.ok(b.includes('/daily/photo/7'));
  assert.strictEqual(block('피트니스', [], false), '');
  const full = block('피트니스', [1, 2, 3, 4, 5].map(id => ({ id, at: '09:00' })), true);
  assert.ok(!full.includes('repCam'));   // 5장 차면 추가 버튼 없음
});

test('총매니저는 두 사업장 모두 사진을 올리고 지운다 (사업장을 골라야 함)', async () => {
  const { server, base } = makeServer();
  try {
    assert.strictEqual((await req(base, 'POST', '/daily/photo', GM(), { date: TODAY, data: JPEG })).status, 400);   // 사업장 안 고름
    const a = await (await req(base, 'POST', '/daily/photo', GM(), { date: TODAY, data: JPEG, site: '센터' })).json();
    assert.strictEqual((await req(base, 'POST', '/daily/photo', GM(), { date: TODAY, data: JPEG, site: '피트니스' })).status, 200);
    const g = await (await req(base, 'GET', `/daily?date=${TODAY}`, GM())).json();
    assert.deepStrictEqual(g.photoable, ['피트니스', '센터']);
    assert.deepStrictEqual(g.editable, []);   // 보고 글은 여전히 보기만
    assert.strictEqual(g.sites.find(s => s.site === '센터').photos.length, 1);
    // 사업장 매니저는 자기 사업장만, 사장님은 못 올림
    const f = await (await req(base, 'GET', `/daily?date=${TODAY}`, FIT())).json();
    assert.deepStrictEqual(f.photoable, ['피트니스']);
    assert.deepStrictEqual((await (await req(base, 'GET', `/daily?date=${TODAY}`, boss())).json()).photoable, []);
    assert.strictEqual((await req(base, 'POST', '/daily/photo', FIT(), { date: TODAY, data: JPEG, site: '센터' })).status, 200);   // site 무시하고 자기 사업장
    assert.strictEqual((await (await req(base, 'GET', `/daily?date=${TODAY}`, boss())).json()).sites.find(s => s.site === '센터').photos.length, 1);
    assert.strictEqual((await req(base, 'DELETE', `/daily/photo/${a.id}`, GM())).status, 200);
    assert.deepStrictEqual((await (await req(base, 'GET', `/daily?date=${OLD}`, GM())).json()).photoable, []);
  } finally { server.close(); }
});
