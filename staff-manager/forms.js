'use strict';
// 📝 체크리스트 줄 안에서 적는 기록 (2026-12-24 대표 요청: 테무진 평일 체크리스트)
//   contact = 하루 3곳 회사 연락 (report_contacts) / sales = 매점 판매 상위·하위 5개 / inspect = 볼·네트·골대·점수판 점검표
//   다 적으면 그 줄이 저절로 완료, 모자라면 미완료. 적는 것은 본인, 보는 것은 대표·총매니저·그 사업장 매니저.
const NEED = 3;
const PARTS = ['ball', 'net', 'goal', 'score'];
const STATES = ['ok', 'fixed', 'broken'];
const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !isNaN(Date.parse(s + 'T00:00:00Z')) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;
const addDays = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const mondayOf = (iso) => addDays(iso, -((new Date(iso + 'T00:00:00Z').getUTCDay() + 6) % 7));
const tx = (v, n) => String(v ?? '').trim().slice(0, n);

module.exports = function mountForms(router, db, { bizToday, chk, staffScope, managesOwner, photos }) {
  db.exec(`CREATE TABLE IF NOT EXISTS report_contacts (
    id INTEGER PRIMARY KEY AUTOINCREMENT, staff_id INTEGER NOT NULL, site TEXT, cdate TEXT NOT NULL,
    company TEXT NOT NULL, person TEXT, phone TEXT, reply TEXT, next_date TEXT, won_date TEXT,
    created_at TEXT DEFAULT (datetime('now','localtime')), updated_at TEXT)`);
  db.exec('CREATE INDEX IF NOT EXISTS idx_contacts_date ON report_contacts(cdate)');
  db.exec(`CREATE TABLE IF NOT EXISTS report_forms (
    item_id INTEGER PRIMARY KEY, staff_id INTEGER NOT NULL, fdate TEXT NOT NULL, kind TEXT NOT NULL, data TEXT NOT NULL,
    updated_at TEXT DEFAULT (datetime('now','localtime')))`);

  const item = id => db.prepare('SELECT * FROM report_items WHERE id=?').get(Number(id));
  const kindOf = it => it && it.tpl_key ? chk.decorate([{ ...it }])[0].tpl_form || null : null;
  const me = req => Number(req.rsess.staff_id);
  const dataOf = id => { const r = db.prepare('SELECT data FROM report_forms WHERE item_id=?').get(id); try { return r ? JSON.parse(r.data) : {}; } catch (e) { return {}; } };
  const dayContacts = (sid, d) => db.prepare('SELECT * FROM report_contacts WHERE staff_id=? AND cdate=? ORDER BY id').all(sid, d);
  const jobRow = sid => chk.job((db.prepare('SELECT job FROM report_users WHERE id=? AND is_active=1').get(sid) || {}).job);
  const canCall = sid => { const j = jobRow(sid); return !!j && j.tasks.some(t => t.photo === 'contact'); };

  function isDone(it, kind) {
    if (kind === 'contact') return dayContacts(it.staff_id, it.item_date).length >= NEED;
    const d = dataOf(it.id);
    if (kind === 'sales') return ['top', 'bottom'].every(k => Array.isArray(d[k]) && d[k].length === 5 && d[k].every(Boolean));
    if (kind === 'inspect') return PARTS.every(k => STATES.includes(d[k])) && (!PARTS.some(k => d[k] === 'broken') || photos.count(it.id) > 0);
    return false;
  }
  function sync(it) {
    const kind = kindOf(it);
    if (!kind) return;
    db.prepare("UPDATE report_items SET done=?, updated_at=datetime('now','localtime') WHERE id=?").run(isDone(it, kind) ? 1 : 0, it.id);
  }
  function syncDay(sid, date) {
    for (const it of db.prepare('SELECT * FROM report_items WHERE staff_id=? AND item_date=? AND tpl_key IS NOT NULL').all(sid, date)) if (kindOf(it) === 'contact') sync(it);
  }

  router.get('/forms/:id', (req, res) => {
    const it = item(req.params.id), kind = kindOf(it);
    if (!kind) return res.status(404).json({ error: 'not_found' });
    const mine = !req.rsess.isBoss && it.staff_id === me(req);
    if (!mine && !req.rsess.isBoss && !managesOwner(req, it.staff_id)) return res.status(403).json({ error: 'forbidden' });
    const out = { kind, edit: mine && it.item_date === bizToday(), today: bizToday() };
    if (kind === 'contact') {
      out.need = NEED;
      out.rows = dayContacts(it.staff_id, it.item_date);
      // 다시 연락할 곳: 다음 연락일이 됐고 아직 성사 안 된 것
      out.due = mine ? db.prepare('SELECT * FROM report_contacts WHERE staff_id=? AND cdate<? AND won_date IS NULL AND next_date IS NOT NULL AND next_date<=? ORDER BY next_date, id LIMIT 30').all(it.staff_id, it.item_date, it.item_date) : [];
      out.past = mine ? db.prepare('SELECT * FROM report_contacts WHERE staff_id=? AND cdate<? ORDER BY cdate DESC, id DESC LIMIT 30').all(it.staff_id, it.item_date).filter(r => !out.due.some(d => d.id === r.id)) : [];
    } else { out.data = dataOf(it.id); out.photos = photos.count(it.id); }
    res.json(out);
  });

  router.put('/forms/:id', (req, res) => {
    const it = item(req.params.id), kind = kindOf(it);
    if (!kind || kind === 'contact') return res.status(404).json({ error: 'not_found' });
    if (req.rsess.isBoss || it.staff_id !== me(req)) return res.status(403).json({ error: 'forbidden' });
    if (it.item_date !== bizToday()) return res.status(403).json({ error: 'past_locked' });
    const b = req.body || {}, d = {};
    if (kind === 'sales') for (const k of ['top', 'bottom']) d[k] = Array.from({ length: 5 }, (_, i) => tx(Array.isArray(b[k]) ? b[k][i] : '', 80));
    else {
      for (const k of PARTS) { if (b[k] && !STATES.includes(b[k])) return res.status(400).json({ error: 'bad_state' }); d[k] = b[k] || ''; }
      d.note = tx(b.note, 500);
    }
    db.prepare(`INSERT INTO report_forms (item_id, staff_id, fdate, kind, data) VALUES (?,?,?,?,?)
      ON CONFLICT(item_id) DO UPDATE SET data=excluded.data, updated_at=datetime('now','localtime')`).run(it.id, it.staff_id, it.item_date, kind, JSON.stringify(d));
    sync(it);
    res.json({ ok: true, done: isDone(it, kind) });
  });

  // ---- 회사 연락 ----
  function fields(b, old) {
    const get = (k, n) => k in b ? tx(b[k], n) : (old ? old[k] || '' : '');
    const f = { company: get('company', 100), person: get('person', 60), phone: get('phone', 40), reply: get('reply', 500), next_date: get('next_date', 10) };
    if (!f.company) return { error: 'company_required' };
    if (!f.phone) return { error: 'phone_required' };
    if (!f.reply) return { error: 'reply_required' };
    if (f.next_date && !isDate(f.next_date)) return { error: 'bad_date' };
    return f;
  }
  router.post('/contacts', (req, res) => {
    if (req.rsess.isBoss || !canCall(me(req))) return res.status(403).json({ error: 'forbidden' });
    const f = fields(req.body || {}), d = bizToday();
    if (f.error) return res.status(400).json(f);
    if (dayContacts(me(req), d).some(r => r.company.toLowerCase() === f.company.toLowerCase())) return res.status(409).json({ error: 'duplicate' });
    const r = db.prepare('INSERT INTO report_contacts (staff_id, site, cdate, company, person, phone, reply, next_date, won_date) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(me(req), jobRow(me(req)).site, d, f.company, f.person, f.phone, f.reply, f.next_date || null, (req.body || {}).won ? d : null);
    syncDay(me(req), d);
    res.json({ ok: true, id: r.lastInsertRowid });
  });
  // 답변·다음 연락일·성사는 나중에도 고친다 (답이 며칠 뒤에 오니까)
  router.patch('/contacts/:id', (req, res) => {
    const c = db.prepare('SELECT * FROM report_contacts WHERE id=?').get(Number(req.params.id));
    if (!c) return res.status(404).json({ error: 'not_found' });
    if (req.rsess.isBoss || c.staff_id !== me(req)) return res.status(403).json({ error: 'forbidden' });
    const b = req.body || {}, f = fields(b, c);
    if (f.error) return res.status(400).json(f);
    const won = 'won' in b ? (b.won ? c.won_date || bizToday() : null) : c.won_date;
    db.prepare("UPDATE report_contacts SET company=?, person=?, phone=?, reply=?, next_date=?, won_date=?, updated_at=datetime('now','localtime') WHERE id=?")
      .run(f.company, f.person, f.phone, f.reply, f.next_date || null, won, c.id);
    res.json({ ok: true });
  });
  // 잘못 적은 것은 그날만 지울 수 있다
  router.delete('/contacts/:id', (req, res) => {
    const c = db.prepare('SELECT * FROM report_contacts WHERE id=?').get(Number(req.params.id));
    if (!c) return res.status(404).json({ error: 'not_found' });
    if (req.rsess.isBoss || c.staff_id !== me(req)) return res.status(403).json({ error: 'forbidden' });
    if (c.cdate !== bizToday()) return res.status(403).json({ error: 'past_locked' });
    db.prepare('DELETE FROM report_contacts WHERE id=?').run(c.id);
    syncDay(c.staff_id, c.cdate);
    res.json({ ok: true });
  });
  // 주간 현황 — 연락 수 = 그 주에 연락한 건, 성사 = 그 주에 성사로 표시한 건
  router.get('/contacts', (req, res) => {
    const s = staffScope(req);
    const sites = req.rsess.isBoss ? chk.sites() : (s && s.sites) || [];
    if (!sites.includes('센터')) return res.status(403).json({ error: 'manager_only' });
    const q = String(req.query.week || bizToday());
    if (!isDate(q)) return res.status(400).json({ error: 'bad_date' });
    const from = mondayOf(q), to = addDays(from, 6), marks = sites.map(() => '?').join(',');
    const rows = db.prepare(`SELECT c.*, u.name FROM report_contacts c LEFT JOIN report_users u ON u.id=c.staff_id
      WHERE c.site IN (${marks}) AND (c.cdate BETWEEN ? AND ? OR c.won_date BETWEEN ? AND ?) ORDER BY c.cdate DESC, c.id DESC`).all(...sites, from, to, from, to);
    const inWeek = d => !!d && d >= from && d <= to;
    res.json({ week: from, to, current: mondayOf(bizToday()), need: NEED, contacts: rows.filter(r => inWeek(r.cdate)).length, won: rows.filter(r => inWeek(r.won_date)).length, rows });
  });
  return { isDone, sync };
};
