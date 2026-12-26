// The subtitles of a post's video: heard on the server, corrected as text, and the video
// that carries them taking the place of the one without. The server is a table of answers.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'

const state = vi.hoisted(() => ({ calls: [], answers: {} }))
vi.mock('frappe-ui', async () => ({
  ...(await (await import('../helpers/frappeUi.js')).frappeUi(['call'])),
  call: async (url, args) => {
    const method = url.split('.').pop()
    state.calls.push([method, args])
    const answer = state.answers[method]
    if (answer instanceof Error) throw answer
    return answer
  },
}))
vi.mock('@/utils/visiblePolling', () => ({
  pollWhileVisible: (ask) => {
    state.poll = ask
    return () => (state.poll = null)
  },
}))

import VideoSubtitles from '@/components/doco/social/composer/VideoSubtitles.vue'
import { videos } from '@/composables/socialVideo'

const HEARD = [
  { start: 0.4, end: 2, text: 'Ya llegaron las fundas' },
  { start: 2.2, end: 4, text: 'eh' },
]
const clip = (subtitles, over) => ({
  name: 'v1',
  state: 'Ready',
  url: '/files/v.mp4',
  networks: {},
  subtitles: {
    can: true,
    state: '',
    error: '',
    phrases: [],
    burnt: false,
    source: '',
    ...subtitles,
  },
  ...over,
})
const id = (name) => document.querySelector(`[data-testid="${name}"]`)
const settle = async () => {
  for (let i = 0; i < 20; i++) {
    await Promise.resolve()
    await nextTick()
  }
}

let app
let host
let swapped
async function show(video) {
  videos.v1 = video
  host = document.createElement('div')
  document.body.appendChild(host)
  swapped = vi.fn()
  const props = {
    name: 'v1',
    clock: (s) => `0:0${Math.floor(s)}`,
    onSwap: swapped,
  }
  app = createApp({ render: () => h(VideoSubtitles, props) })
  app.config.globalProperties.__ = globalThis.__
  app.use(
    createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/', component: { render: () => null } }],
    }),
  )
  app.mount(host)
  await settle()
}
beforeEach(() => {
  state.calls = []
  state.answers = {}
  state.poll = null
})
afterEach(() => {
  app?.unmount()
  document.body.innerHTML = ''
  for (const name of Object.keys(videos)) delete videos[name]
})

describe('subtitles', () => {
  it('are not offered where the server cannot hear, nor before the video is ready', async () => {
    await show(clip({ can: false }))
    expect(id('subtitles')).toBeNull()
    app.unmount()
    await show(clip({}, { state: 'Converting' }))
    expect(id('subtitles')).toBeNull()
  })

  it('are asked for once and followed until the phrases are there', async () => {
    state.answers.hear_video = clip({ state: 'Listening' })
    await show(clip())
    id('subtitles-hear').click()
    await settle()
    expect(id('subtitles').textContent).toContain('Escuchando el video')
    expect(id('subtitles-hear')).toBeNull()
    state.answers.video_state = { v1: clip({ state: 'Heard', phrases: HEARD }) }
    await state.poll()
    await settle()
    expect(id('subtitles-open').textContent).toContain('Revisar subtítulos')
    expect(state.poll).toBeNull()
  })

  it('say why nobody was heard and let the person try again', async () => {
    await show(clip({ state: 'Failed', error: 'No se escucha a nadie.' }))
    expect(id('subtitles').textContent).toContain('No se escucha a nadie.')
    expect(id('subtitles-hear').textContent).toContain('Reintentar')
  })

  it('go on corrected, and the video that carries them takes the place in the post', async () => {
    state.answers.subtitle_video = clip(
      { burnt: true, source: 'v1' },
      { name: 'v2', state: 'Queued', url: '' },
    )
    await show(clip({ state: 'Heard', phrases: HEARD }))
    id('subtitles-open').click()
    await settle()
    const [first, second] = [id('subtitle-0'), id('subtitle-1')]
    first.value = 'Ya llegaron las fundas de iPhone'
    first.dispatchEvent(new Event('input'))
    second.value = ''
    second.dispatchEvent(new Event('input'))
    await settle()
    id('subtitles-save').click()
    await settle()
    const [method, args] = state.calls.at(-1)
    expect([method, args.name]).toEqual(['subtitle_video', 'v1'])
    expect(JSON.parse(args.phrases)).toEqual([
      { ...HEARD[0], text: 'Ya llegaron las fundas de iPhone' },
      { ...HEARD[1], text: '' },
    ])
    expect(swapped).toHaveBeenCalledWith({ video: 'v2', media_file: '' })
    expect(videos.v2.state).toBe('Queued')
    // what was heard stays as it was: the next correction starts from it
    expect(videos.v1.subtitles.phrases).toEqual(HEARD)
  })

  it('come off: the video without them goes back to the post', async () => {
    await show(clip({ burnt: true, source: 'v0', phrases: HEARD }))
    id('subtitles-remove').click()
    expect(swapped).toHaveBeenCalledWith({ video: 'v0', media_file: '' })
  })

  it('a refusal stays in the sheet with what the person wrote', async () => {
    state.answers.subtitle_video = Object.assign(new Error('x'), {
      messages: ['Deja al menos una frase para poner subtítulos.'],
    })
    await show(clip({ state: 'Heard', phrases: HEARD }))
    id('subtitles-open').click()
    await settle()
    id('subtitles-save').click()
    await settle()
    expect(document.body.textContent).toContain('Deja al menos una frase')
    expect(id('subtitle-0').value).toBe(HEARD[0].text)
    expect(swapped).not.toHaveBeenCalled()
  })
})
