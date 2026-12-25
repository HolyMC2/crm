import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, ref } from 'vue'

// «Cobrar» in a conversation: what the customer owes, only the ways the shop has
// working, the server's facts locked under the words, and one charge per send. And the
// line under a sent link: what the customer did with it.

const state = vi.hoisted(() => ({ handler: () => null, calls: [], push: null }))

vi.mock('frappe-ui', async () => ({
  call: vi.fn((method, args) => {
    const name = method.split('.').pop()
    state.calls.push([name, args])
    return Promise.resolve().then(() => state.handler(name, args))
  }),
  toast: { success: vi.fn(), error: vi.fn() },
  Button: {
    props: ['label', 'disabled', 'loading'],
    emits: ['click'],
    template:
      '<button :disabled="disabled" @click="$emit(\'click\')">{{ label }}</button>',
  },
}))
vi.mock('vue-router', () => ({
  useRouter: () => ({ push: (to) => (state.push = to) }),
}))
vi.mock('@/utils/crmCapabilities', () => ({ addonAvailable: { value: true } }))
vi.mock('@/stores/global', () => ({
  globalStore: () => ({ $socket: { on: vi.fn(), off: vi.fn() } }),
}))
vi.mock('@/components/ui', () => ({
  chipClass: () => 'chip',
  EmptyState: { props: ['title'], template: '<p>{{ title }}</p>' },
  BottomSheet: {
    props: ['open'],
    template:
      '<div v-if="open" role="dialog"><slot /><slot name="actions" /></div>',
  },
}))

import CobrarSheet from '@/components/Composer/CobrarSheet.vue'
import LinkProgress from '@/components/chat/LinkProgress.vue'
import { linkIn, progressWords } from '@/components/chat/linkProgress'

const ORDER = {
  doctype: 'Sales Order',
  name: 'SO-1',
  etiqueta: 'Pedido SO-1',
  estado: 'payable',
  monto_texto: '$ 1,250.00',
  abonado_texto: '',
  facturas: [],
}
const QUOTE = {
  ...ORDER,
  doctype: 'Quotation',
  name: 'QTN-1',
  etiqueta: 'Cotización QTN-1',
  estado: 'unsigned',
}
const transfer = {
  forma: 'transferencia',
  etiqueta: 'Transferencia',
  detalle: 'BBVA',
  estado: 'ready',
  texto: 'Hola Ana, estos son los datos.',
  motivo: '',
  datos: [
    { clave: 'monto', label: 'Monto', value: '$ 1,250.00' },
    { clave: 'cuenta', label: 'CLABE', value: '012180000000000012' },
    { clave: 'concepto', label: 'Concepto', value: 'SO 1' },
  ],
}
const mp = {
  ...transfer,
  forma: 'mercadopago',
  etiqueta: 'Mercado Pago',
  detalle: 'Tarjeta, OXXO o transferencia',
  texto: 'Hola Ana, puedes pagar aquí.',
  datos: transfer.datos.slice(0, 1),
}
const WAYS = (over = {}) => ({
  estado: 'payable',
  monto_texto: '$ 1,250.00',
  confirma: false,
  formas: [mp, transfer],
  faltan: [],
  cuentas: [],
  pedir_a: [],
  ...over,
})
const CATALOG = {
  channels: [
    {
      value: 'whatsapp',
      label: 'WhatsApp',
      available: true,
      recipients: ['5216690000000'],
      window_open: true,
    },
    { value: 'email', label: 'Correo', available: false, reason: 'Sin correo' },
  ],
}

let app, el
const flush = async () => {
  for (let i = 0; i < 5; i++) {
    await new Promise((r) => setTimeout(r, 0))
    await nextTick()
  }
}
const $ = (sel) => el.querySelector(sel)
const id = (name) => $(`[data-testid="${name}"]`)
const called = (name) => state.calls.filter(([m]) => m === name)

function draw(component, props = {}) {
  el = document.createElement('div')
  document.body.append(el)
  const open = ref(true)
  const events = []
  app = createApp({
    render: () =>
      h(component, {
        open: open.value,
        'onUpdate:open': (v) => (open.value = v),
        onSent: (r) => events.push(['sent', r]),
        onPage: (n) => events.push(['page', n]),
        ...props,
      }),
  })
  app.config.globalProperties.__ = globalThis.__
  app.mount(el)
  return { open, events }
}
const sheet = (props) =>
  draw(CobrarSheet, { deal: 'DEAL-1', catalog: CATALOG, ...props })

beforeEach(() => {
  state.calls.length = 0
  state.push = null
})
afterEach(() => {
  app?.unmount()
  el?.remove()
  app = null
})

describe('Cobrar', () => {
  const server =
    ({ owed = [ORDER], ways = WAYS(), send } = {}) =>
    (name) => {
      if (name === 'adeudos') return { documentos: owed }
      if (name === 'formas' || name === 'elegir_cuenta') return ways
      if (name === 'send_charge') return send ? send() : { sent: ['WA-1'] }
      return null
    }

  it('sends the way picked with the words, and never an amount or an account of its own', async () => {
    state.handler = server()
    const { open, events } = sheet({ recipient: '5216691111111' })
    await flush()
    expect(id('cobrar-texto').value).toBe('Hola Ana, puedes pagar aquí.')
    $('[data-forma="transferencia"]').click()
    await nextTick()
    expect(id('cobrar-texto').value).toBe('Hola Ana, estos son los datos.')
    expect(id('cobrar-datos').textContent).toContain('012180000000000012')
    id('cobrar-enviar').click()
    await flush()
    const [, args] = called('send_charge')[0]
    expect(args).toMatchObject({
      reference_name: 'DEAL-1',
      docname: 'SO-1',
      way: 'transferencia',
      channel: 'whatsapp',
      to: '5216691111111',
      text: 'Hola Ana, estos son los datos.',
    })
    expect(JSON.stringify(args)).not.toMatch(/1,250|0121800/)
    expect(open.value).toBe(false)
    expect(events[0][0]).toBe('sent')
  })

  it('a lost answer is tried again as the same charge', async () => {
    let n = 0
    state.handler = server({
      send: () => {
        if (!n++) throw new TypeError('Failed to fetch')
        return { sent: ['WA-1'], again: true }
      },
    })
    const { open } = sheet()
    await flush()
    id('cobrar-enviar').click()
    await flush()
    expect(open.value).toBe(true)
    expect(id('cobrar-motivo').textContent).toContain(
      'no se le cobra dos veces',
    )
    id('cobrar-enviar').click()
    await flush()
    const ids = called('send_charge').map(([, a]) => a.request_id)
    expect(ids).toHaveLength(2)
    expect(ids[0]).toBe(ids[1])
    expect(open.value).toBe(false)
  })

  it('a refusal keeps the sheet and says why', async () => {
    state.handler = server({
      send: () => {
        throw Object.assign(new Error('x'), {
          status: 417,
          messages: ['La cuenta va sola: quítala del texto.'],
        })
      },
    })
    const { open } = sheet()
    await flush()
    id('cobrar-enviar').click()
    await flush()
    expect(open.value).toBe(true)
    expect(id('cobrar-motivo').textContent).toContain('quítala del texto')
  })

  it('a quote nobody accepted leads to its page, not to a charge', async () => {
    state.handler = server({ owed: [QUOTE] })
    const { open, events } = sheet()
    await flush()
    expect(called('formas')).toHaveLength(0)
    expect(id('cobrar-enviar').disabled).toBe(true)
    id('cobrar-sin-firma').querySelector('button').click()
    await nextTick()
    expect(events).toEqual([['page', 'QTN-1']])
    expect(open.value).toBe(false)
  })

  it('a way that is missing says why with the way to fix it; without any, who to ask', async () => {
    state.handler = server({
      ways: WAYS({
        formas: [transfer],
        faltan: [
          {
            forma: 'mercadopago',
            etiqueta: 'Mercado Pago',
            motivo: 'no está conectado.',
            ruta: '/crm/bancos',
          },
        ],
      }),
    })
    sheet()
    await flush()
    const missing = $('[data-falta="mercadopago"]')
    expect(missing.textContent).toContain('no está conectado')
    missing.querySelector('button').click()
    expect(state.push).toBe('/bancos')
    app.unmount()
    el.remove()
    state.handler = server({
      ways: WAYS({ formas: [], pedir_a: ['Marta', 'Luis'] }),
    })
    sheet()
    await flush()
    expect(id('cobrar-sin-formas').textContent).toContain('Marta, Luis')
    expect(id('cobrar-enviar').disabled).toBe(true)
  })

  it('a way already open on the other side is shown, not offered', async () => {
    state.handler = server({
      ways: WAYS({
        formas: [
          { ...mp, estado: 'unavailable', motivo: 'OXXO ya está abierto.' },
          transfer,
        ],
      }),
    })
    sheet()
    await flush()
    expect($('[data-forma="mercadopago"]').disabled).toBe(true)
    expect($('[data-forma="transferencia"]').getAttribute('aria-checked')).toBe(
      'true',
    )
  })

  it('past the 24 hours of WhatsApp nothing goes out to be refused', async () => {
    state.handler = server()
    sheet({
      catalog: {
        channels: [{ ...CATALOG.channels[0], window_open: false }],
      },
    })
    await flush()
    expect(id('cobrar-enviar').disabled).toBe(true)
    expect(el.textContent).toContain('Pasaron 24 horas')
  })
})

describe('the line under a sent link', () => {
  const link = 'a1'.repeat(32)

  it('finds the customer’s link in a message', () => {
    expect(linkIn(`Hola\n\nhttps://tienda.mx/f/${link}`)).toBe(link)
    expect(linkIn(`https://tienda.mx/pagar/${link} gracias`)).toBe(link)
    expect(linkIn(`https://tienda.mx/f/${link}ff`)).toBe('')
    expect(linkIn('https://tienda.mx/f/corto')).toBe('')
  })

  it('says each step, with amounts only when the server gives them', () => {
    const steps = (row) => progressWords(row).steps.map((s) => s.label)
    expect(
      steps({ hechos: ['abrio', 'firmo', 'pago'], pagado: '$ 100.00' }),
    ).toEqual(['Abrió', 'Firmó', 'Pagó $ 100.00'])
    expect(steps({ hechos: ['abrio', 'pago'], pagado: '' })).toEqual([
      'Abrió',
      'Pagó',
    ])
    expect(
      steps({ hechos: ['abono'], pagado: '$ 40.00', falta: '$ 60.00' }),
    ).toEqual(['Abonó $ 40.00, faltan $ 60.00'])
    expect(progressWords({ hechos: ['sin_abrir'] }).said).toBe('Sin abrir')
    expect(progressWords({ hechos: ['abrio', 'no_acepto'] }).tone).toBe('bad')
    expect(progressWords(null)).toBeNull()
  })

  it('reads every link on screen in one call', async () => {
    const other = 'b2'.repeat(32)
    state.handler = (name) =>
      name === 'seguimiento'
        ? {
            enlaces: {
              [link]: { hechos: ['abrio'], pagado: '', falta: '' },
            },
          }
        : null
    draw({
      render: () =>
        h('div', [
          h(LinkProgress, { deal: 'DEAL-1', link }),
          h(LinkProgress, { deal: 'DEAL-1', link: other }),
        ]),
    })
    await vi.waitFor(() => expect(id('link-progress')).toBeTruthy())
    expect(called('seguimiento')).toHaveLength(1)
    expect(JSON.parse(called('seguimiento')[0][1].links)).toEqual([link, other])
    // a link the server says nothing of stays as it was
    expect(el.querySelectorAll('[data-testid="link-progress"]')).toHaveLength(1)
  })
})
