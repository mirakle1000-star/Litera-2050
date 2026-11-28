import { useCallback, useEffect, useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import {
  Library, Compass, Network, Sparkles, StickyNote, Highlighter, Layers, Settings as Cog,
  Search, Bell, AudioLines, BookOpen, Headphones, FileText, Waypoints, FolderPlus, RefreshCw, MoreHorizontal, ListFilter, ChevronDown,
} from 'lucide-react'
import Shelf from './components/Shelf.jsx'
import Reader from './components/Reader.jsx'
import { allAnns, allBooks, cacheUsage, clearCache, ensurePermission, fsSupported, getDirs, getSettings, requestPersist, saveDirs, saveSettings, scan } from './lib/library.js'

const NAV = [
  ['Library', Library], ['Discover', Compass], ['Mind Map', Network], ['AI Tutor', Sparkles],
  ['Notes', StickyNote], ['Highlights', Highlighter], ['Collections', Layers], ['Settings', Cog],
]

const greet = () => { const h = new Date().getHours(); return h < 12 ? 'Good Morning' : h < 18 ? 'Good Afternoon' : 'Good Evening' }

function Ring({ pct }) {
  const r = 38, c = 2 * Math.PI * r
  return (
    <svg width="96" height="96" viewBox="0 0 96 96">
      <defs><linearGradient id="rg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#38c8f0" /><stop offset="1" stopColor="#8b6cff" /></linearGradient></defs>
      <circle cx="48" cy="48" r={r} fill="none" stroke="rgba(255,255,255,.12)" strokeWidth="7" />
      <motion.circle cx="48" cy="48" r={r} fill="none" stroke="url(#rg)" strokeWidth="7" strokeLinecap="round" transform="rotate(-90 48 48)"
        strokeDasharray={c} initial={{ strokeDashoffset: c }} animate={{ strokeDashoffset: c * (1 - Math.min(1, pct)) }} transition={{ duration: 1.2, ease: 'easeOut' }} />
      <text x="48" y="54" textAnchor="middle" fill="#fff" fontSize="20" fontWeight="500">{Math.round(pct * 100)}%</text>
    </svg>
  )
}

export default function App() {
  const [books, setBooks] = useState([])
  const [dirs, setDirs] = useState([])
  const [settings, setSettings] = useState({ name: 'Kay', goal: 50 })
  const [view, setView] = useState('Library')
  const [q, setQ] = useState('')
  const [sort, setSort] = useState('Recent')
  const [open, setOpen] = useState(null)
  const [busy, setBusy] = useState('')
  const [anns, setAnnsState] = useState([])
  const [usage, setUsage] = useState(0)

  const refresh = useCallback(async () => setBooks(await allBooks()), [])
  useEffect(() => { requestPersist(); (async () => { setDirs(await getDirs()); setSettings(await getSettings()); refresh() })() }, [refresh])

  const addFolder = async () => {
    try {
      const h = await window.showDirectoryPicker({ id: 'litera-books', mode: 'read' })
      const next = [...dirs.filter(d => d.name !== h.name), h]
      setDirs(next); await saveDirs(next)
      setBusy('Scanning…'); await scan(h, n => setBusy(`Scanning… ${n} found`)); setBusy(''); refresh()
    } catch (e) { if (e.name !== 'AbortError') console.error(e); setBusy('') }
  }
  const rescan = async () => {
    for (const h of dirs) {
      if (!(await ensurePermission(h))) continue
      setBusy('Scanning…'); await scan(h, n => setBusy(`Scanning… ${n} found`))
    }
    setBusy(''); refresh()
  }

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase()
    const f = books.filter(b => !s || `${b.title} ${b.author}`.toLowerCase().includes(s))
    const by = { Recent: (a, b) => (b.lastOpened || b.addedAt) - (a.lastOpened || a.addedAt), Title: (a, b) => a.title.localeCompare(b.title), Author: (a, b) => a.author.localeCompare(b.author) }
    return [...f].sort(by[sort])
  }, [books, q, sort])

  const current = useMemo(() => [...books].filter(b => b.lastOpened).sort((a, b) => b.lastOpened - a.lastOpened)[0], [books])
  const finished = books.filter(b => b.progress >= 0.98).length
  const goalPct = settings.goal ? finished / settings.goal : 0

  const doOpen = b => setOpen(b)
  useEffect(() => {
    if (view === 'Highlights' || view === 'Notes') allAnns().then(setAnnsState)
    if (view === 'Settings') cacheUsage().then(setUsage)
  }, [view, open])
  const closeReader = () => { setOpen(null); refresh() }

  return (
    <div className="stage">
      <div className="window glass">
        <aside className="side">
          <div className="logo"><svg viewBox="0 0 64 48" width="40" height="32"><defs><linearGradient id="lg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#a58bff" /><stop offset="1" stopColor="#4fd0f0" /></linearGradient></defs><path d="M6 44V10l13 17 13-17 13 17 13-17v34" fill="none" stroke="url(#lg)" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" /></svg><div><b>LITERA</b><span>2050</span></div></div>
          <nav>
            {NAV.map(([n, Icon]) => (
              <button key={n} className={view === n ? 'active' : ''} onClick={() => setView(n)}>
                {view === n && <motion.span layoutId="navpill" className="pill" transition={{ type: 'spring', stiffness: 380, damping: 32 }} />}
                <Icon size={18} strokeWidth={1.6} /><span>{n}</span>
              </button>
            ))}
          </nav>
          <div className="goal glass-inner">
            <div className="goal-h"><span>Reading Goal</span><MoreHorizontal size={16} /></div>
            <div className="goal-b"><Ring pct={goalPct} /><small>{finished} of {settings.goal} books<br />this year</small></div>
          </div>
        </aside>

        <main className="main">
          <header>
            <div className="hello"><h1>{greet()}, {settings.name}</h1><p>Knowledge shapes tomorrow.</p></div>
            <label className="search"><Search size={18} /><input placeholder="Search books, authors, topics..." value={q} onChange={e => setQ(e.target.value)} /></label>
            <button className="round" title="Voice (coming soon)"><AudioLines size={18} /></button>
            <button className="round"><Bell size={18} /><i className="dot" /></button>
            <div className="avatar">{settings.name[0]}</div>
          </header>

          {view === 'Library' ? (
            <section className="lib glass-inner">
              <div className="lib-bar">
                <span className="chip"><Library size={14} /> {shown.length} Books</span>
                <div className="grow" />
                {busy && <span className="muted">{busy}</span>}
                <button className="chip" onClick={addFolder}><FolderPlus size={14} /> Add folder</button>
                {dirs.length > 0 && <button className="chip" onClick={rescan}><RefreshCw size={14} /> Rescan</button>}
                <label className="chip sort">Sort by <select value={sort} onChange={e => setSort(e.target.value)}>{['Recent', 'Title', 'Author'].map(s => <option key={s}>{s}</option>)}</select><ChevronDown size={14} /></label>
                <span className="chip"><ListFilter size={14} /> Filter</span>
              </div>
              {shown.length ? <Shelf books={shown} onOpen={doOpen} /> : (
                <div className="empty">
                  <BookOpen size={40} strokeWidth={1.2} />
                  <h2>{fsSupported ? 'Point Litera at your books' : 'Use Chrome or Edge'}</h2>
                  <p>{fsSupported ? 'Choose a folder — Litera scans it (and subfolders) for EPUB and PDF files. Files never leave your PC.' : 'Folder scanning needs the File System Access API (Chrome / Edge).'}</p>
                  {fsSupported && <button className="cta" onClick={addFolder}><FolderPlus size={16} /> Choose folder</button>}
                </div>
              )}
              <div className="continue glass-inner">
                {current ? (<>
                  <div className="cover">{current.cover ? <img src={current.cover} alt="" /> : <span>{current.title}</span>}</div>
                  <div className="cr-info"><small>Continue Reading</small><b>{current.title}</b><span>{current.author}</span><div className="bar"><i style={{ width: `${Math.round(current.progress * 100)}%` }} /></div></div>
                  <div className="cr-pct"><b>{Math.round(current.progress * 100)}%</b><small>Progress</small></div>
                </>) : <div className="cr-info"><small>Continue Reading</small><span>Open a book to pick up where you left off.</span></div>}
                <div className="actions">
                  {[['Read', BookOpen, true], ['Listen', Headphones], ['Summary', FileText], ['Mind Map', Waypoints], ['AI Insights', Sparkles]].map(([n, Icon, on]) => (
                    <button key={n} disabled={!on || !current} className={on ? 'on' : ''} title={on ? '' : 'Coming soon'} onClick={() => on && current && doOpen(current)}><Icon size={20} strokeWidth={1.5} /><span>{n}</span></button>
                  ))}
                </div>
              </div>
            </section>
          ) : view === 'Settings' ? (
            <section className="lib glass-inner pad">
              <h2>Settings</h2>
              <label className="field">Your name<input value={settings.name} onChange={e => { const s = { ...settings, name: e.target.value || 'Reader' }; setSettings(s); saveSettings(s) }} /></label>
              <label className="field">Yearly goal (books)<input type="number" min="1" value={settings.goal} onChange={e => { const s = { ...settings, goal: +e.target.value || 1 }; setSettings(s); saveSettings(s) }} /></label>
              <h3>Offline storage</h3>
              <p className="cache-note">Books you open are copied into this app's local storage, so they open offline and without re-granting folder access. Using {(usage / 1048576).toFixed(1)} MB.</p>
              <button className="chip" onClick={async () => { await clearCache(); setUsage(await cacheUsage()) }}>Clear cached books</button>
              <h3>Library folders</h3>
              {dirs.map(d => <div key={d.name} className="row">{d.name}</div>)}
              <button className="cta" onClick={addFolder}><FolderPlus size={16} /> Add folder</button>
            </section>
          ) : view === 'Highlights' || view === 'Notes' ? (
            <section className="lib glass-inner pad">
              <h2>{view}</h2>
              <div className="ann-list">
                {(view === 'Notes' ? anns.filter(a => a.note) : anns).sort((a, b) => b.created - a.created).map(a => {
                  const bk = books.find(b => b.id === a.bookId)
                  return (
                    <button key={a.bookId + a.cfi} className="ann" onClick={() => bk && doOpen({ ...bk, location: a.cfi })}>
                      <span>“{a.text}”</span>{a.note && <span className="n">{a.note}</span>}<small>{bk?.title}</small>
                    </button>
                  )
                })}
                {!anns.length && <p className="muted">Select text while reading to highlight it or add a note.</p>}
              </div>
            </section>
          ) : (
            <section className="lib glass-inner empty"><Sparkles size={36} strokeWidth={1.2} /><h2>{view}</h2><p>Coming soon.</p></section>
          )}
        </main>
      </div>

      <AnimatePresence>{open && <Reader key={open.id} book={open} onClose={closeReader} />}</AnimatePresence>
    </div>
  )
}
