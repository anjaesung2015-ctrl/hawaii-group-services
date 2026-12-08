// ---- 직원 화면으로 보기 (2026-12-08 대표 요청: "직원 이름으로 들어가면 직원들이 보는 것처럼") ----
// 대표: 위 이름 칸에서 직원을 고르면 옆에 「👁 직원 화면」 버튼 → 그 직원 세션(보기만)으로 다시 열린다.
// 보기 중: 맨 위 보라색 띠 + 「대표로 돌아가기」. 저장·체크는 서버가 막고(view_only), 누르면 안내가 잠깐 뜬다.
// 서버 report-simple.js /view-as · /view-as/exit. 함수 이름은 va 로 시작

const vaCtxCache = {};
async function vaSync() {
  // 대표가 직원을 골랐으면 그 직원 탭 정보를 불러와 탭 줄을 바꾼다 (직원 현황·내 업무면 대표 탭으로)
  if (state.isBoss) {
    const want = (typeof state.targetStaff === 'number' && state.targetStaff !== state.myId) ? state.targetStaff : null;
    const key = want || (state.targetStaff === state.myId ? 'me' : null);   // 내 업무도 탭이 다름 (일일보고 없음)
    if (key !== (state.asKey ?? null)) {
      state.asKey = key;
      let ctx = null;
      if (want) {
        ctx = vaCtxCache[want];
        if (!ctx) {
          const r = await vaOrigApi(`/as-ctx?staff_id=${want}`).catch(() => null);
          ctx = r && r.ok ? await r.json() : { manager_site: null, tkpi: null };
          vaCtxCache[want] = ctx;
        }
      }
      state.asId = want; state.asCtx = ctx;
      applyTabVisibility();
    }
  }
  const btn = document.getElementById('viewAsBtn');
  if (btn) {
    const ok = state.isBoss && typeof state.targetStaff === 'number' && state.targetStaff !== state.myId;
    btn.style.display = ok ? 'inline-block' : 'none';
  }
  if (state.viewAs && !document.getElementById('vaBar')) {
    const bar = document.createElement('div');
    bar.id = 'vaBar';
    bar.innerHTML = `<span>👁 <b>${escapeHtml(state.name)}</b> 화면 보는 중 · 보기만 (저장 안 됨)</span><button id="vaExit">대표로 돌아가기</button>`;
    document.body.prepend(bar);
    document.body.classList.add('vaOn');
    document.getElementById('vaExit').onclick = async () => {
      const r = await api('/view-as/exit', { method: 'POST' }).catch(() => null);
      try { sessionStorage.removeItem(VIEW_KEY); } catch (e) { /* 무시 */ }
      if (r && r.ok) location.reload();
      else { await api('/logout', { method: 'POST' }).catch(() => null); location.reload(); }   // 보기 세션이 만료됐으면 다시 로그인
    };
  }
}

async function vaEnter() {
  const sid = state.targetStaff;
  if (typeof sid !== 'number') return;
  const r = await api('/view-as', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ staff_id: sid }) }).catch(() => null);
  if (!r || !r.ok) { vaToast('열 수 없습니다'); return; }
  try { sessionStorage.removeItem(VIEW_KEY); } catch (e) { /* 무시 */ }
  location.reload();
}

function vaToast(msg) {
  let el = document.getElementById('vaToast');
  if (!el) { el = document.createElement('div'); el.id = 'vaToast'; document.body.appendChild(el); }
  el.textContent = msg;
  el.style.display = 'block';
  clearTimeout(vaToast.t);
  vaToast.t = setTimeout(() => { el.style.display = 'none'; }, 2500);
}

// 보기 중에 저장을 누르면 "보기만" 안내
const vaOrigApi = api;
{
  api = async function (pathAndQuery, opts) {
    const r = await vaOrigApi(pathAndQuery, opts);
    if (r.status === 403 && state.viewAs && !/push/.test(String(pathAndQuery))) vaToast('👁 보기만 하는 중이라 저장되지 않습니다');
    return r;
  };
}

document.addEventListener('DOMContentLoaded', () => {
  const b = document.getElementById('viewAsBtn');
  if (b) b.onclick = vaEnter;
});
{
  const b = document.getElementById('viewAsBtn');
  if (b) b.onclick = vaEnter;
}
