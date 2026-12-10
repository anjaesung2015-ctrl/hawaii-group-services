// 하루 한 번 업무보고 DB(staff.db)와 인증 사진을 백업한다.
//   DB    → ~/backups/staff-manager/staff-YYYYMMDD-HHMMSS.db (SQLite 온라인 백업 — 서버를 끄지 않아도 안전), 30일 보관
//   사진  → ~/backups/staff-manager/photos/ 에 새 사진만 복사 (사진은 바뀌지 않으므로 한 벌만, 앱에서 지워도 백업엔 남김)
// 실행: node backup.js
// cron: 50 3 * * * cd ~/.openclaw/workspace/staff-manager && /usr/bin/node backup.js >> backup.log 2>&1
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

const ROOT = __dirname;
const SRC = process.env.DB_PATH || path.join(ROOT, 'staff.db');
const OUT = process.env.BACKUP_DIR || path.join(process.env.HOME || ROOT, 'backups', 'staff-manager');
const PHOTOS = path.join(ROOT, 'photos');
const KEEP_DAYS = 30;

function stamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

// 새 사진만 복사 (폴더 구조 그대로). 복사한 개수를 돌려준다.
function mirrorPhotos(src, dst) {
  if (!fs.existsSync(src)) return 0;
  fs.mkdirSync(dst, { recursive: true });
  let n = 0;
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name), t = path.join(dst, e.name);
    if (e.isDirectory()) n += mirrorPhotos(s, t);
    else if (e.isFile() && !fs.existsSync(t)) { fs.copyFileSync(s, t); n += 1; }
  }
  return n;
}

async function main() {
  if (!fs.existsSync(SRC)) throw new Error(`원본이 없습니다: ${SRC}`);
  fs.mkdirSync(OUT, { recursive: true });
  const dest = path.join(OUT, `staff-${stamp()}.db`);

  const db = new Database(SRC, { readonly: true });
  await db.backup(dest);
  db.close();

  // 백업본이 제대로 열리는지 확인 — 깨졌으면 지우고 실패로 끝낸다
  const chk = new Database(dest);
  chk.pragma('journal_mode = DELETE');   // 백업본은 파일 하나로 (옆에 -wal/-shm 안 남게)
  const ok = chk.pragma('quick_check', { simple: true });
  const items = chk.prepare('SELECT COUNT(*) AS n FROM report_items').get().n;
  chk.close();
  if (ok !== 'ok') { fs.rmSync(dest, { force: true }); throw new Error(`백업본 검사 실패: ${ok}`); }

  const copied = mirrorPhotos(PHOTOS, path.join(OUT, 'photos'));

  // 30일 지난 DB 백업 정리 (사진 폴더는 그대로 둔다)
  const cutoff = Date.now() - KEEP_DAYS * 86400 * 1000;
  let pruned = 0;
  for (const f of fs.readdirSync(OUT)) {
    if (!/^staff-\d{8}-\d{6}\.db$/.test(f)) continue;
    const p = path.join(OUT, f);
    if (fs.statSync(p).mtimeMs < cutoff) { fs.rmSync(p, { force: true }); pruned += 1; }
  }
  console.log(`[backup] ${new Date().toISOString()} -> ${dest} (${fs.statSync(dest).size} bytes, 할 일 ${items}건), 새 사진 ${copied}장, 정리 ${pruned}개`);
}

main().catch((e) => { console.error(`[backup] ${new Date().toISOString()} 실패:`, e.message); process.exit(1); });
