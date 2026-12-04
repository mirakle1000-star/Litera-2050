// Offline app shell: precache index + its assets on install, cache-first for everything same-origin.
importScripts('./report-core.js')
const CACHE = 'litera-v6'
const scope = self.registration.scope
// Precache everything the app needs to start AND to open a book offline: the page, its scripts/styles, and the lazy chunks they reference.
const EXTRA = ['pdfjs/pdf.worker.mjs', 'pdfjs/text_layer_builder.css', 'pdfjs/annotation_layer_builder.css', 'report-core.js', 'manifest.webmanifest']
const SKIP = /kokoro|onnx|ort-wasm/i                       // the optional offline voice is downloaded on demand
self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE), seen = new Set()
    const grab = async (url, depth) => {
      if (seen.has(url) || seen.size > 120 || SKIP.test(url) || !url.startsWith(scope)) return
      seen.add(url)
      try {
        const r = await fetch(url, { cache: 'reload' }); if (!r.ok) return
        if (!url.endsWith('/') && /text\/html/.test(r.headers.get('content-type') || '')) return      // a fallback page, not the file
        await c.put(url, r.clone())
        if (depth < 3 && /\.(js|mjs|css)$|\/$/.test(url)) {
          const t = await r.text()
          const refs = [...t.matchAll(/["'`(]([^"'`()\s]*?[\w.-]+\.(?:js|mjs|css|webp|png|svg|woff2?))(?=["'`)])/g)].flatMap(m => [url, scope].map(base => { try { return new URL(m[1], base).href } catch { return null } })).filter(Boolean)   // refs are relative to the file or to the page
          await Promise.all(refs.map(u => grab(u, depth + 1)))
        }
      } catch {}
    }
    await grab(scope, 0)
    await Promise.all(EXTRA.map(f => grab(new URL(f, scope).href, 3)))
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
    if (r.mode === 'navigate') {            // live page first, so a new deploy is picked up; cached copy only when offline
      try { const n = await fetch(r); if (n.ok) caches.open(CACHE).then(c => c.put(scope, n.clone())); return n } catch { return (await caches.match(scope)) || (await caches.match(scope + 'index.html')) || Response.error() }
    }
    const hit = await caches.match(r, { ignoreSearch: true, ignoreVary: true })
    if (hit) { fetch(r).then(n => n.ok && caches.open(CACHE).then(c => c.put(r, n))).catch(() => {}); return hit }
    try {
      const n = await fetch(r)
      if (n.ok) caches.open(CACHE).then(c => c.put(r, n.clone()))
      return n
    } catch { return r.mode === 'navigate' ? caches.match(scope) : Response.error() }
  })())
})

/* ---- weekly reading report: runs from Periodic Background Sync even when Litera is closed, no internet needed ---- */
const idb = () => new Promise((res, rej) => { const q = indexedDB.open('keyval-store'); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error) })
const idbGet = async k => { const d = await idb(); return new Promise(r => { const t = d.transaction('keyval').objectStore('keyval').get(k); t.onsuccess = () => r(t.result); t.onerror = () => r(undefined) }) }
const idbSet = async (k, v) => { const d = await idb(); return new Promise(r => { const t = d.transaction('keyval', 'readwrite'); t.objectStore('keyval').put(v, k); t.oncomplete = () => r() }) }
const idbBooks = async () => { const d = await idb(); return new Promise(r => { const out = []; const q = d.transaction('keyval').objectStore('keyval').openCursor(IDBKeyRange.bound('book:', 'book:\uffff')); q.onsuccess = () => { const c = q.result; if (!c) return r(out); const { title, progress, finishedAt, lastOpened } = c.value; out.push({ title, progress, finishedAt, lastOpened }); c.continue() }; q.onerror = () => r(out) }) }
async function weeklyReport(force) {
  const remind = { on: false, day: 1, hour: 9, last: 0, ...(await idbGet('remind')) }
  const now = Date.now()
  if (!force && !self.LiteraReport.reportDue(remind, now)) return
  if (!force) { // if the app window is open and visible it delivers the report itself
    const cs = await self.clients.matchAll({ type: 'window' }); if (cs.some(c => c.visibilityState === 'visible')) return
  }
  const rep = self.LiteraReport.buildReport({ plans: (await idbGet('plans')) || [], monthGoals: (await idbGet('monthGoals')) || {}, stats: (await idbGet('stats')) || {}, books: await idbBooks() })
  await self.registration.showNotification(rep.title, { body: rep.body, tag: 'litera-weekly', renotify: true, data: { url: scope } })
  if (!force) await idbSet('remind', { ...remind, last: now })
  const n = (await idbGet('notifs')) || []
  n.unshift({ id: Math.random().toString(36).slice(2, 9), text: rep.title + '\n' + rep.lines.join('\n'), at: now, read: false })
  await idbSet('notifs', n.slice(0, 40))
}
self.addEventListener('periodicsync', e => { if (e.tag === 'litera-weekly') e.waitUntil(weeklyReport(false)) })
self.addEventListener('message', e => { if (e.data === 'litera-check-report') e.waitUntil(weeklyReport(false)) })
self.addEventListener('notificationclick', e => {
  e.notification.close()
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(cs => cs[0] ? cs[0].focus() : self.clients.openWindow(scope)))
})
