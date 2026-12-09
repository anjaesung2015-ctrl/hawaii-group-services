// POST /tr — 화면 어디서든 쓰는 자동 번역 (2026-12-09)
const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const cookieParser = require('cookie-parser');
const Database = require('better-sqlite3');
const jwt = require('jsonwebtoken');
const createReportRoutes = require('../report-simple');

const SECRET = 'test-secret';
function makeServer(translate) {
  const calls = [];
  const db = new Database(':memory:');
  db.exec(`CREATE TABLE report_users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, pin_hash TEXT NOT NULL, is_active INTEGER DEFAULT 1)`);
  const spy = async (text, from, to) => { calls.push({ text, from, to }); return translate ? translate(text, from, to) : '[' + to + ']' + text; };
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/report', createReportRoutes(db, { secret: SECRET, bossPw: 'b', translate: spy }));
  const server = app.listen(0);
  return { server, calls, base: `http://127.0.0.1:${server.address().port}/api/report` };
}
const post = (base, body, cookie) => fetch(`${base}/tr`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
const staff = (extra) => 'report_sess=' + jwt.sign({ staff_id: 1, ...extra }, SECRET);

test('로그인 안 하면 401', async () => {
  const { server, base } = makeServer();
  assert.strictEqual((await post(base, { texts: ['안녕하세요 반갑습니다'], to: 'mn' })).status, 401);
  server.close();
});

test('몽골어 → 한국어, 한국어 → 몽골어 (줄마다 번역, 같은 언어 줄은 그대로)', async () => {
  const { server, base, calls } = makeServer();
  const ko = '코트 청소 완료\n2026-12-09';
  const mn = 'Талбай цэвэрлэсэн';
  let j = await (await post(base, { texts: [ko, mn], to: 'mn' }, staff())).json();
  assert.strictEqual(j.out[ko], '[mn]코트 청소 완료\n2026-12-09');
  assert.strictEqual(j.out[mn], undefined);
  j = await (await post(base, { texts: [ko, mn], to: 'ko' }, staff())).json();
  assert.strictEqual(j.out[mn], '[ko]Талбай цэвэрлэсэн');
  assert.strictEqual(j.out[ko], undefined);
  assert.strictEqual(calls.length, 2);
  server.close();
});

test('긴 줄(450자 넘음)은 잘라서 번역한다', async () => {
  const { server, base, calls } = makeServer();
  const long = Array(60).fill('오늘 회원 상담을 했습니다.').join(' ');
  const j = await (await post(base, { texts: [long], to: 'mn' }, staff())).json();
  assert.ok(j.out[long]);
  assert.ok(calls.length >= 2 && calls.every(c => c.text.length <= 450));
  server.close();
});

test('대표 직원 화면 보기 중에도 번역은 된다', async () => {
  const { server, base } = makeServer();
  const r = await post(base, { texts: ['코트 청소 완료'], to: 'mn' }, staff({ viewAs: true }));
  assert.strictEqual(r.status, 200);
  server.close();
});

test('번역기 실패 → 200, 빈 결과', async () => {
  const { server, base } = makeServer(async () => { throw new Error('down'); });
  const j = await (await post(base, { texts: ['코트 청소 완료'], to: 'mn' }, staff())).json();
  assert.deepStrictEqual(j.out, {});
  server.close();
});

test('잘못된 언어 400', async () => {
  const { server, base } = makeServer();
  assert.strictEqual((await post(base, { texts: ['코트'], to: 'en' }, staff())).status, 400);
  server.close();
});
