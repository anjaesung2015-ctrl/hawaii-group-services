const test = require('node:test');
const assert = require('node:assert');
const vm = require('vm');
const Database = require('better-sqlite3');
const { rateOf, statusOf, prevMonth, CATALOG } = require('../monthkpi');
const { loadApp } = require('./apphost');

// 월간 KPI — 달성률·상태 계산, 저장, 지난달 목표 복사, 엑셀(CSV), 권한
test('달성률: 높을수록 = 실적÷목표, 낮을수록 = 목표 이하면 100% 아니면 목표÷실적, 비면 빈칸', () => {
  assert.strictEqual(rateOf('up', 60, 45), 75);
  assert.strictEqual(rateOf('up', 60, 60), 100);
  assert.strictEqual(rateOf('up', 70, 63), 90);
  assert.strictEqual(rateOf('up', 3, 4), 133.3);
  assert.strictEqual(rateOf('down', 3, 2), 100);
  assert.strictEqual(rateOf('down', 3, 3), 100);
  assert.strictEqual(rateOf('down', 3, 4), 75);
  assert.strictEqual(rateOf('down', 2, 0), 100);
  assert.strictEqual(rateOf('down', 0, 1), 0);
  assert.strictEqual(rateOf('up', null, 5), null);
  assert.strictEqual(rateOf('up', 5, null), null);
  assert.strictEqual(rateOf('up', 0, 5), null);   // 목표 0은 나눌 수 없음
});

test('상태: 100% 이상 달성, 80~99% 주의, 80% 미만 미달, 빈칸', () => {
  assert.strictEqual(statusOf(100), 'ok');
  assert.strictEqual(statusOf(133.3), 'ok');
  assert.strictEqual(statusOf(99.9), 'warn');
  assert.strictEqual(statusOf(80), 'warn');
  assert.strictEqual(statusOf(79.9), 'bad');
  assert.strictEqual(statusOf(null), null);
  assert.strictEqual(prevMonth('2027-01'), '2026-12');
  assert.strictEqual(prevMonth('2026-12'), '2026-11');
});

test('KPI 목록: 센터 10개(코코카페 2개 포함, 2026-12-09)·피트니스 8개, 기본 목표·방향이 요청대로', () => {
  const c = CATALOG['센터'].kpis, f = CATALOG['피트니스'].kpis;
  assert.strictEqual(c.length, 10); assert.strictEqual(f.length, 8);
  assert.ok(c.some(x => x.key === 'cafe_sales') && c.some(x => x.key === 'cafe_guests'));
  assert.strictEqual(CATALOG['센터'].label, '하와이클럽');
  assert.strictEqual(CATALOG['피트니스'].label, '하와이피트니스');
  const g = (l, k) => l.find(x => x.key === k);
  assert.deepStrictEqual([g(c, 'court_util').target, g(c, 'lesson_renew').target, g(c, 'events').target, g(c, 'complaints').target], [60, 70, 1, 3]);
  assert.strictEqual(g(c, 'sales').target, undefined);
  assert.strictEqual(g(c, 'complaints').dir, 'down');
  assert.deepStrictEqual([g(f, 'renew').target, g(f, 'late').target, g(f, 'complaints').target], [60, 2, 3]);
  assert.strictEqual(g(f, 'late').dir, 'down');
  assert.deepStrictEqual(g(f, 'per_member').auto, ['sales', 'active']);
  for (const k of [...c, ...f]) assert.ok(k.name && k.name_mn && k.unit && k.method && k.method_mn && k.owner && k.owner_mn && k.area && k.ex && k.ex_mn, k.key);
});

async function withServer(fn) {
  const express = require('express');
  const cookieParser = require('cookie-parser');
  const jwt = require('jsonwebtoken');
  const createReportRoutes = require('../report-simple');
  const db = new Database(':memory:');
  db.exec(`CREATE TABLE report_users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, pin_hash TEXT NOT NULL, is_active INTEGER DEFAULT 1)`);
  const app = express(); app.use(express.json()); app.use(cookieParser());
  app.use('/api/report', createReportRoutes(db, { secret: 's', bossPw: 'b', today: () => '2026-12-10' }));
  const add = (n, job) => db.prepare("INSERT INTO report_users (name, pin_hash, role, job) VALUES (?,?,'staff',?)").run(n, 'x', job).lastInsertRowid;
  const ids = { miga: add('미가', '총매니저'), guen: add('구엔', '피트-매니저'), tol: add('톨가', '센터-매니저'), ing: add('잉해', '센터-청소') };
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api/report`;
  const ck = (id, n, boss) => 'report_sess=' + jwt.sign(boss ? { isBoss: true, staff_id: 6 } : { staff_id: id, name: n, isBoss: false }, 's');
  const call = (m, q, c, b) => fetch(base + q, { method: m, headers: { 'Content-Type': 'application/json', cookie: c }, body: b ? JSON.stringify(b) : undefined });
  try { await fn({ db, call, ck, ids }); } finally { server.close(); }
}

test('테스트 데이터로 계산 확인: 저장 → 달성률·상태·요약·자동 1인당 매출', async () => {
  await withServer(async ({ call, ck, ids }) => {
    const G = ck(ids.guen, '구엔');
    // 피트니스 2026-12 — 아직 저장 전: 기본 목표만 보이고 요약 0
    let d = await (await call('GET', '/kpi-month?month=2026-12', G)).json();
    assert.deepStrictEqual(d.sites.map(s => s.site), ['피트니스']);
    let f = d.sites[0];
    assert.strictEqual(f.started, false);
    assert.strictEqual(f.items.find(i => i.key === 'renew').target, 60);
    assert.deepStrictEqual(f.summary, { ok: 0, warn: 0, bad: 0 });

    const items = [
      { key: 'sales', target: '30,000,000', actual: '27,000,000' },   // 90% 주의
      { key: 'new_members', target: 40, actual: 45 },                  // 112.5% 달성
      { key: 'renew', target: 60, actual: 42 },                        // 70% 미달
      { key: 'active', target: 300, actual: 250 },                     // 83.3% 주의
      { key: 'per_member', target: 100000, actual: 999 },              // 자동: 27,000,000 ÷ 250 = 108,000 → 108% 달성 (보낸 실적은 무시)
      { key: 'daily_visits', target: 120, actual: '' },                // 실적 없음 → 빈칸
      { key: 'late', target: 2, actual: 5 },                           // 낮을수록 2÷5 = 40% 미달
      { key: 'complaints', target: 3, actual: 1 },                     // 낮을수록 목표 이하 100% 달성
    ];
    const r = await call('PUT', '/kpi-month', G, { site: '피트니스', month: '2026-12', items });
    assert.strictEqual(r.status, 200);
    f = await r.json();
    const g = k => f.items.find(i => i.key === k);
    assert.deepStrictEqual([g('sales').rate, g('sales').status], [90, 'warn']);
    assert.deepStrictEqual([g('new_members').rate, g('new_members').status], [112.5, 'ok']);
    assert.deepStrictEqual([g('renew').rate, g('renew').status], [70, 'bad']);
    assert.deepStrictEqual([g('active').rate, g('active').status], [83.3, 'warn']);
    assert.deepStrictEqual([g('per_member').actual, g('per_member').rate, g('per_member').status], [108000, 108, 'ok']);
    assert.deepStrictEqual([g('daily_visits').rate, g('daily_visits').status], [null, null]);
    assert.deepStrictEqual([g('late').rate, g('late').status], [40, 'bad']);
    assert.deepStrictEqual([g('complaints').rate, g('complaints').status], [100, 'ok']);
    assert.deepStrictEqual(f.summary, { ok: 3, warn: 2, bad: 2 });

    // 잘못된 숫자
    assert.strictEqual((await call('PUT', '/kpi-month', G, { site: '피트니스', month: '2026-12', items: [{ key: 'sales', target: 'abc' }] })).status, 400);
    assert.strictEqual((await call('PUT', '/kpi-month', G, { site: '피트니스', month: '2026-12', items: [{ key: 'nope', target: 1 }] })).status, 400);
  });
});

test('업무보고 자동 실적: 일일보고(매출 합·가동률 평균·신규·불만 합)와 근태(지각), 직접 입력이 우선, 비우면 다시 자동', async () => {
  await withServer(async ({ db, call, ck, ids }) => {
    const B = ck(0, '', true);
    const ins = db.prepare("INSERT INTO report_daily (site, rdate, staff_id, cash, card, transfer, new_members, court_util, complaints) VALUES (?,?,?,?,?,?,?,?,?)");
    ins.run('센터', '2026-12-01', ids.tol, 1000000, 500000, null, 2, 50, 1);
    ins.run('센터', '2026-12-02', ids.tol, 2000000, null, 300000, 1, 70, 0);
    ins.run('센터', '2026-12-03', ids.tol, null, null, null, null, 66, 2);     // 매출 안 적은 날
    ins.run('센터', '2026-11-30', ids.tol, 9000000, 0, 0, 9, 10, 9);           // 다른 달 — 빠져야 한다
    ins.run('피트니스', '2026-12-01', ids.guen, 4000000, 0, 0, 3, null, null);
    db.exec(`CREATE TABLE IF NOT EXISTS report_attendance (id INTEGER PRIMARY KEY AUTOINCREMENT, staff_id INTEGER NOT NULL, work_date TEXT NOT NULL, check_in TEXT, check_out TEXT, UNIQUE(staff_id, work_date))`);
    const att = db.prepare("INSERT INTO report_attendance (staff_id, work_date, check_in) VALUES (?,?,?)");
    att.run(ids.guen, '2026-12-01', '08:55'); att.run(ids.guen, '2026-12-02', '09:10'); att.run(ids.guen, '2026-12-03', '09:01');
    att.run(ids.tol, '2026-12-02', '09:30');   // 센터 직원 — 피트니스 지각에 안 들어간다

    let d = await (await call('GET', '/kpi-month?month=2026-12', B)).json();
    const c = d.sites.find(s => s.site === '센터'), f = d.sites.find(s => s.site === '피트니스');
    const g = (s, k) => s.items.find(i => i.key === k);
    assert.deepStrictEqual([g(c, 'sales').actual, g(c, 'sales').actual_src, g(c, 'sales').auto_days], [3800000, 'daily', 2]);
    assert.deepStrictEqual([g(c, 'court_util').actual, g(c, 'court_util').rate, g(c, 'court_util').status], [62, 103.3, 'ok']);   // (50+70+66)/3, 목표 60
    assert.strictEqual(g(c, 'new_students').actual, 3);
    assert.deepStrictEqual([g(c, 'complaints').actual, g(c, 'complaints').rate], [3, 100]);
    assert.strictEqual(g(c, 'lesson_students').actual, null);   // 일일보고에 없는 KPI는 직접 입력
    assert.deepStrictEqual([g(f, 'sales').actual, g(f, 'new_members').actual], [4000000, 3]);
    assert.deepStrictEqual([g(f, 'late').actual, g(f, 'late').actual_src, g(f, 'late').auto_days, g(f, 'late').status], [2, 'att', 3, 'ok']);
    assert.strictEqual(g(f, 'complaints').actual, null);   // 불만을 적은 날이 없으면 빈칸

    // 직접 넣으면 그 값이 우선, 비우면 다시 자동
    await call('PUT', '/kpi-month', B, { site: '센터', month: '2026-12', items: [{ key: 'court_util', target: 60, actual: 45 }] });
    d = await (await call('GET', '/kpi-month?month=2026-12', B)).json();
    let cu = g(d.sites.find(s => s.site === '센터'), 'court_util');
    assert.deepStrictEqual([cu.actual, cu.actual_src, cu.auto_val, cu.status], [45, 'manual', 62, 'bad']);
    await call('PUT', '/kpi-month', B, { site: '센터', month: '2026-12', items: [{ key: 'court_util', target: 60, actual: '' }] });
    d = await (await call('GET', '/kpi-month?month=2026-12', B)).json();
    cu = g(d.sites.find(s => s.site === '센터'), 'court_util');
    assert.deepStrictEqual([cu.actual, cu.actual_src], [62, 'daily']);
    // 엑셀에 실적 출처
    const csv = Buffer.from(await (await call('GET', '/kpi-month/export?month=2026-12&site=' + encodeURIComponent('센터'), B)).arrayBuffer()).toString('utf8');
    assert.ok(csv.includes('"코트 가동률","%","높을수록","60","62","일일보고 자동"'));
  });
});

test('추가 KPI를 일일보고 추가 항목과 연결하면 그 칸 숫자 합이 자동 실적 (월간·주간)', async () => {
  await withServer(async ({ db, call, ck, ids }) => {
    const B = ck(0, '', true);
    db.prepare("INSERT INTO report_daily_field (id, site, name, unit, kind, by_boss) VALUES (91,'피트니스','B2B 계약','곳','num',1)").run();
    db.prepare("INSERT INTO report_kpi_custom (site, name, unit, target, by_boss, dfield) VALUES ('피트니스','B2B 계약','곳',3,1,91)").run();
    const ins = db.prepare("INSERT INTO report_daily (site, rdate, staff_id, custom) VALUES (?,?,?,?)");
    ins.run('피트니스', '2026-12-01', ids.guen, JSON.stringify({ f91: 1, f92: 'x' }));
    ins.run('피트니스', '2026-12-02', ids.guen, JSON.stringify({ f91: 1 }));
    ins.run('피트니스', '2026-12-03', ids.guen, JSON.stringify({ f91: '' }));   // 빈 값은 안 셈
    ins.run('피트니스', '2026-11-30', ids.guen, JSON.stringify({ f91: 9 }));    // 다른 달
    const d = await (await call('GET', '/kpi-month?month=2026-12', B)).json();
    const it = d.sites.find(s => s.site === '피트니스').items.find(i => i.name === 'B2B 계약');
    assert.deepStrictEqual([it.actual, it.actual_src, it.auto_days, it.target, it.rate], [2, 'daily', 2, 3, 66.7]);
  });
});

test('일일보고에 고객 불만 건수 칸', () => {
  const ctx = loadApp();
  const html = vm.runInContext('repFormFull', ctx)('센터', null, '2026-12-01');
  assert.ok(html.includes('data-k="complaints"'));
  assert.ok(html.includes('고객 불만 건수'));
});

test('월간KPI 화면: 자동 실적은 칸을 비워 두고 자동 값을 안내, 직접 값이면 표시', () => {
  const ctx = loadApp();
  const base = { key: 'court_util', src: 'daily_court', name: '코트 가동률', unit: '%', dir: 'up', area: 'ops', method: 'm', owner: 'o', target: 60 };
  const a = vm.runInContext('mkRowHtml', ctx)({ ...base, actual: 62, manual: null, auto_val: 62, auto_days: 3, auto_from: 'daily', actual_src: 'daily' }, true);
  assert.ok(a.includes('data-autoval="62"'));
  assert.ok(a.includes('placeholder="62"'));
  assert.ok(/data-mk="actual" value=""/.test(a));
  assert.ok(a.includes('업무보고 자동: 62% (일일보고 3일)'));
  const m = vm.runInContext('mkRowHtml', ctx)({ ...base, actual: 45, manual: 45, auto_val: 62, auto_days: 3, auto_from: 'daily', actual_src: 'manual' }, true);
  assert.ok(/data-mk="actual" value="45"/.test(m));
  assert.ok(m.includes('직접 넣은 값 사용 중'));
  const n = vm.runInContext('mkRowHtml', ctx)({ ...base, key: 'late', src: 'att_late', actual: null, manual: null, auto_val: null, auto_days: 0, auto_from: null, actual_src: null }, true);
  assert.ok(n.includes('아직 근태 기록 없음'));
});

test('지난달 목표 복사: 목표만 가져오고 실적은 비움, 지난달 없으면 기본 목표', async () => {
  await withServer(async ({ call, ck, ids }) => {
    const T = ck(ids.tol, '톨가');
    await call('PUT', '/kpi-month', T, { site: '센터', month: '2026-11', items: [
      { key: 'sales', target: 50000000, actual: 48000000 }, { key: 'court_util', target: 65, actual: 58 }, { key: 'complaints', target: 2, actual: 4 }] });
    const c = await (await call('POST', '/kpi-month/copy', T, { site: '센터', month: '2026-12' })).json();
    assert.strictEqual(c.had_prev, true);
    const g = k => c.items.find(i => i.key === k);
    assert.strictEqual(g('sales').target, 50000000);
    assert.strictEqual(g('court_util').target, 65);
    assert.strictEqual(g('complaints').target, 2);
    assert.strictEqual(g('lesson_renew').target, 70);   // 지난달 처음 저장 때 기본 목표로 채워 둔 값
    assert.ok(c.items.every(i => i.actual == null && i.rate == null));
    // 지난달이 없는 달 → 기본 목표
    const n = await (await call('POST', '/kpi-month/copy', T, { site: '센터', month: '2027-03' })).json();
    assert.strictEqual(n.had_prev, false);
    assert.strictEqual(n.items.find(i => i.key === 'court_util').target, 60);
    // 이미 실적이 있는 달에 복사하면 실적은 지키고 목표만 바뀐다
    await call('PUT', '/kpi-month', T, { site: '센터', month: '2026-12', items: [{ key: 'court_util', target: 10, actual: 50 }] });
    const k = await (await call('POST', '/kpi-month/copy', T, { site: '센터', month: '2026-12' })).json();
    const cu = k.items.find(i => i.key === 'court_util');
    assert.deepStrictEqual([cu.target, cu.actual], [65, 50]);
  });
});

test('권한·엑셀: 대표·총매니저는 두 곳, 매니저는 자기 사업장, 일반 직원 불가 / CSV에 요약·상태', async () => {
  await withServer(async ({ call, ck, ids }) => {
    const B = ck(0, '', true), M = ck(ids.miga, '미가'), T = ck(ids.tol, '톨가'), I = ck(ids.ing, '잉해');
    assert.deepStrictEqual((await (await call('GET', '/kpi-month?month=2026-12', B)).json()).sites.map(s => s.site).sort(), ['센터', '피트니스']);
    assert.strictEqual((await (await call('GET', '/kpi-month?month=2026-12', M)).json()).sites.length, 2);
    assert.strictEqual((await call('GET', '/kpi-month?month=2026-12', I)).status, 403);
    assert.strictEqual((await call('PUT', '/kpi-month', T, { site: '피트니스', month: '2026-12', items: [] })).status, 403);
    assert.strictEqual((await call('PUT', '/kpi-month', B, { site: '센터', month: '2026-12', items: [{ key: 'complaints', target: 3, actual: 5 }] })).status, 200);
    assert.strictEqual((await call('GET', '/kpi-month?month=2026-13', B)).status, 400);
    const buf = Buffer.from(await (await call('GET', '/kpi-month/export?month=2026-12&site=' + encodeURIComponent('센터'), B)).arrayBuffer());
    assert.deepStrictEqual([...buf.subarray(0, 3)], [0xef, 0xbb, 0xbf]);   // BOM — 엑셀에서 한글이 안 깨진다
    const csv = buf.toString('utf8');
    assert.ok(csv.startsWith('﻿사업장,월,분야,KPI'));
    assert.ok(csv.includes('"하와이클럽","2026-12","고객","고객 불만 건수","건","낮을수록","3","5","직접 입력","60","미달"'));
    assert.ok(csv.includes('요약: 달성 0 · 주의 0 · 미달 1'));
    assert.ok(!csv.includes('하와이피트니스'));
  });
});

test('월간KPI 화면: 요약·입력칸·상태 색, 입력하면 바로 다시 계산', () => {
  const ctx = loadApp();
  const it = { key: 'late', name: '직원 지각 횟수', name_mn: 'Хоцролт', unit: '회', dir: 'down', area: 'staff', method: 'm', owner: '매니저', target: 2, actual: 5, rate: 40, status: 'bad' };
  const html = vm.runInContext('mkRowHtml', ctx)(it, true);
  assert.ok(html.includes('class="mkrow bad"'));
  assert.ok(html.includes('data-mk="target"') && html.includes('data-mk="actual"'));
  assert.ok(html.includes('40%'));
  assert.ok(html.includes('미달'));
  assert.ok(!vm.runInContext('mkRowHtml', ctx)(it, false).includes('<input'));
  const auto = vm.runInContext('mkRowHtml', ctx)({ ...it, key: 'per_member', unit: '₮', dir: 'up', auto: ['sales', 'active'], actual: 108000 }, true);
  assert.ok(!auto.includes('data-mk="actual"'));
  assert.ok(auto.includes('108,000'));
  assert.ok(vm.runInContext('mkSummaryHtml', ctx)({ ok: 3, warn: 2, bad: 1 }).includes('달성 <b>3</b>'));
  assert.strictEqual(vm.runInContext("mkRate('up', 60, 45)", ctx), 75);
  assert.strictEqual(vm.runInContext("mkRate('down', 3, 4)", ctx), 75);
  assert.strictEqual(vm.runInContext("mkStatus(80)", ctx), 'warn');
});

test('월간KPI 화면: 맨 위 KPI 뜻·예시(한/몽), KPI마다 예시 줄', () => {
  const ctx = loadApp();
  const g = vm.runInContext('mkGuideHtml', ctx)();
  assert.ok(g.includes('KPI란?') && g.includes('핵심 성과 지표') && g.includes('예)') && g.includes('<details'));
  const it = { key: 'court_util', name: '코트 가동률', name_mn: 'Талбайн ашиглалт', unit: '%', dir: 'up', area: 'ops', method: 'm', method_mn: 'mm', owner: '프런트', owner_mn: 'Ресепшн',
    ex: '운영 가능 300시간 중 예약 186시간 → 62%', ex_mn: 'боломжит 300 цагаас 186 цаг → 62%', target: 60, actual: null, rate: null, status: null };
  assert.ok(vm.runInContext('mkRowHtml', ctx)(it, true).includes('예) 운영 가능 300시간'));
  vm.runInContext("setLang('mn')", ctx);
  assert.ok(vm.runInContext('mkGuideHtml', ctx)().includes('гүйцэтгэлийн гол үзүүлэлт'));
  assert.ok(vm.runInContext('mkRowHtml', ctx)(it, true).includes('Жишээ: боломжит 300 цагаас'));
});
