// Offline app shell: precache index + its assets on install, cache-first for everything same-origin.
const CACHE = 'litera-v2'
const scope = self.registration.scope
self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE)
    const html = await (await fetch(scope, { cache: 'reload' })).text()
    const urls = [...html.matchAll(/(?:src|href)="(\.?\/?[^"]+\.(?:js|css|svg|webmanifest))"/g)].map(m => new URL(m[1], scope).href)
    await c.addAll([scope, ...urls, scope + 'pdfjs/pdf.worker.mjs'])
    self.skipWaiting()
  })())
})
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()))
})
self.addEventListener('fetch', e => {
  const r = e.request
  if (r.method !== 'GET' || !r.url.startsWith(self.location.origin)) return
  e.respondWith((async () => {
    const hit = await caches.match(r, { ignoreSearch: true })
    if (hit) { fetch(r).then(n => n.ok && caches.open(CACHE).then(c => c.put(r, n))).catch(() => {}); return hit }
    try {
      const n = await fetch(r)
      if (n.ok) caches.open(CACHE).then(c => c.put(r, n.clone()))
      return n
    } catch { return r.mode === 'navigate' ? caches.match(scope) : Response.error() }
  })())
})
