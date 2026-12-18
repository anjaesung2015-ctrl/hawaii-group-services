// ---- 오늘 미팅 팝업 (2026-12-18 대표: "오늘 미팅할 내용을 팝업처럼 띄워 줘") ----
// 대표만. 그날 미팅이 있으면 머리줄에 「📋 미팅」 버튼, 그날 처음 열 때 한 번 자동으로 뜬다.
// 체크는 서버(POST /meeting/check)에 저장 → 폰·PC 똑같이. 함수 이름은 mt 로 시작 (전역 충돌 방지)
let mtData = null, mtDate = null;

async function mtStart() {
  if (!state.isBoss || state.viewAs) return;
  try {
    const r = await api('/meeting', { cache: 'no-store' });
    if (!r.ok) return;
    const j = await r.json();
    if (!j.meeting) return;
    mtData = j.meeting; mtDate = j.date;
    mtButton();
    const seen = 'mt_seen_' + mtDate;
    if (!localStorage.getItem(seen)) { localStorage.setItem(seen, '1'); mtOpen(); }
  } catch (e) { /* 네트워크 — 버튼만 안 뜸 */ }
}

function mtButton() {
  if (document.getElementById('mtBtn')) return mtCount();
  const b = document.createElement('button');
  b.id = 'mtBtn'; b.type = 'button';
  b.style.cssText = 'background:#fef3c7;border-color:#f59e0b;font-weight:700';
  b.onclick = mtOpen;
  const ref = document.getElementById('reloadBtn');
  ref.parentNode.insertBefore(b, ref);
  mtCount();
}
function mtCount() {
  const b = document.getElementById('mtBtn'); if (!b || !mtData) return;
  const all = mtData.sections.flatMap(s => s.items), done = all.filter(i => i.done).length;
  b.textContent = `📋 미팅 ${done}/${all.length}`;
}

function mtOpen() {
  if (!mtData) return;
  let bg = document.getElementById('mtPop');
  if (bg) bg.remove();
  bg = document.createElement('div');
  bg.id = 'mtPop';
  const secs = mtData.sections.map((s, si) => `<div class="mtSec"><div class="mtSt">${escapeHtml(s.title)}</div>` +
    s.items.map((it, ii) => `<label class="mtIt${it.done ? ' on' : ''}"><input type="checkbox" data-s="${si}" data-i="${ii}"${it.done ? ' checked' : ''}><span>${escapeHtml(it.t)}</span></label>`).join('') + `</div>`).join('');
  bg.innerHTML = `<div class="mtBox"><div class="mtHead"><b>${escapeHtml(mtData.title || '오늘 미팅')}</b><span class="mtCnt"></span><button type="button" class="mtX">✕</button></div>
    <div class="mtBody">${secs}</div><button type="button" class="mtClose">닫기</button></div>`;
  document.body.appendChild(bg);
  const cnt = () => { const all = mtData.sections.flatMap(s => s.items); bg.querySelector('.mtCnt').textContent = `${all.filter(i => i.done).length}/${all.length}`; mtCount(); };
  cnt();
  const close = () => bg.remove();
  bg.querySelector('.mtX').onclick = close;
  bg.querySelector('.mtClose').onclick = close;
  bg.onclick = e => { if (e.target === bg) close(); };
  bg.querySelectorAll('input[type=checkbox]').forEach(cb => cb.onchange = async () => {
    const s = Number(cb.dataset.s), i = Number(cb.dataset.i);
    mtData.sections[s].items[i].done = cb.checked;
    cb.closest('.mtIt').classList.toggle('on', cb.checked);
    cnt();
    try {
      const r = await api('/meeting/check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ date: mtDate, s, i, done: cb.checked }) });
      if (!r.ok) throw new Error();
    } catch (e) { cb.checked = !cb.checked; mtData.sections[s].items[i].done = cb.checked; cb.closest('.mtIt').classList.toggle('on', cb.checked); cnt(); alertMt(); }
  });
}
function alertMt() { const c = document.querySelector('#mtPop .mtCnt'); if (c) c.textContent = '저장 실패 — 다시 눌러 주세요'; }
