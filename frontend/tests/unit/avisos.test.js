import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import {
  capOptions,
  channelLabel,
  channelOptions,
  consentLine,
  digestLabel,
  eventChanges,
  fallbackChannel,
  isAppleMobile,
  isStandalone,
  linkQuestion,
  mailState,
  myMail,
  ntfyStores,
  ntfyWay,
  personLine,
  quietLabel,
  stateLabel,
  templateLabel,
  telegramQuestion,
  templateTrouble,
  waitLabel,
} from '@/utils/avisosEquipo'
import { deviceId, startPresence } from '@/composables/presence'
import {
  appLabels,
  appOptions,
  avisoLine,
  avisosApi,
  cuentaLine,
  estadoWord,
  pendientes,
  resumenLine,
  telefonoLine,
  telefonoNeeds,
  whatsappLink,
} from '@/components/bancos/avisos'
import { useStubs } from './helpers/mockSwitch.js'

vi.mock('frappe-ui', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      avisos: async () => {
        const { h } = await import('vue')
        return {
          // answers by itself: a write's follow-up read can run after its case ended
          call: vi.fn(() => Promise.resolve(null)),
          Dropdown: {
            setup:
              (props, { slots }) =>
              () =>
                h('div', slots.default?.()),
          },
        }
      },
      avisosEquipo: () => ({ call: vi.fn(() => Promise.resolve({})) }),
      bancosAvisos: () => ({ call: (...args) => state.call(...args) }),
    },
    importOriginal,
  ),
)

// answers by itself, as the other stubs do: a follow-up read of an earlier case
// can fire while this one is in place, and mockReset goes back to this answer
const state = vi.hoisted(() => ({ call: vi.fn(() => Promise.resolve(null)) }))

describe('avisos', async () => {
  beforeAll(() => useStubs('avisos'))

  const {
    actionLabel,
    activeEntry,
    avisosQuery,
    categoryChips,
    avisosState,
    badgeLabel,
    entryState,
    listEntries,
    metaLine,
    openTarget,
    deskPath,
    useAvisosActions,
  } = await import('@/composables/useAvisos')

  const page = { render: () => null }

  const router = createRouter({
    history: createMemoryHistory('/crm'),
    routes: [
      { path: '/avisos', component: page },
      { path: '/contactos/:source/:name', component: page },
      { path: '/deals/:dealId', component: page },
      { path: '/notifications', redirect: () => ({ path: '/avisos' }) },
      { path: '/:invalidpath', component: page },
    ],
  })

  describe('Avisos list state', () => {
    it('reads the URL and falls back to the inbox for unknown values', () => {
      expect(avisosState({})).toEqual({ view: 'inbox', category: 'all', q: '' })
      expect(avisosState({ view: 'history', category: 'alerts' })).toEqual({
        view: 'history',
        category: 'all',
        q: '',
      })
      expect(avisosState({ category: 'messages', q: 'trato' })).toEqual({
        view: 'inbox',
        category: 'messages',
        q: 'trato',
      })
      expect(avisosState({ view: 'evil', category: ['direct'] }).category).toBe(
        'direct',
      )
    })

    it('round-trips sidebar entries through the query', () => {
      for (const entry of listEntries()) {
        const state = entryState(entry.value, 'x')
        expect(activeEntry(avisosState(avisosQuery(state)))).toBe(entry.value)
      }
      expect(avisosQuery({ view: 'inbox', category: 'all', q: '' })).toEqual({})
    })

    it('counts unread groups beside each list, never inside its label', () => {
      const entries = listEntries({ direct: 2, alerts: 1 })
      expect(entries[0]).toMatchObject({ label: 'To review', count: 3 })
      expect(entries.find((e) => e.value === 'direct')).toMatchObject({
        label: 'For you',
        count: 2,
      })
      expect(entries.find((e) => e.value === 'system').count).toBeUndefined()
    })

    it('offers every kind as a chip, «All» first with the whole count', () => {
      const chips = categoryChips({ direct: 3, alerts: 17, system: 1 })
      expect(chips.map((c) => c.value)).toEqual([
        '',
        'direct',
        'messages',
        'alerts',
        'system',
      ])
      expect(chips.map((c) => [c.label, c.count])).toEqual([
        ['All', 21],
        ['For you', 3],
        ['Messages', undefined],
        ['Alerts', 17],
        ['System', 1],
      ])
    })

    it('caps the bell at 99+', () => {
      expect(badgeLabel({ count: 0 })).toBe('')
      expect(badgeLabel({ count: 7 })).toBe('7')
      expect(badgeLabel({ count: 140 })).toBe('99+')
      expect(badgeLabel({ count: 99, capped: true })).toBe('99+')
    })
  })

  describe('Avisos targets', () => {
    it('opens a known SPA record with return_to back to the caller', () => {
      const where = openTarget(
        {
          target: {
            route: '/deals/DEAL-1#whatsapp',
            desk: '/app/crm-deal/DEAL-1',
          },
        },
        router,
        '/crm/avisos?category=messages',
      )
      expect(where.kind).toBe('route')
      const url = new URL(where.to, 'https://x.invalid')
      expect(url.pathname).toBe('/deals/DEAL-1')
      expect(url.hash).toBe('#whatsapp')
      expect(url.searchParams.get('return_to')).toBe(
        '/crm/avisos?category=messages',
      )
      expect(url.searchParams.get('return_label')).toBe('Avisos')
    })

    it('falls back to Desk when this build has no page for the route', () => {
      const where = openTarget(
        {
          target: {
            route: '/pendientes/todo/T-1',
            desk: '/app/todo/T-1',
          },
        },
        router,
        '/crm/avisos',
      )
      expect(where).toEqual({ kind: 'desk', href: '/desk/todo/T-1' })
    })

    it('never builds a link without a target and keeps the reason', () => {
      expect(
        openTarget({ target: { reason: 'No record' } }, router, '/crm/avisos'),
      ).toEqual({ kind: 'none', reason: 'No record' })
    })

    it('drops an external return_to', () => {
      const where = openTarget(
        { target: { route: '/contactos/customer/C-1' } },
        router,
        'https://evil.invalid/x',
      )
      expect(where.to).toBe('/contactos/customer/C-1')
    })

    it('redirects the old notifications page to Avisos', async () => {
      await router.push('/notifications')
      expect(router.currentRoute.value.path).toBe('/avisos')
    })
  })

  describe('Avisos rows', () => {
    it('summarizes count, record and time in one line', () => {
      const line = metaLine(
        {
          count: 3,
          category: 'messages',
          docname: 'DEAL-1',
          target: { label: 'Juan Pérez' },
          latest: '2026-10-05 10:00:00',
        },
        {
          lang: 'en',
          timezone: { system: 'UTC' },
          now: Date.UTC(2026, 9, 5, 10, 5),
        },
      )
      expect(line).toBe(
        '3 identical avisos · Juan Pérez · newest 5 minutes ago',
      )
    })

    it('does not repeat a record the title already names', () => {
      const line = metaLine(
        {
          count: 1,
          category: 'direct',
          title: 'Ana assigned you «Avisar equipo listo»',
          target: { label: 'Avisar equipo listo' },
          latest: '2026-10-05 10:00:00',
        },
        {
          lang: 'en',
          timezone: { system: 'UTC' },
          now: Date.UTC(2026, 9, 5, 10, 5),
        },
      )
      expect(line).toBe('5 minutes ago')
    })

    it('never prints a record key: series, hex or base-36 names', () => {
      const at = {
        lang: 'en',
        timezone: { system: 'UTC' },
        now: Date.UTC(2026, 9, 5, 10, 5),
      }
      const group = {
        count: 1,
        category: 'alerts',
        title: 'Pago al SAT confirmado',
        latest: '2026-10-05 10:00:00',
      }
      for (const key of [
        'DEP-2026-00001',
        'ACC-PINV-2026-00060',
        'cececacd8a6fdda93569e7a0',
        '4vv6e0b4bu',
        'l6g2au3ao9',
        'ED3F5F15-41F4-43C7-BB90-5DE184555385',
      ]) {
        // neither the stored name nor a label that is only the key
        expect(metaLine({ ...group, docname: key }, at)).toBe('5 minutes ago')
        expect(
          metaLine({ ...group, docname: key, target: { label: key } }, at),
        ).toBe('5 minutes ago')
      }
      expect(
        metaLine(
          {
            ...group,
            docname: 'SAL-ORD-2026-00027',
            target: { label: 'Acme' },
          },
          at,
        ),
      ).toBe('Acme · 5 minutes ago')
    })

    it('names the action that resolves the aviso, or none for a dead end', () => {
      expect(
        actionLabel({
          target: {
            href: '/contador/global',
            action: 'Issue the global invoice',
          },
        }),
      ).toBe('Issue the global invoice')
      expect(actionLabel({ target: { desk: '/app/error-log' } })).toBe('Open')
      expect(actionLabel({ target: { reason: 'Ask your manager' } })).toBe('')
    })
  })

  describe('Avisos sibling-app targets', () => {
    it('opens Taller or Contador with return_to back to Avisos', () => {
      const where = openTarget(
        {
          target: {
            href: '/taller/orders/RO-1',
            desk: '/app/repair-order/RO-1',
          },
        },
        router,
        '/crm/avisos?category=direct',
      )
      expect(where.kind).toBe('app')
      const url = new URL(where.href, 'https://x.invalid')
      expect(url.pathname).toBe('/taller/orders/RO-1')
      expect(url.searchParams.get('return_to')).toBe(
        '/crm/avisos?category=direct',
      )
    })

    it('refuses an href that leaves the site', () => {
      for (const href of [
        '//evil.invalid/x',
        'https://evil.invalid',
        '/\\evil',
      ]) {
        expect(
          openTarget(
            { target: { href, desk: '/app/x/1' } },
            router,
            '/crm/avisos',
          ),
        ).toEqual({ kind: 'desk', href: '/desk/x/1' })
      }
    })

    it('prefers a route this build knows over the sibling app', () => {
      const where = openTarget(
        { target: { route: '/deals/D-1', href: '/taller/orders/RO-1' } },
        router,
        '',
      )
      expect(where).toEqual({ kind: 'route', to: '/deals/D-1' })
    })
  })

  describe('Avisos open without waiting', () => {
    it('links Desk at /desk so the click skips the /app 301', () => {
      expect(deskPath('/app/sales-invoice/SI-1')).toBe(
        '/desk/sales-invoice/SI-1',
      )
      expect(deskPath('/app?x=1')).toBe('/desk?x=1')
      expect(deskPath('/app')).toBe('/desk')
      expect(deskPath('/apps/x')).toBe('/apps/x')
      expect(deskPath('/taller/app/1')).toBe('/taller/app/1')
      const where = openTarget(
        { target: { href: '/app/asistencia?v=ausencias&request=HR-1' } },
        router,
        '/crm/avisos',
      )
      const url = new URL(where.href, 'https://x.invalid')
      expect(url.pathname).toBe('/desk/asistencia')
      expect(url.searchParams.get('request')).toBe('HR-1')
    })

    it('leaves for a sibling app at once and marks read with a keepalive request', async () => {
      const calls = []
      const assign = vi.fn()
      vi.stubGlobal('fetch', (url, init) => {
        calls.push({ url, init })
        return new Promise(() => {}) // the server never answers before we leave
      })
      vi.stubGlobal('window', { csrf_token: 'tok', location: { assign } })
      const closed = vi.fn()
      const actions = useAvisosActions(router, {
        returnTo: () => '/crm/avisos',
        onNavigate: closed,
      })
      await actions.open({
        key: 'k1',
        unread: true,
        target: { href: '/taller/orders/RO-1' },
      })
      expect(assign).toHaveBeenCalledTimes(1)
      expect(assign.mock.calls[0][0]).toMatch(/^\/taller\/orders\/RO-1\?/)
      expect(closed).toHaveBeenCalled()
      expect(calls).toHaveLength(1)
      expect(calls[0].url).toBe('/api/method/crm.api.avisos.mark_read')
      expect(calls[0].init.keepalive).toBe(true)
      expect(calls[0].init.headers['X-Frappe-CSRF-Token']).toBe('tok')
      expect(new URLSearchParams(calls[0].init.body).get('keys')).toBe('["k1"]')
      vi.unstubAllGlobals()
    })

    it('does not mark an already read aviso', async () => {
      const fetchSpy = vi.fn(() => new Promise(() => {}))
      const assign = vi.fn()
      vi.stubGlobal('fetch', fetchSpy)
      vi.stubGlobal('window', { location: { assign } })
      await useAvisosActions(router).open({
        key: 'k2',
        unread: false,
        target: { desk: '/app/todo/T-1' },
      })
      expect(assign).toHaveBeenCalledWith('/desk/todo/T-1')
      expect(fetchSpy).not.toHaveBeenCalled()
      vi.unstubAllGlobals()
    })
  })

  describe('Tap writes (useTapWrites)', async () => {
    const { useTapWrites, newRequestId, isOwnEcho } = await import(
      '@/composables/useTapWrites'
    )
    const gate = () => {
      let open
      const promise = new Promise((resolve) => (open = resolve))
      return { promise, open }
    }

    it('runs writes one by one and reads once after the run', async () => {
      vi.useFakeTimers()
      const settle = vi.fn()
      const writes = useTapWrites({ settle, settleMs: 500 })
      const order = []
      const first = gate()
      const a = writes.run(async () => {
        order.push('a start')
        await first.promise
        order.push('a end')
      })
      const b = writes.run(async () => order.push('b'))
      await vi.advanceTimersByTimeAsync(0)
      expect(order).toEqual(['a start'])
      first.open()
      await Promise.all([a, b])
      expect(order).toEqual(['a start', 'a end', 'b'])
      expect(settle).not.toHaveBeenCalled()
      // a tap inside the wait starts it again: the run shares one read
      await vi.advanceTimersByTimeAsync(300)
      await writes.run(async () => {})
      await vi.advanceTimersByTimeAsync(300)
      expect(settle).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(200)
      expect(settle).toHaveBeenCalledTimes(1)
      // a write that asks for its read sooner gets it
      await writes.run(async () => {}, { settleMs: 0 })
      await vi.advanceTimersByTimeAsync(0)
      expect(settle).toHaveBeenCalledTimes(2)
      vi.useRealTimers()
    })

    it('drops a read that started before a write ended, or while one ran', async () => {
      const writes = useTapWrites()
      const before = writes.readFrom()
      expect(writes.isFresh(before)).toBe(true)
      const held = gate()
      const run = writes.run(() => held.promise)
      expect(writes.isFresh(before)).toBe(false) // a write is on its way
      const during = writes.readFrom()
      held.open()
      await run
      expect(writes.isFresh(before)).toBe(false)
      expect(writes.isFresh(during)).toBe(false)
      expect(writes.isFresh(writes.readFrom())).toBe(true)
    })

    it('keeps a taken key off a list read before its write ended', async () => {
      const writes = useTapWrites()
      const old = writes.readFrom()
      writes.hide('k')
      expect(writes.isHidden('k', old)).toBe(true)
      await writes.run(async () => writes.leaves('k'))
      const after = writes.readFrom()
      expect(writes.isHidden('k', old)).toBe(true)
      // a read after the write lacks it already: nothing to hide
      expect(writes.isHidden('k', after)).toBe(false)
      writes.hide('j')
      writes.show('j')
      expect(writes.isHidden('j', old)).toBe(false)
      writes.release(after)
      expect(writes.hidden.has('k')).toBe(false)
    })

    it('another scope forgets what was hidden and saving, and the read a run waited for', async () => {
      vi.useFakeTimers()
      const settle = vi.fn()
      const writes = useTapWrites({ settle, settleMs: 500 })
      writes.hide('k')
      writes.pending.add('k')
      await writes.run(async () => {})
      writes.reset()
      expect(writes.hidden.size).toBe(0)
      expect(writes.pending.size).toBe(0)
      await vi.advanceTimersByTimeAsync(1000)
      expect(settle).not.toHaveBeenCalled()
      // the queue still takes writes, and their run reads once after
      await writes.run(async () => {})
      await vi.advanceTimersByTimeAsync(500)
      expect(settle).toHaveBeenCalledTimes(1)
      vi.useRealTimers()
    })

    it('a write whose answer carries the list asks for no read, and keeps a read the run already wants', async () => {
      vi.useFakeTimers()
      const settle = vi.fn()
      const writes = useTapWrites({ settle, settleMs: 500 })
      await writes.run(async () => {}, { settle: false })
      await vi.advanceTimersByTimeAsync(1000)
      expect(settle).not.toHaveBeenCalled()
      // with a tap that wants it, in the same run or just before
      await writes.run(async () => {})
      await vi.advanceTimersByTimeAsync(200)
      await writes.run(async () => {}, { settle: false })
      await vi.advanceTimersByTimeAsync(500)
      expect(settle).toHaveBeenCalledTimes(1)
      vi.useRealTimers()
    })

    it("skips this tab's own realtime echo once and no one else's", () => {
      const id = newRequestId()
      expect(isOwnEcho({ request_id: id })).toBe(true)
      expect(isOwnEcho({ request_id: id })).toBe(false)
      expect(isOwnEcho({ request_id: 'another-tab' })).toBe(false)
      expect(isOwnEcho({})).toBe(false)
      expect(isOwnEcho(undefined)).toBe(false)
    })
  })

  describe('Avisos mark read at the tap', async () => {
    const frappeUi = await import('frappe-ui')
    const {
      avisoWrites,
      avisosBadge,
      avisosVersion,
      readingStream,
      startAvisosLive,
      withGroup,
    } = await import('@/composables/useAvisos')
    const answers = {}
    const sent = []
    const held = {}
    beforeEach(() => {
      sent.length = 0
      frappeUi.call.mockReset()
      frappeUi.call.mockImplementation((method, args) => {
        sent.push({ method, args })
        if (held[method]) return held[method].promise
        const answer = answers[method]
        return answer instanceof Error
          ? Promise.reject(answer)
          : Promise.resolve(answer)
      })
      for (const key of Object.keys(held)) delete held[key]
      for (const key of Object.keys(answers)) delete answers[key]
      avisosBadge.value = { count: 3, capped: false }
    })
    const hold = (method) => {
      let open, fail
      const promise = new Promise((resolve, reject) => {
        open = resolve
        fail = reject
      })
      held[method] = { promise, open, fail }
      return held[method]
    }
    const group = (key, extra = {}) => ({
      key,
      unread: 1,
      visibility: 'badge',
      category: 'alerts',
      latest: '2026-12-18 10:00:00',
      names: { native: [`${key}-1`, `${key}-2`], crm: [] },
      ...extra,
    })
    const methods = () => sent.map((c) => c.method.split('.').pop())

    it('takes the row and the badge down and offers Undo before the server answers', async () => {
      vi.useFakeTimers()
      const stop = readingStream()
      const write = hold('crm.api.avisos.mark_read')
      const actions = useAvisosActions(router)
      const from = avisoWrites.readFrom()
      const version = avisosVersion.value
      const g = group('tap-1')
      const done = actions.read(g)
      expect(avisoWrites.isHidden('tap-1', from)).toBe(true)
      expect(avisosBadge.value.count).toBe(2)
      expect(actions.status.value.text).toBe('Aviso marked as read.')
      expect(actions.status.value.undo).toBeTruthy()
      await vi.advanceTimersByTimeAsync(0)
      // the group's rows go by name, with this tab's request id
      expect(methods()).toEqual(['mark_read'])
      expect(JSON.parse(sent[0].args.names)).toEqual(g.names)
      expect(sent[0].args.request_id).toBeTruthy()
      write.open({ native: g.names.native, crm: [] })
      await done
      // no read of its own: one quiet read after the run, and no badge call
      // while a list that reads the stream is on screen
      expect(methods()).toEqual(['mark_read'])
      await vi.advanceTimersByTimeAsync(800)
      expect(avisosVersion.value).toBe(version + 1)
      expect(methods()).toEqual(['mark_read'])
      expect(avisoWrites.isHidden('tap-1', from)).toBe(true)
      expect(avisoWrites.isHidden('tap-1', avisoWrites.readFrom())).toBe(false)
      stop()
      vi.useRealTimers()
    })

    it('brings the row and the badge back with the reason when the server refuses', async () => {
      answers['crm.api.avisos.mark_read'] = Object.assign(new Error('x'), {
        messages: ['No se pudo marcar.'],
      })
      const actions = useAvisosActions(router)
      const from = avisoWrites.readFrom()
      const result = await actions.read(group('tap-2'))
      expect(result).toBeNull()
      expect(avisoWrites.isHidden('tap-2', from)).toBe(false)
      expect(avisosBadge.value.count).toBe(3)
      expect(actions.status.value).toEqual({
        text: 'No se pudo marcar.',
        error: true,
      })
    })

    it('undoes at once and sends the undo after the mark, with what it marked', async () => {
      const write = hold('crm.api.avisos.mark_read')
      answers['crm.api.avisos.mark_unread'] = { native: ['tap-3-1'], crm: [] }
      const actions = useAvisosActions(router)
      const from = avisoWrites.readFrom()
      const read = actions.read(group('tap-3'))
      const undo = actions.undo()
      expect(avisoWrites.isHidden('tap-3', from)).toBe(false)
      expect(avisosBadge.value.count).toBe(3)
      expect(actions.status.value.text).toBe('Restored as unread.')
      write.open({ native: ['tap-3-1'], crm: [] })
      await Promise.all([read, undo])
      expect(methods()).toEqual(['mark_read', 'mark_unread'])
      expect(JSON.parse(sent[1].args.native)).toEqual(['tap-3-1'])
      expect(avisoWrites.isHidden('tap-3', from)).toBe(false)
      expect(actions.status.value.text).toBe('Restored as unread.')
    })

    it('puts an undone row back only in the list it was taken from', async () => {
      answers['crm.api.avisos.mark_read'] = { native: ['tap-4-1'], crm: [] }
      answers['crm.api.avisos.mark_unread'] = { native: ['tap-4-1'], crm: [] }
      const restore = vi.fn()
      let list = 'alerts'
      const actions = useAvisosActions(router, {
        restore,
        listKey: () => list,
      })
      const g = group('tap-4')
      await actions.read(g)
      await actions.undo()
      expect(restore).toHaveBeenCalledWith(g)
      restore.mockClear()
      await actions.read(g)
      list = 'direct'
      await actions.undo()
      expect(restore).not.toHaveBeenCalled()
      const newer = { key: 'n', latest: '2026-12-18 11:00:00' }
      const older = { key: 'o', latest: '2026-12-18 09:00:00' }
      expect(withGroup([newer, older], g).map((x) => x.key)).toEqual([
        'n',
        'tap-4',
        'o',
      ])
      const same = [newer, g]
      expect(withGroup(same, g)).toBe(same)
    })

    it('takes the row down again with the reason when the undo is refused', async () => {
      answers['crm.api.avisos.mark_read'] = { native: ['tap-5-1'], crm: [] }
      answers['crm.api.avisos.mark_unread'] = Object.assign(new Error('x'), {
        messages: ['Sin conexión.'],
      })
      const actions = useAvisosActions(router)
      const from = avisoWrites.readFrom()
      await actions.read(group('tap-5'))
      await actions.undo()
      expect(avisoWrites.isHidden('tap-5', from)).toBe(true)
      expect(avisosBadge.value.count).toBe(2)
      expect(actions.status.value.text).toBe('Sin conexión.')
      expect(actions.status.value.error).toBe(true)
      expect(actions.status.value.undo).toBeTruthy()
    })

    it("ignores its own write's realtime echo and reloads for anyone else's", async () => {
      const handlers = {}
      startAvisosLive({ on: (event, fn) => (handlers[event] = fn) })
      answers['crm.api.avisos.mark_read'] = { native: ['tap-6-1'], crm: [] }
      answers['crm.api.avisos.get_badge'] = { count: 2, capped: false }
      const actions = useAvisosActions(router)
      await actions.read(group('tap-6'))
      const own = sent.find((c) => c.method.endsWith('mark_read')).args
        .request_id
      const version = avisosVersion.value
      handlers.avisos_changed({ request_id: own })
      expect(avisosVersion.value).toBe(version)
      handlers.avisos_changed({})
      expect(avisosVersion.value).toBe(version + 1)
    })
  })

  describe('Avisos on screen (bell panel and page)', async () => {
    const frappeUi = await import('frappe-ui')
    const { createApp, h, nextTick } = await import('vue')
    const { memoryRouter } = await import('./helpers/memoryRouter')
    const AvisosPanel = (await import('@/components/avisos/AvisosPanel.vue'))
      .default
    const Avisos = (await import('@/pages/Avisos.vue')).default
    const Button = {
      props: ['label', 'variant', 'icon', 'iconLeft', 'loading', 'disabled'],
      emits: ['click'],
      setup:
        (props, { emit, attrs, slots }) =>
        () =>
          h(
            'button',
            {
              ...attrs,
              type: 'button',
              disabled: props.disabled,
              onClick: (event) => emit('click', event),
            },
            props.label ?? slots.default?.(),
          ),
    }
    const STREAM = {
      groups: [
        {
          key: 'screen-1',
          unread: 1,
          visibility: 'badge',
          category: 'alerts',
          count: 1,
          title: 'Acme Bank necesita que la reconectes desde Bancos.',
          docname: 'cececacd8a6fdda93569e7a0',
          latest: '2026-12-18 10:00:00',
          target: { desk: '/app/bank/1' },
        },
        {
          key: 'screen-2',
          unread: 1,
          visibility: 'badge',
          category: 'alerts',
          count: 1,
          title: 'Apliqué solo un depósito.',
          docname: 'DEP-2026-00001',
          latest: '2026-12-18 09:00:00',
          target: { label: 'DEP-2026-00001', desk: '/app/dep/1' },
        },
      ],
      counts: { direct: 3, alerts: 17, system: 1 },
      total: 21,
      badge: 20,
    }
    const sent = []
    let app = null
    let root = null
    beforeEach(() => {
      sent.length = 0
      frappeUi.call.mockReset()
      frappeUi.call.mockImplementation((method, args) => {
        sent.push({ method, args })
        if (method.endsWith('get_stream')) return Promise.resolve(STREAM)
        return Promise.resolve({ count: 20, capped: false })
      })
    })
    afterEach(() => {
      app?.unmount()
      root?.remove()
      app = null
    })
    const streams = () => sent.filter((c) => c.method.endsWith('get_stream'))
    async function until(find) {
      for (let i = 0; i < 200; i++) {
        const found = find()
        if (found) return found
        await new Promise((resolve) => setTimeout(resolve, 5))
        await nextTick()
      }
      return find()
    }
    async function mount(component, props = {}, path = '/') {
      root = document.createElement('div')
      document.body.appendChild(root)
      const router = memoryRouter()
      await router.push(path)
      app = createApp({ render: () => h(component, props) })
      app.use(router)
      // eslint-disable-next-line vue/no-reserved-component-names -- frappe-ui registers this global name.
      app.component('Button', Button)
      app.config.globalProperties.__ = (...args) => globalThis.__(...args)
      app.mount(root)
      return router
    }

    it('reads the stream at once when the panel mounts already open (the first tap on a Ventas site)', async () => {
      await mount(AvisosPanel, { open: true })
      const rows = await until(() => {
        const found = document.body.querySelectorAll(
          '[data-shell-layer="avisos"] li',
        )
        return found.length ? found : null
      })
      expect(rows.length).toBe(2)
      expect(streams()).toHaveLength(1)
      expect(streams()[0].args).toMatchObject({
        view: 'inbox',
        category: 'all',
      })
      expect(document.body.textContent).not.toContain('all caught up')
    })

    it('does not read while the panel mounts closed', async () => {
      await mount(AvisosPanel, { open: false })
      await nextTick()
      expect(streams()).toHaveLength(0)
    })

    it('filters by every kind with its count, «All» first and selected', async () => {
      await mount(AvisosPanel, { open: true })
      const chips = await until(() => {
        const found = document.body.querySelectorAll(
          '[data-shell-layer="avisos"] [data-chip]',
        )
        return found.length ? found : null
      })
      expect([...chips].map((c) => c.dataset.chip)).toEqual([
        '',
        'direct',
        'messages',
        'alerts',
        'system',
      ])
      expect(
        [...chips].map((c) =>
          [...c.querySelectorAll('span')].map((part) => part.textContent),
        ),
      ).toEqual([
        ['All', '21'],
        ['For you', '3'],
        ['Messages'],
        ['Alerts', '17'],
        ['System', '1'],
      ])
      expect(chips[0].getAttribute('aria-pressed')).toBe('true')
      chips[4].click()
      await until(() => streams().length === 2)
      expect(streams()[1].args.category).toBe('system')
    })

    it('rows name no record key in their second line', async () => {
      await mount(AvisosPanel, { open: true })
      const rows = await until(() => {
        const found = document.body.querySelectorAll(
          '[data-shell-layer="avisos"] li',
        )
        return found.length ? found : null
      })
      const text = [...rows].map((row) => row.textContent).join(' ')
      expect(text).not.toContain('cececacd8a6fdda93569e7a0')
      expect(text).not.toContain('DEP-2026-00001')
    })

    it('the page on a desk: kinds as chips beside the search, no list column, no lede', async () => {
      await mount(Avisos, {}, '/avisos')
      await until(() =>
        root.querySelector('[data-avisos-herramientas] [data-chip]'),
      )
      expect(root.querySelector('aside')).toBeNull()
      const tools = root.querySelector('[data-avisos-herramientas]')
      expect(
        [...tools.querySelectorAll('[data-chip]')].map((c) => c.dataset.chip),
      ).toEqual(['', 'direct', 'messages', 'alerts', 'system'])
      expect(tools.querySelector('input[data-list-search]')).toBeTruthy()
      expect(root.textContent).not.toContain('Identical avisos are grouped')
      // the title is the door to the lists
      expect(root.querySelector('[data-appbar-title]').textContent).toBe(
        'To review',
      )
      expect(
        root.querySelector('[data-appbar] button[aria-haspopup="dialog"]'),
      ).toBeTruthy()
    })

    it("the panel's «Preferences» lands on the page with the sheet open and a clean URL", async () => {
      const router = await mount(Avisos, {}, '/avisos?prefs=1')
      const sheet = await until(() =>
        document.body.querySelector('[data-avisos-preferencias]'),
      )
      expect(sheet).toBeTruthy()
      expect(router.currentRoute.value.query).toEqual({})
      // one select per kind, its label inside
      expect(sheet.querySelectorAll('select')).toHaveLength(4)
      expect(document.body.textContent).not.toContain('Choose what counts')
    })

    it('a kind chip on the page narrows the list in the URL', async () => {
      const router = await mount(Avisos, {}, '/avisos')
      const chip = await until(() =>
        root.querySelector('[data-avisos-herramientas] [data-chip="alerts"]'),
      )
      chip.click()
      await until(() => router.currentRoute.value.query.category === 'alerts')
      await until(() => streams().some((c) => c.args.category === 'alerts'))
      expect(router.currentRoute.value.query).toEqual({ category: 'alerts' })
    })

    it('with a search, the chip in use counts the matches and the other kinds go bare', async () => {
      frappeUi.call.mockImplementation((method, args) => {
        sent.push({ method, args })
        if (method.endsWith('get_stream'))
          return Promise.resolve({
            ...STREAM,
            groups: STREAM.groups.slice(0, 1),
            total: 6,
          })
        return Promise.resolve({ count: 20, capped: false })
      })
      await mount(Avisos, {}, '/avisos?q=banco')
      await until(() => streams().length)
      const chips = await until(() => {
        const found = root.querySelectorAll(
          '[data-avisos-herramientas] [data-chip]',
        )
        return found[0]?.textContent.includes('6') ? found : null
      })
      expect(
        [...chips].map((c) =>
          [...c.querySelectorAll('span')].map((part) => part.textContent),
        ),
      ).toEqual([
        ['All', '6'],
        ['For you'],
        ['Messages'],
        ['Alerts'],
        ['System'],
      ])
    })

    it('the search sits under the title when a view has no chips beside it', async () => {
      await mount(Avisos, {}, '/avisos?view=history')
      const input = await until(() =>
        root.querySelector(
          '[data-avisos-herramientas] input[data-list-search]',
        ),
      )
      expect(
        root.querySelector('[data-avisos-herramientas] [data-chip]'),
      ).toBeNull()
      expect(input.closest('label').classList.contains('ml-auto')).toBe(false)
    })

    it('an empty inbox says «all caught up» once, with no line that repeats it', async () => {
      frappeUi.call.mockImplementation((method, args) => {
        sent.push({ method, args })
        if (method.endsWith('get_stream'))
          return Promise.resolve({
            ...STREAM,
            groups: [],
            total: 0,
            counts: {},
          })
        return Promise.resolve({ count: 0, capped: false })
      })
      await mount(AvisosPanel, { open: true })
      const state = await until(() =>
        document.body.querySelector(
          '[data-shell-layer="avisos"] [data-pane-state="empty"]',
        ),
      )
      expect(state.textContent).toContain("You're all caught up")
      expect(state.querySelectorAll('p')).toHaveLength(1)
    })

    it('a refused stream in the panel keeps «Retry», which reads again', async () => {
      frappeUi.call.mockImplementation((method, args) => {
        sent.push({ method, args })
        if (method.endsWith('get_stream'))
          return Promise.reject(
            Object.assign(new Error('refused'), {
              exc_type: 'PermissionError',
              messages: ['Avisos is available to staff accounts only.'],
            }),
          )
        return Promise.resolve({ count: 0, capped: false })
      })
      await mount(AvisosPanel, { open: true })
      const guard = await until(() =>
        document.body.querySelector(
          '[data-shell-layer="avisos"] [data-pane-state="denied"]',
        ),
      )
      const retry = [...guard.querySelectorAll('button')].find(
        (b) => b.textContent === 'Retry',
      )
      expect(retry).toBeTruthy()
      retry.click()
      await until(() => streams().length === 2)
      expect(streams()).toHaveLength(2)
    })
  })
})

describe('avisosEquipo', () => {
  beforeAll(() => useStubs('avisosEquipo'))

  describe('Avisos del equipo words', () => {
    it('names each channel the way the worker says it', () => {
      expect(channelLabel('Email')).toBe('Email')
      expect(channelLabel('None')).toBe('Only in Muelle')
      expect(channelLabel('WhatsApp')).toBe('WhatsApp')
    })

    it('reads waits, quiet hours and summaries', () => {
      expect(waitLabel(10)).toBe('10 min')
      expect(waitLabel(60)).toBe('1 h')
      expect(quietLabel('21:00-08:00')).toBe('21:00 to 8:00')
      expect(quietLabel('sin')).toBe('No quiet hours')
      expect(digestLabel('Every 3 hours')).toBe('Every 3 hours')
      expect(digestLabel('Daily')).toBe('Once a day')
    })

    it('offers the level above first and marks a channel the person has not linked', () => {
      const options = channelOptions({
        base: 'Like their puesto (Cajero)',
        linked: { WhatsApp: false, Telegram: true, Email: true },
      })
      expect(options[0]).toEqual({
        value: '',
        label: 'Like their puesto (Cajero)',
      })
      const wa = options.find((o) => o.value === 'WhatsApp')
      expect(wa.disabled).toBe(true)
      expect(wa.label).toBe('WhatsApp (not linked)')
      expect(options.find((o) => o.value === 'None').disabled).toBe(false)
      const owner = channelOptions({
        linked: { WhatsApp: false },
        pickUnlinked: true,
      })
      expect(owner.find((o) => o.value === 'WhatsApp')).toMatchObject({
        label: 'WhatsApp (not linked)',
        disabled: false,
      })
      expect(channelOptions().map((o) => o.value)).toEqual([
        'WhatsApp',
        'Telegram',
        'Email',
        'None',
      ])
    })

    it('says where a person’s channel comes from', () => {
      expect(personLine({ efectivo: 'Telegram', origen: 'puesto' })).toBe(
        'Telegram, their puesto’s',
      )
      expect(personLine({ efectivo: 'None', origen: '' })).toBe(
        'Only in Muelle',
      )
    })

    it('says where a waiting notice goes when the default channel is off', () => {
      const page = (canales) => ({ canal_por_defecto: 'WhatsApp', canales })
      expect(fallbackChannel(page({ WhatsApp: true, Email: true }))).toBe('')
      expect(fallbackChannel(page({ WhatsApp: false, Email: true }))).toBe(
        'Email',
      )
      expect(fallbackChannel(page({ WhatsApp: false }))).toBe('None')
      expect(fallbackChannel({ canal_por_defecto: 'None', canales: {} })).toBe(
        '',
      )
    })

    it('tells how a notice reached me', () => {
      expect(stateLabel({ estado: 'Escalated', canal: 'WhatsApp' })).toBe(
        'Sent to your channel · WhatsApp',
      )
      expect(stateLabel({ estado: 'In summary' })).toBe('In the summary')
    })

    it('words WhatsApp for the team: the cap under the plan, the switches, the template, consent', () => {
      const page = {
        wa_tope_mensual: 250,
        whatsapp: { topes: [100, 300, 500], tope_plan: 300 },
      }
      expect(
        capOptions(page).map((o) => [o.value, Boolean(o.disabled)]),
      ).toEqual([
        [100, false],
        [250, false],
        [300, false],
        [500, true],
      ])
      expect(eventChanges(['Mention', 'Brief'])).toEqual({
        wa_plantilla_mencion: 1,
        wa_plantilla_pendiente: 0,
        wa_plantilla_aprobacion: 0,
        wa_plantilla_resumen: 1,
      })
      expect(templateLabel({ estado: 'pending' })).toBe('In Meta review')
      expect(templateTrouble({ estado: 'pending' })).toBe('')
      expect(templateTrouble({ estado: 'rejected' })).toMatch(/rejected/)
      expect(consentLine({ whatsapp_acepta: { como: 'QR' } })).toMatch(/QR/)
      expect(consentLine({ whatsapp: true })).toMatch(/How I get notified/)
      expect(linkQuestion({ id: 'x', numero: '••0777' })).toBe(
        'Link the number ••0777?',
      )
    })

    it('words Telegram and email: the account to confirm, the mailbox, whether a reply comes back', () => {
      expect(telegramQuestion({ id: 'x', cuenta: 'Ana @ana' })).toBe(
        'Link the Telegram Ana @ana?',
      )
      const off = {
        listo: false,
        razon: 'el negocio no ha conectado su propio correo de salida',
      }
      expect(mailState(off)).toEqual({
        line: 'El negocio no ha conectado su propio correo de salida.',
        ask: true,
      })
      const shop = { listo: true, cuenta: 'equipo@tienda.mx' }
      expect(mailState({ ...shop, respuestas: true })).toEqual({
        line: 'From equipo@tienda.mx. A reply lands in its room.',
        ask: false,
      })
      expect(mailState({ ...shop, respuestas: false }).ask).toBe(true)
      expect(
        myMail({ ...shop, respuestas: true, direccion: 'ana@tienda.mx' }),
      ).toEqual({ line: 'ana@tienda.mx', answers: true })
      expect(myMail({ ...shop, respuestas: true, direccion: null })).toEqual({
        line: 'Your user has no email address.',
        answers: false,
      })
      expect(myMail(off).answers).toBe(false)
    })

    it('sets up the ntfy app the way each device can', () => {
      expect(ntfyWay({ phone: true, apple: false })).toBe('abrir')
      expect(ntfyWay({ phone: true, apple: true })).toBe('copiar')
      expect(ntfyWay({ phone: false, apple: false })).toBe('qr')
      expect(ntfyStores({ phone: true, apple: true })).toEqual(['iphone'])
      expect(ntfyStores({ phone: true, apple: false })).toEqual(['android'])
      expect(ntfyStores({ phone: false, apple: false })).toEqual([
        'android',
        'iphone',
      ])
    })

    it('knows an iPhone and an installed app', () => {
      expect(
        isAppleMobile({
          userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1)',
        }),
      ).toBe(true)
      expect(isAppleMobile({ userAgent: 'Macintosh', maxTouchPoints: 5 })).toBe(
        true,
      )
      expect(
        isAppleMobile({ userAgent: 'Mozilla/5.0 (Linux; Android 15)' }),
      ).toBe(false)
      expect(isStandalone({ matchMedia: () => ({ matches: true }) })).toBe(true)
      expect(
        isStandalone({ matchMedia: () => ({ matches: false }), navigator: {} }),
      ).toBe(false)
    })
  })

  describe('Muelle on screen (presence)', () => {
    function fakeDoc(state = 'visible') {
      const listeners = {}
      return {
        visibilityState: state,
        addEventListener: (name, fn) => (listeners[name] = fn),
        removeEventListener: (name) => delete listeners[name],
        fire(name) {
          listeners[name]?.()
        },
        listeners,
      }
    }

    it('keeps one id per browser', () => {
      const store = new Map()
      const storage = {
        getItem: (k) => store.get(k) ?? null,
        setItem: (k, v) => store.set(k, v),
      }
      const first = deviceId(storage)
      expect(first).toMatch(/^[a-z0-9]+$/)
      expect(deviceId(storage)).toBe(first)
    })

    it('says it is on screen while visible and that it left when hidden', async () => {
      vi.useFakeTimers()
      const doc = fakeDoc()
      const send = vi.fn(() => Promise.resolve({ ok: true }))
      const hide = vi.fn()
      const stop = startPresence({ doc, send, hide, every: 1000 })
      expect(send).toHaveBeenCalledTimes(1)
      expect(send.mock.calls[0][0].visible).toBe(1)
      vi.advanceTimersByTime(1000)
      expect(send).toHaveBeenCalledTimes(2)
      doc.visibilityState = 'hidden'
      doc.fire('visibilitychange')
      expect(hide).toHaveBeenCalledTimes(1)
      vi.advanceTimersByTime(3000)
      expect(send).toHaveBeenCalledTimes(2)
      stop()
      vi.useRealTimers()
    })

    it('stops for the visit on a site without the router', async () => {
      vi.useFakeTimers()
      const doc = fakeDoc()
      const send = vi.fn(() => Promise.reject(new Error('no such method')))
      startPresence({ doc, send, hide: vi.fn(), every: 1000 })
      await Promise.resolve()
      await Promise.resolve()
      vi.advanceTimersByTime(5000)
      expect(send).toHaveBeenCalledTimes(1)
      vi.useRealTimers()
    })
  })
})

// Avisos del banco (phones and alert mails feeding Bancos): the words each
// phone, account and notice reads as, what counts as waiting for the owner,
// and the calls that go to emc's own endpoints.
describe('bancosAvisos', () => {
  beforeAll(() => useStubs('bancosAvisos'))

  const NOW = new Date('2026-12-03T18:00:00')

  const phone = (over = {}) => ({
    name: 'T1',
    nombre: 'Teléfono de prueba',
    estado: 'Activo',
    permiso: 1,
    ultimo_contacto: '2026-12-03 17:55:00',
    apps: [{ app: 'com.ejemplo.banco', nombre: 'Banco Ejemplo' }],
    ...over,
  })

  beforeEach(() => state.call.mockReset())

  describe('avisosApi', () => {
    it('calls emc and leaves empty arguments out', async () => {
      state.call.mockResolvedValue({ ok: true })
      await avisosApi('activar_cuenta', {
        company: 'C',
        app: 'com.x.y',
        terminacion: '',
      })
      expect(state.call).toHaveBeenCalledWith(
        'erpnext_mexico_compliance.fiscal.banking.avisos.api.activar_cuenta',
        { company: 'C', app: 'com.x.y' },
      )
    })
  })

  describe('phones', () => {
    it('says what is wrong before when it last reported', () => {
      expect(telefonoLine(phone({ permiso: 0 }), NOW)).toBe(
        'Falta darle permiso de leer avisos',
      )
      expect(telefonoLine(phone({ apps: [] }), NOW)).toBe(
        'Elige en el teléfono las apps de tu banco',
      )
      expect(telefonoLine(phone(), NOW)).toBe(
        'Último contacto hace 5 min · Banco Ejemplo',
      )
      expect(telefonoLine(phone({ estado: 'Esperando' }), NOW)).toBe(
        'Esperando que escanees el QR',
      )
    })

    it('needs the owner without permission, without apps or after a silent day', () => {
      expect(telefonoNeeds(phone(), NOW)).toBe(false)
      expect(telefonoNeeds(phone({ permiso: 0 }), NOW)).toBe(true)
      expect(
        telefonoNeeds(phone({ ultimo_contacto: '2026-12-01 10:00:00' }), NOW),
      ).toBe(true)
      expect(telefonoNeeds(phone({ estado: 'Esperando' }), NOW)).toBe(false)
    })
  })

  describe('accounts', () => {
    const cuenta = {
      bank_account: 'BA',
      nombre: 'Débito',
      banco_conocido: 'BBVA',
      apps_sugeridas: ['com.bancomer.mbanking'],
      avisos: true,
      conexion: {
        source: 'Avisos',
        enabled: 1,
        aviso_app: 'com.bancomer.mbanking',
        sender_filter: '@bbva.mx',
        aviso_terminacion: '6977',
      },
    }

    it('reads how the movements arrive', () => {
      expect(
        cuentaLine(cuenta, { 'com.bancomer.mbanking': 'BBVA México' }),
      ).toBe('App BBVA México · correos @bbva.mx · ••6977')
      expect(
        cuentaLine({ ...cuenta, conexion: { ...cuenta.conexion, enabled: 0 } }),
      ).toBe('Avisos en pausa')
      expect(
        cuentaLine({
          avisos: false,
          conexion: { source: 'Syncfy', enabled: 1 },
        }),
      ).toBe('Hoy llega por Syncfy')
      expect(cuentaLine({ avisos: false, conexion: null })).toBe('Sin avisos')
      expect(
        cuentaLine({
          avisos: false,
          conexion: { source: 'Correo', enabled: 1 },
        }),
      ).toBe('Estados de cuenta por correo')
    })

    it('offers the phone apps first, then the bank known apps', () => {
      const options = appOptions({ ...cuenta, conexion: null }, [phone()])
      expect(options.map((o) => o.value)).toEqual([
        'com.ejemplo.banco',
        'com.bancomer.mbanking',
      ])
      expect(options[1].label).toBe('App de BBVA')
      expect(appLabels([phone()])).toEqual({
        'com.ejemplo.banco': 'Banco Ejemplo',
      })
    })
  })

  describe('notices', () => {
    it('reads money in and out, or the text when it was not read', () => {
      expect(
        avisoLine({ tipo: 'Cargo', importe: 45, contraparte: 'CAFETERIA' }),
      ).toBe('Salió $45.00 · CAFETERIA')
      expect(avisoLine({ tipo: 'Abono', importe: 500 })).toBe('Entró $500.00')
      expect(avisoLine({ texto: 'Movimiento por $99.00' })).toBe(
        'Movimiento por $99.00',
      )
      expect(
        avisoLine({
          app_nombre: 'Banco',
          texto: 'Banco. Movimiento por $9.00',
        }),
      ).toBe('Movimiento por $9.00')
    })

    it('words the states', () => {
      expect(estadoWord('Por asignar')).toEqual({
        label: '¿De qué cuenta?',
        tone: 'warning',
      })
      expect(estadoWord('Registrado').tone).toBe('success')
    })

    it('counts what waits for the owner', () => {
      const r = {
        por_revisar: [{}, {}],
        no_aparecen: [{}],
        telefonos: [phone({ permiso: 0 }), phone()],
      }
      expect(pendientes(r, NOW)).toBe(4)
      expect(pendientes(null)).toBe(0)
    })

    it('summarizes the section', () => {
      expect(resumenLine({ telefonos: [], cuentas: [] })).toMatch(/al momento/)
      expect(
        resumenLine({
          telefonos: [phone()],
          cuentas: [{ avisos: true, conexion: { enabled: 1 } }],
        }),
      ).toBe('1 cuenta · 1 teléfono')
    })

    it('sends the pairing link by WhatsApp', () => {
      expect(
        whatsappLink('https://tienda.example/vincular-telefono?c=abc'),
      ).toMatch(/^https:\/\/wa\.me\/\?text=.*vincular-telefono%3Fc%3Dabc$/)
    })
  })
})
