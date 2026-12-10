const test = require('node:test');
const assert = require('node:assert');
const vm = require('vm');
const fs = require('fs');
const path = require('path');
const { loadApp } = require('./apphost');

// 지시 진행 상황 화면 (2026-12-10)
function ctxWith() {
  const ctx = loadApp();
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../public/asgprog.js'), 'utf8'), ctx, { filename: 'asgprog.js' });
  return ctx;
}

test('직원 오늘 목록의 📌 지시: 안 시작이면 ▶ 시작·진행 적기, 진행중이면 %, 완료면 버튼 없음', () => {
  const ctx = ctxWith();
  vm.runInContext("state.isBoss = false; state.period = 'today';", ctx);
  const day = vm.runInContext("itemDateFor('today')", ctx);
  const render = it => vm.runInContext('renderCheckItem', ctx)({ id: 7, from_boss: 1, title: '제안서', memo: '', item_date: day, ...it });
  const todo = render({ done: 0 });
  assert.ok(todo.includes('data-apg="7"') && todo.includes('▶ 시작') && todo.includes('진행 상황 적기') && todo.includes('안 시작'));
  const doing = render({ done: 0, prog_state: 'doing', prog_pct: 60, due_date: '2000-01-01' });
  assert.ok(doing.includes('🔄 진행중 60%') && !doing.includes('▶ 시작') && doing.includes('마감 지남'));
  const done = render({ done: 1, prog_state: 'doing', prog_pct: 100 });
  assert.ok(done.includes('✅ 완료') && !done.includes('진행 상황 적기') && done.includes('진행 기록'));
  // 일반 할 일엔 없음
  assert.ok(!vm.runInContext('renderCheckItem', ctx)({ id: 8, title: '내 일', item_date: day }).includes('data-apg'));
  // 대표 화면엔 적기 버튼 없음
  vm.runInContext('state.isBoss = true;', ctx);
  assert.ok(!render({ done: 0 }).includes('▶ 시작'));
});

test('한눈에 📌 지시 진행 상황 카드: 요약·마감 지남 먼저·마지막 메모·완료는 접기', async () => {
  const ctx = ctxWith();
  const data = { today: '2026-12-10', summary: { todo: 1, doing: 1, done: 1, overdue: 1 }, items: [
    { id: 1, name: '구엔', item_date: '2026-12-09', days: 2, title: '진행중 일', state: 'doing', prog_pct: 30, prog_state: 'doing', done: 0, last_note: { at: '2026-12-10 15:20:00', note: '인사팀 미팅' } },
    { id: 2, name: '미가', item_date: '2026-12-01', days: 10, title: '늦은 서류', state: 'todo', done: 0, due_date: '2026-12-05', overdue: true },
    { id: 3, name: 'Tulgaa', item_date: '2026-12-08', days: 3, title: '끝난 일', state: 'done', done: 1 },
  ] };
  ctx.fetch = async (u) => ({ ok: String(u).includes('asg-progress'), status: 200, json: async () => data });
  const h = await vm.runInContext('apgHomeHtml', ctx)();
  assert.ok(h.includes('📌 지시 진행 상황'));
  assert.ok(h.includes('⬜ 안 시작 1') && h.includes('🔄 진행중 1') && h.includes('✅ 완료 1') && h.includes('마감 지남 1'));
  assert.ok(h.indexOf('늦은 서류') < h.indexOf('진행중 일'), '마감 지난 것이 먼저');
  assert.ok(h.includes('인사팀 미팅') && h.includes('2일째'));
  assert.ok(h.indexOf('<details') < h.indexOf('끝난 일'), '완료는 접힌 곳에');
});
