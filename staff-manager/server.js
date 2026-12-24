require("dotenv").config();
const express = require('express');
const Database = require('better-sqlite3');
const jwt = require('jsonwebtoken');
const cookieParser = require('cookie-parser');
const bcrypt = require('bcryptjs');
const path = require('path');

const app = express();
const PORT = 6010;
const SECRET = process.env.STAFF_MGR_SECRET || 'staff-mgr-2026-secret';
const BOSS_PW = process.env.BOSS_REPORT_PW || '';
const db = new Database(path.join(__dirname, 'staff.db'));
db.pragma('journal_mode = WAL');

app.use(express.json({ limit: '8mb' }));   // 인증 사진(base64) 때문에 넉넉히
app.use(cookieParser());
app.use((req, res, next) => {
  if (req.path.endsWith('.html') || req.path === '/' || req.path === '') {
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.set('Pragma', 'no-cache');
  }
  next();
});

// ===== SSO 로그인 (보존 — court-booking/POS 의존) =====
app.post('/api/login', (req, res) => {
  const { username, password } = req.body;
  const user = db.prepare('SELECT * FROM users WHERE username=?').get(username);
  if (!user) return res.status(401).json({ error: '로그인 실패' });
  const pwMatch = user.password.startsWith('$2') ? bcrypt.compareSync(password, user.password) : (user.password === password);
  if (!pwMatch) return res.status(401).json({ error: '로그인 실패' });
  const token = jwt.sign({ id: user.id, username: user.username, name: user.name, role: user.role, staff_id: user.staff_id }, SECRET, { expiresIn: '30d' });
  res.json({ token, user: { id: user.id, name: user.name, role: user.role, staff_id: user.staff_id } });
});

// court-booking 리다이렉트 대상 /staff-manager/login → SSO 로그인 폼
app.get('/login', (req, res) => res.sendFile(path.join(__dirname, 'public', 'login.html')));

// ===== 새 업무보고 API =====
const createReportRoutes = require('./report-simple');
// ---- 텔레그램 알람 (지시 알림에도 쓰이므로 먼저 만든다) ----
const createPushEarly = require('./push');
const pushSvc = createPushEarly(db, { secret: SECRET });

const createAlarm = require('./alarm');
const alarm = createAlarm(db, { secret: SECRET, pushTo: (id, msg) => pushSvc.sendTo(id, msg) });

const reportRouter = createReportRoutes(db, { secret: SECRET, bossPw: BOSS_PW, notify: alarm.notify });
app.use('/api/report', reportRouter);
app.use('/api/report/alarm', alarm.router);

// ---- 폰 알림(웹 푸시) ----
app.use('/api/report/push', pushSvc.router);

// ---- 근태 ----
const createAttendance = require('./attendance');
app.use('/api/report/attendance', createAttendance(db, { secret: SECRET }).router);
if (!pushSvc.publicKey) console.log('[push] VAPID 키 없음 — 폰 알림 꺼짐');
else console.log('[push] 폰 알림 켜짐');


const cron = require('node-cron');
function nowParts() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return {
    date: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`,
    time: `${p(d.getHours())}:${p(d.getMinutes())}`,
  };
}
// 5분마다 확인 — 설정 시각이 지났고 그날 아직 안 보낸 사람에게 보낸다 (재시작에도 안전)
cron.schedule('*/5 * * * *', async () => {
  const { date, time } = nowParts();
  try {
    const n = await alarm.tick(date, time);
    if (n) console.log(`[alarm] ${date} ${time} — ${n}건 발송`);
  } catch (e) { console.error('[alarm] tick 오류:', e.message); }
  try { reportRouter.ensureAll(date); } catch (e) { console.error('[checklist] 오류:', e.message); }
  try { const made = reportRouter.workbox.tick(date); if (made.length) console.log(`[workbox] 새 업무 ${made.length}건`); } catch (e) { console.error('[workbox] 오류:', e.message); }
  try { const n = reportRouter.points.tick(); if (n) console.log(`[points] 알림 ${n}건`); } catch (e) { console.error('[points] 오류:', e.message); }
  reportRouter.meeting.tick().catch(e => console.error('[meeting] 오류:', e.message));   // 직원 보고 → 오늘 미팅
  // 대표 리마인드 09:40 / 21:30 (월~토)
  try {
    const r = await reportRouter.reminders.tick(date, time);
    if (r) console.log(`[remind] ${date} ${time} — ${r}건 발송`);
  } catch (e) { console.error('[remind] 오류:', e.message); }
});

// 정적 파일 (index.html = 새 업무보고 앱)
// 근태만 쓰는 사람을 위한 짧은 주소 (/staff-manager/attendance)
app.get(['/attendance', '/attendance/'], (req, res) => res.sendFile(path.join(__dirname, 'public/attendance.html')));

app.use(express.static(path.join(__dirname, 'public'), { etag: false,
  setHeaders: (res, p) => { if (/\.(html|js|css)$/.test(p)) res.setHeader('Cache-Control', 'no-cache'); } }));

app.listen(PORT, () => console.log(`Staff Manager (simple report) on port ${PORT}`));
