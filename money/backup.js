// 하와이 헬퍼 회원 명단 DB 매일 백업 (cron 03:40) → ~/backups/money/workout-YYYYMMDD.db, 30일 보관
const fs = require('fs');
const path = require('path');
const file = path.join(__dirname, 'data', 'workout.db');
if (!fs.existsSync(file)) { console.log(new Date().toISOString(), 'no db — skip'); process.exit(0); }
const Database = require('better-sqlite3');
const dir = path.join(require('os').homedir(), 'backups', 'money');
fs.mkdirSync(dir, { recursive: true });
const d = new Date(), stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
const db = new Database(file, { readonly: true });
db.backup(path.join(dir, `workout-${stamp}.db`)).then(() => {
  db.close();
  const cut = Date.now() - 30 * 864e5;
  for (const f of fs.readdirSync(dir)) if (/^workout-\d{8}\.db$/.test(f) && fs.statSync(path.join(dir, f)).mtimeMs < cut) fs.unlinkSync(path.join(dir, f));
  console.log(new Date().toISOString(), 'backup ok', stamp);
}).catch(e => { console.error('backup failed', e); process.exit(1); });
