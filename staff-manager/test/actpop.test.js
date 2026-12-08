const test = require('node:test');
const assert = require('node:assert');
const Database = require('better-sqlite3');

// 대표 화면 팝업: /activity?after=ID 는 그 뒤 새 소식만, 할 일 완료는 기록만(폰 알림 없음) (2026-12-08)
test('activity?after: 새 소식만 + 할 일 완료 기록, 폰 알림은 안 감', async () => {
  const express = require('express');
  const cookieParser = require('cookie-parser');
  const jwt = require('jsonwebtoken');
  const db = new Database(':memory:');
  db.exec(`CREATE TABLE report_users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, pin_hash TEXT NOT NULL, is_active INTEGER DEFAULT 1)`);
  const sent = [];
  const app = express(); app.use(express.json()); app.use(cookieParser());
  app.use('/api/report', require('../report-simple')(db, { secret: 's', bossPw: 'b', today: () => '2026-12-08', notify: async (id, text) => { sent.push(text); } }));
  const add = (n, job) => db.prepare("INSERT INTO report_users (name, pin_hash, role, job) VALUES (?,?,'staff',?)").run(n, 'x', job).lastInsertRowid;
  const guen = add('구엔', '피트-매니저');
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api/report`;
  const ck = (p) => 'report_sess=' + jwt.sign(p, 's');
  const call = (m, q, c, b) => fetch(base + q, { method: m, headers: { 'Content-Type': 'application/json', cookie: c }, body: b ? JSON.stringify(b) : undefined });
  const wait = () => new Promise(r => setTimeout(r, 50));
  try {
    const G = ck({ staff_id: guen, name: '구엔', isBoss: false }), B = ck({ isBoss: true, staff_id: 6 });
    const start = await (await call('GET', '/activity?after=-1', B)).json();
    assert.deepStrictEqual(start, { last: 0, items: [] });
    // 기록 0건일 때 처음 연 기기(last=0)도 그 뒤 소식을 받아야 한다 (12/08 버그)
    await call('PUT', '/kpi-month', G, { site: '피트니스', month: '2026-12', items: [{ key: 'sales', target: 1000 }] });
    await wait();
    const first = await (await call('GET', '/activity?after=0', B)).json();
    assert.strictEqual(first.items.length, 1);
    const mark = first.last;
    assert.ok(mark > 0);
    const it = await (await call('POST', '/items', G, { period: 'today', item_date: '2026-12-08', title: '런닝머신 수리' })).json();
    assert.strictEqual((await call('PATCH', `/items/${it.id}`, G, { done: true })).status, 200);
    await call('PATCH', `/items/${it.id}`, G, { done: false });          // 해제는 소식 아님
    await call('PATCH', `/items/${it.id}`, G, { memo: '메모' });          // 메모도 아님
    await wait();
    const nw = await (await call('GET', `/activity?after=${mark}`, B)).json();
    assert.strictEqual(nw.items.length, 1);
    assert.strictEqual(nw.items[0].kind, 'item');
    assert.strictEqual(nw.items[0].detail, '런닝머신 수리');
    assert.strictEqual(nw.items[0].name, '구엔');
    assert.strictEqual(nw.last, nw.items[0].id);
    assert.ok(!sent.some(x => x.includes('할 일 완료')));                 // 폰 알림 없음
    assert.strictEqual((await (await call('GET', `/activity?after=${nw.last}`, B)).json()).items.length, 0);
    assert.strictEqual((await call('GET', '/activity?after=-1', G)).status, 403);
  } finally { server.close(); }
});
