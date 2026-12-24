// W6 B6 — unit coverage for useSocialCalendar()'s computed logic + drag flow.
// frappe-ui is mocked: createResource returns a *reactive* stub so the composable's
// computeds recompute when a test sets `.data`; call/toast are hoisted spies. No network.
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { nextTick, ref } from 'vue'

const h = vi.hoisted(() => ({
  call: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
  resources: [],
}))

vi.mock('frappe-ui', async () => {
  const { reactive } = await import('vue')
  return {
    createResource: (opts) => {
      const r = reactive({
        data: null,
        loading: false,
        reload: vi.fn(),
        fetch: vi.fn(),
        _opts: opts,
      })
      h.resources.push(r)
      return r
    },
    call: h.call,
    toast: h.toast,
    FileUploadHandler: class {},
  }
})

import { useSocialCalendar } from '@/composables/socialCalendar'

// Fresh instance + handles to the internally-created resources (found by url fragment).
function setup(options) {
  h.resources.length = 0
  const sc = useSocialCalendar(options)
  const byUrl = (frag) =>
    h.resources.find((r) => (r._opts?.url || '').includes(frag))
  return { sc, cal: byUrl('get_calendar'), seasons: byUrl('get_seasons') }
}

const names = (byDay) =>
  Object.values(byDay)
    .flat()
    .map((p) => p.name)

beforeEach(() => {
  h.call.mockReset()
  h.toast.success.mockReset()
  h.toast.error.mockReset()
  h.toast.info.mockReset()
  localStorage.clear()
})

describe('postsByDay', () => {
  it('buckets scheduled posts by their stored date string (tz-naive)', () => {
    const { sc, cal } = setup()
    cal.data = {
      scheduled: [
        {
          name: 'A',
          scheduled_time: '2026-07-15 10:00:00',
          post_kind: 'Producto',
          status: 'Scheduled',
          channels: [],
        },
        {
          name: 'B',
          scheduled_time: '2026-07-15 14:00:00',
          post_kind: 'Servicio',
          status: 'Scheduled',
          channels: [],
        },
        {
          name: 'C',
          scheduled_time: '2026-07-16 09:00:00',
          post_kind: 'Producto',
          status: 'Published',
          channels: [],
        },
      ],
      drafts: [],
    }
    const pbd = sc.postsByDay.value
    expect(pbd['2026-07-15'].map((p) => p.name)).toEqual(['A', 'B'])
    expect(pbd['2026-07-16'].map((p) => p.name)).toEqual(['C'])
  })
})

describe('filters + counts', () => {
  function seeded() {
    const s = setup()
    s.cal.data = {
      scheduled: [
        {
          name: 'A',
          scheduled_time: '2026-07-15 10:00:00',
          post_kind: 'Producto',
          status: 'Scheduled',
          channels: [{ channel: 'FB Feed', status: 'Scheduled' }],
        },
        {
          name: 'C',
          scheduled_time: '2026-07-16 09:00:00',
          post_kind: 'Producto',
          status: 'Published',
          channels: [{ channel: 'IG Feed', status: 'Published' }],
        },
        {
          name: 'D',
          scheduled_time: '2026-07-17 09:00:00',
          post_kind: 'Servicio',
          status: 'Scheduled',
          channels: [
            { channel: 'FB Reel', status: 'Scheduled' },
            { channel: 'IG Reel', status: 'Pending' },
          ],
        },
      ],
      drafts: [
        { name: 'E', post_kind: 'Producto', status: 'Draft', channels: [] },
      ],
    }
    return s
  }

  it('counts over the whole window (scheduled + drafts), family = has ≥1 channel', () => {
    const { sc } = seeded()
    const c = sc.filterCounts.value
    expect(c.kinds).toEqual({ Producto: 3, Servicio: 1 })
    expect(c.statuses).toEqual({ Scheduled: 2, Published: 1, Draft: 1 })
    expect(c.families).toEqual({ FB: 2, IG: 2, TikTok: 0 })
  })

  it('a post the TikTok sync brought counts and filters as its own family', () => {
    const { sc, cal } = seeded()
    cal.data = {
      ...cal.data,
      scheduled: [
        ...cal.data.scheduled,
        {
          name: 'T',
          scheduled_time: '2026-07-18 09:00:00',
          post_kind: '',
          status: 'Published',
          source: 'TikTok',
          channels: [{ channel: 'TikTok', status: 'Published' }],
        },
      ],
    }
    expect(sc.filterCounts.value.families).toEqual({ FB: 2, IG: 2, TikTok: 1 })
    sc.toggleFilter('family', 'TikTok')
    expect(names(sc.postsByDay.value)).toEqual(['T'])
  })

  it('pillar filter narrows scheduled + drafts', () => {
    const { sc } = seeded()
    sc.toggleFilter('kind', 'Servicio')
    expect(names(sc.postsByDay.value)).toEqual(['D'])
    expect(sc.visibleDrafts.value).toEqual([]) // E is Producto → filtered out
  })

  it('status filter is OR within the facet', () => {
    const { sc } = seeded()
    sc.toggleFilter('status', 'Published')
    expect(names(sc.postsByDay.value)).toEqual(['C'])
  })

  it('family filter matches any channel in the family', () => {
    const { sc } = seeded()
    sc.toggleFilter('family', 'IG')
    expect(names(sc.postsByDay.value).sort()).toEqual(['C', 'D'])
  })

  it('facets combine with AND (Producto AND FB → only A)', () => {
    const { sc } = seeded()
    sc.toggleFilter('kind', 'Producto')
    sc.toggleFilter('family', 'FB')
    expect(names(sc.postsByDay.value)).toEqual(['A'])
    expect(sc.activeFilterCount.value).toBe(2)
    sc.clearFilters()
    expect(sc.activeFilterCount.value).toBe(0)
    expect(names(sc.postsByDay.value).sort()).toEqual(['A', 'C', 'D'])
  })
})

describe('seasonByDay (map + clip)', () => {
  it('marks in-range days with isStart on the span start, and clips a pre-range start', () => {
    const { sc, seasons } = setup()
    sc.cursor.value = new Date(2020, 0, 1)
    seasons.data = [
      {
        name: 'InRange',
        label: '🎉 InRange',
        emoji: '🎉',
        start: '2020-01-10',
        end: '2020-01-12',
      },
      {
        name: 'ClipStart',
        label: '🎄 ClipStart',
        emoji: '🎄',
        start: '2019-12-01',
        end: '2020-01-02',
      },
    ]
    const sbd = sc.seasonByDay.value
    expect(sbd['2020-01-10'].find((s) => s.name === 'InRange').isStart).toBe(
      true,
    )
    expect(sbd['2020-01-11'].find((s) => s.name === 'InRange').isStart).toBe(
      false,
    )
    expect(sbd['2020-01-12'].some((s) => s.name === 'InRange')).toBe(true)
    expect(sbd['2020-01-13']?.some((s) => s.name === 'InRange')).toBeFalsy()
    // start is before the grid → any covered in-grid day is isStart=false
    expect(sbd['2020-01-01'].find((s) => s.name === 'ClipStart').isStart).toBe(
      false,
    )
  })
})

describe('agendaDays', () => {
  it('lists only in-range days that have posts', () => {
    const { sc, cal } = setup()
    sc.cursor.value = new Date(2020, 0, 1)
    cal.data = {
      scheduled: [
        {
          name: 'A',
          scheduled_time: '2020-01-15 10:00:00',
          status: 'Scheduled',
          channels: [],
        },
      ],
      drafts: [],
    }
    const ad = sc.agendaDays.value
    const keys = ad.map((d) => d.key)
    expect(keys).toContain('2020-01-15')
    expect(keys).not.toContain('2020-01-16')
    expect(ad.find((d) => d.key === '2020-01-15').label).toBeTruthy()
  })
})

describe('Hoy looks ahead', () => {
  const NOW = new Date(2026, 11, 24, 15, 10) // a Thursday
  beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: NOW }))
  afterEach(() => vi.useRealTimers())
  const post = (name, day, status = 'Scheduled') => ({
    name,
    status,
    scheduled_time: `${day} 10:00:00`,
    channels: [],
  })

  it('a phone gets a week from today, with the days that have nothing', () => {
    const { sc, cal } = setup({ ahead: ref('week') })
    cal.data = { scheduled: [post('A', '2026-12-26')], drafts: [] }
    const days = sc.agendaDays.value
    expect(days.map((d) => d.key)).toEqual([
      '2026-12-24',
      '2026-12-25',
      '2026-12-26',
      '2026-12-27',
      '2026-12-28',
      '2026-12-29',
      '2026-12-30',
    ])
    expect(days[2].label).toMatch(/^Sáb 26/)
  })

  it('a desktop gets four whole weeks, whatever month was walked to', () => {
    const { sc } = setup({ ahead: ref('weeks') })
    sc.shift(-1)
    expect(sc.days.value).toHaveLength(28)
    expect(sc.days.value[0].key).toBe('2026-12-21')
    expect(sc.days.value.every((d) => d.inMonth)).toBe(true)
  })

  it('shows what a filter of Calendario hides there', () => {
    const ahead = ref('')
    const { sc, cal } = setup({ ahead })
    cal.data = { scheduled: [post('A', '2026-12-26')], drafts: [] }
    sc.filterStatuses.value = ['Failed']
    expect(names(sc.postsByDay.value)).toEqual([])
    ahead.value = 'weeks'
    expect(names(sc.postsByDay.value)).toEqual(['A'])
  })

  it('names the month with one capital', () => {
    expect(setup().sc.rangeLabel.value).toBe('Diciembre de 2026')
  })
})

describe('view persistence', () => {
  it('writes calView to localStorage and a fresh instance re-reads it', async () => {
    const { sc } = setup()
    expect(sc.calView.value).toBe('month') // default when storage empty
    sc.calView.value = 'week'
    await nextTick()
    expect(localStorage.getItem('social:calView')).toBe('week')
    const sc2 = useSocialCalendar()
    expect(sc2.calView.value).toBe('week')
  })
})

const MOVE = 'doco_marketing.api.social_planner.move'
const DRAFT = { name: 'SP-1', status: 'Draft', scheduled_time: null }

describe('reschedulePost', () => {
  it('moves the post at once, keeps its hour and paints the answer with no second read', async () => {
    const { sc, cal } = setup()
    const post = { name: 'SP-1', scheduled_time: '2030-07-10 09:30:00' }
    cal.data = { scheduled: [post], drafts: [] }
    let answer
    h.call.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    const moving = sc.reschedulePost(cal.data.scheduled[0], '2030-07-15')
    expect(sc.postsByDay.value['2030-07-15'].map((p) => p.name)).toEqual([
      'SP-1',
    ])
    answer({ ...post, scheduled_time: '2030-07-15 09:30:00', title: 'Nueva' })
    expect(await moving).toBe(true)
    expect(h.call).toHaveBeenCalledWith(MOVE, {
      name: 'SP-1',
      scheduled_time: '2030-07-15 09:30:00',
    })
    expect(sc.postsByDay.value['2030-07-15'][0].title).toBe('Nueva')
    expect(h.toast.success.mock.calls[0][0]).toMatch(/^Movida al .*, 09:30$/)
    expect(cal.reload).not.toHaveBeenCalled()
  })

  it('defaults the slot time to 10:00 when the post had none', async () => {
    const { sc } = setup()
    h.call.mockResolvedValue({})
    await sc.reschedulePost({ name: 'SP-3', scheduled_time: '' }, '2030-07-15')
    expect(h.call).toHaveBeenCalledWith(MOVE, {
      name: 'SP-3',
      scheduled_time: '2030-07-15 10:00:00',
    })
  })

  it('guard throw: reverts the optimistic move and surfaces the es-MX message', async () => {
    const { sc, cal } = setup()
    const why = 'Ese día está bloqueado para publicar. Elige otro.'
    h.call.mockRejectedValue({ messages: [why] })
    cal.data = {
      scheduled: [{ name: 'SP-2', scheduled_time: '2030-07-10 09:30:00' }],
      drafts: [],
    }
    const post = cal.data.scheduled[0]
    expect(await sc.reschedulePost(post, '2030-07-20')).toBe(false)
    expect(post.scheduled_time).toBe('2030-07-10 09:30:00') // reverted
    expect(h.toast.error).toHaveBeenCalledWith(why)
    expect(h.toast.success).not.toHaveBeenCalled()
  })

  it('past days are not droppable — no API call, no move', async () => {
    const { sc } = setup()
    const post = { name: 'SP-4', scheduled_time: '2030-07-10 09:30:00' }
    await sc.reschedulePost(post, '2000-01-01')
    expect(h.call).not.toHaveBeenCalled()
    expect(post.scheduled_time).toBe('2030-07-10 09:30:00')
  })
})

describe('movePost', () => {
  it('a draft with no date leaves the drafts for its day, and «Deshacer» sends it back', async () => {
    const { sc, cal } = setup()
    h.call.mockResolvedValue({})
    cal.data = { scheduled: [], drafts: [{ ...DRAFT }] }
    await sc.movePost(cal.data.drafts[0], '2030-07-15 19:00:00')
    expect(sc.visibleDrafts.value).toEqual([])
    expect(names(sc.postsByDay.value)).toEqual(['SP-1'])
    const { action } = h.toast.success.mock.calls[0][1]
    await action.onClick()
    expect(h.call).toHaveBeenLastCalledWith(MOVE, {
      name: 'SP-1',
      scheduled_time: null,
    })
    expect(sc.visibleDrafts.value.map((p) => p.name)).toEqual(['SP-1'])
    expect(names(sc.postsByDay.value)).toEqual([])
    expect(h.toast.success.mock.calls[1][1]).toBeUndefined()
  })

  it('offers no way back to a slot that has gone by', async () => {
    const { sc } = setup()
    h.call.mockResolvedValue({})
    const late = { ...DRAFT, scheduled_time: '2020-01-01 10:00:00' }
    await sc.movePost(late, '2030-07-15 19:00:00')
    expect(h.toast.success.mock.calls[0][1]).toBeUndefined()
  })
})

describe('duplicatePost', () => {
  it('asks once for every branch and shows the drafts of the branch on screen', async () => {
    const { sc, cal } = setup()
    cal.data = { scheduled: [], drafts: [{ ...DRAFT, name: 'SP-0' }] }
    sc.shop.value = 'Norte'
    const made = [
      { ...DRAFT, name: 'SP-8', shop: 'Centro' },
      { ...DRAFT, name: 'SP-9', shop: 'Norte' },
    ]
    h.call.mockResolvedValue(made)
    expect(await sc.duplicatePost(DRAFT, ['Centro', 'Norte'])).toEqual(made)
    expect(h.call.mock.calls).toEqual([
      [
        'doco_marketing.api.social_planner.duplicate',
        { name: 'SP-1', shops: '["Centro","Norte"]' },
      ],
    ])
    expect(sc.visibleDrafts.value.map((p) => p.name)).toEqual(['SP-9', 'SP-0'])
  })
})
