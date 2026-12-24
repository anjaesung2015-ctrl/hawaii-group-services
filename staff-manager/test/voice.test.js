// 🎤 음성 지시 (voice.js, 2026-12-24)
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path'), vm = require('vm');
const express = require('express');
const cookieParser = require('cookie-parser');
const Database = require('better-sqlite3');
const jwt = require('jsonwebtoken');
const createReportRoutes = require('../report-simple');
const { parse, tidy } = require('../voice');
const { loadApp } = require('./apphost');
const P = [['미가', '', '총매니저'], ['구엔', '피트니스', '매니저'], ['잉해', '센터', '청소'], ['가나', '피트니스', '리셉션'], ['우가나', '피트니스', '트레이너'], ['무기', '피트니스', '청소'], ['Tulgaa', '센터', '매니저'], ['Temuujin', '센터', '카운터'], ['적승', '센터', '코치']]
  .map(([name, site, role], i) => ({ id: i + 1, name, site, role }));
const go = s => { const r = parse(s, P); return [r.ids.map(i => P[i - 1].name).sort().join(','), r.body]; };

test('받는 사람: 이름·묶음, 내용에 나온 이름은 아님', () => {
  const T = [
    ['구엔, 테무진에게 내일 아침 9시까지 로비 청소 먼저 하라고 전해줘', 'Temuujin,구엔', '내일 아침 9시까지 로비 청소 먼저 하세요'],
    ['구엔하고 테무진한테 창고 정리하라고 전해 줘', 'Temuujin,구엔', '창고 정리하세요'],
    ['우가나에게 미가가 도와준다고 전해줘', '우가나', '미가가 도와준다'],
    ['가나야 전화 받아', '가나', '전화 받아'],
    ['미가 매니저님 보고서 확인해 주세요', '미가', '보고서 확인해 주세요'],
    ['오늘 테무진에게 매점 청소하라고 말해줘', 'Temuujin', '오늘 매점 청소하세요'],
    ['센터 직원들에게 9시까지 오라고 전해줘', 'Temuujin,잉해,적승', '9시까지 오세요'],
    ['매니저들에게 회의라고 알려줘', 'Tulgaa,구엔,미가', '회의입니다'],
    ['청소 직원들에게 락스 섞지 말라고 전달해줘', '무기,잉해', '락스 섞지 마세요'],
    ['미가에게 세금 서류 확인해서 알려 달라고 전해줘', '미가', '세금 서류 확인해서 알려 주세요'],
    ['로비가 더러워 청소해', '', '로비가 더러워 청소해'],
    ['내일 미가가 쉬는 날이야', '', '내일 미가가 쉬는 날이야'],
    ['무기력하게 있지 마', '', '무기력하게 있지 마'],
  ];
  for (const [s, who, body] of T) assert.deepEqual(go(s), [who, body], s);
  assert.equal(parse('전체 직원에게 내일 쉬라고 전해줘', P).ids.length, 9);
  assert.equal(parse('모두 9시까지 출근하세요', P).ids.length, 9);
  assert.equal(parse('구엔, 테무진에게 청소하라고 전해줘', P).sure, true);
  assert.equal(parse('구헨 테무진에게 청소하라고 전해줘', P).sure, false, '못 알아들은 이름이 앞에 있으면 자동 전송 안 함');
  assert.equal(tidy('손님에게 가격표를 알려줘'), '손님에게 가격표를 알려줘');
});

test('보내기: 대표만, 몽골어+한국어로 저장, 같은 전송은 한 번만, 알림 안 간 사람', async () => {
  const db = new Database(':memory:'), notes = [];
  db.exec('CREATE TABLE report_users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, pin_hash TEXT NOT NULL, is_active INTEGER DEFAULT 1)');
  for (const n of ['구엔', 'Temuujin']) db.prepare("INSERT INTO report_users (name, pin_hash) VALUES (?,'x')").run(n);
  const app = express(); app.use(express.json()); app.use(cookieParser());
  app.use('/r', createReportRoutes(db, { secret: 's', bossPw: 'b', today: () => '2026-12-24', translate: async t => { if (/실패/.test(t)) throw new Error('x'); return 'МН ' + t; }, notify: async (id, text) => { notes.push([id, text]); if (id === 2) throw new Error('알림 보낼 곳 없음'); } }));
  const sv = app.listen(0), tk = o => 'report_sess=' + jwt.sign(o, 's'), B = tk({ isBoss: true }), G = tk({ staff_id: 1, name: '구엔', isBoss: false }), V = tk({ staff_id: 1, isBoss: false, viewAs: true });
  const post = async (p, c, b) => { const r = await fetch(`http://127.0.0.1:${sv.address().port}/r/voice/${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie: c }, body: JSON.stringify(b) }); return { s: r.status, j: await r.json() }; };
  const n = () => db.prepare('SELECT COUNT(*) n FROM report_items').get().n;
  try {
    for (const c of [G, V]) { assert.equal((await post('parse', c, { text: 'x' })).s, 403); assert.equal((await post('send', c, { ids: [1], ko: 'x', key: 'k' })).s, 403); }
    const p = (await post('parse', B, { text: '구엔, 테무진에게 청소하라고 전해줘' })).j;
    assert.deepEqual([p.ids, p.ko, p.mn], [[1, 2], '청소하세요', 'МН 청소하세요']);
    assert.equal((await post('parse', B, { text: '구엔에게 실패하라고 전해줘' })).j.mn, null);
    assert.deepEqual((await post('parse', B, { text: '구엔에게 말하기', whole: true })).j.ids, []);
    const body = { ids: [1, 2], ko: p.ko, mn: p.mn, key: 'k1' };
    const [a, b] = await Promise.all([post('send', B, body), post('send', B, body)]);
    assert.deepEqual(a.j, { ok: true, sent: ['구엔', 'Temuujin'], quiet: ['Temuujin'] }); assert.deepEqual(b.j, a.j);
    assert.equal(n(), 2); assert.equal(notes.length, 2);
    const it = db.prepare('SELECT * FROM report_items WHERE staff_id=2').get();
    assert.deepEqual([it.title, it.memo, it.from_boss, it.item_date, it.done], ['МН 청소하세요', '청소하세요', 1, '2026-12-24', 0]);
    for (const x of [{ ids: [] }, { ids: [99] }, { ids: [1, 99] }, { ko: '' }, { key: '' }]) assert.equal((await post('send', B, { ...body, key: 'k2', ...x })).s, 400);
    assert.equal(n(), 2);
  } finally { sv.close(); }
});

test('화면: 받는 사람·번역이 다 있을 때만 자동 전송, 글은 이스케이프', () => {
  const ctx = loadApp();
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'voice.js'), 'utf8'), ctx);
  const f = (s, d) => { ctx.__d = d; return vm.runInContext(s, ctx); }, d = { sure: true, ids: [1], ko: '<b>x', mn: 'y', people: [{ id: 1, name: 'A' }, { id: 2, name: 'B' }] };
  assert.ok(f('vocHtml(__d)', d).includes('&lt;b&gt;x'));
  assert.equal(f('vocAuto(__d)', d), true);
  for (const x of [{ sure: false }, { ids: [] }, { mn: null }, { ko: '' }]) assert.equal(f('vocAuto(__d)', { ...d, ...x }), false);
  assert.match(f('vocHtml(__d)', { ...d, ids: [] }), /id="vocGo" disabled/);
});
