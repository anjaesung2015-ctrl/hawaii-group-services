const test = require('node:test');
const assert = require('node:assert');
const vm = require('vm');
const Database = require('better-sqlite3');
const { teamOf } = require('../coach');
const { loadApp } = require('./apphost');

// 팀 코칭 — 매니저가 팀원 면담·칭찬·피드백·성장 목표를 기록
async function withServer(today, fn) {
  const express = require('express');
  const cookieParser = require('cookie-parser');
  const jwt = require('jsonwebtoken');
  const createReportRoutes = require('../report-simple');
  const db = new Database(':memory:');
  db.exec(`CREATE TABLE report_users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, pin_hash TEXT NOT NULL, is_active INTEGER DEFAULT 1)`);
  const app = express(); app.use(express.json()); app.use(cookieParser());
  const clock = { today };
  app.use('/api/report', createReportRoutes(db, { secret: 's', bossPw: 'b', today: () => clock.today }));
  const add = (n, job) => db.prepare("INSERT INTO report_users (name, pin_hash, role, job) VALUES (?,?,'staff',?)").run(n, 'x', job).lastInsertRowid;
  const ids = { miga: add('미가', '총매니저'), tol: add('톨가', '센터-매니저'), ing: add('잉해', '센터-청소'),
    guen: add('구엔', '피트-매니저'), gan: add('Ganaa', '피트-리셉션') };
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api/report`;
  const ck = (id, n, boss) => 'report_sess=' + jwt.sign(boss ? { isBoss: true, staff_id: 6 } : { staff_id: id, name: n, isBoss: false }, 's');
  const call = (m, q, c, b) => fetch(base + q, { method: m, headers: { 'Content-Type': 'application/json', cookie: c }, body: b ? JSON.stringify(b) : undefined });
  try { await fn({ db, call, ck, ids, clock }); } finally { server.close(); }
}

test('팀 구성: 사업장 매니저 → 그 사업장 직원, 총매니저 → 매니저들 (+매니저 없는 사업장 직원)', () => {
  const J = { '총매니저': { site: '전체', role: '총매니저' }, '센터-매니저': { site: '센터', role: '매니저' }, '센터-청소': { site: '센터', role: '청소' },
    '피트-매니저': { site: '피트니스', role: '매니저' }, '피트-리셉션': { site: '피트니스', role: '리셉션' } };
  const jobOf = k => J[k] || null;
  const u = [{ id: 1, job: '총매니저' }, { id: 2, job: '센터-매니저' }, { id: 3, job: '센터-청소' }, { id: 4, job: '피트-매니저' }, { id: 5, job: '피트-리셉션' }];
  assert.deepStrictEqual(teamOf(u[1], u, jobOf).map(x => x.id), [3]);
  assert.deepStrictEqual(teamOf(u[3], u, jobOf).map(x => x.id), [5]);
  assert.deepStrictEqual(teamOf(u[0], u, jobOf).map(x => x.id), [2, 4]);
  assert.deepStrictEqual(teamOf(u[2], u, jobOf), []);
  // 피트니스 매니저가 없으면 총매니저가 피트니스 직원을 직접 챙긴다
  const noFit = u.filter(x => x.id !== 4);
  assert.deepStrictEqual(teamOf(noFit[0], noFit, jobOf).map(x => x.id), [2, 5]);
});

test('매니저가 자기 팀원만 기록, 일수·성장 목표·체크리스트율, 직원은 칭찬·목표만 봄', async () => {
  await withServer('2026-12-10', async ({ db, call, ck, ids }) => {
    const T = ck(ids.tol, '톨가'), M = ck(ids.miga, '미가'), I = ck(ids.ing, '잉해');
    let d = await (await call('GET', '/coach', T)).json();
    assert.deepStrictEqual(d.team.map(u => [u.name, u.days1on1, u.goal]), [['잉해', null, null]]);
    assert.deepStrictEqual((await (await call('GET', '/coach', M)).json()).team.map(u => u.name), ['톨가', '구엔']);
    // 다른 팀·잘못된 값
    assert.strictEqual((await call('POST', '/coach/notes', T, { staff_id: ids.gan, kind: 'praise', text: 'x' })).status, 403);
    assert.strictEqual((await call('POST', '/coach/notes', T, { staff_id: ids.ing, kind: 'zz', text: 'x' })).status, 400);
    assert.strictEqual((await call('POST', '/coach/notes', T, { staff_id: ids.ing, kind: 'praise', text: ' ' })).status, 400);
    assert.strictEqual((await call('POST', '/coach/notes', T, { staff_id: ids.ing, kind: 'praise', text: 'x', date: '2026-12-11' })).status, 400);  // 미래
    assert.strictEqual((await call('POST', '/coach/notes', T, { staff_id: ids.ing, kind: 'praise', text: 'x', date: '2026-12-01' })).status, 400);  // 7일 넘게 지난 날
    assert.strictEqual((await call('GET', '/coach', I)).status, 403);                  // 팀원 없는 직원
    assert.strictEqual((await call('GET', '/coach', ck(0, '', true))).status, 403);   // 대표는 비서 앱에서
    // 기록
    await call('POST', '/coach/notes', T, { staff_id: ids.ing, kind: '1on1', text: '허리 아픔, 청소 순서 바꾸고 싶음', date: '2026-12-04' });
    await call('POST', '/coach/notes', T, { staff_id: ids.ing, kind: 'praise', text: '샤워실 아주 깨끗' });
    await call('POST', '/coach/notes', T, { staff_id: ids.ing, kind: 'goal', text: '3월까지 코트 라인 정리 혼자' });
    await call('POST', '/coach/notes', T, { staff_id: ids.ing, kind: 'feedback', text: '마감 사진 빠짐' });
    // 지난 7일 체크리스트: 4개 중 3개 (오늘 것은 빼고)
    const ins = db.prepare("INSERT INTO report_items (staff_id, period, item_date, title, done, tpl_key) VALUES (?, 'today', ?, 't', ?, ?)");
    ins.run(ids.ing, '2026-12-08', 1, 'a'); ins.run(ids.ing, '2026-12-08', 1, 'b'); ins.run(ids.ing, '2026-12-09', 1, 'a'); ins.run(ids.ing, '2026-12-09', 0, 'b');
    ins.run(ids.ing, '2026-12-10', 0, 'a');
    d = await (await call('GET', '/coach', T)).json();
    const u = d.team[0];
    assert.deepStrictEqual([u.days1on1, u.daysPraise, u.goal, u.notes30, u.check], [6, 0, '3월까지 코트 라인 정리 혼자', 4, 75]);
    const notes = await (await call('GET', `/coach/notes?staff_id=${ids.ing}`, T)).json();
    assert.strictEqual(notes.length, 4);
    assert.strictEqual((await call('GET', `/coach/notes?staff_id=${ids.ing}`, M)).status, 403);   // 총매니저 팀이 아님
    // 직원 본인 화면: 칭찬·목표만 (면담·피드백 내용은 안 보임)
    const mine = await (await call('GET', '/coach/mine', I)).json();
    assert.deepStrictEqual(mine.praise.map(p => [p.text, p.coach]), [['샤워실 아주 깨끗', '톨가']]);
    assert.strictEqual(mine.goal.text, '3월까지 코트 라인 정리 혼자');
    assert.ok(!JSON.stringify(mine).includes('허리') && !JSON.stringify(mine).includes('마감 사진'));
    // 삭제는 쓴 사람만
    assert.strictEqual((await (await call('DELETE', `/coach/notes/${notes[0].id}`, M)).json()).ok, false);
    assert.strictEqual((await (await call('DELETE', `/coach/notes/${notes[0].id}`, T)).json()).ok, true);
  });
});

test('화면: 팀 탭은 매니저만, 카드에 경고 표시, 직원 나의 성장 카드, 몽골어', () => {
  const ctx = loadApp();
  const hidden = vm.runInContext('tabHidden', ctx);
  ctx.state.isBoss = false; ctx.state.managerSite = null;
  assert.strictEqual(hidden('coach'), true);
  ctx.state.managerSite = '센터';
  assert.strictEqual(hidden('coach'), false);
  ctx.state.isBoss = true;
  assert.strictEqual(hidden('coach'), true);
  ctx.state.isBoss = false;
  const row = vm.runInContext('coachRowHtml', ctx);
  let h = row({ id: 3, name: '잉해', job: '센터-청소', days1on1: null, daysPraise: 20, goal: null, check: 75 }, false);
  assert.ok(h.includes('기록 없음') && h.includes('<span class="warn">20일 전</span>') && h.includes('75%') && h.includes('성장 목표 아직 없음'));
  h = row({ id: 3, name: '잉해', job: '센터-청소', days1on1: 3, daysPraise: 1, goal: '라인 정리', check: null }, true);
  assert.ok(!h.includes('warn') && h.includes('data-cform="3"') && h.includes('🎯 라인 정리'));
  const grow = vm.runInContext('growCardHtml', ctx);
  assert.strictEqual(grow({ praise: [], goal: null }), '');
  assert.ok(grow({ praise: [{ cdate: '2026-12-10', text: '깨끗', coach: '톨가' }], goal: { text: '라인', coach: '톨가' } }).includes('나의 성장'));
  vm.runInContext("setLang('mn')", ctx);
  assert.ok(row({ id: 3, name: 'x', job: '', days1on1: null, daysPraise: null, goal: null }, false).includes('бичлэг алга'));
});
