// ---- 🔔 알림함 (2026-12-16 대표: "폰 바탕화면 앱에 숫자가 보이는데 들어가면 안 보인다 — 숫자 의미를 누르면 볼 수 있게") ----
// 폰 아이콘 숫자 = 아직 안 본 폰 알림. 앱 위쪽 🔔(숫자)를 누르면 받은 알림 목록이 보이고,
// 열면 읽음 처리 + 폰 알림창·아이콘 숫자도 지운다. 알림을 누르면 앱이 열리면서 바로 이 목록이 뜬다 (sw.js → ?inbox=1 / postMessage).
// 서버 GET /notifs · POST /notifs/read (notifs.js). 함수 이름은 inb 로 시작
const inbL = (ko, mn) => (typeof LANG !== 'undefined' && LANG === 'mn') ? mn : ko;
let inbItems = [];
let inbUnread = 0;
let inbTopSeen = null;   // 마지막으로 본 가장 최근 알림 id
let inbWantOpen = /[?&]inbox=1/.test(location.search);

function inbEnsureUi() {
  if (document.getElementById('inbBtn')) return true;
  const hdr = document.querySelector('#appView header');
  if (!hdr) return false;
  const reload = document.getElementById('reloadBtn');
  const b = document.createElement('button');
  b.id = 'inbBtn'; b.type = 'button'; b.title = inbL('받은 알림', 'Мэдэгдэл');
  b.style.position = 'relative';
  b.innerHTML = '🔔<span id="inbCnt" style="display:none;position:absolute;top:-6px;right:-6px;min-width:18px;height:18px;padding:0 4px;border-radius:9px;background:#dc2626;color:#fff;font-size:11px;line-height:18px;text-align:center;font-weight:700"></span>';
  hdr.insertBefore(b, reload || null);
  b.onclick = () => inbToggle();
  const panel = document.createElement('div');
  panel.id = 'inbPanel';
  panel.style.cssText = 'display:none;padding:10px 12px;background:#2C2011;border-bottom:1px solid #604220;max-width:640px;margin:0 auto;max-height:70vh;overflow:auto';
  hdr.insertAdjacentElement('afterend', panel);
  return true;
}

function inbPaintCount() {
  const c = document.getElementById('inbCnt');
  if (c) { c.textContent = inbUnread > 99 ? '99+' : String(inbUnread); c.style.display = inbUnread ? '' : 'none'; }
  try {
    if (inbUnread && navigator.setAppBadge) navigator.setAppBadge(inbUnread).catch(() => {});
    else if (!inbUnread && navigator.clearAppBadge) navigator.clearAppBadge().catch(() => {});
  } catch (e) { /* 지원 안 하는 폰 */ }
}

async function inbLoad() {
  const app = document.getElementById('appView');
  if (!app || app.style.display === 'none') return;
  if (!inbEnsureUi()) return;
  try {
    const r = await api('/notifs');
    if (!r.ok) return;
    const j = await r.json();
    inbItems = j.items || []; inbUnread = j.unread || 0;
    inbPaintCount();
    // 새로 온 알림은 화면 아래에 잠깐 띄운다 — 누르면 그 글로 (처음 불러올 때는 안 띄움)
    const top = inbItems.length ? inbItems[0].id : 0;
    if (inbTopSeen != null && top > inbTopSeen) {
      const fresh = inbItems.filter(it => it.id > inbTopSeen && it.unread);
      if (fresh.length) inbToast(fresh[0], fresh.length);
    }
    inbTopSeen = Math.max(inbTopSeen || 0, top);
    if (inbWantOpen) { inbWantOpen = false; inbOpen(); }
    else if (document.getElementById('inbPanel').style.display !== 'none') inbRender();
  } catch (e) { /* 오프라인 */ }
}

// 폰 알림창에 쌓인 업무보고 알림 지우기 → 아이콘 숫자도 사라진다
async function inbClearSystem() {
  try {
    const reg = navigator.serviceWorker && await navigator.serviceWorker.getRegistration('/staff-manager/');
    if (reg && reg.getNotifications) (await reg.getNotifications()).forEach(n => n.close());
  } catch (e) { /* 무시 */ }
  try { if (navigator.clearAppBadge) navigator.clearAppBadge().catch(() => {}); } catch (e) { }
}

// 알림을 누르면 갈 곳 — 'rep:YYYY-MM-DD' 는 그날 일일보고, 지시는 「오늘」, 대표의 보고·업데이트 알림은 「한눈에」
function inbTarget(it) {
  const raw = it.link || '';
  const link = raw.split('#')[0], anchor = raw.split('#')[1] || null;
  const tg = inbTarget0(link);
  tg.anchor = anchor;
  return tg;
}
function inbTarget0(link) {
  const isMgr = state.isBoss || !!state.managerSite;
  if (link.startsWith('rep:') && isMgr) return { p: 'rep', date: link.slice(4) };
  if (link.startsWith('staff:')) {   // 직원 일일보고 — 대표는 한눈에(그날), 매니저는 일일보고 탭, 직원은 그날 「오늘」
    const date = link.slice(6);
    if (state.isBoss) return { p: 'home', date };
    if (isMgr) return { p: 'rep', date };
    return { p: 'today', date };
  }
  // 아이디어 답글 — 대표는 한눈에, 매니저는 「오늘」(아이디어 카드가 있는 곳)
  if (link.startsWith('pts:') && (isMgr || state.isBoss)) return { p: 'pts' };   // 🏅 직원 점수 (points.js)
  if (link.startsWith('stock:') && isMgr) return { p: 'stock' };   // 📦 재고 부족 (stock.js)
  if (link.startsWith('go:kpi:') && isMgr) {   // 주간 KPI 승인됨 — 매니저는 그 주 주간 KPI 로
    const ago = Math.floor((Date.parse(kst(0)) - Date.parse(link.split(':')[2])) / 604800000);   // 다음 주 것이면 음수
    state.kpiOffset = Number.isFinite(ago) ? 0 - ago : 0;
    return { p: 'kpi' };
  }
  if (link.startsWith('idea:')) return { p: state.isBoss ? 'home' : 'today' };
  // 📥 업무함 긴급 업무 알림 → 업무함 탭, 그 업무를 펼침 (workbox.js)
  if (link.startsWith('work:')) { if (typeof wbState !== 'undefined') { wbState.sel = Number(link.slice(5)) || null; wbState.site = 'all'; wbState.showDone = true; } return { p: 'work' }; }
  if (state.isBoss) return { p: 'home' };
  return { p: 'today' };
}
function inbGo(it) {
  // KPI 수정·삭제 승인 요청·결과 → 요청 목록 창 (kpireq.js)
  if (String(it.link || '').startsWith('kreq:') && typeof krqOpen === 'function') {
    document.getElementById('inbPanel').style.display = 'none';
    return krqOpen();
  }
  // KPI 올림 → 그 KPI 화면의 올린 줄로 바로 (popup.js apGo). 링크 go:탭:날짜:사업장
  if (state.isBoss && String(it.link || '').startsWith('go:') && typeof apGo === 'function') {
    document.getElementById('inbPanel').style.display = 'none';
    const [, p, ref, x] = it.link.split(':');
    return apGo({ go: { p, ref, x } });
  }
  const tg = inbTarget(it);
  document.getElementById('inbPanel').style.display = 'none';
  if (state.isBoss && typeof ALL !== 'undefined') {   // 직원을 골라 둔 채면 한눈에·일일보고 탭이 숨는다 (popup.js 와 같은 처리)
    state.targetStaff = ALL; state.autoMine = false;
    const sel = document.getElementById('bossStaffSel'); if (sel) sel.value = ALL;
  }
  state.calDay = null; state.fromHome = false;
  state.period = tg.p;
  if (tg.p === 'rep') {
    const diff = Math.round((Date.parse(tg.date + 'T00:00:00Z') - Date.parse(kst(0) + 'T00:00:00Z')) / 86400000);
    state.repOffset = Math.min(0, isNaN(diff) ? 0 : diff);
  }
  if (tg.p === 'today' || tg.p === 'home') { state.dayOffset = 0; state.homeOff = 0; }
  if (tg.date && (tg.p === 'today' || tg.p === 'home')) {
    const diff = Math.min(0, Math.round((Date.parse(tg.date + 'T00:00:00Z') - Date.parse(kst(0) + 'T00:00:00Z')) / 86400000) || 0);
    if (tg.p === 'today') state.dayOffset = diff; else state.homeOff = diff;
  }
  if (typeof syncActiveTab === 'function') syncActiveTab();
  window.scrollTo(0, 0);
  Promise.resolve(render()).then(() => tg.anchor && inbScrollTo(tg.anchor));
}
// 그 글의 답글 칸으로 내려가 잠깐 강조 (화면이 늦게 그려질 수 있어 몇 번 다시 찾는다)
function inbScrollTo(anchor, n = 0) {
  const [k, id, date] = anchor.split(':');
  const sel = `.rpl[data-rk="${k}"][data-rid="${id}"]` + (date ? `[data-rdate="${date}"]` : '');
  const box = document.querySelector(sel);
  if (!box) { if (n < 16) setTimeout(() => inbScrollTo(anchor, n + 1), 400); return; }
  box.scrollIntoView({ block: 'center', behavior: 'smooth' });
  const host = box.parentElement || box;
  host.style.transition = 'background .4s'; host.style.background = '#2C2011';
  setTimeout(() => { host.style.background = ''; }, 2500);
  if (typeof rplPoll === 'function') rplPoll();
}

function inbToast(it, n) {
  let el = document.getElementById('inbToast');
  if (!el) {
    el = document.createElement('div'); el.id = 'inbToast';
    el.style.cssText = 'position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:9999;max-width:92vw;width:420px;background:#1f2937;color:#fff;border-radius:12px;padding:10px 14px;box-shadow:0 6px 20px rgba(0,0,0,.3);cursor:pointer;font-size:14px';
    document.body.appendChild(el);
  }
  const first = String(it.body || '').split('\n').find(x => x.startsWith('→')) || String(it.body || '').split('\n')[0] || '';
  el.innerHTML = `<div style="font-weight:700">${escapeHtml(it.title)}${n > 1 ? ` <span style="opacity:.7">+${n - 1}</span>` : ''}</div>` +
    `<div style="opacity:.9;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(first)}</div>` +
    `<div style="font-size:12px;opacity:.7;margin-top:3px">${inbL('눌러서 보기', 'Дарж харах')}</div>`;
  el.style.display = 'block';
  clearTimeout(el._t); el._t = setTimeout(() => { el.style.display = 'none'; }, 12000);
  el.onclick = async () => {
    el.style.display = 'none';
    inbUnread = Math.max(0, inbUnread - 1); inbPaintCount();
    if (!state.viewAs) try { await api('/notifs/read', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: [it.id] }) }); } catch (e) { }
    inbGo(it);
  };
  if (typeof rplPoll === 'function') rplPoll();   // 지금 보고 있는 글이면 답글도 바로
}

function inbRender() {
  const p = document.getElementById('inbPanel');
  if (!p) return;
  const rows = inbItems.map((it, i) => `<div data-inbi="${i}" style="padding:8px 10px;margin-top:6px;border-radius:8px;cursor:pointer;background:${it.unread ? '#2A2414' : '#171717'};border:1px solid ${it.unread ? '#D6AA45' : '#2E2E2E'}">` +
    `<div class="m" style="font-size:12px">${it.unread ? '🟠 ' : ''}${escapeHtml(it.at.replace('-', '/'))} · <b>${escapeHtml(it.title)}</b></div>` +
    `<div style="white-space:pre-wrap;word-break:break-word;font-size:14px;margin-top:2px">${escapeHtml(it.body)}</div></div>`).join('');
  p.innerHTML = `<div style="display:flex;align-items:center;gap:8px"><b>🔔 ${inbL('받은 알림 (최근 30일)', 'Ирсэн мэдэгдэл (30 хоног)')}</b><span class="grow" style="flex:1"></span>` +
    `<button type="button" id="inbClose">✕</button></div>` +
    `<div class="m" style="font-size:12px;margin-top:2px">${inbL('폰 아이콘의 숫자 = 아직 안 본 알림입니다. 누르면 해당 화면으로 갑니다.', 'Утасны дүрс дээрх тоо = уншаагүй мэдэгдэл. Дарвал тухайн хэсэг рүү орно.')}</div>` +
    (rows || `<div class="m" style="margin-top:8px">${inbL('받은 알림이 없습니다', 'Мэдэгдэл алга')}</div>`);
  p.querySelector('#inbClose').onclick = () => { p.style.display = 'none'; };
  p.querySelectorAll('[data-inbi]').forEach(d => d.onclick = () => inbGo(inbItems[Number(d.dataset.inbi)]));
}

async function inbOpen() {
  if (!inbEnsureUi()) return;
  const p = document.getElementById('inbPanel');
  p.style.display = '';
  inbRender();
  inbClearSystem();
  if (inbUnread && !state.viewAs) {
    inbUnread = 0; inbPaintCount();
    try { await api('/notifs/read', { method: 'POST' }); } catch (e) { }
  }
  if (/[?&]inbox=1/.test(location.search)) { try { history.replaceState(history.state, '', location.pathname); } catch (e) { } }
}
function inbToggle() {
  const p = document.getElementById('inbPanel');
  if (p && p.style.display !== 'none') { p.style.display = 'none'; return; }
  inbOpen();
  inbLoad();
}

// 알림을 눌러 이미 열린 앱으로 돌아올 때 (sw.js 가 보냄)
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('message', (e) => {
    if (e.data && e.data.type === 'inbox') { inbWantOpen = true; inbLoad(); }
  });
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') inbLoad(); });
setInterval(() => { if (document.visibilityState === 'visible') inbLoad(); }, 20000);   // 새 답글·알림을 바로 (2026-12-17)
// 로그인·세션 복원 뒤 앱 화면이 뜨면 바로 한 번
(function inbWaitApp(n) {
  const app = document.getElementById('appView');
  if (app && app.style.display !== 'none') return inbLoad();
  if (n < 120) setTimeout(() => inbWaitApp(n + 1), 500);
})(0);
