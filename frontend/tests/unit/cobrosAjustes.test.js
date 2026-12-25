import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

const mocks = vi.hoisted(() => ({
  calls: [],
  handler: () => null,
}))

vi.mock('frappe-ui', () => ({
  call: vi.fn((method, args) => {
    mocks.calls.push([method, args])
    return Promise.resolve().then(() => mocks.handler(method, args))
  }),
  Button: {
    props: ['label', 'disabled', 'loading', 'variant'],
    emits: ['click'],
    template:
      '<button type="button" :disabled="disabled || loading" @click="$emit(\'click\')">{{ label }}</button>',
  },
}))

vi.mock('vue-router', () => ({
  RouterLink: {
    props: ['to'],
    template: "<a :href=\"typeof to === 'string' ? to : ''\"><slot /></a>",
  },
}))

vi.mock('@/composables/breakpoint', async () => {
  const { ref } = await import('vue')
  return { isMobile: ref(false) }
})

vi.mock('@/components/ui', () => ({
  AppBar: {
    props: ['title'],
    template: '<header data-appbar>{{ title }}</header>',
  },
  EmptyState: {
    props: ['title', 'message', 'state'],
    template: '<div data-empty>{{ title }} {{ message }}</div>',
  },
  StatusChip: {
    props: ['label', 'tone'],
    template: '<span :data-tone="tone">{{ label }}</span>',
  },
  Segmented: {
    props: ['modelValue', 'options', 'label'],
    emits: ['update:modelValue'],
    template:
      '<div role="radiogroup"><button v-for="o in options" :key="o.value" type="button" :data-seg="o.value" @click="$emit(\'update:modelValue\', o.value)">{{ o.label }}</button></div>',
  },
}))

import CobrosAjustes from '@/pages/CobrosAjustes.vue'
import {
  activeMethodsCount,
  methodDisabled,
  nextCardsWith,
  nextCardsWithout,
  railStatus,
} from '@/components/dinero/cobrosAjustes'

function sampleState(overrides = {}) {
  return {
    rieles: [
      {
        clave: 'conekta',
        etiqueta: 'Conekta',
        instalado: true,
        conectado: true,
        motivo: '',
        metodos: [
          {
            clave: 'oxxo',
            etiqueta: 'Referencia OXXO',
            detalle: 'Para anticipos, apartados y crédito.',
            soportado: true,
            activo: false,
            motivo: '',
          },
          {
            clave: 'spei',
            etiqueta: 'Referencia SPEI (CLABE)',
            detalle: 'CLABE única por cobro.',
            soportado: true,
            activo: false,
            motivo: '',
          },
        ],
      },
      {
        clave: 'mercadopago',
        etiqueta: 'Mercado Pago',
        instalado: true,
        conectado: false,
        motivo: 'Conecta Mercado Pago primero.',
        metodos: [
          {
            clave: 'oxxo',
            etiqueta: 'Referencia OXXO',
            detalle: 'Para anticipos, apartados y crédito.',
            soportado: false,
            activo: false,
            motivo: 'Conecta Mercado Pago primero.',
          },
        ],
      },
      {
        clave: 'stripe',
        etiqueta: 'Stripe',
        instalado: true,
        conectado: true,
        motivo: '',
        metodos: [
          {
            clave: 'oxxo',
            etiqueta: 'Referencia OXXO',
            detalle: 'Para anticipos, apartados y crédito.',
            soportado: true,
            activo: false,
            motivo: '',
          },
          {
            clave: 'spei',
            etiqueta: 'Referencia SPEI (CLABE)',
            detalle: 'CLABE única por cobro.',
            soportado: false,
            activo: false,
            motivo: 'Activa transferencias en Stripe primero.',
          },
        ],
      },
    ],
    vigencia_horas: 72,
    pago_tardio: 'Revisar siempre',
    avisos_banco: {
      cuentas: 1,
      cuentas_con_avisos: 1,
      tarjetas: 1,
      activo: true,
    },
    transferencias: {
      cuentas: [
        {
          bank_account: 'Cuenta Principal',
          nombre: 'Cuenta Principal',
          banco: 'BBVA MEXICO',
          ultimos: '•9775',
          tarjetas: ['•0002'],
          tarjetas_completas: ['4000000000000002'],
        },
      ],
    },
    ...overrides,
  }
}

let app, el

function mountPage() {
  el = document.createElement('div')
  document.body.append(el)
  app = createApp({ render: () => h(CobrosAjustes) })
  app.config.globalProperties.__ = globalThis.__
  app.mount(el)
}

beforeEach(() => {
  mocks.calls.length = 0
  mocks.handler = () => sampleState()
})

afterEach(() => {
  app?.unmount()
  el?.remove()
  app = null
})

describe('cobrosAjustes pure helpers', () => {
  it('computes rail statuses, disabled rules, active count, and card edits', () => {
    const state = sampleState()
    expect(activeMethodsCount(state.rieles)).toBe(0)
    expect(railStatus(state.rieles[0])).toEqual({ key: 'off', tone: 'neutral' })
    expect(railStatus(state.rieles[1])).toEqual({
      key: 'disconnected',
      tone: 'warning',
    })
    expect(methodDisabled(state.rieles[0], state.rieles[0].metodos[0])).toBe(
      false,
    )
    expect(methodDisabled(state.rieles[2], state.rieles[2].metodos[1])).toBe(
      true,
    )
    expect(
      methodDisabled(state.rieles[2], {
        ...state.rieles[2].metodos[1],
        activo: true,
      }),
    ).toBe(false)
    expect(nextCardsWith(['4000000000000002'], '4000 0000 0000 0002')).toEqual([
      '4000000000000002',
    ])
    expect(
      nextCardsWithout(['4000000000000002', '4111111111111111'], 0),
    ).toEqual(['4111111111111111'])
  })
})

describe('CobrosAjustes page', () => {
  it('renders per-rail switches (default OFF), bank notices, and toggles a supported method', async () => {
    let current = sampleState()
    mocks.handler = (method, args) => {
      if (method.endsWith('.ajustes_cobros')) return current
      if (method.endsWith('.guardar_metodo_cobro')) {
        current = sampleState()
        const rail = current.rieles.find((r) => r.clave === args.riel)
        const item = rail.metodos.find((m) => m.clave === args.metodo)
        item.activo = Boolean(args.activo)
        return current
      }
      return current
    }

    mountPage()
    await vi.waitFor(() =>
      expect(el.querySelector('[data-cobros-rieles]')).toBeTruthy(),
    )

    expect(el.querySelector('[data-cobros-avisos]').textContent).toContain('1')
    const stripeOxxo = el.querySelector(
      '[data-cobros-metodo="stripe:oxxo"] [role="switch"]',
    )
    const stripeSpei = el.querySelector(
      '[data-cobros-metodo="stripe:spei"] [role="switch"]',
    )
    expect(stripeOxxo.getAttribute('aria-checked')).toBe('false')
    expect(stripeOxxo.disabled).toBe(false)
    expect(stripeSpei.disabled).toBe(true)

    stripeOxxo.click()
    await vi.waitFor(() =>
      expect(stripeOxxo.getAttribute('aria-checked')).toBe('true'),
    )

    const saveCall = mocks.calls.find(([m]) =>
      m.endsWith('.guardar_metodo_cobro'),
    )
    expect(saveCall[1]).toEqual({ riel: 'stripe', metodo: 'oxxo', activo: 1 })
  })

  it('reuses transfer-to-card seams to add and remove a receiving debit card', async () => {
    let cards = ['4000000000000002']
    mocks.handler = (method, args) => {
      if (method.endsWith('.ajustes_cobros')) return sampleState()
      if (method.endsWith('.guardar_tarjetas')) {
        cards = JSON.parse(args.numeros)
        return {
          cuentas: [
            {
              bank_account: 'Cuenta Principal',
              nombre: 'Cuenta Principal',
              banco: 'BBVA MEXICO',
              ultimos: '•9775',
              tarjetas: cards.map((c) => `•${c.slice(-4)}`),
              tarjetas_completas: cards,
            },
          ],
        }
      }
      return sampleState()
    }

    mountPage()
    await vi.waitFor(() =>
      expect(el.querySelector('[data-cobros-tarjeta="•0002"]')).toBeTruthy(),
    )

    // Add a valid 16-digit Luhn card (4111 1111 1111 1111)
    el.querySelector('[data-cobros-nueva-tarjeta="Cuenta Principal"]').click()
    await nextTick()
    const input = el.querySelector('[data-cobros-tarjeta-input]')
    input.value = '4111111111111111'
    input.dispatchEvent(new Event('input'))
    await nextTick()
    const saveBtn = el.querySelector('[data-cobros-guardar-tarjeta]')
    expect(saveBtn.disabled).toBe(false)
    saveBtn.click()

    await vi.waitFor(() =>
      expect(el.querySelector('[data-cobros-tarjeta="•1111"]')).toBeTruthy(),
    )

    // Two-tap remove on the first card
    const firstChip = el.querySelector('[data-cobros-tarjeta="•0002"]')
    firstChip.querySelector('button').click()
    await nextTick()
    el.querySelector('[data-cobros-quitar-tarjeta]').click()
    await vi.waitFor(() =>
      expect(el.querySelector('[data-cobros-tarjeta="•0002"]')).toBeFalsy(),
    )
    expect(cards).toEqual(['4111111111111111'])
  })

  it('shows server error message when toggling a method fails', async () => {
    mocks.handler = (method) => {
      if (method.endsWith('.ajustes_cobros')) return sampleState()
      if (method.endsWith('.guardar_metodo_cobro')) {
        throw Object.assign(new Error('failed'), {
          messages: ['Activa OXXO primero en tu cuenta.'],
        })
      }
      return sampleState()
    }

    mountPage()
    await vi.waitFor(() =>
      expect(
        el.querySelector('[data-cobros-metodo="conekta:oxxo"] [role="switch"]'),
      ).toBeTruthy(),
    )
    el.querySelector(
      '[data-cobros-metodo="conekta:oxxo"] [role="switch"]',
    ).click()
    await vi.waitFor(() =>
      expect(el.querySelector('[data-cobros-problema]').textContent).toContain(
        'Activa OXXO primero',
      ),
    )
  })
})
