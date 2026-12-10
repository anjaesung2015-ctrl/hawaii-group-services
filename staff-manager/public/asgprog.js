// 지시 진행 상황 (2026-12-10) — 서버 asgprog.js
//   직원: 받은 📌 지시에 ▶ 시작 / 📝 진행 상황(%·메모) / 완료 체크
//   대표·매니저: 한눈에 「📌 지시 진행 상황」 카드, 지시할 때 마감일
const APG_T = {
  ko: { todo: '안 시작', doing: '진행중', done: '완료', start: '▶ 시작', upd: '📝 진행 상황 적기', save: '저장', pct: '진행률', note: '오늘 한 것·막힌 것·다음 할 것',
    due: '마감', overdue: '마감 지남', dueOpt: '마감일 (선택)', log: '진행 기록', logNone: '기록 없음', title: '지시 진행 상황', hint: '안 끝난 지시 + 최근 7일 완료. 마감 지난 것·안 시작한 것이 위에.',
    dayN: '{n}일째', none: '진행 중인 지시가 없습니다', last: '마지막', by: '보냄', fail: '저장 실패', needNote: '진행률이나 내용을 적어 주세요', doneHint: '다 끝나면 ☑ 체크하세요',
    k_start: '시작', k_note: '진행', k_done: '완료', k_reopen: '다시 열림', more: '완료 {n}건 보기', rest: '나머지 {n}건 보기', boss: '대표' },
  mn: { todo: 'Эхлээгүй', doing: 'Хийгдэж байна', done: 'Дууссан', start: '▶ Эхлэх', upd: '📝 Явцаа бичих', save: 'Хадгалах', pct: 'Гүйцэтгэл', note: 'Өнөөдөр юу хийсэн, юу саад болсон, дараа юу хийх',
    due: 'Хугацаа', overdue: 'Хугацаа хэтэрсэн', dueOpt: 'Дуусах хугацаа (заавал биш)', log: 'Явцын түүх', logNone: 'Түүх алга', title: 'Даалгаврын явц', hint: 'Дуусаагүй даалгавар + сүүлийн 7 хоногт дууссан. Хугацаа хэтэрсэн, эхлээгүй нь дээр.',
    dayN: '{n} дэх өдөр', none: 'Хийгдэж буй даалгавар алга', last: 'Сүүлд', by: 'илгээсэн', fail: 'Хадгалж чадсангүй', needNote: 'Гүйцэтгэл эсвэл тайлбар бичнэ үү', doneHint: 'Бүрэн дуусвал ☑ тэмдэглэнэ үү',
    k_start: 'Эхэлсэн', k_note: 'Явц', k_done: 'Дууссан', k_reopen: 'Дахин нээсэн', more: 'Дууссан {n}-г харах', rest: 'Үлдсэн {n}-г харах', boss: 'Захирал' },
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
  const due = it.due_date ? ` <span class="st ${over ? 'bad' : ''}" style="${over ? '' : 'background:#f3f4f6;color:#374151'}">📅 ${over ? apgT('overdue') + ' ' : apgT('due') + ' '}${apgMD(it.due_date)}</span>` : '';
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
    `<button class="add" data-apglog="1" style="width:auto;padding:4px 10px;margin:0;background:#fff">🕘 ${apgT('log')}</button></div>` +
    (s === 'doing' ? apgBar(it.prog_pct, s) : '') +
    (canEdit ? `<div class="apgform" style="display:none;margin-top:6px"><label class="m">${apgT('pct')} <select data-apgpct="1">${pcts}</select></label>` +
      `<textarea data-apgnote="1" placeholder="${apgT('note')}" style="width:100%;min-height:60px;margin-top:4px;padding:8px;border:1px solid #d1d5db;border-radius:8px;box-sizing:border-box;font-family:inherit"></textarea>` +
      `<div class="m">${apgT('doneHint')}</div><button class="add" data-apgsave="1" style="margin-top:4px">${apgT('save')}</button><div class="m" data-apgmsg="1"></div></div>` : '') +
    `<div class="apglog" style="display:none;margin-top:6px"></div></div>`;
}
function apgLogHtml(logs) {
  if (!logs || !logs.length) return `<div class="m">${apgT('logNone')}</div>`;
  return logs.map(l => `<div class="m" style="padding:3px 0;border-bottom:1px dashed #e5e7eb"><b>${apgMD(l.at)} ${escapeHtml(String(l.at).slice(11, 16))}</b> ` +
    `${apgT('k_' + l.kind)}${l.pct != null ? ' ' + l.pct + '%' : ''}${l.name ? ' · ' + escapeHtml(l.name) : ''}` +
    `${l.note ? `<div style="white-space:pre-wrap;color:#111827">${escapeHtml(l.note)}</div>` : ''}</div>`).join('');
}
async function apgPost(id, body) {
  const r = await api(`/items/${id}/progress`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return r.ok;
}
function apgBind(root) {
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
  return `<label class="m" style="flex-basis:100%;margin-top:6px">📅 ${apgT('dueOpt')} <input type="date" class="apgdue" style="padding:4px;border:1px solid #d1d5db;border-radius:6px"></label>`;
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
    return `<div class="ma ${i.state === 'done' ? 'done' : ''}" style="display:block;padding:8px 0;border-bottom:1px solid #f3f4f6">` +
      `<div class="mahead"><b>${escapeHtml(i.name)}</b> <span class="m">${apgMD(i.item_date)} · ${apgT('dayN', { n: i.days })}${i.by_name ? ' · ' + escapeHtml(i.by_name) + ' ' + apgT('by') : ''}</span></div>` +
      `<div class="matitle">${escapeHtml(i.title || '')}</div>` +
      `<div style="margin-top:4px">${apgBadge(i)}</div>` +
      (i.state === 'doing' ? apgBar(i.prog_pct, i.state) : '') +
      (ln ? `<div class="hm-txt" style="margin-top:4px"><span class="m">${apgT('last')} ${apgMD(ln.at)} ${escapeHtml(String(ln.at).slice(11, 16))}</span> ${escapeHtml(ln.note.length > 300 ? ln.note.slice(0, 300) + '…' : ln.note)}</div>` : '') +
      `<div data-apg="${i.id}"><button class="add" data-apglog="1" style="width:auto;padding:3px 10px;margin:4px 0 0;background:#fff">🕘 ${apgT('log')}</button><div class="apglog" style="display:none;margin-top:4px"></div></div>` +
      `</div>`;
  };
  return `<div class="card" id="apgCard" style="border:2px solid #fbbf24"><h3>📌 ${apgT('title')}</h3>` +
    `<div style="margin:4px 0;line-height:2"><span class="st bad">⬜ ${apgT('todo')} ${s.todo}</span> <span class="st warn">🔄 ${apgT('doing')} ${s.doing}</span> ` +
    `<span class="st ok">✅ ${apgT('done')} ${s.done}</span>${s.overdue ? ` <span class="st bad">📅 ${apgT('overdue')} ${s.overdue}</span>` : ''}</div>` +
    `<div class="m">${apgT('hint')}</div>` +
    (open.length ? open.slice(0, APG_SHOW).map(row).join('') : `<div class="empty">${apgT('none')}</div>`) +
    (open.length > APG_SHOW ? `<details style="margin-top:6px"><summary class="m" style="cursor:pointer">${apgT('rest', { n: open.length - APG_SHOW })}</summary>${open.slice(APG_SHOW).map(row).join('')}</details>` : '') +
    (done.length ? `<details style="margin-top:6px"><summary class="m" style="cursor:pointer">${apgT('more', { n: done.length })}</summary>${done.map(row).join('')}</details>` : '') +
    `</div>`;
}

if (typeof module !== 'undefined') module.exports = { APG_T, apgBadge, apgLine, apgHomeHtml, apgLogHtml };
