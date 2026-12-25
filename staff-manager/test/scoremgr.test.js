// 종합: 구엔 = 피트니스, 미가 = 전원(본인 빼고), 직원은 못 봄 (2026-12-25)
const test = require('node:test'), assert = require('node:assert');
const express = require('express'), cookieParser = require('cookie-parser'), Database = require('better-sqlite3'), jwt = require('jsonwebtoken');
test('매니저는 종합에서 맡은 직원만 본다', async () => {
  const db = new Database(':memory:');
  db.exec('CREATE TABLE report_users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, pin_hash TEXT NOT NULL, is_active INTEGER DEFAULT 1)');
  const app = express(); app.use(express.json()); app.use(cookieParser());
  app.use('/r', require('../report-simple')(db, { secret: 's', bossPw: 'b', today: () => '2026-12-28' }));
  db.exec('CREATE TABLE IF NOT EXISTS report_config (k TEXT PRIMARY KEY, v TEXT); CREATE TABLE IF NOT EXISTS report_attendance (staff_id INTEGER, work_date TEXT, check_in TEXT, check_out TEXT)');   // 실제 앱에서는 attendance.js 가 만든다
  const add = (n, j) => Number(db.prepare("INSERT INTO report_users (name, pin_hash, role, job) VALUES (?,'x','staff',?)").run(n, j).lastInsertRowid);
  const gm = add('Miga', '총매니저'), fit = add('Guen', '피트-매니저'), a = add('Gana', '피트-리셉션'), c = add('Inkhe', '센터-청소');
  const sv = app.listen(0), get = async (p, id) => { const r = await fetch(`http://127.0.0.1:${sv.address().port}/r${p}`, { headers: { cookie: 'report_sess=' + jwt.sign(id === 'boss' ? { isBoss: true } : { staff_id: id, name: 'n', isBoss: false }, 's') } }); return { s: r.status, j: await r.json().catch(() => null) }; };
  const names = async id => (await get('/scorecard?month=2026-12', id)).j.rows.map(r => r.name).sort();
  const one = async (id, sid) => (await get(`/staff-all?staff_id=${sid}&month=2026-12`, id)).s;
  try {
    assert.deepEqual(await names(fit), ['Gana']); assert.deepEqual(await names(gm), ['Gana', 'Guen', 'Inkhe']);
    assert.ok((await names('boss')).length >= 4); assert.equal((await get('/scorecard?month=2026-12', a)).s, 403);
    assert.equal((await get('/scorecard/export?month=2026-12', gm)).s, 403, '엑셀은 대표만');
    assert.equal(await one(fit, a), 200); assert.equal(await one(fit, c), 403); assert.equal(await one(fit, gm), 403);
    assert.equal(await one(gm, fit), 200); assert.equal(await one(gm, c), 200); assert.equal(await one(a, a), 403); assert.equal(await one('boss', gm), 200);
  } finally { sv.close(); }
});
