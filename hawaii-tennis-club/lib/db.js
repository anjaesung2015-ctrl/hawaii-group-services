// SQLite 한 파일(data/club.db)에 전부 담는다. 스키마는 부팅 때 멱등으로 만든다.
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');

const ROOT = path.join(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'data');
const DB_PATH = process.env.DB_PATH || path.join(DATA_DIR, 'club.db');

// 울란바토르 기준 날짜 — 폰 시간대가 어디로 맞춰져 있어도 클럽 날짜는 하나다
const UB = 'Asia/Ulaanbaatar';
const DATE_FMT = new Intl.DateTimeFormat('en-CA', { timeZone: UB, year: 'numeric', month: '2-digit', day: '2-digit' });
const today = () => DATE_FMT.format(new Date());
const thisMonth = () => today().slice(0, 7);

const LEVELS = ['newbie', 'beginner', 'intermediate', 'advanced'];
const EVENT_KINDS = ['regular', 'event', 'tournament', 'court'];   // court = 코트 예약·상황 (참석 버튼·알림 없음)
const ANSWERS = ['yes', 'no', 'maybe'];
const METHODS = ['cash', 'transfer', 'qpay'];
const DUE_KINDS = ['monthly', 'joining'];
const PROGRAMS = ['club', 'elite'];

const DEFAULTS = {
  club_name: 'Hawaii Tennis Club',
  monthly_fee: '200000',
  joining_fee: '100000',
  currency: '₮',
  bank_name: 'Khan Bank',
  bank_account: '850005005123042515',
  bank_holder: 'Egchjargal',
  elite_fee: '800000',   // 엘리트선수반 기본 월 수강료 (선수별 금액이 없을 때)
};

function open() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const db = new Database(DB_PATH);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  migrate(db);
  return db;
}

function migrate(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS member (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      name       TEXT NOT NULL,
      phone      TEXT NOT NULL UNIQUE,
      pin_hash   TEXT NOT NULL,
      role       TEXT NOT NULL DEFAULT 'member'  CHECK (role IN ('admin','member')),
      title      TEXT,                                  -- 대표 / 코치 등 (표시용)
      level      TEXT NOT NULL DEFAULT 'beginner' CHECK (level IN ('newbie','beginner','intermediate','advanced')),
      status     TEXT NOT NULL DEFAULT 'active'   CHECK (status IN ('active','dormant')),
      joined_at  TEXT NOT NULL,
      memo       TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );

    CREATE TABLE IF NOT EXISTS event (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      title      TEXT NOT NULL,
      kind       TEXT NOT NULL CHECK (kind IN ('regular','event','tournament','court')),
      event_date TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time   TEXT NOT NULL,
      courts     INTEGER NOT NULL DEFAULT 1,
      memo       TEXT,
      created_by INTEGER REFERENCES member(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
      reminded_at TEXT                                  -- 하루 전 알림을 보낸 시각 (두 번 보내지 않도록)
    );
    CREATE INDEX IF NOT EXISTS idx_event_date ON event(event_date);

    -- 참석/불참/미정은 회원마다 한 줄. 바꾸면 그 줄을 덮어쓴다.
    CREATE TABLE IF NOT EXISTS rsvp (
      event_id   INTEGER NOT NULL REFERENCES event(id)  ON DELETE CASCADE,
      member_id  INTEGER NOT NULL REFERENCES member(id) ON DELETE CASCADE,
      answer     TEXT NOT NULL CHECK (answer IN ('yes','no','maybe')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
      PRIMARY KEY (event_id, member_id)
    );

    -- 회비 한 줄 = 한 사람의 한 달치(또는 입회비 1회). paid_at 이 NULL 이면 미납.
    CREATE TABLE IF NOT EXISTS due (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      member_id  INTEGER NOT NULL REFERENCES member(id) ON DELETE CASCADE,
      kind       TEXT NOT NULL CHECK (kind IN ('monthly','joining')),
      period     TEXT NOT NULL,
      amount     INTEGER NOT NULL,
      paid_at    TEXT,
      method     TEXT CHECK (method IN ('cash','transfer','qpay')),
      note       TEXT,
      updated_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
      UNIQUE (member_id, kind, period)
    );

    CREATE TABLE IF NOT EXISTS notice (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      title      TEXT NOT NULL,
      body       TEXT NOT NULL,
      photo      TEXT,
      pinned     INTEGER NOT NULL DEFAULT 0,
      created_by INTEGER REFERENCES member(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
      updated_at TEXT
    );

    CREATE TABLE IF NOT EXISTS setting (
      k TEXT PRIMARY KEY,
      v TEXT NOT NULL
    );

    -- 회칙 등 클럽 문서. 언어마다 한 줄. 고치면 version 이 올라간다(동의 받은 판을 구분하기 위해).
    CREATE TABLE IF NOT EXISTS doc (
      key        TEXT NOT NULL,
      lang       TEXT NOT NULL CHECK (lang IN ('ko','mn')),
      body       TEXT NOT NULL,
      version    INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
      updated_by INTEGER REFERENCES member(id),
      PRIMARY KEY (key, lang)
    );

    -- 조직도 (회칙 제14조). 회원을 지정하거나, 회원이 아닌 분은 이름만 적는다(명예회장·고문).
    CREATE TABLE IF NOT EXISTS officer (
      role        TEXT PRIMARY KEY,
      member_id   INTEGER REFERENCES member(id) ON DELETE SET NULL,
      person_name TEXT,
      note        TEXT,
      sort        INTEGER NOT NULL DEFAULT 0,
      updated_at  TEXT
    );

    -- 폰 알림 구독 — 한 사람이 폰·PC 여러 대를 등록할 수 있다(기기마다 endpoint 하나).
    CREATE TABLE IF NOT EXISTS push_sub (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      member_id  INTEGER NOT NULL REFERENCES member(id) ON DELETE CASCADE,
      endpoint   TEXT NOT NULL UNIQUE,
      p256dh     TEXT NOT NULL,
      auth       TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );

    -- 자유게시판 — 회원이 쓰고, 사진을 붙이고, 댓글·좋아요를 단다.
    -- 회원을 지우면 그 사람 글·댓글·좋아요도 함께 사라진다(ON DELETE CASCADE).
    CREATE TABLE IF NOT EXISTS post (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      member_id  INTEGER NOT NULL REFERENCES member(id) ON DELETE CASCADE,
      body       TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
      updated_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_post_new ON post(id DESC);

    CREATE TABLE IF NOT EXISTS post_photo (
      id      INTEGER PRIMARY KEY AUTOINCREMENT,
      post_id INTEGER NOT NULL REFERENCES post(id) ON DELETE CASCADE,
      path    TEXT NOT NULL,
      sort    INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS comment (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      post_id    INTEGER NOT NULL REFERENCES post(id)   ON DELETE CASCADE,
      member_id  INTEGER NOT NULL REFERENCES member(id) ON DELETE CASCADE,
      body       TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
    CREATE INDEX IF NOT EXISTS idx_comment_post ON comment(post_id, id);

    -- 좋아요는 한 사람이 한 번 (다시 누르면 지워진다)
    CREATE TABLE IF NOT EXISTS post_like (
      post_id   INTEGER NOT NULL REFERENCES post(id)   ON DELETE CASCADE,
      member_id INTEGER NOT NULL REFERENCES member(id) ON DELETE CASCADE,
      PRIMARY KEY (post_id, member_id)
    );

    -- 가입 신청 — 승인될 때까지는 회원이 아니다(로그인 불가). PIN은 신청할 때 받은 걸 그대로 물려준다.
    CREATE TABLE IF NOT EXISTS join_request (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      name       TEXT NOT NULL,
      phone      TEXT NOT NULL,
      pin_hash   TEXT NOT NULL,
      level      TEXT NOT NULL DEFAULT 'beginner' CHECK (level IN ('newbie','beginner','intermediate','advanced')),
      memo       TEXT,
      status     TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
      decided_at TEXT,
      decided_by INTEGER REFERENCES member(id)
    );
    -- 같은 번호로 신청을 두 번 겹쳐 넣을 수 없다 (거절·승인된 옛 신청은 남아도 된다)
    CREATE UNIQUE INDEX IF NOT EXISTS idx_join_pending ON join_request(phone) WHERE status='pending';

    -- 채팅 — 클럽 전체방(kind='club', 하나뿐) + 1:1 방(kind='dm', a_id < b_id 로 두 사람당 하나)
    CREATE TABLE IF NOT EXISTS chat_room (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      kind       TEXT NOT NULL CHECK (kind IN ('club','dm')),
      a_id       INTEGER REFERENCES member(id) ON DELETE CASCADE,
      b_id       INTEGER REFERENCES member(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_chat_club ON chat_room(kind) WHERE kind='club';
    CREATE UNIQUE INDEX IF NOT EXISTS idx_chat_dm ON chat_room(a_id, b_id) WHERE kind='dm';

    -- 회원을 지워도 전체방에 남긴 말은 남는다 (보낸 사람만 비움). 1:1 방은 방째 사라진다.
    CREATE TABLE IF NOT EXISTS chat_msg (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      room_id    INTEGER NOT NULL REFERENCES chat_room(id) ON DELETE CASCADE,
      member_id  INTEGER REFERENCES member(id) ON DELETE SET NULL,
      body       TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
    CREATE INDEX IF NOT EXISTS idx_chat_msg_room ON chat_msg(room_id, id);

    -- 어디까지 읽었는지 + 마지막으로 방을 본 시각(초) — 보고 있는 사람에게는 알림을 안 보낸다
    CREATE TABLE IF NOT EXISTS chat_read (
      room_id   INTEGER NOT NULL REFERENCES chat_room(id) ON DELETE CASCADE,
      member_id INTEGER NOT NULL REFERENCES member(id)    ON DELETE CASCADE,
      last_id   INTEGER NOT NULL DEFAULT 0,
      seen_at   INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (room_id, member_id)
    );
    -- 채팅 이모지 반응 — 두 번 톡톡 = ❤️, 한 번 누르면 고르는 줄. 한 사람이 이모지마다 한 번씩
    CREATE TABLE IF NOT EXISTS chat_react (
      msg_id     INTEGER NOT NULL REFERENCES chat_msg(id) ON DELETE CASCADE,
      member_id  INTEGER NOT NULL REFERENCES member(id)   ON DELETE CASCADE,
      emoji      TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
      PRIMARY KEY (msg_id, member_id, emoji)
    );
    INSERT INTO chat_room (kind) SELECT 'club' WHERE NOT EXISTS (SELECT 1 FROM chat_room WHERE kind='club');
  `);

  // 이미 만들어진 DB 에도 새 칸을 더한다 (없을 때만)
  const cols = db.prepare('PRAGMA table_info(event)').all().map(c => c.name);
  if (!cols.includes('reminded_at')) db.exec('ALTER TABLE event ADD COLUMN reminded_at TEXT');

  // 2026-11-16 — 일정 종류에 court 를 더한다. SQLite 는 CHECK 를 못 고쳐서 표를 새로 만들어 옮긴다.
  // 옮기는 동안 외래키를 끈다 — 켜 둔 채 옛 표를 지우면 참석 기록(rsvp)이 같이 지워진다
  const evSql = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='event'").pluck().get() || '';
  if (!evSql.includes("'court'")) {
    db.pragma('foreign_keys = OFF');
    db.transaction(() => {
      db.exec(`
        CREATE TABLE event_new (
          id         INTEGER PRIMARY KEY AUTOINCREMENT,
          title      TEXT NOT NULL,
          kind       TEXT NOT NULL CHECK (kind IN ('regular','event','tournament','court')),
          event_date TEXT NOT NULL,
          start_time TEXT NOT NULL,
          end_time   TEXT NOT NULL,
          courts     INTEGER NOT NULL DEFAULT 1,
          memo       TEXT,
          created_by INTEGER REFERENCES member(id),
          created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
          reminded_at TEXT
        );
        INSERT INTO event_new (id, title, kind, event_date, start_time, end_time, courts, memo, created_by, created_at, reminded_at)
          SELECT id, title, kind, event_date, start_time, end_time, courts, memo, created_by, created_at, reminded_at FROM event;
        DROP TABLE event;
        ALTER TABLE event_new RENAME TO event;
        CREATE INDEX IF NOT EXISTS idx_event_date ON event(event_date);
      `);
      const bad = db.pragma('foreign_key_check');
      if (bad.length) throw new Error('event 옮기기 후 외래키 오류 ' + JSON.stringify(bad.slice(0, 3)));
    })();
    db.pragma('foreign_keys = ON');
  }

  // 2026-11-23 — 일정 장소. 있으면 카드에 코트 수 대신 📍장소
  if (!db.prepare('PRAGMA table_info(event)').all().some(c => c.name === 'location')) db.exec('ALTER TABLE event ADD COLUMN location TEXT');

  // 회칙 동의 — 언제, 어느 판(version)에 동의했는지
  const mcols = db.prepare('PRAGMA table_info(member)').all().map(c => c.name);
  // 오너(사장님) 표시 — role 의 CHECK 제약을 건드리지 않으려고 별도 칸으로 둔다.
  // 오너는 운영진 권한을 주고 회수하며, 회칙 수정·조직도·회비 금액·회원 삭제를 혼자 한다.
  if (!mcols.includes('is_owner')) db.exec('ALTER TABLE member ADD COLUMN is_owner INTEGER NOT NULL DEFAULT 0');
  if (!mcols.includes('rules_agreed_at')) db.exec('ALTER TABLE member ADD COLUMN rules_agreed_at TEXT');
  if (!mcols.includes('rules_version')) db.exec('ALTER TABLE member ADD COLUMN rules_version INTEGER');
  // 코치 표시 — 레슨하는 회원. 권한(role)과는 별개라 따로 칸을 둔다
  if (!mcols.includes('is_coach')) db.exec('ALTER TABLE member ADD COLUMN is_coach INTEGER NOT NULL DEFAULT 0');
  if (!mcols.includes('photo')) db.exec('ALTER TABLE member ADD COLUMN photo TEXT');   // 프로필 사진 (uploads/…)
  // 엘리트선수반 — 같은 회원 테이블에 program 으로 가른다. 기존 회원은 전부 'club'
  if (!mcols.includes('program')) db.exec("ALTER TABLE member ADD COLUMN program TEXT NOT NULL DEFAULT 'club' CHECK (program IN ('club','elite'))");
  if (!mcols.includes('elite_coach')) db.exec('ALTER TABLE member ADD COLUMN elite_coach INTEGER NOT NULL DEFAULT 0');   // 선수반 관리 권한 (오너가 줌)
  // 회비 담당 — 운영진이 아니어도 회비 현황표를 보고 납부 체크를 한다 (오너가 줌, 총무 등)
  if (!mcols.includes('dues_manager')) db.exec('ALTER TABLE member ADD COLUMN dues_manager INTEGER NOT NULL DEFAULT 0');
  // 성적 담당 — 운영진이 아니어도 대회 성적(Hall of Fame)을 올리고 고친다 (오너가 줌)
  if (!mcols.includes('results_manager')) db.exec('ALTER TABLE member ADD COLUMN results_manager INTEGER NOT NULL DEFAULT 0');
  for (const [c, type] of [['birth_year', 'INTEGER'], ['parent_name', 'TEXT'], ['parent_phone', 'TEXT'], ['elite_fee', 'INTEGER'],
                           ['assigned_coach_id', 'INTEGER REFERENCES member(id) ON DELETE SET NULL']]) {
    if (!mcols.includes(c)) db.exec(`ALTER TABLE member ADD COLUMN ${c} ${type}`);
  }
  // 수강료 미납 알림을 받은 달 ('YYYY-MM') — 선수마다 따로 둬서 20일 뒤에 등록한 선수도 받게
  if (!mcols.includes('elite_reminded_month')) db.exec('ALTER TABLE member ADD COLUMN elite_reminded_month TEXT');
  db.exec(`
    CREATE TABLE IF NOT EXISTS elite_session (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      title        TEXT NOT NULL,
      session_date TEXT NOT NULL,
      start_time   TEXT NOT NULL,
      end_time     TEXT NOT NULL,
      court        TEXT,
      coach_id     INTEGER REFERENCES member(id) ON DELETE SET NULL,
      memo         TEXT,
      reminded_at  TEXT,
      created_by   INTEGER REFERENCES member(id) ON DELETE SET NULL,
      created_at   TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
    CREATE INDEX IF NOT EXISTS idx_elite_session_date ON elite_session(session_date, start_time);
    CREATE TABLE IF NOT EXISTS elite_attendance (
      session_id INTEGER NOT NULL REFERENCES elite_session(id) ON DELETE CASCADE,
      member_id  INTEGER NOT NULL REFERENCES member(id) ON DELETE CASCADE,
      status     TEXT NOT NULL CHECK (status IN ('present','absent')),
      checked_by INTEGER REFERENCES member(id) ON DELETE SET NULL,
      checked_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
      PRIMARY KEY (session_id, member_id)
    );
    CREATE TABLE IF NOT EXISTS elite_due (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      member_id  INTEGER NOT NULL REFERENCES member(id) ON DELETE CASCADE,
      period     TEXT NOT NULL,
      amount     INTEGER NOT NULL,
      paid_at    TEXT,
      method     TEXT CHECK (method IN ('cash','transfer','qpay')),
      note       TEXT,
      updated_at TEXT,
      UNIQUE (member_id, period)
    );
    CREATE TABLE IF NOT EXISTS elite_notice (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      title      TEXT NOT NULL,
      body       TEXT NOT NULL,
      photo      TEXT,
      pinned     INTEGER NOT NULL DEFAULT 0,
      created_by INTEGER REFERENCES member(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
      updated_at TEXT
    );
  `);
  // 채팅 사진 (uploads/ 경로). 사진만 보내면 body 는 빈 글자
  const ccols = db.prepare('PRAGMA table_info(chat_msg)').all().map(c => c.name);
  if (!ccols.includes('photo')) db.exec('ALTER TABLE chat_msg ADD COLUMN photo TEXT');
  // 사진 여러 장 묶음 — 파일 이름 JSON 배열 (첫 장은 photo 에도). 한 장짜리는 NULL
  if (!ccols.includes('photos')) db.exec('ALTER TABLE chat_msg ADD COLUMN photos TEXT');
  // 공지 사진 여러 장 — 경로 JSON 배열 (첫 장은 photo 에도)
  const ncols = db.prepare('PRAGMA table_info(notice)').all().map(c => c.name);
  if (!ncols.includes('photos')) db.exec('ALTER TABLE notice ADD COLUMN photos TEXT');
  const jcols = db.prepare('PRAGMA table_info(join_request)').all().map(c => c.name);
  if (!jcols.includes('agreed_at')) db.exec('ALTER TABLE join_request ADD COLUMN agreed_at TEXT');
  if (!jcols.includes('agreed_version')) db.exec('ALTER TABLE join_request ADD COLUMN agreed_version INTEGER');
  // 가입 신청서 (종이 회칙 동의서와 같은 칸) — 영문 이름, 티셔츠 사이즈, 추천 회원, 개인정보 동의
  for (const [c, type] of [['name_en', 'TEXT'], ['shirt_size', 'TEXT'], ['recommenders', 'TEXT'], ['privacy_agreed_at', 'TEXT'], ['is_coach', 'INTEGER NOT NULL DEFAULT 0'], ['photo', 'TEXT']]) {
    if (!jcols.includes(c)) db.exec(`ALTER TABLE join_request ADD COLUMN ${c} ${type}`);
  }
  // 엘리트선수반 신청 — 같은 신청 테이블, program 으로 가른다. 선수반 신청은 오너만 보고 승인한다
  if (!jcols.includes('program')) db.exec("ALTER TABLE join_request ADD COLUMN program TEXT NOT NULL DEFAULT 'club' CHECK (program IN ('club','elite'))");
  for (const [c, type] of [['birth_year', 'INTEGER'], ['parent_name', 'TEXT'], ['parent_phone', 'TEXT']]) {
    if (!jcols.includes(c)) db.exec(`ALTER TABLE join_request ADD COLUMN ${c} ${type}`);
  }

  // 찬조금 — 회원(member_id) 또는 외부인(이름만). 그 달 정산(받은 날 기준)에 더한다
  db.exec(`
    CREATE TABLE IF NOT EXISTS donation (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      member_id  INTEGER REFERENCES member(id) ON DELETE SET NULL,
      donor_name TEXT NOT NULL,
      amount     INTEGER NOT NULL CHECK (amount > 0),
      given_at   TEXT NOT NULL,
      method     TEXT CHECK (method IN ('cash','transfer','qpay')),
      note       TEXT,
      created_by INTEGER REFERENCES member(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
      updated_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_donation_given ON donation(given_at);
    -- 지출 — 무엇에(title) 얼마를 언제 썼나. 정산 잔액 = 수입 − 지출
    CREATE TABLE IF NOT EXISTS expense (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      title      TEXT NOT NULL,
      amount     INTEGER NOT NULL CHECK (amount > 0),
      spent_at   TEXT NOT NULL,
      method     TEXT CHECK (method IN ('cash','transfer','qpay')),
      note       TEXT,
      created_by INTEGER REFERENCES member(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
      updated_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_expense_spent ON expense(spent_at);

    -- 노쇼 벌금 — 참석(yes)이라 하고 안 온 사람. 한 일정에 한 사람 한 줄, paid_at 이 NULL 이면 미납.
    -- 제목·날짜를 따로 남겨 일정을 지워도 낸 기록은 남는다. 월회비 정산(due)과는 섞지 않는다
    CREATE TABLE IF NOT EXISTS no_show (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id    INTEGER REFERENCES event(id) ON DELETE SET NULL,
      member_id   INTEGER NOT NULL REFERENCES member(id) ON DELETE CASCADE,
      event_title TEXT NOT NULL,
      event_date  TEXT NOT NULL,
      amount      INTEGER NOT NULL CHECK (amount > 0),
      paid_at     TEXT,
      method      TEXT CHECK (method IN ('cash','transfer','qpay')),
      note        TEXT,
      marked_by   INTEGER REFERENCES member(id) ON DELETE SET NULL,
      created_at  TEXT NOT NULL DEFAULT (datetime('now','localtime')),
      UNIQUE (event_id, member_id)
    );

    -- 사진첩 — 홈 화면에 최근 사진, 누르면 전체. 회원 누구나 올리고, 지우기는 올린 사람·운영진.
    CREATE TABLE IF NOT EXISTS gallery_photo (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      member_id  INTEGER REFERENCES member(id) ON DELETE SET NULL,
      photo      TEXT NOT NULL,
      caption    TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );

    -- 홈 팝업 — 운영진이 만든다. 게시 기간(starts_on~ends_on) 안이고 켜져 있으면 앱을 열 때 뜬다.
    -- '오늘 하루 안 보기'·'다시 안 보기'는 각 폰(localStorage)에 남긴다.
    CREATE TABLE IF NOT EXISTS popup (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      title      TEXT NOT NULL,
      body       TEXT,
      photo      TEXT,
      link_tab   TEXT,
      starts_on  TEXT NOT NULL,
      ends_on    TEXT,
      active     INTEGER NOT NULL DEFAULT 1,
      created_by INTEGER REFERENCES member(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
      updated_at TEXT
    );

    -- 대회 성적 (Hall of Fame) — 월례대회·외부대회. 입상자는 클럽 회원(member_id) 또는 이름만.
    -- person_name 은 올릴 때의 이름을 남긴다 (회원을 지워도 기록은 남는다)
    CREATE TABLE IF NOT EXISTS result (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      title      TEXT NOT NULL,
      held_on    TEXT NOT NULL,
      kind       TEXT NOT NULL CHECK (kind IN ('monthly','external')),
      division   TEXT,
      note       TEXT,
      created_by INTEGER REFERENCES member(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
      updated_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_result_held ON result(held_on);
    CREATE TABLE IF NOT EXISTS result_entry (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      result_id   INTEGER NOT NULL REFERENCES result(id) ON DELETE CASCADE,
      place       INTEGER NOT NULL CHECK (place BETWEEN 1 AND 4),   -- 1 우승 · 2 준우승 · 3 3위 · 4 기타(4강 등)
      member_id   INTEGER REFERENCES member(id) ON DELETE SET NULL,
      person_name TEXT NOT NULL,
      sort        INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_result_entry_member ON result_entry(member_id);
    CREATE TABLE IF NOT EXISTS result_photo (
      id        INTEGER PRIMARY KEY AUTOINCREMENT,
      result_id INTEGER NOT NULL REFERENCES result(id) ON DELETE CASCADE,
      photo     TEXT NOT NULL
    );
  `);

  // 사진첩 동영상 — video = uploads/…(mp4·mov·webm), photo 칸은 그 영상의 첫 장면(폰에서 만든 JPEG)
  const gcols = db.prepare('PRAGMA table_info(gallery_photo)').all().map(c => c.name);
  if (!gcols.includes('video')) db.exec('ALTER TABLE gallery_photo ADD COLUMN video TEXT');
  if (!gcols.includes('duration')) db.exec('ALTER TABLE gallery_photo ADD COLUMN duration REAL');
  // 묶음 — 한 번에 올린 사진들은 batch(첫 사진 id)가 같다. 홈 피드에 카드 하나(콜라주)로 보인다.
  // 예전 사진은 같은 사람·같은 시각에 올린 것을 한 묶음으로 본다 (동영상은 따로).
  if (!gcols.includes('batch')) {
    db.exec('ALTER TABLE gallery_photo ADD COLUMN batch INTEGER');
    db.exec(`UPDATE gallery_photo SET batch = CASE WHEN video IS NOT NULL THEN id ELSE
               (SELECT MIN(x.id) FROM gallery_photo x WHERE x.video IS NULL AND x.member_id IS gallery_photo.member_id
                 AND x.created_at = gallery_photo.created_at) END`);
  }
  db.exec('UPDATE gallery_photo SET batch = id WHERE batch IS NULL');
  db.exec('CREATE INDEX IF NOT EXISTS idx_gallery_batch ON gallery_photo(batch)');
  // 회원 생일 — 'MM-DD' (태어난 해는 받지 않는다). 본인이 ☰ → My profile 에서 적는다
  if (!db.prepare('PRAGMA table_info(member)').all().some(c => c.name === 'birthday')) db.exec('ALTER TABLE member ADD COLUMN birthday TEXT');

  const put = db.prepare('INSERT INTO setting (k, v) VALUES (?, ?) ON CONFLICT(k) DO NOTHING');
  for (const [k, v] of Object.entries(DEFAULTS)) put.run(k, v);

  // 회칙 처음 내용 (비어 있을 때만 — 앱에서 고친 내용을 덮어쓰지 않는다)
  const { KO, MN } = require('./rules-text');
  const putDoc = db.prepare("INSERT INTO doc (key, lang, body) VALUES ('rules', ?, ?) ON CONFLICT(key, lang) DO NOTHING");
  putDoc.run('ko', KO);
  putDoc.run('mn', MN);

  // 조직도 자리 (회칙 제14조) — 사람은 비어 있고 자리만 먼저 만들어 둔다
  const putOfficer = db.prepare('INSERT INTO officer (role, sort) VALUES (?,?) ON CONFLICT(role) DO UPDATE SET sort=excluded.sort');
  OFFICER_ROLES.forEach((r, i) => putOfficer.run(r.role, i));
  // 회칙에서 없어진 자리(예: 총무2)는 비어 있을 때만 지운다 — 사람이 앉아 있으면 남겨 둔다
  const keep = OFFICER_ROLES.map(r => r.role);
  db.prepare(`DELETE FROM officer WHERE role NOT IN (${keep.map(() => '?').join(',')}) AND member_id IS NULL AND person_name IS NULL`).run(...keep);
}

// 회칙 제14조의 직책. slots = 그 자리에 몇 명까지.
const OFFICER_ROLES = [
  { role: 'owner',     group: 'owner',    slots: 1 },
  { role: 'president', group: 'exec',     slots: 1 },
  { role: 'vice1',     group: 'exec',     slots: 1 },
  { role: 'vice2',     group: 'exec',     slots: 1 },
  { role: 'manager1',  group: 'exec',     slots: 1 },   // 총무 1명 (2026-10-23 2명→1명, 키는 앉은 사람 유지 위해 그대로)
  { role: 'match',     group: 'exec',     slots: 1 },
  { role: 'event',     group: 'exec',     slots: 1 },
  { role: 'external',  group: 'exec',     slots: 1 },
  // 디렉터마다 보조 한 명 (2026-11-12 사장님 지시) — 조직도에서 각 디렉터 바로 아래
  { role: 'match_asst',    group: 'exec', slots: 1, under: 'match' },
  { role: 'event_asst',    group: 'exec', slots: 1, under: 'event' },
  { role: 'external_asst', group: 'exec', slots: 1, under: 'external' },
  { role: 'honorary',  group: 'honorary', slots: 1 },
  { role: 'advisor1',  group: 'honorary', slots: 1 },
  { role: 'advisor2',  group: 'honorary', slots: 1 },
  { role: 'advisor3',  group: 'honorary', slots: 1 },
];

// 첫 실행이면 관리자(대표) 한 명을 만든다. 이미 관리자가 있으면 아무것도 하지 않는다.
function ensureFirstAdmin(db, { name, phone, pin } = {}) {
  const has = db.prepare("SELECT COUNT(*) c FROM member WHERE role='admin'").get().c;
  if (has) return null;

  const admin = {
    name: name || process.env.ADMIN_NAME || '대표',
    phone: normalizePhone(phone || process.env.ADMIN_PHONE || '99000000'),
    pin: String(pin || process.env.ADMIN_PIN || '1234'),
  };
  db.prepare(`INSERT INTO member (name, phone, pin_hash, role, title, level, status, joined_at)
              VALUES (?,?,?,'admin','대표','advanced','active',?)`)
    .run(admin.name, admin.phone, hashPin(admin.pin), today());
  return admin;
}

// 오너가 아무도 없으면 가장 먼저 만들어진 관리자를 오너로 삼는다 (부팅 때 한 번).
function ensureOwner(db) {
  const has = db.prepare('SELECT COUNT(*) c FROM member WHERE is_owner=1').get().c;
  if (has) return null;
  const first = db.prepare("SELECT id, name FROM member WHERE role='admin' ORDER BY id LIMIT 1").get();
  if (!first) return null;
  db.prepare('UPDATE member SET is_owner=1 WHERE id=?').run(first.id);
  return first;
}

const hashPin = (pin) => bcrypt.hashSync(String(pin), 10);
const checkPin = (pin, hash) => bcrypt.compareSync(String(pin ?? ''), hash);

// 저장은 숫자만 (0901-2345, +976 9012 3456 … 어떻게 적어도 같은 번호로 모인다)
function normalizePhone(raw) {
  const digits = String(raw ?? '').replace(/\D/g, '');
  return digits.startsWith('976') && digits.length > 8 ? digits.slice(3) : digits;
}
const validPhone = (p) => /^\d{8}$/.test(normalizePhone(p));   // 몽골 번호 8자리
const validPin = (p) => /^\d{4}$/.test(String(p ?? ''));

function getSettings(db) {
  const rows = db.prepare('SELECT k, v FROM setting').all();
  const out = {};
  for (const r of rows) out[r.k] = r.v;
  return {
    club_name: out.club_name || DEFAULTS.club_name,
    monthly_fee: Number(out.monthly_fee || DEFAULTS.monthly_fee),
    joining_fee: Number(out.joining_fee || DEFAULTS.joining_fee),
    currency: out.currency || DEFAULTS.currency,
    // 회비 받는 계좌 — 오너가 비우면 화면에서 계좌 카드가 사라진다 (그래서 ?? 로 빈 값 유지)
    bank_name: out.bank_name ?? DEFAULTS.bank_name,
    bank_account: out.bank_account ?? DEFAULTS.bank_account,
    bank_holder: out.bank_holder ?? DEFAULTS.bank_holder,
    elite_fee: Number(out.elite_fee || DEFAULTS.elite_fee),
  };
}

function setSettings(db, patch) {
  const put = db.prepare('INSERT INTO setting (k, v) VALUES (?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v');
  const tx = db.transaction((p) => {
    for (const [k, v] of Object.entries(p)) if (k in DEFAULTS) put.run(k, String(v));
  });
  tx(patch);
  return getSettings(db);
}

// 가입한 달 월회비 (2026-11-02 사장님 지시, 회칙 제10·11조): 입회비 100,000₮ + 그달 월회비.
// 15일까지 가입하면 그달 월회비 전액, 16일부터 가입하면 반액. 다음 달부터는 모두 전액.
const HALF_FEE_AFTER_DAY = 15;
function monthlyFeeFor(joinedAt, period, monthlyFee) {
  const j = String(joinedAt || '');
  return j.slice(0, 7) === period && Number(j.slice(8, 10)) > HALF_FEE_AFTER_DAY ? Math.round(monthlyFee / 2) : monthlyFee;
}
// 옛 규칙(2026-10까지 가입): 입회비 300,000₮에 그달 월회비가 들어 있어 가입한 달은 월회비 면제.
// 2026-11부터는 가입한 달도 월회비를 낸다(위 monthlyFeeFor).
const LEGACY_JOIN_UNTIL = '2026-10';
// 'm' = member 별칭, 자리표시자 ? 하나 = 그 달(YYYY-MM). 미납자 목록·5일 알림이 같이 쓴다(현황표는 routes/dues.js 에서 같은 규칙).
// 체크했다 푼 월회비 줄이 남아 있어도 면제는 그대로다 (2026-10-23 Miigaa·Ahreumjun 이 미납으로 잘못 뜬 일)
// 늘 월회비를 안 내는 사람 — 코치(선생님)와 총무(조직도 manager1 자리). 오너는 낸다(2026-11-02 사장님 지시).
// 'm' = member 별칭, 자리표시자 없음
const FEE_FREE_SQL = `(m.is_coach = 1 OR EXISTS (SELECT 1 FROM officer o WHERE o.role = 'manager1' AND o.member_id = m.id))`;
// 그 달 월회비를 안 내는 회원 — 위 사람들 + 옛 규칙으로 가입한 달. 자리표시자 ? 하나 = 그 달(YYYY-MM)
const MONTHLY_EXEMPT_SQL = `(${FEE_FREE_SQL} OR EXISTS (SELECT 1 FROM due j WHERE j.member_id = m.id AND j.kind = 'joining' AND j.period = ? AND j.period <= '${LEGACY_JOIN_UNTIL}'))`;

// 조직도에서 앉은 자리 (회장·부회장·총무·이사·명예회장·고문) — 배지용. 'm' = member 별칭.
// 오너 자리는 👑 배지가 따로 있어 뺀다. 두 자리면 조직도 위쪽 것
const OFFICER_ROLE_SQL = `(SELECT o.role FROM officer o WHERE o.member_id = m.id AND o.role <> 'owner' ORDER BY o.sort LIMIT 1)`;

// 생일 'MM-DD' — 2024(윤년)로 맞춰 봐서 02-30 같은 없는 날을 거른다. 빈 값은 '지우기'(null)
function parseBirthday(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return { value: null };
  const ok = /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(s) && new Date(`2024-${s}T00:00:00Z`).getUTCDate() === Number(s.slice(3));
  return ok ? { value: s } : { error: 'bad_birthday' };
}

module.exports = { parseBirthday,
  MONTHLY_EXEMPT_SQL, FEE_FREE_SQL, LEGACY_JOIN_UNTIL, monthlyFeeFor, OFFICER_ROLE_SQL,
  open, migrate, ensureFirstAdmin, ensureOwner, getSettings, setSettings,
  hashPin, checkPin, normalizePhone, validPhone, validPin,
  today, thisMonth, UB,
  LEVELS, EVENT_KINDS, ANSWERS, METHODS, DUE_KINDS, PROGRAMS, DEFAULTS, DB_PATH,
  OFFICER_ROLES,
};
