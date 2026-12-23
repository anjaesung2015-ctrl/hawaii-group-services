// 참석 변경 마감(이틀 전) + 노쇼 벌금 10,000₮
const test = require('node:test');
const assert = require('node:assert');
const { makeApp, loginAs } = require('./helper');
const { today } = require('../lib/db');
const { ruleFor } = require('../lib/rsvp-rule');

const addDays = (iso, n) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};
async function setup({ from = '2026-01-01' } = {}) {
  const app = makeApp();
  if (from) app.db.prepare("INSERT INTO setting (k, v) VALUES ('rsvp_rule_from', ?)").run(from);
  const a = await loginAs(app.base, '99000000', '1234');
  const m = await loginAs(app.base, '88110044', '1111');
  const make = (days, over = {}) => Number(app.db.prepare(`INSERT INTO event (title, kind, event_date, start_time, end_time) VALUES ('Club', ?, ?, ?, '23:59')`)
    .run(over.kind || 'regular', addDays(today(), days), over.start || '00:00').lastInsertRowid);
  const say = (c, id, answer) => c.call(`/events/${id}/rsvp`, { method: 'PUT', body: { answer } });
  const mark = (c, id, on = true, who = app.memberId) => c.call(`/events/${id}/no-show/${who}`, { method: 'PUT', body: { on } });
  return { app, a, m, make, say, mark };
}

test('수요일 일정 — 월요일 밤 12시까지 열려 있고 화요일 0시부터 잠긴다 (울란바토르 시간)', () => {
  const e = { kind: 'regular', event_date: '2026-12-30', start_time: '20:00' };
  const at = (s) => ruleFor(e, undefined, new Date(`${s}+08:00`));
  assert.strictEqual(at('2026-12-28T23:59:00').locked, false);
  assert.strictEqual(at('2026-12-29T00:00:00').locked, true);
  assert.strictEqual(at('2026-12-28T12:00:00').deadline, '2026-12-28');
  assert.strictEqual(at('2026-12-30T19:59:00').started, false);
  assert.strictEqual(at('2026-12-30T20:00:00').started, true);
  assert.strictEqual(at('2026-12-31T00:00:00').over, true);
  // 12/23 월례대회와 코트 예약에는 적용하지 않는다
  assert.strictEqual(ruleFor({ ...e, event_date: '2026-12-23' }).applies, false);
  assert.strictEqual(ruleFor({ ...e, kind: 'court' }).applies, false);
});

test('이틀 전까지는 바꾸고, 하루 전부터는 못 바꾼다', async () => {
  const { app, m, make, say } = await setup();
  const open = make(2);
  assert.strictEqual((await say(m, open, 'yes')).status, 200);
  assert.strictEqual((await say(m, open, 'no')).status, 200);

  const shut = make(1);
  assert.strictEqual((await say(m, shut, 'yes')).status, 200, '마감 뒤에도 첫 답은 받는다');
  assert.strictEqual((await say(m, shut, 'yes')).status, 200, '같은 답을 다시 누르는 건 괜찮다');
  const r = await say(m, shut, 'no');
  assert.strictEqual(r.status, 409);
  assert.strictEqual(r.data.error, 'rsvp_locked');
  const e = (await m.call(`/events/${shut}`)).data;
  assert.strictEqual(e.my_answer, 'yes');
  assert.strictEqual(e.rsvp_locked, true);
  assert.strictEqual((await say(m, make(-1), 'yes')).status, 409, '지난 일정은 새 답도 안 받는다');
  app.close();
});

test('시작일 전 일정은 예전처럼 바꿀 수 있고 노쇼도 없다', async () => {
  const { app, a, m, make, say, mark } = await setup({ from: addDays(today(), 1) });
  const id = make(0);
  await say(m, id, 'yes');
  assert.strictEqual((await say(m, id, 'no')).status, 200);
  await say(m, id, 'yes');
  assert.strictEqual((await mark(a, id)).data.error, 'rule_not_applied');
  app.close();
});

test('마감 뒤에는 운영진만 대신 바꾼다', async () => {
  const { app, a, m, make, say } = await setup();
  const id = make(0);
  await say(m, id, 'yes');
  const put = (c) => c.call(`/events/${id}/rsvp/${app.memberId}`, { method: 'PUT', body: { answer: 'no' } });
  assert.strictEqual((await put(m)).status, 403);
  assert.strictEqual((await put(a)).status, 200);
  assert.strictEqual((await m.call(`/events/${id}`)).data.my_answer, 'no');
  app.close();
});

test('노쇼 — 시작 뒤, 참석이라 한 사람만. 두 번 눌러도 벌금은 한 번', async () => {
  const { app, a, m, make, say, mark } = await setup();
  const id = make(0);
  assert.strictEqual((await mark(a, id)).data.error, 'not_attending');
  await say(m, id, 'yes');
  assert.strictEqual((await mark(m, id)).status, 403);
  const later = make(1);
  await say(m, later, 'yes');
  assert.strictEqual((await mark(a, later)).data.error, 'not_started');

  await mark(a, id); await mark(a, id);
  const mine = (await m.call('/dues/penalties/me')).data;
  assert.deepStrictEqual(mine.map(f => [f.amount, f.paid_at]), [[10000, null]]);
  assert.strictEqual((await a.call(`/events/${id}`)).data.roster.yes[0].no_show, 'unpaid');
  assert.strictEqual((await m.call(`/events/${id}`)).data.roster.yes[0].no_show, undefined, '일반 회원에게는 안 보낸다');
  assert.strictEqual((await a.call(`/events/${id}/rsvp/${app.memberId}`, { method: 'PUT', body: { answer: 'no' } })).data.error, 'has_no_show');

  await mark(a, id, false);
  assert.deepStrictEqual((await m.call('/dues/penalties/me')).data, []);
  app.close();
});

test('벌금 납부 체크 — 회비 담당만, 월회비 정산에는 안 섞이고, 낸 벌금은 취소 못 한다', async () => {
  const { app, a, m, make, say, mark } = await setup();
  const id = make(0);
  await say(m, id, 'yes');
  await mark(a, id);
  const before = (await a.call('/dues/grid')).data.settlement;
  const fine = (await a.call('/dues/penalties')).data[0];
  assert.strictEqual((await m.call('/dues/penalties')).status, 403);
  assert.strictEqual((await m.call(`/dues/penalties/${fine.id}`, { method: 'PUT', body: { paid: true } })).status, 403);
  assert.strictEqual((await a.call(`/dues/penalties/${fine.id}`, { method: 'PUT', body: { paid: true, method: 'transfer' } })).status, 200);
  assert.strictEqual((await m.call('/dues/penalties/me')).data[0].paid_at, today());
  assert.deepStrictEqual((await a.call('/dues/grid')).data.settlement, before);
  assert.strictEqual((await mark(a, id, false)).data.error, 'fine_paid');
  await a.call(`/events/${id}`, { method: 'DELETE' });
  assert.strictEqual((await m.call('/dues/penalties/me')).data.length, 1, '낸 기록은 일정을 지워도 남는다');
  app.close();
});

test('일정을 지우면 안 낸 벌금도 사라진다', async () => {
  const { app, a, m, make, say, mark } = await setup();
  const id = make(0);
  await say(m, id, 'yes');
  await mark(a, id);
  assert.strictEqual((await a.call(`/events/${id}`, { method: 'DELETE' })).status, 200);
  assert.deepStrictEqual((await m.call('/dues/penalties/me')).data, []);
  app.close();
});
