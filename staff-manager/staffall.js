'use strict';
// 종합 → 직원을 누르면 그 사람이 한 달 동안 한 모든 것 (2026-12-24 대표: "종합에 들어가서 누르면 했던 모든 것을 볼 수 있게")
//   할 일·체크리스트(사진) · 지시 진행 · 일일보고 · KPI 등 저장 기록 · 아이디어 · 답글 · 회사 연락 · 출퇴근을 날짜별로. 대표·매니저(맡은 직원만), 보기만.
const SKIP = ['item', 'asgprog', 'daily', 'gmdaily', 'sdaily', 'idea'];   // 아래에서 내용까지 따로 보여 주는 것
module.exports = function mountStaffAll(router, db, { deco, replies, seesStaff }) {
  const parse = s => { try { return JSON.parse(s) || {}; } catch (e) { return {}; } };
  router.get('/staff-all', (req, res) => {
    if (!seesStaff(req, Number(req.query.staff_id))) return res.status(403).json({ error: 'not_your_staff' });   // 매니저는 맡은 직원만 (2026-12-25)
    const month = String(req.query.month || '');
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return res.status(400).json({ error: 'bad_month' });
    const who = db.prepare("SELECT id, name, job FROM report_users WHERE id=? AND role='staff'").get(Number(req.query.staff_id));
    if (!who) return res.status(404).json({ error: 'staff_not_found' });
    const like = month + '-%', sid = who.id;
    const days = new Map();
    const day = d => { if (!days.has(d)) days.set(d, { date: d, items: [], events: [], reports: [] }); return days.get(d); };
    const ev = (at, kind, x) => day(String(at).slice(0, 10)).events.push({ at: String(at).slice(11, 16), kind, ...x });

    const items = db.prepare("SELECT id, staff_id, item_date, title, memo, done, from_boss, tpl_key FROM report_items" +
      " WHERE staff_id=? AND period IN ('today','tomorrow') AND item_date LIKE ? AND (COALESCE(title,'')<>'' OR COALESCE(memo,'')<>'') ORDER BY item_date, id").all(sid, like);
    for (const it of deco(items)) day(it.item_date).items.push({ id: it.id, title: it.title, tpl_mn: it.tpl_mn, memo: it.memo,
      done: it.done, from_boss: it.from_boss, tpl_key: it.tpl_key, photos: it.photos });   // 화면에 쓰는 칸만 (체크리스트 설명글까지 보내면 너무 큼)

    for (const l of db.prepare("SELECT l.at, l.kind, l.pct, l.note, i.title FROM report_asg_log l JOIN report_items i ON i.id=l.item_id WHERE l.staff_id=? AND l.at LIKE ? ORDER BY l.id").all(sid, like))
      ev(l.at, 'prog', { step: l.kind, pct: l.pct, title: l.title || '', text: l.note || '' });
    for (const a of db.prepare("SELECT at, kind, detail FROM report_activity WHERE staff_id=? AND at LIKE ? AND kind NOT IN (" + SKIP.map(() => '?').join(',') + ") ORDER BY id").all(sid, like, ...SKIP))
    {   // 칸마다 자동 저장이라 같은 날 같은 저장은 한 줄로 묶는다 (처음 시각 + 횟수)
      const same = day(a.at.slice(0, 10)).events.find(e => e.kind === 'save' && e.what === a.kind && e.text === (a.detail || ''));
      if (same) same.n++; else ev(a.at, 'save', { what: a.kind, text: a.detail || '', n: 1 });
    }
    for (const i of db.prepare("SELECT created_at, title, memo FROM report_ideas WHERE staff_id=? AND created_at LIKE ? ORDER BY id").all(sid, like))
      ev(i.created_at, 'idea', { title: i.title, text: i.memo });
    for (const r of db.prepare("SELECT at, text FROM report_daily_reply WHERE staff_id=? AND by_boss=0 AND at LIKE ? ORDER BY id").all(sid, like))
      ev(r.at, 'reply', { text: r.text });
    for (const c of db.prepare("SELECT cdate, created_at, company, person, reply, won_date FROM report_contacts WHERE staff_id=? AND cdate LIKE ? ORDER BY id").all(sid, like))
      day(c.cdate).events.push({ at: String(c.created_at || '').slice(11, 16), kind: 'contact', title: [c.company, c.person].filter(Boolean).join(' · '), text: c.reply || '', won: !!c.won_date });
    for (const a of db.prepare("SELECT work_date, check_in, check_out FROM report_attendance WHERE staff_id=? AND work_date LIKE ?").all(sid, like))
      day(a.work_date).work = { in: a.check_in, out: a.check_out };

    // 일일보고 세 가지 — drecent.js drcEntry / staffdaily.js sdrEntryHtml 이 그대로 그린다
    const fields = new Map(db.prepare("SELECT id, name FROM report_daily_field").all().map(f => [String(f.id), f.name]));
    const rep = (kind, r, data) => day(r.rdate).reports.push({ kind, id: r.id, site: r.site, staff_id: sid, name: who.name, rdate: r.rdate,
      at: kind === 'staff' ? String(r.at || '').slice(11, 16) : r.at, data, replies: replies.of(kind, r.id, req) });
    for (const r of db.prepare("SELECT id, site, rdate, at, data FROM report_daily_log WHERE staff_id=? AND rdate LIKE ? ORDER BY id").all(sid, like)) {
      const data = parse(r.data);
      if (data.custom && typeof data.custom === 'object') data.custom = Object.entries(data.custom).filter(([, v]) => v != null && String(v).trim() !== '')
        .map(([k, v]) => ({ name: fields.get(String(k).replace(/^x/, '')) || k, value: v }));
      rep('site', r, data);
    }
    for (const r of db.prepare("SELECT id, rdate, at, data FROM report_gm_daily WHERE staff_id=? AND rdate LIKE ? ORDER BY id").all(sid, like)) rep('gm', r, parse(r.data));
    for (const r of db.prepare("SELECT id, rdate, at, data FROM report_staff_daily WHERE staff_id=? AND rdate LIKE ? ORDER BY id").all(sid, like)) rep('staff', r, parse(r.data));

    const list = [...days.values()].sort((a, b) => b.date.localeCompare(a.date));
    for (const d of list) d.events.sort((a, b) => a.at.localeCompare(b.at));
    res.json({ month, staff: who, days: list });
  });
};
