'use strict';
// 알림함 (2026-12-16 대표: "폰 바탕화면 앱에 숫자가 보이는데 들어가면 안 보인다 — 그 숫자 의미를 누르면 볼 수 있게")
//   폰 아이콘 숫자 = 아직 안 본 폰 알림. 보낸 알림(notify)을 전부 report_notif 에 남기고,
//   앱 위쪽 🔔 를 누르면 목록으로 보인다. 폰 알림 받을 곳이 없는 직원도 앱 안에서 볼 수 있다.
function ensure(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS report_notif (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    staff_id INTEGER NOT NULL,
    at TEXT DEFAULT (datetime('now','localtime')),
    title TEXT,
    body TEXT,
    link TEXT,                     -- 'rep:YYYY-MM-DD' 등 — 누르면 그 화면으로
    read_at TEXT
  )`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_notif_staff ON report_notif(staff_id, id)`);
}

function mountNotifs(router, db, { bossRowId }) {
  ensure(db);
  const meId = req => req.rsess.isBoss ? (req.rsess.admin ? Number(req.rsess.staff_id) : bossRowId()) : Number(req.rsess.staff_id);
  router.get('/notifs', (req, res) => {
    const me = meId(req);
    if (!me) return res.json({ unread: 0, items: [] });
    const items = db.prepare(`SELECT id, at, title, body, link, read_at FROM report_notif
      WHERE staff_id=? AND at >= datetime('now','localtime','-30 days') ORDER BY id DESC LIMIT 60`).all(me)
      .map(r => ({ id: r.id, at: String(r.at || '').slice(5, 16), title: r.title || '', body: r.body || '', link: r.link || null, unread: !r.read_at }));
    const unread = db.prepare("SELECT COUNT(*) n FROM report_notif WHERE staff_id=? AND read_at IS NULL AND at >= datetime('now','localtime','-30 days')").get(me).n;
    res.json({ unread, items });
  });
  router.post('/notifs/read', (req, res) => {
    const me = meId(req);
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(Number).filter(Number.isInteger).slice(0, 100) : null;
    if (me && ids && ids.length) {   // 알림 하나만 (화면 아래 띄운 알림을 눌렀을 때)
      const st = db.prepare("UPDATE report_notif SET read_at=datetime('now','localtime') WHERE staff_id=? AND id=? AND read_at IS NULL");
      for (const id of ids) st.run(me, id);
    } else if (me) db.prepare("UPDATE report_notif SET read_at=datetime('now','localtime') WHERE staff_id=? AND read_at IS NULL").run(me);
    res.json({ ok: true });
  });
}

module.exports = mountNotifs;
module.exports.ensure = ensure;
