// 보고에 붙이는 사진 (2026-12-25)
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const express = require('express'), cookieParser = require('cookie-parser'), Database = require('better-sqlite3'), jwt = require('jsonwebtoken');
test('직원·총매니저가 보고에 사진을 붙이고, 볼 수 있는 사람만 본다', async () => {
  const db = new Database(':memory:'), sent = [], dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rph-'));
  db.exec('CREATE TABLE report_users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, pin_hash TEXT NOT NULL, is_active INTEGER DEFAULT 1)');
  const app = express(); app.use(express.json({ limit: '8mb' })); app.use(cookieParser());
  app.use('/r', require('../report-simple')(db, { secret: 's', bossPw: 'b', photoDir: dir, today: () => '2026-12-25', notify: async (id, text) => { sent.push(text); return true; } }));
  const add = (n, j) => Number(db.prepare("INSERT INTO report_users (name, pin_hash, role, job) VALUES (?,'x','staff',?)").run(n, j).lastInsertRowid);
  const gm = add('Miga', '총매니저'), fit = add('Guen', '피트-매니저'), a = add('Gana', '피트-리셉션'), b = add('Inkhe', '센터-청소');
  const sv = app.listen(0), call = (m, p, id, body) => fetch(`http://127.0.0.1:${sv.address().port}/r${p}`, { method: m, headers: { 'Content-Type': 'application/json', cookie: 'report_sess=' + jwt.sign(id === 'boss' ? { isBoss: true } : { staff_id: id, name: 'n', isBoss: false }, 's') }, body: body && JSON.stringify(body) });
  const data = 'data:image/jpeg;base64,' + Buffer.from([0xff, 0xd8, 1, 2, 3]).toString('base64');
  const up = async id => (await (await call('POST', '/rep-photo', id, { data })).json()).id;
  try {
    assert.equal((await call('POST', '/rep-photo', 'boss', { data })).status, 403);
    assert.equal((await call('POST', '/rep-photo', a, { data: 'data:image/jpeg;base64,AAAA' })).status, 400);
    const p1 = await up(a), p2 = await up(a), other = await up(b);
    assert.equal((await call('DELETE', '/rep-photo/' + p1, b)).status, 403);
    assert.equal((await call('DELETE', '/rep-photo/' + p2, a)).status, 200);
    assert.equal(fs.readdirSync(dir, { recursive: true }).filter(f => String(f).endsWith('.jpg')).length, 2);
    assert.equal((await call('POST', '/staff-daily', a, { photos: [p1] })).status, 400, '글이 있어야 보고');
    const r = await (await call('POST', '/staff-daily', a, { done: '일', photos: [p1, p2, other, 'x'] })).json();
    assert.deepEqual(r.entries[0].data.photos, [p1], '내 것, 지우지 않은 것만');
    await new Promise(x => setTimeout(x, 40));
    assert.ok(sent.some(t => t.includes('📷 사진 1장')));
    assert.equal((await call('DELETE', '/rep-photo/' + p1, a)).status, 403, '보낸 사진은 못 지운다');
    for (const [who, st] of [['boss', 200], [gm, 200], [fit, 200], [a, 200], [b, 403]]) assert.equal((await call('GET', '/rep-photo/' + p1, who)).status, st, String(who));
    assert.equal((await call('GET', '/rep-photo/' + other, fit)).status, 403, '다른 사업장');
    const g = await up(gm), body = { done: '보고', photos: [g] };
    const g1 = await (await call('POST', '/gm-daily', gm, body)).json(), g2 = await (await call('POST', '/gm-daily', gm, body)).json();
    assert.equal(g1.id, g2.id);
    const rec = await (await call('GET', '/daily/recent?days=14', 'boss')).json();
    assert.ok(JSON.stringify(rec).includes(`"photos":[${g}]`));
    await call('POST', '/staff-daily', a, { done: '사진 없이' });
    assert.ok(!('photos' in JSON.parse(db.prepare('SELECT data FROM report_staff_daily ORDER BY id DESC').get().data)));
  } finally { sv.close(); }
});
