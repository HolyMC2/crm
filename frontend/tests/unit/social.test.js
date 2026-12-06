import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, nextTick, reactive } from 'vue'
import SocialMentions from '@/pages/SocialMentions.vue'
import {
  captureHealthLabel,
  newCaptureHealthRequests,
} from '../../src/utils/socialCaptureHealth'
import * as daily from '@/composables/socialDaily'

const api = vi.hoisted(() => ({
  calls: [],
  resources: [],
  behavior: async () => ({}),
  session: null,
  push: vi.fn(),
}))

vi.mock('frappe-ui', async () => {
  const { reactive } = await import('vue')
  return {
    call: (...args) => {
      api.calls.push(args)
      return api.behavior(...args)
    },
    createResource: (options) => {
      const resource = reactive({
        data: options.url.endsWith('get_shops')
          ? { shops: [], is_manager: true }
          : [],
        loading: false,
        error: null,
        reload: vi.fn(),
      })
      api.resources.push(resource)
      return resource
    },
    toast: { success: vi.fn(), error: vi.fn() },
    dayjsLocal: vi.fn(),
    dayjs: vi.fn(),
    getConfig: vi.fn(),
  }
})

vi.mock('vue-router', () => ({
  useRouter: () => ({ push: (...args) => api.push(...args) }),
}))

vi.mock('@/stores/session', () => ({ sessionStore: () => api.session }))

vi.mock('@/components/SocialCaptureHealth.vue', () => ({
  default: defineComponent({
    props: ['shop'],
    setup(props) {
      return () =>
        h('div', { 'data-testid': 'capture-health', 'data-shop': props.shop })
    },
  }),
}))

describe('socialCapture', () => {
  let app, el

  async function flush() {
    await Promise.resolve()
    await nextTick()
    await Promise.resolve()
  }

  function mount(rows = []) {
    el = document.createElement('div')
    document.body.appendChild(el)
    app = createApp(SocialMentions)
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
    api.resources[1].data = rows
    return el
  }

  const row = {
    name: 'MENTION-1',
    mention_type: 'Reseña',
    author_username: 'referrer',
    status: 'Nuevo',
    text: 'Contexto público',
  }

  beforeEach(() => {
    api.calls = []
    api.resources = []
    api.session = reactive({ user: 'staff@example.test' })
    api.push.mockReset()
    api.push.mockResolvedValue(undefined)
    api.behavior = async () => ({ name: 'INQ-7' })
  })

  afterEach(() => {
    app?.unmount()
    el?.remove()
  })

  describe('Social Menciones inquiry capture', () => {
    it('uses the adapter with only the mention ID and opens the serialized inquiry result', async () => {
      mount([row])
      await nextTick()
      el.querySelector('[data-testid="mention-capture-0"]').click()
      await flush()
      expect(api.calls).toEqual([
        [
          'doco_marketing.services.social.referrals.capture_mention',
          { name: 'MENTION-1' },
        ],
      ])
      expect(api.push).toHaveBeenCalledWith({
        name: 'Inquiries',
        query: { name: 'INQ-7' },
      })
      expect(el.textContent).toContain('Abrir consulta capturada')
    })

    it('shows an inline failure and retries the same source without navigating', async () => {
      api.behavior = async () => {
        throw { exc_type: 'PermissionError' }
      }
      mount([row])
      await nextTick()
      el.querySelector('[data-testid="mention-capture-0"]').click()
      await flush()
      expect(el.querySelector('[role="alert"]').textContent).toContain(
        'No tienes permiso',
      )
      expect(api.push).not.toHaveBeenCalled()
      el.querySelector('[data-testid="mention-capture-0"]').click()
      await flush()
      expect(api.calls[1]).toEqual(api.calls[0])
    })

    it('does not navigate on a capture response from a previous actor', async () => {
      let finish
      api.behavior = () =>
        new Promise((resolve) => {
          finish = resolve
        })
      mount([row])
      await nextTick()
      el.querySelector('[data-testid="mention-capture-0"]').click()
      api.session.user = 'different@example.test'
      finish({ name: 'INQ-SECRET' })
      await flush()
      expect(api.push).not.toHaveBeenCalled()
      expect(el.textContent).not.toContain('INQ-SECRET')
    })

    it('keeps manual capture visible and describes incomplete social coverage honestly', () => {
      mount()
      const manualLinks = [...el.querySelectorAll('[data-route]')].filter(
        (link) => JSON.parse(link.dataset.route) === '/inquiries?capture=1',
      )
      expect(manualLinks).toHaveLength(2)
      expect(el.textContent).toContain('no están garantizadas')
      expect(el.textContent).not.toContain('aparecerá aquí automáticamente')
      expect(
        el.querySelector('[data-testid="capture-health"]').dataset.shop,
      ).toBe('')
    })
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
