const test = require('node:test');
const assert = require('node:assert');
const vm = require('vm');
const fs = require('fs');
const path = require('path');
const { isLatMn, toCyr, LAT_MN } = require('../latmn');
const { loadApp } = require('./apphost');

test('영어 글자 몽골어만 알아보고 영어·한국어·키릴은 그대로', () => {
  for (const s of ['Bumbug tsewerleh', 'Zaalnii bulan tohoi tsewerleh', 'Zaal tsewerleh', 'Talbai tsewerlesen']) assert.ok(isLatMn(s), s);
  for (const s of ['Tennis event', 'Game day', 'Sport center', 'Party house', 'New person lesson', 'Coffee shop season', 'Бөмбөг', '공 청소 zaal', '2026-12-25', 'B2B KPI']) assert.ok(!isLatMn(s), s);
  assert.strictEqual(toCyr('Bumbug tsewerleh'), 'бөмбөг цэвэрлэх');
  assert.ok(fs.readFileSync(path.join(__dirname, '../public/tr.js'), 'utf8').includes(String(LAT_MN)), '화면(tr.js) 규칙이 서버와 같아야 한다');
});

test('번역 API: 영어 글자 몽골어는 키릴로 바꿔 번역기에 보낸다', async () => {
  const express = require('express'), jwt = require('jsonwebtoken'), Database = require('better-sqlite3');
  const db = new Database(':memory:'), asked = [];
  db.exec(`CREATE TABLE report_users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, pin_hash TEXT NOT NULL, is_active INTEGER DEFAULT 1)`);
  const app = express(); app.use(express.json()); app.use(require('cookie-parser')());
  app.use('/r', require('../report-simple')(db, { secret: 's', bossPw: 'b', translate: async s => { asked.push(s); return '공 닦기'; }, notify: async () => {} }));
  const server = app.listen(0);
  try {
    const r = await fetch(`http://127.0.0.1:${server.address().port}/r/tr`, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie: 'report_sess=' + jwt.sign({ isBoss: true, staff_id: 6 }, 's') }, body: JSON.stringify({ texts: ['Bumbug tsewerleh', 'Tennis event'], to: 'ko' }) });
    assert.deepStrictEqual((await r.json()).out, { 'Bumbug tsewerleh': '공 닦기' });
    assert.deepStrictEqual(asked, ['бөмбөг цэвэрлэх']);
  } finally { server.close(); }
});

test('중간에 끊긴 번역은 다시 물어보고 저장하지 않는다', async () => {
  const express = require('express'), jwt = require('jsonwebtoken'), Database = require('better-sqlite3');
  const db = new Database(':memory:'); let n = 0;
  db.exec(`CREATE TABLE report_users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, pin_hash TEXT NOT NULL, is_active INTEGER DEFAULT 1)`);
  const app = express(); app.use(express.json()); app.use(require('cookie-parser')());
  app.use('/r', require('../report-simple')(db, { secret: 's', bossPw: 'b', translate: async () => ++n < 3 ? '1월부터 "이' : '1월부터 "이달의 직원"을 뽑습니다', notify: async () => {} }));
  const server = app.listen(0), src = '1-р сараас "Сарын шилдэг ажилтан" шалгаруулна';
  const go = async () => (await (await fetch(`http://127.0.0.1:${server.address().port}/r/tr`, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie: 'report_sess=' + jwt.sign({ isBoss: true, staff_id: 6 }, 's') }, body: JSON.stringify({ texts: [src], to: 'ko' }) })).json()).out[src];
  try {
    assert.strictEqual(await go(), undefined);
    assert.strictEqual(await go(), '1월부터 "이달의 직원"을 뽑습니다');
    db.prepare('UPDATE report_tr SET out=? WHERE src=?').run('1월부터 "이', src);   // 예전에 끊긴 채 저장된 것
    assert.strictEqual(await go(), '1월부터 "이달의 직원"을 뽑습니다');
    assert.strictEqual(n, 4);
  } finally { server.close(); }
});

test('두 언어 제목은 화면 언어 쪽만', () => {
  const ctx = loadApp();
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../public/popup.js'), 'utf8'), ctx);
  const pick = s => vm.runInContext(`apPick(${JSON.stringify(s)})`, ctx);
  assert.strictEqual(pick('오늘 매니저 지시 12/25 / Өнөөдрийн ажил'), '오늘 매니저 지시 12/25');
  assert.strictEqual(pick('✎ B2B KPI засах / KPI B2B 전부 수정 (12/20)'), 'KPI B2B 전부 수정 (12/20)');
  assert.strictEqual(pick('Сайн байна уу'), 'Сайн байна уу');
  vm.runInContext("LANG = 'mn'", ctx);
  assert.strictEqual(pick('오늘 매니저 지시 12/25 / Өнөөдрийн ажил'), 'Өнөөдрийн ажил');
});
