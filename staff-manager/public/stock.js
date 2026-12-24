// 📦 재고 화면 (2026-12-24 대표 요청) — 서버 stock.js. 고치기는 구엔만, 나머지 매니저·대표는 보기만
//   주문 수량·상태는 서버가 계산한다. 함수·상태 이름은 stk* (전역 충돌 방지)
const stkL = (ko, mn) => LANG === 'mn' ? mn : ko;
const stkSite = s => s === '센터' ? stkL('센터', 'Төв') : stkL('피트니스', 'Фитнес');
const STK_ST = {
  ok: ['충분', 'Хангалттай', 'ok'], order: ['주문', 'Захиалах', 'warn'], now: ['바로 주문', 'Яаралтай захиалах', 'late'],
  need_base: ['기준 입력 필요', 'Суурь тоо оруулна уу', ''], need_cur: ['현재 입력 필요', 'Одоогийн тоо оруулна уу', ''],
};
let stkNew = {};   // 새 품목 칸에 적다 만 값 — 다시 그려도 남는다
let stkMsg = null;
const stkTag = s => `<span class="pbad ${STK_ST[s][2]}">${stkL(STK_ST[s][0], STK_ST[s][1])}</span>`;

function stkRow(x, edit) {
  const q = (k) => edit
    ? `<input class="stkQ" data-stk="${x.id}" data-k="${k}" inputmode="decimal" value="${x[k] ?? ''}" placeholder="–" aria-label="${escapeHtml(x.name)} ${k === 'base_qty' ? stkL('기준', 'Суурь') : stkL('현재', 'Одоо')}">`
    : `<b>${x[k] ?? '–'}</b>`;
  return `<tr><td class="nm">${escapeHtml(x.name)}${x.unit ? ` <span class="m">(${escapeHtml(x.unit)})</span>` : ''}</td><td>${q('base_qty')}</td><td>${q('cur_qty')}</td>` +
    `<td><b>${x.order ?? '–'}</b></td><td>${stkTag(x.status)}${edit ? ` <button class="tdel" data-stkdel="${x.id}" title="${stkL('빼기', 'Хасах')}">×</button>` : ''}</td></tr>`;
}
function stkTable(site, d) {
  const list = d.items.filter(x => x.site === site);
  const need = list.filter(x => x.status === 'now' || x.status === 'order').length;
  return `<div class="card"><h3>📍 ${stkSite(site)} <span class="m">${stkL(`주문할 것 ${need}개`, `Захиалах ${need}`)}</span></h3>` +
    (list.length ? `<table class="stk"><thead><tr><th>${stkL('품목', 'Бараа')}</th><th>${stkL('기준', 'Суурь')}</th><th>${stkL('현재', 'Одоо')}</th><th>${stkL('주문', 'Захиалга')}</th><th>${stkL('상태', 'Төлөв')}</th></tr></thead><tbody>${list.map(x => stkRow(x, d.can_edit)).join('')}</tbody></table>`
      : `<div class="m">${d.can_edit ? stkL('아래에서 품목을 넣어 주세요', 'Доороос бараа нэмнэ үү') : stkL('아직 품목이 없습니다. 구엔이 넣으면 보입니다', 'Бараа алга. Нгуен оруулахад харагдана')}</div>`) + `</div>`;
}
function stkAdd(d) {
  if (!d.can_edit) return '';
  const v = k => escapeHtml(stkNew[k] || '');
  return `<div class="card"><h3>➕ ${stkL('품목 추가', 'Бараа нэмэх')}</h3><div class="stkAdd">
    <select data-stkn="site">${d.sites.map(s => `<option value="${s}"${stkNew.site === s ? ' selected' : ''}>${stkSite(s)}</option>`).join('')}</select>
    <input data-stkn="name" maxlength="80" value="${v('name')}" placeholder="${stkL('품목 (예: 휴지)', 'Бараа (ж: цаас)')}">
    <input data-stkn="unit" maxlength="12" value="${v('unit')}" placeholder="${stkL('단위', 'Нэгж')}">
    <input data-stkn="base_qty" inputmode="decimal" value="${v('base_qty')}" placeholder="${stkL('기준 수량', 'Суурь тоо')}">
    <input data-stkn="cur_qty" inputmode="decimal" value="${v('cur_qty')}" placeholder="${stkL('현재 수량', 'Одоогийн тоо')}">
    <button class="save" id="stkAddBtn">${stkL('추가', 'Нэмэх')}</button></div></div>`;
}
function stkLacks(d) {
  if (!d.lacks.length) return '';
  return `<div class="card"><h3>🔔 ${stkL('직원이 알린 부족한 물건', 'Ажилтны мэдэгдсэн дутуу бараа')}</h3>` + d.lacks.map(x =>
    `<div class="ov ${x.done_at ? 'done' : ''}">${d.can_edit ? `<button class="mk" data-stklk="${x.id}" data-on="${x.done_at ? 0 : 1}">${x.done_at ? '✓' : '○'}</button>` : `<span class="mk">${x.done_at ? '✓' : '○'}</span>`}` +
    `<span class="tx"><span class="tag">${stkSite(x.site)}</span>${escapeHtml(x.text)} <span class="m" data-notr>${escapeHtml(x.name || '')} · ${escapeHtml(String(x.created_at).slice(5, 16).replace('-', '/'))}</span></span></div>`).join('') + `</div>`;
}
function stkSent(d) {
  const rows = d.sent.map(x => `<div class="ov"><span class="tx"><span class="tag">${stkSite(x.site)}</span><b data-notr>${escapeHtml(x.name)}</b> <span class="m">${escapeHtml(x.date.slice(5).replace('-', '/'))}</span>` +
    `<div class="m" data-notr>${escapeHtml(LANG === 'mn' && x.title_mn ? x.title_mn : x.title)}</div>${x.memo ? `<div>${escapeHtml(x.memo)}</div>` : ''}<div class="thumbs">${photoThumbs(x.photos)}</div></span></div>`).join('');
  return `<div class="card"><h3>📷 ${stkL('직원이 보낸 개수·사진 (최근 7일)', 'Ажилтны илгээсэн тоо, зураг (7 хоног)')}</h3>${rows || `<div class="m">${stkL('아직 없습니다', 'Одоогоор алга')}</div>`}</div>`;
}
function stkHtml(d) {
  return `<div class="hint" data-notr>${stkL('주문 = 기준 − 현재 (자동). 현재가 기준의 30% 이하면 「바로 주문」', 'Захиалга = Суурь − Одоо (автомат). 30%-иас бага бол «Яаралтай захиалах»')}${d.can_edit ? '' : ' · ' + stkL('수량은 구엔이 적습니다', 'Тоог Нгуен бичнэ')}</div>` +
    `<div id="stkMsg" class="hint" style="color:#F87171">${stkMsg ? escapeHtml(stkMsg) : ''}</div>` +
    stkLacks(d) + `<div data-notr>${d.sites.map(s => stkTable(s, d)).join('')}${stkAdd(d)}</div>` + stkSent(d);
}
async function stkSend(method, path, body) {
  const r = await api(path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) }).catch(() => null);
  if (r && r.ok) { stkMsg = null; flashSaved(); return true; }
  const e = r ? (await r.json().catch(() => ({}))).error : '';
  stkMsg = e === 'duplicate' ? stkL('같은 품목이 이미 있습니다', 'Ижил бараа байна') : e === 'bad_number' ? stkL('숫자를 확인해 주세요', 'Тоогоо шалгана уу')
    : e === 'name_required' ? stkL('품목 이름을 적어 주세요', 'Барааны нэр бичнэ үү') : stkL('저장하지 못했습니다', 'Хадгалж чадсангүй');
  return false;
}
async function renderStock() {
  const el = document.querySelector('#content');
  const r = await api('/stock').catch(() => null);
  if (state.period !== 'stock') return;   // 불러오는 사이 다른 탭으로 갔으면 덮지 않는다
  if (!r || !r.ok) { el.innerHTML = `<div class="empty">${stkL('재고를 불러오지 못했습니다', 'Нөөцийг ачаалж чадсангүй')}</div>`; return; }
  const d = await r.json();
  el.innerHTML = stkHtml(d);
  el.querySelectorAll('.stkQ').forEach(i => i.onchange = async () => { await stkSend('PATCH', `/stock/items/${i.dataset.stk}`, { [i.dataset.k]: i.value }); stkRedraw(); });
  el.querySelectorAll('[data-stkn]').forEach(i => i.oninput = i.onchange = () => { stkNew[i.dataset.stkn] = i.value; });
  const add = el.querySelector('#stkAddBtn');
  if (add) add.onclick = async () => {
    const body = {};
    el.querySelectorAll('[data-stkn]').forEach(i => { body[i.dataset.stkn] = i.value; });
    if (await stkSend('POST', '/stock/items', body)) stkNew = { site: body.site };
    renderStock();
  };
  el.querySelectorAll('[data-stklk]').forEach(b => b.onclick = async () => { await stkSend('POST', `/stock/lack/${b.dataset.stklk}/done`, { on: b.dataset.on === '1' }); renderStock(); });
  // × 는 두 번 눌러야 빠진다
  el.querySelectorAll('[data-stkdel]').forEach(b => b.onclick = async () => {
    if (b.dataset.arm !== '1') { b.dataset.arm = '1'; b.textContent = stkL('뺄까요?', 'Хасах уу?'); setTimeout(() => { if (b.isConnected) { b.dataset.arm = ''; b.textContent = '×'; } }, 3000); return; }
    await stkSend('DELETE', `/stock/items/${b.dataset.stkdel}`); renderStock();
  });
}
// 숫자를 저장한 뒤 다시 그리되, 그새 누른 다음 칸의 커서를 돌려 놓는다
async function stkRedraw() {
  const a = document.activeElement, id = a && a.dataset && a.dataset.stk, k = id && a.dataset.k, typed = id && a.value !== a.defaultValue ? a.value : null;
  await renderStock();
  if (!id) return;
  const n = document.querySelector(`.stkQ[data-stk="${id}"][data-k="${k}"]`);
  if (n) { if (typed != null) n.value = typed; n.focus(); }
}
