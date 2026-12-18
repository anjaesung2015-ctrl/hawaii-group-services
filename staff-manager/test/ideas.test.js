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
    // 구엔 글 → 대표·미가, 미가 글 → 대표·구엔 (매니저끼리 공유)
    assert.strictEqual(sent.length, 4);
    assert.match(sent[3].text, /새 수익사업/);
    assert.deepStrictEqual(sent.slice(0, 2).map(s => s.id).sort(), [ids.gm, Number(sent.find(s => s.id !== ids.gm && s.id !== ids.guen).id)].sort());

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

test('아이디어 답글: 대표가 달면 저장되고 쓴 사람에게 알림, 쓴 사람이 달면 대표에게, 직원(매니저 아님)은 못 씀, 예전 코멘트는 답글로 옮김', async () => {
  await withServer(async ({ db, call, ck, ids, sent }) => {
    const B = ck(0, '', true), G = ck(ids.guen, '구엔'), R = ck(ids.rec, '가나');
    const a = await (await call('POST', '/ideas', G, { title: '인스타 후기 이벤트' })).json();
    sent.length = 0;
    const r = await call('POST', '/daily/reply', B, { kind: 'idea', ref_id: a.id, text: '좋아요, 다음 주 시작' });
    assert.strictEqual(r.status, 200);
    const until = async f => { for (let n = 0; n < 100 && !f(); n++) await new Promise(x => setTimeout(x, 100)); };
    await until(() => sent.some(s => s.id === ids.guen));
    const toG = sent.find(s => s.id === ids.guen);
    assert.ok(toG && /아이디어/.test(toG.text) && /다음 주 시작/.test(toG.text) && /인스타 후기/.test(toG.text));
    let d = await (await call('GET', '/ideas', G)).json();
    assert.deepStrictEqual(d.items.find(i => i.id === a.id).replies.map(x => [x.name, x.text]), [['대표', '좋아요, 다음 주 시작']]);
    sent.length = 0;
    assert.strictEqual((await call('POST', '/daily/reply', G, { kind: 'idea', ref_id: a.id, text: '네' })).status, 200);
    const boss0 = db.prepare("SELECT id FROM report_users WHERE role='boss'").get().id;
    await until(() => sent.some(s => s.id === boss0));
    const boss = db.prepare("SELECT id FROM report_users WHERE role='boss'").get().id;
    assert.ok(sent.some(s => s.id === boss));
    assert.strictEqual((await call('POST', '/daily/reply', R, { kind: 'idea', ref_id: a.id, text: 'x' })).status, 403);
  });
});

test('아이디어 공유: 대표가 올려도 매니저 전원에게, 채팅에 낀 다른 매니저도 회신 알림', async () => {
  await withServer(async ({ call, ck, ids, sent }) => {
    const B = ck(0, '', true), G = ck(ids.guen, '구엔'), M = ck(ids.gm, '미가');
    const a = await (await call('POST', '/ideas', B, { title: '연말 이벤트' })).json();
    assert.deepStrictEqual(sent.map(s => s.id).sort(), [ids.guen, ids.gm].sort());
    sent.length = 0;
    assert.strictEqual((await call('POST', '/daily/reply', G, { kind: 'idea', ref_id: a.id, text: '좋아요' })).status, 200);
    const until = async f => { for (let n = 0; n < 100 && !f(); n++) await new Promise(x => setTimeout(x, 100)); };
    sent.length = 0;
    assert.strictEqual((await call('POST', '/daily/reply', M, { kind: 'idea', ref_id: a.id, text: '저도 찬성' })).status, 200);
    await until(() => sent.some(s => s.id === ids.guen));
    assert.ok(sent.some(s => s.id === ids.guen));   // 먼저 대화한 구엔도 받음
  });
});
