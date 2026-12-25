const test = require('node:test');
const assert = require('node:assert');
const vm = require('vm');
const { loadApp } = require('./apphost');

// 일일보고 화면 조각 — 매니저는 입력칸, 사장님은 읽기 + 확인/코멘트
const REP = { cash: 300000, card: 500000, transfer: null, target: 1000000, sales: 800000, rate: 80,
  headcount: 4, new_members: 1, renewals: 2, decision: '수리 승인', settle_ok: 1, boss_ok: 0, by: '바트' };

test('간단한 일일보고: 5칸(오늘 한 일 · 매출 3칸 · 신규 · 문제 · 내일)만', () => {
  const ctx = loadApp();
  const s = vm.runInContext('repForm', ctx)('센터', REP, '2026-12-01');
  for (const k of ['main_work', 'cash', 'card', 'transfer', 'new_members', 'issues', 'tomorrow']) assert.ok(s.includes(`data-k="${k}"`), k);
  for (const k of ['planned', 'headcount', 'expense', 'balance', 'pos_diff', 'court_util', 'repair', 'settle_ok']) assert.ok(!s.includes(`data-k="${k}"`), k);
  assert.strictEqual((s.match(/<textarea/g) || []).length, 3);
  assert.ok(s.includes('data-save="센터"'));
});

test('예전 전체 일일보고 양식(피트니스): 숫자 12칸(가동률 없음) + 글 12칸 + 정산 체크 + 저장 버튼', () => {
  const ctx = loadApp();
  const html = vm.runInContext('repFormFull', ctx)('피트니스', REP, '2026-12-01');
  assert.strictEqual((html.match(/data-k="(planned|headcount|cash|card|transfer|expense|balance|target|pos_diff|new_members|renewals|churn|court_util)"/g) || []).length, 12);
  assert.ok(!html.includes('court_util'));
  assert.strictEqual((html.match(/<textarea/g) || []).length, 12);
  for (const k of ['absent', 'main_work', 'issues', 'repair', 'purchase', 'note']) assert.ok(html.includes(`data-k="${k}"`), k);
  assert.ok(html.includes('data-k="settle_ok" checked'));
  assert.ok(html.includes('300,000'));
  assert.ok(html.includes('data-save="피트니스"'));
});

test('사장님 보기: 확인 체크와 코멘트 칸, 매니저 보기엔 없음', () => {
  const ctx = loadApp();
  ctx.state.isBoss = true;
  const view = vm.runInContext('repView', ctx);
  const b = view('센터', REP, '2026-12-01');
  assert.ok(b.includes('data-bok="센터"'));
  assert.ok(b.includes('data-bcm="센터"'));
  assert.ok(b.includes('수리 승인'));
  ctx.state.isBoss = false;
  assert.ok(!view('센터', REP, '2026-12-01').includes('data-bok'));
});

test('일일보고 탭은 사장님·매니저만', () => {
  const ctx = loadApp();
  const hidden = vm.runInContext('tabHidden', ctx);
  ctx.state.isBoss = false; ctx.state.managerSite = null;
  assert.strictEqual(hidden('rep'), true);
  assert.strictEqual(hidden('score'), true, '직원은 종합을 못 본다');
  ctx.state.managerSite = '센터';
  assert.strictEqual(hidden('rep'), false);
  assert.strictEqual(hidden('score'), false, '매니저도 종합을 본다 (2026-12-25)');
  ctx.state.isBoss = true;
  assert.strictEqual(hidden('rep'), false);
});

test('총매출·달성률 요약', () => {
  const ctx = loadApp();
  const html = vm.runInContext('repSummary', ctx)(REP);
  assert.ok(html.includes('800,000'));
  assert.ok(html.includes('80%'));
});
