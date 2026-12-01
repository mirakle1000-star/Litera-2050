import { useEffect, useMemo, useRef, useState } from 'react'
import { Asterisk, Fingerprint, Compass, PawPrint, Waves, Coins, Sparkles, Sun, Leaf, Moon, Eye, Lightbulb, Check } from 'lucide-react'

const ICONS = [Asterisk, Fingerprint, Compass, PawPrint, Waves, Coins, Sparkles, Sun, Leaf, Moon, Eye, Lightbulb]
const hash = s => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7)
const hsl = (c, dl = 0) => `hsl(${c.h} ${c.s}% ${Math.max(4, Math.min(97, c.l + dl))}%)`
const PLANK = 18, GAP = 10, PAD = 14
const done = b => !!b.finishedAt || b.progress >= 0.98

/** Bookcase: rows of books on planks. Only the rows near the viewport are in the DOM, so 1000+ books stay smooth. */
export default function Shelf({ books, view = 'spines', onOpen, onMenu }) {
  const box = useRef(null)
  const [size, setSize] = useState({ w: 900, h: 480 })
  const [top, setTop] = useState(0)
  useEffect(() => {
    const el = box.current; if (!el) return
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el); setSize({ w: el.clientWidth, h: el.clientHeight })
    return () => ro.disconnect()
  }, [])
  useEffect(() => { if (box.current) box.current.scrollTop = 0 }, [view])

  const big = books.length <= 14 && view === 'spines'                 // a handful of books: large spines like the mockup
  const rowH = view === 'covers' ? 214 : big ? Math.max(260, Math.min(size.h - PLANK - 8, 440)) : 250
  const inner = Math.max(200, size.w - PAD * 2)

  const rows = useMemo(() => {
    const out = []
    if (view === 'covers') {
      const cw = 118, cols = Math.max(1, Math.floor((inner + GAP) / (cw + GAP)))
      for (let i = 0; i < books.length; i += cols) out.push(books.slice(i, i + cols).map(b => ({ b })))
      return out
    }
    let row = [], used = 0
    for (const b of books) {
      const H = hash(b.id)
      const w = big ? 78 + ((H >> 3) % 16) : 40 + ((H >> 3) % 14)
      const h = big ? 84 + (H % 16) : 74 + (H % 24)                    // % of row height
      if (row.length && used + w + GAP > inner) { out.push(row); row = []; used = 0 }
      row.push({ b, w, h, H }); used += w + GAP
    }
    if (row.length) out.push(row)
    return out
  }, [books, view, inner, big])

  const step = rowH + PLANK
  const total = rows.length * step
  const first = Math.max(0, Math.floor(top / step) - 2), last = Math.min(rows.length, Math.ceil((top + size.h) / step) + 2)
  // few books: sit the single shelf at the bottom of the panel, as in the mockup
  const offset = total < size.h ? size.h - total : 0

  return (
    <div className="shelf">
      <div className="case" ref={box} onScroll={e => setTop(e.currentTarget.scrollTop)}>
        <div style={{ height: total, position: 'relative', marginTop: offset }}>
          {rows.slice(first, last).map((row, k) => {
            const r = first + k
            return (
              <div key={r} className={`brow ${view}`} style={{ top: r * step, height: step, padding: `0 ${PAD}px` }}>
                <div className="bbooks" style={{ height: rowH }}>
                  {row.map(({ b, w, h, H }, i) => view === 'covers'
                    ? <Cover key={b.id} b={b} i={i} onOpen={onOpen} onMenu={onMenu} />
                    : <Spine key={b.id} b={b} w={w} h={h} H={H} i={i} rowH={rowH} big={big} onOpen={onOpen} onMenu={onMenu} />)}
                </div>
                <div className="plank" />
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

function Spine({ b, w, h, H, i, rowH, big, onOpen, onMenu }) {
  const Icon = ICONS[H % ICONS.length]
  const p = b.palette?.main ? b.palette : null
  const st = { '--hue': b.hue, width: w, height: Math.round((rowH * h) / 100), animationDelay: `${Math.min(i, 12) * 25}ms` }
  if (p) {
    st['--c1'] = hsl(p.main, p.main.l > 85 ? 2 : 9); st['--c2'] = hsl(p.main); st['--c3'] = hsl(p.main, -13); st['--ink'] = p.ink
    if (p.accent) st['--a'] = hsl(p.accent)
  }
  const art = !!b.cover
  if (art) { st.backgroundImage = `url(${b.cover})`; st['--scrim'] = p?.ink === '#15151b' ? 'rgba(255,255,255,.62)' : 'rgba(0,0,0,.52)'; if (!p) st['--ink'] = '#fff' }
  return (
    <button className={`sp ${p ? 'colored' : ''} ${p?.accent && !art ? 'accent' : ''} ${art ? 'art' : ''} ${big ? 'big' : ''}`} style={st} onClick={() => onOpen(b)} onContextMenu={e => onMenu?.(b, e)} title={`${b.title}${b.author ? ' — ' + b.author : ''}`}>
      <span className="sp-title">{b.title}</span>
      <span className="sp-meta">
        {big && <><em>{b.author.split(',')[0]}</em><small>{b.year}</small></>}
        <Icon size={big ? 18 : 14} strokeWidth={1.5} />
      </span>
      {b.progress > 0 && <i className="sp-prog" style={{ height: `${Math.min(100, b.progress * 100)}%` }} />}
    </button>
  )
}

function Cover({ b, i, onOpen, onMenu }) {
  return (
    <button className="cv" style={{ '--hue': b.hue, animationDelay: `${Math.min(i, 10) * 25}ms` }} onClick={() => onOpen(b)} onContextMenu={e => onMenu?.(b, e)} title={`${b.title}${b.author ? ' — ' + b.author : ''}`}>
      {b.cover ? <img src={b.cover} alt={b.title} loading="lazy" decoding="async" draggable="false" /> : <span className="cv-fb"><b>{b.title}</b><small>{b.author}</small></span>}
      {done(b) && <i className="cv-done"><Check size={12} strokeWidth={3} /></i>}
      {b.progress > 0.01 && !done(b) && <i className="cv-bar"><i style={{ width: `${Math.round(b.progress * 100)}%` }} /></i>}
    </button>
  )
}
