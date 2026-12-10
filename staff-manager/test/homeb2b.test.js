const test = require('node:test');
const assert = require('node:assert');
const vm = require('vm');
const fs = require('fs');
const path = require('path');

// 한눈에 사업장 카드의 🤝 B2B 칸 (2026-12-10)
function ctx() {
  const c = { escapeHtml: s => String(s).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch])) };
  vm.createContext(c);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../public/home.js'), 'utf8'), c);
  return c;
}

test('한눈에 B2B: 연결된 KPI 이번 달 실적/목표·오늘 값, 대표 글 칸, 언어별 이름', () => {
  const c = ctx();
  const s = { fields: [
    { key: 'f2', name: 'B2B 계약 / Гэрээ байгуулсан', kind: 'num', by_boss: true, value: 1 },
    { key: 'f4', name: 'B2B 진행 내용 / B2B явц', kind: 'text', by_boss: true, value: '이마트 인사팀 미팅' },
    { key: 'f9', name: '매니저 메모', kind: 'text', by_boss: false, value: '안 보임' },
  ] };
  const ms = { items: [
    { key: 'sales', src: ['daily_sales'], name: '월 총매출', actual: 5 },
    { key: 'x6', src: ['dfield_2'], name: 'B2B 계약 / Гэрээ байгуулсан', unit: '곳', actual: 2, target: 3, rate: 66.7, status: 'bad' },
  ] };
  const ko = c.hmB2bHtml(s, ms, false);
  assert.ok(ko.includes('🤝 B2B'));
  assert.ok(ko.includes('B2B 계약') && !ko.includes('Гэрээ'));
  assert.ok(ko.includes('<b>2</b> / 3 곳'));
  assert.ok(ko.includes('오늘 +1'));
  assert.ok(ko.includes('66.7%'));
  assert.ok(ko.includes('이마트 인사팀 미팅'));
  assert.ok(!ko.includes('안 보임') && !ko.includes('월 총매출'));
  const mn = c.hmB2bHtml(s, ms, true);
  assert.ok(mn.includes('Гэрээ байгуулсан') && mn.includes('өнөөдөр +1'));
  // 접힌 설명 — 화면 언어대로
  assert.ok(ko.includes('<details') && ko.includes('B2B란?') && ko.includes('누적 아님') && !ko.includes('B2B гэж'));
  assert.ok(mn.includes('B2B гэж юу вэ?') && mn.includes('нийлбэр биш') && !mn.includes('B2B란'));
  // 아무것도 없으면 칸 자체가 없다
  assert.strictEqual(c.hmB2bHtml({ fields: [] }, { items: [ms.items[0]] }, false), '');
  assert.strictEqual(c.hmB2bHtml({}, null, false), '');
});
