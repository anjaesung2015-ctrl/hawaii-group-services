'use strict';
// 📦 재고 (2026-12-24 대표 요청)
//   장소·품목·기준 수량·현재 수량 → 주문 수량(기준-현재)과 상태는 자동 계산해서 내보낸다 (저장 안 함)
//   고치기는 구엔(피트-매니저)만 — 기준 수량을 다른 사람이 채우지 않는다. 비어 있으면 '입력 필요'
//   보기: 대표·총매니저·구엔 = 두 곳, 센터 매니저 = 센터
//   직원: 「부족해요」 한 줄(+ 재고 줄에 올린 사진) → 구엔에게 폰 알림
const KEEPER_JOB = '피트-매니저';
const SITES = ['피트니스', '센터'];
const LOW = 0.3;   // 기준의 30% 이하면 바로 주문

// 구엔에게 보내는 재고 체크리스트 줄인가 (개수·부족 사진)
const isStockLine = (key) => /구엔에게/.test(key || '') && /재고|소모품|부족|세어/.test(key || '');
const round = n => Math.round(n * 100) / 100;

function calc(base, cur) {
  if (base == null) return { order: null, status: 'need_base' };
  if (cur == null) return { order: null, status: 'need_cur' };
  if (cur >= base) return { order: 0, status: 'ok' };
  return { order: round(base - cur), status: cur <= base * LOW ? 'now' : 'order' };
}
// '' · null = 비움, 숫자 아니거나 음수면 undefined
function num(v) {
  if (v === null || v === undefined || String(v).trim() === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 && n <= 1e6 ? round(n) : undefined;
}

module.exports = function mountStock(router, db, { bizToday, chk, staffScope, notify }) {
  db.exec(`CREATE TABLE IF NOT EXISTS report_stock (
    id INTEGER PRIMARY KEY AUTOINCREMENT, site TEXT NOT NULL, name TEXT NOT NULL, unit TEXT,
    base_qty REAL, cur_qty REAL, active INTEGER NOT NULL DEFAULT 1,
    updated_by TEXT, updated_at TEXT DEFAULT (datetime('now','localtime')))`);
  db.exec(`CREATE TABLE IF NOT EXISTS report_stock_lack (
    id INTEGER PRIMARY KEY AUTOINCREMENT, staff_id INTEGER NOT NULL, site TEXT, text TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now','localtime')), done_at TEXT)`);

  const jobOf = (req) => req.rsess.isBoss ? null : (db.prepare("SELECT job FROM report_users WHERE id=? AND is_active=1").get(Number(req.rsess.staff_id)) || {}).job || null;
  const isKeeper = (req) => jobOf(req) === KEEPER_JOB;
  function sitesOf(req) {
    if (req.rsess.isBoss || isKeeper(req)) return SITES;
    const s = staffScope(req);
    return s ? SITES.filter(x => (s.sites || []).includes(x)) : [];
  }
  function tell(text) {
    if (!notify) return;
    for (const u of db.prepare("SELECT id FROM report_users WHERE is_active=1 AND role='staff' AND job=?").all(KEEPER_JOB)) {
      Promise.resolve().then(() => notify(u.id, text, '📦 재고 부족 / Бараа дутуу', { link: 'stock:' })).catch(() => {});
    }
  }

  router.get('/stock', (req, res) => {
    const sites = sitesOf(req);
    if (!sites.length) return res.status(403).json({ error: 'manager_only' });
    const marks = sites.map(() => '?').join(',');
    const items = db.prepare(`SELECT id, site, name, unit, base_qty, cur_qty, updated_by, updated_at FROM report_stock WHERE active=1 AND site IN (${marks}) ORDER BY site DESC, name`).all(...sites)
      .map(r => ({ ...r, ...calc(r.base_qty, r.cur_qty) }));
    const lacks = db.prepare(`SELECT l.id, l.site, l.text, l.created_at, l.done_at, u.name FROM report_stock_lack l LEFT JOIN report_users u ON u.id=l.staff_id
      WHERE l.site IN (${marks}) AND (l.done_at IS NULL OR l.done_at >= datetime('now','localtime','-3 days')) ORDER BY l.done_at IS NOT NULL, l.id DESC LIMIT 60`).all(...sites);
    // 직원이 체크리스트로 보낸 개수·사진 (최근 7일)
    const [y, m, d] = bizToday().split('-').map(Number);
    const from = new Date(Date.UTC(y, m - 1, d - 6)).toISOString().slice(0, 10);
    const ph = db.prepare("SELECT id, substr(taken_at,12,5) at FROM report_photos WHERE item_id=? ORDER BY id");
    const sent = chk.decorate(db.prepare("SELECT i.id, i.item_date, i.title, i.memo, i.done, i.tpl_key, u.name, u.job FROM report_items i JOIN report_users u ON u.id=i.staff_id WHERE i.item_date>=? AND i.tpl_key LIKE '%구엔에게%' ORDER BY i.item_date DESC, i.id").all(from))
      .filter(i => isStockLine(i.tpl_key) && sites.includes((chk.job(String(i.tpl_key).split('|')[0]) || {}).site))
      .map(i => ({ id: i.id, date: i.item_date, name: i.name, site: chk.job(i.tpl_key.split('|')[0]).site, title: i.title, title_mn: i.tpl_mn || null, memo: i.memo || '', done: i.done, photos: ph.all(i.id) }))
      .filter(i => i.photos.length || i.memo.trim());
    res.json({ can_edit: isKeeper(req), sites, items, lacks, sent });
  });

  router.post('/stock/items', (req, res) => {
    if (!isKeeper(req)) return res.status(403).json({ error: 'keeper_only' });
    const b = req.body || {};
    const name = String(b.name || '').trim().slice(0, 80), base = num(b.base_qty), cur = num(b.cur_qty);
    if (!SITES.includes(b.site)) return res.status(400).json({ error: 'bad_site' });
    if (!name) return res.status(400).json({ error: 'name_required' });
    if (base === undefined || cur === undefined) return res.status(400).json({ error: 'bad_number' });
    if (db.prepare("SELECT 1 FROM report_stock WHERE active=1 AND site=? AND name=?").get(b.site, name)) return res.status(409).json({ error: 'duplicate' });
    const r = db.prepare("INSERT INTO report_stock (site, name, unit, base_qty, cur_qty, updated_by) VALUES (?,?,?,?,?,?)")
      .run(b.site, name, String(b.unit || '').trim().slice(0, 12) || null, base, cur, req.rsess.name || null);
    res.json({ ok: true, id: r.lastInsertRowid });
  });
  router.patch('/stock/items/:id', (req, res) => {
    if (!isKeeper(req)) return res.status(403).json({ error: 'keeper_only' });
    const it = db.prepare("SELECT * FROM report_stock WHERE id=? AND active=1").get(Number(req.params.id));
    if (!it) return res.status(404).json({ error: 'not_found' });
    const b = req.body || {};
    const base = 'base_qty' in b ? num(b.base_qty) : it.base_qty, cur = 'cur_qty' in b ? num(b.cur_qty) : it.cur_qty;
    if (base === undefined || cur === undefined) return res.status(400).json({ error: 'bad_number' });
    db.prepare("UPDATE report_stock SET base_qty=?, cur_qty=?, updated_by=?, updated_at=datetime('now','localtime') WHERE id=?").run(base, cur, req.rsess.name || null, it.id);
    res.json({ ok: true, base_qty: base, cur_qty: cur, ...calc(base, cur) });
  });
  // 목록에서 빼기 — 지우지 않고 숨긴다
  router.delete('/stock/items/:id', (req, res) => {
    if (!isKeeper(req)) return res.status(403).json({ error: 'keeper_only' });
    const n = db.prepare("UPDATE report_stock SET active=0, updated_by=?, updated_at=datetime('now','localtime') WHERE id=? AND active=1").run(req.rsess.name || null, Number(req.params.id)).changes;
    res.status(n ? 200 : 404).json(n ? { ok: true } : { error: 'not_found' });
  });

  // 직원 「부족해요」
  router.get('/stock/lack', (req, res) => {
    if (req.rsess.isBoss) return res.json([]);
    res.json(db.prepare("SELECT id, text, created_at, done_at FROM report_stock_lack WHERE staff_id=? AND created_at >= datetime('now','localtime','-7 days') ORDER BY id DESC LIMIT 5").all(Number(req.rsess.staff_id)));
  });
  router.post('/stock/lack', (req, res) => {
    const j = chk.job(jobOf(req));
    if (!j) return res.status(403).json({ error: 'staff_only' });
    const text = String((req.body || {}).text || '').trim().slice(0, 200);
    if (!text) return res.status(400).json({ error: 'text_required' });
    const r = db.prepare("INSERT INTO report_stock_lack (staff_id, site, text) VALUES (?,?,?)").run(Number(req.rsess.staff_id), j.site, text);
    tell(`${j.site} · ${req.rsess.name || ''}\n→ ${text}`);
    res.json({ ok: true, id: r.lastInsertRowid });
  });
  router.post('/stock/lack/:id/done', (req, res) => {
    if (!isKeeper(req)) return res.status(403).json({ error: 'keeper_only' });
    db.prepare("UPDATE report_stock_lack SET done_at=CASE WHEN ? THEN datetime('now','localtime') END WHERE id=?").run((req.body || {}).on === false ? 0 : 1, Number(req.params.id));
    res.json({ ok: true });
  });

  // 재고 줄에 첫 사진이 올라오면 알린다 (한 줄에 한 번)
  function onPhoto(item) {
    if (!isStockLine(item.tpl_key)) return;
    if (db.prepare("SELECT COUNT(*) n FROM report_photos WHERE item_id=?").get(item.id).n !== 1) return;
    const name = (db.prepare("SELECT name FROM report_users WHERE id=?").get(item.staff_id) || {}).name || '';
    const j = chk.job(item.tpl_key.split('|')[0]);
    tell(`📷 ${j ? j.site : ''} · ${name}\n→ ${item.title}`);
  }
  // 재고 줄의 사진은 구엔이 센터 것도 본다
  function canSeePhoto(req, p) {
    if (!isKeeper(req)) return false;
    return isStockLine((db.prepare("SELECT tpl_key FROM report_items WHERE id=?").get(p.item_id) || {}).tpl_key);
  }
  return { onPhoto, canSeePhoto };
};
module.exports.calc = calc;
module.exports.isStockLine = isStockLine;
