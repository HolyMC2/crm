// «Más opciones» of a post (Redes): which of them the chosen networks take, and what is
// still missing before it can go out. Pure: NetworkOptions and its sheet only paint it.
// The server checks the same (doco_marketing services/social/post_options.py).
import { STORIES, isVideo, piecesOf } from '@/composables/socialVideo'

const CAPTIONED = ['IG Feed', 'IG Reel']
const PLACED = ['FB Feed', 'FB Reel', 'IG Feed', 'IG Reel']
export const POLL = 'Encuesta'
export const QUESTION = 'Pregunta'
export const MAX_COLLABORATORS = 3
export const MAX_CHOICES = 4
export const MAX_CHOICE = 25

export const noOptions = () => ({
  place: true,
  collaborators: [],
  addon: '',
  poll: [],
})

/** Which options the chosen networks take for these pictures and video. */
export function groupsFor(channels, media, place = {}) {
  const pieces = media || []
  const has = (list) => channels.some((c) => list.includes(c))
  const pictures = pieces.some((m) => !isVideo(m))
  return {
    story: has(STORIES) && pieces.length > 1,
    carousel: channels.includes('IG Feed') && pictures && pieces.some(isVideo),
    place: has(PLACED) && Boolean(place.name || place.can_set),
    people: has(CAPTIONED),
  }
}

/** «@Luis.MX» → «luis.mx»; '' when Instagram has no such account name. */
export function accountOf(text) {
  const name = String(text || '')
    .trim()
    .replace(/^@/, '')
    .toLowerCase()
  return /^[a-z0-9._]{1,30}$/.test(name) ? name : ''
}

/** The text Instagram shows as the question of a poll. */
export const questionOf = (form) =>
  CAPTIONED.filter((c) => (form.channels || []).includes(c))
    .map((c) => (form.captions?.[c] || '').trim())
    .find(Boolean) || ''

/** What a poll or a question still needs, or ''. */
export function missingIn(options, form) {
  if (!options.addon || form.manual_publish) return ''
  if (!(form.channels || []).some((c) => CAPTIONED.includes(c))) return ''
  if (!questionOf(form))
    return __('Escribe el texto de Instagram: es la pregunta.')
  return options.addon === POLL && options.poll.length < 2
    ? __('La encuesta necesita dos opciones.')
    : ''
}

/** What the post carries, a few words each, for the closed row. */
export function carried(options, groups, form, place = {}) {
  const out = []
  if (groups.story) {
    const story = form.channels.find((c) => STORIES.includes(c))
    out.push(
      isVideo(piecesOf(story, form.media)[0])
        ? __('historia con el video')
        : __('historia con la foto'),
    )
  }
  if (groups.carousel && form.media.some((m) => isVideo(m) && m.in_carousel))
    out.push(__('carrusel con el video'))
  if (groups.place && place.name && options.place) out.push(place.name)
  if (groups.people) {
    out.push(...options.collaborators.map((name) => `@${name}`))
    if (options.addon)
      out.push(options.addon === POLL ? __('encuesta') : __('pregunta'))
  }
  return out
}
