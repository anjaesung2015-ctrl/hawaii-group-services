// 📋 직원 보고 → 오늘 미팅 자동 (meeting.js, 2026-12-24)
const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const cookieParser = require('cookie-parser');
const Database = require('better-sqlite3');
const jwt = require('jsonwebtoken');
const createReportRoutes = require('../report-simple');
test('보고 내용이 번역돼 들어가고, 체크한 줄은 다음 날 안 나오고, 안 한 줄은 남는다', async () => {
  const st = { today: '2026-12-24' }, db = new Database(':memory:');
  db.exec('CREATE TABLE report_users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, pin_hash TEXT NOT NULL, is_active INTEGER DEFAULT 1)');
  db.prepare("INSERT INTO report_users (name, pin_hash) VALUES ('Gana','x')").run();
  let hook = null;
  const router = createReportRoutes(db, { secret: 's', bossPw: 'b', today: () => st.today, translate: async t => { if (hook) await hook(); return '번역:' + t; } });
  const app = express(); app.use(express.json()); app.use(cookieParser()); app.use('/r', router);
  const sv = app.listen(0), B = 'report_sess=' + jwt.sign({ isBoss: true }, 's');
  const call = async (m, p, b) => { const r = await fetch(`http://127.0.0.1:${sv.address().port}/r${p}`, { method: m, headers: { 'Content-Type': 'application/json', cookie: B }, body: b && JSON.stringify(b) }); return { s: r.status, j: await r.json() }; };
  const get = async () => (await call('GET', '/meeting')).j.meeting;
  try {
    assert.equal(await router.meeting.tick(), false, '보고가 없으면 안 만든다');
    const day = (d, o) => db.prepare('INSERT INTO report_staff_daily (staff_id, rdate, data) VALUES (1,?,?)').run(d, JSON.stringify(o)).lastInsertRowid;
    const a = day('2026-12-23', { issue: 'интернет гацна\nус алга', done: 'цэвэрлэсэн' });
    day('2026-12-10', { done: 'хуучин' });
    db.prepare("INSERT INTO report_daily (site, rdate, staff_id, main_work, purchase) VALUES ('센터','2026-12-23',1,'한국어 보고','')").run();
    assert.equal(await router.meeting.tick(), true); assert.equal(await router.meeting.tick(), false, '바뀐 게 없으면 안 쓴다');
    let m = await get();
    assert.deepEqual(m.sections.map(s => s.items.length), [1, 2]);
    assert.equal(m.sections[0].items[0].t, 'Gana 12/23 · 문제·필요한 것: 번역:интернет гацна\n번역:ус алга');
    assert.equal(m.sections[0].items[0].o, 'интернет гацна\nус алга');
    assert.ok(m.sections[1].items.some(i => i.t.endsWith('한 일: 한국어 보고') && !i.o));
    // 화면이 올리는 나머지 줄과 합쳐지고, 번역을 기다리는 사이 누른 체크도 남는다
    const key = `rp-s${a}-issue`;
    day('2026-12-24', { done: 'шинэ' });
    hook = async () => { hook = null; assert.equal((await call('POST', '/meeting/check', { s: 9, i: 9, k: key, done: true })).s, 200); };
    m = (await call('PUT', '/meeting', { title: 'T', sections: [{ title: '1', items: [{ k: 'x', t: 'y' }] }] })).j.meeting;
    assert.deepEqual(m.sections.map(s => !!s.rep), [true, true, false]); assert.equal(m.sections[0].items[0].done, true);
    m = (await call('PUT', '/meeting', { title: 'T', sections: m.sections })).j.meeting; assert.equal(m.sections.length, 3, '두 번 안 들어간다');
    st.today = '2026-12-25'; await router.meeting.tick(); m = await get();
    assert.ok(!JSON.stringify(m).includes(key)); assert.ok(JSON.stringify(m).includes(`rp-s${a}-done`));
  } finally { sv.close(); }
});
