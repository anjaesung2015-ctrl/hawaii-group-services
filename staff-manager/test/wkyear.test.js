const test = require('node:test');
const assert = require('node:assert');
const Database = require('better-sqlite3');

// 주간 KPI 목표·실적 줄 + 연간 KPI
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
  const ids = { guen: add('구엔', '피트-매니저'), tul: add('Tulgaa', '센터-매니저'), rec: add('가나', '피트-리셉션'), cnt: add('카운터', '센터-카운터') };
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api/report`;
  const ck = (id, n, boss) => 'report_sess=' + jwt.sign(boss ? { isBoss: true, staff_id: 6 } : { staff_id: id, name: n, isBoss: false }, 's');
  const call = (m, q, c, b) => fetch(base + q, { method: m, headers: { 'Content-Type': 'application/json', cookie: c }, body: b ? JSON.stringify(b) : undefined });
  try { await fn({ db, call, ck, ids, clock }); } finally { server.close(); }
}
const item = (s, k) => s.items.find(i => i.key === k);

test('주간 KPI: 항목마다 목표·실적·달성률, 실적 비우면 업무보고 자동, 직접 넣으면 그게 우선', async () => {
  await withServer('2026-12-09', async ({ call, ck, ids }) => {
    const G = ck(ids.guen, '구엔'), R = ck(ids.rec, '가나');
    // 직원 오늘 숫자 → 신규 자동
    await call('PUT', '/kpi-input', R, { date: '2026-12-09', values: { new_members: 3, expiring: 4, renewed: 3 } });
    await call('PUT', '/kpi-input', R, { date: '2026-12-08', values: { new_members: 2 } });
    let w = await (await call('GET', '/weekly?week=2026-12-09', G)).json();
    let s = w.sites.find(x => x.site === '피트니스');
    assert.deepStrictEqual(s.items.map(i => i.key), ['target', 'new_members', 'renewal_rate', 'churn']);
    assert.strictEqual(item(s, 'new_members').actual, 5);
    assert.strictEqual(item(s, 'new_members').auto_from, 'staff');
    assert.strictEqual(item(s, 'renewal_rate').actual, 75);
    // 목표 + 이탈 실적 직접 입력
    const r = await call('PUT', '/weekly', G, { week: '2026-12-07', target: '5,000,000', new_members: 10, renewal_rate: 60, churn: 4, actuals: { churn: 5, new_members: '' } });
    assert.strictEqual(r.status, 200);
    w = await (await call('GET', '/weekly?week=2026-12-07', G)).json();
    s = w.sites.find(x => x.site === '피트니스');
    assert.strictEqual(item(s, 'new_members').rate, 50);           // 5 / 10
    assert.strictEqual(item(s, 'renewal_rate').rate, 125);
    assert.strictEqual(item(s, 'churn').manual, 5);
    assert.strictEqual(item(s, 'churn').rate, 80);                 // 낮을수록: 4 / 5
    assert.strictEqual(item(s, 'churn').status, 'warn');
    assert.strictEqual(item(s, 'target').actual, null);            // 일일보고 없음
    // 직접 넣은 실적이 자동보다 우선
    await call('PUT', '/weekly', G, { week: '2026-12-07', target: '5,000,000', new_members: 10, renewal_rate: 60, churn: 4, actuals: { new_members: 9 } });
    s = (await (await call('GET', '/weekly?week=2026-12-07', G)).json()).sites.find(x => x.site === '피트니스');
    assert.strictEqual(item(s, 'new_members').actual, 9); assert.strictEqual(item(s, 'new_members').auto_val, 5);
    assert.strictEqual((await call('PUT', '/weekly', G, { week: '2026-12-07', actuals: { churn: 'abc' } })).status, 400);
    // 센터는 코트 가동률 줄이 있다
    const c = (await (await call('GET', '/weekly?week=2026-12-07', ck(ids.tul, 'Tulgaa'))).json()).sites.find(x => x.site === '센터');
    assert.ok(item(c, 'court_util'));
  });
});

test('연간 KPI: 월별 실적 합계/평균, 연간 목표(직접·추천), 권한', async () => {
  await withServer('2026-12-09', async ({ call, ck, ids, clock }) => {
    const G = ck(ids.guen, '구엔'), B = ck(0, '', true);
    clock.today = '2026-11-10';
    await call('PUT', '/kpi-month', G, { site: '피트니스', month: '2026-11', items: [{ key: 'new_members', target: 30, actual: 20 }, { key: 'renew', target: 60, actual: 50 }] });
    clock.today = '2026-12-09';
    await call('PUT', '/kpi-month', G, { site: '피트니스', month: '2026-12', items: [{ key: 'new_members', target: 30, actual: 25 }, { key: 'renew', target: 60, actual: 70 }] });
    let y = await (await call('GET', '/kpi-year?year=2026', G)).json();
    assert.deepStrictEqual(y.sites.map(s => s.site), ['피트니스']);
    let s = y.sites[0];
    assert.strictEqual(y.months.length, 12);
    assert.strictEqual(item(s, 'new_members').actual, 45);          // 합계
    assert.strictEqual(item(s, 'new_members').agg, 'sum');
    assert.strictEqual(item(s, 'new_members').target, 360);         // 추천: 월 30 × 12
    assert.strictEqual(item(s, 'new_members').target_src, 'suggest');
    assert.strictEqual(item(s, 'renew').actual, 60);                // % 는 평균
    assert.strictEqual(item(s, 'renew').target, 60);
    assert.strictEqual(item(s, 'renew').rate, 100);
    // 연간 목표 직접
    assert.strictEqual((await call('PUT', '/kpi-year', G, { site: '피트니스', year: '2026', items: [{ key: 'new_members', target: 300 }] })).status, 200);
    s = (await (await call('GET', '/kpi-year?year=2026', G)).json()).sites[0];
    assert.strictEqual(item(s, 'new_members').target, 300); assert.strictEqual(item(s, 'new_members').rate, 15);
    // 비우면 추천값으로
    await call('PUT', '/kpi-year', G, { site: '피트니스', year: '2026', items: [{ key: 'new_members', target: '' }] });
    s = (await (await call('GET', '/kpi-year?year=2026', G)).json()).sites[0];
    assert.strictEqual(item(s, 'new_members').target_src, 'suggest');
    // 권한: 피트니스 매니저는 센터 못 고침, 직원은 못 봄, 대표는 두 곳
    assert.strictEqual((await call('PUT', '/kpi-year', G, { site: '센터', year: '2026', items: [] })).status, 403);
    assert.strictEqual((await call('GET', '/kpi-year', ck(ids.rec, '가나'))).status, 403);
    assert.strictEqual((await (await call('GET', '/kpi-year?year=2026', B)).json()).sites.length, 2);
    assert.strictEqual((await call('GET', '/kpi-year?year=26', B)).status, 400);
    // 내년은 아직 지난 달이 없다
    assert.strictEqual((await (await call('GET', '/kpi-year?year=2027', B)).json()).months.length, 0);
  });
});
