const test = require('node:test');
const assert = require('node:assert');
const vm = require('vm');
const createChecklist = require('../checklist');
const Database = require('better-sqlite3');
const { loadApp } = require('./apphost');

// 직무별 일주일 업무표: 모든 파트, 매일/요일/매월로 나눔
test('업무표 데이터: 10개 직무, 업무 전부', () => {
  const db = new Database(':memory:');
  db.exec(`CREATE TABLE report_users (id INTEGER PRIMARY KEY, name TEXT, pin_hash TEXT, is_active INTEGER DEFAULT 1, role TEXT DEFAULT 'staff')`);
  db.exec(`CREATE TABLE report_items (id INTEGER PRIMARY KEY AUTOINCREMENT, staff_id INTEGER, period TEXT, item_date TEXT, title TEXT, memo TEXT, done INTEGER DEFAULT 0, from_boss INTEGER DEFAULT 0)`);
  const tb = createChecklist(db, {}).table();
  assert.strictEqual(tb.length, 10);
  assert.strictEqual(tb.reduce((n, j) => n + j.tasks.length, 0), 123);   // 업무표 118 + 마감 인증 6 - 단톡 마감 사진 1
  const clean = tb.find(j => j.key === '피트-청소');
  assert.ok(clean.tasks.every(x => x.ko && x.when));
});

test('업무표 화면: 매일·요일별·매월 구역, 몽골어', () => {
  const ctx = loadApp();
  const job = { key: 'x', label_ko: '피트니스 매니저', label_mn: 'Фитнес менежер', tasks: [
    { when: '매일', ko: '체크리스트 확인', mn: 'Шалгах' }, { when: '화', ko: '신규 유치 기획', mn: 'Шинэ', ex: '예시 9' },
    { when: '매월 첫 월', ko: '월간 결산', mn: 'Сарын' }] };
  const html = vm.runInContext('jobTableHtml', ctx)(job);
  assert.ok(html.includes('매일'));
  assert.ok(html.includes('화요일'));
  assert.ok(html.includes('매월'));
  assert.ok(html.includes('data-ex="예시 9"'));
  assert.ok(html.includes('총 3개'));
  vm.runInContext("setLang('mn')", ctx);
  assert.ok(vm.runInContext('jobTableHtml', ctx)(job).includes('Фитнес менежер'));
});

test('업무표 편집: 추가 → 오늘 체크리스트에 바로, 삭제 → 손 안 댄 오늘 항목 치움, 되살리기, 매니저는 자기 사업장 일반 직무만', async () => {
  const express = require('express');
  const cookieParser = require('cookie-parser');
  const jwt = require('jsonwebtoken');
  const createReportRoutes = require('../report-simple');
  const db2 = new Database(':memory:');
  db2.exec(`CREATE TABLE report_users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, pin_hash TEXT NOT NULL, is_active INTEGER DEFAULT 1)`);
  const app = express(); app.use(express.json()); app.use(cookieParser());
  app.use('/api/report', createReportRoutes(db2, { secret: 's', bossPw: 'b', today: () => '2026-12-02' }));
  const add = (n, job) => db2.prepare("INSERT INTO report_users (name, pin_hash, role, job) VALUES (?,?,'staff',?)").run(n, 'x', job).lastInsertRowid;
  const tol = add('톨가', '센터-매니저'), ing = add('잉해', '센터-청소');
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api/report`;
  const ck = (id, n) => 'report_sess=' + jwt.sign({ staff_id: id, name: n, isBoss: false }, 's');
  const call = (m, q, c, b) => fetch(base + q, { method: m, headers: { 'Content-Type': 'application/json', cookie: c }, body: b ? JSON.stringify(b) : undefined });
  const items = async () => (await (await call('GET', '/items?period=today&date=2026-12-02', ck(ing, '잉해'))).json()).filter(i => i.tpl_key).map(i => i.title);
  try {
    const before = await items();
    const T = ck(tol, '톨가'), K = encodeURIComponent('센터-청소');
    assert.strictEqual((await call('POST', `/jobtable/${K}/tasks`, T, { when: '매일', ko: '사우나 온도 기록', photo: 'close' })).status, 200);
    assert.ok((await items()).includes('사우나 온도 기록'));
    assert.strictEqual((await call('POST', `/jobtable/${K}/tasks`, T, { when: '매일', ko: '사우나 온도 기록' })).status, 409);
    const gone = before[0];
    assert.strictEqual((await call('DELETE', `/jobtable/${K}/tasks`, T, { ko: gone })).status, 200);
    assert.ok(!(await items()).includes(gone));
    const tb = (await (await call('GET', '/jobtable', T)).json()).find(j => j.key === '센터-청소');
    assert.ok(tb.editable && tb.removed.some(r => r.ko === gone) && tb.tasks.some(x => x.custom && x.photo === 'close'));
    assert.strictEqual((await (await call('POST', `/jobtable/${K}/tasks`, T, { ko: gone })).json()).restored, true);
    assert.ok((await items()).includes(gone));
    assert.strictEqual((await call('POST', `/jobtable/${encodeURIComponent('피트-청소')}/tasks`, T, { when: '매일', ko: 'x' })).status, 403);
    assert.strictEqual((await call('POST', `/jobtable/${encodeURIComponent('센터-매니저')}/tasks`, T, { when: '매일', ko: 'x' })).status, 403);
    assert.strictEqual((await call('POST', `/jobtable/${K}/tasks`, ck(ing, '잉해'), { when: '매일', ko: 'x' })).status, 403);
  } finally { server.close(); }
});

test('업무표 고치기: 원본·추가 줄 모두, 오늘 손 안 댄 항목은 새 글로, 체크한 항목은 기록 유지, 매니저 권한·중복', async () => {
  const express = require('express');
  const cookieParser = require('cookie-parser');
  const jwt = require('jsonwebtoken');
  const createReportRoutes = require('../report-simple');
  const db2 = new Database(':memory:');
  db2.exec(`CREATE TABLE report_users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, pin_hash TEXT NOT NULL, is_active INTEGER DEFAULT 1)`);
  const app = express(); app.use(express.json()); app.use(cookieParser());
  app.use('/api/report', createReportRoutes(db2, { secret: 's', bossPw: 'b', today: () => '2026-12-02' }));
  const add = (n, job) => db2.prepare("INSERT INTO report_users (name, pin_hash, role, job) VALUES (?,?,'staff',?)").run(n, 'x', job).lastInsertRowid;
  const tol = add('톨가', '센터-매니저'), ing = add('잉해', '센터-청소');
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api/report`;
  const ck = (id, n) => 'report_sess=' + jwt.sign({ staff_id: id, name: n, isBoss: false }, 's');
  const call = (m, q, c, b) => fetch(base + q, { method: m, headers: { 'Content-Type': 'application/json', cookie: c }, body: b ? JSON.stringify(b) : undefined });
  const items = async () => (await (await call('GET', '/items?period=today&date=2026-12-02', ck(ing, '잉해'))).json()).filter(i => i.tpl_key);
  try {
    const T = ck(tol, '톨가'), K = encodeURIComponent('센터-청소');
    const before = await items();
    const [a, b] = before.filter(i => !i.tpl_photo);   // 사진 필수 줄은 사진 없이 체크가 안 된다
    // 하나는 체크해 둔다 (기록)
    assert.strictEqual((await call('PATCH', `/items/${b.id}`, ck(ing, '잉해'), { done: true })).status, 200);
    // 원본 줄 고치기
    assert.strictEqual((await call('PATCH', `/jobtable/${K}/tasks`, T, { old_ko: a.title, ko: a.title + ' (고침)', when: a.tpl_when, mn: 'шинэ' })).status, 200);
    let now = await items();
    assert.ok(now.some(i => i.title === a.title + ' (고침)' && i.tpl_mn === 'шинэ'));
    assert.ok(!now.some(i => i.title === a.title));
    // 체크한 줄 고치기 → 체크한 항목은 그대로 남는다
    assert.strictEqual((await call('PATCH', `/jobtable/${K}/tasks`, T, { old_ko: b.title, ko: b.title + ' 2', when: b.tpl_when })).status, 200);
    now = await items();
    assert.ok(now.some(i => i.id === b.id && i.done));
    // 추가했던 줄 다시 고치기
    assert.strictEqual((await call('PATCH', `/jobtable/${K}/tasks`, T, { old_ko: a.title + ' (고침)', ko: a.title + ' (또)', when: '매일' })).status, 200);
    const tb = (await (await call('GET', '/jobtable', T)).json()).find(j => j.key === '센터-청소');
    assert.ok(tb.tasks.some(x => x.ko === a.title + ' (또)' && x.when === '매일'));
    assert.ok(tb.removed.some(x => x.ko === a.title));   // 원래 글은 되살리기 목록에
    // 중복·없는 줄·잘못된 언제
    assert.strictEqual((await call('PATCH', `/jobtable/${K}/tasks`, T, { old_ko: a.title + ' (또)', ko: b.title + ' 2' })).status, 409);
    assert.strictEqual((await call('PATCH', `/jobtable/${K}/tasks`, T, { old_ko: '없는 줄', ko: 'x' })).status, 404);
    assert.strictEqual((await call('PATCH', `/jobtable/${K}/tasks`, T, { old_ko: a.title + ' (또)', ko: 'y', when: '아무때나' })).status, 400);
    // 일반 직원은 못 고친다, 매니저는 다른 사업장 못 고친다
    assert.strictEqual((await call('PATCH', `/jobtable/${K}/tasks`, ck(ing, '잉해'), { old_ko: a.title + ' (또)', ko: 'z' })).status, 403);
    assert.strictEqual((await call('PATCH', `/jobtable/${encodeURIComponent('피트-청소')}/tasks`, T, { old_ko: 'x', ko: 'z' })).status, 403);
  } finally { server.close(); }
});

test('업무표 화면: 고칠 수 있으면 ✎ 버튼, 고치기 칸에 지금 값', () => {
  const ctx = loadApp();
  const job = { key: 'x', label_ko: '센터 청소', label_mn: 'Цэвэрлэгээ', editable: true, tasks: [
    { when: '마감', ko: '사우나 끄기', mn: 'Саун унтраах', photo: 'close' }] };
  const html = vm.runInContext('jobTableHtml', ctx)(job);
  assert.ok(html.includes('data-tedt="사우나 끄기"'));
  const ed = vm.runInContext('tableEditRow', ctx)(job.tasks[0]);
  assert.ok(ed.includes('value="사우나 끄기"'));
  assert.ok(ed.includes('value="Саун унтраах"'));
  assert.ok(/value="close" selected/.test(ed));
  assert.ok(/value="마감" selected/.test(ed));
  assert.ok(!vm.runInContext('jobTableHtml', ctx)({ ...job, editable: false }).includes('data-tedt'));
});

test('출근·마감 줄: 사진 필수 아니어도 📷 사진 올리기 버튼, 체크는 잠그지 않음', () => {
  const ctx = loadApp();
  ctx.state.period = 'today';
  const it = { id: 4, title: '[마감 점검] 문 잠금', tpl_key: 'k', tpl_when: '마감', tpl_photo_opt: 'close', item_date: ctx.itemDateFor('today'), photos: [] };
  const html = ctx.renderCheckItem(it);
  assert.ok(html.includes('capture="environment"'));
  assert.ok(html.includes('사진 올리기'));
  assert.ok(!html.includes('마감 사진 필요'));
  assert.ok(!/type="checkbox"[^>]*disabled/.test(html));
});

test('업무표 고치기: 총매니저는 매니저·총매니저 직무도 고친다, 직무 지정은 여전히 못 한다', async () => {
  const express = require('express');
  const cookieParser = require('cookie-parser');
  const jwt = require('jsonwebtoken');
  const createReportRoutes = require('../report-simple');
  const db2 = new Database(':memory:');
  db2.exec(`CREATE TABLE report_users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, pin_hash TEXT NOT NULL, is_active INTEGER DEFAULT 1)`);
  const app = express(); app.use(express.json()); app.use(cookieParser());
  app.use('/api/report', createReportRoutes(db2, { secret: 's', bossPw: 'b', today: () => '2026-12-02' }));
  const add = (n, job) => db2.prepare("INSERT INTO report_users (name, pin_hash, role, job) VALUES (?,?,'staff',?)").run(n, 'x', job).lastInsertRowid;
  const miga = add('미가', '총매니저'), tol = add('톨가', '센터-매니저'), ing = add('잉해', '센터-청소');
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api/report`;
  const ck = (id, n) => 'report_sess=' + jwt.sign({ staff_id: id, name: n, isBoss: false }, 's');
  const call = (m, q, c, b) => fetch(base + q, { method: m, headers: { 'Content-Type': 'application/json', cookie: c }, body: b ? JSON.stringify(b) : undefined });
  try {
    const M = ck(miga, '미가'), T = ck(tol, '톨가');
    const tb = await (await call('GET', '/jobtable', M)).json();
    assert.ok(tb.every(j => j.editable), '총매니저는 전부 고칠 수 있다');
    for (const key of ['총매니저', '센터-매니저', '피트-매니저']) {
      const ko = tb.find(j => j.key === key).tasks[0].ko;
      const K = encodeURIComponent(key);
      assert.strictEqual((await call('PATCH', `/jobtable/${K}/tasks`, M, { old_ko: ko, ko: ko + ' *' })).status, 200, key);
      assert.strictEqual((await call('POST', `/jobtable/${K}/tasks`, M, { when: '매일', ko: key + ' 새 줄' })).status, 200, key);
      assert.strictEqual((await call('DELETE', `/jobtable/${K}/tasks`, M, { ko: key + ' 새 줄' })).status, 200, key);
    }
    // 매니저는 여전히 매니저 직무 못 고친다
    assert.strictEqual((await call('POST', `/jobtable/${encodeURIComponent('센터-매니저')}/tasks`, T, { when: '매일', ko: 'x' })).status, 403);
    assert.ok(!(await (await call('GET', '/jobtable', T)).json()).find(j => j.key === '총매니저').editable);
    // 총매니저도 직원에게 매니저 직무는 못 준다
    assert.strictEqual((await call('PATCH', `/staff/${ing}`, M, { job: '센터-매니저' })).status, 403);
  } finally { server.close(); }
});

test('오늘·현황 화면: 고칠 수 있는 체크리스트 줄에 ✎, 못 고치면 없음', () => {
  const ctx = loadApp();
  ctx.state.period = 'today';
  ctx.state.isBoss = true;
  vm.runInContext(`JOBTABLE = [{ key: '센터-청소', editable: true, tasks: [{ when: '마감', ko: '사우나 끄기', mn: 'Саун' }] },
    { key: '피트-청소', editable: false, tasks: [{ when: '마감', ko: '샤워실 끄기' }] }]`, ctx);
  const it = { id: 1, title: '사우나 끄기', tpl_key: '센터-청소|사우나 끄기', tpl_when: '마감', item_date: ctx.itemDateFor('today') };
  assert.ok(ctx.renderCheckItem(it).includes('data-tpledit="센터-청소|사우나 끄기"'));
  assert.ok(!ctx.renderCheckItem({ ...it, tpl_key: '피트-청소|샤워실 끄기' }).includes('data-tpledit'));
  const ov = vm.runInContext('overviewCards', ctx)([{ staff_id: 2, name: '잉해', items: [it] }], true);
  assert.ok(ov.includes('data-tpledit'));
  vm.runInContext('JOBTABLE = null', ctx);
  assert.ok(!ctx.renderCheckItem(it).includes('data-tpledit'));
});

test('체크리스트 글자를 눌러도 고치기 (오늘·현황), 권한 없으면 안 눌림', () => {
  const ctx = loadApp();
  ctx.state.period = 'today';
  ctx.state.isBoss = true;
  vm.runInContext(`JOBTABLE = [{ key: '총매니저', editable: true, tasks: [{ when: '매일', ko: '직원 체크리스트 확인' }] }]`, ctx);
  const it = { id: 1, title: '직원 체크리스트 확인', tpl_key: '총매니저|직원 체크리스트 확인', tpl_when: '매일', item_date: ctx.itemDateFor('today') };
  assert.ok(/<span class="tx" data-tpledit="총매니저\|직원 체크리스트 확인"/.test(ctx.renderCheckItem(it)));
  const ov = vm.runInContext('overviewCards', ctx)([{ staff_id: 54, name: '미가', items: [it] }], true);
  assert.ok(/<span class="tx" data-tpledit=/.test(ov));
  vm.runInContext(`JOBTABLE[0].editable = false`, ctx);
  assert.ok(!vm.runInContext('overviewCards', ctx)([{ staff_id: 54, name: '미가', items: [it] }], true).includes('data-tpledit'));
});
