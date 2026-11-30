// 예전(1판) 추천 목록이 깔린 DB를 2판(매니저 중심)으로 한 번만 고친다
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Database = require('better-sqlite3');

test('1판 → 2판: 바뀐 제목만 고치고, 새 항목 추가, 완료 기록·사용자 항목은 그대로', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'secm-'));
  fs.mkdirSync(path.join(tmp, 'data'));
  const d = new Database(path.join(tmp, 'data', 'ledger.db'));
  d.exec(`CREATE TABLE setting (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE plan (id INTEGER PRIMARY KEY, freq TEXT NOT NULL, wday INTEGER, title TEXT NOT NULL, why TEXT NOT NULL DEFAULT '', how TEXT NOT NULL DEFAULT '', sort INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, ts INTEGER NOT NULL);
  CREATE TABLE done (id INTEGER PRIMARY KEY, plan_id INTEGER NOT NULL, period TEXT NOT NULL, memo TEXT NOT NULL DEFAULT '', ts INTEGER NOT NULL, UNIQUE (plan_id, period));
  INSERT INTO setting VALUES ('seeded','1');
  INSERT INTO plan (id, freq, wday, title, why, how, sort, ts) VALUES (1,'weekly',2,'1:1 면담 한 명 (20~30분)','a','b',1,0),(2,'daily',NULL,'내가 만든 할 일','','',2,0),(3,'monthly',NULL,'모든 직원과 한 번씩 1:1 했는지 확인','','',3,0);
  INSERT INTO done (plan_id, period, ts) VALUES (1,'W2026-11-30',0);`);
  d.close();
  Object.assign(process.env, { DATA_DIR: path.join(tmp, 'data'), STAFF_DB: path.join(tmp, 'none.db'), INITIAL_PIN: '1234' });
  const { db } = require('../server');
  const t = id => db.prepare('SELECT title FROM plan WHERE id=?').get(id).title;
  assert.strictEqual(t(1), '매니저 1:1 면담 한 명 (30분)');
  assert.strictEqual(t(2), '내가 만든 할 일');
  assert.strictEqual(t(3), '매니저들이 팀원 1:1을 다 했는지 확인');
  assert.ok(db.prepare("SELECT 1 FROM plan WHERE title='매니저 점검표 보기 (5분)'").get());
  assert.strictEqual(db.prepare('SELECT COUNT(*) n FROM done WHERE plan_id=1').get().n, 1);
  assert.strictEqual(db.prepare('SELECT COUNT(*) n FROM plan').get().n, 3 + require('../seed').filter(p => p.v2).length);
  assert.strictEqual(db.prepare("SELECT value FROM setting WHERE key='seed_v'").get().value, '2');
});
