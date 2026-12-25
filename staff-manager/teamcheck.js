'use strict';
// 매니저가 맡은 직원의 사진·할 일을 날짜별로 보고 ✓ 확인 (2026-12-25 대표: "두 매니저가 직원들 확인할 수 있도록")
//   구엔 = 피트니스 직원, 미가 = 두 사업장 전부. 확인은 사람·날짜마다 매니저별로 남고 대표 「지시」 화면 직원 카드에도 보인다.
//   「다시」 = 사진이 잘못됐을 때: 그 줄을 미완료로 돌리고 직원에게 알림 (오늘 것만 — 지난 날 사진은 직원이 다시 못 올린다). 사진은 지우지 않는다.
module.exports = function mountTeamCheck(router, db, { bizToday, staffScope, teamAllowed, notify, chk }) {
  db.exec(`CREATE TABLE IF NOT EXISTS report_team_check (
    staff_id INTEGER NOT NULL, cdate TEXT NOT NULL, by_id INTEGER NOT NULL,
    at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    PRIMARY KEY (staff_id, cdate, by_id)
  )`);
  const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
  const checksOf = (sid, date) => db.prepare("SELECT c.by_id, u.name, c.at FROM report_team_check c JOIN report_users u ON u.id=c.by_id WHERE c.staff_id=? AND c.cdate=? ORDER BY c.at").all(sid, date)
    .map(c => ({ by_id: c.by_id, name: c.name, at: c.at.slice(5, 16) }));
  // 맡은 직원인가 (매니저·총매니저만, 본인 제외)
  function mine(req, sid) {
    const scope = staffScope(req);
    if (!scope || scope.all || sid === Number(req.rsess.staff_id)) return null;
    const u = db.prepare("SELECT id, name, role, job, is_active FROM report_users WHERE id=?").get(sid);
    return u && u.is_active && teamAllowed(scope, u) ? u : null;
  }
  router.post('/team/check', (req, res) => {
    const b = req.body || {}, sid = Number(b.staff_id), date = String(b.date || '');
    if (!mine(req, sid)) return res.status(403).json({ error: 'not_your_staff' });
    if (!isDate(date) || date > bizToday()) return res.status(400).json({ error: 'bad_date' });
    const me = Number(req.rsess.staff_id);
    if (b.ok === false) db.prepare("DELETE FROM report_team_check WHERE staff_id=? AND cdate=? AND by_id=?").run(sid, date, me);
    else db.prepare("INSERT OR REPLACE INTO report_team_check (staff_id, cdate, by_id) VALUES (?,?,?)").run(sid, date, me);
    res.json({ ok: true, checks: checksOf(sid, date) });
  });
  router.post('/team/redo', (req, res) => {
    const it = db.prepare("SELECT * FROM report_items WHERE id=?").get(Number(req.body?.item_id));
    if (!it) return res.status(404).json({ error: 'not_found' });
    if (!mine(req, it.staff_id)) return res.status(403).json({ error: 'not_your_staff' });
    if (it.item_date !== bizToday()) return res.status(400).json({ error: 'past_locked' });
    if (!it.done) return res.json({ ok: true });   // 두 번 눌러도 알림은 한 번
    db.prepare("UPDATE report_items SET done=0, updated_at=datetime('now','localtime') WHERE id=?").run(it.id);
    if (notify) {
      const d = chk.decorate([{ ...it }])[0], by = db.prepare("SELECT name FROM report_users WHERE id=?").get(Number(req.rsess.staff_id))?.name || '';
      Promise.resolve().then(() => notify(it.staff_id, `📷 Зургаа дахин авна уу\n${d.tpl_mn || it.title}\n— ${by}`, 'Зураг дахин авах')).catch(() => {});
    }
    res.json({ ok: true });
  });
  return { checksOf };
};
