// 하와이 헬퍼 — 화면 (검정·골드). 기록은 모두 이 휴대폰(localStorage)에 저장한다. 서버에는 아무것도 보내지 않는다.
// 글은 i18n/{mn,ko,en}.js (window.WKT[언어]) 에서 가져온다. 없는 키는 한국어로.
(() => {
  const { EX, MUSCLES, PROGRAMS, CATS, recommend, FOODS, LANGS } = window.WK;
  const L = window.WKL;
  const KEY = 'myworkout.v1';
  const $ = s => document.querySelector(s);
  const h = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ---------- 저장 ----------
  const guessLang = () => { const n = (navigator.language || '').toLowerCase(); return n.startsWith('mn') ? 'mn' : n.startsWith('ko') ? 'ko' : 'en'; };
  const blank = () => ({ v: 1, lang: null, profile: null, prog: null, start: null, logs: [], body: [], cur: null, food: null });
  let S;
  try { S = Object.assign(blank(), JSON.parse(localStorage.getItem(KEY) || '{}')); } catch { S = blank(); }
  if (!LANGS.includes(S.lang)) S.lang = guessLang();
  if (S.cur && Array.isArray(S.cur.items)) S.cur.items = S.cur.items.filter(it => EX[it.ex]); // 사전에서 빠진 운동(예: 로잉 머신) 정리
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { toast(u('storage_full')); } };

  // ---------- 글 ----------
  const KO = () => window.WKT.ko;
  const T = () => window.WKT[S.lang] || KO();
  const u = (k, ...a) => { let v = T().ui[k]; if (v === undefined) v = KO().ui[k]; return typeof v === 'function' ? v(...a) : v; };
  const exT = id => (T().ex && T().ex[id]) || KO().ex[id];
  const exName = id => exT(id).name;
  const progT = id => (T().programs && T().programs[id]) || KO().programs[id];
  const sesT = (pid, key) => progT(pid).sessions[key];
  const noteT = (pid, key, ex) => (progT(pid).notes || {})[`${key}.${ex}`] || '';
  const wd = n => T().wd[n];

  let progCat = '', tab = 'today', learnSeg = 'ex', exFilter = '', exQuery = '', openProg = null, delArm = null;
  let layerOpen = false, cancelArm = false, wipeArm = false, ob = null;  // 2026-12-19: 앱을 열면 늘 「오늘」 — 하던 운동은 「오늘」 카드의 이어서로 (대표: 열면 전신기초로 들어가짐)
  const now = () => new Date();
  const todayY = () => L.ymd(now());
  const prog = () => PROGRAMS.find(p => p.id === S.prog) || null;
  const progById = id => PROGRAMS.find(p => p.id === id);
  const target = () => (prog() ? prog().days.length : 3);
  const fmtN = n => Math.round(n).toLocaleString('en-US');

  // 앱 이름 첫 단어를 골드로
  const brand = n => { const i = n.indexOf(' '); return i < 0 ? `<b>${h(n)}</b>` : `<b>${h(n.slice(0, i))}</b>${h(n.slice(i))}`; };
  function toast(msg) {
    const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; document.body.appendChild(t);
    setTimeout(() => t.remove(), 2200);
  }

  // ---------- 탭 ----------
  const ICONS = {
    today: '<path d="M6 12h12M4 9v6M20 9v6M2 11v2M22 11v2"/>',
    prog: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/>',
    learn: '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 19V5"/>',
    food: '<path d="M7 3v8a2 2 0 0 0 4 0V3M9 11v10M17 3c-2 2-2 6 0 8v10"/>',
    log: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  };
  function renderTabs() {
    $('#tabs').innerHTML = ['today', 'prog', 'learn', 'food', 'log'].map(k => { const n = u(`tab_${k}`); return `<button data-act="tab" data-k="${k}" class="${tab === k ? 'on' : ''}" aria-label="${h(n)}"><svg viewBox="0 0 24 24">${ICONS[k]}</svg>${h(n)}</button>`; }).join('');
  }

  function render() {
    document.documentElement.lang = S.lang;
    document.title = u('app');
    $('#apptitle').innerHTML = brand(u('app'));
    $('#today').textContent = T().date(now());
    renderTabs();
    document.querySelector('nav.tabs').hidden = false;
    $('#view').innerHTML = ({ today: vToday, prog: vProg, learn: vLearn, food: vFood, log: vLog })[tab]();
    renderLayer();
  }

  // ---------- 공통 조각 ----------
  const repsUnit = ex => (ex.load === 'time' ? u('u_sec') : ex.load === 'cardio' ? u('u_min') : u('u_reps'));
  const deloadHint = () => `<p class="hint"><b>${h(u('deload_b'))}</b> — ${h(u('deload_text'))}</p>`;
  function planTxt(item, deload) {
    const ex = EX[item.ex];
    const sets = deload ? Math.max(1, Math.ceil(item.sets / 2)) : item.sets;
    if (ex.load === 'cardio') return `${item.reps}${u('u_min')}`;
    return `${sets}×${item.reps}${ex.load === 'time' ? u('u_sec') : ''}${item.rpe ? ` · RPE ${item.rpe}` : ''}`;
  }
  function exList(session, deload, withHint) {
    return `<ul class="ex">${session.items.map(it => {
      const ex = EX[it.ex];
      let hint = '';
      if (withHint && ex.load === 'kg') {
        const sg = L.suggest(ex, it, S.logs);
        if (sg.up) hint = ` <span class="up small">⬆ ${L.fmtKg(sg.w)}kg</span>`;
        else if (sg.w) hint = ` <span class="muted small">${L.fmtKg(sg.w)}kg</span>`;
      }
      return `<li><span class="n"><button class="link" style="color:inherit;font-weight:500;text-align:left" data-act="exinfo" data-ex="${it.ex}">${h(exName(it.ex))}</button>${hint}</span><span class="s">${planTxt(it, deload)}</span></li>`;
    }).join('')}</ul>`;
  }
  const dayLabel = (p, key) => (key ? (p.rotate ? key : sesT(p.id, key).tag) : u('day_rest'));
  function weekStrip(p) {
    const mon = L.mondayOf(now()), plan = L.weekPlan(p), t = todayY();
    const doneDays = new Set(S.logs.map(l => l.date));
    let out = '<div class="week">';
    for (let d = 1; d <= 7; d++) {
      const y = L.ymd(L.addDays(mon, d - 1)), key = plan[d], done = doneDays.has(y);
      const label = key ? (p.rotate ? u('day_work') : sesT(p.id, key).tag) : u('day_rest');
      out += `<div class="d ${done ? 'done' : key ? 'on' : ''} ${y === t ? 'today' : ''}"><b>${h(wd(d))}</b><span>${done ? '✓' : h(label)}</span></div>`;
    }
    return out + '</div>';
  }
  const thisWeekCount = () => { const m = L.ymd(L.mondayOf(now())); return new Set(S.logs.filter(l => l.date >= m).map(l => l.date)).size; };
  const minRange = p => { const m = Object.values(p.sessions).map(s => s.min), lo = Math.min(...m), hi = Math.max(...m); return lo === hi ? `${lo}` : `${lo}~${hi}`; };
  const doneSets = l => l.items.reduce((a, e) => a + e.sets.filter(s => s.ok).length, 0);

  // ---------- 오늘 ----------
  function vToday() {
    const p = prog(), name = S.profile && S.profile.name, tips = T().tips;
    let out = `<section class="card hero">
      <div><h2>${h(u('hero', name))}</h2><p class="muted small">${h(tips[Math.floor(Date.now() / 864e5) % tips.length])}</p></div>
      <div class="stats">
        <div class="stat"><b>${thisWeekCount()}/${target()}</b><span>${h(u('stat_week'))}</span></div>
        <div class="stat"><b>${L.streakWeeks(S.logs, now(), target())}</b><span>${h(u('stat_streak'))}</span></div>
        <div class="stat"><b>${S.logs.length}</b><span>${h(u('stat_total'))}</span></div>
      </div></section>`;
    if (isAdmin()) out += `<section class="card" style="border-color:var(--accent)"><div class="row between"><div class="grow"><h2>🎟️ ${h(u('inv_t'))}</h2><p class="muted small">${h(u('inv_short'))}</p></div><button class="btn small" data-act="invmake">${h(u('inv_go'))}</button></div></section>`;
    if (isAdmin() && window.PENDING > 0) out += `<section class="card" style="border-color:var(--accent)"><div class="row between"><h2>${h(u('pending_card', window.PENDING))}</h2><button class="btn small" data-act="members">${h(u('review'))}</button></div></section>`;
    if (!S.profile) return out + `<section class="card"><h2>${h(u('need_profile_t'))}</h2><p class="muted">${h(u('need_profile_b'))}</p><button class="btn block" data-act="onboard">${h(u('start_diag'))}</button></section>`;
    if (!p) return out + `<section class="card"><h2>${h(u('need_prog_t'))}</h2><button class="btn block" data-act="tab" data-k="prog">${h(u('see_progs'))}</button></section>`;
    if (S.cur) {
      return out + `<section class="card"><div class="row between"><h2>${h(u('in_progress'))}</h2><span class="tag">${h(sesT(S.cur.prog, S.cur.key).name)}</span></div><button class="btn block" data-act="resume">${h(u('resume'))}</button></section>` + weekCard(p);
    }
    const wk = L.weekNo(S.start, now()), deload = L.isDeload(p, wk);
    const key = L.sessionKeyFor(p, S.logs, now());
    const doneToday = S.logs.filter(l => l.date === todayY());
    if (p.id === 'start' && wk > p.weeks) out += `<section class="card" style="border-color:var(--ok)"><h2>${h(u('start_done_t'))}</h2><p>${h(u('start_done_b'))}</p><button class="btn block" data-act="startprog" data-id="fb">${h(u('start_btn', progT('fb').name))}</button></section>`;
    if (doneToday.length) {
      const l = doneToday[doneToday.length - 1], ses = progById(l.prog) && sesT(l.prog, l.key);
      out += `<section class="card"><div class="row between"><h2>${h(u('done_t'))}</h2><span class="tag ok">${h(ses ? ses.name : '')}</span></div>
        <p class="muted small">${h(u('done_meta', l.min, doneSets(l), L.volume(l) ? fmtN(L.volume(l)) : ''))}</p>
        <p class="small">${h(u('done_tip'))}</p>
        <button class="btn ghost small" data-act="pick">${h(u('again'))}</button></section>`;
    } else if (key) {
      const ses = p.sessions[key];
      out += `<section class="card">
        <div class="row between"><div><span class="label">${h(u('today_label', progT(p.id).name, wk))}</span><h2>${h(sesT(p.id, key).name)}</h2></div><span class="tag gray">${h(u('about_min', ses.min))}</span></div>
        ${deload ? deloadHint() : ''}
        ${exList(ses, deload, true)}
        <div class="row"><button class="btn grow" data-act="go" data-key="${key}">${h(u('go'))}</button><button class="btn ghost" data-act="pick">${h(u('other'))}</button></div>
        <p class="ask">${h(u('ask_trainer'))}</p></section>`;
    } else {
      out += `<section class="card"><h2>${h(u('rest_t'))}</h2>
        <ul class="dots small">${u('rest_tips').map(x => `<li>${h(x)}</li>`).join('')}</ul>
        <button class="btn ghost small" data-act="pick">${h(u('anyway'))}</button></section>`;
    }
    return out + weekCard(p);
  }
  const weekCard = p => `<section class="card"><div class="row between"><h3>${h(u('week_plan'))}</h3><button class="link small" data-act="tab" data-k="prog">${h(progT(p.id).name)} ›</button></div>${weekStrip(p)}</section>`;

  // ---------- 프로그램 ----------
  function vProg() {
    const rec = recommend(S.profile);
    let out = `<section class="card"><div class="row between"><div><span class="label">${h(u('rec_label'))}</span><h2>${h(progT(rec).name)}</h2></div><button class="btn ghost small" data-act="onboard">${h(u(S.profile ? 'rediag' : 'diag'))}</button></div>
      <p class="muted small">${h(u(S.profile ? 'rec_note_yes' : 'rec_note_no'))}</p></section>`;
    const shown = PROGRAMS.filter(p => !progCat || p.cat === progCat);
    out += `<div class="chips">${['', ...CATS].map(c => `<button class="chip ${progCat === c ? 'on' : ''}" data-act="pcat" data-c="${c}">${h(u(c ? `pf_${c}` : 'pf_all'))}</button>`).join('')}</div><p class="muted small">${h(u('prog_count', shown.length))}</p>`;
    for (const p of shown) {
      const pt = progT(p.id), cur = S.prog === p.id, open = openProg === p.id, plan = L.weekPlan(p);
      out += `<section class="card" ${cur ? 'style="border-color:var(--accent)"' : ''}>
        <button data-act="openprog" data-id="${p.id}" style="all:unset;cursor:pointer;display:flex;flex-direction:column;gap:6px">
          <div class="row"><span class="tag">${h(pt.level)}</span>${p.id === rec ? `<span class="tag ok">${h(u('tag_rec'))}</span>` : ''}${cur ? `<span class="tag warn">${h(u('tag_cur'))}</span>` : ''}</div>
          <h2>${h(pt.name)}</h2>
          <p class="muted small">${h(u('prog_meta', pt.goal, p.days.length, minRange(p)))}</p>
          <p class="small">${h(pt.who)}</p>
        </button>
        ${open ? `<p class="small">${h(pt.desc)}</p>
          <div><span class="label">${h(u('days_label'))}</span><div class="week" style="margin-top:6px">${[1, 2, 3, 4, 5, 6, 7].map(d => `<div class="d ${plan[d] ? 'on' : ''}"><b>${h(wd(d))}</b><span>${h(dayLabel(p, plan[d]))}</span></div>`).join('')}</div>
          ${p.rotate ? `<p class="muted small" style="margin-top:6px">${h(u('rotate_note'))}</p>` : ''}</div>
          ${Object.entries(p.sessions).map(([k, s]) => `<div><span class="label">${h(k)} · ${h(sesT(p.id, k).name)} (${h(u('about_min', s.min))})</span>${exList(s, false, false)}${s.items.filter(i => i.note).map(i => `<p class="muted small">· ${h(exName(i.ex))}: ${h(noteT(p.id, k, i.ex))}</p>`).join('')}</div>`).join('')}
          <p class="hint"><b>${h(u('how_up'))}</b> — ${h(pt.progression)}</p>
          ${cur ? `<p class="muted small">${h(u('cur_week', L.weekNo(S.start, now()), S.start))}</p>` : `<button class="btn block" data-act="startprog" data-id="${p.id}">${h(u('start_this'))}</button>`}` : `<span class="muted small">${h(u('more'))}</span>`}
      </section>`;
    }
    return out;
  }

  // ---------- 운동법 ----------
  function vLearn() {
    let out = `<div class="seg">${[['ex', 'seg_ex'], ['guide', 'seg_guide'], ['faq', 'seg_faq']].map(([k, n]) => `<button data-act="seg" data-k="${k}" class="${learnSeg === k ? 'on' : ''}">${h(u(n))}</button>`).join('')}</div>`;
    if (learnSeg === 'ex') {
      out += `<input type="search" id="exq" placeholder="${h(u('search'))}" value="${h(exQuery)}" autocomplete="off">
        <div class="chips">${['', ...MUSCLES].map(m => `<button class="chip ${exFilter === m ? 'on' : ''}" data-act="exf" data-m="${m}">${h(m ? T().muscles[m] : u('all'))}</button>`).join('')}</div><div id="exlist" class="wrap" style="gap:8px">${exCards()}</div>`;
    } else if (learnSeg === 'guide') {
      out += `<section class="card"><h2>${h(u('rules_t'))}</h2><ol class="rules">${T().rules.map(r => `<li><b>${h(r[0])}</b><br><span class="small">${h(r[1])}</span></li>`).join('')}</ol><p class="ask">${h(u('ask_trainer'))}</p></section>`;
      out += T().guide.map(g => `<details class="x"><summary>${h(g.t)}</summary><div class="body"><ul class="dots">${g.b.map(b => `<li>${h(b)}</li>`).join('')}</ul></div></details>`).join('');
    } else {
      out += T().faq.map(f => `<details class="x"><summary>${h(f.q)}</summary><div class="body"><p>${h(f.a)}</p></div></details>`).join('');
    }
    return out;
  }
  const fig = id => window.WKF.svg(id, { label: exName(id) });
  // 유튜브 검색 — 몽골어 영상이 적어서 몽골어 화면은 영어 이름으로 찾는다
  function videoUrl(id) {
    const q = S.lang === 'mn' ? window.WKT.en.ui.video_q(window.WKT.en.ex[id].name) : u('video_q', exName(id));
    return `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`;
  }
  function exBody(id) {
    const e = EX[id], t = exT(id);
    return `<div class="figbox">${fig(id)}<span class="muted small">${h(u('fig_note'))}</span></div>
      <a class="vid" href="${h(videoUrl(id))}" target="_blank" rel="noopener">▶ ${h(u('video'))}</a>
      <p class="muted">${h(t.target)}</p>
      <div><span class="label">${h(u('cues'))}</span><ol class="cues">${t.cues.map(c => `<li>${h(c)}</li>`).join('')}</ol></div>
      <div><span class="label">${h(u('mistakes'))}</span><ul class="dots">${t.mistakes.map(c => `<li>${h(c)}</li>`).join('')}</ul></div>
      ${e.alt.length ? `<div><span class="label">${h(u('alts'))}</span><div class="chips" style="margin-top:4px">${e.alt.map(a => `<button class="chip" data-act="exinfo" data-ex="${a}">${h(exName(a))}</button>`).join('')}</div></div>` : ''}
      ${e.rest ? `<p class="muted small">${h(u('rest_info', e.rest, e.load === 'kg' ? e.inc : 0))}</p>` : ''}`;
  }
  function exCards() {
    const q = exQuery.trim().toLowerCase();
    const ids = Object.keys(EX).filter(id => (!exFilter || EX[id].m === exFilter) && (!q || exName(id).toLowerCase().includes(q) || exT(id).target.toLowerCase().includes(q)));
    return ids.length ? ids.map(id => `<details class="x"><summary><span class="thumb" style="width:44px;height:44px">${fig(id)}</span>${h(exName(id))} <span class="tag gray">${h(T().muscles[EX[id].m])}</span></summary><div class="body">${exBody(id)}</div></details>`).join('') : `<p class="muted">${h(u('no_ex'))}</p>`;
  }

  // ---------- 식단 ----------
  const lastBody = () => (S.body.length ? S.body[S.body.length - 1].kg : '');
  function foodDefaults() {
    const p = S.profile || {};
    return Object.assign({ sex: 'm', age: '', height: '', weight: lastBody() || '', act: '1.55', goal: p.goal === 'cut' ? 'cut' : p.goal === 'muscle' ? 'bulk' : 'keep' }, S.food || {});
  }
  function vFood() {
    const f = foodDefaults(), r = L.nutrition({ ...f, age: +f.age, height: +f.height, weight: +f.weight });
    const sel = (name, opts, v) => `<select data-food="${name}">${opts.map(([k, n]) => `<option value="${k}" ${String(v) === String(k) ? 'selected' : ''}>${h(n)}</option>`).join('')}</select>`;
    let out = `<section class="card"><h2>${h(u('food_t'))}</h2>
      <div class="form">
        <label>${h(u('sex'))}${sel('sex', [['m', u('male')], ['f', u('female')]], f.sex)}</label>
        <label>${h(u('age'))}<input data-food="age" type="number" inputmode="numeric" value="${h(f.age)}" placeholder="${h(u('age_ph'))}"></label>
        <label>${h(u('height'))}<input data-food="height" type="number" inputmode="decimal" value="${h(f.height)}"></label>
        <label>${h(u('weight'))}<input data-food="weight" type="number" inputmode="decimal" value="${h(f.weight)}"></label>
        <label class="full">${h(u('act'))}${sel('act', Object.keys(L.ACT).map(k => [k, T().act[k]]), f.act)}</label>
        <label class="full">${h(u('goal'))}${sel('goal', ['cut', 'keep', 'bulk'].map(k => [k, T().goals[k]]), f.goal)}</label>
      </div></section>`;
    if (r) {
      const pk = r.p * 4, fk = r.f * 9, ck = r.c * 4, tot = pk + fk + ck || 1, mp = Math.round(r.p / 4), mc = Math.round(r.c / 4);
      out += `<section class="card hero"><span class="muted small">${h(u('daily_target'))}</span>
        <div class="row" style="align-items:baseline"><b class="num" style="font-size:32px">${fmtN(r.kcal)}</b><span>kcal</span></div>
        <div class="stats"><div class="stat"><b>${r.p}g</b><span>${h(u('protein'))}</span></div><div class="stat"><b>${r.c}g</b><span>${h(u('carbs'))}</span></div><div class="stat"><b>${r.f}g</b><span>${h(u('fat'))}</span></div></div>
        <div class="macro"><i style="width:${pk / tot * 100}%;background:#FF7A45"></i><i style="width:${ck / tot * 100}%;background:#F2B84B"></i><i style="width:${fk / tot * 100}%;background:#8FB8DE"></i></div>
        <p class="muted small">${h(u('food_meta', fmtN(r.bmr), fmtN(r.tdee), r.water))}</p></section>
        <section class="card"><h3>${h(u('per_meal_t'))}</h3><p><b>${h(u('per_meal', mp, mc, Math.round(r.f / 4)))}</b></p>
        <p class="muted small">${h(u('per_meal_eq', mp, Math.round(mp / 0.31 / 10) * 10, Math.max(1, Math.round(mp / 6)), mc, Math.round(mc / 0.31 / 10) * 10))}</p></section>`;
    } else out += `<p class="muted small" style="text-align:center">${h(u('food_empty'))}</p>`;
    const FD = window.WKFOOD, goalKey = T().menus[f.goal] ? f.goal : 'keep', m = T().menus[goalKey];
    out += `<section class="card"><h3>${h(u('plate_t'))}</h3>
        <div class="plate-wrap">${FD.plate()}<ul class="plate-leg"><li><i style="background:#DDEFD6"></i>${h(u('plate_veg'))}</li><li><i style="background:#FBE0D3"></i>${h(u('plate_pro'))}</li><li><i style="background:#FBEFC9"></i>${h(u('plate_carb'))}</li></ul></div>
        <p class="muted small">${h(u('plate_note'))}</p></section>
      <section class="card"><h3>${h(u('hand_t'))}</h3><div class="hands">${u('hand_list').map((t, i) => `<div class="hand"><div class="row"><span class="he">${['🖐', '✊', '🤲', '👍'][i]}</span>${FD.icon(['chicken', 'rice', 'salad', 'nuts'][i], 36)}</div><span class="small">${h(t)}</span></div>`).join('')}</div></section>`;
    out += `<section class="card"><div><h3>${h(m.title)}</h3><p class="muted small">${h(m.kcal)} — ${h(u('menu_adjust'))}</p></div>
      <div class="meals">${m.meals.map(([a, b], i) => `<div class="meal"><div class="row between"><b class="small">${h(a)}</b><span class="icons">${(FD.MENU_ICONS[goalKey][i] || []).map(k => FD.icon(k, 34)).join('')}</span></div><p class="small">${h(b)}</p></div>`).join('')}</div></section>
      <section class="card"><h3>${h(u('foods_t'))}</h3><table class="t"><tr><th>${h(u('col_food'))}</th><th class="r">${h(u('protein'))}</th><th class="r">kcal</th></tr>
      ${FOODS.map(([p, k], i) => `<tr><td><span class="row">${window.WKFOOD.icon(window.WKFOOD.FOOD_ICONS[i], 30)}${h(T().foods[i])}</span></td><td class="r">${p}g</td><td class="r">${k}</td></tr>`).join('')}</table><p class="muted small">${h(u('approx'))}</p></section>
      <details class="x" open><summary>${h(u('diet_rules'))}</summary><div class="body"><ul class="dots">${T().dietTips.map(t => `<li>${h(t)}</li>`).join('')}</ul></div></details>
      <p class="muted small">${h(u('diet_warn'))}</p>`;
    return out;
  }

  // ---------- 기록 ----------
  function vLog() {
    const month = todayY().slice(0, 7);
    let out = `<div class="stats"><div class="stat"><b>${S.logs.length}</b><span>${h(u('stat_total'))}</span></div><div class="stat"><b>${new Set(S.logs.filter(l => l.date.startsWith(month)).map(l => l.date)).size}</b><span>${h(u('stat_month'))}</span></div><div class="stat"><b>${fmtN(S.logs.reduce((a, l) => a + L.volume(l), 0))}</b><span>${h(u('s_vol'))}</span></div></div>`;
    const days = new Set(S.logs.map(l => l.date)), t = todayY();
    let cal = '<div class="cal">' + [1, 2, 3, 4, 5, 6, 7].map(d => `<div class="h">${h(wd(d))}</div>`).join('');
    const first = L.addDays(L.mondayOf(now()), -28);
    for (let i = 0; i < 35; i++) { const d = L.addDays(first, i), y = L.ymd(d); cal += `<div class="c ${days.has(y) ? 'on' : ''} ${y === t ? 't' : ''}">${y > t ? '' : d.getDate()}</div>`; }
    out += `<section class="card"><h3>${h(u('last5'))}</h3>${cal}</div></section>`;
    const bw = S.body.slice(-30);
    let spark = '';
    if (bw.length >= 2) {
      const ks = bw.map(b => b.kg), lo = Math.min(...ks) - 0.5, hi = Math.max(...ks) + 0.5, W = 300, H = 70;
      const pts = ks.map((k, i) => `${(i / (ks.length - 1) * W).toFixed(1)},${(H - (k - lo) / (hi - lo) * H).toFixed(1)}`).join(' ');
      const diff = ks[ks.length - 1] - ks[0];
      spark = `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:70px" preserveAspectRatio="none"><polyline points="${pts}" fill="none" stroke="var(--accent)" stroke-width="2.5" vector-effect="non-scaling-stroke"/></svg>
        <p class="small muted">${h(u('bw_since', bw[0].date, `${diff > 0 ? '+' : ''}${diff.toFixed(1)}`, bw.length))}</p>`;
    }
    out += `<section class="card"><h3>${h(u('bw_t'))}</h3><div class="row"><input id="bwin" type="number" inputmode="decimal" step="0.1" placeholder="${h(lastBody() || u('bw_ph'))}" style="flex:1"><button class="btn small" data-act="bw">${h(u('bw_save'))}</button></div>${spark}
      <p class="muted small">${h(u('bw_tip'))}</p></section>`;
    const b = L.bests(S.logs), ids = Object.keys(b).filter(id => EX[id] && EX[id].load === 'kg').sort((x, y) => b[y].v - b[x].v);
    if (ids.length) out += `<section class="card"><h3>${h(u('best_t'))}</h3><table class="t"><tr><th>${h(u('col_ex'))}</th><th class="r">${h(u('col_best'))}</th><th class="r">${h(u('col_1rm'))}</th></tr>
      ${ids.map(id => `<tr><td>${h(exName(id))}</td><td class="r">${L.fmtKg(b[id].w)}×${b[id].r}</td><td class="r">${Math.round(b[id].v)}kg</td></tr>`).join('')}</table>
      <p class="muted small">${h(u('rm_note'))}</p></section>`;
    out += `<h3 style="margin-top:4px">${h(u('history'))}</h3>`;
    if (!S.logs.length) out += `<p class="muted">${h(u('no_logs'))}</p>`;
    for (const l of S.logs.slice().reverse().slice(0, 60)) {
      const ses = progById(l.prog) && sesT(l.prog, l.key);
      out += `<details class="x"><summary><span class="num small muted">${h(l.date.slice(5))}</span> ${h(ses ? ses.name : u('workout'))} <span class="muted small" style="font-weight:400">${l.min}${h(u('u_min'))}</span></summary><div class="body">
        <table class="t">${l.items.filter(e => EX[e.ex] && e.sets.some(s => s.ok)).map(e => `<tr><td>${h(exName(e.ex))}</td><td class="r">${e.sets.filter(s => s.ok).map(s => setTxt(EX[e.ex], s)).join(', ')}</td></tr>`).join('')}</table>
        ${L.volume(l) ? `<p class="muted small">${h(u('total_vol', fmtN(L.volume(l))))}</p>` : ''}
        <button class="btn danger small" data-act="dellog" data-id="${h(l.id)}">${h(u(delArm === l.id ? 'del_confirm' : 'del_log'))}</button></div></details>`;
    }
    return out;
  }
  const setTxt = (ex, s) => (ex.load === 'kg' ? `${L.fmtKg(s.w)}×${s.r}` : ex.load === 'bw' ? (+s.w ? `+${L.fmtKg(s.w)}kg×${s.r}` : `${s.r}${u('u_reps')}`) : `${s.r}${repsUnit(ex)}`);

  // ---------- 운동 진행 ----------
  function startWorkout(progId, key) {
    const p = progById(progId), ses = p.sessions[key];
    const deload = progId === S.prog && L.isDeload(p, L.weekNo(S.start, now()));
    S.cur = { date: todayY(), prog: progId, key, started: Date.now(), deload, items: ses.items.map(it => {
      const ex = EX[it.ex], sg = L.suggest(ex, it, S.logs);
      const n = ex.load === 'cardio' ? 1 : deload ? Math.max(1, Math.ceil(it.sets / 2)) : it.sets;
      const r = ex.load === 'cardio' ? L.parseReps(it.reps).lo : sg.r;
      return { ex: it.ex, plan: it, hint: sg, sets: Array.from({ length: n }, () => ({ w: sg.w, r, ok: false })) };
    }) };
    save(); render();
  }
  function renderLayer() {
    const c = S.cur;
    if (!c || !layerOpen) { $('#layer').innerHTML = ''; document.body.style.overflow = ''; return; }
    document.body.style.overflow = 'hidden';
    const all = c.items.flatMap(it => it.sets), dn = all.filter(x => x.ok).length;
    $('#layer').innerHTML = `<div class="layer"><div class="wrap">
      <div class="wk-head"><button class="icon-btn" data-act="hide" aria-label="${h(u('close'))}">‹</button><div class="grow"><h2>${h(sesT(c.prog, c.key).name)}</h2><span class="muted small">${dn}/${all.length} ${h(u('s_sets'))}</span></div><span class="clock" id="elapsed"></span><button class="btn small" data-act="finish">${h(u('finish'))}</button></div>
      <div class="wkbar"><i style="width:${all.length ? dn / all.length * 100 : 0}%"></i></div>
      ${c.deload ? `<p class="hint"><b>${h(u('deload_b'))}</b> — ${h(u('deload_short'))}</p>` : ''}
      ${c.items.map((it, i) => itemCard(it, i)).join('')}
      <button class="btn block" data-act="finish">${h(u('finish_long'))}</button>
      <button class="link" data-act="cancel" style="color:var(--muted);font-weight:500">${h(u(cancelArm ? 'cancel_confirm' : 'cancel'))}</button>
    </div></div>`;
    tickClock(); clearInterval(clockT); clockT = setInterval(tickClock, 1000);
  }
  let clockT = null;
  function tickClock() {
    const el = document.getElementById('elapsed');
    if (!S.cur || !el) { clearInterval(clockT); clockT = null; return; }
    const sec = Math.floor((Date.now() - S.cur.started) / 1000);
    el.textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
  }
  function itemCard(it, i) {
    const ex = EX[it.ex], kg = ex.load === 'kg' || ex.load === 'bw';
    const hint = it.hint && it.hint.last ? `<p class="hint">${h(u('last_time', it.hint.last + (ex.load === 'kg' ? '' : repsUnit(ex))))}${it.hint.up ? ` → <span class="up">${h(u('try_up', L.fmtKg(it.hint.w)))}</span>` : ''}</p>` : '';
    const note = it.plan.note ? noteT(S.cur.prog, S.cur.key, it.ex) : '';
    const unitCol = ex.load === 'time' ? 'col_sec' : ex.load === 'cardio' ? 'col_min' : 'col_reps';
    const prev = (L.lastOf(it.ex, S.logs) || {}).sets || [];
    return `<section class="card">
      <div class="row"><button class="thumb" data-act="exinfo" data-ex="${it.ex}" aria-label="${h(exName(it.ex))}">${fig(it.ex)}</button><div class="grow"><button class="link" style="color:inherit;text-align:left" data-act="exinfo" data-ex="${it.ex}"><h3>${h(exName(it.ex))} <span class="muted small" style="font-weight:400">ⓘ</span></h3></button><span class="tag gray">${planTxt(it.plan, S.cur.deload)}</span></div></div>
      ${hint}${note ? `<p class="muted small">${h(note)}</p>` : ''}
      <div class="set-h ${kg ? '' : 'nokg'}"><span>${h(u('col_set'))}</span><span>${h(u('col_prev'))}</span>${kg ? `<span>${h(u(ex.load === 'bw' ? 'col_addkg' : 'col_kg'))}</span>` : ''}<span>${h(u(unitCol))}</span><span></span></div>
      ${it.sets.map((s, j) => `<div class="set ${kg ? '' : 'nokg'} ${s.ok ? 'done' : ''}"><span class="i">${j + 1}</span><span class="pv">${prev[j] ? h(setTxt(ex, prev[j])) : '—'}</span>
        ${kg ? `<input type="number" inputmode="decimal" step="0.5" data-in="w" data-i="${i}" data-j="${j}" value="${h(s.w)}" placeholder="${ex.load === 'bw' ? '0' : 'kg'}">` : ''}
        <input type="number" inputmode="numeric" data-in="r" data-i="${i}" data-j="${j}" value="${h(s.r)}">
        <button class="ok" data-act="setok" data-i="${i}" data-j="${j}" aria-label="${h(u('set_done', j + 1))}">✓</button></div>`).join('')}
      ${ex.load !== 'cardio' ? `<div class="row"><button class="link small" data-act="addset" data-i="${i}">${h(u('add_set'))}</button>${it.sets.length > 1 ? `<button class="link small" style="color:var(--muted)" data-act="delset" data-i="${i}">${h(u('del_set'))}</button>` : ''}</div>` : ''}
    </section>`;
  }

  // 휴식 타이머
  let restEnd = 0, timerT = null;
  function startRest(sec) {
    if (!sec) return;
    restEnd = Date.now() + sec * 1000; tickRest();
    clearInterval(timerT); timerT = setInterval(tickRest, 250);
  }
  function tickRest() {
    const left = Math.ceil((restEnd - Date.now()) / 1000);
    if (left <= 0) {
      clearInterval(timerT); timerT = null;
      if (restEnd) { try { navigator.vibrate && navigator.vibrate([200, 100, 200]); } catch {} beep(); }
      restEnd = 0;
      $('#timer').innerHTML = `<div class="timer end"><div class="in"><b>GO</b><span class="grow">${h(u('rest_end'))}</span></div></div>`;
      setTimeout(() => { if (!restEnd) $('#timer').innerHTML = ''; }, 3000);
      return;
    }
    $('#timer').innerHTML = `<div class="timer"><div class="in"><b>${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}</b><span class="grow small">${h(u('rest_lbl'))}</span><button data-act="rest+">${h(u('rest_plus'))}</button><button data-act="restskip">${h(u('skip'))}</button></div></div>`;
  }
  let ac = null;
  const unlockAudio = () => { try { if (!ac) { const C = window.AudioContext || window.webkitAudioContext; if (C) ac = new C(); } } catch {} };
  function beep() { try { if (!ac) return; const o = ac.createOscillator(), g = ac.createGain(); o.frequency.value = 880; o.connect(g); g.connect(ac.destination); g.gain.setValueAtTime(.2, ac.currentTime); o.start(); o.stop(ac.currentTime + .35); } catch {} }
  function stopRest() { clearInterval(timerT); timerT = null; restEnd = 0; $('#timer').innerHTML = ''; }

  function finishWorkout() {
    const c = S.cur;
    const items = c.items.map(it => ({ ex: it.ex, sets: it.sets.map(s => ({ w: s.w === '' ? 0 : +s.w, r: +s.r || 0, ok: !!s.ok })) }));
    const n = items.reduce((a, e) => a + e.sets.filter(s => s.ok).length, 0);
    if (!n) { sheet(`<h2>${h(u('no_sets_t'))}</h2><p class="muted">${h(u('no_sets_b'))}</p><button class="btn block" data-act="closesheet">${h(u('keep_going'))}</button>`); return; }
    const before = L.bests(S.logs);
    const log = { id: Date.now().toString(36), date: c.date, prog: c.prog, key: c.key, min: Math.max(1, Math.round((Date.now() - c.started) / 60000)), items };
    S.logs.push(log); S.cur = null; layerOpen = true; stopRest(); save();
    const after = L.bests(S.logs);
    const prs = Object.keys(after).filter(id => EX[id] && EX[id].load === 'kg' && after[id].date === log.date && (!before[id] || after[id].v > before[id].v + 0.01));
    render();
    sheet(`<div class="big">✓</div><h2 style="text-align:center">${h(u('great'))}</h2>
      <div class="stats"><div class="stat"><b>${log.min}</b><span>${h(u('s_min'))}</span></div><div class="stat"><b>${n}</b><span>${h(u('s_sets'))}</span></div><div class="stat"><b>${fmtN(L.volume(log))}</b><span>${h(u('s_vol'))}</span></div></div>
      ${prs.length ? `<div class="card"><h3>${h(u('new_pr'))}</h3>${prs.map(id => `<p>${h(exName(id))} — ${L.fmtKg(after[id].w)}kg × ${after[id].r}</p>`).join('')}</div>` : ''}
      ${nextTxt(log) ? `<div class="card"><span class="muted small">${h(u('next_up'))}</span><h2>${h(nextTxt(log))}</h2></div>` : ''}
      <p class="muted small">${h(u('post_tip'))}</p>
      <button class="btn block" data-act="closesheet">${h(u('ok'))}</button>`);
  }

  // 다음 운동: 내일부터 7일 안에 프로그램이 정한 첫 세션
  function nextTxt(log) {
    const p = prog(); if (!p || log.prog !== p.id) return '';
    for (let d = 1; d <= 7; d++) { const day = L.addDays(now(), d), k = L.sessionKeyFor(p, S.logs, day); if (k) return `${wd(L.weekday(day))} · ${sesT(p.id, k).name}`; }
    return '';
  }

  // ---------- 시트 ----------
  function sheet(html) { $('#sheet').innerHTML = `<div class="sheet-bg" data-act="sheetbg"><div class="sheet" role="dialog">${html}</div></div>`; }
  const closeSheet = () => { $('#sheet').innerHTML = ''; };
  const langChips = () => `<div class="chips">${LANGS.map(l => `<button class="chip ${S.lang === l ? 'on' : ''}" data-act="lang" data-l="${l}">${h(window.WKT[l] ? window.WKT[l].langName : l)}</button>`).join('')}</div>`;

  function onboard(step = 0) {
    ob = ob || Object.assign({ name: '', exp: null, days: null, goal: null }, S.profile || {});
    const q = [
      ['q_exp', 'exp', u('exp_opts').map((n, i) => [i, n])],
      ['q_days', 'days', u('days_opts').map((n, i) => [[3, 4, 5][i], n])],
      ['q_goal', 'goal', Object.entries(u('goal_opts'))],
    ];
    if (step < 3) {
      const [t, k, opts] = q[step];
      sheet(`${step === 0 ? langChips() : ''}<span class="label">${h(u('diag_step', step + 1))}</span><h2>${h(u(t))}</h2>
        ${step === 0 ? `<input id="obname" placeholder="${h(u('name_ph'))}" value="${h(ob.name)}" maxlength="20">` : ''}
        <div class="opts">${opts.map(([v, n]) => `<button class="opt ${ob[k] === v ? 'on' : ''}" data-act="obpick" data-k="${k}" data-v="${v}" data-step="${step}">${h(n)}</button>`).join('')}</div>
        ${step ? `<button class="link" data-act="obback" data-step="${step}" style="color:var(--muted)">${h(u('prev'))}</button>` : ''}`);
      return;
    }
    S.profile = { ...(S.profile || {}), ...ob }; save();
    const rec = recommend(S.profile), pt = progT(rec);
    sheet(`<span class="label">${h(u('diag_result'))}</span><h2>${h(u('rec_is', pt.name))}</h2><p class="muted">${h(pt.who)}</p><p class="small">${h(pt.desc)}</p>
      <button class="btn block" data-act="startprog" data-id="${rec}">${h(u('start_with'))}</button><button class="btn ghost block" data-act="tab" data-k="prog">${h(u('see_other'))}</button>`);
    ob = null;
  }
  let obStep = 0;

  function pickSheet() {
    const p = prog();
    sheet(`<h2>${h(u('pick_t'))}</h2><p class="muted small">${h(progT(p.id).name)}</p><div class="opts">${Object.entries(p.sessions).map(([k, s]) => `<button class="opt" data-act="gopick" data-key="${k}">${h(sesT(p.id, k).name)} <span class="muted small">· ${h(u('about_min', s.min))}</span></button>`).join('')}</div>`);
  }

  function menuSheet() {
    const me = window.ME || {};
    sheet(`<h2>${h(u('settings'))}</h2>${me.name ? `<p class="muted small">${h(me.name)} · ${h(me.phone)}${me.is_owner ? ` · ${h(u('tag_owner'))}` : me.is_admin ? ` · ${h(u('tag_mgr'))}` : ''}</p>` : ''}
      ${isAdmin() ? `<button class="btn block" data-act="invmake">🎟️ ${h(u('inv_t'))}</button>` : ''}
      ${isAdmin() ? `<button class="btn block" data-act="members">👥 ${h(u('admin_t'))}${window.PENDING ? ` (${h(u('admin_pending'))} ${window.PENDING})` : ''}</button>` : ''}
      <span class="label">${h(u('lang'))}</span>${langChips()}<div class="opts">
      <button class="opt" data-act="onboard">${h(u('rediag_full'))}</button>
      <button class="opt" data-act="export">${h(u('export'))}</button>
      <label class="opt" style="cursor:pointer">${h(u('import'))}<input type="file" id="importf" accept="application/json,.json" hidden></label>
      <button class="opt" data-act="wipe" style="color:var(--err)">${h(u(wipeArm ? 'wipe_confirm' : 'wipe'))}</button>
      ${me.id ? `<button class="opt" data-act="logout">${h(u('logout'))}</button>` : ''}</div>
      <p class="muted small">${h(u('storage_note'))}</p>
      <button class="btn ghost block" data-act="closesheet">${h(u('close'))}</button>`);
  }
  let sheetKind = null;

  // ---------- 회원 관리 (매니저·대표) ----------
  const isAdmin = () => !!(window.ME && window.ME.is_admin);
  let memArm = null;
  async function membersSheet() {
    sheetKind = 'members';
    let d;
    let inv = [];
    try {
      const [r, ri] = await Promise.all([window.HH.api('admin/members'), window.HH.api('admin/invites')]);
      if (!r.ok) throw 0; d = await r.json(); if (ri.ok) inv = (await ri.json()).invites;
    } catch { toast(u('err_net')); return; }
    window.PENDING = d.pending.length;
    const me = window.ME;
    const row = (m, pending) => {
      const tags = m.is_owner ? `<span class="tag">${h(u('tag_owner'))}</span>` : m.is_admin ? `<span class="tag ok">${h(u('tag_mgr'))}</span>` : '';
      const canDel = !m.is_owner && m.id !== me.id && (!m.is_admin || me.is_owner);
      const btns = pending
        ? `<button class="btn small" data-act="mapprove" data-id="${m.id}">${h(u('approve'))}</button><button class="btn ghost small" data-act="mdel" data-id="${m.id}">${h(u(memArm === m.id ? 'confirm_again' : 'reject'))}</button>`
        : `${me.is_owner && !m.is_owner ? `<button class="btn ghost small" data-act="madmin" data-id="${m.id}" data-on="${m.is_admin ? 0 : 1}">${h(u(m.is_admin ? 'unmake_mgr' : 'make_mgr'))}</button>` : ''}${canDel ? `<button class="btn danger small" data-act="mdel" data-id="${m.id}">${h(u(memArm === m.id ? 'confirm_again' : 'remove'))}</button>` : ''}`;
      return `<div class="card" style="padding:12px;gap:6px"><div class="row between"><div class="grow"><b>${h(m.name)}</b> ${tags}<div class="muted small num">${h(m.phone)} · ${h((m.created_at || '').slice(0, 10))}</div>${pending && m.invited ? `<div class="small" style="color:var(--accent)">🎟️ ${h(u('inv_from', m.invited))}</div>` : ''}</div></div>${btns ? `<div class="row" style="flex-wrap:wrap">${btns}</div>` : ''}</div>`;
    };
    const link = c => `${location.origin}${location.pathname}?invite=${encodeURIComponent(c)}`;
    sheet(`<div class="row between"><h2>👥 ${h(u('admin_t'))}</h2><button class="btn ghost small" data-act="closesheet">${h(u('close'))}</button></div>
      <section class="card" style="gap:8px"><h3>🎟️ ${h(u('inv_t'))}</h3><p class="muted small">${h(u('inv_note'))}</p>
        <div class="row"><input id="invnote" maxlength="40" placeholder="${h(u('inv_ph'))}" class="grow"><button class="btn small" data-act="invmake">${h(u('inv_make'))}</button></div>
        ${newInvite ? `<div class="hint" style="display:flex;flex-direction:column;gap:6px"><b>${h(u('inv_ready'))}</b><input id="invlink" readonly value="${h(link(newInvite))}"><div class="row"><button class="btn small grow" data-act="invshare" data-c="${h(newInvite)}">${h(u('inv_share'))}</button><button class="btn ghost small grow" data-act="invcopy" data-c="${h(newInvite)}">${h(u('inv_copy'))}</button></div></div>` : ''}
        ${inv.length ? inv.map(i => `<div class="row" style="border-top:1px solid var(--line);padding-top:6px"><div class="grow small"><b>${h(i.note || '—')}</b><div class="muted">${h(u('inv_until', i.expires_at.slice(5, 10).replace('-', '/')))} · ${h(i.by_name || '')}</div></div><button class="btn ghost small" data-act="invcopy" data-c="${h(i.code)}">${h(u('inv_copy'))}</button><button class="link small" style="color:var(--muted)" data-act="invdel" data-c="${h(i.code)}">${h(u('inv_cancel'))}</button></div>`).join('') : `<p class="muted small">${h(u('inv_none'))}</p>`}
      </section>
      <span class="label">${h(u('admin_pending'))} (${d.pending.length})</span>
      ${d.pending.length ? d.pending.map(m => row(m, true)).join('') : `<p class="muted small">${h(u('admin_none'))}</p>`}
      <span class="label">${h(u('members_n', d.members.length))}</span>
      ${d.members.map(m => row(m, false)).join('')}`);
    if (tab === 'today') render();
  }
  let newInvite = null;
  const inviteLink = c => `${location.origin}${location.pathname}?invite=${encodeURIComponent(c)}`;
  async function copyInvite(c) {
    const url = inviteLink(c);
    try { await navigator.clipboard.writeText(url); toast(u('inv_copied')); }
    catch { const el = document.getElementById('invlink'); if (el) { el.value = url; el.select(); } toast(u('inv_select')); }
  }
  async function shareInvite(c) {
    const url = inviteLink(c);
    if (navigator.share) { try { await navigator.share({ title: u('app'), text: u('inv_msg'), url }); return; } catch (e) { if (e && e.name === 'AbortError') return; } }
    copyInvite(c);
  }
  async function memberAction(path, body, method) {
    try {
      const r = await fetch(`api/admin/members/${path}`, { method: method || 'POST', headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin' });
      if (!r.ok) throw 0;
      return true;
    } catch { toast(u('err_net')); return false; }
  } // 언어를 바꿀 때 열려 있던 시트를 새 언어로 다시 그리기 위해

  // ---------- 이벤트 ----------
  document.addEventListener('click', e => {
    unlockAudio();
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const a = el.dataset.act, d = el.dataset;
    if (a === 'sheetbg') { if (e.target === el) closeSheet(); return; }
    if (a !== 'dellog') delArm = null;
    if (a !== 'cancel') cancelArm = false;
    switch (a) {
      case 'tab': tab = d.k; closeSheet(); window.scrollTo(0, 0); render(); break;
      case 'lang': {
        const nm = $('#obname'); if (nm && ob) ob.name = nm.value.trim().slice(0, 20);
        S.lang = d.l; save(); render();
        if (sheetKind === 'menu') menuSheet(); else if (sheetKind === 'onboard') onboard(obStep); else if (sheetKind === 'members') membersSheet();
        break;
      }
      case 'menu': wipeArm = false; sheetKind = 'menu'; menuSheet(); break;
      case 'onboard': ob = null; sheetKind = 'onboard'; obStep = 0; onboard(0); break;
      case 'obpick': {
        const nm = $('#obname'); if (nm) ob.name = nm.value.trim().slice(0, 20);
        ob[d.k] = d.k === 'goal' ? d.v : +d.v; obStep = +d.step + 1; onboard(obStep); if (obStep >= 3) sheetKind = null; break;
      }
      case 'obback': obStep = +d.step - 1; onboard(obStep); break;
      case 'startprog': S.prog = d.id; S.start = L.ymd(L.mondayOf(now())); save(); closeSheet(); tab = 'today'; openProg = null; render(); toast(u('started', progT(d.id).name)); break;
      case 'pcat': progCat = d.c; openProg = null; render(); break;
      case 'openprog': openProg = openProg === d.id ? null : d.id; render(); break;
      case 'seg': learnSeg = d.k; render(); break;
      case 'exf': exFilter = d.m; render(); break;
      case 'exinfo': sheetKind = null; sheet(`<h2>${h(exName(d.ex))}</h2><span class="tag gray" style="align-self:flex-start">${h(T().muscles[EX[d.ex].m])}</span>${exBody(d.ex)}<button class="btn ghost block" data-act="closesheet">${h(u('close'))}</button>`); break;
      case 'closesheet': closeSheet(); break;
      case 'members': memArm = null; newInvite = null; membersSheet(); break;
      case 'invmake': {
        const note = (document.getElementById('invnote') || {}).value || '';
        fetch('api/admin/invites', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ note }), credentials: 'same-origin' })
          .then(r => (r.ok ? r.json() : Promise.reject())).then(x => { newInvite = x.code; membersSheet(); }).catch(() => toast(u('err_net')));
        break;
      }
      case 'invcopy': copyInvite(d.c); break;
      case 'invshare': shareInvite(d.c); break;
      case 'invdel': fetch(`api/admin/invites/${encodeURIComponent(d.c)}`, { method: 'DELETE', credentials: 'same-origin' }).then(() => { if (newInvite === d.c) newInvite = null; membersSheet(); }); break;
      case 'mapprove': memberAction(`${d.id}/approve`).then(ok => { if (ok) { toast(u('approved_toast')); membersSheet(); } }); break;
      case 'madmin': memberAction(`${d.id}/admin`, { on: d.on === '1' }).then(ok => ok && membersSheet()); break;
      case 'mdel':
        if (memArm !== +d.id) { memArm = +d.id; membersSheet(); }
        else { memArm = null; memberAction(`${d.id}`, null, 'DELETE').then(ok => { if (ok) { toast(u('removed_toast')); membersSheet(); } }); }
        break;
      case 'logout': window.HH.logout(); break;
      case 'go': layerOpen = true; startWorkout(S.prog, d.key); break;
      case 'pick': sheetKind = null; pickSheet(); break;
      case 'gopick': closeSheet(); layerOpen = true; startWorkout(S.prog, d.key); break;
      case 'resume': layerOpen = true; renderLayer(); break;
      case 'hide': layerOpen = false; render(); break;
      case 'setok': {
        const it = S.cur.items[+d.i], s = it.sets[+d.j];
        s.ok = !s.ok; save(); renderLayer();
        if (s.ok) {
          const ex = EX[it.ex], heavy = L.parseReps(it.plan.reps).hi <= 6 && ex.c;
          const last = it.sets.every(x => x.ok) && S.cur.items.indexOf(it) === S.cur.items.length - 1;
          if (!last) startRest(it.plan.rest != null ? it.plan.rest : heavy ? Math.max(ex.rest, 150) : ex.rest);
        }
        break;
      }
      case 'addset': { const it = S.cur.items[+d.i], l = it.sets[it.sets.length - 1]; it.sets.push({ w: l.w, r: l.r, ok: false }); save(); renderLayer(); break; }
      case 'delset': { const it = S.cur.items[+d.i]; if (it.sets.length > 1) it.sets.pop(); save(); renderLayer(); break; }
      case 'rest+': restEnd += 15000; tickRest(); break;
      case 'restskip': stopRest(); break;
      case 'finish': finishWorkout(); break;
      case 'cancel': if (!cancelArm) { cancelArm = true; renderLayer(); } else { cancelArm = false; S.cur = null; stopRest(); save(); render(); } break;
      case 'bw': {
        const v = parseFloat($('#bwin').value);
        if (!(v > 20 && v < 300)) { toast(u('bw_bad')); break; }
        const t = todayY(); S.body = S.body.filter(b => b.date !== t); S.body.push({ date: t, kg: Math.round(v * 10) / 10 }); save(); render(); toast(u('saved')); break;
      }
      case 'dellog':
        if (delArm !== d.id) { delArm = d.id; render(); const x = document.querySelector(`[data-act=dellog][data-id="${d.id}"]`); if (x && x.closest('details')) x.closest('details').open = true; }
        else { S.logs = S.logs.filter(l => l.id !== d.id); delArm = null; save(); render(); toast(u('deleted')); }
        break;
      case 'export': {
        const blob = new Blob([JSON.stringify(S, null, 1)], { type: 'application/json' });
        const url = URL.createObjectURL(blob), x = document.createElement('a');
        x.href = url; x.download = `my-workout-${todayY()}.json`; document.body.appendChild(x); x.click(); x.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000); break;
      }
      case 'wipe':
        if (!wipeArm) { wipeArm = true; menuSheet(); }
        else { const lang = S.lang; S = blank(); S.lang = lang; save(); wipeArm = false; closeSheet(); stopRest(); tab = 'today'; render(); toast(u('wiped')); }
        break;
    }
  });

  document.addEventListener('input', e => {
    const t = e.target;
    if (t.dataset.in && S.cur) { S.cur.items[+t.dataset.i].sets[+t.dataset.j][t.dataset.in] = t.value; save(); return; }
    if (t.id === 'exq') { exQuery = t.value; const box = $('#exlist'); if (box) box.innerHTML = exCards(); }
  });
  document.addEventListener('change', e => {
    const t = e.target;
    if (t.dataset.food) { S.food = foodDefaults(); S.food[t.dataset.food] = t.value; save(); const y = window.scrollY; render(); window.scrollTo(0, y); return; }
    if (t.id === 'importf' && t.files[0]) {
      t.files[0].text().then(txt => {
        const d = JSON.parse(txt);
        if (!d || !Array.isArray(d.logs)) throw new Error('bad');
        S = Object.assign(blank(), d); if (!LANGS.includes(S.lang)) S.lang = guessLang();
        save(); closeSheet(); render(); toast(u('imported', S.logs.length));
      }).catch(() => toast(u('bad_file')));
    }
  });

  // ---------- 휴대폰 「뒤로」 (2026-12-19 대표: "뒤로 한 번은 메인화면, 두 번은 앱에서 나가기") ----------
  //   브라우저 기록은 늘 [메인] 또는 [메인, 다른 화면] 두 칸. 메인 = 「오늘」 탭, 열린 창(시트·운동 중 화면) 없음.
  //   뒤로 → 시트 닫고 운동 화면은 접어 두고(운동은 계속, 「이어서」로 다시 열림) 「오늘」 탭.
  let navInit = false, navSkip = 0;
  const navIsMain = () => tab === 'today' && (!$('#sheet').innerHTML || !S.profile) && !(S.cur && layerOpen);
  function navRecord() {
    try {
      const main = navIsMain(), cur = history.state && history.state.nv;
      if (!navInit || !cur) { history.replaceState({ nv: 'main' }, ''); if (!main) history.pushState({ nv: 'sub' }, ''); navInit = true; return; }
      if (main && cur === 'sub') { navSkip++; history.back(); }
      else if (!main && cur === 'main') history.pushState({ nv: 'sub' }, '');
    } catch (e) { /* 기록 불가 — 무시 */ }
  }
  let navT = null;
  const navSync = () => { clearTimeout(navT); navT = setTimeout(navRecord, 0); };
  new MutationObserver(navSync).observe($('#sheet'), { childList: true });
  new MutationObserver(navSync).observe($('#layer'), { childList: true });
  new MutationObserver(navSync).observe($('#tabs'), { childList: true });
  window.addEventListener('popstate', e => {
    if (navSkip > 0) { navSkip--; return; }
    if (e.state && e.state.nv === 'sub') { navSkip++; history.back(); return; }
    if (navIsMain()) return;
    if (S.profile) closeSheet();
    if (S.cur) layerOpen = false;
    tab = 'today'; window.scrollTo(0, 0); render();
  });

  render();
  if (!S.profile) { sheetKind = 'onboard'; onboard(0); }
  window.HH.onPending = n => { if (typeof n === 'number' && n !== window.PENDING) { window.PENDING = n; if (tab === 'today') render(); } };
})();
