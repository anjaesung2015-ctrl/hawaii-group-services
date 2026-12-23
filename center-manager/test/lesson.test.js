'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { openDb } = require('../db');
const { createApp } = require('../server');

async function setup(t, iso = '2026-12-23T04:00:00Z', memberLinks = true) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lesson-'));
  const db = openDb(path.join(dir, 't.db'));
  const { hashPassword } = require('../db');
  db.prepare("INSERT INTO users (username,password,name,role) VALUES ('admin',?,'관리자','admin')").run(hashPassword('admin123'));
  const c = { now: new Date(iso) };
  const sent = [];
  const app = createApp({ db, clock: () => c.now, secret: 'test', memberLinks, notify: (m) => sent.push(m) });
  const srv = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  t.after(() => { srv.closeAllConnections(); srv.close(); db.close(); fs.rmSync(dir, { recursive: true }); });
  const url = 'http://127.0.0.1:' + srv.address().port;
  let cookie = '';
  const req = async (p, method = 'GET', body, h = {}) => {
    const r = await fetch(url + p, { method, headers: { 'Content-Type': 'application/json', cookie, ...h }, body: method === 'GET' ? undefined : JSON.stringify(body || {}) });
    if (r.headers.get('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0];
    return { status: r.status, d: await r.json().catch(() => null), h: r.headers };
  };
  return { req, c, db, url, sent, login: () => req('/api/login', 'POST', { username: 'admin', password: 'admin123' }), clear: () => { cookie = ''; }, get cookie() { return cookie; }, set cookie(v) { cookie = v; } };
}
const base = { name: '김민수', phone: '99', start_date: '2026-12-01', total: 10, prior_done: 4, fee: 300000, paid: true };

test('레슨생: 참여하기 +1/-1, 연속 20번 동시에 눌러도 1회만', async (t) => {
  const x = await setup(t); await x.login();
  const s = (await x.req('/api/lessons', 'POST', base)).d;
  assert.match(s.token, /^[\w-]{43}$/);
  x.clear();
  const rs = await Promise.all(Array.from({ length: 20 }, () => x.req(`/api/s/${s.token}/checkin`, 'POST')));
  assert.equal(rs.filter((r) => r.status === 200 && !r.d.already).length, 1);
  const v = (await x.req('/api/s/' + s.token)).d;
  assert.deepEqual([v.done, v.left, v.today_done, v.dates], [5, 5, true, ['2026-12-23']]);
});
test('울란바토르 자정이 지나면 다시 누를 수 있다', async (t) => {
  const x = await setup(t, '2026-12-23T15:59:00Z'); await x.login();   // 23:59 UB
  const s = (await x.req('/api/lessons', 'POST', base)).d, p = `/api/s/${s.token}/checkin`;
  await x.req(p, 'POST'); assert.equal((await x.req(p, 'POST')).d.already, true);
  x.c.now = new Date('2026-12-23T16:01:00Z');
  const r = (await x.req(p, 'POST')).d;
  assert.deepEqual([r.already, r.dates], [false, ['2026-12-23', '2026-12-24']]);
});
test('개인 링크: 자기 정보만, 연락처 없음, 틀린 링크·숨긴 사람 404', async (t) => {
  const x = await setup(t); await x.login();
  const s = (await x.req('/api/lessons', 'POST', base)).d; await x.req('/api/lessons', 'POST', { ...base, name: '다른사람' });
  const v = (await x.req('/api/s/' + s.token)).d;
  assert.ok(!('phone' in v) && !('id' in v) && !JSON.stringify(v).includes('다른사람'));
  assert.equal((await x.req('/api/s/1')).status, 404);
  assert.equal((await x.req('/api/s/' + 'A'.repeat(43))).status, 404);
  const n = (await x.req(`/api/lessons/${s.id}/new-link`, 'POST')).d;
  assert.equal((await x.req('/api/s/' + s.token)).status, 404);
  assert.equal((await x.req('/api/s/' + n.token)).status, 200);
  await x.req(`/api/lessons/${s.id}/hidden`, 'POST', { hidden: true });
  assert.equal((await x.req('/api/s/' + n.token)).status, 404);
});
test('2회 이하 안내, 0회면 막힘, 오래 지나도 횟수가 남으면 출석 가능', async (t) => {
  const x = await setup(t); await x.login();
  const mk = async (o) => (await x.req('/api/lessons', 'POST', { ...base, ...o })).d;
  const three = await mk({ prior_done: 7 }), one = await mk({ prior_done: 9 });
  assert.equal(three.low, false);
  assert.deepEqual([one.low, one.blocked], [true, false]);
  const r = (await x.req(`/api/s/${one.token}/checkin`, 'POST')).d;
  assert.deepEqual([r.left, r.blocked, r.today_done], [0, true, true]);
  x.c.now = new Date('2026-12-24T04:00:00Z');
  assert.deepEqual([(await x.req(`/api/s/${one.token}/checkin`, 'POST')).d.error], ['no_left']);
  x.c.now = new Date('2026-12-23T04:00:00Z');
  x.c.now = new Date('2028-12-23T04:00:00Z');
  assert.equal((await x.req(`/api/s/${three.token}/checkin`, 'POST')).status, 200);
});
test('대표: 대신 출석·취소·연장·재등록·수정, 누가 언제 했는지 기록', async (t) => {
  const x = await setup(t); await x.login();
  const s = (await x.req('/api/lessons', 'POST', base)).d, p = '/api/lessons/' + s.id;
  let r = (await x.req(p + '/attend', 'POST')).d;
  assert.equal(r.student.term.left, 5);
  assert.equal((await x.req('/api/lessons')).d.today_list.length, 1);
  const id = r.student.term.attended[0].id;
  r = (await x.req(`/api/attendance/${id}/cancel`, 'POST')).d; await x.req(`/api/attendance/${id}/cancel`, 'POST');
  assert.deepEqual([r.term.left, r.today_done], [6, false]);
  await x.req(p + '/attend', 'POST', { date: '2026-12-15' });
  assert.equal((await x.req(p + '/attend', 'POST', { date: '2026-12-24' })).status, 400);
  assert.equal((await x.req(p, 'PUT', { ...base, total: 4 })).d.error, 'total_below_done');
  assert.equal((await x.req(p, 'PUT', { ...base, paid: false })).d.term.paid, false);
  r = (await x.req(p + '/renew', 'POST', { start_date: '2026-12-23', total: 20, fee: 1 })).d;
  assert.deepEqual([r.term.done, r.term.left], [0, 20]);
  const d = (await x.req(p)).d;
  assert.deepEqual([d.history.length, d.history[0].done], [1, 5]);
  assert.deepEqual(d.log.map((l) => l.action), ['renew', 'edit', 'attend', 'cancel', 'attend', 'register']);
  assert.ok(d.log.every((l) => l.actor === 'admin' && l.at.startsWith('2026-12-23 12:00')));
  assert.equal((await x.req('/api/bank', 'PUT', { bank_name: 'Khan', bank_account: '5000', bank_holder: 'A' })).d.bank_account, '5000');
});
test('달력: 등록 전 날짜는 이미 진행한 횟수를 채우고, 그 뒤 날짜는 차감, 취소하면 원래대로', async (t) => {
  const x = await setup(t); await x.login();
  const s = (await x.req('/api/lessons', 'POST', { ...base, total: 5, prior_done: 1 })).d, p = '/api/lessons/' + s.id + '/attend';
  const go = async (date) => (await x.req(p, 'POST', { date })).d;
  let r = await go('2026-12-10');
  assert.deepEqual([r.from_prior, r.student.term.done, r.student.term.prior_done], [true, 1, 0]);
  r = (await x.req('/api/attendance/' + r.student.term.attended[0].id + '/cancel', 'POST')).d;
  assert.deepEqual([r.term.done, r.term.prior_done], [1, 1]);
  await go('2026-12-10');
  r = await go('2026-12-11');                       // 채울 횟수가 더 없으면 새로 차감
  assert.deepEqual([r.from_prior, r.student.term.done], [false, 2]);
  assert.equal((await go('2026-12-11')).already, true);
  x.c.now = new Date('2026-12-26T04:00:00Z');
  assert.equal((await go('2026-12-24')).student.term.done, 3);
  assert.equal((await go('2026-11-30')).error, 'before_start');
});
const E1 = { kind: 'elite', name: '선수', phone: '88', start_date: '2026-12-01', end_date: '2026-12-31', fee: 800000, paid: true };
test('선수반: 기간으로만, 출석해도 차감 없음, 종료일까지 되고 다음 날 막힘', async (t) => {
  const x = await setup(t); await x.login();
  const s = (await x.req('/api/lessons', 'POST', E1)).d, p = '/api/s/' + s.token;
  assert.deepEqual([s.kind, s.term.days_left, s.low, s.blocked, 'total' in s.term], ['elite', 9, false, false, false]);
  const rs = await Promise.all(Array.from({ length: 10 }, () => x.req(p + '/checkin', 'POST')));
  assert.equal(rs.filter((r) => r.status === 200 && !r.d.already).length, 1);
  let v = (await x.req(p)).d;
  assert.deepEqual([v.kind, v.done, v.days_left, 'left' in v, 'phone' in v], ['elite', 1, 9, false, false]);
  x.c.now = new Date('2026-12-25T04:00:00Z'); assert.equal((await x.req(p)).d.low, true);        // 7일 남음
  x.c.now = new Date('2026-12-31T15:59:00Z'); assert.equal((await x.req(p + '/checkin', 'POST')).d.done, 2);   // 마지막 날 23:59
  x.c.now = new Date('2026-12-31T16:01:00Z');
  v = (await x.req(p)).d; assert.deepEqual([v.blocked, v.low, v.days_left], [true, false, 0]);
  assert.equal((await x.req(p + '/checkin', 'POST')).d.error, 'period_over');
  assert.equal((await x.req('/api/lessons/' + s.id + '/attend', 'POST', { date: '2026-12-20' })).status, 200);   // 빠뜨린 날은 나중에도 체크
  assert.equal((await x.req('/api/lessons/' + s.id + '/attend', 'POST', { date: '2026-11-30' })).d.error, 'out_period');
});
test('선수반: 미리 재등록해도 지금 기간 출석 가능, 기록 유지, 수정·반 옮기기', async (t) => {
  const x = await setup(t); await x.login();
  const s = (await x.req('/api/lessons', 'POST', E1)).d, p = '/api/lessons/' + s.id;
  await x.req(p + '/attend', 'POST', { date: '2026-12-10' });
  let r = (await x.req(p + '/renew', 'POST', { kind: 'elite', start_date: '2027-01-01', end_date: '2027-01-31', fee: 1 })).d;
  assert.deepEqual([r.blocked, r.waiting, r.low, r.term.days_left], [false, false, false, 40]);
  assert.equal((await x.req('/api/s/' + s.token + '/checkin', 'POST')).d.done, 2);
  let d = (await x.req(p)).d;
  assert.deepEqual([d.days.length, d.periods.length, d.history[0].done, d.term.done], [2, 2, 2, 0]);
  assert.equal((await x.req(p, 'PUT', { ...E1, start_date: '2027-01-01', end_date: '2027-02-28' })).d.term.end_date, '2027-02-28');
  assert.match((await x.req(p)).d.log[0].detail, /end_date: 2027-01-31 → 2027-02-28/);
  r = (await x.req(p + '/renew', 'POST', { kind: 'lesson', start_date: '2026-12-23', total: 10 })).d;
  assert.deepEqual([r.kind, r.term.left], ['lesson', 10]);
  const y = (await x.req('/api/lessons', 'POST', { ...E1, start_date: '2027-01-05', end_date: '2027-02-04' })).d;
  assert.equal(y.waiting, true);
  assert.equal((await x.req('/api/s/' + y.token + '/checkin', 'POST')).d.error, 'not_started');
  const z = (await x.req('/api/lessons', 'POST', E1)).d; await x.req('/api/lessons/' + z.id + '/attend', 'POST', { date: '2026-12-05' });
  assert.equal((await x.req('/api/lessons/' + z.id, 'PUT', { ...E1, start_date: '2026-12-06' })).d.error, 'period_att');
  for (const o of [{ end_date: '' }, { end_date: '2026-11-30' }, { end_date: '2026-02-30' }]) assert.equal((await x.req('/api/lessons', 'POST', { ...E1, ...o })).d.error, 'bad_end');
});
test('특이사항: 등록·수정·지우기 기록, 정보 수정해도 유지, 레슨생 링크와 남의 선생님에게는 안 보임', async (t) => {
  const x = await setup(t); await x.login();
  const s = (await x.req('/api/lessons', 'POST', { ...base, note: '무릎 조심' })).d, p = '/api/lessons/' + s.id;
  assert.equal(s.note, '무릎 조심');
  assert.equal((await x.req(p, 'PUT', { ...base, name: '새이름' })).d.note, '무릎 조심');
  assert.equal((await x.req(p + '/note', 'POST', { note: ' 화요일만\n가능 ' })).d.note, '화요일만\n가능');
  assert.ok(!JSON.stringify((await x.req('/api/s/' + s.token)).d).includes('화요일'));
  assert.equal((await x.req(p + '/note', 'POST', { note: 'x'.repeat(1001) })).d.error, 'bad_note');
  assert.equal((await x.req(p + '/note', 'POST', { note: '' })).d.note, '');
  assert.deepEqual((await x.req(p)).d.log.map((l) => l.action), ['note', 'note', 'edit', 'register']);
  const e = (await x.req('/api/lessons', 'POST', { ...E1, note: '비밀메모' })).d;
  assert.ok(!JSON.stringify((await x.req('/api/s/' + e.token)).d).includes('비밀메모'));
  x.db.prepare("INSERT INTO users (username,password,name,role) VALUES ('c9',?,'c9','coach')").run(require('../db').hashPassword('coach-pass-1'));
  await x.req('/api/login', 'POST', { username: 'c9', password: 'coach-pass-1' });
  assert.equal((await x.req(p + '/note', 'POST', { note: 'z' })).status, 404);
  assert.equal((await x.req('/api/lessons', 'POST', { ...E1, name: '선수제자' })).d.teacher, 'c9');
});
test('선생님 가입: 승인 전엔 못 들어옴, 대표·매니저만 승인, 역할을 스스로 못 정함, 횟수 제한', async (t) => {
  const x = await setup(t); let n = 0;
  const J = { name: '새선생', phone: '9911-2233', username: 'NewCoach', password: 'my-coach-pw' };
  const join = (o, ip = '10.0.0.' + ++n) => x.req('/api/signup', 'POST', { ...J, ...o }, { 'x-real-ip': ip });
  for (const [o, e] of [[{ name: '' }, 'bad_name'], [{ phone: 'abc' }, 'bad_join_phone'], [{ username: '한글아이디' }, 'bad_id'], [{ username: ['a'] }, 'bad_id'], [{ password: 'short' }, 'weak_join'], [{ password: 'admin123' }, 'weak_join'], [{ username: 'ADMIN' }, 'bad_id_or_taken']])
    { const r = await join(o); assert.ok(r.status >= 400 && (r.d.error === e || (e === 'bad_id_or_taken' && r.d.error === 'id_taken')), JSON.stringify(o) + r.d.error); }
  const r = await join({ role: 'admin' }); assert.deepEqual([r.status, r.d], [200, { ok: true }]);
  assert.equal(r.h.get('set-cookie'), null);
  assert.equal(x.sent.length, 1); assert.match(x.sent[0], /새선생 \(9911-2233\)/); assert.ok(!x.sent[0].includes('my-coach-pw'));
  assert.equal((await join({})).d.error, 'id_taken');
  const inn = () => x.req('/api/login', 'POST', { username: 'newcoach', password: 'my-coach-pw' });
  assert.deepEqual([(await inn()).d.error, (await x.req('/api/lessons')).status], ['pending', 401]);
  const id = x.db.prepare("SELECT id FROM users WHERE username='newcoach' AND role='pending'").pluck().get();
  assert.equal((await x.req('/api/signups/' + id + '/approve', 'POST')).status, 401);
  x.db.prepare("INSERT INTO users (username,password,name,role) VALUES ('mgr1',?,'m','manager')").run(require('../db').hashPassword('mgr-pass-1'));
  x.db.prepare("INSERT INTO users (username,password,name,role) VALUES ('co1',?,'c','coach')").run(require('../db').hashPassword('mgr-pass-1'));
  await x.req('/api/login', 'POST', { username: 'co1', password: 'mgr-pass-1' });
  assert.deepEqual([(await x.req('/api/signups/' + id + '/approve', 'POST')).status, (await x.req('/api/lessons')).d.signups], [403, []]);
  await x.req('/api/login', 'POST', { username: 'mgr1', password: 'mgr-pass-1' });   // 매니저도 대표처럼 승인한다
  const l = (await x.req('/api/lessons')).d.signups;
  assert.deepEqual([l.length, l[0].phone, 'password' in l[0]], [1, '9911-2233', false]);
  assert.equal((await x.req('/api/signups/1/reject', 'POST')).status, 404);          // 대표 계정은 못 지운다
  assert.equal((await x.req('/api/signups/' + id + '/approve', 'POST')).status, 200);
  assert.equal((await x.req('/api/signups/' + id + '/reject', 'POST')).status, 404);  // 승인된 사람은 거절로 못 지운다
  assert.equal((await inn()).status, 200);
  const me = (await x.req('/api/me')).d; assert.deepEqual([me.boss, me.can_bank], [false, true]);
  assert.deepEqual((await x.req('/api/lessons')).d.students, []);
  for (let i = 0; i < 5; i++) assert.equal((await join({ username: 'many' + i }, '7.7.7.7')).status, 200);
  assert.equal((await join({ username: 'many9' }, '7.7.7.7')).status, 429);
  await x.login(); const m = (await x.req('/api/lessons')).d.signups[0].id;
  await x.req('/api/signups/' + m + '/reject', 'POST');
  assert.equal(x.db.prepare('SELECT count(*) FROM users WHERE id=?').pluck().get(m), 0);
});
test('미수금: 재등록 뒤에도 예전 것이 남고, 입금 확인하면 빠지고, 선생님 것과 섞이지 않는다', async (t) => {
  const x = await setup(t); await x.login();
  const s = (await x.req('/api/lessons', 'POST', { ...base, paid: false })).d; await x.req('/api/lessons', 'POST', base);
  await x.req('/api/lessons/' + s.id + '/renew', 'POST', { ...E1, paid: false });
  const owe = async () => (await x.req('/api/lessons')).d.unpaid.map((o) => [o.id, o.fee]);
  let l = await owe(); assert.deepEqual(l.map((o) => o[1]), [300000, 800000]);
  assert.equal((await x.req('/api/terms/' + l[0][0] + '/paid', 'POST')).status, 200); await x.req('/api/terms/' + l[0][0] + '/paid', 'POST');
  assert.deepEqual((await owe()).map((o) => o[1]), [800000]);
  const d = (await x.req('/api/lessons/' + s.id)).d; assert.equal(d.log.filter((g) => g.action === 'paid').length, 1); assert.match(d.log[0].detail, /300,000₮/);
  assert.equal((await x.req('/api/terms/999/paid', 'POST')).status, 404);
  assert.ok(!('unpaid' in (await x.req('/api/s/' + s.token)).d));
  x.db.prepare("INSERT INTO users (username,password,name,role) VALUES ('c8',?,'c8','coach')").run(require('../db').hashPassword('coach-pass-1'));
  await x.req('/api/login', 'POST', { username: 'c8', password: 'coach-pass-1' });
  assert.deepEqual(await owe(), []);
  assert.equal((await x.req('/api/terms/' + l[1][0] + '/paid', 'POST')).status, 404);
  await x.req('/api/lessons', 'POST', { ...base, paid: false, fee: 5 }); assert.deepEqual((await owe()).map((o) => o[1]), [5]);
  await x.login(); assert.deepEqual((await owe()).map((o) => o[1]), [800000]);
});
test('담당 선생님: 대표·매니저만 고르고 옮긴다, 선생님은 늘 본인 밑으로, 회원 링크는 기본으로 닫힘', async (t) => {
  const x = await setup(t, undefined, false); await x.login();
  const add = x.db.prepare("INSERT INTO users (username,password,name,role) VALUES (?,?,?,?)"), h = require('../db').hashPassword('coach-pass-1');
  const a = Number(add.run('ca', h, '가쌤', 'coach').lastInsertRowid), b = Number(add.run('cb', h, '나쌤', 'coach').lastInsertRowid), m = Number(add.run('cm', h, '매니저', 'manager').lastInsertRowid);
  assert.deepEqual((await x.req('/api/lessons')).d.teachers, [{ id: a, name: '가쌤' }, { id: b, name: '나쌤' }]);
  const mk = async (teacher) => (await x.req('/api/lessons', 'POST', { ...base, teacher })).d;
  const s = await mk(String(a)); assert.deepEqual([s.owner_id, s.teacher], [a, '가쌤']);
  assert.equal((await mk('boss')).owner_id, null);
  for (const bad of ['', '999', String(m), '1']) assert.equal((await mk(bad)).error, 'bad_teacher', bad);
  const p = '/api/lessons/' + s.id;
  assert.equal((await x.req(p, 'PUT', base)).d.owner_id, a);                       // 안 보내면 그대로
  assert.equal((await x.req(p, 'PUT', { ...base, teacher: String(b) })).d.teacher, '나쌤');
  assert.match((await x.req(p)).d.log[0].detail, /teacher: 가쌤 → 나쌤/);
  const as = (u) => x.req('/api/login', 'POST', { username: u, password: 'coach-pass-1' });
  await as('ca'); assert.equal((await x.req(p)).status, 404);
  const mine = await mk(String(b)); assert.equal(mine.owner_id, a);                 // 남의 이름으로 등록 못 함
  assert.equal((await x.req('/api/lessons/' + mine.id, 'PUT', { ...base, teacher: 'boss' })).d.owner_id, a);
  assert.deepEqual((await x.req('/api/lessons')).d.teachers, []);
  await as('cb'); assert.deepEqual((await x.req('/api/lessons')).d.students.map((y) => y.id), [s.id]);
  await as('cm'); assert.equal((await mk(String(a))).owner_id, a);
  assert.equal((await x.req('/api/s/' + s.token)).d.error, 'members_off');
  assert.equal((await x.req('/api/s/' + s.token + '/checkin', 'POST')).status, 403);
  assert.equal((await x.req('/api/me')).d.member_links, false);
});
test('미수금 금액: 일부 입금, 전부 입금, 잘못된 금액 / 입금 합계: 대표·매니저는 전체, 선생님은 본인 것만', async (t) => {
  const x = await setup(t); await x.login();
  const h = require('../db').hashPassword('coach-pass-1'), add = x.db.prepare('INSERT INTO users (username,password,name,role) VALUES (?,?,?,?)');
  const c = Number(add.run('ci', h, '쌤', 'coach').lastInsertRowid); add.run('mi', h, '매', 'manager');
  const mk = async (o) => (await x.req('/api/lessons', 'POST', { ...base, paid: false, ...o })).d;
  const s = await mk({ owed: '100000' }); assert.deepEqual([s.term.owed, s.term.paid], [100000, false]);
  assert.equal((await mk({ owed: '' })).term.owed, 300000);
  assert.deepEqual([(await mk({ owed: 0 })).term.paid, (await mk({ paid: true, owed: 5 })).term.owed], [true, 0]);
  for (const owed of [300001, -1, 'x']) assert.equal((await mk({ owed })).error, 'bad_owed');
  await mk({ teacher: String(c), owed: 50000 }); await mk({ fee: 0 });
  let l = (await x.req('/api/lessons')).d;
  assert.deepEqual(l.income.map((i) => [i.owner_id, i.sum]), [[null, 800000], [c, 250000]]);
  assert.deepEqual(l.unpaid.map((o) => o.owed), [100000, 300000, 0]);
  await x.req('/api/terms/' + l.unpaid[0].id + '/paid', 'POST');
  assert.match((await x.req('/api/lessons/' + s.id)).d.log[0].detail, /100,000₮/);
  l = (await x.req('/api/lessons')).d; assert.equal(l.income[0].sum, 900000);
  assert.equal((await x.req('/api/lessons/' + s.id, 'PUT', { ...base, paid: false, owed: 20000 })).d.term.owed, 20000);
  assert.ok(!('owed' in (await x.req('/api/s/' + s.token)).d));
  add.run('cz', h, '새쌤', 'coach');
  for (const [u, sees] of [['ci', [[c, 250000]]], ['cz', []], ['mi', l.income.map((i) => [i.owner_id, i.sum])]]) { await x.req('/api/login', 'POST', { username: u, password: 'coach-pass-1' }); const got = (await x.req('/api/lessons')).d.income.map((i) => [i.owner_id, i.sum]); assert.deepEqual(u === 'mi' ? got.map((g) => g[0]) : got, u === 'mi' ? [null, c] : sees, u); }
});
test('예전 DB: 미수금 칸이 생길 때 입금 여부대로 채워진다', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lesson-')), f = path.join(dir, 'o.db'); t.after(() => fs.rmSync(dir, { recursive: true }));
  let d = openDb(f); d.exec("INSERT INTO lesson_students (id,name,token,created_at) VALUES (1,'a','t','x'); ALTER TABLE lesson_terms DROP COLUMN owed; INSERT INTO lesson_terms (student_id,start_date,end_date,total,fee,paid,created_at) VALUES (1,'2026-12-01','',5,700,0,'x'),(1,'2026-12-01','',5,700,1,'x')"); d.close();
  d = openDb(f); assert.deepEqual(d.prepare('SELECT owed FROM lesson_terms ORDER BY id').pluck().all(), [700, 0]); d.exec('UPDATE lesson_terms SET owed=5 WHERE id=1'); d.close();
  d = openDb(f); assert.equal(d.prepare('SELECT owed FROM lesson_terms WHERE id=1').pluck().get(), 5); d.close();
});
test('잘못된 입력은 저장하지 않는다', async (t) => {
  const x = await setup(t); await x.login();
  for (const o of [{ name: '' }, { total: 0 }, { total: 'x' }, { prior_done: 11 }, { start_date: '2026-02-30' }, { fee: -1 }])
    assert.equal((await x.req('/api/lessons', 'POST', { ...base, ...o })).status, 400, JSON.stringify(o));
  assert.equal((await x.req('/api/lessons')).d.students.length, 0);
});
test('로그인: 없으면 401, 5번 틀리면 잠금, 비밀번호 바꾸면 예전 로그인 해제', async (t) => {
  const x = await setup(t);
  for (const [p, m] of [['/api/lessons', 'GET'], ['/api/lessons', 'POST'], ['/api/bank', 'PUT'], ['/api/attendance/1/cancel', 'POST'], ['/api/users', 'GET']]) assert.equal((await x.req(p, m)).status, 401);
  assert.equal((await x.login()).d.weak_password, true);
  const old = x.cookie;
  assert.equal((await x.req('/api/password', 'POST', { current: 'admin123', next: 'short' })).status, 400);
  assert.equal((await x.req('/api/password', 'POST', { next: 'admin123' })).d.error, 'weak_new');
  assert.equal((await x.req('/api/password', 'POST', { next: 'long-enough-1' })).d.weak_password, false);
  assert.equal((await x.req('/api/password', 'POST', { next: 'long-enough-2' })).d.error, 'bad_current');
  assert.equal((await x.req('/api/password', 'POST', { current: 'wrong', next: 'long-enough-2' })).d.error, 'bad_current');
  assert.equal((await x.req('/api/me')).status, 200);
  x.cookie = old; assert.equal((await x.req('/api/me')).status, 401);
  for (let i = 0; i < 5; i++) assert.equal((await x.req('/api/login', 'POST', { username: 'admin', password: 'no' })).status, 401);
  assert.equal((await x.req('/api/login', 'POST', { username: 'admin', password: 'long-enough-1' })).status, 429);
  assert.equal((await x.req('/api/login', 'POST', { username: 'admin', password: 'long-enough-1' }, { 'x-real-ip': '9.9.9.9' })).status, 200);
});
test('직원 계정: 임시 비밀번호는 바꾸기 전엔 막힘, 대표와 같은 권한, 기록에 이름', async (t) => {
  const x = await setup(t);
  x.db.prepare("INSERT INTO users (username,password,name,role,must_change) VALUES ('miga',?,'미가','manager',1)").run(require('../db').hashPassword('temp-pass-1'));
  assert.equal((await x.req('/api/login', 'POST', { username: 'miga', password: 'temp-pass-1' })).d.must_change, true);
  assert.equal((await x.req('/api/lessons')).d.error, 'must_change');
  assert.equal((await x.req('/api/lessons', 'POST', base)).status, 403);
  assert.equal((await x.req('/api/password', 'POST', { next: 'my-own-pass' })).d.must_change, false);
  const s = (await x.req('/api/lessons', 'POST', base)).d;
  assert.equal((await x.req('/api/lessons/' + s.id)).d.log[0].actor, '미가');
  assert.equal((await x.req('/api/bank', 'PUT', { bank_name: 'x' })).d.bank_name, 'x');
  const me = (await x.req('/api/me')).d; assert.deepEqual([me.name, me.boss, me.can_bank], ['미가', true, true]);
});
test('선생님 계정: 본인 레슨생·입금·계좌만, 남의 것은 없는 것처럼', async (t) => {
  const x = await setup(t); await x.login();
  const boss = (await x.req('/api/lessons', 'POST', base)).d;
  const att = (await x.req('/api/lessons/' + boss.id + '/attend', 'POST')).d.student.term.attended[0].id;
  await x.req('/api/bank', 'PUT', { bank_name: 'Khan', bank_account: '5000', bank_holder: 'A' });
  const add = x.db.prepare("INSERT INTO users (username,password,name,role) VALUES (?,?,?,'coach')");
  for (const u of ['c1', 'c2']) add.run(u, require('../db').hashPassword('coach-pass-1'), u);
  const as = (u) => x.req('/api/login', 'POST', { username: u, password: 'coach-pass-1' });
  await as('c1');
  let l = (await x.req('/api/lessons')).d;
  assert.deepEqual([l.students, l.today_list, l.bank.bank_account], [[], [], '']);
  const mine = (await x.req('/api/lessons', 'POST', { ...base, name: '제자' })).d;
  await x.req('/api/lessons/' + mine.id + '/attend', 'POST');
  assert.equal((await x.req('/api/lessons/' + mine.id)).d.log[0].actor, 'coach:c1');
  assert.equal((await x.req('/api/s/' + mine.token)).d.bank.bank_account, '');   // 대표 계좌가 나가지 않는다
  assert.equal((await x.req('/api/bank', 'PUT', { bank_account: '7000' })).d.bank_account, '7000');
  assert.equal((await x.req('/api/s/' + mine.token)).d.bank.bank_account, '7000');
  assert.equal((await x.req('/api/s/' + boss.token)).d.bank.bank_account, '5000');
  const blocked = async (id, a) => {
    const p = '/api/lessons/' + id;
    for (const [u, m, b] of [[p, 'GET'], [p, 'PUT', base], [p + '/attend', 'POST'], [p + '/renew', 'POST', base], [p + '/hidden', 'POST', { hidden: true }], [p + '/new-link', 'POST'], ['/api/attendance/' + a + '/cancel', 'POST']])
      assert.equal((await x.req(u, m, b)).status, 404, m + ' ' + u);
  };
  await blocked(boss.id, att);
  await as('c2');
  assert.equal((await x.req('/api/lessons')).d.students.length, 0);
  await blocked(mine.id, att);
  await x.login(); l = (await x.req('/api/lessons')).d;
  assert.deepEqual(l.students.map((s) => s.teacher).sort(), ['', 'c1']);
  assert.equal(l.bank.bank_account, '5000');
});
test('다른 사이트의 폼 요청 거절, 한국어/몽골어 문구가 빠짐없이 짝', async (t) => {
  const x = await setup(t);
  assert.equal((await fetch(x.url + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'a=1' })).status, 415);
  const src = fs.readFileSync(path.join(__dirname, '../public/app/common.js'), 'utf8');
  const T = new Function(src.slice(src.indexOf('const T ='), src.indexOf('const store')) + 'return T')();
  assert.deepEqual(Object.keys(T.ko), Object.keys(T.mn));
});
