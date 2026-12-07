const test = require('node:test');
const assert = require('node:assert');
const Database = require('better-sqlite3');

// 매일 반복 할 일 · 매니저/총매니저 「직원」 탭 · 간단한 일일보고 (2026-12-07)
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
  const ids = { guen: add('구엔', '피트-매니저'), tul: add('Tulgaa', '센터-매니저'), rec: add('가나', '피트-리셉션'), cnt: add('카운터', '센터-카운터'), gm: add('미가', '총매니저') };
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api/report`;
  const ck = (id, n, boss) => 'report_sess=' + jwt.sign(boss ? { isBoss: true, staff_id: 6 } : { staff_id: id, name: n, isBoss: false }, 's');
  const call = (m, q, c, b) => fetch(base + q, { method: m, headers: { 'Content-Type': 'application/json', cookie: c }, body: b ? JSON.stringify(b) : undefined });
  try { await fn({ db, call, ck, ids, clock }); } finally { server.close(); }
}

test('매일 반복 할 일: 넣으면 오늘부터, 다음 날도 다시 들어가고, × 로는 안 지워지고, 끄면 다음 날부터 없음', async () => {
  await withServer('2026-12-07', async ({ call, ck, ids, clock }) => {
    const R = ck(ids.rec, '가나'), B = ck(0, '', true), C = ck(ids.cnt, '카운터');
    const r = await call('POST', '/repeat', R, { title: '매일 18시 정산표 사진' });
    assert.strictEqual(r.status, 200);
    const rid = (await r.json()).id;
    const day = async (d) => (await (await call('GET', `/items?period=today&date=${d}`, R)).json()).filter(i => i.tpl_key === 'my|' + rid);
    let today = await day('2026-12-07');
    assert.strictEqual(today.length, 1);
    assert.strictEqual((await call('DELETE', `/items/${today[0].id}`, R)).status, 403);
    assert.strictEqual((await call('DELETE', `/items/${today[0].id}`, B)).status, 403);
    clock.today = '2026-12-08';
    assert.strictEqual((await day('2026-12-08')).length, 1);          // 다음 날 다시
    assert.strictEqual((await call('POST', '/repeat', C, { staff_id: ids.rec, title: 'x' })).status, 403);   // 남의 것은 못 넣음
    assert.strictEqual((await call('POST', '/repeat', ck(ids.guen, '구엔'), { staff_id: ids.rec, title: '매니저가 넣음' })).status, 200);
    assert.strictEqual((await call('POST', `/repeat/${rid}/off`, C)).status, 403);
    assert.strictEqual((await call('POST', `/repeat/${rid}/off`, R)).status, 200);
    assert.strictEqual((await day('2026-12-08')).length, 0);          // 손 안 댄 오늘 줄은 치움
    clock.today = '2026-12-09';
    assert.strictEqual((await day('2026-12-09')).length, 0);          // 다음 날부터 없음
    assert.strictEqual((await day('2026-12-07')).length, 1);          // 지난 기록은 그대로
  });
});

test('직원 탭: 매니저는 자기 사업장 직원, 총매니저는 두 사업장 직원 + 매니저, 지시도 그 범위', async () => {
  await withServer('2026-12-07', async ({ call, ck, ids }) => {
    const G = ck(ids.guen, '구엔'), M = ck(ids.gm, '미가'), R = ck(ids.rec, '가나');
    const names = async c => (await (await call('GET', '/team/today', c)).json()).map(x => x.name).sort();
    assert.deepStrictEqual(await names(G), ['가나']);
    assert.deepStrictEqual(await names(M), ['Tulgaa', '가나', '구엔', '카운터']);
    assert.strictEqual((await call('GET', '/team/today', R)).status, 403);
    assert.strictEqual((await call('GET', '/team/today', ck(0, '', true))).status, 403);
    assert.strictEqual((await call('POST', '/assign', G, { staff_id: ids.cnt, title: '센터 직원' })).status, 403);   // 다른 사업장
    assert.strictEqual((await call('POST', '/assign', G, { staff_id: ids.rec, title: '정리', memo: ['1. 입구', '2. 카운터'].join(String.fromCharCode(10)) })).status, 200);
    assert.strictEqual((await call('POST', '/assign', M, { staff_id: ids.tul, title: '매니저에게 지시' })).status, 200);   // 총매니저 → 매니저
    const it = (await (await call('GET', '/team/today', M)).json()).find(x => x.name === 'Tulgaa').items.find(i => i.from_boss);
    assert.strictEqual((await call('PATCH', `/items/${it.id}`, M, { done: true })).status, 200);   // 총매니저가 완료 체크
  });
});

test('간단한 일일보고: 안 보낸 칸은 이미 적힌 값을 지우지 않는다', async () => {
  await withServer('2026-12-07', async ({ db, call, ck, ids }) => {
    const G = ck(ids.guen, '구엔');
    assert.strictEqual((await call('PUT', '/daily', G, { date: '2026-12-07', cash: 100, expense: 50, repair: '문 고장', settle_ok: true })).status, 200);
    assert.strictEqual((await call('PUT', '/daily', G, { date: '2026-12-07', main_work: '상담 3건', cash: 200, card: 10, transfer: '', new_members: 2, issues: '', tomorrow: '청소' })).status, 200);
    const r = db.prepare("SELECT * FROM report_daily WHERE site='피트니스' AND rdate='2026-12-07'").get();
    assert.strictEqual(r.cash, 200); assert.strictEqual(r.expense, 50); assert.strictEqual(r.repair, '문 고장'); assert.strictEqual(r.settle_ok, 1);
    assert.strictEqual(r.main_work, '상담 3건'); assert.strictEqual(r.new_members, 2);
  });
});

test('내가 보낸 지시: 대표는 대표 지시, 매니저는 자기가 보낸 것만, 직원은 못 봄', async () => {
  await withServer('2026-12-07', async ({ call, ck, ids }) => {
    const B = ck(0, '', true), G = ck(ids.guen, '구엔');
    await call('POST', '/assign', B, { staff_id: ids.guen, title: '대표가 구엔에게' });
    await call('POST', '/assign', G, { staff_id: ids.rec, title: '구엔이 가나에게' });
    const b = await (await call('GET', '/assigned', B)).json();
    assert.deepStrictEqual(b.items.map(i => i.title), ['대표가 구엔에게']);
    assert.strictEqual(b.items[0].name, '구엔');
    const g = await (await call('GET', '/assigned', G)).json();
    assert.deepStrictEqual(g.items.map(i => i.title), ['구엔이 가나에게']);
    assert.strictEqual((await call('GET', '/assigned', ck(ids.rec, '가나'))).status, 403);
  });
});

test('업데이트 소식: 직원·매니저 저장은 기록되고 대표에게 알림(같은 화면 30분에 한 번), 대표 저장은 기록 안 함', async () => {
  const express = require('express');
  const cookieParser = require('cookie-parser');
  const jwt = require('jsonwebtoken');
  const db = new Database(':memory:');
  db.exec(`CREATE TABLE report_users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, pin_hash TEXT NOT NULL, is_active INTEGER DEFAULT 1)`);
  const sent = [];
  const app = express(); app.use(express.json()); app.use(cookieParser());
  app.use('/api/report', require('../report-simple')(db, { secret: 's', bossPw: 'b', today: () => '2026-12-07', notify: async (id, text) => { sent.push(text); } }));
  const add = (n, job) => db.prepare("INSERT INTO report_users (name, pin_hash, role, job) VALUES (?,?,'staff',?)").run(n, 'x', job).lastInsertRowid;
  const guen = add('구엔', '피트-매니저');
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api/report`;
  const ck = (p) => 'report_sess=' + jwt.sign(p, 's');
  const call = (m, q, c, b) => fetch(base + q, { method: m, headers: { 'Content-Type': 'application/json', cookie: c }, body: b ? JSON.stringify(b) : undefined });
  try {
    const G = ck({ staff_id: guen, name: '구엔', isBoss: false }), B = ck({ isBoss: true, staff_id: 6 });
    await call('PUT', '/kpi-month', G, { site: '피트니스', month: '2026-12', items: [{ key: 'sales', target: 1000 }] });
    await call('PUT', '/kpi-month', G, { site: '피트니스', month: '2026-12', items: [{ key: 'sales', target: 2000 }] });
    await call('PUT', '/kpi-month', B, { site: '피트니스', month: '2026-12', items: [{ key: 'sales', target: 3000 }] });
    assert.strictEqual((await call('PUT', '/kpi-month', G, { site: '피트니스', month: 'bad' })).status, 400);
    await new Promise(r => setTimeout(r, 50));
    const acts = await (await call('GET', '/activity?date=' + new Date().toISOString().slice(0, 10), B)).json();
    const all = await (await call('GET', '/activity', B)).json();
    assert.strictEqual(all.length, 2);                       // 구엔 성공 2번만 (대표·실패는 기록 안 함)
    assert.ok(all.every(a => a.name === '구엔' && a.kind === 'month'));
    assert.strictEqual(sent.filter(x => x.includes('월간KPI')).length, 1);   // 알림은 30분에 한 번
    assert.strictEqual((await call('GET', '/activity', G)).status, 403);
    void acts;
  } finally { server.close(); }
});
