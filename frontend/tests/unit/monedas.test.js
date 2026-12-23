import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  appears,
  at,
  click,
  mountPage,
  refusal,
  sent,
  serve,
  settle,
  text,
  write,
} from './helpers/planeacion.js'
import Monedas from '@/pages/Monedas.vue'
import { rateAge } from '@/components/bancos/planeacion/monedas'

const { call, toast } = vi.hoisted(() => ({
  call: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}))
vi.mock('frappe-ui', () => ({ call: (...args) => call(...args), toast }))

const READ = 'resumen_monedas'
const SAVE = 'guardar_tipo_cambio'
const rate = (from_currency, exchange_rate, date = '2026-12-22') => ({
  from_currency,
  to_currency: 'MXN',
  exchange_rate,
  date,
})
function held(account, currency, balance, booked, now, over = {}) {
  const worth = now ? balance * now : booked
  return {
    account,
    account_name: account,
    account_type: 'Bank',
    party: null,
    currency,
    foreign_balance: balance,
    booked_rate: booked / balance,
    booked_base_balance: booked,
    revalued_base_balance: worth,
    unrealized_gain_loss: worth - booked,
    has_rate: Boolean(now),
    ...over,
  }
}
function shop(over = {}) {
  return {
    company: 'Grupo Demo',
    company_currency: 'MXN',
    companies: ['Grupo Demo'],
    as_of_date: '2026-12-22',
    currencies: [
      { code: 'EUR', name: 'EUR' },
      { code: 'USD', name: 'USD' },
    ],
    rates: [rate('EUR', 20), rate('USD', 18), rate('CAD', 13)],
    exposures: [
      held('Euros', 'EUR', 10, 190, 20),
      held('Dólares', 'USD', 100, 1700, 18),
      held('Proveedor', 'USD', -50, -875, 18, { party: 'Acme' }),
    ],
    capabilities: { edit_rate: true, revalue: true },
    ...over,
  }
}

describe('Monedas', () => {
  let page
  const open = async (answers) => {
    serve(call, answers)
    page = await mountPage(Monedas, {
      name: 'BancosMonedas',
      path: '/bancos/monedas',
    })
  }
  const group = (code) => document.querySelector(`[data-moneda="${code}"]`)
  beforeEach(() => {
    call.mockReset()
    toast.success.mockReset()
    toast.error.mockReset()
  })
  afterEach(() => page?.unmount())

  it('says what it holds and what the books still miss, by currency', async () => {
    await open({ [READ]: shop() })
    expect(text(at('monedas-respuesta'))).toBe(
      'You hold $1,100 in other currencies',
    )
    expect(text(at('monedas-detalle'))).toBe(
      'That is $85 more than your books say',
    )
    // each currency once: the biggest first, the one with only a rate last
    expect(
      [...document.querySelectorAll('[data-moneda]')].map(
        (node) => node.dataset.moneda,
      ),
    ).toEqual(['USD', 'EUR', 'CAD'])
    expect(text(group('USD'))).toContain('USD 50.00')
    expect(text(group('USD'))).toContain('Acme')
  })

  it('shows a new rate at the tap, with what it changes', async () => {
    let finish
    await open({
      [READ]: shop(),
      [SAVE]: () => new Promise((done) => (finish = () => done({}))),
    })
    await click(document.querySelector('[data-edit-rate="USD"]'))
    await appears('input-rate-value')
    await write('input-rate-value', '20')
    expect(text(at('rate-effect'))).toBe('Your USD 50.00 become $1,000')
    await click('btn-confirm-rate')
    // the server has not answered yet
    expect(text(at('monedas-respuesta'))).toBe(
      'You hold $1,200 in other currencies',
    )
    expect(sent(call, SAVE)[0]).toMatchObject({
      from_currency: 'USD',
      to_currency: 'MXN',
      exchange_rate: 20,
      date: '2026-12-22',
    })
    finish()
    await settle()
    expect(sent(call, READ)).toHaveLength(2)
  })

  it('puts the old rate back when the server refuses, and says why', async () => {
    await open({
      [READ]: shop(),
      [SAVE]: refusal('Ese día está cerrado.', { status: 417 }),
    })
    await click(document.querySelector('[data-edit-rate="USD"]'))
    await appears('input-rate-value')
    await write('input-rate-value', '20')
    await click('btn-confirm-rate')
    expect(text(at('monedas-respuesta'))).toBe(
      'You hold $1,100 in other currencies',
    )
    expect(toast.error).toHaveBeenCalledWith('Ese día está cerrado.')
  })

  it('refuses a rate of zero in the field, before any request', async () => {
    await open({ [READ]: shop() })
    await click('btn-actualizar-tc')
    await appears('input-rate-value')
    await click('btn-confirm-rate')
    expect(document.body.textContent).toContain('Choose a currency first.')
    await write('input-rate-currency', 'EUR')
    await write('input-rate-value', '0')
    await click('btn-confirm-rate')
    expect(document.body.textContent).toContain('Write a rate above zero.')
    expect(sent(call, SAVE)).toHaveLength(0)
  })

  it('books the difference of the balances that have a rate', async () => {
    const own = shop()
    own.rates = own.rates.filter((row) => row.from_currency !== 'EUR')
    own.exposures[0] = held('Euros', 'EUR', 10, 190, null)
    await open({
      [READ]: own,
      revaluar_monedas: { net_fx_impact: 75, voucher_name: 'ERR-1' },
    })
    expect(text(group('EUR'))).toContain('Its rate is missing')
    await click('btn-revaluar-saldos')
    expect(text(await appears('reval-preview'))).not.toContain('Euros')
    await click('btn-confirm-reval')
    expect(sent(call, 'revaluar_monedas')).toEqual([
      {
        company: 'Grupo Demo',
        posting_date: '2026-12-22',
        request_id: expect.any(String),
      },
    ])
    expect(toast.success).toHaveBeenCalledWith('Booked +$75.00 in ERR-1')
  })

  it('has nothing to book when the books already agree', async () => {
    await open({
      [READ]: shop({ exposures: [held('Dólares', 'USD', 100, 1800, 18)] }),
    })
    expect(text(at('monedas-detalle'))).toBe('Your books already say so.')
    expect(at('btn-revaluar-saldos')).toBeNull()
  })

  it('says so and nothing else to a shop with one currency', async () => {
    await open({ [READ]: shop({ rates: [], exposures: [] }) })
    expect(text(at('monedas-vacio'))).toContain('All your money is in MXN')
    expect(at('monedas-respuesta')).toBeNull()
  })

  it('gives a reader the figures without a pencil', async () => {
    await open({
      [READ]: shop({ capabilities: { edit_rate: false, revalue: false } }),
    })
    expect(at('monedas-respuesta')).not.toBeNull()
    expect(document.querySelector('[data-edit-rate]')).toBeNull()
    expect(at('btn-actualizar-tc')).toBeNull()
    expect(at('btn-revaluar-saldos')).toBeNull()
  })

  it('marks a rate older than a week', () => {
    const now = new Date('2026-12-22T18:00:00')
    expect(rateAge(rate('USD', 18, '2026-12-22'), now)).toMatchObject({
      words: 'today',
      stale: false,
    })
    expect(rateAge(rate('USD', 18, '2026-12-15'), now).stale).toBe(false)
    expect(rateAge(rate('USD', 18, '2026-12-10'), now).stale).toBe(true)
  })
})
