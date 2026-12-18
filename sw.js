// 서비스 워커 : 앱 파일 미리 저장, 온라인이면 새 파일 우선(network-first), 오프라인이면 저장본 사용, 웹 폰트는 저장본 우선
// 앱 파일을 바꾸면 CACHE 버전을 올린다
const CACHE = 'big-story-v5';
// 같은 사이트(github.io)의 다른 앱 캐시는 지우지 않도록 이 앱 캐시만 골라 정리
const CACHE_PREFIX = CACHE.replace(/\d+$/, '');
const ASSETS = [
  './', './index.html', './styles.css', './app.js', './data/old-testament.json', './data/new-testament.json', './manifest.webmanifest',
  './icons/icon-192.png', './icons/icon-512.png', './icons/icon-maskable-512.png'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith(CACHE_PREFIX) && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// 웹 폰트(Google Fonts) : 한 번 받으면 저장본 우선
const FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (FONT_HOSTS.includes(url.hostname)) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok || res.type === 'opaque') { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
      return res;
    })));
    return;
  }
  if (url.origin !== self.location.origin) return;
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true }).then((hit) => hit || caches.match('./index.html')))
  );
});
