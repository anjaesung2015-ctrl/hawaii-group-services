// 운동 동작 그림 — 직접 그린 막대 인형이 시작 자세(a) ↔ 끝 자세(b)를 오가며 움직인다 (SVG SMIL, 외부 그림 없음)
// 각도: 0=위, 90=앞(오른쪽), 180=아래, 270=뒤(왼쪽). 옆에서 본 모습, 오른쪽을 보고 선다.
// 자세: root 'A'(발목 위치 고정) 또는 'P'(엉덩이 위치 고정), x,y, t 몸통, th 허벅지, sh 정강이, ua 위팔, fa 아래팔, ft 발(기본 sh-90), th2/sh2 반대쪽 다리
(function (root, factory) {
  const F = factory();
  if (typeof module === 'object' && module.exports) module.exports = F; else root.WKF = F;
})(typeof self !== 'undefined' ? self : this, function () {
  const LEN = { t: 24, th: 18, sh: 18, ua: 13, fa: 12, ft: 6, head: 8 };
  const dir = a => [Math.sin(a * Math.PI / 180), -Math.cos(a * Math.PI / 180)];
  const add = (p, a, l) => [p[0] + dir(a)[0] * l, p[1] + dir(a)[1] * l];

  function solve(q) {
    const j = {};
    if (q.root === 'A') {
      j.A = [q.x, q.y];
      j.K = add(j.A, q.sh + 180, LEN.sh);
      j.P = add(j.K, q.th + 180, LEN.th);
    } else {
      j.P = [q.x, q.y];
      j.K = add(j.P, q.th, LEN.th);
      j.A = add(j.K, q.sh, LEN.sh);
    }
    j.T = add(j.A, q.ft ?? q.sh - 90, LEN.ft);
    j.S = add(j.P, q.t, LEN.t);
    j.H = add(j.S, q.t, LEN.head);
    j.E = add(j.S, q.ua, LEN.ua);
    j.W = add(j.E, q.fa, LEN.fa);
    if (q.th2 !== undefined) {
      j.K2 = add(j.P, q.th2, LEN.th);
      j.A2 = add(j.K2, q.sh2, LEN.sh);
      j.T2 = add(j.A2, q.ft2 ?? q.sh2 - 90, LEN.ft);
    }
    return j;
  }

  const S = (o, base) => Object.assign({}, base, o);
  const STAND = { root: 'A', x: 50, y: 90, t: 0, th: 180, sh: 180, ua: 180, fa: 180 };
  const SIT = { root: 'P', x: 46, y: 62, t: 0, th: 90, sh: 180 };
  const BENCH = '<rect x="18" y="64" width="54" height="5" rx="2"/><rect x="26" y="69" width="4" height="21"/><rect x="62" y="69" width="4" height="21"/>';
  const BOX = '<rect x="30" y="64" width="34" height="5" rx="2"/><rect x="44" y="69" width="5" height="21"/>';
  const BAR_TOP = y => `<rect x="20" y="${y}" width="60" height="2.5" rx="1"/>`;

  // eq: 움직이는 기구 [{at:'W'|'S'|'P'|'A', k:'plate'|'db'}] · cable: 케이블 고정점 · st: 고정된 기구(SVG) · front: 앞에서 본 모습(팔다리 좌우 대칭)
  const FIG = {
    squat: { eq: [{ at: 'S', k: 'plate' }], a: S({ ua: 215, fa: 10 }, STAND), b: S({ sh: 207, th: 97, t: 45, ua: 255, fa: 55 }, STAND) },
    goblet: { eq: [{ at: 'W', k: 'db' }], a: S({ ua: 165, fa: 15 }, STAND), b: S({ sh: 210, th: 95, t: 22, ua: 185, fa: 35 }, STAND) },
    legpress: { st: '<path d="M14 80 L34 56" stroke-width="5"/>', eq: [{ at: 'A', k: 'pad' }],
      a: { root: 'P', x: 36, y: 64, t: 305, th: 55, sh: 62, ua: 150, fa: 120 }, b: { root: 'P', x: 36, y: 64, t: 305, th: 15, sh: 125, ua: 150, fa: 120 } },
    rdl: { eq: [{ at: 'W', k: 'plate' }], a: S({}, STAND), b: S({ sh: 186, th: 172, t: 82 }, STAND) },
    deadlift: { eq: [{ at: 'W', k: 'plate' }], a: S({}, STAND), b: S({ sh: 205, th: 118, t: 62 }, STAND) },
    lunge: { eq: [{ at: 'W', k: 'db' }], a: S({ th2: 180, sh2: 180 }, { ...STAND, x: 56 }), b: S({ sh: 188, th: 98, th2: 215, sh2: 262 }, { ...STAND, x: 62 }) },
    bss: { st: '<rect x="4" y="66" width="22" height="5" rx="2"/><rect x="12" y="71" width="5" height="19"/>', eq: [{ at: 'W', k: 'db' }],
      a: { ...STAND, x: 58, sh: 186, th: 160, th2: 215, sh2: 290, ft2: 250 }, b: { ...STAND, x: 58, sh: 197, th: 100, th2: 200, sh2: 278, ft2: 240 } },
    hipthrust: { st: '<rect x="4" y="58" width="22" height="5" rx="2"/><rect x="12" y="63" width="5" height="27"/>', eq: [{ at: 'P', k: 'plate' }],
      a: { root: 'A', x: 70, y: 90, sh: 175, th: 45, t: 302, ua: 200, fa: 120 }, b: { root: 'A', x: 70, y: 90, sh: 182, th: 88, t: 272, ua: 175, fa: 100 } },
    legcurl: { st: '<rect x="12" y="66" width="62" height="5" rx="2"/><rect x="40" y="71" width="5" height="19"/>', eq: [{ at: 'A', k: 'pad' }],
      a: { root: 'P', x: 46, y: 62, t: 272, th: 90, sh: 92, ft: 180, ua: 215, fa: 255 }, b: { root: 'P', x: 46, y: 62, t: 272, th: 92, sh: 5, ft: 90, ua: 215, fa: 255 } },
    legext: { st: BOX, eq: [{ at: 'A', k: 'pad' }], a: S({ sh: 178, ua: 190, fa: 120 }, SIT), b: S({ sh: 88, ft: 0, ua: 190, fa: 120 }, SIT) },
    calf: { st: '<rect x="44" y="88" width="24" height="3"/>', a: S({ y: 88, ft: 100 }, STAND), b: S({ y: 82, ft: 135 }, STAND) },
    bench: { st: BENCH, eq: [{ at: 'W', k: 'plate' }], a: { root: 'P', x: 50, y: 62, t: 270, th: 100, sh: 185, ua: 0, fa: 0 }, b: { root: 'P', x: 50, y: 62, t: 270, th: 100, sh: 185, ua: 160, fa: 15 } },
    dbbench: { st: BENCH, eq: [{ at: 'W', k: 'db' }], a: { root: 'P', x: 50, y: 62, t: 270, th: 100, sh: 185, ua: 5, fa: 0 }, b: { root: 'P', x: 50, y: 62, t: 270, th: 100, sh: 185, ua: 165, fa: 10 } },
    incline: { st: '<path d="M22 40 L52 66 L72 66" stroke-width="5" fill="none"/><rect x="50" y="66" width="5" height="24"/>', eq: [{ at: 'W', k: 'db' }],
      a: { root: 'P', x: 52, y: 62, t: 305, th: 95, sh: 185, ua: 20, fa: 15 }, b: { root: 'P', x: 52, y: 62, t: 305, th: 95, sh: 185, ua: 165, fa: 25 } },
    pushup: { a: { root: 'P', x: 48, y: 64, t: 76, th: 256, sh: 256, ua: 180, fa: 180, ft: 175 }, b: { root: 'P', x: 48, y: 76, t: 86, th: 266, sh: 266, ua: 235, fa: 140, ft: 175 } },
    dips: { eq: [{ at: 'W', k: 'handle' }], a: { root: 'P', x: 50, y: 62, t: 8, th: 175, sh: 230, ua: 180, fa: 180 }, b: { root: 'P', x: 50, y: 72, t: 25, th: 170, sh: 230, ua: 245, fa: 165 } },
    ohp: { eq: [{ at: 'W', k: 'plate' }], a: S({ ua: 165, fa: 8 }, STAND), b: S({ ua: 3, fa: 0 }, STAND) },
    dbohp: { st: BOX, eq: [{ at: 'W', k: 'db' }], a: S({ ua: 195, fa: 5 }, SIT), b: S({ ua: 5, fa: 0 }, SIT) },
    lateral: { front: 1, eq: [{ at: 'W', k: 'db' }], a: S({ ua: 170, fa: 172 }, STAND), b: S({ ua: 95, fa: 100 }, STAND) },
    facepull: { cable: [96, 24], a: S({ ua: 85, fa: 85 }, STAND), b: S({ ua: 268, fa: 20 }, STAND) },
    row: { eq: [{ at: 'W', k: 'plate' }], a: S({ sh: 192, th: 160, t: 62, ua: 180, fa: 180 }, STAND), b: S({ sh: 192, th: 160, t: 62, ua: 250, fa: 165 }, STAND) },
    dbrow: { st: '<rect x="52" y="60" width="40" height="5" rx="2"/><rect x="80" y="65" width="5" height="25"/>', eq: [{ at: 'W', k: 'db' }],
      a: S({ x: 38, sh: 188, th: 165, t: 80, ua: 180, fa: 180 }, STAND), b: S({ x: 38, sh: 188, th: 165, t: 80, ua: 245, fa: 160 }, STAND) },
    cablerow: { cable: [96, 70], st: '<rect x="20" y="74" width="34" height="4" rx="2"/>', a: { root: 'P', x: 34, y: 72, t: 25, th: 85, sh: 100, ft: 0, ua: 90, fa: 92 }, b: { root: 'P', x: 34, y: 72, t: 0, th: 85, sh: 100, ft: 0, ua: 200, fa: 92 } },
    latpull: { cable: [52, 2], st: BOX, a: S({ t: 352, ua: 8, fa: 3 }, SIT), b: S({ t: 345, ua: 195, fa: 10 }, SIT) },
    pullup: { st: BAR_TOP(5), a: { root: 'P', x: 50, y: 56, t: 0, th: 180, sh: 200, ua: 0, fa: 0 }, b: { root: 'P', x: 50, y: 31, t: 0, th: 178, sh: 205, ua: 198, fa: 12 } },
    curl: { eq: [{ at: 'W', k: 'db' }], a: S({}, STAND), b: S({ ua: 182, fa: 25 }, STAND) },
    triceps: { cable: [62, 2], a: S({ t: 8, ua: 175, fa: 25 }, STAND), b: S({ t: 8, ua: 178, fa: 178 }, STAND) },
    plank: { a: { root: 'P', x: 52, y: 72, t: 82, th: 262, sh: 262, ua: 180, fa: 92, ft: 178 }, b: { root: 'P', x: 52, y: 71, t: 82, th: 261, sh: 262, ua: 180, fa: 92, ft: 178 } },
    deadbug: { a: { root: 'P', x: 56, y: 82, t: 270, th: 0, sh: 90, ua: 0, fa: 0 }, b: { root: 'P', x: 56, y: 82, t: 270, th: 75, sh: 82, ua: 275, fa: 272 } },
    hlr: { st: BAR_TOP(5), a: { root: 'P', x: 50, y: 56, t: 0, th: 180, sh: 180, ua: 0, fa: 0 }, b: { root: 'P', x: 50, y: 56, t: 352, th: 88, sh: 88, ft: 0, ua: 5, fa: 0 } },
    zone2: { dur: 1.4, a: { root: 'P', x: 50, y: 55, t: 3, th: 160, sh: 182, th2: 202, sh2: 200, ua: 160, fa: 120 }, b: { root: 'P', x: 50, y: 55, t: 3, th: 202, sh: 200, th2: 160, sh2: 182, ua: 205, fa: 160 } },
    interval: { dur: 0.8, st: '<path d="M10 90 L90 82" stroke-width="2"/>', a: { root: 'P', x: 50, y: 52, t: 12, th: 130, sh: 200, th2: 215, sh2: 245, ua: 140, fa: 60 }, b: { root: 'P', x: 50, y: 52, t: 12, th: 215, sh: 245, th2: 130, sh2: 200, ua: 220, fa: 150 } },
    frontraise: { eq: [{ at: 'W', k: 'db' }], a: S({ ua: 175, fa: 178 }, STAND), b: S({ ua: 92, fa: 90 }, STAND) },
    chestpress: { st: '<rect x="30" y="64" width="26" height="5" rx="2"/><rect x="40" y="69" width="5" height="21"/><rect x="28" y="30" width="5" height="36" rx="2"/>', a: S({ ua: 200, fa: 90 }, SIT), b: S({ ua: 95, fa: 92 }, SIT) },
    kb: { eq: [{ at: 'W', k: 'db' }], a: S({ sh: 190, th: 150, t: 70, ua: 200, fa: 200 }, STAND), b: S({ ua: 90, fa: 90 }, STAND) },
  };

  const f1 = n => Math.round(n * 10) / 10;
  const SPL = 'calcMode="spline" keyTimes="0;0.5;1" keySplines=".45 0 .55 1;.45 0 .55 1" repeatCount="indefinite"';

  // 비슷한 동작은 기존 그림을 같이 쓴다
  const ALIAS = {"dbfly": "dbbench", "cablefly": "chestpress", "pecdeck": "chestpress", "inclpush": "pushup", "chinup": "pullup", "sapull": "latpull", "invrow": "cablerow", "backext": "rdl", "shrug": "rdl", "arnold": "dbohp", "reardelt": "facepull", "cablelat": "lateral", "hammer": "curl", "preacher": "curl", "cablecurl": "curl", "skull": "dbbench", "ohtri": "dbohp", "cgbench": "bench", "frontsq": "squat", "stepup": "lunge", "sumodl": "deadlift", "hipabd": "legext", "hack": "squat", "sideplank": "plank", "crunch": "deadbug", "pallof": "facepull", "abwheel": "plank", "mtclimb": "plank", "stair": "zone2", "rope": "interval", "burpee": "pushup", "cycle": "interval"};
  function svg(id, opts = {}) {
    const fig = FIG[id] || FIG[ALIAS[id]];
    if (!fig) return '';
    const dur = `${fig.dur || 2.6}s`;
    const A = solve(fig.a), B = solve(fig.b);
    const anim = (attr, a, b) => (Math.abs(a - b) < 0.05 ? `${attr}="${f1(a)}"` : `${attr}="${f1(a)}"`);
    const kids = (attr, a, b) => (Math.abs(a - b) < 0.05 ? '' : `<animate attributeName="${attr}" values="${f1(a)};${f1(b)};${f1(a)}" dur="${dur}" ${SPL}/>`);
    const line = (p, q, cls) => {
      const a1 = A[p], a2 = A[q], b1 = B[p], b2 = B[q];
      return `<line class="${cls || ''}" ${anim('x1', a1[0])} ${anim('y1', a1[1])} ${anim('x2', a2[0])} ${anim('y2', a2[1])}>${kids('x1', a1[0], b1[0])}${kids('y1', a1[1], b1[1])}${kids('x2', a2[0], b2[0])}${kids('y2', a2[1], b2[1])}</line>`;
    };
    const circ = (p, r, cls, dx = 0) => `<circle class="${cls}" r="${r}" cx="${f1(A[p][0] + dx)}" cy="${f1(A[p][1])}">${kids('cx', A[p][0] + dx, B[p][0] + dx)}${kids('cy', A[p][1], B[p][1])}</circle>`;
    // 앞에서 본 모습: 엉덩이 x 기준으로 좌우 대칭 복제
    const mirror = j => { const c = j.P[0], o = {}; for (const k in j) o[k] = [2 * c - j[k][0], j[k][1]]; return o; };
    let body = '';
    if (fig.front) {
      const MA = mirror(A), MB = mirror(B);
      const ml = (p, q) => `<line ${anim('x1', MA[p][0])} ${anim('y1', MA[p][1])} ${anim('x2', MA[q][0])} ${anim('y2', MA[q][1])}>${kids('x1', MA[p][0], MB[p][0])}${kids('y1', MA[p][1], MB[p][1])}${kids('x2', MA[q][0], MB[q][0])}${kids('y2', MA[q][1], MB[q][1])}</line>`;
      // 앞모습 다리는 조금 벌려 세운다
      A.K[0] += 4; A.A[0] += 5; A.T = [A.A[0] + 3, A.A[1]]; B.K[0] += 4; B.A[0] += 5; B.T = [B.A[0] + 3, B.A[1]];
      const MA2 = mirror(A), MB2 = mirror(B);
      const ml2 = (p, q) => `<line x1="${f1(MA2[p][0])}" y1="${f1(MA2[p][1])}" x2="${f1(MA2[q][0])}" y2="${f1(MA2[q][1])}"/>`;
      body += ml2('P', 'K') + ml2('K', 'A') + ml('S', 'E') + ml('E', 'W');
      if (fig.eq) body += `<circle class="eq" r="3.2" cx="${f1(MA.W[0])}" cy="${f1(MA.W[1])}">${kids('cx', MA.W[0], MB.W[0])}${kids('cy', MA.W[1], MB.W[1])}</circle>`;
    }
    const far = A.K2 ? line('P', 'K2', 'far') + line('K2', 'A2', 'far') + line('A2', 'T2', 'far') : '';
    const cable = fig.cable ? `<line class="cable" x1="${fig.cable[0]}" y1="${fig.cable[1]}" ${anim('x2', A.W[0])} ${anim('y2', A.W[1])}>${kids('x2', A.W[0], B.W[0])}${kids('y2', A.W[1], B.W[1])}</line>` : '';
    body += far + line('P', 'K') + line('K', 'A') + line('A', 'T') + line('P', 'S') + line('S', 'E') + line('E', 'W') + circ('H', 5.5, 'head');
    const eq = (fig.eq || []).map(e => {
      if (fig.front) return circ(e.at, 3.2, 'eq', 0);
      if (e.k === 'plate') return circ(e.at, 6.5, 'eq');
      if (e.k === 'db') return circ(e.at, 3.6, 'eq');
      if (e.k === 'pad') return circ(e.at, 3, 'eq');
      return circ(e.at, 2.2, 'eq');
    }).join('');
    const ground = fig.front || !/^(pullup|hlr|dips)$/.test(id) ? '<line class="gnd" x1="2" y1="91.5" x2="98" y2="91.5"/>' : '';
    return `<svg class="fig" viewBox="0 0 100 100" role="img" aria-label="${opts.label || ''}"><g class="st">${fig.st || ''}</g>${ground}${cable}<g class="body">${body}</g>${eq}</svg>`;
  }

  return { FIG, ALIAS, svg, solve };
});
