// The composer opened on a post: which network it says the post lives on, and
// what it offers for a post the TikTok sync brought (a link out, no preview,
// nothing to edit). Sub-panels are stubbed; no network.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, ref } from 'vue'

const state = vi.hoisted(() => ({ call: vi.fn() }))
const panel = vi.hoisted(() => (name) => ({
  default: { name, render: () => null },
}))

vi.mock('frappe-ui', async () => {
  const { h } = await import('vue')
  const Shell = {
    props: ['open'],
    setup:
      (props, { slots }) =>
      () =>
        props.open ? h('div', slots.default?.()) : null,
  }
  return {
    BottomSheet: Shell,
    Dialog: Shell,
    call: (...args) => state.call(...args),
    createResource: vi.fn(),
    toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
    FileUploadHandler: class {},
  }
})
vi.mock('@/utils/dialogs', () => ({ inputDialog: vi.fn() }))
vi.mock('@/composables/breakpoint', async () => {
  const { ref } = await import('vue')
  return { isMobile: ref(false) }
})
vi.mock('@/components/doco/social/composer/VariantsPanel.vue', () =>
  panel('VariantsPanel'),
)
vi.mock('@/components/doco/social/composer/SuggestTimeButton.vue', () =>
  panel('SuggestTimeButton'),
)
vi.mock('@/components/doco/social/composer/MediaEditor.vue', () =>
  panel('MediaEditor'),
)
vi.mock('@/components/doco/social/composer/ReviewPanel.vue', () =>
  panel('ReviewPanel'),
)
vi.mock('@/components/doco/social/composer/TallerPhotosPanel.vue', () =>
  panel('TallerPhotosPanel'),
)
vi.mock('@/components/doco/social/composer/MusicPanel.vue', () => ({
  default: { name: 'MusicPanel', render: () => 'MusicPanel' },
}))
vi.mock('@/components/doco/social/composer/NetworkOptions.vue', () =>
  panel('NetworkOptions'),
)
vi.mock('@/components/doco/social/composer/ManualPublishPanel.vue', () =>
  panel('ManualPublishPanel'),
)

import SocialComposer from '@/components/doco/social/SocialComposer.vue'
import { videos } from '@/composables/socialVideo'

const POST = {
  name: 'SP-0001',
  title: 'Funda nueva',
  shop: 'Centro',
  status: 'Published',
  scheduled_time: '2026-07-15 09:30:00',
  channels: [],
}
const TIKTOK = {
  ...POST,
  source: 'TikTok',
  channels: [
    {
      channel: 'TikTok',
      status: 'Published',
      caption: 'Funda nueva #tienda',
      permalink: 'https://www.tiktok.example/@tienda/video/1',
    },
  ],
}
const FACEBOOK = {
  ...POST,
  source: 'Manual',
  channels: [
    {
      channel: 'FB Feed',
      status: 'Published',
      caption: 'Funda nueva',
      permalink: 'https://www.facebook.example/1',
    },
  ],
}

let app
let host
let composer

async function open(doc, props = {}) {
  state.call.mockReset()
  state.call.mockResolvedValue(doc)
  composer = ref(null)
  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp({
    render: () =>
      h(SocialComposer, {
        ref: composer,
        shopOptions: [{ name: 'Centro', shop_name: 'Centro' }],
        channels: ['FB Feed', 'IG Feed'],
        ...props,
      }),
  })
  app.config.globalProperties.__ = globalThis.__
  app.mount(host)
  await composer.value.openEdit({ name: doc.name })
  await nextTick()
}

afterEach(() => {
  app?.unmount()
  host?.remove()
})

describe('SocialComposer on a post that is live', () => {
  it('a TikTok post links to TikTok under its own icon and shows no preview', async () => {
    await open(TIKTOK)
    expect(state.call).toHaveBeenCalledWith(
      'doco_marketing.api.social.get_post',
      { name: 'SP-0001' },
    )
    const link = host.querySelector('a[href^="https://www.tiktok.example"]')
    expect(link.querySelector('[data-network="TikTok"]')).not.toBe(null)
    expect(link.textContent).toContain('Ver en TikTok')
    expect(link.getAttribute('target')).toBe('_blank')
    expect(host.querySelector('[data-testid="post-preview"]')).toBe(null)
    expect(host.textContent).toContain(
      'Publicación traída de TikTok — solo lectura.',
    )
    expect(host.textContent).not.toContain('Ver en Facebook')
  })

  it('an Instagram post is shown as Instagram shows it, never as a Facebook post', async () => {
    const row = { channel: 'IG Feed', status: 'Pending', caption: 'Funda' }
    await open({ ...POST, source: 'Manual', status: 'Draft', channels: [row] })
    expect(host.textContent).not.toContain('Me gusta')
    expect(host.querySelector('[data-testid="ig-frame"]')).not.toBe(null)
  })

  it('a Facebook post keeps its icon, its link and its preview', async () => {
    await open(FACEBOOK)
    const link = host.querySelector('a[href="https://www.facebook.example/1"]')
    expect(link.querySelector('[data-network="FB"]')).not.toBe(null)
    expect(link.textContent).toContain('Ver en Facebook')
    expect(host.querySelector('[data-testid="post-preview"]')).not.toBe(null)
    expect(host.textContent).toContain(
      'Publicación en vivo o cancelada — solo lectura.',
    )
  })
})

describe('SocialComposer on a post that did not go out', () => {
  const FAILED = {
    ...FACEBOOK,
    status: 'Failed',
    channels: [
      {
        channel: 'FB Feed',
        status: 'Failed',
        caption: 'Texto viejo',
        error: 'Traceback (most recent call last): HTTP 400',
      },
    ],
  }
  const failed = {
    channel: 'FB Feed',
    status: 'Failed',
    state: 'failed',
    caption: 'Texto viejo',
    why: 'Es igual a la última publicación de la página.',
    next: 'Cambia el texto y toca Reintentar.',
    can_retry: true,
    fix_text: true,
  }
  const answer = (channel, status) => ({
    status,
    can_publish: true,
    channels: [channel],
    held: null,
  })

  async function openWith(doc, answers) {
    await open(doc)
    app.unmount()
    host.remove()
    const composer = ref(null)
    host = document.createElement('div')
    document.body.appendChild(host)
    state.call.mockImplementation(async (url) => {
      const method = url.split('.').pop()
      return method in answers ? answers[method] : doc
    })
    app = createApp({
      render: () => h(SocialComposer, { ref: composer, channels: ['FB Feed'] }),
    })
    app.config.globalProperties.__ = globalThis.__
    app.mount(host)
    await composer.value.openEdit({ name: doc.name })
    for (let i = 0; i < 4; i++) await nextTick()
  }

  it('says the reason in words, and takes the text and the state it went out with', async () => {
    await openWith(FAILED, {
      state: answer(failed, 'Failed'),
      retry: answer(
        {
          ...failed,
          status: 'Published',
          state: 'live',
          permalink: 'https://www.facebook.example/2',
        },
        'Published',
      ),
    })
    expect(host.textContent).toContain('Es igual a la última publicación')
    expect(host.textContent).not.toContain('Traceback')
    const field = host.querySelector('[data-testid="text-FB Feed"]')
    field.value = 'Texto nuevo'
    field.dispatchEvent(new Event('input'))
    await nextTick()
    host.querySelector('[data-testid="retry-FB Feed"]').click()
    await vi.waitFor(() =>
      expect(
        host.querySelector('a[href="https://www.facebook.example/2"]'),
      ).not.toBe(null),
    )
    await nextTick()
    expect(host.textContent).toContain('Publicada')
    expect(
      [...host.querySelectorAll('textarea')].map((el) => el.value),
    ).toContain('Texto nuevo')
  })

  it('a post held for stock does not promise to go out by itself', async () => {
    const scheduled = {
      ...FACEBOOK,
      status: 'Scheduled',
      scheduled_time: '2026-07-15 09:30:00',
      media: [{ media_file: '/files/a.jpg', media_type: 'Image' }],
      channels: [{ channel: 'FB Feed', status: 'Pending', caption: 'Funda' }],
    }
    await openWith(scheduled, {})
    expect(host.textContent).toContain('Sale sola a las 09:30.')
    app.unmount()
    host.remove()
    await openWith(
      { ...scheduled, stock_held_at: '2026-07-15 09:30:04.120000' },
      {
        state: {
          ...answer({ ...failed, status: 'Pending', state: '' }, 'Scheduled'),
          held: { why: 'Se agotó Funda azul.', back: false },
        },
      },
    )
    expect(host.textContent).not.toContain('Sale sola')
    expect(host.textContent).toContain('Se agotó Funda azul.')
  })
})

describe("SocialComposer on a draft with the person's own video", () => {
  const PICTURE = { media_file: '/files/a.jpg', media_type: 'Image' }
  const CLIP = { media_file: '', media_type: 'Video', video: 'v1' }
  const draft = (media) => ({
    ...POST,
    status: 'Draft',
    can_approve: true,
    media,
    channels: [{ channel: 'FB Reel', status: 'Pending', caption: 'Hola' }],
  })
  const button = (words) =>
    [...host.querySelectorAll('button')].find(
      (b) => b.textContent.trim() === words,
    )
  afterEach(() => delete videos.v1)

  it('programs and publishes only when the video is ready; the draft is always saved', async () => {
    videos.v1 = { name: 'v1', state: 'Converting', networks: {} }
    await open(draft([PICTURE, CLIP]))
    expect(
      host.querySelector('[data-testid="video-hold"]').textContent,
    ).toContain('El video se está preparando')
    expect(button('Programar').disabled).toBe(true)
    expect(button('Guardar borrador').disabled).toBe(false)
    videos.v1 = { name: 'v1', state: 'Ready', networks: {} }
    await nextTick()
    expect(host.querySelector('[data-testid="video-hold"]')).toBe(null)
    expect(button('Programar').disabled).toBe(false)
  })

  it('offers the song only while no video of the person is there', async () => {
    await open(draft([PICTURE, CLIP]))
    expect(host.textContent).not.toContain('MusicPanel')
    app.unmount()
    host.remove()
    await open(draft([PICTURE]))
    expect(host.textContent).toContain('MusicPanel')
  })
})

describe('what is not saved yet', () => {
  const DRAFT = {
    ...FACEBOOK,
    status: 'Draft',
    channels: [{ channel: 'FB Feed', status: 'Pending', caption: 'Hola' }],
  }

  it('is what the person changed, and never what the server wrote', async () => {
    await open(DRAFT)
    expect(composer.value.unsaved()).toBe(false)
    host.querySelector('textarea').value = 'Otro texto'
    host.querySelector('textarea').dispatchEvent(new Event('input'))
    await nextTick()
    expect(composer.value.unsaved()).toBe(true)
    // the same post read again after a save of one of its panels
    await composer.value.openEdit({ name: DRAFT.name })
    await nextTick()
    expect(composer.value.unsaved()).toBe(false)
  })

  it('a network the site has turned off is said, and only then', async () => {
    await open({
      ...DRAFT,
      channels: [{ channel: 'IG Feed', status: 'Pending', caption: 'Hola' }],
    })
    expect(host.querySelector('[data-testid="network-off"]')).toBe(null)
    app.unmount()
    host.remove()
    await open(
      {
        ...DRAFT,
        channels: [{ channel: 'IG Feed', status: 'Pending', caption: 'Hola' }],
      },
      { off: ['IG'] },
    )
    expect(
      host.querySelector('[data-testid="network-off"]').textContent,
    ).toContain('Instagram está apagado')
  })
})
