// 총매니저 보고가 대표에게 내용까지 가는지 · 긴 글 텔레그램 나누기 (2026-12-24)
const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const cookieParser = require('cookie-parser');
const Database = require('better-sqlite3');
const jwt = require('jsonwebtoken');
test('미가 보고: 내용·링크가 한 번 가고, 두 번 눌러도 한 건', async () => {
  const db = new Database(':memory:'), sent = [];
  db.exec('CREATE TABLE report_users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, pin_hash TEXT NOT NULL, is_active INTEGER DEFAULT 1)');
  const app = express(); app.use(express.json()); app.use(cookieParser());
  app.use('/r', require('../report-simple')(db, { secret: 's', bossPw: 'b', today: () => '2026-12-24', notify: async (id, text, title, o) => { sent.push({ id, text, title, link: o && o.link }); } }));
  const add = (n, r, j) => Number(db.prepare("INSERT INTO report_users (name, pin_hash, role, job) VALUES (?,'x',?,?)").run(n, r, j).lastInsertRowid);
  const boss = db.prepare("SELECT id FROM report_users WHERE role='boss'").get()?.id || add('사장', 'boss', null), gm = add('미가', 'staff', '총매니저');
  const sv = app.listen(0), cookie = 'report_sess=' + jwt.sign({ staff_id: gm, name: '미가', isBoss: false }, 's');
  const post = async b => (await fetch(`http://127.0.0.1:${sv.address().port}/r/gm-daily`, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify(b) })).json();
  try {
    const a = await post({ done: '병원', tomorrow: '행사' }), b = await post({ done: '병원', tomorrow: '행사' });
    assert.equal(a.id, b.id); assert.equal(db.prepare('SELECT COUNT(*) n FROM report_gm_daily').get().n, 1);
    await new Promise(r => setTimeout(r, 50));
    assert.deepEqual(sent, [{ id: boss, title: '미가 일일보고', link: `rep:2026-12-24#gm:${a.id}`, text: '📝 미가 — 총매니저 일일보고 12/24\n■ 오늘 한 일\n병원\n■ 내일 계획\n행사' }]);
    assert.notEqual((await post({ done: '다른 글' })).id, a.id);
  } finally { sv.close(); }
});
test('텔레그램: 긴 글은 나눠 보내고 < & 는 이스케이프', async () => {
  const createAlarm = require('../alarm'), long = Array.from({ length: 300 }, (_, i) => `${i} ` + 'ㄱ'.repeat(20)).join('\n');
  const parts = createAlarm.tgSplit(long);
  assert.ok(parts.length > 1 && parts.every(p => p.length <= 3500)); assert.equal(parts.join('\n'), long);
  assert.deepEqual(createAlarm.tgSplit('x'.repeat(8000)).map(p => p.length), [3500, 3500, 1000]);
  const db = new Database(':memory:'), out = [];
  db.exec('CREATE TABLE report_users (id INTEGER PRIMARY KEY, name TEXT); CREATE TABLE report_items (id INTEGER PRIMARY KEY)');
  const al = createAlarm(db, { secret: 's', send: async (c, t) => { out.push(t); } });
  db.prepare("INSERT INTO report_alarm (staff_id, chat_id) VALUES (1,'9')").run();
  await al.notify(1, 'a < b & c'); assert.deepEqual(out, ['a &lt; b &amp; c']);
});
