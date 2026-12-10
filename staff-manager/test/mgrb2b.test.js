const test = require('node:test');
const assert = require('node:assert');
const vm = require('vm');
const fs = require('fs');
const path = require('path');
const { loadApp } = require('./apphost');

// 매니저·총매니저 「🎯 해야 할 일」 카드에 🤝 B2B (2026-12-10 "미가 업무보고에도 b2b")
test('해야 할 일 카드: 사업장마다 🤝 B2B 칸 (총매니저는 두 곳)', async () => {
  const ctx = loadApp();
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../public/home.js'), 'utf8'), ctx, { filename: 'home.js' });
  const fit = { site: '피트니스', report: null, fields: [{ key: 'f2', name: 'B2B 계약 / Гэрээ', kind: 'num', by_boss: true, value: 1 }] };
  const cen = { site: '센터', report: null, fields: [] };
  const data = {
    '/daily': { sites: [fit, cen], editable: [] },
    '/kpi-month': { sites: [
      { site: '피트니스', items: [{ key: 'x6', src: ['dfield_2'], name: 'B2B 계약 / Гэрээ', unit: '곳', actual: 2, target: 3, rate: 66.7, status: 'bad' }] },
      { site: '센터', items: [{ key: 'x8', src: ['dfield_6'], name: '대회 신청 팀 / Тэмцээний баг', unit: '팀', actual: 0, target: 8, rate: 0, status: 'bad' }] }], editable: [] },
  };
  ctx.fetch = async (url) => {
    const k = Object.keys(data).find(p => String(url).includes(p + '?'));
    return { ok: !!k, status: k ? 200 : 404, json: async () => (k ? data[k] : null) };
  };
  const html = await vm.runInContext('mgrTodoCard', ctx)();
  assert.ok(html.includes('🎯'));
  assert.strictEqual((html.match(/🤝 B2B/g) || []).length, 2);
  assert.ok(html.includes('<b>2</b> / 3 곳') && html.includes('오늘 +1'));
  assert.ok(html.includes('대회 신청 팀') && html.includes('<b>0</b> / 8 팀'));
});
