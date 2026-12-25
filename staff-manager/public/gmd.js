// ---- 총괄 일일보고 (2026-12-08 대표 요청: "미가도 나한테 일일보고하도록") ----
// 일일보고 탭 맨 위 카드. 총매니저 = 쓰기(쌓이는 목록), 대표 = 보기 + 확인 ✓·코멘트. 서버 gmdaily.js
// 쓰는 중 글은 localStorage(gmdDraft|날짜|칸)에 임시 보관 — 저장하면 지운다. 함수 이름은 gmd 로 시작
const GMD_F = [
  ['done', '오늘 한 일', 'Өнөөдөр хийсэн ажил'],
  ['check', '두 사업장 점검 (센터·피트니스)', 'Хоёр газрын хяналт (Төв·Фитнес)'],
  ['issue', '문제와 해결', 'Асуудал ба шийдэл'],
  ['decide', '대표 결정 필요', 'Захирлын шийдвэр хэрэгтэй'],
  ['tomorrow', '내일 계획', 'Маргаашийн төлөвлөгөө'],
];
const gmdL = (ko, mn) => (typeof LANG !== 'undefined' && LANG === 'mn') ? mn : ko;
const gmdKey = (date, k) => `gmdDraft|${date}|${k}`;

function gmdEntriesHtml(entries) {
  if (!entries.length) return '';
  return `<div class="gmdLog"><div class="m" style="margin:8px 0 4px">📋 ${gmdL('저장된 보고', 'Хадгалсан тайлан')} (${entries.length})</div>` +
    entries.map(e => `<div class="gmdE"><b>${escapeHtml(e.at)}</b>` +
      GMD_F.filter(([k]) => e.data[k]).map(([k, ko, mn]) =>
        `<div class="gmdKv"><span>${gmdL(ko, mn)}</span>${escapeHtml(e.data[k])}</div>`).join('') +
      (typeof rphThumbs === 'function' ? rphThumbs(e.data.photos) : '') +
      (typeof rplBlock === 'function' ? rplBlock('gm', e.id, e.replies) : '') + `</div>`).join('') + `</div>`;   // 글마다 답글 (reply.js, 2026-12-16)
}

async function gmdHtml(date) {
  const r = await api(`/gm-daily?date=${date}`).catch(() => null);
  const d = r && r.ok ? await r.json() : null;
  if (!d || !d.show) return '';
  if (state.isBoss) return '';   // 대표는 「미가 총매니저」 카드(drecent.js)에서 본다 — 2026-12-09 대표 요청
  return d.cards.map(c => {
    const n = c.entries.length;
    const badge = `<span class="badge ${c.boss_ok ? 'on' : ''}">${c.boss_ok ? t('repChecked') : (n || c.by_check) ? t('repSubmitted') : t('repMissing')}</span>`;
    // 그날 체크한 할 일·체크리스트 (체크만 해도 보고 처리, 2026-12-09)
    const chkHtml = (typeof drcCheckedHtml === 'function' ? drcCheckedHtml(c.checked || []) : '') +
      ((c.checked || []).length && c.day_replies && typeof rplBlock === 'function' ? rplBlock('day', c.staff_id, c.day_replies, date) : '');   // 체크한 일에 대표 답글 (2026-12-16)
    let body;
    if (state.isBoss) {
      body = chkHtml + (n ? gmdEntriesHtml(c.entries) : (c.by_check ? '' : `<div class="m">${gmdL('아직 보고가 없습니다', 'Тайлан ирээгүй')}</div>`)) +
        `<div class="gmdBoss"><label><input type="checkbox" data-gmdok="${c.staff_id}" ${c.boss_ok ? 'checked' : ''}> ${t('repChecked')}</label>` +
        `<textarea data-gmdcm="${c.staff_id}" data-prev="${escapeHtml(c.boss_comment || '')}" placeholder="${gmdL('대표 코멘트', 'Захирлын тайлбар')}"></textarea>` +
        `<button class="save" data-gmdbsave="${c.staff_id}">💾 ${gmdL('저장', 'Хадгалах')}</button><span class="m gmdBMsg" style="margin-left:8px"></span></div>`;
    } else {
      const form = d.writable
        ? `<div class="hint">${gmdL('적은 칸만 저장되고, 저장할 때마다 아래 목록에 쌓입니다. 21:00 전에 보내 주세요.', 'Бичсэн хэсэг л хадгалагдаж, доор нэмэгдэнэ. 21:00-аас өмнө илгээнэ үү.')}</div>` +
          GMD_F.map(([k, ko, mn]) => `<label class="gmdF">${gmdL(ko, mn)}<textarea data-gmdf="${k}">${escapeHtml(localStorage.getItem(gmdKey(date, k)) || '')}</textarea></label>`).join('') +
          (typeof rphBox === 'function' ? rphBox('gm', date) : '') +
          `<button class="gmdSave" data-gmdsave="${date}">${gmdL('대표에게 보내기', 'Захиралд илгээх')}</button><div class="gmdMsg"></div>`
        : `<div class="hint">🔒 ${t('pastLocked')}</div>`;
      body = chkHtml + form + gmdEntriesHtml(c.entries) +
        (c.boss_comment ? `<div class="gmdKv" style="margin-top:8px"><span>${gmdL('대표 코멘트', 'Захирлын тайлбар')}</span>${escapeHtml(c.boss_comment)}</div>` : '');
    }
    return `<div class="card rep gmdCard"><h3>📝 ${escapeHtml(c.name)} ${gmdL('총매니저', 'Ерөнхий менежер')}${badge}</h3>${body}</div>`;
  }).join('');
}

function gmdBind(el, date) {
  el.querySelectorAll('[data-gmdf]').forEach(ta => ta.oninput = () => {
    const k = gmdKey(date, ta.dataset.gmdf);
    if (ta.value.trim()) localStorage.setItem(k, ta.value); else localStorage.removeItem(k);
  });
  const save = el.querySelector('[data-gmdsave]');
  if (save) save.onclick = async () => {
    const card = save.closest('.gmdCard');
    const msg = card.querySelector('.gmdMsg');
    if (typeof rphBusy === 'function' && rphBusy(card)) { msg.textContent = gmdL('사진을 올리는 중입니다. 잠시 뒤 다시 눌러 주세요', 'Зураг илгээж байна. Түр хүлээгээд дахин дарна уу'); return; }
    const body = { date, photos: typeof rphIds === 'function' ? rphIds('gm', date) : [] };
    card.querySelectorAll('[data-gmdf]').forEach(ta => { body[ta.dataset.gmdf] = ta.value; });
    save.disabled = true;
    const r = await api('/gm-daily', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
    save.disabled = false;
    if (r && r.ok) {
      GMD_F.forEach(([k]) => localStorage.removeItem(gmdKey(date, k)));
      if (typeof rphClear === 'function') rphClear('gm', date);
      await render(); flashSaved();
      return;
    }
    const err = r && r.status === 400 ? (await r.json().catch(() => ({}))).error : null;
    msg.textContent = err === 'empty' ? (body.photos.length ? gmdL('사진과 함께 글도 한 줄 적어 주세요', 'Зурагтай хамт нэг мөр бичнэ үү') : t('freeEmpty')) : gmdL('저장 실패 — 다시 눌러 주세요', 'Хадгалж чадсангүй — дахин дарна уу');
  };
  const patchBoss = (sid, extra) => api('/gm-daily/boss', { method: 'PATCH', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ date, staff_id: Number(sid), ...extra }) });
  el.querySelectorAll('[data-gmdok]').forEach(c => c.onchange = () => patchBoss(c.dataset.gmdok, { boss_ok: c.checked }).then(render));
  // 대표 확인 「저장」 버튼 — 확인 ✓와 코멘트를 한 번에 (2026-12-09 대표 요청)
  el.querySelectorAll('[data-gmdbsave]').forEach(b => b.onclick = async () => {
    const box = b.closest('.gmdBoss');
    const ok = box.querySelector('[data-gmdok]'), cm = box.querySelector('[data-gmdcm]'), msg = box.querySelector('.gmdBMsg');
    b.disabled = true;
    const r = await patchBoss(b.dataset.gmdbsave, { boss_ok: !!(ok && ok.checked), ...(typeof bossCmBody === 'function' ? bossCmBody(cm) : {}) }).catch(() => null);
    b.disabled = false;
    if (r && r.ok) { flashSaved(); render(); return; }   // 다시 그리면 칸은 비고 코멘트는 글로 보인다
    if (msg) { msg.textContent = '⚠ ' + gmdL('저장 실패 — 다시 눌러 주세요', 'Хадгалж чадсангүй'); msg.style.color = '#dc2626'; }
  });
}
