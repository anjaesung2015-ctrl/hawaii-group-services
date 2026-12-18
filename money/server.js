// 하와이 헬퍼 — 피트니스 회원용 운동 앱 (폴더·pm2 이름은 예전 그대로 money, 주소는 /workout/ · 옛 /money/는 nginx가 /workout/으로 넘김)
// 회원만 쓴다: 가입 신청(이름·전화·PIN 4자리) → 대표 또는 매니저가 승인 → 로그인해서 이용. 승인 전·삭제된 사람은 앱 내용 파일을 못 받는다.
// 운동 기록은 여전히 회원 휴대폰(localStorage)에만. 서버 DB에는 회원 명단만 있다.
const express = require('express');
const Database = require('better-sqlite3');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');

const PORT = Number(process.env.PORT) || 6070;
const COOKIE_PATH = process.env.COOKIE_PATH || '/';
const SECURE = process.env.SECURE_COOKIE === '1';
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
// 이 번호로 가입하면 바로 승인 + 오너(대표). 쉼표로 여러 개
const OWNER_PHONES = (process.env.OWNER_PHONES || '').split(',').map(s => s.replace(/\D/g, '')).filter(Boolean);
const COOKIE = 'hh_s';
const SESSION_DAYS = 180;

fs.mkdirSync(DATA_DIR, { recursive: true });
const secretFile = path.join(DATA_DIR, '.secret');
if (!fs.existsSync(secretFile)) fs.writeFileSync(secretFile, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
const SECRET = fs.readFileSync(secretFile, 'utf8').trim();

const db = new Database(path.join(DATA_DIR, 'workout.db'));
db.pragma('journal_mode = WAL');
db.exec(`
CREATE TABLE IF NOT EXISTS member (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT NOT NULL UNIQUE,
  pin_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved')),
  is_admin INTEGER NOT NULL DEFAULT 0,   -- 매니저: 승인·삭제 가능
  is_owner INTEGER NOT NULL DEFAULT 0,   -- 대표: 매니저 지정도 가능
  lang TEXT,
  created_at TEXT NOT NULL,
  approved_at TEXT,
  approved_by INTEGER,
  last_seen TEXT
);
-- 초대 링크: 대표·매니저가 만든다. 한 사람만, 7일 안에. 초대로 가입해도 대표·매니저 승인을 받아야 들어온다 (사장님 2026-12-19)
CREATE TABLE IF NOT EXISTS invite (
  code TEXT PRIMARY KEY,
  note TEXT,
  created_by INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_by INTEGER,
  used_at TEXT
);`);
const INVITE_DAYS = 7;
function liveInvite(code) {
  if (!/^[\w-]{8,40}$/.test(String(code || ''))) return null;
  const v = db.prepare('SELECT * FROM invite WHERE code=?').get(String(code));
  return v && !v.used_by && v.expires_at > new Date().toISOString() ? v : null;
}

const nowIso = () => new Date().toISOString();
const hashPin = pin => { const salt = crypto.randomBytes(16).toString('hex'); return `${salt}:${crypto.scryptSync(pin, salt, 32).toString('hex')}`; };
const checkPin = (pin, stored) => {
  const [salt, h] = String(stored).split(':');
  if (!salt || !h) return false;
  const a = crypto.scryptSync(pin, salt, 32), b = Buffer.from(h, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};
const mac = s => crypto.createHmac('sha256', SECRET).update(s).digest('base64url');
const signSession = id => { const v = `${id}.${Date.now()}`; return `${v}.${mac(v)}`; };
function readSession(tok) {
  const m = /^(\d+)\.(\d+)\.([\w-]+)$/.exec(tok || '');
  if (!m) return null;
  const v = `${m[1]}.${m[2]}`, want = mac(v);
  if (want.length !== m[3].length || !crypto.timingSafeEqual(Buffer.from(want), Buffer.from(m[3]))) return null;
  if (Date.now() - Number(m[2]) > SESSION_DAYS * 864e5) return null;
  return Number(m[1]);
}
const cookies = req => Object.fromEntries((req.headers.cookie || '').split(';').map(s => s.trim().split('=')).filter(p => p[0]).map(([k, ...v]) => [k, decodeURIComponent(v.join('='))]));
const setSession = (res, id) => res.cookie(COOKIE, signSession(id), { httpOnly: true, sameSite: 'lax', secure: SECURE, path: COOKIE_PATH, maxAge: SESSION_DAYS * 864e5 });
const clearSession = res => res.clearCookie(COOKIE, { path: COOKIE_PATH });

// 너무 많이 시도하면 잠시 막는다 (IP 기준)
const hits = new Map();
function limited(key, max, ms) {
  const t = Date.now(), arr = (hits.get(key) || []).filter(x => t - x < ms);
  arr.push(t); hits.set(key, arr);
  if (hits.size > 5000) for (const [k, v] of hits) if (!v.some(x => t - x < ms)) hits.delete(k);
  return arr.length > max;
}
const ip = req => req.headers['x-real-ip'] || req.socket.remoteAddress || '';

const pub = m => m && { id: m.id, name: m.name, phone: m.phone, status: m.status, is_admin: !!m.is_admin, is_owner: !!m.is_owner, created_at: m.created_at, approved_at: m.approved_at, last_seen: m.last_seen };
const getMember = id => db.prepare('SELECT * FROM member WHERE id=?').get(id);
function who(req) {
  const id = readSession(cookies(req)[COOKIE]);
  return id ? getMember(id) || null : null;
}

// 새 가입 신청 알림 (텔레그램, 설정돼 있을 때만, 실패해도 무시)
function notifySignup(m) {
  const token = process.env.TELEGRAM_BOT_TOKEN, chat = process.env.MANAGER_CHAT_ID;
  if (!token || !chat || typeof fetch !== 'function') return;
  const text = `🏃 하와이 헬퍼 가입 신청\n${m.name} (${m.phone})\n앱 → 설정(⋯) → 회원 관리에서 승인`;
  fetch(`https://api.telegram.org/bot${token}/sendMessage`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chat_id: chat, text }) }).catch(() => {});
}

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 'loopback');
app.use(express.json({ limit: '16kb' }));
app.use((req, res, next) => { res.set('X-Content-Type-Options', 'nosniff'); res.set('Referrer-Policy', 'same-origin'); next(); });

app.get('/api/health', (req, res) => res.json({ ok: true }));

const cleanPhone = p => String(p || '').replace(/\D/g, '');
const validPhone = p => /^\d{8,12}$/.test(p);
const validPin = p => /^\d{4}$/.test(String(p || ''));

app.post('/api/join', (req, res) => {
  if (limited(`join:${ip(req)}`, 5, 36e5)) return res.status(429).json({ error: 'rate' });
  const name = String(req.body.name || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  const phone = cleanPhone(req.body.phone), pin = String(req.body.pin || '');
  if (!name) return res.status(400).json({ error: 'name' });
  if (!validPhone(phone)) return res.status(400).json({ error: 'phone' });
  if (!validPin(pin)) return res.status(400).json({ error: 'pin' });
  const inv = req.body.invite ? liveInvite(req.body.invite) : null;
  if (req.body.invite && !inv) return res.status(400).json({ error: 'invite' });
  const ex = db.prepare('SELECT * FROM member WHERE phone=?').get(phone);
  if (ex) return res.status(409).json({ error: ex.status === 'pending' ? 'pending' : 'exists' });
  const owner = OWNER_PHONES.includes(phone);
  const lang = ['mn', 'ko', 'en'].includes(req.body.lang) ? req.body.lang : null;
  const t = nowIso(), ok = owner;
  const m = db.transaction(() => {
    const r = db.prepare(`INSERT INTO member (name, phone, pin_hash, status, is_admin, is_owner, lang, created_at, approved_at, approved_by)
      VALUES (?,?,?,?,?,?,?,?,?,?)`).run(name, phone, hashPin(pin), ok ? 'approved' : 'pending', owner ? 1 : 0, owner ? 1 : 0, lang, t, ok ? t : null, null);
    if (inv && db.prepare('UPDATE invite SET used_by=?, used_at=? WHERE code=? AND used_by IS NULL').run(r.lastInsertRowid, t, inv.code).changes !== 1) throw new Error('invite race');
    return getMember(r.lastInsertRowid);
  })();
  if (ok) { setSession(res, m.id); return res.json({ status: 'approved', me: pub(m) }); }
  notifySignup(m);
  res.json({ status: 'pending' });
});

app.post('/api/login', (req, res) => {
  if (limited(`login:${ip(req)}`, 10, 10 * 60e3)) return res.status(429).json({ error: 'rate' });
  const phone = cleanPhone(req.body.phone), pin = String(req.body.pin || '');
  const m = phone && db.prepare('SELECT * FROM member WHERE phone=?').get(phone);
  if (!m || !validPin(pin) || !checkPin(pin, m.pin_hash)) return res.status(401).json({ error: 'login' });
  if (m.status !== 'approved') return res.status(403).json({ error: 'pending' });
  setSession(res, m.id);
  db.prepare('UPDATE member SET last_seen=? WHERE id=?').run(nowIso(), m.id);
  res.json({ me: pub(m) });
});

app.post('/api/logout', (req, res) => { clearSession(res); res.json({ ok: true }); });

app.get('/api/me', (req, res) => {
  const m = who(req);
  if (!m) { clearSession(res); return res.status(401).json({ error: 'login' }); }
  if (m.status !== 'approved') return res.status(403).json({ error: 'pending' });
  db.prepare('UPDATE member SET last_seen=? WHERE id=?').run(nowIso(), m.id);
  const pending = m.is_admin ? db.prepare("SELECT COUNT(*) n FROM member WHERE status='pending'").get().n : 0;
  res.set('Cache-Control', 'no-store').json({ me: pub(m), pending });
});

// ---------- 회원 관리 (매니저·대표) ----------
function requireAdmin(req, res, next) {
  const m = who(req);
  if (!m || m.status !== 'approved') return res.status(401).json({ error: 'login' });
  if (!m.is_admin) return res.status(403).json({ error: 'forbidden' });
  req.me = m; next();
}
app.get('/api/admin/members', requireAdmin, (req, res) => {
  // 초대 링크로 들어온 사람은 승인 대기 목록에 어떤 초대였는지(메모·보낸 사람) 같이 보여 준다
  const via = {};
  for (const i of db.prepare('SELECT i.used_by, i.note, m.name FROM invite i LEFT JOIN member m ON m.id = i.created_by WHERE i.used_by IS NOT NULL').all()) via[i.used_by] = [i.note, i.name].filter(Boolean).join(' · ') || '✓';
  const all = db.prepare('SELECT * FROM member ORDER BY created_at DESC').all().map(m => ({ ...pub(m), invited: via[m.id] || null }));
  res.set('Cache-Control', 'no-store').json({ pending: all.filter(m => m.status === 'pending'), members: all.filter(m => m.status === 'approved') });
});
app.post('/api/admin/members/:id/approve', requireAdmin, (req, res) => {
  const m = getMember(Number(req.params.id));
  if (!m) return res.status(404).json({ error: 'notfound' });
  if (m.status !== 'approved') db.prepare("UPDATE member SET status='approved', approved_at=?, approved_by=? WHERE id=?").run(nowIso(), req.me.id, m.id);
  res.json({ ok: true });
});
// 거절(대기 중) 또는 삭제(회원). 대표는 못 지우고, 매니저는 대표만 지울 수 있다
app.delete('/api/admin/members/:id', requireAdmin, (req, res) => {
  const m = getMember(Number(req.params.id));
  if (!m) return res.status(404).json({ error: 'notfound' });
  if (m.is_owner || m.id === req.me.id) return res.status(403).json({ error: 'forbidden' });
  if (m.is_admin && !req.me.is_owner) return res.status(403).json({ error: 'forbidden' });
  db.prepare('DELETE FROM member WHERE id=?').run(m.id);
  res.json({ ok: true });
});
// 초대 링크 — 대표·매니저만 (사장님: "초대기능 … 나랑 구엔한테만")
app.get('/api/invite/:code', (req, res) => {
  if (limited(`inv:${ip(req)}`, 30, 10 * 60e3)) return res.status(429).json({ error: 'rate' });
  res.set('Cache-Control', 'no-store').json({ valid: !!liveInvite(req.params.code) });
});
app.get('/api/admin/invites', requireAdmin, (req, res) => {
  const rows = db.prepare(`SELECT i.code, i.note, i.created_at, i.expires_at, m.name AS by_name FROM invite i LEFT JOIN member m ON m.id = i.created_by
    WHERE i.used_by IS NULL AND i.expires_at > ? ORDER BY i.created_at DESC`).all(nowIso());
  res.set('Cache-Control', 'no-store').json({ invites: rows });
});
app.post('/api/admin/invites', requireAdmin, (req, res) => {
  const live = db.prepare('SELECT COUNT(*) n FROM invite WHERE used_by IS NULL AND expires_at > ?').get(nowIso()).n;
  if (live >= 100) return res.status(429).json({ error: 'too_many' });
  const code = crypto.randomBytes(12).toString('base64url'), t = nowIso();
  const exp = new Date(Date.now() + INVITE_DAYS * 864e5).toISOString();
  db.prepare('INSERT INTO invite (code, note, created_by, created_at, expires_at) VALUES (?,?,?,?,?)').run(code, String(req.body.note || '').trim().slice(0, 40) || null, req.me.id, t, exp);
  res.json({ code, expires_at: exp });
});
app.delete('/api/admin/invites/:code', requireAdmin, (req, res) => {
  db.prepare('DELETE FROM invite WHERE code=? AND used_by IS NULL').run(String(req.params.code));
  res.json({ ok: true });
});

// 매니저 지정·해제 — 대표만
app.post('/api/admin/members/:id/admin', requireAdmin, (req, res) => {
  if (!req.me.is_owner) return res.status(403).json({ error: 'forbidden' });
  const m = getMember(Number(req.params.id));
  if (!m || m.status !== 'approved' || m.is_owner) return res.status(400).json({ error: 'bad' });
  db.prepare('UPDATE member SET is_admin=? WHERE id=?').run(req.body.on ? 1 : 0, m.id);
  res.json({ ok: true });
});

// ---------- 화면 파일 ----------
// 앱 내용(프로그램·운동·식단·화면)은 승인된 회원에게만. 로그인 화면에 필요한 것(index.html·login.js·언어 파일·아이콘)은 누구나.
const MEMBER_ONLY = new Set(['/app.js', '/data.js', '/logic.js', '/figures.js', '/foods.js']);
app.use((req, res, next) => {
  if (!MEMBER_ONLY.has(req.path)) return next();
  const m = who(req);
  if (!m || m.status !== 'approved') return res.status(401).set('Cache-Control', 'no-store').type('text/plain').send('login required');
  next();
});
app.use(express.static(path.join(__dirname, 'public'), {
  setHeaders: (res, file) => res.set('Cache-Control', MEMBER_ONLY.has(`/${path.basename(file)}`) ? 'private, no-cache' : 'no-cache'),
}));
app.use((req, res) => res.status(404).send('Not found'));
app.use((err, req, res, _next) => { console.error(err); res.status(500).json({ error: 'server' }); });

if (require.main === module) app.listen(PORT, '127.0.0.1', () => console.log(`하와이 헬퍼 running on ${PORT}`));
module.exports = { app, db };
