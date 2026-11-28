import { get, set, del, entries } from 'idb-keyval'
import { makeBook } from '../vendor/foliate-js/view.js'

const EXT = /\.(epub|pdf)$/i
export const fsSupported = 'showDirectoryPicker' in window

export const getDirs = async () => (await get('dirs')) || []
export const saveDirs = d => set('dirs', d)
export const getSettings = async () => ({ name: 'Kay', goal: 50, ...(await get('settings')) })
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
  let title = base, author = '', year = '', cover = null
  try {
    const book = await makeBook(file)
    const m = book.metadata || {}
    title = lang(m.title) || base
    author = names(m.author)
    const d = first(m.published) || ''
    year = String(d).slice(0, 4).match(/^\d{4}$/) ? String(d).slice(0, 4) : ''
    cover = await thumb(await book.getCover?.())
    book.destroy?.()
  } catch (e) { console.warn('meta failed', path, e) }
  return { title, author, year, cover, kind }
}

/** Scan a directory handle; adds new books, drops ones that vanished. */
export async function scan(dirHandle, onProgress) {
  const existing = new Map((await allBooks()).map(b => [b.id, b]))
  const seen = new Set()
  let n = 0
  for await (const { handle, path } of walk(dirHandle)) {
    const file = await handle.getFile()
    const id = `${dirHandle.name}/${path}|${file.size}|${file.lastModified}`
    seen.add(id)
    if (!existing.has(id)) {
      const meta = await readMeta(file, path)
      await saveBook({ id, path, handle, dir: dirHandle.name, hue: hueOf(meta.title), addedAt: Date.now(), lastOpened: 0, progress: 0, ...meta })
    }
    onProgress?.(++n)
  }
  for (const [id, b] of existing) if (b.dir === dirHandle.name && !seen.has(id)) await removeBook(id)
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
