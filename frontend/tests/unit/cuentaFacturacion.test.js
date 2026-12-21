import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { createApp, h, nextTick } from 'vue'
import {
  cardRows,
  cfdiKinds,
  downloadCfdi,
  fiscalPending,
  invoiceGroups,
  monthTitle,
  receiptKinds,
  serviceNames,
  txnRows,
} from '@/components/cuenta/facturacion'
import { downloadPath } from '@/components/cuenta/api'
import { createPagos } from '@/components/cuenta/pagos'
import CuentaFacturacion from '@/components/cuenta/CuentaFacturacion.vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import {
  detailView,
  historyDetails,
  historyRows,
  requestView,
  siteWhen,
} from '@/components/cuenta/facturaDetalle'
import { createHistory } from '@/components/cuenta/historial'
import Cuenta from '@/pages/Cuenta.vue'
import { shellBoot } from '@/composables/muelleShell'
import { walletHelp, walletView } from '@/components/cuenta/cuenta'
import {
  createRecargaReturn,
  RETURN_POLL_MS,
  RETURN_READS,
  topupReference,
} from '@/components/cuenta/recarga'
import CuentaResumen from '@/components/cuenta/CuentaResumen.vue'
import RecargarSheet from '@/components/cuenta/RecargarSheet.vue'
import { useStubs } from './helpers/mockSwitch.js'

const state = vi.hoisted(() => ({
  read: vi.fn(),
  mutate: vi.fn(),
  toast: vi.fn(),
}))

vi.mock('frappe-ui', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      cuentaFacturacion: async () => {
        const { h } = await import('vue')
        return {
          call: vi.fn(),
          toast: { success: (...args) => state.toast(...args), error: vi.fn() },
          Button: {
            props: ['label', 'variant', 'loading', 'disabled', 'theme'],
            emits: ['click'],
            setup:
              (props, { emit }) =>
              () =>
                h(
                  'button',
                  {
                    disabled: props.disabled,
                    'data-variant': props.variant || 'subtle',
                    onClick: () => emit('click'),
                  },
                  props.label,
                ),
          },
        }
      },
      cuentaFacturacionAutoservicio: async () => {
        const { h } = await import('vue')
        return {
          call: vi.fn(),
          toast: {
            success: (...args) => state2.toast(...args),
            error: vi.fn(),
          },
          Button: {
            props: ['label', 'variant', 'loading', 'disabled', 'theme'],
            emits: ['click'],
            setup:
              (props, { emit }) =>
              () =>
                h(
                  'button',
                  {
                    disabled: props.disabled,
                    'data-variant': props.variant || 'subtle',
                    onClick: () => emit('click'),
                  },
                  props.label,
                ),
          },
        }
      },
      cuentaDetalleHistorial: async () => {
        const { h } = await import('vue')
        return {
          call: (...args) => state3.call(...args),
          toast: { success: vi.fn(), error: vi.fn() },
          Button: {
            props: ['label', 'variant', 'loading', 'disabled', 'theme'],
            emits: ['click'],
            setup:
              (props, { emit }) =>
              () =>
                h(
                  'button',
                  {
                    disabled: props.disabled,
                    'data-variant': props.variant || 'subtle',
                    onClick: () => emit('click'),
                  },
                  props.label,
                ),
          },
        }
      },
      cuentaRecarga: async () => {
        const { h } = await import('vue')
        return {
          call: (...args) => state4.call(...args),
          toast: { success: vi.fn(), error: vi.fn() },
          Button: {
            props: ['label', 'variant', 'loading', 'disabled'],
            emits: ['click'],
            setup:
              (props, { emit }) =>
              () =>
                h(
                  'button',
                  {
                    disabled: props.disabled,
                    'data-variant': props.variant || 'subtle',
                    onClick: () => emit('click'),
                  },
                  props.label,
                ),
          },
        }
      },
      cuentaSuscripcion: async () => {
        const { h } = await import('vue')
        return {
          call: vi.fn(),
          toast: {
            success: (...args) => state5.toast(...args),
            error: vi.fn(),
          },
          Button: {
            props: ['label', 'variant', 'loading', 'disabled', 'theme'],
            emits: ['click'],
            setup:
              (props, { emit }) =>
              () =>
                h(
                  'button',
                  {
                    disabled: props.disabled,
                    'data-variant': props.variant || 'subtle',
                    'data-theme': props.theme || '',
                    onClick: () => emit('click'),
                  },
                  props.label,
                ),
          },
        }
      },
    },
    importOriginal,
  ),
)

const state2 = vi.hoisted(() => ({
  read: vi.fn(),
  mutate: vi.fn(),
  seam: vi.fn(),
  toast: vi.fn(),
  support: [],
}))

vi.mock('@/components/ui', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      cuentaFacturacionAutoservicio: async (importOriginal) => {
        const { h } = await import('vue')
        return {
          ...(await importOriginal()),
          BottomSheet: {
            props: ['open', 'title'],
            setup:
              (props, { slots }) =>
              () =>
                props.open
                  ? h(
                      'section',
                      { role: 'dialog', 'aria-label': props.title },
                      [
                        h('h2', props.title),
                        slots.default?.(),
                        slots.actions?.(),
                      ],
                    )
                  : null,
          },
        }
      },
      cuentaDetalleHistorial: async (importOriginal) => {
        const { h } = await import('vue')
        return {
          ...(await importOriginal()),
          BottomSheet: {
            props: ['open', 'title', 'subtitle'],
            setup:
              (props, { slots }) =>
              () =>
                props.open
                  ? h(
                      'section',
                      { role: 'dialog', 'aria-label': props.title },
                      [
                        h('h2', props.title),
                        h(
                          'p',
                          { 'data-testid': 'sheet-subtitle' },
                          props.subtitle,
                        ),
                        slots.default?.(),
                        slots.actions?.(),
                      ],
                    )
                  : null,
          },
        }
      },
      cuentaRecarga: async (importOriginal) => {
        const { h } = await import('vue')
        return {
          ...(await importOriginal()),
          BottomSheet: {
            props: ['open', 'title'],
            setup:
              (props, { slots }) =>
              () =>
                props.open
                  ? h(
                      'section',
                      { role: 'dialog', 'aria-label': props.title },
                      [
                        h('h2', props.title),
                        slots.default?.(),
                        slots.actions?.(),
                      ],
                    )
                  : null,
          },
        }
      },
      cuentaSuscripcion: async (importOriginal) => {
        const { h } = await import('vue')
        return {
          ...(await importOriginal()),
          BottomSheet: {
            props: ['open', 'title'],
            setup:
              (props, { slots }) =>
              () =>
                props.open
                  ? h(
                      'section',
                      { role: 'dialog', 'aria-label': props.title },
                      [
                        h('h2', props.title),
                        slots.default?.(),
                        slots.actions?.(),
                      ],
                    )
                  : null,
          },
        }
      },
    },
    importOriginal,
  ),
)

vi.mock('@/components/cuenta/api', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      cuentaFacturacionAutoservicio: async (importOriginal) => ({
        ...(await importOriginal()),
        seam: (...args) => state2.seam(...args),
        mutate: (...args) => state2.mutate(...args),
      }),
      cuentaDetalleHistorial: async (importOriginal) => ({
        ...(await importOriginal()),
        read: (...args) => state3.read(...args),
        mutate: (...args) => state3.mutate(...args),
        seam: (...args) => state3.seam(...args),
        exportStatus: async () => ({ export: null, can_request: true }),
      }),
      cuentaRecarga: () => ({
        read: (...args) => state4.read(...args),
        mutate: (...args) => state4.mutate(...args),
        seam: (...args) => state4.seam(...args),
        exportStatus: vi.fn(async () => ({ export: null, can_request: true })),
        requestExport: vi.fn(),
        exportDownloadPath: (name) => `/zip/${name}`,
        downloadPath: () => '',
        receiptPath: () => '',
      }),
      cuentaSuscripcion: async (importOriginal) => ({
        ...(await importOriginal()),
        seam: (...args) => state5.seam(...args),
        mutate: (...args) => state5.mutate(...args),
        exportStatus: (...args) => state5.exportStatus(...args),
        requestExport: (...args) => {
          state5.sheetAtExport.push(
            Boolean(document.querySelector('[data-testid="cancelar"]')),
          )
          return state5.requestExport(...args)
        },
      }),
    },
    importOriginal,
  ),
)

const state3 = vi.hoisted(() => ({
  read: vi.fn(),
  mutate: vi.fn(),
  seam: vi.fn(),
  call: vi.fn(),
}))

const state4 = vi.hoisted(() => ({
  read: vi.fn(),
  mutate: vi.fn(),
  call: vi.fn(),
  seam: vi.fn(),
}))

const state5 = vi.hoisted(() => ({
  read: vi.fn(),
  mutate: vi.fn(),
  seam: vi.fn(),
  toast: vi.fn(),
  support: [],
  // Whether a sheet was still on screen when support opened.
  sheetAtSupport: [],
  exportStatus: vi.fn(),
  requestExport: vi.fn(),
  // Whether the cancel sheet was still on screen when the copy was asked for.
  sheetAtExport: [],
}))

// Mi cuenta › Facturación as the owner sees it: the invoices to pay first with
// their «Pagar» (two taps from Mi cuenta), the paid ones with a CFDI only when
// Boat stamped it, the wallet with its paginated ledger and «Recargar», and the
// saved cards with a two-tap delete and the honest line about adding one.
// The sheets Mi cuenta opens are async chunks (defineAsyncComponent). They
// compile once here, so no test spends its wait on a cold import; a test then
// waits for the element itself, within its own timeout.
beforeAll(async () => {
  await Promise.all([
    import('@/components/cuenta/DatosFiscales.vue'),
    import('@/components/cuenta/TarjetaSheet.vue'),
    import('@/components/cuenta/FacturaSheet.vue'),
    import('@/components/cuenta/SaldoSheet.vue'),
    import('@/components/cuenta/Suscripcion.vue'),
    import('@/components/cuenta/CancelarSheet.vue'),
  ])
})
const findWhenShown = (selector) =>
  vi.waitFor(
    () => {
      const found = document.querySelector(selector)
      if (!found) throw new Error(`${selector} is not on screen yet`)
      return found
    },
    { timeout: 15000, interval: 5 },
  )

describe('cuentaFacturacion', () => {
  beforeAll(() => useStubs('cuentaFacturacion'))

  const NOW = new Date(2026, 10, 11, 10, 0)

  const INVOICES = [
    {
      name: 'INV-11',
      status: 'Sent',
      period_start: '2026-11-01',
      period_end: '2026-11-30',
      due_date: '2026-11-20',
      amount_mxn: 499,
    },
    {
      name: 'INV-10',
      status: 'Overdue',
      period_start: '2026-10-01',
      period_end: '2026-10-31',
      due_date: '2026-10-10',
      amount_mxn: 499,
    },
    {
      name: 'INV-09',
      status: 'Paid',
      period_start: '2026-09-01',
      amount_mxn: 499,
      payment_date: '2026-09-03',
      cfdi_state: 'stamped',
      cfdi_pdf: true,
    },
    {
      name: 'INV-08',
      status: 'Paid',
      period_start: '2026-08-01',
      amount_mxn: 499,
      cfdi_state: 'none',
      cfdi_pdf: false,
    },
    {
      name: 'INV-07',
      status: 'Paid',
      period_start: '2026-07-01',
      amount_mxn: 499,
    },
  ]

  function boot(overrides = {}) {
    return {
      site: { name: 'shop', status: 'Active', plan: 'pro', is_trial: 0 },
      meters: {
        billing: { is_trial: false, monthly_price_mxn: 499 },
        saldo: { balance_mxn: 1250, status: 'healthy' },
      },
      store: {
        addons: [{ service_key: 'cfdi_timbres', service_name: 'Timbres CFDI' }],
      },
      invoices: INVOICES,
      payment_state: {
        status: 'ready',
        authoritative: true,
        is_trial: false,
        invoices: {
          'INV-10': { status: 'ready', authoritative: true },
          'INV-11': {
            status: 'unconfirmed',
            authoritative: false,
            message: 'Todavía no sabemos.',
          },
        },
      },
      ...overrides,
    }
  }

  describe('the invoices in the owner’s words', () => {
    it('puts what is to pay first, oldest first, and the paid ones after', () => {
      const { due, done } = invoiceGroups(boot())
      expect(due.map((r) => [r.name, r.title, r.overdue])).toEqual([
        ['INV-10', 'Octubre 2026', true],
        ['INV-11', 'Noviembre 2026', false],
      ])
      expect(due[0].line).toMatch(/^Overdue since /)
      expect(due[1].line).toMatch(/^Due /)
      expect(done.map((r) => r.name)).toEqual(['INV-09', 'INV-08', 'INV-07'])
      expect(done[0].line).toMatch(/^Paid /)
      expect(due[0].amount).toBe('$499.00')
      expect(monthTitle('')).toBe('Invoice')
    })

    it('a $0 month Boat closed as Paid reads as no charge, not as paid', () => {
      const { done } = invoiceGroups({
        invoices: [
          {
            name: 'INV-12',
            status: 'Paid',
            period_start: '2026-09-01',
            amount_mxn: 0,
            payment_date: '2026-09-01',
            cfdi_state: 'not_applicable',
          },
          { name: 'INV-13', status: 'Paid', period_start: '2026-08-01' },
        ],
      })
      expect(done.map((r) => [r.line, r.amount])).toEqual([
        ['No charge', '$0.00'],
        ['Paid', '$0.00'],
      ])
    })

    it('offers a CFDI only when Boat stamped it, the PDF only when attached', () => {
      expect(cfdiKinds({ cfdi_state: 'stamped' })).toEqual(['pdf', 'xml'])
      expect(cfdiKinds({ cfdi_state: 'stamped', cfdi_pdf: false })).toEqual([
        'xml',
      ])
      expect(cfdiKinds({ cfdi_state: 'none' })).toEqual([])
      // A Boat that sends no fiscal state offers nothing and promises nothing.
      expect(cfdiKinds({})).toEqual([])
      expect(fiscalPending({ cfdi_state: 'none' })).toBe(true)
      expect(fiscalPending({})).toBe(false)
      // Boat says no CFDI will be stamped (a month covered by credit).
      expect(fiscalPending({ cfdi_state: 'not_applicable' })).toBe(false)
      const { done } = invoiceGroups(boot())
      expect(done.map((r) => [r.cfdi, r.fiscalPending])).toEqual([
        [['pdf', 'xml'], false],
        [[], true],
        [[], false],
      ])
    })
  })

  describe('the ledger and the cards', () => {
    it('names each movement and signs it as Boat did', () => {
      const rows = txnRows(
        [
          {
            name: 'T1',
            txn_type: 'Top-up',
            amount_mxn: 500,
            creation: '2026-11-11 09:30:00',
            has_receipt: true,
            receipt_pdf: false,
          },
          {
            name: 'T2',
            txn_type: 'Debit',
            amount_mxn: -2.5,
            service_key: 'cfdi_timbres',
            note: 'cs_test_ref',
            creation: '2026-11-10 18:03:00',
          },
          {
            name: 'T3',
            txn_type: 'Top-up',
            amount_mxn: 200,
            has_receipt: false,
          },
          {
            name: 'T4',
            txn_type: 'Debit',
            amount_mxn: -1,
            service_key: 'unknown',
          },
        ],
        serviceNames(boot()),
      )
      expect(rows.map((r) => [r.label, r.amount, r.credit])).toEqual([
        ['Top-up', '+$500.00', true],
        ['Timbres CFDI', '−$2.50', false],
        ['Top-up', '+$200.00', true],
        ['Charge', '−$1.00', false],
      ])
      expect(rows[0].receipts).toEqual(['xml'])
      expect(rows[2].receiptPending).toBe(true)
      expect(rows[1].receipts).toEqual([])
      // Boat's reference never reaches the screen.
      expect(
        JSON.stringify(rows.map((r) => [r.label, r.amount, r.when])),
      ).not.toContain('cs_test')
      expect(receiptKinds({})).toEqual([])
    })

    it('a card reads as its brand, last four and expiry', () => {
      expect(
        cardRows([
          {
            id: 'pm_1',
            brand: 'Visa',
            last4: '4242',
            exp_month: 8,
            exp_year: 2028,
          },
          { brand: 'Mastercard', last4: '1111' },
        ]),
      ).toEqual([
        { id: 'pm_1', title: 'Visa ···· 4242', expires: 'Expires 08/28' },
      ])
    })

    it('downloads through the existing relay and says why when Boat refuses', async () => {
      expect(downloadPath('invoice', 'INV-09', 'pdf')).toBe(
        '/api/method/doco.docoutils.miplan.download_invoice_cfdi?invoice=INV-09&kind=pdf',
      )
      expect(downloadPath('topup', 'T1', 'xml')).toBe(
        '/api/method/doco.docoutils.miplan.download_topup_cfdi?txn=T1&kind=xml',
      )
      const save = vi.fn()
      const file = new Blob(['<cfdi/>'])
      const ok = await downloadCfdi(
        { type: 'invoice', name: 'INV-09', kind: 'xml' },
        {
          fetcher: async () => ({
            ok: true,
            headers: { get: () => 'application/xml' },
            blob: async () => file,
          }),
          save,
        },
      )
      expect(ok).toBe('')
      expect(save).toHaveBeenCalledWith(file, 'CFDI-INV-09.xml')
      const refused = await downloadCfdi(
        { type: 'invoice', name: 'INV-09', kind: 'pdf' },
        {
          fetcher: async () => ({
            ok: false,
            headers: { get: () => 'application/json' },
            json: async () => ({
              _server_messages: JSON.stringify([
                JSON.stringify({
                  message: 'El CFDI no está disponible en este formato.',
                }),
              ]),
            }),
          }),
          save,
        },
      )
      expect(refused).toBe('El CFDI no está disponible en este formato.')
      const lost = await downloadCfdi(
        { type: 'invoice', name: 'INV-09', kind: 'pdf' },
        {
          fetcher: async () => {
            throw new TypeError('Failed to fetch')
          },
        },
      )
      expect(lost).toMatch(/could not download the CFDI/)
    })
  })

  let app, root

  const flush = async () => {
    for (let i = 0; i < 8; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  const button = (text) =>
    [...root.querySelectorAll('button')].find((b) =>
      b.textContent.trim().startsWith(text),
    )

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    state.read.mockReset()
    state.mutate.mockReset()
    state.toast.mockReset()
    window.__ = (text, values) =>
      String(text).replace(/{(\d+)}/g, (m, i) => values?.[i] ?? m)
  })

  afterEach(() => {
    vi.useRealTimers()
    app?.unmount()
    root?.remove()
    app = null
  })

  function readyDoor(data = boot()) {
    const pagos = createPagos({
      read: (...args) => state.read(...args),
      mutate: (...args) => state.mutate(...args),
      navigate: vi.fn(),
      openSupport: () => true,
      timers: { set: () => 0, clear: () => {} },
    })
    pagos.boot.value = data
    pagos.loading.value = false
    pagos.resolvePaymentState(data.payment_state)
    return pagos
  }

  function mount(pagos, props = {}) {
    root = document.createElement('div')
    document.body.appendChild(root)
    const events = []
    app = createApp({
      render: () =>
        h(CuentaFacturacion, {
          door: pagos,
          ...props,
          onAct: (key) => events.push(key),
        }),
    })
    app.config.globalProperties.__ = (...args) => window.__(...args)
    app.mount(root)
    return events
  }

  const page = (n, from = 0) =>
    Array.from({ length: n }, (_, i) => ({
      name: `T${from + i}`,
      txn_type: 'Debit',
      amount_mxn: -1,
      service_key: 'cfdi_timbres',
      creation: '2026-11-10 10:00:00',
    }))

  describe('CuentaFacturacion', () => {
    beforeEach(() => {
      state.read.mockImplementation(async (fn, params) => {
        if (fn === 'payment_methods')
          return {
            ok: true,
            cards: [
              {
                id: 'pm_1',
                brand: 'Visa',
                last4: '4242',
                exp_month: 8,
                exp_year: 2028,
              },
            ],
          }
        if (fn === 'wallet_txns')
          return params.start === 0 ? page(20) : page(2, 20)
        return null
      })
    })

    it('an overdue invoice is one «Pagar» away; a blocked one says why and offers «Revisar estado»', async () => {
      state.mutate.mockResolvedValue({ checkout_url: 'https://pay.test/inv' })
      const pagos = readyDoor()
      mount(pagos)
      await flush()
      const due = root.querySelector('[data-testid="cuenta-por-pagar"]')
      expect(due.textContent).toContain('Octubre 2026')
      const [pay, blocked] = due.querySelectorAll(
        '[data-testid="factura-pagar"]',
      )
      expect(pay.textContent).toBe('Pay $499.00')
      expect(blocked.disabled).toBe(true)
      expect(due.textContent).toContain('Todavía no sabemos.')
      expect(due.textContent).toContain('Check status')
      pay.click()
      await flush()
      expect(state.mutate).toHaveBeenCalledWith('pay_invoice', {
        invoice: 'INV-10',
      })
      expect(pagos.paymentState.value.invoices['INV-10'].status).toBe(
        'unconfirmed',
      )
    })

    it('a stamped CFDI downloads; a pending one says so quietly; an unknown one shows nothing', async () => {
      const save = vi.fn()
      const pagos = readyDoor()
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => ({
          ok: true,
          headers: { get: () => 'application/pdf' },
          blob: async () => new Blob(['%PDF']),
        })),
      )
      mount(pagos, { saveFile: save })
      await flush()
      const paid = root.querySelector('[data-testid="cuenta-facturas-pagadas"]')
      const items = paid.querySelectorAll('li')
      // One quiet «Factura fiscal» under the row; its PDF and XML unfold in place.
      const fiscal = items[0].querySelector('[data-testid="factura-fiscal"]')
      expect(fiscal.textContent.trim()).toBe('Fiscal invoice')
      expect(items[0].querySelectorAll('button')).toHaveLength(1)
      expect(items[1].textContent).toContain('Fiscal invoice pending')
      expect(
        items[1].querySelector('[data-testid="factura-fiscal"]'),
      ).toBeNull()
      expect(
        items[2].querySelector('[data-testid="factura-fiscal"]'),
      ).toBeNull()
      expect(items[2].textContent).not.toContain('Fiscal invoice pending')
      fiscal.click()
      await flush()
      expect(fiscal.getAttribute('aria-expanded')).toBe('true')
      const formats = items[0].querySelector(
        '[data-testid="factura-fiscal-formatos"]',
      )
      expect(
        [...formats.querySelectorAll('button')].map((b) =>
          b.textContent.trim(),
        ),
      ).toEqual(['PDF', 'XML'])
      expect(state.read).not.toHaveBeenCalledWith(
        'download_invoice_cfdi',
        expect.anything(),
      )
      formats.querySelector('button').click()
      await flush()
      expect(fetch).toHaveBeenCalledWith(
        '/api/method/doco.docoutils.miplan.download_invoice_cfdi?invoice=INV-09&kind=pdf',
        expect.objectContaining({ credentials: 'same-origin' }),
      )
      expect(save).toHaveBeenCalledWith(expect.any(Blob), 'CFDI-INV-09.pdf')
      vi.unstubAllGlobals()
    })

    it('two invoices to pay: only the oldest one’s «Pagar» is the filled button', async () => {
      const data = boot()
      data.invoices = INVOICES.map((inv) =>
        inv.name === 'INV-11' ? { ...inv, status: 'Overdue' } : inv,
      )
      data.payment_state = {
        ...data.payment_state,
        invoices: {
          'INV-10': { status: 'ready', authoritative: true },
          'INV-11': { status: 'ready', authoritative: true },
        },
      }
      mount(readyDoor(data))
      await flush()
      const pays = [
        ...root.querySelectorAll(
          '[data-testid="cuenta-por-pagar"] [data-testid="factura-pagar"]',
        ),
      ]
      expect(pays.map((b) => [b.textContent, b.dataset.variant])).toEqual([
        ['Pay $499.00', 'solid'],
        ['Pay $499.00', 'subtle'],
      ])
      expect(pays.every((b) => !b.disabled)).toBe(true)
    })

    it('a blocked oldest invoice hands the filled «Pagar» to the next one', async () => {
      const data = boot()
      data.payment_state = {
        ...data.payment_state,
        invoices: {
          'INV-10': {
            status: 'unconfirmed',
            authoritative: false,
            message: 'Todavía no sabemos.',
          },
          'INV-11': { status: 'ready', authoritative: true },
        },
      }
      mount(readyDoor(data))
      await flush()
      const pays = [...root.querySelectorAll('[data-testid="factura-pagar"]')]
      expect(pays.map((b) => [b.disabled, b.dataset.variant])).toEqual([
        [true, 'subtle'],
        [false, 'solid'],
      ])
    })

    it('a top-up’s CFDI is one quiet action in the ledger; XML alone downloads at once', async () => {
      const save = vi.fn()
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => ({
          ok: true,
          headers: { get: () => 'application/xml' },
          blob: async () => new Blob(['<cfdi/>']),
        })),
      )
      state.read.mockImplementation(async (fn) => {
        if (fn === 'wallet_txns')
          return [
            {
              name: 'TX-1',
              txn_type: 'Top-up',
              amount_mxn: 500,
              creation: '2026-11-10 10:00:00',
              has_receipt: true,
              receipt_pdf: false,
            },
            {
              name: 'TX-2',
              txn_type: 'Top-up',
              amount_mxn: 200,
              creation: '2026-11-09 10:00:00',
              has_receipt: true,
            },
          ]
        return { ok: true, cards: [] }
      })
      mount(readyDoor(), { saveFile: save })
      await flush()
      const rows = root.querySelectorAll(
        '[data-testid="cuenta-movimientos"] li',
      )
      expect(rows[0].querySelectorAll('button')).toHaveLength(1)
      expect(rows[1].querySelectorAll('button')).toHaveLength(1)
      const xml = rows[0].querySelector('[data-testid="factura-fiscal"]')
      expect(xml.textContent.trim()).toBe('Fiscal invoice (XML)')
      xml.click()
      await flush()
      expect(save).toHaveBeenCalledWith(expect.any(Blob), 'CFDI-TX-1.xml')
      vi.unstubAllGlobals()
    })

    it('the wallet shows its balance, its movements 20 at a time and «Recargar»', async () => {
      const events = mount(readyDoor())
      await flush()
      const saldo = root.querySelector('[data-testid="cuenta-saldo"]')
      // The same name as on Resumen and the top-up sheet: the wallet.
      expect(saldo.querySelector('h2').textContent.trim()).toBe('Wallet')
      expect(
        saldo.querySelector('[data-testid="saldo-monto"]').textContent,
      ).toBe('$1,250.00')
      expect(state.read).toHaveBeenCalledWith('wallet_txns', {
        limit: 20,
        start: 0,
      })
      expect(
        saldo.querySelectorAll('[data-testid="cuenta-movimientos"] li'),
      ).toHaveLength(20)
      expect(saldo.textContent).toContain('Timbres CFDI')
      button('Load more').click()
      await flush()
      expect(state.read).toHaveBeenCalledWith('wallet_txns', {
        limit: 20,
        start: 20,
      })
      expect(
        saldo.querySelectorAll('[data-testid="cuenta-movimientos"] li'),
      ).toHaveLength(22)
      expect(button('Load more')).toBeUndefined()
      button('Top up').click()
      expect(events).toEqual(['topup'])
    })

    it('a site without a wallet has no wallet section and reads no ledger', async () => {
      const data = boot()
      delete data.meters.saldo
      mount(readyDoor(data))
      await flush()
      expect(root.querySelector('[data-testid="cuenta-saldo"]')).toBeNull()
      expect(state.read).not.toHaveBeenCalledWith(
        'wallet_txns',
        expect.anything(),
      )
    })

    it('a card goes in two taps in place; adding one is an honest line, not a button', async () => {
      state.mutate.mockResolvedValue({ ok: true, id: 'pm_1' })
      mount(readyDoor())
      await flush()
      const cards = root.querySelector('[data-testid="cuenta-tarjetas"]')
      expect(cards.textContent).toContain('Visa ···· 4242')
      expect(cards.textContent).toContain('Expires 08/28')
      expect(cards.textContent).toContain(
        'Adding or replacing a card is not done here yet',
      )
      expect(button('Add')).toBeUndefined()
      cards.querySelector('[data-testid="tarjeta-borrar"]').click()
      await flush()
      expect(state.mutate).not.toHaveBeenCalled()
      const confirm = cards.querySelector('[data-testid="tarjeta-borrar-si"]')
      expect(confirm.textContent.trim()).toBe('Delete')
      confirm.click()
      await flush()
      expect(state.mutate).toHaveBeenCalledWith('remove_payment_method', {
        source_id: 'pm_1',
      })
      expect(state.toast).toHaveBeenCalledWith('Card removed')
    })
  })
})

// Mi cuenta › Facturación where Boat offers self-service (bootstrap
// capabilities): Datos fiscales read «Listo para facturar» or what is missing
// and save from a sheet whose régimenes follow the RFC (the password again only
// to replace an RFC on file); «Agregar tarjeta» loads Stripe's field only then
// and sends Muelle the SetupIntent id alone, stepping aside while the bank's
// 3-D Secure window runs; each paid invoice and top-up offers «Comprobante
// (PDF)», a failure said under its own row; support opens only once a sheet is
// closed. Without the capabilities none of it shows and the card line is the
// honest one it was.
describe('cuentaFacturacionAutoservicio', () => {
  beforeAll(() => useStubs('cuentaFacturacionAutoservicio'))

  const OPTIONS = {
    regimenes: [
      {
        code: '601',
        label: 'General de Ley Personas Morales',
        personas: ['moral'],
      },
      {
        code: '612',
        label: 'Personas Físicas con Actividades Empresariales',
        personas: ['fisica'],
      },
    ],
    usos: [
      { code: 'G03', label: 'Gastos en general', regimenes: ['601', '612'] },
    ],
  }

  const PROFILE = {
    ok: true,
    fiscal_ready: false,
    can_save: true,
    profile: { rfc: '', razon_social: '', regimen: '', cp: '', uso_cfdi: '' },
    options: OPTIONS,
  }

  let app, root

  const flush = async () => {
    for (let i = 0; i < 10; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  const find = findWhenShown

  const button = (text, scope = document) =>
    [...scope.querySelectorAll('button')].find((b) =>
      b.textContent.trim().startsWith(text),
    )

  function type(input, value) {
    input.value = value
    input.dispatchEvent(new Event('input'))
  }

  function choose(select, value) {
    select.value = value
    select.dispatchEvent(new Event('change'))
  }

  beforeEach(() => {
    state2.read.mockReset()
    state2.mutate.mockReset()
    state2.seam.mockReset()
    state2.toast.mockReset()
    state2.support.length = 0
    window.__ = (text, values) =>
      String(text).replace(/{(\d+)}/g, (m, i) => values?.[i] ?? m)
    state2.read.mockImplementation(async (fn) =>
      fn === 'payment_methods' ? { ok: true, cards: [] } : [],
    )
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
    app = null
    delete window.Stripe
    vi.unstubAllGlobals()
  })

  function boot(capabilities, overrides = {}) {
    return {
      site: { name: 'shop', status: 'Active', plan: 'pro', is_trial: 0 },
      meters: {
        billing: { is_trial: false, monthly_price_mxn: 499 },
        saldo: { balance_mxn: 500, status: 'healthy' },
      },
      store: { addons: [] },
      invoices: [
        {
          name: 'INV-09',
          status: 'Paid',
          period_start: '2026-09-01',
          amount_mxn: 499,
          payment_date: '2026-09-03',
          receipt: true,
        },
      ],
      payment_state: { status: 'ready', authoritative: true, invoices: {} },
      ...(capabilities ? { capabilities } : {}),
      ...overrides,
    }
  }

  function readyDoor(data) {
    const pagos = createPagos({
      read: (...args) => state2.read(...args),
      mutate: (...args) => state2.mutate(...args),
      navigate: vi.fn(),
      // What support was asked, and whether a sheet was still on screen then.
      openSupport: (text) =>
        state2.support.push({
          text,
          sheet: Boolean(document.querySelector('[role="dialog"]')),
        }) > 0,
      timers: { set: () => 0, clear: () => {} },
    })
    pagos.boot.value = data
    pagos.loading.value = false
    pagos.resolvePaymentState(data.payment_state)
    return pagos
  }

  function mount(pagos, props = {}) {
    root = document.createElement('div')
    document.body.appendChild(root)
    app = createApp({
      render: () => h(CuentaFacturacion, { door: pagos, ...props }),
    })
    app.config.globalProperties.__ = (...args) => window.__(...args)
    app.mount(root)
  }

  describe('Facturación without self-service capabilities', () => {
    it('no Datos fiscales, no «Agregar tarjeta», no receipt; the card line stays honest', async () => {
      mount(readyDoor(boot()))
      await flush()
      expect(root.querySelector('[data-testid="cuenta-fiscal"]')).toBeNull()
      expect(
        root.querySelector('[data-testid="factura-comprobante"]'),
      ).toBeNull()
      expect(root.textContent).toContain(
        'Adding or replacing a card is not done here yet',
      )
      expect(button('Add a card')).toBeUndefined()
      expect(state2.seam).not.toHaveBeenCalled()
    })
  })

  describe('Datos fiscales', () => {
    it('empty: says what to do; the form filters the régimen by the RFC and saves through Boat', async () => {
      state2.seam.mockImplementation(async (method) => {
        if (method === 'billing_profile') return PROFILE
        if (method === 'set_billing_profile')
          return {
            ok: true,
            fiscal_ready: true,
            message: 'Datos guardados. Reintentaremos las facturas pendientes.',
          }
        return null
      })
      mount(readyDoor(boot(['billing_profile'])))
      const section = await find('[data-testid="cuenta-fiscal"]')
      await flush()
      expect(
        section.querySelector('[data-testid="fiscal-estado"]').textContent,
      ).toContain('Add your tax details so we can issue your CFDI.')
      section.querySelector('[data-testid="fiscal-agregar"]').click()
      const form = await find('[data-testid="fiscal-form"]')
      await flush()
      const save = document.querySelector('[data-testid="fiscal-guardar"]')
      expect(save.disabled).toBe(true)
      expect(form.textContent).toContain(
        'Fill in RFC, business name, tax regime, postal code.',
      )
      type(form.querySelector('[data-testid="fiscal-rfc"]'), 'gode561231gr8')
      await flush()
      const regimen = form.querySelector('[data-testid="fiscal-regimen"]')
      // A 13-character RFC is a person's: only personas físicas régimenes.
      expect(
        [...regimen.options].filter((o) => o.value).map((o) => o.value),
      ).toEqual(['612'])
      choose(regimen, '612')
      type(form.querySelector('[data-testid="fiscal-razon"]'), 'Dulces Godínez')
      type(form.querySelector('[data-testid="fiscal-cp"]'), '82000')
      await flush()
      expect(form.querySelector('[data-testid="fiscal-password"]')).toBeNull()
      expect(save.disabled).toBe(false)
      save.click()
      await flush()
      expect(state2.seam).toHaveBeenCalledWith(
        'set_billing_profile',
        {
          rfc: 'GODE561231GR8',
          razon_social: 'Dulces Godínez',
          regimen: '612',
          cp: '82000',
          uso_cfdi: 'G03',
        },
        {},
      )
      expect(state2.toast).toHaveBeenCalledWith('Tax details saved')
      expect(section.textContent).toContain(
        'Datos guardados. Reintentaremos las facturas pendientes.',
      )
    })

    it('ready: «Listo para facturar»; replacing the RFC on file asks for the password again', async () => {
      const stored = {
        ...PROFILE,
        fiscal_ready: true,
        profile: {
          rfc: 'GODE561231GR8',
          razon_social: 'Dulces Godínez',
          regimen: '612',
          cp: '82000',
          uso_cfdi: 'G03',
        },
      }
      state2.seam.mockImplementation(async (method, payload, options) => {
        if (method === 'billing_profile') return stored
        if (method === 'set_billing_profile')
          return options?.password === 'secreto'
            ? { ok: true, fiscal_ready: true, message: 'Datos guardados.' }
            : {
                ok: false,
                reason: 'wrong_password',
                message: 'That password is not right. Type it again.',
                next: 'password',
              }
        return null
      })
      mount(readyDoor(boot(['billing_profile'])))
      const section = await find('[data-testid="cuenta-fiscal"]')
      await flush()
      expect(
        section.querySelector('[data-testid="fiscal-estado"]').textContent,
      ).toContain('Ready to invoice')
      expect(section.textContent).toContain(
        'Personas Físicas con Actividades Empresariales',
      )
      section.querySelector('[data-testid="fiscal-editar"]').click()
      const form = await find('[data-testid="fiscal-form"]')
      await flush()
      type(form.querySelector('[data-testid="fiscal-rfc"]'), 'GOMA700101AB1')
      await flush()
      const password = form.querySelector('[data-testid="fiscal-password"]')
      expect(password).not.toBeNull()
      expect(
        form.querySelector('[data-testid="olvido-contrasena"]').textContent,
      ).toContain('Forgot your password?')
      const save = document.querySelector('[data-testid="fiscal-guardar"]')
      expect(save.disabled).toBe(true)
      expect(form.textContent).toContain(
        'Type your password to change the RFC.',
      )
      type(password, 'otra')
      await flush()
      save.click()
      await flush()
      expect(
        form.querySelector('[data-testid="fiscal-error"]').textContent,
      ).toContain('That password is not right. Type it again.')
      type(form.querySelector('[data-testid="fiscal-password"]'), 'secreto')
      await flush()
      save.click()
      await flush()
      const [, payload, options] = state2.seam.mock.calls.at(-2)
      expect(payload.rfc).toBe('GOMA700101AB1')
      // The password travels beside the payload, never inside it.
      expect(payload).not.toHaveProperty('password')
      expect(options).toEqual({ password: 'secreto' })
      expect(state2.toast).toHaveBeenCalledWith('Tax details saved')
    })

    it('Boat’s own check of the RFC is said in its words; Boat unreachable offers to retry', async () => {
      state2.seam.mockImplementation(async (method) => {
        if (method === 'billing_profile') return PROFILE
        throw Object.assign(
          new Error('doco.docoutils.miplan.call ValidationError'),
          {
            exc_type: 'ValidationError',
            messages: ['Revisa tu RFC: el dígito verificador no corresponde.'],
          },
        )
      })
      mount(readyDoor(boot(['billing_profile'])))
      const section = await find('[data-testid="cuenta-fiscal"]')
      await flush()
      section.querySelector('[data-testid="fiscal-agregar"]').click()
      const form = await find('[data-testid="fiscal-form"]')
      await flush()
      type(form.querySelector('[data-testid="fiscal-rfc"]'), 'GODE561231GR9')
      await flush()
      choose(form.querySelector('[data-testid="fiscal-regimen"]'), '612')
      type(form.querySelector('[data-testid="fiscal-razon"]'), 'Dulces')
      type(form.querySelector('[data-testid="fiscal-cp"]'), '82000')
      await flush()
      document.querySelector('[data-testid="fiscal-guardar"]').click()
      await flush()
      expect(
        form.querySelector('[data-testid="fiscal-error"]').textContent,
      ).toContain('Revisa tu RFC: el dígito verificador no corresponde.')
      app.unmount()
      root.remove()
      state2.seam.mockRejectedValue(
        Object.assign(new Error('x'), {
          messages: ['No se pudo contactar la plataforma.'],
        }),
      )
      mount(readyDoor(boot(['billing_profile'])))
      const again = await find('[data-testid="cuenta-fiscal"]')
      await flush()
      expect(again.textContent).toContain('No se pudo contactar la plataforma.')
      expect(button('Try again', again)).toBeDefined()
    })
  })

  // Stripe.js as the sheet uses it. `answers`: what each confirmCardSetup call
  // answers in turn (the last one repeats); `calls` keeps what each was asked
  // and whether the sheet was on screen then.
  function fakeStripe(answers = [{ id: 'seti_ABC123', status: 'succeeded' }]) {
    const seen = {
      key: '',
      mounted: null,
      mounts: 0,
      secret: '',
      destroyed: 0,
      calls: [],
    }
    const card = {
      on: vi.fn(),
      mount: (el) => {
        seen.mounted = el
        seen.mounts++
      },
      destroy: () => seen.destroyed++,
    }
    window.Stripe = vi.fn((key) => {
      seen.key = key
      return {
        elements: () => ({ create: () => card }),
        confirmCardSetup: vi.fn(async (secret, data, options) => {
          seen.secret = secret
          seen.calls.push({
            data,
            options,
            sheet: Boolean(
              document.querySelector('[data-testid="tarjeta-alta"]'),
            ),
          })
          const answer =
            answers[Math.min(seen.calls.length, answers.length) - 1]
          return answer.error
            ? { error: answer.error }
            : { setupIntent: answer }
        }),
      }
    })
    return seen
  }

  const SETUP = {
    ok: true,
    mode: 'stripe',
    client_secret: 'seti_0000_secret_0000',
    publishable_key: 'pk_test_123',
  }

  describe('Agregar tarjeta', () => {
    it('Stripe’s field in a sheet; Muelle gets the SetupIntent id, never the secret', async () => {
      const seen = fakeStripe()
      state2.mutate.mockImplementation(async (fn) =>
        fn === 'start_card_setup'
          ? {
              ok: true,
              mode: 'stripe',
              client_secret: 'seti_0000_secret_0000',
              publishable_key: 'pk_test_123',
            }
          : null,
      )
      state2.seam.mockResolvedValue({
        ok: true,
        card: { brand: 'visa', last4: '4242' },
      })
      mount(readyDoor(boot(['card_setup'])))
      await flush()
      const cards = root.querySelector('[data-testid="cuenta-tarjetas"]')
      expect(cards.textContent).not.toContain(
        'Adding or replacing a card is not done here yet',
      )
      expect(window.Stripe).not.toHaveBeenCalled()
      button('Add a card', cards).click()
      const sheet = await find('[data-testid="tarjeta-alta"]')
      await flush()
      expect(state2.mutate).toHaveBeenCalledWith('start_card_setup')
      expect(seen.key).toBe('pk_test_123')
      expect(seen.mounted).toBe(
        sheet.querySelector('[data-testid="tarjeta-campo"]'),
      )
      document.querySelector('[data-testid="tarjeta-guardar"]').click()
      await flush()
      expect(seen.secret).toBe('seti_0000_secret_0000')
      expect(state2.seam).toHaveBeenCalledWith('confirm_card_setup', {
        setup_intent: 'seti_ABC123',
      })
      expect(JSON.stringify(state2.seam.mock.calls)).not.toContain('secret')
      expect(state2.toast).toHaveBeenCalledWith('Card saved')
      // The list is read again with the new card.
      expect(
        state2.read.mock.calls.filter(([fn]) => fn === 'payment_methods'),
      ).toHaveLength(2)
    })

    it('a rail Boat cannot take cards on says so and offers support; nothing loads', async () => {
      fakeStripe()
      state2.mutate.mockResolvedValue({
        ok: false,
        reason: 'rail_unsupported',
        message:
          'Por ahora no puedes agregar tu tarjeta desde el panel. Escríbenos desde Ayuda y te ayudamos.',
      })
      mount(readyDoor(boot(['card_setup'])))
      await flush()
      button('Add a card').click()
      const refused = await find('[data-testid="tarjeta-negado"]')
      await flush()
      expect(refused.textContent).toContain(
        'Por ahora no puedes agregar tu tarjeta desde el panel.',
      )
      button('Ask support about my card', refused).click()
      await flush()
      // The sheet closes first: support's dialog never opens under it.
      expect(state2.support).toEqual([{ text: '', sheet: false }])
      expect(document.querySelector('[data-testid="tarjeta-alta"]')).toBeNull()
      expect(window.Stripe).not.toHaveBeenCalled()
    })

    it('a bank that asks for 3-D Secure: the sheet steps aside for its window, then saves', async () => {
      const seen = fakeStripe([
        { id: 'seti_ABC123', status: 'requires_action' },
        { id: 'seti_ABC123', status: 'succeeded' },
      ])
      state2.mutate.mockResolvedValue(SETUP)
      state2.seam.mockResolvedValue({ ok: true })
      mount(readyDoor(boot(['card_setup'])))
      await flush()
      button('Add a card').click()
      await find('[data-testid="tarjeta-alta"]')
      await flush()
      document.querySelector('[data-testid="tarjeta-guardar"]').click()
      await flush()
      // First Stripe hands the check back (handleActions false) inside the sheet;
      // then it runs the bank's window with the sheet out of the way.
      expect(seen.calls).toEqual([
        {
          data: { payment_method: { card: expect.any(Object) } },
          options: { handleActions: false },
          sheet: true,
        },
        { data: undefined, options: undefined, sheet: false },
      ])
      expect(state2.seam).toHaveBeenCalledWith('confirm_card_setup', {
        setup_intent: 'seti_ABC123',
      })
      expect(state2.toast).toHaveBeenCalledWith('Card saved')
    })

    it('a bank check that fails brings the sheet back with a new field and why', async () => {
      const seen = fakeStripe([
        { id: 'seti_ABC123', status: 'requires_action' },
        {
          error: {
            code: 'setup_intent_authentication_failure',
            message: 'No pudimos autenticar tu tarjeta.',
          },
        },
      ])
      state2.mutate.mockResolvedValue(SETUP)
      mount(readyDoor(boot(['card_setup'])))
      await flush()
      button('Add a card').click()
      await find('[data-testid="tarjeta-alta"]')
      await flush()
      expect(seen.mounts).toBe(1)
      document.querySelector('[data-testid="tarjeta-guardar"]').click()
      await flush()
      const sheet = document.querySelector('[data-testid="tarjeta-alta"]')
      expect(sheet).not.toBeNull()
      expect(sheet.textContent).toContain('No pudimos autenticar tu tarjeta.')
      // The old field left the page with the sheet: a new one is mounted.
      expect(seen.mounts).toBe(2)
      expect(seen.mounted).toBe(
        sheet.querySelector('[data-testid="tarjeta-campo"]'),
      )
      expect(
        document.querySelector('[data-testid="tarjeta-guardar"]').disabled,
      ).toBe(false)
      expect(state2.seam).not.toHaveBeenCalled()
    })

    it('Stripe never answering lets go of «Guardando» instead of locking the sheet', async () => {
      const timers = []
      fakeStripe()
      window.Stripe.mockImplementation(() => ({
        elements: () => ({
          create: () => ({ on: vi.fn(), mount: vi.fn(), destroy: vi.fn() }),
        }),
        confirmCardSetup: vi.fn(() => new Promise(() => {})),
      }))
      state2.mutate.mockResolvedValue(SETUP)
      const { default: TarjetaSheet } = await import(
        '@/components/cuenta/TarjetaSheet.vue'
      )
      root = document.createElement('div')
      document.body.appendChild(root)
      app = createApp({
        render: () =>
          h(TarjetaSheet, {
            open: true,
            timers: {
              set: (fn, ms) => timers.push([fn, ms]) && timers.length,
              clear: () => {},
            },
          }),
      })
      app.config.globalProperties.__ = (...args) => window.__(...args)
      app.mount(root)
      await find('[data-testid="tarjeta-alta"]')
      await flush()
      document.querySelector('[data-testid="tarjeta-guardar"]').click()
      await flush()
      expect(
        document.querySelector('[data-testid="tarjeta-guardar"]').disabled,
      ).toBe(true)
      expect(timers.at(-1)[1]).toBe(45000)
      timers.at(-1)[0]()
      await flush()
      expect(
        document.querySelector('[data-testid="tarjeta-guardar"]').disabled,
      ).toBe(false)
      expect(document.body.textContent).toContain(
        'The connection dropped while we checked your card. Try again.',
      )
    })
  })

  describe('Comprobante', () => {
    it('each paid invoice and top-up offers «Comprobante (PDF)» through the receipt relay', async () => {
      state2.read.mockImplementation(async (fn) => {
        if (fn === 'payment_methods') return { ok: true, cards: [] }
        if (fn === 'wallet_txns')
          return [
            {
              name: 'TX-1',
              txn_type: 'Top-up',
              amount_mxn: 500,
              creation: '2026-11-10 10:00:00',
            },
            {
              name: 'TX-2',
              txn_type: 'Debit',
              amount_mxn: -3,
              service_key: 'cfdi_timbres',
              creation: '2026-11-10 11:00:00',
            },
          ]
        return null
      })
      const save = vi.fn()
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => ({
          ok: true,
          headers: { get: () => 'application/pdf' },
          blob: async () => new Blob(['%PDF']),
        })),
      )
      mount(readyDoor(boot(['receipts'])), { saveFile: save })
      await flush()
      const invoice = root.querySelector('[data-testid="factura-comprobante"]')
      expect(invoice.textContent.trim()).toBe('Receipt (PDF)')
      expect(invoice.textContent).not.toMatch(/factura/i)
      const topups = root.querySelectorAll(
        '[data-testid="recarga-comprobante"]',
      )
      expect(topups).toHaveLength(1)
      invoice.click()
      await flush()
      expect(fetch.mock.calls[0][0]).toBe(
        '/api/method/doco.docoutils.miplan.download_receipt?invoice=INV-09',
      )
      expect(save.mock.calls[0][1]).toBe('Comprobante-INV-09.pdf')
      topups[0].click()
      await flush()
      expect(fetch.mock.calls[1][0]).toBe(
        '/api/method/doco.docoutils.miplan.download_receipt?txn=TX-1',
      )
    })

    it('a receipt that fails says so under the row that was tapped', async () => {
      state2.read.mockImplementation(async (fn) => {
        if (fn === 'payment_methods') return { ok: true, cards: [] }
        if (fn === 'wallet_txns')
          return [
            {
              name: 'TX-1',
              txn_type: 'Top-up',
              amount_mxn: 500,
              creation: '2026-11-10 10:00:00',
            },
          ]
        return null
      })
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => ({
          ok: false,
          status: 404,
          headers: { get: () => 'application/json' },
          json: async () => ({
            exception: 'Comprobante no encontrado',
            _server_messages: JSON.stringify([
              JSON.stringify({ message: 'Comprobante no encontrado' }),
            ]),
          }),
          text: async () => 'Comprobante no encontrado',
        })),
      )
      mount(readyDoor(boot(['receipts'])), { saveFile: vi.fn() })
      await flush()
      const ledger = root.querySelector('[data-testid="cuenta-movimientos"]')
      ledger.querySelector('[data-testid="recarga-comprobante"]').click()
      await flush()
      const failed = root.querySelectorAll('[data-testid="comprobante-error"]')
      expect(failed).toHaveLength(1)
      expect(ledger.contains(failed[0])).toBe(true)
      expect(failed[0].textContent.trim()).not.toBe('')
      const invoices = root.querySelector(
        '[data-testid="cuenta-facturas-pagadas"]',
      )
      expect(
        invoices.querySelector('[data-testid="comprobante-error"]'),
      ).toBeNull()
      button('Ask support for help', failed[0]).click()
      expect(state2.support).toEqual([{ text: '', sheet: false }])
    })
  })
})

// Mi cuenta › Facturación's invoice detail (capability «invoice_detail») and
// «Historial» (capability «history»): a tap on an invoice row opens a sheet with
// Boat's lines, the credits, partner discount and refunds as their own rows,
// the total with «IVA incluido: $X» (Boat's split, never computed here), how and
// when it was paid, the CFDI and the receipt, and «Pagar» on an invoice to pay;
// «Historial» lists Boat's events newest first in the site's clock, with
// «Cargar más» passing Boat's cursor. Without the capabilities the rows only
// read and no tab is added. No folio, key or login reaches the screen.
describe('cuentaDetalleHistorial', () => {
  beforeAll(() => useStubs('cuentaDetalleHistorial'))

  const NOW = new Date(2026, 10, 12, 10, 0)

  const DETAIL = {
    ok: true,
    invoice: {
      name: 'INV-MU-2026-00012',
      status: 'Paid',
      plan: 'Pro',
      period_start: '2026-10-01',
      period_end: '2026-10-31',
      due_date: '2026-10-09',
      issued_at: '2026-10-04T08:00:00-06:00',
      amount_mxn: 940.6,
      iva_mxn: 129.74,
      subtotal_mxn: 1069.8,
      partner_discount_mxn: 79.2,
      lines: [
        {
          kind: 'base_fee',
          label: 'Plan Pro',
          amount_mxn: 499,
          quantity: null,
          unit_price_mxn: null,
        },
        {
          kind: 'seat_extra',
          label: 'Usuarios extra',
          amount_mxn: 297,
          quantity: 3,
          unit_price_mxn: 99,
        },
        {
          kind: 'addon',
          label: 'Complemento Tienda en línea',
          amount_mxn: 199,
        },
        {
          kind: 'overage',
          label: 'Timbres: 12 más de lo incluido',
          amount_mxn: 36,
        },
        {
          kind: 'proration',
          label: 'Prorrateo alta de Tienda en línea',
          amount_mxn: 38.8,
        },
      ],
      credits: [
        { kind: 'adjustment', label: 'Crédito aplicado', amount_mxn: -50 },
      ],
      payment: { at: '2026-10-05T23:30:00-07:00', method: 'Tarjeta' },
      refunds: [{ amount_mxn: 100, at: '2026-10-20T09:00:00-07:00' }],
      refunded_mxn: 100,
      cfdi_state: 'stamped',
      cfdi_pdf: true,
      cfdi_xml: true,
      receipt: true,
    },
  }

  const flush = async () => {
    for (let i = 0; i < 10; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  const find = findWhenShown

  const button = (text, scope = document) =>
    [...scope.querySelectorAll('button')].find((b) =>
      b.textContent.trim().startsWith(text),
    )

  let app, root

  beforeEach(() => {
    state3.read.mockReset()
    state3.mutate.mockReset()
    state3.seam.mockReset()
    state3.call.mockReset()
    window.__ = (text, values) =>
      String(text).replace(/{(\d+)}/g, (m, i) => values?.[i] ?? m)
    state3.read.mockImplementation(async (fn) =>
      fn === 'payment_methods' ? { ok: true, cards: [] } : [],
    )
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
    app = null
    shellBoot.value = null
  })

  describe('detailView', () => {
    it('reads Boat’s invoice line by line, credits apart, with the IVA inside the total', () => {
      const view = detailView(DETAIL, NOW)
      expect(view.title).toBe('Octubre 2026')
      expect(view.status).toBe('Paid on 5 de octubre with tarjeta')
      expect(view.total).toBe('$940.60')
      expect(view.iva).toBe('IVA included: $129.74')
      expect(
        view.lines.map((line) => [line.label, line.detail, line.amount]),
      ).toEqual([
        ['Plan Pro', '', '$499.00'],
        ['Usuarios extra', '3 × $99.00', '$297.00'],
        ['Complemento Tienda en línea', '', '$199.00'],
        ['Timbres: 12 más de lo incluido', '', '$36.00'],
        ['Prorrateo alta de Tienda en línea', '', '$38.80'],
      ])
      expect(view.subtotal).toBe('$1,069.80')
      expect(view.credits.map((line) => [line.label, line.amount])).toEqual([
        ['Crédito aplicado', '−$50.00'],
        ['Partner discount', '−$79.20'],
      ])
      expect(view.refunds.map((row) => [row.label, row.amount])).toEqual([
        ['Refund of 20 de octubre', '$100.00'],
      ])
      expect(view.cfdi).toEqual(['pdf', 'xml'])
      expect(view.cfdiNote).toBe('')
      expect(view.receipt).toBe(true)
      expect(JSON.stringify(view)).not.toMatch(/INV-MU|issued_at/)
    })

    it('the payment day is the site’s, not the browser’s', () => {
      // 23:30 at the site is already the 6th in UTC.
      expect(detailView(DETAIL, NOW).status).toContain('5 de octubre')
    })

    it('an invoice to pay says when it is due, or since when it is overdue', () => {
      const due = (status, extra = {}) =>
        detailView(
          {
            ok: true,
            invoice: { ...DETAIL.invoice, status, payment: null, ...extra },
          },
          NOW,
        )
      expect(due('Sent').status).toBe('Due on 9 de octubre')
      expect(due('Overdue').status).toBe('Unpaid since 9 de octubre')
      expect(due('Overdue').overdue).toBe(true)
      expect(due('Sent', { due_date: null }).status).toBe('To pay')
      expect(due('Cancelled').status).toBe('Cancelled')
    })

    it('says where the CFDI stands when there is no file to download', () => {
      const cfdi = (status, cfdi_state) =>
        detailView(
          { ok: true, invoice: { ...DETAIL.invoice, status, cfdi_state } },
          NOW,
        )
      expect(cfdi('Paid', 'pending').cfdiNote).toBe('Fiscal invoice in process')
      expect(cfdi('Paid', 'none').cfdiNote).toBe('Fiscal invoice pending')
      expect(cfdi('Sent', 'none').cfdiNote).toBe('')
      expect(cfdi('Paid', 'pending').cfdi).toEqual([])
    })

    it('promises no CFDI where Boat says none will be stamped', () => {
      const cfdi = (extra) =>
        detailView(
          {
            ok: true,
            invoice: { ...DETAIL.invoice, status: 'Paid', ...extra },
          },
          NOW,
        )
      // A month covered by credit, or the fiscal leg off.
      const none = cfdi({ cfdi_state: 'not_applicable', amount_mxn: 0 })
      expect(none.cfdiNote).toBe('')
      expect(none.cfdi).toEqual([])
      // A Boat that sends no fiscal state promises nothing either.
      expect(cfdi({ cfdi_state: undefined }).cfdiNote).toBe('')
      // The row says the same as the sheet.
      expect(fiscalPending({ cfdi_state: 'not_applicable' })).toBe(false)
      expect(fiscalPending({ cfdi_state: 'none' })).toBe(true)
    })

    it('a $0 month says nothing was charged, with no IVA line to split', () => {
      const zero = (extra) =>
        detailView(
          {
            ok: true,
            invoice: {
              ...DETAIL.invoice,
              status: 'Paid',
              amount_mxn: 0,
              iva_mxn: 0,
              partner_discount_mxn: 0,
              cfdi_state: 'not_applicable',
              ...extra,
            },
          },
          NOW,
        )
      // Covered by a credit: the credit row stands under the lines.
      const covered = zero({})
      expect(covered.status).toBe('No charge: your credit covered it')
      expect(covered.iva).toBe('')
      expect(covered.total).toBe('$0.00')
      // No credit to show (a free month): only that nothing was charged.
      expect(zero({ credits: [] }).status).toBe('No charge')
      // An answer without an amount is not read as $0.
      const unknown = zero({ amount_mxn: undefined })
      expect(unknown.status).toBe('Paid on 5 de octubre with tarjeta')
      expect(unknown.iva).toBe('IVA included: $0.00')
    })

    it('no subtotal when nothing is taken off; nothing for a refusal', () => {
      const plain = detailView(
        {
          ok: true,
          invoice: { ...DETAIL.invoice, credits: [], partner_discount_mxn: 0 },
        },
        NOW,
      )
      expect(plain.subtotal).toBe('')
      expect(detailView({ ok: false, reason: 'not_found' })).toBeNull()
      expect(detailView(null)).toBeNull()
    })
  })

  describe('the history rows', () => {
    it('Boat’s title, the site’s day and time, and what it costs', () => {
      const rows = historyRows(
        [
          {
            id: 'a1',
            at: '2026-11-02T10:05:00-07:00',
            kind: 'seats',
            title: 'Usuarios extra: de 1 a 3',
            status: 'done',
            amount_mxn: 297,
            cycle: 'Mensual',
            charge_now_mxn: 132,
          },
          {
            id: 'a2',
            at: '2026-11-05T09:30:00-07:00',
            kind: 'adjustment',
            title: 'Cargo proporcional de Tienda en línea',
            amount_mxn: 66.5,
            bills_on: '2026-12-01',
          },
          {
            id: 'a3',
            at: '2025-12-31T23:59:00-07:00',
            kind: 'site',
            title: 'Se creó tu sistema',
          },
          {
            id: 'a4',
            at: '2026-11-01T08:00:00-07:00',
            kind: 'plan',
            title: '',
          },
        ],
        NOW,
      )
      expect(rows.map((row) => [row.title, row.when, row.details])).toEqual([
        [
          'Usuarios extra: de 1 a 3',
          '2 de noviembre, 10:05',
          ['$297.00 a month, IVA included', 'Prorated charge: $132.00'],
        ],
        [
          'Cargo proporcional de Tienda en línea',
          '5 de noviembre, 9:30',
          ['$66.50 on your diciembre 2026 invoice'],
        ],
        ['Se creó tu sistema', '31 de diciembre de 2025, 23:59', []],
      ])
    })

    it('each state in words, a credit as a credit, an annual price per year', () => {
      expect(
        historyDetails(
          {
            kind: 'plan',
            status: 'scheduled',
            effective_date: '2026-12-01',
            amount_mxn: 4990,
            cycle: 'Anual',
          },
          NOW,
        ),
      ).toEqual([
        'Scheduled for 1 de diciembre',
        '$4,990.00 a year, IVA included',
      ])
      expect(
        historyDetails({ kind: 'seats', status: 'in_progress' }, NOW),
      ).toEqual(['Being applied'])
      expect(historyDetails({ kind: 'seats', status: 'failed' }, NOW)).toEqual([
        'It did not go through',
      ])
      expect(
        historyDetails(
          { kind: 'addon', status: 'cancelled', amount_mxn: 199 },
          NOW,
        ),
      ).toEqual([
        'Dropped before it took effect',
        '$199.00 a month, IVA included',
      ])
      expect(
        historyDetails(
          { kind: 'adjustment', amount_mxn: -50, bills_on: '2026-12-01' },
          NOW,
        ),
      ).toEqual(['$50.00 off your diciembre 2026 invoice'])
      expect(
        historyDetails({ kind: 'adjustment', amount_mxn: -50 }, NOW),
      ).toEqual(['Credit of $50.00'])
    })

    it('a time without a zone reads as given; an unknown one shows nothing', () => {
      expect(siteWhen('2026-11-03 07:04:00', NOW)).toBe('3 de noviembre, 7:04')
      expect(siteWhen('', NOW)).toBe('')
    })
  })

  describe('createHistory', () => {
    it('pages with Boat’s cursor, drops repeats and stops on the last page', async () => {
      const seam = vi
        .fn()
        .mockResolvedValueOnce({
          ok: true,
          events: [{ id: 'e1' }, { id: 'e2' }],
          cursor: 'c-1',
        })
        .mockResolvedValueOnce({
          ok: true,
          events: [{ id: 'e2' }, { id: 'e3' }],
          cursor: null,
        })
      const history = createHistory({ seam })
      await history.load({ reset: true })
      expect(seam).toHaveBeenLastCalledWith('my_history', {})
      expect(history.done.value).toBe(false)
      await history.load()
      expect(seam).toHaveBeenLastCalledWith('my_history', { cursor: 'c-1' })
      expect(history.events.value.map((e) => e.id)).toEqual(['e1', 'e2', 'e3'])
      expect(history.done.value).toBe(true)
      await history.load()
      expect(seam).toHaveBeenCalledTimes(2)
    })

    it('a refusal or a failed read keeps the rows and says why', async () => {
      const seam = vi
        .fn()
        .mockResolvedValueOnce({
          ok: true,
          events: [{ id: 'e1' }],
          cursor: 'c-1',
        })
        .mockResolvedValueOnce({
          ok: false,
          reason: 'invalid',
          message: 'Vuelve a abrirlo.',
        })
        .mockRejectedValueOnce(new Error('down'))
      const history = createHistory({ seam })
      await history.load({ reset: true })
      await history.load()
      expect(history.error.value).toBe('Vuelve a abrirlo.')
      expect(history.events.value).toHaveLength(1)
      await history.load()
      expect(history.error.value).not.toBe('')
      expect(history.events.value).toHaveLength(1)
    })
  })

  function boot(capabilities, invoices) {
    return {
      site: { name: 'shop', status: 'Active', plan: 'pro', is_trial: 0 },
      meters: { billing: { is_trial: false, monthly_price_mxn: 499 } },
      store: { addons: [] },
      invoices: invoices || [
        {
          name: 'INV-MU-2026-00012',
          status: 'Paid',
          period_start: '2026-10-01',
          amount_mxn: 940.6,
          payment_date: '2026-10-05',
          receipt: true,
        },
        {
          name: 'INV-MU-2026-00013',
          status: 'Sent',
          period_start: '2026-11-01',
          due_date: '2026-11-09',
          amount_mxn: 499,
        },
      ],
      payment_state: {
        status: 'ready',
        authoritative: true,
        invoices: {
          'INV-MU-2026-00013': { status: 'ready', authoritative: true },
        },
      },
      ...(capabilities ? { capabilities } : {}),
    }
  }

  function readyDoor(data) {
    const pagos = createPagos({
      read: (...args) => state3.read(...args),
      mutate: (...args) => state3.mutate(...args),
      navigate: vi.fn(),
      openSupport: () => true,
      timers: { set: () => 0, clear: () => {} },
    })
    pagos.boot.value = data
    pagos.loading.value = false
    pagos.resolvePaymentState(data.payment_state)
    return pagos
  }

  function mount(component, props) {
    root = document.createElement('div')
    document.body.appendChild(root)
    app = createApp({ render: () => h(component, props) })
    app.config.globalProperties.__ = (...args) => window.__(...args)
    app.mount(root)
  }

  describe('Facturación › an invoice in detail', () => {
    it('without the capability a row only reads and no detail is asked', async () => {
      mount(CuentaFacturacion, { door: readyDoor(boot(['receipts'])) })
      await flush()
      expect(root.querySelector('[data-testid="factura-abrir"]')).toBeNull()
      expect(
        root.querySelector('[data-testid="cuenta-facturas-pagadas"]')
          .textContent,
      ).toContain('Octubre 2026')
      expect(state3.seam).not.toHaveBeenCalled()
    })

    it('a tap on a paid invoice opens its lines, the IVA and its documents', async () => {
      state3.seam.mockResolvedValue(DETAIL)
      mount(CuentaFacturacion, {
        door: readyDoor(boot(['invoice_detail', 'receipts'])),
      })
      await flush()
      const rows = [...root.querySelectorAll('[data-testid="factura-abrir"]')]
      expect(rows).toHaveLength(2)
      rows[1].click()
      const sheet = await find(
        '[data-testid="factura-detalle"] [data-testid="detalle-lineas"]',
      )
      await flush()
      expect(state3.seam).toHaveBeenCalledWith('invoice_detail', {
        invoice: 'INV-MU-2026-00012',
      })
      const dialog = document.querySelector('[role="dialog"]')
      expect(dialog.getAttribute('aria-label')).toBe('Octubre 2026')
      expect(sheet.textContent).toContain('Usuarios extra')
      expect(sheet.textContent).toContain('3 × $99.00')
      expect(
        dialog.querySelector('[data-testid="detalle-iva"]').textContent.trim(),
      ).toBe('IVA included: $129.74')
      expect(
        dialog.querySelectorAll('[data-testid="detalle-credito"]'),
      ).toHaveLength(2)
      expect(
        dialog.querySelector('[data-testid="detalle-reembolsos"]').textContent,
      ).toContain('$100.00')
      expect(
        dialog.querySelector('[data-testid="factura-fiscal"]'),
      ).not.toBeNull()
      expect(
        dialog.querySelector('[data-testid="detalle-comprobante"]'),
      ).not.toBeNull()
      // A paid invoice has nothing to pay; no folio on the screen.
      expect(dialog.querySelector('[data-testid="detalle-pagar"]')).toBeNull()
      expect(dialog.textContent).not.toContain('INV-MU')
    })

    it('an invoice to pay offers «Pagar» in the sheet, the same payment as its row', async () => {
      state3.seam.mockResolvedValue({
        ok: true,
        invoice: {
          ...DETAIL.invoice,
          name: 'INV-MU-2026-00013',
          status: 'Sent',
          payment: null,
          refunds: [],
          receipt: false,
          cfdi_state: 'none',
        },
      })
      const door = readyDoor(boot(['invoice_detail']))
      door.payInvoice = vi.fn()
      mount(CuentaFacturacion, { door })
      await flush()
      root
        .querySelector(
          '[data-testid="cuenta-por-pagar"] [data-testid="factura-abrir"]',
        )
        .click()
      const pay = await find('[data-testid="detalle-pagar"]')
      expect(pay.textContent).toBe('Pay $499.00')
      pay.click()
      await flush()
      expect(door.payInvoice).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'INV-MU-2026-00013' }),
      )
      expect(document.querySelector('[role="dialog"]')).toBeNull()
    })

    it('a refusal says Boat’s sentence and offers to try again', async () => {
      state3.seam
        .mockResolvedValueOnce({
          ok: false,
          reason: 'not_found',
          message: 'No encontramos esa factura en tu cuenta.',
        })
        .mockResolvedValueOnce(DETAIL)
      mount(CuentaFacturacion, { door: readyDoor(boot(['invoice_detail'])) })
      await flush()
      root.querySelectorAll('[data-testid="factura-abrir"]')[1].click()
      await flush()
      const dialog = await find('[role="dialog"]')
      expect(dialog.textContent).toContain(
        'No encontramos esa factura en tu cuenta.',
      )
      button('Try again', dialog).click()
      expect(await find('[data-testid="detalle-lineas"]')).not.toBeNull()
    })
  })

  describe('Mi cuenta › Historial', () => {
    async function page(path, data) {
      shellBoot.value = {
        user: { name: 'owner@example.test' },
        modules: {},
        account: { cuenta: true, plan: null },
      }
      state3.call.mockResolvedValue(shellBoot.value)
      state3.read.mockImplementation(async (fn) =>
        fn === 'bootstrap'
          ? data
          : fn === 'payment_methods'
            ? { ok: true, cards: [] }
            : [],
      )
      const router = createRouter({
        history: createMemoryHistory(),
        routes: [{ path: '/cuenta', component: Cuenta }],
      })
      router.push(path)
      await router.isReady()
      root = document.createElement('div')
      document.body.appendChild(root)
      app = createApp({ render: () => h(Cuenta) })
      app.use(router)
      app.config.globalProperties.__ = (...args) => window.__(...args)
      app.mount(root)
      await flush()
      return router
    }
    const tabs = () =>
      [...root.querySelectorAll('[role="radio"]')].map((b) =>
        b.textContent.trim(),
      )

    it('no tab without the capability', async () => {
      await page('/cuenta?tab=historial', boot(['invoice_detail']))
      expect(tabs()).toEqual(['Summary', 'Billing', 'Plan & add-ons'])
      expect(root.querySelector('[data-testid="cuenta-historial"]')).toBeNull()
    })

    it('the tab lists Boat’s events and «Cargar más» asks for the next page', async () => {
      state3.seam.mockImplementation(async (method, payload) => {
        if (method !== 'my_history') return { ok: false, reason: 'disabled' }
        return payload?.cursor
          ? {
              ok: true,
              events: [
                {
                  id: 'e3',
                  at: '2026-09-01T12:00:00-06:00',
                  kind: 'app',
                  title: 'Se activó Taller',
                },
                {
                  id: 'e4',
                  at: '2026-08-28T11:15:00-06:00',
                  kind: 'addon',
                  title: 'Complemento WhatsApp',
                  status: 'failed',
                  amount_mxn: 149,
                  cycle: 'Mensual',
                },
              ],
              cursor: null,
            }
          : {
              ok: true,
              events: [
                {
                  id: 'e1',
                  at: '2026-11-08T12:00:00-06:00',
                  kind: 'subscription',
                  title: 'Se pidió cancelar la suscripción',
                },
                {
                  id: 'e2',
                  at: '2026-11-02T10:00:00-06:00',
                  kind: 'seats',
                  title: 'Usuarios extra: de 1 a 3',
                  status: 'done',
                  amount_mxn: 297,
                  cycle: 'Mensual',
                },
              ],
              cursor: '2026-11-02 10:00:00.000000|0123456789abcdef',
            }
      })
      await page('/cuenta?tab=historial', boot(['history']))
      expect(tabs()).toEqual([
        'Summary',
        'Billing',
        'Plan & add-ons',
        'History',
      ])
      const list = await find('[data-testid="historial-filas"]')
      expect(
        [...list.querySelectorAll('li')].map(
          (li) => li.querySelector('p').textContent,
        ),
      ).toEqual([
        'Se pidió cancelar la suscripción',
        'Usuarios extra: de 1 a 3',
      ])
      expect(list.textContent).toContain('$297.00 a month, IVA included')
      root.querySelector('[data-testid="historial-mas"]').click()
      await flush()
      expect(state3.seam).toHaveBeenLastCalledWith('my_history', {
        cursor: '2026-11-02 10:00:00.000000|0123456789abcdef',
      })
      expect(
        root.querySelectorAll('[data-testid="historial-filas"] li'),
      ).toHaveLength(4)
      expect(root.querySelector('[data-testid="historial-mas"]')).toBeNull()
      // A change that did not go through: its state is the marked line, not its price.
      const failed = [
        ...root.querySelectorAll('[data-testid="historial-filas"] li'),
      ].at(-1)
      expect(
        [...failed.querySelectorAll('[data-failed]')].map((p) =>
          p.textContent.trim(),
        ),
      ).toEqual(['It did not go through'])
      expect(failed.textContent).toContain('$149.00 a month, IVA included')
    })
  })

  // «Facturar este pago» (capability «payment_cfdi»): a paid invoice without a
  // CFDI, inside its month, says whom Boat issues it to and until when, and its
  // one filled action asks Boat for it (or opens Datos fiscales when Boat holds
  // none). Boat decides the window and the receptor; nothing here computes them.
  const REQUEST = {
    deadline: '2026-11-30',
    receptor: { rfc: 'AAA010101AAA', razon_social: 'Acme Reparaciones' },
    state: null,
    message: '',
  }

  const UNSTAMPED = {
    ok: true,
    invoice: {
      ...DETAIL.invoice,
      name: 'INV-MU-2026-00011',
      period_start: '2026-11-01',
      period_end: '2026-11-30',
      cfdi_state: 'none',
      cfdi_pdf: false,
      cfdi_xml: false,
      cfdi_request: REQUEST,
    },
  }

  const withRequest = (request, extra = {}) => ({
    ok: true,
    invoice: { ...UNSTAMPED.invoice, cfdi_request: request, ...extra },
  })

  const PAID_NOVEMBER = [
    {
      name: 'INV-MU-2026-00011',
      status: 'Paid',
      period_start: '2026-11-01',
      amount_mxn: 940.6,
      payment_date: '2026-11-05',
      cfdi_state: 'none',
    },
  ]

  describe('Facturar este pago › the view', () => {
    it('names whom the CFDI is for and the last day to ask, in words', () => {
      const view = detailView(UNSTAMPED, NOW)
      expect(view.request).toEqual({
        deadline: '30 de noviembre',
        receptor: 'Acme Reparaciones (AAA010101AAA)',
        pending: false,
        failed: false,
        message: '',
      })
      expect(view.cfdiNote).toBe('Fiscal invoice pending')
    })

    it('no offer when Boat sends none, and none on a stamped invoice', () => {
      expect(detailView(withRequest(null), NOW).request).toBeNull()
      expect(detailView(withRequest(null), NOW).cfdiNote).toBe(
        'Fiscal invoice pending',
      )
      expect(
        detailView(
          withRequest(REQUEST, { cfdi_state: 'stamped', cfdi_xml: true }),
          NOW,
        ).request,
      ).toBeNull()
    })

    it('missing Datos fiscales read as no receptor; a request on its way says so', () => {
      expect(
        requestView({ cfdi_request: { ...REQUEST, receptor: null } }, NOW),
      ).toMatchObject({ receptor: '', pending: false })
      expect(
        requestView(
          {
            cfdi_request: {
              ...REQUEST,
              state: 'pending',
              message: 'Estamos emitiendo tu factura.',
            },
          },
          NOW,
        ),
      ).toMatchObject({
        pending: true,
        message: 'Estamos emitiendo tu factura.',
      })
    })
  })

  describe('Facturar este pago › the sheet', () => {
    async function openPaid(capabilities, answers) {
      for (const [method, answer] of Object.entries(answers))
        if (typeof answer !== 'function') answers[method] = () => answer
      state3.seam.mockImplementation(async (method, payload) =>
        answers[method] ? answers[method](payload) : { ok: false },
      )
      mount(CuentaFacturacion, {
        door: readyDoor(boot(capabilities, PAID_NOVEMBER)),
      })
      await flush()
      root.querySelector('[data-testid="factura-abrir"]').click()
      await find('[data-testid="detalle-lineas"]')
      await flush()
      return document.querySelector('[role="dialog"]')
    }

    it('says whom it is for and until when, and its one filled action asks Boat', async () => {
      let detail = UNSTAMPED
      const dialog = await openPaid(['invoice_detail', 'payment_cfdi'], {
        invoice_detail: () => detail,
        request_payment_cfdi: () => {
          detail = withRequest(
            {
              ...REQUEST,
              state: 'pending',
              message: 'Estamos emitiendo tu factura.',
            },
            { cfdi_state: 'pending' },
          )
          return {
            ok: true,
            state: 'pending',
            message: 'Estamos emitiendo tu factura.',
          }
        },
      })
      expect(
        dialog.querySelector('[data-testid="detalle-facturar-estado"]')
          .textContent,
      ).toContain(
        'For Acme Reparaciones (AAA010101AAA). Ask for it by 30 de noviembre.',
      )
      // The request says where the CFDI stands; no second note beside it.
      expect(dialog.textContent).not.toContain('Fiscal invoice pending')
      const act = dialog.querySelector('[data-testid="detalle-facturar"]')
      expect(act.textContent).toBe('Invoice this payment')
      expect(act.getAttribute('data-variant')).toBe('solid')
      act.click()
      await flush()
      expect(state3.seam).toHaveBeenCalledWith('request_payment_cfdi', {
        invoice: 'INV-MU-2026-00011',
      })
      // Read again: the CFDI is on its way and nothing is offered twice.
      expect(
        state3.seam.mock.calls.filter(([m]) => m === 'invoice_detail'),
      ).toHaveLength(2)
      const now = document.querySelector('[role="dialog"]')
      expect(now.querySelector('[data-testid="detalle-facturar"]')).toBeNull()
      expect(now.textContent).toContain('Estamos emitiendo tu factura.')
      expect(now.textContent).not.toContain('INV-MU')
    })

    it('a buyer with an RFC has no deadline: the line names only whom it is for', async () => {
      const dialog = await openPaid(['invoice_detail', 'payment_cfdi'], {
        invoice_detail: withRequest({ ...REQUEST, deadline: null }),
      })
      const line = dialog.querySelector(
        '[data-testid="detalle-facturar-estado"]',
      ).textContent
      expect(line).toContain('For Acme Reparaciones (AAA010101AAA).')
      expect(line).not.toContain('Ask for it by')
      expect(
        dialog.querySelector('[data-testid="detalle-facturar"]').textContent,
      ).toBe('Invoice this payment')
    })

    it('without the capability Boat’s offer is not shown', async () => {
      const dialog = await openPaid(['invoice_detail'], {
        invoice_detail: UNSTAMPED,
      })
      expect(
        dialog.querySelector('[data-testid="detalle-facturar"]'),
      ).toBeNull()
      expect(dialog.textContent).toContain('Fiscal invoice pending')
    })

    it('a refusal says Boat’s sentence in the sheet', async () => {
      const dialog = await openPaid(['invoice_detail', 'payment_cfdi'], {
        invoice_detail: UNSTAMPED,
        request_payment_cfdi: {
          ok: false,
          reason: 'window_closed',
          message: 'El plazo para pedir la factura de este pago terminó.',
          next: 'support',
        },
      })
      dialog.querySelector('[data-testid="detalle-facturar"]').click()
      await flush()
      expect(
        document.querySelector('[data-testid="detalle-facturar-error"]')
          .textContent,
      ).toContain('El plazo para pedir la factura de este pago terminó.')
    })

    it('without Datos fiscales the filled action opens them', async () => {
      const dialog = await openPaid(
        ['invoice_detail', 'payment_cfdi', 'billing_profile'],
        {
          invoice_detail: withRequest({ ...REQUEST, receptor: null }),
          billing_profile: {
            ok: true,
            profile: {},
            fiscal_ready: false,
            can_save: true,
            options: { regimenes: [], usos: [] },
          },
        },
      )
      expect(
        dialog.querySelector('[data-testid="detalle-facturar-estado"]')
          .textContent,
      ).toContain('To invoice this payment, fill in your tax details first.')
      expect(
        dialog.querySelector('[data-testid="detalle-facturar"]'),
      ).toBeNull()
      dialog.querySelector('[data-testid="detalle-datos-fiscales"]').click()
      const form = await find('[role="dialog"][aria-label="Tax details"]')
      expect(form).not.toBeNull()
      expect(
        document.querySelector('[data-testid="factura-detalle"]'),
      ).toBeNull()
      expect(state3.seam).not.toHaveBeenCalledWith(
        'request_payment_cfdi',
        expect.anything(),
      )
    })

    it('with no form to open, Boat’s sentence is all it says', async () => {
      const dialog = await openPaid(['invoice_detail', 'payment_cfdi'], {
        invoice_detail: withRequest({ ...REQUEST, receptor: null }),
      })
      expect(
        dialog.querySelector('[data-testid="detalle-datos-fiscales"]'),
      ).toBeNull()
      expect(
        dialog.querySelector('[data-testid="detalle-facturar"]'),
      ).toBeNull()
    })
  })
})

// Mi cuenta's saldo: the wallet at $0.00 where Boat says the site can hold saldo
// (bootstrap.wallet, capability «wallet_return»), «¿Para qué sirve?» and its
// sheet, a refused top-up in Boat's words, and the way back from the processor's
// page: «Recarga acreditada: $X» once Boat's wallet holds it, else «Tu pago está
// en proceso…», with no reload button. Without the capability every screen is as
// before.
describe('cuentaRecarga', () => {
  beforeAll(() => useStubs('cuentaRecarga'))

  function boot(overrides = {}) {
    return {
      site: { name: 'shop', status: 'Active', plan: 'pro', is_trial: 0 },
      meters: {
        billing: { is_trial: false, monthly_price_mxn: 499 },
        cfdi: { used: 10, monthly_cap: 50, remaining: 40 },
      },
      store: {
        topup_min: 50,
        topup_max: 10000,
        addons: [{ service_key: 'cfdi_timbres', service_name: 'Timbres CFDI' }],
      },
      invoices: [],
      capabilities: ['wallet_return'],
      wallet: { balance_mxn: 0, holds_saldo: true },
      payment_state: {
        status: 'ready',
        authoritative: true,
        is_trial: false,
        invoices: {},
      },
      ...overrides,
    }
  }

  // Today's Boat, or the flag off: no capability, no `wallet`, no saldo meter.
  function todays(overrides = {}) {
    const data = boot(overrides)
    delete data.wallet
    data.capabilities = []
    return data
  }

  describe('the wallet before its first movement', () => {
    it('reads $0.00 where Boat says the site can hold saldo', () => {
      expect(walletView(boot())).toMatchObject({ balance: 0, text: '$0.00' })
    })

    it('stays hidden where it cannot, or where Boat says nothing (as before)', () => {
      expect(
        walletView(boot({ wallet: { balance_mxn: 0, holds_saldo: false } })),
      ).toBeNull()
      expect(walletView(todays())).toBeNull()
      expect(walletView(boot({ wallet: { holds_saldo: 'yes' } }))).toBeNull()
    })

    it('a wallet with movements reads its meter, as before', () => {
      const data = boot()
      data.meters.saldo = { balance_mxn: 1250, status: 'healthy' }
      data.wallet = { balance_mxn: 0, holds_saldo: false }
      expect(walletView(data).text).toBe('$1,250.00')
    })
  })

  describe('«¿Para qué sirve?»', () => {
    it('says what the saldo pays and how to top it up, within Boat’s bounds', () => {
      const help = walletHelp(boot())
      expect(help.pays).toEqual([
        'The stamps you issue beyond the ones your plan and package include.',
      ])
      expect(help.topUp).toBe(
        'To add balance, tap Top up, choose an amount from $50.00 to $10,000.00 and pay on the secure payment page. You will see it here once the payment arrives.',
      )
      // Nothing about the saldo expiring: Boat's policy says nothing of it.
      expect(JSON.stringify(help)).not.toMatch(/expire|never/i)
    })

    it('names the extra stamp’s price where Boat shows it, and airtime only where it is sold', () => {
      const data = boot()
      data.store.addons[0].extra_stamp_price_mxn = 3
      data.meters.saldo = { balance_mxn: 80, recarga_spend_30d: 400 }
      expect(walletHelp(data).pays).toEqual([
        'The stamps you issue beyond the ones your plan and package include: $3.00 each, IVA included.',
        'The airtime you sell.',
      ])
    })
  })

  let app, root

  const flush = async () => {
    for (let i = 0; i < 8; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  async function until(selector) {
    for (let i = 0; i < 100; i++) {
      const found = document.querySelector(selector)
      if (found) return found
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    return null
  }

  function mount(component, props = {}, router) {
    root = document.createElement('div')
    document.body.appendChild(root)
    const events = []
    app = createApp({
      render: () =>
        h(component, { ...props, onAct: (key) => events.push(key) }),
    })
    app.config.globalProperties.__ = (...args) => window.__(...args)
    if (router) app.use(router)
    app.mount(root)
    return events
  }

  const button = (text, scope = document) =>
    [...scope.querySelectorAll('button')].find((b) =>
      b.textContent.trim().startsWith(text),
    )

  beforeEach(() => {
    for (const fn of Object.values(state4)) fn.mockReset()
    state4.read.mockImplementation(async (fn) =>
      fn === 'wallet_txns' ? [] : { ok: true, cards: [] },
    )
    window.__ = (text, values) =>
      String(text).replace(/{(\d+)}/g, (m, i) => values?.[i] ?? m)
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
    app = null
    shellBoot.value = null
  })

  function readyDoor(data = boot(), extra = {}) {
    const door = createPagos({
      read: (...args) => state4.read(...args),
      mutate: (...args) => state4.mutate(...args),
      navigate: vi.fn(),
      openSupport: () => true,
      timers: { set: () => 0, clear: () => {} },
      ...extra,
    })
    door.boot.value = data
    door.loading.value = false
    door.resolvePaymentState(data.payment_state)
    return door
  }

  describe('Facturación and Resumen show the $0 wallet', () => {
    it('Facturación: $0.00, «Recargar» and «¿Para qué sirve?», whose sheet tops up', async () => {
      const events = mount(CuentaFacturacion, { door: readyDoor() })
      await flush()
      const block = root.querySelector('[data-testid="cuenta-saldo"]')
      expect(
        block.querySelector('[data-testid="saldo-monto"]').textContent,
      ).toBe('$0.00')
      expect(button('Top up', block)).toBeDefined()
      // The ledger is read once: nothing yet.
      expect(state4.read).toHaveBeenCalledWith('wallet_txns', {
        limit: 20,
        start: 0,
      })
      expect(block.textContent).toContain('No movements yet.')
      block.querySelector('[data-testid="saldo-para-que"]').click()
      const sheet = await until('[data-testid="cuenta-saldo-ayuda"]')
      expect(sheet).not.toBeNull()
      const dialog = sheet.closest('[role="dialog"]')
      expect(dialog.getAttribute('aria-label')).toBe('What is the balance for?')
      expect(dialog.textContent).toContain('With your balance you pay for:')
      expect(dialog.textContent).toContain(
        'The stamps you issue beyond the ones your plan and package include.',
      )
      dialog.querySelector('[data-testid="saldo-ayuda-recargar"]').click()
      await flush()
      expect(events).toEqual(['topup'])
      expect(
        document.querySelector('[data-testid="cuenta-saldo-ayuda"]'),
      ).toBeNull()
    })

    it('the sheet’s «Recargar» waits while a payment request is in flight, and says why', async () => {
      const door = readyDoor()
      const events = mount(CuentaFacturacion, { door })
      await flush()
      root.querySelector('[data-testid="saldo-para-que"]').click()
      await until('[data-testid="cuenta-saldo-ayuda"]')
      door.busy.value = 'pay:INV-1'
      await flush()
      const go = document.querySelector('[data-testid="saldo-ayuda-recargar"]')
      expect(go.disabled).toBe(true)
      expect(
        document.querySelector('#cuenta-saldo-ayuda-motivo').textContent,
      ).toContain('A request is in progress.')
      expect(events).toEqual([])
    })

    it('Resumen: the wallet line reads $0.00', async () => {
      mount(CuentaResumen, { door: readyDoor(), actions: ['topup'] })
      await flush()
      const line = root.querySelector('[data-testid="cuenta-monedero"]')
      expect(line.textContent).toContain('Wallet balance')
      expect(line.textContent).toContain('$0.00')
    })

    it('without Boat’s word (flag off) neither shows a wallet, as before', async () => {
      mount(CuentaFacturacion, { door: readyDoor(todays()) })
      await flush()
      expect(root.querySelector('[data-testid="cuenta-saldo"]')).toBeNull()
      expect(state4.read).not.toHaveBeenCalledWith(
        'wallet_txns',
        expect.anything(),
      )
      app.unmount()
      root.remove()
      mount(CuentaResumen, { door: readyDoor(todays()), actions: ['topup'] })
      await flush()
      expect(root.querySelector('[data-testid="cuenta-monedero"]')).toBeNull()
    })

    it('flag off, a site with saldo: its balance and «Recargar» as before, no «¿Para qué sirve?»', async () => {
      const data = todays()
      data.meters.saldo = { balance_mxn: 320, status: 'healthy' }
      mount(CuentaFacturacion, { door: readyDoor(data) })
      await flush()
      const block = root.querySelector('[data-testid="cuenta-saldo"]')
      expect(
        block.querySelector('[data-testid="saldo-monto"]').textContent,
      ).toBe('$320.00')
      expect(button('Top up', block)).toBeDefined()
      expect(block.querySelector('[data-testid="saldo-para-que"]')).toBeNull()
      expect(block.textContent).not.toContain('What is it for?')
    })
  })

  describe('a top-up Boat refuses says Boat’s reason', () => {
    async function refused(answer) {
      const door = readyDoor()
      const navigate = vi.fn()
      const ui = createPagos({
        read: async () => ({}),
        mutate: async () => {
          if (answer instanceof Error) throw answer
          return answer
        },
        navigate,
        openSupport: () => true,
        timers: { set: () => 0, clear: () => {} },
      })
      ui.boot.value = door.boot.value
      ui.loading.value = false
      ui.resolvePaymentState(door.boot.value.payment_state)
      ui.setTopupAmount(200)
      await ui.topup({ min: 50, max: 10000 })
      expect(navigate).not.toHaveBeenCalled()
      return ui.topupError.value
    }
    const thrown = (message) =>
      Object.assign(
        new Error('doco.docoutils.miplan.topup_checkout ValidationError'),
        { exc_type: 'ValidationError', messages: [message] },
      )

    it('suspended and payment rail off: Boat’s sentence alone', async () => {
      expect(
        await refused({
          ok: false,
          reason: 'suspended',
          message:
            'Tu sitio está suspendido y por ahora no recibe recargas. En Resumen ves qué hacer para reactivarlo.',
          checkout_url: null,
        }),
      ).toBe(
        'Tu sitio está suspendido y por ahora no recibe recargas. En Resumen ves qué hacer para reactivarlo.',
      )
      expect(
        await refused({
          ok: false,
          reason: 'rail_off',
          message:
            'Por ahora no podemos recibir recargas en línea. <b>Escríbenos</b> desde Ayuda y lo resolvemos contigo.',
        }),
      ).toBe(
        'Por ahora no podemos recibir recargas en línea. Escríbenos desde Ayuda y lo resolvemos contigo.',
      )
    })

    it('the amount bounds Boat throws read as Boat wrote them', async () => {
      expect(
        await refused(thrown('El monto mínimo de recarga es $50 MXN.')),
      ).toBe('El monto mínimo de recarga es $50 MXN.')
      expect(
        await refused(thrown('El monto máximo de recarga es $10000 MXN.')),
      ).toBe('El monto máximo de recarga es $10000 MXN.')
    })

    it('a refusal holds «Continuar» until the amount changes; Boat is not asked again', async () => {
      const mutate = vi.fn(async () => ({
        ok: false,
        reason: 'rail_off',
        message: 'Por ahora no podemos recibir recargas en línea.',
      }))
      const ui = readyDoor(boot(), { mutate })
      ui.setTopupAmount(500)
      await ui.topup({ min: 50, max: 10000 })
      expect(ui.topupRefused.value).toBe(true)
      // The «Elige Continuar…» hint goes: Continuar would only repeat the refusal.
      expect(ui.topupActionReason.value).toBe('')
      await ui.topup({ min: 50, max: 10000 })
      expect(mutate).toHaveBeenCalledTimes(1)
      ui.setTopupAmount(500)
      expect(ui.topupRefused.value).toBe(true)
      ui.setTopupAmount(600)
      expect(ui.topupRefused.value).toBe(false)
      expect(ui.topupActionReason.value).toBe(
        'Choose Continue to open the secure top-up payment.',
      )
      // A state that clears by itself (the service still being prepared) does not hold it.
      mutate.mockResolvedValueOnce({
        status: 'provisioning',
        reason: 'wallet_service_not_delivered',
        message: 'Tu complemento aún se está preparando.',
        checkout_url: null,
      })
      await ui.topup({ min: 50, max: 10000 })
      expect(ui.topupRefused.value).toBe(false)
      // Opening the sheet again starts clean.
      ui.setTopupAmount(700)
      await ui.topup({ min: 50, max: 10000 })
      expect(ui.topupRefused.value).toBe(true)
      ui.closeTopup()
      expect(ui.openTopup()).toBe(true)
      expect(ui.topupRefused.value).toBe(false)
      expect(ui.topupError.value).toBe('')
    })

    it('the sheet says the reason first, as an alert, and holds «Continuar»', async () => {
      const door = readyDoor(boot(), {
        mutate: async () => ({
          ok: false,
          reason: 'suspended',
          message:
            'Tu sitio está suspendido y por ahora no recibe recargas. En Resumen ves qué hacer para reactivarlo.',
        }),
      })
      mount(RecargarSheet, { door, open: true })
      await flush()
      const go = document.querySelector('[data-testid="recarga-continuar"]')
      expect(go.getAttribute('aria-describedby')).toBe('cuenta-recarga-motivo')
      door.setTopupAmount(500)
      go.click()
      await flush()
      const said = document.querySelector('[data-testid="recarga-error"]')
      expect(said.getAttribute('role')).toBe('alert')
      expect(said.textContent.trim()).toBe(
        'Tu sitio está suspendido y por ahora no recibe recargas. En Resumen ves qué hacer para reactivarlo.',
      )
      // Above the amounts, so the narrowest phone shows it over the actions.
      const chips = document.querySelector('[aria-label="Common amounts"]')
      expect(
        said.compareDocumentPosition(chips) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy()
      expect(document.querySelector('#cuenta-recarga-motivo')).toBeNull()
      expect(go.disabled).toBe(true)
      expect(go.getAttribute('aria-describedby')).toBe('cuenta-recarga-error')
      expect(button('Check the top-up with support')).toBeDefined()
      // A new amount lets the owner ask once more.
      door.setTopupAmount(600)
      await flush()
      expect(go.disabled).toBe(false)
    })

    it('asks Boat for the way back to Mi cuenta only with wallet_return', async () => {
      for (const [data, params] of [
        [boot(), { amount: 200, panel: 'cuenta', wallet_return: 1 }],
        [todays(), { amount: 200, panel: 'cuenta' }],
      ]) {
        const mutate = vi.fn(async () => ({
          checkout_url: 'https://checkout.stripe.test/c/1',
        }))
        const navigate = vi.fn()
        const ui = readyDoor(data, { mutate, navigate })
        ui.setTopupAmount(200)
        await ui.topup({ min: 50, max: 10000 })
        expect(mutate).toHaveBeenCalledWith('topup_checkout', params)
        expect(navigate).toHaveBeenCalledWith(
          'https://checkout.stripe.test/c/1',
        )
      }
    })

    it('a raw or empty message never reaches the screen', async () => {
      for (const message of [
        'ValidationError: Stripe API key not configured',
        'Traceback (most recent call last): ...',
        '',
        undefined,
      ])
        expect(await refused({ ok: false, reason: 'rail_off', message })).toBe(
          'We could not open the top-up payment. Check the wallet movements before trying again or ask support.',
        )
    })
  })

  describe('the way back from a top-up', () => {
    it('takes only a processor reference from the address', () => {
      expect(topupReference({ recarga: 'cs_test_a1B2' })).toBe('cs_test_a1B2')
      for (const recarga of [
        undefined,
        '',
        'pi_123',
        'cs_',
        'cs_a/../b',
        'javascript:alert(1)',
        ['cs_test_1'],
        `cs_${'a'.repeat(253)}`,
      ])
        expect(topupReference({ recarga })).toBe('')
    })

    function controller(answers) {
      const pending = new Map()
      let id = 0
      const done = vi.fn()
      const credited = vi.fn()
      const reads = []
      const ui = createRecargaReturn({
        read: async (reference) => {
          reads.push(reference)
          const next = answers.length > 1 ? answers.shift() : answers[0]
          if (next instanceof Error) throw next
          return next
        },
        onCredited: credited,
        onDone: done,
        timers: {
          set: (fn, ms) => {
            id += 1
            pending.set(id, { fn, ms })
            return id
          },
          clear: (key) => pending.delete(key),
        },
      })
      const timers = () => [...pending.values()]
      const tick = async () => {
        const [key, next] = pending.entries().next().value || []
        if (!next) return null
        pending.delete(key)
        next.fn()
        await flush()
        return next
      }
      return { ui, timers, done, credited, reads, tick }
    }

    it('«Recarga acreditada» once Boat’s wallet holds it, then the page reads again', async () => {
      const c = controller([
        { ok: true, state: 'processing', notice: false },
        { ok: true, state: 'credited', amount_mxn: 500 },
      ])
      expect(c.ui.start('cs_test_1')).toBe(true)
      expect(c.ui.view.value).toEqual({
        tone: 'checking',
        text: 'Checking your top-up…',
      })
      await flush()
      expect(c.timers()[0].ms).toBe(RETURN_POLL_MS)
      await c.tick()
      expect(c.ui.view.value).toEqual({
        tone: 'credited',
        text: 'Top-up credited: $500.00',
      })
      expect(c.credited).toHaveBeenCalledTimes(1)
      expect(c.done).toHaveBeenCalledTimes(1)
      expect(c.timers()).toEqual([])
      expect(c.reads).toEqual(['cs_test_1', 'cs_test_1'])
    })

    it('still not there after a short while: «en proceso», with «te avisamos» only where Boat mails', async () => {
      for (const [notice, text] of [
        [
          true,
          'Your payment is being processed; we will let you know when it arrives.',
        ],
        [
          false,
          'Your payment is being processed; you will see it in your balance when it arrives.',
        ],
      ]) {
        const c = controller([{ ok: true, state: 'processing', notice }])
        c.ui.start('cs_test_1')
        await flush()
        while (await c.tick());
        expect(c.reads).toHaveLength(RETURN_READS)
        expect(c.ui.view.value).toEqual({ tone: 'processing', text })
        expect(c.credited).not.toHaveBeenCalled()
        expect(c.done).toHaveBeenCalledTimes(1)
      }
    })

    it('a lost answer or Boat unable to ask is no verdict: it keeps reading', async () => {
      const c = controller([
        new Error('Failed to fetch'),
        { ok: false, reason: 'unavailable', message: 'No pudimos consultar…' },
        { ok: true, state: 'credited', amount_mxn: 80 },
      ])
      c.ui.start('cs_test_1')
      await flush()
      await c.tick()
      await c.tick()
      expect(c.ui.view.value.text).toBe('Top-up credited: $80.00')
    })

    it('a reference Boat does not know for this site, an expired one or the seam off shows nothing', async () => {
      for (const answer of [
        {
          ok: false,
          reason: 'not_found',
          message: 'No encontramos esa recarga.',
        },
        { ok: true, state: 'expired' },
        { ok: false, reason: 'disabled', message: '…' },
        { ok: true },
      ]) {
        const c = controller([answer])
        c.ui.start('cs_test_1')
        await flush()
        expect(c.ui.view.value).toBeNull()
        expect(c.timers()).toEqual([])
        expect(c.done).toHaveBeenCalledTimes(1)
      }
    })

    it('stops reading when the page goes away', async () => {
      const c = controller([{ ok: true, state: 'processing' }])
      c.ui.start('cs_test_1')
      await flush()
      c.ui.dispose()
      await c.tick()
      expect(c.reads).toHaveLength(1)
      expect(c.ui.start('cs_test_2')).toBe(false)
    })
  })

  describe('the Cuenta page after a top-up', () => {
    async function page(path, data) {
      shellBoot.value = {
        user: { name: 'owner@example.test' },
        account: { cuenta: true, plan: null },
      }
      state4.call.mockResolvedValue({
        user: { name: 'owner@example.test' },
        modules: {},
        account: { cuenta: true, plan: null },
      })
      let bootstraps = 0
      state4.read.mockImplementation(async (fn) => {
        if (fn === 'bootstrap') {
          bootstraps += 1
          return bootstraps > 1
            ? {
                ...data,
                meters: {
                  ...data.meters,
                  saldo: { balance_mxn: 500, status: 'healthy' },
                },
              }
            : data
        }
        return fn === 'wallet_txns' ? [] : { ok: true, cards: [] }
      })
      const router = createRouter({
        history: createMemoryHistory(),
        routes: [
          { path: '/cuenta', component: Cuenta, meta: { app: 'cuenta' } },
        ],
      })
      await router.push(path)
      await router.isReady()
      mount({ render: () => h(Cuenta) }, {}, router)
      await flush()
      return { router, bootstraps: () => bootstraps }
    }

    it('lands on Facturación and says «Recarga acreditada»; the balance is read again and the address cleaned', async () => {
      state4.seam.mockResolvedValue({
        ok: true,
        state: 'credited',
        amount_mxn: 500,
      })
      const { router, bootstraps } = await page(
        '/cuenta?tab=facturacion&recarga=cs_test_1',
        boot(),
      )
      const status = await until('[data-testid="cuenta-recarga-estado"]')
      await flush()
      expect(state4.seam).toHaveBeenCalledWith('topup_state', {
        reference: 'cs_test_1',
      })
      expect(status.textContent.trim()).toBe('Top-up credited: $500.00')
      expect(status.getAttribute('role')).toBe('status')
      expect(bootstraps()).toBe(2)
      expect(router.currentRoute.value.query).toEqual({ tab: 'facturacion' })
      expect((await until('[data-testid="saldo-monto"]')).textContent).toBe(
        '$500.00',
      )
      // No reload button next to the word.
      expect(status.querySelector('button')).toBeNull()
    })

    it('flag off: the address is not read and nothing new shows', async () => {
      const { router } = await page(
        '/cuenta?tab=facturacion&recarga=cs_test_1',
        todays(),
      )
      expect(state4.seam).not.toHaveBeenCalledWith(
        'topup_state',
        expect.anything(),
      )
      expect(
        root.querySelector('[data-testid="cuenta-recarga-estado"]'),
      ).toBeNull()
      expect(router.currentRoute.value.query.recarga).toBe('cs_test_1')
    })

    it('a reference that is not one is dropped without a read', async () => {
      const { router } = await page(
        '/cuenta?tab=facturacion&recarga=javascript:alert(1)',
        boot(),
      )
      expect(state4.seam).not.toHaveBeenCalledWith(
        'topup_state',
        expect.anything(),
      )
      expect(router.currentRoute.value.query).toEqual({ tab: 'facturacion' })
    })
  })
})

// Mi cuenta › Resumen › «Tu suscripción» where Boat offers the cancel
// (capability «cancel»): one quiet «Cancelar suscripción» at the foot opens a
// sheet with Boat's dates and reasons, an optional note and a retention line
// that never blocks, and asks for the password again; once recorded, Resumen
// leads with «Tu suscripción termina el …» and «Reanudar». «Pedir mis datos»
// (in the sheet and in a recorded cancel) asks Resumen's export block for the
// copy, once the sheet is closed, with no detour through support; «¿Olvidaste
// tu contraseña?» sits under the password; a payment hold does not hold the
// cancel. Without the capability, or on a trial, nothing of it shows.
describe('cuentaSuscripcion', () => {
  beforeAll(() => useStubs('cuentaSuscripcion'))

  const QUOTE = {
    ok: true,
    state: 'active',
    cancel_at: '2026-11-30',
    service_until: '2026-11-30',
    paused_on: '2026-12-01',
    export_until: '2026-12-30',
    archive_on: '2026-12-31',
    ends_now: false,
    unpaid_invoice: null,
    pending: null,
    reasons: [
      { value: 'expensive', label: 'Es muy caro' },
      { value: 'missing_feature', label: 'Me falta una función' },
      { value: 'closing', label: 'Cierro o vendo el negocio' },
    ],
    message: 'Tu servicio sigue hasta el 30 de noviembre de 2026.',
  }

  const RUNNING = {
    name: 'EXP-0001',
    status: 'En proceso',
    running: true,
    ready: false,
    expired: false,
    failed: false,
  }

  let app, root

  const flush = async () => {
    for (let i = 0; i < 10; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  const find = findWhenShown

  const button = (text, scope = document) =>
    [...scope.querySelectorAll('button')].find((b) =>
      b.textContent.trim().startsWith(text),
    )

  function type(input, value) {
    input.value = value
    input.dispatchEvent(new Event('input'))
  }

  beforeEach(() => {
    state5.read.mockReset()
    state5.mutate.mockReset()
    state5.seam.mockReset()
    state5.toast.mockReset()
    state5.support.length = 0
    state5.sheetAtSupport.length = 0
    state5.sheetAtExport.length = 0
    state5.exportStatus.mockReset()
    state5.exportStatus.mockResolvedValue({ export: null, can_request: true })
    state5.requestExport.mockReset()
    state5.requestExport.mockImplementation(async () => {
      state5.exportStatus.mockResolvedValue({
        export: RUNNING,
        can_request: false,
      })
      return { export: RUNNING, already_running: false }
    })
    window.__ = (text, values) =>
      String(text).replace(/{(\d+)}/g, (m, i) => values?.[i] ?? m)
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
    app = null
  })

  function boot(capabilities, overrides = {}) {
    return {
      site: { name: 'shop', status: 'Active', plan: 'pro', is_trial: 0 },
      meters: {
        billing: {
          is_trial: false,
          monthly_price_mxn: 499,
          next_charge_date: '2026-12-04',
        },
      },
      invoices: [],
      payment_state: { status: 'ready', authoritative: true, invoices: {} },
      ...(capabilities ? { capabilities } : {}),
      ...overrides,
    }
  }

  function readyDoor(data) {
    const pagos = createPagos({
      read: (...args) => state5.read(...args),
      mutate: (...args) => state5.mutate(...args),
      navigate: vi.fn(),
      openSupport: (text) => {
        state5.sheetAtSupport.push(
          Boolean(document.querySelector('[role="dialog"]')),
        )
        return state5.support.push(text) > 0
      },
      timers: { set: () => 0, clear: () => {} },
    })
    pagos.boot.value = data
    pagos.loading.value = false
    pagos.resolvePaymentState(data.payment_state)
    return pagos
  }

  function mount(pagos) {
    root = document.createElement('div')
    document.body.appendChild(root)
    const events = []
    app = createApp({
      render: () =>
        h(CuentaResumen, {
          door: pagos,
          actions: ['activate', 'pay', 'topup', 'support', 'plans'],
          onAct: (key) => events.push(key),
        }),
    })
    app.config.globalProperties.__ = (...args) => window.__(...args)
    app.mount(root)
    return events
  }

  describe('Tu suscripción', () => {
    it('no capability, or a trial: no block and nothing asked', async () => {
      mount(readyDoor(boot()))
      await flush()
      expect(
        root.querySelector('[data-testid="cuenta-suscripcion"]'),
      ).toBeNull()
      app.unmount()
      root.remove()
      mount(
        readyDoor(
          boot(['cancel'], {
            site: { name: 'shop', status: 'Active', plan: 'pro', is_trial: 1 },
            meters: { billing: { is_trial: true, trial_days_left: 5 } },
          }),
        ),
      )
      await flush()
      expect(
        root.querySelector('[data-testid="cuenta-suscripcion"]'),
      ).toBeNull()
      expect(state5.seam).not.toHaveBeenCalled()
    })

    it('«Cancelar suscripción», a reason, the password: Boat records it and Resumen reads it', async () => {
      const recorded = boot(['cancel'], {
        cancel: {
          state: 'scheduled',
          cancel_at: '2026-11-30',
          service_until: '2026-11-30',
          export_until: '2026-12-30',
          can_resume: true,
        },
      })
      state5.read.mockImplementation(async (fn) =>
        fn === 'bootstrap' ? recorded : null,
      )
      state5.seam.mockImplementation(async (method, payload, options) => {
        if (method === 'cancel_quote') return QUOTE
        if (method === 'cancel_subscription')
          return options?.password === 'secreto'
            ? { ok: true, changed: true, state: 'scheduled' }
            : {
                ok: false,
                reason: 'wrong_password',
                message: 'That password is not right. Type it again.',
                next: 'password',
              }
        return null
      })
      const events = mount(readyDoor(boot(['cancel'])))
      const block = await find('[data-testid="cuenta-suscripcion"]')
      await flush()
      expect(block.dataset.state).toBe('active')
      expect(root.textContent).toContain('Charged')
      // At the foot of Resumen, after the meters.
      expect(root.firstElementChild.lastElementChild).toBe(block)
      button('Cancel subscription', block).click()
      const sheet = await find('[data-testid="cancelar"]')
      await flush()
      expect(state5.seam).toHaveBeenCalledWith('cancel_quote')
      const dates = sheet.querySelector('[data-testid="cancelar-fechas"]')
      expect(dates.textContent).toContain('Your service runs until')
      expect(dates.textContent).toContain('30 de noviembre')
      expect(dates.textContent).toContain('30 de diciembre')
      expect(dates.textContent).toContain('31 de diciembre')
      expect(sheet.textContent).toContain(
        'Before you go, download a copy of your data',
      )
      expect(sheet.textContent).not.toContain('support')
      const confirm = document.querySelector(
        '[data-testid="cancelar-confirmar"]',
      )
      expect(confirm.disabled).toBe(true)
      expect(confirm.dataset.theme).toBe('red')
      expect(sheet.textContent).toContain(
        'Choose a reason and type your password to confirm.',
      )
      // A retention line answers the reason and never blocks.
      button('Me falta una función', sheet).click()
      await flush()
      expect(
        sheet.querySelector('[data-testid="cancelar-retener"]').textContent,
      ).toContain('Tell us in the note what you are missing')
      type(sheet.querySelector('[data-testid="cancelar-nota"]'), 'Facturación')
      type(sheet.querySelector('[data-testid="cancelar-password"]'), 'mal')
      await flush()
      expect(confirm.disabled).toBe(false)
      confirm.click()
      await flush()
      expect(
        sheet.querySelector('[data-testid="cancelar-error"]').textContent,
      ).toContain('That password is not right.')
      type(sheet.querySelector('[data-testid="cancelar-password"]'), 'secreto')
      await flush()
      document.querySelector('[data-testid="cancelar-confirmar"]').click()
      await flush()
      expect(state5.seam).toHaveBeenLastCalledWith(
        'cancel_subscription',
        { reason: 'missing_feature', note: 'Facturación' },
        { password: 'secreto' },
      )
      expect(state5.toast).toHaveBeenCalledWith('Your cancellation is recorded')
      expect(state5.read).toHaveBeenCalledWith('bootstrap', {
        require_fresh: 1,
      })
      await flush()
      const now = root.querySelector('[data-testid="cuenta-suscripcion"]')
      expect(now.dataset.state).toBe('scheduled')
      expect(now.textContent).toContain('Your subscription ends on')
      expect(now.textContent).toContain('30 de noviembre')
      expect(events).toEqual([])
    })

    it('a recorded cancel leads Resumen with its date and «Reanudar»', async () => {
      const data = boot(['cancel'], {
        cancel: {
          state: 'scheduled',
          cancel_at: '2026-11-30',
          service_until: '2026-11-30',
          export_until: '2026-12-30',
          can_resume: true,
        },
      })
      state5.seam.mockResolvedValue({
        ok: true,
        changed: true,
        state: 'active',
        message:
          'Listo: tu suscripción sigue activa. Tu próxima factura llega en la fecha de siempre.',
      })
      state5.read.mockResolvedValue(boot(['cancel']))
      mount(readyDoor(data))
      const block = await find('[data-testid="cuenta-suscripcion"]')
      await flush()
      // Right after the plan header, before the meters; no next charge named.
      const sections = [...root.firstElementChild.children]
      expect(sections.indexOf(block)).toBe(1)
      expect(sections[0].textContent).not.toContain('Charged')
      expect(block.textContent).toContain('Your subscription ends on')
      expect(block.textContent).toContain(
        'You can ask for a copy of your data until',
      )
      button('Ask for my data', block).click()
      await flush()
      expect(state5.requestExport).toHaveBeenCalledTimes(1)
      expect(state5.support).toEqual([])
      expect(
        root.querySelector('[data-testid="cuenta-datos"]').dataset.state,
      ).toBe('running')
      block.querySelector('[data-testid="suscripcion-reanudar"]').click()
      await flush()
      expect(state5.seam).toHaveBeenCalledWith('resume_subscription')
      expect(state5.toast).toHaveBeenCalledWith(
        'Listo: tu suscripción sigue activa. Tu próxima factura llega en la fecha de siempre.',
      )
      expect(state5.read).toHaveBeenCalledWith('bootstrap', {
        require_fresh: 1,
      })
    })

    it('«Pedir mis datos» closes the sheet, then Resumen’s export block asks for the copy', async () => {
      state5.seam.mockResolvedValue(QUOTE)
      mount(readyDoor(boot(['cancel'])))
      const block = await find('[data-testid="cuenta-suscripcion"]')
      await flush()
      button('Cancel subscription', block).click()
      const sheet = await find('[data-testid="cancelar"]')
      await flush()
      sheet.querySelector('[data-testid="cancelar-datos"]').click()
      await flush()
      expect(state5.requestExport).toHaveBeenCalledTimes(1)
      // Asked once the sheet is gone; support is never the way to the copy.
      expect(state5.sheetAtExport).toEqual([false])
      expect(state5.support).toEqual([])
      expect(document.querySelector('[data-testid="cancelar"]')).toBeNull()
      const exportBlock = root.querySelector('[data-testid="cuenta-datos"]')
      expect(exportBlock.dataset.state).toBe('running')
      expect(exportBlock.textContent).toContain('Preparing…')
    })

    it('«Pedir mis datos» sits above the reasons; the reason and the note wait for the way back, the password never', async () => {
      state5.seam.mockResolvedValue(QUOTE)
      mount(readyDoor(boot(['cancel'])))
      const block = await find('[data-testid="cuenta-suscripcion"]')
      await flush()
      button('Cancel subscription', block).click()
      let sheet = await find('[data-testid="cancelar"]')
      await flush()
      // Under Boat's dates, before anything is typed.
      const ask = sheet.querySelector('[data-testid="cancelar-datos"]')
      const reasons = sheet.querySelector('[data-testid="cancelar-motivos"]')
      expect(
        ask.compareDocumentPosition(reasons) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy()
      button('Es muy caro', sheet).click()
      type(sheet.querySelector('[data-testid="cancelar-nota"]'), 'Por ahora')
      type(sheet.querySelector('[data-testid="cancelar-password"]'), 'secreto')
      await flush()
      sheet.querySelector('[data-testid="cancelar-datos"]').click()
      await flush()
      expect(document.querySelector('[data-testid="cancelar"]')).toBeNull()
      expect(state5.requestExport).toHaveBeenCalledTimes(1)

      // Back to the cancel: what was chosen and written is still there.
      button('Cancel subscription', block).click()
      sheet = await find('[data-testid="cancelar"]')
      await flush()
      expect(button('Es muy caro', sheet).getAttribute('aria-pressed')).toBe(
        'true',
      )
      expect(sheet.querySelector('[data-testid="cancelar-nota"]').value).toBe(
        'Por ahora',
      )
      expect(
        sheet.querySelector('[data-testid="cancelar-password"]').value,
      ).toBe('')

      // «Seguir con mi suscripción» lets it go: the next cancel starts over.
      button('Keep my subscription').click()
      await flush()
      expect(document.querySelector('[data-testid="cancelar"]')).toBeNull()
      button('Cancel subscription', block).click()
      sheet = await find('[data-testid="cancelar"]')
      await flush()
      expect(button('Es muy caro', sheet).getAttribute('aria-pressed')).toBe(
        'false',
      )
      expect(sheet.querySelector('[data-testid="cancelar-nota"]').value).toBe(
        '',
      )
    })

    it('«Pedir mis datos» with a copy ready shows it and asks for nothing', async () => {
      state5.seam.mockResolvedValue(QUOTE)
      state5.exportStatus.mockResolvedValue({
        export: {
          name: 'EXP-0002',
          status: 'Lista',
          running: false,
          ready: true,
          size_label: '2.4 MB',
          expires_label: '18 de noviembre de 2026, 14:30',
        },
        can_request: true,
      })
      mount(readyDoor(boot(['cancel'])))
      const block = await find('[data-testid="cuenta-suscripcion"]')
      await flush()
      button('Cancel subscription', block).click()
      const sheet = await find('[data-testid="cancelar"]')
      await flush()
      sheet.querySelector('[data-testid="cancelar-datos"]').click()
      await flush()
      expect(state5.requestExport).not.toHaveBeenCalled()
      const exportBlock = root.querySelector('[data-testid="cuenta-datos"]')
      expect(exportBlock.dataset.state).toBe('ready')
      expect(exportBlock.textContent).toContain('Download (zip)')
    })

    it('Boat keeps the data after the archive: the sheet says until when', async () => {
      state5.seam.mockResolvedValue({ ...QUOTE, delete_after: '2027-12-31' })
      mount(readyDoor(boot(['cancel'])))
      const block = await find('[data-testid="cuenta-suscripcion"]')
      await flush()
      button('Cancel subscription', block).click()
      const dates = await find('[data-testid="cancelar-fechas"]')
      await flush()
      expect(dates.textContent).toContain('We archive your system on')
      expect(dates.textContent).toContain('We keep your information until')
      expect(dates.textContent).toContain('31 de diciembre de 2027')
    })

    it('«¿Olvidaste tu contraseña?» mails a link; locked out, the field stays with it', async () => {
      state5.seam.mockImplementation(async (method) =>
        method === 'cancel_quote'
          ? QUOTE
          : {
              ok: false,
              reason: 'password_locked',
              message:
                'Too many wrong passwords. Wait 15 minutes and try again, or ask for a link to set a new password.',
              next: 'reset_password',
            },
      )
      state5.mutate.mockResolvedValue({
        ok: true,
        message:
          'We sent you an email with a link to set a new password. Set it there, then come back and confirm here.',
      })
      mount(readyDoor(boot(['cancel'])))
      const block = await find('[data-testid="cuenta-suscripcion"]')
      await flush()
      button('Cancel subscription', block).click()
      const sheet = await find('[data-testid="cancelar"]')
      await flush()
      const forgot = sheet.querySelector('[data-testid="olvido-contrasena"]')
      expect(forgot.textContent).toContain('Forgot your password?')
      button('Me falta una función', sheet).click()
      type(sheet.querySelector('[data-testid="cancelar-password"]'), 'mal')
      await flush()
      document.querySelector('[data-testid="cancelar-confirmar"]').click()
      await flush()
      expect(
        sheet.querySelector('[data-testid="cancelar-error"]').textContent,
      ).toContain('ask for a link to set a new password')
      expect(
        sheet.querySelector('[data-testid="cancelar-password"]').value,
      ).toBe('')
      button('Forgot your password?', forgot).click()
      await flush()
      expect(state5.mutate).toHaveBeenCalledWith('password_reset')
      expect(
        forgot.querySelector('[data-testid="olvido-respuesta"]').textContent,
      ).toContain('We sent you an email with a link to set a new password.')
      expect(button('Forgot your password?', forgot)).toBeUndefined()
    })

    it('a link that cannot go out says why and offers support, after the sheet closes', async () => {
      state5.seam.mockResolvedValue(QUOTE)
      state5.mutate.mockResolvedValue({
        ok: false,
        reason: 'reset_unavailable',
        message: 'We could not send you the link. Ask support for help.',
        next: 'support',
      })
      const events = mount(readyDoor(boot(['cancel'])))
      const block = await find('[data-testid="cuenta-suscripcion"]')
      await flush()
      button('Cancel subscription', block).click()
      const sheet = await find('[data-testid="cancelar"]')
      await flush()
      const forgot = sheet.querySelector('[data-testid="olvido-contrasena"]')
      button('Forgot your password?', forgot).click()
      await flush()
      expect(forgot.textContent).toContain('We could not send you the link.')
      button('Ask support for help', forgot).click()
      await flush()
      expect(document.querySelector('[data-testid="cancelar"]')).toBeNull()
      expect(events).toEqual(['support'])
    })

    it('a payment hold does not hold the cancel: Boat’s quote answers for itself', async () => {
      state5.seam.mockResolvedValue(QUOTE)
      const pagos = readyDoor(
        boot(['cancel'], {
          payment_state: {
            status: 'blocked',
            reason: 'invalid_payment_state',
            authoritative: true,
            invoices: {},
          },
        }),
      )
      expect(pagos.paymentHold.value).toBe(true)
      mount(pagos)
      const block = await find('[data-testid="cuenta-suscripcion"]')
      await flush()
      const cancel = block.querySelector('[data-testid="suscripcion-cancelar"]')
      expect(cancel.disabled).toBe(false)
      cancel.click()
      await find('[data-testid="cancelar"]')
      await flush()
      expect(state5.seam).toHaveBeenCalledWith('cancel_quote')
      // A request in flight still waits, with the sentence beside it.
      app.unmount()
      root.remove()
      const busy = readyDoor(boot(['cancel']))
      busy.busy.value = 'pay:INV-1'
      mount(busy)
      const again = await find('[data-testid="cuenta-suscripcion"]')
      await flush()
      expect(
        again.querySelector('[data-testid="suscripcion-cancelar"]').disabled,
      ).toBe(true)
      expect(again.textContent).toContain('A request is in progress.')
    })

    it('Boat refusing the quote says why in the sheet and offers no cancel', async () => {
      state5.seam.mockResolvedValueOnce({
        ok: false,
        reason: 'invoice_run',
        message:
          'Estamos generando las facturas del mes. Intenta de nuevo en un rato.',
        next: null,
      })
      mount(readyDoor(boot(['cancel'])))
      const block = await find('[data-testid="cuenta-suscripcion"]')
      await flush()
      button('Cancel subscription', block).click()
      const refused = await find('[data-testid="cancelar-negado"]')
      await flush()
      expect(refused.textContent).toContain(
        'Estamos generando las facturas del mes.',
      )
      expect(
        document.querySelector('[data-testid="cancelar-confirmar"]'),
      ).toBeNull()
      expect(button('Keep my subscription')).toBeDefined()
    })
  })
})
