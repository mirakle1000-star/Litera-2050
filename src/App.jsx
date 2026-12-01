import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import {
  Library, Compass, Network, Sparkles, StickyNote, Highlighter, Layers, Settings as Cog,
  Search, Bell, AudioLines, BookOpen, Headphones, FileText, Waypoints, FolderPlus, RefreshCw, MoreHorizontal, ListFilter, ChevronDown, BookA, Gauge, Sun, Moon, LayoutGrid,
} from 'lucide-react'
import Shelf from './components/Shelf.jsx'
import Reader from './components/Reader.jsx'
import ScanAnim from './components/ScanAnim.jsx'
import { BookPanel, Collections, Dictionary, Discover, MapView, Profile, doneYear, isDone } from './components/Views.jsx'
import { checkWeeklyReport } from './lib/reminders.js'
import { allAnns, allBooks, cacheUsage, clearCache, ensurePermission, fsSupported, coverPalette, getCollections, getDirs, getNotifs, getSettings, getStats, pushNotif, removeBook, requestPersist, saveBook, saveCollections, saveDirs, saveNotifs, saveSettings, scan, whereLine } from './lib/library.js'

const NAV = [
  ['Library', Library], ['Discover', Compass], ['Mind Map', Network], ['Dictionary', BookA],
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
  const [stats, setStats] = useState({ sec: 0, pages: 0, days: {}, since: Date.now() })
  const [cols, setColsState] = useState([])
  const [notifs, setNotifs] = useState([])
  const [bell, setBell] = useState(false)
  const [filter, setFilter] = useState('All')
  const [menu, setMenu] = useState(null)
  const [panel, setPanel] = useState(null)
  const [listening, setListening] = useState(false)
  const [sysDark, setSysDark] = useState(() => window.matchMedia?.('(prefers-color-scheme: dark)').matches)
  useEffect(() => { const m = window.matchMedia?.('(prefers-color-scheme: dark)'); if (!m) return; const f = e => setSysDark(e.matches); m.addEventListener('change', f); return () => m.removeEventListener('change', f) }, [])
  const appTheme = settings.appTheme === 'auto' ? (sysDark ? 'dark' : 'light') : settings.appTheme || 'light'
  useEffect(() => {
    document.documentElement.dataset.app = appTheme
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', appTheme === 'dark' ? '#080c18' : '#1b2740')
  }, [appTheme])

  const refresh = useCallback(async () => {
    const all = await allBooks()
    setBooks(all); setStats(await getStats()); setNotifs(await getNotifs())
    // (re)build spine colours in the background, in small batches, so a 1000-book library stays responsive
    const todo = all.filter(b => b.cover && b.palette?.v !== 2)
    for (let i = 0; i < todo.length; i += 25) {
      await Promise.all(todo.slice(i, i + 25).map(async b => { b.palette = await coverPalette(b.cover); saveBook({ ...b }) }))
      setBooks(all.slice())
      await new Promise(r => setTimeout(r, 30))
    }
  }, [])
  useEffect(() => { requestPersist(); (async () => { setDirs(await getDirs()); setSettings(await getSettings()); setColsState(await getCollections()); refresh() })() }, [refresh])
  const setCols = c => { setColsState(c); saveCollections(c) }
  const updateSettings = s => { setSettings(s); saveSettings(s) }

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

  const shelfView = settings.shelfView || 'spines'
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase()
    const col = cols.find(c => 'c:' + c.id === filter)
    const ok = b => filter === 'All' || (filter === 'Reading' ? b.progress > 0.01 && !isDone(b) : filter === 'Unread' ? b.progress <= 0.01 : filter === 'Finished' ? isDone(b) : filter === 'EPUB' || filter === 'PDF' ? b.kind?.toLowerCase() === filter.toLowerCase() || b.path.toLowerCase().endsWith('.' + filter.toLowerCase()) : col ? col.ids.includes(b.id) : true)
    const f = books.filter(b => ok(b) && (!s || `${b.title} ${b.author}`.toLowerCase().includes(s)))
    const by = { Recent: (a, b) => (b.lastOpened || b.addedAt) - (a.lastOpened || a.addedAt), Title: (a, b) => a.title.localeCompare(b.title), Author: (a, b) => a.author.localeCompare(b.author) }
    return [...f].sort(by[sort])
  }, [books, q, sort, filter, cols])

  const current = useMemo(() => [...books].filter(b => b.lastOpened).sort((a, b) => b.lastOpened - a.lastOpened)[0], [books])
  const year = new Date().getFullYear()
  const finished = books.filter(b => isDone(b) && doneYear(b) === year).length
  const goalPct = settings.goal ? finished / settings.goal : 0

  const doOpen = (b, listen = false) => { setMenu(null); setOpen(listen ? { ...b, _listen: true } : b) }
  const anns_ = anns
  const bookAnns = b => anns.filter(a => a.bookId === b.id)
  useEffect(() => { setBell(false) }, [view, open])
  useEffect(() => { allAnns().then(setAnnsState); if (panel || view === 'Profile') refresh() }, [view, open, panel])
  // goal reached notification (once per year)
  useEffect(() => { (async () => { if (!settings.goal || finished < settings.goal || settings.goalNotified === year) return; await pushNotif(`Goal reached: ${finished} books finished in ${year}`); updateSettings({ ...settings, goalNotified: year }); refresh() })() }, [finished, settings.goal])
  const setStatus = async (b, done) => { await saveBook({ ...b, ...(done ? { progress: 1, finishedAt: Date.now() } : { progress: 0, finishedAt: 0, location: undefined }) }); setMenu(null); refresh() }
  const toggleCol = (c, b) => (setMenu(null), setCols(cols.map(x => x.id === c.id ? { ...x, ids: x.ids.includes(b.id) ? x.ids.filter(i => i !== b.id) : [...x.ids, b.id] } : x)))
  const goHref = (b, href) => { setPanel(null); doOpen({ ...b, location: href }) }
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition
  const voice = () => {
    if (!SR) return
    const r = new SR(); r.lang = navigator.language || 'en-US'; r.onstart = () => setListening(true); r.onend = () => setListening(false)
    r.onresult = e => { setQ(e.results[0][0].transcript); setView('Library') }
    try { r.start() } catch {}
  }
  // weekly report: checked on open, on focus and every minute while Litera is running
  useEffect(() => {
    const run = async () => { if (await checkWeeklyReport()) refresh() }
    const t0 = setTimeout(run, 2500), t = setInterval(run, 60000)
    const vis = () => !document.hidden && run()
    document.addEventListener('visibilitychange', vis)
    return () => { clearTimeout(t0); clearInterval(t); document.removeEventListener('visibilitychange', vis) }
  }, [refresh])
  const unread = notifs.filter(n => !n.read).length
  const openBell = async () => { setBell(b => !b); setNotifs(await getNotifs()); if (unread) { const n = notifs.map(x => ({ ...x, read: true })); await saveNotifs(n); setTimeout(() => setNotifs(n), 1500) } }
  useEffect(() => {
    if (view === 'Highlights' || view === 'Notes') allAnns().then(setAnnsState)
    if (view === 'Settings') cacheUsage().then(setUsage)
  }, [view, open])
  const closeReader = () => { setOpen(null); setTimeout(refresh, 700) }

  return (
    <div className="stage" data-app={appTheme}>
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
            <div className="goal-h"><span>Reading Goal</span><button className="link" onClick={() => setView('Profile')} aria-label="Edit goal"><MoreHorizontal size={16} /></button></div>
            <div className="goal-b"><Ring pct={goalPct} /><small>{finished} of {settings.goal} books<br />this year</small></div>
          </div>
        </aside>

        <main className="main">
          <header>
            <div className="hello"><h1>{greet()}, {settings.name}</h1><p>Knowledge shapes tomorrow.</p></div>
            <label className="search"><Search size={18} /><input placeholder="Search books, authors, topics..." value={q} onChange={e => setQ(e.target.value)} /></label>
            <button className="round" onClick={() => updateSettings({ ...settings, appTheme: appTheme === 'dark' ? 'light' : 'dark' })} aria-label={appTheme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'} title={appTheme === 'dark' ? 'Light theme' : 'Dark theme'}>
              <AnimatePresence mode="wait" initial={false}><motion.span key={appTheme} initial={{ rotate: -70, opacity: 0, scale: 0.6 }} animate={{ rotate: 0, opacity: 1, scale: 1 }} exit={{ rotate: 70, opacity: 0, scale: 0.6 }} transition={{ duration: 0.2 }} style={{ display: 'grid' }}>{appTheme === 'dark' ? <Moon size={18} /> : <Sun size={18} />}</motion.span></AnimatePresence>
            </button>
            <button className={`round ${listening ? 'live' : ''}`} onClick={voice} disabled={!SR} title={SR ? 'Voice search' : 'Voice search is not supported in this browser'}><AudioLines size={18} /></button>
            <div className="bell-wrap">
              <button className="round" onClick={openBell} aria-label="Notifications"><Bell size={18} />{unread > 0 && <i className="dot" />}</button>
              <AnimatePresence>{bell && (
                <motion.div className="pop glass" initial={{ opacity: 0, y: -8, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -8 }}>
                  <b>Notifications</b>
                  {notifs.length ? notifs.slice(0, 8).map(n => <div key={n.id} className="note"><span>{n.text}</span><small>{new Date(n.at).toLocaleString()}</small></div>) : <p className="muted">Nothing yet. New books, finished books and goals show up here.</p>}
                </motion.div>)}</AnimatePresence>
            </div>
            <button className="avatar" onClick={() => setView('Profile')} aria-label="Profile">{settings.avatar ? <img src={settings.avatar} alt="" /> : settings.name[0]}</button>
          </header>

          {view === 'Library' ? (
            <section className="lib glass-inner">
              <div className="lib-bar">
                <span className="chip"><Library size={14} /> {shown.length} Books</span>
                <div className="grow" />
                {busy && <span className="muted">{busy}</span>}
                {busy && <ScanAnim text={busy} />}
                <button className="chip" onClick={addFolder}><FolderPlus size={14} /> Add folder</button>
                {dirs.length > 0 && <button className="chip" onClick={rescan}><RefreshCw size={14} /> Rescan</button>}
                <div className="seg2" role="group" aria-label="Shelf style">
                  <button className={shelfView === 'spines' ? 'sel' : ''} onClick={() => updateSettings({ ...settings, shelfView: 'spines' })} title="Book spines"><Library size={15} /> Spines</button>
                  <button className={shelfView === 'covers' ? 'sel' : ''} onClick={() => updateSettings({ ...settings, shelfView: 'covers' })} title="Front covers"><LayoutGrid size={15} /> Covers</button>
                </div>
                <label className="chip sort">Sort by <select value={sort} onChange={e => setSort(e.target.value)}>{['Recent', 'Title', 'Author'].map(s => <option key={s}>{s}</option>)}</select><ChevronDown size={14} /></label>
                <label className="chip sort"><ListFilter size={14} /> <select value={filter} onChange={e => setFilter(e.target.value)} aria-label="Filter">{['All', 'Reading', 'Unread', 'Finished', 'EPUB', 'PDF'].map(f => <option key={f}>{f}</option>)}{cols.map(c => <option key={c.id} value={'c:' + c.id}>{c.name}</option>)}</select></label>
              </div>
              {shown.length ? <Shelf view={shelfView} books={shown} onOpen={doOpen} onMenu={(b, e) => { e.preventDefault(); setMenu({ b, x: Math.min(e.clientX, window.innerWidth - 230), y: Math.min(e.clientY, window.innerHeight - 260) }) }} /> : (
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
                  {[['Read', BookOpen, () => doOpen(current)], ['Listen', Headphones, () => doOpen(current, true)], ['Summary', FileText, () => setPanel('summary')], ['Mind Map', Waypoints, () => setPanel('map')], ['Insights', Gauge, () => setPanel('insights')]].map(([n, Icon, run]) => (
                    <button key={n} disabled={!current} className="on" onClick={run}><Icon size={20} strokeWidth={1.5} /><span>{n}</span></button>
                  ))}
                </div>
              </div>
            </section>
          ) : view === 'Settings' ? (
            <section className="lib glass-inner pad">
              <h2>Settings</h2>
              <h3>Appearance</h3>
              <div className="subjects">{[['light', 'Light', Sun], ['dark', 'Dark', Moon], ['auto', 'Match system', null]].map(([k, n, I]) => <button key={k} className={`chip ${(settings.appTheme || 'light') === k ? 'sel' : ''}`} onClick={() => updateSettings({ ...settings, appTheme: k })}>{I && <I size={14} />} {n}</button>)}</div>
              <p className="muted">Name, photo and yearly goal are on your <button className="link" onClick={() => setView('Profile')}>Profile</button>.</p>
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
                    <button key={a.bookId + a.cfi} className="ann" onClick={() => bk && doOpen({ ...bk, location: a.page ?? a.cfi })}>
                      <span>“{a.text}”</span>{a.note && <span className="n">{a.note}</span>}<small className="where"><b>{bk?.title}</b>{bk?.author ? ` — ${bk.author}` : ''}{whereLine(a) ? ` · ${whereLine(a)}` : ''}</small>
                    </button>
                  )
                })}
                {!anns.length && <p className="muted">Select text while reading to highlight it or add a note.</p>}
              </div>
            </section>
          ) : view === 'Profile' ? <Profile books={books} settings={settings} setSettings={updateSettings} stats={stats} anns={anns} goalDone={finished} onOpen={doOpen} />
          : view === 'Discover' ? <Discover books={books} />
          : view === 'Mind Map' ? <MapView books={books} onGo={goHref} />
          : view === 'Dictionary' ? <Dictionary />
          : <Collections books={books} cols={cols} setCols={setCols} onOpen={doOpen} />}
        </main>
      </div>

      <AnimatePresence>{open && <Reader key={open.id} book={open} autoListen={open._listen} onClose={closeReader} />}</AnimatePresence>
      <AnimatePresence>{panel && current && <BookPanel key="bp" book={current} mode={panel} list={bookAnns(current)} stats={stats} onClose={() => setPanel(null)} onGo={h => goHref(current, h)} />}</AnimatePresence>
      <AnimatePresence>{menu && (<>
        <div className="scrim clear" onClick={() => setMenu(null)} onContextMenu={e => { e.preventDefault(); setMenu(null) }} />
        <motion.div className="ctx glass" style={{ left: menu.x, top: menu.y }} initial={{ opacity: 0, scale: 0.94 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }}>
          <b>{menu.b.title}</b>
          <button onClick={() => doOpen(menu.b)}>Open</button>
          <button onClick={() => doOpen(menu.b, true)}>Listen</button>
          <button onClick={() => setStatus(menu.b, !isDone(menu.b))}>{isDone(menu.b) ? 'Mark as unread' : 'Mark as finished'}</button>
          {cols.length > 0 && <small>Collections</small>}
          {cols.map(c => <button key={c.id} onClick={() => toggleCol(c, menu.b)}>{c.ids.includes(menu.b.id) ? '✓ ' : '+ '}{c.name}</button>)}
          {!cols.length && <button onClick={() => { setMenu(null); setView('Collections') }}>Create a collection…</button>}
        </motion.div></>)}</AnimatePresence>
    </div>
  )
}
