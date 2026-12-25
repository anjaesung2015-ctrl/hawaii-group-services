// ---- 보고에 붙이는 사진 (2026-12-25 대표: "직원들이 보고할때 사진을 올릴수있도록") ----
// 직원 일일보고(staffdaily.js)·총매니저 보고(gmd.js) 쓰기 칸이 같이 쓴다. 서버 repphotos.js. 이름은 rph 로 시작
// 고르면 바로 올라가고, 보내기 전 번호는 폰에 남는다(rphDraft|종류|날짜) — 화면을 나갔다 와도 그대로
const RPH_MAX = 5;
const rphL = (ko, mn) => (typeof LANG !== 'undefined' && LANG === 'mn') ? mn : ko;
const rphKey = (kind, date) => `rphDraft|${kind}|${date}`;
function rphIds(kind, date) { try { const l = JSON.parse(localStorage.getItem(rphKey(kind, date)) || '[]'); return Array.isArray(l) ? l.map(Number).filter(Boolean) : []; } catch (e) { return []; } }
function rphPut(kind, date, ids) { if (ids.length) localStorage.setItem(rphKey(kind, date), JSON.stringify(ids)); else localStorage.removeItem(rphKey(kind, date)); }
const rphClear = (kind, date) => rphPut(kind, date, []);
const rphImg = id => `<a class="thumb" href="${API}/rep-photo/${id}" target="_blank" rel="noopener"><img src="${API}/rep-photo/${id}" loading="lazy" alt=""></a>`;
// 보낸 보고의 사진 (보기)
function rphThumbs(ids) {
  const l = (Array.isArray(ids) ? ids : []).map(Number).filter(Boolean);
  return l.length ? `<div class="thumbs" style="margin-top:6px">${l.map(rphImg).join('')}</div>` : '';
}
function rphInner(kind, date) {
  const ids = rphIds(kind, date);
  return (ids.length < RPH_MAX ? `<label class="cam opt">📷 ${rphL('사진 올리기', 'Зураг оруулах')} (${ids.length}/${RPH_MAX})<input class="rphIn" type="file" accept="image/*" multiple hidden></label>` : '') +
    `<span class="pmsg"></span><div class="thumbs">` + ids.map(id => `<span style="position:relative;display:inline-block">${rphImg(id)}` +
      `<button type="button" data-rphx="${id}" aria-label="${rphL('사진 빼기', 'Зураг хасах')}" style="position:absolute;top:-6px;right:-6px;width:28px;height:28px;border-radius:50%;border:0;background:#dc2626;color:#fff;font-size:15px;line-height:28px;padding:0">×</button></span>`).join('') + `</div>`;
}
const rphBox = (kind, date) => `<div class="pblock rphBox" data-kind="${kind}" data-date="${date}" style="margin-top:8px">${rphInner(kind, date)}</div>`;
// 아직 올리는 중인 사진이 있나 (있으면 보내기를 잠깐 막는다)
const rphBusy = card => !!(card && card.querySelector('.rphBox[data-busy]'));

async function rphUpload(box, files) {
  const { kind, date } = box.dataset;
  const say = (s, bad) => { const m = box.querySelector('.pmsg'); if (m) { m.textContent = s; m.style.color = bad ? '#F87171' : '#F0CD75'; } };
  const list = Array.from(files || []), room = RPH_MAX - rphIds(kind, date).length;
  let fail = 0;
  box.dataset.busy = '1';
  for (const [i, f] of list.slice(0, room).entries()) {
    say(`${rphL('올리는 중…', 'Илгээж байна…')} ${i + 1}/${Math.min(list.length, room)}`);
    try {
      const data = await stampPhoto(f, state.name || '');
      const r = await api('/rep-photo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ data }) });
      const d = r.ok ? await r.json() : null;
      if (d && d.id) rphPut(kind, date, [...rphIds(kind, date), d.id]); else fail++;
    } catch (e) { fail++; }
  }
  delete box.dataset.busy;
  box.innerHTML = rphInner(kind, date);
  if (fail) say(`⚠ ${rphL(`사진 ${fail}장을 못 올렸습니다. 다시 골라 주세요`, `${fail} зураг илгээгдсэнгүй. Дахин сонгоно уу`)}`, true);
  else if (list.length > room) say(rphL(`사진은 ${RPH_MAX}장까지입니다`, `Дээд тал нь ${RPH_MAX} зураг`), true);
}
if (typeof document !== 'undefined') {
  document.addEventListener('change', e => {
    const inp = e.target.closest && e.target.closest('.rphIn');
    if (inp && inp.files.length) rphUpload(inp.closest('.rphBox'), inp.files);
  });
  document.addEventListener('click', async e => {
    const b = e.target.closest && e.target.closest('[data-rphx]');
    if (!b) return;
    e.preventDefault();
    const box = b.closest('.rphBox'), { kind, date } = box.dataset, id = Number(b.dataset.rphx);
    if (box.dataset.busy) return;
    b.disabled = true;
    await api('/rep-photo/' + id, { method: 'DELETE' }).catch(() => null);
    rphPut(kind, date, rphIds(kind, date).filter(x => x !== id));
    box.innerHTML = rphInner(kind, date);
  });
}
