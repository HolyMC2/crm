// Moving and duplicating a post without a mouse: the list a phone gets, the keys
// on the month, and the sheet both open. The sheet's shell and the network are
// stubbed; the kit's chips, segments and date field are the real ones.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, reactive } from 'vue'

const state = vi.hoisted(() => ({
  call: vi.fn(),
  blackouts: [],
  mobile: null,
}))

vi.mock('frappe-ui', () => ({
  call: (...args) => state.call(...args),
  createResource: () => ({ data: state.blackouts, reload: vi.fn() }),
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
  FileUploadHandler: class {},
}))
vi.mock('@/composables/breakpoint', async () => {
  const { ref } = await import('vue')
  state.mobile = ref(false)
  return { isMobile: state.mobile }
})
vi.mock('@/components/ui/BottomSheet.vue', async () => {
  const { h } = await import('vue')
  return {
    default: {
      props: ['open', 'title', 'subtitle'],
      setup:
        (props, { slots }) =>
        () =>
          props.open
            ? h('div', { role: 'dialog' }, [
                h('h2', props.title),
                h('p', props.subtitle),
                slots.header?.(),
                slots.default?.(),
                slots.actions?.(),
              ])
            : null,
    },
  }
})

import CalendarGrid from '@/components/doco/social/CalendarGrid.vue'
import PostPlanSheet from '@/components/doco/social/PostPlanSheet.vue'

const NOW = new Date(2026, 11, 24, 15, 10)
const DAYS = Array.from({ length: 14 }, (_, i) => {
  const key = `2026-12-${21 + i}`
  return { key, n: 21 + i, inMonth: true, isToday: i === 3, label: key }
}).slice(0, 11)
const post = (name, over = {}) => ({
  name,
  title: `Post ${name}`,
  shop: 'S-A',
  status: 'Scheduled',
  scheduled_time: '2026-12-28 09:30:00',
  channels: [{ channel: 'FB Feed', status: 'Pending' }],
  ...over,
})
const DRAFT = post('SP-9', { status: 'Draft', scheduled_time: null })
const SHOPS = [
  { name: 'S-A', shop_name: 'Centro' },
  { name: 'S-B', shop_name: 'Norte' },
  { name: 'S-C', shop_name: 'Sur' },
]

let app
let host
function mount(component, props) {
  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp({ render: () => h(component, props) })
  app.config.globalProperties.__ = globalThis.__
  app.mount(host)
}
const $ = (selector) => host.querySelector(selector)
const button = (text) =>
  [...host.querySelectorAll('button')].find(
    (b) => b.textContent.trim() === text,
  )

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW })
  state.call.mockReset()
  state.blackouts = ['2026-12-29']
  state.mobile.value = false
})
afterEach(() => {
  vi.useRealTimers()
  app?.unmount()
  host?.remove()
})

describe('CalendarGrid', () => {
  function grid(over = {}) {
    const events = []
    const on = (name) => (value) => events.push([name, value])
    mount(CalendarGrid, {
      days: DAYS,
      agendaDays: DAYS.slice(3, 8),
      postsByDay: { '2026-12-28': [post('SP-1')] },
      drafts: [DRAFT],
      todayKey: '2026-12-24',
      onPlan: on('plan'),
      onReschedule: on('reschedule'),
      onOpenEdit: on('open-edit'),
      ...over,
    })
    return events
  }
  const key = (el, type, key, more = {}) =>
    el.dispatchEvent(
      new KeyboardEvent(type, {
        key,
        bubbles: true,
        cancelable: true,
        ...more,
      }),
    )
  const ring = () =>
    $('.ring-2')
      ?.getAttribute('data-testid')
      .replace(/^cal-day-/, '')

  it('a phone lists the drafts with no date, and every post offers its plan', async () => {
    state.mobile.value = true
    const events = grid()
    const undated = $('[data-testid="undated"]')
    expect(undated.textContent).toContain('Post SP-9')
    undated.querySelector('[data-testid="post-plan"]').click()
    expect(events).toEqual([['plan', DRAFT]])
    expect(host.querySelectorAll('[data-testid="post-plan"]')).toHaveLength(2)
  })

  it('a long tray shows three drafts and the rest on a tap', async () => {
    state.mobile.value = true
    const drafts = Array.from({ length: 9 }, (_, i) => ({
      ...DRAFT,
      name: `SP-2${i}`,
    }))
    grid({ drafts })
    const rows = () =>
      host.querySelectorAll('[data-testid="undated"] [data-post]')
    expect(rows()).toHaveLength(3)
    button('+6 more').click()
    await nextTick()
    expect(rows()).toHaveLength(9)
  })

  it('names the branch only while several are on screen', () => {
    state.mobile.value = true
    grid({ shopLabel: () => 'Centro' })
    expect($('[data-post="SP-9"]').textContent).toContain('Centro')
  })

  it('Shift and the arrows carry a post past a blocked day; letting go drops it', async () => {
    const events = grid()
    const tile = $('[data-post="SP-1"]')
    key(tile, 'keydown', 'ArrowRight', { shiftKey: true })
    await nextTick()
    expect(ring()).toBe('2026-12-30')
    expect($('[role="status"]').textContent).toMatch(/mié 30/)
    expect(events).toEqual([])
    key(tile, 'keyup', 'Shift')
    expect(events).toEqual([
      ['reschedule', { post: post('SP-1'), dayKey: '2026-12-30' }],
    ])
  })

  it('Esc leaves the post where it was', async () => {
    const events = grid()
    const tile = $('[data-post="SP-1"]')
    key(tile, 'keydown', 'ArrowLeft', { shiftKey: true })
    key(tile, 'keydown', 'Escape')
    key(tile, 'keyup', 'Shift')
    await nextTick()
    expect(events).toEqual([])
    expect(ring()).toBeUndefined()
  })

  it('a draft starts on the first day that takes it, and «m» opens the plan', async () => {
    const events = grid()
    const tile = $('[data-post="SP-9"]')
    key(tile, 'keydown', 'ArrowDown', { shiftKey: true })
    key(tile, 'keyup', 'Shift')
    expect(events[0][1].dayKey).toBe('2026-12-24')
    key(tile, 'keydown', 'm')
    expect(events[1]).toEqual(['plan', DRAFT])
  })

  it('a published post is not carried', () => {
    const out = post('SP-1', { status: 'Published' })
    const events = grid({ postsByDay: { '2026-12-28': [out] } })
    const tile = $('[data-post="SP-1"]')
    expect(tile.getAttribute('draggable')).toBe('false')
    key(tile, 'keydown', 'ArrowRight', { shiftKey: true })
    key(tile, 'keyup', 'Shift')
    expect(events).toEqual([])
  })
})

describe('PostPlanSheet', () => {
  const BEST = '2026-12-26 19:00:00'
  async function sheet({ noBest = false, ...over } = {}) {
    state.call.mockImplementation(async (method) =>
      method.endsWith('suggest_time')
        ? {
            suggestions: noBest
              ? []
              : [{ when: BEST, reason: 'Los sábados rinden más.' }],
          }
        : ['2026-12-25'],
    )
    const seen = { moved: [], made: [], open: [] }
    const props = reactive({
      open: true,
      post: DRAFT,
      shopOptions: SHOPS,
      duplicate: vi.fn(async (_post, shops) => shops),
      onMove: (value) => seen.moved.push(value),
      onDuplicated: (value) => seen.made.push(value),
      'onUpdate:open': (value) => seen.open.push(value),
      ...over,
    })
    mount(PostPlanSheet, props)
    await vi.waitFor(() =>
      expect(state.call.mock.calls.length).toBe(over.asks ?? 2),
    )
    await nextTick()
    await nextTick()
    return { ...seen, props }
  }
  const go = () => $('[data-testid="plan-go"]')

  it('a draft opens on the best hour of its branch: one tap moves it', async () => {
    const { moved, open } = await sheet()
    expect(state.call).toHaveBeenCalledWith(
      'doco_marketing.api.social_planner.suggest_time',
      { shop: 'S-A', after: undefined },
    )
    await vi.waitFor(() => expect(go().textContent).toMatch(/^Mover al sáb 26/))
    go().click()
    expect(moved).toEqual([{ post: DRAFT, when: BEST }])
    expect(open).toEqual([false])
  })

  it('Hoy takes the next half hour when the post had an earlier one', async () => {
    const { moved } = await sheet({
      post: post('SP-1', { scheduled_time: '2026-12-28 09:30:00' }),
    })
    expect(go().disabled).toBe(true)
    button('Hoy').click()
    await nextTick()
    go().click()
    expect(moved[0].when).toBe('2026-12-24 16:00:00')
  })

  it('an hour typed before any day stays as typed', async () => {
    const { moved } = await sheet({ noBest: true })
    const hour = $('[placeholder="hh:mm"]')
    hour.value = '18:20'
    hour.dispatchEvent(new Event('input'))
    hour.dispatchEvent(new Event('change'))
    await nextTick()
    go().click()
    expect(moved[0].when).toBe('2026-12-24 18:20:00')
  })

  it('a blocked day says so beside the button and does not move', async () => {
    await sheet()
    button('Mañana').click()
    await nextTick()
    expect($('[role="alert"]').textContent).toContain('bloqueado')
    expect(go().disabled).toBe(true)
  })

  it('a published post only duplicates, and says why it stays', async () => {
    await sheet({ post: post('SP-1', { status: 'Published' }), asks: 0 })
    expect(go()).toBeNull()
    expect(host.textContent).toContain('Ya salió')
    expect($('[data-testid="plan-duplicate"]').disabled).toBe(true)
  })

  it('duplicates to every branch, or to the ones picked', async () => {
    const { made, props } = await sheet()
    button('Duplicar').click()
    await nextTick()
    const pick = (shop) => $(`[data-testid="plan-branch-${shop}"]`)
    const send = $('[data-testid="plan-duplicate"]')
    expect(send.disabled).toBe(true)
    pick('').click()
    await nextTick()
    expect(send.textContent).toContain('Duplicar en 3 sucursales')
    pick('S-A').click()
    await nextTick()
    expect(pick('').getAttribute('aria-pressed')).toBe('false')
    send.click()
    await vi.waitFor(() => expect(made).toHaveLength(1))
    expect(props.duplicate).toHaveBeenCalledWith(DRAFT, ['S-B', 'S-C'])
  })

  it('one branch asks nothing, and a refusal stays on the sheet', async () => {
    const { open } = await sheet({
      shopOptions: SHOPS.slice(0, 1),
      duplicate: vi.fn().mockRejectedValue({
        messages: ['No autorizado para esta sucursal.'],
      }),
    })
    button('Duplicar').click()
    await nextTick()
    $('[data-testid="plan-duplicate"]').click()
    await vi.waitFor(() =>
      expect($('[role="alert"]')?.textContent).toBe(
        'No autorizado para esta sucursal.',
      ),
    )
    expect(open).toEqual([])
  })
})
