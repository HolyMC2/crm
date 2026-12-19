import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  hostedModules,
  isNeutralModule,
  moduleKeyFor,
} from '../../src/composables/muelleShell.js'
import {
  answerOptions,
  askNotice,
  bucketLabel,
  bucketName,
  bucketOf,
  cardQuery,
  conversationHref,
  customerHref,
  followUpLabel,
  followUpTheme,
  garantiaHref,
  greeting,
  inApp,
  kindLabel,
  normalizeBucket,
  normalizeKind,
  normalizePeriod,
  normalizeView,
  periodLabel,
  recommendationText,
  recordRoute,
  satisfactionText,
  scoreLabel,
  serviceAskNotice,
  viewLabel,
  whatsappHref,
} from '../../src/composables/useEncuestas.js'
import { recoveryModule } from '../../src/utils/shellRoutes.js'
import { createPrefill } from '../../src/composables/useGarantias.js'
import { safeReturn } from '../../src/composables/useCompras.js'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  dueChip,
  goToReturn,
  guardRoute,
  headerResolveLabel,
  nextReplyRow,
  REPLY_TAB,
  resolveLabel,
  resolveReturn,
  span,
  tabFromQuery,
  urlWithTab,
  withoutParam,
} from '../../src/utils/atencion.js'
import { identityPrefill } from '../../src/utils/contactos.js'

// frappe-ui mock for the inbox composable: resources by url, a swappable `call`.
vi.mock('frappe-ui', () => {
  const resources = {}
  const callState = { calls: [], behavior: async () => ({}) }
  return {
    __resources: resources,
    __callState: callState,
    createResource: (opts = {}) => {
      const r = {
        url: opts.url,
        data: null,
        loading: false,
        lastParams: null,
        submit: vi.fn(async (params) => {
          r.lastParams = params
          return r.data
        }),
        fetch: vi.fn(),
        reload: vi.fn(),
        setData: vi.fn((data) => {
          r.data = opts.transform ? opts.transform(data) : data
        }),
      }
      resources[opts.url] = r
      return r
    },
    call: (...a) => {
      callState.calls.push(a)
      return callState.behavior(...a)
    },
    toast: {
      success: vi.fn(() => 'toast-1'),
      error: vi.fn(),
      info: vi.fn(),
    },
  }
})

vi.mock('@/utils/statusGuard', () => ({
  guardStatusChange: vi.fn((_, __, cb) => cb && cb()),
  setStatusSilent: vi.fn(),
}))

describe('encuestas', () => {
  describe('Encuestas boot', () => {
    it('is its own module and boots without the sales runtime', () => {
      expect(isNeutralModule('encuestas')).toBe(true)
      expect(hostedModules.find((m) => m.key === 'encuestas')?.to).toBe(
        '/encuestas',
      )
      expect(moduleKeyFor({ path: '/encuestas/QA-FB-00001', meta: {} })).toBe(
        'encuestas',
      )
      expect(recoveryModule('/encuestas/QA-FB-00001')).toBe('encuestas')
    })
  })

  describe('queue', () => {
    it('keeps unknown views on Por atender and unknown filters off', () => {
      expect(normalizeView('todas')).toBe('todas')
      expect(normalizeView('x')).toBe('atender')
      expect(normalizeView(undefined)).toBe('atender')
      expect(normalizeBucket('promoter')).toBe('promoter')
      expect(normalizeBucket('nps')).toBe('')
      expect(normalizePeriod('90')).toBe(90)
      expect(normalizePeriod('7')).toBe(30)
      expect(viewLabel('seguimiento')).toBe('In progress')
      expect(periodLabel(365)).toBe('Last 12 months')
      expect(periodLabel(30)).toBe('Last 30 days')
    })

    it('uses the standard buckets: 9-10 happy, 7-8 neutral, 0-6 unhappy', () => {
      expect([0, 6, 7, 8, 9, 10].map(bucketOf)).toEqual([
        'detractor',
        'detractor',
        'passive',
        'passive',
        'promoter',
        'promoter',
      ])
      expect(bucketLabel('detractor')).toBe('Unhappy (0–6)')
      expect(bucketName('promoter')).toBe('Happy')
      expect(scoreLabel(0)).toBe('0 of 10')
    })

    it('shows the recommendation number with its sign, and a dash before any answer', () => {
      expect(recommendationText({ value: 33 })).toBe('+33')
      expect(recommendationText({ value: 0 })).toBe('0')
      expect(recommendationText({ value: -20 })).toBe('-20')
      expect(recommendationText({ value: null })).toBe('—')
      expect(recommendationText(null)).toBe('—')
    })

    it('names the follow-up state in shop words', () => {
      expect(followUpLabel(null)).toBe('Nobody yet')
      expect(followUpLabel('Open')).toBe('In progress')
      expect(followUpTheme('Completed')).toBe('green')
      expect(recordRoute('QA-FB-1')).toEqual({
        name: 'Encuesta',
        params: { name: 'QA-FB-1' },
      })
    })
  })

  describe('the survey switch', () => {
    it('sends the owner to the switch and everyone else to ask the owner', () => {
      expect(askNotice({ state: 'on' }, { setup: true })).toBeNull()
      expect(askNotice(null, {})).toBeNull()
      expect(
        askNotice({ state: 'off', reason: 'Apagada' }, { setup: true }),
      ).toEqual({ state: 'off', reason: 'Apagada', action: 'setup' })
      expect(askNotice({ state: 'no_template' }, { setup: true }).action).toBe(
        'setup',
      )
      expect(askNotice({ state: 'off' }, { setup: false }).action).toBe(
        'request',
      )
      expect(askNotice({ state: 'no_app' }, { setup: true }).action).toBe(
        'request',
      )
      expect(askNotice({ state: 'no_link' }, { setup: true }).action).toBe(
        'shop_page',
      )
    })
  })

  describe('record hand-offs', () => {
    const record = {
      name: 'QA-FB-00007',
      customer: 'Ana López',
      customer_name: 'Ana López',
      buyer_name: 'Ana',
      sale_doctype: 'Sales Invoice',
      sale: 'ACC-SINV-2026-00012',
    }

    it('opens the customer in Contactos with the way back to the answer', () => {
      const href = customerHref(record)
      const url = new URL(href, 'https://x')
      expect(url.pathname).toBe('/contactos/customer/Ana%20L%C3%B3pez')
      expect(url.searchParams.get('return_to')).toBe(
        '/crm/encuestas/QA-FB-00007',
      )
      expect(url.searchParams.get('return_label')).toBe('Encuestas')
      expect(customerHref({ name: 'QA-FB-1' })).toBeNull()
    })

    it('opens a Garantías case prefilled with the sale, and Garantías reads it', () => {
      const href = garantiaHref(record)
      const url = new URL(href, 'https://x')
      expect(url.pathname).toBe('/garantias')
      const query = Object.fromEntries(url.searchParams)
      expect(query.create).toBe('1')
      expect(createPrefill(query)).toEqual({
        against_doctype: 'Sales Invoice',
        against_name: 'ACC-SINV-2026-00012',
      })
      expect(safeReturn(query.return_to)).toBe('/crm/encuestas/QA-FB-00007')
      expect(garantiaHref({ name: 'QA-FB-1' })).toBeNull()
    })

    it('keeps router paths inside the SPA', () => {
      expect(inApp('/crm/garantias?create=1')).toBe('/garantias?create=1')
      expect(inApp('/taller/orders/1')).toBe('/taller/orders/1')
    })

    it('writes on WhatsApp only to a usable number, greeting by first name', () => {
      expect(whatsappHref('+52 669 123 4567', 'Hola')).toBe(
        'https://wa.me/526691234567?text=Hola',
      )
      expect(whatsappHref('123', 'Hola')).toBeNull()
      expect(whatsappHref(null, 'Hola')).toBeNull()
      expect(greeting(record)).toContain('Hi Ana,')
      expect(greeting({})).toMatch(/^Hi, thanks/)
    })
  })
})

// Atención a clientes in Conversaciones: «Por responder», the plain due chip,
// «Resolver» (+ «Siguiente») and the Encuestas side of «¿Cómo te atendimos?».
describe('atencion', () => {
  const here = dirname(fileURLToPath(import.meta.url))

  const REPLY_URL = 'doco_marketing.api.inbox.get_reply_queue'

  describe('the due chip, in plain words', () => {
    it('says how late, how soon or how long, and nothing when nobody waits', () => {
      expect(
        dueChip({ waiting_secs: 3300, sla_overdue: true, due_in_secs: -1500 }),
      ).toEqual({ tone: 'red', text: 'Overdue by 25 min' })
      expect(
        dueChip({ waiting_secs: 1080, sla_overdue: false, due_in_secs: 720 }),
      ).toEqual({ tone: 'amber', text: 'Due in 12 min' })
      expect(
        dueChip({ waiting_secs: 10800, sla_overdue: false, due_in_secs: null }),
      ).toEqual({ tone: 'gray', text: 'Waiting 3 h' })
      expect(dueChip({ waiting_secs: null, sla_overdue: false })).toBeNull()
      expect(dueChip(null)).toBeNull()
      expect([span(59), span(3600), span(90000), span(-1500)]).toEqual([
        '1 min',
        '1 h',
        '1 d',
        '25 min',
      ])
    })
  })

  describe('Por responder in the URL and the next conversation', () => {
    it('keeps ?tab=por-responder for Por responder only', () => {
      expect(tabFromQuery({ tab: 'por-responder' })).toBe(REPLY_TAB)
      expect(tabFromQuery({ tab: 'vencidos' })).toBeNull()
      expect(tabFromQuery({ tab: 'aprobar' })).toBe('aprobar')
      expect(urlWithTab('/crm/inbox', 'aprobar')).toBe('/crm/inbox?tab=aprobar')
      expect(urlWithTab('/crm/inbox?deal=D-1', REPLY_TAB)).toBe(
        '/crm/inbox?deal=D-1&tab=por-responder',
      )
      expect(urlWithTab('/crm/inbox?tab=por-responder&deal=D-1', 'all')).toBe(
        '/crm/inbox?deal=D-1',
      )
    })

    it('picks the next row owed an answer, never the one just resolved', () => {
      const rows = [
        { name: 'D-1', ref_doctype: 'CRM Deal' },
        { name: 'L-1', ref_doctype: 'CRM Lead' },
      ]
      expect(nextReplyRow(rows, 'CRM Deal', 'D-1').name).toBe('L-1')
      expect(nextReplyRow(rows, 'CRM Lead', 'L-1').name).toBe('D-1')
      expect(nextReplyRow([rows[0]], 'CRM Deal', 'D-1')).toBeNull()
      expect(nextReplyRow([], 'CRM Deal', 'D-1')).toBeNull()
    })

    it('names «Resolver» by what happens next', () => {
      expect(headerResolveLabel('queue')).toBe('Resolve and next')
      expect(headerResolveLabel(null)).toBe('Resolve')
      expect(resolveLabel({ ask: true, next: 'queue' })).toBe(
        'Resolve and next',
      )
      expect(resolveLabel({ ask: false, next: 'queue' })).toBe(
        'Resolve without asking and next',
      )
      expect(resolveLabel({ ask: true, next: 'return' })).toBe(
        'Resolve and go back',
      )
      expect(resolveLabel({ ask: false })).toBe('Resolve without asking')
    })

    it('sends a guard action to its screen with the way back', () => {
      expect(
        guardRoute(
          '/contactos?create=1',
          '/crm/inbox?deal=D-1&doctype=CRM+Deal',
          'Conversaciones',
        ),
      ).toBe(
        '/contactos?create=1&return_to=%2Fcrm%2Finbox%3Fdeal%3DD-1%26doctype%3DCRM%2BDeal&return_label=Conversaciones',
      )
      expect(guardRoute('https://evil.test/x', '/crm/inbox')).toBeNull()
      expect(guardRoute(undefined, '/crm/inbox')).toBeNull()
    })

    it('goes back inside the SPA by the router, elsewhere by a page load', () => {
      const router = { push: vi.fn() }
      expect(goToReturn(router, '/crm/encuestas/QF-1')).toBe(true)
      expect(router.push).toHaveBeenCalledWith('/encuestas/QF-1')
      const assign = vi.fn()
      const original = window.location
      Object.defineProperty(window, 'location', {
        configurable: true,
        value: { ...original, assign },
      })
      try {
        goToReturn(router, '/taller/orders/RO-1')
        expect(assign).toHaveBeenCalledWith('/taller/orders/RO-1')
      } finally {
        Object.defineProperty(window, 'location', {
          configurable: true,
          value: original,
        })
      }
      expect(goToReturn(router, null)).toBe(false)
    })
  })

  describe('«Registrar cliente» comes back to «Resolver»', () => {
    it('returns to the conversation with the sheet open again', () => {
      const back = resolveReturn(
        'https://x.test/crm/inbox?tab=por-responder&deal=OLD',
        'CRM Lead',
        'CRM-LEAD-1',
      )
      expect(back).toBe(
        '/crm/inbox?tab=por-responder&deal=CRM-LEAD-1&doctype=CRM+Lead&resolve=1',
      )
      const to = guardRoute(
        '/contactos?create=1&party=customer&first_name=Mar%C3%ADa&phone=5216691000103',
        back,
        'Conversaciones',
      )
      const query = new URL(to, 'https://x.test').searchParams
      expect(query.get('return_to')).toBe(back)
      expect(query.get('first_name')).toBe('María')
    })

    it('fills Contactos «Nuevo contacto» with the name, the number and the role', () => {
      expect(
        identityPrefill({
          create: '1',
          first_name: ' María ',
          last_name: 'López',
          phone: '5216691000103',
          party: 'customer',
        }),
      ).toMatchObject({
        source: 'contact',
        fields: { first_name: 'María', last_name: 'López' },
        phones: [
          {
            phone: '5216691000103',
            is_primary_mobile_no: 1,
            is_primary_phone: 1,
          },
        ],
        party_source: 'customer',
        party_fields: {
          customer_name: 'María López',
          customer_type: 'Individual',
        },
      })
      const bare = identityPrefill({
        create: '1',
        party: 'admin',
        phone: ['x'],
      })
      expect(bare).toMatchObject({ fields: {}, phones: [], party_source: '' })
      expect(bare.draft_key).toBe('')
    })

    it('Contactos and the conversation header are wired to it', () => {
      const src = (file) =>
        readFileSync(resolve(here, '../../src', file), 'utf8')
      const contactos = src('pages/Contactos.vue')
      expect(contactos).toContain(':defaults="createDefaults"')
      expect(contactos).toContain('goToReturn(router, returnTo.value)')
      expect(src('components/Inbox/ConversationLegacyWorkspace.vue')).toContain(
        'resolve: route.query[RESOLVE_PARAM]',
      )
      expect(src('components/doco/inbox/DealHeader.vue')).toContain(
        'resolveRequested(activeDealDoctype.value, activeDeal.value)',
      )
    })

    it('drops the reopen flag from the address once it is taken', () => {
      expect(
        withoutParam(
          'https://x.test/crm/inbox?tab=por-responder&deal=L-1&resolve=1#c',
          'resolve',
        ),
      ).toBe('/crm/inbox?tab=por-responder&deal=L-1#c')
    })
  })

  describe('Resolver through the inbox composable', () => {
    let inbox, frappe

    beforeEach(async () => {
      vi.resetModules()
      vi.useFakeTimers()
      localStorage.clear()
      inbox = await import('@/composables/inbox')
      frappe = await import('frappe-ui')
      frappe.__callState.calls.length = 0
      frappe.__callState.behavior = async () => ({})
      for (const fn of Object.values(frappe.toast)) fn.mockClear()
    })
    afterEach(() => vi.useRealTimers())

    const QUEUE_URL = 'doco_marketing.api.inbox.get_conversation_queue'
    const SNOOZED_URL = 'doco_marketing.api.inbox.get_snoozed_count'
    const names = (rows) => rows.map((r) => r.name)
    const sent = (end) =>
      frappe.__callState.calls.filter(([m]) => m.endsWith(end))
    // A write the test answers by hand: behavior keeps its resolver.
    function held(end, other = async () => ({})) {
      const box = { answer: null }
      frappe.__callState.behavior = (method, args) =>
        method.endsWith(end)
          ? new Promise((resolve) => (box.answer = resolve))
          : other(method, args)
      return box
    }
    function waiting(rows) {
      const reply = frappe.__resources[REPLY_URL]
      reply.data = {
        count: rows.length,
        overdue: rows.filter((r) => r.sla_overdue).length,
        mine: rows.filter((r) => r.mine_to_reply).length,
        conversations: rows,
      }
      return reply
    }

    it('resolves with the question and one request id, and reads nothing after', async () => {
      frappe.__callState.behavior = async (method) =>
        method.endsWith('.resolve')
          ? { ok: true, asked: true, review: 'WSR-1' }
          : {}
      const out = await inbox.resolveConversation('CRM Deal', 'D-1', {
        ask: true,
        requestId: 'req-12345678',
      })
      expect(out.asked).toBe(true)
      const [method, args] = frappe.__callState.calls.find(([m]) =>
        m.endsWith('.resolve'),
      )
      expect(method).toBe('doco_marketing.api.inbox.resolve')
      expect(args).toEqual({
        reference_doctype: 'CRM Deal',
        reference_name: 'D-1',
        ask: 1,
        request_id: 'req-12345678',
      })
      await vi.advanceTimersByTimeAsync(2000)
      expect(frappe.__resources[REPLY_URL].submit).not.toHaveBeenCalled()
      expect(frappe.__resources[QUEUE_URL].submit).not.toHaveBeenCalled()
    })

    it('«Resolver y siguiente» opens the next conversation before the server answers, and the answer carries the counts', async () => {
      const reply = waiting([
        {
          name: 'D-1',
          ref_doctype: 'CRM Deal',
          sla_overdue: true,
          mine_to_reply: true,
        },
        { name: 'L-9', ref_doctype: 'CRM Lead' },
        { name: 'D-3', ref_doctype: 'CRM Deal' },
      ])
      inbox.selectDeal('D-1', 'CRM Deal', { fromReplyQueue: true })
      const write = held('.resolve')
      const done = inbox.resolveConversation('CRM Deal', 'D-1', {
        ask: false,
        requestId: 'req-a1b2c3d4',
        seen: '2026-12-19 09:00:00.000001',
        announce: true,
      })
      // the tap: out of «Por responder» and its counts, the next one open
      expect(names(reply.data.conversations)).toEqual(['L-9', 'D-3'])
      expect(reply.data).toMatchObject({ count: 2, overdue: 0, mine: 0 })
      expect(frappe.toast.success).toHaveBeenCalledWith(
        'Conversation resolved.',
      )
      expect(inbox.openNextToAnswer('CRM Deal', 'D-1').name).toBe('L-9')
      expect(inbox.activeDeal.value).toBe('L-9')
      expect(inbox.fromReplyQueue.value).toBe(true)
      await vi.waitFor(() => expect(write.answer).toBeTypeOf('function'))
      expect(sent('.resolve')[0][1]).toMatchObject({
        ask: 0,
        request_id: 'req-a1b2c3d4',
        seen: '2026-12-19 09:00:00.000001',
      })
      write.answer({
        ok: true,
        cleared: true,
        asked: false,
        reply_queue: { count: 7, overdue: 2, mine: 1 },
      })
      await done
      expect(reply.data).toMatchObject({ count: 7, overdue: 2, mine: 1 })
      expect(names(reply.data.conversations)).toEqual(['L-9', 'D-3'])
      await vi.advanceTimersByTimeAsync(2000)
      expect(reply.submit).not.toHaveBeenCalled()
      expect(sent('get_reply_queue')).toHaveLength(0)
      expect(sent('get_queue_counts')).toHaveLength(0)
      expect(frappe.__resources[QUEUE_URL].submit).not.toHaveBeenCalled()
    })

    it('a refused resolve puts the conversation back in its place with who wrote and «Ver el mensaje nuevo», which reopens it', async () => {
      window.history.replaceState({}, '', '/crm/inbox?tab=por-responder')
      const reply = waiting([
        { name: 'D-1', ref_doctype: 'CRM Deal', contact_name: 'María López' },
        { name: 'L-9', ref_doctype: 'CRM Lead', contact_name: 'Juan Pérez' },
      ])
      frappe.__callState.behavior = async (method) =>
        method.endsWith('.resolve')
          ? {
              ok: false,
              cleared: false,
              asked: false,
              notice: {
                code: 'new_message',
                message: 'El cliente volvió a escribir mientras resolvías.',
                actions: [
                  {
                    label: 'Ver el mensaje nuevo',
                    kind: 'call',
                    target: 'show_message',
                  },
                ],
              },
              seen: '2026-12-19 09:01:00.000001',
            }
          : {}
      inbox.selectDeal('D-1', 'CRM Deal', { fromReplyQueue: true })
      const done = inbox.resolveConversation('CRM Deal', 'D-1', {
        ask: true,
        requestId: 'req-r1r2r3r4',
        seen: '2026-12-19 09:00:00.000001',
        announce: true,
      })
      inbox.openNextToAnswer('CRM Deal', 'D-1')
      expect(inbox.activeDeal.value).toBe('L-9')
      await done
      expect(names(reply.data.conversations)).toEqual(['D-1', 'L-9'])
      expect(reply.data.count).toBe(2)
      // the worker is on Juan's conversation: the toast names María
      const [message, options] = frappe.toast.error.mock.calls.at(-1)
      expect(message).toBe('María López wrote again.')
      expect(options.id).toBe('toast-1')
      expect(options.action.label).toBe('Ver el mensaje nuevo')
      const thread =
        frappe.__resources['doco_marketing.api.inbox.get_communications']
      thread.submit.mockClear()
      options.action.onClick()
      expect(inbox.activeDeal.value).toBe('D-1')
      expect(inbox.activeTab.value).toBe('conversation')
      expect(inbox.mobileView.value).toBe('thread')
      // still walking «Por responder», with one read of the thread
      expect(inbox.fromReplyQueue.value).toBe(true)
      expect(thread.submit).toHaveBeenCalledTimes(1)
    })

    it('a refusal names the number as the header prints it when the customer has no name, and keeps a conversation opened from the list out of the walk', async () => {
      waiting([
        { name: 'L-4', ref_doctype: 'CRM Lead', mobile_no: '5216691000103' },
      ])
      frappe.__callState.behavior = async (method) =>
        method.endsWith('.resolve')
          ? { ok: false, cleared: false, notice: { code: 'new_message' } }
          : {}
      inbox.selectDeal('L-4', 'CRM Lead')
      await inbox.resolveConversation('CRM Lead', 'L-4', { announce: true })
      const [message, options] = frappe.toast.error.mock.calls.at(-1)
      expect(message).toBe('+52 669 100 0103 wrote again.')
      expect(options.action.label).toBe('See the new message')
      options.action.onClick()
      expect(inbox.fromReplyQueue.value).toBe(false)

      // nobody to name: the sentence without one
      frappe.__resources[REPLY_URL].data = { count: 0, conversations: [] }
      await inbox.resolveConversation('CRM Deal', 'D-404', { announce: true })
      expect(frappe.toast.error.mock.calls.at(-1)[0]).toBe(
        'The customer wrote again.',
      )
    })

    it('a lost answer goes again with the same request id, and the conversation stays out', async () => {
      const reply = waiting([
        { name: 'D-1', ref_doctype: 'CRM Deal' },
        { name: 'L-9', ref_doctype: 'CRM Lead' },
      ])
      let tries = 0
      frappe.__callState.behavior = async (method) => {
        if (!method.endsWith('.resolve')) return {}
        if (++tries === 1) throw new TypeError('Failed to fetch')
        return { ok: true, cleared: true, replayed: true }
      }
      const done = inbox.resolveConversation('CRM Deal', 'D-1', {
        requestId: 'req-l1l2l3l4',
      })
      await vi.advanceTimersByTimeAsync(1600)
      await done
      const ids = sent('.resolve').map(([, args]) => args.request_id)
      expect(ids).toEqual(['req-l1l2l3l4', 'req-l1l2l3l4'])
      expect(names(reply.data.conversations)).toEqual(['L-9'])
      expect(frappe.toast.error).not.toHaveBeenCalled()
    })

    it('an answer lost three times: one read of «Por responder» says it went in, and the row stays out', async () => {
      const reply = waiting([
        { name: 'D-1', ref_doctype: 'CRM Deal' },
        { name: 'L-9', ref_doctype: 'CRM Lead' },
      ])
      frappe.__callState.behavior = async (method) => {
        if (method.endsWith('.resolve')) throw new TypeError('Failed to fetch')
        if (method.endsWith('get_reply_queue'))
          return {
            count: 1,
            overdue: 0,
            mine: 0,
            conversations: [{ name: 'L-9', ref_doctype: 'CRM Lead' }],
          }
        return {}
      }
      const done = inbox.resolveConversation('CRM Deal', 'D-1', {
        requestId: 'req-z1z2z3z4',
      })
      await vi.advanceTimersByTimeAsync(6000)
      const out = await done
      expect(out).toMatchObject({ ok: true, replayed: true })
      expect(sent('.resolve')).toHaveLength(3)
      expect(sent('get_reply_queue')).toHaveLength(1)
      expect(names(reply.data.conversations)).toEqual(['L-9'])
      expect(frappe.toast.error).not.toHaveBeenCalled()
    })

    it('a preview kept from before a guard screen is read again once forgotten', async () => {
      frappe.__callState.behavior = async (method) =>
        method.endsWith('resolve_preview')
          ? { ask: false, seen: 's-' + sent('resolve_preview').length }
          : {}
      inbox.prefetchResolvePreview('CRM Lead', 'L-1')
      await vi.waitFor(() =>
        expect(inbox.keptPreview('CRM Lead', 'L-1')?.seen).toBe('s-1'),
      )
      await inbox.readResolvePreview('CRM Lead', 'L-1')
      expect(sent('resolve_preview')).toHaveLength(1)
      // «Configurar»: the sheet forgets it before it leaves
      inbox.forgetResolvePreview('CRM Lead', 'L-1')
      expect(inbox.keptPreview('CRM Lead', 'L-1')).toBeNull()
      const again = await inbox.readResolvePreview('CRM Lead', 'L-1')
      expect(again.seen).toBe('s-2')
      expect(sent('resolve_preview')).toHaveLength(2)
    })

    it('a read of «Por responder» that started before the resolve ended keeps it off', async () => {
      const reply = waiting([
        { name: 'D-1', ref_doctype: 'CRM Deal' },
        { name: 'L-9', ref_doctype: 'CRM Lead' },
      ])
      const write = held('.resolve', async (method) =>
        method.endsWith('get_queue_counts')
          ? {
              channel_counts: { all: 2 },
              reply_queue: {
                count: 2,
                overdue: 0,
                mine: 0,
                conversations: [
                  { name: 'D-1', ref_doctype: 'CRM Deal' },
                  { name: 'L-9', ref_doctype: 'CRM Lead' },
                ],
              },
            }
          : {},
      )
      const done = inbox.resolveConversation('CRM Deal', 'D-1', {})
      await inbox.reloadCounts()
      expect(names(reply.data.conversations)).toEqual(['L-9'])
      expect(reply.data.count).toBe(1)
      await vi.waitFor(() => expect(write.answer).toBeTypeOf('function'))
      write.answer({ ok: true, cleared: true })
      await done
      expect(names(reply.data.conversations)).toEqual(['L-9'])
    })

    it('a message in the open conversation reads its preview again', async () => {
      frappe.__callState.behavior = async (method) =>
        method.endsWith('resolve_preview')
          ? {
              ask: false,
              notice: null,
              seen: 's-' + sent('resolve_preview').length,
            }
          : {}
      inbox.selectDeal('D-5', 'CRM Deal')
      inbox.prefetchResolvePreview('CRM Deal', 'D-5')
      await vi.waitFor(() =>
        expect(inbox.keptPreview('CRM Deal', 'D-5')?.seen).toBe('s-1'),
      )
      await inbox.readResolvePreview('CRM Deal', 'D-5')
      expect(sent('resolve_preview')).toHaveLength(1)
      inbox.onThreadUpdate({ deal: 'D-5' })
      await vi.waitFor(() =>
        expect(inbox.keptPreview('CRM Deal', 'D-5')?.seen).toBe('s-2'),
      )
    })

    it('sends back the newest message the sheet judged, so a newer one refuses', async () => {
      frappe.__callState.behavior = async () => ({ ok: false, cleared: false })
      const out = await inbox.resolveConversation('CRM Lead', 'L-1', {
        ask: false,
        requestId: 'req-87654321',
        seen: '2026-10-13 10:50:00.123456',
      })
      expect(out.ok).toBe(false)
      const [, args] = frappe.__callState.calls.find(([m]) =>
        m.endsWith('.resolve'),
      )
      expect(args.seen).toBe('2026-10-13 10:50:00.123456')
      expect(args.ask).toBe(0)
    })

    it('«Resolver sin preguntar» on the chip asks nothing and puts the chip back if refused', async () => {
      const queue =
        frappe.__resources['doco_marketing.api.inbox.get_conversation_queue']
      queue.data = [
        {
          name: 'D-2',
          deal: 'D-2',
          ref_doctype: 'CRM Deal',
          unread: true,
          waiting_secs: 900,
        },
      ]
      await inbox.reloadQueue()
      frappe.__callState.behavior = async () => {
        throw Object.assign(new Error('Not permitted'), { status: 403 })
      }
      await inbox.clearResponder('CRM Deal', 'D-2')
      const [, args] = frappe.__callState.calls.find(([m]) =>
        m.endsWith('.resolve'),
      )
      expect(args.ask).toBe(0)
      expect(inbox.queueRows.value[0].waiting_secs).toBe(900)
      expect(frappe.toast.error).toHaveBeenCalled()
    })

    it('«Siguiente» opens the next conversation owed an answer on its conversation tab', async () => {
      const reply = frappe.__resources[REPLY_URL]
      reply.data = {
        count: 2,
        overdue: 1,
        mine: 1,
        conversations: [
          { name: 'D-1', ref_doctype: 'CRM Deal' },
          { name: 'L-9', ref_doctype: 'CRM Lead' },
        ],
      }
      inbox.selectDeal('D-1', 'CRM Deal', { fromReplyQueue: true })
      expect(inbox.activeTab.value).toBe('conversation')
      const next = inbox.openNextToAnswer('CRM Deal', 'D-1')
      expect(next.name).toBe('L-9')
      expect(inbox.activeDeal.value).toBe('L-9')
      expect(inbox.activeDealDoctype.value).toBe('CRM Lead')
      expect(inbox.fromReplyQueue.value).toBe(true)

      reply.data = {
        count: 0,
        overdue: 0,
        mine: 0,
        conversations: [{ name: 'L-9', ref_doctype: 'CRM Lead' }],
      }
      expect(inbox.openNextToAnswer('CRM Lead', 'L-9')).toBeNull()
      expect(inbox.inboxTab.value).toBe(REPLY_TAB)
      expect(inbox.activeDeal.value).toBeNull()
      expect(inbox.mobileView.value).toBe('list')
    })

    it('remembers the queue walk, so a hand-off (Contactos) comes back to «Resolver y siguiente»', async () => {
      const { nextTick } = await import('vue')
      inbox.selectDeal('D-7', 'CRM Deal', { fromReplyQueue: true })
      await nextTick()
      const saved = JSON.parse(sessionStorage.getItem('doco_inbox_state'))
      expect(saved).toMatchObject({
        deal: 'D-7',
        doctype: 'CRM Deal',
        tab: 'conversation',
        fromReplyQueue: true,
      })
      inbox.selectDeal('D-8', 'CRM Deal')
      await nextTick()
      expect(
        JSON.parse(sessionStorage.getItem('doco_inbox_state')).fromReplyQueue,
      ).toBe(false)
    })

    it('back with ?resolve=1, «Resolver» stays asked for until its sheet closes', async () => {
      inbox.selectDeal('L-1', 'CRM Lead', {
        fromReplyQueue: true,
        resolve: true,
      })
      expect(inbox.resolveRequested('CRM Lead', 'L-1')).toBe(true)
      expect(inbox.resolveRequested('CRM Deal', 'L-1')).toBe(false)
      // the same conversation chosen again (a header rebuilt, a deep link) keeps it
      inbox.selectDeal('L-1', 'CRM Lead', { fromReplyQueue: true })
      expect(inbox.resolveRequested('CRM Lead', 'L-1')).toBe(true)
      // another conversation drops it: it never opens somewhere else later
      inbox.selectDeal('D-2', 'CRM Deal')
      expect(inbox.resolveRequest.value).toBeNull()
    })

    it('«Míos» narrows Por responder on the server', async () => {
      await inbox.setReplyMine(true)
      expect(frappe.__resources[REPLY_URL].lastParams).toMatchObject({
        mine: 1,
      })
      await inbox.setReplyMine(false)
      expect(frappe.__resources[REPLY_URL].lastParams).toMatchObject({
        mine: 0,
      })
    })

    it('counts overdue conversations, not every one owed, as unattended', () => {
      frappe.__resources[REPLY_URL].data = { count: 5, overdue: 2, mine: 1 }
      expect(inbox.unattendedTotal.value).toBe(2)
    })
  })

  describe('Posponer and Reactivar through the inbox composable', () => {
    let inbox, frappe
    const QUEUE_URL = 'doco_marketing.api.inbox.get_conversation_queue'
    const SNOOZED_URL = 'doco_marketing.api.inbox.get_snoozed_count'
    const names = (rows) => rows.map((r) => r.name)
    const sent = (end) =>
      frappe.__callState.calls.filter(([m]) => m.endsWith(end))

    beforeEach(async () => {
      vi.resetModules()
      vi.useFakeTimers()
      localStorage.clear()
      inbox = await import('@/composables/inbox')
      frappe = await import('frappe-ui')
      frappe.__callState.calls.length = 0
      frappe.__callState.behavior = async () => ({})
      for (const fn of Object.values(frappe.toast)) fn.mockClear()
      frappe.__resources[QUEUE_URL].data = [
        { name: 'D-2', deal: 'D-2', ref_doctype: 'CRM Deal' },
        { name: 'D-3', deal: 'D-3', ref_doctype: 'CRM Deal' },
      ]
      await inbox.reloadQueue()
      frappe.__resources[QUEUE_URL].submit.mockClear()
      frappe.__resources[SNOOZED_URL].data = 4
    })
    afterEach(() => vi.useRealTimers())

    it('«Posponer» takes the row out at once with «Deshacer», counts it, and skips its own echo', async () => {
      const box = { answer: null }
      frappe.__callState.behavior = (method) =>
        method.endsWith('.snooze_conversation')
          ? new Promise((resolve) => (box.answer = resolve))
          : Promise.resolve({})
      const snoozed = frappe.__resources[SNOOZED_URL]
      const until = new Date(Date.now() + 3600e3)
      const done = inbox.snoozeConversation('CRM Deal', 'D-2', until)
      expect(names(inbox.queueRows.value)).toEqual(['D-3'])
      expect(snoozed.data).toBe(5)
      expect(inbox.isSnoozedNow('CRM Deal', 'D-2')).toBe(true)
      const [text, options] = frappe.toast.success.mock.calls.at(-1)
      expect(text).toBe(`Snoozed until ${inbox.snoozeUntilLabel(until)}`)
      // the date wraps whole in a narrow toast
      expect(inbox.snoozeUntilLabel(until)).not.toContain(' ')
      expect(options.action.label).toBe('Undo')
      await vi.waitFor(() => expect(box.answer).toBeTypeOf('function'))
      const [, args] = sent('.snooze_conversation')[0]
      expect(args).toMatchObject({
        doctype: 'CRM Deal',
        name: 'D-2',
        until_epoch: until.getTime(),
      })
      expect(args.request_id).toBeTruthy()
      box.answer({ ok: true, until: '2026-12-19 11:00:00', snoozed: 9 })
      await done
      expect(snoozed.data).toBe(9)
      // its own echo reads nothing; a teammate's does
      inbox.onThreadUpdate({ deal: 'D-2', request_id: args.request_id })
      await vi.advanceTimersByTimeAsync(1000)
      expect(snoozed.fetch).not.toHaveBeenCalled()
      expect(frappe.__resources[QUEUE_URL].submit).not.toHaveBeenCalled()
      inbox.onThreadUpdate({ deal: 'D-2' })
      expect(snoozed.fetch).toHaveBeenCalled()

      // «Deshacer»: back in its place at once, then the reactivation is sent; the row
      // coming back is the answer, no second toast
      frappe.__callState.behavior = async () => ({ ok: true, snoozed: 8 })
      frappe.toast.success.mockClear()
      await options.action.onClick()
      expect(names(inbox.queueRows.value)).toEqual(['D-2', 'D-3'])
      expect(sent('.unsnooze_conversation')).toHaveLength(1)
      expect(snoozed.data).toBe(8)
      expect(frappe.toast.success).not.toHaveBeenCalled()
    })

    it('a refused snooze brings the row back with the reason', async () => {
      frappe.__callState.behavior = async (method) => {
        if (method.endsWith('.snooze_conversation'))
          throw Object.assign(new Error('ValidationError'), {
            status: 417,
            messages: ['La fecha debe ser en el futuro'],
          })
        return {}
      }
      await inbox.snoozeConversation(
        'CRM Deal',
        'D-2',
        new Date(Date.now() + 3600e3),
      )
      expect(names(inbox.queueRows.value)).toEqual(['D-2', 'D-3'])
      expect(frappe.__resources[SNOOZED_URL].data).toBe(4)
      expect(inbox.isSnoozedNow('CRM Deal', 'D-2')).toBe(false)
      const [message, options] = frappe.toast.error.mock.calls.at(-1)
      expect(message).toBe('La fecha debe ser en el futuro')
      expect(options.action).toBeUndefined()
      expect(sent('.snooze_conversation')).toHaveLength(1)
    })

    it('«Reactivar ahora» in «Pospuestas» takes the row out and counts one less; the next list read shows it again', async () => {
      inbox.inboxTab.value = 'snoozed'
      frappe.__callState.behavior = async () => ({ ok: true, snoozed: 3 })
      const soon = new Date(Date.now() + 3600e3).toISOString()
      inbox.queueRows.value[0].snoozed_until = soon
      const done = inbox.unsnoozeConversation('CRM Deal', 'D-2')
      expect(names(inbox.queueRows.value)).toEqual(['D-3'])
      expect(frappe.__resources[SNOOZED_URL].data).toBe(3)
      await done
      expect(sent('.unsnooze_conversation')[0][1].request_id).toBeTruthy()
      const [text] = frappe.toast.success.mock.calls.at(-1)
      expect(text).toBe('Conversation reactivated')
      // back in «Chats», a read that starts after the write lists it
      inbox.inboxTab.value = 'chats'
      await inbox.reloadQueue()
      expect(names(inbox.queueRows.value)).toEqual(['D-2', 'D-3'])
    })

    it('«Deshacer» on «Conversación reactivada» snoozes it again until the date it had', async () => {
      inbox.inboxTab.value = 'snoozed'
      frappe.__callState.behavior = async (method) =>
        method.endsWith('.unsnooze_conversation')
          ? { ok: true, snoozed: 3 }
          : { ok: true, snoozed: 4 }
      const until = new Date(Date.now() + 3600e3)
      until.setMilliseconds(0)
      inbox.queueRows.value[0].snoozed_until = until.toISOString()
      await inbox.unsnoozeConversation('CRM Deal', 'D-2')
      const [, options] = frappe.toast.success.mock.calls.at(-1)
      expect(options.action.label).toBe('Undo')
      frappe.toast.success.mockClear()
      await options.action.onClick()
      expect(names(inbox.queueRows.value)).toEqual(['D-2', 'D-3'])
      expect(inbox.isSnoozedNow('CRM Deal', 'D-2')).toBe(true)
      expect(frappe.__resources[SNOOZED_URL].data).toBe(4)
      const [, args] = sent('.snooze_conversation')[0]
      expect(args.until_epoch).toBe(until.getTime())
      // the row coming back is the answer
      expect(frappe.toast.success).not.toHaveBeenCalled()
    })

    it('«Reactivar ahora» offers no «Deshacer» when the date it had is past', async () => {
      inbox.queueRows.value[0].snoozed_until = new Date(
        Date.now() - 60e3,
      ).toISOString()
      frappe.__callState.behavior = async () => ({ ok: true, snoozed: 4 })
      await inbox.unsnoozeConversation('CRM Deal', 'D-2')
      expect(frappe.toast.success.mock.calls.at(-1)).toEqual([
        'Conversation reactivated',
        undefined,
      ])
    })
  })

  describe('Encuestas: «¿Cómo te atendimos?» next to the recommendation', () => {
    it('a recommendation card opens its 0–10 group on the after-sale question only', () => {
      expect(cardQuery('detractor')).toEqual({
        view: 'todas',
        bucket: 'detractor',
        kind: 'sale',
      })
      expect(cardQuery('nope').bucket).toBe('')
      const page = readFileSync(
        resolve(here, '../../src/pages/Encuestas.vue'),
        'utf8',
      )
      expect(page).toContain('@click="update(cardQuery(b.value))"')
      expect(page).toContain(':options="answerOptions(kind)"')
    })

    it('the answer filter names the groups of the question picked', () => {
      const labels = (kind) => answerOptions(kind).map((o) => o.label)
      expect(labels('sale')).toEqual([
        'Every answer',
        'Unhappy (0–6)',
        'Neutral (7–8)',
        'Happy (9–10)',
      ])
      expect(labels('service')).toEqual([
        'Every answer',
        'Unhappy (1–2)',
        'Neutral (3)',
        'Happy (4–5)',
      ])
      expect(labels('')).toEqual([
        'Every answer',
        'Unhappy',
        'Neutral',
        'Happy',
      ])
      expect(answerOptions('').map((o) => o.value)).toEqual([
        '',
        'detractor',
        'passive',
        'promoter',
      ])
    })

    it('reads a service answer as «2 of 5» in its own groups', () => {
      expect(scoreLabel(2, 5)).toBe('2 of 5')
      expect(scoreLabel(7)).toBe('7 of 10')
      expect(bucketLabel('detractor', 'service')).toBe('Unhappy (1–2)')
      expect(bucketLabel('detractor')).toBe('Unhappy (0–6)')
      expect(kindLabel('service')).toBe('Service')
      expect([normalizeKind('service'), normalizeKind('x')]).toEqual([
        'service',
        '',
      ])
      expect(satisfactionText({ satisfaction: { value: 40 } })).toBe('40 %')
      expect(satisfactionText({ satisfaction: { value: null } })).toBe('—')
    })

    it('opens the resolved conversation with the way back to the answer', () => {
      expect(
        conversationHref({
          name: 'QA-FB-0001',
          conversation_link: { doctype: 'CRM Deal', name: 'CRM-DEAL-1' },
        }),
      ).toBe(
        '/inbox?deal=CRM-DEAL-1&doctype=CRM+Deal&return_to=%2Fcrm%2Fencuestas%2FQA-FB-0001&return_label=Encuestas',
      )
      expect(conversationHref({ name: 'QA-FB-0001' })).toBeNull()
    })

    it('sends the owner to the switch and everyone else to ask the owner', () => {
      expect(serviceAskNotice({ state: 'on' })).toBeNull()
      expect(
        serviceAskNotice({ state: 'no_template', reason: 'x' }, { setup: true })
          .action,
      ).toBe('setup')
      expect(
        serviceAskNotice({ state: 'off', reason: 'x' }, { setup: false })
          .action,
      ).toBe('request')
    })
  })

  describe('every new word has its es-MX entry', () => {
    const po = readFileSync(resolve(here, '../../../crm/locale/es.po'), 'utf8')
    const catalog = new Map()
    for (const m of po.matchAll(
      /^(?:msgctxt "((?:[^"\\]|\\.)*)"\n)?msgid "((?:[^"\\]|\\.)*)"\nmsgstr "((?:[^"\\]|\\.)*)"/gm,
    ))
      catalog.set(`${m[1] || ''}\u0004${m[2]}`, m[3])
    const strings = (file, pattern) =>
      [
        ...readFileSync(resolve(here, '../../src', file), 'utf8').matchAll(
          pattern,
        ),
      ].map((m) => m[2])

    it('covers the resolve sheet and the due chip words', () => {
      const found = [
        ...strings(
          'components/doco/inbox/ResolveSheet.vue',
          /__\(\s*(['"])((?:(?!\1).)+)\1/gs,
        ),
        ...strings('utils/atencion.js', /tr\(\s*(['"])((?:(?!\1).)+)\1/gs),
      ]
      expect(found.length).toBeGreaterThan(12)
      for (const text of found)
        expect(catalog.get(`\u0004${text}`), text).toBeTruthy()
    })

    it('covers the queue tab, the chip and the setup dialog', () => {
      for (const text of [
        'To answer',
        'Mine',
        'Most overdue first',
        'Nobody is waiting for your answer.',
        'Resolve without asking',
        'Ask how we did after resolving a conversation',
        'Set up the template',
        'Satisfaction',
        'Each number gets at most one question every {0} days, counting «How did we do?» too.',
      ])
        expect(catalog.get(`\u0004${text}`), text).toBeTruthy()
      for (const text of ['Service', 'Purchase', '{0} of 5', 'Unhappy (1–2)'])
        expect(catalog.get(`Encuestas\u0004${text}`), text).toBeTruthy()
    })
  })
})
