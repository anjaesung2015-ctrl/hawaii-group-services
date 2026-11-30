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
const createReportRoutes = require('../report-simple');
const { loadApp } = require('./apphost');

// 모든 직원이 자기 할 일(오늘)에 보고 사진을 붙인다 — 선택, 완료 처리 안 함
const SECRET = 'test-secret';
const TUE = '2026-12-01';
const JPEG = 'data:image/jpeg;base64,' + Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2]).toString('base64');

function makeServer() {
  const db = new Database(':memory:');
  db.exec(`CREATE TABLE report_users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, pin_hash TEXT NOT NULL, is_active INTEGER DEFAULT 1)`);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'allphoto-'));
  const app = express();
  app.use(express.json({ limit: '8mb' }));
  app.use(cookieParser());
  app.use('/api/report', createReportRoutes(db, { secret: SECRET, bossPw: 'b', today: () => TUE, photoDir: dir, clock: () => '14:00' }));
  const add = (n, job) => db.prepare("INSERT INTO report_users (name, pin_hash, role, job) VALUES (?,?, 'staff', ?)").run(n, 'x', job).lastInsertRowid;
  const ids = { 바트: add('바트', '피트-청소'), 코치: add('코치', null) };
  const server = app.listen(0);
  return { db, ids, server, base: `http://127.0.0.1:${server.address().port}/api/report` };
}
const as = (id) => 'report_sess=' + jwt.sign({ staff_id: id, name: 'x', isBoss: false }, SECRET, { expiresIn: '1d' });
const boss = () => 'report_sess=' + jwt.sign({ isBoss: true }, SECRET, { expiresIn: '1d' });
const req = (base, method, q, c, body) => fetch(`${base}${q}`, { method, headers: { 'Content-Type': 'application/json', cookie: c }, body: body ? JSON.stringify(body) : undefined });

test('직무 없는 직원도 자기가 적은 오늘 할 일에 사진을 붙이고, 대표가 본다', async () => {
  const { server, base, ids } = makeServer();
  try {
    const c = as(ids.코치);
    const { id } = await (await req(base, 'POST', '/items', c, { period: 'today', item_date: TUE, title: '레슨 3명' })).json();
    const r = await req(base, 'POST', `/items/${id}/photo`, c, { data: JPEG });
    assert.strictEqual(r.status, 200);
    const pid = (await r.json()).id;
    const mine = (await (await req(base, 'GET', `/items?period=today&date=${TUE}`, c)).json()).find(i => i.id === id);
    assert.strictEqual(mine.done, 0);
    assert.deepStrictEqual(mine.photos.map(p => p.id), [pid]);
    assert.strictEqual((await req(base, 'GET', `/photo/${pid}`, boss())).status, 200);
    assert.strictEqual((await req(base, 'GET', `/photo/${pid}`, as(ids.바트))).status, 403);   // 다른 직원은 못 봄
  } finally { server.close(); }
});

test('남의 할 일·내일 할 일·주간 메모엔 못 붙인다', async () => {
  const { server, base, ids } = makeServer();
  try {
    const c = as(ids.코치);
    const t1 = (await (await req(base, 'POST', '/items', c, { period: 'today', item_date: TUE, title: 'a' })).json()).id;
    assert.strictEqual((await req(base, 'POST', `/items/${t1}/photo`, as(ids.바트), { data: JPEG })).status, 403);
    const tm = (await (await req(base, 'POST', '/items', c, { period: 'tomorrow', item_date: '2026-12-02', title: 'b' })).json()).id;
    assert.strictEqual((await req(base, 'POST', `/items/${tm}/photo`, c, { data: JPEG })).status, 403);
    const wk = (await (await req(base, 'POST', '/items', c, { period: 'week', item_date: '2026-11-30', memo: 'c' })).json()).id;
    assert.notStrictEqual((await req(base, 'POST', `/items/${wk}/photo`, c, { data: JPEG })).status, 200);
  } finally { server.close(); }
});

test('화면: 일반 줄은 오늘 것에만 사진 버튼(갤러리 OK), 대표·지난 날짜엔 버튼 없음', () => {
  const ctx = loadApp();
  const today = vm.runInContext('kst', ctx)(0);
  const block = vm.runInContext('photoBlock', ctx);
  ctx.state.isBoss = false;
  const h = block({ id: 1, item_date: today }, false);
  assert.ok(h.includes('class="camIn"'));
  assert.ok(h.includes('data-gal="1"'));
  assert.ok(!h.includes('capture='));
  assert.strictEqual(block({ id: 1, item_date: '2000-01-01' }, false), '');
  assert.strictEqual(block({ id: 1, item_date: today }, true), '');
  ctx.state.isBoss = true;
  assert.strictEqual(block({ id: 1, item_date: today }, false), '');
  assert.ok(block({ id: 1, item_date: today, photos: [{ id: 9, at: '14:00' }] }, false).includes('/photo/9'));
  // 오픈 인증 줄은 그대로 카메라 전용
  ctx.state.isBoss = false;
  assert.ok(block({ id: 2, item_date: today, tpl_photo: 'open' }, false).includes('capture="environment"'));
});
