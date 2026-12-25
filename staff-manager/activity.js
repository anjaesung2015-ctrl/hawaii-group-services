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
  ['PATCH', /^\/items\/\d+$/, 'item'],   // 할 일 완료 체크 — 화면 팝업만 (폰 알림은 너무 잦아서 안 보냄)
  ['POST', /^\/ideas$/, 'idea'],
  ['POST', /^\/gm-daily$/, 'gmdaily'],   // 총괄 일일보고 (gmdaily.js)
  ['POST', /^\/items\/\d+\/progress$/, 'asgprog'],   // 지시 진행 상황 (asgprog.js)
  ['POST', /^\/staff-daily$/, 'sdaily'],   // 직원 일일보고 (staffdaily.js — 알림은 그쪽에서 내용까지)
  ['PUT', /^\/daily-extra\/vat$/, 'vat'],   // 부가세 (dailyextra.js)
  ['PUT', /^\/daily-extra\/att$/, 'staffatt'],   // 직원 근태·추가 근무
];
const QUIET = new Set(['item', 'idea']);   // 기록·팝업만 — 할 일은 너무 잦고, 아이디어는 ideas.js 가 이미 알림을 보낸다
const LABEL = { daily: '일일보고', weekly: '주간KPI', month: '월간KPI', year: '연간KPI', score: 'KPI 점수', trainer: '트레이너 KPI', numbers: '오늘 숫자', assign: '지시', item: '할 일 완료', idea: '아이디어', gmdaily: '총괄 일일보고', asgprog: '지시 진행 상황', sdaily: '직원 일일보고', vat: '부가세', staffatt: '직원 근태·추가 근무' };
const GAP_MS = 30 * 60 * 1000;

module.exports = function mountActivity(router, db, { notify, bossRowId, now }) {
  db.exec(`CREATE TABLE IF NOT EXISTS report_activity (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at TEXT DEFAULT (datetime('now','localtime')),
    staff_id INTEGER, name TEXT, kind TEXT, detail TEXT
  )`);
  const last = new Map();   // staff|kind → 마지막 알림 시각
  const clock = now || (() => Date.now());

  // 소식 하나가 가리키는 화면 — { p 탭, ref 날짜·주·달·해, x 사업장·역할·직원 } (2026-12-25 대표: "보기를 누르면 바로 갈 수 있게")
  //   매니저가 저장할 때는 사업장을 안 보내는 화면이 있어, 저장 기록(…_log)에서 그 사람이 그때 올린 곳을 찾는다
  const one = (sql, ...a) => { try { return db.prepare(sql).get(...a); } catch (e) { return null; } };   // 표 없음
  function placeOf(a) {
    const d = String(a.detail || ''), sid = a.staff_id, ref = (d.match(/\d{4}(-\d{2}){0,2}$/) || [null])[0], site = (d.match(/^(센터|피트니스)/) || [null])[0];
    if (a.kind === 'weekly') {
      const w = one("SELECT site, week_start FROM report_weekly_log WHERE staff_id=? AND at<=datetime(?,'+5 seconds') AND (? IS NULL OR ? BETWEEN week_start AND date(week_start,'+6 days')) ORDER BY id DESC LIMIT 1", sid, a.at, ref, ref)
        || one("SELECT site, week_start FROM report_weekly WHERE staff_id=? AND ? BETWEEN week_start AND date(week_start,'+6 days') ORDER BY updated_at DESC LIMIT 1", sid, ref);
      return { p: 'kpi', ref: w ? w.week_start : ref, x: w ? w.site : site };
    }
    if (a.kind === 'month') return { p: 'mkpi', ref, x: site };
    if (a.kind === 'year') return { p: 'ykpi', ref, x: site };
    if (a.kind === 'score') {
      const s = one("SELECT role, month FROM report_mscore_log WHERE staff_id=? AND at<=datetime(?,'+5 seconds') AND (? IS NULL OR month=?) ORDER BY id DESC LIMIT 1", sid, a.at, ref, ref);
      return { p: 'mscore', ref: s ? s.month : ref, x: s ? s.role : null };
    }
    if (a.kind === 'trainer') return { p: 'tkpi', ref, x: sid };
    if (['daily', 'gmdaily', 'vat', 'staffatt'].includes(a.kind)) return { p: 'rep', ref, x: null };
    return null;
  }
  // 기록에는 제목이 80자까지만 있다 → 뒤쪽 한국어가 잘리지 않게 원래 제목으로. 직원 일일보고는 적은 내용까지 (2026-12-25)
  function fullText(r) {
    if (['item', 'asgprog'].includes(r.kind) && String(r.detail || '').length >= 80) {
      const it = one("SELECT title FROM report_items WHERE staff_id=? AND substr(title,1,80)=? ORDER BY id DESC LIMIT 1", r.staff_id, r.detail);
      if (it) return String(it.title).slice(0, 300);
    }
    if (r.kind === 'sdaily') {
      const d = one("SELECT data FROM report_staff_daily WHERE staff_id=? AND at<=datetime(?,'+5 seconds') ORDER BY id DESC LIMIT 1", r.staff_id, r.at);
      try { const o = JSON.parse(d.data); return ['done', 'issue', 'tomorrow'].map(k => String(o[k] || '').trim()).filter(Boolean).join('\n').slice(0, 1000) || r.detail; } catch (e) { /* 날짜만 */ }
    }
    return r.detail;
  }
  const outRow = r => ({ ...r, detail: fullText(r), label: LABEL[r.kind] || r.kind, go: placeOf(r) });
  const linkOf = a => { const g = placeOf(a); return g ? `go:${g.p}:${g.ref || ''}:${g.x || ''}` : null; };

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
      if (kind === 'item' && !b.done) return;   // 체크 해제·메모 고침은 소식 아님
      let detail = [b.site, b.month || b.week || b.date || b.year].filter(Boolean).join(' ').slice(0, 80) || null;
      // 지시 보고 (2026-12-15 대표: "진행이 될 때마다 계속 쓸 수 있게, 나한테 보고가 오도록")
      //   ▶ 시작 · 📝 진행(%·메모) · ✅ 지시 마무리 — 지시 제목과 적은 내용까지 폰으로, 30분 묶음 없이 매번
      let asgMsg = null;
      if (kind === 'item') {
        const it = db.prepare("SELECT staff_id, title, from_boss FROM report_items WHERE id=?").get(Number(req.path.split('/')[2]));
        if (!it || it.staff_id !== sid) return;   // 매니저가 남의 것 체크한 건 빼고, 본인 할 일만
        detail = String(it.title || '').slice(0, 80) || null;
        if (it.from_boss) asgMsg = `✅ ${name} — 지시 마무리\n「${String(it.title || '').slice(0, 200)}」`;
      }
      if (kind === 'asgprog') {
        const id = Number(req.path.split('/')[2]);
        const it = db.prepare("SELECT title, prog_pct FROM report_items WHERE id=?").get(id);
        let lg = null;
        try { lg = db.prepare("SELECT kind, pct, note FROM report_asg_log WHERE item_id=? ORDER BY id DESC LIMIT 1").get(id); } catch (e) { /* 표 없음 */ }
        if (it) {
          const pct = lg && lg.pct != null ? lg.pct : it.prog_pct;
          detail = String(it.title || '').slice(0, 80) || null;
          asgMsg = (lg && lg.kind === 'start' && !lg.note && lg.pct == null ? `▶ ${name} — 지시 시작` : `📝 ${name} — 지시 진행${pct != null ? ' ' + pct + '%' : ''}`) +
            `\n「${String(it.title || '').slice(0, 200)}」` + (lg && lg.note ? `\n${String(lg.note).slice(0, 1000)}` : '');
        }
      }
      if (kind === 'idea') detail = String(b.title || '').slice(0, 80) || detail;
      try { db.prepare("INSERT INTO report_activity (staff_id, name, kind, detail) VALUES (?,?,?,?)").run(sid, name, kind, detail); } catch (e) { /* 기록 실패해도 저장은 됨 */ }
      if (asgMsg) {
        if (notify) Promise.resolve().then(() => notify(bossRowId(), asgMsg, '지시 보고')).catch(() => {});
        return;
      }
      const key = sid + '|' + kind, t = clock();
      if (body && body.notified) { last.set(key, t); return; }   // 화면이 이미 알림을 보냄 — 이어서 고치는 건 30분 뒤부터
      if (!notify || QUIET.has(kind)) return;
      if (last.has(key) && t - last.get(key) < GAP_MS) return;
      last.set(key, t);
      Promise.resolve().then(() => notify(bossRowId(), `🔔 ${name} — ${LABEL[kind]} 저장${detail ? ` (${detail})` : ''}`, '업데이트', { link: linkOf({ kind, staff_id: sid, detail, at: db.prepare("SELECT datetime('now','localtime') t").get().t }) })).catch(() => {});
    });
    next();
  });

  // 대표: 오늘(또는 날짜) 업데이트 소식
  //   ?after=ID → 그 뒤 새 소식만 (오래된 것부터, 화면 팝업용). ?after=-1 은 가장 최근 id 만 알려 준다 (처음 기기).
  router.get('/activity', (req, res) => {
    if (!req.rsess.isBoss) return res.status(403).json({ error: 'boss_only' });
    if (req.query.after != null) {
      const after = Number(req.query.after);
      const top = db.prepare("SELECT COALESCE(MAX(id),0) AS m FROM report_activity").get().m;
      if (!Number.isFinite(after) || after < 0) return res.json({ last: top, items: [] });
      const items = db.prepare("SELECT id, at, staff_id, name, kind, detail FROM report_activity WHERE id>? ORDER BY id DESC LIMIT 30").all(after).reverse();
      return res.json({ last: top, items: items.map(outRow) });
    }
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.date || '')) ? String(req.query.date) : null;
    const rows = date
      ? db.prepare("SELECT id, at, staff_id, name, kind, detail FROM report_activity WHERE substr(at,1,10)=? ORDER BY id DESC LIMIT 200").all(date)
      : db.prepare("SELECT id, at, staff_id, name, kind, detail FROM report_activity ORDER BY id DESC LIMIT 100").all();
    res.json(rows.map(outRow));
  });
};
