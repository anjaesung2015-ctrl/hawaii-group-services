const test = require('node:test');
const assert = require('node:assert');
const vm = require('vm');
const Database = require('better-sqlite3');
const express = require('express');
const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');
const createReportRoutes = require('../report-simple');
const { loadApp } = require('./apphost');

// 대표가 주간 KPI를 직접 추가·빼기 — 매니저가 주마다 목표·실적, 달성률 자동
async function withServer(fn) {
  const db = new Database(':memory:');
  db.exec(`CREATE TABLE report_users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, pin_hash TEXT NOT NULL, is_active INTEGER DEFAULT 1)`);
  const st = { today: '2026-12-02' };   // 수요일, 주 = 11-30
  const app = express(); app.use(express.json()); app.use(cookieParser());
  app.use('/api/report', createReportRoutes(db, { secret: 's', bossPw: 'b', today: () => st.today }));
  const add = (n, job) => db.prepare("INSERT INTO report_users (name, pin_hash, role, job) VALUES (?,?,'staff',?)").run(n, 'x', job).lastInsertRowid;
  const ids = { guen: add('구엔', '피트-매니저'), tol: add('톨가', '센터-매니저') };
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api/report`;
  const ck = (id, boss) => 'report_sess=' + jwt.sign(boss ? { isBoss: true, staff_id: 6 } : { staff_id: id, name: 'x', isBoss: false }, 's');
  const call = (m, q, c, b) => fetch(base + q, { method: m, headers: { 'Content-Type': 'application/json', cookie: c }, body: b ? JSON.stringify(b) : undefined });
  try { await fn({ st, call, ck, ids, B: ck(0, true) }); } finally { server.close(); }
}
const site = async (call, c, s, week = '2026-11-30') => (await (await call('GET', `/weekly?week=${week}`, c)).json()).sites.find(x => x.site === s);

test('대표가 추가 → 그 사업장 매니저가 목표·실적 입력 → 달성률·상태', async () => {
  await withServer(async ({ call, ck, ids, B }) => {
    const { key } = await (await call('POST', '/weekly/custom', B, { site: '피트니스', name: 'PT 등록', unit: '건', dir: 'up' })).json();
    const G = ck(ids.guen);
    let f = await site(call, G, '피트니스');
    assert.deepStrictEqual(f.customs.map(c => [c.key, c.name, c.target]), [[key, 'PT 등록', null]]);
    assert.deepStrictEqual((await site(call, B, '센터')).customs, []);
    assert.strictEqual((await call('PUT', '/weekly', G, { week: '2026-11-30', custom: { [key]: { target: '10', actual: '9' } } })).status, 200);
    f = await site(call, B, '피트니스');
    assert.deepStrictEqual([f.customs[0].target, f.customs[0].actual, f.customs[0].rate, f.customs[0].status], [10, 9, 90, 'warn']);
    // 기존 칸은 그대로 저장됨
    assert.strictEqual((await call('PUT', '/weekly', G, { week: '2026-11-30', target: 500, custom: { [key]: { target: 'abc' } } })).status, 400);
  });
});

test('매니저는 자기 사업장만 추가·빼기 / 빼면 새 주엔 안 보이고 값 있던 주엔 남는다', async () => {
  await withServer(async ({ st, call, ck, ids, B }) => {
    assert.strictEqual((await call('POST', '/weekly/custom', ck(ids.guen), { site: '센터', name: 'a' })).status, 403);
    const own = (await (await call('POST', '/weekly/custom', ck(ids.tol), { site: '센터', name: '레슨' })).json()).key;
    assert.strictEqual((await call('DELETE', `/weekly/custom/${own.slice(1)}`, ck(ids.guen))).status, 403);
    assert.strictEqual((await call('DELETE', `/weekly/custom/${own.slice(1)}`, ck(ids.tol))).status, 403);   // 자기 것도 승인 요청으로 (2026-12-18)
    assert.strictEqual((await call('DELETE', `/weekly/custom/${own.slice(1)}`, B)).status, 200);
    assert.strictEqual((await call('POST', '/weekly/custom', B, { site: '센터', name: '' })).status, 400);
    const { key } = await (await call('POST', '/weekly/custom', B, { site: '센터', name: '대관', dir: 'up' })).json();
    await call('PUT', '/weekly', ck(ids.tol), { week: '2026-11-30', custom: { [key]: { target: 5, actual: 6 } } });
    assert.strictEqual((await call('DELETE', `/weekly/custom/${key.slice(1)}`, ck(ids.guen))).status, 403);
    assert.strictEqual((await call('DELETE', `/weekly/custom/${key.slice(1)}`, B)).status, 200);
    assert.strictEqual((await site(call, B, '센터', '2026-11-30')).customs[0].actual, 6);
    st.today = '2026-12-09';
    assert.deepStrictEqual((await site(call, B, '센터', '2026-12-07')).customs, []);
  });
});

test('화면: 매니저는 입력칸, 대표는 보기+빼기+추가 칸', () => {
  const ctx = loadApp();
  const rows = vm.runInContext('wkCustomRows', ctx);
  const c = [{ key: 'w1', id: 1, name: 'PT', unit: '건', dir: 'up', target: 10, actual: 9, rate: 90, status: 'warn' }];
  ctx.state.isBoss = false; ctx.state.managerSite = '센터';
  const m = rows(c, true);
  assert.ok(m.includes('data-ck="w1"') && m.includes('data-cf="target"') && !m.includes('data-wkdel') && m.includes('data-krq="week:1"') && m.includes('data-boss="1"'));   // 매니저는 ✎ → 승인 요청 (2026-12-18)
  assert.ok(vm.runInContext('wkAddHtml', ctx)('센터').includes('data-wkadd'));   // 매니저도 추가
  ctx.state.managerSite = null;
  ctx.state.isBoss = true;
  const b = rows(c, false);
  assert.ok(b.includes('data-wkdel="1"') && b.includes('90%') && !b.includes('data-cf'));
  assert.strictEqual(rows([], false), '');
  assert.ok(vm.runInContext('wkAddHtml', ctx)('센터').includes('data-wkadd="센터"'));
  ctx.state.isBoss = false;
  assert.strictEqual(vm.runInContext('wkAddHtml', ctx)('센터'), '');
});

test('기본 목표: 추가할 때 넣으면 매주 들어가고, 매니저가 그 주 목표를 넣으면 그게 우선', async () => {
  await withServer(async ({ st, call, ck, ids, B }) => {
    const { key } = await (await call('POST', '/weekly/custom', B, { site: '센터', name: '대관', unit: '건', target: '20' })).json();
    let c = (await site(call, B, '센터')).customs[0];
    assert.deepStrictEqual([c.target, c.def_target], [20, 20]);
    const T = ck(ids.tol);
    await call('PUT', '/weekly', T, { week: '2026-11-30', custom: { [key]: { actual: 15 } } });   // 목표 비움 → 기본 목표
    c = (await site(call, B, '센터')).customs[0];
    assert.deepStrictEqual([c.target, c.rate], [20, 75]);
    await call('PUT', '/weekly', T, { week: '2026-11-30', custom: { [key]: { target: 15, actual: 15 } } });
    assert.strictEqual((await site(call, B, '센터')).customs[0].rate, 100);
    // 대표가 기본 목표를 바꾸면 다음 주부터 새 값 (이번 주 매니저 목표는 그대로)
    assert.strictEqual((await call('PATCH', `/weekly/custom/${key.slice(1)}`, T, { target: 30 })).status, 403);
    assert.strictEqual((await call('PATCH', `/weekly/custom/${key.slice(1)}`, B, { target: 'x' })).status, 400);
    assert.strictEqual((await call('PATCH', `/weekly/custom/${key.slice(1)}`, B, { target: '30' })).status, 200);
    assert.strictEqual((await site(call, B, '센터')).customs[0].target, 15);
    st.today = '2026-12-09';
    assert.strictEqual((await site(call, B, '센터', '2026-12-07')).customs[0].target, 30);
    assert.strictEqual((await call('POST', '/weekly/custom', B, { site: '센터', name: 'a', target: '-5' })).status, 400);
  });
});
