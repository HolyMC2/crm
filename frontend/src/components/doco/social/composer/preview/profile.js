// The shop's Instagram profile around a post: which publications it holds, in which order, and
// what its tiles leave out of each one.
import { ymd } from '@/composables/socialCalendar'
import { PROFILE_CHANNELS, outgoing } from './networks'

/** The profile's tile. Instagram announced taller tiles in 2025 and publishes no figure; 3:4 is what is measured. */
const TILE = 3 / 4

/** What the profile's tile leaves out of a publication of `ratio`: the share cut on each side (x) and above and below (y). */
export function tileCut(ratio) {
  if (!ratio) return { x: 0, y: 0 }
  return ratio > TILE
    ? { x: (1 - TILE / ratio) / 2, y: 0 }
    : { x: 0, y: (1 - ratio / TILE) / 2 }
}

const minute = (when) =>
  String(when || '')
    .replace('T', ' ')
    .slice(0, 16)
const clock = (d) => `${ymd(d)} ${d.toTimeString().slice(0, 5)}`

/**
 * The profile once everything planned is out, newest first, with the post on screen in its
 * place as the form has it now. `grid` is api.social_preview.get_profile_grid's answer.
 */
export function profileTiles(grid, form, now = new Date()) {
  const { published = [], planned = [] } = grid || {}
  const rows = [
    ...published.map((r) => ({ ...r, out: true })),
    ...planned.map((r) => ({ ...r, out: false })).reverse(),
  ].filter((r) => r.out || !form.name || r.name !== form.name)
  for (const r of rows) r.current = Boolean(form.name) && r.name === form.name

  const settled = new Set(
    (form.channelStates || [])
      .filter((c) => ['Published', 'Skipped', 'Failed'].includes(c.status))
      .map((c) => c.channel),
  )
  // no date, or one gone by: it goes out now
  const today = clock(now)
  const own = minute(form.scheduled_time)
  if (form.status !== 'Cancelado')
    for (const channel of PROFILE_CHANNELS) {
      if (!(form.channels || []).includes(channel) || settled.has(channel))
        continue
      const { media } = outgoing(channel, form)
      rows.push({
        name: form.name,
        title: form.title,
        channel,
        scheduled_time: own > today ? own : today,
        media_file: media[0]?.media_file,
        media_type: channel === 'IG Reel' ? 'Video' : 'Image',
        cover_second: media[0]?.cover_second || 0,
        poster: media[0]?.poster || '',
        pictures: media.length,
        current: true,
        out: false,
      })
    }
  return rows.sort((a, b) =>
    minute(b.scheduled_time).localeCompare(minute(a.scheduled_time)),
  )
}

/** Whole rows of the profile around the post on screen, so every tile keeps its column. */
export function rowsAround(tiles, rows = 4) {
  const at = Math.max(
    0,
    tiles.findIndex((t) => t.current),
  )
  const last = Math.ceil(tiles.length / 3) - rows
  const from = Math.max(0, Math.min(Math.floor(at / 3) - 1, last)) * 3
  return tiles.slice(from, from + rows * 3)
}
