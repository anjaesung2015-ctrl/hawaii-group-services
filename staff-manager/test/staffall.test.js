const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const cookieParser = require('cookie-parser');
const Database = require('better-sqlite3');
const jwt = require('jsonwebtoken');
const createReportRoutes = require('../report-simple');
const createAttendance = require('../attendance');
const SECRET = 'test-secret';

test('종합에서 직원을 누르면 그 사람이 한 것만 날짜별로 다 나온다, 대표만', async () => {
  const db = new Database(':memory:');
  db.exec("CREATE TABLE report_users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, pin_hash TEXT NOT NULL, is_active INTEGER DEFAULT 1)");
  db.exec("INSERT INTO report_users (name, pin_hash) VALUES ('가','x'),('나','x')");
  const app = express(); app.use(express.json()); app.use(cookieParser());
  createAttendance(db, { secret: SECRET });
  app.use('/r', createReportRoutes(db, { secret: SECRET, bossPw: 'b' }));
  const server = app.listen(0);
  const get = (qs, sess) => fetch(`http://127.0.0.1:${server.address().port}/r/staff-all?${qs}`, { headers: { cookie: 'report_sess=' + jwt.sign(sess || { isBoss: true }, SECRET) } });
  try {
    const it = db.prepare("INSERT INTO report_items (staff_id, period, item_date, title, memo, done, from_boss) VALUES (?,'today',?,?,'',?,1)");
    const id = it.run(1, '2026-08-03', 'A', 1).lastInsertRowid;
    it.run(1, '2026-08-04', 'B', 0); it.run(1, '2026-07-31', '지난달', 1); it.run(2, '2026-08-03', '남의 것', 1);
    db.prepare("INSERT INTO report_asg_log (item_id, staff_id, at, kind, pct, note) VALUES (?,1,'2026-08-05 10:00:00','note',50,'절반')").run(id);
    db.prepare("INSERT INTO report_activity (staff_id, at, name, kind, detail) VALUES (1,'2026-08-05 09:00:00','가','weekly','x'),(1,'2026-08-05 09:00:30','가','weekly','x'),(1,'2026-08-05 09:01:00','가','item','중복')").run();
    db.prepare("INSERT INTO report_staff_daily (staff_id, rdate, at, data) VALUES (1,'2026-08-04','2026-08-04 20:00:00','{\"done\":\"청소\"}'),(2,'2026-08-04','2026-08-04 20:00:00','{\"done\":\"남\"}')").run();
    db.prepare("INSERT INTO report_attendance (staff_id, work_date, check_in, check_out) VALUES (1,'2026-08-03','09:00','18:00')").run();
    const d = await (await get('staff_id=1&month=2026-08')).json();
    assert.deepStrictEqual(d.days.map(x => x.date), ['2026-08-05', '2026-08-04', '2026-08-03']);
    assert.deepStrictEqual(d.days[0].events.map(e => [e.at, e.kind, e.text, e.n]), [['09:00', 'save', 'x', 2], ['10:00', 'prog', '절반', undefined]]);
    assert.deepStrictEqual(d.days[1].reports.map(r => r.data.done), ['청소']);
    assert.deepStrictEqual(d.days[2].items.map(i => i.title), ['A']);
    assert.deepStrictEqual(d.days[2].work, { in: '09:00', out: '18:00' });
    assert.strictEqual((await get('staff_id=1&month=2026-08', { staff_id: 1, name: '가', isBoss: false })).status, 403);
    assert.strictEqual((await get('staff_id=1&month=2026-13')).status, 400);
    assert.strictEqual((await get('staff_id=99&month=2026-08')).status, 404);
  } finally { server.close(); }
});
