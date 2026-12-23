'use strict';
// 레슨 출석 DB. center.db 파일을 그대로 쓴다.
// bookings / members / facilities 는 업무보고(workbox.js)와 비서 앱이 읽으므로 빈 표로 남겨 둔다 — 지우지 말 것.
const path = require('path');
const crypto = require('crypto');
const Database = require('better-sqlite3');

function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  return 'scrypt$' + salt.toString('hex') + '$' + crypto.scryptSync(String(pw), salt, 32).toString('hex');
}
function checkPassword(pw, stored) {
  const [kind, salt, hash] = String(stored).split('$');
  if (kind !== 'scrypt' || !salt || !hash) return false;
  const want = Buffer.from(hash, 'hex');
  return crypto.timingSafeEqual(want, crypto.scryptSync(String(pw), Buffer.from(salt, 'hex'), want.length));
}

function openDb(file = process.env.CENTER_DB || path.join(__dirname, 'center.db')) {
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL, password TEXT NOT NULL,
      name TEXT NOT NULL, role TEXT DEFAULT 'staff',
      created_at TEXT DEFAULT (datetime('now','localtime'))
    );
    CREATE TABLE IF NOT EXISTS lesson_students (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      token TEXT NOT NULL UNIQUE,
      hidden INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    -- 등록 1번 = 1줄. 재등록하면 새 줄이 생기고 예전 줄은 그대로 남는다. 가장 최근 줄이 지금 등록.
    CREATE TABLE IF NOT EXISTS lesson_terms (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL REFERENCES lesson_students(id),
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,   -- 선수반만 씀. 빈칸 = 횟수로 하는 레슨 (total), 날짜 = 기간으로 하는 선수반
      total INTEGER NOT NULL CHECK (total > 0),
      prior_done INTEGER NOT NULL DEFAULT 0 CHECK (prior_done >= 0),
      fee INTEGER NOT NULL DEFAULT 0,
      paid INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_lesson_terms_student ON lesson_terms(student_id, id);
    CREATE TABLE IF NOT EXISTS lesson_attendance (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL REFERENCES lesson_students(id),
      term_id INTEGER NOT NULL REFERENCES lesson_terms(id),
      date TEXT NOT NULL,
      created_at TEXT NOT NULL,
      created_by TEXT NOT NULL,
      cancelled_at TEXT, cancelled_by TEXT
    );
    -- 하루 1번 보장: 동시에 여러 번 눌러도 DB가 두 번째 줄을 거절한다
    CREATE UNIQUE INDEX IF NOT EXISTS idx_lesson_att_once ON lesson_attendance(student_id, date) WHERE cancelled_at IS NULL;
    CREATE TABLE IF NOT EXISTS lesson_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER REFERENCES lesson_students(id),
      action TEXT NOT NULL,
      detail TEXT NOT NULL DEFAULT '',
      actor TEXT NOT NULL,
      at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_lesson_log_student ON lesson_log(student_id, id);
    CREATE TABLE IF NOT EXISTS lesson_settings (k TEXT PRIMARY KEY, v TEXT NOT NULL);
  `);
  // owner_id: 맡은 선생님(users.id, role=coach). 비어 있으면 대표 레슨생
  if (!db.pragma('table_info(lesson_students)').some((c) => c.name === 'owner_id')) {
    db.exec('ALTER TABLE lesson_students ADD COLUMN owner_id INTEGER');
  }
  // note: 특이사항. 대표·매니저·선생님만 보고, 개인 링크에는 내보내지 않는다
  if (!db.pragma('table_info(lesson_students)').some((c) => c.name === 'note')) {
    db.exec("ALTER TABLE lesson_students ADD COLUMN note TEXT NOT NULL DEFAULT ''");
  }
  // owed: 아직 안 받은 돈. 받은 돈 = fee - owed. 처음 만들 때 기존 등록은 입금 여부대로 채운다
  if (!db.pragma('table_info(lesson_terms)').some((c) => c.name === 'owed')) {
    db.transaction(() => {
      db.exec('ALTER TABLE lesson_terms ADD COLUMN owed INTEGER NOT NULL DEFAULT 0');
      db.exec('UPDATE lesson_terms SET owed=fee WHERE paid=0');
    })();
  }
  // must_change=1: 임시 비밀번호 → 새 비밀번호를 정하기 전에는 아무것도 못 본다
  if (!db.pragma('table_info(users)').some((c) => c.name === 'must_change')) {
    db.exec('ALTER TABLE users ADD COLUMN must_change INTEGER NOT NULL DEFAULT 0');
  }
  if (!db.pragma('table_info(users)').some((c) => c.name === 'phone')) {   // 가입 신청할 때 적은 연락처
    db.exec("ALTER TABLE users ADD COLUMN phone TEXT NOT NULL DEFAULT ''");
  }
  // from_prior=1: 등록할 때 적은 "이미 진행한 횟수" 중 하나에 날짜만 채운 것 (횟수는 그대로)
  if (!db.pragma('table_info(lesson_attendance)').some((c) => c.name === 'from_prior')) {
    db.exec('ALTER TABLE lesson_attendance ADD COLUMN from_prior INTEGER NOT NULL DEFAULT 0');
  }
  // 옛 프로그램은 비밀번호를 글자 그대로 저장했다 → 비밀번호는 같게 두고 저장 방식만 암호화
  const set = db.prepare('UPDATE users SET password=? WHERE id=?');
  for (const u of db.prepare('SELECT id, password FROM users').all()) {
    if (!u.password.startsWith('scrypt$')) set.run(hashPassword(u.password), u.id);
  }
  return db;
}

module.exports = { openDb, hashPassword, checkPassword };
