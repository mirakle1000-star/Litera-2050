import { motion } from 'motion/react'
import { Asterisk, Fingerprint, Compass, PawPrint, Waves, Coins, Sparkles, Sun, Leaf, Moon, Eye, Lightbulb } from 'lucide-react'

const ICONS = [Asterisk, Fingerprint, Compass, PawPrint, Waves, Coins, Sparkles, Sun, Leaf, Moon, Eye, Lightbulb]
const h = s => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7)

export default function Shelf({ books, onOpen }) {
  return (
    <div className="shelf">
      <div className="spines">
        {books.map((b, i) => {
          const H = h(b.id)
          const Icon = ICONS[H % ICONS.length]
          const height = 84 + (H % 16)
          const width = 78 + ((H >> 3) % 16)
          return (
            <motion.button
              key={b.id}
              className="spine"
              style={{ '--hue': b.hue, height: `${height}%`, width }}
              initial={{ opacity: 0, y: 40 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.04, type: 'spring', stiffness: 220, damping: 22 }}
              whileHover={{ y: -18, scale: 1.03 }}
              whileTap={{ scale: 0.98 }}
              onClick={() => onOpen(b)}
              title={`${b.title}${b.author ? ' — ' + b.author : ''}`}
            >
              <span className="spine-title">{b.title}</span>
              <span className="spine-meta">
                <em>{b.author.split(',')[0]}</em>
                <small>{b.year}</small>
                <Icon size={18} strokeWidth={1.5} />
              </span>
              {b.progress > 0 && <i className="spine-progress" style={{ height: `${Math.min(100, b.progress * 100)}%` }} />}
            </motion.button>
          )
        })}
      </div>
      <div className="plank" />
    </div>
  )
}
