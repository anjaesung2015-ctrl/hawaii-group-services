'use strict';
// 월간 KPI — 사업장(하와이클럽=센터, 하와이피트니스=피트니스)마다 한 달에 KPI 8개.
// 목표·실적만 저장하고, 달성률·상태는 그때그때 계산한다.
//   달성률: 높을수록 = 실적 ÷ 목표 / 낮을수록 = 실적 ≤ 목표면 100%, 아니면 목표 ÷ 실적
//   목표나 실적이 비면 달성률·상태도 빈칸. 상태: 100% 이상 달성 · 80~99% 주의 · 80% 미만 미달
// 볼 수 있는 사람·사업장은 일일보고와 같다(대표·사장님·총매니저=두 곳, 매니저=자기 사업장).

const UP = 'up', DOWN = 'down';
// target: 기본 목표(없으면 직접 입력). auto: 실적을 계산으로 채우는 항목
const CATALOG = {
  '센터': { label: '하와이클럽', label_mn: 'Хавай клуб', kpis: [
    { key: 'sales', src: ['daily_sales'], name: '월 총매출', name_mn: 'Сарын нийт орлого', unit: '₮', dir: UP, area: 'sales', method: '코트 대관+레슨+테니스샵+카페 합계', method_mn: 'Талбай түрээс + хичээл + теннисний дэлгүүр + кафе нийлбэр', owner: '대표', owner_mn: 'Захирал', ex: '코트 2,000만 + 레슨 1,800만 + 샵 700만 + 카페 500만 = 5,000만₮', ex_mn: 'талбай 20 сая + хичээл 18 сая + дэлгүүр 7 сая + кафе 5 сая = 50 сая₮' },
    { key: 'court_util', src: ['staff_court', 'daily_court'], name: '코트 가동률', name_mn: 'Талбайн ашиглалт', unit: '%', dir: UP, area: 'ops', target: 60, method: '예약된 코트 시간 ÷ 운영 가능 시간 ×100', method_mn: 'Захиалсан цаг ÷ ажиллах боломжтой цаг ×100', owner: '프런트', owner_mn: 'Ресепшн', ex: '운영 가능 300시간 중 예약 186시간 → 62%', ex_mn: 'боломжит 300 цагаас 186 цаг захиалсан → 62%' },
    { key: 'lesson_students', src: ['coach_students', 'staff_lesson_paid'], name: '레슨생 수', name_mn: 'Хичээлийн суралцагч', unit: '명', dir: UP, area: 'customer', method: '이번 달 레슨비 낸 인원', method_mn: 'Энэ сард хичээлийн төлбөр төлсөн хүн', owner: '코치', owner_mn: 'Дасгалжуулагч', ex: '이번 달 레슨비 낸 사람 42명 → 42', ex_mn: 'энэ сард хичээлийн төлбөр төлсөн 42 хүн → 42' },
    { key: 'new_students', src: ['coach_new', 'staff_lesson_new', 'daily_new'], name: '신규 레슨생', name_mn: 'Шинэ суралцагч', unit: '명', dir: UP, area: 'customer', method: '이번 달 처음 등록한 인원', method_mn: 'Энэ сард анх бүртгүүлсэн хүн', owner: '프런트', owner_mn: 'Ресепшн', ex: '이번 달 처음 등록한 사람 8명 → 8', ex_mn: 'энэ сард анх бүртгүүлсэн 8 хүн → 8' },
    { key: 'lesson_renew', src: ['coach_renew', 'staff_lesson_renew'], name: '레슨 재등록률', name_mn: 'Хичээлийн сунгалт', unit: '%', dir: UP, area: 'customer', target: 70, method: '지난달 레슨생 중 이번 달도 등록한 비율', method_mn: 'Өнгөрсөн сарын суралцагчдаас энэ сард дахин бүртгүүлсэн хувь', owner: '코치', owner_mn: 'Дасгалжуулагч', ex: '지난달 레슨생 40명 중 30명이 이번 달도 등록 → 75%', ex_mn: 'өнгөрсөн сарын 40 суралцагчаас 30 нь дахин бүртгүүлсэн → 75%' },
    { key: 'shop_sales', src: ['staff_shop'], name: '테니스샵 매출', name_mn: 'Теннисний дэлгүүрийн орлого', unit: '₮', dir: UP, area: 'sales', method: '옷·라켓·스트링·스트링 작업·용품 합계', method_mn: 'Хувцас, ракет, утас, утас солих, хэрэгслийн нийлбэр', owner: '샵 담당', owner_mn: 'Дэлгүүр хариуцагч', ex: '라켓 300만 + 스트링 작업 120만 + 옷·용품 180만 = 600만₮', ex_mn: 'ракет 3 сая + утас солих 1.2 сая + хувцас, хэрэгсэл 1.8 сая = 6 сая₮' },
    { key: 'cafe_sales', src: ['staff_cafe'], name: '코코카페 매출', name_mn: 'Коко кафены орлого', unit: '₮', dir: UP, area: 'sales', method: '코코카페 음료·음식 매출 합계 (직원 「오늘 숫자」 합)', method_mn: 'Коко кафены ундаа, хоолны орлогын нийлбэр (ажилтны «өнөөдрийн тоо»-ны нийлбэр)', owner: '카페 담당', owner_mn: 'Кафе хариуцагч', ex: '하루 평균 30만 × 26일 = 780만₮', ex_mn: 'өдөрт дунджаар 300 мянга × 26 өдөр = 7.8 сая₮' },
    { key: 'cafe_guests', src: ['staff_cafe_guests'], name: '코코카페 하루 평균 손님', name_mn: 'Коко кафены өдрийн дундаж зочин', unit: '명', dir: UP, area: 'customer', method: '한 달 손님(계산 건수) 합계 ÷ 입력한 날 수', method_mn: 'Сарын нийт зочин (тооцооны тоо) ÷ оруулсан өдөр', owner: '카페 담당', owner_mn: 'Кафе хариуцагч', ex: '한 달 1,170명 ÷ 26일 = 45명', ex_mn: 'сард 1,170 зочин ÷ 26 өдөр = 45' },
    { key: 'events', src: ['staff_events'], name: '대회·이벤트 개최', name_mn: 'Тэмцээн, арга хэмжээ', unit: '회', dir: UP, area: 'ops', target: 1, method: '클럽 대회·동호인 이벤트·단체 대관 행사', method_mn: 'Клубын тэмцээн, сонирхогчдын арга хэмжээ, бүлгийн түрээс', owner: '대표', owner_mn: 'Захирал', ex: '동호인 대회 1회 + 단체 대관 행사 1회 → 2', ex_mn: 'сонирхогчдын тэмцээн 1 + бүлгийн түрээс 1 → 2' },
    { key: 'complaints', src: ['staff_complaints', 'daily_complaints'], name: '고객 불만 건수', name_mn: 'Үйлчлүүлэгчийн гомдол', unit: '건', dir: DOWN, area: 'customer', target: 3, method: '전화·카톡·현장 접수 불만', method_mn: 'Утас, чат, газар дээр ирсэн гомдол', owner: '매니저', owner_mn: 'Менежер', ex: '전화 1건 + 카톡 2건 → 3 (목표 3 이하면 달성)', ex_mn: 'утас 1 + чат 2 → 3 (зорилт 3-аас бага буюу тэнцүү бол хүрсэн)' },
  ] },
  '피트니스': { label: '하와이피트니스', label_mn: 'Хавай фитнес', kpis: [
    { key: 'sales', src: ['daily_sales'], name: '월 총매출', name_mn: 'Сарын нийт орлого', unit: '₮', dir: UP, area: 'sales', method: '회원권+일일권+음료·용품 합계', method_mn: 'Гишүүнчлэл + өдрийн эрх + ундаа, хэрэгслийн нийлбэр', owner: '매니저', owner_mn: 'Менежер', ex: '회원권 2,500만 + 일일권 300만 + 음료·용품 200만 = 3,000만₮', ex_mn: 'гишүүнчлэл 25 сая + өдрийн эрх 3 сая + ундаа, хэрэгсэл 2 сая = 30 сая₮' },
    { key: 'new_members', src: ['staff_new', 'daily_new'], name: '신규 가입자', name_mn: 'Шинэ гишүүн', unit: '명', dir: UP, area: 'customer', method: '이번 달 처음 회원권 산 인원', method_mn: 'Энэ сард анх гишүүнчлэл авсан хүн', owner: '프런트', owner_mn: 'Ресепшн', ex: '이번 달 처음 회원권 산 사람 35명 → 35', ex_mn: 'энэ сард анх гишүүнчлэл авсан 35 хүн → 35' },
    { key: 'renew', src: ['staff_renew'], name: '회원 재등록률', name_mn: 'Гишүүнчлэлийн сунгалт', unit: '%', dir: UP, area: 'customer', target: 60, method: '이번 달 만료 회원 중 재결제 비율', method_mn: 'Энэ сард дуусах гишүүдээс дахин төлсөн хувь', owner: '매니저', owner_mn: 'Менежер', ex: '이번 달 만료 50명 중 33명 재결제 → 66%', ex_mn: 'энэ сард дуусах 50 гишүүнээс 33 нь дахин төлсөн → 66%' },
    { key: 'active', src: ['staff_active'], name: '활성 회원 수', name_mn: 'Идэвхтэй гишүүн', unit: '명', dir: UP, area: 'customer', method: '월말 기준 회원권 유효 인원', method_mn: 'Сарын эцэст хүчинтэй гишүүнчлэлтэй хүн', owner: '프런트', owner_mn: 'Ресепшн', ex: '12월 31일 기준 회원권 유효 260명 → 260', ex_mn: '12 сарын 31-ний байдлаар хүчинтэй 260 гишүүн → 260' },
    { key: 'per_member', name: '회원 1인당 매출', name_mn: 'Нэг гишүүнд ногдох орлого', unit: '₮', dir: UP, area: 'sales', auto: ['sales', 'active'], method: '자동 계산: 월 총매출 ÷ 활성 회원 수', method_mn: 'Автомат: сарын нийт орлого ÷ идэвхтэй гишүүн', owner: '자동', owner_mn: 'Автомат', ex: '3,000만₮ ÷ 260명 = 115,385₮ (자동)', ex_mn: '30 сая₮ ÷ 260 гишүүн = 115,385₮ (автомат)' },
    { key: 'daily_visits', src: ['staff_visits'], name: '하루 평균 방문자', name_mn: 'Өдрийн дундаж зочин', unit: '명', dir: UP, area: 'ops', method: '한 달 출입 합계 ÷ 영업일 수', method_mn: 'Сарын нийт орсон ÷ ажилласан өдөр', owner: '프런트', owner_mn: 'Ресепшн', ex: '한 달 출입 3,250회 ÷ 영업일 26일 = 125명', ex_mn: 'сарын нийт 3,250 орсон ÷ 26 ажлын өдөр = 125' },
    { key: 'late', src: ['att_late'], name: '직원 지각 횟수', name_mn: 'Ажилтны хоцролт', unit: '회', dir: DOWN, area: 'staff', target: 2, method: '출퇴근 기록 기준 지각 합계', method_mn: 'Ирц бүртгэлээр хоцорсон нийт тоо', owner: '매니저', owner_mn: 'Менежер', ex: '이번 달 지각 합계 3회 → 3 (목표 2 이하면 달성)', ex_mn: 'энэ сарын нийт хоцролт 3 → 3 (зорилт 2-оос бага буюу тэнцүү бол хүрсэн)' },
    { key: 'complaints', src: ['staff_complaints', 'daily_complaints'], name: '고객 불만 건수', name_mn: 'Үйлчлүүлэгчийн гомдол', unit: '건', dir: DOWN, area: 'customer', target: 3, method: '전화·SNS·현장 접수 불만', method_mn: 'Утас, SNS, газар дээр ирсэн гомдол', owner: '매니저', owner_mn: 'Менежер', ex: 'SNS 1건 + 현장 1건 → 2', ex_mn: 'SNS 1 + газар дээр 1 → 2' },
  ] },
};

// 달성률(소수 첫째 자리) — 목표나 실적이 비면 null
function rateOf(dir, target, actual) {
  if (target == null || actual == null) return null;
  let r;
  if (dir === DOWN) r = actual <= target ? 100 : (actual > 0 ? target / actual * 100 : 100);
  else {
    if (!(target > 0)) return null;          // 목표 0 은 나눌 수 없다
    r = actual / target * 100;
  }
  return Math.round(r * 10) / 10;
}
function statusOf(rate) {
  if (rate == null) return null;
  return rate >= 100 ? 'ok' : rate >= 80 ? 'warn' : 'bad';
}

const isMonth = s => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(s || ''));
function prevMonth(m) {
  const [y, mo] = m.split('-').map(Number);
  return mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, '0')}`;
}
function toNum(v) {
  if (v === '' || v == null) return null;
  const n = Number(String(v).replace(/[,\s₮%]/g, ''));
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : undefined;
}

module.exports = function mountMonthKpi(router, db, { bizToday, daily, chk, kpiIn }) {
  db.exec(`CREATE TABLE IF NOT EXISTS report_kpi_month (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    site TEXT NOT NULL,
    month TEXT NOT NULL,
    kpi TEXT NOT NULL,
    target REAL,
    actual REAL,
    staff_id INTEGER,
    updated_at TEXT DEFAULT (datetime('now','localtime')),
    UNIQUE (site, month, kpi)
  )`);

  // 대표가 직접 추가한 KPI — 키는 'x'+id. 빼면 is_active=0 (그 전 달 기록은 남는다)
  db.exec(`CREATE TABLE IF NOT EXISTS report_kpi_custom (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    site TEXT NOT NULL,
    name TEXT NOT NULL,
    unit TEXT NOT NULL DEFAULT '',
    dir TEXT NOT NULL DEFAULT 'up',
    area TEXT NOT NULL DEFAULT 'ops',
    method TEXT,
    target REAL,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT DEFAULT (datetime('now','localtime'))
  )`);
  // 대표가 추가한 것은 매니저가 못 뺀다
  if (!db.prepare("PRAGMA table_info(report_kpi_custom)").all().some(c => c.name === 'by_boss')) db.exec("ALTER TABLE report_kpi_custom ADD COLUMN by_boss INTEGER NOT NULL DEFAULT 0");
  // 일일보고 추가 항목(report_daily_field id)과 연결 — 그 칸의 숫자 합이 자동 실적 (2026-12-10 B2B)
  if (!db.prepare("PRAGMA table_info(report_kpi_custom)").all().some(c => c.name === 'dfield')) db.exec("ALTER TABLE report_kpi_custom ADD COLUMN dfield INTEGER");
  // 저장할 때마다 한 건씩 쌓이는 기록 (2026-12-07 대표 요청 "월간 KPI도 저장된 거 아래로 쌓이게")
  //   data = { kpis: {키:{target,actual}} 바뀐 것만, from: 'copy'(지난달 복사) | 'week'(주간 반영) }
  db.exec(`CREATE TABLE IF NOT EXISTS report_kpi_month_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    site TEXT NOT NULL,
    month TEXT NOT NULL,
    staff_id INTEGER,
    at TEXT DEFAULT (datetime('now','localtime')),
    data TEXT NOT NULL
  )`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_kpi_month_log ON report_kpi_month_log(site, month)`);
  const mlogOf = (site, month) => db.prepare("SELECT l.id, l.at, l.data, l.staff_id, u.name FROM report_kpi_month_log l LEFT JOIN report_users u ON u.id=l.staff_id WHERE l.site=? AND l.month=? ORDER BY l.id DESC")
    .all(site, month).map(l => { let d = {}; try { d = JSON.parse(l.data) || {}; } catch (e) { /* 깨진 값 */ } return { id: l.id, at: String(l.at || '').slice(5, 16), by: l.name || (l.staff_id ? null : '대표'), data: d }; });
  // 저장 전 값(before: rowsOf 결과)과 비교해서 바뀐 것만 기록
  function mlog(site, month, sid, before, from) {
    const after = rowsOf(site, month);
    const kpis = {};
    for (const [k, r] of after) {
      const o = before.get(k) || {};
      if ((r.target ?? null) !== (o.target ?? null) || (r.actual ?? null) !== (o.actual ?? null)) {
        if (r.target != null || r.actual != null || o.target != null || o.actual != null) kpis[k] = { target: r.target ?? null, actual: r.actual ?? null };
      }
    }
    if (!Object.keys(kpis).length) return;
    db.prepare("INSERT INTO report_kpi_month_log (site, month, staff_id, data) VALUES (?,?,?,?)").run(site, month, sid ?? null, JSON.stringify(from ? { kpis, from } : { kpis }));
  }
  const AREAS = ['sales', 'ops', 'customer', 'staff'];
  function customOf(site, month) {
    const saved = new Set(db.prepare("SELECT kpi FROM report_kpi_month WHERE site=? AND month=?").all(site, month).map(r => r.kpi));
    return db.prepare("SELECT * FROM report_kpi_custom WHERE site=? ORDER BY id").all(site)
      .filter(c => c.is_active || saved.has('x' + c.id))
      .map(c => ({ key: 'x' + c.id, custom: true, cid: c.id, name: c.name, name_mn: c.name, unit: c.unit, dir: c.dir, area: c.area,
        method: c.method || '', method_mn: c.method || '', owner: c.by_boss ? '대표' : '매니저', owner_mn: c.by_boss ? 'Захирал' : 'Менежер', by_boss: !!c.by_boss, target: c.target ?? null, ...(c.dfield ? { src: ['dfield_' + c.dfield] } : {}) }));
  }
  // 대표가 정한 기본 목표 — 기본 KPI는 report_kpi_default, 추가 KPI는 report_kpi_custom.target
  db.exec(`CREATE TABLE IF NOT EXISTS report_kpi_default (
    site TEXT NOT NULL,
    kpi TEXT NOT NULL,
    target REAL,
    updated_at TEXT DEFAULT (datetime('now','localtime')),
    PRIMARY KEY (site, kpi)
  )`);
  function withDefaults(site, list) {
    const over = new Map(db.prepare("SELECT kpi, target FROM report_kpi_default WHERE site=?").all(site).map(r => [r.kpi, r.target]));
    return list.map(k => (!k.custom && over.has(k.key)) ? { ...k, target: over.get(k.key) } : k);
  }
  const kpisOf = (site, month) => withDefaults(site, CATALOG[site].kpis.concat(customOf(site, month)));

  const SITES = Object.keys(CATALOG).filter(s => daily.SITES.includes(s));
  const rowsOf = (site, month) => {
    const m = new Map();
    for (const r of db.prepare("SELECT kpi, target, actual FROM report_kpi_month WHERE site=? AND month=?").all(site, month)) m.set(r.kpi, r);
    return m;
  };

  // 한 사업장의 한 달 — 저장 안 된 달은 기본 목표를 보여 준다(저장은 안 됨)
  function view(site, month) {
    const cat = CATALOG[site];
    const saved = rowsOf(site, month);
    const started = saved.size > 0;
    const autos = autoValues(site, month);
    const val = {};
    const items = kpisOf(site, month).map(k => {
      const r = saved.get(k.key);
      // 추가 KPI는 달 중간에 생겨도 기본 목표가 보인다
      const target = r ? r.target : ((started && !k.custom) ? null : (k.target ?? null));
      const manual = r ? r.actual : null;
      const a = [].concat(k.src || []).map(x => autos[x]).find(x => x) || null;   // 앞의 출처가 우선 (직원 입력 → 일일보고)
      const actual = manual != null ? manual : (a ? a.value : null);
      val[k.key] = actual;
      return { ...k, target, def_target: k.target ?? null, actual, manual, auto_val: a ? a.value : null, auto_days: a ? a.days : 0, auto_from: a ? a.from : null,
        actual_src: manual != null ? 'manual' : (a ? a.from : null) };
    });
    // 자동 계산 실적 (예: 회원 1인당 매출 = 월 총매출 ÷ 활성 회원 수)
    for (const it of items) {
      if (!it.auto) continue;
      const [a, b] = it.auto.map(x => val[x]);
      it.actual = (a != null && b > 0) ? Math.round(a / b) : null;
    }
    const summary = { ok: 0, warn: 0, bad: 0 };
    for (const it of items) {
      it.rate = rateOf(it.dir, it.target, it.actual);
      it.status = statusOf(it.rate);
      if (it.status) summary[it.status]++;
    }
    return { site, label: cat.label, label_mn: cat.label_mn, started, items, summary };
  }

  // 업무보고에 쌓인 기록으로 그 달 실적을 계산한다 (직접 넣은 실적이 있으면 그게 우선)
  //   daily_*  : 그 사업장 매니저 일일보고 (총매출=현금+카드+계좌 합, 코트 가동률=평균, 신규·불만=합)
  //   att_late : 그 사업장 직원 근태 — 출근 시각이 근무 시작(report_config.work_start, 기본 09:00)보다 늦은 날 수
  function autoValues(site, month) { return autoRange(site, month + '-01', month + '-31'); }
  // from~to(날짜 포함) 기간의 자동 실적 — 월간은 한 달, 주간 KPI는 월~일
  function autoRange(site, from, to) {
    const month = from.slice(0, 7);
    const out = {};
    let rows = [];
    try { rows = db.prepare("SELECT * FROM report_daily WHERE site=? AND rdate BETWEEN ? AND ?").all(site, from, to); } catch (e) { rows = []; }
    const sumOf = (pick) => {
      let sum = 0, n = 0;
      for (const r of rows) { const v = pick(r); if (v != null) { sum += v; n++; } }
      return n ? { value: sum, days: n, from: 'daily' } : null;
    };
    out.daily_sales = sumOf(r => [r.cash, r.card, r.transfer].some(v => v != null) ? (r.cash || 0) + (r.card || 0) + (r.transfer || 0) : null);
    out.daily_new = sumOf(r => r.new_members);
    out.daily_complaints = sumOf(r => r.complaints);
    const cu = sumOf(r => r.court_util);
    out.daily_court = cu ? { ...cu, value: Math.round(cu.value / cu.days * 10) / 10 } : null;
    // 일일보고 추가 항목(custom JSON {f<id>: 값}) — 숫자 칸 합계 → dfield_<id>
    const fsum = {};
    for (const r of rows) {
      let o = {};
      try { o = JSON.parse(r.custom || '{}') || {}; } catch (e) { /* 깨진 값 */ }
      for (const [k, v] of Object.entries(o)) {
        const id = /^f(\d+)$/.exec(k); const n = Number(v);
        if (!id || v == null || v === '' || !Number.isFinite(n)) continue;
        const a = fsum[id[1]] || (fsum[id[1]] = { value: 0, days: 0, from: 'daily' });
        a.value += n; a.days++;
      }
    }
    for (const [id, a] of Object.entries(fsum)) out['dfield_' + id] = a;
    try {
      let ws = '09:00';
      try { ws = db.prepare("SELECT v FROM report_config WHERE k='work_start'").get()?.v || '09:00'; } catch (e) { /* 설정 표가 아직 없으면 09:00 */ }
      const toMin = (t) => { const [h, m] = String(t).split(':').map(Number); return h * 60 + m; };
      const ids = db.prepare("SELECT id, job FROM report_users WHERE role='staff' AND job IS NOT NULL").all()
        .filter(u => { const j = chk && chk.job(u.job); return j && j.site === site; }).map(u => u.id);
      let n = 0, late = 0;
      const q = db.prepare("SELECT check_in FROM report_attendance WHERE staff_id=? AND work_date BETWEEN ? AND ?");
      for (const id of ids) for (const a of q.all(id, from, to)) { n++; if (a.check_in && toMin(a.check_in) > toMin(ws)) late++; }
      out.att_late = n ? { value: late, days: n, from: 'att' } : null;
    } catch (e) { out.att_late = null; }   // 근태 표가 없는 환경

    // 직원 '오늘 숫자' (kpiinput.js) — 그 달 합계로 계산
    const k = kpiIn ? kpiIn.rangeTotals(site, from, to) : {};
    const st = (x, days) => x == null ? null : { value: x, days, from: 'staff' };
    const sumOf2 = (f) => k[f] ? st(k[f].value, k[f].days) : null;
    if (k.court_open && k.court_open.value > 0) {
      const booked = k.court_booked ? k.court_booked.value : 0;
      out.staff_court = st(Math.round(booked / k.court_open.value * 1000) / 10, k.court_open.days);
    }
    out.staff_lesson_paid = sumOf2('lesson_paid');
    out.staff_lesson_new = sumOf2('lesson_new');
    out.staff_shop = sumOf2('shop_sales');
    out.staff_cafe = sumOf2('cafe_sales');   // 코코카페 (2026-12-09)
    if (k.cafe_guests && k.cafe_guests.days) out.staff_cafe_guests = st(Math.round(k.cafe_guests.value / k.cafe_guests.days * 10) / 10, k.cafe_guests.days);
    out.staff_events = sumOf2('events');
    out.staff_complaints = sumOf2('complaints');
    out.staff_new = sumOf2('new_members');
    out.staff_active = sumOf2('active');
    if (k.visitors && k.visitors.days) out.staff_visits = st(Math.round(k.visitors.value / k.visitors.days * 10) / 10, k.visitors.days);
    if (k.expiring && k.expiring.value > 0) out.staff_renew = st(Math.round((k.renewed ? k.renewed.value : 0) / k.expiring.value * 1000) / 10, k.expiring.days);
    // 레슨 재등록률 = 이번 달 재등록 ÷ 지난달 레슨생 수 (지난달 직접 넣은 값, 없으면 지난달 직원 입력 합)
    if (k.lesson_renew && site === '센터') {
      const pm = prevMonth(month);
      const saved = db.prepare("SELECT actual FROM report_kpi_month WHERE site=? AND month=? AND kpi='lesson_students'").get(site, pm)?.actual;
      const prevPaid = saved != null ? saved : (kpiIn ? kpiIn.monthTotals(site, pm).lesson_paid?.value : null);
      if (prevPaid > 0) out.staff_lesson_renew = st(Math.round(k.lesson_renew.value / prevPaid * 1000) / 10, k.lesson_renew.days);
    }
    // 센터 레슨 KPI(코치 본인 입력, trainerkpi.js) → 레슨생 수·신규 레슨생·레슨 재등록률 (2026-12-18 대표 "적승 레슨 KPI를 센터 월간 KPI에 연결")
    //   신규 레슨생 = 신규 등록(ls_new), 비어 있으면 체험 후 등록(ls_trial).
    //   코치가 넣은 값이 직원 「오늘 숫자」보다 먼저 쓰인다. 코치 여럿이면 합. 재등록률 = 재등록 ÷ 지난달 레슨생 수(저장값, 없으면 지난달 코치 입력)
    if (site === '센터') {
      try {
        const coachIds = db.prepare("SELECT id, job FROM report_users WHERE role='staff' AND is_active=1 AND job IS NOT NULL").all()
          .filter(u => { const j = chk && chk.job(u.job); return j && j.role === '코치' && j.site === site; }).map(u => u.id);
        const sumK = (kpi, mon) => {
          if (!coachIds.length) return null;
          const r = db.prepare(`SELECT SUM(actual) v, COUNT(actual) n FROM report_trainer_kpi WHERE period=? AND kpi=? AND actual IS NOT NULL AND staff_id IN (${coachIds.map(() => '?').join(',')})`).get(mon, kpi, ...coachIds);
          return r && r.n ? r.v : null;
        };
        const co = v => v == null ? null : { value: v, days: 1, from: 'coach' };
        out.coach_students = co(sumK('ls_members', month));
        out.coach_new = co(sumK('ls_new', month) ?? sumK('ls_trial', month));   // 신규 등록 칸, 비었으면 체험 후 등록
        const rn = sumK('ls_renew', month);
        if (rn != null) {
          const pm = prevMonth(month);
          const saved = db.prepare("SELECT actual FROM report_kpi_month WHERE site=? AND month=? AND kpi='lesson_students'").get(site, pm)?.actual;
          const prev = saved != null ? saved : sumK('ls_members', pm);
          if (prev > 0) out.coach_renew = co(Math.round(rn / prev * 1000) / 10);
        }
      } catch (e) { /* 레슨 KPI 표가 아직 없으면 건너뜀 */ }
    }
    return out;
  }

  const sitesFor = (req) => daily.whoSees(req).filter(s => SITES.includes(s));

  router.get('/kpi-month', (req, res) => {
    const month = String(req.query.month || bizToday().slice(0, 7));
    if (!isMonth(month)) return res.status(400).json({ error: 'bad_month' });
    const sites = sitesFor(req);
    if (!sites.length) return res.status(403).json({ error: 'manager_only' });
    res.json({ month, current: bizToday().slice(0, 7), editable: sites, sites: sites.map(s => ({ ...view(s, month), log: mlogOf(s, month) })) });
  });

  // 목표·실적 저장 — 보내 온 항목만 바꾼다. 자동 계산 항목의 실적은 받지 않는다.
  router.put('/kpi-month', (req, res) => {
    const b = req.body || {};
    const month = String(b.month || '');
    if (!isMonth(month)) return res.status(400).json({ error: 'bad_month' });
    if (!sitesFor(req).includes(b.site)) return res.status(403).json({ error: 'forbidden' });
    const kpis = kpisOf(b.site, month);
    const list = Array.isArray(b.items) ? b.items : [];
    const vals = [];
    for (const it of list) {
      const k = kpis.find(x => x.key === it?.key);
      if (!k) return res.status(400).json({ error: 'bad_kpi', key: it?.key });
      const target = toNum(it.target), actual = k.auto ? null : toNum(it.actual);
      if (target === undefined || actual === undefined) return res.status(400).json({ error: 'bad_number', key: k.key });
      vals.push([k.key, target, actual]);
    }
    const sid = req.rsess.isBoss ? null : Number(req.rsess.staff_id);
    const before = rowsOf(b.site, month);
    const up = db.prepare(`INSERT INTO report_kpi_month (site, month, kpi, target, actual, staff_id) VALUES (?,?,?,?,?,?)
      ON CONFLICT(site, month, kpi) DO UPDATE SET target=excluded.target, actual=excluded.actual, staff_id=excluded.staff_id, updated_at=datetime('now','localtime')`);
    db.transaction(() => {
      // 처음 저장하는 달이면 보내지 않은 항목도 기본 목표로 채워 둔다
      const fresh = rowsOf(b.site, month).size === 0;
      if (fresh) for (const k of kpis) if (!vals.some(v => v[0] === k.key)) vals.push([k.key, k.target ?? null, null]);
      for (const [kpi, target, actual] of vals) up.run(b.site, month, kpi, target, actual, sid);
    })();
    mlog(b.site, month, sid, before);
    res.json({ ok: true, ...view(b.site, month), log: mlogOf(b.site, month) });
  });

  // 지난달 목표 복사 — 목표만 가져오고 실적은 그대로(새 달이면 빈칸). 지난달이 없으면 기본 목표.
  router.post('/kpi-month/copy', (req, res) => {
    const b = req.body || {};
    const month = String(b.month || '');
    if (!isMonth(month)) return res.status(400).json({ error: 'bad_month' });
    if (!sitesFor(req).includes(b.site)) return res.status(403).json({ error: 'forbidden' });
    const from = prevMonth(month);
    const prev = rowsOf(b.site, from);
    const cur = rowsOf(b.site, month);
    const sid = req.rsess.isBoss ? null : Number(req.rsess.staff_id);
    const before = rowsOf(b.site, month);
    const up = db.prepare(`INSERT INTO report_kpi_month (site, month, kpi, target, actual, staff_id) VALUES (?,?,?,?,?,?)
      ON CONFLICT(site, month, kpi) DO UPDATE SET target=excluded.target, staff_id=excluded.staff_id, updated_at=datetime('now','localtime')`);
    db.transaction(() => {
      for (const k of kpisOf(b.site, month)) {
        const target = prev.has(k.key) ? prev.get(k.key).target : (k.target ?? null);
        up.run(b.site, month, k.key, target, cur.get(k.key)?.actual ?? null, sid);
      }
    })();
    mlog(b.site, month, sid, before, 'copy');
    res.json({ ok: true, from, had_prev: prev.size > 0, ...view(b.site, month), log: mlogOf(b.site, month) });
  });

  // KPI 추가 — 대표·사장님, 그 사업장 매니저
  router.post('/kpi-month/custom', (req, res) => {
    const b = req.body || {};
    if (!SITES.includes(b.site)) return res.status(400).json({ error: 'bad_site' });
    if (!sitesFor(req).includes(b.site)) return res.status(403).json({ error: 'forbidden' });   // 대표·그 사업장 매니저
    const name = String(b.name || '').trim().slice(0, 40);
    if (!name) return res.status(400).json({ error: 'no_name' });
    const dir = b.dir === DOWN ? DOWN : UP;
    const area = AREAS.includes(b.area) ? b.area : 'ops';
    const target = toNum(b.target);
    if (target === undefined) return res.status(400).json({ error: 'bad_number' });
    const unit = String(b.unit || '').trim().slice(0, 10), byBoss = req.rsess.isBoss ? 1 : 0;
    // 🤝 B2B 항목 (2026-12-21 대표: "KPI B2B 매니저들이 추가할 수 있게") — 일일보고 숫자 칸을 같이 만들고 이어 준다
    //   → 매일 일일보고에 적은 값이 주·월·연 실적으로 자동 합산, 한눈에·KPI 한눈에 🤝 B2B 에 나온다
    const b2b = b.b2b === true || b.b2b === 1 || b.b2b === '1' || b.b2b === 'true';
    const r = db.transaction(() => {
      let dfield = null;
      if (b2b) dfield = db.prepare("INSERT INTO report_daily_field (site, name, unit, kind, by_boss) VALUES (?,?,?,'num',?)").run(b.site, name, unit, byBoss).lastInsertRowid;
      return db.prepare("INSERT INTO report_kpi_custom (site, name, unit, dir, area, method, target, by_boss, dfield) VALUES (?,?,?,?,?,?,?,?,?)")
        .run(b.site, name, unit, dir, area, String(b.method || '').trim().slice(0, 200), target, byBoss, dfield);
    })();
    res.json({ ok: true, key: 'x' + r.lastInsertRowid });
  });
  // 기본 목표 정하기 — 대표·사장님만. 아직 저장 안 한 달과 '지난달 목표 복사'(지난달이 없을 때)에 쓰인다
  router.patch('/kpi-month/default', (req, res) => {
    if (!req.rsess.isBoss) return res.status(403).json({ error: 'boss_only' });
    const b = req.body || {};
    if (!SITES.includes(b.site)) return res.status(400).json({ error: 'bad_site' });
    const target = toNum(b.target);
    if (target === undefined) return res.status(400).json({ error: 'bad_number' });
    const key = String(b.key || '');
    const m = /^x(\d+)$/.exec(key);
    if (m) {
      const c = db.prepare("SELECT id FROM report_kpi_custom WHERE id=? AND site=?").get(Number(m[1]), b.site);
      if (!c) return res.status(404).json({ error: 'not_found' });
      db.prepare("UPDATE report_kpi_custom SET target=? WHERE id=?").run(target, c.id);
    } else {
      const k = CATALOG[b.site].kpis.find(x => x.key === key);
      if (!k) return res.status(400).json({ error: 'bad_kpi' });
      if (k.auto) return res.status(400).json({ error: 'auto_kpi' });
      db.prepare(`INSERT INTO report_kpi_default (site, kpi, target) VALUES (?,?,?)
        ON CONFLICT(site, kpi) DO UPDATE SET target=excluded.target, updated_at=datetime('now','localtime')`).run(b.site, key, target);
    }
    res.json({ ok: true });
  });

  // 추가 KPI 빼기 — 이번 달부터 안 보인다 (전에 저장한 달엔 남는다)
  router.delete('/kpi-month/custom/:id', (req, res) => {
    const c = db.prepare("SELECT id, site, by_boss FROM report_kpi_custom WHERE id=?").get(Number(req.params.id));
    if (!c) return res.status(404).json({ error: 'not_found' });
    if (!sitesFor(req).includes(c.site)) return res.status(403).json({ error: 'forbidden' });
    // 매니저는 바로 못 지우고 ✎ 수정 → 삭제 요청(대표 승인, kpireq.js) — 2026-12-18
    if (!req.rsess.isBoss) return res.status(403).json({ error: c.by_boss ? 'boss_added' : 'need_approval' });
    db.prepare("UPDATE report_kpi_custom SET is_active=0 WHERE id=?").run(c.id);
    db.prepare("DELETE FROM report_kpi_month WHERE kpi=? AND month>=?").run('x' + c.id, bizToday().slice(0, 7));
    res.json({ ok: true });
  });

  // 엑셀 다운로드 (CSV + BOM — 엑셀에서 한글 그대로 열린다)
  const STATUS_KO = { ok: '달성', warn: '주의', bad: '미달' };
  const AREA_KO = { sales: '매출', ops: '운영', customer: '고객', staff: '직원' };
  router.get('/kpi-month/export', (req, res) => {
    const month = String(req.query.month || '');
    if (!isMonth(month)) return res.status(400).json({ error: 'bad_month' });
    let sites = sitesFor(req);
    if (!sites.length) return res.status(403).json({ error: 'manager_only' });
    if (req.query.site) sites = sites.filter(s => s === req.query.site);
    const esc = (x) => `"${String(x ?? '').replace(/"/g, '""')}"`;
    const SRC_KO = { manual: '직접 입력', daily: '일일보고 자동', att: '근태 자동', staff: '직원 입력 자동' };
    const lines = ['사업장,월,분야,KPI,단위,방향,목표,실적,실적 출처,달성률(%),상태,측정 방법,예시,담당'];
    for (const s of sites) {
      const v = view(s, month);
      for (const it of v.items) {
        lines.push([v.label, month, AREA_KO[it.area] || it.area, it.name, it.unit, it.dir === DOWN ? '낮을수록' : '높을수록',
          it.target ?? '', it.actual ?? '', it.auto ? '자동 계산' : (SRC_KO[it.actual_src] || ''), it.rate ?? '', STATUS_KO[it.status] || '', it.method || '', it.ex || '', it.owner].map(esc).join(','));
      }
      lines.push([v.label, month, '', `요약: 달성 ${v.summary.ok} · 주의 ${v.summary.warn} · 미달 ${v.summary.bad}`].map(esc).join(','));
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="kpi-${month}.csv"`);
    res.send('﻿' + lines.join('\r\n'));
  });

  // 주간 KPI — 월간과 같은 항목. saved = {키: {target, actual}} (report_weekly.kpis)
  //   목표가 저장 안 된 주는 그 달 목표로 채워 보여 준다: 합계형(₮·명·회·건)은 ÷4, %·평균·활성 회원 수는 그대로
  //   실적은 그 주 월~일 업무보고 기록으로 자동, 직접 넣으면 그게 우선
  const SAME = new Set(['active', 'daily_visits', 'per_member', 'lesson_students']);
  function weekView(site, week, saved, end) {
    const cat = CATALOG[site];
    const month = week.slice(0, 7);
    const mv = view(site, month);
    const started = !!saved && Object.keys(saved).length > 0;
    const autos = autoRange(site, week, end);
    const val = {};
    const items = mv.items.map(m => {
      const s = (saved || {})[m.key] || {};
      const mt = m.target;
      let suggest = null;
      if (mt != null) {
        if (m.unit === '%' || SAME.has(m.key)) suggest = mt;
        else if (m.unit === '₮') suggest = Math.round(mt / 4);
        else suggest = mt > 0 ? Math.max(1, Math.round(mt / 4)) : 0;   // 인원·건수는 정수 (지각 2회 → 주 1회)
      }
      const target = started ? (s.target ?? null) : suggest;
      const manual = s.actual ?? null;
      const a = [].concat(m.src || []).map(x => autos[x]).find(x => x) || null;
      const actual = manual != null ? manual : (a ? a.value : null);
      val[m.key] = actual;
      // 이름·설명의 '월·이번 달'을 '주·이번 주'로
      const wk = x => x == null ? x : String(x).replace(/^월 /, '주 ').replace(/이번 달/g, '이번 주').replace(/한 달/g, '한 주');
      const wkMn = x => x == null ? x : String(x).replace(/^Сарын /, '7 хоногийн ').replace(/Энэ сард/g, 'Энэ 7 хоногт').replace(/Энэ сарын/g, 'Энэ 7 хоногийн');
      return { ...m, name: wk(m.name), name_mn: wkMn(m.name_mn), method: wk(m.method), method_mn: wkMn(m.method_mn),
        target, def_target: suggest, actual, manual, auto_val: a ? a.value : null, auto_days: a ? a.days : 0, auto_from: a ? a.from : null,
        actual_src: manual != null ? 'manual' : (a ? a.from : null) };
    });
    for (const it of items) {
      if (!it.auto) continue;
      const [a, b] = it.auto.map(x => val[x]);
      it.actual = (a != null && b > 0) ? Math.round(a / b) : null;
    }
    const summary = { ok: 0, warn: 0, bad: 0 };
    for (const it of items) {
      it.rate = rateOf(it.dir, it.target, it.actual);
      it.status = statusOf(it.rate);
      if (it.status) summary[it.status]++;
    }
    return { site, label: cat.label, label_mn: cat.label_mn, started, items, summary };
  }
  // 주간 저장값 검사 — 알 수 없는 키·숫자 아닌 값이면 오류
  function weekClean(site, week, input) {
    const keys = new Map(view(site, week.slice(0, 7)).items.map(i => [i.key, i]));
    const out = {};
    for (const [key, v] of Object.entries(input || {})) {
      const k = keys.get(key);
      if (!k) return { error: 'bad_kpi', key };
      const target = toNum(v && v.target), actual = k.auto ? null : toNum(v && v.actual);
      if (target === undefined || actual === undefined) return { error: 'bad_number', key };
      out[key] = { target, actual };
    }
    return { kpis: out };
  }

  // 주간에 넣은 값 → 그 달 월간 KPI (2026-12-07 대표 요청 "주간에 입력해도 월간에 입력되게")
  //   주는 월요일 날짜로 달을 정한다. 그 달 주 중 하나라도 직접 넣은 실적이 있는 항목만 고친다.
  //   실적 = 그 달 각 주(오늘까지)의 값 — 직접 넣은 값, 없으면 그 주 업무보고 자동 값 — 을
  //          합계형(₮·명·건)은 더하고, %·하루 평균은 평균, 활성 회원·레슨생 수는 마지막 주 값.
  //   목표 = 월간 목표가 비어 있을 때만 주간 목표로 채운다 (합계형: 주 평균 × 그 달 주 수).
  const LAST = new Set(['active', 'lesson_students']);
  const AVG = new Set(['daily_visits', 'per_member']);
  const aggOf = k => (LAST.has(k.key) ? 'last' : (k.unit === '%' || AVG.has(k.key)) ? 'avg' : 'sum');
  const addDay = (iso, n) => { const t = new Date(iso + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
  function mondaysOf(month) {
    const out = [];
    for (let d = month + '-01'; d.slice(0, 7) === month; d = addDay(d, 1)) if (new Date(d + 'T00:00:00Z').getUTCDay() === 1) out.push(d);
    return out;
  }
  function syncFromWeeks(site, month, sid) {
    if (!CATALOG[site] || !isMonth(month)) return [];
    let rows = [];
    try { rows = db.prepare("SELECT week_start, kpis FROM report_weekly WHERE site=? AND week_start LIKE ? AND kpis IS NOT NULL").all(site, month + '-%'); } catch (e) { return []; }
    const saved = new Map(rows.map(r => { let o = {}; try { o = JSON.parse(r.kpis) || {}; } catch (e) { /* 깨진 값 */ } return [r.week_start, o]; }));
    const today = bizToday();
    const weeks = mondaysOf(month);
    const upto = weeks.filter(w => w <= today || saved.has(w));
    const autoCache = new Map();
    const autoOf = (w, k) => {
      if (!autoCache.has(w)) autoCache.set(w, autoRange(site, w, addDay(w, 6)));
      const a = [].concat(k.src || []).map(x => autoCache.get(w)[x]).find(x => x);
      return a ? a.value : null;
    };
    const agg = (k, vals) => {
      if (!vals.length) return null;
      const how = aggOf(k);
      if (how === 'last') return vals[vals.length - 1];
      const sum = vals.reduce((a, b) => a + b, 0);
      return how === 'avg' ? Math.round(sum / vals.length * 10) / 10 : Math.round(sum * 100) / 100;
    };
    const cur = rowsOf(site, month);
    const changes = [];
    for (const k of kpisOf(site, month)) {
      if (k.auto) continue;
      const vs = [...saved.values()].map(o => o[k.key] || {});
      const upd = {};
      if (vs.some(v => v.actual != null)) {
        upd.actual = agg(k, upto.map(w => { const v = (saved.get(w) || {})[k.key]; return v && v.actual != null ? v.actual : autoOf(w, k); }).filter(x => x != null));
      }
      const tv = vs.map(v => v.target).filter(x => x != null);
      const curT = cur.size ? cur.get(k.key)?.target : (k.target ?? null);   // 처음 저장하는 달은 기본 목표가 들어갈 자리
      if (tv.length && curT == null) {
        const how = aggOf(k);
        const avg = tv.reduce((a, b) => a + b, 0) / tv.length;
        upd.target = how === 'sum' ? Math.round(avg * weeks.length) : Math.round(avg * 10) / 10;
      }
      if (Object.keys(upd).length) changes.push([k, upd]);
    }
    if (!changes.length) return [];
    const before = rowsOf(site, month);
    db.transaction(() => {
      // 처음 저장하는 달이면 다른 항목도 기본 목표로 채워 둔다 (월간 PUT과 같게)
      if (cur.size === 0) {
        const ins = db.prepare("INSERT OR IGNORE INTO report_kpi_month (site, month, kpi, target, actual, staff_id) VALUES (?,?,?,?,NULL,?)");
        for (const k of kpisOf(site, month)) ins.run(site, month, k.key, k.target ?? null, sid ?? null);
      }
      for (const [k, u] of changes) {
        const f = Object.keys(u);
        db.prepare("UPDATE report_kpi_month SET " + f.map(x => x + '=?').join(', ') + ", staff_id=?, updated_at=datetime('now','localtime') WHERE site=? AND month=? AND kpi=?")
          .run(...f.map(x => u[x]), sid ?? null, site, month, k.key);
      }
    })();
    mlog(site, month, sid, before, 'week');
    return changes.map(([k]) => k.key);
  }

  return { view, CATALOG, weekView, weekClean, syncFromWeeks };
};
module.exports.rateOf = rateOf;
module.exports.statusOf = statusOf;
module.exports.prevMonth = prevMonth;
module.exports.CATALOG = CATALOG;
