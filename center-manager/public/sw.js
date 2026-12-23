// 옛 센터 예약 앱의 서비스워커를 스스로 지운다
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.registration.unregister()));
