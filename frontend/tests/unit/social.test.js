import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, nextTick, reactive } from 'vue'
import CommentCard from '@/components/doco/social/CommentCard.vue'
import CommentsPanel from '@/components/doco/social/CommentsPanel.vue'
import {
  captureHealthLabel,
  newCaptureHealthRequests,
} from '../../src/utils/socialCaptureHealth'
import * as daily from '@/composables/socialDaily'

const api = vi.hoisted(() => ({
  calls: [],
  behavior: async () => ({}),
  session: null,
  push: vi.fn(),
}))

vi.mock('frappe-ui', () => ({
  call: (...args) => {
    api.calls.push(args)
    return api.behavior(...args)
  },
  createResource: () => ({ data: null, reload: vi.fn() }),
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
  FileUploadHandler: class {},
  dayjsLocal: vi.fn(),
  dayjs: vi.fn(),
  getConfig: vi.fn(),
}))

vi.mock('vue-router', async (original) => ({
  ...(await original()),
  useRouter: () => ({ push: (...args) => api.push(...args) }),
}))

vi.mock('@/stores/session', () => ({ sessionStore: () => api.session }))

describe('comments of Redes', () => {
  const MENTION = {
    kind: 'mention',
    name: 'SM-1',
    type: 'Reseña',
    network: 'FB',
    author: 'Laura Peñuelas',
    text: 'Quedó como nuevo',
    status: 'Nuevo',
    raised_at: '2026-12-24 10:00:00',
    rating: 5,
  }
  const COMMENT = {
    kind: 'comment',
    name: 'SC-1',
    type: 'Comentario',
    network: 'IG',
    author: 'pedro',
    text: '¿Cuánto cuesta?',
    status: 'Nuevo',
    raised_at: '2026-12-24 11:00:00',
    post: { name: 'SP-1', title: 'Fundas' },
  }
  const ALL = { mention: true, comment: true }
  let app, el, seen

  async function settle() {
    for (let i = 0; i < 6; i++) await nextTick()
  }
  function mount(component, props) {
    seen = []
    el = document.createElement('div')
    document.body.appendChild(el)
    app = createApp({
      render: () =>
        h(component, {
          onDone: (row) => seen.push(['done', row.name]),
          onChanged: (row) => seen.push(['changed', row.name]),
          onOpenPost: (name) => seen.push(['open', name]),
          ...props,
        }),
    })
    app.component(
      'RouterLink',
      defineComponent({
        props: ['to'],
        setup(props, { slots }) {
          return () =>
            h(
              'a',
              { 'data-route': JSON.stringify(props.to) },
              slots.default?.(),
            )
        },
      }),
    )
    app.config.globalProperties.__ = globalThis.__
    app.mount(el)
  }
  const at = (id) => el.querySelector(`[data-testid="${id}"]`)
  const asked = (method) => api.calls.filter(([name]) => name.endsWith(method))

  beforeEach(() => {
    api.calls = []
    api.session = reactive({ user: 'staff@example.test' })
    api.push.mockReset()
    api.push.mockResolvedValue(undefined)
    api.behavior = async () => ({ name: 'INQ-7' })
  })
  afterEach(() => {
    app?.unmount()
    el?.remove()
  })

  it('an answer is written first, says it is public, and only then goes out', async () => {
    mount(CommentCard, { row: COMMENT, can: ALL })
    expect(at('comment-send').textContent).toContain('Responder')
    at('comment-send').click()
    await settle()
    expect(asked('reply_public')).toEqual([])
    expect(at('comment-send').textContent).toContain('Publicar respuesta')
    expect(at('comment-send').disabled).toBe(true)
    const field = el.querySelector('textarea')
    field.value = ' Desde $150 '
    field.dispatchEvent(new Event('input'))
    await settle()
    at('comment-send').click()
    await settle()
    expect(asked('reply_public')).toEqual([
      [
        'doco_marketing.api.comments.reply_public',
        { comment_name: 'SC-1', message: 'Desde $150' },
      ],
    ])
    expect(seen).toEqual([['done', 'SC-1']])
  })

  it('a refusal stays in the card with what was written', async () => {
    api.behavior = async () => {
      throw { messages: ['Facebook rechazó la respuesta.'] }
    }
    mount(CommentCard, { row: { ...MENTION, reply: 'Gracias' }, can: ALL })
    at('comment-send').click()
    await settle()
    at('comment-send').click()
    await settle()
    expect(el.querySelector('[role="alert"]').textContent).toContain(
      'Facebook rechazó la respuesta.',
    )
    expect(el.querySelector('textarea').value).toBe('Gracias')
    expect(seen).toEqual([])
  })

  it('who may not answer reads it and gets no button that would be refused', () => {
    mount(CommentCard, { row: MENTION, can: { mention: false } })
    expect(el.textContent).toContain('Quedó como nuevo')
    for (const id of ['send', 'suggest', 'dismiss', 'testimonial'])
      expect(at(`comment-${id}`), id).toBeNull()
    expect(at('comment-capture')).not.toBeNull()
  })

  it('each kind is set aside where it lives, and our post opens from its comment', async () => {
    mount(CommentCard, { row: COMMENT, can: ALL })
    at('comment-place').click()
    at('comment-dismiss').click()
    await settle()
    expect(seen).toEqual([
      ['open', 'SP-1'],
      ['done', 'SC-1'],
    ])
    expect(api.calls).toEqual([
      [
        'doco_marketing.api.social_today.set_comment_status',
        { name: 'SC-1', status: 'Descartado' },
      ],
    ])
  })

  it('an inquiry is kept with the mention alone, and opens', async () => {
    mount(CommentCard, { row: MENTION, can: ALL })
    at('comment-capture').click()
    await settle()
    expect(api.calls).toEqual([
      [
        'doco_marketing.services.social.referrals.capture_mention',
        { name: 'SM-1' },
      ],
    ])
    expect(api.push).toHaveBeenCalledWith({
      name: 'Inquiries',
      query: { name: 'INQ-7' },
    })
    expect(el.textContent).toContain('Abrir la consulta')
  })

  it('an inquiry that fails says why, does not navigate and can be asked again', async () => {
    api.behavior = async () => {
      throw { exc_type: 'PermissionError' }
    }
    mount(CommentCard, { row: MENTION, can: ALL })
    at('comment-capture').click()
    await settle()
    expect(el.querySelector('[role="alert"]').textContent).toContain(
      'No tienes permiso',
    )
    expect(api.push).not.toHaveBeenCalled()
    at('comment-capture').click()
    await settle()
    expect(api.calls[1]).toEqual(api.calls[0])
  })

  it('an inquiry answered to another person signed in meanwhile is dropped', async () => {
    let finish
    api.behavior = () => new Promise((resolve) => (finish = resolve))
    mount(CommentCard, { row: MENTION, can: ALL })
    at('comment-capture').click()
    api.session.user = 'different@example.test'
    finish({ name: 'INQ-SECRET' })
    await settle()
    expect(api.push).not.toHaveBeenCalled()
    expect(el.textContent).not.toContain('Abrir la consulta')
  })

  it('the list opens on what nobody answered and reads the branch picked', async () => {
    api.behavior = async (method) =>
      method.endsWith('get_comments')
        ? { rows: [COMMENT, MENTION], new: 2, can: ALL }
        : null
    mount(CommentsPanel, { shop: 'Centro' })
    await vi.waitFor(() =>
      expect(el.querySelectorAll('[data-comment]')).toHaveLength(2),
    )
    expect(asked('get_comments')[0][1]).toEqual({
      shop: 'Centro',
      status: 'Nuevo',
    })
    el.querySelector('[data-chip=""]').click()
    await settle()
    expect(asked('get_comments')[1][1].status).toBeUndefined()
  })

  it('an empty list says what Meta does not promise and how to write one down', async () => {
    api.behavior = async () => ({ rows: [], new: 0, can: ALL })
    mount(CommentsPanel, {})
    await vi.waitFor(() =>
      expect(el.querySelector('[data-route]')).not.toBeNull(),
    )
    expect(el.textContent).toContain('no están garantizadas')
    expect(JSON.parse(el.querySelector('[data-route]').dataset.route)).toBe(
      '/inquiries?capture=1',
    )
  })
})

describe('socialCaptureHealth', () => {
  describe('social capture evidence', () => {
    it('does not turn an existing subscription into a delivery guarantee', () => {
      expect(
        captureHealthLabel('subscription_present_delivery_unverified'),
      ).toContain('recepción sin comprobar')
      expect(captureHealthLabel('surprise_state')).toBe(
        'Conexión sin verificar',
      )
      expect(captureHealthLabel('missing_mention_subscription')).toContain(
        'Falta',
      )
    })

    it('rejects an old provider response after branch change, logout or unmount', () => {
      const requests = newCaptureHealthRequests()
      const oldBranch = requests.invalidate()
      const newBranch = requests.invalidate()
      expect(requests.current(oldBranch)).toBe(false)
      expect(requests.current(newBranch)).toBe(true)
      requests.invalidate()
      expect(requests.current(newBranch)).toBe(false)
    })
  })
})

// Post diario del taller (Redes): the composer's next step, who has the post, the
// photo pick and the manual-publish link check.
describe('socialDaily', () => {
  const load = async () => daily

  const picture = { media_file: '/files/a.jpg', media_type: 'Image' }

  describe('nextStep: what a saved post needs next', () => {
    it('a post without a picture asks for the taller photos first', async () => {
      const { nextStep } = await load()
      expect(nextStep({ name: 'SP-1', status: 'Draft', media: [] }).key).toBe(
        'fotos',
      )
    })

    it('a caption with a problem is fixed before anything else', async () => {
      const { nextStep } = await load()
      const step = nextStep(
        { name: 'SP-1', status: 'Pending Approval', media: [picture] },
        { issues: ['garantía no documentada'] },
      )
      expect(step.key).toBe('texto')
      expect(step.text).toContain('garantía no documentada')
    })

    it('a pending post: a manager approves, anyone else waits for one', async () => {
      const { nextStep } = await load()
      const post = {
        name: 'SP-1',
        status: 'Pending Approval',
        media: [picture],
      }
      expect(nextStep(post, { canApprove: true }).key).toBe('aprobar')
      expect(nextStep(post, { canApprove: false }).key).toBe('gestor')
    })

    it('a hand-published post asks for the link, whoever looks', async () => {
      const { nextStep } = await load()
      const post = {
        name: 'SP-1',
        status: 'Pending Approval',
        manual_publish: 1,
        media: [picture],
      }
      expect(nextStep(post, { canApprove: true }).key).toBe('mano')
    })

    it('a scheduled post says its hour; a published one has nothing left', async () => {
      const { nextStep } = await load()
      expect(
        nextStep({
          name: 'SP-1',
          status: 'Scheduled',
          scheduled_time: '2026-11-16 19:00:00',
          media: [picture],
        }).text,
      ).toBe('Sale sola a las 19:00.')
      expect(nextStep({ name: 'SP-1', status: 'Published' }).key).toBe('hecho')
      expect(nextStep({ name: '' })).toBeNull()
    })
  })

  describe('reviewLine and initials', () => {
    it('names who has it open, else who did it', async () => {
      const { reviewLine } = await load()
      expect(
        reviewLine([
          { user: 'j', full_name: 'Jennifer Corona', status: 'Open' },
          { user: 't', full_name: 'Teresa García', status: 'Open' },
        ]),
      ).toBe('Lo revisan Jennifer Corona y Teresa García')
      expect(
        reviewLine([
          { user: 'j', full_name: 'Jennifer Corona', status: 'Closed' },
        ]),
      ).toBe('Lo revisó Jennifer Corona')
      expect(reviewLine([])).toBe('')
    })

    it('grey initials from a full name', async () => {
      const { initials } = await load()
      expect(initials('Teresa Rubí García')).toBe('TR')
      expect(initials('')).toBe('?')
    })
  })

  describe('the photo pick', () => {
    const one = { name: 'RPH-3', type: 'Después' }
    const other = { name: 'RPH-4', type: 'Después' }

    it('one photo after the repair: a new tap replaces it', async () => {
      const { pickPhoto } = await load()
      expect(pickPhoto(null, one)).toBe(one)
      expect(pickPhoto(one, other)).toBe(other)
    })

    it('a second tap takes it out', async () => {
      const { pickPhoto } = await load()
      expect(pickPhoto(one, one)).toBeNull()
    })
  })

  describe('links and songs', () => {
    it('knows a Facebook or Instagram link and nothing else', async () => {
      const { linkPlatform } = await load()
      expect(linkPlatform('https://www.facebook.com/doco/posts/1')).toBe(
        'Facebook',
      )
      expect(linkPlatform('https://fb.watch/abc')).toBe('Facebook')
      expect(linkPlatform('https://www.instagram.com/p/xyz/')).toBe('Instagram')
      expect(linkPlatform('https://evil.com/instagram.com')).toBe('')
      expect(linkPlatform('no es un enlace')).toBe('')
    })

    it('a song length reads m:ss', async () => {
      const { songLength } = await load()
      expect(songLength(65.4)).toBe('1:05')
      expect(songLength(null)).toBe('')
    })
  })
})
