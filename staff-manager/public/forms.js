// 📝 체크리스트 줄 안 기록 칸 + 📞 회사 연락 주간 화면 (2026-12-24, 서버 forms.js). 이름은 frm* (전역 충돌 방지)
const frmL = (ko, mn) => LANG === 'mn' ? mn : ko;
const frmDraft = {};   // '줄id|칸' → 적다 만 값 (다시 그려도 안 지워지게)
const FRM_PART = { ball: ['볼', 'Бөмбөг'], net: ['네트', 'Тор'], goal: ['골대', 'Хаалга'], score: ['점수판', 'Онооны самбар'] };
const FRM_ST = { ok: ['정상', 'Хэвийн'], fixed: ['수리함', 'Зассан'], broken: ['고장', 'Эвдэрсэн'] };
const frmDay = s => s ? String(s).slice(5).replace('-', '/') : '';
function frmErr(code) {
  return {
    company_required: frmL('회사명을 적어 주세요', 'Компанийн нэр бичнэ үү'), phone_required: frmL('전화번호를 적어 주세요', 'Утасны дугаар бичнэ үү'),
    reply_required: frmL('답변을 적어 주세요 (예: 부재중)', 'Хариуг бичнэ үү (ж: утсаа аваагүй)'), duplicate: frmL('오늘 이미 적은 회사입니다', 'Энэ компанийг өнөөдөр бичсэн байна'),
    past_locked: frmL('오늘 것만 고칠 수 있습니다', 'Зөвхөн өнөөдрийнхийг засна'), bad_date: frmL('날짜를 확인해 주세요', 'Огноогоо шалгана уу'),
  }[code] || frmL('저장하지 못했습니다', 'Хадгалж чадсангүй');
}
async function frmSend(method, path, body) {
  const r = await api(path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) }).catch(() => null);
  if (r && r.ok) return null;
  return frmErr(r ? (await r.json().catch(() => ({}))).error : '');
}
// 회사 한 곳: 보기 (edit 이면 고치기·성사 버튼)
function frmContact(c, edit, today) {
  const line = [c.person, c.phone].filter(Boolean).map(escapeHtml).join(' · ');
  return `<div class="rw"><b>${escapeHtml(c.company)}</b>${c.won_date ? ` <span class="pbad ok">🤝 ${frmL('성사', 'Тохирсон')} ${frmDay(c.won_date)}</span>` : ''} <span class="m">${frmDay(c.cdate)}${c.name ? ' · ' + escapeHtml(c.name) : ''}</span>
    <div>${line}</div><div>💬 ${escapeHtml(c.reply || '')}</div>${c.next_date ? `<div class="m">📅 ${frmL('다음 연락', 'Дараа холбогдох')}: ${frmDay(c.next_date)}</div>` : ''}` +
    (edit ? `<button data-frmed="${c.id}">✎ ${frmL('고치기', 'Засах')}</button><button data-frmwon="${c.id}" data-on="${c.won_date ? 0 : 1}">🤝 ${c.won_date ? frmL('성사 취소', 'Тохирсныг болих') : frmL('성사', 'Тохирсон')}</button>` +
      (c.cdate === today ? `<button data-frmdel="${c.id}">× ${frmL('지우기', 'Устгах')}</button>` : '') : '') + `<div data-frmbox="${c.id}"></div></div>`;
}
function frmContactInputs(key, c) {
  const v = k => escapeHtml(String(frmDraft[`${key}|${k}`] ?? (c && c[k]) ?? ''));
  const i = (k, ph, a = '') => `<input data-frmk="${key}|${k}" data-f="${k}" value="${v(k)}" placeholder="${ph}" aria-label="${ph}" ${a}>`;
  return i('company', frmL('회사명', 'Компанийн нэр'), 'maxlength="100"') +
    `<div class="g2">${i('person', frmL('담당자', 'Хариуцсан хүн'), 'maxlength="60"')}${i('phone', frmL('전화', 'Утас'), 'inputmode="tel" maxlength="40"')}</div>` +
    `<textarea data-frmk="${key}|reply" data-f="reply" rows="2" maxlength="500" placeholder="${frmL('답변', 'Хариу')}">${v('reply')}</textarea>` +
    `<label class="m" style="display:block;margin-top:6px">${frmL('다음 연락일 (없으면 비움)', 'Дараа холбогдох өдөр (байхгүй бол хоосон)')}${i('next_date', '', 'type="date"')}</label>`;
}
function frmHtml(id, d) {
  if (d.kind === 'contact') {
    const n = d.rows.length;
    const old = (title, list, open) => list.length ? `<details${open ? ' open' : ''} style="margin-top:8px"><summary>${title} (${list.length})</summary>${list.map(c => frmContact(c, true, d.today)).join('')}</details>` : '';
    return `<b>📞 ${frmL('오늘 연락', 'Өнөөдөр холбогдсон')} ${n}/${d.need}</b>${n >= d.need ? ' ✅' : ''}` + d.rows.map(c => frmContact(c, d.edit, d.today)).join('') +
      (d.edit ? `<div class="rw">${frmContactInputs('n' + id)}<button class="save" data-frmadd="${id}">➕ ${frmL('회사 추가', 'Компани нэмэх')}</button></div>` : '') + `<div class="m" data-frmmsg></div>` +
      (d.edit ? old('📅 ' + frmL('다시 연락할 곳', 'Дахин холбогдох'), d.due, true) + old(frmL('지난 연락', 'Өмнөх холбоо'), d.past) : '');
  }
  const x = d.data || {}, dis = d.edit ? '' : 'disabled';
  const val = (k, s) => String(frmDraft[`${id}|${k}`] ?? s ?? '');
  let h;
  if (d.kind === 'sales') {
    const col = (k, title) => `<div><b>${title}</b>${[0, 1, 2, 3, 4].map(i => `<input data-frmk="${id}|${k}.${i}" maxlength="80" ${dis} placeholder="${i + 1}" aria-label="${title} ${i + 1}" value="${escapeHtml(val(`${k}.${i}`, (x[k] || [])[i]))}">`).join('')}</div>`;
    h = `<div class="g2">${col('top', '⬆ ' + frmL('많이 팔린 5개', 'Их зарагдсан 5'))}${col('bottom', '⬇ ' + frmL('적게 팔린 5개', 'Бага зарагдсан 5'))}</div>`;
  } else {
    h = `<div class="g2">${Object.keys(FRM_PART).map(k => { const cur = val(k, x[k]); return `<label>${frmL(...FRM_PART[k])}<select data-frmk="${id}|${k}" ${dis}><option value="">${frmL('선택', 'Сонгох')}</option>${Object.keys(FRM_ST).map(s => `<option value="${s}"${s === cur ? ' selected' : ''}>${frmL(...FRM_ST[s])}</option>`).join('')}</select></label>`; }).join('')}</div>` +
      `<textarea data-frmk="${id}|note" rows="2" maxlength="500" ${dis} placeholder="${frmL('수리한 것·고장 내용', 'Зассан болон эвдэрсэн зүйл')}">${escapeHtml(val('note', x.note))}</textarea>` +
      (Object.keys(FRM_PART).some(k => x[k] === 'broken') && !d.photos ? `<div class="pbad warn" style="margin-top:6px">${frmL('고장은 아래에서 사진을 올려야 완료됩니다', 'Эвдрэлийн зургийг доор оруулж байж дуусна')}</div>` : '');
  }
  return h + (d.edit ? `<button class="save" data-frmsave="${id}">💾 ${frmL('저장', 'Хадгалах')}</button>` : '') + `<div class="m" data-frmmsg></div>`;
}
async function frmFill(root) {
  await Promise.all([...root.querySelectorAll('[data-frm]')].map(async box => {
    const id = box.dataset.frm, r = await api('/forms/' + id).catch(() => null);
    if (!r || !r.ok) { box.textContent = frmL('불러오지 못했습니다', 'Ачаалж чадсангүй'); return; }
    const d = await r.json();
    box.innerHTML = frmHtml(id, d);
    frmBind(box, id, d);
  }));
}
function frmBind(box, id, d) {
  const keep = el => el.querySelectorAll('[data-frmk]').forEach(i => { i.oninput = i.onchange = () => { frmDraft[i.dataset.frmk] = i.value; }; });
  const clear = p => { for (const k of Object.keys(frmDraft)) if (k.startsWith(p + '|')) delete frmDraft[k]; };
  const act = async (b, method, path, body, done) => {
    b.disabled = true;
    const err = await frmSend(method, path, body);
    b.disabled = false;
    if (err) { const m = box.querySelector('[data-frmmsg]'); m.textContent = '❌ ' + err; m.style.color = '#F87171'; m.scrollIntoView({ block: 'center' }); return; }
    if (done) done();
    flashSaved(); render();
  };
  const read = el => { const o = {}; el.querySelectorAll('[data-f]').forEach(i => { o[i.dataset.f] = i.value; }); return o; };
  keep(box);
  const add = box.querySelector('[data-frmadd]');
  if (add) add.onclick = () => act(add, 'POST', '/contacts', read(add.parentElement), () => clear('n' + id));
  const save = box.querySelector('[data-frmsave]');
  if (save) save.onclick = () => {
    const v = k => box.querySelector(`[data-frmk="${id}|${k}"]`).value;
    const body = d.kind === 'sales' ? { top: [0, 1, 2, 3, 4].map(i => v('top.' + i)), bottom: [0, 1, 2, 3, 4].map(i => v('bottom.' + i)) }
      : { ball: v('ball'), net: v('net'), goal: v('goal'), score: v('score'), note: v('note') };
    act(save, 'PUT', '/forms/' + id, body, () => clear(id));
  };
  box.querySelectorAll('[data-frmwon]').forEach(b => b.onclick = () => act(b, 'PATCH', '/contacts/' + b.dataset.frmwon, { won: b.dataset.on === '1' }));
  box.querySelectorAll('[data-frmdel]').forEach(b => b.onclick = () => {   // 두 번 눌러야 지운다
    if (b.dataset.arm !== '1') { b.dataset.arm = '1'; b.textContent = frmL('지울까요?', 'Устгах уу?'); setTimeout(() => { if (b.isConnected) { b.dataset.arm = ''; b.textContent = '× ' + frmL('지우기', 'Устгах'); } }, 3000); return; }
    act(b, 'DELETE', '/contacts/' + b.dataset.frmdel);
  });
  box.querySelectorAll('[data-frmed]').forEach(b => b.onclick = () => {
    const c = [...d.rows, ...d.due, ...d.past].find(x => x.id === Number(b.dataset.frmed)), slot = box.querySelector(`[data-frmbox="${c.id}"]`);
    if (slot.innerHTML) { slot.innerHTML = ''; return; }
    slot.innerHTML = frmContactInputs('c' + c.id, c) + `<button class="save">💾 ${frmL('저장', 'Хадгалах')}</button>`;
    keep(slot);
    const s = slot.querySelector('.save');
    s.onclick = () => act(s, 'PATCH', '/contacts/' + c.id, read(slot), () => clear('c' + c.id));
  });
}

// 📞 회사 연락 — 미가(탭), 대표·센터 매니저(더보기). 보기만
function callsHtml(d) {
  const range = `${frmDay(d.week)} ~ ${frmDay(d.to)}`;
  return `<div class="daybar"><button data-calls="-7">‹</button><b>${range}</b><button data-calls="7"${d.week >= d.current ? ' disabled style="opacity:.3"' : ''}>›</button></div>
    <div class="card" data-notr><h3>📞 ${frmL('주간 회사 연락', '7 хоногийн компани холбоо')}</h3><div class="callsN"><div><b>${d.contacts}</b>${frmL('연락 수', 'Холбогдсон')}</div><div><b>${d.won}</b>${frmL('성사 건수', 'Тохирсон')}</div></div>
    <div class="m" style="margin-top:8px">${frmL(`목표: 평일 하루 ${d.need}곳`, `Зорилт: ажлын өдөр бүр ${d.need} газар`)}</div></div>
    <div class="card"><h3>${frmL('회사별 기록', 'Компаниар')}</h3><div class="frm" style="border:0;background:none;padding:0">${d.rows.map(c => frmContact(c, false)).join('') || `<div class="m">${frmL('이 주에는 기록이 없습니다', 'Энэ 7 хоногт бүртгэл алга')}</div>`}</div></div>`;
}
async function renderCalls() {
  const el = document.querySelector('#content'), r = await api('/contacts' + (state.callsWeek ? '?week=' + state.callsWeek : '')).catch(() => null);
  if (state.period !== 'calls') return;
  if (!r || !r.ok) { el.innerHTML = `<div class="empty">${frmL('불러오지 못했습니다', 'Ачаалж чадсангүй')}</div>`; return; }
  const d = await r.json();
  el.innerHTML = callsHtml(d);
  el.querySelectorAll('[data-calls]').forEach(b => b.onclick = () => {
    state.callsWeek = new Date(Date.parse(d.week + 'T00:00:00Z') + Number(b.dataset.calls) * 86400000).toISOString().slice(0, 10);
    renderCalls();
  });
}
