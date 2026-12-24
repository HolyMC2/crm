import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { createApp, h, nextTick, reactive, ref } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import MediaViewer from '@/components/ui/MediaViewer.vue'
import PhotoEditor from '@/components/ui/PhotoEditor.vue'
import { fitWithin, mediaKind, prepareImage } from '@/components/ui/imageFiles'
import * as edits from '@/components/ui/imageEdit'
import MediaEditor from '@/components/doco/social/composer/MediaEditor.vue'
import {
  createRun,
  current,
  finished,
  position,
  retake,
  retaking,
  shoot,
  skip,
  summary,
} from '@/components/captura/photoRun'
import TallerPhotoSheet from '@/components/doco/TallerPhotoSheet.vue'
import { useStubs } from './helpers/mockSwitch.js'

const baked = vi.hoisted(() => ({ calls: [] }))

vi.mock('@/components/ui/imageEdit', async (original) => ({
  ...(await original()),
  // Drawing needs a canvas; what is asked of it is what matters here.
  bakeEdit: vi.fn(async (source, width, height, edit, options) => {
    baked.calls.push({ width, height, edit, options })
    return new Blob(['edited'], { type: options.type })
  }),
}))

const upload = vi.hoisted(() => vi.fn())

vi.mock('frappe-ui', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      mediaEditor: () => ({
        toast: { error: vi.fn() },
        FileUploadHandler: class {
          upload(file, options) {
            return upload(file, options)
          }
        },
      }),
      tallerPhotoSheet: () => ({
        call: (...args) => api.call(...args),
        toast: { success: (...args) => api.toast(...args) },
      }),
    },
    importOriginal,
  ),
)

const api = vi.hoisted(() => ({ call: vi.fn(), toast: vi.fn() }))

// The sheet's frame is the ui package's (tested there); here only its slots matter.
vi.mock('@/components/ui/BottomSheet.vue', async () => {
  const { h } = await import('vue')
  return {
    default: {
      props: ['open', 'title', 'subtitle', 'dismissible'],
      setup:
        (props, { slots }) =>
        () =>
          props.open
            ? h('div', { 'data-testid': 'sheet' }, [
                h('h2', props.title),
                slots.default?.(),
                h('footer', slots.actions?.()),
              ])
            : null,
    },
  }
})

// @muelle/ui's photo pieces as the apps vendor them: the full-screen viewer
// (count, walking the set, leaving it), the quick editor (what its tools do
// and when «Guardar foto» is offered) and the arithmetic under both.
// Assertions are on what the worker sees and on events, not on classes.
describe('mediaViewer', () => {
  beforeAll(() => useStubs('mediaViewer'))

  const { applyLight, dragCrop, flipEdit, isEdited, newEdit, outputSize } =
    edits

  const { ratioCrop, shapeEdit, turnEdit } = edits

  let app, root

  const flush = async () => {
    for (let i = 0; i < 4; i++) {
      await nextTick()
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
  }

  async function mount(component, props = {}, slots = {}) {
    root = document.createElement('div')
    document.body.appendChild(root)
    const bound = reactive({ ...props })
    const events = []
    const listeners = {}
    for (const key of ['open', 'index', 'editing'])
      listeners[`onUpdate:${key}`] = (value) => {
        bound[key] = value
        events.push([`update:${key}`, value])
      }
    for (const name of ['cancel', 'save', 'change'])
      listeners[`on${name[0].toUpperCase()}${name.slice(1)}`] = (value) =>
        events.push([name, value])
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/:any(.*)*', component: { render: () => null } }],
    })
    router.push('/')
    await router.isReady()
    app = createApp({
      render: () => h(component, { ...bound, ...listeners }, slots),
    })
    app.use(router)
    app.mount(root)
    await flush()
    return { bound, events }
  }

  const one = (selector) => document.querySelector(selector)

  const all = (selector) => [...document.querySelectorAll(selector)]

  const key = (name) =>
    one('[data-ui-viewer]').dispatchEvent(
      new KeyboardEvent('keydown', { key: name, bubbles: true }),
    )

  afterEach(() => {
    app?.unmount()
    root?.remove()
    document.body.innerHTML = ''
    baked.calls.length = 0
  })

  const PHOTOS = [
    { key: 'a', url: '/files/a.jpg', thumb: '/files/a-s.webp', kind: 'image' },
    { key: 'b', url: '/files/b.jpg', kind: 'image' },
    { key: 'c', url: '/files/c.mp4', kind: 'video' },
  ]

  describe('MediaViewer', () => {
    it('says where the worker is in the set and walks it with the arrows and the keys', async () => {
      const { bound } = await mount(MediaViewer, {
        open: true,
        items: PHOTOS,
        index: 0,
        title: 'Funda iPhone 13',
      })
      expect(one('[data-ui-viewer-count]').textContent).toBe('1 of 3')
      expect(one('[data-ui-viewer]').textContent).toContain('Funda iPhone 13')
      // At the first picture there is nothing before it.
      expect(one('[data-ui-viewer-prev]')).toBeNull()

      one('[data-ui-viewer-next]').click()
      await flush()
      expect(bound.index).toBe(1)
      expect(one('[data-ui-viewer-count]').textContent).toBe('2 of 3')

      key('ArrowRight')
      await flush()
      expect(bound.index).toBe(2)
      expect(one('[data-ui-viewer-next]')).toBeNull()
      key('ArrowRight')
      await flush()
      expect(bound.index).toBe(2)
      key('Home')
      await flush()
      expect(bound.index).toBe(0)
    })

    it('jumps from the strip, plays a video in place and names every control', async () => {
      const { bound } = await mount(MediaViewer, {
        open: true,
        items: PHOTOS,
        index: 0,
      })
      const thumbs = all('[data-ui-viewer-thumb]')
      expect(thumbs.map((thumb) => thumb.getAttribute('aria-label'))).toEqual([
        'Photo 1',
        'Photo 2',
        'Video 3',
      ])
      // The strip shows the small copy, never the full file.
      expect(thumbs[0].querySelector('img').getAttribute('src')).toBe(
        '/files/a-s.webp',
      )
      thumbs[2].click()
      await flush()
      expect(bound.index).toBe(2)
      const video = one('video')
      expect(video.getAttribute('src')).toBe('/files/c.mp4')
      expect(video.hasAttribute('controls')).toBe(true)
      // A video has nothing to zoom.
      expect(one('[data-ui-viewer-zoom]')).toBeNull()
      for (const button of all('[data-ui-viewer] button'))
        expect(button.getAttribute('aria-label')).toBeTruthy()
    })

    it("says what the picture is above the strip, in the page's words", async () => {
      await mount(
        MediaViewer,
        { open: true, items: PHOTOS, index: 1 },
        { caption: ({ index }) => h('span', `Foto ${index + 1}: Antes`) },
      )
      expect(one('[data-ui-viewer-caption]').textContent).toBe('Foto 2: Antes')
    })

    it('paints the small copy until the full picture has loaded', async () => {
      await mount(MediaViewer, { open: true, items: PHOTOS, index: 0 })
      const cell = one('[data-ui-viewer-cell="0"]')
      expect(
        [...cell.querySelectorAll('img')].map((img) => img.getAttribute('src')),
      ).toEqual(['/files/a-s.webp', '/files/a.jpg'])
      cell
        .querySelector('[data-ui-viewer-photo]')
        .dispatchEvent(new Event('load'))
      await flush()
      expect(
        [...cell.querySelectorAll('img')].map((img) => img.getAttribute('src')),
      ).toEqual(['/files/a.jpg'])
    })

    it('closes with ✕, and leaves the editor before it leaves the viewer', async () => {
      const { bound, events } = await mount(
        MediaViewer,
        { open: true, items: PHOTOS, index: 1, editing: true },
        {
          editor: () => h('p', { 'data-editor': '' }, 'editing b'),
          actions: () => h('button', { 'data-action': '' }, 'Borrar'),
        },
      )
      // While editing, the pictures and their actions step aside.
      expect(one('[data-editor]').textContent).toBe('editing b')
      expect(one('[data-action]')).toBeNull()
      expect(one('[data-ui-viewer-count]')).toBeNull()

      one('[data-ui-viewer-close]').click()
      await flush()
      expect(bound.editing).toBe(false)
      expect(bound.open).toBe(true)
      expect(one('[data-action]')).not.toBeNull()

      one('[data-ui-viewer-close]').click()
      await flush()
      expect(events.at(-1)).toEqual(['update:open', false])
    })

    it('keeps the same picture on screen when the page reorders the set', async () => {
      const { bound } = await mount(MediaViewer, {
        open: true,
        items: PHOTOS,
        index: 1,
      })
      // «b» becomes the first of the set (a new principal).
      bound.items = [PHOTOS[1], PHOTOS[0], PHOTOS[2]]
      await flush()
      expect(bound.index).toBe(0)
      expect(one('[data-ui-viewer-count]').textContent).toBe('1 of 3')
    })

    it('stays inside the set when a picture is deleted under it, and closes on the last', async () => {
      const { bound, events } = await mount(MediaViewer, {
        open: true,
        items: PHOTOS,
        index: 2,
      })
      bound.items = PHOTOS.slice(0, 2)
      await flush()
      expect(bound.index).toBe(1)
      bound.items = []
      await flush()
      expect(events.at(-1)).toEqual(['update:open', false])
    })
  })

  describe('PhotoEditor', () => {
    const reader = async () => ({
      source: {},
      width: 400,
      height: 300,
      type: 'image/jpeg',
      close: () => {},
    })
    const tool = (name) => one(`[data-ui-editor-tool="${name}"]`)

    it('offers «Guardar foto» only once something changed, and says what to do until then', async () => {
      await mount(PhotoEditor, { src: '/files/a.jpg', reader })
      expect(one('[data-ui-editor-save]').disabled).toBe(true)
      expect(one('[data-ui-editor-hint]').textContent).toContain(
        'Drag the corners to crop.',
      )
      expect(tool('undo')).toBeNull()

      tool('right').click()
      await flush()
      expect(one('[data-ui-editor-save]').disabled).toBe(false)
      expect(one('[data-ui-editor-hint]').textContent.trim()).toBe('')

      tool('undo').click()
      await flush()
      expect(one('[data-ui-editor-save]').disabled).toBe(true)
    })

    it('saves once, with the turns, the shape and the light the worker chose', async () => {
      const { events } = await mount(PhotoEditor, {
        src: '/files/a.jpg',
        reader,
      })
      tool('right').click()
      tool('right').click()
      tool('left').click()
      one('[data-ui-editor-shape="square"]').click()
      await flush()
      expect(
        one('[data-ui-editor-shape="square"]').getAttribute('aria-pressed'),
      ).toBe('true')
      const light = one('[data-ui-editor-light]')
      light.value = '20'
      light.dispatchEvent(new Event('input'))
      await flush()

      one('[data-ui-editor-save]').click()
      await flush()
      expect(baked.calls).toHaveLength(1)
      const { width, height, edit, options } = baked.calls[0]
      expect([width, height, options.type]).toEqual([400, 300, 'image/jpeg'])
      expect(edit.turns).toBe(1)
      expect(edit.light).toBe(20)
      // A square on the turned picture (300 × 400): the full width, centred.
      expect(edit.crop.w).toBeCloseTo(1)
      expect(edit.crop.h).toBeCloseTo(0.75)
      expect(edit.crop.y).toBeCloseTo(0.125)
      const saved = events.find(([name]) => name === 'save')[1]
      expect(saved.blob).toBeInstanceOf(Blob)
      expect(saved.type).toBe('image/jpeg')
    })

    it('says so when the picture cannot be opened, and still lets the worker leave', async () => {
      const { events } = await mount(PhotoEditor, {
        src: '/files/gone.jpg',
        reader: async () => {
          throw new Error('fetch')
        },
      })
      expect(one('[role="alert"]').textContent).toContain(
        'This photo could not be opened for editing.',
      )
      expect(one('[data-ui-editor-save]').disabled).toBe(true)
      one('[data-ui-editor-cancel]').click()
      expect(events).toEqual([['cancel', undefined]])
    })
  })

  describe('PhotoEditor on a crop somebody already made', () => {
    const start = {
      ...newEdit(),
      ratio: 1,
      crop: { x: 0, y: 0, w: 0.75, h: 1 },
    }
    const props = {
      src: '/files/a.jpg',
      reader: async () => ({ source: {}, width: 400, height: 300 }),
      start,
      shapes: [{ key: '4:5', ratio: 0.8 }],
      tools: ['tilt'],
      bake: false,
    }

    it('opens on it, with the tools and shapes of the page, and brings back only numbers', async () => {
      const { events } = await mount(PhotoEditor, props)
      expect(one('[data-ui-editor-light]')).toBeNull()
      expect(one('[data-ui-editor-tool="mirror"]')).toBeNull()
      expect(one('[data-ui-editor-shape="free"]')).toBeNull()
      const tilt = one('[data-ui-editor-tilt]')
      tilt.value = '3'
      tilt.dispatchEvent(new Event('input'))
      await flush()
      one('[data-ui-editor-save]').click()
      await flush()
      expect(baked.calls).toHaveLength(0)
      const saved = events.find(([name]) => name === 'save')[1]
      expect(saved).toEqual({ edit: { ...start, tilt: 3 } })
      expect(events.at(-2)[0]).toBe('change')
    })

    it('says why it cannot be saved, and undoes to where the page says', async () => {
      const { events, bound } = await mount(PhotoEditor, {
        ...props,
        home: start,
        blocked: 'Muy alta',
      })
      expect(one('[data-ui-editor-hint]').textContent).toContain('Muy alta')
      expect(one('[data-ui-editor-save]').disabled).toBe(true)
      expect(one('[data-ui-editor-tool="undo"]')).toBeNull()
      one('[data-ui-editor-tool="right"]').click()
      await flush()
      one('[data-ui-editor-tool="undo"]').click()
      await flush()
      expect(events.at(-1)[1]).toEqual(start)
      expect(bound).toBeTruthy()
    })
  })

  describe('the arithmetic of an edit', () => {
    it('turns and mirrors the crop with the picture', () => {
      const cropped = {
        ...newEdit(),
        crop: { x: 0.1, y: 0.2, w: 0.5, h: 0.25 },
      }
      const right = turnEdit(cropped, 1)
      expect(right.turns).toBe(1)
      expect(right.crop.x).toBeCloseTo(0.55)
      expect(right.crop.y).toBeCloseTo(0.1)
      expect([right.crop.w, right.crop.h]).toEqual([0.25, 0.5])
      // Four quarter turns, or right then left, are where it started.
      const round = [1, 1, 1, 1].reduce(
        (edit, by) => turnEdit(edit, by),
        cropped,
      )
      for (const side of ['x', 'y', 'w', 'h'])
        expect(round.crop[side]).toBeCloseTo(cropped.crop[side])
      expect(round.turns).toBe(0)
      const back = turnEdit(right, -1)
      expect(back.turns).toBe(0)
      expect(back.crop.x).toBeCloseTo(0.1)

      const mirrored = flipEdit(cropped)
      expect(mirrored.flip).toBe(true)
      expect(mirrored.crop.x).toBeCloseTo(0.4)
      expect(isEdited(flipEdit(mirrored))).toBe(true) // the crop is still there
      expect(isEdited(flipEdit(flipEdit(newEdit())))).toBe(false)
    })

    it('straightens without leaving an empty corner, and the mirror turns the tilt round', () => {
      expect(edits.tiltScale(400, 300, 0)).toBe(1)
      expect(edits.tiltScale(400, 300, 10)).toBeCloseTo(
        Math.cos(Math.PI / 18) + (Math.sin(Math.PI / 18) * 4) / 3,
      )
      expect(edits.tiltScale(400, 300, -10)).toBe(edits.tiltScale(300, 400, 10))
      const tilted = { ...newEdit(), tilt: 4 }
      expect(isEdited(tilted)).toBe(true)
      expect(flipEdit(tilted).tilt).toBe(-4)
      expect(turnEdit(tilted, 1).tilt).toBe(4)
      expect(edits.sameEdit(tilted, { ...newEdit(), tilt: 4, ratio: 1 })).toBe(
        true,
      )
      expect(edits.croppedRatio(400, 300, turnEdit(newEdit(), 1))).toBe(0.75)
    })

    it('fits a shape inside the picture as it shows', () => {
      // 4:3 landscape: a square takes the full height.
      expect(ratioCrop(400, 300, 0, 1)).toEqual({
        x: 0.125,
        y: 0,
        w: 0.75,
        h: 1,
      })
      // The same picture turned is 3:4: a square takes the full width.
      const turned = ratioCrop(400, 300, 1, 1)
      expect(turned.w).toBeCloseTo(1)
      expect(turned.h).toBeCloseTo(0.75)
      expect(ratioCrop(400, 300, 0, 0)).toEqual({ x: 0, y: 0, w: 1, h: 1 })
      // «Libre» keeps the crop the worker already drew.
      const drawn = { ...newEdit(), crop: { x: 0.2, y: 0.2, w: 0.3, h: 0.3 } }
      expect(shapeEdit(drawn, 0, 400, 300).crop).toEqual(drawn.crop)
    })

    it('drags the frame without leaving the picture or collapsing', () => {
      const start = { x: 0.2, y: 0.2, w: 0.4, h: 0.4 }
      // Moving stops at the edge.
      expect(dragCrop(start, 'move', 0.9, -0.9)).toEqual({
        x: 0.6,
        y: 0,
        w: 0.4,
        h: 0.4,
      })
      // A corner pulls two sides; the opposite corner stays.
      const grown = dragCrop(start, 'se', 0.1, 0.2)
      expect(grown.x).toBe(0.2)
      expect(grown.w).toBeCloseTo(0.5)
      expect(grown.h).toBeCloseTo(0.6)
      // Pushed past the other side, it keeps a smallest size.
      const tiny = dragCrop(start, 'se', -0.9, -0.9)
      expect(tiny.w).toBeCloseTo(edits.MIN_CROP)
      expect(tiny.h).toBeCloseTo(edits.MIN_CROP)
      // With a fixed shape both sides follow, and it still fits the picture.
      const square = dragCrop(start, 'se', 0.9, 0.1, 1)
      expect(square.w).toBeCloseTo(square.h)
      expect(square.x + square.w).toBeLessThanOrEqual(1 + 1e-9)
      expect(square.y + square.h).toBeLessThanOrEqual(1 + 1e-9)
    })

    it('sizes the saved file from the crop, and lightens without burning', () => {
      const edit = {
        ...newEdit(),
        turns: 1,
        crop: { x: 0, y: 0, w: 0.5, h: 0.5 },
      }
      // 4000 × 3000 turned is 3000 × 4000; half of each side, within 2000.
      expect(outputSize(4000, 3000, edit)).toEqual({
        width: 1500,
        height: 2000,
      })
      const pixels = new Uint8ClampedArray([100, 200, 250, 255])
      applyLight(pixels, 20)
      expect([...pixels]).toEqual([120, 240, 255, 255])
      applyLight(pixels, 0)
      expect([...pixels]).toEqual([120, 240, 255, 255])
    })
  })

  describe('a picture before it travels', () => {
    it('knows a photo from a video, by name or by type', () => {
      expect(mediaKind('/files/Frente.JPG?v=2')).toBe('image')
      expect(mediaKind('clip.mov')).toBe('video')
      expect(mediaKind('captura', 'image/png')).toBe('image')
      expect(mediaKind('lista.pdf', 'application/pdf')).toBe('')
    })

    it('never makes a picture larger', () => {
      expect(fitWithin(4000, 3000, 2000)).toEqual({ width: 2000, height: 1500 })
      expect(fitWithin(800, 600, 2000)).toEqual({ width: 800, height: 600 })
    })

    it('cuts a phone photo down, keeps a PNG a PNG, and lets the rest through', async () => {
      const drawn = []
      const tools = {
        decode: async () => ({ source: {}, width: 4000, height: 3000 }),
        canvas: (width, height) => ({
          getContext: () => ({
            fillRect: () => {},
            drawImage: (...args) => drawn.push(args.slice(1)),
          }),
          size: [width, height],
        }),
        blobOf: async (canvas, type) => new Blob(['small'], { type }),
      }
      const photo = new File([new Uint8Array(5000)], 'IMG_0001.HEIC', {
        type: 'image/heic',
      })
      const sent = await prepareImage(photo, tools)
      expect([sent.name, sent.type]).toEqual(['IMG_0001.jpg', 'image/jpeg'])
      expect(drawn[0]).toEqual([0, 0, 2000, 1500])

      const cutout = new File([new Uint8Array(5000)], 'logo.png', {
        type: 'image/png',
      })
      const kept = await prepareImage(cutout, tools)
      expect([kept.name, kept.type]).toEqual(['logo.png', 'image/png'])

      // Evidence asks for JPEG whatever came in.
      const flat = await prepareImage(cutout, { ...tools, keepPng: false })
      expect([flat.name, flat.type]).toEqual(['logo.jpg', 'image/jpeg'])

      // Already small and light: it goes up as it is.
      const small = new File([new Uint8Array(900)], 'chica.jpg', {
        type: 'image/jpeg',
      })
      expect(
        await prepareImage(small, {
          ...tools,
          decode: async () => ({ source: {}, width: 800, height: 600 }),
        }),
      ).toBe(small)
      // …unless the screen wants every picture re-encoded (its camera data dropped).
      const fresh = await prepareImage(small, {
        ...tools,
        lightBytes: 0,
        blobOf: async (canvas, type) => new Blob(['s'], { type }),
        decode: async () => ({ source: {}, width: 800, height: 600 }),
      })
      expect(fresh).not.toBe(small)
      expect(fresh.type).toBe('image/jpeg')

      const clip = new File(['v'], 'demo.mp4', { type: 'video/mp4' })
      expect(await prepareImage(clip, tools)).toBe(clip)
      const broken = new File(['x'], 'rota.jpg', { type: 'image/jpeg' })
      const unreadable = async () => {
        throw new Error('decode')
      }
      expect(await prepareImage(broken, { ...tools, decode: unreadable })).toBe(
        broken,
      )
    })
  })
})

describe('mediaEditor', () => {
  beforeAll(() => useStubs('mediaEditor'))

  let app, root

  function mountMedia(initial) {
    const media = ref(initial)
    root = document.createElement('div')
    document.body.append(root)
    app = createApp({
      render: () =>
        h(MediaEditor, {
          media: media.value,
          canCancel: true,
          'onUpdate:media': (value) => {
            media.value = value
          },
        }),
    })
    app.config.globalProperties.__ = (value) => value
    app.mount(root)
    return media
  }

  const initialMedia = () =>
    Object.freeze([
      Object.freeze({
        media_file: '/first.jpg',
        media_type: 'Image',
        alt_text: 'First',
      }),
      Object.freeze({
        media_file: '/second.jpg',
        media_type: 'Image',
        alt_text: 'Second',
      }),
    ])

  afterEach(() => {
    app?.unmount()
    root?.remove()
    vi.clearAllMocks()
  })

  describe('media editor parent updates', () => {
    it('updates alternative text and removes a photo without mutating the parent input', async () => {
      const original = initialMedia()
      const media = mountMedia(original)
      const input = root.querySelector('[data-testid="alt-text-input-0"]')
      input.value = 'Updated description'
      input.dispatchEvent(new Event('input', { bubbles: true }))
      await nextTick()
      expect(media.value[0].alt_text).toBe('Updated description')
      expect(original[0].alt_text).toBe('First')
      const second = root.querySelector('[data-testid="alt-text-input-1"]')
      second.value = 'Another description'
      second.dispatchEvent(new Event('input', { bubbles: true }))
      await nextTick()
      expect(media.value.map((row) => row.alt_text)).toEqual([
        'Updated description',
        'Another description',
      ])
      root.querySelector('[title="Quitar foto"]').click()
      await nextTick()
      expect(media.value.map((row) => row.media_file)).toEqual(['/second.jpg'])
      expect(original).toHaveLength(2)
    })
    it('reorders the parent media list without mutating the original array', async () => {
      const original = initialMedia()
      const media = mountMedia(original)
      const tiles = root.querySelectorAll('[draggable="true"]')
      tiles[0].dispatchEvent(new Event('dragstart', { bubbles: true }))
      tiles[1].dispatchEvent(
        new Event('drop', { bubbles: true, cancelable: true }),
      )
      await nextTick()
      expect(media.value.map((row) => row.media_file)).toEqual([
        '/second.jpg',
        '/first.jpg',
      ])
      expect(original.map((row) => row.media_file)).toEqual([
        '/first.jpg',
        '/second.jpg',
      ])
    })
    it('keeps each completed upload in the parent list', async () => {
      const media = mountMedia(Object.freeze([]))
      upload.mockImplementation(async (file) => ({ file_url: '/' + file.name }))
      const input = root.querySelector('input[type="file"]')
      const files = [
        new File(['one'], 'one.jpg', { type: 'image/jpeg' }),
        new File(['two'], 'two.png', { type: 'image/png' }),
      ]
      Object.defineProperty(input, 'files', { value: files })
      input.dispatchEvent(new Event('change', { bubbles: true }))
      for (let i = 0; i < 6; i++) {
        await Promise.resolve()
        await nextTick()
      }
      expect(media.value.map((row) => row.media_file)).toEqual([
        '/one.jpg',
        '/two.png',
      ])
      expect(upload).toHaveBeenCalledWith(files[0], { private: false })
    })
  })
})

describe('photoRun', () => {
  beforeAll(() => useStubs('photoRun'))

  const items = [
    { key: 'A', title: 'Pantalla A23' },
    { key: 'B', title: 'Mica B' },
    { key: 'C', title: 'Funda C' },
  ]

  describe('photoRun', () => {
    it('walks the products: the shutter files one and moves to the next', () => {
      const run = createRun(items)
      expect(current(run).key).toBe('A')
      expect(position(run)).toEqual({ at: 1, of: 3 })
      shoot(run)
      expect(current(run).key).toBe('B')
      shoot(run)
      shoot(run)
      expect(finished(run)).toBe(true)
      expect(summary(run)).toEqual({ shot: 3, skipped: 0, left: 0 })
    })

    it('«Saltar» moves on without a photo', () => {
      const run = createRun(items)
      skip(run)
      shoot(run)
      expect(current(run).key).toBe('C')
      expect(summary(run)).toEqual({ shot: 1, skipped: 1, left: 1 })
    })

    it('«Repetir» goes back to the last shot and the walk resumes where it was', () => {
      const run = createRun(items)
      shoot(run)
      expect(current(run).key).toBe('B')
      retake(run)
      expect(current(run).key).toBe('A')
      expect(retaking(run)).toBe(true)
      shoot(run)
      expect(current(run).key).toBe('B')
      expect(retaking(run)).toBe(false)
      expect(summary(run)).toEqual({ shot: 1, skipped: 0, left: 2 })
    })

    it('a retake after a skip returns past the skipped product', () => {
      const run = createRun(items)
      shoot(run)
      skip(run)
      retake(run) // back to A, the last one shot
      expect(current(run).key).toBe('A')
      shoot(run)
      expect(current(run).key).toBe('C')
      expect(summary(run)).toEqual({ shot: 1, skipped: 1, left: 1 })
    })

    it('there is nothing to retake before the first shot', () => {
      const run = createRun(items)
      retake(run)
      expect(current(run).key).toBe('A')
      expect(createRun([]).items).toEqual([])
      expect(finished(createRun([]))).toBe(true)
    })
  })
})

// «Fotos del taller» mounted with its real logic: it lists the photos of the
// conversation's repair orders (the order the seller came from first), sends
// the picked ones in the order picked with the text on the first, keeps the
// unsent ones picked after a refusal, and never offers an archived photo.
describe('tallerPhotoSheet', () => {
  beforeAll(() => useStubs('tallerPhotoSheet'))

  const PHOTOS =
    'taller.repair.repair_orders.conversation_photos.get_conversation_photos'

  const SEND = 'crm.api.whatsapp.create_whatsapp_message'

  const photo = (name, extra = {}) => ({
    name,
    photo_type: 'Antes',
    thumbnail_url: `/files/${name}-t.webp`,
    display_url: `/private/files/${name}.jpg`,
    attach: `/private/files/${name}.jpg`,
    blocked_reason: null,
    ...extra,
  })

  const orders = () => [
    {
      name: 'RO-1',
      device_model: 'Moto G',
      status: 'En Reparación',
      photos: [photo('P1')],
    },
    {
      name: 'RO-2',
      device_model: 'iPhone 12',
      status: 'Listo para Entregar',
      photos: [
        photo('P2'),
        photo('P3'),
        photo('P4', {
          attach: null,
          blocked_reason: 'Esta foto está archivada.',
        }),
      ],
    },
  ]

  let app, root, events

  const settle = async () => {
    for (let i = 0; i < 16; i++) {
      await Promise.resolve()
      await nextTick()
    }
  }

  const tile = (name) => root.querySelector(`[data-photo="${name}"]`)

  const sendButton = () =>
    root.querySelector('[data-testid="taller-photos-send"]')

  const sends = () => api.call.mock.calls.filter(([url]) => url === SEND)

  async function mount(extra = {}) {
    events = { open: [], sent: [] }
    const props = reactive({
      open: true,
      doctype: 'CRM Deal',
      name: 'DEAL-1',
      to: '5215550000000',
      account: 'Taller Centro',
      preselect: null,
      ...extra,
    })
    root = document.createElement('div')
    document.body.append(root)
    app = createApp({
      setup: () => () =>
        h(TallerPhotoSheet, {
          ...props,
          'onUpdate:open': (value) => {
            events.open.push(value)
            props.open = value
          },
          onSent: (count) => events.sent.push(count),
        }),
    })
    app.config.globalProperties.__ = globalThis.__
    app.mount(root)
    await settle()
    return props
  }

  beforeEach(() => {
    api.call.mockReset()
    api.toast.mockReset()
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
    app = null
  })

  describe('Fotos del taller sheet', () => {
    it('lists the conversation’s orders, the requested order first, with its photo picked', async () => {
      api.call.mockResolvedValue({ orders: orders() })
      await mount({ preselect: { order: 'RO-2', photo: 'P3' } })
      expect(api.call).toHaveBeenCalledWith(PHOTOS, {
        reference_doctype: 'CRM Deal',
        reference_name: 'DEAL-1',
      })
      const titles = [...root.querySelectorAll('h3')].map((n) =>
        n.textContent.trim(),
      )
      expect(titles).toEqual(['iPhone 12', 'Moto G'])
      expect(tile('P3').getAttribute('aria-pressed')).toBe('true')
      expect(sendButton().textContent).toContain('Enviar 1 foto')
    })

    it('sends the picked photos in the order picked, the text with the first only', async () => {
      api.call.mockImplementation(async (url) =>
        url === PHOTOS ? { orders: orders() } : 'WA-MSG',
      )
      await mount()
      expect(sendButton().disabled).toBe(true)
      expect(root.textContent).toContain('Elige al menos una foto')
      tile('P2').click()
      tile('P1').click()
      await settle()
      expect(sendButton().textContent).toContain('Enviar 2 fotos')
      const text = root.querySelector('textarea')
      text.value = 'Así quedó tu equipo'
      text.dispatchEvent(new Event('input'))
      sendButton().click()
      await settle()
      expect(sends().map(([, args]) => [args.attach, args.message])).toEqual([
        ['/private/files/P2.jpg', 'Así quedó tu equipo'],
        ['/private/files/P1.jpg', ''],
      ])
      expect(sends()[0][1]).toMatchObject({
        reference_doctype: 'CRM Deal',
        reference_name: 'DEAL-1',
        to: '5215550000000',
        content_type: 'image',
        whatsapp_account: 'Taller Centro',
      })
      expect(events.sent).toEqual([2])
      expect(api.toast).toHaveBeenCalledWith('Se enviaron 2 fotos')
      expect(events.open).toEqual([false])
    })

    it('keeps the unsent photos picked after a refusal and retries only those', async () => {
      let count = 0
      api.call.mockImplementation(async (url) => {
        if (url === PHOTOS) return { orders: orders() }
        count += 1
        if (count === 2)
          throw {
            messages: ['Esta foto pertenece a otra orden de reparación.'],
          }
        return 'WA-MSG'
      })
      await mount()
      tile('P1').click()
      tile('P2').click()
      tile('P3').click()
      await settle()
      sendButton().click()
      await settle()
      expect(sends()).toHaveLength(2)
      expect(root.textContent).toContain(
        'Se enviaron 1 de 3. Esta foto pertenece a otra orden de reparación.',
      )
      expect(tile('P1').getAttribute('aria-pressed')).toBe('false')
      expect(tile('P2').getAttribute('aria-pressed')).toBe('true')
      expect(sendButton().textContent).toContain('Reintentar')
      expect(events.sent).toEqual([1])
      expect(events.open).toEqual([])
      sendButton().click()
      await settle()
      expect(
        sends()
          .slice(2)
          .map(([, args]) => args.attach),
      ).toEqual(['/private/files/P2.jpg', '/private/files/P3.jpg'])
      expect(events.open).toEqual([false])
    })

    it('says why an archived photo cannot be picked', async () => {
      api.call.mockResolvedValue({ orders: orders() })
      await mount()
      tile('P4').click()
      await settle()
      expect(tile('P4').getAttribute('aria-pressed')).toBe('false')
      expect(root.textContent).toContain('Esta foto está archivada.')
      expect(sendButton().disabled).toBe(true)
    })

    it('explains an empty conversation instead of showing a blank sheet', async () => {
      api.call.mockResolvedValue({
        orders: [{ name: 'RO-1', device_model: 'Moto G', photos: [] }],
      })
      await mount()
      expect(root.textContent).toContain('Aún no hay fotos del taller')
      expect(sendButton()).toBeNull()
      api.call.mockResolvedValue({ orders: [] })
      app.unmount()
      root.remove()
      await mount()
      expect(root.textContent).toContain(
        'no tiene órdenes de reparación vinculadas',
      )
    })
  })
})
