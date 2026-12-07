const test = require('node:test');
const assert = require('node:assert');
const Database = require('better-sqlite3');

// 마케팅 아이디어 (2026-12-07)
async function withServer(fn) {
  const express = require('express');
  const cookieParser = require('cookie-parser');
  const jwt = require('jsonwebtoken');
  const createReportRoutes = require('../report-simple');
  const db = new Database(':memory:');
  db.exec(`CREATE TABLE report_users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, pin_hash TEXT NOT NULL, is_active INTEGER DEFAULT 1)`);
  const sent = [];
  const app = express(); app.use(express.json()); app.use(cookieParser());
  app.use('/api/report', createReportRoutes(db, { secret: 's', bossPw: 'b', today: () => '2026-12-07', notify: async (id, text) => { sent.push({ id, text }); } }));
  const add = (n, job) => db.prepare("INSERT INTO report_users (name, pin_hash, role, job) VALUES (?,?,'staff',?)").run(n, 'x', job).lastInsertRowid;
  const ids = { guen: add('구엔', '피트-매니저'), rec: add('가나', '피트-리셉션'), gm: add('미가', '총매니저') };
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api/report`;
  const ck = (id, n, boss) => 'report_sess=' + jwt.sign(boss ? { isBoss: true, staff_id: 0 } : { staff_id: id, name: n, isBoss: false }, 's');
  const call = (m, q, c, b) => fetch(base + q, { method: m, headers: { 'Content-Type': 'application/json', cookie: c }, body: b ? JSON.stringify(b) : undefined });
  try { await fn({ db, call, ck, ids, sent }); } finally { server.close(); }
}

test('마케팅 아이디어: 매니저 이상만, 서로 보이고, 미가 수익사업 목표 개수, 대표 코멘트, 지우기 권한', async () => {
  await withServer(async ({ call, ck, ids, sent }) => {
    const B = ck(0, '', true), G = ck(ids.guen, '구엔'), M = ck(ids.gm, '미가'), R = ck(ids.rec, '가나');
    assert.strictEqual((await call('GET', '/ideas', R)).status, 403);
    assert.strictEqual((await call('POST', '/ideas', R, { title: 'x' })).status, 403);
    assert.strictEqual((await call('POST', '/ideas', G, { title: '' })).status, 400);

    let d = await (await call('GET', '/ideas', M)).json();
    assert.deepStrictEqual(d.goals.map(g => [g.name, g.have, g.need]), [['미가', 0, 1]]);

    const a = await (await call('POST', '/ideas', G, { title: '인스타 PT 후기 이벤트', memo: '후기 쓰면 1회 무료' })).json();
    const b = await (await call('POST', '/ideas', M, { kind: 'biz', title: '주말 테니스 원데이 클래스' })).json();
    assert.strictEqual(sent.length, 2);
    assert.match(sent[1].text, /새 수익사업/);

    d = await (await call('GET', '/ideas', G)).json();
    assert.deepStrictEqual(d.items.map(i => i.title), ['주말 테니스 원데이 클래스', '인스타 PT 후기 이벤트']);
    assert.strictEqual(d.goals[0].have, 1);
    assert.strictEqual(d.items.find(i => i.id === a.id).mine, true);

    assert.strictEqual((await call('PATCH', `/ideas/${b.id}`, G, { title: '남의 것' })).status, 403);
    assert.strictEqual((await call('PATCH', `/ideas/${b.id}`, M, { boss_comment: '좋다' })).status, 403);
    assert.strictEqual((await call('PATCH', `/ideas/${b.id}`, B, { boss_comment: '좋다, 1월 시작' })).status, 200);
    d = await (await call('GET', '/ideas', M)).json();
    assert.strictEqual(d.items.find(i => i.id === b.id).boss_comment, '좋다, 1월 시작');

    assert.strictEqual((await call('DELETE', `/ideas/${b.id}`, G)).status, 403);
    assert.strictEqual((await call('DELETE', `/ideas/${a.id}`, G)).status, 200);
    assert.strictEqual((await call('DELETE', `/ideas/${b.id}`, B)).status, 200);
    d = await (await call('GET', '/ideas', B)).json();
    assert.strictEqual(d.items.length, 0);
  });
});
