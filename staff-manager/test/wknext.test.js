const test = require('node:test');
const assert = require('node:assert');
const Database = require('better-sqlite3');
const vm = require('vm');
const { loadApp } = require('./apphost');

// 2026-12-25 대표: "주간kpi 27일 이후로 넘어가질 않네" — 다음 주 목표를 미리 올릴 수 있게
test('매니저는 다음 주 주간 KPI를 미리 올리고, 2주 뒤는 보기만', async () => {
  const express = require('express'), jwt = require('jsonwebtoken');
  const db = new Database(':memory:');
  db.exec(`CREATE TABLE report_users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, pin_hash TEXT NOT NULL, is_active INTEGER DEFAULT 1)`);
  const app = express(), links = []; app.use(express.json()); app.use(require('cookie-parser')());
  app.use('/r', require('../report-simple')(db, { secret: 's', bossPw: 'b', today: () => '2026-12-25', notify: async (id, text, title, o) => { links.push((o || {}).link); } }));
  const id = db.prepare("INSERT INTO report_users (name, pin_hash, role, job) VALUES ('구엔','x','staff','피트-매니저')").run().lastInsertRowid;
  const server = app.listen(0), base = `http://127.0.0.1:${server.address().port}/r`;
  const call = (m, q, b) => fetch(base + q, { method: m, headers: { 'Content-Type': 'application/json', cookie: 'report_sess=' + jwt.sign({ staff_id: id, name: '구엔', isBoss: false }, 's') }, body: b && JSON.stringify(b) });
  try {
    assert.deepStrictEqual((await (await call('GET', '/weekly?week=2026-12-28')).json()).editable, ['피트니스']);
    assert.strictEqual((await call('PUT', '/weekly', { week: '2026-12-28', tasks: [{ t: '새해 행사' }], kpis: { sales: { target: 15000000 } } })).status, 200);
    assert.ok(links.includes('go:kpi:2026-12-28:피트니스'));
    const m = (await (await call('GET', '/kpi-month?month=2026-12')).json()).sites[0].items.find(i => i.key === 'sales');
    assert.strictEqual(m.actual, null);   // 목표만 넣은 다음 주가 실적을 만들지 않는다
    const far = await call('GET', '/weekly?week=2027-01-04');
    assert.strictEqual(far.status, 200);
    assert.deepStrictEqual((await far.json()).editable, []);
    assert.strictEqual((await call('PUT', '/weekly', { week: '2027-01-04', tasks: [] })).status, 403);
  } finally { server.close(); }
});

test('화면: 4주 앞에서만 › 가 막힌다', () => {
  const ctx = loadApp();
  const bar = o => { vm.runInContext(`state.kpiOffset = ${o}`, ctx); return vm.runInContext("weekBar('2026-12-28')", ctx); };
  assert.ok(!bar(0).includes('disabled') && !bar(1).includes('disabled') && bar(1).includes('data-wk="0"'));
  assert.ok(bar(4).includes('disabled'));
});
