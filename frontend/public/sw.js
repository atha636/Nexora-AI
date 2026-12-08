/* Nexora service worker: makes the app installable and lets its own shell (not your data) open offline.
 *
 * Rules, in order of importance:
 *  1. Never touch /api/ requests. They always go straight to the network, so login, leads, the AI
 *     assistant and every number on screen are always live and never served stale or from cache.
 *  2. Cache this build's own JS/CSS/fonts (content-hashed by Vite, so each new build gets new names
 *     and the old cache is simply dropped — no stale-code bugs).
 *  3. For navigations (opening the app, or a refresh), try the network first; fall back to the
 *     cached shell only when there's truly no connection, so people online always see the latest app.
 */

const VERSION = 'nexora-v1'
const SHELL_URL = '/'

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(VERSION).then((cache) => cache.addAll([SHELL_URL, '/manifest.webmanifest'])).then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

function isApi(url) {
  return url.pathname.startsWith('/api/')
}

self.addEventListener('fetch', (event) => {
  const req = event.request
  const url = new URL(req.url)
  if (req.method !== 'GET' || url.origin !== self.location.origin || isApi(url)) return // let the browser handle it normally

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          caches.open(VERSION).then((cache) => cache.put(SHELL_URL, res.clone()))
          return res
        })
        .catch(() => caches.match(SHELL_URL).then((res) => res || Response.error())),
    )
    return
  }

  // Built assets are named with a content hash, so "cache, falling back to network" is always safe.
  event.respondWith(
    caches.match(req).then(
      (cached) =>
        cached ||
        fetch(req).then((res) => {
          if (res.ok && (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/icons/'))) {
            caches.open(VERSION).then((cache) => cache.put(req, res.clone()))
          }
          return res
        }),
    ),
  )
})

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting()
})