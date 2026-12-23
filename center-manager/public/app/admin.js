'use strict';
const dlg = $('#dlg');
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
  a.push(x.paid ? t('paid') : `<span class="r">${t('unpaid')}</span>`);
  if (s.today_done) a.push(`<span class="g">✓ ${t('today_list')}</span>`);
  if (s.hidden) a.push(t('hidden'));
  return a.join(' · ');
}
const person = (s) => `<button type="button" class="person ${cls(s)}" data-id="${s.id}">
  <span class="left ${s.term.left === 0 ? 'r' : s.low ? 'a' : ''}">${s.term.left === 0 ? t('zero') : t('left_n', { n: s.term.left })}</span><b>${esc(s.name)}</b>
  <small>${s.term.done}/${s.term.total} · ${t('start')} ${s.term.start_date}<br>${status(s)}</small></button>`;

function drawList() {
  const k = query.trim().toLowerCase();
  const l = state.students.filter((s) => !!s.hidden === showHidden && (!k || s.name.toLowerCase().includes(k) || s.phone.toLowerCase().includes(k)));
  $('#list').innerHTML = l.map(person).join('') || `<p class="dim">${t('none')}</p>`;
}
function render() {
  if (!me) return renderLogin();
  if (me.must_change) return renderFirstPw();
  const rank = (s) => (s.blocked ? 0 : 1);
  const warn = state.students.filter((s) => !s.hidden && cls(s)).sort((a, b) => rank(a) - rank(b) || a.term.left - b.term.left);
  $('#main').innerHTML = `
    ${me.weak_password ? `<div class="card" style="border-color:var(--red)"><p style="margin-top:0">${t('weak')}</p><button class="gold" data-a="pw">${t('change_pw')}</button></div>` : ''}
    <h2>${t('attention')} (${warn.length})</h2>${warn.map(person).join('') || `<p class="dim">${t('attention_none')}</p>`}
    <h2>${t('today_list')} (${state.today_list.length}) · ${md(state.today)}</h2>
    <div class="card">${state.today_list.map((a) => `<div class="att"><span><b>${esc(a.name)}</b> <span class="dim">${a.created_at.slice(11, 16)} · ${who(a.created_by)}</span></span>
      <button class="danger" data-cancel="${a.id}" data-d="${state.today}">${t('cancel_att')}</button></div>`).join('') || `<span class="dim">${t('none')}</span>`}</div>
    <h2>${t('students')}</h2>
    <button class="gold" data-a="add" style="width:100%;margin-bottom:10px">${t('add')}</button>
    <button data-a="invite" style="width:100%;margin-bottom:10px;border-color:var(--gold);color:var(--gold2)">${t('invite')}</button>
    <input id="q" type="search" placeholder="${t('search')}" aria-label="${t('search')}" value="${esc(query)}" style="margin-bottom:10px"><div id="list"></div>
    <button data-a="hidden">${t(showHidden ? 'hide_hidden' : 'show_hidden')}</button>
    <h2>${t('bank_edit')}</h2>
    <div class="card bank">${state.bank.bank_account ? `${esc(state.bank.bank_name)}<b>${esc(state.bank.bank_account)}</b>${esc(state.bank.bank_holder)}` : `<span class="dim">${t('none')}</span>`}
      ${me.boss ? `<div style="margin-top:10px"><button data-a="bank">${t('edit')}</button></div>` : ''}</div>
    <div class="row"><button data-a="pw">${t('change_pw')}</button><button data-a="logout">${t('logout')}</button></div>`;
  $('#q').oninput = (e) => { query = e.target.value; drawList(); };
  drawList();
}
const who = (a) => (a === 'student' ? t('by_student') : a === 'admin' ? t('by_admin') : esc(a));
function renderLogin() {
  $('#main').innerHTML = `<form class="card" id="login"><h2 style="margin-top:0">${t('login')}</h2>
    <label><span>${t('id')}</span><input name="username" autocomplete="username" autocapitalize="none" required></label>
    <label><span>${t('pw')}</span><input name="password" type="password" autocomplete="current-password" required></label>
    <p class="err" role="alert"></p><button class="gold" style="width:100%">${t('enter')}</button></form>`;
  $('#login').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    try { me = await call('login', 'POST', { username: f.username.value, password: f.password.value }); await enter(); if (me.weak_password) pwForm(); }
    catch (x) { $('.err', f).textContent = errText(x); }
  };
}
const enter = () => (me.must_change ? render() : refresh());
function renderFirstPw() {
  $('#main').innerHTML = `<form class="card" id="first"><h2 style="margin-top:0">${t('change_pw')}</h2><p>${t('first_pw')}</p>
    <label><span>${t('cur_pw')}</span><input name="current" type="password" autocomplete="current-password" required></label>
    <label><span>${t('new_pw')}</span><input name="next" type="password" autocomplete="new-password" minlength="8" required></label>
    <p class="err" role="alert"></p><button class="gold" style="width:100%">${t('save')}</button></form>`;
  $('#first').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    try { me = await call('password', 'POST', { current: f.elements.current.value, next: f.elements.next.value }); toast(t('pw_ok')); await refresh(); }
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
  let saving = false;
  $('form', dlg).onsubmit = async (e) => {
    e.preventDefault();
    if (saving) return;
    saving = true;
    const btn = $('button.gold', dlg), f = e.target;
    btn.disabled = true; $('.err', dlg).textContent = '';
    const v = Object.fromEntries([...f.elements].filter((x) => x.name).map((x) => [x.name, x.type === 'checkbox' ? x.checked : x.value]));
    if ('fee' in v) v.fee = v.fee.replace(/[,\s₮]/g, '') || 0;
    try { await save(v); } catch (x) { fail(x); btn.disabled = false; saving = false; }
  };
}
const field = (n, label, v, attr = '') => `<label><span>${label}</span><input name="${n}" value="${esc(v ?? '')}" ${attr}></label>`;
const termFields = (x, prior) => `<div class="two">${field('start_date', t('start'), x.start_date, 'type="date" required')}
  ${field('total', t('total'), x.total, 'type="number" inputmode="numeric" min="1" required')}${prior ? field('prior_done', t('prior_done'), x.prior_done, 'type="number" inputmode="numeric" min="0"') : ''}</div>
  ${field('fee', t('fee') + ' (₮)', x.fee, 'inputmode="numeric"')}
  <label class="check"><input type="checkbox" name="paid" ${x.paid ? 'checked' : ''}><span>${t('paid_q')}</span></label>`;
const personFields = (s) => field('name', t('name'), s.name, 'maxlength="60" required') + field('phone', t('phone'), s.phone, 'type="tel" maxlength="30"');

function addForm() {
  form(t('add'), personFields({}) + termFields({ start_date: state.today, prior_done: 0 }, true), async (v) => {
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
  form(t('change_pw'), `<label><span>${t('cur_pw')}</span><input name="current" type="password" autocomplete="current-password" required></label>
    <label><span>${t('new_pw')}</span><input name="next" type="password" autocomplete="new-password" minlength="8" required></label>`, async (v) => {
    me = await call('password', 'POST', v); dlg.close(); toast(t('pw_ok')); render();
  }, null, me.weak_password ? `<p>${t('weak')}</p>` : '');
  if (me.weak_password) $('#back').textContent = t('later');
}
function confirmBox(text, yes, back) {
  open(`<h3>${esc(text)}</h3><p class="err" role="alert"></p><div class="row"><button class="gold grow" id="yes">${t('yes')}</button><button id="back">${t('cancel_btn')}</button></div>`);
  $('#back').onclick = back;
  $('#yes').onclick = async (e) => { e.target.disabled = true; try { await yes(); } catch (x) { fail(x); e.target.disabled = false; } };
}
const FIELD = { name: 'name', phone: 'phone', start_date: 'start', total: 'total', prior_done: 'prior_done', fee: 'fee', paid: 'paid' };
const logText = (d) => esc(d).replace(/(^|, )(name|phone|start_date|total|prior_done|fee|paid): /g, (_, a, k) => `${a}${t(FIELD[k])}: `);

// 온 날 체크 달력: 등록일부터 오늘까지 누를 수 있다
let cal = { id: 0, m: '' };
const WEEK = { ko: '일월화수목금토'.split(''), mn: ['Ня', 'Да', 'Мя', 'Лх', 'Пү', 'Ба', 'Бя'] };
const addMonth = (m, n) => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5) - 1 + n, 1)).toISOString().slice(0, 7);
function drawCal(s) {
  const x = s.term, first = x.start_date, last = state.today;
  const maxM = (last < first ? first : last).slice(0, 7), minM = first.slice(0, 7);
  if (cal.id !== s.id || cal.m < minM || cal.m > maxM) cal = { id: s.id, m: maxM };
  const [y, m] = cal.m.split('-').map(Number), on = new Map(x.attended.map((a) => [a.date, a]));
  let cells = '<i></i>'.repeat(new Date(Date.UTC(y, m - 1, 1)).getUTCDay());
  for (let d = 1; d <= new Date(Date.UTC(y, m, 0)).getUTCDate(); d++) {
    const k = `${cal.m}-${String(d).padStart(2, '0')}`, hit = on.has(k);
    cells += `<button type="button" data-day="${k}" aria-label="${k}" aria-pressed="${hit}" class="${hit ? 'on' : ''} ${k === state.today ? 'today' : ''}" ${!hit && (k < first || k > last) ? 'disabled' : ''}>${d}</button>`;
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
      <p style="margin:4px 0">${s.phone ? `<a href="tel:${esc(s.phone)}" style="color:var(--gold2)">${esc(s.phone)}</a>` : ''}</p>
      <div>${t('start')} ${x.start_date}</div><div>${status(s)}</div>
      <div><b>${t('count', { t: x.total, d: x.done, l: x.left })}</b></div><div class="bar"><i style="width:${Math.min(100, x.done / x.total * 100)}%"></i></div>
      <p>${t('fee')} ${money(x.fee)} · ${t(x.paid ? 'paid' : 'unpaid')}</p><p class="err" role="alert"></p>
      <div class="row">
        ${s.hidden ? '' : `<button class="gold" id="inv" style="width:100%">${t('invite')}</button><button id="link">${t('link')}</button>
        <button id="att" ${s.today_done || s.blocked ? 'disabled' : ''}>${t(s.today_done ? 'done_today' : 'attend')}</button>`}
        <button id="ren">${t('renew')}</button><button id="edit">${t('edit')}</button></div>
      <h2>${t('came')}</h2><div id="cal"></div>
      ${s.history.length ? `<h2>${t('old_terms')}</h2>` + s.history.map((h) => `<div class="log">${t('start')} ${h.start_date} · ${h.done}/${h.total}<br><span class="dim">${h.attended.map((a) => md(a.date)).join(', ')}</span></div>`).join('') : ''}
      <h2>${t('logs')}</h2>${s.log.map((l) => `<div class="log"><b>${t('L_' + l.action)}</b> ${logText(l.detail)}<br><span class="dim">${l.at.slice(0, 16)} · ${who(l.actor)}</span></div>`).join('')}
      <div class="row" style="margin-top:20px">${s.hidden ? `<button id="unhide">${t('unhide')}</button>` : `<button id="newlink">${t('new_link')}</button><button class="danger" id="hide">${t('hide')}</button>`}</div>`, show);
    const on = (q, fn) => { const e = $(q, dlg); if (e) e.onclick = async () => { try { await fn(e); } catch (err) { fail(err); e.disabled = false; } }; };
    on('#x', () => dlg.close());
    on('#link', () => copy(linkOf(s)));
    on('#inv', () => invite(s));
    on('#att', (e) => { e.disabled = true; return act('attend', {}, 'attended'); });
    on('#ren', () => form(t('renew'), termFields({ start_date: state.today, total: x.total, fee: x.fee }, false), (v) => act('renew', v, 'saved'), back,
      `<p>${t('renew_note')}</p>${x.left ? `<p class="a">${t('renew_left', { n: x.left })}</p>` : ''}`));
    on('#edit', () => form(t('edit'), personFields(s) + termFields(x, true), async (v) => { await call('lessons/' + id, 'PUT', v); toast(t('saved')); await refresh(); await detail(id); }, back));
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
