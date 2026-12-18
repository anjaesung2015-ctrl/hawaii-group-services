// 화면 파일만 캐시(체육관 와이파이가 끊겨도 앱이 뜨게). 네트워크 먼저, 안 되면 캐시.
const CACHE = 'workout-v6';
// 회원 전용 파일(app.js 등)은 설치 때 받지 않는다 — 로그인 후 열 때 캐시에 들어간다
const SHELL = ['./', 'index.html', 'login.js', 'i18n/ko.js', 'i18n/mn.js', 'i18n/en.js', 'manifest.json', 'icon-192.png', 'icon.svg'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.includes('/api/')) return;
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); } return r; })
    .catch(() => caches.match(e.request).then(m => m || caches.match('index.html'))));
});
