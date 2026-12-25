// ---- 출근·퇴근 사진 (2026-12-25 대표: "출퇴근은 무조건 사진 찍어서 올리고 … 모든걸 올리게끔") ----
// 직원 「오늘」 맨 위 카드. 체크리스트의 출근(open)·마감(close) 사진 줄을 큰 단추로 보여 줄 뿐, 저장은 그 줄에 된다(app.js uploadPhoto).
// 출근 사진이 없으면 다른 할 일은 서버가 막는다(open_first). 이름은 cph 로 시작
const cphL = (ko, mn) => (typeof LANG !== 'undefined' && LANG === 'mn') ? mn : ko;
function cphHtml(items) {
  if (state.isBoss || viewLocked()) return '';
  const l = (items || []).filter(i => i.tpl_key && i.item_date === kst(0));
  const open = l.find(i => i.tpl_photo === 'open'), close = l.find(i => i.tpl_photo === 'close');
  if (!open || !close || !l.some(i => i.tpl_photo === 'all')) return '';   // 사진 전체 필수가 시작된 날부터
  const has = i => (i.photos || []).length;
  const pic = l.filter(i => i.tpl_photo), left = pic.filter(i => !i.done).length;
  const row = (i, ko, mn, on) => `<div class="cphRow" data-id="${i.id}" style="flex:1;min-width:0;text-align:center">` + (has(i)
    ? `<div style="padding:12px 6px;border-radius:12px;background:#12291f;color:#6FF6D0;font-weight:700">✓ ${cphL(ko, mn)}<br>${escapeHtml(i.photos[0].at)}</div>`
    : `<label style="display:block;padding:12px 6px;border-radius:12px;font-weight:700;cursor:pointer;${on ? 'background:#D4A843;color:#000' : 'background:#262626;color:#A39E93'}">📷 ${cphL(ko, mn)}<br>${cphL('사진 찍기', 'зураг авах')}<input class="camIn" type="file" accept="image/*" capture="environment" hidden></label>`) +
    `<span class="pmsg" style="display:block;font-size:13px"></span></div>`;
  return `<div class="card cphCard" style="border:2px solid ${has(open) ? '#2E2E2E' : '#D4A843'}"><h3>📸 ${cphL('출근 · 퇴근 사진', 'Ирсэн · явсан зураг')}</h3>` +
    `<div style="display:flex;gap:10px">${row(open, '출근', 'Ирсэн', true)}${row(close, '퇴근', 'Явах', !!has(open))}</div>` +
    `<div class="hint" style="margin-top:8px">${has(open) ? '' : `<b style="color:#F6966F">${cphL('출근 사진을 먼저 찍어야 할 일을 시작할 수 있습니다.', 'Эхлээд ирсэн зургаа авсны дараа ажлаа эхлүүлнэ.')}</b><br>`}` +
    `${cphL('시계 옆에서 찍어 주세요. 할 일은 끝낸 뒤 결과 사진을 올려야 완료됩니다. 전화·정산처럼 찍기 어려운 일은 적은 종이나 화면을 찍어 주세요.', 'Цагны хажууд зургаа авна уу. Ажил бүрийг дуусгаад үр дүнгийн зургийг оруулж байж дууссанд тооцно. Утас, тооцоо гэх мэт зураг авахад хэцүү ажлын бол бичсэн цаас эсвэл дэлгэцээ авна уу.')}</div>` +
    `<div style="margin-top:6px;font-weight:700;color:${left ? '#F0CD75' : '#6FF6D0'}">${left ? cphL(`사진이 필요한 일 ${left}개 남음`, `Зураг дутуу ажил: ${left}`) : cphL('사진을 모두 올렸습니다 ✓', 'Бүх зураг орсон ✓')} (${pic.length - left}/${pic.length})</div></div>`;
}
function cphBind(el) {
  el.querySelectorAll('.cphRow').forEach(n => { const c = n.querySelector('.camIn'); if (c) c.onchange = e => { const f = e.target.files && e.target.files[0]; if (f) uploadPhoto(n, n.dataset.id, f); }; });
}
