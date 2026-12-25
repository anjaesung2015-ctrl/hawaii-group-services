// 매니저 KPI 점수 (2026-12 「하와이 그룹 매니저 KPI」 문서)
//   센터 매니저 · 피트니스 매니저 · 총괄 매니저 — KPI 7개, 100점 만점, 매월
//   점수 = 가중치 × 달성률(최대 120%), 총점은 100점에서 자른다
//   종류  up   : 실적 ÷ 목표
//         down : 목표 ÷ 실적 (인건비 비율처럼 낮을수록 좋은 것)
//         cnt  : 건수 — 목표 이하 100%, 목표+1 이면 50%, 그 이상 0%  (오차 0건 같은 목표는 나눌 수 없다)
//   실적이 없으면 0점 (문서: 기록이 없으면 0점)
//   등급 S 90+ / A 75+ / B 60+ / C (60 미만은 대표 면담) — 인센티브는 연동하지 않는다 (2026-12-04 대표 요청으로 뺌)
//
//   대표 체크 KPI 7개 — 경고 기준을 넘으면 빨간색

const ROLES = {
  center: { site: '센터', label: '센터 매니저', label_mn: 'Төвийн менежер', kpis: [
    { key: 'sales', kind: 'up', w: 25, unit: '₮', auto: 'sales', name: '월 매출', name_mn: 'Сарын орлого',
      method: '대관+레슨+대회+매점·테니스샵 (은행·POS 기준). 기본 목표 = 전월 실적 +5%', method_mn: 'Түрээс + хичээл + тэмцээн + дэлгүүр (банк, POS). Үндсэн зорилт = өмнөх сар +5%' },
    { key: 'wd_util', kind: 'up', w: 20, unit: '%', auto: 'wd_util', name: '평일 코트 가동률', name_mn: 'Ажлын өдрийн талбайн ашиглалт',
      method: '평일 예약 시간 ÷ 평일 운영 가능 시간. 첫 달 측정 → 매월 +5%p', method_mn: 'Ажлын өдрийн захиалсан цаг ÷ боломжит цаг. Эхний сар хэмжинэ → сар бүр +5%' },
    { key: 'b2b', kind: 'up', w: 15, unit: '건', target: 2, name: '기업 장기계약 신규', name_mn: 'Байгууллагын урт хугацааны шинэ гэрээ',
      method: '공장·기업과 월·연 대관 계약 체결 건수', method_mn: 'Үйлдвэр, байгууллагатай сар/жилийн түрээсийн гэрээ' },
    { key: 'calls', kind: 'up', w: 10, unit: '곳', target: 40, name: '영업 활동', name_mn: 'Борлуулалтын ажил',
      method: '기업·학교·단체 방문/전화/제안서 (주 10곳 × 4주)', method_mn: 'Байгууллага, сургуульд очсон/залгасан/санал илгээсэн (7 хоногт 10 × 4)' },
    { key: 'events', kind: 'up', w: 15, unit: '건', target: 4, name: '주말 대회·행사 유치', name_mn: 'Амралтын өдрийн тэмцээн, арга хэмжээ',
      method: '대관비 받은 대회·행사 건수', method_mn: 'Түрээсийн төлбөр авсан тэмцээн, арга хэмжээ' },
    { key: 'diff', kind: 'cnt', w: 5, unit: '건', target: 0, auto: 'diff', name: '매출 대조 오차', name_mn: 'Орлогын тулгалтын зөрүү',
      method: 'POS·현금·은행 차이 난 날 (일일보고 정산 차이)', method_mn: 'POS, бэлэн, банкны зөрүүтэй өдөр (өдрийн тайлан)' },
    { key: 'noexp', kind: 'cnt', w: 5, unit: '건', target: 0, name: '앱 미기록 지출', name_mn: 'Апп-д бичээгүй зарлага',
      method: '앱에 안 적은 지출 건수', method_mn: 'Апп-д бичээгүй зарлагын тоо' },
    { key: 'complaint', kind: 'up', w: 5, unit: '%', target: 100, name: '고객 불만 24시간 처리', name_mn: 'Гомдлыг 24 цагт шийдсэн',
      method: '불만 접수 후 24시간 내 처리·보고 비율', method_mn: 'Гомдол ирснээс 24 цагийн дотор шийдэж тайлагнасан хувь' },
  ] },
  fitness: { site: '피트니스', label: '피트니스 매니저', label_mn: 'Фитнесийн менежер', kpis: [
    { key: 'sales', kind: 'up', w: 25, unit: '₮', auto: 'sales', name: '월 매출', name_mn: 'Сарын орлого',
      method: '회원권+기타 판매 (은행·POS 기준). 기본 목표 = 전월 실적 +5%', method_mn: 'Гишүүнчлэл + бусад (банк, POS). Үндсэн зорилт = өмнөх сар +5%' },
    { key: 'renew', kind: 'up', w: 20, unit: '%', target: 60, name: '재등록률', name_mn: 'Дахин бүртгэлийн хувь',
      method: '이번 달 만료 회원 중 재등록 ÷ 이번 달 만료 회원', method_mn: 'Энэ сард дуусах гишүүдээс дахин бүртгүүлсэн ÷ дуусах гишүүд' },
    { key: 'new', kind: 'up', w: 15, unit: '명', target: 40, auto: 'new', name: '신규 회원', name_mn: 'Шинэ гишүүн',
      method: '이번 달 처음 등록한 회원 수', method_mn: 'Энэ сард анх бүртгүүлсэн гишүүд' },
    { key: 'care', kind: 'up', w: 10, unit: '%', target: 70, name: '신규 회원 케어', name_mn: 'Шинэ гишүүний арчилгаа',
      method: '등록 후 30일 안에 8회 이상 방문한 신규 회원 비율', method_mn: 'Бүртгүүлснээс 30 хоногт 8+ удаа ирсэн шинэ гишүүдийн хувь' },
    { key: 'labor', kind: 'down', w: 15, unit: '%', target: 35, name: '인건비 비율', name_mn: 'Цалингийн зардлын хувь',
      method: '피트니스 전체 인건비 ÷ 월 매출 (낮을수록 좋음: 목표 ÷ 실적)', method_mn: 'Фитнесийн нийт цалин ÷ сарын орлого (бага байх тусам сайн)' },
    { key: 'diff', kind: 'cnt', w: 5, unit: '건', target: 0, auto: 'diff', name: '매출 대조 오차', name_mn: 'Орлогын тулгалтын зөрүү',
      method: 'POS·현금·은행 차이 난 날 (일일보고 정산 차이)', method_mn: 'POS, бэлэн, банкны зөрүүтэй өдөр (өдрийн тайлан)' },
    { key: 'noexp', kind: 'cnt', w: 5, unit: '건', target: 0, name: '앱 미기록 지출', name_mn: 'Апп-д бичээгүй зарлага',
      method: '앱에 안 적은 지출 건수', method_mn: 'Апп-д бичээгүй зарлагын тоо' },
    { key: 'facility', kind: 'up', w: 5, unit: '%', target: 100, name: '시설 상태', name_mn: 'Тоног төхөөрөмжийн байдал',
      method: '주 1회 점검표 제출 + 고장 기구 48시간 내 조치 비율', method_mn: '7 хоногт 1 шалгах хуудас + эвдрэлийг 48 цагт засах хувь' },
  ] },
  gm: { site: '전체', label: '총괄 매니저', label_mn: 'Ерөнхий менежер', kpis: [
    { key: 'g_sales', kind: 'up', w: 20, unit: '₮', auto: 'g_sales', name: '그룹 매출', name_mn: 'Группын орлого',
      method: '센터+피트니스 월 매출 합계. 기본 목표 = 두 매니저 매출 목표 합', method_mn: 'Төв + фитнесийн орлогын нийлбэр. Зорилт = хоёр менежерийн зорилтын нийлбэр' },
    { key: 'g_profit', kind: 'up', w: 20, unit: '₮', auto: 'g_profit', name: '그룹 영업이익', name_mn: 'Группын үйл ажиллагааны ашиг',
      method: '매출 − 인건비 − 임대·공과금 − 운영비 (대표 체크의 사업장별 영업이익 합)', method_mn: 'Орлого − цалин − түрээс, ашиглалт − үйл ажиллагааны зардал' },
    { key: 'ontime', kind: 'up', w: 10, unit: '%', target: 95, auto: 'ontime', name: '보고 정시 제출률', name_mn: 'Тайланг цагт нь өгсөн хувь',
      method: '일일보고가 그날 21:00 전에 들어온 비율 (두 사업장, 월~토)', method_mn: 'Өдрийн тайлан тэр өдрийн 21:00-аас өмнө ирсэн хувь (2 газар, Да–Бя)' },
    { key: 'money', kind: 'cnt', w: 15, unit: '건', target: 0, auto: 'money', name: '돈 관리', name_mn: 'Мөнгөний хяналт',
      method: '전체 매출 대조 오차 + 앱 미기록 지출 건수', method_mn: 'Нийт тулгалтын зөрүү + апп-д бичээгүй зарлага' },
    { key: 'att', kind: 'up', w: 5, unit: '%', target: 95, name: '출근 인증 준수율', name_mn: 'Ирцийн баталгаажуулалт',
      method: '출근 15분 내 사진 인증한 비율', method_mn: 'Ирснээс 15 минутад зураг илгээсэн хувь' },
    { key: 'quit', kind: 'cnt', w: 5, unit: '명', target: 1, name: '퇴사자 수', name_mn: 'Ажлаас гарсан хүн',
      method: '이번 달 퇴사자 (1명 이하 만점, 2명 절반, 3명 이상 0점)', method_mn: 'Энэ сард гарсан (1 хүртэл бүтэн, 2 бол хагас, 3+ бол 0)' },
    // 2026-12-10 B2B — 두 사업장 일일보고 B2B 칸과 연결된 월간 KPI(dfield)의 달성률 평균 (그룹 매출 25→20, 정시 제출 15→10)
    { key: 'g_b2b', kind: 'up', w: 10, unit: '%', target: 100, auto: 'g_b2b', name: 'B2B 목표 달성률', name_mn: 'B2B зорилтын биелэлт',
      method: '두 사업장 B2B KPI(연락한 회사·계약·기업회원·대회 팀·후원 제안) 달성률 평균, 각 최대 120% — 일일보고 숫자로 자동', method_mn: 'Хоёр газрын B2B KPI (холбогдсон компани, гэрээ, байгууллагын гишүүн, тэмцээний баг, ивээн тэтгэлгийн санал) биелэлтийн дундаж, тус бүр 120% хүртэл — өдрийн тайлангаас автоматаар' },
    { key: 'orders', kind: 'up', w: 10, unit: '%', target: 90, auto: 'orders', name: '지시사항 완료율', name_mn: 'Даалгаврын гүйцэтгэл',
      method: '대표 지시(📌) 중 완료한 비율 — 매니저 3명 합산', method_mn: 'Захирлын даалгавраас (📌) гүйцэтгэсэн хувь — 3 менежер' },
    { key: 'new_rev', kind: 'up', w: 5, unit: '건', target: 1, name: '새 매출원', name_mn: 'Шинэ орлогын эх үүсвэр',
      method: '기업 B2B 계약, 빈 공간 활용 등 새 매출 프로젝트 실행', method_mn: 'B2B гэрээ, сул талбайг ашиглах зэрэг шинэ төсөл' },
  ] },
};

// 대표 체크 — 직접 넣는 칸 (영업이익·통장·고정비·인건비)
const BOSS_INPUTS = ['profit_c', 'profit_f', 'cash', 'fixed', 'labor'];

const CAP = 1.2;
function rateOf(kind, target, actual) {
  if (actual == null) return null;
  if (kind === 'cnt') {
    const tg = target == null ? 0 : target;
    return actual <= tg ? 1 : actual <= tg + 1 ? 0.5 : 0;
  }
  if (target == null || !(target > 0)) return null;
  if (kind === 'down') return actual <= 0 ? CAP : Math.min(CAP, target / actual);
  return Math.min(CAP, Math.max(0, actual / target));
}
function gradeOf(total) { return total >= 90 ? 'S' : total >= 75 ? 'A' : total >= 60 ? 'B' : 'C'; }

const isMonth = s => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(s || ''));
function prevMonth(m) {
  const [y, mo] = m.split('-').map(Number);
  return mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, '0')}`;
}
function toNum(v, allowNeg) {
  if (v === '' || v == null) return null;
  const n = Number(String(v).replace(/[,\s₮%]/g, ''));
  if (!Number.isFinite(n) || (!allowNeg && n < 0)) return undefined;
  return Math.round(n * 100) / 100;
}
const r1 = x => Math.round(x * 10) / 10;
const wdayOf = d => new Date(d + 'T00:00:00Z').getUTCDay();   // 0=일

module.exports = function mountMgrScore(router, db, { bizToday, daily, notify, bossRowId, monthKpi }) {
  db.exec(`CREATE TABLE IF NOT EXISTS report_mscore (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    role TEXT NOT NULL, month TEXT NOT NULL, kpi TEXT NOT NULL,
    target REAL, actual REAL, staff_id INTEGER,
    updated_at TEXT DEFAULT (datetime('now','localtime')),
    UNIQUE (role, month, kpi)
  )`);
  db.exec(`CREATE TABLE IF NOT EXISTS report_mscore_meta (
    role TEXT NOT NULL, month TEXT NOT NULL,
    base REAL, submitted_at TEXT, boss_ok INTEGER NOT NULL DEFAULT 0, boss_comment TEXT,
    PRIMARY KEY (role, month)
  )`);
  db.exec(`CREATE TABLE IF NOT EXISTS report_boss_check (
    month TEXT NOT NULL, k TEXT NOT NULL, v REAL,
    PRIMARY KEY (month, k)
  )`);

  // 저장할 때마다 한 건씩 쌓이는 기록 (2026-12-07 대표 요청 "KPI 점수도 저장된 거 아래로 쌓이게")
  //   data = { kpis: {키:{target,actual}} 바뀐 것만, total·grade: 저장 뒤 점수, ev: 'submit' | 'boss', ok, comment }
  db.exec(`CREATE TABLE IF NOT EXISTS report_mscore_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    role TEXT NOT NULL,
    month TEXT NOT NULL,
    staff_id INTEGER,
    at TEXT DEFAULT (datetime('now','localtime')),
    data TEXT NOT NULL
  )`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_mscore_log ON report_mscore_log(role, month)`);
  const slogOf = (role, month) => db.prepare("SELECT l.id, l.at, l.data, l.staff_id, u.name FROM report_mscore_log l LEFT JOIN report_users u ON u.id=l.staff_id WHERE l.role=? AND l.month=? ORDER BY l.id DESC")
    .all(role, month).map(l => { let d = {}; try { d = JSON.parse(l.data) || {}; } catch (e) { /* 깨진 값 */ } return { id: l.id, at: String(l.at || '').slice(5, 16), by: l.name || (l.staff_id ? null : '대표'), data: d }; });
  const savedOf = (role, month) => new Map(db.prepare("SELECT kpi, target, actual FROM report_mscore WHERE role=? AND month=?").all(role, month).map(r => [r.kpi, r]));
  const slog = (role, month, sid, data) => db.prepare("INSERT INTO report_mscore_log (role, month, staff_id, data) VALUES (?,?,?,?)").run(role, month, sid ?? null, JSON.stringify(data));

  // 대표 체크 숫자 저장 기록 (2026-12-08 대표 요청 "대표 체크도 저장된 거 아래로") — data = { vals: {칸: 값} 바뀐 것만 }
  db.exec(`CREATE TABLE IF NOT EXISTS report_boss_check_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    month TEXT NOT NULL,
    at TEXT DEFAULT (datetime('now','localtime')),
    data TEXT NOT NULL
  )`);
  const clogOf = month => db.prepare("SELECT id, at, data FROM report_boss_check_log WHERE month=? ORDER BY id DESC").all(month)
    .map(l => { let d = {}; try { d = JSON.parse(l.data) || {}; } catch (e) { /* 깨진 값 */ } return { id: l.id, at: String(l.at || '').slice(5, 16), data: d }; });

  // ---- 업무보고 기록으로 계산하는 값 ----
  const dailyRows = (site, month) => {
    try { return db.prepare("SELECT * FROM report_daily WHERE site=? AND rdate LIKE ?").all(site, month + '-%'); } catch (e) { return []; }
  };
  const salesOf = r => [r.cash, r.card, r.transfer].some(v => v != null) ? (r.cash || 0) + (r.card || 0) + (r.transfer || 0) : null;
  function siteSales(site, month) {
    let sum = 0, n = 0, wd = 0;
    for (const r of dailyRows(site, month)) {
      const s = salesOf(r); if (s == null) continue;
      sum += s; n++;
      const w = wdayOf(r.rdate); if (w >= 1 && w <= 5) wd += s;
    }
    return n ? { value: sum, weekday: wd, days: n } : null;
  }
  const savedActual = (role, month, kpi) => db.prepare("SELECT actual FROM report_mscore WHERE role=? AND month=? AND kpi=?").get(role, month, kpi)?.actual ?? null;
  const bossVal = (month, k) => db.prepare("SELECT v FROM report_boss_check WHERE month=? AND k=?").get(month, k)?.v ?? null;
  // 매니저 (센터·피트니스 매니저와 총매니저)
  function managers() {
    return db.prepare("SELECT id, name FROM report_users WHERE is_active=1 AND role='staff' AND job IS NOT NULL").all()
      .map(u => ({ ...u, site: daily.managerSite(u.id) })).filter(u => u.site);
  }
  // 월~토 중 기한이 지난 날 (이번 달이면 어제까지)
  function dueDays(month) {
    const today = bizToday();
    const [y, m] = month.split('-').map(Number);
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const out = [];
    for (let d = 1; d <= last; d++) {
      const ds = `${month}-${String(d).padStart(2, '0')}`;
      if (ds >= today) break;
      if (wdayOf(ds) !== 0) out.push(ds);
    }
    return out;
  }

  function autoOf(role, key, month) {
    const site = ROLES[role].site;
    if (key === 'sales') { const s = siteSales(site, month); return s ? { value: s.value, note: s.days } : null; }
    if (key === 'diff') {
      const rows = dailyRows(site, month).filter(r => r.pos_diff != null);
      return rows.length ? { value: rows.filter(r => r.pos_diff !== 0).length, note: rows.length } : null;
    }
    if (key === 'new') {
      const rows = dailyRows(site, month).filter(r => r.new_members != null);
      return rows.length ? { value: rows.reduce((a, r) => a + r.new_members, 0), note: rows.length } : null;
    }
    if (key === 'wd_util') {
      const rows = dailyRows(site, month).filter(r => r.court_util != null && wdayOf(r.rdate) >= 1 && wdayOf(r.rdate) <= 5);
      return rows.length ? { value: r1(rows.reduce((a, r) => a + r.court_util, 0) / rows.length), note: rows.length } : null;
    }
    if (key === 'g_sales') {
      const v = ['center', 'fitness'].map(r => actualOf(r, 'sales', month)).filter(x => x != null);
      return v.length ? { value: v.reduce((a, b) => a + b, 0), note: v.length } : null;
    }
    if (key === 'g_profit') {
      const a = bossVal(month, 'profit_c'), b = bossVal(month, 'profit_f');
      return (a != null && b != null) ? { value: a + b } : null;
    }
    if (key === 'money') {
      const v = [];
      for (const r of ['center', 'fitness']) for (const k of ['diff', 'noexp']) { const x = actualOf(r, k, month); if (x != null) v.push(x); }
      return v.length ? { value: v.reduce((a, b) => a + b, 0) } : null;
    }
    if (key === 'ontime') {
      const days = dueDays(month);
      if (!days.length) return null;
      const sites = ['센터', '피트니스'].filter(s => daily.SITES.includes(s));
      let ok = 0;
      for (const s of sites) for (const r of dailyRows(s, month)) {
        if (!days.includes(r.rdate) || !r.submitted_at) continue;
        if (r.submitted_at.slice(0, 10) === r.rdate && r.submitted_at.slice(11, 16) <= '21:00') ok++;
      }
      const due = days.length * sites.length;
      return { value: r1(ok / due * 100), note: `${ok}/${due}` };
    }
    if (key === 'g_b2b') {
      // 월간 KPI 중 일일보고 추가 칸과 연결된 것(src dfield_*) — 목표가 있는 것만. 실적이 없으면 0%
      if (!monthKpi) return null;
      const rates = [];
      for (const s of ['센터', '피트니스']) {
        let v; try { v = monthKpi.view(s, month); } catch (e) { continue; }
        for (const it of v.items) {
          if (![].concat(it.src || []).some(x => /^dfield_\d+$/.test(x)) || !(it.target > 0)) continue;
          rates.push(Math.min(120, (it.actual || 0) / it.target * 100));
        }
      }
      return rates.length ? { value: r1(rates.reduce((a, b) => a + b, 0) / rates.length), note: rates.length } : null;
    }
    if (key === 'orders') {
      const ids = managers().map(u => u.id);
      if (!ids.length) return null;
      const q = db.prepare(`SELECT COUNT(*) n, COALESCE(SUM(done),0) d FROM report_items WHERE from_boss=1 AND item_date LIKE ? AND staff_id IN (${ids.map(() => '?').join(',')})`);
      let row; try { row = q.get(month + '-%', ...ids); } catch (e) { return null; }
      return row.n ? { value: r1(row.d / row.n * 100), note: `${row.d}/${row.n}` } : null;
    }
    return null;
  }
  // 실적: 직접 넣은 값이 우선, 없으면 자동
  function actualOf(role, key, month) {
    const m = savedActual(role, month, key);
    if (m != null) return m;
    const k = ROLES[role].kpis.find(x => x.key === key);
    if (!k || !k.auto) return null;
    const a = autoOf(role, k.auto, month);
    return a ? a.value : null;
  }
  // 기본 목표
  function defTarget(role, k, month) {
    if (k.key === 'sales') {
      const p = actualOf(role, 'sales', prevMonth(month));
      return p != null ? Math.round(p * 1.05) : null;
    }
    if (k.key === 'g_sales') {
      const a = targetOf('center', 'sales', month), b = targetOf('fitness', 'sales', month);
      return (a != null && b != null) ? a + b : null;
    }
    return k.target ?? null;
  }
  function targetOf(role, key, month) {
    const t = db.prepare("SELECT target FROM report_mscore WHERE role=? AND month=? AND kpi=?").get(role, month, key)?.target;
    if (t != null) return t;
    return defTarget(role, ROLES[role].kpis.find(x => x.key === key), month);
  }

  function view(role, month) {
    const R = ROLES[role];
    const saved = new Map(db.prepare("SELECT kpi, target, actual FROM report_mscore WHERE role=? AND month=?").all(role, month).map(r => [r.kpi, r]));
    let total = 0, missing = 0;
    const items = R.kpis.map(k => {
      const s = saved.get(k.key);
      const def = defTarget(role, k, month);
      const target = (s && s.target != null) ? s.target : def;
      const manual = s ? s.actual : null;
      const a = k.auto ? autoOf(role, k.auto, month) : null;
      const actual = manual != null ? manual : (a ? a.value : null);
      const rate = rateOf(k.kind, target, actual);
      const pts = rate == null ? 0 : r1(k.w * rate);
      if (actual == null) missing++;
      total += pts;
      return { ...k, target, def_target: def, manual, actual, auto_val: a ? a.value : null, auto_note: a ? (a.note ?? null) : null,
        rate: rate == null ? null : Math.round(rate * 1000) / 10, pts };
    });
    total = Math.min(100, r1(total));
    const grade = gradeOf(total);
    const meta = db.prepare("SELECT * FROM report_mscore_meta WHERE role=? AND month=?").get(role, month) || {};
    return { role, site: R.site, label: R.label, label_mn: R.label_mn, month, items, total, grade, missing,
      submitted_at: meta.submitted_at || null, boss_ok: !!meta.boss_ok, boss_comment: meta.boss_comment || '' };
  }

  // 대표 체크 7개
  function bossView(month) {
    const pm = prevMonth(month);
    const sites = [['센터', 'center', 'profit_c'], ['피트니스', 'fitness', 'profit_f']];
    const inp = {}; for (const k of BOSS_INPUTS) inp[k] = bossVal(month, k);
    const sales = sites.map(([site, role]) => {
      const cur = actualOf(role, 'sales', month), prev = actualOf(role, 'sales', pm);
      const chg = (cur != null && prev > 0) ? r1((cur - prev) / prev * 100) : null;
      return { site, cur, prev, chg, warn: chg != null && chg <= -10 };
    });
    const profit = sites.map(([site, , k]) => {
      const cur = inp[k], prev = bossVal(pm, k);
      return { site, cur, prev, warn: cur != null && prev != null && cur < 0 && prev < 0 };
    });
    const cashM = (inp.cash != null && inp.fixed > 0) ? r1(inp.cash / inp.fixed) : null;
    const gs = sales.reduce((a, s) => s.cur != null ? (a || 0) + s.cur : a, null);
    const labor = (inp.labor != null && gs > 0) ? r1(inp.labor / gs * 100) : null;
    let wd = 0, all = 0;
    for (const [site] of sites) { const s = siteSales(site, month); if (s) { wd += s.weekday; all += s.value; } }
    const wdShare = all > 0 ? r1(wd / all * 100) : null;
    let diffs = 0, diffSeen = false;
    for (const [site] of sites) for (const r of dailyRows(site, month)) if (r.pos_diff != null) { diffSeen = true; if (r.pos_diff !== 0) diffs++; }
    const scores = Object.keys(ROLES).map(role => { const v = view(role, month); return { role, label: v.label, label_mn: v.label_mn, total: v.total, grade: v.grade, warn: v.total < 70 }; });
    return { month, inputs: inp, rows: [
      { key: 'sales', sites: sales, warn: sales.some(s => s.warn) },
      { key: 'profit', sites: profit, warn: profit.some(s => s.warn) },
      { key: 'cash', value: cashM, warn: cashM != null && cashM < 2 },
      { key: 'labor', value: labor, warn: labor != null && labor > 35 },
      { key: 'weekday', value: wdShare, warn: wdShare != null && wdShare < 30 },
      { key: 'diff', value: diffSeen ? diffs : null, warn: diffs >= 1 },
      { key: 'scores', scores, warn: scores.some(s => s.warn) },
    ] };
  }

  // ---- 권한 ----
  //   대표·사장님: 전부 보고 목표·실적·기준액·확인
  //   총매니저: 세 장 다 보고, 총괄 실적만 입력
  //   사업장 매니저: 자기 것만 보고 실적 입력
  function access(req) {
    if (req.rsess.isBoss) return { see: Object.keys(ROLES), edit: Object.keys(ROLES), boss: true };
    const s = daily.managerSite(Number(req.rsess.staff_id));
    if (s === '전체') return { see: Object.keys(ROLES), edit: ['gm'], boss: false };
    const role = Object.keys(ROLES).find(r => ROLES[r].site === s);
    return role ? { see: [role], edit: [role], boss: false } : { see: [], edit: [], boss: false };
  }

  router.get('/mscore', (req, res) => {
    const month = String(req.query.month || bizToday().slice(0, 7));
    if (!isMonth(month)) return res.status(400).json({ error: 'bad_month' });
    const ac = access(req);
    if (!ac.see.length) return res.status(403).json({ error: 'manager_only' });
    res.json({ month, current: bizToday().slice(0, 7), boss: ac.boss, editable: ac.edit, cards: ac.see.map(r => ({ ...view(r, month), log: slogOf(r, month) })) });
  });

  // 저장: 매니저는 실적만, 대표는 목표·실적
  router.put('/mscore', (req, res) => {
    const b = req.body || {};
    const month = String(b.month || '');
    if (!isMonth(month)) return res.status(400).json({ error: 'bad_month' });
    const ac = access(req);
    if (!ROLES[b.role] || !ac.edit.includes(b.role)) return res.status(403).json({ error: 'forbidden' });
    const vals = [];
    for (const it of Array.isArray(b.items) ? b.items : []) {
      const k = ROLES[b.role].kpis.find(x => x.key === it?.key);
      if (!k) return res.status(400).json({ error: 'bad_kpi', key: it?.key });
      const actual = toNum(it.actual), target = ac.boss ? toNum(it.target) : null;
      if (actual === undefined || target === undefined) return res.status(400).json({ error: 'bad_number', key: k.key });
      vals.push([k.key, target, actual]);
    }
    const sid = req.rsess.isBoss ? null : Number(req.rsess.staff_id);
    const before = savedOf(b.role, month);
    db.transaction(() => {
      for (const [kpi, target, actual] of vals) {
        if (ac.boss) {
          db.prepare(`INSERT INTO report_mscore (role, month, kpi, target, actual, staff_id) VALUES (?,?,?,?,?,?)
            ON CONFLICT(role, month, kpi) DO UPDATE SET target=excluded.target, actual=excluded.actual, staff_id=excluded.staff_id, updated_at=datetime('now','localtime')`)
            .run(b.role, month, kpi, target, actual, sid);
        } else {
          db.prepare(`INSERT INTO report_mscore (role, month, kpi, actual, staff_id) VALUES (?,?,?,?,?)
            ON CONFLICT(role, month, kpi) DO UPDATE SET actual=excluded.actual, staff_id=excluded.staff_id, updated_at=datetime('now','localtime')`)
            .run(b.role, month, kpi, actual, sid);
        }
      }
    })();
    const after = savedOf(b.role, month);
    const kpis = {};
    for (const [k, r] of after) {
      const o = before.get(k) || {};
      if ((r.target ?? null) !== (o.target ?? null) || (r.actual ?? null) !== (o.actual ?? null)) kpis[k] = { target: r.target ?? null, actual: r.actual ?? null };
    }
    const card = view(b.role, month);
    if (Object.keys(kpis).length) slog(b.role, month, sid, { kpis, total: card.total, grade: card.grade });
    res.json({ ok: true, card: { ...card, log: slogOf(b.role, month) } });
  });

  // 매니저 제출 → 대표에게 알림
  router.post('/mscore/submit', async (req, res) => {
    const b = req.body || {};
    const month = String(b.month || '');
    if (!isMonth(month)) return res.status(400).json({ error: 'bad_month' });
    const ac = access(req);
    if (ac.boss || !ROLES[b.role] || !ac.edit.includes(b.role)) return res.status(403).json({ error: 'forbidden' });
    db.prepare(`INSERT INTO report_mscore_meta (role, month, submitted_at) VALUES (?,?,datetime('now','localtime'))
      ON CONFLICT(role, month) DO UPDATE SET submitted_at=excluded.submitted_at`).run(b.role, month);
    const v = view(b.role, month);
    slog(b.role, month, Number(req.rsess.staff_id), { ev: 'submit', total: v.total, grade: v.grade });
    let notified = false;
    if (notify) {
      try { await notify(bossRowId(), `📊 ${req.rsess.name || ''} — ${v.label} ${month} KPI ${v.total}점 (${v.grade})`, 'KPI 점수', { link: `go:mscore:${month}:${b.role}` }); notified = true; } catch (e) { /* 알림 실패해도 제출은 된다 */ }
    }
    res.json({ ok: true, notified, card: v });
  });

  // 대표 확인·코멘트
  router.patch('/mscore/boss', (req, res) => {
    if (!req.rsess.isBoss) return res.status(403).json({ error: 'boss_only' });
    const b = req.body || {};
    const month = String(b.month || '');
    if (!isMonth(month) || !ROLES[b.role]) return res.status(400).json({ error: 'bad_input' });
    db.prepare(`INSERT INTO report_mscore_meta (role, month, boss_ok, boss_comment) VALUES (?,?,?,?)
      ON CONFLICT(role, month) DO UPDATE SET boss_ok=excluded.boss_ok, boss_comment=excluded.boss_comment`)
      .run(b.role, month, b.boss_ok ? 1 : 0, String(b.boss_comment || '').slice(0, 500));
    slog(b.role, month, null, { ev: 'boss', ok: b.boss_ok ? 1 : 0, comment: String(b.boss_comment || '').slice(0, 500) });
    res.json({ ok: true, card: view(b.role, month) });
  });

  // 대표 체크
  router.get('/mscore/check', (req, res) => {
    if (!req.rsess.isBoss) return res.status(403).json({ error: 'boss_only' });
    const month = String(req.query.month || bizToday().slice(0, 7));
    if (!isMonth(month)) return res.status(400).json({ error: 'bad_month' });
    res.json({ ...bossView(month), log: clogOf(month) });
  });
  router.put('/mscore/check', (req, res) => {
    if (!req.rsess.isBoss) return res.status(403).json({ error: 'boss_only' });
    const b = req.body || {};
    const month = String(b.month || '');
    if (!isMonth(month)) return res.status(400).json({ error: 'bad_month' });
    const vals = [];
    for (const k of BOSS_INPUTS) {
      if (!(k in (b.inputs || {}))) continue;
      const v = toNum(b.inputs[k], k.startsWith('profit'));   // 영업이익은 적자(음수) 가능
      if (v === undefined) return res.status(400).json({ error: 'bad_number', key: k });
      vals.push([k, v]);
    }
    const up = db.prepare(`INSERT INTO report_boss_check (month, k, v) VALUES (?,?,?) ON CONFLICT(month, k) DO UPDATE SET v=excluded.v`);
    const changed = {};
    for (const [k, v] of vals) if ((bossVal(month, k) ?? null) !== (v ?? null)) changed[k] = v;
    db.transaction(() => { for (const [k, v] of vals) up.run(month, k, v); })();
    if (Object.keys(changed).length) db.prepare("INSERT INTO report_boss_check_log (month, data) VALUES (?,?)").run(month, JSON.stringify({ vals: changed }));
    res.json({ ...bossView(month), log: clogOf(month) });
  });

  return { view, bossView };
};
module.exports.ROLES = ROLES;
module.exports.rateOf = rateOf;
module.exports.gradeOf = gradeOf;
