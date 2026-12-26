import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

vi.mock('frappe-ui', () => ({
  call: vi.fn(),
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}))

vi.mock('@/components/ui', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    BottomSheet: {
      props: ['open', 'title', 'subtitle', 'dismissible'],
      emits: ['update:open'],
      setup(props, { slots }) {
        return () =>
          props.open
            ? h('div', { 'data-testid': 'mock-bottom-sheet' }, [
                h('h2', props.title),
                slots.default?.(),
                slots.actions?.(),
              ])
            : null
      },
    },
  }
})

import RecordQuickButtons from '@/components/disparadores/RecordQuickButtons.vue'
import BotonesSection from '@/components/disparadores/BotonesSection.vue'
import { clearRecordButtonsCache } from '@/composables/useRecordButtons'

function mountComponent(component, props = {}) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const app = createApp(component, props)
  app.config.globalProperties.__ = window.__
  app.mount(host)
  return { app, host }
}

function sampleCatalog() {
  return {
    can_manage: true,
    max_active_per_doctype: 3,
    doctypes: [
      {
        doctype: 'Sales Invoice',
        label: 'Venta o factura',
        fields: [
          { key: 'status', label: 'Estado', type: 'text' },
          {
            key: 'outstanding_amount',
            label: 'Saldo pendiente',
            type: 'money',
          },
        ],
      },
      {
        doctype: 'Purchase Order',
        label: 'Orden de compra',
        fields: [{ key: 'status', label: 'Estado', type: 'text' }],
      },
    ],
    operators: [
      { value: '=', label: 'es igual a' },
      { value: '>', label: 'es mayor que' },
    ],
    actions: [
      {
        tool: 'comentar',
        label: 'Dejar nota en el registro',
        money_or_outbound: false,
        params: [{ key: 'texto', label: 'Texto de la nota', type: 'textarea' }],
      },
      {
        tool: 'enviar_whatsapp',
        label: 'Enviar mensaje por WhatsApp al cliente',
        money_or_outbound: true,
        params: [
          {
            key: 'mensaje',
            label: 'Mensaje para el cliente',
            type: 'textarea',
          },
        ],
      },
    ],
    icons: ['zap', 'check-circle-2', 'message-circle'],
    templates: [
      {
        key: 'cobrado_avisar_whatsapp',
        title: 'Cobrado y avisar por WhatsApp',
        summary: 'Propone el aviso de confirmación por WhatsApp.',
        label: 'Cobrado y avisar',
        reference_doctype: 'Sales Invoice',
        icono: 'message-circle',
        condiciones: [{ field: 'outstanding_amount', op: '>', value: 0 }],
        acciones: [
          {
            tool: 'enviar_whatsapp',
            params: { mensaje: 'Confirmamos tu pago {{name}}.' },
          },
        ],
      },
    ],
  }
}

describe('RecordQuickButtons', () => {
  let mounted = []

  beforeEach(() => {
    clearRecordButtonsCache()
    window.__ = (msg, replace) =>
      String(msg).replace(/\{(\d+)\}/g, (_m, i) =>
        replace?.[i] !== undefined ? String(replace[i]) : `{${i}}`,
      )
  })

  afterEach(() => {
    for (const { app, host } of mounted) {
      app.unmount()
      host.remove()
    }
    mounted = []
    clearRecordButtonsCache()
  })

  it('caps at 3 tonal pills with 44px touch targets and never uses filled primary accent', async () => {
    const fetcher = vi.fn().mockResolvedValue([
      {
        name: 'B1',
        label: 'Nota rápida',
        icono: 'sticky-note',
        has_money_or_outbound: false,
      },
      {
        name: 'B2',
        label: 'Crear seguimiento',
        icono: 'clipboard-check',
        has_money_or_outbound: false,
      },
      {
        name: 'B3',
        label: 'Cobrado y avisar',
        icono: 'message-circle',
        has_money_or_outbound: true,
      },
      {
        name: 'B4',
        label: 'Cuarto ignorado',
        icono: 'zap',
        has_money_or_outbound: false,
      },
    ])
    const view = mountComponent(RecordQuickButtons, {
      doctype: 'Sales Invoice',
      name: 'SINV-100',
      fetcher,
    })
    mounted.push(view)

    await vi.waitFor(() => {
      expect(
        view.host.querySelectorAll('[data-quick-button-pill="tonal"]').length,
      ).toBe(3)
    })

    const pills = [
      ...view.host.querySelectorAll('[data-quick-button-pill="tonal"]'),
    ]
    expect(pills.map((p) => p.textContent.trim())).toEqual([
      'Nota rápida',
      'Crear seguimiento',
      'Cobrado y avisar',
    ])
    expect(view.host.textContent).not.toContain('Cuarto ignorado')
    for (const pill of pills) {
      expect(pill.className).toContain('min-h-11')
      expect(pill.className).not.toContain('bg-[var(--muelle-accent)]')
    }
  })

  it('gives immediate optimistic tap feedback, deduplicates double-taps, and supports 1-tap undo', async () => {
    let resolveExec
    const executor = vi.fn(
      () =>
        new Promise((resolve) => {
          resolveExec = resolve
        }),
    )
    const undoer = vi.fn().mockResolvedValue({
      ok: true,
      status: 'deshecho',
      receipt: 'Cambio deshecho.',
    })
    const fetcher = vi.fn().mockResolvedValue([
      {
        name: 'BTN-SAFE',
        label: 'Listo y seguimiento',
        icono: 'clipboard-check',
      },
    ])

    const view = mountComponent(RecordQuickButtons, {
      doctype: 'Purchase Order',
      name: 'PO-001',
      fetcher,
      executor,
      undoer,
    })
    mounted.push(view)

    await vi.waitFor(() => {
      expect(
        view.host.querySelector('[data-testid="quick-btn-BTN-SAFE"]'),
      ).toBeTruthy()
    })

    const btn = view.host.querySelector('[data-testid="quick-btn-BTN-SAFE"]')
    // Double-tap before network completes -> immediate optimistic state + single network call.
    btn.click()
    btn.click()
    await nextTick()

    expect(btn.getAttribute('aria-busy')).toBe('true')
    expect(btn.textContent).toContain('Running…')
    expect(executor).toHaveBeenCalledTimes(1)
    const payload = executor.mock.calls[0][0]
    expect(payload.boton).toBe('BTN-SAFE')
    expect(payload.doctype).toBe('Purchase Order')
    expect(payload.name).toBe('PO-001')
    expect(payload.client_request_id).toMatch(/^btn-BTN-SAFE-/)

    resolveExec({
      ok: true,
      status: 'aplicada',
      receipt: 'Nota agregada · Pendiente creado',
      undo_token: 'btn-undo:' + 'a'.repeat(64),
    })

    await vi.waitFor(() => {
      expect(
        view.host.querySelector('[data-testid="quick-btn-receipt"]'),
      ).toBeTruthy()
      expect(
        view.host.querySelector('[data-testid="quick-btn-undo"]'),
      ).toBeTruthy()
    })
    expect(
      view.host.querySelector('[data-testid="quick-btn-receipt"]').textContent,
    ).toContain('Nota agregada · Pendiente creado')

    view.host.querySelector('[data-testid="quick-btn-undo"]').click()
    await vi.waitFor(() => {
      expect(undoer).toHaveBeenCalledWith('btn-undo:' + 'a'.repeat(64))
      expect(
        view.host.querySelector('[data-testid="quick-btn-undo"]'),
      ).toBeNull()
    })
    expect(
      view.host.querySelector('[data-testid="quick-btn-receipt"]').textContent,
    ).toContain('Cambio deshecho.')
  })

  it('renders nothing for non-permitted staff (zero leak)', async () => {
    const fetcher = vi.fn().mockResolvedValue([])
    const view = mountComponent(RecordQuickButtons, {
      doctype: 'Sales Invoice',
      name: 'SINV-RESTRICTED',
      fetcher,
    })
    mounted.push(view)

    await vi.waitFor(() => {
      expect(fetcher).toHaveBeenCalledTimes(1)
    })
    await nextTick()
    expect(
      view.host.querySelector('[data-testid="record-quick-buttons"]'),
    ).toBeNull()
  })
})

describe('BotonesSection CRUD', () => {
  let mounted = []

  beforeEach(() => {
    clearRecordButtonsCache()
    window.__ = (msg, replace) =>
      String(msg).replace(/\{(\d+)\}/g, (_m, i) =>
        replace?.[i] !== undefined ? String(replace[i]) : `{${i}}`,
      )
  })

  afterEach(() => {
    for (const { app, host } of mounted) {
      app.unmount()
      host.remove()
    }
    mounted = []
  })

  it('lets an owner create from template, reorder, and toggle buttons', async () => {
    const existing = [
      {
        name: 'BTN-1',
        label: 'Nota rápida',
        reference_doctype: 'Sales Invoice',
        doctype_label: 'Venta o factura',
        icono: 'zap',
        orden: 1,
        enabled: true,
        has_money_or_outbound: false,
        acciones: [{ tool: 'comentar', params: { texto: 'Ok' } }],
        condiciones: [],
      },
      {
        name: 'BTN-2',
        label: 'Avisar equipo',
        reference_doctype: 'Sales Invoice',
        doctype_label: 'Venta o factura',
        icono: 'bell',
        orden: 2,
        enabled: true,
        has_money_or_outbound: false,
        acciones: [{ tool: 'comentar', params: { texto: 'Aviso' } }],
        condiciones: [],
      },
    ]
    const api = {
      catalog: vi.fn().mockResolvedValue(sampleCatalog()),
      list: vi.fn().mockResolvedValue({
        can_manage: true,
        max_active_per_doctype: 3,
        botones: existing,
      }),
      save: vi.fn().mockResolvedValue({
        name: 'BTN-3',
        label: 'Cobrado y avisar',
        reference_doctype: 'Sales Invoice',
        doctype_label: 'Venta o factura',
        icono: 'message-circle',
        orden: 3,
        enabled: true,
        has_money_or_outbound: true,
        acciones: [
          { tool: 'enviar_whatsapp', params: { mensaje: 'Pago recibido.' } },
        ],
        condiciones: [{ field: 'outstanding_amount', op: '>', value: 0 }],
      }),
      reorder: vi.fn().mockResolvedValue({
        reference_doctype: 'Sales Invoice',
        botones: [existing[1], existing[0]],
      }),
      toggle: vi.fn().mockResolvedValue({ ...existing[0], enabled: false }),
    }

    const view = mountComponent(BotonesSection, { api })
    mounted.push(view)

    await vi.waitFor(() => {
      expect(
        view.host.querySelector('[data-testid="boton-card-BTN-1"]'),
      ).toBeTruthy()
      expect(
        view.host.querySelector('[data-testid="boton-card-BTN-2"]'),
      ).toBeTruthy()
    })
    expect(view.host.textContent).toContain('2 / 3 active')

    // Reorder: move BTN-2 up
    view.host.querySelector('[data-testid="boton-up-BTN-2"]').click()
    await vi.waitFor(() => {
      expect(api.reorder).toHaveBeenCalledWith('Sales Invoice', [
        'BTN-2',
        'BTN-1',
      ])
    })

    // Pause BTN-1
    view.host.querySelector('[data-testid="boton-toggle-BTN-1"]').click()
    await vi.waitFor(() => {
      expect(api.toggle).toHaveBeenCalledWith('BTN-1', false)
    })

    // Tap starter template -> opens lazy BotonBuilderSheet with money safety notice -> save
    view.host
      .querySelector('[data-testid="boton-template-cobrado_avisar_whatsapp"]')
      .click()
    await vi.waitFor(() => {
      expect(
        view.host.querySelector('[data-testid="boton-builder-sheet"]'),
      ).toBeTruthy()
    })
    expect(
      view.host.querySelector('[data-testid="boton-money-safety-note"]'),
    ).toBeTruthy()
    expect(
      view.host.querySelector('[data-testid="boton-preview-pill"]').textContent,
    ).toContain('Cobrado y avisar')

    view.host.querySelector('[data-testid="boton-save-btn"]').click()
    await vi.waitFor(() => {
      expect(api.save).toHaveBeenCalledTimes(1)
      expect(
        view.host.querySelector('[data-testid="boton-card-BTN-3"]'),
      ).toBeTruthy()
    })
    expect(api.save.mock.calls[0][0].modo_ejecucion).toBe('Proponer tarjeta')
  })

  it('hides owner controls when can_manage is false', async () => {
    const api = {
      catalog: vi
        .fn()
        .mockResolvedValue({ ...sampleCatalog(), can_manage: false }),
      list: vi.fn().mockResolvedValue({
        can_manage: false,
        max_active_per_doctype: 3,
        botones: [
          {
            name: 'BTN-1',
            label: 'Nota rápida',
            reference_doctype: 'Sales Invoice',
            doctype_label: 'Venta o factura',
            icono: 'zap',
            orden: 1,
            enabled: true,
            acciones: [{ tool: 'comentar', params: { texto: 'Ok' } }],
            condiciones: [],
          },
        ],
      }),
      save: vi.fn(),
      reorder: vi.fn(),
      toggle: vi.fn(),
    }

    const view = mountComponent(BotonesSection, { api })
    mounted.push(view)

    await vi.waitFor(() => {
      expect(
        view.host.querySelector('[data-testid="boton-card-BTN-1"]'),
      ).toBeTruthy()
    })
    expect(
      view.host.querySelector('[data-testid="botones-new-btn"]'),
    ).toBeNull()
    expect(
      view.host.querySelector('[data-testid="boton-toggle-BTN-1"]'),
    ).toBeNull()
    expect(
      view.host.querySelector('[data-testid="boton-edit-BTN-1"]'),
    ).toBeNull()
  })
})
