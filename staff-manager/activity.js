'use strict';
// 업데이트 소식 (2026-12-07 대표 요청: "직원들이 업무보고를 하면 나한테 업데이트되게, 누락이 안 되게")
//   직원·매니저가 보고·KPI를 저장하면 기록을 남기고(report_activity) 대표 폰에 알림을 보낸다.
//   알림은 같은 사람·같은 화면이면 30분에 한 번만 (칸마다 자동 저장이라 매번 울리면 시끄럽다).
//   이미 따로 알림을 보내는 저장(일일보고·주간KPI 처음 올릴 때)은 두 번 보내지 않는다 — 응답의 notified 로 안다.
//   대표 한눈에의 「오늘 업데이트」가 이 기록을 보여 준다 (알림을 못 봐도 남는다).
const KINDS = [
  ['PUT', /^\/daily$/, 'daily'],
  ['PUT', /^\/weekly$/, 'weekly'],
  ['PUT', /^\/kpi-month$/, 'month'],
  ['POST', /^\/kpi-month\/custom$/, 'month'],
  ['PUT', /^\/kpi-year$/, 'year'],
  ['PUT', /^\/mscore$/, 'score'],
  ['POST', /^\/mscore\/submit$/, 'score'],
  ['PUT', /^\/trainer-kpi$/, 'trainer'],
  ['PUT', /^\/kpi-input$/, 'numbers'],
  ['POST', /^\/assign$/, 'assign'],
];
const LABEL = { daily: '일일보고', weekly: '주간KPI', month: '월간KPI', year: '연간KPI', score: 'KPI 점수', trainer: '트레이너 KPI', numbers: '오늘 숫자', assign: '지시' };
const GAP_MS = 30 * 60 * 1000;

module.exports = function mountActivity(router, db, { notify, bossRowId, now }) {
  db.exec(`CREATE TABLE IF NOT EXISTS report_activity (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at TEXT DEFAULT (datetime('now','localtime')),
    staff_id INTEGER, name TEXT, kind TEXT, detail TEXT
  )`);
  const last = new Map();   // staff|kind → 마지막 알림 시각
  const clock = now || (() => Date.now());

  router.use((req, res, next) => {
    const hit = KINDS.find(([m, re]) => m === req.method && re.test(req.path));
    if (!hit || !req.rsess || (req.rsess.isBoss && !req.rsess.admin)) return next();
    let body = null;
    const json = res.json.bind(res);
    res.json = (b) => { body = b; return json(b); };
    res.on('finish', () => {
      if (res.statusCode >= 300) return;
      const kind = hit[2];
      const sid = Number(req.rsess.staff_id) || null;
      const name = req.rsess.name || (sid ? db.prepare("SELECT name FROM report_users WHERE id=?").get(sid)?.name : '') || '';
      const b = req.body || {};
      const detail = [b.site, b.month || b.week || b.date || b.year].filter(Boolean).join(' ').slice(0, 80) || null;
      try { db.prepare("INSERT INTO report_activity (staff_id, name, kind, detail) VALUES (?,?,?,?)").run(sid, name, kind, detail); } catch (e) { /* 기록 실패해도 저장은 됨 */ }
      const key = sid + '|' + kind, t = clock();
      if (body && body.notified) { last.set(key, t); return; }   // 화면이 이미 알림을 보냄 — 이어서 고치는 건 30분 뒤부터
      if (!notify) return;
      if (last.has(key) && t - last.get(key) < GAP_MS) return;
      last.set(key, t);
      Promise.resolve().then(() => notify(bossRowId(), `🔔 ${name} — ${LABEL[kind]} 저장${detail ? ` (${detail})` : ''}`, '업데이트')).catch(() => {});
    });
    next();
  });

  // 대표: 오늘(또는 날짜) 업데이트 소식
  router.get('/activity', (req, res) => {
    if (!req.rsess.isBoss) return res.status(403).json({ error: 'boss_only' });
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.date || '')) ? String(req.query.date) : null;
    const rows = date
      ? db.prepare("SELECT at, staff_id, name, kind, detail FROM report_activity WHERE substr(at,1,10)=? ORDER BY id DESC LIMIT 200").all(date)
      : db.prepare("SELECT at, staff_id, name, kind, detail FROM report_activity ORDER BY id DESC LIMIT 100").all();
    res.json(rows.map(r => ({ ...r, label: LABEL[r.kind] || r.kind })));
  });
};
