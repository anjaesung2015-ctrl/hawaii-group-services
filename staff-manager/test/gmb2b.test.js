const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const cookieParser = require('cookie-parser');
const Database = require('better-sqlite3');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const createReportRoutes = require('../report-simple');
const { ROLES } = require('../mgrscore');

// 총괄 매니저 KPI 점수 — B2B 목표 달성률 (2026-12-10)
test('총괄 매니저 B2B: 가중치 10, 합계 100', () => {
  const k = ROLES.gm.kpis.find(x => x.key === 'g_b2b');
  assert.deepStrictEqual([k.w, k.unit, k.target, k.auto], [10, '%', 100, 'g_b2b']);
  assert.strictEqual(ROLES.gm.kpis.reduce((a, x) => a + x.w, 0), 100);
});

test('총괄 매니저 B2B: 두 사업장 B2B KPI 달성률 평균(각 최대 120%, 실적 없으면 0%, 목표 없는 것 제외)', async () => {
  const db = new Database(':memory:');
  db.exec(`CREATE TABLE report_users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, pin_hash TEXT NOT NULL, is_active INTEGER DEFAULT 1)`);
  db.prepare("INSERT INTO report_users (name, pin_hash) VALUES ('구엔', ?)").run(bcrypt.hashSync('x', 4));
  const app = express();
  app.use(express.json()); app.use(cookieParser());
  app.use('/api/report', createReportRoutes(db, { secret: 's', bossPw: 'b', today: () => '2026-12-20', notify: async () => true }));
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api/report`;
  const B = 'report_sess=' + jwt.sign({ isBoss: true }, 's');
  const gb = async () => (await (await fetch(base + '/mscore?month=2026-12', { headers: { cookie: B } })).json()).cards.find(c => c.role === 'gm').items.find(i => i.key === 'g_b2b');
  try {
    assert.strictEqual((await gb()).actual, null);   // 연결된 KPI가 없으면 빈칸
    const f = db.prepare("INSERT INTO report_daily_field (site, name, unit, kind, by_boss) VALUES (?,?,?,?,1)");
    const k = db.prepare("INSERT INTO report_kpi_custom (site, name, unit, target, by_boss, dfield) VALUES (?,?,?,?,1,?)");
    const f1 = f.run('피트니스', '연락', '곳', 'num').lastInsertRowid; k.run('피트니스', '연락', '곳', 10, f1);    // 15/10 → 120% (상한)
    const f2 = f.run('피트니스', '계약', '곳', 'num').lastInsertRowid; k.run('피트니스', '계약', '곳', 4, f2);     // 1/4 → 25%
    const f3 = f.run('센터', '대회 팀', '팀', 'num').lastInsertRowid; k.run('센터', '대회 팀', '팀', 8, f3);       // 없음 → 0%
    const f4 = f.run('센터', '후원', '곳', 'num').lastInsertRowid; k.run('센터', '후원', '곳', null, f4);          // 목표 없음 → 제외
    db.prepare("INSERT INTO report_daily (site, rdate, custom) VALUES (?,?,?)").run('피트니스', '2026-12-02', JSON.stringify({ ['f' + f1]: 15, ['f' + f2]: 1 }));
    db.prepare("INSERT INTO report_daily (site, rdate, custom) VALUES (?,?,?)").run('센터', '2026-12-02', JSON.stringify({ ['f' + f4]: 3 }));
    const it = await gb();
    assert.strictEqual(it.actual, 48.3);   // (120 + 25 + 0) / 3
    assert.strictEqual(String(it.auto_note), '3');
  } finally { server.close(); }
});
