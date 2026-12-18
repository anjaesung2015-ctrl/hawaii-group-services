// ---- KPI 한눈에 (대표 전용) — 2026-12-07 대표 요청: "한 페이지에 모아서 보여줘" ----
// 이미 있는 화면들의 API를 그대로 불러 한 장에 모은다 (보기만, 고치는 건 각 탭에서)
//   사업장별 표: 항목마다 이번 주 · 이번 달 · 올해 (실적 / 목표 · 달성률)
//   매니저 KPI 점수 · 트레이너 KPI · 아직 비어 있는 것
// app.js 의 api/t/escapeHtml/mkFmt/state/kst/render 를 쓴다. 함수 이름은 ka 로 시작 (전역 충돌 방지)

function kaMonday(d) {
  const x = new Date(d + 'T00:00:00Z');
  x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7));
  return x.toISOString().slice(0, 10);
}
function kaMonthAdd(m, n) {
  const [y, mo] = m.split('-').map(Number);
  const d = new Date(Date.UTC(y, mo - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}
// 좁은 휴대폰 화면용 짧은 숫자: 15,000,000 → 1,500만 (몽골어 15 сая), 2,500,000 → 250만
function kaShort(v) {
  if (v == null || v === '') return '-';
  const n = Number(v);
  if (!Number.isFinite(n)) return String(v);
  if (LANG === 'mn') {
    if (Math.abs(n) >= 1e9) return (Math.round(n / 1e8) / 10) + ' тэрбум';
    if (Math.abs(n) >= 1e6) return (Math.round(n / 1e5) / 10) + ' сая';
    return n.toLocaleString('en-US');
  }
  if (Math.abs(n) >= 1e8) return (Math.round(n / 1e7) / 10) + '억';
  if (Math.abs(n) >= 1e4) return Math.round(n / 1e4).toLocaleString('ko-KR') + '만';
  return n.toLocaleString('ko-KR');
}
// go = 누르면 갈 곳 (kaGoAttr) — 2026-12-18 대표: "한눈에에 있는 모든 것을 누르면 거기로 들어갈 수 있게"
function kaCell(it, go) {
  const g = go || '';
  if (!it) return `<td class="ka-c m"${g}>-</td>`;
  const st = it.status || '';
  const rate = it.rate == null ? '-' : it.rate + '%';
  return `<td class="ka-c ${st}"${g}><b>${rate}</b><span>${escapeHtml(kaShort(it.actual))}</span><span>/ ${escapeHtml(kaShort(it.target))}</span></td>`;
}
// 누를 곳 표시: p = 탭(kpi 주간 · mkpi 월간 · ykpi 연간 · mscore 점수 · tkpi 트레이너), site·key = 그 카드·줄, extra = 카드 제목(또는 트레이너 id)
function kaGoAttr(p, site, key, extra) {
  return ` data-kago="${p}"${site ? ` data-kasite="${escapeHtml(site)}"` : ''}${key ? ` data-kakey="${escapeHtml(key)}"` : ''}${extra != null && extra !== '' ? ` data-kax="${escapeHtml(String(extra))}"` : ''} style="cursor:pointer"`;
}
// 그 화면으로 가서 그 카드·줄까지 내려가 잠깐 강조 (보던 달·주·해 그대로)
async function kaGo(el) {
  const p = el.dataset.kago, site = el.dataset.kasite || '', key = el.dataset.kakey || '', x = el.dataset.kax || '';
  const off = state.kaOffset || 0;
  const today = kst();
  const month = kaMonthAdd(today.slice(0, 7), off);
  const lastDay = new Date(Date.parse(kaMonthAdd(month, 1) + '-01T00:00:00Z') - 86400000).toISOString().slice(0, 10);
  state.mkOffset = off; state.msOffset = off; state.tkOffset = off;
  state.kpiOffset = off === 0 ? 0 : Math.round((Date.parse(kaMonday(lastDay)) - Date.parse(kaMonday(today))) / (7 * 86400000));
  state.ykOffset = Number(month.slice(0, 4)) - Number(today.slice(0, 4));
  state.period = p; state.calDay = null;
  if (typeof syncActiveTab === 'function') syncActiveTab();
  window.scrollTo(0, 0);
  await render();
  kaFocus(p, site, key, x, 0);
}
function kaFocus(p, site, key, x, n) {
  let card = null;
  if (p === 'kpi' && site) card = document.querySelector(`[data-wcard="${CSS.escape(site)}"]`);
  else if (p === 'tkpi' && x) card = document.querySelector(`[data-tkcard="${CSS.escape(x)}"]`);
  else if (x) card = [...document.querySelectorAll('#content .card')].find(c => { const h = c.querySelector('h3'); return h && h.textContent.includes(x); });
  else if (!site && !key) return;
  let tg = card;
  if (card && key) tg = card.querySelector(`.mkrow[data-key="${CSS.escape(key)}"]`) || card;
  if (!tg) { if (n < 12) setTimeout(() => kaFocus(p, site, key, x, n + 1), 300); return; }
  tg.scrollIntoView({ block: 'center', behavior: 'smooth' });
  tg.style.transition = 'box-shadow .4s'; tg.style.boxShadow = '0 0 0 3px #f59e0b';
  setTimeout(() => { tg.style.boxShadow = ''; }, 2500);
}
function kaName(it) {
  const L = LANG === 'mn';
  const n = L ? (it.name_mn || it.name) : it.name;
  // 월간 이름을 기준으로 쓰되 '월 총매출' → '총매출'처럼 기간 말은 뺀다 (열 머리에 주·월·연이 있으니)
  return String(n).replace(/^(월|주) /, '').replace(/^(Сарын|7 хоногийн) /, '');
}
function kaSum(list) {
  const s = { ok: 0, warn: 0, bad: 0 };
  for (const it of list) if (it && it.status && s[it.status] != null) s[it.status]++;
  return s;
}
function kaSumHtml(s) {
  return `<span class="st ok">✅ ${s.ok}</span> <span class="st warn">⚠ ${s.warn}</span> <span class="st bad">❌ ${s.bad}</span>`;
}

function kaIsB2b(it) { return [].concat(it.src || []).some(x => /^dfield_\d+$/.test(x)); }
// 「한 / 몽」 이름은 화면 언어 쪽만
function kaB2bName(n, L) {
  const p = String(n || '').split(' / ');
  return p.length > 1 ? (L ? p[p.length - 1] : p[0]) : String(n || '');
}
function kaB2bHtml(mo, wk, yr, L) {
  let rows = '';
  for (const s of mo.sites) {
    const list = s.items.filter(kaIsB2b);
    if (!list.length) continue;
    const w = wk && wk.sites.find(x => x.site === s.site);
    const y = yr && yr.sites.find(x => x.site === s.site);
    const lb = L ? s.label_mn : s.label;
    rows += `<tr><th colspan="4" class="ka-b2b-site"${kaGoAttr('mkpi', s.site, '', lb)}>🏢 ${escapeHtml(lb)} ›</th></tr>` +
      list.map(it => `<tr><th${kaGoAttr('mkpi', s.site, it.key, lb)}>${escapeHtml(kaB2bName(it.name, L))}${it.unit ? ` <span class="m">(${escapeHtml(typeof uL === 'function' ? uL(it.unit) : it.unit)})</span>` : ''}</th>` +
        `${kaCell(w && w.items.find(i => i.key === it.key), kaGoAttr('kpi', s.site, it.key))}${kaCell(it, kaGoAttr('mkpi', s.site, it.key, lb))}${kaCell(y && y.items.find(i => i.key === it.key), kaGoAttr('ykpi', s.site, it.key, lb))}</tr>`).join('');
  }
  if (!rows) return '';
  return `<div class="card ka-site" id="kaB2b" style="border-left:4px solid #2563eb"><h3>🤝 B2B</h3>` +
    `<div class="m">${L ? 'Өдрийн тайлангийн B2B мөрийн нийлбэр (автомат)' : '일일보고 B2B 칸 합계 (자동)'}</div>` +
    `<div class="ka-wrap"><table class="ka"><thead><tr><th></th><th>${t('kaWeek')}</th><th>${t('kaMonth')}</th><th>${t('kaYear')}</th></tr></thead><tbody>${rows}</tbody></table></div></div>`;
}

async function renderKAll() {
  const el = $('#content');
  const today = kst();
  const off = state.kaOffset || 0;
  const month = kaMonthAdd(today.slice(0, 7), off);
  const year = month.slice(0, 4);
  // 이번 달이면 이번 주, 지난달이면 그 달 마지막 주
  const lastDay = new Date(Date.parse(kaMonthAdd(month, 1) + '-01T00:00:00Z') - 86400000).toISOString().slice(0, 10);
  const week = kaMonday(off === 0 ? today : lastDay);
  el.innerHTML = `<div class="empty">…</div>`;
  const get = p => api(p).then(r => r.ok ? r.json() : null).catch(() => null);
  const [mo, wk, yr, sc, tr] = await Promise.all([
    get(`/kpi-month?month=${month}`), get(`/weekly?week=${week}`), get(`/kpi-year?year=${year}`),
    get(`/mscore?month=${month}`), get(`/trainer-kpi?month=${month}`)]);
  if (!mo) { el.innerHTML = `<div class="empty">${t('svErrNet')}</div>`; return; }
  const L = LANG === 'mn';
  const past = off !== 0;
  let h = `<div class="daybar${past ? ' past' : ''}"><button data-kam="-1">‹</button><span>${t('kaTitleMonth', { m: Number(month.slice(5)), y: year })}</span><button data-kam="1">›</button>` +
    (past ? `<button class="back" data-kam="0">${t('kaThisMonth')}</button>` : '') + `</div>`;
  if (state.kaSaved) {
    h += `<div class="card hm-ok">✅ ${t('kaSavedMsg', { tab: t(state.kaSaved.from), at: state.kaSaved.at })}</div>`;
    state.kaSaved = null;
  }
  h += `<div class="card"><b>📊 ${t('kaTitle')}</b><div class="m" style="margin-top:4px">${t('kaHint', { w: week.slice(5).replace('-', '/') })}</div></div>`;

  // ---- 🤝 B2B (2026-12-18 대표: "KPI B2B 한눈에에서 볼 수 있도록") ----
  // 일일보고 칸과 연결된 추가 KPI(src dfield_*) = 한눈에 🤝 B2B 칸과 같은 기준. 사업장마다 주 · 월 · 연
  h += kaB2bHtml(mo, wk, yr, L);

  // ---- 아직 비어 있는 것 ----
  const todo = [];   // [글, 갈 곳]
  for (const s of mo.sites) {
    const lbl = L ? s.label_mn : s.label;
    if (!s.items.some(i => i.actual != null)) todo.push([t('kaNoActual', { s: lbl }), kaGoAttr('mkpi', s.site, '', lbl)]);
    const w = wk && wk.sites.find(x => x.site === s.site);
    if (w && !w.kpi) todo.push([t('kaNoWeek', { s: lbl }), kaGoAttr('kpi', s.site)]);
    const noT = s.items.filter(i => i.target == null);
    if (noT.length) todo.push([t('kaNoTarget', { s: lbl, n: noT.length }), kaGoAttr('mkpi', s.site, noT[0].key, lbl)]);
  }
  if (sc) for (const c of sc.cards) if (c.missing) todo.push([t('kaScoreMissing', { s: L ? c.label_mn : c.label, n: c.missing }), kaGoAttr('mscore', '', '', L ? c.label_mn : c.label)]);
  if (tr && tr.trainers) for (const p of tr.trainers) if (!p.items.some(i => i.target != null)) todo.push([t('kaTrainerEmpty', { s: p.name }), kaGoAttr('tkpi', '', '', p.staff_id)]);
  if (todo.length) h += `<div class="card ka-todo"><b>⚠ ${t('kaTodo')}</b><ul>${todo.map(([x, g]) => `<li${g}><u>${escapeHtml(x)}</u> ›</li>`).join('')}</ul></div>`;

  // ---- 사업장별: 항목 × (주 · 월 · 연) ----
  for (const s of mo.sites) {
    const w = wk && wk.sites.find(x => x.site === s.site);
    const y = yr && yr.sites.find(x => x.site === s.site);
    const wi = k => w && w.items.find(i => i.key === k);
    const yi = k => y && y.items.find(i => i.key === k);
    const lb = L ? s.label_mn : s.label;
    const rows = s.items.map(it => `<tr><th${kaGoAttr('mkpi', s.site, it.key, lb)}>${escapeHtml(kaName(it))}${it.dir === 'down' ? ` <span class="m">↓</span>` : ''}</th>${kaCell(wi(it.key), kaGoAttr('kpi', s.site, it.key))}${kaCell(it, kaGoAttr('mkpi', s.site, it.key, lb))}${kaCell(yi(it.key), kaGoAttr('ykpi', s.site, it.key, lb))}</tr>`).join('');
    h += `<div class="card ka-site"><h3${kaGoAttr('mkpi', s.site, '', lb)}>📈 ${escapeHtml(lb)} ›</h3>
      <div class="ka-sums"><span${kaGoAttr('kpi', s.site)}><span class="m">${t('kaWeek')}</span> ${kaSumHtml(kaSum(w ? w.items : []))}</span><br><span${kaGoAttr('mkpi', s.site, '', lb)}><span class="m">${t('kaMonth')}</span> ${kaSumHtml(s.summary)}</span><br><span${kaGoAttr('ykpi', s.site, '', lb)}><span class="m">${t('kaYear')}</span> ${kaSumHtml(y ? y.summary : kaSum([]))}</span></div>
      <div class="ka-wrap"><table class="ka"><thead><tr><th></th><th>${t('kaWeek')}</th><th>${t('kaMonth')}</th><th>${t('kaYear')}</th></tr></thead><tbody>${rows}</tbody></table></div>
      <div class="m ka-legend">${t('kaLegend')}</div></div>`;
  }

  // ---- 매니저 KPI 점수 ----
  if (sc && sc.cards && sc.cards.length) {
    h += `<div class="card"><h3>🏅 ${t('mscore')}</h3><table class="ka"><thead><tr><th></th><th>${t('kaScore')}</th><th>${t('kaGrade')}</th><th>${t('kaFilled')}</th></tr></thead><tbody>` +
      sc.cards.map(c => `<tr${kaGoAttr('mscore', '', '', L ? c.label_mn : c.label)}><th>${escapeHtml(L ? c.label_mn : c.label)} ›</th><td class="ka-c"><b>${c.total ?? 0}</b></td><td class="ka-c"><b>${escapeHtml(c.grade || '-')}</b></td><td class="ka-c"><span>${c.items.length - (c.missing || 0)} / ${c.items.length}${c.submitted_at ? ' ✅' : ''}</span></td></tr>`).join('') +
      `</tbody></table></div>`;
  }

  // ---- 트레이너 KPI ----
  if (tr && tr.trainers && tr.trainers.length) {
    const keys = tr.trainers[0].items;
    h += `<div class="card"><h3>🏋 ${t('tkpi')}</h3><div class="ka-wrap"><table class="ka"><thead><tr><th></th>${tr.trainers.map(p => `<th${kaGoAttr('tkpi', '', '', p.staff_id)}>${escapeHtml(p.name)} ›</th>`).join('')}</tr></thead><tbody>` +
      keys.map(k => `<tr><th>${escapeHtml(L ? (k.name_mn || k.name) : k.name)}</th>${tr.trainers.map(p => kaCell(p.items.find(i => i.key === k.key), kaGoAttr('tkpi', '', k.key, p.staff_id))).join('')}</tr>`).join('') +
      `</tbody></table></div></div>`;
  }
  h += `<div class="m" style="text-align:center;margin:10px 0 20px">${t('kaGoTabs')}</div>`;
  el.innerHTML = h;
  el.querySelectorAll('[data-kago]').forEach(b => b.onclick = (e) => { e.stopPropagation(); kaGo(b); });
  el.querySelectorAll('[data-kam]').forEach(b => b.onclick = () => {
    const v = Number(b.dataset.kam);
    state.kaOffset = v === 0 ? 0 : Math.min(0, (state.kaOffset || 0) + v);
    render();
  });
}
