import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  all,
  appears,
  at,
  button,
  click,
  mountPage,
  refusal,
  sent,
  serve,
  settle,
  text,
  write,
} from './helpers/planeacion.js'
import Flujo13Semanas from '@/pages/Flujo13Semanas.vue'

const { call } = vi.hoisted(() => ({ call: vi.fn() }))
vi.mock('frappe-ui', () => ({
  call: (...args) => call(...args),
  toast: { success: vi.fn(), error: vi.fn() },
}))

const FORECAST = 'obtener_flujo_13_semanas'
const OVERDUE = 'resumen_cartera_dunning'
const day = (n) => new Date(Date.UTC(2026, 5, 1 + n)).toISOString().slice(0, 10)

/** Thirteen weeks from `[in, out]` pairs; a missing pair is a week with nothing due. */
function forecast(start, pairs, over = {}) {
  let balance = start
  const semanas = Array.from({ length: 13 }, (_, i) => {
    const [ins, outs] = pairs[i] || [0, 0]
    const opening = balance
    balance += ins - outs
    return {
      week_index: i + 1,
      week_start: day(i * 7),
      week_end: day(i * 7 + 6),
      inflows_total: ins,
      outflows_total: outs,
      opening_balance: opening,
      closing_balance: balance,
    }
  })
  const sum = (at_) =>
    pairs.reduce((all_, pair) => all_ + (pair?.[at_] || 0), 0)
  return {
    company: 'Grupo Demo',
    companies: ['Grupo Demo'],
    currency: 'MXN',
    weeks_count: 13,
    saldo_inicial: start,
    entradas_13s: sum(0),
    salidas_13s: sum(1),
    saldo_final_13s: balance,
    vencido_cobrar: 1200,
    vencido_pagar: 0,
    runway_semanas: null,
    cuentas_efectivo: [
      { account: 'A', balance: 4000 },
      { account: 'B', balance: 1000 },
      { account: 'C', balance: 0 },
    ],
    semanas,
    ...over,
  }
}
const steady = Array.from({ length: 13 }, () => [1000, 900])

function overdue(levels = { nivel_1: 1, nivel_3: 1 }) {
  return {
    niveles: ['nivel_1', 'nivel_2', 'nivel_3', 'nivel_4'].map((key) => ({
      key,
      short_label: key,
      count: levels[key] || 0,
    })),
    resumen: { total_facturas: 2, totales_por_moneda: { MXN: 1200 } },
    terceros: [
      {
        party: 'CUST-A',
        party_name: 'Ferretería Norte',
        party_type: 'Customer',
        currency: 'MXN',
        mobile: '6560000000',
        total_overdue: 1200,
        invoice_count: 2,
        max_days_overdue: 35,
        nivel: 'nivel_3',
        nivel_label: 'Aviso formal (30d)',
        facturas: [
          { name: 'SINV-1', due_date: '2026-05-27', outstanding_amount: 800 },
          { name: 'SINV-2', due_date: '2026-06-22', outstanding_amount: 400 },
        ],
      },
    ],
    modos_pago: [],
    permisos: { crear_pago: true },
  }
}

describe('Flujo a 13 semanas', () => {
  let page
  const open = async (answers, query) => {
    serve(call, { [OVERDUE]: overdue(), ...answers })
    page = await mountPage(Flujo13Semanas, {
      name: 'Flujo13Semanas',
      path: '/bancos/flujo-13-semanas',
      query,
    })
  }

  beforeEach(() => {
    call.mockReset()
    localStorage.clear()
  })
  afterEach(() => page?.unmount())

  it('says how much is missing and which week it runs out', async () => {
    await open({
      [FORECAST]: forecast(5000, [
        [0, 3000],
        [0, 2500],
        [0, 1000],
        [9000, 0],
      ]),
    })
    expect(text(at('flujo-respuesta'))).toBe('The money runs out: $1,500 short')
    expect(text(at('flujo-detalle'))).toContain('8 jun')
    expect(text(at('flujo-detalle'))).toContain('15 jun')
    expect(all('flujo-bar').map((bar) => bar.dataset.status)).toEqual([
      'ok',
      'short',
      'short',
      ...Array(10).fill('ok'),
    ])
  })

  it('does not promise thirteen weeks on what is due in the first', async () => {
    await open({ [FORECAST]: forecast(5000, [[1200, 0]]) })
    expect(text(at('flujo-detalle'))).toContain('nothing falls due after 7 jun')
    // the twelve quiet weeks are one row, not twelve
    const rows = all('flujo-row')
    expect(rows).toHaveLength(2)
    expect(text(rows[1])).toContain('8 jun – 30 ago')
  })

  it('shows one week on a tap and all of them on the second', async () => {
    await open({ [FORECAST]: forecast(5000, steady) })
    expect(text(at('flujo-inicio'))).toBe('$5,000.00')
    expect(text(at('flujo-semana'))).toContain('Today, in 2 accounts')
    await click(all('flujo-bar')[1])
    expect(text(at('flujo-inicio'))).toBe('$5,100.00')
    expect(text(at('flujo-final'))).toBe('$5,200.00')
    await click(all('flujo-bar')[1])
    expect(text(at('flujo-inicio'))).toBe('$5,000.00')
  })

  it('judges the cushion at once and remembers it for the next visit', async () => {
    await open({ [FORECAST]: forecast(5000, steady) })
    await click('flujo-colchon')
    await write('flujo-buffer-input', '5,350')
    await click('flujo-buffer-apply')
    expect(sent(call, FORECAST)).toHaveLength(1)
    expect(text(at('flujo-respuesta'))).toContain('below your cushion')
    expect(all('flujo-bar')[0].dataset.status).toBe('low')
    expect(all('flujo-bar')[4].dataset.status).toBe('ok')
    expect(at('flujo-buffer-line')).not.toBeNull()

    page.unmount()
    await open({ [FORECAST]: forecast(5000, steady) })
    expect(text(at('flujo-colchon'))).toContain('$5,350')
  })

  it('lists who owes, filters only by levels somebody is in, and opens the person', async () => {
    await open({
      [FORECAST]: forecast(5000, steady),
      preparar_recordatorio_cobro: { mensaje: 'Hola', deep_link: '#' },
    })
    expect(
      [...document.querySelectorAll('[data-chip]')].map((c) => c.dataset.chip),
    ).toEqual(['', 'nivel_1', 'nivel_3'])
    await click(document.querySelector('[data-chip="nivel_3"]'))
    expect(sent(call, OVERDUE).at(-1)).toEqual({
      tipo: 'cxc',
      nivel: 'nivel_3',
    })
    await click(button('You owe', at('cobranza-tipo-toggle')))
    expect(sent(call, OVERDUE).at(-1)).toEqual({ tipo: 'cxp', nivel: 'todos' })
    await click(button('Ferretería Norte'))
    expect(text(await appears('cobranza-drawer'))).toContain(
      'Aviso formal (30d)',
    )
  })

  it('hides the level chips when everyone is in one', async () => {
    await open({
      [FORECAST]: forecast(5000, steady),
      [OVERDUE]: overdue({ nivel_3: 2 }),
    })
    expect(document.querySelectorAll('[data-chip]')).toHaveLength(0)
  })

  it('tells a role that may not enter whom to ask, with nothing to retry', async () => {
    await open({ [FORECAST]: refusal('Pide a tu encargado acceso.') })
    const pane = document.querySelector('[data-pane-state="denied"]')
    expect(text(pane)).toContain('Pide a tu encargado acceso.')
    expect(pane.querySelector('button')).toBeNull()
  })

  it('offers to retry a read that broke, and reads again', async () => {
    let broken = true
    await open({
      [FORECAST]: () =>
        broken ? new TypeError('Failed to fetch') : forecast(5000, steady),
    })
    expect(text(document.querySelector('[data-pane-state="error"]'))).toContain(
      'Check your connection',
    )
    broken = false
    await click(button('Retry'))
    await settle()
    expect(at('flujo-respuesta')).not.toBeNull()
  })

  it('sends a shop with nothing recorded to its accounts', async () => {
    await open({
      [FORECAST]: forecast(0, [], { cuentas_efectivo: [], vencido_cobrar: 0 }),
    })
    expect(at('flujo-vacio')).not.toBeNull()
    await click(button('Open Banks'))
    expect(page.router.currentRoute.value.name).toBe('Bancos')
  })
})
