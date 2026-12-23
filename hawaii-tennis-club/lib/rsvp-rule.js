// 참석 변경 마감 + 노쇼 벌금 (2026-12-23 사장님 결정)
//  - 참석 답은 일정 이틀 전 날(밤 12시)까지 바꿀 수 있다. 수요일 일정이면 월요일까지, 화요일부터 잠김.
//  - 마감 뒤에도 아직 답하지 않은 회원은 한 번 답할 수 있다(그 뒤로는 못 바꿈). 운영진은 언제든 대신 바꾼다.
//  - Attend 를 누르고 안 온 사람 = 노쇼 → 벌금. 운영진이 일정이 시작된 뒤 명단에서 표시한다.
//  - 2026-12-30 일정부터 적용 (12/23 월례대회는 규칙을 알리기 전이라 뺐다). setting rsvp_rule_from 으로 바꿀 수 있다.
const UB = 'Asia/Ulaanbaatar';
const RULE_FROM = '2026-12-30';
const CHANGE_DAYS = 2;
const NO_SHOW_FINE = 10000;

const NOW_FMT = new Intl.DateTimeFormat('en-CA', {
  timeZone: UB, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
function ubNow(now = new Date()) {
  const p = Object.fromEntries(NOW_FMT.formatToParts(now).map(x => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}
const addDays = (iso, n) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};

const ruleFrom = (db) => db.prepare("SELECT v FROM setting WHERE k='rsvp_rule_from'").pluck().get() || RULE_FROM;

// 일정 하나의 지금 상태. deadline = 바꿀 수 있는 마지막 날
function ruleFor(e, from = RULE_FROM, now = new Date()) {
  const n = ubNow(now);
  const applies = e.kind !== 'court' && e.event_date >= from;
  const deadline = addDays(e.event_date, -CHANGE_DAYS);
  return {
    applies,
    deadline,
    locked: applies && n.date > deadline,
    over: applies && n.date > e.event_date,                               // 지난 일정 — 새 답도 안 받는다
    started: `${n.date} ${n.time}` >= `${e.event_date} ${e.start_time}`,  // 노쇼 표시는 시작한 뒤부터
  };
}

module.exports = { ruleFor, ruleFrom, RULE_FROM, CHANGE_DAYS, NO_SHOW_FINE };
