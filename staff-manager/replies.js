'use strict';
// 일일보고 글에 답글 (2026-12-16 대표: "구엔이 여자 사우나 문 고장났다고 올렸는데 그 글에 답을 할 수가 없다")
//   보고 한 건(사업장 보고 report_daily_log · 총매니저 보고 report_gm_daily)마다 답글을 단다.
//   대표가 달면 글 쓴 사람에게 알림, 글 쓴 사람(매니저)이 달면 대표에게 알림. 알림에는 번역(한↔몽)도 붙인다.
//   답글 목록은 GET /daily/recent(대표 한눈에) · GET /daily(일일보고 탭 「저장된 것」) 각 글에 replies 로 붙는다.
module.exports = function mountReplies(router, db, { notify, bossRowId, staffScope, translateAll, chk }) {
  db.exec(`CREATE TABLE IF NOT EXISTS report_daily_reply (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL,            -- 'site' (report_daily_log) | 'gm' (report_gm_daily)
    ref_id INTEGER NOT NULL,
    staff_id INTEGER,              -- 단 사람 (대표는 대표 행 id)
    by_boss INTEGER DEFAULT 0,
    at TEXT DEFAULT (datetime('now','localtime')),
    text TEXT NOT NULL
  )`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_daily_reply ON report_daily_reply(kind, ref_id)`);
  // kind 'day' = 매니저 그날 체크한 할 일 묶음 (ref_id = 그 사람 id, rdate = 날짜) — 2026-12-16 대표: "미가 체크 목록에도 답글"
  if (!db.prepare("PRAGMA table_info(report_daily_reply)").all().some(c => c.name === 'rdate')) db.exec("ALTER TABLE report_daily_reply ADD COLUMN rdate TEXT");

  const TBL = { site: 'report_daily_log', gm: 'report_gm_daily', day: 'report_users', staff: 'report_staff_daily', idea: 'report_ideas' };   // idea = 마케팅 아이디어 (ideas.js, 2026-12-18)   // staff = 직원 일일보고 (staffdaily.js)
  const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
  const has = t => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(t);
  const meId = req => req.rsess.isBoss ? (req.rsess.admin ? Number(req.rsess.staff_id) : bossRowId()) : Number(req.rsess.staff_id);

  function entryOf(kind, id, date) {
    if (!TBL[kind] || !has(TBL[kind])) return null;
    if (kind === 'day') {
      if (!isDate(date)) return null;
      const u = db.prepare("SELECT id, name FROM report_users WHERE id=?").get(Number(id));
      return u ? { id: u.id, site: '', rdate: date, staff_id: u.id, data: JSON.stringify({ main_work: '체크한 할 일 / Чагталсан ажил' }) } : null;
    }
    if (kind === 'idea') {   // 아이디어 — 날짜는 올린 날, 내용은 제목
      return db.prepare("SELECT id, '' AS site, substr(created_at,1,10) AS rdate, staff_id, json_object('main_work', title) AS data FROM report_ideas WHERE id=?").get(Number(id)) || null;
    }
    const cols = kind === 'site' ? 'id, site, rdate, staff_id, data' : "id, '' AS site, rdate, staff_id, data";
    const e = db.prepare(`SELECT ${cols} FROM ${TBL[kind]} WHERE id=?`).get(Number(id)) || null;
    if (e && kind === 'staff' && chk) {   // 직원 글은 그 직원 직무의 사업장 — 그 사업장 매니저도 답할 수 있게
      const u = db.prepare("SELECT job FROM report_users WHERE id=?").get(e.staff_id);
      const j = u && u.job ? chk.job(u.job) : null;
      e.site = j ? j.site : '';
    }
    return e;
  }
  // 대표 · 글 쓴 본인 · 그 사업장을 맡은 매니저(총매니저는 전부)
  function canSee(req, e, kind) {
    if (req.rsess.isBoss) return true;
    if (Number(e.staff_id) === Number(req.rsess.staff_id)) return true;
    const sc = staffScope(req);
    if (!sc) return false;
    if (sc.all || sc.gm) return true;
    if (kind === 'day') return false;
    if (kind === 'idea') return true;   // 아이디어는 매니저 이상 모두 같이 본다
    return (kind === 'site' || kind === 'staff') && (sc.sites || []).includes(e.site);
  }

  const listStmt = db.prepare(`SELECT r.id, r.ref_id, r.staff_id, r.by_boss, r.at, r.text, u.name FROM report_daily_reply r
    LEFT JOIN report_users u ON u.id=r.staff_id WHERE r.kind=? AND r.ref_id=? AND (r.kind<>'day' OR r.rdate=?) ORDER BY r.id`);
  // 화면용 — req 가 있으면 mine(지울 수 있음) 표시
  function of(kind, refId, req, rdate) {
    const me = req ? meId(req) : null;
    return listStmt.all(kind, Number(refId), rdate || '').map(r => ({
      id: r.id, at: String(r.at || '').slice(5, 16), text: r.text, by_boss: !!r.by_boss,
      name: r.by_boss ? '대표' : (r.name || ''),
      mine: !!req && (req.rsess.isBoss ? !!r.by_boss || Number(r.staff_id) === me : Number(r.staff_id) === me),
    }));
  }

  const parse = s => { try { return JSON.parse(s) || {}; } catch (e) { return {}; } };
  // 알림에 붙일 원문 앞부분 — 어떤 글에 단 답글인지 알 수 있게
  function snippet(e) {
    const d = parse(e.data);
    const s = ['main_work', 'issues', 'done', 'issue', 'repair', 'decision', 'decide', 'tomorrow', 'note', 'check']
      .map(k => d[k]).find(v => v && String(v).trim());
    const t = String(s || '').replace(/\s+/g, ' ').trim();
    return t.length > 70 ? t.slice(0, 70) + '…' : t;
  }
  async function trOf(text, to) {
    if (!translateAll) return '';
    try {
      const m = await Promise.race([translateAll([text], to), new Promise(r => setTimeout(() => r(null), 8000))]);
      return (m && m.get(text)) || '';
    } catch (e) { return ''; }
  }

  router.post('/daily/reply', async (req, res) => {
    const kind = String(req.body?.kind || 'site');
    const text = String(req.body?.text || '').trim();
    if (!TBL[kind]) return res.status(400).json({ error: 'bad_kind' });
    if (!text) return res.status(400).json({ error: 'empty' });
    if (text.length > 2000) return res.status(400).json({ error: 'too_long' });
    const e = entryOf(kind, req.body?.ref_id, req.body?.date);
    if (!e) return res.status(404).json({ error: 'not_found' });
    if (!canSee(req, e, kind)) return res.status(403).json({ error: 'forbidden' });
    const boss = !!req.rsess.isBoss;
    const me = meId(req);
    const rdate = kind === 'day' ? e.rdate : null;
    db.prepare("INSERT INTO report_daily_reply (kind, ref_id, staff_id, by_boss, text, rdate) VALUES (?,?,?,?,?,?)").run(kind, e.id, me, boss ? 1 : 0, text, rdate);
    res.json({ ok: true, replies: of(kind, e.id, req, rdate) });

    // 알림 — 응답은 먼저 보내고 뒤에서 (번역 기다리느라 화면이 멈추지 않게)
    if (!notify) return;
    const [, m, d] = String(e.rdate).split('-').map(Number);
    const where = kind === 'gm' ? '총매니저 보고' : kind === 'day' ? '체크한 일' : kind === 'staff' ? '일일보고' : kind === 'idea' ? '💡 아이디어' : e.site;
    const link = (kind === 'idea' ? 'idea:' + e.id : (kind === 'staff' ? 'staff:' : 'rep:') + e.rdate) + '#' + kind + ':' + e.id;   // # 뒤 = 그 글로 바로 이동 (inbox.js)
    const snip = snippet(e);
    const myName = boss ? '대표' : (db.prepare("SELECT name FROM report_users WHERE id=?").get(me)?.name || '');
    const targets = new Set();
    if (!boss) { const b = bossRowId(); if (b) targets.add(b); }
    if (e.staff_id && Number(e.staff_id) !== me) targets.add(Number(e.staff_id));
    if (kind === 'idea') {   // 아이디어 채팅 — 이미 대화에 낀 매니저들도 (2026-12-18 "매니저들이 공유")
      for (const x of db.prepare("SELECT DISTINCT staff_id FROM report_daily_reply WHERE kind='idea' AND ref_id=? AND by_boss=0").all(e.id))
        if (Number(x.staff_id) !== me) targets.add(Number(x.staff_id));
    }
    if (!targets.size) return;
    const to = /[Ѐ-ӿ]/.test(text) ? 'ko' : 'mn';
    const tr = await trOf(text, to);
    for (const sid of targets) {
      const toBoss = sid === bossRowId();
      const title = boss ? '💬 대표 답글 / Захирлын хариу' : `💬 ${myName} 답글`;
      const body = `${m}/${d} ${where}${kind === 'idea' ? '' : (toBoss ? ' 보고' : ' / тайлан')}${snip ? `\n「${snip}」` : ''}\n→ ${text}` + (tr ? `\n🌐 ${tr}` : '');
      Promise.resolve().then(() => notify(sid, body, title, { link })).catch(() => {});
    }
  });

  // 화면에 떠 있는 글들의 답글을 한꺼번에 — 답글이 달리면 새로고침 없이 바로 보이게 (reply.js 가 15초마다, 2026-12-17)
  //   ?k=site:4,gm:3,staff:7,day:55:2026-12-16 → { 'site:4': [...], ... } (볼 수 없는 글은 빠짐)
  router.get('/daily/replies', (req, res) => {
    const out = {};
    for (const key of String(req.query.k || '').split(',').slice(0, 80)) {
      const [kind, id, date] = key.split(':');
      if (!TBL[kind] || !/^\d+$/.test(id || '')) continue;
      const e = entryOf(kind, id, date);
      if (!e || !canSee(req, e, kind)) continue;
      out[key] = of(kind, e.id, req, kind === 'day' ? e.rdate : null);
    }
    res.json(out);
  });

  router.delete('/daily/reply/:id', (req, res) => {
    const r = db.prepare("SELECT id, kind, ref_id, staff_id, by_boss, rdate FROM report_daily_reply WHERE id=?").get(Number(req.params.id));
    if (!r) return res.status(404).json({ error: 'not_found' });
    const mine = req.rsess.isBoss ? true : (!r.by_boss && Number(r.staff_id) === meId(req));
    if (!mine) return res.status(403).json({ error: 'forbidden' });
    db.prepare("DELETE FROM report_daily_reply WHERE id=?").run(r.id);
    res.json({ ok: true, replies: of(r.kind, r.ref_id, req, r.rdate) });
  });

  return { of };
};
