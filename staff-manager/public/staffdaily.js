// ---- 직원 일일보고 (2026-12-16 대표: "직원들한테도 글로 보고하게") ----
// 직원: 「오늘」 화면 맨 위 카드 — 3칸 적고 「대표에게 보내기」, 보낸 것은 아래 쌓이고 글마다 대표 답글이 보인다.
// 대표: 「한눈에」·「일일보고」 탭 / 매니저: 「일일보고」 탭 — 직원별로 그날 보고 + 글마다 💬 답글(reply.js).
// 서버 GET·POST /staff-daily (staffdaily.js). 함수 이름은 sdr 로 시작
const SDR_F = [
  ['done', '오늘 한 일', 'Өнөөдөр хийсэн ажил'],
  ['issue', '문제 · 필요한 것', 'Асуудал · хэрэгтэй зүйл'],
  ['tomorrow', '내일 할 일', 'Маргааш хийх ажил'],
];
const sdrL = (ko, mn) => (typeof LANG !== 'undefined' && LANG === 'mn') ? mn : ko;
const sdrKey = (date, k) => `sdrDraft|${date}|${k}`;

function sdrEntryHtml(e) {
  return `<div style="padding:7px 0;border-top:1px solid #e5e7eb"><div class="m"><b>${escapeHtml(e.at)}</b></div>` +
    SDR_F.filter(([k]) => e.data[k]).map(([k, ko, mn]) => `<div style="margin-top:3px"><div class="lbl">${sdrL(ko, mn)}</div>` +
      `<div class="hm-txt" style="white-space:pre-wrap;word-break:break-word">${escapeHtml(e.data[k])}</div></div>`).join('') +
    (typeof rplBlock === 'function' ? rplBlock('staff', e.id, e.replies) : '') + `</div>`;
}

// 직원 본인 카드 (「오늘」 화면). date = 보고 있는 날짜
async function sdrMineHtml(date) {
  const r = await api(`/staff-daily?date=${date}`).catch(() => null);
  const d = r && r.ok ? await r.json().catch(() => null) : null;
  if (!d || d.mode !== 'mine') return '';
  const n = d.entries.length;
  const form = d.writable
    ? SDR_F.map(([k, ko, mn]) => `<label style="display:block;margin-top:6px;font-size:13px;font-weight:600">${sdrL(ko, mn)}<textarea data-sdrf="${k}" rows="2" style="width:100%;box-sizing:border-box;font-weight:400">${escapeHtml(localStorage.getItem(sdrKey(date, k)) || '')}</textarea></label>`).join('') +
      `<button type="button" class="save" data-sdrsave="${date}" style="margin-top:6px">📨 ${sdrL('대표에게 보내기', 'Захиралд илгээх')}</button> <span class="m sdrMsg"></span>`
    : `<div class="hint">🔒 ${sdrL('지난 날짜는 볼 수만 있습니다', 'Өнгөрсөн өдрийг зөвхөн харна')}</div>`;
  return `<div class="card sdrCard" style="border:2px solid #fcd34d"><h3>📝 ${sdrL('오늘 일일보고', 'Өдрийн тайлан')} ` +
    `<span class="badge ${n ? 'on' : ''}">${n ? sdrL('보냄 ✓', 'Илгээсэн ✓') : sdrL('아직', 'Хараахан')}</span></h3>` +
    (d.writable ? `<div class="hint">${sdrL('매일 21:00 전에 글로 적어 보내 주세요. 적은 칸만 저장되고, 여러 번 보낼 수 있습니다. 대표 답글은 아래와 🔔 에 보입니다.', 'Өдөр бүр 21:00-аас өмнө бичээд илгээнэ үү. Хэд хэдэн удаа илгээж болно. Захирлын хариу доор болон 🔔 дээр харагдана.')}</div>` : '') +
    form + (n ? `<div style="margin-top:8px"><div class="m">📋 ${sdrL('보낸 보고', 'Илгээсэн тайлан')} (${n})</div>${d.entries.map(sdrEntryHtml).join('')}</div>` : '') + `</div>`;
}

function sdrBind(el) {
  el.querySelectorAll('[data-sdrf]').forEach(ta => ta.oninput = () => {
    const card = ta.closest('.sdrCard'); const date = card && card.querySelector('[data-sdrsave]')?.dataset.sdrsave;
    if (!date) return;
    const k = sdrKey(date, ta.dataset.sdrf);
    if (ta.value.trim()) localStorage.setItem(k, ta.value); else localStorage.removeItem(k);
  });
  const save = el.querySelector('[data-sdrsave]');
  if (save) save.onclick = async () => {
    const card = save.closest('.sdrCard'), date = save.dataset.sdrsave, msg = card.querySelector('.sdrMsg');
    const body = { date };
    card.querySelectorAll('[data-sdrf]').forEach(ta => { body[ta.dataset.sdrf] = ta.value; });
    save.disabled = true; msg.textContent = '…';
    const r = await api('/staff-daily', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
    save.disabled = false;
    if (r && r.ok) {
      SDR_F.forEach(([k]) => localStorage.removeItem(sdrKey(date, k)));
      await render(); if (typeof flashSaved === 'function') flashSaved();
      return;
    }
    const err = r && r.status === 400 ? (await r.json().catch(() => ({}))).error : null;
    msg.style.color = '#dc2626';
    msg.textContent = !r ? sdrL('인터넷 연결을 확인하세요', 'Интернэтээ шалгана уу') : err === 'empty' ? sdrL('내용을 적어 주세요', 'Бичнэ үү') : sdrL('저장 실패 — 다시 눌러 주세요', 'Хадгалж чадсангүй — дахин дарна уу');
  };
}

// 대표·매니저 보기 카드 — 직원별 그날 보고
async function sdrViewHtml(date) {
  const r = await api(`/staff-daily?date=${date}`).catch(() => null);
  const d = r && r.ok ? await r.json().catch(() => null) : null;
  if (!d || d.mode !== 'view' || !(d.people || []).length) return '';
  const done = d.people.filter(p => p.entries.length), not = d.people.filter(p => !p.entries.length);
  const [, m, dd] = date.split('-').map(Number);
  const siteName = s => (typeof SITE_KEY !== 'undefined' && SITE_KEY[s]) ? t(SITE_KEY[s]) : s;
  return `<div class="card" style="border:2px solid #fcd34d"><h3>📝 ${sdrL('직원 일일보고', 'Ажилчдын өдрийн тайлан')} ${m}/${dd} <span class="cnt">${done.length}/${d.people.length}</span></h3>` +
    done.map(p => `<div style="margin-top:8px;padding:8px 10px;background:#fffbeb;border-radius:8px"><b>👤 ${escapeHtml(p.name)}</b> <span class="m">${escapeHtml(p.job || siteName(p.site) || '')}</span>` +
      p.entries.map(sdrEntryHtml).join('') + `</div>`).join('') +
    (not.length ? `<div class="m" style="margin-top:8px">⏳ ${sdrL('아직 안 보냄', 'Илгээгээгүй')}: ${not.map(p => escapeHtml(p.name)).join(', ')}</div>` : '') + `</div>`;
}
