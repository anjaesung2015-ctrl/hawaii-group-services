// 매니저가 없는 사업장 = 총매니저가 보고·근태 / 뺀 직원은 바로 막힘 / 톨가 일 넘기기 (2026-12-25)
const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const cookieParser = require('cookie-parser');
const Database = require('better-sqlite3');
const jwt = require('jsonwebtoken');
test('센터 매니저를 빼면 총매니저가 센터 보고·근태를 쓰고, 뺀 사람은 401', async () => {
  const db = new Database(':memory:'), sent = [];
  db.exec('CREATE TABLE report_users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, pin_hash TEXT NOT NULL, is_active INTEGER DEFAULT 1)');
  const app = express(); app.use(express.json()); app.use(cookieParser());
  const router = require('../report-simple')(db, { secret: 's', bossPw: 'b', today: () => '2026-12-25', notify: async (id, text) => { sent.push([id, text]); } });
  app.use('/r', router);
  const add = (n, j) => Number(db.prepare("INSERT INTO report_users (name, pin_hash, role, job) VALUES (?,'x','staff',?)").run(n, j).lastInsertRowid);
  const gm = add('Miga', '총매니저'), fit = add('Guen', '피트-매니저'), tul = add('Tulgaa', '센터-매니저'), tem = add('Temuujin', '센터-카운터');
  const sv = app.listen(0), ck = id => 'report_sess=' + jwt.sign({ staff_id: id, name: 'n', isBoss: false }, 's');
  const call = async (m, p, id, b) => { const r = await fetch(`http://127.0.0.1:${sv.address().port}/r${p}`, { method: m, headers: { 'Content-Type': 'application/json', cookie: id === 'boss' ? 'report_sess=' + jwt.sign({ isBoss: true }, 's') : ck(id) }, body: b && JSON.stringify(b) }); return { s: r.status, j: await r.json() }; };
  const rep = { date: '2026-12-25', site: '센터', mode: 'append', main_work: '일' };
  const att = { date: '2026-12-25', site: '센터', rows: [{ staff_id: tem, status: 'work' }] };
  try {
    assert.equal((await call('PUT', '/daily', gm, rep)).s, 403, '매니저가 있으면 총매니저는 못 쓴다');
    assert.equal((await call('PUT', '/daily-extra/att', gm, att)).s, 403);
    assert.equal((await call('GET', '/daily', tul)).s, 200);
    assert.equal((await call('PATCH', '/staff/' + tul, 'boss', { is_active: false })).s, 200);
    assert.equal((await call('GET', '/daily', tul)).s, 401, '로그인이 남아 있어도 막힌다');
    assert.deepEqual((await call('GET', '/daily', gm)).j.editable, ['센터']);
    assert.equal((await call('PUT', '/daily', gm, rep)).s, 200);
    assert.equal(db.prepare('SELECT site FROM report_daily').get().site, '센터');
    assert.equal((await call('PUT', '/daily-extra/att', gm, att)).s, 200);
    assert.equal((await call('PUT', '/daily-extra/att', gm, { ...att, site: '피트니스' })).s, 403);
    assert.equal((await call('PUT', '/daily', tem, rep)).s, 403, '테무진은 매니저가 아니다');
    assert.equal((await call('PUT', '/daily', fit, { ...rep })).s, 200); assert.equal(db.prepare("SELECT COUNT(*) n FROM report_daily WHERE site='피트니스'").get().n, 1, '사업장 매니저는 늘 자기 것');
    db.prepare("DELETE FROM report_daily WHERE site='센터'").run(); sent.length = 0;
    await router.reminders.tick('2026-12-25', '21:30');
    assert.ok(sent.some(([id, t]) => id === gm && t.startsWith('Hawaii Спорт төв')));
  } finally { sv.close(); }
});
test('일 넘기기: 시작일부터 테무진 목록에 들어가고 두 번 돌려도 한 번', () => {
  const db = new Database(':memory:');
  db.exec("CREATE TABLE report_users (id INTEGER PRIMARY KEY, name TEXT, is_active INTEGER DEFAULT 1, job TEXT); CREATE TABLE report_items (id INTEGER PRIMARY KEY AUTOINCREMENT, staff_id INT, period TEXT, item_date TEXT, title TEXT, memo TEXT, done INT DEFAULT 0)");
  db.prepare("INSERT INTO report_users VALUES (1,'T',1,'센터-카운터')").run();
  const { apply, ROWS } = require('../tools/handover-tulgaa-20261225');
  assert.equal(apply(db, '2026-12-26').filter(r => r[0] === '추가').length, ROWS.length);
  assert.ok(apply(db, '2026-12-26').every(r => r[0] === '이미 있음'));
  const chk = require('../checklist')(db), has = (d, w) => { chk.ensure(1, d); return ROWS.filter(r => r[0] === w && db.prepare('SELECT 1 FROM report_items WHERE item_date=? AND title=?').get(d, r[1])).length; };
  assert.equal(has('2026-12-25', '마감'), 0); assert.equal(has('2026-12-26', '마감'), 3); assert.equal(has('2026-12-26', '토'), 1); assert.equal(has('2026-12-28', '토'), 0);
});
