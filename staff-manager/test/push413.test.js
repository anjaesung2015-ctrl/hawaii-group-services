const test = require('node:test');
const assert = require('node:assert');
const Database = require('better-sqlite3');
const createPush = require('../push');

// 긴 지시문(한글+몽골어)이 폰 알림 4KB 제한을 넘어 413 으로 거절되던 문제 (2026-12-08)
test('폰 알림: 긴 본문은 3000바이트 안으로 잘라 보낸다, 짧은 건 그대로', async () => {
  const db = new Database(':memory:');
  const sent = [];
  const push = createPush(db, { secret: 's', publicKey: 'K', send: async (sub, payload) => { sent.push(payload); } });
  db.prepare("INSERT INTO report_push (staff_id, endpoint, p256dh, auth) VALUES (1,'e','p','a')").run();
  const long = ('📌 오늘 매니저 지시 — 매출 달성률 확인 / Өнөөдрийн ажил шалгах\n').repeat(120);
  assert.strictEqual(await push.sendTo(1, { title: '지시', body: long }), 1);
  assert.ok(Buffer.byteLength(sent[0]) <= 3000, Buffer.byteLength(sent[0]));
  const p = JSON.parse(sent[0]);
  assert.ok(p.body.startsWith('📌 오늘 매니저 지시'));
  assert.match(p.body, /앱에서 전체 보기/);
  await push.sendTo(1, { title: '짧음', body: '안녕' });
  assert.strictEqual(JSON.parse(sent[1]).body, '안녕');
});
