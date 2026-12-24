// 🎤 음성 지시 (2026-12-24, 서버 voice.js) — 대표 화면 오른쪽 아래 버튼. 이름은 voc* (전역 충돌 방지)
//   말하기 → 글 → 받는 사람·몽골어 확인 → 5초 뒤 저절로 전송. 받는 사람을 모르거나 번역이 안 되면 저절로 보내지 않는다.
const VOC_SEC = 5;
const vocL = (ko, mn) => LANG === 'mn' ? mn : ko;
const voc = { rec: null, timer: null, d: null, text: '', run: 0 };
const vocEl = id => document.getElementById(id);

function vocSync() {   // 대표일 때만 버튼
  let b = vocEl('vocBtn');
  if (!state.isBoss) { if (b) b.remove(); vocClose(); return; }
  if (b) return;
  b = document.createElement('button');
  b.id = 'vocBtn'; b.type = 'button'; b.textContent = '🎤';
  b.setAttribute('aria-label', vocL('음성 지시', 'Дуугаар даалгах'));
  b.onclick = () => { vocOpen(); vocListen(); };
  document.body.appendChild(b);
}
function vocStop() { clearInterval(voc.timer); voc.timer = null; }
function vocQuiet() { const r = voc.rec; voc.rec = null; if (r) { r.onresult = r.onend = r.onerror = null; try { r.abort(); } catch (e) { /* 이미 끝남 */ } } }
function vocClose() { vocStop(); vocQuiet(); voc.run++; voc.d = null; voc.text = ''; const p = vocEl('vocPanel'); if (p) p.remove(); }
function vocOpen() {
  vocClose();
  const p = document.createElement('div');
  p.id = 'vocPanel'; p.setAttribute('data-notr', '');
  p.innerHTML = `<div class="vocBox"><div class="vocTop"><b>🎤 ${vocL('음성 지시', 'Дуугаар даалгах')}</b><button type="button" id="vocX" aria-label="${vocL('닫기', 'Хаах')}">×</button></div><div id="vocBody"></div></div>`;
  document.body.appendChild(p);
  vocEl('vocX').onclick = vocClose;
}
const vocSay = h => { const b = vocEl('vocBody'); if (b) b.innerHTML = h; };

function vocListen(add) {
  vocStop(); vocQuiet();
  const before = add ? voc.text : '', SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) return vocType(before, vocL('이 폰에서는 음성 인식이 안 됩니다. 아래 칸을 누르고 키보드의 마이크로 말씀하세요', 'Энэ утсанд дуу таних боломжгүй. Доорх нүдийг дарж, гарын микрофоноор ярина уу'));
  const r = new SR();
  voc.rec = r; r.lang = 'ko-KR'; r.interimResults = true; r.continuous = false; r.maxAlternatives = 1;
  let heard = '', err = '';
  vocSay(`<div class="vocOn"><span></span>${vocL('듣고 있습니다… 받는 사람부터 말씀하세요', 'Сонсож байна…')}</div><div class="m">${vocL('예: 구엔, 테무진에게 로비 청소 먼저 하라고 전해줘', 'Ж: 구엔, 테무진에게 …')}</div><div class="vocText" id="vocLive">${escapeHtml(before)}</div><button type="button" class="save" id="vocDone">${vocL('다 말했어요', 'Дууслаа')}</button>`);
  vocEl('vocDone').onclick = () => { try { r.stop(); } catch (e) { /* 무시 */ } };
  r.onresult = e => { heard = [...e.results].map(x => x[0].transcript).join(' ').replace(/\s+/g, ' ').trim(); const l = vocEl('vocLive'); if (l) l.textContent = (before + ' ' + heard).trim(); };
  r.onerror = e => { err = e.error || 'error'; };
  r.onend = () => {
    if (voc.rec !== r) return;
    voc.rec = null;
    const all = (before + ' ' + heard).trim();
    if (heard) return vocParse(all);
    vocType(all, err === 'not-allowed' || err === 'service-not-allowed' ? vocL('마이크가 막혀 있습니다. 폰 설정에서 허용하거나, 아래 칸을 누르고 키보드의 마이크로 말씀하세요', 'Микрофон хаалттай байна. Гарын микрофоноор ярина уу')
      : vocL('말이 들리지 않았습니다. 다시 누르거나 아래에 적어 주세요', 'Дуу сонсогдсонгүй. Дахин дарна уу'));
  };
  try { r.start(); } catch (e) { voc.rec = null; vocType(before, vocL('음성 인식을 켜지 못했습니다', 'Дуу таних боломжгүй')); }
}
function vocType(text, msg) {
  vocSay(`<div class="m">${msg}</div><textarea id="vocIn" rows="3" maxlength="1000" placeholder="${vocL('예: 구엔에게 재고 확인하라고 전해줘', 'Ж: 구엔에게 …')}">${escapeHtml(text || '')}</textarea><div class="vocBtns"><button type="button" id="vocAgain">🎤 ${vocL('다시 말하기', 'Дахин ярих')}</button><button type="button" class="save" id="vocOk">${vocL('확인', 'Болсон')}</button></div>`);
  vocEl('vocAgain').onclick = () => vocListen();
  vocEl('vocOk').onclick = () => { const v = vocEl('vocIn').value.trim(); if (v) vocParse(v); };
}
async function vocPost(path, body) {
  try { const r = await api(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); return r.ok ? await r.json() : null; } catch (e) { return null; }
}
async function vocParse(text) {
  voc.text = text;
  const run = ++voc.run;
  vocSay(`<div class="vocText">${escapeHtml(text)}</div><div class="m">${vocL('번역하고 있습니다…', 'Орчуулж байна…')}</div>`);
  const d = await vocPost('/voice/parse', { text });
  if (run !== voc.run) return;
  if (!d) return vocType(text, vocL('연결하지 못했습니다. 다시 확인을 눌러 주세요', 'Холбогдож чадсангүй'));
  voc.d = { ...d, key: Date.now().toString(36) + Math.random().toString(36).slice(2, 10) };
  vocShow(true);
}
function vocHtml(d) {
  const names = d.people.filter(p => d.ids.includes(p.id)).map(p => p.name);
  return `<div class="vocTo"><b>${vocL('받는 사람', 'Хүлээн авагч')}:</b> ${names.length ? names.map(escapeHtml).join(', ') : `<span class="pbad warn">${vocL('골라 주세요', 'Сонгоно уу')}</span>`}</div>
    <details id="vocWho"${names.length ? '' : ' open'}><summary>${vocL('받는 사람 바꾸기', 'Хүн солих')}</summary><div class="vocPick">${d.people.map(p => `<label><input type="checkbox" data-voc="${p.id}"${d.ids.includes(p.id) ? ' checked' : ''}> ${escapeHtml(p.name)}</label>`).join('')}</div></details>
    <textarea id="vocKo" rows="2" maxlength="1000" aria-label="${vocL('내용', 'Агуулга')}">${escapeHtml(d.ko)}</textarea>
    <div class="vocMn">${d.mn ? '🇲🇳 ' + escapeHtml(d.mn) : `<span class="pbad warn">${d.ko ? vocL('번역이 안 됐습니다. 보내면 한국어로 갑니다', 'Орчуулга болсонгүй') : vocL('내용이 없습니다', 'Агуулга алга')}</span>`}</div>
    <div id="vocCount" class="vocCnt"></div>
    <div class="vocBtns"><button type="button" id="vocStopB">${vocL('취소', 'Болих')}</button><button type="button" id="vocMore">🎤 ${vocL('이어서 말하기', 'Үргэлжлүүлэх')}</button><button type="button" class="save" id="vocGo"${names.length && d.ko ? '' : ' disabled'}>${vocL('지금 보내기', 'Илгээх')}</button></div>`;
}
const vocAuto = d => !!(d.sure && d.ids.length && d.ko && d.mn);
function vocShow(auto) {
  vocStop();
  const d = voc.d;
  vocSay(vocHtml(d));
  const hold = () => { vocStop(); const c = vocEl('vocCount'); if (c) c.textContent = vocL('자동 전송을 멈췄습니다', 'Автомат илгээлтийг зогсоосон'); };
  vocEl('vocStopB').onclick = vocClose;
  vocEl('vocMore').onclick = () => vocListen(true);
  vocEl('vocGo').onclick = vocSend;
  vocEl('vocWho').querySelector('summary').onclick = hold;
  document.querySelectorAll('[data-voc]').forEach(x => x.onchange = () => { d.ids = [...document.querySelectorAll('[data-voc]')].filter(y => y.checked).map(y => Number(y.dataset.voc)); vocShow(false); vocEl('vocWho').open = true; });
  const ko = vocEl('vocKo');
  ko.onfocus = hold;
  ko.oninput = () => { vocEl('vocGo').disabled = true; };   // 고친 글은 다시 번역한 뒤에만 보낸다
  ko.onchange = async () => {
    const v = ko.value.trim(), run = ++voc.run;
    if (v === d.ko) { vocShow(false); return; }
    const r = v ? await vocPost('/voice/parse', { text: v, whole: true }) : null;
    if (run !== voc.run) return;
    d.ko = v; d.mn = r ? r.mn : null; vocShow(false);
  };
  if (auto && d.ids.length && !d.sure) vocEl('vocCount').textContent = vocL('받는 사람이 맞는지 보고 「지금 보내기」를 눌러 주세요', 'Хүлээн авагчаа шалгаад «Илгээх» дарна уу');
  if (!auto || !vocAuto(d)) return;
  let left = VOC_SEC;
  const tick = () => { const c = vocEl('vocCount'); if (!c) return vocStop(); if (left <= 0) return vocSend(); c.textContent = vocL(`${left}초 뒤 저절로 보냅니다`, `${left} секундын дараа илгээнэ`); left--; };
  voc.timer = setInterval(tick, 1000);
  tick();
}
async function vocSend() {
  vocStop();
  const d = voc.d;
  if (!d || d.busy || !d.ids.length || !d.ko) return;
  d.busy = true;
  const run = voc.run;
  document.querySelectorAll('#vocBody button').forEach(b => { b.disabled = true; });
  const c = vocEl('vocCount'); if (c) c.textContent = vocL('보내는 중…', 'Илгээж байна…');
  const r = await vocPost('/voice/send', { ids: d.ids, ko: d.ko, mn: d.mn, key: d.key });
  if (run !== voc.run) return;
  if (!r) { d.busy = false; vocShow(false); vocEl('vocCount').textContent = vocL('❌ 못 보냈습니다. 「지금 보내기」를 다시 눌러 주세요', '❌ Илгээж чадсангүй'); return; }   // 같은 key 라 두 번 가지 않는다
  vocSay(`<div class="vocTo">✅ <b>${r.sent.map(escapeHtml).join(', ')}</b> ${vocL('에게 보냈습니다', '- д илгээсэн')}</div>${r.quiet.length ? `<div class="m">${vocL('폰 알림이 안 간 사람 (앱을 열면 보입니다)', 'Утсанд мэдэгдэл очоогүй')}: ${r.quiet.map(escapeHtml).join(', ')}</div>` : ''}<div class="vocBtns"><button type="button" id="vocNew">🎤 ${vocL('또 말하기', 'Дахин')}</button><button type="button" class="save" id="vocEnd">${vocL('닫기', 'Хаах')}</button></div>`);
  vocEl('vocNew').onclick = () => { vocOpen(); vocListen(); };
  vocEl('vocEnd').onclick = () => { vocClose(); render(); };
}
