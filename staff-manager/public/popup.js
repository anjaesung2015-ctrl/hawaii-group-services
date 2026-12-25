// ---- 대표 화면 팝업 (2026-12-08 대표 요청: "직원들이 업데이트를 하면 팝업처럼 나한테 뜨게") ----
// 대표로 로그인해 앱을 열어 두면 30초마다 /activity?after=마지막ID 를 확인해, 새 소식이 있으면 화면 위에 팝업을 띄운다.
//   마지막으로 본 ID는 localStorage(actpop_last)에 남겨, 앱을 닫았다 다시 열면 그 사이 소식(최대 30건)이 한 번에 뜬다.
//   처음 쓰는 폰·PC는 지난 소식을 쏟아내지 않도록 지금 위치부터 시작.
//   팝업의 「보기」 = 올린 KPI·보고 화면으로 바로(여러 가지가 섞였으면 아래 목록), 할 일 완료 줄 = 한눈에 「오늘 업데이트」 카드(그 사람 한 일 펼침, 소식이 난 날짜로), 이름 = 그 사람 화면, 「확인」= 닫기. 함수 이름은 ap 로 시작 (전역 충돌 방지)
const AP_KEY = 'actpop_last';
const AP_GO = { daily: 'rep', weekly: 'kpi', month: 'mkpi', year: 'ykpi', score: 'mscore', trainer: 'tkpi', gmdaily: 'rep', vat: 'rep', staffatt: 'rep' };
// 소식이 가리키는 화면으로 바로 — 그 주·달·사업장을 맞춰 열고 「저장된 것」의 방금 올린 줄로 내려간다 (2026-12-25)
//   a.go = 서버 activity.js placeOf { p, ref, x }. 🔔 알림(inbox.js)·한눈에 「오늘 업데이트」(home.js)도 같이 쓴다
async function apGo(a) {
  const g = a.go || { p: AP_GO[a.kind] || 'home' }, now = kst(0), ref = String(g.ref || '');
  const mon = d => { const x = Date.parse(d + 'T00:00:00Z'); return x - (new Date(x).getUTCDay() + 6) % 7 * 86400000; };
  const months = d => Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7));
  const day = /^\d{4}-\d{2}-\d{2}$/.test(ref), mOff = ref.length >= 7 ? months(ref) - months(now) : 0;
  state.targetStaff = ALL; state.autoMine = false; state.calDay = null;
  const sel = $('#bossStaffSel');
  if (sel) sel.value = ALL;
  if (g.p === 'kpi') state.kpiOffset = day ? Math.min(0, Math.round((mon(ref) - mon(now)) / 604800000)) : 0;
  if (g.p === 'mkpi') { state.mkOffset = mOff; if (g.x) state.mkSite = g.x; }
  if (g.p === 'ykpi') { state.ykOffset = ref ? Number(ref.slice(0, 4)) - Number(now.slice(0, 4)) : 0; if (g.x) state.ykSite = g.x; }
  if (g.p === 'mscore') { state.msOffset = mOff; if (g.x) state.msRole = g.x; }
  if (g.p === 'tkpi') state.tkOffset = mOff;
  if (g.p === 'rep') state.repOffset = day ? Math.min(0, Math.round((Date.parse(ref) - Date.parse(now)) / 86400000)) : 0;
  state.period = g.p; state.fromHome = true;   // 「← 한눈에」로 돌아올 수 있게
  if (typeof syncActiveTab === 'function') syncActiveTab();
  window.scrollTo(0, 0);
  await render();
  if (['kpi', 'mkpi', 'ykpi', 'mscore', 'tkpi'].includes(g.p)) apFocus(g, a.name || '', 0);
}
function apFocus(g, name, n) {
  const card = g.p === 'kpi' ? [...document.querySelectorAll('[data-wcard]')].find(c => c.dataset.wcard === g.x)
    : g.p === 'tkpi' ? [...document.querySelectorAll('[data-tkcard]')].find(c => c.dataset.tkcard === String(g.x))
    : document.querySelector('#content .card.mk');
  if (!card) { if (n < 12) setTimeout(() => apFocus(g, name, n + 1), 300); return; }
  const log = [...card.querySelectorAll('.ma')];
  const row = log.find(x => name && x.textContent.includes(name)) || log[0];   // 최신이 맨 위
  // 주간 KPI 는 「✅ 승인」 버튼부터 보이게 (올린 내용이 바로 밑)
  const to = card.querySelector('[data-wapp]') || (row ? row.closest('.card') : card), head = document.querySelector('header');
  to.style.scrollMarginTop = ((head && head.offsetHeight) || 0) + 8 + 'px';
  if (to.scrollIntoView) to.scrollIntoView({ block: 'start' });
  const hi = row || card;
  hi.style.transition = 'box-shadow .4s'; hi.style.boxShadow = '0 0 0 3px #f59e0b';
  setTimeout(() => { hi.style.boxShadow = ''; }, 4000);
}

// ---- 소식 글을 화면 언어로 (2026-12-25 대표: "보기를 눌렀는데 몽골어로 보여") ----
//   「몽골어 / 한국어」 제목은 화면 언어 쪽만, 한 언어로만 적힌 글은 번역을 크게·원문을 작게
function apPick(s) {
  const p = String(s || '').split(' / '), ko = x => /[가-힣]/.test(x), cy = x => /[\u0400-\u04FF]/.test(x) && !ko(x);
  if (p.length < 2 || !p.some(ko) || !p.some(cy)) return String(s || '');
  return p.filter(LANG === 'mn' ? x => !ko(x) : x => !cy(x)).join(' / ');
}
function apTx(s) { const v = apPick(s); return `<span data-notr data-aptr="${escapeHtml(v)}" style="white-space:pre-line">${escapeHtml(v)}</span>`; }
async function apTrans(root) {
  if (!root || typeof trOther !== 'function') return;
  const els = [...root.querySelectorAll('[data-aptr]')].filter(e => trOther(e.dataset.aptr));
  const need = [...new Set(els.map(e => e.dataset.aptr))];
  const put = () => els.forEach(e => {
    const v = trCache.get(LANG + '|' + e.dataset.aptr);
    if (!v || !e.isConnected || e.dataset.apok) return;
    e.dataset.apok = '1';
    e.innerHTML = `${escapeHtml(v)}<span class="m" style="display:block;font-size:12px;opacity:.75">${escapeHtml(e.dataset.aptr)}</span>`;
  });
  put();
  const ask = need.filter(s => !trCache.has(LANG + '|' + s));
  for (let i = 0; i < ask.length; i += 40) {
    const part = ask.slice(i, i + 40);
    const r = await api('/tr', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ texts: part, to: LANG }) }).catch(() => null);
    const j = r && r.ok ? await r.json().catch(() => null) : null;
    if (!j) return;
    for (const s of part) if (j.out && j.out[s]) trCache.set(LANG + '|' + s, j.out[s]);
    put();
  }
}

let apTimer = null, apBusy = false, apQueue = [];

function apStart() {
  if (!state.isBoss || apTimer) return;
  apTimer = setInterval(apPoll, 30000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) apPoll(); });
  apPoll();
}

async function apPoll() {
  if (apBusy || !state.isBoss) return;
  apBusy = true;
  try {
    const raw = localStorage.getItem(AP_KEY);
    const last = Number(raw) || 0;
    // 처음 기기면 지금 위치만 적어 둔다. ⚠ 기록이 0건이면 last=0 이라 null 로만 '처음'을 판단해야 한다 (12/08 버그)
    const r = await api(`/activity?after=${raw === null ? -1 : last}`, { cache: 'no-store' });
    if (!r.ok) return;
    const j = await r.json();
    if (raw === null) { localStorage.setItem(AP_KEY, String(j.last || 0)); return; }
    if (!j.items || !j.items.length) return;
    localStorage.setItem(AP_KEY, String(j.items[j.items.length - 1].id));
    apQueue = apQueue.concat(j.items).slice(-30);
    apShow();
    if (navigator.vibrate) try { navigator.vibrate(150); } catch (e) { /* 무시 */ }
    if (state.period === 'home' && typeof renderHome === 'function' && !document.querySelector('#content input:focus, #content textarea:focus')) renderHome();
  } catch (e) { /* 네트워크 끊김 — 다음 번에 */ } finally { apBusy = false; }
}

function apShow() {
  let box = document.getElementById('actPop');
  if (!box) {
    box = document.createElement('div');
    box.id = 'actPop';
    document.body.appendChild(box);
  }
  const L = typeof LANG !== 'undefined' && LANG === 'mn';
  const items = apQueue.slice().reverse();   // 최신 위
  // 2026-12-15 대표: 「이름 누르면 무슨 일을 했는지 볼 수 있게」 — 이름 = 그 사람 화면(오늘 할 일·지시·체크)
  const line = a => {
    const go = AP_GO[a.kind];
    const nm = a.staff_id ? `<button type="button" class="apName apWho" data-apwho="${Number(a.staff_id)}">${escapeHtml(a.name || '')} ›</button>` : `<span class="apName">${escapeHtml(a.name || '')}</span>`;
    return `<div class="apRow"${go ? ` data-apgo="${go}"` : a.kind === 'item' && a.staff_id ? ` data-apact="${Number(a.staff_id)}" data-apday="${escapeHtml(String(a.at || '').slice(0, 10))}"` : a.staff_id ? ` data-apwho="${Number(a.staff_id)}"` : ''}><b>${escapeHtml(String(a.at || '').slice(11, 16))}</b> ` +
      `${nm} — ${escapeHtml(t('act_' + a.kind) || a.label)}` +
      (a.detail ? ` <span class="apDet">${apTx(a.detail)}</span>` : '') + `</div>`;
  };
  box.innerHTML = `<div class="apHead">🔔 ${L ? 'Шинэ мэдээ' : '새 업데이트'} <span class="apCnt">${items.length}</span></div>` +
    `<div class="apList">${items.slice(0, 8).map(line).join('')}${items.length > 8 ? `<div class="apMore">+${items.length - 8}</div>` : ''}</div>` +
    `<div class="apBtns"><button class="apSee">${L ? 'Харах' : '보기'}</button><button class="apOk">${L ? 'OK' : '확인'}</button></div>`;
  box.style.display = 'block';
  apTrans(box);
  const close = () => { box.style.display = 'none'; apQueue = []; };
  // 대표가 위 이름 칸에서 직원을 골라 둔 채면 한눈에 탭이 숨어 「보기」가 안 먹던 버그 (2026-12-15) — 늘 전체(직원 현황)로 돌려놓고 간다
  const toAll = () => {
    state.targetStaff = ALL; state.autoMine = false; state.calDay = null;
    const sel = $('#bossStaffSel');
    if (sel) sel.value = ALL;
  };
  const goTab = (p) => {
    close(); toAll();
    state.fromHome = false;
    state.period = p || 'home';
    if (state.period === 'home') { state.dayOffset = 0; }
    if (typeof syncActiveTab === 'function') syncActiveTab();
    render();
  };
  // 완료한 할 일은 원래 날짜가 지난 것이면 그 사람 「오늘」 화면에서 빠진다 → 업데이트 기록 카드에서 보여 준다 (2026-12-25)
  const goAct = (ids, day) => {
    const diff = Math.round((Date.parse(day) - Date.parse(kst(0))) / 86400000);
    state.homeOff = Math.min(0, diff || 0);   // 어젯밤 소식이면 어제 화면으로
    state.actFocus = ids;
    goTab('home');
  };
  const goWho = (id) => {
    const sel = $('#bossStaffSel');
    if (!sel || !sel.querySelector(`option[value="${id}"]`)) return goTab('home');   // 퇴사 등 목록에 없는 사람
    close();
    sel.value = String(id); state.targetStaff = Number(id); state.autoMine = false;
    state.period = 'today'; state.dayOffset = 0; state.calDay = null; state.fromHome = true;   // 「← 한눈에」로 돌아올 수 있게
    render();
  };
  box.querySelector('.apOk').onclick = close;
  box.querySelector('.apSee').onclick = () => {
    // 소식이 모두 한 화면(예: 미가 센터 주간KPI) 것이면 그리로 바로, 섞여 있으면 「오늘 업데이트」 목록으로
    const where = new Set(items.map(a => a.go ? [a.go.p, a.go.ref, a.go.x, a.staff_id].join('|') : ''));
    if (where.size === 1 && items[0].go) { close(); return apGo(items[0]); }
    const day = String((items[0] || {}).at || '').slice(0, 10);
    goAct([...new Set(items.filter(a => a.staff_id && String(a.at || '').slice(0, 10) === day).map(a => Number(a.staff_id)))], day);
  };
  box.querySelectorAll('[data-apact]').forEach(el => el.onclick = () => goAct([Number(el.dataset.apact)], el.dataset.apday));
  box.querySelectorAll('.apRow').forEach((el, i) => { if (el.dataset.apgo) el.onclick = () => { close(); apGo(items[i]); }; });
  box.querySelectorAll('.apRow[data-apwho]').forEach(el => el.onclick = () => goWho(el.dataset.apwho));
  box.querySelectorAll('button[data-apwho]').forEach(el => el.onclick = (e) => { e.stopPropagation(); goWho(el.dataset.apwho); });
}
