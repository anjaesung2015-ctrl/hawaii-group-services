// 주간 KPI — 사업장마다 한 주(월요일 시작)에 한 장.
// 월요일: 매니저가 이번 주 목표·핵심 과제 3개를 올리고 대표가 승인한다.
// 주중: 과제 진행 상황을 고친다. 토요일: 잘된 점·문제·다음 주 계획(주간 결산)을 적는다.
// 매출 실적은 그 주 일일보고 합계로 자동 계산한다.
const { rateOf, statusOf } = require('./monthkpi');
const NUM = ['target', 'new_members', 'renewal_rate', 'churn', 'court_util'];
const TEXT = ['last_result', 'good', 'problems', 'next_plan'];
// 주간 KPI 항목은 월간 KPI와 같다 (2026-12-07 대표 요청: "주간도 월간이랑 똑같이") — 값은 report_weekly.kpis JSON {키:{target,actual}}
// 옛 칸(target·new_members·renewal_rate·court_util)은 kpis가 없는 주에만 목표로 읽어 온다. churn은 월간에 없어 안 보인다.
const LEGACY = { '센터': { target: 'sales', new_members: 'new_students', renewal_rate: 'lesson_renew' },
  '피트니스': { target: 'sales', new_members: 'new_members', renewal_rate: 'renew' } };

function mondayOf(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  const dow = t.getUTCDay();                       // 0=일
  t.setUTCDate(t.getUTCDate() - (dow === 0 ? 6 : dow - 1));
  return t.toISOString().slice(0, 10);
}

module.exports = function mountWeekly(router, db, { bizToday, notify, bossRowId, chk, daily, monthKpi }) {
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
  // 저장할 때마다 한 건씩 쌓이는 기록 (2026-12-07 대표 요청 "주간 KPI도 저장된 거 아래로 쌓이게")
  //   data = { kpis: {키:{target,actual}} 바뀐 것만, text: {칸: 그때 적은 글}, tasks: [그때 과제] (바뀌었을 때만) }
  db.exec(`CREATE TABLE IF NOT EXISTS report_weekly_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    site TEXT NOT NULL,
    week_start TEXT NOT NULL,
    staff_id INTEGER,
    at TEXT DEFAULT (datetime('now','localtime')),
    data TEXT NOT NULL
  )`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_weekly_log ON report_weekly_log(site, week_start)`);
  const wlogOf = (site, week) => db.prepare("SELECT l.id, l.at, l.data, l.staff_id, u.name FROM report_weekly_log l LEFT JOIN report_users u ON u.id=l.staff_id WHERE l.site=? AND l.week_start=? ORDER BY l.id DESC")
    .all(site, week).map(l => { let d = {}; try { d = JSON.parse(l.data) || {}; } catch (e) { /* 깨진 값 */ } return { id: l.id, at: String(l.at || '').slice(5, 16), by: l.name || (l.staff_id ? null : '대표'), data: d }; });
  // 바뀐 KPI만 골라낸다
  function kpiDiff(oldK, newK) {
    const out = {};
    for (const [k, v] of Object.entries(newK || {})) {
      const o = (oldK || {})[k] || {};
      if ((v.target ?? null) !== (o.target ?? null) || (v.actual ?? null) !== (o.actual ?? null)) {
        if (v.target != null || v.actual != null || o.target != null || o.actual != null) out[k] = { target: v.target ?? null, actual: v.actual ?? null };
      }
    }
    return out;
  }
  function addLog(site, week, sid, data) {
    const d = {};
    for (const [k, v] of Object.entries(data)) if (v && (Array.isArray(v) ? v.length : Object.keys(v).length)) d[k] = v;
    if (!Object.keys(d).length) return false;
    db.prepare("INSERT INTO report_weekly_log (site, week_start, staff_id, data) VALUES (?,?,?,?)").run(site, week, sid ?? null, JSON.stringify(d));
    return true;
  }

  // 대표가 추가한 주간 KPI — 값은 report_weekly.custom(JSON {키:{target,actual}})에 둔다. 키는 'w'+id
  if (!db.prepare("PRAGMA table_info(report_weekly)").all().some(c => c.name === 'custom')) db.exec("ALTER TABLE report_weekly ADD COLUMN custom TEXT");
  if (!db.prepare("PRAGMA table_info(report_weekly)").all().some(c => c.name === 'actuals')) db.exec("ALTER TABLE report_weekly ADD COLUMN actuals TEXT");
  if (!db.prepare("PRAGMA table_info(report_weekly)").all().some(c => c.name === 'kpis')) db.exec("ALTER TABLE report_weekly ADD COLUMN kpis TEXT");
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

  // 그 주 월~일 일일보고 합계 (2026-12-21 대표: 일요일까지)
  function actualOf(site, week) {
    const end = daily.addDays(week, 6);
    const rows = db.prepare("SELECT cash, card, transfer FROM report_daily WHERE site=? AND rdate BETWEEN ? AND ?").all(site, week, end);
    let sum = 0, any = false;
    for (const r of rows) for (const v of [r.cash, r.card, r.transfer]) if (v != null) { sum += v; any = true; }
    return { actual: any ? sum : null, days: rows.length };
  }

  // 그 주에 저장된 KPI 값 — 새 형식(kpis)이 없으면 옛 칸을 목표로 옮겨 읽는다
  function savedOf(site, r) {
    if (!r) return null;
    const k = parseCustom(r.kpis);
    if (r.kpis != null) return k;
    const old = {}, act = parseCustom(r.actuals);
    for (const [col, key] of Object.entries(LEGACY[site] || {})) {
      if (r[col] != null || act[col] != null) old[key] = { target: r[col] ?? null, actual: act[col] ?? null };
    }
    return old;
  }

  function view(site, week) {
    const r = db.prepare("SELECT * FROM report_weekly WHERE site=? AND week_start=?").get(site, week);
    const a = actualOf(site, week);
    const customs = customsOf(site, r ? parseCustom(r.custom) : {});
    const wv = monthKpi.weekView(site, week, savedOf(site, r), daily.addDays(week, 6));
    const items = wv.items, summary = wv.summary;
    if (!r || r.tasks == null) return { kpi: null, ...a, rate: null, customs, items, summary };   // tasks NULL = 숫자만 저장(아직 안 올림)
    let tasks = [];
    try { tasks = JSON.parse(r.tasks || '[]'); } catch (e) { tasks = []; }
    const by = r.staff_id ? db.prepare("SELECT name FROM report_users WHERE id=?").get(r.staff_id)?.name : null;
    const rate = (a.actual != null && r.target) ? Math.round(a.actual / r.target * 100) : null;
    return { kpi: { ...r, tasks, by: by || null }, ...a, rate, customs, items, summary };
  }

  // 매니저는 지난주(월요일에 결과를 마무리)·이번 주·다음 주(미리 목표 세우기, 2026-12-25 대표) 것만 쓴다
  function canWrite(week) {
    const cur = mondayOf(bizToday());
    return week === cur || week === daily.addDays(cur, -7) || week === daily.addDays(cur, 7);
  }

  router.get('/weekly', (req, res) => {
    const week = mondayOf(String(req.query.week || bizToday()));
    if (!isDate(week)) return res.status(400).json({ error: 'bad_date' });
    const sites = daily.whoSees(req);
    if (!sites.length) return res.status(403).json({ error: 'manager_only' });
    res.json({
      week, current: mondayOf(bizToday()),
      editable: canWrite(week) ? daily.writable(req) : [],
      // KPI 숫자만 고칠 수 있는 사업장 — 대표·사장님(모든 주)·총매니저·사업장 매니저(이번 주·지난주) (2026-12-07)
      num_editable: (req.rsess.isBoss || canWrite(week)) ? daily.whoSees(req) : [],
      sites: sites.map(site => ({ site, ...view(site, week), log: wlogOf(site, week) })),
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
    const before = db.prepare("SELECT * FROM report_weekly WHERE site=? AND week_start=?").get(site, week);
    for (const k of NUM) {
      if (!(k in b)) { vals[k] = before ? before[k] : null; continue; }   // 옛 칸 — 화면은 이제 안 보낸다
      const n = toNum(b[k]);
      if (n === undefined) return res.status(400).json({ error: 'bad_number', field: k });
      vals[k] = n;
    }
    const append = b.mode === 'append';
    const hm = db.prepare("SELECT strftime('%m/%d %H:%M','now','localtime') t").get().t;
    const text = {};
    for (const k of TEXT) {
      if (append) {   // 적은 칸만 — 그 주 글 뒤에 이어 붙인다 (안 적은 칸은 그대로)
        const v = String(b[k] ?? '').trim().slice(0, 3000);
        const o = String((before && before[k]) || '').trim();
        vals[k] = v ? (o ? `${o}\n\n— ${hm} —\n${v}` : v).slice(0, 12000) : (before ? before[k] : '');
        if (v) text[k] = v;
        continue;
      }
      vals[k] = String(b[k] ?? '').trim().slice(0, 3000);
    }
    const tasks = (Array.isArray(b.tasks) ? b.tasks : []).slice(0, 3).map(t => ({
      t: String(t?.t || '').trim().slice(0, 300), goal: String(t?.goal || '').trim().slice(0, 100),
      due: String(t?.due || '').trim().slice(0, 40), progress: String(t?.progress || '').trim().slice(0, 500),
      done: t?.done ? 1 : 0,
    }));
    vals.tasks = JSON.stringify(tasks);
    const sid = Number(req.rsess.staff_id);

    const prev = db.prepare("SELECT id, custom, tasks FROM report_weekly WHERE site=? AND week_start=?").get(site, week);
    const first = !prev || prev.tasks == null;   // 숫자만 저장돼 있던 주도 처음 올리는 것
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
    // 월간과 같은 KPI 목표·실적
    const kc = monthKpi.weekClean(site, week, (b.kpis && typeof b.kpis === 'object') ? b.kpis : {});
    if (kc.error) return res.status(400).json({ error: kc.error, field: kc.key });
    vals.kpis = JSON.stringify(kc.kpis);
    const oldTasks = before && before.tasks != null ? before.tasks : '[]';
    const logData = { kpis: kpiDiff(savedOf(site, before) || {}, kc.kpis), custom: kpiDiff(parseCustom(before && before.custom), custom), text,
      tasks: (vals.tasks !== oldTasks && tasks.some(t => t.t)) ? tasks.filter(t => t.t) : [] };
    const cols = [...NUM, ...TEXT, 'tasks', 'custom', 'kpis'];
    if (prev) {
      db.prepare("UPDATE report_weekly SET " + cols.map(c => c + '=?').join(', ') + ", staff_id=?, updated_at=datetime('now','localtime') WHERE id=?")
        .run(...cols.map(c => vals[c]), sid, prev.id);
    } else {
      db.prepare("INSERT INTO report_weekly (site, week_start, staff_id, " + cols.join(', ') + ") VALUES (?,?,?," + cols.map(() => '?').join(',') + ")")
        .run(site, week, sid, ...cols.map(c => vals[c]));
    }

    addLog(site, week, sid, logData);
    monthKpi.syncFromWeeks(site, week.slice(0, 7), sid);
    let notified = false;
    if (first && notify) {
      const fmt = n => n == null ? '-' : Number(n).toLocaleString('ko-KR') + '₮';
      const st = (kc.kpis.sales || {}).target ?? vals.target;
      const lines = [`📈 ${site} 주간 KPI ${week.slice(5).replace('-', '/')} 주 — 승인 요청`, `매출 목표 ${fmt(st)}`];
      tasks.filter(t => t.t).forEach((t, i) => lines.push(`${'①②③'[i]} ${t.t}` + (t.goal ? ` (${t.goal})` : '')));
      try { await notify(bossRowId(), lines.join('\n'), '주간 KPI', { link: `go:kpi:${week}:${site}` }); notified = true; } catch (e) { /* 받을 곳 없음 */ }
    }
    res.json({ ok: true, created: first, notified });
  });

  // KPI 숫자만 저장 — 「저장」 버튼 (2026-12-07). 과제·결산은 건드리지 않고, 대표 알림도 없다. 저장하면 월간 KPI에도 반영.
  router.put('/weekly/kpis', (req, res) => {
    const b = req.body || {};
    const site = String(b.site || '');
    if (!daily.whoSees(req).includes(site)) return res.status(403).json({ error: 'forbidden' });
    const week = mondayOf(String(b.week || bizToday()));
    if (!isDate(week)) return res.status(400).json({ error: 'bad_date' });
    if (!req.rsess.isBoss && !canWrite(week)) return res.status(403).json({ error: 'past_locked' });
    const kc = monthKpi.weekClean(site, week, (b.kpis && typeof b.kpis === 'object') ? b.kpis : {});
    if (kc.error) return res.status(400).json({ error: kc.error, field: kc.key });
    const prev = db.prepare("SELECT id, kpis FROM report_weekly WHERE site=? AND week_start=?").get(site, week);
    const merged = { ...parseCustom(prev && prev.kpis), ...kc.kpis };
    const sid = req.rsess.isBoss ? null : Number(req.rsess.staff_id);
    addLog(site, week, sid, { kpis: kpiDiff(parseCustom(prev && prev.kpis), kc.kpis) });
    if (prev) db.prepare("UPDATE report_weekly SET kpis=?, updated_at=datetime('now','localtime') WHERE id=?").run(JSON.stringify(merged), prev.id);
    else db.prepare("INSERT INTO report_weekly (site, week_start, staff_id, kpis) VALUES (?,?,?,?)").run(site, week, sid, JSON.stringify(merged));
    const synced = monthKpi.syncFromWeeks(site, week.slice(0, 7), sid);
    res.json({ ok: true, month: week.slice(0, 7), synced });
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
    // 매니저는 바로 못 지우고 ✎ 수정 → 삭제 요청(대표 승인, kpireq.js) — 2026-12-18 대표 "주간도 둘 다 승인"
    if (!req.rsess.isBoss) return res.status(403).json({ error: c.by_boss ? 'boss_added' : 'need_approval' });
    db.prepare("UPDATE report_weekly_custom SET is_active=0 WHERE id=?").run(c.id);
    res.json({ ok: true });
  });

  router.patch('/weekly/boss', (req, res) => {
    if (!req.rsess.isBoss) return res.status(403).json({ error: 'boss_only' });
    const { site } = req.body || {};
    const week = isDate(req.body?.week) ? mondayOf(req.body.week) : null;
    if (!daily.SITES.includes(site) || !week) return res.status(400).json({ error: 'bad_request' });
    const r = db.prepare("SELECT id, staff_id, boss_ok FROM report_weekly WHERE site=? AND week_start=?").get(site, week);
    if (!r) return res.status(404).json({ error: 'not_found' });
    const f = [], v = [];
    if ('boss_ok' in req.body) { f.push('boss_ok=?'); v.push(req.body.boss_ok ? 1 : 0); }
    if ('boss_comment' in req.body) { f.push('boss_comment=?'); v.push(String(req.body.boss_comment || '').trim().slice(0, 2000)); }
    if (!f.length) return res.status(400).json({ error: 'no_changes' });
    db.prepare("UPDATE report_weekly SET " + f.join(', ') + " WHERE id=?").run(...v, r.id);
    // 새로 승인한 때만 올린 매니저에게 알림 (2026-12-25 대표 승인)
    if (req.body.boss_ok && !r.boss_ok && r.staff_id && notify) {
      const d = week.slice(5).replace('-', '/'), mn = site === '센터' ? 'Төв' : 'Фитнес';
      const cm = String(req.body.boss_comment || '').trim();
      Promise.resolve().then(() => notify(r.staff_id, `✅ ${d} долоо хоногийн KPI (${mn}) — захирал зөвшөөрлөө\n✅ ${site} 주간 KPI ${d} 주 — 대표 승인` + (cm ? `\n💬 ${cm.slice(-500)}` : ''), 'KPI зөвшөөрөгдлөө / KPI 승인', { link: `go:kpi:${week}:${site}` })).catch(() => {});
    }
    res.json({ ok: true });
  });

  return { mondayOf, view };
};
module.exports.mondayOf = mondayOf;
