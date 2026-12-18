'use strict';
// 트레이너 KPI — 직무 역할이 '트레이너'인 직원만 본인 것을 입력한다 (2026-12-08 대표 요청)
//   연간 PT 회원(그 해 한 줄) + 매달 5개. 각각 목표·실적 → 달성률 = 실적 ÷ 목표
//   보기: 대표·관리자, 총매니저, 피트니스 매니저 (읽기 전용). 다른 직원·센터 매니저는 못 본다.

const KPIS = [
  { key: 'pt_year', scope: 'year', unit: '명', name: '연간 PT 회원', name_mn: 'Жилийн PT гишүүн',
    hint: '올해 PT를 받은 회원 수 (1월부터 누적). 목표는 1년 목표', hint_mn: 'Энэ жил PT авсан гишүүд (1-р сараас хуримтлал). Зорилт нь жилийн зорилт' },
  { key: 'pt_members', scope: 'month', unit: '명', name: '이번 달 PT 회원', name_mn: 'Энэ сарын PT гишүүн',
    hint: '이번 달 PT를 받은 회원 수', hint_mn: 'Энэ сард PT авсан гишүүд' },
  { key: 'pt_sales', scope: 'month', unit: '₮', name: '이번 달 PT 매출', name_mn: 'Энэ сарын PT орлого',
    hint: '이번 달 PT로 받은 돈 합계 (투그릭)', hint_mn: 'Энэ сард PT-ээс авсан мөнгө (төгрөг)' },
  { key: 'pt_sessions', scope: 'month', unit: '회', name: '이번 달 PT 수업 횟수', name_mn: 'Энэ сарын PT хичээлийн тоо',
    hint: '이번 달 진행한 PT 수업 수', hint_mn: 'Энэ сард орсон PT хичээлийн тоо' },
  { key: 'pt_renew', scope: 'month', unit: '명', name: 'PT 재등록', name_mn: 'PT дахин бүртгэл',
    hint: 'PT가 끝난 뒤 다시 등록한 회원 수', hint_mn: 'PT дуусаад дахин бүртгүүлсэн гишүүд' },
  { key: 'trial_conv', scope: 'month', unit: '명', name: '체험·상담 후 등록', name_mn: 'Туршилт, зөвлөгөөний дараа бүртгүүлсэн',
    hint: '체험 수업이나 상담 뒤 PT를 등록한 사람 수', hint_mn: 'Туршилтын хичээл, зөвлөгөөний дараа PT бүртгүүлсэн хүн' },
];

// 센터 레슨 KPI — 직무 역할이 '코치'(센터-코치)인 직원이 본인 것을 입력 (2026-12-18 대표: "센터에 레슨 KPI는 따로, 적승 선생님이 관리")
//   보기: 대표·관리자, 총매니저, 센터 매니저 (피트니스 매니저는 PT 만)
const LESSON_KPIS = [
  { key: 'ls_year', scope: 'year', unit: '명', name: '연간 레슨 회원', name_mn: 'Жилийн хичээлийн гишүүн',
    hint: '올해 레슨을 받은 회원 수 (1월부터 누적). 목표는 1년 목표', hint_mn: 'Энэ жил хичээл авсан гишүүд (1-р сараас хуримтлал). Зорилт нь жилийн зорилт' },
  { key: 'ls_members', scope: 'month', unit: '명', name: '이번 달 레슨 회원', name_mn: 'Энэ сарын хичээлийн гишүүн',
    hint: '이번 달 레슨을 받은 회원 수', hint_mn: 'Энэ сард хичээл авсан гишүүд' },
  { key: 'ls_sales', scope: 'month', unit: '₮', name: '이번 달 레슨 매출', name_mn: 'Энэ сарын хичээлийн орлого',
    hint: '이번 달 레슨으로 받은 돈 합계 (투그릭)', hint_mn: 'Энэ сард хичээлээс авсан мөнгө (төгрөг)' },
  { key: 'ls_sessions', scope: 'month', unit: '회', name: '이번 달 레슨 횟수', name_mn: 'Энэ сарын хичээлийн тоо',
    hint: '이번 달 진행한 레슨 수 (개인·그룹 합계)', hint_mn: 'Энэ сард орсон хичээлийн тоо (ганцаарчилсан, бүлгийн нийт)' },
  // 신규 등록 (2026-12-18 대표 "신규 등록 칸도") — 체험 거쳤든 바로 왔든 이번 달 처음 레슨 등록한 사람 전부
  { key: 'ls_new', scope: 'month', unit: '명', name: '신규 등록', name_mn: 'Шинээр бүртгүүлсэн',
    hint: '이번 달 처음 레슨을 등록한 사람 수 (체험 후 등록 포함, 재등록 제외)', hint_mn: 'Энэ сард анх удаа хичээлд бүртгүүлсэн хүн (туршилтын дараа бүртгүүлсэн орно, дахин бүртгэл орохгүй)' },
  { key: 'ls_renew', scope: 'month', unit: '명', name: '레슨 재등록', name_mn: 'Хичээлийн дахин бүртгэл',
    hint: '레슨이 끝난 뒤 다시 등록한 회원 수', hint_mn: 'Хичээл дуусаад дахин бүртгүүлсэн гишүүд' },
  { key: 'ls_trial', scope: 'month', unit: '명', name: '체험 레슨 후 등록', name_mn: 'Туршилтын хичээлийн дараа бүртгүүлсэн',
    hint: '체험 레슨이나 상담 뒤 레슨을 등록한 사람 수', hint_mn: 'Туршилтын хичээл, зөвлөгөөний дараа бүртгүүлсэн хүн' },
];
const SETS = { pt: KPIS, lesson: LESSON_KPIS };

function toNum(v) {
  if (v === '' || v == null) return null;
  const n = Number(String(v).replace(/[,\s₮%]/g, ''));
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : undefined;
}
function rateOf(target, actual) {
  if (target == null || actual == null || !(target > 0)) return null;
  return Math.round(actual / target * 1000) / 10;
}
function statusOf(rate) { return rate == null ? null : rate >= 100 ? 'good' : rate >= 80 ? 'warn' : 'bad'; }
function addMonths(month, n) {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}

module.exports = function mountTrainerKpi(router, db, { bizToday, chk, daily }) {
  db.exec(`CREATE TABLE IF NOT EXISTS report_trainer_kpi (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    staff_id INTEGER NOT NULL,
    period TEXT NOT NULL,          -- 'YYYY-MM' (월 항목) 또는 'YYYY' (연간 PT 회원)
    kpi TEXT NOT NULL,
    target REAL,
    actual REAL,
    updated_at TEXT DEFAULT (datetime('now','localtime')),
    UNIQUE (staff_id, period, kpi)
  )`);

  // 저장할 때마다 한 건씩 쌓이는 기록 (2026-12-07 대표 요청 "트레이너 KPI도 저장된 거 아래로 쌓이게")
  //   month = 저장한 화면의 달, data = { kpis: {키:{target,actual}} 바뀐 것만 }
  db.exec(`CREATE TABLE IF NOT EXISTS report_trainer_kpi_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    staff_id INTEGER NOT NULL,
    month TEXT NOT NULL,
    at TEXT DEFAULT (datetime('now','localtime')),
    data TEXT NOT NULL
  )`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_trainer_kpi_log ON report_trainer_kpi_log(staff_id, month)`);
  const tlogOf = (u, month) => db.prepare("SELECT id, at, data FROM report_trainer_kpi_log WHERE staff_id=? AND month=? ORDER BY id DESC").all(u.id, month)
    .map(l => { let d = {}; try { d = JSON.parse(l.data) || {}; } catch (e) { /* 깨진 값 */ } return { id: l.id, at: String(l.at || '').slice(5, 16), by: u.name, data: d }; });
  const valsOf = (sid, month) => new Map(db.prepare("SELECT period, kpi, target, actual FROM report_trainer_kpi WHERE staff_id=? AND period IN (?, ?)")
    .all(sid, month, month.slice(0, 4)).map(r => [r.period + '|' + r.kpi, r]));
  // 'pt' = 피트니스 트레이너, 'lesson' = 센터 코치, null = 대상 아님
  const kindOf = job => { const j = chk.job(job); return !j ? null : j.role === '트레이너' ? 'pt' : j.role === '코치' ? 'lesson' : null; };
  const isTrainerJob = job => !!kindOf(job);
  // 보는 사람이 볼 수 있는 종류: 대표·총매니저 = 둘 다, 피트니스 매니저 = PT, 센터 매니저 = 레슨
  function kindsFor(sess) {
    if (!sess) return [];
    if (sess.isBoss) return ['pt', 'lesson'];
    const ms = daily.managerSite(Number(sess.staff_id));
    return ms === '전체' ? ['pt', 'lesson'] : ms === '피트니스' ? ['pt'] : ms === '센터' ? ['lesson'] : [];
  }
  // 'edit' = 본인 입력(트레이너), 'view' = 전체 보기, null = 탭 없음
  function accessOf(sess) {
    if (!sess) return null;
    if (sess.isBoss) return 'view';
    const sid = Number(sess.staff_id);
    const u = db.prepare("SELECT job FROM report_users WHERE id=? AND is_active=1 AND role='staff'").get(sid);
    if (!u) return null;
    if (isTrainerJob(u.job)) return 'edit';
    return kindsFor(sess).length ? 'view' : null;
  }

  const isMonth = s => /^\d{4}-\d{2}$/.test(String(s || ''));
  const periodOf = (k, month) => k.scope === 'year' ? month.slice(0, 4) : month;

  function card(u, month) {
    const rows = db.prepare("SELECT period, kpi, target, actual, updated_at FROM report_trainer_kpi WHERE staff_id=? AND period IN (?, ?)")
      .all(u.id, month, month.slice(0, 4));
    let last = null;
    const kind = kindOf(u.job) || 'pt';
    const items = SETS[kind].map(k => {
      const r = rows.find(x => x.kpi === k.key && x.period === periodOf(k, month));
      if (r && r.updated_at && (!last || r.updated_at > last)) last = r.updated_at;
      const target = r ? r.target : null, actual = r ? r.actual : null, rate = rateOf(target, actual);
      return { ...k, target, actual, rate, status: statusOf(rate) };
    });
    return { staff_id: u.id, name: u.name, job: u.job, kind, updated_at: last, items, log: tlogOf(u, month) };
  }
  function trainers(kinds) {
    const ks = kinds || ['pt', 'lesson'];
    return db.prepare("SELECT id, name, job FROM report_users WHERE is_active=1 AND role='staff' AND job IS NOT NULL ORDER BY id").all()
      .filter(u => ks.includes(kindOf(u.job)))
      .sort((a, b) => (kindOf(a.job) === 'pt' ? 0 : 1) - (kindOf(b.job) === 'pt' ? 0 : 1));   // PT 먼저, 레슨 다음
  }

  router.get('/trainer-kpi', (req, res) => {
    const access = accessOf(req.rsess);
    if (!access) return res.status(403).json({ error: 'forbidden' });
    const month = String(req.query.month || bizToday().slice(0, 7));
    if (!isMonth(month)) return res.status(400).json({ error: 'bad_month' });
    const list = access === 'edit'
      ? [db.prepare("SELECT id, name, job FROM report_users WHERE id=?").get(Number(req.rsess.staff_id))]
      : trainers(kindsFor(req.rsess));
    const cur = bizToday().slice(0, 7);
    res.json({ month, access, editable: access === 'edit' && month >= addMonths(cur, -1) && month <= addMonths(cur, 1),
      trainers: list.map(u => card(u, month)) });
  });

  // 트레이너 본인만. 지난달·이번 달·다음 달(목표 미리)만 고칠 수 있다
  router.put('/trainer-kpi', (req, res) => {
    if (accessOf(req.rsess) !== 'edit') return res.status(403).json({ error: 'trainer_only' });
    const b = req.body || {};
    const month = String(b.month || '');
    if (!isMonth(month)) return res.status(400).json({ error: 'bad_month' });
    const cur = bizToday().slice(0, 7);
    if (month < addMonths(cur, -1) || month > addMonths(cur, 1)) return res.status(403).json({ error: 'past_locked' });
    const sid = Number(req.rsess.staff_id);
    const SET = SETS[kindOf((db.prepare("SELECT job FROM report_users WHERE id=?").get(sid) || {}).job) || 'pt'];
    const vals = [];
    for (const it of Array.isArray(b.items) ? b.items : []) {
      const k = SET.find(x => x.key === it?.key);
      if (!k) return res.status(400).json({ error: 'bad_kpi', key: it?.key });
      const target = toNum(it.target), actual = toNum(it.actual);
      if (target === undefined || actual === undefined) return res.status(400).json({ error: 'bad_number', key: k.key });
      vals.push([periodOf(k, month), k.key, target, actual]);
    }
    const up = db.prepare(`INSERT INTO report_trainer_kpi (staff_id, period, kpi, target, actual) VALUES (?,?,?,?,?)
      ON CONFLICT(staff_id, period, kpi) DO UPDATE SET target=excluded.target, actual=excluded.actual, updated_at=datetime('now','localtime')`);
    const del = db.prepare("DELETE FROM report_trainer_kpi WHERE staff_id=? AND period=? AND kpi=?");
    const before = valsOf(sid, month);
    db.transaction(() => {
      for (const [period, kpi, target, actual] of vals) {
        if (target == null && actual == null) del.run(sid, period, kpi); else up.run(sid, period, kpi, target, actual);
      }
    })();
    const after = valsOf(sid, month);
    const kpis = {};
    for (const k of SET) {
      const id = periodOf(k, month) + '|' + k.key;
      const o = before.get(id) || {}, n = after.get(id) || {};
      if ((o.target ?? null) !== (n.target ?? null) || (o.actual ?? null) !== (n.actual ?? null)) kpis[k.key] = { target: n.target ?? null, actual: n.actual ?? null };
    }
    if (Object.keys(kpis).length) db.prepare("INSERT INTO report_trainer_kpi_log (staff_id, month, data) VALUES (?,?,?)").run(sid, month, JSON.stringify({ kpis }));
    const me = db.prepare("SELECT id, name, job FROM report_users WHERE id=?").get(sid);
    res.json({ ok: true, month, card: card(me, month) });
  });

  return { accessOf, KPIS, LESSON_KPIS };
};
module.exports.KPIS = KPIS;
module.exports.LESSON_KPIS = LESSON_KPIS;
