// The part of a song a Reel or a Story plays (Redes › Música). Pure: SongCutter and
// MusicPanel read these, the tests pin them. The server cuts it: doco_marketing
// services/social/reel.py (LENGTHS there and here are the same list).
import { songLength } from '@/composables/socialDaily'

export const LENGTHS = [5, 10, 15, 30]
export const USUAL = 15

/** The last second a part may start at, so it ends with the song. */
export function lastStart(seconds, length) {
  return Math.max(0, Math.round(((Number(seconds) || 0) - length) * 10) / 10)
}

/** A second inside what the song allows, to the tenth. */
export function clampStart(at, song, length) {
  const last = lastStart(song?.seconds, length)
  return Math.min(last, Math.max(0, Math.round((Number(at) || 0) * 10) / 10))
}

/** Where the song's strong parts of that length begin, best first, as the server measured them. */
export function strongStarts(song, length) {
  const found = song?.starts?.[String(length)] || []
  return found.map((at) => clampStart(at, song, length))
}

/** «0:32 a 0:47» */
export function partText(start, length) {
  const at = (s) => songLength(s) || '0:00'
  return __('{0} a {1}', [at(start), at(Number(start) + Number(length))])
}

/** The song drawn as upright strokes, one per bar, for an SVG path `width` wide. */
export function wavePath(bars, width, height) {
  const step = width / (bars?.length || 1)
  return (bars || [])
    .map((bar, i) => {
      const tall = Math.max(3, (Math.min(100, bar) / 100) * (height - 4))
      const x = ((i + 0.5) * step).toFixed(1)
      return `M${x} ${((height - tall) / 2).toFixed(1)}v${tall.toFixed(1)}`
    })
    .join('')
}
