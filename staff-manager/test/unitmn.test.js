const test = require('node:test');
const assert = require('node:assert');
const vm = require('vm');
const fs = require('fs');
const path = require('path');
const { loadApp } = require('./apphost');

// 단위 표시 — 몽골어 화면이면 몽골어 (2026-12-10)
test('uL: 몽골어 화면은 곳·명·팀 등을 몽골어로, ₮·%·한국어 화면은 그대로', () => {
  const ctx = loadApp();
  const uL = vm.runInContext('uL', ctx);
  vm.runInContext('LANG = "ko"', ctx);
  assert.deepStrictEqual(['곳', '명', '팀', '₮', '%'].map(uL), ['곳', '명', '팀', '₮', '%']);
  vm.runInContext('LANG = "mn"', ctx);
  assert.deepStrictEqual(['곳', '명', '팀', '회', '건', '시간', '₮', '%', ''].map(uL), ['компани', 'хүн', 'баг', 'удаа', 'тохиолдол', 'цаг', '₮', '%', '']);
  // 한눈에·해야 할 일의 🤝 B2B 칸도
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../public/home.js'), 'utf8'), ctx, { filename: 'home.js' });
  const ms = { items: [{ key: 'x6', src: ['dfield_2'], name: 'B2B 계약 / Гэрээ', unit: '곳', actual: 2, target: 3, rate: 66.7, status: 'bad' }] };
  const h = vm.runInContext('hmB2bHtml', ctx)({ fields: [] }, ms, true);
  assert.ok(h.includes('<b>2</b> / 3 компани') && !h.includes('곳'));
});
