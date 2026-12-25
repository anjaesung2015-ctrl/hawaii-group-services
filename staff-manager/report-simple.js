const express = require('express');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');

const PERIODS = ['today', 'tomorrow', 'week', 'month', 'year'];
const DAILY = ['today', 'tomorrow'];   // 달력 한 칸에 들어가는 기간

const { extractDates, stripLeadingDate } = require('./dates');
const createChecklist = require('./checklist');
const mountDailyReport = require('./dailyreport');
const mountWeekly = require('./weekly');
const mountMonthKpi = require('./monthkpi');
const mountMgrScore = require('./mgrscore');
const mountTrainerKpi = require('./trainerkpi');
const mountYearKpi = require('./yearkpi');
const mountKpiInput = require('./kpiinput');
const mountCoach = require('./coach');
const createReminders = require('./reminders');
const createPhotos = require('./photos');
const mountHR = require('./hr');

module.exports = function createReportRoutes(db, opts = {}) {
  const secret = opts.secret || 'staff-mgr-2026-secret';
  const bossPw = opts.bossPw || '';
  const router = express.Router();

  db.exec(`CREATE TABLE IF NOT EXISTS report_users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT UNIQUE NOT NULL,
    pin_hash TEXT NOT NULL,
    is_active INTEGER DEFAULT 1
  )`);
  db.exec(`CREATE TABLE IF NOT EXISTS report_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    staff_id INTEGER NOT NULL,
    period TEXT NOT NULL,
    item_date TEXT NOT NULL,
    title TEXT,
    memo TEXT,
    done INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now','localtime')),
    updated_at TEXT
  )`);

  // 사장님도 개인 업무공간을 갖는다: role='boss' 행 1개 (멱등)
  const ucols = db.prepare("PRAGMA table_info(report_users)").all().map(c => c.name);
  if (!ucols.includes('role')) db.exec("ALTER TABLE report_users ADD COLUMN role TEXT NOT NULL DEFAULT 'staff'");
  db.prepare("INSERT INTO report_users (name, pin_hash, is_active, role) VALUES ('사장님','!',1,'boss') ON CONFLICT(name) DO NOTHING").run();
  const bossRowId = () => db.prepare("SELECT id FROM report_users WHERE role='boss'").get()?.id || null;

  // 사진 올라오면 대표에게 알림 — 같은 사람이 1분 안에 더 올리면 모아서 한 번만
  const photoWait = opts.photoAlertMs ?? 60 * 1000;
  const photoQueue = new Map();   // staff_id → { name, n, what:Set, timer }
  //   모든 할 일에 사진을 올리게 된 뒤로(2026-12-26~) 일반 할 일 사진은 30분씩 모은다 (slow) — 하루 백 번 넘게 울리지 않게
  function photoAlert(staffId, what, slow) {
    if (!opts.notify) return;
    const key = staffId + (slow ? '|slow' : '');
    let q = photoQueue.get(key);
    if (!q) {
      const name = db.prepare("SELECT name FROM report_users WHERE id=?").get(staffId)?.name || '';
      q = { name, n: 0, what: new Set() };
      photoQueue.set(key, q);
      q.timer = setTimeout(async () => {
        photoQueue.delete(key);
        const list = [...q.what].filter(Boolean);
        const text = `📷 ${q.name} 사진 ${q.n}장` + (list.length ? `\n${list.slice(0, 5).join(', ')}${list.length > 5 ? ` 외 ${list.length - 5}` : ''}` : '');
        try { await opts.notify(bossRowId(), text, '사진 보고'); } catch (e) { /* 알림 실패해도 사진은 저장됨 */ }
      }, slow ? photoWait * 30 : photoWait);
      if (q.timer.unref) q.timer.unref();
    }
    q.n += 1;
    q.what.add(String(what || '').slice(0, 40));
  }

  // ---- 업무 내용 번역 (현황판 전용) — 결과는 DB에 캐시해 같은 문장을 다시 부르지 않는다 ----
  db.exec(`CREATE TABLE IF NOT EXISTS report_tr (
    src TEXT NOT NULL,
    target TEXT NOT NULL,
    out TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now','localtime')),
    PRIMARY KEY (src, target)
  )`);

  const TR_URL = opts.translateUrl || 'http://127.0.0.1:6011/api/translate';
  const rawTranslate = opts.translate || (async (text, from, to) => {
    const resp = await fetch(TR_URL, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, from, to }), signal: AbortSignal.timeout(8000)
    });
    if (!resp.ok) throw new Error('translator ' + resp.status);
    return (await resp.json()).translated;
  });

  const BIZ_FMT = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ulaanbaatar', year: 'numeric', month: '2-digit', day: '2-digit' });
  const bizToday = opts.today || (() => BIZ_FMT.format(new Date()));

  // 지난 날짜의 오늘/내일 기록은 직원이 못 고친다 (뒤늦게 만들어 넣는 것 방지).
  // 주·월·연 자유메모는 기준일이 과거여도 계속 쓰는 칸이므로 잠그지 않는다.
  function pastLocked(req, period, itemDate) {
    if (req.rsess.isBoss) return false;
    if (!DAILY.includes(period)) return false;
    return String(itemDate) < bizToday();
  }

  // 오늘/내일은 결국 '그 날짜 하루치 할 일'이다. 날짜로 볼 때는 둘을 함께 본다.
  // (어제 '내일 할 일'로 적어둔 것이 그날이 되면 오늘 탭에서 사라지던 문제)
  function dailyExpand(period) {
    return DAILY.includes(period) ? DAILY.slice() : [period];
  }

  // 못 끝낸 할 일은 완료 체크할 때까지 오늘 탭에 계속 따라온다 (이월).
  // 원래 날짜(item_date)는 건드리지 않는다 — 지난 기록이 바뀌면 안 되니까.
  // 오늘을 볼 때만 얹는다. ‹ › 로 지난 날짜를 넘겨볼 때는 그날 것만 보여야 한다.
  function carryOver(sids, date) {
    if (!date || date !== bizToday() || !sids.length) return [];
    return db.prepare(
      "SELECT * FROM report_items WHERE staff_id IN (" + sids.map(() => '?').join(',') + ")" +
      " AND period IN ('today','tomorrow') AND done=0 AND item_date < ?" +
      " AND tpl_key IS NULL" +
      " AND (COALESCE(title,'') <> '' OR COALESCE(memo,'') <> '')" +
      " ORDER BY item_date, id"
    ).all(...sids, date);
  }

  const LANGS = ['ko', 'mn'];
  const { isLatMn, toCyr } = require('./latmn');
  function srcLang(s) {
    if (/[가-힣]/.test(s)) return 'ko';
    if (/[\u0400-\u04FF]/.test(s)) return 'mn';   // 키릴 = 몽골어
    if (isLatMn(s)) return 'mn';                    // 영어 글자로 적은 몽골어 (latmn.js)
    return null;                                    // 숫자·기호·영문만 → 번역 불필요
  }

  const getTr = db.prepare("SELECT out FROM report_tr WHERE src=? AND target=?");
  const putTr = db.prepare("INSERT OR REPLACE INTO report_tr (src, target, out) VALUES (?,?,?)");

  // 번역기가 가끔 문장을 중간에 끊어 준다 (2026-12-25: 「1월부터 "이」) — 따옴표 짝이 안 맞거나 원문에 비해 너무 짧으면 끊긴 것
  const trCut = (s, t) => { const q = x => (x.match(/"/g) || []).length % 2; return !!t && ((q(t) && !q(s)) || (s.length > 60 && t.length < s.length * 0.2)); };
  // 서로 다른 문장만 한 번씩 번역한다. 실패한 문장은 결과에서 빠지고 원문이 그대로 보인다.
  async function translateAll(texts, to) {
    const out = new Map();
    const todo = [];
    for (const s of new Set(texts)) {
      const from = srcLang(s);
      if (!from || from === to) continue;
      const hit = getTr.get(s, to);
      if (hit && !trCut(s, hit.out)) { out.set(s, hit.out); continue; }   // 예전에 끊긴 채 저장된 번역은 다시 받는다
      todo.push({ s, from });
    }
    const LIMIT = 5;   // 번역기를 한꺼번에 때리지 않는다
    for (let i = 0; i < todo.length; i += LIMIT) {
      await Promise.all(todo.slice(i, i + LIMIT).map(async ({ s, from }) => {
        try {
          const ask = async () => String((await rawTranslate(from === 'mn' && isLatMn(s) ? toCyr(s) : s, from, to)) || '').trim();
          let t = await ask();
          if (trCut(s, t)) t = await ask();
          if (!t || trCut(s, t)) return;   // 중간에 끊긴 번역은 저장하지 않는다 — 다음에 다시
          putTr.run(s, to, t);
          out.set(s, t);
        } catch (e) { /* 번역 실패 — 원문을 그대로 보여준다 */ }
      }));
    }
    return out;
  }

  // 글을 줄(긴 줄은 문장) 단위로 쪼갠다 — 번역기가 긴 글(500자+)을 못 받고, 같은 줄은 캐시로 재사용된다
  function trPieces(text) {
    const out = [];
    for (const line of String(text).split('\n')) {
      if (line.length <= 450) { out.push(line); continue; }
      let buf = '';
      for (const s of line.split(/(?<=[.!?。])\s+/)) {
        if (buf && (buf + ' ' + s).length > 450) { out.push(buf); buf = ''; }
        buf = buf ? buf + ' ' + s : s;
        while (buf.length > 450) { out.push(buf.slice(0, 450)); buf = buf.slice(450); }
      }
      if (buf) out.push(buf);
    }
    return out;
  }

  // 화면 어디서든 쓰는 자동 번역 (2026-12-09 대표 요청: 일일보고·글을 몽골어↔한국어 자동번역)
  // POST /tr {texts:[...], to:'ko'|'mn'} → {out:{원문: 번역}}. 다른 언어로 적힌 글만 번역, 실패한 글은 빠진다.
  async function trHandler(req, res) {
    const to = req.body && req.body.to;
    if (!LANGS.includes(to)) return res.status(400).json({ error: 'bad_lang' });
    const texts = (Array.isArray(req.body.texts) ? req.body.texts : [])
      .filter(s => typeof s === 'string' && s.trim()).map(s => s.slice(0, 4000)).slice(0, 60);
    const plan = texts.map(s => ({ s, parts: trPieces(s) }));
    const all = [];
    for (const p of plan) for (const x of p.parts) if (x.trim() && srcLang(x) && srcLang(x) !== to) all.push(x.trim());
    let tr = new Map();
    try { tr = await translateAll(all.slice(0, 300), to); } catch (e) { /* 번역 실패 — 원문 그대로 */ }
    const out = {};
    for (const p of plan) {
      let any = false;
      const lines = p.parts.map(x => { const k = x.trim(); if (tr.has(k)) { any = true; return tr.get(k); } return x; });
      if (any) out[p.s] = lines.join('\n');
    }
    res.json({ out });
  }

  const icols =db.prepare("PRAGMA table_info(report_items)").all().map(c => c.name);
  if (!icols.includes('from_boss')) db.exec("ALTER TABLE report_items ADD COLUMN from_boss INTEGER NOT NULL DEFAULT 0");
  // 누가 보낸 지시인지 (2026-12-07~): NULL = 대표(예전 기록 포함), 숫자 = 지시를 보낸 매니저·총매니저 id
  if (!icols.includes('asg_by')) db.exec("ALTER TABLE report_items ADD COLUMN asg_by INTEGER");

  // 직무별 매일 체크리스트 (jobs.json)
  const chk = createChecklist(db, { jobs: opts.jobs, file: opts.jobsFile });
  // 오픈·마감 인증 사진 — 목록을 내보낼 때 사진·출근 대비 시간을 붙인다
  const photos = createPhotos(db, { dir: opts.photoDir, clock: opts.clock, stamp: () => (opts.ptsNow || stamp)() });
  const deco = (items) => photos.attach(chk.decorate(items));
  // 오늘 날짜를 볼 때만 채운다. 지난 날짜·미래 날짜를 넘겨볼 때 새로 만들지 않는다.
  function ensureToday(sids, date) {
    if (date !== bizToday()) return;
    for (const sid of sids) { chk.ensure(sid, date); if (repeat) repeat.ensure(sid, date); }
  }
  // 📦 재고 — 구엔(피트-매니저)이 관리, 직원이 부족 알림 (stock.js, 2026-12-24)
  let stock = null;
  let points = null;   // 🏅 업무보고 점수 (points.js)
  let forms = null;   // 회사 연락·매점 판매·점검표 (forms.js)
  let repeat = null;   // 매일 반복 할 일 (repeat.js) — 아래 managesOwner 정의 뒤에 붙인다

  const COOKIE = { path: '/staff-manager', maxAge: 2592000000, sameSite: 'Lax', httpOnly: true, secure: true };

  // ---- 로그인 실패 기록 ----
  // nginx 로그엔 요청 본문이 없어 "누가" 못 들어왔는지 알 수 없다. 이름·사유·IP를 남긴다.
  // 비밀번호는 절대 남기지 않는다.
  const logLine = opts.log || (line => console.log(line));
  const STAMP_FMT = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Ulaanbaatar', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  });
  const stamp = () => STAMP_FMT.format(new Date()).replace('T', ' ');

  function clientIp(req) {
    // X-Real-IP 우선: nginx가 $remote_addr 로 덮어쓰므로 위조 불가.
    // X-Forwarded-For 는 클라이언트가 임의로 보낼 수 있어 차선책.
    const real = req.headers['x-real-ip'];
    if (real) return String(real).split(',')[0].trim();
    const xff = req.headers['x-forwarded-for'];
    if (xff) return String(xff).split(',')[0].trim();
    return req.ip || req.socket?.remoteAddress || '-';
  }
  function logLoginFail(req, reason, name) {
    // 이름은 사용자 입력 — 줄바꿈으로 가짜 로그 줄을 못 만들게 자른다
    const who = String(name ?? '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 40) || '-';
    logLine(`${stamp()} [login] 실패 reason=${reason} name=${who} ip=${clientIp(req)}`);
  }

  router.get('/staff-list', (req, res) => {
    // 관리자(사장님 등)는 이름 목록 맨 앞
    res.json(db.prepare("SELECT id, name, role FROM report_users WHERE is_active=1 AND role IN ('admin','staff') ORDER BY role='staff', id").all());
  });

  router.post('/login', (req, res) => {
    const { name, password, boss_pw } = req.body || {};
    if (boss_pw !== undefined) {
      if (!bossPw || boss_pw !== bossPw) {
        logLoginFail(req, 'boss_password', '사장님');
        return res.status(401).json({ error: 'bad_password' });
      }
      const myId = bossRowId();
      const token = jwt.sign({ isBoss: true, staff_id: myId }, secret, { expiresIn: '30d' });
      res.cookie('report_sess', token, COOKIE);
      return res.json({ ok: true, isBoss: true, my_id: myId, name: '사장님', tkpi: 'view' });
    }
    const u = db.prepare("SELECT id, name, pin_hash, role FROM report_users WHERE name=? AND is_active=1 AND role IN ('admin','staff') ").get(name);
    if (!u) {   // 없는 이름 / 퇴사(비활성) / 사장님 계정으로 시도
      logLoginFail(req, 'unknown_name', name);
      return res.status(401).json({ error: 'bad_login' });
    }
    if (!bcrypt.compareSync(password || '', u.pin_hash)) {
      logLoginFail(req, 'bad_password', u.name);
      return res.status(401).json({ error: 'bad_login' });
    }
    if (u.role === 'admin') {   // 관리자 — 대표와 같은 화면·권한, 본인 업무공간은 자기 행
      const token = jwt.sign({ isBoss: true, admin: true, staff_id: u.id, name: u.name }, secret, { expiresIn: '30d' });
      res.cookie('report_sess', token, COOKIE);
      return res.json({ ok: true, isBoss: true, my_id: u.id, name: u.name, tkpi: 'view' });
    }
    const token = jwt.sign({ staff_id: u.id, name: u.name, isBoss: false }, secret, { expiresIn: '30d' });
    res.cookie('report_sess', token, COOKIE);
    const ujob = db.prepare("SELECT job FROM report_users WHERE id=?").get(u.id);
    res.json({ ok: true, isBoss: false, staff_id: u.id, name: u.name, manager_site: daily.managerSite(u.id), job: ujob?.job || null,
      tkpi: trainerKpi.accessOf({ staff_id: u.id, isBoss: false }) });
  });

  router.post('/logout', (req, res) => {
    res.clearCookie('report_sess', { path: '/staff-manager' });
    res.json({ ok: true });
  });

  function requireSess(req, res, next) {
    const t = req.cookies?.report_sess;
    if (!t) return res.status(401).json({ error: 'login_required' });
    try { req.rsess = jwt.verify(t, secret); }
    catch (e) { return res.status(401).json({ error: 'session_expired' }); }
    // 앱에서 뺀 직원은 폰에 로그인이 남아 있어도 막는다 (2026-12-25)
    if (!req.rsess.isBoss && !req.rsess.viewAs && db.prepare('SELECT 1 FROM report_users WHERE id=? AND is_active=0').get(Number(req.rsess.staff_id) || 0)) { res.clearCookie('report_sess', { path: '/staff-manager' }); return res.status(401).json({ error: 'login_required' }); }
    // 대표가 「직원 화면으로 보기」 중이면 보기만 — 저장·체크·출근·알림 등록 전부 막는다 (push·attendance·alarm 도 이 라우터를 먼저 지난다)
    if (req.rsess.viewAs && req.method !== 'GET' && req.path !== '/view-as/exit' && req.path !== '/tr') return res.status(403).json({ error: 'view_only' });
    next();
  }

  // ?periods=today,tomorrow → ['today','tomorrow'] / 값이 잘못되면 null / 미지정이면 undefined
  function periodsOf(req) {
    const raw = req.query.periods;
    if (raw === undefined) return undefined;
    const list = String(raw).split(',').map(x => x.trim()).filter(Boolean);
    if (!list.length || !list.every(x => PERIODS.includes(x))) return null;
    return list;
  }

  function targetStaffId(req, provided) {
    if (req.rsess.isBoss) return provided ? Number(provided) : (Number(req.rsess.staff_id) || bossRowId());
    return req.rsess.staff_id;
  }

  router.use(requireSess);
  router.post('/tr', trHandler);   // 자동 번역 (로그인 필요)
  // 업데이트 소식 — 직원·매니저가 보고·KPI를 저장하면 기록 + 대표 알림 (activity.js)
  require('./activity')(router, db, { notify: opts.notify, bossRowId });
  // 지시 진행 상황 — 시작·진행중(%·메모)·완료 기록, 마감일, 모아 보기 (asgprog.js, 2026-12-10)
  require('./asgprog')(router, db, { bizToday, managesOwner, staffScope });

  // 세션 복원 — 앱을 벗어났다 돌아와도 다시 로그인하지 않도록
  router.get('/me', (req, res) => {
    if (req.rsess.isBoss && req.rsess.admin) return res.json({ isBoss: true, my_id: Number(req.rsess.staff_id), name: req.rsess.name || '', tkpi: 'view' });
    if (req.rsess.isBoss) return res.json({ isBoss: true, my_id: bossRowId(), name: '대표', tkpi: 'view' });
    const me = db.prepare("SELECT job FROM report_users WHERE id=?").get(Number(req.rsess.staff_id));
    res.json({ isBoss: false, staff_id: Number(req.rsess.staff_id), name: req.rsess.name || '', manager_site: daily.managerSite(Number(req.rsess.staff_id)), job: me?.job || null,
      tkpi: trainerKpi.accessOf(req.rsess), view_as: !!req.rsess.viewAs });
  });

  // 직원 화면으로 보기 (2026-12-08 대표 요청: "직원 이름으로 들어가면 직원들이 보는 것처럼")
  //   대표 세션을 그 직원 세션(보기만, viewAs)으로 바꾸고, 원래 대표 세션은 토큰 안 back 에 넣어 둔다 → /view-as/exit 로 돌아감
  router.post('/view-as', (req, res) => {
    if (!req.rsess.isBoss || req.rsess.viewAs) return res.status(403).json({ error: 'boss_only' });
    const u = db.prepare("SELECT id, name FROM report_users WHERE id=? AND is_active=1 AND role='staff'").get(Number((req.body || {}).staff_id));
    if (!u) return res.status(404).json({ error: 'staff_not_found' });
    const { iat, exp, ...back } = req.rsess;
    res.cookie('report_sess', jwt.sign({ staff_id: u.id, name: u.name, isBoss: false, viewAs: true, back }, secret, { expiresIn: '12h' }), COOKIE);
    res.json({ ok: true });
  });
  // 대표가 이름 칸에서 직원을 고르면 탭 줄을 그 직원 것으로 — 그 직원의 /me 와 같은 정보 (2026-12-08)
  router.get('/as-ctx', (req, res) => {
    if (!req.rsess.isBoss) return res.status(403).json({ error: 'boss_only' });
    const sid = Number(req.query.staff_id);
    const u = db.prepare("SELECT id, job FROM report_users WHERE id=? AND is_active=1 AND role='staff'").get(sid);
    if (!u) return res.status(404).json({ error: 'staff_not_found' });
    res.json({ manager_site: daily.managerSite(sid), job: u.job || null, tkpi: trainerKpi.accessOf({ staff_id: sid, isBoss: false }) });
  });
  router.post('/view-as/exit', (req, res) => {
    if (!req.rsess.viewAs || !req.rsess.back || !req.rsess.back.isBoss) return res.status(400).json({ error: 'not_viewing' });
    res.cookie('report_sess', jwt.sign(req.rsess.back, secret, { expiresIn: '30d' }), COOKIE);
    res.json({ ok: true });
  });

  // 사장님 전용 직원 현황판 — 활성 직원 전원을 항목과 함께 한 번에 반환
  // 달력용 날짜별 집계 — 오늘/내일 항목만 센다 (주·월·연 자유메모는 제외)
  router.get('/calendar', (req, res) => {
    const month = String(req.query.month || '');
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return res.status(400).json({ error: 'bad_month' });

    // 각자 자기 것만 본다.
    //  - 직원          : 본인 것만
    //  - 사장님 + 직원 지정 : 그 직원 것만
    //  - 사장님 + 전체   : 직원들 것만 (사장님 개인 일정은 '내 업무'에서 따로 본다)
    const staffIds = new Set(db.prepare("SELECT id FROM report_users WHERE is_active=1 AND role='staff'").all().map(r => r.id));
    let scope = '', scopeArgs = [];
    if (req.rsess.isBoss) {
      const only = req.query.staff_id;
      if (only) { scope = " AND staff_id=?"; scopeArgs = [Number(only)]; }
      else scope = " AND staff_id IN (SELECT id FROM report_users WHERE is_active=1 AND role='staff')";
    } else {
      scope = " AND staff_id=?"; scopeArgs = [Number(req.rsess.staff_id)];
    }
    const sql = "SELECT item_date, staff_id, done, title, memo FROM report_items WHERE period IN ('today','tomorrow') AND tpl_key IS NULL AND item_date LIKE ?" + scope;
    const args = [month + '-%', ...scopeArgs];

    const days = {};
    const seen = {};
    for (const row of db.prepare(sql).all(...args)) {
      const d = days[row.item_date] || (days[row.item_date] = { total: 0, done: 0, staff: 0, notes: 0, texts: [] });
      d.total++;
      if (row.done) d.done++;
      const label = stripLeadingDate((row.title || row.memo || '').trim());
      if (label && d.texts.length < 4) d.texts.push({ t: label.slice(0, 40), done: row.done ? 1 : 0, s: row.staff_id });
      const key = row.item_date + '#' + row.staff_id;
      if (!seen[key] && staffIds.has(row.staff_id)) { seen[key] = 1; d.staff++; }
    }
    // 모든 기간의 글에서 이 달에 해당하는 날짜를 찾아 함께 표시한다
    const mSql = "SELECT item_date, staff_id, title, memo FROM report_items WHERE tpl_key IS NULL" + scope;
    const mArgs = [...scopeArgs];

    for (const row of db.prepare(mSql).all(...mArgs)) {
      // 요일 표현('토요일')은 그 글이 속한 주를 기준으로 풀어야 하므로 날짜를 통째로 넘긴다
      const base = /^\d{4}-\d{2}-\d{2}$/.test(String(row.item_date))
        ? row.item_date : (month + '-01');
      const dates = extractDates((row.title || '') + ' ' + (row.memo || ''), base);
      for (const dt of dates) {
        if (dt.slice(0, 7) !== month) continue;
        const d = days[dt] || (days[dt] = { total: 0, done: 0, staff: 0, notes: 0, texts: [] });
        d.notes = (d.notes || 0) + 1;
        // 여러 줄 중 이 날짜를 담은 줄을 골라 앞 날짜를 떼고 보여준다
        const lines = ((row.title || '') + '\n' + (row.memo || '')).split('\n').filter(l => l.trim());
        const hit = lines.find(l => extractDates(l, base).includes(dt)) || lines[0] || '';
        const label = stripLeadingDate(hit.trim());
        if (label && d.texts.length < 4) d.texts.push({ t: label.slice(0, 40), note: 1, s: row.staff_id });
        const key = dt + '#' + row.staff_id;
        if (!seen[key] && staffIds.has(row.staff_id)) { seen[key] = 1; d.staff++; }
      }
    }

    const people = db.prepare("SELECT id, name FROM report_users WHERE is_active=1 AND role='staff' ORDER BY id").all();
    res.json({ month, staffTotal: people.length, people, days });
  });

  // ---- 직원 관리 (사장님 전용) ----
  // 퇴사는 삭제가 아니라 비활성화다 — 그동안 쌓인 보고·근태 기록을 지우지 않기 위해서.
  // 누가 어떤 직원을 관리하나
  //  대표·사장님(isBoss) : 전부
  //  총매니저            : 두 사업장의 일반 직원 (매니저 직무는 못 줌)
  //  사업장 매니저        : 자기 사업장의 일반 직원
  //  그 외               : 없음 (null)
  const MGR_ROLES = ['매니저', '총매니저'];
  function staffScope(req) {
    if (req.rsess.isBoss) return { all: true };
    const u = db.prepare("SELECT job FROM report_users WHERE id=? AND is_active=1 AND role='staff'").get(Number(req.rsess.staff_id));
    const j = chk.job(u?.job);
    if (!j) return null;
    if (j.role === '총매니저') return { all: false, sites: chk.sites(), gm: true };
    if (j.role === '매니저') return { all: false, sites: [j.site] };
    return null;
  }
  function jobAllowed(scope, key) {
    if (scope.all) return !key || chk.isJob(key);
    const j = chk.job(key);
    return !!j && scope.sites.includes(j.site) && !MGR_ROLES.includes(j.role);
  }
  function userAllowed(scope, u) {
    if (!u || u.role === 'boss') return false;
    if (scope.all) return true;
    return u.role === 'staff' && jobAllowed(scope, u.job);
  }
  // 할 일 보기·지시·완료 체크 범위 (계정 관리보다 넓다): 총매니저는 두 사업장 매니저까지 (2026-12-07 "미가는 다 보이게, 미가도 지시")
  function teamAllowed(scope, u) {
    if (userAllowed(scope, u)) return true;
    if (!scope || !scope.gm || !u || u.role !== 'staff') return false;
    const j = chk.job(u.job);
    return !!j && j.role === '매니저';
  }

  router.get('/staff', (req, res) => {
    const scope = staffScope(req);
    if (!scope) return res.status(403).json({ error: 'boss_only' });
    const rows = db.prepare("SELECT id, name, is_active, job, role FROM report_users WHERE role='staff' ORDER BY is_active DESC, id").all();
    const asg = db.prepare("SELECT COUNT(*) n, COALESCE(SUM(done),0) d FROM report_items WHERE staff_id=? AND item_date=? AND from_boss=1");
    const today = bizToday();
    res.json(rows.filter(u => userAllowed(scope, u)).map(({ role, ...u }) => {
      const a = asg.get(u.id, today);
      return { ...u, asg_total: a.n, asg_done: a.d };
    }));
  });

  // 고를 수 있는 직무 목록 — 매니저에게는 자기가 줄 수 있는 직무만
  router.get('/jobs', (req, res) => {
    const scope = staffScope(req);
    const list = chk.list();
    res.json(scope && !scope.all ? list.filter(j => jobAllowed(scope, j.key)) : list);
  });
  // 업무표의 예시 18개와 규칙 (모든 직원이 본다)
  router.get('/guide', (req, res) => res.json({ examples: chk.examples(), rules: chk.rules() }));
  // 직무별 일주일 업무표 (모든 파트 — 누구나 볼 수 있는 참고표)
  router.get('/jobtable', (req, res) => {
    const scope = staffScope(req);
    res.json(chk.table().map(j => ({ ...j, editable: tableEditable(scope, j.key) })));
  });
  router.get('/jobtable/when', (req, res) => res.json(chk.whenOptions()));
  // 업무표 고치기: 대표·사장님·총매니저는 모든 직무(매니저·총매니저 포함), 매니저는 자기 사업장 일반 직무
  // (직원에게 직무를 지정하는 권한은 jobAllowed 그대로 — 총매니저도 매니저 직무는 못 준다)
  const tableEditable = (s, key) => !!s && (s.all || !!s.gm || jobAllowed(s, key)) && chk.isJob(key);
  const canEditJob = (req, key) => tableEditable(staffScope(req), key);
  const editorName = (req) => req.rsess.isBoss ? (req.rsess.admin ? (req.rsess.name || '사장님') : '대표') : (req.rsess.name || '');
  router.post('/jobtable/:key/tasks', (req, res) => {
    if (!canEditJob(req, req.params.key)) return res.status(403).json({ error: 'forbidden' });
    const r = chk.addTask(req.params.key, req.body || {}, editorName(req));
    if (r.error) return res.status(r.error === 'duplicate' ? 409 : 400).json(r);
    r.added_today = chk.ensureJob(req.params.key, bizToday());
    res.json(r);
  });
  router.patch('/jobtable/:key/tasks', (req, res) => {
    if (!canEditJob(req, req.params.key)) return res.status(403).json({ error: 'forbidden' });
    const b = req.body || {};
    const r = chk.editTask(req.params.key, String(b.old_ko || ''), b, editorName(req), bizToday());
    if (r.error) return res.status(r.error === 'duplicate' ? 409 : r.error === 'not_found' ? 404 : 400).json(r);
    r.added_today = chk.ensureJob(req.params.key, bizToday());
    res.json(r);
  });
  router.delete('/jobtable/:key/tasks', (req, res) => {
    if (!canEditJob(req, req.params.key)) return res.status(403).json({ error: 'forbidden' });
    const r = chk.removeTask(req.params.key, String(req.body?.ko || ''), bizToday());
    if (r.error) return res.status(404).json(r);
    res.json(r);
  });

  router.post('/staff', (req, res) => {
    const scope = staffScope(req);
    if (!scope) return res.status(403).json({ error: 'boss_only' });
    const name = String(req.body?.name || '').trim();
    const password = String(req.body?.password || '');
    if (!name) return res.status(400).json({ error: 'name_required' });
    if (password.length < 4) return res.status(400).json({ error: 'weak_password' });
    const job = req.body?.job ? String(req.body.job) : null;
    if (job && !chk.isJob(job)) return res.status(400).json({ error: 'bad_job' });
    if (!scope.all && !jobAllowed(scope, job)) return res.status(403).json({ error: 'job_not_allowed' });
    if (db.prepare("SELECT id FROM report_users WHERE name=?").get(name)) return res.status(409).json({ error: 'name_taken' });
    const r = db.prepare("INSERT INTO report_users (name, pin_hash, is_active, role, job) VALUES (?,?,1,'staff',?)")
      .run(name, bcrypt.hashSync(password, 10), job);
    if (job) ensureToday([r.lastInsertRowid], bizToday());
    res.json({ ok: true, id: r.lastInsertRowid });
  });

  router.patch('/staff/:id', (req, res) => {
    const scope = staffScope(req);
    if (!scope) return res.status(403).json({ error: 'boss_only' });
    const u = db.prepare("SELECT id, role, job FROM report_users WHERE id=?").get(req.params.id);
    if (!u) return res.status(404).json({ error: 'not_found' });
    if (u.role === 'boss') return res.status(403).json({ error: 'boss_row' });
    if (!userAllowed(scope, u)) return res.status(403).json({ error: 'not_your_staff' });
    if ('job' in (req.body || {}) && !scope.all && !jobAllowed(scope, req.body.job || null)) return res.status(403).json({ error: 'job_not_allowed' });

    const body = req.body || {};
    const f = [], v = [];
    if ('name' in body) {
      const name = String(body.name || '').trim();
      if (!name) return res.status(400).json({ error: 'name_required' });
      const dup = db.prepare("SELECT id FROM report_users WHERE name=? AND id<>?").get(name, u.id);
      if (dup) return res.status(409).json({ error: 'name_taken' });
      f.push('name=?'); v.push(name);
    }
    if ('is_active' in body) { f.push('is_active=?'); v.push(body.is_active ? 1 : 0); }
    let newJob;
    if ('job' in body) {
      newJob = body.job ? String(body.job) : null;
      if (newJob && !chk.isJob(newJob)) return res.status(400).json({ error: 'bad_job' });
      f.push('job=?'); v.push(newJob);
    }
    if (!f.length) return res.status(400).json({ error: 'no_changes' });
    v.push(u.id);
    db.prepare("UPDATE report_users SET " + f.join(', ') + " WHERE id=?").run(...v);
    if ('job' in body) { chk.clearUntouched(u.id, bizToday(), newJob); ensureToday([u.id], bizToday()); }
    res.json({ ok: true });
  });

  // 직원 종합 현황 — 근무태도(근태) · 업무처리(할 일) · 지시이행을 한 달치로 모은다
  function scorecard(month) {
    const like = month + '-%';
    const people = db.prepare("SELECT id, name FROM report_users WHERE is_active=1 AND role='staff' ORDER BY id").all();
    const ws = db.prepare("SELECT v FROM report_config WHERE k='work_start'").get()?.v || '09:00';
    const toMin = (t) => { const [h, m] = String(t).split(':').map(Number); return h * 60 + m; };
    const wsMin = toMin(ws);

    return people.map(p => {
      const items = db.prepare(
        "SELECT item_date, done, from_boss FROM report_items WHERE staff_id=? AND period IN ('today','tomorrow') AND item_date LIKE ?"
      ).all(p.id, like);
      const days = new Set(items.map(i => i.item_date));
      const tasks = items.length;
      const tasksDone = items.filter(i => i.done).length;
      const asg = items.filter(i => i.from_boss);

      let workDays = 0, workMinutes = 0, late = 0;
      for (const a of db.prepare("SELECT check_in, check_out FROM report_attendance WHERE staff_id=? AND work_date LIKE ?").all(p.id, like)) {
        workDays++;
        if (a.check_in && a.check_out) workMinutes += Math.max(0, toMin(a.check_out) - toMin(a.check_in));
        if (a.check_in && toMin(a.check_in) > wsMin) late++;
      }

      return {
        staff_id: p.id, name: p.name,
        reportDays: days.size,
        tasks, tasksDone,
        taskRate: tasks ? Math.round(tasksDone / tasks * 100) : null,
        assigned: asg.length, assignedDone: asg.filter(i => i.done).length,
        workDays, workMinutes, late,
      };
    });
  }

  // 종합 — 대표 = 전원, 매니저 = 맡은 직원만 (2026-12-25 대표: "종합을 구엔이랑 미가도 볼 수 있게")
  function seesStaff(req, id) {
    const sc = staffScope(req);
    if (!sc) return false;
    return sc.all || (id !== Number(req.rsess.staff_id) && teamAllowed(sc, db.prepare("SELECT id, name, role, job FROM report_users WHERE id=?").get(id)));
  }
  router.get('/scorecard', (req, res) => {
    if (!staffScope(req)) return res.status(403).json({ error: 'manager_only' });
    const month = String(req.query.month || '');
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return res.status(400).json({ error: 'bad_month' });
    res.json({ month, rows: scorecard(month).filter(r => seesStaff(req, r.staff_id)) });
  });

  router.get('/scorecard/export', (req, res) => {
    if (!req.rsess.isBoss) return res.status(403).json({ error: 'boss_only' });
    const month = String(req.query.month || '');
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return res.status(400).json({ error: 'bad_month' });
    const esc = (x) => `"${String(x ?? '').replace(/"/g, '""')}"`;
    const hhmm = (m) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
    const lines = ['이름,보고작성일수,할일,완료,완료율(%),지시받음,지시완료,근무일수,근무시간,지각'];
    for (const r of scorecard(month)) {
      lines.push([r.name, r.reportDays, r.tasks, r.tasksDone, r.taskRate ?? '',
        r.assigned, r.assignedDone, r.workDays, hhmm(r.workMinutes), r.late].map(esc).join(','));
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="staff-summary-${month}.csv"`);
    res.send('\ufeff' + lines.join('\r\n'));
  });

  // 내가 보낸 지시 모아 보기 (2026-12-07 "내 업무에 내가 지시한 모든 것") — 대표: 대표 지시 전부(아침 자동 지시 포함), 매니저: 내가 보낸 것
  router.get('/assigned', (req, res) => {
    const scope = staffScope(req);
    if (!scope) return res.status(403).json({ error: 'manager_only' });
    const days = Math.min(Math.max(Number(req.query.days) || 30, 1), 3650);   // 대표 「내가 보낸 지시」는 전부(3650일)
    const from = new Date(Date.parse(bizToday() + 'T00:00:00Z') - days * 86400000).toISOString().slice(0, 10);
    const who = req.rsess.isBoss ? "i.asg_by IS NULL" : "i.asg_by = ?";
    const args = req.rsess.isBoss ? [] : [Number(req.rsess.staff_id)];
    const rows = db.prepare("SELECT i.id, i.staff_id, u.name, i.item_date, i.title, i.memo, i.done, i.updated_at, i.prog_state, i.prog_pct, i.due_date FROM report_items i JOIN report_users u ON u.id=i.staff_id" +
      " WHERE i.from_boss=1 AND " + who + " AND (i.item_date >= ? OR i.done=0) ORDER BY i.item_date DESC, i.id DESC LIMIT 2000").all(...args, from);
    for (const r of rows) r.auto = /^오늘 매니저 지시/.test(r.title || '');
    res.json({ from, today: bizToday(), items: rows });
  });

  // 사장님 지시 — 그 직원의 '오늘 할 일'로 바로 들어가고 텔레그램으로 알린다
  router.post('/assign', async (req, res) => {
    const scope = staffScope(req);
    if (!scope) return res.status(403).json({ error: 'boss_only' });
    const { staff_id, title, memo } = req.body || {};
    const text = String(title || '').trim();
    if (!text) return res.status(400).json({ error: 'title_required' });
    const date = String(req.body?.date || bizToday());
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return res.status(400).json({ error: 'bad_date' });
    const who = db.prepare("SELECT id, name, role, job FROM report_users WHERE id=? AND is_active=1").get(Number(staff_id));
    if (!who) return res.status(404).json({ error: 'staff_not_found' });
    if (!scope.all && !teamAllowed(scope, who)) return res.status(403).json({ error: 'not_your_staff' });

    const due = String(req.body?.due_date || '');   // 마감일 (없어도 됨)
    if (due && !/^\d{4}-\d{2}-\d{2}$/.test(due)) return res.status(400).json({ error: 'bad_due' });
    const r = db.prepare(
      "INSERT INTO report_items (staff_id, period, item_date, title, memo, from_boss, asg_by, due_date) VALUES (?,'today',?,?,?,1,?,?)"
    ).run(who.id, date, text, String(memo || '').trim(), req.rsess.isBoss ? null : Number(req.rsess.staff_id), due || null);

    // 알림은 실패해도 지시는 남는다
    let notified = false;
    if (opts.notify) {
      try {
        const from = (req.rsess.admin || !req.rsess.isBoss) ? (req.rsess.name || '') : '대표';
        await opts.notify(who.id, `📌 ${from} 지시 (${date.slice(5).replace('-', '/')})\n${text}` + (memo ? `\n${memo}` : ''), `${from} 지시`);
        notified = true;
      } catch (e) { console.error('[assign] 알림 실패 staff', who.id, e.message); }
    }
    res.json({ ok: true, id: r.lastInsertRowid, notified });
  });

  // 하루 상세 — 그날 항목 + 그날이 글에서 언급된 것
  router.get('/day', (req, res) => {
    const date = String(req.query.date || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return res.status(400).json({ error: 'bad_date' });

    let people;
    if (req.rsess.isBoss) {
      const only = req.query.staff_id;
      people = only
        ? db.prepare("SELECT id, name FROM report_users WHERE id=?").all(Number(only))
        : db.prepare("SELECT id, name FROM report_users WHERE is_active=1 AND role='staff' ORDER BY id").all();
    } else {
      people = db.prepare("SELECT id, name FROM report_users WHERE id=?").all(Number(req.rsess.staff_id));
    }
    const ids = people.map(p => p.id);
    if (!ids.length) return res.json([]);
    const ph = ids.map(() => '?').join(',');

    const items = db.prepare(
      "SELECT id, staff_id, title, memo, done, from_boss, tpl_key FROM report_items WHERE period IN ('today','tomorrow') AND item_date=? AND staff_id IN (" + ph + ") ORDER BY id"
    ).all(date, ...ids);
    deco(items);

    const all = db.prepare(
      "SELECT id, staff_id, period, item_date, title, memo FROM report_items WHERE tpl_key IS NULL AND staff_id IN (" + ph + ") ORDER BY id"
    ).all(...ids);

    const byId = new Map(people.map(p => [p.id, { staff_id: p.id, name: p.name, items: [], mentions: [] }]));
    for (const it of items) byId.get(it.staff_id)?.items.push(it);
    for (const row of all) {
      const base = /^\d{4}-\d{2}-\d{2}$/.test(String(row.item_date)) ? row.item_date : date;
      if (!extractDates((row.title || '') + ' ' + (row.memo || ''), base).includes(date)) continue;
      // 여러 줄 메모는 이 날짜를 담은 줄만 보여준다 (메모 전체가 통째로 나오지 않도록)
      const lines = ((row.title || '') + '\n' + (row.memo || '')).split('\n').filter(l => l.trim());
      const hit = lines.find(l => extractDates(l, base).includes(date));
      byId.get(row.staff_id)?.mentions.push({
        id: row.id, period: row.period,
        title: hit ? hit.trim() : row.title, memo: hit ? '' : row.memo,
      });
    }
    res.json([...byId.values()]);
  });

  // ---- 지난 기록 모아보기 ----
  // 끝낸 일은 오늘 목록에서 내려간다(이월이 멈춘다). 그래도 그동안 무엇을 했는지는 남아 있어야 하니
  // 한 달치를 날짜별로 묶어 최신 날짜부터 내려보낸다. 읽기 전용 — 여기서는 아무것도 고치지 않는다.
  // 이월은 적용하지 않는다. 기록은 적은 날짜(item_date)에 그대로 있어야 한다.
  router.get('/history', (req, res) => {
    const month = String(req.query.month || '');
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return res.status(400).json({ error: 'bad_month' });

    // 전체 보기에는 사장님 본인도 넣는다 — 정작 사장님 기록이 빠지면 이 화면의 뜻이 없다.
    // role='boss' 가 0, 'staff' 가 1이라 사장님이 맨 앞에 온다.
    let people;
    if (req.rsess.isBoss) {
      const only = req.query.staff_id;
      people = only
        ? db.prepare("SELECT id, name FROM report_users WHERE id=?").all(Number(only))
        : db.prepare("SELECT id, name FROM report_users WHERE is_active=1 ORDER BY role='staff', id").all();
    } else {
      // 매니저·총매니저는 본인 + 맡은 직원 기록을 함께 본다
      const scope = staffScope(req);
      const me = Number(req.rsess.staff_id);
      people = db.prepare("SELECT id, name, role, job FROM report_users WHERE is_active=1 AND role='staff' ORDER BY id").all()
        .filter(u => u.id === me || (scope && userAllowed(scope, u))).map(u => ({ id: u.id, name: u.name }));
    }
    // 사람별 색을 달력 범례와 똑같이 맞추려고 활성 직원 목록을 함께 준다.
    // 직원 화면은 이름 뱃지를 쓰지 않으니(본인 것만 본다) 남의 명단을 내려보내지 않는다.
    const staffList = req.rsess.isBoss
      ? db.prepare("SELECT id, name FROM report_users WHERE is_active=1 AND role='staff' ORDER BY id").all()
      : (people.length > 1 ? people : []);
    const ids = people.map(p => p.id);
    if (!ids.length) return res.json({ month, people: staffList, rows: [] });
    const names = new Map(people.map(p => [p.id, p.name]));

    // 제목·메모가 둘 다 빈 항목은 기록이 아니다 — '+ 항목 추가'만 누르고 둔 빈 줄.
    const items = db.prepare(
      "SELECT id, staff_id, item_date, title, memo, done, from_boss, tpl_key FROM report_items" +
      " WHERE period IN ('today','tomorrow') AND item_date LIKE ? AND staff_id IN (" + ids.map(() => '?').join(',') + ")" +
      " AND (COALESCE(title,'') <> '' OR COALESCE(memo,'') <> '')" +
      " ORDER BY item_date DESC, id"
    ).all(month + '-%', ...ids);

    const rows = [];
    const byDate = new Map();
    for (const it of items) {
      let row = byDate.get(it.item_date);
      if (!row) { row = { date: it.item_date, total: 0, done: 0, items: [] }; byDate.set(it.item_date, row); rows.push(row); }
      row.total++;
      if (it.done) row.done++;
      row.items.push(deco([{ ...it, name: names.get(it.staff_id) || '' }])[0]);
    }
    res.json({ month, people: staffList, rows });
  });

  router.get('/overview', async (req, res) => {
    if (!req.rsess.isBoss) return res.status(403).json({ error: 'boss_only' });
    const { period, date } = req.query;
    const many = periodsOf(req);
    if (many === null) return res.status(400).json({ error: 'bad_period' });
    const wanted = many || (PERIODS.includes(period) ? dailyExpand(period) : null);
    if (!wanted) return res.status(400).json({ error: 'bad_period' });
    if (!date) return res.status(400).json({ error: 'date_required' });
    const staff = db.prepare("SELECT id, name, job FROM report_users WHERE is_active=1 AND role='staff' ORDER BY id").all();
    if (wanted.includes('today')) ensureToday(staff.map(s => s.id), date);
    const items = db.prepare(
      "SELECT id, staff_id, item_date, title, memo, done, from_boss, tpl_key FROM report_items WHERE period IN (" +
      wanted.map(() => '?').join(',') + ") AND item_date=? ORDER BY id"
    ).all(...wanted, date);
    const byStaff = new Map(staff.map(s => [s.id, []]));
    if (period === 'today' && !many) {
      for (const it of carryOver(staff.map(s => s.id), date)) byStaff.get(it.staff_id).push(it);
    }
    for (const it of items) if (byStaff.has(it.staff_id)) byStaff.get(it.staff_id).push(it);
    const rows = staff.map(s => ({ staff_id: s.id, name: s.name, job: s.job || null, items: deco(byStaff.get(s.id)), checks: teamCheck.checksOf(s.id, date) }));

    // 화면 언어와 다른 언어로 적힌 글에 번역문(title_tr/memo_tr)을 덧붙인다. 원문은 그대로 둔다.
    const lang = req.query.lang;
    if (LANGS.includes(lang)) {
      try {
        const texts = [];
        for (const row of rows) for (const it of row.items) {
          // 체크리스트는 몽골어가 이미 있다 — 번역기를 부르지 않는다
          if (it.tpl_key) { if (lang === 'mn' && it.tpl_mn) it.title_tr = it.tpl_mn; if (it.memo) texts.push(it.memo); continue; }
          if (it.title) texts.push(it.title);
          if (it.memo) texts.push(it.memo);
        }
        const tr = await translateAll(texts, lang);
        for (const row of rows) for (const it of row.items) {
          if (it.title && !it.tpl_key && tr.has(it.title)) it.title_tr = tr.get(it.title);
          if (it.memo && tr.has(it.memo)) it.memo_tr = tr.get(it.memo);
        }
      } catch (e) { /* 번역 전체 실패 — 원문 그대로 내려보낸다 */ }
    }
    res.json(rows);
  });

  router.get('/items', (req, res) => {
    const { period, date } = req.query;
    if (period && !PERIODS.includes(period)) return res.status(400).json({ error: 'bad_period' });
    const many = periodsOf(req);
    if (many === null) return res.status(400).json({ error: 'bad_period' });
    const sid = targetStaffId(req, req.query.staff_id);
    if (!sid) return res.status(400).json({ error: 'staff_id_required' });
    let sql = "SELECT * FROM report_items WHERE staff_id=?"; const p = [sid];
    if (many) { sql += " AND period IN (" + many.map(() => '?').join(',') + ")"; p.push(...many); }
    else if (period) {
      // 날짜를 함께 준 경우에만 오늘+내일을 묶는다 (날짜 없이 부르면 예전처럼 한 기간만).
      const w = date ? dailyExpand(period) : [period];
      sql += " AND period IN (" + w.map(() => '?').join(',') + ")"; p.push(...w);
    }
    if (date) { sql += " AND item_date=?"; p.push(date); }
    sql += " ORDER BY id";
    if (date && (many ? many.includes('today') : DAILY.includes(period))) ensureToday([sid], date);
    const rows = deco(db.prepare(sql).all(...p));
    const carried = (period === 'today' && !many) ? carryOver([sid], date) : [];
    res.json([...carried, ...rows]);
  });

  router.post('/items', (req, res) => {
    const { period, item_date, title, memo } = req.body || {};
    if (!PERIODS.includes(period)) return res.status(400).json({ error: 'bad_period' });
    if (!item_date) return res.status(400).json({ error: 'item_date_required' });
    const sid = targetStaffId(req, req.body.staff_id);
    if (!sid) return res.status(400).json({ error: 'staff_id_required' });
    if (pastLocked(req, period, item_date)) return res.status(403).json({ error: 'past_locked' });
    const r = db.prepare("INSERT INTO report_items (staff_id, period, item_date, title, memo) VALUES (?,?,?,?,?)")
      .run(sid, period, item_date, title || '', memo || '');
    res.json({ id: r.lastInsertRowid });
  });

  // 출근 사진을 먼저 올려야 그날 체크리스트를 할 수 있다 (2026-12-25 대표: "출퇴근은 무조건 사진"). 사진 전체 필수가 시작된 날부터.
  function needOpenFirst(item, d) {
    if (!item.tpl_key || d.tpl_photo === 'open' || item.item_date < chk.PHOTO_ALL_FROM) return false;
    const open = chk.decorate(db.prepare("SELECT * FROM report_items WHERE staff_id=? AND item_date=? AND tpl_key IS NOT NULL").all(item.staff_id, item.item_date)).find(i => i.tpl_photo === 'open');
    return !!open && !open.done && !photos.count(open.id);
  }
  router.patch('/items/:id', (req, res) => {
    const item = db.prepare("SELECT * FROM report_items WHERE id=?").get(req.params.id);
    if (!item) return res.status(404).json({ error: 'not_found' });
    const body = req.body || {};
    // 매니저는 맡은 직원 기록의 완료 체크만 바꿀 수 있다 (지난 날짜 포함, 사진 없이도)
    const mgrDone = !req.rsess.isBoss && item.staff_id !== Number(req.rsess.staff_id) && managesOwner(req, item.staff_id);
    if (mgrDone) {
      if (!(Object.keys(body).length === 1 && 'done' in body)) return res.status(403).json({ error: 'done_only' });
      db.prepare("UPDATE report_items SET done=?, updated_at=datetime('now','localtime') WHERE id=?").run(body.done ? 1 : 0, item.id);
      return res.json({ ok: true });
    }
    if (!req.rsess.isBoss && item.staff_id !== Number(req.rsess.staff_id)) return res.status(403).json({ error: 'forbidden' });
    // 이월된 지난 할 일은 완료 체크만 열어둔다 — 끝내야 오늘 목록에서 내려가니까.
    // 제목·메모 수정과 삭제는 그대로 막는다 (뒤늦게 기록을 바꾸는 것 방지).
    const onlyDone = Object.keys(body).length > 0 && Object.keys(body).every(k => k === 'done');
    if (!onlyDone && pastLocked(req, item.period, item.item_date)) return res.status(403).json({ error: 'past_locked' });
    // 체크리스트 문구는 업무표에서 온다 — 직원은 체크·메모만
    if (!req.rsess.isBoss && item.tpl_key && 'title' in body) return res.status(403).json({ error: 'checklist_locked' });
    if (!req.rsess.isBoss && item.tpl_key && body.done) {
      const d = chk.decorate([{ ...item }])[0];
      if (needOpenFirst(item, d)) return res.status(403).json({ error: 'open_first' });
      if (d.tpl_photo && !photos.proofOk(d.tpl_photo, item.id, 'memo' in body ? body.memo : item.memo)) return res.status(403).json({ error: 'photo_required' });
      if (d.tpl_form && !forms.isDone(item, d.tpl_form)) return res.status(403).json({ error: 'form_required' });
    }
    // 「사진 또는 링크」 줄: 링크를 적으면 완료, 링크를 지우고 사진도 없으면 다시 미완료
    if (!req.rsess.isBoss && item.tpl_key && 'memo' in body && !('done' in body)) {
      const d = chk.decorate([{ ...item }])[0];
      if (d.tpl_photo === 'link') body.done = photos.proofOk('link', item.id, body.memo) ? 1 : 0;
    }
    const fields = []; const vals = [];
    for (const k of ['title', 'memo', 'done']) if (k in body) { fields.push(k + '=?'); vals.push(k === 'done' ? (body[k] ? 1 : 0) : body[k]); }
    if (!fields.length) return res.status(400).json({ error: 'no_changes' });
    fields.push("updated_at=datetime('now','localtime')");
    vals.push(req.params.id);
    db.prepare("UPDATE report_items SET " + fields.join(', ') + " WHERE id=?").run(...vals);
    res.json({ ok: true });
  });

  // 사진 올리기 — 본인 것, 오늘 것만. 오픈·마감 인증 줄은 올리면 완료, 나머지 줄은 보고 사진만 붙는다
  router.post('/items/:id/photo', (req, res) => {
    const item = db.prepare("SELECT * FROM report_items WHERE id=?").get(req.params.id);
    if (!item) return res.status(404).json({ error: 'not_found' });
    if (item.staff_id !== Number(req.rsess.staff_id)) return res.status(403).json({ error: 'forbidden' });
    const d = chk.decorate([{ ...item }])[0];
    // 어제 출근·마감 사진은 새벽 2시 전까지 받는다 (점수 규칙, points.js)
    const lateOk = ['open', 'close'].includes(d.tpl_photo || d.tpl_photo_opt) && points.lateOpen(item.item_date);
    if (item.item_date !== bizToday() && !lateOk) return res.status(403).json({ error: 'past_locked' });
    if (!DAILY.includes(item.period)) return res.status(400).json({ error: 'not_photo_item' });
    const kind = d.tpl_photo || d.tpl_photo_opt || 'etc';
    if (needOpenFirst(item, d)) return res.status(403).json({ error: 'open_first' });
    const r = photos.save({ ...d, tpl_photo: kind }, req.body);
    if (!r.ok) return res.status(r.code).json({ error: r.error });
    photoAlert(item.staff_id, item.title, kind === 'all');
    stock.onPhoto(item);
    forms.sync(item);   // 고장 사진을 올리면 점검표가 완료된다
    res.json(r);
  });
  // 사진 보기 — 본인, 대표·사장님, 그 직원을 맡은 매니저
  router.get('/photo/:id', (req, res) => {
    const p = photos.get(Number(req.params.id));
    if (!p) return res.status(404).end();
    if (p.staff_id !== Number(req.rsess.staff_id)) {
      const scope = staffScope(req);
      const owner = db.prepare("SELECT id, role, job FROM report_users WHERE id=?").get(p.staff_id);
      if ((!scope || !teamAllowed(scope, owner)) && !stock.canSeePhoto(req, p)) return res.status(403).end();
    }
    res.set('Cache-Control', 'private, max-age=86400');
    res.sendFile(photos.fileOf(p), (err) => { if (err && !res.headersSent) res.status(404).end(); });
  });

  function managesOwner(req, staffId) {
    const s = staffScope(req);
    return !!s && teamAllowed(s, db.prepare("SELECT id, role, job FROM report_users WHERE id=?").get(staffId));
  }
  // 매니저·총매니저: 맡은 사람들의 오늘 할 일 (체크리스트·지시) — 「직원」 탭
  //   매니저 = 자기 사업장 직원, 총매니저 = 두 사업장 직원 + 매니저
  const teamCheck = require('./teamcheck')(router, db, { bizToday, staffScope, teamAllowed, notify: opts.notify, chk });   // 매니저 ✓ 확인 (2026-12-25)
  router.get('/team/today', (req, res) => {
    const scope = staffScope(req);
    if (!scope || scope.all) return res.status(403).json({ error: 'manager_only' });
    const q = String(req.query.date || ''), date = /^\d{4}-\d{2}-\d{2}$/.test(q) && q < bizToday() ? q : bizToday();   // 지난 날짜도 본다 (teamcheck.js)
    const me = Number(req.rsess.staff_id);
    const staff = db.prepare("SELECT id, name, job, role FROM report_users WHERE is_active=1 AND role='staff' ORDER BY id").all()
      .filter(u => u.id !== me && teamAllowed(scope, u));
    if (date === bizToday()) ensureToday(staff.map(s => s.id), date);
    const byStaff = new Map(staff.map(s => [s.id, []]));
    for (const it of carryOver(staff.map(s => s.id), date)) byStaff.get(it.staff_id).push(it);
    if (staff.length) {
      const items = db.prepare("SELECT id, staff_id, item_date, title, memo, done, from_boss, tpl_key FROM report_items WHERE period IN ('today','tomorrow') AND item_date=? AND staff_id IN (" +
        staff.map(() => '?').join(',') + ") ORDER BY id").all(date, ...staff.map(s => s.id));
      for (const it of items) byStaff.get(it.staff_id).push(it);
    }
    res.json(staff.map(s => ({ staff_id: s.id, name: s.name, job: s.job || null, items: deco(byStaff.get(s.id)), checks: teamCheck.checksOf(s.id, date) })));
  });
  repeat = require('./repeat')(router, db, { bizToday, managesOwner });
  // 매니저·대표: 맡은 직원의 오늘 체크리스트·지시 보기 (직원 화면에서 지우기용)
  router.get('/staff/:id/today', (req, res) => {
    const scope = staffScope(req);
    const u = db.prepare("SELECT id, role, job FROM report_users WHERE id=?").get(Number(req.params.id));
    if (!scope || !u || !userAllowed(scope, u)) return res.status(403).json({ error: 'forbidden' });
    const rows = db.prepare("SELECT * FROM report_items WHERE staff_id=? AND item_date=? AND (tpl_key IS NOT NULL OR from_boss=1) ORDER BY id").all(u.id, bizToday());
    res.json(deco(rows));
  });

  router.delete('/items/:id', (req, res) => {
    const item = db.prepare("SELECT * FROM report_items WHERE id=?").get(req.params.id);
    if (!item) return res.status(404).json({ error: 'not_found' });
    // 매니저는 맡은 직원의 체크리스트·지시 줄을 지울 수 있다
    const mgrDel = !req.rsess.isBoss && item.staff_id !== Number(req.rsess.staff_id) && !!(item.tpl_key || item.from_boss) &&
      (() => { const s = staffScope(req); return !!s && userAllowed(s, db.prepare("SELECT id, role, job FROM report_users WHERE id=?").get(item.staff_id)); })();
    if (!req.rsess.isBoss && !mgrDel && item.staff_id !== Number(req.rsess.staff_id)) return res.status(403).json({ error: 'forbidden' });
    // 사장님 지시는 받은 직원이 지울 수 없다 (완료 체크는 가능)
    if (!req.rsess.isBoss && !mgrDel && item.from_boss) return res.status(403).json({ error: 'assigned_by_boss' });
    if (!req.rsess.isBoss && !mgrDel && item.tpl_key) return res.status(403).json({ error: 'checklist_locked' });
    if (!mgrDel && pastLocked(req, item.period, item.item_date)) return res.status(403).json({ error: 'past_locked' });
    if (item.tpl_key && String(item.tpl_key).startsWith('my|')) return res.status(403).json({ error: 'repeat_use_off' });   // 매일 반복은 '반복 끄기'로
    db.prepare("DELETE FROM report_items WHERE id=?").run(req.params.id);
    res.json({ ok: true });
  });

  // 본인 비밀번호 변경 (현재 비번 확인 후)
  router.post("/change-password", (req, res) => {
    if (req.rsess.isBoss && !req.rsess.admin) return res.status(403).json({ error: "boss_uses_env" });
    const { current, new_password } = req.body || {};
    if (!new_password || String(new_password).length < 4) return res.status(400).json({ error: "weak_password" });
    const u = db.prepare("SELECT id, pin_hash FROM report_users WHERE id=? AND is_active=1").get(req.rsess.staff_id);
    if (!u || !bcrypt.compareSync(current || "", u.pin_hash)) return res.status(401).json({ error: "bad_current" });
    db.prepare("UPDATE report_users SET pin_hash=? WHERE id=?").run(bcrypt.hashSync(String(new_password), 10), u.id);
    res.json({ ok: true });
  });

  // 사장님이 직원 비번 리셋
  router.post("/reset-password", (req, res) => {
    const scope = staffScope(req);
    if (!scope) return res.status(403).json({ error: "boss_only" });
    const { staff_id, new_password } = req.body || {};
    if (!staff_id) return res.status(400).json({ error: "staff_id_required" });
    if (!new_password || String(new_password).length < 4) return res.status(400).json({ error: "weak_password" });
    const u = db.prepare("SELECT id, role, job FROM report_users WHERE id=? AND is_active=1").get(staff_id);
    if (!u) return res.status(404).json({ error: "not_found" });
    if (u.role === 'boss') return res.status(403).json({ error: "boss_row" });
    if (!userAllowed(scope, u)) return res.status(403).json({ error: "not_your_staff" });
    db.prepare("UPDATE report_users SET pin_hash=? WHERE id=?").run(bcrypt.hashSync(String(new_password), 10), u.id);
    res.json({ ok: true });
  });

  forms = require('./forms')(router, db, { bizToday, chk, staffScope, managesOwner, photos });
  stock = require('./stock')(router, db, { bizToday, chk, staffScope, notify: opts.notify });
  // 일일보고 글마다 답글 — 대표 ↔ 글 쓴 매니저 (replies.js, 2026-12-16)
  const replies = require('./replies')(router, db, { notify: opts.notify, bossRowId, staffScope, translateAll, chk });
  const repPhotos = require('./repphotos')(router, db, { photos, chk, staffScope });   // 보고에 붙이는 사진 (2026-12-25)
  // 직원 일일보고 — 일반 직원이 「오늘」 화면에서 글로 보고 (staffdaily.js, 2026-12-16)
  require('./staffdaily')(router, db, { bizToday, chk, notify: opts.notify, bossRowId, staffScope, replies, repPhotos });
  // 알림함 — 보낸 폰 알림 목록 (notifs.js, 2026-12-16)
  require('./notifs')(router, db, { bossRowId });
  // 오늘 미팅 팝업 (meeting.js, 2026-12-18)
  require('./meeting')(router, db, { bizToday, translate: translateAll });
  // 매니저 일일 보고 (/daily)
  const daily = mountDailyReport(router, db, { bizToday, notify: opts.notify, bossRowId, chk, photos, clock: opts.clock, photoAlert, replies });
  require('./dailyextra')(router, db, { bizToday, chk, daily, photos, clock: opts.clock, photoAlert });   // 부가세·직원 근태·추가 근무
  // 총괄 일일보고 — 총매니저가 대표에게 (gmdaily.js, 2026-12-08)
  const gmDaily = require('./gmdaily')(router, db, { bizToday, chk, checkedOf: daily.checkedOf, replies, notify: opts.notify, bossRowId, repPhotos });
  // 매니저 일일보고 최근 목록 — 대표 한눈에 (dailyrecent.js, 2026-12-09)
  require('./dailyrecent')(router, db, { bizToday, checkedOf: daily.checkedOf, replies });
  // 종합 → 직원 한 사람이 한 모든 것 (staffall.js, 2026-12-24) — 표가 다 만들어진 뒤에 요청 때 읽는다
  require('./staffall')(router, db, { deco, replies, seesStaff });
  // 주간 KPI (월요일 목표·과제 3개 → 대표 승인, 토요일 결산)
  mountHR(router, db, { bizToday, notify: opts.notify, bossRowId, staffScope, userAllowed, chk });
  // 월간 KPI (사업장별 KPI 8개 — 목표·실적 → 달성률·상태)
  // 직원 '오늘 숫자' → 월간 KPI 자동 계산
  const kpiIn = mountKpiInput(router, db, { bizToday, chk, staffScope });
  const monthKpi = mountMonthKpi(router, db, { bizToday, daily, chk, kpiIn });
  // 주간 KPI — 월간과 같은 항목 (목표·실적·달성률) + 핵심 과제·결산·대표 승인
  mountWeekly(router, db, { bizToday, notify: opts.notify, bossRowId, chk, daily, monthKpi });
  // 연간 KPI — 월간 KPI를 1년치로 모음 (연간 목표·누적 실적·월별)
  mountYearKpi(router, db, { bizToday, daily, monthKpi });
  // 💡 마케팅 아이디어 · 총매니저 매달 새 수익사업 (2026-12-07)
  require('./ideas')(router, db, { bizToday, staffScope, chk, notify: opts.notify, bossRowId, replies });
  // 매니저 KPI 점수 (가중치 100점·등급·인센티브) + 대표 체크 7개
  const mgrScore = mountMgrScore(router, db, { bizToday, daily, notify: opts.notify, bossRowId, monthKpi });
  // 트레이너 KPI — 트레이너 본인 입력, 대표·총매니저·피트니스 매니저 보기
  const trainerKpi = mountTrainerKpi(router, db, { bizToday, chk, daily });
  // 팀 코칭 — 매니저가 팀원 면담·칭찬·피드백·성장 목표 기록
  mountCoach(router, db, { bizToday, chk });
  // KPI·일일보고 추가 항목 수정·삭제 — 대표 추가 항목을 매니저가 고치면 대표 승인 (kpireq.js, 2026-12-18)
  require('./kpireq')(router, db, { bizToday, whoSees: daily.whoSees, notify: opts.notify, bossRowId });
  // 📥 업무함 — 기존 데이터에서 업무 자동 생성 (workbox.js, 2026-12-19). server.js 5분 cron 이 router.workbox.tick 을 부른다
  router.workbox = require('./workbox')(router, db, { bizToday, chk, staffScope, notify: opts.notify, bossRowId, clock: opts.wbClock, ext: opts.workboxExt || {} });
  // 대표 리마인드 09:40 / 21:30 (server.js 가 cron 으로 부른다)
  // 직무가 있는 직원 전원의 오늘 체크리스트를 미리 만든다 (앱을 안 열어도 대표 화면에 보이게)
  router.ensureAll = (date) => {
    const ids = db.prepare("SELECT id FROM report_users WHERE is_active=1 AND role='staff' AND job IS NOT NULL").all().map(r => r.id);
    ensureToday(ids, date);
    return ids.length;
  };
  // 대회·대관 날 켜기 — 그 줄이 있는 직원 본인이 누른다
  router.get('/eventday', (req, res) => {
    const j = chk.job(db.prepare("SELECT job FROM report_users WHERE id=?").get(Number(req.rsess.staff_id))?.job);
    if (!j || !chk.hasEventTasks(j.key, bizToday())) return res.json({ show: false });
    res.json({ show: true, on: chk.isEventDay(j.site, bizToday()) });
  });
  router.post('/eventday', (req, res) => {
    const j = chk.job(db.prepare("SELECT job FROM report_users WHERE id=? AND is_active=1").get(Number(req.rsess.staff_id))?.job);
    if (!j || !chk.hasEventTasks(j.key, bizToday())) return res.status(403).json({ error: 'forbidden' });
    chk.setEventDay(j.site, bizToday(), !!(req.body || {}).on, req.rsess.name);
    res.json({ ok: true, on: chk.isEventDay(j.site, bizToday()) });
  });
  // 🏅 업무보고 점수·불시 점검·이달의 사원 (points.js). server.js 5분 cron 이 router.points.tick 을 부른다
  points = router.points = require('./points')(router, db, { chk, staffScope, userAllowed, notify: opts.notify, bossRowId, now: opts.ptsNow || stamp, photoDir: photos.dir, random: opts.random });
  // 🎤 음성 지시 — 대표가 말하면 번역해서 직원에게 (voice.js)
  require('./voice')(router, db, { chk, bizToday, translate: translateAll, notify: opts.notify });
  router.reminders = createReminders(db, { bizToday, notify: opts.notify, bossRowId, chk, daily, mscore: mgrScore.view, gmDaily });

  return router;
};
