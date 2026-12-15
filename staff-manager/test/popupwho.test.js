const test = require('node:test');
const assert = require('node:assert');
const vm = require('vm');
const fs = require('fs');
const path = require('path');
const { loadApp } = require('./apphost');

// 2026-12-15 대표: 새 업데이트 팝업 「보기」가 안 들어가짐 + 이름 누르면 그 사람이 한 일 보기
function ctxWith() {
  const ctx = loadApp();
  for (const f of ['popup.js', 'home.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '../public', f), 'utf8'), ctx, { filename: f });
  return ctx;
}

test('팝업: 이름은 그 사람 화면으로 가는 버튼, 보고 종류는 그 탭으로', () => {
  const ctx = ctxWith();
  vm.runInContext(`state.isBoss = true; apQueue = [
    { id: 1, at: '2026-12-15 10:00:00', staff_id: 55, name: '구엔', kind: 'asgprog', label: '지시 진행 상황', detail: '런닝머신 수리' },
    { id: 2, at: '2026-12-15 10:05:00', staff_id: 54, name: '미가', kind: 'daily', label: '일일보고' },
    { id: 3, at: '2026-12-15 10:06:00', staff_id: null, name: '', kind: 'daily', label: '일일보고' }]; apShow();`, ctx);
  const h = vm.runInContext("document.getElementById('actPop').innerHTML", ctx);
  assert.ok(h.includes('data-apwho="55"') && h.includes('구엔 ›'), h);
  assert.ok(h.includes('<div class="apRow" data-apwho="55">'), '지시 진행 줄은 줄 전체도 그 사람으로');
  assert.ok(h.includes('<div class="apRow" data-apgo="rep">') && h.includes('data-apwho="54"'), '일일보고 줄은 탭, 이름은 사람');
});
