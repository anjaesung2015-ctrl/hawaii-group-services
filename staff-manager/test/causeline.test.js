// '원인'을 적으라는 체크리스트 줄은 메모 칸이 눈에 띄는 '원인 칸'으로 나온다
const test = require('node:test');
const assert = require('node:assert');
const { loadApp } = require('./apphost');

const cause = { id: 1, tpl_key: 'k1', title: '일 매출을 목표와 비교, 미달이면 원인 한 줄', memo: '비 와서 손님 적음', done: 0 };
const plain = { id: 2, tpl_key: 'k2', title: '청소 점검', memo: '', done: 0 };

test('원인 줄 판별 — 체크리스트만', () => {
  const ctx = loadApp();
  assert.strictEqual(ctx.isCauseLine(cause), true);
  assert.strictEqual(ctx.isCauseLine(plain), false);
  assert.strictEqual(ctx.isCauseLine({ title: '원인 분석', tpl_key: null }), false);
});

test('오늘 탭: 원인 줄은 cause 칸 + 원인 안내', () => {
  const ctx = loadApp();
  Object.assign(ctx.state, { isBoss: false, period: 'today', dayOffset: 0 });
  const h = ctx.renderCheckItem(cause);
  assert.match(h, /class="memo cause"/);
  assert.match(h, /원인 적기/);
  assert.doesNotMatch(ctx.renderCheckItem(plain), /memo cause/);
});

test('직원 현황: 원인 메모는 강조 표시', () => {
  const ctx = loadApp();
  Object.assign(ctx.state, { isBoss: true, myId: 6, period: 'today', dayOffset: 0 });
  const h = ctx.overviewCards([{ staff_id: 54, name: '미가', items: [cause] }], true);
  assert.match(h, /class="m cause">✍ 원인: 비 와서 손님 적음/);
});
