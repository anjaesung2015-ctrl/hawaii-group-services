// ---- 매니저 「직원 확인」 (2026-12-25 대표: "두 매니저가 직원들 확인할 수 있도록") ----
// 직원마다 한 칸: 출근·퇴근 사진 시각, 사진 몇 장, 안 한 일. 펼치면 사진을 크게 보고 「다시」 또는 「✓ 확인」. 서버 teamcheck.js + /team/today?date=
// 이름은 tck 로 시작. state.tckOff = 0(오늘), -1(어제) …
const tckL = (ko, mn) => (typeof LANG !== 'undefined' && LANG === 'mn') ? mn : ko;
const tckOpen = new Set();   // 펼쳐 둔 직원 (다시 그려도 그대로)
const tckMeOk = row => (row.checks || []).some(c => c.by_id === state.staffId || c.by_id === state.myId);
function tckRow(row, date, today) {
  const l = row.items || [], done = l.filter(i => i.done).length, pics = l.filter(i => (i.photos || []).length);
  const clock = (kind, ko, mn) => { const i = l.find(x => x.tpl_photo === kind); if (!i) return '';
    const p = (i.photos || [])[0]; return `<span style="margin-right:12px;color:${p ? '#6FF6D0' : '#F6966F'}">${p ? '✓' : '✗'} ${tckL(ko, mn)} ${p ? escapeHtml(p.at) : tckL('사진 없음', 'зураггүй')}</span>`; };
  const ok = tckMeOk(row), n = pics.reduce((a, i) => a + i.photos.length, 0);
  const pic = i => `<div style="border-top:1px solid #2E2E2E;padding:8px 0"><div style="display:flex;gap:8px;align-items:flex-start"><div style="flex:1;min-width:0;word-break:break-word">${i.done ? '✓' : '○'} ${escapeHtml((i.tpl_key ? tplText(i) : i.title) || '')}${i.memo ? `<div class="m">${escapeHtml(i.memo)}</div>` : ''}</div>` +
    (today && i.done ? `<button type="button" data-tckredo="${i.id}" style="flex:none;min-height:40px;padding:6px 10px;border-radius:8px;border:1px solid #F6966F;background:none;color:#F6966F">↩ ${tckL('다시', 'Дахин')}</button>` : '') +
    `</div><div class="thumbs" style="margin-top:6px">${photoThumbs(i.photos)}</div></div>`;
  const left = l.filter(i => !i.done && !(i.photos || []).length), plain = l.filter(i => i.done && !(i.photos || []).length);
  const rep = row.rep;   // 그날 일일보고 목록. 매니저는 직원 일일보고를 안 쓰니 undefined → 표시 안 함
  return `<details class="card" data-tck="${row.staff_id}"${tckOpen.has(row.staff_id) ? ' open' : ''}><summary style="cursor:pointer;list-style:none">` +
    `<div style="display:flex;justify-content:space-between;gap:8px"><b style="font-size:17px">${escapeHtml(row.name)} <span class="m">${escapeHtml(row.job || '')}</span></b><b style="color:${ok ? '#6FF6D0' : '#F0CD75'}">${ok ? '✓ ' + tckL('확인함', 'Шалгасан') : tckL('확인 전', 'Шалгаагүй')} ▾</b></div>` +
    `<div style="margin-top:6px;font-size:14px">${clock('open', '출근', 'Ирсэн')}${clock('close', '퇴근', 'Явсан')}</div>` +
    `<div class="m" style="margin-top:4px">${tckL('한 일', 'Хийсэн')} <b>${done}/${l.length}</b> · 📷 ${n}${rep ? ` · 📝 ${rep.length ? tckL('일일보고 냄', 'Тайлан илгээсэн') : tckL('일일보고 없음', 'Тайлан алга')}` : ''}</div></summary>` +
    `<div style="margin-top:8px">${rep && rep.length ? `<b style="color:#F0CD75">📝 ${tckL('일일보고', 'Өдрийн тайлан')}</b>${rep.map(sdrEntryHtml).join('')}` : ''}${pics.map(pic).join('') || `<div class="empty">${tckL('올린 사진이 없습니다', 'Зураг алга')}</div>`}` +
    (left.length ? `<div style="border-top:1px solid #2E2E2E;padding-top:8px"><b style="color:#F6966F">${tckL('안 한 일', 'Хийгээгүй')} ${left.length}</b>${left.map(i => `<div class="m" style="padding:3px 0">○ ${escapeHtml((i.tpl_key ? tplText(i) : i.title) || '')}</div>`).join('')}</div>` : '') +
    (plain.length ? `<div style="border-top:1px solid #2E2E2E;padding-top:8px;margin-top:8px"><b style="color:#6FF6D0">${tckL('사진 없이 한 일', 'Зураггүй хийсэн')} ${plain.length}</b>${plain.map(i => `<div class="m" style="padding:3px 0">✓ ${escapeHtml((i.tpl_key ? tplText(i) : i.title) || '')}${i.memo ? ' · ' + escapeHtml(i.memo) : ''}</div>`).join('')}</div>` : '') +
    ((row.checks || []).length ? `<div class="m" style="margin-top:8px">${row.checks.map(c => `✓ ${escapeHtml(c.name)} ${escapeHtml(c.at)}`).join(' · ')}</div>` : '') +
    `<button type="button" class="save" data-tckok="${row.staff_id}" data-to="${ok ? 0 : 1}" style="width:100%;min-height:46px;margin-top:10px;${ok ? 'background:#262626;color:#A39E93' : 'background:#16a34a;color:#fff'}">${ok ? tckL('확인 취소', 'Болих') : '✓ ' + tckL('사진 다 봤어요', 'Бүгдийг шалгасан')}</button>` +
    `<span class="m tckMsg"></span>` +
    (today ? `<details style="margin-top:10px"><summary class="m" style="cursor:pointer">${tckL('완료 체크 고치기 · 지시 보내기', 'Тэмдэглэгээ засах · даалгавар өгөх')}</summary>${overviewCards([row], true)}</details>` : '') + `</div></details>`;
}
async function tckRender() {
  const el = $('#content'), off = state.tckOff || 0, date = kst(off), today = off === 0;
  const [r, sd] = await Promise.all([api('/team/today?date=' + date).catch(() => null),
    api('/staff-daily?date=' + date).then(x => x.ok ? x.json() : null).catch(() => null)]);   // 직원 일일보고도 같이 (staffdaily.js)
  if (r && r.status === 401) { location.reload(); return; }
  if (state.period !== 'team') return;
  if (!r || !r.ok) { el.innerHTML = `<div class="empty">${t(r ? 'noStaff' : 'svErrNet')}</div>`; return; }
  const reps = new Map(((sd && sd.people) || []).map(p => [p.id, p.entries]));
  const rows = (await r.json()).map(x => ({ ...x, rep: reps.get(x.staff_id) })), okN = rows.filter(tckMeOk).length;
  const noIn = rows.filter(x => (x.items || []).some(i => i.tpl_photo === 'open' && !(i.photos || []).length));
  state.teamMode = true;
  el.innerHTML = `<div class="calbar"><button data-tckmv="-1">‹</button><span>${dayTag(date)}${today ? ' ' + tckL('오늘', 'Өнөөдөр') : ''}</span><button data-tckmv="1"${today ? ' disabled style="opacity:.3"' : ''}>›</button></div>` +
    `<div class="card"><h3>👀 ${tckL('직원 확인', 'Ажилтан шалгах')} <span class="cnt">${okN}/${rows.length}</span></h3>` +
    `<div class="hint">${tckL('이름을 눌러 사진을 보고 「✓ 사진 다 봤어요」를 눌러 주세요. 사진이 잘못됐으면 「다시」를 누르면 직원에게 알림이 갑니다.', 'Нэрийг дарж зургийг үзээд «✓ Бүгдийг шалгасан» дарна уу. Зураг буруу бол «Дахин» дарахад ажилтанд мэдэгдэл очно.')}</div>` +
    (noIn.length ? `<div style="margin-top:6px;color:#F6966F">📸 ${tckL('출근 사진 없음', 'Ирсэн зураггүй')}: <b>${noIn.map(x => escapeHtml(x.name)).join(', ')}</b></div>` : '') + `</div>` +
    (rows.map(x => tckRow(x, date, today)).join('') || `<div class="empty">${t('noStaff')}</div>`);
  state.teamMode = false;
  bindAssign(el);
  const post = (p, body) => api(p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
  const after = async (b, r2) => { if (r2 && r2.ok) { if (typeof flashSaved === 'function') flashSaved(); await render(); return; }
    b.disabled = false; const m = b.closest('[data-tck]').querySelector('.tckMsg'); m.textContent = '⚠ ' + tckL('저장 실패. 다시 눌러 주세요', 'Хадгалж чадсангүй. Дахин дарна уу'); };
  el.querySelectorAll('[data-tck]').forEach(d => d.ontoggle = e => { if (e.target !== d) return; const id = Number(d.dataset.tck); if (d.open) tckOpen.add(id); else tckOpen.delete(id); });
  el.querySelectorAll('[data-tckmv]').forEach(b => b.onclick = () => { state.tckOff = Math.min(0, off + Number(b.dataset.tckmv)); tckOpen.clear(); render(); });
  el.querySelectorAll('[data-tckok]').forEach(b => b.onclick = async () => { b.disabled = true; const id = Number(b.dataset.tckok), on = b.dataset.to === '1';
    const r2 = await post('/team/check', { staff_id: id, date, ok: on }); if (r2 && r2.ok && on) tckOpen.delete(id); after(b, r2); });
  el.querySelectorAll('[data-tckredo]').forEach(b => b.onclick = async () => { b.disabled = true; after(b, await post('/team/redo', { item_id: Number(b.dataset.tckredo) })); });
}
