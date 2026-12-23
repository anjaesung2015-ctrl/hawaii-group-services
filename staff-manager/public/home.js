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
function hmIsMgr(job) { return /매니저/.test(String(job || '')); }

async function renderHome() {
  const el = $('#content');
  // ‹ › 로 지난 날을 넘겨 본다 (2026-12-09 대표 요청: "오늘이 지나가도 전에 했던 것을 볼 수 있게")
  state.homeOff = Math.min(0, state.homeOff || 0);
  const off = state.homeOff;
  const date = kst(off);
  const month = date.slice(0, 7);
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
  // 📋 매니저 일일보고 최근 14일 (drecent.js) — 오늘 보고가 아직 없어도 최근 보고가 바로 보이게
  if (typeof drcHtml === 'function') h += await drcHtml(date, { noDone: true, home: true });   // 오늘 한 일은 일일보고 탭에서만
  if (typeof sdrViewHtml === 'function') h += await sdrViewHtml(date, { home: true }).catch(() => '');   // 📝 직원 일일보고 (staffdaily.js, 2026-12-16)
  // 🔔 오늘 업데이트 — 누가 언제 무엇을 저장했나 (알림을 놓쳐도 여기 남는다)
  {
    const list = acts || [];
    const seen = new Set(), uniq = [];
    for (const a of list) { const k = a.name + '|' + a.kind; if (seen.has(k)) continue; seen.add(k); uniq.push(a); }   // 같은 사람·같은 화면은 마지막 것만
    h += `<div class="card" style="border:2px solid #206042"><h3>🔔 ${t(off ? 'hmActPast' : 'hmActTitle')} <span class="cnt">${uniq.length}</span></h3>` +
      (uniq.length ? uniq.slice(0, 20).map(a => `<div class="mtd ok" style="color:#F0CD75"><span><b>${escapeHtml(a.at.slice(11, 16))}</b> ${a.staff_id ? `<a data-hmp="${Number(a.staff_id)}" style="color:#6FF6D0;font-weight:600;text-decoration:underline;cursor:pointer">${escapeHtml(a.name)} ›</a>` : escapeHtml(a.name)} — ${escapeHtml(t('act_' + a.kind) || a.label)}${a.detail ? ` <span class="m">(${escapeHtml(a.detail)})</span>` : ''}</span>` +
        `${['daily', 'weekly', 'month', 'year', 'score', 'trainer', 'vat', 'staffatt'].includes(a.kind) ? `<button data-hmgo="${{ daily: 'rep', weekly: 'kpi', month: 'mkpi', year: 'ykpi', score: 'mscore', trainer: 'tkpi', vat: 'rep', staffatt: 'rep' }[a.kind]}">${t('bcSee')}</button>` : ''}</div>`).join('')
        : `<div class="m">${t('hmActNone')}</div>`) + `</div>`;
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
  if (typeof idaBind === 'function') idaBind(el);
  if (typeof apgBind === 'function') apgBind(el);
  if (typeof gmdBind === 'function') gmdBind(el, date);   // 미가 총매니저 카드의 보고 확인·코멘트

  el.querySelectorAll('[data-hday]').forEach(b => b.onclick = () => {
    const v = Number(b.dataset.hday);
    state.homeOff = v === 0 ? 0 : Math.min(0, off + v);
    render();
  });
  // 한눈에서 다른 화면으로 가면 「← 한눈에」 버튼이 보인다 (app.js homeBackSync) — 그날 날짜 그대로 연다
  el.querySelectorAll('[data-hmgo]').forEach(b => b.onclick = () => { state.fromHome = true; state.repOffset = off; state.period = b.dataset.hmgo; render(); });
  el.querySelectorAll('[data-hmp]').forEach(tr => tr.onclick = () => {
    const sel = $('#bossStaffSel');
    const id = tr.dataset.hmp;
    if (sel && sel.querySelector(`option[value="${id}"]`)) { sel.value = id; state.targetStaff = Number(id); }
    state.period = 'today'; state.dayOffset = off; state.fromHome = true;
    render();
  });
}
