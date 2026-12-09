// 매니저별 카드 화면 — 체크한 것이 카드에 실제로 그려지는지 (2026-12-09 managers.checked 를 빠뜨려 안 보이던 버그)
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path'), vm = require('vm');

test('매니저 카드에 오늘 체크한 것(체크리스트 포함)이 펼쳐져 보이고, 총매니저 카드엔 대표 확인 저장 버튼', async () => {
  const data = {
    '/daily/recent?days=14': { managers: [{ id: 54, name: '미가', job: '총매니저', checked: [{ date: '2026-12-09', title: '마감 점검', tpl: true }] }, { id: 55, name: '구엔', job: '피트-매니저', checked: [] }], items: [] },
    '/gm-daily?date=2026-12-09': { show: true, cards: [{ staff_id: 54, boss_ok: false, boss_comment: '' }] },
  };
  const ctx = { LANG: 'ko', state: { isBoss: true }, SITE_KEY: {}, t: k => k, kst: () => '2026-12-09',
    escapeHtml: s => String(s), api: async p => ({ ok: true, json: async () => data[p] }) };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'drecent.js'), 'utf8'), ctx);
  const h = await vm.runInContext('drcHtml("2026-12-09")', ctx);
  const [mi, gu] = h.split('<div class="card"').slice(1);
  assert.ok(mi.includes('마감 점검') && !mi.includes('<details'), '체크리스트도 접지 않고 보임');
  assert.ok(mi.includes('오늘 체크 1개'));
  assert.ok(mi.includes('data-gmdbsave="54"'));
  assert.ok(!gu.includes('오늘 체크') && !gu.includes('data-gmdbsave'), '0개면 배지 없음, 일반 매니저는 총괄 확인 칸 없음');
});
