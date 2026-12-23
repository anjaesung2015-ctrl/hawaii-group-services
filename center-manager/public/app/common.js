'use strict';
const $ = (s, r = document) => r.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const T = {
  ko: {
    elite: '선수반', lesson: '레슨', by_count: '횟수로', by_period: '기간으로', all_list: '전체 명단', end: '종료일', period: '기간', n_months: '{n}개월', days_left: '{n}일 남음', att_n: '출석 {n}회', period_end: '기간 끝남', not_yet: '시작 전', go_elite: '오늘 훈련 참여하기', starts_on: '{d}부터 시작해요', bad_end: '종료일을 시작일과 같거나 뒤로 정해 주세요', out_period: '등록 기간이 아닌 날짜예요', period_over: '등록 기간이 끝났어요. 재등록해 주세요.', not_started: '아직 시작 전이에요', period_att: '새 기간 밖에 이미 출석한 날이 있어요. 그 출석을 먼저 취소해 주세요.',
    note: '특이사항', note_private: '레슨생에게는 안 보여요', note_add: '특이사항 적기', note_edit: '특이사항 고치기', L_note: '특이사항', bad_note: '특이사항은 1000자까지 적을 수 있어요',
    join: '선생님 가입', teacher: '담당 선생님', teacher_pick: '선생님을 고르세요', bad_teacher: '담당 선생님을 골라 주세요', members_off: '이 화면은 선생님만 볼 수 있어요', join_help: '선생님만 가입할 수 있어요.', join_id: '아이디 (영어·숫자 4자 이상)', join_pw: '비밀번호 (8자 이상)', join_pw2: '비밀번호 한 번 더', join_mismatch: '비밀번호 두 칸이 서로 달라요', join_send: '가입 신청', join_ok: '신청했어요. 대표님이 승인하면 아이디와 비밀번호로 들어올 수 있어요.', to_login: '로그인으로', pending: '아직 대표님 승인을 기다리고 있어요', bad_id: '아이디는 영어와 숫자로 4~20자예요', id_taken: '이미 있는 아이디예요. 다른 아이디로 해 주세요.', weak_join: '비밀번호는 8자 이상, 쉽지 않은 것으로 정해 주세요', bad_join_phone: '연락처를 숫자로 적어 주세요', join_many: '신청이 너무 많아요. 한 시간 뒤에 다시 해 주세요.', signups: '가입 신청', approve: '승인', reject: '거절', approve_q: '{n} 선생님의 가입을 승인할까요? 본인이 등록한 레슨생만 볼 수 있어요.', reject_q: '{n} 님의 신청을 거절하고 지울까요?', approved: '승인했어요', rejected: '거절했어요',
    owe: '미수금', owe_sum: '받을 돈', owe_none: '받을 돈이 없어요', got_paid: '입금 확인', paid_ask: '{n}님에게 {m} 받으셨나요?', no_fee: '금액 안 적음', n_times: '{n}회', L_paid: '입금 확인',
    app: '레슨 출석', hello: '{n}님', start: '등록일', count: '전체 {t}회 중 {d}회 완료, {l}회 남음',
    go: '오늘 레슨 참여하기', done_today: '✓ 오늘 출석 완료', low: '곧 끝나요', renew_need: '재등록이 필요합니다',
    history: '출석 기록', none: '아직 없어요', prior: '이전에 진행한 {n}회 포함', bank: '레슨비 계좌', fee: '레슨비', copy: '복사', copied: '복사했어요',
    no_bank: '계좌는 센터에 문의해 주세요', bad_link: '링크가 올바르지 않아요. 센터에 새 링크를 요청해 주세요.', net: '인터넷 연결을 확인하고 다시 눌러 주세요', retry: '다시 시도',
    login: '로그인', id: '아이디', pw: '비밀번호', enter: '들어가기', logout: '로그아웃', bad_login: '아이디나 비밀번호가 맞지 않아요', locked: '여러 번 틀렸어요. 15분 뒤에 다시 해 주세요.',
    change_pw: '비밀번호 바꾸기', first_pw: '처음 로그인하셨어요. 앞으로 쓸 비밀번호를 정해 주세요.', boss_only: '대표·매니저만 할 수 있어요', cur_pw: '지금 비밀번호', new_pw: '새 비밀번호 (8자 이상)', again_pw: '새 비밀번호 한 번 더', pw_mismatch: '새 비밀번호 두 칸이 서로 달라요', bad_current: '지금 비밀번호가 맞지 않아요', weak_new: '8자 이상, 지금과 다른 비밀번호로 해 주세요', pw_ok: '비밀번호를 바꿨어요',
    attention: '확인이 필요한 사람', attention_none: '지금은 없어요', today_list: '오늘 출석', students: '레슨생', add: '+ 레슨생·선수 등록', search: '이름이나 연락처 찾기', show_hidden: '숨긴 사람 보기', hide_hidden: '숨긴 사람 빼기',
    left_n: '{n}회 남음', zero: '횟수 끝남', paid: '입금 완료', hidden: '숨김',
    name: '이름', phone: '연락처', total: '총 횟수', prior_done: '이미 진행한 횟수', paid_q: '전부 입금했어요', owed_help: '일부만 받았으면 남은 돈을 적어 주세요', bad_owed: '미수금은 레슨비보다 클 수 없어요', part: '레슨비 {a} 중 {b} 받음', income: '입금된 금액', income_all: '전체', income_only: '대표·매니저에게만 보여요', income_mine: '내 레슨생에게 받은 금액이에요', save: '저장', close: '닫기', cancel_btn: '취소',
    came: '온 날 체크', cal_help: '온 날을 누르면 체크돼요. 다시 누르면 취소할 수 있어요.', cal_prior: '이미 진행한 횟수 중 날짜를 안 적은 것이 {n}회 있어요. {d} 전 날짜를 누르면 횟수는 그대로이고 날짜만 채워져요.', filled: '날짜를 채웠어요 (횟수는 그대로)', prev_m: '이전 달', next_m: '다음 달', before_start: '등록일보다 앞 날짜예요', invite: '초대 보내기', invite_who: '누구에게 보낼까요?', invite_none: '먼저 레슨생을 등록하면 초대를 보낼 수 있어요.', invite_copied: '초대 문구를 복사했어요. 카카오톡에 붙여넣으세요.', link: '개인 링크 복사', attend: '오늘 출석 처리', renew: '재등록', edit: '정보 수정', cancel_att: '출석 취소', cancel_q: '{d} 출석을 취소할까요?', yes: '네',
    renew_note: '예전 기록은 그대로 남고 새로 시작해요.', renew_left: '남은 {n}회는 자동으로 넘어가지 않아요. 필요하면 새 횟수에 더해 적어 주세요.',
    new_link: '새 링크로 바꾸기', new_link_q: '예전 링크는 바로 못 쓰게 돼요. 새 링크로 바꿀까요?', hide: '목록에서 숨기기', hide_q: '목록에서 숨길까요? 기록은 남고, 언제든 되돌릴 수 있어요.', unhide: '다시 보이기',
    old_terms: '이전 등록', logs: '변경 기록', by_student: '본인', by_admin: '대표', by_manager: '매니저', bank_edit: '계좌 정보', bank_name: '은행', bank_account: '계좌번호', bank_holder: '예금주', saved: '저장했어요', attended: '출석 처리했어요', already: '이미 그날 출석했어요',
    L_register: '등록', L_edit: '수정', L_attend: '출석', L_cancel: '출석 취소', L_renew: '재등록', L_hide: '숨김', L_show: '다시 보이기', L_new_link: '새 링크',
    bad_name: '이름을 적어 주세요', bad_phone: '연락처가 너무 길어요', bad_total: '총 횟수를 1 이상 숫자로 적어 주세요', bad_prior: '이미 진행한 횟수를 확인해 주세요', bad_fee: '레슨비를 숫자로 적어 주세요', bad_dates: '날짜를 확인해 주세요', total_below_done: '총 횟수가 이미 완료한 횟수보다 적어요', no_left: '남은 횟수가 없어요. 재등록해 주세요.', bad_bank: '계좌 정보가 너무 길어요', server: '문제가 생겼어요. 다시 해 주세요.',
  },
  mn: {
    elite: 'Тамирчны анги', lesson: 'Хичээл', by_count: 'Удаагаар', by_period: 'Хугацаагаар', all_list: 'Бүх жагсаалт', end: 'Дуусах өдөр', period: 'Хугацаа', n_months: '{n} сар', days_left: '{n} өдөр үлдсэн', att_n: 'Ирц {n}', period_end: 'Хугацаа дууссан', not_yet: 'Эхлээгүй', go_elite: 'Өнөөдрийн бэлтгэлд ирлээ', starts_on: '{d}-нд эхэлнэ', bad_end: 'Дуусах өдрийг эхлэх өдрөөс хойш сонгоно уу', out_period: 'Бүртгэлийн хугацаанаас гадуур өдөр байна', period_over: 'Бүртгэлийн хугацаа дууссан. Дахин бүртгэнэ үү.', not_started: 'Хараахан эхлээгүй байна', period_att: 'Шинэ хугацаанаас гадуур ирц бүртгэгдсэн байна. Эхлээд тэр ирцийг цуцална уу.',
    note: 'Тэмдэглэл', note_private: 'Сурагчид харагдахгүй', note_add: 'Тэмдэглэл бичих', note_edit: 'Тэмдэглэл засах', L_note: 'Тэмдэглэл', bad_note: 'Тэмдэглэл 1000 тэмдэгтээс хэтрэхгүй байх ёстой',
    join: 'Багш бүртгүүлэх', teacher: 'Хариуцсан багш', teacher_pick: 'Багшаа сонгоно уу', bad_teacher: 'Хариуцсан багшаа сонгоно уу', members_off: 'Энэ хуудсыг зөвхөн багш нар харна', join_help: 'Зөвхөн багш бүртгүүлнэ.', join_id: 'Нэвтрэх нэр (латин үсэг, тоо, 4-өөс дээш)', join_pw: 'Нууц үг (8-аас дээш тэмдэгт)', join_pw2: 'Нууц үгээ дахин бичнэ үү', join_mismatch: 'Хоёр нууц үг таарахгүй байна', join_send: 'Хүсэлт илгээх', join_ok: 'Хүсэлт илгээгдлээ. Захирал зөвшөөрсний дараа нэвтрэх нэр, нууц үгээрээ орно.', to_login: 'Нэвтрэх рүү буцах', pending: 'Захирлын зөвшөөрлийг хүлээж байна', bad_id: 'Нэвтрэх нэр латин үсэг, тоогоор 4–20 тэмдэгт байна', id_taken: 'Ийм нэвтрэх нэр байна. Өөр нэр сонгоно уу.', weak_join: 'Нууц үг 8-аас дээш, амархан таагдахгүй байх ёстой', bad_join_phone: 'Утасны дугаараа тоогоор бичнэ үү', join_many: 'Хүсэлт хэт олон байна. Нэг цагийн дараа дахин оролдоно уу.', signups: 'Бүртгэлийн хүсэлт', approve: 'Зөвшөөрөх', reject: 'Татгалзах', approve_q: '{n} багшийн бүртгэлийг зөвшөөрөх үү? Зөвхөн өөрийн бүртгэсэн сурагчдыг харна.', reject_q: '{n}-ийн хүсэлтээс татгалзаж, устгах уу?', approved: 'Зөвшөөрлөө', rejected: 'Татгалзлаа',
    owe: 'Авлага', owe_sum: 'Авах мөнгө', owe_none: 'Авах мөнгө алга', got_paid: 'Төлсөн', paid_ask: '{n}: {m} төлсөн үү?', no_fee: 'Дүн бичээгүй', n_times: '{n} удаа', L_paid: 'Төлбөр орсон',
    app: 'Хичээлийн ирц', hello: '{n}', start: 'Бүртгүүлсэн', count: 'Нийт {t} удаагаас {d} хийсэн, {l} үлдсэн',
    go: 'Өнөөдрийн хичээлд ирлээ', done_today: '✓ Өнөөдрийн ирц бүртгэгдсэн', low: 'Удахгүй дуусна', renew_need: 'Дахин бүртгүүлэх шаардлагатай',
    history: 'Ирцийн бүртгэл', none: 'Одоогоор алга', prior: 'Өмнө хийсэн {n} удаа орсон', bank: 'Төлбөрийн данс', fee: 'Хичээлийн төлбөр', copy: 'Хуулах', copied: 'Хууллаа',
    no_bank: 'Дансны мэдээллийг төвөөс асууна уу', bad_link: 'Холбоос буруу байна. Төвөөс шинэ холбоос аваарай.', net: 'Интернэт холболтоо шалгаад дахин дарна уу', retry: 'Дахин оролдох',
    login: 'Нэвтрэх', id: 'Нэвтрэх нэр', pw: 'Нууц үг', enter: 'Нэвтрэх', logout: 'Гарах', bad_login: 'Нэвтрэх нэр эсвэл нууц үг буруу байна', locked: 'Олон удаа буруу оруулсан. 15 минутын дараа дахин оролдоно уу.',
    change_pw: 'Нууц үг солих', first_pw: 'Анх удаа нэвтэрлээ. Цаашид ашиглах нууц үгээ тохируулна уу.', boss_only: 'Зөвхөн захирал, менежер хийх боломжтой', cur_pw: 'Одоогийн нууц үг', new_pw: 'Шинэ нууц үг (8-аас дээш тэмдэгт)', again_pw: 'Шинэ нууц үгээ дахин бичнэ үү', pw_mismatch: 'Хоёр шинэ нууц үг таарахгүй байна', bad_current: 'Одоогийн нууц үг буруу байна', weak_new: '8-аас дээш тэмдэгттэй, өөр нууц үг оруулна уу', pw_ok: 'Нууц үг солигдлоо',
    attention: 'Анхаарах хүмүүс', attention_none: 'Одоогоор алга', today_list: 'Өнөөдрийн ирц', students: 'Сурагчид', add: '+ Сурагч·тамирчин бүртгэх', search: 'Нэр эсвэл утсаар хайх', show_hidden: 'Нуусан хүмүүсийг харах', hide_hidden: 'Нуусан хүмүүсийг хасах',
    left_n: '{n} үлдсэн', zero: 'Удаа дууссан', paid: 'Төлсөн', hidden: 'Нуусан',
    name: 'Нэр', phone: 'Утас', total: 'Нийт удаа', prior_done: 'Өмнө хийсэн удаа', paid_q: 'Төлбөр бүрэн төлсөн', owed_help: 'Хэсэгчлэн төлсөн бол үлдсэн дүнг бичнэ үү', bad_owed: 'Авлага төлбөрөөс их байж болохгүй', part: '{a}-аас {b} төлсөн', income: 'Орсон мөнгө', income_all: 'Нийт', income_only: 'Зөвхөн захирал, менежерт харагдана', income_mine: 'Миний сурагчдаас орсон мөнгө', save: 'Хадгалах', close: 'Хаах', cancel_btn: 'Болих',
    came: 'Ирсэн өдрийг тэмдэглэх', cal_help: 'Ирсэн өдөр дээр дарж тэмдэглэнэ. Дахин дарвал цуцалж болно.', cal_prior: 'Өмнө хийсэн удаанаас {n} нь огноогүй байна. {d}-ээс өмнөх өдрийг дарвал удаа өөрчлөгдөхгүй, зөвхөн огноо нэмэгдэнэ.', filled: 'Огноо нэмэгдлээ (удаа хэвээр)', prev_m: 'Өмнөх сар', next_m: 'Дараах сар', before_start: 'Бүртгүүлсэн өдрөөс өмнөх огноо байна', invite: 'Урилга илгээх', invite_who: 'Хэнд илгээх вэ?', invite_none: 'Эхлээд сурагчаа бүртгэвэл урилга илгээх боломжтой.', invite_copied: 'Урилгыг хууллаа. Чатдаа буулгана уу.', link: 'Хувийн холбоос хуулах', attend: 'Өнөөдрийн ирц бүртгэх', renew: 'Дахин бүртгэх', edit: 'Мэдээлэл засах', cancel_att: 'Ирц цуцлах', cancel_q: '{d}-ний ирцийг цуцлах уу?', yes: 'Тийм',
    renew_note: 'Өмнөх бүртгэл хэвээр үлдэж, шинээр эхэлнэ.', renew_left: 'Үлдсэн {n} удаа автоматаар шилжихгүй. Шаардлагатай бол шинэ тоон дээр нэмж бичнэ үү.',
    new_link: 'Холбоос шинэчлэх', new_link_q: 'Хуучин холбоос шууд ажиллахаа болино. Шинэчлэх үү?', hide: 'Жагсаалтаас нуух', hide_q: 'Жагсаалтаас нуух уу? Бүртгэл үлдэх бөгөөд буцааж болно.', unhide: 'Буцааж харуулах',
    old_terms: 'Өмнөх бүртгэл', logs: 'Өөрчлөлтийн түүх', by_student: 'Өөрөө', by_admin: 'Захирал', by_manager: 'Менежер', bank_edit: 'Дансны мэдээлэл', bank_name: 'Банк', bank_account: 'Дансны дугаар', bank_holder: 'Данс эзэмшигч', saved: 'Хадгаллаа', attended: 'Ирц бүртгэгдлээ', already: 'Тэр өдрийн ирц бүртгэгдсэн байна',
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
