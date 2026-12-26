import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import {
  ACTIONS,
  addDays,
  agingLabel,
  agingTone,
  approxMoney,
  AUTO_ACTION_LABELS,
  AUTO_MISSING,
  autoChip,
  autoConversationRoute,
  autoLine,
  bulkSummary,
  customerHref,
  followupChip,
  followupPresets,
  foreignNote,
  formatDay as formatDay2,
  invoiceAction,
  isForeign,
  keyAction,
  listHref,
  listMemoryKey,
  money,
  moneyWithBase,
  moveFocus,
  nextCustomer,
  normalizeAging,
  normalizeSegment,
  owedSplit,
  ownerRequest,
  parsePaymentDone,
  paymentProblem,
  promiseChip,
  QUEUE_KEYS,
  queueQuery,
  queueShortcuts,
  queueState,
  rangeKeys,
  RECORD_KEYS,
  recordShortcuts,
  reminderChip,
  secondaryActions,
  SEGMENTS,
  setupProblem,
  statTotals,
  withDueSoon,
} from '@/composables/useCobranza'
import { splitOf } from '@/utils/reparto'
import { formatDay } from '@/utils/contactos'
import { posCollectHref } from '@/utils/posHandoff'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { KEYMAP, RESERVED_COMBOS } from '@/vendor/muelle-shell/contracts'
import { createApp, h, nextTick, reactive } from 'vue'
import Cobranza from '@/pages/Cobranza.vue'
import CobranzaCliente from '@/pages/CobranzaCliente.vue'
import { useCobranzaUndo } from '@/composables/useCobranzaActions'
import { pageShortcuts } from '@/composables/shellKeyboard'
import { useStubs } from './helpers/mockSwitch.js'

const state = vi.hoisted(() => ({
  api: vi.fn(),
  route: null,
  router: {
    push: vi.fn(),
    replace: vi.fn(),
    back: vi.fn(),
    beforeEach: vi.fn(),
  },
}))

vi.mock('vue-router', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      cobranzaMoney: async () => {
        const { reactive } = await import('vue')
        state.route = reactive({
          name: 'Cobranza',
          params: {},
          query: {},
          fullPath: '/cobranza',
        })
        return { useRoute: () => state.route, useRouter: () => state.router }
      },
      cobranzaPage: async () => {
        const { reactive } = await import('vue')
        state2.route = reactive({
          name: 'Cobranza',
          params: {},
          query: {},
          fullPath: '/cobranza',
        })
        state2.router = {
          push: vi.fn(),
          replace: vi.fn(({ query }) => {
            state2.route.query = { ...query }
          }),
          back: vi.fn(),
          beforeEach: vi.fn(),
        }
        return { useRoute: () => state2.route, useRouter: () => state2.router }
      },
    },
    importOriginal,
  ),
)

vi.mock('frappe-ui', async () => {
  const base = await (
    await import('./helpers/frappeUi.js')
  ).frappeUi([
    'Badge',
    'Button',
    'Dialog',
    'FormControl',
    'call',
    'createResource',
    'toast',
  ])
  return (await import('./helpers/mockSwitch.js')).switchable(
    {
      cobranzaMoney: async () => {
        const { h } = await import('vue')
        const labelled = (tag) => ({
          props: ['label', 'theme', 'variant', 'loading', 'disabled'],
          setup: (props) => () => h(tag, props.label),
        })
        return {
          Badge: labelled('span'),
          Button: labelled('button'),
          BottomSheet: { render: () => null },
          Dialog: { render: () => null },
          FeatherIcon: { render: () => null },
          FormControl: { render: () => null },
          toast: { success: vi.fn(), error: vi.fn() },
        }
      },
      cobranzaPage: async () => {
        const { h } = await import('vue')
        const labelled = (tag) => ({
          props: ['label', 'theme', 'variant', 'loading', 'disabled'],
          setup: (props) => () => h(tag, props.label),
        })
        state2.toast = Object.assign(vi.fn(), {
          success: vi.fn(),
          error: vi.fn(),
        })
        return {
          Badge: labelled('span'),
          Button: labelled('button'),
          BottomSheet: { render: () => null },
          Dialog: { render: () => null },
          FeatherIcon: { render: () => null },
          FormControl: { render: () => null },
          toast: state2.toast,
        }
      },
    },
    () => base,
  )
})

vi.mock('@/components/shell/ModuleLayout.vue', () => ({
  default: {
    setup:
      (_p, { slots }) =>
      () =>
        h('div', slots.default?.()),
  },
}))

vi.mock('@/components/cobranza/CobranzaSendSheet.vue', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      cobranzaMoney: () => ({
        default: { render: () => null },
      }),
      cobranzaPage: () => sheet('send'),
    },
    importOriginal,
  ),
)

vi.mock('@/composables/useCobranza', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      cobranzaMoney: async (importOriginal) => {
        const actual = await importOriginal()
        return {
          ...actual,
          cobranzaApi: (...args) => state.api(...args),
          loadCobranzaBoot: async () =>
            (actual.cobranzaBoot.value = {
              enabled: true,
              companies: ['Tienda'],
            }),
        }
      },
      cobranzaPage: async (importOriginal) => {
        const actual = await importOriginal()
        return {
          ...actual,
          cobranzaApi: (...args) => state2.api(...args),
          loadCobranzaBoot: async () =>
            (actual.cobranzaBoot.value = {
              enabled: true,
              companies: ['Tienda'],
              capabilities: {
                read: true,
                remind: true,
                promise: true,
                call: true,
                collect: false,
                pay: true,
                assign: true,
              },
            }),
        }
      },
    },
    importOriginal,
  ),
)

const state2 = vi.hoisted(() => ({
  api: vi.fn(),
  route: null,
  router: null,
  mobile: null,
  wide: null,
  hub: null,
  toast: null,
}))

vi.mock('@/composables/breakpoint', async () => {
  const { ref } = await import('vue')
  state2.mobile = ref(false)
  state2.wide = ref(false)
  return { isMobile: state2.mobile, isWide: state2.wide }
})

vi.mock('@/composables/useHoy', () => ({
  hoyLive: () => {
    state2.hub = {
      watches: [],
      watch(doctypes, refetch, options) {
        this.watches.push({ doctypes, refetch, options })
        return () => {}
      },
    }
    return state2.hub
  },
}))

// Each sheet: a marker with what it was opened for.
function sheet(name) {
  return {
    default: {
      props: ['modelValue', 'invoice', 'rows', 'customer', 'focus'],
      setup: (props) => () =>
        props.modelValue
          ? h('div', {
              'data-sheet': name,
              'data-invoice':
                typeof props.invoice === 'string'
                  ? props.invoice
                  : props.invoice?.name || '',
              'data-rows': props.rows?.length ?? '',
              'data-customer': props.customer || '',
              'data-focus': props.focus || '',
            })
          : null,
    },
  }
}

vi.mock('@/components/cobranza/AutoSetupSheet.vue', () => sheet('setup'))

vi.mock('@/components/cobranza/PromiseSheet.vue', () => sheet('promise'))

vi.mock('@/components/cobranza/CallSheet.vue', () => sheet('call'))

vi.mock('@/components/cobranza/PaymentSheet.vue', () => sheet('payment'))

vi.mock('@/components/cobranza/FollowupSheet.vue', () => sheet('followup'))

vi.mock('@/components/cobranza/BulkRemindSheet.vue', () => sheet('bulk'))

vi.mock('@/components/cobranza/StatementSheet.vue', () => sheet('statement'))

describe('cobranza', () => {
  beforeAll(() => useStubs('cobranza'))

  const CAPS = { remind: true, promise: true, collect: true, setup: false }

  function inv(extra = {}) {
    return {
      name: 'SINV-1',
      overdue_days: 0,
      next_due: null,
      current_dunning: null,
      promise: null,
      ...extra,
    }
  }

  describe('Cobranza next action', () => {
    it.each([
      ['overdue, no letter yet', { overdue_days: 9 }, 'remind'],
      [
        'overdue, letter at this level already sent',
        { overdue_days: 9, current_dunning: 'DUNN-1' },
        'promise',
      ],
      [
        'overdue with an open promise',
        { overdue_days: 9, promise: { state: 'open' } },
        'collect',
      ],
      [
        'promise partly kept',
        { overdue_days: 9, promise: { state: 'partial' } },
        'collect',
      ],
      [
        'promise broken, letter sent: send it again',
        {
          overdue_days: 9,
          current_dunning: 'DUNN-1',
          promise: { state: 'broken' },
        },
        'resend',
      ],
      ['due soon', { next_due: '2026-10-08', due_soon: true }, 'call'],
      ['not due for weeks', { next_due: '2026-11-30' }, 'collect'],
    ])('%s → %s', (_label, extra, key) => {
      expect(invoiceAction(inv(extra), { caps: CAPS }).key).toBe(key)
    })

    it('a refused reminder explains itself and offers a way forward', () => {
      const noGrant = invoiceAction(inv({ overdue_days: 3 }), {
        caps: { ...CAPS, remind: false },
      })
      expect(noGrant.blocked).toBeTruthy()
      expect(noGrant.resolve.key).toBe('copy_request')
      const noLadder = invoiceAction(inv({ overdue_days: 3 }), {
        caps: { ...CAPS, setup: true },
        ladderReady: false,
      })
      expect(noLadder.resolve.key).toBe('setup')
      const noPos = invoiceAction(inv({ next_due: '2026-12-01' }), {
        caps: { ...CAPS, collect: false },
      })
      expect(noPos.blocked).toBeTruthy()
      expect(noPos.resolve.key).toBe('copy_folio')
    })

    it('secondary actions never repeat the primary one', () => {
      const row = inv({ overdue_days: 9, promise: { state: 'open' } })
      const primary = invoiceAction(row, { caps: CAPS })
      const keys = secondaryActions(row, primary, CAPS).map((a) => a.key)
      expect(keys).not.toContain(primary.key)
      expect(keys).toEqual(['promise', 'call', 'remind'])
      const sent = inv({ overdue_days: 9, current_dunning: 'D-1' })
      const resend = secondaryActions(
        sent,
        invoiceAction(sent, { caps: CAPS }),
        CAPS,
      )
      expect(resend.find((a) => a.key === 'resend').dunning).toBe('D-1')
    })
  })

  describe('Cobranza queue chips', () => {
    it('aging reads in days and tones by ladder step', () => {
      expect(agingLabel({ oldest_overdue_days: 12 }, '2026-10-06')).toBe(
        'Overdue 12 days',
      )
      expect(agingLabel({ oldest_overdue_days: 1 }, '2026-10-06')).toBe(
        'Overdue 1 day',
      )
      expect(
        agingLabel(
          { oldest_overdue_days: 0, next_due: '2026-10-06' },
          '2026-10-06',
        ),
      ).toBe('Due today')
      expect(agingTone({ oldest_overdue_days: 15 })).toBe('red')
      expect(agingTone({ oldest_overdue_days: 2 })).toBe('orange')
      expect(agingTone({ oldest_overdue_days: 0 })).toBe('gray')
    })

    it('promise and reminder chips', () => {
      expect(promiseChip({ state: 'broken' }).theme).toBe('red')
      expect(
        promiseChip({ state: 'partial', paid: 400 }, 'MXN').label,
      ).toContain('400')
      expect(
        promiseChip({ state: 'open', amount: 500, date: '2026-10-09' }, 'MXN')
          .label,
      ).toBe(`Promises ${money(500, 'MXN')} on ${formatDay('2026-10-09')}`)
      expect(promiseChip(null)).toBeNull()
      expect(
        reminderChip({
          label: 'Segundo aviso',
          date: '2026-10-02',
          delivery: { state: 'read', label: 'Leído' },
        }),
      ).toEqual({
        label: `Segundo aviso · ${formatDay('2026-10-02')} · Leído`,
        theme: 'green',
      })
      expect(reminderChip({ label: 'Aviso final', date: 'x' }).label).toContain(
        'Not sent yet',
      )
    })

    it('dates read like the rest of the shell, never as ISO', () => {
      const due = agingLabel(
        { oldest_overdue_days: 0, next_due: '2026-10-09' },
        '2026-10-06',
      )
      expect(due).toBe(`Due ${formatDay('2026-10-09')}`)
      for (const label of [
        due,
        promiseChip({ state: 'open', date: '2026-10-09' }).label,
        reminderChip({ label: 'Segundo aviso', date: '2026-10-02' }).label,
      ])
        expect(label).not.toMatch(/\d{4}-\d{2}-\d{2}/)
    })

    it('due soon is within a week and never for overdue invoices', () => {
      const rows = withDueSoon(
        [
          inv({ name: 'a', next_due: '2026-10-13' }),
          inv({ name: 'b', next_due: '2026-10-14' }),
          inv({ name: 'c', next_due: '2026-10-07', overdue_days: 3 }),
        ],
        '2026-10-06',
      )
      expect(rows.map((r) => r.due_soon)).toEqual([true, false, false])
    })

    it('segments fall back to Vencidas', () => {
      expect(normalizeSegment('promesas')).toBe('promesas')
      expect(normalizeSegment('x')).toBe('vencidas')
    })
  })

  describe('Cobranza money in more than one currency', () => {
    it('a foreign-currency amount also shows its company-currency value', () => {
      expect(isForeign('USD', 'MXN')).toBe(true)
      expect(isForeign('MXN', 'MXN')).toBe(false)
      expect(isForeign('USD', undefined)).toBe(false)
      // No-break spaces keep an amount and its peso value together when they wrap.
      expect(moneyWithBase(300, 'USD', 5550, 'MXN')).toBe(
        `${money(300, 'USD')}\u00a0≈\u00a0${money(5550, 'MXN')}`,
      )
      expect(moneyWithBase(1838, 'MXN', 1838, 'MXN')).toBe(money(1838, 'MXN'))
      // A server that sends no company-currency value: the own amount alone.
      expect(moneyWithBase(300, 'USD', undefined, 'MXN')).toBe(
        money(300, 'USD'),
      )
      expect(approxMoney(5550, 'MXN')).toBe(`≈\u00a0${money(5550, 'MXN')}`)
    })

    it('totals: one per company currency with its foreign part, never two currencies added', () => {
      const usd = { currency: 'USD', outstanding: 300, overdue: 300 }
      const stats = {
        currency: 'MXN',
        outstanding: 11755,
        overdue: 11406,
        collected_today: 0,
        foreign: [{ ...usd, collected_today: 0 }],
        totals: [
          {
            currency: 'MXN',
            outstanding: 11755,
            overdue: 11406,
            collected_today: 0,
            foreign: [{ ...usd, collected_today: 0 }],
          },
          {
            currency: 'USD',
            outstanding: 40,
            overdue: 0,
            collected_today: null,
            foreign: [],
          },
        ],
      }
      expect(statTotals(stats).map((t) => t.currency)).toEqual(['MXN', 'USD'])
      expect(foreignNote(stats.totals[0].foreign, 'outstanding')).toBe(
        `includes ${money(300, 'USD')}`,
      )
      expect(foreignNote(stats.totals[0].foreign, 'collected_today')).toBe('')
      expect(
        foreignNote(
          [
            { currency: 'EUR', overdue: 10 },
            { currency: 'USD', overdue: 300 },
          ],
          'overdue',
        ),
      ).toBe(`includes ${money(10, 'EUR')} · ${money(300, 'USD')}`)
      expect(foreignNote(undefined, 'overdue')).toBe('')
      // A server without per-currency totals: its one flat figure.
      expect(
        statTotals({
          currency: 'MXN',
          outstanding: 5,
          overdue: 0,
          collected_today: null,
        }),
      ).toEqual([
        {
          currency: 'MXN',
          outstanding: 5,
          overdue: 0,
          collected_today: null,
          foreign: [],
        },
      ])
      expect(statTotals(null)).toEqual([])
    })
  })

  describe('Return from the register', () => {
    it('reads only a Payment Entry done reference', () => {
      expect(parsePaymentDone('Payment Entry:ACC-PAY-2026-00001')).toEqual({
        doctype: 'Payment Entry',
        name: 'ACC-PAY-2026-00001',
      })
      expect(parsePaymentDone('Sales Invoice:X')).toBeNull()
      expect(parsePaymentDone('nonsense')).toBeNull()
      expect(parsePaymentDone(undefined)).toBeNull()
    })

    it('next customer skips the current one', () => {
      const rows = [{ customer: 'A' }, { customer: 'B' }]
      expect(nextCustomer(rows, 'A').customer).toBe('B')
      expect(nextCustomer([{ customer: 'A' }], 'A')).toBeNull()
    })

    it('collect link carries the Cobranza record as a safe return', () => {
      const href = posCollectHref(
        { name: 'SINV-1', customer: 'Ana' },
        {
          returnTo: '/crm/cobranza/cliente/Ana?company=Doco',
          returnLabel: 'Cobranza',
        },
      )
      const params = new URL(href, 'https://x.invalid').searchParams
      expect(href.startsWith('/posapp/payments?')).toBe(true)
      expect(params.get('return_to')).toBe(
        '/crm/cobranza/cliente/Ana?company=Doco',
      )
      expect(params.get('return_label')).toBe('Cobranza')
      for (const bad of [
        '//evil.invalid/crm/x',
        '/posapp/x',
        'https://e.invalid/crm/',
      ])
        expect(posCollectHref({ name: 'S' }, { returnTo: bad })).not.toContain(
          'return_to',
        )
    })
  })
})

// Cobranza «Recordatorios automáticos»: state chips, the «Recordatorios de hoy»
// list and the switch-on sheet's guards (every block names its way out).
describe('cobranzaAuto', () => {
  beforeAll(() => useStubs('cobranzaAuto'))

  const TODAY = '2026-10-14'

  function auto(state, extra = {}) {
    return {
      state,
      date: null,
      code: null,
      reason: null,
      actions: [],
      ...extra,
    }
  }

  describe('Cobranza automatic state chips', () => {
    it('stays silent while the reminders are off', () => {
      expect(autoChip(null, TODAY)).toBeNull()
      expect(autoChip(auto('off'), TODAY)).toBeNull()
      expect(autoLine(null, TODAY)).toBe('')
    })

    it.each([
      [auto('next', { date: TODAY }), 'Next reminder today', 'blue'],
      [
        auto('next', { date: '2026-10-16' }),
        `Next reminder ${formatDay('2026-10-16')}`,
        'blue',
      ],
      [
        auto('promise', { date: '2026-10-16' }),
        `Paused: promise until ${formatDay('2026-10-16')}`,
        'gray',
      ],
      [auto('replied', { date: TODAY }), 'Stopped: they replied', 'orange'],
      [auto('opted_out'), 'Does not accept messages', 'red'],
      [
        auto('manual', { code: 'suppressed' }),
        'Does not accept messages',
        'red',
      ],
      [
        auto('manual', { code: 'conversation_owned' }),
        'Stopped: someone is in the chat',
        'orange',
      ],
      [
        auto('manual', { code: 'conversation_paused' }),
        'Paused by a teammate',
        'orange',
      ],
      [auto('manual', { code: 'undelivered' }), 'Not delivered', 'red'],
      [auto('manual', { code: 'no_conversation' }), 'You send it', 'orange'],
      [auto('manual', { code: 'channel_manual' }), 'You send it', 'orange'],
      [auto('review_usd'), 'Review: invoice in USD', 'orange'],
      [auto('paused', { code: 'owner_only' }), 'Reminders paused', 'orange'],
      [auto('done'), 'All three reminders sent', 'gray'],
    ])('%o → %s', (state, label, theme) => {
      expect(autoChip(state, TODAY)).toEqual({ label, theme })
    })

    it('words the record line with the level and the server reason', () => {
      expect(
        autoLine(
          auto('next', { date: TODAY, level_label: 'Segundo aviso' }),
          TODAY,
        ),
      ).toBe('Next automatic reminder: today (Segundo aviso).')
      expect(
        autoLine(
          auto('manual', { reason: 'Ana atiende la conversación.' }),
          TODAY,
        ),
      ).toBe('You send this one: Ana atiende la conversación.')
      expect(
        autoLine(
          auto('paused', { reason: 'La cuenta no está activa.' }),
          TODAY,
        ),
      ).toBe('La cuenta no está activa.')
      expect(autoLine(auto('done'), TODAY)).toMatch(/Call or visit/)
    })
  })

  describe('After the customer replied', () => {
    it('«Open the conversation» opens that thread in the Inbox', () => {
      expect(
        autoConversationRoute(auto('replied', { conversation: 'CONV-7' })),
      ).toEqual({
        name: 'Inbox',
        query: { workspace: 'conversations', conversation: 'CONV-7' },
      })
      // No thread known (an older reply): the Inbox's conversations.
      expect(autoConversationRoute(auto('replied'))).toEqual({
        name: 'Inbox',
        query: { workspace: 'conversations' },
      })
    })
  })

  describe('Recordatorios de hoy segment', () => {
    it('is a Cobranza list with its own key', () => {
      expect(SEGMENTS.map((s) => s.value)).toContain('recordar')
      expect(normalizeSegment('recordar')).toBe('recordar')
      // Lane 1's «Due soon» keeps its key.
      expect(normalizeSegment('hoy')).toBe('hoy')
      expect(normalizeSegment('hoy-recordar')).toBe('vencidas')
    })
  })

  describe('Switch-on sheet guards', () => {
    const READY = {
      missing: [],
      ladder_ready: true,
      can_setup_ladder: true,
      mode: 'api',
      can_configure: true,
      templates: [
        { name: 'recordatorio_ok', problem: null },
        {
          name: 'recordatorio_revision',
          problem: 'template_pending',
          reason: 'La plantilla sigue en revisión por WhatsApp.',
        },
      ],
    }
    const FORM = {
      account: 'Dueño',
      template: 'recordatorio_ok',
      from: '10:00',
      to: '19:00',
    }

    it('lets the owner save a complete setup', () => {
      expect(setupProblem(READY, FORM)).toBeNull()
      expect(setupProblem(null, FORM)).toBeNull()
    })

    it('names the missing rights and offers the request for the owner', () => {
      const access = setupProblem(
        { ...READY, missing: ['company_access'] },
        FORM,
      )
      expect(access.action).toBe('copy_request')
      expect(access.text).toContain(AUTO_MISSING.company_access)
      expect(AUTO_MISSING.company_access).toMatch(/sales invoices/)
      const problem = setupProblem(
        { ...READY, missing: ['route_write', 'reminder_permission'] },
        FORM,
      )
      expect(problem.action).toBe('copy_request')
      expect(problem.text).toContain(AUTO_MISSING.route_write)
      expect(problem.text).toContain(AUTO_MISSING.reminder_permission)
      const request = ownerRequest(['sender_grant'], 'Doco MX')
      expect(request).toContain('Doco MX')
      expect(request).toContain(AUTO_MISSING.sender_grant)
    })

    it('a pending or missing template asks for another one', () => {
      const pending = setupProblem(READY, {
        ...FORM,
        template: 'recordatorio_revision',
      })
      expect(pending.action).toBe('choose_template')
      expect(pending.text).toMatch(/revisión.*Choose another template\./)
      expect(setupProblem(READY, { ...FORM, template: '' }).action).toBe(
        'choose_template',
      )
      expect(AUTO_ACTION_LABELS.choose_template).toBe('Choose another template')
    })

    it('a shop that sends from its phone needs no template', () => {
      expect(
        setupProblem({ ...READY, mode: 'manual' }, { ...FORM, template: '' }),
      ).toBeNull()
    })

    it('ladder, WhatsApp off, account and window each say what to do', () => {
      expect(setupProblem({ ...READY, ladder_ready: false }, FORM).action).toBe(
        'setup_ladder',
      )
      expect(
        setupProblem(
          { ...READY, ladder_ready: false, can_setup_ladder: false },
          FORM,
        ).action,
      ).toBe('copy_request')
      expect(setupProblem({ ...READY, mode: 'off' }, FORM).action).toBe(
        'whatsapp_settings',
      )
      expect(
        setupProblem({ ...READY, mode: 'off', can_configure: false }, FORM)
          .action,
      ).toBe('copy_request')
      expect(setupProblem(READY, { ...FORM, account: '' }).text).toMatch(
        /WhatsApp account/,
      )
      expect(
        setupProblem(READY, { ...FORM, from: '19:00', to: '10:00' }).text,
      ).toMatch(/start before it ends/)
    })
  })

  // Every line the sheet and the new states show has its Spanish.
  const here = dirname(fileURLToPath(import.meta.url))

  const po = readFileSync(resolve(here, '../../../crm/locale/es.po'), 'utf8')

  const catalog = new Set()

  for (const m of po.matchAll(
    /^(?:msgctxt "((?:[^"\\]|\\.)*)"\n)?msgid "((?:[^"\\]|\\.)*)"\nmsgstr "((?:[^"\\]|\\.)+)"/gm,
  ))
    catalog.add(m[2].replace(/\\"/g, '"'))

  describe('Spanish for the automatic reminders', () => {
    const sheet = readFileSync(
      resolve(here, '../../src/components/cobranza/AutoSetupSheet.vue'),
      'utf8',
    )
    const strings = [...sheet.matchAll(/__\(\s*'((?:[^'\\]|\\.)*)'/g)].map(
      (m) => m[1],
    )
    it.each(strings)('%s', (text) => {
      expect(catalog.has(text)).toBe(true)
    })
    it.each([
      ...Object.values(AUTO_MISSING),
      ...Object.values(AUTO_ACTION_LABELS),
      "Today's reminders",
      'Next reminder {0}',
      'You send it',
      'Review: invoice in USD',
      'I sent it',
      'Resume reminders',
      'Paused by a teammate',
      'Not delivered',
      'Open the conversation',
    ])('%s', (text) => {
      expect(catalog.has(text)).toBe(true)
    })
  })
})

// Cobranza power worklist, pure parts: the URL as the list's state, keyboard
// keys (never a reserved or global one), selection, follow-up chips, the
// payment's allocation and the reasons «Registrar pago» explains.
describe('cobranzaPower', () => {
  beforeAll(() => useStubs('cobranzaPower'))

  const key = (k, extra = {}) => ({ key: k, ...extra })

  describe('Cobranza URL state', () => {
    it('reads every filter from the URL and drops what is unknown', () => {
      expect(
        queueState({
          segment: 'mios',
          q: 'ana',
          company: 'Tienda',
          edad: '31-60',
          cliente: 'CUST-1',
        }),
      ).toEqual({
        segment: 'mios',
        q: 'ana',
        company: 'Tienda',
        edad: '31-60',
        cliente: 'CUST-1',
      })
      expect(queueState({ segment: 'x', edad: '7-8', q: ['a'] })).toEqual({
        segment: 'vencidas',
        q: '',
        company: '',
        edad: '',
        cliente: '',
      })
      expect(normalizeAging('90+')).toBe('90+')
    })

    it('patches the query and leaves empty values out', () => {
      expect(
        queueQuery(
          { segment: 'todas', q: 'ana', cliente: 'C1' },
          { q: '', edad: '0-30' },
        ),
      ).toEqual({ segment: 'todas', cliente: 'C1', edad: '0-30' })
    })

    it('remembers scroll per list, never per focused customer', () => {
      const a = listMemoryKey({ segment: 'todas', edad: '31-60', cliente: 'A' })
      const b = listMemoryKey({ segment: 'todas', edad: '31-60', cliente: 'B' })
      expect(a).toBe(b)
      expect(a).not.toBe(listMemoryKey({ segment: 'todas', edad: '0-30' }))
    })

    it('builds the list and record paths a return goes back to', () => {
      expect(listHref({ segment: 'todas', cliente: 'Ana Pérez' })).toBe(
        '/cobranza?segment=todas&cliente=Ana%20P%C3%A9rez',
      )
      expect(listHref({})).toBe('/cobranza')
      expect(
        customerHref('Ana Pérez', { company: 'Tienda', list: '/cobranza?x=1' }),
      ).toBe(
        '/crm/cobranza/cliente/Ana%20P%C3%A9rez?company=Tienda&list=%2Fcobranza%3Fx%3D1',
      )
    })
  })

  describe('Cobranza keyboard', () => {
    it('moves the focus and extends a selection like a mail list', () => {
      const keys = ['a', 'b', 'c', 'd']
      expect(moveFocus(keys, '', 1)).toBe('a')
      expect(moveFocus(keys, 'a', 1)).toBe('b')
      expect(moveFocus(keys, 'd', 1)).toBe('d')
      expect(moveFocus(keys, 'a', -1)).toBe('a')
      expect(moveFocus([], 'a', 1)).toBe('')
      expect(rangeKeys(keys, 'b', 'd')).toEqual(['b', 'c', 'd'])
      expect(rangeKeys(keys, 'd', 'b')).toEqual(['b', 'c', 'd'])
      expect(rangeKeys(keys, 'zz', 'c')).toEqual(['c'])
    })

    it('maps the shared normalized combos to the page actions', () => {
      expect(keyAction(key('j'), QUEUE_KEYS)).toBe('next')
      expect(keyAction(key('ArrowDown'), QUEUE_KEYS)).toBe('next')
      expect(keyAction(key('Enter'), QUEUE_KEYS)).toBe('open')
      expect(keyAction(key('X', { shiftKey: true }), QUEUE_KEYS)).toBe('range')
      expect(keyAction(key('a', { ctrlKey: true }), QUEUE_KEYS)).toBe('all')
      expect(
        keyAction(key('a', { metaKey: true }), QUEUE_KEYS, { apple: true }),
      ).toBe('all')
      expect(keyAction(key('$', { shiftKey: true }), QUEUE_KEYS)).toBe('pay')
      expect(keyAction(key('/'), QUEUE_KEYS)).toBe('search')
      expect(keyAction(key('Escape'), QUEUE_KEYS)).toBe('escape')
      expect(keyAction(key('j', { isComposing: true }), QUEUE_KEYS)).toBeNull()
      expect(keyAction(key('g'), QUEUE_KEYS)).toBeNull()
      expect(keyAction(key('r', { altKey: true }), QUEUE_KEYS)).toBeNull()
      expect(keyAction(key('n'), RECORD_KEYS)).toBe('next_customer')
    })

    it('never claims a reserved combo or a global key with another meaning', () => {
      const globalKeys = new Set(
        KEYMAP.filter((s) => s.context === 'global').flatMap((s) => s.keys),
      )
      const listKeys = new Set(
        KEYMAP.filter((s) => s.context === 'list').flatMap((s) => s.keys),
      )
      const all = {
        remind: true,
        promise: true,
        call: true,
        pay: true,
        assign: true,
      }
      const own = [
        ...queueShortcuts(all),
        ...recordShortcuts(all).filter((s) => s.id !== 'cobranza.back'),
      ].flatMap((s) => s.keys)
      for (const combo of own) {
        expect(RESERVED_COMBOS).not.toContain(combo)
        expect(globalKeys.has(combo)).toBe(false)
        // The record's j/k are the list keys' meaning on its invoices.
        if (listKeys.has(combo))
          expect(['j', 'k', 'arrowdown', 'arrowup']).toContain(combo)
        expect(combo.startsWith('g')).toBe(false)
      }
      // The page's own keys are exactly the ones its handler answers.
      for (const shortcut of queueShortcuts(all))
        for (const combo of shortcut.keys)
          expect(QUEUE_KEYS[combo]).toBeTruthy()
      for (const shortcut of recordShortcuts(all))
        for (const combo of shortcut.keys)
          expect(RECORD_KEYS[combo]).toBeTruthy()
    })

    it('lists only the actions this worker may do', () => {
      expect(queueShortcuts({ call: true }).map((s) => s.id)).toEqual([
        'cobranza.call',
      ])
      expect(queueShortcuts({}).length).toBe(0)
    })
  })

  describe('Cobranza follow-up', () => {
    it('reads the collector and the day, red once it passed', () => {
      const today = '2026-10-16'
      expect(followupChip(null, today)).toBeNull()
      expect(
        followupChip({ mine: true, date: '2026-10-15', full_name: 'Yo' }, today)
          .theme,
      ).toBe('red')
      expect(followupChip({ mine: true, date: today }, today)).toEqual({
        label: 'Follow up today',
        theme: 'orange',
      })
      const other = followupChip(
        { mine: false, date: '2026-10-20', full_name: 'Ana' },
        today,
      )
      expect(other.theme).toBe('blue')
      expect(other.label).toMatch(/· Ana$/)
      expect(
        followupChip({ mine: false, date: null, full_name: 'Ana' }, today),
      ).toEqual({
        label: 'Collector: Ana',
        theme: 'gray',
      })
    })

    it('offers today, tomorrow, in 3 days and next Monday', () => {
      expect(followupPresets('2026-10-16').map((p) => p.value)).toEqual([
        '2026-10-16',
        '2026-10-17',
        '2026-10-19',
        '2026-10-19',
      ])
      expect(followupPresets('2026-10-19').at(-1).value).toBe('2026-10-26')
      expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    })
  })

  describe('Cobranza «Registrar pago»', () => {
    const ctx = {
      can_pay: true,
      company: 'Tienda',
      today: '2026-10-16',
      invoices: [
        { name: 'A', outstanding: 1000, currency: 'MXN', account: 'Clientes' },
        { name: 'B', outstanding: 500, currency: 'MXN', account: 'Clientes' },
        {
          name: 'U',
          outstanding: 300,
          currency: 'USD',
          account: 'Clientes USD',
        },
      ],
      modes: [
        { name: 'Efectivo', account: 'Caja', needs_reference: false },
        { name: 'Transferencia', account: 'Banco', needs_reference: true },
        { name: 'Tarjeta', account: null, problem: 'sin cuenta' },
      ],
    }
    const form = (extra = {}) => ({
      invoices: ['A', 'B'],
      amount: 1200,
      mode: 'Efectivo',
      reference: '',
      date: '2026-10-16',
      ...extra,
    })

    it('applies a payment to the oldest invoice first, to the cent', () => {
      const both = { chosen: ['A', 'B'] }
      expect(splitOf(ctx.invoices, { ...both, amount: 1200 })).toEqual({
        amounts: { A: 1000, B: 200 },
        after: { A: 0, B: 300 },
        over: null,
        total: 1200,
        owed: 1500,
        left: 0,
        short: 0,
      })
      expect(
        splitOf(ctx.invoices, { chosen: ['A'], amount: 1000.1 }).left,
      ).toBe(0.1)
      expect(
        splitOf(ctx.invoices, { ...both, amount: 0.1 + 0.2 }).amounts,
      ).toEqual({ A: 0.3 })
      // the text of a money field, with its commas
      expect(
        splitOf(ctx.invoices, { ...both, amount: '1,200.50' }).amounts,
      ).toEqual({ A: 1000, B: 200.5 })
      // three thirds of 100 and one cent less: nothing made, nothing lost
      const thirds = [33.33, 33.33, 33.34].map((outstanding, i) => ({
        name: `T${i}`,
        outstanding,
      }))
      const split = splitOf(thirds, {
        chosen: ['T0', 'T1', 'T2'],
        amount: 99.99,
      })
      expect(split.amounts).toEqual({ T0: 33.33, T1: 33.33, T2: 33.33 })
      expect([split.total, split.left, split.after.T2]).toEqual([
        99.99, 0, 0.01,
      ])
    })

    it('by hand: each invoice what the person wrote, with what is over or short', () => {
      const hand = (typed, amount = 700) =>
        splitOf(ctx.invoices, { chosen: ['A', 'B'], amount, typed })
      expect(hand({ A: '200', B: '500' })).toMatchObject({
        amounts: { A: 200, B: 500 },
        left: 0,
        short: 0,
        over: null,
      })
      expect(hand({ A: '100', B: '' })).toMatchObject({
        amounts: { A: 100 },
        left: 600,
      })
      expect(hand({ A: '400', B: '400' }).short).toBe(100)
      expect(hand({ A: '100', B: '500.01' }, 600.01).over.name).toBe('B')
    })

    it('a draft may hold more than the invoices owe; registering may not', () => {
      const draft = { draft: true }
      const able = { ...ctx, can_draft: true }
      const extra = form({ amount: 1600 })
      expect(paymentProblem(able, extra, draft)).toBeNull()
      expect(paymentProblem(able, extra).text).toMatch(
        /more than .* left over stays in their favour/,
      )
      const half = form({ typed: { A: '100', B: '' }, amount: 700 })
      expect(paymentProblem(able, half).text).toMatch(/still not split/)
      expect(paymentProblem(able, half, draft)).toBeNull()
      for (const typed of [
        { A: '1000.01', B: '' },
        { A: '900', B: '400' },
        { A: '', B: '' },
      ])
        expect(paymentProblem(able, form({ typed }), draft)).not.toBeNull()
      // F-97: the bank's reference is asked for in a draft too
      expect(
        paymentProblem(able, form({ mode: 'Transferencia' }), draft).text,
      ).toMatch(/reference/)
      // who may only leave it in draft, and who may do neither
      expect(
        paymentProblem({ ...able, can_pay: false }, form(), draft),
      ).toBeNull()
      expect(paymentProblem(ctx, form(), draft).action).toBe('copy_request')
    })

    it('says what blocks it and how to resolve it', () => {
      expect(paymentProblem(ctx, form())).toBeNull()
      expect(
        paymentProblem(
          { ...ctx, can_pay: false, problem: 'Sin permiso' },
          form(),
        ),
      ).toEqual({
        text: 'Sin permiso',
        action: 'copy_request',
      })
      expect(
        paymentProblem(
          { ...ctx, modes: [ctx.modes[2]], can_setup_modes: true },
          form(),
        ).action,
      ).toBe('setup_modes')
      expect(paymentProblem(ctx, form({ invoices: [] })).text).toMatch(
        /at least one/,
      )
      expect(paymentProblem(ctx, form({ invoices: ['A', 'U'] })).text).toMatch(
        /different accounts/,
      )
      expect(paymentProblem(ctx, form({ amount: 0 })).text).toMatch(/how much/)
      expect(paymentProblem(ctx, form({ amount: 1500.01 })).text).toMatch(
        /more than/,
      )
      expect(paymentProblem(ctx, form({ mode: 'Tarjeta' })).text).toMatch(
        /how they paid/,
      )
      expect(paymentProblem(ctx, form({ mode: 'Transferencia' })).text).toMatch(
        /reference/,
      )
      expect(
        paymentProblem(
          ctx,
          form({ mode: 'Transferencia', reference: 'SPEI 1' }),
        ),
      ).toBeNull()
      expect(paymentProblem(ctx, form({ date: '2026-10-17' })).text).toMatch(
        /future/,
      )
    })

    it('is the next action where there is no register, beside it where there is', () => {
      const inv = { name: 'A', overdue_days: 0, next_due: null }
      expect(invoiceAction(inv, { caps: { pay: true } }).key).toBe('pay')
      const primary = invoiceAction(inv, { caps: { collect: true, pay: true } })
      expect(primary.key).toBe('collect')
      expect(
        secondaryActions(inv, primary, { collect: true, pay: true }).map(
          (a) => a.key,
        ),
      ).toContain('pay')
      expect(invoiceAction(inv, { caps: {} }).blocked).toBeTruthy()
      // who creates payments but does not submit them leaves one in draft
      expect(invoiceAction(inv, { caps: { draft_pay: true } })).toEqual({
        key: 'pay',
        label: 'Leave a payment in draft',
      })
    })
  })

  describe('Cobranza summaries', () => {
    it('names each bulk outcome', () => {
      expect(bulkSummary({ sent: 3, already: 1, blocked: 2, skipped: 0 })).toBe(
        '3 sent · 1 already sent · 2 to resolve',
      )
      expect(bulkSummary({})).toBe('')
    })

    it('splits what is owed into overdue and not yet due', () => {
      expect(
        owedSplit([{ currency: 'MXN', outstanding: 1500.3, overdue: 1000.1 }]),
      ).toEqual([{ currency: 'MXN', overdue: 1000.1, upcoming: 500.2 }])
    })
  })

  describe('Spanish for the power worklist', async () => {
    const { readFileSync } = await import('node:fs')
    const { dirname, resolve } = await import('node:path')
    const { fileURLToPath } = await import('node:url')
    const here = dirname(fileURLToPath(import.meta.url))
    const po = readFileSync(resolve(here, '../../../crm/locale/es.po'), 'utf8')
    const catalog = new Set()
    for (const m of po.matchAll(
      /^(?:msgctxt "((?:[^"\\]|\\.)*)"\n)?msgid "((?:[^"\\]|\\.)*)"\nmsgstr "((?:[^"\\]|\\.)+)"/gm,
    ))
      catalog.add(`${m[1] || ''}\u0004${m[2].replace(/\\"/g, '"')}`)
    const files = [
      'pages/Cobranza.vue',
      'pages/CobranzaCliente.vue',
      'components/cobranza/PromiseSheet.vue',
      'components/cobranza/CallSheet.vue',
      'components/cobranza/FollowupSheet.vue',
      'components/cobranza/PaymentSheet.vue',
      'components/cobranza/BulkRemindSheet.vue',
      'components/cobranza/StatementSheet.vue',
      'composables/useCobranzaActions.js',
    ]
    const strings = new Set()
    for (const file of files) {
      const source = readFileSync(resolve(here, '../../src', file), 'utf8')
      for (const m of source.matchAll(
        /\b(?:__|tr)\(\s*'((?:[^'\\]|\\.)*)'\s*(?:,\s*(?:\[[^\]]*\]|null)\s*,\s*(CTX))?/g,
      ))
        strings.add(
          `${m[2] ? 'Cobranza' : ''}\u0004${m[1].replace(/\\'/g, "'")}`,
        )
    }
    const all = {
      remind: true,
      promise: true,
      call: true,
      pay: true,
      assign: true,
    }
    for (const s of [...queueShortcuts(all), ...recordShortcuts(all)])
      strings.add(`\u0004${s.description}`)
    it.each([...strings].map((s) => s.replace('\u0004', ' | ')))(
      '%s',
      (text) => {
        expect(catalog.has(text.replace(' | ', '\u0004'))).toBe(true)
      },
    )
  })
})

// Cobranza list and customer record mounted with the real pages and a debt in
// two currencies: totals in the company currency with the dollar part named,
// dollar amounts in dollars with their peso value, and no raw ISO date.
describe('cobranzaMoney', () => {
  beforeAll(() => useStubs('cobranzaMoney'))

  const ISO = /\b\d{4}-\d{2}-\d{2}\b/

  const usdPart = { currency: 'USD', outstanding: 300, overdue: 300 }

  const QUEUE = {
    segment: 'vencidas',
    rows: [
      {
        customer: 'Laura',
        customer_name: 'Laura Pérez',
        company: 'Tienda',
        currency: 'MXN',
        outstanding: 1838,
        overdue_amount: 1838,
        company_currency: 'MXN',
        base_outstanding: 1838,
        base_overdue_amount: 1838,
        invoices: 2,
        oldest_overdue_days: 33,
        promise: null,
        last_reminder: null,
      },
      {
        customer: 'Importadora',
        customer_name: 'Importadora Pacífico LLC',
        company: 'Tienda',
        currency: 'USD',
        outstanding: 300,
        overdue_amount: 300,
        company_currency: 'MXN',
        base_outstanding: 5550,
        base_overdue_amount: 5550,
        invoices: 1,
        oldest_overdue_days: 5,
        promise: null,
        last_reminder: {
          label: 'Recordatorio amable',
          date: '2026-10-08',
          delivery: null,
        },
      },
    ],
    has_more: false,
    counts: { vencidas: 2, hoy: 0, promesas: 0, todas: 2 },
    capped: false,
    stats: {
      currency: 'MXN',
      outstanding: 11755,
      overdue: 11406,
      collected_today: 0,
      foreign: [{ ...usdPart, collected_today: 0 }],
      totals: [
        {
          currency: 'MXN',
          outstanding: 11755,
          overdue: 11406,
          collected_today: 0,
          foreign: [{ ...usdPart, collected_today: 0 }],
        },
      ],
    },
    today: '2026-10-13',
  }

  const RECORD = {
    customer: 'Frontera',
    customer_name: 'Distribuidora Frontera LLC',
    company: 'Tienda',
    companies: ['Tienda'],
    currency: 'USD',
    outstanding: 150,
    overdue_amount: 150,
    company_currency: 'MXN',
    base_outstanding: 2775,
    base_overdue_amount: 2775,
    credit: { limit: 20000, store_credit: null },
    invoices: [
      {
        name: 'ACC-SINV-2026-00010',
        posting_date: '2026-09-28',
        due_date: '2026-10-10',
        currency: 'USD',
        total: 200,
        outstanding: 150,
        overdue_amount: 150,
        base_outstanding: 2775,
        base_overdue_amount: 2775,
        overdue_days: 3,
        next_due: '2026-10-20',
        schedule: [
          { payment_schedule: 'a', due_date: '2026-10-10', outstanding: 100 },
          { payment_schedule: 'b', due_date: '2026-10-20', outstanding: 50 },
        ],
        due_level: 1,
        due_label: 'Recordatorio amable',
        current_dunning: null,
        promise: null,
      },
    ],
    timeline: [
      {
        kind: 'payment',
        doctype: 'Payment Entry',
        name: 'ACC-PAY-2026-00003',
        date: '2026-10-13',
        at: '2026-10-13 09:00:00',
        amount: 50,
        currency: 'USD',
        base_amount: 950,
        detail: 'Efectivo',
      },
    ],
    phones: [],
    suppressed: null,
    ladder_ready: true,
    capabilities: { remind: true, promise: true, collect: true, call: true },
    today: '2026-10-13',
  }

  const flush = async () => {
    for (let i = 0; i < 8; i++) await nextTick()
  }

  let app, root

  function mount(component, props = {}) {
    root = document.createElement('div')
    document.body.appendChild(root)
    app = createApp({ render: () => h(component, reactive({ ...props })) })
    app.config.globalProperties.__ = globalThis.__
    app.component('RouterLink', {
      setup:
        (_p, { slots }) =>
        () =>
          h('a', slots.default?.()),
    })
    app.mount(root)
  }

  beforeEach(() => {
    state.api.mockReset()
    state.route.query = {}
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
  })

  describe('Cobranza list with a dollar customer', () => {
    it('totals are in pesos with the dollar part named; the dollar row keeps dollars', async () => {
      state.api.mockResolvedValue(QUEUE)
      mount(Cobranza)
      await flush()
      const clean = (node) => node.textContent.replace(/\s+/g, ' ').trim()
      const cards = [...root.querySelectorAll('dl > div')].map((card) => [
        clean(card.querySelector('dt')),
        [...card.querySelectorAll('dd')].map(clean),
      ])
      expect(cards).toEqual([
        [
          'To collect',
          [`${money(11755, 'MXN')} includes ${money(300, 'USD')}`],
        ],
        ['Overdue', [`${money(11406, 'MXN')} includes ${money(300, 'USD')}`]],
        ['Collected today', [money(0, 'MXN')]],
      ])
      const dollars = [...root.querySelectorAll('li')].find((li) =>
        li.textContent.includes('Importadora'),
      )
      expect(dollars.textContent).toContain(money(300, 'USD'))
      expect(dollars.textContent).toContain(`≈\u00a0${money(5550, 'MXN')}`)
      expect(dollars.textContent).toContain(formatDay2('2026-10-08'))
      const pesos = [...root.querySelectorAll('li')].find((li) =>
        li.textContent.includes('Laura'),
      )
      expect(pesos.textContent).not.toContain('≈')
      expect(root.textContent).not.toMatch(ISO)
    })
  })

  describe('Cobranza record of a dollar customer paid in part', () => {
    it('dollars with their peso value, the credit limit in pesos, dates as the shell shows them', async () => {
      state.route.name = 'CobranzaCliente'
      state.api.mockResolvedValue(RECORD)
      mount(CobranzaCliente, { customer: 'Frontera' })
      await flush()
      const text = root.textContent.replace(/\s+/g, ' ')
      expect(text).toContain(money(150, 'USD'))
      expect(text).toContain(`≈ ${money(2775, 'MXN')}`)
      expect(text).toContain(`Credit limit ${money(20000, 'MXN')}`)
      expect(text).toContain(`of ${money(200, 'USD')}`)
      expect(text).toContain(`Invoice of ${formatDay2('2026-09-28')}`)
      expect(text).toContain(`Due ${formatDay2('2026-10-10')}`)
      expect(text).toContain(
        `Payment ACC-PAY-2026-00003 · ${money(50, 'USD')} ≈ ${money(950, 'MXN')}`,
      )
      expect(text).not.toMatch(ISO)
    })
  })
})

// Cobranza as a power app, mounted with the real pages: the keyboard works the
// list and the record, the URL keeps filters and focus (back lands on the same
// row), live changes reload quietly, a visit back restores the loaded rows, the
// phone gets its own app bar and action bar, and every save offers «Deshacer».
describe('cobranzaPage', () => {
  beforeAll(() => useStubs('cobranzaPage'))

  const CAPS = {
    read: true,
    remind: true,
    promise: true,
    call: true,
    collect: false,
    pay: true,
    assign: true,
  }

  const row = (customer, extra = {}) => ({
    customer,
    customer_name: `${customer} S.A.`,
    company: 'Tienda',
    currency: 'MXN',
    outstanding: 1000,
    overdue_amount: 1000,
    company_currency: 'MXN',
    base_outstanding: 1000,
    base_overdue_amount: 1000,
    invoices: 1,
    overdue_invoices: 1,
    oldest_overdue_days: 40,
    aging: '31-60',
    target: {
      invoice: `SINV-${customer}`,
      currency: 'MXN',
      outstanding: 1000,
      overdue_days: 40,
    },
    promise: null,
    followup: null,
    last_reminder: null,
    auto: null,
    ...extra,
  })

  const QUEUE = {
    segment: 'vencidas',
    rows: [row('Laura'), row('Importadora')],
    has_more: false,
    counts: { vencidas: 2, hoy: 0, promesas: 0, mios: 0, todas: 2 },
    aging_counts: { '0-30': 0, '31-60': 2, '61-90': 0, '90+': 0 },
    capped: false,
    stats: {
      currency: 'MXN',
      outstanding: 3000,
      overdue: 2000,
      collected_today: 0,
      totals: [
        {
          currency: 'MXN',
          outstanding: 3000,
          overdue: 2000,
          collected_today: 0,
          foreign: [],
        },
      ],
    },
    today: '2026-10-14',
  }

  const invoice = (name, extra = {}) => ({
    name,
    posting_date: '2026-09-01',
    due_date: '2026-09-10',
    currency: 'MXN',
    total: 1000,
    outstanding: 1000,
    overdue_amount: 1000,
    base_outstanding: 1000,
    base_overdue_amount: 1000,
    overdue_days: 34,
    next_due: null,
    schedule: [],
    due_level: 3,
    due_label: 'Aviso final',
    current_dunning: 'DUNN-1',
    promise: null,
    ...extra,
  })

  const RECORD = {
    customer: 'Laura',
    customer_name: 'Laura S.A.',
    company: 'Tienda',
    companies: ['Tienda'],
    currency: 'MXN',
    outstanding: 1500,
    overdue_amount: 1500,
    company_currency: 'MXN',
    base_outstanding: 1500,
    base_overdue_amount: 1500,
    credit: { limit: null, store_credit: null },
    invoices: [invoice('SINV-1'), invoice('SINV-2', { outstanding: 500 })],
    timeline: [],
    phones: [],
    suppressed: null,
    followup: null,
    ladder_ready: true,
    capabilities: CAPS,
    today: '2026-10-14',
  }

  const flush = async () => {
    for (let i = 0; i < 4; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  const press = (key, extra = {}, target = window) =>
    target.dispatchEvent(
      new KeyboardEvent('keydown', {
        key,
        bubbles: true,
        cancelable: true,
        ...extra,
      }),
    )

  const calls = (method) =>
    state2.api.mock.calls
      .filter(([m]) => m.endsWith(method))
      .map(([, args]) => args)

  let app, root

  function mount(component, props = {}) {
    root = document.createElement('div')
    document.body.appendChild(root)
    app = createApp({ render: () => h(component, reactive({ ...props })) })
    app.config.globalProperties.__ = globalThis.__
    app.component('RouterLink', {
      setup:
        (_p, { slots }) =>
        () =>
          h('a', slots.default?.()),
    })
    app.mount(root)
  }

  beforeEach(() => {
    state2.api.mockReset()
    state2.router.push.mockReset()
    state2.router.replace.mockClear()
    state2.route.name = 'Cobranza'
    state2.route.query = {}
    state2.mobile.value = false
    state2.wide.value = false
    state2.toast.success.mockReset()
    sessionStorage.clear()
    window.__ = (text, values) =>
      String(text).replace(/{(\d+)}/g, (match, i) => values?.[i] ?? match)
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
  })

  describe('Cobranza list as a power app', () => {
    beforeEach(() => {
      state2.api.mockImplementation(async (method) =>
        method.endsWith('get_queue') ? QUEUE : null,
      )
    })

    it('reads as a table on a wide screen: one header, a column per fact', async () => {
      state2.wide.value = true
      state2.api.mockImplementation(async (method) =>
        method.endsWith('get_queue')
          ? {
              ...QUEUE,
              rows: [
                row('Laura', {
                  invoices: 3,
                  outstanding: 1500,
                  overdue_amount: 400,
                  promise: { amount: 400, date: '2026-10-20', state: 'open' },
                }),
                row('Importadora', {
                  oldest_overdue_days: 0,
                  overdue_amount: 0,
                }),
              ],
            }
          : null,
      )
      mount(Cobranza)
      await flush()
      const header = root.querySelector('[data-cobranza-columnas]')
      expect(header.textContent).toContain('Days overdue')
      expect(header.textContent).toContain('Balance')
      const [laura, importadora] = [
        ...root.querySelectorAll('[data-cobranza-fila]'),
      ].map((fila) => [...fila.children].map((cell) => cell.textContent.trim()))
      expect(laura[0]).toContain('Laura S.A.')
      expect(laura[0]).toContain('3 invoices')
      expect(laura[1]).toBe('40')
      expect(laura[3]).toBe(money(400, 'MXN'))
      expect(laura[4]).toBe(money(1500, 'MXN'))
      // Nothing overdue: the overdue column stays empty, not «$0.00».
      expect(importadora[3]).toBe('')
    })

    it('j/k move a focus the URL keeps; Enter opens it with a return to the same row', async () => {
      mount(Cobranza)
      await flush()
      press('j')
      expect(state2.route.query).toEqual({ cliente: 'Laura' })
      press('j')
      await flush()
      expect(state2.route.query).toEqual({ cliente: 'Importadora' })
      const focused = root.querySelector(
        '[data-row-key="Importadora:Tienda:MXN"]',
      )
      expect(focused.getAttribute('aria-selected')).toBe('false')
      expect(focused.className).toContain('bg-surface-gray-2')
      press('Enter')
      await flush()
      expect(state2.router.push).toHaveBeenCalledWith({
        name: 'CobranzaCliente',
        params: { customer: 'Importadora' },
        query: { company: 'Tienda', list: '/cobranza?cliente=Importadora' },
      })
    })

    it('a click focuses the row before opening it; a new-tab click keeps the link', async () => {
      mount(Cobranza)
      await flush()
      const link = root.querySelector(
        '[data-row-key="Importadora:Tienda:MXN"] a',
      )
      expect(link.getAttribute('href')).toBe(
        '/crm/cobranza/cliente/Importadora?company=Tienda&list=%2Fcobranza%3Fcliente%3DImportadora',
      )
      const newTab = new MouseEvent('click', {
        bubbles: true,
        cancelable: true,
        ctrlKey: true,
      })
      link.dispatchEvent(newTab)
      expect(newTab.defaultPrevented).toBe(false)
      expect(state2.router.push).not.toHaveBeenCalled()
      link.click()
      await flush()
      expect(state2.route.query).toEqual({ cliente: 'Importadora' })
      expect(state2.router.push.mock.calls[0][0].params).toEqual({
        customer: 'Importadora',
      })
    })

    it('x selects, r sends the selection, Esc clears it; a sheet or a field keeps its keys', async () => {
      mount(Cobranza)
      await flush()
      press('j')
      press('x')
      await flush()
      expect(root.querySelector('[data-cobranza-bulkbar]')).toBeTruthy()
      expect(
        root
          .querySelector('[data-row-key="Laura:Tienda:MXN"]')
          .getAttribute('aria-selected'),
      ).toBe('true')
      press('r')
      await flush()
      expect(root.querySelector('[data-sheet="bulk"]').dataset.rows).toBe('1')
      // A sheet is open (role=dialog in the real page): the list keys wait.
      const dialog = document.createElement('div')
      dialog.setAttribute('role', 'dialog')
      document.body.appendChild(dialog)
      press('j')
      expect(state2.route.query).toEqual({ cliente: 'Laura' })
      dialog.remove()
      press('Escape')
      await flush()
      expect(root.querySelector('[data-cobranza-bulkbar]')).toBeNull()
      const input = document.createElement('input')
      document.body.appendChild(input)
      press('j', {}, input)
      expect(state2.route.query).toEqual({ cliente: 'Laura' })
      input.remove()
    })

    it('p, l, $ and s open their sheet on the focused customer’s target invoice', async () => {
      mount(Cobranza)
      await flush()
      press('j')
      press('p')
      await flush()
      expect(root.querySelector('[data-sheet="promise"]').dataset.invoice).toBe(
        'SINV-Laura',
      )
      press('l')
      await flush()
      expect(root.querySelector('[data-sheet="call"]').dataset.invoice).toBe(
        'SINV-Laura',
      )
      press('$', { shiftKey: true })
      await flush()
      expect(
        root.querySelector('[data-sheet="payment"]').dataset.customer,
      ).toBe('Laura')
      press('s')
      await flush()
      expect(root.querySelector('[data-sheet="followup"]').dataset.focus).toBe(
        'followup',
      )
    })

    // Any navigation closes the open sheets (sheetHistory.js).
    it('opens its sheet once the address names the customer, never before', async () => {
      const { replace } = state2.router
      const usual = replace.getMockImplementation()
      let landed
      replace.mockImplementation((to) => {
        return new Promise((done) => (landed = () => done(usual(to))))
      })
      try {
        mount(Cobranza)
        await flush()
        press('j')
        press('p')
        await flush()
        expect(root.querySelector('[data-sheet="promise"]')).toBeNull()
        landed()
        await flush()
        expect(
          root.querySelector('[data-sheet="promise"]').dataset.invoice,
        ).toBe('SINV-Laura')
      } finally {
        replace.mockImplementation(usual)
      }
    })

    it('after a click on a chip, j takes the keyboard back to the list and Enter opens the row', async () => {
      mount(Cobranza)
      await flush()
      const chip = root.querySelector('[data-cobranza-aging] button')
      chip.focus()
      press('j', {}, chip)
      await flush()
      expect(document.activeElement.getAttribute('role')).toBe('listbox')
      press('Enter', {}, document.activeElement)
      await flush()
      expect(state2.router.push.mock.calls.at(-1)[0].params).toEqual({
        customer: 'Laura',
      })
      // On a focused button, Enter stays the button's.
      state2.router.push.mockClear()
      chip.focus()
      press('Enter', {}, chip)
      await flush()
      expect(state2.router.push).not.toHaveBeenCalledWith(
        expect.objectContaining({ name: 'CobranzaCliente' }),
      )
    })

    it('aging chips push a history entry; the list reloads from the URL', async () => {
      mount(Cobranza)
      await flush()
      const chip = [
        ...root.querySelectorAll('[data-cobranza-aging] button'),
      ].find((b) => b.textContent.includes('31–60'))
      expect(chip.textContent).toContain('2')
      chip.click()
      expect(state2.router.push).toHaveBeenCalledWith({
        query: { edad: '31-60' },
      })
      state2.route.query = { edad: '31-60' }
      await flush()
      expect(calls('get_queue').at(-1)).toMatchObject({
        aging: '31-60',
        start: 0,
      })
    })

    it('reloads quietly on a live change, and a visit back restores the loaded rows', async () => {
      sessionStorage.setItem(
        listMemoryKey({}),
        JSON.stringify({ top: 0, count: 60 }),
      )
      mount(Cobranza)
      await flush()
      expect(calls('get_queue')[0]).toMatchObject({ page_length: 60 })
      const live = state2.hub.watches.at(-1)
      expect(live.doctypes).toEqual([
        'Sales Invoice',
        'Payment Entry',
        'Dunning',
        'ToDo',
        'Comment',
      ])
      expect(live.options.minIntervalMs).toBeGreaterThanOrEqual(5000)
      press('j')
      live.refetch({ names: ['SINV-1'], full: false, reason: 'change' })
      await flush()
      expect(calls('get_queue')).toHaveLength(2)
      expect(state2.route.query).toEqual({ cliente: 'Laura' })
      expect(
        root.querySelector('[data-row-key="Laura:Tienda:MXN"]').className,
      ).toContain('bg-surface-gray-2')
    })

    it('lists its keys in the Alt+H sheet', async () => {
      mount(Cobranza)
      await flush()
      expect(pageShortcuts.value.contexts).toContain('list')
      expect(pageShortcuts.value.extra.map((s) => s.id)).toEqual(
        expect.arrayContaining([
          'cobranza.remind',
          'cobranza.promise',
          'cobranza.call',
          'cobranza.pay',
          'cobranza.assign',
          'cobranza.followup',
        ]),
      )
    })

    it('a phone gets its own app bar and what is owed in sight', async () => {
      state2.mobile.value = true
      mount(Cobranza)
      await flush()
      expect(
        root.querySelector('[data-cobranza-appbar]').textContent,
      ).toContain('Overdue')
      const summary = root.querySelector('[data-cobranza-summary]').textContent
      expect(summary).toContain('Not due yet')
      expect(root.querySelector('dl')).toBeNull()
    })
  })

  describe('Cobranza record as a power app', () => {
    beforeEach(() => {
      state2.route.name = 'CobranzaCliente'
      state2.route.query = {
        company: 'Tienda',
        list: '/cobranza?segment=todas',
      }
      state2.api.mockImplementation(async (method) => {
        if (method.endsWith('get_customer')) return RECORD
        if (method.endsWith('get_queue'))
          return { ...QUEUE, rows: [row('Laura'), row('Siguiente')] }
        return null
      })
    })

    it('j moves the focused invoice (in the URL); p promises on it', async () => {
      mount(CobranzaCliente, { customer: 'Laura' })
      await flush()
      press('j')
      await flush()
      expect(state2.route.query.factura).toBe('SINV-2')
      press('p')
      await flush()
      expect(root.querySelector('[data-sheet="promise"]').dataset.invoice).toBe(
        'SINV-2',
      )
    })

    it('each invoice opens as a shell record, never Desk (Shell D2)', async () => {
      mount(CobranzaCliente, { customer: 'Laura' })
      await flush()
      const rows = root.querySelectorAll('[data-invoice]')
      expect(rows.length).toBeGreaterThan(0)
      for (const row of rows)
        expect(row.querySelector('[data-invoice-open]')).not.toBeNull()
      expect(root.querySelector('a[href^="/app/sales-invoice"]')).toBeNull()
    })

    it('an action handed over by the list opens on its invoice and leaves the URL', async () => {
      state2.route.query = {
        company: 'Tienda',
        factura: 'SINV-2',
        accion: 'pagar',
      }
      mount(CobranzaCliente, { customer: 'Laura' })
      await flush()
      expect(root.querySelector('[data-sheet="payment"]').dataset.invoice).toBe(
        'SINV-2',
      )
      expect(state2.route.query).toEqual({
        company: 'Tienda',
        factura: 'SINV-2',
      })
    })

    it('back from a record opened from the list is a real history back', async () => {
      state2.route.query = {
        company: 'Tienda',
        list: '/cobranza?cliente=Laura&segment=todas',
      }
      window.history.replaceState(
        { back: '/cobranza?segment=todas&cliente=Laura' },
        '',
      )
      mount(CobranzaCliente, { customer: 'Laura' })
      await flush()
      press('Escape')
      expect(state2.router.back).toHaveBeenCalled()
      expect(state2.router.push).not.toHaveBeenCalled()
      window.history.replaceState({}, '')
      state2.router.back.mockClear()
      press('Escape')
      expect(state2.router.push).toHaveBeenCalledWith(
        '/cobranza?cliente=Laura&segment=todas',
      )
    })

    it('n opens the next customer and going back lands on them', async () => {
      mount(CobranzaCliente, { customer: 'Laura' })
      await flush()
      press('n')
      await flush()
      expect(calls('get_queue')[0]).toMatchObject({ segment: 'todas' })
      expect(state2.router.push).toHaveBeenCalledWith({
        name: 'CobranzaCliente',
        params: { customer: 'Siguiente' },
        query: {
          company: 'Tienda',
          list: '/cobranza?segment=todas&cliente=Siguiente',
        },
      })
    })

    it('offers ERPNext’s statement of account to who may read it', async () => {
      state2.api.mockImplementation(async (method) =>
        method.endsWith('get_customer')
          ? { ...RECORD, capabilities: { ...CAPS, statement: true } }
          : null,
      )
      mount(CobranzaCliente, { customer: 'Laura' })
      await flush()
      const open = [
        ...root.querySelectorAll('[data-record-actions] button'),
      ].find((b) => b.textContent.trim() === 'Statement of account')
      open.click()
      await flush()
      expect(
        root.querySelector('[data-sheet="statement"]').dataset.customer,
      ).toBe('Laura')
    })

    it('a phone gets the focused invoice’s actions at the thumb', async () => {
      state2.mobile.value = true
      mount(CobranzaCliente, { customer: 'Laura' })
      await flush()
      const bar = root.querySelector('[data-cobranza-actionbar]')
      // The bar names the invoice by its date, never by its folio.
      expect(bar.textContent).toContain(formatDay('2026-09-01'))
      expect(bar.textContent).not.toContain('SINV-1')
      const buttons = [...bar.querySelectorAll('button')]
      expect(buttons.length).toBe(4)
      expect(buttons.filter((b) => b.dataset.primary === 'true')).toEqual([
        buttons[0],
      ])
    })
  })

  describe('Cobranza «Deshacer»', () => {
    it('a saved promise offers its undo; undo asks the server and reloads', async () => {
      const reload = vi.fn()
      state2.api.mockResolvedValue({ todo: 'TODO-1', restored: [] })
      const undo = useCobranzaUndo({ reload })
      undo.promiseSaved({ todo: 'TODO-1', invoice: 'SINV-1' })
      const [message, options] = state2.toast.success.mock.calls.at(-1)
      expect(message).toBe('Promise saved')
      expect(options.action.label).toBe('Undo')
      await options.action.onClick()
      await flush()
      const [method, args] = state2.api.mock.calls.at(-1)
      expect(method).toBe(`${ACTIONS}.undo_promise`)
      expect(args).toMatchObject({ todo: 'TODO-1' })
      expect(args.request_id).toBeTruthy()
      expect(reload).toHaveBeenCalled()
    })

    it('a payment the worker may not cancel is never offered an undo', () => {
      const undo = useCobranzaUndo({ reload: vi.fn() })
      undo.paymentSaved({ payment_entry: 'PE-1', can_cancel: false })
      expect(state2.toast.success.mock.calls.at(-1)).toEqual([
        'Payment PE-1 registered',
      ])
    })

    it('a follow-up undo puts back the previous collector and day', async () => {
      state2.api.mockResolvedValue({})
      const undo = useCobranzaUndo({ reload: vi.fn() })
      undo.followupSaved(
        {
          customer: 'Laura',
          previous: { collector: 'ana@x', date: '2026-10-01' },
        },
        'Follow-up saved: Yo',
      )
      await state2.toast.success.mock.calls.at(-1)[1].action.onClick()
      const [method, args] = state2.api.mock.calls.at(-1)
      expect(method).toBe(`${ACTIONS}.set_followup`)
      expect(args).toMatchObject({
        customer: 'Laura',
        collector: 'ana@x',
        date: '2026-10-01',
        undo: 1,
      })
    })
  })
})
