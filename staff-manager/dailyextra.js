'use strict';
// 부가세 · 직원 근태 · 추가 근무 (2026-12-23 대표: "부가세 금액 적는 란, 직원 추가 근무시간 적는 란, 근태는 매니저들이 적게, 사진 첨부")
//   부가세 = 사업장·날짜마다 금액 하나 (그 사업장 매니저 + 총매니저는 두 곳 다, 2026-12-24 대표).
//   근태 = 직원·날짜마다 출근/지각/결근/휴무 + 추가 근무 시간 + 이유. 직원은 못 적는다.
//     사업장 매니저 → 자기 사업장 직원, 총매니저 → 사업장 매니저들과 본인(묶음 이름 '매니저'). 대표는 보기만.
//   사진 = 부가세(영수증)·근태 각각 하루 5장. 오늘·어제 것만 쓴다 (일일보고와 같음).
const fs = require('fs');
const path = require('path');
const STATUS = ['work', 'late', 'absent', 'off'];
const MGR = '매니저';
const PHOTO_MAX = 5;
const PHOTO_BYTES = 5 * 1024 * 1024;
const VAT_MAX = 1e12;

module.exports = function mountDailyExtra(router, db, { bizToday, chk, daily, photos, clock, photoAlert }) {
  db.exec(`CREATE TABLE IF NOT EXISTS report_vat (
    site TEXT NOT NULL, rdate TEXT NOT NULL, amount INTEGER NOT NULL, staff_id INTEGER,
    updated_at TEXT DEFAULT (datetime('now','localtime')), PRIMARY KEY (site, rdate)
  )`);
  db.exec(`CREATE TABLE IF NOT EXISTS report_staff_att (
    staff_id INTEGER NOT NULL, rdate TEXT NOT NULL, site TEXT NOT NULL,
    status TEXT, ot_hours REAL, reason TEXT, by_id INTEGER,
    updated_at TEXT DEFAULT (datetime('now','localtime')), PRIMARY KEY (staff_id, rdate)
  )`);
  db.exec(`CREATE TABLE IF NOT EXISTS report_extra_photos (
    id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, site TEXT NOT NULL, rdate TEXT NOT NULL,
    staff_id INTEGER NOT NULL, taken_at TEXT NOT NULL, file TEXT NOT NULL DEFAULT ''
  )`);
  db.exec('CREATE INDEX IF NOT EXISTS idx_staff_att_date ON report_staff_att(rdate)');
  db.exec('CREATE INDEX IF NOT EXISTS idx_extra_photos ON report_extra_photos(site, rdate)');
  const photoDir = path.join((photos && photos.dir) || path.join(__dirname, 'photos'), 'extra');

  const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
  const canWrite = d => d === bizToday() || d === daily.addDays(bizToday(), -1);
  const mySite = req => req.rsess.isBoss ? null : daily.managerSite(Number(req.rsess.staff_id));

  // 볼 수 있는 묶음: 대표·총매니저 = 두 사업장 + 매니저, 사업장 매니저 = 자기 사업장
  function groupsOf(req) {
    const s = daily.whoSees(req);
    return (req.rsess.isBoss || mySite(req) === '전체') ? [...s, MGR] : s;
  }
  // 근태를 적을 수 있는 묶음 / 부가세를 적을 수 있는 사업장
  function attGroup(req) { const s = mySite(req); return s === '전체' ? MGR : s; }
  function vatOk(req, site) { const s = mySite(req); return s === '전체' ? chk.sites().includes(site) : s === site; }
  // 매니저가 없는 사업장 직원 근태는 총매니저가 적는다 (2026-12-25)
  const attOk = (req, site) => attGroup(req) === site || (mySite(req) === '전체' && daily.noMgrSites().includes(site));
  const mayWrite = (req, kind, site) => !!site && (kind === 'vat' ? vatOk(req, site) : attOk(req, site));

  function groupOfJob(job) {
    const j = job ? chk.job(job) : null;
    if (!j) return null;
    return (j.role === '매니저' || j.role === '총매니저') ? MGR : j.site;   // 총매니저 근태는 본인이 적는다 (2026-12-23 대표)
  }
  const staffOf = g => db.prepare("SELECT id, name, job FROM report_users WHERE is_active=1 AND role='staff' ORDER BY id").all()
    .filter(u => groupOfJob(u.job) === g);

  function peopleOf(g, date) {
    const month = date.slice(0, 7);
    const list = staffOf(g);
    // 그만둔 사람도 이번 달 기록이 있으면 보인다 (gone — 새로 적지는 못함)
    const gone = db.prepare(`SELECT DISTINCT u.id, u.name, u.job FROM report_staff_att a JOIN report_users u ON u.id=a.staff_id
      WHERE a.site=? AND substr(a.rdate,1,7)=? AND u.is_active=0 ORDER BY u.id`).all(g, month).map(u => ({ ...u, gone: true }));
    const one = db.prepare('SELECT status, ot_hours, reason FROM report_staff_att WHERE staff_id=? AND rdate=?');
    const sum = db.prepare(`SELECT COALESCE(SUM(ot_hours),0) ot, COALESCE(SUM(status='late'),0) late, COALESCE(SUM(status='absent'),0) absent
      FROM report_staff_att WHERE staff_id=? AND substr(rdate,1,7)=?`);
    return [...list, ...gone].map(u => {
      const r = one.get(u.id, date) || {}, m = sum.get(u.id, month);
      return { id: u.id, name: u.name, job: u.job, gone: !!u.gone, status: r.status || null, ot: r.ot_hours ?? null, reason: r.reason || '',
        month: { ot: Math.round(m.ot * 10) / 10, late: m.late, absent: m.absent } };
    });
  }
  const photoList = (kind, site, date) => db.prepare('SELECT id, taken_at FROM report_extra_photos WHERE kind=? AND site=? AND rdate=? ORDER BY id')
    .all(kind, site, date).map(p => ({ id: p.id, at: p.taken_at.slice(11, 16) }));

  router.get('/daily-extra', (req, res) => {
    const date = String(req.query.date || bizToday());
    if (!isDate(date)) return res.status(400).json({ error: 'bad_date' });
    const groups = groupsOf(req);
    if (!groups.length) return res.status(403).json({ error: 'manager_only' });
    const w = canWrite(date);
    res.json({ date, groups: groups.map(g => ({
      site: g,
      vat: g === MGR ? null : {
        amount: db.prepare('SELECT amount FROM report_vat WHERE site=? AND rdate=?').get(g, date)?.amount ?? null,
        month: db.prepare('SELECT COALESCE(SUM(amount),0) s FROM report_vat WHERE site=? AND substr(rdate,1,7)=?').get(g, date.slice(0, 7)).s,
        edit: w && mayWrite(req, 'vat', g), photos: photoList('vat', g, date) },
      att: { edit: w && mayWrite(req, 'att', g), people: peopleOf(g, date), photos: photoList('att', g, date) },
    })) });
  });

  // 쓰기 공통 검사 — 통과하면 날짜, 아니면 응답을 보내고 null
  function guard(req, res, kind) {
    const b = req.body || {};
    if (!mayWrite(req, kind, String(b.site || ''))) { res.status(403).json({ error: 'manager_only' }); return null; }
    if (!isDate(b.date)) { res.status(400).json({ error: 'bad_date' }); return null; }
    if (!canWrite(b.date)) { res.status(403).json({ error: 'past_locked' }); return null; }
    return b.date;
  }
  // 빈 칸 = null, 잘못된 숫자 = undefined
  function num(v, max) {
    const s = String(v ?? '').replace(/[,\s₮]/g, '');
    if (!s) return null;
    const n = Number(s);
    return Number.isFinite(n) && n >= 0 && n <= max ? n : undefined;
  }

  router.put('/daily-extra/vat', (req, res) => {
    const date = guard(req, res, 'vat'); if (!date) return;
    const n = num(req.body.amount, VAT_MAX);
    if (n === undefined) return res.status(400).json({ error: 'bad_number' });
    if (n === null) db.prepare('DELETE FROM report_vat WHERE site=? AND rdate=?').run(req.body.site, date);
    else db.prepare(`INSERT INTO report_vat (site, rdate, amount, staff_id) VALUES (?,?,?,?)
      ON CONFLICT(site, rdate) DO UPDATE SET amount=excluded.amount, staff_id=excluded.staff_id, updated_at=datetime('now','localtime')`)
      .run(req.body.site, date, Math.round(n), Number(req.rsess.staff_id));
    res.json({ ok: true });
  });

  router.put('/daily-extra/att', (req, res) => {
    const date = guard(req, res, 'att'); if (!date) return;
    const site = req.body.site, rows = req.body.rows;
    if (!Array.isArray(rows) || !rows.length || rows.length > 200) return res.status(400).json({ error: 'empty' });
    const allowed = new Set(staffOf(site).map(u => u.id));
    const clean = [];
    for (const r of rows) {
      const id = Number(r && r.staff_id);
      if (!allowed.has(id)) return res.status(403).json({ error: 'not_your_staff' });
      const status = r.status || null;
      if (status && !STATUS.includes(status)) return res.status(400).json({ error: 'bad_status' });
      const h = num(String(r.ot ?? '').replace(',', '.'), 24);   // 1,5 처럼 쉼표 소수점도 받는다
      if (h === undefined) return res.status(400).json({ error: 'bad_number', staff_id: id });
      const ot = h == null ? null : Math.round(h * 10) / 10;
      if (status === 'absent' && ot) return res.status(400).json({ error: 'absent_ot', staff_id: id });
      clean.push({ id, status, ot, reason: String(r.reason || '').trim().slice(0, 300) });
    }
    db.transaction(() => {
      for (const r of clean) {
        if (!r.status && r.ot == null && !r.reason) { db.prepare('DELETE FROM report_staff_att WHERE staff_id=? AND rdate=?').run(r.id, date); continue; }
        db.prepare(`INSERT INTO report_staff_att (staff_id, rdate, site, status, ot_hours, reason, by_id) VALUES (?,?,?,?,?,?,?)
          ON CONFLICT(staff_id, rdate) DO UPDATE SET site=excluded.site, status=excluded.status, ot_hours=excluded.ot_hours,
          reason=excluded.reason, by_id=excluded.by_id, updated_at=datetime('now','localtime')`)
          .run(r.id, date, site, r.status, r.ot, r.reason, Number(req.rsess.staff_id));
      }
    })();
    res.json({ ok: true });
  });

  router.post('/daily-extra/photo', (req, res) => {
    const kind = (req.body || {}).kind;
    if (kind !== 'vat' && kind !== 'att') return res.status(400).json({ error: 'bad_kind' });
    const date = guard(req, res, kind); if (!date) return;
    const site = req.body.site, sid = Number(req.rsess.staff_id);
    const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(req.body.data || ''));
    const buf = m && Buffer.from(m[1], 'base64');
    if (!buf || buf[0] !== 0xff || buf[1] !== 0xd8) return res.status(400).json({ error: 'bad_image' });
    if (buf.length > PHOTO_BYTES) return res.status(413).json({ error: 'too_big' });
    if (photoList(kind, site, date).length >= PHOTO_MAX) return res.status(400).json({ error: 'too_many' });
    const hhmm = clock ? clock() : new Date().toTimeString().slice(0, 5);
    const id = db.prepare('INSERT INTO report_extra_photos (kind, site, rdate, staff_id, taken_at) VALUES (?,?,?,?,?)').run(kind, site, date, sid, `${date} ${hhmm}`).lastInsertRowid;
    try {
      const file = path.join(date, `${id}.jpg`);
      fs.mkdirSync(path.join(photoDir, date), { recursive: true });
      fs.writeFileSync(path.join(photoDir, file), buf);
      db.prepare('UPDATE report_extra_photos SET file=? WHERE id=?').run(file, id);
    } catch (e) {   // 디스크가 차면 빈 사진 줄이 남지 않게
      db.prepare('DELETE FROM report_extra_photos WHERE id=?').run(id);
      return res.status(500).json({ error: 'save_failed' });
    }
    if (photoAlert) photoAlert(sid, `${site} ${kind === 'vat' ? '부가세' : '근태'}`);
    res.json({ ok: true, id });
  });
  router.get('/daily-extra/photo/:id', (req, res) => {
    const p = db.prepare('SELECT * FROM report_extra_photos WHERE id=?').get(Number(req.params.id));
    if (!p || !p.file) return res.status(404).end();
    if (!groupsOf(req).includes(p.site)) return res.status(403).end();
    res.set('Cache-Control', 'private, max-age=86400');
    res.sendFile(path.join(photoDir, p.file), err => { if (err && !res.headersSent) res.status(404).end(); });
  });
  router.delete('/daily-extra/photo/:id', (req, res) => {
    const p = db.prepare('SELECT * FROM report_extra_photos WHERE id=?').get(Number(req.params.id));
    if (!p) return res.status(404).json({ error: 'not_found' });
    if (!mayWrite(req, p.kind, p.site)) return res.status(403).json({ error: 'manager_only' });
    if (!canWrite(p.rdate)) return res.status(403).json({ error: 'past_locked' });
    db.prepare('DELETE FROM report_extra_photos WHERE id=?').run(p.id);
    if (p.file) fs.rmSync(path.join(photoDir, p.file), { force: true });
    res.json({ ok: true });
  });
};
