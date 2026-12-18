const test = require('node:test');
const assert = require('node:assert');
const vm = require('node:vm');
const fs = require('fs');
const path = require('path');
const L = require('../public/logic');
const ctx = { window: {} }; vm.createContext(ctx);
for (const f of ['data.js', 'i18n/ko.js', 'i18n/mn.js', 'i18n/en.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '../public', f), 'utf8'), ctx);
const { EX, PROGRAMS, recommend, FOODS, LANGS } = ctx.window.WK;
const WKT = ctx.window.WKT;
const F = require('../public/figures');
const D = s => L.parse(s);

test('모든 프로그램의 운동이 운동 사전에 있고, 요일·세션이 맞는다', () => {
  for (const p of PROGRAMS) {
    for (const [k, s] of Object.entries(p.sessions)) {
      assert.ok(s.min, `${p.id}.${k}`);
      for (const it of s.items) {
        assert.ok(EX[it.ex], `${p.id}.${k}: ${it.ex}`);
        const r = L.parseReps(it.reps); assert.ok(r.lo > 0 && r.hi >= r.lo, `${p.id}.${k}.${it.ex} reps`);
      }
    }
    if (p.rotate) p.rotate.forEach(k => assert.ok(p.sessions[k]));
    else { assert.strictEqual(JSON.stringify(Object.keys(p.map).map(Number).sort()), JSON.stringify(p.days.slice().sort())); Object.values(p.map).forEach(k => assert.ok(p.sessions[k], `${p.id} map ${k}`)); }
  }
  for (const [id, e] of Object.entries(EX)) for (const a of e.alt) assert.ok(EX[a], `${id} alt ${a}`);
});

test('세 언어 모두 같은 키, 모든 운동·프로그램·세션·메모에 글이 있다', () => {
  const shape = (v, at) => {
    if (typeof v === 'function') return `fn${v.length}`;
    if (Array.isArray(v)) return `[${v.map((x, i) => shape(x, `${at}.${i}`)).join(',')}]`;
    if (v && typeof v === 'object') return `{${Object.keys(v).sort().map(k => `${k}:${shape(v[k], `${at}.${k}`)}`).join(',')}}`;
    return typeof v;
  };
  for (const l of LANGS) {
    const t = WKT[l];
    assert.ok(t, l);
    assert.strictEqual(shape(t), shape(WKT.ko), `${l} 모양이 한국어와 다름`);
    for (const id of Object.keys(EX)) assert.ok(t.ex[id] && t.ex[id].name && t.ex[id].cues.length, `${l} ex ${id}`);
    for (const p of PROGRAMS) {
      for (const [k, s] of Object.entries(p.sessions)) {
        assert.ok(t.programs[p.id].sessions[k].name && t.programs[p.id].sessions[k].tag, `${l} ${p.id}.${k}`);
        for (const it of s.items) if (it.note) assert.ok(t.programs[p.id].notes[`${k}.${it.ex}`], `${l} note ${p.id}.${k}.${it.ex}`);
      }
    }
    assert.strictEqual(t.foods.length, FOODS.length, `${l} foods`);
    for (const m of Object.keys(t.muscles)) assert.ok(t.muscles[m]);
    assert.ok(t.date(new Date(2026, 11, 18)).includes('18'));
  }
});

test('모든 운동에 동작 그림이 있다', () => {
  for (const id of Object.keys(EX)) {
    const svg = F.svg(id);
    assert.ok(svg.startsWith('<svg') && svg.includes('<animate'), id);
    assert.ok(!/NaN|undefined/.test(svg), `${id} 좌표 오류`);
  }
});

test('레벨 진단 추천', () => {
  assert.strictEqual(recommend(null), 'start');
  assert.strictEqual(recommend({ exp: 0, days: 5, goal: 'muscle' }), 'start');
  assert.strictEqual(recommend({ exp: 1, days: 3, goal: 'muscle' }), 'fb');
  assert.strictEqual(recommend({ exp: 2, days: 3, goal: 'muscle' }), 'fb');
  assert.strictEqual(recommend({ exp: 2, days: 4, goal: 'health' }), 'ul');
  assert.strictEqual(recommend({ exp: 3, days: 5, goal: 'muscle' }), 'ppl');
  assert.strictEqual(recommend({ exp: 3, days: 3, goal: 'cut' }), 'cut');
});

test('오늘 할 세션: 요일 고정 / A·B 번갈아 / 이미 한 날', () => {
  const ul = PROGRAMS.find(p => p.id === 'ul'), fb = PROGRAMS.find(p => p.id === 'fb');
  assert.strictEqual(L.sessionKeyFor(ul, [], D('2026-12-14')), 'U1'); // 월
  assert.strictEqual(L.sessionKeyFor(ul, [], D('2026-12-16')), null);  // 수 = 휴식
  assert.strictEqual(L.sessionKeyFor(fb, [], D('2026-12-14')), 'A');
  const logs = [{ date: '2026-12-14', prog: 'fb', key: 'A', items: [] }];
  assert.strictEqual(L.sessionKeyFor(fb, logs, D('2026-12-14')), 'A'); // 오늘 이미 함
  assert.strictEqual(L.sessionKeyFor(fb, logs, D('2026-12-16')), 'B');
  assert.strictEqual(L.sessionKeyFor(fb, logs, D('2026-12-15')), null);
});

test('주차·디로드', () => {
  assert.strictEqual(L.weekNo('2026-12-14', D('2026-12-20')), 1);
  assert.strictEqual(L.weekNo('2026-12-14', D('2026-12-21')), 2);
  assert.strictEqual(L.weekNo('2026-12-14', D('2027-01-11')), 5);
  assert.ok(L.isDeload({ deload: 5 }, 5));
  assert.ok(!L.isDeload({}, 5));
});

test('무게 올리기 제안', () => {
  const item = { ex: 'squat', sets: 3, reps: '6-8' };
  const log = sets => [{ date: '2026-12-14', items: [{ ex: 'squat', sets }] }];
  const all8 = log([{ w: 60, r: 8, ok: true }, { w: 60, r: 8, ok: true }, { w: 60, r: 8, ok: true }]);
  assert.deepStrictEqual([L.suggest(EX.squat, item, all8).w, L.suggest(EX.squat, item, all8).up], [65, true]);
  const miss = log([{ w: 60, r: 8, ok: true }, { w: 60, r: 7, ok: true }, { w: 60, r: 6, ok: true }]);
  assert.deepStrictEqual([L.suggest(EX.squat, item, miss).w, L.suggest(EX.squat, item, miss).up], [60, false]);
  assert.strictEqual(L.suggest(EX.squat, item, []).w, '');
  const b = L.bests(all8); assert.strictEqual(Math.round(b.squat.v), 76);
});

test('식단 계산 (Mifflin-St Jeor)', () => {
  const r = L.nutrition({ sex: 'm', age: 30, height: 175, weight: 75, act: 1.55, goal: 'cut' });
  assert.strictEqual(r.bmr, 1699); // 750 + 1093.75 - 150 + 5
  assert.strictEqual(r.kcal, Math.round(1698.75 * 1.55 * 0.8 / 10) * 10);
  assert.strictEqual(r.p, 150);
  assert.strictEqual(L.nutrition({ sex: 'f', age: 0, height: 160, weight: 55 }), null);
});

test('연속 주', () => {
  const logs = ['2026-12-01', '2026-12-03', '2026-12-05', '2026-12-08', '2026-12-10', '2026-12-12', '2026-12-15'].map(date => ({ date }));
  assert.strictEqual(L.streakWeeks(logs, D('2026-12-16'), 3), 2); // 이번 주는 진행 중(1회)이라 봐줌
});
