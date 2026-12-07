const test = require('node:test');
const assert = require('node:assert');
const Database = require('better-sqlite3');

// 월간 KPI: 저장할 때마다 바뀐 것만 아래 「저장된 것」에 한 건씩 (2026-12-07)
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

test('월간 KPI 기록: 바뀐 것만 한 건씩, 같은 값 다시 저장은 기록 없음, 주간 반영도 기록', async () => {
  await withServer('2026-12-09', async ({ call, ck, ids }) => {
    const G = ck(ids.guen, '구엔'), B = ck(0, '', true);
    const put = (c, items) => call('PUT', '/kpi-month', c, { site: '피트니스', month: '2026-12', items });
    assert.strictEqual((await put(B, [{ key: 'sales', target: 60000000 }])).status, 200);
    const r2 = await (await put(G, [{ key: 'sales', target: 60000000, actual: 12000000 }])).json();
    assert.strictEqual(r2.log.length, 2);
    await put(G, [{ key: 'sales', target: 60000000, actual: 12000000 }]);            // 그대로 → 기록 없음
    await call('PUT', '/weekly/kpis', B, { site: '피트니스', week: '2026-12-07', kpis: { sales: { actual: 9000000 } } });

    const log = fit(await (await call('GET', '/kpi-month?month=2026-12', G)).json()).log;
    assert.strictEqual(log.length, 3);
    assert.deepStrictEqual(log[0].data, { kpis: { sales: { target: 60000000, actual: 9000000 } }, from: 'week' });
    assert.deepStrictEqual(log[1].data, { kpis: { sales: { target: 60000000, actual: 12000000 } } });
    assert.strictEqual(log[1].by, '구엔');
    assert.strictEqual(log[2].by, '대표');
    assert.ok(log[2].data.kpis.sales);
  });
});
