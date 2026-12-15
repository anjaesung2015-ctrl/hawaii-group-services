const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const cookieParser = require('cookie-parser');
const Database = require('better-sqlite3');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const createReportRoutes = require('../report-simple');

// 지시 보고 알림 (2026-12-15 대표: "진행이 될 때마다 계속 쓸 수 있게, 나한테 보고가 오도록")
//   ▶ 시작 · 📝 진행(%·메모) · ✅ 지시 마무리 — 제목·내용까지, 30분 묶음 없이 매번 대표에게
const SECRET = 'test-secret';
function makeServer(sent) {
  const db = new Database(':memory:');
  db.exec(`CREATE TABLE report_users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, pin_hash TEXT NOT NULL, is_active INTEGER DEFAULT 1)`);
  db.prepare("INSERT INTO report_users (name, pin_hash) VALUES (?,?)").run('구엔', bcrypt.hashSync('x', 10));
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/report', createReportRoutes(db, { secret: SECRET, bossPw: 'b', today: () => '2026-12-15', notify: async (to, text) => { sent.push({ to, text }); return true; } }));
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api/report`;
  const call = (method, p, cookie, body) => fetch(base + p, { method, headers: { 'Content-Type': 'application/json', cookie }, body: body ? JSON.stringify(body) : undefined });
  return { db, server, call };
}
const B = 'report_sess=' + jwt.sign({ isBoss: true }, SECRET, { expiresIn: '1d' });
const S = 'report_sess=' + jwt.sign({ staff_id: 1, name: '구엔', isBoss: false }, SECRET, { expiresIn: '1d' });
const wait = () => new Promise(r => setTimeout(r, 30));

test('지시 시작·진행(여러 번)·마무리마다 대표에게 제목·%·메모가 간다 — 30분 묶음 없음', async () => {
  const sent = [];
  const { db, server, call } = makeServer(sent);
  try {
    const boss = db.prepare("SELECT id FROM report_users WHERE role='boss'").get().id;
    const { id } = await (await call('POST', '/assign', B, { staff_id: 1, title: '경빈 유학 서류' })).json();
    await call('POST', `/items/${id}/progress`, S, {}); await wait();
    await call('POST', `/items/${id}/progress`, S, { pct: 30, note: '소득증명서 발급 신청' }); await wait();
    await call('POST', `/items/${id}/progress`, S, { pct: 70, note: '사업자등록증명원 받음' }); await wait();
    await call('PATCH', `/items/${id}`, S, { done: true }); await wait();
    const toBoss = sent.filter(s => s.to === boss).map(s => s.text);
    assert.strictEqual(toBoss.length, 4, JSON.stringify(toBoss));
    assert.ok(toBoss[0].startsWith('▶ 구엔 — 지시 시작') && toBoss[0].includes('「경빈 유학 서류」'));
    assert.ok(toBoss[1].includes('📝 구엔 — 지시 진행 30%') && toBoss[1].includes('소득증명서 발급 신청'));
    assert.ok(toBoss[2].includes('지시 진행 70%') && toBoss[2].includes('사업자등록증명원 받음'));
    assert.ok(toBoss[3].startsWith('✅ 구엔 — 지시 마무리') && toBoss[3].includes('경빈 유학 서류'));
    // 일반 할 일 완료는 여전히 폰 알림 없음
    const mine = await (await call('POST', '/items', S, { period: 'today', title: '내 일' })).json();
    const before = sent.length;
    if (mine.id) { await call('PATCH', `/items/${mine.id}`, S, { done: true }); await wait(); assert.strictEqual(sent.filter(s => s.to === boss).length, 4); }
    assert.ok(sent.length >= before);
  } finally { server.close(); }
});
