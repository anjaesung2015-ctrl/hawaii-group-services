'use strict';
// 🏅 직원 점수 (2026-12-24 대표 요청) — 날마다 +1/0/-1/-3, 월 100점 = 업무보고 50 + 업무 점검 50, 쿠폰·이달의 사원
//   같은 날 대표가 준 직원 공지 글이 최종 규칙: 모든 직원 같은 기준, 점검은 같은 질문 5개로 월 4회, 이의 제기 3일 안.
//   (처음 기획의 직무별 결과 40점·동료 추천 20점은 이 글로 바뀌어 넣지 않았다)
//   근무일 = 근무표(report_shifts)에 있는 날 - 제외(휴가·병가·휴무·앱 오류). 근무표가 없으면 점수도 없다.
//   필수 보고 3개 = 출근 사진 · 마감 사진 · 직원 일일보고 (timesOf). 낸 시각은 서버 시각으로 본다.
//   점수는 원본 기록에서 매번 다시 계산해 (staff_id, sdate) 한 줄에 덮어쓴다 → 두 번 안 들어가고, 근무표·휴가를 고치면 저절로 바뀐다.
//   2026년 12월은 시험 계산(대표만 봄). LIVE 달부터 직원에게 보이고 발표를 한다.
const fs = require('fs');
const path = require('path');
const START = '2026-12-01', LIVE = '2027-01';
const EXCUSES = ['leave', 'sick', 'off', 'app'];
const HALF = 50, QUESTIONS = 5, APPEAL_DAYS = 3;
const COUPON = 20000, BONUS = 100000, PASS = 0.8, MIN_DAYS = 10;
const CLOSE = ' 02:00:00';   // 다음 날 새벽 2시에 마감

const r1 = n => Math.round((n + 1e-9) * 10) / 10;
const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !isNaN(Date.parse(s + 'T00:00:00Z')) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;
const isMonth = s => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(s || ''));
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const dow = d => new Date(d + 'T00:00:00Z').getUTCDay();
const mondayOf = d => addDays(d, -((dow(d) + 6) % 7));
const addMonth = (m, n) => { const [y, k] = m.split('-').map(Number); return new Date(Date.UTC(y, k - 1 + n, 1)).toISOString().slice(0, 7); };
const lastDay = m => addDays(addMonth(m, 1) + '-01', -1);
const tx = (v, n) => String(v ?? '').trim().slice(0, n);

// 하루 점수: times = 보고 3개를 낸 시각(없으면 null)
function dayPoints(times, endAt, cutoff) {
  if (times.some(t => !t || t >= cutoff)) return -1;
  return times.every(t => t <= endAt) ? 1 : 0;
}
// 월 점수. checks = 점검마다 맞은 개수(5개 중) 목록 — 비어 있으면 b 가 null (0점 처리 안 함, '확인 필요')
function monthScore({ sum, days, checks }) {
  const ratio = days ? sum / days : null, n = (checks || []).length;
  const a = days ? r1(Math.max(0, ratio * HALF)) : null;
  const b = n ? r1(checks.reduce((x, y) => x + y, 0) / (n * QUESTIONS) * HALF) : null;
  return { ratio, pct: ratio == null ? null : Math.round(ratio * 100), a, b, total: a == null || b == null ? null : r1(a + b), coupon: ratio != null && ratio >= PASS - 1e-9 };
}
// 한 달을 넷으로: 1~7, 8~14, 15~21, 22~말일 → 구간마다 점검 1번 = 월 4회
function slotOf(d) {
  const i = Math.min(3, Math.floor((Number(d.slice(8)) - 1) / 7)), m = d.slice(0, 7), p = n => String(n).padStart(2, '0');
  return { from: `${m}-${p(i * 7 + 1)}`, to: i === 3 ? lastDay(m) : `${m}-${p(i * 7 + 7)}` };
}

module.exports = function mountPoints(router, db, { chk, staffScope, userAllowed, notify, bossRowId, now, photoDir, random = Math.random }) {
  db.exec(`CREATE TABLE IF NOT EXISTS report_pt_day (staff_id INTEGER NOT NULL, sdate TEXT NOT NULL, pts INTEGER NOT NULL, detail TEXT NOT NULL, calc_at TEXT NOT NULL, PRIMARY KEY (staff_id, sdate));
    CREATE TABLE IF NOT EXISTS report_pt_excuse (staff_id INTEGER NOT NULL, sdate TEXT NOT NULL, kind TEXT NOT NULL, note TEXT, by_name TEXT, at TEXT, PRIMARY KEY (staff_id, sdate));
    CREATE TABLE IF NOT EXISTS report_pt_fake (staff_id INTEGER NOT NULL, sdate TEXT NOT NULL, reason TEXT NOT NULL, by_id INTEGER, by_name TEXT, at TEXT, result TEXT, result_by TEXT, result_at TEXT, PRIMARY KEY (staff_id, sdate));
    CREATE TABLE IF NOT EXISTS report_pt_check (id INTEGER PRIMARY KEY AUTOINCREMENT, staff_id INTEGER NOT NULL, week TEXT NOT NULL, cdate TEXT NOT NULL, score INTEGER, answers TEXT, void INTEGER NOT NULL DEFAULT 0, note TEXT, file TEXT, by_id INTEGER, by_name TEXT, at TEXT, notified INTEGER NOT NULL DEFAULT 0, UNIQUE (staff_id, week));
    CREATE TABLE IF NOT EXISTS report_pt_appeal (staff_id INTEGER NOT NULL, kind TEXT NOT NULL, ref TEXT NOT NULL, text TEXT NOT NULL, at TEXT, up INTEGER NOT NULL DEFAULT 0, result TEXT, result_by TEXT, result_at TEXT, PRIMARY KEY (staff_id, kind, ref));
    CREATE TABLE IF NOT EXISTS report_pt_award (month TEXT PRIMARY KEY, staff_id INTEGER NOT NULL, name TEXT, detail TEXT, bonus INTEGER NOT NULL, approved_at TEXT, paid_at TEXT);
    CREATE TABLE IF NOT EXISTS report_pt_meta (k TEXT PRIMARY KEY, at TEXT);`);
  const today = () => now().slice(0, 10);
  const user = id => db.prepare("SELECT id, name, job, role FROM report_users WHERE id=? AND is_active=1").get(Number(id));
  const jobOf = u => (u && u.job && chk.job(u.job)) || null;
  const isMgr = u => ['매니저', '총매니저'].includes((jobOf(u) || {}).role);
  const allStaff = () => db.prepare("SELECT id, name, job, role FROM report_users WHERE is_active=1 AND role='staff' AND job IS NOT NULL ORDER BY id").all().filter(jobOf);
  const scored = () => allStaff().filter(u => !isMgr(u));   // 매니저는 점수 대상이 아니다
  const siteOf = u => (jobOf(u) || {}).site || '';
  const isScored = u => !!u && u.role === 'staff' && !!jobOf(u) && !isMgr(u);
  const who = req => req.rsess.isBoss ? (req.rsess.name || '대표') : req.rsess.name || '';
  const send = (id, text, title, link = 'pts:') => { if (notify && id) Promise.resolve().then(() => notify(id, text, title, { link })).catch(() => {}); };
  const managers = site => { const all = allStaff(), m = all.filter(u => jobOf(u).role === '매니저' && siteOf(u) === site); return m.length ? m : all.filter(u => jobOf(u).role === '총매니저'); };
  const gms = () => allStaff().filter(u => jobOf(u).role === '총매니저');
  const once = k => db.prepare('INSERT OR IGNORE INTO report_pt_meta (k, at) VALUES (?,?)').run(k, now()).changes === 1;

  // ---- 하루 ----
  const shiftOf = (id, d) => db.prepare('SELECT start, end FROM report_shifts WHERE staff_id=? AND wdate=?').get(id, d);
  const excuseOf = (id, d) => {
    const e = db.prepare('SELECT kind FROM report_pt_excuse WHERE staff_id=? AND sdate=?').get(id, d);
    if (e) return e.kind;
    return db.prepare("SELECT 1 FROM report_staff_att WHERE staff_id=? AND rdate=? AND status='off'").get(id, d) ? 'off' : null;   // 일일보고 근태에서 「휴무」
  };
  const fakeOf = (id, d) => db.prepare("SELECT * FROM report_pt_fake WHERE staff_id=? AND sdate=? AND COALESCE(result,'')<>'cancelled'").get(id, d);
  function timesOf(id, d) {
    const ph = db.prepare('SELECT MIN(COALESCE(up_at, taken_at)) t FROM report_photos WHERE staff_id=? AND rdate=? AND kind=?');
    return [ph.get(id, d, 'open').t, ph.get(id, d, 'close').t, db.prepare('SELECT MIN(at) t FROM report_staff_daily WHERE staff_id=? AND rdate=?').get(id, d).t];
  }
  function evalDay(id, d) {
    const s = shiftOf(id, d);
    if (!s) return { work: false, why: 'no_shift' };
    const ex = excuseOf(id, d);
    if (ex) return { work: false, why: ex };
    const endAt = `${s.end <= s.start ? addDays(d, 1) : d} ${s.end}:59`, times = timesOf(id, d), fake = !!fakeOf(id, d);
    const up = !!db.prepare("SELECT 1 FROM report_pt_appeal WHERE staff_id=? AND kind='day' AND ref=? AND up=1").get(id, d);   // 이의가 받아들여진 날 = +1
    return { work: true, pts: fake ? -3 : up ? 1 : dayPoints(times, endAt, addDays(d, 1) + CLOSE), times, fake, up, start: s.start, end: s.end, endAt };
  }
  const closed = d => now() >= addDays(d, 1) + CLOSE;
  // 지난달·이번 달을 원본에서 다시 계산. 바뀐 줄만 쓴다
  function recalc() {
    const t = today();
    let from = addMonth(t.slice(0, 7), -1) + '-01', n = 0;
    if (from < START) from = START;
    const get = db.prepare('SELECT pts, detail FROM report_pt_day WHERE staff_id=? AND sdate=?'), del = db.prepare('DELETE FROM report_pt_day WHERE staff_id=? AND sdate=?');
    const put = db.prepare('INSERT INTO report_pt_day (staff_id, sdate, pts, detail, calc_at) VALUES (?,?,?,?,?) ON CONFLICT(staff_id, sdate) DO UPDATE SET pts=excluded.pts, detail=excluded.detail, calc_at=excluded.calc_at');
    db.transaction(() => {
      for (const u of scored()) for (let d = from; d <= t && closed(d); d = addDays(d, 1)) {
        const e = evalDay(u.id, d), old = get.get(u.id, d);
        if (!e.work) { if (old) { del.run(u.id, d); n++; } continue; }
        const detail = JSON.stringify({ times: e.times, end: e.end, fake: e.fake, up: e.up });
        if (!old || old.pts !== e.pts || old.detail !== detail) { put.run(u.id, d, e.pts, detail, now()); n++; }
      }
    })();
    return n;
  }

  // ---- 한 달 ----
  function monthOf(u, m) {
    const like = m + '-%', rows = db.prepare('SELECT sdate, pts, detail FROM report_pt_day WHERE staff_id=? AND sdate LIKE ? ORDER BY sdate').all(u.id, like);
    const cks = db.prepare('SELECT id, cdate, score, void FROM report_pt_check WHERE staff_id=? AND cdate LIKE ? AND score IS NOT NULL ORDER BY cdate').all(u.id, like);
    const sum = rows.reduce((a, r) => a + r.pts, 0), cnt = p => rows.filter(r => r.pts === p).length;
    return { id: u.id, name: u.name, job: u.job, label: jobOf(u).label_ko || '', label_mn: jobOf(u).label_mn || '', site: siteOf(u), sum, days: rows.length, plus: cnt(1), zero: cnt(0), minus: cnt(-1),
      fakes: rows.filter(r => r.pts === -3).length, checks: cks, ...monthScore({ sum, days: rows.length, checks: cks.filter(c => !c.void).map(c => c.score) }), rows: rows.map(r => ({ date: r.sdate, pts: r.pts, ...JSON.parse(r.detail) })) };
  }
  const winner = m => (db.prepare('SELECT staff_id FROM report_pt_award WHERE month=?').get(m) || {}).staff_id;
  function ranking(m) {
    const w1 = winner(addMonth(m, -1)), w2 = winner(addMonth(m, -2));
    const list = scored().map(u => monthOf(u, m)).map(x => {
      const why = !x.days ? 'no_days' : x.b == null ? 'review' : !x.coupon ? 'low' : x.fakes ? 'fake' : x.days < MIN_DAYS ? 'few_days' : (w1 === x.id && w2 === x.id) ? 'streak' : null;
      return { ...x, why };
    }).sort((p, q) => (q.total ?? -1) - (p.total ?? -1) || (q.b ?? -1) - (p.b ?? -1) || p.id - q.id);
    const cand = list.filter(x => !x.why);
    return { list, cand, tied: cand.filter(x => x.total === cand[0].total && x.b === cand[0].b).map(x => x.id) };
  }

  // ---- 불시 점검: 구간(slotOf)마다 근무일 중 무작위 하루 ----
  function planChecks() {
    const t = today(), sl = slotOf(t);
    for (const u of scored()) {
      const days = [];
      for (let d = t; d <= sl.to; d = addDays(d, 1)) if (shiftOf(u.id, d) && !excuseOf(u.id, d)) days.push(d);
      const c = db.prepare('SELECT * FROM report_pt_check WHERE staff_id=? AND week=?').get(u.id, sl.from);
      const pick = () => days[Math.min(days.length - 1, Math.floor(random() * days.length))];
      if (!c) { if (days.length) db.prepare('INSERT INTO report_pt_check (staff_id, week, cdate) VALUES (?,?,?)').run(u.id, sl.from, pick()); continue; }
      if (c.score != null || (shiftOf(u.id, c.cdate) && !excuseOf(u.id, c.cdate))) continue;   // 그날 쉬게 됐으면 다시 뽑는다
      if (days.length) db.prepare('UPDATE report_pt_check SET cdate=?, notified=0 WHERE id=?').run(pick(), c.id);
    }
  }

  // ---- 5분마다 (server.js) ----
  function tick() {
    recalc(); planChecks();
    const n = now(), t = n.slice(0, 10), hm = n.slice(11, 16), m = t.slice(0, 7), prev = addMonth(m, -1);
    let sent = 0;
    for (const c of db.prepare('SELECT c.*, u.name FROM report_pt_check c JOIN report_users u ON u.id=c.staff_id WHERE c.cdate=? AND c.score IS NULL AND c.notified=0').all(t)) {
      const s = shiftOf(c.staff_id, t), u = user(c.staff_id);
      if (!s || !u || hm < s.start) continue;
      db.prepare('UPDATE report_pt_check SET notified=1 WHERE id=?').run(c.id);
      for (const g of managers(siteOf(u))) { send(g.id, `🔍 Өнөөдөр гэнэтийн шалгалт: ${c.name}\n5 асуулт + 1 зураг. Ажилтанд урьдчилж бүү хэлээрэй.\n(오늘 불시 점검: ${c.name} — 질문 5개와 사진 1장)`, '🔍 Гэнэтийн шалгалт / 불시 점검'); sent++; }
    }
    const day = Number(t.slice(8));
    for (const [mm, on] of [[m, day >= 25 && hm >= '10:00'], [prev, day === 1 && hm >= '09:00']]) {
      if (!on || mm + '-01' < START || db.prepare('SELECT 1 FROM report_pt_meta WHERE k=?').get(`review:${mm}:${mm === m ? 1 : 2}`)) continue;
      const bad = scored().map(u => monthOf(u, mm)).filter(x => x.days && x.b == null);
      if (!bad.length) continue;
      once(`review:${mm}:${mm === m ? 1 : 2}`);
      for (const site of new Set(bad.map(x => x.site))) for (const g of managers(site)) {
        const names = bad.filter(x => x.site === site).map(x => x.name).join(', ');
        send(g.id, `⚠️ Шалгах шаардлагатай: ${names}\n${mm} сарын ажлын шалгалт хийгдээгүй байна.\n(확인 필요: 업무 점검 기록이 없습니다)`, '⚠️ Шалгах / 확인 필요'); sent++;
      }
    }
    if (prev + '-01' >= START && day <= 7 && n >= m + '-01 09:00' && once('boss:' + prev)) { send(bossRowId(), bossText(prev), '🏅 이달의 사원 후보'); sent++; }
    return sent;
  }
  const openAppeals = () => db.prepare('SELECT COUNT(*) n FROM report_pt_appeal WHERE result IS NULL').get().n;
  const f = v => v == null ? '-' : v;
  function bossText(m) {
    const r = ranking(m), test = m < LIVE, mm = Number(m.slice(5));
    const line = (x, i) => `${i + 1}. ${x.name} ${f(x.total)}점 (보고 ${f(x.a)} · 점검 ${f(x.b)} / 근무 ${x.days}일, 합계 ${x.sum}, ${x.pct}%)`;
    const review = r.list.filter(x => x.why === 'review').map(x => x.name), cp = r.list.filter(x => x.coupon).map(x => x.name);
    return `🏅 ${mm}월 점수${test ? ' [시험 계산]' : ''}\n` + (r.cand.length ? r.cand.slice(0, 3).map(line).join('\n') : '조건에 맞는 후보가 없습니다') +
      (r.tied.length > 1 ? '\n⚖️ 1등이 동점입니다. 앱에서 골라 주세요' : '') + `\n🎟 쿠폰 대상: ${cp.join(', ') || '없음'}` + (review.length ? `\n⚠️ 확인 필요: ${review.join(', ')}` : '') + (openAppeals() ? `\n🙋 처리 안 된 이의 제기 ${openAppeals()}건` : '') + (test ? '' : '\n앱 「직원 점수」에서 승인하면 직원에게 발표됩니다');
  }

  // ---- 직원 ----
  const me = req => req.rsess.isBoss ? null : user(req.rsess.staff_id);
  // 이의를 낼 수 있는 것 — 정해진 날부터 3일 안. 하루 점수는 +1 이 아닌 날, 점검은 만점이 아닌 것
  function disputable(u) {
    const t = today(), from = addDays(t, -(APPEAL_DAYS + 40)), ap = (k, r) => db.prepare('SELECT text, result FROM report_pt_appeal WHERE staff_id=? AND kind=? AND ref=?').get(u.id, k, r) || null;
    const out = [];
    for (const r of db.prepare('SELECT sdate, pts FROM report_pt_day WHERE staff_id=? AND sdate>=? ORDER BY sdate DESC').all(u.id, from > LIVE + '-01' ? from : LIVE + '-01')) {
      const fk = fakeOf(u.id, r.sdate), set = fk ? fk.at.slice(0, 10) : addDays(r.sdate, 1), a = ap('day', r.sdate);
      if ((r.pts < 1 || a) && t <= addDays(set, APPEAL_DAYS)) out.push({ kind: 'day', ref: r.sdate, date: r.sdate, pts: r.pts, reason: fk ? fk.reason : null, until: addDays(set, APPEAL_DAYS), appeal: a });
    }
    for (const c of db.prepare('SELECT * FROM report_pt_check WHERE staff_id=? AND score IS NOT NULL AND cdate>=? ORDER BY cdate DESC').all(u.id, LIVE + '-01')) {
      const until = addDays(c.at.slice(0, 10), APPEAL_DAYS);
      if (t <= until) out.push({ kind: 'check', ref: String(c.id), date: c.cdate, score: c.score, answers: JSON.parse(c.answers), until, appeal: ap('check', String(c.id)) });
    }
    return out;
  }
  router.get('/pts/me', (req, res) => {
    const u = me(req), t = today(), m = t.slice(0, 7);
    if (!isScored(u) || m < LIVE) return res.json({ live: false });
    recalc();
    const e = evalDay(u.id, t), x = monthOf(u, m), out = { live: true, month: m };
    out.today = e.work ? { end: e.end, done: e.times.map(Boolean), pts: e.fake ? -3 : e.times.every(Boolean) ? e.pts : null, over: now() > e.endAt } : { off: e.why };
    const plan = db.prepare('SELECT wdate FROM report_shifts WHERE staff_id=? AND wdate LIKE ?').all(u.id, m + '-%').filter(r => !excuseOf(u.id, r.wdate)).length;
    out.score = { total: x.total ?? x.a, a: x.a, b: x.b, sum: x.sum, days: x.days, pct: x.pct };
    out.coupon = { plan, left: plan ? Math.max(0, Math.ceil(plan * PASS - x.sum - 1e-9)) : null };
    // 새벽 2시 전이면 어제 것을 아직 낼 수 있다
    const y = addDays(t, -1), ye = !closed(y) && y.slice(0, 7) >= LIVE ? evalDay(u.id, y) : null;
    if (ye && ye.work && ye.times.some(v => !v)) out.late = { date: y, done: ye.times.map(Boolean) };
    out.items = disputable(u);
    res.json(out);
  });
  router.post('/pts/appeal', (req, res) => {
    const u = me(req), { kind, ref } = req.body || {}, text = tx(req.body?.text, 500);
    if (!isScored(u) || today().slice(0, 7) < LIVE) return res.status(403).json({ error: 'forbidden' });
    if (!text) return res.status(400).json({ error: 'empty' });
    const it = disputable(u).find(x => x.kind === kind && x.ref === String(ref));
    if (!it) return res.status(403).json({ error: 'too_late' });
    if (it.appeal) return res.status(409).json({ error: 'already' });
    db.prepare('INSERT INTO report_pt_appeal (staff_id, kind, ref, text, at) VALUES (?,?,?,?,?)').run(u.id, kind, it.ref, text, now());
    for (const id of new Set([bossRowId(), ...gms().map(g => g.id), ...managers(siteOf(u)).map(g => g.id)])) send(id, `🙋 ${u.name} — ${it.date} ${kind === 'day' ? '보고 점수 / тайлангийн оноо' : '점검 / шалгалт'}\n${text}`, '🙋 이의 제기 / Гомдол');
    res.json({ ok: true });
  });

  // ---- 매니저 ----
  const scopeOf = req => staffScope(req);
  const mine = (req, id) => { const s = scopeOf(req), u = user(id); return s && isScored(u) && userAllowed(s, u) ? u : null; };
  router.get('/pts/mgr', (req, res) => {
    const s = scopeOf(req);
    if (!s) return res.status(403).json({ error: 'manager_only' });
    recalc(); planChecks();
    const t = today(), m = t.slice(0, 7), wk = mondayOf(t), sl = slotOf(t), list = scored().filter(u => userAllowed(s, u)), ids = new Set(list.map(u => u.id));
    const miss = [], noShift = [];
    for (const u of list) {
      if (!db.prepare('SELECT 1 FROM report_shifts WHERE staff_id=? AND wdate BETWEEN ? AND ?').get(u.id, wk, addDays(wk, 6))) { noShift.push(u.name); continue; }
      const e = evalDay(u.id, t);
      if (e.work && e.times.some(x => !x)) miss.push({ id: u.id, name: u.name, end: e.end, done: e.times.map(Boolean), over: now() > e.endAt });
    }
    const meId = req.rsess.isBoss ? null : Number(req.rsess.staff_id), from = addMonth(m, -1) + '-01';
    res.json({ today: t, month: m, staff: list.map(u => ({ id: u.id, name: u.name })), miss, noShift, slot: sl,
      checks: db.prepare('SELECT c.id, c.staff_id, c.cdate, c.score, c.void, c.note, c.by_name, u.name FROM report_pt_check c JOIN report_users u ON u.id=c.staff_id WHERE c.week=? ORDER BY c.cdate, u.name').all(sl.from).filter(c => ids.has(c.staff_id)),
      fakes: db.prepare('SELECT x.*, u.name FROM report_pt_fake x JOIN report_users u ON u.id=x.staff_id WHERE x.sdate>=? ORDER BY x.sdate DESC').all(from).filter(x => ids.has(x.staff_id)),
      appeals: db.prepare('SELECT a.*, u.name FROM report_pt_appeal a JOIN report_users u ON u.id=a.staff_id WHERE a.at>=? ORDER BY a.result IS NOT NULL, a.at DESC').all(from).filter(a => ids.has(a.staff_id)).map(a => {
        const c = a.kind === 'check' ? db.prepare('SELECT cdate, score, by_id FROM report_pt_check WHERE id=?').get(Number(a.ref)) : null, fk = a.kind === 'day' ? fakeOf(a.staff_id, a.ref) : null;
        return { staff_id: a.staff_id, kind: a.kind, ref: a.ref, name: a.name, text: a.text, result: a.result, date: c ? c.cdate : a.ref, score: c ? c.score : null, pts: c ? null : (db.prepare('SELECT pts FROM report_pt_day WHERE staff_id=? AND sdate=?').get(a.staff_id, a.ref) || {}).pts, own: meId != null && (c || fk || {}).by_id === meId };
      }),
      excuses: db.prepare('SELECT x.staff_id, x.sdate, x.kind, x.note, u.name FROM report_pt_excuse x JOIN report_users u ON u.id=x.staff_id WHERE x.sdate>=? ORDER BY x.sdate DESC LIMIT 60').all(addMonth(m, -1) + '-01').filter(x => ids.has(x.staff_id)),
      review: list.map(u => monthOf(u, m)).filter(x => x.days && x.b == null).map(x => x.name) });
  });
  // 휴가·병가·휴무·앱 오류 → 점수와 근무일에서 뺀다
  router.post('/pts/excuse', (req, res) => {
    const u = mine(req, req.body?.staff_id), b = req.body || {}, from = b.from, to = b.to || b.from;
    if (!u) return res.status(403).json({ error: 'forbidden' });
    if (!EXCUSES.includes(b.kind)) return res.status(400).json({ error: 'bad_kind' });
    if (!isDate(from) || !isDate(to) || to < from || to > addDays(from, 61)) return res.status(400).json({ error: 'bad_date' });
    db.transaction(() => { for (let d = from; d <= to; d = addDays(d, 1)) db.prepare('INSERT OR REPLACE INTO report_pt_excuse (staff_id, sdate, kind, note, by_name, at) VALUES (?,?,?,?,?,?)').run(u.id, d, b.kind, tx(b.note, 200), who(req), now()); })();
    recalc();
    res.json({ ok: true });
  });
  router.post('/pts/excuse/cancel', (req, res) => {
    const u = mine(req, req.body?.staff_id);
    if (!u) return res.status(403).json({ error: 'forbidden' });
    db.prepare('DELETE FROM report_pt_excuse WHERE staff_id=? AND sdate=?').run(u.id, String(req.body?.date || ''));
    recalc();
    res.json({ ok: true });
  });
  router.post('/pts/fake', (req, res) => {
    const u = mine(req, req.body?.staff_id), d = String(req.body?.date || ''), reason = tx(req.body?.reason, 500);
    if (!u) return res.status(403).json({ error: 'forbidden' });
    if (!reason) return res.status(400).json({ error: 'reason_required' });
    if (!isDate(d) || d > today() || d < START || !evalDay(u.id, d).work) return res.status(400).json({ error: 'not_workday' });
    if (!db.prepare('INSERT OR IGNORE INTO report_pt_fake (staff_id, sdate, reason, by_id, by_name, at) VALUES (?,?,?,?,?,?)').run(u.id, d, reason, req.rsess.isBoss ? null : Number(req.rsess.staff_id), who(req), now()).changes) return res.status(409).json({ error: 'already' });
    recalc();
    if (d.slice(0, 7) >= LIVE) send(u.id, `⚠️ ${d} өдрийн тайланг худал гэж тогтоосон: -3 оноо\nШалтгаан: ${reason}\nСанал нийлэхгүй бол 3 хоногийн дотор «Өнөөдөр» хэсгээс гомдол гаргана уу.`, '⚠️ Худал тайлан', 'today:');
    res.json({ ok: true });
  });
  const cancelFake = (req, id, d) => db.prepare("UPDATE report_pt_fake SET result='cancelled', result_by=?, result_at=? WHERE staff_id=? AND sdate=? AND result IS NULL").run(who(req), now(), id, d).changes;
  router.post('/pts/fake/cancel', (req, res) => {
    const u = mine(req, req.body?.staff_id);
    if (!u) return res.status(403).json({ error: 'forbidden' });
    if (!cancelFake(req, u.id, String(req.body?.date || ''))) return res.status(404).json({ error: 'not_found' });
    recalc();
    res.json({ ok: true });
  });
  // 이의 받아들임: 가짜 확정 → 취소 / 보고 점수 → 그날 +1 / 점검 → 그 점검은 빼고 평균. 거절은 그 점수를 준 사람이 할 수 없다
  router.post('/pts/appeal/resolve', (req, res) => {
    const u = mine(req, req.body?.staff_id), { kind, ref } = req.body || {}, ok = req.body?.ok === true;
    if (!u) return res.status(403).json({ error: 'forbidden' });
    const a = db.prepare('SELECT * FROM report_pt_appeal WHERE staff_id=? AND kind=? AND ref=? AND result IS NULL').get(u.id, String(kind), String(ref));
    if (!a) return res.status(404).json({ error: 'not_found' });
    const src = kind === 'check' ? db.prepare('SELECT by_id FROM report_pt_check WHERE id=?').get(Number(ref)) : fakeOf(u.id, a.ref);
    if (!ok && !req.rsess.isBoss && src && src.by_id === Number(req.rsess.staff_id)) return res.status(403).json({ error: 'other_person' });
    db.transaction(() => {
      let up = 0;
      if (ok && kind === 'check') db.prepare('UPDATE report_pt_check SET void=1 WHERE id=?').run(Number(ref));
      else if (ok && !cancelFake(req, u.id, a.ref)) up = 1;
      db.prepare('UPDATE report_pt_appeal SET result=?, up=?, result_by=?, result_at=? WHERE staff_id=? AND kind=? AND ref=?').run(ok ? 'accepted' : 'rejected', up, who(req), now(), u.id, kind, a.ref);
    })();
    recalc();
    send(u.id, ok ? '✅ Гомдлыг хүлээн авч, оноог зассан.' : 'Гомдлыг шалгасан, оноо хэвээр.', 'Гомдлын хариу', 'today:');
    res.json({ ok: true });
  });
  const dir = path.join(photoDir, 'checks');
  router.post('/pts/check/:id', (req, res) => {
    const c = db.prepare('SELECT * FROM report_pt_check WHERE id=?').get(Number(req.params.id)), b = req.body || {};
    if (!c || !mine(req, c.staff_id)) return res.status(403).json({ error: 'forbidden' });
    if (c.score != null) return res.status(409).json({ error: 'already' });
    if (!Array.isArray(b.answers) || b.answers.length !== QUESTIONS || !b.answers.every(v => typeof v === 'boolean')) return res.status(400).json({ error: 'answer_all' });
    if (c.cdate > today()) return res.status(400).json({ error: 'too_early' });
    const k = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(b.data || '')), buf = k && Buffer.from(k[1], 'base64');
    if (!buf || buf[0] !== 0xff || buf[1] !== 0xd8 || buf.length > 5 * 1024 * 1024) return res.status(400).json({ error: 'photo_required' });
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, c.id + '.jpg'), buf);
    db.prepare('UPDATE report_pt_check SET score=?, answers=?, note=?, file=?, by_id=?, by_name=?, at=? WHERE id=?').run(b.answers.filter(Boolean).length, JSON.stringify(b.answers), tx(b.note, 300), c.id + '.jpg', req.rsess.isBoss ? null : Number(req.rsess.staff_id), who(req), now(), c.id);
    res.json({ ok: true });
  });
  router.get('/pts/check/:id/photo', (req, res) => {
    const c = db.prepare('SELECT * FROM report_pt_check WHERE id=?').get(Number(req.params.id));
    if (!c || !c.file || !mine(req, c.staff_id)) return res.status(404).end();
    res.set('Cache-Control', 'private, max-age=86400').type('jpg').send(fs.readFileSync(path.join(dir, c.file)));
  });

  // ---- 대표 ----
  const ended = m => now() >= addMonth(m, 1) + '-01' + CLOSE;
  router.get('/pts/rank', (req, res) => {
    if (!req.rsess.isBoss) return res.status(403).json({ error: 'boss_only' });
    const m = String(req.query.month || today().slice(0, 7));
    if (!isMonth(m)) return res.status(400).json({ error: 'bad_month' });
    recalc();
    const r = ranking(m);
    res.json({ month: m, current: today().slice(0, 7), test: m < LIVE, ended: ended(m), list: r.list, top: r.cand.slice(0, 3).map(x => x.id), tied: r.tied, coupon: COUPON, bonus: BONUS,
      award: db.prepare('SELECT month, staff_id, name, bonus, approved_at, paid_at FROM report_pt_award WHERE month=?').get(m) || null });
  });
  router.post('/pts/award', (req, res) => {
    if (!req.rsess.isBoss) return res.status(403).json({ error: 'boss_only' });
    const m = String(req.body?.month || ''), id = Number(req.body?.staff_id);
    if (!isMonth(m) || m < LIVE) return res.status(400).json({ error: 'test_month' });
    if (!ended(m)) return res.status(400).json({ error: 'not_ended' });
    recalc();
    const r = ranking(m);
    if (!r.tied.includes(id)) return res.status(400).json({ error: 'not_first' });
    const x = r.list.find(v => v.id === id);
    if (!db.prepare('INSERT OR IGNORE INTO report_pt_award (month, staff_id, name, detail, bonus, approved_at) VALUES (?,?,?,?,?,?)').run(m, id, x.name, JSON.stringify(x), BONUS, now()).changes) return res.status(409).json({ error: 'already' });
    for (const u of allStaff()) send(u.id, `🏆 ${Number(m.slice(5))}-р сарын шилдэг ажилтан: ${x.name}! Баяр хүргэе!\n(${Number(m.slice(5))}월 이달의 사원: ${x.name})`, '🏆 Сарын шилдэг ажилтан', 'today:');
    res.json({ ok: true });
  });
  router.post('/pts/award/paid', (req, res) => {   // 돈은 직접 보낸다 — 여기는 표시만
    if (!req.rsess.isBoss) return res.status(403).json({ error: 'boss_only' });
    const n = db.prepare('UPDATE report_pt_award SET paid_at=? WHERE month=? AND paid_at IS NULL').run(now(), String(req.body?.month || '')).changes;
    return n ? res.json({ ok: true }) : res.status(409).json({ error: 'already' });
  });
  // 어제 것을 아직 받는 시간인가 (자정~새벽 2시)
  const lateOpen = d => d === addDays(today(), -1) && !closed(d);
  return { lateOpen, tick, recalc, monthOf, ranking, planChecks, bossText };
};
Object.assign(module.exports, { monthScore, dayPoints, slotOf, LIVE });
