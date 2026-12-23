'use strict';
// 레슨 출석 규칙 (화면·로그인과 무관한 계산과 저장)
const crypto = require('crypto');

const TZ = 'Asia/Ulaanbaatar';
const LOW = 2;        // 2회 이하로 남으면 "곧 끝나요"

class LessonError extends Error {
  constructor(code, status = 400) { super(code); this.code = code; this.status = status; }
}
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) &&
  !Number.isNaN(Date.parse(s + 'T00:00:00Z')) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;

module.exports = function createLesson(db, { clock = () => new Date() } = {}) {
  // sv-SE 형식 = "2026-12-23 16:05:09"
  const now = () => clock().toLocaleString('sv-SE', { timeZone: TZ });
  const today = () => now().slice(0, 10);
  const newToken = () => crypto.randomBytes(32).toString('base64url');

  const q = {
    student: db.prepare('SELECT * FROM lesson_students WHERE id=?'),
    byToken: db.prepare('SELECT * FROM lesson_students WHERE token=? AND hidden=0'),
    term: db.prepare('SELECT * FROM lesson_terms WHERE student_id=? ORDER BY id DESC LIMIT 1'),
    terms: db.prepare('SELECT * FROM lesson_terms WHERE student_id=? ORDER BY id DESC'),
    att: db.prepare('SELECT id, date, created_at, created_by FROM lesson_attendance WHERE term_id=? AND cancelled_at IS NULL ORDER BY date'),
    onDay: db.prepare('SELECT * FROM lesson_attendance WHERE student_id=? AND date=? AND cancelled_at IS NULL'),
    addAtt: db.prepare('INSERT INTO lesson_attendance (student_id, term_id, date, created_at, created_by, from_prior) VALUES (?,?,?,?,?,?)'),
    log: db.prepare('INSERT INTO lesson_log (student_id, action, detail, actor, at) VALUES (?,?,?,?,?)'),
  };
  const log = (sid, action, detail, actor) => q.log.run(sid, action, detail, actor, now());

  // 종료일은 2026-12-23 대표 요청으로 뺐다. DB 칸(end_date)만 남아 있고 어디에도 쓰지 않는다.
  function termView({ end_date: _unused, ...t }) {
    const attended = q.att.all(t.id);
    const done = t.prior_done + attended.length;
    const left = Math.max(0, t.total - done);
    return { ...t, paid: !!t.paid, attended, done, left };
  }
  function getStudent(id) {
    const s = q.student.get(id);
    if (!s) throw new LessonError('not_found', 404);
    return s;
  }
  function view(s) {
    const term = termView(q.term.get(s.id));
    const blocked = term.left === 0;
    return {
      id: s.id, name: s.name, phone: s.phone, token: s.token, hidden: !!s.hidden, term,
      today_done: !!q.onDay.get(s.id, today()),
      blocked,
      low: !blocked && term.left <= LOW,
    };
  }

  function text(v, max, code, required) {
    const s = String(v ?? '').trim();
    if ((required && !s) || s.length > max) throw new LessonError(code);
    return s;
  }
  function int(v, min, max, code) {
    const n = typeof v === 'number' ? v : Number(String(v ?? '').trim() || NaN);
    if (!Number.isInteger(n) || n < min || n > max) throw new LessonError(code);
    return n;
  }
  function termInput(b) {
    const t = {
      start_date: b.start_date,
      total: int(b.total, 1, 1000, 'bad_total'),
      prior_done: int(b.prior_done ?? 0, 0, 1000, 'bad_prior'),
      fee: int(b.fee ?? 0, 0, 1e10, 'bad_fee'),
      paid: b.paid ? 1 : 0,
    };
    if (!isDate(t.start_date)) throw new LessonError('bad_dates');
    if (t.prior_done > t.total) throw new LessonError('bad_prior');
    return t;
  }
  const insTerm = db.prepare(`INSERT INTO lesson_terms (student_id,start_date,end_date,total,prior_done,fee,paid,created_at)
    VALUES (@student_id,@start_date,'',@total,@prior_done,@fee,@paid,@created_at)`);
  const termText = (t) => `${t.start_date}, ${t.prior_done}/${t.total}`;

  const create = db.transaction((b, actor) => {
    const name = text(b.name, 60, 'bad_name', true);
    const phone = text(b.phone, 30, 'bad_phone');
    const t = termInput(b);
    const id = Number(db.prepare('INSERT INTO lesson_students (name,phone,token,created_at) VALUES (?,?,?,?)')
      .run(name, phone, newToken(), now()).lastInsertRowid);
    insTerm.run({ ...t, student_id: id, created_at: now() });
    log(id, 'register', termText(t), actor);
    return view(getStudent(id));
  });

  const update = db.transaction((id, b, actor) => {
    const s = getStudent(id), old = termView(q.term.get(id));
    const name = text(b.name, 60, 'bad_name', true), phone = text(b.phone, 30, 'bad_phone');
    const t = termInput(b);
    if (t.prior_done + old.attended.length > t.total) throw new LessonError('total_below_done');
    db.prepare('UPDATE lesson_students SET name=?, phone=? WHERE id=?').run(name, phone, id);
    db.prepare('UPDATE lesson_terms SET start_date=@start_date,total=@total,prior_done=@prior_done,fee=@fee,paid=@paid WHERE id=@id')
      .run({ ...t, id: old.id });
    const ch = [];
    const cmp = (k, a, z) => { if (String(a) !== String(z)) ch.push(`${k}: ${a || '-'} → ${z || '-'}`); };
    cmp('name', s.name, name); cmp('phone', s.phone, phone);
    for (const k of ['start_date', 'total', 'prior_done', 'fee']) cmp(k, old[k], t[k]);
    cmp('paid', old.paid ? 'Y' : 'N', t.paid ? 'Y' : 'N');
    if (ch.length) log(id, 'edit', ch.join(', '), actor);
    return view(getStudent(id));
  });

  // 레슨생 본인·대표 공용. 트랜잭션 + 고유 인덱스라 연속으로 눌러도 1회만 차감된다.
  const attend = db.transaction((id, date, actor) => {
    const s = getStudent(id);
    const d = date === undefined ? today() : date;
    if (!isDate(d) || d > today()) throw new LessonError('bad_dates');
    if (q.onDay.get(id, d)) return { already: true, student: view(s) };
    const t = termView(q.term.get(id));
    if (date !== undefined && d < t.start_date) throw new LessonError('before_start');
    // 등록한 날보다 앞 날짜는 "이미 진행한 횟수"에 들어 있던 레슨 → 날짜만 채우고 횟수는 다시 빼지 않는다
    const fromPrior = t.prior_done > 0 && d < t.created_at.slice(0, 10);
    if (t.left === 0 && !fromPrior) throw new LessonError('no_left', 409);
    if (fromPrior) db.prepare('UPDATE lesson_terms SET prior_done = prior_done - 1 WHERE id=?').run(t.id);
    q.addAtt.run(id, t.id, d, now(), actor, fromPrior ? 1 : 0);
    log(id, 'attend', d, actor);
    return { already: false, from_prior: fromPrior, student: view(s) };
  });

  const cancel = db.transaction((attId, actor) => {
    const a = db.prepare('SELECT * FROM lesson_attendance WHERE id=?').get(attId);
    if (!a) throw new LessonError('not_found', 404);
    if (!a.cancelled_at) {
      db.prepare('UPDATE lesson_attendance SET cancelled_at=?, cancelled_by=? WHERE id=?').run(now(), actor, attId);
      if (a.from_prior) db.prepare('UPDATE lesson_terms SET prior_done = prior_done + 1 WHERE id=?').run(a.term_id);
      log(a.student_id, 'cancel', a.date, actor);
    }
    return view(getStudent(a.student_id));
  });

  const renew = db.transaction((id, b, actor) => {
    getStudent(id);
    const t = termInput({ ...b, prior_done: 0 });
    insTerm.run({ ...t, student_id: id, created_at: now() });
    log(id, 'renew', termText(t), actor);
    return view(getStudent(id));
  });

  const setHidden = db.transaction((id, hidden, actor) => {
    getStudent(id);
    db.prepare('UPDATE lesson_students SET hidden=? WHERE id=?').run(hidden ? 1 : 0, id);
    log(id, hidden ? 'hide' : 'show', '', actor);
    return view(getStudent(id));
  });
  const newLink = db.transaction((id, actor) => {
    getStudent(id);
    db.prepare('UPDATE lesson_students SET token=? WHERE id=?').run(newToken(), id);
    log(id, 'new_link', '', actor);
    return view(getStudent(id));
  });

  const BANK = ['bank_name', 'bank_account', 'bank_holder'];
  function getBank() {
    const m = Object.fromEntries(db.prepare('SELECT k, v FROM lesson_settings').all().map((r) => [r.k, r.v]));
    return Object.fromEntries(BANK.map((k) => [k, m[k] || '']));
  }
  const setBank = db.transaction((b, actor) => {
    const up = db.prepare('INSERT INTO lesson_settings (k,v) VALUES (?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v');
    for (const k of BANK) up.run(k, text(b[k], 80, 'bad_bank'));
    log(null, 'bank', '', actor);
    return getBank();
  });

  return {
    LessonError, today, now, getBank, setBank, create, update, attend, cancel, renew, setHidden, newLink,
    list: () => ({
      today: today(),
      students: db.prepare('SELECT * FROM lesson_students ORDER BY name COLLATE NOCASE, id').all().map(view),
      today_list: db.prepare(`SELECT a.id, a.student_id, s.name, a.created_at, a.created_by FROM lesson_attendance a
        JOIN lesson_students s ON s.id=a.student_id WHERE a.date=? AND a.cancelled_at IS NULL ORDER BY a.created_at, a.id`).all(today()),
      bank: getBank(),
    }),
    detail: (id) => ({
      ...view(getStudent(id)),
      history: q.terms.all(id).slice(1).map(termView),
      log: db.prepare('SELECT action, detail, actor, at FROM lesson_log WHERE student_id=? ORDER BY id DESC LIMIT 200').all(id),
    }),
    // 개인 링크로 보이는 것: 본인 정보만. 연락처·번호·기록한 사람은 보내지 않는다.
    publicByToken(token) {
      const s = /^[\w-]{43}$/.test(token) && q.byToken.get(token);
      if (!s) throw new LessonError('bad_link', 404);
      const v = view(s), t = v.term;
      return { id: s.id, data: {
        name: s.name, start_date: t.start_date, total: t.total, done: t.done, left: t.left,
        prior_done: t.prior_done, dates: t.attended.map((a) => a.date), fee: t.fee,
        today_done: v.today_done, blocked: v.blocked, low: v.low, bank: getBank(),
      } };
    },
  };
};
