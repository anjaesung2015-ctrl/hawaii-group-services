'use strict';
// 마케팅 아이디어 (2026-12-07 대표 요청: "마케팅 아이디어라는 칸을 매니저급 위에", "미가는 매달 새로운 수익사업을 한 개 이상")
//   대표·관리자·매니저·총매니저가 적는다. 같은 사람들끼리 전부 보인다 (서로 아이디어 공유).
//   kind: 'mkt' 마케팅 아이디어 · 'biz' 새 수익사업
//   총매니저는 매달 새 수익사업(biz) 1개 이상이 목표 — goals 에 이번 달 개수가 나온다.
//   매니저가 새로 올리면 대표에게 알림. 대표는 한 줄 코멘트.
module.exports = function mountIdeas(router, db, { bizToday, staffScope, chk, notify, bossRowId, replies }) {
  db.exec(`CREATE TABLE IF NOT EXISTS report_ideas (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    staff_id INTEGER NOT NULL,
    month TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'mkt',
    title TEXT NOT NULL,
    memo TEXT NOT NULL DEFAULT '',
    boss_comment TEXT NOT NULL DEFAULT '',
    created_at TEXT DEFAULT (datetime('now','localtime')),
    updated_at TEXT
  )`);
  // 2026-12-18 대표: "아이디어에 답글을 남기면 저장하고 직원에게 가게" — 답글은 replies.js kind 'idea'(알림 감).
  //   예전 한 줄 코멘트(boss_comment, 알림 없었음)는 대표 답글로 한 번 옮긴다
  if (replies && db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='report_daily_reply'").get()) {
    const old = db.prepare("SELECT id, boss_comment, coalesce(updated_at, created_at) AS at FROM report_ideas WHERE boss_comment<>''").all();
    if (old.length) db.transaction(() => { for (const o of old) {
      db.prepare("INSERT INTO report_daily_reply (kind, ref_id, staff_id, by_boss, at, text) VALUES ('idea',?,?,1,?,?)").run(o.id, bossRowId(), o.at, o.boss_comment);
      db.prepare("UPDATE report_ideas SET boss_comment='' WHERE id=?").run(o.id);
    } })();
  }
  const BIZ_GOAL = 1;
  // 아이디어를 같이 보는 사람 = 매니저·총매니저 (활성)
  const managers = () => db.prepare("SELECT id, job FROM report_users WHERE is_active=1 AND role='staff'").all()
    .filter(u => { const j = chk.job(u.job); return j && (j.role === '매니저' || j.role === '총매니저'); });
  const KINDS = ['mkt', 'biz'];
  const me = req => Number(req.rsess.staff_id) || bossRowId();
  const okMonth = m => /^\d{4}-\d{2}$/.test(String(m || ''));

  router.get('/ideas', (req, res) => {
    if (!staffScope(req)) return res.status(403).json({ error: 'manager_only' });
    const month = okMonth(req.query.month) ? String(req.query.month) : bizToday().slice(0, 7);
    const items = db.prepare("SELECT i.id, i.staff_id, u.name, u.role, i.month, i.kind, i.title, i.memo, i.boss_comment, i.created_at FROM report_ideas i" +
      " LEFT JOIN report_users u ON u.id=i.staff_id WHERE i.month=? ORDER BY i.id DESC").all(month);
    const my = me(req);
    for (const i of items) { i.mine = i.staff_id === my; if (i.role === 'boss') i.name = '대표'; delete i.role; i.replies = replies ? replies.of('idea', i.id, req) : []; }
    // 총매니저: 이번 달 새 수익사업 개수
    const goals = db.prepare("SELECT id, name, job FROM report_users WHERE is_active=1 AND role='staff'").all()
      .filter(u => { const j = chk.job(u.job); return j && j.role === '총매니저'; })
      .map(u => ({ staff_id: u.id, name: u.name, need: BIZ_GOAL, have: items.filter(i => i.staff_id === u.id && i.kind === 'biz').length }));
    res.json({ month, today_month: bizToday().slice(0, 7), items, goals, boss: !!req.rsess.isBoss });
  });

  router.post('/ideas', async (req, res) => {
    if (!staffScope(req)) return res.status(403).json({ error: 'manager_only' });
    const b = req.body || {};
    const title = String(b.title || '').trim().slice(0, 200);
    if (!title) return res.status(400).json({ error: 'title_required' });
    const kind = KINDS.includes(b.kind) ? b.kind : 'mkt';
    const memo = String(b.memo || '').trim().slice(0, 2000);
    const sid = me(req);
    const r = db.prepare("INSERT INTO report_ideas (staff_id, month, kind, title, memo) VALUES (?,?,?,?,?)").run(sid, bizToday().slice(0, 7), kind, title, memo);
    // 알림 — 대표 + 다른 매니저들 (2026-12-18 대표: "마케팅 아이디어를 매니저들이 공유할 수 있게")
    if (notify) {
      const u = db.prepare("SELECT name FROM report_users WHERE id=?").get(sid);
      const who = req.rsess.isBoss ? '대표' : (u ? u.name : '');
      const tag = kind === 'biz' ? '💰 새 수익사업 / Шинэ орлогын санаа' : '💡 마케팅 아이디어 / Маркетингийн санаа';
      const body = `${tag} — ${who}\n${title}` + (memo ? `\n${memo}` : '') + `\n💬 회신으로 의견 주세요 / «Хариулах» дээр санал бичнэ үү`;
      const link = 'idea:' + r.lastInsertRowid + '#idea:' + r.lastInsertRowid;
      const to = new Set(managers().map(m => m.id));
      if (!req.rsess.isBoss) to.add(bossRowId());
      to.delete(sid);
      for (const id of to) { try { await notify(id, body, tag, { link }); } catch (e) { /* 알림 실패해도 저장됨 */ } }
    }
    res.json({ ok: true, id: r.lastInsertRowid });
  });

  router.patch('/ideas/:id', (req, res) => {
    const it = db.prepare("SELECT * FROM report_ideas WHERE id=?").get(Number(req.params.id));
    if (!it) return res.status(404).json({ error: 'not_found' });
    if (!staffScope(req)) return res.status(403).json({ error: 'manager_only' });
    const b = req.body || {};
    if (b.boss_comment !== undefined) {
      if (!req.rsess.isBoss) return res.status(403).json({ error: 'boss_only' });
      db.prepare("UPDATE report_ideas SET boss_comment=?, updated_at=datetime('now','localtime') WHERE id=?").run(String(b.boss_comment).trim().slice(0, 1000), it.id);
    }
    if (b.title !== undefined || b.memo !== undefined || b.kind !== undefined) {
      if (it.staff_id !== me(req)) return res.status(403).json({ error: 'not_yours' });
      const title = b.title !== undefined ? String(b.title).trim().slice(0, 200) : it.title;
      if (!title) return res.status(400).json({ error: 'title_required' });
      db.prepare("UPDATE report_ideas SET title=?, memo=?, kind=?, updated_at=datetime('now','localtime') WHERE id=?")
        .run(title, b.memo !== undefined ? String(b.memo).trim().slice(0, 2000) : it.memo, KINDS.includes(b.kind) ? b.kind : it.kind, it.id);
    }
    res.json({ ok: true });
  });

  router.delete('/ideas/:id', (req, res) => {
    const it = db.prepare("SELECT * FROM report_ideas WHERE id=?").get(Number(req.params.id));
    if (!it) return res.status(404).json({ error: 'not_found' });
    if (!staffScope(req)) return res.status(403).json({ error: 'manager_only' });
    if (!req.rsess.isBoss && it.staff_id !== me(req)) return res.status(403).json({ error: 'not_yours' });
    db.prepare("DELETE FROM report_ideas WHERE id=?").run(it.id);
    res.json({ ok: true });
  });
};
