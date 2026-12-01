import { getMonthGoals, getNotifs, getPlans, getRemind, getStats, allBooks, pushNotif, saveRemind } from './library.js'

const R = () => window.LiteraReport
const swReady = () => ('serviceWorker' in navigator ? Promise.race([navigator.serviceWorker.ready, new Promise(r => setTimeout(() => r(null), 1500))]) : Promise.resolve(null))

export async function systemNotify(title, body) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return false
  try {
    const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : null
    if (reg) await reg.showNotification(title, { body, tag: 'litera-weekly', renotify: true, data: { url: location.href } })
    else new Notification(title, { body })
    return true
  } catch { try { new Notification(title, { body }); return true } catch { return false } }
}

export async function makeReport() {
  const [plans, books, monthGoals, stats] = await Promise.all([getPlans(), allBooks(), getMonthGoals(), getStats()])
  return R().buildReport({ plans, books, monthGoals, stats })
}

/** Runs on open, on focus and every minute while the app is open. Delivers the report once per weekly slot. */
export async function checkWeeklyReport(force = false) {
  const r = await getRemind()
  if (!force && !R().reportDue(r, Date.now())) return false
  const rep = await makeReport()
  await pushNotif(`${rep.title}\n${rep.lines.join('\n')}`)
  await systemNotify(rep.title, rep.body)
  if (!force) await saveRemind({ ...r, last: Date.now() })
  return true
}

/** Ask Windows for permission and register background delivery for when Litera is closed (installed Chrome/Edge app). */
export async function enableReminders() {
  let perm = 'unsupported'
  if ('Notification' in window) perm = Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission
  let background = false
  try {
    const reg = await swReady()
    if (reg?.periodicSync) { await reg.periodicSync.register('litera-weekly', { minInterval: 12 * 3600 * 1000 }); background = true }
  } catch { /* needs an installed app with enough engagement */ }
  return { perm, background }
}
export const reminderStatus = async () => {
  let background = false
  try { const reg = await swReady(); background = !!(reg?.periodicSync && (await reg.periodicSync.getTags()).includes('litera-weekly')) } catch {}
  return { perm: 'Notification' in window ? Notification.permission : 'unsupported', background }
}
