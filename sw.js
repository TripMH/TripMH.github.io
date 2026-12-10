// TripMH Service Worker v51 — Offline Ready, Auth-Safe & Clean Ad-Shield
const CACHE_NAME = 'tripmh-offline-v51';
const CORE_ASSETS = ['./', './index.html', './manifest.json'];

const AD_BLOCK_HOSTS = [
  'doubleclick.net', 'googlesyndication.com', 'googleadservices.com',
  'adservice.google.com', '2mdn.net', 'taboola.com', 'outbrain.com',
  'criteo.com', 'adnxs.com', 'pubmatic.com', 'rubiconproject.com'
];

function isBlockedAdUrl(url) {
  const host = url.hostname.toLowerCase();
  return AD_BLOCK_HOSTS.some(h => host === h || host.endsWith('.' + h));
}

self.addEventListener('install', event => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache =>
      Promise.allSettled(
        CORE_ASSETS.map(async url => {
          const res = await fetch(new Request(url, { cache: 'no-cache' }));
          if (res && res.ok) await cache.put(url, res.clone());
        })
      )
    )
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);

  if (isBlockedAdUrl(url)) {
    event.respondWith(new Response(null, { status: 204, statusText: 'Blocked by AdShield' }));
    return;
  }

  // מתעלם מבקשות חיצוניות ומנתיבי אימות Firebase כדי לא לשבש התחברות/מפות/הקראה
  if (url.origin !== self.location.origin || url.pathname.includes('/__/')) return;

  event.respondWith(
    caches.open(CACHE_NAME).then(async cache => {
      const cachedResponse = await cache.match(event.request);
      const fetchPromise = fetch(event.request).then(networkResponse => {
        if (networkResponse && networkResponse.ok && networkResponse.status === 200) {
          cache.put(event.request, networkResponse.clone());
        }
        return networkResponse;
      }).catch(async () => {
        if (event.request.mode === 'navigate') {
          return (await cache.match('./index.html')) || (await cache.match('./'));
        }
        return cachedResponse || Response.error();
      });

      return cachedResponse || fetchPromise;
    })
  );
});
