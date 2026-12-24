/* VAMOS INSIDE Service Worker
 * - Static app shell caching only
 * - Strictly bypasses all auth, Firestore, API, and non-GET requests
 * - Cleans up old caches cleanly on new deployment
 */

const CACHE_NAME = 'vamos-inside-shell-v2';

const APP_SHELL_URLS = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/favicon.png',
  '/favicon.ico',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/pwa-maskable-512x512.png',
  '/apple-touch-icon.png',
];

const NEVER_CACHE_HOSTS = [
  'firestore.googleapis.com',
  'identitytoolkit.googleapis.com',
  'securetoken.googleapis.com',
  'firebase.googleapis.com',
  'firebaseinstallations.googleapis.com',
  'firebasestorage.googleapis.com',
  'firebaseio.com',
  'googleapis.com',
  'gstatic.com',
];

const ALLOWED_FONT_HOSTS = [
  'cdn.jsdelivr.net',
  'fonts.googleapis.com',
  'fonts.gstatic.com',
];

function shouldBypassCache(request, url) {
  // Never cache POST, PUT, PATCH, DELETE, etc.
  if (request.method !== 'GET') return true;

  // Never cache non-HTTP(S) schemes (e.g., chrome-extension://)
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return true;

  // Never cache Firebase/Auth/Firestore/API endpoints
  if (NEVER_CACHE_HOSTS.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`))) {
    // Only allow Google fonts if explicitly matched
    if (!ALLOWED_FONT_HOSTS.includes(url.hostname)) return true;
  }

  // Never cache same-origin dynamic API paths or service worker itself
  if (url.origin === self.location.origin) {
    if (
      url.pathname.startsWith('/api/') ||
      url.pathname.startsWith('/__/') ||
      url.pathname === '/sw.js'
    ) {
      return true;
    }
  } else {
    // Only cache known font CDNs cross-origin; bypass all other external requests
    if (!ALLOWED_FONT_HOSTS.includes(url.hostname)) return true;
  }

  return false;
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        Promise.allSettled(
          APP_SHELL_URLS.map((assetUrl) =>
            cache.add(new Request(assetUrl, { cache: 'reload' })).catch(() => undefined)
          )
        )
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((cacheNames) =>
        Promise.all(
          cacheNames
            .filter((name) => name !== CACHE_NAME)
            .map((name) => caches.delete(name))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Strict bypass for Auth, Firestore, API, mutations, and third-party requests
  if (shouldBypassCache(request, url)) {
    return;
  }

  // HTML Navigation requests: Network-first so latest deployments appear immediately
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok && response.type === 'basic') {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('/index.html', copy)).catch(() => {});
          }
          return response;
        })
        .catch(async () => {
          const cached = await caches.match('/index.html');
          return (
            cached ||
            new Response('오프라인 상태입니다. 인터넷 연결을 확인해 주세요.', {
              status: 503,
              headers: { 'Content-Type': 'text/plain; charset=utf-8' },
            })
          );
        })
    );
    return;
  }

  // Manifest: Network-first so app metadata updates promptly
  if (url.origin === self.location.origin && url.pathname === '/manifest.webmanifest') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {});
          }
          return response;
        })
        .catch(() => caches.match(request))
    );
    return;
  }

  // Static app assets & fonts: Stale-while-revalidate
  event.respondWith(
    caches.match(request).then((cachedResponse) => {
      const fetchPromise = fetch(request)
        .then((networkResponse) => {
          if (
            networkResponse &&
            networkResponse.status === 200 &&
            (networkResponse.type === 'basic' || networkResponse.type === 'cors')
          ) {
            const copy = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {});
          }
          return networkResponse;
        })
        .catch(() => cachedResponse);

      return cachedResponse || fetchPromise;
    })
  );
});

/* -------------------------------------------------------------
 * WEB PUSH NOTIFICATIONS (Appended without changing cache logic)
 * ------------------------------------------------------------- */
self.addEventListener('push', (event) => {
  if (!event.data) return;

  let payload = {};
  try {
    payload = event.data.json();
  } catch {
    payload = { title: 'VAMOS 업무포털', body: event.data.text() || '새 소식이 등록되었습니다.' };
  }

  const title = typeof payload.title === 'string' && payload.title ? payload.title : 'VAMOS 업무포털';
  const body = typeof payload.body === 'string' ? payload.body : '새 소식이 등록되었습니다.';
  const targetUrl =
    typeof payload.url === 'string' && payload.url.startsWith('/') ? payload.url : '/';
  const category = typeof payload.category === 'string' ? payload.category : '';
  const postId = typeof payload.postId === 'string' ? payload.postId : '';
  const tag =
    typeof payload.tag === 'string' && payload.tag
      ? payload.tag
      : `vamos-${category || 'notice'}-${postId || Date.now()}`;

  const options = {
    body,
    icon: typeof payload.icon === 'string' ? payload.icon : '/pwa-192x192.png',
    badge: typeof payload.badge === 'string' ? payload.badge : '/pwa-192x192.png',
    tag,
    renotify: true,
    vibrate: [120, 60, 120],
    data: {
      url: targetUrl,
      category,
      postId,
    },
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  const data = event.notification.data || {};
  const rawUrl = typeof data.url === 'string' && data.url.startsWith('/') ? data.url : '/';
  const absoluteUrl = new URL(rawUrl, self.location.origin).href;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if (client.url.startsWith(self.location.origin) && 'focus' in client) {
          client.postMessage({
            type: 'VAMOS_PUSH_NAVIGATE',
            menu: data.category || '',
            postId: data.postId || '',
            url: rawUrl,
          });
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(absoluteUrl);
      }
      return undefined;
    })
  );
});

self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      clientList.forEach((client) => {
        client.postMessage({ type: 'VAMOS_PUSH_SUBSCRIPTION_CHANGED' });
      });
    })
  );
});

