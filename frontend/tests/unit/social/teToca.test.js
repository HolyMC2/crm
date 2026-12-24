// «Te toca» of Redes: what the person sees first, what each tap asks, and that a thing
// dealt with leaves at once and comes back when it was not. The network is stubbed; the
// cards, the panel of a failed network and the undo window are the real ones.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, reactive, ref } from 'vue'

const api = vi.hoisted(() => ({ calls: [], answer: async () => null }))
const toasts = vi.hoisted(() => ({ list: [] }))

vi.mock('frappe-ui', () => {
  const add = (kind) => (message, opts) => {
    toasts.list.push({ kind, message, opts })
    return `toast-${toasts.list.length}`
  }
  return {
    call: (...args) => {
      api.calls.push(args)
      return api.answer(...args)
    },
    createResource: () => ({ data: null, reload: vi.fn() }),
    toast: Object.assign(add('plain'), {
      success: add('success'),
      error: add('error'),
      info: add('info'),
      loading: add('loading'),
      create: add('create'),
      remove: vi.fn(),
      dismiss: vi.fn(),
    }),
    FileUploadHandler: class {},
  }
})
vi.mock('@/stores/session', () => ({
  sessionStore: () => ({ user: 'ana@example.test' }),
}))
vi.mock('@/utils/dialogs', () => ({
  inputDialog: ({ onConfirm }) => onConfirm('Otra foto'),
  confirmDialog: vi.fn(),
}))

import TeToca from '@/components/doco/social/TeToca.vue'
import CalendarTools from '@/components/doco/social/CalendarTools.vue'
import { useDecidePost } from '@/composables/socialDecide'
import { useSocialToday } from '@/composables/socialToday'
import { blankRule, ruleWords } from '@/composables/socialRules'
import { UNDO_MS } from '@/utils/undoWindow'

const NOW = new Date(2026, 11, 24, 15, 10)
const post = (name, over = {}) => ({
  name,
  title: `Post ${name}`,
  status: 'Pending Approval',
  scheduled_time: '2026-12-28 19:00:00',
  shop: 'Centro',
  manual_publish: 0,
  channels: [{ channel: 'FB Feed', status: 'Pending' }],
  images: [],
  caption: 'Hola',
  ...over,
})
const FAILED = post('SP-1', {
  status: 'Partially Published',
  channels: [
    { channel: 'FB Feed', status: 'Published' },
    { channel: 'IG Feed', status: 'Failed' },
  ],
  state: {
    status: 'Partially Published',
    can_publish: true,
    can_set_up: false,
    held: null,
    channels: [
      {
        channel: 'IG Feed',
        status: 'Failed',
        state: 'failed',
        why: 'La foto es muy alta.',
        next: 'Recórtala.',
        can_retry: true,
        caption: '',
      },
    ],
  },
})
const GROUPS = [
  { key: 'fallo', count: 1, rows: [FAILED] },
  {
    key: 'aprobar',
    count: 14,
    rows: ['SP-2', 'SP-3', 'SP-4', 'SP-5'].map((name) => post(name)),
  },
  { key: 'vacio', count: 1, rows: [{ name: '2026-12-29', day: '2026-12-29' }] },
]

let app
let host
let seen
function mount(render) {
  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp({ render })
  app.config.globalProperties.__ = globalThis.__
  app.mount(host)
}
const at = (id) => host.querySelector(`[data-testid="${id}"]`)
const group = (key) => host.querySelector(`[data-group="${key}"]`)
const front = () => host.querySelector('[data-te-toca]')?.dataset.teToca
const asked = (method) => api.calls.filter(([name]) => name.endsWith(method))
async function settle() {
  for (let i = 0; i < 8; i++) await nextTick()
}
function board(props = {}) {
  seen = []
  const on = (name) => (value) => seen.push([name, value?.name ?? value?.key])
  mount(() =>
    h(TeToca, {
      groups: GROUPS,
      count: 16,
      manager: true,
      onOpen: on('open'),
      onOpenNew: on('new'),
      onApprove: on('approve'),
      onReject: on('reject'),
      onPlan: on('plan'),
      onChanged: on('changed'),
      onSeeCalendar: on('calendar'),
      ...props,
    }),
  )
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW })
  api.calls = []
  api.answer = async () => null
  toasts.list = []
})
afterEach(() => {
  app?.unmount()
  host?.remove()
  vi.useRealTimers()
})

describe('the list', () => {
  it('opens on the first kind with its reason and its way out, and asks the server nothing', async () => {
    board()
    await settle()
    expect(front()).toBe('SP-1')
    expect(group('fallo').textContent).toContain('La foto es muy alta.')
    expect(at('retry-IG Feed')).not.toBeNull()
    expect(api.calls).toEqual([])
  })

  it('a kind opens on its first card, any other comes to the front, and the rest is one tap away', async () => {
    board()
    group('aprobar').querySelector('button').click()
    await settle()
    expect(front()).toBe('SP-2')
    host.querySelector('[data-waiting="SP-3"]').click()
    await settle()
    expect(front()).toBe('SP-3')
    expect(at('te-toca-more').textContent).toContain('+11 más')
    at('te-toca-more').click()
    await settle()
    expect(host.querySelector('[data-waiting="SP-5"]')).not.toBeNull()
    expect(at('te-toca-more').textContent).toContain('+10 más')
    at('te-toca-more').click()
    expect(seen).toEqual([['calendar', 'aprobar']])
  })

  it('a manager decides in the card; one with no date gets its date first', async () => {
    board({
      groups: [
        {
          key: 'aprobar',
          count: 2,
          rows: [post('SP-2'), post('SP-3', { scheduled_time: null })],
        },
      ],
    })
    await settle()
    at('te-toca-approve').click()
    at('te-toca-reject').click()
    host.querySelector('[data-waiting="SP-3"]').click()
    await settle()
    expect(at('te-toca-approve')).toBeNull()
    at('te-toca-plan').click()
    expect(seen).toEqual([
      ['approve', 'SP-2'],
      ['reject', 'SP-2'],
      ['plan', 'SP-3'],
    ])
  })

  it('a reviewer who may not approve gets no button that would be refused', async () => {
    board({
      manager: false,
      groups: [{ key: 'revisar', count: 1, rows: [post('SP-2')] }],
    })
    await settle()
    expect(at('te-toca-approve')).toBeNull()
    expect(at('te-toca-open').textContent).toContain('Revisar')
  })

  it('says that a post nobody approves is cancelled, only when that is near', async () => {
    const said = 'se cancela'
    board({
      groups: [{ key: 'aprobar', count: 1, rows: [post('SP-2')] }],
    })
    await settle()
    expect(host.textContent).not.toContain(said)
    app.unmount()
    host.remove()
    board({
      groups: [
        {
          key: 'aprobar',
          count: 1,
          rows: [post('SP-2', { scheduled_time: '2026-12-24 19:00:00' })],
        },
      ],
    })
    await settle()
    expect(host.textContent).toContain(said)
  })

  it('«Dejarla así» gives up on the failed network and reads again', async () => {
    board()
    await settle()
    at('te-toca-leave').click()
    await settle()
    expect(api.calls).toEqual([
      ['doco_marketing.api.social_today.leave_failed', { name: 'SP-1' }],
    ])
    expect(seen).toEqual([['changed', 'SP-1']])
  })

  it('an empty day starts a post on it', async () => {
    board()
    group('vacio').querySelector('button').click()
    await settle()
    at('empty-2026-12-29').click()
    expect(seen).toEqual([['new', '2026-12-29']])
  })

  it('with nothing to do it draws nothing', () => {
    board({ groups: [], count: 0 })
    expect(host.textContent).toBe('')
  })
})

describe('a decision', () => {
  // What the page does: one paint for the calendar and for «Te toca».
  async function screen() {
    let today
    const refused = []
    let decide
    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp({
      setup() {
        today = useSocialToday(ref(''))
        decide = useDecidePost({
          paint: today.paint,
          refused: (row, why) => refused.push([row.name, why]),
        })
        return () => null
      },
    })
    app.mount(host)
    await settle()
    const waiting = () =>
      today.groups.value.find((g) => g.key === 'aprobar')?.rows.length || 0
    return { today, decide, refused, waiting }
  }
  const TODAY = { groups: [GROUPS[1]], can: { manage: true }, off: [] }

  it('leaves the list at the tap with its count, and the server hears it after the undo window', async () => {
    api.answer = async (method) =>
      method.endsWith('get_today')
        ? TODAY
        : { name: 'SP-2', status: 'Scheduled', channels: [] }
    const { today, decide, waiting } = await screen()
    expect(today.count.value).toBe(14)
    decide.approve(post('SP-2'))
    expect(waiting()).toBe(3)
    expect(today.count.value).toBe(13)
    expect(asked('social.approve')).toEqual([])
    await vi.advanceTimersByTimeAsync(UNDO_MS)
    await settle()
    expect(asked('social.approve')).toEqual([
      ['doco_marketing.api.social.approve', { name: 'SP-2' }],
    ])
    // the server took it: the list is read again and from then on it says who is there
    expect(asked('get_today').length).toBeGreaterThan(1)
  })

  it('comes back with the reason when it is refused', async () => {
    api.answer = async (method) => {
      if (method.endsWith('get_today')) return TODAY
      throw { messages: ['Solo un gestor puede rechazar.'] }
    }
    const { decide, refused, waiting } = await screen()
    decide.reject(post('SP-2'))
    expect(waiting()).toBe(3)
    await vi.advanceTimersByTimeAsync(UNDO_MS)
    await settle()
    expect(asked('social.reject')[0][1]).toEqual({
      name: 'SP-2',
      reason: 'Otra foto',
    })
    expect(waiting()).toBe(4)
    expect(refused).toEqual([['SP-2', 'Solo un gestor puede rechazar.']])
  })
})

describe('the filters of Calendario', () => {
  it('«Todas» takes every filter off, and a state takes «Todas» off', async () => {
    const state = reactive({
      statuses: [],
      kinds: ['Producto'],
      families: [],
    })
    mount(() =>
      h(CalendarTools, {
        label: 'Diciembre de 2026',
        counts: {
          kinds: { Producto: 2 },
          statuses: { Draft: 1, Failed: 1 },
          families: { FB: 2, IG: 0, TikTok: 0 },
        },
        ...state,
        'onUpdate:statuses': (v) => (state.statuses = v),
        'onUpdate:kinds': (v) => (state.kinds = v),
        'onUpdate:families': (v) => (state.families = v),
      }),
    )
    const chip = (value) => host.querySelector(`[data-chip="${value}"]`)
    const on = (value) => chip(value).getAttribute('aria-pressed') === 'true'
    expect(on('')).toBe(false)
    chip('Draft').click()
    await settle()
    expect(state.statuses).toEqual(['Draft'])
    chip('').click()
    await settle()
    expect(state).toEqual({ statuses: [], kinds: [], families: [] })
    expect(on('')).toBe(true)
    chip('Failed').click()
    await settle()
    expect(state.statuses).toEqual(['Failed'])
    expect(on('')).toBe(false)
  })
})

describe('a rule that repeats', () => {
  it('reads as the shop would say it', () => {
    const rule = { ...blankRule('Centro'), weekday: 'Fri' }
    expect(ruleWords(rule)).toBe('Lo más nuevo, cada viernes a las 10:00')
    expect(ruleWords({ ...rule, cadence: 'Daily' })).toBe(
      'Lo más nuevo, cada día a las 10:00',
    )
    // today is a Thursday
    expect(blankRule().weekday).toBe('Thu')
  })
})
