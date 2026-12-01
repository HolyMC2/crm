import { describe, expect, it } from 'vitest'
import {
  decisionText,
  linkLabel,
  modes,
  productCards,
  providerIcon,
  providerLabel,
  reservedChips,
  toolLimits,
} from '@/components/asistente/clientes'

describe('asistente para clientes', () => {
  it('offers the three ways a reply reaches the customer, automatic as a trial', () => {
    expect(modes.map((m) => m.value)).toEqual([
      'borrador',
      'informativo',
      'automatico',
    ])
    expect(modes.find((m) => m.value === 'automatico').trial).toBe(true)
    expect(modes[0].label).toBe('Todo pasa por revisión')
  })

  it('names each channel in the worker words', () => {
    expect(providerLabel('Webchat')).toBe('Chat de la tienda')
    expect(providerIcon('WhatsApp')).toBe('lucide-message-circle')
    expect(providerIcon('Otro')).toBe('lucide-message-circle')
  })

  it('says what a test reply would do', () => {
    expect(decisionText({ decision: 'send' })).toBe('Saldría sola.')
    expect(decisionText({ decision: 'handoff' })).toBe(
      'Pasaría con una persona del equipo.',
    )
    expect(
      decisionText({ decision: 'review', reason: 'ungrounded:$700' }),
    ).toBe('Esperaría revisión: $700 no salió de una herramienta.')
    expect(decisionText({ decision: 'review', reason: 'borrador' })).toBe(
      'Esperaría revisión de un gerente.',
    )
    expect(decisionText({ decision: 'quiet', reason: 'agent' })).toBe(
      'No contestaría: el cliente solo cerró la plática.',
    )
  })

  it('says what a tool lacks on this shop, and nothing for the rest', () => {
    const tools = [
      { name: 'shop_facts', label: 'Datos del negocio', available: true },
      {
        name: 'product_hold',
        label: 'Apartar productos',
        available: false,
        blocker: 'Para apartar, enciende la venta en línea de la tienda.',
      },
      {
        name: 'repair_payment',
        label: 'Cobrar en línea',
        available: true,
        note: 'Sin pagos en línea: dice el saldo y que se paga en la tienda.',
      },
    ]
    expect(toolLimits(tools)).toEqual([
      {
        name: 'product_hold',
        label: 'Apartar productos',
        text: 'Para apartar, enciende la venta en línea de la tienda.',
        off: true,
      },
      {
        name: 'repair_payment',
        label: 'Cobrar en línea',
        text: 'Sin pagos en línea: dice el saldo y que se paga en la tienda.',
        off: false,
      },
    ])
    expect(toolLimits(undefined)).toEqual([])
  })
})

describe('product cards', () => {
  it('shows a product page as the shop domain and path', () => {
    expect(linkLabel('https://www.tienda.example/producto/FUN%20A15')).toBe(
      'tienda.example/producto/FUN A15',
    )
    expect(linkLabel('no es un enlace')).toBe('no es un enlace')
  })

  it('keeps at most three cards with a title, nothing else', () => {
    const card = { title: 'Funda A15', detail: '$150.00 — Disponible' }
    expect(
      productCards([card, { title: ' ' }, null, card, card, card]),
    ).toEqual([card, card, card])
    expect(productCards(undefined)).toEqual([])
  })
})

describe('what the assistant never says', () => {
  it('says a held test reply names something reserved', () => {
    expect(
      decisionText({ decision: 'review', reason: 'reservado:«UnlockTool»' }),
    ).toBe('Esperaría revisión: menciona «UnlockTool».')
  })

  it('shows one chip per kind the shop already keeps, none when empty', () => {
    const chips = reservedChips({
      terms: '',
      auto: {
        supplier: { label: 'proveedores', count: 28, examples: ['A', 'B'] },
        tool: { label: 'herramientas', count: 23, examples: ['UnlockTool'] },
        method: { label: 'métodos', count: 0, examples: [] },
      },
    })
    expect(chips).toEqual([
      { kind: 'supplier', text: '28 proveedores', examples: 'A, B' },
      { kind: 'tool', text: '23 herramientas', examples: 'UnlockTool' },
    ])
    expect(reservedChips(null)).toEqual([])
  })
})
