const test = require('node:test');
const assert = require('node:assert');
const Database = require('better-sqlite3');

// 연간 KPI: 연간 목표를 바꿔 저장할 때마다 아래 「저장된 것」에 한 건씩 (2026-12-07)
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
  try { await fn({ call, ck, ids }); } finally { server.close(); }
}

test('연간 KPI 기록: 바뀐 목표만, 같은 값은 기록 없음, 비우면 null', async () => {
  await withServer('2026-12-09', async ({ call, ck, ids }) => {
    const G = ck(ids.guen, '구엔'), B = ck(0, '', true);
    const put = (c, items) => call('PUT', '/kpi-year', c, { site: '피트니스', year: '2026', items });
    assert.strictEqual((await put(B, [{ key: 'sales', target: '700,000,000' }, { key: 'renew', target: '' }])).status, 200);
    await put(B, [{ key: 'sales', target: 700000000 }]);
    const r = await (await put(G, [{ key: 'sales', target: '' }, { key: 'renew', target: 65 }])).json();
    assert.strictEqual(r.log.length, 2);
    const d = await (await call('GET', '/kpi-year?year=2026', G)).json();
    const log = d.sites.find(x => x.site === '피트니스').log;
    assert.deepStrictEqual(log.map(l => [l.by, l.data]), [
      ['구엔', { kpis: { sales: { target: null }, renew: { target: 65 } } }],
      ['대표', { kpis: { sales: { target: 700000000 } } }]]);
  });
});
