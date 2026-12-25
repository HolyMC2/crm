// «Publicación»: a share becomes a draft of Redes, or joins one of the last ones,
// and the composer opens on it. Server side: doco_marketing api/social_share.py.
// A clip goes up by the composer's own upload (composables/socialVideo.js), which
// says which network does not take it and why.
import { call } from 'frappe-ui'
import { matchTokens } from '@/vendor/muelle-shell/contracts/search'
import { formatDate } from '@/utils/display'
import { asFile, isImage, isVideo } from '@/utils/recibido'
import { light, upload } from './lugares'

const API = 'doco_marketing.api.social_share.'
const LIMIT = 12

let asked = null
/** {shops: [{name, shop_name, channels}], drafts}: where this person posts. Refused to whoever does not work in Redes. */
export function loadRedes({ fresh = false } = {}) {
  if (fresh || !asked) {
    asked = call(API + 'places')
    asked.catch(() => (asked = null))
  }
  return asked
}

const picturesWords = (count) =>
  count === 1
    ? __('1 photo', null, 'Recibido')
    : __('{0} photos', [count], 'Recibido')

/** A new post, and after it the drafts whose name, text or branch say `text`. */
export async function findDrafts(text = '') {
  const { shops, drafts } = await loadRedes()
  const branch = (name) =>
    shops.length > 1
      ? shops.find((shop) => shop.name === name)?.shop_name || ''
      : ''
  const found = drafts.filter((draft) =>
    matchTokens(text, draft.title, draft.text, branch(draft.shop)),
  )
  return [
    {
      doctype: 'Social Post',
      name: '',
      title: __('New post', null, 'Recibido'),
      icon: 'lucide-plus',
      pictures: 0,
      channels: [],
    },
    ...found.slice(0, LIMIT).map((draft) => ({
      ...draft,
      doctype: 'Social Post',
      icon: draft.video ? 'lucide-video' : 'lucide-images',
      title: draft.title || draft.text || __('No title', null, 'Recibido'),
      detail: [
        draft.pictures && picturesWords(draft.pictures),
        draft.video && __('Video', null, 'Recibido'),
        draft.status === 'Pending Approval' &&
          __('To approve', null, 'Recibido'),
        draft.scheduled_time && formatDate(draft.scheduled_time),
        branch(draft.shop),
      ]
        .filter(Boolean)
        .join(', '),
    })),
  ]
}

const refusal = (...messages) =>
  Object.assign(new Error('publicacion'), { messages })

/** Why these files do not fit in `target`, before anything goes up, or ''. */
function whyNot(files, target, most) {
  const clips = files.filter(isVideo).length
  if (clips > 1)
    return __('A post takes one video: leave one chosen.', null, 'Recibido')
  if (clips && target.video)
    return __(
      'That draft already has a video. Choose another or make a new post.',
      null,
      'Recibido',
    )
  const room = most - target.pictures
  return files.filter(isImage).length > room
    ? __(
        'A post takes {0} photos and that draft has {1}: leave {2} chosen or make a new post.',
        [most, target.pictures, Math.max(0, room)],
        'Recibido',
      )
    : ''
}

// What a first try already sent, so a second one does not send it again.
const sent = new Map()
async function sendPicture(share, file) {
  const key = `${share.id}:${file.row || file.name + file.size}`
  if (!sent.has(key)) {
    const ready = await light(file)
    if (ready.type === 'image/heic')
      throw refusal(
        __(
          '«{0}» came as HEIC, which the networks do not take. Share it as JPG.',
          [file.name],
          'Recibido',
        ),
      )
    // Meta fetches the picture by its address; the post takes the file as its own.
    sent.set(key, await upload(ready, { isPrivate: false }))
  }
  return sent.get(key)
}

const started = new Map()
async function startClip(share, file, { shop, channels, pictures }) {
  const [{ VIDEO_CHANNELS, addVideo, needsVideo, videos }, { channelName }] =
    await Promise.all([
      import('@/composables/socialVideo'),
      import('@/composables/socialCalendar'),
    ])
  const key = `${share.id}:${file.row}:${shop}`
  if (videos[started.get(key)]) return started.get(key)
  const aimed = channels.filter((channel) => needsVideo(channel, pictures))
  const { name, networks } = await addVideo(asFile(file), {
    shop,
    channels: aimed,
  })
  if (!name)
    throw Object.assign(
      refusal(
        __(
          'This video did not go up: your networks do not take it.',
          null,
          'Recibido',
        ),
        ...(aimed.length ? aimed : VIDEO_CHANNELS).map(
          (channel) => `${channelName(channel)}: ${networks[channel]}`,
        ),
      ),
      {
        // The ones that do take it, for whoever wants it there instead.
        others: VIDEO_CHANNELS.filter((c) => networks[c] === '').map(
          (value) => ({ value, label: channelName(value) }),
        ),
      },
    )
  started.set(key, name)
  return name
}

/** The page closed: a clip that no post took stops, here and on the server. */
export async function dropClips() {
  if (!started.size) return
  const names = [...started.values()]
  started.clear()
  const { dropVideo, videos } = await import('@/composables/socialVideo')
  for (const name of names) if (videos[name]) dropVideo(name)
}

/**
 * `files` and the words of `share` in a new draft of `shop`, or in the draft
 * `target`. Answers {name, title, clip}; the clip keeps going up on its own.
 * `step(n, all)` says which photo is on its way; `instead` is the network that
 * takes a clip the usual ones refused.
 */
export async function toPost(share, files, target, { shop, step, instead }) {
  const { shops } = await loadRedes()
  const branch = target.name ? target.shop : shop
  const usual = shops.find(({ name }) => name === branch)?.channels || []
  let channels = target.channels.length ? target.channels : usual
  const pictures = files.filter(isImage)
  const video = files.find(isVideo)
  const { channelsWithVideo, mostPictures, needsVideo } = await import(
    '@/composables/socialVideo'
  )
  const before = Array.from(
    { length: target.pictures + pictures.length },
    () => ({ media_type: 'Image' }),
  )
  const no = whyNot(files, target, mostPictures(channels, before))
  if (no) throw refusal(no)
  let clip = ''
  if (video) {
    channels = channelsWithVideo(channels, before)
    if (instead)
      channels = [...channels.filter((c) => !needsVideo(c, before)), instead]
    clip = await startClip(share, video, {
      shop: branch,
      channels,
      pictures: before,
    })
  }
  const media = []
  for (const [index, picture] of pictures.entries()) {
    step(index + 1, pictures.length)
    media.push({ media_file: await sendPicture(share, picture) })
  }
  if (clip) media.push({ video: clip })
  const post = await call(API + 'place', {
    // The same files of the same share are one request, however often they go.
    request_id: `${share.id}-${files.map(({ row, size }) => row?.split('/')[1] ?? size % 1000).join('_')}`,
    media: JSON.stringify(media),
    text: share.text,
    // A draft keeps its networks, unless it has none or a clip asks for its Reel.
    channels:
      target.channels.length && !clip ? undefined : JSON.stringify(channels),
    shop: branch,
    post: target.name || undefined,
  })
  for (const [key, name] of started) if (name === clip) started.delete(key)
  return { ...post, clip }
}
