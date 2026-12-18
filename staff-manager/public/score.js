// ---- KPI 점수 탭 (매니저 KPI 100점 · 등급 + 대표 체크) ----
// app.js 의 api/t/escapeHtml/mkFmt/mkMonthOf/flashSaved/render/state 를 쓴다. 함수 이름은 ms 로 시작 (전역 충돌 방지)
const MS_CHECK = '__check__';

function msPts(v) { return v == null ? '-' : (Math.round(v * 10) / 10).toString(); }
function msMoney(v) { return v == null ? '-' : Number(v).toLocaleString('ko-KR') + '₮'; }

function msGuideHtml() {
  return `<details class="mkguide"><summary>${t('msGuideTitle')}</summary><ul>` +
    ['msG1', 'msG2', 'msG3', 'msG4', 'msG5', 'msG6'].map(k => `<li>${t(k)}</li>`).join('') + `</ul></details>`;
}

function msRowHtml(it, edit, boss) {
  const L = LANG === 'mn';
  const name = L ? it.name_mn : it.name;
  const method = L ? it.method_mn : it.method;
  const unit = it.unit === '₮' ? '₮' : it.unit;
  const tgt = boss
    ? `<input inputmode="decimal" data-ms="target" value="${escapeHtml(mkFmt(it.target, it.unit))}"${it.def_target != null ? ` placeholder="${escapeHtml(mkFmt(it.def_target, it.unit))}"` : ''}>`
    : `<span class="mkv">${escapeHtml(mkFmt(it.target, it.unit) || t('msNoTarget'))}</span>`;
  const act = edit
    ? `<input inputmode="decimal" data-ms="actual" value="${escapeHtml(mkFmt(it.manual, it.unit))}"${it.auto_val != null ? ` placeholder="${escapeHtml(mkFmt(it.auto_val, it.unit))}"` : ''}>`
    : `<span class="mkv">${escapeHtml(mkFmt(it.actual, it.unit) || '-')}</span>`;
  const st = it.actual == null ? 'bad' : it.rate >= 100 ? 'good' : it.rate >= 80 ? 'warn' : 'bad';
  const auto = it.auto ? `<div class="mkauto${it.manual != null ? ' off' : ''}">🔄 ${it.auto_val != null
    ? t('msAutoVal', { v: mkFmt(it.auto_val, it.unit) + (unit === '₮' || unit === '%' ? unit : ' ' + uL(unit)) }) + (it.auto_note != null ? ` (${escapeHtml(String(it.auto_note))})` : '')
    : t('msAutoNone')}${it.manual != null ? ' · ' + t('mkManualWins') : ''}</div>` : '';
  const kind = it.kind === 'down' ? `<span class="tag dn">${t('mkDown')}</span>` : it.kind === 'cnt' ? `<span class="tag dn">${t('msCnt')}</span>` : '';
  return `<div class="mkrow ${st}" data-key="${escapeHtml(it.key)}">
    <div class="mkhead"><b>${escapeHtml(name)}</b> <span class="m">(${escapeHtml(uL(it.unit))})</span> <span class="tag">${t('msWeight', { w: it.w })}</span>${kind}</div>
    <div class="mkmeta">${escapeHtml(method)}</div>
    <div class="mkvals"><label>${t('mkTarget')}${tgt}</label><label>${t('mkActual')}${act}</label>
      <div class="mkres"><span class="mkrate">${msPts(it.pts)}<span class="m">/${it.w}</span></span><span class="m">${it.actual == null ? t('msNoActual') : (it.rate == null ? t('msNoTarget') : it.rate + '%')}</span></div></div>
    ${auto}
  </div>`;
}

function msCardHtml(c, edit, boss) {
  const L = LANG === 'mn';
  const gc = { S: '#7c3aed', A: '#16a34a', B: '#f59e0b', C: '#dc2626' }[c.grade];
  const miss = c.missing ? `<div class="hint">${t('msMissing', { n: c.missing })}</div>` : '';
  const sub = c.submitted_at ? `✅ ${t('msSubmitted', { at: escapeHtml(c.submitted_at.slice(5, 16)) })}` : t('msNotSubmitted');
  const bossBox = boss
    ? `<div class="mkmeta" style="margin-top:8px"><label style="display:flex;flex-direction:row;align-items:center;justify-content:flex-start;gap:6px;font-size:14px;color:#ECE7DC"><input type="checkbox" style="width:20px;height:20px;margin:0" data-msok ${c.boss_ok ? 'checked' : ''}> ${t('msBossOk')}</label>
       <input data-mscmt value="${escapeHtml(c.boss_comment)}" placeholder="${t('msComment')}" style="width:100%;margin-top:4px;padding:6px;border:1px solid #2E2E2E;border-radius:6px;box-sizing:border-box"></div>`
    : (c.boss_ok || c.boss_comment ? `<div class="mkex">${c.boss_ok ? '👍 ' + t('msBossOk') : ''} ${escapeHtml(c.boss_comment)}</div>` : '');
  return `<div class="card rep mk ms"><h3>🏅 ${escapeHtml(L ? c.label_mn : c.label)}</h3>
    <div style="display:flex;align-items:baseline;gap:10px;margin:4px 0"><span style="font-size:30px;font-weight:800">${msPts(c.total)}</span><span class="m">/100</span>
      <span style="font-size:18px;font-weight:800;color:${gc}">${t('msGrade', { g: c.grade })}</span></div>
    ${miss}<div class="m">${sub}</div>${bossBox}
    ${c.items.map(it => msRowHtml(it, edit, boss)).join('')}
    ${edit ? `<button class="save" data-mssave>${t('mkSave')}</button>` : ''}
    ${edit && !boss ? `<button class="save" data-mssubmit style="background:#16a34a;margin-top:6px">${t('msSubmit')}</button>` : ''}
    <span class="m" id="msMsg"></span>${wkLogHtml(c)}</div>`;   // 저장된 것 (2026-12-07)
}

function msCheckHtml(d) {
  const L = LANG === 'mn';
  const site = s => s === '센터' ? (L ? 'Төв' : '센터') : (L ? 'Фитнес' : '피트니스');
  const warn = w => w ? `<span class="st bad">${t('msWarn')}</span>` : `<span class="st good">OK</span>`;
  const inp = k => `<input inputmode="decimal" data-msc="${k}" value="${escapeHtml(mkFmt(d.inputs[k], '₮'))}" style="width:140px;padding:6px;border:1px solid #2E2E2E;border-radius:6px">`;
  const row = (k, body, w) => `<div class="mkrow ${w ? 'bad' : 'good'}"><div class="mkhead"><b>${t('msC_' + k)}</b> ${warn(w)}</div>
    <div class="mkmeta">${t('msCw_' + k)}</div><div style="margin-top:4px">${body}</div></div>`;
  const R = k => d.rows.find(x => x.key === k);
  const sales = R('sales').sites.map(s => `${site(s.site)}: ${msMoney(s.cur)} <span class="m">(${t('msPrevM')} ${msMoney(s.prev)}${s.chg != null ? `, ${s.chg > 0 ? '+' : ''}${s.chg}%` : ''})</span>`).join('<br>');
  const profit = `${site('센터')} ${inp('profit_c')}<br>${site('피트니스')} ${inp('profit_f')}`;
  const cash = `${t('msCash')} ${inp('cash')}<br>${t('msFixed')} ${inp('fixed')}<br>→ <b>${R('cash').value ?? '-'}</b> ${t('msMonths')}`;
  const labor = `${t('msLabor')} ${inp('labor')}<br>→ <b>${R('labor').value ?? '-'}%</b>`;
  const wd = `<b>${R('weekday').value ?? '-'}%</b>`;
  const diff = `<b>${R('diff').value ?? '-'}</b> ${t('msCases')}`;
  const sc = R('scores').scores.map(s => `${escapeHtml(L ? s.label_mn : s.label)}: <b>${msPts(s.total)}</b> (${s.grade})`).join('<br>');
  return `<div class="card rep mk ms"><h3>👀 ${t('msCheckTitle')}</h3><div class="hint">${t('msCheckHint')}</div>` +
    row('sales', sales, R('sales').warn) + row('profit', profit, R('profit').warn) + row('cash', cash, R('cash').warn) +
    row('labor', labor, R('labor').warn) + row('weekday', wd, R('weekday').warn) + row('diff', diff, R('diff').warn) + row('scores', sc, R('scores').warn) +
    `<button class="save" data-mscsave>${t('mkSave')}</button><span class="m" id="msMsg"></span>` + msCheckLogHtml(d, site) + `</div>`;
}
// 대표 체크 「저장된 것」 — 바꾼 숫자만 한 건씩 (2026-12-08)
function msCheckLogHtml(d, site) {
  const log = d.log || [];
  if (!log.length) return '';
  const name = { profit_c: site('센터') + ' ' + t('msC_profit'), profit_f: site('피트니스') + ' ' + t('msC_profit'), cash: t('msCash'), fixed: t('msFixed'), labor: t('msLabor') };
  const rows = log.map(l => `<div class="ma"><div class="mabody"><div class="m">${escapeHtml(l.at.replace('-', '/'))} · ${t('boss1')}</div>` +
    Object.entries(l.data.vals || {}).map(([k, v]) => `<div style="margin-top:3px"><b>${escapeHtml(name[k] || k)}</b> ${escapeHtml(v == null ? '-' : msMoney(v))}</div>`).join('') + `</div></div>`).join('');
  return `<div class="card" style="margin-top:12px"><h3>📋 ${t('freeSavedList')} <span class="cnt">${log.length}</span></h3>${rows}</div>`;
}

async function renderMScore() {
  const el = $('#content');
  const month = mkMonthOf(state.msOffset || 0);
  const r = await api(`/mscore?month=${month}`);
  if (r.status === 401) { location.reload(); return; }
  if (!r.ok) { el.innerHTML = `<div class="empty">${t('noEntry')}</div>`; return; }
  const d = await r.json();
  const roles = d.cards.map(c => c.role).concat(d.boss ? [MS_CHECK] : []);
  if (!roles.includes(state.msRole)) state.msRole = roles[0];
  const [y, m] = month.split('-').map(Number);
  const past = (state.msOffset || 0) !== 0;
  const L = LANG === 'mn';
  const tabs = roles.length > 1 ? `<div class="mktabs">` + roles.map(x => {
    const c = d.cards.find(k => k.role === x);
    const lab = c ? `${L ? c.label_mn : c.label} <b>${msPts(c.total)}</b>` : t('msCheckTab');
    return `<button data-msr="${x}" class="${x === state.msRole ? 'on' : ''}">${lab}</button>`;
  }).join('') + `</div>` : '';
  let body;
  if (state.msRole === MS_CHECK) {
    const cr = await api(`/mscore/check?month=${month}`);
    body = cr.ok ? msCheckHtml(await cr.json()) : `<div class="empty">${t('noEntry')}</div>`;
  } else {
    const c = d.cards.find(k => k.role === state.msRole);
    body = msCardHtml(c, d.editable.includes(c.role), d.boss);
  }
  el.innerHTML = `<div class="daybar${past ? ' past' : ''}"><button data-msm="-1">‹</button><span>${t('mkMonth', { y, m })}</span><button data-msm="1">›</button>` +
    (past ? `<button class="back" data-msm="0">${t('mkThisMonth')}</button>` : '') + `</div>` + msGuideHtml() + tabs + body;

  el.querySelectorAll('[data-msm]').forEach(b => b.onclick = () => {
    const v = Number(b.dataset.msm);
    state.msOffset = v === 0 ? 0 : (state.msOffset || 0) + v;
    render();
  });
  el.querySelectorAll('[data-msr]').forEach(b => b.onclick = () => { state.msRole = b.dataset.msr; render(); });

  const csave = el.querySelector('[data-mscsave]');
  if (csave) csave.onclick = async () => {
    const inputs = {};
    el.querySelectorAll('[data-msc]').forEach(i => { inputs[i.dataset.msc] = i.value; });
    csave.disabled = true;
    saveSay($('#msMsg'), 'busy');
    const res = await saveReq('/mscore/check', 'PUT', { month, inputs });
    csave.disabled = false;
    if (res.ok) await render();
    saveSay($('#msMsg'), res);
  };

  const card = el.querySelector('.card.ms');
  const role = state.msRole;
  const save = el.querySelector('[data-mssave]');
  const doSave = async () => {
    const items = [...card.querySelectorAll('.mkrow')].map(row => {
      const o = { key: row.dataset.key };
      row.querySelectorAll('[data-ms]').forEach(i => { o[i.dataset.ms] = i.value; });
      return o;
    });
    const body = { role, month, items };
    saveSay($('#msMsg'), 'busy');
    const res = await saveReq('/mscore', 'PUT', body);
    if (!res.ok) saveSay($('#msMsg'), res);
    return res;
  };
  if (save) {
    // 칸에서 나가면 자동 저장 (화면은 그대로 둔다)
    card.querySelectorAll('[data-ms]').forEach(i => i.onchange = async () => { const r = await doSave(); if (r.ok) saveSay($('#msMsg'), r); });
    save.onclick = async () => {
      save.disabled = true;
      const res = await doSave();
      save.disabled = false;
      if (res.ok) { if (await goKAll('mscore')) return; await render(); saveSay($('#msMsg'), res); }
    };
  }
  const sub = el.querySelector('[data-mssubmit]');
  if (sub) sub.onclick = async () => {
    sub.disabled = true;
    if (!(await doSave()).ok) { sub.disabled = false; return; }
    const res = await saveReq('/mscore/submit', 'POST', { role, month });
    sub.disabled = false;
    if (res.ok) await render();
    saveSay($('#msMsg'), res);
  };
  const ok = el.querySelector('[data-msok]'), cmt = el.querySelector('[data-mscmt]');
  const bossSave = async () => {
    const res = await saveReq('/mscore/boss', 'PATCH', { role, month, boss_ok: ok.checked ? 1 : 0, boss_comment: cmt.value });
    saveSay($('#msMsg'), res);
  };
  if (ok) ok.onchange = bossSave;
  if (cmt) cmt.onchange = bossSave;
}
