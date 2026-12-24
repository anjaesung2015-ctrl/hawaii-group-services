'use strict';
// 오늘 미팅 팝업 (2026-12-18 대표: "오늘 미팅할 내용을 팝업처럼 띄워 줘")
//   대표만. 날짜별 미팅 체크리스트(report_meeting.data = { title, sections:[{ title, items:[{ t, done }] }] }).
//   체크는 서버에 저장 → 폰·PC 똑같이 보인다. 화면 public/meeting.js(mt*).
//   자동 채우기(2026-12-18): 화면이 열 때마다 업무보고 데이터로 목록을 만들어 PUT — 줄마다 고정 키(k)로 체크를 이어 받는다.
//   보고 내용(2026-12-24 대표: "직원들이 보고한 내용으로 미팅할 수 있게 자동으로 올려 줘"): 서버가 최근 7일 보고를 모아 한국어로 옮겨 맨 앞에 넣는다.
//     5분마다 새로 고침(tick). 지난 미팅에서 체크한 줄은 다시 안 나오고, 안 한 줄은 7일 동안 계속 나온다.
const DAYS = 7;
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const md = d => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
const parse = s => { try { return JSON.parse(s) || {}; } catch (e) { return {}; } };
// [칸, 이름, 문제·요청인가]
const F_SITE = [['issues', '문제', 1], ['repair', '수리', 1], ['purchase', '구매', 1], ['decision', '결정 필요', 1], ['missing', '빠진 것', 1], ['main_work', '한 일'], ['task_result', '업무 결과'], ['progress', '진행'], ['solved', '해결'], ['tomorrow', '내일'], ['note', '메모']];
const F_ONE = [['issue', '문제·필요한 것', 1], ['issues', '문제', 1], ['done', '한 일'], ['tomorrow', '내일']];
function mountMeeting(router, db, { bizToday, translate }) {
  db.exec(`CREATE TABLE IF NOT EXISTS report_meeting (
    mdate TEXT PRIMARY KEY,
    data TEXT NOT NULL,
    updated_at TEXT DEFAULT (datetime('now','localtime'))
  )`);
  const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
  const load = d => { const r = db.prepare("SELECT data FROM report_meeting WHERE mdate=?").get(d); try { return r ? JSON.parse(r.data) : null; } catch (e) { return null; } };
  const rows = (sql, ...a) => { try { return db.prepare(sql).all(...a); } catch (e) { return []; } };   // 아직 없는 표
  // 보고에서 미팅 줄 만들기 → [{k, who, date, label, text, ask}]
  function collect(date) {
    const from = addDays(date, -DAYS), out = [];
    const put = (k, who, d, label, text, ask) => { const s = String(text || '').trim(); if (s) out.push({ k, who: who || '', date: d, label, text: s.slice(0, 1500), ask: !!ask }); };
    for (const r of rows('SELECT s.id, s.rdate, s.data, u.name FROM report_staff_daily s JOIN report_users u ON u.id=s.staff_id WHERE s.rdate BETWEEN ? AND ?', from, date)) { const d = parse(r.data); for (const [f, l, a] of F_ONE) put(`rp-s${r.id}-${f}`, r.name, r.rdate, l, d[f], a); }
    for (const r of rows('SELECT g.id, g.rdate, g.data, u.name FROM report_gm_daily g JOIN report_users u ON u.id=g.staff_id WHERE g.rdate BETWEEN ? AND ?', from, date)) { const d = parse(r.data); for (const [f, l, a] of F_ONE) put(`rp-g${r.id}-${f}`, r.name, r.rdate, l, d[f], a); }
    for (const r of rows('SELECT d.*, u.name FROM report_daily d LEFT JOIN report_users u ON u.id=d.staff_id WHERE d.rdate BETWEEN ? AND ?', from, date)) for (const [f, l, a] of F_SITE) put(`rp-d${r.id}-${f}`, r.name || r.site, r.rdate, l, r[f], a);
    for (const r of rows("SELECT l.id, substr(l.at,1,10) d, l.note, i.title, u.name FROM report_asg_log l JOIN report_items i ON i.id=l.item_id JOIN report_users u ON u.id=l.staff_id WHERE COALESCE(l.note,'')<>'' AND substr(l.at,1,10) BETWEEN ? AND ?", from, date)) put('rp-a' + r.id, r.name, r.d, '지시 진행', `${String(r.title || '').split('\n')[0].slice(0, 80)}\n→ ${r.note}`);
    for (const r of rows('SELECT l.id, substr(l.created_at,1,10) d, l.text, u.name FROM report_stock_lack l JOIN report_users u ON u.id=l.staff_id WHERE l.done_at IS NULL AND substr(l.created_at,1,10) BETWEEN ? AND ?', from, date)) put('rp-l' + r.id, r.name, r.d, '부족한 물건', r.text, 1);
    for (const r of rows("SELECT i.id, i.item_date d, i.title, i.memo, u.name FROM report_items i JOIN report_users u ON u.id=i.staff_id WHERE i.from_boss=0 AND i.tpl_key IS NOT NULL AND length(trim(COALESCE(i.memo,'')))>3 AND i.memo NOT LIKE '%http%' AND i.item_date BETWEEN ? AND ?", from, date)) put('rp-i' + r.id, r.name, r.d, '체크리스트 메모', `${String(r.title || '').slice(0, 80)}\n→ ${r.memo}`);
    const past = new Set(rows('SELECT data FROM report_meeting WHERE mdate>=? AND mdate<?', addDays(from, -1), date).flatMap(m => (parse(m.data).sections || []).flatMap(s => (s.items || []).filter(i => i.done && i.k).map(i => i.k))));
    return out.filter(x => !past.has(x.k)).sort((a, b) => b.date.localeCompare(a.date) || a.who.localeCompare(b.who));
  }
  async function reportSections(date) {
    const list = collect(date), lines = list.flatMap(x => x.text.split('\n').map(s => s.trim()).filter(Boolean));
    let tr = new Map();
    if (translate && lines.length) try { tr = await translate(lines, 'ko'); } catch (e) { /* 번역 실패 — 원문 그대로 */ }
    const item = x => {
      const ko = x.text.split('\n').map(s => tr.get(s.trim()) || s.trim()).filter(Boolean).join('\n'), t = `${x.who} ${md(x.date)} · ${x.label}: ${ko}`;
      return ko === x.text ? { k: x.k, t } : { k: x.k, t, o: x.text };
    };
    return [['🔴 보고에 나온 문제·요청 — 같이 결정', list.filter(x => x.ask)], ['📝 직원 보고 내용', list.filter(x => !x.ask)]]
      .filter(([, l]) => l.length).map(([title, l]) => ({ title, rep: true, items: l.slice(0, 40).map(item) }));
  }
  const titleOf = d => { const [y, m, n] = d.split('-').map(Number); return `📋 ${m}/${n}(${'일월화수목금토'[new Date(Date.UTC(y, m - 1, n)).getUTCDay()]}) 직원 미팅 · 자동`; };
  const save = (date, m) => db.prepare(`INSERT INTO report_meeting (mdate, data) VALUES (?,?)
      ON CONFLICT(mdate) DO UPDATE SET data=excluded.data, updated_at=datetime('now','localtime')`).run(date, JSON.stringify(m));
  const doneKeys = m => new Set((m ? m.sections || [] : []).flatMap(s => (s.items || []).filter(i => i.done).map(i => i.k ? 'k:' + i.k : i.t)));
  // 5분마다: 오늘 미팅의 보고 부분만 새로 (나머지 줄과 체크는 그대로). 바뀐 게 없으면 안 쓴다
  let busy = false;
  async function tick() {
    if (busy) return false;
    busy = true;
    try {
      const date = bizToday(), reps = await reportSections(date), old = load(date), was = doneKeys(old);
      if (!old && !reps.length) return false;
      const m = { title: (old && old.title) || titleOf(date), sections: [...reps.map(s => ({ ...s, items: s.items.map(i => ({ ...i, done: was.has('k:' + i.k) })) })), ...((old && old.sections) || []).filter(s => !s.rep)] };
      if (JSON.stringify(m) === JSON.stringify(old)) return false;
      save(date, m);
      return true;
    } finally { busy = false; }
  }
  router.meeting = { tick, collect };
  const boss = req => !!(req.rsess && req.rsess.isBoss && !req.rsess.viewAs);

  router.get('/meeting', (req, res) => {
    if (!boss(req)) return res.status(403).json({ error: 'boss_only' });
    const date = isDate(req.query.date) ? req.query.date : bizToday();
    res.json({ date, meeting: load(date) });
  });
  // 미팅 내용 올리기/바꾸기 (대표) — 같은 줄의 체크는 남긴다
  router.put('/meeting', async (req, res) => {
    if (!boss(req)) return res.status(403).json({ error: 'boss_only' });
    const b = req.body || {};
    const date = isDate(b.date) ? b.date : bizToday();
    if (!Array.isArray(b.sections) || !b.sections.length) return res.status(400).json({ error: 'sections_required' });
    let reps = [];
    try { reps = await reportSections(date); } catch (e) { console.error('[meeting] 보고 모으기 오류:', e.message); }
    const wasDone = doneKeys(load(date));   // 번역을 기다린 뒤에 읽어야 그 사이 누른 체크가 안 사라진다
    const m = { title: String(b.title || '').slice(0, 100), sections: [...reps.map(s => ({ ...s, items: s.items.map(i => ({ ...i, done: wasDone.has('k:' + i.k) })) })), ...b.sections.filter(s => s && !s.rep).slice(0, 30).map(s => ({
      title: String(s.title || '').slice(0, 100),
      items: (Array.isArray(s.items) ? s.items : []).slice(0, 60).map(x => {
        const t = String(typeof x === 'string' ? x : (x && x.t) || '').slice(0, 300);
        const k = x && typeof x === 'object' && x.k ? String(x.k).slice(0, 80) : null;
        return k ? { k, t, done: wasDone.has('k:' + k) } : { t, done: wasDone.has(t) };
      }).filter(x => x.t),
    }))] };
    save(date, m);
    res.json({ ok: true, date, meeting: m });
  });
  router.post('/meeting/check', (req, res) => {
    if (!boss(req)) return res.status(403).json({ error: 'boss_only' });
    const b = req.body || {};
    const date = isDate(b.date) ? b.date : bizToday();
    const m = load(date);
    // 줄 키로 찾는다 — 화면을 연 사이 새 보고가 들어오면 순서가 밀린다
    const it = m && (b.k ? (m.sections || []).flatMap(s => s.items || []).find(x => x.k === b.k) : m.sections?.[Number(b.s)]?.items?.[Number(b.i)]);
    if (!it) return res.status(404).json({ error: 'not_found' });
    it.done = !!b.done;
    db.prepare("UPDATE report_meeting SET data=?, updated_at=datetime('now','localtime') WHERE mdate=?").run(JSON.stringify(m), date);
    res.json({ ok: true });
  });
}
module.exports = mountMeeting;
