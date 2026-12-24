'use strict';
// 2026-12-24 대표 요청: 테무진(센터-카운터) 평일 체크리스트 + 센터 청소 기계 청소 ①②③을 테무진에게 옮김
//   업무표만 바꾼다. node tools/checklist-temuujin-20261224.js <staff.db> <시작일>  (checklist-20261224.js 다음에)
const JOB = '센터-카운터';
const ROWS = [
  ['월~금', '매점 진열·청소, 유통기한 확인', 'Хүнсний мухлагийн барааг өрж, цэвэрлэх, хугацааг шалгах', 'req'],
  ['월~금', '주변 공장·회사 3곳에 대회·대관 연락하고 기록', 'Ойролцоох 3 үйлдвэр, компанид тэмцээн, талбай түрээсийн санал тавьж, бүртгэх', 'contact'],
  ['월·수·금', '가장자리 빗자루 → 큰 기계로 코트·로비 청소 → 기계 비우기·충전', 'Захыг шүүрдэх → том машинаар талбай, лоббиг цэвэрлэх → машиныг суллаж, цэнэглэх', 'two'],
  ['화', '지난주 매점 판매 상위 5개, 하위 5개', 'Өнгөрсөн 7 хоногт мухлагт хамгийн их, хамгийн бага зарагдсан 5, 5 бараа', 'sales'],
  ['목', '볼·네트·골대·점수판 점검, 작은 수리, 고장은 사진 보고', 'Бөмбөг, тор, хаалга, онооны самбарыг шалгах, жижиг засвар хийх, эвдрэлийг зургаар мэдэгдэх', 'inspect'],
  ['금', '주말 대회 세팅, 매점 물건 채우기', 'Амралтын өдрийн тэмцээний бэлтгэл хийх, мухлагийн барааг дүүргэх', 'pair'],
];
function apply(db, start) {
  const chk = require('../checklist')(db), out = [];
  db.transaction(() => {
    for (const [when, ko, mn, photo] of ROWS) {
      if (chk.job(JOB).tasks.some(t => t.ko === ko)) { out.push(['이미 있음', JOB, ko]); continue; }
      const r = chk.addTask(JOB, { when, ko, mn, photo, start }, '대표 요청');
      if (r.error) throw new Error(ko + ': ' + r.error);
      out.push(['추가', JOB, ko]);
    }
    for (const t of chk.job('센터-청소').tasks.filter(t => /^[①②③] /.test(t.ko))) {
      const r = chk.removeTask('센터-청소', t.ko, start);
      if (r.error) throw new Error(t.ko + ': ' + r.error);
      out.push(['옮김', '센터-청소', t.ko]);
    }
  })();
  return out;
}
module.exports = { apply, ROWS };
if (require.main === module) {
  const [, , file, start] = process.argv;
  if (!file || !/^\d{4}-\d{2}-\d{2}$/.test(start || '')) { console.error('사용: node tools/checklist-temuujin-20261224.js <db> <시작일>'); process.exit(1); }
  const db = new (require('better-sqlite3'))(file, { fileMustExist: true });
  for (const r of apply(db, start)) console.log(r.join(' | '));
  db.close();
}
