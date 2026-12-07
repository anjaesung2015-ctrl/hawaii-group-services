const test = require('node:test');
const assert = require('node:assert');
const vm = require('vm');
const Database = require('better-sqlite3');
const express = require('express');
const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');
const createReportRoutes = require('../report-simple');
const { loadApp } = require('./apphost');

// 대표 일일보고 설정: 기본 하루 목표 + 항목 추가
const TODAY = '2026-12-01';
const JOBS = [
  { key: '피트-매니저', site: '피트니스', role: '매니저', label_ko: 'a', label_mn: 'a', tasks: [] },
  { key: '센터-매니저', site: '센터', role: '매니저', label_ko: 'c', label_mn: 'c', tasks: [] },
];
async function withServer(fn) {
  const db = new Database(':memory:');
  db.exec(`CREATE TABLE report_users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, pin_hash TEXT NOT NULL, is_active INTEGER DEFAULT 1)`);
  const app = express(); app.use(express.json()); app.use(cookieParser());
  app.use('/api/report', createReportRoutes(db, { secret: 's', bossPw: 'b', today: () => TODAY, jobs: JOBS }));
  const add = (n, job) => db.prepare("INSERT INTO report_users (name, pin_hash, role, job) VALUES (?,?,'staff',?)").run(n, 'x', job).lastInsertRowid;
  const ids = { guen: add('구엔', '피트-매니저'), tol: add('톨가', '센터-매니저') };
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api/report`;
  const ck = (id, boss) => 'report_sess=' + jwt.sign(boss ? { isBoss: true, staff_id: 6 } : { staff_id: id, name: 'x', isBoss: false }, 's');
  const call = (m, q, c, b) => fetch(base + q, { method: m, headers: { 'Content-Type': 'application/json', cookie: c }, body: b ? JSON.stringify(b) : undefined });
  try { await fn({ call, ck, ids, B: ck(0, true) }); } finally { server.close(); }
}
const site = async (call, c, s, date = TODAY) => (await (await call('GET', `/daily?date=${date}`, c)).json()).sites.find(x => x.site === s);

test('기본 하루 목표: 대표가 정하면 보이고, 매니저가 목표를 비우고 저장해도 들어간다', async () => {
  await withServer(async ({ call, ck, ids, B }) => {
    const G = ck(ids.guen);
    assert.strictEqual((await call('PATCH', '/daily/default', G, { site: '피트니스', target: 1 })).status, 403);
    assert.strictEqual((await call('PATCH', '/daily/default', B, { site: '피트니스', target: 'x' })).status, 400);
    assert.strictEqual((await call('PATCH', '/daily/default', B, { site: '피트니스', target: '1,500,000' })).status, 200);
    assert.strictEqual((await site(call, G, '피트니스')).def_target, 1500000);
    assert.strictEqual((await site(call, B, '센터')).def_target, null);
    await call('PUT', '/daily', G, { date: TODAY, cash: 1200000, target: '' });
    const r = (await site(call, B, '피트니스')).report;
    assert.deepStrictEqual([r.target, r.rate], [1500000, 80]);
    await call('PUT', '/daily', G, { date: TODAY, cash: 1200000, target: 1200000 });   // 매니저가 넣은 값이 우선
    assert.strictEqual((await site(call, B, '피트니스')).report.rate, 100);
  });
});

test('항목 추가: 그 사업장 매니저가 숫자·글 입력, 대표가 보고, 빼도 기록은 남는다', async () => {
  await withServer(async ({ call, ck, ids, B }) => {
    assert.strictEqual((await call('POST', '/daily/field', ck(ids.guen), { site: '센터', name: 'a' })).status, 403);   // 남의 사업장
    assert.strictEqual((await call('POST', '/daily/field', B, { site: '센터', name: ' ' })).status, 400);
    const n = (await (await call('POST', '/daily/field', B, { site: '센터', name: 'PT 상담', unit: '건', kind: 'num' })).json()).key;
    const tx = (await (await call('POST', '/daily/field', B, { site: '센터', name: '특이사항', kind: 'text' })).json()).key;
    const T = ck(ids.tol);
    let s = await site(call, T, '센터');
    assert.deepStrictEqual(s.fields.map(f => [f.key, f.kind, f.value]), [[n, 'num', null], [tx, 'text', null]]);
    assert.deepStrictEqual((await site(call, B, '피트니스')).fields, []);
    assert.strictEqual((await call('PUT', '/daily', T, { date: TODAY, custom: { [n]: 'abc' } })).status, 400);
    assert.strictEqual((await call('PUT', '/daily', T, { date: TODAY, custom: { [n]: '3', [tx]: '코트 조명 1개 고장' } })).status, 200);
    s = await site(call, B, '센터');
    assert.deepStrictEqual(s.fields.map(f => f.value), [3, '코트 조명 1개 고장']);
    assert.strictEqual((await call('DELETE', `/daily/field/${n.slice(1)}`, ck(ids.guen))).status, 403);
    assert.strictEqual((await call('DELETE', `/daily/field/${n.slice(1)}`, B)).status, 200);
    // 매니저도 자기 사업장 항목 추가·빼기
    const own = (await (await call('POST', '/daily/field', T, { site: '센터', name: '레슨 문의' })).json()).key;
    assert.strictEqual((await call('DELETE', `/daily/field/${own.slice(1)}`, T)).status, 200);
    assert.deepStrictEqual((await site(call, B, '센터')).fields.map(f => f.key), [n, tx]);   // 값 있던 날은 남음
    assert.deepStrictEqual((await site(call, B, '센터', '2026-11-30')).fields.map(f => f.key), [tx]);   // 다른 날엔 빠짐
  });
});

test('화면: 매니저 입력칸·대표 보기·설정 칸은 대표만', () => {
  const ctx = loadApp();
  const fields = [{ key: 'f1', id: 1, name: 'PT 상담', unit: '건', kind: 'num', value: 3 }, { key: 'f2', id: 2, name: '특이', unit: '', kind: 'text', value: null }];
  const form = vm.runInContext('repForm', ctx)('센터', null, TODAY, { fields, def_target: 1500000 });
  assert.ok(form.includes('data-dk="f1"') && form.includes('data-dk="f2"'));
  assert.ok(vm.runInContext('repFormFull', ctx)('센터', null, TODAY, { fields, def_target: 1500000 }).includes('1,500,000'));   // 예전 전체 칸 양식: 기본 목표 미리 채움
  const view = vm.runInContext('repFieldsHtml', ctx)(fields, false);
  assert.ok(view.includes('PT 상담') && !view.includes('특이'));
  const cfg = vm.runInContext('repCfgHtml', ctx);
  ctx.state.isBoss = false;
  assert.strictEqual(cfg({ site: '센터', fields }), '');
  ctx.state.managerSite = '센터';   // 매니저: 항목 추가·빼기는 되고 기본 목표 칸은 없음
  const mc = cfg({ site: '센터', fields, def_target: 5 });
  assert.ok(mc.includes('data-dfadd') && mc.includes('data-dfdel') && !mc.includes('data-ddef'));
  ctx.state.managerSite = null;
  ctx.state.isBoss = true;
  const c = cfg({ site: '센터', fields, def_target: 5 });
  assert.ok(c.includes('data-ddef="센터"') && c.includes('data-dfdel="1"') && c.includes('data-dfadd="센터"'));
});
