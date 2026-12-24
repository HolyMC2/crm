// The composer's previews: what each network shows of a post, what it cuts, what it would
// refuse, and the Instagram profile with the post in its place. No network.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, reactive } from 'vue'

const state = vi.hoisted(() => ({ call: vi.fn() }))
vi.mock('frappe-ui', () => ({
  call: (...args) => state.call(...args),
  createResource: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}))

import PostPreview from '@/components/doco/social/composer/preview/PostPreview.vue'
import { videos } from '@/composables/socialVideo'
import FbPostCard from '@/components/doco/social/FbPostCard.vue'
import {
  feedRatio,
  outgoing,
  refusals,
  shownText,
} from '@/components/doco/social/composer/preview/networks'
import {
  profileTiles,
  rowsAround,
  tileCut,
} from '@/components/doco/social/composer/preview/profile'

const photo = (n, extra) => ({
  media_file: `/files/${n}.jpg`,
  media_type: 'Image',
  ...extra,
})
const clip = (extra) => ({
  media_file: '/files/reel.mp4',
  media_type: 'Video',
  ...extra,
})
const post = (extra) => ({
  name: 'SP-1',
  title: 'Interno',
  shop: 'Centro',
  channels: ['FB Feed', 'IG Feed'],
  captions: {},
  media: [photo('a')],
  scheduled_time: '2026-12-28T10:00',
  cta_type: 'None',
  status: 'Draft',
  channelStates: [],
  ...extra,
})

describe('what goes out to each network', () => {
  const files = (channel, form) =>
    outgoing(channel, form).media.map((m) => m.media_file)

  it('takes the media each publisher takes', () => {
    const form = post({ media: [photo('a'), photo('b'), clip()] })
    expect(files('FB Feed', form)).toEqual(['/files/a.jpg', '/files/b.jpg'])
    expect(files('IG Feed', form)).toEqual(['/files/a.jpg', '/files/b.jpg'])
    expect(files('IG Reel', form)).toEqual(['/files/reel.mp4'])
    expect(files('FB Reel', form)).toEqual(['/files/reel.mp4'])
    for (const story of ['IG Story', 'FB Story']) {
      expect(files(story, form)).toEqual(['/files/reel.mp4'])
      expect(outgoing(story, form).text).toBe('')
      const chosen = {
        ...form,
        media: [photo('a'), photo('b', { to_story: 1 }), clip()],
      }
      expect(files(story, chosen)).toEqual(['/files/b.jpg'])
    }
    form.media.at(-1).in_carousel = 1
    expect(files('IG Feed', form)).toHaveLength(3)
    expect(files('FB Feed', form)).toHaveLength(2)
  })

  it('leaves out a picture meant for another network', () => {
    const only = { channels: [{ social_channel: 'FB Feed' }] }
    const form = post({ media: [photo('a', only), photo('b')] })
    expect(files('IG Feed', form)).toEqual(['/files/b.jpg'])
    expect(files('FB Feed', form)).toEqual(['/files/a.jpg', '/files/b.jpg'])
  })

  it('sends the title when a network has no text, never the text of another one', () => {
    const form = post({ captions: { 'IG Feed': 'Hola Instagram' } })
    expect(outgoing('IG Feed', form).text).toBe('Hola Instagram')
    expect(outgoing('FB Feed', form).text).toBe('Interno')
    expect(outgoing('IG Story', form).text).toBe('')
  })
})

describe('where the text is cut', () => {
  it('at a word, inside what each network shows', () => {
    const long = 'palabra '.repeat(40).trim()
    const at = (channel) => shownText(channel, long).text.length
    expect(at('IG Feed')).toBe(119) // 15 words; the 16th passes 125
    expect(at('FB Feed')).toBe(143)
    expect(at('IG Reel')).toBe(39)
    expect(shownText('IG Feed', long).cut).toBe(true)
    expect(shownText('IG Feed', 'Funda nueva')).toEqual({
      text: 'Funda nueva',
      cut: false,
    })
  })

  it('at a line break, and never through an emoji', () => {
    expect(shownText('IG Reel', 'Ya llegó\nCorre')).toEqual({
      text: 'Ya llegó',
      cut: true,
    })
    expect(shownText('IG Reel', '🎉'.repeat(60)).text).toBe('🎉'.repeat(44))
  })
})

describe('what Instagram crops and refuses', () => {
  it('frames a post by its first picture, from 4:5 to 1.91:1', () => {
    expect(feedRatio(9 / 16)).toBe(0.8)
    expect(feedRatio(1.2)).toBe(1.2)
    expect(feedRatio(3)).toBe(1.91)
  })

  it('says why it would refuse a photo or a text, and only then', () => {
    const say = (ratio, text = 'Hola') =>
      refusals('IG Feed', { text, media: [photo('a')] }, ratio)
    expect(say(0.8)).toEqual([])
    expect(say(1080 / 1360)).toEqual([]) // inside the 1 % Meta allows
    expect(say(0.75)[0]).toContain('más alta que 4:5')
    expect(say(2.2)[0]).toContain('más ancha que 1.91:1')
    expect(say(1, 'a'.repeat(2201))[0]).toContain('2201')
    expect(say(1, '#a '.repeat(31))[0]).toContain('31')
    expect(refusals('FB Feed', { text: '', media: [photo('a')] }, 0.5)).toEqual(
      [],
    )
  })

  it('leaves out of the profile the sides of a wide picture and the ends of a reel', () => {
    expect(tileCut(1).x).toBeCloseTo(0.125)
    expect(tileCut(0.8).x).toBeCloseTo(0.03125)
    expect(tileCut(9 / 16)).toEqual({ x: 0, y: 0.125 })
    expect(tileCut(0.75)).toEqual({ x: 0, y: 0 })
  })
})

describe('the profile', () => {
  const NOW = new Date(2026, 11, 24, 12, 0)
  const row = (name, when, channel = 'IG Feed') => ({
    name,
    title: name,
    channel,
    scheduled_time: `${when} 10:00:00`,
  })
  const grid = {
    published: [row('P2', '2026-12-20'), row('P1', '2026-12-10')],
    planned: [row('N1', '2026-12-26'), row('N2', '2026-12-30')],
  }
  const names = (form) => profileTiles(grid, form, NOW).map((t) => t.name)

  it('puts the post by its date among what is planned and what is out', () => {
    expect(names(post())).toEqual(['N2', 'SP-1', 'N1', 'P2', 'P1'])
    // no date, or one gone by: it goes out now
    for (const when of ['', '2026-12-01T10:00'])
      expect(names(post({ scheduled_time: when }))).toEqual([
        'N2',
        'N1',
        'SP-1',
        'P2',
        'P1',
      ])
  })

  it('shows the form over the saved copy, and a published post once', () => {
    const saved = { ...grid, planned: [row('SP-1', '2026-12-25')] }
    const mine = (form, from = saved) =>
      profileTiles(from, form, NOW).filter((t) => t.current)
    expect(mine(post())).toHaveLength(1)
    expect(mine(post())[0].scheduled_time).toBe('2026-12-28 10:00')
    const live = post({
      name: 'P2',
      status: 'Published',
      channelStates: [{ channel: 'IG Feed', status: 'Published' }],
    })
    expect(mine(live).map((t) => t.out)).toEqual([true])
  })

  it('a story has no tile, a reel and a post have one each', () => {
    const tiles = (channels) =>
      profileTiles({}, post({ channels, media: [photo('a'), clip()] }), NOW)
    expect(tiles(['IG Story', 'FB Feed'])).toEqual([])
    expect(tiles(['IG Feed', 'IG Reel']).map((t) => t.media_type)).toEqual([
      'Image',
      'Video',
    ])
  })

  it('cuts by whole rows, so each tile keeps its column', () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ i }))
    many[17].current = true
    const shown = rowsAround(many)
    expect(shown[0].i).toBe(12)
    expect(shown).toHaveLength(12)
    expect(rowsAround(many.slice(0, 5))).toHaveLength(5)
  })
})

let app
let host
const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r))
  await nextTick()
}
async function mount(component, props) {
  host = document.createElement('div')
  document.body.append(host)
  app = createApp({ render: () => h(component, props) })
  app.config.globalProperties.__ = globalThis.__
  app.mount(host)
  await settle()
}
const get = (id) => host.querySelector(`[data-testid="${id}"]`)
const all = (id) => [...host.querySelectorAll(`[data-testid="${id}"]`)]
/** The browser learned the shape of a picture. */
async function loaded(img, width, height) {
  Object.defineProperty(img, 'naturalWidth', { value: width })
  Object.defineProperty(img, 'naturalHeight', { value: height })
  img.dispatchEvent(new Event('load'))
  await nextTick()
}
beforeEach(() => state.call.mockReset())
afterEach(() => {
  app?.unmount()
  host?.remove()
})

describe('PostPreview', () => {
  const open = (extra) => {
    const form = reactive(post(extra))
    return mount(PostPreview, { form, name: 'Tienda Centro' }).then(() => form)
  }
  const chips = () =>
    [...host.querySelectorAll('button[data-testid^="preview-"]')].map((b) =>
      b.textContent.trim(),
    )
  const pick = async (value) => {
    get(`preview-${value}`).click()
    await settle()
  }

  it('offers one picture per chosen network, and the profile when Instagram gets one', async () => {
    const form = await open({ channels: ['IG Story', 'FB Feed'] })
    expect(chips()).toEqual(['Facebook', 'Historia de Instagram'])
    form.channels.push('IG Reel')
    await nextTick()
    expect(chips()).toEqual([
      'Facebook',
      'Reel de Instagram',
      'Historia de Instagram',
      'Perfil',
    ])
    form.channels = []
    await nextTick()
    expect(get('post-preview')).toBe(null)
  })

  it('an Instagram post shows Instagram, in the frame of its photo, with its own text', async () => {
    await open({
      channels: ['IG Feed'],
      captions: { 'IG Feed': 'Hola '.repeat(60) },
    })
    expect(get('fb-photo')).toBe(null)
    expect(get('ig-frame').style.aspectRatio).toMatch(/^1\b/)
    await loaded(get('ig-frame').querySelector('img'), 1080, 1920)
    expect(get('ig-frame').style.aspectRatio).toMatch(/^0\.8\b/)
    expect(get('preview-problem').textContent).toContain('más alta que 4:5')
    expect(get('preview-text').textContent).toMatch(/Hola… más$/)
  })

  it('a reel stands on its cover second under the buttons, and shades what they cover', async () => {
    const form = await open({
      channels: ['IG Reel'],
      media: [clip({ cover_second: 4.2 })],
    })
    const video = get('phone-stage').querySelector('video')
    video.dispatchEvent(new Event('loadedmetadata'))
    expect(video.currentTime).toBe(4.2)
    form.media = [clip({ cover_second: 7 })]
    await nextTick()
    expect(video.currentTime).toBe(7)
    expect(get('covered')).toBe(null)
    get('covered-toggle').click()
    await nextTick()
    expect(
      [...get('covered').children].map((b) => b.style.height).slice(0, 2),
    ).toEqual(['14%', '35%'])
  })

  it('shows a clip from the moment it is picked, and falls back to the finished file', async () => {
    videos.v1 = { name: 'v1', preview: 'blob:local' }
    const media = [clip({ video: 'v1' })]
    await open({ channels: ['IG Reel'], media })
    const shown = () => get('phone-stage').querySelector('video')
    expect(shown().getAttribute('src')).toBe('blob:local')
    shown().dispatchEvent(new Event('error'))
    await nextTick()
    expect(shown().getAttribute('src')).toBe('/files/reel.mp4')
    shown().dispatchEvent(new Event('error'))
    await nextTick()
    expect(get('phone-stage').textContent).toContain(
      'Este navegador no puede reproducirlo',
    )
    delete videos.v1
  })

  it('says what is missing instead of an empty picture', async () => {
    await open({ channels: ['IG Reel', 'IG Feed', 'IG Story'], media: [] })
    expect(get('ig-frame').textContent).toContain('Falta la foto')
    await pick('IG Reel')
    expect(get('phone-stage').textContent).toContain('Falta el video')
    await pick('IG Story')
    expect(get('phone-stage').textContent).toContain('Falta la foto')
  })

  it('a Facebook post with no photo shows its link as a card', async () => {
    const link = { cta_type: 'WhatsApp', cta_link: 'https://wa.example/123' }
    await open({ channels: ['FB Feed'], media: [], ...link })
    expect(get('fb-link').textContent.trim()).toBe('wa.example')
    app.unmount()
    host.remove()
    await open({ channels: ['FB Feed'], ...link })
    expect(get('fb-link')).toBe(null)
  })

  it('the profile reads the branch, marks this post and says what its tile cuts', async () => {
    state.call.mockResolvedValue({
      published: [
        {
          name: 'P1',
          title: 'Mica',
          channel: 'IG Feed',
          media_type: 'Image',
          media_file: '/files/p1.jpg',
          scheduled_time: '2026-01-05 10:00:00',
          pictures: 1,
        },
      ],
      planned: [],
      outside: true,
      others: false,
    })
    await open({ channels: ['IG Feed'], scheduled_time: '' })
    await pick('perfil')
    await vi.waitFor(() => expect(get('tile-cut')).not.toBe(null))
    expect(state.call).toHaveBeenCalledWith(
      'doco_marketing.api.social_preview.get_profile_grid',
      { shop: 'Centro' },
    )
    const tiles = [...get('profile-grid').querySelectorAll('button')]
    expect(tiles.map((t) => t.textContent.trim())).toEqual(['Esta', ''])
    await loaded(get('tile-cut').querySelector('img'), 1000, 1000)
    expect(get('tile-cut').textContent).toContain('corta 13 % de cada lado')
    tiles[1].click()
    await nextTick()
    expect(get('tile-cut').querySelector('img').getAttribute('src')).toBe(
      '/files/p1.jpg',
    )
    expect(all('grid-gap').map((p) => p.textContent.trim())).toEqual([
      'Faltan las publicaciones hechas fuera de Muelle.',
    ])
  })

  it('a profile that could not be read says so and can be asked again', async () => {
    state.call.mockRejectedValueOnce(
      new Error('/api/method/doco_marketing.api.social_preview Error'),
    )
    await open({ channels: ['IG Feed'] })
    await pick('perfil')
    await vi.waitFor(() =>
      expect(host.querySelector('[role="alert"]').textContent).toContain(
        'No se pudo leer el perfil',
      ),
    )
    state.call.mockResolvedValue({ published: [], planned: [] })
    host.querySelector('[role="alert"] button').click()
    await settle()
    expect(get('profile-grid').querySelectorAll('button')).toHaveLength(1)
  })
})

describe('FbPostCard', () => {
  it('a lone photo keeps its shape, cropped only when it is taller than 4:5', async () => {
    await mount(FbPostCard, { images: ['/files/a.jpg'] })
    const shape = () => Number.parseFloat(get('fb-photo').style.aspectRatio)
    await loaded(host.querySelector('img'), 1600, 900)
    expect(shape()).toBeCloseTo(16 / 9)
    app.unmount()
    host.remove()
    await mount(FbPostCard, { images: ['/files/b.jpg'] })
    await loaded(host.querySelector('img'), 900, 1600)
    expect(shape()).toBe(0.8)
  })

  it('three photos leave no hole: the first is as tall as the other two', async () => {
    const images = ['/files/a.jpg', '/files/b.jpg', '/files/c.jpg']
    await mount(FbPostCard, { images })
    const square = (tile) => tile.classList.contains('aspect-square')
    expect(all('fb-photo').map(square)).toEqual([false, true, true])
  })
})
