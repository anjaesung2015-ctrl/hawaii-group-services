// 새 버전 자동 새로 고침 (tr.js) — 정규식의 역슬래시가 빠져 한 번도 동작하지 않던 버그 (2026-12-23)
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path'), vm = require('vm');
const SRC = fs.readFileSync(path.join(__dirname, '..', 'public', 'tr.js'), 'utf8');

async function visit({ live, fields = [], tried = null }) {
  let reloads = 0, onVis;
  const store = { ver_tried: tried };
  const ctx = { Date, Map, WeakSet, Set, setTimeout, clearTimeout, setInterval() {}, LANG: 'ko',
    fetch: async () => ({ ok: true, text: async () => `<script src="app.js?v=${live}"></script>` }),
    sessionStorage: { getItem: k => store[k], setItem: (k, v) => { store[k] = v; } },
    location: { reload() { reloads++; } },
    document: { hidden: false, getElementById: () => null, addEventListener: (e, f) => { onVis = f; },
      querySelector: q => q.startsWith('script') ? { src: 'http://x/app.js?v=20261223a' } : null,
      querySelectorAll: q => q.startsWith('textarea') ? fields : [] } };
  vm.createContext(ctx); vm.runInContext(SRC, ctx);
  onVis(); await new Promise(r => setTimeout(r, 10));
  onVis(); await new Promise(r => setTimeout(r, 10));
  return reloads;
}
const field = (value, defaultValue, shown = true) => ({ type: 'text', value, defaultValue, getClientRects: () => shown ? [1] : [] });

test('새 버전이면 한 번만 새로 고치고, 같은 버전이면 그대로', async () => {
  assert.equal(await visit({ live: '20261223b' }), 1);
  assert.equal(await visit({ live: '20261223a' }), 0);
  assert.equal(await visit({ live: '20261223b', tried: '20261223b' }), 0);
});
test('저장 안 한 값이 있으면 기다린다 (숨은 로그인 칸·저장된 값은 상관없음)', async () => {
  assert.equal(await visit({ live: '20261223b', fields: [field('120000', '')] }), 0);
  assert.equal(await visit({ live: '20261223b', fields: [field('5000', '5000'), field('1111', '', false)] }), 1);
});
