'use strict';
// 영어 글자로 적은 몽골어 (2026-12-25: 직원이 「Bumbug tsewerleh」처럼 적어 번역이 안 됐다)
//   isLatMn = 그런 글인지 (영어 문장은 건드리지 않는다), toCyr = 번역기가 잘 알아듣게 키릴 글자로
//   ⚠ 알아보는 규칙(LAT_MN)은 public/tr.js 에도 같은 것이 있다 — 고치면 둘 다
const LAT_MN = /\b(?:[a-z]{2,}(?:leh|lah|loh|reh|rah|roh|ldeh|gch|lgsen|[lgr]san|lsen|lson|sniig|laa|jaa|naa|iin|iig|gui|uud|uudiig)|\w*(?:tsew|tsev|talbai|zaal|bumbug|bombog|ajil|hiih|hiis|baina|baigaa|unuudur|margaash|zurag)\w*)\b/i;
const isLatMn = s => !/[가-힣\u0400-\u04FF]/.test(s) && LAT_MN.test(s);
const WORDS = { bumbug: 'бөмбөг', bombog: 'бөмбөг', bumbuk: 'бөмбөг', hun: 'хүн', humuus: 'хүмүүс', udur: 'өдөр', unuudur: 'өнөөдөр', ugluu: 'өглөө', uguh: 'өгөх', ugsun: 'өгсөн', mungu: 'мөнгө', uzeh: 'үзэх', uzsen: 'үзсэн', tuluh: 'төлөх', bugd: 'бүгд', buh: 'бүх', huuhed: 'хүүхэд', und: 'үнд' };
const TWO = [['yo', 'ё'], ['yu', 'ю'], ['ya', 'я'], ['ye', 'е'], ['ts', 'ц'], ['ch', 'ч'], ['sh', 'ш'], ['kh', 'х'], ['ii', 'ий'], ['ai', 'ай'], ['ei', 'эй'], ['oi', 'ой'], ['ui', 'уй']];
const ONE = { a: 'а', b: 'б', c: 'ц', d: 'д', e: 'э', f: 'ф', g: 'г', h: 'х', i: 'и', j: 'ж', k: 'к', l: 'л', m: 'м', n: 'н', o: 'о', p: 'п', q: 'ч', r: 'р', s: 'с', t: 'т', u: 'у', v: 'в', w: 'в', x: 'х', y: 'ы', z: 'з' };
const toCyr = s => String(s).toLowerCase().replace(/[a-z]+/g, w => {
  if (WORDS[w]) return WORDS[w];
  let o = '';
  for (let i = 0; i < w.length;) { const d = TWO.find(([k]) => w.startsWith(k, i)); if (d) { o += d[1]; i += 2; } else o += ONE[w[i++]]; }
  return o;
});
module.exports = { isLatMn, toCyr, LAT_MN };
