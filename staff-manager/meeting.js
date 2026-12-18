'use strict';
// 오늘 미팅 팝업 (2026-12-18 대표: "오늘 미팅할 내용을 팝업처럼 띄워 줘")
//   대표만. 날짜별 미팅 체크리스트(report_meeting.data = { title, sections:[{ title, items:[{ t, done }] }] }).
//   체크는 서버에 저장 → 폰·PC 똑같이 보인다. 화면 public/meeting.js(mt*).
//   자동 채우기(2026-12-18): 화면이 열 때마다 업무보고 데이터로 목록을 만들어 PUT — 줄마다 고정 키(k)로 체크를 이어 받는다.
function mountMeeting(router, db, { bizToday }) {
  db.exec(`CREATE TABLE IF NOT EXISTS report_meeting (
    mdate TEXT PRIMARY KEY,
    data TEXT NOT NULL,
    updated_at TEXT DEFAULT (datetime('now','localtime'))
  )`);
  const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
  const load = d => { const r = db.prepare("SELECT data FROM report_meeting WHERE mdate=?").get(d); try { return r ? JSON.parse(r.data) : null; } catch (e) { return null; } };
  const boss = req => !!(req.rsess && req.rsess.isBoss && !req.rsess.viewAs);

  router.get('/meeting', (req, res) => {
    if (!boss(req)) return res.status(403).json({ error: 'boss_only' });
    const date = isDate(req.query.date) ? req.query.date : bizToday();
    res.json({ date, meeting: load(date) });
  });
  // 미팅 내용 올리기/바꾸기 (대표) — 같은 줄의 체크는 남긴다
  router.put('/meeting', (req, res) => {
    if (!boss(req)) return res.status(403).json({ error: 'boss_only' });
    const b = req.body || {};
    const date = isDate(b.date) ? b.date : bizToday();
    if (!Array.isArray(b.sections) || !b.sections.length) return res.status(400).json({ error: 'sections_required' });
    const old = load(date);
    const wasDone = new Set();
    if (old) for (const s of old.sections || []) for (const it of s.items || []) if (it.done) wasDone.add(it.k ? 'k:' + it.k : it.t);
    const m = { title: String(b.title || '').slice(0, 100), sections: b.sections.slice(0, 30).map(s => ({
      title: String(s.title || '').slice(0, 100),
      items: (Array.isArray(s.items) ? s.items : []).slice(0, 60).map(x => {
        const t = String(typeof x === 'string' ? x : (x && x.t) || '').slice(0, 300);
        const k = x && typeof x === 'object' && x.k ? String(x.k).slice(0, 80) : null;
        return k ? { k, t, done: wasDone.has('k:' + k) } : { t, done: wasDone.has(t) };
      }).filter(x => x.t),
    })) };
    db.prepare(`INSERT INTO report_meeting (mdate, data) VALUES (?,?)
      ON CONFLICT(mdate) DO UPDATE SET data=excluded.data, updated_at=datetime('now','localtime')`).run(date, JSON.stringify(m));
    res.json({ ok: true, date, meeting: m });
  });
  router.post('/meeting/check', (req, res) => {
    if (!boss(req)) return res.status(403).json({ error: 'boss_only' });
    const b = req.body || {};
    const date = isDate(b.date) ? b.date : bizToday();
    const m = load(date);
    const it = m && m.sections?.[Number(b.s)]?.items?.[Number(b.i)];
    if (!it) return res.status(404).json({ error: 'not_found' });
    it.done = !!b.done;
    db.prepare("UPDATE report_meeting SET data=?, updated_at=datetime('now','localtime') WHERE mdate=?").run(JSON.stringify(m), date);
    res.json({ ok: true });
  });
}
module.exports = mountMeeting;
