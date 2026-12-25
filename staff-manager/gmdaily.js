'use strict';
// 총괄 일일보고 (2026-12-08 대표 요청: "미가도 나한테 일일보고하도록")
//   총매니저(job '총매니저')가 하루 보고를 쓴다. 사업장 보고(report_daily)와 따로 — 사업장 합계·KPI 계산에 섞이지 않게.
//   다른 보고처럼 쌓이는 목록: 저장할 때마다 한 건(적은 칸만), 칸은 늘 빈 칸.
//   대표는 일일보고 탭 맨 위에서 보고 확인 ✓·코멘트. 저장하면 보고 내용을 통째로 대표에게 알린다 (2026-12-24 대표 "미가 보고가 안 와" — 전엔 '저장'이라고만 갔음).
const LABEL = { done: '오늘 한 일', check: '두 사업장 점검', issue: '문제와 해결', decide: '대표 결정 필요', tomorrow: '내일 계획' };
const FIELDS = ['done', 'check', 'issue', 'decide', 'tomorrow'];   // 오늘 한 일 · 두 사업장 점검 · 문제·해결 · 대표 결정 필요 · 내일 계획

module.exports = function mountGmDaily(router, db, { bizToday, chk, checkedOf, replies, notify, bossRowId, repPhotos }) {
  db.exec(`CREATE TABLE IF NOT EXISTS report_gm_daily (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    rdate TEXT NOT NULL, staff_id INTEGER NOT NULL,
    at TEXT DEFAULT (datetime('now','localtime')),
    data TEXT NOT NULL
  )`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_gm_daily ON report_gm_daily(rdate)`);
  db.exec(`CREATE TABLE IF NOT EXISTS report_gm_daily_boss (
    rdate TEXT NOT NULL, staff_id INTEGER NOT NULL,
    boss_ok INTEGER NOT NULL DEFAULT 0, boss_comment TEXT,
    PRIMARY KEY (rdate, staff_id)
  )`);

  const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
  const gms = () => db.prepare("SELECT id, name, job FROM report_users WHERE is_active=1 AND role='staff' AND job IS NOT NULL ORDER BY id").all()
    .filter(u => { const j = chk.job(u.job); return j && j.role === '총매니저'; });
  const isGm = req => !req.rsess.isBoss && gms().some(g => g.id === Number(req.rsess.staff_id));
  const yesterday = () => new Date(Date.parse(bizToday() + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10);
  const parse = s => { try { return JSON.parse(s) || {}; } catch (e) { return {}; } };

  function entriesOf(date, staffId, req) {
    return db.prepare("SELECT id, at, data FROM report_gm_daily WHERE rdate=? AND staff_id=? ORDER BY id DESC").all(date, staffId)
      .map(e => ({ id: e.id, at: String(e.at || '').slice(11, 16), data: parse(e.data),
        replies: (replies && req) ? replies.of('gm', e.id, req) : [] }));   // 글마다 답글 (replies.js, 2026-12-16)
  }
  function cardOf(g, date, req) {
    const b = db.prepare("SELECT boss_ok, boss_comment FROM report_gm_daily_boss WHERE rdate=? AND staff_id=?").get(date, g.id) || {};
    // 체크만 해도 보고 처리 (2026-12-09 대표: "오늘 미가가 한 일이 있는데 왜 자꾸 없다고 해?") — 그날 체크한 할 일·체크리스트
    const entries = entriesOf(date, g.id, req);
    const checked = checkedOf ? checkedOf(g.id, date) : [];
    return { staff_id: g.id, name: g.name, entries, checked, day_replies: (replies && req) ? replies.of('day', g.id, req, date) : [], by_check: !entries.length && checked.length > 0, boss_ok: !!b.boss_ok, boss_comment: b.boss_comment || '' };
  }

  // 대표: 총매니저 전원 / 총매니저: 본인 것만. 그 밖엔 show:false
  router.get('/gm-daily', (req, res) => {
    const date = isDate(req.query.date) ? String(req.query.date) : bizToday();
    if (req.rsess.isBoss) return res.json({ show: gms().length > 0, writable: false, cards: gms().map(g => cardOf(g, date, req)) });
    if (!isGm(req)) return res.json({ show: false, cards: [] });
    const me = gms().find(g => g.id === Number(req.rsess.staff_id));
    res.json({ show: true, writable: date === bizToday() || date === yesterday(), cards: [cardOf(me, date, req)] });
  });

  // 총매니저 보고 저장 — 오늘·어제만, 적은 칸만 한 건으로 쌓인다
  router.post('/gm-daily', (req, res) => {
    if (!isGm(req)) return res.status(403).json({ error: 'gm_only' });
    const b = req.body || {};
    const date = isDate(b.date) ? String(b.date) : bizToday();
    if (date !== bizToday() && date !== yesterday()) return res.status(403).json({ error: 'past_locked' });
    const data = {};
    for (const k of FIELDS) { const v = String(b[k] || '').trim().slice(0, 3000); if (v) data[k] = v; }
    if (!Object.keys(data).length) return res.status(400).json({ error: 'empty' });
    const ph = repPhotos ? repPhotos.own(b.photos, req.rsess.staff_id) : [];   // 사진 (repphotos.js)
    if (ph.length) data.photos = ph;
    const sid = Number(req.rsess.staff_id), json = JSON.stringify(data);
    // 버튼을 두 번 눌러도 한 건만 (5분 안 같은 글)
    const dup = db.prepare("SELECT id FROM report_gm_daily WHERE staff_id=? AND rdate=? AND data=? AND at>=datetime('now','localtime','-5 minutes') ORDER BY id DESC").get(sid, date, json);
    if (dup) return res.json({ ok: true, id: dup.id, notified: true });
    const id = db.prepare("INSERT INTO report_gm_daily (rdate, staff_id, data) VALUES (?,?,?)").run(date, sid, json).lastInsertRowid;
    if (ph.length) repPhotos.sent(ph);
    let notified = false;
    if (notify) {
      const [, m, d] = date.split('-').map(Number), me = gms().find(g => g.id === sid);
      const body = `📝 ${me.name} — 총매니저 일일보고 ${m}/${d}\n` + FIELDS.filter(k => data[k]).map(k => `■ ${LABEL[k]}\n${data[k]}`).join('\n') + (ph.length ? `\n📷 사진 ${ph.length}장` : '');
      Promise.resolve().then(() => notify(bossRowId(), body, `${me.name} 일일보고`, { link: 'rep:' + date + '#gm:' + id })).catch(() => {});
      notified = true;   // activity.js 가 같은 알림을 또 보내지 않는다
    }
    res.json({ ok: true, id, notified });
  });

  // 대표 확인 ✓·코멘트
  router.patch('/gm-daily/boss', (req, res) => {
    if (!req.rsess.isBoss) return res.status(403).json({ error: 'boss_only' });
    const b = req.body || {};
    const sid = Number(b.staff_id);
    if (!isDate(b.date) || !gms().some(g => g.id === sid)) return res.status(400).json({ error: 'bad_request' });
    db.prepare("INSERT OR IGNORE INTO report_gm_daily_boss (rdate, staff_id) VALUES (?,?)").run(b.date, sid);
    if ('boss_ok' in b) db.prepare("UPDATE report_gm_daily_boss SET boss_ok=? WHERE rdate=? AND staff_id=?").run(b.boss_ok ? 1 : 0, b.date, sid);
    if ('boss_comment' in b) db.prepare("UPDATE report_gm_daily_boss SET boss_comment=? WHERE rdate=? AND staff_id=?").run(String(b.boss_comment || '').trim().slice(0, 2000), b.date, sid);
    res.json({ ok: true });
  });

  const checkCount = (date, id) => (checkedOf ? checkedOf(id, date).length : 0);
  return { gms, entriesOf, checkCount, FIELDS };
};
