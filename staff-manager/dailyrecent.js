'use strict';
// 매니저 일일보고 최근 목록 (2026-12-09 대표 요청: "매니저들 일일보고가 나한테 보이게")
//   날짜를 넘기지 않아도 최근 며칠 동안 올라온 보고(사업장 보고 report_daily_log + 총괄 보고 report_gm_daily)를
//   최신 것부터 한 번에 보여 준다. 대표 전용, 보기만.
module.exports = function mountDailyRecent(router, db, { bizToday, checkedOf, replies }) {
  const parse = s => { try { return JSON.parse(s) || {}; } catch (e) { return {}; } };
  router.get('/daily/recent', (req, res) => {
    if (!req.rsess.isBoss) return res.status(403).json({ error: 'boss_only' });
    const days = Math.min(60, Math.max(1, Number(req.query.days) || 14));
    // ?date=YYYY-MM-DD 면 그날 하루만 (일일보고 탭: 고른 날짜 것만, 2026-12-09)
    const one = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.date || '')) ? String(req.query.date) : null;
    const to = one || bizToday();
    const from = one || new Date(Date.parse(bizToday() + 'T00:00:00Z') - (days - 1) * 86400000).toISOString().slice(0, 10);
    const has = t => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(t);
    const out = [];
    const hasActive = db.prepare("PRAGMA table_info(report_users)").all().some(c => c.name === 'is_active');   // 앱에서 뺀 사람 보고는 최근 목록에서 빼고, 날짜를 고르면 보인다
    if (has('report_daily_log')) {
      const fields = has('report_daily_field') ? new Map(db.prepare("SELECT id, name FROM report_daily_field").all().map(f => [String(f.id), f.name])) : new Map();
      for (const r of db.prepare(`SELECT l.id, l.site, l.rdate, l.at, l.data, l.staff_id, u.name FROM report_daily_log l LEFT JOIN report_users u ON u.id=l.staff_id WHERE l.rdate BETWEEN ? AND ?${one || !hasActive ? '' : ' AND COALESCE(u.is_active,1)=1'} ORDER BY l.at DESC, l.id DESC LIMIT 200`).all(from, to)) {
        const data = parse(r.data);
        if (data.custom && typeof data.custom === 'object') {
          data.custom = Object.entries(data.custom).filter(([, v]) => v != null && String(v).trim() !== '')
            .map(([k, v]) => ({ name: fields.get(String(k).replace(/^x/, '')) || k, value: v }));
        }
        out.push({ kind: 'site', id: r.id, replies: replies ? replies.of('site', r.id, req) : [], staff_id: r.staff_id, site: r.site, rdate: r.rdate, at: r.at, name: r.name || '', data });
      }
    }
    if (has('report_gm_daily')) {
      for (const r of db.prepare("SELECT g.id, g.rdate, g.at, g.data, g.staff_id, u.name FROM report_gm_daily g LEFT JOIN report_users u ON u.id=g.staff_id WHERE g.rdate BETWEEN ? AND ? ORDER BY g.at DESC, g.id DESC LIMIT 100").all(from, to)) {
        out.push({ kind: 'gm', id: r.id, replies: replies ? replies.of('gm', r.id, req) : [], staff_id: r.staff_id, rdate: r.rdate, at: r.at, name: r.name || '', data: parse(r.data) });
      }
    }
    // 대표 확인 여부 — 사업장 보고는 report_daily(사업장·날짜), 총매니저 보고는 report_gm_daily_boss(날짜·사람)
    //   2026-12-18 대표: "내가 확인 누른 건 안 보이게, 체크 안 된 건 계속 노출"
    const okSite = has('report_daily') ? db.prepare("SELECT boss_ok FROM report_daily WHERE site=? AND rdate=?") : null;
    const okGm = has('report_gm_daily_boss') ? db.prepare("SELECT boss_ok FROM report_gm_daily_boss WHERE rdate=? AND staff_id=?") : null;
    for (const e of out) {
      const row = e.kind === 'site' ? (okSite && okSite.get(e.site, e.rdate)) : (okGm && okGm.get(e.rdate, e.staff_id));
      e.boss_ok = !!(row && row.boss_ok);
    }
    out.sort((a, b) => String(b.at).localeCompare(String(a.at)));
    // 보고하는 사람 (총매니저·매니저) — 화면에서 사람마다 따로 칸을 만든다. 보고가 없어도 칸은 보인다
    const cols = db.prepare("PRAGMA table_info(report_users)").all().map(c => c.name);
    const managers = (cols.includes('job') && cols.includes('is_active'))
      ? db.prepare("SELECT id, name, job FROM report_users WHERE is_active=1 AND job LIKE '%매니저%' ORDER BY (job='총매니저') DESC, id").all()
      : [];
    // 매니저마다 그동안 완료 체크한 할 일 — 화면에서 날짜별 「오늘 한 일」에 자동으로 붙는다
    if (checkedOf) for (const m of managers) m.checked = checkedOf(m.id, from, to);
    // 그날 체크한 일 묶음마다 답글 (replies.js kind 'day', 2026-12-16 대표: "미가 체크 목록에도 답글")
    if (replies) for (const m of managers) {
      m.day_replies = {};
      for (const dt of new Set((m.checked || []).map(i => i.date))) m.day_replies[dt] = replies.of('day', m.id, req, dt);
    }
    res.json({ from, managers, items: out.slice(0, 200) });
  });
};
