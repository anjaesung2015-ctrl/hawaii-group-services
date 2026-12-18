// ---- KPI·일일보고 추가 항목 수정·삭제 + 대표 승인 (2026-12-18 대표: "KPI B2B 지울 수 있게, 수정도, 나한테 인증 받아야") ----
// ✎ 버튼(data-krq="kpi:ID" | "field:ID")은 app.js 가 그린다 (월간 KPI 추가 항목 · 일일보고 설정 목록).
// 누르면 그 줄 밑에 이름·단위·목표 칸 + 저장 / 삭제. 서버(POST /kpi-req)가 정한다:
//   대표 → 바로 적용, 매니저가 대표 추가 항목(B2B 등) → 대표 승인 요청, 매니저 자기 항목 → 바로.
// 대표: 머리줄 「✋ 승인 n」 → 요청 목록에서 승인·거절. 함수 이름은 krq 로 시작 (전역 충돌 방지)
const krqL = (ko, mn) => (typeof LANG !== 'undefined' && LANG === 'mn') ? mn : ko;
let krqList = null;

function krqEsc(s) { return typeof escapeHtml === 'function' ? escapeHtml(String(s ?? '')) : String(s ?? ''); }

async function krqLoad() {
  try {
    const r = await api('/kpi-req', { cache: 'no-store' });
    krqList = r.ok ? await r.json() : null;
  } catch (e) { krqList = null; }
  krqPaint();
  return krqList;
}
function krqPending(kind, id) {
  return krqList && (krqList.wait || []).find(r => r.kind === kind && r.ref_id === Number(id));
}

// ---- ✎ 패널 ----
document.addEventListener('click', async (e) => {
  const btn = e.target.closest && e.target.closest('[data-krq]');
  if (!btn) return;
  e.preventDefault();
  const host = btn.closest('.mkrow, .ktask, .ov') || btn.parentElement;
  const isOv = host.classList.contains('ov') || host.classList.contains('ktask');   // 일일보고 설정 줄은 가로 배치라 줄 밑에 붙인다
  const nx = host.nextElementSibling;
  const old = isOv ? (nx && nx.classList.contains('krqbox') ? nx : null) : host.querySelector(':scope > .krqbox');
  if (old) { old.remove(); return; }
  const [kind, id] = btn.dataset.krq.split(':');
  const cur = { name: btn.dataset.name || '', unit: btn.dataset.unit || '', target: btn.dataset.target || '' };
  const needOk = !state.isBoss && btn.dataset.boss === '1';
  if (!krqList) await krqLoad();
  const pend = krqPending(kind, id);
  const st = 'width:100%;padding:8px;border:1px solid #d1d5db;border-radius:8px;box-sizing:border-box;font-family:inherit';
  const box = document.createElement('div');
  box.className = 'krqbox';
  box.style.cssText = 'margin-top:8px;padding:10px;border:1px dashed #93c5fd;border-radius:10px;background:#f8fafc;width:100%;box-sizing:border-box';
  box.innerHTML =
    (needOk ? `<div class="m" style="color:#F8A96D;margin-bottom:6px">🔒 ${krqL('대표가 추가한 항목 — 수정·삭제는 대표 승인 후 적용됩니다', 'Захирлын нэмсэн мөр — засах, устгахад захирлын зөвшөөрөл хэрэгтэй')}</div>` : '') +
    (pend ? `<div class="m" style="color:#F0CD75;margin-bottom:6px">⏳ ${krqL('승인 기다리는 요청 있음', 'Зөвшөөрөл хүлээж буй хүсэлт байна')}: ${pend.action === 'del' ? krqL('삭제', 'Устгах') : krqL('수정', 'Засах')} (${krqEsc(pend.created_at.slice(5, 16))})</div>` : '') +
    `<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">` +
    `<label style="grid-column:1/-1">${krqL('이름', 'Нэр')}<input data-kf="name" maxlength="40" value="${krqEsc(cur.name)}" style="${st}"></label>` +
    `<label>${krqL('단위', 'Нэгж')}<input data-kf="unit" maxlength="10" value="${krqEsc(cur.unit)}" style="${st}"></label>` +
    (kind !== 'field' ? `<label>${kind === 'week' ? krqL('목표 (매주)', 'Зорилт (долоо хоног бүр)') : krqL('목표 (매달)', 'Зорилт (сар бүр)')}<input data-kf="target" inputmode="decimal" value="${krqEsc(cur.target)}" style="${st}"></label>` : '') +
    `</div><div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">` +
    `<button type="button" class="save" data-kgo="edit">${needOk ? '✋ ' + krqL('수정 요청', 'Засах хүсэлт') : '💾 ' + krqL('수정 저장', 'Хадгалах')}</button>` +
    `<button type="button" data-kgo="del" style="border:1px solid #602020;background:#171717;color:#dc2626;border-radius:8px;padding:6px 12px">${needOk ? '✋ ' + krqL('삭제 요청', 'Устгах хүсэлт') : '🗑 ' + krqL('삭제', 'Устгах')}</button>` +
    `</div><div class="m krqmsg" style="margin-top:6px"></div>`;
  if (isOv) host.after(box); else host.appendChild(box);

  box.querySelectorAll('[data-kgo]').forEach(b => b.onclick = async () => {
    const action = b.dataset.kgo;
    const msg = box.querySelector('.krqmsg');
    if (action === 'del' && !b.classList.contains('ask')) {
      b.classList.add('ask'); const txt = b.textContent;
      b.textContent = krqL('정말 삭제? 한 번 더 누르기', 'Үнэхээр устгах уу? Дахин дарна уу');
      setTimeout(() => { if (b.isConnected) { b.classList.remove('ask'); b.textContent = txt; } }, 4000);
      return;
    }
    const body = { kind, id: Number(id), action };
    if (action === 'edit') box.querySelectorAll('[data-kf]').forEach(i => { body[i.dataset.kf] = i.value; });
    b.disabled = true;
    let res, j = {};
    try { res = await api('/kpi-req', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); j = await res.json().catch(() => ({})); }
    catch (err) { res = null; }
    b.disabled = false;
    if (!res) { msg.style.color = '#dc2626'; msg.textContent = krqL('인터넷 연결을 확인하세요', 'Интернэт холболтоо шалгана уу'); return; }
    if (!res.ok) {
      msg.style.color = '#dc2626';
      msg.textContent = j.error === 'no_change' ? krqL('바뀐 내용이 없어요', 'Өөрчлөлт алга')
        : j.error === 'bad_number' ? krqL('목표는 숫자로 적어 주세요', 'Зорилтыг тоогоор бичнэ үү')
        : j.error === 'forbidden' ? krqL('권한이 없어요', 'Эрх байхгүй') : krqL('저장 실패', 'Хадгалж чадсангүй');
      return;
    }
    if (j.requested) {
      msg.style.color = '#F0CD75';
      msg.textContent = '✋ ' + krqL('대표에게 승인 요청을 보냈어요. 승인되면 바뀝니다.', 'Захиралд зөвшөөрөл хүссэн. Зөвшөөрвөл өөрчлөгдөнө.');
      krqLoad();
      return;
    }
    if (typeof flashSaved === 'function') flashSaved();
    render();
  });
});

// ---- 대표: 머리줄 「✋ 승인 n」 + 요청 목록 ----
function krqPaint() {
  if (!state.isBoss || state.viewAs) return;
  let b = document.getElementById('krqBtn');
  const n = krqList && krqList.boss ? (krqList.wait || []).length : 0;
  if (!n) { if (b) b.remove(); return; }
  if (!b) {
    const ref = document.getElementById('reloadBtn');
    if (!ref) return;
    b = document.createElement('button');
    b.id = 'krqBtn'; b.type = 'button';
    b.style.cssText = 'background:#2C1111;border-color:#ef4444;font-weight:700';
    b.onclick = krqOpen;
    ref.parentNode.insertBefore(b, ref);
  }
  b.textContent = `✋ 승인 ${n}`;
  const p = document.getElementById('krqPanel');
  if (p && p.style.display !== 'none') krqRender();
}

function krqChange(r) {
  if (r.action === 'del') return `<div style="color:#dc2626">🗑 ${krqL('삭제', 'Устгах')}</div>`;
  const row = (lb, a, b) => `<div>${lb}: <s class="m">${krqEsc(a ?? '-')}</s> → <b>${krqEsc(b ?? '-')}</b></div>`;
  const o = r.old || {}, n = r.new || {};
  return ('name' in n ? row(krqL('이름', 'Нэр'), o.name, n.name) : '') +
    ('unit' in n ? row(krqL('단위', 'Нэгж'), o.unit || '-', n.unit || '-') : '') +
    ('target' in n ? row(krqL('목표', 'Зорилт'), o.target, n.target) : '');
}
const KRQ_ST = { ok: '✅ 승인', no: '❌ 거절', gone: '⚠ 항목 없음' };

function krqRender() {
  const p = document.getElementById('krqPanel'); if (!p) return;
  const L = krqList || { wait: [], done: [] };
  const card = (r, act) => `<div style="border:1px solid #2E2E2E;border-radius:10px;padding:10px;margin:8px 0;background:#171717">
    <div><b>${krqEsc(r.by)}</b> <span class="m">· ${krqEsc(r.site)} · ${r.kind === 'kpi' ? krqL('월간 KPI', 'Сарын KPI') : r.kind === 'week' ? krqL('주간 KPI', 'Долоо хоногийн KPI') : krqL('일일보고 칸', 'Өдрийн тайлангийн мөр')} · ${krqEsc((r.created_at || '').slice(5, 16))}</span></div>
    <div style="margin:4px 0">「${krqEsc(r.name)}」</div>${krqChange(r)}
    ${act ? `<input data-knote="${r.id}" placeholder="${krqL('메모 (선택)', 'Тэмдэглэл')}" style="width:100%;margin-top:6px;padding:6px;border:1px solid #2E2E2E;border-radius:8px;box-sizing:border-box">
      <div style="display:flex;gap:8px;margin-top:6px"><button type="button" data-kdec="${r.id}" data-ok="1" style="flex:1;background:#16a34a;color:#fff;border:0;border-radius:8px;padding:8px;font-weight:700">✅ ${krqL('승인', 'Зөвшөөрөх')}</button>
      <button type="button" data-kdec="${r.id}" data-ok="0" style="flex:1;background:#171717;color:#dc2626;border:1px solid #602020;border-radius:8px;padding:8px;font-weight:700">❌ ${krqL('거절', 'Татгалзах')}</button></div>`
      : `<div class="m" style="margin-top:4px">${KRQ_ST[r.status] || '⏳'}${r.note ? ' · 💬 ' + krqEsc(r.note) : ''}</div>`}</div>`;
  p.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center"><b>✋ ${krqL('KPI 수정·삭제 요청', 'KPI засах, устгах хүсэлт')}</b><button type="button" id="krqClose">✕</button></div>` +
    ((L.wait || []).length ? L.wait.map(r => card(r, !!L.boss)).join('') : `<div class="m" style="margin:10px 0">${krqL('기다리는 요청 없음', 'Хүлээгдэж буй хүсэлт алга')}</div>`) +
    ((L.done || []).length ? `<details><summary class="m">${krqL('지난 요청', 'Өмнөх хүсэлт')} ${L.done.length}</summary>${L.done.map(r => card(r, false)).join('')}</details>` : '');
  p.querySelector('#krqClose').onclick = () => { p.style.display = 'none'; };
  p.querySelectorAll('[data-kdec]').forEach(b => b.onclick = async () => {
    b.disabled = true;
    const note = (p.querySelector(`[data-knote="${b.dataset.kdec}"]`) || {}).value || '';
    const res = await api(`/kpi-req/${b.dataset.kdec}/decide`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ok: b.dataset.ok === '1', note }) }).catch(() => null);
    if (res && res.ok) { if (typeof flashSaved === 'function') flashSaved(); await krqLoad(); krqRender(); render(); }
    else b.disabled = false;
  });
}
async function krqOpen() {
  let p = document.getElementById('krqPanel');
  if (!p) {
    p = document.createElement('div'); p.id = 'krqPanel';
    p.style.cssText = 'position:fixed;left:50%;top:60px;transform:translateX(-50%);z-index:9998;width:440px;max-width:94vw;max-height:80vh;overflow:auto;background:#181F25;border:1px solid #2E2E2E;border-radius:14px;padding:12px;box-shadow:0 10px 30px rgba(0,0,0,.25)';
    document.body.appendChild(p);
  }
  p.style.display = '';
  krqRender();
  await krqLoad();
  krqRender();
}

document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && state.isBoss) krqLoad(); });
setInterval(() => { if (document.visibilityState === 'visible' && state.isBoss && !state.viewAs) krqLoad(); }, 30000);
(function krqWaitApp(n) {
  const app = document.getElementById('appView');
  if (app && app.style.display !== 'none' && typeof state !== 'undefined' && (state.isBoss || state.managerSite)) return krqLoad();
  if (n < 120) setTimeout(() => krqWaitApp(n + 1), 500);
})(0);
