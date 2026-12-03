// A phone's video made small enough to send to the assistant. A 20-second clip
// from a phone camera weighs 30 to 60 MB and a site takes 10 MB per upload
// (doco desk_status.max_upload), so the composer plays the clip once into a
// canvas and records it again (MediaRecorder) at a bitrate that fits, with its
// sound. The assistant reads stills and what is said (doco assistant/medios.py),
// so a smaller picture loses nothing it uses. It takes as long as the clip
// (up to VIDEO_MAX_SECONDS); a longer clip keeps its first VIDEO_MAX_SECONDS.
// A clip already under the limit goes as it is, whatever its length. The
// Taller sheet (assistantVideo.ts) and the Desk bubble (assistant_bubble.js,
// prepareVideo) do the same.

export const VIDEO_MAX_SECONDS = 60
const FPS = 24
const AUDIO_BITS = 48_000
// room for the container and the upload's form around the recording
const HEADROOM = 0.85
const MIN_VIDEO_BITS = 250_000
const MAX_VIDEO_BITS = 2_500_000
const LOAD_TIMEOUT_MS = 15_000
const TYPES = [
  'video/webm;codecs=vp8,opus',
  'video/webm;codecs=vp9,opus',
  'video/webm',
  'video/mp4;codecs=avc1,mp4a',
  'video/mp4',
]

export class VideoNotPrepared extends Error {
  constructor(reason) {
    super(reason)
    this.reason = reason
  }
}

/** The recording type this browser makes, or '' when it records none. */
export function recordingType(recorder = globalThis.MediaRecorder) {
  if (!recorder?.isTypeSupported) return ''
  return TYPES.find((type) => recorder.isTypeSupported(type)) || ''
}

/** The bits per second the picture may take so `seconds` of it, with its
 *  sound, fit in `maxBytes`. */
export function videoBits(maxBytes, seconds) {
  const total = Math.floor((maxBytes * 8 * HEADROOM) / Math.max(seconds, 1))
  return Math.max(MIN_VIDEO_BITS, Math.min(MAX_VIDEO_BITS, total - AUDIO_BITS))
}

/** The recorded size: the long side at 1280 px with room for detail, at 960 px
 *  when the bitrate is low, never larger than the clip. Even numbers, as encoders want. */
export function recordedSize(width, height, bits) {
  const side = bits >= 1_500_000 ? 1280 : 960
  const scale = Math.min(1, side / Math.max(width || side, height || side))
  const even = (n) => Math.max(2, Math.round((n * scale) / 2) * 2)
  return { width: even(width || side), height: even(height || side) }
}

/** «falla.mov» recorded as WebM is «falla.webm». */
export function recordedName(name, type) {
  const ext = String(type).startsWith('video/mp4') ? 'mp4' : 'webm'
  const base = String(name || 'video').replace(/\.[^./]+$/, '') || 'video'
  return `${base}.${ext}`
}

function waitFor(target, ok, fail, ms) {
  return new Promise((resolve, reject) => {
    const done = (fn) => (event) => {
      clearTimeout(timer)
      target.removeEventListener(ok, onOk)
      target.removeEventListener(fail, onFail)
      fn(event)
    }
    const onOk = done(resolve)
    const onFail = done(() => reject(new VideoNotPrepared('unreadable')))
    const timer = setTimeout(onFail, ms)
    target.addEventListener(ok, onOk)
    target.addEventListener(fail, onFail)
  })
}

/**
 * The clip to send: { file, seconds, trimmed }. `file` is the clip itself when it
 * already fits, else a new recording under `maxBytes`. `onProgress(0..1)` follows
 * the recording; `signal` stops it. Throws VideoNotPrepared: «unreadable» (this
 * browser cannot play the clip), «unsupported» (it cannot record), «too_big» (the
 * recording still did not fit) or «aborted».
 */
export async function prepareVideo(
  file,
  {
    maxBytes,
    maxSeconds = VIDEO_MAX_SECONDS,
    onProgress = () => {},
    signal,
  } = {},
) {
  const url = URL.createObjectURL(file)
  const video = document.createElement('video')
  video.preload = 'auto'
  video.playsInline = true
  video.src = url
  // drawn into the page but out of sight: some browsers stop decoding a video
  // that is detached or display:none
  video.style.cssText =
    'position:fixed;left:-10000px;top:0;width:2px;height:2px;opacity:0;pointer-events:none'
  document.body.appendChild(video)
  const cleanup = []
  try {
    await waitFor(video, 'loadedmetadata', 'error', LOAD_TIMEOUT_MS)
    const length = Number.isFinite(video.duration) ? video.duration : 0
    if (file.size <= maxBytes) return { file, seconds: length, trimmed: false }
    const type = recordingType()
    if (!type || !HTMLCanvasElement.prototype.captureStream)
      throw new VideoNotPrepared('unsupported')
    const seconds = Math.min(length || maxSeconds, maxSeconds)
    const bits = videoBits(maxBytes, seconds)
    const size = recordedSize(video.videoWidth, video.videoHeight, bits)
    const canvas = document.createElement('canvas')
    canvas.width = size.width
    canvas.height = size.height
    const paint = canvas.getContext('2d')
    const stream = canvas.captureStream(FPS)
    cleanup.push(() => stream.getTracks().forEach((track) => track.stop()))
    const sound = await withSound(video, stream, cleanup)
    const recorder = new MediaRecorder(stream, {
      mimeType: type,
      videoBitsPerSecond: bits,
      ...(sound ? { audioBitsPerSecond: AUDIO_BITS } : {}),
    })
    const chunks = []
    recorder.ondataavailable = (event) => {
      if (event.data?.size) chunks.push(event.data)
    }
    const stopped = new Promise((resolve) => (recorder.onstop = resolve))
    let aborted = false
    const stop = () => {
      video.pause()
      if (recorder.state !== 'inactive') recorder.stop()
    }
    const abort = () => {
      aborted = true
      stop()
    }
    signal?.addEventListener('abort', abort)
    cleanup.push(() => signal?.removeEventListener('abort', abort))
    // a hidden page draws no frames: the recording waits with it
    const onVisibility = () => {
      if (recorder.state === 'inactive') return
      if (document.hidden) {
        video.pause()
        recorder.pause()
      } else {
        recorder.resume()
        video.play().catch(() => {})
      }
    }
    document.addEventListener('visibilitychange', onVisibility)
    cleanup.push(() =>
      document.removeEventListener('visibilitychange', onVisibility),
    )
    video.currentTime = 0
    recorder.start(1000)
    try {
      await video.play()
    } catch {
      // no sound allowed without a tap: the picture alone
      video.muted = true
      await video.play()
    }
    await new Promise((resolve) => {
      const draw = () => {
        if (recorder.state === 'inactive') return resolve()
        paint.drawImage(video, 0, 0, size.width, size.height)
        onProgress(Math.min(1, video.currentTime / seconds))
        if (video.ended || video.currentTime >= seconds) {
          stop()
          return resolve()
        }
        if (video.requestVideoFrameCallback)
          video.requestVideoFrameCallback(draw)
        else requestAnimationFrame(draw)
      }
      video.addEventListener('ended', () => {
        stop()
        resolve()
      })
      draw()
    })
    await stopped
    if (aborted || signal?.aborted) throw new VideoNotPrepared('aborted')
    const recorded = recorder.mimeType || type
    const blob = new Blob(chunks, { type: recorded.split(';')[0] })
    if (!blob.size) throw new VideoNotPrepared('unsupported')
    if (blob.size > maxBytes) throw new VideoNotPrepared('too_big')
    onProgress(1)
    return {
      file: new File([blob], recordedName(file.name, recorded), {
        type: blob.type,
      }),
      seconds,
      trimmed: length > maxSeconds,
    }
  } finally {
    for (const undo of cleanup.reverse()) {
      try {
        undo()
      } catch {
        // a track or a context already gone
      }
    }
    video.pause()
    video.removeAttribute('src')
    video.load()
    video.remove()
    URL.revokeObjectURL(url)
  }
}

/** The clip's sound joins the recording through Web Audio, without playing out
 *  loud. False when the browser keeps it (no Web Audio, a silent context). */
async function withSound(video, stream, cleanup) {
  const Context = globalThis.AudioContext || globalThis.webkitAudioContext
  if (!Context) {
    video.muted = true
    return false
  }
  try {
    const context = new Context()
    cleanup.push(() => context.close())
    const source = context.createMediaElementSource(video)
    const out = context.createMediaStreamDestination()
    source.connect(out)
    await context.resume()
    if (context.state !== 'running') throw new Error('suspended')
    out.stream.getAudioTracks().forEach((track) => stream.addTrack(track))
    return true
  } catch {
    video.muted = true
    return false
  }
}
