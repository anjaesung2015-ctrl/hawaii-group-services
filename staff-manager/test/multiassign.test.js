// 대표가 직원 현황에서 여러 직원에게 한 번에 지시하는 패널
const test = require('node:test');
const assert = require('node:assert');
const { loadApp } = require('./apphost');

const rows = [
  { staff_id: 6, name: '사장님', items: [] },
  { staff_id: 54, name: '미가', items: [] },
  { staff_id: 55, name: '구엔<b>', items: [] },
];

test('대표 본인은 빼고 직원마다 체크박스', () => {
  const ctx = loadApp();
  Object.assign(ctx.state, { isBoss: true, myId: 6, period: 'today', dayOffset: 0 });
  const html = ctx.multiAsgHtml(rows);
  assert.match(html, /data-mid="54"/);
  assert.match(html, /data-mid="55"/);
  assert.doesNotMatch(html, /data-mid="6"/);
  assert.match(html, /구엔&lt;b&gt;/);   // 이름은 이스케이프
  assert.match(html, /data-mall="1"/);
});

test('직원이 없으면 패널 없음', () => {
  const ctx = loadApp();
  Object.assign(ctx.state, { isBoss: true, myId: 6, period: 'today', dayOffset: 0 });
  assert.strictEqual(ctx.multiAsgHtml([{ staff_id: 6, name: '사장님' }]), '');
});
