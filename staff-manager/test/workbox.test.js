const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Database = require('better-sqlite3');
const express = require('express');
const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');
const createReportRoutes = require('../report-simple');

// 2026-12-19 대표: "대표용 업무함 — 기존 데이터에서 업무가 자동으로 생기게" (workbox.js)
const TODAY = '2026-12-18';   // 금요일
function extDbs() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-'));
  const center = new Database(path.join(dir, 'center.db'));
  center.exec(`CREATE TABLE facilities (id INTEGER PRIMARY KEY, name TEXT);
    CREATE TABLE bookings (id INTEGER PRIMARY KEY, facility_id INTEGER, customer_name TEXT, customer_phone TEXT, start_time TEXT, end_time TEXT, booking_date TEXT, status TEXT);
    CREATE TABLE members (id INTEGER PRIMARY KEY, name TEXT, phone TEXT, membership_type TEXT, end_date TEXT, status TEXT);
    INSERT INTO facilities VALUES (1,'A코트'),(2,'B코트');
    INSERT INTO bookings VALUES (1,1,'바트','1','18:00','19:00','2026-12-20','confirmed'),(2,1,'두르나','2','18:30','19:30','2026-12-20','confirmed'),
      (3,2,'가','3','10:00','11:00','2026-12-20','confirmed'),(4,2,'나','4','10:00','11:00','2026-12-20','cancelled'),
      (5,1,'옛날','5','10:00','11:00','2026-12-01','confirmed'),(6,1,'옛날2','6','10:00','11:00','2026-12-01','confirmed');`);
  const fit = new Database(path.join(dir, 'fitness.db'));
  fit.exec(`CREATE TABLE members (id INTEGER PRIMARY KEY, name TEXT, phone TEXT);
    CREATE TABLE membership_types (id INTEGER PRIMARY KEY, name TEXT);
    CREATE TABLE memberships (id INTEGER PRIMARY KEY, member_id INTEGER, type_id INTEGER, end_date TEXT, status TEXT);
    INSERT INTO members VALUES (1,'Сараа','9911'),(2,'Болд','9922'),(3,'지난달','9933');
    INSERT INTO membership_types VALUES (1,'3개월');
    INSERT INTO memberships VALUES (1,1,1,'2026-12-25','active'),(2,2,1,'2027-01-05','active'),(3,3,1,'2026-12-02','active');`);
  const fin = new Database(path.join(dir, 'finance.db'));
  fin.exec(`CREATE TABLE transactions (id INTEGER PRIMARY KEY, business_id INTEGER, type TEXT, amount INTEGER, transaction_date TEXT);
    CREATE TABLE inventory (id INTEGER PRIMARY KEY, name TEXT, business TEXT, stock INTEGER, min_stock INTEGER, unit TEXT);
    INSERT INTO transactions VALUES (1,1,'expense',5000,'2026-12-05'),(2,2,'expense',3000,'2026-11-20');
    INSERT INTO inventory VALUES (1,'파워에이드','센터',0,5,'개'),(2,'물','피트니스',30,10,'병');`);
  center.close(); fit.close(); fin.close();
  return { dir, center: path.join(dir, 'center.db'), fitness: path.join(dir, 'fitness.db'), finance: path.join(dir, 'finance.db') };
}

async function withServer(fn, { time = '10:00' } = {}) {
  const db = new Database(':memory:');
  db.exec(`CREATE TABLE report_users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, pin_hash TEXT NOT NULL, is_active INTEGER DEFAULT 1)`);
  const ext = extDbs();
  const clock = { t: time };
  const sent = [];
  const router = createReportRoutes(db, { secret: 's', bossPw: 'b', today: () => TODAY, notify: async (id, text, title, o) => { sent.push({ id, text, title, link: o && o.link }); return true; },
    workboxExt: ext, wbClock: () => new Date(`${TODAY}T${clock.t}:00`) });
  const app = express(); app.use(express.json()); app.use(cookieParser());
  app.use('/api/report', router);
  const add = (n, job) => db.prepare("INSERT INTO report_users (name, pin_hash, role, job) VALUES (?,?,'staff',?)").run(n, 'x', job).lastInsertRowid;
  const ids = { guen: add('구엔', '피트-매니저'), tol: add('Tulgaa', '센터-매니저'), miga: add('미가', '총매니저'), rec: add('가나', '피트-리셉션'), cln: add('잉해', '센터-청소') };
  router.ensureAll(TODAY);
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api/report`;
  const ck = (id, boss) => 'report_sess=' + jwt.sign(boss ? { isBoss: true, staff_id: 6 } : { staff_id: id, name: 'x', isBoss: false }, 's');
  const call = (m, q, c, b) => fetch(base + q, { method: m, headers: { 'Content-Type': 'application/json', cookie: c }, body: b ? JSON.stringify(b) : undefined });
  const get = async (c) => (await call('GET', '/workbox', c)).json();
  try { await fn({ db, router, call, ck, ids, B: ck(0, true), get, clock, sent }); } finally { server.close(); fs.rmSync(ext.dir, { recursive: true, force: true }); }
}

test('업무함: 규칙마다 업무가 생긴다 (출근 사진·POS·코트 중복·회원권·지출·재고) + 개수', async () => {
  await withServer(async ({ db, B, get, ids }) => {
    db.prepare("INSERT INTO report_daily (site, rdate, staff_id, cash, card, transfer, pos_diff, issues) VALUES ('피트니스','2026-12-17',?,10000,20000,0,-5000,'')").run(ids.guen);
    db.prepare("INSERT INTO report_daily (site, rdate, staff_id, pos_diff, issues) VALUES ('센터','2026-12-17',?,3000,'거스름돈 실수')").run(ids.tol);   // 사유 있음 → 업무 없음
    const j = await get(B);
    assert.strictEqual(j.mode, 'boss');
    const by = r => j.items.filter(w => w.rule === r);
    // 출근 사진: 「출근 15분 내」 줄이 있는 직원마다 (10:00 > 09:15)
    assert.ok(by('photo').length >= 1, '출근 사진 업무');
    assert.ok(by('photo').every(w => w.prio === 'mid' && w.assignee_id));
    // POS: 피트니스만 (센터는 사유 있음), 높음, 담당 = 피트니스 매니저
    assert.deepStrictEqual(by('pos').map(w => [w.site, w.prio, w.assignee_id]), [['피트니스', 'high', ids.guen]]);
    // 코트: 1·2 겹침만 (취소된 4, 지난 날짜 5·6 제외)
    assert.deepStrictEqual(by('court').map(w => w.ref.ids), [[1, 2]]);
    assert.strictEqual(by('court')[0].assignee_id, ids.tol);
    // 회원권: 오늘~이달 말 만료만 (12/25 Сараа), 높음
    assert.deepStrictEqual(by('member').map(w => [w.title, w.prio, w.site]), [['재등록 연락 — Сараа', 'high', '피트니스']]);
    // 지출: 피트니스 이번 달 0건 (센터는 12/5 있음)
    assert.deepStrictEqual(by('expense').map(w => w.site), ['피트니스']);
    // 재고: 파워에이드만, 낮음
    assert.deepStrictEqual(by('stock').map(w => [w.title, w.prio, w.site]), [['재고 부족 — 파워에이드', 'low', '센터']]);
    // 정렬: 높음 → 중간 → 낮음
    const order = j.items.map(w => ['high', 'mid', 'low'].indexOf(w.prio));
    assert.deepStrictEqual(order, [...order].sort((a, b) => a - b));
    assert.strictEqual(j.counts.todo, j.items.length);
    assert.strictEqual(j.counts.urgent, j.items.filter(w => w.prio === 'high').length);
    assert.ok(j.items[0].title_mn && j.items[0].action && j.items[0].action_mn);
  });
});

test('업무함: 09:15 전에는 출근 사진 업무 없음, 사진 올리면 자동으로 닫힘', async () => {
  await withServer(async ({ db, router, B, get, clock }) => {
    clock.t = '09:10';
    assert.strictEqual((await get(B)).items.filter(w => w.rule === 'photo').length, 0);
    clock.t = '09:30';
    router.workbox.refresh();
    const photo = (await get(B)).items.filter(w => w.rule === 'photo');
    assert.ok(photo.length >= 1);
    const w = photo[0];
    db.prepare("INSERT INTO report_photos (item_id, staff_id, rdate, kind, taken_at, file) VALUES (?,?,?,'open',datetime('now'),'x.jpg')").run(w.ref.items[0], w.assignee_id, TODAY);
    router.workbox.refresh();
    const after = (await get(B)).items.find(x => x.id === w.id);
    assert.strictEqual(after.status, 'done');
    assert.strictEqual(after.auto_closed, 1);
  });
});

test('업무함 권한: 대표 전부 / 매니저 자기 사업장 / 총매니저 두 곳 / 직원 배정된 것만', async () => {
  await withServer(async ({ ck, ids, B, get }) => {
    const all = (await get(B)).items;
    const g = await get(ck(ids.guen));
    assert.strictEqual(g.mode, 'manager');
    assert.ok(g.items.length && g.items.every(w => w.site === '피트니스' || w.assignee_id === ids.guen));
    const t = await get(ck(ids.tol));
    assert.ok(t.items.some(w => w.rule === 'court') && t.items.every(w => w.site === '센터' || w.assignee_id === ids.tol));
    const m = await get(ck(ids.miga));
    assert.strictEqual(m.items.length, all.filter(w => ['센터', '피트니스'].includes(w.site)).length);
    const s = await get(ck(ids.rec));
    assert.strictEqual(s.mode, 'staff');
    assert.ok(s.items.every(w => w.assignee_id === ids.rec));
    assert.deepStrictEqual(s.people, []);
  });
});

test('업무함: 작업 시작 → 완료 → 다시 열기, 배정 바꾸기, 남의 사업장은 403', async () => {
  await withServer(async ({ call, ck, ids, B, get }) => {
    const court = (await get(B)).items.find(w => w.rule === 'court');
    const T = ck(ids.tol), G = ck(ids.guen);
    assert.strictEqual((await call('POST', `/workbox/${court.id}/start`, G)).status, 403);   // 피트니스 매니저는 센터 업무 못 건드림
    const s = await (await call('POST', `/workbox/${court.id}/start`, T)).json();
    assert.strictEqual(s.item.status, 'doing');
    assert.strictEqual(s.item.started_name, 'Tulgaa');
    let j = await get(B);
    assert.strictEqual(j.counts.doing, 1);
    const d = await (await call('POST', `/workbox/${court.id}/done`, B)).json();
    assert.strictEqual(d.item.status, 'done');
    assert.strictEqual(d.item.done_name, '대표');
    j = await get(B);
    assert.strictEqual(j.counts.done, 1);
    assert.strictEqual((await call('POST', `/workbox/${court.id}/done`, B)).status, 400);
    assert.strictEqual((await (await call('POST', `/workbox/${court.id}/reopen`, B)).json()).item.status, 'doing');
    // 배정: 센터 매니저는 센터 직원에게만
    assert.strictEqual((await call('POST', `/workbox/${court.id}/assign`, T, { staff_id: ids.rec })).status, 403);
    const a = await (await call('POST', `/workbox/${court.id}/assign`, T, { staff_id: ids.cln })).json();
    assert.strictEqual(a.item.assignee, '잉해');
    // 배정된 직원은 자기 업무가 보이고 완료할 수 있음
    const C = ck(ids.cln);
    assert.ok((await get(C)).items.some(w => w.id === court.id));
    assert.strictEqual((await call('POST', `/workbox/${court.id}/done`, C)).status, 200);
    // 직원은 배정 못 바꿈
    assert.strictEqual((await call('POST', `/workbox/${court.id}/assign`, C, { staff_id: ids.cln })).status, 403);
  });
});

test('업무함: 다른 앱 DB가 없어도 업무보고는 그대로 (그 규칙만 건너뜀)', async () => {
  const db = new Database(':memory:');
  db.exec(`CREATE TABLE report_users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, pin_hash TEXT NOT NULL, is_active INTEGER DEFAULT 1)`);
  const router = createReportRoutes(db, { secret: 's', bossPw: 'b', today: () => TODAY, notify: async () => true,
    workboxExt: { center: '/nope/c.db', fitness: '/nope/f.db', finance: '/nope/x.db' }, wbClock: () => new Date(`${TODAY}T10:00:00`) });
  const made = router.workbox.refresh();
  assert.ok(Array.isArray(made));
  assert.strictEqual(db.prepare("SELECT COUNT(*) n FROM report_workbox WHERE rule IN ('court','member','expense','stock')").get().n, 0);
});

test('업무함: 새 「높음」 업무만 대표 + 담당자에게 폰 알림, 다시 돌려도 또 안 감', async () => {
  await withServer(async ({ db, router, get, B, ids, sent }) => {
    db.prepare("INSERT INTO report_daily (site, rdate, staff_id, pos_diff, issues) VALUES ('피트니스','2026-12-17',?,-5000,'')").run(ids.guen);
    await get(B);   // 처음 만들 때: 높음 = POS(피트니스) + 회원권(Сараа)
    await new Promise(r => setTimeout(r, 20));
    const boss = db.prepare("SELECT id FROM report_users WHERE role='boss'").get().id;
    const toBoss = sent.filter(s => s.id === boss), toGuen = sent.filter(s => s.id === ids.guen);
    assert.strictEqual(toBoss.length, 1, '대표에게 한 번에 묶어서');
    assert.ok(/긴급 업무 2건/.test(toBoss[0].text) && /현금·POS/.test(toBoss[0].text) && /Сараа/.test(toBoss[0].text));
    assert.ok(/^work:\d+$/.test(toBoss[0].link));
    assert.strictEqual(toGuen.length, 1);
    assert.ok(/Яаралтай/.test(toGuen[0].text), '담당자는 몽골어도');
    assert.ok(!sent.some(s => /재고|지출|코트/.test(s.text)), '중간·낮음은 알림 없음');
    const n = sent.length;
    router.workbox.refresh();
    await new Promise(r => setTimeout(r, 20));
    assert.strictEqual(sent.length, n, '같은 업무는 다시 알리지 않음');
    // 새 높음 업무 하나 더 → 하나만
    db.prepare("INSERT INTO report_daily (site, rdate, staff_id, pos_diff, issues) VALUES ('센터','2026-12-18',?,2000,'')").run(ids.tol);
    router.workbox.refresh();
    await new Promise(r => setTimeout(r, 20));
    const more = sent.slice(n);
    assert.deepStrictEqual(more.map(s => s.id).sort(), [boss, ids.tol].sort());
    assert.ok(more.every(s => /현금·POS/.test(s.text) && !/2건/.test(s.text)));
  });
});
