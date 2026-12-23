const express = require('express');
const bcrypt = require('bcryptjs');
const { hashPin, normalizePhone, validPhone, validPin, today, LEVELS, getSettings, OFFICER_ROLE_SQL, parseBirthday } = require('../lib/db');
const { removeChatPhoto, removePhoto, setMemberPhoto } = require('../lib/photos');

module.exports = function memberRoutes(db, auth) {
  const router = express.Router();
  router.use(auth.requireClub);

  // :id 는 동호인 회원만 — 선수반 선수는 /api/elite/players 에서 다룬다
  router.param('id', (req, res, next, id) =>
    db.prepare("SELECT 1 FROM member WHERE id=? AND program='club'").get(id) ? next() : res.status(404).json({ error: 'not_found' }));

  // PIN 이 아직 자기 번호 뒤 4자리인가 — 번호를 보여주면 남이 그 계정으로 로그인할 수 있다.
  // 비교가 느려서(bcrypt) 결과를 기억해 두고, 운영에서는 켜질 때 미리 한 번 계산한다. PIN·번호를 바꾸면 새로 계산된다
  const pinSeen = new Map();
  async function pinIsPhone(m) {
    const key = `${m.phone}:${m.pin_hash}`;
    if (!pinSeen.has(key)) pinSeen.set(key, await bcrypt.compare(m.phone.slice(-4), m.pin_hash));
    return pinSeen.get(key);
  }
  // 일반 회원에게 번호를 보여줄 사람 — 활동 회원 중 PIN 이 번호 뒤 4자리가 아닌 사람
  async function openPhones() {
    const out = new Map();
    for (const m of db.prepare("SELECT id, phone, pin_hash FROM member WHERE program='club' AND status='active'").all()) {
      if (!await pinIsPhone(m)) out.set(m.id, m.phone);
    }
    return out;
  }
  if (process.env.NODE_ENV === 'production') openPhones().catch(e => console.error('[members]', e.message));

  // 명단 — 전화번호는 회원끼리도 본다 (2026-12-23 사장님). 가입일·메모는 관리자만
  router.get('/', async (req, res) => {
    const rows = db.prepare(`SELECT id, name, phone, role, title, level, status, joined_at, memo, is_owner, is_coach, dues_manager, results_manager, photo, birthday,
                                    ${OFFICER_ROLE_SQL} AS officer_role,
                                    (SELECT COUNT(*) FROM result_entry e WHERE e.member_id = m.id AND e.place <= 3) AS trophies
                             FROM member m WHERE program='club' ORDER BY is_owner DESC, role='member', is_coach DESC, status='dormant', name`).all();
    if (req.me.role === 'admin' || req.me.is_owner) return res.json(rows);
    let phones;
    try { phones = await openPhones(); } catch { phones = new Map(); }   // 확인을 못 하면 번호 없이 보여준다
    phones.set(req.me.id, req.me.phone);
    res.json(rows.map(m => ({ id: m.id, name: m.name, ...(phones.get(m.id) ? { phone: phones.get(m.id) } : {}), level: m.level, status: m.status, role: m.role, title: m.title, is_owner: m.is_owner, is_coach: m.is_coach, dues_manager: m.dues_manager, results_manager: m.results_manager, photo: m.photo, birthday: m.birthday, officer_role: m.officer_role, trophies: m.trophies })));
  });

  router.post('/', auth.requireAdmin, (req, res) => {
    const b = req.body || {};
    const name = String(b.name || '').trim();
    const phone = normalizePhone(b.phone);
    const pin = String(b.pin || '').trim() || phone.slice(-4);   // 비워두면 번호 뒤 4자리가 첫 PIN
    const level = LEVELS.includes(b.level) ? b.level : 'beginner';
    const joined_at = /^\d{4}-\d{2}-\d{2}$/.test(b.joined_at || '') ? b.joined_at : today();

    if (!name) return res.status(400).json({ error: 'name_required' });
    if (!validPhone(phone)) return res.status(400).json({ error: 'bad_phone' });
    if (!validPin(pin)) return res.status(400).json({ error: 'pin_4_digits' });
    if (db.prepare('SELECT id FROM member WHERE phone=?').get(phone)) return res.status(409).json({ error: 'phone_taken' });

    const r = db.prepare(`INSERT INTO member (name, phone, pin_hash, role, title, level, status, joined_at, memo, is_coach)
                          VALUES (?,?,?,?,?,?,?,?,?,?)`)
      .run(name, phone, hashPin(pin), b.role === 'admin' ? 'admin' : 'member',
           String(b.title || '').trim() || null, level,
           b.status === 'dormant' ? 'dormant' : 'active', joined_at, String(b.memo || '').trim() || null, req.me.is_owner ? isOn(b.is_coach) : 0);   // 코치(월회비 면제)는 오너만

    // 입회비는 가입한 달의 미납 한 줄로 바로 세워둔다 (받아야 할 돈을 잊지 않도록)
    const { joining_fee } = getSettings(db);
    if (joining_fee > 0) {
      db.prepare(`INSERT INTO due (member_id, kind, period, amount) VALUES (?,'joining',?,?)
                  ON CONFLICT(member_id, kind, period) DO NOTHING`)
        .run(r.lastInsertRowid, joined_at.slice(0, 7), joining_fee);
    }
    res.json({ ok: true, id: r.lastInsertRowid, first_pin: pin });
  });

  router.patch('/:id', auth.requireAdmin, (req, res) => {
    const m = db.prepare('SELECT * FROM member WHERE id=?').get(req.params.id);
    if (!m) return res.status(404).json({ error: 'not_found' });
    const b = req.body || {};
    const f = [], v = [];

    if ('name' in b) {
      const name = String(b.name || '').trim();
      if (!name) return res.status(400).json({ error: 'name_required' });
      f.push('name=?'); v.push(name);
    }
    if ('phone' in b) {
      const phone = normalizePhone(b.phone);
      if (!validPhone(phone)) return res.status(400).json({ error: 'bad_phone' });
      const dup = db.prepare('SELECT id FROM member WHERE phone=? AND id<>?').get(phone, m.id);
      if (dup) return res.status(409).json({ error: 'phone_taken' });
      f.push('phone=?'); v.push(phone);
    }
    if ('level' in b && LEVELS.includes(b.level)) { f.push('level=?'); v.push(b.level); }
    if ('status' in b) { f.push('status=?'); v.push(b.status === 'dormant' ? 'dormant' : 'active'); }
    if ('title' in b) { f.push('title=?'); v.push(String(b.title || '').trim() || null); }
    // 코치 = 월회비 면제라 오너만 바꾼다 (값이 그대로면 운영진이 보내도 괜찮다)
    if ('is_coach' in b && isOn(b.is_coach) !== (m.is_coach ? 1 : 0)) {
      if (!req.me.is_owner) return res.status(403).json({ error: 'owner_only' });
      f.push('is_coach=?'); v.push(isOn(b.is_coach));
    }
    if ('memo' in b) { f.push('memo=?'); v.push(String(b.memo || '').trim() || null); }
    if ('joined_at' in b && /^\d{4}-\d{2}-\d{2}$/.test(b.joined_at)) { f.push('joined_at=?'); v.push(b.joined_at); }
    if ('birthday' in b) {          // 회원 본인이 적는 게 기본, 운영진도 대신 고쳐 줄 수 있다
      const bd = parseBirthday(b.birthday);
      if (bd.error) return res.status(400).json({ error: bd.error });
      f.push('birthday=?'); v.push(bd.value);
    }
    if ('role' in b) {
      // 운영진 권한을 주고 거두는 것은 오너만 (사장님이 직접 권한을 준 사람만 운영진이 된다)
      if (!req.me.is_owner) return res.status(403).json({ error: 'owner_only' });
      const role = b.role === 'admin' ? 'admin' : 'member';
      // 관리자가 한 명도 없는 상태를 만들 수는 없다 (아무도 못 들어가는 앱이 된다)
      if (role === 'member' && m.role === 'admin' && lastAdmin(db, m.id)) {
        return res.status(409).json({ error: 'last_admin' });
      }
      f.push('role=?'); v.push(role);
    }
    if ('dues_manager' in b) {
      // 회비 담당도 오너만 정한다
      if (!req.me.is_owner) return res.status(403).json({ error: 'owner_only' });
      f.push('dues_manager=?'); v.push(isOn(b.dues_manager));
    }
    if ('results_manager' in b && isOn(b.results_manager) !== (m.results_manager ? 1 : 0)) {
      // 성적 담당도 오너만 정한다 (값이 그대로면 운영진이 보내도 괜찮다)
      if (!req.me.is_owner) return res.status(403).json({ error: 'owner_only' });
      f.push('results_manager=?'); v.push(isOn(b.results_manager));
    }
    if (!f.length) return res.status(400).json({ error: 'no_changes' });

    v.push(m.id);
    db.prepare(`UPDATE member SET ${f.join(', ')} WHERE id=?`).run(...v);
    res.json({ ok: true });
  });

  // 운영진이 회원 사진을 넣어주거나 지운다 (본인은 /auth/photo)
  router.put('/:id/photo', auth.requireAdmin, (req, res) => {
    if (!req.body?.photo_data) return res.status(400).json({ error: 'bad_photo' });
    let photo;
    try { photo = setMemberPhoto(db, req.params.id, req.body.photo_data); }
    catch (e) { return res.status(400).json({ error: e.message }); }
    if (photo === undefined) return res.status(404).json({ error: 'not_found' });
    res.json({ ok: true, photo });
  });
  router.delete('/:id/photo', auth.requireAdmin, (req, res) => {
    if (setMemberPhoto(db, req.params.id, null) === undefined) return res.status(404).json({ error: 'not_found' });
    res.json({ ok: true, photo: null });
  });

  // 관리자가 PIN을 새로 정해준다 (잊어버린 회원용)
  router.post('/:id/pin', auth.requireAdmin, (req, res) => {
    const pin = String(req.body?.pin || '');
    if (!validPin(pin)) return res.status(400).json({ error: 'pin_4_digits' });
    const r = db.prepare('UPDATE member SET pin_hash=? WHERE id=?').run(hashPin(pin), req.params.id);
    if (!r.changes) return res.status(404).json({ error: 'not_found' });
    res.json({ ok: true });
  });

  // 회원 삭제는 오너만 (회칙 제31조 — 제명은 클럽 오너 최종 결정)
  router.delete('/:id', auth.requireOwner, (req, res) => {
    const m = db.prepare('SELECT * FROM member WHERE id=?').get(req.params.id);
    if (!m) return res.status(404).json({ error: 'not_found' });
    if (m.is_owner) return res.status(409).json({ error: 'cannot_delete_owner' });
    if (m.role === 'admin' && lastAdmin(db, m.id)) return res.status(409).json({ error: 'last_admin' });

    // 지우면 그 사람의 회비·참석 기록도 함께 사라진다. 기록을 남기려면 '휴면'으로 돌린다.
    // 그 사람이 쓴 일정·공지는 남긴다 — 작성자 표시만 지운다.
    // (그냥 지우면 event.created_by·notice.created_by 가 막아서 삭제가 실패한다)
    const dmPhotos = db.prepare(`SELECT c.photo, c.photos FROM chat_msg c JOIN chat_room r ON r.id=c.room_id
                                  WHERE r.kind='dm' AND (r.a_id=? OR r.b_id=?) AND c.photo IS NOT NULL`).all(m.id, m.id)
      .flatMap(c => { try { const a = JSON.parse(c.photos || 'null'); if (Array.isArray(a)) return a; } catch { /* 한 장 */ } return [c.photo]; });
    db.transaction(() => {
      db.prepare('UPDATE event  SET created_by=NULL WHERE created_by=?').run(m.id);
      db.prepare('UPDATE notice SET created_by=NULL WHERE created_by=?').run(m.id);
      db.prepare('UPDATE join_request SET decided_by=NULL WHERE decided_by=?').run(m.id);
      db.prepare('DELETE FROM member WHERE id=?').run(m.id);
    })();
    for (const p of dmPhotos) removeChatPhoto(db, p);
    removePhoto(m.photo);
    res.json({ ok: true });
  });

  return router;
};

const lastAdmin = (db, id) =>
  db.prepare("SELECT COUNT(*) c FROM member WHERE role='admin' AND id<>?").get(id).c === 0;

// 화면 select 는 '1'/'0', API 는 true/false — 둘 다 받는다
function isOn(x) { return x === true || x === 1 || x === '1' || x === 'true' ? 1 : 0; }
