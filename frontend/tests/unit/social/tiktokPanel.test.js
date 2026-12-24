// «Mandar a TikTok» in the composer and the songs people use there: what the worker
// reads in each state of the send, and what the server is asked. No network, no sound.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, reactive } from 'vue'

const state = vi.hoisted(() => ({
  call: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
  copied: [],
}))
vi.mock('frappe-ui', () => ({
  call: (...args) => state.call(...args),
  toast: state.toast,
}))
vi.mock('@/documentos/tools', () => ({
  copyText: async (text) => {
    state.copied.push(text)
    return true
  },
}))

import TikTokPanel from '@/components/doco/social/composer/TikTokPanel.vue'
import TikTokSongs from '@/components/doco/social/composer/TikTokSongs.vue'

const API = 'doco_marketing.api.tiktok.'
const VIDEO = { media_file: '/files/SP-1-reel-101010.mp4', media_type: 'Video' }
const PHOTO = { media_file: '/files/a.jpg', media_type: 'Image' }
const READY = {
  available: true,
  account: { title: '@tienda.centro', connected: true, can_draft: true },
  can_connect: false,
  connect_at: '/crm/ventas/canales',
  kind: 'video',
  count: 0,
  media: [VIDEO.media_file],
  silent: false,
  branded: false,
  caption: 'Llegaron las baterías',
  problem: '',
  draft: null,
  songs: false,
}
const sent = (draft) => ({
  ...READY,
  draft: { why: '', silent: false, link: '', ...draft },
})

let answers
let app
let root
let props
const $ = (id) => root.querySelector(`[data-testid="${id}"]`)
const asked = (name) =>
  state.call.mock.calls.filter(([m]) => m === API + name).map(([, a]) => a)
const settle = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve()
  await nextTick()
}
const clock = async (ms) => {
  await vi.advanceTimersByTimeAsync(ms)
  await settle()
}

async function open(component = TikTokPanel, more = {}) {
  props = reactive({
    postName: 'SP-1',
    shop: 'Centro',
    media: [PHOTO, VIDEO],
    caption: 'Llegaron las baterías',
    ...more,
  })
  root = document.createElement('div')
  document.body.append(root)
  app = createApp({ render: () => h(component, { ...props }) })
  app.config.globalProperties.__ = globalThis.__
  app.mount(root)
  await settle()
}

beforeEach(() => {
  vi.useFakeTimers()
  state.copied.length = 0
  answers = { draft: READY }
  state.call.mockImplementation(async (method, args) => {
    let answer = answers[method.replace(API, '')]
    if (typeof answer === 'function') answer = answer(args)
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

describe('TikTokPanel', () => {
  it('shows nothing while the shop has the drafts off, or the server is older', async () => {
    answers.draft = { available: false }
    await open()
    expect($('tiktok-panel')).toBe(null)
    app.unmount()
    root.remove()
    answers.draft = new Error('no such method')
    await open()
    expect($('tiktok-panel')).toBe(null)
    expect(state.toast.error).not.toHaveBeenCalled()
  })

  it('sends, follows it, and leaves the steps a person finishes in TikTok', async () => {
    await open()
    expect($('tiktok-panel').textContent).toContain('@tienda.centro')
    answers.send_draft = sent({ state: 'queued' })
    $('tiktok-send').click()
    await settle()
    expect(asked('send_draft')).toEqual([{ post: 'SP-1' }])
    expect($('tiktok-panel').textContent).toContain('Enviando…')
    expect($('tiktok-send')).toBe(null)
    answers.draft = sent({ state: 'processing' })
    await clock(4000)
    expect($('tiktok-panel').textContent).toContain('TikTok la prepara…')
    answers.draft = sent({ state: 'inbox' })
    await clock(4000)
    expect(
      [...$('tiktok-steps').children].map((li) => li.children[1].textContent),
    ).toEqual([
      'Abre el aviso en la bandeja de TikTok',
      'Pega el texto',
      'Ponle una canción',
      'Publícala',
    ])
    $('tiktok-copy').click()
    await settle()
    expect(state.copied).toEqual(['Llegaron las baterías'])
    expect($('tiktok-send').textContent).toContain('Mandar otra vez')
    const reads = asked('draft').length
    await clock(60000)
    expect(asked('draft').length).toBe(reads) // a person may take days
  })

  it('opened again, asks TikTok whether it was published and links it', async () => {
    answers.draft = sent({ state: 'inbox' })
    answers.check_draft = sent({ state: 'inbox' })
    await open()
    expect(asked('check_draft')).toEqual([{ post: 'SP-1' }])
    answers.draft = sent({
      state: 'posted',
      link: 'https://www.tiktok.com/@tienda.centro/video/1',
    })
    await clock(4000)
    expect($('tiktok-panel').textContent).toContain('Publicada')
    expect(root.querySelector('a').getAttribute('href')).toBe(
      'https://www.tiktok.com/@tienda.centro/video/1',
    )
    expect($('tiktok-steps')).toBe(null)
  })

  it('photos carry their text, so nobody is asked to paste it', async () => {
    answers.draft = {
      ...sent({ state: 'inbox' }),
      kind: 'photos',
      media: [PHOTO.media_file],
    }
    answers.check_draft = answers.draft
    await open(TikTokPanel, { media: [PHOTO] })
    expect($('tiktok-steps').textContent).not.toContain('Pega el texto')
    expect($('tiktok-copy')).toBe(null)
  })

  it("says before sending that Meta's song stays behind and that the shop's name is on it", async () => {
    answers.draft = { ...READY, silent: true, branded: true }
    await open()
    expect($('tiktok-notes').textContent).toContain('Va sin sonido')
    expect($('tiktok-notes').textContent).toContain('nombre de la tienda')
    expect($('tiktok-send').disabled).toBe(false)
  })

  it('sends only what is saved, and says what is missing', async () => {
    await open()
    expect($('tiktok-send').disabled).toBe(false)
    props.media = [PHOTO]
    await settle()
    expect($('tiktok-send').disabled).toBe(true)
    expect($('tiktok-stop').textContent).toContain('Guarda la publicación')
    // an uploaded video is told by its record: it has no file while it is prepared
    answers.draft = { ...READY, media: ['SV-1'], problem: 'Se prepara.' }
    props.media = [
      PHOTO,
      { media_type: 'Video', media_file: '', video: 'SV-1' },
    ]
    await settle()
    expect($('tiktok-stop').textContent).toContain('Se prepara.')
    props.media = [
      PHOTO,
      { media_type: 'Video', media_file: '/files/otro.mp4', video: 'SV-2' },
    ]
    await settle()
    expect($('tiktok-stop').textContent).toContain('Guarda la publicación')
    props.media = [PHOTO, VIDEO]
    answers.draft = { ...READY, problem: 'El video dura 10:01.' }
    await settle()
    expect($('tiktok-stop').textContent).toContain('El video dura 10:01.')
  })

  it('a refusal shows its reason and can be sent again', async () => {
    answers.draft = sent({ state: 'failed', why: 'Publica o borra alguno.' })
    await open()
    expect($('tiktok-why').textContent).toContain('Publica o borra alguno.')
    answers.send_draft = Object.assign(new Error('x'), {
      messages: ['Falta que un gestor la apruebe.'],
    })
    $('tiktok-send').click()
    await settle()
    expect(state.toast.error).toHaveBeenCalledWith(
      'Falta que un gestor la apruebe.',
    )
    expect($('tiktok-send').disabled).toBe(false)
  })

  it('without the permission it leads to Canales, or to who may give it', async () => {
    const account = { ...READY.account, can_draft: false }
    answers.draft = { ...READY, account }
    await open()
    expect($('tiktok-panel').textContent).toContain(
      'Pídeselo a un responsable de marketing.',
    )
    expect($('tiktok-connect')).toBe(null)
    answers.draft = { ...READY, account: null, can_connect: true }
    window.dispatchEvent(new Event('focus'))
    await settle()
    expect($('tiktok-connect').getAttribute('href')).toBe('/crm/ventas/canales')
    expect($('tiktok-panel').textContent).toContain('no tiene TikTok conectado')
    answers.draft = READY
    window.dispatchEvent(new Event('focus'))
    await settle()
    expect($('tiktok-send')).not.toBe(null)
  })
})

describe('TikTokSongs', () => {
  const SONG = {
    id: '1',
    title: 'Sunset in Girona',
    artist: 'Noah Preminger',
    seconds: 281,
    cover: '',
    preview: 'https://sf16.tiktokcdn.com/part',
  }
  const plays = []
  class FakeAudio {
    constructor(src) {
      this.src = src
      plays.push(this)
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
  const tab = (label) =>
    [...root.querySelectorAll('[role="radio"]')].find((b) =>
      b.textContent.includes(label),
    )

  beforeEach(() => {
    plays.length = 0
    vi.stubGlobal('Audio', FakeAudio)
    answers.songs = ({ world }) => ({
      country: { code: 'CO', name: 'Colombia' },
      songs: world ? [{ ...SONG, id: '2', title: 'Otra' }] : [SONG],
    })
  })

  it("starts in the shop's country, plays one at a time and copies the name to look for", async () => {
    await open(TikTokSongs)
    expect(asked('songs')).toEqual([{ shop: 'Centro', world: 0 }])
    $('tiktok-hear').click()
    await settle()
    expect(plays.filter((a) => a.on).map((a) => a.src)).toEqual([SONG.preview])
    $('tiktok-copy-song').click()
    await settle()
    expect(state.copied).toEqual(['Sunset in Girona Noah Preminger'])
    tab('Mundo').click()
    await settle()
    expect(asked('songs').at(-1)).toEqual({ shop: 'Centro', world: 1 })
    expect(plays.some((a) => a.on)).toBe(false)
    expect(root.textContent).toContain('Otra')
  })

  it('a country without a list says so and keeps the world at hand', async () => {
    answers.songs = { country: { code: 'BZ', name: 'Belice' }, songs: [] }
    await open(TikTokSongs)
    expect(root.textContent).toContain('TikTok no tiene lista de Belice')
    expect(tab('Mundo')).toBeTruthy()
  })

  it('a refusal is said and can be tried again', async () => {
    answers.songs = Object.assign(new Error('x'), {
      messages: ['TikTok no respondió. Intenta de nuevo en un momento.'],
    })
    await open(TikTokSongs)
    expect(root.textContent).toContain('TikTok no respondió.')
    answers.songs = { country: null, songs: [SONG] }
    ;[...root.querySelectorAll('button')]
      .find((b) => b.textContent.includes('Reintentar'))
      .click()
    await settle()
    expect(root.textContent).toContain('Sunset in Girona')
    expect(root.querySelector('[role="radiogroup"]')).toBe(null)
  })
})
