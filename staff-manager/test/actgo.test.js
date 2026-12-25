const test = require('node:test');
const assert = require('node:assert');
const Database = require('better-sqlite3');
const vm = require('vm');
const fs = require('fs');
const path = require('path');
const { loadApp } = require('./apphost');

// 2026-12-25 대표: KPI 를 올렸다는 팝업에서 「보기」를 누르면 그 KPI 로 바로
test('서버: 주간·월간 KPI 소식에 사업장·주(달)와 알림 링크가 붙는다', async () => {
  const express = require('express'), jwt = require('jsonwebtoken');
  const db = new Database(':memory:');
  db.exec(`CREATE TABLE report_users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, pin_hash TEXT NOT NULL, is_active INTEGER DEFAULT 1)`);
  const links = [];
  const app = express(); app.use(express.json()); app.use(require('cookie-parser')());
  app.use('/r', require('../report-simple')(db, { secret: 's', bossPw: 'b', today: () => '2026-12-25', notify: async (id, text, title, o) => { links.push((o || {}).link); } }));
  const id = db.prepare("INSERT INTO report_users (name, pin_hash, role, job) VALUES ('구엔','x','staff','피트-매니저')").run().lastInsertRowid;
  const server = app.listen(0), base = `http://127.0.0.1:${server.address().port}/r`;
  const call = (m, q, p, b) => fetch(base + q, { method: m, headers: { 'Content-Type': 'application/json', cookie: 'report_sess=' + jwt.sign(p, 's') }, body: b ? JSON.stringify(b) : undefined });
  const G = { staff_id: id, name: '구엔', isBoss: false };
  try {
    assert.strictEqual((await call('PUT', '/weekly', G, { week: '2026-12-21', tasks: [{ t: '이벤트' }], kpis: { sales: { target: 100 } } })).status, 200);
    assert.strictEqual((await call('PUT', '/kpi-month', G, { site: '피트니스', month: '2026-12', items: [{ key: 'sales', target: 1000 }] })).status, 200);
    await new Promise(r => setTimeout(r, 50));
    const j = await (await call('GET', '/activity?after=0', { isBoss: true, staff_id: 6 })).json();
    assert.deepStrictEqual(j.items.map(x => x.go), [{ p: 'kpi', ref: '2026-12-21', x: '피트니스' }, { p: 'mkpi', ref: '2026-12', x: '피트니스' }]);
    assert.ok(links.includes('go:kpi:2026-12-21:피트니스') && links.includes('go:mkpi:2026-12:피트니스'), JSON.stringify(links));
  } finally { server.close(); }
});

test('화면: 한 가지 소식이면 「보기」가 그 화면으로, 섞이면 업데이트 목록으로', () => {
  const ctx = loadApp();
  for (const f of ['popup.js', 'home.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '../public', f), 'utf8'), ctx, { filename: f });
  vm.runInContext(`state.isBoss = true; render = () => {};
    var see = {}, box = { style: {}, querySelector: s => s === '.apSee' ? see : {}, querySelectorAll: () => [] };
    document.getElementById = () => box;
    var m = kst(0).slice(0, 7), K = { id: 1, at: kst(0) + ' 16:35:14', staff_id: 54, name: '미가', kind: 'month', label: '월간KPI', go: { p: 'mkpi', ref: m, x: '센터' } };
    apQueue = [K]; apShow(); see.onclick();`, ctx);
  assert.deepStrictEqual(JSON.parse(vm.runInContext('JSON.stringify([state.period, state.mkOffset, state.mkSite, state.fromHome])', ctx)), ['mkpi', 0, '센터', true]);
  vm.runInContext(`apQueue = [K, { id: 2, at: kst(0) + ' 16:36:00', staff_id: 55, name: '구엔', kind: 'item', detail: '정리' }]; apShow(); see.onclick();`, ctx);
  assert.strictEqual(vm.runInContext('state.period', ctx), 'home');
});
