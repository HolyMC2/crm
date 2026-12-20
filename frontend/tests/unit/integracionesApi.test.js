import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

const state = vi.hoisted(() => ({
  call: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}))

vi.mock('frappe-ui', () => ({
  call: (...args) => state.call(...args),
  toast: {
    success: (...args) => state.toastSuccess(...args),
    error: (...args) => state.toastError(...args),
  },
}))

vi.mock('vue-router', async () => {
  const { h } = await import('vue')
  return {
    RouterLink: {
      props: ['to'],
      setup:
        (props, { slots, attrs }) =>
        () =>
          h('a', { ...attrs, href: props.to }, slots.default?.()),
    },
  }
})

vi.mock('@/composables/breakpoint', async () => {
  const { ref } = await import('vue')
  return { isMobile: ref(false) }
})

vi.mock('@/components/ui', async () => {
  const { h } = await import('vue')
  return {
    AppBar: { render: () => null },
    ListGroup: {
      props: ['tag'],
      setup:
        (props, { slots, attrs }) =>
        () =>
          h(props.tag || 'ul', attrs, slots.default?.()),
    },
    StatusChip: {
      props: ['label', 'tone'],
      setup:
        (props, { attrs }) =>
        () =>
          h('span', { ...attrs, 'data-chip': '' }, props.label),
    },
    EmptyState: {
      props: ['title', 'message', 'action', 'state'],
      emits: ['action'],
      setup:
        (props, { emit }) =>
        () =>
          h('div', { 'data-empty': props.state || 'empty' }, [
            h('p', props.title),
            props.message ? h('p', props.message) : null,
            props.action
              ? h(
                  'button',
                  {
                    type: 'button',
                    'data-empty-action': '',
                    onClick: () => emit('action'),
                  },
                  props.action,
                )
              : null,
          ]),
    },
    Fab: {
      props: ['label'],
      setup:
        (props, { attrs }) =>
        () =>
          h(
            'button',
            { type: 'button', 'data-fab': '', onClick: attrs.onClick },
            props.label,
          ),
    },
    Switch: {
      props: ['modelValue', 'disabled'],
      emits: ['update:modelValue'],
      setup:
        (props, { emit, attrs }) =>
        () =>
          h(
            'button',
            {
              ...attrs,
              type: 'button',
              role: 'switch',
              'aria-checked': String(props.modelValue),
              disabled: props.disabled,
              onClick: () => emit('update:modelValue', !props.modelValue),
            },
            props.modelValue ? 'ON' : 'OFF',
          ),
    },
    Field: {
      props: ['modelValue', 'label', 'type', 'placeholder'],
      emits: ['update:modelValue'],
      setup:
        (props, { emit, attrs }) =>
        () =>
          h('label', [
            props.label,
            h('input', {
              ...attrs,
              type: props.type || 'text',
              placeholder: props.placeholder,
              value: props.modelValue,
              onInput: (e) => emit('update:modelValue', e.target.value),
            }),
          ]),
    },
    BottomSheet: {
      props: ['open', 'title'],
      emits: ['update:open'],
      setup:
        (props, { slots }) =>
        () =>
          props.open
            ? h('div', { 'data-sheet': '' }, [
                h('h3', props.title),
                slots.default?.(),
                slots.actions?.(),
              ])
            : null,
    },
    chipClass: (active) => (active ? 'chip-on' : 'chip-off'),
  }
})

const BASE_PAYLOAD = {
  mcp: {
    endpoint_url:
      'https://demo.muelle.app/api/method/doco.workspaces.tenant_mcp.mcp_endpoint',
    protocol_version: '2024-11-05',
    included_in_all_plans: true,
    draft_only_writes: true,
    tools: [
      {
        name: 'search_records',
        label: 'Buscar registros',
        mode: 'read',
        summary: 'Consulta clientes y ventas según tus permisos.',
      },
      {
        name: 'propose_document_draft',
        label: 'Proponer borrador',
        mode: 'draft',
        summary: 'Prepara un borrador que siempre espera revisión del dueño.',
      },
    ],
  },
  events: [
    { id: 'sale.created', label: 'Nueva venta' },
    { id: 'invoice.stamped', label: 'Factura timbrada' },
    { id: 'payment.received', label: 'Pago recibido' },
    { id: 'inventory.low', label: 'Inventario bajo' },
  ],
  webhooks: [
    {
      id: 'dest_1',
      name: 'Tienda externa',
      url: 'https://hooks.example.com/muelle',
      events: ['sale.created', 'payment.received'],
      enabled: true,
      secret_masked: '••••7x9Q',
    },
  ],
}

let app
let root
let clipboardWrite

beforeEach(() => {
  clipboardWrite = vi.fn().mockResolvedValue(undefined)
  Object.defineProperty(globalThis.navigator, 'clipboard', {
    value: { writeText: clipboardWrite },
    configurable: true,
  })
})

afterEach(() => {
  app?.unmount()
  root?.remove()
  state.call.mockReset()
  state.toastSuccess.mockReset()
  state.toastError.mockReset()
})

const settle = async () => {
  for (let i = 0; i < 4; i += 1) {
    await Promise.resolve()
    await nextTick()
  }
}

async function mountPage(handler) {
  state.call.mockImplementation(handler)
  const Page = (await import('@/pages/IntegracionesApi.vue')).default
  root = document.createElement('div')
  document.body.append(root)
  app = createApp({ render: () => h(Page) })
  app.mount(root)
  await settle()
  return root
}

describe('IntegracionesApi page', () => {
  it('renders MCP connection details, draft-only notice, and copies endpoint URL', async () => {
    const el = await mountPage(async (method) => {
      if (method.endsWith('.listar_integraciones')) {
        return structuredClone(BASE_PAYLOAD)
      }
      return null
    })

    expect(el.querySelector('[data-mcp-url]').textContent.trim()).toBe(
      BASE_PAYLOAD.mcp.endpoint_url,
    )
    expect(el.querySelector('[data-plan-incluido]').textContent).toContain(
      'Incluido en todos los planes',
    )
    expect(el.querySelector('[data-aviso-borradores]').textContent).toContain(
      'Confirmación obligatoria del dueño',
    )
    expect(el.querySelectorAll('[data-capacidad]')).toHaveLength(2)

    el.querySelector('[data-copiar-mcp]').click()
    await settle()
    expect(clipboardWrite).toHaveBeenCalledWith(BASE_PAYLOAD.mcp.endpoint_url)
    expect(state.toastSuccess).toHaveBeenCalledWith('Dirección copiada.')
  })

  it('creates a destination and shows the signing key once with copy warning', async () => {
    const oneTimeKey = 'test-signing-key-not-a-secret'
    const el = await mountPage(async (method, args) => {
      if (method.endsWith('.listar_integraciones')) {
        return { ...structuredClone(BASE_PAYLOAD), webhooks: [] }
      }
      if (method.endsWith('.crear_webhook')) {
        return {
          webhook: {
            id: 'dest_new',
            name: args.name,
            url: args.url,
            events: args.events,
            enabled: true,
            secret_masked: '••••cret',
          },
          signing_secret: oneTimeKey,
        }
      }
      return null
    })

    el.querySelector('[data-abrir-agregar]').click()
    await settle()
    const inputs = el.querySelectorAll('[data-hoja-destino] input')
    inputs[0].value = 'Contabilidad'
    inputs[0].dispatchEvent(new Event('input'))
    inputs[1].value = 'https://contabilidad.example.com/avisos'
    inputs[1].dispatchEvent(new Event('input'))
    el.querySelector('[data-evento-opcion="invoice.stamped"]').click()
    await settle()

    el.querySelector('[data-guardar-destino]').click()
    await settle()

    const createCall = state.call.mock.calls.find(([m]) =>
      m.endsWith('.crear_webhook'),
    )
    expect(createCall[1]).toEqual({
      name: 'Contabilidad',
      url: 'https://contabilidad.example.com/avisos',
      events: ['sale.created', 'invoice.stamped'],
    })

    const keyBanner = el.querySelector('[data-clave-una-vez]')
    expect(keyBanner).not.toBeNull()
    expect(el.querySelector('[data-clave-texto]').textContent.trim()).toBe(
      oneTimeKey,
    )

    el.querySelector('[data-copiar-clave]').click()
    await settle()
    expect(clipboardWrite).toHaveBeenCalledWith(oneTimeKey)

    el.querySelector('[data-cerrar-clave]').click()
    await settle()
    expect(el.querySelector('[data-clave-una-vez]')).toBeNull()
  })

  it('toggles active/paused state, tests signature, and deletes with confirmation', async () => {
    const el = await mountPage(async (method, args) => {
      if (method.endsWith('.listar_integraciones')) {
        return structuredClone(BASE_PAYLOAD)
      }
      if (method.endsWith('.alternar_webhook')) {
        return {
          webhook: {
            ...BASE_PAYLOAD.webhooks[0],
            enabled: Boolean(args.enabled),
          },
        }
      }
      if (method.endsWith('.probar_webhook_firma')) {
        return {
          webhook_id: args.webhook_id,
          event: 'sale.created',
          verified: true,
          secret_masked: '••••7x9Q',
        }
      }
      if (method.endsWith('.eliminar_webhook')) {
        return { deleted: true, webhook_id: args.webhook_id }
      }
      return null
    })

    const toggleBtn = el.querySelector('[data-toggle-destino="dest_1"]')
    expect(toggleBtn.getAttribute('aria-checked')).toBe('true')
    toggleBtn.click()
    await settle()
    expect(state.call).toHaveBeenCalledWith(
      'doco.workspaces.tenant_mcp.alternar_webhook',
      { webhook_id: 'dest_1', enabled: 0 },
    )
    expect(toggleBtn.getAttribute('aria-checked')).toBe('false')

    el.querySelector('[data-probar-firma="dest_1"]').click()
    await settle()
    expect(
      el.querySelector('[data-resultado-firma="dest_1"]').textContent,
    ).toContain('Nueva venta')

    el.querySelector('[data-eliminar-destino="dest_1"]').click()
    await settle()
    expect(el.querySelector('[data-destino="dest_1"]')).not.toBeNull()

    el.querySelector('[data-confirmar-eliminar="dest_1"]').click()
    await settle()
    expect(state.call).toHaveBeenCalledWith(
      'doco.workspaces.tenant_mcp.eliminar_webhook',
      { webhook_id: 'dest_1' },
    )
    expect(el.querySelector('[data-destino="dest_1"]')).toBeNull()
  })

  it('shows owner-only message when server denies access', async () => {
    const el = await mountPage(async () => {
      const err = new Error('Solo el dueño o administrador puede gestionar.')
      err.httpStatus = 403
      throw err
    })
    expect(el.textContent).toContain('Solo el dueño gestiona integraciones')
  })

  it('reverts toggle state on error and requires https URL plus at least one event', async () => {
    const el = await mountPage(async (method) => {
      if (method.endsWith('.listar_integraciones')) {
        return structuredClone(BASE_PAYLOAD)
      }
      if (method.endsWith('.alternar_webhook')) {
        throw new Error('Error de red')
      }
      return null
    })

    const toggleBtn = el.querySelector('[data-toggle-destino="dest_1"]')
    toggleBtn.click()
    await settle()
    expect(toggleBtn.getAttribute('aria-checked')).toBe('true')
    expect(state.toastError).toHaveBeenCalledWith('Error de red')

    el.querySelector('[data-abrir-agregar]').click()
    await settle()
    const saveBtn = el.querySelector('[data-guardar-destino]')
    const urlInput = el.querySelectorAll('[data-hoja-destino] input')[1]

    urlInput.value = 'http://insecure.example.com/hook'
    urlInput.dispatchEvent(new Event('input'))
    await settle()
    expect(saveBtn.disabled).toBe(true)

    urlInput.value = 'https://secure.example.com/hook'
    urlInput.dispatchEvent(new Event('input'))
    await settle()
    expect(saveBtn.disabled).toBe(false)

    el.querySelector('[data-evento-opcion="sale.created"]').click()
    await settle()
    expect(saveBtn.disabled).toBe(true)
  })

  it('cancels delete confirmation without calling delete endpoint', async () => {
    const el = await mountPage(async (method) => {
      if (method.endsWith('.listar_integraciones')) {
        return structuredClone(BASE_PAYLOAD)
      }
      return null
    })

    el.querySelector('[data-eliminar-destino="dest_1"]').click()
    await settle()
    expect(
      el.querySelector('[data-confirmar-eliminar="dest_1"]'),
    ).not.toBeNull()

    const cancelBtn = [...el.querySelectorAll('button')].find(
      (btn) => btn.textContent.trim() === 'Cancelar',
    )
    cancelBtn.click()
    await settle()
    expect(el.querySelector('[data-confirmar-eliminar="dest_1"]')).toBeNull()
    expect(
      state.call.mock.calls.some(([m]) => m.endsWith('.eliminar_webhook')),
    ).toBe(false)
  })
})
