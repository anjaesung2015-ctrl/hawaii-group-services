'use strict';
// 레슨 출석 (옛 center-manager 자리, 포트 6004)
// ⚠ 이 서버는 회사 포털(/portal)과 다른 앱으로 가는 연결(/chat, /staff …)도 맡는다 — 지우지 말 것.
const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const cookieParser = require('cookie-parser');
const httpProxy = require('http-proxy');
const { openDb, hashPassword, checkPassword } = require('./db');
const createLesson = require('./lesson');

const PUB = path.join(__dirname, 'public');
const COOKIE = 'lesson_admin';
const DEFAULT_PW = 'admin123';

function loadSecret() {
  const f = process.env.LESSON_SECRET_FILE || path.join(__dirname, 'data', '.secret');
  try { return fs.readFileSync(f, 'utf8'); } catch { /* 처음 켤 때 만든다 */ }
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const s = crypto.randomBytes(48).toString('hex');
  fs.writeFileSync(f, s, { mode: 0o600 });
  return s;
}

function createApp({ db = openDb(), clock, secret = loadSecret(), notify = () => {}, memberLinks = false } = {}) {
  const app = express();
  const L = createLesson(db, { clock });
  app.disable('x-powered-by');

  // ====== 다른 앱으로 가는 연결 (옛 주소 유지, body 읽기 전에 와야 함) ======
  const proxy = httpProxy.createProxyServer({});
  proxy.on('error', (err, req, res) => { try { res.writeHead(502); res.end('Proxy error'); } catch { /* 소켓이면 무시 */ } });
  const ROUTES = { '/touring': 6006, '/schedule': 6007, '/vocab': 6008, '/fit': 6009, '/staff': 6010,
    '/fitness-direct': 6001, '/fit-crm': 6001, '/translate': 6011, '/chat': 6020, '/us': 6021 };
  for (const [p, port] of Object.entries(ROUTES)) {
    app.use(p, (req, res) => { if (!req.url) req.url = '/'; proxy.web(req, res, { target: 'http://127.0.0.1:' + port }); });
  }
  app.upgrade = (req, socket, head) => {
    for (const p of ['/chat', '/us']) {
      if (req.url === p || req.url.startsWith(p + '/')) {
        req.url = req.url.slice(p.length) || '/';
        return proxy.ws(req, socket, head, { target: 'http://127.0.0.1:' + ROUTES[p] });
      }
    }
    socket.destroy();
  };

  app.use(express.json({ limit: '20kb' }));
  app.use(cookieParser());
  app.use((req, res, next) => {
    res.set({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    next();
  });
  // 바꾸는 요청은 JSON만 받는다 (다른 사이트의 폼이 대신 누르지 못하게)
  app.use('/api', (req, res, next) => (req.method === 'GET' || req.is('application/json') ? next() : res.status(415).json({ error: 'bad_request' })));

  // ====== 레슨생 (로그인 없음, 개인 링크만) ======
  app.get('/l/:token', (req, res) => {
    res.set({ 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex, nofollow', 'X-Frame-Options': 'DENY' });
    res.sendFile(path.join(PUB, 'student.html'));
  });
  const wrap = (fn) => (req, res, next) => { try { res.json(fn(req, res)); } catch (e) { next(e); } };
  // 2026-12-23 대표 결정: 선생님들만 본다. 회원 개인 링크는 닫아 둠 (memberLinks=true 로 다시 열 수 있다)
  if (!memberLinks) app.use('/api/s', (req, res) => res.status(403).json({ error: 'members_off' }));
  app.get('/api/s/:token', wrap((req) => L.publicByToken(req.params.token).data));
  app.post('/api/s/:token/checkin', wrap((req) => {
    const { id } = L.publicByToken(req.params.token);
    const r = L.attend(id, undefined, 'student');
    return { already: r.already, ...L.publicByToken(req.params.token).data };
  }));

  // ====== 로그인: admin = 대표, manager = 직원(계좌 수정만 못 함), coach = 선생님(본인 레슨생·본인 계좌만) ======
  const fails = new Map();   // 접속한 곳(IP)마다 15분에 5번까지 틀릴 수 있다
  const WINDOW = 15 * 60e3, MAX_FAILS = 5;
  const ipOf = (req) => req.get('x-real-ip') || req.ip;
  const ver = (u) => crypto.createHash('sha256').update(u.password).digest('hex').slice(0, 16);
  function setCookie(req, res, u) {
    const token = jwt.sign({ id: u.id, v: ver(u) }, secret, { expiresIn: '30d' });
    res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: req.get('x-forwarded-proto') === 'https', path: '/', maxAge: 30 * 864e5 });
  }
  const me = (u) => ({ name: u.name, username: u.username, boss: u.role === 'admin', can_bank: u.role !== 'manager', member_links: memberLinks, must_change: !!u.must_change, weak_password: checkPassword(DEFAULT_PW, u.password) });

  // 선생님 가입 신청: role=pending 으로만 저장. 대표가 승인해야 coach 가 되어 로그인된다
  const joins = new Map();
  const JOIN_WINDOW = 60 * 60e3, MAX_JOINS = 5, MAX_PENDING = 50;
  app.post('/api/signup', (req, res) => {
    const ip = ipOf(req), t = Date.now(), b = req.body, bad = (error, status = 400) => res.status(status).json({ error });
    const s = (v) => (typeof v === 'string' ? v.trim() : '');
    const name = s(b.name), phone = s(b.phone), username = s(b.username).toLowerCase(), pw = b.password;
    if (!name || name.length > 40) return bad('bad_name');
    if (!/^[\d+\-() ]{6,20}$/.test(phone)) return bad('bad_join_phone');
    if (!/^[a-z0-9._-]{4,20}$/.test(username)) return bad('bad_id');
    if (typeof pw !== 'string' || pw.length < 8 || pw.length > 200 || pw === DEFAULT_PW) return bad('weak_join');
    for (const [k, j] of joins) if (t - j.at > JOIN_WINDOW) joins.delete(k);
    const j = joins.get(ip) || { n: 0, at: t };
    if (j.n >= MAX_JOINS || db.prepare("SELECT count(*) FROM users WHERE role='pending'").pluck().get() >= MAX_PENDING) return bad('join_many', 429);
    joins.set(ip, { ...j, n: j.n + 1 });
    if (db.prepare('SELECT 1 FROM users WHERE lower(username)=?').get(username)) return bad('id_taken', 409);
    db.prepare("INSERT INTO users (username,password,name,role,phone) VALUES (?,?,?,'pending',?)").run(username, hashPassword(pw), name, phone);
    notify(`🎾 레슨 출석 — 선생님 가입 신청\n${name} (${phone})\n아이디: ${username}\n\n승인하러 가기: https://app.hawaiigroup.co/center/`);
    res.json({ ok: true });
  });
  app.post('/api/login', (req, res) => {
    const ip = ipOf(req), t = Date.now();
    for (const [k, f] of fails) if (t - f.at > WINDOW) fails.delete(k);
    const f = fails.get(ip);
    if (f && f.n >= MAX_FAILS) return res.status(429).json({ error: 'locked' });
    const u = db.prepare("SELECT * FROM users WHERE lower(username)=lower(?) AND role IN ('admin','manager','coach','pending')").get(String(req.body.username || '').trim());
    if (!u || !checkPassword(req.body.password || '', u.password)) {
      fails.set(ip, { n: (f ? f.n : 0) + 1, at: t });
      return res.status(401).json({ error: 'bad_login' });
    }
    if (u.role === 'pending') return res.status(403).json({ error: 'pending' });
    fails.delete(ip);
    setCookie(req, res, u);
    res.json(me(u));
  });
  app.post('/api/logout', (req, res) => { res.clearCookie(COOKIE, { path: '/' }); res.json({ ok: true }); });

  app.use('/api', (req, res, next) => {
    try {
      const p = jwt.verify(req.cookies[COOKIE] || '', secret, { algorithms: ['HS256'] });
      const u = db.prepare("SELECT * FROM users WHERE id=? AND role IN ('admin','manager','coach')").get(p.id);
      if (!u || ver(u) !== p.v) throw new Error('stale');
      req.user = u;
      next();
    } catch { res.status(401).json({ error: 'login' }); }
  });

  // ====== 대표 화면 ======
  const who = (req) => (req.user.role === 'admin' ? 'admin' : req.user.role === 'coach' ? 'coach:' + req.user.name : req.user.name);
  const scope = (req) => (req.user.role === 'coach' ? req.user.id : null);
  const sid = (req) => L.assertStudent(Number(req.params.id), scope(req));
  const aid = (req) => L.assertAttendance(Number(req.params.id), scope(req));
  const bankOwner = (req, res, next) => (req.user.role !== 'manager' ? next() : res.status(403).json({ error: 'boss_only' }));
  app.get('/api/me', wrap((req) => me(req.user)));
  app.post('/api/password', (req, res) => {
    const { current, next: pw } = req.body;
    // 방금 그 비밀번호로 들어온 임시·기본 비밀번호는 다시 묻지 않는다
    const easy = req.user.must_change || checkPassword(DEFAULT_PW, req.user.password);
    if (!easy && !checkPassword(current || '', req.user.password)) return res.status(400).json({ error: 'bad_current' });
    if (typeof pw !== 'string' || pw.length < 8 || checkPassword(pw, req.user.password)) return res.status(400).json({ error: 'weak_new' });
    db.prepare('UPDATE users SET password=?, must_change=0 WHERE id=?').run(hashPassword(pw), req.user.id);
    const u = db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id);
    setCookie(req, res, u);   // 다른 기기의 로그인은 모두 풀린다
    res.json(me(u));
  });
  app.use('/api', (req, res, next) => (req.user.must_change ? res.status(403).json({ error: 'must_change' }) : next()));
  const bossOnly = (req, res, next) => (req.user.role === 'admin' ? next() : res.status(403).json({ error: 'boss_only' }));
  app.get('/api/lessons', wrap((req) => ({ ...L.list(scope(req)),
    teachers: scope(req) ? [] : L.teachers(),
    ...(req.user.role === 'admin' ? { income: L.income() } : {}),   // 입금 합계는 대표만
    signups: req.user.role === 'admin' ? db.prepare("SELECT id, username, name, phone FROM users WHERE role='pending' ORDER BY id").all() : [] })));
  app.post('/api/signups/:id/:what(approve|reject)', bossOnly, (req, res) => {   // 신청 중인 사람만 바뀐다
    const id = Number(req.params.id);
    const r = req.params.what === 'approve' ? db.prepare("UPDATE users SET role='coach' WHERE id=? AND role='pending'").run(id)
      : db.prepare("DELETE FROM users WHERE id=? AND role='pending'").run(id);
    return r.changes ? res.json({ ok: true }) : res.status(404).json({ error: 'not_found' });
  });
  app.post('/api/lessons', wrap((req) => L.create(req.body, who(req), scope(req) ?? L.pickOwner(req.body.teacher) ?? null)));
  app.get('/api/lessons/:id', wrap((req) => L.detail(sid(req))));
  app.put('/api/lessons/:id', wrap((req) => L.update(sid(req), req.body, who(req), scope(req) ? undefined : L.pickOwner(req.body.teacher))));
  app.post('/api/lessons/:id/attend', wrap((req) => L.attend(sid(req), req.body.date, who(req))));
  app.post('/api/lessons/:id/renew', wrap((req) => L.renew(sid(req), req.body, who(req))));
  app.post('/api/lessons/:id/note', wrap((req) => L.setNote(sid(req), req.body.note, who(req))));
  app.post('/api/lessons/:id/hidden', wrap((req) => L.setHidden(sid(req), !!req.body.hidden, who(req))));
  app.post('/api/lessons/:id/new-link', wrap((req) => L.newLink(sid(req), who(req))));
  app.post('/api/terms/:id/paid', wrap((req) => L.setPaid(L.assertTerm(Number(req.params.id), scope(req)), who(req))));
  app.post('/api/attendance/:id/cancel', wrap((req) => L.cancel(aid(req), who(req))));
  app.put('/api/bank', bankOwner, wrap((req) => L.setBank(req.body, who(req), scope(req))));
  app.use('/api', (req, res) => res.status(404).json({ error: 'not_found' }));

  // ====== 화면 파일 ======
  app.get('/portal', (req, res) => res.sendFile(path.join(PUB, 'portal.html')));
  app.use(express.static(PUB, { etag: false, lastModified: false, cacheControl: false }));

  app.use((err, req, res, _next) => {
    if (err.code && err.status) return res.status(err.status).json({ error: err.code });   // 규칙에 걸린 요청
    if (err.status >= 400 && err.status < 500) return res.status(err.status).json({ error: 'bad_request' });
    console.error(err);
    res.status(500).json({ error: 'server' });
  });
  app.db = db; app.lesson = L;
  return app;
}

// 대표 텔레그램 알림. 봇 토큰은 업무보고와 같이 쓰고(staff-manager/.env), 받을 곳은 data/notify.json. 둘 중 하나라도 없으면 조용히 끔
function telegramNotify() {
  let token, chat;
  try {
    token = fs.readFileSync(path.join(__dirname, '../staff-manager/.env'), 'utf8').match(/^TELEGRAM_BOT_TOKEN=["']?([^"'\r\n]+)/m)[1].trim();
    chat = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'notify.json'), 'utf8')).chat_id;
  } catch { /* 아래에서 알림 */ }
  if (!token || !chat) { console.error('[notify] 텔레그램 설정 없음 — 가입 알림 꺼짐'); return async () => false; }
  return async (text) => {
    try {
      const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chat_id: chat, text }), signal: AbortSignal.timeout(10e3) });
      if (!r.ok) console.error('[notify] 텔레그램 실패:', r.status);
      return r.ok;
    } catch (e) { console.error('[notify] 텔레그램 실패:', e.name); return false; }   // 주소에 토큰이 있어 자세한 오류는 남기지 않는다
  };
}

if (require.main === module) {
  const PORT = Number(process.env.PORT) || 6004;
  const app = createApp({ notify: telegramNotify() });
  const server = app.listen(PORT, () => console.log(`Lesson attendance running on port ${PORT}`));
  server.on('upgrade', app.upgrade);
}
module.exports = { createApp, telegramNotify };
