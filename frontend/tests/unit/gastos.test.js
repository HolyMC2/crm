import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { recoveryModule } from '../../src/utils/shellRoutes.js'
import {
  bankSide,
  bankUrl,
  createTo,
  dueLabel,
  needsRate,
  needsReference,
  normalizeChip,
  normalizeSegment,
  orderBillsRoute,
  paidLabel,
  partlyPaid,
  keptPayment,
  payBill,
  paying,
  payMissing,
  pendingPayment,
  queueQuery,
  RESEND_MS,
  paidSince,
  paymentReadFrom,
  sendPayment,
  sendUndo,
  statusLabel,
} from '../../src/composables/useGastos.js'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createApp, h, nextTick, ref } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import Gastos from '@/pages/Gastos.vue'
import GastoEmpleado from '@/pages/GastoEmpleado.vue'
import XmlForBillSheet from '@/components/gastos/XmlForBillSheet.vue'
import {
  forgetPayOptions,
  gastosBoot,
  normalizeSegment as normalizeSegment2,
  visibleSegments,
} from '@/composables/useGastos'
import {
  advanceText,
  claimApproverOptions,
  claimBack,
  claimChips,
  claimMissing,
  claimRows,
  claimsSegmentShown,
  claimTypeOptions,
  claimTypesToSetUp,
  defaultSegment,
  isAutomationAccount,
  nextClaim,
  normalizeClaimChip,
  normalizeScope,
  pendingOperation,
  reimburseMissing,
  rowAmount,
  runOnce,
  sameDecision,
  stateChipTone,
  stateLabel,
} from '@/composables/useGastosEmpleados'
import { referenceTarget } from '@/composables/usePendientes'
import { accesos } from '@/composables/useHoy'
import GastoFactura from '@/pages/GastoFactura.vue'
import PayDialog from '@/components/gastos/PayDialog.vue'
import { listKey, readCachedList } from '@/utils/listCache'
import { toast } from 'frappe-ui'
import {
  registrationOf,
  registrations,
  upsertRegistration,
} from '@/composables/gastosRegistrations'
import {
  REGISTRATION_CHANGED,
  REGISTRATION_EVENT,
  billRefusals,
  registerInBackground,
  startBilling,
  watchRegistrations,
} from '@/composables/useBillRegistrations'
import { useStubs } from './helpers/mockSwitch.js'

vi.mock('frappe-ui', async () => {
  const base = await (
    await import('./helpers/frappeUi.js')
  ).frappeUi([
    'Badge',
    'Button',
    'Dialog',
    'FormControl',
    'TextInput',
    'call',
    'createResource',
    'toast',
  ])
  return (await import('./helpers/mockSwitch.js')).switchable(
    {
      gastosEmpleados: async (importOriginal) => ({
        ...(await importOriginal()),
        toast: Object.assign(vi.fn(), {
          success: vi.fn(),
          error: vi.fn(),
          dismiss: vi.fn(),
        }),
      }),
      gastosPages: async (importOriginal) => ({
        ...(await importOriginal()),
        toast: Object.assign(vi.fn(), {
          success: vi.fn(),
          error: vi.fn(),
          dismiss: vi.fn(),
        }),
      }),
      gastosPaymentDates: () => ({
        FormControl: {
          props: ['modelValue', 'label', 'options', 'type', 'disabled', 'max'],
          emits: ['update:modelValue'],
          setup: (props) => () =>
            h(
              'label',
              { 'data-label': props.label },
              String(props.modelValue ?? ''),
            ),
        },
      }),
    },
    () => base,
  )
})

describe('gastos', () => {
  beforeAll(() => useStubs('gastos'))

  describe('Gastos queues', () => {
    it('offers «Nueva factura» on Por registrar only, to whom may create a bill, with the way back', () => {
      const caps = { read: true, create: true }
      expect(createTo('por-registrar', caps)).toEqual({
        path: '/documentos/facturas-proveedor/nuevo',
        query: {
          return_to: '/crm/gastos?segment=por-registrar',
          return_label: 'Gastos',
        },
      })
      expect(createTo('por-pagar', caps)).toBeNull()
      expect(createTo('empleados', caps)).toBeNull()
      expect(createTo('por-registrar', { read: true })).toBeNull()
      expect(createTo('por-registrar', undefined)).toBeNull()
    })
    it('keeps unknown segments on Por pagar and chips on Por pagar only', () => {
      expect(normalizeSegment('por-registrar')).toBe('por-registrar')
      expect(normalizeSegment('x')).toBe('por-pagar')
      expect(normalizeSegment(undefined)).toBe('por-pagar')
      expect(normalizeChip('por-pagar', 'vencidas')).toBe('vencidas')
      expect(normalizeChip('por-pagar', 'otra')).toBe('')
      expect(normalizeChip('por-registrar', 'vencidas')).toBe('')
    })
    it('reopens the same list: segment, chip, search, or one order', () => {
      expect(
        queueQuery({ segment: 'por-pagar', chip: 'vencidas', q: 'luz' }),
      ).toEqual({
        chip: 'vencidas',
        q: 'luz',
      })
      expect(queueQuery({ segment: 'por-registrar' })).toEqual({
        segment: 'por-registrar',
      })
      expect(
        queueQuery({ segment: 'por-registrar', chip: 'x', po: 'PO-1' }),
      ).toEqual({
        po: 'PO-1',
      })
      expect(orderBillsRoute('PO-1')).toEqual({
        name: 'Gastos',
        query: { po: 'PO-1' },
      })
    })
    it('a refused Gastos recovers into Gastos, not Ventas', () => {
      expect(recoveryModule('/gastos/factura/PI-1')).toBe('gastos')
      expect(recoveryModule('/gastos?chip=vencidas')).toBe('gastos')
    })
  })

  describe('bill wording', () => {
    const bill = { docstatus: 1, total: 1000, currency: 'MXN' }
    it('says how much is paid of the total', () => {
      expect(paidLabel({ ...bill, paid: 0, outstanding_amount: 1000 })).toMatch(
        /^Nothing paid of/,
      )
      const partly = paidLabel({ ...bill, paid: 400, outstanding_amount: 600 })
      expect(partly).toMatch(/^Paid .*400.* of .*1,000/)
      expect(paidLabel({ ...bill, paid: 1000, outstanding_amount: 0 })).toMatch(
        /^Paid in full/,
      )
      expect(paidLabel({ docstatus: 0, total: 5 })).toBe('')
    })
    it('counts due days against the site today', () => {
      expect(dueLabel('2026-10-07', '2026-10-06')).toBe('Due tomorrow')
      expect(dueLabel('2026-10-06', '2026-10-06')).toBe('Due today')
      expect(dueLabel('2026-10-05', '2026-10-06')).toBe(
        'Overdue since yesterday',
      )
      expect(dueLabel('2026-10-01', '2026-10-06')).toBe('Overdue 5 days')
      expect(dueLabel('2026-10-16', '2026-10-06')).toBe('Due in 10 days')
      expect(dueLabel('', '2026-10-06')).toBe('')
    })
    it('names the state a worker acts on', () => {
      expect(statusLabel({ docstatus: 0 })).toBe('Draft')
      expect(statusLabel({ docstatus: 1, outstanding_amount: 0 })).toBe('Paid')
      expect(
        statusLabel({ docstatus: 1, outstanding_amount: 5, overdue: true }),
      ).toBe('Overdue')
      expect(
        statusLabel({ docstatus: 1, outstanding_amount: 5, paid: 1 }),
      ).toBe('Partly paid')
      expect(
        statusLabel({ docstatus: 1, outstanding_amount: 5, on_hold: true }),
      ).toBe('On hold')
    })
    it('hands the bank side to Contador with the way back to this bill', () => {
      const url = new URL(bankUrl('PE-1', 'PI 1'), 'https://x.invalid')
      expect(url.pathname).toBe('/contador/bancos')
      expect(url.searchParams.get('review')).toBe('PE-1')
      expect(url.searchParams.get('return_to')).toBe(
        '/crm/gastos/factura/PI%201',
      )
    })
  })

  describe('Pagar form', () => {
    const options = {
      accounts: [
        { account: 'Banco - X', type: 'Bank' },
        { account: 'Caja - X', type: 'Cash' },
      ],
    }
    it('asks a transfer number for the bank, not for cash', () => {
      expect(needsReference(options.accounts[0])).toBe(true)
      expect(needsReference(options.accounts[1])).toBe(false)
      const form = {
        account: 'Banco - X',
        amount: 400,
        reference_no: '',
        reference_date: '2026-10-06',
        posting_date: '2026-10-06',
      }
      expect(payMissing(form, options)).toEqual(['reference_no'])
      expect(payMissing({ ...form, account: 'Caja - X' }, options)).toEqual([])
      expect(
        payMissing({ account: 'Otra', amount: 0, reference_date: '' }, options),
      ).toEqual(['account', 'amount', 'reference_date', 'posting_date'])
    })
    it('a bill owed in dollars paid from a peso account needs the rate and shows the bank side', () => {
      const foreign = {
        currency: 'USD',
        company_currency: 'MXN',
        exchange_rate: { from: 'USD', to: 'MXN', rate: 18.5 },
        accounts: [
          { account: 'Banco - X', type: 'Bank', currency: 'MXN' },
          { account: 'Dólares - X', type: 'Bank', currency: 'USD' },
        ],
      }
      const form = {
        account: 'Banco - X',
        amount: '100',
        reference_no: 'TRF-1',
        reference_date: '2026-10-06',
        posting_date: '2026-10-06',
        exchange_rate: '',
      }
      expect(needsRate(foreign.accounts[0], foreign)).toBe(true)
      expect(needsRate(foreign.accounts[1], foreign)).toBe(false)
      expect(needsRate(options.accounts[0], options)).toBe(false)
      expect(payMissing(form, foreign)).toEqual(['exchange_rate'])
      expect(bankSide(form, foreign)).toBeNull()
      const typed = { ...form, exchange_rate: '19' }
      expect(payMissing(typed, foreign)).toEqual([])
      expect(bankSide(typed, foreign)).toEqual({
        amount: 1900,
        currency: 'MXN',
      })
      expect(bankSide({ ...typed, account: 'Dólares - X' }, foreign)).toBeNull()
    })
  })

  describe('one payment per tap', () => {
    beforeEach(() => sessionStorage.clear())
    // Storage full or blocked by policy: every write throws, nothing is kept.
    const refusingStorage = () => ({
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError')
      },
      removeItem: () => {},
    })
    const form = {
      account: 'Banco - X',
      amount: '400',
      reference_no: ' TRF-1 ',
      reference_date: '2026-10-06',
    }
    it('an unknown outcome keeps the request id; the retry asks about the same payment', async () => {
      const offline = Object.assign(new Error('x'), { offline: true })
      const api = vi.fn().mockRejectedValueOnce(offline).mockResolvedValueOnce({
        payment_entry: 'PE-1',
        outstanding_amount: 600,
      })
      await expect(payBill(api, 'PI-1', form)).rejects.toBe(offline)
      const kept = pendingPayment('PI-1')
      expect(kept.data).toEqual({
        name: 'PI-1',
        account: 'Banco - X',
        amount: 400,
        reference_no: 'TRF-1',
        reference_date: '2026-10-06',
        exchange_rate: 0,
      })
      // The worker changed the amount meanwhile: the pending payment still wins.
      const result = await payBill(api, 'PI-1', { ...form, amount: '999' })
      expect(result.payment_entry).toBe('PE-1')
      expect(api.mock.calls[1][1].request_id).toBe(
        api.mock.calls[0][1].request_id,
      )
      expect(api.mock.calls[1][1].amount).toBe(400)
      expect(pendingPayment('PI-1')).toBeNull()
    })
    it('a definite refusal forgets the attempt', async () => {
      const refused = Object.assign(new Error('closed'), { status: 417 })
      const api = vi.fn().mockRejectedValue(refused)
      await expect(payBill(api, 'PI-2', form)).rejects.toBe(refused)
      expect(pendingPayment('PI-2')).toBeNull()
    })
    it('a lost answer at the tap is asked again with the same request id, «Pagando…» until the server says', async () => {
      vi.useFakeTimers()
      try {
        const offline = Object.assign(new Error('x'), { offline: true })
        const api = vi
          .fn()
          .mockRejectedValueOnce(offline)
          .mockRejectedValueOnce(offline)
          .mockResolvedValueOnce({
            name: 'PI-3',
            payment_entry: 'PE-3',
            outstanding_amount: 600,
          })
        const outcome = sendPayment(api, 'PI-3', form, {
          owed: 1000,
          currency: 'MXN',
        })
        expect(paying.get('PI-3')).toEqual({
          kind: 'pay',
          amount: 400,
          currency: 'MXN',
          after: 600,
        })
        await vi.advanceTimersByTimeAsync(RESEND_MS[0])
        expect(paying.has('PI-3')).toBe(true)
        await vi.advanceTimersByTimeAsync(RESEND_MS[1])
        const answer = await outcome
        expect(answer).toMatchObject({ bill: 'PI-3', status: 'done' })
        const ids = api.mock.calls.map(([, args]) => args.request_id)
        expect(ids).toHaveLength(3)
        expect(new Set(ids).size).toBe(1)
        expect(paying.has('PI-3')).toBe(false)
        expect(pendingPayment('PI-3')).toBeNull()
      } finally {
        vi.useRealTimers()
      }
    })
    it("storage refused: the resends still carry the tap's one request id", async () => {
      vi.useFakeTimers()
      const storage = globalThis.sessionStorage
      vi.stubGlobal('sessionStorage', refusingStorage())
      try {
        const offline = Object.assign(new Error('x'), { offline: true })
        const api = vi
          .fn()
          .mockRejectedValueOnce(offline)
          .mockRejectedValueOnce(offline)
          .mockResolvedValueOnce({
            name: 'PI-5',
            payment_entry: 'PE-5',
            outstanding_amount: 0,
          })
        const outcome = sendPayment(api, 'PI-5', form, { owed: 400 })
        await vi.advanceTimersByTimeAsync(RESEND_MS[0] + RESEND_MS[1])
        expect((await outcome).status).toBe('done')
        const ids = api.mock.calls.map(([, args]) => args.request_id)
        expect(ids).toHaveLength(3)
        expect(new Set(ids).size).toBe(1)
      } finally {
        vi.stubGlobal('sessionStorage', storage)
        vi.useRealTimers()
      }
    })
    it('storage refused and still no answer: «Comprobar resultado» asks about the same payment', async () => {
      vi.useFakeTimers()
      const storage = globalThis.sessionStorage
      vi.stubGlobal('sessionStorage', refusingStorage())
      try {
        const offline = Object.assign(new Error('x'), { offline: true })
        const api = vi.fn().mockRejectedValue(offline)
        const outcome = sendPayment(api, 'PI-6', form, { owed: 400 })
        await vi.advanceTimersByTimeAsync(
          RESEND_MS.reduce((sum, ms) => sum + ms, 0),
        )
        expect((await outcome).status).toBe('unknown')
        expect(pendingPayment('PI-6').request_id).toBe(
          api.mock.calls[0][1].request_id,
        )
      } finally {
        vi.stubGlobal('sessionStorage', storage)
        vi.useRealTimers()
      }
    })
    it('«Deshacer» of a credit lost on the way is sent again with the same request id', async () => {
      vi.useFakeTimers()
      try {
        const offline = Object.assign(new Error('x'), { offline: true })
        const api = vi
          .fn()
          .mockRejectedValueOnce(offline)
          .mockResolvedValueOnce({ name: 'PI-7' })
        const answer = sendUndo(api, {
          name: 'PI-7',
          payment_entry: 'ACC-JV-1',
          credit: { doctype: 'Journal Entry', voucher: 'ACC-JV-1' },
        })
        expect(paying.get('PI-7')).toEqual({ kind: 'undo' })
        await vi.advanceTimersByTimeAsync(RESEND_MS[0])
        expect((await answer).status).toBe('done')
        expect(api).toHaveBeenCalledTimes(2)
        const [first, second] = api.mock.calls
        expect(first[0]).toBe('doco.workspaces.factura_compra.undo_credit')
        expect(second[1].request_id).toBe(first[1].request_id)
        // A second «Deshacer» of the same voucher is its own request.
        api.mockResolvedValueOnce({ name: 'PI-7' })
        await sendUndo(api, {
          name: 'PI-7',
          payment_entry: 'ACC-JV-1',
          credit: { doctype: 'Journal Entry', voucher: 'ACC-JV-1' },
        })
        expect(api.mock.calls[2][1].request_id).not.toBe(first[1].request_id)
      } finally {
        vi.useRealTimers()
      }
    })
    it('a read that started before a payment here ended misses it', async () => {
      const api = vi.fn()
      let answer
      api.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
      const before = paymentReadFrom()
      const outcome = sendPayment(api, 'PI-8', form, { owed: 1000 })
      expect(paidSince('PI-8', before)).toBe(true)
      expect(paidSince('PI-9', before)).toBe(false)
      await vi.waitFor(() => expect(api).toHaveBeenCalled())
      answer({ name: 'PI-8', payment_entry: 'PE-8', outstanding_amount: 600 })
      await outcome
      expect(paidSince('PI-8', before)).toBe(true)
      expect(paidSince('PI-8', paymentReadFrom())).toBe(false)
    })
    it('still no answer: the payment stays pending for «Comprobar resultado»', async () => {
      vi.useFakeTimers()
      try {
        const offline = Object.assign(new Error('x'), { offline: true })
        const api = vi.fn().mockRejectedValue(offline)
        const outcome = sendPayment(api, 'PI-4', form, { owed: 400 })
        await vi.advanceTimersByTimeAsync(
          RESEND_MS.reduce((sum, ms) => sum + ms, 0),
        )
        const answer = await outcome
        expect(answer.status).toBe('unknown')
        expect(api).toHaveBeenCalledTimes(RESEND_MS.length + 1)
        expect(pendingPayment('PI-4').request_id).toBe(
          api.mock.calls[0][1].request_id,
        )
        expect(keptPayment('PI-4').form.amount).toBe('400')
      } finally {
        vi.useRealTimers()
      }
    })
  })

  describe('Gastos row: paid words only when part is paid', () => {
    const bill = { docstatus: 1, total: 1000, currency: 'MXN' }
    it('is false with nothing paid, all paid, or a draft', () => {
      expect(partlyPaid({ ...bill, paid: 0, outstanding_amount: 1000 })).toBe(
        false,
      )
      expect(partlyPaid({ ...bill, paid: 1000, outstanding_amount: 0 })).toBe(
        false,
      )
      expect(partlyPaid({ docstatus: 0, paid: 5, outstanding_amount: 5 })).toBe(
        false,
      )
    })
    it('is true when some but not all is paid', () => {
      expect(partlyPaid({ ...bill, paid: 400, outstanding_amount: 600 })).toBe(
        true,
      )
    })
  })
})

describe('gastosSheetStrings', () => {
  beforeAll(() => useStubs('gastosSheetStrings'))

  // The words the «Nuevo gasto» sheet and the «Nueva factura» door add: each one
  // has its es-MX entry in the CRM catalogue (Spanish first: nobody on the shop
  // floor reads English).
  const here = dirname(fileURLToPath(import.meta.url))

  const po = readFileSync(resolve(here, '../../../crm/locale/es.po'), 'utf8')

  function entry(msgid) {
    const esc = msgid.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    return po.match(new RegExp(`msgid "${esc}"\\nmsgstr "([^"]+)"`))?.[1]
  }

  describe('the expense sheet reads in Spanish', () => {
    it.each([
      ['Replace the photo', 'Cambiar la foto'],
      ['Choose a file', 'Elegir archivo'],
      ['The expense', 'El gasto'],
      ['Save as draft', 'Guardar borrador'],
      ['No receipt photo yet', 'Sin foto del ticket'],
      ['{0} wrote it down', 'Lo anotó {0}'],
      ['Receipt number (optional)', 'Folio del comprobante (opcional)'],
      ['{0} to reimburse', '{0} por reembolsar'],
      [
        'When your accountant sets up the expense types, this screen fills in as usual.',
        'Cuando tu contador configure los tipos de gasto, esta pantalla se llena como siempre.',
      ],
      [
        '{0} expense types still have no account in {1}: they cannot be used until someone sets them up.',
        '{0} tipos de gasto todavía no tienen cuenta en {1}: no se pueden usar hasta que alguien los configure.',
      ],
      [
        'Only {0} can approve your expenses.',
        'Solo {0} puede aprobar tus gastos.',
      ],
      ['New bill', 'Nueva factura'],
      ['Back to {0}', 'Volver a {0}'],
      // «Revisar precios» on a bill or an order (bolt and «En el almacén»).
      ['Review prices', 'Revisar precios'],
      [
        'What it cost against what you sell it for',
        'Lo que costó contra lo que lo vendes',
      ],
    ])('«%s»', (msgid, spanish) => {
      expect(entry(msgid)).toBe(spanish)
    })
  })
})

// Gastos «De empleados»: the pure helpers, the queue and the claim record with
// a mocked doco.workspaces.claims transport.
describe('gastosEmpleados', () => {
  beforeAll(() => useStubs('gastosEmpleados'))

  const BILLS = { read: true, submit: true, pay: true }

  const claimsOn = (extra = {}) => ({
    enabled: true,
    file: true,
    decide: false,
    reimburse: false,
    chips: ['mios'],
    employee: { name: 'HR-EMP-1', employee_name: 'Juana' },
    ...extra,
  })

  describe('which lists a worker sees', () => {
    it('bill readers keep Por pagar; a claim-only employee lands on De empleados', () => {
      const both = { capabilities: BILLS, claims: claimsOn() }
      const claimOnly = { capabilities: { read: false }, claims: claimsOn() }
      expect(defaultSegment(both)).toBe('por-pagar')
      expect(defaultSegment(claimOnly)).toBe('empleados')
      expect(visibleSegments(claimOnly).map((s) => s.value)).toEqual([
        'empleados',
      ])
      expect(visibleSegments(both).map((s) => s.value)).toEqual([
        'por-pagar',
        'por-registrar',
        'empleados',
      ])
      expect(normalizeSegment2('por-pagar', claimOnly)).toBe('empleados')
      expect(normalizeSegment2('empleados', both)).toBe('empleados')
      expect(normalizeSegment2(undefined)).toBe('por-pagar')
    })

    it('without HRMS the segment stays to explain why; an accountant never sees it', () => {
      const noHrms = {
        capabilities: BILLS,
        claims: { enabled: false, code: 'no_hrms' },
      }
      const accountant = {
        capabilities: BILLS,
        claims: { enabled: false, code: 'no_employee' },
      }
      expect(claimsSegmentShown(noHrms)).toBe(true)
      expect(claimsSegmentShown(accountant)).toBe(false)
      expect(visibleSegments(accountant).map((s) => s.value)).not.toContain(
        'empleados',
      )
    })

    it('chips follow the service; the scope only for Por aprobar', () => {
      const decider = claimsOn({ chips: ['mios', 'por-aprobar', 'adelantos'] })
      expect(claimChips(decider).map((c) => c.value)).toEqual([
        'mios',
        'por-aprobar',
        'adelantos',
      ])
      expect(normalizeClaimChip('por-reembolsar', decider)).toBe('')
      expect(normalizeClaimChip('por-aprobar', decider)).toBe('por-aprobar')
      expect(normalizeScope('por-aprobar', 'all')).toBe('all')
      expect(normalizeScope('mios', 'all')).toBe('')
    })
  })

  describe('claim states in shop words', () => {
    beforeEach(() => {
      window.__ = (text, values) =>
        String(text).replace(/{(\d+)}/g, (match, i) => values?.[i] ?? match)
    })
    const row = (extra) => ({
      currency: 'MXN',
      total: 300,
      advance: 0,
      ...extra,
    })
    it("a claim is «Pagado», never the bills' «Pagada»: its own translation context", () => {
      const seen = []
      window.__ = (text, values, context) => {
        seen.push([text, context])
        return text
      }
      stateLabel(row({ state: 'paid' }))
      stateLabel(row({ state: 'cancelled' }))
      expect(seen).toEqual([
        ['Paid', 'Gastos de empleados'],
        ['Cancelled', 'Gastos de empleados'],
      ])
    })
    it('names who decides, what is still owed and how it was settled', () => {
      expect(
        stateLabel(row({ state: 'to_approve', approver_name: 'Ana' })),
      ).toBe('To approve · Ana')
      expect(stateLabel(row({ state: 'to_fix' }))).toBe('To correct')
      expect(stateLabel(row({ state: 'to_reimburse' }))).toBe(
        'Approved · to reimburse',
      )
      expect(
        stateLabel(row({ state: 'partly_reimbursed', reimbursed: 100 })),
      ).toMatch(/Reimbursed .*100.* of .*300/)
      expect(stateLabel(row({ state: 'by_advance', mine: true }))).toBe(
        'Discounted from your advance',
      )
      expect(stateLabel(row({ state: 'by_advance' }))).toBe(
        'Discounted from the advance',
      )
      expect(stateLabel(row({ state: 'rejected' }))).toBe('Rejected')
      expect(
        rowAmount(row({ state: 'partly_reimbursed', outstanding: 200 })),
      ).toBe(200)
      expect(rowAmount(row({ state: 'to_approve' }))).toBe(300)
      expect(advanceText({ remaining: 200, currency: 'MXN' }, true)).toMatch(
        /Discounted from your advance · .*200.* left/,
      )
    })
  })

  describe('the way back and the next claim', () => {
    it('a caller with return_to gets «Volver a …»; else the list it came from', () => {
      expect(
        claimBack({ return_to: '/crm/pendientes', return_label: 'Pendientes' }),
      ).toEqual({
        href: '/crm/pendientes',
        route: '/pendientes',
        label: 'Pendientes',
      })
      expect(claimBack({ return_to: 'https://evil.invalid/x' }).label).toBe(
        'Gastos',
      )
      expect(
        claimBack({ list: '/gastos?segment=empleados&chip=por-aprobar' }).route,
      ).toBe('/gastos?segment=empleados&chip=por-aprobar')
      expect(claimBack({}).route).toBe('/gastos?segment=empleados')
    })

    it('«Siguiente» follows the same chip and skips decided claims', async () => {
      const api = vi.fn(async () => ({
        chip: 'por-aprobar',
        rows: [
          { doctype: 'Expense Claim', name: 'HR-EXP-1', state: 'to_approve' },
          { doctype: 'Expense Claim', name: 'HR-EXP-2', state: 'to_reimburse' },
          { doctype: 'Expense Claim', name: 'HR-EXP-3', state: 'to_approve' },
        ],
      }))
      const list = '/gastos?segment=empleados&chip=por-aprobar&scope=mine'
      expect(await nextClaim(api, list, 'HR-EXP-1')).toBe('HR-EXP-3')
      expect(api.mock.calls[0][1]).toMatchObject({
        chip: 'por-aprobar',
        scope: 'mine',
      })
      expect(await nextClaim(api, '/gastos?segment=por-pagar', 'X')).toBeNull()
      // «Míos» waits on no step of the reader's: nothing is read for it.
      expect(
        await nextClaim(api, '/gastos?segment=empleados&chip=mios', 'X'),
      ).toBeNull()
      expect(api).toHaveBeenCalledTimes(1)
    })

    it('Pendientes opens bills and expenses in Gastos and comes back', () => {
      expect(
        referenceTarget({
          reference_type: 'Expense Claim',
          reference_name: 'HR-EXP-1',
        }),
      ).toEqual({
        to: {
          name: 'GastoEmpleado',
          params: { name: 'HR-EXP-1' },
          query: { return_to: '/crm/pendientes', return_label: 'Pendientes' },
        },
      })
      expect(
        referenceTarget({
          reference_type: 'Purchase Invoice',
          reference_name: 'PI-1',
        }).to.name,
      ).toBe('GastoFactura')
    })

    it('Hoy offers «File an expense» to whoever may file one', () => {
      const boot = {
        modules: {
          gastos: {
            enabled: true,
            capabilities: { claims: true, claim: true },
          },
        },
      }
      const items = accesos(boot)
      expect(items.map((item) => item.key)).toEqual(['gastos.claim'])
      expect(items[0].to).toContain('nuevo=1')
    })
  })

  describe('what blocks a step', () => {
    it('sending needs the photo and the approver; reimbursing needs a bank reference', () => {
      const form = {
        expense_type: 'Taxi',
        amount: '300',
        expense_date: '2026-10-13',
      }
      expect(claimMissing(form)).toEqual([])
      expect(claimMissing(form, { sending: true })).toEqual([
        'approver',
        'photo',
      ])
      expect(
        claimMissing(
          { ...form, approver: 'ana' },
          { sending: true, photos: 1 },
        ),
      ).toEqual([])
      const options = {
        accounts: [
          { account: 'Banco', type: 'Bank' },
          { account: 'Caja chica', type: 'Cash' },
        ],
      }
      expect(
        reimburseMissing(
          {
            account: 'Banco',
            amount: 100,
            reference_date: 'x',
            posting_date: 'x',
          },
          options,
        ),
      ).toEqual(['reference_no'])
      expect(
        reimburseMissing(
          {
            account: 'Caja chica',
            amount: 100,
            reference_date: 'x',
            posting_date: 'x',
          },
          options,
        ),
      ).toEqual([])
      expect(
        reimburseMissing({ account: 'Cajón', amount: 100 }, options),
      ).toEqual(['account', 'reference_date', 'posting_date'])
    })

    it('an unknown outcome keeps the request id; any answer ends it', async () => {
      sessionStorage.clear()
      const lost = Object.assign(new Error('x'), { offline: true })
      const api = vi
        .fn()
        .mockRejectedValueOnce(lost)
        .mockResolvedValueOnce({ ok: true })
      await expect(
        runOnce(api, 'reimburse', 'reimburse:HR-EXP-1', { amount: 100 }),
      ).rejects.toBe(lost)
      const kept = pendingOperation('reimburse:HR-EXP-1')
      expect(kept.data).toEqual({ amount: 100 })
      // The retry replays the same id and payload, even if the form changed.
      await runOnce(api, 'reimburse', 'reimburse:HR-EXP-1', { amount: 999 })
      expect(api.mock.calls[1][1]).toEqual({
        request_id: kept.request_id,
        amount: 100,
      })
      expect(pendingOperation('reimburse:HR-EXP-1')).toBeNull()
    })

    it('a different pending decision is never replayed as this one', async () => {
      sessionStorage.clear()
      const lost = Object.assign(new Error('x'), { offline: true })
      const api = vi.fn().mockRejectedValueOnce(lost)
      const reject = { name: 'HR-EXP-1', decision: 'reject', reason: 'No' }
      await expect(
        runOnce(api, 'decide', 'decide:HR-EXP-1', reject),
      ).rejects.toBe(lost)
      const approve = { name: 'HR-EXP-1', decision: 'approve', reason: '' }
      const error = await runOnce(api, 'decide', 'decide:HR-EXP-1', approve, {
        same: sameDecision(approve),
      }).catch((e) => e)
      expect(error.pendingOther.data).toEqual(reject)
      expect(api).toHaveBeenCalledTimes(1)
      expect(pendingOperation('decide:HR-EXP-1').data).toEqual(reject)
    })
  })

  describe('the new-expense choices', () => {
    it('offers only the types with their account, never a «needs setup» option', () => {
      const types = [
        { value: 'Taxi', label: 'Taxi', ready: true, reason: null },
        { value: 'Food', label: 'Food', ready: false, reason: 'no account' },
      ]
      expect(claimTypeOptions(types)).toEqual([
        { value: 'Taxi', label: 'Taxi', meta: '' },
      ])
      expect(claimTypesToSetUp(types).map((t) => t.value)).toEqual(['Food'])
      expect(claimTypeOptions(undefined)).toEqual([])
      expect(claimTypesToSetUp(undefined)).toEqual([])
    })

    it('never lists a bot among the approvers and keeps the people', () => {
      const options = claimApproverOptions([
        {
          user: 'playwright-bot@docomexico.com',
          full_name: 'Bot Playwright',
        },
        { user: 'ana@example.test', full_name: 'Ana', puesto: 'Encargada' },
      ])
      expect(options).toEqual([
        { value: 'ana@example.test', label: 'Ana', meta: 'Encargada' },
      ])
      expect(isAutomationAccount('playwright-bot@docomexico.com')).toBe(true)
      expect(
        isAutomationAccount({ user: 'contabot@x.test', full_name: 'Contabot' }),
      ).toBe(false)
      expect(
        isAutomationAccount({ user: 'marco@x.test', full_name: 'Marco' }),
      ).toBe(false)
    })

    it('builds the payload save_claim takes', () => {
      expect(
        claimRows({
          expense_type: 'Taxi',
          amount: '300.50',
          expense_date: '2026-10-13',
          description: '  Al banco ',
        }),
      ).toEqual([
        {
          expense_type: 'Taxi',
          amount: 300.5,
          expense_date: '2026-10-13',
          description: 'Al banco',
        },
      ])
    })

    it('gives each claim state its StatusChip tone', () => {
      expect(stateChipTone(claim({ state: 'to_approve' }))).toBe('info')
      expect(stateChipTone(claim({ state: 'rejected' }))).toBe('danger')
      expect(stateChipTone(claim({ state: 'paid' }))).toBe('success')
      expect(stateChipTone(claim({ state: 'draft' }))).toBe('warning')
    })
  })

  const calls = []

  let answers

  const flush = async () => {
    for (let i = 0; i < 8; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  const claim = (extra = {}) => ({
    doctype: 'Expense Claim',
    name: 'HR-EXP-1',
    employee: 'HR-EMP-1',
    employee_name: 'Juana Pérez',
    company: 'Doco',
    date: '2026-10-13',
    currency: 'MXN',
    claimed: 300,
    sanctioned: 300,
    taxes: 0,
    advance: 0,
    reimbursed: 0,
    outstanding: 0,
    total: 300,
    state: 'to_approve',
    docstatus: 0,
    approver: 'ana@example.test',
    approver_name: 'Ana',
    type_label: 'Taxi',
    note: 'Al banco',
    mine: false,
    modified: '2026-10-13 10:00:00',
    ...extra,
  })

  const record = (doc = {}, actions = []) => ({
    document: claim(doc),
    expenses: [
      {
        type: 'Taxi',
        type_label: 'Taxi',
        date: '2026-10-13',
        description: 'Al banco',
        amount: 300,
        sanctioned: 300,
      },
    ],
    advance: null,
    photos: [
      {
        name: 'F-1',
        file_url: '/private/files/t.png',
        file_name: 't.png',
        is_image: true,
      },
    ],
    payments: [],
    history: [],
    assignments: [],
    actions,
  })

  const formOptions = (extra = {}) => ({
    guard: null,
    employee: {
      name: 'HR-EMP-1',
      employee_name: 'Juana Pérez',
      company: 'Doco',
    },
    currency: 'MXN',
    today: '2026-10-13',
    types: [
      { value: 'Taxi', label: 'Taxi', ready: true, reason: null },
      {
        value: 'Food',
        label: 'Food',
        ready: false,
        reason: 'Food has no account in Doco yet.',
      },
    ],
    types_guard: null,
    approvers: [
      {
        user: 'playwright-bot@docomexico.com',
        full_name: 'Bot Playwright',
        puesto: null,
        native: true,
      },
      {
        user: 'ana@example.test',
        full_name: 'Ana',
        puesto: 'Encargada',
        native: false,
      },
    ],
    approver: 'playwright-bot@docomexico.com',
    advance: null,
    ...extra,
  })

  let app, root

  async function mountAt(path) {
    const router = createRouter({
      history: createMemoryHistory('/crm'),
      routes: [
        { path: '/gastos', name: 'Gastos', component: Gastos },
        {
          path: '/gastos/gasto/:name',
          name: 'GastoEmpleado',
          component: GastoEmpleado,
          props: true,
        },
        { path: '/pendientes', name: 'Pendientes', component: Gastos },
      ],
    })
    router.push(path)
    await router.isReady()
    root = document.createElement('div')
    document.body.appendChild(root)
    app = createApp({ template: '<RouterView />' })
    app.use(router)
    app.config.globalProperties.__ = window.__
    app.mount(root)
    await flush()
    return router
  }

  const buttons = () =>
    [...document.body.querySelectorAll('button')].map((b) =>
      b.textContent.trim(),
    )

  const click = async (label) => {
    ;[...document.body.querySelectorAll('button')]
      .find((b) => b.textContent.trim() === label)
      .click()
    await flush()
  }

  beforeEach(() => {
    calls.length = 0
    sessionStorage.clear()
    gastosBoot.value = null
    window.__ = (text, values) =>
      String(text).replace(/{(\d+)}/g, (match, i) => values?.[i] ?? match)
    answers = {
      get_capabilities: {
        enabled: true,
        today: '2026-10-13',
        capabilities: { read: false },
        claims: claimsOn(),
      },
    }
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url, init) => {
        const method = String(url).split('.').pop()
        calls.push([method, JSON.parse(init.body)])
        const answer = answers[method]
        return {
          ok: answer !== undefined,
          status: answer !== undefined ? 200 : 417,
          json: async () =>
            answer !== undefined ? { message: answer } : { exc_type: 'x' },
        }
      }),
    )
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
    vi.unstubAllGlobals()
  })

  describe('De empleados queue', () => {
    it('a claim-only employee lands on her own claims with their state', async () => {
      answers.queue = {
        chip: 'mios',
        scope: null,
        rows: [claim({ mine: true, state: 'to_approve' })],
        has_more: false,
        counts: { mios: 1, capped: false, totals: [] },
        guard: null,
      }
      await mountAt('/gastos')
      expect(calls.some(([m]) => m === 'queue')).toBe(true)
      expect(root.textContent).toContain('From employees')
      expect(root.textContent).toContain('To approve · Ana')
      expect(buttons()).toContain('New expense')
      const link = root.querySelector('a[href*="/gastos/gasto/HR-EXP-1"]')
      expect(decodeURIComponent(link.getAttribute('href'))).toContain(
        'list=/gastos?segment=empleados&chip=mios',
      )
    })

    it('without HRMS a bill reader gets the reason and «Continue with bills»', async () => {
      answers.get_capabilities = {
        enabled: true,
        capabilities: BILLS,
        claims: {
          enabled: false,
          code: 'no_hrms',
          reason:
            'Employee expenses use the staff module, which this system does not have.',
          actions: [
            { key: 'request_setup', what: 'hrms', label: 'Ask to turn it on' },
            { key: 'bills', label: 'Continue with bills' },
          ],
        },
      }
      await mountAt('/gastos?segment=empleados')
      expect(root.textContent).toContain('staff module')
      expect(buttons()).toEqual(
        expect.arrayContaining(['Ask to turn it on', 'Continue with bills']),
      )
      expect(calls.some(([m]) => m === 'queue')).toBe(false)
    })

    it('the new-expense sheet offers only usable types and never a bot', async () => {
      answers.queue = {
        chip: 'mios',
        scope: null,
        rows: [],
        has_more: false,
        counts: { mios: 0, capped: false, totals: [] },
        guard: null,
      }
      answers.form_options = formOptions()
      await mountAt('/gastos?segment=empleados&nuevo=1')
      const dialog = document.querySelector('[role="dialog"]')
      expect(dialog).not.toBeNull()
      expect(dialog.textContent).toContain('New expense')
      expect(dialog.textContent).toContain('Take the receipt photo')
      // The type choices: the one usable type, never the «needs setup» one.
      expect(dialog.textContent).not.toContain('Food')
      expect(dialog.textContent).not.toContain('needs setup')
      dialog.querySelector('button[data-field="expense_type"]').click()
      await flush()
      expect(dialog.textContent).toContain('Taxi')
      expect(dialog.textContent).not.toContain('Food')
      ;[...dialog.querySelectorAll('[role="option"]')]
        .find((b) => b.textContent.trim() === 'Taxi')
        .click()
      await flush()
      expect(
        dialog.querySelector('button[data-field="expense_type"]').textContent,
      ).toContain('Taxi')
      // The approver choices: the person, never the bot the old answer carried.
      dialog.querySelector('button[data-field="approver"]').click()
      await flush()
      expect(dialog.textContent).toContain('Ana')
      expect(dialog.textContent).not.toContain('Bot')
      expect(
        dialog.querySelector('button[data-field="approver"]').textContent,
      ).toContain('Choose a person')
    })

    it('with no expense type set up the sheet says who fixes it and cannot send', async () => {
      answers.queue = {
        chip: 'mios',
        scope: null,
        rows: [],
        has_more: false,
        counts: { mios: 0, capped: false, totals: [] },
        guard: null,
      }
      answers.form_options = formOptions({
        types: [{ value: 'Food', label: 'Food', ready: false, reason: 'x' }],
        types_guard: {
          code: 'types_setup',
          message: 'None of the expense types has an account in Doco yet.',
          actions: [
            {
              key: 'open_types',
              label: 'Open expense types',
              href: '/app/expense-claim-type',
            },
            {
              key: 'request_setup',
              what: 'types',
              label: 'Ask for it to be set up',
            },
          ],
        },
      })
      await mountAt('/gastos?segment=empleados&nuevo=1')
      const dialog = document.querySelector('[role="dialog"]')
      expect(dialog.textContent).toContain(
        'None of the expense types has an account in Doco yet.',
      )
      expect(document.querySelector('[data-testid="claim-send"]')).toBeNull()
      expect(document.body.textContent).toContain('Open expense types')
      expect(buttons()).toContain('Ask for it to be set up')
    })
  })

  describe('the claim record', () => {
    it('a decider approves with one tap, then asks for the reimbursement and goes back', async () => {
      answers.get_capabilities.claims = claimsOn({
        decide: true,
        chips: ['mios', 'por-aprobar'],
      })
      answers.claim = record({}, [{ key: 'decide', allowed: true }])
      answers.decide = {
        ok: true,
        code: 'approved',
        message: 'Expense approved',
        state: 'to_reimburse',
        actions: [
          { key: 'ask_reimburse', label: 'Ask for it to be reimbursed' },
        ],
      }
      await mountAt(
        '/gastos/gasto/HR-EXP-1?return_to=%2Fcrm%2Fpendientes&return_label=Pendientes',
      )
      expect(buttons()).toEqual(
        expect.arrayContaining([
          'Approve',
          'Approve less',
          'Reject',
          'Ask for a correction',
        ]),
      )
      // The record's own bar goes back where it came from.
      expect(
        root.querySelector(
          '[data-appbar-back][aria-label="Back to Pendientes"]',
        ),
      ).toBeTruthy()
      await click('Approve')
      const sent = calls.find(([m]) => m === 'decide')[1]
      expect(sent).toMatchObject({
        name: 'HR-EXP-1',
        decision: 'approve',
        modified: '2026-10-13 10:00:00',
      })
      expect(sent.request_id).toBeTruthy()
      const next = root.querySelector('[data-testid="claim-next"]').textContent
      expect(next).toContain('Expense approved')
      expect(next).toContain('Ask for it to be reimbursed')
      expect(buttons()).toContain('Back to Pendientes')
    })

    it('a late decider gets who decided and the record as it stands now', async () => {
      answers.get_capabilities.claims = claimsOn({
        decide: true,
        chips: ['mios', 'por-aprobar'],
      })
      answers.claim = record({}, [{ key: 'decide', allowed: true }])
      answers.decide = {
        ok: false,
        code: 'already_decided',
        message: 'Ana López already approved it.',
        actions: [{ key: 'next', label: 'Next' }],
      }
      await mountAt('/gastos/gasto/HR-EXP-1')
      const before = calls.filter(([m]) => m === 'claim').length
      answers.claim = record(
        { state: 'to_reimburse', docstatus: 1, outstanding: 300 },
        [
          {
            key: 'reimburse',
            allowed: false,
            reason: 'Ask',
            fallback: 'reimburse',
          },
        ],
      )
      await click('Approve')
      expect(root.textContent).toContain('Ana López already approved it.')
      expect(calls.filter(([m]) => m === 'claim').length).toBe(before + 1)
      expect(buttons()).not.toContain('Approve')
      expect(root.textContent).toContain('Approved · to reimburse')
    })

    it('an unconfirmed «Reject» shows itself with «Check result», never «Approve»', async () => {
      answers.get_capabilities.claims = claimsOn({
        decide: true,
        chips: ['mios', 'por-aprobar'],
      })
      sessionStorage.setItem(
        'muelle:gastos:claim:decide:HR-EXP-1',
        JSON.stringify({
          request_id: 'rid-reject',
          data: {
            name: 'HR-EXP-1',
            decision: 'reject',
            modified: '2026-10-13 10:00:00',
            reason: 'Sin ticket',
          },
        }),
      )
      answers.claim = record({}, [{ key: 'decide', allowed: true }])
      answers.decide = {
        ok: true,
        code: 'rejected',
        message: 'Expense rejected',
        state: 'rejected',
        actions: [],
      }
      await mountAt('/gastos/gasto/HR-EXP-1')
      expect(buttons()).not.toContain('Approve')
      expect(buttons()).not.toContain('Reject')
      const pending = root.querySelector(
        '[data-testid="claim-pending-decision"]',
      )
      expect(pending.textContent).toContain('Reject')
      await click('Check result')
      const sent = calls.find(([m]) => m === 'decide')[1]
      expect(sent).toMatchObject({
        request_id: 'rid-reject',
        decision: 'reject',
      })
      expect(root.textContent).toContain('Expense rejected')
    })

    it('the employee waits on her approver: no decision buttons', async () => {
      answers.claim = record({ mine: true }, [
        { key: 'edit', allowed: true },
        { key: 'send', allowed: true, resend: true },
      ])
      await mountAt('/gastos/gasto/HR-EXP-1')
      expect(root.textContent).toContain('Waiting for Ana to decide.')
      expect(buttons()).not.toContain('Approve')
      expect(buttons()).toContain('Change who approves it')
    })

    it('who cannot pay gets the reason and «Ask for it to be reimbursed»', async () => {
      answers.claim = record(
        { state: 'to_reimburse', docstatus: 1, outstanding: 300 },
        [
          {
            key: 'reimburse',
            allowed: false,
            reason: 'Reimbursements are made by an accounts administrator.',
            fallback: 'reimburse',
          },
        ],
      )
      await mountAt('/gastos/gasto/HR-EXP-1')
      expect(root.textContent).toContain(
        'Reimbursements are made by an accounts administrator.',
      )
      expect(buttons()).toContain('Ask for it to be reimbursed')
      expect(buttons()).not.toContain('Reimburse')
    })

    it('a payer never gets a cash register account to pay from', async () => {
      answers.claim = record(
        { state: 'to_reimburse', docstatus: 1, outstanding: 300 },
        [{ key: 'reimburse', allowed: true }],
      )
      answers.reimburse_options = {
        name: 'HR-EXP-1',
        outstanding: 300,
        currency: 'MXN',
        today: '2026-10-13',
        accounts: [
          {
            account: 'Banco - D',
            label: 'Banco',
            type: 'Bank',
            currency: 'MXN',
          },
        ],
        other_currency: [],
        held_by_pos: [{ account: 'Cajón - D', label: 'Cajón' }],
        held_reason: 'That cash belongs to a register.',
        refusal: null,
        can_pay: true,
        needs_setup: false,
      }
      await mountAt('/gastos/gasto/HR-EXP-1')
      await click('Reimburse')
      const dialog = document.body.querySelector(
        '[data-testid="reimburse-dialog"]',
      )
      expect(dialog.textContent).toContain('That cash belongs to a register.')
      expect(dialog.textContent).toContain('Owed to Juana Pérez')
    })

    it('paid in part meanwhile: says what is owed now and «Refresh» keeps the dialog', async () => {
      answers.claim = record(
        { state: 'to_reimburse', docstatus: 1, outstanding: 300 },
        [{ key: 'reimburse', allowed: true }],
      )
      const options = (outstanding) => ({
        name: 'HR-EXP-1',
        outstanding,
        currency: 'MXN',
        today: '2026-10-13',
        accounts: [
          { account: 'Caja - D', label: 'Caja', type: 'Cash', currency: 'MXN' },
        ],
        other_currency: [],
        held_by_pos: [],
        refusal: null,
        can_pay: true,
        needs_setup: false,
      })
      answers.reimburse_options = options(300)
      answers.reimburse = {
        ok: false,
        code: 'over_outstanding',
        message: 'Only $200.00 is owed on this expense now.',
        outstanding: 200,
        actions: [{ key: 'refresh', label: 'Refresh' }],
      }
      await mountAt('/gastos/gasto/HR-EXP-1')
      await click('Reimburse')
      document.body.querySelector('[data-testid="reimburse-confirm"]').click()
      await flush()
      const dialog = () =>
        document.body.querySelector('[data-testid="reimburse-dialog"]')
      expect(dialog().textContent).toContain('Only $200.00 is owed')
      answers.reimburse_options = options(200)
      await click('Refresh')
      expect(dialog()).toBeTruthy()
      expect(dialog().textContent).not.toContain('Only $200.00 is owed')
      expect(
        dialog().querySelector(
          '[data-field="amount"] input, input[type="number"]',
        ).value,
      ).toBe('200')
    })
  })

  // Aprobar, the decision sheet, Reembolsar, the claim sheet and «Pedir que lo
  // reembolsen» answer at the tap; their writes queue with their request ids.
  describe('employee expenses answer at the tap', () => {
    let unanswered = []
    afterEach(async () => {
      vi.useRealTimers()
      for (const resolve of unanswered)
        resolve({ ok: false, status: 417, json: async () => ({}) })
      unanswered = []
      await flush()
    })
    // These writes wait for the test to answer them.
    function hold(...methods) {
      const held = []
      const base = globalThis.fetch
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url, init) => {
          const method = String(url).split('.').pop()
          if (!methods.includes(method)) return base(url, init)
          const body = JSON.parse(init.body)
          calls.push([method, body])
          return new Promise((resolve) => {
            held.push({ method, body, resolve })
            unanswered.push(resolve)
          })
        }),
      )
      const last = (method) => held.filter((h) => h.method === method).at(-1)
      return {
        sent: (method) => held.filter((h) => h.method === method),
        answer: (method, message) =>
          last(method).resolve({
            ok: true,
            status: 200,
            json: async () => ({ message }),
          }),
        refuse: (method, text, exc = 'ValidationError') =>
          last(method).resolve({
            ok: false,
            status: exc === 'PermissionError' ? 403 : 417,
            json: async () => ({
              exc_type: exc,
              _server_messages: JSON.stringify([
                JSON.stringify({ message: text }),
              ]),
            }),
          }),
        lose: (method) =>
          last(method).resolve({
            ok: false,
            status: 503,
            json: async () => ({}),
          }),
      }
    }
    const count = (method) => calls.filter(([m]) => m === method).length
    const hero = () => root.querySelector('[data-testid="claim-next"]')
    const chip = () => root.querySelector('[data-testid="claim-status"]')
    const sheet = (testid) =>
      document.body.querySelector(
        `[role="dialog"][data-state="open"] [data-testid="${testid}"]`,
      )
    const fromList = (chipName) =>
      `?list=${encodeURIComponent(`/gastos?segment=empleados&chip=${chipName}`)}`
    const toApprove = (name = 'HR-EXP-1', next = 'HR-EXP-2') => {
      answers.get_capabilities.claims = claimsOn({
        decide: true,
        chips: ['mios', 'por-aprobar'],
      })
      answers.claim = record({ name }, [{ key: 'decide', allowed: true }])
      answers.queue = {
        chip: 'por-aprobar',
        rows: [claim({ name }), claim({ name: next })],
        has_more: false,
        counts: { capped: false, totals: [] },
        guard: null,
      }
    }
    const typeReason = async (text) => {
      const field = sheet('decide-sheet').querySelector('textarea')
      field.value = text
      field.dispatchEvent(new Event('input'))
      await flush()
    }

    it('«Aprobar» shows the done card with «Siguiente» before the decision answers, read when the claim opened', async () => {
      toApprove('HR-EXP-11', 'HR-EXP-12')
      const writes = hold('decide')
      const router = await mountAt(
        `/gastos/gasto/HR-EXP-11${fromList('por-aprobar')}`,
      )
      expect(count('queue')).toBe(1)
      await click('Approve')
      expect(hero().textContent).toContain('Approved · saving')
      expect(chip().textContent).toContain('Saving…')
      expect(buttons()).toContain('Next')
      expect(writes.sent('decide')).toHaveLength(1)
      writes.answer('decide', {
        ok: true,
        code: 'approved',
        message: 'Expense approved',
        state: 'to_reimburse',
        outstanding: 300,
        actions: [
          { key: 'ask_reimburse', label: 'Ask for it to be reimbursed' },
        ],
      })
      await flush()
      expect(hero().textContent).toContain('Expense approved')
      expect(hero().querySelector('p[role="status"]').className).toContain(
        'text-ink-green-8',
      )
      expect(hero().textContent).toContain('Ask for it to be reimbursed')
      // «Siguiente» was read when the claim opened, never after the decision.
      expect(count('queue')).toBe(1)
      await click('Next')
      expect(router.currentRoute.value.params.name).toBe('HR-EXP-12')
    })

    it('«Aprobar» while the next claim is still read: «Siguiente» waits for it', async () => {
      toApprove('HR-EXP-13', 'HR-EXP-14')
      const writes = hold('decide', 'queue')
      const router = await mountAt(
        `/gastos/gasto/HR-EXP-13${fromList('por-aprobar')}`,
      )
      await click('Approve')
      expect(buttons()).toContain('Next')
      await click('Next')
      expect(router.currentRoute.value.params.name).toBe('HR-EXP-13')
      writes.answer('queue', answers.queue)
      await flush()
      expect(router.currentRoute.value.params.name).toBe('HR-EXP-14')
    })

    it('«Aprobar» refused because someone decided meanwhile: the card goes and the record shows what was saved', async () => {
      toApprove('HR-EXP-15')
      const writes = hold('decide')
      await mountAt(`/gastos/gasto/HR-EXP-15${fromList('por-aprobar')}`)
      const reads = count('claim')
      await click('Approve')
      expect(hero().textContent).toContain('Approved · saving')
      answers.claim = record(
        { name: 'HR-EXP-15', state: 'to_reimburse', docstatus: 1 },
        [],
      )
      writes.answer('decide', {
        ok: false,
        code: 'already_decided',
        message: 'Ana López already approved it.',
        actions: [{ key: 'next', label: 'Next' }],
      })
      await flush()
      expect(hero().textContent).not.toContain('Approved · saving')
      expect(root.textContent).toContain('Ana López already approved it.')
      expect(count('claim')).toBe(reads + 1)
      expect(chip().textContent).toContain('Approved · to reimburse')
    })

    it('a decision whose answer is lost is asked again with the same request id', async () => {
      toApprove('HR-EXP-16')
      const writes = hold('decide')
      await mountAt(`/gastos/gasto/HR-EXP-16${fromList('por-aprobar')}`)
      await click('Approve')
      vi.useFakeTimers()
      writes.lose('decide')
      await vi.advanceTimersByTimeAsync(RESEND_MS[0])
      const [first, again] = writes.sent('decide')
      expect(again.body.request_id).toBe(first.body.request_id)
      expect(hero().textContent).toContain('Approved · saving')
      writes.answer('decide', {
        ok: true,
        code: 'approved',
        message: 'Expense approved',
        state: 'to_reimburse',
        outstanding: 300,
        actions: [],
      })
      await vi.advanceTimersByTimeAsync(10)
      expect(hero().textContent).toContain('Expense approved')
    })

    it('«Rechazar» closes its sheet at the tap; a refusal the reason can fix opens it again as typed', async () => {
      toApprove('HR-EXP-17')
      const writes = hold('decide')
      await mountAt(`/gastos/gasto/HR-EXP-17${fromList('por-aprobar')}`)
      await click('Reject')
      await typeReason('Sin ticket')
      sheet('decide-confirm').click()
      await flush()
      expect(sheet('decide-sheet')).toBeNull()
      expect(hero().textContent).toContain('Rejected · saving')
      expect(writes.sent('decide')[0].body).toMatchObject({
        decision: 'reject',
        reason: 'Sin ticket',
      })
      writes.answer('decide', {
        ok: false,
        code: 'reason_required',
        message: 'Write why you reject it.',
      })
      await flush()
      expect(sheet('decide-sheet').textContent).toContain(
        'Write why you reject it.',
      )
      expect(sheet('decide-sheet').querySelector('textarea').value).toBe(
        'Sin ticket',
      )
      expect(hero().textContent).not.toContain('Rejected · saving')
      // Sent again and saved: a rejection settles in grey, never green.
      sheet('decide-confirm').click()
      await flush()
      writes.answer('decide', {
        ok: true,
        code: 'rejected',
        message: 'Expense rejected',
        state: 'rejected',
        actions: [],
      })
      await flush()
      const line = hero().querySelector('p[role="status"]')
      expect(line.textContent).toContain('Expense rejected')
      expect(line.className).toContain('text-ink-gray-8')
      expect(line.className).not.toContain('text-ink-green-8')
    })

    it('«Reembolsar» reads «Reembolsando…» until the payment answers, never paid before', async () => {
      answers.get_capabilities.claims = claimsOn({
        reimburse: true,
        chips: ['mios', 'por-reembolsar'],
      })
      answers.claim = record(
        {
          name: 'HR-EXP-18',
          state: 'to_reimburse',
          docstatus: 1,
          outstanding: 300,
        },
        [{ key: 'reimburse', allowed: true }],
      )
      answers.queue = {
        chip: 'por-reembolsar',
        rows: [claim({ name: 'HR-EXP-19', state: 'to_reimburse' })],
        has_more: false,
        counts: { capped: false, totals: [] },
        guard: null,
      }
      answers.reimburse_options = {
        name: 'HR-EXP-18',
        outstanding: 300,
        currency: 'MXN',
        today: '2026-10-13',
        accounts: [
          { account: 'Caja - D', label: 'Caja', type: 'Cash', currency: 'MXN' },
        ],
        other_currency: [],
        held_by_pos: [],
        refusal: null,
        can_pay: true,
        needs_setup: false,
      }
      const writes = hold('reimburse')
      await mountAt(`/gastos/gasto/HR-EXP-18${fromList('por-reembolsar')}`)
      await click('Reimburse')
      sheet('reimburse-confirm').click()
      await flush()
      expect(sheet('reimburse-dialog')).toBeNull()
      expect(chip().textContent).toContain('Reimbursing…')
      expect(hero().textContent).toContain('Reimbursing…')
      expect(hero().textContent).toContain('Nothing will be left')
      expect(root.textContent).not.toContain('Paid')
      const [sent] = writes.sent('reimburse')
      // A refusal opens the dialog again as typed, with why.
      writes.refuse('reimburse', 'Esa cuenta no paga reembolsos.')
      await flush()
      expect(sheet('reimburse-dialog').textContent).toContain(
        'Esa cuenta no paga reembolsos.',
      )
      expect(chip().textContent).not.toContain('Reimbursing…')
      // Asked again: a new payment, its own request id; the answer settles it.
      sheet('reimburse-confirm').click()
      await flush()
      const again = writes.sent('reimburse')[1]
      expect(again.body.request_id).not.toBe(sent.body.request_id)
      answers.claim = record(
        { name: 'HR-EXP-18', state: 'paid', docstatus: 1, reimbursed: 300 },
        [],
      )
      writes.answer('reimburse', {
        ok: true,
        code: 'reimbursed',
        message: 'Reimbursed $300.00 to Juana Pérez',
        state: 'paid',
        outstanding: 0,
      })
      await flush()
      expect(hero().textContent).toContain('Reimbursed $300.00 to Juana Pérez')
      expect(buttons()).toContain('Next')
    })

    it('a reimbursement whose answer is lost is asked again with the same request id', async () => {
      answers.get_capabilities.claims = claimsOn({ reimburse: true })
      answers.claim = record(
        {
          name: 'HR-EXP-20',
          state: 'to_reimburse',
          docstatus: 1,
          outstanding: 300,
        },
        [{ key: 'reimburse', allowed: true }],
      )
      answers.reimburse_options = {
        name: 'HR-EXP-20',
        outstanding: 300,
        currency: 'MXN',
        today: '2026-10-13',
        accounts: [
          { account: 'Caja - D', label: 'Caja', type: 'Cash', currency: 'MXN' },
        ],
        other_currency: [],
        held_by_pos: [],
        refusal: null,
        can_pay: true,
        needs_setup: false,
      }
      const writes = hold('reimburse')
      await mountAt('/gastos/gasto/HR-EXP-20')
      await click('Reimburse')
      vi.useFakeTimers()
      sheet('reimburse-confirm').click()
      await vi.advanceTimersByTimeAsync(10)
      writes.lose('reimburse')
      await vi.advanceTimersByTimeAsync(RESEND_MS[0])
      const [first, again] = writes.sent('reimburse')
      expect(again.body.request_id).toBe(first.body.request_id)
      expect(chip().textContent).toContain('Reimbursing…')
    })

    it('the claim sheet closes at «Enviar» and the claim reads «Enviando…» while it saves and sends', async () => {
      answers.claim = record(
        { name: 'HR-EXP-21', mine: true, state: 'draft', approver: '' },
        [
          { key: 'edit', allowed: true },
          { key: 'send', allowed: true, resend: false },
        ],
      )
      answers.form_options = formOptions({ approver: 'ana@example.test' })
      const writes = hold('save_claim', 'send')
      await mountAt('/gastos/gasto/HR-EXP-21')
      await click('Send for approval')
      await flush()
      sheet('claim-send').click()
      await flush()
      expect(sheet('claim-sheet')).toBeNull()
      expect(chip().textContent).toContain('Sending…')
      expect(hero().textContent).toContain('Sending…')
      writes.answer('save_claim', {
        ok: true,
        code: 'saved',
        name: 'HR-EXP-21',
        modified: '2026-10-13 11:00:00',
      })
      await flush()
      expect(writes.sent('send')[0].body).toMatchObject({
        name: 'HR-EXP-21',
        approver: 'ana@example.test',
      })
      answers.claim = record(
        { name: 'HR-EXP-21', mine: true, approver_name: 'Ana' },
        [],
      )
      writes.answer('send', {
        ok: true,
        code: 'sent',
        message: 'Sent to Ana',
        name: 'HR-EXP-21',
        state: 'to_approve',
        approver_name: 'Ana',
      })
      await flush()
      expect(toast.success).toHaveBeenCalledWith('Sent to Ana')
      expect(chip().textContent).toContain('To approve · Ana')
    })

    it('a refused send opens the claim sheet again with the photo kept and why', async () => {
      answers.claim = record(
        { name: 'HR-EXP-22', mine: true, state: 'draft', approver: '' },
        [
          { key: 'edit', allowed: true },
          { key: 'send', allowed: true, resend: false },
        ],
      )
      answers.form_options = formOptions({ approver: 'ana@example.test' })
      const writes = hold('save_claim')
      await mountAt('/gastos/gasto/HR-EXP-22')
      await click('Send for approval')
      await flush()
      const input = sheet('claim-sheet').querySelector('input[type="file"]')
      const photo = new File(['x'], 'ticket-taxi.png', { type: 'image/png' })
      Object.defineProperty(input, 'files', { value: [photo] })
      input.dispatchEvent(new Event('change'))
      await flush()
      sheet('claim-send').click()
      await flush()
      expect(sheet('claim-sheet')).toBeNull()
      writes.refuse('save_claim', 'Someone else changed this expense.')
      await flush()
      const back = sheet('claim-sheet')
      expect(back.textContent).toContain('Someone else changed this expense.')
      expect(back.textContent).toContain('ticket-taxi.png')
      expect(chip().textContent).not.toContain('Sending…')
    })

    it('«Pedir que lo reembolsen» closes with «Enviada a …» and the claim takes the ask from the answer', async () => {
      answers.claim = record(
        {
          name: 'HR-EXP-23',
          state: 'to_reimburse',
          docstatus: 1,
          outstanding: 300,
        },
        [
          {
            key: 'reimburse',
            allowed: false,
            reason: 'Reimbursements are made by an accounts administrator.',
            fallback: 'reimburse',
          },
        ],
      )
      answers.approval_options = {
        candidates: [{ user: 'ana@example.test', full_name: 'Ana' }],
        fallback: null,
        fallback_to: [],
      }
      const writes = hold('request_approval')
      await mountAt('/gastos/gasto/HR-EXP-23')
      await click('Ask for it to be reimbursed')
      const dialog = () =>
        document.body.querySelector(
          '[role="dialog"][data-state="open"] [data-power-sheet="approval"]',
        )
      dialog()
        .querySelector('button[data-field="assignee"]')
        .dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
      await flush()
      const ana = [...document.body.querySelectorAll('[role="option"]')].find(
        (b) => b.textContent.trim() === 'Ana',
      )
      ana.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
      )
      await flush()
      const reads = count('claim')
      document.body.querySelector('[data-testid="approval-send"]').click()
      await flush()
      expect(dialog()).toBeNull()
      expect(toast).toHaveBeenCalledWith('Sent to Ana · saving')
      const [first] = writes.sent('request_approval')
      expect(first.body).toMatchObject({
        name: 'HR-EXP-23',
        action: 'reimburse',
        assignee: 'ana@example.test',
        doctype: 'Expense Claim',
      })
      writes.answer('request_approval', {
        assigned: ['Ana'],
        created: 1,
        already: 0,
        assignments: [{ user: 'ana@example.test', full_name: 'Ana' }],
      })
      await flush()
      expect(toast.success).toHaveBeenCalledWith('Request sent to Ana.', {
        id: undefined,
      })
      expect(hero().textContent).toContain('Waiting on: Ana')
      expect(count('claim')).toBe(reads)
    })

    it('a refused ask opens the sheet again with the person and the note; a lost one resends the same request id', async () => {
      answers.claim = record(
        {
          name: 'HR-EXP-24',
          state: 'to_reimburse',
          docstatus: 1,
          outstanding: 300,
        },
        [
          {
            key: 'reimburse',
            allowed: false,
            reason: 'Reimbursements are made by an accounts administrator.',
            fallback: 'reimburse',
          },
        ],
      )
      answers.approval_options = {
        candidates: [],
        fallback: 'administrator',
        fallback_to: ['Marta Ruiz'],
      }
      const writes = hold('request_approval')
      await mountAt('/gastos/gasto/HR-EXP-24')
      await click('Ask for it to be reimbursed')
      const note = () =>
        document.body.querySelector(
          '[role="dialog"][data-state="open"] [data-power-sheet="approval"] textarea',
        )
      note().value = 'Antes del viernes'
      note().dispatchEvent(new Event('input'))
      await flush()
      vi.useFakeTimers()
      document.body.querySelector('[data-testid="approval-send"]').click()
      await vi.advanceTimersByTimeAsync(10)
      expect(toast).toHaveBeenCalledWith('Sent to Marta Ruiz · saving')
      writes.lose('request_approval')
      await vi.advanceTimersByTimeAsync(RESEND_MS[0])
      const [first, again] = writes.sent('request_approval')
      expect(again.body.request_id).toBe(first.body.request_id)
      writes.refuse(
        'request_approval',
        'Nobody who can do it can open this expense.',
        'PermissionError',
      )
      await vi.advanceTimersByTimeAsync(10)
      expect(note().value).toBe('Antes del viernes')
      expect(document.body.textContent).toContain(
        'Nobody who can do it can open this expense.',
      )
    })

    // «Reembolsar ahora» from the done card and «Pedir que lo reembolsen»
    // after «Siguiente»: each write stays with its own claim.
    const reimburseOptions = (name, outstanding = 300) => ({
      name,
      outstanding,
      currency: 'MXN',
      today: '2026-10-13',
      accounts: [
        { account: 'Caja - D', label: 'Caja', type: 'Cash', currency: 'MXN' },
      ],
      other_currency: [],
      held_by_pos: [],
      refusal: null,
      can_pay: true,
      needs_setup: false,
    })
    const approvalSheet = () =>
      document.body.querySelector(
        '[role="dialog"][data-state="open"] [data-power-sheet="approval"]',
      )
    async function askAna() {
      await click('Ask for it to be reimbursed')
      approvalSheet()
        .querySelector('button[data-field="assignee"]')
        .dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
      await flush()
      ;[...document.body.querySelectorAll('[role="option"]')]
        .find((b) => b.textContent.trim() === 'Ana')
        .dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
        )
      await flush()
      document.body.querySelector('[data-testid="approval-send"]').click()
      await flush()
    }

    it('«Reembolsar ahora» from the done card reads «Reembolsando…» there and offers no second payment while it saves', async () => {
      toApprove('HR-EXP-31', 'HR-EXP-32')
      answers.get_capabilities.claims = claimsOn({
        decide: true,
        reimburse: true,
        chips: ['mios', 'por-aprobar'],
      })
      answers.decide = {
        ok: true,
        code: 'approved',
        message: 'Expense approved',
        state: 'to_reimburse',
        outstanding: 300,
        actions: [{ key: 'reimburse', label: 'Reimburse now' }],
      }
      answers.reimburse_options = reimburseOptions('HR-EXP-31')
      const writes = hold('reimburse')
      await mountAt(`/gastos/gasto/HR-EXP-31${fromList('por-aprobar')}`)
      await click('Approve')
      await click('Reimburse now')
      const amount = sheet('reimburse-dialog').querySelector(
        'input[type="number"]',
      )
      amount.value = '200'
      amount.dispatchEvent(new Event('input'))
      await flush()
      sheet('reimburse-confirm').click()
      await flush()
      expect(sheet('reimburse-dialog')).toBeNull()
      expect(hero().textContent).toContain('Expense approved')
      expect(hero().textContent).toContain('Reimbursing…')
      expect(hero().textContent).toContain('will be left')
      expect(buttons()).not.toContain('Reimburse now')
      expect(buttons()).toContain('Next')
      expect(writes.sent('reimburse')).toHaveLength(1)
      expect(writes.sent('reimburse')[0].body.amount).toBe(200)
      answers.claim = record(
        {
          name: 'HR-EXP-31',
          state: 'partly_reimbursed',
          docstatus: 1,
          reimbursed: 200,
          outstanding: 100,
        },
        [{ key: 'reimburse', allowed: true }],
      )
      writes.answer('reimburse', {
        ok: true,
        code: 'reimbursed',
        message: 'Reimbursed $200.00 to Juana Pérez',
        state: 'partly_reimbursed',
        outstanding: 100,
      })
      await flush()
      expect(hero().textContent).not.toContain('Reimbursing…')
      expect(writes.sent('reimburse')).toHaveLength(1)
    })

    it('«Comprobar resultado» about a payment that answered meanwhile sends nothing and shows what was saved', async () => {
      answers.get_capabilities.claims = claimsOn({ reimburse: true })
      answers.claim = record(
        {
          name: 'HR-EXP-33',
          state: 'to_reimburse',
          docstatus: 1,
          outstanding: 300,
        },
        [{ key: 'reimburse', allowed: true }],
      )
      answers.reimburse_options = reimburseOptions('HR-EXP-33')
      const stored = 'muelle:gastos:claim:reimburse:HR-EXP-33'
      sessionStorage.setItem(
        stored,
        JSON.stringify({
          request_id: 'rid-pay',
          data: {
            name: 'HR-EXP-33',
            account: 'Caja - D',
            amount: 200,
            reference_no: '',
            reference_date: '2026-10-13',
          },
        }),
      )
      await mountAt('/gastos/gasto/HR-EXP-33')
      await click('Reimburse')
      expect(sheet('reimburse-confirm').textContent.trim()).toBe('Check result')
      // Its answer came in through the queue that sent it.
      sessionStorage.removeItem(stored)
      answers.claim = record(
        {
          name: 'HR-EXP-33',
          state: 'partly_reimbursed',
          docstatus: 1,
          reimbursed: 200,
          outstanding: 100,
        },
        [{ key: 'reimburse', allowed: true }],
      )
      const reads = count('claim')
      sheet('reimburse-confirm').click()
      await flush()
      expect(count('reimburse')).toBe(0)
      expect(count('claim')).toBe(reads + 1)
      expect(chip().textContent).toContain('Reimbursed')
    })

    it('an ask answered after «Siguiente» leaves the next claim alone', async () => {
      toApprove('HR-EXP-41', 'HR-EXP-42')
      answers.decide = {
        ok: true,
        code: 'approved',
        message: 'Expense approved',
        state: 'to_reimburse',
        outstanding: 300,
        actions: [
          { key: 'ask_reimburse', label: 'Ask for it to be reimbursed' },
        ],
      }
      answers.approval_options = {
        candidates: [{ user: 'ana@example.test', full_name: 'Ana' }],
        fallback: null,
        fallback_to: [],
      }
      const writes = hold('request_approval')
      const router = await mountAt(
        `/gastos/gasto/HR-EXP-41${fromList('por-aprobar')}`,
      )
      await click('Approve')
      await askAna()
      expect(writes.sent('request_approval')[0].body.name).toBe('HR-EXP-41')
      answers.claim = record(
        { name: 'HR-EXP-42', employee_name: 'Luis Gómez' },
        [{ key: 'decide', allowed: true }],
      )
      await click('Next')
      expect(router.currentRoute.value.params.name).toBe('HR-EXP-42')
      const reads = count('claim')
      writes.answer('request_approval', {
        assigned: ['Ana'],
        created: 1,
        already: 0,
        assignments: [{ user: 'ana@example.test', full_name: 'Ana' }],
      })
      await flush()
      expect(toast.success).toHaveBeenCalledWith(
        "Juana Pérez's expense: request sent to Ana.",
        { id: undefined },
      )
      expect(hero().textContent).not.toContain('Waiting on')
      expect(approvalSheet()).toBeNull()
      expect(count('claim')).toBe(reads)
    })

    it('an ask refused after «Siguiente» says why in a toast that opens its claim, where the sheet comes back as typed', async () => {
      toApprove('HR-EXP-43', 'HR-EXP-44')
      answers.decide = {
        ok: true,
        code: 'approved',
        message: 'Expense approved',
        state: 'to_reimburse',
        outstanding: 300,
        actions: [
          { key: 'ask_reimburse', label: 'Ask for it to be reimbursed' },
        ],
      }
      answers.approval_options = {
        candidates: [{ user: 'ana@example.test', full_name: 'Ana' }],
        fallback: null,
        fallback_to: [],
      }
      const writes = hold('request_approval')
      const router = await mountAt(
        `/gastos/gasto/HR-EXP-43${fromList('por-aprobar')}`,
      )
      await click('Approve')
      await askAna()
      answers.claim = record(
        { name: 'HR-EXP-44', employee_name: 'Luis Gómez' },
        [{ key: 'decide', allowed: true }],
      )
      await click('Next')
      writes.refuse(
        'request_approval',
        'Ana cannot open this expense.',
        'PermissionError',
      )
      await flush()
      expect(approvalSheet()).toBeNull()
      const [text, options] = toast.error.mock.calls.at(-1)
      expect(text).toBe(
        "The request about Juana Pérez's expense was not sent. Ana cannot open this expense.",
      )
      expect(options.action.label).toBe('Open expense')
      // Its claim, where the ask opens as it was typed, with why.
      answers.claim = record(
        {
          name: 'HR-EXP-43',
          state: 'to_reimburse',
          docstatus: 1,
          outstanding: 300,
        },
        [
          {
            key: 'reimburse',
            allowed: false,
            reason: 'Reimbursements are made by an accounts administrator.',
            fallback: 'reimburse',
          },
        ],
      )
      options.action.onClick()
      await flush()
      expect(router.currentRoute.value.params.name).toBe('HR-EXP-43')
      await click('Ask for it to be reimbursed')
      expect(approvalSheet().textContent).toContain(
        'Ana cannot open this expense.',
      )
      expect(
        approvalSheet().querySelector('button[data-field="assignee"]')
          .textContent,
      ).toContain('Ana')
    })

    it('two new expenses filed back to back save as two, each with its own request id and row', async () => {
      answers.queue = {
        chip: 'mios',
        scope: null,
        rows: [],
        has_more: false,
        counts: { mios: 0, capped: false, totals: [] },
        guard: null,
      }
      answers.form_options = formOptions({ approver: 'ana@example.test' })
      const writes = hold('save_claim')
      const router = await mountAt(
        '/gastos?segment=empleados&chip=mios&nuevo=1',
      )
      async function file(amount) {
        const body = sheet('claim-sheet')
        expect(body.textContent).not.toContain('We did not hear back')
        body.querySelector('button[data-field="expense_type"]').click()
        await flush()
        ;[...document.body.querySelectorAll('[role="option"]')]
          .find((b) => b.textContent.trim() === 'Taxi')
          .click()
        await flush()
        const field = body.querySelector(
          '[data-field="amount"] input, input[data-field="amount"]',
        )
        expect(field.value).toBe('')
        field.value = String(amount)
        field.dispatchEvent(new Event('input'))
        await flush()
        sheet('claim-save').click()
        await flush()
      }
      await file(100)
      expect(sheet('claim-sheet')).toBeNull()
      await router.push('/gastos?segment=empleados&chip=mios&nuevo=1')
      await flush()
      await file(55)
      expect(root.querySelectorAll('[data-claim-filing]')).toHaveLength(2)
      writes.answer('save_claim', {
        ok: true,
        code: 'saved',
        name: 'HR-EXP-51',
        modified: '2026-10-13 11:00:00',
      })
      await flush()
      writes.answer('save_claim', {
        ok: true,
        code: 'saved',
        name: 'HR-EXP-52',
        modified: '2026-10-13 11:00:01',
      })
      await flush()
      const [first, second] = writes.sent('save_claim')
      expect(first.body.rows[0].amount).toBe(100)
      expect(second.body.rows[0].amount).toBe(55)
      expect(second.body.name).toBeFalsy()
      expect(second.body.request_id).not.toBe(first.body.request_id)
      expect(root.querySelectorAll('[data-claim-filing]')).toHaveLength(0)
      // Two toasts, each naming its expense.
      const toasts = toast.success.mock.calls
        .map(([text]) => String(text))
        .filter((text) => text.startsWith('Expense saved'))
      expect(toasts).toHaveLength(2)
      expect(toasts[0]).toMatch(/^Expense saved: Taxi \S*100\.00\. /)
      expect(toasts[1]).toMatch(/^Expense saved: Taxi \S*55\.00\. /)
    })

    describe("a colleague's expense", () => {
      const people = [
        { name: 'E-1', employee_name: 'Ana', company: 'Doco', mine: true },
        { name: 'E-2', employee_name: 'Luis', company: 'Doco', mine: false },
        { name: 'E-3', employee_name: 'Karla', company: 'Doco', mine: false },
      ]
      const page = (chip, rows = [], extra = {}) => ({
        chip,
        scope: null,
        rows,
        has_more: false,
        counts: { capped: false, totals: [] },
        guard: null,
        ...extra,
      })
      const forPerson = (person, approver) =>
        formOptions({
          employee: { ...person },
          people,
          receipt_no: true,
          approver,
          approvers: [
            { user: 'ana@example.test', full_name: 'Ana' },
            { user: 'raul@example.test', full_name: 'Raúl' },
          ],
        })
      const field = (key) =>
        sheet('claim-sheet').querySelector(`[data-field="${key}"]`)
      const choose = async (key, label) => {
        field(key).click()
        await flush()
        ;[...document.body.querySelectorAll('[role="option"]')]
          .find((b) => b.textContent.trim() === label)
          .click()
        await flush()
      }
      const write = async (key, value) => {
        field(key).value = value
        field(key).dispatchEvent(new Event('input'))
        await flush()
      }
      const manager = (extra = {}) =>
        claimsOn({
          file_for: true,
          decide: true,
          chips: ['todos', 'mios', 'por-enviar', 'por-aprobar'],
          ...extra,
        })
      const filing = () => root.querySelector('[data-claim-filing]')

      it('a manager chooses who paid, and the approver and what is sent are that person’s', async () => {
        answers.get_capabilities.claims = manager()
        answers.queue = page('todos')
        answers.form_options = forPerson(people[0], 'raul@example.test')
        await mountAt('/gastos?segment=empleados&chip=todos&nuevo=1')
        expect(field('employee').textContent).toContain('Ana (me)')
        expect(field('approver').textContent).toContain('Raúl')
        await choose('expense_type', 'Taxi')
        await write('amount', '1,250.50')
        await write('receipt_no', ' A-1182 ')
        answers.form_options = forPerson(people[1], 'ana@example.test')
        await choose('employee', 'Luis')
        expect(calls.filter(([m]) => m === 'form_options').at(-1)[1]).toEqual({
          employee: 'E-2',
        })
        // What was typed stays; who approves it is asked again.
        expect(field('approver').textContent).toContain('Ana')
        expect(field('amount').value).toBe('1,250.50')
        const writes = hold('save_claim')
        answers.queue = page('todos', [claim({ employee_name: 'Beto' })])
        sheet('claim-save').click()
        await flush()
        expect(writes.sent('save_claim')[0].body).toMatchObject({
          employee: 'E-2',
          rows: [
            { expense_type: 'Taxi', amount: 1250.5, receipt_no: 'A-1182' },
          ],
        })
        // It shows with the team's while it saves, by the person's name.
        expect(filing().textContent).toContain('Luis')
      })

      it('without a record of their own nobody is chosen for them, and the sheet asks', async () => {
        answers.get_capabilities.claims = manager({
          file: false,
          employee: null,
        })
        answers.queue = page('todos')
        answers.form_options = {
          ...forPerson(people[1], null),
          employee: null,
          approvers: [],
          people: people.slice(1),
        }
        await mountAt('/gastos?segment=empleados&chip=todos&nuevo=1')
        expect(field('employee').textContent).toContain('Choose a person')
        expect(field('approver')).toBeNull()
        await choose('expense_type', 'Taxi')
        await write('amount', '80')
        const writes = hold('save_claim')
        sheet('claim-save').click()
        await flush()
        expect(writes.sent('save_claim')).toHaveLength(0)
        expect(sheet('claim-sheet').textContent).toContain('who paid')
      })

      it('whoever files only their own sees no person and sends none', async () => {
        answers.queue = page('mios')
        answers.form_options = formOptions({
          approver: 'ana@example.test',
          people: [],
        })
        await mountAt('/gastos?segment=empleados&chip=mios&nuevo=1')
        expect(field('employee')).toBeNull()
        await choose('expense_type', 'Taxi')
        await write('amount', '80')
        const writes = hold('save_claim')
        sheet('claim-save').click()
        await flush()
        expect(writes.sent('save_claim')[0].body).not.toHaveProperty('employee')
      })

      it('a receipt that looks written down already comes back as typed, and «It is another receipt» saves it', async () => {
        answers.get_capabilities.claims = manager()
        answers.queue = page('todos')
        answers.form_options = forPerson(people[1], 'ana@example.test')
        await mountAt('/gastos?segment=empleados&chip=todos&nuevo=1')
        await choose('expense_type', 'Taxi')
        await write('amount', '95')
        const writes = hold('save_claim')
        sheet('claim-save').click()
        await flush()
        writes.answer('save_claim', {
          ok: false,
          code: 'duplicate',
          message: 'Luis already has an expense of $95.00 for that day.',
          actions: [
            { key: 'open_claim', label: 'See that expense', name: 'HR-EXP-7' },
            { key: 'another', label: 'It is another receipt' },
          ],
        })
        await flush()
        expect(sheet('claim-sheet').textContent).toContain('already has')
        expect(field('amount').value).toBe('95')
        await click('It is another receipt')
        const [first, second] = writes.sent('save_claim')
        expect(first.body).not.toHaveProperty('another')
        expect(second.body).toMatchObject({ another: 1, employee: 'E-2' })
        expect(second.body.request_id).not.toBe(first.body.request_id)
        writes.answer('save_claim', { ok: true, name: 'HR-EXP-8' })
        await flush()
      })

      it('an expense of several lines keeps the ones the sheet does not show', async () => {
        const several = record(
          { name: 'HR-EXP-60', state: 'draft', approver: '', can_edit: true },
          [{ key: 'edit', allowed: true }],
        )
        several.expenses.push({
          type: 'Food',
          type_label: 'Food',
          date: '2026-10-12',
          description: 'Comida',
          receipt_no: 'B-2',
          amount: 40,
          sanctioned: 40,
        })
        answers.claim = several
        answers.form_options = formOptions({ approver: 'ana@example.test' })
        await mountAt('/gastos/gasto/HR-EXP-60')
        await click('Edit')
        const writes = hold('save_claim')
        sheet('claim-save').click()
        await flush()
        expect(writes.sent('save_claim')[0].body.rows).toEqual([
          expect.objectContaining({ expense_type: 'Taxi', amount: 300 }),
          {
            expense_type: 'Food',
            amount: 40,
            expense_date: '2026-10-12',
            description: 'Comida',
            receipt_no: 'B-2',
          },
        ])
      })

      it('the row and the record say who wrote it down; «Por enviar» shows while it holds something', async () => {
        const theirs = {
          name: 'HR-EXP-61',
          employee_name: 'Luis',
          state: 'draft',
          approver: '',
          has_receipt: false,
          receipt_no: 'A-1',
          filed_by: 'Ana',
          filed_by_me: true,
          can_edit: true,
        }
        const chips = () =>
          [...root.querySelectorAll('[data-chip]')].map((c) => c.dataset.chip)
        answers.get_capabilities.claims = manager()
        answers.queue = page(
          'todos',
          [claim(theirs), claim({ name: 'HR-EXP-62', filed_by: 'Sofía' })],
          {
            states: { '': 2, draft: 1, to_approve: 1, paid: 0 },
            counts: {
              capped: false,
              totals: [{ currency: 'MXN', amount: 600 }],
              'por-enviar': 1,
            },
          },
        )
        await mountAt('/gastos?segment=empleados&chip=todos')
        const said = [...root.querySelectorAll('[data-filed-by]')]
        expect(said.map((s) => s.textContent)).toEqual([
          'You wrote it down',
          'Sofía wrote it down',
        ])
        expect(root.textContent).toContain('No receipt photo yet')
        expect(root.querySelector('[data-titular]').textContent).toMatch(
          /600\.00 to reimburse/,
        )
        expect(chips()).toEqual([
          'todos',
          'mios',
          'por-enviar',
          'por-aprobar',
          '',
          'draft',
          'to_approve',
        ])
        root.querySelector('[data-chip="draft"]').click()
        await flush()
        expect(calls.filter(([m]) => m === 'queue').at(-1)[1]).toMatchObject({
          chip: 'todos',
          estado: 'draft',
        })
        app.unmount()
        root.remove()
        answers.queue = page('todos')
        await mountAt('/gastos?segment=empleados&chip=todos')
        expect(chips()).not.toContain('por-enviar')
        app.unmount()
        root.remove()
        answers.claim = record({
          ...theirs,
          filed_by: 'Sofía',
          filed_by_me: false,
          can_edit: false,
        })
        await mountAt('/gastos/gasto/HR-EXP-61')
        expect(hero().textContent).toContain('Sofía wrote it down')
        expect(hero().textContent).toContain(
          'Sofía has not sent it for approval yet.',
        )
      })

      it('«Descartar» takes two taps in place, and its answer goes back to the list', async () => {
        answers.queue = page('todos')
        answers.claim = record(
          { name: 'HR-EXP-63', state: 'draft', approver: '', filed_by: 'Ana' },
          [{ key: 'discard', allowed: true }],
        )
        const writes = hold('discard')
        const router = await mountAt(
          `/gastos/gasto/HR-EXP-63${fromList('todos')}`,
        )
        await click('Discard')
        expect(writes.sent('discard')).toHaveLength(0)
        await click('Yes, discard it')
        expect(writes.sent('discard')[0].body).toMatchObject({
          name: 'HR-EXP-63',
          modified: '2026-10-13 10:00:00',
        })
        expect(chip().textContent).toContain('Discarding…')
        writes.answer('discard', { ok: true, message: 'Expense discarded' })
        await flush()
        expect(toast.success).toHaveBeenCalledWith('Expense discarded')
        expect(router.currentRoute.value.name).toBe('Gastos')
      })
    })

    it('a claim opened again while its decision saves reads «Guardando…», never «no answer», and sends it once', async () => {
      toApprove('HR-EXP-45', 'HR-EXP-46')
      const writes = hold('decide')
      const router = await mountAt(
        `/gastos/gasto/HR-EXP-45${fromList('por-aprobar')}`,
      )
      await click('Approve')
      answers.claim = record(
        { name: 'HR-EXP-46', employee_name: 'Luis Gómez' },
        [{ key: 'decide', allowed: true }],
      )
      await click('Next')
      expect(router.currentRoute.value.params.name).toBe('HR-EXP-46')
      answers.claim = record({ name: 'HR-EXP-45' }, [
        { key: 'decide', allowed: true },
      ])
      await router.push(`/gastos/gasto/HR-EXP-45${fromList('por-aprobar')}`)
      await flush()
      expect(
        root.querySelector('[data-testid="claim-pending-decision"]'),
      ).toBeNull()
      expect(chip().textContent).toContain('Saving…')
      expect(hero().querySelector('[data-claim-saving]')).toBeTruthy()
      expect(buttons()).not.toContain('Check result')
      expect(writes.sent('decide')).toHaveLength(1)
      answers.claim = record(
        { name: 'HR-EXP-45', state: 'to_reimburse', docstatus: 1 },
        [],
      )
      writes.answer('decide', {
        ok: true,
        code: 'approved',
        message: 'Expense approved',
        state: 'to_reimburse',
        outstanding: 300,
        actions: [],
      })
      await flush()
      expect(chip().textContent).toContain('Approved · to reimburse')
      expect(
        root.querySelector('[data-testid="claim-pending-decision"]'),
      ).toBeNull()
      expect(writes.sent('decide')).toHaveLength(1)
    })

    // Every try of a write lost (503), the last after «Siguiente».
    async function loseEveryTry(writes, method) {
      vi.useFakeTimers()
      for (const ms of [...RESEND_MS, 10]) {
        writes.lose(method)
        await vi.advanceTimersByTimeAsync(ms)
      }
      vi.useRealTimers()
      await flush()
    }

    it('a payment whose answer is lost after «Siguiente» says there is no answer yet, never that it was not made', async () => {
      toApprove('HR-EXP-47', 'HR-EXP-48')
      answers.get_capabilities.claims = claimsOn({
        decide: true,
        reimburse: true,
        chips: ['mios', 'por-aprobar'],
      })
      answers.decide = {
        ok: true,
        code: 'approved',
        message: 'Expense approved',
        state: 'to_reimburse',
        outstanding: 300,
        actions: [{ key: 'reimburse', label: 'Reimburse now' }],
      }
      answers.reimburse_options = reimburseOptions('HR-EXP-47')
      const writes = hold('reimburse')
      const router = await mountAt(
        `/gastos/gasto/HR-EXP-47${fromList('por-aprobar')}`,
      )
      await click('Approve')
      await click('Reimburse now')
      sheet('reimburse-confirm').click()
      await flush()
      answers.claim = record(
        { name: 'HR-EXP-48', employee_name: 'Luis Gómez' },
        [{ key: 'decide', allowed: true }],
      )
      await click('Next')
      expect(router.currentRoute.value.params.name).toBe('HR-EXP-48')
      await loseEveryTry(writes, 'reimburse')
      const tries = writes.sent('reimburse')
      expect(tries).toHaveLength(RESEND_MS.length + 1)
      expect(new Set(tries.map((t) => t.body.request_id)).size).toBe(1)
      const texts = toast.error.mock.calls.map(([text]) => String(text))
      expect(texts.some((t) => t.includes('was not reimbursed'))).toBe(false)
      const [text, options] = toast.error.mock.calls.at(-1)
      expect(text).toBe('No answer yet about the reimbursement to Juana Pérez.')
      expect(options.action.label).toBe('Open expense')
    })

    it('a new expense with no answer while the next one is open names itself in the toast and says «Nuevo gasto» continues it', async () => {
      answers.queue = {
        chip: 'mios',
        scope: null,
        rows: [],
        has_more: false,
        counts: { mios: 0, capped: false, totals: [] },
        guard: null,
      }
      answers.form_options = formOptions({ approver: 'ana@example.test' })
      const writes = hold('save_claim')
      const router = await mountAt(
        '/gastos?segment=empleados&chip=mios&nuevo=1',
      )
      const body = sheet('claim-sheet')
      body.querySelector('button[data-field="expense_type"]').click()
      await flush()
      ;[...document.body.querySelectorAll('[role="option"]')]
        .find((b) => b.textContent.trim() === 'Taxi')
        .click()
      await flush()
      const field = body.querySelector(
        '[data-field="amount"] input, input[data-field="amount"]',
      )
      field.value = '100'
      field.dispatchEvent(new Event('input'))
      await flush()
      sheet('claim-save').click()
      await flush()
      await router.push('/gastos?segment=empleados&chip=mios&nuevo=1')
      await flush()
      expect(sheet('claim-sheet')).toBeTruthy()
      await loseEveryTry(writes, 'save_claim')
      const [text] = toast.error.mock.calls.at(-1)
      expect(text).toMatch(
        /^No answer yet about Taxi \S*100\.00\. «New expense» continues it\.$/,
      )
    })

    it('a decision whose answer is lost after «Siguiente» says there is no answer yet; its claim offers «Comprobar resultado»', async () => {
      toApprove('HR-EXP-49', 'HR-EXP-50')
      const writes = hold('decide')
      const router = await mountAt(
        `/gastos/gasto/HR-EXP-49${fromList('por-aprobar')}`,
      )
      await click('Approve')
      answers.claim = record(
        { name: 'HR-EXP-50', employee_name: 'Luis Gómez' },
        [{ key: 'decide', allowed: true }],
      )
      await click('Next')
      await loseEveryTry(writes, 'decide')
      const [text, options] = toast.error.mock.calls.at(-1)
      expect(text).toBe(
        "No answer yet about the decision on Juana Pérez's expense.",
      )
      answers.claim = record({ name: 'HR-EXP-49' }, [
        { key: 'decide', allowed: true },
      ])
      options.action.onClick()
      await flush()
      expect(router.currentRoute.value.params.name).toBe('HR-EXP-49')
      expect(
        root.querySelector('[data-testid="claim-pending-decision"]'),
      ).toBeTruthy()
      expect(buttons()).toContain('Check result')
    })
  })
})

// Gastos pages with a mocked doco.workspaces.payables transport: the queue,
// a bill the worker can pay, one they must ask about, and a draft to register.
describe('gastosPages', () => {
  beforeAll(() => useStubs('gastosPages'))

  const calls = []

  let answers

  const flush = async () => {
    for (let i = 0; i < 6; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  const bill = (extra = {}) => ({
    doctype: 'Purchase Invoice',
    name: 'PI-1',
    party: 'Renta Local',
    bill_no: 'F-77',
    company: 'Doco',
    date: '2026-10-01',
    due_date: '2026-10-07',
    currency: 'MXN',
    total: 1000,
    paid: 400,
    outstanding_amount: 600,
    docstatus: 1,
    overdue: false,
    modified: '2026-10-06 10:00:00',
    items: [{ item_name: 'Renta', qty: 1, uom: 'Mes', amount: 1000 }],
    item_count: 1,
    has_xml: false,
    ...extra,
  })

  let app, root

  async function mountAt(path) {
    const router = createRouter({
      history: createMemoryHistory('/crm'),
      routes: [
        { path: '/gastos', name: 'Gastos', component: Gastos },
        {
          path: '/gastos/factura/:name',
          name: 'GastoFactura',
          component: GastoFactura,
          props: true,
        },
        {
          path: '/compras/orden/:name',
          name: 'CompraOrden',
          component: Gastos,
        },
        { path: '/compras', name: 'Compras', component: Gastos },
        {
          path: '/compras/factura/:name',
          name: 'CompraFactura',
          component: GastoFactura,
          props: true,
        },
      ],
    })
    router.push(path)
    await router.isReady()
    root = document.createElement('div')
    document.body.appendChild(root)
    app = createApp({ template: '<RouterView />' })
    app.use(router)
    app.config.globalProperties.__ = window.__
    app.mount(root)
    await flush()
    return router
  }

  beforeEach(() => {
    calls.length = 0
    gastosBoot.value = null
    forgetPayOptions()
    registrations.value = []
    vi.clearAllMocks()
    window.__ = (text, values) =>
      String(text).replace(/{(\d+)}/g, (match, i) => values?.[i] ?? match)
    answers = {
      get_capabilities: {
        enabled: true,
        user: 'pagos@example.test',
        today: '2026-10-06',
        capabilities: { read: true, submit: true, pay: true, bank: true },
      },
    }
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url, init) => {
        const method = String(url).split('.').pop()
        calls.push([method, JSON.parse(init.body)])
        const answer = answers[method]
        return {
          ok: answer !== undefined,
          status: answer !== undefined ? 200 : 417,
          json: async () =>
            answer !== undefined ? { message: answer } : { exc_type: 'x' },
        }
      }),
    )
  })

  afterEach(() => {
    // A pending registration keeps polling; emptied, the poll stops itself.
    registrations.value = []
    app?.unmount()
    root?.remove()
    vi.unstubAllGlobals()
  })

  describe('Gastos queue', () => {
    it('lists bills owed, soonest due, with what is paid and the overdue count', async () => {
      answers.queue = {
        rows: [bill()],
        has_more: false,
        counts: {
          'por-pagar': 1,
          'por-registrar': 2,
          vencidas: 0,
          capped: false,
          totals: [{ currency: 'MXN', amount: 600 }],
        },
      }
      await mountAt('/gastos?chip=semana')
      const queue = calls.find(([m]) => m === 'queue')[1]
      expect(queue).toMatchObject({ segment: 'por-pagar', chip: 'semana' })
      expect(root.textContent).toContain('Renta Local')
      expect(root.textContent).toContain('Due tomorrow')
      // jsdom's 1024 px window is a desktop: the table says what is paid as
      // the bill's total beside its balance.
      const cells = [...root.querySelector('[data-gastos-fila]').children].map(
        (cell) => cell.textContent.trim(),
      )
      expect(cells[3]).toMatch(/1,000\.00/)
      expect(cells[4]).toMatch(/600\.00/)
      const link = root.querySelector('a[href*="/gastos/factura/PI-1"]')
      expect(decodeURIComponent(link.getAttribute('href'))).toContain(
        'list=/gastos?chip=semana',
      )
    })
    it('the bar opens the budget only for whoever reads the plan', async () => {
      answers.queue = {
        rows: [],
        has_more: false,
        counts: { 'por-pagar': 0, 'por-registrar': 0, vencidas: 0, totals: [] },
      }
      answers.board = {
        label: 'noviembre 2026',
        lines: [{ key: 'gastos:' }],
        totals: { expense: { pct: 2, state: 'ok' } },
      }
      await mountAt('/gastos')
      expect(
        root.querySelector('[data-testid="gastos-presupuesto"]'),
      ).toBeNull()
      expect(calls.some(([m]) => m === 'board')).toBe(false)
      app.unmount()
      root.remove()
      gastosBoot.value = null
      answers.get_capabilities.capabilities.presupuesto = true
      await mountAt('/gastos')
      await flush()
      const door = root.querySelector('[data-testid="gastos-presupuesto"]')
      expect(door).toBeTruthy()
      expect(door.getAttribute('href')).toContain('/gastos/presupuesto')
      expect(door.textContent).toContain('Budget for noviembre 2026')
      expect(door.textContent).toContain('2 % used')
    })
    it('a held bill shows «On hold» in the list', async () => {
      answers.queue = {
        rows: [bill({ on_hold: true })],
        has_more: false,
        counts: { 'por-pagar': 1, 'por-registrar': 0, vencidas: 0, totals: [] },
      }
      await mountAt('/gastos')
      expect(root.textContent).toContain('On hold')
    })
  })

  describe('the bill opened from Compras › Facturas', () => {
    // start_bill holds its answer until the test releases it.
    function holdStart() {
      const answered = globalThis.fetch
      let release
      vi.stubGlobal(
        'fetch',
        vi.fn((url, init) =>
          String(url).endsWith('.start_bill')
            ? new Promise((resolve) => {
                release = () => resolve(answered(url, init))
              })
            : answered(url, init),
        ),
      )
      return () => release()
    }

    it('«Facturar» opens the bill at the tap: «Preparando» with the supplier, then the draft from start_bill’s answer, read no second time', async () => {
      const draftBill = {
        document: bill({ docstatus: 0, paid: 0, outstanding_amount: 0 }),
        schedule: [],
        orders: [],
        payments: [],
        assignments: [],
        actions: [{ key: 'submit', allowed: true }],
      }
      answers.start_bill = {
        bill: 'PI-1',
        order: 'PO-2',
        reused: false,
        invoice: draftBill,
      }
      const release = holdStart()
      startBilling('PO-2', 'orden', {
        party_label: 'Renta Local',
        currency: 'MXN',
      })
      const router = await mountAt(
        '/compras/factura/nueva?list=%2Fcompras%3Fsegment%3Dpor-facturar&desde=PO-2&de=orden',
      )
      expect(root.querySelector('[data-testid="bill-preparing"]')).toBeTruthy()
      expect(
        root.querySelector('[data-testid="bill-status"]').textContent,
      ).toContain('Preparing')
      expect(root.textContent).toContain('Renta Local')
      release()
      await flush()
      expect(router.currentRoute.value.params.name).toBe('PI-1')
      expect(router.currentRoute.value.query).toEqual({
        list: '/compras?segment=por-facturar',
      })
      expect(root.querySelector('[data-testid="bill-preparing"]')).toBeNull()
      expect(root.textContent).toContain('Review and register')
      expect(calls.filter(([m]) => m === 'start_bill')).toHaveLength(1)
      expect(calls.filter(([m]) => m === 'invoice')).toHaveLength(0)
      // Its warehouse part is read for the draft, never for «nueva».
      const almacen = calls.filter(([m]) => m === 'bill_warehouse')
      expect(almacen.map(([, args]) => args)).toEqual([{ name: 'PI-1' }])
    })

    it('a «Facturar» refused goes back to where it was tapped, which says why', async () => {
      const router = await mountAt('/compras')
      startBilling('PO-3', 'orden', { party_label: 'Renta Local' })
      await router.push(
        '/compras/factura/nueva?list=%2Fcompras&desde=PO-3&de=orden',
      )
      await flush()
      await vi.waitFor(() =>
        expect(router.currentRoute.value.path).toBe('/compras'),
      )
      expect(billRefusals.get('PO-3')?.problem.detail).toBeTruthy()
      billRefusals.clear()
    })

    const record = (fiscal, extra = {}) => ({
      document: bill({ ...extra, fiscal }),
      schedule: [],
      orders: [],
      payments: [],
      assignments: [],
      actions: [
        { key: 'pay', allowed: true },
        { key: 'bank', allowed: true },
      ],
    })

    it('a bill with no CFDI says so, offers the upload, and the books mark it a ticket', async () => {
      answers.invoice = record({
        state: 'missing',
        bill_ticket: false,
        supplier_ticket: false,
        can_mark: true,
      })
      answers.sin_cfdi = {
        name: 'PI-1',
        alcance: 'proveedor',
        valor: 1,
        fiscal: 'ticket',
      }
      await mountAt(
        '/compras/factura/PI-1?list=%2Fcompras%3Fsegment%3Dpor-facturar%26foco%3DPI-1',
      )
      const row = root.querySelector('[data-testid="bill-fiscal"]')
      expect(row.textContent).toContain('Missing CFDI')
      // The CFDI is attached in place: a received one for this amount links in one tap.
      answers.bill_options = {
        applies: true,
        state: 'missing',
        evidence: [],
        candidates: [
          {
            source: 'sat',
            ref: 'U-1',
            uuid: 'U-1',
            issuer: 'Renta Local SA',
            total: 1000,
            date: '2026-10-01',
          },
        ],
        can_attach: true,
        can_link_sat: true,
      }
      answers.bill_link = { ...answers.bill_options, state: 'evidence' }
      // The books mark it first: once linked the bill has its CFDI and no marks.
      row.querySelector('[data-sin-cfdi="proveedor"]').click()
      await flush()
      expect(calls.find(([m]) => m === 'sin_cfdi')?.[1]).toMatchObject({
        name: 'PI-1',
        alcance: 'proveedor',
        valor: 1,
      })
      row.querySelector('[data-fiscal-open]').click()
      const link = await vi.waitFor(() => {
        const found = [
          ...document.body.querySelectorAll('[data-fiscal-candidate] button'),
        ].find((b) => b.textContent.trim() === 'Link')
        expect(found).toBeTruthy()
        return found
      })
      link.click()
      await flush()
      expect(calls.find(([m]) => m === 'bill_link')?.[1]).toEqual({
        name: 'PI-1',
        source: 'sat',
        ref: 'U-1',
      })
      expect(row.textContent).toContain('With CFDI')
      // Back returns to Facturas, not Gastos.
      expect(
        root.querySelector('[aria-label="Back to Compras"]'),
      ).not.toBeNull()
    })

    it('Facturas’ «CFDI» opens the bill on its CFDI sheet, and the address forgets it', async () => {
      answers.invoice = {
        ...record({ state: 'missing', can_mark: false }),
        pasos: { can_request_cfdi: true },
      }
      const router = await mountAt(
        '/compras/factura/PI-1?list=%2Fcompras&seccion=fiscal',
      )
      await vi.waitFor(() =>
        expect(
          document.body.querySelector('[data-fiscal-request]'),
        ).not.toBeNull(),
      )
      expect(router.currentRoute.value.query).toEqual({ list: '/compras' })
    })

    it('the step Facturas lit leads, the bolt holds the other doors and the chain says what does not match', async () => {
      answers.invoice = {
        ...record(
          { state: 'missing', can_mark: false },
          { outstanding_amount: 0, paid: 1000 },
        ),
        actions: [],
        pasos: {
          next: { key: 'fiscal', label: 'Falta el CFDI', verb: 'fiscal' },
          can_request_cfdi: true,
          cfdi_requested: null,
          schedule: { date: '2026-10-12', payer: 'ana@x', payer_name: 'Ana' },
          can_schedule: false,
          returns: true,
          repair: { count: 1 },
          can_fix_lines: false,
          match: {
            ok: false,
            lines: [
              {
                item: 'PANT-1',
                item_name: 'Pantalla Zeta',
                ordered: 2,
                received: 2,
                billed: 3,
                issues: ['se facturó 1 más de lo recibido'],
              },
            ],
            stray: [],
            hidden: 0,
          },
        },
      }
      await mountAt('/gastos/factura/PI-1')
      const [first] = root.querySelectorAll('[data-testid="bill-next"] button')
      expect(first.dataset.step).toBe('fiscal')
      expect(
        root.querySelector('[data-testid="bill-schedule"]').textContent,
      ).toContain('Ana')
      expect(
        root.querySelector('[data-testid="compras-cadena-match"]').textContent,
      ).toContain('Pantalla Zeta: pedido 2, recibido 2, facturado 3')
      answers.request_preview = {
        error: null,
        data: {
          canal: 'correo',
          destino: 'facturas@renta.example',
          texto: 'Hola, Renta Local.',
        },
        channels: [{ canal: 'correo', listo: true }],
      }
      answers.request_send = { receipt: 'ok', action: 'ACC-1' }
      first.click()
      const ask = await vi.waitFor(() => {
        const found = document.body.querySelector('[data-fiscal-request]')
        expect(found).toBeTruthy()
        return found
      })
      ask.click()
      const text = await vi.waitFor(() => {
        const found = document.body.querySelector('[data-request-text]')
        expect(found).toBeTruthy()
        return found
      })
      expect(text.textContent).toContain('Hola, Renta Local.')
      expect(calls.some(([m]) => m === 'request_send')).toBe(false)
      document.body.querySelector('[data-request-send]').click()
      await flush()
      expect(calls.find(([m]) => m === 'request_send')?.[1]).toMatchObject({
        name: 'PI-1',
        canal: 'correo',
      })
    })

    it("«Pagar» pays with a bank line or applies the supplier's debit in one tap", async () => {
      answers.invoice = record(null)
      answers.pay_options = {
        name: 'PI-1',
        outstanding_amount: 600,
        currency: 'MXN',
        company_currency: 'MXN',
        today: '2026-10-06',
        accounts: [
          {
            account: 'Saldo Proveedor - X',
            label: 'Saldo Proveedor',
            type: '',
            root_type: 'Asset',
            currency: 'MXN',
            is_default: true,
          },
        ],
        modes: {},
        other_currency: [],
        refusal: null,
        can_pay: true,
        needs_setup: false,
        movimientos: [
          {
            name: 'BT-1',
            amount: 600,
            date: '2026-10-05',
            account_label: 'Banco',
            description: 'SPEI renta',
          },
        ],
        a_favor: [
          {
            doctype: 'Journal Entry',
            name: 'JE-1',
            amount: 200,
            label: 'Póliza',
          },
        ],
        safes: [],
      }
      answers.pay = {
        name: 'PI-1',
        payment_entry: 'PE-9',
        outstanding_amount: 300,
        currency: 'MXN',
        movement: 'BT-1',
        can_cancel: true,
      }
      answers.apply_credit = {
        name: 'PI-1',
        applied: 200,
        outstanding_amount: 400,
        currency: 'MXN',
      }
      await mountAt('/gastos/factura/PI-1')
      const press = async (label) => {
        ;[...document.body.querySelectorAll('button')]
          .find((b) => b.textContent.trim() === label)
          .click()
        await flush()
      }
      await press('Pay')
      expect(document.body.textContent).toContain('Saldo Proveedor · Balance')
      await press('Pay with it')
      expect(calls.find(([m]) => m === 'pay')?.[1]).toMatchObject({
        name: 'PI-1',
        movement: 'BT-1',
      })
      await press('Pay')
      await press('Apply')
      expect(calls.find(([m]) => m === 'apply_credit')?.[1]).toMatchObject({
        name: 'PI-1',
        doctype: 'Journal Entry',
        voucher: 'JE-1',
      })
    })

    it('a bill with its CFDI says so and offers no mark; a site without a fiscal adapter shows no CFDI row', async () => {
      answers.invoice = record({
        state: 'evidence',
        bill_ticket: false,
        supplier_ticket: false,
        can_mark: true,
      })
      await mountAt('/gastos/factura/PI-1')
      const row = root.querySelector('[data-testid="bill-fiscal"]')
      expect(row.textContent).toContain('With CFDI')
      expect(row.querySelector('[data-sin-cfdi]')).toBeNull()
      app.unmount()
      root.remove()
      answers.invoice = record(null)
      await mountAt('/gastos/factura/PI-1')
      expect(root.querySelector('[data-testid="bill-fiscal"]')).toBeNull()
    })

    it('someone who keeps no books sees the state without the marks', async () => {
      answers.invoice = record({
        state: 'ticket',
        bill_ticket: false,
        supplier_ticket: true,
        can_mark: false,
      })
      await mountAt('/gastos/factura/PI-1')
      const row = root.querySelector('[data-testid="bill-fiscal"]')
      expect(row.textContent).toContain('The supplier gives no CFDI')
      expect(row.querySelector('[data-sin-cfdi]')).toBeNull()
    })
  })

  describe('Gastos bill record', () => {
    it('a payer sees the balance, Pagar and the bank status of each payment', async () => {
      answers.invoice = {
        document: bill(),
        schedule: [],
        orders: [{ name: 'PO-9' }],
        payments: [
          {
            name: 'PE-1',
            amount: 400,
            currency: 'MXN',
            posting_date: '2026-10-06',
            reconciled: false,
          },
        ],
        assignments: [],
        actions: [
          { key: 'pay', allowed: true },
          { key: 'bank', allowed: true },
        ],
      }
      await mountAt('/gastos/factura/PI-1')
      expect(root.textContent).toMatch(/Paid .*400.* of/)
      expect(root.textContent).toContain('Pay')
      expect(root.textContent).toContain('Waiting for the bank movement')
      const bank = root.querySelector('a[href^="/contador/bancos"]')
      expect(bank.getAttribute('href')).toContain('return_to=%2Fcrm%2Fgastos')
      expect(
        root.querySelector('a[href*="/compras/orden/PO-9"]'),
      ).not.toBeNull()
    })

    it('a direct on-bill payment names its method without a bank-reconcile link', async () => {
      answers.invoice = {
        document: bill({
          status: 'Paid',
          outstanding_amount: 0,
          paid: 1000,
        }),
        schedule: [],
        orders: [],
        payments: [
          {
            name: 'PI-1',
            amount: 1000,
            currency: 'MXN',
            posting_date: '2026-10-06',
            mode_of_payment: 'Saldo proveedores',
            account: 'Saldo Perfeccel - GD',
            reconciled: false,
            on_bill: true,
          },
        ],
        assignments: [],
        actions: [],
      }
      await mountAt('/gastos/factura/PI-1')
      expect(root.textContent).toContain('Saldo proveedores')
      expect(root.textContent).toContain('Paid on bill')
      expect(root.textContent).not.toContain('Waiting for the bank movement')
      expect(root.textContent).not.toContain('See in bank')
      expect(root.textContent).not.toContain('matches payments with the bank')
      expect(root.querySelector('a[href^="/contador/bancos"]')).toBeNull()
    })

    it('matchWords keeps distinct keys when a purchase order repeats an item', async () => {
      const { matchWords } = await import(
        '@/components/documentos/compras/cadena'
      )
      const rows = matchWords({
        ok: false,
        lines: [
          {
            order: 'PO-1',
            po_detail: 'row-1',
            item: 'SAM-A27',
            item_name: 'Samsung A27',
            ordered: 1,
            received: 0,
            billed: 1,
            issues: ['faltan por recibir 1'],
          },
          {
            order: 'PO-1',
            po_detail: 'row-2',
            item: 'SAM-A27',
            item_name: 'Samsung A27',
            ordered: 1,
            received: 0,
            billed: 1,
            issues: ['faltan por recibir 1'],
          },
        ],
        stray: [],
      })
      expect(rows).toHaveLength(2)
      expect(new Set(rows.map((r) => r.key)).size).toBe(2)
    })

    it('the bar names the supplier with its state and folio; Pagar leads and Escáner receives its goods', async () => {
      answers.invoice = {
        document: bill({ overdue: true }),
        schedule: [],
        orders: [],
        payments: [],
        assignments: [],
        actions: [{ key: 'pay', allowed: true }],
      }
      answers.bill_warehouse = {
        stock: true,
        update_stock: true,
        scanner: true,
        can_open: true,
        receipts: [],
        warehouses: ['Tienda - GD'],
        receive: { allowed: true, code: null, reason: null },
        inbounds: [],
        tasks: [],
      }
      await mountAt('/gastos/factura/PI-1')
      expect(root.querySelector('[data-appbar-title]').textContent.trim()).toBe(
        'Renta Local',
      )
      expect(
        root.querySelector('[data-testid="bill-status"]').textContent,
      ).toBe('Overdue')
      expect(root.textContent).toContain('Bill F-77')
      const [first] = root.querySelectorAll('[data-testid="bill-next"] button')
      expect(first.dataset.step).toBe('pay')
      expect(calls.find(([m]) => m === 'bill_warehouse')?.[1]).toEqual({
        name: 'PI-1',
      })
      const receive = root.querySelector('a[href^="/scan/inbound?"]')
      expect(receive.textContent).toContain('Verify and put away')
      const url = new URL(receive.getAttribute('href'), 'https://x.invalid')
      expect(url.searchParams.get('source_name')).toBe('PI-1')
      expect(url.searchParams.get('return_to')).toBe('/crm/gastos/factura/PI-1')
    })

    it('a worker who cannot pay gets the reason and «Ask for approval», never a dead button', async () => {
      answers.invoice = {
        document: bill(),
        schedule: [],
        orders: [],
        payments: [],
        assignments: [{ user: 'jefa@example.test', full_name: 'Jefa' }],
        actions: [
          {
            key: 'pay',
            allowed: false,
            reason: 'Los pagos los hace un administrador de cuentas.',
            fallback: 'pay',
          },
        ],
      }
      await mountAt('/gastos/factura/PI-1')
      expect(root.textContent).toContain(
        'Los pagos los hace un administrador de cuentas.',
      )
      const buttons = [...root.querySelectorAll('button')].map((b) =>
        b.textContent.trim(),
      )
      expect(buttons).toContain('Ask for approval')
      expect(buttons).not.toContain('Pay')
      expect(root.textContent).toContain('Waiting on: Jefa')
    })

    it('a held bill says why; an Accounts Manager releases it and then can pay', async () => {
      const held = {
        document: bill({ on_hold: true, release_date: '2026-10-11' }),
        schedule: [],
        orders: [],
        payments: [],
        assignments: [],
        actions: [
          {
            key: 'pay',
            allowed: false,
            reason: 'Esta factura está retenida hasta el 11-10-2026.',
            fallback: 'release',
          },
        ],
      }
      answers.invoice = held
      answers.release_hold = {
        name: 'PI-1',
        on_hold: false,
        bill: {
          ...held,
          document: bill(),
          actions: [{ key: 'pay', allowed: true }],
        },
      }
      await mountAt('/gastos/factura/PI-1')
      expect(root.textContent).toContain('retenida hasta el 11-10-2026')
      expect(root.textContent).toContain('On hold')
      const buttons = () => [...root.querySelectorAll('button')]
      expect(buttons().map((b) => b.textContent.trim())).not.toContain('Pay')
      const reads = calls.filter(([m]) => m === 'invoice').length
      buttons()
        .find((b) => b.textContent.trim() === 'Release hold')
        .click()
      await flush()
      const release = calls.find(([m]) => m === 'release_hold')[1]
      expect(release).toMatchObject({ name: 'PI-1', with_bill: 1 })
      // The answer paints the released bill: no read of it.
      expect(calls.filter(([m]) => m === 'invoice').length).toBe(reads)
      expect(release.request_id).toBeTruthy()
      expect(root.textContent).toContain('Hold released')
      expect(buttons().map((b) => b.textContent.trim())).toContain('Pay')
    })

    it('someone who cannot release a held bill asks for a review', async () => {
      answers.invoice = {
        document: bill({ on_hold: true }),
        schedule: [],
        orders: [],
        payments: [],
        assignments: [],
        actions: [
          {
            key: 'pay',
            allowed: false,
            reason: 'Esta factura está retenida.',
            fallback: 'review',
          },
        ],
      }
      await mountAt('/gastos/factura/PI-1')
      const labels = [...root.querySelectorAll('button')].map((b) =>
        b.textContent.trim(),
      )
      expect(labels).toContain('Ask for a review')
      expect(labels).not.toContain('Release hold')
    })

    it('«Pagar» shows the account the bill pays from and the rate it posts', async () => {
      answers.invoice = {
        document: bill({ currency: 'USD' }),
        schedule: [],
        orders: [],
        payments: [],
        assignments: [],
        actions: [{ key: 'pay', allowed: true }],
      }
      answers.pay_options = {
        name: 'PI-1',
        outstanding_amount: 100,
        currency: 'USD',
        company_currency: 'MXN',
        today: '2026-10-06',
        accounts: [
          {
            account: 'Banco - X',
            label: 'Banco',
            type: 'Bank',
            currency: 'MXN',
          },
        ],
        other_currency: [
          {
            account: 'Euros - X',
            label: 'Euros',
            type: 'Bank',
            currency: 'EUR',
          },
        ],
        fixed_by: 'Transferencia',
        refusal: null,
        exchange_rate: {
          from: 'USD',
          to: 'MXN',
          rate: 18.5,
          date: '2026-10-06',
          missing: null,
        },
        can_pay: true,
        needs_setup: false,
      }
      await mountAt('/gastos/factura/PI-1')
      ;[...root.querySelectorAll('button')]
        .find((b) => b.textContent.trim() === 'Pay')
        .click()
      await flush()
      const text = document.body.textContent
      expect(text).toContain(
        'set to be paid by Transferencia, so it is paid from Banco',
      )
      expect(text).toContain('Exchange rate (USD to MXN)')
      expect(text).toContain('Rate on file for 2026-10-06: 18.5')
      expect(text).toContain('1,850')
      expect(text).toContain('Euros · EUR')
      const account = document.body.querySelector('[role="combobox"]')
      expect(account.hasAttribute('disabled')).toBe(true)
    })

    it('«R» from the list opens «Review and register» on the bill at once, and the address forgets it', async () => {
      answers.invoice = {
        document: bill({ docstatus: 0, paid: 0, outstanding_amount: 0 }),
        schedule: [],
        orders: [],
        payments: [],
        assignments: [],
        actions: [{ key: 'submit', allowed: true }],
      }
      const router = await mountAt(
        '/gastos/factura/PI-1?list=%2Fgastos%3Ffoco%3DPI-1&accion=registrar',
      )
      await vi.waitFor(() =>
        expect(document.body.textContent).toContain(
          'It registers in the background',
        ),
      )
      expect(document.body.querySelector('[role="dialog"]')).not.toBeNull()
      expect(router.currentRoute.value.query).toEqual({
        list: '/gastos?foco=PI-1',
      })
      // One read of the bill: the cleaned address keeps the page.
      expect(calls.filter(([m]) => m === 'invoice')).toHaveLength(1)
    })

    it('a draft offers «Review and register»', async () => {
      answers.invoice = {
        document: bill({ docstatus: 0, paid: 0, outstanding_amount: 0 }),
        schedule: [],
        orders: [],
        payments: [],
        assignments: [],
        actions: [{ key: 'submit', allowed: true }],
      }
      await mountAt('/gastos/factura/PI-1')
      expect(root.textContent).toContain('Review and register')
      expect(root.textContent).toContain('Draft')
    })

    const draft = (extra = {}) => ({
      document: bill({ docstatus: 0, paid: 0, outstanding_amount: 0 }),
      schedule: [],
      orders: [],
      payments: [],
      assignments: [],
      actions: [{ key: 'submit', allowed: true }],
      ...extra,
    })
    const press = async (label) => {
      const button = [...document.body.querySelectorAll('button')].find(
        (b) => b.textContent.trim() === label,
      )
      button.click()
      await flush()
    }

    it('«Register» queues in the background and frees the page at once', async () => {
      answers.invoice = draft()
      answers.submit_bill = { name: 'PI-1', docstatus: 0, queued: true }
      await mountAt('/gastos/factura/PI-1')
      await press('Review and register')
      expect(document.body.textContent).toContain(
        'It registers in the background',
      )
      await press('Register')
      const sent = calls.find(([m]) => m === 'submit_bill')[1]
      expect(sent).toMatchObject({ name: 'PI-1', background: 1 })
      expect(sent.request_id).toBeTruthy()
      expect(registrationOf('PI-1')).toMatchObject({
        state: 'queued',
        party: 'Renta Local',
        total: 1000,
      })
      expect(root.textContent).toContain('Registering…')
      expect(root.textContent).toContain('Back to Gastos')
      expect(root.textContent).not.toContain('Review and register')
      expect(document.body.querySelector('[role="dialog"]')).toBeNull()
    })

    it('a bill opened from its order goes back to the order once registered', async () => {
      answers.invoice = draft()
      answers.submit_bill = { name: 'PI-1', docstatus: 0, queued: true }
      const router = await mountAt(
        '/gastos/factura/PI-1?return_to=%2Fcrm%2Fcompras%2Forden%2FPO-1&return_label=Compras',
      )
      await press('Review and register')
      await press('Register')
      expect(router.currentRoute.value.path).toBe('/compras/orden/PO-1')
    })

    it('a bill drafted from a capture stays on screen once registered', async () => {
      // Captured from Compras: that list shows orders, never this bill.
      answers.invoice = draft()
      answers.submit_bill = { name: 'PI-1', docstatus: 0, queued: true }
      const router = await mountAt(
        '/gastos/factura/PI-1?return_to=%2Fcrm%2Fcompras&return_label=Compras&captura=CAP-2026-00056',
      )
      await press('Review and register')
      await press('Register')
      expect(router.currentRoute.value.path).toBe('/gastos/factura/PI-1')
      expect(root.textContent).toContain('Registering…')
      expect(root.textContent).toContain('Back to Compras')
    })

    const refused = (fix, message = 'Supplier Renta Local is disabled') =>
      draft({ registration: { state: 'failed', message, fix } })

    it('a deactivated supplier: «Activate supplier and register» in one step', async () => {
      answers.invoice = refused({
        kind: 'supplier_disabled',
        supplier: 'SUP-1',
        supplier_name: 'Renta Local',
        can_fix: true,
      })
      answers.fix_and_register = { name: 'PI-1', docstatus: 0, queued: true }
      await mountAt('/gastos/factura/PI-1')
      expect(root.textContent).toContain(
        'The supplier Renta Local is deactivated',
      )
      // The card carries the way on; no second «Review and register» beside it.
      expect(root.textContent).not.toContain('Review and register')
      await press('Activate supplier and register')
      const sent = calls.find(([m]) => m === 'fix_and_register')[1]
      expect(sent).toMatchObject({ name: 'PI-1', fix: 'supplier_disabled' })
      expect(registrationOf('PI-1').state).toBe('queued')
    })

    it('a fix this worker cannot make offers the ask, with what ERPNext said', async () => {
      answers.invoice = refused({
        kind: 'supplier_disabled',
        supplier: 'SUP-1',
        supplier_name: 'Renta Local',
        can_fix: false,
      })
      await mountAt('/gastos/factura/PI-1')
      expect(root.textContent).toContain('Supplier Renta Local is disabled')
      expect(root.textContent).toContain('whoever manages suppliers')
      expect(root.textContent).toContain('Ask someone to activate it')
      expect(root.textContent).not.toContain('Activate supplier and register')
    })

    it('a closed period: pick an open date, then change it and register', async () => {
      answers.invoice = refused(
        {
          kind: 'closed_period',
          posting_date: '2026-10-01',
          suggested_date: '2026-10-06',
          can_fix: true,
        },
        'You cannot create a Purchase Invoice within the closed Accounting Period Oct',
      )
      answers.fix_and_register = { name: 'PI-1', docstatus: 0, queued: true }
      await mountAt('/gastos/factura/PI-1')
      expect(root.textContent).toContain('falls in a closed accounting period')
      await press('Change the date and register')
      const sent = calls.find(([m]) => m === 'fix_and_register')[1]
      expect(sent).toMatchObject({
        fix: 'closed_period',
        posting_date: '2026-10-06',
      })
    })

    it('anything else: ERPNext’s sentence, «Try again» and the review ask', async () => {
      answers.invoice = refused(
        { kind: 'other' },
        'Expense account is mandatory',
      )
      await mountAt('/gastos/factura/PI-1')
      expect(root.textContent).toContain('The bill could not be registered')
      expect(root.textContent).toContain('Expense account is mandatory')
      expect(root.textContent).toContain('Try again')
      expect(root.textContent).toContain('Ask for a review')
    })

    it('the review ask never goes back to the one asking', async () => {
      answers.invoice = refused(
        { kind: 'other' },
        'Expense account is mandatory',
      )
      answers.approval_options = {
        candidates: [],
        fallback: null,
        fallback_to: [],
      }
      await mountAt('/gastos/factura/PI-1')
      await press('Ask for a review')
      expect(document.body.textContent).toContain(
        'the request would come back to you',
      )
      const send = document.body.querySelector('[data-testid="approval-send"]')
      expect(send.disabled).toBe(true)
    })

    it('«Editar › Guardar» on a draft saves the bill, then reads it again', async () => {
      answers.invoice = {
        document: bill({ docstatus: 0, paid: 0, outstanding_amount: 0 }),
        schedule: [],
        orders: [],
        payments: [],
        assignments: [],
        actions: [{ key: 'submit', allowed: true }],
      }
      answers.record = {
        doctype: 'Purchase Invoice',
        name: 'PI-1',
        header: { docstatus: 0 },
        items: { rows: [] },
        actions: { edit: { allowed: true } },
        doc: { name: 'PI-1', docstatus: 0, bill_no: 'F-77' },
        modified: '2026-10-06 10:00:00',
      }
      answers.form = {
        fields: [{ fieldname: 'bill_no', fieldtype: 'Data', label: 'Folio' }],
        items: null,
      }
      answers.save = { doctype: 'Purchase Invoice', name: 'PI-1' }
      await mountAt('/gastos/factura/PI-1')
      // the record kit reads the record once the page painted
      const edit = await vi.waitFor(() => {
        const button = root.querySelector('[data-step="edit"]')
        if (!button) throw new Error('no «Editar» yet')
        return button
      })
      edit.click()
      const field = await vi.waitFor(() => {
        const input = document.body.querySelector('#doc-f-bill_no')
        if (!input) throw new Error('no form yet')
        return input
      })
      field.value = 'F-78'
      field.dispatchEvent(new Event('input'))
      await flush()
      const reads = calls.filter(([m]) => m === 'record').length
      document.body
        .querySelector('[data-testid="documentos-edit-save"]')
        .click()
      await flush()
      const saved = calls.filter(([m]) => m === 'save')
      expect(saved).toHaveLength(1)
      expect(saved[0][1]).toMatchObject({
        doctype: 'Purchase Invoice',
        name: 'PI-1',
        modified: '2026-10-06 10:00:00',
      })
      expect(JSON.parse(saved[0][1].values)).toEqual({ bill_no: 'F-78' })
      expect(calls.filter(([m]) => m === 'record').length).toBeGreaterThan(
        reads,
      )
      expect(toast.success).toHaveBeenCalledWith('Draft saved')
    })
  })

  describe('background registrations', () => {
    it('the realtime outcome settles the bill and says so, once', async () => {
      const handlers = {}
      const socket = { on: (event, fn) => (handlers[event] = fn) }
      upsertRegistration({
        name: 'PI-9',
        party: 'Renta Local',
        total: 500,
        currency: 'MXN',
        state: 'queued',
        startedAt: Date.now(),
      })
      answers.registration = { name: 'PI-9', state: 'queued' }
      watchRegistrations({ socket })
      await flush()
      const changed = vi.fn()
      window.addEventListener(REGISTRATION_CHANGED, changed)
      handlers[REGISTRATION_EVENT]({ name: 'PI-9', state: 'done' })
      handlers[REGISTRATION_EVENT]({ name: 'PI-9', state: 'done' })
      window.removeEventListener(REGISTRATION_CHANGED, changed)
      expect(registrationOf('PI-9').state).toBe('done')
      expect(changed).toHaveBeenCalledTimes(1)
      expect(toast.success).toHaveBeenCalledTimes(1)
      expect(toast.success.mock.calls[0][0]).toContain('Renta Local')
    })

    it('«Registrar» from a list: «Registrando…» before the quick checks answer; their refusal settles it there with why, and no toast says it again', async () => {
      let answer
      // Only the registration's own call is answered here: a poll an earlier
      // test left running may ask about its bills meanwhile.
      vi.stubGlobal(
        'fetch',
        vi.fn(
          (url) =>
            new Promise((resolve) => {
              if (String(url).endsWith('.submit_bill')) answer = resolve
            }),
        ),
      )
      const asked = (method, name) =>
        fetch.mock.calls.filter(
          ([url, init]) =>
            String(url).endsWith(`.${method}`) &&
            JSON.parse(init.body).name === name,
        )
      const sent = registerInBackground(
        {
          name: 'PI-7',
          party: 'Renta Local',
          total: 500,
          currency: 'MXN',
          modified: '2026-10-06 10:00:00',
        },
        { atTap: true },
      )
      expect(registrationOf('PI-7')).toMatchObject({ state: 'queued' })
      // The tray (mounted by that entry) asks nothing before the quick checks
      // answer: the server knows nothing of it yet.
      watchRegistrations({})
      await flush()
      expect(asked('submit_bill', 'PI-7')).toHaveLength(1)
      expect(asked('registration', 'PI-7')).toHaveLength(0)
      expect(registrationOf('PI-7')).toMatchObject({ state: 'queued' })
      answer({
        ok: false,
        status: 417,
        json: async () => ({
          exc_type: 'ValidationError',
          _server_messages: JSON.stringify([
            JSON.stringify({ message: 'Accounting Period is closed' }),
          ]),
        }),
      })
      await expect(sent).rejects.toBeTruthy()
      expect(registrationOf('PI-7')).toMatchObject({
        state: 'failed',
        message: 'Accounting Period is closed',
      })
      // The row and the tray say it; a toast would be its third copy.
      expect(toast.error).not.toHaveBeenCalled()
    })

    it('a refusal stays until dismissed, with the server sentence', async () => {
      upsertRegistration({
        name: 'PI-8',
        party: 'Renta Local',
        state: 'queued',
        startedAt: Date.now(),
      })
      answers.registration = {
        name: 'PI-8',
        state: 'failed',
        message: 'Accounting Period is closed',
      }
      watchRegistrations({})
      await flush()
      expect(registrationOf('PI-8')).toMatchObject({
        state: 'failed',
        message: 'Accounting Period is closed',
      })
      expect(toast.error.mock.calls[0][0]).toContain(
        'Accounting Period is closed',
      )
    })
  })

  // «Pagar» answers at the tap: the sheet opens filled (its options read with
  // the bill), closes at the tap with «Pagando…», the answer paints the bill,
  // a refusal reopens it as typed with the reason.
  describe('Pagar answers at the tap', () => {
    const owed = (extra = {}) => ({
      document: bill({ paid: 0, outstanding_amount: 1000, ...extra }),
      schedule: [],
      orders: [],
      payments: [],
      assignments: [],
      actions: [{ key: 'pay', allowed: true }],
    })
    const OPTIONS = {
      name: 'PI-1',
      outstanding_amount: 1000,
      currency: 'MXN',
      company_currency: 'MXN',
      today: '2026-10-06',
      accounts: [
        {
          account: 'Caja - X',
          label: 'Caja',
          type: 'Cash',
          currency: 'MXN',
          is_default: true,
        },
      ],
      modes: {},
      other_currency: [],
      refusal: null,
      can_pay: true,
      needs_setup: false,
      movimientos: [],
      a_favor: [],
      safes: [],
    }
    // pay waits for the test to answer it; whatever a test leaves held is
    // refused after it, so the one write queue never stays blocked
    let unanswered = []
    afterEach(async () => {
      for (const resolve of unanswered)
        resolve({ ok: false, status: 417, json: async () => ({}) })
      unanswered = []
      await flush()
    })
    function holdPay() {
      const held = []
      unanswered = held
      const base = globalThis.fetch
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url, init) => {
          if (String(url).split('.').pop() !== 'pay') return base(url, init)
          calls.push(['pay', JSON.parse(init.body)])
          return new Promise((resolve) => held.push(resolve))
        }),
      )
      return {
        held,
        answer: (i, message) =>
          held[i]({ ok: true, status: 200, json: async () => ({ message }) }),
        refuse: (i, text, exc = 'ValidationError') =>
          held[i]({
            ok: false,
            status: exc === 'PermissionError' ? 403 : 417,
            json: async () => ({
              exc_type: exc,
              _server_messages: JSON.stringify([
                JSON.stringify({ message: text }),
              ]),
            }),
          }),
      }
    }
    const inDialog = (label) =>
      [...document.body.querySelectorAll('[role="dialog"] button')].find(
        (b) => b.textContent.trim() === label,
      )
    const amountField = () =>
      document.body.querySelector('[role="dialog"] input[type="number"]')
    const count = (method) => calls.filter(([m]) => m === method).length
    async function openFilled() {
      await vi.waitFor(() => expect(count('pay_options')).toBe(1))
      root.querySelector('[data-testid="bill-next"] [data-step="pay"]').click()
      await nextTick()
    }
    async function typeAndPay(amount) {
      const field = amountField()
      field.value = amount
      field.dispatchEvent(new Event('input'))
      await nextTick()
      inDialog('Pay').click()
      await nextTick()
    }

    it('opens filled from the options read with the bill', async () => {
      answers.invoice = owed()
      answers.pay_options = OPTIONS
      await mountAt('/gastos/factura/PI-1')
      await openFilled()
      // In the frame it opens: no «Cargando cuentas…», no second read.
      expect(document.body.textContent).not.toContain('Loading accounts')
      expect(document.body.textContent).toContain('Owed: $1,000.00')
      expect(amountField().value).toBe('1000')
      expect(count('pay_options')).toBe(1)
    })

    it('closes at the tap with «Pagando…»; the answer paints the bill without reading it again', async () => {
      answers.invoice = owed()
      answers.pay_options = OPTIONS
      const pay = holdPay()
      await mountAt('/gastos/factura/PI-1')
      await openFilled()
      await typeAndPay('400')
      // Before the server answers: the sheet is gone, the bill says «Pagando…»
      // with what it leaves owing, never «Pagada».
      expect(pay.held).toHaveLength(1)
      await vi.waitFor(() => expect(amountField()).toBeNull())
      const hero = root.querySelector('[data-testid="bill-hero"]')
      expect(root.querySelector('[data-bill-paying]').textContent).toContain(
        'Paying…',
      )
      expect(
        root.querySelector('[data-testid="bill-status"]').textContent,
      ).toBe('Paying…')
      expect(hero.textContent).toContain('$600.00 will be left')
      expect(hero.querySelector('[data-step="pay"]')).toBeNull()
      expect(calls.find(([m]) => m === 'pay')[1]).toMatchObject({
        name: 'PI-1',
        amount: 400,
        with_bill: 1,
      })
      const reads = count('invoice')
      pay.answer(0, {
        name: 'PI-1',
        payment_entry: 'PE-1',
        outstanding_amount: 600,
        status: 'Partly Paid',
        currency: 'MXN',
        can_cancel: true,
        bill: owed({ paid: 400, outstanding_amount: 600 }),
      })
      await flush()
      expect(root.querySelector('[data-bill-paying]')).toBeNull()
      expect(hero.textContent).toContain('Paid $400.00 of $1,000.00')
      expect(hero.textContent).toContain('Saved. $600.00 still owed.')
      expect(count('invoice')).toBe(reads)
      expect(toast.success).toHaveBeenCalledWith(
        'Payment PE-1 saved',
        expect.objectContaining({
          action: expect.objectContaining({ label: 'Undo' }),
        }),
      )
    })

    it('a refusal puts the bill back and reopens the sheet as typed, with the reason', async () => {
      answers.invoice = owed()
      answers.pay_options = OPTIONS
      const pay = holdPay()
      await mountAt('/gastos/factura/PI-1')
      await openFilled()
      await typeAndPay('250')
      pay.refuse(0, 'El periodo está cerrado.')
      await flush()
      expect(root.querySelector('[data-bill-paying]')).toBeNull()
      expect(amountField().value).toBe('250')
      const reason = document.body.querySelector(
        '[role="dialog"] [role="alert"]',
      )
      expect(reason.textContent).toContain('El periodo está cerrado.')
      // Any refusal a person can resolve offers the ask beside its reason.
      expect(inDialog('Ask for a review')).toBeTruthy()
      expect(
        root.querySelector('[data-testid="bill-next"] [data-step="pay"]'),
      ).toBeTruthy()
    })

    it('«Aplicar» refused reopens the sheet with the reason and the ask', async () => {
      answers.invoice = owed()
      answers.pay_options = {
        ...OPTIONS,
        a_favor: [
          {
            doctype: 'Payment Entry',
            name: 'ACC-PAY-ANT01',
            amount: 500,
            label: 'Anticipo',
            date: '2026-10-01',
          },
        ],
      }
      const base = globalThis.fetch
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url, init) => {
          if (!String(url).endsWith('.apply_credit')) return base(url, init)
          calls.push(['apply_credit', JSON.parse(init.body)])
          return {
            ok: false,
            status: 417,
            json: async () => ({
              exc_type: 'ValidationError',
              _server_messages: JSON.stringify([
                JSON.stringify({
                  message: 'Ese anticipo ya se aplicó a otra factura.',
                }),
              ]),
            }),
          }
        }),
      )
      await mountAt('/gastos/factura/PI-1')
      await openFilled()
      inDialog('Apply').click()
      await flush()
      expect(count('apply_credit')).toBe(1)
      await vi.waitFor(() =>
        expect(
          document.body.querySelector('[role="dialog"] [role="alert"]')
            ?.textContent,
        ).toContain('Ese anticipo ya se aplicó a otra factura.'),
      )
      expect(inDialog('Ask for a review')).toBeTruthy()
      expect(root.querySelector('[data-bill-paying]')).toBeNull()
    })

    it('a bill opened again while its payment saves shows the answer once it ends, after one more read', async () => {
      answers.invoice = owed()
      answers.pay_options = OPTIONS
      // Sent from a copy of the bill page that has left since.
      let answer
      const api = vi.fn(() => new Promise((resolve) => (answer = resolve)))
      const outcome = sendPayment(
        api,
        'PI-1',
        { account: 'Caja - X', amount: '400', reference_date: '2026-10-06' },
        { owed: 1000, currency: 'MXN' },
      )
      await mountAt('/gastos/factura/PI-1')
      const hero = () => root.querySelector('[data-testid="bill-hero"]')
      expect(hero().textContent).toContain('$600.00 will be left')
      const reads = count('invoice')
      answers.invoice = owed({ paid: 400, outstanding_amount: 600 })
      await vi.waitFor(() => expect(api).toHaveBeenCalled())
      answer({
        name: 'PI-1',
        payment_entry: 'PE-1',
        outstanding_amount: 600,
        status: 'Partly Paid',
        currency: 'MXN',
      })
      expect((await outcome).status).toBe('done')
      await flush()
      expect(count('invoice')).toBe(reads + 1)
      expect(hero().textContent).toContain('Paid $400.00 of $1,000.00')
    })

    it('a refusal the sheet cannot fix (permission) offers the ask beside the reason', async () => {
      answers.invoice = owed()
      answers.pay_options = OPTIONS
      const pay = holdPay()
      await mountAt('/gastos/factura/PI-1')
      await openFilled()
      await typeAndPay('250')
      pay.refuse(
        0,
        'No puedes pagar facturas de esta empresa.',
        'PermissionError',
      )
      await flush()
      expect(amountField().value).toBe('250')
      inDialog('Ask for a review').click()
      await flush()
      expect(amountField()).toBeNull()
      expect(document.body.textContent).toContain(
        'No puedes pagar facturas de esta empresa.',
      )
    })

    it('on a page that does not follow «Pagando…» (Compras › Facturas) the sheet waits on the bill, and an answer after the page left still says why', async () => {
      answers.pay_options = OPTIONS
      const pay = holdPay()
      const open = ref(false)
      const shown = ref(true)
      const onFailed = vi.fn()
      const Host = {
        setup: () => () =>
          shown.value
            ? h(PayDialog, {
                modelValue: open.value,
                'onUpdate:modelValue': (value) => (open.value = value),
                name: 'PI-1',
                party: 'Renta Local',
                onPaid: vi.fn(),
                onFailed,
              })
            : null,
      }
      const router = createRouter({
        history: createMemoryHistory('/crm'),
        routes: [
          { path: '/compras', name: 'Compras', component: Host },
          {
            path: '/gastos/factura/:name',
            name: 'GastoFactura',
            component: GastoFactura,
            props: true,
          },
        ],
      })
      router.push('/compras')
      await router.isReady()
      root = document.createElement('div')
      document.body.appendChild(root)
      app = createApp({ template: '<RouterView />' })
      app.use(router)
      app.config.globalProperties.__ = window.__
      app.mount(root)
      open.value = true
      await vi.waitFor(() => expect(amountField()).toBeTruthy())
      await typeAndPay('1000')
      await vi.waitFor(() => expect(amountField()).toBeNull())
      // Opened again while it saves: «Pagando…», and nothing more is sent.
      open.value = true
      await flush()
      const busy = inDialog('Paying…')
      expect(busy.disabled).toBe(true)
      busy.click()
      await flush()
      expect(pay.held).toHaveLength(1)
      open.value = false
      shown.value = false
      await flush()
      pay.refuse(0, 'El periodo está cerrado.')
      await flush()
      expect(onFailed).not.toHaveBeenCalled()
      const [text, options] = toast.error.mock.calls.at(-1)
      expect(text).toBe('Renta Local was not paid. El periodo está cerrado.')
      expect(options.action.label).toBe('Open bill')
    })

    it('on a page that does not follow «Pagando…», a sheet opened again while it saves says why when it is refused', async () => {
      answers.pay_options = OPTIONS
      const pay = holdPay()
      const open = ref(false)
      const onFailed = vi.fn()
      const Host = {
        setup: () => () =>
          h(PayDialog, {
            modelValue: open.value,
            'onUpdate:modelValue': (value) => (open.value = value),
            name: 'PI-1',
            party: 'Renta Local',
            onPaid: vi.fn(),
            onFailed,
          }),
      }
      root = document.createElement('div')
      document.body.appendChild(root)
      app = createApp(Host)
      app.config.globalProperties.__ = window.__
      app.use(
        createRouter({
          history: createMemoryHistory('/crm'),
          routes: [{ path: '/', component: Host }],
        }),
      )
      app.mount(root)
      open.value = true
      await vi.waitFor(() => expect(amountField()).toBeTruthy())
      await typeAndPay('300')
      await vi.waitFor(() => expect(amountField()).toBeNull())
      open.value = true
      await flush()
      expect(inDialog('Paying…').disabled).toBe(true)
      pay.refuse(0, 'El periodo está cerrado.')
      await flush()
      expect(onFailed).toHaveBeenCalled()
      expect(
        document.body.querySelector('[role="dialog"] [role="alert"]')
          .textContent,
      ).toContain('El periodo está cerrado.')
      expect(amountField().value).toBe('300')
      expect(inDialog('Pay').disabled).toBe(false)
    })

    it('on a narrow list a row saving reads «Pagando…» before its folio, so a long folio is cut and the state is not', async () => {
      window.innerWidth = 800
      window.dispatchEvent(new Event('resize'))
      try {
        answers.queue = {
          rows: [
            bill({
              bill_no: '5A3C9E21-7B44-4D0A-9C1E-2F6B8D4A1E07',
              paid: 0,
              outstanding_amount: 1000,
            }),
          ],
          has_more: false,
          counts: {
            'por-pagar': 1,
            'por-registrar': 0,
            vencidas: 0,
            capped: false,
            totals: [{ currency: 'MXN', amount: 1000 }],
          },
        }
        await mountAt('/gastos')
        const line = () =>
          root
            .querySelector('[data-row-key="PI-1"] span.block.truncate.text-sm')
            .textContent.trim()
        expect(line()).toBe('5A3C9E21-7B44-4D0A-9C1E-2F6B8D4A1E07 · To pay')
        paying.set('PI-1', {
          kind: 'pay',
          amount: 1000,
          currency: 'MXN',
          after: 0,
        })
        await nextTick()
        expect(line()).toBe('Paying… · 5A3C9E21-7B44-4D0A-9C1E-2F6B8D4A1E07')
      } finally {
        paying.delete('PI-1')
        window.innerWidth = 1024
        window.dispatchEvent(new Event('resize'))
        await flush()
      }
    })

    it('a refusal after the page moved to another bill says why, with «Abrir factura»', async () => {
      answers.invoice = owed()
      answers.pay_options = OPTIONS
      const pay = holdPay()
      const router = await mountAt('/gastos/factura/PI-1')
      await openFilled()
      await typeAndPay('1000')
      await router.push('/gastos/factura/PI-2')
      await flush()
      pay.refuse(0, 'El periodo está cerrado.')
      await flush()
      expect(amountField()).toBeNull()
      const [text, options] = toast.error.mock.calls.at(-1)
      expect(text).toBe('Renta Local was not paid. El periodo está cerrado.')
      expect(options.action.label).toBe('Open bill')
      options.action.onClick()
      await flush()
      expect(router.currentRoute.value.params.name).toBe('PI-1')
      // The bill opens on «Pagar» with what was typed, and the reason.
      await vi.waitFor(() => expect(amountField()?.value).toBe('1000'))
      expect(
        document.body.querySelector('[role="dialog"] [role="alert"]')
          .textContent,
      ).toContain('El periodo está cerrado.')
    })

    const twoOwed = () => ({
      rows: [
        bill({ name: 'PI-1', paid: 0, outstanding_amount: 1000 }),
        bill({
          name: 'PI-2',
          bill_no: 'F-78',
          paid: 0,
          outstanding_amount: 500,
        }),
      ],
      has_more: false,
      counts: {
        'por-pagar': 2,
        'por-registrar': 0,
        vencidas: 0,
        capped: false,
        totals: [{ currency: 'MXN', amount: 1500 }],
      },
    })
    async function payBothFromList() {
      const boxes = root.querySelectorAll(
        '[role="listbox"] input[type="checkbox"]',
      )
      boxes[0].click()
      boxes[1].click()
      await flush()
      ;[...root.querySelectorAll('[data-power-bulkbar] button')]
        .find((b) => b.textContent.trim() === 'Pay')
        .click()
      await vi.waitFor(() => expect(inDialog('Pay 2 bills')).toBeTruthy())
      inDialog('Pay 2 bills').click()
      await flush()
    }
    const paidAnswer = (name, entry) => ({
      name,
      payment_entry: entry,
      outstanding_amount: 0,
      status: 'Paid',
      currency: 'MXN',
      can_cancel: true,
    })

    it('the list opened again while a payment saves reads it once it ends; the row this page did not paint is not kept', async () => {
      answers.queue = twoOwed()
      let answer
      const api = vi.fn(() => new Promise((resolve) => (answer = resolve)))
      const outcome = sendPayment(
        api,
        'PI-1',
        { account: 'Caja - X', amount: '1000', reference_date: '2026-10-06' },
        { owed: 1000, currency: 'MXN' },
      )
      await mountAt('/gastos')
      expect(root.querySelector('[data-row-key="PI-1"]')).toBeTruthy()
      const reads = count('queue')
      const after = twoOwed()
      answers.queue = {
        ...after,
        rows: after.rows.slice(1),
        counts: {
          ...after.counts,
          'por-pagar': 1,
          totals: [{ currency: 'MXN', amount: 500 }],
        },
      }
      await vi.waitFor(() => expect(api).toHaveBeenCalled())
      answer(paidAnswer('PI-1', 'PE-1'))
      expect((await outcome).status).toBe('done')
      await flush()
      expect(count('queue')).toBe(reads + 1)
      expect(root.querySelector('[data-row-key="PI-1"]')).toBeNull()
      expect(root.querySelector('[data-row-key="PI-2"]')).toBeTruthy()
    })

    it('«Pagar N facturas» answered after the page left: one toast for the bills paid, one «Deshacer» over them', async () => {
      answers.queue = twoOwed()
      answers.pay_options = OPTIONS
      const pay = holdPay()
      const router = await mountAt('/gastos')
      await payBothFromList()
      await router.push('/gastos/factura/PI-9')
      await flush()
      pay.answer(0, paidAnswer('PI-1', 'PE-1'))
      await flush()
      pay.answer(1, paidAnswer('PI-2', 'PE-2'))
      await flush()
      const paidToasts = toast.success.mock.calls.filter(([text]) =>
        /paid/.test(text),
      )
      expect(paidToasts).toHaveLength(1)
      expect(paidToasts[0][0]).toBe('2 bills paid')
      expect(paidToasts[0][1].action.label).toBe('Undo')
    })

    it('«Pagar N facturas» closes at the tap; the rows flip one by one as each answers', async () => {
      answers.queue = {
        rows: [
          bill({ name: 'PI-1', paid: 0, outstanding_amount: 1000 }),
          bill({
            name: 'PI-2',
            bill_no: 'F-78',
            paid: 0,
            outstanding_amount: 500,
          }),
        ],
        has_more: false,
        counts: {
          'por-pagar': 2,
          'por-registrar': 0,
          vencidas: 0,
          capped: false,
          totals: [{ currency: 'MXN', amount: 1500 }],
        },
      }
      answers.pay_options = OPTIONS
      const pay = holdPay()
      await mountAt('/gastos')
      const boxes = root.querySelectorAll(
        '[role="listbox"] input[type="checkbox"]',
      )
      boxes[0].click()
      boxes[1].click()
      await flush()
      ;[...root.querySelectorAll('[data-power-bulkbar] button')]
        .find((b) => b.textContent.trim() === 'Pay')
        .click()
      await vi.waitFor(() => expect(inDialog('Pay 2 bills')).toBeTruthy())
      inDialog('Pay 2 bills').click()
      await flush()
      const state = (name) =>
        root
          .querySelector(`[data-row-key="${name}"] [data-gastos-fila]`)
          ?.children[1].textContent.trim()
      await vi.waitFor(() => expect(inDialog('Pay 2 bills')).toBeFalsy())
      expect([state('PI-1'), state('PI-2')]).toEqual(['Paying…', 'Paying…'])
      // One at a time, in the order tapped, each with its own request id.
      expect(pay.held).toHaveLength(1)
      pay.answer(0, {
        name: 'PI-1',
        payment_entry: 'PE-1',
        outstanding_amount: 0,
        status: 'Paid',
        currency: 'MXN',
        can_cancel: true,
      })
      await flush()
      expect(state('PI-1')).toBeUndefined()
      expect(state('PI-2')).toBe('Paying…')
      // Coming back to the list paints it without the bill just paid.
      expect(
        readCachedList(listKey('gastos', ['', '', '']))?.rows.map(
          (row) => row.name,
        ),
      ).toEqual(['PI-2'])
      expect(pay.held).toHaveLength(2)
      const ids = calls
        .filter(([m]) => m === 'pay')
        .map(([, a]) => a.request_id)
      expect(new Set(ids).size).toBe(2)
      pay.answer(1, {
        name: 'PI-2',
        payment_entry: 'PE-2',
        outstanding_amount: 0,
        status: 'Paid',
        currency: 'MXN',
        can_cancel: true,
      })
      await flush()
      expect(state('PI-2')).toBeUndefined()
      expect(count('queue')).toBe(1)
      expect(toast.success).toHaveBeenCalledWith(
        '2 bills paid',
        expect.objectContaining({
          action: expect.objectContaining({ label: 'Undo' }),
        }),
      )
      // «Deshacer» over both: one cancelled, one refused; the toast says both.
      const base = globalThis.fetch
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url, init) => {
          if (!String(url).endsWith('.cancel_payment')) return base(url, init)
          const args = JSON.parse(init.body)
          calls.push(['cancel_payment', args])
          return args.payment_entry === 'PE-1'
            ? {
                ok: true,
                status: 200,
                json: async () => ({ message: { cancelled: true } }),
              }
            : {
                ok: false,
                status: 417,
                json: async () => ({
                  exc_type: 'ValidationError',
                  _server_messages: JSON.stringify([
                    JSON.stringify({ message: 'Ya está conciliado.' }),
                  ]),
                }),
              }
        }),
      )
      toast.success.mock.calls
        .find(([text]) => text === '2 bills paid')[1]
        .action.onClick()
      await flush()
      expect(count('cancel_payment')).toBe(2)
      expect(toast.error).toHaveBeenCalledWith(
        '1 of 2 payments cancelled. Ya está conciliado.',
      )
    })
  })

  describe("a bill's own writes answer at the tap", () => {
    const FISCAL = {
      state: 'missing',
      bill_ticket: false,
      supplier_ticket: false,
      can_mark: true,
    }
    const record = (doc = {}, extra = {}) => ({
      document: bill({ fiscal: FISCAL, ...doc }),
      schedule: [],
      orders: [],
      payments: [],
      assignments: [],
      actions: [{ key: 'pay', allowed: true }],
      pasos: {
        steps: [],
        next: null,
        schedule: null,
        can_schedule: true,
        returns: true,
        can_request_cfdi: false,
      },
      ...extra,
    })
    // The held writes wait for the test to answer them; whatever a test leaves
    // held is refused after it, so the page's queue never stays blocked.
    let unanswered = []
    afterEach(async () => {
      for (const resolve of unanswered)
        resolve({ ok: false, status: 417, json: async () => ({}) })
      unanswered = []
      await flush()
    })
    function hold(...methods) {
      const held = []
      const base = globalThis.fetch
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url, init) => {
          const method = String(url).split('.').pop()
          if (!methods.includes(method)) return base(url, init)
          const body = JSON.parse(init.body)
          calls.push([method, body])
          return new Promise((resolve) => {
            held.push({ method, body, resolve })
            unanswered.push(resolve)
          })
        }),
      )
      const last = (method) => held.filter((h) => h.method === method).at(-1)
      return {
        held,
        sent: (method) => held.filter((h) => h.method === method),
        answer: (method, message) =>
          last(method).resolve({
            ok: true,
            status: 200,
            json: async () => ({ message }),
          }),
        refuse: (method, text, exc = 'ValidationError') =>
          last(method).resolve({
            ok: false,
            status: exc === 'PermissionError' ? 403 : 417,
            json: async () => ({
              exc_type: exc,
              _server_messages: JSON.stringify([
                JSON.stringify({ message: text }),
              ]),
            }),
          }),
        lose: (method) =>
          last(method).resolve({
            ok: false,
            status: 503,
            json: async () => ({}),
          }),
      }
    }
    const count = (method) => calls.filter(([m]) => m === method).length
    const chip = () => root.querySelector('[data-sin-cfdi="factura"]')
    const fiscalRow = () => root.querySelector('[data-testid="bill-fiscal"]')
    const hero = () => root.querySelector('[data-testid="bill-hero"]')
    const inDialog = (label) =>
      [...document.body.querySelectorAll('[role="dialog"] button')].find(
        (b) => b.textContent.trim() === label,
      )

    it('«Llegó con ticket» flips at the tap and settles from the answer, with no read of the bill', async () => {
      answers.invoice = record()
      const writes = hold('sin_cfdi')
      await mountAt('/gastos/factura/PI-1')
      const reads = count('invoice')
      chip().click()
      await nextTick()
      // Before the server answers: pressed, the line says why, nothing locked.
      expect(writes.sent('sin_cfdi')).toHaveLength(1)
      expect(chip().getAttribute('aria-pressed')).toBe('true')
      expect(chip().disabled).toBe(false)
      expect(fiscalRow().textContent).toContain('No CFDI: ticket')
      expect(writes.sent('sin_cfdi')[0].body).toMatchObject({
        name: 'PI-1',
        alcance: 'factura',
        valor: 1,
      })
      writes.answer('sin_cfdi', {
        name: 'PI-1',
        alcance: 'factura',
        valor: 1,
        fiscal: { ...FISCAL, state: 'ticket', bill_ticket: true },
        modified: '2026-10-06 10:05:00',
      })
      await flush()
      expect(chip().getAttribute('aria-pressed')).toBe('true')
      expect(fiscalRow().textContent).toContain('No CFDI: ticket')
      expect(count('invoice')).toBe(reads)
      // Off again: the state the bill had without the mark, at the tap.
      chip().click()
      await nextTick()
      expect(chip().getAttribute('aria-pressed')).toBe('false')
      expect(fiscalRow().textContent).toContain('Missing CFDI')
      expect(writes.sent('sin_cfdi')[1].body.request_id).not.toBe(
        writes.sent('sin_cfdi')[0].body.request_id,
      )
    })

    it('a refused mark goes back, and the CFDI row says why with the ask', async () => {
      answers.invoice = record()
      const writes = hold('sin_cfdi')
      await mountAt('/gastos/factura/PI-1')
      root.querySelector('[data-sin-cfdi="proveedor"]').click()
      await nextTick()
      expect(
        root
          .querySelector('[data-sin-cfdi="proveedor"]')
          .getAttribute('aria-pressed'),
      ).toBe('true')
      expect(fiscalRow().textContent).toContain('The supplier gives no CFDI')
      writes.refuse(
        'sin_cfdi',
        'Decir que un proveedor no da factura le toca al dueño.',
        'PermissionError',
      )
      await flush()
      expect(
        root
          .querySelector('[data-sin-cfdi="proveedor"]')
          .getAttribute('aria-pressed'),
      ).toBe('false')
      const why = fiscalRow().querySelector('[data-fiscal-problem]')
      expect(why.textContent).toContain('le toca al dueño')
      expect(why.textContent).toContain('Ask for a review')
      expect(fiscalRow().textContent).toContain('Missing CFDI')
    })

    it('a later mark that saves takes an earlier refusal off the row', async () => {
      answers.invoice = record()
      const writes = hold('sin_cfdi')
      await mountAt('/gastos/factura/PI-1')
      chip().click()
      await nextTick()
      chip().click()
      await nextTick()
      writes.refuse('sin_cfdi', 'Esta factura ya está cancelada.')
      await flush()
      expect(
        fiscalRow().querySelector('[data-fiscal-problem]').textContent,
      ).toContain('ya está cancelada')
      await vi.waitFor(() => expect(writes.sent('sin_cfdi')).toHaveLength(2))
      writes.answer('sin_cfdi', { fiscal: FISCAL })
      await flush()
      expect(fiscalRow().querySelector('[data-fiscal-problem]')).toBeNull()
      expect(chip().getAttribute('aria-pressed')).toBe('false')
    })

    it('a mark sent before the page showed another bill leaves the row to later answers', async () => {
      answers.invoice = record()
      answers.bill_options = {
        applies: true,
        ...FISCAL,
        evidence: [],
        candidates: [{ source: 'sat', ref: 'U-1', uuid: 'U-1' }],
        can_attach: true,
        can_link_sat: true,
      }
      const writes = hold('sin_cfdi', 'bill_link')
      const router = await mountAt('/gastos/factura/PI-1')
      chip().click()
      await nextTick()
      // PI-2, then back to PI-1, before the mark answers.
      await router.push('/gastos/factura/PI-2')
      await flush()
      await router.push('/gastos/factura/PI-1')
      await flush()
      writes.answer('sin_cfdi', {
        fiscal: { ...FISCAL, state: 'ticket', bill_ticket: true },
      })
      await flush()
      fiscalRow().querySelector('[data-fiscal-open]').click()
      const link = await vi.waitFor(() => {
        const found = document.body.querySelector(
          '[data-fiscal-candidate] button',
        )
        expect(found).toBeTruthy()
        return found
      })
      link.click()
      await vi.waitFor(() => expect(writes.sent('bill_link')).toHaveLength(1))
      writes.answer('bill_link', {
        ...answers.bill_options,
        state: 'evidence',
        evidence: [{ source: 'sat', ref: 'U-1', label: 'U-1' }],
        candidates: [],
      })
      await flush()
      expect(fiscalRow().textContent).toContain('With CFDI')
    })

    it('a lost mark is asked again with the same request id, pressed until it answers', async () => {
      answers.invoice = record()
      const writes = hold('sin_cfdi')
      await mountAt('/gastos/factura/PI-1')
      vi.useFakeTimers()
      try {
        chip().click()
        await vi.advanceTimersByTimeAsync(0)
        writes.lose('sin_cfdi')
        await vi.advanceTimersByTimeAsync(0)
        expect(chip().getAttribute('aria-pressed')).toBe('true')
        await vi.advanceTimersByTimeAsync(1000)
        const [first, again] = writes.sent('sin_cfdi')
        expect(again.body.request_id).toBe(first.body.request_id)
        writes.answer('sin_cfdi', {
          fiscal: { ...FISCAL, state: 'ticket', bill_ticket: true },
        })
        await vi.advanceTimersByTimeAsync(0)
        expect(chip().getAttribute('aria-pressed')).toBe('true')
        expect(fiscalRow().querySelector('[data-fiscal-problem]')).toBeNull()
      } finally {
        vi.useRealTimers()
      }
    })

    it('«Ligar» moves the CFDI at the tap; its answer gives the bill its CFDI with no read of the bill', async () => {
      answers.invoice = record()
      answers.bill_options = {
        applies: true,
        ...FISCAL,
        evidence: [],
        candidates: [
          {
            source: 'sat',
            ref: 'U-1',
            uuid: 'U-1',
            issuer: 'Renta Local SA',
            total: 1000,
            date: '2026-10-01',
          },
        ],
        can_attach: true,
        can_link_sat: true,
      }
      const writes = hold('bill_link')
      await mountAt('/gastos/factura/PI-1')
      const reads = count('invoice')
      fiscalRow().querySelector('[data-fiscal-open]').click()
      const link = await vi.waitFor(() => {
        const found = document.body.querySelector(
          '[data-fiscal-candidate] button',
        )
        expect(found).toBeTruthy()
        return found
      })
      expect(document.body.querySelector('[data-fiscal-upload]')).toBeTruthy()
      expect(link.textContent.trim()).toBe('Link')
      link.click()
      await nextTick()
      // At the tap: no longer a candidate, a linked row reading «Linking…»,
      // and no «Subir XML» for a second CFDI beside it.
      expect(document.body.querySelector('[data-fiscal-candidate]')).toBeNull()
      const row = document.body.querySelector('[data-fiscal-evidence]')
      expect(row.textContent).toContain('U-1')
      expect(row.textContent).toContain('Linking…')
      expect(document.body.querySelector('[data-fiscal-upload]')).toBeNull()
      writes.answer('bill_link', {
        ...answers.bill_options,
        state: 'evidence',
        evidence: [{ source: 'sat', ref: 'U-1', label: 'U-1', can_undo: true }],
        candidates: [],
        modified: '2026-10-06 10:00:00',
      })
      await flush()
      const linked = document.body.querySelectorAll('[data-fiscal-evidence]')
      expect(linked).toHaveLength(1)
      expect(linked[0].textContent).not.toContain('Linking…')
      expect(fiscalRow().textContent).toContain('With CFDI')
      expect(count('invoice')).toBe(reads)
    })

    it('a refused link puts the CFDI back with why, in the sheet', async () => {
      answers.invoice = record()
      answers.bill_options = {
        applies: true,
        ...FISCAL,
        evidence: [],
        candidates: [
          { source: 'sat', ref: 'U-1', uuid: 'U-1', issuer: 'Otro SA' },
        ],
        can_attach: true,
        can_link_sat: true,
      }
      const writes = hold('bill_link')
      await mountAt('/gastos/factura/PI-1')
      fiscalRow().querySelector('[data-fiscal-open]').click()
      const link = await vi.waitFor(() => {
        const found = document.body.querySelector(
          '[data-fiscal-candidate] button',
        )
        expect(found).toBeTruthy()
        return found
      })
      link.click()
      await nextTick()
      expect(
        document.body.querySelector('[data-fiscal-evidence]').textContent,
      ).toContain('Linking…')
      writes.refuse('bill_link', 'Lo emitió Otro SA, que no es Renta Local.')
      await flush()
      expect(
        document.body.querySelector('[data-fiscal-candidate]').textContent,
      ).toContain('Otro SA')
      expect(document.body.querySelector('[data-fiscal-evidence]')).toBeNull()
      expect(
        document.body.querySelector(
          '[data-testid="fiscal-sheet"] [role="alert"]',
        ).textContent,
      ).toContain('que no es Renta Local')
      expect(fiscalRow().textContent).toContain('Missing CFDI')
    })

    it('the CFDI sheet opened again while «Ligar» saves reads the CFDI once the link has answered', async () => {
      answers.invoice = record()
      answers.bill_options = {
        applies: true,
        ...FISCAL,
        evidence: [],
        candidates: [
          { source: 'sat', ref: 'U-1', uuid: 'U-1', issuer: 'Renta Local' },
        ],
        can_attach: true,
        can_link_sat: true,
      }
      const writes = hold('bill_link')
      await mountAt('/gastos/factura/PI-1')
      const openSheet = () =>
        fiscalRow().querySelector('[data-fiscal-open]').click()
      openSheet()
      const link = await vi.waitFor(() => {
        const found = document.body.querySelector(
          '[data-fiscal-candidate] button',
        )
        expect(found).toBeTruthy()
        return found
      })
      link.click()
      await nextTick()
      document.body
        .querySelector('[role="dialog"] [aria-label="Close"]')
        .click()
      await flush()
      expect(
        document.body.querySelector('[data-testid="fiscal-sheet"]'),
      ).toBeNull()
      const options = count('bill_options')
      openSheet()
      await flush()
      // The new sheet waits for the link: it never offers «Ligar» on that CFDI.
      expect(count('bill_options')).toBe(options)
      expect(document.body.querySelector('[data-fiscal-candidate]')).toBeNull()
      answers.bill_options = {
        ...answers.bill_options,
        state: 'evidence',
        evidence: [{ source: 'sat', ref: 'U-1', label: 'U-1', can_undo: true }],
        candidates: [],
      }
      writes.answer('bill_link', {
        ...answers.bill_options,
        modified: '2026-10-06 10:00:00',
      })
      await flush()
      await vi.waitFor(() => expect(count('bill_options')).toBe(options + 1))
      await vi.waitFor(() =>
        expect(
          document.body.querySelector('[data-fiscal-evidence]')?.textContent,
        ).toContain('U-1'),
      )
      expect(document.body.querySelector('[data-fiscal-candidate]')).toBeNull()
    })

    const pick = async (input, name) => {
      const file = new File(['<cfdi:Comprobante/>'], name, { type: 'text/xml' })
      Object.defineProperty(input, 'files', {
        value: [file],
        configurable: true,
      })
      input.dispatchEvent(new Event('change'))
    }

    it('«Subir XML» shows the file at the tap as «Subiendo…» and the sheet stays usable', async () => {
      answers.invoice = record()
      answers.bill_options = {
        applies: true,
        ...FISCAL,
        evidence: [],
        candidates: [],
        can_attach: true,
        can_link_sat: true,
      }
      const writes = hold('bill_upload_xml')
      await mountAt('/gastos/factura/PI-1')
      const reads = count('invoice')
      fiscalRow().querySelector('[data-fiscal-open]').click()
      const input = await vi.waitFor(() => {
        const found = document.body.querySelector('[data-fiscal-file]')
        expect(found).toBeTruthy()
        return found
      })
      await pick(input, 'F-77.xml')
      const row = await vi.waitFor(() => {
        const found = document.body.querySelector('[data-fiscal-evidence]')
        expect(found?.textContent).toContain('Uploading…')
        return found
      })
      expect(row.textContent).toContain('F-77.xml')
      // One CFDI on its way: no second «Subir XML» beside it.
      expect(document.body.querySelector('[data-fiscal-upload]')).toBeNull()
      await vi.waitFor(() =>
        expect(writes.sent('bill_upload_xml')).toHaveLength(1),
      )
      writes.answer('bill_upload_xml', {
        ...answers.bill_options,
        state: 'evidence',
        evidence: [
          { source: 'file', ref: 'F1', label: 'U-9.xml', can_undo: true },
        ],
      })
      await flush()
      const linked = document.body.querySelectorAll('[data-fiscal-evidence]')
      expect(linked).toHaveLength(1)
      expect(linked[0].textContent).toContain('U-9.xml')
      expect(fiscalRow().textContent).toContain('With CFDI')
      expect(count('invoice')).toBe(reads)
    })

    it('a refused upload takes the file off and brings «Subir XML» back, with why', async () => {
      answers.invoice = record()
      answers.bill_options = {
        applies: true,
        ...FISCAL,
        evidence: [],
        candidates: [],
        can_attach: true,
        can_link_sat: true,
      }
      const writes = hold('bill_upload_xml')
      await mountAt('/gastos/factura/PI-1')
      fiscalRow().querySelector('[data-fiscal-open]').click()
      const input = await vi.waitFor(() => {
        const found = document.body.querySelector('[data-fiscal-file]')
        expect(found).toBeTruthy()
        return found
      })
      await pick(input, 'F-77.xml')
      await vi.waitFor(() =>
        expect(writes.sent('bill_upload_xml')).toHaveLength(1),
      )
      expect(document.body.querySelector('[data-fiscal-upload]')).toBeNull()
      writes.refuse('bill_upload_xml', 'Ese XML es de otra factura.')
      await flush()
      expect(document.body.querySelector('[data-fiscal-evidence]')).toBeNull()
      expect(document.body.querySelector('[data-fiscal-upload]')).toBeTruthy()
      expect(
        document.body.querySelector(
          '[data-testid="fiscal-sheet"] [role="alert"]',
        ).textContent,
      ).toContain('Ese XML es de otra factura.')
    })

    // Gastos mounts the sheet under a `v-if`: closing it unmounts it.
    async function xmlSheetUnderVif() {
      const writes = hold('bills_for_xml', 'bill_upload_xml')
      const blank = { render: () => null }
      const router = createRouter({
        history: createMemoryHistory('/crm'),
        routes: [
          { path: '/gastos', name: 'Gastos', component: blank },
          {
            path: '/gastos/factura/:name',
            name: 'GastoFactura',
            component: blank,
          },
          { path: '/archivos', name: 'Archivos', component: blank },
        ],
      })
      router.push('/gastos')
      await router.isReady()
      const open = ref(true)
      root = document.createElement('div')
      document.body.appendChild(root)
      app = createApp({
        render: () =>
          open.value
            ? h(XmlForBillSheet, {
                open: true,
                'onUpdate:open': (value) => (open.value = value),
              })
            : null,
      })
      app.use(router)
      app.config.globalProperties.__ = window.__
      app.mount(root)
      await flush()
      await pick(document.body.querySelector('[data-xml-file]'), 'p.xml')
      await vi.waitFor(() =>
        expect(writes.sent('bills_for_xml')).toHaveLength(1),
      )
      writes.answer('bills_for_xml', {
        card: { issuer: 'Renta Local SA', total: 1000, currency: 'MXN' },
        bills: [
          { name: 'PI-1', supplier: 'Renta Local', total: 1000 },
          { name: 'PI-2', supplier: 'Renta Local', total: 1000 },
        ],
      })
      await flush()
      document.body.querySelector('[data-xml-bill] button').click()
      await nextTick()
      expect(writes.sent('bill_upload_xml')).toHaveLength(1)
      // Closed while it uploads.
      open.value = false
      await flush()
      expect(document.body.querySelector('[data-xml-bill]')).toBeNull()
      return { writes, router }
    }

    it('the Gastos XML sheet closed while it uploads leaves the worker where they are', async () => {
      const { writes, router } = await xmlSheetUnderVif()
      writes.answer('bill_upload_xml', { applies: true, state: 'evidence' })
      await flush()
      expect(router.currentRoute.value.path).toBe('/gastos')
      expect(toast.success).toHaveBeenCalledWith('XML attached to PI-1')
    })

    it('the Gastos XML sheet closed while it uploads says a refusal in a toast', async () => {
      const { writes, router } = await xmlSheetUnderVif()
      writes.refuse('bill_upload_xml', 'Ese CFDI ya es de la factura PI-9.')
      await flush()
      expect(router.currentRoute.value.path).toBe('/gastos')
      expect(toast.error).toHaveBeenCalledWith(
        'Ese CFDI ya es de la factura PI-9.',
      )
    })

    it('Gastos «Subir CFDI»: the file reads at the tap, «Adjuntar» shows «Subiendo…» and the sheet waits on it', async () => {
      const writes = hold('bills_for_xml', 'bill_upload_xml')
      const blank = { render: () => null }
      const router = createRouter({
        history: createMemoryHistory('/crm'),
        routes: [
          { path: '/gastos', name: 'Gastos', component: blank },
          {
            path: '/gastos/factura/:name',
            name: 'GastoFactura',
            component: blank,
          },
          { path: '/archivos', name: 'Archivos', component: blank },
        ],
      })
      router.push('/gastos')
      await router.isReady()
      const open = ref(true)
      root = document.createElement('div')
      document.body.appendChild(root)
      app = createApp({
        render: () =>
          h(XmlForBillSheet, {
            open: open.value,
            'onUpdate:open': (value) => (open.value = value),
          }),
      })
      app.use(router)
      app.config.globalProperties.__ = window.__
      app.mount(root)
      await flush()
      const input = document.body.querySelector('[data-xml-file]')
      await pick(input, 'proveedor.xml')
      const sheet = () =>
        document.body.querySelector('[data-testid="xml-for-bill"]')
      await vi.waitFor(() =>
        expect(sheet().textContent).toContain('Reading proveedor.xml…'),
      )
      await vi.waitFor(() =>
        expect(writes.sent('bills_for_xml')).toHaveLength(1),
      )
      writes.answer('bills_for_xml', {
        card: { issuer: 'Renta Local SA', total: 1000, currency: 'MXN' },
        bills: [
          {
            name: 'PI-1',
            supplier: 'Renta Local',
            total: 1000,
            currency: 'MXN',
          },
          {
            name: 'PI-2',
            supplier: 'Renta Local',
            total: 1000,
            currency: 'MXN',
          },
        ],
      })
      await flush()
      const attach = [...sheet().querySelectorAll('[data-xml-bill] button')]
      expect(attach).toHaveLength(2)
      attach[0].click()
      await nextTick()
      // At the tap: this bill reads «Subiendo…», the other waits, the sheet stays.
      const rows = sheet().querySelectorAll('[data-xml-bill]')
      expect(rows[0].querySelector('[role="status"]').textContent).toContain(
        'Uploading…',
      )
      expect(rows[1].querySelector('button')).toBeNull()
      writes.answer('bill_upload_xml', { applies: true, state: 'evidence' })
      await flush()
      await vi.waitFor(() =>
        expect(router.currentRoute.value.path).toBe('/gastos/factura/PI-1'),
      )
      expect(open.value).toBe(false)
    })

    it('«Liberar retención» reads «Liberando…» at the tap and offers «Pagar» only once it answers', async () => {
      const held = record(
        { on_hold: true },
        {
          actions: [
            {
              key: 'pay',
              allowed: false,
              reason: 'Esta factura está retenida.',
              fallback: 'release',
            },
          ],
        },
      )
      answers.invoice = held
      const writes = hold('release_hold')
      await mountAt('/gastos/factura/PI-1')
      const reads = count('invoice')
      root.querySelector('[data-step="release"]').click()
      await nextTick()
      expect(writes.sent('release_hold')[0].body).toMatchObject({
        name: 'PI-1',
        with_bill: 1,
      })
      expect(hero().querySelector('[role="status"]').textContent).toContain(
        'Releasing…',
      )
      expect(root.querySelector('[data-step="release"]')).toBeNull()
      expect(root.querySelector('[data-step="pay"]')).toBeNull()
      writes.answer('release_hold', {
        name: 'PI-1',
        on_hold: false,
        bill: record(),
      })
      await flush()
      expect(hero().textContent).not.toContain('Releasing…')
      expect(root.querySelector('[data-step="pay"]')).toBeTruthy()
      expect(count('invoice')).toBe(reads)
    })

    it('«Programar» closes at the tap with the typed plan in the hero; refused, the sheet comes back as typed', async () => {
      answers.invoice = record()
      answers.schedule_options = {
        schedule: null,
        payers: [{ user: 'ana@example.test', full_name: 'Ana Pagos' }],
        me: 'pagos@example.test',
        today: '2026-10-06',
      }
      const writes = hold('schedule_payment')
      await mountAt('/gastos/factura/PI-1')
      const reads = count('invoice')
      // the sheet opens from the bolt's step
      root.querySelector('[data-testid="documentos-acciones"]').click()
      await flush()
      const door = [...document.body.querySelectorAll('button, a')].find(
        (b) => b.textContent.trim() === 'Schedule payment',
      )
      door.click()
      await flush()
      const sheet = () =>
        document.body.querySelector('[data-testid="schedule-sheet"]')
      await vi.waitFor(() => expect(sheet()).toBeTruthy())
      const payer = sheet().querySelector('select')
      payer.value = 'ana@example.test'
      payer.dispatchEvent(new Event('change'))
      await nextTick()
      document.body.querySelector('[data-schedule-save]').click()
      await nextTick()
      // At the tap: the sheet is gone and the hero names the day and the payer.
      expect(sheet()).toBeNull()
      expect(
        root.querySelector('[data-testid="bill-schedule"]').textContent,
      ).toContain('Ana Pagos pays it')
      expect(writes.sent('schedule_payment')[0].body).toMatchObject({
        name: 'PI-1',
        date: '2026-10-06',
        payer: 'ana@example.test',
        with_bill: 1,
      })
      writes.refuse(
        'schedule_payment',
        'Esa persona no paga facturas; elige a alguien que sí.',
        'PermissionError',
      )
      await flush()
      await vi.waitFor(() => expect(sheet()).toBeTruthy())
      expect(sheet().querySelector('select').value).toBe('ana@example.test')
      // In the foot, above «Programar»: in view however long the form is.
      const why = document.body.querySelector('[data-schedule-problem]')
      expect(why.closest('[data-ui-sheet-actions]')).toBeTruthy()
      expect(why.textContent).toContain('Esa persona no paga facturas')
      expect(root.querySelector('[data-testid="bill-schedule"]')).toBeNull()
      expect(count('invoice')).toBe(reads)
    })

    it('«Pedir aprobación» closes with «Enviada a …»; the bill takes the ask from the answer, never read again', async () => {
      answers.invoice = record(
        {},
        {
          actions: [
            {
              key: 'pay',
              allowed: false,
              reason: 'Payments are made by an accounts administrator.',
              fallback: 'pay',
            },
          ],
        },
      )
      answers.approval_options = {
        candidates: [],
        fallback: 'administrator',
        fallback_to: ['Marta Ruiz'],
      }
      const writes = hold('request_approval')
      await mountAt('/gastos/factura/PI-1')
      root
        .querySelector('[data-testid="bill-next"] [data-step="ask:pay"]')
        .click()
      await flush()
      const reads = count('invoice')
      document.body.querySelector('[data-testid="approval-send"]').click()
      await flush()
      expect(toast).toHaveBeenCalledWith('Sent to Marta Ruiz · saving')
      expect(
        document.body.querySelector(
          '[role="dialog"][data-state="open"] [data-power-sheet="approval"]',
        ),
      ).toBeNull()
      writes.answer('request_approval', {
        assigned: ['Marta Ruiz'],
        created: 0,
        already: 1,
        assignments: [{ user: 'marta@example.test', full_name: 'Marta Ruiz' }],
      })
      await flush()
      expect(toast.success).toHaveBeenCalledWith(
        'Marta Ruiz already has this bill in their pending list.',
        expect.anything(),
      )
      expect(hero().textContent).toContain('Waiting on: Marta Ruiz')
      expect(count('invoice')).toBe(reads)
    })

    it('a refused plan while «Programar» is open again says why in a toast', async () => {
      answers.invoice = record()
      answers.schedule_options = {
        schedule: null,
        payers: [{ user: 'ana@example.test', full_name: 'Ana Pagos' }],
        me: 'ana@example.test',
        today: '2026-10-06',
      }
      const writes = hold('schedule_payment')
      await mountAt('/gastos/factura/PI-1')
      const openSchedule = async () => {
        root.querySelector('[data-testid="documentos-acciones"]').click()
        await flush()
        ;[...document.body.querySelectorAll('button, a')]
          .find((b) => b.textContent.trim() === 'Schedule payment')
          .click()
        await flush()
        return vi.waitFor(() => {
          const save = document.body.querySelector('[data-schedule-save]')
          expect(save?.disabled).toBe(false)
          return save
        })
      }
      ;(await openSchedule()).click()
      await nextTick()
      await openSchedule()
      writes.refuse('schedule_payment', 'Esa persona no paga facturas.')
      await flush()
      expect(toast.error).toHaveBeenCalledWith('Esa persona no paga facturas.')
    })

    it('«Devolver» reads «Devolviendo…» at the tap; «Pagar», «Devolver» and «Deshacer» come back only with the answer', async () => {
      answers.invoice = record()
      answers.return_options = {
        allowed: true,
        reason: null,
        lines: [
          {
            row: 'r1',
            item: 'MICA',
            item_name: 'Mica',
            left: 2,
            on_hand: 2,
            serial: false,
            serials: [],
          },
        ],
      }
      const writes = hold('return_goods')
      await mountAt('/gastos/factura/PI-1')
      const reads = count('invoice')
      const payStep = () =>
        hero().querySelector('[data-testid="bill-next"] [data-step="pay"]')
      const returnDoor = () =>
        [...document.body.querySelectorAll('button, a')].find(
          (b) => b.textContent.trim() === 'Return to the supplier',
        )
      expect(payStep()).toBeTruthy()
      root.querySelector('[data-testid="documentos-acciones"]').click()
      await flush()
      returnDoor().click()
      const qty = await vi.waitFor(() => {
        const found = document.body.querySelector('[data-return-line] input')
        expect(found).toBeTruthy()
        return found
      })
      qty.value = '1'
      qty.dispatchEvent(new Event('input'))
      await nextTick()
      document.body.querySelector('[data-return-send]').click()
      await nextTick()
      expect(
        document.body.querySelector('[data-testid="return-sheet"]'),
      ).toBeNull()
      expect(hero().querySelector('[role="status"]').textContent).toContain(
        'Returning…',
      )
      expect(writes.sent('return_goods')[0].body).toMatchObject({
        name: 'PI-1',
        lines: [{ row: 'r1', qty: 1, serials: [] }],
        with_bill: 1,
      })
      expect(
        toast.success.mock.calls.some(([text]) => /Returned/.test(text)),
      ).toBe(false)
      // A return changes what is owed: no «Pagar» on the old balance, and no
      // second «Devolver» offering the pieces already going back.
      expect(payStep()).toBeNull()
      root.querySelector('[data-testid="documentos-acciones"]').click()
      await flush()
      expect(returnDoor()).toBeUndefined()
      writes.answer('return_goods', {
        name: 'PI-1',
        documents: [{ doctype: 'Purchase Invoice', name: 'PI-RET-1' }],
        debit_notes: ['PI-RET-1'],
        outstanding_amount: 500,
        lines: [],
        bill: record({ outstanding_amount: 500 }),
      })
      await flush()
      expect(hero().textContent).not.toContain('Returning…')
      expect(payStep()).toBeTruthy()
      expect(returnDoor()).toBeTruthy()
      expect(toast.success).toHaveBeenCalledWith(
        'Returned: debit note PI-RET-1',
        expect.objectContaining({
          action: expect.objectContaining({ label: 'Undo' }),
        }),
      )
      expect(count('invoice')).toBe(reads)
    })

    it('«Resolver» reads «Registrando…» at the tap; refused, the card comes back with why', async () => {
      answers.invoice = record(
        { docstatus: 0, paid: 0, outstanding_amount: 0 },
        {
          actions: [{ key: 'submit', allowed: true }],
          registration: {
            state: 'failed',
            message: 'Supplier Renta Local is disabled',
            fix: {
              kind: 'supplier_disabled',
              supplier: 'SUP-1',
              supplier_name: 'Renta Local',
              can_fix: true,
            },
          },
        },
      )
      const writes = hold('fix_and_register')
      await mountAt('/gastos/factura/PI-1')
      const fix = () =>
        [...root.querySelectorAll('button')].find(
          (b) => b.textContent.trim() === 'Activate supplier and register',
        )
      fix().click()
      await nextTick()
      expect(writes.sent('fix_and_register')).toHaveLength(1)
      expect(
        root.querySelector('[data-testid="bill-status"]').textContent,
      ).toBe('Registering…')
      expect(fix()).toBeUndefined()
      writes.refuse(
        'fix_and_register',
        'Activar proveedores le toca a quien lleva las compras.',
        'PermissionError',
      )
      await flush()
      expect(fix()).toBeTruthy()
      expect(root.textContent).toContain(
        'Activar proveedores le toca a quien lleva las compras.',
      )
      expect(
        root.querySelector('[data-testid="bill-status"]').textContent,
      ).not.toBe('Registering…')
    })

    it('«Registrar» reads «Registrando…» at the tap, before the server queues it', async () => {
      answers.invoice = record(
        { docstatus: 0, paid: 0, outstanding_amount: 0 },
        { actions: [{ key: 'submit', allowed: true }] },
      )
      const writes = hold('submit_bill')
      await mountAt('/gastos/factura/PI-1')
      root.querySelector('[data-step="submit"]').click()
      await flush()
      inDialog('Register').click()
      await nextTick()
      expect(writes.sent('submit_bill')).toHaveLength(1)
      await vi.waitFor(() =>
        expect(
          document.body.querySelector('[role="dialog"]')?.textContent || '',
        ).not.toContain('Register this bill?'),
      )
      expect(
        root.querySelector('[data-testid="bill-status"]').textContent,
      ).toBe('Registering…')
      expect(root.querySelector('[data-step="submit"]')).toBeNull()
      writes.refuse(
        'submit_bill',
        'Otro usuario cambió esta compra.',
        'TimestampMismatchError',
      )
      await flush()
      expect(
        root.querySelector('[data-testid="bill-status"]').textContent,
      ).not.toBe('Registering…')
      expect(hero().querySelector('[role="alert"]').textContent).toContain(
        'Otro usuario cambió esta compra.',
      )
      expect(root.querySelector('[data-step="submit"]')).toBeTruthy()
    })
  })
})

// «Pagar» keeps two dates apart: the bank's (reference) and the books'
// (posting), and names how it was paid. Both reach the server only when set,
// so a payment sent before this form existed replays exactly as first sent.
describe('gastosPaymentDates', async () => {
  beforeAll(() => useStubs('gastosPaymentDates'))

  let restoreTranslate
  beforeAll(() => {
    restoreTranslate = globalThis.__
    globalThis.__ = (text, args = []) =>
      text.replace(/\{(\d+)\}/g, (_, i) => String(args[Number(i)]))
  })
  afterAll(() => {
    globalThis.__ = restoreTranslate
  })

  const {
    booksFields,
    defaultMode,
    payBill,
    payMissing,
    bulkPayMissing,
    roundingGap,
  } = await import('@/composables/useGastos')

  const { default: PaymentDates } = await import(
    '@/components/gastos/PaymentDates.vue'
  )

  describe('Gastos payment dates and mode', () => {
    it('sends the books date and mode only when set', async () => {
      expect(booksFields({})).toEqual({})
      expect(
        booksFields({ posting_date: '2026-03-02', mode_of_payment: 'SPEI' }),
      ).toEqual({ posting_date: '2026-03-02', mode_of_payment: 'SPEI' })
      sessionStorage.clear()
      const api = vi.fn().mockResolvedValue({ payment_entry: 'PE-1' })
      await payBill(api, 'PINV-1', {
        account: 'Banco',
        amount: 10,
        reference_date: '2026-03-01',
        posting_date: '2026-03-02',
        mode_of_payment: 'SPEI',
      })
      expect(api.mock.calls[0][1]).toMatchObject({
        name: 'PINV-1',
        reference_date: '2026-03-01',
        posting_date: '2026-03-02',
        mode_of_payment: 'SPEI',
      })
    })

    it('offers to close a difference of up to a peso only when the payer marks it', async () => {
      const options = { outstanding_amount: 100, rounding: 1 }
      expect(roundingGap(99.5, options)).toBe(0.5)
      expect(roundingGap('100.40', options)).toBe(0.4)
      expect(roundingGap(100, options)).toBe(0)
      expect(roundingGap(98, options)).toBe(0)
      expect(roundingGap(99.5, { ...options, rounding: 0 })).toBe(0)
      sessionStorage.clear()
      const api = vi.fn().mockResolvedValue({ payment_entry: 'PE-2' })
      const form = {
        account: 'Banco',
        amount: 99.5,
        reference_date: '2026-03-01',
      }
      await payBill(api, 'PINV-R1', form)
      expect(api.mock.calls[0][1]).not.toHaveProperty('round_off')
      await payBill(api, 'PINV-R2', { ...form, round_off: true })
      expect(api.mock.calls[1][1]).toMatchObject({ round_off: 1 })
    })

    it('picks the bill mode, else the account only mode', () => {
      const options = { modes: { Banco: ['SPEI'], Caja: ['Efectivo', 'Vale'] } }
      expect(defaultMode(options, 'Banco', '')).toBe('SPEI')
      expect(defaultMode(options, 'Caja', '')).toBe('')
      expect(defaultMode(options, 'Caja', 'Efectivo')).toBe('Efectivo')
    })

    it('asks for the books date like any other field', () => {
      const options = { accounts: [{ account: 'Caja', type: 'Cash' }] }
      expect(
        payMissing(
          { account: 'Caja', amount: 5, reference_date: '2026-03-01' },
          options,
        ),
      ).toEqual(['posting_date'])
      expect(
        bulkPayMissing({ account: 'Caja', reference_date: '2026-03-01' }, [
          { account: 'Caja', type: 'Cash' },
        ]),
      ).toEqual(['posting_date'])
    })

    it('shows both dates; the books date follows the bank date until set apart', async () => {
      const reference = ref('2026-10-26')
      const posting = ref('2026-10-26')
      const mode = ref('')
      const el = document.createElement('div')
      const app = createApp({
        render: () =>
          h(PaymentDates, {
            options: { today: '2026-10-26', modes: { Banco: ['SPEI'] } },
            account: 'Banco',
            referenceDate: reference.value,
            'onUpdate:referenceDate': (v) => (reference.value = v),
            postingDate: posting.value,
            'onUpdate:postingDate': (v) => (posting.value = v),
            mode: mode.value,
            'onUpdate:mode': (v) => (mode.value = v),
          }),
      })
      app.config.globalProperties.__ = globalThis.__
      app.mount(el)
      await nextTick()
      const labels = [...el.querySelectorAll('label')].map(
        (n) => n.dataset.label,
      )
      expect(labels).toEqual([
        'Date on the bank or receipt',
        'Posting date (in the books)',
        'Mode of payment',
      ])
      expect(mode.value).toBe('SPEI')
      reference.value = '2026-03-02'
      await nextTick()
      await nextTick()
      expect(posting.value).toBe('2026-03-02')
      expect(el.querySelector('[data-posting-hint]').textContent).toContain(
        'on 2026-03-02, not today',
      )
      posting.value = '2026-03-05'
      await nextTick()
      reference.value = '2026-03-01'
      await nextTick()
      await nextTick()
      expect(posting.value).toBe('2026-03-05')
      app.unmount()
    })
  })
})

describe("a bill's steps in words", async () => {
  const { billDoors, nextDoor, returnLines, returnProblem, accountKind } =
    await import('@/composables/useFacturaCompra')
  const { matchWords } = await import(
    '@/components/documentos/compras/cadena.js'
  )

  it("offers each door the server allows, in the bolt's order", () => {
    const pasos = {
      can_request_cfdi: true,
      cfdi_requested: '2026-10-01',
      repair: { count: 0 },
      returns: true,
      can_schedule: true,
      schedule: null,
      can_fix_lines: false,
    }
    expect(billDoors(pasos, { state: 'missing' }).map((d) => d.key)).toEqual([
      'fiscal',
      'request',
      'repair',
      'return',
      'schedule',
    ])
    expect(billDoors(pasos, { state: 'missing' })[1].label).toBe(
      'Ask the supplier again',
    )
    // With its CFDI there is nothing to ask; without a fiscal adapter, no CFDI door.
    expect(billDoors(pasos, { state: 'evidence' }).map((d) => d.key)).toEqual([
      'fiscal',
      'repair',
      'return',
      'schedule',
    ])
    expect(billDoors({ can_fix_lines: true }, null).map((d) => d.key)).toEqual([
      'lines',
    ])
    expect(nextDoor({ next: { verb: 'reparacion' } })).toBe('repair')
    expect(nextDoor({ next: { verb: 'pagar' } })).toBeNull()
    expect(accountKind({ type: '', root_type: 'Liability' })).toBe('Credit')
    expect(accountKind({ type: '', root_type: 'Asset' })).toBe('Balance')
  })

  it('a return sends what was picked and never more than is left or in the store', () => {
    const lines = [
      { row: 'r1', item_name: 'Mica', left: 3, on_hand: 2, serial: false },
      { row: 'r2', item_name: 'Equipo', left: 2, on_hand: 2, serial: true },
    ]
    expect(returnProblem(lines, {})).toBe('Choose what goes back.')
    expect(returnProblem(lines, { r1: { qty: 3 } })).toBe(
      'Mica: 2 can go back at most.',
    )
    expect(
      returnLines(lines, { r1: { qty: '1' }, r2: { serials: ['S1', 'S2'] } }),
    ).toEqual([
      { row: 'r1', qty: 1, serials: [] },
      { row: 'r2', qty: 2, serials: ['S1', 'S2'] },
    ])
  })

  it('the chain says per line what ordered, received and billed disagree on', () => {
    expect(
      matchWords({
        lines: [
          {
            item: 'a',
            item_name: 'Igual',
            ordered: 1,
            received: 1,
            billed: 1,
            issues: [],
          },
          {
            item: 'b',
            item_name: 'Pantalla',
            ordered: null,
            received: 2,
            billed: 1,
            issues: ['falta facturar 1'],
          },
        ],
        stray: [{ item: 'c', item_name: 'Flete', billed: 1 }],
      }).map((l) => l.text),
    ).toEqual([
      'Pantalla: recibido 2, facturado 1 · falta facturar 1',
      'Flete: facturado 1 sin orden de compra',
    ])
  })
})
