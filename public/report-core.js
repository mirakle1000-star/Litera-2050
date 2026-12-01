/* Litera report core — plain script shared by the app (window.LiteraReport) and the service worker (importScripts).
   Pure functions only: no DOM, no storage. Works offline. */
(function (g) {
  const norm = s => (s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
  const monthKey = d => (d || new Date()).toLocaleDateString('en-CA').slice(0, 7)
  const doneAt = b => b.finishedAt || (b.progress >= 0.98 ? b.lastOpened || 0 : 0)
  const isDone = b => !!b.finishedAt || b.progress >= 0.98
  const fmtDur = s => { s = Math.round(s); if (s < 60) return s + 's'; const m = Math.round(s / 60); return m < 60 ? m + 'm' : Math.floor(m / 60) + 'h ' + (m % 60) + 'm' }
  const dayKey = d => d.toLocaleDateString('en-CA')

  // a plan "pick" is linked to a library book by title, so it connects automatically once the file is added
  function findBook(books, pick) {
    const t = norm(pick.title); if (!t) return null
    return books.find(b => norm(b.title) === t) || books.find(b => { const n = norm(b.title); return n.length > 4 && (n.includes(t) || t.includes(n)) }) || null
  }
  function pickStatus(pick, book) {
    if (pick.done || (book && isDone(book))) return 'done'
    if (book && book.progress > 0.01) return 'reading'
    return 'queued'
  }
  function planProgress(plan, books) {
    const items = (plan.picks || []).map(p => { const book = findBook(books, p); return { pick: p, book, status: pickStatus(p, book) } })
    const done = items.filter(i => i.status === 'done').length
    const target = Math.max(plan.target || 0, 1)
    let left = null
    if (plan.due) left = Math.ceil((new Date(plan.due + 'T23:59:59') - Date.now()) / 86400000)
    return { items, done, target, pct: Math.min(1, done / target), reading: items.filter(i => i.status === 'reading').length, left }
  }
  function monthProgress(books, monthGoals, key) {
    key = key || monthKey()
    const done = books.filter(b => { const t = doneAt(b); return t && monthKey(new Date(t)) === key }).length
    return { key, done, goal: monthGoals && monthGoals[key] || 0 }
  }
  function lastSlot(now, day, hour) {
    const d = new Date(now); d.setHours(hour, 0, 0, 0)
    d.setDate(d.getDate() - ((d.getDay() - day + 7) % 7))
    if (d.getTime() > now) d.setDate(d.getDate() - 7)
    return d.getTime()
  }
  const reportDue = (r, now) => !!(r && r.on) && (r.last || 0) < lastSlot(now || Date.now(), r.day, r.hour)

  function buildReport({ plans = [], books = [], monthGoals = {}, stats = {} }) {
    const lines = []
    for (const p of plans) {
      const pr = planProgress(p, books)
      const next = pr.items.find(i => i.status === 'reading') || pr.items.find(i => i.status === 'queued')
      let s = p.topic + ': ' + pr.done + ' of ' + pr.target + ' books (' + Math.round(pr.pct * 100) + '%)'
      if (pr.done >= pr.target) s += ' — target reached!'
      else {
        if (next) s += ' · ' + (next.status === 'reading' ? 'now reading' : 'up next') + ' “' + next.pick.title + '”'
        if (pr.left !== null) s += pr.left < 0 ? ' · ' + (-pr.left) + ' days overdue' : ' · ' + pr.left + ' days left'
      }
      lines.push(s)
    }
    const m = monthProgress(books, monthGoals)
    if (m.goal) lines.push(new Date(m.key + '-15').toLocaleDateString(undefined, { month: 'long' }) + ': ' + m.done + ' of ' + m.goal + ' books this month')
    let week = 0; const d = new Date()
    for (let i = 0; i < 7; i++) { week += (stats.days || {})[dayKey(d)] || 0; d.setDate(d.getDate() - 1) }
    lines.push(week ? 'You read ' + fmtDur(week) + ' in the last 7 days' : 'No reading logged in the last 7 days — a few pages today?')
    return { title: 'Your weekly reading report', lines, body: lines.slice(0, 4).join('\n') }
  }
  g.LiteraReport = { norm, monthKey, doneAt, isDone, fmtDur, findBook, pickStatus, planProgress, monthProgress, lastSlot, reportDue, buildReport }
})(typeof self !== 'undefined' ? self : window)
