// 「오늘」 화면 위쪽 직무별 안내 (2026-12-24 대표 요청)
//   청소: 락스 안전 안내(맨 위 고정) · 대회·대관 날 버튼 / 트레이너: 오늘의 운동 요일 주제 / 직원: 부족한 물건 알리기
//   함수 이름은 jbc 로 시작 (전역 충돌 방지)
const JBC_CLEAN = ['피트-청소', '센터-청소'];
const JBC_WOD = {   // 요일(1=월) → 오늘의 운동. 각 20분
  1: { ko: ['하체', '덤벨 스쿼트 12회 → 런지 한쪽 10회 → 플랭크 30초, 3바퀴'], mn: ['Доод бие', 'Гантельтэй суулт 12 удаа → Урагш гишгэлт (lunge) тал бүр 10 удаа → Планк 30 секунд, 3 тойрог'] },
  2: { ko: ['가슴·등', '덤벨 프레스 12회 → 시티드 로우 12회 → 푸시업 8회, 3바퀴'], mn: ['Цээж, нуруу', 'Гантель шахалт 12 удаа → Сууж татах (seated row) 12 удаа → Түлхэлт (push-up) 8 удаа, 3 тойрог'] },
  3: { ko: ['조용한 하이록스', '자전거 3분 → 스쿼트 15회 → 덤벨 들고 걷기 40m → 플랭크 30초, 3바퀴 (점프·기구 던지기 금지)'], mn: ['Чимээгүй Hyrox', 'Дугуй 3 минут → Суулт 15 удаа → Гантель барьж алхах 40 м → Планк 30 секунд, 3 тойрог (үсрэх, хэрэгсэл шидэхийг хориглоно)'] },
  4: { ko: ['어깨·코어', '숄더프레스 10회 → 버드독 한쪽 10회 → 사이드 플랭크 한쪽 20초, 3바퀴'], mn: ['Мөр, гол булчин (core)', 'Мөрний шахалт (shoulder press) 10 удаа → Bird dog тал бүр 10 удаа → Хажуугийн планк тал бүр 20 секунд, 3 тойрог'] },
  5: { ko: ['전신', '스쿼트 10회 → 로우 10회 → 숄더프레스 10회, 12분 반복'], mn: ['Бүх бие', 'Суулт 10 удаа → Татах (row) 10 удаа → Мөрний шахалт (shoulder press) 10 удаа, 12 минут давтах'] },
  6: { ko: ['회복', '가벼운 자전거 5분 → 고관절·가슴·종아리 스트레칭 각 40초, 2바퀴'], mn: ['Сэргээлт', 'Хөнгөн дугуй 5 минут → Ташаа, цээж, шилбэний сунгалт тус бүр 40 секунд, 2 тойрог'] },
};
const jbcL = (ko, mn) => LANG === 'mn' ? mn : ko;
// 지금 보는 사람의 직무 — 대표가 직원을 골랐으면 그 직원 것
const jbcJob = () => state.isBoss ? ((state.asCtx && state.asCtx.job) || null) : state.myJob;
function jbcDow(iso) { const [y, m, d] = String(iso).split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); }

function jbcSafety() {
  return `<div class="jbcSafe" id="jbcSafe" data-notr>⚠️ ${jbcL('락스를 변기 세제나 다른 세제와 절대 섞지 않기 (독한 가스)', 'Хлортой бодисыг өөр бодистой хэзээ ч холихгүй (хорт хий)')}</div>`;
}
function jbcWod(date) {
  const dow = jbcDow(date), w = JBC_WOD[dow], L = LANG === 'mn' ? 'mn' : 'ko';
  const row = (d) => `<div class="jbcRow${d === dow ? ' on' : ''}"><b>${t('dow' + d)} · ${escapeHtml(JBC_WOD[d][L][0])}</b><br>${escapeHtml(JBC_WOD[d][L][1])}</div>`;
  return `<div class="card" data-notr><h3>🏋️ ${jbcL('오늘의 운동', 'Өнөөдрийн дасгал')} <span class="m">${jbcL('20분', '20 минут')}</span></h3>` +
    (w ? `<div class="jbcToday"><b>${escapeHtml(w[L][0])}</b><div>${escapeHtml(w[L][1])}</div></div>` : `<div class="m">${jbcL('일요일은 쉽니다', 'Ням гарагт амарна')}</div>`) +
    `<details class="jbcWeek"><summary>${jbcL('일주일 전체 보기', '7 хоногийн бүх дасгал')}</summary>${[1, 2, 3, 4, 5, 6].map(row).join('')}</details></div>`;
}
function jbcEvent(ev) {
  if (!ev || !ev.show) return '';
  return `<button type="button" class="jbcEv${ev.on ? ' on' : ''}" id="jbcEv" data-on="${ev.on ? 1 : 0}">🏆 ${ev.on
    ? jbcL('오늘은 대회·대관 날 ✓ (다시 누르면 끄기)', 'Өнөөдөр тэмцээн, түрээсийн өдөр ✓ (дахин дарж болиулна)')
    : jbcL('오늘 대회·대관이 있으면 누르기', 'Өнөөдөр тэмцээн, түрээс байвал дарна уу')}</button>`;
}
function jbcLack(list) {
  const rows = (list || []).map(x => `<div class="m">${x.done_at ? '✅' : '⏳'} ${escapeHtml(String(x.created_at).slice(5, 16).replace('-', '/'))} · ${escapeHtml(x.text)}</div>`).join('');
  return `<div class="card" data-notr><h3>📦 ${jbcL('부족한 물건 알리기', 'Дутуу бараа мэдэгдэх')}</h3>
    <div class="repadd"><input id="jbcLackIn" maxlength="200" placeholder="${jbcL('예: 휴지 2개 남음', 'Жишээ: ариун цэврийн цаас 2 үлдсэн')}"><button id="jbcLackBtn">${jbcL('구엔에게 보내기', 'Нгуенд илгээх')}</button></div>
    <div class="m" id="jbcLackMsg"></div>${rows}</div>`;
}
async function jbcHtml() {
  const job = jbcJob(), date = itemDateFor('today');
  if (!job) return { top: '', cards: '' };
  const live = !state.isBoss && (state.dayOffset || 0) === 0;
  const staff = live && !state.managerSite;
  const j = async (p) => { try { const r = await api(p); return r.ok ? await r.json() : null; } catch (e) { return null; } };
  const [ev, lack] = await Promise.all([live && job === '센터-청소' ? j('/eventday') : null, staff ? j('/stock/lack') : null]);
  const pts = live && typeof ptsCard === 'function' ? await ptsCard() : '';   // 내 점수 (points.js)
  return {
    top: JBC_CLEAN.includes(job) ? jbcSafety() : '',
    cards: pts + jbcEvent(ev) + (job === '피트-트레이너' ? jbcWod(date) : '') + (staff ? jbcLack(lack) : ''),
  };
}
function jbcBind(root) {
  const safe = root.querySelector('#jbcSafe');
  if (safe) {   // 머리줄(이것도 위에 고정) 바로 아래에 붙는다
    const h = document.querySelector('#appView header');
    safe.style.top = (h ? h.offsetHeight : 0) + 'px';
  }
  const post = (p, body) => api(p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
  const ev = root.querySelector('#jbcEv');
  if (ev) ev.onclick = async () => { ev.disabled = true; const r = await post('/eventday', { on: ev.dataset.on !== '1' }); if (r && r.ok) render(); else ev.disabled = false; };
  const btn = root.querySelector('#jbcLackBtn'), inp = root.querySelector('#jbcLackIn');
  if (btn && inp) {
    btn.onclick = async () => {
      const text = inp.value.trim();
      if (!text) { inp.focus(); return; }
      btn.disabled = true;
      const r = await post('/stock/lack', { text });
      btn.disabled = false;
      if (r && r.ok) { flashSaved(); render(); }
      else { const m = root.querySelector('#jbcLackMsg'); m.textContent = jbcL('보내지 못했습니다. 다시 눌러 주세요', 'Илгээж чадсангүй. Дахин дарна уу'); m.style.color = '#F87171'; }
    };
    inp.onkeydown = e => { if (e.key === 'Enter') btn.onclick(); };
  }
}
