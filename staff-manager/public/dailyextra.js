// 🧾 부가세 · 🕘 직원 근태·추가 근무 — 일일보고 탭 (서버 dailyextra.js, 2026-12-23)
//   매니저는 적고 대표는 보기만. 적다 만 값은 dxDraft 에 남겨 화면이 다시 그려져도 안 지워진다.
const DX_T = {
  ko: { vat: '부가세', vatIn: '오늘 부가세 금액 (₮)', att: '직원 근태 · 추가 근무', mgr: '매니저', pick: '근태 선택', work: '출근', late: '지각', absent: '결근', off: '휴무',
    ot: '추가 근무 (시간)', reason: '이유', none: '아직 안 적음', month: '이번 달', monthSum: '이번 달 합계', hour: '시간', times: '회', save: '저장', saved: '저장 완료',
    photo: '📷 사진 추가', full: '사진은 최대 5장까지입니다', del: '이 사진을 지울까요?', up: '올리는 중…', badNum: '숫자를 확인해 주세요 (추가 근무는 0~24시간)',
    absentOt: '결근한 직원은 추가 근무를 적을 수 없습니다', locked: '오늘과 어제 것만 적을 수 있습니다', fail: '저장하지 못했습니다. 인터넷을 확인하고 다시 눌러 주세요', loadFail: '부가세·근태를 불러오지 못했습니다', noStaff: '등록된 직원이 없습니다' },
  mn: { vat: 'НӨАТ', vatIn: 'Өнөөдрийн НӨАТ-ын дүн (₮)', att: 'Ажилтны ирц · Илүү цаг', mgr: 'Менежер', pick: 'Ирц сонгох', work: 'Ирсэн', late: 'Хоцорсон', absent: 'Тасалсан', off: 'Амарсан',
    ot: 'Илүү цаг (цагаар)', reason: 'Шалтгаан', none: 'Бөглөөгүй', month: 'Энэ сар', monthSum: 'Энэ сарын нийт', hour: 'цаг', times: 'удаа', save: 'Хадгалах', saved: 'Хадгалсан',
    photo: '📷 Зураг нэмэх', full: 'Хамгийн ихдээ 5 зураг', del: 'Энэ зургийг устгах уу?', up: 'Илгээж байна…', badNum: 'Тоогоо шалгана уу (илүү цаг 0~24)',
    absentOt: 'Тасалсан ажилтанд илүү цаг бичих боломжгүй', locked: 'Зөвхөн өнөөдөр, өчигдрийнхийг бичнэ', fail: 'Хадгалж чадсангүй. Интернэтээ шалгаад дахин дарна уу', loadFail: 'НӨАТ, ирцийг ачаалж чадсангүй', noStaff: 'Бүртгэлтэй ажилтан алга' },
};
const dxT = k => (DX_T[LANG] || DX_T.ko)[k];
const dxDraft = {};   // '날짜|묶음|칸' → 적다 만 값
const dxMsg = {};     // '날짜|묶음|vat/att' → {text, bad}
const DX_IN = 'width:100%;box-sizing:border-box;padding:8px;border:1px solid #2E2E2E;border-radius:8px;font-family:inherit;font-size:16px';
const dxName = site => site === '매니저' ? dxT('mgr') : t(SITE_KEY[site] || 'siteFit');
const dxVal = (key, saved) => key in dxDraft ? dxDraft[key] : (saved ?? '');

function dxPhotos(kind, site, list, edit) {
  if (!edit && !list.length) return '';
  const thumbs = list.map(p => `<span style="position:relative;display:inline-block"><a class="thumb" href="${API}/daily-extra/photo/${p.id}" target="_blank" rel="noopener"><img src="${API}/daily-extra/photo/${p.id}" loading="lazy" alt=""><span>${escapeHtml(p.at)}</span></a>` +
    (edit ? `<button data-dxdel="${p.id}" style="position:absolute;top:-6px;right:-6px;width:24px;height:24px;border-radius:50%;border:0;background:#dc2626;color:#fff;padding:0">×</button>` : '') + '</span>').join('');
  return `<div class="pblock">${edit && list.length < 5 ? `<label class="cam opt">${dxT('photo')}<input class="dxCam" data-kind="${kind}" data-site="${escapeHtml(site)}" data-have="${list.length}" type="file" accept="image/*" multiple hidden></label>` : ''}<div class="thumbs">${thumbs}</div></div>`;
}
function dxSaveRow(kind, site, date) {
  const m = dxMsg[`${date}|${site}|${kind}`];
  return `<button class="save" data-dxsave="${kind}" data-site="${escapeHtml(site)}">💾 ${dxT('save')}</button>` +
    `<div class="hint" data-dxmsg="${kind}" style="color:${m && m.bad ? '#F87171' : '#F0CD75'}">${m ? escapeHtml(m.text) : ''}</div>`;
}
function dxMonth(p) {
  const m = p.month;
  return [m.ot ? `${dxT('ot').replace(/ \(.*/, '')} ${m.ot}${dxT('hour')}` : '', m.late ? `${dxT('late')} ${m.late}${dxT('times')}` : '', m.absent ? `${dxT('absent')} ${m.absent}${dxT('times')}` : ''].filter(Boolean).join(' · ');
}
function dxPerson(p, g, date) {
  const month = dxMonth(p), k = f => `${date}|${g.site}|${p.id}.${f}`;
  const head = `<b>${escapeHtml(p.name)}</b>` + (month ? ` <span class="hint">${dxT('month')}: ${month}</span>` : '');
  if (!g.att.edit || p.gone) {
    const col = { late: '#FBBF24', absent: '#F87171', work: '#86EFAC' }[p.status] || '#A39E93';
    return `<div style="padding:8px 0;border-top:1px solid #2E2E2E">${head}<div><span class="tag" style="color:${col};background:none;padding:0">${p.status ? dxT(p.status) : dxT('none')}</span>` +
      (p.ot ? ` · <span data-notr>+${p.ot}${dxT('hour')}</span>` : '') + `</div>` + (p.reason ? `<div style="white-space:pre-wrap;word-break:break-word">${escapeHtml(p.reason)}</div>` : '') + '</div>';
  }
  const st = dxVal(k('status'), p.status);
  return `<div style="padding:10px 0;border-top:1px solid #2E2E2E">${head}<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:6px">` +
    `<select data-dxk="${escapeHtml(k('status'))}" aria-label="${dxT('pick')}" style="${DX_IN}"><option value="">${dxT('pick')}</option>${['work', 'late', 'absent', 'off'].map(s => `<option value="${s}"${s === st ? ' selected' : ''}>${dxT(s)}</option>`).join('')}</select>` +
    `<input data-dxk="${escapeHtml(k('ot'))}" inputmode="decimal" placeholder="${dxT('ot')}" aria-label="${dxT('ot')}" value="${escapeHtml(String(dxVal(k('ot'), p.ot)))}" style="${DX_IN}">` +
    `<input data-dxk="${escapeHtml(k('reason'))}" maxlength="300" placeholder="${dxT('reason')}" aria-label="${dxT('reason')}" value="${escapeHtml(dxVal(k('reason'), p.reason))}" style="${DX_IN};grid-column:1/-1"></div></div>`;
}
function dxCards(d) {
  return d.groups.map(g => {
    const k = `${d.date}|${g.site}|vat.amount`;
    const vat = g.vat ? `<div class="card rep" data-dxcard><h3>🧾 ${dxT('vat')} — ${dxName(g.site)}</h3>` +
      (g.vat.edit ? `<label>${dxT('vatIn')}<input data-dxk="${escapeHtml(k)}" inputmode="numeric" value="${escapeHtml(k in dxDraft ? dxDraft[k] : fmtNum(g.vat.amount))}" style="${DX_IN}"></label>` + dxSaveRow('vat', g.site, d.date)
        : `<div style="font-size:18px"><b>${g.vat.amount == null ? dxT('none') : money(g.vat.amount)}</b></div>`) +
      `<div class="hint">${dxT('monthSum')}: <b>${money(g.vat.month)}</b></div>` + dxPhotos('vat', g.site, g.vat.photos, g.vat.edit) + '</div>' : '';
    const att = `<div class="card rep" data-dxcard><h3>🕘 ${dxT('att')} — ${dxName(g.site)}</h3>` +
      (g.att.people.length ? g.att.people.map(p => dxPerson(p, g, d.date)).join('') + (g.att.edit ? dxSaveRow('att', g.site, d.date) : '') : `<div class="hint">${dxT('noStaff')}</div>`) +
      dxPhotos('att', g.site, g.att.photos, g.att.edit) + '</div>';
    return vat + att;
  }).join('');
}
async function dxHtml(date) {
  let inner = `<div class="hint">${dxT('loadFail')}</div>`;
  try {
    const r = await api(`/daily-extra?date=${date}`);
    if (r.status === 403) return '';
    if (r.ok) inner = dxCards(await r.json());
  } catch (e) { /* 인터넷 끊김 — 일일보고는 그대로 보인다 */ }
  return `<div id="dxBox">${inner}</div>`;
}
// 이 칸들만 다시 그린다 — 전체 render() 는 아래 일일보고에 쓰던 글을 지운다
async function dxRefresh(root, date) {
  const box = root.querySelector('#dxBox');
  if (!box) return;
  const h = await dxHtml(date);
  if (!box.isConnected) return;
  box.outerHTML = h;
  dxBind(root, date);
}
function dxErr(status, code) {
  return dxT(code === 'absent_ot' ? 'absentOt' : code === 'past_locked' ? 'locked' : status === 400 && code === 'bad_number' ? 'badNum' : 'fail');
}
async function dxSend(method, path, body) {
  try {
    const r = await api(path, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
    return r.ok ? null : dxErr(r.status, (await r.json().catch(() => ({}))).error);
  } catch (e) { return dxT('fail'); }
}
function dxBind(root, date) {
  const box = root.querySelector('#dxBox');
  if (!box) return;
  box.querySelectorAll('[data-dxk]').forEach(i => { i.oninput = i.onchange = () => { dxDraft[i.dataset.dxk] = i.value; }; });
  box.querySelectorAll('[data-dxsave]').forEach(b => b.onclick = async () => {
    const kind = b.dataset.dxsave, site = b.dataset.site, sent = {};
    b.closest('[data-dxcard]').querySelectorAll('[data-dxk]').forEach(i => { sent[i.dataset.dxk] = i.value; });
    const body = { site, date };
    if (kind === 'vat') body.amount = sent[`${date}|${site}|vat.amount`];
    else {
      const rows = {};
      for (const [k, v] of Object.entries(sent)) { const [id, f] = k.split('|')[2].split('.'); (rows[id] = rows[id] || { staff_id: Number(id) })[f] = v; }
      body.rows = Object.values(rows);
    }
    b.disabled = true;
    const err = await dxSend('PUT', `/daily-extra/${kind}`, body);
    b.disabled = false;
    const key = `${date}|${site}|${kind}`;
    if (err) {
      const m = b.nextElementSibling; m.textContent = err; m.style.color = '#F87171';
      return;
    }
    for (const k of Object.keys(sent)) if (dxDraft[k] === sent[k]) delete dxDraft[k];   // 저장하는 사이 더 적은 것은 남긴다
    dxMsg[key] = { text: `✅ ${dxT('saved')} ${nowHM()}` };
    await dxRefresh(root, date);
    delete dxMsg[key];
  });
  box.querySelectorAll('.dxCam').forEach(inp => inp.onchange = async () => {
    const { kind, site } = inp.dataset, files = Array.from(inp.files || []), room = 5 - Number(inp.dataset.have);
    const label = inp.closest('label'), key = `${date}|${site}|${kind}`;
    if (!files.length) return;
    label.firstChild.textContent = dxT('up'); inp.disabled = true;
    let err = files.length > room ? dxT('full') : null;
    for (const f of files.slice(0, room)) {
      try { err = await dxSend('POST', '/daily-extra/photo', { kind, site, date, data: await stampPhoto(f, state.name || '') }) || err; }
      catch (e) { err = dxT('fail'); }
    }
    dxMsg[key] = err ? { text: err, bad: true } : { text: `✅ ${dxT('saved')} ${nowHM()}` };
    await dxRefresh(root, date);
    delete dxMsg[key];
  });
  box.querySelectorAll('[data-dxdel]').forEach(b => b.onclick = async () => {
    if (window.confirm && !window.confirm(dxT('del'))) return;
    if (!await dxSend('DELETE', `/daily-extra/photo/${b.dataset.dxdel}`)) dxRefresh(root, date);
  });
}
