'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { openDb } = require('../db');
const { createApp } = require('../server');

async function setup(t, iso = '2026-12-23T04:00:00Z') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lesson-'));
  const db = openDb(path.join(dir, 't.db'));
  const { hashPassword } = require('../db');
  db.prepare("INSERT INTO users (username,password,name,role) VALUES ('admin',?,'관리자','admin')").run(hashPassword('admin123'));
  const c = { now: new Date(iso) };
  const app = createApp({ db, clock: () => c.now, secret: 'test' });
  const srv = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  t.after(() => { srv.closeAllConnections(); srv.close(); db.close(); fs.rmSync(dir, { recursive: true }); });
  const url = 'http://127.0.0.1:' + srv.address().port;
  let cookie = '';
  const req = async (p, method = 'GET', body, h = {}) => {
    const r = await fetch(url + p, { method, headers: { 'Content-Type': 'application/json', cookie, ...h }, body: method === 'GET' ? undefined : JSON.stringify(body || {}) });
    if (r.headers.get('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0];
    return { status: r.status, d: await r.json().catch(() => null), h: r.headers };
  };
  return { req, c, db, url, login: () => req('/api/login', 'POST', { username: 'admin', password: 'admin123' }), clear: () => { cookie = ''; }, get cookie() { return cookie; }, set cookie(v) { cookie = v; } };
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
test('직원 계정: 임시 비밀번호는 바꾸기 전엔 막힘, 계좌는 대표만, 기록에 이름', async (t) => {
  const x = await setup(t);
  x.db.prepare("INSERT INTO users (username,password,name,role,must_change) VALUES ('miga',?,'미가','manager',1)").run(require('../db').hashPassword('temp-pass-1'));
  assert.equal((await x.req('/api/login', 'POST', { username: 'miga', password: 'temp-pass-1' })).d.must_change, true);
  assert.equal((await x.req('/api/lessons')).d.error, 'must_change');
  assert.equal((await x.req('/api/lessons', 'POST', base)).status, 403);
  assert.equal((await x.req('/api/password', 'POST', { next: 'my-own-pass' })).d.must_change, false);
  const s = (await x.req('/api/lessons', 'POST', base)).d;
  assert.equal((await x.req('/api/lessons/' + s.id)).d.log[0].actor, '미가');
  assert.equal((await x.req('/api/bank', 'PUT', { bank_name: 'x' })).d.error, 'boss_only');
});
test('다른 사이트의 폼 요청 거절, 한국어/몽골어 문구가 빠짐없이 짝', async (t) => {
  const x = await setup(t);
  assert.equal((await fetch(x.url + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'a=1' })).status, 415);
  const src = fs.readFileSync(path.join(__dirname, '../public/app/common.js'), 'utf8');
  const T = new Function(src.slice(src.indexOf('const T ='), src.indexOf('const store')) + 'return T')();
  assert.deepEqual(Object.keys(T.ko), Object.keys(T.mn));
});
