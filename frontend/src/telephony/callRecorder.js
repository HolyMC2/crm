// Both sides of a call in one audio file, recorded in this browser.
const TYPES = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4']

/** Start recording `streams` together; `stop()` gives the file, or null when nothing was kept. */
export function recordCall(streams) {
  const type = TYPES.find((name) =>
    globalThis.MediaRecorder?.isTypeSupported(name),
  )
  if (!type || !streams.length) return null
  const mixer = new AudioContext()
  const both = mixer.createMediaStreamDestination()
  for (const stream of streams)
    mixer.createMediaStreamSource(stream).connect(both)
  const recorder = new MediaRecorder(both.stream, {
    mimeType: type,
    audioBitsPerSecond: 32000,
  })
  const parts = []
  recorder.ondataavailable = ({ data }) => data.size && parts.push(data)
  recorder.start(5000)
  return {
    stop: () =>
      new Promise((resolve) => {
        recorder.onstop = () => {
          mixer.close()
          resolve(parts.length ? new Blob(parts, { type }) : null)
        }
        recorder.stop()
      }),
  }
}
