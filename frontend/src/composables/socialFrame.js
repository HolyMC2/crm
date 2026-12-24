// How each network frames a post's pictures (Redes): one crop for all, another for a network
// that needs its own, and the photo chosen as a Reel's cover. The original never changes: a
// crop is numbers beside it, and the server draws from them the copy each network downloads
// (doco_marketing services/social/framing.py).
import { reactive } from 'vue'
import { REELS, isVideo, piecesOf } from '@/composables/socialVideo'

export const ALL = 'all'
export const COVER = 'cover'

/** The shapes offered, width over height. */
export const SHAPES = { '4:5': 4 / 5, '1:1': 1, '1.91:1': 1.91, '9:16': 9 / 16 }
const FEED = ['4:5', '1:1', '1.91:1']
const FULL_SCREEN = ['9:16']
// What each network takes of a picture: the server's limits.py, where Meta's pages are named.
const PICTURES = {
  'FB Feed': { shapes: FEED },
  'IG Feed': { shapes: FEED, range: [4 / 5, 1.91] },
  'FB Story': { shapes: FULL_SCREEN },
  'IG Story': { shapes: FULL_SCREEN },
}
export const FEED_RANGE = PICTURES['IG Feed'].range
/** What Meta's Ads Guide allows around a shape. */
export const TOLERANCE = 0.01

/** The shape of each file seen here, width over height, upright. */
export const ratios = reactive({})

/** Look at a file's shape once; it stays unknown when this browser cannot open it. */
export function learnRatio(url) {
  if (!url || url in ratios) return
  ratios[url] = 0
  const image = new Image()
  image.onload = () => {
    if (image.naturalHeight)
      ratios[url] = image.naturalWidth / image.naturalHeight
  }
  image.src = url
}

export const cropFor = (row, channel = ALL) =>
  row?.crops?.[channel] || row?.crops?.[ALL] || null

/** The file `channel` shows of a picture: its cropped copy, or the original. */
export function fileFor(row, channel = ALL) {
  const crop = cropFor(row, channel)
  return crop?.preview || crop?.file || row?.media_file || ''
}

/** The photo chosen as the cover of the post's video, framed; '' without one. */
export const coverOf = (row) =>
  row?.crops?.[COVER]?.preview || row?.crops?.[COVER]?.file || ''

/** The row as `channel` publishes it. */
export const framed = (row, channel) =>
  isVideo(row)
    ? { ...row, poster: REELS.includes(channel) ? coverOf(row) : '' }
    : { ...row, media_file: fileFor(row, channel) }

function ratioOf(row, channel) {
  const shape = cropFor(row, channel)?.shape
  return shape ? SHAPES[shape] : ratios[fileFor(row, channel)] || 0
}

/** 'alta' or 'ancha' when `channel` refuses a picture of this shape, or ''. */
export function misfit(channel, ratio, slack = TOLERANCE) {
  const range = PICTURES[channel]?.range
  if (!range || !ratio) return ''
  if (ratio < range[0] * (1 - slack)) return 'alta'
  return ratio > range[1] * (1 + slack) ? 'ancha' : ''
}

/** The chosen networks that publish a picture of the post. */
export const pictureChannels = (channels, media) =>
  (channels || []).filter(
    (c) => PICTURES[c] && piecesOf(c, media).some((m) => !isVideo(m)),
  )

/** The pictures of `channel` it would refuse: [{ row, n, why }], n its place among them. */
export const refusedBy = (channel, media) =>
  piecesOf(channel, media)
    .filter((m) => !isVideo(m))
    .map((row, i) => ({
      row,
      n: i + 1,
      why: misfit(channel, ratioOf(row, channel)),
    }))
    .filter((r) => r.why)

/** Every refusal of the chosen networks: [{ channel, row, n, why }]. */
export const refusedPictures = (channels, media) =>
  pictureChannels(channels, media).flatMap((channel) =>
    refusedBy(channel, media).map((r) => ({ channel, ...r })),
  )

/** Why the post cannot go out yet because of the shape of a picture, or ''. */
export const pictureHold = (channels, media) =>
  refusedPictures(channels, media).length
    ? __('Hay una foto que tus redes no publican con esa forma.')
    : ''

/** The shapes to offer for these networks: the feed's, or a full screen when only stories show it. */
export function shapesFor(channels) {
  const feeds = channels.filter((c) => PICTURES[c]?.shapes === FEED)
  return feeds.length || !channels.length ? FEED : FULL_SCREEN
}

/** The shape to propose for a picture some of these networks refuse, or ''. */
export function shapeNeeded(channels, ratio) {
  const why = channels.map((c) => misfit(c, ratio)).find(Boolean)
  return why ? (why === 'alta' ? '4:5' : '1.91:1') : ''
}

/** The crops as the form keeps them, from the server's text. */
export function readCrops(text) {
  if (text && typeof text === 'object') return text
  try {
    return JSON.parse(text || '{}') || {}
  } catch {
    return {}
  }
}

/** The crops as they travel: the numbers, never a file. */
export function sentCrops(crops) {
  const out = {}
  for (const [who, c] of Object.entries(crops || {})) {
    const { shape, turns, tilt, x, y, w, h, source } = c
    out[who] = { shape, turns, tilt, x, y, w, h, ...(source && { source }) }
  }
  return out
}
