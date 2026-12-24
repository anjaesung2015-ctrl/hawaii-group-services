// 🏅 직원 점수 (2026-12-24, 서버 points.js). 이름은 pts* (전역 충돌 방지)
//   직원 = 「오늘」 카드(본인 점수만) / 매니저 = 미보고자·불시 점검·제외·가짜 보고 / 대표 = 순위와 계산 내역
const ptsL = (ko, mn) => LANG === 'mn' ? mn : ko;
const ptsDay = d => String(d || '').slice(5).replace('-', '/');
const PTS_REP = () => [ptsL('출근 사진', 'Ирсэн зураг'), ptsL('마감 사진', 'Хаалтын зураг'), ptsL('일일보고', 'Өдрийн тайлан')];
const PTS_EX = { leave: ['휴가', 'Чөлөө'], sick: ['병가', 'Өвчтэй'], off: ['휴무', 'Амралт'], app: ['앱 오류', 'Апп-ын алдаа'] };
// 모든 직원에게 같은 점검 질문 5개 (예 = 10점, 5개 모두 예 = 50점)
const PTS_Q = [['출근 시간과 복장을 지켰나요?', 'Цагтаа ирж, дүрэмт хувцсаа өмссөн үү?'], ['맡은 구역이 깨끗하고 정리돼 있나요?', 'Хариуцсан хэсэг нь цэвэр, эмх цэгцтэй юу?'], ['오늘 할 일을 실제로 했나요?', 'Өнөөдрийн ажлаа бодитоор хийсэн үү?'], ['올린 사진·보고가 실제와 같나요?', 'Оруулсан зураг, тайлан нь бодит байдалтай таарч байна уу?'], ['손님을 친절하고 안전하게 대하나요?', 'Зочинтой эелдэг, аюулгүй харилцаж байна уу?']];
const PTS_WHY = { no_days: ['근무 기록 없음', 'Ажилласан бүртгэл алга'], review: ['확인 필요', 'Шалгах'], low: ['80% 미만', '80%-иас бага'], fake: ['가짜 보고 있음', 'Худал тайлан'], few_days: ['10일 미만 근무', '10-аас цөөн өдөр'], streak: ['2번 연속 수상', '2 удаа дараалан'] };
const ptsSign = n => n > 0 ? '+' + n : String(n);
const ptsReps = done => PTS_REP().map((n, i) => `${done[i] ? '✅' : '⬜'} ${n}`).join(' · ');
async function ptsSend(method, path, body) {
  const r = await api(path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) }).catch(() => null);
  if (r && r.ok) return null;
  const code = r ? (await r.json().catch(() => ({}))).error : '';
  return { reason_required: ptsL('사유를 적어 주세요', 'Шалтгаанаа бичнэ үү'), not_workday: ptsL('근무표에 있는 근무일만 됩니다', 'Зөвхөн хуваарьт ажлын өдөр'), already: ptsL('이미 처리했습니다', 'Аль хэдийн хийсэн'), 
    photo_required: ptsL('사진을 1장 골라 주세요', '1 зураг сонгоно уу'), bad_number: ptsL('1 이상의 숫자를 적어 주세요', '1-ээс их тоо бичнэ үү'), bad_date: ptsL('날짜를 확인해 주세요', 'Огноогоо шалгана уу'), answer_all: ptsL('질문 5개에 모두 답해 주세요', '5 асуултад бүгдэд нь хариулна уу'), too_late: ptsL('이의 제기는 3일 안에만 됩니다', 'Гомдлыг зөвхөн 3 хоногийн дотор гаргана'), other_person: ptsL('점수를 준 사람은 거절할 수 없습니다. 다른 매니저나 대표가 확인합니다', 'Оноо өгсөн хүн татгалзаж болохгүй'), empty: ptsL('내용을 적어 주세요', 'Бичнэ үү') }[code] || ptsL('저장하지 못했습니다', 'Хадгалж чадсангүй');
}
// 새벽 2시 전이면 어제 출근·마감 사진을 아직 올릴 수 있다 (서버도 같은 규칙)
const ptsLate = it => !state.isBoss && ['open', 'close'].includes(it.tpl_photo || it.tpl_photo_opt) && it.item_date === kst(-1) && new Date().getHours() < 2;

// ---- 직원 「오늘」 카드 ----
function ptsMineHtml(d) {
  let h = '';
  if (d.live) {
    const y = d.today, s = d.score;
    const now = y.off ? (PTS_EX[y.off] ? ptsL(...PTS_EX[y.off]) : ptsL('근무표 없음', 'Хуваарьгүй')) : y.pts != null ? ptsSign(y.pts) : '…';
    h += `<div class="card" data-notr><h3>🏅 ${ptsL('내 점수', 'Миний оноо')}</h3><div class="ptsN"><div><b>${now}</b>${ptsL('오늘 점수', 'Өнөөдөр')}</div><div><b>${s.total ?? '-'}</b>${ptsL('이번 달 총점', 'Энэ сарын нийт')}</div><div><b>${d.coupon.left == null ? '-' : d.coupon.left === 0 ? '🎟' : d.coupon.left}</b>${d.coupon.left === 0 ? ptsL('쿠폰 도달', 'Купонд хүрсэн') : ptsL('쿠폰까지', 'Купон хүртэл')}</div></div>
      <div class="m" style="margin-top:6px">${ptsL('보고', 'Тайлан')} ${s.a ?? '-'}/50 · ${ptsL('점검', 'Шалгалт')} ${s.b ?? '-'}/50</div>
      ${y.off ? '' : `<div class="ptsR">${ptsReps(y.done)}</div><div class="m">${y.over ? ptsL('새벽 2시 전까지 내면 0점, 안 내면 -1점', '02:00-оос өмнө өгвөл 0, өгөхгүй бол -1') : ptsL(`${y.end} 전까지 3개 모두 내면 +1점`, `${y.end} цагаас өмнө 3-ууланг өгвөл +1`)}</div>`}
      ${d.late ? `<div class="pbad warn" style="margin-top:6px">${ptsDay(d.late.date)}: ${ptsReps(d.late.done)}<br>${ptsL('새벽 2시 전까지 어제 화면(‹)에서 내세요', '02:00-оос өмнө өчигдрийн хуудсаас (‹) өгнө үү')}</div>` : ''}
      ${(d.items || []).map((x, i) => `<div class="ptsF">${x.kind === 'day' ? `${ptsDay(x.date)} · <b>${ptsSign(x.pts)}</b>${x.reason ? ' · ⚠️ ' + escapeHtml(x.reason) : ''}` : `🔍 ${ptsDay(x.date)} · <b>${x.score}/5</b>${x.answers.map((v, k) => v ? '' : `<div class="m">✗ ${ptsL(...PTS_Q[k])}</div>`).join('')}`}` +
        (x.appeal ? `<div class="m">🙋 ${escapeHtml(x.appeal.text)} · ${x.appeal.result === 'accepted' ? ptsL('받아들여짐', 'Хүлээн авсан') : x.appeal.result ? ptsL('그대로', 'Хэвээр') : ptsL('검토 중', 'Шалгаж байна')}</div>`
          : x.kind === 'check' && x.score === 5 ? '' : `<div class="repadd"><input maxlength="500" data-ptsapt="${i}" placeholder="${ptsL('이의 제기', 'Гомдол')} (~${ptsDay(x.until)})"><button data-ptsap="${i}" data-kind="${x.kind}" data-ref="${escapeHtml(x.ref)}">🙋</button></div>`) + `</div>`).join('')}</div>`;
  }
  return h ? h + `<div class="m" id="ptsMsg"></div>` : '';
}
async function ptsCard() {
  if (state.isBoss || (state.dayOffset || 0) !== 0) return '';
  try { const r = await api('/pts/me'); return r.ok ? ptsMineHtml(await r.json()) : ''; } catch (e) { return ''; }
}
function ptsRun(root, b, method, path, body, again) {
  b.disabled = true;
  return ptsSend(method, path, body).then(err => {
    b.disabled = false;
    if (err) { const m = root.querySelector('#ptsMsg'); if (m) { m.textContent = '❌ ' + err; m.style.color = '#F87171'; m.scrollIntoView({ block: 'center' }); } return; }
    flashSaved(); again();
  });
}
function ptsBindMine(root) {
  const q = s => root.querySelector(s), go = (b, ...a) => ptsRun(root, b, ...a, render);
  root.querySelectorAll('[data-ptsap]').forEach(b => b.onclick = () => go(b, 'POST', '/pts/appeal', { kind: b.dataset.kind, ref: b.dataset.ref, text: q(`[data-ptsapt="${b.dataset.ptsap}"]`).value }));
}

// ---- 매니저 ----
function ptsMgrHtml(d) {
  const none = s => `<div class="m">${s}</div>`, pick = id => `<select id="${id}"><option value="">${ptsL('직원 선택', 'Ажилтан')}</option>${d.staff.map(s => `<option value="${s.id}">${escapeHtml(s.name)}</option>`).join('')}</select>`;
  const chk = c => `<div class="ptsF"><b>${escapeHtml(c.name)}</b> · ${ptsDay(c.cdate)} ${c.score != null ? `<span class="pbad ${c.score >= 4 ? 'ok' : 'late'}">${c.score}/5</span>${c.void ? ` <span class="m">${ptsL('이의로 제외', 'Хассан')}</span>` : ''} <a href="${API}/pts/check/${c.id}/photo" target="_blank">📷</a>`
    : c.cdate > d.today ? `<span class="m">${ptsL('예정', 'Товлосон')}</span>` : `<div data-ptsbox="${c.id}">${PTS_Q.map((x, i) => `<div class="ptsQ"><span>${i + 1}. ${ptsL(...x)}</span><select data-q="${i}" aria-label="${ptsL(...x)}"><option value="">-</option><option value="1">${ptsL('예', 'Тийм')}</option><option value="0">${ptsL('아니요', 'Үгүй')}</option></select></div>`).join('')}<div class="ptsB"><input type="file" accept="image/*" data-ptsph aria-label="${ptsL('사진', 'Зураг')}"><button data-ptsck="${c.id}">💾 ${ptsL('점검 저장', 'Хадгалах')}</button></div></div>`}</div>`;
  const apl = a => `<div class="ptsF"><b>${escapeHtml(a.name)}</b> · ${ptsDay(a.date)} · ${a.kind === 'check' ? `🔍 ${a.score}/5` : ptsSign(a.pts ?? 0)}<div>🙋 ${escapeHtml(a.text)}</div>${a.result ? `<div class="m">${a.result === 'accepted' ? ptsL('받아들임', 'Хүлээн авсан') : ptsL('그대로 둠', 'Хэвээр')}</div>` : `<div class="ptsB"><button data-ptsar="1" data-k="${a.staff_id}|${a.kind}|${a.ref}">${ptsL('받아들임 (점수 고침)', 'Хүлээн авах')}</button>${a.own ? '' : `<button data-ptsar="0" data-k="${a.staff_id}|${a.kind}|${a.ref}">${ptsL('그대로 둠', 'Хэвээр үлдээх')}</button>`}</div>`}</div>`;
  return `<div data-notr>` +
    (d.noShift.length ? `<div class="card" style="border-color:#D6AA45"><h3>📅 ${ptsL('이번 주 근무표가 없습니다', 'Энэ 7 хоногийн хуваарь алга')}</h3><div>${d.noShift.map(escapeHtml).join(', ')}</div><div class="m">${ptsL('근무표가 있어야 점수가 계산됩니다', 'Хуваарьгүй бол оноо бодогдохгүй')}</div></div>` : '') +
    `<button class="save" id="ptsShift" style="width:100%">📅 ${ptsL('근무표 적기', 'Ээлжийн хуваарь бичих')}</button><div class="m" id="ptsMsg"></div>
    <div class="card"><h3>⏰ ${ptsL('오늘 미보고자', 'Өнөөдөр тайлан дутуу')} <span class="m">${d.miss.length}</span></h3>${d.miss.map(x => `<div class="ptsF"><b>${escapeHtml(x.name)}</b> <span class="pbad ${x.over ? 'late' : ''}">~${x.end}</span><div class="m">${ptsReps(x.done)}</div></div>`).join('') || none(ptsL('없습니다', 'Алга'))}</div>
    <div class="card"><h3>🔍 ${ptsL('이번 주 불시 점검', 'Энэ 7 хоногийн гэнэтийн шалгалт')} <span class="m">${ptsDay(d.slot.from)}~${ptsDay(d.slot.to)}</span></h3><div class="m">${ptsL('직원에게 미리 말하지 마세요', 'Ажилтанд урьдчилж бүү хэлээрэй')}</div>${d.checks.map(chk).join('') || none(ptsL('없습니다', 'Алга'))}</div>
    ${d.review.length ? `<div class="card"><h3>⚠️ ${ptsL('확인 필요 (이번 달 점검 기록 없음)', 'Шалгах (энэ сард шалгалт хийгээгүй)')}</h3>${d.review.map(escapeHtml).join(', ')}</div>` : ''}
    ${d.appeals.length ? `<div class="card"><h3>🙋 ${ptsL('이의 제기', 'Гомдол')}</h3>${d.appeals.map(apl).join('')}</div>` : ''}
    <div class="card"><h3>🌴 ${ptsL('휴가·병가·앱 오류 (점수에서 제외)', 'Чөлөө, өвчтэй, апп-ын алдаа (оноонд орохгүй)')}</h3><div class="ptsG">${pick('ptsExS')}<select id="ptsExK">${Object.keys(PTS_EX).map(k => `<option value="${k}">${ptsL(...PTS_EX[k])}</option>`).join('')}</select><label>${ptsL('부터', 'Эхлэх')}<input type="date" id="ptsExF" value="${d.today}"></label><label>${ptsL('까지', 'Дуусах')}<input type="date" id="ptsExT" value="${d.today}"></label></div><input id="ptsExN" maxlength="200" placeholder="${ptsL('메모', 'Тэмдэглэл')}"><button class="save" id="ptsExB">💾 ${ptsL('저장', 'Хадгалах')}</button>
      ${d.excuses.map(x => `<div class="ptsF">${ptsDay(x.sdate)} · ${escapeHtml(x.name)} · ${ptsL(...PTS_EX[x.kind])} ${escapeHtml(x.note || '')} <button data-ptsexx="${x.staff_id}|${x.sdate}">×</button></div>`).join('')}</div>
    <div class="card"><h3>🚫 ${ptsL('가짜 보고 확정 (-3점)', 'Худал тайлан тогтоох (-3)')}</h3><div class="ptsG">${pick('ptsFkS')}<input type="date" id="ptsFkD" value="${d.today}" aria-label="${ptsL('날짜', 'Огноо')}"></div><input id="ptsFkR" maxlength="500" placeholder="${ptsL('사유 (꼭 적기)', 'Шалтгаан (заавал)')}"><button class="save" id="ptsFkB">${ptsL('확정', 'Тогтоох')}</button>
      ${d.fakes.map(x => `<div class="ptsF">${ptsDay(x.sdate)} · <b>${escapeHtml(x.name)}</b> · ${escapeHtml(x.reason)} <span class="m">(${escapeHtml(x.by_name || '')})</span>${x.result === 'cancelled' ? `<div class="m">${ptsL('취소됨', 'Цуцалсан')}</div>` : `<div class="ptsB"><button data-ptsfr="${x.staff_id}|${x.sdate}">${ptsL('확정 취소', 'Цуцлах')}</button></div>`}</div>`).join('')}</div></div>`;
}
function ptsBindMgr(el) {
  const q = s => el.querySelector(s), go = (b, ...a) => ptsRun(el, b, ...a, renderPts);
  q('#ptsShift').onclick = () => { state.period = 'hr'; if (typeof hrState !== 'undefined') hrState.tab = 'shift'; render(); };
  q('#ptsExB').onclick = e => go(e.currentTarget, 'POST', '/pts/excuse', { staff_id: q('#ptsExS').value, kind: q('#ptsExK').value, from: q('#ptsExF').value, to: q('#ptsExT').value, note: q('#ptsExN').value });
  q('#ptsFkB').onclick = e => go(e.currentTarget, 'POST', '/pts/fake', { staff_id: q('#ptsFkS').value, date: q('#ptsFkD').value, reason: q('#ptsFkR').value });
  el.querySelectorAll('[data-ptsexx]').forEach(b => b.onclick = () => { const [staff_id, date] = b.dataset.ptsexx.split('|'); go(b, 'POST', '/pts/excuse/cancel', { staff_id, date }); });
  el.querySelectorAll('[data-ptsfr]').forEach(b => b.onclick = () => { const [staff_id, date] = b.dataset.ptsfr.split('|'); go(b, 'POST', '/pts/fake/cancel', { staff_id, date }); });
  el.querySelectorAll('[data-ptsar]').forEach(b => b.onclick = () => { const [staff_id, kind, ref] = b.dataset.k.split('|'); go(b, 'POST', '/pts/appeal/resolve', { staff_id, kind, ref, ok: b.dataset.ptsar === '1' }); });
  el.querySelectorAll('[data-ptsck]').forEach(b => b.onclick = async () => {
    const box = q(`[data-ptsbox="${b.dataset.ptsck}"]`), file = box.querySelector('[data-ptsph]').files[0];
    const answers = [...box.querySelectorAll('[data-q]')].map(x => x.value === '' ? null : x.value === '1');
    let data = '';
    if (file) try { data = await stampPhoto(file, ptsL('불시 점검', 'Гэнэтийн шалгалт')); } catch (e) { /* 서버가 사진 필요라고 답한다 */ }
    go(b, 'POST', '/pts/check/' + b.dataset.ptsck, { answers, data });
  });
}

// ---- 대표 ----
function ptsRankHtml(d) {
  const mm = Number(d.month.slice(5)), a = d.award, cp = d.list.filter(x => x.coupon);
  const day = r => `<div class="ptsF">${ptsDay(r.date)} <b>${ptsSign(r.pts)}</b> <span class="m">~${r.end} · ${PTS_REP().map((n, i) => `${n} ${r.times[i] ? r.times[i].slice(11, 16) : '✗'}`).join(' · ')}${r.fake ? ' · 🚫' : ''}${r.up ? ' · 🙋' : ''}</span></div>`;
  const row = (x, i) => `<details class="card"><summary><b>${x.total == null ? '-' : i + 1 + '.'} ${escapeHtml(x.name)}</b> <span class="m">${escapeHtml(ptsL(x.label, x.label_mn || x.label))}</span> <b style="color:#F0CD75">${x.total ?? '-'}</b> ${x.coupon ? '🎟' : ''}${x.why ? ` <span class="pbad warn">${ptsL(...PTS_WHY[x.why])}</span>` : ''}</summary>
    <div class="ptsF">${ptsL('보고', 'Тайлан')} <b>${x.a ?? '-'}</b>/50 · ${ptsL('점검', 'Шалгалт')} <b>${x.b ?? '-'}</b>/50</div>
    <div class="ptsF">${ptsL(`합계 ${x.sum} ÷ 근무 ${x.days}일 = ${x.pct ?? '-'}%`, `Нийлбэр ${x.sum} ÷ ${x.days} өдөр = ${x.pct ?? '-'}%`)} <span class="m">(+1 ${x.plus} · 0 ${x.zero} · -1 ${x.minus} · -3 ${x.fakes})</span></div>
    <div class="ptsF">🔍 ${x.checks.map(c => `${ptsDay(c.cdate)} ${c.void ? '<s>' + c.score + '/5</s>' : c.score + '/5'}`).join(' · ') || ptsL('점검 기록 없음', 'Шалгалт алга')}</div>${x.rows.map(day).join('')}</details>`;
  const first = d.list.filter(x => d.tied.includes(x.id));
  return `<div class="daybar"><button data-ptsm="-1">‹</button><b>${d.month.slice(0, 4)}. ${mm}</b><button data-ptsm="1"${d.month >= d.current ? ' disabled style="opacity:.3"' : ''}>›</button></div><div data-notr><div class="m" id="ptsMsg"></div>` +
    (d.test ? `<div class="card" style="border-color:#D6AA45">🧪 ${ptsL('시험 계산입니다. 직원에게는 보이지 않습니다', 'Туршилтын тооцоо. Ажилтанд харагдахгүй')}</div>` : '') +
    `<div class="card"><h3>🏆 ${ptsL('이달의 사원', 'Сарын шилдэг ажилтан')}</h3>${a ? `<div><b>${escapeHtml(a.name)}</b> · ${Number(a.bonus).toLocaleString('ko-KR')}₮</div>${a.paid_at ? `<div class="m">✅ ${ptsL('지급 완료', 'Олгосон')} ${ptsDay(a.paid_at.slice(0, 10))}</div>` : `<button class="save" id="ptsPaid">${ptsL('보너스 지급 완료', 'Урамшуулал олгосон')}</button>`}`
      : first.length ? first.map(x => `<div class="ptsF"><b>${escapeHtml(x.name)}</b> ${x.total}${d.ended && !d.test ? ` <button data-ptsaw="${x.id}">✅ ${ptsL('승인하고 발표', 'Батлаад зарлах')}</button>` : ''}</div>`).join('') + `<div class="m">${first.length > 1 ? ptsL('동점입니다. 한 명을 골라 주세요', 'Оноо тэнцсэн. Нэгийг сонгоно уу') : d.ended ? '' : ptsL('지금까지 1등입니다. 달이 끝나면 확정됩니다', 'Одоогийн 1-р байр')}</div>` : `<div class="m">${ptsL('조건에 맞는 후보가 없습니다', 'Нөхцөл хангасан хүн алга')}</div>`}</div>
    <div class="card"><h3>🎟 ${ptsL('쿠폰 대상', 'Купон авах')} · ${Number(d.coupon).toLocaleString('ko-KR')}₮</h3>${cp.map(x => `${escapeHtml(x.name)} ${x.pct}%`).join(', ') || `<div class="m">${ptsL('없습니다', 'Алга')}</div>`}</div>${d.list.map(row).join('')}</div>`;
}
async function renderPts() {
  const el = document.querySelector('#content'), boss = state.isBoss && state.ptsView !== 'mgr';
  const r = await api(boss ? '/pts/rank' + (state.ptsMonth ? '?month=' + state.ptsMonth : '') : '/pts/mgr').catch(() => null);
  if (state.period !== 'pts') return;
  if (!r || !r.ok) { el.innerHTML = `<div class="empty">${ptsL('불러오지 못했습니다', 'Ачаалж чадсангүй')}</div>`; return; }
  const d = await r.json();
  el.innerHTML = (state.isBoss ? `<div class="subnav"><button data-ptsv="rank" class="${boss ? 'on' : ''}">${ptsL('순위', 'Эрэмбэ')}</button><button data-ptsv="mgr" class="${boss ? '' : 'on'}">${ptsL('미보고·점검·이의', 'Тайлан, шалгалт')}</button></div>` : '') + (boss ? ptsRankHtml(d) : ptsMgrHtml(d));
  el.querySelectorAll('[data-ptsv]').forEach(b => b.onclick = () => { state.ptsView = b.dataset.ptsv; renderPts(); });
  if (!boss) return ptsBindMgr(el);
  el.querySelectorAll('[data-ptsm]').forEach(b => b.onclick = () => { const [y, m] = d.month.split('-').map(Number); state.ptsMonth = new Date(Date.UTC(y, m - 1 + Number(b.dataset.ptsm), 1)).toISOString().slice(0, 7); renderPts(); });
  el.querySelectorAll('[data-ptsaw]').forEach(b => b.onclick = () => ptsRun(el, b, 'POST', '/pts/award', { month: d.month, staff_id: Number(b.dataset.ptsaw) }, renderPts));
  const paid = el.querySelector('#ptsPaid');
  if (paid) paid.onclick = () => ptsRun(el, paid, 'POST', '/pts/award/paid', { month: d.month }, renderPts);
}
