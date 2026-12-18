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
    rower: { m: 'cardio', load: 'cardio', rest: 0, alt: ['interval', 'zone2'] },
  };
  const MUSCLES = ['legs', 'chest', 'back', 'shoulders', 'arms', 'core', 'cardio'];
  const it = (ex, sets, reps, more = {}) => ({ ex, sets, reps, ...more });

  // note: true → 글 파일의 programs[id].notes[세션.운동]에 설명이 있음
  const PROGRAMS = [
    { id: 'start', days: [1, 3, 5], weeks: 4, map: { 1: 'A', 3: 'A', 5: 'A' },
      sessions: { A: { min: 45, items: [ it('goblet', 3, '10-12'), it('pushup', 3, '6-12', { note: 1 }), it('latpull', 3, '10-12'),
        it('hipthrust', 2, '10-12', { note: 1 }), it('plank', 3, '20-30'), it('zone2', 1, '10-15') ] } } },
    { id: 'fb', days: [1, 3, 5], weeks: 12, rotate: ['A', 'B'],
      sessions: {
        A: { min: 60, items: [ it('squat', 3, '6-8'), it('bench', 3, '6-8'), it('row', 3, '8-10'), it('lateral', 2, '12-15'), it('plank', 3, '30-45') ] },
        B: { min: 60, items: [ it('rdl', 3, '8-10'), it('ohp', 3, '6-8'), it('latpull', 3, '8-10'), it('lunge', 2, '10'), it('deadbug', 3, '8') ] } } },
    { id: 'ul', days: [1, 2, 4, 5], weeks: 12, deload: 5, map: { 1: 'U1', 2: 'L1', 4: 'U2', 5: 'L2' },
      sessions: {
        U1: { min: 70, items: [ it('bench', 4, '4-6', { rpe: 8 }), it('row', 4, '6-8'), it('ohp', 3, '6-8'), it('latpull', 3, '8-10'), it('curl', 2, '10-12'), it('triceps', 2, '10-12') ] },
        L1: { min: 70, items: [ it('squat', 4, '4-6', { rpe: 8 }), it('rdl', 3, '6-8'), it('legpress', 3, '10'), it('legcurl', 3, '10-12'), it('calf', 3, '10-15') ] },
        U2: { min: 65, items: [ it('incline', 3, '8-12'), it('cablerow', 3, '10-12'), it('dbohp', 3, '10-12'), it('lateral', 3, '12-15'), it('facepull', 3, '15'), it('dips', 2, '8-12') ] },
        L2: { min: 65, items: [ it('deadlift', 3, '3-5', { rpe: 8 }), it('bss', 3, '8-10'), it('hipthrust', 3, '8-12'), it('legext', 3, '12-15'), it('hlr', 3, '10-12') ] } } },
    { id: 'ppl', days: [1, 2, 3, 4, 5, 6], weeks: 12, deload: 5, map: { 1: 'P1', 2: 'B1', 3: 'G1', 4: 'P2', 5: 'B2', 6: 'G2' },
      sessions: {
        P1: { min: 75, items: [ it('bench', 4, '3-5', { rpe: 8 }), it('ohp', 3, '6-8'), it('incline', 3, '8-10'), it('lateral', 4, '12-15'), it('triceps', 3, '10-12') ] },
        B1: { min: 75, items: [ it('deadlift', 3, '3-5', { rpe: 8 }), it('pullup', 4, '6-10'), it('row', 3, '8-10'), it('facepull', 3, '15'), it('curl', 3, '10-12') ] },
        G1: { min: 75, items: [ it('squat', 4, '3-5', { rpe: 8 }), it('rdl', 3, '8'), it('legpress', 3, '10-12'), it('legcurl', 3, '12'), it('calf', 4, '10-15') ] },
        P2: { min: 70, items: [ it('dbbench', 4, '8-12'), it('dbohp', 3, '10-12'), it('dips', 3, '8-12'), it('lateral', 4, '15-20'), it('triceps', 3, '12-15') ] },
        B2: { min: 70, items: [ it('latpull', 4, '10-12'), it('cablerow', 4, '10-12'), it('dbrow', 3, '10-12'), it('facepull', 3, '15-20'), it('curl', 3, '12-15') ] },
        G2: { min: 70, items: [ it('bss', 3, '8-10'), it('hipthrust', 4, '8-12'), it('legext', 3, '12-15'), it('legcurl', 3, '12-15'), it('calf', 4, '15'), it('hlr', 3, '10-12') ] } } },
    { id: 'cut', days: [1, 3, 4, 6], weeks: 12, map: { 1: 'A', 3: 'C', 4: 'B', 6: 'D' },
      sessions: {
        A: { min: 65, items: [ it('squat', 3, '6-8'), it('dbbench', 3, '8-10'), it('latpull', 3, '8-12'), it('hipthrust', 3, '10-12'), it('plank', 2, '30-45'), it('interval', 1, '15') ] },
        B: { min: 60, items: [ it('rdl', 3, '8-10'), it('dbohp', 3, '8-10'), it('cablerow', 3, '10-12'), it('lunge', 3, '10'), it('deadbug', 2, '10') ] },
        C: { min: 45, items: [ it('zone2', 1, '40') ] },
        D: { min: 60, items: [ it('zone2', 1, '50-60', { note: 1 }) ] } } },
    // 2026-12-19 「운동 가이드」 프로그램 흡수 — 머신 위주 입문, 근육 4일, 서킷 감량 (순서대로 돌아가며)
    { id: 'gbeg', days: [1, 3, 5], weeks: 8, rotate: ['A', 'B', 'C'],
      sessions: {
        A: { min: 40, items: [ it('legpress', 3, '12'), it('chestpress', 3, '12'), it('latpull', 3, '12'), it('dbohp', 2, '12'), it('plank', 3, '30'), it('zone2', 1, '10') ] },
        B: { min: 40, items: [ it('goblet', 3, '10'), it('cablerow', 3, '12'), it('pushup', 3, '10'), it('legcurl', 2, '12'), it('deadbug', 3, '10'), it('interval', 1, '10') ] },
        C: { min: 40, items: [ it('legpress', 3, '12'), it('incline', 3, '10'), it('latpull', 3, '12'), it('hipthrust', 3, '12'), it('lateral', 2, '15'), it('plank', 3, '30') ] } } },
    { id: 'gmus', days: [1, 2, 4, 5], weeks: 12, deload: 5, rotate: ['U1', 'L1', 'U2', 'L2'],
      sessions: {
        U1: { min: 60, items: [ it('bench', 4, '8'), it('latpull', 4, '10'), it('dbohp', 3, '10'), it('cablerow', 3, '10'), it('triceps', 3, '12'), it('curl', 3, '12') ] },
        L1: { min: 60, items: [ it('squat', 4, '8'), it('rdl', 3, '10'), it('legpress', 3, '12'), it('legcurl', 3, '12'), it('plank', 3, '40') ] },
        U2: { min: 60, items: [ it('incline', 4, '10'), it('cablerow', 4, '10'), it('chestpress', 3, '12'), it('lateral', 3, '15'), it('curl', 3, '12'), it('triceps', 3, '12') ] },
        L2: { min: 60, items: [ it('legpress', 4, '10'), it('hipthrust', 4, '10'), it('lunge', 3, '10'), it('legext', 3, '15'), it('deadbug', 3, '10') ] } } },
    { id: 'gfat', days: [1, 3, 5], weeks: 12, rotate: ['A', 'B', 'C'],
      sessions: {
        A: { min: 50, items: [ it('goblet', 3, '15', { rest: 30 }), it('pushup', 3, '10', { rest: 30 }), it('cablerow', 3, '15', { rest: 30 }), it('kb', 3, '15', { rest: 30 }), it('plank', 3, '30', { rest: 60 }), it('zone2', 1, '20') ] },
        B: { min: 50, items: [ it('interval', 1, '20'), it('lunge', 3, '12', { rest: 30 }), it('latpull', 3, '15', { rest: 30 }), it('hipthrust', 3, '15', { rest: 30 }), it('deadbug', 3, '12', { rest: 30 }), it('rower', 1, '10') ] },
        C: { min: 50, items: [ it('legpress', 3, '15', { rest: 45 }), it('chestpress', 3, '15', { rest: 45 }), it('rdl', 3, '12', { rest: 45 }), it('lateral', 3, '15', { rest: 30 }), it('kb', 3, '15', { rest: 45 }), it('zone2', 1, '20') ] } } },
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

  return { EX, MUSCLES, PROGRAMS, recommend, FOODS, LANGS: ['mn', 'ko', 'en'] };
})();
