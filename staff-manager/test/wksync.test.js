const test = require('node:test');
const assert = require('node:assert');
const Database = require('better-sqlite3');

// 주간 KPI 숫자 「저장」 버튼 + 주간 → 월간 반영 (2026-12-07)
async function withServer(today, fn) {
  const express = require('express');
  const cookieParser = require('cookie-parser');
  const jwt = require('jsonwebtoken');
  const createReportRoutes = require('../report-simple');
  const db = new Database(':memory:');
  db.exec(`CREATE TABLE report_users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, pin_hash TEXT NOT NULL, is_active INTEGER DEFAULT 1)`);
  const sent = [];
  const app = express(); app.use(express.json()); app.use(cookieParser());
  const clock = { today };
  app.use('/api/report', createReportRoutes(db, { secret: 's', bossPw: 'b', today: () => clock.today, notify: async (id, text) => { sent.push(text); } }));
  const add = (n, job) => db.prepare("INSERT INTO report_users (name, pin_hash, role, job) VALUES (?,?,'staff',?)").run(n, 'x', job).lastInsertRowid;
  const ids = { guen: add('구엔', '피트-매니저'), tul: add('Tulgaa', '센터-매니저'), rec: add('가나', '피트-리셉션'), gm: add('미가', '총매니저') };
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api/report`;
  const ck = (id, n, boss) => 'report_sess=' + jwt.sign(boss ? { isBoss: true, staff_id: 6 } : { staff_id: id, name: n, isBoss: false }, 's');
  const call = (m, q, c, b) => fetch(base + q, { method: m, headers: { 'Content-Type': 'application/json', cookie: c }, body: b ? JSON.stringify(b) : undefined });
  try { await fn({ db, call, ck, ids, clock, sent }); } finally { server.close(); }
}
const item = (s, k) => s.items.find(i => i.key === k);
const fit = d => d.sites.find(x => x.site === '피트니스');

test('주간 저장 버튼: 대표·총매니저·매니저 저장 가능, 직원·남의 사업장 불가, 월간 실적에 합쳐짐', async () => {
  await withServer('2026-12-09', async ({ call, ck, ids, sent }) => {
    const B = ck(0, '', true), G = ck(ids.guen, '구엔'), M = ck(ids.gm, '미가'), R = ck(ids.rec, '가나'), T = ck(ids.tul, 'Tulgaa');
    await call('PUT', '/kpi-month', B, { site: '피트니스', month: '2026-12', items: [{ key: 'sales', target: 60000000 }, { key: 'renew', target: 60 }] });

    let w = await (await call('GET', '/weekly?week=2026-12-07', B)).json();
    assert.deepStrictEqual(w.editable, []);
    assert.deepStrictEqual(w.num_editable.sort(), ['센터', '피트니스'].sort());
    assert.deepStrictEqual((await (await call('GET', '/weekly?week=2026-12-07', T)).json()).num_editable, ['센터']);

    assert.strictEqual((await call('PUT', '/weekly/kpis', R, { site: '피트니스', week: '2026-12-07', kpis: {} })).status, 403);
    assert.strictEqual((await call('PUT', '/weekly/kpis', T, { site: '피트니스', week: '2026-12-07', kpis: {} })).status, 403);

    // 12/14 주는 대표가, 12/7 주는 총매니저가 매출 실적 입력
    let r = await call('PUT', '/weekly/kpis', B, { site: '피트니스', week: '2026-12-14', kpis: { sales: { target: '15,000,000', actual: '12,000,000' }, renew: { actual: 50 } } });
    assert.strictEqual(r.status, 200);
    assert.ok((await r.json()).synced.includes('sales'));
    r = await call('PUT', '/weekly/kpis', M, { site: '피트니스', week: '2026-12-07', kpis: { sales: { actual: 8000000 }, renew: { actual: 70 } } });
    assert.strictEqual(r.status, 200);

    const mon = fit(await (await call('GET', '/kpi-month?month=2026-12', B)).json());
    assert.strictEqual(item(mon, 'sales').actual, 20000000);     // 1200만 + 800만
    assert.strictEqual(item(mon, 'sales').target, 60000000);     // 월간 목표는 그대로
    assert.strictEqual(item(mon, 'renew').actual, 60);           // % 는 평균
    assert.strictEqual(sent.length, 0);                          // 숫자 저장은 승인 요청 알림 없음

    // 숫자만 저장된 주는 아직 '안 올린' 주 — 매니저가 처음 올리면 대표 알림
    w = await (await call('GET', '/weekly?week=2026-12-07', G)).json();
    assert.strictEqual(fit(w).kpi, null);
    assert.strictEqual(item(fit(w), 'sales').actual, 8000000);
    r = await (await call('PUT', '/weekly', G, { week: '2026-12-07', kpis: { sales: { actual: 9000000 } }, tasks: [{ t: '과제' }] })).json();
    assert.strictEqual(r.created, true);
    assert.strictEqual(sent.length, 1);
    assert.strictEqual(item(fit(await (await call('GET', '/kpi-month?month=2026-12', B)).json()), 'sales').actual, 21000000);   // 매니저 올리기도 월간 반영

    // 매니저는 지난 지난주 못 고침, 대표는 가능
    assert.strictEqual((await call('PUT', '/weekly/kpis', G, { site: '피트니스', week: '2026-11-23', kpis: {} })).status, 403);
    assert.strictEqual((await call('PUT', '/weekly/kpis', B, { site: '피트니스', week: '2026-11-23', kpis: { sales: { actual: 1 } } })).status, 200);
  });
});

test('월간 목표가 비어 있으면 주간 목표로 채움 (합계형 = 주 평균 × 그 달 주 수)', async () => {
  await withServer('2026-12-09', async ({ call, ck }) => {
    const B = ck(0, '', true);
    await call('PUT', '/kpi-month', B, { site: '센터', month: '2026-12', items: [{ key: 'sales', target: null }] });
    await call('PUT', '/weekly/kpis', B, { site: '센터', week: '2026-12-07', kpis: { sales: { target: 10000000 } } });
    const mon = (await (await call('GET', '/kpi-month?month=2026-12', B)).json()).sites.find(x => x.site === '센터');
    assert.strictEqual(item(mon, 'sales').target, 40000000);     // 12월 월요일 4번 (7·14·21·28)
  });
});
