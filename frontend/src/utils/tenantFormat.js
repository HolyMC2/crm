// The shop's currency and locale, and the formatters that read them. Both come
// from the boot: `sysdefaults.currency` (the company's currency) and
// `country_code` (System Settings' country), whose own locale numbers and dates
// read in. No code names a currency or a locale:
// scripts/verify-no-hardcoded-locale.mjs fails the build on one. A record in
// another currency passes its own code.

const boot = () => globalThis.window || {}

/** The shop's currency code («MXN», «COP»); '' when the boot names none. */
export function tenantCurrency() {
  return String(boot().sysdefaults?.currency || '').toUpperCase()
}

const locales = new Map()

/** The locale a country writes in: MX → «es-MX», US → «en-US»; undefined for an unknown code. */
function countryLocale(code) {
  const region = String(code || '').toUpperCase()
  if (!/^[A-Z]{2}$/.test(region)) return undefined
  try {
    const likely = new Intl.Locale(`und-${region}`).maximize()
    return likely.region === region
      ? `${likely.language}-${likely.region}`
      : undefined
  } catch {
    return undefined
  }
}

function supported(tag) {
  try {
    return Intl.NumberFormat.supportedLocalesOf(tag)[0]
  } catch {
    return undefined
  }
}

function resolve(key, find) {
  if (!locales.has(key)) locales.set(key, find())
  return locales.get(key)
}

/**
 * The BCP 47 locale numbers and dates read in: the shop's country's. A boot
 * without a country leaves the session's language, then the page's and the
 * browser's; `undefined` lets the runtime choose.
 */
export function tenantLocale() {
  const country = boot().country_code
  const home = country && resolve(`c:${country}`, () => countryLocale(country))
  if (home) return home
  const page = globalThis.document?.documentElement?.lang
  for (const tag of [boot().lang, page, globalThis.navigator?.language]) {
    const text = tag && String(tag).replace('_', '-')
    const locale = text && resolve(`t:${text}`, () => supported(text))
    if (locale) return locale
  }
  return undefined
}

const symbols = new Map()

function symbolOf(code, locale) {
  try {
    const parts = new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: code,
      currencyDisplay: 'narrowSymbol',
    }).formatToParts(0)
    return parts.find((part) => part.type === 'currency')?.value || code
  } catch {
    return code
  }
}

/** «$» for pesos, «€» for euros; the code itself when the runtime has no symbol. */
export function currencySymbol(
  currency = tenantCurrency(),
  locale = tenantLocale(),
) {
  const code = String(currency || '').toUpperCase()
  if (!code) return ''
  const key = `${locale}|${code}`
  if (!symbols.has(key)) symbols.set(key, symbolOf(code, locale))
  return symbols.get(key)
}

/** A number in the shop's locale: «1,234.5» in Mexico, «1.234,5» in Colombia. */
export function formatNumber(value, options = {}, locale = tenantLocale()) {
  const n = Number(value)
  if (value === null || value === undefined || value === '') return ''
  if (!Number.isFinite(n)) return ''
  return new Intl.NumberFormat(locale, options).format(n)
}

/** Half away from zero on the written decimal, as Intl and the books round: 163.445 → 163.45 (`toFixed` reads the binary 163.44499… and gives 163.44). */
function roundTo(n, decimals) {
  const shifted = Math.round(Number(`${Math.abs(n)}e${decimals}`))
  const abs = Number.isFinite(shifted)
    ? Number(`${shifted}e-${decimals}`)
    : Number(Math.abs(n).toFixed(decimals))
  return n < 0 ? -abs : abs
}

function homeMoney(abs, code, decimals, locale) {
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: code,
      currencyDisplay: 'narrowSymbol',
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    }).format(abs)
  } catch {
    return null
  }
}

const digits = new Map()

function ownDigits(code) {
  try {
    return new Intl.NumberFormat('en', {
      style: 'currency',
      currency: code,
    }).resolvedOptions().maximumFractionDigits
  } catch {
    return 2
  }
}

// The decimals each System Settings number format keeps, as Frappe reads them.
const FORMAT_DECIMALS = {
  '#,###.##': 2,
  '#.###,##': 2,
  '# ###.##': 2,
  '# ###,##': 2,
  "#'###.##": 2,
  '#, ###.##': 2,
  '#,##,###.##': 2,
  '#,###.###': 3,
  '#.###': 0,
  '#,###': 0,
  '#.########': 8,
}

/** The decimals the shop's books keep for its own currency, as the Desk rounds them: «Currency Precision», else the number format's; undefined when the boot names neither. */
function bookDigits() {
  const defaults = boot().sysdefaults || {}
  const precision = Number.parseInt(defaults.currency_precision, 10)
  if (precision > 0) return precision
  return FORMAT_DECIMALS[defaults.number_format]
}

/** The decimals a currency writes: the books' for the shop's own (a Colombian shop keeps its centavos), else the currency's own: 2 for dollars, 0 for Chilean pesos, 3 for Kuwaiti dinars; 2 for none or one the runtime does not know. */
function currencyDigits(code) {
  if (!code) return 2
  const books = code === tenantCurrency() ? bookDigits() : undefined
  if (books !== undefined) return books
  if (!digits.has(code)) digits.set(code, ownDigits(code))
  return digits.get(code)
}

/**
 * «$1,400.00» in the shop's own currency; another currency keeps its code
 * («USD 12.00»), so two currencies never read alike. No currency at all (the
 * record has none and the boot names none) leaves the number alone. The
 * decimals are the currency's own unless the caller asks for others.
 */
export function formatCurrency(
  value,
  currency = tenantCurrency(),
  { decimals, locale = tenantLocale() } = {},
) {
  if (value === null || value === undefined || value === '') return '—'
  const n = Number(value)
  if (!Number.isFinite(n)) return '—'
  const code = String(currency || tenantCurrency()).toUpperCase()
  const places = decimals ?? currencyDigits(code)
  const rounded = roundTo(n, places)
  const abs = Math.abs(rounded)
  const sign = rounded < 0 ? '-' : ''
  const home = code && code === tenantCurrency()
  const money = home ? homeMoney(abs, code, places, locale) : null
  if (money) return `${sign}${money}`
  const number = new Intl.NumberFormat(locale, {
    minimumFractionDigits: places,
    maximumFractionDigits: places,
  }).format(abs)
  return code ? `${sign}${code} ${number}` : `${sign}${number}`
}

/** «$1.5 mil», «$2.3 M»: for KPI tiles where space is short. */
export function formatCurrencyCompact(
  value,
  currency = tenantCurrency(),
  { locale = tenantLocale() } = {},
) {
  if (value === null || value === undefined || value === '') return '—'
  const n = Number(value)
  if (!Number.isFinite(n)) return '—'
  const abs = Math.abs(n)
  if (Math.round(abs) < 10000) {
    return formatCurrency(n, currency, { decimals: 0, locale })
  }
  const code = String(currency || tenantCurrency()).toUpperCase()
  const [div, word] = abs >= 999950 ? [1e6, 'M'] : [1e3, 'mil']
  const number = new Intl.NumberFormat(locale, {
    maximumFractionDigits: 1,
  }).format(abs / div)
  const lead =
    code && code === tenantCurrency()
      ? currencySymbol(code, locale)
      : code && `${code} `
  return `${n < 0 ? '-' : ''}${lead}${number} ${word}`
}

function asDate(value) {
  if (value === null || value === undefined || value === '') return null
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

/** A calendar day in the shop's locale; '' for no date or one that does not parse. */
export function formatLocaleDate(
  value,
  options = { dateStyle: 'medium' },
  locale = tenantLocale(),
) {
  const date = asDate(value)
  return date ? new Intl.DateTimeFormat(locale, options).format(date) : ''
}

/** A day and its time in the shop's locale; '' for no date or one that does not parse. */
export function formatLocaleDateTime(
  value,
  options = { dateStyle: 'medium', timeStyle: 'short' },
  locale = tenantLocale(),
) {
  const date = asDate(value)
  return date ? new Intl.DateTimeFormat(locale, options).format(date) : ''
}
