const test = require('node:test');
const assert = require('node:assert');
const Database = require('better-sqlite3');

// 일일보고: 저장할 때마다 아래 「저장된 것」에 한 건씩 쌓인다 (2026-12-07)
async function withServer(today, fn) {
  const express = require('express');
  const cookieParser = require('cookie-parser');
  const jwt = require('jsonwebtoken');
  const createReportRoutes = require('../report-simple');
  const db = new Database(':memory:');
  db.exec(`CREATE TABLE report_users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, pin_hash TEXT NOT NULL, is_active INTEGER DEFAULT 1)`);
  const sent = [];
  const app = express(); app.use(express.json()); app.use(cookieParser());
  app.use('/api/report', createReportRoutes(db, { secret: 's', bossPw: 'b', today: () => today, notify: async (id, text) => { sent.push(text); } }));
  const add = (n, job) => db.prepare("INSERT INTO report_users (name, pin_hash, role, job) VALUES (?,?,'staff',?)").run(n, 'x', job).lastInsertRowid;
  const ids = { guen: add('구엔', '피트-매니저') };
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api/report`;
  const ck = (id, n, boss) => 'report_sess=' + jwt.sign(boss ? { isBoss: true, staff_id: 6 } : { staff_id: id, name: n, isBoss: false }, 's');
  const call = (m, q, c, b) => fetch(base + q, { method: m, headers: { 'Content-Type': 'application/json', cookie: c }, body: b ? JSON.stringify(b) : undefined });
  try { await fn({ db, call, ck, ids, sent }); } finally { server.close(); }
}

test('일일보고 append: 글은 이어 붙고 숫자는 마지막 값, 저장마다 기록 한 건, 빈 저장은 400, 알림은 처음만', async () => {
  await withServer('2026-12-07', async ({ db, call, ck, ids, sent }) => {
    const G = ck(ids.guen, '구엔'), B = ck(0, '', true);
    const put = b => call('PUT', '/daily', G, { date: '2026-12-07', mode: 'append', ...b });
    assert.strictEqual((await put({ main_work: '오전 상담 3건', cash: '100,000', card: '', issues: '' })).status, 200);
    assert.strictEqual((await put({ main_work: '오후 PT 2건', cash: 250000, new_members: 2 })).status, 200);
    const e = await put({ main_work: '  ', cash: '' });
    assert.strictEqual(e.status, 400);
    assert.strictEqual((await e.json()).error, 'empty');

    const r = db.prepare("SELECT * FROM report_daily WHERE site='피트니스' AND rdate='2026-12-07'").get();
    assert.match(r.main_work, /^오전 상담 3건\n\n— \d\d:\d\d —\n오후 PT 2건$/);
    assert.strictEqual(r.cash, 250000);
    assert.strictEqual(r.new_members, 2);
    assert.strictEqual(r.card, null);
    assert.strictEqual(sent.length, 1);

    const d = await (await call('GET', '/daily?date=2026-12-07', B)).json();
    const s = d.sites.find(x => x.site === '피트니스');
    assert.deepStrictEqual(s.log.map(l => l.data), [{ main_work: '오후 PT 2건', cash: 250000, new_members: 2 }, { main_work: '오전 상담 3건', cash: 100000 }]);
    assert.strictEqual(s.log[0].by, '구엔');
    assert.strictEqual(s.report.sales, 250000);
  });
});

test('mode 없이 보내면 예전처럼 덮어쓰고 기록은 안 남는다', async () => {
  await withServer('2026-12-07', async ({ db, call, ck, ids }) => {
    const G = ck(ids.guen, '구엔');
    await call('PUT', '/daily', G, { date: '2026-12-07', main_work: 'A' });
    await call('PUT', '/daily', G, { date: '2026-12-07', main_work: 'B' });
    assert.strictEqual(db.prepare("SELECT main_work FROM report_daily").get().main_work, 'B');
    assert.strictEqual(db.prepare("SELECT COUNT(*) n FROM report_daily_log").get().n, 0);
  });
});
