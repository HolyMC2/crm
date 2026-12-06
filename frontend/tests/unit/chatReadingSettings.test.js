// «Comprobantes por chat» settings (doco comprobantes_pago): the register's
// receipt line and the bank accounts customers pay into, each saved by itself.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

const state = vi.hoisted(() => ({ call: vi.fn() }))
vi.mock('frappe-ui', () => ({ call: (...args) => state.call(...args) }))
vi.mock('@/components/ui', async () => {
  const { h } = await import('vue')
  return {
    chipClass: () => 'chip',
    Segmented: { props: ['modelValue'], setup: () => () => h('div') },
    Switch: {
      props: ['modelValue', 'label', 'description', 'disabled'],
      emits: ['update:modelValue'],
      setup:
        (p, { attrs, emit }) =>
        () =>
          h('input', {
            ...attrs,
            type: 'checkbox',
            checked: p.modelValue,
            disabled: p.disabled,
            'aria-label': p.label,
            onChange: (e) => emit('update:modelValue', e.target.checked),
          }),
    },
    Field: {
      props: ['modelValue', 'label', 'type', 'options', 'disabled'],
      emits: ['update:modelValue'],
      setup:
        (p, { attrs, emit }) =>
        () =>
          p.type === 'select'
            ? h(
                'select',
                {
                  ...attrs,
                  value: p.modelValue,
                  onChange: (e) => emit('update:modelValue', e.target.value),
                },
                (p.options || []).map((o) =>
                  h('option', { value: o.value }, o.label),
                ),
              )
            : h('input', { ...attrs, value: p.modelValue }),
    },
  }
})

import ChatReadingSettings from '@/components/doco/inbox/ChatReadingSettings.vue'

const flush = async () => {
  for (let i = 0; i < 8; i++) {
    await Promise.resolve()
    await nextTick()
  }
}

const line = (linea, extra = {}) => ({
  provider: 'WhatsApp',
  linea,
  nombre: linea,
  numero: '',
  leer: true,
  acuse_al_instante: false,
  ...extra,
})

const AJUSTES = {
  lineas: [line('Ventas', { numero: '+52 669 000 0270' }), line('Taller')],
  revisan: ['Accounts User'],
  siempre: ['System Manager'],
  aviso_a: 'conversacion',
  limite_diario: 500,
  minutos_para_persona: 30,
  linea_caja: '',
  cuentas: [
    {
      bank_account: 'BBVA',
      nombre: 'BBVA Débito',
      banco: 'BBVA',
      clabe: true,
      recibe: true,
    },
    {
      bank_account: 'Caja Ahorro',
      nombre: 'Caja de ahorro',
      banco: 'Banco Local',
      clabe: false,
      recibe: false,
    },
  ],
  roles: ['Accounts User', 'System Manager'],
  vision: true,
  puede_cambiar: true,
}

describe('chat reading settings', () => {
  let host, app
  async function mount(data) {
    state.call.mockResolvedValueOnce(data)
    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp({ render: () => h(ChatReadingSettings) })
    app.mount(host)
    await flush()
  }
  beforeEach(() => state.call.mockReset())
  afterEach(() => {
    app?.unmount()
    host?.remove()
  })

  it('the register line: picked among the WhatsApp lines that read', async () => {
    await mount(AJUSTES)
    const select = host.querySelector('[data-chat-reading-caja]')
    expect([...select.options].map((o) => o.textContent)).toEqual([
      'Automática',
      'Ventas (+52 669 000 0270)',
      'Taller',
    ])
    state.call.mockResolvedValue({ ...AJUSTES, linea_caja: 'Ventas' })
    select.value = 'Ventas'
    select.dispatchEvent(new Event('change'))
    await flush()
    expect(state.call).toHaveBeenLastCalledWith(
      'doco.docoutils.comprobantes_pago.api.guardar_ajustes_lectura',
      { cambios: JSON.stringify({ linea_caja: 'Ventas' }) },
    )
  })

  it('one reading line needs no choice', async () => {
    await mount({ ...AJUSTES, lineas: [line('Ventas')] })
    expect(host.querySelector('[data-chat-reading-caja]')).toBeNull()
  })

  it('an account without a CLABE is switched to receive; one with a CLABE already does', async () => {
    await mount(AJUSTES)
    const [clabe, otra] = host.querySelectorAll('[data-chat-reading-recibe]')
    expect(clabe.disabled).toBe(true)
    expect(clabe.checked).toBe(true)
    expect(otra.disabled).toBe(false)
    state.call.mockResolvedValue(AJUSTES)
    otra.checked = true
    otra.dispatchEvent(new Event('change'))
    await flush()
    expect(state.call).toHaveBeenLastCalledWith(
      'doco.docoutils.comprobantes_pago.api.guardar_ajustes_lectura',
      {
        cambios: JSON.stringify({
          cuentas: [{ bank_account: 'Caja Ahorro', recibe: true }],
        }),
      },
    )
  })
})
