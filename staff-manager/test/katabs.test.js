const test = require('node:test');
const assert = require('node:assert');
const vm = require('vm');
const fs = require('fs');
const path = require('path');
const { loadApp } = require('./apphost');

test('KPI 한눈에: 버튼마다 한 칸, 고른 칸만 보이고 모르는 값이면 첫 칸', () => {
  const ctx = loadApp();
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../public/kall.js'), 'utf8'), ctx);
  const html = (panes, cur) => vm.runInContext(`kaPanesHtml(${JSON.stringify(panes)}, ${JSON.stringify(cur)}, 'kaTab')`, ctx);
  const P = [{ id: '센터', label: '하와이클럽', html: '<i>A</i>' }, { id: 'b2b', label: '🤝 B2B', html: '<i>B</i>' }];
  let h = html(P, 'b2b');
  assert.strictEqual((h.match(/data-katab=/g) || []).length, 2);
  assert.ok(h.includes('data-kapane="b2b" data-kakind="kaTab"><i>B</i>'));
  assert.ok(h.includes('data-kapane="센터" data-kakind="kaTab" style="display:none"><i>A</i>'));
  h = html(P, '없는칸');
  assert.ok(h.includes('data-kapane="센터" data-kakind="kaTab"><i>A</i>'));
  assert.strictEqual(html(P.slice(0, 1), 'b2b'), '<i>A</i>');   // 하나뿐이면 버튼 없이
});
