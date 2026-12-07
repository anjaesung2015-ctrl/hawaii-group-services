const test = require('node:test');
const assert = require('node:assert');
const Database = require('better-sqlite3');

// 대표 체크: 바꾼 숫자가 아래 「저장된 것」에 한 건씩 (2026-12-08)
test('대표 체크 기록: 바뀐 칸만, 같은 값은 기록 없음', async () => {
  const express = require('express');
  const cookieParser = require('cookie-parser');
  const jwt = require('jsonwebtoken');
  const createReportRoutes = require('../report-simple');
  const db = new Database(':memory:');
  db.exec(`CREATE TABLE report_users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, pin_hash TEXT NOT NULL, is_active INTEGER DEFAULT 1)`);
  const app = express(); app.use(express.json()); app.use(cookieParser());
  app.use('/api/report', createReportRoutes(db, { secret: 's', bossPw: 'b', today: () => '2026-12-09' }));
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api/report`;
  const B = 'report_sess=' + jwt.sign({ isBoss: true, staff_id: 6 }, 's');
  const call = (m, q, b) => fetch(base + q, { method: m, headers: { 'Content-Type': 'application/json', cookie: B }, body: b ? JSON.stringify(b) : undefined });
  try {
    await call('PUT', '/mscore/check', { month: '2026-12', inputs: { profit_c: '-1,000,000', cash: 50000000 } });
    await call('PUT', '/mscore/check', { month: '2026-12', inputs: { profit_c: -1000000, cash: 50000000 } });   // 그대로
    const r = await (await call('PUT', '/mscore/check', { month: '2026-12', inputs: { profit_c: -1000000, cash: 60000000 } })).json();
    assert.deepStrictEqual(r.log.map(l => l.data), [{ vals: { cash: 60000000 } }, { vals: { profit_c: -1000000, cash: 50000000 } }]);
    const g = await (await call('GET', '/mscore/check?month=2026-12')).json();
    assert.strictEqual(g.log.length, 2);
  } finally { server.close(); }
});
