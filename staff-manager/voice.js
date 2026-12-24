'use strict';
// 🎤 음성 지시 (2026-12-24 대표 요청: "내가 음성으로 말하면 저절로 직원들에게 전달")
//   폰이 말을 글로 바꾸고(public/voice.js), 여기서 받는 사람을 찾고 몽골어로 번역 → 화면에서 5초 뒤 전송.
//   받는 사람은 문장 맨 앞의 이름·묶음, 또는 「~에게/한테/께」가 붙은 이름만. 내용에 나온 이름에게는 보내지 않는다.
const ALIAS = {   // 음성 인식이 한글로 적는 이름
  Temuujin: ['테무진', '테무친', '태무진'], Tulgaa: ['툴가', '톨가', '둘가'], Bayraa: ['바이라', '바이르', '바이러', '바야라'],
  구엔: ['구앤', '응우엔', '누엔'], 잉해: ['잉혜'], 수브다: ['수부다', '스브다'], 후슬렝: ['후슬랭', '후슬렌', '후슬랜'], 둘마: ['돌마'], 우가나: ['오가나'], 미가: ['미카'],
};
const HON = '(?:\\s*(?:매니저님|매니저|선생님|코치님|코치|씨|님))?';
const TO = '(?:에게|한테|께)', END = '(?=$|[\\s,.!?])';
const SEP = /^(?:\s*(?:하고|이랑|랑|와|과|그리고|,)\s*|\s+)/;
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// people = [{id, name, site, role}] → 글에서 [받는 사람, 남은 내용]
function parse(raw, people) {
  const text = String(raw || '').replace(/\s+/g, ' ').trim();
  const mgr = p => /매니저/.test(p.role), by = f => people.filter(f).map(p => p.id);
  const words = [];
  for (const p of people) for (const w of [p.name, ...(ALIAS[p.name] || [])]) words.push([esc(w), [p.id]]);
  const g = (re, ids) => words.push([re, ids]);
  const who = '\\s*(?:직원|팀)(?:들)?(?:\\s*(?:모두|전체|전부))?';
  g('(?:전체|모든|전)\\s*직원(?:들)?|직원(?:들)?\\s*(?:모두|전체|전부|여러분)|직원들|모두|여러분|다들|전원', by(() => true));
  g('(?:스포츠\\s*)?센터' + who, by(p => p.site === '센터' && !mgr(p)));
  g('(?:피트니스|휘트니스|헬스장)' + who, by(p => p.site === '피트니스' && !mgr(p)));
  g('매니저(?:들|님들)(?:\\s*(?:모두|전체|전부))?', by(mgr));
  for (const [re, role] of [['청소', '청소'], ['리셉션', '리셉션'], ['트레이너', '트레이너']]) g(re + (re === '청소' ? '\\s*(?:직원|담당|팀)(?:들)?' : '(?:들|\\s*직원(?:들)?)?'), by(p => p.role === role));
  words.sort((a, b) => b[0].length - a[0].length);
  // s 의 맨 앞에서 이름 줄줄이 읽기: 「구엔, 테무진에게 …」
  function head(s) {
    const ids = new Set();
    let at = 0, to = false;
    for (;;) {
      let best = null;
      for (const [re, list] of words) {
        const m = new RegExp(`^(?:${re})${HON}(?:(${TO})|아|야|은|는|도)?(?:${END}|(?=(?:하고|이랑|랑|와|과)\\s))`, 'i').exec(s.slice(at));
        if (m && list.length && (!best || m[0].length > best.m[0].length)) best = { m, list };
      }
      if (!best) break;
      best.list.forEach(i => ids.add(i));
      at += best.m[0].length;
      if (best.m[1]) { to = true; break; }
      const sp = SEP.exec(s.slice(at));
      if (!sp) break;
      at += sp[0].length;
    }
    return { ids: [...ids], at, to };
  }
  let h = head(text), body = text.slice(h.at), sure = h.ids.length > 0;   // sure=false: 이름 앞에 다른 말이 있음(못 알아들은 이름일 수 있다) → 저절로 보내지 않는다
  if (!h.ids.length) for (let i = 1; i < text.length; i++) {   // 가운데: 「오늘 테무진에게 …」 — 「에게」가 붙은 것만
    if (!/[\s,]/.test(text[i - 1])) continue;
    const x = head(text.slice(i));
    if (x.ids.length && x.to) { h = x; body = text.slice(0, i) + text.slice(i + x.at); break; }
  }
  return { ids: h.ids, body: tidy(body), sure };
}
// 「…하라고 전해줘」 → 「…하세요」
function tidy(s) {
  let b = s.replace(/^[\s,.]+/, '').replace(/\s+/g, ' ').replace(/[\s.!?]+$/, '').trim();
  const m = /^(.*?)\s*(?:좀\s*)?(?:전해|전달해|말해|얘기해|이야기해|알려|지시해)\s*(?:줘요|줘|주세요|주시오|라|요)?$/.exec(b);
  if (!m || !m[1]) return b;
  const give = /^(.*?)\s*달라고$/.exec(m[1]);   // 알려 달라고 → 알려 주세요
  if (give) return (give[1] + ' 주세요').trim();
  const r = /^(.*[가-힣])라고$/.exec(m[1]);
  if (r) {
    const stem = r[1], c = stem.charCodeAt(stem.length - 1) - 0xac00, last = stem.slice(-1);
    if (c % 28 === 8) return stem.slice(0, -1) + String.fromCharCode(0xac00 + c - 8) + '세요';   // 만들라고 → 만드세요, 말라고 → 마세요
    if ('하오가으시보주내우쓰기리키치두'.includes(last) && !/휴가$/.test(stem)) return stem + '세요';
    return (last === '이' ? stem.slice(0, -1) : stem) + '입니다';
  }
  const q = /^(.*[다자])고$/.exec(m[1]);
  return q ? q[1] : b;   // 「가격표를 알려줘」처럼 그 자체가 지시면 그대로 둔다
}

module.exports = function mountVoice(router, db, { chk, bizToday, translate, notify }) {
  const staff = () => db.prepare("SELECT id, name, job FROM report_users WHERE is_active=1 AND role='staff' ORDER BY id").all()
    .map(u => { const j = chk.job(u.job) || {}; return { id: u.id, name: u.name, site: j.site || '', role: j.role || '' }; });
  const boss = (req, res) => req.rsess.isBoss || (res.status(403).json({ error: 'boss_only' }), false);
  async function toMn(ko) {
    if (!/[가-힣]/.test(ko)) return ko;
    try { return (await translate([ko], 'mn')).get(ko) || null; } catch (e) { return null; }
  }
  router.post('/voice/parse', async (req, res) => {
    if (!boss(req, res)) return;
    const people = staff(), raw = String(req.body?.text || '').slice(0, 1000);
    // whole = 화면에서 고친 내용만 다시 번역 (받는 사람은 이미 골랐음)
    const p = req.body?.whole ? { ids: [], body: raw.trim() } : parse(raw, people);
    if (!p.body) return res.json({ ids: p.ids, ko: '', mn: null, people: people.map(({ id, name }) => ({ id, name })) });
    res.json({ ids: p.ids, sure: !!p.sure, ko: p.body, mn: await toMn(p.body), people: people.map(({ id, name }) => ({ id, name })) });
  });
  const sent = new Map();   // 같은 전송이 두 번 와도(두 번 누름·재시도) 한 번만
  router.post('/voice/send', async (req, res) => {
    if (!boss(req, res)) return;
    const b = req.body || {}, ko = String(b.ko || '').trim().slice(0, 1000), mn = String(b.mn || '').trim().slice(0, 2000), key = String(b.key || '').slice(0, 60);
    const all = staff(), ids = [...new Set((Array.isArray(b.ids) ? b.ids : []).map(Number))], who = all.filter(u => ids.includes(u.id));
    if (!ko || !key) return res.status(400).json({ error: 'empty' });
    if (!who.length || who.length !== ids.length) return res.status(400).json({ error: 'no_staff' });
    if (sent.has(key)) return res.json(await sent.get(key));
    const job = (async () => {
      const date = bizToday(), title = mn || ko, memo = mn && mn !== ko ? ko : '';
      const ins = db.prepare("INSERT INTO report_items (staff_id, period, item_date, title, memo, from_boss, asg_by) VALUES (?,'today',?,?,?,1,NULL)");
      db.transaction(() => { for (const u of who) ins.run(u.id, date, title, memo); })();
      const from = req.rsess.admin ? (req.rsess.name || '') : '대표', quiet = [];
      await Promise.all(who.map(async u => {   // 알림은 실패해도 지시는 남는다
        try { if (!notify) throw new Error('off'); await notify(u.id, `📌 ${from} 지시 (${date.slice(5).replace('-', '/')})\n${title}` + (memo ? `\n${memo}` : ''), `${from} 지시`); } catch (e) { quiet.push(u.name); }
      }));
      return { ok: true, sent: who.map(u => u.name), quiet };
    })();
    sent.set(key, job);
    if (sent.size > 200) sent.delete(sent.keys().next().value);
    try { res.json(await job); } catch (e) { sent.delete(key); res.status(500).json({ error: 'failed' }); }
  });
};
Object.assign(module.exports, { parse, tidy });
