'use strict';
// 팀 코칭 — 매니저가 자기 팀원을 챙긴 기록 (1:1 면담·칭찬·피드백·성장 목표).
//  - 사업장 매니저 : 그 사업장 직원(매니저 제외)
//  - 총매니저      : 사업장 매니저들 (+ 매니저가 없는 사업장의 직원)
//  - 대표는 '나의 비서' 앱에서 이 기록을 읽어 매니저가 팀을 잘 챙기는지 본다.
const KINDS = ['1on1', 'praise', 'feedback', 'goal'];

function addDays(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
const daysBetween = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);

// 팀 구성 — 비서 앱도 같은 규칙을 쓰도록 순수 함수로 둔다
function teamOf(coach, users, jobOf) {
  const cj = jobOf(coach.job);
  if (!cj) return [];
  const others = users.filter(u => u.id !== coach.id);
  if (cj.role === '매니저') return others.filter(u => { const j = jobOf(u.job); return j && j.site === cj.site && j.role !== '매니저' && j.role !== '총매니저'; });
  if (cj.role === '총매니저') {
    const mgrSites = new Set(users.map(u => jobOf(u.job)).filter(j => j && j.role === '매니저').map(j => j.site));
    return others.filter(u => {
      const j = jobOf(u.job);
      if (!j || j.role === '총매니저') return false;
      return j.role === '매니저' || !mgrSites.has(j.site);
    });
  }
  return [];
}

module.exports = function mountCoach(router, db, { bizToday, chk }) {
  db.exec(`CREATE TABLE IF NOT EXISTS report_coach (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    coach_id INTEGER NOT NULL,
    staff_id INTEGER NOT NULL,
    kind TEXT NOT NULL,
    cdate TEXT NOT NULL,
    text TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now','localtime'))
  );
  CREATE INDEX IF NOT EXISTS idx_coach_staff ON report_coach(staff_id, cdate);`);

  const users = () => db.prepare("SELECT id, name, job FROM report_users WHERE is_active=1 AND role='staff' AND job IS NOT NULL ORDER BY id").all();
  function me(req) {
    if (req.rsess.isBoss) return null;
    return db.prepare("SELECT id, name, job FROM report_users WHERE id=? AND is_active=1 AND role='staff'").get(Number(req.rsess.staff_id)) || null;
  }
  const team = coach => teamOf(coach, users(), chk.job);

  router.get('/coach', (req, res) => {
    const c = me(req);
    const list = c ? team(c) : [];
    if (!list.length) return res.status(403).json({ error: 'manager_only' });
    const t = bizToday();
    const last = db.prepare('SELECT MAX(cdate) d FROM report_coach WHERE coach_id=? AND staff_id=? AND kind=?');
    const goal = db.prepare("SELECT text, cdate FROM report_coach WHERE coach_id=? AND staff_id=? AND kind='goal' ORDER BY cdate DESC, id DESC LIMIT 1");
    const n30 = db.prepare('SELECT COUNT(*) n FROM report_coach WHERE coach_id=? AND staff_id=? AND cdate>=?');
    // 지난 7일 체크리스트 완료율 (오늘 제외)
    const ck = db.prepare('SELECT COUNT(*) total, COALESCE(SUM(done),0) done FROM report_items WHERE staff_id=? AND tpl_key IS NOT NULL AND item_date BETWEEN ? AND ?');
    const from = addDays(t, -7), to = addDays(t, -1);
    res.json({
      today: t,
      team: list.map(u => {
        const o = last.get(c.id, u.id, '1on1').d, p = last.get(c.id, u.id, 'praise').d, g = goal.get(c.id, u.id), k = ck.get(u.id, from, to);
        return { id: u.id, name: u.name, job: u.job, last1on1: o || null, days1on1: o ? daysBetween(o, t) : null,
          lastPraise: p || null, daysPraise: p ? daysBetween(p, t) : null, goal: g ? g.text : null,
          notes30: n30.get(c.id, u.id, addDays(t, -30)).n, check: k.total ? Math.round(k.done / k.total * 100) : null };
      }),
    });
  });

  router.get('/coach/notes', (req, res) => {
    const c = me(req), sid = Number(req.query.staff_id);
    if (!c || !team(c).some(u => u.id === sid)) return res.status(403).json({ error: 'not_your_team' });
    res.json(db.prepare('SELECT id, kind, cdate, text FROM report_coach WHERE coach_id=? AND staff_id=? ORDER BY cdate DESC, id DESC LIMIT 200').all(c.id, sid));
  });

  router.post('/coach/notes', (req, res) => {
    const c = me(req), b = req.body || {}, sid = Number(b.staff_id);
    if (!c || !team(c).some(u => u.id === sid)) return res.status(403).json({ error: 'not_your_team' });
    if (!KINDS.includes(b.kind)) return res.status(400).json({ error: 'bad_kind' });
    const text = String(b.text || '').trim().slice(0, 1000);
    if (!text) return res.status(400).json({ error: 'empty' });
    const t = bizToday(), date = String(b.date || t);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > t || date < addDays(t, -7)) return res.status(400).json({ error: 'bad_date' });
    const r = db.prepare('INSERT INTO report_coach (coach_id, staff_id, kind, cdate, text) VALUES (?,?,?,?,?)').run(c.id, sid, b.kind, date, text);
    res.json({ ok: true, id: r.lastInsertRowid });
  });

  router.delete('/coach/notes/:id', (req, res) => {
    const c = me(req);
    if (!c) return res.status(403).json({ error: 'manager_only' });
    const r = db.prepare('DELETE FROM report_coach WHERE id=? AND coach_id=?').run(Number(req.params.id), c.id);
    res.json({ ok: r.changes > 0 });
  });

  // 직원 본인: 나에게 남겨진 칭찬과 성장 목표 (면담·피드백 내용은 매니저 메모라 보여 주지 않는다)
  router.get('/coach/mine', (req, res) => {
    const c = me(req);
    if (!c) return res.json({ praise: [], goal: null });
    const praise = db.prepare("SELECT r.cdate, r.text, u.name coach FROM report_coach r JOIN report_users u ON u.id=r.coach_id WHERE r.staff_id=? AND r.kind='praise' ORDER BY r.cdate DESC, r.id DESC LIMIT 5").all(c.id);
    const goal = db.prepare("SELECT r.cdate, r.text, u.name coach FROM report_coach r JOIN report_users u ON u.id=r.coach_id WHERE r.staff_id=? AND r.kind='goal' ORDER BY r.cdate DESC, r.id DESC LIMIT 1").get(c.id) || null;
    res.json({ praise, goal });
  });
};
module.exports.teamOf = teamOf;
module.exports.KINDS = KINDS;
