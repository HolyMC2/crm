// An answer read aloud in the shop's own accent: doco's voice for the region
// (voice_api.speak), else the device's. One at a time; a second tap is silence.
import { reactive, ref } from 'vue'
import { call } from 'frappe-ui'

const VOICE_API = 'doco.docoutils.assistant.voice_api'
const PREF = 'muelle:voice:answers'
// a silent WAV: a phone lets a page play sound later only if a tap started one
const SILENCE =
  'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA='

/** The message being read, and whether its sound is still on its way. */
export const reading = reactive({ id: null, loading: false })

function saved() {
  try {
    return localStorage.getItem(PREF) === '1'
  } catch {
    return false
  }
}

/** «Contestar en voz alta cuando le hablo», per device: a counter phone may not be the place to say money aloud, so it starts off. */
export const answersAloud = ref(saved())
export function setAnswersAloud(on) {
  answersAloud.value = Boolean(on)
  try {
    localStorage.setItem(PREF, on ? '1' : '0')
  } catch {
    // private browsing: it holds until the page closes
  }
}

let player = null
let turn = 0

/** From the tap that starts a note, so the answer may sound when it arrives. */
export function primeSound() {
  if (!answersAloud.value || typeof Audio === 'undefined') return
  player ||= new Audio()
  player.src = SILENCE
  player.play?.()?.catch?.(() => {})
}

/** The device voice nearest to a locale: the same country, a neighbour that sounds alike, then the language. */
export function nearestVoice(voices, locale) {
  const tag = (v) =>
    String(v.lang || '')
      .replace('_', '-')
      .toLowerCase()
  const wanted = String(locale || '').toLowerCase()
  const language = wanted.split('-')[0]
  const near =
    language === 'es' && wanted !== 'es-es' ? ['es-us', 'es-419', 'es-mx'] : []
  for (const lang of [wanted, ...near]) {
    const found = voices.find((v) => tag(v) === lang)
    if (found) return found
  }
  return voices.find((v) => tag(v).split('-')[0] === language) || null
}

export function stopReading() {
  turn++
  player?.pause?.()
  globalThis.speechSynthesis?.cancel()
  Object.assign(reading, { id: null, loading: false })
}

/** Read `text` aloud as the message `id`; the same one again stops it. */
export async function readAloud(id, text) {
  if (reading.id === id) return stopReading()
  stopReading()
  const mine = turn
  const done = () => mine === turn && stopReading()
  Object.assign(reading, { id, loading: true })
  const out = await call(`${VOICE_API}.speak`, { text }).catch(() => null)
  if (mine !== turn) return
  reading.loading = false
  if (out?.audio) {
    player ||= new Audio()
    player.src = `data:${out.mime};base64,${out.audio}`
    player.onended = done
    player.onerror = done
    return player.play().catch(done)
  }
  const synth = globalThis.speechSynthesis
  if (!out?.text || !synth) return done()
  const line = new SpeechSynthesisUtterance(out.text)
  line.lang = out.locale
  line.voice = nearestVoice(synth.getVoices(), out.locale)
  line.onend = done
  line.onerror = done
  synth.speak(line)
}
