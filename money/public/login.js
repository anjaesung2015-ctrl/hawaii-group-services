// 로그인·가입 신청 화면. 승인된 회원이면 앱 파일(data·logic·figures·foods·app)을 불러오고, 아니면 이 화면을 보여 준다.
(() => {
  const KEY = 'myworkout.v1';
  const APP_FILES = ['data.js', 'logic.js', 'figures.js', 'foods.js', 'app.js'];
  const $ = s => document.querySelector(s);
  const h = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } };
  const guess = () => { const n = (navigator.language || '').toLowerCase(); return n.startsWith('mn') ? 'mn' : n.startsWith('ko') ? 'ko' : 'en'; };
  let lang = ['mn', 'ko', 'en'].includes(store().lang) ? store().lang : guess();
  const u = (k, ...a) => { const t = (window.WKT[lang] || window.WKT.ko).ui; const v = t[k] !== undefined ? t[k] : window.WKT.ko.ui[k]; return typeof v === 'function' ? v(...a) : v; };
  const setLang = l => { lang = l; const s = store(); s.lang = l; localStorage.setItem(KEY, JSON.stringify(s)); };

  const api = (p, body) => fetch(`api/${p}`, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), credentials: 'same-origin' } : { credentials: 'same-origin', cache: 'no-store' });

  function loadApp() {
    return APP_FILES.reduce((p, f) => p.then(() => new Promise((ok, bad) => {
      const s = document.createElement('script'); s.src = f; s.onload = ok; s.onerror = bad; document.body.appendChild(s);
    })), Promise.resolve());
  }

  let mode = 'login', msg = '', busy = false;
  // 초대 링크(?invite=코드)로 들어오면 가입 화면 + 승인 없이 바로
  let invite = new URLSearchParams(location.search).get('invite'), inviteState = invite ? 'checking' : null;
  let signedInAs = null; // 이미 로그인된 폰(대표 등)에서 초대 링크를 열어도 가입 화면을 보여 준다
  const dropInviteFromUrl = () => { try { history.replaceState(history.state, '', location.pathname); } catch {} };
  const errText = e => u(`err_${e}`) || u('err_net');
  function screen() {
    document.documentElement.lang = lang;
    document.title = u('app');
    { const n = u('app'), i = n.indexOf(' '); $('#apptitle').innerHTML = i < 0 ? `<b>${h(n)}</b>` : `<b>${h(n.slice(0, i))}</b>${h(n.slice(i))}`; }
    $('#today').textContent = '';
    $('nav.tabs').hidden = true;
    const chips = `<div class="chips" style="justify-content:center">${['mn', 'ko', 'en'].map(l => `<button class="chip ${lang === l ? 'on' : ''}" data-lang="${l}">${h(window.WKT[l].langName)}</button>`).join('')}</div>`;
    let body;
    if (mode === 'wait') {
      body = `<section class="card" style="text-align:center"><div style="font-size:42px">⏳</div><h2>${h(u('wait_t'))}</h2><p class="muted">${h(u('wait_b'))}</p>
        <button class="btn ghost block" data-mode="login">${h(u('to_login'))}</button></section>`;
    } else if (mode === 'join') {
      const invNote = inviteState === 'ok' ? `<p class="hint" style="border-left:3px solid var(--accent)">🎟️ ${h(u('inv_banner'))}</p>` : inviteState === 'bad' ? `<p class="hint">${h(u('inv_bad'))}</p>` : '';
      const asNote = signedInAs ? `<div class="hint" style="display:flex;flex-direction:column;gap:6px"><span>${h(u('inv_signed_in', signedInAs))}</span><button type="button" class="btn ghost small" data-back>${h(u('inv_back'))}</button></div>` : '';
      body = `${asNote}<form class="card" id="authf" autocomplete="on"><h2>${h(u('join_t'))}</h2>${invNote}${inviteState === 'ok' ? '' : `<p class="muted small">${h(u('join_note'))}</p>`}
        <label class="fl">${h(u('f_name'))}<input name="name" maxlength="40" autocomplete="name" required></label>
        <label class="fl">${h(u('f_phone'))}<input name="phone" inputmode="numeric" autocomplete="tel" maxlength="14" required></label>
        <label class="fl">${h(u('f_pin'))}<input name="pin" type="password" inputmode="numeric" maxlength="4" autocomplete="new-password" required></label>
        <label class="fl">${h(u('f_pin2'))}<input name="pin2" type="password" inputmode="numeric" maxlength="4" autocomplete="new-password" required></label>
        ${msg ? `<p class="hint" style="color:var(--err)">${h(msg)}</p>` : ''}
        <button class="btn block" ${busy ? 'disabled' : ''}>${h(u('join_btn'))}</button>
        <button type="button" class="link" data-mode="login">${h(u('have_account'))}</button></form>`;
    } else {
      body = `<form class="card" id="authf" autocomplete="on"><h2>${h(u('login_t'))}</h2><p class="muted small">${h(u('login_sub'))}</p>
        <label class="fl">${h(u('f_phone'))}<input name="phone" inputmode="numeric" autocomplete="username" maxlength="14" required></label>
        <label class="fl">${h(u('f_pin'))}<input name="pin" type="password" inputmode="numeric" maxlength="4" autocomplete="current-password" required></label>
        ${msg ? `<p class="hint" style="color:var(--err)">${h(msg)}</p>` : ''}
        <button class="btn block" ${busy ? 'disabled' : ''}>${h(u('login_btn'))}</button>
        <button type="button" class="btn ghost block" data-mode="join">${h(u('join_link'))}</button></form>`;
    }
    $('#view').innerHTML = `<div style="text-align:center;margin:10px 0 2px"><img src="icon.svg" width="64" height="64" alt=""><p class="muted small" style="margin-top:6px">${h(u('tagline'))}</p></div>${chips}${body}`;
  }

  document.addEventListener('click', e => {
    if (window.ME) return;
    if (e.target.closest('[data-back]')) { location.replace(location.pathname); return; }
    const l = e.target.closest('[data-lang]'); if (l) { setLang(l.dataset.lang); screen(); return; }
    const m = e.target.closest('[data-mode]'); if (m) { mode = m.dataset.mode; msg = ''; screen(); }
  });
  document.addEventListener('submit', async e => {
    if (e.target.id !== 'authf' || window.ME) return;
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    if (!/^\d{4}$/.test(f.pin || '')) { msg = u('err_pin'); screen(); return; }
    if (mode === 'join' && f.pin !== f.pin2) { msg = u('err_pin_match'); screen(); return; }
    busy = true;
    try {
      const r = await api(mode === 'join' ? 'join' : 'login', mode === 'join' ? { name: f.name, phone: f.phone, pin: f.pin, lang, invite: inviteState === 'ok' ? invite : undefined } : { phone: f.phone, pin: f.pin });
      const d = await r.json().catch(() => ({}));
      busy = false;
      if (r.ok && (d.me || d.status === 'approved')) { location.replace(location.pathname); return; }
      if (d.error === 'invite') { inviteState = 'bad'; invite = null; dropInviteFromUrl(); }
      if (r.ok && d.status === 'pending') { mode = 'wait'; msg = ''; screen(); return; }
      if (d.error === 'pending') { mode = 'wait'; msg = ''; screen(); return; }
      msg = errText(d.error); screen();
    } catch { busy = false; msg = u('err_net'); screen(); }
  });

  window.HH = {
    logout: () => api('logout', {}).finally(() => location.reload()),
    api,
  };

  // 다른 화면으로 갔다 오면 아직 회원인지 확인 (삭제되면 로그인 화면으로)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !window.ME) return;
    api('me').then(r => { if (r.status === 401 || r.status === 403) location.reload(); return r.ok && r.json(); })
      .then(d => { if (d && window.HH.onPending) window.HH.onPending(d.pending); }).catch(() => {});
  });

  api('me').then(async r => {
    if (r.ok && invite) { try { signedInAs = (await r.json()).me.name; } catch { signedInAs = '?'; } }
    else if (r.ok) { const d = await r.json(); window.ME = d.me; window.PENDING = d.pending; return loadApp(); }
    if (r.status === 403) mode = 'wait';
    if (invite) {
      mode = 'join';
      try { const v = await (await api(`invite/${encodeURIComponent(invite)}`)).json(); inviteState = v.valid ? 'ok' : 'bad'; } catch { inviteState = 'bad'; }
      if (inviteState === 'bad') { invite = null; dropInviteFromUrl(); }
    }
    screen();
  }).catch(() => {
    // 오프라인(체육관 와이파이 끊김): 캐시된 앱이 있으면 그대로 연다
    window.ME = { offline: true };
    loadApp().catch(() => { window.ME = null; msg = u('err_net'); screen(); });
  });
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
