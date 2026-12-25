// ---- ✋ 승인 팝업 (2026-12-25 대표: "승인이 팝업으로 뜨게해줘") ----
// 대표가 앱을 열거나 켜 둔 동안, 승인을 기다리는 것이 있으면 화면 가운데 창으로 내용과 「✅ 승인」을 바로 보여 준다.
//   ① 주간 KPI (이번 주·지난주, 올렸는데 아직 승인 전)  ② KPI·일일보고 칸 수정·삭제 요청 (kpireq.js)
// 한 건씩 보여 주고 승인·거절 버튼은 창 아래에 늘 고정 (내용이 길어도 버튼이 가려지지 않게).
// 「나중에」 = 오늘은 다시 안 뜸(내일 다시, 매니저가 고쳐 올리면 바로 다시). 함수 이름은 wka 로 시작 (전역 충돌 방지)
const WKA_KEY = 'wka_later';
let wkaList = [], wkaBusy = false;
const wkaL = (ko, mn) => LANG === 'mn' ? mn : ko;

function wkaLater() { try { return JSON.parse(localStorage.getItem(WKA_KEY)) || {}; } catch (e) { return {}; } }
function wkaWeekOf(back) {   // 이번 주(0)·지난주(1) 월요일
  const d = new Date(Date.parse(kst(0) + 'T00:00:00Z'));
  return new Date(d.getTime() - ((d.getUTCDay() + 6) % 7 + back * 7) * 86400000).toISOString().slice(0, 10);
}
// 받은 데이터에서 승인 기다리는 것만
function wkaPick(weeks, reqs) {
  const out = [];
  for (const w of weeks) for (const s of (w && w.sites) || []) if (s.kpi && !s.kpi.boss_ok) out.push({ key: ['w', s.site, w.week, s.kpi.updated_at || s.kpi.created_at].join('|'), week: w.week, s });
  for (const r of reqs || []) out.push({ key: 'r|' + r.id, r });
  return out;
}
async function wkaPoll() {
  if (wkaBusy || !state.isBoss || state.viewAs || document.hidden) return;
  wkaBusy = true;
  try {
    const get = p => api(p, { cache: 'no-store' }).then(r => r.ok ? r.json() : null).catch(() => null);
    const [a, b, n, q] = await Promise.all([get('/weekly?week=' + wkaWeekOf(0)), get('/weekly?week=' + wkaWeekOf(1)), get('/weekly?week=' + wkaWeekOf(-1)), get('/kpi-req')]);   // n = 미리 올린 다음 주
    const later = wkaLater(), today = kst(0);
    const list = wkaPick([a, b, n], q && q.boss ? q.wait : []).filter(x => later[x.key] !== today);
    const open = document.getElementById('wkaPop');
    if (open && wkaList.map(x => x.key).join() === list.map(x => x.key).join()) return;   // 그대로면 적던 코멘트를 지우지 않는다
    const f = document.activeElement;
    if (list.length && f && /^(INPUT|TEXTAREA|SELECT)$/.test(f.tagName)) return;          // 글 쓰는 중이면 다음 번에
    wkaList = list; wkaShow();
  } finally { wkaBusy = false; }
}
function wkaNum(v, u) { return v == null ? '-' : u === '₮' ? Number(v).toLocaleString('ko-KR') + '₮' : v + (u === '%' ? '%' : u ? ' ' + uL(u) : ''); }
// → { body 내용(스크롤), foot 코멘트 칸·버튼(고정) }
function wkaCard(x, i) {
  const e = v => escapeHtml(String(v ?? '')), mn = LANG === 'mn';
  const btn = (act, txt, css) => `<button type="button" data-wka="${act}" data-i="${i}" style="border-radius:10px;padding:13px;font-weight:800;font-size:16px;cursor:pointer;${css}">${txt}</button>`;
  const GO = 'flex:2;border:0;background:#10b981;color:#000', SUB = 'flex:1;border:1px solid #2E2E2E;background:#1F1F1F;color:#ECE7DC';
  const note = `<textarea data-wkac="${i}" maxlength="500" placeholder="${wkaL('하실 말씀 (선택)', 'Сэтгэгдэл')}" style="width:100%;height:44px;padding:8px;border:1px solid #2E2E2E;border-radius:8px;box-sizing:border-box;font-family:inherit"></textarea><div class="m" data-wkam="${i}" style="color:#F87171"></div>`;
  const foot = b => `${note}<div style="display:flex;gap:8px;margin-top:8px">${b}</div>`;
  if (x.r) {
    const r = x.r;
    return { body: `<b>✎ ${e(r.site)} · ${r.kind === 'field' ? wkaL('일일보고 칸', 'Өдрийн тайлангийн мөр') : r.kind === 'week' ? wkaL('주간 KPI', '7 хоногийн KPI') : wkaL('월간 KPI', 'Сарын KPI')}</b> <span class="m">${e(r.by)} · ${e(String(r.created_at || '').slice(5, 16))}</span>
      <div style="margin:6px 0">「${e(r.name)}」</div>${krqChange(r)}`,
      foot: foot(btn('ok', '✅ ' + wkaL('승인', 'Зөвшөөрөх'), GO) + btn('no', '❌ ' + wkaL('거절', 'Татгалзах'), SUB)) };
  }
  const s = x.s, k = s.kpi, all = [...(s.items || []), ...(s.customs || [])].filter(it => it.target != null || it.actual != null);
  const nm = it => { const p = String((mn && it.name_mn) || it.name || '').split(' / '); return (mn && p[1]) || p[0]; };
  const [, m, d] = x.week.split('-').map(Number);
  return { body: `<b style="font-size:16px">📈 ${t(SITE_KEY[s.site] || 'siteFit')} ${wkaL('주간 KPI', '7 хоногийн KPI')}</b> <span class="m">${m}/${d} ${wkaL('주', '7 хоног')} · ${e(k.by)} · ${e(String(k.updated_at || k.created_at || '').slice(5, 16).replace('-', '/'))}</span>
    <div style="margin-top:8px">${all.map(it => `<div data-notr style="display:flex;justify-content:space-between;gap:10px;padding:4px 0;border-bottom:1px solid #262626"><span>${e(nm(it))}</span><span style="text-align:right;white-space:nowrap">${t('mkTarget')} <b>${e(wkaNum(it.target, it.unit))}</b> <span class="m">· ${t('mkActual')} ${e(wkaNum(it.actual, it.unit))}</span></span></div>`).join('')}</div>
    ${(k.tasks || []).filter(z => z.t).map((z, n) => `<div style="margin-top:8px"><b>${'①②③'[n]} <span>${e(z.t)}</span></b><div class="m">${[z.goal, z.due, z.progress].filter(Boolean).map(v => `<div>${e(v)}</div>`).join('')}</div></div>`).join('')}
    ${KPI_TEXT.filter(f => k[f]).map(f => `<div style="margin-top:8px"><div class="m">${t('kpi_' + f)}</div><div style="white-space:pre-wrap">${e(k[f])}</div></div>`).join('')}`,
    foot: foot(btn('ok', '✅ ' + wkaL('승인', 'Зөвшөөрөх'), GO) + btn('see', wkaL('화면 열기', 'Нээх'), SUB)) };
}
function wkaClose() { const p = document.getElementById('wkaPop'); if (p) p.remove(); }
function wkaShow() {
  wkaClose();
  if (!wkaList.length) return;
  const p = document.createElement('div');
  p.id = 'wkaPop';
  p.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.65);z-index:10001;display:flex;align-items:center;justify-content:center;padding:12px';
  const c = wkaCard(wkaList[0], 0);
  p.innerHTML = `<div style="background:#171717;border:2px solid #D6AA45;border-radius:16px;width:min(100%,460px);max-height:88vh;display:flex;flex-direction:column;padding:14px;box-sizing:border-box">
    <div style="display:flex;justify-content:space-between;align-items:center"><b style="font-size:18px;color:#F0CD75">✋ ${wkaL('승인해 주세요', 'Зөвшөөрөл хүлээж байна')} <span class="cnt">${wkaList.length}</span></b>
    <button type="button" data-wka="later" style="background:none;border:1px solid #2E2E2E;border-radius:8px;color:#A39E93;padding:6px 12px">${wkaL('나중에', 'Дараа')}</button></div>
    <div style="overflow:auto;flex:1;min-height:0;margin:10px 0;padding-right:4px">${c.body}</div><div style="border-top:1px solid #D6AA45;padding-top:10px">${c.foot}</div></div>`;
  document.body.appendChild(p);
  p.querySelectorAll('[data-wka]').forEach(b => b.onclick = () => wkaDo(b));
  wkaTr(p).catch(() => {});
}
async function wkaDo(b) {
  const act = b.dataset.wka, i = Number(b.dataset.i), x = wkaList[i];
  if (act === 'later') {
    const today = kst(0), o = {}, old = wkaLater();
    for (const k in old) if (old[k] === today) o[k] = today;   // 지난 날 것은 버린다
    for (const y of wkaList) o[y.key] = today;
    localStorage.setItem(WKA_KEY, JSON.stringify(o));
    wkaList = []; return wkaClose();
  }
  if (act === 'see') { wkaClose(); return apGo({ name: x.s.kpi.by, go: { p: 'kpi', ref: x.week, x: x.s.site } }); }
  const p = document.getElementById('wkaPop'), txt = p.querySelector(`[data-wkac="${i}"]`).value.trim();
  const prev = x.s ? String(x.s.kpi.boss_comment || '').trim() : '';
  b.disabled = true;
  const r = await (x.r
    ? api(`/kpi-req/${x.r.id}/decide`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ok: act === 'ok', note: txt }) })
    : api('/weekly/boss', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ site: x.s.site, week: x.week, boss_ok: true, ...(txt ? { boss_comment: prev ? prev + '\n' + txt : txt } : {}) }) })
  ).catch(() => null);
  b.disabled = false;
  if (!r || !r.ok) { p.querySelector(`[data-wkam="${i}"]`).textContent = '⚠ ' + t('svErrNet'); return; }
  flashSaved();
  wkaList = wkaList.filter(y => y !== x); wkaShow();
  if (x.r) krqLoad();
  if (!document.querySelector('#content input:focus, #content textarea:focus') && ['home', 'kpi', 'mkpi', 'rep'].includes(state.period)) render();
}
// tr.js 는 #content 만 번역하므로 이 창은 따로 (같은 번역 서버·캐시)
async function wkaTr(p) {
  const nodes = trCollect(p), need = [...new Set(nodes.map(n => n.nodeValue.trim()))].slice(0, 40);
  if (!need.length) return;
  const r = await api('/tr', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ texts: need, to: LANG }) });
  const j = r.ok ? await r.json() : null;
  if (j && j.out) for (const n of nodes) if (n.isConnected) trPut(n, j.out[n.nodeValue.trim()]);
}
(function wkaWaitApp(n) {
  const app = document.getElementById('appView');
  if (app && app.style.display !== 'none' && typeof state !== 'undefined' && state.isBoss) {
    setInterval(wkaPoll, 60000);
    document.addEventListener('visibilitychange', wkaPoll);
    return wkaPoll();
  }
  setTimeout(() => wkaWaitApp(n + 1), n < 120 ? 500 : 5000);   // 늦게 로그인해도 시작
})(0);
