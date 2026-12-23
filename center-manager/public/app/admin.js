'use strict';
const dlg = $('#dlg');
let joining = location.hash === '#join', joined = false;   // 선생님 가입 주소: …/center/#join
let me = null, state = null, showHidden = false, query = '', redraw = null;
const base = location.pathname.startsWith('/center') ? '/center/' : '/';
const call = (p, m, b) => api(base + 'api/' + p, m, b);
const linkOf = (s) => location.origin + base + 'l/' + s.token;
// 초대 문구는 받는 사람이 읽을 수 있게 한국어·몽골어를 같이 보낸다
const inviteText = (s) => `[Hawaii] ${s.name}님, 레슨 출석 링크예요. 레슨 오는 날 눌러 주세요.\n${s.name}, энэ бол таны хичээлийн ирцийн холбоос. Хичээлдээ ирсэн өдрөө дараарай.\n${linkOf(s)}`;
async function invite(s) {
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    try { await navigator.share({ text: inviteText(s) }); return; }
    catch (e) { if (e.name === 'AbortError') return; }   // 공유 창을 그냥 닫음
  }
  await copy(inviteText(s), 'invite_copied');
}
function inviteList() {
  const l = state.students.filter((s) => !s.hidden);
  open(`<div class="row"><h3 class="grow">${t('invite')}</h3><button id="x">${t('close')}</button></div>
    <p>${t(l.length ? 'invite_who' : 'invite_none')}</p>
    ${l.map((s) => `<div class="att"><b>${esc(s.name)}</b><button class="gold" data-inv="${s.id}">${t('invite')}</button></div>`).join('')}
    <button id="add" style="width:100%;margin-top:14px">${t('add')}</button>`, inviteList);
  $('#x').onclick = () => dlg.close();
  $('#add').onclick = addForm;
  dlg.querySelectorAll('[data-inv]').forEach((b) => { b.onclick = () => invite(l.find((s) => s.id === Number(b.dataset.inv))); });
}
const cls = (s) => (s.blocked ? 'end' : s.low ? 'warn' : '');
function status(s) {
  const x = s.term, a = [];
  if (x.paid) a.push(t('paid'));
  if (s.today_done) a.push(`<span class="g">✓ ${t('today_list')}</span>`);
  if (s.hidden) a.push(t('hidden'));
  return a.join(' · ');
}
const leftText = (s) => (s.kind === 'elite'
  ? (s.waiting ? t('not_yet') : s.blocked ? t('period_end') : t('days_left', { n: s.term.days_left }))
  : (s.term.left === 0 ? t('zero') : t('left_n', { n: s.term.left })));
const termLine = (x) => (x.kind === 'elite' ? `${x.start_date} ~ ${x.end_date} · ${t('att_n', { n: x.done })}` : `${x.done}/${x.total} · ${t('start')} ${x.start_date}`);
const person = (s, tch) => `<button type="button" class="person ${cls(s)}" data-id="${s.id}">
  <span class="left ${s.blocked ? 'r' : s.low ? 'a' : ''}">${leftText(s)}</span><b>${esc(s.name)}</b>
  <small>${tch === true && canPick() ? esc(s.teacher || t('by_admin')) + ' · ' : ''}${s.kind === 'elite' ? `<b class="tag">${t('elite')}</b> ` : ''}${termLine(s.term)}<br>${status(s)}</small>${s.note ? `<small class="note">📝 ${esc(s.note)}</small>` : ''}</button>`;

// 담당 선생님 고르기: 대표·매니저만. 선생님은 늘 본인 밑으로 등록된다
const canPick = () => state.teachers.length > 0 || me.boss;
const teacherField = (now) => (canPick() ? `<label><span>${t('teacher')}</span><select name="teacher" required>${now === undefined ? `<option value="">${t('teacher_pick')}</option>` : ''}${[{ id: null, name: t('by_admin') }, ...state.teachers].map((c) => `<option value="${c.id ?? 'boss'}" ${now !== undefined && c.id === now ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>` : '');
function drawList() {
  const k = query.trim().toLowerCase();
  const l = state.students.filter((s) => !!s.hidden === showHidden && (!k || s.name.toLowerCase().includes(k) || s.phone.toLowerCase().includes(k)));
  const kinds = (l2, tag) => [['lesson', 'students'], ['elite', 'elite']].map(([k2, title]) => {
    const g = l2.filter((s) => s.kind === k2);
    return tag === 'h3' && !g.length ? '' : `<${tag}>${t(title)} (${g.length})</${tag}>${g.map(person).join('') || `<p class="dim">${t('none')}</p>`}`;
  }).join('');
  if (!canPick()) { $('#list').innerHTML = kinds(l, 'h2'); return; }
  // 대표·매니저: 선생님 이름 밑으로 나눠서. 찾는 중에는 결과가 있는 선생님만
  $('#list').innerHTML = [{ id: null, name: t('by_admin') }, ...state.teachers].map((c) => {
    const g = l.filter((s) => s.owner_id === c.id);
    return k && !g.length ? '' : `<section class="teacher"><h2>${esc(c.name)} (${g.length})</h2>${kinds(g, 'h3') || `<p class="dim">${t('none')}</p>`}</section>`;
  }).join('') || `<p class="dim">${t('none')}</p>`;
}
// 미수금: 아직 입금 표시가 없는 등록과 합계
const oweWhat = (o) => (o.end_date ? `${o.start_date} ~ ${o.end_date}` : `${o.start_date} · ${t('n_times', { n: o.total })}`);
const oweAmt = (o) => (o.fee ? money(o.owed) : t('no_fee'));
// 입금된 금액: 대표·매니저는 전체와 선생님별, 선생님은 본인 것만 (서버가 나눠서 보낸다)
const incomeCard = () => (state.income ? `<h2>${t('income')}</h2><div class="card"><div style="font-size:24px;font-weight:800">${t('income_all')} <span class="g">${money(state.income.reduce((a, o) => a + o.sum, 0))}</span></div>
    ${(me.boss ? state.income : []).map((o) => `<div class="att"><b>${o.owner_id ? esc(o.name) : t('by_admin')}</b><span>${money(o.sum)}</span></div>`).join('')}<div class="dim" style="font-size:16px">${t(me.boss ? 'income_only' : 'income_mine')}</div></div>` : '');
const oweCard = () => `<h2>${t('owe')} (${state.unpaid.length})</h2><div class="card">${state.unpaid.length ? `<div style="font-size:24px;font-weight:800">${t('owe_sum')} <span class="r">${money(state.unpaid.reduce((a, o) => a + o.owed, 0))}</span></div>` : `<span class="dim">${t('owe_none')}</span>`}
    ${state.unpaid.map((o) => `<div class="att"><button type="button" class="plain" data-id="${o.student_id}"><b>${esc(o.name)}</b>${o.hidden ? ` <span class="dim">(${t('hidden')})</span>` : ''}<br><span class="r">${oweAmt(o)}</span><br><small class="dim">${oweWhat(o)}${o.owed < o.fee ? `<br>${t('part', { a: money(o.fee), b: money(o.fee - o.owed) })}` : ''}</small></button>
      <button class="gold" data-paid="${o.id}">${t('got_paid')}</button></div>`).join('')}</div>`;
function render() {
  if (!me) return renderLogin();
  if (me.must_change) return renderFirstPw();
  const rank = (s) => (s.blocked ? 0 : 1);
  const warn = state.students.filter((s) => !s.hidden && cls(s)).sort((a, b) => rank(a) - rank(b) || (a.term.left ?? a.term.days_left) - (b.term.left ?? b.term.days_left));
  $('#main').innerHTML = `
    ${state.signups.length ? `<h2>${t('signups')} (${state.signups.length})</h2><div class="card">${state.signups.map((u) => `<div class="att"><span><b>${esc(u.name)}</b><br><a href="tel:${esc(u.phone)}" style="color:var(--gold2)">${esc(u.phone)}</a><br><span class="dim">${t('id')}: ${esc(u.username)}</span></span>
      <span class="row"><button class="gold" data-ok="${u.id}">${t('approve')}</button><button class="danger" data-no="${u.id}">${t('reject')}</button></span></div>`).join('')}</div>` : ''}
    <h2>${t('attention')} (${warn.length})</h2>${warn.map((s) => person(s, true)).join('') || `<p class="dim">${t('attention_none')}</p>`}
    <h2>${t('today_list')} (${state.today_list.length}) · ${md(state.today)}</h2>
    <div class="card">${state.today_list.map((a) => `<div class="att"><span><b>${esc(a.name)}</b> <span class="dim">${a.created_at.slice(11, 16)} · ${who(a.created_by)}</span></span>
      <button class="danger" data-cancel="${a.id}" data-d="${state.today}">${t('cancel_att')}</button></div>`).join('') || `<span class="dim">${t('none')}</span>`}</div>
    ${oweCard()}
    ${incomeCard()}
    <h2>${t('all_list')}</h2>
    <button class="gold" data-a="add" style="width:100%;margin-bottom:10px">${t('add')}</button>
    ${me.member_links ? `<button data-a="invite" style="width:100%;margin-bottom:10px;border-color:var(--gold);color:var(--gold2)">${t('invite')}</button>` : ''}
    <input id="q" type="search" placeholder="${t('search')}" aria-label="${t('search')}" value="${esc(query)}" style="margin-bottom:10px"><div id="list"></div>
    <button data-a="hidden">${t(showHidden ? 'hide_hidden' : 'show_hidden')}</button>
    <h2>${t('bank_edit')}</h2>
    <div class="card bank">${state.bank.bank_account ? `${esc(state.bank.bank_name)}<b>${esc(state.bank.bank_account)}</b>${esc(state.bank.bank_holder)}` : `<span class="dim">${t('none')}</span>`}
      ${me.can_bank ? `<div style="margin-top:10px"><button data-a="bank">${t('edit')}</button></div>` : ''}</div>
    <div class="row"><button data-a="pw">${t('change_pw')}</button><button data-a="logout">${t('logout')}</button></div>`;
  $('#q').oninput = (e) => { query = e.target.value; drawList(); };
  drawList();
}
const who = (a) => (a === 'student' ? t('by_student') : a === 'admin' ? t('by_admin') : a.startsWith('coach:') ? esc(a.slice(6)) : t('by_manager'));
function renderJoin() {
  $('#main').innerHTML = joined ? `<div class="card"><h2 style="margin-top:0">${t('join')}</h2><p>${t('join_ok')}</p><button id="tologin" style="width:100%">${t('to_login')}</button></div>`
    : `<form class="card" id="join"><h2 style="margin-top:0">${t('join')}</h2><p>${t('join_help')}</p>
    ${field('name', t('name'), '', 'maxlength="40" autocomplete="name" required')}${field('phone', t('phone'), '', 'type="tel" maxlength="20" autocomplete="tel" required')}
    ${field('username', t('join_id'), '', 'autocomplete="username" autocapitalize="none" spellcheck="false" minlength="4" maxlength="20" required')}
    <label><span>${t('join_pw')}</span><input name="next" type="password" autocomplete="new-password" minlength="8" required></label>
    <label><span>${t('join_pw2')}</span><input name="again" type="password" autocomplete="new-password" minlength="8" required></label>
    <p class="err" role="alert"></p><button class="gold" style="width:100%">${t('join_send')}</button><button type="button" id="tologin" style="width:100%;margin-top:10px">${t('to_login')}</button></form>`;
  $('#tologin').onclick = () => { joining = joined = false; history.replaceState(null, '', location.pathname); render(); };
  if (!joined) $('#join').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target.elements, err = $('.err', e.target), btn = $('button.gold', e.target);
    err.textContent = '';
    if (f.next.value !== f.again.value) { err.textContent = t('join_mismatch'); return; }
    btn.disabled = true;
    try { await call('signup', 'POST', { name: f.name.value, phone: f.phone.value, username: f.username.value, password: f.next.value }); joined = true; render(); }
    catch (x) { err.textContent = errText(x); btn.disabled = false; }
  };
}
function renderLogin() {
  if (joining) return renderJoin();
  $('#main').innerHTML = `<form class="card" id="login"><h2 style="margin-top:0">${t('login')}</h2>
    <label><span>${t('id')}</span><input name="username" autocomplete="username" autocapitalize="none" required></label>
    <label><span>${t('pw')}</span><input name="password" type="password" autocomplete="current-password" required></label>
    <p class="err" role="alert"></p><button class="gold" style="width:100%">${t('enter')}</button><button type="button" id="tojoin" style="width:100%;margin-top:10px">${t('join')}</button></form>`;
  $('#tojoin').onclick = () => { joining = true; render(); };
  $('#login').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    try { me = await call('login', 'POST', { username: f.username.value, password: f.password.value }); await enter(); }
    catch (x) { $('.err', f).textContent = errText(x); }
  };
}
const enter = () => (me.must_change ? render() : refresh());
// 기본·임시 비밀번호일 때는 새 비밀번호만 두 번 묻는다
const pwFields = () => `${me.must_change || me.weak_password ? '' : `<label><span>${t('cur_pw')}</span><input name="current" type="password" autocomplete="current-password" required></label>`}
    <label><span>${t('new_pw')}</span><input name="next" type="password" autocomplete="new-password" minlength="8" required></label>
    <label><span>${t('again_pw')}</span><input name="again" type="password" autocomplete="new-password" minlength="8" required></label>`;
async function savePw(v) {
  if (v.next !== v.again) throw Object.assign(new Error('pw_mismatch'), { code: 'pw_mismatch' });
  me = await call('password', 'POST', { current: v.current, next: v.next });
}
function renderFirstPw() {
  $('#main').innerHTML = `<form class="card" id="first"><h2 style="margin-top:0">${t('change_pw')}</h2><p>${t('first_pw')}</p>
    ${pwFields()}
    <p class="err" role="alert"></p><button class="gold" style="width:100%">${t('save')}</button></form>`;
  $('#first').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    try { await savePw({ next: f.elements.next.value, again: f.elements.again.value }); toast(t('pw_ok')); await refresh(); }
    catch (x) { $('.err', f).textContent = errText(x); }
  };
}
async function refresh() { state = await call('lessons'); render(); }
function fail(e) {
  if (e.status === 401 && e.code === 'login') { me = null; if (dlg.open) dlg.close(); return render(); }
  const p = dlg.open && $('.err', dlg);
  if (p) p.textContent = errText(e); else toast(errText(e));
}
function open(html, again) { redraw = again || null; dlg.innerHTML = html; if (!dlg.open) dlg.showModal(); dlg.scrollTop = 0; }

// 입력 창 공용: 저장 중에는 버튼을 막아 두 번 눌러도 한 번만 저장
function form(title, inner, save, back, note = '') {
  open(`<form><h3>${title}</h3>${note}${inner}<p class="err" role="alert"></p>
    <div class="row"><button class="gold grow">${t('save')}</button><button type="button" id="back">${t('cancel_btn')}</button></div></form>`);
  $('#back').onclick = () => (back ? back() : dlg.close());
  wireTerm($('form', dlg));
  let saving = false;
  $('form', dlg).onsubmit = async (e) => {
    e.preventDefault();
    if (saving) return;
    saving = true;
    const btn = $('button.gold', dlg), f = e.target;
    btn.disabled = true; $('.err', dlg).textContent = '';
    const v = Object.fromEntries([...f.elements].filter((x) => x.name && !x.matches(':disabled')).map((x) => [x.name, x.type === 'checkbox' ? x.checked : x.value]));
    if ('fee' in v) v.fee = v.fee.replace(/[,\s₮]/g, '') || 0;
    if ('owed' in v) v.owed = v.owed.replace(/[,\s₮]/g, '');
    try { await save(v); } catch (x) { fail(x); btn.disabled = false; saving = false; }
  };
}
const field = (n, label, v, attr = '') => `<label><span>${label}</span><input name="${n}" value="${esc(v ?? '')}" ${attr}></label>`;
// 반 고르기: 레슨 = 횟수, 선수반 = 기간. choose=false면 지금 반 그대로
const kindPick = (kind, choose) => `<input type="hidden" name="kind" value="${kind}">${choose ? `<div class="seg" role="group">${[['lesson', 'by_count'], ['elite', 'by_period']].map(([k, d]) => `<button type="button" data-kind="${k}"><b>${t(k === 'elite' ? 'elite' : 'lesson')}</b><small>${t(d)}</small></button>`).join('')}</div>` : ''}`;
const plusMonths = (d, n) => {   // 1/23부터 1개월 = 2/22까지. 1/31처럼 그 날이 없는 달은 말일까지
  const [y, m, day] = d.split('-').map(Number), last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + n, day > last ? last : day - 1)).toISOString().slice(0, 10);
};
const nextDay = (d) => new Date(Date.parse(d) + 864e5).toISOString().slice(0, 10);
function wireTerm(f) {
  const k = f.elements.kind, st = f.elements.start_date, en = f.elements.end_date;
  if (!k) return;
  const show = () => {
    f.querySelectorAll('[data-for]').forEach((e) => { e.hidden = e.disabled = e.dataset.for !== k.value; });
    f.querySelectorAll('[data-kind]').forEach((b) => { const on = b.dataset.kind === k.value; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  };
  f.querySelectorAll('[data-kind]').forEach((b) => { b.onclick = () => { k.value = b.dataset.kind; show(); }; });
  let months = en.value ? 0 : 1;   // 종료일을 직접 고르면 시작일을 바꿔도 건드리지 않는다
  const fill = () => { if (months && st.value) en.value = plusMonths(st.value, months); };
  f.querySelectorAll('[data-mon]').forEach((b) => { b.onclick = () => { months = Number(b.dataset.mon); fill(); }; });
  st.addEventListener('change', fill); en.addEventListener('input', () => { months = 0; });
  // 미수금: 전부 받았으면 칸을 감추고, 아니면 레슨비와 같게 채운다. 직접 고치면 그 금액을 지킨다
  const fee = f.elements.fee, paid = f.elements.paid, owed = f.elements.owed, box = f.querySelector('[data-owed]');
  let own = owed.value !== '' && owed.value !== fee.value && !paid.checked;
  const sync = () => { box.hidden = box.disabled = paid.checked; if (!own) owed.value = fee.value; };
  fee.addEventListener('input', sync); owed.addEventListener('input', () => { own = owed.value !== ''; });
  paid.addEventListener('change', () => { own = false; sync(); });
  fill(); show(); sync();
}
const termFields = (x, prior, choose) => `${kindPick(x.kind || 'lesson', choose)}${field('start_date', t('start'), x.start_date, 'type="date" required')}
  <fieldset data-for="lesson" class="two">${field('total', t('total'), x.total, 'type="number" inputmode="numeric" min="1" required')}${prior ? field('prior_done', t('prior_done'), x.prior_done ?? 0, 'type="number" inputmode="numeric" min="0"') : ''}</fieldset>
  <fieldset data-for="elite">${field('end_date', t('end'), x.end_date, 'type="date" required')}<div class="row" style="margin:-4px 0 12px">${[1, 3, 6].map((n) => `<button type="button" data-mon="${n}">${t('n_months', { n })}</button>`).join('')}</div></fieldset>
  ${field('fee', t('fee') + ' (₮)', x.fee, 'inputmode="numeric"')}
  <label class="check"><input type="checkbox" name="paid" ${x.paid ? 'checked' : ''}><span>${t('paid_q')}</span></label>
  <fieldset data-owed>${field('owed', `${t('owe')} (₮) <small>${t('owed_help')}</small>`, x.owed, 'inputmode="numeric"')}</fieldset>`;
const noteField = (v) => `<label><span>${t('note')} <small>(${t('note_private')})</small></span><textarea name="note" rows="4" maxlength="1000">${esc(v || '')}</textarea></label>`;
const personFields = (s) => field('name', t('name'), s.name, 'maxlength="60" required') + field('phone', t('phone'), s.phone, 'type="tel" maxlength="30"');

function addForm() {
  form(t('add'), teacherField() + personFields({}) + termFields({ start_date: state.today }, true, true) + noteField(''), async (v) => {
    const s = await call('lessons', 'POST', v); toast(t('saved')); await refresh(); await detail(s.id);
  });
}
function bankForm() {
  const b = state.bank;
  form(t('bank_edit'), field('bank_name', t('bank_name'), b.bank_name) + field('bank_account', t('bank_account'), b.bank_account) + field('bank_holder', t('bank_holder'), b.bank_holder), async (v) => {
    await call('bank', 'PUT', v); dlg.close(); toast(t('saved')); await refresh();
  });
}
function pwForm() {
  form(t('change_pw'), pwFields(), async (v) => {
    await savePw(v); dlg.close(); toast(t('pw_ok')); render();
  });
}
function confirmBox(text, yes, back) {
  open(`<h3>${esc(text)}</h3><p class="err" role="alert"></p><div class="row"><button class="gold grow" id="yes">${t('yes')}</button><button id="back">${t('cancel_btn')}</button></div>`);
  $('#back').onclick = back;
  $('#yes').onclick = async (e) => { e.target.disabled = true; try { await yes(); } catch (x) { fail(x); e.target.disabled = false; } };
}
const FIELD = { name: 'name', phone: 'phone', start_date: 'start', end_date: 'end', total: 'total', prior_done: 'prior_done', fee: 'fee', paid: 'paid', teacher: 'teacher', owed: 'owe' };
const logText = (d) => esc(d).replace(/(^|, )(name|phone|start_date|end_date|total|prior_done|fee|paid|teacher|owed): /g, (_, a, k) => `${a}${t(FIELD[k])}: `);

// 온 날 체크 달력: 등록일부터 오늘까지 누를 수 있다
let cal = { id: 0, m: '' };
const WEEK = { ko: '일월화수목금토'.split(''), mn: ['Ня', 'Да', 'Мя', 'Лх', 'Пү', 'Ба', 'Бя'] };
const addMonth = (m, n) => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5) - 1 + n, 1)).toISOString().slice(0, 7);
function drawCal(s) {
  const x = s.term, last = state.today, el = s.kind === 'elite';
  const spans = el ? s.periods : [{ start: x.start_date, end: last }], first = spans.map((p) => p.start).sort()[0];
  const open = (k) => k <= last && spans.some((p) => p.start <= k && k <= p.end);
  const maxM = (last < first ? first : last).slice(0, 7), minM = first.slice(0, 7);
  if (cal.id !== s.id || cal.m < minM || cal.m > maxM) cal = { id: s.id, m: maxM };
  const [y, m] = cal.m.split('-').map(Number), on = new Map((el ? s.days : x.attended).map((a) => [a.date, a]));
  let cells = '<i></i>'.repeat(new Date(Date.UTC(y, m - 1, 1)).getUTCDay());
  for (let d = 1; d <= new Date(Date.UTC(y, m, 0)).getUTCDate(); d++) {
    const k = `${cal.m}-${String(d).padStart(2, '0')}`, hit = on.has(k);
    cells += `<button type="button" data-day="${k}" aria-label="${k}" aria-pressed="${hit}" class="${hit ? 'on' : ''} ${k === state.today ? 'today' : ''}" ${!hit && !open(k) ? 'disabled' : ''}>${d}</button>`;
  }
  const reg = x.created_at.slice(0, 10);
  $('#cal').innerHTML = `<div class="dim">${t('cal_help')}</div>${x.prior_done ? `<div class="a" style="font-size:16px;margin-top:6px">${t(first < reg ? 'cal_prior' : 'prior', { n: x.prior_done, d: md(reg) })}</div>` : ''}
    <div class="row" style="margin-top:10px"><button id="pm" aria-label="${t('prev_m')}" ${cal.m <= minM ? 'disabled' : ''}>‹</button><b class="grow" style="text-align:center">${y}.${m}</b><button id="nm" aria-label="${t('next_m')}" ${cal.m >= maxM ? 'disabled' : ''}>›</button></div>
    <div class="cal">${WEEK[lang].map((w) => `<span>${w}</span>`).join('')}${cells}</div>`;
  $('#pm').onclick = () => { cal.m = addMonth(cal.m, -1); drawCal(s); };
  $('#nm').onclick = () => { cal.m = addMonth(cal.m, 1); drawCal(s); };
  let busy = false;
  const stay = async (top) => { await detail(s.id); dlg.scrollTop = top; };
  $('#cal .cal').onclick = async (e) => {
    const k = e.target.dataset.day; if (!k || busy) return;
    const top = dlg.scrollTop;
    if (on.has(k)) return cancelAtt(on.get(k).id, k, () => stay(top).catch(fail));
    busy = true;
    try {
      const r = await call(`lessons/${s.id}/attend`, 'POST', { date: k });
      toast(t(r.already ? 'already' : r.from_prior ? 'filled' : 'attended')); await refresh(); await stay(top);
    } catch (err) { if (err.status === 401) fail(err); else toast(errText(err)); busy = false; }
  };
}

async function detail(id) {
  const s = await call('lessons/' + id), x = s.term;
  const act = async (p, body, msg) => { const r = await call(`lessons/${id}/${p}`, 'POST', body); toast(t(r.already ? 'already' : msg)); await refresh(); await detail(id); };
  const back = () => detail(id).catch(fail);
  const show = () => {
    open(`<div class="row"><h3 class="grow">${esc(s.name)}</h3><button id="x">${t('close')}</button></div>
      ${s.teacher ? `<div class="dim">${t('teacher')}: ${esc(s.teacher)}</div>` : ''}
      <p style="margin:4px 0">${s.phone ? `<a href="tel:${esc(s.phone)}" style="color:var(--gold2)">${esc(s.phone)}</a>` : ''}</p>
      ${s.kind === 'elite' ? `<div><b class="tag">${t('elite')}</b> ${t('period')} ${x.start_date} ~ ${x.end_date}</div><div>${status(s)}</div>
      <div><b>${leftText(s)} · ${t('att_n', { n: x.done })}</b></div><div class="bar"><i style="width:${Math.max(0, Math.min(100, (x.days - x.days_left) / x.days * 100))}%"></i></div>`
      : `<div>${t('start')} ${x.start_date}</div><div>${status(s)}</div>
      <div><b>${t('count', { t: x.total, d: x.done, l: x.left })}</b></div><div class="bar"><i style="width:${Math.min(100, x.done / x.total * 100)}%"></i></div>`}
      <p>${t('fee')} ${money(x.fee)}${x.paid ? ` · ${t('paid')}` : x.owed ? ` · ${t('owe')} <b class="r">${money(x.owed)}</b>` : ''}</p><p class="err" role="alert"></p>
      <div class="row">
        ${s.hidden ? '' : `${me.member_links ? `<button class="gold" id="inv" style="width:100%">${t('invite')}</button><button id="link">${t('link')}</button>` : ''}
        <button id="att" ${me.member_links ? '' : 'class="gold" style="width:100%"'} ${s.today_done || s.blocked || s.waiting ? 'disabled' : ''}>${t(s.today_done ? 'done_today' : 'attend')}</button>`}
        <button id="ren">${t('renew')}</button><button id="edit">${t('edit')}</button></div>
      <h2>${t('note')}</h2><div class="card"><div class="note">${s.note ? esc(s.note) : `<span class="dim">${t('none')}</span>`}</div>
        <button id="note" style="width:100%;margin-top:10px">${t(s.note ? 'note_edit' : 'note_add')}</button></div>
      <h2>${t('came')}</h2><div id="cal"></div>
      ${s.history.length ? `<h2>${t('old_terms')}</h2>` + s.history.map((h) => `<div class="log">${termLine(h)}<br><span class="dim">${h.attended.map((a) => md(a.date)).join(', ')}</span></div>`).join('') : ''}
      <h2>${t('logs')}</h2>${s.log.map((l) => `<div class="log"><b>${t('L_' + l.action)}</b> ${logText(l.detail)}<br><span class="dim">${l.at.slice(0, 16)} · ${who(l.actor)}</span></div>`).join('')}
      <div class="row" style="margin-top:20px">${s.hidden ? `<button id="unhide">${t('unhide')}</button>` : `${me.member_links ? `<button id="newlink">${t('new_link')}</button>` : ''}<button class="danger" id="hide">${t('hide')}</button>`}</div>`, show);
    const on = (q, fn) => { const e = $(q, dlg); if (e) e.onclick = async () => { try { await fn(e); } catch (err) { fail(err); e.disabled = false; } }; };
    on('#x', () => dlg.close());
    on('#link', () => copy(linkOf(s)));
    on('#inv', () => invite(s));
    on('#att', (e) => { e.disabled = true; return act('attend', {}, 'attended'); });
    on('#ren', () => form(t('renew'), termFields({ kind: s.kind, start_date: s.kind === 'elite' && x.end_date >= state.today ? nextDay(x.end_date) : state.today, total: x.total, fee: x.fee }, false, true), (v) => act('renew', v, 'saved'), back,
      `<p>${t('renew_note')}</p>${x.left ? `<p class="a">${t('renew_left', { n: x.left })}</p>` : ''}`));
    on('#edit', () => form(t('edit'), teacherField(s.owner_id) + personFields(s) + termFields(x, true), async (v) => { await call('lessons/' + id, 'PUT', v); toast(t('saved')); await refresh(); await detail(id); }, back));
    on('#note', () => form(t('note'), noteField(s.note), (v) => act('note', v, 'saved'), back));
    on('#newlink', () => confirmBox(t('new_link_q'), () => act('new-link', {}, 'saved'), back));
    on('#hide', () => confirmBox(t('hide_q'), () => act('hidden', { hidden: true }, 'saved'), back));
    on('#unhide', () => act('hidden', { hidden: false }, 'saved'));
    drawCal(s);
  };
  show();
}
function cancelAtt(attId, d, back) {
  confirmBox(t('cancel_q', { d }), async () => { await call(`attendance/${attId}/cancel`, 'POST'); toast(t('saved')); await refresh(); back(); }, back);
}
$('#main').onclick = async (e) => {
  const b = e.target.closest('button'); if (!b) return;
  try {
    if (b.dataset.id) await detail(b.dataset.id);
    else if (b.dataset.ok || b.dataset.no) {
      const id = b.dataset.ok || b.dataset.no, u = state.signups.find((x) => x.id === Number(id)), ok = !!b.dataset.ok;
      confirmBox(t(ok ? 'approve_q' : 'reject_q', { n: u.name }), async () => { await call(`signups/${id}/${ok ? 'approve' : 'reject'}`, 'POST'); dlg.close(); toast(t(ok ? 'approved' : 'rejected')); await refresh(); }, () => dlg.close());
    }
    else if (b.dataset.paid) {
      const o = state.unpaid.find((x) => x.id === Number(b.dataset.paid));
      confirmBox(t('paid_ask', { n: o.name, m: oweAmt(o) }), async () => { await call(`terms/${o.id}/paid`, 'POST'); dlg.close(); toast(t('saved')); await refresh(); }, () => dlg.close());
    }
    else if (b.dataset.cancel) cancelAtt(b.dataset.cancel, b.dataset.d, () => dlg.close());
    else if (b.dataset.a === 'add') addForm();
    else if (b.dataset.a === 'invite') inviteList();
    else if (b.dataset.a === 'bank') bankForm();
    else if (b.dataset.a === 'pw') pwForm();
    else if (b.dataset.a === 'hidden') { showHidden = !showHidden; render(); }
    else if (b.dataset.a === 'logout') { await call('logout', 'POST'); me = null; render(); }
  } catch (x) { fail(x); }
};
setupLang(() => { render(); if (dlg.open && redraw) redraw(); });
(async () => { try { me = await call('me'); await enter(); } catch (e) { me = null; render(); if (e.code === 'net') toast(t('net')); } })();
document.addEventListener('visibilitychange', () => { if (!document.hidden && me && !me.must_change && !dlg.open) refresh().catch(fail); });
