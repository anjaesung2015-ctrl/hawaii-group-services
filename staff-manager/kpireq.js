'use strict';
// KPI·일일보고 추가 항목 수정·삭제 + 대표 승인 (2026-12-18 대표: "KPI B2B 지울 수 있게, 수정도. 지울 때나 수정할 때 나한테 인증을 받아야")
//   대상: 월간 추가 KPI(report_kpi_custom, 키 x<id>) · 일일보고 추가 항목(report_daily_field, 키 f<id>)
//         · 주간 추가 KPI(report_weekly_custom, 키 w<id>) — 2026-12-18 대표 "주간 항목도 똑같이"
//   - 대표가 하면 바로 적용
//   - 매니저가 대표가 추가한 항목(by_boss=1, B2B 칸 전부)을 고치거나 지우면 → 요청으로 저장, 대표에게 알림 → 대표 승인해야 적용
//   - 매니저가 자기가 추가한 항목은 바로 적용 (예전 빼기와 같음)
//   KPI 와 일일보고 칸이 연결돼 있으면(report_kpi_custom.dfield) 이름·단위·삭제를 둘 다에 같이 적용한다.
module.exports = function mountKpiReq(router, db, { bizToday, whoSees, notify, bossRowId }) {
  db.exec(`CREATE TABLE IF NOT EXISTS report_kpi_req (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL,          -- 'kpi' | 'field' | 'week'
    ref_id INTEGER NOT NULL,
    site TEXT,
    action TEXT NOT NULL,        -- 'edit' | 'del'
    data TEXT,                   -- edit: {name, unit, target} / 요청 때 원래 값 old
    staff_id INTEGER,
    status TEXT NOT NULL DEFAULT 'wait',   -- wait | ok | no | gone(항목이 이미 없어짐)
    note TEXT,
    created_at TEXT DEFAULT (datetime('now','localtime')),
    decided_at TEXT
  )`);

  const TBL = { kpi: 'report_kpi_custom', field: 'report_daily_field', week: 'report_weekly_custom' };
  const HAS_TARGET = { kpi: true, week: true };
  const KIND_KO = { kpi: '월간 KPI', field: '일일보고 칸', week: '주간 KPI' };
  // 이번 주 월요일 (주간 KPI 이번 주 목표)
  const thisMonday = () => { const d = new Date(bizToday() + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - (d.getUTCDay() + 6) % 7); return d.toISOString().slice(0, 10); };
  const toNum = v => {
    if (v === null || v === undefined || String(v).trim() === '') return null;
    const n = Number(String(v).replace(/[,\s₮%]/g, ''));
    return Number.isFinite(n) ? n : undefined;
  };
  const itemOf = (kind, id) => TBL[kind] ? db.prepare(`SELECT * FROM ${TBL[kind]} WHERE id=? AND is_active=1`).get(Number(id)) : null;
  const linkedKpi = fid => db.prepare("SELECT * FROM report_kpi_custom WHERE dfield=? AND is_active=1").all(Number(fid));
  const nameOf = id => db.prepare("SELECT name FROM report_users WHERE id=?").get(Number(id))?.name || '?';
  const meId = req => req.rsess.isBoss ? null : Number(req.rsess.staff_id);
  const label = (kind, it) => `${KIND_KO[kind]} 「${it.name}」(${it.site})`;

  // 받은 값 정리 — 빈 칸은 그대로 두기
  function cleanEdit(kind, it, b) {
    const d = {};
    if (b.name != null && String(b.name).trim()) d.name = String(b.name).trim().slice(0, 40);
    if (b.unit != null) d.unit = String(b.unit).trim().slice(0, 10);
    if (HAS_TARGET[kind] && b.target !== undefined) {
      const t = toNum(b.target);
      if (t === undefined) return { error: 'bad_number' };
      d.target = t;
    }
    for (const k of Object.keys(d)) if (d[k] === (it[k] ?? (k === 'unit' ? '' : null))) delete d[k];
    if (!Object.keys(d).length) return { error: 'no_change' };
    return { d };
  }

  function apply(kind, id, action, d) {
    const it = itemOf(kind, id);
    if (!it) return false;
    const month = bizToday().slice(0, 7);
    if (kind === 'week') {   // 주간 KPI — 연결된 칸 없음. 목표는 기본 목표 + 이번 주에 저장된 목표
      db.transaction(() => {
        if (action === 'del') { db.prepare("UPDATE report_weekly_custom SET is_active=0 WHERE id=?").run(it.id); return; }
        if ('name' in d) db.prepare("UPDATE report_weekly_custom SET name=? WHERE id=?").run(d.name, it.id);
        if ('unit' in d) db.prepare("UPDATE report_weekly_custom SET unit=? WHERE id=?").run(d.unit, it.id);
        if ('target' in d) {
          db.prepare("UPDATE report_weekly_custom SET target=? WHERE id=?").run(d.target, it.id);
          const w = db.prepare("SELECT id, custom FROM report_weekly WHERE site=? AND week_start=?").get(it.site, thisMonday());
          let c = {}; try { c = JSON.parse(w && w.custom || '{}') || {}; } catch (e) { c = {}; }
          if (w && c['w' + it.id]) { c['w' + it.id].target = d.target; db.prepare("UPDATE report_weekly SET custom=? WHERE id=?").run(JSON.stringify(c), w.id); }
        }
      })();
      return true;
    }
    // 같이 움직일 짝: KPI ↔ 연결된 일일보고 칸
    const kpis = kind === 'kpi' ? [it] : linkedKpi(it.id);
    const fids = kind === 'field' ? [it.id] : (it.dfield ? [it.dfield] : []);
    db.transaction(() => {
      if (action === 'del') {
        for (const k of kpis) {
          db.prepare("UPDATE report_kpi_custom SET is_active=0 WHERE id=?").run(k.id);
          db.prepare("DELETE FROM report_kpi_month WHERE kpi=? AND month>=?").run('x' + k.id, month);
        }
        for (const f of fids) db.prepare("UPDATE report_daily_field SET is_active=0 WHERE id=?").run(f);
        return;
      }
      for (const k of kpis) {
        if ('name' in d) db.prepare("UPDATE report_kpi_custom SET name=? WHERE id=?").run(d.name, k.id);
        if ('unit' in d) db.prepare("UPDATE report_kpi_custom SET unit=? WHERE id=?").run(d.unit, k.id);
      }
      if (kind === 'kpi' && 'target' in d) {
        // 기본 목표 + 이번 달(이미 저장된 달이면) 목표도 바꾼다
        db.prepare("UPDATE report_kpi_custom SET target=? WHERE id=?").run(d.target, it.id);
        db.prepare("UPDATE report_kpi_month SET target=?, updated_at=datetime('now','localtime') WHERE kpi=? AND month=?").run(d.target, 'x' + it.id, month);
      }
      for (const f of fids) {
        if ('name' in d) db.prepare("UPDATE report_daily_field SET name=? WHERE id=?").run(d.name, f);
        if ('unit' in d) db.prepare("UPDATE report_daily_field SET unit=? WHERE id=?").run(d.unit, f);
      }
    })();
    return true;
  }

  function describe(kind, it, action, d) {
    if (action === 'del') return `🗑 삭제: ${label(kind, it)}`;
    const ch = [];
    if ('name' in d) ch.push(`이름 「${it.name}」 → 「${d.name}」`);
    if ('unit' in d) ch.push(`단위 ${it.unit || '-'} → ${d.unit || '-'}`);
    if ('target' in d) ch.push(`목표 ${it.target ?? '-'} → ${d.target ?? '-'}`);
    return `✎ 수정: ${label(kind, it)}\n` + ch.join('\n');
  }

  // 수정·삭제 (대표=바로, 매니저=대표 추가 항목이면 요청)
  router.post('/kpi-req', async (req, res) => {
    const b = req.body || {};
    const kind = b.kind, action = b.action;
    if (!TBL[kind] || !['edit', 'del'].includes(action)) return res.status(400).json({ error: 'bad_request' });
    const it = itemOf(kind, b.id);
    if (!it) return res.status(404).json({ error: 'not_found' });
    if (!whoSees(req).includes(it.site)) return res.status(403).json({ error: 'forbidden' });
    let d = {};
    if (action === 'edit') {
      const c = cleanEdit(kind, it, b);
      if (c.error) return res.status(400).json({ error: c.error });
      d = c.d;
    }
    // 주간 추가 KPI는 매니저가 추가한 것도 늘 승인 (2026-12-18 대표 "둘 다")
    // 월간 KPI도 매니저가 추가한 것까지 늘 승인 (2026-12-18 대표 "월간 KPI도 내가 추가한 것도 승인받게"). 일일보고 칸만 매니저 자기 것은 바로
    if (req.rsess.isBoss || (!it.by_boss && kind === 'field')) {
      apply(kind, it.id, action, d);
      return res.json({ ok: true, applied: true });
    }
    // 매니저 → 대표 승인 요청 (같은 항목에 기다리는 요청이 있으면 새 것으로 바꾼다)
    const sid = meId(req);
    db.prepare("UPDATE report_kpi_req SET status='no', note='새 요청으로 바뀜', decided_at=datetime('now','localtime') WHERE kind=? AND ref_id=? AND status='wait'").run(kind, it.id);
    const data = { ...d, old: { name: it.name, unit: it.unit, target: HAS_TARGET[kind] ? it.target : undefined } };
    const r = db.prepare("INSERT INTO report_kpi_req (kind, ref_id, site, action, data, staff_id) VALUES (?,?,?,?,?,?)")
      .run(kind, it.id, it.site, action, JSON.stringify(data), sid);
    if (notify) {
      try {
        await notify(bossRowId(), `✋ ${nameOf(sid)} — 승인 요청\n${describe(kind, it, action, d)}\n\n앱 🔔 또는 머리줄 「✋ 승인」에서 승인·거절`, 'KPI 승인 요청', { link: 'kreq:' + r.lastInsertRowid });
      } catch (e) { /* 알림 실패해도 요청은 저장 */ }
    }
    res.json({ ok: true, requested: true, id: r.lastInsertRowid });
  });

  function rowOut(r) {
    const data = JSON.parse(r.data || '{}');
    const it = db.prepare(`SELECT * FROM ${TBL[r.kind]} WHERE id=?`).get(r.ref_id);
    return { id: r.id, kind: r.kind, ref_id: r.ref_id, site: r.site, action: r.action, status: r.status, note: r.note,
      created_at: r.created_at, decided_at: r.decided_at, by: nameOf(r.staff_id), staff_id: r.staff_id,
      name: it ? it.name : (data.old || {}).name, old: data.old || {}, new: Object.fromEntries(Object.entries(data).filter(([k]) => k !== 'old')) };
  }
  // 목록 — 대표: 기다리는 것 전부 + 최근 결정 20건 / 매니저: 내 요청 30일
  router.get('/kpi-req', (req, res) => {
    if (req.rsess.isBoss) {
      const wait = db.prepare("SELECT * FROM report_kpi_req WHERE status='wait' ORDER BY id").all().map(rowOut);
      const done = db.prepare("SELECT * FROM report_kpi_req WHERE status!='wait' ORDER BY id DESC LIMIT 20").all().map(rowOut);
      return res.json({ boss: true, wait, done });
    }
    if (!whoSees(req).length) return res.status(403).json({ error: 'manager_only' });
    const mine = db.prepare("SELECT * FROM report_kpi_req WHERE staff_id=? AND created_at >= datetime('now','localtime','-30 days') ORDER BY id DESC").all(meId(req)).map(rowOut);
    res.json({ boss: false, wait: mine.filter(r => r.status === 'wait'), done: mine.filter(r => r.status !== 'wait') });
  });

  // 대표 승인·거절
  router.post('/kpi-req/:id/decide', async (req, res) => {
    if (!req.rsess.isBoss) return res.status(403).json({ error: 'boss_only' });
    const r = db.prepare("SELECT * FROM report_kpi_req WHERE id=?").get(Number(req.params.id));
    if (!r) return res.status(404).json({ error: 'not_found' });
    if (r.status !== 'wait') return res.status(400).json({ error: 'already_decided', status: r.status });
    const ok = !!(req.body || {}).ok;
    const note = String((req.body || {}).note || '').trim().slice(0, 300) || null;
    const it = itemOf(r.kind, r.ref_id);
    let status = ok ? 'ok' : 'no';
    if (ok) {
      const data = JSON.parse(r.data || '{}'); delete data.old;
      if (!it || !apply(r.kind, r.ref_id, r.action, data)) status = 'gone';
    }
    db.prepare("UPDATE report_kpi_req SET status=?, note=?, decided_at=datetime('now','localtime') WHERE id=?").run(status, note, r.id);
    if (notify && r.staff_id) {
      const nm = it ? it.name : (JSON.parse(r.data || '{}').old || {}).name;
      const head = status === 'ok' ? '✅ 승인됨 / Зөвшөөрсөн' : status === 'no' ? '❌ 거절됨 / Татгалзсан' : '⚠ 항목이 이미 없음';
      try {
        await notify(r.staff_id, `${head}\n${r.action === 'del' ? '🗑 삭제' : '✎ 수정'} 「${nm}」` + (note ? `\n💬 ${note}` : ''), 'KPI 요청 결과', { link: 'kreq:' + r.id });
      } catch (e) { /* 무시 */ }
    }
    res.json({ ok: true, status });
  });

  return { apply };
};
