const test = require('node:test');
const assert = require('node:assert');
const Database = require('better-sqlite3');
const vm = require('vm');
const { loadApp } = require('./apphost');

// 2026-12-25 대표: 주간 KPI 「승인」 버튼을 보이게 + 승인하면 올린 매니저에게 알림
test('주간 KPI 승인 → 올린 매니저에게 알림 한 번, 취소·재저장 때는 안 감', async () => {
  const express = require('express'), jwt = require('jsonwebtoken');
  const db = new Database(':memory:');
  db.exec(`CREATE TABLE report_users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, pin_hash TEXT NOT NULL, is_active INTEGER DEFAULT 1)`);
  const sent = [];
  const app = express(); app.use(express.json()); app.use(require('cookie-parser')());
  app.use('/r', require('../report-simple')(db, { secret: 's', bossPw: 'b', today: () => '2026-12-25', notify: async (id, text, title, o) => { sent.push({ id, text, link: (o || {}).link }); } }));
  const id = db.prepare("INSERT INTO report_users (name, pin_hash, role, job) VALUES ('구엔','x','staff','피트-매니저')").run().lastInsertRowid;
  const server = app.listen(0), base = `http://127.0.0.1:${server.address().port}/r`;
  const call = (m, q, p, b) => fetch(base + q, { method: m, headers: { 'Content-Type': 'application/json', cookie: 'report_sess=' + jwt.sign(p, 's') }, body: JSON.stringify(b) });
  const B = { isBoss: true, staff_id: 6 }, G = { staff_id: id, name: '구엔', isBoss: false }, k = { site: '피트니스', week: '2026-12-21' };
  const mine = async () => { await new Promise(r => setTimeout(r, 40)); return sent.filter(x => x.id === id); };
  try {
    await call('PUT', '/weekly', G, { week: k.week, tasks: [{ t: '이벤트' }] });
    assert.strictEqual((await call('PATCH', '/weekly/boss', G, { ...k, boss_ok: true })).status, 403);
    assert.strictEqual((await call('PATCH', '/weekly/boss', B, { ...k, boss_ok: true, boss_comment: '좋아요' })).status, 200);
    let m = await mine();
    assert.strictEqual(m.length, 1);
    assert.ok(m[0].text.includes('대표 승인') && m[0].text.includes('좋아요') && m[0].link === 'go:kpi:2026-12-21:피트니스', JSON.stringify(m));
    await call('PATCH', '/weekly/boss', B, { ...k, boss_ok: true });
    await call('PATCH', '/weekly/boss', B, { ...k, boss_ok: false });
    assert.strictEqual((await mine()).length, 1);
  } finally { server.close(); }
});

test('화면: 승인 전엔 「승인」 버튼, 승인 뒤엔 「승인됨 · 승인 취소」, 일일보고는 체크칸 그대로', () => {
  const ctx = loadApp();
  const box = (k, ok) => vm.runInContext(`bossBox('${k}', '센터', { boss_ok: ${ok}, boss_comment: '' })`, ctx);
  assert.ok(box('w', 0).includes('data-wappset="1"') && !box('w', 0).includes('data-wappset="0"'));
  assert.ok(box('w', 1).includes('data-wappset="0"') && box('w', 1).includes('checked'));
  assert.ok(!box('d', 0).includes('data-wappset') && box('d', 0).includes('data-bok'));
});
