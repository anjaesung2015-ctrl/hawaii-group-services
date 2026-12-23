'use strict';
// 매일 자동 백업 (crontab). DB를 안전하게 복사하고, 열어 보고, 30일 지난 것은 지운다.
const fs = require('fs'), path = require('path'), os = require('os');
const Database = require('better-sqlite3');
const DIR = process.env.LESSON_BACKUP_DIR || path.join(os.homedir(), 'backups', 'lesson-attendance');
const KEEP = 30;
(async () => {
  fs.mkdirSync(DIR, { recursive: true, mode: 0o700 });
  const day = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ulaanbaatar' });
  const out = path.join(DIR, `lesson-${day}.db`), tmp = out + '.tmp';
  const src = new Database(process.env.CENTER_DB || path.join(__dirname, 'center.db'), { readonly: true });
  await src.backup(tmp);
  const b = new Database(tmp);
  b.pragma('journal_mode = DELETE');   // 파일 하나로 완결되게
  if (b.pragma('integrity_check', { simple: true }) !== 'ok') throw new Error('integrity check failed');
  const n = b.prepare('SELECT COUNT(*) c FROM lesson_students').get().c;
  b.close(); src.close();
  fs.chmodSync(tmp, 0o600);
  fs.renameSync(tmp, out);
  const old = fs.readdirSync(DIR).filter((f) => /^lesson-\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort().slice(0, -KEEP);
  for (const f of old) fs.unlinkSync(path.join(DIR, f));
  console.log(`${new Date().toISOString()} ok ${out} students=${n}`);
})().catch((e) => { console.error(new Date().toISOString(), 'BACKUP FAILED', e); process.exit(1); });
