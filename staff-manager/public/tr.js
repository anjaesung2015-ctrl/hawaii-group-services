// ---- 자동 번역 (2026-12-09 대표 요청: "일일보고나 글을 남기면 몽골어는 한국어로, 한국어는 몽골어로") ----
// 화면(#content)에 보이는 글 중 화면 언어와 다른 언어로 적힌 글 바로 밑에 🌐 번역을 붙인다. 원문은 그대로 둔다.
//   한국어 화면 → 몽골어(키릴) 글 밑에 한국어 / 몽골어 화면 → 한국어 글 밑에 몽골어
// 입력 칸·버튼·제목줄·작은 글씨 라벨은 건드리지 않는다. 서버 POST /tr 가 번역하고 DB에 캐시한다.
// 함수 이름은 tr 로 시작 (전역 충돌 방지)

const TR_SKIP = 'textarea,input,select,option,script,style,button,summary,h3,label,.src,.trx,.tag,.badge,.st,.lbl,.hint,.cnt,.daybar,.pushOff,[data-notr]';
const trCache = new Map();    // 'mn|원문' → 번역 ('' = 번역 실패, 다시 안 부름)
const trDone = new WeakSet();  // 이미 처리한 글 조각
let trTimer = null, trBusy = false, trAgain = false;

// 영어 글자로 적은 몽골어 — 서버 latmn.js 와 같은 규칙 (고치면 둘 다)
const LAT_MN = /\b(?:[a-z]{2,}(?:leh|lah|loh|reh|rah|roh|ldeh|gch|lgsen|[lgr]san|lsen|lson|sniig|laa|jaa|naa|iin|iig|gui|uud|uudiig)|\w*(?:tsew|tsev|talbai|zaal|bumbug|bombog|ajil|hiih|hiis|baina|baigaa|unuudur|margaash|zurag)\w*)\b/i;
function trOther(s) { return (typeof LANG !== 'undefined' && LANG === 'mn') ? /[가-힣]/.test(s) : /[Ѐ-ӿ]/.test(s) || (!/[가-힣]/.test(s) && LAT_MN.test(s)); }
function trWorth(s) { const v = s.trim(); return v.length >= 8 || (v.length >= 4 && /\s/.test(v)); }   // 이름·짧은 낱말은 번역 안 함

function trCollect(root) {
  const out = [];
  if (!root || !document.createTreeWalker) return out;
  const w = document.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */);
  let n;
  while ((n = w.nextNode())) {
    if (trDone.has(n)) continue;
    const s = n.nodeValue || '';
    if (!trOther(s) || !trWorth(s)) continue;
    const p = n.parentElement;
    if (!p || p.closest(TR_SKIP)) continue;
    out.push(n);
  }
  return out;
}

function trPut(node, text) {
  trDone.add(node);
  if (!text || !node.parentNode) return;
  const sp = document.createElement('span');
  sp.className = 'trx';
  sp.textContent = '🌐 ' + text;
  node.parentNode.insertBefore(sp, node.nextSibling);
}

async function trAuto() {
  if (trBusy) { trAgain = true; return; }
  const root = document.getElementById('content');
  const nodes = trCollect(root);
  if (!nodes.length) return;
  trBusy = true;
  try {
    const key = s => LANG + '|' + s.trim();
    const need = [...new Set(nodes.map(n => n.nodeValue.trim()).filter(s => !trCache.has(LANG + '|' + s)))];
    for (let i = 0; i < need.length; i += 40) {
      const part = need.slice(i, i + 40);
      const r = await api('/tr', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ texts: part, to: LANG }) }).catch(() => null);
      const j = r && r.ok ? await r.json().catch(() => null) : null;
      if (!j) break;   // 네트워크 실패 — 다음 화면에서 다시 시도
      for (const s of part) trCache.set(LANG + '|' + s, (j.out && j.out[s]) || '');
    }
    for (const n of nodes) {
      if (!n.isConnected) continue;
      const k = key(n.nodeValue);
      if (trCache.has(k)) trPut(n, trCache.get(k));
    }
  } finally {
    trBusy = false;
    if (trAgain) { trAgain = false; trSoon(); }
  }
}
function trSoon() { clearTimeout(trTimer); trTimer = setTimeout(trAuto, 400); }

// 화면이 바뀔 때마다 (render·팝업·부분 갱신 모두) 다시 훑는다. 붙인 번역은 .trx 라 다시 번역하지 않는다.
(function trStart() {
  const root = document.getElementById('content');
  if (!root || typeof MutationObserver === 'undefined') return;
  new MutationObserver(trSoon).observe(root, { childList: true, subtree: true });
})();

// ---- 새 버전 자동 새로 고침 (2026-12-09: 앱을 켜 둔 채 새 버전이 올라가면 옛 화면이 남아 "체크했는데 없다"로 보였다) ----
// 2분마다 + 앱으로 돌아올 때 첫 화면(index.html)의 app.js?v= 를 확인해 바뀌었으면 다시 불러온다. 글 쓰는 중이면 기다린다.
const verOf = s => (String(s).match(/app\.js\?v=(\w+)/) || [])[1];
// 저장 안 한 값이 화면에 있나 — 보이는 칸이 처음 그려진 값과 다르면 있다고 본다 (숫자 칸·선택 칸·체크 포함)
function verDirty() {
  if (document.querySelector('textarea:focus, input:focus, select:focus')) return true;
  const seen = e => e.getClientRects().length > 0 || e.type === 'file';   // 숨은 로그인 칸은 빼고, 숨겨 두는 사진 칸은 본다
  if ([...document.querySelectorAll('textarea, input')].some(e => seen(e) &&
    (e.type === 'checkbox' || e.type === 'radio' ? e.checked !== e.defaultChecked : e.value !== e.defaultValue))) return true;
  return [...document.querySelectorAll('#content select')].some(e => seen(e) &&
    e.selectedIndex !== Math.max(0, [...e.options].findIndex(o => o.defaultSelected)));
}
(function verWatch() {
  if (typeof fetch === 'undefined' || !document.querySelector) return;
  const mine = verOf((document.querySelector('script[src*="app.js?v="]') || {}).src || '');
  if (!mine) return;
  let checking = false;
  async function check() {
    if (checking || document.hidden) return;
    checking = true;
    try {
      const live = verOf(await fetch('./?vc=' + Date.now(), { cache: 'no-store' }).then(r => r.ok ? r.text() : ''));
      // 같은 버전으로는 한 번만 — 옛 화면이 또 와도 계속 새로 고치지 않게
      if (live && live !== mine && !verDirty() && sessionStorage.getItem('ver_tried') !== live) {
        sessionStorage.setItem('ver_tried', live);
        location.reload();
      }
    } catch (e) { /* 네트워크 실패 — 다음에 다시 */ }
    checking = false;
  }
  setInterval(check, 120000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
})();
