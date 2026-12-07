const test = require('node:test');
const assert = require('node:assert');
const Database = require('better-sqlite3');

// KPI 점수: 저장·제출·대표 확인이 아래 「저장된 것」에 한 건씩 (2026-12-07)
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

test('KPI 점수 기록: 바뀐 실적만 + 점수, 같은 값은 기록 없음, 제출·대표 확인도 기록', async () => {
  await withServer('2026-12-09', async ({ call, ck, ids }) => {
    const G = ck(ids.guen, '구엔'), B = ck(0, '', true);
    const d0 = await (await call('GET', '/mscore?month=2026-12', G)).json();
    const role = d0.cards[0].role;
    const key = d0.cards[0].items.find(i => !i.auto).key;
    const put = (c, items) => call('PUT', '/mscore', c, { role, month: '2026-12', items });
    const r1 = await (await put(G, [{ key, actual: 5 }])).json();
    assert.strictEqual(r1.card.log.length, 1);
    await put(G, [{ key, actual: 5 }]);   // 그대로
    assert.strictEqual((await call('POST', '/mscore/submit', G, { role, month: '2026-12' })).status, 200);
    assert.strictEqual((await call('PATCH', '/mscore/boss', B, { role, month: '2026-12', boss_ok: true, boss_comment: '좋음' })).status, 200);
    const log = (await (await call('GET', '/mscore?month=2026-12', B)).json()).cards.find(c => c.role === role).log;
    assert.deepStrictEqual(log.map(l => l.data.ev || 'save'), ['boss', 'submit', 'save']);
    assert.strictEqual(log[0].by, '대표');
    assert.strictEqual(log[0].data.comment, '좋음');
    assert.strictEqual(log[1].by, '구엔');
    assert.strictEqual(log[2].data.kpis[key].actual, 5);
    assert.ok(typeof log[2].data.total === 'number' && log[2].data.grade);
  });
});
