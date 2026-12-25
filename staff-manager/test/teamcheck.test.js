// 매니저 직원 확인 (2026-12-25)
const test = require('node:test'), assert = require('node:assert');
const express = require('express'), cookieParser = require('cookie-parser'), Database = require('better-sqlite3'), jwt = require('jsonwebtoken');
test('구엔은 피트니스, 미가는 둘 다 확인. 지난 날짜, 다시 찍기 알림, 대표에게 보임', async () => {
  const db = new Database(':memory:'), sent = [], D = '2026-12-28';
  db.exec('CREATE TABLE report_users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, pin_hash TEXT NOT NULL, is_active INTEGER DEFAULT 1)');
  const app = express(); app.use(express.json()); app.use(cookieParser());
  app.use('/r', require('../report-simple')(db, { secret: 's', bossPw: 'b', today: () => D, notify: async (id, t) => { sent.push([id, t]); return true; } }));
  const add = (n, j) => Number(db.prepare("INSERT INTO report_users (name, pin_hash, role, job) VALUES (?,'x','staff',?)").run(n, j).lastInsertRowid);
  const gm = add('Miga', '총매니저'), fit = add('Guen', '피트-매니저'), a = add('Gana', '피트-리셉션'), c = add('Inkhe', '센터-청소');
  const sv = app.listen(0), call = async (m, p, id, body) => { const r = await fetch(`http://127.0.0.1:${sv.address().port}/r${p}`, { method: m, headers: { 'Content-Type': 'application/json', cookie: 'report_sess=' + jwt.sign(id === 'boss' ? { isBoss: true } : { staff_id: id, name: 'n', isBoss: false }, 's') }, body: body && JSON.stringify(body) }); return { s: r.status, j: await r.json().catch(() => null) }; };
  const ck = (id, sid, date, ok) => call('POST', '/team/check', id, { staff_id: sid, date, ok });
  try {
    assert.equal((await ck(fit, a, D)).s, 200); assert.equal((await ck(fit, c, D)).s, 403); assert.equal((await ck(gm, c, D)).s, 200);
    assert.equal((await ck(a, c, D)).s, 403); assert.equal((await ck(fit, fit, D)).s, 403); assert.equal((await ck(gm, a, '2026-12-29')).s, 400);
    assert.equal((await ck(gm, a, '2026-12-27')).s, 200);
    const names = async (id, d) => (await call('GET', '/team/today' + (d ? '?date=' + d : ''), id)).j;
    const t0 = await names(fit); assert.deepEqual(t0.map(x => x.name), ['Gana']); assert.equal(t0[0].checks[0].name, 'Guen');
    const past = await names(gm, '2026-12-27'); assert.equal(past.find(x => x.name === 'Gana').checks[0].name, 'Miga'); assert.equal(past.find(x => x.name === 'Gana').items.length, 0, '지난 날짜 목록을 새로 만들지 않는다');
    const ov = (await call('GET', `/overview?period=today&date=${D}`, 'boss')).j; assert.equal(ov.find(x => x.name === 'Inkhe').checks[0].name, 'Miga');
    const it = t0[0].items.find(i => i.tpl_photo === 'all'); db.prepare('UPDATE report_items SET done=1 WHERE id=?').run(it.id);
    assert.equal((await call('POST', '/team/redo', a, { item_id: it.id })).s, 403);
    await call('POST', '/team/redo', fit, { item_id: it.id }); await call('POST', '/team/redo', fit, { item_id: it.id });
    await new Promise(r => setTimeout(r, 30));
    assert.equal(db.prepare('SELECT done FROM report_items WHERE id=?').get(it.id).done, 0);
    assert.equal(sent.filter(x => x[0] === a && x[1].includes('дахин')).length, 1);
    await ck(fit, a, D, false); assert.equal((await names(fit))[0].checks.length, 0);
  } finally { sv.close(); }
});
