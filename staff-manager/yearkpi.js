'use strict';
// 연간 KPI — 월간 KPI(monthkpi.js)를 1년치로 모아 본다 (2026-12-07 대표 요청: "KPI는 연간을 만들어주고")
//   실적: 매출·인원·건수 = 그 해 월별 실적 합계 / %·평균류 = 기록 있는 달 평균 / 활성 회원 수 = 마지막 달 값
//   목표: 직접 정한 연간 목표(report_kpi_year)가 우선, 없으면 가장 최근 월 목표로 추천값(합계면 ×12)
//   달성률·상태 계산은 월간과 같다 (높을수록 / 낮을수록). 볼 수 있는 사람·고칠 수 있는 사람도 월간과 같다.
const { rateOf, statusOf } = require('./monthkpi');

const AGG = { active: 'last', daily_visits: 'avg', per_member: 'avg', lesson_students: 'avg' };
const aggOf = k => AGG[k.key] || (k.unit === '%' ? 'avg' : 'sum');

function toNum(v) {
  if (v === '' || v == null) return null;
  const n = Number(String(v).replace(/[,\s₮%]/g, ''));
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : undefined;
}
const round1 = x => Math.round(x * 10) / 10;

module.exports = function mountYearKpi(router, db, { bizToday, daily, monthKpi }) {
  db.exec(`CREATE TABLE IF NOT EXISTS report_kpi_year (
    site TEXT NOT NULL,
    year TEXT NOT NULL,
    kpi TEXT NOT NULL,
    target REAL,
    staff_id INTEGER,
    updated_at TEXT DEFAULT (datetime('now','localtime')),
    PRIMARY KEY (site, year, kpi)
  )`);
  const SITES = Object.keys(monthKpi.CATALOG).filter(s => daily.SITES.includes(s));
  const sitesFor = req => daily.whoSees(req).filter(s => SITES.includes(s));
  const isYear = s => /^\d{4}$/.test(String(s || ''));

  // 그 해에서 지나간 달(이번 해면 이번 달까지)
  function monthsOf(year) {
    const cur = bizToday().slice(0, 7);
    const out = [];
    for (let m = 1; m <= 12; m++) { const ym = `${year}-${String(m).padStart(2, '0')}`; if (ym <= cur) out.push(ym); }
    return out;
  }

  function view(site, year) {
    const months = monthsOf(year);
    const views = months.map(m => ({ month: m, v: monthKpi.view(site, m) }));
    const base = views.length ? views[views.length - 1].v : monthKpi.view(site, `${year}-01`);
    const saved = new Map(db.prepare("SELECT kpi, target FROM report_kpi_year WHERE site=? AND year=?").all(site, year).map(r => [r.kpi, r.target]));
    const summary = { ok: 0, warn: 0, bad: 0 };
    const items = base.items.map(k => {
      const agg = aggOf(k);
      const per = views.map(({ month, v }) => {
        const it = v.items.find(x => x.key === k.key);
        return { month, target: it ? it.target : null, actual: it ? it.actual : null, rate: it ? it.rate : null, status: it ? it.status : null };
      });
      const vals = per.filter(p => p.actual != null).map(p => p.actual);
      let actual = null;
      if (vals.length) actual = agg === 'sum' ? round1(vals.reduce((a, b) => a + b, 0)) : agg === 'avg' ? round1(vals.reduce((a, b) => a + b, 0) / vals.length) : vals[vals.length - 1];
      const lastT = [...per].reverse().find(p => p.target != null);
      const mt = lastT ? lastT.target : (k.target ?? null);
      const suggest = mt == null ? null : (agg === 'sum' ? round1(mt * 12) : mt);
      const has = saved.has(k.key) && saved.get(k.key) != null;
      const target = has ? saved.get(k.key) : suggest;
      const rate = rateOf(k.dir, target, actual), status = statusOf(rate);
      if (status) summary[status]++;
      return { key: k.key, name: k.name, name_mn: k.name_mn, unit: k.unit, dir: k.dir, auto: !!k.auto, agg,
        target, target_src: has ? 'saved' : (suggest != null ? 'suggest' : null), suggest, actual, data_months: vals.length, rate, status, months: per };
    });
    return { site, label: base.label, label_mn: base.label_mn, items, summary };
  }

  router.get('/kpi-year', (req, res) => {
    const year = String(req.query.year || bizToday().slice(0, 4));
    if (!isYear(year)) return res.status(400).json({ error: 'bad_year' });
    const sites = sitesFor(req);
    if (!sites.length) return res.status(403).json({ error: 'manager_only' });
    res.json({ year, months: monthsOf(year), editable: sites, sites: sites.map(s => view(s, year)) });
  });

  // 연간 목표 저장 — 비우면 추천값(월 목표 기준)으로 돌아간다
  router.put('/kpi-year', (req, res) => {
    const b = req.body || {};
    const year = String(b.year || '');
    if (!isYear(year)) return res.status(400).json({ error: 'bad_year' });
    if (!sitesFor(req).includes(b.site)) return res.status(403).json({ error: 'forbidden' });
    const keys = new Set(view(b.site, year).items.map(i => i.key));
    const vals = [];
    for (const it of Array.isArray(b.items) ? b.items : []) {
      if (!keys.has(it?.key)) return res.status(400).json({ error: 'bad_kpi', key: it?.key });
      const t = toNum(it.target);
      if (t === undefined) return res.status(400).json({ error: 'bad_number', key: it.key });
      vals.push([it.key, t]);
    }
    const sid = req.rsess.isBoss ? null : Number(req.rsess.staff_id);
    const up = db.prepare(`INSERT INTO report_kpi_year (site, year, kpi, target, staff_id) VALUES (?,?,?,?,?)
      ON CONFLICT(site, year, kpi) DO UPDATE SET target=excluded.target, staff_id=excluded.staff_id, updated_at=datetime('now','localtime')`);
    const del = db.prepare("DELETE FROM report_kpi_year WHERE site=? AND year=? AND kpi=?");
    db.transaction(() => { for (const [k, t] of vals) t == null ? del.run(b.site, year, k) : up.run(b.site, year, k, t, sid); })();
    res.json({ ok: true, ...view(b.site, year) });
  });

  return { view };
};
