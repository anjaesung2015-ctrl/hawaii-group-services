// ---- 대표 화면 팝업 (2026-12-08 대표 요청: "직원들이 업데이트를 하면 팝업처럼 나한테 뜨게") ----
// 대표로 로그인해 앱을 열어 두면 30초마다 /activity?after=마지막ID 를 확인해, 새 소식이 있으면 화면 위에 팝업을 띄운다.
//   마지막으로 본 ID는 localStorage(actpop_last)에 남겨, 앱을 닫았다 다시 열면 그 사이 소식(최대 30건)이 한 번에 뜬다.
//   처음 쓰는 폰·PC는 지난 소식을 쏟아내지 않도록 지금 위치부터 시작.
//   팝업의 「보기」= 한눈에(오늘 업데이트), 이름 = 그 사람 화면, 「확인」= 닫기. 함수 이름은 ap 로 시작 (전역 충돌 방지)
const AP_KEY = 'actpop_last';
const AP_GO = { daily: 'rep', weekly: 'kpi', month: 'mkpi', year: 'ykpi', score: 'mscore', trainer: 'tkpi', vat: 'rep', staffatt: 'rep' };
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
    return `<div class="apRow"${go ? ` data-apgo="${go}"` : a.staff_id ? ` data-apwho="${Number(a.staff_id)}"` : ''}><b>${escapeHtml(String(a.at || '').slice(11, 16))}</b> ` +
      `${nm} — ${escapeHtml(t('act_' + a.kind) || a.label)}` +
      (a.detail ? ` <span class="apDet">(${escapeHtml(a.detail)})</span>` : '') + `</div>`;
  };
  box.innerHTML = `<div class="apHead">🔔 ${L ? 'Шинэ мэдээ' : '새 업데이트'} <span class="apCnt">${items.length}</span></div>` +
    `<div class="apList">${items.slice(0, 8).map(line).join('')}${items.length > 8 ? `<div class="apMore">+${items.length - 8}</div>` : ''}</div>` +
    `<div class="apBtns"><button class="apSee">${L ? 'Харах' : '보기'}</button><button class="apOk">${L ? 'OK' : '확인'}</button></div>`;
  box.style.display = 'block';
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
  const goWho = (id) => {
    const sel = $('#bossStaffSel');
    if (!sel || !sel.querySelector(`option[value="${id}"]`)) return goTab('home');   // 퇴사 등 목록에 없는 사람
    close();
    sel.value = String(id); state.targetStaff = Number(id); state.autoMine = false;
    state.period = 'today'; state.dayOffset = 0; state.calDay = null; state.fromHome = true;   // 「← 한눈에」로 돌아올 수 있게
    render();
  };
  box.querySelector('.apOk').onclick = close;
  box.querySelector('.apSee').onclick = () => goTab('home');
  box.querySelectorAll('[data-apgo]').forEach(el => el.onclick = () => goTab(el.dataset.apgo));
  box.querySelectorAll('.apRow[data-apwho]').forEach(el => el.onclick = () => goWho(el.dataset.apwho));
  box.querySelectorAll('button[data-apwho]').forEach(el => el.onclick = (e) => { e.stopPropagation(); goWho(el.dataset.apwho); });
}
