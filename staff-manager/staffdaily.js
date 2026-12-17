'use strict';
// 직원 일일보고 (2026-12-16 대표: "직원들한테도 글로 보고하게" — 일반 직원은 일일보고 탭이 없었다)
//   직원(매니저·총매니저 아닌 사람)이 「오늘」 화면 카드에 3칸(오늘 한 일 · 문제·필요한 것 · 내일 할 일)을 적어 보낸다.
//   저장할 때마다 한 건씩 쌓이고(report_staff_daily), 대표에게 내용까지 알림. 대표·매니저(자기 사업장)·총매니저가 보고,
//   글마다 답글(replies.js kind 'staff').
module.exports = function mountStaffDaily(router, db, { bizToday, chk, notify, bossRowId, staffScope, replies }) {
  db.exec(`CREATE TABLE IF NOT EXISTS report_staff_daily (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    staff_id INTEGER NOT NULL,
    rdate TEXT NOT NULL,
    at TEXT DEFAULT (datetime('now','localtime')),
    data TEXT NOT NULL
  )`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_staff_daily ON report_staff_daily(rdate, staff_id)`);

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
  const entries = (sid, date, req) => db.prepare("SELECT id, at, data FROM report_staff_daily WHERE staff_id=? AND rdate=? ORDER BY id DESC").all(sid, date)
    .map(e => ({ id: e.id, at: String(e.at || '').slice(11, 16), data: parse(e.data), replies: replies ? replies.of('staff', e.id, req) : [] }));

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
    res.json({ mode: 'view', date, people: list.map(u => ({ id: u.id, name: u.name, job: u.job || '', site: siteOf(u), entries: entries(u.id, date, req) })) });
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
    const id = db.prepare("INSERT INTO report_staff_daily (staff_id, rdate, data) VALUES (?,?,?)").run(me.id, date, JSON.stringify(data)).lastInsertRowid;
    // 대표에게 내용까지 바로 (activity.js 는 notified 를 보고 같은 알림을 또 보내지 않는다)
    let notified = false;
    if (notify) {
      const [, m, d] = date.split('-').map(Number);
      const body = `📝 ${me.name} — 일일보고 ${m}/${d}\n` + FIELDS.filter(k => data[k]).map(k => `■ ${LABEL[k]}\n${data[k]}`).join('\n');
      Promise.resolve().then(() => notify(bossRowId(), body, '직원 일일보고', { link: 'staff:' + date + '#staff:' + id })).catch(() => {});
      notified = true;
    }
    res.json({ ok: true, id, notified, entries: entries(me.id, date, req) });
  });

  return { siteOfStaff: id => siteOf(db.prepare("SELECT job FROM report_users WHERE id=?").get(Number(id))) };
};
