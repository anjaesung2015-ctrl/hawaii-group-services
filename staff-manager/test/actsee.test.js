const test = require('node:test');
const assert = require('node:assert');
const vm = require('vm');
const fs = require('fs');
const path = require('path');
const { loadApp } = require('./apphost');

// 2026-12-25 대표: 할 일 완료 팝업 「보기」를 눌렀는데 무엇을 했는지 안 보임
function ctxWith() {
  const ctx = loadApp();
  for (const f of ['popup.js', 'home.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '../public', f), 'utf8'), ctx, { filename: f });
  return ctx;
}

test('오늘 업데이트: 완료한 할 일이 전부 나오고 고른 사람은 펼쳐진다', () => {
  const ctx = ctxWith();
  const h = vm.runInContext(`hmActHtml([
    { at: '2026-12-25 11:32:00', staff_id: 55, name: '구엔', kind: 'item', detail: '런닝머신 수리' },
    { at: '2026-12-25 11:00:00', staff_id: 55, name: '구엔', kind: 'item', detail: '포징룸 정리' },
    { at: '2026-12-25 10:00:00', staff_id: 87, name: '가나', kind: 'numbers', detail: '2026-12-25' },
    { at: '2026-12-25 09:59:00', staff_id: 87, name: '가나', kind: 'numbers', detail: '2026-12-25' }], 0, new Set(['55']))`, ctx);
  assert.ok(h.includes('런닝머신 수리') && h.includes('포징룸 정리'), h);
  assert.ok(/data-actp="55" open/.test(h) && !/data-actp="87" open/.test(h), h);
  assert.strictEqual(h.split('data-aptr="2026-12-25"').length - 1, 1, '똑같은 자동 저장 줄은 한 번만');
});

test('팝업: 「보기」·완료 줄은 소식이 난 날의 업데이트 카드로', () => {
  const ctx = ctxWith();
  vm.runInContext(`
    state.isBoss = true; render = () => {};
    var see = {}, row = { dataset: {} }, box = { style: {}, querySelector: s => s === '.apSee' ? see : {}, querySelectorAll: s => s === '[data-apact]' ? [row] : [] };
    document.getElementById = () => box;
    var y = kst(-1);
    apQueue = [{ id: 1, at: y + ' 22:00:00', staff_id: 87, name: '가나', kind: 'item', detail: '정산' },
               { id: 2, at: y + ' 22:09:00', staff_id: 55, name: '구엔', kind: 'item', detail: '인수인계' }];
    apShow();`, ctx);
  assert.ok(vm.runInContext('box.innerHTML', ctx).includes('data-apact="55"'));
  vm.runInContext('see.onclick()', ctx);
  assert.deepStrictEqual(JSON.parse(vm.runInContext('JSON.stringify([state.period, state.homeOff, state.actFocus])', ctx)), ['home', -1, [55, 87]]);
  vm.runInContext('row.dataset = { apact: "87", apday: kst(0) }; row.onclick()', ctx);
  assert.deepStrictEqual(JSON.parse(vm.runInContext('JSON.stringify([state.homeOff, state.actFocus])', ctx)), [0, [87]]);
});
