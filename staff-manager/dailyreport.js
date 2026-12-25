// 매니저 일일 보고 — 사업장(피트니스/센터)마다 하루 한 장.
// 매니저(직무가 'xx-매니저')가 매출·인원·과제·결정 필요 사항을 적고, 사장님이 확인·코멘트한다.
// 총매출·달성률·직원 체크리스트 완료율은 저장하지 않고 그때그때 계산한다.
const fs = require('fs');
const path = require('path');
const PHOTO_MAX = 5;                    // 한 사업장·하루 보고 사진 최대 장수
const PHOTO_BYTES = 5 * 1024 * 1024;
const NUM = ['planned', 'headcount', 'cash', 'card', 'transfer', 'expense', 'balance', 'target', 'new_members', 'renewals', 'churn', 'pos_diff', 'court_util', 'complaints'];
const TEXT = ['absent', 'main_work', 'task_result', 'missing', 'progress', 'issues', 'solved', 'repair', 'decision', 'tomorrow', 'purchase', 'note'];
const SIGNED = ['pos_diff', 'balance'];   // POS 차이는 음수도 된다

function addDays(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.toISOString().slice(0, 10);
}

module.exports = function mountDailyReport(router, db, { bizToday, notify, bossRowId, chk, photos, clock, photoAlert, replies }) {
  db.exec(`CREATE TABLE IF NOT EXISTS report_daily (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    site TEXT NOT NULL,
    rdate TEXT NOT NULL,
    staff_id INTEGER,
    headcount INTEGER, cash INTEGER, card INTEGER, transfer INTEGER, target INTEGER,
    new_members INTEGER, renewals INTEGER,
    missing TEXT, progress TEXT, solved TEXT, decision TEXT,
    settle_ok INTEGER NOT NULL DEFAULT 0,
    boss_ok INTEGER NOT NULL DEFAULT 0,
    boss_comment TEXT,
    submitted_at TEXT DEFAULT (datetime('now','localtime')),
    updated_at TEXT,
    UNIQUE (site, rdate)
  )`);
  // 칸 추가 (설명서의 21시 보고 7항목에 맞춤)
  const dcols = db.prepare("PRAGMA table_info(report_daily)").all().map(c => c.name);
  for (const [c, type] of [['churn', 'INTEGER'], ['pos_diff', 'INTEGER'], ['court_util', 'INTEGER'], ['task_result', 'TEXT'], ['tomorrow', 'TEXT'],
    // 매니저 일일 업무 보고서 양식(2026-11-30) 칸
    ['planned', 'INTEGER'], ['expense', 'INTEGER'], ['balance', 'INTEGER'], ['absent', 'TEXT'], ['main_work', 'TEXT'],
    ['issues', 'TEXT'], ['repair', 'TEXT'], ['purchase', 'TEXT'], ['note', 'TEXT'], ['gm_comment', 'TEXT'],
    ['complaints', 'INTEGER'],
    ['custom', 'TEXT']]) {   // 대표가 추가한 항목 값 {f<id>: 값}   // 월간 KPI '고객 불만 건수' 자동 합계용
    if (!dcols.includes(c)) db.exec(`ALTER TABLE report_daily ADD COLUMN ${c} ${type}`);
  }

  // 보고 사진 — 매니저가 보고에 붙이는 사진 (없어도 제출된다)
  db.exec(`CREATE TABLE IF NOT EXISTS report_daily_photos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    site TEXT NOT NULL,
    rdate TEXT NOT NULL,
    staff_id INTEGER NOT NULL,
    taken_at TEXT NOT NULL,
    file TEXT NOT NULL DEFAULT ''
  )`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_daily_photos ON report_daily_photos(site, rdate)`);
  const photoDir = path.join((photos && photos.dir) || path.join(__dirname, 'photos'), 'daily');
  const photoList = (site, date) => db.prepare("SELECT id, taken_at FROM report_daily_photos WHERE site=? AND rdate=? ORDER BY id")
    .all(site, date).map(p => ({ id: p.id, at: p.taken_at.slice(11, 16) }));

  // 대표 설정: 사업장별 기본 하루 목표 + 추가 항목
  db.exec(`CREATE TABLE IF NOT EXISTS report_daily_cfg (site TEXT PRIMARY KEY, target INTEGER)`);
  db.exec(`CREATE TABLE IF NOT EXISTS report_daily_field (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    site TEXT NOT NULL,
    name TEXT NOT NULL,
    unit TEXT NOT NULL DEFAULT '',
    kind TEXT NOT NULL DEFAULT 'num',
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT DEFAULT (datetime('now','localtime'))
  )`);
  // 대표가 추가한 것은 매니저가 못 뺀다
  if (!db.prepare("PRAGMA table_info(report_daily_field)").all().some(c => c.name === 'by_boss')) db.exec("ALTER TABLE report_daily_field ADD COLUMN by_boss INTEGER NOT NULL DEFAULT 0");
  const defTarget = (site) => db.prepare("SELECT target FROM report_daily_cfg WHERE site=?").get(site)?.target ?? null;
  const parseObj = (s) => { try { const o = JSON.parse(s || '{}'); return (o && typeof o === 'object') ? o : {}; } catch (e) { return {}; } };
  // 이 보고에 보일 추가 항목: 지금 쓰는 것 + 이 보고에 값이 있는 것(뺐어도 기록은 보인다)
  function fieldsOf(site, saved) {
    return db.prepare("SELECT * FROM report_daily_field WHERE site=? ORDER BY id").all(site)
      .filter(f => f.is_active || saved['f' + f.id] != null)
      .map(f => ({ key: 'f' + f.id, id: f.id, name: f.name, unit: f.unit, kind: f.kind, by_boss: !!f.by_boss, value: saved['f' + f.id] ?? null }));
  }

  // 저장할 때마다 한 건씩 쌓이는 기록 (2026-12-07 대표 요청 "일일보고도 저장된 거 아래로 쌓이게")
  //   그날 보고(report_daily)는 그대로 한 장 — 글은 이어 붙이고, 숫자는 마지막에 넣은 값. data = 그때 적은 칸만 {키: 값}
  db.exec(`CREATE TABLE IF NOT EXISTS report_daily_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    site TEXT NOT NULL,
    rdate TEXT NOT NULL,
    staff_id INTEGER,
    at TEXT DEFAULT (datetime('now','localtime')),
    data TEXT NOT NULL
  )`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_daily_log ON report_daily_log(site, rdate)`);
  const logOf = (site, date, req) => db.prepare("SELECT l.id, l.at, l.data, u.name FROM report_daily_log l LEFT JOIN report_users u ON u.id=l.staff_id WHERE l.site=? AND l.rdate=? ORDER BY l.id DESC")
    .all(site, date).map(l => ({ id: l.id, at: String(l.at || '').slice(11, 16), by: l.name || null, data: parseObj(l.data),
      replies: replies ? replies.of('site', l.id, req) : [] }));   // 글마다 답글 (replies.js, 2026-12-16)

  const SITES = chk.sites();
  const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));

  // 이 사람이 매니저인 사업장 (아니면 null)
  function managerSite(staffId) {
    const u = db.prepare("SELECT job FROM report_users WHERE id=? AND is_active=1").get(staffId);
    if (!u || !u.job) return null;
    const j = chk.job(u.job);
    return (j && (j.role === '매니저' || j.role === '총매니저')) ? j.site : null;
  }

  // 할 일 체크 → 일일보고 「오늘 한 일」 자동 (2026-12-09 대표 요청: "할 일 체크하면 일일보고에 자동으로 채워지게")
  //   보고 글을 고쳐 쓰지 않고, 그날 완료 체크한 할 일을 보고 옆에 같이 보여 준다. 체크 풀면 빠진다.
  //   같은 날 미가 요청으로 직무 체크리스트도 포함 + 매니저뿐 아니라 그 사업장 모든 직원 (tpl: true 표시)
  //   체크한 날 = updated_at(현지 시각) 날짜, 없으면 할 일 날짜
  const doneSince = db.prepare("SELECT id, title, memo, from_boss, tpl_key, substr(COALESCE(updated_at, item_date),1,10) AS d FROM report_items" +
    " WHERE staff_id=? AND done=1 AND COALESCE(title,'')<>'' AND substr(COALESCE(updated_at, item_date),1,10) BETWEEN ? AND ? ORDER BY COALESCE(updated_at, item_date), id");
  function checkedOf(staffId, from, to) {
    return doneSince.all(staffId, from, to || from).map(i => ({ id: i.id, date: i.d, title: i.title, memo: i.memo || '', from_boss: !!i.from_boss, tpl: !!i.tpl_key }));
  }
  // 그 사업장 직원 전부 (직무의 사업장 기준, 매니저 포함). 총매니저는 매니저별 카드에서 본다
  function siteStaff(site) {
    return db.prepare("SELECT id, name, job FROM report_users WHERE is_active=1 AND role='staff' ORDER BY id").all()
      .filter(u => { const j = u.job ? chk.job(u.job) : null; return (j && j.site === site) || managerSite(u.id) === site; });
  }
  // 체크만 해도 보고 처리 (2026-12-09 대표 요청) — 그 사업장 매니저가 그날 하나라도 체크했으면 보고 낸 것으로 본다
  function mgrCheckCount(site, date) {
    return db.prepare("SELECT id FROM report_users WHERE is_active=1 AND role='staff'").all()
      .filter(u => managerSite(u.id) === site).reduce((n, u) => n + checkedOf(u.id, date).length, 0);
  }
  function siteChecked(site, date) {
    return siteStaff(site).flatMap(u => checkedOf(u.id, date).map(i => ({ ...i, name: u.name })));
  }

  function whoSees(req) {
    if (req.rsess.isBoss) return SITES;
    const s = managerSite(Number(req.rsess.staff_id));
    if (s === '전체') return SITES;   // 총매니저
    return s ? [s] : [];
  }
  // 쓸 수 있는 사업장: 각 사업장 매니저만 (주간KPI도 이걸 씀). 대표는 보기·확인·코멘트만
  //   (12/08 오후 잠깐 대표도 적게 했다가 같은 날 대표 요청으로 되돌림: "내가 일일보고를 왜 하냐, 볼 수만 있게")
  const noMgrSites = () => {
    const has = new Set(db.prepare("SELECT job FROM report_users WHERE is_active=1 AND role='staff' AND job IS NOT NULL").all().map(u => chk.job(u.job)).filter(j => j && j.role === '매니저').map(j => j.site));
    return SITES.filter(s => !has.has(s));
  };
  function dailyWritable(req) { return writable(req); }
  function writable(req) {
    if (req.rsess.isBoss) return [];
    const s = managerSite(Number(req.rsess.staff_id));
    return s === '전체' ? noMgrSites() : s ? [s] : [];   // 매니저가 없는 사업장은 총매니저가 쓴다 (2026-12-25 톨가 빠짐)
  }

  function photoSites(req) {
    if (req.rsess.isBoss) return [];
    const s = managerSite(Number(req.rsess.staff_id));
    if (s === '전체') return SITES;
    return s ? [s] : [];
  }

  // 그 사업장 직원(매니저 제외)의 그날 체크리스트 완료율
  function checklistOf(site, date) {
    const people = db.prepare("SELECT id, name, job FROM report_users WHERE is_active=1 AND role='staff' AND job IS NOT NULL ORDER BY id").all()
      .filter(p => { const j = chk.job(p.job); return j && j.site === site && j.role !== '매니저'; });
    const cnt = db.prepare("SELECT COUNT(*) total, COALESCE(SUM(done),0) done FROM report_items WHERE staff_id=? AND item_date=? AND tpl_key IS NOT NULL");
    let total = 0, done = 0;
    const list = people.map(p => {
      const c = cnt.get(p.id, date);
      total += c.total; done += c.done;
      return { staff_id: p.id, name: p.name, job: p.job, total: c.total, done: c.done, ...(photos ? photos.summary(p.id, date) : {}) };
    });
    return { total, done, people: list };
  }

  function withCalc(r) {
    if (!r) return null;
    const parts = [r.cash, r.card, r.transfer].filter(v => v != null);
    const sales = parts.length ? parts.reduce((a, b) => a + b, 0) : null;
    const rate = (sales != null && r.target) ? Math.round(sales / r.target * 100) : null;
    const who = r.staff_id ? db.prepare("SELECT name FROM report_users WHERE id=?").get(r.staff_id)?.name : null;
    return { ...r, sales, rate, by: who || null };
  }

  router.get('/daily', (req, res) => {
    const date = String(req.query.date || bizToday());
    if (!isDate(date)) return res.status(400).json({ error: 'bad_date' });
    const sites = whoSees(req);
    if (!sites.length) return res.status(403).json({ error: 'manager_only' });
    const get = db.prepare("SELECT * FROM report_daily WHERE site=? AND rdate=?");
    res.json({
      date,
      today: bizToday(),
      editable: canWrite(date) ? dailyWritable(req) : [],
      photoable: canWrite(date) ? photoSites(req) : [],
      sites: sites.map(site => { const rep = get.get(site, date); return { site, report: withCalc(rep), checklist: checklistOf(site, date), photos: photoList(site, date),
        checked: siteChecked(site, date), by_check: !rep && mgrCheckCount(site, date) > 0, def_target: defTarget(site), fields: fieldsOf(site, rep ? parseObj(rep.custom) : {}), log: logOf(site, date, req),
        day_replies: (replies && !req.rsess.isBoss && managerSite(Number(req.rsess.staff_id)) === site) ? replies.of('day', Number(req.rsess.staff_id), req, date) : null,
        tasks: chk.managerDayTasks(site, date).map(t => ({ ko: t.ko, mn: t.mn, out: t.out || '', ex: t.ex || null })) }; }),
    });
  });

  // 매니저는 오늘 것과 어제 것(자정 넘겨 쓰는 경우)만 쓸 수 있다
  function canWrite(date) {
    const t = bizToday();
    return date === t || date === addDays(t, -1);
  }

  function toNum(v, signed) {
    if (v === '' || v == null) return null;
    const n = Math.round(Number(String(v).replace(/[,\s₮%]/g, '')));
    if (!Number.isFinite(n)) return undefined;
    return (n >= 0 || signed) ? n : undefined;
  }

  router.put('/daily', async (req, res) => {
    const b = req.body || {};
    if (req.rsess.isBoss) return res.status(403).json({ error: 'manager_only' });   // 대표는 보기만
    const isBoss = false;
    // (아래 isBoss 갈래는 대표 작성 때 코드 — 지금은 늘 false)
    const sid = isBoss ? (Number(req.rsess.staff_id) || bossRowId()) : Number(req.rsess.staff_id);
    const w = writable(req);
    const site = isBoss ? String(b.site || '') : w.includes(b.site) ? b.site : w.length === 1 ? w[0] : null;
    if (isBoss && !SITES.includes(site)) return res.status(400).json({ error: 'bad_site' });
    if (!site || site === '전체') return res.status(403).json({ error: 'manager_only' });
    const date = String(b.date || bizToday());
    if (!isDate(date)) return res.status(400).json({ error: 'bad_date' });
    if (!canWrite(date)) return res.status(403).json({ error: 'past_locked' });

    // 간단한 일일보고(2026-12-07)는 몇 칸만 보낸다 — 안 보낸 칸은 이미 적힌 값을 그대로 둔다
    const old = db.prepare("SELECT * FROM report_daily WHERE site=? AND rdate=?").get(site, date) || {};
    const vals = {};
    // mode 'append' (간단한 일일보고 화면): 적은 칸만 반영 — 글은 그날 보고 뒤에 이어 붙이고, 숫자는 바꾼다. 한 번 저장 = 기록 한 건.
    const append = b.mode === 'append';
    const entered = {};
    const blank = v => v == null || String(v).trim() === '';
    const hm = db.prepare("SELECT strftime('%H:%M','now','localtime') t").get().t;
    for (const k of NUM) {
      if (append && blank(b[k])) { vals[k] = old[k] ?? null; continue; }
      if (!(k in b)) { vals[k] = old[k] ?? null; continue; }
      const n = toNum(b[k], SIGNED.includes(k));
      if (n === undefined) return res.status(400).json({ error: 'bad_number', field: k });
      vals[k] = n;
      if (append) entered[k] = n;
    }
    for (const k of TEXT) {
      if (append) {
        const v = String(b[k] ?? '').trim().slice(0, 2000);
        const o = String(old[k] ?? '').trim();
        vals[k] = v ? (o ? `${o}\n\n— ${hm} —\n${v}` : v).slice(0, 8000) : (old[k] ?? '');
        if (v) entered[k] = v;
        continue;
      }
      vals[k] = (k in b) ? String(b[k] ?? '').trim().slice(0, 2000) : (old[k] ?? '');
    }
    vals.settle_ok = ('settle_ok' in b) ? (b.settle_ok ? 1 : 0) : (old.settle_ok ? 1 : 0);
    if (vals.target == null) vals.target = defTarget(site);   // 목표 칸을 비우면 대표가 정한 기본 하루 목표

    const prev = db.prepare("SELECT id, custom FROM report_daily WHERE site=? AND rdate=?").get(site, date);
    // 대표가 추가한 항목
    const bc = (b.custom && typeof b.custom === 'object') ? b.custom : {};
    const prevCustom = prev ? parseObj(prev.custom) : {};
    const custom = append ? { ...prevCustom } : {};
    for (const f of fieldsOf(site, prevCustom)) {
      const v = bc[f.key];
      if (f.kind === 'text') {
        const s = String(v ?? '').trim().slice(0, 1000);
        if (s) { custom[f.key] = (append && prevCustom[f.key]) ? `${prevCustom[f.key]}\n\n— ${hm} —\n${s}`.slice(0, 4000) : s; if (append) entered[f.key] = s; }
      } else {
        const n = toNum(v, false);
        if (n === undefined) return res.status(400).json({ error: 'bad_number', field: f.key });
        if (n != null) { custom[f.key] = n; if (append) entered[f.key] = n; }
      }
    }
    if (append && !Object.keys(entered).length) return res.status(400).json({ error: 'empty' });
    vals.custom = JSON.stringify(custom);
    const cols = [...NUM, ...TEXT, 'settle_ok', 'custom'];
    if (prev) {
      // 대표가 덧붙여도 보고 쓴 사람(매니저)은 그대로 둔다
      db.prepare("UPDATE report_daily SET " + cols.map(c => c + '=?').join(', ') + ", staff_id=COALESCE(?, staff_id), updated_at=datetime('now','localtime') WHERE id=?")
        .run(...cols.map(c => vals[c]), isBoss ? null : sid, prev.id);
    } else {
      db.prepare("INSERT INTO report_daily (site, rdate, staff_id, " + cols.join(', ') + ") VALUES (?,?,?," + cols.map(() => '?').join(',') + ")")
        .run(site, date, sid, ...cols.map(c => vals[c]));
    }
    if (append) db.prepare("INSERT INTO report_daily_log (site, rdate, staff_id, data) VALUES (?,?,?,?)").run(site, date, sid, JSON.stringify(entered));

    // 처음 올라올 때만 사장님께 알린다 (고칠 때마다 울리면 시끄럽다). 알림 실패해도 보고는 저장된다.
    let notified = false;
    if (!prev && notify && !isBoss) {
      const r = withCalc(db.prepare("SELECT * FROM report_daily WHERE site=? AND rdate=?").get(site, date));
      const c = checklistOf(site, date);
      const fmt = n => n == null ? '-' : Number(n).toLocaleString('ko-KR') + '₮';
      const lines = [`📊 ${site} 일일보고 ${date.slice(5).replace('-', '/')} (${r.by || ''})`,
        `총매출 ${fmt(r.sales)}` + (r.rate != null ? ` · 목표 대비 ${r.rate}%` : '') + (r.pos_diff != null ? ` · POS 차이 ${r.pos_diff}` : ''),
        `직원 체크 ${c.done}/${c.total}`];
      if (r.decision) lines.push(`대표 결정 필요: ${r.decision}`);
      const np = photoList(site, date).length;
      if (np) lines.push(`📷 사진 ${np}장`);
      try { await notify(bossRowId(), lines.join('\n'), '일일 보고'); notified = true; }
      catch (e) { /* 알림 받을 곳이 없거나 실패 */ }
    }
    res.json({ ok: true, created: !prev, notified });
  });

  // 보고 사진 올리기 — 그 사업장 매니저, 오늘·어제 보고만. 갤러리 사진도 받는다 (영수증·현장 사진)
  router.post('/daily/photo', (req, res) => {
    const sid = Number(req.rsess.staff_id);
    const mine = photoSites(req);
    if (!mine.length) return res.status(403).json({ error: 'manager_only' });
    const b = req.body || {};
    // 총매니저는 어느 사업장 보고에 붙일지 고른다
    const site = mine.length === 1 ? mine[0] : String(b.site || '');
    if (!mine.includes(site)) return res.status(400).json({ error: 'bad_site' });
    const date = String(b.date || bizToday());
    if (!isDate(date)) return res.status(400).json({ error: 'bad_date' });
    if (!canWrite(date)) return res.status(403).json({ error: 'past_locked' });
    const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(b.data || ''));
    if (!m) return res.status(400).json({ error: 'bad_image' });
    const buf = Buffer.from(m[1], 'base64');
    if (buf.length > PHOTO_BYTES) return res.status(413).json({ error: 'too_big' });
    if (buf[0] !== 0xff || buf[1] !== 0xd8) return res.status(400).json({ error: 'bad_image' });
    if (photoList(site, date).length >= PHOTO_MAX) return res.status(400).json({ error: 'too_many' });

    const hhmm = clock ? clock() : new Date().toTimeString().slice(0, 5);
    const r = db.prepare("INSERT INTO report_daily_photos (site, rdate, staff_id, taken_at) VALUES (?,?,?,?)").run(site, date, sid, `${date} ${hhmm}`);
    const file = path.join(date, `${r.lastInsertRowid}.jpg`);
    fs.mkdirSync(path.join(photoDir, date), { recursive: true });
    fs.writeFileSync(path.join(photoDir, file), buf);
    db.prepare("UPDATE report_daily_photos SET file=? WHERE id=?").run(file, r.lastInsertRowid);
    if (photoAlert) photoAlert(sid, `${site} 일일보고`);
    res.json({ ok: true, id: r.lastInsertRowid, at: hhmm });
  });
  // 보고 사진 보기 — 그 사업장 보고를 볼 수 있는 사람
  router.get('/daily/photo/:id', (req, res) => {
    const p = db.prepare("SELECT * FROM report_daily_photos WHERE id=?").get(Number(req.params.id));
    if (!p || !p.file) return res.status(404).end();
    if (!whoSees(req).includes(p.site)) return res.status(403).end();
    res.set('Cache-Control', 'private, max-age=86400');
    res.sendFile(path.join(photoDir, p.file), (err) => { if (err && !res.headersSent) res.status(404).end(); });
  });
  // 보고 사진 지우기 — 그 사업장 매니저·총매니저, 오늘·어제 것만
  router.delete('/daily/photo/:id', (req, res) => {
    const p = db.prepare("SELECT * FROM report_daily_photos WHERE id=?").get(Number(req.params.id));
    if (!p) return res.status(404).json({ error: 'not_found' });
    if (!photoSites(req).includes(p.site)) return res.status(403).json({ error: 'manager_only' });
    if (!canWrite(p.rdate)) return res.status(403).json({ error: 'past_locked' });
    db.prepare("DELETE FROM report_daily_photos WHERE id=?").run(p.id);
    if (p.file) fs.rmSync(path.join(photoDir, p.file), { force: true });
    res.json({ ok: true });
  });

  // 대표: 기본 하루 목표
  router.patch('/daily/default', (req, res) => {
    if (!req.rsess.isBoss) return res.status(403).json({ error: 'boss_only' });
    const b = req.body || {};
    if (!SITES.includes(b.site)) return res.status(400).json({ error: 'bad_site' });
    const n = toNum(b.target, false);
    if (n === undefined) return res.status(400).json({ error: 'bad_number' });
    db.prepare("INSERT INTO report_daily_cfg (site, target) VALUES (?,?) ON CONFLICT(site) DO UPDATE SET target=excluded.target").run(b.site, n);
    res.json({ ok: true });
  });
  // 일일보고 항목 추가·빼기 — 대표, 그 사업장 매니저 (기본 하루 목표는 대표만)
  router.post('/daily/field', (req, res) => {
    const b = req.body || {};
    if (!SITES.includes(b.site)) return res.status(400).json({ error: 'bad_site' });
    if (!whoSees(req).includes(b.site)) return res.status(403).json({ error: 'forbidden' });   // 대표·그 사업장 매니저
    const name = String(b.name || '').trim().slice(0, 40);
    if (!name) return res.status(400).json({ error: 'no_name' });
    const r = db.prepare("INSERT INTO report_daily_field (site, name, unit, kind, by_boss) VALUES (?,?,?,?,?)")
      .run(b.site, name, String(b.unit || '').trim().slice(0, 10), b.kind === 'text' ? 'text' : 'num', req.rsess.isBoss ? 1 : 0);
    res.json({ ok: true, key: 'f' + r.lastInsertRowid });
  });
  router.delete('/daily/field/:id', (req, res) => {
    const f = db.prepare("SELECT id, site, by_boss FROM report_daily_field WHERE id=?").get(Number(req.params.id));
    if (!f) return res.status(404).json({ error: 'not_found' });
    if (!whoSees(req).includes(f.site)) return res.status(403).json({ error: 'forbidden' });
    if (f.by_boss && !req.rsess.isBoss) return res.status(403).json({ error: 'boss_added' });
    db.prepare("UPDATE report_daily_field SET is_active=0 WHERE id=?").run(f.id);
    res.json({ ok: true });
  });

  // 사장님 확인·코멘트
  router.patch('/daily/boss', (req, res) => {
    if (!req.rsess.isBoss) return res.status(403).json({ error: 'boss_only' });
    const { site, date } = req.body || {};
    if (!SITES.includes(site) || !isDate(date)) return res.status(400).json({ error: 'bad_request' });
    const r = db.prepare("SELECT id FROM report_daily WHERE site=? AND rdate=?").get(site, date);
    if (!r) return res.status(404).json({ error: 'not_found' });
    const f = [], v = [];
    if ('boss_ok' in req.body) { f.push('boss_ok=?'); v.push(req.body.boss_ok ? 1 : 0); }
    if ('boss_comment' in req.body) { f.push('boss_comment=?'); v.push(String(req.body.boss_comment || '').trim().slice(0, 2000)); }
    if (!f.length) return res.status(400).json({ error: 'no_changes' });
    db.prepare("UPDATE report_daily SET " + f.join(', ') + " WHERE id=?").run(...v, r.id);
    res.json({ ok: true });
  });

  // 총괄 매니저 메모 — 총매니저(두 사업장 보기)만 쓴다
  router.patch('/daily/gm', (req, res) => {
    if (req.rsess.isBoss || managerSite(Number(req.rsess.staff_id)) !== '전체') return res.status(403).json({ error: 'gm_only' });
    const { site, date } = req.body || {};
    if (!SITES.includes(site) || !isDate(date)) return res.status(400).json({ error: 'bad_request' });
    const r = db.prepare("SELECT id FROM report_daily WHERE site=? AND rdate=?").get(site, date);
    if (!r) return res.status(404).json({ error: 'not_found' });
    db.prepare("UPDATE report_daily SET gm_comment=? WHERE id=?").run(String(req.body.gm_comment || '').trim().slice(0, 2000), r.id);
    res.json({ ok: true });
  });

  return { managerSite, noMgrSites, checkedOf, mgrCheckCount, checklistOf, writable, whoSees, SITES, addDays,
    reportOf: (site, date) => withCalc(db.prepare("SELECT * FROM report_daily WHERE site=? AND rdate=?").get(site, date)) };
};
