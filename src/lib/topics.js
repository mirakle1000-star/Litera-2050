/* Offline topic classifier: scores each book's title, author, folder path, EPUB subjects and description against keyword lists. No AI, no network. */
export const TOPICS = {
  Leadership: ['leader', 'leadership', 'management', 'manager', 'influence', 'vision', 'team', 'executive', 'ceo', 'followership', 'mentor', 'servant'],
  'Marriage & Relationships': ['marriage', 'married', 'husband', 'wife', 'spouse', 'couple', 'dating', 'romance', 'relationship', 'love language', 'intimacy', 'courtship', 'wedding', 'divorce'],
  'Emotional Intelligence': ['emotional intelligence', 'emotion', 'empathy', 'self awareness', 'self-awareness', 'feelings', 'eq ', 'mindful', 'anger', 'anxiety', 'resilience'],
  'Focus & Productivity': ['focus', 'deep work', 'productivity', 'habit', 'habits', 'discipline', 'time management', 'procrastination', 'distraction', 'attention', 'efficien', 'getting things done', 'essentialism'],
  'Spiritual & Faith': ['god', 'jesus', 'christ', 'bible', 'biblical', 'faith', 'prayer', 'pray', 'spiritual', 'church', 'gospel', 'theolog', 'christian', 'devotion', 'sermon', 'holy spirit', 'worship', 'scripture', 'ministry', 'pastor', 'islam', 'quran', 'religion'],
  'Communication': ['communicat', 'conversation', 'speaking', 'public speaking', 'negotiat', 'persuasion', 'listening', 'rhetoric', 'storytelling', 'writing'],
  'Money & Business': ['money', 'wealth', 'invest', 'finance', 'financial', 'business', 'entrepreneur', 'startup', 'marketing', 'sales', 'economics', 'rich', 'capital', 'career'],
  'Psychology & Mind': ['psycholog', 'mind', 'cognitive', 'brain', 'behavior', 'behaviour', 'mental', 'therapy', 'thinking', 'subconscious', 'personality'],
  'Philosophy & Wisdom': ['philosoph', 'stoic', 'stoicism', 'meditations', 'wisdom', 'ethics', 'virtue', 'existential', 'meaning', 'nietzsche', 'plato', 'aristotle', 'seneca', 'marcus aurelius'],
  'Self-Growth': ['self help', 'self-help', 'personal development', 'personal growth', 'motivation', 'confidence', 'success', 'purpose', 'mindset', 'happiness', 'transform'],
  'Health & Wellness': ['health', 'fitness', 'nutrition', 'diet', 'sleep', 'exercise', 'wellness', 'yoga', 'medicine', 'fasting'],
  'Parenting & Family': ['parent', 'parenting', 'child', 'children', 'family', 'mother', 'father', 'teen', 'raising', 'kids'],
  'History & Biography': ['history', 'biography', 'memoir', 'autobiography', 'war', 'empire', 'ancient', 'life of', 'century'],
  'Science & Technology': ['science', 'physics', 'technology', 'computer', 'programming', 'software', 'ai ', 'artificial intelligence', 'math', 'engineering', 'data', 'universe', 'biology', 'chemistry'],
  Fiction: ['novel', 'fiction', 'fantasy', 'thriller', 'mystery', 'stories', 'tales', 'science fiction', 'saga', 'poetry', 'poems'],
}
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const RX = Object.fromEntries(Object.entries(TOPICS).map(([t, ks]) => [t, ks.map(k => [new RegExp('(^|[^a-z])' + esc(k.trim()) + (k.endsWith(' ') || k.length <= 3 ? '($|[^a-z])' : ''), 'i'), k.includes(' ') ? 2 : 1])]))
export const UNCAT = 'Uncategorized'
const clean = s => (Array.isArray(s) ? s.join(' ') : s || '') + ' '

/** Returns up to 2 best topics for a book, or [UNCAT]. Subjects (EPUB metadata) weigh most, then title, then folder/description. */
export function classify(b) {
  const fields = [[clean(b.subjects), 3], [clean(b.title), 2.5], [clean(b.path?.replace(/\.(epub|pdf)$/i, '').replace(/[_\-/]+/g, ' ')), 1.2], [clean(b.description).slice(0, 1500), 0.8], [clean(b.author), 0.3]]
  const score = []
  for (const [t, rxs] of Object.entries(RX)) {
    let sc = 0
    for (const [txt, w] of fields) if (txt.trim()) for (const [rx, kw] of rxs) if (rx.test(txt)) sc += w * kw
    if (sc >= 2.4) score.push([t, sc])
  }
  score.sort((a, b) => b[1] - a[1])
  const top = score.filter(([, s], i) => i === 0 || (i < 2 && s >= score[0][1] * 0.6)).map(([t]) => t)
  return top.length ? top : [UNCAT]
}
export function groupByTopic(books) {
  const m = new Map()
  for (const b of books) for (const t of classify(b)) m.set(t, [...(m.get(t) || []), b])
  return [...m.entries()].sort((a, b) => (a[0] === UNCAT) - (b[0] === UNCAT) || b[1].length - a[1].length)
}
