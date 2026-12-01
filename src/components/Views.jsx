import { useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Search, Camera, Flame, Clock, BookCheck, FileText, Highlighter, StickyNote, Download, Plus, Trash2, BookMarked, X, Volume2, Heart } from 'lucide-react'
import { get, set } from 'idb-keyval'
import { fmtDur, lastDays, streakOf } from '../lib/library.js'
import Plans from './Plans.jsx'
import { groupByTopic, UNCAT } from '../lib/topics.js'

export const isDone = b => !!b.finishedAt || b.progress >= 0.98
export const doneYear = b => new Date(b.finishedAt || b.lastOpened || b.addedAt).getFullYear()

const spring = { type: 'spring', stiffness: 240, damping: 26 }
const Rise = ({ children, i = 0, ...p }) => <motion.div initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ ...spring, delay: i * 0.05 }} {...p}>{children}</motion.div>

/* ---------------- Profile ---------------- */
function toAvatar(file) {
  return new Promise((res, rej) => {
    const img = new Image(), url = URL.createObjectURL(file)
    img.onload = () => {
      const c = document.createElement('canvas'); c.width = c.height = 256
      const s = Math.min(img.width, img.height)
      c.getContext('2d').drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, 256, 256)
      URL.revokeObjectURL(url); res(c.toDataURL('image/jpeg', 0.85))
    }
    img.onerror = rej; img.src = url
  })
}

export function Profile({ books, settings, setSettings, stats, anns, goalDone, onOpen }) {
  const file = useRef(null)
  const year = new Date().getFullYear()
  const inProg = books.filter(b => b.progress > 0.01 && !isDone(b)).length
  const days = lastDays(stats.days, 7), max = Math.max(60, ...days.map(d => d.sec))
  const streak = streakOf(stats.days)
  const finished = books.filter(isDone).sort((a, b) => (b.finishedAt || b.lastOpened) - (a.finishedAt || a.lastOpened))
  const tiles = [
    [Clock, fmtDur(stats.sec), 'Time reading'], [Flame, `${streak} day${streak === 1 ? '' : 's'}`, 'Current streak'],
    [BookCheck, `${goalDone} / ${settings.goal}`, `Finished in ${year}`], [FileText, stats.pages.toLocaleString(), 'Pages turned'],
    [Highlighter, anns.filter(a => !a.note).length, 'Highlights'], [StickyNote, anns.filter(a => a.note).length, 'Notes'],
  ]
  const set_ = patch => { const s = { ...settings, ...patch }; setSettings(s) }
  return (
    <section className="lib glass-inner pad profile">
      <Rise className="prof-head">
        <button className="prof-av" onClick={() => file.current.click()} aria-label="Change photo">
          {settings.avatar ? <img src={settings.avatar} alt="" /> : <span>{settings.name[0]}</span>}
          <i><Camera size={16} /></i>
        </button>
        <input ref={file} type="file" accept="image/*" hidden onChange={async e => { const f = e.target.files[0]; if (f) set_({ avatar: await toAvatar(f) }) }} />
        <div className="prof-id">
          <input className="prof-name" value={settings.name} onChange={e => set_({ name: e.target.value || 'Reader' })} aria-label="Name" />
          <span className="muted">Reading since {new Date(stats.since).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })} · {books.length} books in library · {inProg} in progress</span>
          {settings.avatar && <button className="link" onClick={() => set_({ avatar: '' })}>Remove photo</button>}
        </div>
        <label className="field goal-f">Yearly goal<input type="number" min="1" value={settings.goal} onChange={e => set_({ goal: Math.max(1, +e.target.value || 1) })} /></label>
      </Rise>
      <div className="tiles">
        {tiles.map(([Icon, v, l], i) => <Rise key={l} i={i + 1} className="tile glass-inner"><Icon size={18} strokeWidth={1.5} /><b>{v}</b><span>{l}</span></Rise>)}
      </div>
      <Rise i={7} className="week glass-inner">
        <h3>Reading time · last 7 days</h3>
        <div className="bars">
          {days.map((d, i) => (
            <div key={d.k} className="col" title={`${d.k}: ${fmtDur(d.sec)}`}>
              <motion.i initial={{ height: 0 }} animate={{ height: `${Math.max(3, (d.sec / max) * 100)}%` }} transition={{ ...spring, delay: 0.3 + i * 0.05 }} className={d.sec ? 'on' : ''} />
              <span>{d.label}</span>
            </div>
          ))}
        </div>
      </Rise>
      <Plans books={books} onOpen={onOpen} />
      <h3>Finished books</h3>
      {finished.length ? <div className="done-list">{finished.map(b => <div key={b.id} className="row"><b>{b.title}</b><span className="muted">{b.author}{b.finishedAt ? ` · ${new Date(b.finishedAt).toLocaleDateString()}` : ''}</span></div>)}</div> : <p className="muted">Books you reach the end of appear here.</p>}
    </section>
  )
}

/* ---------------- Per-book panel: Summary / Insights / Mind Map ---------------- */
const mdExport = (b, list) => {
  const t = `# ${b.title}\n${b.author}\n\nProgress: ${Math.round(b.progress * 100)}%  ·  Time read: ${fmtDur(b.readSec || 0)}\n\n## Highlights & notes\n\n` +
    list.map(a => `> ${a.text}\n\n*${b.title} — ${b.author || 'Unknown'}${a.chapter ? ' · ' + a.chapter : ''}${a.pg ? ' · p. ' + a.pg : ''}*\n${a.note ? `\n**Note:** ${a.note}\n` : ''}`).join('\n')
  const u = URL.createObjectURL(new Blob([t], { type: 'text/markdown' }))
  Object.assign(document.createElement('a'), { href: u, download: `${b.title.replace(/[^\w ]+/g, '').trim() || 'book'}.md` }).click()
  setTimeout(() => URL.revokeObjectURL(u), 1000)
}

export const paceOf = b => (b.readSec > 120 && b.readFrac > 0.002 ? b.readFrac / b.readSec : 0)

function Summary({ book, list }) {
  return (<>
    <div className="facts">
      <div><b>{Math.round(book.progress * 100)}%</b><span>read</span></div>
      <div><b>{fmtDur(book.readSec || 0)}</b><span>time spent</span></div>
      <div><b>{list.filter(a => !a.note).length}</b><span>highlights</span></div>
      <div><b>{list.filter(a => a.note).length}</b><span>notes</span></div>
    </div>
    <div className="sum-head"><h3>Your highlights</h3>{list.length > 0 && <button className="chip" onClick={() => mdExport(book, list)}><Download size={14} /> Export .md</button>}</div>
    <div className="ann-list">
      {list.map(a => <div key={a.cfi} className="ann"><span>“{a.text}”</span>{a.note && <span className="n">{a.note}</span>}</div>)}
      {!list.length && <p className="muted">No highlights yet — select text while reading and they collect here.</p>}
    </div>
  </>)
}

function Insights({ book, stats }) {
  const pace = paceOf(book)
  const left = pace ? ((1 - book.progress) / pace) : 0
  const days = lastDays(stats.days, 7), total = days.reduce((a, d) => a + d.sec, 0)
  const best = [...days].sort((a, b) => b.sec - a.sec)[0]
  const rows = [
    ['Reading pace', pace ? `${(pace * 3600 * 100).toFixed(1)}% of the book per hour` : 'Read a few more minutes to measure it'],
    ['Estimated time left', pace ? fmtDur(left) : '—'],
    ['Time on this book', fmtDur(book.readSec || 0)],
    ['This week (all books)', fmtDur(total)],
    ['Best day this week', best?.sec ? `${best.label} · ${fmtDur(best.sec)}` : '—'],
    ['Daily streak', `${streakOf(stats.days)} days`],
  ]
  return <div className="insight">{rows.map(([k, v], i) => <Rise key={k} i={i} className="ins-row"><span>{k}</span><b>{v}</b></Rise>)}<p className="muted">Computed from your own reading sessions on this device. No AI service involved.</p></div>
}

export function MindMap({ book, onGo }) {
  const toc = book.toc || []
  const rows = useMemo(() => {
    let y = 0; const nodes = [], links = []
    const walk = (items, depth, parent) => items.forEach(t => {
      if (depth > 2 || nodes.length > 70) return
      const leaf = !(t.sub?.length && depth < 2)
      const n = { t, depth, parent }; nodes.push(n)
      if (leaf) { n.y = y++; } else { const s = nodes.length; walk(t.sub, depth + 1, n); const kids = nodes.slice(s).filter(k => k.parent === n); n.y = kids.length ? (kids[0].y + kids[kids.length - 1].y) / 2 : y++ }
      if (parent) links.push([parent, n])
    })
    walk(toc, 1, null)
    return { nodes, links, h: Math.max(1, y) }
  }, [toc])
  if (!toc.length) return <p className="muted">This book has no table of contents to map. Open it once so Litera can read its structure.</p>
  const X = [0, 190, 430, 690], RH = 46, H = rows.h * RH + 30
  const cy = H / 2
  return (
    <div className="mm-wrap"><svg className="mm" width="940" height={H}>
      <g stroke="rgba(160,190,255,.35)" fill="none" strokeWidth="1.5">
        {rows.nodes.filter(n => n.depth === 1).map((n, i) => <motion.path key={'r' + i} initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ delay: i * 0.02, duration: 0.6 }} d={`M${X[0] + 150} ${cy} C${X[1] - 30} ${cy} ${X[1] - 40} ${n.y * RH + 30} ${X[1]} ${n.y * RH + 30}`} />)}
        {rows.links.map(([a, b], i) => <motion.path key={i} initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ delay: 0.3 + i * 0.02, duration: 0.5 }} d={`M${X[a.depth] + 190} ${a.y * RH + 30} C${X[b.depth] - 20} ${a.y * RH + 30} ${X[b.depth] - 30} ${b.y * RH + 30} ${X[b.depth]} ${b.y * RH + 30}`} />)}
      </g>
      <foreignObject x="0" y={cy - 24} width="150" height="48"><div className="mm-root">{book.title}</div></foreignObject>
      {rows.nodes.map((n, i) => (
        <foreignObject key={i} x={X[n.depth]} y={n.y * RH + 30 - 17} width="190" height="34">
          <motion.button initial={{ opacity: 0, scale: 0.85 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: 0.1 + i * 0.015 }} whileHover={{ scale: 1.05 }} className={`mm-node d${n.depth}`} onClick={() => onGo(n.t.href)} title={n.t.label}>{n.t.label}</motion.button>
        </foreignObject>
      ))}
    </svg></div>
  )
}

export function BookPanel({ book, mode, list, stats, onClose, onGo }) {
  const title = { summary: 'Summary', insights: 'Reading insights', map: 'Mind map' }[mode]
  return (
    <motion.div className="scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
      <motion.div className={`panel glass ${mode === 'map' ? 'wide' : ''}`} initial={{ y: 40, scale: 0.97 }} animate={{ y: 0, scale: 1 }} exit={{ y: 30, opacity: 0 }} transition={spring} onClick={e => e.stopPropagation()}>
        <div className="panel-h"><div><small>{title}</small><h2>{book.title}</h2><span className="muted">{book.author}</span></div><button className="icon-btn" onClick={onClose} aria-label="Close"><X size={18} /></button></div>
        <div className="panel-b">
          {mode === 'summary' && <Summary book={book} list={list} />}
          {mode === 'insights' && <Insights book={book} stats={stats} />}
          {mode === 'map' && <MindMap book={book} onGo={onGo} />}
        </div>
      </motion.div>
    </motion.div>
  )
}

export function MapView({ books, onGo }) {
  const withToc = books.filter(b => b.toc?.length)
  const [id, setId] = useState('')
  const b = withToc.find(x => x.id === id) || withToc.sort((a, c) => c.lastOpened - a.lastOpened)[0]
  if (!b) return <section className="lib glass-inner empty"><h2>Mind Map</h2><p>Open any book once — Litera reads its chapter structure and draws it here.</p></section>
  return (
    <section className="lib glass-inner pad">
      <div className="sum-head"><h2>Mind Map</h2>
        <label className="chip sort">Book <select value={b.id} onChange={e => setId(e.target.value)}>{withToc.map(x => <option key={x.id} value={x.id}>{x.title}</option>)}</select></label></div>
      <MindMap book={b} onGo={h => onGo(b, h)} />
    </section>
  )
}

/* ---------------- Collections ---------------- */
export function Collections({ books, cols, setCols, onOpen }) {
  const [name, setName] = useState('')
  const topics = useMemo(() => groupByTopic(books), [books])
  const add = () => { if (!name.trim()) return; setCols([...cols, { id: Math.random().toString(36).slice(2, 8), name: name.trim(), ids: [] }]); setName('') }
  return (
    <section className="lib glass-inner pad">
      <div className="sum-head"><h2>Collections</h2>
        <form className="newcol" onSubmit={e => { e.preventDefault(); add() }}><input placeholder="New collection…" value={name} onChange={e => setName(e.target.value)} /><button className="chip"><Plus size={14} /> Create</button></form></div>
      {!cols.length && <p className="muted">Create a collection, then right-click any book on the shelf and choose “Add to collection”.</p>}
      <div className="sum-head"><h3>Auto topics <small className="muted">built from your books' titles, tags and folders</small></h3></div>
      <div className="cols">
        {topics.map(([t, bs], i) => (
          <Rise key={t} i={i} className="col-card glass-inner">
            <div className="sum-head"><h3>{t} <small className="muted">{bs.length}</small></h3>{t !== UNCAT && <button className="chip" onClick={() => setCols([...cols, { id: Math.random().toString(36).slice(2, 8), name: t, ids: bs.map(b => b.id) }])}><Plus size={14} /> Save</button>}</div>
            {bs.slice(0, 30).map(b => <button key={b.id} className="row link-row" onClick={() => onOpen(b)}>{b.title}<span className="muted">{Math.round(b.progress * 100)}%</span></button>)}
            {bs.length > 30 && <p className="muted">+{bs.length - 30} more</p>}
          </Rise>
        ))}
      </div>
      <div className="sum-head"><h3>My collections</h3></div>
      <div className="cols">
        {cols.map((c, i) => {
          const bs = c.ids.map(id => books.find(b => b.id === id)).filter(Boolean)
          return (
            <Rise key={c.id} i={i} className="col-card glass-inner">
              <div className="sum-head"><h3>{c.name} <small className="muted">{bs.length}</small></h3><button className="icon-btn sm" onClick={() => setCols(cols.filter(x => x.id !== c.id))} aria-label="Delete collection"><Trash2 size={15} /></button></div>
              {bs.length ? bs.map(b => <button key={b.id} className="row link-row" onClick={() => onOpen(b)}>{b.title}<span className="muted">{Math.round(b.progress * 100)}%</span></button>) : <p className="muted">Empty</p>}
            </Rise>
          )
        })}
      </div>
    </section>
  )
}

/* ---------------- Discover (Open Library) ---------------- */
const SUBJECTS = ['science fiction', 'philosophy', 'history', 'psychology', 'technology', 'fantasy', 'biography', 'mathematics']
const OL = 'https://openlibrary.org'
const norm = s => (s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

export function Discover({ books, initialQ }) {
  const [q, setQ] = useState(initialQ || '')
  const [subject, setSubject] = useState('science fiction')
  const [items, setItems] = useState([]), [state, setState] = useState('loading')
  const [wish, setWish] = useState([])
  useEffect(() => { get('wishlist').then(w => setWish(w || [])) }, [])
  useEffect(() => {
    const ac = new AbortController(), t = setTimeout(async () => {
      setState('loading')
      try {
        const r = q.trim()
          ? await (await fetch(`${OL}/search.json?q=${encodeURIComponent(q)}&limit=24&fields=key,title,author_name,first_publish_year,cover_i`, { signal: ac.signal })).json()
          : await (await fetch(`${OL}/subjects/${subject.replace(/ /g, '_')}.json?limit=24`, { signal: ac.signal })).json()
        const list = (q.trim() ? r.docs : r.works) || []
        setItems(list.map(d => ({ key: d.key, title: d.title, author: (d.author_name || d.authors?.map(a => a.name) || []).join(', '), year: d.first_publish_year || '', cover: d.cover_i || d.cover_id })))
        setState('ok')
      } catch (e) { if (e.name !== 'AbortError') setState('err') }
    }, q ? 350 : 0)
    return () => { clearTimeout(t); ac.abort() }
  }, [q, subject])
  const have = useMemo(() => new Set(books.map(b => norm(b.title))), [books])
  const toggle = it => { const n = wish.some(w => w.key === it.key) ? wish.filter(w => w.key !== it.key) : [it, ...wish]; setWish(n); set('wishlist', n) }
  return (
    <section className="lib glass-inner pad">
      <div className="sum-head"><h2>Discover</h2><label className="field-inline"><Search size={16} /><input placeholder="Search Open Library…" value={q} onChange={e => setQ(e.target.value)} /></label></div>
      {!q && <div className="subjects">{SUBJECTS.map(s => <button key={s} className={`chip ${s === subject ? 'sel' : ''}`} onClick={() => setSubject(s)}>{s}</button>)}</div>}
      {state === 'err' && <p className="muted">Couldn’t reach Open Library. Check your connection — the rest of Litera works offline.</p>}
      {state === 'loading' && <p className="muted">Loading…</p>}
      <div className="disc">
        {items.map((it, i) => {
          const w = wish.some(x => x.key === it.key), owned = have.has(norm(it.title))
          return (
            <Rise key={it.key} i={Math.min(i, 12) * 0.4} className="dcard">
              <a className="dcover" href={OL + it.key} target="_blank" rel="noreferrer">{it.cover ? <img loading="lazy" src={`https://covers.openlibrary.org/b/id/${it.cover}-M.jpg`} alt={it.title} onError={e => e.currentTarget.remove()} /> : <span>{it.title}</span>}</a>
              <b title={it.title}>{it.title}</b><small>{it.author}{it.year ? ` · ${it.year}` : ''}</small>
              {owned ? <span className="own">In your library</span> : <button className={`chip sm ${w ? 'sel' : ''}`} onClick={() => toggle(it)}><Heart size={13} fill={w ? 'currentColor' : 'none'} /> {w ? 'On wishlist' : 'Wishlist'}</button>}
            </Rise>
          )
        })}
      </div>
      {wish.length > 0 && !q && <><h3>Your wishlist</h3><div className="done-list">{wish.map(w => <div key={w.key} className="row"><b>{w.title}</b><span className="muted">{w.author}</span></div>)}</div></>}
    </section>
  )
}

/* ---------------- Dictionary (dictionaryapi.dev) ---------------- */
export function Dictionary() {
  const [w, setW] = useState(''), [res, setRes] = useState(null), [err, setErr] = useState(''), [saved, setSaved] = useState([])
  useEffect(() => { get('words').then(x => setSaved(x || [])) }, [])
  const look = async word => {
    word = word.trim(); if (!word) return
    setErr(''); setRes(null)
    try {
      const r = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`)
      if (!r.ok) return setErr(`No definition found for “${word}”.`)
      setRes((await r.json())[0])
    } catch { setErr('Couldn’t reach the dictionary. Check your connection.') }
  }
  const audio = res?.phonetics?.find(p => p.audio)?.audio
  const say = () => { if (audio) new Audio(audio).play(); else speechSynthesis.speak(new SpeechSynthesisUtterance(res.word)) }
  const keep = () => { const n = saved.includes(res.word) ? saved.filter(x => x !== res.word) : [res.word, ...saved]; setSaved(n); set('words', n) }
  return (
    <section className="lib glass-inner pad">
      <div className="sum-head"><h2>Dictionary</h2></div>
      <form className="field-inline wide" onSubmit={e => { e.preventDefault(); look(w) }}><Search size={16} /><input placeholder="Look up a word…" value={w} onChange={e => setW(e.target.value)} autoFocus /></form>
      {err && <p className="muted">{err}</p>}
      {res && (
        <Rise className="entry">
          <div className="entry-h"><h1>{res.word}</h1><span className="muted">{res.phonetic || res.phonetics?.find(p => p.text)?.text}</span>
            <button className="icon-btn sm" onClick={say} aria-label="Pronounce"><Volume2 size={16} /></button>
            <button className={`chip sm ${saved.includes(res.word) ? 'sel' : ''}`} onClick={keep}><BookMarked size={13} /> {saved.includes(res.word) ? 'Saved' : 'Save word'}</button></div>
          {res.meanings.map((m, i) => (
            <div key={i} className="mean"><em>{m.partOfSpeech}</em>
              <ol>{m.definitions.slice(0, 3).map((d, j) => <li key={j}>{d.definition}{d.example && <span className="n"> “{d.example}”</span>}</li>)}</ol></div>
          ))}
        </Rise>
      )}
      {saved.length > 0 && <><h3>Saved words</h3><div className="subjects">{saved.map(s => <button key={s} className="chip" onClick={() => { setW(s); look(s) }}>{s}</button>)}</div></>}
    </section>
  )
}
