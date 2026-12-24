// The part of a song a Reel or a Story plays (Redes › Música). Pure: SongCutter and
// MusicPanel read these, the tests pin them. The server cuts it: doco_marketing
// services/social/reel.py (LENGTHS there and here are the same list).
import { songLength } from '@/composables/socialDaily'

export const LENGTHS = [8, 15, 30]
export const USUAL = 15

/** The last second a part may start at, so it ends with the song. */
export function lastStart(seconds, length) {
  return Math.max(0, Math.round(((Number(seconds) || 0) - length) * 10) / 10)
}

/** Where the song's strongest part of that length begins, as the server measured it. */
export function strongStart(song, length) {
  const at = Number(song?.starts?.[String(length)]) || 0
  return Math.min(at, lastStart(song?.seconds, length))
}

/** «0:32 a 0:47» */
export function partText(start, length) {
  const at = (s) => songLength(s) || '0:00'
  return __('{0} a {1}', [at(start), at(Number(start) + Number(length))])
}

/** Whether bar i of n falls in the part. */
export function inPart(i, n, song, start, length) {
  const second = ((i + 0.5) / n) * (Number(song?.seconds) || 0)
  return second >= start && second <= start + length
}
