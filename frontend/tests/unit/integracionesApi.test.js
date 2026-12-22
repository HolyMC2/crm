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

  it('shows owner-only message when server denies access', async () => {
    const el = await mountPage(async () => {
      const err = new Error('Solo el dueño o administrador puede gestionar.')
      err.httpStatus = 403
      throw err
    })
    expect(el.textContent).toContain('Solo el dueño gestiona integraciones')
    expect(el.querySelector('[data-integraciones-webhooks]')).toBeNull()
  })

  it('sends webhooks to their one home, also when the connection cannot load', async () => {
    const door = () => root.querySelector('[data-integraciones-webhooks]')
    await mountPage(async () => structuredClone(BASE_PAYLOAD))
    expect(door().getAttribute('href')).toBe('/automatizaciones/webhooks')
    expect(root.querySelector('[data-seccion-destinos]')).toBeNull()
    app.unmount()
    root.remove()
    await mountPage(async () => {
      throw new Error('Error de red')
    })
    expect(root.textContent).toContain(
      'No se pudieron cargar las integraciones',
    )
    expect(door()).not.toBeNull()
  })
})
