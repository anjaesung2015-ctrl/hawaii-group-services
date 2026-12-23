'use strict';
const $ = (s, r = document) => r.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const T = {
  ko: {
    app: '레슨 출석', hello: '{n}님', start: '등록일', count: '전체 {t}회 중 {d}회 완료, {l}회 남음',
    go: '오늘 레슨 참여하기', done_today: '✓ 오늘 출석 완료', low: '곧 끝나요', renew_need: '재등록이 필요합니다',
    history: '출석 기록', none: '아직 없어요', prior: '이전에 진행한 {n}회 포함', bank: '레슨비 계좌', fee: '레슨비', copy: '복사', copied: '복사했어요',
    no_bank: '계좌는 센터에 문의해 주세요', bad_link: '링크가 올바르지 않아요. 센터에 새 링크를 요청해 주세요.', net: '인터넷 연결을 확인하고 다시 눌러 주세요', retry: '다시 시도',
    login: '로그인', id: '아이디', pw: '비밀번호', enter: '들어가기', logout: '로그아웃', bad_login: '아이디나 비밀번호가 맞지 않아요', locked: '여러 번 틀렸어요. 15분 뒤에 다시 해 주세요.',
    weak: '지금 비밀번호는 널리 알려진 기본값이에요. 새 비밀번호로 바꿔 주세요.', change_pw: '비밀번호 바꾸기', later: '나중에', first_pw: '처음 로그인하셨어요. 앞으로 쓸 비밀번호를 정해 주세요.', boss_only: '대표만 할 수 있어요', cur_pw: '지금 비밀번호', new_pw: '새 비밀번호 (8자 이상)', bad_current: '지금 비밀번호가 맞지 않아요', weak_new: '8자 이상, 지금과 다른 비밀번호로 해 주세요', pw_ok: '비밀번호를 바꿨어요',
    attention: '확인이 필요한 사람', attention_none: '지금은 없어요', today_list: '오늘 출석', students: '레슨생', add: '+ 레슨생 등록', search: '이름이나 연락처 찾기', show_hidden: '숨긴 사람 보기', hide_hidden: '숨긴 사람 빼기',
    left_n: '{n}회 남음', zero: '횟수 끝남', unpaid: '미입금', paid: '입금 완료', hidden: '숨김',
    name: '이름', phone: '연락처', total: '총 횟수', prior_done: '이미 진행한 횟수', paid_q: '입금했어요', save: '저장', close: '닫기', cancel_btn: '취소',
    came: '온 날 체크', cal_help: '온 날을 누르면 체크돼요. 다시 누르면 취소할 수 있어요.', cal_prior: '이미 진행한 횟수 중 날짜를 안 적은 것이 {n}회 있어요. {d} 전 날짜를 누르면 횟수는 그대로이고 날짜만 채워져요.', filled: '날짜를 채웠어요 (횟수는 그대로)', prev_m: '이전 달', next_m: '다음 달', before_start: '등록일보다 앞 날짜예요', invite: '초대 보내기', invite_who: '누구에게 보낼까요?', invite_none: '먼저 레슨생을 등록하면 초대를 보낼 수 있어요.', invite_copied: '초대 문구를 복사했어요. 카카오톡에 붙여넣으세요.', link: '개인 링크 복사', attend: '오늘 출석 처리', renew: '재등록', edit: '정보 수정', cancel_att: '출석 취소', cancel_q: '{d} 출석을 취소할까요?', yes: '네',
    renew_note: '예전 기록은 그대로 남고 새 횟수로 시작해요.', renew_left: '남은 {n}회는 자동으로 넘어가지 않아요. 필요하면 새 횟수에 더해 적어 주세요.',
    new_link: '새 링크로 바꾸기', new_link_q: '예전 링크는 바로 못 쓰게 돼요. 새 링크로 바꿀까요?', hide: '목록에서 숨기기', hide_q: '목록에서 숨기고 개인 링크를 막을까요? 기록은 남고, 언제든 되돌릴 수 있어요.', unhide: '다시 보이기',
    old_terms: '이전 등록', logs: '변경 기록', by_student: '본인', by_admin: '대표', bank_edit: '계좌 정보', bank_name: '은행', bank_account: '계좌번호', bank_holder: '예금주', saved: '저장했어요', attended: '출석 처리했어요', already: '이미 그날 출석했어요',
    L_register: '등록', L_edit: '수정', L_attend: '출석', L_cancel: '출석 취소', L_renew: '재등록', L_hide: '숨김', L_show: '다시 보이기', L_new_link: '새 링크',
    bad_name: '이름을 적어 주세요', bad_phone: '연락처가 너무 길어요', bad_total: '총 횟수를 1 이상 숫자로 적어 주세요', bad_prior: '이미 진행한 횟수를 확인해 주세요', bad_fee: '레슨비를 숫자로 적어 주세요', bad_dates: '날짜를 확인해 주세요', total_below_done: '총 횟수가 이미 완료한 횟수보다 적어요', no_left: '남은 횟수가 없어요. 재등록해 주세요.', bad_bank: '계좌 정보가 너무 길어요', server: '문제가 생겼어요. 다시 해 주세요.',
  },
  mn: {
    app: 'Хичээлийн ирц', hello: '{n}', start: 'Бүртгүүлсэн', count: 'Нийт {t} удаагаас {d} хийсэн, {l} үлдсэн',
    go: 'Өнөөдрийн хичээлд ирлээ', done_today: '✓ Өнөөдрийн ирц бүртгэгдсэн', low: 'Удахгүй дуусна', renew_need: 'Дахин бүртгүүлэх шаардлагатай',
    history: 'Ирцийн бүртгэл', none: 'Одоогоор алга', prior: 'Өмнө хийсэн {n} удаа орсон', bank: 'Төлбөрийн данс', fee: 'Хичээлийн төлбөр', copy: 'Хуулах', copied: 'Хууллаа',
    no_bank: 'Дансны мэдээллийг төвөөс асууна уу', bad_link: 'Холбоос буруу байна. Төвөөс шинэ холбоос аваарай.', net: 'Интернэт холболтоо шалгаад дахин дарна уу', retry: 'Дахин оролдох',
    login: 'Нэвтрэх', id: 'Нэвтрэх нэр', pw: 'Нууц үг', enter: 'Нэвтрэх', logout: 'Гарах', bad_login: 'Нэвтрэх нэр эсвэл нууц үг буруу байна', locked: 'Олон удаа буруу оруулсан. 15 минутын дараа дахин оролдоно уу.',
    weak: 'Одоогийн нууц үг нь анхдагч, амархан таагдах нууц үг байна. Шинээр солино уу.', change_pw: 'Нууц үг солих', later: 'Дараа', first_pw: 'Анх удаа нэвтэрлээ. Цаашид ашиглах нууц үгээ тохируулна уу.', boss_only: 'Зөвхөн захирал хийх боломжтой', cur_pw: 'Одоогийн нууц үг', new_pw: 'Шинэ нууц үг (8-аас дээш тэмдэгт)', bad_current: 'Одоогийн нууц үг буруу байна', weak_new: '8-аас дээш тэмдэгттэй, өөр нууц үг оруулна уу', pw_ok: 'Нууц үг солигдлоо',
    attention: 'Анхаарах хүмүүс', attention_none: 'Одоогоор алга', today_list: 'Өнөөдрийн ирц', students: 'Сурагчид', add: '+ Сурагч бүртгэх', search: 'Нэр эсвэл утсаар хайх', show_hidden: 'Нуусан хүмүүсийг харах', hide_hidden: 'Нуусан хүмүүсийг хасах',
    left_n: '{n} үлдсэн', zero: 'Удаа дууссан', unpaid: 'Төлөөгүй', paid: 'Төлсөн', hidden: 'Нуусан',
    name: 'Нэр', phone: 'Утас', total: 'Нийт удаа', prior_done: 'Өмнө хийсэн удаа', paid_q: 'Төлбөр төлсөн', save: 'Хадгалах', close: 'Хаах', cancel_btn: 'Болих',
    came: 'Ирсэн өдрийг тэмдэглэх', cal_help: 'Ирсэн өдөр дээр дарж тэмдэглэнэ. Дахин дарвал цуцалж болно.', cal_prior: 'Өмнө хийсэн удаанаас {n} нь огноогүй байна. {d}-ээс өмнөх өдрийг дарвал удаа өөрчлөгдөхгүй, зөвхөн огноо нэмэгдэнэ.', filled: 'Огноо нэмэгдлээ (удаа хэвээр)', prev_m: 'Өмнөх сар', next_m: 'Дараах сар', before_start: 'Бүртгүүлсэн өдрөөс өмнөх огноо байна', invite: 'Урилга илгээх', invite_who: 'Хэнд илгээх вэ?', invite_none: 'Эхлээд сурагчаа бүртгэвэл урилга илгээх боломжтой.', invite_copied: 'Урилгыг хууллаа. Чатдаа буулгана уу.', link: 'Хувийн холбоос хуулах', attend: 'Өнөөдрийн ирц бүртгэх', renew: 'Дахин бүртгэх', edit: 'Мэдээлэл засах', cancel_att: 'Ирц цуцлах', cancel_q: '{d}-ний ирцийг цуцлах уу?', yes: 'Тийм',
    renew_note: 'Өмнөх бүртгэл хэвээр үлдэж, шинэ удаагаар эхэлнэ.', renew_left: 'Үлдсэн {n} удаа автоматаар шилжихгүй. Шаардлагатай бол шинэ тоон дээр нэмж бичнэ үү.',
    new_link: 'Холбоос шинэчлэх', new_link_q: 'Хуучин холбоос шууд ажиллахаа болино. Шинэчлэх үү?', hide: 'Жагсаалтаас нуух', hide_q: 'Жагсаалтаас нууж, хувийн холбоосыг хаах уу? Бүртгэл үлдэх бөгөөд буцааж болно.', unhide: 'Буцааж харуулах',
    old_terms: 'Өмнөх бүртгэл', logs: 'Өөрчлөлтийн түүх', by_student: 'Өөрөө', by_admin: 'Захирал', bank_edit: 'Дансны мэдээлэл', bank_name: 'Банк', bank_account: 'Дансны дугаар', bank_holder: 'Данс эзэмшигч', saved: 'Хадгаллаа', attended: 'Ирц бүртгэгдлээ', already: 'Тэр өдрийн ирц бүртгэгдсэн байна',
    L_register: 'Бүртгэсэн', L_edit: 'Зассан', L_attend: 'Ирц', L_cancel: 'Ирц цуцалсан', L_renew: 'Дахин бүртгэсэн', L_hide: 'Нуусан', L_show: 'Буцааж харуулсан', L_new_link: 'Шинэ холбоос',
    bad_name: 'Нэрээ бичнэ үү', bad_phone: 'Утасны дугаар хэт урт байна', bad_total: 'Нийт удааг 1-ээс дээш тоогоор бичнэ үү', bad_prior: 'Өмнө хийсэн удааг шалгана уу', bad_fee: 'Төлбөрийг тоогоор бичнэ үү', bad_dates: 'Огноог шалгана уу', total_below_done: 'Нийт удаа нь хийсэн тооноос бага байна', no_left: 'Үлдсэн удаа алга. Дахин бүртгэнэ үү.', bad_bank: 'Дансны мэдээлэл хэт урт байна', server: 'Алдаа гарлаа. Дахин оролдоно уу.',
  },
};
const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch { /* 저장 불가 */ } } };
let lang = store.get('lesson_lang') || ((navigator.language || '').toLowerCase().startsWith('ko') ? 'ko' : 'mn');
const t = (k, p = {}) => (T[lang][k] ?? k).replace(/\{(\w+)\}/g, (_, x) => p[x]);
const errText = (e) => (T[lang][e.code] ? t(e.code) : t('server'));
function setupLang(render) {
  const draw = () => {
    document.documentElement.lang = lang;
    $('#lang').innerHTML = [['ko', '한국어'], ['mn', 'Монгол']].map(([k, n]) => `<button type="button" data-l="${k}" class="${k === lang ? 'on' : ''}" aria-pressed="${k === lang}">${n}</button>`).join('');
    document.querySelectorAll('[data-t]').forEach((e) => { e.textContent = t(e.dataset.t); });
  };
  $('#lang').onclick = (e) => { const l = e.target.dataset.l; if (l) { lang = l; store.set('lesson_lang', l); draw(); render(); } };
  draw();
}
async function api(url, method = 'GET', body) {
  let r;
  try { r = await fetch(url, { method, headers: method === 'GET' ? {} : { 'Content-Type': 'application/json' }, body: method === 'GET' ? undefined : JSON.stringify(body || {}) }); }
  catch { throw Object.assign(new Error('net'), { code: 'net' }); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(d.error), { code: d.error || 'server', status: r.status });
  return d;
}
let toastTimer;
function toast(m) { const e = $('#toast'); e.textContent = m; if (e.showPopover) { if (e.matches(':popover-open')) e.hidePopover(); e.showPopover(); } e.classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => { e.classList.remove('on'); if (e.hidePopover && e.matches(':popover-open')) e.hidePopover(); }, 2600); }
async function copy(text, msg = 'copied') {
  try { await navigator.clipboard.writeText(text); }
  catch {
    const a = document.createElement('textarea'); a.value = text; a.style.position = 'fixed'; a.style.opacity = '0';
    (document.querySelector('dialog[open]') || document.body).append(a); a.select(); document.execCommand('copy'); a.remove();
  }
  toast(t(msg));
}
const money = (n) => Number(n).toLocaleString('en-US') + '₮';
const md = (d) => `${+d.slice(5, 7)}/${+d.slice(8, 10)}`;
