import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'

// Bandeja › «Por aprobar» and the conversation's strip: «Aprobar y enviar», «Apartar»,
// «Descartar» and «No apartar» answer at the tap (composables/inbox.js,
// components/doco/inbox/AutoAckReview.vue, ConversationAutoAckStrip.vue).

// frappe-ui for the inbox composable: resources by url whose reads answer what the test
// set as the server's next answer (`answer`, or `held` to answer by hand), through the
// resource's transform like frappe-ui does; a swappable `call`.
const state = vi.hoisted(() => ({
  resources: {},
  calls: [],
  behavior: async () => ({}),
}))
vi.mock('frappe-ui', async () => {
  const { reactive } = await import('vue')
  const toast = {
    loading: vi.fn(() => 'toast-1'),
    success: vi.fn(() => 'toast-1'),
    error: vi.fn(),
    info: vi.fn(),
    dismiss: vi.fn(),
  }
  return {
    __state: state,
    createResource: (opts = {}) => {
      const shown = (data) =>
        opts.transform ? opts.transform(data) ?? data : data
      const r = reactive({
        url: opts.url,
        data: null,
        loading: false,
        answer: undefined,
        held: false,
        release: null,
        submit: vi.fn(() => {
          const land = (answer) => {
            r.data = shown(answer)
            return r.data
          }
          if (r.held) {
            r.loading = true
            return new Promise((resolve) => {
              r.release = (answer) => {
                r.loading = false
                resolve(land(answer))
              }
            })
          }
          return Promise.resolve(
            r.answer === undefined ? r.data : land(r.answer),
          )
        }),
        fetch: vi.fn(() => r.submit()),
        reload: vi.fn(() => r.submit()),
        setData: vi.fn((data) => {
          r.data = shown(data)
        }),
      })
      state.resources[opts.url] = r
      return r
    },
    call: (...a) => {
      state.calls.push(a)
      return state.behavior(...a)
    },
    toast,
  }
})
vi.mock('@/utils/statusGuard', () => ({
  guardStatusChange: vi.fn((_, __, cb) => cb && cb()),
  setStatusSilent: vi.fn(),
}))
const blank = vi.hoisted(() => () => ({ default: { render: () => null } }))
vi.mock('@/components/asistente/ProductCards.vue', blank)
vi.mock('@/components/doco/inbox/AgentActionSummary.vue', blank)
vi.mock('@/stores/users', () => ({
  usersStore: () => ({ isManager: () => true }),
}))
vi.mock('@/stores/statuses', () => ({
  statusesStore: () => ({
    getDealStatus: () => null,
    getLeadStatus: () => null,
  }),
}))

const URL = {
  list: 'doco_marketing.api.auto_reply.list_pending',
  convo: 'doco_marketing.api.auto_reply.pending_for_ref',
  count: 'doco_marketing.api.auto_reply.pending_count',
  queue: 'doco_marketing.api.inbox.get_conversation_queue',
}
const HOLD = 'customer_hold:apartado'
const acuse = (name, extra = {}) => ({
  name,
  channel: 'WhatsApp',
  reference_doctype: 'CRM Deal',
  reference_name: 'D-1',
  to: '5216691268349',
  draft_body: 'Gracias, ya te atendemos.',
  source: 'auto_reply.run_due',
  restorable: true,
  action: null,
  cards: [],
  ...extra,
})
const hold = (name) =>
  acuse(name, {
    source: HOLD,
    restorable: false,
    action: { kind: 'apartado', item: 'Funda', qty: 1, customer_name: 'Ana' },
  })
const names = (rows) => (rows || []).map((r) => r.name)
const failure = (status, message, exc_type = 'ValidationError') =>
  Object.assign(new Error('failed'), {
    status,
    exc_type,
    messages: [message],
  })
const OPT_OUT =
  'Destinatario excluido (baja explícita o consentimiento pendiente) para este canal.'
// What the browser answers a keepalive request with (utils/postKeepalive.js reads it).
const answering = (message, status = 200) =>
  vi.fn(async () => ({
    ok: status < 400,
    status,
    json: async () => (status < 400 ? { message } : message),
  }))
// The phone switches apps: the page is hidden.
function hidePage() {
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => 'hidden',
  })
  document.dispatchEvent(new Event('visibilitychange'))
  delete document.visibilityState
}

describe('acusesAlToque', () => {
  let inbox, frappe, res
  const sent = (end) => state.calls.filter(([m]) => m.endsWith(end))
  // The server's answers by method ending; anything else answers {}.
  function server(answers = {}) {
    state.behavior = async (method, args) => {
      for (const [end, answer] of Object.entries(answers))
        if (method.endsWith(end))
          return typeof answer === 'function' ? answer(args) : answer
      if (method.endsWith('.pending_count')) return 2
      return {}
    }
  }
  const lastToast = (kind) => frappe.toast[kind].mock.calls.at(-1)

  beforeEach(async () => {
    vi.resetModules()
    vi.useFakeTimers()
    localStorage.clear()
    sessionStorage.clear()
    for (const key of Object.keys(state.resources)) delete state.resources[key]
    state.calls.length = 0
    server()
    inbox = await import('@/composables/inbox')
    frappe = await import('frappe-ui')
    for (const fn of Object.values(frappe.toast)) fn.mockClear()
    res = state.resources
    res[URL.list].answer = [acuse('A'), acuse('B'), hold('H')]
    await inbox.readAutoAcks()
    await inbox.readAckCount()
    state.calls.length = 0
    res[URL.list].submit.mockClear()
  })
  afterEach(async () => {
    // what a test left waiting out its window leaves inside that test
    await vi.runOnlyPendingTimersAsync()
    vi.useRealTimers()
    delete globalThis.fetch
  })

  describe('«Aprobar y enviar»', () => {
    it('the card leaves at the tap with «Enviando… · Deshacer» and nothing is sent inside the undo window', async () => {
      server({ '.approve': { ok: true, pending: 2 } })
      inbox.approveAutoAck(acuse('A'), 'Gracias, Ana.')
      expect(names(res[URL.list].data)).toEqual(['B', 'H'])
      expect(res[URL.count].data).toBe(1)
      const [text, options] = lastToast('loading')
      expect(text).toBe('Sending…')
      expect(options.action.label).toBe('Undo')
      await vi.advanceTimersByTimeAsync(inbox.ACK_UNDO_MS - 50)
      expect(sent('.approve')).toHaveLength(0)
    })

    it('«Deshacer» inside the window puts the card back in its place and nothing reaches the server', async () => {
      inbox.approveAutoAck(acuse('A'), 'Gracias, Ana.')
      const [, options] = lastToast('loading')
      await vi.advanceTimersByTimeAsync(1000)
      options.action.onClick()
      expect(names(res[URL.list].data)).toEqual(['A', 'B', 'H'])
      expect(res[URL.count].data).toBe(2)
      await vi.advanceTimersByTimeAsync(10000)
      expect(sent('.approve')).toHaveLength(0)
    })

    it('after the window the approve goes with the words as edited; its answer is the badge and nothing is read again', async () => {
      server({ '.approve': { ok: true, pending: 7 } })
      inbox.approveAutoAck(acuse('A'), 'Gracias, Ana.')
      await vi.advanceTimersByTimeAsync(inbox.ACK_UNDO_MS + 10)
      expect(sent('.approve').map(([, a]) => a)).toEqual([
        { name: 'A', body: 'Gracias, Ana.' },
      ])
      expect(res[URL.count].data).toBe(7)
      expect(frappe.toast.success).toHaveBeenCalledWith(
        'Acuse enviado',
        expect.objectContaining({ id: 'toast-1' }),
      )
      await vi.advanceTimersByTimeAsync(5000)
      expect(res[URL.list].submit).not.toHaveBeenCalled()
      expect(sent('.pending_count')).toHaveLength(0)
      expect(res[URL.queue]?.submit).not.toHaveBeenCalled()
      // its own thread ping reads neither again; the next one (someone else's) does
      inbox.onThreadUpdate({ deal: 'D-1' })
      expect(sent('.pending_count')).toHaveLength(0)
      inbox.onThreadUpdate({ deal: 'D-1' })
      expect(sent('.pending_count')).toHaveLength(1)
    })

    it('a list read that started before the approve ended keeps the card off', async () => {
      server({ '.approve': { ok: true, pending: 1 } })
      res[URL.list].held = true
      const early = inbox.readAutoAcks()
      inbox.approveAutoAck(acuse('A'), '')
      await vi.advanceTimersByTimeAsync(inbox.ACK_UNDO_MS + 10)
      res[URL.list].release([acuse('A'), acuse('B'), hold('H')])
      await early
      expect(names(res[URL.list].data)).toEqual(['B', 'H'])
    })

    it("a refusal brings the card back in its place with the server's reason; no toast covers it", async () => {
      server({
        '.approve': () => {
          throw failure(417, OPT_OUT, 'ReplyNotSendable')
        },
      })
      // no list is mounted here: the reason goes to the toast
      inbox.approveAutoAck(acuse('A'), 'Gracias, Ana.')
      await vi.advanceTimersByTimeAsync(inbox.ACK_UNDO_MS + 10)
      expect(names(res[URL.list].data)).toEqual(['A', 'B', 'H'])
      expect(res[URL.count].data).toBe(2)
      expect(inbox.ackRefused.get('A')).toEqual({
        kind: 'approve',
        reason: OPT_OUT,
        final: true,
      })
      expect(lastToast('error')[0]).toBe(OPT_OUT)
      expect(sent('.approve')).toHaveLength(1)
      // nothing reached the thread: the conversation's next ping is read
      inbox.onThreadUpdate({ deal: 'D-1' })
      expect(sent('.pending_count')).toHaveLength(1)
    })

    it('a lost answer is sent again with the same words; «ya salió» counts as done, not as a refusal', async () => {
      let tries = 0
      server({
        '.approve': () => {
          if (++tries === 1)
            throw Object.assign(new Error('gateway'), { status: 502 })
          return {
            ok: true,
            settled: 'Enviado',
            done: true,
            notified: true,
            pending: 1,
          }
        },
      })
      inbox.approveAutoAck(acuse('A'), 'Gracias, Ana.')
      await vi.advanceTimersByTimeAsync(inbox.ACK_UNDO_MS + 2000)
      expect(sent('.approve').map(([, a]) => a)).toEqual([
        { name: 'A', body: 'Gracias, Ana.' },
        { name: 'A', body: 'Gracias, Ana.' },
      ])
      expect(names(res[URL.list].data)).toEqual(['B', 'H'])
      expect(inbox.ackRefused.has('A')).toBe(false)
      expect(lastToast('success')[0]).toBe('Acuse enviado')
    })

    it('a row another manager decided first stays off and the toast says what became of it', async () => {
      server({
        '.approve': {
          ok: true,
          settled: 'Descartado',
          done: false,
          message: 'Ya se había descartado.',
          pending: 1,
        },
      })
      inbox.approveAutoAck(acuse('A'), '')
      await vi.advanceTimersByTimeAsync(inbox.ACK_UNDO_MS + 10)
      expect(names(res[URL.list].data)).toEqual(['B', 'H'])
      expect(lastToast('info')[0]).toBe('Ya se había descartado.')
      expect(frappe.toast.success).not.toHaveBeenCalled()
      expect(frappe.toast.error).not.toHaveBeenCalled()
    })

    it('a page hidden inside the window sends the waiting approve with keepalive, and its answer settles the toast and badge', async () => {
      globalThis.fetch = answering({ ok: true, pending: 5 })
      inbox.approveAutoAck(acuse('A'), 'Gracias, Ana.')
      hidePage()
      await vi.advanceTimersByTimeAsync(0)
      expect(globalThis.fetch).toHaveBeenCalledTimes(1)
      const [url, init] = globalThis.fetch.mock.calls[0]
      expect(url).toBe('/api/method/doco_marketing.api.auto_reply.approve')
      expect(init.keepalive).toBe(true)
      expect(JSON.parse(init.body)).toEqual({
        name: 'A',
        body: 'Gracias, Ana.',
      })
      expect(res[URL.count].data).toBe(5)
      expect(lastToast('success')[0]).toBe('Acuse enviado')
      await vi.advanceTimersByTimeAsync(10000)
      expect(globalThis.fetch).toHaveBeenCalledTimes(1)
      expect(sent('.approve')).toHaveLength(0)
    })

    it("a keepalive approve the server refuses brings the card back with the server's reason", async () => {
      globalThis.fetch = answering(
        {
          exc_type: 'ReplyNotSendable',
          _server_messages: JSON.stringify([
            JSON.stringify({ message: OPT_OUT }),
          ]),
        },
        417,
      )
      inbox.approveAutoAck(acuse('A'), '')
      window.dispatchEvent(new Event('pagehide'))
      await vi.advanceTimersByTimeAsync(0)
      expect(names(res[URL.list].data)).toEqual(['A', 'B', 'H'])
      expect(inbox.ackRefused.get('A')).toEqual({
        kind: 'approve',
        reason: OPT_OUT,
        final: true,
      })
    })
  })

  describe('«Apartar» and «No apartar»', () => {
    it('«Apartar» says «Apartando…» until the server answers the folio; a resend that finds it placed is done', async () => {
      server({
        '.approve': {
          ok: true,
          settled: 'Enviado',
          done: true,
          order: 'SO-0042',
          notified: true,
          pending: 1,
        },
      })
      inbox.approveAutoAck(hold('H'), 'Te lo apartamos.')
      expect(lastToast('loading')[0]).toBe('Placing the hold…')
      await vi.advanceTimersByTimeAsync(inbox.ACK_UNDO_MS + 10)
      expect(lastToast('success')[0]).toBe('Apartado SO-0042')
      expect(names(res[URL.list].data)).toEqual(['A', 'B'])
    })

    it('«No apartar» tells the customer, so it waits out the window; «Deshacer» sends nothing', async () => {
      inbox.discardAutoAck(hold('H'))
      expect(names(res[URL.list].data)).toEqual(['A', 'B'])
      const [text, options] = lastToast('loading')
      expect(text).toBe('Telling the customer…')
      options.action.onClick()
      expect(names(res[URL.list].data)).toEqual(['A', 'B', 'H'])
      await vi.advanceTimersByTimeAsync(10000)
      expect(sent('.discard')).toHaveLength(0)
    })

    it('«No apartar» left after the window says whether the customer heard it', async () => {
      server({ '.discard': { ok: true, notified: true, pending: 2 } })
      inbox.discardAutoAck(hold('H'))
      await vi.advanceTimersByTimeAsync(inbox.ACK_UNDO_MS + 10)
      expect(sent('.discard')).toHaveLength(1)
      expect(lastToast('success')[0]).toBe('Le avisamos al cliente')
    })
  })

  describe('«Descartar»', () => {
    it('goes at once with «Descartado · Deshacer»; «Deshacer» restores it and a read between keeps the card on', async () => {
      server({
        '.discard': { ok: true, pending: 2 },
        '.restore': { ok: true, pending: 3 },
      })
      await inbox.discardAutoAck(acuse('A'))
      expect(names(res[URL.list].data)).toEqual(['B', 'H'])
      expect(sent('.discard')).toHaveLength(1)
      const [text, options] = lastToast('success')
      expect(text).toBe('Dismissed')
      expect(options.action.label).toBe('Undo')
      res[URL.list].held = true
      const between = inbox.readAutoAcks()
      const undone = options.action.onClick()
      expect(names(res[URL.list].data)).toEqual(['A', 'B', 'H'])
      await vi.advanceTimersByTimeAsync(10)
      expect(sent('.restore').map(([, a]) => a)).toEqual([{ name: 'A' }])
      res[URL.list].release([acuse('B'), hold('H')])
      await between
      expect(names(res[URL.list].data)).toEqual(['A', 'B', 'H'])
      expect(res[URL.count].data).toBe(3)
      await undone
    })

    it('a restore whose answer never came offers it again from its toast', async () => {
      let tries = 0
      server({
        '.discard': { ok: true, pending: 2 },
        '.restore': () => {
          if (++tries <= 3)
            throw Object.assign(new Error('gateway'), { status: 502 })
          return { ok: true, pending: 3 }
        },
      })
      await inbox.discardAutoAck(acuse('A'))
      lastToast('success')[1].action.onClick()
      await vi.advanceTimersByTimeAsync(6000)
      expect(names(res[URL.list].data)).toEqual(['B', 'H'])
      const [text, options] = lastToast('error')
      expect(text).toBe('No connection')
      expect(options.action.label).toBe('Retry')
      options.action.onClick()
      expect(names(res[URL.list].data)).toEqual(['A', 'B', 'H'])
      await vi.advanceTimersByTimeAsync(10)
      expect(sent('.restore')).toHaveLength(4)
      expect(names(res[URL.list].data)).toEqual(['A', 'B', 'H'])
      expect(res[URL.count].data).toBe(3)
    })

    it('a refused restore takes the card off again and says why', async () => {
      server({
        '.discard': { ok: true, pending: 2 },
        '.restore': () => {
          throw failure(417, 'Esta respuesta ya no se puede recuperar.')
        },
      })
      await inbox.discardAutoAck(acuse('A'))
      lastToast('success')[1].action.onClick()
      await vi.advanceTimersByTimeAsync(10)
      expect(names(res[URL.list].data)).toEqual(['B', 'H'])
      const [text, options] = lastToast('error')
      expect(text).toBe('Esta respuesta ya no se puede recuperar.')
      expect(options?.action).toBeUndefined()
    })

    it('a row the server cannot take back waits out the window, as a send does', async () => {
      inbox.discardAutoAck(acuse('R', { restorable: false }))
      await vi.advanceTimersByTimeAsync(inbox.ACK_UNDO_MS - 50)
      expect(sent('.discard')).toHaveLength(0)
      await vi.advanceTimersByTimeAsync(100)
      expect(sent('.discard')).toHaveLength(1)
    })
  })

  describe('the conversation strip', () => {
    beforeEach(() => {
      inbox.activeDeal.value = 'D-1'
      inbox.activeDealDoctype.value = 'CRM Deal'
      res[URL.convo].setData([acuse('A')])
    })

    it('the acuse shows in the thread at the tap; «Deshacer» takes it out with the card back', async () => {
      const { pendingSends, conversationKey } = await import(
        '@/composables/threadSends'
      )
      const key = conversationKey('CRM Deal', 'D-1')
      inbox.approveAutoAck(acuse('A'), 'Gracias, Ana.')
      expect(names(res[URL.convo].data)).toEqual([])
      expect(pendingSends(key).map((b) => b.message)).toEqual(['Gracias, Ana.'])
      lastToast('loading')[1].action.onClick()
      await vi.advanceTimersByTimeAsync(10)
      expect(pendingSends(key)).toHaveLength(0)
      expect(names(res[URL.convo].data)).toEqual(['A'])
    })

    it("hidden inside the window, the strip's keepalive answer settles its bubble and the chat's next send goes", async () => {
      const { pendingSends, conversationKey, queueSends } = await import(
        '@/composables/threadSends'
      )
      const key = conversationKey('CRM Deal', 'D-1')
      globalThis.fetch = answering({ ok: true, pending: 1 })
      inbox.approveAutoAck(acuse('A'), 'Gracias, Ana.')
      hidePage()
      await vi.advanceTimersByTimeAsync(0)
      expect(globalThis.fetch.mock.calls[0][1].keepalive).toBe(true)
      expect(res[URL.count].data).toBe(1)
      expect(pendingSends(key).map((b) => b._failed)).toEqual([false])
      const next = vi.fn(async () => [{ ok: true }])
      queueSends(key, [{ message: '¿Algo más?' }], next)
      await vi.advanceTimersByTimeAsync(10)
      expect(next).toHaveBeenCalledTimes(1)
    })
  })

  describe('the card', () => {
    async function mountList() {
      const { default: Review } = await import(
        '@/components/doco/inbox/AutoAckReview.vue'
      )
      const root = document.createElement('div')
      document.body.appendChild(root)
      const app = createApp({ render: () => h(Review) })
      app.config.globalProperties.__ = globalThis.__
      app.use(
        createRouter({
          history: createMemoryHistory(),
          routes: [{ path: '/', component: { render: () => null } }],
        }),
      )
      app.mount(root)
      await nextTick()
      return { root, app }
    }
    const card = (root, name) => root.querySelector(`[data-acuse="${name}"]`)
    const button = (el, text) =>
      [...el.querySelectorAll('button')].find(
        (b) => b.textContent.trim() === text,
      )

    it('a refused send comes back in its place with the reason and «Reintentar», and no toast over the list', async () => {
      server({
        '.approve': () => {
          throw failure(417, 'La ventana de 24 h se cerró.')
        },
      })
      const { root, app } = await mountList()
      button(card(root, 'A'), 'Aprobar y enviar').click()
      await nextTick()
      expect(card(root, 'A')).toBe(null)
      await vi.advanceTimersByTimeAsync(inbox.ACK_UNDO_MS + 10)
      await nextTick()
      const back = card(root, 'A')
      expect(back.querySelector('[data-acuse-motivo]').textContent.trim()).toBe(
        'La ventana de 24 h se cerró.',
      )
      expect(button(back, 'Retry')).toBeTruthy()
      expect(frappe.toast.error).not.toHaveBeenCalled()
      expect(frappe.toast.dismiss).toHaveBeenCalledWith('toast-1')
      expect(
        [...root.querySelectorAll('[data-acuse]')].map(
          (el) => el.dataset.acuse,
        ),
      ).toEqual(['A', 'B', 'H'])
      app.unmount()
    })

    it('a refusal sending again cannot change leaves «Descartar» as the only step', async () => {
      server({
        '.approve': () => {
          throw failure(417, OPT_OUT, 'ReplyNotSendable')
        },
      })
      const { root, app } = await mountList()
      button(card(root, 'A'), 'Aprobar y enviar').click()
      await vi.advanceTimersByTimeAsync(inbox.ACK_UNDO_MS + 10)
      await nextTick()
      const back = card(root, 'A')
      expect(back.querySelector('[data-acuse-motivo]').textContent.trim()).toBe(
        OPT_OUT,
      )
      expect(button(back, 'Descartar')).toBeTruthy()
      expect(button(back, 'Retry')).toBeUndefined()
      expect(button(back, 'Aprobar y enviar')).toBeUndefined()
      app.unmount()
    })
  })
})
