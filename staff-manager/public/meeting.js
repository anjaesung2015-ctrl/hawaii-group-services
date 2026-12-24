// ---- 오늘 미팅 팝업 (2026-12-18 대표: "오늘 미팅할 내용을 팝업처럼 띄워 줘" → "자동으로 채워 줘, 대회·기록도") ----
// 대표만. 열 때마다 업무보고 데이터로 미팅 목록을 새로 만든다(mtBuild):
//   전원(알림·체크 0개·직원 일일보고·지시 사용), 매니저별(안 끝난 지시·마감, 답 없는 대표 질문, 매출·B2B, 체크리스트),
//   직원별 남은 지시, 🏟 대회(대회 KPI·대회 지시), 📒 기록(최근 7일 끝낸 지시, 이번 달 비어 있는 KPI), 마무리.
// 줄마다 고정 키(k)가 있어 숫자가 바뀌어도 체크가 남는다. 체크는 서버(PUT /meeting, POST /meeting/check) → 폰·PC 같음.
//   맨 앞 「🔴 문제·요청」「📝 직원 보고 내용」은 서버(meeting.js)가 보고에서 모아 넣는다 (2026-12-24).
// 머리줄 「📋 미팅 n/전체」, 그날 기기에서 처음 열 때 한 번 자동으로 뜬다. 함수 이름은 mt 로 시작 (전역 충돌 방지)
let mtData = null, mtDate = null, mtBusy = false;

async function mtStart() {
  if (!state.isBoss || state.viewAs) return;
  mtButton();
  const seen = 'mt_seen_' + kst();
  if (!localStorage.getItem(seen)) { localStorage.setItem(seen, '1'); mtOpen(); }
  else mtLoadSaved();
}
// 앱 열 때는 저장된 미팅만 읽어 버튼 숫자를 맞춘다 (4KB). 무거운 다시 채우기(mtBuild, 요청 7개·약 1MB)는 팝업을 열 때만
//   2026-12-18 대표 "업무보고 앱이 느려졌어" — 열 때마다 mtBuild 가 한눈에와 같은 요청을 한 번 더 보내 2배로 받고 있었음
async function mtLoadSaved() {
  try {
    const r = await api('/meeting?date=' + kst(), { cache: 'no-store' });
    if (!r.ok) return;
    const j = await r.json();
    if (j.meeting) { mtData = j.meeting; mtDate = j.date; }
    mtCount();
  } catch (e) { /* 네트워크 — 팝업 열 때 다시 */ }
}

function mtButton() {
  if (document.getElementById('mtBtn')) return mtCount();
  const ref = document.getElementById('reloadBtn');
  if (!ref) return;
  const b = document.createElement('button');
  b.id = 'mtBtn'; b.type = 'button';
  b.style.cssText = 'background:#2C2711;border-color:#f59e0b;font-weight:700';
  b.textContent = '📋 미팅';
  b.onclick = mtOpen;
  ref.parentNode.insertBefore(b, ref);
}
function mtCount() {
  const b = document.getElementById('mtBtn'); if (!b || !mtData) return;
  const all = mtData.sections.flatMap(s => s.items), done = all.filter(i => i.done).length;
  b.textContent = `📋 미팅 ${done}/${all.length}`;
}

// ---- 데이터 모으기 ----
const mtGet = p => api(p, { cache: 'no-store' }).then(r => r.ok ? r.json() : null).catch(() => null);
const mtMd = d => d ? `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}` : '';
const mtMoney = v => v == null ? '-' : v >= 1e8 ? (Math.round(v / 1e7) / 10) + '억' : v >= 1e4 ? Math.round(v / 1e4).toLocaleString() + '만' : v.toLocaleString();
const mtVal = (v, u) => v == null ? '-' : u === '₮' ? mtMoney(v) + '₮' : (Math.round(v * 10) / 10).toLocaleString() + (u || '');
// "몽골어 / 한국어" 제목은 한국어 쪽만
function mtKo(title) {
  const s = String(title || '').split('\n')[0];
  const parts = s.split(' / ');
  const ko = parts.filter(p => /[가-힣]/.test(p)).pop();   // 한국어가 든 마지막 쪽 (몽골어 쪽에 괄호 한국어가 섞여도)
  const emoji = (s.match(/^\p{Extended_Pictographic}️?\s*/u) || [''])[0];
  const out = ko ? (ko.startsWith(emoji) ? ko : emoji + ko) : s;
  return out.length > 70 ? out.slice(0, 70) + '…' : out;
}
const mtNames = a => a.length ? a.join('·') : '없음';
const mtSiteOf = job => /^센터/.test(job || '') ? '센터' : /^피트/.test(job || '') ? '피트니스' : null;

async function mtBuild() {
  const date = kst(), month = date.slice(0, 7);
  const [rows, daily, mk, who, asg, sd, rec] = await Promise.all([
    mtGet(`/overview?period=today&date=${date}`), mtGet(`/daily?date=${date}`), mtGet(`/kpi-month?month=${month}`),
    mtGet('/push/who'), mtGet('/asg-progress'), mtGet(`/staff-daily?date=${date}`), mtGet('/daily/recent?days=14')]);
  if (!rows || !asg) return null;
  const staff = rows.filter(r => r.staff_id !== state.myId);
  const isMgr = r => /매니저/.test(r.job || '');
  const asgItems = (asg.items || []);
  const open = asgItems.filter(i => i.state !== 'done');
  const S = [];
  const add = (title, items) => { const it = items.filter(Boolean); if (it.length) S.push({ title, items: it }); };

  // 1. 전원
  const pushOff = who ? staff.filter(r => !who[r.staff_id]).map(r => r.name) : [];
  const zero = staff.filter(r => (r.items || []).length && !(r.items || []).some(i => i.done)).map(r => r.name);
  const sdp = (sd && sd.people) || [];
  const sdNo = sdp.filter(p => !(p.entries || []).length).map(p => p.name);
  const sm = asg.summary || {};
  add('1. 전원 — 폰 꺼내게 하고 그 자리에서', [
    pushOff.length && { k: 'all-push', t: `폰 알림 켜기 — 안 켠 사람 ${pushOff.length}명: ${mtNames(pushOff)} → 켜질 때까지 확인` },
    pushOff.length && { k: 'all-home', t: '업무보고 앱 홈 화면에 추가 (아이폰: 공유 → 홈 화면에 추가)' },
    zero.length && { k: 'all-zero', t: `오늘 할 일 체크 0개 ${zero.length}명: ${mtNames(zero)} — 체크 = 자동 일일보고` },
    sdp.length && { k: 'all-sdaily', t: `직원 일일보고 오늘 ${sdp.length - sdNo.length}/${sdp.length}명 — 안 보낸 사람: ${mtNames(sdNo)} (매일 21:00 전 글로)` },
    (sm.todo || sm.overdue) && { k: 'all-asg', t: `지시: 안 시작 ${sm.todo || 0}건 · 진행중 ${sm.doing || 0}건 · 마감 지남 ${sm.overdue || 0}건 → ▶ 시작 → 📝 진행 → ☑ 마무리 시연` },
  ]);

  // 2. 매니저별
  const sites = (mk && mk.sites) || [];
  const siteKpi = name => sites.find(s => s.site === name);
  const chkOf = name => ((daily && daily.sites) || []).find(s => s.site === name);
  const unanswered = ((rec && rec.items) || []).filter(it => (it.replies || []).length && it.replies[it.replies.length - 1].by_boss);
  let n = 2;
  for (const m of staff.filter(isMgr)) {
    const mine = open.filter(i => i.staff_id === m.staff_id)
      .sort((a, b) => (b.overdue - a.overdue) || String(a.due_date || '9').localeCompare(String(b.due_date || '9')));
    const all = asgItems.filter(i => i.staff_id === m.staff_id);
    const lines = mine.slice(0, 6).map(i => ({ k: 'asg-' + i.id,
      t: `${mtKo(i.title)}${i.due_date ? ` — 마감 ${mtMd(i.due_date)}${i.overdue ? ' ⚠ 지남' : i.due_date === date ? ' (오늘)' : ''}` : ''} · ${i.state === 'doing' ? `진행 ${i.prog_pct || 0}%` : '안 시작'}${i.days ? ` · ${i.days}일째` : ''}` }));
    if (mine.length > 6) lines.push({ k: 'asg-more-' + m.staff_id, t: `그 밖에 안 끝난 지시 ${mine.length - 6}건` });
    for (const u of unanswered.filter(u => u.staff_id === m.staff_id)) {
      const last = u.replies[u.replies.length - 1];
      lines.push({ k: 'rpl-' + last.id, t: `대표 질문에 답 없음 (${mtMd(u.rdate)} 보고): "${String(last.text).slice(0, 50)}"` });
    }
    const site = m.job === '총매니저' ? null : mtSiteOf(m.job);
    const sk = site && siteKpi(site);
    if (sk) {
      const sales = sk.items.find(i => i.key === 'sales');
      if (sales) lines.push({ k: `kpi-${site}-sales`, t: `이번 달 매출 ${mtVal(sales.actual, '₮')} / 목표 ${mtVal(sales.target, '₮')}${sales.rate != null ? ` (${sales.rate}%)` : ' — 실적 입력 안 됨'}` });
      const b2b = sk.items.filter(i => /^x\d+$/.test(i.key) && /B2B|후원|대회/.test(i.name) && !/대회/.test(i.name));
      if (b2b.length) lines.push({ k: `kpi-${site}-b2b`, t: 'B2B: ' + b2b.map(i => `${mtKo(i.name)} ${i.actual ?? 0}/${i.target ?? '-'}`).join(', ') });
    }
    const ck = site && chkOf(site);
    if (ck && ck.checklist) lines.push({ k: `chk-${site}`, t: `${site} 직원 체크리스트 오늘 ${ck.checklist.done}/${ck.checklist.total}` });
    if (!lines.length) continue;
    add(`${n++}. ${m.name} (${m.job || ''})${all.length ? ` — 대표 지시 ${all.length - mine.length}/${all.length} 끝` : ''}`, lines);
  }

  // 직원별 남은 지시
  const cnt = new Map();
  for (const i of open) { const r = staff.find(s => s.staff_id === i.staff_id); if (r && !isMgr(r)) cnt.set(r.name, (cnt.get(r.name) || 0) + 1); }
  if (cnt.size) add(`${n++}. 직원별 안 끝난 지시`, [{ k: 'staff-open', t: [...cnt].sort((a, b) => b[1] - a[1]).map(([nm, c]) => `${nm} ${c}`).join(' · ') + ' (대부분 1번에서 한 번에 해결)' }]);

  // 🏟 대회
  const ev = [];
  for (const s of sites) for (const i of s.items) if (/대회/.test(i.name)) {
    ev.push({ k: `cup-kpi-${s.site}-${i.key}`, t: `${s.site} ${mtKo(i.name)}: ${mtVal(i.actual, i.unit)} / 목표 ${mtVal(i.target, i.unit)}${i.rate != null ? ` (${i.rate}%)` : ' — 입력 안 됨'}` });
  }
  for (const i of open.filter(i => /대회|тэмцээн/i.test(i.title))) {
    ev.push({ k: 'cup-asg-' + i.id, t: `${i.name}: ${mtKo(i.title)}${i.due_date ? ` — 마감 ${mtMd(i.due_date)}${i.overdue ? ' ⚠ 지남' : ''}` : ''} · ${i.state === 'doing' ? `진행 ${i.prog_pct || 0}%` : '안 시작'}` });
  }
  const evDone = asgItems.filter(i => i.state === 'done' && /대회|тэмцээн/i.test(i.title) && String(i.updated_at || '') >= mtDaysAgo(14));
  for (const i of evDone.slice(0, 3)) ev.push({ k: 'cup-done-' + i.id, t: `✅ ${i.name}: ${mtKo(i.title)} (끝냄 ${mtMd(String(i.updated_at).slice(0, 10))}) — 결과 확인` });
  if (ev.length) add(`${n++}. 🏟 대회`, ev);

  // 📒 기록
  const rc = [];
  const since = mtDaysAgo(7);
  const doneWeek = asgItems.filter(i => i.state === 'done' && String(i.updated_at || '') >= since);
  if (doneWeek.length) {
    const by = new Map(); for (const i of doneWeek) by.set(i.name, (by.get(i.name) || 0) + 1);
    rc.push({ k: 'rec-done', t: `최근 7일 끝낸 지시 ${doneWeek.length}건: ` + [...by].sort((a, b) => b[1] - a[1]).map(([nm, c]) => `${nm} ${c}`).join(' · ') });
  }
  const reps = ((rec && rec.items) || []).filter(it => String(it.rdate || '') >= since.slice(0, 10));
  rc.push({ k: 'rec-reports', t: `최근 7일 매니저 글 보고 ${reps.length}건` + (reps.length ? ': ' + [...new Set(reps.map(r => r.name))].join('·') : ' — 체크만 하고 글이 없음') });
  for (const s of sites) {
    const blank = s.items.filter(i => i.target != null && i.actual == null && !/^x\d+$/.test(i.key)).map(i => mtKo(i.name));
    if (blank.length) rc.push({ k: 'rec-blank-' + s.site, t: `${s.site} 이번 달 KPI 비어 있음 ${blank.length}개: ${blank.join(', ')}` });
  }
  add(`${n++}. 📒 기록`, rc);

  add(`${n++}. 마무리`, [
    { k: 'end-next', t: '각자 다음 주 1순위 한 가지 말하게 하기' },
    { k: 'end-asg', t: '결정한 것 → 그 자리에서 업무보고 지시로 보내기' },
  ]);
  const [y, mo, d] = date.split('-').map(Number);
  const dow = '일월화수목금토'[new Date(Date.UTC(y, mo - 1, d)).getUTCDay()];
  return { date, title: `📋 ${mo}/${d}(${dow}) 직원 미팅 · 자동`, sections: S };
}
function mtDaysAgo(n) {
  return new Date(Date.parse(kst() + 'T00:00:00Z') - n * 86400000).toISOString().slice(0, 10);
}

// 새로 만들어 서버에 올리고(같은 키 체크 유지) 받아 온다
async function mtRefresh(show) {
  if (mtBusy) return;
  mtBusy = true;
  try {
    const m = await mtBuild();
    if (!m) return;
    const r = await api('/meeting', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(m) });
    if (!r.ok) return;
    const j = await r.json();
    mtData = j.meeting; mtDate = j.date;
    mtCount();
    if (show) mtRender();
  } catch (e) { /* 네트워크 — 다음 번에 */ } finally { mtBusy = false; }
}

function mtOpen() {
  mtRender(true);
  mtRefresh(true);
}

function mtRender(loading) {
  let bg = document.getElementById('mtPop');
  const keepScroll = bg ? bg.querySelector('.mtBody')?.scrollTop : 0;
  if (bg) bg.remove();
  bg = document.createElement('div');
  bg.id = 'mtPop';
  const secs = !mtData ? `<div class="m" style="padding:20px 0;text-align:center">불러오는 중…</div>` : mtData.sections.map((s, si) => `<div class="mtSec"><div class="mtSt">${escapeHtml(s.title)}</div>` +
    s.items.map((it, ii) => `<label class="mtIt${it.done ? ' on' : ''}"><input type="checkbox" data-s="${si}" data-i="${ii}"${it.done ? ' checked' : ''}><span style="white-space:pre-line">${escapeHtml(it.t)}${it.o ? `<details class="m" style="font-size:13px"><summary>🇲🇳 원문</summary>${escapeHtml(it.o)}</details>` : ''}</span></label>`).join('') + `</div>`).join('');
  bg.innerHTML = `<div class="mtBox"><div class="mtHead"><b>${escapeHtml((mtData && mtData.title) || '📋 오늘 미팅')}</b><span class="mtCnt"></span><button type="button" class="mtX">✕</button></div>
    ${loading && mtData ? `<div class="m" style="font-size:12px">🔄 최신 데이터로 다시 채우는 중…</div>` : `<div class="m" style="font-size:12px">업무보고 데이터로 자동으로 채웠어요 · 열 때마다 새로 계산</div>`}
    <div class="mtBody">${secs}</div><button type="button" class="mtClose">닫기</button></div>`;
  document.body.appendChild(bg);
  if (keepScroll) bg.querySelector('.mtBody').scrollTop = keepScroll;
  const cnt = () => { if (!mtData) return; const all = mtData.sections.flatMap(s => s.items); bg.querySelector('.mtCnt').textContent = `${all.filter(i => i.done).length}/${all.length}`; mtCount(); };
  cnt();
  const close = () => bg.remove();
  bg.querySelector('.mtX').onclick = close;
  bg.querySelector('.mtClose').onclick = close;
  bg.onclick = e => { if (e.target === bg) close(); };
  bg.querySelectorAll('input[type=checkbox]').forEach(cb => cb.onchange = async () => {
    const s = Number(cb.dataset.s), i = Number(cb.dataset.i);
    const set = v => { mtData.sections[s].items[i].done = v; cb.checked = v; cb.closest('.mtIt').classList.toggle('on', v); cnt(); };
    set(cb.checked);
    try {
      const r = await api('/meeting/check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ date: mtDate, s, i, k: mtData.sections[s].items[i].k, done: cb.checked }) });
      if (!r.ok) throw new Error();
    } catch (e) { set(!cb.checked); const c = bg.querySelector('.mtCnt'); if (c) c.textContent = '저장 실패 — 다시 눌러 주세요'; }
  });
}
