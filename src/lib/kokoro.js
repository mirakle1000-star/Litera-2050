/* Offline neural voice (Kokoro-82M, Apache-2.0). Loaded lazily: the library + ~80 MB model are fetched on first use, then cached by the browser. */
export const KOKORO_VOICES = [
  ['af_heart', 'Heart · US female'], ['af_bella', 'Bella · US female'], ['af_nicole', 'Nicole · US female'], ['af_sarah', 'Sarah · US female'],
  ['am_michael', 'Michael · US male'], ['am_fenrir', 'Fenrir · US male'], ['am_puck', 'Puck · US male'],
  ['bf_emma', 'Emma · UK female'], ['bf_isabella', 'Isabella · UK female'], ['bm_george', 'George · UK male'], ['bm_fable', 'Fable · UK male'],
]
export const isKokoro = v => typeof v === 'string' && v.startsWith('kokoro:')
let ttsP = null, ctx = null, src = null, run = 0
const cache = new Map()

export function loadKokoro(onPct) {
  ttsP ||= import('kokoro-js').then(({ KokoroTTS }) => {
    const gpu = !!navigator.gpu
    return KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', {
      dtype: gpu ? 'fp32' : 'q8', device: gpu ? 'webgpu' : 'wasm',
      progress_callback: p => { if (p?.status === 'progress' && p.total) onPct?.(Math.round((p.loaded / p.total) * 100)) },
    })
  }).catch(e => { ttsP = null; throw e })
  return ttsP
}
const gen = (text, voice, speed) => {
  const k = voice + '|' + speed + '|' + text
  if (!cache.has(k)) { if (cache.size > 6) cache.delete(cache.keys().next().value); cache.set(k, loadKokoro().then(t => t.generate(text, { voice, speed })).catch(e => { cache.delete(k); throw e })) }
  return cache.get(k)
}
export function kokoroStop() { run++; try { src?.stop() } catch {} src = null; try { ctx?.resume() } catch {} }
export const kokoroPause = p => { try { p ? ctx?.suspend() : ctx?.resume() } catch {} }

/** Speak one piece of text with Kokoro; reports the word index from the real audio clock. nextText is pre-generated while this one plays. */
export async function kokoroSpeak(text, voiceId, speed, onWord, nextText, onPct) {
  const my = ++run, voice = voiceId.slice(7), sp = speed || 1
  await loadKokoro(onPct)
  const out = await gen(text, voice, sp)
  if (my !== run) return
  if (nextText) gen(nextText, voice, sp).catch(() => {})
  ctx ||= new (window.AudioContext || window.webkitAudioContext)()
  await ctx.resume()
  const buf = ctx.createBuffer(1, out.audio.length, out.sampling_rate); buf.copyToChannel(out.audio, 0)
  const starts = []; text.replace(/\S+/g, (m, off) => { starts.push(off + m.length / 2) })
  const total = text.length || 1
  await new Promise(res => {
    src = ctx.createBufferSource(); src.buffer = buf; src.connect(ctx.destination)
    const t0 = ctx.currentTime; let last = -1
    const tick = setInterval(() => {
      const f = Math.min(1, (ctx.currentTime - t0) / buf.duration)
      let k = starts.findIndex(c => c / total > f); if (k < 0) k = starts.length - 1
      if (k !== last) { last = k; onWord(k, starts.length) }
    }, 60)
    src.onended = () => { clearInterval(tick); res() }
    src.start()
  })
}
