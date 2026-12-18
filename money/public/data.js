// 운동 구조(숫자) — 세트·횟수·요일·무게 증가량. 글은 언어별 파일(i18n/ko.js, mn.js, en.js)에 있다.
// 프로그램 구성은 널리 검증된 방식(전신 주3회 선형 증량, 상/하체 4분할, 밀기/당기기/하체 6일, 감량용 근력+유산소)을 바탕으로 했다.
// 요일: 1=월 … 7=일
window.WK = (() => {
  // m: 부위 · load: kg(무게·횟수) | bw(맨몸, 무게 추가 가능) | time(초) | cardio(분)
  // inc: 모든 세트를 목표 최대 횟수로 성공하면 다음에 올릴 무게(kg) · rest: 쉬는 시간(초) · c: 복합 운동
  const EX = {
    squat: { m: 'legs', load: 'kg', inc: 5, rest: 150, c: 1, alt: ['goblet', 'legpress'] },
    goblet: { m: 'legs', load: 'kg', inc: 2, rest: 90, c: 1, alt: ['squat', 'legpress'] },
    legpress: { m: 'legs', load: 'kg', inc: 10, rest: 90, c: 1, alt: ['goblet', 'squat'] },
    rdl: { m: 'legs', load: 'kg', inc: 5, rest: 120, c: 1, alt: ['deadlift', 'hipthrust'] },
    deadlift: { m: 'legs', load: 'kg', inc: 5, rest: 180, c: 1, alt: ['rdl', 'hipthrust'] },
    lunge: { m: 'legs', load: 'kg', inc: 2, rest: 90, c: 1, alt: ['bss', 'goblet'] },
    bss: { m: 'legs', load: 'kg', inc: 2, rest: 90, c: 1, alt: ['lunge', 'legpress'] },
    hipthrust: { m: 'legs', load: 'kg', inc: 5, rest: 90, c: 1, alt: ['rdl'] },
    legcurl: { m: 'legs', load: 'kg', inc: 5, rest: 60, alt: ['rdl'] },
    legext: { m: 'legs', load: 'kg', inc: 5, rest: 60, alt: ['legpress'] },
    calf: { m: 'legs', load: 'kg', inc: 5, rest: 60, alt: [] },
    bench: { m: 'chest', load: 'kg', inc: 2.5, rest: 150, c: 1, alt: ['dbbench', 'pushup'] },
    dbbench: { m: 'chest', load: 'kg', inc: 2, rest: 90, c: 1, alt: ['bench', 'pushup'] },
    incline: { m: 'chest', load: 'kg', inc: 2, rest: 90, c: 1, alt: ['dbbench', 'bench'] },
    pushup: { m: 'chest', load: 'bw', rest: 60, c: 1, alt: ['dbbench'] },
    dips: { m: 'chest', load: 'bw', rest: 90, c: 1, alt: ['pushup', 'triceps'] },
    ohp: { m: 'shoulders', load: 'kg', inc: 2.5, rest: 120, c: 1, alt: ['dbohp'] },
    dbohp: { m: 'shoulders', load: 'kg', inc: 2, rest: 90, c: 1, alt: ['ohp'] },
    lateral: { m: 'shoulders', load: 'kg', inc: 1, rest: 60, alt: [] },
    facepull: { m: 'shoulders', load: 'kg', inc: 2.5, rest: 60, alt: [] },
    row: { m: 'back', load: 'kg', inc: 2.5, rest: 120, c: 1, alt: ['dbrow', 'cablerow'] },
    dbrow: { m: 'back', load: 'kg', inc: 2, rest: 60, c: 1, alt: ['row', 'cablerow'] },
    cablerow: { m: 'back', load: 'kg', inc: 5, rest: 90, c: 1, alt: ['row', 'dbrow'] },
    latpull: { m: 'back', load: 'kg', inc: 5, rest: 90, c: 1, alt: ['pullup'] },
    pullup: { m: 'back', load: 'bw', rest: 120, c: 1, alt: ['latpull'] },
    curl: { m: 'arms', load: 'kg', inc: 1, rest: 60, alt: [] },
    triceps: { m: 'arms', load: 'kg', inc: 2.5, rest: 60, alt: ['dips'] },
    plank: { m: 'core', load: 'time', rest: 45, alt: ['deadbug'] },
    deadbug: { m: 'core', load: 'bw', rest: 45, alt: ['plank'] },
    hlr: { m: 'core', load: 'bw', rest: 60, alt: ['deadbug'] },
    zone2: { m: 'cardio', load: 'cardio', rest: 0, alt: ['interval'] },
    interval: { m: 'cardio', load: 'cardio', rest: 0, alt: ['zone2'] },
    // 2026-12-19 「운동 가이드」에서 흡수
    chestpress: { m: 'chest', load: 'kg', inc: 5, rest: 90, c: 1, alt: ['dbbench', 'pushup'] },
    kb: { m: 'legs', load: 'kg', inc: 4, rest: 60, c: 1, alt: ['rdl', 'hipthrust'] },
    // 2026-12-19 운동 33개 추가 (사장님: "각 부위당 최대 많이, 50개 이상")
    dbfly: { m: 'chest', load: 'kg', inc: 1, rest: 60, alt: ['cablefly', 'pecdeck'] },
    cablefly: { m: 'chest', load: 'kg', inc: 2.5, rest: 60, alt: ['dbfly', 'pecdeck'] },
    pecdeck: { m: 'chest', load: 'kg', inc: 5, rest: 60, alt: ['dbfly', 'cablefly'] },
    inclpush: { m: 'chest', load: 'bw', rest: 60, c: 1, alt: ['pushup', 'chestpress'] },
    chinup: { m: 'back', load: 'bw', rest: 120, c: 1, alt: ['pullup', 'latpull'] },
    sapull: { m: 'back', load: 'kg', inc: 2.5, rest: 60, alt: ['latpull'] },
    invrow: { m: 'back', load: 'bw', rest: 60, c: 1, alt: ['cablerow', 'dbrow'] },
    backext: { m: 'back', load: 'bw', rest: 60, alt: ['rdl', 'hipthrust'] },
    shrug: { m: 'back', load: 'kg', inc: 2, rest: 60, alt: [] },
    arnold: { m: 'shoulders', load: 'kg', inc: 2, rest: 90, c: 1, alt: ['dbohp'] },
    reardelt: { m: 'shoulders', load: 'kg', inc: 1, rest: 60, alt: ['facepull'] },
    frontraise: { m: 'shoulders', load: 'kg', inc: 1, rest: 60, alt: ['dbohp'] },
    cablelat: { m: 'shoulders', load: 'kg', inc: 1, rest: 60, alt: ['lateral'] },
    hammer: { m: 'arms', load: 'kg', inc: 1, rest: 60, alt: ['curl'] },
    preacher: { m: 'arms', load: 'kg', inc: 1, rest: 60, alt: ['curl', 'cablecurl'] },
    cablecurl: { m: 'arms', load: 'kg', inc: 2.5, rest: 60, alt: ['curl'] },
    skull: { m: 'arms', load: 'kg', inc: 1, rest: 60, alt: ['triceps', 'ohtri'] },
    ohtri: { m: 'arms', load: 'kg', inc: 1, rest: 60, alt: ['triceps', 'skull'] },
    cgbench: { m: 'arms', load: 'kg', inc: 2.5, rest: 90, c: 1, alt: ['dips', 'triceps'] },
    frontsq: { m: 'legs', load: 'kg', inc: 2.5, rest: 150, c: 1, alt: ['goblet', 'squat'] },
    stepup: { m: 'legs', load: 'kg', inc: 2, rest: 60, c: 1, alt: ['lunge', 'bss'] },
    sumodl: { m: 'legs', load: 'kg', inc: 5, rest: 150, c: 1, alt: ['deadlift', 'goblet'] },
    hipabd: { m: 'legs', load: 'kg', inc: 5, rest: 60, alt: ['hipthrust'] },
    hack: { m: 'legs', load: 'kg', inc: 10, rest: 120, c: 1, alt: ['legpress', 'squat'] },
    sideplank: { m: 'core', load: 'time', rest: 45, alt: ['plank'] },
    crunch: { m: 'core', load: 'bw', rest: 45, alt: ['deadbug'] },
    pallof: { m: 'core', load: 'kg', inc: 2.5, rest: 45, alt: ['plank', 'deadbug'] },
    abwheel: { m: 'core', load: 'bw', rest: 60, alt: ['plank'] },
    mtclimb: { m: 'core', load: 'time', rest: 45, alt: ['plank'] },
    stair: { m: 'cardio', load: 'cardio', rest: 0, alt: ['zone2'] },
    rope: { m: 'cardio', load: 'cardio', rest: 0, alt: ['interval'] },
    burpee: { m: 'cardio', load: 'bw', rest: 60, c: 1, alt: ['mtclimb'] },
    cycle: { m: 'cardio', load: 'cardio', rest: 0, alt: ['zone2', 'interval'] },
  };
  const MUSCLES = ['legs', 'chest', 'back', 'shoulders', 'arms', 'core', 'cardio'];
  const it = (ex, sets, reps, more = {}) => ({ ex, sets, reps, ...more });

  // note: true → 글 파일의 programs[id].notes[세션.운동]에 설명이 있음
  const PROGRAMS = [
    { id: 'start', cat: 'start', days: [1, 3, 5], weeks: 4, map: { 1: 'A', 3: 'A', 5: 'A' },
      sessions: { A: { min: 45, items: [ it('goblet', 3, '10-12'), it('pushup', 3, '6-12', { note: 1 }), it('latpull', 3, '10-12'),
        it('hipthrust', 2, '10-12', { note: 1 }), it('plank', 3, '20-30'), it('zone2', 1, '10-15') ] } } },
    { id: 'fb', cat: 'beg', days: [1, 3, 5], weeks: 12, rotate: ['A', 'B'],
      sessions: {
        A: { min: 60, items: [ it('squat', 3, '6-8'), it('bench', 3, '6-8'), it('row', 3, '8-10'), it('lateral', 2, '12-15'), it('plank', 3, '30-45') ] },
        B: { min: 60, items: [ it('rdl', 3, '8-10'), it('ohp', 3, '6-8'), it('latpull', 3, '8-10'), it('lunge', 2, '10'), it('deadbug', 3, '8') ] } } },
    { id: 'ul', cat: 'int', days: [1, 2, 4, 5], weeks: 12, deload: 5, map: { 1: 'U1', 2: 'L1', 4: 'U2', 5: 'L2' },
      sessions: {
        U1: { min: 70, items: [ it('bench', 4, '4-6', { rpe: 8 }), it('row', 4, '6-8'), it('ohp', 3, '6-8'), it('latpull', 3, '8-10'), it('curl', 2, '10-12'), it('triceps', 2, '10-12') ] },
        L1: { min: 70, items: [ it('squat', 4, '4-6', { rpe: 8 }), it('rdl', 3, '6-8'), it('legpress', 3, '10'), it('legcurl', 3, '10-12'), it('calf', 3, '10-15') ] },
        U2: { min: 65, items: [ it('incline', 3, '8-12'), it('cablerow', 3, '10-12'), it('dbohp', 3, '10-12'), it('lateral', 3, '12-15'), it('facepull', 3, '15'), it('dips', 2, '8-12') ] },
        L2: { min: 65, items: [ it('deadlift', 3, '3-5', { rpe: 8 }), it('bss', 3, '8-10'), it('hipthrust', 3, '8-12'), it('legext', 3, '12-15'), it('hlr', 3, '10-12') ] } } },
    { id: 'ppl', cat: 'adv', days: [1, 2, 3, 4, 5, 6], weeks: 12, deload: 5, map: { 1: 'P1', 2: 'B1', 3: 'G1', 4: 'P2', 5: 'B2', 6: 'G2' },
      sessions: {
        P1: { min: 75, items: [ it('bench', 4, '3-5', { rpe: 8 }), it('ohp', 3, '6-8'), it('incline', 3, '8-10'), it('lateral', 4, '12-15'), it('triceps', 3, '10-12') ] },
        B1: { min: 75, items: [ it('deadlift', 3, '3-5', { rpe: 8 }), it('pullup', 4, '6-10'), it('row', 3, '8-10'), it('facepull', 3, '15'), it('curl', 3, '10-12') ] },
        G1: { min: 75, items: [ it('squat', 4, '3-5', { rpe: 8 }), it('rdl', 3, '8'), it('legpress', 3, '10-12'), it('legcurl', 3, '12'), it('calf', 4, '10-15') ] },
        P2: { min: 70, items: [ it('dbbench', 4, '8-12'), it('dbohp', 3, '10-12'), it('dips', 3, '8-12'), it('lateral', 4, '15-20'), it('triceps', 3, '12-15') ] },
        B2: { min: 70, items: [ it('latpull', 4, '10-12'), it('cablerow', 4, '10-12'), it('dbrow', 3, '10-12'), it('facepull', 3, '15-20'), it('curl', 3, '12-15') ] },
        G2: { min: 70, items: [ it('bss', 3, '8-10'), it('hipthrust', 4, '8-12'), it('legext', 3, '12-15'), it('legcurl', 3, '12-15'), it('calf', 4, '15'), it('hlr', 3, '10-12') ] } } },
    { id: 'cut', cat: 'fat', days: [1, 3, 4, 6], weeks: 12, map: { 1: 'A', 3: 'C', 4: 'B', 6: 'D' },
      sessions: {
        A: { min: 65, items: [ it('squat', 3, '6-8'), it('dbbench', 3, '8-10'), it('latpull', 3, '8-12'), it('hipthrust', 3, '10-12'), it('plank', 2, '30-45'), it('interval', 1, '15') ] },
        B: { min: 60, items: [ it('rdl', 3, '8-10'), it('dbohp', 3, '8-10'), it('cablerow', 3, '10-12'), it('lunge', 3, '10'), it('deadbug', 2, '10') ] },
        C: { min: 45, items: [ it('zone2', 1, '40') ] },
        D: { min: 60, items: [ it('zone2', 1, '50-60', { note: 1 }) ] } } },
    // 2026-12-19 「운동 가이드」 프로그램 흡수 — 머신 위주 입문, 근육 4일, 서킷 감량 (순서대로 돌아가며)
    { id: 'gbeg', cat: 'start', days: [1, 3, 5], weeks: 8, rotate: ['A', 'B', 'C'],
      sessions: {
        A: { min: 40, items: [ it('legpress', 3, '12'), it('chestpress', 3, '12'), it('latpull', 3, '12'), it('dbohp', 2, '12'), it('plank', 3, '30'), it('zone2', 1, '10') ] },
        B: { min: 40, items: [ it('goblet', 3, '10'), it('cablerow', 3, '12'), it('pushup', 3, '10'), it('legcurl', 2, '12'), it('deadbug', 3, '10'), it('interval', 1, '10') ] },
        C: { min: 40, items: [ it('legpress', 3, '12'), it('incline', 3, '10'), it('latpull', 3, '12'), it('hipthrust', 3, '12'), it('lateral', 2, '15'), it('plank', 3, '30') ] } } },
    { id: 'gmus', cat: 'int', days: [1, 2, 4, 5], weeks: 12, deload: 5, rotate: ['U1', 'L1', 'U2', 'L2'],
      sessions: {
        U1: { min: 60, items: [ it('bench', 4, '8'), it('latpull', 4, '10'), it('dbohp', 3, '10'), it('cablerow', 3, '10'), it('triceps', 3, '12'), it('curl', 3, '12') ] },
        L1: { min: 60, items: [ it('squat', 4, '8'), it('rdl', 3, '10'), it('legpress', 3, '12'), it('legcurl', 3, '12'), it('plank', 3, '40') ] },
        U2: { min: 60, items: [ it('incline', 4, '10'), it('cablerow', 4, '10'), it('chestpress', 3, '12'), it('lateral', 3, '15'), it('curl', 3, '12'), it('triceps', 3, '12') ] },
        L2: { min: 60, items: [ it('legpress', 4, '10'), it('hipthrust', 4, '10'), it('lunge', 3, '10'), it('legext', 3, '15'), it('deadbug', 3, '10') ] } } },
    { id: 'gfat', cat: 'fat', days: [1, 3, 5], weeks: 12, rotate: ['A', 'B', 'C'],
      sessions: {
        A: { min: 50, items: [ it('goblet', 3, '15', { rest: 30 }), it('pushup', 3, '10', { rest: 30 }), it('cablerow', 3, '15', { rest: 30 }), it('kb', 3, '15', { rest: 30 }), it('plank', 3, '30', { rest: 60 }), it('zone2', 1, '20') ] },
        B: { min: 50, items: [ it('interval', 1, '20'), it('lunge', 3, '12', { rest: 30 }), it('latpull', 3, '15', { rest: 30 }), it('hipthrust', 3, '15', { rest: 30 }), it('deadbug', 3, '12', { rest: 30 }), it('zone2', 1, '10') ] },
        C: { min: 50, items: [ it('legpress', 3, '15', { rest: 45 }), it('chestpress', 3, '15', { rest: 45 }), it('rdl', 3, '12', { rest: 45 }), it('lateral', 3, '15', { rest: 30 }), it('kb', 3, '15', { rest: 45 }), it('zone2', 1, '20') ] } } },
    // 2026-12-19 프로그램 추가 (사장님: "운동프로그램을 최대한 많이")
    {"id": "bw3", "cat": "home", "days": [1, 3, 5], "weeks": 8, "rotate": ["A", "B"], "sessions": {"A": {"min": 35, "items": [{"ex": "pushup", "sets": 3, "reps": "8-15"}, {"ex": "lunge", "sets": 3, "reps": "10-12"}, {"ex": "deadbug", "sets": 3, "reps": "10"}, {"ex": "plank", "sets": 3, "reps": "30-45"}, {"ex": "zone2", "sets": 1, "reps": "20"}]}, "B": {"min": 35, "items": [{"ex": "bss", "sets": 3, "reps": "8-12", "note": 1}, {"ex": "pushup", "sets": 3, "reps": "8-15"}, {"ex": "hipthrust", "sets": 3, "reps": "15-20", "note": 1}, {"ex": "plank", "sets": 3, "reps": "30-45"}, {"ex": "interval", "sets": 1, "reps": "10"}]}}},
    {"id": "db3", "cat": "home", "days": [1, 3, 5], "weeks": 12, "rotate": ["A", "B"], "sessions": {"A": {"min": 45, "items": [{"ex": "goblet", "sets": 3, "reps": "10-12"}, {"ex": "dbbench", "sets": 3, "reps": "8-12"}, {"ex": "dbrow", "sets": 3, "reps": "10"}, {"ex": "lateral", "sets": 3, "reps": "12-15"}, {"ex": "plank", "sets": 3, "reps": "30-45"}]}, "B": {"min": 45, "items": [{"ex": "rdl", "sets": 3, "reps": "10", "note": 1}, {"ex": "dbohp", "sets": 3, "reps": "8-10"}, {"ex": "lunge", "sets": 3, "reps": "10"}, {"ex": "curl", "sets": 3, "reps": "10-12"}, {"ex": "deadbug", "sets": 3, "reps": "10"}]}}},
    {"id": "sl5", "cat": "beg", "days": [1, 3, 5], "weeks": 12, "rotate": ["A", "B"], "sessions": {"A": {"min": 50, "items": [{"ex": "squat", "sets": 5, "reps": "5"}, {"ex": "bench", "sets": 5, "reps": "5"}, {"ex": "row", "sets": 5, "reps": "5"}]}, "B": {"min": 50, "items": [{"ex": "squat", "sets": 5, "reps": "5"}, {"ex": "ohp", "sets": 5, "reps": "5"}, {"ex": "deadlift", "sets": 1, "reps": "5"}]}}},
    {"id": "fb2", "cat": "short", "days": [1, 4], "weeks": 12, "rotate": ["A", "B"], "sessions": {"A": {"min": 60, "items": [{"ex": "squat", "sets": 3, "reps": "6-8"}, {"ex": "bench", "sets": 3, "reps": "6-8"}, {"ex": "cablerow", "sets": 3, "reps": "8-10"}, {"ex": "rdl", "sets": 2, "reps": "8-10"}, {"ex": "plank", "sets": 2, "reps": "30-45"}]}, "B": {"min": 60, "items": [{"ex": "legpress", "sets": 3, "reps": "10-12"}, {"ex": "dbohp", "sets": 3, "reps": "8-10"}, {"ex": "latpull", "sets": 3, "reps": "8-12"}, {"ex": "hipthrust", "sets": 3, "reps": "10-12"}, {"ex": "curl", "sets": 2, "reps": "12"}, {"ex": "triceps", "sets": 2, "reps": "12"}]}}},
    {"id": "wkend", "cat": "short", "days": [6, 7], "weeks": 12, "map": {"6": "A", "7": "B"}, "sessions": {"A": {"min": 70, "items": [{"ex": "squat", "sets": 3, "reps": "6-8"}, {"ex": "dbbench", "sets": 3, "reps": "8-10"}, {"ex": "latpull", "sets": 3, "reps": "8-12"}, {"ex": "hipthrust", "sets": 3, "reps": "10-12"}, {"ex": "lateral", "sets": 3, "reps": "12-15"}, {"ex": "plank", "sets": 2, "reps": "30-45"}]}, "B": {"min": 70, "items": [{"ex": "rdl", "sets": 3, "reps": "8-10"}, {"ex": "ohp", "sets": 3, "reps": "6-8"}, {"ex": "cablerow", "sets": 3, "reps": "10-12"}, {"ex": "lunge", "sets": 3, "reps": "10"}, {"ex": "curl", "sets": 2, "reps": "12"}, {"ex": "triceps", "sets": 2, "reps": "12"}, {"ex": "zone2", "sets": 1, "reps": "15"}]}}},
    {"id": "exp30", "cat": "short", "days": [1, 3, 5], "weeks": 12, "rotate": ["A", "B", "C"], "sessions": {"A": {"min": 30, "items": [{"ex": "goblet", "sets": 3, "reps": "10", "rest": 45}, {"ex": "pushup", "sets": 3, "reps": "8-12", "rest": 45}, {"ex": "dbrow", "sets": 3, "reps": "10", "rest": 45}, {"ex": "plank", "sets": 2, "reps": "30", "rest": 45}]}, "B": {"min": 30, "items": [{"ex": "rdl", "sets": 3, "reps": "10", "rest": 45}, {"ex": "dbohp", "sets": 3, "reps": "10", "rest": 45}, {"ex": "latpull", "sets": 3, "reps": "12", "rest": 45}, {"ex": "deadbug", "sets": 2, "reps": "10", "rest": 45}]}, "C": {"min": 30, "items": [{"ex": "lunge", "sets": 3, "reps": "10", "rest": 45}, {"ex": "dbbench", "sets": 3, "reps": "10", "rest": 45}, {"ex": "cablerow", "sets": 3, "reps": "12", "rest": 45}, {"ex": "kb", "sets": 3, "reps": "15", "rest": 45}]}}},
    {"id": "glute", "cat": "body", "days": [1, 3, 5], "weeks": 12, "rotate": ["A", "B", "C"], "sessions": {"A": {"min": 55, "items": [{"ex": "hipthrust", "sets": 4, "reps": "8-12"}, {"ex": "bss", "sets": 3, "reps": "8-10"}, {"ex": "rdl", "sets": 3, "reps": "8-10"}, {"ex": "legcurl", "sets": 3, "reps": "10-12"}, {"ex": "latpull", "sets": 3, "reps": "10-12"}, {"ex": "plank", "sets": 2, "reps": "30-45"}]}, "B": {"min": 55, "items": [{"ex": "goblet", "sets": 4, "reps": "8-10"}, {"ex": "hipthrust", "sets": 3, "reps": "12-15"}, {"ex": "lunge", "sets": 3, "reps": "10"}, {"ex": "legext", "sets": 3, "reps": "12-15"}, {"ex": "dbohp", "sets": 3, "reps": "10"}, {"ex": "deadbug", "sets": 2, "reps": "10"}]}, "C": {"min": 55, "items": [{"ex": "deadlift", "sets": 3, "reps": "5"}, {"ex": "bss", "sets": 3, "reps": "10"}, {"ex": "hipthrust", "sets": 3, "reps": "15"}, {"ex": "calf", "sets": 3, "reps": "12-15"}, {"ex": "cablerow", "sets": 3, "reps": "10-12"}, {"ex": "hlr", "sets": 2, "reps": "10"}]}}},
    {"id": "upper3", "cat": "body", "days": [1, 3, 5], "weeks": 12, "rotate": ["A", "B", "C"], "sessions": {"A": {"min": 55, "items": [{"ex": "dbohp", "sets": 4, "reps": "8-10"}, {"ex": "lateral", "sets": 4, "reps": "12-15"}, {"ex": "latpull", "sets": 3, "reps": "10-12"}, {"ex": "incline", "sets": 3, "reps": "10"}, {"ex": "facepull", "sets": 3, "reps": "15"}]}, "B": {"min": 50, "items": [{"ex": "legpress", "sets": 3, "reps": "12"}, {"ex": "rdl", "sets": 3, "reps": "10"}, {"ex": "hipthrust", "sets": 3, "reps": "12"}, {"ex": "lunge", "sets": 2, "reps": "10"}, {"ex": "plank", "sets": 3, "reps": "40"}]}, "C": {"min": 55, "items": [{"ex": "dbbench", "sets": 3, "reps": "10"}, {"ex": "cablerow", "sets": 4, "reps": "10-12"}, {"ex": "lateral", "sets": 3, "reps": "15"}, {"ex": "curl", "sets": 3, "reps": "12"}, {"ex": "triceps", "sets": 3, "reps": "12"}]}}},
    {"id": "ppl3", "cat": "int", "days": [1, 3, 5], "weeks": 12, "deload": 5, "rotate": ["P", "B", "L"], "sessions": {"P": {"min": 60, "items": [{"ex": "bench", "sets": 4, "reps": "6-8"}, {"ex": "dbohp", "sets": 3, "reps": "8-10"}, {"ex": "incline", "sets": 3, "reps": "10"}, {"ex": "lateral", "sets": 3, "reps": "12-15"}, {"ex": "triceps", "sets": 3, "reps": "12"}]}, "B": {"min": 60, "items": [{"ex": "latpull", "sets": 4, "reps": "8-10"}, {"ex": "cablerow", "sets": 3, "reps": "10"}, {"ex": "dbrow", "sets": 3, "reps": "10"}, {"ex": "facepull", "sets": 3, "reps": "15"}, {"ex": "curl", "sets": 3, "reps": "12"}]}, "L": {"min": 60, "items": [{"ex": "squat", "sets": 4, "reps": "6-8"}, {"ex": "rdl", "sets": 3, "reps": "8-10"}, {"ex": "legpress", "sets": 3, "reps": "12"}, {"ex": "legcurl", "sets": 3, "reps": "12"}, {"ex": "calf", "sets": 3, "reps": "15"}]}}},
    {"id": "bro5", "cat": "int", "days": [1, 2, 3, 4, 5], "weeks": 12, "deload": 5, "map": {"1": "C", "2": "B", "3": "L", "4": "S", "5": "R"}, "sessions": {"C": {"min": 60, "items": [{"ex": "bench", "sets": 4, "reps": "6-8"}, {"ex": "incline", "sets": 3, "reps": "8-10"}, {"ex": "chestpress", "sets": 3, "reps": "10-12"}, {"ex": "dips", "sets": 3, "reps": "8-12"}, {"ex": "triceps", "sets": 3, "reps": "12"}]}, "B": {"min": 60, "items": [{"ex": "deadlift", "sets": 3, "reps": "5"}, {"ex": "pullup", "sets": 3, "reps": "6-10"}, {"ex": "row", "sets": 3, "reps": "8-10"}, {"ex": "latpull", "sets": 3, "reps": "10-12"}, {"ex": "curl", "sets": 3, "reps": "10-12"}]}, "L": {"min": 65, "items": [{"ex": "squat", "sets": 4, "reps": "6-8"}, {"ex": "legpress", "sets": 3, "reps": "10-12"}, {"ex": "rdl", "sets": 3, "reps": "8-10"}, {"ex": "legcurl", "sets": 3, "reps": "12"}, {"ex": "calf", "sets": 4, "reps": "12-15"}]}, "S": {"min": 55, "items": [{"ex": "ohp", "sets": 4, "reps": "6-8"}, {"ex": "lateral", "sets": 4, "reps": "12-15"}, {"ex": "facepull", "sets": 3, "reps": "15"}, {"ex": "dbohp", "sets": 3, "reps": "10"}, {"ex": "hlr", "sets": 3, "reps": "10-12"}]}, "R": {"min": 50, "items": [{"ex": "curl", "sets": 4, "reps": "10-12"}, {"ex": "triceps", "sets": 4, "reps": "10-12"}, {"ex": "dips", "sets": 3, "reps": "8-12"}, {"ex": "dbrow", "sets": 3, "reps": "10"}, {"ex": "plank", "sets": 3, "reps": "45"}]}}},
    {"id": "pwr4", "cat": "adv", "days": [1, 2, 4, 5], "weeks": 12, "deload": 5, "map": {"1": "P1", "2": "P2", "4": "H1", "5": "H2"}, "sessions": {"P1": {"min": 70, "items": [{"ex": "bench", "sets": 5, "reps": "3-5"}, {"ex": "row", "sets": 4, "reps": "5"}, {"ex": "ohp", "sets": 3, "reps": "6-8"}, {"ex": "pullup", "sets": 3, "reps": "6-8"}]}, "P2": {"min": 70, "items": [{"ex": "squat", "sets": 5, "reps": "3-5"}, {"ex": "deadlift", "sets": 3, "reps": "3"}, {"ex": "legpress", "sets": 3, "reps": "8-10"}, {"ex": "hlr", "sets": 3, "reps": "10"}]}, "H1": {"min": 65, "items": [{"ex": "incline", "sets": 4, "reps": "8-12"}, {"ex": "cablerow", "sets": 4, "reps": "10-12"}, {"ex": "lateral", "sets": 4, "reps": "12-15"}, {"ex": "curl", "sets": 3, "reps": "12"}, {"ex": "triceps", "sets": 3, "reps": "12"}, {"ex": "facepull", "sets": 3, "reps": "15"}]}, "H2": {"min": 65, "items": [{"ex": "bss", "sets": 3, "reps": "10"}, {"ex": "rdl", "sets": 3, "reps": "8-10"}, {"ex": "legext", "sets": 3, "reps": "15"}, {"ex": "legcurl", "sets": 3, "reps": "12"}, {"ex": "calf", "sets": 4, "reps": "15"}, {"ex": "plank", "sets": 2, "reps": "45"}]}}},
    {"id": "senior", "cat": "health", "days": [1, 3, 5], "weeks": 12, "rotate": ["A", "B"], "sessions": {"A": {"min": 45, "items": [{"ex": "legpress", "sets": 2, "reps": "12-15"}, {"ex": "chestpress", "sets": 2, "reps": "12-15"}, {"ex": "latpull", "sets": 2, "reps": "12-15"}, {"ex": "deadbug", "sets": 2, "reps": "8"}, {"ex": "zone2", "sets": 1, "reps": "20"}]}, "B": {"min": 45, "items": [{"ex": "goblet", "sets": 2, "reps": "10", "note": 1}, {"ex": "cablerow", "sets": 2, "reps": "12"}, {"ex": "dbohp", "sets": 2, "reps": "12"}, {"ex": "hipthrust", "sets": 2, "reps": "12"}, {"ex": "plank", "sets": 2, "reps": "20"}, {"ex": "zone2", "sets": 1, "reps": "20"}]}}},
    {"id": "posture", "cat": "health", "days": [1, 3, 5], "weeks": 8, "rotate": ["A", "B"], "sessions": {"A": {"min": 45, "items": [{"ex": "facepull", "sets": 3, "reps": "15"}, {"ex": "cablerow", "sets": 3, "reps": "12"}, {"ex": "deadbug", "sets": 3, "reps": "10"}, {"ex": "hipthrust", "sets": 3, "reps": "12"}, {"ex": "plank", "sets": 3, "reps": "30"}, {"ex": "zone2", "sets": 1, "reps": "10"}]}, "B": {"min": 45, "items": [{"ex": "latpull", "sets": 3, "reps": "12"}, {"ex": "rdl", "sets": 3, "reps": "10", "note": 1}, {"ex": "dbrow", "sets": 3, "reps": "10"}, {"ex": "lateral", "sets": 2, "reps": "15"}, {"ex": "deadbug", "sets": 3, "reps": "10"}, {"ex": "plank", "sets": 3, "reps": "30"}]}}},
    {"id": "cardio", "cat": "fat", "days": [1, 3, 5, 6], "weeks": 12, "rotate": ["A", "B", "C", "D"], "sessions": {"A": {"min": 35, "items": [{"ex": "interval", "sets": 1, "reps": "20"}, {"ex": "plank", "sets": 3, "reps": "30"}]}, "B": {"min": 45, "items": [{"ex": "zone2", "sets": 1, "reps": "40"}]}, "C": {"min": 40, "items": [{"ex": "kb", "sets": 4, "reps": "15", "rest": 45}, {"ex": "pushup", "sets": 3, "reps": "10", "rest": 45}, {"ex": "lunge", "sets": 3, "reps": "12", "rest": 45}, {"ex": "zone2", "sets": 1, "reps": "15"}]}, "D": {"min": 60, "items": [{"ex": "zone2", "sets": 1, "reps": "50-60", "note": 1}]}}},
  ];

  // 레벨 진단 → 추천 프로그램
  function recommend(p) {
    if (!p) return 'start';
    if (p.exp === 0) return 'start';
    if (p.goal === 'cut') return 'cut';
    if (p.exp === 1) return 'fb';
    if (p.exp === 2) return p.days >= 4 ? 'ul' : 'fb';
    return p.days >= 5 ? 'ppl' : p.days >= 4 ? 'ul' : 'fb';
  }

  // 단백질 음식 [단백질 g, kcal] — 이름은 언어 파일 foods[] 같은 순서
  const FOODS = [[31, 165], [28, 190], [27, 150], [26, 210], [22, 200], [20, 95], [25, 115], [6, 70], [13, 120], [15, 110], [6, 130], [22, 120]];

  const CATS = ["start", "beg", "int", "adv", "fat", "home", "short", "body", "health"];
  return { EX, MUSCLES, PROGRAMS, CATS, recommend, FOODS, LANGS: ['mn', 'ko', 'en'] };
})();
