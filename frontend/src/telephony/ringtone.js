// The ring of an incoming call: two tones every two seconds, made with Web
// Audio. A page nobody has touched yet stays silent (the browser's rule); the
// card and the phone's own notice still show the call.
let context = null
let timer = 0

function ring() {
  const start = context.currentTime
  for (const [frequency, at] of [
    [523, 0],
    [659, 0.18],
    [523, 0.5],
    [659, 0.68],
  ]) {
    const tone = context.createOscillator()
    const volume = context.createGain()
    tone.frequency.value = frequency
    volume.gain.setValueAtTime(0.0001, start + at)
    volume.gain.exponentialRampToValueAtTime(0.2, start + at + 0.02)
    volume.gain.exponentialRampToValueAtTime(0.0001, start + at + 0.16)
    tone.connect(volume).connect(context.destination)
    tone.start(start + at)
    tone.stop(start + at + 0.18)
  }
  navigator.vibrate?.([200, 100, 200])
}

export function startRinging() {
  if (timer) return
  const Context = globalThis.AudioContext || globalThis.webkitAudioContext
  if (!Context) return
  context ??= new Context()
  context.resume?.()
  ring()
  timer = setInterval(ring, 2000)
}

export function stopRinging() {
  clearInterval(timer)
  timer = 0
}
