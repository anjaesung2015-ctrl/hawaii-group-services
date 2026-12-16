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
  const head = `<div class="m" style="color:#374151"><b>${m}/${dd}</b> · <b>${escapeHtml(where)}</b> · ${escapeHtml(e.name)} · ${escapeHtml(String(e.at || '').slice(11, 16))}</div>`;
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
  return `<div class="ma" style="display:block;padding:8px 0;border-top:1px solid #e5e7eb">${head}` +
    (nums.length ? `<div style="margin-top:3px">${nums.join(' · ')}</div>` : '') + txt +
    (typeof rplBlock === 'function' ? rplBlock(e.kind, e.id, e.replies) : '') + `</div>`;   // 글마다 답글 (reply.js, 2026-12-16)
}

// 할 일 체크 → 「오늘 한 일」 자동 (2026-12-09). 체크한 할 일 목록 — 일일보고 탭(app.js)에서도 쓴다
function drcCheckedHtml(list, byName, open) {   // open: 체크리스트도 접지 않고 다 보임 (매니저별 카드)
  if (!list || !list.length) return '';
  const line = i => `<div class="hm-txt" style="white-space:pre-wrap;word-break:break-word">✓ ${i.from_boss ? '📌 ' : ''}${escapeHtml(i.title)}</div>`;
  // 내 할 일·지시는 펼쳐 두고, 매일 반복 체크리스트는 개수만 (누르면 펼침) — 같은 날 미가 요청으로 체크리스트 포함
  const items = l => { const todo = l.filter(i => !i.tpl), tpl = l.filter(i => i.tpl);
    if (open) return todo.concat(tpl).map(line).join('');
    return todo.map(line).join('') + (tpl.length ? `<details><summary style="cursor:pointer;color:#15803d;font-size:13px">📋 ${drcL(`체크리스트 완료 ${tpl.length}개`, `Шалгах хуудас ${tpl.length} дууссан`)}</summary>${tpl.map(line).join('')}</details>` : ''); };
  let body;
  if (byName) {
    const names = [...new Set(list.map(i => i.name || ''))];
    body = names.map(n => { const l = list.filter(i => (i.name || '') === n);
      return `<div style="margin-top:5px"><b>👤 ${escapeHtml(n)}</b> <span class="m">${l.length}</span>${items(l)}</div>`; }).join('');
  } else body = items(list);
  return `<div style="margin-top:6px;padding:8px 10px;background:#f0fdf4;border-radius:8px"><div class="lbl">✅ ${drcL('오늘 한 일 — 체크한 것 (자동)', 'Өнөөдөр хийсэн ажил — чагталсан (автомат)')} <span class="cnt">${list.length}</span></div>${body}</div>`;
}

// 총매니저 보고 확인 ✓·코멘트 (예전 「총괄 일일보고」 카드에 있던 것). 저장은 gmd.js gmdBind 가 묶는다
function drcGmBoss(c, date) {
  if (!c || !state.isBoss) return '';
  const [, m, d] = date.split('-').map(Number);
  return `<div class="gmdBoss" style="margin-top:8px;padding-top:8px;border-top:1px dashed #bfdbfe"><div class="lbl">${m}/${d} ${drcL('보고 확인', 'Тайлан шалгах')}</div>` +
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
  const [r, gr] = await Promise.all([api(opt.only ? `/daily/recent?date=${date}` : '/daily/recent?days=14').catch(() => null), api(`/gm-daily?date=${date}`).catch(() => null)]);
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
      return `<div style="padding:8px 0;border-top:1px solid #e5e7eb"><b>📅 ${m}/${dd}</b>` + (opt.noDone ? '' : drcCheckedHtml(chk.filter(i => i.date === dt), false, true) +
          (chk.some(i => i.date === dt) && typeof rplBlock === 'function' ? rplBlock('day', p.id, (p.dayReplies || {})[dt], dt) : '')) +   // 그날 체크한 일에 답글 (2026-12-16)
        mine.filter(e => e.rdate === dt).map(drcEntry).join('') + `</div>`; };
    const top = dates.slice(0, 2), rest = dates.slice(2);
    const fm = mine.length || chk.length;
    // 오늘 체크 개수와 보고 글을 따로 보여 준다 ("오늘 아직"만 있으면 아무것도 안 한 걸로 보인다 — 2026-12-09)
    const chkN = chk.filter(i => i.date === today).length;
    // 0개일 때는 숨긴다 (2026-12-09 대표: "오늘 체크 0개 지워")
    const badge = (chkN ? `<span class="badge on">✅ ${drcL(`오늘 체크 ${chkN}개`, `Өнөөдөр ${chkN} чагт`)}</span> ` : '') +
      (todayN ? `<span class="badge on">${drcL('보고 글 ✓', 'Тайлан ✓')}</span>` : chkN ? `<span class="badge on">${drcL('보고 처리 ✓ (체크)', 'Тайлан ✓ (чагт)')}</span>` : '');   // 「보고 아직」은 안 띄운다 (2026-12-09 대표 요청)
    return `<div class="card" style="border:2px solid #bfdbfe"><h3>📋 ${escapeHtml(p.name)} <span class="m">${escapeHtml(p.job || '')}</span> ${badge}</h3>` +
      (fm ? top.map(day).join('') +
        (rest.length ? `<details><summary style="cursor:pointer;color:#2563eb;margin-top:6px">${drcL(`이전 ${rest.length}일 더 보기`, `Өмнөх ${rest.length} өдөр`)}</summary>${rest.map(day).join('')}</details>` : '')
        : '') +   // 없을 때 문구는 안 띄운다 (2026-12-09 대표 요청)
      drcGmBoss(gmCard(p.id), date) +
      `</div>`;
  };
  return people.map(card).join('');
}
