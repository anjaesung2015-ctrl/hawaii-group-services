// 부가세 · 직원 근태 · 추가 근무 (dailyextra.js, 2026-12-23)
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm');
const express = require('express');
const cookieParser = require('cookie-parser');
const Database = require('better-sqlite3');
const jwt = require('jsonwebtoken');
const createReportRoutes = require('../report-simple');
const { loadApp } = require('./apphost');

const SECRET = 'test-secret', D = '2026-12-23', Y = '2026-12-22', OLD = '2026-12-21';
const JPEG = 'data:image/jpeg;base64,' + Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2]).toString('base64');
const tok = o => 'report_sess=' + jwt.sign(o, SECRET, { expiresIn: '1d' });
const as = id => tok({ staff_id: id, name: 'x', isBoss: false });
const B = tok({ isBoss: true }), GUEN = as(1), GANA = as(2), TUL = as(3), INH = as(4), MIGA = as(5);

async function run(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dx-')), sent = [];
  const db = new Database(':memory:');
  db.exec('CREATE TABLE report_users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, pin_hash TEXT NOT NULL, is_active INTEGER DEFAULT 1)');
  for (const n of ['구엔', '가나', 'Tulgaa', '잉해', '미가']) db.prepare("INSERT INTO report_users (name, pin_hash) VALUES (?, 'x')").run(n);
  const app = express(); app.use(express.json({ limit: '8mb' })); app.use(cookieParser());
  app.use('/r', createReportRoutes(db, { secret: SECRET, bossPw: 'b', today: () => D, photoDir: dir, photoAlertMs: 5, clock: () => '21:05', translate: async t => t,
    notify: async (to, text) => { sent.push(text); return true; } }));
  ['피트-매니저', '피트-리셉션', '센터-매니저', '센터-청소', '총매니저'].forEach((j, i) => db.prepare('UPDATE report_users SET job=? WHERE id=?').run(j, i + 1));
  const server = app.listen(0);
  const call = (m, p, c, b) => fetch(`http://127.0.0.1:${server.address().port}/r${p}`, { method: m, headers: { 'Content-Type': 'application/json', cookie: c }, body: b ? JSON.stringify(b) : undefined });
  const view = async (c, d = D) => (await call('GET', '/daily-extra?date=' + d, c)).json();
  try { await fn({ db, dir, sent, call, view }); } finally { server.close(); fs.rmSync(dir, { recursive: true, force: true }); }
}
const g = (v, s) => v.groups.find(x => x.site === s);

test('부가세: 사업장 매니저만 오늘·어제, 월 합계, 비우면 지워짐, 대표는 보기만', () => run(async ({ call, view, sent }) => {
  const put = (c, site, date, amount) => call('PUT', '/daily-extra/vat', c, { site, date, amount }).then(r => r.status);
  assert.equal(await put(GUEN, '피트니스', D, '120,000'), 200);
  assert.equal(await put(GUEN, '피트니스', Y, 30000), 200);
  assert.equal(await put(GUEN, '피트니스', OLD, 1), 403);
  assert.equal(await put(GUEN, '센터', D, 1), 403);
  for (const c of [GANA, B]) assert.equal(await put(c, '피트니스', D, 1), 403);
  assert.equal(await put(TUL, '피트니스', D, 1), 403);
  assert.equal(await put(GUEN, '피트니스', D, '-5'), 400);
  assert.equal(await put(GUEN, '피트니스', D, 'abc'), 400);
  const v = g(await view(B), '피트니스').vat;
  assert.deepEqual([v.amount, v.month, v.edit], [120000, 150000, false]);
  assert.equal(await put(GUEN, '피트니스', D, ''), 200);
  assert.equal(g(await view(GUEN), '피트니스').vat.amount, null);
  assert.ok(sent.some(t => /부가세/.test(t)), '대표 알림');
}));

test('부가세: 총매니저(미가)는 피트니스·센터 둘 다 적고, 근태는 전처럼 매니저 묶음만', () => run(async ({ call, view }) => {
  const put = (c, site, date, amount) => call('PUT', '/daily-extra/vat', c, { site, date, amount }).then(r => r.status);
  assert.equal(await put(MIGA, '피트니스', D, 7000), 200);
  assert.equal(await put(MIGA, '센터', D, 8000), 200);
  assert.equal(await put(MIGA, '매니저', D, 1), 403);
  assert.equal(await put(MIGA, '센터', OLD, 1), 403);
  assert.equal(await put(TUL, '센터', D, 9000), 200, '센터 매니저도 고친다');
  const v = await view(MIGA);
  assert.deepEqual(['피트니스', '센터'].map(s => [g(v, s).vat.amount, g(v, s).vat.edit, g(v, s).att.edit]), [[7000, true, false], [9000, true, false]]);
  assert.equal((await call('POST', '/daily-extra/photo', MIGA, { kind: 'vat', site: '센터', date: D, data: JPEG })).status, 200);
}));

test('근태: 매니저는 자기 직원, 총매니저는 매니저를 적고, 직원·대표는 못 적는다', () => run(async ({ db, call, view }) => {
  const put = (c, site, rows, date = D) => call('PUT', '/daily-extra/att', c, { site, date, rows }).then(r => r.status);
  assert.equal(await put(GUEN, '피트니스', [{ staff_id: 2, status: 'late', ot: '1.5', reason: '행사 준비' }]), 200);
  assert.equal(await put(GUEN, '피트니스', [{ staff_id: 2, status: 'work', ot: '2' }], Y), 200);
  assert.equal(await put(GUEN, '피트니스', [{ staff_id: 2, status: 'work' }], OLD), 403);
  assert.equal(await put(GUEN, '피트니스', [{ staff_id: 4, status: 'work' }]), 403, '센터 직원');
  assert.equal(await put(GUEN, '피트니스', [{ staff_id: 1, status: 'work' }]), 403, '자기 자신');
  assert.equal(await put(GUEN, '매니저', [{ staff_id: 1, status: 'work' }]), 403);
  assert.equal(await put(GANA, '피트니스', [{ staff_id: 2, status: 'work' }]), 403);
  assert.equal(await put(B, '피트니스', [{ staff_id: 2, status: 'work' }]), 403);
  assert.equal(await put(MIGA, '피트니스', [{ staff_id: 2, status: 'work' }]), 403);
  assert.equal(await put(MIGA, '매니저', [{ staff_id: 1, status: 'work', ot: 1 }, { staff_id: 3, status: 'off' }, { staff_id: 5, status: 'late', ot: 2 }]), 200, '총매니저는 본인 것도');
  assert.equal(await put(GUEN, '피트니스', [{ staff_id: 5, status: 'work' }]), 403, '총매니저 근태는 본인만');
  for (const bad of [{ ot: 25 }, { ot: -1 }, { ot: 'x' }, { status: 'zz' }, { status: 'absent', ot: 1 }]) assert.equal(await put(GUEN, '피트니스', [{ staff_id: 2, ...bad }]), 400);
  assert.equal((await call('GET', '/daily-extra', GANA)).status, 403);
  assert.deepEqual((await view(TUL)).groups.map(x => x.site), ['센터']);
  const v = await view(B);
  assert.deepEqual(v.groups.map(x => x.site).sort(), ['매니저', '센터', '피트니스'].sort());
  assert.ok(v.groups.every(x => !x.att.edit));
  const p = g(v, '피트니스').att.people[0];
  assert.deepEqual([p.name, p.status, p.ot, p.reason, p.month], ['가나', 'late', 1.5, '행사 준비', { ot: 3.5, late: 1, absent: 0 }]);
  assert.deepEqual(g(v, '매니저').att.people.map(x => [x.name, x.status]), [['구엔', 'work'], ['Tulgaa', 'off'], ['미가', 'late']]);
  // 그만둬도 이번 달 기록은 보인다
  db.prepare('UPDATE report_users SET is_active=0 WHERE id=2').run();
  assert.equal(g(await view(B), '피트니스').att.people.find(x => x.id === 2).gone, true);
}));

test('사진: 부가세·근태 따로, 5장까지, 남의 사업장은 못 보고 못 지움', () => run(async ({ dir, call, view, sent }) => {
  const post = (c, kind, site, date = D, data = JPEG) => call('POST', '/daily-extra/photo', c, { kind, site, date, data });
  const id = (await (await post(GUEN, 'vat', '피트니스')).json()).id;
  assert.equal((await post(GUEN, 'att', '피트니스')).status, 200);
  assert.equal((await post(TUL, 'vat', '피트니스')).status, 403);
  assert.equal((await post(MIGA, 'att', '매니저')).status, 200);
  assert.equal((await post(GUEN, 'vat', '피트니스', OLD)).status, 403);
  assert.equal((await post(GUEN, 'vat', '피트니스', D, 'data:image/png;base64,AAAA')).status, 400);
  for (let i = 0; i < 4; i++) assert.equal((await post(GUEN, 'vat', '피트니스')).status, 200);
  assert.equal((await post(GUEN, 'vat', '피트니스')).status, 400);
  assert.equal(g(await view(B), '피트니스').vat.photos.length, 5);
  const url = '/daily-extra/photo/' + id;
  assert.equal((await call('GET', url, B)).status, 200);
  for (const c of [TUL, GANA, INH]) assert.equal((await call('GET', url, c)).status, 403);
  assert.equal((await call('DELETE', url, TUL)).status, 403);
  assert.equal((await call('DELETE', url, B)).status, 403);
  assert.equal((await call('DELETE', url, GUEN)).status, 200);
  assert.ok(!fs.existsSync(path.join(dir, 'extra', D, id + '.jpg')));
  await new Promise(r => setTimeout(r, 60));
  assert.ok(sent.some(t => /부가세/.test(t)));
}));

test('화면: 매니저는 입력칸(적다 만 값 유지), 대표는 보기만, 이름은 이스케이프, 한·몽 문구 짝', async () => {
  const ctx = loadApp();
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'dailyextra.js'), 'utf8'), ctx);
  const mk = edit => ({ date: D, groups: [{ site: '피트니스', vat: { amount: 5000, month: 9000, edit, photos: [{ id: 3, at: '21:05' }] },
    att: { edit, photos: [], people: [{ id: 2, name: '<b>가나', status: 'late', ot: 1.5, reason: '행사', month: { ot: 3.5, late: 1, absent: 0 } }] } }] });
  const draw = d => { ctx.__d = d; return vm.runInContext('dxCards(__d)', ctx); };
  const boss = draw(mk(false));
  assert.ok(!/<input|<select|data-dxsave|data-dxdel/.test(boss) && boss.includes('5,000') && boss.includes('9,000') && boss.includes('지각') && boss.includes('+1.5시간'));
  assert.ok(boss.includes('&lt;b&gt;가나') && !boss.includes('<b>가나'));
  vm.runInContext(`dxDraft['${D}|피트니스|2.ot'] = '4'`, ctx);
  const mgr = draw(mk(true));
  assert.ok(/data-dxk="2026-12-23\|피트니스\|2\.ot"[^>]*value="4"/.test(mgr) && /value="late" selected/.test(mgr) && mgr.includes('data-dxsave="vat"') && mgr.includes('dxCam'));
  assert.equal(vm.runInContext('JSON.stringify([Object.keys(DX_T.ko), Object.keys(DX_T.mn)].map(a => a.sort().join()).filter((x, i, a) => x !== a[0]))', ctx), '[]');
});
