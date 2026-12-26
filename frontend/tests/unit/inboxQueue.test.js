import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createApp, nextTick } from 'vue'
import { groupOpen, BANDEJA_PLIEGUE_STORAGE } from '@/utils/inboxGroups'
import {
  clearedByName,
  orphanSubtitle,
  orphanTitle,
} from '@/utils/inboxOrphans'

// frappe-ui mock: every createResource is registered by url so tests can drive
// `data` + observe `submit` params. call/toast are inert.
vi.mock('frappe-ui', async () => {
  const { h, reactive } = await import('vue')
  const resources = {}
  // NOTE: `call` routes through a swappable plain behavior fn (NOT a vi.fn
  // returning rejections — vitest-4 false-unhandled trap, see outbox.test.js).
  const callState = { behavior: async () => ({}) }
  return {
    __resources: resources,
    __callState: callState,
    createResource: (opts = {}) => {
      const r = reactive({
        url: opts.url,
        data: null,
        loading: false,
        filters: {},
        lastParams: null,
        submit: vi.fn(async (params) => {
          r.lastParams = params
          return r.data
        }),
        fetch: vi.fn(),
        reload: vi.fn(),
        setData: vi.fn((data) => (r.data = data)),
      })
      resources[opts.url] = r
      return r
    },
    call: (...a) => callState.behavior(...a),
    toast: { success: vi.fn(), error: vi.fn() },
    // a menu with its options in sight, so a test reads and taps them
    Dropdown: {
      props: ['options'],
      render() {
        const flat = this.options.flatMap((o) => o.options || [o])
        return h('div', { 'data-menu': '' }, [
          this.$slots.default?.(),
          ...flat.map((o) =>
            h('button', { 'data-option': o.label, onClick: o.onClick }),
          ),
        ])
      },
    },
  }
})
// statusGuard pulls dialog machinery — irrelevant here
vi.mock('@/utils/statusGuard', () => ({
  guardStatusChange: vi.fn((_, __, cb) => cb && cb()),
  setStatusSilent: vi.fn(),
}))

// The queue's heavy neighbours: the route, the deal statuses and the panels
// that open from its header stay out of the queue's own specs.
const place = vi.hoisted(() => ({ query: {}, name: 'Inbox' }))
vi.mock('vue-router', async (importOriginal) => ({
  ...(await importOriginal()),
  useRoute: () => place,
}))
vi.mock('@/stores/statuses', () => ({
  statusesStore: () => ({ getDealStatus: () => null }),
}))
// A user the store has a name for, and one it knows only by the login (its stub).
vi.mock('@/stores/users', () => ({
  usersStore: () => ({
    getUser: (user) =>
      user === 'karla@x.com'
        ? { name: user, full_name: 'Karla Martínez' }
        : { name: user, full_name: String(user).split('@')[0] },
  }),
}))
vi.mock('@/components/doco/inbox/QueueFilters.vue', () => ({
  default: { render: () => null },
}))
vi.mock('@/components/doco/inbox/AutoAckReview.vue', () => ({
  default: { render: () => null },
}))
vi.mock('@/components/doco/inbox/GlobalSearch.vue', () => ({
  default: { render: () => null },
}))

const QUEUE_URL = 'doco_marketing.api.inbox.get_conversation_queue'

async function freshInbox({ cache, cookie = 'user_id=tester%40x.com' } = {}) {
  vi.resetModules()
  localStorage.clear()
  document.cookie = cookie
  if (cache) localStorage.setItem(cache.key, JSON.stringify(cache.value))
  const inbox = await import('@/composables/inbox')
  const { __resources } = await import('frappe-ui')
  return { inbox, queue: __resources[QUEUE_URL] }
}

const row = (name, extra = {}) => ({
  name,
  deal: name,
  ref_doctype: 'CRM Deal',
  ...extra,
})

describe('queue pagination + merge', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('loadMoreQueue dedupes rows that crossed the page boundary', async () => {
    const { inbox, queue } = await freshInbox()
    queue.data = [row('A'), row('B')]
    await inbox.reloadQueue()
    inbox.queueHasMore.value = true
    queue.data = [row('B'), row('C')] // B moved down between fetches
    await inbox.loadMoreQueue()
    expect(inbox.queueRows.value.map((r) => r.name)).toEqual(['A', 'B', 'C'])
  })

  it('loadMoreQueue sends the tail row as a keyset cursor', async () => {
    const { inbox, queue } = await freshInbox()
    queue.data = [row('A', { sort_ts: '2026-07-26 10:00:00', sort_rank: 1 })]
    await inbox.reloadQueue()
    inbox.queueHasMore.value = true
    queue.data = [row('B')]
    await inbox.loadMoreQueue()
    expect(queue.lastParams.cursor_ts).toBe('2026-07-26 10:00:00')
    expect(queue.lastParams.cursor_name).toBe('A')
    expect(queue.lastParams.cursor_rank).toBe(1)
  })

  it('loadMoreQueue falls back to offset when the tail has no sort key', async () => {
    const { inbox, queue } = await freshInbox()
    queue.data = [row('A')] // pre-keyset backend / cached row without sort_ts
    await inbox.reloadQueue()
    inbox.queueHasMore.value = true
    queue.data = [row('B')]
    await inbox.loadMoreQueue()
    expect(queue.lastParams.cursor_ts).toBeUndefined()
    expect(queue.lastParams.cursor_name).toBeUndefined()
    expect(queue.lastParams.start).toBe(50)
  })

  // `n` rows named after `from`, each older than the one before.
  const pageOf = (n, from = 0) =>
    Array.from({ length: n }, (_, i) =>
      row(`R${from + i}`, { sort_ts: `ts-${from + i}`, sort_rank: 1 }),
    )

  it('a row hidden here does not end the list: the server cut a whole page', async () => {
    const { inbox, queue } = await freshInbox()
    queue.data = pageOf(50)
    await inbox.reloadQueue()
    const { __callState } = await import('frappe-ui')
    __callState.behavior = () => new Promise(() => {}) // the snooze has not answered
    inbox.snoozeConversation('CRM Deal', 'R3', new Date(2026, 11, 31, 9))
    await inbox.reloadQueue()
    expect(inbox.queueRows.value).toHaveLength(49)
    expect(inbox.queueHasMore.value).toBe(true)
  })

  it('goes on from the last row the server sent, even when a page brought nothing new', async () => {
    const { inbox, queue } = await freshInbox()
    queue.data = pageOf(50)
    await inbox.reloadQueue()
    queue.data = pageOf(50).reverse() // every one of them is on the list already
    await inbox.loadMoreQueue()
    expect(inbox.queueRows.value).toHaveLength(50)
    queue.data = pageOf(10, 50)
    await inbox.loadMoreQueue()
    expect(queue.lastParams.cursor_name).toBe('R0')
    expect(inbox.queueRows.value).toHaveLength(60)
    expect(inbox.queueHasMore.value).toBe(false)
  })

  it('a page that failed is not skipped: the next ask is for the same one, by itself', async () => {
    const { inbox, queue } = await freshInbox()
    queue.data = pageOf(50)
    await inbox.reloadQueue()
    const before = inbox.queueSettled.value
    queue.submit.mockImplementationOnce(async () => {
      throw new Error('offline')
    })
    await inbox.loadMoreQueue()
    expect(inbox.queueLoadingMore.value).toBe(false)
    expect(inbox.queueSettled.value).toBe(before) // not at once: it would ask without rest
    vi.advanceTimersByTime(5000)
    expect(inbox.queueSettled.value).toBe(before + 1)
    queue.data = pageOf(5, 50)
    await inbox.loadMoreQueue()
    expect(queue.lastParams.start).toBe(50)
    expect(inbox.queueRows.value).toHaveLength(55)
  })

  it('a refused page is not asked again by itself', async () => {
    const { inbox, queue } = await freshInbox()
    queue.data = pageOf(50)
    await inbox.reloadQueue()
    const before = inbox.queueSettled.value
    queue.submit.mockImplementationOnce(async () => {
      throw Object.assign(new Error('no'), { exc_type: 'PermissionError' })
    })
    await inbox.loadMoreQueue()
    vi.advanceTimersByTime(60000)
    expect(inbox.queueSettled.value).toBe(before)
  })

  it('asks for no page while the whole list is being replaced', async () => {
    const { inbox, queue } = await freshInbox()
    queue.data = pageOf(50)
    await inbox.reloadQueue()
    let answer
    queue.submit.mockImplementationOnce(
      () => new Promise((done) => (answer = done)),
    )
    const reload = inbox.reloadQueue() // another filter: the last row goes with the old list
    queue.submit.mockClear()
    inbox.loadMoreQueue()
    expect(queue.submit).not.toHaveBeenCalled()
    answer()
    await reload
    inbox.loadMoreQueue()
    expect(queue.submit).toHaveBeenCalledTimes(1)
  })

  it('loads ahead, but not on a slow line that is busy', async () => {
    const { inbox, queue } = await freshInbox()
    const slow = { effectiveType: '3g' }
    expect(inbox.mayLoadAhead(slow)).toBe(true)
    queue.loading = true
    expect(inbox.mayLoadAhead(slow)).toBe(false)
    expect(inbox.mayLoadAhead({ effectiveType: '4g', saveData: true })).toBe(
      false,
    )
    expect(inbox.mayLoadAhead({ effectiveType: '4g' })).toBe(true)
    expect(inbox.mayLoadAhead(undefined)).toBe(true) // Safari does not say
  })

  it('merge reload keeps the scrolled-in tail below the fresh first page', async () => {
    const { inbox, queue } = await freshInbox()
    queue.data = [row('A'), row('B'), row('C')]
    await inbox.reloadQueue()
    queue.data = [row('D'), row('A')] // D new on top; B/C not in page 1 anymore
    await inbox.reloadQueue({ merge: true })
    expect(inbox.queueRows.value.map((r) => r.name)).toEqual([
      'D',
      'A',
      'B',
      'C',
    ])
  })

  it('non-merge reload replaces the list (filter/search semantics)', async () => {
    const { inbox, queue } = await freshInbox()
    queue.data = [row('A'), row('B')]
    await inbox.reloadQueue()
    queue.data = [row('C')]
    await inbox.reloadQueue()
    expect(inbox.queueRows.value.map((r) => r.name)).toEqual(['C'])
  })

  it('scheduleQueueReload coalesces bursts and skips when a reload just ran', async () => {
    const { inbox, queue } = await freshInbox()
    queue.data = []
    // burst of three events → exactly one submit after the 2 s debounce window
    inbox.scheduleQueueReload()
    inbox.scheduleQueueReload()
    inbox.scheduleQueueReload()
    expect(queue.submit).toHaveBeenCalledTimes(0)
    await vi.advanceTimersByTimeAsync(inbox.QUEUE_RELOAD_DEBOUNCE_MS - 100)
    expect(queue.submit).toHaveBeenCalledTimes(0)
    await vi.advanceTimersByTimeAsync(150)
    expect(queue.submit).toHaveBeenCalledTimes(1)
    // a direct reload NOW → a scheduled one whose guard sees a reload inside 500 ms is suppressed
    await inbox.reloadQueue()
    expect(queue.submit).toHaveBeenCalledTimes(2)
    inbox.scheduleQueueReload()
    await vi.advanceTimersByTimeAsync(inbox.QUEUE_RELOAD_DEBOUNCE_MS - 200)
    await inbox.reloadQueue()
    expect(queue.submit).toHaveBeenCalledTimes(3)
    await vi.advanceTimersByTimeAsync(250)
    expect(queue.submit).toHaveBeenCalledTimes(3) // suppressed
  })
})

describe('the device’s copy of the list', () => {
  const HOY = 'tester@x.com'
  // The same person (or another) opens the app again: a new page, the same storage.
  async function newPage({ user = HOY, scope = 'roles-1' } = {}) {
    vi.resetModules()
    document.cookie = `user_id=${encodeURIComponent(user)}`
    window.shell_scope = scope
    const inbox = await import('@/composables/inbox')
    const { __resources } = await import('frappe-ui')
    return { inbox, queue: __resources[QUEUE_URL], resources: __resources }
  }
  async function readOnce(rows = [row('A')]) {
    localStorage.clear()
    const page = await newPage()
    page.queue.data = rows
    vi.useFakeTimers()
    try {
      page.inbox.initInbox({ skipRestore: true })
      await vi.advanceTimersByTimeAsync(1500)
    } finally {
      vi.useRealTimers()
    }
    expect(page.inbox.opening.value).toBe(false)
    return page
  }
  const never = () => new Promise(() => {})
  const names = (inbox) => inbox.queueRows.value.map((r) => r.name)

  afterEach(() => delete window.shell_scope)

  it('paints the last conversations before the server answers, «Abiertos» being on', async () => {
    await readOnce()
    const { inbox, queue } = await newPage()
    queue.submit.mockImplementation(never)
    inbox.initInbox({ skipRestore: true })
    expect(inbox.queueFilterCount.value).toBe(1) // the default view
    expect(names(inbox)).toEqual(['A'])
    expect(inbox.queueFromCache.value).toBe(true)
  })

  it('never paints a list under other filters', async () => {
    const { inbox: first } = await readOnce()
    first.setQueueFilters({ deal_state: 'closed', lead_state: 'closed' })
    await vi.waitFor(() => expect(first.queueRows.value).toHaveLength(1))
    localStorage.removeItem(
      Object.keys(localStorage).find((k) => k.includes('closed')),
    )
    const { inbox, queue } = await newPage()
    queue.submit.mockImplementation(never)
    inbox.initInbox({ skipRestore: true })
    expect(inbox.queueDealState.value).toBe('closed')
    expect(names(inbox)).toEqual([])
  })

  it('is nobody else’s, nor this person’s once their permissions change', async () => {
    await readOnce()
    for (const who of [{ user: 'otra@x.com' }, { scope: 'roles-2' }]) {
      const { inbox, queue } = await newPage(who)
      queue.submit.mockImplementation(never)
      inbox.initInbox({ skipRestore: true })
      expect(names(inbox)).toEqual([])
    }
  })

  it('someone who signs in on the same tab sees nothing the other one read', async () => {
    const { inbox, queue, resources } = await readOnce()
    resources['doco_marketing.api.inbox.get_unassigned_conversations'].data = [
      { phone: '5216691234567' },
    ]
    document.cookie = 'user_id=otra%40x.com'
    for (const resource of Object.values(resources))
      resource.submit.mockImplementation(never)
    inbox.initInbox({ skipRestore: true })
    expect(names(inbox)).toEqual([])
    expect(inbox.unassigned.data).toBeNull()
    expect(queue.submit).toHaveBeenCalledTimes(2)
  })

  it('signing out leaves nothing on the device, not even as the page closes', async () => {
    const { inbox, queue } = await readOnce()
    const kept = () =>
      Object.keys(localStorage).filter((k) => k.includes('bandeja'))
    expect(kept()).toHaveLength(2)
    let answer
    queue.submit.mockImplementation(
      () => new Promise((done) => (answer = done)),
    )
    const reading = inbox.reloadQueue({ merge: true })
    // stores/session.js: the sweep, with the server's Guest cookie already in
    document.cookie = 'user_id=Guest'
    for (const key of kept()) localStorage.removeItem(key)
    inbox.keepWhatIsAbove() // what the queue does as it unmounts
    answer(queue.data)
    await reading
    expect(kept()).toEqual([])
  })

  it('a refusal takes the conversations off the screen and off the device', async () => {
    await readOnce()
    const { inbox, queue } = await newPage()
    const refusal = Object.assign(new Error('No'), {
      exc_type: 'PermissionError',
    })
    queue.submit.mockImplementation(never)
    inbox.initInbox({ skipRestore: true })
    expect(names(inbox)).toEqual(['A'])
    queue.submit.mockImplementation(async () => {
      throw refusal
    })
    await expect(inbox.reloadQueue()).rejects.toBe(refusal)
    expect(names(inbox)).toEqual([])

    const again = await newPage()
    again.queue.submit.mockImplementation(never)
    again.inbox.initInbox({ skipRestore: true })
    expect(names(again.inbox)).toEqual([])
  })

  it('a lost line keeps what was on screen', async () => {
    const { inbox, queue } = await readOnce()
    queue.submit.mockImplementation(async () => {
      throw new TypeError('Failed to fetch')
    })
    await expect(inbox.reloadQueue()).rejects.toThrow('Failed to fetch')
    expect(names(inbox)).toEqual(['A'])
  })

  it('keeps a preview of the messages and no clock', async () => {
    await readOnce([
      row('A', {
        last_message: 'x'.repeat(500),
        waiting_secs: 900,
        due_in_secs: 60,
        sla_overdue: true,
      }),
    ])
    const { inbox, queue } = await newPage()
    queue.submit.mockImplementation(never)
    inbox.initInbox({ skipRestore: true })
    expect(inbox.queueRows.value[0]).toMatchObject({
      last_message: 'x'.repeat(60),
      waiting_secs: null,
      due_in_secs: null,
      sla_overdue: false,
    })
  })

  it('sweeps the copies of before', async () => {
    localStorage.setItem(`doco-inbox-queue-v2:${HOY}`, '{"rows":[]}')
    await newPage()
    expect(localStorage.getItem(`doco-inbox-queue-v2:${HOY}`)).toBeNull()
  })
})

describe('optimistic stage change (spec 3.7)', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('patches the queue row immediately and keeps it on success', async () => {
    const { inbox, queue } = await freshInbox()
    queue.data = [row('D-1', { status: 'Abierto' })]
    await inbox.reloadQueue()
    inbox.activeDealDoctype.value = 'CRM Deal'
    inbox.activeDeal.value = 'D-1'
    let resolveCall
    const { __callState } = await import('frappe-ui')
    __callState.behavior = () => new Promise((res) => (resolveCall = res))
    inbox.setStage('Ganado')
    // BEFORE the write is even sent, the chip already moved
    expect(inbox.queueRows.value[0].status).toBe('Ganado')
    await vi.advanceTimersByTimeAsync(inbox.STAGE_HOLD_MS)
    resolveCall({ status: 'Ganado' })
    await vi.advanceTimersByTimeAsync(0)
    expect(inbox.queueRows.value[0].status).toBe('Ganado')
  })

  it('reverts the row and toasts when the server rejects', async () => {
    const { inbox, queue } = await freshInbox()
    queue.data = [row('D-2', { status: 'Abierto' })]
    await inbox.reloadQueue()
    inbox.activeDealDoctype.value = 'CRM Deal'
    inbox.activeDeal.value = 'D-2'
    const { __callState, toast } = await import('frappe-ui')
    __callState.behavior = async () => {
      throw new Error('validacion')
    }
    inbox.setStage('Ganado')
    await vi.advanceTimersByTimeAsync(inbox.STAGE_HOLD_MS)
    expect(inbox.queueRows.value[0].status).toBe('Abierto')
    expect(toast.error).toHaveBeenCalled()
  })
})

describe('lost-stage capture (audit: untested path)', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('commitLostStage writes status+reason+notes together and clears the prompt', async () => {
    const { inbox, queue } = await freshInbox()
    queue.data = [row('D-3', { status: 'Abierto' })]
    await inbox.reloadQueue()
    inbox.activeDealDoctype.value = 'CRM Deal'
    inbox.activeDeal.value = 'D-3'
    const calls = []
    const { __callState } = await import('frappe-ui')
    __callState.behavior = async (...a) => calls.push(a)
    inbox.lostStagePrompt.value = { status: 'Cancelado' }
    inbox.commitLostStage('No contestó', 'nota')
    // the prompt closes and the chip moves at the tap
    expect(inbox.lostStagePrompt.value).toBeNull()
    expect(inbox.queueRows.value[0].status).toBe('Cancelado')
    await vi.advanceTimersByTimeAsync(inbox.STAGE_HOLD_MS)
    const [url, params] = calls[0]
    expect(url).toBe('frappe.client.set_value')
    // the single fieldname-dict write is what makes validate_lost_reason pass
    expect(params.fieldname).toEqual({
      status: 'Cancelado',
      lost_reason: 'No contestó',
      lost_notes: 'nota',
    })
    expect(inbox.queueRows.value[0].status).toBe('Cancelado')
  })

  it('a rejected lost-stage write reverts the row and opens the prompt again with why', async () => {
    const { inbox, queue } = await freshInbox()
    queue.data = [row('D-4', { status: 'Abierto' })]
    await inbox.reloadQueue()
    inbox.activeDealDoctype.value = 'CRM Deal'
    inbox.activeDeal.value = 'D-4'
    const { __callState } = await import('frappe-ui')
    __callState.behavior = async () => {
      throw Object.assign(new Error('x'), {
        messages: ['lost_reason requerido'],
      })
    }
    inbox.lostStagePrompt.value = { status: 'Cancelado' }
    inbox.commitLostStage('Precio', 'caro')
    await vi.advanceTimersByTimeAsync(inbox.STAGE_HOLD_MS)
    expect(inbox.queueRows.value[0].status).toBe('Abierto')
    expect(inbox.lostStagePrompt.value).toMatchObject({
      status: 'Cancelado',
      reason: 'Precio',
      notes: 'caro',
      error: 'lost_reason requerido',
    })
  })

  it('setStage on a deal outside the loaded pages is a safe no-patch (null undo)', async () => {
    const { inbox, queue } = await freshInbox()
    queue.data = [row('A')]
    await inbox.reloadQueue()
    inbox.activeDealDoctype.value = 'CRM Deal'
    inbox.activeDeal.value = 'NOT-LOADED' // 360°/deep-link deal not in the queue
    const { __callState } = await import('frappe-ui')
    __callState.behavior = async () => {
      throw new Error('rechazado')
    }
    vi.useFakeTimers()
    inbox.setStage('Ganado') // must not throw on the null-row path
    await vi.advanceTimersByTimeAsync(inbox.STAGE_HOLD_MS)
    expect(inbox.queueRows.value.map((r) => r.name)).toEqual(['A'])
  })
})

describe('snooze/tag params', () => {
  it('passes snoozed=1 only on the Pospuestas tab and tag when filtering', async () => {
    const { inbox, queue } = await freshInbox()
    queue.data = []
    await inbox.reloadQueue()
    expect(queue.lastParams.snoozed).toBeUndefined()
    inbox.inboxTab.value = 'snoozed'
    await inbox.reloadQueue()
    expect(queue.lastParams.snoozed).toBe(1)
    inbox.inboxTab.value = 'all'
    inbox.queueTag.value = 'garantía'
    await inbox.reloadQueue()
    expect(queue.lastParams.tag).toBe('garantía')
  })
})

describe('filters: Limpiar and the saved range', () => {
  it('Limpiar goes back to the default view in one reload', async () => {
    const { inbox, queue } = await freshInbox()
    inbox.setQueueFilters({
      deal_status: ['Completado'],
      date_from: '2026-08-01',
      date_to: '2026-08-05',
    })
    inbox.setQueueChannel('whatsapp')
    inbox.queueTag.value = 'garantía'
    inbox.queueSearch.value = 'maria'
    inbox.reloadQueue()
    expect(queue.lastParams).toMatchObject({
      channel: 'whatsapp',
      tag: 'garantía',
      search: 'maria',
      date_from: '2026-08-01',
    })
    const reloads = queue.submit.mock.calls.length

    inbox.clearQueueFilters()

    expect(queue.submit.mock.calls.length - reloads).toBe(1)
    expect(inbox.inboxTab.value).toBe('all')
    expect(inbox.queueDealStatus.value).toEqual([])
    expect(queue.lastParams).toMatchObject({
      deal_state: 'open',
      lead_state: 'open',
    })
    expect(queue.lastParams.channel).toBeUndefined()
    expect(queue.lastParams.tag).toBeUndefined()
    expect(queue.lastParams.search).toBeUndefined()
    expect(queue.lastParams.date_from).toBeUndefined()
  })

  it('Limpiar without a channel still clears the tag and the search', async () => {
    const { inbox, queue } = await freshInbox()
    inbox.queueTag.value = 'garantía'
    inbox.queueSearch.value = 'maria'
    inbox.reloadQueue()
    expect(queue.lastParams).toMatchObject({ tag: 'garantía', search: 'maria' })
    const reloads = queue.submit.mock.calls.length

    inbox.clearQueueFilters()

    expect(queue.submit.mock.calls.length - reloads).toBe(1)
    expect(queue.lastParams.tag).toBeUndefined()
    expect(queue.lastParams.search).toBeUndefined()
    expect(inbox.queueSearch.value).toBe('')
  })

  it('a saved date range comes back on reload', async () => {
    const { inbox } = await freshInbox()
    inbox.setQueueFilters({ date_from: '2026-08-01', date_to: '2026-08-05' })
    // a second import is a page reload: the module starts fresh, localStorage does not
    vi.resetModules()
    const reloaded = await import('@/composables/inbox')
    reloaded.restoreQueueFilters()
    expect(reloaded.queueDateFrom.value).toBe('2026-08-01')
    expect(reloaded.queueDateTo.value).toBe('2026-08-05')
  })

  it('«Medios sin atender» asks the server for media and Limpiar drops it', async () => {
    const { inbox, queue } = await freshInbox()
    inbox.setQueueFilters({ media: true })
    expect(queue.lastParams.media).toBe(1)
    expect(inbox.queueFilterCount.value).toBeGreaterThan(0)
    inbox.clearQueueFilters()
    expect(queue.lastParams.media).toBeUndefined()
  })

  it('a device with no saved filters opens on Abiertos', async () => {
    const { inbox } = await freshInbox()
    expect(inbox.restoreQueueFilters()).toBe(true)
    expect(inbox.queueDealState.value).toBe('open')
    expect(inbox.queueLeadState.value).toBe('open')
    expect(inbox.queueDateFrom.value).toBe('')
  })
})

describe('inbox counts (tab badges + «Por responder»)', () => {
  const COUNTS = 'doco_marketing.api.inbox.get_queue_counts'
  const CHANNELS = 'doco_marketing.api.inbox.get_channel_counts'
  const REPLY = 'doco_marketing.api.inbox.get_reply_queue'
  afterEach(() => vi.useRealTimers())

  it('fills both from one read', async () => {
    const { inbox } = await freshInbox()
    const { __callState, __resources } = await import('frappe-ui')
    const calls = []
    __callState.behavior = async (method, args) => {
      calls.push([method, args])
      return {
        channel_counts: { whatsapp: 2, messenger: 1, all: 4 },
        reply_queue: { count: 1, overdue: 1, mine: 0, conversations: [] },
      }
    }
    await inbox.reloadCounts()
    expect(calls).toEqual([[COUNTS, { limit: 50, mine: 0 }]])
    expect(__resources[CHANNELS].data.all).toBe(4)
    expect(__resources[REPLY].data.overdue).toBe(1)
    expect(__resources[CHANNELS].reload).not.toHaveBeenCalled()
  })

  it('falls back to the two reads on a server without it', async () => {
    const { inbox } = await freshInbox()
    const { __callState, __resources } = await import('frappe-ui')
    __callState.behavior = async () => {
      throw new Error('not whitelisted')
    }
    await inbox.reloadCounts()
    expect(__resources[CHANNELS].reload).toHaveBeenCalledTimes(1)
    expect(__resources[REPLY].submit).toHaveBeenCalledWith({
      limit: 50,
      mine: 0,
    })
  })

  it('refreshes once for a burst of messages', async () => {
    vi.useFakeTimers()
    const { inbox } = await freshInbox()
    const { __callState } = await import('frappe-ui')
    const calls = []
    __callState.behavior = async (method) => {
      calls.push(method)
      return { channel_counts: {}, reply_queue: {} }
    }
    for (let i = 0; i < 5; i++) inbox.onThreadUpdate({ deal: 'X' })
    await vi.advanceTimersByTimeAsync(1000)
    expect(calls.filter((m) => m === COUNTS)).toHaveLength(1)
  })
})

describe('«Fotos del taller» handoff', () => {
  it('switches to the deal’s conversation and leaves the request for its composer', async () => {
    const { inbox } = await freshInbox()
    inbox.activeTab.value = 'repair'
    inbox.mobileView.value = 'context'
    inbox.requestTallerPhotos({ deal: 'DEAL-1', order: 'RO-1' })
    expect(inbox.tallerPhotosRequest.value).toEqual({
      deal: 'DEAL-1',
      order: 'RO-1',
      photo: '',
    })
    expect(inbox.activeTab.value).toBe('conversation')
    expect(inbox.mobileView.value).toBe('thread')
  })
})

describe('Bandeja queue: groups over the conversations', () => {
  const UNASSIGNED = 'doco_marketing.api.inbox.get_unassigned_conversations'
  const HOUR = 3600 * 1000
  // a site datetime as the browser reads it back: local, no zone
  const siteTime = (ms) => {
    const d = new Date(ms)
    const two = (n) => String(n).padStart(2, '0')
    return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`
  }
  const ago = (hours) => siteTime(Date.now() - hours * HOUR)
  const orphans = () => [
    {
      phone: '5216691234567',
      last_channel: 'whatsapp',
      last_direction: 'in',
      last_message: 'Hola, ¿tienen pantalla?',
      last_message_ts: ago(2),
      count: 7,
      waiting_since: ago(2),
      reply_window: { last_incoming: ago(2) },
    },
    {
      phone: '5216647626963',
      last_channel: 'whatsapp',
      last_direction: 'in',
      last_message: '',
      last_message_ts: ago(300),
      count: 3,
      waiting_since: ago(300),
      reply_window: { last_incoming: ago(300) },
    },
    {
      phone: '5216690000202',
      contact_name: 'Chalán',
      registered: 1,
      last_channel: 'whatsapp',
      last_direction: 'out',
      last_message: 'Te las mando mañana',
      last_message_ts: ago(30),
      count: 1,
    },
  ]
  let app = null

  async function mountQueue({ rows = orphans(), stored } = {}) {
    const { inbox, queue } = await freshInbox()
    if (stored) localStorage.setItem(BANDEJA_PLIEGUE_STORAGE, stored)
    const { __resources } = await import('frappe-ui')
    __resources[UNASSIGNED].data = rows
    queue.data = [row('D-1', { contact_name: 'Ana López' })]
    await inbox.reloadQueue()
    const { shellBoot } = await import('@/composables/muelleShell')
    shellBoot.value = { company: 'Tienda Uno' }
    const Queue = (
      await import('@/components/doco/inbox/LegacyConversationQueue.vue')
    ).default
    const el = document.createElement('div')
    document.body.appendChild(el)
    app = createApp(Queue)
    app.config.globalProperties.__ = globalThis.__
    app.mount(el)
    await nextTick()
    return { inbox, el }
  }
  // «Tienes mensajes de clientes sin ver» brings the person to what waits.
  describe('come by the link of the unseen messages', () => {
    afterEach(() => (place.query = {}))
    const folded = JSON.stringify({
      'Tienda Uno': { open: { unassigned: false } },
    })

    it('«Sin asignar» shows its rows over a remembered fold, until a tap', async () => {
      const before = await mountQueue({ stored: folded })
      expect(orphanRows(before.el)).toHaveLength(0)
      app.unmount()
      place.query = { sin_ver: '1' }
      const { el } = await mountQueue({ stored: folded })
      expect(orphanRows(el).length).toBeGreaterThan(0)
      header(el, 'sin-asignar').click()
      await nextTick()
      expect(orphanRows(el)).toHaveLength(0)
    })

    it('also when its rows arrive after the conversations', async () => {
      const { inbox, el } = await mountQueue()
      inbox.lateGroups.add('unassigned')
      await nextTick()
      expect(orphanRows(el)).toHaveLength(0)
      app.unmount()
      place.query = { sin_ver: '1' }
      const asked = await mountQueue()
      asked.inbox.lateGroups.add('unassigned')
      await nextTick()
      expect(orphanRows(asked.el).length).toBeGreaterThan(0)
    })
  })

  const header = (el, id) =>
    el.querySelector(`[data-cola-grupo="${id}"] [data-cola-plegar]`)
  const orphanRows = (el) =>
    el.querySelectorAll('[data-cola-grupo="sin-asignar"] [data-key-row]')

  afterEach(() => {
    app?.unmount()
    app = null
    document.body.innerHTML = ''
  })

  // The browser tells of the end coming into reach or leaving it, and of where it is when it
  // is first watched: this one says `reach(px)` each time it is asked to watch.
  function watchTheEnd(reach) {
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(tell, { rootMargin }) {
          this.tell = tell
          this.px = parseInt(rootMargin)
        }
        observe() {
          queueMicrotask(() => this.tell([{ isIntersecting: reach(this.px) }]))
        }
        unobserve() {}
        disconnect() {}
      },
    )
  }
  const fifty = (from) =>
    Array.from({ length: 50 }, (_, i) =>
      row(`R${from + i}`, { sort_ts: `ts-${from + i}`, sort_rank: 1 }),
    )
  async function mountPaged(reach, tab = 'all') {
    const { inbox, queue } = await freshInbox()
    inbox.inboxTab.value = tab
    watchTheEnd((px) => reach(px, inbox.queueRows.value.length))
    let page = 0
    queue.submit.mockImplementation(async (params) => {
      queue.lastParams = params
      queue.data = page < 4 ? fifty(50 * page) : []
      page += 1
      return queue.data
    })
    await inbox.reloadQueue()
    const Queue = (
      await import('@/components/doco/inbox/LegacyConversationQueue.vue')
    ).default
    const el = document.createElement('div')
    document.body.appendChild(el)
    app = createApp(Queue)
    app.config.globalProperties.__ = globalThis.__
    app.mount(el)
    for (let i = 0; i < 60; i++) await nextTick()
    return { inbox, queue, el }
  }

  it('the third page comes even when the end never left the screen', async () => {
    const { inbox, el } = await mountPaged(() => true)
    expect(inbox.queueRows.value).toHaveLength(200)
    expect(inbox.queueHasMore.value).toBe(false)
    expect(el.querySelector('[data-testid="queue-end"]')).toBeNull()
    vi.unstubAllGlobals()
  })

  it('«Pospuestas» goes on to its last conversation, and asks for the ones put off alone', async () => {
    const { inbox, queue, el } = await mountPaged(() => true, 'snoozed')
    expect(inbox.queueRows.value).toHaveLength(200)
    expect(queue.submit.mock.calls.map(([asked]) => asked.snoozed)).toEqual([
      1, 1, 1, 1, 1,
    ])
    expect(el.querySelector('[data-testid="queue-end"]')).toBeNull()
    vi.unstubAllGlobals()
  })

  it('a row says its etiqueta beside the message, not at the end of a line that is cut', async () => {
    const { inbox } = await mountQueue()
    const queue = (await import('frappe-ui')).__resources[QUEUE_URL]
    const tagged = (name, tags) =>
      row(name, {
        tags,
        status: 'Nuevo',
        last_message: 'Hola',
        sla_overdue: 1,
        waiting_secs: 5400,
        due_in_secs: -3600,
      })
    queue.data = [
      tagged('D-1', ['Mayoreo']),
      tagged('D-2', ['Mayoreo', 'Cliente frecuente', 'Urge']),
      tagged('D-3', []),
    ]
    await inbox.reloadQueue()
    await nextTick()
    const says = () =>
      [...document.querySelectorAll('.cv-row')].map((r) => {
        const tag = r.querySelector('[data-testid="row-tag"]')
        return tag && [tag.textContent, tag.title]
      })
    expect(says()).toEqual([
      ['#Mayoreo', 'Mayoreo'],
      ['#Mayoreo +2', 'Mayoreo, Cliente frecuente, Urge'],
      null,
    ])
    // said once, and never on the due chip's line
    const [first] = document.querySelectorAll('.cv-row')
    expect(first.textContent.split('#Mayoreo')).toHaveLength(2)
    expect(
      first.querySelector('[data-testid="due-chip"]').parentElement.textContent,
    ).not.toContain('#')
    // the one the list is filtered by is the one it says
    inbox.queueTag.value = 'Urge'
    await nextTick()
    expect(says()[1][0]).toBe('#Urge +2')
  })

  it('one page comes ahead of the person, and no second one', async () => {
    // a person 3700 px down a list of 94 px rows: 1000 px left under the first page
    const { inbox, queue } = await mountPaged(
      (px, rows) => rows * 94 - 3700 <= px,
    )
    expect(queue.submit).toHaveBeenCalledTimes(2)
    expect(inbox.queueRows.value).toHaveLength(100)
    vi.unstubAllGlobals()
  })

  it('a page that lands at the end goes under the rows on screen: the end is no scroll anchor', async () => {
    const { el } = await mountPaged(() => false)
    const end = el.querySelector('[data-testid="queue-end"]')
    expect(end.getAttribute('style')).toMatch(/overflow-anchor:\s*none/u)
    vi.unstubAllGlobals()
  })

  // An opening whose reads answer when the test says so.
  const COMMENTS = 'doco_marketing.api.comments.get_comment_post_groups'
  async function openInbox({ counts = () => new Promise(() => {}) } = {}) {
    const { inbox, queue } = await freshInbox()
    const { __resources, __callState } = await import('frappe-ui')
    const answers = {}
    for (const url of [QUEUE_URL, UNASSIGNED, COMMENTS])
      __resources[url].submit.mockImplementation(
        () =>
          new Promise((done) => {
            answers[url] = (data) => {
              __resources[url].data = data
              done(data)
            }
          }),
      )
    __callState.behavior = (url) =>
      url.endsWith('get_queue_counts') ? counts() : Promise.resolve(0)
    const Queue = (
      await import('@/components/doco/inbox/LegacyConversationQueue.vue')
    ).default
    const el = document.createElement('div')
    document.body.appendChild(el)
    app = createApp(Queue)
    app.config.globalProperties.__ = globalThis.__
    app.mount(el)
    inbox.initInbox({ skipRestore: true })
    await nextTick()
    return { inbox, queue, el, answers }
  }
  const settled = async () => {
    for (let i = 0; i < 10; i++) await nextTick()
  }
  const shape = (el) => el.querySelector('[data-cola-forma]')
  // What the list shows, top to bottom: the headers, then the conversations.
  const order = (el) =>
    shape(el)
      ? 'shape'
      : [...el.querySelectorAll('[data-cola-grupo], .cv-row')].map(
          (it) => it.dataset.colaGrupo || it.textContent.replace(/\s+/gu, ' '),
        )
  const deal = () => [row('D-1', { contact_name: 'Ana López' })]
  const comment = { post_id: 'p1', count: 1, latest_ts: '2026-12-23 10:00:00' }

  it('an opening shows the shape, then the conversations with everything over them at once', async () => {
    const counted = {}
    const { el, answers } = await openInbox({
      counts: () => new Promise((done) => (counted.done = done)),
    })
    expect(order(el)).toBe('shape')
    answers[QUEUE_URL](deal())
    await settled()
    expect(order(el)).toBe('shape')
    answers[UNASSIGNED](orphans())
    await settled()
    answers[COMMENTS]([comment])
    await settled()
    // a desktop's chips sit over the list too
    expect(order(el)).toBe('shape')
    counted.done({
      channel_counts: { all: 14, whatsapp: 14 },
      reply_queue: { count: 3 },
    })
    await settled()
    expect(order(el)).toEqual([
      'sin-asignar',
      'limpiados',
      'archivados',
      'comentarios',
      expect.stringContaining('Ana López'),
    ])
    expect(el.textContent).toContain('Todos14')
  })

  it('a slow read holds nothing for long: its group keeps a place, and its count moves no conversation', async () => {
    vi.useFakeTimers()
    try {
      const { el, answers } = await openInbox()
      answers[QUEUE_URL](deal())
      answers[UNASSIGNED](orphans())
      await settled()
      expect(order(el)).toBe('shape')
      await vi.advanceTimersByTimeAsync(1500)
      const drawn = order(el)
      expect(drawn).toHaveLength(5)
      expect(drawn[3]).toBe('comentarios')
      const count = () =>
        el.querySelector('[data-cola-grupo="comentarios"] [data-cola-cuenta]')
          .textContent
      expect(count()).toBe('')
      answers[COMMENTS]([])
      await settled()
      expect(order(el)).toEqual(drawn)
      expect(count()).toBe('0')
    } finally {
      vi.useRealTimers()
    }
  })

  it('coming back shows what was read, and new groups land with the new conversations', async () => {
    const { inbox, el, answers } = await openInbox({ counts: async () => ({}) })
    answers[QUEUE_URL](deal())
    answers[UNASSIGNED]([])
    answers[COMMENTS]([])
    await vi.waitFor(() => expect(order(el)).toHaveLength(3))
    const before = order(el)

    inbox.initInbox({ skipRestore: true })
    await settled()
    expect(order(el)).toEqual(before)
    answers[UNASSIGNED](orphans())
    await settled()
    expect(order(el)).toEqual(before)
    answers[QUEUE_URL]([...deal(), row('D-2', { contact_name: 'Beto Ruiz' })])
    answers[COMMENTS]([])
    await vi.waitFor(() => expect(order(el)).toHaveLength(5))
    expect(order(el)[0]).toBe('sin-asignar')
  })

  it('a view the person asks for during an opening waits for nothing', async () => {
    const { inbox, el, answers } = await openInbox()
    inbox.setInboxTab('whatsapp')
    answers[QUEUE_URL](deal())
    await settled()
    expect(inbox.opening.value).toBe(false)
    expect(order(el).at(-1)).toContain('Ana López')
  })

  it('folds Sin asignar to its header row while other groups sit above the deals', async () => {
    const { el } = await mountQueue()
    const head = header(el, 'sin-asignar')
    expect(head.getAttribute('aria-expanded')).toBe('false')
    expect(head.textContent).toContain('Sin asignar')
    expect(head.querySelector('[data-cola-cuenta]').textContent).toBe('3')
    expect(orphanRows(el)).toHaveLength(0)
    // the conversation with a known customer is right under the headers
    expect(
      el.querySelector('[data-row-current], div[data-key-row]').textContent,
    ).toContain('Ana López')
  })

  it('opens in place with a tap and keeps it open on this device for the shop', async () => {
    const { el } = await mountQueue()
    header(el, 'sin-asignar').click()
    await nextTick()
    expect(orphanRows(el)).toHaveLength(3)
    expect(
      JSON.parse(localStorage.getItem(BANDEJA_PLIEGUE_STORAGE))['Tienda Uno']
        .open,
    ).toEqual({ unassigned: true })

    app.unmount()
    const again = await mountQueue({
      stored: JSON.stringify({ 'Tienda Uno': { open: { unassigned: true } } }),
    })
    expect(orphanRows(again.el)).toHaveLength(3)
  })

  it('reads an unknown number once, its last message with the count, and the window chip only while it runs', async () => {
    const { el } = await mountQueue({
      stored: JSON.stringify({ 'Tienda Uno': { open: { unassigned: true } } }),
    })
    const [waiting, silent, answered] = orphanRows(el)
    expect(waiting.querySelector('[data-queue-row-title]').textContent).toBe(
      '+52 669 123 4567',
    )
    expect(waiting.textContent.split('+52 669 123 4567')).toHaveLength(2)
    expect(waiting.querySelector('[data-queue-row-subtitle]').textContent).toBe(
      'Hola, ¿tienen pantalla? (7)',
    )
    expect(
      waiting.querySelector('[data-testid="orphan-chip"]').textContent,
    ).toContain('Quedan 21 h')
    // no message, no count; past the 24 h, no chip
    expect(silent.querySelector('[data-queue-row-subtitle]')).toBeNull()
    expect(silent.querySelector('[data-testid="orphan-chip"]')).toBeNull()
    // a registered contact keeps its name and a neutral «Contacto» on the
    // message's line, so the name keeps the title's width
    const title = answered.querySelector('[data-queue-row-title]')
    expect(title.textContent).toBe('Chalán')
    expect(title.parentElement.textContent).not.toContain('Contacto')
    expect(
      answered.querySelector('[data-queue-row-subtitle]').parentElement
        .textContent,
    ).toContain('Contacto')
    expect(answered.querySelector('[data-ui-status]').textContent).toContain(
      'Contacto',
    )
    // no dot says the channel: a screen reader still hears it
    expect(waiting.querySelector('.sr-only').textContent).toBe('WhatsApp')
    expect(answered.querySelector('[data-testid="orphan-chip"]')).toBeNull()
    // the open window warms the group's count
    expect(
      header(el, 'sin-asignar').querySelector('[data-cola-cuenta]').className,
    ).toContain('status-orange-ink')
  })

  it('a search opens the group it matched and remembers nothing', async () => {
    const { inbox, el } = await mountQueue()
    inbox.queueSearch.value = 'chalan'
    await nextTick()
    expect(header(el, 'sin-asignar').getAttribute('aria-expanded')).toBe('true')
    expect(orphanRows(el)).toHaveLength(1)
    expect(localStorage.getItem(BANDEJA_PLIEGUE_STORAGE)).toBeNull()
    inbox.queueSearch.value = ''
    await nextTick()
    expect(orphanRows(el)).toHaveLength(0)
  })

  it('the group that holds the open chat shows its row, and a tap still folds it', async () => {
    const { inbox, el } = await mountQueue()
    inbox.queueSearch.value = 'chalan'
    await nextTick()
    inbox.activeUnassignedChannel.value = 'whatsapp'
    inbox.activeUnassigned.value = '5216690000202'
    inbox.queueSearch.value = ''
    await nextTick()
    const head = header(el, 'sin-asignar')
    expect(head.getAttribute('aria-expanded')).toBe('true')
    expect(orphanRows(el)).toHaveLength(3)
    expect(el.querySelector('[aria-selected="true"]').textContent).toContain(
      'Chalán',
    )
    head.click()
    await nextTick()
    expect(orphanRows(el)).toHaveLength(0)
    // another conversation, then this one again: the open chat's group opens
    inbox.activeUnassigned.value = null
    await nextTick()
    inbox.activeUnassigned.value = '5216690000202'
    await nextTick()
    expect(orphanRows(el)).toHaveLength(3)
  })

  it('keeps the views on one line: «Todos» first and on, «Por responder», the rest behind the arrow', async () => {
    const { inbox, el } = await mountQueue()
    const chips = () => [...el.querySelectorAll('[data-chip]')]
    expect(chips().map((chip) => chip.dataset.chip)).toEqual([
      '',
      'por-responder',
    ])
    expect(chips()[0].textContent).toContain('Todos')
    expect(chips()[0].getAttribute('aria-pressed')).toBe('true')
    el.querySelector('[data-option^="WhatsApp"]').click()
    expect(inbox.inboxTab.value).toBe('whatsapp')
    await nextTick()
    // the one that is on is in sight, and «Todos» is still the way back
    expect(chips().map((chip) => chip.dataset.chip)).toEqual(['', 'whatsapp'])
    expect(chips()[1].getAttribute('aria-pressed')).toBe('true')
  })

  it('the open conversation takes the secondary container, with no stripe', async () => {
    const { inbox, el } = await mountQueue()
    inbox.activeDealDoctype.value = 'CRM Deal'
    inbox.activeDeal.value = 'D-1'
    await nextTick()
    const current = el.querySelector('[data-row-current]')
    expect(current.className).toContain('muelle-secondary-container')
    expect(current.getAttribute('style')).not.toContain('muelle-accent')
    // the pointer's layer paints over the container instead of replacing it
    expect(current.className).toContain('state-layer')
    expect(current.className).not.toMatch(/hover:bg-/)
  })

  it('names who cleared a Limpiados row, never by the login', async () => {
    const { el } = await mountQueue()
    const { __resources } = await import('frappe-ui')
    __resources['doco_marketing.api.inbox.get_cleared_conversations'].data = [
      {
        unassigned: 1,
        phone: '5216691234567',
        cleared_by: 'karla@x.com',
        cleared_at: ago(1),
      },
      {
        unassigned: 1,
        phone: '5216647626963',
        cleared_by: 'trgc111409@x.com',
        cleared_at: ago(2),
      },
    ]
    header(el, 'limpiados').click()
    await nextTick()
    const lines = [
      ...el.querySelectorAll(
        '[data-cola-grupo="limpiados"] [data-queue-row-subtitle]',
      ),
    ].map((line) => line.textContent)
    expect(lines).toEqual(['Sin asignar · Karla M.', 'Sin asignar'])
  })

  const CLEARED = 'doco_marketing.api.inbox.get_cleared_conversations'
  const clearedRows = () => [
    {
      unassigned: 1,
      phone: '5216691234567',
      cleared_by: 'karla@x.com',
      cleared_at: ago(1),
    },
  ]
  const clearedTitles = (el) =>
    [
      ...el.querySelectorAll(
        '[data-cola-grupo="limpiados"] [data-queue-row-title]',
      ),
    ].map((title) => title.textContent)

  it('reads Limpiados in an idle slot after the queue, so a tap shows its rows at once and the header counts them', async () => {
    const idle = []
    vi.stubGlobal('requestIdleCallback', (fn) => idle.push(fn))
    let now = Date.now()
    vi.spyOn(Date, 'now').mockImplementation(() => now)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const { inbox, el } = await mountQueue()
      const { __resources, __callState } = await import('frappe-ui')
      const read = __resources[CLEARED]
      read.submit.mockImplementation(async () => {
        read.data = clearedRows()
        return read.data
      })
      const runIdle = () => idle.splice(0).forEach((fn) => fn())
      inbox.initInbox({ skipRestore: true })
      await vi.advanceTimersByTimeAsync(1500)
      expect(idle).toHaveLength(1)
      expect(read.submit).not.toHaveBeenCalled()
      runIdle()
      expect(read.submit).toHaveBeenCalledWith({ limit: 50 })
      await nextTick()
      expect(read.data).toHaveLength(1)

      // the tap shows the rows it just read, with no second read
      header(el, 'limpiados').click()
      await nextTick()
      expect(clearedTitles(el)).toEqual(['+52 669 123 4567'])
      expect(header(el, 'limpiados').textContent).toContain('1')
      expect(el.textContent).not.toContain('Cargando')
      expect(read.submit).toHaveBeenCalledTimes(1)

      // a copy older than 30 s is read again behind its rows
      header(el, 'limpiados').click()
      now += 31000
      read.submit.mockImplementation(() => new Promise(() => {}))
      header(el, 'limpiados').click()
      await nextTick()
      expect(clearedTitles(el)).toEqual(['+52 669 123 4567'])
      expect(read.submit).toHaveBeenCalledTimes(2)

      // a tap while a read is out waits for that read
      header(el, 'limpiados').click()
      read.loading = true
      header(el, 'limpiados').click()
      expect(read.submit).toHaveBeenCalledTimes(2)
      read.loading = false
      read.submit.mockImplementation(async () => {
        read.data = clearedRows()
        return read.data
      })

      // a run of resolves reads nothing, with the group folded or open
      header(el, 'limpiados').click()
      inbox.initInbox({ skipRestore: true })
      await vi.advanceTimersByTimeAsync(1500)
      expect(idle).toHaveLength(1)
      runIdle()
      expect(read.submit).toHaveBeenCalledTimes(3)
      await nextTick()
      expect(read.data).toHaveLength(1)
      __callState.behavior = async () => ({ ok: true })
      for (const deal of ['D-1', 'D-2', 'D-3'])
        await inbox.clearResponder('CRM Deal', deal)
      await nextTick()
      expect(idle).toHaveLength(0)
      expect(read.submit).toHaveBeenCalledTimes(3)
      // the next open reads the clears, though its copy is fresh
      header(el, 'limpiados').click()
      await nextTick()
      expect(read.submit).toHaveBeenCalledTimes(4)
      expect(clearedTitles(el)).toEqual(['+52 669 123 4567'])

      // a load with the group off screen reads when the group shows
      inbox.inboxTab.value = 'por-responder'
      await nextTick()
      expect(inbox.ledgersShown.value).toBe(false)
      inbox.initInbox({ skipRestore: true })
      await vi.advanceTimersByTimeAsync(0) // the queue answered
      expect(idle).toHaveLength(0)
      inbox.inboxTab.value = 'all'
      await nextTick()
      expect(idle).toHaveLength(1)
      runIdle()
      expect(read.submit).toHaveBeenCalledTimes(5)
    } finally {
      vi.useRealTimers()
      vi.restoreAllMocks()
      vi.unstubAllGlobals()
    }
  })

  it('shows Limpiados only over the recency list, never under a record filter', async () => {
    const { inbox } = await freshInbox()
    expect(inbox.ledgersShown.value).toBe(true)
    for (const tab of ['comments', 'aprobar', 'snoozed', 'por-responder']) {
      inbox.inboxTab.value = tab
      expect(inbox.ledgersShown.value).toBe(false)
    }
    inbox.inboxTab.value = 'whatsapp'
    expect(inbox.ledgersShown.value).toBe(true)
    inbox.queueDealState.value = 'open'
    expect(inbox.ledgersShown.value).toBe(true)
    inbox.queueTag.value = 'mayoreo'
    expect(inbox.ledgersShown.value).toBe(false)
  })

  it('a failed Limpiados read keeps its rows, says so, and «Reintentar» reads again', async () => {
    const { el } = await mountQueue()
    const { __resources } = await import('frappe-ui')
    const read = __resources[CLEARED]
    read.data = clearedRows()
    read.submit.mockImplementation(async () => {
      read.error = new Error('timeout')
      throw read.error
    })
    const alert = () =>
      el.querySelector('[data-cola-grupo="limpiados"] [data-limpiados-error]')
    header(el, 'limpiados').click()
    await vi.waitFor(() => expect(alert()).not.toBeNull())
    expect(clearedTitles(el)).toEqual(['+52 669 123 4567'])
    expect(alert().getAttribute('role')).toBe('status')
    expect(alert().textContent).toContain('Could not refresh')
    // under the rows it kept, so none of them moves when it comes or goes
    const group = el.querySelector('[data-cola-grupo="limpiados"]')
    const lastRow = [...group.querySelectorAll('[data-queue-row-title]')].at(-1)
    expect(
      lastRow.compareDocumentPosition(alert()) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()

    // «Reintentar» reads again and the line stays while it reads
    read.submit.mockImplementation(() => new Promise(() => {}))
    alert().querySelector('button').click()
    expect(read.submit).toHaveBeenCalledTimes(2)
    read.loading = true
    await nextTick()
    expect(alert().textContent).toContain('Could not refresh')
    read.loading = false
    read.submit.mockImplementation(async () => {
      read.error = new Error('timeout')
      throw read.error
    })

    // nothing read yet: it says it could not load, never «Nada limpiado todavía»
    header(el, 'limpiados').click()
    read.data = null
    header(el, 'limpiados').click()
    await vi.waitFor(() =>
      expect(alert().textContent).toContain('This could not be loaded'),
    )
    expect(alert().getAttribute('role')).toBe('alert')
    expect(el.textContent).not.toContain('Nada limpiado todavía')

    // a list read empty stays «Nada limpiado todavía» when a later read fails
    header(el, 'limpiados').click()
    read.data = []
    read.fetched = true
    header(el, 'limpiados').click()
    await vi.waitFor(() => expect(alert().getAttribute('role')).toBe('status'))
    expect(el.textContent).toContain('Nada limpiado todavía')
    expect(alert().textContent).toContain('Could not refresh')
    expect(el.textContent).not.toContain('This could not be loaded')
  })

  it('folds only when two or more groups sit above the conversations', () => {
    expect(groupOpen('unassigned', { shown: ['unassigned'] })).toBe(true)
    expect(groupOpen('unassigned', { shown: ['unassigned', 'cleared'] })).toBe(
      false,
    )
    expect(
      groupOpen('unassigned', {
        shown: ['unassigned', 'cleared'],
        remembered: { unassigned: true },
      }),
    ).toBe(true)
    expect(
      groupOpen('unassigned', {
        shown: ['unassigned'],
        remembered: { unassigned: false },
        searching: true,
        matched: true,
      }),
    ).toBe(true)
    expect(
      groupOpen('unassigned', {
        searching: true,
        matched: true,
        toggled: false,
      }),
    ).toBe(false)
    // the open chat's group shows its row over a remembered fold, until a tap
    expect(
      groupOpen('unassigned', {
        shown: ['unassigned', 'cleared'],
        remembered: { unassigned: false },
        holdsSelection: true,
      }),
    ).toBe(true)
    expect(
      groupOpen('unassigned', {
        shown: ['unassigned', 'cleared'],
        holdsSelection: true,
        toggled: false,
      }),
    ).toBe(false)
  })

  it('names an unknown chat by its contact, its number or its Messenger ID', () => {
    expect(orphanTitle({ phone: '526691234567' })).toBe('+52 669 123 4567')
    expect(orphanTitle({ contact_name: 'Rosa', phone: '1' })).toBe('Rosa')
    expect(
      orphanTitle({ last_channel: 'messenger', psid: '24000000ee6ed3' }),
    ).toBe('Messenger ee6ed3')
    expect(orphanSubtitle({ last_message: 'ok', count: 1 })).toBe('ok')
    expect(
      orphanSubtitle({
        last_message: 'Listo',
        last_direction: 'out',
        count: 2,
      }),
    ).toBe('↪ Listo (2)')
    expect(orphanSubtitle({ last_message: '', count: 7 })).toBe('')
  })

  it('shortens the clearer to a first name and an initial, and drops a bare login', () => {
    expect(
      clearedByName('karla@x.com', { full_name: 'Karla Martínez López' }),
    ).toBe('Karla M.')
    expect(clearedByName('aaron@x.com', { full_name: 'Aarón' })).toBe('Aarón')
    expect(
      clearedByName('asistente@x.com', {
        full_name: 'Asistente para clientes',
      }),
    ).toBe('Asistente')
    expect(clearedByName('angel@x.com', { full_name: 'Ángel Úrsulo' })).toBe(
      'Ángel Ú.',
    )
    expect(clearedByName('trgc111409@x.com', { full_name: 'trgc111409' })).toBe(
      '',
    )
    expect(clearedByName('bot@x.com', { full_name: 'bot@x.com' })).toBe('')
    expect(clearedByName('bot@x.com', null)).toBe('')
  })
})
