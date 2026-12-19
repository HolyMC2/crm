// The shop's currency and locale come from the boot (utils/tenantFormat.js):
// the same amounts and dates as a shop in Mexico, Colombia and the United
// States reads them, and a record in another currency than the shop's.
import { afterEach, describe, expect, it } from 'vitest'
import {
  currencySymbol,
  formatCurrency,
  formatCurrencyCompact,
  formatLocaleDate,
  formatLocaleDateTime,
  formatNumber,
  tenantCurrency,
  tenantLocale,
} from '@/utils/tenantFormat'
import { formatDate, formatMoney, formatMoneyCompact } from '@/utils/display'

const plain = (text) => text.replace(/[\u00a0\u202f]/g, ' ')

function shop({ currency, country, lang, books = {} } = {}) {
  window.sysdefaults = currency ? { currency, ...books } : {}
  window.country_code = country
  window.lang = lang
}

describe('tenantFormat', () => {
  const before = {
    sysdefaults: window.sysdefaults,
    country: window.country_code,
    lang: window.lang,
  }
  afterEach(() => {
    window.sysdefaults = before.sysdefaults
    window.country_code = before.country
    window.lang = before.lang
  })

  it('a shop in Mexico reads pesos in es-MX', () => {
    shop({ currency: 'MXN', country: 'MX' })
    expect(tenantCurrency()).toBe('MXN')
    expect(tenantLocale()).toBe('es-MX')
    expect(formatCurrency(1400)).toBe('$1,400.00')
    expect(formatCurrency(-1400.5)).toBe('-$1,400.50')
    expect(formatCurrency(1400, 'MXN', { decimals: 0 })).toBe('$1,400')
    expect(formatCurrencyCompact(1500000)).toBe('$1.5 M')
    expect(formatCurrencyCompact(12500)).toBe('$12.5 mil')
    expect(formatCurrencyCompact(-12500)).toBe('-$12.5 mil')
    expect(formatCurrencyCompact(9999)).toBe('$9,999')
    expect(formatNumber(1234567.5)).toBe('1,234,567.5')
    expect(currencySymbol()).toBe('$')
    expect(formatLocaleDate('2026-10-17T12:00:00')).toMatch(/17 oct/)
  })

  it('a shop in Colombia reads Colombian pesos in es-CO', () => {
    shop({ currency: 'COP', country: 'CO' })
    expect(tenantCurrency()).toBe('COP')
    expect(tenantLocale()).toBe('es-CO')
    expect(plain(formatCurrency(1400))).toBe('$ 1.400')
    expect(plain(formatCurrency(-1400))).toBe('-$ 1.400')
    expect(formatNumber(1234567.5)).toBe('1.234.567,5')
    expect(formatCurrencyCompact(12500)).toBe('$12,5 mil')
    expect(formatLocaleDate('2026-10-17T12:00:00')).toBe('17/10/2026')
    expect(
      formatLocaleDate('2026-10-17T12:00:00', {
        day: 'numeric',
        month: 'long',
      }),
    ).toBe('17 de octubre')
  })

  it('a shop in the United States reads dollars in en-US', () => {
    shop({ currency: 'USD', country: 'US' })
    expect(tenantCurrency()).toBe('USD')
    expect(tenantLocale()).toBe('en-US')
    expect(formatCurrency(1400)).toBe('$1,400.00')
    expect(formatNumber(1234567.5)).toBe('1,234,567.5')
    expect(formatLocaleDate('2026-10-17T12:00:00')).toBe('Oct 17, 2026')
    expect(plain(formatLocaleDateTime('2026-10-17T15:05:00'))).toBe(
      'Oct 17, 2026, 3:05 PM',
    )
  })

  it('a record in another currency keeps its code, in the shop’s numbers', () => {
    shop({ currency: 'MXN', country: 'MX' })
    expect(formatCurrency(12, 'USD')).toBe('USD 12.00')
    expect(formatCurrency(-12, 'usd')).toBe('-USD 12.00')
    expect(formatCurrencyCompact(12500, 'COP')).toBe('COP 12.5 mil')
    shop({ currency: 'COP', country: 'CO' })
    expect(formatCurrency(1400, 'MXN')).toBe('MXN 1.400,00')
    expect(formatCurrency(1400, 'USD')).toBe('USD 1.400,00')
    shop({ currency: 'USD', country: 'US' })
    expect(formatCurrency(1400, 'MXN')).toBe('MXN 1,400.00')
  })

  it('a record without a currency takes the shop’s', () => {
    shop({ currency: 'COP', country: 'CO' })
    for (const none of [undefined, null, ''])
      expect(plain(formatCurrency(5, none))).toBe('$ 5')
  })

  it('a currency keeps its own decimals unless the screen asks for others', () => {
    shop({ currency: 'CLP', country: 'CL' })
    expect(formatCurrency(1500)).toBe('$1.500')
    expect(formatCurrency(1500.6)).toBe('$1.501')
    expect(formatCurrency(1500, 'CLP', { decimals: 2 })).toBe('$1.500,00')
    shop({ currency: 'MXN', country: 'MX' })
    expect(formatCurrency(1.234, 'KWD')).toBe('KWD 1.234')
    expect(formatCurrency(1500, 'JPY')).toBe('JPY 1,500')
    expect(formatCurrency(1234.5, 'KWD', { decimals: 0 })).toBe('KWD 1,235')
    expect(formatCurrency(1400)).toBe('$1,400.00')
  })

  it('the shop’s own currency keeps the decimals its books keep', () => {
    shop({
      currency: 'COP',
      country: 'CO',
      books: { currency_precision: '', number_format: '#.###,##' },
    })
    expect(plain(formatCurrency(1400.4))).toBe('$ 1.400,40')
    expect(plain(formatCurrency(1400))).toBe('$ 1.400,00')
    expect(formatCurrency(1400.4, 'USD')).toBe('USD 1.400,40')
    expect(formatCurrency(1400.4, 'CLP')).toBe('CLP 1.400')
    shop({
      currency: 'COP',
      country: 'CO',
      books: { currency_precision: '0', number_format: '#.###,##' },
    })
    expect(plain(formatCurrency(1400.4))).toBe('$ 1.400,40')
    shop({ currency: 'CLP', country: 'CL', books: { number_format: '#.###' } })
    expect(formatCurrency(1500.6)).toBe('$1.501')
    shop({
      currency: 'MXN',
      country: 'MX',
      books: { currency_precision: '3', number_format: '#,###.##' },
    })
    expect(formatCurrency(12.3456)).toBe('$12.346')
    expect(formatCurrency(12.3456, 'MXN', { decimals: 0 })).toBe('$12')
    shop({
      currency: 'MXN',
      country: 'MX',
      books: { currency_precision: '2', number_format: '#,###.##' },
    })
    expect(formatCurrency(1400)).toBe('$1,400.00')
  })

  it('half a cent rounds away from zero, as the books and the phone do', () => {
    shop({ currency: 'MXN', country: 'MX' })
    expect(formatCurrency(163.445)).toBe('$163.45')
    expect(formatCurrency(1.005)).toBe('$1.01')
    expect(formatCurrency(-2.675)).toBe('-$2.68')
    expect(formatCurrency(10.235, 'USD')).toBe('USD 10.24')
    expect(formatCurrency(1399.5, 'MXN', { decimals: 0 })).toBe('$1,400')
    expect(formatCurrency(1e-7)).toBe('$0.00')
  })

  it('no amount reads as a dash, and zero as zero', () => {
    shop({ currency: 'MXN', country: 'MX' })
    for (const none of [null, undefined, '', NaN, 'abc', Infinity]) {
      expect(formatCurrency(none)).toBe('—')
      expect(formatCurrencyCompact(none)).toBe('—')
    }
    expect(formatCurrency(0)).toBe('$0.00')
    expect(formatCurrency('0')).toBe('$0.00')
    expect(formatCurrency(-0.001)).toBe('$0.00')
    expect(formatCurrencyCompact(0)).toBe('$0')
    expect(formatNumber(0)).toBe('0')
    for (const none of [null, undefined, '', NaN]) {
      expect(formatNumber(none)).toBe('')
      expect(formatLocaleDate(none)).toBe('')
      expect(formatLocaleDateTime(none)).toBe('')
    }
    expect(formatLocaleDate('not a date')).toBe('')
  })

  it('a boot without a currency shows the number and names none', () => {
    shop({ country: 'CO' })
    expect(tenantCurrency()).toBe('')
    expect(formatCurrency(1400)).toBe('1.400,00')
    expect(formatCurrencyCompact(12500)).toBe('12,5 mil')
    expect(currencySymbol()).toBe('')
    expect(formatCurrency(12, 'USD')).toBe('USD 12,00')
  })

  it('a boot without a country reads the session language, then the browser', () => {
    shop({ currency: 'USD', lang: 'pt_BR' })
    expect(tenantLocale()).toBe('pt-BR')
    shop({ currency: 'USD', country: 'not a country', lang: 'es' })
    expect(tenantLocale()).toBe('es')
    shop({ currency: 'USD' })
    expect(tenantLocale()).toBe(
      Intl.NumberFormat.supportedLocalesOf(navigator.language)[0],
    )
  })

  it('a currency the runtime does not know still reads', () => {
    shop({ currency: 'MXN', country: 'MX' })
    expect(formatCurrency(5, 'not money')).toBe('NOT MONEY 5.00')
    shop({ currency: '???', country: 'MX' })
    expect(formatCurrency(5)).toBe('??? 5.00')
    expect(currencySymbol()).toBe('???')
  })

  it('the display helpers read the shop’s currency and locale', () => {
    const now = new Date(2026, 10, 1)
    shop({ currency: 'COP', country: 'CO' })
    expect(plain(formatMoney(1400))).toBe('$ 1.400')
    expect(formatMoney(1400, 'MXN')).toBe('MXN 1.400,00')
    expect(formatMoneyCompact(2300000)).toBe('$2,3 M')
    shop({ currency: 'USD', country: 'US' })
    expect(formatDate('2025-10-17', { now, relative: false })).toBe(
      'Oct 17 2025',
    )
    shop({ currency: 'MXN', country: 'MX' })
    expect(formatMoney(1400)).toBe('$1,400.00')
    expect(formatMoney(12, 'USD')).toBe('USD 12.00')
    expect(formatDate('2025-10-17', { now, relative: false })).toBe(
      '17 oct 2025',
    )
  })
})
