'use strict';
// 지시 진행 상황 (2026-12-10 대표 요청: "지시를 하면 직원들이 진행중인지 끝났는지 알 수 있게 — 서류일·프로젝트는 하루에 끝내기 힘드니까,
//   그리고 진행상황을 한눈에에서 볼 수 있게")
//   상태: 안 시작(prog_state NULL) → 진행중('doing', prog_pct 0~100, 메모) → 완료(done=1, 기존 체크)
//   진행 기록은 report_asg_log 에 쌓인다 (시작·진행·완료·다시 열기). 마감일(due_date)은 지시할 때 고를 수 있다.
//   못 끝낸 지시는 원래대로 완료할 때까지 매일 '오늘'에 따라온다(carryOver).
// 아침 자동 지시 — 하루짜리라 진행 상황 목록에서 뺀다 (「오늘 매니저 지시 12/05 / …」, 예전 몽골어 제목 「Өнөөдрийн менежерийн ажил (12/04) …」)
const AUTO_RE = /^.{0,30}(오늘 매니저 지시|Өнөөдрийн менежерийн ажил)/;

module.exports = function mountAsgProgress(router, db, { bizToday, managesOwner, staffScope }) {
  const cols = db.prepare("PRAGMA table_info(report_items)").all().map(c => c.name);
  for (const [c, type] of [['prog_state', 'TEXT'], ['prog_pct', 'INTEGER'], ['due_date', 'TEXT']]) {
    if (!cols.includes(c)) db.exec(`ALTER TABLE report_items ADD COLUMN ${c} ${type}`);
  }
  db.exec(`CREATE TABLE IF NOT EXISTS report_asg_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    item_id INTEGER NOT NULL,
    staff_id INTEGER,
    at TEXT DEFAULT (datetime('now','localtime')),
    kind TEXT NOT NULL,
    pct INTEGER,
    note TEXT
  )`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_asg_log ON report_asg_log(item_id)`);
  const logIt = (itemId, staffId, kind, pct, note) => db.prepare("INSERT INTO report_asg_log (item_id, staff_id, kind, pct, note) VALUES (?,?,?,?,?)")
    .run(itemId, staffId || null, kind, pct ?? null, note || null);
  const sidOf = (req) => req.rsess.isBoss && !req.rsess.admin ? null : Number(req.rsess.staff_id);

  // 완료 체크(기존 PATCH /items/:id {done})가 성공하면 지시는 기록을 남긴다
  router.use((req, res, next) => {
    const m = req.method === 'PATCH' && /^\/items\/(\d+)$/.exec(req.path);
    if (!m || !req.body || !('done' in req.body)) return next();
    const before = db.prepare("SELECT id, from_boss, done FROM report_items WHERE id=?").get(Number(m[1]));
    if (!before || !before.from_boss) return next();
    const json = res.json.bind(res);
    res.json = (b) => {
      try {
        const want = req.body.done ? 1 : 0;
        if (res.statusCode < 300 && b && b.ok && want !== before.done) {
          if (want) db.prepare("UPDATE report_items SET prog_pct=100 WHERE id=?").run(before.id);
          logIt(before.id, sidOf(req), want ? 'done' : 'reopen', want ? 100 : null, null);
        }
      } catch (e) { console.error('[asgprog] 완료 기록 실패', e.message); }
      return json(b);
    };
    next();
  });

  // 진행 상황 올리기 — 받은 사람 본인, 대표, 그 사람을 맡은 매니저
  //   { pct?: 0~100, note?: '...' } → 진행중으로 바꾸고 기록. 처음이면 'start'.
  router.post('/items/:id/progress', (req, res) => {
    const it = db.prepare("SELECT * FROM report_items WHERE id=?").get(Number(req.params.id));
    if (!it) return res.status(404).json({ error: 'not_found' });
    if (!it.from_boss) return res.status(400).json({ error: 'not_assigned' });
    const mine = !req.rsess.isBoss && it.staff_id === Number(req.rsess.staff_id);
    if (!mine && !req.rsess.isBoss && !managesOwner(req, it.staff_id)) return res.status(403).json({ error: 'forbidden' });
    if (it.done) return res.status(400).json({ error: 'already_done' });
    const b = req.body || {};
    let pct = null;
    if (b.pct != null && b.pct !== '') {
      pct = Math.round(Number(b.pct));
      if (!Number.isFinite(pct) || pct < 0 || pct > 100) return res.status(400).json({ error: 'bad_pct' });
    }
    const note = String(b.note || '').trim().slice(0, 1000);
    const first = it.prog_state !== 'doing';
    if (!first && pct == null && !note) return res.status(400).json({ error: 'no_changes' });
    db.prepare("UPDATE report_items SET prog_state='doing', prog_pct=COALESCE(?, prog_pct), updated_at=datetime('now','localtime') WHERE id=?").run(pct, it.id);
    logIt(it.id, sidOf(req), first ? 'start' : 'note', pct, note);
    res.json({ ok: true, state: 'doing', pct: pct ?? it.prog_pct ?? null });
  });

  // 마감일 바꾸기 — 대표, 보낸 매니저
  router.patch('/items/:id/due', (req, res) => {
    const it = db.prepare("SELECT * FROM report_items WHERE id=?").get(Number(req.params.id));
    if (!it || !it.from_boss) return res.status(404).json({ error: 'not_found' });
    const sender = req.rsess.isBoss || (it.asg_by != null && it.asg_by === Number(req.rsess.staff_id));
    if (!sender) return res.status(403).json({ error: 'forbidden' });
    const due = String((req.body || {}).due_date || '');
    if (due && !/^\d{4}-\d{2}-\d{2}$/.test(due)) return res.status(400).json({ error: 'bad_date' });
    db.prepare("UPDATE report_items SET due_date=? WHERE id=?").run(due || null, it.id);
    res.json({ ok: true });
  });

  // 진행 기록 한 건
  router.get('/items/:id/progress', (req, res) => {
    const it = db.prepare("SELECT id, staff_id, from_boss FROM report_items WHERE id=?").get(Number(req.params.id));
    if (!it || !it.from_boss) return res.status(404).json({ error: 'not_found' });
    const mine = !req.rsess.isBoss && it.staff_id === Number(req.rsess.staff_id);
    if (!mine && !req.rsess.isBoss && !managesOwner(req, it.staff_id)) return res.status(403).json({ error: 'forbidden' });
    res.json({ logs: logsOf(it.id) });
  });
  const logsOf = (id) => db.prepare("SELECT l.at, l.kind, l.pct, l.note, u.name FROM report_asg_log l LEFT JOIN report_users u ON u.id=l.staff_id WHERE l.item_id=? ORDER BY l.id DESC").all(id)
    .map(l => ({ ...l, name: l.name || null }));

  // 지시 진행 상황 모아 보기 — 대표: 모든 지시, 매니저·총매니저: 자기가 보냈거나 맡은 사람이 받은 것
  //   안 끝난 것 전부 + 최근 30일 안에 끝난 것(2026-12-15: 7→30, 한눈에 그래프의 마무리 건수). 아침 자동 지시는 뺀다.
  router.get('/asg-progress', (req, res) => {
    const scope = staffScope(req);
    if (!scope) return res.status(403).json({ error: 'manager_only' });
    const today = bizToday();
    const since = new Date(Date.parse(today + 'T00:00:00Z') - 30 * 86400000).toISOString().slice(0, 10);
    const rows = db.prepare(
      "SELECT i.id, i.staff_id, u.name, u.job, i.item_date, i.title, i.memo, i.done, i.prog_state, i.prog_pct, i.due_date, i.asg_by, s.name AS by_name, i.updated_at" +
      " FROM report_items i JOIN report_users u ON u.id=i.staff_id LEFT JOIN report_users s ON s.id=i.asg_by" +
      " WHERE i.from_boss=1 AND (i.done=0 OR substr(COALESCE(i.updated_at, i.item_date),1,10) >= ?) ORDER BY i.item_date, i.id"
    ).all(since).filter(r => !AUTO_RE.test(r.title || ''));
    const mine = Number(req.rsess.staff_id);
    const list = scope.all ? rows : rows.filter(r => r.asg_by === mine || r.staff_id === mine || managesOwner(req, r.staff_id));
    const lastQ = db.prepare("SELECT at, kind, pct, note FROM report_asg_log WHERE item_id=? ORDER BY id DESC LIMIT 1");
    const noteQ = db.prepare("SELECT at, note FROM report_asg_log WHERE item_id=? AND COALESCE(note,'')<>'' ORDER BY id DESC LIMIT 1");
    const dayN = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
    const items = list.map(r => {
      const state = r.done ? 'done' : (r.prog_state === 'doing' ? 'doing' : 'todo');
      return { ...r, state, days: dayN(r.item_date, today) + 1, overdue: !r.done && !!r.due_date && r.due_date < today,
        last: lastQ.get(r.id) || null, last_note: noteQ.get(r.id) || null };
    });
    const sum = { todo: 0, doing: 0, done: 0, overdue: 0 };
    for (const i of items) { sum[i.state]++; if (i.overdue) sum.overdue++; }
    res.json({ today, items, summary: sum });
  });

  return { logsOf };
};
module.exports.AUTO_RE = AUTO_RE;
