// node --test test/
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Database = require('better-sqlite3');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sec-'));
// 가짜 업무보고 앱: 직무표 + 직원 + 체크리스트·일일보고·팀 코칭
fs.writeFileSync(path.join(tmp, 'jobs.json'), JSON.stringify({ jobs: [
  { key: '총매니저', site: '전체', role: '총매니저' }, { key: '피트-매니저', site: '피트니스', role: '매니저' }, { key: '피트-리셉션', site: '피트니스', role: '리셉션' },
  { key: '센터-매니저', site: '센터', role: '매니저' }, { key: '센터-청소', site: '센터', role: '청소' }] }));
const sdb = new Database(path.join(tmp, 'staff.db'));
sdb.exec(`CREATE TABLE report_users (id INTEGER PRIMARY KEY, name TEXT, job TEXT, role TEXT, is_active INTEGER);
INSERT INTO report_users VALUES (1,'사장님',NULL,'boss',1),(2,'미가','총매니저','staff',1),(3,'구엔','피트-매니저','staff',1),(4,'퇴사자','x','staff',0),
  (5,'관리자',NULL,'admin',1),(6,'톨가','센터-매니저','staff',1),(7,'잉해','센터-청소','staff',1),(8,'Ganaa','피트-리셉션','staff',1);
CREATE TABLE report_items (id INTEGER PRIMARY KEY, staff_id INTEGER, item_date TEXT, done INTEGER, tpl_key TEXT);
CREATE TABLE report_daily (id INTEGER PRIMARY KEY, site TEXT, rdate TEXT, staff_id INTEGER, cash INTEGER, card INTEGER, transfer INTEGER, new_members INTEGER, complaints INTEGER, gm_comment TEXT);
CREATE TABLE report_coach (id INTEGER PRIMARY KEY, coach_id INTEGER, staff_id INTEGER, kind TEXT, cdate TEXT, text TEXT);`);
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
  // 대표가 직접 챙기는 건 매니저 3명 (팀원·관리자 계정·퇴사자는 아님)
  assert.deepStrictEqual(t.no1on1.map(p => p.name), ['미가', '구엔', '톨가']);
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
  assert.deepStrictEqual(t.no1on1.map(p => [p.name, p.days]), [['구엔', 62], ['톨가', null]]);   // 매니저는 2주 기준
  const ppl = (await call('people')).body;
  const mi = ppl.find(p => p.name === '미가');
  assert.strictEqual(mi.days1on1, 12); assert.strictEqual(mi.goal.text, '3월까지 월간KPI 혼자 정리');
  assert.ok(ppl.find(p => p.name === '새 코치').gone);              // 명단에 없는 사람도 기록은 보임
  assert.ok(!ppl.some(p => ['사장님', '퇴사자', '관리자', '잉해', 'Ganaa'].includes(p.name)));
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

test('매니저 점검표: 일일보고·본인/팀 체크리스트·팀원 면담·칭찬, 알림', async () => {
  const s = new Database(path.join(tmp, 'staff.db'));
  const it = s.prepare('INSERT INTO report_items (staff_id, item_date, done, tpl_key) VALUES (?,?,?,?)');
  [[6, 1], [6, 1], [6, 1], [6, 0], [7, 1], [7, 1], [8, 1], [8, 0], [3, 1], [3, 1]].forEach(([id, d], i) => it.run(id, '2026-11-30', d, 'k' + i));
  it.run(6, '2026-12-02', 0, 'today');   // 오늘 것은 세지 않음
  const rd = s.prepare('INSERT INTO report_daily (site, rdate, cash, card, gm_comment) VALUES (?,?,?,?,?)');
  for (let d = 25; d <= 30; d++) rd.run('센터', `2026-11-${d}`, null, null, d < 27 ? '좋아요' : null);
  rd.run('센터', '2026-12-01', 100, 50, null);
  rd.run('센터', '2026-11-01', 100, null, null);     // 지난달 같은 기간
  for (const d of ['11-28', '11-29', '11-30']) rd.run('피트니스', '2026-' + d, null, null, null);
  const co = s.prepare('INSERT INTO report_coach (coach_id, staff_id, kind, cdate, text) VALUES (?,?,?,?,?)');
  co.run(6, 7, '1on1', '2026-11-20', '허리'); co.run(6, 7, 'praise', '2026-12-01', '깨끗'); co.run(6, 7, 'goal', '2026-11-20', '라인 정리');
  co.run(2, 6, '1on1', '2026-11-01', '오래 전');
  s.close();

  const cards = (await call('managers')).body;
  const g = n => cards.find(c => c.name === n);
  assert.deepStrictEqual(cards.map(c => c.name), ['미가', '구엔', '톨가']);
  const tol = g('톨가');
  assert.deepStrictEqual([tol.report, tol.own, tol.teamCheck], [{ kind: 'site', done: 7, total: 7 }, 75, 100]);
  assert.deepStrictEqual(tol.team.map(m => [m.name, m.check, m.days1on1, m.daysPraise, m.goal]), [['잉해', 100, 12, 1, '라인 정리']]);
  assert.deepStrictEqual(tol.coaching, { size: 1, met30: 1, praise30: 1, feedback30: 0, goals: 1 });
  assert.deepStrictEqual(tol.alerts, ['나와 1:1 기록 없음', '본인 체크리스트 75%']);
  assert.deepStrictEqual(g('구엔').alerts, ['나와 1:1 62일 전', '일일보고 3/7일', '팀 체크리스트 50%', '팀원 면담 안 함: Ganaa', '30일간 팀원 칭찬 기록 없음']);
  const mi = g('미가');
  assert.deepStrictEqual([mi.gm, mi.report, mi.own, mi.teamCheck], [true, { kind: 'gm', done: 2, total: 10 }, null, 83]);
  assert.deepStrictEqual(mi.team.map(m => m.name), ['구엔', '톨가']);
  assert.deepStrictEqual(mi.alerts, ['일일보고 코멘트 2/10', '팀원 면담 안 함: 구엔, 톨가', '30일간 팀원 칭찬 기록 없음']);
  // 오늘 화면: '나와 1:1'은 따로 뜨므로 점검 알림에서는 뺀다
  const t = (await call('today')).body;
  assert.deepStrictEqual(t.managers.map(m => [m.name, m.alerts.length]), [['미가', 3], ['구엔', 4], ['톨가', 1]]);
});

test('회사 숫자: 사업장 매출(지난달 같은 기간 대비)·체크리스트·코칭', async () => {
  const c = (await call('company')).body;
  const cen = c.sites.find(x => x.site === '센터'), fit = c.sites.find(x => x.site === '피트니스');
  assert.deepStrictEqual([c.month, c.prevMonth, cen.sales, cen.prevSales, cen.change, cen.days], ['2026-12', '2026-11', 150, 100, 50, 1]);
  assert.deepStrictEqual([fit.sales, fit.change], [0, null]);
  assert.strictEqual(c.checklist7, 80);           // 10개 중 8개
  assert.strictEqual(c.coaching.praise, 1);
  assert.strictEqual(c.staff, 5);
});

test('나의 성장 목표와 주간 회고', async () => {
  assert.strictEqual((await call('mygoals', 'POST', { text: '' })).status, 400);
  const id = (await call('mygoals', 'POST', { text: '리더십 책 1권', due: '2026-12-31' })).body.id;
  assert.strictEqual((await call('today')).body.me.goals, 1);
  await call(`mygoals/${id}`, 'PATCH', { done: true });
  assert.strictEqual((await call('today')).body.me.goals, 0);
  assert.strictEqual((await call('mygoals')).body[0].done_at, '2026-12-02');
  assert.strictEqual((await call('reflect', 'PUT', { good: ' ', learned: '', next: '' })).status, 400);
  assert.strictEqual((await call('today')).body.me.reflected, false);
  await call('reflect', 'PUT', { good: '톨가와 1:1', learned: '듣는 게 먼저', next: '구엔 일일보고' });
  await call('reflect', 'PUT', { good: '톨가와 1:1 (고침)', learned: '', next: '' });                // 같은 주는 덮어씀
  await call('reflect', 'PUT', { date: '2026-11-25', good: '지난주' });
  const r = (await call('reflect')).body;
  assert.deepStrictEqual([r.week, r.cur.good, r.past.map(p => p.week)], ['W2026-11-30', '톨가와 1:1 (고침)', ['W2026-11-23']]);
  assert.strictEqual((await call('today')).body.me.reflected, true);
  await call(`mygoals/${id}`, 'DELETE');
  assert.strictEqual((await call('mygoals')).body.length, 0);
});

test('오늘 직원 지시 + 대표 확인할 것: 아침 지시 한국어본·지시 완료 여부·밀린 지시·KPI 제출·결정 필요·주간 승인', async () => {
  const s = new Database(path.join(tmp, 'staff.db'));
  s.exec(`ALTER TABLE report_items ADD COLUMN title TEXT; ALTER TABLE report_items ADD COLUMN from_boss INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE report_daily ADD COLUMN decision TEXT; ALTER TABLE report_daily ADD COLUMN boss_ok INTEGER NOT NULL DEFAULT 0;
    CREATE TABLE report_brief (rdate TEXT PRIMARY KEY, text TEXT);
    CREATE TABLE report_mscore_meta (role TEXT, month TEXT, submitted_at TEXT, boss_ok INTEGER DEFAULT 0);
    CREATE TABLE report_weekly (site TEXT, week_start TEXT, boss_ok INTEGER DEFAULT 0);`);
  s.prepare("INSERT INTO report_brief VALUES ('2026-12-02', '🌅 12/02(수) 오늘 매니저 지시')").run();
  const it = s.prepare('INSERT INTO report_items (staff_id, item_date, done, title, from_boss) VALUES (?,?,?,?,1)');
  it.run(3, '2026-12-02', 1, '오늘 매니저 지시'); it.run(6, '2026-12-02', 0, '오늘 매니저 지시'); it.run(6, '2026-11-28', 0, '옛 지시'); it.run(4, '2026-11-28', 0, '퇴사자 지시');
  s.prepare("INSERT INTO report_mscore_meta VALUES ('center','2026-11','2026-12-01 10:00',0),('fitness','2026-11','2026-12-01 10:00',1)").run();
  s.prepare("INSERT INTO report_daily (site, rdate, decision, boss_ok) VALUES ('피트니스','2026-12-01','할인 15%?',0)").run();
  s.prepare("INSERT INTO report_weekly VALUES ('센터','2026-11-30',0),('피트니스','2026-11-30',1)").run();
  s.close();
  const D = (await call('today')).body.desk;
  assert.strictEqual(D.brief, '🌅 12/02(수) 오늘 매니저 지시');
  assert.deepStrictEqual(D.orders.map(o => [o.name, o.done]), [['톨가', false], ['구엔', true]]);
  assert.deepStrictEqual(D.open, [{ name: '톨가', n: 1 }]);   // 퇴사자 제외
  assert.ok(D.checks.some(c => c.includes('센터 매니저 2026-11 KPI 점수표 제출됨')));
  assert.ok(!D.checks.some(c => c.includes('피트니스 매니저 2026-11')));
  assert.ok(D.checks.some(c => c.includes('결정 필요: 할인 15%?')));
  assert.ok(D.checks.some(c => c.includes('하와이클럽 이번 주 KPI')));
  assert.ok(D.checks.some(c => c.includes('하와이클럽 어제 일일보고 — 대표 확인 안 함')));
});
