// 예전 '나의 비서' DB 백업용 (cron 03:40). 지금 앱은 서버 DB를 쓰지 않으므로 DB가 없으면 조용히 건너뛴다.
const fs = require('fs');
const path = require('path');
const file = path.join(__dirname, 'data', 'ledger.db');
if (!fs.existsSync(file)) { console.log(new Date().toISOString(), 'no db — skip'); process.exit(0); }
const Database = require('better-sqlite3');
const dir = path.join(require('os').homedir(), 'backups', 'money');
fs.mkdirSync(dir, { recursive: true });
const d = new Date(), stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
const db = new Database(file, { readonly: true });
db.backup(path.join(dir, `ledger-${stamp}.db`)).then(() => { db.close(); console.log(new Date().toISOString(), 'backup ok', stamp); })
  .catch(e => { console.error('backup failed', e); process.exit(1); });
