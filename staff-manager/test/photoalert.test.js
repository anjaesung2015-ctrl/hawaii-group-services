const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const express = require('express');
const cookieParser = require('cookie-parser');
const Database = require('better-sqlite3');
const jwt = require('jsonwebtoken');
const createReportRoutes = require('../report-simple');

// 사진이 올라오면 대표에게 알림 — 한 사람이 연달아 올리면 모아서 한 번
const SECRET = 'test-secret';
const TUE = '2026-12-01';
const JPEG = 'data:image/jpeg;base64,' + Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2]).toString('base64');
const JOBS = [{ key: '센터-매니저', site: '센터', role: '매니저', label_ko: 'c', label_mn: 'c', tasks: [] }];
const wait = ms => new Promise(r => setTimeout(r, ms));

function makeServer() {
  const sent = [];
  const db = new Database(':memory:');
  db.exec(`CREATE TABLE report_users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, pin_hash TEXT NOT NULL, is_active INTEGER DEFAULT 1)`);
  const app = express();
  app.use(express.json({ limit: '8mb' }));
  app.use(cookieParser());
  app.use('/api/report', createReportRoutes(db, { secret: SECRET, bossPw: 'b', today: () => TUE, jobs: JOBS, clock: () => '14:00',
    photoDir: fs.mkdtempSync(path.join(os.tmpdir(), 'palert-')), photoAlertMs: 80,
    notify: async (id, text, title) => { sent.push({ id, text, title }); return true; } }));
  const add = (n, job) => db.prepare("INSERT INTO report_users (name, pin_hash, role, job) VALUES (?,?, 'staff', ?)").run(n, 'x', job).lastInsertRowid;
  const ids = { 바트: add('바트', null), 톨가: add('톨가', '센터-매니저') };
  const bossId = db.prepare("SELECT id FROM report_users WHERE role='boss'").get().id;
  const server = app.listen(0);
  return { ids, bossId, sent, server, base: `http://127.0.0.1:${server.address().port}/api/report` };
}
const as = (id) => 'report_sess=' + jwt.sign({ staff_id: id, name: 'x', isBoss: false }, SECRET, { expiresIn: '1d' });
const req = (base, method, q, c, body) => fetch(`${base}${q}`, { method, headers: { 'Content-Type': 'application/json', cookie: c }, body: body ? JSON.stringify(body) : undefined });

test('직원이 사진 3장 연달아 올리면 대표에게 알림 1번 (장수·할 일 이름)', async () => {
  const { server, base, ids, bossId, sent } = makeServer();
  try {
    const c = as(ids.바트);
    const a = (await (await req(base, 'POST', '/items', c, { period: 'today', item_date: TUE, title: '화장실 청소' })).json()).id;
    const b = (await (await req(base, 'POST', '/items', c, { period: 'today', item_date: TUE, title: '수건 정리' })).json()).id;
    await req(base, 'POST', `/items/${a}/photo`, c, { data: JPEG });
    await req(base, 'POST', `/items/${a}/photo`, c, { data: JPEG });
    await req(base, 'POST', `/items/${b}/photo`, c, { data: JPEG });
    assert.strictEqual(sent.length, 0);   // 바로 안 보내고 모은다
    await wait(200);
    assert.strictEqual(sent.length, 1);
    assert.strictEqual(sent[0].id, bossId);
    assert.strictEqual(sent[0].title, '사진 보고');
    assert.ok(sent[0].text.includes('바트 사진 3장'));
    assert.ok(sent[0].text.includes('화장실 청소, 수건 정리'));
  } finally { server.close(); }
});

test('매니저 일일보고 사진도 알림, 실패한 업로드는 알림 없음', async () => {
  const { server, base, ids, sent } = makeServer();
  try {
    assert.strictEqual((await req(base, 'POST', '/daily/photo', as(ids.톨가), { date: TUE, data: 'data:image/png;base64,AA' })).status, 400);
    await req(base, 'POST', '/daily/photo', as(ids.톨가), { date: TUE, data: JPEG });
    await wait(200);
    assert.strictEqual(sent.length, 1);
    assert.ok(sent[0].text.includes('톨가 사진 1장'));
    assert.ok(sent[0].text.includes('센터 일일보고'));
  } finally { server.close(); }
});
