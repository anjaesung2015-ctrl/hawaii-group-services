// 출근 사진 먼저 + 직원 체크리스트는 전부 사진 (2026-12-26부터)
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const express = require('express'), cookieParser = require('cookie-parser'), Database = require('better-sqlite3'), jwt = require('jsonwebtoken');
test('26일부터 직원은 출근 사진 → 할 일마다 사진, 매니저·25일은 그대로', async () => {
  const db = new Database(':memory:'), sent = []; let day = '2026-12-25';
  db.exec('CREATE TABLE report_users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, pin_hash TEXT NOT NULL, is_active INTEGER DEFAULT 1)');
  const app = express(); app.use(express.json({ limit: '8mb' })); app.use(cookieParser());
  app.use('/r', require('../report-simple')(db, { secret: 's', bossPw: 'b', photoDir: fs.mkdtempSync(path.join(os.tmpdir(), 'pha-')), photoAlertMs: 20, today: () => day, notify: async (id, t) => { sent.push(t); return true; } }));
  const add = (n, j) => Number(db.prepare("INSERT INTO report_users (name, pin_hash, role, job) VALUES (?,'x','staff',?)").run(n, j).lastInsertRowid);
  const a = add('Gana', '피트-리셉션'), m = add('Guen', '피트-매니저');
  const sv = app.listen(0), call = async (me, p, id, body) => { const r = await fetch(`http://127.0.0.1:${sv.address().port}/r${p}`, { method: me, headers: { 'Content-Type': 'application/json', cookie: 'report_sess=' + jwt.sign({ staff_id: id, name: 'n', isBoss: false }, 's') }, body: body && JSON.stringify(body) }); return { s: r.status, j: await r.json().catch(() => null) }; };
  const items = async id => (await call('GET', '/items?period=today&date=' + day, id)).j.filter(i => i.tpl_key);
  const pic = { data: 'data:image/jpeg;base64,' + Buffer.from([0xff, 0xd8, 1]).toString('base64'), shot_at: Date.now() };
  try {
    let l = await items(a), x = l.find(i => i.tpl_when === '근무 중' && !i.tpl_photo);
    assert.ok(x && !l.some(i => i.tpl_photo === 'all'));
    assert.equal((await call('PATCH', '/items/' + x.id, a, { done: true })).s, 200, '25일은 예전대로');
    day = '2026-12-28'; l = await items(a);
    assert.ok(l.every(i => i.tpl_photo || i.tpl_form || ['즉시', '요청 시'].includes(i.tpl_when)));
    x = l.find(i => i.tpl_photo === 'all'); const open = l.find(i => i.tpl_photo === 'open');
    assert.equal((await call('POST', `/items/${x.id}/photo`, a, pic)).j.error, 'open_first');
    assert.equal((await call('PATCH', '/items/' + x.id, a, { done: true })).j.error, 'open_first');
    assert.equal((await call('POST', `/items/${open.id}/photo`, a, pic)).s, 200);
    assert.equal((await call('PATCH', '/items/' + x.id, a, { done: true })).j.error, 'photo_required');
    assert.equal((await call('POST', `/items/${x.id}/photo`, a, pic)).s, 200);
    assert.equal(db.prepare('SELECT done FROM report_items WHERE id=?').get(x.id).done, 1, '사진을 올리면 완료');
    assert.equal(db.prepare('SELECT kind FROM report_photos WHERE item_id=?').get(x.id).kind, 'all');
    await new Promise(r => setTimeout(r, 150));
    assert.equal(sent.filter(t => t.startsWith('📷')).length, 1, '출근 사진만 바로 알림, 할 일 사진은 모은다');
    const ml = await items(m); assert.ok(ml.length && !ml.some(i => i.tpl_photo === 'all'));
    assert.equal((await call('PATCH', '/items/' + ml[0].id, m, { done: true })).s, 200, '매니저는 그대로');
  } finally { sv.close(); }
});
