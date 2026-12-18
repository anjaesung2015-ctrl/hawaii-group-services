const test = require('node:test');
const assert = require('node:assert');
const Database = require('better-sqlite3');

// 트레이너 KPI: 트레이너 본인 입력, 대표·총매니저·피트니스 매니저 보기
async function withServer(today, fn) {
  const express = require('express');
  const cookieParser = require('cookie-parser');
  const jwt = require('jsonwebtoken');
  const createReportRoutes = require('../report-simple');
  const db = new Database(':memory:');
  db.exec(`CREATE TABLE report_users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, pin_hash TEXT NOT NULL, is_active INTEGER DEFAULT 1)`);
  const app = express(); app.use(express.json()); app.use(cookieParser());
  app.use('/api/report', createReportRoutes(db, { secret: 's', bossPw: 'b', today: () => today }));
  const add = (n, job) => db.prepare("INSERT INTO report_users (name, pin_hash, role, job) VALUES (?,?,'staff',?)").run(n, 'x', job).lastInsertRowid;
  const ids = { miga: add('미가', '총매니저'), tol: add('톨가', '센터-매니저'), guen: add('구엔', '피트-매니저'),
    tr1: add('후슬렝', '피트-트레이너'), tr2: add('우가나', '피트-트레이너'), rec: add('가나', '피트-리셉션'), cnt: add('카운터', '센터-카운터') };
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api/report`;
  const ck = (id, n, boss) => 'report_sess=' + jwt.sign(boss ? { isBoss: true, staff_id: 6 } : { staff_id: id, name: n, isBoss: false }, 's');
  const call = (m, q, c, b) => fetch(base + q, { method: m, headers: { 'Content-Type': 'application/json', cookie: c }, body: b ? JSON.stringify(b) : undefined });
  try { await fn({ db, call, ck, ids }); } finally { server.close(); }
}

test('트레이너 KPI: 본인 입력·저장·달성률, 연간 항목은 해 단위, 보기 권한, 수정 가능한 달', async () => {
  await withServer('2026-12-08', async ({ call, ck, ids }) => {
    const T1 = ck(ids.tr1, '후슬렝'), T2 = ck(ids.tr2, '우가나');
    // 탭 권한 (/me)
    const acc = async c => (await (await call('GET', '/me', c)).json()).tkpi;
    assert.strictEqual(await acc(T1), 'edit');
    assert.strictEqual(await acc(ck(ids.guen, '구엔')), 'view');
    assert.strictEqual(await acc(ck(ids.miga, '미가')), 'view');
    assert.strictEqual(await acc(ck(0, '', true)), 'view');
    assert.strictEqual(await acc(ck(ids.tol, '톨가')), 'view');   // 센터 매니저 = 레슨 KPI 보기 (2026-12-18)
    assert.strictEqual(await acc(ck(ids.rec, '가나')), null);
    // 저장
    const r = await call('PUT', '/trainer-kpi', T1, { month: '2026-12', items: [
      { key: 'pt_year', target: 60, actual: 45 }, { key: 'pt_members', target: 20, actual: 18 },
      { key: 'pt_sales', target: '10,000,000', actual: '12,000,000₮' }, { key: 'pt_sessions', target: 80, actual: '' } ] });
    assert.strictEqual(r.status, 200);
    const c = (await r.json()).card;
    const it = k => c.items.find(i => i.key === k);
    assert.strictEqual(it('pt_members').rate, 90); assert.strictEqual(it('pt_members').status, 'warn');
    assert.strictEqual(it('pt_sales').rate, 120); assert.strictEqual(it('pt_sales').status, 'good');
    assert.strictEqual(it('pt_year').rate, 75); assert.strictEqual(it('pt_sessions').rate, null);
    assert.ok(c.updated_at);
    // 다시 불러오기: 본인 것만
    const g = await (await call('GET', '/trainer-kpi?month=2026-12', T1)).json();
    assert.strictEqual(g.access, 'edit'); assert.strictEqual(g.editable, true);
    assert.deepStrictEqual(g.trainers.map(x => x.name), ['후슬렝']);
    assert.strictEqual(g.trainers[0].items.find(i => i.key === 'pt_sales').actual, 12000000);
    // 연간 항목은 다음 달에도 그대로, 월 항목은 비어 있음
    const jan = await (await call('GET', '/trainer-kpi?month=2026-11', T1)).json();
    assert.strictEqual(jan.trainers[0].items.find(i => i.key === 'pt_year').target, 60);
    assert.strictEqual(jan.trainers[0].items.find(i => i.key === 'pt_members').target, null);
    // 다른 트레이너는 서로 안 보임
    const g2 = await (await call('GET', '/trainer-kpi?month=2026-12', T2)).json();
    assert.deepStrictEqual(g2.trainers.map(x => x.name), ['우가나']);
    assert.strictEqual(g2.trainers[0].items.find(i => i.key === 'pt_members').target, null);
    // 보는 사람: 트레이너 두 명 모두, 고치기 불가
    for (const v of [ck(0, '', true), ck(ids.miga, '미가'), ck(ids.guen, '구엔')]) {
      const d = await (await call('GET', '/trainer-kpi?month=2026-12', v)).json();
      assert.strictEqual(d.access, 'view'); assert.strictEqual(d.editable, false);
      assert.deepStrictEqual(d.trainers.map(x => x.name), ['후슬렝', '우가나']);
      assert.strictEqual(d.trainers[0].items.find(i => i.key === 'pt_members').actual, 18);
      assert.strictEqual((await call('PUT', '/trainer-kpi', v, { month: '2026-12', items: [] })).status, 403);
    }
    // 못 보는 사람
    assert.deepStrictEqual((await (await call('GET', '/trainer-kpi?month=2026-12', ck(ids.tol, '톨가'))).json()).trainers, []);   // 코치 없으면 빈 목록, PT 는 안 보임
    for (const v of [ck(ids.rec, '가나'), ck(ids.cnt, '카운터')])
      assert.strictEqual((await call('GET', '/trainer-kpi?month=2026-12', v)).status, 403);
    // 고칠 수 있는 달: 지난달~다음 달, 숫자 오류
    assert.strictEqual((await call('PUT', '/trainer-kpi', T1, { month: '2027-01', items: [{ key: 'pt_members', target: 25 }] })).status, 200);
    assert.strictEqual((await call('PUT', '/trainer-kpi', T1, { month: '2026-10', items: [{ key: 'pt_members', target: 25 }] })).status, 403);
    assert.strictEqual((await call('PUT', '/trainer-kpi', T1, { month: '2026-12', items: [{ key: 'pt_members', target: 'abc' }] })).status, 400);
    assert.strictEqual((await call('PUT', '/trainer-kpi', T1, { month: '2026-12', items: [{ key: 'nope', target: 1 }] })).status, 400);
    // 둘 다 비우면 줄이 지워진다
    await call('PUT', '/trainer-kpi', T1, { month: '2026-12', items: [{ key: 'pt_sessions', target: '', actual: '' }] });
    const g3 = await (await call('GET', '/trainer-kpi?month=2026-12', T1)).json();
    assert.strictEqual(g3.trainers[0].items.find(i => i.key === 'pt_sessions').target, null);
  });
});
