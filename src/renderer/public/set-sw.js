// RoarList on set offline (Alex, 10 Dec 2026: "it has to work offline somehow"): the network first, the last good copy
// of the page and its files when there is none. The list itself and its pictures are kept by the page (localStorage and
// the 'roarlist-set-img' cache); ticks made with no signal wait on the device and go up when it is back.
const CACHE = 'roarlist-set-v1'
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('roarlist-set-v') && k !== CACHE) await caches.delete(k)
  await self.clients.claim()
})()))
self.addEventListener('message', (e) => {
  // the page lists what it loaded before this worker took over, so the first visit is enough
  const urls = (e.data && e.data.cache) || []
  e.waitUntil(caches.open(CACHE).then((c) => Promise.all(urls.map((u) => c.add(u).catch(() => {})))))
})
self.addEventListener('fetch', (e) => {
  const r = e.request
  if (r.method !== 'GET' || new URL(r.url).origin !== location.origin) return
  e.respondWith(
    fetch(r)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone()
          caches.open(CACHE).then((c) => c.put(r, copy))
        }
        return res
      })
      .catch(() => caches.match(r, { ignoreSearch: true, ignoreVary: true }).then((m) => m || Response.error())),
  )
})
