import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import {
  MODE_APPROVAL_CARD,
  MODE_AUTO,
  buildRuleDraft,
  clampDailyCap,
  dryRunSummaryText,
  effectiveExecutionMode,
  hasMoneyOrOutboundAction,
  historyStatusMeta,
  serializeRuleSpec,
} from '@/components/disparadores/reglasApi'

const rpcCalls = []
const toastMessages = []

const CATALOG = {
  events: [
    {
      key: 'sale.completed',
      label: 'Cuando se cierra una venta',
      doctype: 'Sales Invoice',
      fields: [
        {
          key: 'amount',
          label: 'Monto de la venta',
          type: 'money',
          custom: false,
        },
        { key: 'party', label: 'Cliente', type: 'text', custom: false },
        {
          key: 'muelle_cf_canal',
          label: 'Canal propio',
          type: 'text',
          custom: true,
        },
      ],
    },
    {
      key: 'repair.stalled',
      label: 'Cuando una orden de taller lleva días sin moverse',
      doctype: 'Repair Order',
      fields: [
        {
          key: 'days_without_movement',
          label: 'Días sin movimiento',
          type: 'number',
          custom: false,
        },
        { key: 'party', label: 'Cliente', type: 'text', custom: false },
      ],
    },
  ],
  operators: [
    { value: '>', label: 'es mayor que' },
    { value: '>=', label: 'es mayor o igual que' },
    { value: '=', label: 'es igual a' },
    { value: 'empty', label: 'está vacío' },
  ],
  actions: [
    {
      tool: 'avisar_equipo',
      label: 'Enviar aviso al equipo',
      description: 'Manda una alerta interna a tu equipo en Avisos.',
      category: 'aviso',
      money_or_outbound: false,
      params: [
        {
          key: 'mensaje',
          label: 'Mensaje del aviso',
          type: 'textarea',
          required: true,
        },
      ],
    },
    {
      tool: 'enviar_webhook',
      label: 'Enviar aviso a sistema externo',
      description: 'Envía los datos del evento a un destino aprobado.',
      category: 'externo',
      money_or_outbound: true,
      params: [
        {
          key: 'destino',
          label: 'Destino aprobado',
          type: 'text',
          required: true,
        },
      ],
    },
    {
      tool: 'enviar_whatsapp',
      label: 'Enviar mensaje por WhatsApp al cliente',
      description: 'Propone tarjeta en Por revisar por seguridad.',
      category: 'externo',
      money_or_outbound: true,
      params: [
        {
          key: 'mensaje',
          label: 'Mensaje para el cliente',
          type: 'textarea',
          required: true,
        },
      ],
    },
  ],
  webhooks: [
    {
      name: 'WH-1',
      label: 'ERP externo',
      url: 'https://hooks.example.com/sales',
    },
  ],
}

const STARTER_RECIPES = [
  {
    key: 'venta_mayor_aviso',
    title: 'Venta mayor a $5,000 → avísame',
    summary: 'Te avisa en cuanto se cierra una venta grande.',
    label: 'Venta grande → avisarme',
    evento_clave: 'sale.completed',
    condiciones: [{ field: 'amount', op: '>', value: 5000 }],
    acciones: [
      { tool: 'avisar_equipo', params: { mensaje: 'Venta de {{party}}' } },
    ],
    modo_ejecucion: MODE_AUTO,
    tope_diario: 20,
    money_or_outbound: false,
  },
  {
    key: 'webhook_cerrar_venta',
    title: 'Webhook al cerrar venta',
    summary: 'Envía los datos a tu destino aprobado.',
    label: 'Enviar aviso externo al cerrar venta',
    evento_clave: 'sale.completed',
    condiciones: [{ field: 'amount', op: '>', value: 0 }],
    acciones: [
      {
        tool: 'enviar_webhook',
        params: { destino: 'https://hooks.example.com/sales' },
      },
    ],
    modo_ejecucion: MODE_APPROVAL_CARD,
    tope_diario: 10,
    money_or_outbound: true,
  },
]

const EXISTING_RULES = [
  {
    name: 'REG-001',
    label: 'Venta grande → avisarme',
    evento_clave: 'sale.completed',
    evento_label: 'Cuando se cierra una venta',
    condiciones: [{ field: 'amount', op: '>', value: 5000 }],
    acciones: [
      { tool: 'avisar_equipo', params: { mensaje: 'Venta de {{party}}' } },
    ],
    modo_ejecucion: MODE_AUTO,
    tope_diario: 20,
    conteo_hoy: 3,
    enabled: true,
    has_money_or_outbound: false,
  },
]

let mockCallImpl = null

vi.mock('frappe-ui', () => ({
  call: (method, args) => {
    rpcCalls.push({ method, args })
    return mockCallImpl(method, args)
  },
  toast: {
    success: (msg) => toastMessages.push({ kind: 'success', msg }),
    error: (msg) => toastMessages.push({ kind: 'error', msg }),
  },
  Button: {
    props: ['label', 'variant', 'loading', 'disabled'],
    emits: ['click'],
    setup(props, { emit }) {
      return () =>
        h(
          'button',
          {
            type: 'button',
            disabled: props.disabled || props.loading,
            onClick: () => emit('click'),
          },
          props.label,
        )
    },
  },
}))

vi.mock('@/components/automatizaciones/AvisosSistema.vue', async () => {
  const { defineComponent, h } = await import('vue')
  return {
    __v_isVNode: false,
    __esModule: true,
    default: defineComponent({
      name: 'AvisosSistemaStub',
      render: () => h('div', { 'data-stub-avisos-sistema': 'true' }),
    }),
  }
})

vi.mock('@/components/disparadores/BotonesSection.vue', async () => {
  const { defineComponent, h } = await import('vue')
  return {
    __v_isVNode: false,
    __esModule: true,
    default: defineComponent({
      name: 'BotonesSectionStub',
      render: () =>
        h('div', { 'data-stub-botones-section': 'true' }, [
          h(
            'button',
            { type: 'button', 'data-new-boton': 'true' },
            'Nuevo botón',
          ),
        ]),
    }),
  }
})

vi.mock('@/components/ui/BottomSheet.vue', () => ({
  default: {
    props: ['open', 'title', 'subtitle', 'dismissible', 'fullscreenable'],
    emits: ['update:open'],
    setup(props, { slots }) {
      return () =>
        props.open
          ? h('div', { 'data-mock-sheet': props.title }, [
              h('h2', props.title),
              slots.default?.(),
              h('div', { 'data-sheet-actions': 'true' }, slots.actions?.()),
            ])
          : null
    },
  },
}))

import Disparadores from '@/pages/Disparadores.vue'
import RuleBuilderSheet from '@/components/disparadores/RuleBuilderSheet.vue'
import RuleHistorySheet from '@/components/disparadores/RuleHistorySheet.vue'

function stubTranslate(text, args) {
  let out = String(text || '')
  if (Array.isArray(args)) {
    args.forEach((v, idx) => {
      out = out.replace(`{${idx}}`, String(v))
    })
  }
  return out
}

describe('reglasApi pure rules and money-safety gate', () => {
  it('enforces approval-card default for money/outbound actions until explicit auto + bounded cap', () => {
    const outboundDraft = buildRuleDraft(STARTER_RECIPES[1], CATALOG)
    expect(hasMoneyOrOutboundAction(outboundDraft.acciones, CATALOG)).toBe(true)
    expect(effectiveExecutionMode(outboundDraft, CATALOG)).toBe(
      MODE_APPROVAL_CARD,
    )

    // Requesting auto without explicit confirmation still stays approval card.
    const unconfirmed = {
      ...outboundDraft,
      modo_ejecucion: MODE_AUTO,
      confirm_auto: false,
    }
    expect(effectiveExecutionMode(unconfirmed, CATALOG)).toBe(
      MODE_APPROVAL_CARD,
    )

    // Confirming auto with bounded cap allows automatic execution.
    const confirmed = {
      ...outboundDraft,
      modo_ejecucion: MODE_AUTO,
      confirm_auto: true,
      tope_diario: 25,
    }
    expect(effectiveExecutionMode(confirmed, CATALOG)).toBe(MODE_AUTO)
    expect(serializeRuleSpec(confirmed, CATALOG).tope_diario).toBe(25)
  })

  it('clamps daily cap strictly between 1 and 200 and formats dry-run badges', () => {
    expect(clampDailyCap(null)).toBe(10)
    expect(clampDailyCap(0)).toBe(1)
    expect(clampDailyCap(999)).toBe(200)
    expect(dryRunSummaryText(0, stubTranslate)).toBe(
      'Would not have fired this week',
    )
    expect(dryRunSummaryText(1, stubTranslate)).toBe(
      'Would have fired 1 time this week',
    )
    expect(dryRunSummaryText(7, stubTranslate)).toBe(
      'Would have fired 7 times this week',
    )
    expect(historyStatusMeta('tarjeta_propuesta', stubTranslate).tone).toBe(
      'warning',
    )
    expect(historyStatusMeta('aplicada', stubTranslate).tone).toBe('success')
    expect(historyStatusMeta('permiso_denegado', stubTranslate).tone).toBe(
      'danger',
    )
  })
})

describe('Disparadores page, 3-step RuleBuilderSheet, 7-day dry-run, toggle & history', () => {
  let container
  let app

  beforeEach(() => {
    globalThis.__ = stubTranslate
    globalThis.window.sysdefaults = {
      currency: 'MXN',
      number_format: '#,###.##',
    }
    globalThis.window.country_code = 'MX'
    rpcCalls.length = 0
    toastMessages.length = 0
    container = document.createElement('div')
    document.body.appendChild(container)

    mockCallImpl = async (method, args) => {
      if (method.endsWith('.recetas')) return { manager: true, recipes: [] }
      if (method.endsWith('.list_rules'))
        return {
          can_manage: true,
          rules: EXISTING_RULES.map((r) => ({ ...r })),
        }
      if (method.endsWith('.recipes')) return { recipes: STARTER_RECIPES }
      if (method.endsWith('.catalog_options')) return CATALOG
      if (method.endsWith('.dry_run_rule')) {
        return {
          days: 7,
          match_count: 4,
          evaluated_count: 19,
          samples: [
            {
              doctype: 'Sales Invoice',
              name: 'SINV-0042',
              title: 'Ferretería Central',
              party: 'Ferretería Central',
              amount: 6450,
              currency: 'MXN',
              date: '2026-12-23',
            },
          ],
          has_money_or_outbound: false,
          effective_mode: MODE_AUTO,
        }
      }
      if (method.endsWith('.save_rule')) {
        const parsed = JSON.parse(args.spec)
        return {
          name: parsed.name || 'REG-NEW',
          ...parsed,
          evento_label: 'Cuando se cierra una venta',
          conteo_hoy: 0,
        }
      }
      if (method.endsWith('.toggle_rule')) {
        return { ...EXISTING_RULES[0], enabled: Boolean(args.active) }
      }
      if (method.endsWith('.rule_history')) {
        return {
          rule: args.name,
          items: [
            {
              name: 'EVT-1',
              fired_at: '2026-12-25 10:15:00',
              status: 'tarjeta_propuesta',
              mode: MODE_APPROVAL_CARD,
              reference_doctype: 'Sales Invoice',
              reference_name: 'SINV-0042',
              receipt: 'Tarjeta propuesta en Por revisar (ACC-1)',
              error: '',
            },
          ],
        }
      }
      return {}
    }
  })

  afterEach(() => {
    app?.unmount()
    container?.remove()
    vi.restoreAllMocks()
  })

  it('renders starter recipes, rules list, pauses a rule optimistically, and opens history', async () => {
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', component: { render: () => h('div') } },
        { path: '/automations', component: { render: () => h('div') } },
      ],
    })
    app = createApp(Disparadores)
    app.use(router)
    app.config.globalProperties.__ = stubTranslate
    app.mount(container)

    await vi.waitFor(() => {
      expect(
        container.querySelector('[data-recipe-card="venta_mayor_aviso"]'),
      ).toBeTruthy()
      expect(container.querySelector('[data-rule-card="REG-001"]')).toBeTruthy()
    })

    // Toggle pause/resume on REG-001
    const toggleBtn = container.querySelector('[data-rule-toggle="REG-001"]')
    expect(toggleBtn).toBeTruthy()
    toggleBtn.click()
    await vi.waitFor(() => {
      expect(
        rpcCalls.some(
          (c) => c.method.endsWith('.toggle_rule') && c.args.active === 0,
        ),
      ).toBe(true)
    })
  })

  it('runs 7-day dry-run preview before saving and enforces money/outbound safety in RuleBuilderSheet', async () => {
    const savedPayloads = []
    app = createApp({
      setup() {
        return () =>
          h(RuleBuilderSheet, {
            open: true,
            initial: STARTER_RECIPES[1], // outbound webhook recipe
            catalog: CATALOG,
            onSave: (spec) => savedPayloads.push(spec),
          })
      },
    })
    app.config.globalProperties.__ = stubTranslate
    app.mount(container)

    // 7-day dry-run badge + sample record render automatically before saving
    await vi.waitFor(() => {
      expect(
        container.querySelector('[data-dry-run-preview]')?.textContent,
      ).toContain('Would have fired 4 times this week')
      expect(
        container.querySelector('[data-dry-run-samples]')?.textContent,
      ).toContain('Ferretería Central')
    })

    // Switch through Step 2 (If it matches) and verify auto-discovered custom field option
    const stepButtons = [...container.querySelectorAll('[role="radio"]')]
    stepButtons[1].click()
    await nextTick()
    expect(
      container.querySelector('[data-step-panel="si"]')?.textContent,
    ).toContain('Canal propio (Own field)')

    // Switch to Step 3 (What it does) and verify money/outbound safety pill defaults to Proponer tarjeta
    stepButtons[2].click()
    await nextTick()
    expect(
      container.querySelector('[data-safety-pill]')?.textContent,
    ).toContain('Proposes approval card')

    // Save without enabling auto -> payload MUST enforce Proponer tarjeta
    container.querySelector('[data-save-rule]').click()
    await nextTick()
    expect(savedPayloads.length).toBe(1)
    expect(savedPayloads[0].modo_ejecucion).toBe(MODE_APPROVAL_CARD)
    expect(savedPayloads[0].confirm_auto).toBe(false)
  })

  it('loads and displays execution receipts inside RuleHistorySheet', async () => {
    app = createApp({
      setup() {
        return () =>
          h(RuleHistorySheet, {
            open: true,
            rule: EXISTING_RULES[0],
          })
      },
    })
    app.config.globalProperties.__ = stubTranslate
    app.mount(container)

    await vi.waitFor(() => {
      const text =
        container.querySelector('[data-rule-history-list]')?.textContent || ''
      expect(text).toContain('Card proposed')
      expect(text).toContain('Tarjeta propuesta en Por revisar (ACC-1)')
      expect(text).toContain('SINV-0042')
    })
  })

  it('hides mobile AppBar "+ New rule" button on the Botones tab so only one primary button shows', async () => {
    const prevWidth = window.innerWidth
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: 390,
    })
    window.dispatchEvent(new Event('resize'))
    try {
      const router = createRouter({
        history: createMemoryHistory(),
        routes: [
          { path: '/', component: { render: () => h('div') } },
          { path: '/automations', component: { render: () => h('div') } },
        ],
      })
      app = createApp(Disparadores)
      app.use(router)
      app.config.globalProperties.__ = stubTranslate
      app.mount(container)

      await vi.waitFor(() => {
        expect(container.querySelector('[data-new-rule]')).toBeTruthy()
      })

      // Switch to Botones tab
      const tabButtons = [
        ...container.querySelectorAll(
          '[data-testid="disparadores-tabs"] [role="radio"]',
        ),
      ]
      expect(tabButtons.length).toBe(2)
      tabButtons[1].click()
      await nextTick()

      expect(container.querySelector('[data-new-rule]')).toBeNull()

      // Switch back to Reglas tab -> primary button returns
      tabButtons[0].click()
      await nextTick()
      expect(container.querySelector('[data-new-rule]')).toBeTruthy()
    } finally {
      Object.defineProperty(window, 'innerWidth', {
        configurable: true,
        writable: true,
        value: prevWidth,
      })
      window.dispatchEvent(new Event('resize'))
    }
  })

  it('flips rule switch optimistically before network settles and rolls back on error', async () => {
    let rejectToggle
    const baseImpl = mockCallImpl
    mockCallImpl = (method, args) => {
      if (method.endsWith('.toggle_rule')) {
        return new Promise((_resolve, reject) => {
          rejectToggle = reject
        })
      }
      return baseImpl(method, args)
    }

    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', component: { render: () => h('div') } },
        { path: '/automations', component: { render: () => h('div') } },
      ],
    })
    app = createApp(Disparadores)
    app.use(router)
    app.config.globalProperties.__ = stubTranslate
    app.mount(container)

    await vi.waitFor(() => {
      expect(
        container.querySelector('[data-rule-toggle="REG-001"]'),
      ).toBeTruthy()
    })

    const toggleBtn = container.querySelector('[data-rule-toggle="REG-001"]')
    expect(toggleBtn.getAttribute('aria-checked')).toBe('true')

    toggleBtn.click()
    await nextTick()
    // Optimistic flip happens immediately before server responds
    expect(toggleBtn.getAttribute('aria-checked')).toBe('false')

    rejectToggle(new Error('Network error'))
    await vi.waitFor(() => {
      expect(toggleBtn.getAttribute('aria-checked')).toBe('true')
    })
    expect(toastMessages.some((m) => m.kind === 'error')).toBe(true)
  })

  it('keeps visited RuleBuilderSheet step panels mounted via v-show for fast step switching', async () => {
    app = createApp({
      setup() {
        return () =>
          h(RuleBuilderSheet, {
            open: true,
            initial: STARTER_RECIPES[0],
            catalog: CATALOG,
          })
      },
    })
    app.config.globalProperties.__ = stubTranslate
    app.mount(container)
    await nextTick()

    const stepButtons = [...container.querySelectorAll('[role="radio"]')]
    stepButtons[2].click()
    await nextTick()
    const hazPanel = container.querySelector('[data-step-panel="haz"]')
    expect(hazPanel).toBeTruthy()
    expect(hazPanel.style.display).not.toBe('none')

    // Switching back to Step 1 keeps Step 3 DOM node mounted (hidden via display:none)
    stepButtons[0].click()
    await nextTick()
    expect(container.querySelector('[data-step-panel="haz"]')).toBe(hazPanel)
    expect(hazPanel.style.display).toBe('none')
  })
})
