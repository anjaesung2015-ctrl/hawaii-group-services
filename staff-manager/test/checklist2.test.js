// 2026-12-24 체크리스트 개편 — 요일 묶음·대회 날·시작일·사진/링크/2장·재고
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm');
const express = require('express');
const cookieParser = require('cookie-parser');
const Database = require('better-sqlite3');
const jwt = require('jsonwebtoken');
const createReportRoutes = require('../report-simple');
const { calc, isStockLine } = require('../stock');
const { PLAN, apply } = require('../tools/checklist-20261224');
const { loadApp } = require('./apphost');

const S = 'test-secret';
const JPEG = 'data:image/jpeg;base64,' + Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2]).toString('base64');
const tok = o => 'report_sess=' + jwt.sign(o, S, { expiresIn: '1d' });
const NAMES = [['구엔', '피트-매니저'], ['가나', '피트-리셉션'], ['Tulgaa', '센터-매니저'], ['잉해', '센터-청소'], ['미가', '총매니저'], ['무기', '피트-청소'], ['우가나', '피트-트레이너'], ['Temuujin', '센터-카운터']];
const [GUEN, GANA, TUL, INH, MIGA, MUGI, UGA, TEM] = NAMES.map((n, i) => tok({ staff_id: i + 1, name: n[0], isBoss: false }));
const B = tok({ isBoss: true });
const THU = '2026-12-24', FRI = '2026-12-25', SAT = '2026-12-26', SUN = '2026-12-27', MON = '2026-12-28', TUE = '2026-12-29';

async function run(fn, { start = '2026-12-01' } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ck2-')), sent = [], st = { today: FRI };
  const db = new Database(':memory:');
  db.exec('CREATE TABLE report_users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, pin_hash TEXT NOT NULL, is_active INTEGER DEFAULT 1)');
  for (const [n] of NAMES) db.prepare("INSERT INTO report_users (name, pin_hash) VALUES (?, 'x')").run(n);
  const opts = { secret: S, bossPw: 'b', today: () => st.today, photoDir: dir, photoAlertMs: 5, clock: () => '11:05', translate: async t => t,
    notify: async (to, text, title, o) => { sent.push({ to, text, title, link: o && o.link }); return true; } };
  createReportRoutes(db, opts);
  NAMES.forEach(([, j], i) => db.prepare('UPDATE report_users SET job=? WHERE id=?').run(j, i + 1));
  db.prepare("INSERT INTO report_job_edits (job_key, action, when_, ko, mn) VALUES ('피트-매니저','add','금','청소 및 위생용품 재고를 확인한다.','x')").run();
  const made = start ? apply(db, start) : [];
  const app = express(); app.use(express.json({ limit: '8mb' })); app.use(cookieParser());
  app.use('/r', createReportRoutes(db, opts));
  const server = app.listen(0);
  const call = (m, p, c, b) => fetch(`http://127.0.0.1:${server.address().port}/r${p}`, { method: m, headers: { 'Content-Type': 'application/json', cookie: c }, body: b ? JSON.stringify(b) : undefined });
  const items = async (c, d) => { st.today = d; return (await call('GET', `/items?period=today&date=${d}`, c)).json(); };
  try { await fn({ db, call, items, sent, st, made }); } finally { server.close(); fs.rmSync(dir, { recursive: true, force: true }); }
}
const has = (list, re) => list.some(i => re.test(i.title));
const pick = (list, re) => list.find(i => re.test(i.title));

test('개편 목록: 중복 없이 들어가고 두 번 돌려도 그대로, 한·몽 둘 다', () => run(async ({ db, made }) => {
  const total = Object.values(PLAN).flat().length;
  assert.equal(made.length, total);
  assert.equal(made.filter(r => r[0] === '이미 있음').length, 0);
  assert.ok(apply(db, FRI).every(r => r[0] === '이미 있음'));
  for (const r of Object.values(PLAN).flat()) assert.ok(/[가-힣]/.test(r[1]) && /[Ѐ-ӿ]/.test(r[2]) && r[1].length <= 200 && r[2].length <= 300);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM report_job_edits WHERE action='add' GROUP BY job_key, ko HAVING n>1").all().length, 0);
}));

test('요일: 월·수·금 / 화·목·토 / 하루짜리 / 일요일 없음, 예전 줄은 빠짐', () => run(async ({ items }) => {
  const f = await items(INH, FRI), s = await items(INH, SAT), t = await items(INH, TUE), m = await items(INH, MON);
  for (const x of [f, m]) assert.ok(has(x, /^①/) && has(x, /^②/) && has(x, /^③/) && !has(x, /마른 대걸레/));
  for (const x of [s, t]) assert.ok(!has(x, /^①/) && has(x, /마른 대걸레/));
  assert.ok(has(t, /계단 난간/) && !has(f, /계단 난간/));
  assert.deepEqual(await items(INH, SUN), []);
  const g = await items(GANA, FRI);
  assert.ok(has(g, /^★/) && has(g, /떨어져 가는 소모품/) && !has(g, /홍보물 1개|재고 카운트/));
  assert.ok(!has(await items(GANA, SAT), /떨어져 가는 소모품/));
  assert.equal(pick(f, /^①/).tpl_when_mn, 'Да·Лх·Ба');
  // 출근 → 근무 중 → 마감 순서
  const w = f.map(i => i.tpl_when);
  assert.ok(w.lastIndexOf('출근 15분 내') < w.indexOf('3시간마다') && w.indexOf('마감') > w.lastIndexOf('월·수·금'));
}));

test('시작일: 진행 중인 오늘 목록·기록은 그대로, 다음 날부터 새 줄', () => run(async ({ db, items, call }) => {
  const before = await items(GANA, THU);
  const old = pick(before, /홍보물 1개/);
  await call('PATCH', '/items/' + old.id, GANA, { done: 1, memo: '함' });
  const snap = db.prepare('SELECT * FROM report_items ORDER BY id').all();
  apply(db, FRI);
  assert.deepEqual(db.prepare('SELECT * FROM report_items ORDER BY id').all(), snap);
  // 서버를 다시 켠 것과 같게: 새 라우터로 오늘·내일
  const c2 = require('../checklist')(db);
  assert.equal(c2.ensure(2, THU), 0);
  c2.ensure(2, FRI);
  const fri = db.prepare("SELECT title FROM report_items WHERE staff_id=2 AND item_date=?").all(FRI);
  assert.ok(has(fri, /^★/) && !has(fri, /홍보물 1개/));
  assert.equal(c2.decorate([{ tpl_key: old.tpl_key }])[0].tpl_when, '14시까지', '지난 기록도 표시가 남는다');
}, { start: null }));

test('사진 1장·링크·전후 2장이 있어야 완료', () => run(async ({ items, call, db }) => {
  const done = id => db.prepare('SELECT done FROM report_items WHERE id=?').get(id).done;
  const check = (c, id) => call('PATCH', '/items/' + id, c, { done: true }).then(r => r.status);
  const shot = (c, id) => call('POST', `/items/${id}/photo`, c, { data: JPEG, shot_at: Date.now() - 3600e3 }).then(r => r.status);
  const wb = pick(await items(UGA, FRI), /화이트보드/).id;
  assert.equal(await check(UGA, wb), 403);
  assert.equal(await shot(UGA, wb), 200, '갤러리 사진도 된다');
  assert.equal(done(wb), 1);
  const m = pick(await items(INH, FRI), /^③/).id;
  assert.equal(await shot(INH, m), 200);
  assert.equal(done(m), 0, '1장으론 안 됨');
  assert.equal(await check(INH, m), 403);
  assert.equal(await shot(INH, m), 200);
  assert.equal(done(m), 1);
  const ad = pick(await items(GANA, FRI), /^★/).id;
  const memo = v => call('PATCH', '/items/' + ad, GANA, { memo: v });
  assert.equal(await check(GANA, ad), 403);
  await memo('올렸어요'); assert.equal(done(ad), 0);
  await memo('https://www.facebook.com/p/1'); assert.equal(done(ad), 1);
  await memo(''); assert.equal(done(ad), 0);
  assert.equal(await shot(GANA, ad), 200); assert.equal(done(ad), 1);
}));

test('대회·대관 날: 평소엔 없고, 켜면 들어오고, 끄면 손 안 댄 줄만 빠진다', () => run(async ({ items, call }) => {
  assert.ok(!has(await items(INH, FRI), /화장실 1시간마다/));
  assert.deepEqual(await (await call('GET', '/eventday', INH)).json(), { show: true, on: false });
  assert.deepEqual(await (await call('GET', '/eventday', MUGI)).json(), { show: false });
  assert.equal((await call('POST', '/eventday', MUGI, { on: true })).status, 403);
  await call('POST', '/eventday', INH, { on: true });
  const it = pick(await items(INH, FRI), /화장실 1시간마다/);
  assert.ok(it);
  await call('POST', '/eventday', INH, { on: false });
  assert.ok(!has(await items(INH, FRI), /화장실 1시간마다/));
  await call('POST', '/eventday', INH, { on: true });
  const again = pick(await items(INH, FRI), /화장실 1시간마다/);
  await call('PATCH', '/items/' + again.id, INH, { done: true });
  await call('POST', '/eventday', INH, { on: false });
  assert.ok(has(await items(INH, FRI), /화장실 1시간마다/), '체크한 기록은 남는다');
  assert.ok(!has(await items(INH, SAT), /화장실 1시간마다/));
}));

test('재고 계산: 충분·주문·바로 주문·입력 필요', () => {
  assert.deepEqual(calc(10, 10), { order: 0, status: 'ok' });
  assert.deepEqual(calc(10, 12), { order: 0, status: 'ok' });
  assert.deepEqual(calc(10, 4), { order: 6, status: 'order' });
  assert.deepEqual(calc(10, 3), { order: 7, status: 'now' });
  assert.deepEqual(calc(10, 0), { order: 10, status: 'now' });
  assert.deepEqual(calc(null, 3), { order: null, status: 'need_base' });
  assert.deepEqual(calc(10, null), { order: null, status: 'need_cur' });
  const lines = Object.entries(PLAN).flatMap(([j, r]) => r.map(x => j + '|' + x[1])).filter(isStockLine);
  assert.equal(lines.length, 5, lines.join('\n'));
});

test('재고: 구엔만 고치고, 직원 부족 알림·사진이 구엔에게 간다', () => run(async ({ items, call, sent }) => {
  const add = (c, b) => call('POST', '/stock/items', c, b).then(r => r.status);
  const it = { site: '센터', name: '휴지', unit: '개', cur_qty: 2 };
  for (const c of [GANA, TUL, MIGA, B]) assert.equal(await add(c, it), 403);
  assert.equal(await add(GUEN, it), 200);
  assert.equal(await add(GUEN, it), 409);
  assert.equal(await add(GUEN, { ...it, name: 'x', base_qty: -1 }), 400);
  assert.equal(await add(GUEN, { site: '피트니스', name: '물' }), 200);
  let v = await (await call('GET', '/stock', GUEN)).json();
  const paper = v.items.find(x => x.name === '휴지');
  assert.deepEqual([paper.base_qty, paper.status, v.can_edit], [null, 'need_base', true]);
  await call('PATCH', '/stock/items/' + paper.id, GUEN, { base_qty: '10' });
  assert.equal((await call('PATCH', '/stock/items/' + paper.id, TUL, { base_qty: 1 })).status, 403);
  v = await (await call('GET', '/stock', TUL)).json();
  assert.deepEqual([v.items.length, v.items[0].order, v.items[0].status, v.can_edit], [1, 8, 'now', false]);
  assert.equal((await (await call('GET', '/stock', B)).json()).items.length, 2);
  assert.equal((await call('GET', '/stock', GANA)).status, 403);
  // 부족 알림
  assert.equal((await call('POST', '/stock/lack', INH, { text: '' })).status, 400);
  assert.equal((await call('POST', '/stock/lack', INH, { text: '세제 없음' })).status, 200);
  const id = pick(await items(INH, FRI), /부족하면 사진 찍어 구엔에게/).id;
  const p = await (await call('POST', `/items/${id}/photo`, INH, { data: JPEG, shot_at: Date.now() })).json();
  await call('POST', `/items/${id}/photo`, INH, { data: JPEG, shot_at: Date.now() });
  await new Promise(r => setTimeout(r, 30));
  const mine = sent.filter(x => x.link === 'stock:');
  assert.deepEqual(mine.map(x => x.to), [1, 1], '구엔에게만, 사진은 줄마다 한 번');
  assert.ok(/세제 없음/.test(mine[0].text));
  assert.equal((await call('GET', '/photo/' + p.id, GUEN)).status, 200, '센터 재고 사진도 구엔이 본다');
  assert.equal((await call('GET', '/photo/' + p.id, GANA)).status, 403);
  const other = pick(await items(INH, FRI), /청소도구함/).id;
  const p2 = await (await call('POST', `/items/${other}/photo`, INH, { data: JPEG })).json();
  assert.equal((await call('GET', '/photo/' + p2.id, GUEN)).status, 403, '재고와 무관한 센터 사진은 전처럼 못 본다');
  const cnt = pick(await items(TEM, FRI), /개수 세어/).id;
  await call('PATCH', '/items/' + cnt, TEM, { memo: '공 12, 물 30' });
  v = await (await call('GET', '/stock', GUEN)).json();
  assert.ok(v.sent.some(x => x.memo === '공 12, 물 30') && v.sent.some(x => x.photos.length === 2));
  assert.equal(v.lacks.length, 1);
  await call('POST', `/stock/lack/${v.lacks[0].id}/done`, GUEN, {});
  assert.ok((await (await call('GET', '/stock/lack', INH)).json())[0].done_at);
}));

test('화면: 청소 안전 안내·트레이너 요일 운동(6일)·링크 칸·2장 안내', () => {
  const ctx = loadApp();
  for (const f of ['jobcards.js', 'stock.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8'), ctx);
  const go = s => vm.runInContext(s, ctx);
  assert.ok(go('jbcSafety()').includes('절대 섞지 않기'));
  assert.ok(go(`jbcWod('${FRI}')`).includes('12분 반복') && go(`jbcWod('${MON}')`).includes('하체'));
  assert.equal(go('Object.keys(JBC_WOD).length'), 6);
  assert.ok(go('navList.toString()').includes("'stock'"));
  const base = { id: 1, tpl_key: 'a|b', title: 'b', memo: '', done: 0, photos: [], item_date: ctx.itemDateFor('today') };
  const link = ctx.renderCheckItem({ ...base, tpl_photo: 'link' }), two = ctx.renderCheckItem({ ...base, tpl_photo: 'two', photos: [{ id: 1, at: '10:00' }] });
  assert.ok(link.includes('data-link="1"') && link.includes('사진 또는 링크 필요') && link.includes('data-gal="1"') && /checkbox"\s+disabled/.test(link));
  assert.ok(!ctx.renderCheckItem({ ...base, tpl_photo: 'link', memo: 'https://a.b/c' }).includes('사진 또는 링크 필요'));
  assert.ok(two.includes('(1/2)'));
  const d = { can_edit: true, sites: ['피트니스', '센터'], lacks: [], sent: [], items: [{ id: 1, site: '센터', name: '<i>휴지', base_qty: null, cur_qty: 2, order: null, status: 'need_base' }] };
  ctx.__d = d;
  const h = go('stkHtml(__d)');
  assert.ok(h.includes('기준 입력 필요') && h.includes('&lt;i&gt;') && h.includes('stkAddBtn'));
  ctx.__d = { ...d, can_edit: false };
  assert.ok(!/stkQ|stkAddBtn|data-stkdel/.test(go('stkHtml(__d)')));
});
