// ---- 연간 KPI 탭 — 월간 KPI를 1년치로 모아 본다 ----
// 연간 목표(직접 입력, 비우면 월 목표 기준 추천값) · 올해 누적 실적 · 달성률 · 월별 기록
// app.js 의 api/t/escapeHtml/mkFmt/saveReq/saveSay/render/state/kst 를 쓴다. 함수 이름은 yk 로 시작 (전역 충돌 방지)

function ykRowHtml(it, edit) {
  const L = LANG === 'mn';
  const st = it.status === 'ok' ? 'good' : (it.status || '');
  const unit = it.unit ? ` (${escapeHtml(uL(it.unit))})` : '';
  const tgt = edit
    ? `<input inputmode="decimal" data-yk="${escapeHtml(it.key)}" value="${it.target_src === 'saved' ? escapeHtml(mkFmt(it.target, it.unit)) : ''}"${it.suggest != null ? ` placeholder="${escapeHtml(mkFmt(it.suggest, it.unit))}"` : ''}>`
    : `<span class="mkv">${escapeHtml(mkFmt(it.target, it.unit) || '-')}</span>`;
  const src = it.target_src === 'suggest' ? `<div class="mkauto">💡 ${t(it.agg === 'sum' ? 'ykSuggestSum' : 'ykSuggestSame')}</div>` : '';
  const months = it.months.map(p => `<div class="kday"><span class="m">${Number(p.month.slice(5))}${t('ykMonthUnit')}</span> · ${t('mkTarget')} ${escapeHtml(mkFmt(p.target, it.unit) || '-')} · ${t('mkActual')} <b>${escapeHtml(mkFmt(p.actual, it.unit) || '-')}</b>${p.rate != null ? ` · ${p.rate}%` : ''}</div>`).join('');
  return `<div class="mkrow ${st}" data-key="${escapeHtml(it.key)}">
    <div class="mkhead"><b>${escapeHtml(L ? (it.name_mn || it.name) : it.name)}</b><span class="m">${unit}</span> <span class="tag">${t('ykAgg_' + it.agg)}</span>${it.dir === 'down' ? ` <span class="tag dn">${t('mkDown')}</span>` : ''}</div>
    <div class="mkvals"><label>${t('ykTarget')}${tgt}</label><label>${t('ykActual')}<span class="mkv">${escapeHtml(mkFmt(it.actual, it.unit) || '-')}</span></label>
      <div class="mkres"><span class="mkrate">${it.rate == null ? '-' : it.rate + '%'}</span><span class="m">${t('ykDataMonths', { n: it.data_months })}</span></div></div>
    ${src}
    <details class="kinhist"><summary>📅 ${t('ykByMonth')}</summary>${months || `<div class="m">-</div>`}</details>
  </div>`;
}

async function renderYKpi() {
  const el = $('#content');
  const year = String(Number(kst().slice(0, 4)) + (state.ykOffset || 0));
  const r = await api(`/kpi-year?year=${year}`).catch(() => null);
  if (!r) { el.innerHTML = `<div class="empty">${t('svErrNet')}</div>`; return; }
  if (r.status === 401) { location.reload(); return; }
  if (!r.ok) { el.innerHTML = `<div class="empty">${t('noEntry')}</div>`; return; }
  const d = await r.json();
  if (!state.ykSite || !d.sites.some(s => s.site === state.ykSite)) state.ykSite = d.sites[0].site;
  const s = d.sites.find(x => x.site === state.ykSite);
  const edit = d.editable.includes(s.site);
  const past = (state.ykOffset || 0) !== 0;
  const L = LANG === 'mn';
  const tabs = d.sites.length > 1 ? `<div class="mktabs">` + d.sites.map(x =>
    `<button data-yks="${escapeHtml(x.site)}" class="${x.site === s.site ? 'on' : ''}">${escapeHtml(L ? x.label_mn : x.label)}</button>`).join('') + `</div>` : '';
  const sum = s.summary;
  el.innerHTML = `<div class="daybar${past ? ' past' : ''}"><button data-ykm="-1">‹</button><span>${t('ykYear', { y: year })}</span><button data-ykm="1">›</button>` +
    (past ? `<button class="back" data-ykm="0">${t('ykThisYear')}</button>` : '') + `</div>` +
    `<div class="card"><b>📈 ${t('ykTitle')}</b><div class="m" style="margin-top:4px">${t('ykHint')}</div></div>` + tabs +
    `<div class="card rep mk"><h3>📈 ${escapeHtml(L ? s.label_mn : s.label)} — ${year}</h3>` +
    `<div class="m">✅ ${sum.ok} · ⚠ ${sum.warn} · ❌ ${sum.bad}</div>` +
    s.items.map(it => ykRowHtml(it, edit)).join('') +
    (edit ? `<button class="save" data-yksave>${t('mkSave')}</button>` : '') + `<div class="m svmsg" id="ykMsg"></div>` + wkLogHtml(s) + `</div>`;

  el.querySelectorAll('[data-ykm]').forEach(b => b.onclick = () => {
    const v = Number(b.dataset.ykm);
    state.ykOffset = v === 0 ? 0 : (state.ykOffset || 0) + v;
    render();
  });
  el.querySelectorAll('[data-yks]').forEach(b => b.onclick = () => { state.ykSite = b.dataset.yks; render(); });
  if (!edit) return;
  const card = el.querySelector('.card.mk');
  const put = () => {
    const items = [...card.querySelectorAll('[data-yk]')].map(i => ({ key: i.dataset.yk, target: i.value }));
    saveSay($('#ykMsg'), 'busy');
    return saveReq('/kpi-year', 'PUT', { site: s.site, year, items });
  };
  card.querySelectorAll('[data-yk]').forEach(i => {
    i.oninput = () => saveSay($('#ykMsg'), 'dirty');
    i.onchange = async () => saveSay($('#ykMsg'), await put());
  });
  const save = card.querySelector('[data-yksave]');
  save.onclick = async () => {
    save.disabled = true;
    const res = await put();
    save.disabled = false;
    if (res.ok) { if (await goKAll('ykpi')) return; await render(); }
    saveSay($('#ykMsg'), res);
  };
}
