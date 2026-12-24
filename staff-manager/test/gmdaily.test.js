const test = require('node:test');
const assert = require('node:assert');
const Database = require('better-sqlite3');

// 총괄 일일보고 — 총매니저가 대표에게 (2026-12-08)
test('총괄 일일보고: 총매니저만 쓰고 쌓이며, 대표가 보고 확인, 21:30 미보고면 독촉', async () => {
  const express = require('express');
  const cookieParser = require('cookie-parser');
  const jwt = require('jsonwebtoken');
  const db = new Database(':memory:');
  db.exec(`CREATE TABLE report_users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, pin_hash TEXT NOT NULL, is_active INTEGER DEFAULT 1)`);
  const sent = [];
  const clock = { today: '2026-12-08' };
  const app = express(); app.use(express.json()); app.use(cookieParser());
  const router = require('../report-simple')(db, { secret: 's', bossPw: 'b', today: () => clock.today, notify: async (id, text) => { sent.push({ id, text }); } });
  app.use('/api/report', router);
  const add = (n, job) => db.prepare("INSERT INTO report_users (name, pin_hash, role, job) VALUES (?,?,'staff',?)").run(n, 'x', job).lastInsertRowid;
  const gm = add('미가', '총매니저'), guen = add('구엔', '피트-매니저');
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api/report`;
  const ck = (p) => 'report_sess=' + jwt.sign(p, 's');
  const call = (m, q, c, b) => fetch(base + q, { method: m, headers: { 'Content-Type': 'application/json', cookie: c }, body: b ? JSON.stringify(b) : undefined });
  try {
    const M = ck({ staff_id: gm, name: '미가', isBoss: false }), G = ck({ staff_id: guen, name: '구엔', isBoss: false }), B = ck({ isBoss: true, staff_id: 6 });
    // 21:30 — 아직 안 보냄 → 대표 확인 글에 미보고, 미가에게 독촉
    const e0 = router.reminders.evening('2026-12-08');
    assert.ok(e0.text.includes('총괄(미가): ❌ 미보고'));
    assert.deepStrictEqual(e0.gmMissing.map(g => g.id), [gm]);
    assert.ok(router.reminders.directiveGm('2026-12-08').includes('Ерөнхий тайлан'));

    assert.strictEqual((await call('POST', '/gm-daily', G, { date: '2026-12-08', done: 'x' })).status, 403);   // 사업장 매니저는 못 씀
    assert.strictEqual((await call('POST', '/gm-daily', B, { date: '2026-12-08', done: 'x' })).status, 403);
    assert.strictEqual((await call('POST', '/gm-daily', M, { date: '2026-12-08', done: '  ' })).status, 400);  // 빈 저장
    assert.strictEqual((await call('POST', '/gm-daily', M, { date: '2026-12-01', done: 'x' })).status, 403);   // 지난 날
    assert.strictEqual((await call('POST', '/gm-daily', M, { date: '2026-12-08', done: '두 사업장 순회', decide: '런닝머신 교체할지' })).status, 200);
    assert.strictEqual((await call('POST', '/gm-daily', M, { date: '2026-12-08', tomorrow: '이마트 미팅' })).status, 200);
    await new Promise(r => setTimeout(r, 50));

    const mine = await (await call('GET', '/gm-daily?date=2026-12-08', M)).json();
    assert.strictEqual(mine.writable, true);
    assert.strictEqual(mine.cards[0].entries.length, 2);
    assert.deepStrictEqual(mine.cards[0].entries[0].data, { tomorrow: '이마트 미팅' });   // 최신 위, 적은 칸만
    assert.strictEqual((await (await call('GET', '/gm-daily?date=2026-12-08', G)).json()).show, false);

    assert.strictEqual((await call('PATCH', '/gm-daily/boss', M, { date: '2026-12-08', staff_id: gm, boss_ok: true })).status, 403);
    assert.strictEqual((await call('PATCH', '/gm-daily/boss', B, { date: '2026-12-08', staff_id: gm, boss_ok: true, boss_comment: '교체 OK' })).status, 200);
    const boss = await (await call('GET', '/gm-daily?date=2026-12-08', B)).json();
    assert.strictEqual(boss.cards[0].boss_ok, true);
    assert.strictEqual(boss.cards[0].boss_comment, '교체 OK');

    // 대표 팝업·알림
    const acts = await (await call('GET', '/activity?after=0', B)).json();
    assert.strictEqual(acts.items.filter(a => a.kind === 'gmdaily').length, 2);
    assert.strictEqual(sent.filter(s => s.text.includes('총매니저 일일보고')).length, 2);   // 보고마다 내용까지 (2026-12-24)

    const e1 = router.reminders.evening('2026-12-08');
    assert.ok(e1.text.includes('총괄(미가): ✅ 보고 2건'));
    assert.ok(e1.text.includes('런닝머신 교체할지'));
    assert.strictEqual(e1.gmMissing.length, 0);
  } finally { server.close(); }
});

test('총괄: 체크만 해도 보고 처리 — 21:30 독촉 안 함, 카드 by_check (2026-12-09)', async () => {
  const express = require('express');
  const cookieParser = require('cookie-parser');
  const jwt = require('jsonwebtoken');
  const db = new Database(':memory:');
  db.exec(`CREATE TABLE report_users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, pin_hash TEXT NOT NULL, is_active INTEGER DEFAULT 1)`);
  const app = express(); app.use(express.json()); app.use(cookieParser());
  const router = require('../report-simple')(db, { secret: 's', bossPw: 'b', today: () => '2026-12-09', notify: async () => {} });
  app.use('/api/report', router);
  const gm = db.prepare("INSERT INTO report_users (name, pin_hash, role, job) VALUES ('미가','x','staff','총매니저')").run().lastInsertRowid;
  const server = app.listen(0);
  try {
    assert.ok(router.reminders.evening('2026-12-09').text.includes('총괄(미가): ❌ 미보고'));
    db.prepare("INSERT INTO report_items (staff_id, period, item_date, title, done, updated_at) VALUES (?, 'today', '2026-12-09', '두 사업장 점검', 1, '2026-12-09 18:40:00')").run(gm);
    const e = router.reminders.evening('2026-12-09');
    assert.ok(e.text.includes('총괄(미가): ✅ 보고 (할 일 체크 1개'));
    assert.strictEqual(e.gmMissing.length, 0);
    const b = await (await fetch(`http://127.0.0.1:${server.address().port}/api/report/gm-daily?date=2026-12-09`, { headers: { cookie: 'report_sess=' + jwt.sign({ isBoss: true, staff_id: 6 }, 's') } })).json();
    assert.strictEqual(b.cards[0].by_check, true);
    assert.deepStrictEqual(b.cards[0].checked.map(i => i.title), ['두 사업장 점검']);
  } finally { server.close(); }
});
