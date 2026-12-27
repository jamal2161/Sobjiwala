const CACHE_NAME = 'sobjiwala-pwa-v8';
const APP_SHELL = [
  '/',
  '/index.html',
  '/customer/index.html',
  '/rider/index.html',
  '/admin/index.html',
  '/manifest.json',
  '/manifest-customer.json',
  '/manifest-rider.json',
  '/manifest-admin.json',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/apple-touch-icon.png',
  '/rider-192x192.png',
  '/rider-512x512.png',
  '/rider-apple-touch-icon.png',
  '/admin-192x192.png',
  '/admin-512x512.png',
  '/admin-apple-touch-icon.png',
];

function getPortalFallbackKey(pathname) {
  const path = (pathname || '/').toLowerCase();
  if (path === '/admin' || path.startsWith('/admin/')) return '/admin/index.html';
  if (path === '/rider' || path.startsWith('/rider/')) return '/rider/index.html';
  if (path === '/customer' || path.startsWith('/customer/')) return '/customer/index.html';
  return '/index.html';
}

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        Promise.all(
          APP_SHELL.map((url) =>
            cache.add(url).catch(() => undefined)
          )
        )
      )
      .catch(() => undefined)
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Never intercept live API, Supabase, Realtime, auth, or the service worker script itself
  if (
    url.hostname.includes('supabase.co') ||
    url.pathname === '/sw.js' ||
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/rest/') ||
    url.pathname.startsWith('/auth/') ||
    url.pathname.startsWith('/realtime/')
  ) {
    return;
  }

  // Always fetch manifests fresh so Chrome sees exact non-overlapping per-app manifests
  if (
    url.pathname.endsWith('manifest.json') ||
    url.pathname.endsWith('manifest-customer.json') ||
    url.pathname.endsWith('manifest-rider.json') ||
    url.pathname.endsWith('manifest-admin.json')
  ) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => undefined);
          }
          return response;
        })
        .catch(() => caches.match(request))
    );
    return;
  }

  // Navigation requests (/, /customer, /rider, /admin): keep each portal's HTML cached separately
  if (request.mode === 'navigate') {
    const portalKey = getPortalFallbackKey(url.pathname);
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(portalKey, copy)).catch(() => undefined);
          }
          return response;
        })
        .catch(() =>
          caches.match(portalKey).then((cached) => cached || caches.match('/index.html'))
        )
    );
    return;
  }

  const isSameOrigin = url.origin === self.location.origin;
  const isFont =
    url.hostname === 'fonts.googleapis.com' ||
    url.hostname === 'fonts.gstatic.com';
  const isScriptOrStyle =
    request.destination === 'script' ||
    request.destination === 'style' ||
    url.pathname.endsWith('.js') ||
    url.pathname.endsWith('.mjs') ||
    url.pathname.endsWith('.css');

  // Network-first with cache fallback for same-origin JS & CSS so updates take effect immediately
  if (isSameOrigin && isScriptOrStyle) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => undefined);
          }
          return response;
        })
        .catch(() => caches.match(request))
    );
    return;
  }

  if (isSameOrigin || isFont) {
    event.respondWith(
      caches.match(request).then((cached) => {
        const networkFetch = fetch(request)
          .then((response) => {
            if (response && (response.ok || response.type === 'opaque')) {
              const copy = response.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => undefined);
            }
            return response;
          })
          .catch(() => cached);

        return cached || networkFetch;
      })
    );
  }
});

// Handle background Web Push notifications (ready for full closed-app ringing when push server is configured)
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    try {
      data = { body: event.data ? event.data.text() : '' };
    } catch {
      data = {};
    }
  }

  const isCall = data.type === 'incoming_call';
  const targetUrl = data.url || (data.role === 'rider' ? '/rider' : '/');
  const title = data.title || (isCall ? 'ইনকামিং অ্যাপ কল' : 'সবজিওয়ালা');
  const options = {
    body: data.body || (isCall ? 'কল ধরতে ট্যাপ করুন।' : ''),
    tag: data.tag || (isCall && data.callId ? `sobjiwala-call-${data.callId}` : 'sobjiwala-alert'),
    icon: data.icon || (data.role === 'rider' ? '/rider-192x192.png' : '/pwa-192x192.png'),
    badge: data.role === 'rider' ? '/rider-192x192.png' : '/pwa-192x192.png',
    silent: false,
    renotify: Boolean(isCall),
    requireInteraction: Boolean(isCall),
    vibrate: isCall ? [500, 200, 500, 200, 500, 200, 500] : [200, 100, 200],
    actions: isCall
      ? [
          { action: 'answer', title: 'রিসিভ করুন' },
          { action: 'decline', title: 'কেটে দিন' },
        ]
      : [],
    data: {
      url: targetUrl,
      callId: data.callId || '',
      orderId: data.orderId || '',
      type: data.type || 'general',
    },
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

// Focus or open the installed Customer/Rider PWA and forward Answer/Decline call actions
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const notifData = (event.notification && event.notification.data) || {};
  const targetUrl = notifData.url || '/';
  const callId = notifData.callId || '';
  const clickedAction = event.action || 'open';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      const matchingClient = windowClients.find((client) => {
        const clientPath = (() => {
          try {
            return new URL(client.url).pathname;
          } catch {
            return '';
          }
        })();
        return targetUrl === '/rider'
          ? clientPath.startsWith('/rider')
          : !clientPath.startsWith('/rider') && !clientPath.startsWith('/admin');
      });

      // If user tapped Decline on the notification, tell the app to decline without pulling it forward
      if (clickedAction === 'decline') {
        if (matchingClient) {
          matchingClient.postMessage({
            type: 'SOBJIWALA_CALL_ACTION',
            action: 'decline',
            callId,
          });
        }
        return undefined;
      }

      if (matchingClient) {
        if (callId) {
          matchingClient.postMessage({
            type: 'SOBJIWALA_CALL_ACTION',
            action: clickedAction === 'answer' ? 'answer' : 'open',
            callId,
          });
        }
        if ('focus' in matchingClient) {
          return matchingClient.focus();
        }
      }

      if (self.clients.openWindow) {
        const openUrl =
          callId && clickedAction === 'answer'
            ? `${targetUrl}${targetUrl.includes('?') ? '&' : '?'}callAction=answer&callId=${encodeURIComponent(callId)}`
            : targetUrl;
        return self.clients.openWindow(openUrl);
      }
      return undefined;
    })
  );
});
