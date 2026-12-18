// GET /daily/recent — 대표 한눈에 매니저 일일보고 최근 목록 (2026-12-09)
const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const cookieParser = require('cookie-parser');
const Database = require('better-sqlite3');
const jwt = require('jsonwebtoken');
const mount = require('../dailyrecent');

function makeServer() {
  const db = new Database(':memory:');
  db.exec(`CREATE TABLE report_users (id INTEGER PRIMARY KEY, name TEXT);
    CREATE TABLE report_daily_log (id INTEGER PRIMARY KEY AUTOINCREMENT, site TEXT, rdate TEXT, staff_id INTEGER, at TEXT, data TEXT);
    CREATE TABLE report_gm_daily (id INTEGER PRIMARY KEY AUTOINCREMENT, rdate TEXT, staff_id INTEGER, at TEXT, data TEXT);
    INSERT INTO report_users VALUES (54,'미가'),(111,'Tulgaa');`);
  db.prepare("INSERT INTO report_daily_log (site, rdate, staff_id, at, data) VALUES (?,?,?,?,?)").run('센터', '2026-12-08', 111, '2026-12-08 21:35:13', JSON.stringify({ cash: 2000, main_work: 'Тэмцээн' }));
  db.prepare("INSERT INTO report_daily_log (site, rdate, staff_id, at, data) VALUES (?,?,?,?,?)").run('센터', '2026-11-01', 111, '2026-11-01 21:00:00', '{}');
  db.prepare("INSERT INTO report_gm_daily (rdate, staff_id, at, data) VALUES (?,?,?,?)").run('2026-12-09', 54, '2026-12-09 20:00:00', JSON.stringify({ done: '점검' }));
  const app = express();
  app.use(cookieParser());
  const router = express.Router();
  router.use((req, res, next) => { req.rsess = jwt.verify(req.cookies.s, 'k'); next(); });
  mount(router, db, { bizToday: () => '2026-12-09' });
  app.use(router);
  const server = app.listen(0);
  return { server, base: `http://127.0.0.1:${server.address().port}` };
}
const get = (base, claims) => fetch(`${base}/daily/recent`, { headers: { cookie: 's=' + jwt.sign(claims, 'k') } });

test('대표: 최근 14일 보고가 최신순 (사업장 + 총괄), 오래된 건 빠짐', async () => {
  const { server, base } = makeServer();
  const j = await (await get(base, { isBoss: true })).json();
  assert.deepStrictEqual(j.items.map(i => [i.kind, i.name, i.rdate]), [['gm', '미가', '2026-12-09'], ['site', 'Tulgaa', '2026-12-08']]);
  assert.strictEqual(j.items[1].data.main_work, 'Тэмцээн');
  server.close();
});

test('직원은 403', async () => {
  const { server, base } = makeServer();
  assert.strictEqual((await get(base, { staff_id: 111 })).status, 403);
  server.close();
});

test('할 일 체크 → 매니저별 checked (체크리스트·안 끝난 것 제외, 체크한 날 기준)', async () => {
  const db = new Database(':memory:');
  db.exec(`CREATE TABLE report_users (id INTEGER PRIMARY KEY, name TEXT, job TEXT, is_active INTEGER, role TEXT);
    INSERT INTO report_users VALUES (111,'Tulgaa','센터-매니저',1,'staff');
    CREATE TABLE report_items (id INTEGER PRIMARY KEY AUTOINCREMENT, staff_id INTEGER, item_date TEXT, title TEXT, memo TEXT, done INTEGER, from_boss INTEGER DEFAULT 0, tpl_key TEXT, updated_at TEXT);`);
  const ins = db.prepare("INSERT INTO report_items (staff_id, item_date, title, done, tpl_key, updated_at) VALUES (?,?,?,?,?,?)");
  ins.run(111, '2026-12-08', '코트 청소', 1, null, '2026-12-09 10:00:00');   // 어제 할 일을 오늘 체크 → 오늘
  ins.run(111, '2026-12-09', '안 끝남', 0, null, null);
  ins.run(111, '2026-12-09', '체크리스트', 1, 'k1', '2026-12-09 09:00:00');
  ins.run(111, '2026-11-01', '오래된 것', 1, null, null);   // 14일 밖
  const app = express();
  app.use(cookieParser());
  const router = express.Router();
  router.use((req, res, next) => { req.rsess = jwt.verify(req.cookies.s, 'k'); next(); });
  const checkedOf = (id, from, to) => db.prepare("SELECT title, substr(COALESCE(updated_at, item_date),1,10) AS date FROM report_items WHERE staff_id=? AND done=1 AND tpl_key IS NULL AND substr(COALESCE(updated_at, item_date),1,10) BETWEEN ? AND ?").all(id, from, to);
  mount(router, db, { bizToday: () => '2026-12-09', checkedOf });
  app.use(router);
  const server = app.listen(0);
  try {
    const j = await (await get(`http://127.0.0.1:${server.address().port}`, { isBoss: true })).json();
    assert.deepStrictEqual(j.managers[0].checked, [{ title: '코트 청소', date: '2026-12-09' }]);
  } finally { server.close(); }
});

test('?date= 이면 그날 하루만 (일일보고 탭: 고른 날짜 것만)', async () => {
  const { server, base } = makeServer();
  try {
    const j = await (await fetch(`${base}/daily/recent?date=2026-12-08`, { headers: { cookie: 's=' + jwt.sign({ isBoss: true }, 'k') } })).json();
    assert.deepStrictEqual(j.items.map(i => [i.name, i.rdate]), [['Tulgaa', '2026-12-08']]);
  } finally { server.close(); }
});

test('대표 확인 여부(boss_ok)가 보고마다 붙는다 — 사업장은 사업장·날짜, 총매니저는 날짜·사람', async () => {
  const db = new Database(':memory:');
  db.exec(`CREATE TABLE report_users (id INTEGER PRIMARY KEY, name TEXT);
    CREATE TABLE report_daily_log (id INTEGER PRIMARY KEY AUTOINCREMENT, site TEXT, rdate TEXT, staff_id INTEGER, at TEXT, data TEXT);
    CREATE TABLE report_gm_daily (id INTEGER PRIMARY KEY AUTOINCREMENT, rdate TEXT, staff_id INTEGER, at TEXT, data TEXT);
    CREATE TABLE report_daily (id INTEGER PRIMARY KEY, site TEXT, rdate TEXT, boss_ok INTEGER DEFAULT 0);
    CREATE TABLE report_gm_daily_boss (rdate TEXT, staff_id INTEGER, boss_ok INTEGER DEFAULT 0);
    INSERT INTO report_users VALUES (54,'미가'),(111,'Tulgaa'),(55,'구엔');
    INSERT INTO report_daily (site, rdate, boss_ok) VALUES ('센터','2026-12-08',1),('피트니스','2026-12-08',0);
    INSERT INTO report_gm_daily_boss VALUES ('2026-12-09',54,1);`);
  const ins = db.prepare("INSERT INTO report_daily_log (site, rdate, staff_id, at, data) VALUES (?,?,?,?,'{}')");
  ins.run('센터', '2026-12-08', 111, '2026-12-08 21:00:00'); ins.run('피트니스', '2026-12-08', 55, '2026-12-08 21:01:00');
  db.prepare("INSERT INTO report_gm_daily (rdate, staff_id, at, data) VALUES ('2026-12-09',54,'2026-12-09 20:00:00','{}')").run();
  const app = express(); app.use(cookieParser());
  const router = express.Router();
  router.use((req, res, next) => { req.rsess = jwt.verify(req.cookies.s, 'k'); next(); });
  mount(router, db, { bizToday: () => '2026-12-09' });
  app.use(router);
  const server = app.listen(0);
  const j = await (await get(`http://127.0.0.1:${server.address().port}`, { isBoss: true })).json();
  assert.deepStrictEqual(j.items.map(i => [i.name, i.boss_ok]), [['미가', true], ['구엔', false], ['Tulgaa', true]]);
  server.close();
});
