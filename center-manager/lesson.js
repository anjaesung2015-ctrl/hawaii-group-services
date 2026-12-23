'use strict';
// 레슨 출석 규칙 (화면·로그인과 무관한 계산과 저장)
const crypto = require('crypto');

const TZ = 'Asia/Ulaanbaatar';
const LOW = 2;        // 레슨: 2회 이하로 남으면 "곧 끝나요"
const LOW_DAYS = 7;   // 선수반: 종료일까지 7일 이하면 "곧 끝나요"
const daysTo = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5) + 1;   // 두 날짜를 모두 센 일수
const covers = (t, d) => !!t.end_date && t.start_date <= d && d <= t.end_date;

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
    teacher: db.prepare('SELECT name FROM users WHERE id=?').pluck(),
    term: db.prepare('SELECT * FROM lesson_terms WHERE student_id=? ORDER BY id DESC LIMIT 1'),
    terms: db.prepare('SELECT * FROM lesson_terms WHERE student_id=? ORDER BY id DESC'),
    att: db.prepare('SELECT id, date, created_at, created_by FROM lesson_attendance WHERE term_id=? AND cancelled_at IS NULL ORDER BY date'),
    onDay: db.prepare('SELECT * FROM lesson_attendance WHERE student_id=? AND date=? AND cancelled_at IS NULL'),
    addAtt: db.prepare('INSERT INTO lesson_attendance (student_id, term_id, date, created_at, created_by, from_prior) VALUES (?,?,?,?,?,?)'),
    log: db.prepare('INSERT INTO lesson_log (student_id, action, detail, actor, at) VALUES (?,?,?,?,?)'),
  };
  const log = (sid, action, detail, actor) => q.log.run(sid, action, detail, actor, now());

  // 레슨 = 횟수(total), 종료일 없음. 선수반 = 기간(start_date~end_date), 출석해도 차감 없음.
  function termView({ end_date, ...t }) {
    const attended = q.att.all(t.id);
    if (end_date) {
      const { total: _t, prior_done: _p, ...e } = t;
      return { ...e, kind: 'elite', end_date, paid: !!t.paid, attended, done: attended.length,
        days: daysTo(t.start_date, end_date), days_left: Math.max(0, daysTo(today(), end_date)) };
    }
    const done = t.prior_done + attended.length;
    const left = Math.max(0, t.total - done);
    return { ...t, kind: 'lesson', paid: !!t.paid, attended, done, left };
  }
  function getStudent(id) {
    const s = q.student.get(id);
    if (!s) throw new LessonError('not_found', 404);
    return s;
  }
  function view(s) {
    const term = termView(q.term.get(s.id)), d = today(), elite = term.kind === 'elite';
    // 선수반은 미리 재등록할 수 있어서(다음 기간이 아직 안 옴) 오늘이 들어 있는 기간을 모두 찾아본다
    const active = elite && q.terms.all(s.id).some((x) => covers(x, d));
    const blocked = elite ? !active && term.end_date < d : term.left === 0;
    return {
      id: s.id, name: s.name, phone: s.phone, token: s.token, hidden: !!s.hidden, term,
      teacher: s.owner_id ? q.teacher.get(s.owner_id) || '' : '',
      kind: term.kind,
      note: s.note,
      owner_id: s.owner_id,
      today_done: !!q.onDay.get(s.id, d),
      blocked,
      waiting: elite && !active && !blocked,   // 선수반 시작일 전
      low: elite ? active && term.days_left <= LOW_DAYS : !blocked && term.left <= LOW,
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
  function termInput(b, kind = b.kind) {
    const elite = kind === 'elite';
    const t = {
      start_date: b.start_date,
      end_date: elite ? b.end_date : '',
      total: elite ? 1 : int(b.total, 1, 1000, 'bad_total'),   // 선수반은 횟수를 안 쓴다 (칸이 1 이상이어야 해서 1)
      prior_done: elite ? 0 : int(b.prior_done ?? 0, 0, 1000, 'bad_prior'),
      fee: int(b.fee ?? 0, 0, 1e10, 'bad_fee'),
      paid: b.paid ? 1 : 0,
    };
    t.owed = t.paid ? 0 : (b.owed ?? '') === '' ? t.fee : int(b.owed, 0, 1e10, 'bad_owed');   // 안 적으면 전부 안 받은 것
    if (t.owed > t.fee) throw new LessonError('bad_owed');
    if (t.fee > 0 && t.owed === 0) t.paid = 1;
    if (!isDate(t.start_date)) throw new LessonError('bad_dates');
    if (elite && (!isDate(t.end_date) || t.end_date < t.start_date)) throw new LessonError('bad_end');
    if (t.prior_done > t.total) throw new LessonError('bad_prior');
    return t;
  }
  const insTerm = db.prepare(`INSERT INTO lesson_terms (student_id,start_date,end_date,total,prior_done,fee,paid,owed,created_at)
    VALUES (@student_id,@start_date,@end_date,@total,@prior_done,@fee,@paid,@owed,@created_at)`);
  const termText = (t) => (t.end_date ? `${t.start_date} ~ ${t.end_date}` : `${t.start_date}, ${t.prior_done}/${t.total}`);

  const create = db.transaction((b, actor, owner = null) => {
    const name = text(b.name, 60, 'bad_name', true);
    const phone = text(b.phone, 30, 'bad_phone'), note = text(b.note, 1000, 'bad_note');
    const t = termInput(b);
    const id = Number(db.prepare('INSERT INTO lesson_students (name,phone,token,created_at,owner_id,note) VALUES (?,?,?,?,?,?)')
      .run(name, phone, newToken(), now(), owner, note).lastInsertRowid);
    insTerm.run({ ...t, student_id: id, created_at: now() });
    log(id, 'register', termText(t), actor);
    return view(getStudent(id));
  });

  // owner: undefined = 담당 그대로, null = 대표, 숫자 = 선생님
  const update = db.transaction((id, b, actor, owner) => {
    const s = getStudent(id), old = termView(q.term.get(id));
    const name = text(b.name, 60, 'bad_name', true), phone = text(b.phone, 30, 'bad_phone');
    const elite = old.kind === 'elite', t = termInput(b, old.kind);   // 반을 바꾸는 것은 재등록에서만
    if (elite && old.attended.some((a) => !covers(t, a.date))) throw new LessonError('period_att');
    if (!elite && t.prior_done + old.attended.length > t.total) throw new LessonError('total_below_done');
    db.prepare('UPDATE lesson_students SET name=?, phone=? WHERE id=?').run(name, phone, id);
    db.prepare('UPDATE lesson_terms SET start_date=@start_date,end_date=@end_date,total=@total,prior_done=@prior_done,fee=@fee,paid=@paid,owed=@owed WHERE id=@id')
      .run({ ...t, id: old.id });
    const ch = [];
    const cmp = (k, a, z) => { if (String(a) !== String(z)) ch.push(`${k}: ${a || '-'} → ${z || '-'}`); };
    cmp('name', s.name, name); cmp('phone', s.phone, phone);
    for (const k of ['start_date', ...(elite ? ['end_date'] : ['total', 'prior_done']), 'fee', 'owed']) cmp(k, old[k], t[k]);
    cmp('paid', old.paid ? 'Y' : 'N', t.paid ? 'Y' : 'N');
    if (owner !== undefined && owner !== s.owner_id) {
      const who = (o) => (o ? q.teacher.get(o) : '대표');
      db.prepare('UPDATE lesson_students SET owner_id=? WHERE id=?').run(owner, id);
      cmp('teacher', who(s.owner_id), who(owner));
    }
    if (ch.length) log(id, 'edit', ch.join(', '), actor);
    return view(getStudent(id));
  });

  // 레슨생 본인·대표 공용. 트랜잭션 + 고유 인덱스라 연속으로 눌러도 1회만 차감된다.
  const attend = db.transaction((id, date, actor) => {
    const s = getStudent(id);
    const d = date === undefined ? today() : date;
    if (!isDate(d) || d > today()) throw new LessonError('bad_dates');
    if (q.onDay.get(id, d)) return { already: true, student: view(s) };
    const latest = q.term.get(id);
    if (latest.end_date) {   // 선수반: 그 날짜가 들어 있는 기간에 기록만 한다
      const p = q.terms.all(id).find((x) => covers(x, d));
      if (!p) throw new LessonError(date !== undefined ? 'out_period' : d < latest.start_date ? 'not_started' : 'period_over', 409);
      q.addAtt.run(id, p.id, d, now(), actor, 0);
      log(id, 'attend', d, actor);
      return { already: false, from_prior: false, student: view(s) };
    }
    const t = termView(latest);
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
    const t = termInput({ ...b, prior_done: 0 }, b.kind ?? (q.term.get(id).end_date ? 'elite' : 'lesson'));
    insTerm.run({ ...t, student_id: id, created_at: now() });
    log(id, 'renew', termText(t), actor);
    return view(getStudent(id));
  });

  const setNote = db.transaction((id, v, actor) => {
    const old = getStudent(id).note, note = text(v, 1000, 'bad_note');
    if (note !== old) {
      db.prepare('UPDATE lesson_students SET note=? WHERE id=?').run(note, id);
      log(id, 'note', note || '-', actor);
    }
    return view(getStudent(id));
  });
  // 미수금: 등록 1번(term)마다 따로. 재등록 뒤에도 예전 등록의 안 받은 돈이 남는다.
  // 대표·매니저에게는 대표 레슨생 것만 (선생님 레슨비는 그 선생님 계좌로 들어가므로 합치지 않는다)
  const unpaid = (owner) => db.prepare(`SELECT t.id, t.student_id, s.name, s.hidden, t.start_date, t.end_date, t.total, t.fee, t.owed
    FROM lesson_terms t JOIN lesson_students s ON s.id=t.student_id
    WHERE t.paid=0 AND s.owner_id IS @owner ORDER BY t.start_date, t.id`).all({ owner });
  // 입금된 돈 합계 (받은 돈 = 레슨비 - 미수금). owner 없음 = 전체(대표·매니저), 숫자 = 그 선생님 것만
  const income = (owner = null) => db.prepare(`SELECT s.owner_id, u.name, SUM(t.fee - t.owed) AS sum FROM lesson_terms t
    JOIN lesson_students s ON s.id=t.student_id LEFT JOIN users u ON u.id=s.owner_id
    WHERE @owner IS NULL OR s.owner_id=@owner GROUP BY s.owner_id ORDER BY s.owner_id IS NOT NULL, u.name`).all({ owner });
  function assertTerm(id, owner) {
    const student = db.prepare('SELECT student_id FROM lesson_terms WHERE id=?').pluck().get(id);
    if (!student) throw new LessonError('not_found', 404);
    assertStudent(student, owner);
    return id;
  }
  const setPaid = db.transaction((id, actor) => {
    const x = db.prepare('SELECT * FROM lesson_terms WHERE id=?').get(id);
    if (!x.paid) {
      db.prepare('UPDATE lesson_terms SET paid=1, owed=0 WHERE id=?').run(id);
      log(x.student_id, 'paid', `${x.start_date}${x.end_date ? ' ~ ' + x.end_date : ''}, ${x.owed.toLocaleString('en-US')}₮`, actor);
    }
    return { ok: true };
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
  // 계좌는 선생님마다 따로. 선생님이 아직 안 적었으면 빈칸(대표 계좌를 대신 보여 주지 않는다)
  const bankKey = (k, owner) => (owner ? k + ':' + owner : k);
  function getBank(owner = null) {
    const m = Object.fromEntries(db.prepare('SELECT k, v FROM lesson_settings').all().map((r) => [r.k, r.v]));
    return Object.fromEntries(BANK.map((k) => [k, m[bankKey(k, owner)] || '']));
  }
  const setBank = db.transaction((b, actor, owner = null) => {
    const up = db.prepare('INSERT INTO lesson_settings (k,v) VALUES (?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v');
    for (const k of BANK) up.run(bankKey(k, owner), text(b[k], 80, 'bad_bank'));
    log(null, 'bank', '', actor);
    return getBank(owner);
  });
  // 선생님은 본인 레슨생만. 남의 번호를 넣으면 없는 사람과 똑같이 답한다. owner=null 은 대표·매니저(전체)
  const teachers = () => db.prepare("SELECT id, name FROM users WHERE role='coach' ORDER BY name COLLATE NOCASE, id").all();
  // 화면에서 고른 담당: 'boss' = 대표(null), 숫자 = 선생님, 안 보냄 = undefined
  function pickOwner(v) {
    if (v === undefined) return undefined;
    if (v === 'boss') return null;
    const id = Number(v);
    if (!teachers().some((x) => x.id === id)) throw new LessonError('bad_teacher');
    return id;
  }
  function assertStudent(id, owner) {
    if (owner && getStudent(id).owner_id !== owner) throw new LessonError('not_found', 404);
    return id;
  }
  function assertAttendance(id, owner) {
    const sid = db.prepare('SELECT student_id FROM lesson_attendance WHERE id=?').pluck().get(id);
    if (!sid) throw new LessonError('not_found', 404);
    assertStudent(sid, owner);
    return id;
  }

  return {
    LessonError, today, now, getBank, setBank, create, update, attend, cancel, renew, setNote, setHidden, newLink, setPaid, assertTerm, income, teachers, pickOwner, assertStudent, assertAttendance,
    list: (owner = null) => ({
      today: today(),
      students: db.prepare('SELECT * FROM lesson_students WHERE (@owner IS NULL OR owner_id=@owner) ORDER BY name COLLATE NOCASE, id').all({ owner }).map(view),
      today_list: db.prepare(`SELECT a.id, a.student_id, s.name, a.created_at, a.created_by FROM lesson_attendance a
        JOIN lesson_students s ON s.id=a.student_id WHERE a.date=@d AND a.cancelled_at IS NULL AND (@owner IS NULL OR s.owner_id=@owner) ORDER BY a.created_at, a.id`).all({ d: today(), owner }),
      bank: getBank(owner),
      unpaid: unpaid(owner),
    }),
    // periods·days: 선수반 달력용. 미리 재등록해도 지금 기간의 출석이 달력에서 사라지지 않게 모든 기간을 합친다.
    detail: (id) => ({
      ...view(getStudent(id)),
      periods: q.terms.all(id).filter((x) => x.end_date).map((x) => ({ start: x.start_date, end: x.end_date })),
      days: q.terms.all(id).filter((x) => x.end_date).flatMap((x) => q.att.all(x.id)),
      history: q.terms.all(id).slice(1).map(termView),
      log: db.prepare('SELECT action, detail, actor, at FROM lesson_log WHERE student_id=? ORDER BY id DESC LIMIT 200').all(id),
    }),
    // 개인 링크로 보이는 것: 본인 정보만. 연락처·번호·기록한 사람은 보내지 않는다.
    publicByToken(token) {
      const s = /^[\w-]{43}$/.test(token) && q.byToken.get(token);
      if (!s) throw new LessonError('bad_link', 404);
      const v = view(s), t = v.term;
      if (v.kind === 'elite') {
        const near = q.terms.all(s.id).filter((x) => x.id === t.id || covers(x, today())).reverse();
        const dates = near.flatMap((x) => q.att.all(x.id)).map((a) => a.date).sort();
        return { id: s.id, data: {
          kind: 'elite', name: s.name, start_date: t.start_date, end_date: t.end_date, days: t.days, days_left: t.days_left,
          done: dates.length, dates, fee: t.fee, today_done: v.today_done, blocked: v.blocked, waiting: v.waiting, low: v.low, bank: getBank(s.owner_id),
        } };
      }
      return { id: s.id, data: {
        kind: 'lesson', name: s.name, start_date: t.start_date, total: t.total, done: t.done, left: t.left,
        prior_done: t.prior_done, dates: t.attended.map((a) => a.date), fee: t.fee,
        today_done: v.today_done, blocked: v.blocked, low: v.low, bank: getBank(s.owner_id),
      } };
    },
  };
};
