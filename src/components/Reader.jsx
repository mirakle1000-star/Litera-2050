import { useEffect, useRef, useState } from 'react'
import { motion } from 'motion/react'
import { ArrowLeft, ChevronLeft, ChevronRight, List, Highlighter, StickyNote, X } from 'lucide-react'
import { cacheFile, ensurePermission, getAnns, getCachedFile, saveBook, setAnns } from '../lib/library.js'
import { Overlayer } from '../vendor/foliate-js/overlayer.js'
import '../vendor/foliate-js/view.js'

const COLORS = { yellow: '#ffd54a', blue: '#5ab0ff', pink: '#ff7eb6' }

export default function Reader({ book, onClose }) {
  const host = useRef(null)
  const viewRef = useRef(null)
  const annsRef = useRef([])
  const [frac, setFrac] = useState(book.progress || 0)
  const [toc, setToc] = useState([])
  const [showToc, setShowToc] = useState(false)
  const [err, setErr] = useState('')
  const [sel, setSel] = useState(null)
  const [noteOpen, setNoteOpen] = useState(false)
  const [note, setNote] = useState('')

  const persist = list => { annsRef.current = list; setAnns(book.id, list) }

  const addHighlight = async withNote => {
    if (!sel) return
    const a = { cfi: sel.cfi, text: sel.text, note: withNote || '', color: COLORS.yellow, created: Date.now() }
    persist([...annsRef.current.filter(x => x.cfi !== a.cfi), a])
    await viewRef.current.addAnnotation({ value: a.cfi, color: a.color, note: a.note })
    sel.doc.getSelection()?.removeAllRanges()
    setSel(null); setNoteOpen(false); setNote('')
  }

  useEffect(() => {
    let dead = false
    const view = document.createElement('foliate-view')
    view.style.cssText = 'width:100%;height:100%;display:block'
    host.current.append(view)
    viewRef.current = view
    ;(async () => {
      try {
        // 1) local copy (works offline, no permission prompt) 2) original file, then cache it
        let file = await getCachedFile(book)
        if (!file) {
          if (!(await ensurePermission(book.handle))) throw new Error('Permission to read this file was denied.')
          file = await book.handle.getFile()
          cacheFile(book, file)
        }
        annsRef.current = await getAnns(book.id)
        view.addEventListener('create-overlay', () => annsRef.current.forEach(a => view.addAnnotation({ value: a.cfi, color: a.color, note: a.note })))
        view.addEventListener('draw-annotation', e => e.detail.draw(Overlayer.highlight, { color: e.detail.annotation.color }))
        view.addEventListener('show-annotation', e => {
          const a = annsRef.current.find(x => x.cfi === e.detail.value)
          if (a?.note) alert(a.note)
        })
        view.addEventListener('load', e => {
          const { doc, index } = e.detail
          doc.addEventListener('mouseup', () => {
            const s = doc.getSelection()
            if (!s || s.isCollapsed || !s.toString().trim()) return setSel(null)
            setSel({ cfi: view.getCFI(index, s.getRangeAt(0)), text: s.toString().trim(), doc })
          })
          doc.addEventListener('keydown', ev => { if (ev.key === 'ArrowRight') view.next(); else if (ev.key === 'ArrowLeft') view.prev() })
        })
        await view.open(file)
        if (dead) return
        setToc(view.book?.toc || [])
        view.renderer?.setStyles?.('html{color:#e8edf8!important;} a{color:#9fb4ff!important;} ::selection{background:rgba(120,160,255,.4)}')
        view.addEventListener('relocate', e => {
          const f = e.detail.fraction ?? 0
          setFrac(f)
          book.progress = f
          book.lastOpened = Date.now()
          book.location = e.detail.cfi ?? book.location
          saveBook({ ...book, cached: true })
        })
        await view.init({ lastLocation: book.location })
      } catch (e) { console.error(e); setErr(String(e.message || e)) }
    })()
    const key = e => {
      if (e.key === 'ArrowRight' || e.key === 'PageDown') view.next()
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp') view.prev()
      else if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', key)
    return () => { dead = true; window.removeEventListener('keydown', key); view.close?.(); view.remove() }
  }, [book.id])

  return (
    <motion.div className="reader glass" initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.97 }} transition={{ type: 'spring', stiffness: 260, damping: 28 }}>
      <div className="reader-bar">
        <button className="icon-btn" onClick={onClose} aria-label="Back"><ArrowLeft size={18} /></button>
        <div className="reader-title"><b>{book.title}</b><span>{book.author}</span></div>
        <button className="icon-btn" onClick={() => setShowToc(s => !s)} aria-label="Contents"><List size={18} /></button>
      </div>
      <div className="reader-body">
        {showToc && (
          <div className="toc glass-inner">
            {toc.length === 0 && <p className="muted">No contents</p>}
            {toc.map((t, i) => <button key={i} onClick={() => { viewRef.current.goTo(t.href); setShowToc(false) }}>{t.label}</button>)}
          </div>
        )}
        <button className="nav-btn left" onClick={() => viewRef.current?.prev()}><ChevronLeft /></button>
        <div className="reader-host" ref={host} />
        <button className="nav-btn right" onClick={() => viewRef.current?.next()}><ChevronRight /></button>
        {sel && (
          <div className="sel-bar glass">
            {noteOpen ? (<>
              <input autoFocus placeholder="Write a note…" value={note} onChange={e => setNote(e.target.value)} onKeyDown={e => e.key === 'Enter' && addHighlight(note)} />
              <button onClick={() => addHighlight(note)}>Save</button>
            </>) : (<>
              <button onClick={() => addHighlight('')}><Highlighter size={16} /> Highlight</button>
              <button onClick={() => setNoteOpen(true)}><StickyNote size={16} /> Note</button>
            </>)}
            <button onClick={() => { setSel(null); setNoteOpen(false) }}><X size={16} /></button>
          </div>
        )}
        {err && <div className="reader-err">{err}</div>}
      </div>
      <div className="reader-foot">
        <div className="bar"><motion.i animate={{ width: `${Math.round(frac * 100)}%` }} /></div>
        <span>{Math.round(frac * 100)}%</span>
      </div>
    </motion.div>
  )
}
