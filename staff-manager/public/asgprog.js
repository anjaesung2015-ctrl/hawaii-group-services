// 지시 진행 상황 (2026-12-10) — 서버 asgprog.js
//   직원: 받은 📌 지시에 ▶ 시작 / 📝 진행 상황(%·메모) / 완료 체크
//   대표·매니저: 한눈에 「📌 지시 진행 상황」 카드, 지시할 때 마감일
const APG_T = {
  ko: { todo: '안 시작', doing: '진행중', done: '마무리', start: '▶ 시작', upd: '📝 진행 상황 적기', save: '저장', pct: '진행률', note: '오늘 한 것·막힌 것·다음 할 것',
    due: '마감', overdue: '마감 지남', dueOpt: '마감일 (선택)', log: '진행 기록', logNone: '기록 없음', title: '지시 진행 상황', hint: '안 끝난 지시 + 최근 30일 마무리. 마감 지난 것·안 시작한 것이 위에.',
    dayN: '{n}일째', none: '진행 중인 지시가 없습니다', last: '마지막', by: '보냄', fail: '저장 실패', needNote: '진행률이나 내용을 적어 주세요', doneHint: '저장하면 대표에게 바로 보고됩니다. 진행될 때마다 계속 적을 수 있어요. 다 끝나면 ☑ 체크하세요',
    k_start: '시작', k_note: '진행', k_done: '마무리', k_reopen: '다시 열림', more: '마무리 {n}건 보기', rest: '나머지 {n}건 보기', boss: '대표',
    all: '전체', graph: '📊 그래프로 보기', byPerson: '사람별', avg: '진행중 평균 진행률 {n}%', cnt: '{n}건', noneF: '해당 지시가 없습니다', tapHint: '👆 이름을 누르면 그 사람 「오늘」 화면, 색깔 막대를 누르면 그 지시 목록', goPerson: '{name} 「오늘」 화면 보기 ›' },
  mn: { todo: 'Эхлээгүй', doing: 'Хийгдэж байна', done: 'Дууссан', start: '▶ Эхлэх', upd: '📝 Явцаа бичих', save: 'Хадгалах', pct: 'Гүйцэтгэл', note: 'Өнөөдөр юу хийсэн, юу саад болсон, дараа юу хийх',
    due: 'Хугацаа', overdue: 'Хугацаа хэтэрсэн', dueOpt: 'Дуусах хугацаа (заавал биш)', log: 'Явцын түүх', logNone: 'Түүх алга', title: 'Даалгаврын явц', hint: 'Дуусаагүй даалгавар + сүүлийн 30 хоногт дууссан. Хугацаа хэтэрсэн, эхлээгүй нь дээр.',
    dayN: '{n} дэх өдөр', none: 'Хийгдэж буй даалгавар алга', last: 'Сүүлд', by: 'илгээсэн', fail: 'Хадгалж чадсангүй', needNote: 'Гүйцэтгэл эсвэл тайлбар бичнэ үү', doneHint: 'Хадгалмагц захиралд шууд тайлагнагдана. Явц гарах бүрт дахин бичиж болно. Бүрэн дуусвал ☑ тэмдэглэнэ үү',
    k_start: 'Эхэлсэн', k_note: 'Явц', k_done: 'Дууссан', k_reopen: 'Дахин нээсэн', more: 'Дууссан {n}-г харах', rest: 'Үлдсэн {n}-г харах', boss: 'Захирал',
    all: 'Бүгд', graph: '📊 Графикаар харах', byPerson: 'Хүн тус бүр', avg: 'Хийгдэж буй дундаж гүйцэтгэл {n}%', cnt: '{n}', noneF: 'Ийм даалгавар алга', tapHint: '👆 Нэр дээр дарвал тэр хүний «Өнөөдөр», өнгөт зурвас дээр дарвал даалгаврын жагсаалт', goPerson: '{name} «Өнөөдөр» харах ›' },
};
function apgT(k, v) {
  let s = (APG_T[typeof LANG !== 'undefined' && LANG === 'mn' ? 'mn' : 'ko'] || APG_T.ko)[k] || k;
  if (v) for (const x in v) s = s.split('{' + x + '}').join(v[x]);
  return s;
}
function apgMD(iso) { if (!iso) return ''; const [, m, d] = String(iso).slice(0, 10).split('-').map(Number); return `${m}/${d}`; }
function apgToday() { return typeof kst === 'function' ? kst(0) : new Date().toISOString().slice(0, 10); }
function apgState(it) { return it.done ? 'done' : (it.prog_state === 'doing' ? 'doing' : 'todo'); }

// 상태 배지 + 마감
function apgBadge(it) {
  const s = apgState(it);
  const cls = s === 'done' ? 'ok' : s === 'doing' ? 'warn' : 'bad';
  const icon = s === 'done' ? '✅' : s === 'doing' ? '🔄' : '⬜';
  const pct = s === 'doing' && it.prog_pct != null ? ` ${it.prog_pct}%` : '';
  const over = !it.done && it.due_date && it.due_date < apgToday();
  const due = it.due_date ? ` <span class="st ${over ? 'bad' : ''}" style="${over ? '' : 'background:#1F1F1F;color:#A4AFC1'}">📅 ${over ? apgT('overdue') + ' ' : apgT('due') + ' '}${apgMD(it.due_date)}</span>` : '';
  return `<span class="st ${cls}">${icon} ${apgT(s)}${pct}</span>${due}`;
}
function apgBar(pct, s) {
  const p = s === 'done' ? 100 : (pct || 0);
  return `<div class="pbar ${s === 'done' ? '' : p < 50 ? 'low' : 'mid'}" style="margin-top:4px"><i style="width:${p}%"></i></div>`;
}

// 오늘 할 일 목록의 📌 지시 줄 밑 — 상태 + (받은 직원이면) 시작·진행 적기
function apgLine(it, past) {
  if (!it || !it.from_boss) return '';
  const canEdit = !past && !it.done && typeof state !== 'undefined' && !state.isBoss;
  const s = apgState(it);
  const pcts = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90].map(p => `<option value="${p}" ${Number(it.prog_pct) === p ? 'selected' : ''}>${p}%</option>`).join('');
  return `<div class="apg" data-apg="${it.id}" style="flex-basis:100%;margin-top:6px">` +
    `<div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">${apgBadge(it)}` +
    (canEdit && s === 'todo' ? `<button class="add" data-apgstart="1" style="width:auto;padding:4px 10px;margin:0">${apgT('start')}</button>` : '') +
    (canEdit ? `<button class="add" data-apgopen="1" style="width:auto;padding:4px 10px;margin:0">${apgT('upd')}</button>` : '') +
    `<button class="add" data-apglog="1" style="width:auto;padding:4px 10px;margin:0;background:#171717">🕘 ${apgT('log')}</button></div>` +
    (s === 'doing' ? apgBar(it.prog_pct, s) : '') +
    (canEdit ? `<div class="apgform" style="display:none;margin-top:6px"><label class="m">${apgT('pct')} <select data-apgpct="1">${pcts}</select></label>` +
      `<textarea data-apgnote="1" placeholder="${apgT('note')}" style="width:100%;min-height:60px;margin-top:4px;padding:8px;border:1px solid #2E2E2E;border-radius:8px;box-sizing:border-box;font-family:inherit"></textarea>` +
      `<div class="m">${apgT('doneHint')}</div><button class="add" data-apgsave="1" style="margin-top:4px">${apgT('save')}</button><div class="m" data-apgmsg="1"></div></div>` : '') +
    `<div class="apglog" style="display:none;margin-top:6px"></div></div>`;
}
function apgLogHtml(logs) {
  if (!logs || !logs.length) return `<div class="m">${apgT('logNone')}</div>`;
  return logs.map(l => `<div class="m" style="padding:3px 0;border-bottom:1px dashed #2E2E2E"><b>${apgMD(l.at)} ${escapeHtml(String(l.at).slice(11, 16))}</b> ` +
    `${apgT('k_' + l.kind)}${l.pct != null ? ' ' + l.pct + '%' : ''}${l.name ? ' · ' + escapeHtml(l.name) : ''}` +
    `${l.note ? `<div style="white-space:pre-wrap;color:#F0CD75">${escapeHtml(l.note)}</div>` : ''}</div>`).join('');
}
async function apgPost(id, body) {
  const r = await api(`/items/${id}/progress`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return r.ok;
}
function apgBind(root) {
  apgBindFilter(root);
  root.querySelectorAll('[data-apg]').forEach(box => {
    if (box.dataset.apgBound) return; box.dataset.apgBound = '1';
    const id = box.dataset.apg;
    const st = box.querySelector('[data-apgstart]');
    if (st) st.onclick = async () => { st.disabled = true; if (await apgPost(id, {})) render(); else st.disabled = false; };
    const op = box.querySelector('[data-apgopen]');
    const form = box.querySelector('.apgform');
    if (op && form) op.onclick = () => { form.style.display = form.style.display === 'none' ? '' : 'none'; if (form.style.display === '') form.querySelector('textarea').focus(); };
    const sv = box.querySelector('[data-apgsave]');
    if (sv) sv.onclick = async () => {
      const note = form.querySelector('[data-apgnote]').value.trim();
      const pct = form.querySelector('[data-apgpct]').value;
      const msg = form.querySelector('[data-apgmsg]');
      sv.disabled = true;
      if (await apgPost(id, { pct, note })) render();
      else { sv.disabled = false; msg.style.color = '#dc2626'; msg.textContent = apgT('fail'); }
    };
    const lg = box.querySelector('[data-apglog]');
    const lbox = box.querySelector('.apglog');
    if (lg && lbox) lg.onclick = async () => {
      if (lbox.style.display !== 'none') { lbox.style.display = 'none'; return; }
      lbox.style.display = ''; lbox.innerHTML = '…';
      const r = await api(`/items/${id}/progress`).catch(() => null);
      const d = r && r.ok ? await r.json() : null;
      lbox.innerHTML = apgLogHtml(d && d.logs);
    };
  });
}

// 지시 보낼 때 마감일 칸
function apgDueInput() {
  return `<label class="m" style="flex-basis:100%;margin-top:6px">📅 ${apgT('dueOpt')} <input type="date" class="apgdue" style="padding:4px;border:1px solid #2E2E2E;border-radius:6px"></label>`;
}
function apgDueOf(root) { const el = root && root.querySelector('.apgdue'); return el && el.value ? el.value : ''; }

// 한눈에 / 내 업무 — 📌 지시 진행 상황 (처음 APG_SHOW건만 펼치고 나머지는 접는다)
const APG_SHOW = 8;
async function apgHomeHtml() {
  const r = await api('/asg-progress').catch(() => null);
  const d = r && r.ok ? await r.json() : null;
  if (!d) return '';
  const rank = i => (i.overdue ? 0 : i.state === 'todo' ? 1 : i.state === 'doing' ? 2 : 3);
  const items = d.items.slice().sort((a, b) => rank(a) - rank(b) || (a.due_date || '9999').localeCompare(b.due_date || '9999') || a.item_date.localeCompare(b.item_date));
  const open = items.filter(i => i.state !== 'done'), done = items.filter(i => i.state === 'done');
  const s = d.summary;
  const row = i => {
    const ln = i.last_note;
    return `<div class="ma ${i.state === 'done' ? 'done' : ''}" style="display:block;padding:8px 0;border-bottom:1px solid #2E2E2E">` +
      `<div class="mahead"><b>${escapeHtml(i.name)}</b> <span class="m">${apgMD(i.item_date)} · ${apgT('dayN', { n: i.days })}${i.by_name ? ' · ' + escapeHtml(i.by_name) + ' ' + apgT('by') : ''}</span></div>` +
      `<div class="matitle">${escapeHtml(i.title || '')}</div>` +
      `<div style="margin-top:4px">${apgBadge(i)}</div>` +
      (i.state === 'doing' ? apgBar(i.prog_pct, i.state) : '') +
      (ln ? `<div class="hm-txt" style="margin-top:4px"><span class="m">${apgT('last')} ${apgMD(ln.at)} ${escapeHtml(String(ln.at).slice(11, 16))}</span> ${escapeHtml(ln.note.length > 300 ? ln.note.slice(0, 300) + '…' : ln.note)}</div>` : '') +
      `<div data-apg="${i.id}"><button class="add" data-apglog="1" style="width:auto;padding:3px 10px;margin:4px 0 0;background:#171717">🕘 ${apgT('log')}</button><div class="apglog" style="display:none;margin-top:4px"></div></div>` +
      `</div>`;
  };
  // 상태 버튼(전체·안 시작·진행중·마무리) — 누르면 그 상태 지시만 전부 보인다 (2026-12-15)
  const tab = (f, label, n, cls) => `<button type="button" class="st ${cls}" data-apgf="${f}" style="border:2px solid ${f === 'all' ? '#374151' : 'transparent'};cursor:pointer;font-family:inherit${f === 'all' ? ';background:#1F1F1F;color:#A4AFC1' : ''}">${label} ${n}</button>`;
  const view = (f, list) => `<div data-apgv="${f}" style="display:none">${list.length ? list.map(row).join('') : `<div class="empty">${apgT('noneF')}</div>`}</div>`;
  return `<div class="card" id="apgCard" style="border:2px solid #fbbf24"><h3>📌 ${apgT('title')}</h3>` +
    `<div style="margin:4px 0;line-height:2.2;display:flex;flex-wrap:wrap;gap:4px">` +
    tab('all', '📋 ' + apgT('all'), items.length, 'apgall') +
    tab('todo', '⬜ ' + apgT('todo'), s.todo, 'bad') + tab('doing', '🔄 ' + apgT('doing'), s.doing, 'warn') + tab('done', '✅ ' + apgT('done'), s.done, 'ok') +
    (s.overdue ? `<span class="st bad">📅 ${apgT('overdue')} ${s.overdue}</span>` : '') + `</div>` +
    apgGraphHtml(items) +
    `<div class="m">${apgT('hint')}</div>` +
    `<div data-apgv="all">` +
    (open.length ? open.slice(0, APG_SHOW).map(row).join('') : `<div class="empty">${apgT('none')}</div>`) +
    (open.length > APG_SHOW ? `<details style="margin-top:6px"><summary class="m" style="cursor:pointer">${apgT('rest', { n: open.length - APG_SHOW })}</summary>${open.slice(APG_SHOW).map(row).join('')}</details>` : '') +
    (done.length ? `<details style="margin-top:6px"><summary class="m" style="cursor:pointer">${apgT('more', { n: done.length })}</summary>${done.map(row).join('')}</details>` : '') +
    `</div>` +
    view('todo', items.filter(i => i.state === 'todo')) + view('doing', items.filter(i => i.state === 'doing')) + view('done', done) +
    `</div>`;
}

// 📊 그래프 — 전체 비율 막대 + 사람별 막대 (상태색: 안 시작 빨강 · 진행중 노랑 · 마무리 초록, 글자·아이콘 같이)
const APG_COL = { todo: '#ef4444', doing: '#f59e0b', done: '#16a34a' };
const APG_ICON = { todo: '⬜', doing: '🔄', done: '✅' };
// 2026-12-18 대표: "그래프 누르면 그 사람이 뭐 하고 있는지 들어가서 볼 수 있게, 안 한 것 누르면 뭘 안 했는지"
//   이름 → 그 사람 「오늘」 화면 (data-hmp, home.js 가 연결) · 색깔 막대 → 그 상태 지시 목록이 막대 밑에 펼쳐짐
//   맨 위 전체 막대 → 위 상태 버튼(안 시작·진행중·마무리)을 누른 것과 같이 그 목록으로
function apgGraphHtml(items) {
  if (!items.length) return '';
  const ks = ['todo', 'doing', 'done'];
  const cnt = { todo: 0, doing: 0, done: 0 };
  items.forEach(i => cnt[i.state]++);
  const tot = items.length;
  const seg = (k, n, tip, who) => n ? `<i title="${escapeHtml(tip)}" data-apgseg="${k}" data-apgwho="${who}" style="flex:${n} 1 0;background:${APG_COL[k]};border-radius:4px;min-width:14px;cursor:pointer;display:flex;align-items:center;justify-content:center;color:#fff;font-style:normal;font-size:11px;font-weight:700">${n}</i>` : '';
  const bar = (c, h, tipPre, who) => `<div style="display:flex;gap:2px;height:${h}px">${ks.map(k => seg(k, c[k], `${tipPre}${apgT(k)} ${apgT('cnt', { n: c[k] })}`, who)).join('')}</div>`;
  // 사람별 — 안 끝난 것 많은 사람이 위
  const by = {};
  items.forEach(i => { const key = i.staff_id || i.name; const p = by[key] || (by[key] = { id: i.staff_id, name: i.name, todo: 0, doing: 0, done: 0, list: [] }); p[i.state]++; p.list.push(i); });
  const ppl = Object.values(by).sort((a, b) => (b.todo + b.doing) - (a.todo + a.doing) || (b.todo + b.doing + b.done) - (a.todo + a.doing + a.done));
  const max = Math.max(...ppl.map(p => p.todo + p.doing + p.done));
  const doing = items.filter(i => i.state === 'doing');
  const avg = doing.length ? Math.round(doing.reduce((a, i) => a + (Number(i.prog_pct) || 0), 0) / doing.length) : null;
  const legend = ks.map(k => `<span data-apgseg="${k}" data-apgwho="all" style="white-space:nowrap;cursor:pointer"><i style="display:inline-block;width:10px;height:10px;border-radius:3px;background:${APG_COL[k]};vertical-align:middle"></i> ${APG_ICON[k]} ${apgT(k)} <b>${cnt[k]}</b> <span class="m">(${Math.round(cnt[k] * 100 / tot)}%)</span></span>`).join(' ');
  // 한 사람·한 상태의 지시 목록 (처음엔 숨김)
  const listHtml = (p, k) => {
    const l = p.list.filter(i => i.state === k);
    if (!l.length) return '';
    return `<div class="apgpl" data-apgpl="${p.id || p.name}:${k}" style="display:none;grid-column:1/-1;margin:4px 0 6px;padding:6px 8px;border-left:4px solid ${APG_COL[k]};background:#171717;border-radius:6px">` +
      `<div style="font-weight:600;margin-bottom:2px">${APG_ICON[k]} ${escapeHtml(p.name)} · ${apgT(k)} ${apgT('cnt', { n: l.length })}</div>` +
      l.map(i => `<div style="padding:4px 0;border-bottom:1px solid #2E2E2E">` +
        `<div>${escapeHtml(String(i.title || '').split('\n')[0].slice(0, 120))}</div>` +
        `<div class="m">${apgMD(i.item_date)} · ${apgT('dayN', { n: i.days })}${i.due_date ? ` · ${apgT('due')} ${apgMD(i.due_date)}${i.overdue ? ' ⚠' : ''}` : ''}${i.state === 'doing' && i.prog_pct != null ? ` · ${i.prog_pct}%` : ''}</div>` +
        (i.last_note ? `<div class="m" style="color:#A4AFC1">📝 ${escapeHtml(String(i.last_note.note).slice(0, 140))}</div>` : '') +
        `</div>`).join('') +
      (p.id ? `<a data-hmp="${p.id}" style="display:inline-block;margin-top:4px;color:#F0CD75;cursor:pointer;text-decoration:underline">${apgT('goPerson', { name: escapeHtml(p.name) })}</a>` : '') +
      `</div>`;
  };
  return `<details class="apggraph" open style="margin:6px 0;padding:8px;background:#181F25;border-radius:8px"><summary style="cursor:pointer;font-weight:600">${apgT('graph')}</summary>` +
    `<div class="m" style="margin-top:4px">${apgT('tapHint')}</div>` +
    `<div style="margin-top:8px">${bar(cnt, 22, '', 'all')}</div>` +
    `<div style="margin-top:6px;display:flex;flex-wrap:wrap;gap:4px 12px;font-size:13px">${legend}</div>` +
    (avg != null ? `<div class="m" style="margin-top:4px">${apgT('avg', { n: avg })}</div>` : '') +
    `<div style="margin-top:10px;font-weight:600;font-size:13px">${apgT('byPerson')}</div>` +
    ppl.map(p => {
      const t = p.todo + p.doing + p.done;
      return `<div style="display:grid;grid-template-columns:72px 1fr 34px;gap:6px;align-items:center;margin-top:5px;font-size:13px">` +
        (p.id ? `<a data-hmp="${p.id}" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#F0CD75;text-decoration:underline;cursor:pointer">${escapeHtml(p.name)}</a>`
          : `<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(p.name)}</span>`) +
        `<div><div style="width:${Math.max(12, Math.round(t * 100 / max))}%">${bar(p, 20, p.name + ' · ', p.id || p.name)}</div></div>` +
        `<span class="m" style="text-align:right">${t}</span>` +
        ks.map(k => listHtml(p, k)).join('') + `</div>`;
    }).join('') +
    `</details>`;
}
// 색깔 막대 누르기 — 사람 막대: 그 목록 펼치기/접기, 전체 막대·범례: 위 상태 버튼과 같게
if (typeof document !== 'undefined') document.addEventListener('click', (e) => {
  const sg = e.target.closest && e.target.closest('[data-apgseg]');
  if (!sg) return;
  e.preventDefault(); e.stopPropagation();
  const k = sg.dataset.apgseg, who = sg.dataset.apgwho;
  const card = sg.closest('#apgCard') || document;
  if (who === 'all') {
    const b = card.querySelector(`[data-apgf="${k}"]`);
    if (b) { b.click(); const v = card.querySelector(`[data-apgv="${k}"]`); if (v) v.scrollIntoView({ block: 'start', behavior: 'smooth' }); }
    return;
  }
  const box = card.querySelector(`[data-apgpl="${CSS.escape(who + ':' + k)}"]`);
  if (!box) return;
  const show = box.style.display === 'none';
  box.parentElement.querySelectorAll('.apgpl').forEach(x => { x.style.display = 'none'; });
  if (show) box.style.display = '';
}, true);
function apgBindFilter(root) {
  const card = root.querySelector('#apgCard');
  if (!card || card.dataset.apgfBound) return; card.dataset.apgfBound = '1';
  card.querySelectorAll('[data-apgf]').forEach(b => b.onclick = () => {
    const f = b.dataset.apgf;
    card.querySelectorAll('[data-apgf]').forEach(x => x.style.borderColor = x === b ? '#374151' : 'transparent');
    card.querySelectorAll('[data-apgv]').forEach(v => v.style.display = v.dataset.apgv === f ? '' : 'none');
  });
}

if (typeof module !== 'undefined') module.exports = { APG_T, apgBadge, apgLine, apgHomeHtml, apgLogHtml, apgGraphHtml };
