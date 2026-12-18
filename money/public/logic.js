// 계산만 하는 함수들 — 화면(app.js)과 테스트(test/logic.test.js)가 같이 쓴다
(function (root, factory) {
  const L = factory();
  if (typeof module === 'object' && module.exports) module.exports = L; else root.WKL = L;
})(typeof self !== 'undefined' ? self : this, function () {
  const pad = n => String(n).padStart(2, '0');
  const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const weekday = d => d.getDay() || 7; // 1=월 … 7=일
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const mondayOf = d => addDays(new Date(d.getFullYear(), d.getMonth(), d.getDate()), 1 - weekday(d));

  function parseReps(r) {
    const m = String(r).match(/^(\d+)(?:-(\d+))?$/);
    if (!m) return { lo: 0, hi: 0 };
    return { lo: +m[1], hi: +(m[2] || m[1]) };
  }

  // 오늘 할 세션. 정해진 요일(map)이 아니면 null(쉬는 날)
  // rotate(A/B 번갈아): 지금까지 이 프로그램으로 끝낸 정규 운동 수로 다음 순서를 정한다
  function sessionKeyFor(prog, logs, date) {
    const today = ymd(date);
    const doneToday = logs.find(l => l.date === today && l.prog === prog.id && !l.extra);
    if (doneToday) return doneToday.key;
    const wd = weekday(date);
    if (prog.rotate) {
      if (!prog.days.includes(wd)) return null;
      const n = logs.filter(l => l.prog === prog.id && !l.extra).length;
      return prog.rotate[n % prog.rotate.length];
    }
    return (prog.map && prog.map[wd]) || null;
  }

  // 이 주에 요일별로 할 세션 (주간 표 표시용)
  function weekPlan(prog) {
    const out = {};
    for (let wd = 1; wd <= 7; wd++) {
      if (prog.rotate) out[wd] = prog.days.includes(wd) ? prog.rotate.join('/') : null;
      else out[wd] = (prog.map && prog.map[wd]) || null;
    }
    return out;
  }

  function weekNo(startYmd, date) {
    if (!startYmd) return 1;
    const days = Math.round((mondayOf(date) - mondayOf(parse(startYmd))) / 864e5);
    return Math.max(1, Math.floor(days / 7) + 1);
  }
  const isDeload = (prog, wk) => !!prog.deload && wk % prog.deload === 0;

  // 이 운동의 가장 최근 기록 (완료한 세트가 하나라도 있는 것)
  function lastOf(exId, logs) {
    for (let i = logs.length - 1; i >= 0; i--) {
      const e = logs[i].items && logs[i].items.find(x => x.ex === exId && x.sets.some(s => s.ok));
      if (e) return { date: logs[i].date, sets: e.sets.filter(s => s.ok) };
    }
    return null;
  }

  // 다음 무게 제안: 지난번 계획 세트를 모두 목표 최대 횟수 이상 했으면 inc만큼 올린다
  function suggest(ex, item, logs) {
    const { lo, hi } = parseReps(item.reps);
    const last = lastOf(item.ex, logs);
    if (!last) return { w: '', r: hi || lo, up: false, last: null };
    const w = Math.max(...last.sets.map(s => +s.w || 0));
    const top = last.sets.filter(s => (+s.w || 0) === w);
    const hit = ex.load === 'kg' && ex.inc && top.length >= item.sets && top.every(s => +s.r >= hi);
    const lastTxt = ex.load === 'kg' ? `${fmtKg(w)}kg × ${top.map(s => s.r).join(', ')}` : last.sets.map(s => s.r).join(', ');
    return { w: ex.load === 'kg' ? (hit ? round(w + ex.inc) : w) : (+w || ''), r: hit ? lo : hi, up: hit, last: lastTxt, lastDate: last.date };
  }
  const round = x => Math.round(x * 100) / 100;
  const fmtKg = w => (Number.isInteger(+w) ? String(+w) : String(round(+w)));

  const e1rm = (w, r) => (w > 0 && r > 0 ? w * (1 + Math.min(r, 12) / 30) : 0); // Epley, 12회 넘으면 의미 없음

  // 운동별 최고 추정 1RM
  function bests(logs) {
    const out = {};
    for (const l of logs) for (const e of l.items || []) for (const s of e.sets) {
      if (!s.ok) continue;
      const v = e1rm(+s.w, +s.r);
      if (v && (!out[e.ex] || v > out[e.ex].v)) out[e.ex] = { v, w: +s.w, r: +s.r, date: l.date };
    }
    return out;
  }

  const volume = log => (log.items || []).reduce((a, e) => a + e.sets.reduce((b, s) => b + (s.ok ? (+s.w || 0) * (+s.r || 0) : 0), 0), 0);

  // 연속 주: 이번 주(진행 중이면 봐줌)부터 거꾸로, 목표 횟수를 채운 주가 몇 주 이어졌나
  function streakWeeks(logs, date, target) {
    const byWeek = {};
    for (const l of logs) { const k = ymd(mondayOf(parse(l.date))); byWeek[k] = (byWeek[k] || 0) + 1; }
    let n = 0, wk = mondayOf(date);
    if ((byWeek[ymd(wk)] || 0) >= target) n++;
    wk = addDays(wk, -7);
    while ((byWeek[ymd(wk)] || 0) >= target) { n++; wk = addDays(wk, -7); }
    return n;
  }

  // 식단 계산 — Mifflin-St Jeor 기초대사량 × 활동계수
  const ACT = { 1.2: '거의 앉아서 지냄', 1.375: '가볍게 활동 (주 1~3회 운동)', 1.55: '보통 (주 3~5회 운동)', 1.725: '많이 (주 6~7회 운동·몸 쓰는 일)' };
  const GOALS = { cut: { name: '체지방 감량', k: 0.8, p: 2.0 }, keep: { name: '체중 유지·건강', k: 1, p: 1.6 }, bulk: { name: '근육 증가', k: 1.1, p: 1.8 } };
  function nutrition({ sex, age, height, weight, act, goal }) {
    if (!(age > 0 && height > 0 && weight > 0)) return null;
    const bmr = 10 * weight + 6.25 * height - 5 * age + (sex === 'f' ? -161 : 5);
    const tdee = bmr * (+act || 1.55);
    const g = GOALS[goal] || GOALS.keep;
    const kcal = Math.round(Math.max(tdee * g.k, bmr) / 10) * 10;
    const p = Math.round(weight * g.p);
    const f = Math.round((kcal * 0.25) / 9);
    const c = Math.max(0, Math.round((kcal - p * 4 - f * 9) / 4));
    return { bmr: Math.round(bmr), tdee: Math.round(tdee), kcal, p, f, c, water: Math.round(weight * 33 / 100) / 10 };
  }

  return { ymd, parse, weekday, addDays, mondayOf, parseReps, sessionKeyFor, weekPlan, weekNo, isDeload, lastOf, suggest, fmtKg, e1rm, bests, volume, streakWeeks, nutrition, ACT, GOALS };
});
