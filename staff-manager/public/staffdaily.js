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
  return `<div style="padding:7px 0;border-top:1px solid #2E2E2E"><div class="m"><b>${escapeHtml(e.at)}</b></div>` +
    SDR_F.filter(([k]) => e.data[k]).map(([k, ko, mn]) => `<div style="margin-top:3px"><div class="lbl">${sdrL(ko, mn)}</div>` +
      `<div class="hm-txt" style="white-space:pre-wrap;word-break:break-word">${escapeHtml(e.data[k])}</div></div>`).join('') +
    (typeof rphThumbs === 'function' ? rphThumbs(e.data.photos) : '') +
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
      (typeof rphBox === 'function' ? rphBox('staff', date) : '') +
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
    if (typeof rphBusy === 'function' && rphBusy(card)) { msg.textContent = sdrL('사진을 올리는 중입니다. 잠시 뒤 다시 눌러 주세요', 'Зураг илгээж байна. Түр хүлээгээд дахин дарна уу'); return; }
    const body = { date, photos: typeof rphIds === 'function' ? rphIds('staff', date) : [] };
    card.querySelectorAll('[data-sdrf]').forEach(ta => { body[ta.dataset.sdrf] = ta.value; });
    save.disabled = true; msg.textContent = '…';
    const r = await api('/staff-daily', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
    save.disabled = false;
    if (r && r.ok) {
      SDR_F.forEach(([k]) => localStorage.removeItem(sdrKey(date, k)));
      if (typeof rphClear === 'function') rphClear('staff', date);
      await render(); if (typeof flashSaved === 'function') flashSaved();
      return;
    }
    const err = r && r.status === 400 ? (await r.json().catch(() => ({}))).error : null;
    msg.style.color = '#dc2626';
    msg.textContent = !r ? sdrL('인터넷 연결을 확인하세요', 'Интернэтээ шалгана уу') : err === 'empty' ? (body.photos.length ? sdrL('사진과 함께 글도 한 줄 적어 주세요', 'Зурагтай хамт нэг мөр бичнэ үү') : sdrL('내용을 적어 주세요', 'Бичнэ үү')) : sdrL('저장 실패 — 다시 눌러 주세요', 'Хадгалж чадсангүй — дахин дарна уу');
  };
}

// 대표·매니저 보기 카드 — 직원별 그날 보고
//   opt.home (대표 한눈에, 2026-12-18 대표: "직원 일일보고도 똑같이"): 그날 것만, 오늘엔 확인 안 한 지난 보고(14일)도 📌 로 계속,
//   ✓ 확인 누르면 숨김, 그날 확인한 보고는 접어 둔다. 일일보고 탭은 예전처럼 전부.
async function sdrViewHtml(date, opt) {
  opt = opt || {};
  const home = !!(opt.home && state.isBoss);
  const isToday = date === kst(0);
  const r = await api(`/staff-daily?date=${date}` + (home && isToday ? '&pending=1' : '')).catch(() => null);
  const d = r && r.ok ? await r.json().catch(() => null) : null;
  if (!d || d.mode !== 'view' || !(d.people || []).length) return '';
  if (home) return sdrHomeHtml(d, date);
  const done = d.people.filter(p => p.entries.length), not = d.people.filter(p => !p.entries.length);
  const [, m, dd] = date.split('-').map(Number);
  const siteName = s => (typeof SITE_KEY !== 'undefined' && SITE_KEY[s]) ? t(SITE_KEY[s]) : s;
  return `<div class="card" style="border:2px solid #fcd34d"><h3>📝 ${sdrL('직원 일일보고', 'Ажилчдын өдрийн тайлан')} ${m}/${dd} <span class="cnt">${done.length}/${d.people.length}</span></h3>` +
    done.map(p => `<div style="margin-top:8px;padding:8px 10px;background:#2C2711;border-radius:8px"><b>👤 ${escapeHtml(p.name)}</b> <span class="m">${escapeHtml(p.job || siteName(p.site) || '')}</span>` +
      p.entries.map(sdrEntryHtml).join('') + `</div>`).join('') +
    (not.length ? `<div class="m" style="margin-top:8px">⏳ ${sdrL('아직 안 보냄', 'Илгээгээгүй')}: ${not.map(p => escapeHtml(p.name)).join(', ')}</div>` : '') + `</div>`;
}

// ---- 대표 한눈에 직원 일일보고 (opt.home) ----
function sdrHomeHtml(d, date) {
  const md = dt => { const [, m, dd] = String(dt).split('-').map(Number); return `${m}/${dd}`; };
  const siteName = s => (typeof SITE_KEY !== 'undefined' && SITE_KEY[s]) ? t(SITE_KEY[s]) : s;
  const okBtn = l => `<button type="button" class="save" data-sdrok="${l.map(e => e.id).join(',')}" style="margin-top:6px;background:#16a34a">✓ ${sdrL('확인 (다 봤어요)', 'Шалгасан')}</button>`;
  let pendDays = 0;
  const person = p => {
    const old = p.old || [];
    const dates = [...new Set(old.map(e => e.rdate))].sort().reverse();
    pendDays += dates.length;
    const oldHtml = dates.map(dt => { const l = old.filter(e => e.rdate === dt);
      return `<div style="padding:8px;margin-top:6px;border-radius:8px;background:#2C2011;border:1px solid #fdba74"><b style="color:#F6966F">📌 ${md(dt)} ${sdrL('보고 — 아직 확인 안 함', 'тайлан — шалгаагүй')}</b>` +
        l.map(sdrEntryHtml).join('') + okBtn(l) + `</div>`; }).join('');
    const open = p.entries.filter(e => !e.boss_ok), done = p.entries.filter(e => e.boss_ok);
    const curHtml = (open.length ? `<div style="padding-top:4px"><b>📅 ${md(date)}</b>${open.map(sdrEntryHtml).join('')}${okBtn(open)}</div>` : '') +
      (done.length ? `<details style="margin-top:4px"><summary class="m" style="cursor:pointer">✓ ${sdrL(`확인한 보고 ${done.length}건`, `Шалгасан тайлан ${done.length}`)}</summary>${done.map(sdrEntryHtml).join('')}</details>` : '');
    if (!oldHtml && !curHtml) return '';
    return `<div style="margin-top:8px;padding:8px 10px;background:#2C2711;border-radius:8px"><b>👤 ${escapeHtml(p.name)}</b> <span class="m">${escapeHtml(p.job || siteName(p.site) || '')}</span>` +
      oldHtml + curHtml + `</div>`;
  };
  const body = d.people.map(person).join('');
  const sent = d.people.filter(p => p.entries.length), not = d.people.filter(p => !p.entries.length);
  return `<div class="card" style="border:2px solid #fcd34d"><h3>📝 ${sdrL('직원 일일보고', 'Ажилчдын өдрийн тайлан')} ${md(date)} <span class="cnt">${sent.length}/${d.people.length}</span>` +
    (pendDays ? ` <span class="badge" style="background:#2C2111;color:#F6966F">📌 ${sdrL(`확인 안 한 지난 보고 ${pendDays}건`, `Шалгаагүй ${pendDays}`)}</span>` : '') + `</h3>` +
    body + (not.length ? `<div class="m" style="margin-top:8px">⏳ ${sdrL('아직 안 보냄', 'Илгээгээгүй')}: ${not.map(p => escapeHtml(p.name)).join(', ')}</div>` : '') + `</div>`;
}
// ✓ 확인 → 서버에 확인 표시 → 다시 그리면 사라진다
if (typeof document !== 'undefined') document.addEventListener('click', async (e) => {
  const b = e.target.closest && e.target.closest('[data-sdrok]');
  if (!b) return;
  e.preventDefault();
  b.disabled = true;
  const ids = b.dataset.sdrok.split(',').map(Number).filter(Boolean);
  const r = await api('/staff-daily/ok', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids }) }).catch(() => null);
  if (r && r.ok) { if (typeof flashSaved === 'function') flashSaved(); render(); }
  else { b.disabled = false; b.textContent = '⚠ ' + sdrL('저장 실패 — 다시 누르기', 'Хадгалж чадсангүй'); }
});
