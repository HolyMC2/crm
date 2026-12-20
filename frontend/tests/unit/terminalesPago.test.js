import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import TerminalesPago from '@/pages/TerminalesPago.vue'

const server = vi.hoisted(() => ({
  call: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}))

vi.mock('frappe-ui', async () => {
  const { h } = await import('vue')
  return {
    call: (...args) => server.call(...args),
    toast: server.toast,
    Button: {
      props: ['label', 'disabled'],
      setup(props, { attrs }) {
        return () =>
          h(
            'button',
            { type: 'button', disabled: props.disabled, ...attrs },
            props.label,
          )
      },
    },
  }
})

vi.mock('@/composables/breakpoint', async () => {
  const { ref } = await import('vue')
  return { isMobile: ref(false) }
})

vi.mock('@/components/ui', async () => {
  const { h } = await import('vue')
  const wrap = {
    props: ['tag'],
    setup(props, { slots, attrs }) {
      return () => h(props.tag || 'div', attrs, slots.default?.())
    },
  }
  return {
    AppBar: { render: () => null },
    BottomSheet: {
      props: ['open', 'title', 'subtitle'],
      emits: ['update:open'],
      setup(props, { slots, attrs }) {
        return () =>
          props.open
            ? h('div', { ...attrs, 'data-sheet-open': 'true' }, [
                h('h2', props.title),
                slots.default?.(),
                slots.actions?.(),
              ])
            : null
      },
    },
    EmptyState: {
      props: ['title', 'message'],
      setup(props, { attrs }) {
        return () =>
          h('div', { ...attrs, 'data-empty': '' }, [
            h('p', props.title),
            props.message ? h('p', props.message) : null,
          ])
      },
    },
    Field: {
      props: ['modelValue', 'label', 'type', 'options'],
      emits: ['update:modelValue'],
      setup(props, { emit, attrs }) {
        return () => {
          if (props.type === 'select') {
            return h(
              'select',
              {
                ...attrs,
                value: props.modelValue,
                onChange: (event) =>
                  emit('update:modelValue', event.target.value),
              },
              (props.options || []).map((opt) =>
                h('option', { value: opt.value }, opt.label),
              ),
            )
          }
          return h('input', {
            ...attrs,
            value: props.modelValue,
            onInput: (event) => emit('update:modelValue', event.target.value),
          })
        }
      },
    },
    ListGroup: wrap,
    StatusChip: {
      props: ['label', 'tone'],
      setup(props, { attrs }) {
        return () =>
          h('span', { ...attrs, 'data-tone': props.tone }, props.label)
      },
    },
  }
})

const cleanups = []

async function flush() {
  for (let i = 0; i < 6; i++) {
    await Promise.resolve()
    await nextTick()
  }
}

async function mountPage() {
  const el = document.createElement('div')
  document.body.append(el)
  const app = createApp({ render: () => h(TerminalesPago) })
  app.mount(el)
  cleanups.push(() => {
    app.unmount()
    el.remove()
  })
  await flush()
  return el
}

function sampleState({ terminals = null } = {}) {
  return {
    ok: true,
    company: 'Tienda Sol',
    can_manage: true,
    providers: [
      {
        key: 'mercadopago',
        label: 'Mercado Pago Point',
        support_level: 'L2',
        operating_mode: 'Integrated',
        description: 'Cobros directos desde caja en terminales Point.',
        serial_hint: 'Ej. PAX_A910-12345678',
        default_mode_of_payment: 'Tarjeta Mercado Pago',
        available: true,
        configured: true,
        enabled: true,
        paired_count: 1,
      },
      {
        key: 'clip',
        label: 'Clip',
        support_level: 'L2',
        operating_mode: 'Integrated',
        description: 'Envía el cobro al lector Clip.',
        serial_hint: 'Ej. N500W405044',
        default_mode_of_payment: 'Tarjeta Clip',
        available: true,
        configured: false,
        enabled: false,
        paired_count: 0,
      },
      {
        key: 'getnet',
        label: 'Getnet',
        support_level: 'L2',
        operating_mode: 'Integrated',
        description: 'Terminales Getnet conectadas a tu caja.',
        serial_hint: 'Ej. GNET-884201',
        default_mode_of_payment: 'Tarjeta Getnet',
        available: true,
        configured: false,
        enabled: false,
        paired_count: 0,
      },
      {
        key: 'l1',
        label: 'L1',
        support_level: 'L1',
        operating_mode: 'Standalone',
        description: 'Terminal bancaria independiente.',
        serial_hint: 'Ej. TPV-CAJA-01',
        default_mode_of_payment: 'Tarjeta bancaria',
        available: true,
        configured: true,
        enabled: true,
        paired_count: 0,
      },
    ],
    terminals: terminals ?? [
      {
        name: 'TERM-MP-1',
        label: 'Point Caja 1',
        provider: 'mercadopago',
        provider_label: 'Mercado Pago Point',
        device_serial: 'PAX_A910-8899',
        status: 'Unknown',
        status_code: 'unknown',
        status_label: 'Pendiente de prueba',
        status_tone: 'neutral',
        pos_profile: 'Caja Norte',
        branch: 'Sucursal Norte',
        mode_of_payment: 'Tarjeta Mercado Pago',
      },
    ],
    pos_profiles: ['Caja Norte', 'Caja Sur'],
    modes_of_payment: ['Tarjeta Mercado Pago', 'Tarjeta Clip'],
  }
}

describe('TerminalesPago', () => {
  beforeEach(() => {
    server.call.mockReset()
    server.toast.success.mockReset()
    server.toast.error.mockReset()
  })

  afterEach(() => {
    while (cleanups.length) cleanups.pop()()
  })

  it('muestra las tarjetas de los 4 proveedores y las terminales emparejadas', async () => {
    server.call.mockResolvedValueOnce(sampleState())
    const el = await mountPage()

    expect(server.call).toHaveBeenCalledWith(
      'payment_terminals.api.pairing.listar_terminales_configuradas',
    )
    for (const key of ['mercadopago', 'clip', 'getnet', 'l1']) {
      expect(el.querySelector(`[data-proveedor-card="${key}"]`)).not.toBeNull()
    }
    const row = el.querySelector('[data-terminal-row="TERM-MP-1"]')
    expect(row).not.toBeNull()
    expect(row.textContent).toContain('Point Caja 1')
    expect(row.textContent).toContain('PAX_A910-8899')
    expect(row.textContent).toContain('Caja Norte')
    expect(
      el.querySelector('[data-terminal-estado="TERM-MP-1"]').textContent,
    ).toBe('Pendiente de prueba')
  })

  it('ejecuta «Probar conexión» en un toque y actualiza estado y guía', async () => {
    server.call.mockResolvedValueOnce(sampleState())
    server.call.mockResolvedValueOnce({
      ok: true,
      status: 'Online',
      status_code: 'online',
      status_label: 'Conectada',
      status_tone: 'success',
      guidance:
        'La terminal Mercado Pago Point respondió correctamente y está lista para cobrar en caja.',
      terminal: {
        ...sampleState().terminals[0],
        status: 'Online',
        status_code: 'online',
        status_label: 'Conectada',
        status_tone: 'success',
      },
    })

    const el = await mountPage()
    el.querySelector('[data-terminal-probar="TERM-MP-1"]').click()
    await flush()

    expect(server.call).toHaveBeenCalledWith(
      'payment_terminals.api.pairing.probar_terminal',
      { terminal_name: 'TERM-MP-1' },
    )
    expect(
      el.querySelector('[data-terminal-estado="TERM-MP-1"]').textContent,
    ).toBe('Conectada')
    expect(
      el.querySelector('[data-terminal-guia="TERM-MP-1"]').textContent,
    ).toContain('respondió correctamente')
    expect(server.toast.success).toHaveBeenCalledOnce()
  })

  it('abre la hoja «Emparejar terminal» desde una tarjeta y registra el lector', async () => {
    server.call.mockResolvedValueOnce(sampleState({ terminals: [] }))
    server.call.mockResolvedValueOnce({
      ok: true,
      created: true,
      message: 'Terminal emparejada y lista para probar conexión.',
    })
    server.call.mockResolvedValueOnce(sampleState())

    const el = await mountPage()
    expect(el.querySelector('[data-terminales-vacio]')).not.toBeNull()

    el.querySelector('[data-proveedor-emparejar="clip"]').click()
    await flush()

    const sheet = el.querySelector('[data-sheet-open="true"]')
    expect(sheet).not.toBeNull()
    expect(sheet.querySelector('[data-form-provider]').value).toBe('clip')

    const labelInput = sheet.querySelector('[data-form-label]')
    labelInput.value = 'Clip Mostrador'
    labelInput.dispatchEvent(new Event('input'))

    const serialInput = sheet.querySelector('[data-form-serial]')
    serialInput.value = 'N500W405044'
    serialInput.dispatchEvent(new Event('input'))

    const profileSelect = sheet.querySelector('[data-form-pos-profile]')
    profileSelect.value = 'Caja Norte'
    profileSelect.dispatchEvent(new Event('change'))
    await flush()

    sheet.querySelector('[data-form-submit]').click()
    await flush()

    expect(server.call).toHaveBeenCalledWith(
      'payment_terminals.api.pairing.emparejar_terminal',
      {
        provider: 'clip',
        device_serial: 'N500W405044',
        label: 'Clip Mostrador',
        pos_profile: 'Caja Norte',
        mode_of_payment: '',
      },
    )
    expect(server.toast.success).toHaveBeenCalledWith(
      'Terminal emparejada y lista para probar conexión.',
    )
    expect(el.querySelector('[data-sheet-open="true"]')).toBeNull()
  })

  it('muestra un error claro cuando falla la carga inicial y permite reintentar', async () => {
    server.call.mockRejectedValueOnce(new Error('Sin acceso'))
    server.call.mockResolvedValueOnce(sampleState())

    const el = await mountPage()
    expect(el.querySelector('[data-terminales-error]')).not.toBeNull()

    el.querySelector('[data-terminales-retry]').click()
    await flush()

    expect(el.querySelector('[data-terminales-error]')).toBeNull()
    expect(el.querySelector('[data-terminal-row="TERM-MP-1"]')).not.toBeNull()
  })

  it('valida campos requeridos en la hoja y permite editar una terminal existente', async () => {
    server.call.mockResolvedValueOnce(sampleState())
    server.call.mockResolvedValueOnce({
      ok: true,
      created: false,
      message: 'Terminal actualizada correctamente.',
    })
    server.call.mockResolvedValueOnce(sampleState())

    const el = await mountPage()
    el.querySelector('[data-terminales-abrir-emparejar]').click()
    await flush()

    const sheet = el.querySelector('[data-sheet-open="true"]')
    sheet.querySelector('[data-form-submit]').click()
    await flush()
    expect(sheet.querySelector('[data-form-error]').textContent).toContain(
      'Escribe un nombre',
    )
    expect(server.call).toHaveBeenCalledTimes(1)

    sheet.querySelector('[data-form-cancel]').click()
    await flush()
    expect(el.querySelector('[data-sheet-open="true"]')).toBeNull()

    el.querySelector('[data-terminal-editar="TERM-MP-1"]').click()
    await flush()
    const editSheet = el.querySelector('[data-sheet-open="true"]')
    expect(editSheet.querySelector('[data-form-label]').value).toBe(
      'Point Caja 1',
    )
    expect(editSheet.querySelector('[data-form-serial]').value).toBe(
      'PAX_A910-8899',
    )
    editSheet.querySelector('[data-form-submit]').click()
    await flush()

    expect(server.call).toHaveBeenCalledWith(
      'payment_terminals.api.pairing.emparejar_terminal',
      {
        provider: 'mercadopago',
        device_serial: 'PAX_A910-8899',
        label: 'Point Caja 1',
        pos_profile: 'Caja Norte',
        mode_of_payment: 'Tarjeta Mercado Pago',
      },
    )
  })

  it('muestra guía clara cuando la prueba de conexión reporta terminal sin respuesta', async () => {
    server.call.mockResolvedValueOnce(sampleState())
    server.call.mockResolvedValueOnce({
      ok: false,
      status: 'Offline',
      status_code: 'offline',
      status_label: 'Sin conexión',
      status_tone: 'danger',
      guidance:
        'La terminal Mercado Pago Point no respondió. Verifica que esté encendida.',
      terminal: {
        ...sampleState().terminals[0],
        status: 'Offline',
        status_code: 'offline',
        status_label: 'Sin conexión',
        status_tone: 'danger',
      },
    })

    const el = await mountPage()
    el.querySelector('[data-terminal-probar="TERM-MP-1"]').click()
    await flush()

    expect(
      el.querySelector('[data-terminal-estado="TERM-MP-1"]').textContent,
    ).toBe('Sin conexión')
    expect(
      el.querySelector('[data-terminal-guia="TERM-MP-1"]').textContent,
    ).toContain('no respondió')
    expect(server.toast.error).toHaveBeenCalledOnce()
  })
})
