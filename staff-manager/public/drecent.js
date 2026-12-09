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
  const where = e.kind === 'gm' ? drcL('총괄', 'Ерөнхий') : t(SITE_KEY[e.site] || 'siteFit');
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
  return `<div class="ma" style="padding:8px 0;border-top:1px solid #e5e7eb">${head}` +
    (nums.length ? `<div style="margin-top:3px">${nums.join(' · ')}</div>` : '') + txt + `</div>`;
}

async function drcHtml() {
  const r = await api('/daily/recent?days=14').catch(() => null);
  const j = r && r.ok ? await r.json().catch(() => null) : null;
  if (!j) return '';
  const list = j.items || [];
  // 2026-12-09 대표 요청: "미가·구엔·톨가는 따로 보이게" — 사람마다 카드 하나 (보고 없어도 카드는 보임)
  const people = (j.managers || []).map(m => ({ id: m.id, name: m.name, job: m.job }));
  for (const e of list) if (!people.some(p => p.id === e.staff_id)) people.push({ id: e.staff_id, name: e.name, job: '' });
  const today = kst(0);
  const card = p => {
    const mine = list.filter(e => e.staff_id === p.id);
    const todayN = mine.filter(e => e.rdate === today).length;
    const top = mine.slice(0, 2), rest = mine.slice(2);
    const badge = todayN ? `<span class="badge on">${drcL('오늘 보고 ✓', 'Өнөөдөр ✓')}</span>` : `<span class="badge">${drcL('오늘 아직', 'Өнөөдөр хараахан')}</span>`;
    return `<div class="card" style="border:2px solid #bfdbfe"><h3>📋 ${escapeHtml(p.name)} <span class="m">${escapeHtml(p.job || '')}</span> ${badge}</h3>` +
      (mine.length ? top.map(drcEntry).join('') +
        (rest.length ? `<details><summary style="cursor:pointer;color:#2563eb;margin-top:6px">${drcL(`이전 보고 ${rest.length}건 더 보기`, `Өмнөх ${rest.length} тайлан`)}</summary>${rest.map(drcEntry).join('')}</details>` : '')
        : `<div class="m">${drcL('최근 14일 동안 올린 일일보고가 없습니다.', 'Сүүлийн 14 хоногт тайлан ирээгүй.')}</div>`) +
      `</div>`;
  };
  return people.map(card).join('');
}
