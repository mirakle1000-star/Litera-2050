import { get, set, del, entries } from 'idb-keyval'
import { makeBook } from '../vendor/foliate-js/view.js'

const EXT = /\.(epub|pdf)$/i
export const fsSupported = 'showDirectoryPicker' in window

export const getDirs = async () => (await get('dirs')) || []
export const saveDirs = d => set('dirs', d)
export const getSettings = async () => ({ name: 'Kay', goal: 50, avatar: '', ...(await get('settings')) })
export const saveSettings = s => set('settings', s)

export async function allBooks() {
  const all = await entries()
  return all.filter(([k]) => typeof k === 'string' && k.startsWith('book:')).map(([, v]) => v)
}
export const saveBook = b => set('book:' + b.id, b)
export const removeBook = id => del('book:' + id)

export async function ensurePermission(handle, request = true) {
  const o = { mode: 'read' }
  if ((await handle.queryPermission(o)) === 'granted') return true
  return request && (await handle.requestPermission(o)) === 'granted'
}

async function* walk(dir, path = '') {
  for await (const [name, h] of dir.entries()) {
    if (name.startsWith('.')) continue
    if (h.kind === 'directory') yield* walk(h, path + name + '/')
    else if (EXT.test(name)) yield { handle: h, path: path + name }
  }
}

/** Cover palette: dominant colour (white / black / yellow / blue / red … by area), an accent colour for mixed covers,
 *  and the text colour (white or near-black) that reads best on the main colour. */
export function coverPalette(src) {
  return new Promise(res => {
    if (!src) return res({ v: 2 })
    const img = new Image()
    img.onload = () => {
      try {
        const W = 36, H = Math.max(12, Math.round((img.height / img.width) * 36))
        const c = document.createElement('canvas'); c.width = W; c.height = H
        const x = c.getContext('2d', { willReadFrequently: true })
        x.drawImage(img, img.width * 0.05, img.height * 0.04, img.width * 0.9, img.height * 0.92, 0, 0, W, H)   // ignore printed borders
        const d = x.getImageData(0, 0, W, H).data
        const hsl = (r, g, b) => {
          r /= 255; g /= 255; b /= 255
          const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, dd = mx - mn
          let h = 0
          if (dd) h = mx === r ? ((g - b) / dd) % 6 : mx === g ? (b - r) / dd + 2 : (r - g) / dd + 4
          return [Math.round(((h * 60) + 360) % 360), dd ? dd / (1 - Math.abs(2 * l - 1)) : 0, l]
        }
        const bk = new Map(); let tot = 0
        for (let i = 0; i < d.length; i += 4) {
          const [h, s, l] = hsl(d[i], d[i + 1], d[i + 2])
          const key = s < 0.18 || l < 0.1 || l > 0.93 ? 'g' + Math.min(3, Math.floor(l * 4)) : 'h' + Math.floor(h / 30)
          const w = 1 + (s >= 0.18 ? s * 0.8 : 0)
          const o = bk.get(key) || { w: 0, r: 0, g: 0, b: 0 }
          o.w += w; o.r += d[i] * w; o.g += d[i + 1] * w; o.b += d[i + 2] * w; bk.set(key, o); tot += w
        }
        const list = [...bk.values()].sort((a, b) => b.w - a.w).map(o => ({ w: o.w / tot, r: o.r / o.w, g: o.g / o.w, b: o.b / o.w }))
        const col = o => { const [h, s, l] = hsl(o.r, o.g, o.b); return { h, s: Math.round(s * 100), l: Math.round(l * 100) } }
        const main = list[0], mc = col(main)
        let accent = null
        for (const o of list.slice(1)) {
          const ac = col(o)
          const dh = Math.min(Math.abs(ac.h - mc.h), 360 - Math.abs(ac.h - mc.h))
          if (o.w >= 0.1 && (Math.abs(ac.l - mc.l) > 30 || (dh >= 30 && ac.s > 25 && mc.s > 15))) { accent = ac; break }
        }
        const lin = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }
        const L = 0.2126 * lin(main.r) + 0.7152 * lin(main.g) + 0.0722 * lin(main.b)
        res({ v: 2, main: mc, accent, ink: L > 0.35 ? '#15151b' : '#ffffff' })
      } catch { res({ v: 2 }) }
    }
    img.onerror = () => res({ v: 2 }); img.src = src
  })
}

const hueOf = s => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360; return h }
const first = v => (Array.isArray(v) ? v[0] : v)
const lang = v => (typeof v === 'string' ? v : v && (Object.values(v)[0] ?? ''))
const names = v => {
  const a = Array.isArray(v) ? v : v ? [v] : []
  return a.map(x => (typeof x === 'string' ? x : lang(x?.name))).filter(Boolean).join(', ')
}

async function thumb(blob) {
  if (!blob) return null
  try {
    const bmp = await createImageBitmap(blob)
    const w = 240, h = Math.round((bmp.height / bmp.width) * w)
    const c = new OffscreenCanvas(w, h)
    c.getContext('2d').drawImage(bmp, 0, 0, w, h)
    const out = await c.convertToBlob({ type: 'image/jpeg', quality: 0.75 })
    return await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(out) })
  } catch { return null }
}

async function readMeta(file, path) {
  const base = file.name.replace(EXT, '')
  const kind = /\.pdf$/i.test(file.name) ? 'pdf' : 'epub'
  let title = base, author = '', year = '', cover = null, subjects = [], description = ''
  try {
    const book = await makeBook(file)
    const m = book.metadata || {}
    title = lang(m.title) || base
    author = names(m.author)
    const d = first(m.published) || ''
    year = String(d).slice(0, 4).match(/^\d{4}$/) ? String(d).slice(0, 4) : ''
    subjects = (Array.isArray(m.subject) ? m.subject : m.subject ? [m.subject] : []).map(x => (typeof x === 'string' ? x : lang(x?.name) || '')).filter(Boolean).slice(0, 12)
    description = String(lang(m.description) || '').replace(/<[^>]+>/g, ' ').slice(0, 1500)
    cover = await thumb(await book.getCover?.())
    book.destroy?.()
  } catch (e) { console.warn('meta failed', path, e) }
  return { title, author, year, cover, kind, subjects, description }
}

/** Scan a directory handle; adds new books, drops ones that vanished. */
export async function scan(dirHandle, onProgress) {
  const existing = new Map((await allBooks()).map(b => [b.id, b]))
  const seen = new Set()
  let n = 0, added = 0
  // books are read in parallel (auto-sized to this computer's cores) instead of one at a time
  const lanes = Math.min(8, Math.max(3, (navigator.hardwareConcurrency || 4) - 1)), pool = new Set()
  const work = async (handle, file, path, id, old) => {
    try {
      const meta = await readMeta(file, path)
      if (old) await saveBook({ ...old, subjects: meta.subjects, description: meta.description })
      else { meta.palette = await coverPalette(meta.cover); await saveBook({ id, path, handle, dir: dirHandle.name, hue: hueOf(meta.title), addedAt: Date.now(), lastOpened: 0, progress: 0, readSec: 0, readFrac: 0, ...meta }); added++ }
    } catch (e) { console.warn('scan item failed', path, e) }
  }
  for await (const { handle, path } of walk(dirHandle)) {
    const file = await handle.getFile()
    const id = `${dirHandle.name}/${path}|${file.size}|${file.lastModified}`
    seen.add(id)
    const old = existing.get(id)
    if (!old || old.subjects === undefined) {
      const p = work(handle, file, path, id, old).finally(() => pool.delete(p)); pool.add(p)
      if (pool.size >= lanes) await Promise.race(pool)
    }
    onProgress?.(++n)
  }
  await Promise.all(pool)
  for (const [id, b] of existing) if (b.dir === dirHandle.name && !seen.has(id)) await removeBook(id)
  if (added) await pushNotif(`${added} new book${added > 1 ? 's' : ''} added from “${dirHandle.name}”`)
}

// ---------- local caching (OPFS copy of each opened book) ----------
const slug = id => [...id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7).toString(36) + '_' + id.length
const opfsDir = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('books', { create: true })

export async function getCachedFile(book) {
  try {
    const fh = await (await opfsDir()).getFileHandle(slug(book.id))
    const f = await fh.getFile()
    return new File([f], book.path.split('/').pop(), { lastModified: f.lastModified })
  } catch { return null }
}
export async function cacheFile(book, file) {
  try {
    const fh = await (await opfsDir()).getFileHandle(slug(book.id), { create: true })
    const w = await fh.createWritable()
    await w.write(file); await w.close()
    return true
  } catch (e) { console.warn('cache failed', e); return false }
}
export async function clearCache() {
  try { await (await navigator.storage.getDirectory()).removeEntry('books', { recursive: true }) } catch {}
}
export async function cacheUsage() {
  try { const e = await navigator.storage.estimate(); return e.usage || 0 } catch { return 0 }
}
export const requestPersist = () => navigator.storage?.persist?.()

// ---------- highlights & notes ----------
export const getAnns = async id => (await get('ann:' + id)) || []
export const setAnns = (id, list) => set('ann:' + id, list)
export async function allAnns() {
  const all = await entries()
  return all.filter(([k]) => typeof k === 'string' && k.startsWith('ann:')).flatMap(([k, v]) => v.map(a => ({ ...a, bookId: k.slice(4) })))
}

/* ---------- reading stats (real, recorded by the Reader) ---------- */
const day = (d = new Date()) => d.toLocaleDateString('en-CA')
export const getStats = async () => ({ sec: 0, pages: 0, days: {}, since: Date.now(), ...(await get('stats')) })
export async function addReading(sec, pages = 0) {
  const s = await getStats(); const k = day()
  s.sec += sec; s.pages += pages; s.days[k] = (s.days[k] || 0) + sec
  await set('stats', s); return s
}
export function streakOf(days) {
  let n = 0; const d = new Date()
  if (!days[day(d)]) d.setDate(d.getDate() - 1)          // today not read yet doesn't break a streak
  while (days[day(d)] > 0) { n++; d.setDate(d.getDate() - 1) }
  return n
}
export const lastDays = (days, n = 7) => Array.from({ length: n }, (_, i) => { const d = new Date(); d.setDate(d.getDate() - (n - 1 - i)); return { k: day(d), label: d.toLocaleDateString(undefined, { weekday: 'short' }), sec: days[day(d)] || 0 } })

/* ---------- collections ---------- */
export const getCollections = async () => (await get('collections')) || []
export const saveCollections = c => set('collections', c)

/* ---------- notifications (created by real events) ---------- */
export const getNotifs = async () => (await get('notifs')) || []
export async function pushNotif(text) {
  const l = await getNotifs()
  await set('notifs', [{ id: Math.random().toString(36).slice(2, 9), text, at: Date.now(), read: false }, ...l].slice(0, 40))
}
export const saveNotifs = l => set('notifs', l)

/* ---------- book helpers ---------- */
export const slimToc = (t = []) => t.map(x => ({ label: (x.label || '').trim(), href: x.href, sub: slimToc(x.subitems || []) }))
export const fmtDur = s => { s = Math.round(s); if (s < 60) return `${s}s`; const m = Math.round(s / 60); return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${m % 60}m` }

/* ---------- plans, monthly goals, weekly report settings ---------- */
export const getPlans = async () => (await get('plans')) || []
export const savePlans = p => set('plans', p)
export const getMonthGoals = async () => (await get('monthGoals')) || {}
export const saveMonthGoals = g => set('monthGoals', g)
export const getRemind = async () => ({ on: false, day: 1, hour: 9, last: 0, ...(await get('remind')) })
export const saveRemind = r => set('remind', r)

/* ---------- screen captures saved to a folder on the PC ---------- */
export const whereLine = a => [a.chapter, a.pg ? `p. ${a.pg}${a.pgTotal ? '/' + a.pgTotal : ''}` : '', a.pct != null ? `${a.pct}%` : ''].filter(Boolean).join(' · ')
export async function pickCaptureDir() {
  const h = await window.showDirectoryPicker({ id: 'litera-captures', mode: 'readwrite', startIn: 'pictures' })
  await set('capDir', h); return h
}
export async function saveCapture(blob, name) {
  let h = await get('capDir')
  try {
    if (!h) h = await pickCaptureDir()
    const o = { mode: 'readwrite' }
    if ((await h.queryPermission(o)) !== 'granted' && (await h.requestPermission(o)) !== 'granted') throw new Error('no permission')
    const fh = await h.getFileHandle(name, { create: true })
    const w = await fh.createWritable(); await w.write(blob); await w.close()
    return `${h.name}/${name}`
  } catch (e) {
    if (e?.name === 'AbortError') throw e
    const u = URL.createObjectURL(blob)               // browsers without folder access: normal download
    Object.assign(document.createElement('a'), { href: u, download: name }).click(); setTimeout(() => URL.revokeObjectURL(u), 2000)
    return `Downloads/${name}`
  }
}
