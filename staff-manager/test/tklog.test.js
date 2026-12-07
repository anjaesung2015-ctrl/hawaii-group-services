const test = require('node:test');
const assert = require('node:assert');
const Database = require('better-sqlite3');

// 트레이너 KPI: 저장할 때마다 바뀐 것만 아래 「저장된 것」에 한 건씩 (2026-12-07)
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
  const ids = { tr: add('후슬렝', '피트-트레이너') };
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api/report`;
  const ck = (id, n, boss) => 'report_sess=' + jwt.sign(boss ? { isBoss: true, staff_id: 6 } : { staff_id: id, name: n, isBoss: false }, 's');
  const call = (m, q, c, b) => fetch(base + q, { method: m, headers: { 'Content-Type': 'application/json', cookie: c }, body: b ? JSON.stringify(b) : undefined });
  try { await fn({ call, ck, ids }); } finally { server.close(); }
}

test('트레이너 KPI 기록: 바뀐 것만, 같은 값은 기록 없음, 대표도 보임', async () => {
  await withServer('2026-12-09', async ({ call, ck, ids }) => {
    const T = ck(ids.tr, '후슬렝'), B = ck(0, '', true);
    const put = items => call('PUT', '/trainer-kpi', T, { month: '2026-12', items });
    const r1 = await (await put([{ key: 'pt_members', target: 10, actual: 4 }, { key: 'pt_year', target: 60, actual: 41 }])).json();
    assert.strictEqual(r1.card.log.length, 1);
    await put([{ key: 'pt_members', target: 10, actual: 4 }]);   // 그대로
    await put([{ key: 'pt_members', target: 10, actual: 6 }, { key: 'pt_sales', target: '', actual: '' }]);
    const d = await (await call('GET', '/trainer-kpi?month=2026-12', B)).json();
    const log = d.trainers.find(x => x.name === '후슬렝').log;
    assert.deepStrictEqual(log.map(l => l.data), [
      { kpis: { pt_members: { target: 10, actual: 6 } } },
      { kpis: { pt_members: { target: 10, actual: 4 }, pt_year: { target: 60, actual: 41 } } }]);
    assert.strictEqual(log[0].by, '후슬렝');
  });
});
