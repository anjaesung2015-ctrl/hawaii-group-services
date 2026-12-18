const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const cookieParser = require('cookie-parser');
const Database = require('better-sqlite3');
const jwt = require('jsonwebtoken');
const createReportRoutes = require('../report-simple');

// 직원 일일보고 (2026-12-16 대표: "직원들한테도 글로 보고하게")
const SECRET = 'test-secret';
function makeServer(sent) {
  const db = new Database(':memory:');
  db.exec(`CREATE TABLE report_users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, pin_hash TEXT NOT NULL, is_active INTEGER DEFAULT 1)`);
  for (const n of ['구엔', '가나', 'Tulgaa', '잉해']) db.prepare("INSERT INTO report_users (name, pin_hash) VALUES (?, 'x')").run(n);
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/report', createReportRoutes(db, { secret: SECRET, bossPw: 'b', today: () => '2026-12-16', translate: async t => '[tr] ' + t,
    notify: async (to, text, title, opt) => { sent.push({ to, text, title, opt }); return true; } }));
  db.prepare("UPDATE report_users SET job='피트-매니저' WHERE id=1").run();
  db.prepare("UPDATE report_users SET job='피트-리셉션' WHERE id=2").run();
  db.prepare("UPDATE report_users SET job='센터-매니저' WHERE id=3").run();
  db.prepare("UPDATE report_users SET job='센터-청소' WHERE id=4").run();
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api/report`;
  const call = (method, p, cookie, body) => fetch(base + p, { method, headers: { 'Content-Type': 'application/json', cookie }, body: body ? JSON.stringify(body) : undefined });
  return { db, server, call };
}
const tok = o => 'report_sess=' + jwt.sign(o, SECRET, { expiresIn: '1d' });
const B = tok({ isBoss: true });
const G = tok({ staff_id: 1, name: '구엔', isBoss: false });
const K = tok({ staff_id: 2, name: '가나', isBoss: false });
const T = tok({ staff_id: 3, name: 'Tulgaa', isBoss: false });
const wait = () => new Promise(r => setTimeout(r, 50));

test('직원이 글로 보고 → 대표 알림(내용), 대표는 전원·매니저는 자기 사업장만 보고, 답글은 직원에게', async () => {
  const sent = [];
  const { db, server, call } = makeServer(sent);
  try {
    const mine0 = await (await call('GET', '/staff-daily', K)).json();
    assert.equal(mine0.mode, 'mine'); assert.equal(mine0.writable, true);
    assert.equal((await call('POST', '/staff-daily', K, { done: '  ' })).status, 400);
    const r = await call('POST', '/staff-daily', K, { done: '회원 3명 상담', issue: '수건 부족' });
    assert.equal(r.status, 200);
    await wait();
    const boss = db.prepare("SELECT id FROM report_users WHERE role='boss'").get().id;
    const m = sent.find(s => s.to === boss);
    assert.ok(m && /가나/.test(m.text) && /수건 부족/.test(m.text) && m.opt.link === 'staff:2026-12-16#staff:' + (await r.clone().json()).id);
    assert.equal(sent.filter(s => s.to === boss).length, 1);   // activity 가 또 보내지 않는다

    const bv = await (await call('GET', '/staff-daily?date=2026-12-16', B)).json();
    assert.equal(bv.mode, 'view');
    assert.deepEqual(bv.people.map(p => p.name).sort(), ['가나', '잉해']);   // 매니저는 목록에 없다
    const entry = bv.people.find(p => p.name === '가나').entries[0];
    assert.equal(entry.data.issue, '수건 부족');
    // 피트니스 매니저 구엔은 가나만, 센터 매니저 Tulgaa 는 잉해만
    assert.deepEqual((await (await call('GET', '/staff-daily', G)).json()).people.map(p => p.name), ['가나']);
    assert.deepEqual((await (await call('GET', '/staff-daily', T)).json()).people.map(p => p.name), ['잉해']);
    // 매니저는 직원 보고 못 씀
    assert.equal((await call('POST', '/staff-daily', G, { done: 'x' })).status, 403);
    assert.equal((await call('POST', '/staff-daily', B, { done: 'x' })).status, 403);

    // 대표 답글 → 가나 알림, 가나 화면에 답글
    assert.equal((await call('POST', '/daily/reply', B, { kind: 'staff', ref_id: entry.id, text: '수건 오늘 주문할게요' })).status, 200);
    await wait();
    assert.ok(sent.some(s => s.to === 2 && /수건 오늘 주문/.test(s.text) && s.opt.link === 'staff:2026-12-16#staff:' + entry.id));
    const mine = await (await call('GET', '/staff-daily', K)).json();
    assert.equal(mine.entries[0].replies.length, 1);
    // 같은 사업장 매니저 구엔은 답할 수 있고, 다른 사업장 Tulgaa 는 못 한다
    assert.equal((await call('POST', '/daily/reply', G, { kind: 'staff', ref_id: entry.id, text: 'OK' })).status, 200);
    assert.equal((await call('POST', '/daily/reply', T, { kind: 'staff', ref_id: entry.id, text: 'x' })).status, 403);
    // 지난 날짜는 못 씀
    assert.equal((await call('POST', '/staff-daily', K, { date: '2026-12-10', done: 'x' })).status, 400);
  } finally { server.close(); }
});

test('대표 확인: 확인 안 한 지난 보고는 ?pending=1 에 계속, ✓ 확인하면 빠짐, 직원은 확인 못 함', async () => {
  const sent = [];
  const { db, server, call } = makeServer(sent);
  try {
    const ins = db.prepare("INSERT INTO report_staff_daily (staff_id, rdate, data) VALUES (?,?,?)");
    const a = ins.run(2, '2026-12-14', '{"done":"a"}').lastInsertRowid;
    ins.run(2, '2026-12-01', '{"done":"too old"}');
    const c = ins.run(2, '2026-12-16', '{"done":"c"}').lastInsertRowid;
    let v = await (await call('GET', '/staff-daily?date=2026-12-16&pending=1', B)).json();
    let p = v.people.find(x => x.name === '가나');
    assert.deepEqual(p.old.map(e => e.id), [a]);   // 14일 넘은 건 빠짐
    assert.equal(p.entries[0].boss_ok, false);
    assert.equal((await call('POST', '/staff-daily/ok', K, { ids: [a] })).status, 403);
    assert.equal((await call('POST', '/staff-daily/ok', B, { ids: [a, c] })).status, 200);
    v = await (await call('GET', '/staff-daily?date=2026-12-16&pending=1', B)).json();
    p = v.people.find(x => x.name === '가나');
    assert.deepEqual(p.old, []);
    assert.equal(p.entries[0].boss_ok, true);
    // 매니저에겐 pending 목록을 주지 않는다
    assert.equal((await (await call('GET', '/staff-daily?date=2026-12-16&pending=1', G)).json()).people[0].old, undefined);
  } finally { server.close(); }
});
