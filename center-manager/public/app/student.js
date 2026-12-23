'use strict';
const token = location.pathname.split('/').filter(Boolean).pop();
const URL_S = '../api/s/' + encodeURIComponent(token);
let data = null, error = null, busy = false;

function render() {
  const m = $('#main');
  if (!data) {
    m.innerHTML = error ? `<div class="notice end">${esc(errText({ code: error }))}</div>${error === 'bad_link' ? '' : `<button class="gold go" id="retry">${t('retry')}</button>`}` : '';
    if ($('#retry')) $('#retry').onclick = load;
    return;
  }
  const d = data, b = d.bank;
  const state = [];
  if (d.today_done) state.push(`<div class="notice ok">${t('done_today')}</div>`);
  if (d.blocked) state.push(`<div class="notice end">${t('renew_need')}</div>`);
  else {
    if (d.low) state.push(`<div class="notice low">${t('low')}</div>`);
    if (!d.today_done) state.push(`<button class="gold go" id="go" ${busy ? 'disabled' : ''}>${t('go')}</button>`);
  }
  const bank = `<section class="card bank"><div class="dim">${t('bank')}</div>${b.bank_account
    ? `<div>${esc(b.bank_name)}</div><b>${esc(b.bank_account)}</b><div>${esc(b.bank_holder)}</div>
       <button class="gold" id="copy" style="margin-top:10px;width:100%">${t('copy')}</button>` : `<div>${t('no_bank')}</div>`}
    ${d.fee ? `<div style="margin-top:10px"><span class="dim">${t('fee')}</span> ${money(d.fee)}</div>` : ''}</section>`;
  m.innerHTML = `<h1>${esc(t('hello', { n: d.name }))}</h1>
    <div class="dim">${t('start')} ${d.start_date}</div>
    <div class="count">${t('count', { t: d.total, d: d.done, l: `<strong>${d.left}</strong>` })}</div>
    <div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="${d.total}" aria-valuenow="${d.done}"><i style="width:${Math.min(100, d.done / d.total * 100)}%"></i></div><br>
    ${state.join('')}${d.blocked ? bank : ''}
    <section class="card"><div class="dim">${t('history')}</div>
      <div class="dates">${d.dates.map((x) => `<span>${md(x)}</span>`).join('') || (d.prior_done ? '' : t('none'))}</div>
      ${d.prior_done ? `<div class="dim" style="margin-top:8px">${t('prior', { n: d.prior_done })}</div>` : ''}</section>
    ${d.blocked ? '' : bank}`;
  if ($('#go')) $('#go').onclick = checkin;
  if ($('#copy')) $('#copy').onclick = () => copy(b.bank_account);
}
async function load() {
  try { data = await api(URL_S); error = null; } catch (e) { if (!data || e.code === 'bad_link') { data = null; error = e.code; } }
  render();
}
async function checkin() {
  if (busy) return;
  busy = true; render();
  try { data = await api(URL_S + '/checkin', 'POST'); } catch (e) { toast(errText(e)); if (e.code !== 'net') await load(); }
  busy = false; render();
}
setupLang(render);
load();
// 화면을 켜 둔 채 날짜가 바뀌어도 다시 열면 새로 불러온다
document.addEventListener('visibilitychange', () => { if (!document.hidden && !busy) load(); });
