// What each network does with a post: the picture or video it takes, how it frames it, where
// it cuts the text, and what the Instagram profile keeps of it. Pure: the previews only draw
// what these answer. Which pieces go out is socialVideo.js's `piecesOf`; the text repeats
// doco_marketing's publishers (services/social/publishers/facebook.py and instagram.py).
import { FEED_RANGE, TOLERANCE, framed } from '@/composables/socialFrame'
import { STORIES, isVideo, piecesOf } from '@/composables/socialVideo'

export { isVideo }

/** The networks with a preview, in the order they are offered. */
export const NETWORKS = [
  { channel: 'FB Feed', label: () => __('Facebook') },
  { channel: 'IG Feed', label: () => __('Instagram') },
  { channel: 'IG Reel', label: () => __('Reel de Instagram') },
  { channel: 'IG Story', label: () => __('Historia de Instagram') },
  { channel: 'FB Reel', label: () => __('Reel de Facebook') },
  { channel: 'FB Story', label: () => __('Historia de Facebook') },
]
/** What Instagram puts on the profile: a story never goes there. */
export const PROFILE_CHANNELS = ['IG Feed', 'IG Reel']

// Text before «más». Meta's Ads Guide, «Texto principal» of each placement:
// https://www.facebook.com/business/ads-guide/update/image/instagram-feed (125),
// …/image/facebook-feed (50 to 150), …/video/instagram-reels (44). Meta gives no number of
// lines; those are an estimate, for a text with line breaks.
const REEL_TEXT = { chars: 44, lines: 1 }
const TEXT = {
  'FB Feed': { chars: 150, lines: 5 },
  'IG Feed': { chars: 125, lines: 3 },
  'IG Reel': REEL_TEXT,
  'FB Reel': REEL_TEXT,
}
/** Percent of a reel or a story that the app's own buttons and texts cover (same guide, …/video/instagram-reels and …/image/instagram-story). */
export const COVERED = { top: 14, bottom: 35, side: 6 }

// https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/media
// («Image Specifications», `caption`).
const [TALLEST, WIDEST] = FEED_RANGE
const MAX_TEXT = 2200
const MAX_HASHTAGS = 30

/** A reel and a story fill a phone. */
export const FULL_SCREEN = 9 / 16

/** What the publisher sends to `channel`: { text, media }. A network with no text of its own sends the title. */
export function outgoing(channel, form) {
  return {
    // No network takes a text on a story.
    text: STORIES.includes(channel)
      ? ''
      : (form.captions?.[channel] || form.title || '').trim(),
    media: piecesOf(channel, form.media).map((row) => framed(row, channel)),
  }
}

/** The text as `channel` shows it before «más»: { text, cut }. */
export function shownText(channel, value) {
  const full = String(value || '').trim()
  const limit = TEXT[channel]
  if (!limit) return { text: full, cut: false }
  let text = full.split('\n').slice(0, limit.lines).join('\n')
  // by glyph, so an emoji is never split in two
  const glyphs = Array.from(text)
  if (glyphs.length > limit.chars) {
    const head = glyphs.slice(0, limit.chars + 1).join('')
    const space = head.search(/\s\S*$/)
    text =
      space > 0 ? head.slice(0, space) : glyphs.slice(0, limit.chars).join('')
  }
  text = text.trimEnd()
  return { text, cut: text.length < full.length }
}

/** The frame of an Instagram post, width over height: the first picture's shape within what Instagram takes; the rest of a carousel is cropped to it. */
export function feedRatio(first) {
  return first ? Math.min(WIDEST, Math.max(TALLEST, first)) : 1
}

/** The frame of the only photo of a Facebook post: its own shape, cropped when it is taller than 4:5. */
export function facebookRatio(first) {
  return first ? Math.max(TALLEST, first) : TALLEST
}

/** The site of a link, as Facebook's card names it. */
export function siteOf(href) {
  try {
    return new URL(href).hostname
  } catch {
    return href || ''
  }
}

/** Why Instagram would refuse this post, in the worker's words and with what to do. */
export function refusals(channel, { text, media }, ratio) {
  if (!PROFILE_CHANNELS.includes(channel)) return []
  const out = []
  if (channel === 'IG Feed' && media.length && ratio) {
    if (ratio < TALLEST * (1 - TOLERANCE))
      out.push(
        __(
          'Instagram no publica una foto más alta que 4:5. Recórtala antes de publicar.',
        ),
      )
    if (ratio > WIDEST * (1 + TOLERANCE))
      out.push(
        __(
          'Instagram no publica una foto más ancha que 1.91:1. Recórtala antes de publicar.',
        ),
      )
  }
  const size = Array.from(text).length
  if (size > MAX_TEXT)
    out.push(
      __('Instagram acepta {0} caracteres y este texto tiene {1}.', [
        MAX_TEXT,
        size,
      ]),
    )
  const tags = (text.match(/#[\p{L}\p{N}_]+/gu) || []).length
  if (tags > MAX_HASHTAGS)
    out.push(
      __('Instagram acepta {0} hashtags y este texto tiene {1}.', [
        MAX_HASHTAGS,
        tags,
      ]),
    )
  return out
}
