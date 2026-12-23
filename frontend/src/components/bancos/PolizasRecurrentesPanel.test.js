import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import PolizasRecurrentesPanel from './PolizasRecurrentesPanel.vue'
import ReglasBancoPanel from './ReglasBancoPanel.vue'

const apiMock = vi.hoisted(() => ({ call: vi.fn() }))

vi.mock('frappe-ui', () => ({
  call: (...args) => apiMock.call(...args),
}))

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

const SAMPLE_ACCOUNTS = [
  {
    name: '1110 - Banco - DC',
    label: 'Banco',
    account_number: '1110',
    root_type: 'Asset',
    is_pl: false,
  },
  {
    name: '1210 - Seguros Prepagados - DC',
    label: 'Seguros Prepagados',
    account_number: '1210',
    root_type: 'Asset',
    is_pl: false,
  },
  {
    name: '2150 - Ingresos Diferidos - DC',
    label: 'Ingresos Diferidos',
    account_number: '2150',
    root_type: 'Liability',
    is_pl: false,
  },
  {
    name: '4110 - Suscripciones - DC',
    label: 'Suscripciones',
    account_number: '4110',
    root_type: 'Income',
    is_pl: true,
  },
  {
    name: '5110 - Comisiones - DC',
    label: 'Comisiones',
    account_number: '5110',
    root_type: 'Expense',
    is_pl: true,
  },
  {
    name: '5130 - Gasto Seguros - DC',
    label: 'Gasto Seguros',
    account_number: '5130',
    root_type: 'Expense',
    is_pl: true,
  },
]

const SAMPLE_TEMPLATES_PAYLOAD = {
  company: 'Demo Co',
  currency: 'USD',
  as_of_date: '2026-04-20',
  can_manage: true,
  can_create_draft: true,
  due_count: 1,
  total: 2,
  accounts: SAMPLE_ACCOUNTS,
  cost_centers: [{ name: 'Principal - DC', label: 'Principal' }],
  default_cost_center: 'Principal - DC',
  templates: [
    {
      id: 'tpl_seguro',
      name: 'Seguro anual tienda',
      kind: 'gasto_diferido',
      frequency: 'mensual',
      start_date: '2026-04-01',
      total_periods: 3,
      total_amount: 100,
      source_account: '1210 - Seguros Prepagados - DC',
      target_account: '5130 - Gasto Seguros - DC',
      active: true,
      generated_count: 0,
      remaining_periods: 3,
      next_run_date: '2026-04-01',
      next_period_amount: 33.33,
      completed: false,
      is_due: true,
    },
    {
      id: 'tpl_susc',
      name: 'Suscripcion anual cliente',
      kind: 'ingreso_diferido',
      frequency: 'mensual',
      start_date: '2026-05-01',
      total_periods: 12,
      total_amount: 1200,
      source_account: '2150 - Ingresos Diferidos - DC',
      target_account: '4110 - Suscripciones - DC',
      active: true,
      generated_count: 0,
      remaining_periods: 12,
      next_run_date: '2026-05-01',
      next_period_amount: 100,
      completed: false,
      is_due: false,
    },
  ],
}

const SAMPLE_SCHEDULE = {
  total_amount: 100,
  total_periods: 3,
  start_date: '2026-04-01',
  frequency: 'mensual',
  base_period_amount: 33.33,
  final_period_amount: 33.34,
  schedule_sum: 100,
  schedule: [
    {
      period: 1,
      period_key: '2026-04#P001',
      posting_date: '2026-04-01',
      amount: 33.33,
      cumulative_amount: 33.33,
      remaining_amount: 66.67,
    },
    {
      period: 2,
      period_key: '2026-05#P002',
      posting_date: '2026-05-01',
      amount: 33.33,
      cumulative_amount: 66.66,
      remaining_amount: 33.34,
    },
    {
      period: 3,
      period_key: '2026-06#P003',
      posting_date: '2026-06-01',
      amount: 33.34,
      cumulative_amount: 100,
      remaining_amount: 0,
    },
  ],
}

const SAMPLE_RULES_PAYLOAD = {
  company: 'Demo Co',
  currency: 'USD',
  can_manage: true,
  can_create_draft: true,
  total: 1,
  accounts: SAMPLE_ACCOUNTS,
  bank_accounts: [
    { name: 'Banco Principal', label: 'Banco Principal', bank: 'BBVA' },
  ],
  cost_centers: [{ name: 'Principal - DC', label: 'Principal' }],
  rules: [
    {
      id: 'rule_comision',
      name: 'Comisiones bancarias',
      priority: 10,
      direction: 'withdrawal',
      counterparty_contains: '',
      description_pattern: 'COMISION',
      is_regex: false,
      min_amount: null,
      max_amount: 500,
      target_account: '5110 - Comisiones - DC',
      cost_center: '',
      party_type: '',
      party: '',
      active: true,
    },
  ],
}

const SAMPLE_PREVIEW_PAYLOAD = {
  company: 'Demo Co',
  currency: 'USD',
  bank_account: '',
  matched_count: 2,
  unmatched_count: 1,
  total: 3,
  can_create_draft: true,
  suggestions: [
    {
      transaction_name: 'ACC-BT-0001',
      date: '2026-04-10',
      bank_account: 'Banco Principal',
      description: 'COMISION MANEJO CUENTA',
      counterparty: 'BBVA',
      direction: 'withdrawal',
      amount: 250,
      rule_id: 'rule_comision',
      rule_name: 'Comisiones bancarias',
      target_account: '5110 - Comisiones - DC',
      existing_draft: '',
    },
    {
      transaction_name: 'ACC-BT-0002',
      date: '2026-04-12',
      bank_account: 'Banco Principal',
      description: 'COMISION SPEI',
      counterparty: 'BBVA',
      direction: 'withdrawal',
      amount: 15,
      rule_id: 'rule_comision',
      rule_name: 'Comisiones bancarias',
      target_account: '5110 - Comisiones - DC',
      existing_draft: 'ACC-JV-2026-0007',
    },
  ],
  unmatched: [],
}

let app = null
let host = null

function mountPanel(Component, props = {}) {
  const banners = []
  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp({
    render: () =>
      h(Component, {
        ...props,
        onBanner: (msg) => banners.push(msg),
      }),
  })
  app.config.globalProperties.__ = globalThis.__
  app.mount(host)
  return { el: host, banners }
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

describe('PolizasRecurrentesPanel.vue', () => {
  beforeEach(() => {
    apiMock.call.mockReset()
  })

  afterEach(() => {
    app?.unmount()
    app = null
    host?.remove()
    host = null
  })

  it('lists templates, displays NUNCA_SOLO notice, and renders centavo-balanced amortization schedule', async () => {
    apiMock.call
      .mockResolvedValueOnce(SAMPLE_TEMPLATES_PAYLOAD)
      .mockResolvedValueOnce(SAMPLE_SCHEDULE)

    const { el } = mountPanel(PolizasRecurrentesPanel, { company: 'Demo Co' })

    await vi.waitFor(() => {
      expect(el.querySelector('[data-plantillas-list]')).toBeTruthy()
    })

    expect(
      el.querySelector('[data-recurrentes-nunca-solo]')?.textContent,
    ).toContain('Always as drafts')
    expect(el.querySelector('[data-plantilla-row="tpl_seguro"]')).toBeTruthy()
    expect(el.querySelector('[data-plantilla-row="tpl_susc"]')).toBeTruthy()

    el.querySelector('[data-plantilla-schedule="tpl_seguro"]').click()
    await vi.waitFor(() => {
      expect(el.querySelector('[data-amortizacion-table]')).toBeTruthy()
    })

    expect(apiMock.call).toHaveBeenCalledWith(
      'doco.workspaces.reglas_banco_recurrentes.previsualizar_amortizacion',
      expect.objectContaining({
        total_amount: 100,
        total_periods: 3,
        start_date: '2026-04-01',
        frequency: 'mensual',
      }),
    )
    expect(el.querySelectorAll('[data-schedule-row]')).toHaveLength(3)
    expect(el.querySelector('[data-schedule-row="3"]')?.textContent).toContain(
      '33.34',
    )
  })

  it('generates 1-tap draft batch and creates a new deferred template', async () => {
    apiMock.call
      .mockResolvedValueOnce(SAMPLE_TEMPLATES_PAYLOAD)
      .mockResolvedValueOnce({
        company: 'Demo Co',
        as_of_date: '2026-04-20',
        created_count: 1,
        skipped_count: 1,
        created: [{ journal_entry: 'ACC-JV-2026-0050', docstatus: 0 }],
        templates: SAMPLE_TEMPLATES_PAYLOAD.templates.map((t) =>
          t.id === 'tpl_seguro'
            ? { ...t, generated_count: 1, remaining_periods: 2, is_due: false }
            : t,
        ),
      })
      .mockResolvedValueOnce({
        company: 'Demo Co',
        created: true,
        total: 3,
        template: { id: 'tpl_renta', name: 'Renta mensual' },
        templates: SAMPLE_TEMPLATES_PAYLOAD.templates,
      })

    const { el, banners } = mountPanel(PolizasRecurrentesPanel, {
      company: 'Demo Co',
    })
    await vi.waitFor(() => {
      expect(el.querySelector('[data-recurrentes-generate]')).toBeTruthy()
    })

    el.querySelector('[data-recurrentes-generate]').click()
    await vi.waitFor(() => {
      expect(apiMock.call).toHaveBeenCalledWith(
        'doco.workspaces.reglas_banco_recurrentes.generar_borradores_recurrentes',
        expect.objectContaining({
          company: 'Demo Co',
          as_of_date: '2026-04-20',
        }),
      )
    })
    expect(banners[0]).toContain('1 póliza en borrador')

    el.querySelector('[data-plantillas-new]').click()
    await nextTick()

    await setControlValue(el, 'input[data-plantilla-name]', 'Renta mensual')
    await setControlValue(el, 'input[data-plantilla-amount]', '8000')
    await setControlValue(
      el,
      'select[data-plantilla-source]',
      '1110 - Banco - DC',
    )
    await setControlValue(
      el,
      'select[data-plantilla-target]',
      '5130 - Gasto Seguros - DC',
    )

    el.querySelector('[data-plantilla-save]').click()
    await vi.waitFor(() => {
      expect(apiMock.call).toHaveBeenCalledWith(
        'doco.workspaces.reglas_banco_recurrentes.guardar_plantilla_poliza',
        expect.objectContaining({ company: 'Demo Co' }),
      )
    })
    expect(banners[1]).toContain('Renta mensual')
  })
})

describe('ReglasBancoPanel.vue', () => {
  beforeEach(() => {
    apiMock.call.mockReset()
  })

  afterEach(() => {
    app?.unmount()
    app = null
    host?.remove()
    host = null
  })

  it('previews bank rule matches and creates drafts only for user-selected rows', async () => {
    apiMock.call
      .mockResolvedValueOnce(SAMPLE_RULES_PAYLOAD)
      .mockResolvedValueOnce(SAMPLE_PREVIEW_PAYLOAD)
      .mockResolvedValueOnce({
        company: 'Demo Co',
        created_count: 1,
        skipped_count: 0,
        created: [{ journal_entry: 'ACC-JV-2026-0090', docstatus: 0 }],
      })
      .mockResolvedValueOnce(SAMPLE_PREVIEW_PAYLOAD)

    const { el, banners } = mountPanel(ReglasBancoPanel, {
      company: 'Demo Co',
    })

    await vi.waitFor(() => {
      expect(el.querySelector('[data-preview-list]')).toBeTruthy()
    })

    expect(el.querySelector('[data-reglas-nunca-solo]')?.textContent).toContain(
      'drafts only',
    )
    const check1 = el.querySelector('[data-preview-check="ACC-BT-0001"]')
    const check2 = el.querySelector('[data-preview-check="ACC-BT-0002"]')
    expect(check1.disabled).toBe(false)
    expect(check2.disabled).toBe(true)

    const createBtn = el.querySelector('[data-reglas-create-drafts]')
    expect(createBtn.disabled).toBe(true)

    check1.click()
    await nextTick()
    expect(createBtn.disabled).toBe(false)

    createBtn.click()
    await vi.waitFor(() => {
      expect(apiMock.call).toHaveBeenCalledWith(
        'doco.workspaces.reglas_banco_recurrentes.generar_borradores_reglas_banco',
        {
          company: 'Demo Co',
          transaction_names: JSON.stringify(['ACC-BT-0001']),
        },
      )
    })
    expect(banners[0]).toContain('1 póliza en borrador')
  })

  it('creates a bank rule and surfaces server validation errors cleanly', async () => {
    apiMock.call
      .mockResolvedValueOnce(SAMPLE_RULES_PAYLOAD)
      .mockResolvedValueOnce(SAMPLE_PREVIEW_PAYLOAD)
      .mockRejectedValueOnce(
        new Error('El patrón de expresión regular no es válido'),
      )
      .mockResolvedValueOnce({
        company: 'Demo Co',
        created: true,
        total: 2,
        rule: { id: 'rule_new', name: 'Renta local' },
        rules: SAMPLE_RULES_PAYLOAD.rules,
      })
      .mockResolvedValueOnce(SAMPLE_PREVIEW_PAYLOAD)

    const { el, banners } = mountPanel(ReglasBancoPanel, {
      company: 'Demo Co',
    })
    await vi.waitFor(() => {
      expect(el.querySelector('[data-reglas-new]')).toBeTruthy()
    })

    el.querySelector('[data-reglas-new]').click()
    await nextTick()

    await setControlValue(el, 'input[data-regla-name]', 'Renta local')
    await setControlValue(el, 'input[data-regla-pattern]', '[invalido')
    await setControlValue(
      el,
      'select[data-regla-account]',
      '5110 - Comisiones - DC',
    )

    el.querySelector('[data-regla-save]').click()
    await vi.waitFor(() => {
      expect(
        el.querySelector('[data-regla-editor-error]')?.textContent,
      ).toContain('expresión regular no es válido')
    })

    await setControlValue(el, 'input[data-regla-pattern]', 'RENTA')
    el.querySelector('[data-regla-save]').click()
    await vi.waitFor(() => {
      expect(banners[0]).toContain('Renta local')
    })
  })
})
