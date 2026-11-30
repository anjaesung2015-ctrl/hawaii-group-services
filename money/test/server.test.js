// node --test test/
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Database = require('better-sqlite3');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sec-'));
// 가짜 업무보고 직원 명단
const sdb = new Database(path.join(tmp, 'staff.db'));
sdb.exec(`CREATE TABLE report_users (id INTEGER PRIMARY KEY, name TEXT, job TEXT, role TEXT, is_active INTEGER);
INSERT INTO report_users VALUES (1,'사장님',NULL,'boss',1),(5,'관리자',NULL,'admin',1),(2,'미가','총매니저','staff',1),(3,'구엔','피트-매니저','staff',1),(4,'퇴사자','x','staff',0);`);
sdb.close();
Object.assign(process.env, { DATA_DIR: path.join(tmp, 'data'), STAFF_DB: path.join(tmp, 'staff.db'), INITIAL_PIN: '1234', TODAY: '2026-12-02' }); // 수요일

const { app, periodOf, mondayOf } = require('../server');
const SEED = require('../seed');
let cookie = '';
const srv = app.listen(0, '127.0.0.1');
const ready = new Promise(r => srv.on('listening', r));
test.after(() => srv.close());
async function call(p, method = 'GET', body) {
  await ready;
  const base = `http://127.0.0.1:${srv.address().port}/api/`;
  const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', cookie }, body: body ? JSON.stringify(body) : undefined });
  const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  return { status: r.status, body: await r.json() };
}

test('기간 계산', () => {
  assert.strictEqual(mondayOf('2026-12-03'), '2026-11-30');
  assert.strictEqual(mondayOf('2026-12-06'), '2026-11-30');   // 일요일은 그 주 월요일
  assert.strictEqual(periodOf('weekly', '2026-12-03'), 'W2026-11-30');
  assert.strictEqual(periodOf('monthly', '2026-12-03'), '2026-12');
  assert.strictEqual(periodOf('quarterly', '2026-11-30'), '2026-Q4');
  assert.strictEqual(periodOf('quarterly', '2027-01-02'), '2027-Q1');
  assert.strictEqual(periodOf('once', '2026-12-03'), 'once');
});

test('로그인 없이는 막힘, PIN 로그인', async () => {
  assert.strictEqual((await call('today')).status, 401);
  assert.strictEqual((await call('login', 'POST', { pin: '9999' })).status, 401);
  assert.strictEqual((await call('login', 'POST', { pin: '1234' })).status, 200);
});

test('오늘: 추천 계획이 들어 있고, 수요일 주간 할 일 표시·밀림', async () => {
  const t = (await call('today')).body;
  assert.strictEqual(t.date, '2026-12-02');
  assert.strictEqual(t.plans.length, SEED.length);
  const mon = t.plans.find(p => p.freq === 'weekly' && p.wday === 1);
  const wed = t.plans.find(p => p.freq === 'weekly' && p.wday === 3);
  const thu = t.plans.find(p => p.freq === 'weekly' && p.wday === 4);
  assert.ok(mon.late && !wed.late && wed.todayPick && !thu.late && !thu.todayPick);
  // 직원 명단: 활성 staff 2명, 둘 다 1:1 기록 없음
  assert.deepStrictEqual(t.no1on1.map(p => p.name), ['미가', '구엔']);
  assert.deepStrictEqual(t.learn, { month: '2026-12', count: 0, target: 4 });
});

test('완료 체크는 기간 단위 (주간 → 같은 주 다른 날도 완료)', async () => {
  const t = (await call('today')).body;
  const mon = t.plans.find(p => p.freq === 'weekly' && p.wday === 1);
  const daily = t.plans.find(p => p.freq === 'daily');
  assert.strictEqual((await call(`plans/${mon.id}/done`, 'POST', {})).body.period, 'W2026-11-30');
  await call(`plans/${daily.id}/done`, 'POST', {});
  let a = (await call('today?date=2026-12-05')).body;
  assert.ok(a.plans.find(p => p.id === mon.id).done);
  assert.ok(!a.plans.find(p => p.id === mon.id).late);
  assert.ok(!a.plans.find(p => p.id === daily.id).done);           // 매일 할 일은 날마다 새로
  a = (await call('today?date=2026-12-07')).body;                  // 다음 주
  assert.ok(!a.plans.find(p => p.id === mon.id).done);
  await call(`plans/${mon.id}/done?date=2026-12-02`, 'DELETE');
  assert.ok(!(await call('today')).body.plans.find(p => p.id === mon.id).done);
});

test('계획 추가·고치기·끄기·지우기', async () => {
  assert.strictEqual((await call('plans', 'POST', { freq: 'weekly', wday: 9, title: 'x' })).status, 400);
  assert.strictEqual((await call('plans', 'POST', { freq: 'daily', title: '' })).status, 400);
  const id = (await call('plans', 'POST', { freq: 'weekly', wday: 3, title: '매니저 회의', why: 'w', how: 'h' })).body.id;
  assert.ok((await call('today')).body.plans.some(p => p.id === id && p.todayPick));
  await call(`plans/${id}`, 'PUT', { title: '매니저 회의 30분', freq: 'monthly', wday: 3 });
  let p = (await call('plans')).body.find(x => x.id === id);
  assert.strictEqual(p.title, '매니저 회의 30분'); assert.strictEqual(p.wday, null);   // 매주가 아니면 요일 없음
  await call(`plans/${id}`, 'PUT', { active: false });
  assert.ok(!(await call('today')).body.plans.some(x => x.id === id));
  await call(`plans/${id}/done`, 'POST', {});
  await call(`plans/${id}`, 'DELETE');
  assert.ok(!(await call('plans')).body.some(x => x.id === id));
});

test('내 할 일: 추가·완료·밀림·삭제', async () => {
  assert.strictEqual((await call('tasks', 'POST', { title: ' ' })).status, 400);
  const a = (await call('tasks', 'POST', { title: '구엔 급여 상담', due: '2026-12-01' })).body.id;
  const b = (await call('tasks', 'POST', { title: '교육비 규칙 초안' })).body.id;
  let t = (await call('today')).body.tasks;
  assert.ok(t.find(x => x.id === a).overdue && !t.find(x => x.id === b).overdue);
  await call(`tasks/${a}`, 'PATCH', { done: true });
  t = (await call('today')).body.tasks;
  assert.ok(t.find(x => x.id === a).done);                          // 오늘 끝낸 건 오늘 화면에 남음
  assert.ok(!(await call('today?date=2026-12-04')).body.tasks.some(x => x.id === a));
  await call(`tasks/${b}`, 'DELETE');
  assert.ok(!(await call('tasks')).body.some(x => x.id === b));
});

test('직원 노트: 1:1 기록하면 30일 알림에서 빠지고, 성장 목표가 보임', async () => {
  assert.strictEqual((await call('notes', 'POST', { person: '미가', kind: 'x', text: 'a' })).status, 400);
  assert.strictEqual((await call('notes', 'POST', { person: '미가', kind: 'praise', text: '' })).status, 400);
  await call('notes', 'POST', { person: '미가', kind: '1on1', date: '2026-11-20', text: '요즘 바쁨. 엑셀 배우고 싶음' });
  await call('notes', 'POST', { person: '구엔', kind: '1on1', date: '2026-10-01', text: '오래 전' });
  await call('notes', 'POST', { person: '미가', kind: 'goal', text: '3월까지 월간KPI 혼자 정리' });
  await call('notes', 'POST', { person: '새 코치', kind: 'memo', text: '다음 주 시작' });
  const t = (await call('today')).body;
  assert.deepStrictEqual(t.no1on1.map(p => [p.name, p.days]), [['구엔', 62]]);
  const ppl = (await call('people')).body;
  const mi = ppl.find(p => p.name === '미가');
  assert.strictEqual(mi.days1on1, 12); assert.strictEqual(mi.goal.text, '3월까지 월간KPI 혼자 정리');
  assert.ok(ppl.find(p => p.name === '새 코치').gone);              // 명단에 없는 사람도 기록은 보임
  assert.ok(!ppl.some(p => p.name === '사장님' || p.name === '퇴사자' || p.name === '관리자'));   // 관리자 계정은 직원 아님
  const notes = (await call('notes?person=' + encodeURIComponent('미가'))).body;
  assert.strictEqual(notes.length, 2);
  await call('notes/' + notes[0].id, 'DELETE');
  assert.strictEqual((await call('notes?person=' + encodeURIComponent('미가'))).body.length, 1);
});

test('배움 기록과 목표', async () => {
  assert.strictEqual((await call('learn', 'POST', { topic: '' })).status, 400);
  assert.strictEqual((await call('learn', 'POST', { topic: 'a', people: 'x' })).status, 400);
  await call('learn', 'POST', { topic: '스트링 작업 기초', teacher: '톨가', people: '4', memo: '다음엔 실습' });
  await call('learn', 'POST', { topic: '지난달', date: '2026-11-27' });
  const l = (await call('learn')).body;
  assert.strictEqual(l.rows.length, 1); assert.strictEqual(l.rows[0].people, 4);
  assert.strictEqual((await call('learn?month=2026-11')).body.rows.length, 1);
  assert.strictEqual((await call('settings', 'PUT', { learn_target: 0 })).status, 400);
  await call('settings', 'PUT', { learn_target: 6 });
  assert.deepStrictEqual((await call('today')).body.learn, { month: '2026-12', count: 1, target: 6 });
});

test('다시 켜도 추천 목록은 두 번 들어가지 않음, 예전 가계부 표는 없음', () => {
  const db = new Database(path.join(tmp, 'data', 'ledger.db'), { readonly: true });
  assert.ok(!db.prepare("SELECT 1 FROM sqlite_master WHERE name='entry'").get());
  assert.strictEqual(db.prepare("SELECT value FROM setting WHERE key='seeded'").get().value, '1');
  db.close();
});
