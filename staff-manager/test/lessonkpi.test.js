const test = require('node:test');
const assert = require('node:assert');
const Database = require('better-sqlite3');

// 센터 레슨 KPI (2026-12-18): 센터-코치 본인 입력, 대표·총매니저·센터 매니저 보기, 피트니스 매니저는 못 봄
test('센터 레슨 KPI: 코치 입력, 보기 범위 분리', async () => {
  const express = require('express');
  const cookieParser = require('cookie-parser');
  const jwt = require('jsonwebtoken');
  const createReportRoutes = require('../report-simple');
  const db = new Database(':memory:');
  db.exec(`CREATE TABLE report_users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, pin_hash TEXT NOT NULL, is_active INTEGER DEFAULT 1)`);
  const app = express(); app.use(express.json()); app.use(cookieParser());
  app.use('/api/report', createReportRoutes(db, { secret: 's', bossPw: 'b', today: () => '2026-12-18' }));
  const add = (n, job) => db.prepare("INSERT INTO report_users (name, pin_hash, role, job) VALUES (?,?,'staff',?)").run(n, 'x', job).lastInsertRowid;
  const ids = { miga: add('미가', '총매니저'), tul: add('Tulgaa', '센터-매니저'), guen: add('구엔', '피트-매니저'),
    tr: add('후슬렝', '피트-트레이너'), co: add('적승', '센터-코치') };
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api/report`;
  const ck = (id, n, boss) => 'report_sess=' + jwt.sign(boss ? { isBoss: true, staff_id: 6 } : { staff_id: id, name: n, isBoss: false }, 's');
  const call = (m, q, c, b) => fetch(base + q, { method: m, headers: { 'Content-Type': 'application/json', cookie: c }, body: b ? JSON.stringify(b) : undefined });
  const get = async c => (await call('GET', '/trainer-kpi?month=2026-12', c)).json();
  try {
    const C = ck(ids.co, '적승');
    assert.strictEqual((await (await call('GET', '/me', C)).json()).tkpi, 'edit');
    // 코치는 레슨 항목만, PT 항목은 거절
    assert.strictEqual((await call('PUT', '/trainer-kpi', C, { month: '2026-12', items: [{ key: 'pt_members', target: 5 }] })).status, 400);
    const r = await call('PUT', '/trainer-kpi', C, { month: '2026-12', items: [
      { key: 'ls_members', target: 40, actual: 30 }, { key: 'ls_sales', target: '8,000,000', actual: '8,000,000' }, { key: 'ls_year', target: 300, actual: 150 }] });
    assert.strictEqual(r.status, 200);
    const card = (await r.json()).card;
    assert.strictEqual(card.kind, 'lesson');
    assert.strictEqual(card.items.find(i => i.key === 'ls_members').rate, 75);
    assert.strictEqual(card.items.find(i => i.key === 'ls_sales').status, 'good');
    assert.ok(!card.items.some(i => i.key.startsWith('pt_')));
    // 트레이너는 여전히 PT 항목, 레슨 항목 거절
    assert.strictEqual((await call('PUT', '/trainer-kpi', ck(ids.tr, '후슬렝'), { month: '2026-12', items: [{ key: 'ls_members', target: 5 }] })).status, 400);
    // 본인은 자기 것만
    assert.deepStrictEqual((await get(C)).trainers.map(x => x.name), ['적승']);
    // 보기 범위
    assert.deepStrictEqual((await get(ck(0, '', true))).trainers.map(x => [x.name, x.kind]), [['후슬렝', 'pt'], ['적승', 'lesson']]);
    assert.deepStrictEqual((await get(ck(ids.miga, '미가'))).trainers.map(x => x.name), ['후슬렝', '적승']);
    const tul = await get(ck(ids.tul, 'Tulgaa'));
    assert.strictEqual(tul.access, 'view'); assert.deepStrictEqual(tul.trainers.map(x => x.name), ['적승']);
    assert.strictEqual(tul.trainers[0].items.find(i => i.key === 'ls_members').actual, 30);
    assert.deepStrictEqual((await get(ck(ids.guen, '구엔'))).trainers.map(x => x.name), ['후슬렝']);
    // 센터 매니저는 보기만
    assert.strictEqual((await call('PUT', '/trainer-kpi', ck(ids.tul, 'Tulgaa'), { month: '2026-12', items: [] })).status, 403);
  } finally { server.close(); }
});
