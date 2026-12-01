import { KOKORO_VOICES, isKokoro, kokoroPause, kokoroSpeak, kokoroStop } from '../lib/kokoro.js'
import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { get, set } from 'idb-keyval'
import { ArrowLeft, ChevronLeft, ChevronRight, List, Highlighter, StickyNote, X, Headphones, Pause, Play, Square, Type, Bookmark, Search, Underline, Waves, Copy, Trash2, Minus, Plus, NotebookPen, Camera, Focus, Coffee } from 'lucide-react'
import { addReading, cacheFile, fmtDur, pickCaptureDir, saveCapture, whereLine, ensurePermission, getAnns, getCachedFile, pushNotif, saveBook, setAnns, slimToc } from '../lib/library.js'
import { Overlayer } from '../vendor/foliate-js/overlayer.js'
import '../vendor/foliate-js/view.js'

export const COLORS = { yellow: '#ffd54a', green: '#6ee7a0', blue: '#5ab0ff', pink: '#ff7eb6', orange: '#ff9f43' }
const STYLES = [['highlight', Highlighter, 'Highlight'], ['underline', Underline, 'Underline'], ['squiggly', Waves, 'Squiggly']]
const THEMES = { night: ['#e8edf8', 'Night'], slate: ['#dfe6f0', 'Slate'], sepia: ['#433422', 'Sepia'], paper: ['#1d1d1f', 'Paper'] }
const FONTS = { original: ['', 'Original'], serif: ['Georgia, "Times New Roman", serif', 'Serif'], sans: ['"Plus Jakarta Sans", Inter, "Segoe UI", system-ui, sans-serif', 'Sans'], mono: ['"Cascadia Mono", Consolas, monospace', 'Mono'], dyslexic: ['"Comic Sans MS", "Trebuchet MS", sans-serif', 'Easy'] }
const WIDTHS = { narrow: [620, 'Narrow'], medium: [820, 'Medium'], wide: [1100, 'Wide'] }
const ZOOMS = ['fit-page', 'fit-width', 1, 1.25, 1.5, 2, 3]
const zlabel = z => (z === 'fit-page' ? 'Fit page' : z === 'fit-width' ? 'Fit width' : `${Math.round(z * 100)}%`)
const colorOf = p => (p.color === 'custom' ? p.custom : COLORS[p.color] || COLORS.yellow)
const RATES = [0.8, 1, 1.25, 1.5, 2]
const DEF = { breakEvery: 0, rate: 1, custom: '#c084fc', orient: 'auto', wheel: true, zoom: 'fit-page', pdfDark: false, size: 100, font: 'original', lh: 1.6, width: 'medium', flow: 'paginated', theme: 'night', style: 'highlight', color: 'yellow' }

const cssFor = p => {
  const fg = THEMES[p.theme][0], ff = FONTS[p.font][0]
  return `html{color:${fg}!important;font-size:${p.size}%!important} body{font-size:1em!important}
  p,li,blockquote,dd,dt,td,div,span{${ff ? `font-family:${ff}!important;` : ''}}
  p,li,blockquote,dd{font-size:1em!important;line-height:${p.lh}!important}
  a{color:#7da2ff!important} ::selection{background:rgba(120,160,255,.4)}`
}
const applyPrefs = (view, p, pdf) => {
  const r = view?.renderer; if (!r) return
  if (pdf) { r.setAttribute?.('zoom', p.zoom); return }
  r.setStyles?.(cssFor(p))
  r.setAttribute?.('flow', p.flow)
  r.setAttribute?.('max-inline-size', `${WIDTHS[p.width][0]}px`)
  r.setAttribute?.('gap', '5%')
  if (p.orient === 'portrait') r.setAttribute?.('max-column-count', '1')
  else if (p.orient === 'landscape') r.setAttribute?.('max-column-count', '2')
  else r.removeAttribute?.('max-column-count')
}

// ---- PDF marks: foliate's fixed-layout renderer has no overlay support, so Litera draws its own ----
const pdfDraw = (doc, index, list) => {
  const tl = doc.querySelector('.textLayer'), cv = doc.querySelector('#canvas canvas'); if (!tl || !cv) return
  doc.querySelector('.lit-layer')?.remove()
  const L = doc.createElement('div'); L.className = 'lit-layer'
  L.style.cssText = `position:absolute;left:0;top:0;width:${cv.width}px;height:${cv.height}px;pointer-events:none`
  for (const a of list) if (a.page === index) for (const [x, y, w, h] of a.rects || []) {
    const m = doc.createElement('i'), st = a.style || 'highlight'
    m.style.cssText = `position:absolute;left:${x * 100}%;top:${y * 100}%;width:${w * 100}%;height:${h * 100}%;` + (st === 'highlight'
      ? `background:${a.color};opacity:.42;mix-blend-mode:multiply;border-radius:2px`
      : st === 'underline' ? `border-bottom:2px solid ${a.color}`
      : `background:repeating-linear-gradient(135deg,${a.color} 0 2px,transparent 2px 4px);height:3px;top:${(y + h) * 100 - 0.2}%`)
    L.append(m)
  }
  tl.prepend(L)
}
const pdfHit = (doc, index, list, e) => {
  const tl = doc.querySelector('#canvas canvas'); if (!tl) return null
  const b = tl.getBoundingClientRect(), fx = (e.clientX - b.left) / b.width, fy = (e.clientY - b.top) / b.height
  return list.find(a => a.page === index && (a.rects || []).some(([x, y, w, h]) => fx >= x && fx <= x + w && fy >= y && fy <= y + h)) || null
}

// ---- Listen: a dot travels under the word being read (word-by-word, not whole-sentence blocks) ----
const TTS_CSS = '::highlight(lit-tts){background-color:rgba(255,190,60,.34);color:inherit}'
const cur = { words: [], doc: null, lastTop: null }
const DOT = 'position:absolute;width:9px;height:9px;margin:0 0 0 -4.5px;border-radius:50%;background:#ffb02e;box-shadow:0 0 0 3px rgba(255,176,46,.3);pointer-events:none;z-index:99;transition:left .12s ease,top .12s ease,opacity .2s'
function wordRanges(range) {
  const doc = range.startContainer.ownerDocument, out = []
  const root = range.commonAncestorContainer.nodeType === 3 ? range.commonAncestorContainer.parentNode : range.commonAncestorContainer
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (!range.intersectsNode(n)) continue
    const s0 = n === range.startContainer ? range.startOffset : 0, e0 = n === range.endContainer ? range.endOffset : n.length
    const re = /\S+/g, t = n.nodeValue.slice(s0, e0); let m
    while ((m = re.exec(t))) { const r = doc.createRange(); r.setStart(n, s0 + m.index); r.setEnd(n, s0 + m.index + m[0].length); out.push(r) }
  }
  return out
}
const ttsPaint = (view, range) => {          // called by foliate when a new sentence starts
  try { cur.words = wordRanges(range); cur.doc = range.startContainer.ownerDocument; cur.lastTop = null } catch { cur.words = [] }
  try { view.renderer.scrollToAnchor?.(range, true) } catch {}
}
const ttsWord = (view, i, n) => {            // i of n spoken words -> matching DOM word
  const ws = cur.words; if (!ws.length) return
  const k = Math.max(0, Math.min(ws.length - 1, ws.length === n ? i : Math.round((i * (ws.length - 1)) / Math.max(1, n - 1))))
  const r = ws[k], doc = cur.doc, w = doc.defaultView
  try {
    if (!doc.getElementById('lit-tts-css')) { const st = doc.createElement('style'); st.id = 'lit-tts-css'; st.textContent = TTS_CSS; doc.head.append(st) }
    w.CSS?.highlights?.set('lit-tts', new w.Highlight(r))
    const rc = r.getClientRects()[0]; if (!rc) return
    let dot = doc.getElementById('lit-dot')
    if (!dot) { dot = doc.createElement('i'); dot.id = 'lit-dot'; dot.style.cssText = DOT; doc.body.append(dot) }
    const left = rc.left + rc.width / 2 + w.scrollX, topPx = rc.bottom + w.scrollY + 1
    const jump = cur.lastTop !== null && Math.abs(topPx - cur.lastTop) > 4
    if (jump || cur.lastTop === null) { dot.style.transition = 'none'; try { view.renderer.scrollToAnchor?.(r, true) } catch {} } else dot.style.transition = 'left .12s ease,top .12s ease'
    dot.style.left = left + 'px'; dot.style.top = topPx + 'px'; dot.style.opacity = 1
    cur.lastTop = topPx
  } catch {}
}
const ttsClear = view => {
  cur.words = []; cur.lastTop = null
  try { view?.renderer?.getContents?.().forEach(c => { c.doc?.defaultView?.CSS?.highlights?.delete('lit-tts'); c.doc?.getElementById('lit-dot')?.remove() }) } catch {}
}
/** Speak one piece of text and report which word is being spoken. Uses the engine's word boundaries when it has them
 *  (Windows local voices, Edge Natural voices); otherwise times the words from the speaking speed. */
function speakPart(text, { voice, rate, paused }, onWord) {
  return new Promise(res => {
    const starts = []; text.replace(/\S+/g, (m, off) => { starts.push({ off, len: m.length }) })
    const u = new SpeechSynthesisUtterance(text); u.rate = rate || 1
    if (voice) { u.voice = voice; u.lang = voice.lang }
    let got = false, t0 = 0, held = 0, tick = 0
    const idxAt = ch => { let k = 0; while (k + 1 < starts.length && starts[k + 1].off <= ch) k++; return k }
    const stop = () => { clearInterval(tick); res() }
    u.onboundary = e => { if (e.name && e.name !== 'word') return; got = true; onWord(idxAt(e.charIndex), starts.length) }
    u.onstart = () => {
      t0 = performance.now(); onWord(0, starts.length)
      setTimeout(() => {
        if (got) return
        const per = starts.map(w => ((w.len + 1) / (15 * (rate || 1))) * 1000), cum = []; per.reduce((a, d, i) => (cum[i] = a + d), 0)
        let last = performance.now()
        tick = setInterval(() => {
          const now = performance.now(); if (paused()) { held += now - last; last = now; return } last = now
          const el = now - t0 - held; let k = cum.findIndex(c => c > el); if (k < 0) k = starts.length - 1
          onWord(k, starts.length)
        }, 70)
      }, 600)
    }
    u.onend = u.onerror = stop
    speechSynthesis.speak(u)
  })
}

export default function Reader({ book, onClose, autoListen }) {
  const host = useRef(null)
  const viewRef = useRef(null)
  const annsRef = useRef([])
  const isPdf = book.kind === 'pdf' || /\.pdf$/i.test(book.path || '')
  const [frac, setFrac] = useState(book.progress || 0)
  const [chapter, setChapter] = useState('')
  const [toc, setToc] = useState([])
  const [focus, setFocus] = useState(false)
  const [brk, setBrk] = useState(null)               // { left } while a stretch break is on
  const focusRef = useRef(false), brkRef = useRef(null), brkAcc = useRef(0), resumeTTS = useRef(false)
  const flipFocus = useRef(() => {}), startBreak = useRef(() => {})
  const [info, setInfo] = useState({ page: null, total: null })
  const infoRef = useRef({ page: null, total: null, chapter: '' })
  const [panel, setPanel] = useState(null)       // 'toc' | 'marks' | 'search' | 'notes'
  const [typo, setTypo] = useState(false)
  const [prefs, setPrefsState] = useState(DEF)
  const prefsRef = useRef(DEF)
  const [err, setErr] = useState('')
  const [bar, setBar] = useState(null)           // { cfi, text, doc?, ann? }
  const [noteOpen, setNoteOpen] = useState(false)
  const [note, setNote] = useState('')
  const [list, setList] = useState([])
  const [marks, setMarks] = useState([])
  const [sq, setSq] = useState('')
  const [hits, setHits] = useState(null)
  const [searching, setSearching] = useState(false)
  const [speaking, setSpeaking] = useState(false)
  const speakRef = useRef(false)
  const [paused, setPaused] = useState(false)
  const pausedRef = useRef(false)
  const [voices, setVoices] = useState([])
  const voiceObj = () => voices_.current.find(v => v.voiceURI === prefsRef.current.voice) || null
  const voices_ = useRef([])
  const [toast, setToast] = useState('')
  const say = m => { setToast(m); setTimeout(() => setToast(''), 4500) }
  const fracRef = useRef(0)
  const cfiRef = useRef(book.location)
  const pdfDocs = useRef(new Map())
  const [reopen, setReopen] = useState(0)
  const wheelSt = useRef({ last: 0, acc: 0, dir: 0, turned: 0 })
  const customT = useRef(0)
  const track = useRef({ act: Date.now(), acc: 0, pages: 0, lastF: null })

  const setPrefs = patch => {
    const p = { ...prefsRef.current, ...patch }
    const prev = prefsRef.current
    prefsRef.current = p; setPrefsState(p); set('readerPrefs', p)
    if (isPdf && patch.orient && patch.orient !== prev.orient) setReopen(n => n + 1)   // PDF page layout is decided when the file opens
    applyPrefs(viewRef.current, p, isPdf)
  }
  const stepZoom = d => { const i = Math.max(0, ZOOMS.indexOf(prefsRef.current.zoom)); setPrefs({ zoom: ZOOMS[Math.min(ZOOMS.length - 1, Math.max(0, i + d))] }) }
  const persist = l => { annsRef.current = l; setList(l); setAnns(book.id, l) }

  // ---- annotations: create / recolor / restyle / delete ----
  const redrawPdf = () => pdfDocs.current.forEach((doc, i) => pdfDraw(doc, i, annsRef.current))
  const draw = a => (isPdf ? redrawPdf() : viewRef.current.addAnnotation({ value: a.cfi, color: a.color, style: a.style, note: a.note }))
  const apply = async patch => {
    if (!bar) return
    const old = bar.ann
    const a = { cfi: bar.cfi, text: bar.text, ...(bar.page !== undefined ? { page: bar.page, rects: bar.rects } : {}), note: old?.note || '', created: old?.created || Date.now(), chapter: old?.chapter ?? infoRef.current.chapter, pg: old?.pg ?? (bar.page !== undefined ? bar.page + 1 : infoRef.current.page), pgTotal: old?.pgTotal ?? infoRef.current.total, pct: old?.pct ?? Math.round(fracRef.current * 100), color: colorOf(prefsRef.current), style: prefsRef.current.style, ...(old ? { color: old.color, style: old.style || 'highlight' } : {}), ...patch }
    if (old && !isPdf) await viewRef.current.deleteAnnotation({ value: old.cfi })
    persist([...annsRef.current.filter(x => x.cfi !== a.cfi), a])
    await draw(a)
    bar.doc?.getSelection()?.removeAllRanges()
    setBar(null); setNoteOpen(false); setNote('')
  }
  const remove = async () => {
    if (!bar?.ann) return
    if (!isPdf) await viewRef.current.deleteAnnotation({ value: bar.ann.cfi })
    persist(annsRef.current.filter(x => x.cfi !== bar.ann.cfi)); setBar(null); if (isPdf) redrawPdf()
  }
  const pick = (kind, v) => { // tool choice; applies at once if something is selected / being edited
    if (kind === 'color') { setPrefs({ color: v }); if (bar) apply({ color: COLORS[v] }) }
    else if (kind === 'custom') { setPrefs({ color: 'custom', custom: v }); clearTimeout(customT.current); if (bar) customT.current = setTimeout(() => apply({ color: v }), 350) }
    else { setPrefs({ style: v }); if (bar) apply({ style: v }) }
  }

  // ---- bookmarks ----
  const here = () => marks.find(m => Math.abs(m.frac - fracRef.current) < 0.004)
  const toggleMark = () => {
    const h = here()
    const n = h ? marks.filter(m => m !== h) : [{ cfi: cfiRef.current, frac: fracRef.current, label: chapter || `${Math.round(fracRef.current * 100)}%`, created: Date.now() }, ...marks]
    setMarks(n); set('bm:' + book.id, n)
  }

  // ---- in-book search ----
  const runSearch = async e => {
    e?.preventDefault(); const q = sq.trim(); if (!q) return
    const view = viewRef.current; setHits([]); setSearching(true)
    const out = []
    if (isPdf && view.book?.pdf) {
      const pdf = view.book.pdf, ql = q.toLowerCase()
      try {
        for (let i = 1; i <= pdf.numPages && out.length < 300; i++) {
          const tc = await (await pdf.getPage(i)).getTextContent()
          const text = tc.items.map(x => x.str).join(' ').replace(/\s+/g, ' ')
          let at = text.toLowerCase().indexOf(ql), n = 0
          while (at >= 0 && n++ < 5) {
            out.push({ cfi: `pdf:${i - 1}`, label: `Page ${i}`, excerpt: { pre: text.slice(Math.max(0, at - 40), at), match: text.slice(at, at + q.length), post: text.slice(at + q.length, at + q.length + 50) } })
            at = text.toLowerCase().indexOf(ql, at + q.length)
          }
          if (i % 10 === 0) setHits([...out])
        }
      } catch (x) { console.warn(x) }
      setSearching(false); setHits(out); return
    }
    try {
      for await (const r of view.search({ query: q })) {
        if (r === 'done') break
        if (r.subitems) { out.push(...r.subitems.map(s => ({ ...s, label: r.label }))); setHits([...out].slice(0, 300)); if (out.length > 300) break }
      }
    } catch (x) { console.warn(x) }
    setSearching(false); setHits(out.slice(0, 300))
  }
  const capture = async () => {
    const clean = x => (x || '').replace(/[\\/:*?"<>|]+/g, '').trim()
    const fname = () => `${clean(book.title)} — ${clean(book.author) || 'Unknown'} — ${infoRef.current.page ? 'p' + infoRef.current.page : Math.round(fracRef.current * 100) + 'pct'} — ${new Date().toLocaleString('sv').replace(/[: ]/g, '-')}.png`
    const pdfCanvas = async () => {                 // PDFs: the page bitmap itself (no screen-share prompt needed)
      const cs = (viewRef.current?.renderer?.getContents?.() || []).map(c => c.doc?.querySelector('#canvas canvas')).filter(Boolean)
      if (!cs.length) return null
      const c = document.createElement('canvas'); c.width = cs.reduce((n, x) => n + x.width, 0); c.height = Math.max(...cs.map(x => x.height))
      const g = c.getContext('2d'); let x0 = 0; cs.forEach(x => { g.drawImage(x, x0, 0); x0 += x.width })
      return new Promise(res => c.toBlob(res, 'image/png'))
    }
    try {
      if (isPdf) { const pb = await pdfCanvas(); if (pb) return say(`Saved: ${await saveCapture(pb, fname())}`) }
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, preferCurrentTab: true, selfBrowserSurface: 'include' })
      const v = document.createElement('video'); v.srcObject = stream; v.muted = true; await v.play(); await new Promise(r => setTimeout(r, 350))
      const r = host.current.getBoundingClientRect(), sx = v.videoWidth / innerWidth, sy = v.videoHeight / innerHeight
      const c = document.createElement('canvas'); c.width = Math.round(r.width * sx); c.height = Math.round(r.height * sy)
      c.getContext('2d').drawImage(v, r.left * sx, r.top * sy, r.width * sx, r.height * sy, 0, 0, c.width, c.height)
      stream.getTracks().forEach(t => t.stop())
      const blob = await new Promise(res => c.toBlob(res, 'image/png'))
      say(`Saved: ${await saveCapture(blob, fname())}`)
    } catch (e) { if (e?.name !== 'AbortError' && e?.name !== 'NotAllowedError') say('Capture failed: ' + (e.message || e)); else say('Capture cancelled') }
  }
  const chooseCapDir = async () => { try { const h = await pickCaptureDir(); say(`Captures will be saved in “${h.name}”`) } catch {} }
  flipFocus.current = () => { const n = !focusRef.current; focusRef.current = n; setFocus(n); if (n) { setTypo(false); setPanel(null); setBar(null) } }
  startBreak.current = () => {
    if (brkRef.current) return
    brkRef.current = { left: 300 }; setBrk({ left: 300 }); focusRef.current = false; setFocus(false); setTypo(false)
    if (speakRef.current && !pausedRef.current) { resumeTTS.current = true; speechSynthesis.pause(); kokoroPause(true); pausedRef.current = true; setPaused(true) } else resumeTTS.current = false
    try { if (document.hidden && 'Notification' in window && Notification.permission === 'granted') new Notification('Time to stretch', { body: `You've been reading for ${prefsRef.current.breakEvery} min. Stand up, stretch, then continue right where you left off.`, tag: 'litera-break' }) } catch {}
  }
  const endBreak = snooze => {
    brkRef.current = null; setBrk(null)
    brkAcc.current = snooze ? Math.max(0, prefsRef.current.breakEvery * 60 - 300) : 0       // snooze = remind again in 5 min
    if (resumeTTS.current) { resumeTTS.current = false; speechSynthesis.resume(); kokoroPause(false); pausedRef.current = false; setPaused(false) }
  }
  useEffect(() => {
    if (!brk) return
    const t = setInterval(() => { setBrk(b => { if (!b) return b; const n = { left: Math.max(0, b.left - 1) }; brkRef.current = n; return n }) }, 1000)
    return () => clearInterval(t)
  }, [!!brk])
  const closePanel = () => { setPanel(null); viewRef.current?.clearSearch?.() }

  // ---- Listen ----
  const speakNext = async ssml => {
    const view = viewRef.current
    while (speakRef.current) {
      if (!ssml) {
        ttsClear(view)
        await (view.renderer.nextSection ? view.renderer.nextSection() : view.next())
        await new Promise(r => setTimeout(r, 500))
        await view.initTTS('sentence', r => ttsPaint(view, r)); ssml = view.tts.start()
        if (!ssml) break
      }
      // split the SSML at its <mark>s so each sentence is highlighted while it is spoken
      const parts = []; let cur = { mark: null, text: '' }
      const walk = n => { for (const c of n.childNodes) { if (c.nodeType === 3) cur.text += c.nodeValue; else if (c.localName === 'mark') { if (cur.text.trim()) parts.push(cur); cur = { mark: c.getAttribute('name'), text: '' } } else walk(c) } }
      walk(new DOMParser().parseFromString(ssml, 'text/xml').documentElement); if (cur.text.trim()) parts.push(cur)
      for (const part of parts) {
        if (!speakRef.current) break
        if (part.mark != null) try { view.tts.setMark(part.mark) } catch {}
        const pv = prefsRef.current.voice, nxt = parts[parts.indexOf(part) + 1]?.text.trim()
        if (isKokoro(pv)) {
          try { await kokoroSpeak(part.text.trim(), pv, prefsRef.current.rate, (i, n) => ttsWord(view, i, n), nxt, pct => say(`Downloading voice model… ${pct}%`)) }
          catch (e) { console.warn(e); say('Offline voice failed to load (needs internet once). Switched to system voice.'); setPrefs({ voice: '' }); prefsRef.current = { ...prefsRef.current, voice: '' } }
        } else await speakPart(part.text.trim(), { voice: voiceObj(), rate: prefsRef.current.rate, paused: () => pausedRef.current }, (i, n) => ttsWord(view, i, n))
      }
      if (!speakRef.current) break
      ssml = view.tts.next()
      track.current.act = Date.now()
    }
    ttsClear(view); setSpeaking(false); setPaused(false); speakRef.current = false
  }
  const stepRate = () => { const i = RATES.indexOf(prefsRef.current.rate || 1); setPrefs({ rate: RATES[(i + 1) % RATES.length] }) }
  const pauseListen = () => { if (paused) { speechSynthesis.resume(); kokoroPause(false); setPaused(false); pausedRef.current = false } else { speechSynthesis.pause(); kokoroPause(true); setPaused(true); pausedRef.current = true } }
  const toggleListen = async () => {
    const view = viewRef.current
    if (speakRef.current) { speakRef.current = false; speechSynthesis.cancel(); kokoroStop(); ttsClear(view); setSpeaking(false); setPaused(false); return }
    if (!('speechSynthesis' in window)) return say('Your browser has no speech engine.')
    try {
      await view.initTTS('sentence', r => ttsPaint(view, r))
      speakRef.current = true; setSpeaking(true)
      const r = view.lastLocation?.range
      speakNext(r && !isPdf ? view.tts.from(r) : view.tts.start())
    } catch (e) { say('Couldn’t start reading aloud. Scanned PDFs without a text layer can’t be read.'); console.warn(e) }
  }

  useEffect(() => {
    const load = () => { const v = speechSynthesis.getVoices(); const lang = (navigator.language || 'en').slice(0, 2); const rank = x => (x.lang.startsWith(lang) ? 0 : 2) + (/natural|online/i.test(x.name) ? 0 : 1)
      const sorted = [...v].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name)); voices_.current = sorted; setVoices(sorted) }
    load(); speechSynthesis.addEventListener?.('voiceschanged', load)
    return () => speechSynthesis.removeEventListener?.('voiceschanged', load)
  }, [])
  useEffect(() => {
    let dead = false
    const view = document.createElement('foliate-view')
    view.style.cssText = 'width:100%;height:100%;display:block'
    host.current.append(view)
    viewRef.current = view
    ;(async () => {
      try {
        const saved = { ...DEF, ...(await get('readerPrefs')) }
        if (isPdf) globalThis.litSpread = saved.orient === 'portrait' ? 'none' : undefined
        prefsRef.current = saved; setPrefsState(saved)
        setMarks((await get('bm:' + book.id)) || [])
        let file = await getCachedFile(book)
        if (!file) {
          if (!(await ensurePermission(book.handle))) throw new Error('Permission to read this file was denied.')
          file = await book.handle.getFile()
          cacheFile(book, file)
        }
        annsRef.current = await getAnns(book.id); setList(annsRef.current)
        view.addEventListener('create-overlay', () => annsRef.current.forEach(draw))
        view.addEventListener('draw-annotation', e => {
          const { annotation, draw: d } = e.detail
          d(Overlayer[annotation.style] || Overlayer.highlight, { color: annotation.color })
        })
        view.addEventListener('show-annotation', e => {
          const a = annsRef.current.find(x => x.cfi === e.detail.value)
          if (a) { setBar({ cfi: a.cfi, text: a.text, ann: a }); setNote(a.note || ''); setNoteOpen(!!a.note) }
        })
        view.addEventListener('load', e => {
          const { doc, index } = e.detail
          if (isPdf) {
            pdfDocs.current.set(index, doc)
            const redraw = () => pdfDraw(doc, index, annsRef.current)
            redraw(); new MutationObserver(redraw).observe(doc.querySelector('#canvas') || doc.body, { childList: true })
          }
          doc.addEventListener('mouseup', e => {
            const s = doc.getSelection()
            if (!s || s.isCollapsed || !s.toString().trim()) {
              if (isPdf) { const a = pdfHit(doc, index, annsRef.current, e); if (a) { setBar({ cfi: a.cfi, text: a.text, ann: a, page: a.page, rects: a.rects }); setNote(a.note || ''); setNoteOpen(!!a.note) } }
              return
            }
            if (isPdf) {
              const tl = doc.querySelector('#canvas canvas'); if (!tl) return
              const bb = tl.getBoundingClientRect()
              const rects = [...s.getRangeAt(0).getClientRects()].filter(r => r.width > 2 && r.height > 2).map(r => [(r.left - bb.left) / bb.width, (r.top - bb.top) / bb.height, r.width / bb.width, r.height / bb.height])
              setBar({ cfi: `pdf:${index}:${Date.now().toString(36)}`, text: s.toString().trim(), doc, page: index, rects })
            } else setBar({ cfi: view.getCFI(index, s.getRangeAt(0)), text: s.toString().trim(), doc })
            setNote(''); setNoteOpen(false)
          })
          doc.addEventListener('wheel', onWheel, { passive: false })
          doc.addEventListener('keydown', ev => { if (ev.key === 'ArrowRight') view.next(); else if (ev.key === 'ArrowLeft') view.prev() })
        })
        await view.open(file)
        if (dead) return
        setToc(view.book?.toc || [])
        if (!book.toc && view.book?.toc?.length) { book.toc = slimToc(view.book.toc); saveBook({ ...book, cached: true }) }
        applyPrefs(view, saved, isPdf)
        view.addEventListener('relocate', e => {
          const f = e.detail.fraction ?? 0
          setFrac(f); fracRef.current = f; cfiRef.current = e.detail.cfi ?? cfiRef.current
          const ch = e.detail.tocItem?.label?.trim() || ''; setChapter(ch)
          { const loc = e.detail.location, sec = e.detail.section
            const pg = isPdf ? (sec ? sec.current + 1 : null) : (e.detail.pageItem?.label || (loc ? loc.current + 1 : null))
            const tot = isPdf ? sec?.total : loc?.total
            infoRef.current = { page: pg, total: tot, chapter: ch }; setInfo({ page: pg, total: tot }) }
          const t = track.current
          if (t.lastF !== null) { t.pages++; const d = f - t.lastF; if (d > 0 && d < 0.05) book.readFrac = (book.readFrac || 0) + d }
          t.lastF = f; t.act = Date.now()
          if (f >= 0.98 && !book.finishedAt) { book.finishedAt = Date.now(); pushNotif(`You finished “${book.title}”`) }
          book.progress = f
          book.lastOpened = Date.now()
          book.location = e.detail.cfi ?? book.location
          saveBook({ ...book, cached: true })
        })
        try { await view.init({ lastLocation: book.location }) } catch (e) { console.warn('saved position unusable, opening at start', e); book.location = undefined; await view.init({ lastLocation: null }) }
        if (autoListen) setTimeout(toggleListen, 600)
      } catch (e) { console.error(e); setErr(String(e.message || e)) }
    })()
    const key = e => {
      if (e.target.tagName === 'INPUT') { if (e.key === 'Escape') e.target.blur(); return }
      if (brkRef.current) return
      if ((e.key === 'f' || e.key === 'F') && !e.ctrlKey && !e.metaKey) { flipFocus.current(); return }
      if (e.key === 'ArrowRight' || e.key === 'PageDown') view.next()
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp') view.prev()
      else if (e.key === '+' || e.key === '=') (isPdf ? stepZoom(1) : setPrefs({ size: Math.min(220, prefsRef.current.size + 10) }))
      else if (e.key === '-') (isPdf ? stepZoom(-1) : setPrefs({ size: Math.max(70, prefsRef.current.size - 10) }))
      else if (e.key === 'Escape') (focusRef.current ? flipFocus.current() : onClose())
    }
    window.addEventListener('keydown', key)
    const hostEl = host.current; hostEl.addEventListener('wheel', onWheel, { passive: false })
    const act = () => { track.current.act = Date.now() }
    window.addEventListener('mousemove', act)
    const flush = () => {
      const t = track.current; if (t.acc < 1 && !t.pages) return
      addReading(t.acc, t.pages); book.readSec = (book.readSec || 0) + t.acc; saveBook({ ...book, cached: true }); t.acc = 0; t.pages = 0
    }
    const tick = setInterval(() => {
      const t = track.current, listening = speakRef.current && !pausedRef.current
      if ((!document.hidden && Date.now() - t.act < 90000) || listening) {
        if (!document.hidden && Date.now() - t.act < 90000) t.acc++
        if (!brkRef.current) { brkAcc.current++; const e = prefsRef.current.breakEvery; if (e && brkAcc.current >= e * 60) startBreak.current() }
      }
      if (t.acc >= 15) flush()
    }, 1000)
    return () => { dead = true; flush(); clearInterval(tick); speakRef.current = false; speechSynthesis.cancel(); kokoroStop(); window.removeEventListener('mousemove', act); window.removeEventListener('keydown', key); hostEl.removeEventListener('wheel', onWheel); view.close?.(); view.remove() }
  }, [book.id, reopen])

  // mouse wheel / trackpad turns the page (paginated layouts only; PDFs only when the whole page fits)
  // can the page itself still scroll in this direction? (zoomed PDF pages, scrolled-flow books)
  function canScroll(e, down) {
    const els = new Set(), v = viewRef.current
    try { (e.composedPath?.() || []).forEach(n => n.nodeType === 1 && els.add(n)) } catch {}
    try { v?.renderer?.shadowRoot?.querySelectorAll('*').forEach(n => els.add(n)) } catch {}
    try { v?.renderer?.getContents?.().forEach(c => { els.add(c.doc.scrollingElement); els.add(c.doc.body); for (let n = e.target; n && n.nodeType === 1; n = n.parentElement) els.add(n) }) } catch {}
    for (const el of els) {
      if (!el || el.scrollHeight - el.clientHeight < 4) continue
      const ov = el.ownerDocument?.defaultView?.getComputedStyle(el).overflowY
      if (el !== el.ownerDocument.scrollingElement && el !== el.ownerDocument.body && ov !== 'auto' && ov !== 'scroll') continue
      if (down ? el.scrollTop + el.clientHeight < el.scrollHeight - 3 : el.scrollTop > 3) return true
    }
    return false
  }
  function onWheel(e) {
    const p = prefsRef.current, v = viewRef.current
    if (!p.wheel || e.ctrlKey || !v) return
    const d = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX
    if (Math.abs(d) < 2) return
    const now = Date.now(), w = wheelSt.current, gap = now - w.last
    const free = isPdf ? p.zoom !== 'fit-page' : p.flow === 'scrolled'
    if (free && canScroll(e, d > 0)) { w.last = now; return }     // let the page scroll; once you hit its end, the next scroll turns the page
    e.preventDefault()
    w.last = now
    // one gesture (a wheel notch, or a whole trackpad swipe with its inertia) = one page
    const fresh = gap > 180 || (Math.sign(d) !== w.dir && Math.abs(d) > 30)
    w.dir = Math.sign(d)
    if (fresh) { w.turned = now; d > 0 ? v.next() : v.prev() }
  }
  const go = x => { viewRef.current.goTo(typeof x === 'string' && x.startsWith('pdf:') ? +x.split(':')[1] : x) }
  const marked = !!here()
  const eta = (() => {
    const rem = 1 - frac; if (rem <= 0.003) return ''
    const rs = (book.readSec || 0) + (track.current.acc || 0), rf = book.readFrac || 0
    let secs
    if (rs >= 180 && rf >= 0.004) secs = (rem * rs) / rf                       // your own measured pace on this book
    else { const words = isPdf ? (info.total || 0) * 300 : (info.total || 0) * 250; if (!words) return ''; secs = ((rem * words) / 230) * 60 }   // typical 230 words/min until enough data
    return fmtDur(Math.max(60, secs))
  })()
  const pageTxt = info.page ? `p. ${info.page}${info.total ? '/' + info.total : ''}` : ''
  const Tree = ({ items, d = 0 }) => items.map((t, i) => (<div key={i}><button style={{ paddingLeft: 10 + d * 14 }} onClick={() => { go(t.href); closePanel() }}>{t.label}</button>{t.subitems?.length > 0 && <Tree items={t.subitems} d={d + 1} />}</div>))

  return (
    <motion.div className={`reader glass${focus ? ' focus' : ''}`} data-theme={prefs.theme} data-pdfdark={isPdf && prefs.pdfDark ? 1 : undefined} initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.97 }} transition={{ type: 'spring', stiffness: 260, damping: 28 }}>
      <div className="reader-bar">
        <button className="icon-btn" onClick={onClose} aria-label="Back"><ArrowLeft size={18} /></button>
        <div className="reader-title"><b>{book.title}</b><span>{chapter || book.author}{pageTxt && ` · ${pageTxt}`}{eta && ` · ~${eta} left`}</span></div>
        <button className="icon-btn" onClick={toggleListen} aria-label="Listen" title={speaking ? 'Stop listening' : 'Listen'}>{speaking ? <Pause size={18} /> : <Headphones size={18} />}</button>
        <button className={`icon-btn ${focus ? 'on' : ''}`} onClick={() => flipFocus.current()} aria-label="Focus mode" title="Focus mode (F)"><Focus size={18} /></button>
        <button className="icon-btn" onClick={capture} aria-label="Capture page" title="Capture this page to a folder on your PC"><Camera size={18} /></button>
        <button className={`icon-btn ${marked ? 'on' : ''}`} onClick={toggleMark} aria-label="Bookmark" title="Bookmark this page"><Bookmark size={18} fill={marked ? 'currentColor' : 'none'} /></button>
        <button className={`icon-btn ${panel === 'search' ? 'on' : ''}`} onClick={() => (panel === 'search' ? closePanel() : setPanel('search'))} aria-label="Search in book" title="Search in book"><Search size={18} /></button>
        <button className={`icon-btn ${typo ? 'on' : ''}`} onClick={() => setTypo(t => !t)} aria-label="Text and theme" title="Text & theme"><Type size={18} /></button>
        <button className={`icon-btn ${panel && panel !== 'search' ? 'on' : ''}`} onClick={() => (panel && panel !== 'search' ? closePanel() : setPanel('toc'))} aria-label="Contents" title="Contents, bookmarks, notes"><List size={18} /></button>
      </div>

      <AnimatePresence>
        {typo && (
          <motion.div className="typo glass" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }}>
            {isPdf ? (<>
              <div className="trow"><span>Zoom</span><div className="stepper"><button onClick={() => stepZoom(-1)} aria-label="Zoom out"><Minus size={14} /></button><b>{zlabel(prefs.zoom)}</b><button onClick={() => stepZoom(1)} aria-label="Zoom in"><Plus size={14} /></button></div></div>
              <div className="trow"><span>Pages</span><div className="seg"><button className={!prefs.pdfDark ? 'sel' : ''} onClick={() => setPrefs({ pdfDark: false })}>Original</button><button className={prefs.pdfDark ? 'sel' : ''} onClick={() => setPrefs({ pdfDark: true })}>Dark</button></div></div>
              <p className="muted">PDFs keep their fixed layout, so font and spacing don’t apply. Zoom, dark pages and the pen do.</p>
            </>) : (<>
              <div className="trow"><span>Size</span><div className="stepper"><button onClick={() => setPrefs({ size: Math.max(70, prefs.size - 10) })} aria-label="Smaller"><Minus size={14} /></button><b>{prefs.size}%</b><button onClick={() => setPrefs({ size: Math.min(220, prefs.size + 10) })} aria-label="Larger"><Plus size={14} /></button></div></div>
              <div className="trow"><span>Font</span><div className="seg">{Object.entries(FONTS).map(([k, [, n]]) => <button key={k} className={prefs.font === k ? 'sel' : ''} onClick={() => setPrefs({ font: k })}>{n}</button>)}</div></div>
              <div className="trow"><span>Spacing</span><input type="range" min="1.2" max="2.2" step="0.1" value={prefs.lh} onChange={e => setPrefs({ lh: +e.target.value })} /></div>
              <div className="trow"><span>Width</span><div className="seg">{Object.entries(WIDTHS).map(([k, [, n]]) => <button key={k} className={prefs.width === k ? 'sel' : ''} onClick={() => setPrefs({ width: k })}>{n}</button>)}</div></div>
              <div className="trow"><span>Layout</span><div className="seg">{[['paginated', 'Pages'], ['scrolled', 'Scroll']].map(([k, n]) => <button key={k} className={prefs.flow === k ? 'sel' : ''} onClick={() => setPrefs({ flow: k })}>{n}</button>)}</div></div>
            </>)}
            <div className="trow"><span>Page</span><div className="seg">{[['auto', 'Auto'], ['portrait', 'Portrait'], ['landscape', 'Landscape']].map(([k, n]) => <button key={k} className={prefs.orient === k ? 'sel' : ''} onClick={() => setPrefs({ orient: k })} title={k === 'portrait' ? 'One page at a time' : k === 'landscape' ? 'Two pages side by side' : 'Follows the window'}>{n}</button>)}</div></div>
            <div className="trow"><span>Wheel</span><div className="seg"><button className={prefs.wheel ? 'sel' : ''} onClick={() => setPrefs({ wheel: true })}>Turns pages</button><button className={!prefs.wheel ? 'sel' : ''} onClick={() => setPrefs({ wheel: false })}>Off</button></div></div>
            <div className="trow"><span>Voice</span><select className="vsel" value={prefs.voice || ''} onChange={e => setPrefs({ voice: e.target.value })} aria-label="Reading voice"><option value="">Default voice</option><optgroup label="Offline high quality (Kokoro)">{KOKORO_VOICES.map(([id, n]) => <option key={id} value={'kokoro:' + id}>{n}</option>)}</optgroup><optgroup label="System voices">{voices.map(v => <option key={v.voiceURI} value={v.voiceURI}>{v.name.replace(/^Microsoft /, '').replace(/ - .*$/, '')} · {v.lang}</option>)}</optgroup></select></div>
            <div className="trow"><span>Stretch</span><div className="seg">{[[0, 'Off'], [30, '30 min'], [60, '1 hour']].map(([m, n]) => <button key={m} className={(prefs.breakEvery || 0) === m ? 'sel' : ''} onClick={() => { setPrefs({ breakEvery: m }); brkAcc.current = 0; if (m && 'Notification' in window && Notification.permission === 'default') Notification.requestPermission() }}>{n}</button>)}</div></div>
            <div className="trow"><span>Captures</span><button className="chip" onClick={chooseCapDir}>Choose folder…</button></div>
            <div className="trow"><span>Theme</span><div className="seg">{Object.entries(THEMES).map(([k, [, n]]) => <button key={k} className={prefs.theme === k ? 'sel' : ''} onClick={() => setPrefs({ theme: k })}>{n}</button>)}</div></div>
            <div className="trow"><span>Pen</span><div className="seg">{STYLES.map(([k, I, n]) => <button key={k} className={prefs.style === k ? 'sel' : ''} onClick={() => setPrefs({ style: k })} title={n}><I size={14} /></button>)}{Object.entries(COLORS).map(([k, c]) => <button key={k} className={`sw ${prefs.color === k ? 'sel' : ''}`} style={{ background: c }} onClick={() => setPrefs({ color: k })} aria-label={k} />)}<label className={`sw custom ${prefs.color === 'custom' ? 'sel' : ''}`} style={prefs.color === 'custom' ? { background: prefs.custom } : undefined} title="Pick your own colour"><input type="color" value={prefs.custom} onChange={e => setPrefs({ color: 'custom', custom: e.target.value })} aria-label="Custom colour" /></label></div></div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="reader-body">
        <AnimatePresence>
          {panel && (
            <motion.div className="toc glass-inner" initial={{ opacity: 0, x: -16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -16 }}>
              {panel === 'search' ? (<>
                <form onSubmit={runSearch} className="sform"><input autoFocus placeholder="Search this book…" value={sq} onChange={e => setSq(e.target.value)} /><button aria-label="Search"><Search size={15} /></button></form>
                {searching && <p className="muted">Searching…</p>}
                {hits && !searching && <p className="muted">{hits.length ? `${hits.length}${hits.length >= 300 ? '+' : ''} results` : 'No results'}</p>}
                {hits?.map((h, i) => <button key={i} className="hit" onClick={() => go(h.cfi)}><small>{h.label}</small><span>…{h.excerpt.pre.slice(-30)}<mark>{h.excerpt.match}</mark>{h.excerpt.post.slice(0, 40)}…</span></button>)}
              </>) : (<>
                <div className="tabs">{[['toc', 'Contents'], ['marks', `Bookmarks${marks.length ? ' ' + marks.length : ''}`], ['notes', `Notes${list.length ? ' ' + list.length : ''}`]].map(([k, n]) => <button key={k} className={panel === k ? 'sel' : ''} onClick={() => setPanel(k)}>{n}</button>)}</div>
                {panel === 'toc' && (toc.length ? <Tree items={toc} /> : <p className="muted">No contents</p>)}
                {panel === 'marks' && (marks.length ? marks.map((m, i) => <div key={i} className="hit"><button onClick={() => { go(m.cfi); closePanel() }}><small>{Math.round(m.frac * 100)}%</small><span>{m.label}</span></button><button className="x" aria-label="Remove" onClick={() => { const n = marks.filter(x => x !== m); setMarks(n); set('bm:' + book.id, n) }}><X size={14} /></button></div>) : <p className="muted">Tap the bookmark icon to save a page.</p>)}
                {panel === 'notes' && (list.length ? [...list].sort((a, b) => a.created - b.created).map(a => <div key={a.cfi} className="hit"><button onClick={() => { go(a.cfi); closePanel() }}><i className="dotc" style={{ background: a.color }} /><span>“{a.text.slice(0, 90)}”</span>{a.note && <small className="n">{a.note}</small>}{whereLine(a) && <small className="where">{whereLine(a)}</small>}</button></div>) : <p className="muted">Select text to highlight, underline or add a note.</p>)}
              </>)}
            </motion.div>
          )}
        </AnimatePresence>
        <button className="nav-btn left" onClick={() => viewRef.current?.prev()}><ChevronLeft /></button>
        <div className="reader-host" ref={host} />
        <button className="nav-btn right" onClick={() => viewRef.current?.next()}><ChevronRight /></button>
        <AnimatePresence>
          {bar && (
            <motion.div className="sel-bar glass" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 12 }}>
              {noteOpen ? (<>
                <input autoFocus placeholder="Write a note…" value={note} onChange={e => setNote(e.target.value)} onKeyDown={e => e.key === 'Enter' && apply({ note })} />
                <button onClick={() => apply({ note })}>Save</button>
              </>) : (<>
                {STYLES.map(([k, I, n]) => <button key={k} className={(bar.ann ? bar.ann.style || 'highlight' : prefs.style) === k ? 'sel' : ''} onClick={() => pick('style', k)} title={n} aria-label={n}><I size={16} /></button>)}
                <span className="sep" />
                {Object.entries(COLORS).map(([k, c]) => <button key={k} className={`sw ${(bar.ann ? bar.ann.color === c : prefs.color === k) ? 'sel' : ''}`} style={{ background: c }} onClick={() => pick('color', k)} aria-label={k} />)}
                {(() => { const preset = bar.ann && !Object.values(COLORS).includes(bar.ann.color); const on = preset || (!bar.ann && prefs.color === 'custom'); const val = preset ? bar.ann.color : prefs.custom; return <label className={`sw custom ${on ? 'sel' : ''}`} style={on ? { background: val } : undefined} title="Pick your own colour"><input type="color" value={val} onChange={e => pick('custom', e.target.value)} aria-label="Custom colour" /></label> })()}
                <span className="sep" />
                <button onClick={() => setNoteOpen(true)} title="Note" aria-label="Note"><StickyNote size={16} /></button>
                <button onClick={() => navigator.clipboard?.writeText(bar.text)} title="Copy" aria-label="Copy"><Copy size={16} /></button>
                {bar.ann && <button onClick={remove} title="Remove" aria-label="Remove"><Trash2 size={16} /></button>}
              </>)}
              <button onClick={() => { bar.doc?.getSelection()?.removeAllRanges(); setBar(null); setNoteOpen(false) }} aria-label="Close"><X size={16} /></button>
            </motion.div>
          )}
        </AnimatePresence>
        <AnimatePresence>{speaking && (
          <motion.div className="listen-pill glass" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 16 }}>
            <span className="eq" aria-hidden><i /><i /><i /></span>
            <span>Reading aloud</span>
            <select className="vsel pill" value={prefs.voice || ''} onChange={e => setPrefs({ voice: e.target.value })} aria-label="Reading voice" title="Reading voice"><option value="">Default voice</option><optgroup label="Offline high quality (Kokoro)">{KOKORO_VOICES.map(([id, n]) => <option key={id} value={'kokoro:' + id}>{n}</option>)}</optgroup><optgroup label="System voices">{voices.map(v => <option key={v.voiceURI} value={v.voiceURI}>{v.name.replace(/^Microsoft /, '').replace(/ - .*$/, '')}</option>)}</optgroup></select>
            <button onClick={pauseListen} aria-label={paused ? 'Resume' : 'Pause'}>{paused ? <Play size={15} fill="currentColor" /> : <Pause size={15} fill="currentColor" />}</button>
            <button className="rate" onClick={stepRate} aria-label="Speed">{prefs.rate || 1}×</button>
            <button onClick={toggleListen} aria-label="Stop"><Square size={13} fill="currentColor" /></button>
          </motion.div>)}</AnimatePresence>
        {focus && <div className="focus-hint glass">Focus mode · press F or Esc to exit</div>}
        <AnimatePresence>{brk && (
          <motion.div className="break-ov" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <div className="break-card glass-inner">
              <Coffee size={34} />
              <h3>{brk.left > 0 ? 'Time to stretch' : 'Break complete'}</h3>
              <p>{brk.left > 0 ? `You’ve read for ${prefs.breakEvery} minutes. Stand up, roll your shoulders, look at something far away, have some water.` : 'Ready when you are.'}</p>
              <div className="break-t">{String(Math.floor(brk.left / 60)).padStart(1, '0')}:{String(brk.left % 60).padStart(2, '0')}</div>
              <small>You’ll continue exactly where you left off{pageTxt ? ` (${pageTxt})` : ''}.</small>
              <div className="break-btns"><button className="cta" onClick={() => endBreak(false)}>Resume reading</button>{brk.left > 0 && <button className="chip" onClick={() => endBreak(true)}>Snooze 5 min</button>}</div>
            </div>
          </motion.div>)}</AnimatePresence>
        {toast && <div className="toast glass">{toast}</div>}
        {err && <div className="reader-err"><b>Couldn’t open this book</b><span>{err}</span><button className="chip" onClick={onClose}>Back to library</button></div>}
      </div>
      <div className="reader-foot">
        <input type="range" className="seek" min="0" max="1" step="0.001" value={frac} onChange={e => viewRef.current?.goToFraction(+e.target.value)} aria-label="Position" />
        <span title="Estimated from your own reading pace">{Math.round(frac * 100)}%{pageTxt && ` · ${pageTxt}`}{eta && ` · ~${eta} left`}</span>
      </div>
    </motion.div>
  )
}
