// ---- 일일보고 글에 답글 (2026-12-16 대표: "그 글을 누르고 피드백을 할 수 있게") ----
// 한눈에 매니저 카드(drecent.js drcEntry)와 일일보고 탭 「저장된 것」(app.js repLogHtml) 글마다 붙는다.
// 서버 POST /daily/reply · DELETE /daily/reply/:id (replies.js). 함수 이름은 rpl 로 시작
const rplL = (ko, mn) => (typeof LANG !== 'undefined' && LANG === 'mn') ? mn : ko;

function rplListHtml(list, fresh) {   // fresh: 방금 새로 들어온 답글 id 들 — 잠깐 강조
  fresh = fresh || new Set();
  return (list || []).map(r => `<div class="rplItem" style="margin-top:5px;padding:6px 9px;border-radius:8px;background:${r.by_boss ? '#fef3c7' : '#eef2ff'}${fresh.has(r.id) ? ';outline:2px solid #f97316' : ''}">` +
    (fresh.has(r.id) ? `<span style="color:#ea580c;font-weight:700;font-size:12px">🆕 ${rplL('새 답글', 'Шинэ хариу')}</span>` : '') +
    `<div class="m" style="font-size:12px">💬 <b>${escapeHtml(r.by_boss ? rplL('대표', 'Захирал') : r.name)}</b> · ${escapeHtml(String(r.at || '').replace('-', '/'))}` +
    (r.mine ? ` <button type="button" data-rpldel="${r.id}" style="border:0;background:none;color:#dc2626;font-size:12px;padding:0 4px;cursor:pointer">${rplL('지우기', 'Устгах')}</button>` : '') + `</div>` +
    `<div class="hm-txt" style="white-space:pre-wrap;word-break:break-word">${escapeHtml(r.text)}</div></div>`).join('');
}

// kind: 'site' | 'gm', id: 보고 글 id
function rplBlock(kind, id, list, date) {   // date: kind 'day'(그날 체크한 일) 일 때
  if (id == null || (typeof state !== 'undefined' && state.viewAs)) return list && list.length ? `<div class="rpl">${rplListHtml(list)}</div>` : '';
  const n = (list || []).length;
  return `<div class="rpl" data-rk="${kind}" data-rid="${id}"${date ? ` data-rdate="${date}"` : ''} data-sig="${(list || []).map(r => r.id).join(',')}" style="margin-top:4px">` +
    `<div class="rplList">${rplListHtml(list)}</div>` +
    `<button type="button" data-rplopen style="margin-top:5px;border:1px solid #c7d2fe;background:#fff;color:#4338ca;border-radius:14px;padding:3px 12px;font-size:13px;cursor:pointer">💬 ${rplL('답글 달기', 'Хариу бичих')}${n ? ` (${n})` : ''}</button>` +
    `<div class="rplForm" style="display:none;margin-top:5px"><textarea data-notr rows="2" style="width:100%;box-sizing:border-box" placeholder="${rplL('답글 / 지시를 적으세요 — 글 쓴 사람에게 알림이 갑니다', 'Хариу бичнэ үү — бичсэн хүнд мэдэгдэл очно')}"></textarea>` +
    `<button type="button" class="save" data-rplsend>📨 ${rplL('보내기', 'Илгээх')}</button> <span class="m rplMsg"></span></div></div>`;
}

document.addEventListener('click', async (ev) => {
  const open = ev.target.closest('[data-rplopen]');
  const send = ev.target.closest('[data-rplsend]');
  const del = ev.target.closest('[data-rpldel]');
  if (!open && !send && !del) return;
  const box = (open || send || del).closest('.rpl');
  if (!box) return;
  ev.preventDefault(); ev.stopPropagation();
  const form = box.querySelector('.rplForm');
  const msg = box.querySelector('.rplMsg');
  const redraw = (list) => rplRedraw(box, list);
  if (open) {
    form.style.display = form.style.display === 'none' ? '' : 'none';
    if (form.style.display === '') form.querySelector('textarea').focus();
    return;
  }
  if (send) {
    const ta = form.querySelector('textarea');
    const text = ta.value.trim();
    if (!text) { msg.textContent = rplL('내용을 적어 주세요', 'Бичнэ үү'); return; }
    send.disabled = true; msg.textContent = '…';
    try {
      const r = await api('/daily/reply', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: box.dataset.rk, ref_id: Number(box.dataset.rid), date: box.dataset.rdate || undefined, text }) });
      if (!r.ok) { msg.textContent = r.status === 403 ? rplL('권한 없음', 'Эрхгүй') : rplL('저장 실패', 'Хадгалж чадсангүй'); return; }
      const j = await r.json();
      ta.value = ''; form.style.display = 'none';
      redraw(j.replies || []);
      msg.textContent = '';
    } catch (e) { msg.textContent = rplL('인터넷 연결을 확인하세요', 'Интернэтээ шалгана уу'); }
    finally { send.disabled = false; }
    return;
  }
  if (del) {
    try {
      const r = await api(`/daily/reply/${del.dataset.rpldel}`, { method: 'DELETE' });
      if (r.ok) redraw((await r.json()).replies || []);
    } catch (e) { /* 다음에 다시 */ }
  }
}, true);

function rplRedraw(box, list, fresh) {
  box.querySelector('.rplList').innerHTML = rplListHtml(list, fresh);
  box.dataset.sig = list.map(r => r.id).join(',');
  const b = box.querySelector('[data-rplopen]');
  if (b) b.textContent = `💬 ${rplL('답글 달기', 'Хариу бичих')}${list.length ? ` (${list.length})` : ''}`;
}

// 답글이 달리면 새로고침 없이 바로 보이게 (2026-12-17 대표: "내가 답글 달면 직원이 바로, 직원이 달면 내가 바로")
//   화면에 떠 있는 글들의 답글을 15초마다 한 번에 물어보고(GET /daily/replies), 바뀐 칸만 다시 그린다 — 쓰고 있는 답글 칸은 그대로
const rplKey = b => `${b.dataset.rk}:${b.dataset.rid}${b.dataset.rdate ? ':' + b.dataset.rdate : ''}`;
let rplBusy = false;
async function rplPoll() {
  if (rplBusy || document.visibilityState !== 'visible') return;
  const boxes = [...document.querySelectorAll('.rpl[data-rk]')];
  if (!boxes.length) return;
  rplBusy = true;
  try {
    const keys = [...new Set(boxes.map(rplKey))];
    const r = await api('/daily/replies?k=' + encodeURIComponent(keys.join(',')));
    if (!r.ok) return;
    const j = await r.json();
    for (const box of boxes) {
      const list = j[rplKey(box)];
      if (!list || !box.isConnected) continue;
      const sig = list.map(x => x.id).join(',');
      if (box.dataset.sig === sig) continue;
      const old = new Set(String(box.dataset.sig || '').split(',').filter(Boolean).map(Number));
      rplRedraw(box, list, new Set(list.filter(x => !old.has(x.id) && !x.mine).map(x => x.id)));
    }
  } catch (e) { /* 오프라인 — 다음에 */ }
  finally { rplBusy = false; }
}
setInterval(rplPoll, 15000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') rplPoll(); });
