'use strict';
// 📥 업무함 (2026-12-19 대표 요청: "대표용 업무함 — 기존 데이터에서 업무가 자동으로 생기게")
//   기존 데이터를 5분마다 살펴 할 일을 report_workbox 에 만든다. 다른 앱 DB(센터·피트니스·재무)는 읽기만 한다.
//   상태: open(새 업무) → doing(작업 시작) → done(작업 완료). 문제가 없어지면 자동으로 닫힌다(auto_closed=1).
//   권한: 대표 = 전부 / 매니저 = 자기 사업장(총매니저는 두 곳) / 직원 = 자기에게 배정된 것만.
//
//   규칙 (사장님이 정한 것 — 데이터가 없는 항목은 대체 규칙, 2026-12-19 확인):
//     photo   출근 15분 안에 사진 없음        → 「출근 15분 내」 체크리스트 줄에 출근 시각(기본 09:00)+15분까지 오픈 사진 없음 (중간, 담당 = 그 직원)
//     pos     현금 시재 ≠ POS + 사유 없음      → 일일보고 pos_diff ≠ 0 인데 문제·누락 칸이 비어 있음 (높음)
//     court   같은 시간·같은 코트 예약 중복   → 센터 앱 예약(취소 제외) 겹침 (중간)
//     member  이번 달 회원권 만료 예정        → 피트니스 CRM·센터 회원 만료일이 오늘~이달 말 (높음, 재등록 연락)
//     expense 지출을 앱에 기록 안 함          → 재무 앱에 그 사업장 이번 달 지출 0건 (3일부터, 중간)
//     stock   재고 기준 수량 아래             → 재무 앱 재고 stock < min_stock (낮음)
//   새로 생긴 「높음」 업무는 대표 + 담당자에게 폰 알림 (2026-12-19 대표 "높은 업무는 폰알람으로"). 알림 링크 work:<id> → 업무함 그 업무
const path = require('path');
const Database = require('better-sqlite3');

const PRIO = ['high', 'mid', 'low'];
const FIN_BIZ = { 1: '센터', 2: '피트니스' };   // finance.db businesses: 1 하와이센터, 2 피트니스

module.exports = function mountWorkbox(router, db, { bizToday, chk, staffScope, notify, bossRowId, clock, ext = {} }) {
  db.exec(`CREATE TABLE IF NOT EXISTS report_workbox (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    rkey TEXT NOT NULL UNIQUE,
    rule TEXT NOT NULL,
    site TEXT,
    prio TEXT NOT NULL DEFAULT 'mid',
    source TEXT,
    title TEXT, title_mn TEXT,
    summary TEXT, summary_mn TEXT,
    detail TEXT, detail_mn TEXT,
    action TEXT, action_mn TEXT,
    ref TEXT,
    assignee_id INTEGER,
    status TEXT NOT NULL DEFAULT 'open',
    auto_closed INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now','localtime')),
    seen_at TEXT,
    started_at TEXT, started_by INTEGER,
    done_at TEXT, done_by INTEGER
  )`);
  db.exec("CREATE INDEX IF NOT EXISTS idx_workbox_status ON report_workbox(status, site)");

  // 다른 앱 DB — 읽기 전용, 없으면 그 규칙만 건너뜀
  const base = path.join(__dirname, '..');
  const extPath = {
    center: ext.center || path.join(base, 'center-manager', 'center.db'),
    fitness: ext.fitness || path.join(base, 'fitness-crm', 'fitness.db'),
    finance: ext.finance || path.join(base, 'finance-manager', 'finance.db'),
  };
  const extDb = {};
  function open(name) {
    if (extDb[name]) return extDb[name];
    try { extDb[name] = new Database(extPath[name], { readonly: true, fileMustExist: true }); } catch { extDb[name] = null; }
    return extDb[name];
  }

  const now = () => (clock ? clock() : new Date());
  const hm = () => { const d = now(); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
  const addMin = (t, m) => { const [h, mi] = t.split(':').map(Number); const x = h * 60 + mi + m; return String(Math.floor(x / 60)).padStart(2, '0') + ':' + String(x % 60).padStart(2, '0'); };
  const monthEnd = (d) => { const [y, m] = d.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); };
  const workStart = () => { try { return (db.prepare("SELECT v FROM report_config WHERE k='work_start'").get() || {}).v || '09:00'; } catch { return '09:00'; } };
  // 시각은 clock 기준 현지 시각 (테스트에서 날짜를 고정할 수 있게)
  const stamp = () => { const d = now(), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`; };
  const fmtMoney = n => Math.round(Number(n) || 0).toLocaleString('en-US') + '₮';

  // 그 사업장 매니저 (총매니저 말고 사업장 매니저 먼저)
  function siteManager(site) {
    const rows = db.prepare("SELECT id, job FROM report_users WHERE is_active=1 AND role='staff' AND job IS NOT NULL ORDER BY id").all();
    const m = rows.find(u => { const j = chk.job(u.job); return j && j.role === '매니저' && j.site === site; });
    return m ? m.id : null;
  }
  const nameOf = id => (db.prepare("SELECT name FROM report_users WHERE id=?").get(id) || {}).name || '';
  const siteMn = s => (s === '센터' ? 'Төв' : s === '피트니스' ? 'Фитнес' : s || '');

  // ---- 규칙: 지금 있어야 할 업무 목록을 만든다 (rkey 로 같은 업무를 알아본다) ----
  function rulePhoto(date) {
    const out = [];
    const day = new Date(date + 'T00:00:00Z').getUTCDay();
    if (day === 0) return out;   // 일요일은 체크리스트 없음
    const due = addMin(workStart(), 15);
    if (date === bizToday() && hm() < due) return out;
    const items = db.prepare(`SELECT i.id, i.staff_id, i.title, i.tpl_key, u.name, u.job FROM report_items i JOIN report_users u ON u.id=i.staff_id
      WHERE i.item_date=? AND i.tpl_key IS NOT NULL AND u.is_active=1`).all(date);
    chk.decorate(items);
    const per = new Map();
    for (const it of items) {
      if (it.tpl_when !== '출근 15분 내') continue;
      if (!per.has(it.staff_id)) per.set(it.staff_id, { name: it.name, job: it.job, ids: [] });
      per.get(it.staff_id).ids.push(it.id);
    }
    for (const [sid, p] of per) {
      const q = `SELECT COUNT(*) n FROM report_photos WHERE kind='open' AND item_id IN (${p.ids.map(() => '?').join(',')})`;
      if (db.prepare(q).get(...p.ids).n) continue;
      const j = chk.job(p.job);
      out.push({
        rkey: `photo:${sid}:${date}`, rule: 'photo', site: j ? j.site : null, prio: 'mid', source: 'att', assignee_id: sid,
        title: `출근 사진 미제출 — ${p.name}`, title_mn: `Ирсэн зураг ирүүлээгүй — ${p.name}`,
        summary: `${date.slice(5)} 출근 ${due}까지 오픈 사진 없음`, summary_mn: `${date.slice(5)} ${due} хүртэл нээлтийн зураг алга`,
        detail: `「출근 15분 내」 체크리스트 ${p.ids.length}줄 중 사진이 하나도 올라오지 않았어요. 출근 시각 기준 ${workStart()} + 15분.`,
        detail_mn: `«Ирснээс 15 мин» хяналтын ${p.ids.length} мөрөнд нэг ч зураг ороогүй. Ажил эхлэх ${workStart()} + 15 мин.`,
        action: `${p.name}에게 오늘 오픈 사진을 바로 찍어 올리라고 알려 주세요. 늦게 출근했는지도 확인하세요.`,
        action_mn: `${p.name}-д өнөөдрийн нээлтийн зургийг одоо авч оруулахыг сануулна уу. Хоцорсон эсэхийг шалгана уу.`,
        ref: { date, items: p.ids },
      });
    }
    return out;
  }

  function rulePos(date) {
    const from = new Date(Date.parse(date + 'T00:00:00Z') - 7 * 864e5).toISOString().slice(0, 10);
    return db.prepare(`SELECT id, site, rdate, pos_diff, cash, card, transfer FROM report_daily
      WHERE rdate BETWEEN ? AND ? AND pos_diff IS NOT NULL AND pos_diff <> 0 AND TRIM(COALESCE(issues,'')) = '' AND TRIM(COALESCE(missing,'')) = ''`).all(from, date)
      .map(r => ({
        rkey: `pos:${r.site}:${r.rdate}`, rule: 'pos', site: r.site, prio: 'high', source: 'pos', assignee_id: siteManager(r.site),
        title: `현금·POS 금액 불일치 — ${r.rdate.slice(5)}`, title_mn: `Бэлэн мөнгө·POS зөрүү — ${r.rdate.slice(5)}`,
        summary: `차이 ${fmtMoney(r.pos_diff)}, 사유 미기록`, summary_mn: `Зөрүү ${fmtMoney(r.pos_diff)}, шалтгаан бичээгүй`,
        detail: `${r.site} ${r.rdate} 일일보고: 현금 ${fmtMoney(r.cash)} · 카드 ${fmtMoney(r.card)} · 계좌 ${fmtMoney(r.transfer)}, POS 차이 ${fmtMoney(r.pos_diff)}. 문제·누락 칸에 사유가 없어요.`,
        detail_mn: `${siteMn(r.site)} ${r.rdate} өдрийн тайлан: бэлэн ${fmtMoney(r.cash)} · карт ${fmtMoney(r.card)} · шилжүүлэг ${fmtMoney(r.transfer)}, POS зөрүү ${fmtMoney(r.pos_diff)}. Шалтгаан бичээгүй.`,
        action: '그날 영수증·POS 마감 내역을 다시 맞춰 보고, 일일보고 「문제」 칸에 차이 사유를 적게 하세요.',
        action_mn: 'Тухайн өдрийн баримт·POS хаалтыг дахин тулгаж, өдрийн тайлангийн «Асуудал» хэсэгт зөрүүний шалтгааныг бичүүлнэ үү.',
        ref: { daily_id: r.id, date: r.rdate },
      }));
  }

  function ruleCourt(date) {
    const c = open('center');
    if (!c) return [];
    const rows = c.prepare(`SELECT a.id ida, b.id idb, a.booking_date d, a.start_time sa, a.end_time ea, b.start_time sb, b.end_time eb,
        a.customer_name na, b.customer_name nb, f.name court
      FROM bookings a JOIN bookings b ON a.facility_id=b.facility_id AND a.booking_date=b.booking_date AND a.id<b.id
        AND a.start_time < b.end_time AND b.start_time < a.end_time
      LEFT JOIN facilities f ON f.id=a.facility_id
      WHERE a.booking_date >= ? AND COALESCE(a.status,'') <> 'cancelled' AND COALESCE(b.status,'') <> 'cancelled'`).all(date);
    return rows.map(r => ({
      rkey: `court:${r.ida}:${r.idb}`, rule: 'court', site: '센터', prio: 'mid', source: 'book', assignee_id: siteManager('센터'),
      title: `코트 예약 중복 — ${r.court || ''} ${r.d.slice(5)}`, title_mn: `Корт давхар захиалга — ${r.court || ''} ${r.d.slice(5)}`,
      summary: `${r.sa}~${r.ea} ${r.na || ''} / ${r.sb}~${r.eb} ${r.nb || ''}`, summary_mn: `${r.sa}~${r.ea} ${r.na || ''} / ${r.sb}~${r.eb} ${r.nb || ''}`,
      detail: `센터 앱 예약 #${r.ida}(${r.na || '-'} ${r.sa}~${r.ea})과 #${r.idb}(${r.nb || '-'} ${r.sb}~${r.eb})이 같은 코트·같은 시간에 겹쳐요.`,
      detail_mn: `Төвийн аппын захиалга #${r.ida} ба #${r.idb} нэг корт, нэг цагт давхцаж байна.`,
      action: '두 손님 중 한 분께 연락해 다른 코트나 시간으로 옮기고, 센터 앱에서 예약을 고치세요.',
      action_mn: 'Хоёр зочны нэгтэй холбогдож өөр корт эсвэл цаг руу шилжүүлээд төвийн аппад засна уу.',
      ref: { ids: [r.ida, r.idb], date: r.d },
    }));
  }

  function ruleMember(date) {
    const out = [];
    const end = monthEnd(date);
    const f = open('fitness');
    if (f) {
      for (const r of f.prepare(`SELECT ms.id, ms.end_date, m.name, m.phone, t.name tname FROM memberships ms JOIN members m ON m.id=ms.member_id
          LEFT JOIN membership_types t ON t.id=ms.type_id WHERE ms.status='active' AND ms.end_date BETWEEN ? AND ? ORDER BY ms.end_date`).all(date, end)) {
        out.push({
          rkey: `member:fit:${r.id}:${r.end_date}`, rule: 'member', site: '피트니스', prio: 'high', source: 'member', assignee_id: siteManager('피트니스'),
          title: `재등록 연락 — ${r.name}`, title_mn: `Дахин бүртгэлийн холбоо — ${r.name}`,
          summary: `회원권 ${r.end_date.slice(5)} 만료${r.tname ? ' · ' + r.tname : ''}`, summary_mn: `Гишүүнчлэл ${r.end_date.slice(5)} дуусна${r.tname ? ' · ' + r.tname : ''}`,
          detail: `피트니스 CRM: ${r.name}${r.phone ? ' (' + r.phone + ')' : ''} 회원권이 ${r.end_date}에 끝나요.`,
          detail_mn: `Фитнес CRM: ${r.name}${r.phone ? ' (' + r.phone + ')' : ''} гишүүнчлэл ${r.end_date}-нд дуусна.`,
          action: '만료 전에 전화·메시지로 재등록을 권하고, 결과(재등록/보류/안 함)를 메모로 남기세요.',
          action_mn: 'Дуусахаас өмнө утсаар·мессежээр дахин бүртгүүлэхийг санал болгож, үр дүнг тэмдэглэнэ үү.',
          ref: { app: 'fitness', membership_id: r.id },
        });
      }
    }
    const c = open('center');
    if (c) {
      for (const r of c.prepare("SELECT id, name, phone, end_date, membership_type FROM members WHERE status='active' AND end_date BETWEEN ? AND ?").all(date, end)) {
        out.push({
          rkey: `member:ctr:${r.id}:${r.end_date}`, rule: 'member', site: '센터', prio: 'high', source: 'member', assignee_id: siteManager('센터'),
          title: `재등록 연락 — ${r.name}`, title_mn: `Дахин бүртгэлийн холбоо — ${r.name}`,
          summary: `회원권 ${r.end_date.slice(5)} 만료`, summary_mn: `Гишүүнчлэл ${r.end_date.slice(5)} дуусна`,
          detail: `센터 앱: ${r.name}${r.phone ? ' (' + r.phone + ')' : ''} ${r.membership_type || ''} 회원권이 ${r.end_date}에 끝나요.`,
          detail_mn: `Төвийн апп: ${r.name}${r.phone ? ' (' + r.phone + ')' : ''} гишүүнчлэл ${r.end_date}-нд дуусна.`,
          action: '만료 전에 전화·메시지로 재등록을 권하고, 결과를 메모로 남기세요.',
          action_mn: 'Дуусахаас өмнө утсаар·мессежээр дахин бүртгүүлэхийг санал болгож, үр дүнг тэмдэглэнэ үү.',
          ref: { app: 'center', member_id: r.id },
        });
      }
    }
    return out;
  }

  function ruleExpense(date) {
    const fin = open('finance');
    if (!fin || Number(date.slice(8)) < 3) return [];
    const month = date.slice(0, 7);
    const out = [];
    for (const [bid, site] of Object.entries(FIN_BIZ)) {
      const n = fin.prepare("SELECT COUNT(*) n FROM transactions WHERE type='expense' AND business_id=? AND substr(transaction_date,1,7)=?").get(Number(bid), month).n;
      if (n) continue;
      const last = (fin.prepare("SELECT MAX(transaction_date) d FROM transactions WHERE type='expense' AND business_id=?").get(Number(bid)) || {}).d;
      out.push({
        rkey: `expense:${site}:${month}`, rule: 'expense', site, prio: 'mid', source: 'exp', assignee_id: siteManager(site),
        title: `지출 기록 없음 — ${month}`, title_mn: `Зарлагын бүртгэл алга — ${month}`,
        summary: `재무 앱에 이번 달 지출 0건${last ? ' · 마지막 ' + String(last).slice(0, 10) : ''}`,
        summary_mn: `Санхүүгийн аппад энэ сарын зарлага 0${last ? ' · сүүлд ' + String(last).slice(0, 10) : ''}`,
        detail: `${site} 지출이 이번 달 재무 앱에 하나도 기록되지 않았어요. 앱 밖에서 쓴 돈은 KPI 점수(미기록 지출)에도 영향이 있어요.`,
        detail_mn: `${siteMn(site)}-ийн энэ сарын зарлага санхүүгийн аппад огт бүртгэгдээгүй.`,
        action: '이번 달 영수증을 모아 재무 앱에 지출로 입력하게 하세요. 앞으로는 쓴 날 바로 입력하도록 정하세요.',
        action_mn: 'Энэ сарын баримтуудыг цуглуулж санхүүгийн аппад зарлагаар оруулуулна уу. Цаашид тухайн өдөрт нь оруулна.',
        ref: { month, last: last || null },
      });
    }
    return out;
  }

  function ruleStock() {
    const fin = open('finance');
    if (!fin) return [];
    return fin.prepare("SELECT id, name, business, stock, min_stock, unit FROM inventory WHERE min_stock IS NOT NULL AND stock < min_stock").all().map(r => {
      const site = /피트/.test(r.business || '') ? '피트니스' : /센터|클럽|테니스/.test(r.business || '') ? '센터' : null;
      return {
        rkey: `stock:${r.id}`, rule: 'stock', site, prio: 'low', source: 'stock', assignee_id: site ? siteManager(site) : null,
        title: `재고 부족 — ${r.name}`, title_mn: `Нөөц дутуу — ${r.name}`,
        summary: `${r.stock}${r.unit || ''} / 기준 ${r.min_stock}${r.unit || ''}`, summary_mn: `${r.stock}${r.unit || ''} / доод хэмжээ ${r.min_stock}${r.unit || ''}`,
        detail: `재무 앱 재고: ${r.name} 남은 수량 ${r.stock}, 기준 수량 ${r.min_stock}.`,
        detail_mn: `Санхүүгийн аппын нөөц: ${r.name} үлдэгдэл ${r.stock}, доод хэмжээ ${r.min_stock}.`,
        action: '주문하거나, 이미 들어왔으면 재무 앱 재고 수량을 고치세요.',
        action_mn: 'Захиалах, эсвэл аль хэдийн ирсэн бол санхүүгийн аппын нөөцийг засна уу.',
        ref: { inventory_id: r.id },
      };
    });
  }

  // 문제가 없어지면 자동으로 닫는 규칙 (회원권은 달이 바뀌어도 연락은 남으니 자동으로 안 닫는다)
  const AUTO_CLOSE = ['photo', 'pos', 'court', 'expense', 'stock'];
  const RULES = { photo: rulePhoto, pos: rulePos, court: ruleCourt, member: ruleMember, expense: ruleExpense, stock: ruleStock };

  const ins = db.prepare(`INSERT OR IGNORE INTO report_workbox (rkey, rule, site, prio, source, title, title_mn, summary, summary_mn, detail, detail_mn, action, action_mn, ref, assignee_id, created_at)
    VALUES (@rkey, @rule, @site, @prio, @source, @title, @title_mn, @summary, @summary_mn, @detail, @detail_mn, @action, @action_mn, @ref, @assignee_id, @created_at)`);
  const upd = db.prepare("UPDATE report_workbox SET summary=@summary, summary_mn=@summary_mn, detail=@detail, detail_mn=@detail_mn WHERE rkey=@rkey AND status<>'done'");
  let lastRun = 0;
  function refresh(date) {
    date = date || bizToday();
    const made = [], fresh = [];
    const t = db.transaction(() => {
      for (const [rule, fn] of Object.entries(RULES)) {
        let list;
        try { list = fn(date); } catch (e) { console.error('[workbox]', rule, e.message); continue; }   // 그 규칙만 건너뜀
        const keys = new Set();
        for (const w of list) {
          const row = { ...w, ref: JSON.stringify(w.ref || {}), assignee_id: w.assignee_id || null, created_at: stamp() };
          keys.add(w.rkey);
          const r = ins.run(row);
          if (r.changes) { made.push(w.rkey); if (w.prio === 'high') fresh.push({ ...w, id: Number(r.lastInsertRowid) }); } else upd.run(row);
        }
        if (AUTO_CLOSE.includes(rule)) {
          for (const o of db.prepare("SELECT id, rkey FROM report_workbox WHERE rule=? AND status<>'done'").all(rule)) {
            if (keys.has(o.rkey)) continue;
            // 출근 사진은 그날 것만 다시 본다 (지난 날 미제출은 그대로 남김 — 사진이 나중에 올라오면 닫음)
            if (rule === 'photo') {
              const [, sid, d] = o.rkey.split(':');
              if (d !== date) {
                const r = JSON.parse(db.prepare("SELECT ref FROM report_workbox WHERE id=?").get(o.id).ref || '{}');
                const ids = r.items || [];
                if (!ids.length || !db.prepare(`SELECT COUNT(*) n FROM report_photos WHERE kind='open' AND item_id IN (${ids.map(() => '?').join(',')})`).get(...ids).n) continue;
              }
            }
            db.prepare("UPDATE report_workbox SET status='done', auto_closed=1, done_at=? WHERE id=?").run(stamp(), o.id);
          }
        }
      }
    });
    t();
    lastRun = Date.now();
    if (fresh.length) alertHigh(fresh);
    return made;
  }

  // 새 「높음」 업무 → 폰 알림 (대표는 한국어, 담당자는 한국어+몽골어). 사람마다 한 번에 묶어서
  function alertHigh(list) {
    if (typeof notify !== 'function') return;
    const boss = bossRowId ? bossRowId() : null;
    const per = new Map();
    const add = (id, w) => { if (!id) return; if (!per.has(id)) per.set(id, []); if (!per.get(id).some(x => x.id === w.id)) per.get(id).push(w); };
    for (const w of list) { add(boss, w); add(w.assignee_id, w); }
    for (const [to, ws] of per) {
      const mn = to !== boss;
      const line = w => `🔴 ${w.site ? '[' + w.site + '] ' : ''}${w.title}\n   ${w.summary}` + (mn && w.title_mn ? `\n   ${w.title_mn}` : '');
      const head = ws.length === 1 ? '' : `긴급 업무 ${ws.length}건${mn ? ` / Яаралтай ажил ${ws.length}` : ''}\n`;
      const tail = ws.length === 1 ? `\n→ ${ws[0].action}` + (mn && ws[0].action_mn ? `\n→ ${ws[0].action_mn}` : '') : '';
      const text = head + ws.slice(0, 6).map(line).join('\n') + (ws.length > 6 ? `\n… +${ws.length - 6}` : '') + tail;
      Promise.resolve().then(() => notify(to, text, '📥 긴급 업무', { link: `work:${ws[0].id}` })).catch(e => console.error('[workbox] 알림 실패', e.message));
    }
  }

  // ---- 권한 ----
  const me = req => (req.rsess.isBoss && !req.rsess.admin ? null : Number(req.rsess.staff_id));
  function scopeOf(req) {
    if (req.rsess.isBoss) return { all: true };
    const s = staffScope(req);
    if (s) return { sites: s.sites, gm: !!s.gm, id: Number(req.rsess.staff_id) };
    return { id: Number(req.rsess.staff_id), mine: true };
  }
  const canSee = (sc, w) => sc.all || (sc.sites && sc.sites.includes(w.site)) || (w.assignee_id && w.assignee_id === sc.id);
  const canAssign = (sc, w) => sc.all || (sc.sites && sc.sites.includes(w.site));

  function shape(w, sc) {
    const out = { ...w, ref: JSON.parse(w.ref || '{}'), assignee: w.assignee_id ? nameOf(w.assignee_id) : null };
    out.started_name = w.started_by ? nameOf(w.started_by) : (w.started_at ? '대표' : null);
    out.done_name = w.auto_closed ? null : (w.done_by ? nameOf(w.done_by) : (w.done_at ? '대표' : null));
    out.can_act = true;
    out.can_assign = canAssign(sc, w);
    return out;
  }

  router.get('/workbox', (req, res) => {
    if (Date.now() - lastRun > 60e3) { try { refresh(); } catch (e) { console.error('[workbox] refresh', e.message); } }
    const sc = scopeOf(req);
    const today = bizToday();
    const rows = db.prepare(`SELECT * FROM report_workbox WHERE status<>'done' OR substr(COALESCE(done_at, created_at),1,10) >= date(?, '-7 day')
      ORDER BY CASE prio WHEN 'high' THEN 0 WHEN 'mid' THEN 1 ELSE 2 END, created_at DESC, id DESC`).all(today);
    const items = rows.filter(w => canSee(sc, w)).map(w => shape(w, sc));
    const openOnes = items.filter(w => w.status !== 'done');
    const counts = {
      todo: openOnes.length,
      urgent: openOnes.filter(w => w.prio === 'high').length,
      doing: items.filter(w => w.status === 'doing').length,
      done: items.filter(w => w.status === 'done' && String(w.done_at || '').slice(0, 10) === today).length,
    };
    // 배정할 수 있는 사람 (대표·매니저만)
    let people = [];
    if (sc.all || sc.sites) {
      people = db.prepare("SELECT id, name, job FROM report_users WHERE is_active=1 AND role='staff' AND job IS NOT NULL ORDER BY id").all()
        .map(u => ({ id: u.id, name: u.name, site: (chk.job(u.job) || {}).site || null }))
        .filter(u => sc.all || (sc.sites || []).includes(u.site));
    }
    res.set('Cache-Control', 'no-store').json({ today, sites: chk.sites(), mode: sc.all ? 'boss' : sc.sites ? 'manager' : 'staff', counts, items, people });
  });

  function act(req, res, fn) {
    if (req.rsess.viewAs) return res.status(403).json({ error: 'view_only' });
    const w = db.prepare("SELECT * FROM report_workbox WHERE id=?").get(Number(req.params.id));
    if (!w) return res.status(404).json({ error: 'not_found' });
    const sc = scopeOf(req);
    if (!canSee(sc, w)) return res.status(403).json({ error: 'forbidden' });
    const r = fn(w, sc);
    if (r && r.error) return res.status(r.status || 400).json({ error: r.error });
    res.json({ ok: true, item: shape(db.prepare("SELECT * FROM report_workbox WHERE id=?").get(w.id), sc) });
  }
  router.post('/workbox/:id/start', (req, res) => act(req, res, (w) => {
    if (w.status === 'done') return { error: 'already_done' };
    db.prepare("UPDATE report_workbox SET status='doing', started_at=COALESCE(started_at, ?), started_by=COALESCE(started_by, ?) WHERE id=?").run(stamp(), me(req), w.id);
  }));
  router.post('/workbox/:id/done', (req, res) => act(req, res, (w) => {
    if (w.status === 'done') return { error: 'already_done' };
    db.prepare("UPDATE report_workbox SET status='done', auto_closed=0, done_at=?, done_by=?, started_at=COALESCE(started_at, ?) WHERE id=?").run(stamp(), me(req), stamp(), w.id);
  }));
  router.post('/workbox/:id/reopen', (req, res) => act(req, res, (w) => {
    if (w.status !== 'done') return { error: 'not_done' };
    db.prepare("UPDATE report_workbox SET status=CASE WHEN started_at IS NULL THEN 'open' ELSE 'doing' END, auto_closed=0, done_at=NULL, done_by=NULL WHERE id=?").run(w.id);
  }));
  router.post('/workbox/:id/assign', (req, res) => act(req, res, (w, sc) => {
    if (!canAssign(sc, w)) return { error: 'forbidden', status: 403 };
    const to = req.body && req.body.staff_id != null && req.body.staff_id !== '' ? Number(req.body.staff_id) : null;
    if (to) {
      const u = db.prepare("SELECT id, job FROM report_users WHERE id=? AND is_active=1 AND role='staff'").get(to);
      if (!u) return { error: 'bad_staff' };
      const site = (chk.job(u.job) || {}).site;
      if (!sc.all && !(sc.sites || []).includes(site)) return { error: 'not_your_staff', status: 403 };
    }
    db.prepare("UPDATE report_workbox SET assignee_id=? WHERE id=?").run(to, w.id);
  }));

  return { refresh, tick: (date) => (Date.now() - lastRun > 4 * 60e3 ? refresh(date) : []), PRIO };
};
