/* intheloop. service worker — caches static assets only.
   Never caches API responses, transcripts, or user data. */
const CACHE = 'intheloop-static-v2'
const PRECACHE = ['/', '/index.html', '/logo.svg', '/icon-192.png', '/icon-512.png', '/manifest.webmanifest']

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(PRECACHE)))
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))),
  )
  self.clients.claim()
})

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  // API calls and non-GET are never cached.
  if (event.request.method !== 'GET' || url.pathname.startsWith('/api/')) return
  // Same-origin static assets: cache-first with network refresh.
  if (url.origin === self.location.origin) {
    const isPageShell = event.request.mode === 'navigate' || url.pathname === '/index.html'
    if (isPageShell) {
      // Always prefer the current deployment's HTML. Falling back to an old
      // cached index can keep pointing at a bundle from a previous release.
      event.respondWith(
        fetch(event.request)
          .then((response) => {
            if (response.ok) {
              const copy = response.clone()
              caches.open(CACHE).then((cache) => cache.put(event.request, copy))
            }
            return response
          })
          .catch(async () => (await caches.match(event.request)) ?? Response.error()),
      )
      return
    }
    event.respondWith(
      caches.match(event.request).then((cached) => {
        const fetched = fetch(event.request)
          .then((response) => {
            if (response.ok) {
              const copy = response.clone()
              caches.open(CACHE).then((cache) => cache.put(event.request, copy))
            }
            return response
          })
          .catch(() => cached)
        return cached || fetched
      }),
    )
  }
})
