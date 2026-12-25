// ---- 대표 「한눈에」 — 업무보고를 열면 처음 보는 화면 (2026-12-07 대표 요청: "더 심플하게, 내가 한눈에") ----
// 이미 있는 API만 쓴다 (보기만): /overview(오늘 할 일·지시) · /daily(일일보고) · /kpi-month(이번 달 KPI) · /push/who
//   ① 안 한 것 (빨강)  ② 사업장별 오늘 매출·신규·일일보고 + 이번 달 KPI  ③ 사람별 오늘 할 일 %·지시
// 사람을 누르면 '지시' 탭에서 그 사람 화면이 열린다. 함수 이름은 hm 으로 시작 (전역 충돌 방지)

function hmMoney(v) { return v == null ? '-' : (typeof kaShort === 'function' ? kaShort(v) : Number(v).toLocaleString('ko-KR')) + '₮'; }
function hmSiteOf(job) {
  const j = String(job || '');
  if (j.startsWith('센터')) return '센터';
  if (j.startsWith('피트')) return '피트니스';
  return '';
}
// 🤝 B2B — 일일보고 추가 항목과 연결된 KPI(src dfield_<id>)의 이번 달 진행 + 오늘 적은 값 (2026-12-10)
//   이름은 「한국어 / 몽골어」 한 줄로 저장돼 있어 화면 언어 쪽만 보여 준다
function hmNm(name, L) { const p = String(name || '').split(' / '); return (L && p[1]) ? p[1] : p[0]; }
// 직원들이 B2B가 생소할 수 있어 칸 안에 설명을 접어 둔다 (2026-12-10 대표 요청)
const HM_B2B_HELP = {
  ko: { q: 'B2B란? (칸 쓰는 법)', body: [
    '<b>B2B</b> = Business to Business. 개인이 아니라 <b>회사(기관)와 계약</b>하는 것.',
    '예: 이마트와 계약 → 이마트 직원 20명이 회사 가격으로 피트니스 이용, 비용은 회사가 전부 또는 일부 냄.',
    '왜? 계약 한 번에 회원이 여러 명 들어오고, 매달 매출이 안정된다.',
    '<b>칸 쓰는 법</b> — 숫자는 <b>그날 한 것만</b> (누적 아님). 없으면 0.',
    '• 연락한 회사: 오늘 전화·방문·메시지로 접촉한 회사 수',
    '• 계약: 오늘 계약서에 사인한 회사 수',
    '• 신규 기업회원: 기업 계약으로 오늘 새로 등록한 직원 수',
    '• 후원 제안한 회사: 오늘 대회 후원 제안서를 전달한 회사 수',
    '• 대회 신청 팀: 오늘 새로 신청한 팀 수',
    '• 진행 내용: 어느 회사, 누구(직책)를 만났는지, 다음 단계와 날짜',
    '월 합계·목표 달성률은 KPI에 자동으로 계산된다.'] },
  mn: { q: 'B2B гэж юу вэ? (хэрхэн бөглөх)', body: [
    '<b>B2B</b> = Business to Business. Хувь хүнтэй биш, <b>компани (байгууллага)-тай гэрээ</b> хийх.',
    'Жишээ: И-марттай гэрээ хийвэл → И-мартын 20 ажилтан байгууллагын үнээр фитнесст хамрагдана, төлбөрийг компани бүтэн эсвэл хэсэгчлэн төлнө.',
    'Яагаад? Нэг гэрээгээр олон гишүүн орж, сар бүр орлого тогтвортой болно.',
    '<b>Хэрхэн бөглөх</b> — тоо нь <b>зөвхөн тухайн өдрийнх</b> (нийлбэр биш). Байхгүй бол 0.',
    '• Холбогдсон компани: өнөөдөр утас, уулзалт, мессежээр холбогдсон компанийн тоо',
    '• Гэрээ байгуулсан: өнөөдөр гэрээнд гарын үсэг зурсан компанийн тоо',
    '• Шинэ байгууллагын гишүүн: байгууллагын гэрээгээр өнөөдөр шинээр бүртгүүлсэн ажилтны тоо',
    '• Санал өгсөн компани: өнөөдөр тэмцээний ивээн тэтгэлгийн санал хүргүүлсэн компанийн тоо',
    '• Тэмцээний баг: өнөөдөр шинээр бүртгүүлсэн багийн тоо',
    '• B2B явц: аль компани, хэнтэй (албан тушаал) уулзсан, дараагийн алхам ба огноо',
    'Сарын нийлбэр, зорилтын биелэлтийг KPI автоматаар тооцно.'] },
};
function hmB2bHelp(L) {
  const h = HM_B2B_HELP[L ? 'mn' : 'ko'];
  return `<details style="margin-top:6px"><summary class="m" style="cursor:pointer">❓ ${h.q}</summary><div class="hm-txt" style="line-height:1.6">${h.body.join('<br>')}</div></details>`;
}
function hmB2bHtml(s, ms, L) {
  const fields = s.fields || [];
  const val = k => { const f = fields.find(x => x.key === k); return f ? f.value : null; };
  const kpis = ms ? ms.items.filter(i => [].concat(i.src || []).some(x => /^dfield_\d+$/.test(x))) : [];
  const linked = new Set(kpis.map(i => 'f' + [].concat(i.src).find(x => /^dfield_/.test(x)).slice(7)));
  const texts = fields.filter(f => !linked.has(f.key) && f.value != null && String(f.value).trim() !== '' && f.kind === 'text' && f.by_boss);
  if (!kpis.length && !texts.length) return '';
  const rows = kpis.map(i => {
    const today = val('f' + [].concat(i.src).find(x => /^dfield_/.test(x)).slice(7));
    const st = i.status ? `<span class="st ${i.status}">${i.rate}%</span>` : '';
    return `<div class="mtd"><span>${escapeHtml(hmNm(i.name, L))}${today != null && today !== '' ? ` <span class="m">(${L ? 'өнөөдөр' : '오늘'} +${escapeHtml(String(today))})</span>` : ''}</span>` +
      `<span><b>${i.actual ?? 0}</b>${i.target != null ? ` / ${i.target}` : ''}${i.unit ? ' ' + escapeHtml(typeof uL === 'function' ? uL(i.unit) : i.unit) : ''} ${st}</span></div>`;
  }).join('');
  const cut = v => { v = String(v).trim(); return v.length > 400 ? v.slice(0, 400) + '…' : v; };
  const tx = texts.map(f => `<div class="lbl" style="margin-top:6px">${escapeHtml(hmNm(f.name, L))}</div><div class="hm-txt">${escapeHtml(cut(f.value))}</div>`).join('');
  return `<div style="margin-top:8px;padding:8px;border-radius:8px;background:#1E1A12"><b>🤝 B2B</b> <span class="m">${L ? 'энэ сар' : '이번 달'}</span>${rows}${tx}${hmB2bHelp(L)}</div>`;
}
// 🔔 오늘 업데이트 — 사람마다 묶어서, 완료한 할 일은 하나도 빼지 않고 보여 준다
//   (2026-12-25 대표: "완료했다고 떠서 보기를 눌렀는데 뭐했는지 안 보여" — 예전엔 사람·종류마다 마지막 1건만 나왔다)
//   openWho = 펼쳐 둘 사람 id(문자열) Set
const HM_ACT_GO = { daily: 'rep', weekly: 'kpi', month: 'mkpi', year: 'ykpi', score: 'mscore', trainer: 'tkpi', gmdaily: 'rep', vat: 'rep', staffatt: 'rep' };
function hmActHtml(list, off, openWho) {
  const ppl = new Map();
  for (const a of list) {
    const k = a.staff_id ? String(a.staff_id) : 'n:' + (a.name || '');
    if (!ppl.has(k)) ppl.set(k, { id: a.staff_id, name: a.name || '', at: a.at, done: [], etc: [], seen: new Set() });
    const p = ppl.get(k);
    if (a.kind === 'item') { p.done.push(a); continue; }
    const same = a.kind + '|' + (a.detail || '');   // 숫자 칸 자동 저장처럼 똑같은 줄은 마지막 것만
    if (!p.seen.has(same)) { p.seen.add(same); p.etc.push(a); }
  }
  const tm = a => `<b>${escapeHtml(String(a.at || '').slice(11, 16))}</b>`;
  const row = (a, txt) => `<div class="mtd ok" style="color:#F0CD75"><span>${tm(a)} ${txt}</span>` +
    (HM_ACT_GO[a.kind] ? `<button data-hmact="${Number(a.id)}">${t('bcSee')}</button>` : '') + `</div>`;
  const body = [...ppl].map(([k, p]) => {
    const kinds = [...new Set(p.etc.map(a => t('act_' + a.kind) || a.label))];
    if (p.done.length) kinds.unshift(`✅ ${t('act_item')} ${p.done.length}`);
    return `<details data-actp="${escapeHtml(k)}"${openWho && openWho.has(k) ? ' open' : ''} style="border-top:1px solid #2E2E2E;padding:8px 0">` +
      `<summary style="cursor:pointer;line-height:1.6">${tm(p)} <span style="color:#6FF6D0;font-weight:600">${escapeHtml(p.name)}</span> — ${kinds.map(escapeHtml).join(' · ')}</summary>` +
      p.done.map(a => row(a, '✅ ' + (a.detail ? apTx(a.detail) : t('act_item')))).join('') +
      p.etc.map(a => row(a, escapeHtml(t('act_' + a.kind) || a.label) + (a.detail ? ` <span class="m">${apTx(a.detail)}</span>` : ''))).join('') +
      (p.id ? `<a data-hmp="${Number(p.id)}" style="display:inline-block;margin-top:6px;color:#6FF6D0;text-decoration:underline;cursor:pointer">${escapeHtml(p.name)} ›</a>` : '') +
      `</details>`;
  }).join('');
  return `<div class="card" id="hmAct" style="border:2px solid #206042"><h3>🔔 ${t(off ? 'hmActPast' : 'hmActTitle')} <span class="cnt">${list.length}</span></h3>` +
    (body || `<div class="m">${t('hmActNone')}</div>`) + `</div>`;
}
function hmIsMgr(job) { return /매니저/.test(String(job || '')); }

async function renderHome() {
  const el = $('#content');
  // ‹ › 로 지난 날을 넘겨 본다 (2026-12-09 대표 요청: "오늘이 지나가도 전에 했던 것을 볼 수 있게")
  state.homeOff = Math.min(0, state.homeOff || 0);
  const off = state.homeOff;
  const date = kst(off);
  const month = date.slice(0, 7);
  // 팝업 「보기」로 왔으면(state.actFocus = 사람 id 목록) 그 사람들을 펼치고 그 카드로 내려간다. 새 소식으로 다시 그릴 땐 펼친 것 유지
  const focus = state.actFocus || null;
  state.actFocus = null;
  const openWho = new Set([...el.querySelectorAll('details[data-actp][open]')].map(x => x.dataset.actp).concat((focus || []).map(String)));
  el.innerHTML = `<div class="empty">…</div>`;
  const get = p => api(p).then(r => r.status === 401 ? (location.reload(), null) : (r.ok ? r.json() : null)).catch(() => null);
  const [rows, daily, mk, who, acts] = await Promise.all([
    get(`/overview?period=today&date=${date}`), get(`/daily?date=${date}`), get(`/kpi-month?month=${month}`), get('/push/who'), get(`/activity?date=${date}`)]);
  if (!rows) { el.innerHTML = `<div class="empty">${t('svErrNet')}</div>`; return; }
  const L = LANG === 'mn';
  const [y, m, d] = date.split('-').map(Number);
  const dow = t('dow' + new Date(Date.UTC(y, m - 1, d)).getUTCDay());

  // 사람별 오늘
  const ppl = rows.filter(r => r.staff_id !== state.myId).map(r => {
    const its = r.items || [];
    const done = its.filter(i => i.done).length;
    const boss = its.filter(i => i.from_boss);
    const bossDone = boss.filter(i => i.done).length;
    return { id: r.staff_id, name: r.name, job: r.job, site: hmSiteOf(r.job), mgr: hmIsMgr(r.job), total: its.length, done,
      pct: its.length ? Math.round(done / its.length * 100) : null, boss: boss.length, bossDone, pushOff: who && !who[r.staff_id] };
  });
  ppl.sort((a, b) => (b.mgr - a.mgr) || ((a.pct ?? 101) - (b.pct ?? 101)));
  const all = ppl.reduce((a, p) => [a[0] + p.done, a[1] + p.total], [0, 0]);
  const allPct = all[1] ? Math.round(all[0] / all[1] * 100) : 0;

  // 안 한 것 목록 (화면에는 일일보고 다음에 나온다)
  const alerts = [];
  const sites = daily && daily.sites ? daily.sites : [];
  for (const s of sites) if (!s.report && !s.by_check) alerts.push(t('hmNoDaily', { s: t(SITE_KEY[s.site] || 'siteFit') }));
  for (const p of ppl) if (p.boss && p.bossDone < p.boss) alerts.push(t('hmBossOpen', { n: p.name, a: p.boss - p.bossDone, b: p.boss }));
  const zero = ppl.filter(p => p.total && p.done === 0).map(p => p.name);
  if (zero.length) alerts.push(t('hmZero', { names: zero.join(', ') }));

  let h = `<div class="card"><div class="daybar${off ? ' past' : ''}" style="margin:0"><button data-hday="-1">‹</button><b style="font-size:17px">📅 ${t('dayFmt', { m, d, w: dow })}</b>` +
    `<button data-hday="1"${off ? '' : ' disabled style="opacity:.3"'}>›</button>${off ? `<button class="back" data-hday="0">${t('goToday')}</button>` : ''}</div>
    <div style="margin-top:6px">${t('hmAllPct', { p: allPct, a: all[0], b: all[1] })}</div>
    <div class="bar" style="margin-top:6px"><i style="width:${allPct}%"></i></div></div>`;
  if (typeof salHomeHtml === 'function') h += await salHomeHtml(state.homeMonth || month).catch(() => '');   // 📊 종합 (staffall.js, 2026-12-25 더보기에서 옮김)
  // 📋 매니저 일일보고 최근 14일 (drecent.js) — 오늘 보고가 아직 없어도 최근 보고가 바로 보이게
  if (typeof drcHtml === 'function') h += await drcHtml(date, { noDone: true, home: true });   // 오늘 한 일은 일일보고 탭에서만
  if (typeof sdrViewHtml === 'function') h += await sdrViewHtml(date, { home: true }).catch(() => '');   // 📝 직원 일일보고 (staffdaily.js, 2026-12-16)
  // 🔔 오늘 업데이트 — 누가 언제 무엇을 저장했나 (알림을 놓쳐도 여기 남는다)
  {
    h += hmActHtml(acts || [], off, openWho);
  }

  // ① 사업장별 일일보고 (맨 위 — 2026-12-07 "일일보고는 위에 보이게")
  for (const s of sites) {
    const r = s.report;
    const ok = !!(r || s.by_check);   // 체크만 해도 보고 처리 (2026-12-09)
    const sales = r && [r.cash, r.card, r.transfer].some(x => x != null) ? (r.cash || 0) + (r.card || 0) + (r.transfer || 0) : null;
    const ms = mk && mk.sites ? mk.sites.find(x => x.site === s.site) : null;
    const msales = ms && ms.items.find(i => i.key === 'sales');
    const sum = ms ? ms.summary : null;
    const chk = s.checklist && s.checklist.total ? `${s.checklist.done}/${s.checklist.total}` : '-';
    const cut = x => { const v = String(x || '').trim(); return v.length > 600 ? v.slice(0, 600) + '…' : v; };
    h += `<div class="card hm-site"><h3>🏢 ${t(SITE_KEY[s.site] || 'siteFit')} <span class="badge ${ok ? 'on' : ''}">${ok ? t('repSubmitted') : t('repMissing')}</span></h3>
      <div class="row">
        <div><div class="lbl">${t('hmTodaySales')}</div><div class="big">${hmMoney(sales)}</div></div>
        <div><div class="lbl">${t('hmTodayNew')}</div><div class="big">${r && r.new_members != null ? r.new_members : '-'}</div></div>
        <div><div class="lbl">${t('hmChecklist')}</div><div class="big">${chk}</div></div>
      </div>
      <div class="row">
        <div><div class="lbl">${t('hmMonthSales')}</div><b>${msales ? `${hmMoney(msales.actual)} / ${hmMoney(msales.target)}${msales.rate != null ? ` · ${msales.rate}%` : ''}` : '-'}</b></div>
        ${sum ? `<div><div class="lbl">${t('hmMonthKpi')}</div><span class="st ok">✅ ${sum.ok}</span> <span class="st warn">⚠ ${sum.warn}</span> <span class="st bad">❌ ${sum.bad}</span></div>` : ''}
      </div>
      ${hmB2bHtml(s, ms, L)}
      ${r && r.issues ? `<div class="lbl" style="margin-top:6px">⚠ ${t('repS_issues')}</div><div class="hm-txt">${escapeHtml(cut(r.issues))}</div>` : ''}
      ${r && r.tomorrow ? `<div class="lbl" style="margin-top:6px">${t('repS_tomorrow')}</div><div class="hm-txt">${escapeHtml(cut(r.tomorrow))}</div>` : ''}
      ${ok ? '' : `<div class="hm-txt" style="color:#EB7A7A">${t('hmNoDailyYet')}</div>`}
      <button class="add" data-hmgo="rep" style="margin-top:8px">${t('hmOpenDaily')}</button></div>`;
  }

  // 📌 지시 진행 상황 (asgprog.js) — 안 끝난 지시·진행률·마지막 메모 (2026-12-10)
  if (typeof apgHomeHtml === 'function') h += await apgHomeHtml();

  // 💡 마케팅 아이디어
  if (typeof idaCardHtml === 'function') h += await idaCardHtml();

  // ② 안 한 것
  h += alerts.length
    ? `<div class="card hm-alert"><b>🔴 ${t('hmTodo')}</b><ul style="margin:6px 0 0 18px;padding:0;line-height:1.7">${alerts.map(a => `<li>${escapeHtml(a)}</li>`).join('')}</ul></div>`
    : `<div class="card hm-ok">✅ ${t('hmAllGood')}</div>`;

  // ③ 사람별
  const bar = p => {
    if (p.pct == null) return `<span class="m">-</span>`;
    const c = p.pct < 50 ? 'low' : (p.pct < 80 ? 'mid' : '');
    return `<div class="pbar ${c}"><i style="width:${p.pct}%"></i></div><span class="m">${p.done}/${p.total} · ${p.pct}%</span>`;
  };
  h += `<div class="card"><h3>👥 ${t('hmPeople')}</h3><div class="m" style="margin-bottom:4px">${t('hmPeopleHint')}</div><table class="hm-ppl"><tbody>` +
    ppl.map(p => `<tr data-hmp="${p.id}"><td><b>${escapeHtml(p.name)}</b>${p.mgr ? ' ⭐' : ''}<div class="m">${escapeHtml(p.job || '')}${p.pushOff ? ' · 🔕' : ''}</div></td>` +
      `<td style="width:42%">${bar(p)}</td>` +
      `<td style="text-align:right;white-space:nowrap">${p.boss ? `<span class="st ${p.bossDone < p.boss ? 'bad' : 'ok'}">📌 ${p.bossDone}/${p.boss}</span>` : ''}</td></tr>`).join('') +
    `</tbody></table><div class="m" style="margin-top:6px">⭐ ${t('hmMgr')} · 📌 ${t('hmBossLegend')} · 🔕 ${t('pushOffBadge')}</div></div>`;
  h += `<button class="add" data-hmgo="kpis">📊 ${t('hmOpenKpi')}</button>`;
  el.innerHTML = h;
  apTrans(document.getElementById('hmAct'));   // popup.js
  if (focus) {
    const card = document.getElementById('hmAct');
    const one = focus.length === 1 && [...el.querySelectorAll('details[data-actp]')].find(x => x.dataset.actp === String(focus[0]));
    const to = one || card;
    const head = document.querySelector('header');   // 위에 붙어 있는 머리줄에 안 가리게
    if (to && to.scrollIntoView) { to.style.scrollMarginTop = ((head && head.offsetHeight) || 0) + 8 + 'px'; to.scrollIntoView({ block: 'start' }); }
  }
  if (typeof idaBind === 'function') idaBind(el);
  if (typeof apgBind === 'function') apgBind(el);
  if (typeof gmdBind === 'function') gmdBind(el, date);   // 미가 총매니저 카드의 보고 확인·코멘트

  el.querySelectorAll('[data-hday]').forEach(b => b.onclick = () => {
    const v = Number(b.dataset.hday);
    state.homeOff = v === 0 ? 0 : Math.min(0, off + v);
    render();
  });
  // 한눈에서 다른 화면으로 가면 「← 한눈에」 버튼이 보인다 (app.js homeBackSync) — 그날 날짜 그대로 연다
  el.querySelectorAll('[data-hmact]').forEach(b => b.onclick = () => { const a = (acts || []).find(x => x.id === Number(b.dataset.hmact)); if (a) apGo(a); });   // popup.js
  el.querySelectorAll('[data-hmgo]').forEach(b => b.onclick = () => { state.fromHome = true; state.repOffset = off; state.period = b.dataset.hmgo; render(); });
  el.querySelectorAll('[data-hmp]').forEach(tr => tr.onclick = () => {
    const sel = $('#bossStaffSel');
    const id = tr.dataset.hmp;
    if (sel && sel.querySelector(`option[value="${id}"]`)) { sel.value = id; state.targetStaff = Number(id); }
    state.period = 'today'; state.dayOffset = off; state.fromHome = true;
    render();
  });
}
