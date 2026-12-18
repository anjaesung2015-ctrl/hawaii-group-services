// 회원 가입·승인·삭제와 앱 파일 잠금
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hh-'));
process.env.OWNER_PHONES = '88012222';
const { app, db } = require('../server');

let srv, base;
test.before(() => new Promise(ok => { srv = app.listen(0, () => { base = `http://127.0.0.1:${srv.address().port}`; ok(); }); }));
test.after(() => { srv.closeAllConnections(); srv.close(); });

const call = async (p, { body, cookie, method } = {}) => {
  const r = await fetch(base + p, { method: method || (body ? 'POST' : 'GET'), headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}), 'X-Real-IP': '1.1.1.' + Math.floor(Math.random() * 250) }, body: body ? JSON.stringify(body) : undefined });
  const set = r.headers.get('set-cookie');
  let data = null; try { data = await r.clone().json(); } catch {}
  return { status: r.status, data, cookie: set ? set.split(';')[0] : null };
};

test('로그인 전: 화면 껍데기는 열리고 앱 내용 파일은 막힌다', async () => {
  for (const p of ['/', '/login.js', '/i18n/mn.js', '/sw.js', '/manifest.json', '/icon-192.png']) assert.strictEqual((await call(p)).status, 200, p);
  for (const p of ['/app.js', '/data.js', '/logic.js', '/figures.js', '/foods.js']) assert.strictEqual((await call(p)).status, 401, p);
  assert.strictEqual((await call('/api/me')).status, 401);
  assert.deepStrictEqual((await call('/api/health')).data, { ok: true });
});

test('가입 → 승인 → 이용 → 매니저 지정 → 삭제', async () => {
  // 일반 회원 가입: 대기
  const j = await call('/api/join', { body: { name: ' 바트 ', phone: '9911-2233', pin: '1234' } });
  assert.deepStrictEqual(j.data, { status: 'pending' });
  assert.strictEqual(j.cookie, null);
  assert.strictEqual((await call('/api/join', { body: { name: 'x', phone: '99112233', pin: '1111' } })).data.error, 'pending');
  assert.strictEqual((await call('/api/login', { body: { phone: '99112233', pin: '1234' } })).status, 403);
  assert.strictEqual((await call('/api/login', { body: { phone: '99112233', pin: '9999' } })).status, 401);
  // 잘못된 입력
  assert.strictEqual((await call('/api/join', { body: { name: 'a', phone: '123', pin: '1234' } })).data.error, 'phone');
  assert.strictEqual((await call('/api/join', { body: { name: 'a', phone: '99000001', pin: '12a4' } })).data.error, 'pin');
  assert.strictEqual((await call('/api/join', { body: { name: '  ', phone: '99000001', pin: '1234' } })).data.error, 'name');

  // 대표 번호로 가입하면 바로 승인 + 로그인
  const o = await call('/api/join', { body: { name: '안재성', phone: '88012222', pin: '5555' } });
  assert.strictEqual(o.data.status, 'approved');
  assert.ok(o.data.me.is_owner && o.data.me.is_admin);
  const owner = o.cookie;
  const me = await call('/api/me', { cookie: owner });
  assert.strictEqual(me.data.pending, 1);
  assert.strictEqual((await call('/app.js', { cookie: owner })).status, 200);

  // 목록·승인
  const list = await call('/api/admin/members', { cookie: owner });
  assert.strictEqual(list.data.pending.length, 1);
  assert.strictEqual(list.data.pending[0].name, '바트');
  assert.ok(!('pin_hash' in list.data.pending[0]));
  const bat = list.data.pending[0].id;
  assert.strictEqual((await call(`/api/admin/members/${bat}/approve`, { body: {}, cookie: owner })).status, 200);
  const b = await call('/api/login', { body: { phone: '99112233', pin: '1234' } });
  assert.strictEqual(b.status, 200);
  const batC = b.cookie;
  assert.strictEqual((await call('/app.js', { cookie: batC })).status, 200);
  assert.strictEqual((await call('/api/admin/members', { cookie: batC })).status, 403);

  // 구엔 가입 → 대표가 승인 + 매니저 지정 → 구엔이 다른 회원 승인·삭제
  await call('/api/join', { body: { name: '구엔', phone: '99445566', pin: '4321' } });
  const gid = db.prepare('SELECT id FROM member WHERE phone=?').get('99445566').id;
  await call(`/api/admin/members/${gid}/approve`, { body: {}, cookie: owner });
  assert.strictEqual((await call(`/api/admin/members/${gid}/admin`, { body: { on: true }, cookie: batC })).status, 403); // 일반 회원은 못 함
  assert.strictEqual((await call(`/api/admin/members/${gid}/admin`, { body: { on: true }, cookie: owner })).status, 200);
  const g = (await call('/api/login', { body: { phone: '99445566', pin: '4321' } })).cookie;
  await call('/api/join', { body: { name: '돌가', phone: '99778899', pin: '1111' } });
  const did = db.prepare('SELECT id FROM member WHERE phone=?').get('99778899').id;
  assert.strictEqual((await call(`/api/admin/members/${did}/approve`, { body: {}, cookie: g })).status, 200);
  assert.strictEqual((await call(`/api/admin/members/${gid}/admin`, { body: { on: false }, cookie: g })).status, 403); // 매니저 지정은 대표만
  const ownerId = db.prepare('SELECT id FROM member WHERE is_owner=1').get().id;
  assert.strictEqual((await call(`/api/admin/members/${ownerId}`, { method: 'DELETE', cookie: g })).status, 403); // 대표는 못 지움

  // 삭제하면 바로 막힌다
  assert.strictEqual((await call(`/api/admin/members/${bat}`, { method: 'DELETE', cookie: g })).status, 200);
  assert.strictEqual((await call('/app.js', { cookie: batC })).status, 401);
  assert.strictEqual((await call('/api/me', { cookie: batC })).status, 401);
  // 지운 뒤 같은 번호로 다시 가입 신청 가능
  assert.strictEqual((await call('/api/join', { body: { name: '바트', phone: '99112233', pin: '2222' } })).data.status, 'pending');
  // 위조 쿠키
  assert.strictEqual((await call('/app.js', { cookie: `hh_s=${ownerId}.${Date.now()}.abc` })).status, 401);
});

test('초대 링크: 대표·매니저만 만들고, 초대로 가입하면 바로 승인, 한 번만', async () => {
  const owner = (await call('/api/login', { body: { phone: '88012222', pin: '5555' } })).cookie;
  // 일반 회원은 못 만든다
  await call('/api/join', { body: { name: '일반', phone: '99000111', pin: '1212' } });
  const gid = db.prepare('SELECT id FROM member WHERE phone=?').get('99000111').id;
  await call(`/api/admin/members/${gid}/approve`, { body: {}, cookie: owner });
  const plain = (await call('/api/login', { body: { phone: '99000111', pin: '1212' } })).cookie;
  assert.strictEqual((await call('/api/admin/invites', { body: { note: 'x' }, cookie: plain })).status, 403);
  assert.strictEqual((await call('/api/admin/invites', { body: { note: 'x' } })).status, 401);

  const made = await call('/api/admin/invites', { body: { note: '체육관 친구' }, cookie: owner });
  assert.strictEqual(made.status, 200);
  const code = made.data.code;
  assert.ok(/^[\w-]{16}$/.test(code));
  assert.deepStrictEqual((await call(`/api/invite/${code}`)).data, { valid: true });
  assert.deepStrictEqual((await call('/api/invite/nope-nope-nope')).data, { valid: false });
  assert.strictEqual((await call('/api/admin/invites', { cookie: owner })).data.invites[0].note, '체육관 친구');

  // 초대로 가입 → 바로 승인 + 로그인
  const j = await call('/api/join', { body: { name: '초대손님', phone: '99000222', pin: '3434', invite: code } });
  assert.strictEqual(j.data.status, 'approved');
  assert.ok(j.cookie);
  assert.strictEqual((await call('/app.js', { cookie: j.cookie })).status, 200);
  // 같은 링크 다시 → 안 됨
  assert.strictEqual((await call('/api/join', { body: { name: '또', phone: '99000333', pin: '3434', invite: code } })).data.error, 'invite');
  assert.deepStrictEqual((await call(`/api/invite/${code}`)).data, { valid: false });

  // 대기 중이던 사람도 초대 링크로 바로 가입
  await call('/api/join', { body: { name: '대기', phone: '99000444', pin: '5656' } });
  const c2 = (await call('/api/admin/invites', { body: {}, cookie: owner })).data.code;
  assert.strictEqual((await call('/api/join', { body: { name: '대기', phone: '99000444', pin: '7878', invite: c2 } })).data.status, 'approved');
  assert.strictEqual((await call('/api/login', { body: { phone: '99000444', pin: '7878' } })).status, 200);

  // 취소한 링크는 못 씀
  const c3 = (await call('/api/admin/invites', { body: {}, cookie: owner })).data.code;
  await call(`/api/admin/invites/${c3}`, { method: 'DELETE', cookie: owner });
  assert.strictEqual((await call('/api/join', { body: { name: '취소', phone: '99000555', pin: '1111', invite: c3 } })).data.error, 'invite');
});
