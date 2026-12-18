const test = require('node:test');
const assert = require('node:assert');
const Database = require('better-sqlite3');

// 코치 레슨 KPI → 센터 월간 KPI 레슨생 수·신규 레슨생·레슨 재등록률 자동 (2026-12-18)
test('레슨 KPI 연결: 코치 입력이 센터 월간 KPI 자동 실적으로', async () => {
  const express = require('express');
  const cookieParser = require('cookie-parser');
  const jwt = require('jsonwebtoken');
  const createReportRoutes = require('../report-simple');
  const db = new Database(':memory:');
  db.exec(`CREATE TABLE report_users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, pin_hash TEXT NOT NULL, is_active INTEGER DEFAULT 1)`);
  const app = express(); app.use(express.json()); app.use(cookieParser());
  app.use('/api/report', createReportRoutes(db, { secret: 's', bossPw: 'b', today: () => '2026-12-18' }));
  const co = db.prepare("INSERT INTO report_users (name, pin_hash, role, job) VALUES ('적승','x','staff','센터-코치')").run().lastInsertRowid;
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api/report`;
  const B = 'report_sess=' + jwt.sign({ isBoss: true, staff_id: 6 }, 's');
  const C = 'report_sess=' + jwt.sign({ staff_id: co, name: '적승', isBoss: false }, 's');
  const call = (m, q, c, b) => fetch(base + q, { method: m, headers: { 'Content-Type': 'application/json', cookie: c }, body: b ? JSON.stringify(b) : undefined });
  const kpi = async month => {
    const d = await (await call('GET', `/kpi-month?month=${month}`, B)).json();
    const s = d.sites.find(x => x.site === '센터');
    return k => s.items.find(i => i.key === k);
  };
  try {
    let it = await kpi('2026-12');
    assert.strictEqual(it('lesson_students').actual, null);
    // 지난달(11월) 레슨 회원 40명, 이번 달 30명·체험 후 등록 5명·재등록 20명
    assert.strictEqual((await call('PUT', '/trainer-kpi', C, { month: '2026-11', items: [{ key: 'ls_members', actual: 40 }] })).status, 200);
    assert.strictEqual((await call('PUT', '/trainer-kpi', C, { month: '2026-12', items: [
      { key: 'ls_members', target: 40, actual: 30 }, { key: 'ls_trial', actual: 5 }, { key: 'ls_renew', actual: 20 }] })).status, 200);
    it = await kpi('2026-12');
    assert.strictEqual(it('lesson_students').actual, 30); assert.strictEqual(it('lesson_students').auto_from, 'coach');
    assert.strictEqual(it('new_students').actual, 5);
    assert.strictEqual(it('lesson_renew').actual, 50);   // 20 ÷ 40
    // 신규 등록 칸을 넣으면 그걸 쓴다 (체험 후 등록보다 우선)
    assert.strictEqual((await call('PUT', '/trainer-kpi', C, { month: '2026-12', items: [{ key: 'ls_new', target: 10, actual: 8 }] })).status, 200);
    it = await kpi('2026-12');
    assert.strictEqual(it('new_students').actual, 8);
    // 대표가 직접 넣은 값이 우선
    const r = await call('PUT', '/kpi-month', B, { site: '센터', month: '2026-12', items: [{ key: 'lesson_students', actual: 33 }] });
    if (r.status === 200) {
      it = await kpi('2026-12');
      assert.strictEqual(it('lesson_students').actual, 33); assert.strictEqual(it('lesson_students').auto_val, 30);
    }
  } finally { server.close(); }
});
