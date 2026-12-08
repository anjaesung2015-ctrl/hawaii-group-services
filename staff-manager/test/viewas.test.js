const test = require('node:test');
const assert = require('node:assert');
const Database = require('better-sqlite3');

// 직원 화면으로 보기 — 대표가 직원 세션(보기만)으로 들어갔다가 돌아온다 (2026-12-08)
test('view-as: 대표만, 직원으로 보기는 GET만, 돌아가면 대표 세션', async () => {
  const express = require('express');
  const cookieParser = require('cookie-parser');
  const jwt = require('jsonwebtoken');
  const db = new Database(':memory:');
  db.exec(`CREATE TABLE report_users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, pin_hash TEXT NOT NULL, is_active INTEGER DEFAULT 1)`);
  const app = express(); app.use(express.json()); app.use(cookieParser());
  app.use('/api/report', require('../report-simple')(db, { secret: 's', bossPw: 'b', today: () => '2026-12-08' }));
  let attHit = 0;
  app.post('/api/report/attendance/check', (req, res) => { attHit++; res.json({ ok: true }); });   // 뒤에 붙는 라우터도 막히는지
  const add = (n, job) => db.prepare("INSERT INTO report_users (name, pin_hash, role, job) VALUES (?,?,'staff',?)").run(n, 'x', job).lastInsertRowid;
  const gm = add('미가', '총매니저'), rec = add('가나', '피트-리셉션');
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api/report`;
  const call = (m, q, c, b) => fetch(base + q, { method: m, headers: { 'Content-Type': 'application/json', cookie: c }, body: b ? JSON.stringify(b) : undefined });
  const cookieOf = r => 'report_sess=' + /report_sess=([^;]+)/.exec(r.headers.get('set-cookie'))[1];
  try {
    const B = 'report_sess=' + jwt.sign({ isBoss: true, staff_id: 6 }, 's');
    const R = 'report_sess=' + jwt.sign({ staff_id: rec, name: '가나', isBoss: false }, 's');
    assert.strictEqual((await call('POST', '/view-as', R, { staff_id: gm })).status, 403);   // 직원은 못 씀
    assert.strictEqual((await call('POST', '/view-as', B, { staff_id: 9999 })).status, 404);
    const r = await call('POST', '/view-as', B, { staff_id: gm });
    assert.strictEqual(r.status, 200);
    const V = cookieOf(r);
    const me = await (await call('GET', '/me', V)).json();
    assert.strictEqual(me.isBoss, false);
    assert.strictEqual(me.staff_id, gm);
    assert.strictEqual(me.manager_site, '전체');
    assert.strictEqual(me.view_as, true);
    assert.strictEqual((await call('GET', '/items?period=today&date=2026-12-08', V)).status, 200);
    assert.strictEqual((await call('POST', '/items', V, { period: 'today', item_date: '2026-12-08', title: 'x' })).status, 403);
    assert.strictEqual((await call('POST', '/gm-daily', V, { date: '2026-12-08', done: 'x' })).status, 403);
    assert.strictEqual((await call('POST', '/attendance/check', V, {})).status, 403);
    assert.strictEqual(attHit, 0);
    assert.strictEqual((await call('POST', '/view-as', V, { staff_id: rec })).status, 403);   // 보기 중에 또 못 들어감
    const x = await call('POST', '/view-as/exit', V);
    assert.strictEqual(x.status, 200);
    const back = await (await call('GET', '/me', cookieOf(x))).json();
    assert.strictEqual(back.isBoss, true);
    assert.strictEqual((await call('POST', '/view-as/exit', B)).status, 400);
    assert.strictEqual((await call('POST', '/items', R, { period: 'today', item_date: '2026-12-08', title: '직원 본인은 그대로' })).status, 200);
  } finally { server.close(); }
});

test('as-ctx: 대표가 고른 직원의 탭 정보 (매니저·트레이너·일반 직원)', async () => {
  const express = require('express');
  const cookieParser = require('cookie-parser');
  const jwt = require('jsonwebtoken');
  const db = new Database(':memory:');
  db.exec(`CREATE TABLE report_users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, pin_hash TEXT NOT NULL, is_active INTEGER DEFAULT 1)`);
  const app = express(); app.use(express.json()); app.use(cookieParser());
  app.use('/api/report', require('../report-simple')(db, { secret: 's', bossPw: 'b', today: () => '2026-12-08' }));
  const add = (n, job) => db.prepare("INSERT INTO report_users (name, pin_hash, role, job) VALUES (?,?,'staff',?)").run(n, 'x', job).lastInsertRowid;
  const gm = add('미가', '총매니저'), rec = add('가나', '피트-리셉션'), mgr = add('구엔', '피트-매니저');
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api/report`;
  const get = (q, c) => fetch(base + q, { headers: { cookie: c } });
  try {
    const B = 'report_sess=' + jwt.sign({ isBoss: true, staff_id: 6 }, 's');
    const R = 'report_sess=' + jwt.sign({ staff_id: rec, name: '가나', isBoss: false }, 's');
    const ctx = async id => (await get('/as-ctx?staff_id=' + id, B)).json();
    assert.strictEqual((await ctx(gm)).manager_site, '전체');
    assert.strictEqual((await ctx(mgr)).manager_site, '피트니스');
    const r = await ctx(rec);
    assert.strictEqual(r.manager_site, null);
    assert.strictEqual(r.tkpi, null);
    assert.strictEqual((await get('/as-ctx?staff_id=' + rec, R)).status, 403);
    assert.strictEqual((await get('/as-ctx?staff_id=9999', B)).status, 404);
  } finally { server.close(); }
});
