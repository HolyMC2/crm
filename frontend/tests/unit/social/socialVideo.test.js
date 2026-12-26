// A person's video in the composer: read from its header, sent in pieces that go on
// after a cut, refused before it travels, and holding the post until it is ready.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, ref } from 'vue'

const state = vi.hoisted(() => ({ call: vi.fn(), answers: vi.fn() }))
vi.mock('frappe-ui', async () => ({
  ...(await (
    await import('../helpers/frappeUi.js')
  ).frappeUi(['FileUploadHandler', 'call', 'createResource', 'toast'])),
  call: (...args) => state.call(...args),
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
  FileUploadHandler: class {},
}))
vi.mock('@/utils/signal', () => ({
  serverAnswers: () => state.answers(),
  signalBack: () => state.back,
}))

import MediaEditor from '@/components/doco/social/composer/MediaEditor.vue'
import {
  addVideo,
  carriesVideo,
  channelsWithVideo,
  dropUnsaved,
  mostPictures,
  piecesOf,
  resumeVideo,
  retryVideo,
  sentPercent,
  videoHold,
  videoPlan,
  videos,
} from '@/composables/socialVideo'
import { buildPayload, mapComposerMedia } from '@/composables/socialCalendar'
import { nextStep } from '@/composables/socialDaily'
import { readVideoFacts } from '@/utils/videoFacts'

const API = 'doco_marketing.api.social_media.'
const PICTURE = { media_file: '/files/a.jpg', media_type: 'Image' }
const OK = { 'FB Reel': '', 'FB Story': '', 'IG Reel': '', 'IG Story': '' }
const clip = (over) => ({
  media_file: '',
  media_type: 'Video',
  video: 'v1',
  cover_second: 0,
  ...over,
})
const settle = async (n = 12) => {
  for (let i = 0; i < n; i++) {
    await Promise.resolve()
    await nextTick()
  }
}

/** A MOV a phone writes: the pictures first, the header at the end. */
function movie({ seconds, width, height, turned }) {
  const box = (kind, ...parts) => {
    const body = parts.flat()
    const size = body.length + 8
    return [
      ...[24, 16, 8, 0].map((s) => (size >> s) & 255),
      ...[...kind].map((c) => c.charCodeAt(0)),
      ...body,
    ]
  }
  const u32 = (...values) =>
    values.flatMap((v) => [24, 16, 8, 0].map((s) => (v >>> s) & 255))
  const one = 0x10000
  const matrix = turned
    ? [0, one, 0, -one, 0, 0, height * one, 0, 0x40000000]
    : [one, 0, 0, 0, one, 0, 0, 0, 0x40000000]
  const tkhd = box(
    'tkhd',
    u32(0, 0, 0, 1, 0, 0, 0, 0, 0, 0),
    u32(...matrix, width * one, height * one),
  )
  const bytes = [
    ...box('ftyp', u32(0, 0)),
    ...box('mdat', new Array(500).fill(7)),
    ...box(
      'moov',
      box('mvhd', u32(0, 0, 0, 600, seconds * 600)),
      box('trak', tkhd),
    ),
  ]
  return new File([new Uint8Array(bytes)], 'IMG_0001.mov')
}

class FakeXhr {
  static sent = []
  static script = []
  upload = {}
  open(method, url) {
    this.url = url
  }
  setRequestHeader() {}
  abort() {
    this.onabort?.()
  }
  send(form) {
    const offset = Number(form.get('offset'))
    const size = form.get('file').size
    FakeXhr.sent.push({ offset, size })
    const step = FakeXhr.script.shift()
    this.upload.onprogress?.({ loaded: size / 2 })
    Promise.resolve().then(() => {
      if (step === 'cut') return this.onerror()
      this.status = step.status || 200
      this.responseText = JSON.stringify(step.body || { message: step })
      this.onload()
    })
  }
}

let app
let root
beforeEach(() => {
  FakeXhr.sent = []
  FakeXhr.script = []
  vi.stubGlobal('XMLHttpRequest', FakeXhr)
  URL.createObjectURL = vi.fn(() => 'blob:clip')
  URL.revokeObjectURL = vi.fn()
  state.call.mockReset()
  state.answers.mockReset().mockResolvedValue(true)
  state.back = Promise.resolve()
  for (const name of Object.keys(videos)) delete videos[name]
})
afterEach(() => {
  app?.unmount()
  root?.remove()
  app = null
  vi.unstubAllGlobals()
})

describe('the header of a video', () => {
  it('gives its length and its size held upright, without playing it', async () => {
    const play = vi.fn()
    const lying = { seconds: 12, width: 1920, height: 1080 }
    expect(
      await readVideoFacts(movie({ ...lying, turned: true }), { play }),
    ).toEqual({ seconds: 12, width: 1080, height: 1920 })
    expect(await readVideoFacts(movie(lying), { play })).toEqual(lying)
    expect(play).not.toHaveBeenCalled()
    play.mockResolvedValue(null)
    expect(
      await readVideoFacts(new File(['x'.repeat(90)], 'a.webm'), { play }),
    ).toBeNull()
    expect(play).toHaveBeenCalledOnce()
  })
})

describe('what each network does with the video', () => {
  it('a feed keeps its pictures and gets its Reel beside it, or gives it its place', () => {
    const both = ['FB Feed', 'IG Feed', 'IG Story']
    expect(channelsWithVideo(both, [PICTURE])).toEqual([
      'FB Feed',
      'FB Reel',
      'IG Feed',
      'IG Reel',
      'IG Story',
    ])
    expect(channelsWithVideo(both, [])).toEqual([
      'FB Reel',
      'IG Reel',
      'IG Story',
    ])
    expect(channelsWithVideo([], [])).toEqual([])
  })

  it('says what each one publishes and why one cannot', () => {
    const no = { ...OK, 'IG Story': 'Dura 1:20 y admite hasta 1:00.' }
    const said = (media, networks) =>
      videoPlan(['FB Feed', 'IG Feed', 'IG Reel', 'IG Story'], media, networks)
    expect(said([PICTURE, clip()], no).map((p) => [p.ok, p.text])).toEqual([
      [true, 'Lleva las fotos'],
      [true, 'Lleva las fotos'],
      [true, 'Lleva el video'],
      [true, 'Lleva la foto'],
    ])
    expect(said([clip()], no).map((p) => [p.ok, p.text])).toEqual([
      [true, 'Sale solo el texto'],
      [false, 'Necesita una foto'],
      [true, 'Lleva el video'],
      [false, 'Dura 1:20 y admite hasta 1:00.'],
    ])
    expect(carriesVideo('IG Story', [PICTURE])).toBe(false)
  })

  it('a story takes the chosen piece, then the video that fits, then the first photo', () => {
    const long = { 'FB Story': '', 'IG Story': 'Dura 1:20' }
    const second = { ...PICTURE, media_file: '/files/b.jpg' }
    const told = (media, channel = 'IG Story', networks = OK) =>
      piecesOf(channel, media, networks)[0]
    const video = clip()
    expect(told([PICTURE, video])).toBe(video)
    expect(told([PICTURE, video], 'IG Story', long)).toBe(PICTURE)
    expect(told([PICTURE, video], 'FB Story', long)).toBe(video)
    const chosen = { ...second, to_story: 1 }
    expect(told([PICTURE, chosen, video])).toBe(chosen)
    const forced = clip({ to_story: 1 })
    expect(told([PICTURE, forced], 'IG Story', long)).toBe(forced)
    expect(told([])).toBeUndefined()
  })

  it('the carousel of Instagram takes the video when asked, and the photos each feed takes', () => {
    const mixed = [PICTURE, clip({ in_carousel: 1 })]
    expect(piecesOf('IG Feed', mixed)).toEqual(mixed)
    expect(piecesOf('FB Feed', mixed)).toEqual([PICTURE])
    expect(videoPlan(['IG Feed'], mixed, OK)[0].text).toBe(
      'Lleva las fotos y el video',
    )
    expect(mostPictures(['IG Feed'], [PICTURE])).toBe(20)
    expect(mostPictures(['IG Feed'], mixed)).toBe(19)
    expect(mostPictures(['IG Feed', 'FB Feed'], mixed)).toBe(10)
    expect(mostPictures([], [])).toBe(10)
    const eleven = Array(11).fill(PICTURE)
    expect(videoHold(eleven, ['IG Feed'])).toBe('')
    expect(videoHold(eleven, ['IG Feed', 'FB Feed'])).toContain(
      'FB Feed lleva hasta 10 fotos',
    )
  })

  it('holds the post until the video is ready and fits', () => {
    const hold = (channels = ['FB Reel'], manual) =>
      videoHold([clip()], channels, manual)
    expect(videoHold([PICTURE], ['FB Feed'])).toBe('')
    expect(hold()).toContain('preparando')
    videos.v1 = { name: 'v1', state: 'Uploading' }
    expect(hold()).toContain('subiendo')
    videos.v1 = { name: 'v1', state: 'Failed' }
    expect(hold()).toContain('no quedó listo')
    expect(hold(['FB Reel'], 1)).toBe('')
    videos.v1 = {
      name: 'v1',
      state: 'Ready',
      networks: { 'FB Reel': 'Dura 2:05' },
    }
    expect(hold()).toBe('FB Reel: Dura 2:05')
    expect(hold(['IG Reel'])).toBe('')
    expect(hold(['FB Feed'])).toContain('Ninguna de tus redes')
  })

  it('travels with the post, and a post with only a video has its next step', () => {
    const chosen = { cover_second: 2.5, to_story: 1, in_carousel: 1 }
    const doc = { media: [{ ...clip(chosen), idx: 1 }] }
    const media = mapComposerMedia(doc)
    const form = { channels: [], captions: {}, media }
    expect(buildPayload(form, 'Draft').media[0]).toMatchObject({
      video: 'v1',
      ...chosen,
      seq: 0,
    })
    expect(nextStep({ name: 'SP-1', status: 'Draft', media }).key).toBe(
      'enviar',
    )
  })
})

describe('an upload', () => {
  const file = movie({ seconds: 12, width: 1080, height: 1920 })
  const server = (over) => ({
    name: 'v1',
    state: 'Uploading',
    received: 0,
    size: file.size,
    chunk: 200,
    networks: OK,
    ...over,
  })

  it('cut half way goes on from the byte the server has', async () => {
    state.call.mockResolvedValue(server())
    state.answers.mockResolvedValue(false)
    let back
    state.back = new Promise((resolve) => (back = resolve))
    FakeXhr.script = [
      server({ received: 200 }),
      'cut',
      server({ received: 400 }),
      server({ received: 600 }),
      server({ received: file.size, state: 'Queued' }),
    ]
    await addVideo(file, { shop: 'Centro', channels: ['FB Reel'] })
    expect(state.call).toHaveBeenCalledWith(API + 'start_video', {
      file_name: 'IMG_0001.mov',
      size: file.size,
      seconds: 12,
      width: 1080,
      height: 1920,
      channels: '["FB Reel"]',
      shop: 'Centro',
    })
    await settle()
    expect(videos.v1.signal).toBe('waiting')
    expect(sentPercent(videos.v1)).toBe(Math.floor((200 / file.size) * 100))
    back()
    await settle(30)
    expect(videos.v1.state).toBe('Queued')
    expect(FakeXhr.sent.map((s) => s.offset)).toEqual([0, 200, 200, 400, 600])
    expect(FakeXhr.sent.at(-1).size).toBe(file.size - 600)
  })

  it('stops after five tries with the server up, and «Reintentar» goes on', async () => {
    state.call.mockResolvedValue(server())
    FakeXhr.script = Array(5).fill('cut')
    await addVideo(file, { shop: '', channels: [] })
    await settle(40)
    expect(videos.v1.signal).toBe('stopped')
    FakeXhr.script = [server({ received: file.size, state: 'Queued' })]
    await retryVideo('v1')
    await settle()
    expect(videos.v1.state).toBe('Queued')
  })

  it('a refusal says the reason and is not repeated', async () => {
    state.call.mockResolvedValue(server())
    const words = JSON.stringify([
      JSON.stringify({ message: 'No autorizado.' }),
    ])
    FakeXhr.script = [{ status: 403, body: { _server_messages: words } }]
    await addVideo(file, { shop: '', channels: [] })
    await settle()
    expect(videos.v1).toMatchObject({
      signal: 'refused',
      error: 'No autorizado.',
    })
    expect(FakeXhr.sent).toHaveLength(1)
  })

  it('left half way another day takes only the same file', async () => {
    videos.v1 = server({ received: 400 })
    expect(resumeVideo('v1', new File(['otro'], 'IMG_0001.mov'))).toBe(false)
    FakeXhr.script = [server({ received: file.size, state: 'Queued' })]
    expect(resumeVideo('v1', file)).toBe(true)
    await settle()
    expect(FakeXhr.sent[0].offset).toBe(400)
  })

  it('goes away with a composer closed without saving, and stays when a post has it', async () => {
    state.call.mockResolvedValue(server())
    FakeXhr.script = [server({ received: file.size, state: 'Queued' })]
    await addVideo(file, { shop: '', channels: [] })
    await settle()
    state.call.mockResolvedValue({ dropped: false })
    await dropUnsaved([clip()])
    expect(videos.v1).toBeTruthy()
    state.call.mockResolvedValue({ dropped: true })
    await dropUnsaved([clip()])
    expect(videos.v1).toBeUndefined()
  })
})

describe('the composer', () => {
  const file = movie({ seconds: 125, width: 1080, height: 1920 })
  let media
  let channels

  function mount(rows, chosen) {
    media = ref(rows)
    channels = ref(chosen)
    root = document.createElement('div')
    document.body.append(root)
    app = createApp({
      render: () =>
        h(MediaEditor, {
          media: media.value,
          channels: channels.value,
          shop: 'Centro',
          canCancel: true,
          'onUpdate:media': (v) => (media.value = v),
          'onUpdate:channels': (v) => (channels.value = v),
        }),
    })
    app.config.globalProperties.__ = globalThis.__
    app.mount(root)
  }
  const at = (id) => root.querySelector(`[data-testid="${id}"]`)

  async function pick() {
    const input = at('video-input')
    Object.defineProperty(input, 'files', { value: [file], configurable: true })
    input.dispatchEvent(new Event('change', { bubbles: true }))
    await vi.waitFor(() =>
      expect(at('add-video')?.disabled ?? false).toBe(false),
    )
    await settle()
  }

  it('refuses before a byte travels, says why, and offers the network that takes it', async () => {
    const why = 'Dura 2:05 y admite hasta 1:30.'
    const networks = { 'FB Reel': why, 'IG Reel': '', 'IG Story': 'Dura 2:05' }
    state.call.mockResolvedValue({ name: null, networks })
    mount([PICTURE], ['FB Feed'])
    await pick()
    expect(at('video-refused').textContent).toContain(`FB Reel: ${why}`)
    expect(FakeXhr.sent).toHaveLength(0)
    expect(media.value).toEqual([PICTURE])
    expect(channels.value).toEqual(['FB Feed'])

    state.call.mockResolvedValue({
      name: 'v1',
      state: 'Uploading',
      received: 0,
      size: file.size,
      networks,
    })
    FakeXhr.script = [{ name: 'v1', state: 'Queued', received: file.size }]
    at('video-refused').querySelector('button').click()
    await vi.waitFor(() => expect(at('video-card')).toBeTruthy())
    expect(channels.value).toEqual(['FB Feed', 'IG Reel'])
    expect(media.value.map((m) => m.media_type)).toEqual(['Image', 'Video'])
  })

  it('shows the finished file when the browser only plays the sound of the picked one', async () => {
    videos.v1 = {
      name: 'v1',
      state: 'Ready',
      seconds: 12,
      url: '/files/video-1.mp4',
      preview: 'blob:clip',
      networks: OK,
    }
    mount([clip({ media_file: '/files/video-1.mp4' })], ['FB Reel'])
    await vi.dynamicImportSettled()
    await settle()
    const meta = (width) => {
      const video = root.querySelector('video')
      Object.defineProperty(video, 'videoWidth', { value: width })
      video.dispatchEvent(new Event('loadedmetadata'))
    }
    meta(0)
    await settle()
    const shown = () => root.querySelector('video')?.getAttribute('src')
    expect(shown()).toBe('/files/video-1.mp4')
    meta(1080)
    await settle()
    expect(shown()).toBe('/files/video-1.mp4')
    root.querySelector('video').dispatchEvent(new Event('error'))
    await settle()
    expect(at('video-card').textContent).toContain('no puede reproducirlo')
  })

  it('plays the video, keeps the cover, follows the preparation and gives the post its file', async () => {
    vi.useFakeTimers()
    try {
      videos.v1 = {
        name: 'v1',
        state: 'Converting',
        progress: 40,
        seconds: 12,
        width: 1080,
        height: 1920,
        preview: 'blob:clip',
        networks: OK,
      }
      state.call.mockResolvedValue({
        v1: { name: 'v1', state: 'Ready', url: '/files/video-1.mp4' },
      })
      mount([PICTURE, clip()], ['FB Feed', 'FB Reel'])
      await vi.dynamicImportSettled()
      await settle()
      expect(at('add-video')).toBe(null)
      expect(root.querySelector('video').getAttribute('src')).toBe('blob:clip')
      expect(at('video-status').textContent).toContain(
        'Preparando el video, 40 %',
      )
      expect(at('video-networks').textContent).toContain('Lleva las fotos')
      const cover = at('video-cover')
      cover.value = '3.5'
      cover.dispatchEvent(new Event('input', { bubbles: true }))
      await settle()
      expect(media.value[1].cover_second).toBe(3.5)
      await vi.advanceTimersByTimeAsync(2600)
      expect(media.value[1].media_file).toBe('/files/video-1.mp4')
      expect(at('video-status')).toBe(null)
      state.call.mockClear()
      await vi.advanceTimersByTimeAsync(9000)
      expect(state.call).not.toHaveBeenCalled()
      at('video-remove').click()
      await settle()
      expect(media.value).toHaveLength(2)
      at('video-remove').click()
      await settle()
      expect(media.value).toEqual([PICTURE])
    } finally {
      vi.useRealTimers()
    }
  })
})
