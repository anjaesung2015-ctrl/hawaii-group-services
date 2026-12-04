const test = require('node:test');
const assert = require('node:assert');
const Database = require('better-sqlite3');
const { ROLES, rateOf, gradeOf } = require('../mgrscore');

// 매니저 KPI 점수 — 가중치·달성률(최대 120%)·낮을수록 좋은 KPI·건수 KPI·등급·인센티브·권한·대표 체크
test('가중치 합계가 세 매니저 모두 100점, 이름·몽골어·설명 다 있다', () => {
  for (const [role, R] of Object.entries(ROLES)) {
    assert.strictEqual(R.kpis.reduce((a, k) => a + k.w, 0), 100, role);
    for (const k of R.kpis) assert.ok(k.name && k.name_mn && k.method && k.method_mn && k.unit && ['up', 'down', 'cnt'].includes(k.kind), role + '.' + k.key);
  }
});

test('달성률: 높을수록=실적÷목표(120%까지), 낮을수록=목표÷실적, 건수=목표 이하 100%·+1이면 50%·그 이상 0', () => {
  assert.strictEqual(rateOf('up', 100, 90), 0.9);
  assert.strictEqual(rateOf('up', 100, 150), 1.2);           // 상한
  assert.strictEqual(rateOf('up', null, 5), null);           // 목표 없음
  assert.strictEqual(rateOf('up', 0, 5), null);
  assert.strictEqual(rateOf('up', 5, null), null);           // 실적 없음
  assert.strictEqual(rateOf('down', 35, 40), 0.875);         // 인건비 40% → 87.5% (예전 공식이면 114%)
  assert.strictEqual(rateOf('down', 35, 25), 1.2);
  assert.strictEqual(rateOf('cnt', 0, 0), 1);
  assert.strictEqual(rateOf('cnt', 0, 1), 0.5);
  assert.strictEqual(rateOf('cnt', 0, 2), 0);
  assert.strictEqual(rateOf('cnt', 1, 1), 1);                // 퇴사 1명 이하
  assert.strictEqual(rateOf('cnt', 1, 2), 0.5);
  assert.deepStrictEqual([90, 89.9, 75, 74.9, 60, 59.9].map(gradeOf), ['S', 'A', 'A', 'B', 'B', 'C']);
});

async function withServer(fn, today = '2026-12-10') {
  const express = require('express');
  const cookieParser = require('cookie-parser');
  const jwt = require('jsonwebtoken');
  const createReportRoutes = require('../report-simple');
  const db = new Database(':memory:');
  db.exec(`CREATE TABLE report_users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, pin_hash TEXT NOT NULL, is_active INTEGER DEFAULT 1)`);
  const sent = [];
  const app = express(); app.use(express.json()); app.use(cookieParser());
  app.use('/api/report', createReportRoutes(db, { secret: 's', bossPw: 'b', today: () => today, notify: async (id, text) => { sent.push(text); } }));
  const add = (n, job) => db.prepare("INSERT INTO report_users (name, pin_hash, role, job) VALUES (?,?,'staff',?)").run(n, 'x', job).lastInsertRowid;
  const ids = { miga: add('미가', '총매니저'), guen: add('구엔', '피트-매니저'), tol: add('톨가', '센터-매니저'), ing: add('잉해', '센터-청소') };
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api/report`;
  const ck = (id, n, boss) => 'report_sess=' + jwt.sign(boss ? { isBoss: true, staff_id: 6 } : { staff_id: id, name: n, isBoss: false }, 's');
  const call = (m, q, c, b) => fetch(base + q, { method: m, headers: { 'Content-Type': 'application/json', cookie: c }, body: b ? JSON.stringify(b) : undefined });
  try { await fn({ db, call, ck, ids, sent }); } finally { server.close(); }
}

test('권한: 대표=세 장 다 편집, 총매니저=세 장 보기·총괄만 입력, 사업장 매니저=자기 것만, 일반 직원 403', async () => {
  await withServer(async ({ call, ck, ids }) => {
    const roles = async c => (await (await call('GET', '/mscore?month=2026-12', c)).json());
    const B = await roles(ck(0, '', true));
    assert.deepStrictEqual([B.cards.map(c => c.role), B.editable, B.boss], [['center', 'fitness', 'gm'], ['center', 'fitness', 'gm'], true]);
    const M = await roles(ck(ids.miga, '미가'));
    assert.deepStrictEqual([M.cards.map(c => c.role), M.editable], [['center', 'fitness', 'gm'], ['gm']]);
    const G = await roles(ck(ids.guen, '구엔'));
    assert.deepStrictEqual([G.cards.map(c => c.role), G.editable], [['fitness'], ['fitness']]);
    assert.strictEqual((await call('GET', '/mscore?month=2026-12', ck(ids.ing, '잉해'))).status, 403);
    // 구엔이 센터 저장 → 403, 미가가 피트니스 저장 → 403
    assert.strictEqual((await call('PUT', '/mscore', ck(ids.guen, '구엔'), { role: 'center', month: '2026-12', items: [] })).status, 403);
    assert.strictEqual((await call('PUT', '/mscore', ck(ids.miga, '미가'), { role: 'fitness', month: '2026-12', items: [] })).status, 403);
    // 대표 체크는 대표만
    assert.strictEqual((await call('GET', '/mscore/check?month=2026-12', ck(ids.miga, '미가'))).status, 403);
  });
});

test('피트니스 점수: 문서 예시대로 계산, 총점·등급·인센티브(매출 1%), 매니저는 목표를 못 바꾼다', async () => {
  await withServer(async ({ call, ck, ids }) => {
    const B = ck(0, '', true), G = ck(ids.guen, '구엔');
    // 대표가 목표
    let r = await call('PUT', '/mscore', B, { role: 'fitness', month: '2027-01', items: [{ key: 'sales', target: '30,000,000', actual: '' }] });
    assert.strictEqual(r.status, 200);
    // 매니저가 실적 (목표 보내도 무시)
    r = await call('PUT', '/mscore', G, { role: 'fitness', month: '2027-01', items: [
      { key: 'sales', target: 1, actual: '27,000,000' },   // 90% × 25 = 22.5
      { key: 'renew', actual: 48 / 80 * 100 },              // 60% → 100% × 20 = 20
      { key: 'new', actual: 40 },                           // 100% × 15 = 15
      { key: 'care', actual: 75 },                          // 75/70 = 107.1% × 10 = 10.7
      { key: 'labor', actual: 40 },                         // 35/40 = 87.5% × 15 = 13.1
      { key: 'diff', actual: 0 },                           // 5
      { key: 'noexp', actual: 0 },                          // 5
      { key: 'facility', actual: 100 },                     // 5
    ] });
    const c = (await r.json()).card;
    const g = k => c.items.find(i => i.key === k);
    assert.strictEqual(g('sales').target, 30000000);
    assert.deepStrictEqual(['sales', 'renew', 'new', 'care', 'labor', 'diff'].map(k => g(k).pts), [22.5, 20, 15, 10.7, 13.1, 5]);
    assert.strictEqual(c.total, 96.3);
    assert.deepStrictEqual([c.grade, c.practice, c.base, c.base_auto, c.pay], ['S', false, 270000, true, 270000]);
    // 지출 미기록 1건 → 인센티브 0 (점수는 그대로 계산)
    r = await call('PUT', '/mscore', G, { role: 'fitness', month: '2027-01', items: [{ key: 'noexp', actual: 1 }] });
    const c2 = (await r.json()).card;
    assert.deepStrictEqual([c2.total, c2.gate_fail, c2.pay], [93.8, true, 0]);
    // 12월은 연습
    const d = await (await call('GET', '/mscore?month=2026-12', G)).json();
    assert.strictEqual(d.cards[0].practice, true);
    // 실적 없음 → 0점 (missing 8)
    assert.deepStrictEqual([d.cards[0].total, d.cards[0].missing], [0, 8]);
    // 잘못된 숫자
    assert.strictEqual((await call('PUT', '/mscore', G, { role: 'fitness', month: '2027-01', items: [{ key: 'new', actual: 'abc' }] })).status, 400);
    assert.strictEqual((await call('PUT', '/mscore', G, { role: 'fitness', month: '2027-01', items: [{ key: 'nope', actual: 1 }] })).status, 400);
  });
});

test('총점은 100점에서 자른다, 등급별 인센티브 B=50%·C=0%, 기준액은 대표가 넣는다', async () => {
  await withServer(async ({ call, ck }) => {
    const B = ck(0, '', true);
    const items = ROLES.center.kpis.map(k => ({ key: k.key, target: k.kind === 'cnt' ? 0 : 10, actual: k.kind === 'cnt' ? 0 : 20 }));
    let c = (await (await call('PUT', '/mscore', B, { role: 'center', month: '2027-01', items, base: 500000 })).json()).card;
    assert.deepStrictEqual([c.total, c.grade, c.pay], [100, 'S', 500000]);
    // 68점 만들기: 매출 0, 가동률 실적 = 목표의 ...
    const half = ROLES.center.kpis.map(k => ({ key: k.key, target: k.kind === 'cnt' ? 0 : 10, actual: k.kind === 'cnt' ? 0 : (k.key === 'sales' ? 0 : 10) }));
    c = (await (await call('PUT', '/mscore', B, { role: 'center', month: '2027-01', items: half })).json()).card;
    assert.deepStrictEqual([c.total, c.grade, c.pay], [75, 'A', 500000]);
    half.find(i => i.key === 'wd_util').actual = 0;
    c = (await (await call('PUT', '/mscore', B, { role: 'center', month: '2027-01', items: half })).json()).card;
    assert.deepStrictEqual([c.total, c.grade, c.pay], [55, 'C', 0]);
    half.find(i => i.key === 'wd_util').actual = 5;   // 20 × 50% = 10 → 65
    c = (await (await call('PUT', '/mscore', B, { role: 'center', month: '2027-01', items: half })).json()).card;
    assert.deepStrictEqual([c.total, c.grade, c.pay], [65, 'B', 250000]);
  });
});

test('업무보고 자동 실적: 매출·평일 가동률·오차·신규, 전월 +5% 기본 목표, 그룹 매출, 정시 제출률, 지시 완료율', async () => {
  await withServer(async ({ db, call, ck, ids }) => {
    const ins = db.prepare("INSERT INTO report_daily (site, rdate, cash, card, transfer, court_util, pos_diff, new_members, submitted_at) VALUES (?,?,?,?,?,?,?,?,?)");
    ins.run('센터', '2026-11-05', 1000000, 0, 0, null, null, null, '2026-11-05 20:00:00');
    // 12월: 12/7(월) 12/8(화) 평일, 12/5(토) 주말
    ins.run('센터', '2026-12-05', 3000000, 0, 0, 80, 0, null, '2026-12-05 20:30:00');
    ins.run('센터', '2026-12-07', 500000, 500000, 0, 40, 50000, null, '2026-12-07 22:10:00');   // 늦음, 오차
    ins.run('센터', '2026-12-08', 1000000, 0, 0, 30, 0, null, '2026-12-08 21:00:00');
    ins.run('피트니스', '2026-12-07', 2000000, 0, 0, null, 0, 3, '2026-12-07 19:00:00');
    ins.run('피트니스', '2026-12-08', 0, 1000000, 0, null, null, 2, '2026-12-09 08:00:00');      // 다음날 제출 → 늦음
    // 지시 2건 중 1건 완료 (센터 매니저)
    db.prepare("INSERT INTO report_items (staff_id, period, item_date, title, from_boss, done) VALUES (?,'today','2026-12-03','a',1,1),(?,'today','2026-12-04','b',1,0)").run(ids.tol, ids.tol);
    const d = await (await call('GET', '/mscore?month=2026-12', ck(0, '', true))).json();
    const card = r => d.cards.find(c => c.role === r);
    const g = (r, k) => card(r).items.find(i => i.key === k);
    assert.strictEqual(g('center', 'sales').actual, 5000000);
    assert.strictEqual(g('center', 'sales').target, 1050000);            // 11월 100만 × 1.05
    assert.strictEqual(g('center', 'wd_util').actual, 35);              // 평일만 (40+30)/2
    assert.strictEqual(g('center', 'diff').actual, 1);
    assert.strictEqual(g('fitness', 'new').actual, 5);
    assert.strictEqual(g('gm', 'g_sales').actual, 8000000);
    // 정시: 12/1~12/9 중 월~토 = 8일 × 2곳 = 16, 제때 = 센터 5·8일 + 피트니스 7일 = 3
    assert.strictEqual(g('gm', 'ontime').actual, 18.8);
    assert.strictEqual(g('gm', 'ontime').auto_note, '3/16');
    assert.strictEqual(g('gm', 'orders').actual, 50);
    assert.strictEqual(g('gm', 'money').actual, 1);                      // 센터 오차 1 (미기록 지출은 미입력)
    // 직접 넣으면 그게 우선
    await call('PUT', '/mscore', ck(ids.tol, '톨가'), { role: 'center', month: '2026-12', items: [{ key: 'sales', actual: 6000000 }] });
    const d2 = await (await call('GET', '/mscore?month=2026-12', ck(ids.miga, '미가'))).json();
    assert.strictEqual(d2.cards.find(c => c.role === 'center').items.find(i => i.key === 'sales').actual, 6000000);
    assert.strictEqual(d2.cards.find(c => c.role === 'gm').items.find(i => i.key === 'g_sales').actual, 9000000);
  });
});

test('제출 → 대표 알림, 대표 확인·코멘트', async () => {
  await withServer(async ({ call, ck, ids, sent }) => {
    const r = await call('POST', '/mscore/submit', ck(ids.tol, '톨가'), { role: 'center', month: '2026-12' });
    const j = await r.json();
    assert.ok(j.ok && j.notified && j.card.submitted_at);
    assert.match(sent[0], /센터 매니저 2026-12 KPI 0점 \(C\)/);
    assert.strictEqual((await call('POST', '/mscore/submit', ck(ids.tol, '톨가'), { role: 'gm', month: '2026-12' })).status, 403);
    assert.strictEqual((await call('PATCH', '/mscore/boss', ck(ids.tol, '톨가'), { role: 'center', month: '2026-12', boss_ok: 1 })).status, 403);
    const c = (await (await call('PATCH', '/mscore/boss', ck(0, '', true), { role: 'center', month: '2026-12', boss_ok: 1, boss_comment: '영업 더' })).json()).card;
    assert.deepStrictEqual([c.boss_ok, c.boss_comment], [true, '영업 더']);
  });
});

test('대표 체크: 매출 −10% 경고, 2개월 연속 적자, 현금 여유 개월, 인건비 비율, 평일 매출 비중, 오차, 매니저 70점 미만', async () => {
  await withServer(async ({ db, call, ck }) => {
    const B = ck(0, '', true);
    const ins = db.prepare("INSERT INTO report_daily (site, rdate, cash, pos_diff) VALUES (?,?,?,?)");
    ins.run('센터', '2026-11-02', 10000000, null);
    ins.run('센터', '2026-12-05', 6000000, 0);      // 토
    ins.run('센터', '2026-12-07', 2000000, 0);      // 월 → 센터 800만 (−20%)
    ins.run('피트니스', '2026-12-08', 2000000, 1000); // 화, 오차
    await call('PUT', '/mscore/check', B, { month: '2026-11', inputs: { profit_f: -1000000 } });
    let r = await call('PUT', '/mscore/check', B, { month: '2026-12', inputs: { profit_c: 3000000, profit_f: '-500,000', cash: 100000000, fixed: 40000000, labor: 4000000 } });
    assert.strictEqual(r.status, 200);
    const d = await r.json();
    const row = k => d.rows.find(x => x.key === k);
    assert.deepStrictEqual(row('sales').sites.map(s => [s.chg, s.warn]), [[-20, true], [null, false]]);
    assert.deepStrictEqual(row('profit').sites.map(s => s.warn), [false, true]);
    assert.deepStrictEqual([row('cash').value, row('cash').warn], [2.5, false]);
    assert.deepStrictEqual([row('labor').value, row('labor').warn], [40, true]);           // 400만 ÷ 1,000만
    assert.deepStrictEqual([row('weekday').value, row('weekday').warn], [40, false]);      // (200만+200만) ÷ 1,000만
    assert.deepStrictEqual([row('diff').value, row('diff').warn], [1, true]);
    assert.strictEqual(row('scores').warn, true);
    // 그룹 영업이익 자동 = 센터 + 피트니스
    const m = await (await call('GET', '/mscore?month=2026-12', B)).json();
    assert.strictEqual(m.cards.find(c => c.role === 'gm').items.find(i => i.key === 'g_profit').actual, 2500000);
    assert.strictEqual((await call('PUT', '/mscore/check', B, { month: '2026-12', inputs: { cash: -5 } })).status, 400);
  });
});

test('화면(score.js): t() 키가 사전에 다 있고, 점수표·대표 체크가 한국어·몽골어로 그려진다', async () => {
  const fs = require('fs'), path = require('path'), vm = require('vm');
  const { I18N } = require('../public/i18n.js');
  const js = fs.readFileSync(path.join(__dirname, '..', 'public', 'score.js'), 'utf8');
  const keys = [...js.matchAll(/\bt\(\s*'([A-Za-z_][A-Za-z0-9_]*)'\s*[,)]/g)].map(m => m[1]);
  const dyn = ['sales', 'profit', 'cash', 'labor', 'weekday', 'diff', 'scores'].flatMap(k => ['msC_' + k, 'msCw_' + k]);
  const missing = [...new Set(keys.concat(dyn))].filter(k => !I18N.ko[k] || !I18N.mn[k]);
  assert.deepStrictEqual(missing, []);
  const ctx = require('./apphost').loadApp();
  vm.runInContext(js, ctx, { filename: 'score.js' });
  let card, check;
  await withServer(async ({ call, ck }) => {
    const B = ck(0, '', true);
    card = (await (await call('GET', '/mscore?month=2026-12', B)).json()).cards[1];
    check = await (await call('GET', '/mscore/check?month=2026-12', B)).json();
  });
  for (const lang of ['ko', 'mn']) {
    vm.runInContext(`LANG = '${lang}'`, ctx);
    ctx.__c = card; ctx.__k = check;
    const h = vm.runInContext('msCardHtml(__c, true, true) + msCheckHtml(__k) + msGuideHtml()', ctx);
    assert.ok(!/undefined|NaN|\bms[A-Z]\w+\b/.test(h.replace(/data-ms\w*|class="[^"]*"|id="msMsg"/g, '')), lang + ': ' + (h.match(/undefined|NaN|\bms[A-Z]\w+\b/) || [])[0]);
    assert.ok(h.includes(lang === 'mn' ? 'Фитнесийн менежер' : '피트니스 매니저'));
  }
});
