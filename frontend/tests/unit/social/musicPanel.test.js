// «Música» in the composer: Meta's songs and the shop's, the part of the song that
// plays, and what the server is asked to render. No network, no sound.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

const state = vi.hoisted(() => ({
  call: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}))
vi.mock('frappe-ui', () => ({
  call: (...args) => state.call(...args),
  toast: state.toast,
  FileUploadHandler: class {},
}))

import MusicPanel from '@/components/doco/social/composer/MusicPanel.vue'
import {
  inPart,
  lastStart,
  partText,
  strongStart,
} from '@/composables/songPart'

const META = {
  id: '2517549261944616',
  title: 'Batucada',
  artist: 'Chela Rivas',
  seconds: 126,
  cover: '',
  preview: 'https://video.xx.fbcdn.net/a.mp4',
}
const OPEN = {
  name: 'T1',
  track_name: 'Batucada',
  artist: 'Chela Rivas',
  audio: '/private/files/meta-1.m4a',
  seconds: 126,
  bars: [10, 40, 100, 60],
  starts: { 8: 40, 15: 32.5, 30: 30 },
}
let answers
let app
let root

const API = 'doco_marketing.api.social_taller.'
const asked = (name) =>
  state.call.mock.calls.filter(([m]) => m === API + name).map(([, a]) => a)
const settle = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve()
  await nextTick()
}
const button = (text) =>
  [...root.querySelectorAll('button')].find((b) => b.textContent.includes(text))

async function open(props = {}) {
  root = document.createElement('div')
  document.body.append(root)
  app = createApp({
    render: () => h(MusicPanel, { postName: 'SP-1', shop: 'Centro', ...props }),
  })
  app.config.globalProperties.__ = globalThis.__
  app.mount(root)
  await settle()
}

beforeEach(() => {
  vi.useFakeTimers()
  answers = {
    music_tracks: { tracks: [], can_render: true },
    meta_songs: { connected: true, songs: [META] },
    open_song: OPEN,
    make_reel: { channels: ['FB Reel', 'IG Reel', 'IG Story'] },
  }
  state.call.mockImplementation(async (method) => {
    const answer = answers[method.replace(API, '')]
    if (answer instanceof Error) throw answer
    return answer
  })
})
afterEach(() => {
  app?.unmount()
  root?.remove()
  vi.useRealTimers()
  vi.clearAllMocks()
})

describe('MusicPanel', () => {
  it('opens a Meta song on its strongest part and renders that part', async () => {
    await open()
    button('Batucada').click()
    await settle()
    expect(asked('open_song')).toEqual([{ shop: 'Centro', audio_id: META.id }])
    expect(root.querySelector('[data-testid="part"]').textContent).toBe(
      '0:33 a 0:48',
    )
    const range = root.querySelector('input[type="range"]')
    expect(range.max).toBe('111')
    range.value = '60'
    range.dispatchEvent(new Event('input'))
    await settle()
    button('Hacer reel con este tramo').click()
    await settle()
    expect(asked('make_reel')).toEqual([
      { post: 'SP-1', track: 'T1', start: 60, seconds: 15 },
    ])
    expect(state.toast.success).toHaveBeenCalledWith(
      'Listo: el reel y la historia llevan la canción',
    )
  })

  it('a new length keeps to the strongest part until the person moves it', async () => {
    await open()
    button('Batucada').click()
    await settle()
    button('30 s').click()
    await settle()
    const part = () => root.querySelector('[data-testid="part"]').textContent
    expect(part()).toBe('0:30 a 1:00')
    const range = root.querySelector('input[type="range"]')
    range.value = '90'
    range.dispatchEvent(new Event('input'))
    await settle()
    button('8 s').click()
    await settle()
    expect(part()).toBe('1:30 a 1:38')
    button('Parte más fuerte').click()
    await settle()
    expect(part()).toBe('0:40 a 0:48')
  })

  it('searches Meta as the person types and says the hits are not there', async () => {
    await open()
    expect(root.querySelector('[data-testid="no-hits"]')).toBeNull()
    const field = root.querySelector('[data-testid="song-search"]')
    for (const text of ['cum', 'cumbia']) {
      field.value = text
      field.dispatchEvent(new Event('input'))
      await settle()
    }
    vi.advanceTimersByTime(250)
    await settle()
    expect(asked('meta_songs').map((a) => a.q)).toEqual([undefined, 'cumbia'])
    expect(root.querySelector('[data-testid="no-hits"]')).not.toBeNull()
  })

  it('without Instagram it shows the shop songs; a Meta failure offers to retry', async () => {
    answers.meta_songs = { connected: false, songs: [] }
    answers.music_tracks = {
      tracks: [{ name: 'S1', track_name: 'Jingle', rights: 'Propia' }],
      can_render: true,
    }
    await open()
    expect(button('Jingle')).toBeTruthy()
    app.unmount()
    root.remove()
    answers.meta_songs = new Error('caída')
    await open()
    expect(button('Reintentar')).toBeTruthy()
    answers.meta_songs = { connected: true, songs: [META] }
    button('Reintentar').click()
    await settle()
    expect(button('Batucada')).toBeTruthy()
  })

  it('without a song the reel goes out silent, as before', async () => {
    await open()
    button('Hacer reel sin música').click()
    await settle()
    expect(asked('make_reel')).toEqual([
      { post: 'SP-1', track: undefined, start: undefined, seconds: undefined },
    ])
  })
})

describe('songPart', () => {
  it('keeps the part inside the song', () => {
    expect(lastStart(126, 15)).toBe(111)
    expect(lastStart(10, 15)).toBe(0)
    expect(strongStart({ seconds: 20, starts: { 15: 18 } }, 15)).toBe(5)
    expect(strongStart(null, 15)).toBe(0)
    expect(partText(0, 15)).toBe('0:00 a 0:15')
    expect(inPart(0, 4, { seconds: 40 }, 10, 15)).toBe(false)
    expect(inPart(1, 4, { seconds: 40 }, 10, 15)).toBe(true)
  })
})
