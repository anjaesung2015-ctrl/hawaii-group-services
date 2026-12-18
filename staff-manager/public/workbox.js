// 📥 업무함 화면 (2026-12-19 대표 요청) — 서버 workbox.js 가 기존 데이터로 만든 업무를 우선순위별로 보여 준다
//   왼쪽: 높음/중간/낮음 묶음 목록 · 오른쪽: 고른 업무 상세(설명·추천 조치·출처·담당·작업 시작/완료)
//   휴대폰(좁은 화면)에서는 목록 → 누르면 상세, 「← 목록」으로 돌아감. 함수·상태 이름은 wb* (전역 함수 겹침 방지)
const wbState = { site: 'all', sel: null, data: null, busy: false, showDone: false };
const WB_SRC = { att: 'wbSrcAtt', pos: 'wbSrcPos', book: 'wbSrcBook', member: 'wbSrcMember', exp: 'wbSrcExp', stock: 'wbSrcStock', report: 'wbSrcReport' };
const WB_PRIO = ['high', 'mid', 'low'];

function wbTx(w, k) { return (LANG === 'mn' && w[k + '_mn']) ? w[k + '_mn'] : (w[k] || ''); }
function wbSiteTag(site) {
  if (!site) return '';
  const cls = site === '센터' ? 'c' : site === '피트니스' ? 'f' : '';
  return `<span class="wbsite ${cls}">${escapeHtml(LANG === 'mn' ? (site === '센터' ? 'Төв' : site === '피트니스' ? 'Фитнес' : site) : site)}</span>`;
}
function wbSrcTag(src) { return `<span class="wbsrc">${escapeHtml(t(WB_SRC[src] || 'wbSrcReport'))}</span>`; }
function wbTime(s) {
  if (!s) return '';
  const d = String(s).slice(0, 10), hm = String(s).slice(11, 16);
  return d === kst() ? hm : d.slice(5).replace('-', '/') + (hm ? ' ' + hm : '');
}
function wbStatusTag(w) {
  if (w.status === 'doing') return `<span class="wbst doing">${escapeHtml(t('wbDoing'))}</span>`;
  if (w.status === 'done') return `<span class="wbst done">${escapeHtml(t(w.auto_closed ? 'wbAuto' : 'wbDone'))}</span>`;
  return '';
}

function wbItemHtml(w) {
  return `<button class="wbitem p-${w.prio}${wbState.sel === w.id ? ' on' : ''}${w.status === 'done' ? ' dn' : ''}" data-wbid="${w.id}">
    <div class="wbrow1">${wbSiteTag(w.site)}<b class="wbtitle" data-notr>${escapeHtml(wbTx(w, 'title'))}</b>${wbStatusTag(w)}</div>
    <div class="wbsum" data-notr>${escapeHtml(wbTx(w, 'summary'))}</div>
    <div class="wbrow3">${wbSrcTag(w.source)}${w.assignee ? `<span class="wbwho">👤 ${escapeHtml(w.assignee)}</span>` : ''}<span class="wbtime">${escapeHtml(wbTime(w.created_at))}</span></div>
  </button>`;
}

function wbListHtml(items) {
  const open = items.filter(w => w.status !== 'done');
  const done = items.filter(w => w.status === 'done');
  let h = '';
  for (const p of WB_PRIO) {
    const list = open.filter(w => w.prio === p);
    h += `<div class="wbgrp"><div class="wbgh p-${p}"><span class="dot"></span>${escapeHtml(t('wbPrio_' + p))}<span class="n">${list.length}</span></div>`;
    h += list.length ? list.map(wbItemHtml).join('') : `<div class="wbempty">${escapeHtml(t('wbNone'))}</div>`;
    h += `</div>`;
  }
  if (done.length) {
    h += `<div class="wbgrp"><button class="wbgh done" data-wbdone>${wbState.showDone ? '▾' : '▸'} ${escapeHtml(t('wbDoneList'))}<span class="n">${done.length}</span></button>`;
    if (wbState.showDone) h += done.map(wbItemHtml).join('');
    h += `</div>`;
  }
  return h;
}

function wbSourceCard(w) {
  const r = w.ref || {};
  const lines = [];
  if (w.rule === 'photo') lines.push(t('wbRefPhoto', { d: r.date || '', n: (r.items || []).length }));
  if (w.rule === 'pos') lines.push(t('wbRefPos', { d: r.date || '' }));
  if (w.rule === 'court') lines.push(t('wbRefCourt', { ids: (r.ids || []).map(x => '#' + x).join(', '), d: r.date || '' }));
  if (w.rule === 'member') lines.push(t(r.app === 'center' ? 'wbRefMemberC' : 'wbRefMemberF'));
  if (w.rule === 'expense') lines.push(t('wbRefExp', { m: r.month || '', last: r.last ? String(r.last).slice(0, 10) : '—' }));
  if (w.rule === 'stock') lines.push(t('wbRefStock'));
  return `<div class="wbsrccard"><div class="lbl">${escapeHtml(t('wbSource'))}</div>${wbSrcTag(w.source)} <span>${escapeHtml(lines.join(' · '))}</span>
    <div class="wbtl">${escapeHtml(t('wbMade'))} ${escapeHtml(wbTime(w.created_at))}${w.started_at ? ` · ▶ ${escapeHtml(wbTime(w.started_at))}${w.started_name ? ' ' + escapeHtml(w.started_name) : ''}` : ''}${w.done_at ? ` · ✓ ${escapeHtml(wbTime(w.done_at))} ${escapeHtml(w.auto_closed ? t('wbAuto') : (w.done_name || ''))}` : ''}</div></div>`;
}

function wbDetailHtml(w, d) {
  if (!w) return `<div class="wbdetail empty">${escapeHtml(t('wbPick'))}</div>`;
  const assign = w.can_assign && d.people.length
    ? `<label class="wbassign">👤 ${escapeHtml(t('wbAssignee'))} <select data-wbassign="${w.id}"><option value="">${escapeHtml(t('wbNobody'))}</option>${d.people.map(p => `<option value="${p.id}"${p.id === w.assignee_id ? ' selected' : ''}>${escapeHtml(p.name)}</option>`).join('')}</select></label>`
    : (w.assignee ? `<div class="wbassign">👤 ${escapeHtml(t('wbAssignee'))}: <b>${escapeHtml(w.assignee)}</b></div>` : '');
  const btns = w.status === 'done'
    ? `<button class="wbbtn ghost" data-wbact="reopen" data-id="${w.id}">↺ ${escapeHtml(t('wbReopen'))}</button>`
    : `${w.status === 'open' ? `<button class="wbbtn ghost" data-wbact="start" data-id="${w.id}">▶ ${escapeHtml(t('wbStart'))}</button>` : ''}<button class="wbbtn" data-wbact="done" data-id="${w.id}">✓ ${escapeHtml(t('wbFinish'))}</button>`;
  return `<div class="wbdetail p-${w.prio}">
    <button class="wbback" data-wbback>← ${escapeHtml(t('wbBack'))}</button>
    <div class="wbrow1">${wbSiteTag(w.site)}<span class="wbpr p-${w.prio}">${escapeHtml(t('wbPrio_' + w.prio))}</span>${wbStatusTag(w)}</div>
    <h2 data-notr>${escapeHtml(wbTx(w, 'title'))}</h2>
    <div class="wbsum" data-notr>${escapeHtml(wbTx(w, 'summary'))}</div>
    <div class="lbl">${escapeHtml(t('wbDesc'))}</div>
    <p class="wbdesc" data-notr>${escapeHtml(wbTx(w, 'detail'))}</p>
    <div class="wbaction"><div class="lbl">💡 ${escapeHtml(t('wbAction'))}</div><div data-notr>${escapeHtml(wbTx(w, 'action'))}</div></div>
    ${wbSourceCard(w)}
    ${assign}
    <div class="wbbtns">${btns}</div>
    <div class="wbmsg" id="wbMsg"></div>
  </div>`;
}

function wbDraw() {
  const d = wbState.data, el = $('#content');
  if (!d || !el) return;
  const items = d.items.filter(w => wbState.site === 'all' || w.site === wbState.site);
  const open = items.filter(w => w.status !== 'done');
  const c = {
    todo: open.length, urgent: open.filter(w => w.prio === 'high').length,
    doing: items.filter(w => w.status === 'doing').length,
    done: items.filter(w => w.status === 'done' && String(w.done_at || '').slice(0, 10) === d.today).length,
  };
  if (wbState.sel && !items.some(w => w.id === wbState.sel)) wbState.sel = null;
  if (!wbState.sel && window.innerWidth >= 820 && open.length) wbState.sel = open[0].id;   // 넓은 화면은 첫 업무를 바로 펼침
  const sel = items.find(w => w.id === wbState.sel) || null;
  const sites = [['all', t('wbAll')], ...d.sites.map(s => [s, LANG === 'mn' ? (s === '센터' ? 'Төв' : 'Фитнес') : s])];
  el.innerHTML = `<div class="wb${sel ? ' has-sel' : ''}">
    <div class="wbhead"><h2>📥 ${escapeHtml(t('work'))}</h2>
      <div class="wbsites">${sites.map(([k, n]) => `<button data-wbsite="${k}" class="${wbState.site === k ? 'on' : ''}">${escapeHtml(n)}</button>`).join('')}</div></div>
    <div class="wbstats">
      <div><b>${c.todo}</b><span>${escapeHtml(t('wbCntTodo'))}</span></div>
      <div class="urg"><b>${c.urgent}</b><span>${escapeHtml(t('wbCntUrgent'))}</span></div>
      <div><b>${c.doing}</b><span>${escapeHtml(t('wbCntDoing'))}</span></div>
      <div class="ok"><b>${c.done}</b><span>${escapeHtml(t('wbCntDone'))}</span></div>
    </div>
    ${d.mode === 'staff' ? `<div class="hint">${escapeHtml(t('wbStaffHint'))}</div>` : ''}
    <div class="wbbody"><div class="wblist">${wbListHtml(items)}</div>${wbDetailHtml(sel, d)}</div>
  </div>`;
  wbBind();
}

function wbBind() {
  const el = $('#content');
  el.querySelectorAll('[data-wbsite]').forEach(b => b.onclick = () => { wbState.site = b.dataset.wbsite; wbState.sel = null; wbDraw(); });
  el.querySelectorAll('[data-wbid]').forEach(b => b.onclick = () => {
    wbState.sel = Number(b.dataset.wbid); wbDraw();
    if (window.innerWidth < 820) window.scrollTo(0, 0);
  });
  const back = el.querySelector('[data-wbback]');
  if (back) back.onclick = () => { wbState.sel = null; wbDraw(); };
  const dn = el.querySelector('[data-wbdone]');
  if (dn) dn.onclick = () => { wbState.showDone = !wbState.showDone; wbDraw(); };
  el.querySelectorAll('[data-wbact]').forEach(b => b.onclick = () => wbDo(b.dataset.id, b.dataset.wbact));
  el.querySelectorAll('[data-wbassign]').forEach(s => s.onchange = () => wbDo(s.dataset.wbassign, 'assign', { staff_id: s.value || null }));
}

async function wbDo(id, act, body) {
  if (wbState.busy) return;
  wbState.busy = true;
  const msg = $('#wbMsg');
  try {
    const r = await api(`/workbox/${id}/${act}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
    if (!r.ok) {
      const e = await r.json().catch(() => ({}));
      if (msg) msg.textContent = t(e.error === 'view_only' ? 'wbViewOnly' : r.status === 403 ? 'wbNoRight' : 'wbFail');
      return;
    }
    const j = await r.json();
    const i = wbState.data.items.findIndex(w => w.id === j.item.id);
    if (i >= 0) wbState.data.items[i] = j.item;
    if (act === 'done' && window.innerWidth < 820) wbState.sel = null;
    wbDraw();
    wbBadge(wbState.data.items);
  } catch (e) {
    if (msg) msg.textContent = t('wbNet');
  } finally { wbState.busy = false; }
}

async function renderWork() {
  const el = $('#content');
  if (!wbState.data) el.innerHTML = `<div class="hint">${'…'}</div>`;
  try {
    const r = await api('/workbox');
    if (r.status === 401) { location.reload(); return; }
    if (!r.ok) { el.innerHTML = `<div class="hint">${escapeHtml(t('wbFail'))}</div>`; return; }
    wbState.data = await r.json();
  } catch (e) {
    if (!wbState.data) { el.innerHTML = `<div class="hint">${escapeHtml(t('wbNet'))}</div>`; return; }
  }
  if (state.period !== 'work') return;   // 기다리는 동안 다른 탭으로 갔으면 그리지 않음
  wbDraw();
  wbBadge(wbState.data.items);
}

// 탭 버튼에 아직 안 끝난 업무 수 (긴급이 있으면 빨간 점)
function wbBadge(items) {
  const b = document.querySelector('#tabs button[data-p="work"]');
  if (!b || !items) return;
  const open = items.filter(w => w.status !== 'done');
  const urg = open.some(w => w.prio === 'high');
  b.innerHTML = `${escapeHtml(t('work'))}${open.length ? ` <span class="wbbadge${urg ? ' urg' : ''}">${open.length}</span>` : ''}`;
}
async function wbBadgeRefresh() {
  if (document.hidden || state.period === 'work') return;
  const b = document.querySelector('#tabs button[data-p="work"]');
  if (!b || b.style.display === 'none') return;
  try { const r = await api('/workbox'); if (r.ok) { wbState.data = await r.json(); wbBadge(wbState.data.items); } } catch (e) {}
}
if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  setTimeout(wbBadgeRefresh, 4000);
  setInterval(wbBadgeRefresh, 3 * 60 * 1000);
}
