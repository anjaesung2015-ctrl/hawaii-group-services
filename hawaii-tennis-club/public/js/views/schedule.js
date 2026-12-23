// 일정 — 관리자가 등록하고 회원은 참석/불참/미정을 고른다.
import { api, esc, toast, openModal, today, origText, origHtml, errText, $$ } from '../ui.js';
import { t, fmtDate, kindLabel } from '../i18n.js';
import { weekdaysFromText, nextDateFor } from '../weekdays.js';

const KINDS = ['regular', 'court', 'event', 'tournament'];

// 월례대회는 노란색 — 종류를 Club Night 로 적었어도 제목에 대회 말이 있으면 대회 색으로 (2026-11-12 사장님). 홈 작은 캘린더가 쓴다
const TOURNEY = /월례대회|대회|tournament|тэмцээн|temtseen/i;
export const calKind = (e) => (e.kind === 'court' ? 'court' : e.kind === 'tournament' || TOURNEY.test(`${e.title || ''} ${e.title_tr || ''}`) ? 'tournament' : e.kind);

// 참석 규칙 안내 — 홈·일정 맨 위에 늘 보인다 (2026-12-23 사장님). 규칙 자체는 서버 lib/rsvp-rule.js
const RULE_START = '2026-12-30';
export const ruleBanner = () => `
  <div class="rule-banner">
    <b>⚠️ 참석 변경은 이틀 전까지 가능합니다. 노쇼 벌금 10,000₮</b>
    <span>Ирцийн хариугаа 2 хоногийн өмнөх өдрийг дуустал өөрчилж болно. Ирнэ гээд ирээгүй бол торгууль 10,000₮</span>
    ${today() <= RULE_START ? '<small>12/30 모임부터 적용 · 12/30-ны уулзалтаас эхэлнэ</small>' : ''}
  </div>`;

export async function renderSchedule(el, state) {
  // 캘린더는 홈 화면에만 (2026-11-16 사장님 "스케줄의 캘린더는 없애줘")
  const seg = state.scheduleSeg === 'past' ? 'past' : 'up';
  const segs = `
    <div class="seg">
      <button data-seg="up" class="${seg === 'up' ? 'on' : ''}">${esc(t('upcomingTab'))}</button>
      <button data-seg="past" class="${seg === 'past' ? 'on' : ''}">${esc(t('pastTab'))}</button>
    </div>`;
  const bindSeg = () => $$('[data-seg]', el).forEach(b => b.onclick = () => {
    state.scheduleSeg = b.dataset.seg;
    renderSchedule(el, state);
  });

  const past = seg === 'past';
  const list = await api(`/events?lang=en${past ? '&past=1' : ''}`);

  el.innerHTML = `
    ${ruleBanner()}
    ${segs}
    ${state.me.role === 'admin' ? `<div class="fab-row"><button class="btn btn-primary" style="width:100%" data-new>+ ${esc(t('newEvent'))}</button></div>` : ''}
    <div data-list>${list.length ? list.map(e => eventCard(e, { rsvp: !past })).join('') : `<div class="empty">${esc(t('noEvents'))}</div>`}</div>`;

  bindSeg();
  const addBtn = el.querySelector('[data-new]');
  if (addBtn) addBtn.onclick = () => eventForm(null, state, () => renderSchedule(el, state));
  bindEventCards(el, state, () => renderSchedule(el, state));
}

// 일정 카드 한 장 — 홈 화면도 이걸 쓴다
// 장소가 있으면 📍장소, 없으면 코트 수
const placeOf = (e) => e.location ? `📍 ${esc(e.location)}` : esc(t('courtsN', { n: e.courts }));

export function eventCard(e, { rsvp = true } = {}) {
  const [Y, M, D] = e.event_date.split('-').map(Number);
  const d = D;
  const dowIdx = new Date(Date.UTC(Y, M - 1, D)).getUTCDay();
  const isToday = e.event_date === today();
  const court = e.kind === 'court';        // 코트 예약·상황 — 참석 숫자·버튼 없이 보기만
  const kindPill = e.kind === 'tournament' ? 'gold' : (e.kind === 'event' ? 'solid' : (court ? 'court' : ''));
  return `
    <div class="card tap" data-event="${e.id}">
      <div class="card-row">
        <div class="date-chip${isToday ? ' today' : ''}">
          <b>${d}</b><span>${esc(t('dow')[dowIdx])}</span>
        </div>
        <div style="flex:1;min-width:0">
          <h3>${esc(origText(e, 'title').text)}</h3>
          <div class="meta">${e.start_time}–${e.end_time} · ${placeOf(e)}</div>
        </div>
        <span class="pill ${kindPill}">${esc(kindLabel(e.kind))}</span>
      </div>
      ${e.memo ? `<div class="memo">${esc(origText(e, 'memo').text)}</div>${origHtml(origText(e, 'memo').orig)}` : ''}
      ${court ? '' : `<div class="counts">
        <span>${esc(t('yes'))} <b>${e.counts.yes}</b></span>
        <span>${esc(t('maybe'))} <b>${e.counts.maybe}</b></span>
        <span>${esc(t('no'))} <b>${e.counts.no}</b></span>
      </div>`}
      ${rsvp && !court ? rsvpRow(e) : ''}
    </div>`;
}

// 마감 뒤: 이미 답했으면 잠그고, 아직이면 한 번은 누를 수 있다 (data-late → 참석 누를 때 되묻기)
function rsvpRow(e) {
  const shut = e.rsvp_locked && !!e.my_answer;
  const note = !e.rsvp_rule ? '' : shut ? `🔒 ${t('rsvpClosed')}` : e.rsvp_locked ? t('rsvpLast') : t('rsvpUntil', { date: fmtDate(e.rsvp_deadline) });
  return `
  <div class="rsvp${shut ? ' shut' : ''}" data-rsvp="${e.id}"${e.rsvp_locked && !shut ? ' data-late' : ''}>
    ${['yes', 'maybe', 'no'].map(a =>
      `<button type="button" class="${a}${e.my_answer === a ? ' on' : ''}" data-answer="${a}"${shut ? ' disabled' : ''}>${esc(t(a))}</button>`).join('')}
  </div>
  ${note ? `<div class="rsvp-note">${esc(note)}</div>` : ''}`;
}

// 참석 버튼 하나를 저장한다. 되묻기에서 그만두면 false
async function sendAnswer(id, b) {
  if (b.dataset.answer === 'yes' && 'late' in b.closest('[data-rsvp]').dataset && !confirm(t('rsvpLateConfirm'))) return false;
  await api(`/events/${id}/rsvp`, { method: 'PUT', body: { answer: b.dataset.answer } });
  return true;
}

// 카드 탭 → 상세, 참석 버튼 탭 → 바로 저장
export function bindEventCards(el, state, refresh) {
  $$('[data-rsvp] button', el).forEach(b => b.onclick = async (ev) => {
    ev.stopPropagation();
    const id = b.closest('[data-rsvp]').dataset.rsvp;
    try {
      if (!await sendAnswer(id, b)) return;
      toast(t('saved'));
      refresh();
    } catch (e) { toast(errText(e), true); }
  });
  $$('[data-event]', el).forEach(c => c.onclick = () => openEvent(c.dataset.event, state, refresh));
  // 운영진은 카드에서 바로 수정 (상세 창 맨 아래까지 안 내려가도 되게 — 2026-11-23 사장님)
  if (state.me.role === 'admin' || state.me.is_owner) {
    $$('[data-event]', el).forEach(c => {
      const row = c.querySelector('.card-row');
      if (!row || row.querySelector('[data-ev-edit]')) return;
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'ev-edit'; b.dataset.evEdit = '1';
      b.textContent = '✏️ ' + t('edit');
      b.onclick = async (ev) => {
        ev.stopPropagation();
        try { eventForm(await api(`/events/${c.dataset.event}?lang=en`), state, refresh); }
        catch (err) { toast(t('failed'), true); }
      };
      row.appendChild(b);
    });
  }
}

// 상세 — 참석 명단까지
export async function openEvent(id, state, refresh) {
  const e = await api(`/events/${id}?lang=en`);
  const staff = (state.me.role === 'admin' || !!state.me.is_owner) && e.rsvp_rule;
  const group = (key) => {
    const people = e.roster[key];
    if (!people.length) return '';
    // 운영진 — 이름마다 답 바꾸기(마감 뒤에도), 시작한 뒤 참석자에게는 No-show 버튼
    if (staff) return `<div class="roster-group"><div>${esc(t(key))} · ${people.length}</div>
      ${people.map(p => `<div class="roster-row"><b>${esc(p.name)}</b>
        ${key === 'yes' && (e.started || p.no_show) ? `<button type="button" class="btn btn-sm${p.no_show ? ' btn-danger' : ''}" data-noshow="${p.id}" data-on="${p.no_show ? 1 : ''}" data-name="${esc(p.name)}"${p.no_show === 'paid' ? ' disabled' : ''}>${esc(t(p.no_show === 'paid' ? 'noShowPaid' : p.no_show ? 'noShowOn' : 'noShow'))}</button>` : ''}
        <select data-change="${p.id}" aria-label="${esc(p.name)}"${p.no_show ? ' disabled' : ''}>${['yes', 'maybe', 'no'].map(a => `<option value="${a}"${a === key ? ' selected' : ''}>${esc(t(a))}</option>`).join('')}</select>
      </div>`).join('')}</div>`;
    return `<div class="roster-group"><div>${esc(t(key))} · ${people.length}</div>
      <div class="names">${people.map(p => `<span class="name-chip">${esc(p.name)}</span>`).join('')}</div></div>`;
  };
  const any = e.roster.yes.length + e.roster.maybe.length + e.roster.no.length;

  const m = openModal({
    title: origText(e, 'title').text,
    fields: [],
    extra: `
      <div class="meta" style="margin:-6px 2px 10px">
        ${esc(fmtDate(e.event_date))} · ${e.start_time}–${e.end_time} · ${placeOf(e)}
        · <span class="pill ${e.kind === 'tournament' ? 'gold' : e.kind === 'court' ? 'court' : ''}">${esc(kindLabel(e.kind))}</span>
      </div>
      ${e.memo ? `<div class="memo" style="margin-bottom:8px">${esc(origText(e, 'memo').text)}</div>${origHtml(origText(e, 'memo').orig)}` : ''}
      ${e.kind === 'court' ? '' : `${rsvpRow(e)}
      <div class="roster">${any ? ['yes', 'maybe', 'no'].map(group).join('') : `<div class="empty">${esc(t('noAnswerYet'))}</div>`}</div>`}
      ${state.me.role === 'admin' ? `<button type="button" class="btn btn-sm btn-primary" style="margin-top:14px" data-edit>✏️ ${esc(t('editEvent'))}</button>` : ''}`,
    saveLabel: t('close'),
    onSave: () => { m.close(); refresh(); },
  });

  $$('[data-rsvp] button', m.form).forEach(b => b.onclick = async () => {
    try {
      if (!await sendAnswer(id, b)) return;
      m.close();
      toast(t('saved'));
      refresh();
    } catch (err) { toast(errText(err), true); }
  });
  // 운영진 명단 — 바꾼 뒤 창을 새로 그린다
  const redo = async (fn) => {
    try { await fn(); toast(t('saved')); refresh(); } catch (err) { toast(errText(err), true); }
    openEvent(id, state, refresh);
  };
  $$('[data-change]', m.form).forEach(s => s.onchange = () =>
    redo(() => api(`/events/${id}/rsvp/${s.dataset.change}`, { method: 'PUT', body: { answer: s.value } })));
  $$('[data-noshow]', m.form).forEach(b => b.onclick = () => {
    const on = !b.dataset.on;
    if (!confirm(t(on ? 'noShowConfirm' : 'noShowUndo', { name: b.dataset.name }))) return;
    redo(() => api(`/events/${id}/no-show/${b.dataset.noshow}`, { method: 'PUT', body: { on } }));
  });
  const edit = m.form.querySelector('[data-edit]');
  if (edit) edit.onclick = () => { m.close(); eventForm(e, state, refresh); };
}

// 반복 등록 칸 — 새로 만들 때만 보인다 (요일 고르기 + 기간 + 몇 개 만들어질지 미리보기)
function repeatBlock() {
  const days = t('dow').map((d, i) =>
    `<button type="button" class="rep-day" data-day="${i}">${esc(d)}</button>`).join('');
  return `
    <div class="rep">
      <label class="rep-head">
        <input type="checkbox" data-rep-on>
        <span>${esc(t('repeat'))}</span>
      </label>
      <div data-rep-body hidden>
        <div class="rep-days">${days}</div>
        <div class="field-row" style="margin-top:8px">
          <label class="field"><span>${esc(t('repeatFrom'))}</span><input type="date" data-rep-from></label>
          <label class="field"><span>${esc(t('repeatTo'))}</span><input type="date" data-rep-to></label>
        </div>
        <div class="hint" data-rep-info></div>
      </div>
      <div class="hint auto-note" data-rep-auto></div>
    </div>`;
}

// 그달 마지막 수요일 — 정기모임 반복 등록 때 그날은 월례대회가 된다 (서버 routes/events.js 와 같은 규칙)
function isLastWed(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay() === 3 && d + 7 > new Date(Date.UTC(y, m, 0)).getUTCDate();
}

// 고른 요일·기간으로 만들어질 날짜를 화면에서 미리 센다 (서버와 같은 규칙)
function repeatDates(from, to, days) {
  if (!from || !to || to < from || !days.length) return [];
  const [fy, fm, fd] = from.split('-').map(Number);
  const [ty, tm, td] = to.split('-').map(Number);
  const end = Date.UTC(ty, tm - 1, td);
  const out = [];
  for (let s = Date.UTC(fy, fm - 1, fd); s <= end && out.length <= 400; s += 86400000) {
    const d = new Date(s);
    if (days.includes(d.getUTCDay())) out.push(d.toISOString().slice(0, 10));
  }
  return out;
}

// 등록 · 수정 (관리자)
export function eventForm(e, state, refresh, preset = {}) {
  const isNew = !e;
  const picked = new Set();
  const m = openModal({
    title: isNew ? t('newEvent') : t('editEvent'),
    fields: [
      { name: 'title', label: t('title'), value: e?.title || '', placeholder: t('title') },
      { name: 'kind', label: t('kind'), type: 'select', value: e?.kind || preset.kind || 'regular',
        options: KINDS.map(k => ({ value: k, label: kindLabel(k) })) },
      { name: 'event_date', label: t('date'), type: 'date', value: e?.event_date || preset.event_date || today() },
      { name: 'start_time', label: t('startTime'), type: 'time', value: e?.start_time || '19:00' },
      { name: 'end_time', label: t('endTime'), type: 'time', value: e?.end_time || '21:00' },
      { name: 'courts', label: t('courts'), type: 'number', value: e?.courts ?? 2, min: 1, max: 20 },
      { name: 'location', label: t('location'), value: e?.location || '', placeholder: t('locationHint') },
      { name: 'memo', label: t('memo'), type: 'textarea', value: e?.memo || '' },
    ],
    extra: isNew ? repeatBlock() : '',
    onDelete: isNew ? null : async () => {
      await api(`/events/${e.id}`, { method: 'DELETE' });
      toast(t('deleted'));
      refresh();
    },
    onSave: async (v) => {
      if (!v.title) return t('required');
      const body = { ...v, courts: Number(v.courts) || 1 };

      // 반복을 켰으면 그 기간의 날짜를 한 번에 만든다 (날짜 칸은 쓰지 않는다)
      const on = m.form.querySelector('[data-rep-on]')?.checked;
      if (isNew && on) {
        const days = [...picked];
        if (!days.length) return t('repeatNoDays');
        const from = m.form.querySelector('[data-rep-from]').value;
        const to = m.form.querySelector('[data-rep-to]').value;
        if (!from || !to || to < from) return t('repeatBadRange');
        const r = await api('/events/bulk', { method: 'POST', body: { ...body, from, to, weekdays: days } });
        toast(r.skipped ? t('bulkDoneSkip', { n: r.count, s: r.skipped }) : t('bulkDone', { n: r.count }));
        refresh();
        return;
      }

      if (isNew) await api('/events', { method: 'POST', body });
      else await api(`/events/${e.id}`, { method: 'PATCH', body });
      toast(t('saved'));
      refresh();
    },
  });

  if (!isNew) return;

  // ---- 반복 칸 동작 ----
  const form = m.form;
  const onBox = form.querySelector('[data-rep-on]');
  const body = form.querySelector('[data-rep-body]');
  const fromEl = form.querySelector('[data-rep-from]');
  const toEl = form.querySelector('[data-rep-to]');
  const info = form.querySelector('[data-rep-info]');
  const dateField = form.querySelector('[name="event_date"]');

  const titleEl = form.querySelector('[name="title"]');
  const autoNote = form.querySelector('[data-rep-auto]');
  let touched = false;                 // 사람이 직접 요일을 건드렸으면 더 이상 자동으로 바꾸지 않는다

  const update = () => {
    const days = [...picked];
    const list = repeatDates(fromEl.value, toEl.value, days);
    const kindEl = form.querySelector('[name="kind"]');
    const monthly = kindEl?.value === 'regular' ? list.filter(isLastWed).length : 0;
    info.textContent = days.length
      ? (list.length ? t('repeatPreview', { n: list.length }) + (monthly ? ' · ' + t('repeatMonthly', { n: monthly }) : '') : t('repeatNone'))
      : t('repeatNoDays');
    // 반복을 켜면 날짜 한 칸은 쓰지 않으므로 흐리게 둔다
    if (dateField) dateField.disabled = onBox.checked;
  };

  form.querySelector('[name="kind"]')?.addEventListener('change', update);

  const paint = () => {
    form.querySelectorAll('[data-day]').forEach(b => {
      b.classList.toggle('on', picked.has(Number(b.dataset.day)));
    });
  };

  // 제목에 '수요일'·'화목'·'лхагва' 같은 말이 있으면 반복 요일을 알아서 집어준다
  const autoFromTitle = () => {
    if (touched) return;
    const days = weekdaysFromText(titleEl.value);
    if (!days.length) {
      if (autoNote) autoNote.textContent = '';
      return;
    }
    picked.clear();
    for (const d of days) picked.add(d);
    paint();

    if (!onBox.checked) {            // 반복을 자동으로 켜 준다
      onBox.checked = true;
      body.hidden = false;
    }
    if (!fromEl.value || !toEl.value) {
      const start = nextDateFor(days[0], dateField?.value || today());
      fromEl.value = start;
      const [y, mo, d] = start.split('-').map(Number);
      toEl.value = new Date(Date.UTC(y, mo - 1, d + 42)).toISOString().slice(0, 10);   // 6주
    }
    // 반복을 끄더라도 날짜가 맞게 바뀌어 있도록
    if (dateField && days.length === 1) dateField.value = nextDateFor(days[0], today());
    if (autoNote) autoNote.textContent = t('repeatAuto', { days: days.map(d => t('dow')[d]).join('·') });
    update();
  };

  titleEl.oninput = autoFromTitle;
  autoFromTitle();                    // 제목이 이미 적혀 있는 경우(복사해 넣었을 때)

  onBox.onchange = () => {
    body.hidden = !onBox.checked;
    if (onBox.checked && !fromEl.value) {
      fromEl.value = dateField?.value || today();
      const [y, mo, d] = fromEl.value.split('-').map(Number);
      toEl.value = new Date(Date.UTC(y, mo - 1, d + 42)).toISOString().slice(0, 10);   // 기본 6주
      // 처음 켤 때는 고른 날짜의 요일을 기본으로 집어준다
      const dow = new Date(Date.UTC(y, mo - 1, d)).getUTCDay();
      picked.add(dow);
      form.querySelector(`[data-day="${dow}"]`)?.classList.add('on');
    }
    update();
  };

  form.querySelectorAll('[data-day]').forEach(b => b.onclick = () => {
    touched = true;                   // 직접 고르기 시작했으면 제목을 더 이상 따라가지 않는다
    if (autoNote) autoNote.textContent = '';
    const d = Number(b.dataset.day);
    if (picked.has(d)) { picked.delete(d); b.classList.remove('on'); }
    else { picked.add(d); b.classList.add('on'); }
    update();
  });
  fromEl.oninput = update;
  toEl.oninput = update;
}
