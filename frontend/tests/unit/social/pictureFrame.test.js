// One crop per network in the composer: the refusal said before publishing, the shape that is
// proposed, the numbers that travel, the failed network that goes again cropped, and the
// Reel's cover from a photo. The browser's canvas is replaced: what is asked of it matters.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, reactive, ref } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'

const state = vi.hoisted(() => ({ calls: [], answers: {}, size: [1080, 2400] }))
vi.mock('frappe-ui', async () => ({
  ...(await (
    await import('../helpers/frappeUi.js')
  ).frappeUi(['FileUploadHandler', 'call', 'createResource', 'toast'])),
  call: async (url, args) => {
    state.calls.push([url.split('.').pop(), args])
    return state.answers[url.split('.').pop()]
  },
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
  FileUploadHandler: class {
    upload = async () => ({ file_url: '/files/nueva.jpg' })
  },
}))
vi.mock('@/components/ui/imageFiles', async (original) => ({
  ...(await original()),
  openImage: vi.fn(async () => ({
    source: {},
    width: state.size[0],
    height: state.size[1],
    close: () => {},
  })),
}))
vi.mock('@/components/ui/imageEdit', async (original) => ({
  ...(await original()),
  bakeEdit: vi.fn(async () => new Blob(['x'], { type: 'image/jpeg' })),
}))

import MediaEditor from '@/components/doco/social/composer/MediaEditor.vue'
import ReelCover from '@/components/doco/social/composer/ReelCover.vue'
import PublishStatusPanel from '@/components/doco/social/composer/PublishStatusPanel.vue'
import { outgoing } from '@/components/doco/social/composer/preview/networks'
import { buildPayload, mapComposerMedia } from '@/composables/socialCalendar'
import {
  fileFor,
  misfit,
  pictureHold,
  ratios,
  readCrops,
  refusedPictures,
  shapesFor,
} from '@/composables/socialFrame'

const TALL = '/files/alta.jpg'
const photo = (extra) => ({
  media_file: TALL,
  media_type: 'Image',
  crops: {},
  ...extra,
})
const one = (selector) => document.querySelector(selector)
const id = (name) => one(`[data-testid="${name}"]`)
const settle = async (n = 25) => {
  for (let i = 0; i < n; i++) {
    await Promise.resolve()
    await nextTick()
  }
}
const until = async (find) => {
  await vi.waitFor(() => {
    if (!find()) throw new Error('waiting')
  })
  await settle()
  return find()
}

let app
let host
function mount(render) {
  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp({ render })
  app.config.globalProperties.__ = globalThis.__
  app.use(
    createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/', component: { render: () => null } }],
    }),
  )
  app.mount(host)
}

let previews = 0
beforeEach(() => {
  state.calls = []
  state.answers = {}
  state.size = [1080, 2400]
  previews = 0
  URL.createObjectURL = vi.fn(() => `blob:recorte-${++previews}`)
  URL.revokeObjectURL = vi.fn()
  for (const url of Object.keys(ratios)) delete ratios[url]
  ratios[TALL] = 1080 / 2400
})
afterEach(() => {
  app?.unmount()
  host?.remove()
  app = null
  document.body.innerHTML = ''
})

describe('what each network takes', () => {
  it('refuses for Instagram alone, and says nothing of a picture it does not know', () => {
    const media = [photo({ media_file: '/files/otra.jpg' }), photo()]
    const all = ['FB Feed', 'IG Feed', 'IG Story']
    expect(
      refusedPictures(all, media).map(({ channel, n, why }) => [
        channel,
        n,
        why,
      ]),
    ).toEqual([['IG Feed', 2, 'alta']])
    expect(misfit('IG Feed', 1920 / 800)).toBe('ancha')
    expect(misfit('IG Feed', 1080 / 1350)).toBe('')
    expect(pictureHold(all, media)).toContain('forma')
    expect(pictureHold(['FB Feed', 'IG Story'], media)).toBe('')
  })

  it('gives each network its crop, and the original where there is none', () => {
    const row = photo({
      crops: { all: { file: '/files/r.jpg' }, 'FB Feed': { file: '' } },
    })
    expect(fileFor(row, 'IG Feed')).toBe('/files/r.jpg')
    expect(fileFor(row, 'FB Feed')).toBe(TALL)
    expect(fileFor(photo(), 'IG Feed')).toBe(TALL)
    const seen = outgoing('IG Feed', { media: [row], captions: {} })
    expect(seen.media[0].media_file).toBe('/files/r.jpg')
  })

  it('offers the feed shapes unless only stories show the picture', () => {
    expect(shapesFor(['IG Feed', 'IG Story'])).toEqual(['4:5', '1:1', '1.91:1'])
    expect(shapesFor(['IG Story'])).toEqual(['9:16'])
  })
})

describe('the composer', () => {
  let media
  let channels
  let editor
  async function compose(rows, chosen) {
    media = ref(rows)
    channels = ref(chosen)
    editor = ref(null)
    mount(() =>
      h(MediaEditor, {
        ref: editor,
        media: media.value,
        channels: channels.value,
        canCancel: true,
        'onUpdate:media': (rows) => (media.value = rows),
        'onUpdate:channels': (list) => (channels.value = list),
      }),
    )
    await settle()
  }
  const save = async () => {
    one('[data-ui-editor-save]').click()
    await settle()
  }

  it('says that Instagram will not take a tall photo and opens the crop on 4:5', async () => {
    await compose([photo()], ['FB Feed', 'IG Feed'])
    expect(id('picture-refused').textContent).toContain(
      'Instagram no publica la foto 1: es muy alta.',
    )
    id('frame-refused').click()
    expect(await until(() => one('[data-ui-editor-save]'))).toBeTruthy()
    expect(
      one('[data-ui-editor-shape="4:5"]').getAttribute('aria-pressed'),
    ).toBe('true')
    await save()

    const { crops, media_file } = media.value[0]
    expect(media_file).toBe(TALL)
    expect(crops.all).toMatchObject({ shape: '4:5', turns: 0, tilt: 0, w: 1 })
    expect(crops.all.h).toBeCloseTo(1350 / 2400)
    expect(id('picture-refused')).toBeNull()
    expect(one('[data-ui-editor]')).toBeNull()
  })

  it('does not let the whole photo go back while Instagram is chosen', async () => {
    await compose([photo()], ['IG Feed'])
    id('frame-refused').click()
    await until(() => one('[data-ui-editor-save]'))
    one('[data-ui-editor-tool="undo"]').click()
    await settle()
    expect(one('[data-ui-editor-hint]').textContent).toContain(
      'Instagram no la publica tan alta',
    )
    expect(one('[data-ui-editor-save]').disabled).toBe(true)
  })

  it('gives one network its own crop and leaves the rest as they were', async () => {
    await compose([photo()], ['FB Feed', 'IG Feed'])
    id('frame-0').click()
    await until(() => id('frame-for-IG Feed'))
    // nothing asked Facebook to crop: everybody's stays the original
    id('frame-for-FB Feed').click()
    await settle()
    id('frame-for-IG Feed').click()
    await settle()
    one('[data-ui-editor-shape="1:1"]').click()
    await settle()
    await save()
    expect(media.value[0].crops['IG Feed'].shape).toBe('1:1')
    expect(media.value[0].crops['FB Feed']).toBeUndefined()
  })

  it('undoes a crop back to the original', async () => {
    const kept = {
      shape: '1:1',
      turns: 0,
      tilt: 0,
      x: 0,
      y: 0.2,
      w: 1,
      h: 0.45,
    }
    await compose(
      [photo({ crops: { all: { ...kept, file: '/files/r.jpg' } } })],
      ['FB Feed'],
    )
    id('frame-0').click()
    await until(() => one('[data-ui-editor-tool="undo"]'))
    one('[data-ui-editor-tool="undo"]').click()
    await settle()
    await save()
    expect(media.value[0].crops).toEqual({})
  })

  it('walks every refused photo, one after the other', async () => {
    ratios['/files/b.jpg'] = 3
    await compose([photo(), photo({ media_file: '/files/b.jpg' })], ['IG Feed'])
    id('frame-refused').click()
    await until(() => one('[data-ui-editor-save]'))
    expect(one('[data-ui-editor-save]').textContent).toContain('Siguiente')
    state.size = [3000, 1000]
    await save()
    await until(
      () =>
        one('[data-ui-editor-shape="1.91:1"]')?.getAttribute('aria-pressed') ===
        'true',
    )
    await save()
    expect(media.value.map((m) => m.crops.all.shape)).toEqual(['4:5', '1.91:1'])
  })

  it('sends numbers and never a file, and reads them back from the post', () => {
    const crop = {
      shape: '4:5',
      turns: 1,
      tilt: -2,
      x: 0,
      y: 0.1,
      w: 1,
      h: 0.5,
    }
    const kept = JSON.stringify({ all: { ...crop, file: '/files/r.jpg' } })
    const rows = mapComposerMedia({ media: [photo({ crops: kept })] })
    expect(fileFor(rows[0])).toBe('/files/r.jpg')
    const form = { channels: [], captions: {}, media: rows }
    expect(buildPayload(form, 'Draft').media[0].crops).toEqual({ all: crop })
    expect(readCrops('no')).toEqual({})
  })
})

describe('a network that already refused the photo', () => {
  it('crops it there and «Reintentar» sends the crop', async () => {
    const refused = {
      channel: 'IG Feed',
      status: 'Failed',
      state: 'failed',
      caption: 'Hola',
      why: 'Instagram no acepta la forma de la foto.',
      next: 'Recórtala en la publicación y toca Reintentar.',
      can_retry: true,
      fix_crop: true,
    }
    const answer = (row) => ({
      status: 'Partially Published',
      can_publish: true,
      channels: [row],
      held: null,
    })
    state.answers.state = answer(refused)
    state.answers.retry = answer({ ...refused, state: 'sending' })
    const post = reactive({
      name: 'SP-1',
      status: 'Partially Published',
      media: [photo()],
      channelStates: [{ channel: 'IG Feed', status: 'Failed' }],
    })
    const asked = vi.fn()
    mount(() => h(PublishStatusPanel, { post, onCrop: asked }))
    await settle()
    expect(id('retry-IG Feed')).toBeNull()
    id('crop-IG Feed').click()
    expect(asked).toHaveBeenCalledWith('IG Feed')

    const crop = {
      shape: '4:5',
      turns: 0,
      tilt: 0,
      x: 0,
      y: 0.2,
      w: 1,
      h: 0.5625,
    }
    post.media = [
      photo({ crops: { 'IG Feed': { ...crop, preview: 'blob:x' } } }),
    ]
    await settle()
    id('retry-IG Feed').click()
    await settle()
    const [, args] = state.calls.find(([method]) => method === 'retry')
    expect(JSON.parse(args.crops)).toEqual({ [TALL]: crop })
  })
})

describe("a Reel's cover from a photo", () => {
  const video = { media_file: '/files/v.mp4', media_type: 'Video', crops: {} }
  it('takes one of the post, upright, and gives it back as the cover', async () => {
    state.size = [1600, 1600]
    const chosen = vi.fn()
    const props = {
      row: video,
      media: [photo(), video],
      channels: ['IG Reel'],
      last: 10,
      clock: String,
      onPhoto: chosen,
    }
    mount(() => h(ReelCover, props))
    await settle()
    id('cover-photo').click()
    await settle()
    id('cover-from-0').click()
    await until(() => one('[data-ui-editor-save]'))
    one('[data-ui-editor-save]').click()
    await settle()
    expect(chosen.mock.calls[0][0]).toMatchObject({
      shape: '9:16',
      source: TALL,
    })
  })

  it('shows it on the reel and not on a story, and offers it only for a reel', async () => {
    const row = {
      ...video,
      crops: { cover: { file: '/files/p.jpg', source: TALL } },
    }
    const form = { media: [row], captions: {} }
    expect(outgoing('IG Reel', form).media[0].poster).toBe('/files/p.jpg')
    expect(outgoing('IG Story', form).media[0].poster).toBe('')
    mount(() =>
      h(ReelCover, {
        row: video,
        channels: ['IG Story'],
        last: 9,
        clock: String,
      }),
    )
    await settle()
    expect(id('cover-photo')).toBeNull()
  })
})
