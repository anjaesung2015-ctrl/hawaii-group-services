'use strict';
// 직원 일일보고·총매니저 보고에 붙이는 사진 (2026-12-25 대표: "직원들이 보고할때 사진을 올릴수있도록")
//   고르면 먼저 올리고(번호를 받음), 보고를 보낼 때 번호를 같이 보낸다 → 보고 data.photos = [번호]. 그래서 보고가 보이는 모든 화면에 사진도 나온다.
//   보기: 올린 사람 · 대표 · 총매니저 · 그 사업장 매니저. 보낸 보고의 사진은 지울 수 없다.
const fs = require('fs');
const path = require('path');
const MAX = 5, DAY_MAX = 40, BYTES = 5 * 1024 * 1024;
module.exports = function mountRepPhotos(router, db, { photos, chk, staffScope }) {
  db.exec(`CREATE TABLE IF NOT EXISTS report_rep_photos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    staff_id INTEGER NOT NULL,
    at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    file TEXT NOT NULL DEFAULT '',
    sent INTEGER NOT NULL DEFAULT 0
  )`);
  db.exec('CREATE INDEX IF NOT EXISTS idx_rep_photos ON report_rep_photos(staff_id, at)');
  const dir = path.join((photos && photos.dir) || path.join(__dirname, 'photos'), 'report');
  const get = id => db.prepare('SELECT * FROM report_rep_photos WHERE id=?').get(Number(id));
  const siteOf = id => { const u = db.prepare('SELECT job FROM report_users WHERE id=?').get(id), j = u && u.job && chk.job(u.job); return j ? j.site : null; };

  router.post('/rep-photo', (req, res) => {
    const sid = Number(req.rsess.staff_id);
    if (req.rsess.isBoss || !db.prepare("SELECT 1 FROM report_users WHERE id=? AND is_active=1 AND role='staff'").get(sid)) return res.status(403).json({ error: 'staff_only' });
    const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(req.body?.data || ''));
    if (!m) return res.status(400).json({ error: 'bad_image' });
    const buf = Buffer.from(m[1], 'base64');
    if (buf.length > BYTES) return res.status(413).json({ error: 'too_big' });
    if (buf[0] !== 0xff || buf[1] !== 0xd8) return res.status(400).json({ error: 'bad_image' });
    if (db.prepare("SELECT COUNT(*) n FROM report_rep_photos WHERE staff_id=? AND at>=datetime('now','localtime','-1 day')").get(sid).n >= DAY_MAX) return res.status(400).json({ error: 'too_many' });
    const id = Number(db.prepare('INSERT INTO report_rep_photos (staff_id) VALUES (?)').run(sid).lastInsertRowid);
    const file = path.join(get(id).at.slice(0, 10), `${id}.jpg`);
    try {
      fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      fs.writeFileSync(path.join(dir, file), buf);
    } catch (e) { db.prepare('DELETE FROM report_rep_photos WHERE id=?').run(id); return res.status(500).json({ error: 'save_failed' }); }
    db.prepare('UPDATE report_rep_photos SET file=? WHERE id=?').run(file, id);
    res.json({ ok: true, id });
  });
  router.get('/rep-photo/:id', (req, res) => {
    const p = get(req.params.id);
    if (!p || !p.file) return res.status(404).end();
    if (!req.rsess.isBoss && Number(req.rsess.staff_id) !== p.staff_id) {
      const sc = staffScope(req);
      if (!sc || !(sc.all || sc.gm || (sc.sites || []).includes(siteOf(p.staff_id)))) return res.status(403).end();
    }
    res.set('Cache-Control', 'private, max-age=86400');
    res.sendFile(path.join(dir, p.file), err => { if (err && !res.headersSent) res.status(404).end(); });
  });
  // 보내기 전에 × 로 빼기 — 본인 것만
  router.delete('/rep-photo/:id', (req, res) => {
    const p = get(req.params.id);
    if (!p) return res.status(404).json({ error: 'not_found' });
    if (req.rsess.isBoss || Number(req.rsess.staff_id) !== p.staff_id) return res.status(403).json({ error: 'not_yours' });
    if (p.sent) return res.status(403).json({ error: 'already_sent' });
    db.prepare('DELETE FROM report_rep_photos WHERE id=?').run(p.id);
    if (p.file) fs.rmSync(path.join(dir, p.file), { force: true });
    res.json({ ok: true });
  });

  // 보고 저장 때: 본인이 올린 사진 번호만 남긴다 → [번호] / 저장한 뒤 sent 표시
  const own = (ids, sid) => [...new Set((Array.isArray(ids) ? ids : []).map(Number))].filter(n => Number.isInteger(n) && get(n)?.staff_id === Number(sid)).slice(0, MAX);
  const sent = ids => { for (const id of ids || []) db.prepare('UPDATE report_rep_photos SET sent=1 WHERE id=?').run(id); };
  return { own, sent };
};
