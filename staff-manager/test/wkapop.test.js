const test = require('node:test');
const assert = require('node:assert');
const vm = require('vm');
const fs = require('fs');
const path = require('path');
const { loadApp } = require('./apphost');

// 2026-12-25 대표: 승인이 팝업으로 뜨게
test('승인 팝업: 올렸는데 승인 전인 주간 KPI 와 수정·삭제 요청만, 내용과 승인 버튼', () => {
  const ctx = loadApp();
  ctx.setInterval = () => 0; ctx.setTimeout = () => 0;
  for (const f of ['popup.js', 'kpireq.js', 'wkapprove.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '../public', f), 'utf8'), ctx, { filename: f });
  vm.runInContext(`var K = (site, kpi) => ({ site, kpi, items: [{ name: '총매출', unit: '₮', target: 30000000, actual: null }, { name: '빈 칸', unit: '', target: null, actual: null }], customs: [] });
    var L = wkaPick([{ week: '2026-12-21', sites: [K('센터', { boss_ok: 0, by: '미가', updated_at: '2026-12-25 16:35:13', tasks: [{ t: 'Game <day>', goal: '20' }] }), K('피트니스', { boss_ok: 1, tasks: [] })] },
      { week: '2026-12-14', sites: [K('센터', null)] }, null], [{ id: 3, kind: 'kpi', site: '센터', by: '미가', name: '식당', action: 'del', created_at: '2026-12-25 10:00:00' }]);`, ctx);
  assert.deepStrictEqual(JSON.parse(vm.runInContext('JSON.stringify(L.map(x => x.key))', ctx)), ['w|센터|2026-12-21|2026-12-25 16:35:13', 'r|3']);
  const h = vm.runInContext('L.map(wkaCard).map(c => c.body + c.foot).join("")', ctx);
  assert.ok(h.includes('30,000,000₮') && h.includes('Game &lt;day&gt;') && !h.includes('빈 칸'), h);
  assert.strictEqual(h.split('data-wka="ok"').length - 1, 2);
  assert.strictEqual(h.split('data-wka="no"').length - 1, 1);
});
