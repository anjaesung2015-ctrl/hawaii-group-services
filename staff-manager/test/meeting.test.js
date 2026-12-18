const test = require('node:test');
const assert = require('node:assert');
const Database = require('better-sqlite3');

// 오늘 미팅 팝업 (2026-12-18): 대표만 보고 체크, 체크는 서버에 저장, 내용 바꿔도 같은 줄 체크 유지
test('미팅 팝업: 대표 전용·체크 저장·내용 교체', async () => {
  const express = require('express');
  const cookieParser = require('cookie-parser');
  const jwt = require('jsonwebtoken');
  const createReportRoutes = require('../report-simple');
  const db = new Database(':memory:');
  db.exec(`CREATE TABLE report_users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, pin_hash TEXT NOT NULL, is_active INTEGER DEFAULT 1)`);
  const app = express(); app.use(express.json()); app.use(cookieParser());
  app.use('/api/report', createReportRoutes(db, { secret: 's', bossPw: 'b', today: () => '2026-12-18' }));
  const sid = db.prepare("INSERT INTO report_users (name, pin_hash, role, job) VALUES ('미가','x','staff','총매니저')").run().lastInsertRowid;
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api/report`;
  const B = 'report_sess=' + jwt.sign({ isBoss: true, staff_id: 6 }, 's');
  const S = 'report_sess=' + jwt.sign({ staff_id: sid, name: '미가', isBoss: false }, 's');
  const call = (m, q, c, b) => fetch(base + q, { method: m, headers: { 'Content-Type': 'application/json', cookie: c }, body: b ? JSON.stringify(b) : undefined });
  try {
    assert.strictEqual((await (await call('GET', '/meeting', B)).json()).meeting, null);
    assert.strictEqual((await call('GET', '/meeting', S)).status, 403);
    assert.strictEqual((await call('PUT', '/meeting', S, { sections: [{ title: 'x', items: ['a'] }] })).status, 403);
    const p = await call('PUT', '/meeting', B, { title: '12/18 미팅', sections: [{ title: '전원', items: ['알림 켜기', '일일보고'] }, { title: '미가', items: [{ t: '대회 확정' }] }] });
    assert.strictEqual(p.status, 200);
    assert.strictEqual((await call('POST', '/meeting/check', B, { s: 1, i: 0, done: true })).status, 200);
    assert.strictEqual((await call('POST', '/meeting/check', B, { s: 5, i: 0, done: true })).status, 404);
    assert.strictEqual((await call('POST', '/meeting/check', S, { s: 0, i: 0, done: true })).status, 403);
    let m = (await (await call('GET', '/meeting?date=2026-12-18', B)).json()).meeting;
    assert.strictEqual(m.title, '12/18 미팅');
    assert.deepStrictEqual(m.sections.map(s => s.items.map(i => i.done)), [[false, false], [true]]);
    // 내용 바꿔도 같은 글 체크 유지
    await call('PUT', '/meeting', B, { title: '12/18 미팅', sections: [{ title: '미가', items: ['대회 확정', '코코카페'] }] });
    m = (await (await call('GET', '/meeting', B)).json()).meeting;
    assert.deepStrictEqual(m.sections[0].items, [{ t: '대회 확정', done: true }, { t: '코코카페', done: false }]);
    // 자동 채우기: 키(k)가 같으면 글(숫자)이 바뀌어도 체크 유지
    await call('PUT', '/meeting', B, { title: '자동', sections: [{ title: '전원', items: [{ k: 'all-push', t: '알림 안 켠 사람 7명' }, { k: 'all-zero', t: '체크 0개 9명' }] }] });
    await call('POST', '/meeting/check', B, { s: 0, i: 0, done: true });
    await call('PUT', '/meeting', B, { title: '자동', sections: [{ title: '전원', items: [{ k: 'all-zero', t: '체크 0개 3명' }, { k: 'all-push', t: '알림 안 켠 사람 2명' }] }] });
    m = (await (await call('GET', '/meeting', B)).json()).meeting;
    assert.deepStrictEqual(m.sections[0].items, [{ k: 'all-zero', t: '체크 0개 3명', done: false }, { k: 'all-push', t: '알림 안 켠 사람 2명', done: true }]);
  } finally { server.close(); }
});
