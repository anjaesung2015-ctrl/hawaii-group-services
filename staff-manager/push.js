// 폰 알림(웹 푸시) — 봇도 문자도 없이 서버가 직접 폰으로 알림을 보낸다.
// 아이폰은 홈 화면에 추가된 상태에서만 동작한다 (iOS 16.4+ 제약). 안드로이드는 브라우저에서 바로 된다.
const express = require('express');
const jwt = require('jsonwebtoken');

const PUSH_MAX = 3000;   // 바이트
module.exports = function createPush(db, opts = {}) {
  const secret = opts.secret || 'staff-mgr-2026-secret';
  const publicKey = opts.publicKey || process.env.VAPID_PUBLIC_KEY || '';
  const privateKey = opts.privateKey || process.env.VAPID_PRIVATE_KEY || '';
  const subject = opts.subject || process.env.VAPID_SUBJECT || 'mailto:admin@hawaiigroup.co';

  let send = opts.send;
  if (!send && publicKey && privateKey) {
    const webpush = require('web-push');
    webpush.setVapidDetails(subject, publicKey, privateKey);
    send = (sub, payload) => webpush.sendNotification(sub, payload, { TTL: 3600 });
  }

  db.exec(`CREATE TABLE IF NOT EXISTS report_push (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    staff_id INTEGER NOT NULL,
    endpoint TEXT NOT NULL UNIQUE,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now','localtime'))
  )`);

  const rows = db.prepare("SELECT id, endpoint, p256dh, auth FROM report_push WHERE staff_id=?");
  const drop = db.prepare("DELETE FROM report_push WHERE id=?");

  // 폰 알림은 암호화 전 약 4KB까지만 받는다 — 넘으면 푸시 서버가 413 으로 거절 (2026-12-08 수정).
  //   한글·몽골어는 글자당 3바이트라 긴 지시문은 넘기 쉽다. 넉넉히 3000바이트 안으로 본문을 자르고 '…(앱에서 전체 보기)'를 붙인다.
  //   텔레그램 알림과 앱 안의 글은 그대로 전체가 남는다.
  function fitPayload({ title, body, url }, max = PUSH_MAX) {
    const t = String(title || '').slice(0, 80);
    let b = String(body || '');
    const make = x => JSON.stringify({ title: t, body: x, url });
    if (Buffer.byteLength(make(b)) <= max) return make(b);
    const tail = '…\n(앱에서 전체 보기 / Апп-д бүтнээр)';
    let lo = 0, hi = b.length;
    while (lo < hi) {   // 들어가는 가장 긴 앞부분
      const mid = Math.ceil((lo + hi) / 2);
      if (Buffer.byteLength(make(b.slice(0, mid) + tail)) <= max) lo = mid; else hi = mid - 1;
    }
    return make(b.slice(0, lo) + tail);
  }

  // 그 사람의 모든 기기로 보낸다. 죽은 구독(404/410)은 지운다. 보낸 개수를 돌려준다.
  async function sendTo(staffId, { title, body, url }) {
    if (!send) return 0;
    const list = rows.all(Number(staffId));
    if (!list.length) return 0;
    const payload = fitPayload({ title, body, url: url || '/staff-manager/' });
    let ok = 0;
    await Promise.all(list.map(async (r) => {
      const sub = { endpoint: r.endpoint, keys: { p256dh: r.p256dh, auth: r.auth } };
      try { await send(sub, payload); ok++; }
      catch (e) {
        const code = e.statusCode || e.status;
        if (code === 404 || code === 410) drop.run(r.id);       // 앱을 지웠거나 구독 만료
        else console.error('[push] 발송 실패:', code || e.message);
      }
    }));
    return ok;
  }

  const router = express.Router();
  router.use((req, res, next) => {
    const t = req.cookies?.report_sess;
    if (!t) return res.status(401).json({ error: 'login_required' });
    try { req.rsess = jwt.verify(t, secret); next(); }
    catch (e) { return res.status(401).json({ error: 'session_expired' }); }
  });

  const whose = (req) => Number(req.rsess.staff_id) || null;

  router.get('/', (req, res) => {
    const id = whose(req);
    const n = id ? db.prepare("SELECT COUNT(*) n FROM report_push WHERE staff_id=?").get(id).n : 0;
    res.json({ publicKey, subscribed: n > 0, devices: n, ready: !!publicKey });
  });

  router.post('/', (req, res) => {
    const id = whose(req);
    if (!id) return res.status(400).json({ error: 'staff_id_required' });
    const { endpoint, keys } = req.body || {};
    if (!endpoint || !keys?.p256dh || !keys?.auth) return res.status(400).json({ error: 'bad_subscription' });
    db.prepare(`INSERT INTO report_push (staff_id, endpoint, p256dh, auth) VALUES (?,?,?,?)
      ON CONFLICT(endpoint) DO UPDATE SET staff_id=excluded.staff_id, p256dh=excluded.p256dh, auth=excluded.auth`)
      .run(id, String(endpoint), String(keys.p256dh), String(keys.auth));
    res.json({ ok: true });
  });

  router.delete('/', (req, res) => {
    const id = whose(req);
    const ep = req.body?.endpoint;
    if (ep) db.prepare("DELETE FROM report_push WHERE endpoint=?").run(String(ep));
    else if (id) db.prepare("DELETE FROM report_push WHERE staff_id=?").run(id);
    res.json({ ok: true });
  });

  // 대표: 누가 폰 알림을 켰는지 (직원 현황에 🔕 표시용)
  router.get('/who', (req, res) => {
    if (!req.rsess.isBoss) return res.status(403).json({ error: 'boss_only' });
    const out = {};
    for (const r of db.prepare("SELECT staff_id, COUNT(*) n FROM report_push GROUP BY staff_id").all()) out[r.staff_id] = r.n;
    res.json(out);
  });

  router.post('/test', async (req, res) => {
    const id = whose(req);
    const n = await sendTo(id, { title: '업무보고', body: '알림 테스트입니다. 이 알림이 보이면 설정 완료!' });
    if (!n) return res.status(400).json({ error: 'no_subscription' });
    res.json({ ok: true, sent: n });
  });

  return { router, sendTo, publicKey, fitPayload };
};
