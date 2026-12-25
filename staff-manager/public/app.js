// 옛 PWA 서비스워커 잔재 제거 (기존 118KB 앱 캐시가 새 앱을 가리는 것 방지)
// 옛 PWA 서비스워커만 제거한다 (알림용 sw.js 는 남긴다)
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistrations().then(rs => rs.forEach(r => {
    const u = (r.active || r.installing || r.waiting || {}).scriptURL || '';
    if (!u.endsWith('/staff-manager/sw.js')) r.unregister();
  })).catch(() => {});
}

// 상대 경로 API (nginx가 /staff-manager/ 프리픽스를 벗김)
const API = 'api/report';
const CHECK_PERIODS = ['today', 'tomorrow'];
const state = { isBoss: false, staffId: null, myId: null, name: '', targetStaff: null, period: 'today', calMonth: null, calDay: null, dayOffset: 0, managerSite: null, repOffset: 0, kpiOffset: 0 };

const $ = (s) => document.querySelector(s);
async function api(pathAndQuery, opts) {
  const r = await fetch(`${API}${pathAndQuery}`, opts);
  return r;
}

// ---- 날짜 헬퍼 (몽골 시간 Asia/Ulaanbaatar 기준) ----
// 폰이 한국·다른 나라 시간으로 맞춰져 있어도 항상 몽골 날짜를 쓴다.
// 서버 시간대와 텔레그램 알람도 같은 기준이라 자정 전후에 날짜가 어긋나지 않는다.
const BIZ_TZ = 'Asia/Ulaanbaatar';
const BIZ_FMT = new Intl.DateTimeFormat('en-CA', { timeZone: BIZ_TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
function kst(offsetDays = 0) {   // 이름은 유지 — 호출부가 여러 곳
  return BIZ_FMT.format(new Date(Date.now() + offsetDays * 86400000));
}
function weekStart() {
  const [y, m, d] = kst().split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() - ((dt.getUTCDay() + 6) % 7));   // 월요일 시작
  return dt.toISOString().slice(0, 10);
}
function monthStart() { return kst().slice(0, 7) + '-01'; }
function yearStart() { return kst().slice(0, 4) + '-01-01'; }
// 오늘/내일 탭은 dayOffset 만큼 앞뒤로 옮겨 볼 수 있다 (지난 기록도 그대로 남아있다)
function itemDateFor(period) {
  if (period === 'today') return kst(state.dayOffset);
  if (period === 'tomorrow') return kst(state.dayOffset + 1);
  return itemDateBase(period);
}
function dayTag(iso) {                                    // '2026-08-13' → '8/13'
  const [, m, d] = String(iso).split('-');
  return `${Number(m)}/${Number(d)}`;
}
function itemDateBase(period) {
  return { today: kst(0), tomorrow: kst(1), week: weekStart(), month: monthStart(), year: yearStart() }[period];
}

// ---- 로그인 ----
async function loadStaffList() {
  const r = await api('/staff-list');
  const list = await r.json();
  const sel = $('#nameSel');
  const bsel = $('#bossStaffSel');
  for (const s of list) {
    sel.insertAdjacentHTML('beforeend', `<option value="${escapeHtml(s.name)}">${escapeHtml(s.name)}</option>`);
    if (s.role === 'admin' && s.id === state.myId) continue;   // 본인은 '내 업무'로 이미 있음
    bsel.insertAdjacentHTML('beforeend', `<option value="${s.id}">${escapeHtml(s.name)}</option>`);
  }
}
// 요청이 나가 있는 동안 버튼을 잠근다.
// 응답이 늦는데 화면이 아무 반응도 없으면 안 눌린 줄 알고 다시 누르게 되고,
// 그러면 같은 로그인 시도가 서버에 여러 번 찍힌다(2026-08-13 실제로 그랬다).
let loginBusy = false;
async function doLogin(body, btn) {
  if (loginBusy) return;
  loginBusy = true;
  $('#loginErr').textContent = '';
  const label = btn ? btn.textContent : '';
  if (btn) { btn.disabled = true; btn.textContent = t('loggingIn'); }
  try {
    const r = await api('/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!r.ok) { $('#loginErr').textContent = t('loginFail'); return; }
    applySession(await r.json());
  } catch (e) {
    $('#loginErr').textContent = t('loginFail');   // 전파 끊김 등 — 버튼이 잠긴 채 남지 않게 한다
  } finally {
    loginBusy = false;
    if (btn) { btn.disabled = false; btn.textContent = label; }
  }
}

// 기록은 직원도 자기 것만 본다 (서버가 본인으로 강제). 근태·종합은 사장님 화면에만.
const BOSS_TABS = ['att', 'home'];   // home = 대표 한눈에 (대표만). KPI 한눈에(kall)는 대표·매니저·총매니저
// ---- 간단한 탭 (2026-12-07 대표 요청: "업무보고가 너무 복잡하다, 더 심플하게, 한눈에") ----
// 탭 줄에는 몇 개만 보이고, 나머지 화면은 그대로 둔 채 'KPI' 안 버튼과 '⋯ 더보기'로 간다 (기록·기능은 안 지움)
//   대표: 한눈에 · 지시(=오늘 직원 현황) · KPI · 기록 · 더보기
//   매니저: 오늘 · 일일보고 · KPI · 더보기 / 트레이너: 오늘 · KPI / 직원: 오늘
const KPI_SUBS = ['kall', 'kpi', 'mkpi', 'ykpi', 'mscore', 'tkpi'];
const MORE_LIST = ['pts', 'calls', 'stock', 'rep', 'tomorrow', 'week', 'month', 'hist', 'coach', 'table'];   // 종합(score)은 대표 = 「한눈에」 안, 매니저 = 탭 (2026-12-25)
// 대표가 이름 칸에서 직원을 골랐으면 탭은 그 직원 기준 (state.asCtx, viewas.js 가 채움). 'team'(내 직원)은 대표 세션으론 못 열어 뺀다
function tabCtx() { return (state.isBoss && state.asCtx) ? { isBoss: false, managerSite: state.asCtx.manager_site || null, tkpi: state.asCtx.tkpi || null, as: true } : state; }
function navList() {
  const c = tabCtx();
  if (c.as) return (c.managerSite ? ['today', 'rep', 'kpis', 'more'] : c.tkpi ? ['today', 'kpis'] : ['today']);
  if (state.isBoss && state.myId != null && state.targetStaff === state.myId) return ['home', 'work', 'today', 'kpis', 'hist', 'more'];   // 🏠 내 업무엔 일일보고 탭 없음 (2026-12-08)
  if (state.isBoss) return ['home', 'work', 'rep', 'today', 'pts', 'kpis', 'hist', 'more'];   // 🏅 직원 점수 (points.js) · 일일보고는 한눈에 옆 (2026-12-07), 📥 업무함은 한눈에 다음 (2026-12-19)
  if (state.managerSite && state.myJob === '피트-매니저') return ['today', 'team', 'score', 'pts', 'stock', 'work', 'rep', 'kpis', 'more'];   // 📦 재고는 구엔 담당 (stock.js, 2026-12-24)
  if (state.managerSite && state.myJob === '총매니저') return ['today', 'team', 'score', 'pts', 'work', 'rep', 'calls', 'kpis', 'more'];   // 📞 테무진 회사 연락 (forms.js, 2026-12-24)
  if (state.managerSite) return ['today', 'pts', 'work', 'rep', 'kpis', 'team', 'more'];   // 해야 할 일 · 일일보고 · KPI · 직원 (2026-12-07: 오늘/내일/주간/월간 나누지 않음)
  if (state.tkpi) return ['today', 'kpis', 'work'];
  return ['today', 'work'];   // 직원: 자기에게 배정된 업무만 (workbox.js)
}
function kpiSubs() { return KPI_SUBS.filter(p => !tabHidden(p)); }
function moreSubs() {
  const nav = navList();
  // 매니저는 내일·주간·월간으로 나누지 않는다 (해야 할 일 하나)
  const c = tabCtx();
  const skip = (!c.isBoss && c.managerSite) ? ['tomorrow', 'week', 'month'] : [];
  return MORE_LIST.filter(p => !nav.includes(p) && !skip.includes(p) && !tabHidden(p));
}
function navOf(p) {
  if (KPI_SUBS.includes(p)) return 'kpis';
  if (navList().includes(p)) return p;
  return 'more';
}
function syncActiveTab() {
  const on = navOf(state.period);
  $('#tabs').querySelectorAll('button').forEach(b => b.classList.toggle('active', b.dataset.p === on));
}
// KPI·더보기 안에서 고르는 버튼 줄
function subNavHtml() {
  const nav = navOf(state.period);
  const list = nav === 'kpis' ? kpiSubs() : (nav === 'more' ? moreSubs() : []);
  if (list.length < 2 && nav !== 'more') return '';
  return `<div class="subnav">` + list.map(p => `<button data-sub="${p}" class="${p === state.period ? 'on' : ''}">${t(p === 'coach' ? 'coachTab' : p)}</button>`).join('') + `</div>`;
}
function fillSubNav() {
  const box = $('#subnav');
  if (!box) return;
  box.innerHTML = subNavHtml();
  box.querySelectorAll('[data-sub]').forEach(b => b.onclick = () => { state.period = b.dataset.sub; state.calDay = null; syncActiveTab(); mineOnFreeTab(); render(); });
}
const BOSS_OPT = '__boss__';

// 일일보고 탭은 사장님과 매니저만
function tabHidden(p) {
  const c = tabCtx();
  if (c.as) {   // 대표가 직원을 고름 — 그 직원에게 있는 탭만
    if (p === 'home' || p === 'team' || p === 'hist' || p === 'att' || p === 'hr' || p === 'year' || p === 'score' || p === 'work' || p === 'stock' || p === 'calls' || p === 'pts') return true;
    if (p === 'kall') return !c.managerSite;
    if (p === 'tkpi') return !c.tkpi;
    if (p === 'rep' || p === 'kpi' || p === 'mkpi' || p === 'ykpi' || p === 'mscore' || p === 'coach') return !c.managerSite;
    return false;
  }
  if (p === 'rep' && state.isBoss && state.myId != null && state.targetStaff === state.myId) return true;   // 🏠 내 업무엔 일일보고 없음
  if (p === 'home') return !state.isBoss;
  if (p === 'score') return !(state.isBoss || state.managerSite);
  if (p === 'calls') return !(state.isBoss || ['총매니저', '센터-매니저'].includes(state.myJob));   // 회사 연락은 센터 일
  if (p === 'kall' || p === 'stock' || p === 'pts') return !(state.isBoss || state.managerSite);
  if (p === 'team') return state.isBoss || !state.managerSite;
  if (p === 'att' || p === 'hr' || p === 'year') return true;   // 업무보고에서 뺐다 (기록은 그대로). 연간 메모 탭은 2026-12-07 연간KPI로 대체
  if (p === 'tkpi') return !state.tkpi;   // 트레이너 KPI: 트레이너 본인·대표·총매니저·피트니스 매니저
  if (state.isBoss) return p === 'coach';   // 대표는 '나의 비서' 앱에서 본다
  if (p === 'rep' || p === 'kpi' || p === 'mkpi' || p === 'ykpi' || p === 'mscore' || p === 'coach') return !state.managerSite;
  return BOSS_TABS.includes(p);
}
function applyTabVisibility() {
  if (typeof vocSync === 'function') vocSync();   // 🎤 음성 지시 버튼 (voice.js)
  const nav = navList();
  $('#tabs').querySelectorAll('button').forEach(b => {
    b.style.display = nav.includes(b.dataset.p) ? '' : 'none';
    b.style.order = nav.indexOf(b.dataset.p);   // 탭 순서는 navList 순서대로
  });
  // 대표의 '오늘'은 직원 현황·지시 화면이라 이름을 '지시'로
  const tb = $('#tabs').querySelector('[data-p="today"]');
  const tc = tabCtx();   // 대표가 직원을 골랐으면 그 직원이 보는 이름으로
  if (tb) { tb.dataset.i18n = tc.isBoss ? 'tabAssign' : (tc.managerSite ? 'tabTodo' : 'today'); tb.textContent = t(tb.dataset.i18n); }
  // 감춰진 탭이 선택돼 있으면 오늘로 되돌린다
  if (tabHidden(state.period)) {
    state.period = 'today';
    const act = $('#tabs').querySelector('.active');
    if (act) act.classList.remove('active');
    const t0 = $('#tabs').querySelector('[data-p="today"]');
    if (t0) t0.classList.add('active');
  }
  syncActiveTab();
}

function enterApp() {
  $('#loginView').style.display = 'none';
  $('#appView').style.display = 'block';
  applyTabVisibility();
  if (state.isBoss) {
    $('#whoami').textContent = (state.name && state.name !== '대표' && state.name !== '사장님') ? state.name : t('boss');
    $('#staffBtn').style.display = 'inline-block';
    const bsel = $('#bossStaffSel');
    // 사장님 본인 업무공간을 드롭다운 맨 위에 두고 기본 선택
    if (state.myId && !bsel.querySelector('option[data-me]')) {
      bsel.insertAdjacentHTML('afterbegin', `<option data-me="1" data-i18n="myWork" value="${state.myId}">${t('myWork')}</option>`);
    }
    if (!bsel.querySelector('option[data-all]')) {
      bsel.insertAdjacentHTML('afterbegin', `<option data-all="1" data-i18n="allStaff" value="${ALL}">${t('allStaff')}</option>`);
    }
    bsel.value = ALL;  // 로그인하면 직원 현황판이 먼저
    bsel.style.display = 'inline-block';
    state.targetStaff = selVal(bsel.value);
    state.period = 'home';   // 대표는 '한눈에'부터
  } else {
    $('#whoami').textContent = state.name;
    // 매니저·총매니저는 자기 밑 직원을 관리한다
    $('#staffBtn').style.display = state.managerSite ? 'inline-block' : 'none';
    state.targetStaff = state.staffId;
  }
  restoreView();
  render();
  if (state.isBoss && typeof apStart === 'function') apStart();   // 직원 업데이트 팝업 (popup.js)
  if (state.isBoss && typeof mtStart === 'function') mtStart();   // 오늘 미팅 팝업 (meeting.js)
  if (typeof inbLoad === 'function') setTimeout(inbLoad, 0);   // 🔔 알림함 (inbox.js)
}

// ---- 렌더 ----
const ALL = 'all';  // 직원 현황판 모드
function selVal(v) { return v === ALL ? ALL : Number(v); }
function currentStaffId() { return state.isBoss ? state.targetStaff : state.staffId; }
function qs(period) {
  const p = new URLSearchParams({ period, date: itemDateFor(period) });
  if (state.isBoss && state.targetStaff) p.set('staff_id', state.targetStaff);
  return '?' + p.toString();
}

function dayBarHtml() {
  const p = state.period;
  if (p !== 'today' && p !== 'tomorrow') return '';
  const iso = itemDateFor(p);
  const [y, m, d] = iso.split('-').map(Number);
  const w = t('dow' + new Date(Date.UTC(y, m - 1, d)).getUTCDay());
  const past = state.dayOffset !== 0;
  return `<div class="daybar${past ? ' past' : ''}">` +
    `<button data-day="-1">‹</button><span>${t('dayFmt', { m, d, w })}</span>` +
    `<button data-day="1">›</button>` +
    (past ? `<button class="back" data-day="0">${t('goToday')}</button>` : '') + `</div>`;
}
function bindDayBar() {
  $('#content').querySelectorAll('[data-day]').forEach(b => b.onclick = () => {
    const v = Number(b.dataset.day);
    state.dayOffset = v === 0 ? 0 : state.dayOffset + v;
    render();
  });
}

// 새로고침해도 보던 탭·사람이 그대로 남게 한다. 창(탭)을 닫으면 잊으니 새로 열면 기본 화면.
const VIEW_KEY = 'report_view';
function saveView() {
  try { sessionStorage.setItem(VIEW_KEY, JSON.stringify({ period: state.period, target: state.targetStaff, auto: !!state.autoMine })); } catch (e) { /* 저장 불가 — 무시 */ }
}
function restoreView() {
  let v = null;
  try { v = JSON.parse(sessionStorage.getItem(VIEW_KEY) || 'null'); } catch (e) { v = null; }
  if (!v) return false;
  const tab = v.period && $('#tabs').querySelector(`[data-p="${v.period}"]`);
  if (tab && !tabHidden(v.period)) {
    state.period = v.period;
    syncActiveTab();
  }
  if (state.isBoss && v.target != null) {
    const bsel = $('#bossStaffSel');
    if (bsel.querySelector(`option[value="${v.target}"]`)) { bsel.value = String(v.target); state.targetStaff = selVal(bsel.value); state.autoMine = !!v.auto; }
  }
  // 오늘·내일 등은 새로고침하면 늘 직원 현황으로 연다 (내 업무로 남아 있으면 직원 체크리스트가 안 보여 사라진 줄 안다)
  if (state.isBoss && state.targetStaff === state.myId && (state.autoMine || !MINE_TABS.includes(state.period))) {
    state.targetStaff = ALL; state.autoMine = false;
    $('#bossStaffSel').value = ALL;
  }
  return true;
}

// ---- 휴대폰 「뒤로」 ----
// 2026-12-19 대표: "뒤로가기 한 번 누르면 메인화면으로, 두 번 누르면 앱에서 나가지게"
//   (예전 2026-12-09 방식은 본 화면마다 한 칸씩 쌓여 여러 번 눌러야 나갔다)
//   브라우저 기록은 늘 [메인] 또는 [메인, 다른 화면] 두 칸뿐. 메인 = 대표 「한눈에」(오늘, 전체) / 직원 「오늘」(오늘 날짜).
let navInit = false, navSkipPop = 0;
function navIsMain() {
  return state.isBoss ? (state.period === 'home' && !state.homeOff && state.targetStaff === ALL)
    : (state.period === 'today' && !state.dayOffset);
}
function navGoMain() {
  state.calDay = null; state.fromHome = false; state.scWho = null;
  if (state.isBoss) {
    state.period = 'home'; state.homeOff = 0; state.targetStaff = ALL; state.autoMine = false;
    const sel = $('#bossStaffSel'); if (sel) sel.value = ALL;
  } else { state.period = 'today'; state.dayOffset = 0; }
}
function navRecord() {
  try {
    if (typeof history === 'undefined' || !history.pushState) return;
    const main = navIsMain(), cur = history.state && history.state.nv;
    if (!navInit || !cur) {   // 처음 — 지금 칸을 메인으로, 메인이 아니면 한 칸 더
      history.replaceState({ nv: 'main' }, '');
      if (!main) history.pushState({ nv: 'sub' }, '');
      navInit = true;
      return;
    }
    if (main && cur === 'sub') { navSkipPop++; history.back(); }   // 메인으로 돌아왔으면 위 칸을 걷어 낸다 → 다음 뒤로 = 나가기
    else if (!main && cur === 'main') history.pushState({ nv: 'sub' }, '');
  } catch (e) { /* 기록 불가 — 무시 */ }
}
if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('popstate', (e) => {
  if ($('#appView').style.display === 'none') return;
  if (navSkipPop > 0) { navSkipPop--; return; }
  const nv = e.state && e.state.nv;
  if (nv === 'sub') { navSkipPop++; history.back(); return; }   // 「앞으로」는 쓰지 않는다
  if (!navIsMain()) { navGoMain(); render(); }
  window.scrollTo(0, 0);
});
// 한눈에서 사람·보고를 눌러 들어오면 맨 위에 「← 한눈에로 돌아가기」 (그 사람 탭 줄엔 한눈에 탭이 없어서)
function homeBackSync() {
  const b = $('#homeBack');
  if (!b || !b.style) return;
  if (state.period === 'home') state.fromHome = false;
  b.style.display = (state.isBoss && state.fromHome) ? 'block' : 'none';
}
if ($('#homeBack')) $('#homeBack').onclick = () => {
  state.fromHome = false; state.period = 'home'; state.targetStaff = ALL; state.autoMine = false; state.dayOffset = 0; state.calDay = null;
  const sel = $('#bossStaffSel');
  if (sel) sel.value = ALL;
  render();
};

async function render() {
  if (typeof vaSync === 'function') await vaSync();   // 직원 화면 보기 버튼·띠 + 고른 직원 기준 탭 (viewas.js)
  if (state.period === 'kpis') state.period = state.kpiSub && !tabHidden(state.kpiSub) ? state.kpiSub : (kpiSubs()[0] || 'today');
  if (KPI_SUBS.includes(state.period)) state.kpiSub = state.period;
  saveView();
  homeBackSync();
  navRecord();
  if (!state.isBoss && BOSS_TABS.includes(state.period)) { state.period = 'today'; applyTabVisibility(); }
  syncActiveTab();
  fillSubNav();
  const period = state.period;
  if (state.period === 'more') { $('#content').innerHTML = `<div class="hint">${t('moreHint')}</div>`; return; }
  if (state.period === 'home' && typeof renderHome === 'function') return renderHome();
  if (state.period === 'team') return renderTeam();
  if (state.period === 'score') return renderScore();
  if (state.period === 'att') return renderAttendance();
  if (state.period === 'hist') return renderHistory();
  if (state.period === 'rep') return renderDaily();
  if (state.period === 'kpi') return renderWeekly();
  if (state.period === 'mkpi') return renderMonthKpi();
  if (state.period === 'mscore' && typeof renderMScore === 'function') return renderMScore();
  if (state.period === 'tkpi' && typeof renderTKpi === 'function') return renderTKpi();
  if (state.period === 'ykpi' && typeof renderYKpi === 'function') return renderYKpi();
  if (state.period === 'kall' && typeof renderKAll === 'function') return renderKAll();
  if (state.period === 'work' && typeof renderWork === 'function') return renderWork();   // 📥 업무함 (workbox.js)
  if (state.period === 'stock' && typeof renderStock === 'function') return renderStock();   // 📦 재고 (stock.js)
  if (state.period === 'pts' && typeof renderPts === 'function') return renderPts();   // 🏅 직원 점수 (points.js)
  if (state.period === 'calls' && typeof renderCalls === 'function') return renderCalls();   // 📞 회사 연락 (forms.js)
  if (state.period === 'coach') return renderCoach();
  if (state.period === 'table') return renderJobTable();
  if (state.period === 'hr' && typeof renderHR === 'function') return renderHR();
  if (period === 'month') return renderMonth();
  if (state.isBoss && state.targetStaff === ALL) return renderOverview();
  const kinOn = period === 'today' && !state.isBoss;
  if (state.kinPending) await state.kinPending;   // 숫자 저장이 끝난 뒤에 다시 불러온다 (안 그러면 옛 값이 보임)
  const mgrOn = period === 'today' && !state.isBoss && !!state.managerSite && state.dayOffset === 0;
  // 대표가 매니저 이름을 고르면 그 사업장 일일보고를 할 일 위에 같이 보여 준다
  const bossRepOn = period === 'today' && state.isBoss && state.targetStaff !== ALL && state.targetStaff !== state.myId;
  const myAsgOn = period === 'today' && state.isBoss && state.targetStaff === state.myId;
  const sdrOn = period === 'today' && !state.isBoss && !state.managerSite && typeof sdrMineHtml === 'function';   // 직원 일일보고 카드 (staffdaily.js)
  const [r, kr, gr, mgrCard, bossRep, , , sdrCard] = await Promise.all([api('/items' + qs(period)), kinOn ? api('/kpi-input?date=' + itemDateFor('today')) : null, kinOn ? api('/coach/mine') : null, mgrOn ? Promise.all([typeof idaCardHtml === 'function' ? idaCardHtml() : '', mgrTodoCard()]).then(a => a.join('')) : '', bossRepOn ? bossMgrDailyHtml(state.targetStaff, itemDateFor('today')) : (myAsgOn ? Promise.all([bossCheckHtml(), myAssignedHtml()]).then(x => x.join('')) : ''), loadGuide(), ensureJobTable(), sdrOn ? sdrMineHtml(itemDateFor('today')).catch(() => '') : '']);
  if (r.status === 401) { location.reload(); return; }
  const items = await r.json();
  const jobTop = (period === 'today' && typeof jbcHtml === 'function') ? await jbcHtml() : { top: '', cards: '' };   // 안전 안내·오늘의 운동·부족 알림 (jobcards.js)
  if (state.period !== period) return;   // 받는 사이 다른 탭을 눌렀으면 덮어쓰지 않는다 (2026-12-25)
  const kin = (kr && kr.ok) ? await kr.json().catch(() => null) : null;
  const grow = (gr && gr.ok) ? await gr.json().catch(() => null) : null;
  const el = $('#content');
  if (CHECK_PERIODS.includes(period)) {
    const locked = viewLocked();
    el.innerHTML = (period === 'today' && typeof cphHtml === 'function' ? cphHtml(items) : '') + jobTop.top + dayBarHtml() + (period === 'today' ? '<div id="pushBanner"></div>' : '') + jobTop.cards + (sdrCard || '') + (mgrCard || '') + (bossRep || '') + growCardHtml(grow) + kinCardHtml(kin) + chkHead(items) + items.map(renderCheckItem).join('') +
      (locked ? `<div class="hint">🔒 ${t('pastLocked')}</div>`
              : `<button class="add" id="addBtn">${t('addItem')}</button>` +
                (period === 'today' ? `<div class="repadd"><input id="repIn" maxlength="200" placeholder="${t('repeatAddPh')}"><button id="repBtn">${t('repeatAddBtn')}</button></div><div class="hint">${t('repeatHint')}</div>` : ''));
    bindDayBar();
    if (typeof cphBind === 'function') cphBind(el);
    if (sdrCard && typeof sdrBind === 'function') sdrBind(el);
    if (period === 'today' && typeof jbcBind === 'function') jbcBind(el);
    if (typeof frmFill === 'function') frmFill(el);
    if (period === 'today' && typeof ptsBindMine === 'function') ptsBindMine(el);
    if (!locked) $('#addBtn').onclick = addCheckItem;
    bindRepeat(el);
    el.querySelectorAll('[data-brgo]').forEach(b => b.onclick = () => { state.repOffset = state.dayOffset || 0; state.period = 'rep'; render(); });
    bindMyAssigned(el);
    el.querySelectorAll('[data-bcgo]').forEach(b => b.onclick = () => {
      const g = b.dataset.bcgo;
      if (g === 'asg') { const x = el.querySelector('#maList'); if (x) x.scrollIntoView({ behavior: 'smooth' }); return; }
      if (g === 'people') { $('#bossStaffSel').value = ALL; state.targetStaff = ALL; }
      state.period = g === 'people' ? 'today' : g; render();
    });
    if (typeof idaBind === 'function') idaBind(el);
    el.querySelectorAll('[data-mtgo]').forEach(b => b.onclick = () => { state.period = b.dataset.mtgo; render(); });
    el.querySelectorAll('.item').forEach(bindCheckItem);
    bindExBtns(el);
    bindTplEdit(el);
    bindKin(el, kin);
    fillPushBanner();
  } else {
    // 주간·연간: 위 칸에 적고 「저장」 → 칸은 비우고 아래 「저장된 것」 목록에 한 건씩 쌓인다 (2026-12-07 대표 요청)
    //   한 번 저장할 때마다 새 줄(report_items 한 줄). 예전처럼 한 줄에 계속 고쳐 쓴 기록도 목록에 그대로 나온다.
    //   쓰는 중인 글은 폰에 임시로 남겨 둔다(앱을 닫아도 안 사라지게). 저장하면 지운다.
    const saved = items.filter(i => String(i.memo || i.title || '').trim()).sort((a, b) => b.id - a.id);
    const dk = freeDraftKey();
    el.innerHTML = `<div class="hint">${t('freeHint_' + period)}</div>
      <textarea class="free" id="freeMemo" style="min-height:120px" placeholder="${t('freeWrite')}">${escapeHtml(localStorage.getItem(dk) || '')}</textarea>
      <button class="add" id="freeSave" style="margin-top:8px">💾 ${t('freeSave')}</button>
      <div id="freeMsg" class="m" style="margin-top:6px;font-size:14px">${state.freeFlash ? '✅ ' + escapeHtml(state.freeFlash) : ''}</div>
      <div class="card" style="margin-top:12px"><h3>📋 ${t('freeSavedList')} <span class="cnt">${saved.length}</span></h3>` +
      (saved.length ? saved.map(i => `<div class="ma"><div class="mabody"><div class="m">${escapeHtml(String(i.updated_at || i.created_at || '').slice(5, 16).replace('-', '/'))}</div>` +
        `<div style="white-space:pre-wrap;word-break:break-word;font-size:15px;line-height:1.5">${escapeHtml([i.title, i.memo].filter(x => String(x || '').trim()).join(String.fromCharCode(10)))}</div></div>` +
        `<button class="mk" data-freedel="${i.id}" title="${t('freeDelHint')}">×</button></div>`).join('')
        : `<div class="m">${t('freeNone')}</div>`) + `</div>`;
    state.freeFlash = null;
    const fm = $('#freeMemo');
    fm.oninput = () => { localStorage.setItem(dk, fm.value); $('#freeMsg').textContent = fm.value.trim() ? '✏️ ' + t('freeDirty') : ''; };
    $('#freeSave').onclick = () => saveFree({ target: fm });
    // × 는 실수 방지로 두 번 눌러야 지운다
    el.querySelectorAll('[data-freedel]').forEach(b => b.onclick = async () => {
      if (b.dataset.arm !== '1') { b.dataset.arm = '1'; b.textContent = t('freeDelAgain'); setTimeout(() => { b.dataset.arm = ''; b.textContent = '×'; }, 3000); return; }
      const r = await api(`/items/${b.dataset.freedel}`, { method: 'DELETE' }).catch(() => null);
      if (!r || !r.ok) { $('#freeMsg').textContent = '❌ ' + t('svErrNet'); return; }
      render();
    });
  }
}

// 매니저·총매니저 「직원」 탭 — 맡은 사람들의 오늘 할 일·체크·지시 (2026-12-07 "매니저들은 각자 회사 직원들 체크하고 지시할 수 있게")
async function renderTeam() {
  if (typeof tckRender === 'function') return tckRender();   // 사진 확인 화면 (teamcheck.js, 2026-12-25)
  const el = $('#content');
  const r = await api('/team/today').catch(() => null);
  if (!r) { el.innerHTML = `<div class="empty">${t('svErrNet')}</div>`; return; }
  if (r.status === 401) { location.reload(); return; }
  if (!r.ok) { el.innerHTML = `<div class="empty">${t('noStaff')}</div>`; return; }
  const rows = await r.json();
  const all = rows.reduce((a, x) => { const its = x.items || []; return [a[0] + its.filter(i => i.done).length, a[1] + its.length]; }, [0, 0]);
  const pct = all[1] ? Math.round(all[0] / all[1] * 100) : 0;
  state.teamMode = true;
  el.innerHTML = `<div class="card"><b>👥 ${t('teamTitle')}</b><div class="m" style="margin-top:4px">${t('teamHint')}</div>` +
    `<div style="margin-top:6px">${t('hmAllPct', { p: pct, a: all[0], b: all[1] })}</div><div class="bar" style="margin-top:6px"><i style="width:${pct}%"></i></div></div>` +
    (overviewCards(rows, true) || `<div class="empty">${t('noStaff')}</div>`);
  state.teamMode = false;
  bindAssign(el);
}

// 직원 현황판 — 읽기 전용. 고치려면 드롭다운에서 그 직원을 선택한다.
async function renderOverview() {
  const period = state.period;
  const [r] = await Promise.all([api(`/overview?period=${period}&date=${itemDateFor(period)}&lang=${LANG}`), ensureJobTable()]);
  if (r.status === 401) { location.reload(); return; }
  const rows = await r.json();
  const multi = (state.isBoss && CHECK_PERIODS.includes(period)) ? multiAsgHtml(rows) : '';
  state.pushWho = await api('/push/who').then(x => x.ok ? x.json() : null).catch(() => null);
  $('#content').innerHTML = dayBarHtml() + (period === 'today' ? '<div id="pushBanner"></div>' : '') + multi +
    (overviewCards(rows, CHECK_PERIODS.includes(period)) || `<div class="empty">${t('noStaff')}</div>`);
  bindDayBar();
  if (multi) bindMultiAsg($('#content'));
  fillPushBanner();
  bindAssign($('#content'));
  bindTplEdit($('#content'));
}

function overviewCards(rows, isCheck) {
  return rows.map(row => {
    const items = row.items || [];
    let head = '', body;
    if (isCheck) {
      if (!items.length) {
        body = `<div class="empty">${t('noEntry')}</div>`;
      } else {
        const done = items.filter(i => i.done).length;
        const pct = Math.round(done / items.length * 100);
        head = `<span class="cnt">${t('doneCount', { done, total: items.length })}</span>` + (state.isBoss && (row.checks || []).length ? `<div class="m" style="color:#6FF6D0">✓ ${row.checks.map(c => `${escapeHtml(c.name)} ${escapeHtml(c.at)}`).join(' · ')} ${LANG === 'mn' ? 'шалгасан' : '확인'}</div>` : '');
        body = `<div class="bar"><i style="width:${pct}%"></i></div>` + items.map(i => {
          const title = escapeHtml(i.title_tr || i.title || t('noTitle'));
          const memoTx = i.memo_tr || i.memo;
          const memo = !memoTx ? '' : isCauseLine(i)
            ? `<div class="m cause">✍ ${t('causeLbl')}: ${escapeHtml(memoTx)}</div>`
            : (i.from_boss && isLongMemo(memoTx)) ? `<details class="bmemo-d"><summary>${t('bossMemoOpen')}</summary><div class="bmemo">${escapeHtml(memoTx)}</div></details>`
            : ` <span class="m">· ${escapeHtml(memoTx)}</span>`;
          // 번역된 글에는 원문을 작게 함께 보여준다 (기계번역이라 확인이 필요)
          // 체크리스트 몽골어는 업무표에 원래 있는 문구라 원문 표시가 필요 없다
          const orig = ((i.title_tr && !i.tpl_key) || i.memo_tr)
            ? `<div class="src">🌐 ${escapeHtml(i.title || '')}${i.memo ? ' · ' + escapeHtml(i.memo) : ''}</div>` : '';
          const tag = (i.tpl_key ? `<span class="tag tpl">${escapeHtml(tplWhen(i))}</span>` : '') +
            (i.from_boss ? `<span class="tag">${t('boss1')}</span>` : '') +
            ((i.item_date && i.item_date !== itemDateFor(state.period)) ? `<span class="from">${dayTag(i.item_date)}</span>` : '');
          // 대표가 내린 지시와 직무 체크리스트는 여기서 바로 지울 수 있다 (직원이 적은 건 건드리지 않는다)
          const del = (state.isBoss && i.from_boss) ? `<button class="ovdel" data-del="${i.id}">×</button>` : '';   // 체크리스트는 매일 반복이라 × 없음
          const mk = (state.isBoss || state.teamMode)
            ? `<button class="mk hchk" data-odone="${i.id}" data-to="${i.done ? 0 : 1}">${i.done ? '✓' : '○'}</button>`
            : `<span class="mk">${i.done ? '✓' : '○'}</span>`;
          return `<div class="ov ${i.done ? 'done' : 'undone'}${i.from_boss ? ' boss' : ''}">${mk}` +
                 `<span class="tx"${tplTapAttr(i)}>${tag}${title}${memo}${orig}` +
                 ((i.tpl_photo || (i.photos || []).length) ? `<div class="pblock">${i.tpl_photo === 'open' ? openBadge(i.open) : ''}${(!i.tpl_photo || (PH_NEW.includes(i.tpl_photo) ? !phShort(i) : (i.photos || []).length)) ? '' : `<span class="pbad warn">${PH_NEW.includes(i.tpl_photo) ? phShort(i) : t('repNoPhoto')}</span>`}<div class="thumbs">${photoThumbs(i.photos)}</div></div>` : '') +
                 `</span>${i.tpl_key ? tplEditBtn(i) : ''}${del}</div>`;
        }).join('');
      }
    } else {
      const memo = items.map(i => i.memo).filter(Boolean).join('\n');
      const memoTr = items.map(i => i.memo_tr || i.memo).filter(Boolean).join('\n');
      body = memo
        ? `<div class="freeview">${escapeHtml(memoTr)}</div>` +
          (memoTr !== memo ? `<div class="src">🌐 ${escapeHtml(memo)}</div>` : '')
        : `<div class="empty">${t('noEntry')}</div>`;
    }
    const asg = ((state.isBoss || state.teamMode) && row.staff_id !== state.myId)
      ? `<button class="asgBtn" data-asg="${row.staff_id}" data-name="${escapeHtml(row.name)}">${t('assign')}</button>` : '';
    const off = (state.isBoss && state.pushWho && row.staff_id !== state.myId && !state.pushWho[row.staff_id])
      ? `<span class="pushOff">${t('pushOffBadge')}</span>` : '';
    return `<div class="card"><h3>${escapeHtml(row.name)}${off}${head}</h3>${body}${asg}</div>`;
  }).join('');
}

// 카드의 '+ 지시' / 지시 삭제 버튼을 살린다 (카드를 다시 그릴 때마다 호출)
function bindAssign(scope) {
  const root = scope || document;
  root.querySelectorAll('[data-asg]').forEach(b => {
    b.onclick = () => openAssign(b, Number(b.dataset.asg), b.dataset.name);
  });
  root.querySelectorAll('[data-odone]').forEach(b => b.onclick = async () => {
    await patch(b.dataset.odone, { done: b.dataset.to === '1' });
    render();
  });
  // 읽기 전용 화면이라 실수로 눌릴 수 있으니 두 번 눌러야 지워진다
  root.querySelectorAll('[data-del]').forEach(b => {
    b.onclick = async () => {
      if (!b.classList.contains('ask')) {
        b.classList.add('ask');
        b.textContent = t('delAsk');
        setTimeout(() => { if (b.isConnected) { b.classList.remove('ask'); b.textContent = '×'; } }, 3000);
        return;
      }
      const r = await api(`/items/${b.dataset.del}`, { method: 'DELETE' });
      if (r.ok) render();
    };
  });
}
// ---- 여러 직원에게 한 번에 지시 ----
// 보고 있는 날짜(오늘/내일)의 할 일로 들어간다. 지난 날짜를 보고 있으면 오늘로.
function multiAsgDate() {
  const d = itemDateFor(state.period);
  return d < kst() ? kst() : d;
}
function multiAsgHtml(rows) {
  const people = (rows || []).filter(r => r.staff_id !== state.myId);
  if (!people.length) return '';
  const [, m, d] = multiAsgDate().split('-').map(Number);
  return `<div class="masg"><button class="masgBtn" data-masg="1">${t('multiAssign')}</button>` +
    `<div class="masgBox" style="display:none">` +
    `<label class="masgAll"><input type="checkbox" data-mall="1"> ${t('selectAll')}</label>` +
    `<div class="masgList">` + people.map(r =>
      `<label><input type="checkbox" data-mid="${r.staff_id}"> ${escapeHtml(r.name)}</label>`).join('') + `</div>` +
    `<div class="hint">${t('multiDate', { d: `${m}/${d}` })}</div>` +
    `<div class="asgBox"><input type="text" data-mtx="1" placeholder="${t('assignWhat')}">` +
    `<button data-mgo="1">${t('assignSend')}</button></div>${typeof apgDueInput === 'function' ? apgDueInput() : ''}<div class="asgMsg" data-mmsg="1"></div></div></div>`;
}
function bindMultiAsg(root) {
  const box = root.querySelector('.masgBox');
  if (!box) return;
  const ids = () => [...box.querySelectorAll('[data-mid]')];
  root.querySelector('[data-masg]').onclick = () => {
    box.style.display = box.style.display === 'none' ? '' : 'none';
    if (box.style.display === '') box.querySelector('[data-mtx]').focus();
  };
  box.querySelector('[data-mall]').onchange = (e) => ids().forEach(c => { c.checked = e.target.checked; });
  const input = box.querySelector('[data-mtx]');
  const msg = box.querySelector('[data-mmsg]');
  const btn = box.querySelector('[data-mgo]');
  let busy = false;
  const go = async () => {
    if (busy) return;
    const title = input.value.trim();
    const picked = ids().filter(c => c.checked).map(c => Number(c.dataset.mid));
    if (!picked.length) { msg.style.color = '#dc2626'; msg.textContent = t('multiNone'); return; }
    if (!title) { input.focus(); return; }
    busy = true; btn.disabled = true;
    const date = multiAsgDate();
    let ok = 0, fail = 0;
    for (const staff_id of picked) {   // 한 명씩 — 같은 지시가 두 번 들어가지 않게 순서대로
      try {
        const r = await api('/assign', { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ staff_id, title, date, due_date: typeof apgDueOf === 'function' ? apgDueOf(box) : '' }) });
        if (r.ok) ok++; else fail++;
      } catch (e) { fail++; }
    }
    busy = false; btn.disabled = false;
    msg.style.color = fail ? '#dc2626' : '#16a34a';
    msg.textContent = t('multiSent', { n: ok }) + (fail ? ' · ' + t('multiFail', { n: fail }) : '');
    if (ok) { input.value = ''; setTimeout(render, 1200); }
  };
  btn.onclick = go;
  input.onkeydown = (e) => { if (e.key === 'Enter') go(); };
}

function openAssign(btn, staffId, name) {
  if (btn.nextElementSibling && btn.nextElementSibling.classList.contains('asgBox')) {
    btn.nextElementSibling.remove();
    const m = btn.parentElement.querySelector('.asgMsg'); if (m) m.remove();
    return;
  }
  btn.insertAdjacentHTML('afterend',
    `<div class="asgBox" style="flex-wrap:wrap"><input type="text" placeholder="${t('assignWhat')}">` +
    `<button data-go="1">${t('assignSend')}</button>` +
    `<textarea class="asgMemo" placeholder="${t('assignMemo')}" style="flex-basis:100%;min-height:70px;margin-top:6px;padding:8px;border:1px solid #2E2E2E;border-radius:8px;font-family:inherit;box-sizing:border-box"></textarea>${typeof apgDueInput === 'function' ? apgDueInput() : ''}</div><div class="asgMsg"></div>`);
  const box = btn.nextElementSibling;
  const msg = box.nextElementSibling;
  const input = box.querySelector('input');
  input.focus();
  const go = async () => {
    const title = input.value.trim();
    if (!title) return;
    const date = (state.period === 'month' && state.calDay) ? state.calDay : itemDateFor('today');
    const r = await api('/assign', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ staff_id: staffId, title, date, memo: (box.querySelector('.asgMemo') || {}).value || '', due_date: typeof apgDueOf === 'function' ? apgDueOf(box) : '' }) });
    if (r.ok) {
      const d = await r.json();
      msg.style.color = d.notified ? '#16a34a' : '#FBBF24';
      msg.textContent = d.notified ? t('assignOk') : t('assignOkNoTg');
      input.value = '';
      setTimeout(render, 900);
    } else { msg.style.color = '#dc2626'; msg.textContent = t('assignFail'); }
  };
  box.querySelector('[data-go]').onclick = go;
  input.onkeydown = (e) => { if (e.key === 'Enter') go(); };
}

// ---- 지난 기록 모아보기 (읽기 전용) ----
// 완료 체크를 하면 그 일은 오늘 목록에서 내려간다. 기록은 적은 날짜에 남아 있으니
// 한 달치를 날짜별로 되짚어 볼 곳이 필요하다. 고칠 일이 있으면 그 날짜의 '오늘' 탭에서 고친다.
async function renderHistory() {
  const el = $('#content');
  const month = state.calMonth || kst().slice(0, 7);
  const allMode = isAllMode() || (!state.isBoss && !!state.managerSite);   // 매니저는 맡은 직원 기록도 같이 본다
  const sid = allMode ? null : currentStaffId();
  const r = await api(`/history?month=${month}` + (sid ? `&staff_id=${sid}` : ''));
  if (r.status === 401) { location.reload(); return; }
  const d = r.ok ? await r.json() : { rows: [] };
  buildColorMap(d.people);                     // 사람 색을 달력 범례와 같게
  const [y, m] = month.split('-');
  el.innerHTML =
    `<div class="calbar"><button data-mv="-1">‹</button><span>${t('calTitle', { y, m: Number(m) })}</span><button data-mv="1">›</button></div>` +
    (historyCards(d.rows, allMode) || `<div class="empty">${t('scNone')}</div>`);
  el.querySelectorAll('[data-mv]').forEach(b => b.onclick = () => {
    state.calMonth = shiftMonth(month, Number(b.dataset.mv));
    render();
  });
  // 대표: ✓/○ 를 눌러 완료 바꾸기, ×를 두 번 눌러 지우기
  el.querySelectorAll('[data-hdone]').forEach(b => b.onclick = async () => {
    const r = await patch(b.dataset.hdone, { done: b.dataset.to === '1' });
    if (!r || r.ok !== false) { flashSaved(); render(); }
  });
  el.querySelectorAll('[data-hdel]').forEach(b => b.onclick = async () => {
    if (!b.classList.contains('ask')) {
      b.classList.add('ask'); b.textContent = t('delAsk');
      setTimeout(() => { if (b.isConnected) { b.classList.remove('ask'); b.textContent = '×'; } }, 3000);
      return;
    }
    const r = await api(`/items/${b.dataset.hdel}`, { method: 'DELETE' });
    if (r.ok) { flashSaved(); render(); }
  });
}

function historyCards(rows, allMode) {
  return (rows || []).map(row => {
    const [y, m, d] = row.date.split('-').map(Number);
    const w = t('dow' + new Date(Date.UTC(y, m - 1, d)).getUTCDay());
    const head = `${t('dayFmt', { m, d, w })}<span class="cnt">${t('doneCount', { done: row.done, total: row.total })}</span>`;
    const list = (row.items || []).map(i => {
      // 전체 보기일 때만 이름을 붙인다 (한 사람만 볼 때는 같은 이름이 줄마다 반복될 뿐)
      const who = allMode ? `<span class="ev ${colorClass(i.staff_id)}">${escapeHtml(i.name || '')}</span>` : '';
      // 대표: 전부 / 매니저: 맡은 직원 줄 (완료 바꾸기, 체크리스트·지시 줄 지우기)
      const mine = !state.isBoss && i.staff_id === state.staffId;
      const edit = state.isBoss || (!!state.managerSite && !mine);
      const canDel = state.isBoss || (edit && (i.tpl_key || i.from_boss));
      const mk = edit
        ? `<button class="mk hchk" data-hdone="${i.id}" data-to="${i.done ? 0 : 1}" title="${t('histToggle')}">${i.done ? '✓' : '○'}</button>`
        : `<span class="mk">${i.done ? '✓' : '○'}</span>`;
      return `<div class="ov ${i.done ? 'done' : 'undone'}${i.from_boss ? ' boss' : ''}">${mk}` +
        `<span class="tx">${who}${i.tpl_key ? `<span class="tag tpl">📋</span>` : ''}${i.from_boss ? `<span class="tag">${t('boss1')}</span>` : ''}${escapeHtml((i.tpl_key ? tplText(i) : i.title) || t('noTitle'))}` +
        (i.memo ? ` <span class="m">· ${escapeHtml(i.memo)}</span>` : '') + `</span>` +
        (canDel ? `<button class="ovdel" data-hdel="${i.id}">×</button>` : '') + `</div>`;
    }).join('');
    return `<div class="card"><h3>${head}</h3>${list}</div>`;
  }).join('');
}

// ---- 직원 종합 현황 ----
async function renderScore() {
  const el = $('#content');
  if (!state.isBoss && !state.managerSite) { el.innerHTML = `<div class="empty">${t('noEntry')}</div>`; return; }
  if (state.scWho && typeof renderStaffAll === 'function') return renderStaffAll();   // 직원을 눌렀을 때 (staffall.js)
  const month = (state.calMonth || kst().slice(0, 7));
  const r = await api(`/scorecard?month=${month}`);
  if (r.status === 401) { location.reload(); return; }
  if (!r.ok) { el.innerHTML = `<div class="empty">${t('scNone')}</div>`; return; }
  const d = await r.json();

  const hh = (m) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
  const cards = d.rows.map(x => {
    const rate = x.taskRate;
    const color = rate == null ? '#4B4B4B' : (rate >= 80 ? '#22c55e' : rate >= 50 ? '#f59e0b' : '#ef4444');
    const empty = !x.tasks && !x.workDays && !x.assigned;
    return `<div class="sc" data-scwho="${x.staff_id}" role="button" tabindex="0" style="cursor:pointer">
      <h4><span class="ev c${colorOf(x.staff_id)}" style="padding:2px 8px">${escapeHtml(x.name)}</span>` +
      (rate == null ? '' : `<span class="rate" style="color:${color}">${rate}%</span>`) + `</h4>` +
      (empty ? `<div class="empty">${t('scNone')}</div>` : `<div class="grid">
        <div><div class="k">${t('scReport')}</div><div class="v">${x.reportDays}<small>일</small></div></div>
        <div><div class="k">${t('scTask')}</div><div class="v">${x.tasksDone}<small>/${x.tasks}</small></div></div>
        <div><div class="k">${t('scAsg')}</div><div class="v">${x.assignedDone}<small>/${x.assigned}</small></div></div>
        <div><div class="k">${t('scWork')}</div><div class="v">${x.workDays}<small>일 ${hh(x.workMinutes)}</small></div></div>
      </div>
      <div class="bar"><i style="width:${rate || 0}%;background:${color}"></i></div>` +
      (x.late ? `<div class="k warn" style="margin-top:6px">${t('scLate')} ${x.late}회</div>` : '')) +
      `<div style="margin-top:8px;text-align:right;font-size:13px;color:#F0CD75">${LANG === 'mn' ? 'Хийсэн бүгдийг харах' : '한 일 모두 보기'} ›</div></div>`;
  }).join('');

  const [y, m] = month.split('-');
  el.innerHTML =
    `<div class="calbar"><button data-mv="-1">‹</button><span>${t('scTitle', { m: Number(m) })}</span><button data-mv="1">›</button></div>` +
    (cards || `<div class="empty">${t('noStaff')}</div>`) +
    (state.isBoss ? `<div class="attbar"><a class="go" style="text-decoration:none;padding:8px 10px;border-radius:8px" href="${API}/scorecard/export?month=${month}">${t('scExport')}</a></div>` : '');

  el.querySelectorAll('[data-scwho]').forEach(b => {
    b.onclick = async () => { state.scTop = window.scrollY; state.scWho = Number(b.dataset.scwho); state.scShow = 'done'; await render(); window.scrollTo(0, 0); };
    b.onkeydown = (e) => { if (e.key === 'Enter') b.onclick(); };
  });

  el.querySelectorAll('[data-mv]').forEach(b => b.onclick = () => {
    state.calMonth = shiftMonth(month, Number(b.dataset.mv));
    render();
  });
}

// ---- 근태 ----
const AT = '/attendance';
function hhmm(mins) { return mins == null ? '' : `${Math.floor(mins / 60)}:${String(mins % 60).padStart(2, '0')}`; }

function getPos() {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 });
  });
}

async function punch(kind) {
  const msg = $('#attMsg');
  msg.textContent = '…';
  const pos = await getPos();
  const r = await api(`${AT}/${kind}`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(pos || {}) });
  if (r.ok) { msg.style.color = '#78EDA3'; msg.textContent = t('attDone'); render(); return; }
  const d = await r.json().catch(() => ({}));
  msg.style.color = '#dc2626';
  if (d.error === 'out_of_range') msg.textContent = t('attFar', { d: d.distance_m, r: d.radius_m });
  else if (d.error === 'location_required') msg.textContent = t('attGpsFail');
  else msg.textContent = t('alarmFailed');
}

async function renderAttendance() {
  const el = $('#content');
  const [tRes, mRes] = await Promise.all([api(`${AT}/today`), api(`${AT}/month`)]);
  if (tRes.status === 401) { location.reload(); return; }
  const today = await tRes.json();
  const month = mRes.ok ? await mRes.json() : { rows: [] };
  const boss = isAllMode();

  let html = '';
  if (!state.isBoss) {
    const me = today.rows[0] || {};
    html += `<div class="punch">
      <button class="in" id="pIn" ${me.check_in ? 'disabled' : ''}>${t('attIn')}</button>
      <button class="out" id="pOut" ${(!me.check_in || me.check_out) ? 'disabled' : ''}>${t('attOut')}</button>
    </div><div id="attMsg" style="font-size:13px;min-height:18px"></div>`;
    html += `<div class="attrow"><span class="nm">${t('attToday')}</span>` +
      `<span class="tm">${me.check_in || '—'} ~ ${me.check_out || '—'}</span>` +
      `<span class="rt">${me.minutes != null ? hhmm(me.minutes) : (me.check_in ? t('attWorking') : t('attNone'))}</span>` +
      (me.late ? `<span class="lt">${t('attLate')}</span>` : '') + `</div>`;
    const mine = month.rows[0];
    if (mine) html += `<div class="hint">${t('attMonth')} · ${t('attSummary', { days: mine.days, hours: hhmm(mine.minutes), late: mine.late })}</div>`;
    el.innerHTML = html;
    $('#pIn').onclick = () => punch('in');
    $('#pOut').onclick = () => punch('out');
    return;
  }

  // 사장님 화면
  const done = today.rows.filter(r => r.check_in).length;
  html += `<div class="dayhead">${t('attToday')} ${today.date.slice(5)} — ${done}/${today.rows.length}</div>`;
  html += today.rows.map(r => {
    if (!r.check_in) return `<div class="attrow none"><span class="nm">${escapeHtml(r.name)}</span>` +
      `<span class="tm">${t('attNone')}</span>` +
      `<span class="rt"><button class="go" data-mark="${r.staff_id}" style="padding:4px 8px;border:0;border-radius:6px;background:#D6AA45;color:#0C0C0C;cursor:pointer">${t('attMark')}</button></span></div>`;
    return `<div class="attrow"><span class="nm">${escapeHtml(r.name)}</span>` +
      `<span class="tm">${r.check_in} ~ ${r.check_out || '—'}</span>` +
      (r.late ? `<span class="lt">${t('attLate')}</span>` : '') +
      `<span class="rt">${r.minutes != null ? hhmm(r.minutes) : t('attWorking')}</span></div>`;
  }).join('');

  html += `<div class="dayhead">${t('attMonth')} (${month.month || ''})</div>`;
  html += month.rows.map(r => `<div class="attrow"><span class="nm">${escapeHtml(r.name)}</span>` +
    `<span class="tm">${t('attSummary', { days: r.days, hours: hhmm(r.minutes), late: r.late })}</span></div>`).join('');

  html += `<div class="attbar">
    <a class="go" style="text-decoration:none;padding:8px 10px;border-radius:8px" href="${API}${AT}/export?month=${month.month || ''}">${t('attExport')}</a>
    <span>${t('attStart')}</span><input id="attStart" type="time" value="${today.work_start || '09:00'}" style="width:110px">
    <button class="go" id="attCfg">${t('alarmSave')}</button>
    <span id="attMsg" style="font-size:13px"></span>
  </div>`;
  html += `<div class="attbar"><span>${t('attPlace')}</span><span id="placeInfo" class="hint"></span>
    <span>${t('attRadius')}</span><input id="attRad" type="number" min="5" max="2000" step="5" value="30" style="width:80px">
    <button class="go" id="placeSet">${t('attSetHere')}</button></div>`;

  el.innerHTML = html;
  el.querySelectorAll('[data-mark]').forEach(b => b.onclick = async () => {
    await api(`${AT}/mark`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ staff_id: Number(b.dataset.mark) }) });
    render();
  });
  $('#attCfg').onclick = async () => {
    const r = await api(`${AT}/config`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ work_start: $('#attStart').value }) });
    $('#attMsg').textContent = r.ok ? t('attSaved') : t('alarmFailed');
    if (r.ok) render();
  };
  const pr = await api(`${AT}/place`);
  const places = pr.ok ? await pr.json() : [];
  $('#placeInfo').textContent = places.length
    ? places.map(p => `${p.name} ${p.radius_m}m`).join(', ') : t('attNoPlace');
  if (places.length) $('#attRad').value = places[0].radius_m;
  $('#placeSet').onclick = async () => {
    const info = $('#placeInfo');
    info.textContent = '…';
    const pos = await getPos();
    if (!pos) { info.textContent = t('attGpsFail'); return; }
    const rad = Math.max(5, Math.min(2000, Number($('#attRad').value) || 30));
    const r = await api(`${AT}/place`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '휘트니스', lat: pos.lat, lng: pos.lng, radius_m: rad }) });
    info.textContent = r.ok ? `휘트니스 ${rad}m (±${Math.round(pos.acc)}m)` : t('alarmFailed');
  };
}

// ---- 월간 달력 ----
const DOW = [0, 1, 2, 3, 4, 5, 6];   // 요일 이름은 사전에서 (dow0..dow6)
function shiftMonth(ym, delta) {
  let [y, m] = ym.split('-').map(Number);
  m += delta;
  while (m < 1) { m += 12; y--; }
  while (m > 12) { m -= 12; y++; }
  return y + '-' + String(m).padStart(2, '0');
}
function daysInMonth(ym) {
  const [y, m] = ym.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}
function firstDow(ym) {
  const [y, m] = ym.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
}
function isAllMode() { return state.isBoss && state.targetStaff === ALL; }

// 직원은 지난 날짜를 못 고친다 (서버에서도 막혀 있고, 화면에서도 미리 잠근다)
function viewLocked() {
  if (state.isBoss) return false;
  if (!CHECK_PERIODS.includes(state.period)) return false;
  return itemDateFor(state.period) < kst(0);
}

// 사람마다 고정된 색을 준다 (직원 목록 순서 기준 — 매번 같은 색)
let COLOR_MAP = {};
function colorOf(staffId) {
  if (staffId == null) return 4;
  return COLOR_MAP[staffId] != null ? COLOR_MAP[staffId] : 4;
}
// 직원 목록에 없는 사람(=사장님)은 직원 6색과 겹치지 않는 자기 색을 쓴다
function colorClass(staffId) {
  return COLOR_MAP[staffId] != null ? 'c' + COLOR_MAP[staffId] : 'cboss';
}
function buildColorMap(people) {
  COLOR_MAP = {};
  (people || []).forEach((p, i) => { COLOR_MAP[p.id] = i % 6; });
}

async function renderMonth() {
  if (!state.calMonth) state.calMonth = kst().slice(0, 7);
  const ym = state.calMonth;
  const allMode = isAllMode();
  const sid = allMode ? null : (state.isBoss ? state.targetStaff : null);
  const r = await api(`/calendar?month=${ym}` + (sid ? `&staff_id=${sid}` : ''));
  if (r.status === 401) { location.reload(); return; }
  const cal = await r.json();
  buildColorMap(cal.people);
  const days = cal.days || {};
  const today = kst();
  const [yy, mm] = ym.split('-');

  let grid = DOW.map(d => `<div class="dow">${t('dow' + d)}</div>`).join('');
  const lead = firstDow(ym);
  for (let i = 0; i < lead; i++) grid += `<div class="cell blank"></div>`;
  for (let d = 1; d <= daysInMonth(ym); d++) {
    const date = `${ym}-${String(d).padStart(2, '0')}`;
    const info = days[date];
    const cls = ['cell'];
    if ((lead + d - 1) % 7 === 0) cls.push('sun');
    if (date === today) cls.push('today');
    if (date === state.calDay) cls.push('sel');
    let badge = '', noteCls = '';
    if (info) {
      const notes = info.notes || 0;
      if (allMode) {
        badge = `${info.staff}/${cal.staffTotal}`;
        cls.push(info.staff >= cal.staffTotal ? 'full' : 'has');
      } else if (info.total > 0) {
        badge = `${info.done}/${info.total}`;
        cls.push(info.done >= info.total ? 'full' : 'has');
      }
      if (notes) {                    // 글에서 찾아낸 일정은 항상 '·N' 으로 함께 보인다
        badge = badge ? badge + ' ·' + notes : '·' + notes;
        if (!badge.includes('/')) noteCls = ' note';
        cls.push('has');
      }
    }
    // 숫자 배지 대신 실제 글을 보여준다 (칸이 좁으니 2줄까지, 나머지는 +N)
    const texts = (info && info.texts) || [];
    const shown = texts.slice(0, 2).map(x => {
      const cls = ['ev', 'c' + colorOf(x.s)];
      if (x.note) cls.push('note');
      if (x.done) cls.push('done');
      return `<span class="${cls.join(' ')}">${escapeHtml(x.t)}</span>`;
    }).join('');
    const rest = (info ? (info.total + info.notes) : 0) - texts.slice(0, 2).length;
    const more = rest > 0 ? `<span class="more">+${rest}</span>` : '';
    grid += `<div class="${cls.join(' ')}" data-d="${date}">` +
            `<span class="dnum">${d}</span>${shown}${more}` +
            (allMode && badge ? `<span class="badge${noteCls}">${badge}</span>` : '') + `</div>`;
  }

  // 현황판 모드에는 '내 월간 메모'라는 게 없으므로 메모 칸을 띄우지 않는다
  const memoBlock = allMode ? '' :
    `<div class="dayhead">${t('freeHint_month')}</div><div id="monthMemo"></div>`;

  const legend = allMode && cal.people?.length
    ? `<div class="legend">` + cal.people.map(p =>
        `<span class="ev c${colorOf(p.id)}">${escapeHtml(p.name)}</span>`).join('') + `</div>`
    : '';

  $('#content').innerHTML =
    `<div class="calbar"><button data-mv="-1">‹</button><span>${t('calTitle', { y: yy, m: Number(mm) })}</span><button data-mv="1">›</button></div>` +
    `<div class="cal">${grid}</div>${legend}<div id="dayView"></div>` + memoBlock;

  $('#content').querySelectorAll('[data-mv]').forEach(b => b.onclick = () => {
    state.calMonth = shiftMonth(state.calMonth, Number(b.dataset.mv));
    state.calDay = null;
    render();
  });
  $('#content').querySelectorAll('.cell[data-d]').forEach(c => c.onclick = () => {
    state.calDay = (state.calDay === c.dataset.d) ? null : c.dataset.d;
    render();
  });

  if (!allMode) await renderMonthMemo(ym);
  if (state.calDay) await renderDay(state.calDay);
}

// 달력 아래 월간 메모 — 주간·연간과 같게: 적고 「저장」 → 칸은 비우고 아래 「저장된 것」 목록에 쌓인다 (2026-12-07 대표 요청)
//   저장 = report_items 한 줄 (period='month', item_date=보고 있는 달 1일). 예전 한 칸짜리 메모도 목록에 같이 나온다.
async function renderMonthMemo(ym) {
  const box = $('#monthMemo');
  if (!box) return;
  const sid = state.isBoss ? state.targetStaff : null;
  const r = await api(`/items?period=month&date=${ym}-01` + (sid ? `&staff_id=${sid}` : '')).catch(() => null);
  if (!r || !r.ok) { box.innerHTML = `<div class="m">${t('svErrNet')}</div>`; return; }
  const saved = (await r.json()).filter(i => String(i.memo || i.title || '').trim()).sort((a, b) => b.id - a.id);
  const dk = `freeDraft|${state.isBoss ? (state.targetStaff || 'me') : 'me'}|month|${ym}-01`;
  box.innerHTML = `<textarea class="free" id="freeMemo" data-date="${ym}-01" style="min-height:120px" placeholder="${t('freeWrite')}">${escapeHtml(localStorage.getItem(dk) || '')}</textarea>
    <button class="add" id="freeSave" style="margin-top:8px">💾 ${t('freeSave')}</button>
    <div id="freeMsg" class="m" style="margin-top:6px;font-size:14px">${state.freeFlash ? '✅ ' + escapeHtml(state.freeFlash) : ''}</div>
    <div class="card" style="margin-top:12px"><h3>📋 ${t('freeSavedList')} <span class="cnt">${saved.length}</span></h3>` +
    (saved.length ? saved.map(i => `<div class="ma"><div class="mabody"><div class="m">${escapeHtml(String(i.updated_at || i.created_at || '').slice(5, 16).replace('-', '/'))}</div>` +
      `<div style="white-space:pre-wrap;word-break:break-word;font-size:15px;line-height:1.5">${escapeHtml([i.title, i.memo].filter(x => String(x || '').trim()).join(String.fromCharCode(10)))}</div></div>` +
      `<button class="mk" data-freedel="${i.id}" title="${t('freeDelHint')}">×</button></div>`).join('')
      : `<div class="m">${t('freeNone')}</div>`) + `</div>`;
  state.freeFlash = null;
  const fm = $('#freeMemo');
  fm.oninput = () => { localStorage.setItem(dk, fm.value); $('#freeMsg').textContent = fm.value.trim() ? '✏️ ' + t('freeDirty') : ''; };
  // 저장은 주간·연간과 같은 saveFree — 저장되면 render()로 달력·목록을 다시 그린다. 임시글은 이 달 키로 지운다.
  $('#freeSave').onclick = async () => {
    state.freeFlash = null;
    await saveFree({ target: fm });
    if (state.freeFlash) localStorage.removeItem(dk);   // saveFree는 성공했을 때만 freeFlash를 채운다
  };
  box.querySelectorAll('[data-freedel]').forEach(b => b.onclick = async () => {
    if (b.dataset.arm !== '1') { b.dataset.arm = '1'; b.textContent = t('freeDelAgain'); setTimeout(() => { b.dataset.arm = ''; b.textContent = '×'; }, 3000); return; }
    const res = await api(`/items/${b.dataset.freedel}`, { method: 'DELETE' }).catch(() => null);
    if (!res || !res.ok) { $('#freeMsg').textContent = '❌ ' + t('svErrNet'); return; }
    renderMonthMemo(ym);
  });
}

// 날짜를 누르면 그날 업무가 달력 아래에 읽기 전용으로 펼쳐진다
async function renderDay(date) {
  const box = $('#dayView');
  if (!box) return;
  const label = `<div class="dayhead">${t('dayLabel', { d: Number(date.slice(8)) })}</div>`;
  const sid = (!isAllMode() && state.isBoss) ? state.targetStaff : null;
  const r = await api(`/day?date=${date}` + (sid ? `&staff_id=${sid}` : ''));
  const rows = r.ok ? await r.json() : [];
  const html = rows.map(row => {
    const items = row.items || [], mentions = row.mentions || [];
    if (!items.length && !mentions.length) return '';
    const done = items.filter(i => i.done).length;
    const head = items.length ? `<span class="cnt">${t('doneCount', { done, total: items.length })}</span>` : '';
    const list = items.map(i =>
      `<div class="ov ${i.done ? 'done' : 'undone'}${i.from_boss ? ' boss' : ''}"><span class="mk">${i.done ? '✓' : '○'}</span>` +
      `<span class="tx">${i.tpl_key ? `<span class="tag tpl">📋</span>` : ''}${i.from_boss ? `<span class="tag">${t('boss1')}</span>` : ''}${escapeHtml((i.tpl_key ? tplText(i) : i.title) || t('noTitle'))}` +
      (i.memo ? ` <span class="m">· ${escapeHtml(i.memo)}</span>` : '') + `</span>` +
      ((state.isBoss && i.from_boss) ? `<button class="ovdel" data-del="${i.id}">×</button>` : '') + `</div>`).join('');
    const notes = mentions.map(m =>
      `<div class="mention"><span class="from">${t('fromTab', { tab: t(m.period) })}</span>` +
      escapeHtml([m.title, m.memo].filter(Boolean).join(' · ')) + `</div>`).join('');
    const asg = (state.isBoss && row.staff_id !== state.myId)
      ? `<button class="asgBtn" data-asg="${row.staff_id}" data-name="${escapeHtml(row.name)}">${t('assign')}</button>` : '';
    return `<div class="card"><h3>${escapeHtml(row.name)}${head}</h3>${list}${notes}${asg}</div>`;
  }).join('');
  box.innerHTML = label + (html || `<div class="empty">${t('noEntry')}</div>`);
  bindAssign(box);
}

// ---- 매니저 일일 보고 ----
// 숫자 칸: 센터만 코트 가동률. POS 차이는 음수도 된다.
const REP_NUM = ['planned', 'headcount', 'cash', 'card', 'transfer', 'expense', 'balance', 'target', 'pos_diff', 'new_members', 'renewals', 'churn', 'complaints', 'court_util'];
const REP_TEXT = ['absent', 'main_work', 'task_result', 'progress', 'issues', 'solved', 'repair', 'missing', 'tomorrow', 'purchase', 'decision', 'note'];
const SITE_KEY = { '피트니스': 'siteFit', '센터': 'siteCen' };
function repNums(site) { return REP_NUM.filter(k => k !== 'court_util' || site === '센터'); }
function money(n) { return n == null ? '-' : Number(n).toLocaleString('ko-KR') + '₮'; }
// 단위 표시 — 몽골어 화면이면 몽골어로 (값·계산은 그대로, 2026-12-10)
const UNIT_MN = { '곳': 'компани', '명': 'хүн', '팀': 'баг', '회': 'удаа', '건': 'тохиолдол', '시간': 'цаг', '개': 'ширхэг', '일': 'өдөр' };
function uL(u) { return (LANG === 'mn' && UNIT_MN[u]) ? UNIT_MN[u] : u; }
function fmtNum(v) { return (v === '' || v == null) ? '' : Number(v).toLocaleString('ko-KR'); }
function repDayBar(date) {
  const [y, m, d] = date.split('-').map(Number);
  const w = t('dow' + new Date(Date.UTC(y, m - 1, d)).getUTCDay());
  const past = state.repOffset !== 0;
  return `<div class="daybar${past ? ' past' : ''}"><button data-rday="-1">‹</button><span>${t('dayFmt', { m, d, w })}</span>` +
    `<button data-rday="1">›</button>` + (past ? `<button class="back" data-rday="0">${t('goToday')}</button>` : '') + `</div>`;
}
function repChecklist(c) {
  if (!c || !c.people.length) return `<div class="chk">📋 ${t('repChk')}: ${t('repNoStaff')}</div>`;
  const who = c.people.map(p => {
    const low = p.total && p.done < p.total;
    return `<span class="${low ? 'low' : ''}">${escapeHtml(p.name)} ${p.done}/${p.total}</span>`;
  }).join(' · ');
  // 오픈(출근 대비 분)·마감 인증 사진
  const pics = c.people.filter(p => 'open_at' in p).map(p => {
    const open = p.open_at
      ? `<span class="pbad ${p.open_ok === false ? 'late' : p.open_ok ? 'ok' : 'warn'}">${t('repOpen')} ${p.open_at}${p.open_min != null ? ` (${t('repAfterIn', { m: p.open_min })})` : ''}</span>`
      : `<span class="pbad warn">${t('repOpen')} ${t('repNoPhoto')}</span>`;
    const close = p.close_at ? `<span class="pbad ok">${t('repClose')} ${p.close_at}</span>` : `<span class="pbad warn">${t('repClose')} ${t('repNoPhoto')}</span>`;
    return `<div class="ppl"><b>${escapeHtml(p.name)}</b>${p.check_in ? ` <span class="m">${t('repIn')} ${p.check_in}</span>` : ''} ${open} ${close}<div class="thumbs">${photoThumbs(p.photos)}</div></div>`;
  }).join('');
  return `<div class="chk">📋 ${t('repChk')} <b>${c.done}/${c.total}</b><br>${who}${pics ? `<div class="pics"><b>📷 ${t('repPhotos')}</b>${pics}</div>` : ''}</div>`;
}
// 오늘 요일 관리 과제 (업무표 '매니저 업무')
function repTasks(tasks) {
  if (!tasks || !tasks.length) return '';
  return `<div class="mtask"><b>🎯 ${t('repTodayTask')}</b>` + tasks.map(x =>
    `<div>${escapeHtml(LANG === 'mn' ? x.mn : x.ko)}${x.out ? ` <span class="m">→ ${escapeHtml(x.out)}</span>` : ''}${exBtn(x.ex)}</div>`).join('') + `</div>`;
}
function repSummary(r) {
  if (!r) return '';
  return `<div class="sum"><span>${t('repSales')} <b>${money(r.sales)}</b></span>` +
    (r.rate != null ? `<span>${t('repRate')} <b>${r.rate}%</b></span>` : '') +
    (r.pos_diff != null ? `<span>${t('rep_pos_diff')} <b class="${r.pos_diff ? 'neg' : ''}">${fmtNum(r.pos_diff)}</b></span>` : '') +
    `<span>${t('repSettle')} ${r.settle_ok ? '✓' : '✗'}</span></div>`;
}
// 대표가 추가한 일일보고 항목 — 매니저는 입력, 나머지는 보기
function repFieldsHtml(fields, edit) {
  if (!fields || !fields.length) return '';
  if (edit) return `<div class="grid">` + fields.map(f => f.kind === 'text'
    ? `<label class="full">${escapeHtml(f.name)}<textarea data-dk="${escapeHtml(f.key)}">${escapeHtml(String(f.value ?? ''))}</textarea></label>`
    : `<label>${escapeHtml(f.name)}${f.unit ? ` (${escapeHtml(uL(f.unit))})` : ''}<input inputmode="numeric" data-dk="${escapeHtml(f.key)}" value="${escapeHtml(fmtNum(f.value ?? ''))}"></label>`).join('') + `</div>`;
  const shown = fields.filter(f => f.value != null && f.value !== '');
  if (!shown.length) return '';
  return shown.map(f => `<div class="kv"><span>📌 ${escapeHtml(f.name)}</span>${escapeHtml(f.kind === 'text' ? f.value : fmtNum(f.value) + (f.unit ? ' ' + uL(f.unit) : ''))}</div>`).join('');
}
// 대표: 사업장별 일일보고 설정 (기본 하루 목표 · 항목 추가/빼기)
function repCfgHtml(s) {
  if (!canAddKpi()) return '';
  const st = 'width:100%;padding:8px;border:1px solid #d1d5db;border-radius:8px;box-sizing:border-box;font-family:inherit';
  const list = (s.fields || []).map(f => `<div class="ov"><span class="tx">📌 ${escapeHtml(f.name)}${f.unit ? ` <span class="m">(${escapeHtml(uL(f.unit))})</span>` : ''} <span class="tag">${t(f.kind === 'text' ? 'dKindText' : 'dKindNum')}</span> ` +
    (canDelKpi(f) ? `<button data-dfdel="${f.id}" style="border:1px solid #602020;background:#171717;color:#dc2626;border-radius:6px;padding:1px 8px;font-size:12px">${t('mkDel')}</button>` : `<span class="m">🔒 ${t('bossAdded')}</span>`) + krqBtnHtml('field', f.id, f) + `</span></div>`).join('');
  return `<details class="dcfg" style="margin-top:12px"><summary style="cursor:pointer;font-weight:600;color:#F0CD75">${t('dCfgTitle')}</summary>` +
    (state.isBoss ? `<label style="display:block;margin-top:8px">${t('dDefTarget')}<input data-ddef="${escapeHtml(s.site)}" inputmode="numeric" value="${escapeHtml(fmtNum(s.def_target ?? ''))}" style="${st}"></label>` : '') +
    `<div style="margin-top:10px"><b>${t('dFields')}</b>${list || ` <span class="m">-</span>`}</div>` +
    `<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px">` +
    `<label style="grid-column:1/-1">${t('dFieldName')}<input data-dfa="name" maxlength="40" style="${st}"></label>` +
    `<label>${t('mkUnit')}<input data-dfa="unit" maxlength="10" placeholder="₮ / 명 / 건" style="${st}"></label>` +
    `<label>${t('dFieldKind')}<select data-dfa="kind" style="${st}"><option value="num">${t('dKindNum')}</option><option value="text">${t('dKindText')}</option></select></label>` +
    `</div><button class="save" data-dfadd="${escapeHtml(s.site)}">${t('mkAddBtn')}</button><span class="m dfMsg"></span></details>`;
}
// 간단한 일일보고 — 칸 5개: 오늘 한 일 · 매출(현금·카드·계좌) · 신규 · 문제·필요한 것 · 내일 할 일 (나머지 칸은 숨김, 값은 그대로 남음)
function repForm(site, r, date, extra) {
  extra = extra || {};
  const v = () => '';   // 적는 칸은 늘 비어 있다 — 저장한 것은 아래 「저장된 것」에 쌓인다 (2026-12-07)
  const num = k => `<label>${t('rep_' + k)}<input inputmode="numeric" data-k="${k}" value="${escapeHtml(fmtNum(v(k)))}"></label>`;
  const txt = (k, n, ph) => `<label class="full"><b>${n}. ${t('repS_' + k)}</b><textarea data-k="${k}" placeholder="${t(ph)}" style="min-height:${k === 'main_work' ? 140 : 70}px">${escapeHtml(String(v(k)))}</textarea></label>`;
  return `<div class="grid simple">` + txt('main_work', 1, 'repS_main_ph') +
    `<div class="full"><b>2. ${t('repS_sales')}</b></div>${['cash', 'card', 'transfer'].map(num).join('')}` +
    `<label><b>3. ${t('repS_new')}</b><input inputmode="numeric" data-k="new_members" value="${escapeHtml(fmtNum(v('new_members')))}"></label>` +
    txt('issues', 4, 'repS_issues_ph') + txt('tomorrow', 5, 'repS_tom_ph') + `</div>` + repFieldsHtml((extra.fields || []).map(f => ({ ...f, value: null })), true) +
    (r && r.gm_comment ? `<div class="kv"><span>${t('repGmComment')}</span>${escapeHtml(r.gm_comment)}</div>` : '') +
    (r && r.boss_comment ? `<div class="kv"><span>${t('repBossComment')}</span>${escapeHtml(r.boss_comment)}</div>` : '') +
    `<button class="save" data-save="${escapeHtml(site)}" data-date="${date}">💾 ${r ? t('repAppendSave') : t('repSubmit')}</button>` +
    `<div class="hint repMsg">${state.repFlash && state.repFlashSite === site ? '✅ ' + escapeHtml(state.repFlash) : ''}</div>` +
    (state.isBoss && r ? bossBox('d', site, r) : '') + repLogHtml(r, extra);
}
// 저장된 것 — 저장할 때마다 한 건 (최신이 위). 맨 위에 그날 합계(매출·신규).
function repLogHtml(r, extra) {
  const log = (extra && extra.log) || [];
  const fname = Object.fromEntries(((extra && extra.fields) || []).map(f => [f.key, f]));
  const MAIN = ['main_work', 'issues', 'tomorrow'];
  const label = k => fname[k] ? fname[k].name : t(MAIN.includes(k) ? 'repS_' + k : 'rep_' + k);
  const val = (k, v) => typeof v === 'number' ? (['cash', 'card', 'transfer', 'expense', 'balance'].includes(k) ? money(v) : fmtNum(v) + (fname[k] && fname[k].unit ? ' ' + uL(fname[k].unit) : '')) : v;
  const total = r ? `<div class="sum"><span>${t('repS_sales')} <b>${money(r.sales)}</b></span><span>${t('repS_new')} <b>${r.new_members ?? '-'}</b></span></div>` : '';
  const rows = log.map(l => `<div class="ma"><div class="mabody"><div class="m">${escapeHtml(l.at)}${l.by ? ' · ' + escapeHtml(l.by) : ''}</div>` +
    Object.entries(l.data || {}).map(([k, v]) => `<div style="margin-top:3px"><b>${escapeHtml(label(k))}</b> <span style="white-space:pre-wrap;word-break:break-word">${escapeHtml(String(val(k, v)))}</span></div>`).join('') +
    (typeof rplBlock === 'function' ? rplBlock('site', l.id, l.replies) : '') +   // 글마다 답글 (reply.js, 2026-12-16)
    `</div></div>`).join('');
  // 예전 방식으로 올린 보고(기록 없음)는 그날 보고 내용을 한 건으로 보여 준다
  const legacy = (!log.length && r) ? `<div class="ma"><div class="mabody"><div class="m">${escapeHtml(String(r.updated_at || r.submitted_at || '').slice(11, 16))}${r.by ? ' · ' + escapeHtml(r.by) : ''}</div>` +
    MAIN.filter(k => r[k]).map(k => `<div style="margin-top:3px"><b>${escapeHtml(label(k))}</b> <span style="white-space:pre-wrap;word-break:break-word">${escapeHtml(r[k])}</span></div>`).join('') + `</div></div>` : '';
  return `<div class="card" style="margin-top:12px"><h3>📋 ${t('freeSavedList')} <span class="cnt">${log.length || (r ? 1 : 0)}</span></h3>` +
    `<div class="m" style="margin-bottom:6px">${t('repAppendHint')}</div>` + total + (rows || legacy || `<div class="m">${t('freeNone')}</div>`) + `</div>`;
}
function repFormFull(site, r, date, extra) {
  extra = extra || {};
  const v = k => (r && r[k] != null) ? r[k] : (k === 'target' && extra.def_target != null ? extra.def_target : '');
  const num = k => `<label>${t('rep_' + k)}<input inputmode="${k === 'pos_diff' || k === 'balance' ? 'text' : 'numeric'}" data-k="${k}" value="${escapeHtml(fmtNum(v(k)))}"></label>`;
  const txt = k => `<label class="full">${t('rep_' + k)}<textarea data-k="${k}">${escapeHtml(String(v(k)))}</textarea></label>`;
  return `<div class="grid">${repNums(site).map(num).join('')}${REP_TEXT.map(txt).join('')}</div>` + repFieldsHtml(extra.fields, true) +
    `<label class="ok"><input type="checkbox" data-k="settle_ok" ${r && r.settle_ok ? 'checked' : ''}>${t('repSettleQ')}</label>` +
    (r && r.gm_comment ? `<div class="kv"><span>${t('repGmComment')}</span>${escapeHtml(r.gm_comment)}</div>` : '') +
    (r && r.boss_comment ? `<div class="kv"><span>${t('repBossComment')}</span>${escapeHtml(r.boss_comment)}</div>` : '') +
    `<button class="save" data-save="${escapeHtml(site)}" data-date="${date}">${r ? t('repUpdate') : t('repSubmit')}</button>` +
    `<div class="hint repMsg"></div>`;
}
// 보고 사진 — 매니저는 올리기·지우기, 나머지는 보기만 (없어도 제출된다)
const REP_PHOTO_MAX = 5;
function repPhotoBlock(site, list, edit) {
  list = list || [];
  if (!edit && !list.length) return '';
  const thumbs = list.map(p => `<span style="position:relative;display:inline-block">` +
    `<a class="thumb" href="${API}/daily/photo/${p.id}" target="_blank" rel="noopener"><img src="${API}/daily/photo/${p.id}" loading="lazy" alt=""><span>${escapeHtml(p.at)}</span></a>` +
    (edit ? `<button data-dph="${p.id}" style="position:absolute;top:-6px;right:-6px;width:22px;height:22px;border-radius:50%;border:0;background:#dc2626;color:#fff;font-size:13px;line-height:22px;padding:0">×</button>` : '') +
    `</span>`).join('');
  const add = (edit && list.length < REP_PHOTO_MAX)
    ? `<label class="cam opt">${t('repPhotoAdd', { n: REP_PHOTO_MAX })}<input class="repCam" data-site="${escapeHtml(site)}" type="file" accept="image/*" multiple hidden></label>` : '';
  return `<div class="pblock"><b>📷 ${t('repMgrPhotos')}</b> ${add}<span class="pmsg"></span><div class="thumbs">${thumbs}</div></div>`;
}
async function uploadRepPhotos(node, date, files, have) {
  const msg = node.querySelector('.pmsg');
  const say = (k, bad) => { if (msg) { msg.textContent = t(k, { n: REP_PHOTO_MAX }); msg.style.color = bad ? '#F87171' : '#F0CD75'; } };
  const list = Array.from(files || []);
  const room = REP_PHOTO_MAX - have;
  if (list.length > room) say('repPhotoMax', true);
  let fail = false;
  for (const f of list.slice(0, room)) {
    say('photoUp');
    try {
      const data = await stampPhoto(f, state.name || '');
      const r = await api('/daily/photo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ date, data, site: node.querySelector('.repCam')?.dataset.site }) });
      if (!r.ok) fail = true;
    } catch (e) { fail = true; }
  }
  if (fail) { say('photoFail', true); setTimeout(render, 1500); return; }
  flashSaved(); render();
}
function bossBox(kind, site, r) {
  // 주간 KPI 는 체크칸 대신 큰 「✅ 승인」 버튼 (2026-12-25 대표: "승인버튼을 보이게"). 체크칸은 상태만 들고 숨어 있다 — 코멘트 저장이 읽는다
  const ok = kind === 'w'
    ? `<div data-wapp="${escapeHtml(site)}" style="margin-top:10px"><input type="checkbox" data-bok="${escapeHtml(site)}" ${r.boss_ok ? 'checked' : ''} style="display:none">` +
      (r.boss_ok ? `<b style="color:#6FF6D0">✅ ${t('kpiApproved')}</b> <button type="button" data-wappset="0" data-site="${escapeHtml(site)}" style="margin-left:8px;background:none;border:1px solid #2E2E2E;border-radius:8px;padding:6px 10px;color:#A39E93">${t('kpiApproveUndo')}</button>`
        : `<button type="button" class="save" data-wappset="1" data-site="${escapeHtml(site)}" style="width:100%;background:#10b981;color:#000;font-size:18px;font-weight:800;padding:14px">✅ ${t('kpiApproveBtn')}</button>`) + `</div>`
    : `<label class="ok"><input type="checkbox" data-bok="${escapeHtml(site)}" ${r.boss_ok ? 'checked' : ''}>${t('repBossOk')}</label>`;
  return ok +
    // 저장한 코멘트는 위에 글로 남고, 적는 칸은 늘 빈 칸 — 저장하면 지워진다 (2026-12-09 대표 요청)
    (r.boss_comment ? `<div class="kv"><span>${t('repBossComment')}</span><div style="white-space:pre-wrap">${escapeHtml(r.boss_comment)}</div></div>` : '') +
    `<label style="display:block;font-size:12px;color:#A39E93">${t('repBossComment')}<textarea data-bcm="${escapeHtml(site)}" data-prev="${escapeHtml(r.boss_comment || '')}" style="width:100%;min-height:50px;padding:8px;border:1px solid #2E2E2E;border-radius:8px;font-family:inherit;box-sizing:border-box"></textarea></label>` +
    `<button class="save" data-bsave="${escapeHtml(site)}">💾 ${t('save')}</button><span class="m bMsg" style="margin-left:8px"></span>`;   // 대표 확인 저장 버튼 (2026-12-09)
}
function repView(site, r, date, fields) {
  if (!r) return `<div class="empty">${t('repNone')}</div>`;
  // 간단한 보기: 5칸 먼저, 예전 칸은 값이 있을 때만
  const MAIN = ['main_work', 'issues', 'tomorrow'];
  const kv = k => r[k] ? `<div class="kv"><span>${t(MAIN.includes(k) ? 'repS_' + k : 'rep_' + k)}</span><div style="white-space:pre-wrap">${escapeHtml(r[k])}</div></div>` : '';
  const total = [r.cash, r.card, r.transfer].some(x => x != null) ? (r.cash || 0) + (r.card || 0) + (r.transfer || 0) : null;
  const pay = `<div class="sum"><span>${t('repS_sales')} <b>${money(total)}</b></span><span>${t('repS_new')} <b>${r.new_members ?? '-'}</b></span></div>` +
    `<div class="hint">${t('rep_cash')} ${money(r.cash)} · ${t('rep_card')} ${money(r.card)} · ${t('rep_transfer')} ${money(r.transfer)}</div>`;
  const extraNums = ['planned', 'headcount', 'renewals', 'churn', 'complaints', 'expense', 'balance', 'court_util'].filter(k => r[k] != null)
    .map(k => `<span>${t('rep_' + k)} <b>${['expense', 'balance'].includes(k) ? money(r[k]) : r[k]}${k === 'court_util' ? '%' : ''}</b></span>`).join('');
  return pay + MAIN.map(kv).join('') + (extraNums ? `<div class="sum">${extraNums}</div>` : '') +
    REP_TEXT.filter(k => !MAIN.includes(k)).map(kv).join('') + repFieldsHtml(fields, false) +
    (r.by ? `<div class="hint">✍ ${escapeHtml(r.by)} · ${escapeHtml((r.updated_at || r.submitted_at || '').slice(11, 16))}</div>` : '') +
    (state.managerSite === '전체'
      ? `<label style="display:block;font-size:12px;color:#A39E93">${t('repGmComment')}<textarea data-gcm="${escapeHtml(site)}" style="width:100%;min-height:50px;padding:8px;border:1px solid #2E2E2E;border-radius:8px;font-family:inherit;box-sizing:border-box">${escapeHtml(r.gm_comment || '')}</textarea></label>`
      : (r.gm_comment ? `<div class="kv"><span>${t('repGmComment')}</span>${escapeHtml(r.gm_comment)}</div>` : '')) +
    (state.isBoss ? bossBox('d', site, r)
      : (r.boss_comment ? `<div class="kv"><span>${t('repBossComment')}</span>${escapeHtml(r.boss_comment)}</div>` : ''));
}
function collect(box) {
  const body = {};
  box.querySelectorAll('[data-k]').forEach(i => { body[i.dataset.k] = i.type === 'checkbox' ? i.checked : i.value; });
  return body;
}
async function renderDaily() {
  const el = $('#content');
  const date = kst(state.repOffset);
  const [r, , gmd, drc, sdv, dx] = await Promise.all([api(`/daily?date=${date}`), loadGuide(), typeof gmdHtml === 'function' ? gmdHtml(date) : '', (state.isBoss && typeof drcHtml === 'function') ? drcHtml(date, { only: true }) : '', typeof sdrViewHtml === 'function' ? sdrViewHtml(date).catch(() => '') : '', typeof dxHtml === 'function' ? dxHtml(date) : '']);   // dx = 부가세·근태 (dailyextra.js)   // sdv = 직원 일일보고 (staffdaily.js)   // drc = 매니저별 최근 일일보고 (drecent.js, 대표만)   // gmd = 총괄 일일보고 (gmd.js)
  if (r.status === 401) { location.reload(); return; }
  if (!r.ok) { el.innerHTML = `<div class="empty">${t('noEntry')}</div>`; return; }
  const d = await r.json();
  el.innerHTML = repDayBar(date) + (drc || '') + (gmd || '') + (sdv || '') + (dx || '') + d.sites.map(s => {
    const rep = s.report;
    const edit = (d.editable || []).includes(s.site);
    const badge = rep ? `<span class="badge ${rep.boss_ok ? 'on' : ''}">${rep.boss_ok ? t('repChecked') : t('repSubmitted')}</span>`
                      : s.by_check ? `<span class="badge on">${t('repSubmitted')}</span>` : `<span class="badge">${t('repMissing')}</span>`;   // 체크만 해도 보고 처리
    // 체크리스트·사진·관리 과제·설정은 접어 둔다 (보고 칸이 먼저 보이게)
    const extra = repTasks(s.tasks) + repChecklist(s.checklist) + repPhotoBlock(s.site, s.photos, (d.photoable || []).includes(s.site)) + repCfgHtml(s);
    return `<div class="card rep"><h3>📊 ${t(SITE_KEY[s.site] || 'siteFit')}${badge}</h3>` +
      (typeof drcCheckedHtml === 'function' ? drcCheckedHtml(s.checked, true) : '') +   // 체크한 할 일 → 오늘 한 일 자동 (drecent.js)
      (s.day_replies && typeof rplBlock === 'function' ? rplBlock('day', state.staffId, s.day_replies, date) : '') +   // 내 체크한 일에 대표 답글 (2026-12-16)
      (edit ? `<div class="hint">${t('repS_hint')}</div>` + repForm(s.site, rep, date, s) : repView(s.site, rep, date, s.fields)) +
      `<details class="repmore"><summary>${t('repS_more')}</summary>${extra}</details></div>`;
  }).join('') + (!(d.editable || []).length && !state.isBoss ? `<div class="hint">🔒 ${t('pastLocked')}</div>` : '');

  bindExBtns(el);
  el.querySelectorAll('[data-rday]').forEach(b => b.onclick = () => {
    const v = Number(b.dataset.rday);
    state.repOffset = v === 0 ? 0 : Math.min(0, state.repOffset + v);
    render();
  });
  el.querySelectorAll('[data-save]').forEach(save => save.onclick = async () => {
    const body = { date: save.dataset.date, site: save.dataset.save, mode: 'append', ...collect(save.closest('.card')), custom: {} };
    save.closest('.card').querySelectorAll('[data-dk]').forEach(i => { body.custom[i.dataset.dk] = i.value; });
    save.disabled = true;
    const res = await api('/daily', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    save.disabled = false;
    const msg = save.closest('.card').querySelector('.repMsg');
    if (res.ok) { state.repFlash = t('freeSavedNow', { at: nowHM() }); state.repFlashSite = save.dataset.save; await render(); state.repFlash = null; flashSaved(); }
    else if (msg) {
      const err = res.status === 400 ? (await res.json().catch(() => ({}))).error : null;
      msg.style.color = '#dc2626'; msg.textContent = err === 'empty' ? t('freeEmpty') : res.status === 400 ? t('repBadNum') : t('loginFail');
    }
  });
  el.querySelectorAll('.repCam').forEach(inp => inp.onchange = (e) => {
    const s = d.sites.find(x => x.site === inp.dataset.site);
    uploadRepPhotos(inp.closest('.pblock'), date, e.target.files, (s && s.photos || []).length);
  });
  el.querySelectorAll('[data-dph]').forEach(b => b.onclick = async (e) => {
    e.preventDefault();
    if (!window.confirm || window.confirm(t('repPhotoDel'))) {
      const r = await api(`/daily/photo/${b.dataset.dph}`, { method: 'DELETE' });
      if (r.ok) render();
    }
  });
  if (typeof dxBind === 'function') dxBind(el, date);
  bindBoss(el, '/daily/boss', { date });
  if (typeof gmdBind === 'function') gmdBind(el, date);
  // 대표 설정
  el.querySelectorAll('[data-ddef]').forEach(i => i.onchange = async () => {
    const res = await api('/daily/default', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ site: i.dataset.ddef, target: i.value }) });
    if (res.ok) { flashSaved(); i.style.borderColor = '#16a34a'; } else i.style.borderColor = '#dc2626';
  });
  el.querySelectorAll('[data-dfadd]').forEach(b => b.onclick = async () => {
    const box = b.closest('.dcfg');
    const body = { site: b.dataset.dfadd };
    box.querySelectorAll('[data-dfa]').forEach(i => { body[i.dataset.dfa] = i.value; });
    const m = box.querySelector('.dfMsg');
    if (!String(body.name || '').trim()) { m.textContent = t('mkNeedName'); m.style.color = '#dc2626'; return; }
    b.disabled = true;
    const res = await api('/daily/field', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    b.disabled = false;
    if (res.ok) { flashSaved(); render(); } else { m.textContent = t('loginFail'); m.style.color = '#dc2626'; }
  });
  el.querySelectorAll('[data-dfdel]').forEach(b => b.onclick = async () => {
    if (!b.classList.contains('ask')) {
      b.classList.add('ask'); b.textContent = t('mkDelAsk');
      setTimeout(() => { if (b.isConnected) { b.classList.remove('ask'); b.textContent = t('mkDel'); } }, 4000);
      return;
    }
    const res = await api(`/daily/field/${b.dataset.dfdel}`, { method: 'DELETE' });
    if (res.ok) { flashSaved(); render(); }
  });
  el.querySelectorAll('[data-gcm]').forEach(c => c.onblur = () =>
    api('/daily/gm', { method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ site: c.dataset.gcm, date, gm_comment: c.value }) }).then(flashSaved));
}
// 대표 코멘트: 새로 적은 글을 예전 코멘트 밑에 붙인다. 칸이 비었으면 코멘트는 그대로 둔다
function bossCmBody(cm) {
  const txt = cm ? cm.value.trim() : '';
  if (!txt) return {};
  const prev = (cm.dataset.prev || '').trim();
  return { boss_comment: prev ? prev + '\n' + txt : txt };
}
function bindBoss(el, url, extra) {
  el.querySelectorAll('[data-bok]').forEach(c => c.onchange = () =>
    api(url, { method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ site: c.dataset.bok, ...extra, boss_ok: c.checked }) }).then(render));
  el.querySelectorAll('[data-bsave]').forEach(b => b.onclick = async () => {
    const site = b.dataset.bsave, card = b.closest('.card') || el;
    const ok = card.querySelector(`[data-bok="${CSS.escape(site)}"]`), cm = card.querySelector(`[data-bcm="${CSS.escape(site)}"]`), msg = b.nextElementSibling;
    b.disabled = true;
    const r = await api(url, { method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ site, ...extra, boss_ok: !!(ok && ok.checked), ...bossCmBody(cm) }) }).catch(() => null);
    b.disabled = false;
    if (r && r.ok) { flashSaved(); render(); return; }   // 다시 그리면 적은 칸은 비고, 코멘트는 위에 글로 보인다
    if (msg) { msg.textContent = '⚠ ' + t('loginFail'); msg.style.color = '#dc2626'; }
  });
}

// ---- 주간 KPI (월: 목표·핵심 과제 3개 → 대표 승인 / 토: 주간 결산) ----
const KPI_NUM = ['target', 'new_members', 'renewal_rate', 'churn', 'court_util'];
const KPI_TEXT = ['last_result', 'good', 'problems', 'next_plan'];
function kpiNums(site) { return KPI_NUM.filter(k => k !== 'court_util' || site === '센터'); }
const WK_AHEAD = 4;   // 주간 KPI 는 4주 앞까지 넘겨 본다 (2026-12-25 대표: "27일 이후로 넘어가질 않네")
function weekBar(week) {
  const [, m, d] = week.split('-').map(Number);
  const past = state.kpiOffset !== 0;
  return `<div class="daybar${past ? ' past' : ''}"><button data-wk="-1">‹</button><span>${typeof kaWkRange === 'function' ? kaWkRange(week) : t('kpiWeek', { m, d })}</span>` +
    `<button data-wk="1"${state.kpiOffset >= WK_AHEAD ? ' disabled style="opacity:.3"' : ''}>›</button>` + (past ? `<button class="back" data-wk="0">${t('goToday')}</button>` : '') + `</div>`;
}
function kpiSummary(s) {
  const k = s.kpi;
  return `<div class="sum"><span>${t('kpiActual')} <b>${money(s.actual)}</b></span>` +
    `<span>${t('kpi_target')} <b>${money(k && k.target)}</b></span>` +
    (s.rate != null ? `<span>${t('repRate')} <b>${s.rate}%</b></span>` : '') +
    `<span class="m">${t('kpiDays', { n: s.days })}</span></div>`;
}
function kpiTaskRows(tasks, edit) {
  const list = [0, 1, 2].map(i => (tasks || [])[i] || {});
  return `<div class="ktasks"><b>${t('kpiTasks')}</b>` + list.map((x, i) => edit
    ? `<div class="ktask" data-ti="${i}"><span>${'①②③'[i]}</span>` +
      `<input data-tf="t" placeholder="${t('kpiTaskT')}" value="${escapeHtml(x.t || '')}">` +
      `<input data-tf="goal" placeholder="${t('kpiTaskGoal')}" value="${escapeHtml(x.goal || '')}">` +
      `<input data-tf="due" placeholder="${t('kpiTaskDue')}" value="${escapeHtml(x.due || '')}">` +
      `<input data-tf="progress" placeholder="${t('kpiTaskProg')}" value="${escapeHtml(x.progress || '')}">` +
      `<label><input type="checkbox" data-tf="done" ${x.done ? 'checked' : ''}>✓</label></div>`
    : (x.t ? `<div class="ov ${x.done ? 'done' : 'undone'}"><span class="mk">${x.done ? '✓' : '○'}</span><span class="tx">${'①②③'[i]} ${escapeHtml(x.t)}` +
        `${x.goal ? ` <span class="m">· ${escapeHtml(x.goal)}</span>` : ''}${x.due ? ` <span class="m">· ${escapeHtml(x.due)}</span>` : ''}` +
        `${x.progress ? `<div class="src">${escapeHtml(x.progress)}</div>` : ''}</span></div>` : '')).join('') + `</div>`;
}
// 대표가 추가한 주간 KPI 줄 — 매니저는 목표·실적 입력, 나머지는 보기
function wkCustomRows(customs, edit) {
  if (!customs || !customs.length) return '';
  // 주간 추가 KPI: 매니저는 늘 ✎ → 대표 승인 요청 (2026-12-18), 바로 빼기는 대표만
  const del = c => (state.isBoss ? ` <button data-wkdel="${c.id}" style="border:1px solid #602020;background:#171717;color:#dc2626;border-radius:6px;padding:1px 8px;font-size:12px">${t('mkDel')}</button>` : '') + (canAddKpi() ? krqBtnHtml('week', c.id, { ...c, by_boss: true }) : '');
  const nm = c => `<b>${escapeHtml(c.name)}</b>${c.unit ? ` <span class="m">(${escapeHtml(uL(c.unit))})</span>` : ''} <span class="tag ${c.dir === 'down' ? 'dn' : ''}">${t(c.dir === 'down' ? 'mkDown' : 'mkUp')}</span>`;
  const res = c => `${c.rate != null ? ` <b>${c.rate}%</b>` : ''}${c.status ? ` <span class="st ${c.status}">${t('st_' + c.status)}</span>` : ''}`;
  return `<div class="ktasks"><b>📌 ${t('wkCustomTitle')}</b>` + customs.map(c => edit
    ? `<div class="ktask" data-ck="${escapeHtml(c.key)}" style="grid-template-columns:1fr 1fr"><span style="grid-column:1/-1">${nm(c)}${res(c)}${del(c)}</span>` +
      `<input data-cf="target" inputmode="decimal" placeholder="${t('mkTarget')}" value="${escapeHtml(fmtNum(c.target ?? ''))}">` +
      `<input data-cf="actual" inputmode="decimal" placeholder="${t('mkActual')}" value="${escapeHtml(fmtNum(c.actual ?? ''))}"></div>`
    : `<div class="ov"><span class="tx">${nm(c)} · ${t('mkActual')} <b>${c.actual != null ? fmtNum(c.actual) : '-'}</b> / ${t('mkTarget')} ${c.target != null ? fmtNum(c.target) : '-'}${res(c)}${del(c)}` +
      (state.isBoss ? `<div class="m" style="margin-top:4px">${t('wkDefTarget')} <input data-wkdef="${c.id}" inputmode="decimal" value="${escapeHtml(fmtNum(c.def_target ?? ''))}" style="width:90px;padding:4px;border:1px solid #2E2E2E;border-radius:6px"></div>` : '') +
      `</span></div>`).join('') + `</div>`;
}
// 대표: 주간 KPI 추가 칸 (사업장마다)
function wkAddHtml(site) {
  if (!canAddKpi()) return '';
  const st = 'width:100%;padding:8px;border:1px solid #d1d5db;border-radius:8px;box-sizing:border-box;font-family:inherit';
  return `<details class="wkadd" style="margin-top:10px"><summary style="cursor:pointer;font-weight:600;color:#F0CD75">${t('mkAddTitle')}</summary>` +
    `<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px">` +
    `<label style="grid-column:1/-1">${t('mkName')}<input data-wka="name" maxlength="40" style="${st}"></label>` +
    `<label>${t('mkUnit')}<input data-wka="unit" maxlength="10" placeholder="₮ / % / 명 / 건" style="${st}"></label>` +
    `<label>${t('mkDirLabel')}<select data-wka="dir" style="${st}"><option value="up">${t('mkUp')}</option><option value="down">${t('mkDown')}</option></select></label>` +
    `<label>${t('wkDefTarget')}<input data-wka="target" inputmode="decimal" style="${st}"></label>` +
    `</div><button class="save" data-wkadd="${escapeHtml(site)}">${t('mkAddBtn')}</button><span class="m wkAddMsg"></span></details>`;
}
function kpiForm(site, k, week) {
  const v = key => (k && k[key] != null) ? k[key] : '';
  const num = key => `<label>${t('kpi_' + key)}<input inputmode="numeric" data-k="${key}" value="${escapeHtml(fmtNum(v(key)))}"></label>`;
  const txt = key => `<label class="full">${t('kpi_' + key)}<textarea data-k="${key}" placeholder="${t('wkTextPh')}"></textarea></label>`;   // 늘 빈 칸 — 저장하면 아래에 쌓임 (2026-12-07)
  return kpiTaskRows(k && k.tasks, true) +
    `<div class="grid">${KPI_TEXT.map(txt).join('')}</div>` +
    (k && k.boss_comment ? `<div class="kv"><span>${t('repBossComment')}</span>${escapeHtml(k.boss_comment)}</div>` : '') +
    `<button class="save" data-wsave="${escapeHtml(site)}" data-week="${week}">${k ? '💾 ' + t('repAppendSave') : t('kpiSubmit')}</button>` +
    `<div class="m svmsg" id="kpiMsg"></div>`;
}
function kpiView(site, k) {
  if (!k) return `<div class="empty">${t('kpiNone')}</div>`;
  const kv = x => k[x] ? `<div class="kv"><span>${t('kpi_' + x)}</span>${escapeHtml(k[x])}</div>` : '';
  return kpiTaskRows(k.tasks, false) + KPI_TEXT.map(kv).join('') +
    (k.by ? `<div class="hint">✍ ${escapeHtml(k.by)}</div>` : '') +
    (state.isBoss ? bossBox('w', site, k)
      : (k.boss_comment ? `<div class="kv"><span>${t('repBossComment')}</span>${escapeHtml(k.boss_comment)}</div>` : ''));
}
// 주간 KPI 「저장된 것」 — 저장할 때마다 한 건 (최신 위): 바뀐 KPI 숫자 · 적은 글 · 과제 (2026-12-07)
function wkLogHtml(s) {
  const log = s.log || [];
  if (!log.length) return '';
  const L = LANG === 'mn';
  const names = {};
  for (const it of s.items || []) names[it.key] = { n: L ? (it.name_mn || it.name) : it.name, u: it.unit };
  for (const c of s.customs || []) names[c.key] = { n: c.name, u: c.unit };
  const fmt = (v, u) => v == null ? '-' : (u === '₮' ? Number(v).toLocaleString('ko-KR') + '₮' : v + (u === '%' ? '%' : (u ? ' ' + uL(u) : '')));
  const kline = o => Object.entries(o || {}).map(([k, v]) => { const nm = names[k] || { n: k, u: '' };
    return `<div style="margin-top:3px">📈 <b>${escapeHtml(nm.n)}</b> ${t('mkTarget')} ${escapeHtml(v.target == null && !('actual' in v) ? t('ylSuggest') : fmt(v.target, nm.u))}${'actual' in v ? ` · ${t('mkActual')} ${escapeHtml(fmt(v.actual, nm.u))}` : ''}</div>`; }).join('');
  const rows = log.map(l => `<div class="ma"><div class="mabody"><div class="m">${escapeHtml(l.at.replace('-', '/'))}${l.by ? ' · ' + escapeHtml(l.by) : ''}${l.data.from ? ' · ' + t(l.data.from === 'copy' ? 'mlFromCopy' : 'mlFromWeek') : ''}</div>` +
    (l.data.ev === 'submit' ? `<div style="margin-top:3px">📤 <b>${t('msLogSubmit')}</b></div>` : '') +
    (l.data.ev === 'boss' ? `<div style="margin-top:3px">👍 <b>${t(l.data.ok ? 'msBossOk' : 'msLogBossUn')}</b>${l.data.comment ? ' · ' + escapeHtml(l.data.comment) : ''}</div>` : '') +
    kline(l.data.kpis) + kline(l.data.custom) +
    (l.data.total != null ? `<div style="margin-top:3px">🏅 ${t('msLogScore', { p: l.data.total, g: l.data.grade || '' })}</div>` : '') +
    Object.entries(l.data.text || {}).map(([k, v]) => `<div style="margin-top:3px"><b>${t('kpi_' + k)}</b> <span style="white-space:pre-wrap;word-break:break-word">${escapeHtml(v)}</span></div>`).join('') +
    ((l.data.tasks || []).length ? `<div style="margin-top:3px"><b>${t('kpiTasks')}</b> ${l.data.tasks.map((x, i) => `${'①②③'[i]} ${escapeHtml(x.t)}${x.progress ? ' — ' + escapeHtml(x.progress) : ''}${x.done ? ' ✓' : ''}`).join(' ')}</div>` : '') +
    `</div></div>`).join('');
  return `<div class="card" style="margin-top:12px"><h3>📋 ${t('freeSavedList')} <span class="cnt">${log.length}</span></h3>${rows}</div>`;
}
async function renderWeekly() {
  const el = $('#content');
  const base = kst(0);
  const [y, m, d] = base.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + 7 * state.kpiOffset));
  const r = await api(`/weekly?week=${dt.toISOString().slice(0, 10)}`);
  if (r.status === 401) { location.reload(); return; }
  if (!r.ok) { el.innerHTML = `<div class="empty">${t('noEntry')}</div>`; return; }
  const w = await r.json();
  el.innerHTML = weekBar(w.week) + `<div class="hint">${t('kpiHint')}</div>` + w.sites.map(s => {
    const k = s.kpi;
    const edit = (w.editable || []).includes(s.site);
    const numEdit = edit || (w.num_editable || []).includes(s.site);
    const badge = k ? `<span class="badge ${k.boss_ok ? 'on' : ''}">${k.boss_ok ? t('kpiApproved') : t('kpiWaiting')}</span>`
                    : `<span class="badge">${t('repMissing')}</span>`;
    return `<div class="card rep mk" data-wcard="${escapeHtml(s.site)}"><h3>📈 ${t(SITE_KEY[s.site] || 'siteFit')}${badge}</h3>` + mkSummaryHtml(s.summary) +
      (s.kpi ? '' : `<div class="hint">${t('wkFromMonth')}</div>`) + s.items.map(it => mkRowHtml(it, numEdit, true)).join('') +
      (numEdit ? `<button class="save" data-wnsave="${escapeHtml(s.site)}" data-week="${w.week}">💾 ${t('wkNumSave')}</button><div class="m svmsg" data-wnmsg>${t('wkNumHint')}</div>` : '') +
      wkCustomRows(s.customs, edit) +
      (edit ? kpiForm(s.site, k, w.week) : kpiView(s.site, k)) + wkLogHtml(s) + wkAddHtml(s.site) + `</div>`;
  }).join('');

  el.querySelectorAll('[data-wk]').forEach(b => b.onclick = () => {
    const v = Number(b.dataset.wk);
    state.kpiOffset = v === 0 ? 0 : Math.min(WK_AHEAD, state.kpiOffset + v);
    render();
  });
  const save = el.querySelector('[data-wsave]');
  const wkBody = (box) => {
    const body = { week: save.dataset.week, mode: 'append', ...collect(box) };
    body.kpis = {};
    box.querySelectorAll('.mkrow[data-key]').forEach(row => {
      const o = {}; row.querySelectorAll('[data-mk]').forEach(i => { o[i.dataset.mk] = i.value; });
      if (Object.keys(o).length) body.kpis[row.dataset.key] = o;
    });
    body.custom = {};
    box.querySelectorAll('[data-ck]').forEach(row => {
      const o = {}; row.querySelectorAll('[data-cf]').forEach(i => { o[i.dataset.cf] = i.value; });
      body.custom[row.dataset.ck] = o;
    });
    body.tasks = [...box.querySelectorAll('[data-ti]')].map(row => {
      const o = {};
      row.querySelectorAll('[data-tf]').forEach(i => { o[i.dataset.tf] = i.type === 'checkbox' ? i.checked : i.value; });
      return o;
    });
    return body;
  };
  if (save) {
    const box = save.closest('.card');
    const put = (auto) => { saveSay($('#kpiMsg'), 'busy'); const b = wkBody(box); if (auto) KPI_TEXT.forEach(k => { delete b[k]; }); return saveReq('/weekly', 'PUT', b); };
    box.querySelectorAll('[data-mk]').forEach(i => i.addEventListener('input', () => { mkRecalc(box); saveSay($('#kpiMsg'), 'dirty'); }));
    // 이미 올린 주는 칸에서 나가면 자동 저장 (처음 올리기는 대표 알림이 가니 버튼으로)
    if (w.sites.find(x => x.site === save.dataset.wsave)?.kpi) {
      box.querySelectorAll('[data-mk], [data-cf], [data-tf]').forEach(i => i.addEventListener('change', async () => saveSay($('#kpiMsg'), await put(true))));
    }
    save.onclick = async () => {
      save.disabled = true;
      const res = await put();
      save.disabled = false;
      if (res.ok) { if (await goKAll('kpi')) return; await render(); }
      saveSay($('#kpiMsg'), res);
    };
  }
  // KPI 숫자 「저장」 — 이 카드의 숫자만 저장하고 월간 KPI에도 반영 (2026-12-07)
  el.querySelectorAll('[data-wnsave]').forEach(b => {
    const card = b.closest('.card');
    if (!save || save.closest('.card') !== card) card.querySelectorAll('[data-mk]').forEach(i => i.addEventListener('input', () => { mkRecalc(card); saveSay(card.querySelector('[data-wnmsg]'), 'dirty'); }));
    b.onclick = async () => {
      const kpis = {};
      card.querySelectorAll('.mkrow[data-key]').forEach(row => {
        const o = {}; row.querySelectorAll('[data-mk]').forEach(i => { o[i.dataset.mk] = i.value; });
        if (Object.keys(o).length) kpis[row.dataset.key] = o;
      });
      const msg = card.querySelector('[data-wnmsg]');
      b.disabled = true; saveSay(msg, 'busy');
      const res = await saveReq('/weekly/kpis', 'PUT', { site: b.dataset.wnsave, week: b.dataset.week, kpis });
      b.disabled = false;
      if (res.ok) { if (await goKAll('kpi')) return; await render(); return; }
      saveSay(msg, res);
    };
  });
  bindBoss(el, '/weekly/boss', { week: w.week });
  // ✅ 승인 / 승인 취소 — 적던 코멘트가 있으면 같이 보낸다
  el.querySelectorAll('[data-wappset]').forEach(b => b.onclick = async () => {
    const card = b.closest('.card'), msg = card.querySelector('.bMsg');
    b.disabled = true;
    const r = await api('/weekly/boss', { method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ site: b.dataset.site, week: w.week, boss_ok: b.dataset.wappset === '1', ...bossCmBody(card.querySelector('[data-bcm]')) }) }).catch(() => null);
    b.disabled = false;
    if (r && r.ok) { flashSaved(); const y = window.scrollY; await render(); window.scrollTo(0, y); return; }
    if (msg) { msg.textContent = '⚠ ' + t('svErrNet'); msg.style.color = '#F87171'; }
  });
  el.querySelectorAll('[data-wkadd]').forEach(b => b.onclick = async () => {
    const box = b.closest('.wkadd');
    const body = { site: b.dataset.wkadd };
    box.querySelectorAll('[data-wka]').forEach(i => { body[i.dataset.wka] = i.value; });
    const m = box.querySelector('.wkAddMsg');
    if (!String(body.name || '').trim()) { m.textContent = t('mkNeedName'); m.style.color = '#dc2626'; return; }
    b.disabled = true;
    const res = await api('/weekly/custom', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    b.disabled = false;
    if (res.ok) { flashSaved(); render(); } else { m.textContent = t(res.status === 400 ? 'repBadNum' : 'loginFail'); m.style.color = '#dc2626'; }
  });
  el.querySelectorAll('[data-wkdef]').forEach(i => i.onchange = async () => {
    const res = await api(`/weekly/custom/${i.dataset.wkdef}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ target: i.value }) });
    if (res.ok) { flashSaved(); render(); } else i.style.borderColor = '#dc2626';
  });
  el.querySelectorAll('[data-wkdel]').forEach(b => b.onclick = async () => {
    if (!b.classList.contains('ask')) {
      b.classList.add('ask'); b.textContent = t('mkDelAsk');
      setTimeout(() => { if (b.isConnected) { b.classList.remove('ask'); b.textContent = t('mkDel'); } }, 4000);
      return;
    }
    const res = await api(`/weekly/custom/${b.dataset.wkdel}`, { method: 'DELETE' });
    if (res.ok) { flashSaved(); render(); }
  });
}

// ---- 월간 KPI (사업장 탭 · 월 선택 · 목표/실적 입력 → 달성률·상태 자동) ----
// 계산은 서버(monthkpi.js)와 같다. 화면에서 바로 보이게 입력할 때마다 다시 계산하고, 저장하면 서버 값으로 다시 그린다.
function mkRate(dir, target, actual) {
  if (target == null || actual == null) return null;
  let r;
  if (dir === 'down') r = actual <= target ? 100 : (actual > 0 ? target / actual * 100 : 100);
  else { if (!(target > 0)) return null; r = actual / target * 100; }
  return Math.round(r * 10) / 10;
}
function mkStatus(rate) { return rate == null ? null : rate >= 100 ? 'ok' : rate >= 80 ? 'warn' : 'bad'; }
function mkNum(v) {
  if (v === '' || v == null) return null;
  const n = Number(String(v).replace(/[,\s₮%]/g, ''));
  return Number.isFinite(n) && n >= 0 ? n : NaN;
}
function mkMonthOf(offset) {
  const [y, m] = kst(0).slice(0, 7).split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + offset, 1));
  return d.toISOString().slice(0, 7);
}
function mkFmt(v, unit) {
  if (v == null || v === '') return '';
  return unit === '₮' ? Number(v).toLocaleString('ko-KR') : String(v);
}
// ---- 직원 '오늘 숫자' — 넣으면 월간 KPI가 자동으로 계산된다 ----
function kinFmt(v, unit) { return v == null ? '' : (unit === '₮' ? Number(v).toLocaleString('ko-KR') : String(v)); }
function kinCardHtml(d) {
  if (!d || !d.fields || !d.fields.length) return '';
  const L = LANG === 'mn';
  const rows = d.fields.map(f => `<label>${escapeHtml(L ? f.name_mn : f.name)} <span class="m">(${escapeHtml(uL(f.unit))})</span>` +
    `<input inputmode="decimal" data-kin="${escapeHtml(f.key)}" value="${escapeHtml(kinFmt(f.mine, f.unit))}" ${d.editable ? '' : 'readonly'}>` +
    `<span class="kh">${escapeHtml(L ? f.hint_mn : f.hint)}${f.others ? ` · ${t('kinTotal', { v: kinFmt(f.total, f.unit) })}` : ''}</span></label>`).join('');
  const saved = d.saved_at ? `✅ ${t('kinSavedAt', { at: escapeHtml(d.saved_at.slice(11, 16)) })}` : '';
  return `<details class="card rep kin" open><summary><b>📊 ${t('kinTitle')}</b></summary><div class="hint">${t('kinHint')}</div>` + kinGuideHtml(d) +
    `<div class="grid">${rows}</div>` + (d.editable ? `<button class="save" data-kinsave>${t('kinSave')}</button>` : '') +
    `<div class="m svmsg" id="kinMsg" style="color:#78EDA3">${saved}</div>` +
    `<details class="kinhist" data-kinhist><summary>📅 ${t('kinHistTitle')}</summary><div data-kinhistbox class="m">…</div></details></details>`;
}
// 한 달 기록 줄: "12/07 · 방문자 수 5 · 신규 가입 2"
function kinDayLine(fields, day) {
  const L = LANG === 'mn';
  const vals = fields.filter(f => day.values[f.key] != null).map(f => `${escapeHtml(L ? f.name_mn : f.name)} <b>${escapeHtml(kinFmt(day.values[f.key], f.unit))}</b>`);
  return `<div class="kday"><span class="m">${day.date.slice(5).replace('-', '/')}</span> · ${vals.join(' · ')}</div>`;
}
function kinTotalsLine(fields, totals) {
  const L = LANG === 'mn';
  return fields.filter(f => totals[f.key] != null).map(f => `${escapeHtml(L ? f.name_mn : f.name)} <b>${escapeHtml(kinFmt(totals[f.key], f.unit))}</b>`).join(' · ');
}
// 직원 본인: 이번 달 내가 넣은 숫자 (펼칠 때 불러온다)
async function loadKinHist(box) {
  const r = await api('/kpi-input/mine?month=' + kst().slice(0, 7)).catch(() => null);
  if (!r || !r.ok) { box.textContent = t('svErrNet'); return; }
  const d = await r.json();
  if (!d.days || !d.days.length) { box.textContent = t('kinHistNone'); return; }
  box.innerHTML = `<div class="kday">${t('kinMonthSum')}: ${kinTotalsLine(d.fields, d.totals)}</div>` + d.days.map(x => kinDayLine(d.fields, x)).join('');
}
// ---- 나의 성장: 매니저가 남긴 칭찬과 성장 목표 (직원 본인 화면) ----
function growCardHtml(g) {
  if (!g || (!g.goal && !(g.praise || []).length)) return '';
  return `<div class="card grow"><b>🌱 ${t('growTitle')}</b>` +
    (g.goal ? `<div class="gp">🎯 ${escapeHtml(g.goal.text)} <span class="m">— ${escapeHtml(g.goal.coach)}</span></div>` : '') +
    (g.praise || []).slice(0, 3).map(p => `<div class="gp">👏 ${escapeHtml(p.text)} <span class="m">— ${escapeHtml(p.coach)} ${p.cdate.slice(5).replace('-', '/')}</span></div>`).join('') + `</div>`;
}

// ---- 팀 코칭 (매니저) ----
const COACH_KINDS = ['1on1', 'praise', 'feedback', 'goal'];
function coachJobLabel(k) { const j = (JOBTABLE || []).find(x => x.key === k); return j ? (LANG === "mn" ? j.label_mn : j.label_ko) : (k || ""); }
function coachDays(n, warnAt) {
  if (n == null) return `<span class="warn">${t('coachNever')}</span>`;
  const s = t('coachDaysAgo', { n });
  return n >= warnAt ? `<span class="warn">${s}</span>` : s;
}
function coachRowHtml(u, open) {
  return `<div class="card coach" data-cu="${u.id}"><div class="cm" data-copen="${u.id}"><div><b>${escapeHtml(u.name)}</b> <span class="m">${escapeHtml(coachJobLabel(u.job))}</span></div><span>${open ? '▲' : '▼'}</span></div>` +
    `<div class="cs">${t('coach1on1')} ${coachDays(u.days1on1, 30)} · ${t('coachPraise')} ${coachDays(u.daysPraise, 14)}` +
    (u.check != null ? ` · ${t('coachCheck', { n: u.check })}` : '') + `</div>` +
    `<div class="goal">🎯 ${u.goal ? escapeHtml(u.goal) : `<span class="m">${t('coachNoGoal')}</span>`}</div>` +
    (open ? `<div data-cform="${u.id}"></div>` : '') + `</div>`;
}
async function renderCoach() {
  const el = $('#content');
  const [r] = await Promise.all([api("/coach"), ensureJobTable()]);
  if (r.status === 401) { location.reload(); return; }
  if (!r.ok) { el.innerHTML = `<div class="empty">${t('coachNone')}</div>`; return; }
  const d = await r.json();
  const open = state.coachOpen || null;
  el.innerHTML = `<div class="card"><b>👥 ${t('coachTitle')}</b><div class="m" style="margin-top:4px">${t('coachHint')}</div></div>` + d.team.map(u => coachRowHtml(u, u.id === open)).join('');
  el.querySelectorAll('[data-copen]').forEach(b => b.onclick = () => { const id = Number(b.dataset.copen); state.coachOpen = state.coachOpen === id ? null : id; renderCoach(); });
  if (open && d.team.some(u => u.id === open)) await renderCoachForm(el.querySelector(`[data-cform="${open}"]`), open);
}
async function renderCoachForm(box, sid) {
  const r = await api('/coach/notes?staff_id=' + sid);
  const notes = r.ok ? await r.json() : [];
  let kind = state.coachKind || 'praise';
  const draw = () => {
    box.innerHTML = `<div class="kinds">` + COACH_KINDS.map(k => `<button data-ck="${k}" class="${k === kind ? 'on' : ''}">${t('ck_' + k)}</button>`).join('') + `</div>` +
      `<div class="m" style="margin-bottom:4px">${t('ckh_' + kind)}</div><textarea data-ctext maxlength="1000"></textarea>` +
      `<button class="save" data-csave style="width:100%;padding:10px;border:0;border-radius:8px;background:#D6AA45;color:#0C0C0C;margin:6px 0">${t('coachSave')}</button>` +
      notes.map(n => `<div class="nt"><span><span class="m">${n.cdate.slice(5).replace('-', '/')} · ${t('ck_' + n.kind)}</span><br>${escapeHtml(n.text)}</span><button class="x" data-cdel="${n.id}">✕</button></div>`).join('');
    box.querySelectorAll('[data-ck]').forEach(b => b.onclick = (e) => { e.stopPropagation(); kind = state.coachKind = b.dataset.ck; const v = box.querySelector('[data-ctext]').value; draw(); box.querySelector('[data-ctext]').value = v; });
    box.querySelector('[data-csave]').onclick = async () => {
      const text = box.querySelector('[data-ctext]').value.trim();
      if (!text) return;
      const s = await api('/coach/notes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ staff_id: sid, kind, text }) });
      if (s.ok) { flashSaved(); renderCoach(); }
    };
    box.querySelectorAll('[data-cdel]').forEach(b => b.onclick = async () => {
      if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = t('coachDelSure'); return; }
      await api('/coach/notes/' + b.dataset.cdel, { method: 'DELETE' }); renderCoach();
    });
  };
  draw();
}

// 입력 방법 — 아직 한 번도 안 넣었으면 펼쳐 둔다
function kinGuideHtml(d) {
  const L = LANG === 'mn';
  const fresh = !d.fields.some(f => f.mine != null);
  const steps = [1, 2, 3, 4, 5, 6].map(i => `<li>${t('kinG' + i)}</li>`).join('');
  const role = t(d.site === '센터' ? 'kinGRoleCen' : 'kinGRoleFit');
  const list = d.fields.map(f => {
    const ex = L ? f.ex_mn : f.ex, who = L ? f.who_mn : f.who;
    return `<li><b>${escapeHtml(L ? f.name_mn : f.name)}</b>: ${escapeHtml(L ? f.hint_mn : f.hint)}` +
      (ex ? ` <span class="kex">${t('mkExLabel')} ${escapeHtml(ex)}</span>` : '') +
      (who ? ` <span class="kwho">👔 ${escapeHtml(who)}</span>` : '') + `</li>`;
  }).join('');
  const mgr = state.managerSite ? `<div class="kg"><b>👔 ${t('kinGMgrTitle')}</b><ul><li>${t('kinGMgr1')}</li><li>${t('kinGMgr2')}</li><li>${t('kinGMgr3')}</li></ul></div>` : '';
  return `<details class="kinguide"${fresh ? ' open' : ''}><summary>📘 ${t('kinGuideTitle')}</summary>` +
    `<ol>${steps}</ol><div class="kwarn">⚠ ${t('kinGWarn')}</div>` +
    `<div class="kg"><b>${role}</b><ul>${list}</ul></div>${mgr}</details>`;
}
// 칸에서 나가면 바로 저장(체크리스트 메모와 같은 방식). 버튼도 그대로 둔다.
// 예전엔 버튼을 눌러야만 저장 → 숫자만 넣고 다른 칸·체크박스를 누르면 화면이 새로 그려지며 숫자가 사라졌다.
function bindKin(el, d) {
  const hist = el.querySelector('[data-kinhist]');
  if (hist) hist.ontoggle = () => { if (hist.open) loadKinHist(hist.querySelector('[data-kinhistbox]')); };
  if (!d || !d.editable) return;
  const b = el.querySelector('[data-kinsave]');
  const m = el.querySelector('#kinMsg');
  let again = false;
  const save = async () => {
    if (state.kinPending) { again = true; return state.kinPending; }
    const values = {};
    el.querySelectorAll('[data-kin]').forEach(i => { values[i.dataset.kin] = i.value; });
    saveSay(m, 'busy');
    if (b) b.disabled = true;
    state.kinPending = saveReq('/kpi-input', 'PUT', { date: d.date, values });
    const res = await state.kinPending;
    state.kinPending = null;
    if (b) b.disabled = false;
    saveSay(m, res);
    if (res.ok && hist && hist.open) loadKinHist(hist.querySelector('[data-kinhistbox]'));
    if (again) { again = false; return save(); }
    return res;
  };
  el.querySelectorAll('[data-kin]').forEach(i => {
    i.oninput = () => saveSay(m, 'dirty');
    i.onchange = save;
  });
  if (b) b.onclick = save;
}

// KPI 뜻과 계산 예시 — 탭 맨 위 (접을 수 있다)
// KPI·일일보고 항목 추가·빼기 — 대표와 매니저
function canAddKpi() { return !!(state.isBoss || state.managerSite); }
// 빼기: 대표는 전부, 매니저는 대표가 추가한 것 빼고
function canDelKpi(x) { return state.isBoss || (canAddKpi() && !(x && x.by_boss)); }
// ✎ 수정 버튼 — 누르면 kpireq.js 가 수정·삭제 칸을 연다. 대표가 추가한 항목을 매니저가 고치면 대표 승인 요청 (2026-12-18)
function krqBtnHtml(kind, id, x) {
  const tg = x.def_target != null ? x.def_target : (x.target != null ? x.target : '');
  return ` <button type="button" data-krq="${kind}:${id}" data-boss="${x.by_boss ? 1 : 0}" data-name="${escapeHtml(x.name || '')}" data-unit="${escapeHtml(x.unit || '')}" data-target="${escapeHtml(String(tg))}" style="margin-left:4px;border:1px solid #6B5523;background:#171717;color:#F0CD75;border-radius:6px;padding:1px 8px;font-size:12px">${t('krqEdit')}${(!state.isBoss && x.by_boss) ? ' 🔒' : ''}</button>`;
}
// KPI 추가 칸
function mkAddHtml() {
  if (!canAddKpi()) return '';
  const st = 'width:100%;padding:8px;border:1px solid #d1d5db;border-radius:8px;box-sizing:border-box;font-family:inherit';
  return `<details class="mkadd" style="margin-top:12px"><summary style="cursor:pointer;font-weight:600;color:#F0CD75">${t('mkAddTitle')}</summary>` +
    `<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px">` +
    `<label style="grid-column:1/-1">${t('mkName')}<input data-mka="name" maxlength="40" style="${st}"></label>` +
    `<label>${t('mkUnit')}<input data-mka="unit" maxlength="10" placeholder="₮ / % / 명 / 건" style="${st}"></label>` +
    `<label>${t('mkTarget')}<input data-mka="target" inputmode="decimal" style="${st}"></label>` +
    `<label>${t('mkDirLabel')}<select data-mka="dir" style="${st}"><option value="up">${t('mkUp')}</option><option value="down">${t('mkDown')}</option></select></label>` +
    `<label>${t('mkAreaLabel')}<select data-mka="area" style="${st}">` + ['sales', 'ops', 'customer', 'staff'].map(a => `<option value="${a}">${t('area_' + a)}</option>`).join('') + `</select></label>` +
    `<label style="grid-column:1/-1">${t('mkMethodLabel')}<input data-mka="method" maxlength="200" style="${st}"></label>` +
    `<label style="grid-column:1/-1;display:flex;gap:8px;align-items:flex-start;padding:8px;border:1px solid #604220;border-radius:8px;background:#2A2210"><input type="checkbox" data-mka="b2b" style="width:20px;height:20px;flex:none;margin:0">` +
    `<span><b>🤝 ${LANG === 'mn' ? 'B2B зорилт' : 'B2B 항목'}</b><br><span class="m">${LANG === 'mn' ? 'Өдрийн тайланд өдөр бүр бичих нүд хамт үүснэ → 7 хоног · сар · жилийн гүйцэтгэл автоматаар нэмэгдэнэ' : '일일보고에 매일 적는 칸이 같이 생겨요 → 주·월·연 실적이 자동으로 합산'}</span></span></label>` +
    `</div><button class="save" data-mkadd>${t('mkAddBtn')}</button><span class="m" id="mkAddMsg"></span></details>`;
}
function mkGuideHtml() {
  return `<details class="mkguide" open><summary>📘 ${t('mkWhatTitle')}</summary>` +
    `<p>${t('mkWhat')}</p><ul><li>${t('mkUpEx')}</li><li>${t('mkDownEx')}</li><li>${t('mkStatusRule')}</li></ul></details>`;
}
function mkSummaryHtml(s) {
  return `<div class="mksum"><span class="st ok">${t('st_ok')} <b>${s.ok}</b></span><span class="st warn">${t('st_warn')} <b>${s.warn}</b></span><span class="st bad">${t('st_bad')} <b>${s.bad}</b></span></div>`;
}
function mkRowHtml(it, edit, week) {   // week=true: 주간KPI에서 그릴 때 (월간 기본 목표·빼기 칸은 안 보임)
  const L = LANG === 'mn';
  const name = L ? (it.name_mn || it.name) : it.name;
  const method = L ? (it.method_mn || it.method) : it.method;
  const owner = L ? (it.owner_mn || it.owner) : it.owner;
  const ex = L ? (it.ex_mn || it.ex) : it.ex;
  const inp = (k, v, ph) => edit
    ? `<input inputmode="decimal" data-mk="${k}" value="${escapeHtml(mkFmt(v, it.unit))}"${ph != null ? ` placeholder="${escapeHtml(mkFmt(ph, it.unit))}"` : ''}>`
    : `<span class="mkv">${escapeHtml(mkFmt(v, it.unit) || '-')}</span>`;
  // 업무보고 자동 실적: 칸을 비워 두면 자동 값, 숫자를 넣으면 그 값이 우선
  const manual = it.src ? it.manual : it.actual;
  const actual = it.auto ? `<span class="mkv auto">${escapeHtml(mkFmt(it.actual, it.unit) || '-')}</span><span class="m">${t('mkAuto')}</span>`
    : (edit ? inp('actual', manual, it.src ? it.auto_val : null) : inp('actual', it.actual));
  const srcLine = it.src ? `<div class="mkauto${it.actual_src === 'manual' ? ' off' : ''}">🔄 ${it.auto_val != null
      ? t('mkAutoFrom', { v: mkFmt(it.auto_val, it.unit) + (it.unit === '₮' ? '₮' : it.unit === '%' ? '%' : ''), src: t(it.auto_from === 'att' ? 'mkSrcAtt' : it.auto_from === 'coach' ? 'mkSrcCoach' : it.auto_from === 'staff' ? 'mkSrcStaff' : 'mkSrcDaily', { n: it.auto_days }) })
      : t([].concat(it.src).every(x => x === 'att_late') ? 'mkAutoNoneAtt' : 'mkAutoNone')}${it.actual_src === 'manual' ? ` · ${t('mkManualWins')}` : ''}</div>` : '';
  return `<div class="mkrow ${it.status || ''}" data-key="${escapeHtml(it.key)}" data-dir="${it.dir}" data-unit="${escapeHtml(it.unit)}"${it.auto ? ` data-auto="${escapeHtml(it.auto.join(','))}"` : ''}${it.auto_val != null ? ` data-autoval="${it.auto_val}"` : ''}>
    <div class="mkhead"><b>${escapeHtml(name)}</b>${it.unit ? ` <span class="m">(${escapeHtml(uL(it.unit))})</span>` : ''}${it.custom ? ` <span class="tag new">${t(it.by_boss ? 'bossAdded' : 'mkCustom')}</span>` : ''}
      <span class="tag">${t('area_' + it.area)}</span><span class="tag ${it.dir === 'down' ? 'dn' : ''}">${t(it.dir === 'down' ? 'mkDown' : 'mkUp')}</span></div>
    <div class="mkmeta">${method ? escapeHtml(method) + ' · ' : ''}${t('mkOwner')} ${escapeHtml(owner)}${(it.custom && !week && state.isBoss) ? ` <button class="mkdel" data-mkdel="${it.cid}" style="margin-left:6px;border:1px solid #602020;background:#171717;color:#dc2626;border-radius:6px;padding:2px 8px;font-size:12px">${t('mkDel')}</button>` : ''}${(it.custom && !week && canAddKpi()) ? krqBtnHtml('kpi', it.cid, { ...it, by_boss: true }) : ''}</div>
    ${ex ? `<div class="mkex">${t('mkExLabel')} ${escapeHtml(ex)}</div>` : ''}
    <div class="mkvals"><label>${t('mkTarget')}${inp('target', it.target)}</label><label>${t('mkActual')}${actual}</label>
      <div class="mkres"><span class="mkrate">${it.rate == null ? '' : it.rate + '%'}</span>${it.status ? `<span class="st ${it.status}">${t('st_' + it.status)}</span>` : ''}</div></div>
    ${srcLine}
    ${(state.isBoss && !week) ? `<div class="m" style="margin-top:4px">${t('mkDefTarget')} <input data-mkdef="${escapeHtml(it.key)}" inputmode="decimal" value="${escapeHtml(mkFmt(it.def_target, it.unit))}" style="width:110px;padding:4px;border:1px solid #2E2E2E;border-radius:6px"></div>` : ''}
  </div>`;
}
// 입력할 때마다 그 줄(과 자동 계산 줄)·요약을 다시 계산한다
function mkRecalc(card) {
  const rows = [...card.querySelectorAll('.mkrow')];
  const val = {};
  for (const r of rows) {
    const a = r.querySelector('[data-mk="actual"]');
    if (!a) continue;
    const v = mkNum(a.value);
    val[r.dataset.key] = (v == null && r.dataset.autoval != null) ? Number(r.dataset.autoval) : v;   // 비우면 업무보고 자동 값
  }
  const sum = { ok: 0, warn: 0, bad: 0 };
  for (const r of rows) {
    const tg = mkNum(r.querySelector('[data-mk="target"]')?.value);
    let ac;
    if (r.dataset.auto) {
      const [a, b] = r.dataset.auto.split(',').map(k => val[k]);
      ac = (a != null && !Number.isNaN(a) && b > 0) ? Math.round(a / b) : null;
      const av = r.querySelector('.mkv.auto'); if (av) av.textContent = mkFmt(ac, r.dataset.unit) || '-';
    } else ac = val[r.dataset.key];
    const bad = Number.isNaN(tg) || Number.isNaN(ac);
    const rate = bad ? null : mkRate(r.dataset.dir, tg, ac);
    const st = mkStatus(rate);
    r.className = 'mkrow ' + (st || '');
    r.querySelector('.mkres').innerHTML = `<span class="mkrate">${rate == null ? '' : rate + '%'}</span>${st ? `<span class="st ${st}">${t('st_' + st)}</span>` : ''}`;
    if (st) sum[st]++;
  }
  const s = card.querySelector('.mksum'); if (s) s.outerHTML = mkSummaryHtml(sum);
}
// 대표·매니저: 그 달 직원별 입력 (이름 · 입력한 날 수 · 합계, 누르면 날짜별)
async function loadKinList(box, month, site) {
  const r = await api(`/kpi-input/list?month=${month}&site=${encodeURIComponent(site)}`).catch(() => null);
  if (!r) { box.textContent = t('svErrNet'); return; }
  if (!r.ok) { box.textContent = t(r.status === 403 ? 'svErrPerm' : 'svErrServer', { s: r.status }); return; }
  const d = await r.json();
  const sd = d.sites[0];
  if (!sd || !sd.staff.length) { box.innerHTML = `<div class="m">${t('kinListNone')}</div>`; return; }
  box.innerHTML = sd.staff.map(p => `<details class="kperson"><summary><b>${escapeHtml(p.name)}</b> <span class="m">${escapeHtml(coachJobLabel(p.job))}${p.left ? ' · ' + t('kinLeft') : ''} · ${t('kinListDays', { n: p.day_count })}</span>` +
    `<div class="kday">${kinTotalsLine(sd.fields, p.totals)}</div></summary>` + p.days.map(x => kinDayLine(sd.fields, x)).join('') + `</details>`).join('');
}
async function renderMonthKpi() {
  const el = $('#content');
  const month = mkMonthOf(state.mkOffset || 0);
  const r = await api(`/kpi-month?month=${month}`);
  if (r.status === 401) { location.reload(); return; }
  if (!r.ok) { el.innerHTML = `<div class="empty">${t('noEntry')}</div>`; return; }
  const d = await r.json();
  if (!state.mkSite || !d.sites.some(s => s.site === state.mkSite)) state.mkSite = d.sites[0].site;
  const s = d.sites.find(x => x.site === state.mkSite);
  const edit = (d.editable || []).includes(s.site);
  const [y, m] = month.split('-').map(Number);
  const past = (state.mkOffset || 0) !== 0;
  const tabs = d.sites.length > 1 ? `<div class="mktabs">` + d.sites.map(x =>
    `<button data-mks="${escapeHtml(x.site)}" class="${x.site === s.site ? 'on' : ''}">${escapeHtml(LANG === 'mn' ? x.label_mn : x.label)}</button>`).join('') + `</div>` : '';
  el.innerHTML = `<div class="daybar${past ? ' past' : ''}"><button data-mkm="-1">‹</button><span>${t('mkMonth', { y, m })}</span><button data-mkm="1">›</button>` +
    (past ? `<button class="back" data-mkm="0">${t('mkThisMonth')}</button>` : '') + `</div>` + mkGuideHtml() + tabs +
    `<div class="card rep mk"><h3>📊 ${escapeHtml(LANG === 'mn' ? s.label_mn : s.label)}</h3>` + mkSummaryHtml(s.summary) +
    (!s.started ? `<div class="hint">${t('mkNotSaved')}</div>` : '') +
    `<div class="attbar">${edit ? `<button data-mkcopy>${t('mkCopy')}</button>` : ''}<a class="go" style="text-decoration:none;padding:8px 10px;border-radius:8px" href="${API}/kpi-month/export?month=${month}&site=${encodeURIComponent(s.site)}">${t('mkExport')}</a><span class="m" id="mkMsg"></span></div>` +
    s.items.map(it => mkRowHtml(it, edit)).join('') +
    (edit ? `<button class="save" data-mksave>${t('mkSave')}</button>` : '') + mkAddHtml() + wkLogHtml(s) + `</div>` +
    `<details class="card kinlist" data-kinlist><summary><b>👥 ${t('kinListTitle', { y, m })}</b></summary><div class="hint">${t('kinListHint')}</div><div data-kinlistbox>…</div></details>`;

  el.querySelectorAll('[data-mkm]').forEach(b => b.onclick = () => {
    const v = Number(b.dataset.mkm);
    state.mkOffset = v === 0 ? 0 : (state.mkOffset || 0) + v;
    render();
  });
  el.querySelectorAll('[data-mks]').forEach(b => b.onclick = () => { state.mkSite = b.dataset.mks; render(); });
  const card = el.querySelector('.card.mk');
  card.querySelectorAll('[data-mk]').forEach(i => i.oninput = () => mkRecalc(card));
  const say = (k, bad) => { const msg = $('#mkMsg'); if (msg) { msg.textContent = t(k); msg.style.color = bad ? '#F87171' : '#F0CD75'; } };
  const save = card.querySelector('[data-mksave]');
  const mkPut = () => {
    const items = [...card.querySelectorAll('.mkrow')].map(row => {
      const o = { key: row.dataset.key };
      row.querySelectorAll('[data-mk]').forEach(i => { o[i.dataset.mk] = i.value; });
      return o;
    });
    saveSay($('#mkMsg'), 'busy');
    return saveReq('/kpi-month', 'PUT', { site: s.site, month, items });
  };
  if (save) {
    // 칸에서 나가면 자동 저장 (화면은 그대로 — 입력 중인 칸이 날아가지 않게)
    card.querySelectorAll('[data-mk]').forEach(i => i.onchange = async () => saveSay($('#mkMsg'), await mkPut()));
    save.onclick = async () => {
      save.disabled = true;
      const res = await mkPut();
      save.disabled = false;
      if (res.ok) { if (await goKAll('mkpi')) return; await render(); }
      saveSay($('#mkMsg'), res);
    };
  }
  // 직원별 '오늘 숫자' 입력 기록 (대표·매니저) — 펼칠 때 불러온다
  const kl = el.querySelector('[data-kinlist]');
  if (kl) kl.ontoggle = () => { if (kl.open) loadKinList(kl.querySelector('[data-kinlistbox]'), month, s.site); };
  // 대표: 기본 목표 바꾸기
  card.querySelectorAll('[data-mkdef]').forEach(i => i.onchange = async () => {
    const res = await api('/kpi-month/default', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ site: s.site, key: i.dataset.mkdef, target: i.value }) });
    if (res.ok) { flashSaved(); i.style.borderColor = '#16a34a'; } else i.style.borderColor = '#dc2626';
  });
  // 대표: KPI 추가 / 빼기 (빼기는 두 번 눌러야)
  const addBtn = card.querySelector('[data-mkadd]');
  if (addBtn) addBtn.onclick = async () => {
    const body = { site: s.site };
    card.querySelectorAll('[data-mka]').forEach(i => { body[i.dataset.mka] = i.type === 'checkbox' ? i.checked : i.value; });
    const m = $('#mkAddMsg');
    if (!String(body.name || '').trim()) { if (m) { m.textContent = t('mkNeedName'); m.style.color = '#dc2626'; } return; }
    addBtn.disabled = true;
    const res = await api('/kpi-month/custom', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    addBtn.disabled = false;
    if (res.ok) { flashSaved(); render(); }
    else if (m) { m.textContent = t(res.status === 400 ? 'repBadNum' : 'loginFail'); m.style.color = '#dc2626'; }
  };
  card.querySelectorAll('[data-mkdel]').forEach(b => b.onclick = async () => {
    if (!b.classList.contains('ask')) {
      b.classList.add('ask'); b.textContent = t('mkDelAsk');
      setTimeout(() => { if (b.isConnected) { b.classList.remove('ask'); b.textContent = t('mkDel'); } }, 4000);
      return;
    }
    const res = await api(`/kpi-month/custom/${b.dataset.mkdel}`, { method: 'DELETE' });
    if (res.ok) { flashSaved(); render(); }
  });
  // 지난달 목표 복사 — 지금 목표를 덮으니 두 번 눌러야 한다
  const cp = card.querySelector('[data-mkcopy]');
  if (cp) cp.onclick = async () => {
    if (!cp.classList.contains('ask')) {
      cp.classList.add('ask'); cp.textContent = t('mkCopyAsk');
      setTimeout(() => { if (cp.isConnected) { cp.classList.remove('ask'); cp.textContent = t('mkCopy'); } }, 4000);
      return;
    }
    const res = await api('/kpi-month/copy', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ site: s.site, month }) });
    if (!res.ok) { say('loginFail', true); return; }
    const j = await res.json();
    flashSaved(); await render();
    say(j.had_prev ? 'mkCopied' : 'mkCopiedDefault');
  };
}

// ---- 직무별 일주일 업무표 (모든 파트) ----
const WHEN_DAYS = ['월', '화', '수', '목', '금', '토'];
// 매일 하는 일 / 요일별 / 매월 로 나눈다
function tableGroups(tasks) {
  const daily = [], byDay = {}, monthly = [];
  for (const x of tasks) {
    const ds = String(x.when || '').split('·');
    if (ds.every(d => WHEN_DAYS.includes(d))) ds.forEach(d => (byDay[d] = byDay[d] || []).push(x));   // 월·수·금 은 세 요일에 다
    else if (String(x.when).startsWith('매월')) monthly.push(x);
    else daily.push(x);
  }
  return { daily, byDay, monthly };
}
function tableRow(x, editable) {
  const when = LANG === 'mn' ? (x.when_mn || x.when) : x.when;
  return `<div class="trow"><span class="tag tpl">${escapeHtml(when)}</span><span class="tx">${escapeHtml(LANG === 'mn' ? (x.mn || x.ko) : x.ko)}` +
    `${x.photo ? ' 📷' : ''}${x.custom ? ` <span class="tag new">${t('tableNew')}</span>` : ''}` +
    `${x.out ? ` <span class="m">→ ${escapeHtml(x.out)}</span>` : ''}${exBtn(x.ex)}</span>` +
    (editable ? `<button class="tedt" data-tedt="${escapeHtml(x.ko)}" title="${t('tableEdit')}">✎</button><button class="tdel" data-tdel="${escapeHtml(x.ko)}" title="${t('tableDel')}">×</button>` : '') + `</div>`;
}
// 업무 한 줄 고치기 칸
function tableEditRow(x) {
  const ws = (WHEN_OPTS || ['매일']).slice();
  if (!ws.includes(x.when)) ws.unshift(x.when);
  const opts = ws.map(w => `<option value="${escapeHtml(w)}" ${w === x.when ? 'selected' : ''}>${escapeHtml(w)}</option>`).join('');
  return `<div class="tedit tedrow"><div class="row"><select class="eWhen">${opts}</select>
    <select class="ePhoto">${phOptions(x.photo)}</select></div>
    <input class="eKo" value="${escapeHtml(x.ko)}" placeholder="${t('tableKo')}"><input class="eMn" value="${escapeHtml(x.mn && x.mn !== x.ko ? x.mn : '')}" placeholder="${t('tableMn')}">
    <button class="save eSave">${t('tableSave')}</button> <button class="mini eCancel">${t('tableCancel')}</button><span class="m eMsg"></span></div>`;
}
let WHEN_OPTS = null;
function tableEditor(job) {
  const opts = (WHEN_OPTS || ['매일']).map(w => `<option value="${escapeHtml(w)}">${escapeHtml(w)}</option>`).join('');
  const rem = (job.removed || []);
  return `<div class="tedit"><b>➕ ${t('tableAdd')}</b>
    <div class="row"><select id="teWhen">${opts}</select>
    <select id="tePhoto">${phOptions('')}</select></div>
    <input id="teKo" placeholder="${t('tableKo')}"><input id="teMn" placeholder="${t('tableMn')}">
    <button class="save" id="teAdd">${t('tableAddBtn')}</button><span id="teMsg" class="m"></span>` +
    (rem.length ? `<div class="trem"><b>${t('tableRemoved')}</b>` + rem.map(r => `<div class="trow"><span class="tag tpl">${escapeHtml(r.when)}</span><span class="tx">${escapeHtml(r.ko)}</span><button class="mini" data-trest="${escapeHtml(r.ko)}">↩ ${t('tableRestore')}</button></div>`).join('') + `</div>` : '') +
    `</div>`;
}
function jobTableHtml(job) {
  if (!job) return `<div class="empty">${t('noEntry')}</div>`;
  const g = tableGroups(job.tasks);
  const sec = (title, rows) => rows.length ? `<div class="tsec"><h4>${title} <span class="m">${rows.length}</span></h4>${rows.map(x => tableRow(x, job.editable)).join('')}</div>` : '';
  return `<div class="card jtable"><h3>${escapeHtml(LANG === 'mn' ? job.label_mn : job.label_ko)} <span class="m">${t('tableTotal', { n: job.tasks.length })}</span></h3>` +
    sec(t('tableDaily'), g.daily) +
    WHEN_DAYS.map(d => sec(t('tableDay', { d: t('dow' + (WHEN_DAYS.indexOf(d) + 1)) }), g.byDay[d] || [])).join('') +
    sec(t('tableMonthly'), g.monthly) + (job.editable ? tableEditor(job) : '') + `</div>`;
}
let JOBTABLE = null;
// 오늘·현황 화면의 체크리스트 줄을 바로 고치기 — 업무표를 고칠 수 있는 사람(대표·사장님·총매니저·매니저)만
async function ensureJobTable() {
  if (JOBTABLE || !(state.isBoss || state.managerSite)) return;
  try {
    const [r, w] = await Promise.all([api('/jobtable'), WHEN_OPTS ? null : api('/jobtable/when')]);
    if (w && w.ok) WHEN_OPTS = await w.json();
    if (r && r.ok) JOBTABLE = await r.json();
  } catch (e) { /* 못 불러오면 ✎만 안 뜬다 */ }
}
function tplTask(it) {
  if (!JOBTABLE || !it || !it.tpl_key) return null;
  const at = it.tpl_key.indexOf('|');
  const key = it.tpl_key.slice(0, at), ko = it.tpl_key.slice(at + 1);
  const job = JOBTABLE.find(j => j.key === key);
  const task = job && job.editable && job.tasks.find(x => x.ko === ko);
  return task ? { key, task } : null;
}
function tplEditBtn(it) {
  return tplTask(it) ? `<button class="tedt" data-tpledit="${escapeHtml(it.tpl_key)}" title="${t('tableEdit')}">✎</button>` : '';
}
function tplTapAttr(it) {
  return tplTask(it) ? ` data-tpledit="${escapeHtml(it.tpl_key)}" role="button" style="cursor:pointer"` : '';
}
function bindTplEdit(root) {
  root.querySelectorAll('[data-tpledit]').forEach(b => b.onclick = (e) => {
    if (e && e.target && e.target.closest && e.target.closest('.exBtn, a, .cam, input')) return;   // 예시 버튼·사진은 그대로
    const f = tplTask({ tpl_key: b.dataset.tpledit });
    const row = b.closest('.item, .ov');
    if (!f || !row) return;
    if (row.nextElementSibling && row.nextElementSibling.classList.contains('tedrow')) { row.nextElementSibling.remove(); return; }
    row.insertAdjacentHTML('afterend', tableEditRow(f.task));
    const ed = row.nextElementSibling;
    ed.insertAdjacentHTML('afterbegin', `<div class="hint">${t('tplEditHint')}</div>`);
    ed.querySelector('.eCancel').onclick = () => ed.remove();
    ed.querySelector('.eSave').onclick = async () => {
      const body = { old_ko: f.task.ko, when: ed.querySelector('.eWhen').value, ko: ed.querySelector('.eKo').value,
        mn: ed.querySelector('.eMn').value, photo: ed.querySelector('.ePhoto').value };
      const r = await api(`/jobtable/${encodeURIComponent(f.key)}/tasks`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const m = ed.querySelector('.eMsg');
      if (r.ok) { JOBTABLE = null; flashSaved(); render(); }
      else if (m) { m.style.color = '#dc2626'; m.textContent = r.status === 409 ? t('tableDup') : t('tableNeedText'); }
    };
  });
}
async function renderJobTable() {
  const el = $('#content');
  if (!JOBTABLE) {
    const [r, w] = await Promise.all([api('/jobtable'), api('/jobtable/when'), loadGuide()]);
    if (w && w.ok) WHEN_OPTS = await w.json();
    if (r.status === 401) { location.reload(); return; }
    if (!r.ok) { el.innerHTML = `<div class="empty">${t('noEntry')}</div>`; return; }
    JOBTABLE = await r.json();
  }
  if (!state.tableJob || !JOBTABLE.some(j => j.key === state.tableJob)) state.tableJob = state.myJob || JOBTABLE[0].key;
  const opts = JOBTABLE.map(j => `<option value="${escapeHtml(j.key)}" ${j.key === state.tableJob ? 'selected' : ''}>${escapeHtml(LANG === 'mn' ? j.label_mn : j.label_ko)}</option>`).join('');
  el.innerHTML = `<div class="tpick"><select id="tableJob">${opts}</select></div>` +
    jobTableHtml(JOBTABLE.find(j => j.key === state.tableJob)) + rulesHtml();
  $('#tableJob').onchange = (e) => { state.tableJob = e.target.value; renderJobTable(); };
  bindExBtns(el);
  const reload = async () => { JOBTABLE = null; await renderJobTable(); };
  const key = encodeURIComponent(state.tableJob);
  const curJob = JOBTABLE.find(j => j.key === state.tableJob);
  el.querySelectorAll('[data-tedt]').forEach(b => b.onclick = () => {
    const x = curJob.tasks.find(y => y.ko === b.dataset.tedt);
    const row = b.closest('.trow');
    if (!x || !row) return;
    row.insertAdjacentHTML('afterend', tableEditRow(x));
    const ed = row.nextElementSibling;
    row.style.display = 'none';
    ed.querySelector('.eCancel').onclick = () => { ed.remove(); row.style.display = ''; };
    ed.querySelector('.eSave').onclick = async () => {
      const body = { old_ko: x.ko, when: ed.querySelector('.eWhen').value, ko: ed.querySelector('.eKo').value,
        mn: ed.querySelector('.eMn').value, photo: ed.querySelector('.ePhoto').value };
      const r = await api(`/jobtable/${key}/tasks`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const m = ed.querySelector('.eMsg');
      if (r.ok) { flashSaved(); reload(); }
      else if (m) { m.style.color = '#dc2626'; m.textContent = r.status === 409 ? t('tableDup') : t('tableNeedText'); }
    };
  });
  el.querySelectorAll('[data-tdel]').forEach(b => b.onclick = async () => {
    const r = await api(`/jobtable/${key}/tasks`, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ko: b.dataset.tdel }) });
    if (r.ok) { flashSaved(); reload(); }
  });
  const add = async (body) => {
    const r = await api(`/jobtable/${key}/tasks`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const m = $('#teMsg');
    if (r.ok) { flashSaved(); reload(); }
    else if (m) { m.style.color = '#dc2626'; m.textContent = r.status === 409 ? t('tableDup') : t('tableNeedText'); }
  };
  const ab = el.querySelector('#teAdd');
  if (ab) ab.onclick = () => add({ when: $('#teWhen').value, ko: $('#teKo').value, mn: $('#teMn').value, photo: $('#tePhoto').value });
  el.querySelectorAll('[data-trest]').forEach(b => b.onclick = () => add({ ko: b.dataset.trest }));
}

// ---- 업무표 예시·규칙 ----
let GUIDE = null;
async function loadGuide() {
  if (GUIDE) return GUIDE;
  try { const r = await api('/guide'); if (r.ok) GUIDE = await r.json(); } catch (e) { /* 없으면 버튼만 안 뜬다 */ }
  return GUIDE;
}
function exBtn(ex) {
  return ex ? ` <button type="button" class="exBtn" data-ex="${escapeHtml(ex)}">${escapeHtml(ex.replace('예시', t('exLabel')))}</button>` : '';
}
function exHtml(no) {
  const e = GUIDE && GUIDE.examples && GUIDE.examples[no];
  if (!e) return '';
  return `<div class="exbox"><div class="exhead"><b>${escapeHtml(no.replace('예시', t('exLabel')))}</b> · ${escapeHtml(e.who)} · ${escapeHtml(e.what)}` +
    `<button type="button" class="exClose">×</button></div><pre>${escapeHtml(LANG === 'mn' ? e.mn : e.ko)}</pre></div>`;
}
// 예시 버튼: 누르면 그 줄 아래에 예시가 펼쳐진다 (다시 누르면 닫힘)
function bindExBtns(root) {
  root.querySelectorAll('.exBtn').forEach(b => b.onclick = (ev) => {
    ev.stopPropagation();
    const host = b.closest('.item, .mtask div, .ov, .trow') || b.parentNode;
    const open = host.nextElementSibling;
    if (open && open.classList && open.classList.contains('exbox')) { open.remove(); return; }
    host.insertAdjacentHTML('afterend', exHtml(b.dataset.ex));
    const box = host.nextElementSibling;
    if (box) { const c = box.querySelector('.exClose'); if (c) c.onclick = () => box.remove(); }
  });
}
function rulesHtml() {
  const rules = (GUIDE && GUIDE.rules) || [];
  if (!rules.length) return '';
  return `<details class="rules"><summary>📖 ${t('rulesTitle')}</summary><ol>` +
    rules.map(r => `<li>${escapeHtml(LANG === 'mn' ? r.mn : r.ko)}</li>`).join('') + `</ol></details>`;
}

// 직무 체크리스트 (업무표에서 매일 자동으로 들어오는 항목)
// 체크리스트 중 '원인'을 적으라는 줄은 메모 칸을 '원인 칸'으로 눈에 띄게 보여준다
function isCauseLine(it) { return !!(it && it.tpl_key && /원인/.test(it.title || '')); }
// 사진이 있어야 끝나는 줄: req = 사진 1장, link = 사진 또는 링크(메모 칸), two = 전·후 2장
const PH_NEW = ['all', 'req', 'link', 'two', 'pair'];
const PH_LINK = /https?:\/\/[^\s<>"']+/i;
function phShort(it) {   // 아직 모자라면 안내 문구, 됐으면 ''
  const n = (it.photos || []).length;
  if (it.tpl_photo === 'all') return '';   // 모든 줄이 사진 필수라 줄마다 쓰지 않고 맨 위 카드(clockphoto.js)에 한 번만
  if (it.tpl_photo === 'two') return n >= 2 ? '' : t('phNeedTwo', { n });
  if (it.tpl_photo === 'pair') return n >= 2 ? '' : t('phNeedPair', { n });
  if (it.tpl_photo === 'link') return (n || PH_LINK.test(it.memo || '')) ? '' : t('phNeedLink');
  return n ? '' : t('phNeed');
}
function phOptions(cur) {
  return [['', t('tableNoPhoto')], ['open', '📷 ' + t('repOpen')], ['close', '📷 ' + t('repClose')], ['req', '📷 ' + t('phOptReq')], ['link', '🔗 ' + t('phOptLink')], ['two', '📷 ' + t('phOptTwo')], ['pair', '📷 ' + t('phOptPair')],
    ['contact', '📝 ' + t('frmContact')], ['sales', '📝 ' + t('frmSales')], ['inspect', '📝 ' + t('frmInspect')]]
    .map(([v, l]) => `<option value="${v}"${(cur || '') === v ? ' selected' : ''}>${l}</option>`).join('');
}
function tplText(it) { return (LANG === 'mn' && it.tpl_mn) ? it.tpl_mn : (it.title || ''); }
function isRepeat(it) { return !!it && typeof it.tpl_key === 'string' && it.tpl_key.startsWith('my|'); }
function tplWhen(it) { if (isRepeat(it)) return t('repeatTag'); return (LANG === 'mn' && it.tpl_when_mn) ? it.tpl_when_mn : (it.tpl_when || ''); }
function chkHead(items) {
  const c = (items || []).filter(i => i.tpl_key);
  if (!c.length) return '';
  const done = c.filter(i => i.done).length;
  const rules = rulesHtml();
  const pct = Math.round(done / c.length * 100);
  return rules + `<div class="chkhead">📋 ${t('checklist')} <b>${done}/${c.length}</b><div class="bar"><i style="width:${pct}%"></i></div></div>`;
}
// ---- 오픈·마감 인증 사진 ----
function photoThumbs(list) {
  return (list || []).map(p => `<a class="thumb" href="${API}/photo/${p.id}" target="_blank" rel="noopener"><img src="${API}/photo/${p.id}" loading="lazy" alt=""><span>${escapeHtml(p.at)}</span></a>`).join('');
}
// 오픈 사진: 출근 몇 분 뒤에 찍었나
function openBadge(o) {
  if (!o) return '';
  if (o.minutes == null) return `<span class="pbad warn">${t('photoNoIn')}</span>`;
  return `<span class="pbad ${o.ok ? 'ok' : 'late'}">${t(o.ok ? 'photoOpenOk' : 'photoOpenLate', { ci: o.check_in, m: o.minutes })}</span>`;
}
function photoBlock(it, past) {
  const n = (it.photos || []).length;
  const isNew = PH_NEW.includes(it.tpl_photo);
  const opt = !it.tpl_photo;   // 출근·마감 줄·일반 줄 — 찍어도 되고 안 찍어도 된다
  const etc = !it.tpl_photo && !it.tpl_photo_opt;   // 일반 줄: 오늘 것만, 갤러리 사진도 된다
  const cam = (!past && !state.isBoss && n < 4 && (!etc || (it.item_date === kst(0) && it.id)))
    ? `<label class="cam${opt ? ' opt' : ''}">${n ? t('photoMore') : (opt ? t('photoAdd') : t(isNew ? 'phAdd' : 'photoTake'))}<input class="camIn" type="file" accept="image/*"${(etc || isNew) ? ' data-gal="1"' : ' capture="environment"'}${it.tpl_photo === 'all' ? ' data-small="1"' : ''} hidden></label>` : '';
  const short = isNew ? phShort(it) : '';
  const need = isNew ? (short ? `<span class="pbad warn">${short}</span>` : '') : (!n && !opt) ? `<span class="pbad warn">${t(it.tpl_photo === 'close' ? 'photoNeedClose' : 'photoNeedOpen')}</span>` : '';
  if (etc && !cam && !n) return '';
  return `<div class="pblock">${cam}${need}${it.tpl_photo === 'open' ? openBadge(it.open) : ''}<span class="pmsg"></span><div class="thumbs">${photoThumbs(it.photos)}</div></div>`;
}
// 찍은 사진을 줄이고 아래에 이름·날짜·시각을 찍어 넣는다
async function stampPhoto(file, label, max, q) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, bad) => { const im = new Image(); im.onload = () => ok(im); im.onerror = bad; im.src = url; });
    const sc = Math.min(1, (max || 1280) / Math.max(img.width, img.height));
    const w = Math.round(img.width * sc), h = Math.round(img.height * sc);
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0, w, h);
    const band = Math.max(30, Math.round(h * 0.06));
    g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(0, h - band, w, band);
    g.fillStyle = '#fff'; g.font = `bold ${Math.round(band * 0.5)}px sans-serif`; g.textBaseline = 'middle';
    const d = new Date(), p = n => String(n).padStart(2, '0');
    g.fillText(`${label} · ${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`, Math.round(band * 0.3), h - band / 2);
    return c.toDataURL('image/jpeg', q || 0.72);
  } finally { URL.revokeObjectURL(url); }
}
async function uploadPhoto(node, id, file) {
  const msg = node.querySelector('.pmsg');
  const say = (k, bad) => { if (msg) { msg.textContent = t(k); msg.style.color = bad ? '#F87171' : '#F0CD75'; } };
  // 갤러리의 옛 사진은 안 받는다 (오픈·마감 인증만 — 일반 보고 사진은 갤러리 OK)
  const gal = node.querySelector('.camIn')?.dataset.gal === '1';
  if (!gal && file.lastModified && Date.now() - file.lastModified > 10 * 60 * 1000) { say('photoOld', true); return; }
  say('photoUp');
  try {
    const small = node.querySelector('.camIn')?.dataset.small === '1';   // 할 일마다 올리는 사진은 작게 (서버 저장 공간)
    const data = await stampPhoto(file, state.name || '', small ? 1024 : 0, small ? 0.6 : 0);
    const r = await api(`/items/${id}/photo`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ data, shot_at: file.lastModified || Date.now() }) });
    if (!r.ok) { const e = await r.json().catch(() => ({})); say(e.error === 'old_photo' ? 'photoOld' : e.error === 'open_first' ? 'cphFirst' : 'photoFail', true);
      if (e.error === 'open_first') document.querySelector('.cphCard')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return; }
    flashSaved(); render();
  } catch (e) { say('photoFail', true); }
}

function renderTplItem(it) {
  const past = viewLocked();
  const pic = !!it.tpl_photo;
  return `<div class="item tpl ${it.done ? 'done' : ''}${pic ? ' pic' : ''}" data-id="${it.id}">
    <input type="checkbox" ${it.done ? 'checked' : ''} ${(past || ((pic || it.tpl_form) && !state.isBoss)) ? 'disabled' : ''}>
    <span class="tx"${past ? '' : tplTapAttr(it)}><span class="tag tpl">${escapeHtml(tplWhen(it))}</span>${escapeHtml(tplText(it))}${exBtn(it.tpl_ex)}</span>
    ${past ? '' : (isRepeat(it) ? `<button class="repoff" data-repoff="${escapeHtml(it.tpl_key.slice(3))}">${t('repeatOff')}</button>` : tplEditBtn(it))}
    ${it.tpl_photo === 'link'
      ? `<input class="memo cause" data-link="1" inputmode="url" value="${escapeHtml(it.memo || '')}" placeholder="${t('phLinkPh')}" ${past ? 'readonly' : ''}>`
      : isCauseLine(it)
      ? `<input class="memo cause" value="${escapeHtml(it.memo || '')}" placeholder="${t('causePh')}" ${past ? 'readonly' : ''}>`
      : `<input class="memo" value="${escapeHtml(it.memo || '')}" placeholder="${t('memo')}" ${past ? 'readonly' : ''}>`}
    ${it.tpl_form ? `<div class="frm" data-frm="${it.id}" data-notr></div>` : ''}
    ${photoBlock(it, past && !(typeof ptsLate === 'function' && ptsLate(it)))}
  </div>`;
}

function isLongMemo(m) { return !!m && (String(m).includes(String.fromCharCode(10)) || String(m).length > 40); }
function renderCheckItem(it) {
  if (it.tpl_key) return renderTplItem(it);
  // 사장님이 내린 지시는 직원이 지울 수 없다 (완료 체크·메모는 가능)
  // 지난 날짜는 직원이 아예 못 건드린다
  const past = viewLocked();
  // 못 끝내서 따라온 지난 할 일 — 완료 체크만 되고, 글은 지난 기록이라 직원은 못 고친다
  const carried = it.item_date && it.item_date !== itemDateFor(state.period);
  const frozen = past || (carried && !state.isBoss);
  const locked = frozen || (it.from_boss && !state.isBoss);
  // 대표 지시는 제목·내용이 길고 여러 줄이라 한 줄 칸에 넣지 않고 펼쳐서 보여 준다 (2026-12-07 "지시가 한 줄로 나와서 잘 안 보여")
  if (it.from_boss && (locked || isLongMemo(it.memo))) {
    return `<div class="item boss bossx ${it.done ? 'done' : ''}${carried ? ' carry' : ''}" data-id="${it.id}">
    <input type="checkbox" ${it.done ? 'checked' : ''} ${past ? 'disabled' : ''}>
    <div class="bx">${carried ? `<span class="from">${dayTag(it.item_date)}</span>` : ''}<span class="tag">${t('boss1')}</span>
      ${locked ? `<div class="btitle">${escapeHtml(it.title || '')}</div>` : `<textarea class="ti" rows="2" placeholder="${t('todo')}">${escapeHtml(it.title || '')}</textarea>`}
      ${(locked || frozen) ? (it.memo ? `<div class="bmemo">${escapeHtml(it.memo)}</div>` : '')
        : `<textarea class="memo bmemo" placeholder="${t('memo')}">${escapeHtml(it.memo || '')}</textarea>`}
      ${typeof apgLine === 'function' ? apgLine(it, past) : ''}
    </div>
    ${locked ? '' : '<button class="del">×</button>'}
    ${photoBlock(it, past)}
  </div>`;
  }
  return `<div class="item ${it.done ? 'done' : ''}${it.from_boss ? ' boss' : ''}${carried ? ' carry' : ''}" data-id="${it.id}">
    <input type="checkbox" ${it.done ? 'checked' : ''} ${past ? 'disabled' : ''}>
    ${carried ? `<span class="from">${dayTag(it.item_date)}</span>` : ''}
    ${it.from_boss ? `<span class="tag">${t('boss1')}</span>` : ''}
    <input class="ti" value="${escapeHtml(it.title || '')}" placeholder="${t('todo')}" ${locked ? 'readonly' : ''}>
    <input class="memo" value="${escapeHtml(it.memo || '')}" placeholder="${t('memo')}" ${frozen ? 'readonly' : ''}>
    ${locked ? '' : '<button class="del">×</button>'}
    ${photoBlock(it, past)}
    ${it.from_boss && typeof apgLine === 'function' ? apgLine(it, past) : ''}
  </div>`;
}
function bindCheckItem(node) {
  const id = node.dataset.id;
  if (typeof apgBind === 'function') apgBind(node);   // 지시 진행 상황 (기록 보기는 지난 날짜도)
  if (viewLocked()) return;                     // 지난 날짜는 아무것도 연결하지 않는다
  node.querySelector('input[type=checkbox]').onchange = (e) => patch(id, { done: e.target.checked }).then(render);
  const cam = node.querySelector('.camIn');
  if (cam) cam.onchange = (e) => { const f = e.target.files && e.target.files[0]; if (f) uploadPhoto(node, id, f); };
  const ti = node.querySelector('.ti');
  if (ti && !ti.readOnly) ti.onblur = (e) => patch(id, { title: e.target.value });
  const mm = node.querySelector('.memo');
  if (mm && !mm.readOnly) mm.onblur = (e) => {
    if (mm.dataset.link !== '1') return patch(id, { memo: e.target.value });
    if (e.target.value !== mm.defaultValue) patch(id, { memo: e.target.value }).then(render);   // 링크를 적으면 서버가 완료 처리
  };
  const del = node.querySelector('.del');
  if (del) del.onclick = () => api(`/items/${id}`, { method: 'DELETE' }).then(render);
}
// 매일 반복 할 일 — 넣기·끄기
function bindRepeat(el) {
  const btn = el.querySelector('#repBtn'), inp = el.querySelector('#repIn');
  if (btn && inp) {
    const go = async () => {
      const title = inp.value.trim();
      if (!title) { inp.focus(); return; }
      btn.disabled = true;
      const body = { title };
      if (state.isBoss) body.staff_id = state.targetStaff;
      const r = await api('/repeat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
      btn.disabled = false;
      if (r && r.ok) { flashSaved(); render(); } else { inp.style.borderColor = '#dc2626'; }
    };
    btn.onclick = go;
    inp.onkeydown = e => { if (e.key === 'Enter') go(); };
  }
  el.querySelectorAll('[data-repoff]').forEach(b => b.onclick = async (e) => {
    e.stopPropagation();
    if (!b.classList.contains('ask')) {
      b.classList.add('ask'); b.textContent = t('repeatOffAsk');
      setTimeout(() => { if (b.isConnected) { b.classList.remove('ask'); b.textContent = t('repeatOff'); } }, 4000);
      return;
    }
    const r = await api(`/repeat/${b.dataset.repoff}/off`, { method: 'POST' }).catch(() => null);
    if (r && r.ok) render();
  });
}
// 매니저 「해야 할 일」 맨 위: 일일보고 · KPI 설정 상태 (2026-12-07 "KPI를 잘 설정하는 게 더 중요")
async function mgrTodoCard() {
  const date = kst(), month = date.slice(0, 7);
  const get = p => api(p).then(r => r.ok ? r.json() : null).catch(() => null);
  const [d, mo, wk, sc] = await Promise.all([get(`/daily?date=${date}`), get(`/kpi-month?month=${month}`), get(`/weekly?week=${weekStart()}`), get(`/mscore?month=${month}`)]);
  const rows = [];
  const line = (ok, text, go) => rows.push(`<div class="mtd ${ok ? 'ok' : 'no'}"><span>${ok ? '✅' : '⬜'} ${escapeHtml(text)}</span>${ok ? '' : `<button data-mtgo="${go}">${t('mtGo')}</button>`}</div>`);
  const mine = s => (d && d.editable ? d.editable : []).includes(s);
  for (const s of (d && d.sites) || []) if (mine(s.site)) line(!!(s.report || s.by_check), t((s.report || s.by_check) ? 'mtDailyDone' : 'mtDaily', { s: t(SITE_KEY[s.site] || 'siteFit') }), 'rep');
  for (const s of (mo && mo.sites) || []) {
    if (mo.editable && !mo.editable.includes(s.site)) continue;
    const empty = s.items.filter(i => i.target == null).length;
    line(!empty, empty ? t('mtMonthEmpty', { s: t(SITE_KEY[s.site] || 'siteFit'), n: empty }) : t('mtMonthOk', { s: t(SITE_KEY[s.site] || 'siteFit') }), 'mkpi');
  }
  for (const s of (wk && wk.sites) || []) {
    if (wk.editable && !wk.editable.includes(s.site)) continue;
    line(!!s.kpi, t(s.kpi ? 'mtWeekOk' : 'mtWeek', { s: t(SITE_KEY[s.site] || 'siteFit') }), 'kpi');
  }
  for (const c of (sc && sc.cards) || []) {
    if (sc.editable && !sc.editable.includes(c.role)) continue;
    line(!c.missing, c.missing ? t('mtScore', { s: LANG === 'mn' ? c.label_mn : c.label, n: c.missing }) : t('mtScoreOk', { s: LANG === 'mn' ? c.label_mn : c.label }), 'mscore');
  }
  // 🤝 B2B — 한눈에와 같은 칸(home.js hmB2bHtml). 총매니저는 두 사업장, 매니저는 자기 사업장 (2026-12-10)
  const b2b = typeof hmB2bHtml === 'function' ? ((d && d.sites) || []).map(s => {
    const h = hmB2bHtml(s, mo && mo.sites ? mo.sites.find(x => x.site === s.site) : null, LANG === 'mn');
    return h ? `<div class="lbl" style="margin-top:8px">🏢 ${t(SITE_KEY[s.site] || 'siteFit')}</div>${h}` : '';
  }).join('') : '';
  if (!rows.length && !b2b) return '';
  return `<div class="card mtodo"><b>🎯 ${t('mtTitle')}</b><div class="m" style="margin:2px 0 6px">${t('mtHint')}</div>${rows.join('')}${b2b}</div>`;
}
// KPI 화면에서 「저장」 버튼을 누르면 저장한 내용이 들어간 「KPI 한눈에」로 간다 (2026-12-07 대표 요청)
//   칸에서 나갈 때의 자동 저장은 화면을 그대로 둔다 (입력 중에 화면이 바뀌면 안 되니까)
async function goKAll(from) {
  if (tabHidden('kall')) return false;
  state.kaSaved = { from, at: nowHM() };
  state.kaOffset = 0;
  state.period = 'kall';
  await render();
  return true;
}
// 대표 「내 업무」 맨 위: 내가 체크해야 할 것 — 기록을 보고 자동으로 ✅/⬜ (2026-12-07 "내가 체크해야 할 사항")
async function bossCheckHtml() {
  const date = kst(), month = date.slice(0, 7);
  const get = p => api(p).then(r => r.ok ? r.json() : null).catch(() => null);
  const [d, wk, sc, asg, ov] = await Promise.all([get(`/daily?date=${date}`), get(`/weekly?week=${weekStart()}`), get(`/mscore?month=${month}`),
    get('/assigned?days=30'), get(`/overview?period=today&date=${date}`)]);
  const rows = [];
  const line = (ok, text, go, wait) => rows.push(`<div class="mtd ${ok ? 'ok' : 'no'}"><span>${ok ? '✅' : (wait ? '⏳' : '⬜')} ${escapeHtml(text)}</span>${ok ? '' : `<button data-bcgo="${go}">${t(wait ? 'bcSee' : 'bcDo')}</button>`}</div>`);
  const sn = s => t(SITE_KEY[s] || 'siteFit');
  for (const s of (d && d.sites) || []) {
    if (!s.report && s.by_check) line(true, t('mtDailyDone', { s: sn(s.site) }), 'rep');   // 체크만 해도 보고 처리
    else if (!s.report) line(false, t('bcDailyWait', { s: sn(s.site) }), 'rep', true);
    else line(!!s.report.boss_ok, t(s.report.boss_ok ? 'bcDailyOk' : 'bcDaily', { s: sn(s.site) }), 'rep');
  }
  for (const s of (wk && wk.sites) || []) {
    if (!s.kpi) line(false, t('bcWeekWait', { s: sn(s.site) }), 'kpi', true);
    else line(!!s.kpi.boss_ok, t(s.kpi.boss_ok ? 'bcWeekOk' : 'bcWeek', { s: sn(s.site) }), 'kpi');
  }
  for (const c of (sc && sc.cards) || []) {
    const nm = LANG === 'mn' ? c.label_mn : c.label;
    if (!c.submitted_at) line(false, t('bcScoreWait', { s: nm }), 'mscore', true);
    else line(!!c.boss_ok, t(c.boss_ok ? 'bcScoreOk' : 'bcScore', { s: nm }), 'mscore');
  }
  const open = asg ? asg.items.filter(i => !i.done).length : 0;
  line(!open, open ? t('bcAsg', { n: open }) : t('bcAsgOk'), 'asg');
  const zero = (ov || []).filter(r => r.staff_id !== state.myId && (r.items || []).length && !(r.items || []).some(i => i.done)).length;
  line(!zero, zero ? t('bcZero', { n: zero }) : t('bcZeroOk'), 'people');
  const todo = rows.filter(r => r.includes('class="mtd no"')).length;
  return `<div class="card mtodo"><h3>☑️ ${t('bcTitle')} <span class="cnt">${t('bcLeft', { n: todo })}</span></h3><div class="m" style="margin-bottom:6px">${t('bcHint')}</div>${rows.join('')}</div>`;
}
// 대표 「내 업무」: 내가 보낸 지시 전부 — 안 끝난 것 먼저, 사람·날짜·내용·완료 (2026-12-07)
async function myAssignedHtml() {
  const r = await api('/assigned?days=3650').catch(() => null);   // 보낸 지시 전부 (2026-12-08 대표 요청)
  const d = r && r.ok ? await r.json() : null;
  if (!d) return '';
  const f = state.maF || 'all';
  const all = d.items.filter(i => !i.done).concat(d.items.filter(i => i.done));   // 안 끝난 것 먼저, 그 안에선 최신 먼저
  const open = all.filter(i => !i.done), done = all.filter(i => i.done);
  const list = f === 'open' ? open : f === 'done' ? done : all;
  const byPerson = {};
  for (const i of open) byPerson[i.name] = (byPerson[i.name] || 0) + 1;
  const ppl = Object.entries(byPerson).sort((a, b) => b[1] - a[1]).map(([n, c]) => `<span class="st bad">${escapeHtml(n)} ${c}</span>`).join(' ');
  const rows = list.map(i => {
    const [, m, dd] = i.item_date.split('-').map(Number);
    return `<div class="ma ${i.done ? 'done' : ''}">` +
      `<button class="mk hchk" data-odone="${i.id}" data-to="${i.done ? 0 : 1}">${i.done ? '✓' : '○'}</button>` +
      `<div class="mabody"><div class="mahead"><b>${escapeHtml(i.name)}</b> <span class="m">${m}/${dd}${i.auto ? ' · ' + t('maAuto') : ''}</span></div>` +
      `<div class="matitle">${escapeHtml(i.title || '')}</div>` +
      (typeof apgBadge === 'function' ? `<div style="margin-top:3px">${apgBadge(i)}</div>` : '') +
      (i.memo ? `<details class="bmemo-d"><summary>${t('bossMemoOpen')}</summary><div class="bmemo">${escapeHtml(i.memo)}</div></details>` : '') +
      `</div></div>`;
  }).join('');
  return `<div class="card" id="maList" style="border:2px solid #fbbf24"><h3>📌 ${t('maTitle')}</h3>` +
    `<div class="m">${t('maHint')}</div>` +
    (ppl ? `<div style="margin:6px 0;line-height:2">${t('maOpenBy')} ${ppl}</div>` : '') +
    `<div class="subnav" style="padding:6px 0">` +
    [['open', t('maOpen', { n: open.length })], ['done', t('maDone', { n: done.length })], ['all', t('maAll', { n: all.length })]]
      .map(([k, l]) => `<button data-maf="${k}" class="${f === k ? 'on' : ''}">${l}</button>`).join('') + `</div>` +
    (rows || `<div class="empty">${t('maNone')}</div>`) + `</div>`;
}
function bindMyAssigned(el) {
  el.querySelectorAll('[data-maf]').forEach(b => b.onclick = () => { state.maF = b.dataset.maf; render(); });
  el.querySelectorAll('.ma [data-odone]').forEach(b => b.onclick = async () => { await patch(b.dataset.odone, { done: b.dataset.to === '1' }); render(); });
}
// 대표: 매니저를 골랐을 때 보이는 그 사업장 일일보고 (보기만 — 확인·코멘트는 일일보고 탭에서)
async function bossMgrDailyHtml(staffId, date) {
  if (!state.staffJobs) {
    const r = await api('/staff').catch(() => null);
    const rows = r && r.ok ? await r.json() : [];
    state.staffJobs = Object.fromEntries(rows.map(u => [u.id, u.job || '']));
  }
  const job = state.staffJobs[staffId] || '';
  const sites = job === '총매니저' ? ['피트니스', '센터'] : job === '피트-매니저' ? ['피트니스'] : job === '센터-매니저' ? ['센터'] : [];
  if (!sites.length) return '';
  const r = await api(`/daily?date=${date}`).catch(() => null);
  const d = r && r.ok ? await r.json() : null;
  if (!d) return '';
  return d.sites.filter(s => sites.includes(s.site)).map(s => {
    const rep = s.report;
    const badge = rep ? `<span class="badge ${rep.boss_ok ? 'on' : ''}">${rep.boss_ok ? t('repChecked') : t('repSubmitted')}</span>` : s.by_check ? `<span class="badge on">${t('repSubmitted')}</span>` : `<span class="badge">${t('repMissing')}</span>`;
    let body;
    if (!rep && s.by_check) body = (typeof drcCheckedHtml === 'function' ? drcCheckedHtml(s.checked, true) : '');
    else if (!rep) body = `<div class="hm-txt" style="color:#EB7A7A">${t('hmNoDailyYet')}</div>`;
    else {
      const total = [rep.cash, rep.card, rep.transfer].some(x => x != null) ? (rep.cash || 0) + (rep.card || 0) + (rep.transfer || 0) : null;
      const blk = (k) => rep[k] ? `<div class="m" style="margin-top:6px">${t('repS_' + k)}</div><div class="hm-txt">${escapeHtml(rep[k])}</div>` : '';
      body = `<div class="sum"><span>${t('repS_sales')} <b>${money(total)}</b></span><span>${t('repS_new')} <b>${rep.new_members ?? '-'}</b></span></div>` +
        blk('main_work') + blk('issues') + blk('tomorrow') +
        (rep.gm_comment ? `<div class="kv"><span>${t('repGmComment')}</span>${escapeHtml(rep.gm_comment)}</div>` : '') +
        (rep.boss_comment ? `<div class="kv"><span>${t('repBossComment')}</span>${escapeHtml(rep.boss_comment)}</div>` : '');
    }
    return `<div class="card rep" style="border:2px solid #6B5523"><h3>📊 ${t(SITE_KEY[s.site] || 'siteFit')} ${t('brTitle')}${badge}</h3>${body}` +
      `<button class="add" data-brgo="1" style="margin-top:8px">${t('brGo')}</button></div>`;
  }).join('');
}
async function addCheckItem() {
  await api('/items', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(bodyWithStaff({ period: state.period, item_date: itemDateFor(state.period), title: '', memo: '' })) });
  render();
}
function freeDraftKey() { return `freeDraft|${state.isBoss ? (state.targetStaff || 'me') : 'me'}|${state.period}|${itemDateFor(state.period)}`; }
async function saveFree(e) {
  const el = e.target;
  const msg = $('#freeMsg');
  const memo = el.value.trim();
  if (!memo) { if (msg) msg.textContent = '✏️ ' + t('freeEmpty'); return; }
  if (el.dataset.saving) return;
  el.dataset.saving = '1';
  if (msg) msg.textContent = '⏳ ' + t('freeSaving');
  try {
    const r = await api('/items', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(bodyWithStaff({ period: state.period, item_date: el.dataset.date || itemDateFor(state.period), memo })) });
    if (r.status === 401) { if (msg) msg.textContent = '❌ ' + t('svErrLogin'); return; }
    if (!r.ok) { if (msg) msg.textContent = '❌ ' + t('svErrServer', { s: r.status }); return; }
    localStorage.removeItem(freeDraftKey());
    const now = new Date(Date.now() + 8 * 3600000).toISOString().slice(11, 16);
    state.freeFlash = t('freeSavedNow', { at: now });
    flashSaved();
    render();   // 칸은 비우고 아래 목록에 나온다
  } catch (err) {
    if (msg) msg.textContent = '❌ ' + t('svErrNet');   // 실패하면 적은 글은 칸에 그대로 둔다
  } finally { delete el.dataset.saving; }
}
function patch(id, body) {
  return api(`/items/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(flashSaved);
}
function bodyWithStaff(body) {
  if (state.isBoss && state.targetStaff && state.targetStaff !== ALL) body.staff_id = state.targetStaff;
  return body;
}
function flashSaved() { const m = $('#savedMsg'); m.textContent = t('saved'); setTimeout(() => m.textContent = '', 1200); }

// ---- KPI 저장 공통: 인터넷 끊김까지 잡아서 화면에 결과를 남긴다 ----
// fetch 가 throw 하면(폰 데이터 끊김) 예전엔 버튼이 잠긴 채 아무 말도 없었다.
async function saveReq(path, method, body) {
  try {
    const r = await api(path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await r.json().catch(() => ({}));
    return { ok: r.ok, status: r.status, data };
  } catch (e) { return { ok: false, status: 0, data: {} }; }
}
function saveErrKey(res) {
  if (res.status === 0) return 'svErrNet';
  if (res.status === 401) return 'svErrLogin';
  if (res.status === 400) return 'svErrNum';
  if (res.status === 403) return res.data && res.data.error === 'past_locked' ? 'svErrPast' : 'svErrPerm';
  return 'svErrServer';
}
function nowHM() { return new Intl.DateTimeFormat('en-GB', { timeZone: BIZ_TZ, hour: '2-digit', minute: '2-digit' }).format(new Date()); }
// el: 메시지 칸. res: 'busy' | 'dirty' | saveReq 결과
function saveSay(el, res) {
  if (!el) return;
  el.classList.add('svmsg');
  if (res === 'busy') { el.textContent = '⏳ ' + t('svBusy'); el.style.color = '#A39E93'; return; }
  if (res === 'dirty') { el.textContent = '✏️ ' + t('svDirty'); el.style.color = '#F8A96D'; return; }
  if (res.ok) { el.textContent = '✅ ' + t('svDone', { at: nowHM() }); el.style.color = '#78EDA3'; flashSaved(); return; }
  el.textContent = '⚠ ' + t(saveErrKey(res), { s: res.status }); el.style.color = '#dc2626';
}
function escapeHtml(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

// ---- 이벤트 바인딩 ----
$('#staffLoginBtn').onclick = () => {
  const n = $('#nameSel').value;
  if (!n) { $('#loginErr').textContent = t('selectName'); return; }
  // 로그인 칸은 하나 — 이름 목록 맨 위 '사장님'을 고르면 사장님 비밀번호로 확인한다
  const pw = $('#staffPw').value;
  doLogin(n === BOSS_OPT ? { boss_pw: pw } : { name: n, password: pw }, $('#staffLoginBtn'));
};
$('#staffPw').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#staffLoginBtn').onclick(); });
$('#logoutBtn').onclick = async () => {
  try { sessionStorage.removeItem(VIEW_KEY); } catch (e) { /* 무시 */ }
  await api('/logout', { method: 'POST' }); location.reload();
};
$('#bossStaffSel').onchange = (e) => {
  state.targetStaff = selVal(e.target.value); state.autoMine = false; $('#pwPanel').style.display = 'none';
  // 사람을 고르면 그 사람 화면(지시 탭)으로 — 한눈에·일일보고·KPI 화면은 사람별이 아니라서 (2026-12-07)
  if (state.targetStaff !== ALL && ['home', 'rep', 'more', ...KPI_SUBS].includes(state.period)) { state.period = 'today'; state.dayOffset = 0; }
  render();
};
// 주간·월간·연간은 대표가 직접 쓰는 칸이다 — 직원 현황 보기였으면 '내 업무'로 바꿔서 연다.
// (탭을 누를 때만 바꾸니, 그 뒤 드롭다운에서 직원 현황을 다시 고르면 그대로 볼 수 있다)
const MINE_TABS = ['week', 'month', 'year'];
// 직원 현황에서 누르면 내 업무로 바꿔 여는 탭 — 월간은 빼고 직원 현황(달력) 그대로 (2026-12-07 대표 "월간으로 넘기니까 자꾸 내 업무로 넘어간다")
// 2026-12-07 대표 "주간·월간 누르면 자꾸 내 업무로 넘어간다, 직원 현황을 보고 싶다" → 자동 전환 없음. 내 업무는 드롭다운에서 직접 고른다.
const AUTO_MINE_TABS = [];
// 자동으로 바꾼 경우엔 다른 탭으로 나가면 다시 직원 현황으로 돌려놓는다 (드롭다운을 직접 고르면 그대로 둔다)
function mineOnFreeTab() {
  if (!state.isBoss || !state.myId) return false;
  const sel = $('#bossStaffSel');
  if (AUTO_MINE_TABS.includes(state.period)) {
    if (state.targetStaff !== ALL) return false;
    state.targetStaff = state.myId; state.autoMine = true;
    if (sel) sel.value = String(state.myId);
    return true;
  }
  if (state.autoMine && state.targetStaff === state.myId) {
    state.targetStaff = ALL;
    if (sel) sel.value = ALL;
  }
  state.autoMine = false;
  return false;
}
$('#tabs').querySelectorAll('button').forEach(b => b.onclick = () => {
  let p = b.dataset.p;
  state.scWho = null;   // 탭을 누르면 종합은 늘 목록부터
  if (p === 'more') p = moreSubs()[0] || 'today';   // 더보기: 첫 화면을 바로 연다 (위 버튼 줄로 바꿈)
  state.period = p; state.calDay = null; mineOnFreeTab(); render();
});

// ---- 비밀번호 변경 ----
function togglePwPanel() {
  const panel = $('#pwPanel');
  if (panel.style.display === 'block') { panel.style.display = 'none'; return; }
  panel.style.display = 'block';
  const f = panel.querySelector('#pwFields');
  const inp = 'padding:10px;border:1px solid #d1d5db;border-radius:8px;margin-right:6px';
  const btn = 'padding:10px 12px;border:0;border-radius:8px;background:#2563eb;color:#fff;cursor:pointer';
  if (state.isBoss) {
    if (state.targetStaff === ALL) {
      f.innerHTML = `<div class="hint">${t('pwPickStaff')}</div>`;
      return;
    }
    if (state.targetStaff === state.myId) {
      f.innerHTML = `<div class="hint">${t('pwBossEnv')}</div>`;
      return;
    }
    const name = $('#bossStaffSel').selectedOptions[0]?.textContent || '';
    f.innerHTML = `<div class="hint">${escapeHtml(t('pwSetFor', { name }))}</div>
      <input id="npw" type="text" placeholder="${t('newPassword')}" style="${inp}">
      <button id="pwSave" style="${btn}">${t('save')}</button>
      <span id="pwMsg" style="font-size:13px;margin-left:8px"></span>`;
    $('#pwSave').onclick = doBossReset;
  } else {
    f.innerHTML = `<input id="cpw" type="password" placeholder="${t('curPassword')}" style="${inp}">
      <input id="npw" type="password" placeholder="${t('newPassword')}" style="${inp}">
      <button id="pwSave" style="${btn}">${t('change')}</button>
      <span id="pwMsg" style="font-size:13px;margin-left:8px"></span>`;
    $('#pwSave').onclick = doChangePw;
  }
}
async function doChangePw() {
  const r = await api('/change-password', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ current: $('#cpw').value, new_password: $('#npw').value }) });
  const msg = $('#pwMsg');
  if (r.ok) { msg.style.color = '#78EDA3'; msg.textContent = t('pwChanged'); $('#cpw').value = ''; $('#npw').value = ''; }
  else { msg.style.color = '#dc2626'; msg.textContent = r.status === 401 ? t('pwWrongCurrent') : (r.status === 400 ? t('pwTooShort') : t('pwFailed')); }
}
async function doBossReset() {
  const r = await api('/reset-password', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ staff_id: state.targetStaff, new_password: $('#npw').value }) });
  const msg = $('#pwMsg');
  if (r.ok) { msg.style.color = '#78EDA3'; msg.textContent = t('pwReset'); $('#npw').value = ''; }
  else { msg.style.color = '#dc2626'; msg.textContent = r.status === 400 ? t('pwTooShort') : t('pwFailed'); }
}
$('#pwBtn').onclick = togglePwPanel;

// ---- 알람 설정 ----
function alarmTargetId() {
  if (!state.isBoss) return null;                       // 직원은 서버가 본인으로 강제
  return state.targetStaff === ALL ? state.myId : state.targetStaff;
}
async function toggleAlarmPanel() {
  const panel = $('#alarmPanel');
  if (panel.style.display === 'block') { panel.style.display = 'none'; return; }
  panel.style.display = 'block';
  const sid = alarmTargetId();
  const r = await api('/alarm' + (sid ? `?staff_id=${sid}` : ''));
  const d = r.ok ? await r.json() : { chat_id: '', enabled: 0, send_at: '09:00' };
  const inp = 'padding:9px;border:1px solid #d1d5db;border-radius:8px;margin-right:6px';
  const btn = 'padding:9px 12px;border:0;border-radius:8px;background:#2563eb;color:#fff;cursor:pointer;margin-right:6px';
  $('#alarmFields').innerHTML =
    `<div style="margin-bottom:6px">
       <label style="font-size:14px"><input type="checkbox" id="alOn" ${d.enabled ? 'checked' : ''}> ${t('alarmOn')}</label>
       <span style="margin-left:10px;font-size:14px">${t('alarmTime')}</span>
       <input id="alAt" type="time" value="${escapeHtml(d.send_at || '09:00')}" style="${inp}">
     </div>
     <div style="margin-bottom:6px">
       <input id="alChat" type="text" inputmode="numeric" placeholder="${t('alarmChat')}" value="${escapeHtml(d.chat_id || '')}" style="${inp};width:190px">
       <button id="alSave" style="${btn}">${t('alarmSave')}</button>
       <button id="alTest" style="${btn};background:#6b7280">${t('alarmTest')}</button>
       <span id="alMsg" style="font-size:13px;margin-left:4px"></span>
     </div>
     <div class="hint">${t('alarmHelp')}</div>`;
  $('#alSave').onclick = saveAlarm;
  $('#alTest').onclick = testAlarm;
  renderPushRow();
}

// ---- 폰 알림(웹 푸시) ----
const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent);
const isStandalone = () => window.navigator.standalone === true ||
  (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);

function b64ToU8(b64) {
  const pad = '='.repeat((4 - b64.length % 4) % 4);
  const s = (b64 + pad).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(s);
  return Uint8Array.from([...raw].map(c => c.charCodeAt(0)));
}

// ---- 폰 알림: 한 번 눌러 켜기 ----
const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
async function pushSubscribe(publicKey) {
  const reg = await navigator.serviceWorker.register('sw.js', { scope: '/staff-manager/' });
  await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) ||
    await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToU8(publicKey) });
  const res = await api('/push', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(sub.toJSON()) });
  if (!res.ok) throw new Error('save failed');
}
// 서버에서 상태를 한 번만 받아 둔다. 이미 허용한 폰인데 서버 기록이 없으면(초기화 등) 조용히 다시 연결.
async function pushStatus() {
  if (state.push) return state.push;
  const st = { supported: pushSupported(), ios: isIos() && !isStandalone(), subscribed: false, ready: false, key: null };
  if (st.supported && !st.ios) {
    const d = await api('/push').then(x => x.ok ? x.json() : null).catch(() => null);
    if (d) { st.ready = d.ready; st.subscribed = d.subscribed; st.key = d.publicKey; }
    if (st.ready && !st.subscribed && Notification.permission === 'granted') {
      try { await pushSubscribe(st.key); st.subscribed = true; } catch (e) { /* 배너로 다시 안내 */ }
    }
  }
  state.push = st;
  return st;
}
function pushLaterToday() { try { return localStorage.getItem('push_later') === kst(); } catch (e) { return false; } }
async function fillPushBanner() {
  const box = $('#pushBanner');
  if (!box || box.dataset.done) return;
  box.dataset.done = '1';
  const st = await pushStatus();
  if (st.subscribed || pushLaterToday()) return;
  let inner;
  if (st.ios) inner = `<b>🔔 ${t('pushBanner')}</b><div class="pbHint">${t('pushNeedHome')}<br>${t('pushHowIos')}</div>`;
  else if (!st.supported || !st.ready) return;
  else if (Notification.permission === 'denied')
    inner = `<b>🔔 ${t('pushBanner')}</b><div class="pbHint">${t('pushDenied')}</div>`;
  else inner = `<b>🔔 ${t('pushBanner')}</b><button class="pbOn" data-pbon="1">${t('pushOnShort')}</button>`;
  box.className = 'pushBanner';
  box.innerHTML = inner + `<button class="pbLater" data-pblater="1">${t('pushLater')}</button><div class="pbMsg"></div>`;
  box.querySelector('[data-pblater]').onclick = () => { try { localStorage.setItem('push_later', kst()); } catch (e) {} box.remove(); };
  const on = box.querySelector('[data-pbon]');
  if (on) on.onclick = async () => {
    const msg = box.querySelector('.pbMsg');
    on.disabled = true;
    try {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') { msg.textContent = t('pushDenied'); on.disabled = false; return; }
      await pushSubscribe(st.key);
      st.subscribed = true;
      box.innerHTML = `<b>${t('pushDone')}</b>`;
      box.classList.add('ok');
      setTimeout(() => box.remove(), 4000);
    } catch (e) { msg.textContent = t('alarmFailed'); on.disabled = false; }
  };
}

async function renderPushRow() {
  const box = document.createElement('div');
  box.id = 'pushRow';
  box.style.marginTop = '10px';
  box.style.paddingTop = '8px';
  box.style.borderTop = '1px solid #e5e7eb';
  $('#alarmFields').appendChild(box);

  const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  if (!supported) { box.innerHTML = `<div class="hint">${t('pushNo')}</div>`; return; }
  // 아이폰은 홈 화면에 추가된 상태에서만 알림이 온다 (iOS 제약)
  if (isIos() && !isStandalone()) {
    box.innerHTML = `<div class="hint"><b>${t('pushNeedHome')}</b><br>${t('pushHowIos')}</div>`;
    return;
  }

  const r = await api('/push');
  if (!r.ok) return;
  const d = await r.json();
  if (!d.ready) return;
  const btn = 'padding:9px 12px;border:0;border-radius:8px;background:#2563eb;color:#fff;cursor:pointer;margin-right:6px';

  if (d.subscribed) {
    box.innerHTML = `<span style="color:#78EDA3;font-size:14px;margin-right:8px">🔔 ${t('pushOk')}</span>` +
      `<button id="pTest" style="${btn};background:#6b7280">${t('pushTest')}</button>` +
      `<button id="pOff" style="${btn};background:#6b7280">${t('pushOff')}</button>` +
      `<span id="pMsg" style="font-size:13px;margin-left:4px"></span>`;
    $('#pTest').onclick = async () => {
      const rr = await api('/push/test', { method: 'POST' });
      $('#pMsg').textContent = rr.ok ? t('pushSent') : t('alarmFailed');
    };
    $('#pOff').onclick = async () => {
      const reg = await navigator.serviceWorker.getRegistration('/staff-manager/');
      const sub = reg && await reg.pushManager.getSubscription();
      if (sub) { await api('/push', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ endpoint: sub.endpoint }) }); await sub.unsubscribe(); }
      else await api('/push', { method: 'DELETE' });
      box.remove(); renderPushRow();
    };
    return;
  }

  box.innerHTML = `<button id="pOn" style="${btn}">🔔 ${t('pushOn')}</button><span id="pMsg" style="font-size:13px"></span>`;
  $('#pOn').onclick = async () => {
    const msg = $('#pMsg');
    try {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') { msg.style.color = '#dc2626'; msg.textContent = t('pushDenied'); return; }
      await pushSubscribe(d.publicKey);
      if (state.push) state.push.subscribed = true;
      box.remove(); renderPushRow();
    } catch (e) {
      msg.style.color = '#dc2626';
      msg.textContent = t('alarmFailed');
    }
  };
}

async function saveAlarm() {
  const sid = alarmTargetId();
  const body = { enabled: $('#alOn').checked ? 1 : 0, send_at: $('#alAt').value || '09:00', chat_id: $('#alChat').value.trim() };
  if (sid) body.staff_id = sid;
  const r = await api('/alarm', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const m = $('#alMsg');
  if (r.ok) { m.style.color = '#78EDA3'; m.textContent = t('alarmSaved'); }
  else { m.style.color = '#dc2626'; m.textContent = t('alarmFailed'); }
}
async function testAlarm() {
  await saveAlarm();
  const sid = alarmTargetId();
  const r = await api('/alarm/test', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(sid ? { staff_id: sid } : {}) });
  const m = $('#alMsg');
  if (r.ok) { m.style.color = '#78EDA3'; m.textContent = t('alarmSentOk'); }
  else { m.style.color = '#dc2626'; m.textContent = r.status === 400 ? t('alarmNoChat') : t('alarmFailed'); }
}
$('#alarmBtn').onclick = toggleAlarmPanel;

// ---- 직원 관리 (사장님 전용) ----
async function toggleStaffPanel() {
  const panel = $('#staffPanel');
  if (panel.style.display === 'block') { panel.style.display = 'none'; return; }
  panel.style.display = 'block';
  await renderStaffPanel();
}
async function renderStaffPanel() {
  const box = $('#staffFields');
  const r = await api('/staff');
  if (!r.ok) { box.innerHTML = `<div class="hint">${t('pwBossEnv')}</div>`; return; }
  const rows = await r.json();
  const jr = await api('/jobs');
  const jobs = jr.ok ? await jr.json() : [];
  const jobOpts = (cur) => (state.isBoss ? `<option value="">${t('jobNone')}</option>` : '') + jobs.map(j =>
    `<option value="${escapeHtml(j.key)}" ${cur === j.key ? 'selected' : ''}>${escapeHtml(LANG === 'mn' ? j.label_mn : j.label_ko)} (${j.count})</option>`).join('');
  const inp = 'padding:8px;border:1px solid #d1d5db;border-radius:8px;margin-right:6px';
  const go = 'padding:8px 12px;border:0;border-radius:8px;background:#7c3aed;color:#fff;cursor:pointer';
  box.innerHTML =
    rows.map(u => `<div class="strow ${u.is_active ? '' : 'off'}">
      <span class="nm">${escapeHtml(u.name)}</span>${u.asg_total ? `<span class="asg">📌 ${u.asg_done}/${u.asg_total}</span>` : ''}
      ${u.is_active ? `<button data-asg="${u.id}">${t('staffAssign')}</button><button data-chk="${u.id}">📋 ${t('staffToday')}</button>` : ''}
      <select class="jobSel" data-job="${u.id}" title="${t('staffJob')}">${jobOpts(u.job)}</select>
      <button data-ren="${u.id}">${t('staffRename')}</button>
      <button data-pw="${u.id}">${t('staffPwSet')}</button>
      <button data-act="${u.id}" data-to="${u.is_active ? 0 : 1}">${u.is_active ? t('staffQuit') : t('staffBack')}</button>
    </div>`).join('') +
    `<div style="margin-top:10px">
       <input id="stName" placeholder="${t('staffName')}" style="${inp};width:110px">
       <input id="stPw" placeholder="${t('staffPw')}" style="${inp};width:150px">
       <select id="stJob" style="${inp}">${jobOpts('')}</select>
       <button id="stAdd" style="${go}">${t('staffSave')}</button>
       <span id="stMsg" style="font-size:13px;margin-left:6px"></span>
     </div>
     <div class="hint">${t('staffQuitNote')}</div>`;

  $('#stAdd').onclick = async () => {
    const msg = $('#stMsg');
    const res = await api('/staff', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: $('#stName').value.trim(), password: $('#stPw').value, job: $('#stJob').value || null }) });
    if (res.ok) { msg.style.color = '#78EDA3'; msg.textContent = t('staffAdded'); await renderStaffPanel(); loadStaffList(); }
    else { msg.style.color = '#dc2626'; msg.textContent = res.status === 409 ? t('staffDup') : res.status === 403 ? t('staffNoJob') : t('pwTooShort'); }
  };
  // 직무를 고르면 바로 저장 — 오늘 체크리스트도 새 직무로 바뀐다
  box.querySelectorAll('[data-job]').forEach(s => s.onchange = async () => {
    const res = await api(`/staff/${s.dataset.job}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ job: s.value || null }) });
    s.style.borderColor = res.ok ? '#16a34a' : '#dc2626';
    if (res.ok) render();
  });
  box.querySelectorAll('[data-act]').forEach(b => b.onclick = async () => {
    await api(`/staff/${b.dataset.act}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ is_active: Number(b.dataset.to) }) });
    await renderStaffPanel(); render();
  });
  // 그 자리에서 새 비밀번호를 정한다 (사장님만 가능)
  box.querySelectorAll('[data-pw]').forEach(b => b.onclick = () => {
    const row = b.closest('.strow');
    if (row.querySelector('.pwin')) { row.querySelector('.pwin').remove(); return; }
    // 폰 키보드는 엔터가 안 먹는 경우가 많아 저장 버튼을 같이 둔다
    b.insertAdjacentHTML('beforebegin',
      `<span class="pwin"><input type="text" autocomplete="off" placeholder="${t('newPassword')} (4+)" style="${inp};width:130px">` +
      `<button class="pwok">${t('save')}</button> <span class="pwmsg" style="font-size:13px"></span></span>`);
    const box2 = row.querySelector('.pwin');
    const el = box2.querySelector('input'), msg = box2.querySelector('.pwmsg');
    el.focus();
    const save = async () => {
      if (String(el.value).trim().length < 4) { msg.style.color = '#dc2626'; msg.textContent = t('pwTooShort'); return; }
      const res = await api('/reset-password', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ staff_id: Number(b.dataset.pw), new_password: el.value.trim() }) });
      if (!res.ok) { el.style.borderColor = '#dc2626'; msg.style.color = '#dc2626'; msg.textContent = t('pwFailed'); return; }
      el.style.borderColor = '#16a34a';
      msg.style.color = '#78EDA3'; msg.textContent = t('pwChanged') + ': ' + el.value.trim();
      el.value = '';
    };
    box2.querySelector('.pwok').onclick = save;
    el.onkeydown = (e) => { if (e.key === 'Enter') save(); };
  });

  // 그 직원의 오늘 체크리스트·지시 — ×를 두 번 눌러 지운다
  box.querySelectorAll('[data-chk]').forEach(b => b.onclick = async () => {
    const row = b.closest('.strow');
    const open = row.querySelector('.stchk');
    if (open) { open.remove(); return; }
    const r = await api(`/staff/${b.dataset.chk}/today`);
    const items = r.ok ? await r.json() : [];
    row.insertAdjacentHTML('beforeend', `<div class="stchk">` + (items.length ? items.map(i =>
      `<div class="ov ${i.done ? 'done' : 'undone'}"><button class="mk hchk" data-sdone="${i.id}" data-to="${i.done ? 0 : 1}">${i.done ? '✓' : '○'}</button><span class="tx">` +
      (i.tpl_key ? `<span class="tag tpl">${escapeHtml(tplWhen(i))}</span>${escapeHtml(tplText(i))}` : `<span class="tag">${t('boss1')}</span>${escapeHtml(i.title || '')}`) +
      `</span><button class="ovdel" data-sdel="${i.id}">×</button></div>`).join('') : `<div class="empty">${t('noEntry')}</div>`) + `</div>`);
    row.querySelectorAll('[data-sdone]').forEach(x => x.onclick = async () => {
      const to = x.dataset.to === '1';
      const r = await api(`/items/${x.dataset.sdone}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ done: to }) });
      if (!r.ok) return;
      flashSaved();
      x.dataset.to = to ? '0' : '1';
      x.textContent = to ? '✓' : '○';
      const ov = x.closest('.ov'); ov.classList.toggle('done', to); ov.classList.toggle('undone', !to);
    });
    row.querySelectorAll('[data-sdel]').forEach(x => x.onclick = async () => {
      if (!x.classList.contains('ask')) {
        x.classList.add('ask'); x.textContent = t('delAsk');
        setTimeout(() => { if (x.isConnected) { x.classList.remove('ask'); x.textContent = '×'; } }, 3000);
        return;
      }
      const d = await api(`/items/${x.dataset.sdel}`, { method: 'DELETE' });
      if (d.ok) { x.closest('.ov').remove(); flashSaved(); }
    });
  });
  // 오늘 할 일 지시 — 엔터로 보내면 직원 폰으로 알림이 간다
  box.querySelectorAll('[data-asg]').forEach(b => b.onclick = () => {
    const row = b.closest('.strow');
    const open = row.querySelector('.asgin');
    if (open) { open.remove(); return; }
    b.insertAdjacentHTML('afterend', `<input class="asgin" placeholder="${t('staffAssignPh')}" style="${inp};width:100%;margin-top:6px;box-sizing:border-box">`);
    const el = row.querySelector('.asgin');
    el.focus();
    el.onkeydown = async (e) => {
      if (e.key !== 'Enter' || !el.value.trim()) return;
      el.disabled = true;
      const res = await api('/assign', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ staff_id: Number(b.dataset.asg), title: el.value.trim() }) });
      if (!res.ok) { el.disabled = false; el.style.borderColor = '#dc2626'; return; }
      flashSaved();
      await renderStaffPanel();
    };
  });
  box.querySelectorAll('[data-ren]').forEach(b => b.onclick = async () => {
    const row = b.closest('.strow');
    const cur = row.querySelector('.nm').textContent;
    row.querySelector('.nm').innerHTML = `<input id="renIn" value="${escapeHtml(cur)}" style="${inp};width:110px">`;
    const el = row.querySelector('#renIn');
    el.focus();
    el.onkeydown = async (e) => {
      if (e.key !== 'Enter') return;
      const res = await api(`/staff/${b.dataset.ren}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: el.value.trim() }) });
      if (!res.ok) el.style.borderColor = '#dc2626';
      else { await renderStaffPanel(); render(); }
    };
  });
}
$('#staffBtn').onclick = toggleStaffPanel;

// ---- 새로고침 ----
// 당겨서 새로고침은 꺼져 있으므로(실수로 앱을 벗어나는 걸 막느라) 대신 이 경로들을 쓴다.
function isTyping() {
  const el = document.activeElement;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA');
}
function appOpen() { return $('#appView').style.display === 'block'; }

async function refreshNow() {
  const b = $('#reloadBtn');
  if (isTyping()) document.activeElement.blur();   // 입력 중이던 값을 먼저 저장시킨다
  b.classList.add('spin');
  await new Promise(r => setTimeout(r, 120));      // onblur 저장이 먼저 나가도록 잠깐 기다린다
  try { await render(); } finally { setTimeout(() => b.classList.remove('spin'), 400); }
}
$('#reloadBtn').onclick = refreshNow;

// 화면을 맨 위에서 아래로 당기면 새로고침 (홈 화면 앱에는 브라우저 새로고침이 없어서)
(function pullToRefresh() {
  const bar = document.getElementById && document.getElementById('ptr');
  let app = false; try { app = isStandalone(); } catch (e) { }
  if (!bar || !app) return;   // 브라우저는 자체 당겨서 새로고침이 있다
  const LIMIT = 70;
  let y0 = null, dy = 0;
  document.addEventListener('touchstart', (e) => {
    y0 = (appOpen() && window.scrollY <= 0 && e.touches.length === 1 && !isTyping()) ? e.touches[0].clientY : null;
    dy = 0;
  }, { passive: true });
  document.addEventListener('touchmove', (e) => {
    if (y0 == null) return;
    dy = e.touches[0].clientY - y0;
    if (dy <= 0 || window.scrollY > 0) { bar.style.opacity = 0; bar.style.transform = ''; return; }
    const d = Math.min(dy, LIMIT * 1.5);
    bar.style.opacity = Math.min(1, d / LIMIT);
    bar.style.transform = 'translate(-50%,' + (d * 0.6) + 'px) rotate(' + (d * 4) + 'deg)';
    bar.classList.toggle('ready', dy >= LIMIT);
  }, { passive: true });
  document.addEventListener('touchend', async () => {
    if (y0 == null) return;
    const go = dy >= LIMIT;
    y0 = null;
    if (!go) { bar.style.opacity = 0; bar.style.transform = ''; return; }
    bar.classList.add('spin');
    if (isTyping()) document.activeElement.blur();   // 쓰던 내용 먼저 저장
    setTimeout(() => location.reload(), 250);
  });
})();

// 앱으로 돌아오면 최신 내용을 다시 불러온다 (입력 중이면 건드리지 않는다)
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && appOpen() && !isTyping()) render();
});
window.addEventListener('pageshow', (e) => {
  if (e.persisted && appOpen() && !isTyping()) render();
});

// ---- 부팅: 살아있는 세션이 있으면 로그인 화면 건너뛰기 ----
function applySession(d) {
  state.isBoss = d.isBoss;
  state.staffId = d.staff_id || null;
  state.myId = d.my_id || null;
  state.name = d.name || '사장님';
  state.managerSite = d.manager_site || null;
  state.myJob = d.job || null;
  state.tkpi = d.tkpi || null;
  state.viewAs = !!d.view_as;   // 대표가 「직원 화면으로 보기」 중 (viewas.js)
  // 직원 화면은 몽골어가 기본 — 본인이 언어 버튼으로 고른 적이 있으면 그 선택을 따른다 (2026-12-24)
  let picked = null;
  try { picked = localStorage.getItem('report_lang'); } catch (e) { /* 무시 */ }
  if (!d.isBoss && !state.viewAs && !picked && LANG !== 'mn') { LANG = 'mn'; applyI18n(); }
  enterApp();
}
document.querySelectorAll('.langBtn').forEach(b => {
  b.onclick = () => setLang(LANG === 'ko' ? 'mn' : 'ko');
});

async function boot() {
  applyI18n();
  let inApp = false;
  try {
    await loadStaffList();
    const r = await api('/me');
    if (r.ok) { applySession(await r.json()); inApp = true; }
  } catch (e) { /* 오프라인 등 — 로그인 화면 */ }
  if (!inApp) $('#loginView').style.display = '';
}
boot();
