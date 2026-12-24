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
  clampStart,
  lastStart,
  partText,
  strongStarts,
  wavePath,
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
  starts: { 5: [40], 10: [40], 15: [32.5, 90], 30: [30] },
}
const sounds = []
class FakeAudio {
  constructor(src) {
    Object.assign(this, { src, currentTime: 0, on: false })
    sounds.push(this)
  }
  addEventListener() {}
  play() {
    this.on = true
    return Promise.resolve()
  }
  pause() {
    this.on = false
  }
}
const sounding = () => sounds.filter((a) => a.on)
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
  vi.stubGlobal('Audio', FakeAudio)
  sounds.length = 0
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
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('MusicPanel', () => {
  const part = () => root.querySelector('[data-testid="part"]').textContent
  // The strip is 320 wide without a layout: the frame, 62 % of it, holds the part.
  const slideTo = async (second, length = 15) => {
    const strip = root.querySelector('[data-testid="strip"]')
    strip.scrollLeft = second * (Math.round(320 * 0.62) / length)
    strip.dispatchEvent(new Event('scroll'))
    await settle()
  }

  it('opens a Meta song on its strongest part, sounding, and renders the part', async () => {
    await open()
    button('Batucada').click()
    await settle()
    expect(asked('open_song')).toEqual([{ shop: 'Centro', audio_id: META.id }])
    expect(part()).toBe('0:33 a 0:48')
    expect(sounding().map((a) => a.currentTime)).toEqual([32.5])
    await slideTo(60)
    expect(part()).toBe('1:00 a 1:15')
    expect(sounding()).toEqual([]) // quiet while it slides
    vi.advanceTimersByTime(200)
    expect(sounding().map((a) => a.currentTime)).toEqual([60])
    button('Hacer reel con este tramo').click()
    await settle()
    expect(sounding()).toEqual([])
    expect(asked('make_reel')).toEqual([
      { post: 'SP-1', track: 'T1', start: 60, seconds: 15 },
    ])
    expect(state.toast.success).toHaveBeenCalledWith(
      'Listo: el reel y la historia llevan la canción',
    )
  })

  it('the circle changes the length and the dots go to the strong parts', async () => {
    await open()
    button('Batucada').click()
    await settle()
    const setLength = async (n) => {
      root.querySelector('[data-testid="length"]').click()
      await settle()
      button(`${n} s`).click()
      await settle()
    }
    await setLength(30)
    expect(part()).toBe('0:30 a 1:00') // it was on a strong part: it goes to that length's
    await slideTo(70, 30)
    await setLength(15)
    expect(part()).toBe('1:10 a 1:25') // the person had moved it: it stays
    const dots = root.querySelectorAll('[data-testid="strong"]')
    expect(dots).toHaveLength(2)
    dots[1].click()
    await settle()
    expect(part()).toBe('1:30 a 1:45')
  })

  it('the keyboard moves the part and never past the song', async () => {
    await open()
    button('Batucada').click()
    await settle()
    const strip = root.querySelector('[role="slider"]')
    const press = async (key) => {
      strip.dispatchEvent(new KeyboardEvent('keydown', { key }))
      await settle()
    }
    await press('End')
    expect(part()).toBe('1:51 a 2:06')
    await press('ArrowRight')
    expect(part()).toBe('1:51 a 2:06')
    await press('ArrowLeft')
    expect(part()).toBe('1:50 a 2:05')
    expect(strip.getAttribute('aria-valuetext')).toBe('1:50 a 2:05')
  })

  it('one sound at a time: hearing another song quiets the part', async () => {
    await open()
    button('Batucada').click()
    await settle()
    root.querySelector('[data-testid="hear"]').click()
    await settle()
    expect(sounding().map((a) => a.src)).toEqual([META.preview])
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
    expect(clampStart(-2, { seconds: 126 }, 15)).toBe(0)
    expect(clampStart(300, { seconds: 126 }, 15)).toBe(111)
    expect(strongStarts({ seconds: 20, starts: { 15: [18, 2] } }, 15)).toEqual([
      5, 2,
    ])
    expect(strongStarts(null, 15)).toEqual([])
    expect(partText(0, 15)).toBe('0:00 a 0:15')
    expect(wavePath([100, 0], 20, 54)).toBe('M5.0 2.0v50.0M15.0 25.5v3.0')
  })
})
