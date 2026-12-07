// 대표가 주간·월간·연간 탭을 누르면 '직원 현황'(읽기 전용) 대신 '내 업무'로 열려야 적을 수 있다
const test = require('node:test');
const assert = require('node:assert');
const { loadApp } = require('./apphost');

function boss(ctx, period, target = 'all') {
  Object.assign(ctx.state, { isBoss: true, myId: 6, targetStaff: target, period });
}

test('대표: 직원 현황에서 주간·연간 탭 → 내 업무로 전환', () => {
  const ctx = loadApp();
  for (const p of ['week', 'year']) {
    boss(ctx, p);
    assert.strictEqual(ctx.mineOnFreeTab(), true, p);
    assert.strictEqual(ctx.state.targetStaff, 6, p);
  }
});

test('대표: 오늘·내일 등 다른 탭은 직원 현황 유지', () => {
  const ctx = loadApp();
  for (const p of ['today', 'tomorrow', 'hist', 'kpi', 'month']) {
    boss(ctx, p);
    assert.strictEqual(ctx.mineOnFreeTab(), false, p);
    assert.strictEqual(ctx.state.targetStaff, 'all', p);
  }
});

test('대표가 특정 직원을 보고 있으면 그대로 둔다', () => {
  const ctx = loadApp();
  boss(ctx, 'week', 53);
  assert.strictEqual(ctx.mineOnFreeTab(), false);
  assert.strictEqual(ctx.state.targetStaff, 53);
});

test('직원은 영향 없음', () => {
  const ctx = loadApp();
  Object.assign(ctx.state, { isBoss: false, staffId: 53, targetStaff: 53, period: 'week' });
  assert.strictEqual(ctx.mineOnFreeTab(), false);
  assert.strictEqual(ctx.state.targetStaff, 53);
});

test('자동으로 내 업무가 됐으면 오늘 탭으로 나갈 때 직원 현황으로 복귀', () => {
  const ctx = loadApp();
  boss(ctx, 'week');
  ctx.mineOnFreeTab();
  ctx.state.period = 'year'; ctx.mineOnFreeTab();
  assert.strictEqual(ctx.state.targetStaff, 6);
  ctx.state.period = 'today'; ctx.mineOnFreeTab();
  assert.strictEqual(ctx.state.targetStaff, 'all');
});

test('대표가 직접 내 업무를 골랐으면 오늘 탭에서도 그대로', () => {
  const ctx = loadApp();
  boss(ctx, 'today', 6);
  ctx.state.autoMine = false;
  ctx.mineOnFreeTab();
  assert.strictEqual(ctx.state.targetStaff, 6);
});

test('자동으로 내 업무가 된 뒤 월간으로 가면 직원 현황으로 돌아온다', () => {
  const ctx = loadApp();
  boss(ctx, 'week');
  ctx.mineOnFreeTab();
  ctx.state.period = 'month'; ctx.mineOnFreeTab();
  assert.strictEqual(ctx.state.targetStaff, 'all');
});
