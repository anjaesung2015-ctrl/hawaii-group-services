'use strict';
// 직원 일일보고 (2026-12-16 대표: "직원들한테도 글로 보고하게" — 일반 직원은 일일보고 탭이 없었다)
//   직원(매니저·총매니저 아닌 사람)이 「오늘」 화면 카드에 3칸(오늘 한 일 · 문제·필요한 것 · 내일 할 일)을 적어 보낸다.
//   저장할 때마다 한 건씩 쌓이고(report_staff_daily), 대표에게 내용까지 알림. 대표·매니저(자기 사업장)·총매니저가 보고,
//   글마다 답글(replies.js kind 'staff').
module.exports = function mountStaffDaily(router, db, { bizToday, chk, notify, bossRowId, staffScope, replies, repPhotos }) {
  db.exec(`CREATE TABLE IF NOT EXISTS report_staff_daily (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    staff_id INTEGER NOT NULL,
    rdate TEXT NOT NULL,
    at TEXT DEFAULT (datetime('now','localtime')),
    data TEXT NOT NULL
  )`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_staff_daily ON report_staff_daily(rdate, staff_id)`);
  // 대표 확인 (2026-12-18 대표: "직원 일일보고도 확인 누른 건 안 보이게, 확인 안 된 건 계속 노출")
  if (!db.prepare("PRAGMA table_info(report_staff_daily)").all().some(c => c.name === 'boss_ok'))
    db.exec("ALTER TABLE report_staff_daily ADD COLUMN boss_ok INTEGER NOT NULL DEFAULT 0");

  const FIELDS = ['done', 'issue', 'tomorrow'];
  const LABEL = { done: '오늘 한 일', issue: '문제·필요한 것', tomorrow: '내일 할 일' };
  const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
  const yesterday = () => new Date(Date.parse(bizToday() + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10);
  const parse = s => { try { return JSON.parse(s) || {}; } catch (e) { return {}; } };
  const jobOf = u => (u && u.job && chk.job(u.job)) || null;
  const isMgrJob = j => !!j && (j.role === '매니저' || j.role === '총매니저');
  const siteOf = u => { const j = jobOf(u); return j ? j.site : ''; };

  // 보고하는 직원 = 활성 staff 중 매니저·총매니저가 아닌 사람
  const staffList = () => db.prepare("SELECT id, name, job FROM report_users WHERE is_active=1 AND role='staff' ORDER BY id").all()
    .filter(u => !isMgrJob(jobOf(u)));
  const meRow = req => db.prepare("SELECT id, name, job FROM report_users WHERE id=? AND is_active=1 AND role='staff'").get(Number(req.rsess.staff_id));
  const shape = (e, req) => ({ id: e.id, rdate: e.rdate, at: String(e.at || '').slice(11, 16), boss_ok: !!e.boss_ok, data: parse(e.data), replies: replies ? replies.of('staff', e.id, req) : [] });
  const entries = (sid, date, req) => db.prepare("SELECT id, rdate, at, data, boss_ok FROM report_staff_daily WHERE staff_id=? AND rdate=? ORDER BY id DESC").all(sid, date).map(e => shape(e, req));
  // 지난 14일 중 대표가 아직 확인 안 한 보고 (한눈에 오늘 화면에 계속 붙는다)
  const pendingOld = (sid, date, req) => {
    const from = new Date(Date.parse(date + 'T00:00:00Z') - 13 * 86400000).toISOString().slice(0, 10);
    return db.prepare("SELECT id, rdate, at, data, boss_ok FROM report_staff_daily WHERE staff_id=? AND rdate>=? AND rdate<? AND boss_ok=0 ORDER BY rdate DESC, id DESC").all(sid, from, date).map(e => shape(e, req));
  };

  router.get('/staff-daily', (req, res) => {
    const date = isDate(req.query.date) ? String(req.query.date) : bizToday();
    if (!req.rsess.isBoss) {
      const me = meRow(req);
      if (me && !isMgrJob(jobOf(me))) {   // 직원 본인 — 쓰기 카드
        return res.json({ mode: 'mine', date, writable: date === bizToday() || date === yesterday(), entries: entries(me.id, date, req) });
      }
    }
    // 대표 = 전체, 총매니저 = 전체, 사업장 매니저 = 자기 사업장 직원
    const sc = req.rsess.isBoss ? { all: true } : staffScope(req);
    if (!sc) return res.json({ mode: 'none' });
    const list = staffList().filter(u => sc.all || sc.gm || (sc.sites || []).includes(siteOf(u)));
    const withOld = req.rsess.isBoss && String(req.query.pending || '') === '1';   // ?pending=1 — 대표 한눈에(오늘)
    res.json({ mode: 'view', date, people: list.map(u => ({ id: u.id, name: u.name, job: u.job || '', site: siteOf(u), entries: entries(u.id, date, req),
      ...(withOld ? { old: pendingOld(u.id, date, req) } : {}) })) });
  });

  // 대표 ✓ 확인 — 보고 여러 건을 한 번에 (2026-12-18)
  router.post('/staff-daily/ok', (req, res) => {
    if (!req.rsess.isBoss) return res.status(403).json({ error: 'boss_only' });
    const ids = (Array.isArray(req.body?.ids) ? req.body.ids : []).map(Number).filter(n => Number.isInteger(n) && n > 0).slice(0, 200);
    if (!ids.length) return res.status(400).json({ error: 'bad_request' });
    const st = db.prepare("UPDATE report_staff_daily SET boss_ok=? WHERE id=?");
    const ok = req.body?.ok === false ? 0 : 1;
    let n = 0;
    db.transaction(() => { for (const id of ids) n += st.run(ok, id).changes; })();
    res.json({ ok: true, changed: n });
  });

  router.post('/staff-daily', (req, res) => {
    if (req.rsess.isBoss) return res.status(403).json({ error: 'staff_only' });
    const me = meRow(req);
    if (!me || isMgrJob(jobOf(me))) return res.status(403).json({ error: 'staff_only' });
    const date = isDate(req.body?.date) ? String(req.body.date) : bizToday();
    if (date !== bizToday() && date !== yesterday()) return res.status(400).json({ error: 'past_locked' });
    const data = {};
    for (const k of FIELDS) { const v = String(req.body?.[k] || '').trim(); if (v) data[k] = v.slice(0, 3000); }
    if (!Object.keys(data).length) return res.status(400).json({ error: 'empty' });
    const ph = repPhotos ? repPhotos.own(req.body?.photos, me.id) : [];   // 사진 (repphotos.js)
    if (ph.length) data.photos = ph;
    const id = db.prepare("INSERT INTO report_staff_daily (staff_id, rdate, data) VALUES (?,?,?)").run(me.id, date, JSON.stringify(data)).lastInsertRowid;
    if (ph.length) repPhotos.sent(ph);
    // 대표에게 내용까지 바로 (activity.js 는 notified 를 보고 같은 알림을 또 보내지 않는다)
    let notified = false;
    if (notify) {
      const [, m, d] = date.split('-').map(Number);
      const body = `📝 ${me.name} — 일일보고 ${m}/${d}\n` + FIELDS.filter(k => data[k]).map(k => `■ ${LABEL[k]}\n${data[k]}`).join('\n') + (ph.length ? `\n📷 사진 ${ph.length}장` : '');
      Promise.resolve().then(() => notify(bossRowId(), body, '직원 일일보고', { link: 'staff:' + date + '#staff:' + id })).catch(() => {});
      notified = true;
    }
    res.json({ ok: true, id, notified, entries: entries(me.id, date, req) });
  });

  return { siteOfStaff: id => siteOf(db.prepare("SELECT job FROM report_users WHERE id=?").get(Number(id))) };
};
