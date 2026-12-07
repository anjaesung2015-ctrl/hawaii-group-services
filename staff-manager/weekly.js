// 주간 KPI — 사업장마다 한 주(월요일 시작)에 한 장.
// 월요일: 매니저가 이번 주 목표·핵심 과제 3개를 올리고 대표가 승인한다.
// 주중: 과제 진행 상황을 고친다. 토요일: 잘된 점·문제·다음 주 계획(주간 결산)을 적는다.
// 매출 실적은 그 주 일일보고 합계로 자동 계산한다.
const { rateOf, statusOf } = require('./monthkpi');
const NUM = ['target', 'new_members', 'renewal_rate', 'churn', 'court_util'];
const TEXT = ['last_result', 'good', 'problems', 'next_plan'];
// 기본 주간 KPI — 목표는 위 NUM 칸, 실적은 report_weekly.actuals(JSON). 실적을 안 넣으면 업무보고 기록으로 자동 계산
//   (2026-12-07 대표 요청: "주간 kpi도 월간kpi처럼 — 목표가 있고 실적이 있어야지")
const FIXED = [
  { key: 'target', name: '주간 매출', name_mn: '7 хоногийн орлого', unit: '₮', dir: 'up' },
  { key: 'new_members', name: '신규', name_mn: 'Шинэ', unit: '명', dir: 'up' },
  { key: 'renewal_rate', name: '재등록률', name_mn: 'Сунгалтын хувь', unit: '%', dir: 'up' },
  { key: 'churn', name: '이탈', name_mn: 'Гарсан', unit: '명', dir: 'down' },
  { key: 'court_util', name: '코트 가동률', name_mn: 'Талбайн ашиглалт', unit: '%', dir: 'up', sites: ['센터'] },
];
const fixedOf = site => FIXED.filter(f => !f.sites || f.sites.includes(site));

function mondayOf(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  const dow = t.getUTCDay();                       // 0=일
  t.setUTCDate(t.getUTCDate() - (dow === 0 ? 6 : dow - 1));
  return t.toISOString().slice(0, 10);
}

module.exports = function mountWeekly(router, db, { bizToday, notify, bossRowId, chk, daily }) {
  db.exec(`CREATE TABLE IF NOT EXISTS report_weekly (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    site TEXT NOT NULL,
    week_start TEXT NOT NULL,
    staff_id INTEGER,
    target INTEGER, new_members INTEGER, renewal_rate INTEGER, churn INTEGER, court_util INTEGER,
    tasks TEXT,
    last_result TEXT, good TEXT, problems TEXT, next_plan TEXT,
    boss_ok INTEGER NOT NULL DEFAULT 0,
    boss_comment TEXT,
    created_at TEXT DEFAULT (datetime('now','localtime')),
    updated_at TEXT,
    UNIQUE (site, week_start)
  )`);

  const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));

  // 대표가 추가한 주간 KPI — 값은 report_weekly.custom(JSON {키:{target,actual}})에 둔다. 키는 'w'+id
  if (!db.prepare("PRAGMA table_info(report_weekly)").all().some(c => c.name === 'custom')) db.exec("ALTER TABLE report_weekly ADD COLUMN custom TEXT");
  if (!db.prepare("PRAGMA table_info(report_weekly)").all().some(c => c.name === 'actuals')) db.exec("ALTER TABLE report_weekly ADD COLUMN actuals TEXT");
  db.exec(`CREATE TABLE IF NOT EXISTS report_weekly_custom (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    site TEXT NOT NULL,
    name TEXT NOT NULL,
    unit TEXT NOT NULL DEFAULT '',
    dir TEXT NOT NULL DEFAULT 'up',
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT DEFAULT (datetime('now','localtime'))
  )`);
  // 기본 목표 — 매니저가 그 주 목표를 따로 안 넣으면 이 값
  if (!db.prepare("PRAGMA table_info(report_weekly_custom)").all().some(c => c.name === 'target')) db.exec("ALTER TABLE report_weekly_custom ADD COLUMN target REAL");
  // 대표가 추가한 것은 매니저가 못 뺀다
  if (!db.prepare("PRAGMA table_info(report_weekly_custom)").all().some(c => c.name === 'by_boss')) db.exec("ALTER TABLE report_weekly_custom ADD COLUMN by_boss INTEGER NOT NULL DEFAULT 0");
  const parseCustom = (s) => { try { const o = JSON.parse(s || '{}'); return (o && typeof o === 'object') ? o : {}; } catch (e) { return {}; } };
  // 이 주에 보일 추가 KPI: 지금 쓰는 것 + 이 주에 값이 저장된 것(뺐어도 기록은 보인다)
  function customsOf(site, saved) {
    return db.prepare("SELECT * FROM report_weekly_custom WHERE site=? ORDER BY id").all(site)
      .filter(c => c.is_active || saved['w' + c.id])
      .map(c => {
        const v = saved['w' + c.id] || {};
        const target = v.target ?? c.target ?? null, actual = v.actual ?? null;
        const rate = rateOf(c.dir, target, actual);
        return { key: 'w' + c.id, id: c.id, name: c.name, unit: c.unit, dir: c.dir, by_boss: !!c.by_boss, target, def_target: c.target ?? null, actual, rate, status: statusOf(rate) };
      });
  }

  // 그 주 월~토 일일보고 합계
  function actualOf(site, week) {
    const end = daily.addDays(week, 5);
    const rows = db.prepare("SELECT cash, card, transfer FROM report_daily WHERE site=? AND rdate BETWEEN ? AND ?").all(site, week, end);
    let sum = 0, any = false;
    for (const r of rows) for (const v of [r.cash, r.card, r.transfer]) if (v != null) { sum += v; any = true; }
    return { actual: any ? sum : null, days: rows.length };
  }

  // 그 주(월~토) 업무보고 기록으로 계산한 실적 — 일일보고 → 직원 '오늘 숫자' 순으로 쓴다
  function autosOf(site, week) {
    const end = daily.addDays(week, 5);
    const out = {};
    const s = actualOf(site, week);
    if (s.actual != null) out.target = { value: s.actual, days: s.days, from: 'daily' };
    const rows = db.prepare("SELECT new_members, churn, court_util FROM report_daily WHERE site=? AND rdate BETWEEN ? AND ?").all(site, week, end);
    const sum = f => { const v = rows.map(r => r[f]).filter(x => x != null); return v.length ? { value: v.reduce((a, b) => a + b, 0), days: v.length, from: 'daily' } : null; };
    out.new_members = sum('new_members');
    out.churn = sum('churn');
    const cu = sum('court_util');
    if (cu) out.court_util = { ...cu, value: Math.round(cu.value / cu.days * 10) / 10 };
    let k = [];
    try { k = db.prepare("SELECT rdate, field, value FROM report_kpi_input WHERE site=? AND rdate BETWEEN ? AND ? AND value IS NOT NULL").all(site, week, end); } catch (e) { k = []; }
    const ks = f => { const v = k.filter(r => r.field === f); return v.length ? { value: v.reduce((a, r) => a + r.value, 0), days: new Set(v.map(r => r.rdate)).size, from: 'staff' } : null; };
    const nm = ks(site === '센터' ? 'lesson_new' : 'new_members');
    if (!out.new_members && nm) out.new_members = nm;
    const exp = ks('expiring'), ren = ks('renewed');
    if (exp && exp.value > 0) out.renewal_rate = { value: Math.round((ren ? ren.value : 0) / exp.value * 1000) / 10, days: exp.days, from: 'staff' };
    const ob = ks('court_open'), bk = ks('court_booked');
    if (!out.court_util && ob && ob.value > 0) out.court_util = { value: Math.round((bk ? bk.value : 0) / ob.value * 1000) / 10, days: ob.days, from: 'staff' };
    return out;
  }
  // 기본 KPI 줄: 목표 · 실적(직접 넣은 값 우선, 없으면 자동) · 달성률 · 상태
  function itemsOf(site, week, r) {
    const autos = autosOf(site, week);
    const man = r ? parseCustom(r.actuals) : {};
    return fixedOf(site).map(f => {
      const target = r ? r[f.key] : null;
      const manual = man[f.key] ?? null;
      const a = autos[f.key] || null;
      const actual = manual != null ? manual : (a ? a.value : null);
      const rate = rateOf(f.dir, target, actual);
      return { ...f, target, manual, auto_val: a ? a.value : null, auto_days: a ? a.days : 0, auto_from: a ? a.from : null, actual, rate, status: statusOf(rate) };
    });
  }

  function view(site, week) {
    const r = db.prepare("SELECT * FROM report_weekly WHERE site=? AND week_start=?").get(site, week);
    const a = actualOf(site, week);
    const customs = customsOf(site, r ? parseCustom(r.custom) : {});
    const items = itemsOf(site, week, r);
    if (!r) return { kpi: null, ...a, rate: null, customs, items };
    let tasks = [];
    try { tasks = JSON.parse(r.tasks || '[]'); } catch (e) { tasks = []; }
    const by = r.staff_id ? db.prepare("SELECT name FROM report_users WHERE id=?").get(r.staff_id)?.name : null;
    const rate = (a.actual != null && r.target) ? Math.round(a.actual / r.target * 100) : null;
    return { kpi: { ...r, tasks, by: by || null }, ...a, rate, customs, items };
  }

  // 매니저는 이번 주와 지난주(월요일에 지난주 결과를 마무리) 것만 쓴다
  function canWrite(week) {
    const cur = mondayOf(bizToday());
    return week === cur || week === daily.addDays(cur, -7);
  }

  router.get('/weekly', (req, res) => {
    const week = mondayOf(String(req.query.week || bizToday()));
    if (!isDate(week)) return res.status(400).json({ error: 'bad_date' });
    const sites = daily.whoSees(req);
    if (!sites.length) return res.status(403).json({ error: 'manager_only' });
    res.json({
      week, current: mondayOf(bizToday()),
      editable: canWrite(week) ? daily.writable(req) : [],
      sites: sites.map(site => ({ site, ...view(site, week) })),
    });
  });

  function toNum(v) {
    if (v === '' || v == null) return null;
    const n = Math.round(Number(String(v).replace(/[,\s₮%]/g, '')));
    return Number.isFinite(n) && n >= 0 ? n : undefined;
  }

  router.put('/weekly', async (req, res) => {
    const [site] = daily.writable(req);
    if (!site) return res.status(403).json({ error: 'manager_only' });
    const b = req.body || {};
    const week = mondayOf(String(b.week || bizToday()));
    if (!canWrite(week)) return res.status(403).json({ error: 'past_locked' });

    const vals = {};
    for (const k of NUM) {
      const n = toNum(b[k]);
      if (n === undefined) return res.status(400).json({ error: 'bad_number', field: k });
      vals[k] = n;
    }
    for (const k of TEXT) vals[k] = String(b[k] ?? '').trim().slice(0, 3000);
    const tasks = (Array.isArray(b.tasks) ? b.tasks : []).slice(0, 3).map(t => ({
      t: String(t?.t || '').trim().slice(0, 300), goal: String(t?.goal || '').trim().slice(0, 100),
      due: String(t?.due || '').trim().slice(0, 40), progress: String(t?.progress || '').trim().slice(0, 500),
      done: t?.done ? 1 : 0,
    }));
    vals.tasks = JSON.stringify(tasks);
    const sid = Number(req.rsess.staff_id);

    const prev = db.prepare("SELECT id, custom FROM report_weekly WHERE site=? AND week_start=?").get(site, week);
    // 추가 KPI 목표·실적
    const custom = {};
    const bc = (b.custom && typeof b.custom === 'object') ? b.custom : {};
    for (const c of customsOf(site, prev ? parseCustom(prev.custom) : {})) {
      const v = bc[c.key] || {};
      const target = toNum(v.target), actual = toNum(v.actual);
      if (target === undefined || actual === undefined) return res.status(400).json({ error: 'bad_number', field: c.key });
      if (target != null || actual != null) custom[c.key] = { target, actual };
    }
    vals.custom = JSON.stringify(custom);
    // 기본 KPI 실적 (비우면 자동 계산값을 쓴다)
    const actuals = {};
    const ba = (b.actuals && typeof b.actuals === 'object') ? b.actuals : {};
    for (const f of fixedOf(site)) {
      const n = toNum(ba[f.key]);
      if (n === undefined) return res.status(400).json({ error: 'bad_number', field: 'actual_' + f.key });
      if (n != null) actuals[f.key] = n;
    }
    vals.actuals = JSON.stringify(actuals);
    const cols = [...NUM, ...TEXT, 'tasks', 'custom', 'actuals'];
    if (prev) {
      db.prepare("UPDATE report_weekly SET " + cols.map(c => c + '=?').join(', ') + ", staff_id=?, updated_at=datetime('now','localtime') WHERE id=?")
        .run(...cols.map(c => vals[c]), sid, prev.id);
    } else {
      db.prepare("INSERT INTO report_weekly (site, week_start, staff_id, " + cols.join(', ') + ") VALUES (?,?,?," + cols.map(() => '?').join(',') + ")")
        .run(site, week, sid, ...cols.map(c => vals[c]));
    }

    let notified = false;
    if (!prev && notify) {
      const fmt = n => n == null ? '-' : Number(n).toLocaleString('ko-KR') + '₮';
      const lines = [`📈 ${site} 주간 KPI ${week.slice(5).replace('-', '/')} 주 — 승인 요청`, `목표 ${fmt(vals.target)}`];
      tasks.filter(t => t.t).forEach((t, i) => lines.push(`${'①②③'[i]} ${t.t}` + (t.goal ? ` (${t.goal})` : '')));
      try { await notify(bossRowId(), lines.join('\n'), '주간 KPI'); notified = true; } catch (e) { /* 받을 곳 없음 */ }
    }
    res.json({ ok: true, created: !prev, notified });
  });

  // 주간 KPI 추가·빼기 — 대표, 그 사업장 매니저 (기본 목표는 대표만)
  router.post('/weekly/custom', (req, res) => {
    const b = req.body || {};
    if (!daily.SITES.includes(b.site)) return res.status(400).json({ error: 'bad_site' });
    if (!daily.whoSees(req).includes(b.site)) return res.status(403).json({ error: 'forbidden' });   // 대표·그 사업장 매니저
    const name = String(b.name || '').trim().slice(0, 40);
    if (!name) return res.status(400).json({ error: 'no_name' });
    const target = toNum(b.target);
    if (target === undefined) return res.status(400).json({ error: 'bad_number' });
    const r = db.prepare("INSERT INTO report_weekly_custom (site, name, unit, dir, target, by_boss) VALUES (?,?,?,?,?,?)")
      .run(b.site, name, String(b.unit || '').trim().slice(0, 10), b.dir === 'down' ? 'down' : 'up', target, req.rsess.isBoss ? 1 : 0);
    res.json({ ok: true, key: 'w' + r.lastInsertRowid });
  });
  // 기본 목표 바꾸기 — 매니저가 목표를 따로 넣지 않은 주에 적용
  router.patch('/weekly/custom/:id', (req, res) => {
    if (!req.rsess.isBoss) return res.status(403).json({ error: 'boss_only' });
    const c = db.prepare("SELECT id FROM report_weekly_custom WHERE id=?").get(Number(req.params.id));
    if (!c) return res.status(404).json({ error: 'not_found' });
    const target = toNum(req.body?.target);
    if (target === undefined) return res.status(400).json({ error: 'bad_number' });
    db.prepare("UPDATE report_weekly_custom SET target=? WHERE id=?").run(target, c.id);
    res.json({ ok: true });
  });
  router.delete('/weekly/custom/:id', (req, res) => {
    const c = db.prepare("SELECT id, site, by_boss FROM report_weekly_custom WHERE id=?").get(Number(req.params.id));
    if (!c) return res.status(404).json({ error: 'not_found' });
    if (!daily.whoSees(req).includes(c.site)) return res.status(403).json({ error: 'forbidden' });
    if (c.by_boss && !req.rsess.isBoss) return res.status(403).json({ error: 'boss_added' });
    db.prepare("UPDATE report_weekly_custom SET is_active=0 WHERE id=?").run(c.id);
    res.json({ ok: true });
  });

  router.patch('/weekly/boss', (req, res) => {
    if (!req.rsess.isBoss) return res.status(403).json({ error: 'boss_only' });
    const { site } = req.body || {};
    const week = isDate(req.body?.week) ? mondayOf(req.body.week) : null;
    if (!daily.SITES.includes(site) || !week) return res.status(400).json({ error: 'bad_request' });
    const r = db.prepare("SELECT id FROM report_weekly WHERE site=? AND week_start=?").get(site, week);
    if (!r) return res.status(404).json({ error: 'not_found' });
    const f = [], v = [];
    if ('boss_ok' in req.body) { f.push('boss_ok=?'); v.push(req.body.boss_ok ? 1 : 0); }
    if ('boss_comment' in req.body) { f.push('boss_comment=?'); v.push(String(req.body.boss_comment || '').trim().slice(0, 2000)); }
    if (!f.length) return res.status(400).json({ error: 'no_changes' });
    db.prepare("UPDATE report_weekly SET " + f.join(', ') + " WHERE id=?").run(...v, r.id);
    res.json({ ok: true });
  });

  return { mondayOf, view };
};
module.exports.mondayOf = mondayOf;
