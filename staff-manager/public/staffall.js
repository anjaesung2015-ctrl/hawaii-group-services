// ---- 종합 → 직원 한 사람이 한 모든 것 (2026-12-24 대표: "종합에 들어가서 누르면 했던 모든 것을 볼 수 있게") ----
// 서버 GET /staff-all (staffall.js). 보기만. state.scWho = 고른 직원, state.scShow = done(한 일) | undone(안 한 일). 함수 이름은 sal 로 시작
const salL = (ko, mn) => (typeof LANG !== 'undefined' && LANG === 'mn') ? mn : ko;
const SAL_SAVE = {
  weekly: ['주간 KPI 저장', '7 хоногийн KPI хадгалсан'], month: ['월간 KPI 저장', 'Сарын KPI хадгалсан'], year: ['연간 KPI 저장', 'Жилийн KPI хадгалсан'],
  score: ['KPI 점수 저장', 'KPI оноо хадгалсан'], trainer: ['트레이너·레슨 KPI 저장', 'Дасгалжуулагчийн KPI хадгалсан'], numbers: ['오늘 숫자 저장', 'Өнөөдрийн тоо хадгалсан'],
  assign: ['직원에게 지시함', 'Ажилтанд даалгавар өгсөн'], vat: ['부가세 저장', 'НӨАТ хадгалсан'], staffatt: ['직원 근태 저장', 'Ажилчдын ирц хадгалсан'],
};
const SAL_TXT = 'white-space:pre-wrap;word-break:break-word';

function salEvent(e) {
  let head = '';
  if (e.kind === 'prog') head = (e.step === 'start' ? `▶ ${salL('지시 시작', 'Даалгавар эхэлсэн')}` : e.step === 'done' ? `✅ ${salL('지시 마무리', 'Даалгавар дууссан')}` : `📝 ${salL('지시 진행', 'Даалгаврын явц')}`) +
    (e.pct != null && e.step !== 'done' ? ` ${Number(e.pct)}%` : '');
  else if (e.kind === 'save') head = `💾 ${salL(...(SAL_SAVE[e.what] || [e.what, e.what]))}${e.n > 1 ? ` (${e.n}${salL('번', ' удаа')})` : ''}`;
  else if (e.kind === 'idea') head = `💡 ${salL('아이디어', 'Санаа')}`;
  else if (e.kind === 'reply') head = `💬 ${salL('답글', 'Хариу')}`;
  else if (e.kind === 'contact') head = `📞 ${salL('회사 연락', 'Компанитай холбогдсон')}${e.won ? ' 🎉 ' + salL('성사', 'Гэрээ болсон') : ''}`;
  return `<div style="padding:4px 0;font-size:14px"><span class="m">${escapeHtml(e.at || '')}</span> <b>${escapeHtml(head)}</b>` +
    (e.title ? `<div style="${SAL_TXT}">${escapeHtml(e.title)}</div>` : '') + (e.text ? `<div class="m" style="${SAL_TXT}">${escapeHtml(e.text)}</div>` : '') + `</div>`;
}

function salItem(i) {
  return `<div class="ov"><span class="mk" style="${i.done ? '' : 'color:#8A857B'}">${i.done ? '✓' : '○'}</span><div style="flex:1;min-width:0;${SAL_TXT}">` +
    (i.from_boss ? `<span class="tag">${t('boss1')}</span>` : '') + `<span>${escapeHtml((i.tpl_key ? tplText(i) : i.title) || t('noTitle'))}</span>` +
    (i.memo ? `<div class="m">${escapeHtml(i.memo)}</div>` : '') +
    ((i.photos || []).length ? `<div class="thumbs" style="margin-top:4px">${photoThumbs(i.photos)}</div>` : '') + `</div></div>`;
}

// 하루 카드. 보여 줄 것이 없는 날은 '' (안 나옴)
function salDay(d, show) {
  const [y, m, dd] = d.date.split('-').map(Number);
  const items = d.items.filter(i => show === 'done' ? i.done : !i.done);
  const todo = items.filter(i => !i.tpl_key), tpl = items.filter(i => i.tpl_key);
  const more = show === 'done' ? (d.work ? `<div class="m">🕘 ${salL('출근', 'Ирсэн')} ${escapeHtml(d.work.in || '—')} ~ ${salL('퇴근', 'Явсан')} ${escapeHtml(d.work.out || '—')}</div>` : '') +
    d.reports.map(r => r.kind === 'staff' ? sdrEntryHtml(r) : drcEntry(r)).join('') + d.events.map(salEvent).join('') : '';
  if (!items.length && !more) return '';
  const part = (name, l) => l.length ? `<div class="lbl" style="margin-top:8px">${name} <span class="cnt">${l.length}</span></div>${l.map(salItem).join('')}` : '';
  return `<div class="card"><h3>${t('dayFmt', { m, d: dd, w: t('dow' + new Date(Date.UTC(y, m - 1, dd)).getUTCDay()) })}` +
    `<span class="cnt">${t('doneCount', { done: d.items.filter(i => i.done).length, total: d.items.length })}</span></h3>` +
    more + part(`📌 ${salL('할 일 · 지시', 'Ажил · даалгавар')}`, todo) + part(`📋 ${salL('체크리스트', 'Шалгах хуудас')}`, tpl) + `</div>`;
}

function salHtml(d, show) {
  const all = d.days.flatMap(x => x.items), done = all.filter(i => i.done).length;
  const sum = (f) => d.days.reduce((a, x) => a + f(x), 0);
  const photos = sum(x => x.items.reduce((a, i) => a + (i.photos || []).length, 0));
  const chip = (k, txt) => `<button type="button" data-salshow="${k}" style="flex:1;padding:10px;border-radius:10px;font-weight:700;cursor:pointer;border:1px solid #6B5523;${show === k ? 'background:#D6AA45;color:#0C0C0C' : 'background:#171717;color:#F0CD75'}">${txt}</button>`;
  const m = Number(d.month.split('-')[1]);
  return `<button type="button" data-salback style="width:100%;padding:10px;border-radius:10px;border:1px solid #6B5523;background:#171717;color:#F0CD75;cursor:pointer">← ${state.scHome ? salL('한눈에로 돌아가기', 'Буцах') : salL('종합으로 돌아가기', 'Нэгтгэл рүү буцах')}</button>` +
    `<div class="calbar"><button data-mv="-1">‹</button><span>${escapeHtml(d.staff.name)} · ${salL(`${m}월`, `${m}-р сар`)}</span><button data-mv="1">›</button></div>` +
    `<div class="hint">📝 ${salL('일일보고', 'Тайлан')} ${sum(x => x.reports.length)} · 📷 ${salL('사진', 'Зураг')} ${photos} · 🗂 ${salL('그 밖의 기록', 'Бусад бүртгэл')} ${sum(x => x.events.length)}</div>` +
    `<div style="display:flex;gap:8px;margin:8px 0">${chip('done', `✓ ${salL('한 일', 'Хийсэн')} ${done}`)}${chip('undone', `○ ${salL('안 한 일', 'Хийгээгүй')} ${all.length - done}`)}</div>` +
    (d.days.map(x => salDay(x, show)).join('') || `<div class="empty">${t('scNone')}</div>`);
}

async function renderStaffAll() {
  const el = $('#content'), sid = state.scWho, month = state.calMonth || kst().slice(0, 7);
  const r = await api(`/staff-all?staff_id=${sid}&month=${month}`).catch(() => null);
  if (r && r.status === 401) { location.reload(); return; }
  if (state.period !== 'score' || state.scWho !== sid) return;   // 받는 사이 다른 화면으로 갔으면 그리지 않는다
  if (!r || !r.ok) {
    el.innerHTML = `<button type="button" data-salback>←</button><div class="empty">${salL('불러오지 못했습니다. 다시 눌러 주세요', 'Ачаалж чадсангүй. Дахин дарна уу')}</div>`;
  } else {
    el.innerHTML = salHtml(await r.json(), state.scShow === 'undone' ? 'undone' : 'done');
  }
  el.querySelectorAll('[data-salback]').forEach(b => b.onclick = async () => { state.scWho = null; if (state.scHome) { state.scHome = false; state.period = 'home'; } await render(); window.scrollTo(0, state.scTop || 0); });
  el.querySelectorAll('[data-salshow]').forEach(b => b.onclick = () => { state.scShow = b.dataset.salshow; render(); });
  el.querySelectorAll('[data-mv]').forEach(b => b.onclick = () => { state.calMonth = shiftMonth(month, Number(b.dataset.mv)); render(); });
}

// ---- 「한눈에」 안의 종합 (2026-12-25 대표: "종합을 한눈에에 옮겨줘") — 직원 한 줄씩, 누르면 그 사람이 한 모든 것 ----
async function salHomeHtml(month) {
  const r = await api(`/scorecard?month=${month}`).catch(() => null);
  const d = r && r.ok ? await r.json().catch(() => null) : null;
  if (!d) return '';
  const m = Number(month.split('-')[1]), now = month === kst().slice(0, 7);
  const row = x => { const c = x.taskRate == null ? '#8A857B' : x.taskRate >= 80 ? '#6FF6D0' : x.taskRate >= 50 ? '#F0CD75' : '#F87171';
    return `<button type="button" data-salhome="${x.staff_id}" style="display:flex;align-items:center;gap:8px;width:100%;min-height:46px;padding:6px 2px;border:0;border-top:1px solid #2E2E2E;background:none;color:inherit;font:inherit;text-align:left;cursor:pointer">` +
      `<b style="flex:1;min-width:0">${escapeHtml(x.name)}</b><span class="m">${x.tasksDone}/${x.tasks}</span><b style="width:48px;text-align:right;color:${c}">${x.taskRate == null ? '-' : x.taskRate + '%'}</b><span style="color:#F0CD75">›</span></button>`; };
  return `<div class="card" id="salHome"><h3>📊 ${salL('종합', 'Нэгтгэл')}</h3><div class="calbar"><button data-salm="-1">‹</button><span>${salL(`${m}월`, `${m}-р сар`)}</span><button data-salm="1"${now ? ' disabled style="opacity:.3"' : ''}>›</button></div>` +
    `<div class="hint">${salL('이름을 누르면 한 일, 사진, 보고를 모두 볼 수 있습니다.', 'Нэрийг дарвал хийсэн ажил, зураг, тайланг бүгдийг харна.')}</div>${d.rows.map(row).join('')}` +
    `<div style="margin-top:10px"><a style="color:#F0CD75" href="${API}/scorecard/export?month=${month}">${t('scExport')}</a></div></div>`;
}
if (typeof document !== 'undefined') document.addEventListener('click', async e => {
  const q = s => e.target.closest && e.target.closest(s);
  const p = q('[data-salhome]'), mv = q('[data-salm]');
  if (p) { state.scTop = window.scrollY; state.scHome = true; state.scWho = Number(p.dataset.salhome); state.scShow = 'done'; state.calMonth = state.homeMonth || kst().slice(0, 7); state.period = 'score'; await render(); window.scrollTo(0, 0); }
  else if (mv && !mv.disabled) { state.homeMonth = shiftMonth(state.homeMonth || kst().slice(0, 7), Number(mv.dataset.salm)); mv.disabled = true;
    const h = await salHomeHtml(state.homeMonth), box = document.getElementById('salHome'); if (h && box) box.outerHTML = h; else mv.disabled = false; }
});
