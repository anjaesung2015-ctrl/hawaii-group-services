const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const cookieParser = require('cookie-parser');
const Database = require('better-sqlite3');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const createReportRoutes = require('../report-simple');

// 지시 진행 상황 (2026-12-10): 시작·진행중(%·메모)·완료 기록, 마감일, 모아 보기
const SECRET = 'test-secret';
const TODAY = '2026-12-10';

function makeServer() {
  const db = new Database(':memory:');
  db.exec(`CREATE TABLE report_users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, pin_hash TEXT NOT NULL, is_active INTEGER DEFAULT 1)`);
  const ins = db.prepare("INSERT INTO report_users (name, pin_hash, is_active) VALUES (?,?,?)");
  ins.run('구엔', bcrypt.hashSync('x', 10), 1);
  ins.run('바트', bcrypt.hashSync('x', 10), 1);
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/report', createReportRoutes(db, { secret: SECRET, bossPw: 'b', today: () => TODAY, notify: async () => true }));
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api/report`;
  const call = (method, p, cookie, body) => fetch(base + p, { method, headers: { 'Content-Type': 'application/json', cookie }, body: body ? JSON.stringify(body) : undefined });
  return { db, server, call };
}
const B = 'report_sess=' + jwt.sign({ isBoss: true }, SECRET, { expiresIn: '1d' });
const S = (id, name) => 'report_sess=' + jwt.sign({ staff_id: id, name, isBoss: false }, SECRET, { expiresIn: '1d' });

test('지시 진행: 시작 → 진행(%·메모) → 완료, 기록이 쌓이고 한눈에 목록에 상태가 보인다', async () => {
  const { db, server, call } = makeServer();
  try {
    const a = await (await call('POST', '/assign', B, { staff_id: 1, title: '이마트 제안서', date: '2026-12-08', due_date: '2026-12-12' })).json();
    const id = a.id;
    assert.strictEqual(db.prepare("SELECT due_date FROM report_items WHERE id=?").get(id).due_date, '2026-12-12');
    assert.strictEqual((await call('POST', '/assign', B, { staff_id: 1, title: 'x', due_date: '12/12' })).status, 400);

    let p = await (await call('GET', '/asg-progress', B)).json();
    let it = p.items.find(i => i.id === id);
    assert.deepStrictEqual([it.state, it.days, it.overdue, it.name], ['todo', 3, false, '구엔']);

    // 다른 직원은 못 건드린다
    assert.strictEqual((await call('POST', `/items/${id}/progress`, S(2, '바트'), {})).status, 403);
    // 시작
    assert.strictEqual((await call('POST', `/items/${id}/progress`, S(1, '구엔'), {})).status, 200);
    // 진행: 빈 내용은 거절, 잘못된 % 거절
    assert.strictEqual((await call('POST', `/items/${id}/progress`, S(1, '구엔'), {})).status, 400);
    assert.strictEqual((await call('POST', `/items/${id}/progress`, S(1, '구엔'), { pct: 150 })).status, 400);
    assert.strictEqual((await call('POST', `/items/${id}/progress`, S(1, '구엔'), { pct: 40, note: '인사팀 연락처 확보' })).status, 200);

    p = await (await call('GET', '/asg-progress', B)).json();
    it = p.items.find(i => i.id === id);
    assert.deepStrictEqual([it.state, it.prog_pct, it.last_note.note], ['doing', 40, '인사팀 연락처 확보']);
    assert.deepStrictEqual(p.summary, { todo: 0, doing: 1, done: 0, overdue: 0 });

    // 완료 체크(기존 PATCH) → 기록 + 100%
    assert.strictEqual((await call('PATCH', `/items/${id}`, S(1, '구엔'), { done: true })).status, 200);
    const logs = (await (await call('GET', `/items/${id}/progress`, B)).json()).logs;
    assert.deepStrictEqual(logs.map(l => l.kind), ['done', 'note', 'start']);
    assert.strictEqual(logs[1].name, '구엔');
    p = await (await call('GET', '/asg-progress', B)).json();
    it = p.items.find(i => i.id === id);
    assert.deepStrictEqual([it.state, it.prog_pct], ['done', 100]);
    // 끝난 지시는 진행 못 적는다
    assert.strictEqual((await call('POST', `/items/${id}/progress`, S(1, '구엔'), { note: 'x' })).status, 400);
    // 다시 열기도 기록
    await call('PATCH', `/items/${id}`, S(1, '구엔'), { done: false });
    assert.strictEqual((await (await call('GET', `/items/${id}/progress`, B)).json()).logs[0].kind, 'reopen');
  } finally { server.close(); }
});

test('지시 진행 목록: 마감 지남 표시, 아침 자동 지시 빠짐, 직원은 못 봄, 일반 할 일은 진행 불가', async () => {
  const { db, server, call } = makeServer();
  try {
    const late = (await (await call('POST', '/assign', B, { staff_id: 2, title: '서류 정리', date: '2026-12-01', due_date: '2026-12-05' })).json()).id;
    await call('POST', '/assign', B, { staff_id: 2, title: '오늘 매니저 지시 12/10 / Өнөөдрийн ажил', date: TODAY });
    await call('POST', '/assign', B, { staff_id: 2, title: 'Өнөөдрийн менежерийн ажил (12/04) — Зардал', date: TODAY });   // 예전 몽골어 제목
    const p = await (await call('GET', '/asg-progress', B)).json();
    assert.strictEqual(p.items.length, 1);
    assert.deepStrictEqual([p.items[0].id, p.items[0].overdue, p.items[0].days], [late, true, 10]);
    assert.strictEqual(p.summary.overdue, 1);
    assert.strictEqual((await call('GET', '/asg-progress', S(2, '바트'))).status, 403);
    const own = db.prepare("INSERT INTO report_items (staff_id, period, item_date, title) VALUES (2,'today',?,'내 일')").run(TODAY).lastInsertRowid;
    assert.strictEqual((await call('POST', `/items/${own}/progress`, S(2, '바트'), {})).status, 400);
    // 마감일 바꾸기 — 대표만
    assert.strictEqual((await call('PATCH', `/items/${late}/due`, S(2, '바트'), { due_date: '2026-12-20' })).status, 403);
    assert.strictEqual((await call('PATCH', `/items/${late}/due`, B, { due_date: '2026-12-20' })).status, 200);
    assert.strictEqual((await (await call('GET', '/asg-progress', B)).json()).items[0].overdue, false);
  } finally { server.close(); }
});
