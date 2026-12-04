// 나의 비서 — 대표 개인용. "직원들이 일하고 싶은, 배움이 있는 회사"를 만들기 위해 대표가 할 일을 챙긴다.
// (예전 '나의 가계부' 자리. 주소 /money/ · PIN 로그인 · 홈화면 앱은 그대로 쓴다)
//  - 계획(plan): 매일·매주·매월·분기·처음 한 번 할 일. 기간마다 완료 체크(done)
//  - 내 할 일(task): 그때그때 적는 일
//  - 직원 노트(note): 1:1 면담·칭찬·성장 목표·배운 것 — 직원 명단은 업무보고 앱(staff-manager)에서 읽기만 한다
//  - 배움 기록(learn): 교육·공부 모임
const express = require('express');
const Database = require('better-sqlite3');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');

const PORT = Number(process.env.PORT) || 6070;
const COOKIE_PATH = process.env.COOKIE_PATH || '/';
const SECURE = process.env.SECURE_COOKIE === '1';
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const STAFF_DB = process.env.STAFF_DB || path.join(__dirname, '..', 'staff-manager', 'staff.db');
const TZ = 'Asia/Ulaanbaatar';
const COOKIE = 'money_s';
const SESSION_DAYS = 180;

fs.mkdirSync(DATA_DIR, { recursive: true });
const secretFile = path.join(DATA_DIR, '.secret');
if (!fs.existsSync(secretFile)) fs.writeFileSync(secretFile, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
const SECRET = fs.readFileSync(secretFile, 'utf8').trim();

const db = new Database(path.join(DATA_DIR, 'ledger.db'));
db.pragma('journal_mode = WAL');
db.exec(`
DROP TABLE IF EXISTS entry;
CREATE TABLE IF NOT EXISTS setting (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS plan (
  id INTEGER PRIMARY KEY,
  freq TEXT NOT NULL CHECK (freq IN ('daily','weekly','monthly','quarterly','once')),
  wday INTEGER,                 -- 매주 할 일의 권장 요일 (1=월 … 6=토), 없으면 아무 날
  title TEXT NOT NULL,
  why TEXT NOT NULL DEFAULT '',
  how TEXT NOT NULL DEFAULT '',
  sort INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  ts INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS done (
  id INTEGER PRIMARY KEY,
  plan_id INTEGER NOT NULL,
  period TEXT NOT NULL,         -- 2026-11-30 / W2026-11-30(그 주 월요일) / 2026-11 / 2026-Q4 / once
  memo TEXT NOT NULL DEFAULT '',
  ts INTEGER NOT NULL,
  UNIQUE (plan_id, period)
);
CREATE TABLE IF NOT EXISTS task (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  due TEXT,
  done INTEGER NOT NULL DEFAULT 0,
  done_at TEXT,
  memo TEXT NOT NULL DEFAULT '',
  ts INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS note (
  id INTEGER PRIMARY KEY,
  person TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('1on1','praise','goal','learn','memo')),
  date TEXT NOT NULL,
  text TEXT NOT NULL,
  ts INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_note_person ON note(person, date);
CREATE TABLE IF NOT EXISTS learn (
  id INTEGER PRIMARY KEY,
  date TEXT NOT NULL,
  topic TEXT NOT NULL,
  teacher TEXT NOT NULL DEFAULT '',
  people INTEGER,
  memo TEXT NOT NULL DEFAULT '',
  ts INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS mygoal (           -- 나의 성장 목표
  id INTEGER PRIMARY KEY,
  text TEXT NOT NULL,
  due TEXT,
  done INTEGER NOT NULL DEFAULT 0,
  done_at TEXT,
  ts INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS reflect (          -- 주간 회고 (W + 그 주 월요일)
  week TEXT PRIMARY KEY,
  good TEXT NOT NULL DEFAULT '',
  learned TEXT NOT NULL DEFAULT '',
  next TEXT NOT NULL DEFAULT '',
  ts INTEGER NOT NULL
);
`);

const getSetting = k => { const r = db.prepare('SELECT value FROM setting WHERE key = ?').get(k); return r ? r.value : null; };
const setSetting = (k, v) => db.prepare('INSERT INTO setting(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(k, String(v));

// ---- 처음 한 번: 대표가 할 일 추천 목록을 넣어 둔다 (지우거나 고칠 수 있다) ----
const SEED = require('./seed');
if (!getSetting('seeded')) {
  const ins = db.prepare('INSERT INTO plan (freq, wday, title, why, how, sort, ts) VALUES (?,?,?,?,?,?,?)');
  db.transaction(() => { SEED.forEach((p, i) => ins.run(p.freq, p.wday || null, p.title, p.why || '', p.how || '', i, Date.now())); })();
  setSetting('seeded', '1');
}
if (!getSetting('learn_target')) setSetting('learn_target', '4');
// 2026-11-30 (2판): 대표는 매니저를 챙기고, 매니저가 팀원을 챙기는 구조로. 이미 들어간 목록을 한 번만 고친다.
if (getSetting('seed_v') !== '2') {
  const upd = db.prepare('UPDATE plan SET title=?, why=?, how=? WHERE title=?');
  const has = db.prepare('SELECT 1 FROM plan WHERE title=?');
  const ins = db.prepare('INSERT INTO plan (freq, wday, title, why, how, sort, ts) VALUES (?,?,?,?,?,?,?)');
  db.transaction(() => {
    for (const p of SEED.filter(p => p.was)) upd.run(p.title, p.why, p.how, p.was);
    let sort = (db.prepare('SELECT MAX(sort) m FROM plan').get().m || 0) + 1;
    for (const p of SEED.filter(p => p.v2 && !p.was)) if (!has.get(p.title)) ins.run(p.freq, p.wday || null, p.title, p.why, p.how, sort++, Date.now());
  })();
  setSetting('seed_v', '2');
}

// ---- 로그인 (가계부 때와 같다) ----
function hashPin(pin) {
  const salt = crypto.randomBytes(16).toString('hex');
  return salt + ':' + crypto.scryptSync(pin, salt, 32).toString('hex');
}
function checkPin(pin) {
  const h = getSetting('pin_hash');
  if (!h || typeof pin !== 'string') return false;
  const [salt, hex] = h.split(':');
  return crypto.timingSafeEqual(crypto.scryptSync(pin, salt, 32), Buffer.from(hex, 'hex'));
}
if (!getSetting('pin_hash')) {
  const p = process.env.INITIAL_PIN;
  if (!/^\d{4,6}$/.test(p || '')) { console.error('첫 실행에는 INITIAL_PIN(숫자 4~6자리)이 필요합니다'); process.exit(1); }
  setSetting('pin_hash', hashPin(p));
  setSetting('sess_ver', '1');
}
const sign = s => crypto.createHmac('sha256', SECRET).update(s).digest('base64url');
function makeToken() {
  const p = `${Date.now() + SESSION_DAYS * 864e5}.${getSetting('sess_ver') || '1'}`;
  return p + '.' + sign(p);
}
function validToken(t) {
  if (!t) return false;
  const i = t.lastIndexOf('.');
  if (i < 0) return false;
  const p = t.slice(0, i), s = Buffer.from(t.slice(i + 1)), e = Buffer.from(sign(p));
  if (s.length !== e.length || !crypto.timingSafeEqual(s, e)) return false;
  const [exp, ver] = p.split('.');
  return Number(exp) > Date.now() && ver === (getSetting('sess_ver') || '1');
}
function readCookie(req, name) {
  const m = (req.headers.cookie || '').split(/;\s*/).find(c => c.startsWith(name + '='));
  return m ? decodeURIComponent(m.slice(name.length + 1)) : null;
}
function setSession(res) {
  res.cookie(COOKIE, makeToken(), { httpOnly: true, sameSite: 'lax', secure: SECURE, path: COOKIE_PATH, maxAge: SESSION_DAYS * 864e5 });
}
const fails = new Map();
function tooMany(ip) {
  const f = fails.get(ip);
  if (!f) return false;
  if (Date.now() > f.until) { fails.delete(ip); return false; }
  return f.n >= 5;
}
function addFail(ip) {
  const f = fails.get(ip);
  if (!f || Date.now() > f.until) fails.set(ip, { n: 1, until: Date.now() + 10 * 60e3 });
  else f.n++;
}

// ---- 날짜 (몽골 시간) ----
const FMT = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const todayStr = () => process.env.TODAY || FMT.format(new Date());
const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !isNaN(new Date(s + 'T00:00:00Z'));
function dowOf(d) { return new Date(d + 'T00:00:00Z').getUTCDay(); }       // 0=일
function addDays(d, n) { const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); }
function mondayOf(d) { const w = dowOf(d); return addDays(d, w === 0 ? -6 : 1 - w); }
function daysBetween(a, b) { return Math.round((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 864e5); }
function periodOf(freq, d) {
  if (freq === 'daily') return d;
  if (freq === 'weekly') return 'W' + mondayOf(d);
  if (freq === 'monthly') return d.slice(0, 7);
  if (freq === 'quarterly') return `${d.slice(0, 4)}-Q${Math.floor((Number(d.slice(5, 7)) - 1) / 3) + 1}`;
  return 'once';
}

// ---- 업무보고 앱 데이터 (읽기만) ----
// 대표는 매니저만 직접 챙기고, 매니저는 업무보고 앱 「팀」 탭에서 팀원을 챙긴다.
const STAFF_DIR = path.dirname(STAFF_DB);
let JOBS = null;
function jobOf(k) {
  if (!JOBS) { try { JOBS = new Map(JSON.parse(fs.readFileSync(path.join(STAFF_DIR, 'jobs.json'), 'utf8')).jobs.map(j => [j.key, j])); } catch (e) { JOBS = new Map(); } }
  return JOBS.get(k) || null;
}
function teamOf(coach, users) {   // staff-manager/coach.js 와 같은 규칙
  const cj = jobOf(coach.job);
  if (!cj) return [];
  const others = users.filter(u => u.id !== coach.id);
  if (cj.role === '매니저') return others.filter(u => { const j = jobOf(u.job); return j && j.site === cj.site && j.role !== '매니저' && j.role !== '총매니저'; });
  if (cj.role === '총매니저') {
    const mgrSites = new Set(users.map(u => jobOf(u.job)).filter(j => j && j.role === '매니저').map(j => j.site));
    return others.filter(u => { const j = jobOf(u.job); return j && j.role !== '총매니저' && (j.role === '매니저' || !mgrSites.has(j.site)); });
  }
  return [];
}
function withStaff(fn, fallback) {
  try {
    const s = new Database(STAFF_DB, { readonly: true, fileMustExist: true });
    try { return fn(s); } finally { s.close(); }
  } catch (e) { return fallback; }
}
const hasTable = (s, n) => !!s.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(n);
const pct = (d, t) => t ? Math.round(d / t * 100) : null;
const SITE_LABEL = { '센터': '하와이클럽', '피트니스': '하와이피트니스', '전체': '전체' };

// 오늘 직원 지시 + 대표가 확인할 것 (업무보고 앱에서 읽기만)
//   brief  : 09:40 자동 매니저 지시 한국어본 (report_brief)
//   orders : 오늘 날짜 📌 대표 지시와 완료 여부, open: 지난 날짜 안 끝낸 지시 수(사람별)
//   checks : 제출된 KPI 점수표(대표 확인 전), 결정 필요 항목, 주간 KPI 승인 대기, 어제 일일보고 대표 확인 전
function prevBiz(d) {
  const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() - 1);
  if (t.getUTCDay() === 0) t.setUTCDate(t.getUTCDate() - 1);
  return t.toISOString().slice(0, 10);
}
const ROLE_KO = { center: '센터 매니저', fitness: '피트니스 매니저', gm: '총괄 매니저' };
function bossDesk(d = todayStr()) {
  return withStaff(s => {
    const out = { brief: null, orders: [], open: [], checks: [] };
    if (hasTable(s, 'report_brief')) out.brief = s.prepare('SELECT text FROM report_brief WHERE rdate=?').get(d)?.text || null;
    const cols = hasTable(s, 'report_items') ? s.prepare('PRAGMA table_info(report_items)').all().map(c => c.name) : [];
    if (cols.includes('from_boss')) try {
      out.orders = s.prepare(`SELECT i.id, u.name, i.title, i.done FROM report_items i JOIN report_users u ON u.id=i.staff_id
        WHERE i.from_boss=1 AND i.item_date=? ORDER BY i.done, u.name, i.id`).all(d).map(r => ({ ...r, done: !!r.done }));
      out.open = s.prepare(`SELECT u.name, COUNT(*) n FROM report_items i JOIN report_users u ON u.id=i.staff_id
        WHERE i.from_boss=1 AND i.done=0 AND i.item_date<? AND u.is_active=1 GROUP BY u.id ORDER BY n DESC`).all(d);
    } catch (e) { /* 표 모양이 다르면 그 칸만 건너뛴다 */ }
    if (hasTable(s, 'report_mscore_meta')) try {
      for (const r of s.prepare('SELECT role, month FROM report_mscore_meta WHERE submitted_at IS NOT NULL AND boss_ok=0 ORDER BY month').all())
        out.checks.push(`📊 ${ROLE_KO[r.role] || r.role} ${r.month} KPI 점수표 제출됨 — 확인·코멘트`);
    } catch (e) { /* 표 모양이 다르면 그 칸만 건너뛴다 */ }
    if (hasTable(s, 'report_daily')) try {
      const y = prevBiz(d);
      for (const r of s.prepare("SELECT site, rdate, decision, boss_ok FROM report_daily WHERE rdate IN (?,?) ORDER BY rdate, site").all(y, d)) {
        if (r.decision && String(r.decision).trim() && !r.boss_ok) out.checks.push(`👉 ${SITE_LABEL[r.site] || r.site} ${r.rdate.slice(5)} 결정 필요: ${String(r.decision).trim().slice(0, 80)}`);
        else if (r.rdate === y && !r.boss_ok) out.checks.push(`📝 ${SITE_LABEL[r.site] || r.site} 어제 일일보고 — 대표 확인 안 함`);
      }
    } catch (e) { /* 표 모양이 다르면 그 칸만 건너뛴다 */ }
    if (hasTable(s, 'report_weekly')) try {
      for (const r of s.prepare('SELECT site FROM report_weekly WHERE week_start=? AND boss_ok=0').all(mondayOf(d)))
        out.checks.push(`📈 ${SITE_LABEL[r.site] || r.site} 이번 주 KPI·과제 3개 — 승인 대기`);
    } catch (e) { /* 표 모양이 다르면 그 칸만 건너뛴다 */ }
    return out;
  }, { brief: null, orders: [], open: [], checks: [] });
}

// 매니저 점검표 — 지난 7일(오늘 제외) 기준
function managerCards(t = todayStr()) {
  return withStaff(s => {
    const users = s.prepare("SELECT id, name, job FROM report_users WHERE is_active=1 AND role='staff' AND job IS NOT NULL ORDER BY id").all();
    const from = addDays(t, -7), to = addDays(t, -1), m30 = addDays(t, -30);
    const ck = s.prepare('SELECT COUNT(*) total, COALESCE(SUM(done),0) done FROM report_items WHERE staff_id=? AND tpl_key IS NOT NULL AND item_date BETWEEN ? AND ?');
    const coach = hasTable(s, 'report_coach');
    const lastC = coach ? s.prepare('SELECT MAX(cdate) d FROM report_coach WHERE coach_id=? AND staff_id=? AND kind=?') : null;
    const goalC = coach ? s.prepare("SELECT text FROM report_coach WHERE coach_id=? AND staff_id=? AND kind='goal' ORDER BY cdate DESC, id DESC LIMIT 1") : null;
    const cntC = coach ? s.prepare('SELECT kind, COUNT(*) n FROM report_coach WHERE coach_id=? AND cdate>=? GROUP BY kind') : null;
    const daily = hasTable(s, 'report_daily');
    const myLast = db.prepare("SELECT MAX(date) d FROM note WHERE person=? AND kind=?");
    const myGoal = db.prepare("SELECT text FROM note WHERE person=? AND kind='goal' ORDER BY date DESC, id DESC LIMIT 1");
    return users.filter(u => { const j = jobOf(u.job); return j && (j.role === '매니저' || j.role === '총매니저'); }).map(u => {
      const j = jobOf(u.job), gm = j.role === '총매니저';
      const own = ck.get(u.id, from, to);
      let tT = 0, tD = 0;
      const team = teamOf(u, users).map(m => {
        const c = ck.get(m.id, from, to); tT += c.total; tD += c.done;
        const o = coach ? lastC.get(u.id, m.id, '1on1').d : null, p = coach ? lastC.get(u.id, m.id, 'praise').d : null;
        return { name: m.name, job: m.job, check: pct(c.done, c.total), days1on1: o ? daysBetween(o, t) : null, daysPraise: p ? daysBetween(p, t) : null, goal: coach ? (goalC.get(u.id, m.id) || {}).text || null : null };
      });
      // 일일보고: 사업장 매니저 = 7일 중 쓴 날, 총매니저 = 올라온 보고 중 코멘트 단 것
      let report = null;
      if (daily) {
        if (gm) { const r = s.prepare("SELECT COUNT(*) n, SUM(CASE WHEN TRIM(COALESCE(gm_comment,''))<>'' THEN 1 ELSE 0 END) c FROM report_daily WHERE rdate BETWEEN ? AND ?").get(from, to); report = { kind: 'gm', done: r.c || 0, total: r.n }; }
        else report = { kind: 'site', done: s.prepare('SELECT COUNT(*) n FROM report_daily WHERE site=? AND rdate BETWEEN ? AND ?').get(j.site, from, to).n, total: 7 };
      }
      const cc = {}; if (coach) for (const r of cntC.all(u.id, m30)) cc[r.kind] = r.n;
      const o = myLast.get(u.name, '1on1').d, p = myLast.get(u.name, 'praise').d;
      const card = { name: u.name, job: u.job, site: j.site, siteLabel: SITE_LABEL[j.site] || j.site, gm,
        report, own: pct(own.done, own.total), teamCheck: pct(tD, tT), team,
        coaching: { size: team.length, met30: team.filter(m => m.days1on1 != null && m.days1on1 < 30).length, praise30: cc.praise || 0, feedback30: cc.feedback || 0, goals: team.filter(m => m.goal).length },
        mine: { days1on1: o ? daysBetween(o, t) : null, daysPraise: p ? daysBetween(p, t) : null, goal: (myGoal.get(u.name) || {}).text || null } };
      card.alerts = cardAlerts(card);
      return card;
    });
  }, []);
}
function cardAlerts(c) {
  const a = [];
  if (c.mine.days1on1 == null || c.mine.days1on1 >= 14) a.push(c.mine.days1on1 == null ? '나와 1:1 기록 없음' : `나와 1:1 ${c.mine.days1on1}일 전`);
  if (c.report && c.report.kind === 'site' && c.report.done < 5) a.push(`일일보고 ${c.report.done}/7일`);
  if (c.report && c.report.kind === 'gm' && c.report.total && c.report.done < c.report.total) a.push(`일일보고 코멘트 ${c.report.done}/${c.report.total}`);
  if (c.own != null && c.own < 80) a.push(`본인 체크리스트 ${c.own}%`);
  if (c.teamCheck != null && c.teamCheck < 80) a.push(`팀 체크리스트 ${c.teamCheck}%`);
  const miss = c.team.filter(m => m.days1on1 == null || m.days1on1 >= 30).map(m => m.name);
  if (miss.length) a.push(`팀원 면담 안 함: ${miss.join(', ')}`);
  if (c.coaching.size && !c.coaching.praise30) a.push('30일간 팀원 칭찬 기록 없음');
  return a;
}

// 회사 숫자 — 이번 달(오늘까지) vs 지난달 같은 기간
function company(t = todayStr()) {
  return withStaff(s => {
    if (!hasTable(s, 'report_daily')) return null;
    const m = t.slice(0, 7), day = t.slice(8, 10);
    const [y, mo] = m.split('-').map(Number);
    const pm = new Date(Date.UTC(y, mo - 2, 1)).toISOString().slice(0, 7);
    const q = s.prepare("SELECT COUNT(*) days, COALESCE(SUM(COALESCE(cash,0)+COALESCE(card,0)+COALESCE(transfer,0)),0) sales, COALESCE(SUM(new_members),0) nw, COALESCE(SUM(complaints),0) cp FROM report_daily WHERE site=? AND rdate BETWEEN ? AND ?");
    const sites = ['센터', '피트니스'].map(site => {
      const now = q.get(site, m + '-01', t), prev = q.get(site, pm + '-01', pm + '-' + day);
      return { site, label: SITE_LABEL[site], sales: now.sales, prevSales: prev.sales, change: prev.sales ? Math.round((now.sales - prev.sales) / prev.sales * 1000) / 10 : null,
        days: now.days, newMembers: now.nw, complaints: now.cp };
    });
    const from = addDays(t, -7), to = addDays(t, -1);
    const all = s.prepare("SELECT COUNT(*) total, COALESCE(SUM(i.done),0) done FROM report_items i JOIN report_users u ON u.id=i.staff_id WHERE u.is_active=1 AND u.role='staff' AND i.tpl_key IS NOT NULL AND i.item_date BETWEEN ? AND ?").get(from, to);
    const coach = hasTable(s, 'report_coach') ? s.prepare("SELECT kind, COUNT(*) n FROM report_coach WHERE cdate BETWEEN ? AND ? GROUP BY kind").all(m + '-01', t) : [];
    const cc = Object.fromEntries(coach.map(r => [r.kind, r.n]));
    const staffN = s.prepare("SELECT COUNT(*) n FROM report_users WHERE is_active=1 AND role='staff'").get().n;
    return { month: m, prevMonth: pm, sites, checklist7: pct(all.done, all.total), staff: staffN,
      coaching: { '1on1': cc['1on1'] || 0, praise: cc.praise || 0, feedback: cc.feedback || 0, goal: cc.goal || 0 },
      learn: db.prepare('SELECT COUNT(*) n, COALESCE(SUM(people),0) p FROM learn WHERE date LIKE ?').get(m + '-%') };
  }, null);
}

function staffList() {
  return withStaff(s => s.prepare("SELECT name, job FROM report_users WHERE is_active=1 AND role='staff' ORDER BY id").all()
    .filter(r => { const j = jobOf(r.job); return j && (j.role === '매니저' || j.role === '총매니저'); })
    .map(r => ({ name: r.name, job: r.job || '' })), []);
}
// 매니저 + 노트에만 있는 사람(그 밖의 기록)
function people() {
  const list = staffList();
  const names = new Set(list.map(p => p.name));
  for (const r of db.prepare('SELECT DISTINCT person FROM note').all()) if (!names.has(r.person)) list.push({ name: r.person, job: '', gone: true });
  const last = db.prepare('SELECT MAX(date) d FROM note WHERE person=? AND kind=?');
  const goal = db.prepare("SELECT text, date FROM note WHERE person=? AND kind='goal' ORDER BY date DESC, id DESC LIMIT 1");
  const cnt = db.prepare('SELECT COUNT(*) n FROM note WHERE person=?');
  const t = todayStr();
  return list.map(p => {
    const o = last.get(p.name, '1on1').d, pr = last.get(p.name, 'praise').d;
    return { ...p, last1on1: o || null, days1on1: o ? daysBetween(o, t) : null, lastPraise: pr || null, daysPraise: pr ? daysBetween(pr, t) : null,
      goal: goal.get(p.name) || null, notes: cnt.get(p.name).n };
  });
}

const app = express();
app.set('trust proxy', 'loopback');
app.disable('x-powered-by');
app.use(express.json({ limit: '64kb' }));
app.use((req, res, next) => { res.set('X-Content-Type-Options', 'nosniff'); res.set('Referrer-Policy', 'same-origin'); next(); });

app.post('/api/login', (req, res) => {
  const ip = req.ip;
  if (tooMany(ip)) return res.status(429).json({ error: 'PIN을 여러 번 틀렸어요. 10분 뒤에 다시 해 주세요.' });
  if (!checkPin(String(req.body && req.body.pin || ''))) { addFail(ip); return res.status(401).json({ error: 'PIN이 맞지 않아요.' }); }
  fails.delete(ip);
  setSession(res);
  res.json({ ok: true });
});
app.post('/api/logout', (req, res) => { res.clearCookie(COOKIE, { path: COOKIE_PATH }); res.json({ ok: true }); });
app.use('/api', (req, res, next) => {
  if (!validToken(readCookie(req, COOKIE))) return res.status(401).json({ error: '로그인이 필요해요.' });
  next();
});
app.get('/api/me', (req, res) => res.json({ ok: true }));

const txt = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
const bad = (res, msg) => res.status(400).json({ error: msg });
const FREQS = ['daily', 'weekly', 'monthly', 'quarterly', 'once'];
const KINDS = ['1on1', 'praise', 'goal', 'learn', 'memo'];

// ---- 오늘 화면 ----
app.get('/api/today', (req, res) => {
  const d = isDate(req.query.date) ? req.query.date : todayStr();
  const plans = db.prepare('SELECT * FROM plan WHERE active=1 ORDER BY sort, id').all();
  const doneQ = db.prepare('SELECT memo, ts FROM done WHERE plan_id=? AND period=?');
  const wd = dowOf(d);
  const out = plans.map(p => {
    const period = periodOf(p.freq, d);
    const dn = doneQ.get(p.id, period);
    // 매주 할 일: 권장 요일이 지났는데 안 했으면 '밀림'
    const late = p.freq === 'weekly' && !dn && p.wday && wd !== 0 && wd > p.wday;
    const todayPick = p.freq === 'weekly' && p.wday === wd;
    return { id: p.id, freq: p.freq, wday: p.wday, title: p.title, why: p.why, how: p.how, period, done: !!dn, memo: dn ? dn.memo : '', late, todayPick };
  });
  const tasks = db.prepare("SELECT * FROM task WHERE done=0 OR done_at=? ORDER BY done, (due IS NULL), due, id").all(d)
    .map(t => ({ ...t, overdue: !t.done && t.due && t.due < d }));
  // 대표가 직접 챙기는 건 매니저 — 2주 넘게 1:1 안 했으면 알림
  const ppl = people().filter(p => !p.gone);
  const no1on1 = ppl.filter(p => p.days1on1 == null || p.days1on1 >= 14).map(p => ({ name: p.name, job: p.job, days: p.days1on1 }));
  const mgr = managerCards(d).map(c => ({ name: c.name, alerts: c.alerts.filter(a => !a.startsWith('나와 1:1')) })).filter(c => c.alerts.length);
  const month = d.slice(0, 7);
  const learnMonth = db.prepare('SELECT COUNT(*) n FROM learn WHERE date LIKE ?').get(month + '-%').n;
  const goals = db.prepare('SELECT COUNT(*) n FROM mygoal WHERE done=0').get().n;
  const reflected = !!db.prepare('SELECT 1 FROM reflect WHERE week=?').get('W' + mondayOf(d));
  res.json({ date: d, wday: wd, plans: out, tasks, no1on1, managers: mgr, me: { goals, reflected }, desk: bossDesk(d),
    learn: { month, count: learnMonth, target: Number(getSetting('learn_target')) || 4 } });
});

// 계획 완료 체크 (그 기간에 한 번)
app.post('/api/plans/:id/done', (req, res) => {
  const p = db.prepare('SELECT * FROM plan WHERE id=?').get(Number(req.params.id));
  if (!p) return res.status(404).json({ error: '없는 항목이에요.' });
  const d = isDate(req.body && req.body.date) ? req.body.date : todayStr();
  const period = periodOf(p.freq, d);
  db.prepare('INSERT INTO done (plan_id, period, memo, ts) VALUES (?,?,?,?) ON CONFLICT(plan_id, period) DO UPDATE SET memo=excluded.memo, ts=excluded.ts')
    .run(p.id, period, txt(req.body && req.body.memo, 500), Date.now());
  res.json({ ok: true, period });
});
app.delete('/api/plans/:id/done', (req, res) => {
  const p = db.prepare('SELECT * FROM plan WHERE id=?').get(Number(req.params.id));
  if (!p) return res.status(404).json({ error: '없는 항목이에요.' });
  const d = isDate(req.query.date) ? req.query.date : todayStr();
  db.prepare('DELETE FROM done WHERE plan_id=? AND period=?').run(p.id, periodOf(p.freq, d));
  res.json({ ok: true });
});

// 계획 목록·편집
app.get('/api/plans', (req, res) => {
  const t = todayStr();
  const rows = db.prepare('SELECT * FROM plan ORDER BY active DESC, sort, id').all();
  const cnt = db.prepare('SELECT COUNT(*) n FROM done WHERE plan_id=?');
  const dn = db.prepare('SELECT 1 FROM done WHERE plan_id=? AND period=?');
  res.json(rows.map(p => ({ ...p, times: cnt.get(p.id).n, doneNow: !!dn.get(p.id, periodOf(p.freq, t)) })));
});
function planBody(b) {
  const freq = b.freq, wday = b.wday === '' || b.wday == null ? null : Number(b.wday);
  if (!FREQS.includes(freq)) return { error: '얼마나 자주 할지 골라 주세요.' };
  if (wday != null && !(wday >= 1 && wday <= 6)) return { error: '요일을 확인해 주세요.' };
  const title = txt(b.title, 120);
  if (!title) return { error: '할 일을 적어 주세요.' };
  return { freq, wday: freq === 'weekly' ? wday : null, title, why: txt(b.why, 400), how: txt(b.how, 600) };
}
app.post('/api/plans', (req, res) => {
  const v = planBody(req.body || {});
  if (v.error) return bad(res, v.error);
  const sort = (db.prepare('SELECT MAX(sort) m FROM plan').get().m || 0) + 1;
  const r = db.prepare('INSERT INTO plan (freq, wday, title, why, how, sort, ts) VALUES (?,?,?,?,?,?,?)').run(v.freq, v.wday, v.title, v.why, v.how, sort, Date.now());
  res.json({ ok: true, id: r.lastInsertRowid });
});
app.put('/api/plans/:id', (req, res) => {
  const b = req.body || {};
  const p = db.prepare('SELECT * FROM plan WHERE id=?').get(Number(req.params.id));
  if (!p) return res.status(404).json({ error: '없는 항목이에요.' });
  const v = planBody({ ...p, ...b });
  if (v.error) return bad(res, v.error);
  const active = 'active' in b ? (b.active ? 1 : 0) : p.active;
  db.prepare('UPDATE plan SET freq=?, wday=?, title=?, why=?, how=?, active=? WHERE id=?').run(v.freq, v.wday, v.title, v.why, v.how, active, p.id);
  res.json({ ok: true });
});
app.delete('/api/plans/:id', (req, res) => {
  const id = Number(req.params.id);
  db.transaction(() => { db.prepare('DELETE FROM done WHERE plan_id=?').run(id); db.prepare('DELETE FROM plan WHERE id=?').run(id); })();
  res.json({ ok: true });
});

// ---- 내 할 일 ----
app.get('/api/tasks', (req, res) => res.json(db.prepare('SELECT * FROM task ORDER BY done, (due IS NULL), due, id DESC LIMIT 300').all()));
app.post('/api/tasks', (req, res) => {
  const b = req.body || {};
  const title = txt(b.title, 160);
  if (!title) return bad(res, '할 일을 적어 주세요.');
  const due = b.due ? (isDate(b.due) ? b.due : null) : null;
  if (b.due && !due) return bad(res, '날짜를 확인해 주세요.');
  const r = db.prepare('INSERT INTO task (title, due, memo, ts) VALUES (?,?,?,?)').run(title, due, txt(b.memo, 500), Date.now());
  res.json({ ok: true, id: r.lastInsertRowid });
});
app.patch('/api/tasks/:id', (req, res) => {
  const b = req.body || {};
  const t = db.prepare('SELECT * FROM task WHERE id=?').get(Number(req.params.id));
  if (!t) return res.status(404).json({ error: '없는 할 일이에요.' });
  const f = [], v = [];
  if ('done' in b) { f.push('done=?', 'done_at=?'); v.push(b.done ? 1 : 0, b.done ? todayStr() : null); }
  if ('title' in b) { const x = txt(b.title, 160); if (!x) return bad(res, '할 일을 적어 주세요.'); f.push('title=?'); v.push(x); }
  if ('due' in b) { if (b.due && !isDate(b.due)) return bad(res, '날짜를 확인해 주세요.'); f.push('due=?'); v.push(b.due || null); }
  if ('memo' in b) { f.push('memo=?'); v.push(txt(b.memo, 500)); }
  if (!f.length) return bad(res, '바꿀 내용이 없어요.');
  db.prepare(`UPDATE task SET ${f.join(', ')} WHERE id=?`).run(...v, t.id);
  res.json({ ok: true });
});
app.delete('/api/tasks/:id', (req, res) => { db.prepare('DELETE FROM task WHERE id=?').run(Number(req.params.id)); res.json({ ok: true }); });

// ---- 직원 ----
app.get('/api/people', (req, res) => res.json(people()));
app.get('/api/notes', (req, res) => {
  const person = txt(req.query.person, 40);
  if (!person) return bad(res, '직원을 골라 주세요.');
  res.json(db.prepare('SELECT * FROM note WHERE person=? ORDER BY date DESC, id DESC LIMIT 300').all(person));
});
app.post('/api/notes', (req, res) => {
  const b = req.body || {};
  const person = txt(b.person, 40), text = txt(b.text, 1000), kind = b.kind;
  const date = isDate(b.date) ? b.date : todayStr();
  if (!person) return bad(res, '직원을 골라 주세요.');
  if (!KINDS.includes(kind)) return bad(res, '종류를 골라 주세요.');
  if (!text) return bad(res, '내용을 적어 주세요.');
  const r = db.prepare('INSERT INTO note (person, kind, date, text, ts) VALUES (?,?,?,?,?)').run(person, kind, date, text, Date.now());
  res.json({ ok: true, id: r.lastInsertRowid });
});
app.delete('/api/notes/:id', (req, res) => { db.prepare('DELETE FROM note WHERE id=?').run(Number(req.params.id)); res.json({ ok: true }); });

// ---- 매니저 점검표 · 회사 숫자 ----
app.get('/api/managers', (req, res) => res.json(managerCards()));
app.get('/api/company', (req, res) => res.json(company()));

// ---- 나의 성장 ----
app.get('/api/mygoals', (req, res) => res.json(db.prepare('SELECT * FROM mygoal ORDER BY done, (due IS NULL), due, id').all()));
app.post('/api/mygoals', (req, res) => {
  const b = req.body || {}, text = txt(b.text, 200);
  if (!text) return bad(res, '목표를 적어 주세요.');
  if (b.due && !isDate(b.due)) return bad(res, '날짜를 확인해 주세요.');
  const r = db.prepare('INSERT INTO mygoal (text, due, ts) VALUES (?,?,?)').run(text, b.due || null, Date.now());
  res.json({ ok: true, id: r.lastInsertRowid });
});
app.patch('/api/mygoals/:id', (req, res) => {
  const on = !!(req.body && req.body.done);
  db.prepare('UPDATE mygoal SET done=?, done_at=? WHERE id=?').run(on ? 1 : 0, on ? todayStr() : null, Number(req.params.id));
  res.json({ ok: true });
});
app.delete('/api/mygoals/:id', (req, res) => { db.prepare('DELETE FROM mygoal WHERE id=?').run(Number(req.params.id)); res.json({ ok: true }); });
app.get('/api/reflect', (req, res) => {
  const week = 'W' + mondayOf(isDate(req.query.date) ? req.query.date : todayStr());
  res.json({ week, cur: db.prepare('SELECT * FROM reflect WHERE week=?').get(week) || null,
    past: db.prepare('SELECT * FROM reflect WHERE week<>? ORDER BY week DESC LIMIT 12').all(week) });
});
app.put('/api/reflect', (req, res) => {
  const b = req.body || {};
  const week = 'W' + mondayOf(isDate(b.date) ? b.date : todayStr());
  const v = [txt(b.good, 1000), txt(b.learned, 1000), txt(b.next, 1000)];
  if (!v.some(Boolean)) return bad(res, '한 칸이라도 적어 주세요.');
  db.prepare('INSERT INTO reflect (week, good, learned, next, ts) VALUES (?,?,?,?,?) ON CONFLICT(week) DO UPDATE SET good=excluded.good, learned=excluded.learned, next=excluded.next, ts=excluded.ts')
    .run(week, ...v, Date.now());
  res.json({ ok: true, week });
});

// ---- 배움 기록 ----
app.get('/api/learn', (req, res) => {
  const month = /^\d{4}-\d{2}$/.test(String(req.query.month || '')) ? req.query.month : todayStr().slice(0, 7);
  const rows = db.prepare('SELECT * FROM learn WHERE date LIKE ? ORDER BY date DESC, id DESC').all(month + '-%');
  res.json({ month, rows, target: Number(getSetting('learn_target')) || 4 });
});
app.post('/api/learn', (req, res) => {
  const b = req.body || {};
  const topic = txt(b.topic, 120);
  if (!topic) return bad(res, '무엇을 배웠는지 적어 주세요.');
  const date = isDate(b.date) ? b.date : todayStr();
  const n = b.people === '' || b.people == null ? null : Math.round(Number(b.people));
  if (n != null && !(n >= 0 && n <= 999)) return bad(res, '참석 인원을 확인해 주세요.');
  const r = db.prepare('INSERT INTO learn (date, topic, teacher, people, memo, ts) VALUES (?,?,?,?,?,?)').run(date, topic, txt(b.teacher, 40), n, txt(b.memo, 600), Date.now());
  res.json({ ok: true, id: r.lastInsertRowid });
});
app.delete('/api/learn/:id', (req, res) => { db.prepare('DELETE FROM learn WHERE id=?').run(Number(req.params.id)); res.json({ ok: true }); });
app.put('/api/settings', (req, res) => {
  const n = Math.round(Number(req.body && req.body.learn_target));
  if (!(n >= 1 && n <= 31)) return bad(res, '목표 횟수를 1~31로 적어 주세요.');
  setSetting('learn_target', n);
  res.json({ ok: true, learn_target: n });
});

app.post('/api/pin', (req, res) => {
  const { old: oldPin, pin } = req.body || {};
  if (!checkPin(String(oldPin || ''))) return bad(res, '지금 PIN이 맞지 않아요.');
  if (!/^\d{4,6}$/.test(String(pin || ''))) return bad(res, '새 PIN은 숫자 4~6자리로 해 주세요.');
  setSetting('pin_hash', hashPin(String(pin)));
  setSetting('sess_ver', String(Number(getSetting('sess_ver') || '1') + 1));
  setSession(res);
  res.json({ ok: true });
});

app.use(express.static(path.join(__dirname, 'public'), {
  setHeaders(res, file) { if (/\.(html|js|json)$/.test(file)) res.set('Cache-Control', 'no-cache'); },
}));
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, _next) => { console.error(err); res.status(500).json({ error: '서버 오류가 났어요. 잠시 후 다시 해 주세요.' }); });

if (require.main === module) app.listen(PORT, '127.0.0.1', () => console.log(`나의 비서 running on ${PORT}`));
module.exports = { app, db, periodOf, mondayOf, managerCards, company, teamOf };
