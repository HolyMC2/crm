// The length and the upright size of a video still on the person's device. The header of
// an MP4 or a MOV is read by hand: a browser that cannot play a phone's HEVC says nothing
// about it, and the header answers in a few milliseconds whatever the size of the file.

const MAX_HEADER = 32 * 1024 * 1024
const ELEMENT_MS = 4000

/** { seconds, width, height } of a video File, or null when nothing here can read it. */
export async function readVideoFacts(file, { play = fromElement } = {}) {
  try {
    const facts = await fromHeader(file)
    if (facts) return facts
  } catch {
    // a header cut short or of another kind: the player may still know
  }
  return play(file)
}

const kindAt = (view, at) =>
  String.fromCharCode(...[4, 5, 6, 7].map((i) => view.getUint8(at + i)))

function boxAt(view, at, end) {
  let size = view.getUint32(at)
  let head = 8
  if (size === 1) {
    size = Number(view.getBigUint64(at + 8))
    head = 16
  } else if (size === 0) size = end - at
  return { kind: kindAt(view, at), size, head }
}

async function fromHeader(file) {
  let at = 0
  while (at + 16 <= file.size) {
    const view = new DataView(await file.slice(at, at + 16).arrayBuffer())
    const { kind, size, head } = boxAt(view, 0, file.size - at)
    if (size < head) return null
    if (kind === 'moov') {
      if (size > MAX_HEADER) return null
      const body = await file.slice(at + head, at + size).arrayBuffer()
      return fromMovie(new DataView(body))
    }
    at += size
  }
  return null
}

function* boxes(view, from = 0, to = view.byteLength) {
  let at = from
  while (at + 8 <= to) {
    const { kind, size, head } = boxAt(view, at, to)
    if (size < head) return
    yield { kind, from: at + head, to: at + size }
    at += size
  }
}

function fromMovie(view) {
  let seconds = 0
  let picture = null
  for (const box of boxes(view)) {
    if (box.kind === 'mvhd') seconds = lengthOf(view, box.from)
    if (box.kind === 'trak' && !picture)
      for (const inner of boxes(view, box.from, box.to))
        if (inner.kind === 'tkhd') picture = sizeOf(view, inner.from)
  }
  return seconds && picture ? { seconds, ...picture } : null
}

function lengthOf(view, at) {
  const long = view.getUint8(at) === 1
  const scale = view.getUint32(at + (long ? 20 : 12))
  const units = long
    ? Number(view.getBigUint64(at + 24))
    : view.getUint32(at + 16)
  return scale ? Math.round((units / scale) * 100) / 100 : 0
}

function sizeOf(view, at) {
  const matrix = at + (view.getUint8(at) === 1 ? 52 : 40)
  const width = Math.round(view.getUint32(matrix + 36) / 65536)
  const height = Math.round(view.getUint32(matrix + 40) / 65536)
  if (!width || !height) return null
  // a quarter turn: the picture's own x axis has no share left in the screen's x
  const turned = view.getInt32(matrix) === 0 && view.getInt32(matrix + 4) !== 0
  return turned ? { width: height, height: width } : { width, height }
}

function fromElement(file) {
  return new Promise((resolve) => {
    const video = document.createElement('video')
    const url = URL.createObjectURL(file)
    const done = (facts) => {
      clearTimeout(late)
      URL.revokeObjectURL(url)
      resolve(facts)
    }
    const late = setTimeout(() => done(null), ELEMENT_MS)
    video.preload = 'metadata'
    video.muted = true
    video.onloadedmetadata = () =>
      done(
        Number.isFinite(video.duration) && video.videoWidth
          ? {
              seconds: Math.round(video.duration * 100) / 100,
              width: video.videoWidth,
              height: video.videoHeight,
            }
          : null,
      )
    video.onerror = () => done(null)
    video.src = url
  })
}
