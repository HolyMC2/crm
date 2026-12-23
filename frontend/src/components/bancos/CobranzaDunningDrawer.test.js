import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import CobranzaDunningDrawer from '@/components/bancos/CobranzaDunningDrawer.vue'

const mocks = vi.hoisted(() => ({
  call: vi.fn(),
}))

vi.mock('frappe-ui', () => ({
  call: (...args) => mocks.call(...args),
}))

function buildTercero(overrides = {}) {
  return {
    party: 'CUST-A',
    party_name: 'Ferretería Norte',
    party_type: 'Customer',
    currency: 'COP',
    email: 'pagos@norte.example',
    mobile: '+57 300 123 4567',
    total_overdue: 2500,
    invoice_count: 2,
    max_days_overdue: 35,
    nivel: 'nivel_3',
    nivel_label: 'Aviso formal (30d)',
    nivel_short: 'Formal 30d',
    last_reminder: {
      at: '2026-06-25 10:00:00',
      canal: 'whatsapp',
      nivel: 'nivel_2',
      nivel_label: 'Recordatorio firme (15d)',
    },
    facturas: [
      {
        name: 'SINV-101',
        doctype: 'Sales Invoice',
        due_date: '2026-05-27',
        days_overdue: 35,
        outstanding_amount: 1000,
        currency: 'COP',
      },
      {
        name: 'SINV-102',
        doctype: 'Sales Invoice',
        due_date: '2026-06-15',
        days_overdue: 16,
        outstanding_amount: 1500,
        currency: 'COP',
      },
    ],
    ...overrides,
  }
}

async function flush() {
  for (let i = 0; i < 4; i += 1) {
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}

describe('CobranzaDunningDrawer.vue', () => {
  let app
  let host

  beforeEach(() => {
    mocks.call.mockReset()
    window.sysdefaults = { currency: 'COP' }
    window.country_code = 'CO'
    host = document.createElement('div')
    document.body.appendChild(host)
  })

  afterEach(() => {
    app?.unmount()
    host?.remove()
    document.body.innerHTML = ''
  })

  async function mountDrawer(props = {}, listeners = {}) {
    app = createApp({
      render: () =>
        h(CobranzaDunningDrawer, {
          open: true,
          company: 'Grupo Demo',
          tipo: 'cxc',
          tercero: buildTercero(),
          modosPago: [{ name: 'Transferencia', type: 'Bank' }],
          canCreatePayment: true,
          ...props,
          ...listeners,
        }),
    })
    app.config.globalProperties.__ = globalThis.__
    app.use(
      createRouter({
        history: createMemoryHistory(),
        routes: [{ path: '/:rest(.*)*', component: { render: () => null } }],
      }),
    )
    app.mount(host)
    await flush()
  }

  it('loads reminder preview, supports channel switch and logs reminder attempt without auto-sending', async () => {
    const onReminderLogged = vi.fn()
    mocks.call.mockImplementation(async (endpoint, params) => {
      if (
        endpoint ===
        'doco.workspaces.cobranza_dunning.preparar_recordatorio_cobro'
      ) {
        return {
          invoice_name: params.invoice_name,
          canal: params.canal,
          nivel: 'nivel_3',
          nivel_label: 'Aviso formal (30d)',
          asunto: 'Aviso formal de cobranza · Factura SINV-101',
          mensaje: `Hola Ferretería Norte, saldo pendiente en ${params.invoice_name}.`,
          deep_link:
            params.canal === 'email'
              ? 'mailto:pagos%40norte.example?subject=Aviso'
              : 'https://wa.me/573001234567?text=Hola',
          nunca_solo: true,
          enviado_automaticamente: false,
          intento_registrado: Boolean(params.registrar_intento),
          last_reminder: params.registrar_intento
            ? {
                at: '2026-07-01 12:00:00',
                canal: params.canal,
                nivel: 'nivel_3',
                nivel_label: 'Aviso formal (30d)',
              }
            : null,
        }
      }
      return {}
    })

    await mountDrawer({}, { onReminderLogged })

    expect(
      document.querySelector('[data-testid="drawer-nivel-badge"]').textContent,
    ).toContain('Aviso formal (30d)')
    expect(
      document.querySelector('[data-testid="drawer-reminder-history"]')
        .textContent,
    ).toContain('WhatsApp')
    expect(
      document
        .querySelector('[data-testid="drawer-open-link"]')
        .getAttribute('href'),
    ).toContain('https://wa.me/573001234567')

    document.querySelector('[data-testid="drawer-canal-email"]').click()
    await flush()

    expect(
      document
        .querySelector('[data-testid="drawer-open-link"]')
        .getAttribute('href'),
    ).toContain('mailto:pagos%40norte.example')

    document.querySelector('[data-testid="drawer-log-reminder-btn"]').click()
    await flush()

    expect(mocks.call).toHaveBeenLastCalledWith(
      'doco.workspaces.cobranza_dunning.preparar_recordatorio_cobro',
      expect.objectContaining({
        invoice_name: 'SINV-101',
        canal: 'email',
        registrar_intento: 1,
      }),
    )
    expect(onReminderLogged).toHaveBeenCalledTimes(1)
    expect(
      document.querySelector('[data-testid="drawer-reminder-saved"]')
        .textContent,
    ).toContain('Saved in its history')
  })

  it('calculates live FIFO split and creates a draft Payment Entry without submitting', async () => {
    const onPaymentCreated = vi.fn()
    mocks.call.mockImplementation(async (endpoint, params) => {
      if (
        endpoint ===
        'doco.workspaces.cobranza_dunning.preparar_recordatorio_cobro'
      ) {
        return {
          invoice_name: 'SINV-101',
          canal: 'whatsapp',
          nivel_label: 'Aviso formal (30d)',
          mensaje: 'Recordatorio',
          deep_link: 'https://wa.me/573001234567?text=Recordatorio',
        }
      }
      if (
        endpoint ===
        'doco.workspaces.cobranza_dunning.aplicar_cobro_parcial_borrador'
      ) {
        return {
          payment_entry: 'ACC-PAY-DRAFT-009',
          docstatus: 0,
          estado: 'Borrador',
          nunca_solo: true,
          paid_amount: params.paid_amount,
          allocated_amount: 1400,
          unallocated_amount: 0,
          allocations: [
            { reference_name: 'SINV-101', allocated_amount: 1000 },
            { reference_name: 'SINV-102', allocated_amount: 400 },
          ],
        }
      }
      return {}
    })

    await mountDrawer({}, { onPaymentCreated })

    document
      .querySelector('[data-testid="drawer-tabs"] button:nth-of-type(2)')
      .click()
    await nextTick()

    const paidInput = document.querySelector(
      '[data-testid="drawer-paid-amount"]',
    )
    paidInput.value = '1400'
    paidInput.dispatchEvent(new Event('input'))
    await nextTick()

    expect(
      document.querySelector('[data-testid="drawer-fifo-alloc-SINV-101"]')
        .textContent,
    ).toMatch(/1[.,]000/)
    expect(
      document.querySelector('[data-testid="drawer-fifo-alloc-SINV-102"]')
        .textContent,
    ).toContain('400')

    document.querySelector('[data-testid="drawer-create-payment-btn"]').click()
    await flush()

    expect(mocks.call).toHaveBeenCalledWith(
      'doco.workspaces.cobranza_dunning.aplicar_cobro_parcial_borrador',
      expect.objectContaining({
        party_type: 'Customer',
        party: 'CUST-A',
        paid_amount: 1400,
        currency: 'COP',
        allocations: null,
        company: 'Grupo Demo',
      }),
    )
    expect(onPaymentCreated).toHaveBeenCalledTimes(1)
    expect(
      document.querySelector('[data-testid="drawer-payment-success"]')
        .textContent,
    ).toContain('ACC-PAY-DRAFT-009')
    // the draft is made once: what is left is to review it
    expect(
      document.querySelector('[data-testid="drawer-create-payment-btn"]'),
    ).toBeNull()
  })

  it('blocks manual over-allocation with a clear warning', async () => {
    mocks.call.mockResolvedValue({
      invoice_name: 'SINV-101',
      canal: 'whatsapp',
      nivel_label: 'Aviso formal (30d)',
      mensaje: 'Recordatorio',
      deep_link: 'https://wa.me/',
    })

    await mountDrawer()

    document
      .querySelector('[data-testid="drawer-tabs"] button:nth-of-type(2)')
      .click()
    await nextTick()

    const paidInput = document.querySelector(
      '[data-testid="drawer-paid-amount"]',
    )
    paidInput.value = '500'
    paidInput.dispatchEvent(new Event('input'))
    await nextTick()

    document.querySelector('[data-testid="drawer-mode-manual"]').click()
    await nextTick()

    const inv1Input = document.querySelector(
      '[data-testid="drawer-manual-input-SINV-101"]',
    )
    inv1Input.value = '800'
    inv1Input.dispatchEvent(new Event('input'))
    await nextTick()

    expect(
      document.querySelector('[data-testid="drawer-payment-warning"]')
        .textContent,
    ).toContain('You split more than the amount.')
    expect(
      document.querySelector('[data-testid="drawer-create-payment-btn"]')
        .disabled,
    ).toBe(true)
  })
})
