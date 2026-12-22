import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import PolizasCierre from '@/pages/PolizasCierre.vue'

const apiMock = vi.hoisted(() => ({ call: vi.fn() }))

vi.mock('frappe-ui', () => ({
  call: (...args) => apiMock.call(...args),
}))

// Keep BottomSheet inline inside the mounted root so happy-dom tests can query
// fields and buttons directly without Teleport portal indirection.
vi.mock('@/components/ui', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    BottomSheet: {
      name: 'BottomSheet',
      props: ['open', 'title', 'subtitle', 'dismissible'],
      emits: ['update:open'],
      setup(props, { slots }) {
        return () =>
          props.open
            ? h('div', { 'data-ui-sheet': '', role: 'dialog' }, [
                props.title ? h('h2', props.title) : null,
                slots.default?.(),
                slots.actions
                  ? h('div', { 'data-ui-sheet-actions': '' }, slots.actions())
                  : null,
              ])
            : null
      },
    },
  }
})

const SAMPLE_POLIZAS = {
  company: 'Demo Co',
  currency: 'USD',
  acc_frozen_upto: '2026-03-31',
  can_create: true,
  can_submit: true,
  can_lock: true,
  voucher_types: ['Journal Entry', 'Opening Entry', 'Depreciation Entry'],
  default_cost_center: 'Main - DC',
  accounts: [
    {
      name: '1110 - Bank - DC',
      label: 'Bank',
      account_number: '1110',
      root_type: 'Asset',
      is_pl: false,
    },
    {
      name: '5110 - Rent - DC',
      label: 'Rent',
      account_number: '5110',
      root_type: 'Expense',
      is_pl: true,
    },
    {
      name: '2110 - Payable - DC',
      label: 'Payable',
      account_number: '2110',
      root_type: 'Liability',
      is_pl: false,
    },
  ],
  polizas: [
    {
      name: 'ACC-JV-2026-0001',
      posting_date: '2026-04-15',
      voucher_type: 'Journal Entry',
      user_remark: 'Renta abril',
      total_debit: 1500,
      total_credit: 1500,
      docstatus: 1,
      status: 'Contabilizada',
      status_key: 'submitted',
      is_reversal: false,
      reversal_of: null,
      reversed_by: null,
      reversible: true,
      line_count: 2,
      accounts: [
        {
          account: '5110 - Rent - DC',
          debit: 1500,
          credit: 0,
          cost_center: 'Main - DC',
        },
        {
          account: '1110 - Bank - DC',
          debit: 0,
          credit: 1500,
          cost_center: '',
        },
      ],
    },
    {
      name: 'ACC-JV-2026-0002',
      posting_date: '2026-04-16',
      voucher_type: 'Journal Entry',
      user_remark: 'Ajuste en borrador',
      total_debit: 300,
      total_credit: 300,
      docstatus: 0,
      status: 'Borrador',
      status_key: 'draft',
      is_reversal: false,
      reversal_of: null,
      reversed_by: null,
      reversible: false,
      line_count: 2,
      accounts: [],
    },
  ],
  total: 2,
}

const SAMPLE_CIERRE = {
  company: 'Demo Co',
  currency: 'USD',
  period: { year: 2026, month: 4, start: '2026-04-01', end: '2026-04-30' },
  semaforo: 'amarillo',
  ready: true,
  progress: { ok: 3, total: 4, pct: 75 },
  checks: [
    {
      key: 'bancos_sin_conciliar',
      label: 'Movimientos bancarios sin conciliar',
      estado: 'warn',
      count: 2,
      detail: '2 movimiento(s) bancario(s) con saldo pendiente de conciliar.',
      route: '/bancos',
    },
    {
      key: 'documentos_borrador',
      label: 'Documentos en borrador en el período',
      estado: 'ok',
      count: 0,
      detail: 'No hay pólizas, facturas ni pagos en borrador.',
      route: '/bancos/polizas',
    },
    {
      key: 'por_explicar',
      label: 'Movimientos sin clasificar («Por explicar»)',
      estado: 'ok',
      count: 0,
      detail: 'Sin movimientos bancarios por explicar en el período.',
      route: '/bancos/por-explicar',
    },
    {
      key: 'balanza_cuadrada',
      label: 'Balanza de comprobación (cargos = abonos)',
      estado: 'ok',
      count: 0,
      detail: 'Cuadra al centavo en el libro mayor del período.',
      route: '/bancos/balanza',
    },
    {
      key: 'bloqueo_periodo',
      label: 'Bloqueo contable del período',
      estado: 'warn',
      count: 1,
      detail: 'Abierto (último bloqueo: 2026-03-31).',
      route: null,
    },
  ],
  trial_balance: { debit: 5000, credit: 5000, difference: 0, balanced: true },
  freeze: {
    acc_frozen_upto: '2026-03-31',
    is_locked: false,
    period_closing_voucher: null,
  },
  can_lock: true,
  sat_installed: false,
  sat_cierre: null,
  sat_error: null,
}

let mountedApp = null
let hostEl = null

async function mountAt(path) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/bancos', name: 'Bancos', component: { render: () => null } },
      { path: '/bancos/polizas', name: 'Polizas', component: PolizasCierre },
      {
        path: '/bancos/cierre',
        name: 'CierrePeriodo',
        component: PolizasCierre,
      },
      {
        path: '/bancos/balanza',
        name: 'Balanza',
        component: { render: () => null },
      },
      {
        path: '/bancos/por-explicar',
        name: 'PorExplicar',
        component: { render: () => null },
      },
    ],
  })
  await router.push(path)
  await router.isReady()

  hostEl = document.createElement('div')
  document.body.appendChild(hostEl)
  mountedApp = createApp({ render: () => h(PolizasCierre) })
  mountedApp.use(router)
  mountedApp.mount(hostEl)
  await nextTick()
  return { el: hostEl, router }
}

async function setControlValue(el, selector, value) {
  const control = el.querySelector(selector)
  expect(control, `missing control ${selector}`).toBeTruthy()
  control.value = value
  control.dispatchEvent(
    new Event(control.tagName === 'SELECT' ? 'change' : 'input', {
      bubbles: true,
    }),
  )
  await nextTick()
}

describe('PolizasCierre.vue', () => {
  beforeEach(() => {
    apiMock.call.mockReset()
  })

  afterEach(() => {
    mountedApp?.unmount()
    mountedApp = null
    hostEl?.remove()
    hostEl = null
  })

  it('lists recent journal entries and shows Revertir only on submitted reversible entries', async () => {
    apiMock.call.mockResolvedValueOnce(SAMPLE_POLIZAS)
    const { el } = await mountAt('/bancos/polizas')

    await vi.waitFor(() => {
      expect(el.querySelector('[data-polizas-list]')).toBeTruthy()
    })

    expect(apiMock.call).toHaveBeenCalledWith(
      'doco.workspaces.polizas_cierre.listar_polizas',
      {},
    )
    expect(
      el.querySelector('[data-poliza-row="ACC-JV-2026-0001"]'),
    ).toBeTruthy()
    expect(
      el.querySelector('[data-poliza-revert="ACC-JV-2026-0001"]'),
    ).toBeTruthy()
    expect(
      el.querySelector('[data-poliza-row="ACC-JV-2026-0002"]'),
    ).toBeTruthy()
    expect(
      el.querySelector('[data-poliza-revert="ACC-JV-2026-0002"]'),
    ).toBeNull()
  })

  it('disables submit until Cargo and Abono balance to $0.00 and submits balanced multi-line JE', async () => {
    apiMock.call
      .mockResolvedValueOnce(SAMPLE_POLIZAS)
      .mockResolvedValueOnce({
        name: 'ACC-JV-2026-0099',
        docstatus: 1,
        total_debit: 150,
        total_credit: 150,
      })
      .mockResolvedValueOnce(SAMPLE_POLIZAS)

    const { el } = await mountAt('/bancos/polizas')
    await vi.waitFor(() => {
      expect(el.querySelector('[data-polizas-new]')).toBeTruthy()
    })

    el.querySelector('[data-polizas-new]').click()
    await nextTick()

    const submitBtn = () => el.querySelector('[data-poliza-submit]')
    expect(submitBtn().disabled).toBe(true)

    // Line 0: Rent Debit 150.00
    await setControlValue(
      el,
      'select[data-line-account="0"]',
      '5110 - Rent - DC',
    )
    await setControlValue(el, 'input[data-line-debit="0"]', '150.00')

    // Line 1: Bank Credit 100.00 -> still unbalanced by 50.00
    await setControlValue(
      el,
      'select[data-line-account="1"]',
      '1110 - Bank - DC',
    )
    await setControlValue(el, 'input[data-line-credit="1"]', '100.00')

    expect(
      el.querySelector('[data-composer-balance-text]').textContent,
    ).toContain('Falta cuadrar')
    expect(submitBtn().disabled).toBe(true)

    // Add 3rd line: Payable Credit 50.00 -> balanced to $0.00!
    el.querySelector('[data-composer-add-line]').click()
    await nextTick()
    await setControlValue(
      el,
      'select[data-line-account="2"]',
      '2110 - Payable - DC',
    )
    await setControlValue(el, 'input[data-line-credit="2"]', '50.00')

    expect(
      el.querySelector('[data-composer-balance-text]').textContent,
    ).toContain('Cuadra al centavo')
    expect(submitBtn().disabled).toBe(false)

    submitBtn().click()
    await vi.waitFor(() => {
      expect(apiMock.call).toHaveBeenCalledWith(
        'doco.workspaces.polizas_cierre.crear_poliza',
        expect.objectContaining({
          company: 'Demo Co',
          voucher_type: 'Journal Entry',
          submit: 1,
          request_id: expect.stringMatching(/^je-/),
        }),
      )
    })

    const createCall = apiMock.call.mock.calls.find(
      ([method]) => method === 'doco.workspaces.polizas_cierre.crear_poliza',
    )
    const sentAccounts = JSON.parse(createCall[1].accounts)
    expect(sentAccounts).toHaveLength(3)
    expect(sentAccounts[0]).toMatchObject({
      account: '5110 - Rent - DC',
      debit: 150,
      credit: 0,
    })
    expect(sentAccounts[2]).toMatchObject({
      account: '2110 - Payable - DC',
      debit: 0,
      credit: 50,
    })
  })

  it('reverses a submitted journal entry via 1-tap Revertir confirmation sheet', async () => {
    apiMock.call
      .mockResolvedValueOnce(SAMPLE_POLIZAS)
      .mockResolvedValueOnce({
        name: 'ACC-JV-2026-0100',
        original: 'ACC-JV-2026-0001',
        docstatus: 1,
      })
      .mockResolvedValueOnce(SAMPLE_POLIZAS)

    const { el } = await mountAt('/bancos/polizas')
    await vi.waitFor(() => {
      expect(
        el.querySelector('[data-poliza-revert="ACC-JV-2026-0001"]'),
      ).toBeTruthy()
    })

    el.querySelector('[data-poliza-revert="ACC-JV-2026-0001"]').click()
    await nextTick()
    expect(el.querySelector('[data-revert-sheet]')).toBeTruthy()

    el.querySelector('[data-revert-confirm]').click()
    await vi.waitFor(() => {
      expect(apiMock.call).toHaveBeenCalledWith(
        'doco.workspaces.polizas_cierre.revertir_poliza',
        expect.objectContaining({
          company: 'Demo Co',
          name: 'ACC-JV-2026-0001',
          request_id: expect.stringMatching(/^rev-/),
        }),
      )
    })

    await vi.waitFor(() => {
      expect(el.querySelector('[data-polizas-banner]')?.textContent).toContain(
        'ACC-JV-2026-0100',
      )
    })
  })

  it('renders country-neutral Cierre checklist without SAT section when emc is absent, and locks period on 1-tap confirm', async () => {
    apiMock.call
      .mockResolvedValueOnce(SAMPLE_CIERRE)
      .mockResolvedValueOnce({
        company: 'Demo Co',
        acc_frozen_upto: '2026-04-30',
        previous_upto: '2026-03-31',
        locked_by: 'contador@example.com',
      })
      .mockResolvedValueOnce({
        ...SAMPLE_CIERRE,
        freeze: {
          acc_frozen_upto: '2026-04-30',
          is_locked: true,
          period_closing_voucher: null,
        },
      })

    const { el } = await mountAt('/bancos/cierre')
    await vi.waitFor(() => {
      expect(el.querySelector('[data-cierre-checklist]')).toBeTruthy()
    })

    expect(
      el.querySelector('[data-cierre-check="bancos_sin_conciliar"]'),
    ).toBeTruthy()
    expect(
      el.querySelector('[data-cierre-check="balanza_cuadrada"]'),
    ).toBeTruthy()
    // Country-neutral: no SAT section when sat_installed is false
    expect(el.querySelector('[data-cierre-sat]')).toBeNull()

    el.querySelector('[data-cierre-lock-open]').click()
    await nextTick()
    expect(el.querySelector('[data-lock-sheet]')).toBeTruthy()

    el.querySelector('[data-lock-confirm]').click()
    await vi.waitFor(() => {
      expect(apiMock.call).toHaveBeenCalledWith(
        'doco.workspaces.polizas_cierre.bloquear_periodo',
        expect.objectContaining({
          company: 'Demo Co',
          upto_date: '2026-04-30',
          request_id: expect.stringMatching(/^lock-/),
        }),
      )
    })

    await vi.waitFor(() => {
      expect(
        el.querySelector('[data-cierre-lock-chip]')?.textContent,
      ).toContain('Bloqueado hasta 2026-04-30')
    })
  })

  it('automatically displays nested SAT fiscal checks when erpnext_mexico_compliance is installed', async () => {
    apiMock.call.mockResolvedValueOnce({
      ...SAMPLE_CIERRE,
      sat_installed: true,
      sat_cierre: {
        semaforo: 'amarillo',
        checks: [
          {
            key: 'descarga',
            label: 'Descarga SAT',
            estado: 'ok',
            detail: '24 CFDIs emitidos sincronizados',
          },
          {
            key: 'efos',
            label: 'Proveedores 69-B',
            estado: 'bad',
            detail: '1 emisor en el listado 69-B',
          },
        ],
      },
    })

    const { el } = await mountAt('/bancos/cierre')
    await vi.waitFor(() => {
      expect(el.querySelector('[data-cierre-sat]')).toBeTruthy()
    })

    expect(
      el.querySelector('[data-cierre-contador]').getAttribute('href'),
    ).toBe('/contador/impuestos?tab=cierre')
    expect(el.querySelector('[data-cierre-sat-check="descarga"]')).toBeTruthy()
    expect(el.querySelector('[data-cierre-sat-check="efos"]')).toBeTruthy()
  })
})
