// ---- 트레이너 KPI 탭 ----
// 트레이너: 본인 목표·실적 입력(칸에서 나가면 자동 저장) / 대표·총매니저·피트니스 매니저: 트레이너별 보기
// app.js 의 api/t/escapeHtml/mkFmt/mkMonthOf/saveReq/saveSay/render/state 를 쓴다. 함수 이름은 tk 로 시작 (전역 충돌 방지)

function tkNum(v) {
  if (v == null || String(v).trim() === '') return null;
  const n = Number(String(v).replace(/[,\s₮%]/g, ''));
  return Number.isFinite(n) ? n : null;
}
function tkRate(target, actual) {
  if (target == null || actual == null || !(target > 0)) return null;
  return Math.round(actual / target * 1000) / 10;
}
function tkStatus(rate) { return rate == null ? '' : rate >= 100 ? 'good' : rate >= 80 ? 'warn' : 'bad'; }
function tkResHtml(rate) {
  const st = tkStatus(rate);
  return `<span class="mkrate">${rate == null ? '-' : rate + '%'}</span><span class="m">${st ? t('tk_' + st) : t('tkNoRate')}</span>`;
}

function tkRowHtml(it, edit, year) {
  const L = LANG === 'mn';
  const inp = (k, v) => edit
    ? `<input inputmode="decimal" data-tk="${k}" value="${escapeHtml(mkFmt(v, it.unit))}">`
    : `<span class="mkv">${escapeHtml(mkFmt(v, it.unit) || '-')}</span>`;
  const tag = it.scope === 'year' ? ` <span class="tag">${t('tkYearTag', { y: year })}</span>` : '';
  return `<div class="mkrow ${tkStatus(it.rate)}" data-key="${escapeHtml(it.key)}">
    <div class="mkhead"><b>${escapeHtml(L ? it.name_mn : it.name)}</b> <span class="m">(${escapeHtml(uL(it.unit))})</span>${tag}</div>
    <div class="mkmeta">${escapeHtml(L ? it.hint_mn : it.hint)}</div>
    <div class="mkvals"><label>${t('mkTarget')}${inp('target', it.target)}</label><label>${t('mkActual')}${inp('actual', it.actual)}</label>
      <div class="mkres">${tkResHtml(it.rate)}</div></div>
  </div>`;
}

function tkCardHtml(c, edit, year) {
  const done = c.items.filter(i => i.rate != null);
  const avg = done.length ? Math.round(done.reduce((a, i) => a + Math.min(i.rate, 150), 0) / done.length) : null;
  const upd = c.updated_at ? t('tkUpdated', { at: escapeHtml(c.updated_at.slice(5, 16).replace('-', '/')) }) : t('tkNotYet');
  return `<div class="card rep mk tk" data-tkcard="${c.staff_id}"><h3>${c.kind === 'lesson' ? '🎾' : '🏋️'} ${escapeHtml(c.name)}${c.kind === 'lesson' ? ` <span class="tag">${t('tkLessonTag')}</span>` : ''}</h3>
    <div class="m">${upd}${avg != null ? ` · ${t('tkAvg', { v: avg })}` : ''}</div>
    ${c.items.map(it => tkRowHtml(it, edit, year)).join('')}
    ${edit ? `<button class="save" data-tksave>${t('mkSave')}</button>` : ''}
    <div class="m svmsg" id="tkMsg"></div>${wkLogHtml(c)}</div>`;   // 저장된 것 (2026-12-07)
}

// 제목: PT 만 = 트레이너 KPI, 레슨 만 = 센터 레슨 KPI, 섞이면 둘 다 (2026-12-18)
function tkHeadOf(list) {
  const ks = new Set((list || []).map(c => c.kind || 'pt'));
  if (ks.size === 1 && ks.has('lesson')) return '🎾 ' + t('tkTitleLesson');
  if (ks.size === 2) return '🏋️ ' + t('tkTitle') + ' · 🎾 ' + t('tkTitleLesson');
  return '🏋️ ' + t('tkTitle');
}

async function renderTKpi() {
  const el = $('#content');
  const month = mkMonthOf(state.tkOffset || 0);
  const r = await api(`/trainer-kpi?month=${month}`).catch(() => null);
  if (!r) { el.innerHTML = `<div class="empty">${t('svErrNet')}</div>`; return; }
  if (r.status === 401) { location.reload(); return; }
  if (!r.ok) { el.innerHTML = `<div class="empty">${t('noEntry')}</div>`; return; }
  const d = await r.json();
  const [y, m] = month.split('-').map(Number);
  const past = (state.tkOffset || 0) !== 0;
  const edit = d.access === 'edit' && d.editable;
  const head = `<div class="daybar${past ? ' past' : ''}"><button data-tkm="-1">‹</button><span>${t('mkMonth', { y, m })}</span><button data-tkm="1">›</button>` +
    (past ? `<button class="back" data-tkm="0">${t('mkThisMonth')}</button>` : '') + `</div>` +
    `<div class="card"><b>${tkHeadOf(d.trainers)}</b><div class="m" style="margin-top:4px">${t(d.access === 'edit' ? 'tkHintEdit' : 'tkHintView')}</div>` +
    (d.access === 'edit' && !d.editable ? `<div class="hint">🔒 ${t('tkLocked')}</div>` : '') + `</div>`;
  el.innerHTML = head + (d.trainers.length ? d.trainers.map(c => tkCardHtml(c, edit, y)).join('') : `<div class="empty">${t('tkNone')}</div>`);

  el.querySelectorAll('[data-tkm]').forEach(b => b.onclick = () => {
    const v = Number(b.dataset.tkm);
    state.tkOffset = v === 0 ? 0 : (state.tkOffset || 0) + v;
    render();
  });
  if (!edit) return;
  const card = el.querySelector('[data-tkcard]');
  const msg = () => card.querySelector('#tkMsg');
  // 넣는 대로 % 다시 계산
  card.querySelectorAll('.mkrow').forEach(row => row.querySelectorAll('[data-tk]').forEach(i => i.oninput = () => {
    const rate = tkRate(tkNum(row.querySelector('[data-tk="target"]').value), tkNum(row.querySelector('[data-tk="actual"]').value));
    row.className = 'mkrow ' + tkStatus(rate);
    row.querySelector('.mkres').innerHTML = tkResHtml(rate);
    saveSay(msg(), 'dirty');
  }));
  const put = async () => {
    const items = [...card.querySelectorAll('.mkrow')].map(row => {
      const o = { key: row.dataset.key };
      row.querySelectorAll('[data-tk]').forEach(i => { o[i.dataset.tk] = i.value; });
      return o;
    });
    saveSay(msg(), 'busy');
    const res = await saveReq('/trainer-kpi', 'PUT', { month, items });
    saveSay(msg(), res);
    return res;
  };
  card.querySelectorAll('[data-tk]').forEach(i => i.onchange = put);
  const save = card.querySelector('[data-tksave]');
  save.onclick = async () => {
    save.disabled = true;
    const res = await put();
    save.disabled = false;
    if (res.ok) { if (await goKAll('tkpi')) return; await render(); saveSay($('#tkMsg'), res); }
  };
}
