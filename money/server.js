// 나의 운동 — 피트니스 회원용 운동 가이드 (예전 '나의 비서' 자리 — 폴더·pm2 이름은 money, 주소는 /workout/ · 옛 /money/는 nginx가 /workout/으로 넘김)
// 로그인 없음. 화면 파일만 내보내고, 운동 기록은 회원 휴대폰(localStorage)에만 저장된다.
const express = require('express');
const path = require('path');

const PORT = Number(process.env.PORT) || 6070;
const app = express();
app.disable('x-powered-by');
app.use((req, res, next) => { res.set('X-Content-Type-Options', 'nosniff'); res.set('Referrer-Policy', 'same-origin'); next(); });
app.get('/api/health', (req, res) => res.json({ ok: true }));
app.use(express.static(path.join(__dirname, 'public'), {
  // 새 버전이 바로 보이도록 화면 파일은 매번 확인(304)
  setHeaders: res => res.set('Cache-Control', 'no-cache'),
}));
app.use((req, res) => res.status(404).send('Not found'));

if (require.main === module) app.listen(PORT, '127.0.0.1', () => console.log(`나의 운동 running on ${PORT}`));
module.exports = { app };
