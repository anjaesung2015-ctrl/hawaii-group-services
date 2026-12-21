const test = require('node:test');
const assert = require('node:assert');
const vm = require('vm');
const Database = require('better-sqlite3');
const express = require('express');
const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');
const createReportRoutes = require('../report-simple');
const { loadApp } = require('./apphost');

// 대표가 월간 KPI를 직접 추가·빼기
async function withServer(fn) {
  const db = new Database(':memory:');
  db.exec(`CREATE TABLE report_users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, pin_hash TEXT NOT NULL, is_active INTEGER DEFAULT 1)`);
  const st = { today: '2026-12-10' };
  const app = express(); app.use(express.json()); app.use(cookieParser());
  app.use('/api/report', createReportRoutes(db, { secret: 's', bossPw: 'b', today: () => st.today }));
  const add = (n, job) => db.prepare("INSERT INTO report_users (name, pin_hash, role, job) VALUES (?,?,'staff',?)").run(n, 'x', job).lastInsertRowid;
  const ids = { guen: add('구엔', '피트-매니저'), tol: add('톨가', '센터-매니저') };
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api/report`;
  const ck = (id, boss) => 'report_sess=' + jwt.sign(boss ? { isBoss: true, staff_id: 6 } : { staff_id: id, name: 'x', isBoss: false }, 's');
  const call = (m, q, c, b) => fetch(base + q, { method: m, headers: { 'Content-Type': 'application/json', cookie: c }, body: b ? JSON.stringify(b) : undefined });
  try { await fn({ db, st, call, ck, ids, B: ck(0, true) }); } finally { server.close(); }
}
const items = async (call, c, site, month = '2026-12') => (await (await call('GET', `/kpi-month?month=${month}`, c)).json()).sites.find(s => s.site === site).items;

test('대표가 KPI 추가 → 그 사업장에만 생기고, 매니저가 목표·실적 입력하면 달성률 계산', async () => {
  await withServer(async ({ call, ck, ids, B }) => {
    const r = await call('POST', '/kpi-month/custom', B, { site: '피트니스', name: 'PT 등록', unit: '건', dir: 'up', area: 'sales', target: '20', method: 'PT 결제 건수' });
    assert.strictEqual(r.status, 200);
    const { key } = await r.json();
    const f = await items(call, B, '피트니스');
    assert.strictEqual(f.length, 9);
    const it = f.find(i => i.key === key);
    assert.deepStrictEqual([it.name, it.unit, it.target, it.custom, it.method], ['PT 등록', '건', 20, true, 'PT 결제 건수']);
    assert.ok(!(await items(call, B, '센터')).some(i => i.key === key));

    const G = ck(ids.guen);
    assert.strictEqual((await call('PUT', '/kpi-month', G, { site: '피트니스', month: '2026-12', items: [{ key, target: '20', actual: '15' }] })).status, 200);
    const after = (await items(call, G, '피트니스')).find(i => i.key === key);
    assert.deepStrictEqual([after.actual, after.rate, after.status], [15, 75, 'bad']);
  });
});

test('B2B 항목 추가 — 매니저도, 일일보고 칸이 같이 생기고 이어진다 (2026-12-21)', async () => {
  await withServer(async ({ call, ck, ids, B }) => {
    const r = await call('POST', '/kpi-month/custom', ck(ids.guen), { site: '피트니스', name: 'B2B 미팅', unit: '회', target: 4, b2b: true });
    assert.strictEqual(r.status, 200);
    const { key } = await r.json();
    const it = (await items(call, B, '피트니스')).find(i => i.key === key);
    assert.ok(it && [].concat(it.src || []).some(x => /^dfield_\d+$/.test(x)), 'B2B 연결');
    const plain = (await (await call('POST', '/kpi-month/custom', ck(ids.guen), { site: '피트니스', name: '그냥', target: 1, b2b: false })).json()).key;
    assert.ok(!(await items(call, B, '피트니스')).find(i => i.key === plain).src);
    assert.strictEqual((await call('POST', '/kpi-month/custom', ck(ids.guen), { site: '센터', name: 'x', b2b: true })).status, 403);
  });
});

test('매니저는 자기 사업장만 KPI 추가·빼기, 이름 없으면 거절', async () => {
  await withServer(async ({ call, ck, ids, B }) => {
    assert.strictEqual((await call('POST', '/kpi-month/custom', ck(ids.guen), { site: '센터', name: 'a' })).status, 403);   // 남의 사업장
    const mine = (await (await call('POST', '/kpi-month/custom', ck(ids.guen), { site: '피트니스', name: 'PT', target: 5 })).json()).key;
    assert.ok((await items(call, B, '피트니스')).some(i => i.key === mine));
    assert.strictEqual((await call('DELETE', `/kpi-month/custom/${mine.slice(1)}`, ck(ids.tol))).status, 403);
    assert.strictEqual((await call('DELETE', `/kpi-month/custom/${mine.slice(1)}`, ck(ids.guen))).status, 403);   // 자기 것도 승인 요청으로 (2026-12-18)
    assert.strictEqual((await call('DELETE', `/kpi-month/custom/${mine.slice(1)}`, B)).status, 200);
    assert.strictEqual((await call('POST', '/kpi-month/custom', B, { site: '피트니스', name: '  ' })).status, 400);
    assert.strictEqual((await call('POST', '/kpi-month/custom', B, { site: '없음', name: 'a' })).status, 400);
    const { key } = await (await call('POST', '/kpi-month/custom', B, { site: '센터', name: '카페 매출', unit: '₮' })).json();
    assert.strictEqual((await call('DELETE', `/kpi-month/custom/${key.slice(1)}`, ck(ids.guen))).status, 403);
    assert.strictEqual((await call('DELETE', `/kpi-month/custom/${key.slice(1)}`, ck(ids.tol))).status, 403);   // 대표가 추가한 것
    assert.strictEqual((await call('DELETE', `/kpi-month/custom/${key.slice(1)}`, B)).status, 200);
  });
});

test('빼면 이번 달부터 안 보이고, 지난달 저장 기록은 남는다', async () => {
  await withServer(async ({ call, st, B }) => {
    st.today = '2026-11-15';
    const { key } = await (await call('POST', '/kpi-month/custom', B, { site: '센터', name: '카페 매출', unit: '₮', target: 100 })).json();
    await call('PUT', '/kpi-month', B, { site: '센터', month: '2026-11', items: [{ key, target: 100, actual: 90 }] });
    st.today = '2026-12-10';
    assert.ok((await items(call, B, '센터', '2026-12')).some(i => i.key === key));
    assert.strictEqual((await call('DELETE', `/kpi-month/custom/${key.slice(1)}`, B)).status, 200);
    assert.ok(!(await items(call, B, '센터', '2026-12')).some(i => i.key === key));
    const nov = (await items(call, B, '센터', '2026-11')).find(i => i.key === key);
    assert.strictEqual(nov.actual, 90);
  });
});

test('달 중간에 추가해도 기본 목표가 보이고, 지난달 목표 복사에도 들어간다', async () => {
  await withServer(async ({ call, B }) => {
    await call('PUT', '/kpi-month', B, { site: '센터', month: '2026-12', items: [{ key: 'sales', target: 1000 }] });   // 이미 시작한 달
    const { key } = await (await call('POST', '/kpi-month/custom', B, { site: '센터', name: '카페', target: 50 })).json();
    assert.strictEqual((await items(call, B, '센터')).find(i => i.key === key).target, 50);
    await call('PUT', '/kpi-month', B, { site: '센터', month: '2026-12', items: [{ key, target: 70 }] });
    const cp = await (await call('POST', '/kpi-month/copy', B, { site: '센터', month: '2027-01' })).json();
    assert.strictEqual(cp.items.find(i => i.key === key).target, 70);
  });
});

test('화면: 근태·인사 탭은 누구에게도 안 보이고, KPI 추가 칸은 대표·매니저만', () => {
  const ctx = loadApp();
  const hidden = vm.runInContext('tabHidden', ctx);
  for (const boss of [true, false]) {
    ctx.state.isBoss = boss; ctx.state.managerSite = boss ? null : '센터';
    assert.strictEqual(hidden('att'), true);
    assert.strictEqual(hidden('hr'), true);
  }
  const addHtml = vm.runInContext('mkAddHtml', ctx);
  ctx.state.isBoss = false;
  assert.ok(addHtml().includes('data-mkadd'));   // 매니저도 추가
  ctx.state.managerSite = null;
  assert.strictEqual(addHtml(), '');             // 일반 직원은 없음
  ctx.state.isBoss = true;
  assert.ok(addHtml().includes('data-mkadd'));
  const row = vm.runInContext('mkRowHtml', ctx)({ key: 'x3', cid: 3, custom: true, name: 'PT', unit: '건', dir: 'up', area: 'sales', method: '', owner: '대표', target: 1, actual: null }, true);
  assert.ok(row.includes('data-mkdel="3"'));
});

test('월간 기본 목표: 대표가 정하면 저장 안 한 달·새 달 첫 저장·복사(지난달 없을 때)에 쓰인다', async () => {
  await withServer(async ({ call, ck, ids, B }) => {
    const G = ck(ids.guen);
    assert.strictEqual((await call('PATCH', '/kpi-month/default', G, { site: '피트니스', key: 'renew', target: 70 })).status, 403);
    assert.strictEqual((await call('PATCH', '/kpi-month/default', B, { site: '피트니스', key: 'per_member', target: 1 })).status, 400);   // 자동 계산 항목
    assert.strictEqual((await call('PATCH', '/kpi-month/default', B, { site: '피트니스', key: 'nope', target: 1 })).status, 400);
    assert.strictEqual((await call('PATCH', '/kpi-month/default', B, { site: '피트니스', key: 'renew', target: '75' })).status, 200);
    assert.strictEqual((await call('PATCH', '/kpi-month/default', B, { site: '피트니스', key: 'sales', target: '30,000,000' })).status, 200);
    let f = await items(call, G, '피트니스', '2027-01');
    assert.deepStrictEqual([f.find(i => i.key === 'renew').target, f.find(i => i.key === 'renew').def_target, f.find(i => i.key === 'sales').target], [75, 75, 30000000]);
    // 새 달 첫 저장: 안 보낸 항목도 대표 기본 목표로 채워진다
    await call('PUT', '/kpi-month', G, { site: '피트니스', month: '2027-01', items: [{ key: 'new_members', target: 40 }] });
    f = await items(call, G, '피트니스', '2027-01');
    assert.strictEqual(f.find(i => i.key === 'renew').target, 75);
    // 다른 사업장엔 영향 없음
    assert.strictEqual((await items(call, B, '센터', '2027-01')).find(i => i.key === 'sales').target, null);
    // 복사: 지난달 기록 없으면 대표 기본 목표
    const cp = await (await call('POST', '/kpi-month/copy', B, { site: '피트니스', month: '2027-05' })).json();
    assert.strictEqual(cp.items.find(i => i.key === 'renew').target, 75);
    // 추가 KPI 기본 목표도 바꿀 수 있다
    const { key } = await (await call('POST', '/kpi-month/custom', B, { site: '피트니스', name: 'PT', target: 10 })).json();
    assert.strictEqual((await call('PATCH', '/kpi-month/default', B, { site: '피트니스', key, target: 12 })).status, 200);
    assert.strictEqual((await items(call, B, '피트니스', '2027-03')).find(i => i.key === key).target, 12);
    assert.strictEqual((await call('PATCH', '/kpi-month/default', B, { site: '센터', key, target: 12 })).status, 404);   // 다른 사업장 키
  });
});

test('화면: 기본 목표 칸은 대표만', () => {
  const ctx = loadApp();
  const row = vm.runInContext('mkRowHtml', ctx);
  const it = { key: 'renew', name: '재등록', unit: '%', dir: 'up', area: 'customer', method: 'm', owner: 'o', target: 60, def_target: 75, actual: null };
  ctx.state.isBoss = true;
  assert.ok(row(it, true).includes('data-mkdef="renew"'));
  ctx.state.isBoss = false;
  assert.ok(!row(it, true).includes('data-mkdef'));
});

test('대표가 추가한 건 매니저가 못 뺀다 (월간·주간·일일), 매니저가 추가한 건 뺄 수 있다', async () => {
  await withServer(async ({ call, ck, ids, B }) => {
    const G = ck(ids.guen);
    const cases = [
      ['/kpi-month/custom', { site: '피트니스', name: 'a' }],
      ['/weekly/custom', { site: '피트니스', name: 'b' }],
      ['/daily/field', { site: '피트니스', name: 'c' }],
    ];
    for (const [url, body] of cases) {
      const boss = (await (await call('POST', url, B, body)).json()).key.slice(1);
      const mine = (await (await call('POST', url, G, body)).json()).key.slice(1);
      const r = await call('DELETE', `${url}/${boss}`, G);
      assert.strictEqual(r.status, 403, url);
      assert.strictEqual((await r.json()).error, 'boss_added');
      // 월간·주간은 매니저 자기 것도 승인 요청으로만 (2026-12-18)
      assert.strictEqual((await call('DELETE', `${url}/${mine}`, G)).status, url === '/daily/field' ? 200 : 403, url);
      assert.strictEqual((await call('DELETE', `${url}/${boss}`, B)).status, 200, url);
    }
    // 화면용 표시
    await call('POST', '/kpi-month/custom', B, { site: '피트니스', name: 'd' });
    const it = (await items(call, G, '피트니스')).find(i => i.name === 'd');
    assert.strictEqual(it.by_boss, true);
  });
});

test('화면: 매니저에겐 대표 추가 항목의 빼기 버튼이 없다', () => {
  const ctx = loadApp();
  const row = vm.runInContext('mkRowHtml', ctx);
  const it = { key: 'x1', cid: 1, custom: true, by_boss: true, name: 'PT', unit: '', dir: 'up', area: 'sales', method: '', owner: '대표', target: null, actual: null };
  ctx.state.isBoss = false; ctx.state.managerSite = '피트니스';
  assert.ok(!row(it, true).includes('data-mkdel'));
  // 2026-12-18부터 매니저는 자기가 추가한 월간 KPI도 빼기 버튼 없이 ✎ → 대표 승인 요청
  assert.ok(!row({ ...it, by_boss: false }, true).includes('data-mkdel') && row({ ...it, by_boss: false }, true).includes('data-boss="1"'));
  const wk = vm.runInContext('wkCustomRows', ctx);
  assert.ok(!wk([{ key: 'w1', id: 1, name: 'a', dir: 'up', by_boss: true }], true).includes('data-wkdel'));
  const cfg = vm.runInContext('repCfgHtml', ctx)({ site: '피트니스', fields: [{ key: 'f1', id: 1, name: 'a', kind: 'num', by_boss: true }] });
  assert.ok(!cfg.includes('data-dfdel') && cfg.includes('🔒'));
  ctx.state.isBoss = true;
  assert.ok(row(it, true).includes('data-mkdel'));
});
