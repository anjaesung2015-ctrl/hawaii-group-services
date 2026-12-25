const test = require('node:test');
const assert = require('node:assert');
const vm = require('vm');
const Database = require('better-sqlite3');
const { loadApp } = require('./apphost');

// 직원 '오늘 숫자' → 월간 KPI 자동 계산
async function withServer(today, fn) {
  const express = require('express');
  const cookieParser = require('cookie-parser');
  const jwt = require('jsonwebtoken');
  const createReportRoutes = require('../report-simple');
  const db = new Database(':memory:');
  db.exec(`CREATE TABLE report_users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, pin_hash TEXT NOT NULL, is_active INTEGER DEFAULT 1)`);
  const app = express(); app.use(express.json()); app.use(cookieParser());
  const clock = { today };
  app.use('/api/report', createReportRoutes(db, { secret: 's', bossPw: 'b', today: () => clock.today }));
  const add = (n, job) => db.prepare("INSERT INTO report_users (name, pin_hash, role, job) VALUES (?,?,'staff',?)").run(n, 'x', job).lastInsertRowid;
  const ids = { miga: add('미가', '총매니저'), tol: add('톨가', '센터-매니저'), ing: add('잉해', '센터-청소'), cnt: add('카운터', '센터-카운터'),
    guen: add('구엔', '피트-매니저'), rec: add('리셉', '피트-리셉션') };
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api/report`;
  const ck = (id, n, boss) => 'report_sess=' + jwt.sign(boss ? { isBoss: true, staff_id: 6 } : { staff_id: id, name: n, isBoss: false }, 's');
  const call = (m, q, c, b) => fetch(base + q, { method: m, headers: { 'Content-Type': 'application/json', cookie: c }, body: b ? JSON.stringify(b) : undefined });
  try { await fn({ db, call, ck, ids, clock }); } finally { server.close(); }
}
const kpi = async (call, c, month, site) => (await (await call('GET', `/kpi-month?month=${month}`, c)).json()).sites.find(s => s.site === site);
const g = (s, k) => s.items.find(i => i.key === k);

test('직원 숫자 입력: 자기 사업장 칸만, 사람마다 따로 저장해 합침, 오늘·어제만, 대표·총매니저는 칸 없음', async () => {
  await withServer('2026-12-02', async ({ call, ck, ids }) => {
    const I = ck(ids.ing, '잉해'), C = ck(ids.cnt, '카운터');
    const d = await (await call('GET', '/kpi-input?date=2026-12-02', I)).json();
    assert.strictEqual(d.site, '센터');
    assert.ok(d.fields.some(f => f.key === 'court_booked') && !d.fields.some(f => f.key === 'visitors'));
    assert.strictEqual(d.editable, true);
    assert.strictEqual((await call('PUT', '/kpi-input', I, { date: '2026-12-02', values: { court_booked: 6, court_open: 56 } })).status, 200);
    const r = await (await call('PUT', '/kpi-input', C, { date: '2026-12-02', values: { court_booked: '4', shop_sales: '1,200,000' } })).json();
    const f = k => r.fields.find(x => x.key === k);
    assert.deepStrictEqual([f('court_booked').mine, f('court_booked').total, f('court_booked').others], [4, 10, 1]);
    assert.strictEqual(f('shop_sales').mine, 1200000);
    // 비우면 내 값만 지운다
    await call('PUT', '/kpi-input', C, { date: '2026-12-02', values: { shop_sales: '' } });
    assert.strictEqual((await (await call('GET', '/kpi-input?date=2026-12-02', C)).json()).fields.find(x => x.key === 'shop_sales').total, null);
    // 다른 사업장 칸·잘못된 숫자·지난 날짜
    assert.strictEqual((await call('PUT', '/kpi-input', I, { values: { visitors: 3 } })).status, 400);
    assert.strictEqual((await call('PUT', '/kpi-input', I, { values: { court_booked: 'abc' } })).status, 400);
    assert.strictEqual((await call('PUT', '/kpi-input', I, { date: '2026-12-01', values: { court_booked: 1 } })).status, 200);   // 어제
    assert.strictEqual((await call('PUT', '/kpi-input', I, { date: '2026-11-30', values: { court_booked: 1 } })).status, 403);
    // 대표·총매니저
    assert.deepStrictEqual((await (await call('GET', '/kpi-input', ck(0, '', true))).json()).fields, []);
    assert.deepStrictEqual((await (await call('GET', '/kpi-input', ck(ids.miga, '미가'))).json()).fields, []);
    assert.strictEqual((await call('PUT', '/kpi-input', ck(ids.miga, '미가'), { values: { court_booked: 1 } })).status, 403);
  });
});

test('하와이클럽: 직원 숫자로 코트 가동 시간·레슨생·신규·재등록률·샵 매출·대회·불만 자동', async () => {
  await withServer('2026-11-30', async ({ call, ck, ids, clock }) => {
    const B = ck(0, '', true), I = ck(ids.ing, '잉해'), C = ck(ids.cnt, '카운터');
    // 지난달(11월) 레슨비 낸 사람 20명 → 12월 재등록률의 분모
    await call('PUT', '/kpi-input', C, { date: '2026-11-30', values: { lesson_paid: 20 } });
    clock.today = '2026-12-01';
    await call('PUT', '/kpi-input', I, { date: '2026-12-01', values: { court_booked: 30, court_open: 56, lesson_paid: 10, lesson_new: 2, lesson_renew: 8, shop_sales: 500000, complaints: 1 } });
    clock.today = '2026-12-02';
    await call('PUT', '/kpi-input', C, { date: '2026-12-02', values: { court_booked: 40, court_open: 56, lesson_paid: 6, lesson_renew: 5, shop_sales: 700000, events: 1 } });
    const c = await kpi(call, B, '2026-12', '센터');
    assert.deepStrictEqual([g(c, 'court_util').actual, g(c, 'court_util').auto_from, g(c, 'court_util').auto_days], [70, 'staff', 2]);   // 30 + 40 시간
    assert.deepStrictEqual([g(c, 'court_util').unit, g(c, 'court_util').target], ['시간', null]);   // 기본 목표 없음
    assert.strictEqual(g(c, 'lesson_students').actual, 16);
    assert.strictEqual(g(c, 'new_students').actual, 2);
    assert.deepStrictEqual([g(c, 'lesson_renew').actual, g(c, 'lesson_renew').rate, g(c, 'lesson_renew').status], [65, 92.9, 'warn']);   // 13 ÷ 20, 목표 70
    assert.strictEqual(g(c, 'shop_sales').actual, 1200000);
    assert.deepStrictEqual([g(c, 'events').actual, g(c, 'events').status], [1, 'ok']);
    assert.deepStrictEqual([g(c, 'complaints').actual, g(c, 'complaints').status], [1, 'ok']);
    // 예전 일일보고의 % 칸은 시간에 섞이지 않는다
    const tol = ck(ids.tol, '톨가');
    await call('PUT', '/daily', tol, { date: '2026-12-02', court_util: 10 });
    assert.strictEqual(g(await kpi(call, B, '2026-12', '센터'), 'court_util').actual, 70);
  });
});

test('하와이피트니스: 방문자 평균·신규·재등록률·활성 회원(마지막 값)·1인당 매출', async () => {
  await withServer('2026-12-01', async ({ db, call, ck, ids, clock }) => {
    const B = ck(0, '', true), R = ck(ids.rec, '리셉'), G = ck(ids.guen, '구엔');
    await call('PUT', '/kpi-input', R, { date: '2026-12-01', values: { visitors: 120, new_members: 3, expiring: 10, renewed: 6, active: 250 } });
    clock.today = '2026-12-02';
    await call('PUT', '/kpi-input', R, { date: '2026-12-02', values: { visitors: 131, new_members: 2, expiring: 5, renewed: 4, active: 255 } });
    await call('PUT', '/kpi-input', G, { date: '2026-12-02', values: { visitors: 10 } });   // 같은 날 다른 직원 → 합침
    db.prepare("INSERT INTO report_daily (site, rdate, staff_id, cash, card, transfer) VALUES ('피트니스','2026-12-02',?,25500000,0,0)").run(ids.guen);
    const f = await kpi(call, B, '2026-12', '피트니스');
    assert.strictEqual(g(f, 'daily_visits').actual, 130.5);              // (120 + 141) ÷ 2일
    assert.strictEqual(g(f, 'new_members').actual, 5);
    assert.deepStrictEqual([g(f, 'renew').actual, g(f, 'renew').status], [66.7, 'ok']);   // 10 ÷ 15, 목표 60
    assert.strictEqual(g(f, 'active').actual, 255);                       // 합이 아니라 마지막 값
    assert.strictEqual(g(f, 'per_member').actual, 100000);                // 25,500,000 ÷ 255
    const csv = Buffer.from(await (await call('GET', '/kpi-month/export?month=2026-12&site=' + encodeURIComponent('피트니스'), B)).arrayBuffer()).toString('utf8');
    assert.ok(csv.includes('"신규 가입자","명","높을수록","","5","직원 입력 자동"'));
  });
});

test('오늘 탭 숫자 카드: 사업장 칸·안내·다른 직원 합계, 지난 날짜는 잠금', () => {
  const ctx = loadApp();
  const d = { site: '센터', date: '2026-12-02', editable: true, fields: [
    { key: 'court_booked', name: '코트 예약된 시간', name_mn: 'Талбай', unit: '시간', hint: '예약 시간 합계', hint_mn: 'h', mine: 4, total: 10, others: 1 },
    { key: 'shop_sales', name: '테니스샵 매출', name_mn: 'Дэлгүүр', unit: '₮', hint: 'h', hint_mn: 'h', mine: 1200000, total: 1200000, others: 0 }] };
  const html = vm.runInContext('kinCardHtml', ctx)(d);
  assert.ok(html.includes('오늘 숫자'));
  assert.ok(html.includes('data-kin="court_booked" value="4"'));
  assert.ok(html.includes('1,200,000'));
  assert.ok(html.includes('오늘 전체 10'));
  assert.ok(html.includes('data-kinsave'));
  const locked = vm.runInContext('kinCardHtml', ctx)({ ...d, editable: false });
  assert.ok(locked.includes('readonly') && !locked.includes('data-kinsave'));
  assert.strictEqual(vm.runInContext('kinCardHtml', ctx)({ fields: [] }), '');
  assert.strictEqual(vm.runInContext('kinCardHtml', ctx)(null), '');
});

test('입력 방법 안내: 사업장별 담당·칸 설명·예시, 처음엔 펼침, 매니저 안내, 몽골어', () => {
  const { FIELDS } = require('../kpiinput');
  for (const f of [...FIELDS['센터'], ...FIELDS['피트니스']]) assert.ok(f.ex && f.ex_mn, f.key);
  assert.strictEqual(FIELDS['센터'].find(f => f.key === 'events').who, '매니저');
  const ctx = loadApp();
  const mk = (site, mine) => ({ site, date: '2026-12-02', editable: true, fields: FIELDS[site].map(f => ({ ...f, mine, total: mine, others: 0 })) });
  let g = vm.runInContext('kinGuideHtml', ctx)(mk('센터', null));
  assert.ok(g.includes('<details class="kinguide" open>'));
  assert.ok(g.includes('하와이클럽 — 카운터가 입력'));
  assert.ok(g.includes('2면 × 3시간 + 1면 × 2시간 = 8'));
  assert.ok(g.includes('두 번 더해집니다'));
  assert.ok(g.includes('👔 매니저'));            // 대회·이벤트 담당
  assert.ok(!g.includes('일일보고를 매일'));       // 매니저 안내는 매니저에게만
  assert.ok(!vm.runInContext('kinGuideHtml', ctx)(mk('센터', 1)).includes('kinguide" open'));   // 한 번 넣었으면 접힘
  ctx.state.managerSite = '피트니스';
  g = vm.runInContext('kinGuideHtml', ctx)(mk('피트니스', null));
  assert.ok(g.includes('하와이피트니스 — 리셉션이 입력') && g.includes('일일보고를 매일') && g.includes('월말엔 꼭'));
  vm.runInContext("setLang('mn')", ctx);
  g = vm.runInContext('kinGuideHtml', ctx)(mk('피트니스', null));
  assert.ok(g.includes('Хавай фитнес — Ресепшн оруулна') && g.includes('Тоо хадгалах') && g.includes('Жишээ: 125'));
  assert.ok(vm.runInContext('kinCardHtml', ctx)(mk('피트니스', null)).includes('kinguide'));
});

test('직원 숫자 기록 조회: 본인 월별(/mine), 대표·매니저 직원별 목록(/list), 권한, 저장 시각', async () => {
  await withServer('2026-12-07', async ({ call, ck, ids }) => {
    const C = ck(ids.cnt, '카운터'), I = ck(ids.ing, '잉해'), R = ck(ids.rec, '리셉');
    const r1 = await (await call('PUT', '/kpi-input', C, { date: '2026-12-06', values: { court_booked: 6, shop_sales: '100,000' } })).json();
    assert.ok(r1.saved_at, '저장 시각이 돌아온다');
    await call('PUT', '/kpi-input', C, { date: '2026-12-07', values: { court_booked: 4 } });
    await call('PUT', '/kpi-input', I, { date: '2026-12-07', values: { complaints: 1 } });
    await call('PUT', '/kpi-input', R, { date: '2026-12-07', values: { visitors: 30, active: 250 } });
    // 다시 들어가도 보인다
    const g = await (await call('GET', '/kpi-input?date=2026-12-07', C)).json();
    assert.strictEqual(g.fields.find(f => f.key === 'court_booked').mine, 4);
    assert.ok(g.saved_at);
    // 본인 월 기록: 최근 날짜 먼저, 합계
    const mine = await (await call('GET', '/kpi-input/mine?month=2026-12', C)).json();
    assert.deepStrictEqual(mine.days.map(d => d.date), ['2026-12-07', '2026-12-06']);
    assert.strictEqual(mine.totals.court_booked, 10);
    assert.strictEqual(mine.totals.shop_sales, 100000);
    assert.strictEqual((await (await call('GET', '/kpi-input/mine?month=2026-11', C)).json()).days.length, 0);
    // 대표: 두 사업장 / 사업장 매니저: 자기 사업장만 / 총매니저: 두 곳 / 일반 직원: 403
    const boss = await (await call('GET', '/kpi-input/list?month=2026-12', ck(0, '', true))).json();
    assert.deepStrictEqual(boss.sites.map(s => s.site).sort(), ['센터', '피트니스']);
    const cen = boss.sites.find(s => s.site === '센터');
    assert.deepStrictEqual(cen.staff.map(p => p.name).sort(), ['잉해', '카운터']);
    const cp = cen.staff.find(p => p.name === '카운터');
    assert.strictEqual(cp.day_count, 2); assert.strictEqual(cp.totals.court_booked, 10);
    assert.strictEqual(boss.sites.find(s => s.site === '피트니스').staff[0].totals.active, 250);
    const tol = await (await call('GET', '/kpi-input/list?month=2026-12', ck(ids.tol, '톨가'))).json();
    assert.deepStrictEqual(tol.sites.map(s => s.site), ['센터']);
    assert.strictEqual((await call('GET', '/kpi-input/list?month=2026-12&site=피트니스', ck(ids.tol, '톨가'))).status, 403);
    assert.strictEqual((await call('GET', '/kpi-input/list?month=2026-12&site=피트니스', ck(ids.guen, '구엔'))).status, 200);
    assert.strictEqual((await (await call('GET', '/kpi-input/list?month=2026-12', ck(ids.miga, '미가'))).json()).sites.length, 2);
    assert.strictEqual((await call('GET', '/kpi-input/list?month=2026-12', C)).status, 403);
    assert.strictEqual((await call('GET', '/kpi-input/list?month=12-2026', ck(0, '', true))).status, 400);
  });
});
