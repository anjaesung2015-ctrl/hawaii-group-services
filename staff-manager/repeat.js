'use strict';
// 매일 반복되는 내 할 일 (2026-12-07 대표 요청: "체크리스트가 안 지워지게 매일 반복되게, 추가로 필요한 게 있으면 추가할 수 있게")
//   직무 체크리스트(업무표)는 원래 매일 다시 들어간다. 여기는 사람마다 따로 더하는 '매일 할 일'.
//   한 번 넣으면 매일 그 사람의 오늘 목록에 다시 들어간다 (tpl_key = 'my|<id>', 하루 한 줄).
//   × 로는 안 지워지고, '반복 끄기'를 해야 다음 날부터 안 들어간다. 지난 기록은 그대로.
//   넣기·끄기: 본인, 대표, 그 직원을 맡은 매니저
module.exports = function mountRepeat(router, db, { bizToday, managesOwner }) {
  db.exec(`CREATE TABLE IF NOT EXISTS report_repeat (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    staff_id INTEGER NOT NULL,
    title TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1,
    created_by INTEGER,
    created_at TEXT DEFAULT (datetime('now','localtime')),
    off_at TEXT
  )`);
  const ins = db.prepare("INSERT OR IGNORE INTO report_items (staff_id, period, item_date, title, memo, tpl_key) VALUES (?,'today',?,?,'',?)");
  const actives = db.prepare("SELECT id, title FROM report_repeat WHERE staff_id=? AND active=1 ORDER BY id");

  // 그날 반복 할 일을 넣는다 (여러 번 불러도 한 줄)
  function ensure(staffId, date) {
    let n = 0;
    for (const r of actives.all(staffId)) n += ins.run(staffId, date, r.title, 'my|' + r.id).changes;
    return n;
  }
  const isMy = key => typeof key === 'string' && key.startsWith('my|');

  function canEdit(req, staffId) {
    if (req.rsess.isBoss) return true;
    if (Number(req.rsess.staff_id) === Number(staffId)) return true;
    return managesOwner(req, Number(staffId));
  }

  router.post('/repeat', (req, res) => {
    const b = req.body || {};
    const title = String(b.title || '').trim().slice(0, 200);
    if (!title) return res.status(400).json({ error: 'title_required' });
    const sid = Number(b.staff_id || (req.rsess.isBoss ? 0 : req.rsess.staff_id));
    if (!sid) return res.status(400).json({ error: 'staff_id_required' });
    if (!db.prepare("SELECT 1 FROM report_users WHERE id=? AND is_active=1").get(sid)) return res.status(404).json({ error: 'not_found' });
    if (!canEdit(req, sid)) return res.status(403).json({ error: 'forbidden' });
    const r = db.prepare("INSERT INTO report_repeat (staff_id, title, created_by) VALUES (?,?,?)").run(sid, title, req.rsess.isBoss ? null : Number(req.rsess.staff_id));
    ins.run(sid, bizToday(), title, 'my|' + r.lastInsertRowid);   // 오늘부터 바로
    res.json({ ok: true, id: r.lastInsertRowid });
  });

  // 반복 끄기 — 오늘 줄은 손대지 않았으면 치우고, 체크·메모가 있으면 기록으로 남긴다
  router.post('/repeat/:id/off', (req, res) => {
    const r = db.prepare("SELECT * FROM report_repeat WHERE id=?").get(Number(req.params.id));
    if (!r) return res.status(404).json({ error: 'not_found' });
    if (!canEdit(req, r.staff_id)) return res.status(403).json({ error: 'forbidden' });
    db.prepare("UPDATE report_repeat SET active=0, off_at=datetime('now','localtime') WHERE id=?").run(r.id);
    db.prepare("DELETE FROM report_items WHERE staff_id=? AND item_date=? AND tpl_key=? AND done=0 AND COALESCE(memo,'')=''").run(r.staff_id, bizToday(), 'my|' + r.id);
    res.json({ ok: true });
  });

  return { ensure, isMy };
};
