// A person's video on its way to a post (Redes): checked before it travels, sent in
// pieces that go on where a lost signal cut them, followed while the server prepares
// it. The state lives here and not in the composer, so closing the composer or going to
// another page does not stop an upload.
// Server side: doco_marketing api/social_media.py and services/social/video*.py.
import { reactive } from 'vue'
import { call } from 'frappe-ui'
import { errorText } from '@/utils/errorText'
import { serverAnswers, signalBack } from '@/utils/signal'
import { readVideoFacts } from '@/utils/videoFacts'

const API = 'doco_marketing.api.social_media.'
const STILL_MS = 45000
const TRIES = 5
const PIECE = 2 * 1024 * 1024

/** name → what the server says of the video, with this browser's side of it: `sent`, `signal` ('sending' | 'waiting' | 'stopped' | 'refused') and `preview`. */
export const videos = reactive({})
const files = new Map()
const running = new Map()

export const STORIES = ['FB Story', 'IG Story']
export const REELS = ['FB Reel', 'IG Reel']
export const VIDEO_CHANNELS = ['FB Reel', 'FB Story', 'IG Reel', 'IG Story']
const REEL_FOR = { 'FB Feed': 'FB Reel', 'IG Feed': 'IG Reel' }
export const FEED_OF = { 'FB Reel': 'FB Feed', 'IG Reel': 'IG Feed' }
// Pieces in one post; the server's limit (doco_marketing services/social/pieces.py).
const MOST = { 'FB Feed': 10, 'IG Feed': 20 }

export const isVideo = (row) => row?.media_type === 'Video'
const hasPictures = (media) => (media || []).some((m) => !isVideo(m))

function aimedAt(channel, media) {
  return (media || []).filter((m) => {
    const only = (m.channels || []).map((t) => t.social_channel)
    return !only.length || only.includes(channel)
  })
}

/** Why each network does not take the post's own video: {channel: reason}. */
const refusals = (media) =>
  videos[(media || []).find(isVideo)?.video]?.networks || {}

/** What `channel` publishes of the post, in order: the rule of the server's pieces.py. */
export function piecesOf(channel, media, networks = refusals(media)) {
  const rows = aimedAt(channel, media)
  const video = rows.find(isVideo)
  const pictures = rows.filter((m) => !isVideo(m))
  if (REELS.includes(channel)) return video ? [video] : []
  if (STORIES.includes(channel)) {
    const chosen = rows.find((m) => m.to_story)
    const takesIt = video && (!pictures.length || !networks[channel])
    const piece = chosen || (takesIt ? video : pictures[0])
    return piece ? [piece] : []
  }
  if (channel === 'IG Feed' && pictures.length)
    return rows.filter((m) => !isVideo(m) || m.in_carousel)
  return pictures
}

/** Whether this channel publishes the video. */
export const carriesVideo = (channel, media, networks) =>
  piecesOf(channel, media, networks).some(isVideo)

/** Whether a video this channel refuses is of no use there: a story with a photo goes out with it. */
export const needsVideo = (channel, media) =>
  REELS.includes(channel) || (STORIES.includes(channel) && !hasPictures(media))

/** How many photos the chosen feeds take, the video of a carousel counted. */
export function mostPictures(channels, media) {
  const feeds = channels.filter((c) => MOST[c])
  if (!feeds.length) return MOST['FB Feed']
  const room = feeds.map(
    (c) => MOST[c] - (carriesVideo(c, media) && c === 'IG Feed' ? 1 : 0),
  )
  return Math.min(...room)
}

/** The channels once a video joins the post: a feed keeps its pictures and gets its Reel beside it; with no picture the Reel takes its place. */
export function channelsWithVideo(channels, media) {
  const out = []
  for (const channel of channels) {
    const reel = REEL_FOR[channel]
    if (!reel || hasPictures(media)) out.push(channel)
    if (reel) out.push(reel)
  }
  return [...new Set(out)]
}

/** What each chosen channel publishes of a post with a video: [{ channel, ok, text }]. */
export function videoPlan(channels, media, networks = {}) {
  return channels.map((channel) => {
    const pieces = piecesOf(channel, media, networks)
    if (pieces.some(isVideo)) {
      const why = networks[channel]
      const both = pieces.length > 1
      return {
        channel,
        ok: !why,
        text:
          why ||
          (both ? __('Lleva las fotos y el video') : __('Lleva el video')),
      }
    }
    if (STORIES.includes(channel))
      return { channel, ok: true, text: __('Lleva la foto') }
    if (pieces.length) return { channel, ok: true, text: __('Lleva las fotos') }
    return channel === 'IG Feed'
      ? { channel, ok: false, text: __('Necesita una foto') }
      : { channel, ok: true, text: __('Sale solo el texto') }
  })
}

/** Why the post cannot be programmed or published yet because of its pictures or its video, or ''. */
export function videoHold(media, channels, manual = false) {
  if (manual) return ''
  const full = channels.find((c) => piecesOf(c, media).length > MOST[c])
  if (full)
    return __('{0} lleva hasta {1} fotos: quita fotos o quita {0}.', [
      full,
      MOST[full],
    ])
  const row = (media || []).find((m) => isVideo(m) && m.video)
  if (!row) return ''
  const video = videos[row.video]
  const state = video?.state || (row.media_file ? 'Ready' : 'Queued')
  if (state === 'Failed')
    return __('El video no quedó listo: reintenta o cámbialo.')
  if (state === 'Uploading')
    return __('El video todavía se está subiendo. El borrador sí se guarda.')
  if (state !== 'Ready')
    return __('El video se está preparando. El borrador sí se guarda.')
  if (channels.length && !channels.some((c) => carriesVideo(c, media)))
    return __('Ninguna de tus redes lleva el video: agrega FB Reel o IG Reel.')
  const no = videoPlan(channels, media, video?.networks).find((p) => !p.ok)
  return no ? `${no.channel}: ${no.text}` : ''
}

/** Percent of the bytes that arrived, counting the ones on their way. */
export function sentPercent(video) {
  const sent = Math.max(video?.received || 0, video?.sent || 0)
  return video?.size ? Math.min(99, Math.floor((sent / video.size) * 100)) : 0
}

/** Check a picked file and start sending it. Answers { name, networks }; without a name, no network of `channels` takes it. */
export async function addVideo(file, { shop, channels }) {
  const facts = await readVideoFacts(file)
  const answer = await call(API + 'start_video', {
    file_name: file.name,
    size: file.size,
    ...facts,
    channels: JSON.stringify(channels),
    shop: shop || undefined,
  })
  if (answer.name) {
    videos[answer.name] = answer
    attach(answer.name, file)
  }
  return answer
}

function attach(name, file) {
  files.set(name, file)
  videos[name].preview = URL.createObjectURL(file)
  send(name)
}

/** Go on with an upload another visit left half way: the same file, by its size. */
export function resumeVideo(name, file) {
  if (file.size !== videos[name]?.size) return false
  attach(name, file)
  return true
}

/** «Reintentar»: the upload, now, or a preparation that failed. */
export async function retryVideo(name) {
  const video = videos[name]
  if (!video) return
  if (video.state !== 'Uploading')
    merge(await call(API + 'retry_video', { name }))
  else if (running.has(name)) serverAnswers()
  else send(name)
}

function forget(name) {
  running.get(name)?.abort?.()
  files.delete(name)
  if (videos[name]?.preview) URL.revokeObjectURL(videos[name].preview)
  delete videos[name]
}

// One that stays behind is removed by the server's daily sweep.
const dropOnServer = (name) =>
  call(API + 'drop_video', { name }).catch(() => null)

/** Take the video off this browser and, when no saved post has it, off the server. */
export function dropVideo(name) {
  forget(name)
  dropOnServer(name)
}

/** The composer closed: the videos of this visit that no saved post has go away; one a post has goes on. */
export async function dropUnsaved(media) {
  for (const { video } of media || [])
    if (files.has(video) && (await dropOnServer(video))?.dropped) forget(video)
}

/** Read again the state of these videos. */
export async function refreshVideos(names) {
  const rows = await call(API + 'video_state', { names: JSON.stringify(names) })
  for (const row of Object.values(rows || {})) merge(row)
}

/** Ask the server to write down what is said in the video; its state comes with the rest. */
export async function hearVideo(name) {
  merge(await call(API + 'hear_video', { name }))
}

/** A copy of the video with these phrases on it, on its way: the copy, by its own name. */
export async function subtitleVideo(name, phrases) {
  const made = await call(API + 'subtitle_video', {
    name,
    phrases: JSON.stringify(phrases),
  })
  merge(made)
  return made
}

export const isSettled = (video) => ['Ready', 'Failed'].includes(video?.state)

function merge(row) {
  if (row?.name) videos[row.name] = { ...videos[row.name], ...row }
}

async function send(name) {
  if (running.has(name)) return
  running.set(name, {})
  try {
    let left = TRIES
    while (videos[name]?.state === 'Uploading' && files.has(name)) {
      videos[name].signal = 'sending'
      const from = videos[name].received
      try {
        merge(await sendPiece(name, from))
        if (videos[name]?.received !== from) left = TRIES
        else if (--left <= 0) throw new Error()
      } catch (error) {
        if (!videos[name]) return
        videos[name].sent = 0
        if (error.status >= 400 && error.status < 500) {
          videos[name].signal = 'refused'
          videos[name].error = errorText(
            error,
            __('No se pudo subir el video.'),
          )
          return
        }
        videos[name].signal = 'waiting'
        if (await serverAnswers()) {
          if (--left <= 0) {
            videos[name].signal = 'stopped'
            return
          }
        } else await signalBack()
      }
    }
  } finally {
    running.delete(name)
  }
}

function sendPiece(name, from) {
  const form = new FormData()
  form.append('name', name)
  form.append('offset', String(from))
  form.append(
    'file',
    files.get(name).slice(from, from + (videos[name].chunk || PIECE)),
    'piece',
  )
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    running.set(name, xhr)
    xhr.open('POST', `/api/method/${API}put_chunk`)
    xhr.setRequestHeader('Accept', 'application/json')
    xhr.setRequestHeader('X-Frappe-CSRF-Token', window.csrf_token || '')
    const lost = () => {
      clearTimeout(still)
      reject(new TypeError('Failed to fetch'))
    }
    // bytes that stop moving, not a slow line, are a lost connection
    let still = 0
    const moving = () => {
      clearTimeout(still)
      still = setTimeout(() => xhr.abort(), STILL_MS)
    }
    if (xhr.upload)
      xhr.upload.onprogress = (e) => {
        moving()
        if (videos[name]) videos[name].sent = from + e.loaded
      }
    xhr.onerror = lost
    xhr.onabort = lost
    xhr.onload = () => {
      clearTimeout(still)
      let answer = null
      try {
        answer = JSON.parse(xhr.responseText)
      } catch {
        // a proxy's page instead of an answer: the status says enough
      }
      if (xhr.status === 200 && answer?.message) return resolve(answer.message)
      reject(
        Object.assign(new Error(), {
          status: xhr.status,
          messages: serverMessages(answer),
        }),
      )
    }
    xhr.send(form)
    moving()
  })
}

function serverMessages(answer) {
  try {
    return JSON.parse(answer?._server_messages || '[]').map(
      (m) => JSON.parse(m).message,
    )
  } catch {
    return []
  }
}

globalThis.addEventListener?.('beforeunload', (event) => {
  if ([...files.keys()].some((name) => videos[name]?.state === 'Uploading'))
    event.preventDefault()
})
