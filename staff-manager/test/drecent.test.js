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
