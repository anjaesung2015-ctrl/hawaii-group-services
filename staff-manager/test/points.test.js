// 🏅 직원 점수 (points.js, 2026-12-24) — 보고 50 + 점검 50
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm');
const express = require('express');
const cookieParser = require('cookie-parser');
const Database = require('better-sqlite3');
const jwt = require('jsonwebtoken');
const createReportRoutes = require('../report-simple');
const { monthScore, slotOf } = require('../points');
const { loadApp } = require('./apphost');
const S = 's', JPEG = 'data:image/jpeg;base64,' + Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1]).toString('base64');
const N = [['Gana', '피트-리셉션'], ['Subda', '피트-리셉션'], ['Guen', '피트-매니저'], ['Miga', '총매니저'], ['Tulgaa', '센터-매니저'], ['Inh', '센터-청소']];
const tok = o => 'report_sess=' + jwt.sign(o, S);
const [GANA, SUB, GUEN, MIGA, TUL, INH] = N.map(([name], i) => tok({ staff_id: i + 1, name, isBoss: false })), B = tok({ isBoss: true });
const next = (d, n = 1) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const OK5 = [true, true, true, true, true];
async function run(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pts-')), st = { now: '2027-01-04 10:00:00' }, sent = [], db = new Database(':memory:');
  db.exec('CREATE TABLE report_users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, pin_hash TEXT NOT NULL, is_active INTEGER DEFAULT 1)');
  for (const [n] of N) db.prepare("INSERT INTO report_users (name, pin_hash) VALUES (?, 'x')").run(n);
  const router = createReportRoutes(db, { secret: S, bossPw: 'b', today: () => st.now.slice(0, 10), clock: () => st.now.slice(11, 16), ptsNow: () => st.now, random: () => 0, photoDir: dir, photoAlertMs: 5, translate: async t => t,
    notify: async (id, text, title) => { sent.push({ id, text, title }); return true; } });
  N.forEach(([, j], i) => db.prepare('UPDATE report_users SET job=? WHERE id=?').run(j, i + 1));
  const app = express(); app.use(express.json({ limit: '8mb' })); app.use(cookieParser()); app.use('/r', router);
  const server = app.listen(0);
  const call = async (m, p, c, b) => { const r = await fetch(`http://127.0.0.1:${server.address().port}/r${p}`, { method: m, headers: { 'Content-Type': 'application/json', cookie: c }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, j: await r.json().catch(() => null) }; };
  const shift = (id, d, a = '09:00', z = '18:00') => db.prepare('INSERT OR REPLACE INTO report_shifts (staff_id, wdate, start, end) VALUES (?,?,?,?)').run(id, d, a, z);
  // 보고 3개를 at 시각에 낸다
  const report = (id, d, at) => { for (const k of ['open', 'close']) db.prepare("INSERT INTO report_photos (item_id, staff_id, rdate, kind, taken_at, file, up_at) VALUES (0,?,?,?,?,'',?)").run(id, d, k, at.slice(0, 16), at); db.prepare("INSERT INTO report_staff_daily (staff_id, rdate, at, data) VALUES (?,?,?,'{}')").run(id, d, at); };
  // 한 달 채우기: pat 은 날마다 +1/0/-1
  const fill = (id, from, pat) => pat.forEach((p, i) => { const d = next(from, i); shift(id, d); if (p === 1) report(id, d, d + ' 17:00:00'); if (p === 0) report(id, d, next(d) + ' 01:30:00'); });
  const rank = async (m, id) => { const j = (await call('GET', '/pts/rank?month=' + m, B)).j; return id ? j.list.find(x => x.id === id) : j; };
  try { await fn({ db, st, call, sent, shift, report, fill, rank, points: router.points }); } finally { await new Promise(r => setTimeout(r, 10)); server.close(); fs.rmSync(dir, { recursive: true, force: true }); }
}
const pat = (a, z, m) => [...Array(a).fill(1), ...Array(z).fill(0), ...Array(m).fill(-1)];

test('계산식: 대표가 준 예시', () => {
  const a = monthScore({ sum: 19, days: 22, checks: [5, 5, 4, 4] });
  assert.deepEqual([a.pct, a.a, a.b, a.total, a.coupon], [86, 43.2, 45, 88.2, true]);
  const b = monthScore({ sum: 18, days: 20, checks: [] });
  assert.deepEqual([b.pct, b.a, b.b, b.total, b.coupon], [90, 45, null, null, true]);
  const c = monthScore({ sum: 17, days: 22, checks: [5] });
  assert.deepEqual([c.pct, c.coupon], [77, false]);
  assert.equal(monthScore({ sum: 16, days: 20, checks: [5] }).coupon, true, '딱 80%');
  assert.equal(monthScore({ sum: -9, days: 10, checks: [5] }).a, 0, '최저 0점');
  assert.deepEqual(['2027-01-07', '2027-01-08', '2027-01-31'].map(d => slotOf(d).from), ['2027-01-01', '2027-01-08', '2027-01-22']);
});

test('실제 기록으로: 22일 근무 +1×20, 0×1, -1×1 → 19 · 86% · 쿠폰 / 휴가 2일은 불이익 없음 / 17 → 77%', () => run(async ({ st, call, fill, rank }) => {
  fill(1, '2027-01-01', pat(20, 1, 1));
  fill(2, '2027-01-01', pat(18, 2, 2));
  fill(6, '2027-01-01', pat(18, 3, 1));
  assert.equal((await call('POST', '/pts/excuse', GUEN, { staff_id: 2, kind: 'leave', from: '2027-01-21', to: '2027-01-22' })).s, 200);
  st.now = '2027-01-28 03:00:00';
  let x = await rank('2027-01', 1);
  assert.deepEqual([x.days, x.plus, x.zero, x.minus, x.sum, x.pct, x.a, x.coupon], [22, 20, 1, 1, 19, 86, 43.2, true]);
  x = await rank('2027-01', 2); assert.deepEqual([x.days, x.sum, x.pct, x.a, x.coupon], [20, 18, 90, 45, true]);
  x = await rank('2027-01', 6); assert.deepEqual([x.sum, x.pct, x.coupon, x.why], [17, 77, false, 'review']);
  await call('POST', '/pts/excuse/cancel', GUEN, { staff_id: 2, date: '2027-01-21' });
  x = await rank('2027-01', 2); assert.deepEqual([x.days, x.sum], [21, 17], '휴가를 지우면 다시 계산');
}));

test('하루: 새벽 2시에 확정, 두 번 안 들어감, 자정 넘겨 올린 사진은 0점', () => run(async ({ db, st, call, shift, points }) => {
  const d = '2027-01-04', n = () => db.prepare('SELECT COUNT(*) n FROM report_pt_day').get().n, pt = () => db.prepare('SELECT pts FROM report_pt_day WHERE staff_id=1 AND sdate=?').get(d);
  shift(1, d);
  const items = (await call('GET', `/items?period=today&date=${d}`, GANA)).j, it = re => items.find(i => re.test(i.title)).id;
  const ph = id => call('POST', `/items/${id}/photo`, GANA, { data: JPEG });
  const open = it(/셋팅 완료/), close = it(/마감 인증/), other = items.find(i => !i.tpl_photo && !i.tpl_photo_opt).id;
  assert.equal((await ph(open)).s, 200);
  assert.equal((await call('GET', '/pts/me', GANA)).j.today.done.filter(Boolean).length, 1);
  st.now = '2027-01-05 01:00:00';
  points.tick(); assert.equal(n(), 0, '2시 전에는 확정 안 함');
  assert.equal((await ph(other)).s, 403, '다른 줄은 어제 것 못 올림');
  assert.equal((await ph(close)).s, 200);
  assert.equal((await call('GET', '/pts/me', GANA)).j.late.date, d);
  db.prepare("INSERT INTO report_staff_daily (staff_id, rdate, at, data) VALUES (1,?,'2027-01-05 01:10:00','{}')").run(d);
  st.now = '2027-01-05 02:00:00';
  assert.equal((await ph(close)).s, 403, '2시부터 잠금');
  points.tick(); points.tick(); points.recalc();
  assert.equal(n(), 1); assert.equal(pt().pts, 0);
  shift(1, d, '18:00', '02:00'); points.tick(); assert.equal(pt().pts, 1, '근무표를 고치면 다시 계산');
  db.prepare('DELETE FROM report_shifts').run(); points.tick(); assert.equal(n(), 0);
}));

test('점검: 월 4회 구간마다 1번, 5문항+사진, 쉬는 날이면 다시 뽑기, 권한', () => run(async ({ db, st, call, sent, shift, points, rank, report }) => {
  for (let i = 0; i < 31; i++) shift(1, next('2027-01-01', i));
  st.now = '2027-01-04 08:00:00'; points.tick();
  let c = db.prepare('SELECT * FROM report_pt_check WHERE staff_id=1').get();
  assert.equal(c.cdate, '2027-01-04'); await new Promise(r => setTimeout(r, 5)); assert.equal(sent.filter(x => /불시 점검/.test(x.title)).length, 0, '근무 시작 전엔 알림 없음');
  await call('POST', '/pts/excuse', GUEN, { staff_id: 1, kind: 'sick', from: '2027-01-04' });
  points.tick(); assert.equal(db.prepare('SELECT cdate FROM report_pt_check').get().cdate, '2027-01-05');
  st.now = '2027-01-05 09:05:00'; points.tick(); points.tick(); await new Promise(r => setTimeout(r, 5));
  assert.deepEqual(sent.filter(x => /불시 점검/.test(x.title)).map(x => x.id), [3], '그 사업장 매니저에게 한 번만');
  const post = (k, b) => call('POST', '/pts/check/' + c.id, k, b);
  assert.equal((await post(TUL, { answers: OK5, data: JPEG })).s, 403);
  assert.equal((await post(GANA, { answers: OK5, data: JPEG })).s, 403);
  assert.equal((await post(GUEN, { answers: OK5 })).j.error, 'photo_required');
  assert.equal((await post(GUEN, { answers: [true], data: JPEG })).j.error, 'answer_all');
  assert.equal((await post(GUEN, { answers: [true, true, true, true, false], data: JPEG })).s, 200);
  assert.equal((await post(GUEN, { answers: OK5, data: JPEG })).s, 409);
  for (const d of ['2027-01-09', '2027-01-16', '2027-01-23', '2027-01-30']) { st.now = d + ' 10:00:00'; points.tick(); }
  assert.equal(db.prepare("SELECT COUNT(*) n FROM report_pt_check WHERE cdate LIKE '2027-01%'").get().n, 4);
  assert.equal((await rank('2027-01', 1)).b, 40);
}));

test('가짜 보고 -3 (사유 필수) · 이의 제기 3일 · 받아들이면 고쳐짐', () => run(async ({ db, st, call, shift, report, rank }) => {
  for (const d of ['2027-01-04', '2027-01-05', '2027-01-06']) shift(1, d);
  report(1, '2027-01-04', '2027-01-04 17:00:00');
  st.now = '2027-01-07 10:00:00';
  const fk = b => call('POST', '/pts/fake', GUEN, { staff_id: 1, date: '2027-01-04', ...b });
  assert.equal((await fk({})).j.error, 'reason_required');
  assert.equal((await fk({ reason: 'x', date: '2027-01-03' })).j.error, 'not_workday');
  assert.equal((await fk({ reason: 'хуучин зураг' })).s, 200);
  assert.equal((await fk({ reason: 'x' })).s, 409);
  assert.equal((await rank('2027-01', 1)).sum, -5);
  const ap = (ref, text = 'үгүй') => call('POST', '/pts/appeal', GANA, { kind: 'day', ref, text });
  assert.equal((await ap('2027-01-04')).s, 200);
  assert.equal((await ap('2027-01-04')).s, 409);
  assert.equal((await ap('2027-01-05')).s, 200);
  const rs = (k, ref, ok) => call('POST', '/pts/appeal/resolve', k, { staff_id: 1, kind: 'day', ref, ok }).then(r => r.s);
  assert.equal(await rs(GUEN, '2027-01-04', false), 403, '확정한 사람은 거절 못 함');
  assert.equal(await rs(TUL, '2027-01-04', true), 403);
  assert.equal(await rs(MIGA, '2027-01-04', true), 200);
  assert.equal(await rs(MIGA, '2027-01-05', true), 200);
  const x = await rank('2027-01', 1); assert.deepEqual([x.sum, x.fakes], [1, 0]);   // +1, +1(이의), -1
  st.now = '2027-01-11 10:00:00'; assert.equal((await ap('2027-01-06')).j.error, 'too_late');
}));

test('이달의 사원: 조건·동점·승인·발표·지급, 두 번 연속까지', () => run(async ({ db, st, call, sent, fill, rank, points }) => {
  fill(1, '2027-01-01', pat(12, 0, 0)); fill(2, '2027-01-01', pat(12, 0, 0)); fill(6, '2027-01-01', pat(9, 0, 0));
  for (const id of [1, 2, 6]) db.prepare("INSERT INTO report_pt_check (staff_id, week, cdate, score, answers, at) VALUES (?,'2027-01-08','2027-01-08',5,'[]','2027-01-08 10:00:00')").run(id);
  const aw = (id, k = B, month = '2027-01') => call('POST', '/pts/award', k, { month, staff_id: id });
  st.now = '2027-01-31 10:00:00'; assert.equal((await aw(1)).j.error, 'not_ended');
  st.now = '2027-02-01 09:00:00'; points.tick(); points.tick(); await new Promise(r => setTimeout(r, 5));
  const boss = db.prepare("SELECT id FROM report_users WHERE role='boss'").get().id, msg = sent.filter(x => x.id === boss);
  assert.equal(msg.length, 1); assert.match(msg[0].text, /Gana 100점/); assert.match(msg[0].text, /동점/);
  const r = await rank('2027-01'); assert.deepEqual([r.tied, r.list.find(x => x.id === 6).why], [[1, 2], 'few_days']);
  assert.ok(!r.list.some(x => [3, 4, 5].includes(x.id)), '매니저 제외');
  assert.equal((await aw(1, MIGA)).s, 403); assert.equal((await aw(6)).s, 400);
  sent.length = 0;
  assert.equal((await aw(2)).s, 200); assert.equal((await aw(1)).s, 409);
  await new Promise(x => setTimeout(x, 5)); assert.equal(sent.length, 6); assert.match(sent[0].text, /Subda/);
  assert.equal((await call('POST', '/pts/award/paid', B, { month: '2027-01' })).s, 200);
  assert.equal((await call('POST', '/pts/award/paid', B, { month: '2027-01' })).s, 409);
  db.prepare("INSERT INTO report_pt_award (month, staff_id, bonus) VALUES ('2027-02',2,100000)").run();
  fill(2, '2027-03-01', pat(12, 0, 0)); st.now = '2027-03-20 10:00:00';
  db.prepare("INSERT INTO report_pt_check (staff_id, week, cdate, score, answers, at) VALUES (2,'2027-03-08','2027-03-08',5,'[]','x')").run();
  assert.equal((await rank('2027-03', 2)).why, 'streak');
}));

test('12월은 시험: 대표만 보고, 직원에게는 안 보이고 승인도 안 됨', () => run(async ({ st, call, fill, rank, sent, points }) => {
  fill(1, '2026-12-01', pat(12, 0, 0)); st.now = '2026-12-24 10:00:00';
  assert.deepEqual((await call('GET', '/pts/me', GANA)).j, { live: false });
  for (const k of [GANA, GUEN, MIGA]) assert.equal((await call('GET', '/pts/rank', k)).s, 403);
  assert.equal((await call('GET', '/pts/mgr', GANA)).s, 403);
  const r = await rank('2026-12'); assert.deepEqual([r.test, r.list.find(x => x.id === 1).sum], [true, 12]);
  st.now = '2027-01-01 09:00:00'; assert.equal((await call('POST', '/pts/award', B, { month: '2026-12', staff_id: 1 })).j.error, 'test_month');
  points.tick(); await new Promise(x => setTimeout(x, 5)); assert.ok(sent.some(x => /시험 계산/.test(x.text)));
  assert.ok(!sent.some(x => x.id === 1));
}));

test('매니저 화면: 오늘 미보고자·근무표 없는 직원, 자기 사업장만', () => run(async ({ call, shift }) => {
  shift(1, '2027-01-04');
  let d = (await call('GET', '/pts/mgr', GUEN)).j;
  assert.deepEqual([d.miss.map(x => x.name), d.noShift, d.staff.length], [['Gana'], ['Subda'], 2]);
  d = (await call('GET', '/pts/mgr', TUL)).j; assert.deepEqual(d.staff.map(x => x.name), ['Inh']);
  assert.ok(!JSON.stringify(d).includes('"total"'));
}));

test('화면: 세 화면이 그려지고 글은 이스케이프', () => {
  const ctx = loadApp();
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'points.js'), 'utf8'), ctx);
  const go = (f, d) => { ctx.__d = d; return vm.runInContext(f + '(__d)', ctx); };
  assert.equal(go('ptsMineHtml', { live: false }), '');
  const me = go('ptsMineHtml', { live: true, today: { end: '18:00', done: [true, false, false], pts: null }, score: { total: 40, a: 40, b: null }, coupon: { left: 3 }, items: [{ kind: 'day', ref: '2027-01-04', date: '2027-01-04', pts: -3, reason: '<b>x', until: '2027-01-08' }] });
  assert.ok(me.includes('&lt;b&gt;x') && me.includes('data-ptsap') && me.includes('<b>3</b>'));
  const base = { today: '2027-01-04', slot: { from: '2027-01-01', to: '2027-01-07' }, staff: [], miss: [], noShift: ['A'], review: [], excuses: [], fakes: [], appeals: [{ staff_id: 1, kind: 'day', ref: 'x', date: '2027-01-04', name: 'N', text: 't', own: true }], checks: [{ id: 1, name: 'N', cdate: '2027-01-04', score: null }] };
  const m = go('ptsMgrHtml', base); assert.equal((m.match(/data-q=/g) || []).length, 5); assert.ok(!m.includes('data-ptsar="0"'));
  const row = { id: 1, name: 'N', label: 'l', total: 88.2, a: 43.2, b: 45, sum: 19, days: 22, pct: 86, plus: 20, zero: 1, minus: 1, fakes: 0, coupon: true, checks: [{ cdate: '2027-01-04', score: 5 }], rows: [{ date: '2027-01-04', pts: 1, end: '18:00', times: ['2027-01-04 09:00:00', null, null] }] };
  const k = go('ptsRankHtml', { month: '2027-01', current: '2027-02', ended: true, list: [row], tied: [1], coupon: 20000, bonus: 100000 });
  assert.ok(k.includes('88.2') && k.includes('data-ptsaw="1"') && k.includes('86%'));
});
