// ---- 매니저 일일보고 최근 목록 (2026-12-09 대표 요청: "매니저들 일일보고가 나한테 보이게") ----
// 대표 「한눈에」 맨 위 카드. 날짜를 넘기지 않아도 최근 14일 보고(센터·피트니스 + 총괄)를 최신 것부터 보여 준다.
// 서버 GET /daily/recent (dailyrecent.js). 몽골어 글은 tr.js 가 밑에 한국어 번역을 붙인다. 함수 이름은 drc 로 시작
const drcL = (ko, mn) => (typeof LANG !== 'undefined' && LANG === 'mn') ? mn : ko;
const DRC_SITE_F = [
  ['main_work', '오늘 한 일', 'Өнөөдөр хийсэн ажил'],
  ['issues', '문제 · 필요한 것', 'Асуудал · хэрэгтэй зүйл'],
  ['tomorrow', '내일 할 일', 'Маргааш хийх ажил'],
  ['task_result', '과제 결과', 'Ажлын үр дүн'],
  ['complaints', '고객 불만', 'Гомдол'],
  ['repair', '수리', 'Засвар'],
  ['purchase', '구매', 'Худалдан авалт'],
  ['decision', '대표 결정 필요', 'Захирлын шийдвэр'],
  ['note', '메모', 'Тэмдэглэл'],
];
const DRC_GM_F = [
  ['done', '오늘 한 일', 'Өнөөдөр хийсэн ажил'],
  ['check', '두 사업장 점검', 'Хоёр газрын хяналт'],
  ['issue', '문제와 해결', 'Асуудал ба шийдэл'],
  ['decide', '대표 결정 필요', 'Захирлын шийдвэр хэрэгтэй'],
  ['tomorrow', '내일 계획', 'Маргаашийн төлөвлөгөө'],
];

function drcEntry(e) {
  const d = e.data || {};
  const [, m, dd] = String(e.rdate).split('-').map(Number);
  const where = e.kind === 'gm' ? drcL('총매니저 보고', 'Ерөнхий менежерийн тайлан') : t(SITE_KEY[e.site] || 'siteFit');
  const head = `<div class="m" style="color:#A4AFC1"><b>${m}/${dd}</b> · <b>${escapeHtml(where)}</b> · ${escapeHtml(e.name)} · ${escapeHtml(String(e.at || '').slice(11, 16))}</div>`;
  const nums = [];
  if (e.kind === 'site') {
    const sales = ['cash', 'card', 'transfer'].some(k => d[k] != null) ? (Number(d.cash) || 0) + (Number(d.card) || 0) + (Number(d.transfer) || 0) : null;
    if (sales != null) nums.push(`💰 ${drcL('매출', 'Орлого')} <b>${Number(sales).toLocaleString('ko-KR')}₮</b>`);
    if (d.new_members != null) nums.push(`🆕 ${drcL('신규', 'Шинэ')} <b>${escapeHtml(String(d.new_members))}</b>`);
  }
  const F = e.kind === 'gm' ? DRC_GM_F : DRC_SITE_F;
  const txt = F.filter(([k]) => d[k] && String(d[k]).trim()).map(([k, ko, mn]) =>
    `<div style="margin-top:4px"><div class="lbl">${drcL(ko, mn)}</div><div class="hm-txt" style="white-space:pre-wrap;word-break:break-word">${escapeHtml(String(d[k]))}</div></div>`).join('') +
    (Array.isArray(d.custom) ? d.custom.map(c => `<div style="margin-top:4px"><div class="lbl">${escapeHtml(c.name)}</div><div class="hm-txt">${escapeHtml(String(c.value))}</div></div>`).join('') : '');
  return `<div class="ma" style="display:block;padding:8px 0;border-top:1px solid #2E2E2E">${head}` +
    (nums.length ? `<div style="margin-top:3px">${nums.join(' · ')}</div>` : '') + txt +
    (e.kind === 'gm' && typeof rphThumbs === 'function' ? rphThumbs(d.photos) : '') +
    (typeof rplBlock === 'function' ? rplBlock(e.kind, e.id, e.replies) : '') + `</div>`;   // 글마다 답글 (reply.js, 2026-12-16)
}

// 할 일 체크 → 「오늘 한 일」 자동 (2026-12-09). 체크한 할 일 목록 — 일일보고 탭(app.js)에서도 쓴다
function drcCheckedHtml(list, byName, open) {   // open: 체크리스트도 접지 않고 다 보임 (매니저별 카드)
  if (!list || !list.length) return '';
  const line = i => `<div class="hm-txt" style="white-space:pre-wrap;word-break:break-word">✓ ${i.from_boss ? '📌 ' : ''}${escapeHtml(i.title)}</div>`;
  // 내 할 일·지시는 펼쳐 두고, 매일 반복 체크리스트는 개수만 (누르면 펼침) — 같은 날 미가 요청으로 체크리스트 포함
  const items = l => { const todo = l.filter(i => !i.tpl), tpl = l.filter(i => i.tpl);
    if (open) return todo.concat(tpl).map(line).join('');
    return todo.map(line).join('') + (tpl.length ? `<details><summary style="cursor:pointer;color:#7CE9A5;font-size:13px">📋 ${drcL(`체크리스트 완료 ${tpl.length}개`, `Шалгах хуудас ${tpl.length} дууссан`)}</summary>${tpl.map(line).join('')}</details>` : ''); };
  let body;
  if (byName) {
    const names = [...new Set(list.map(i => i.name || ''))];
    body = names.map(n => { const l = list.filter(i => (i.name || '') === n);
      return `<div style="margin-top:5px"><b>👤 ${escapeHtml(n)}</b> <span class="m">${l.length}</span>${items(l)}</div>`; }).join('');
  } else body = items(list);
  return `<div style="margin-top:6px;padding:8px 10px;background:#112C19;border-radius:8px"><div class="lbl">✅ ${drcL('오늘 한 일 — 체크한 것 (자동)', 'Өнөөдөр хийсэн ажил — чагталсан (автомат)')} <span class="cnt">${list.length}</span></div>${body}</div>`;
}

// 총매니저 보고 확인 ✓·코멘트 (예전 「총괄 일일보고」 카드에 있던 것). 저장은 gmd.js gmdBind 가 묶는다
function drcGmBoss(c, date) {
  if (!c || !state.isBoss) return '';
  const [, m, d] = date.split('-').map(Number);
  return `<div class="gmdBoss" style="margin-top:8px;padding-top:8px;border-top:1px dashed #6B5523"><div class="lbl">${m}/${d} ${drcL('보고 확인', 'Тайлан шалгах')}</div>` +
    `<label><input type="checkbox" data-gmdok="${c.staff_id}" ${c.boss_ok ? 'checked' : ''}> ${t('repChecked')}</label>` +
    (c.boss_comment ? `<div class="hm-txt" style="white-space:pre-wrap;margin:4px 0">💬 ${escapeHtml(c.boss_comment)}</div>` : '') +   // 저장한 코멘트는 글로, 칸은 빈 칸
    `<textarea data-gmdcm="${c.staff_id}" data-prev="${escapeHtml(c.boss_comment || '')}" placeholder="${drcL('대표 코멘트', 'Захирлын тайлбар')}"></textarea>` +
    `<button class="save" data-gmdbsave="${c.staff_id}">💾 ${drcL('저장', 'Хадгалах')}</button><span class="m gmdBMsg" style="margin-left:8px"></span></div>`;
}

async function drcHtml(date, opt) {
  opt = opt || {};   // opt.noDone: 「오늘 한 일」(체크한 것) 빼고 — 한눈에용 (2026-12-09 대표: "오늘 한 일은 일일보고에서만")
  date = date || kst(0);
  // 총괄 일일보고는 따로 카드 없이 「미가 총매니저」 카드 안에서 확인·코멘트 (2026-12-09 대표 요청)
  // opt.only: 고른 날짜 하루만 (일일보고 탭)
  const [r, gr] = await Promise.all([api((opt.only || (opt.home && date !== kst(0))) ? `/daily/recent?date=${date}` : '/daily/recent?days=14')   /* 한눈에 지난 날짜는 그날 것만 (14일 넘어도) */.catch(() => null), api(`/gm-daily?date=${date}`).catch(() => null)]);
  const gm = gr && gr.ok ? await gr.json().catch(() => null) : null;
  const gmCard = id => (gm && gm.cards || []).find(c => c.staff_id === id);
  const j = r && r.ok ? await r.json().catch(() => null) : null;
  if (!j) return '';
  const list = j.items || [];
  // 2026-12-09 대표 요청: "미가·구엔·톨가는 따로 보이게" — 사람마다 카드 하나 (보고 없어도 카드는 보임)
  const people = (j.managers || []).map(m => ({ id: m.id, name: m.name, job: m.job, checked: m.checked || [], dayReplies: m.day_replies || {} }));   // checked 빠뜨려 체크가 안 보이던 버그 (2026-12-09)
  for (const e of list) if (!people.some(p => p.id === e.staff_id)) people.push({ id: e.staff_id, name: e.name, job: '' });
  const today = date;   // 배지(오늘 체크·보고)는 보고 있는 날짜 기준
  const card = p => {
    const mine = list.filter(e => e.staff_id === p.id);
    const chk = p.checked || [];
    const todayN = mine.filter(e => e.rdate === today).length;
    // 날짜마다: 체크한 할 일(자동) + 그날 올린 보고
    const dates = [...new Set([...mine.map(e => e.rdate), ...(opt.noDone ? [] : chk.map(i => i.date))])].sort().reverse();
    const day = dt => { const [, m, dd] = dt.split('-').map(Number);
      return `<div style="padding:8px 0;border-top:1px solid #2E2E2E"><b>📅 ${m}/${dd}</b>` + (opt.noDone ? '' : drcCheckedHtml(chk.filter(i => i.date === dt), false, true) +
          (chk.some(i => i.date === dt) && typeof rplBlock === 'function' ? rplBlock('day', p.id, (p.dayReplies || {})[dt], dt) : '')) +   // 그날 체크한 일에 답글 (2026-12-16)
        mine.filter(e => e.rdate === dt).map(drcEntry).join('') + `</div>`; };
    const top = dates.slice(0, 2), rest = dates.slice(2);
    const fm = mine.length || chk.length;
    // 오늘 체크 개수와 보고 글을 따로 보여 준다 ("오늘 아직"만 있으면 아무것도 안 한 걸로 보인다 — 2026-12-09)
    const chkN = chk.filter(i => i.date === today).length;
    // 0개일 때는 숨긴다 (2026-12-09 대표: "오늘 체크 0개 지워")
    const badge = (chkN ? `<span class="badge on">✅ ${drcL(`오늘 체크 ${chkN}개`, `Өнөөдөр ${chkN} чагт`)}</span> ` : '') +
      (todayN ? `<span class="badge on">${drcL('보고 글 ✓', 'Тайлан ✓')}</span>` : chkN ? `<span class="badge on">${drcL('보고 처리 ✓ (체크)', 'Тайлан ✓ (чагт)')}</span>` : '');   // 「보고 아직」은 안 띄운다 (2026-12-09 대표 요청)
    return `<div class="card" style="border:2px solid #6B5523"><h3>📋 ${escapeHtml(p.name)} <span class="m">${escapeHtml(p.job || '')}</span> ${badge}</h3>` +
      (fm ? top.map(day).join('') +
        (rest.length ? `<details><summary style="cursor:pointer;color:#F0CD75;margin-top:6px">${drcL(`이전 ${rest.length}일 더 보기`, `Өмнөх ${rest.length} өдөр`)}</summary>${rest.map(day).join('')}</details>` : '')
        : '') +   // 없을 때 문구는 안 띄운다 (2026-12-09 대표 요청)
      drcGmBoss(gmCard(p.id), date) +
      `</div>`;
  };
  // ---- 한눈에용 (opt.home) — 2026-12-18 대표: "보고는 그날 것만, 전 것은 날짜 넘기면, 내가 확인 누른 건 안 보이게, 확인 안 된 건 계속 노출" ----
  //   보는 날짜의 보고만. 오늘을 볼 때는 지난 14일 중 확인 안 한 보고도 위에 계속 붙는다(📌). 확인한 보고는 접어 둔다.
  const cardHome = p => {
    const isToday = date === kst(0);
    const mine = list.filter(e => e.staff_id === p.id && e.rdate <= date);
    const cur = mine.filter(e => e.rdate === date);
    const old = isToday ? mine.filter(e => e.rdate < date && !e.boss_ok) : [];
    const dates = [...new Set(old.map(e => e.rdate))].sort().reverse();
    const okBtn = (dt, l) => {
      const sites = [...new Set(l.filter(e => e.kind === 'site').map(e => e.site))].join(',');
      const gm = l.some(e => e.kind === 'gm') ? p.id : '';
      return `<button type="button" class="save" data-drcok="${dt}" data-sites="${escapeHtml(sites)}" data-gm="${gm}" style="margin-top:6px;background:#16a34a">✓ ${drcL('확인 (다 봤어요)', 'Шалгасан')}</button>`;
    };
    const md = dt => { const [, m, dd] = dt.split('-').map(Number); return `${m}/${dd}`; };
    const oldHtml = dates.map(dt => { const l = old.filter(e => e.rdate === dt);
      return `<div style="padding:8px;margin-top:6px;border-radius:8px;background:#2C2011;border:1px solid #fdba74"><b style="color:#F6966F">📌 ${md(dt)} ${drcL('보고 — 아직 확인 안 함', 'тайлан — шалгаагүй')}</b>` +
        l.map(drcEntry).join('') + okBtn(dt, l) + `</div>`; }).join('');
    const open = cur.filter(e => !e.boss_ok), done = cur.filter(e => e.boss_ok);
    const curHtml = (open.length ? `<div style="padding-top:6px"><b>📅 ${md(date)}</b>${open.map(drcEntry).join('')}${okBtn(date, open)}</div>` : '') +
      (done.length ? `<details style="margin-top:6px"><summary class="m" style="cursor:pointer">✓ ${drcL(`확인한 보고 ${done.length}건`, `Шалгасан тайлан ${done.length}`)}</summary>${done.map(drcEntry).join('')}</details>` : '');
    const chkN = (p.checked || []).filter(i => i.date === date).length;
    const badge = (chkN ? `<span class="badge on">✅ ${drcL(`체크 ${chkN}개`, `${chkN} чагт`)}</span> ` : '') +
      (cur.length ? `<span class="badge on">${drcL('보고 글 ✓', 'Тайлан ✓')}</span> ` : '') +
      (old.length ? `<span class="badge" style="background:#2C2111;color:#F6966F">📌 ${drcL(`확인 안 한 지난 보고 ${dates.length}일`, `Шалгаагүй ${dates.length} өдөр`)}</span>` : '');
    return `<div class="card" style="border:2px solid #6B5523"><h3>📋 ${escapeHtml(p.name)} <span class="m">${escapeHtml(p.job || '')}</span> ${badge}</h3>` +
      oldHtml + curHtml + drcGmBoss(gmCard(p.id), date) + `</div>`;
  };
  return people.map(opt.home ? cardHome : card).join('');
}
// ✓ 확인 — 그날 그 사람 보고를 확인 처리(사업장 보고·총매니저 보고) → 다시 그리면 안 보인다
if (typeof document !== 'undefined') document.addEventListener('click', async (e) => {
  const b = e.target.closest && e.target.closest('[data-drcok]');
  if (!b) return;
  e.preventDefault();
  b.disabled = true;
  const date = b.dataset.drcok, jobs = [];
  for (const site of (b.dataset.sites || '').split(',').filter(Boolean))
    jobs.push(api('/daily/boss', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ site, date, boss_ok: true }) }));
  if (b.dataset.gm) jobs.push(api('/gm-daily/boss', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ staff_id: Number(b.dataset.gm), date, boss_ok: true }) }));
  const rs = await Promise.all(jobs.map(j => j.catch(() => null)));
  if (rs.every(r => r && r.ok)) { if (typeof flashSaved === 'function') flashSaved(); render(); }
  else { b.disabled = false; b.textContent = '⚠ ' + drcL('저장 실패 — 다시 누르기', 'Хадгалж чадсангүй'); }
});
