// 대표 리마인드 (월~토, 몽골 시간)
//  09:40 — 오늘 요일 관리 과제가 들어간 몽골어 지시문 (피트니스·센터 따로). 월요일엔 KPI 승인 안내 추가.
//          각 사업장 매니저에게도 자기 지시문을 바로 보낸다.
//          (2026-12-04) 지시문에 그날 숫자로 만든 '오늘 챙길 것'을 붙이고(어제 미보고·매출 미달·POS 차이·
//          체크리스트 누락 직원·KPI 빈칸/미달·안 끝낸 대표 지시), 📌 대표 지시로 앱 '오늘'에도 넣는다.
//          총매니저에게는 두 사업장 것을 합쳐 보낸다.
//  21:30 — 두 사업장 보고 확인 목록 (도착 여부, 매출·달성률·POS 차이, 직원 체크 누락자, 결정 필요).
//          미보고 사업장 매니저에게는 몽골어 독촉을 보낸다.
// server.js 가 5분마다 tick(date, time) 을 부른다. 하루에 한 번만 보내고(report_remind), 늦어도 2시간 안에만 보낸다.
const WEEK = ['일', '월', '화', '수', '목', '금', '토'];
const SITE_MN = { '피트니스': 'Hawaii Fitness', '센터': 'Hawaii Спорт төв' };
const GM_NUDGE_MN = '⏰ Өнөөдрийн Ерөнхий тайлан ирээгүй байна. Апп → Өдрийн тайлан дээр одоо бичээд илгээнэ үү. (총괄 일일보고 아직 안 옴 — 지금 앱에서 보내 주세요)';
const NUDGE_MN = 'Өнөөдрийн менежерийн тайлан ирээгүй байна. Одоо илгээнэ үү.';
const SLOTS = { morning: '09:40', evening: '21:30' };

function dowOf(date) {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}
const toMin = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const won = n => n == null ? '-' : Number(n).toLocaleString('ko-KR') + '₮';

// 어제 영업일 (월요일이면 토요일)
function prevBizDay(date) {
  const [y, m, d] = date.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d - 1));
  if (t.getUTCDay() === 0) t.setUTCDate(t.getUTCDate() - 1);
  return t.toISOString().slice(0, 10);
}
const ROLE_OF = { '센터': 'center', '피트니스': 'fitness' };

module.exports = function createReminders(db, { notify, bossRowId, chk, daily, mscore, gmDaily }) {
  db.exec(`CREATE TABLE IF NOT EXISTS report_remind (
    kind TEXT NOT NULL, rdate TEXT NOT NULL,
    sent_at TEXT DEFAULT (datetime('now','localtime')),
    PRIMARY KEY (kind, rdate)
  )`);
  // 아침 지시 한국어본 — 대표의 '나의 비서' 앱이 읽어서 보여 준다
  db.exec(`CREATE TABLE IF NOT EXISTS report_brief (rdate TEXT PRIMARY KEY, text TEXT NOT NULL, sent_at TEXT DEFAULT (datetime('now','localtime')))`);

  const leaders = () => {
    const ids = [bossRowId(), ...db.prepare("SELECT id FROM report_users WHERE role='admin' AND is_active=1").all().map(r => r.id)];
    return [...new Set(ids.filter(Boolean))];
  };
  const managersOf = site => db.prepare("SELECT id, name, job FROM report_users WHERE is_active=1 AND role='staff' AND job IS NOT NULL").all()
    .filter(u => { const j = chk.job(u.job); return j && j.role === '매니저' && j.site === site; });

  const gmsOf = () => db.prepare("SELECT id, name, job FROM report_users WHERE is_active=1 AND role='staff' AND job IS NOT NULL").all()
    .filter(u => { const j = chk.job(u.job); return j && j.role === '총매니저'; });

  // KPI 점수표에서 빈칸·미달(80% 미만) 항목
  function kpiLines(role, date) {
    if (!mscore) return [];
    let v; try { v = mscore(role, date.slice(0, 7)); } catch (e) { return []; }
    const blank = v.items.filter(i => i.actual == null).slice(0, 4);
    const low = v.items.filter(i => i.actual != null && i.rate != null && i.rate < 80).slice(0, 4);
    if (!blank.length && !low.length) return [];
    const ko = [], mn = [];
    if (blank.length) { ko.push('빈칸: ' + blank.map(i => i.name).join(', ')); mn.push('хоосон: ' + blank.map(i => i.name_mn).join(', ')); }
    if (low.length) { ko.push('미달: ' + low.map(i => `${i.name} ${i.rate}%`).join(', ')); mn.push('хангалтгүй: ' + low.map(i => `${i.name_mn} ${i.rate}%`).join(', ')); }
    return [{ ko: `KPI ${v.total}점(${v.grade}) — ${ko.join(' / ')} → 오늘 채우거나 올릴 방법 1개`,
      mn: `KPI ${v.total} оноо (${v.grade}) — ${mn.join(' / ')} → өнөөдөр бөглөх эсвэл сайжруулах 1 арга` }];
  }

  // 그날 숫자로 만든 '오늘 챙길 것' — 어제(영업일) 기록 기준
  function issues(site, date) {
    const y = prevBizDay(date), md = y.slice(5).replace('-', '/');
    const out = [];
    const r = daily.reportOf(site, y);
    if (!r && daily.mgrCheckCount && daily.mgrCheckCount(site, y) > 0) { /* 체크만 해도 보고 처리 (2026-12-09) */ }
    else if (!r) out.push({ ko: `어제(${md}) 일일보고 미제출 — 오늘은 21:00 전에 꼭 제출`, mn: `Өчигдрийн (${md}) тайлан ирээгүй — өнөөдөр 21:00-аас өмнө заавал илгээнэ` });
    else {
      if (r.rate != null && r.rate < 100) out.push({ ko: `어제 매출 ${won(r.sales)} · 목표 대비 ${r.rate}% — 원인 1줄 + 오늘 보완책 1개를 보고에 적기`,
        mn: `Өчигдрийн орлого ${won(r.sales)} · зорилтын ${r.rate}% — шалтгаан 1 өгүүлбэр + өнөөдрийн арга 1-ийг тайланд бичнэ` });
      if (r.pos_diff) out.push({ ko: `어제 POS 차이 ${won(r.pos_diff)} — 원인 확인 후 대표에게 보고`, mn: `Өчигдрийн POS зөрүү ${won(r.pos_diff)} — шалтгааныг олж захиралд тайлагнана` });
    }
    const late = daily.checklistOf(site, y).people.filter(p => p.total && p.done < p.total).slice(0, 4).map(p => `${p.name} ${p.done}/${p.total}`);
    if (late.length) out.push({ ko: `어제 체크리스트 미완료: ${late.join(', ')} — 본인과 확인 (대신 하지 말 것)`,
      mn: `Өчигдөр шалгах хуудас дутуу: ${late.join(', ')} — тухайн ажилтантай ярих (өөрөө хийхгүй)` });
    return out.concat(kpiLines(ROLE_OF[site], date));
  }
  // 그 사람이 아직 안 끝낸 대표 지시 (오늘 전 날짜)
  function openOrders(id, date) {
    return db.prepare("SELECT COUNT(*) n FROM report_items WHERE staff_id=? AND from_boss=1 AND done=0 AND item_date<?").get(id, date).n;
  }
  const orderLine = n => ({ ko: `안 끝낸 대표 지시 ${n}건 — 오늘 끝내거나 못 하는 이유 적기`, mn: `Дуусгаагүй даалгавар ${n} — өнөөдөр дуусгах эсвэл шалтгааныг бичих` });

  // 매니저에게 보낼 몽골어 지시문
  function directiveMn(site, date, extra) {
    const tasks = chk.managerDayTasks(site, date);
    const md = date.slice(5).replace('-', '/');
    const lines = [`[${SITE_MN[site] || site}] ${md} — Өнөөдрийн менежерийн ажил`];
    lines.push('• Ажилтнуудын шалгах хуудсыг 15 минутад хянах (өөрөө хийхгүй)');
    lines.push('• Өдрийн орлогыг зорилттой харьцуулах');
    tasks.forEach(t => lines.push('• ' + t.mn));
    if (dowOf(date) === 1) lines.push('• 7 хоногийн KPI + 3 гол төслөө өнөөдөр апп-д оруулж, захирлаар батлуулна');
    const ex = extra || issues(site, date);
    if (ex.length) { lines.push('', '⚠ Өнөөдөр анхаарах зүйл:'); ex.forEach(x => lines.push('• ' + x.mn)); }
    lines.push('', '21:00 хүртэл өдрийн тайлангаа апп-д илгээнэ үү.');
    return lines.join('\n');
  }
  // 총매니저 지시문 — 두 사업장 챙길 것 + 본인 KPI
  function directiveGm(date, extra) {
    const md = date.slice(5).replace('-', '/');
    const lines = [`[Ерөнхий менежер] ${md} — Өнөөдрийн ажил`,
      '• 12:00 цагт хоёр менежер өглөөний даалгавраа хийж байгаа эсэхийг шалгах',
      '• 21:00-д хоёр газрын тайлан ирсэн эсэхийг шалгаж, тайлбар бичих'];
    if (gmDaily) lines.push('• 21:00 хүртэл өөрийн өдрийн тайлангаа (Ерөнхий тайлан) апп-д илгээх');
    for (const site of daily.SITES) {
      const ex = issues(site, date);
      if (ex.length) { lines.push('', `⚠ ${SITE_MN[site] || site}:`); ex.forEach(x => lines.push('• ' + x.mn)); }
    }
    const own = kpiLines('gm', date).concat(extra || []);
    if (own.length) { lines.push('', '⚠ Өөрийн:'); own.forEach(x => lines.push('• ' + x.mn)); }
    return lines.join('\n');
  }

  function morning(date) {
    const lines = [`🌅 ${date.slice(5).replace('-', '/')}(${WEEK[dowOf(date)]}) 오늘 매니저 지시`];
    for (const site of daily.SITES) {
      const tasks = chk.managerDayTasks(site, date);
      lines.push('', `■ ${site}: ` + (tasks.length ? tasks.map(t => t.ko).join(' / ') : '매일 업무만'));
      for (const x of issues(site, date)) lines.push('  ⚠ ' + x.ko);
      for (const m of managersOf(site)) { const n = openOrders(m.id, date); if (n) lines.push(`  ⚠ ${m.name}: ` + orderLine(n).ko); }
    }
    for (const g of gmsOf()) {
      const own = kpiLines('gm', date).map(x => x.ko);
      const n = openOrders(g.id, date); if (n) own.push(orderLine(n).ko);
      lines.push('', `■ 총괄(${g.name}): 두 매니저 점검`);
      own.forEach(x => lines.push('  ⚠ ' + x));
    }
    if (dowOf(date) === 1) lines.push('', '📈 월요일 — 매니저 주간 KPI·핵심 과제 3개 승인할 것 (주간KPI 탭)');
    lines.push('', '아래 몽골어 지시문은 각 매니저 앱 「오늘」에 📌 지시로 넣고 알림도 보냈습니다.');
    for (const site of daily.SITES) lines.push('', directiveMn(site, date));
    return lines.join('\n');
  }

  function evening(date) {
    const lines = [`🌙 ${date.slice(5).replace('-', '/')}(${WEEK[dowOf(date)]}) 매니저 보고 확인`];
    const missing = [];
    for (const site of daily.SITES) {
      const r = daily.reportOf(site, date);
      const c = daily.checklistOf(site, date);
      const late = c.people.filter(p => p.total && p.done < p.total).map(p => `${p.name} ${p.done}/${p.total}`);
      const nChk = (!r && daily.mgrCheckCount) ? daily.mgrCheckCount(site, date) : 0;
      if (!r && nChk) {
        lines.push('', `■ ${site}: ✅ 보고 (할 일 체크 ${nChk}개 — 보고 글은 없음)`);   // 체크만 해도 보고 처리 (2026-12-09)
      } else if (!r) {
        missing.push(site);
        lines.push('', `■ ${site}: ❌ 미보고`);
      } else {
        lines.push('', `■ ${site}: ✅ 보고 (${r.by || ''})`,
          `매출 ${won(r.sales)}` + (r.rate != null ? ` · 달성률 ${r.rate}%` : '') + ` · POS 차이 ${r.pos_diff ?? '-'}` + (r.settle_ok ? ' ✓' : ' (정산 대조 안 함)'));
        if (r.task_result) lines.push(`오늘 과제 결과: ${r.task_result}`);
        if (r.decision) lines.push(`👉 결정 필요: ${r.decision}`);
      }
      lines.push(`직원 체크 ${c.done}/${c.total}` + (late.length ? ` — 누락: ${late.join(', ')}` : ''));
    }
    // 총괄 일일보고 (총매니저)
    const gmMissing = [];
    if (gmDaily) for (const g of gmDaily.gms()) {
      const es = gmDaily.entriesOf(date, g.id);
      const nChk = (!es.length && gmDaily.checkCount) ? gmDaily.checkCount(date, g.id) : 0;
      if (!es.length && nChk) { lines.push('', `■ 총괄(${g.name}): ✅ 보고 (할 일 체크 ${nChk}개 — 보고 글은 없음)`); continue; }   // 체크만 해도 보고 처리 (2026-12-09)
      if (!es.length) { gmMissing.push(g); lines.push('', `■ 총괄(${g.name}): ❌ 미보고`); continue; }
      lines.push('', `■ 총괄(${g.name}): ✅ 보고 ${es.length}건`);
      const dec = es.map(e => e.data.decide).filter(Boolean);
      if (dec.length) lines.push(`👉 결정 필요: ${dec.join(' / ')}`);
    }
    lines.push('', '확인: 매니저가 직원 일을 대신 하지 않았는지 · 결정 필요 항목 답하기 · 일일보고 탭에서 대표 확인 ✓');
    if (missing.length) lines.push('', `미보고(${missing.join('·')}) 매니저에게 독촉 문구를 보냈습니다:`, NUDGE_MN);
    if (gmMissing.length) lines.push('', `총괄 미보고(${gmMissing.map(g => g.name).join('·')})에게 독촉 문구를 보냈습니다.`);
    return { text: lines.join('\n'), missing, gmMissing };
  }

  async function send(ids, text, title) {
    let n = 0;
    for (const id of ids) { try { await notify(id, text, title); n++; } catch (e) { /* 받을 곳 없음 */ } }
    return n;
  }

  const sent = db.prepare("SELECT 1 FROM report_remind WHERE kind=? AND rdate=?");
  const mark = db.prepare("INSERT OR IGNORE INTO report_remind (kind, rdate) VALUES (?,?)");

  async function tick(date, time) {
    if (!notify || dowOf(date) === 0) return 0;
    let n = 0;
    for (const [kind, at] of Object.entries(SLOTS)) {
      const diff = toMin(time) - toMin(at);
      if (diff < 0 || diff > 120 || sent.get(kind, date)) continue;
      mark.run(kind, date);   // 먼저 표시 — 보내다 실패해도 같은 날 두 번 울리지 않게
      if (kind === 'morning') {
        const brief = morning(date);
        db.prepare("INSERT OR REPLACE INTO report_brief (rdate, text) VALUES (?,?)").run(date, brief);
        n += await send(leaders(), brief, '오늘 매니저 지시');
        const title = `오늘 매니저 지시 ${date.slice(5).replace('-', '/')} / Өнөөдрийн ажил`;
        const put = (id, memo) => {
          if (db.prepare("SELECT 1 FROM report_items WHERE staff_id=? AND item_date=? AND title=?").get(id, date, title)) return;
          db.prepare("INSERT INTO report_items (staff_id, period, item_date, title, memo, from_boss) VALUES (?,'today',?,?,?,1)").run(id, date, title, memo);
        };
        for (const site of daily.SITES) for (const m of managersOf(site)) {
          const n0 = openOrders(m.id, date);
          const text = directiveMn(site, date, issues(site, date).concat(n0 ? [orderLine(n0)] : []));
          put(m.id, text);
          n += await send([m.id], text, 'Өнөөдрийн ажил');
        }
        for (const g of gmsOf()) {
          const n0 = openOrders(g.id, date);
          const text = directiveGm(date, n0 ? [orderLine(n0)] : []);
          put(g.id, text);
          n += await send([g.id], text, 'Өнөөдрийн ажил');
        }
      } else {
        const e = evening(date);
        n += await send(leaders(), e.text, '보고 확인');
        for (const site of e.missing) { const m = managersOf(site); n += await send((m.length ? m : gmsOf()).map(x => x.id), m.length ? NUDGE_MN : `${SITE_MN[site] || site}: ${NUDGE_MN}`, 'Тайлан'); }   // 매니저가 없으면 총매니저에게
        if (e.gmMissing && e.gmMissing.length) n += await send(e.gmMissing.map(g => g.id), GM_NUDGE_MN, 'Тайлан');
      }
    }
    return n;
  }

  return { tick, morning, evening, directiveMn, directiveGm, issues, prevBizDay };
};
