// 💡 마케팅 아이디어 카드 (2026-12-07) — 매니저 「해야 할 일」 맨 위, 대표 「한눈에」
//   함수 이름은 ida* 접두어 (public/*.js 는 전역 함수를 같이 씀 — 겹치면 안 됨)
async function idaCardHtml() {
  const r = await api('/ideas').catch(() => null);
  if (!r || !r.ok) return '';
  const d = await r.json();
  state.idaData = d;
  const mm = Number(d.month.slice(5));
  const goals = (d.goals || []).map(g => {
    const ok = g.have >= g.need;
    return `<div class="mtd ${ok ? 'ok' : 'no'}"><span>${ok ? '✅' : '⬜'} ${escapeHtml(t('idaGoal', { n: g.name, a: g.have, b: g.need }))}</span></div>`;
  }).join('');
  const rows = d.items.map(i => {
    const badge = i.kind === 'biz' ? `<span class="st ok">💰 ${t('idaBiz')}</span>` : `<span class="st warn">📣 ${t('idaMkt')}</span>`;
    const del = (i.mine || d.boss) ? `<button class="idadel" data-idadel="${i.id}">×</button>` : '';
    // 답글 — 저장되고 글 쓴 사람에게 알림 (reply.js · replies.js kind 'idea', 2026-12-18)
    const cmt = (i.boss_comment ? `<div class="idacmt">💬 ${t('idaBossSays')}: ${escapeHtml(i.boss_comment)}</div>` : '') +
      (typeof rplBlock === 'function' ? rplBlock('idea', i.id, i.replies || [], null, { chat: true }) : '');
    return `<div class="ida">${del}<div>${badge} <b>${escapeHtml(i.name || '')}</b> <span class="m">${escapeHtml((i.created_at || '').slice(5, 10).replace('-', '/'))}</span></div>` +
      `<div class="idatitle">${escapeHtml(i.title)}</div>` +
      (i.memo ? `<div class="idamemo">${escapeHtml(i.memo)}</div>` : '') + cmt + `</div>`;
  }).join('');
  const form = `<div class="idaform">` +
    `<select id="idaKind"><option value="mkt">📣 ${t('idaMkt')}</option><option value="biz">💰 ${t('idaBiz')}</option></select>` +
    `<input id="idaTitle" maxlength="200" placeholder="${t('idaTitlePh')}">` +
    `<textarea id="idaMemo" maxlength="2000" rows="2" placeholder="${t('idaMemoPh')}"></textarea>` +
    `<button id="idaSave">${t('idaSave')}</button><span id="idaMsg" class="m"></span></div>`;
  return `<div class="card idacard"><b>💡 ${t('idaTitle', { m: mm })}</b><div class="m" style="margin:2px 0 6px">${t('idaHint')}</div>` +
    goals + form + (rows || `<div class="empty" style="padding:8px">${t('idaNone')}</div>`) + `</div>`;
}
function idaBind(el) {
  const btn = el.querySelector('#idaSave');
  if (btn) btn.onclick = async () => {
    const title = el.querySelector('#idaTitle').value.trim();
    const msg = el.querySelector('#idaMsg');
    if (!title) { el.querySelector('#idaTitle').style.borderColor = '#dc2626'; return; }
    btn.disabled = true;
    const r = await api('/ideas', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: el.querySelector('#idaKind').value, title, memo: el.querySelector('#idaMemo').value }) }).catch(() => null);
    btn.disabled = false;
    if (r && r.ok) render(); else msg.textContent = t('svErrNet');
  };
  el.querySelectorAll('[data-idadel]').forEach(b => b.onclick = async () => {
    if (!b.classList.contains('ask')) { b.classList.add('ask'); b.textContent = t('idaDelAsk'); setTimeout(() => { if (b.isConnected) { b.classList.remove('ask'); b.textContent = '×'; } }, 4000); return; }
    const r = await api('/ideas/' + b.dataset.idadel, { method: 'DELETE' }).catch(() => null);
    if (r && r.ok) render();
  });
  el.querySelectorAll('[data-idacmt]').forEach(inp => inp.onchange = async () => {
    const r = await api('/ideas/' + inp.dataset.idacmt, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ boss_comment: inp.value }) }).catch(() => null);
    inp.style.borderColor = r && r.ok ? '#16a34a' : '#dc2626';
  });
}
