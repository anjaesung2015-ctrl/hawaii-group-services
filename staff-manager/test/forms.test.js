// 테무진 평일 체크리스트 — 회사 연락·매점 판매·점검표·주간 현황 (forms.js, 2026-12-24)
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm');
const express = require('express');
const cookieParser = require('cookie-parser');
const Database = require('better-sqlite3');
const jwt = require('jsonwebtoken');
const createReportRoutes = require('../report-simple');
const first = require('../tools/checklist-20261224'), tem = require('../tools/checklist-temuujin-20261224');
const { loadApp } = require('./apphost');
const S = 's', JPEG = 'data:image/jpeg;base64,' + Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1]).toString('base64');
const N = [['Temuujin', '센터-카운터'], ['미가', '총매니저'], ['Tulgaa', '센터-매니저'], ['구엔', '피트-매니저'], ['잉해', '센터-청소']];
const tok = o => 'report_sess=' + jwt.sign(o, S);
const [TEM, MIGA, TUL, GUEN, INH] = N.map(([name], i) => tok({ staff_id: i + 1, name, isBoss: false })), B = tok({ isBoss: true });
const MON = '2026-12-28', TUE = '2026-12-29', WED = '2026-12-30', THU = '2026-12-31', FRI = '2026-12-25', SAT = '2026-12-26';
async function run(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'frm-')), st = { today: MON }, db = new Database(':memory:');
  db.exec('CREATE TABLE report_users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, pin_hash TEXT NOT NULL, is_active INTEGER DEFAULT 1)');
  for (const [n] of N) db.prepare("INSERT INTO report_users (name, pin_hash) VALUES (?, 'x')").run(n);
  const o = { secret: S, bossPw: 'b', today: () => st.today, photoDir: dir, photoAlertMs: 5, clock: () => '10:00', translate: async t => t, notify: async () => true };
  createReportRoutes(db, o);
  N.forEach(([, j], i) => db.prepare('UPDATE report_users SET job=? WHERE id=?').run(j, i + 1));
  db.prepare("INSERT INTO report_job_edits (job_key, action, when_, ko, mn) VALUES ('피트-매니저','add','금','청소 및 위생용품 재고를 확인한다.','x')").run();
  first.apply(db, '2026-12-01');
  const made = tem.apply(db, '2026-12-01');
  const app = express(); app.use(express.json({ limit: '8mb' })); app.use(cookieParser()); app.use('/r', createReportRoutes(db, o));
  const server = app.listen(0);
  const call = (m, p, c, b) => fetch(`http://127.0.0.1:${server.address().port}/r${p}`, { method: m, headers: { 'Content-Type': 'application/json', cookie: c }, body: b ? JSON.stringify(b) : undefined });
  const items = async (c, d) => { st.today = d; return (await call('GET', `/items?period=today&date=${d}`, c)).json(); };
  const done = id => db.prepare('SELECT done FROM report_items WHERE id=?').get(id).done;
  try { await fn({ db, st, call, items, done, made }); } finally { server.close(); fs.rmSync(dir, { recursive: true, force: true }); }
}
const find = (l, re) => l.find(i => re.test(i.title));
const C = (company, x) => ({ company, person: 'Бат', phone: '99112233', reply: 'Бодож үзнэ', next_date: '2026-12-30', ...x });

test('평일만, 요일별로 나오고 기계 청소는 테무진에게만', () => run(async ({ db, items, made }) => {
  assert.equal(made.filter(r => r[0] === '추가').length, 6);
  assert.equal(made.filter(r => r[0] === '옮김').length, 3);
  assert.ok(tem.apply(db, FRI).every(r => r[0] === '이미 있음'));
  const n = {};
  for (const d of [FRI, SAT, MON, TUE, WED, THU]) n[d] = (await items(TEM, d)).filter(i => tem.ROWS.some(r => r[1] === i.title)).length;
  assert.deepEqual(n, { [FRI]: 4, [SAT]: 0, [MON]: 3, [TUE]: 3, [WED]: 3, [THU]: 3 });
  const inh = await items(INH, MON);
  assert.ok(!find(inh, /[①②③]/) && find(await items(INH, TUE), /마른 대걸레/));
  assert.equal(find(await items(TEM, MON), /가장자리/).tpl_when_mn, 'Да·Лх·Ба');
}));

test('회사 연락: 3곳이면 완료, 지우면 다시 미완료, 같은 회사·빠진 칸은 거절', () => run(async ({ items, call, done }) => {
  const id = find(await items(TEM, MON), /주변 공장/).id;
  const add = (c, b) => call('POST', '/contacts', c, b).then(r => r.status);
  assert.equal((await call('PATCH', '/items/' + id, TEM, { done: true })).status, 403);
  assert.equal(await add(TEM, C('A')), 200);
  assert.equal(await add(TEM, C('a')), 409);
  for (const bad of [C(''), C('X', { phone: '' }), C('X', { reply: '' }), C('X', { next_date: '2026-02-31' })]) assert.equal(await add(TEM, bad), 400);
  for (const c of [INH, MIGA, B]) assert.equal(await add(c, C('Z')), 403);
  await add(TEM, C('B')); assert.equal(done(id), 0);
  await add(TEM, C('C', { next_date: '' })); assert.equal(done(id), 1);
  const f = await (await call('GET', '/forms/' + id, TEM)).json();
  assert.deepEqual([f.rows.length, f.edit], [3, true]);
  assert.equal((await call('DELETE', '/contacts/' + f.rows[2].id, MIGA)).status, 403);
  await call('DELETE', '/contacts/' + f.rows[2].id, TEM); assert.equal(done(id), 0);
  assert.equal((await (await call('GET', '/forms/' + id, MIGA)).json()).edit, false);
  assert.equal((await call('GET', '/forms/' + id, GUEN)).status, 403);
}));

test('주간 현황: 연락 수·성사 건수, 미가·대표·센터 매니저만, 성사는 표시한 주에 센다', () => run(async ({ items, call, st }) => {
  await items(TEM, FRI);
  for (const c of ['A', 'B']) await call('POST', '/contacts', TEM, C(c));
  const wk = async (c, w) => (await call('GET', '/contacts' + (w ? '?week=' + w : ''), c)).json();
  let v = await wk(MIGA);
  assert.deepEqual([v.week, v.to, v.contacts, v.won, v.rows[0].name, v.rows[0].phone], ['2026-12-21', '2026-12-27', 2, 0, 'Temuujin', '99112233']);
  const idA = v.rows.find(r => r.company === 'A').id;
  st.today = WED;
  const due = await (await call('GET', '/forms/' + find(await items(TEM, WED), /주변 공장/).id, TEM)).json();
  assert.equal(due.due.length, 2, '다음 연락일이 된 곳');
  assert.equal((await call('PATCH', '/contacts/' + idA, MIGA, { won: true })).status, 403);
  assert.equal((await call('PATCH', '/contacts/' + idA, TEM, { won: true, reply: 'Гэрээ хийсэн' })).status, 200);
  assert.equal((await call('DELETE', '/contacts/' + idA, TEM)).status, 403, '지난 기록은 못 지움');
  v = await wk(B); assert.deepEqual([v.week, v.contacts, v.won, v.rows.length], [MON, 0, 1, 1]);
  v = await wk(TUL, FRI); assert.deepEqual([v.contacts, v.won], [2, 0]);
  for (const c of [GUEN, TEM, INH]) assert.equal((await call('GET', '/contacts', c)).status, 403);
  assert.equal((await call('GET', '/contacts?week=zz', MIGA)).status, 400);
}));

test('매점 판매 10칸, 점검표(고장은 사진), 금요일 사진 2장', () => run(async ({ items, call, done }) => {
  const s = find(await items(TEM, TUE), /매점 판매/).id, put = (id, b, c = TEM) => call('PUT', '/forms/' + id, c, b).then(r => r.status);
  await put(s, { top: ['1', '2', '3', '4', '5'], bottom: ['1'] }); assert.equal(done(s), 0);
  await put(s, { top: ['1', '2', '3', '4', '5'], bottom: ['a', 'b', 'c', 'd', 'e'] }); assert.equal(done(s), 1);
  assert.equal(await put(s, {}, MIGA), 403);
  const openPic = async d => call('POST', `/items/${(await items(TEM, d)).find(x => x.tpl_photo === 'open').id}/photo`, TEM, { data: JPEG });   // 출근 사진이 먼저 (2026-12-26~)
  const i = find(await items(TEM, THU), /점수판/).id;
  await call('POST', `/items/${i}/photo`, TEM, { data: JPEG }); assert.equal(done(i), 0);
  assert.equal((await openPic(THU)).status, 200);
  assert.equal(await put(s, {}), 403, '지난 날짜');
  assert.equal(await put(i, { ball: 'zz' }), 400);
  await put(i, { ball: 'ok', net: 'fixed', goal: 'ok', score: 'broken', note: 'x' }); assert.equal(done(i), 0);
  await call('POST', `/items/${i}/photo`, TEM, { data: JPEG }); assert.equal(done(i), 1);
  const p = find(await items(TEM, FRI), /주말 대회/).id;
  await openPic(FRI);
  await call('POST', `/items/${p}/photo`, TEM, { data: JPEG }); assert.equal(done(p), 0);
  await call('POST', `/items/${p}/photo`, TEM, { data: JPEG }); assert.equal(done(p), 1);
}));

test('화면: 기록 칸·주간 화면, 이름은 이스케이프, 보는 사람에겐 버튼 없음', () => {
  const ctx = loadApp();
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'forms.js'), 'utf8'), ctx);
  const go = (s, d) => { ctx.__d = d; return vm.runInContext(s, ctx); };
  const c = { id: 1, company: '<b>X', person: 'P', phone: '1', reply: 'R', cdate: MON, next_date: null, won_date: MON };
  const mine = go('frmHtml(5,__d)', { kind: 'contact', edit: true, need: 3, today: MON, rows: [c], due: [], past: [] });
  assert.ok(mine.includes('1/3') && mine.includes('&lt;b&gt;X') && mine.includes('data-frmadd') && mine.includes('data-frmdel'));
  const w = go('callsHtml(__d)', { week: MON, to: '2027-01-03', current: MON, need: 3, contacts: 12, won: 2, rows: [c] });
  assert.ok(w.includes('<b>12</b>') && w.includes('<b>2</b>') && !/data-frm(ed|won|del|add)/.test(w));
  assert.ok(go('frmHtml(5,__d)', { kind: 'inspect', edit: true, data: { score: 'broken' }, photos: 0 }).includes('사진을 올려야'));
  assert.ok(/data-frm="7"/.test(ctx.renderCheckItem({ id: 7, tpl_key: 'a|b', title: 'b', tpl_form: 'contact', item_date: MON })));
});
