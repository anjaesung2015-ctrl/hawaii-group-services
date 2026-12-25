const test = require('node:test');
const assert = require('node:assert');
const vm = require('vm');
const fs = require('fs');
const path = require('path');
const { loadApp } = require('./apphost');

test('직원 확인 칸: 일일보고, 사진 없이 한 일, 안 한 일이 다 보인다. 매니저 칸엔 일일보고 표시 없음', () => {
  const ctx = loadApp();
  for (const f of ['staffdaily.js', 'teamcheck.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '../public', f), 'utf8'), ctx);
  const row = rep => vm.runInContext(`tckRow({ staff_id: 9, name: '가나', job: '피트-리셉션', checks: [], items: [
    { id: 1, title: '문 열기', done: 1, photos: [] }, { id: 2, title: '정산', done: 0, photos: [] }]${rep} }, '2026-12-24', false)`, ctx);
  const h = row(`, rep: [{ id: 3, at: '18:00', data: { done: '손님 12명 안내' }, replies: [] }]`);
  assert.ok(h.includes('손님 12명 안내') && h.includes('일일보고 냄') && h.includes('사진 없이 한 일 1') && h.includes('✓ 문 열기') && h.includes('안 한 일 1'));
  assert.ok(row(', rep: []').includes('일일보고 없음'));
  assert.ok(!row('').includes('일일보고'));
});

test('총매니저는 매니저가 올린 사진도 본다, 일반 직원은 못 본다', async () => {
  const express = require('express'), jwt = require('jsonwebtoken'), Database = require('better-sqlite3');
  const db = new Database(':memory:');
  db.exec(`CREATE TABLE report_users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, pin_hash TEXT NOT NULL, is_active INTEGER DEFAULT 1)`);
  const app = express(); app.use(express.json()); app.use(require('cookie-parser')());
  app.use('/r', require('../report-simple')(db, { secret: 's', bossPw: 'b', today: () => '2026-12-25', notify: async () => {} }));
  const add = (n, j) => db.prepare("INSERT INTO report_users (name, pin_hash, role, job) VALUES (?,'x','staff',?)").run(n, j).lastInsertRowid;
  const G = add('구엔', '피트-매니저'), M = add('미가', '총매니저'), F = add('가나', '피트-리셉션');
  const cols = db.prepare('PRAGMA table_info(report_photos)').all().filter(c => c.notnull && !c.pk && c.dflt_value == null);
  const v = c => c.name === 'staff_id' ? G : /INT|REAL/i.test(c.type) ? 1 : 'none.jpg';
  const pid = db.prepare(`INSERT INTO report_photos (${cols.map(c => c.name)}) VALUES (${cols.map(() => '?')})`).run(...cols.map(v)).lastInsertRowid;
  const server = app.listen(0);
  const st = async id => (await fetch(`http://127.0.0.1:${server.address().port}/r/photo/${pid}`, { headers: { cookie: 'report_sess=' + jwt.sign({ staff_id: id, isBoss: false }, 's') } })).status;
  try {
    assert.strictEqual(await st(M), 404);   // 볼 권한은 있고 파일만 없다
    assert.strictEqual(await st(F), 403);
  } finally { server.close(); }
});
