import { useEffect, useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { get, set } from 'idb-keyval'
import { Target, Plus, Check, X, Trash2, BookOpen, ArrowUpToLine, Bell, BellRing, CalendarDays, Search, Minus, WifiOff, Send } from 'lucide-react'
import { getMonthGoals, getPlans, getRemind, saveMonthGoals, savePlans, saveRemind } from '../lib/library.js'
import { checkWeeklyReport, enableReminders, reminderStatus } from '../lib/reminders.js'

const R = () => window.LiteraReport
const OL = 'https://openlibrary.org'
const spring = { type: 'spring', stiffness: 260, damping: 28 }
const TOPICS = ['Leadership', 'Marriage', 'Communication', 'Finance', 'Faith', 'Parenting', 'Productivity', 'Mindset', 'Health', 'Relationships']
const uid = () => Math.random().toString(36).slice(2, 9)
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const mLabel = k => new Date(k + '-15').toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
const addMonths = n => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + n); return R().monthKey(d) }

async function fetchTopic(topic) {
  const slug = topic.trim().toLowerCase().replace(/\s+/g, '_'), ck = 'olcache:' + slug
  try {
    const j = await (await fetch(`${OL}/subjects/${encodeURIComponent(slug)}.json?limit=30`)).json()
    let list = (j.works || []).map(w => ({ key: w.key, title: w.title, author: (w.authors || []).map(a => a.name).join(', '), year: w.first_publish_year, cover: w.cover_id }))
    if (list.length < 10) {
      const j2 = await (await fetch(`${OL}/search.json?q=${encodeURIComponent(topic)}&limit=30&fields=key,title,author_name,first_publish_year,cover_i`)).json()
      const seen = new Set(list.map(x => R().norm(x.title)))
      for (const d of j2.docs || []) if (!seen.has(R().norm(d.title))) list.push({ key: d.key, title: d.title, author: (d.author_name || []).join(', '), year: d.first_publish_year, cover: d.cover_i })
    }
    set(ck, list); return { list, offline: false }
  } catch { return { list: (await get(ck)) || [], offline: true } }
}

/* ---------- picker: "these are the books I'll read on <topic>, in this order" ---------- */
function Picker({ topic, books, existing = [], onDone, onClose }) {
  const [state, setState] = useState({ list: [], offline: false, loading: true })
  const [sel, setSel] = useState([])                       // ordered keys
  const [q, setQ] = useState('')
  const [manual, setManual] = useState({ title: '', author: '' })
  const [extra, setExtra] = useState([])
  const have = new Set(existing.map(p => R().norm(p.title)))
  useEffect(() => { let on = true; fetchTopic(topic).then(r => on && setState({ ...r, loading: false })); return () => { on = false } }, [topic])
  const words = topic.toLowerCase().split(/\s+/).filter(w => w.length > 2)
  const mine = books.filter(b => words.some(w => `${b.title} ${b.author}`.toLowerCase().includes(w))).map(b => ({ key: 'lib:' + b.id, title: b.title, author: b.author, lib: true, cover: b.cover }))
  const all = useMemo(() => {
    const seen = new Set(); const out = []
    for (const x of [...extra, ...mine, ...state.list]) { const n = R().norm(x.title); if (seen.has(n) || have.has(n)) continue; seen.add(n); out.push({ ...x, key: x.key || n }) }
    const s = q.trim().toLowerCase()
    return s ? out.filter(x => `${x.title} ${x.author}`.toLowerCase().includes(s)) : out
  }, [state, books, q, extra])
  const toggle = k => setSel(s => (s.includes(k) ? s.filter(x => x !== k) : [...s, k]))
  const confirm = () => onDone(sel.map(k => { const x = [...extra, ...mine, ...state.list].find(y => (y.key || R().norm(y.title)) === k); return { id: uid(), title: x.title, author: x.author || '', cover: x.lib ? '' : x.cover ? `https://covers.openlibrary.org/b/id/${x.cover}-S.jpg` : '' } }))
  const addManual = () => { if (!manual.title.trim()) return; const x = { key: 'm:' + uid(), title: manual.title.trim(), author: manual.author.trim() }; setExtra(e => [x, ...e]); setSel(s => [...s, x.key]); setManual({ title: '', author: '' }) }
  return (
    <motion.div className="scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
      <motion.div className="panel glass picker" initial={{ y: 40, scale: 0.97 }} animate={{ y: 0, scale: 1 }} exit={{ y: 30, opacity: 0 }} transition={spring} onClick={e => e.stopPropagation()}>
        <div className="panel-h"><div><small>Books on</small><h2>{topic}</h2><span className="muted">Tick the ones you’ll read — the order you tick is the order you’ll read them.</span></div><button className="icon-btn" onClick={onClose} aria-label="Close"><X size={18} /></button></div>
        <label className="field-inline"><Search size={15} /><input placeholder="Filter these books…" value={q} onChange={e => setQ(e.target.value)} /></label>
        {state.offline && <p className="muted pk-off"><WifiOff size={14} /> Offline — showing {state.list.length ? 'the last suggestions saved for this topic' : 'your library only'}. You can still add books by hand below.</p>}
        <div className="pk-list">
          {state.loading && <p className="muted">Finding books on {topic.toLowerCase()}…</p>}
          {all.map(x => {
            const i = sel.indexOf(x.key)
            return (
              <button key={x.key} className={`pk-row ${i >= 0 ? 'on' : ''}`} onClick={() => toggle(x.key)}>
                <span className="pk-badge">{i >= 0 ? i + 1 : ''}</span>
                <span className="pk-cov">{(x.lib ? x.cover : x.cover && `https://covers.openlibrary.org/b/id/${x.cover}-S.jpg`) ? <img loading="lazy" src={x.lib ? x.cover : `https://covers.openlibrary.org/b/id/${x.cover}-S.jpg`} alt="" onError={e => e.currentTarget.remove()} /> : null}</span>
                <span className="pk-t"><b>{x.title}</b><small>{x.author}{x.year ? ` · ${x.year}` : ''}</small></span>
                {(x.lib || R().findBook(books, x)) && <em className="own">In your library</em>}
              </button>
            )
          })}
          {!state.loading && !all.length && <p className="muted">Nothing to show yet — add a book by hand below.</p>}
        </div>
        <form className="pk-manual" onSubmit={e => { e.preventDefault(); addManual() }}>
          <input placeholder="Add by hand: title" value={manual.title} onChange={e => setManual({ ...manual, title: e.target.value })} />
          <input placeholder="Author" value={manual.author} onChange={e => setManual({ ...manual, author: e.target.value })} />
          <button className="chip"><Plus size={14} /> Add</button>
        </form>
        <div className="pk-foot"><span className="muted">{sel.length} selected</span><button className="cta" onClick={confirm} disabled={!sel.length}><Check size={16} /> {existing.length ? 'Add to plan' : 'Start with these'}</button></div>
      </motion.div>
    </motion.div>
  )
}

/* ---------- new plan ---------- */
function NewPlan({ books, onCreate, onClose }) {
  const [topic, setTopic] = useState(''), [target, setTarget] = useState(5), [due, setDue] = useState('')
  const [step, setStep] = useState(1)
  if (step === 2) return <Picker topic={topic.trim()} books={books} onClose={onClose} onDone={picks => onCreate({ id: uid(), topic: topic.trim(), target: Math.max(target, picks.length), due, picks, created: Date.now() })} />
  return (
    <motion.div className="scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
      <motion.div className="panel glass" initial={{ y: 40, scale: 0.97 }} animate={{ y: 0, scale: 1 }} exit={{ y: 30, opacity: 0 }} transition={spring} onClick={e => e.stopPropagation()}>
        <div className="panel-h"><div><small>New reading plan</small><h2>What do you want to read about?</h2></div><button className="icon-btn" onClick={onClose} aria-label="Close"><X size={18} /></button></div>
        <div className="panel-b">
          <input className="big-in" autoFocus placeholder="e.g. Leadership, Marriage, Communication…" value={topic} onChange={e => setTopic(e.target.value)} onKeyDown={e => e.key === 'Enter' && topic.trim() && setStep(2)} />
          <div className="subjects">{TOPICS.map(t => <button key={t} className={`chip ${topic === t ? 'sel' : ''}`} onClick={() => setTopic(t)}>{t}</button>)}</div>
          <div className="plan-fields">
            <label className="field">How many books?<input type="number" min="1" max="100" value={target} onChange={e => setTarget(Math.max(1, +e.target.value || 1))} /></label>
            <label className="field">Finish by (optional)<input type="date" value={due} onChange={e => setDue(e.target.value)} /></label>
          </div>
        </div>
        <div className="pk-foot"><span className="muted">Next: pick which books to start with.</span><button className="cta" disabled={!topic.trim()} onClick={() => setStep(2)}>Find books</button></div>
      </motion.div>
    </motion.div>
  )
}

/* ---------- a plan card = a tiny board: Reading now / Up next / Done ---------- */
function PlanCard({ plan, books, onChange, onDelete, onOpen, onAdd }) {
  const pr = R().planProgress(plan, books)
  const lanes = [['reading', 'Reading now'], ['queued', 'Up next'], ['done', 'Done']]
  const patch = f => onChange({ ...plan, ...f })
  const first = pr.items.find(i => i.status === 'queued')
  return (
    <motion.div layout className="plan glass-inner" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={spring}>
      <div className="plan-h">
        <div><h3>{plan.topic}</h3><span className="muted">{pr.done} of {pr.target} books{plan.due ? ` · ${pr.left < 0 ? `${-pr.left} days overdue` : pr.left === 0 ? 'due today' : `${pr.left} days left`}` : ''}</span></div>
        <div className="plan-act">
          <button className="chip sm" onClick={onAdd}><Plus size={13} /> Add books</button>
          <button className="icon-btn sm" onClick={onDelete} aria-label="Delete plan"><Trash2 size={15} /></button>
        </div>
      </div>
      <div className="pbar"><motion.i initial={{ width: 0 }} animate={{ width: `${pr.pct * 100}%` }} transition={{ ...spring, delay: 0.1 }} /></div>
      {!pr.items.length && <p className="muted">No books chosen yet — “Add books” suggests some on {plan.topic.toLowerCase()}.</p>}
      {lanes.map(([k, label]) => {
        const rows = pr.items.filter(i => i.status === k); if (!rows.length) return null
        return (
          <div key={k} className="lane"><small>{label} <b>{rows.length}</b></small>
            <AnimatePresence initial={false}>{rows.map(({ pick, book }) => (
              <motion.div layout key={pick.id} className={`prow ${k}`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, x: 20 }} transition={spring}>
                <span className="pk-cov sm">{(book?.cover || pick.cover) && <img src={book?.cover || pick.cover} alt="" onError={e => e.currentTarget.remove()} />}</span>
                <span className="pk-t"><b>{pick.title}</b><small>{pick.author}{!book && k !== 'done' ? ' · not in your library yet' : ''}</small>{book && k !== 'done' && <i className="mini"><i style={{ width: `${Math.round(book.progress * 100)}%` }} /></i>}</span>
                {k === 'queued' && pick.id !== first?.pick.id && <button className="icon-btn sm" title="Read this first" aria-label="Read this first" onClick={() => patch({ picks: [...plan.picks.filter(p => p.id !== pick.id).slice(0, plan.picks.indexOf(first.pick)), pick, ...plan.picks.filter(p => p.id !== pick.id).slice(plan.picks.indexOf(first.pick))] })}><ArrowUpToLine size={14} /></button>}
                {k === 'queued' && pick.id === first?.pick.id && <em className="own">Read first</em>}
                {book && k !== 'done' && <button className="icon-btn sm" title="Open" aria-label="Open" onClick={() => onOpen(book)}><BookOpen size={14} /></button>}
                {!book || !R().isDone(book) ? <button className={`icon-btn sm ${pick.done ? 'on' : ''}`} title={pick.done ? 'Mark as not done' : 'Mark as done'} aria-label="Toggle done" onClick={() => patch({ picks: plan.picks.map(p => (p.id === pick.id ? { ...p, done: !p.done } : p)) })}><Check size={14} /></button> : null}
                <button className="icon-btn sm" title="Remove" aria-label="Remove" onClick={() => patch({ picks: plan.picks.filter(p => p.id !== pick.id) })}><X size={14} /></button>
              </motion.div>))}</AnimatePresence>
          </div>
        )
      })}
    </motion.div>
  )
}

/* ---------- monthly goals ---------- */
function Months({ books, goals, setGoals }) {
  const keys = [0, 1, 2].map(addMonths)
  return (
    <div className="months">
      {keys.map((k, i) => {
        const m = R().monthProgress(books, goals, k), pct = m.goal ? Math.min(1, m.done / m.goal) : 0
        return (
          <div key={k} className={`month glass-inner ${i === 0 ? 'now' : ''}`}>
            <small><CalendarDays size={13} /> {mLabel(k)}{i === 0 ? ' · this month' : ''}</small>
            <div className="m-row"><b>{m.goal ? `${m.done} / ${m.goal}` : '—'}</b><span className="muted">books</span>
              <div className="stepper"><button onClick={() => setGoals({ ...goals, [k]: Math.max(0, (goals[k] || 0) - 1) })} aria-label="Fewer"><Minus size={13} /></button><button onClick={() => setGoals({ ...goals, [k]: (goals[k] || 0) + 1 })} aria-label="More"><Plus size={13} /></button></div></div>
            <div className="pbar"><motion.i animate={{ width: `${pct * 100}%` }} transition={spring} /></div>
            {!m.goal && <span className="muted">Set how many books you’ll finish.</span>}
          </div>
        )
      })}
    </div>
  )
}

/* ---------- weekly report settings ---------- */
function Reminders() {
  const [r, setR] = useState(null), [st, setSt] = useState({ perm: 'default', background: false }), [msg, setMsg] = useState('')
  useEffect(() => { getRemind().then(setR); reminderStatus().then(setSt) }, [])
  if (!r) return null
  const upd = async patch => { const n = { ...r, ...patch }; setR(n); await saveRemind(n) }
  const turnOn = async () => { const s = await enableReminders(); setSt({ perm: s.perm, background: s.background }); await upd({ on: true }) }
  const test = async () => { const sent = await checkWeeklyReport(true); setMsg(sent ? 'Test report sent — check the bell and Windows notifications.' : '') }
  const hours = Array.from({ length: 24 }, (_, h) => h)
  return (
    <div className="remind glass-inner">
      <div className="rm-h">{r.on ? <BellRing size={18} /> : <Bell size={18} />}<div><b>Weekly report</b><span className="muted">Progress on every plan and monthly goal — stored on this PC, no internet needed.</span></div>
        <button className={`switch ${r.on ? 'on' : ''}`} role="switch" aria-checked={r.on} aria-label="Weekly report" onClick={() => (r.on ? upd({ on: false }) : turnOn())}><i /></button></div>
      {r.on && (<>
        <div className="rm-row"><span>Send every</span>
          <select value={r.day} onChange={e => upd({ day: +e.target.value })}>{DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}</select>
          <span>at</span>
          <select value={r.hour} onChange={e => upd({ hour: +e.target.value })}>{hours.map(h => <option key={h} value={h}>{String(h).padStart(2, '0')}:00</option>)}</select>
          <button className="chip sm" onClick={test}><Send size={13} /> Send a test</button></div>
        <ul className="rm-notes">
          <li>In Litera: appears in the bell ({r.last ? `last sent ${new Date(r.last).toLocaleString()}` : 'not sent yet'}).</li>
          <li>{st.perm === 'granted' ? 'Windows notifications are allowed.' : st.perm === 'denied' ? 'Windows notifications are blocked — allow them in the browser’s site settings.' : <>Windows notifications need your permission. <button className="link" onClick={turnOn}>Allow them</button></>}</li>
          <li>{st.background ? 'Background delivery is on: the report arrives even when Litera is closed.' : 'To get it while Litera is closed, install it as an app and turn on “Start app on sign-in” (edge://apps or chrome://apps). A missed report appears the next time Litera opens.'}</li>
        </ul>
        {msg && <p className="own">{msg}</p>}
      </>)}
    </div>
  )
}

/* ---------- the section shown on the Profile page ---------- */
export default function Plans({ books, onOpen }) {
  const [plans, setPlans] = useState(null), [goals, setGoalsState] = useState({})
  const [creating, setCreating] = useState(false), [adding, setAdding] = useState(null)
  useEffect(() => { getPlans().then(setPlans); getMonthGoals().then(setGoalsState) }, [])
  if (!plans) return null
  const save = p => { setPlans(p); savePlans(p) }
  const setGoals = g => { setGoalsState(g); saveMonthGoals(g) }
  return (
    <div className="plans">
      <div className="sum-head"><h3><Target size={18} /> Monthly goals</h3></div>
      <Months books={books} goals={goals} setGoals={setGoals} />
      <div className="sum-head"><h3><Target size={18} /> Reading plans</h3><button className="chip" onClick={() => setCreating(true)}><Plus size={14} /> New plan</button></div>
      {!plans.length && <p className="muted">Plan what you’ll read: pick a topic like leadership or marriage, choose the books to start with, and Litera tracks how far you’ve got.</p>}
      <div className="plan-grid">
        <AnimatePresence>{plans.map(p => <PlanCard key={p.id} plan={p} books={books} onOpen={onOpen} onAdd={() => setAdding(p)} onChange={n => save(plans.map(x => (x.id === n.id ? n : x)))} onDelete={() => save(plans.filter(x => x.id !== p.id))} />)}</AnimatePresence>
      </div>
      <Reminders />
      <AnimatePresence>{creating && <NewPlan key="new" books={books} onClose={() => setCreating(false)} onCreate={p => { save([p, ...plans]); setCreating(false) }} />}</AnimatePresence>
      <AnimatePresence>{adding && <Picker key="add" topic={adding.topic} books={books} existing={adding.picks} onClose={() => setAdding(null)} onDone={picks => { save(plans.map(x => (x.id === adding.id ? { ...x, picks: [...x.picks, ...picks], target: Math.max(x.target, x.picks.length + picks.length) } : x))); setAdding(null) }} />}</AnimatePresence>
    </div>
  )
}
