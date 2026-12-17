const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const cookieParser = require('cookie-parser');
const Database = require('better-sqlite3');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const createReportRoutes = require('../report-simple');
const createAlarm = require('../alarm');

// 일일보고 글 답글 + 🔔 알림함 (2026-12-16 대표: "구엔이 여자 사우나 문 고장났다고 올렸는데 그 글에 답을 할 수가 없다",
//   "폰 아이콘에 숫자가 보이는데 들어가면 안 보인다")
const SECRET = 'test-secret';
function makeServer(sent, useAlarm) {
  const db = new Database(':memory:');
  db.exec(`CREATE TABLE report_users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, pin_hash TEXT NOT NULL, is_active INTEGER DEFAULT 1)`);
  db.prepare("INSERT INTO report_users (name, pin_hash) VALUES (?,?)").run('구엔', bcrypt.hashSync('x', 10));
  db.prepare("INSERT INTO report_users (name, pin_hash) VALUES (?,?)").run('잉해', bcrypt.hashSync('x', 10));
  const fake = async (to, text, title, opt) => { sent.push({ to, text, title, opt }); return true; };
  const notify = useAlarm ? createAlarm(db, { secret: SECRET, send: async () => true, pushTo: async () => 0 }).notify : fake;
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/report', createReportRoutes(db, { secret: SECRET, bossPw: 'b', today: () => '2026-12-16', notify, translate: async (t) => '[번역] ' + t }));
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api/report`;
  const call = (method, p, cookie, body) => fetch(base + p, { method, headers: { 'Content-Type': 'application/json', cookie }, body: body ? JSON.stringify(body) : undefined });
  // 구엔 = 피트니스 매니저
  db.prepare("UPDATE report_users SET job='피트-매니저' WHERE id=1").run();
  db.prepare("INSERT INTO report_daily_log (site, rdate, staff_id, data) VALUES ('피트니스','2026-12-12',1,?)")
    .run(JSON.stringify({ main_work: 'Эмэгтэй сауны хаалга эвдэрсэн' }));
  return { db, server, call };
}
const B = 'report_sess=' + jwt.sign({ isBoss: true }, SECRET, { expiresIn: '1d' });
const S = 'report_sess=' + jwt.sign({ staff_id: 1, name: '구엔', isBoss: false }, SECRET, { expiresIn: '1d' });
const O = 'report_sess=' + jwt.sign({ staff_id: 2, name: '잉해', isBoss: false }, SECRET, { expiresIn: '1d' });
const wait = () => new Promise(r => setTimeout(r, 50));

test('대표가 구엔 보고 글에 답글 → 구엔에게 알림(그날 일일보고 링크), 한눈에·일일보고 목록에 답글이 붙는다', async () => {
  const sent = [];
  const { db, server, call } = makeServer(sent);
  try {
    const logId = db.prepare("SELECT id FROM report_daily_log").get().id;
    const r = await call('POST', '/daily/reply', B, { kind: 'site', ref_id: logId, text: '내일 수리 기사 부르세요' });
    assert.equal(r.status, 200);
    const j = await r.json();
    assert.equal(j.replies.length, 1);
    assert.equal(j.replies[0].by_boss, true);
    assert.equal(j.replies[0].mine, true);
    await wait();
    const toG = sent.filter(s => s.to === 1);
    assert.equal(toG.length, 1);
    assert.match(toG[0].text, /사우나|сауны/);
    assert.match(toG[0].text, /내일 수리 기사/);
    assert.equal(toG[0].opt.link, 'rep:2026-12-12#site:' + logId);

    const rec = await (await call('GET', '/daily/recent?date=2026-12-12', B)).json();
    const e = rec.items.find(x => x.id === logId);
    assert.equal(e.replies.length, 1);

    // 구엔도 자기 일일보고 탭에서 답글을 보고, 다시 답할 수 있다 → 대표에게 알림
    const d = await (await call('GET', '/daily?date=2026-12-12', S)).json();
    const site = d.sites.find(s => s.site === '피트니스');
    assert.equal(site.log[0].replies.length, 1);
    assert.equal(site.log[0].replies[0].mine, false);
    const boss = db.prepare("SELECT id FROM report_users WHERE role='boss'").get().id;
    const r2 = await call('POST', '/daily/reply', S, { kind: 'site', ref_id: logId, text: 'Маргааш засуулна' });
    assert.equal(r2.status, 200);
    await wait();
    assert.ok(sent.some(s => s.to === boss && /Маргааш/.test(s.text)));
  } finally { server.close(); }
});

test('다른 직원은 남의 보고에 답글 못 단다 · 빈 글 400 · 지우기는 본인(대표)만', async () => {
  const sent = [];
  const { db, server, call } = makeServer(sent);
  try {
    const logId = db.prepare("SELECT id FROM report_daily_log").get().id;
    assert.equal((await call('POST', '/daily/reply', O, { kind: 'site', ref_id: logId, text: 'x' })).status, 403);
    assert.equal((await call('POST', '/daily/reply', B, { kind: 'site', ref_id: logId, text: '  ' })).status, 400);
    assert.equal((await call('POST', '/daily/reply', B, { kind: 'site', ref_id: 9999, text: 'x' })).status, 404);
    const { replies } = await (await call('POST', '/daily/reply', B, { kind: 'site', ref_id: logId, text: '확인' })).json();
    assert.equal((await call('DELETE', `/daily/reply/${replies[0].id}`, S)).status, 403);
    const del = await call('DELETE', `/daily/reply/${replies[0].id}`, B);
    assert.equal(del.status, 200);
    assert.equal((await del.json()).replies.length, 0);
  } finally { server.close(); }
});

test('🔔 알림함 — 보낸 알림이 쌓이고(받을 곳 없어도), 안 읽은 수 → 읽음 처리', async () => {
  const { db, server, call } = makeServer([], true);
  try {
    const logId = db.prepare("SELECT id FROM report_daily_log").get().id;
    await call('POST', '/daily/reply', B, { kind: 'site', ref_id: logId, text: '내일 수리 기사 부르세요' });
    await wait();
    let n = await (await call('GET', '/notifs', S)).json();
    assert.equal(n.unread, 1);
    assert.equal(n.items[0].link, 'rep:2026-12-12#site:' + logId);
    assert.match(n.items[0].title, /대표 답글/);
    // 남의 알림은 안 보인다
    assert.equal((await (await call('GET', '/notifs', O)).json()).items.length, 0);
    await call('POST', '/notifs/read', S);
    n = await (await call('GET', '/notifs', S)).json();
    assert.equal(n.unread, 0);
    assert.equal(n.items.length, 1);
  } finally { server.close(); }
});

test('미가 총괄 보고에도 답글 — 대표가 달면 미가 /gm-daily 에 보이고, 미가가 답하면 대표에게 알림', async () => {
  const sent = [];
  const { db, server, call } = makeServer(sent);
  try {
    db.prepare("INSERT INTO report_users (name, pin_hash, job) VALUES ('미가','x','총매니저')").run();
    const mid = db.prepare("SELECT id FROM report_users WHERE name='미가'").get().id;
    const M = 'report_sess=' + jwt.sign({ staff_id: mid, name: '미가', isBoss: false }, SECRET, { expiresIn: '1d' });
    assert.equal((await call('POST', '/gm-daily', M, { date: '2026-12-16', done: '두 사업장 점검' })).status, 200);
    const gid = db.prepare("SELECT id FROM report_gm_daily").get().id;
    assert.equal((await call('POST', '/daily/reply', B, { kind: 'gm', ref_id: gid, text: '수고했어요' })).status, 200);
    await wait();
    assert.ok(sent.some(s => s.to === mid && /수고했어요/.test(s.text)));
    const g = await (await call('GET', '/gm-daily?date=2026-12-16', M)).json();
    assert.equal(g.cards[0].entries[0].replies.length, 1);
    assert.equal((await call('POST', '/daily/reply', M, { kind: 'gm', ref_id: gid, text: 'Ойлголоо' })).status, 200);
    await wait();
    const boss = db.prepare("SELECT id FROM report_users WHERE role='boss'").get().id;
    assert.ok(sent.some(s => s.to === boss && /Ойлголоо/.test(s.text)));
    // 다른 직원은 총괄 보고에 못 단다
    assert.equal((await call('POST', '/daily/reply', O, { kind: 'gm', ref_id: gid, text: 'x' })).status, 403);
  } finally { server.close(); }
});

test('그날 체크한 일에 답글(kind day) — 날짜별로 따로, 본인·대표만, 알림 링크 그날', async () => {
  const sent = [];
  const { db, server, call } = makeServer(sent);
  try {
    const r = await call('POST', '/daily/reply', B, { kind: 'day', ref_id: 1, date: '2026-12-16', text: '오늘 체크 잘했어요' });
    assert.equal(r.status, 200);
    assert.equal((await r.json()).replies.length, 1);
    await wait();
    const m = sent.find(s => s.to === 1);
    assert.ok(m && /체크한 일/.test(m.text) && m.opt.link === 'rep:2026-12-16#day:1');
    // 다른 날짜엔 안 섞인다
    const r2 = await call('POST', '/daily/reply', B, { kind: 'day', ref_id: 1, date: '2026-12-15', text: '어제 것' });
    assert.equal((await r2.json()).replies.length, 1);
    // 구엔 본인 /daily 에 그날 답글
    const d = await (await call('GET', '/daily?date=2026-12-16', S)).json();
    assert.equal(d.sites.find(s => s.site === '피트니스').day_replies.length, 1);
    assert.equal((await call('POST', '/daily/reply', S, { kind: 'day', ref_id: 1, date: '2026-12-16', text: 'Баярлалаа' })).status, 200);
    assert.equal((await call('POST', '/daily/reply', O, { kind: 'day', ref_id: 1, date: '2026-12-16', text: 'x' })).status, 403);
    assert.equal((await call('POST', '/daily/reply', B, { kind: 'day', ref_id: 1, text: 'x' })).status, 404);   // 날짜 없음
  } finally { server.close(); }
});

test('답글 바로 보기 — GET /daily/replies 로 여러 글 답글 한 번에(볼 수 없는 글은 빠짐), 알림 링크에 글 위치, 알림 하나만 읽음', async () => {
  const sent = [];
  const { db, server, call } = makeServer(sent);
  try {
    const logId = db.prepare("SELECT id FROM report_daily_log").get().id;
    await call('POST', '/daily/reply', B, { kind: 'site', ref_id: logId, text: '수리 기사 불러요' });
    await call('POST', '/daily/reply', B, { kind: 'day', ref_id: 1, date: '2026-12-16', text: '체크 굿' });
    await wait();
    assert.equal(sent.find(s => s.to === 1).opt.link, 'rep:2026-12-12#site:' + logId);
    const k = encodeURIComponent(`site:${logId},day:1:2026-12-16,site:9999,bad`);
    const j = await (await call('GET', '/daily/replies?k=' + k, S)).json();
    assert.equal(j['site:' + logId].length, 1);
    assert.equal(j['day:1:2026-12-16'].length, 1);
    assert.ok(!('site:9999' in j));
    assert.deepEqual(await (await call('GET', '/daily/replies?k=' + k, O)).json(), {});   // 남의 글
  } finally { server.close(); }
});
