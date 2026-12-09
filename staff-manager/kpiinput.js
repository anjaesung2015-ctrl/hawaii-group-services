'use strict';
// 직원 '오늘 숫자' — 직원이 매일 숫자 몇 개를 넣으면 월간 KPI 실적이 자동으로 계산된다.
// 사업장(직무의 site)마다 칸이 정해져 있고, 같은 날 여러 직원이 넣으면 합친다(활성 회원 수만 마지막 값).
// 직원은 오늘·어제(자정 넘겨 쓰는 경우)만 쓸 수 있다. 숫자는 사람마다 따로 저장돼서 서로 덮어쓰지 않는다.

// snap: 합치지 않고 그 달 마지막으로 적은 값을 쓴다
const FIELDS = {
  '센터': [
    { key: 'court_booked', name: '코트 예약된 시간', name_mn: 'Талбай захиалсан цаг', unit: '시간', hint: '오늘 예약으로 찬 코트 시간 합계 (코트 2면 × 3시간 = 6)', hint_mn: 'Өнөөдөр захиалгатай байсан нийт цаг (2 талбай × 3 цаг = 6)', ex: '2면 × 3시간 + 1면 × 2시간 = 8', ex_mn: '2 талбай × 3 цаг + 1 талбай × 2 цаг = 8' },
    { key: 'court_open', name: '코트 운영 가능 시간', name_mn: 'Талбай ажиллах боломжтой цаг', unit: '시간', hint: '오늘 열려 있던 코트 시간 합계 (코트 4면 × 14시간 = 56)', hint_mn: 'Өнөөдөр нээлттэй байсан нийт цаг (4 талбай × 14 цаг = 56)', ex: '4면 × 14시간 = 56', ex_mn: '4 талбай × 14 цаг = 56' },
    { key: 'lesson_paid', name: '레슨비 낸 사람', name_mn: 'Хичээлийн төлбөр төлсөн хүн', unit: '명', hint: '오늘 레슨비를 받은 인원', hint_mn: 'Өнөөдөр хичээлийн төлбөр авсан хүн', ex: '3', ex_mn: '3' },
    { key: 'lesson_new', name: '신규 레슨생', name_mn: 'Шинэ суралцагч', unit: '명', hint: '오늘 처음 등록한 레슨생', hint_mn: 'Өнөөдөр анх бүртгүүлсэн суралцагч', ex: '1', ex_mn: '1' },
    { key: 'lesson_renew', name: '레슨 재등록', name_mn: 'Хичээл сунгасан', unit: '명', hint: '지난달 레슨생 중 오늘 다시 등록한 인원', hint_mn: 'Өнгөрсөн сарын суралцагчдаас өнөөдөр дахин бүртгүүлсэн', ex: '2', ex_mn: '2' },
    { key: 'shop_sales', name: '테니스샵 매출', name_mn: 'Теннисний дэлгүүрийн орлого', unit: '₮', hint: '옷·라켓·스트링·스트링 작업·용품', hint_mn: 'Хувцас, ракет, утас, утас солих, хэрэгсэл', ex: '450,000', ex_mn: '450,000' },
    // 코코카페 (2026-12-09 대표 요청: 센터 KPI 안에 코코카페)
    { key: 'cafe_sales', name: '코코카페 매출', name_mn: 'Коко кафены орлого', unit: '₮', hint: '오늘 코코카페 음료·음식 매출 합계', hint_mn: 'Өнөөдрийн Коко кафены ундаа, хоолны нийт орлого', ex: '320,000', ex_mn: '320,000' },
    { key: 'cafe_guests', name: '코코카페 손님 수', name_mn: 'Коко кафены зочид', unit: '명', hint: '오늘 코코카페에서 주문한 손님(계산 건수)', hint_mn: 'Өнөөдөр Коко кафед захиалга өгсөн зочин (тооцооны тоо)', ex: '45', ex_mn: '45' },
    { key: 'events', name: '대회·이벤트 개최', name_mn: 'Тэмцээн, арга хэмжээ', unit: '회', who: '매니저', who_mn: 'Менежер', hint: '오늘 연 대회·이벤트·단체 대관 행사', hint_mn: 'Өнөөдөр болсон тэмцээн, арга хэмжээ, бүлгийн түрээс', ex: '1', ex_mn: '1' },
    { key: 'complaints', name: '고객 불만', name_mn: 'Үйлчлүүлэгчийн гомдол', unit: '건', hint: '전화·카톡·현장', hint_mn: 'Утас, чат, газар дээр', ex: '0', ex_mn: '0' },
  ],
  '피트니스': [
    { key: 'visitors', name: '방문자 수', name_mn: 'Зочдын тоо', unit: '명', hint: '오늘 출입한 인원', hint_mn: 'Өнөөдөр орсон хүн', ex: '125', ex_mn: '125' },
    { key: 'new_members', name: '신규 가입', name_mn: 'Шинэ гишүүн', unit: '명', hint: '오늘 처음 회원권을 산 사람', hint_mn: 'Өнөөдөр анх гишүүнчлэл авсан хүн', ex: '2', ex_mn: '2' },
    { key: 'expiring', name: '오늘 만료 회원', name_mn: 'Өнөөдөр дуусах гишүүн', unit: '명', hint: '오늘 회원권이 끝나는 사람', hint_mn: 'Өнөөдөр гишүүнчлэл нь дуусах хүн', ex: '4', ex_mn: '4' },
    { key: 'renewed', name: '재결제', name_mn: 'Дахин төлсөн', unit: '명', hint: '만료(예정) 회원 중 오늘 다시 결제한 사람', hint_mn: 'Дуусах гишүүдээс өнөөдөр дахин төлсөн хүн', ex: '3', ex_mn: '3' },
    { key: 'active', name: '활성 회원 수', name_mn: 'Идэвхтэй гишүүн', unit: '명', snap: true, hint: '지금 회원권이 유효한 전체 인원 — 주 1회, 월말엔 꼭 (마지막 값 사용)', hint_mn: 'Одоо хүчинтэй гишүүнчлэлтэй нийт хүн — 7 хоногт 1 удаа, сарын сүүлийн өдөр заавал (сүүлийн утга)', ex: '258', ex_mn: '258' },
    { key: 'complaints', name: '고객 불만', name_mn: 'Үйлчлүүлэгчийн гомдол', unit: '건', hint: '전화·SNS·현장', hint_mn: 'Утас, SNS, газар дээр', ex: '0', ex_mn: '0' },
  ],
};

function addDays(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
function toNum(v) {
  if (v === '' || v == null) return null;
  const n = Number(String(v).replace(/[,\s₮%]/g, ''));
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : undefined;
}

module.exports = function mountKpiInput(router, db, { bizToday, chk, staffScope }) {
  db.exec(`CREATE TABLE IF NOT EXISTS report_kpi_input (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    site TEXT NOT NULL,
    rdate TEXT NOT NULL,
    staff_id INTEGER NOT NULL,
    field TEXT NOT NULL,
    value REAL,
    updated_at TEXT DEFAULT (datetime('now','localtime')),
    UNIQUE (site, rdate, staff_id, field)
  )`);

  // 이 사람이 숫자를 넣는 사업장 (직무의 사업장. 총매니저·대표는 없음)
  function siteOf(req) {
    if (req.rsess.isBoss) return null;
    const u = db.prepare("SELECT job FROM report_users WHERE id=? AND is_active=1 AND role='staff'").get(Number(req.rsess.staff_id));
    const j = u && chk.job(u.job);
    return (j && FIELDS[j.site]) ? j.site : null;
  }
  const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
  const canWrite = (date) => { const t = bizToday(); return date === t || date === addDays(t, -1); };

  function dayView(site, date, sid) {
    const rows = db.prepare("SELECT staff_id, field, value FROM report_kpi_input WHERE site=? AND rdate=?").all(site, date);
    return FIELDS[site].map(f => {
      const mine = rows.find(r => r.staff_id === sid && r.field === f.key);
      const all = rows.filter(r => r.field === f.key && r.value != null);
      const total = all.length ? (f.snap ? all[all.length - 1].value : all.reduce((a, r) => a + r.value, 0)) : null;
      return { ...f, mine: mine ? mine.value : null, total, others: all.filter(r => r.staff_id !== sid).length };
    });
  }

  router.get('/kpi-input', (req, res) => {
    const site = siteOf(req);
    if (!site) return res.json({ site: null, fields: [] });
    const date = String(req.query.date || bizToday());
    if (!isDate(date)) return res.status(400).json({ error: 'bad_date' });
    const sid = Number(req.rsess.staff_id);
    res.json({ site, date, editable: canWrite(date), saved_at: savedAt(site, date, sid), fields: dayView(site, date, sid) });
  });

  // 이 사람이 그날 마지막으로 저장한 시각 (화면에 '저장됨 HH:MM' 으로 보여 준다)
  function savedAt(site, date, sid) {
    const r = db.prepare("SELECT MAX(updated_at) AS at FROM report_kpi_input WHERE site=? AND rdate=? AND staff_id=?").get(site, date, sid);
    return r && r.at ? r.at : null;
  }
  const isMonth = s => /^\d{4}-\d{2}$/.test(String(s || ''));
  const fieldList = site => FIELDS[site].map(f => ({ key: f.key, name: f.name, name_mn: f.name_mn, unit: f.unit, snap: !!f.snap }));
  // 한 사람의 한 달 기록 — 날짜별 값과 그 달 합계(snap 은 마지막 값)
  function staffMonth(site, month, sid) {
    const rows = db.prepare("SELECT rdate, field, value FROM report_kpi_input WHERE site=? AND staff_id=? AND rdate LIKE ? AND value IS NOT NULL ORDER BY rdate, updated_at, id").all(site, sid, month + '-%');
    const byDate = new Map();
    for (const r of rows) { if (!byDate.has(r.rdate)) byDate.set(r.rdate, {}); byDate.get(r.rdate)[r.field] = r.value; }
    const totals = {};
    for (const f of FIELDS[site]) {
      const rs = rows.filter(r => r.field === f.key);
      if (rs.length) totals[f.key] = f.snap ? rs[rs.length - 1].value : Math.round(rs.reduce((a, r) => a + r.value, 0) * 100) / 100;
    }
    return { days: [...byDate].map(([date, values]) => ({ date, values })).reverse(), totals };
  }

  // 직원 본인: 이번 달(또는 ?month=) 내가 넣은 숫자
  router.get('/kpi-input/mine', (req, res) => {
    const site = siteOf(req);
    if (!site) return res.json({ site: null, fields: [], days: [], totals: {} });
    const month = String(req.query.month || bizToday().slice(0, 7));
    if (!isMonth(month)) return res.status(400).json({ error: 'bad_month' });
    res.json({ site, month, fields: fieldList(site), ...staffMonth(site, month, Number(req.rsess.staff_id)) });
  });

  // 대표·매니저: 직원별·월별 입력 목록 (대표=전체, 총매니저=두 사업장, 사업장 매니저=자기 사업장)
  router.get('/kpi-input/list', (req, res) => {
    const scope = staffScope ? staffScope(req) : null;
    if (!scope) return res.status(403).json({ error: 'forbidden' });
    const month = String(req.query.month || bizToday().slice(0, 7));
    if (!isMonth(month)) return res.status(400).json({ error: 'bad_month' });
    let sites = Object.keys(FIELDS).filter(s => scope.all || scope.sites.includes(s));
    if (req.query.site) {
      if (!sites.includes(String(req.query.site))) return res.status(403).json({ error: 'forbidden' });
      sites = [String(req.query.site)];
    }
    const out = sites.map(site => {
      const who = db.prepare(`SELECT DISTINCT k.staff_id, u.name, u.job, u.is_active FROM report_kpi_input k LEFT JOIN report_users u ON u.id = k.staff_id
        WHERE k.site=? AND k.rdate LIKE ? AND k.value IS NOT NULL ORDER BY u.name`).all(site, month + '-%');
      return { site, fields: fieldList(site), staff: who.map(w => {
        const m = staffMonth(site, month, w.staff_id);
        return { staff_id: w.staff_id, name: w.name || ('#' + w.staff_id), job: w.job || null, left: w.is_active === 0, day_count: m.days.length, totals: m.totals, days: m.days };
      }) };
    });
    res.json({ month, sites: out });
  });

  router.put('/kpi-input', (req, res) => {
    const site = siteOf(req);
    if (!site) return res.status(403).json({ error: 'no_site' });
    const b = req.body || {};
    const date = String(b.date || bizToday());
    if (!isDate(date)) return res.status(400).json({ error: 'bad_date' });
    if (!canWrite(date)) return res.status(403).json({ error: 'past_locked' });
    const sid = Number(req.rsess.staff_id);
    const vals = [];
    for (const [k, v] of Object.entries(b.values || {})) {
      if (!FIELDS[site].some(f => f.key === k)) return res.status(400).json({ error: 'bad_field', field: k });
      const n = toNum(v);
      if (n === undefined) return res.status(400).json({ error: 'bad_number', field: k });
      vals.push([k, n]);
    }
    const up = db.prepare(`INSERT INTO report_kpi_input (site, rdate, staff_id, field, value) VALUES (?,?,?,?,?)
      ON CONFLICT(site, rdate, staff_id, field) DO UPDATE SET value=excluded.value, updated_at=datetime('now','localtime')`);
    const del = db.prepare("DELETE FROM report_kpi_input WHERE site=? AND rdate=? AND staff_id=? AND field=?");
    db.transaction(() => { for (const [k, n] of vals) n == null ? del.run(site, date, sid, k) : up.run(site, date, sid, k, n); })();
    res.json({ ok: true, site, date, saved_at: savedAt(site, date, sid), fields: dayView(site, date, sid) });
  });

  // 월간 KPI 용 — 그 달 합계(snap 은 마지막 값)와 적은 날 수
  function monthTotals(site, month) { return rangeTotals(site, month + '-01', month + '-31'); }
  // 기간(from~to, 날짜 포함) 합계 — 주간 KPI도 같은 계산을 쓴다
  function rangeTotals(site, from, to) {
    const out = {};
    if (!FIELDS[site]) return out;
    const rows = db.prepare("SELECT rdate, field, value FROM report_kpi_input WHERE site=? AND rdate BETWEEN ? AND ? AND value IS NOT NULL ORDER BY rdate, updated_at, id").all(site, from, to);
    for (const f of FIELDS[site]) {
      const rs = rows.filter(r => r.field === f.key);
      if (!rs.length) { out[f.key] = null; continue; }
      const days = new Set(rs.map(r => r.rdate)).size;
      if (f.snap) {
        const last = rs[rs.length - 1].rdate;
        out[f.key] = { value: rs.filter(r => r.rdate === last).at(-1).value, days };
      } else out[f.key] = { value: Math.round(rs.reduce((a, r) => a + r.value, 0) * 100) / 100, days };
    }
    return out;
  }

  return { monthTotals, rangeTotals, FIELDS };
};
module.exports.FIELDS = FIELDS;
