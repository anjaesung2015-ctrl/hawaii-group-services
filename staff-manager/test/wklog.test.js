const test = require('node:test');
const assert = require('node:assert');
const Database = require('better-sqlite3');

// 주간 KPI: 저장할 때마다 아래 「저장된 것」에 한 건씩 (2026-12-07)
async function withServer(today, fn) {
  const express = require('express');
  const cookieParser = require('cookie-parser');
  const jwt = require('jsonwebtoken');
  const createReportRoutes = require('../report-simple');
  const db = new Database(':memory:');
  db.exec(`CREATE TABLE report_users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, pin_hash TEXT NOT NULL, is_active INTEGER DEFAULT 1)`);
  const app = express(); app.use(express.json()); app.use(cookieParser());
  app.use('/api/report', createReportRoutes(db, { secret: 's', bossPw: 'b', today: () => today }));
  const add = (n, job) => db.prepare("INSERT INTO report_users (name, pin_hash, role, job) VALUES (?,?,'staff',?)").run(n, 'x', job).lastInsertRowid;
  const ids = { guen: add('구엔', '피트-매니저') };
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api/report`;
  const ck = (id, n, boss) => 'report_sess=' + jwt.sign(boss ? { isBoss: true, staff_id: 6 } : { staff_id: id, name: n, isBoss: false }, 's');
  const call = (m, q, c, b) => fetch(base + q, { method: m, headers: { 'Content-Type': 'application/json', cookie: c }, body: b ? JSON.stringify(b) : undefined });
  try { await fn({ db, call, ck, ids }); } finally { server.close(); }
}
const fit = d => d.sites.find(x => x.site === '피트니스');

test('주간 KPI 기록: 글은 이어 붙고, 바뀐 숫자·글·과제만 한 건씩, 대표 숫자 저장도 기록', async () => {
  await withServer('2026-12-09', async ({ db, call, ck, ids }) => {
    const G = ck(ids.guen, '구엔'), B = ck(0, '', true);
    const put = b => call('PUT', '/weekly', G, { week: '2026-12-07', mode: 'append', ...b });
    assert.strictEqual((await put({ kpis: { sales: { target: 15000000, actual: 3000000 } }, good: '신규 상담 늘어남', tasks: [{ t: '전단지' }] })).status, 200);
    assert.strictEqual((await put({ kpis: { sales: { target: 15000000, actual: 3000000 } }, good: '', problems: '런닝머신 고장', tasks: [{ t: '전단지' }] })).status, 200);
    assert.strictEqual((await put({ kpis: { sales: { target: 15000000, actual: 3000000 } }, tasks: [{ t: '전단지' }] })).status, 200);   // 바뀐 것 없음 → 기록 안 남음
    assert.strictEqual((await put({ good: '재등록 2명', kpis: { sales: { target: 15000000, actual: 3000000 } }, tasks: [{ t: '전단지' }] })).status, 200);
    assert.strictEqual((await call('PUT', '/weekly/kpis', B, { site: '피트니스', week: '2026-12-07', kpis: { sales: { target: 15000000, actual: 5000000 } } })).status, 200);

    const r = db.prepare("SELECT * FROM report_weekly WHERE site='피트니스'").get();
    assert.match(r.good, /^신규 상담 늘어남\n\n— \d\d\/\d\d \d\d:\d\d —\n재등록 2명$/);
    assert.strictEqual(r.problems, '런닝머신 고장');

    const w = await (await call('GET', '/weekly?week=2026-12-07', G)).json();
    const log = fit(w).log;
    assert.strictEqual(log.length, 4);
    assert.deepStrictEqual(log[0].data, { kpis: { sales: { target: 15000000, actual: 5000000 } } });
    assert.strictEqual(log[0].by, '대표');
    assert.deepStrictEqual(log[1].data, { text: { good: '재등록 2명' } });
    assert.deepStrictEqual(log[2].data, { text: { problems: '런닝머신 고장' } });
    assert.deepStrictEqual(Object.keys(log[3].data).sort(), ['kpis', 'tasks', 'text']);
    assert.strictEqual(log[3].by, '구엔');
  });
});
