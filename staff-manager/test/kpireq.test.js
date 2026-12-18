const test = require('node:test');
const assert = require('node:assert');
const Database = require('better-sqlite3');
const express = require('express');
const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');
const createReportRoutes = require('../report-simple');

// 2026-12-18 대표: "KPI B2B 지울 수 있게, 수정도. 지울 때나 수정할 때 나한테 인증을 받아야"
async function withServer(fn) {
  const db = new Database(':memory:');
  db.exec(`CREATE TABLE report_users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, pin_hash TEXT NOT NULL, is_active INTEGER DEFAULT 1)`);
  const sent = [];
  const app = express(); app.use(express.json()); app.use(cookieParser());
  app.use('/api/report', createReportRoutes(db, { secret: 's', bossPw: 'b', today: () => '2026-12-18', notify: async (id, text, title, o) => { sent.push({ id, text, title, link: o && o.link }); return true; } }));
  const add = (n, job) => db.prepare("INSERT INTO report_users (name, pin_hash, role, job) VALUES (?,?,'staff',?)").run(n, 'x', job).lastInsertRowid;
  const ids = { guen: add('구엔', '피트-매니저'), tol: add('톨가', '센터-매니저') };
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api/report`;
  const ck = (id, boss) => 'report_sess=' + jwt.sign(boss ? { isBoss: true, staff_id: 6 } : { staff_id: id, name: 'x', isBoss: false }, 's');
  const call = (m, q, c, b) => fetch(base + q, { method: m, headers: { 'Content-Type': 'application/json', cookie: c }, body: b ? JSON.stringify(b) : undefined });
  try { await fn({ db, call, ck, ids, B: ck(0, true), sent }); } finally { server.close(); }
}
// 대표가 B2B 일일보고 칸 + 연결된 KPI 를 만든다 (운영과 같은 모양)
function seedB2b(db) {
  const f = db.prepare("INSERT INTO report_daily_field (site, name, unit, kind, by_boss) VALUES ('피트니스','B2B 계약','곳','num',1)").run().lastInsertRowid;
  const k = db.prepare("INSERT INTO report_kpi_custom (site, name, unit, target, by_boss, dfield) VALUES ('피트니스','B2B 계약','곳',3,1,?)").run(f).lastInsertRowid;
  db.prepare("INSERT INTO report_kpi_month (site, month, kpi, target, actual) VALUES ('피트니스','2026-12',?,3,1)").run('x' + k);
  return { f, k };
}

test('매니저가 대표 추가 B2B KPI 수정 → 바로 안 바뀌고 대표 승인 요청 + 대표 알림, 승인하면 KPI·일일보고 칸·이번 달 목표 같이 바뀜', async () => {
  await withServer(async ({ db, call, ck, ids, B, sent }) => {
    const { f, k } = seedB2b(db);
    const G = ck(ids.guen);
    const r = await call('POST', '/kpi-req', G, { kind: 'kpi', id: k, action: 'edit', name: 'B2B 기업 계약', target: '5' });
    assert.strictEqual(r.status, 200);
    const j = await r.json();
    assert.ok(j.requested && !j.applied);
    assert.strictEqual(db.prepare("SELECT name FROM report_kpi_custom WHERE id=?").get(k).name, 'B2B 계약');   // 아직 그대로
    const bossMsg = sent.find(s => s.title === 'KPI 승인 요청');
    assert.ok(bossMsg && /구엔/.test(bossMsg.text) && /B2B 기업 계약/.test(bossMsg.text) && bossMsg.link === 'kreq:' + j.id);

    // 대표 목록에 보임, 매니저 목록엔 내 요청
    const bl = await (await call('GET', '/kpi-req', B)).json();
    assert.strictEqual(bl.wait.length, 1);
    assert.deepStrictEqual([bl.wait[0].by, bl.wait[0].new.name, bl.wait[0].new.target, bl.wait[0].old.target], ['구엔', 'B2B 기업 계약', 5, 3]);
    assert.strictEqual((await (await call('GET', '/kpi-req', G)).json()).wait.length, 1);

    // 매니저는 승인 못 함
    assert.strictEqual((await call('POST', `/kpi-req/${j.id}/decide`, G, { ok: true })).status, 403);
    const d = await (await call('POST', `/kpi-req/${j.id}/decide`, B, { ok: true, note: '좋아요' })).json();
    assert.strictEqual(d.status, 'ok');
    assert.deepStrictEqual(db.prepare("SELECT name, target FROM report_kpi_custom WHERE id=?").get(k), { name: 'B2B 기업 계약', target: 5 });
    assert.strictEqual(db.prepare("SELECT name FROM report_daily_field WHERE id=?").get(f).name, 'B2B 기업 계약');
    assert.strictEqual(db.prepare("SELECT target FROM report_kpi_month WHERE kpi=?").get('x' + k).target, 5);
    assert.ok(sent.some(s => s.id === ids.guen && /승인됨/.test(s.text) && /좋아요/.test(s.text)));
    // 두 번 결정 안 됨
    assert.strictEqual((await call('POST', `/kpi-req/${j.id}/decide`, B, { ok: false })).status, 400);
  });
});

test('매니저 삭제 요청 → 거절하면 그대로, 다시 요청 후 승인하면 KPI·연결 칸 둘 다 빠지고 이번 달 값 삭제', async () => {
  await withServer(async ({ db, call, ck, ids, B, sent }) => {
    const { f, k } = seedB2b(db);
    const G = ck(ids.guen);
    const a = await (await call('POST', '/kpi-req', G, { kind: 'field', id: f, action: 'del' })).json();
    assert.ok(a.requested);
    await call('POST', `/kpi-req/${a.id}/decide`, B, { ok: false });
    assert.strictEqual(db.prepare("SELECT is_active FROM report_daily_field WHERE id=?").get(f).is_active, 1);
    assert.ok(sent.some(s => s.id === ids.guen && /거절됨/.test(s.text)));

    const b = await (await call('POST', '/kpi-req', G, { kind: 'field', id: f, action: 'del' })).json();
    assert.strictEqual((await (await call('POST', `/kpi-req/${b.id}/decide`, B, { ok: true })).json()).status, 'ok');
    assert.strictEqual(db.prepare("SELECT is_active FROM report_daily_field WHERE id=?").get(f).is_active, 0);
    assert.strictEqual(db.prepare("SELECT is_active FROM report_kpi_custom WHERE id=?").get(k).is_active, 0);
    assert.strictEqual(db.prepare("SELECT COUNT(*) n FROM report_kpi_month WHERE kpi=?").get('x' + k).n, 0);
  });
});

test('대표는 바로 적용, 매니저 자기 월간 KPI는 승인 요청·일일보고 칸은 바로, 남의 사업장·바뀐 것 없음·이상한 숫자는 거절, 같은 항목 새 요청은 이전 요청 대체', async () => {
  await withServer(async ({ db, call, ck, ids, B }) => {
    const { k } = seedB2b(db);
    const r = await (await call('POST', '/kpi-req', B, { kind: 'kpi', id: k, action: 'edit', unit: '건' })).json();
    assert.ok(r.applied);
    assert.strictEqual(db.prepare("SELECT unit FROM report_kpi_custom WHERE id=?").get(k).unit, '건');

    const G = ck(ids.guen), T = ck(ids.tol);
    const mine = (await (await call('POST', '/kpi-month/custom', G, { site: '피트니스', name: 'PT', target: 5 })).json()).key.slice(1);
    assert.ok((await (await call('POST', '/kpi-req', G, { kind: 'kpi', id: mine, action: 'edit', name: 'PT 등록' })).json()).requested);   // 월간도 자기 것까지 승인 (2026-12-18)
    const fmine = (await (await call('POST', '/daily/field', G, { site: '피트니스', name: '방문' })).json()).key.slice(1);
    assert.ok((await (await call('POST', '/kpi-req', G, { kind: 'field', id: fmine, action: 'edit', name: '방문자' })).json()).applied);   // 일일보고 칸 자기 것은 바로
    assert.strictEqual((await call('POST', '/kpi-req', T, { kind: 'kpi', id: k, action: 'del' })).status, 403);
    assert.strictEqual((await call('POST', '/kpi-req', G, { kind: 'kpi', id: k, action: 'edit', name: 'B2B 계약' })).status, 400);
    assert.strictEqual((await call('POST', '/kpi-req', G, { kind: 'kpi', id: k, action: 'edit', target: 'abc' })).status, 400);

    await call('POST', '/kpi-req', G, { kind: 'kpi', id: k, action: 'edit', target: 4 });
    await call('POST', '/kpi-req', G, { kind: 'kpi', id: k, action: 'del' });
    const bl = await (await call('GET', '/kpi-req', B)).json();
    const onK = bl.wait.filter(r => r.kind === 'kpi' && r.ref_id === Number(k));   // 같은 항목은 마지막 요청 하나만
    assert.strictEqual(onK.length, 1);
    assert.strictEqual(onK[0].action, 'del');
    // 일반 직원은 목록도 못 봄
    const staff = db.prepare("INSERT INTO report_users (name, pin_hash, role, job) VALUES ('가나','x','staff','피트-프런트')").run().lastInsertRowid;
    assert.strictEqual((await call('GET', '/kpi-req', ck(staff))).status, 403);
  });
});

test('주간 추가 KPI도 같다 — 대표 추가는 승인 요청, 승인하면 이름·기본 목표·이번 주 저장 목표 바뀜, 삭제 승인하면 빠짐, 매니저 자기 것은 바로', async () => {
  await withServer(async ({ db, call, ck, ids, B, sent }) => {
    const w = db.prepare("INSERT INTO report_weekly_custom (site, name, unit, target, by_boss) VALUES ('피트니스','B2B 연락','곳',3,1)").run().lastInsertRowid;
    db.prepare("INSERT INTO report_weekly (site, week_start, custom) VALUES ('피트니스','2026-12-14',?)").run(JSON.stringify({ ['w' + w]: { target: 3, actual: 1 } }));
    const G = ck(ids.guen);
    const a = await (await call('POST', '/kpi-req', G, { kind: 'week', id: w, action: 'edit', name: 'B2B 연락한 회사', target: 4 })).json();
    assert.ok(a.requested);
    assert.ok(sent.some(s => s.title === 'KPI 승인 요청' && /주간 KPI/.test(s.text)));
    assert.strictEqual(db.prepare("SELECT target FROM report_weekly_custom WHERE id=?").get(w).target, 3);
    assert.strictEqual((await (await call('POST', `/kpi-req/${a.id}/decide`, B, { ok: true })).json()).status, 'ok');
    assert.deepStrictEqual(db.prepare("SELECT name, target FROM report_weekly_custom WHERE id=?").get(w), { name: 'B2B 연락한 회사', target: 4 });
    assert.deepStrictEqual(JSON.parse(db.prepare("SELECT custom FROM report_weekly WHERE week_start='2026-12-14'").get().custom)['w' + w], { target: 4, actual: 1 });

    const d = await (await call('POST', '/kpi-req', G, { kind: 'week', id: w, action: 'del' })).json();
    await call('POST', `/kpi-req/${d.id}/decide`, B, { ok: true });
    assert.strictEqual(db.prepare("SELECT is_active FROM report_weekly_custom WHERE id=?").get(w).is_active, 0);

    // 매니저가 추가한 주간 KPI도 승인 요청 (2026-12-18 대표 "둘 다")
    const mine = (await (await call('POST', '/weekly/custom', G, { site: '피트니스', name: '체험', target: 2 })).json()).key.slice(1);
    const m = await (await call('POST', '/kpi-req', G, { kind: 'week', id: mine, action: 'del' })).json();
    assert.ok(m.requested && !m.applied);
    assert.strictEqual(db.prepare("SELECT is_active FROM report_weekly_custom WHERE id=?").get(Number(mine)).is_active, 1);
    assert.ok((await (await call('POST', '/kpi-req', B, { kind: 'week', id: mine, action: 'edit', name: '체험 수업' })).json()).applied);   // 대표는 바로
  });
});
