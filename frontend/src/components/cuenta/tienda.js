// Mi cuenta's Tienda in the owner's words: the plans (the current one marked,
// a change is a request Muelle confirms) and the add-ons with what each costs
// and when the charge starts, from the bootstrap's `store` (Boat
// portal_store._store_options_core). Pure. Prices include IVA.
import { formatMoney } from '@/utils/display'
import { shortDay } from './salud'
import { BILLING_CURRENCY } from './billingCurrency'
import { STAMPS_ADDON } from './timbres'

const t = (text, replace) => __(text, replace, 'Cuenta')

/** «$499» for a whole amount, «$12.50» otherwise. */
export function price(value) {
  const n = Number(value) || 0
  return formatMoney(n, BILLING_CURRENCY, {
    decimals: Number.isInteger(n) ? 0 : 2,
  })
}

const norm = (text) =>
  String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')

const PLAN_NAMES = {
  basico: 'Básico',
  pro: 'Pro',
  premium: 'Premium',
  corporativo: 'Corporativo',
}

// What each catalog plan includes (Mi plan's plan table); another plan shows its bundle.
function planFeatures(key, bundle) {
  if (key === 'basico')
    return [
      t('1 register and 2 users'),
      t('Point of sale for the counter'),
      t('Catalog, inventory and cash control'),
      t('5 GB of storage'),
    ]
  if (key === 'pro')
    return [
      t('Everything in Básico'),
      t('3 registers and 5 users'),
      t('Each person with their own user and cash count'),
      t('15 GB of storage'),
    ]
  if (key === 'premium')
    return [
      t('Everything in Pro'),
      t('5 registers and 10 users'),
      t('Ready for an online store and CFDI'),
      t('40 GB of storage'),
    ]
  if (key === 'corporativo')
    return [
      t('Everything in Premium'),
      t('10 registers and 15 users'),
      t('Cheaper extra users and registers'),
      t('100 GB of storage'),
    ]
  return bundle ? [t('Bundle {0}', [bundle])] : []
}

/** The plans in Boat's order (cheapest first), priced in the cycle the site pays. */
export function planRows(store, { annual = false } = {}) {
  return (store?.plans || []).map((plan) => {
    const key = norm(plan.plan_name || plan.name)
    const monthly = Number(plan.monthly_price_mxn) || 0
    const yearly = Number(plan.yearly_price_mxn) || monthly * 10
    const tenMonths = yearly === monthly * 10
    const current = plan.name === store.current_plan
    // The plan this site pays monthly offers its yearly cycle once, beside the
    // way to ask for it; the other plans keep the yearly figure as a note.
    const ask = current && !annual
    const yearlyText = tenMonths
      ? t('or {0} a year, 2 months free', [price(yearly)])
      : t('or {0} a year', [price(yearly)])
    return {
      name: plan.name,
      display: PLAN_NAMES[key] || plan.plan_name || plan.name,
      current,
      requested: plan.name === store.requested_plan,
      popular: !current && key === 'pro',
      amount: annual ? yearly : monthly,
      price: price(annual ? yearly : monthly),
      per: annual ? t('a year, IVA included') : t('a month, IVA included'),
      note: annual
        ? tenMonths
          ? t('You pay 10 months and get 12.')
          : ''
        : ask
          ? ''
          : yearlyText,
      yearly: ask
        ? tenMonths
          ? t('Switch to the yearly cycle: {0} a year, 2 months free.', [
              price(yearly),
            ])
          : t('Switch to the yearly cycle: {0} a year.', [price(yearly)])
        : '',
      features: planFeatures(key, plan.bundle),
    }
  })
}

/** The plan a pending request names, as the owner reads it. */
export function requestedName(store) {
  const key = store?.requested_plan
  if (!key) return ''
  const plan = (store.plans || []).find((p) => p.name === key)
  const name = norm(plan?.plan_name || key)
  return PLAN_NAMES[name] || plan?.plan_name || key
}

// The catalog's meter units are English keys; [one, many] in the owner's words.
function unitWord(unit, n = 1) {
  const one = n === 1
  if (unit === 'stamp') return one ? t('stamp') : t('stamps')
  if (unit === 'email') return one ? t('email') : t('emails')
  if (unit === 'message') return one ? t('message') : t('messages')
  if (unit === 'month') return one ? t('month') : t('months')
  if (unit === 'GB-month') return t('GB a month')
  if (unit === 'user-month') return one ? t('user a month') : t('users a month')
  if (unit === 'sucursal-month')
    return one ? t('branch a month') : t('branches a month')
  if (unit === '100 documents/month') return t('100 documents a month')
  return String(unit || '')
}
const monthly = (unit) => !unit || unit === 'month'

/** An add-on turned off that still runs through the month it paid (Boat's capability «addon_keeps_cycle»): its last day as «30 nov» (the calendar day Boat sends, read the same in any browser zone: salud.shortDay), else ''. */
export function keptUntil(addon) {
  if (addon?.active || !addon?.can_resume) return ''
  return shortDay(addon.service_until)
}

/** Boat marks an add-on it cannot deliver yet (`status`, `unavailable_reason`). */
export function addonAvailable(addon) {
  return (
    Boolean(addon?.active) || !addon?.status || addon.status === 'disponible'
  )
}

// What it costs, also while Boat cannot deliver it yet: the reason under the
// row says when it opens.
function addonPrice(addon) {
  if (addon.active) return t('Active')
  const pkg = addon.packages?.[0]
  if (pkg?.price) return t('from {0} a month', [price(pkg.price)])
  if (addon.unit_price_mxn)
    return monthly(addon.meter_unit)
      ? t('{0} a month', [price(addon.unit_price_mxn)])
      : t('from {0} per {1}', [
          price(addon.unit_price_mxn),
          unitWord(addon.meter_unit),
        ])
  return t('Included')
}

// How it is charged; a monthly fee already says it in its price.
function addonMeter(addon) {
  if (!addon.meter_unit) return t('Platform service')
  if (addon.meter_unit === 'month') return ''
  return t('Measured per {0}', [unitWord(addon.meter_unit)])
}

// Boat's word on a bought add-on's delivery (`delivery`): its sentence comes
// written, the tone says whether someone has to act.
const DELIVERY_TONES = {
  preparing: 'neutral',
  blocked: 'warning',
  failed: 'danger',
  ready: 'success',
}

// Boat writes its sentences in Spanish; the ones it is known to send are read
// in the screen's language, and any other shows as Boat wrote it.
const DELIVERY_WORDS = {
  'En cola; empieza en un momento': () => t('In line; it starts in a moment'),
  'Instalando en tu sistema': () => t('Installing on your system'),
  Activando: () => t('Turning on'),
  'Estamos revisando la activación': () => t('We are reviewing the activation'),
  'No terminó a la primera; lo volvemos a intentar': () =>
    t('It did not finish the first time; we are trying again'),
  'Listo para usarse': () => t('Ready to use'),
  'Falta el RFC de tu negocio': () => t('The RFC of your business is missing'),
  'Tu negocio ya factura con otra cuenta; te ayudamos a conectarla': () =>
    t(
      'Your business already invoices with another account; we help you connect it',
    ),
  'En espera; seguimos intentando': () => t('On hold; we keep trying'),
  'No se pudo activar; te ayudamos a terminar': () =>
    t('It could not be turned on; we help you finish'),
}

/** How a bought add-on's delivery stands, or null when Boat says nothing of it. */
export function addonDelivery(addon) {
  const { state, label_es: said, next } = addon?.delivery || {}
  if (!addon?.active || !DELIVERY_TONES[state] || !said) return null
  const label = Object.hasOwn(DELIVERY_WORDS, said)
    ? DELIVERY_WORDS[said]()
    : said
  return { state, label, tone: DELIVERY_TONES[state], help: next === 'support' }
}

/** The add-ons Boat offers this site, each with its switch and why it is off. */
export function addonRows(store, { resume = false } = {}) {
  return (store?.addons || [])
    .filter((addon) => addon?.service_key)
    .map((addon) => {
      const available = addonAvailable(addon)
      const endsOn = resume ? keptUntil(addon) : ''
      return {
        key: addon.service_key,
        addon,
        name: addon.service_name || '',
        meter: addonMeter(addon),
        price: endsOn ? t('Turns off on {0}', [endsOn]) : addonPrice(addon),
        active: Boolean(addon.active),
        delivery: addonDelivery(addon),
        available,
        endsOn,
        reason:
          available || endsOn
            ? ''
            : addon.unavailable_reason ||
              t('It will be available on your site soon.'),
        switchLabel: addon.active
          ? t('Turn off {0}', [addon.service_name])
          : t('Turn on {0}', [addon.service_name]),
        resumeLabel: endsOn ? t('Resume {0}', [addon.service_name]) : '',
      }
    })
}

/** The confirm sheet before an add-on changes (Mi plan's askToggle): price, cycle and when the charge starts. */
export function addonConfirm(
  addon,
  { isTrial = false, resume = false, keepsCycle = false } = {},
) {
  const endsOn = resume ? keptUntil(addon) : ''
  if (endsOn) {
    // Boat's own monthly price for it (its package), IVA included.
    const cost = Number(addon.monthly_price_mxn) || 0
    return {
      kind: 'addon',
      action: 'resume',
      addon,
      title: t('Resume {0}', [addon.service_name]),
      amount: cost ? price(cost) : '',
      per: cost ? t('a month, IVA included') : '',
      lines: [
        t(
          'It keeps working after {0} and your next invoice charges it as always. Nothing is charged now.',
          [endsOn],
        ),
      ],
      verb: t('Resume'),
      danger: false,
    }
  }
  if (addon.active)
    return {
      kind: 'addon',
      action: 'cancel',
      addon,
      title: t('Turn off {0}', [addon.service_name]),
      amount: '',
      per: '',
      lines: [
        // With «addon_keeps_cycle» Boat ends a trial's add-on that night.
        keepsCycle && isTrial
          ? t('It turns off today; nothing is charged during your trial.')
          : t(
              'It turns off at the end of the period already paid; the period in progress is not refunded.',
            ),
      ],
      verb: t('Turn off'),
      danger: true,
    }
  const pkg = addon.packages?.[0]
  const cost = pkg?.price || addon.unit_price_mxn || 0
  const monthlyFee = Boolean(pkg?.price) || monthly(addon.meter_unit)
  const lines = []
  if (pkg?.qty && pkg?.price)
    lines.push(t('Includes {0} stamps a month.', [pkg.qty]))
  if (!cost) lines.push(t('No additional cost on record.'))
  else if (isTrial)
    lines.push(t('It is added to your plan when you activate it.'))
  else if (addon.pricing_mode && addon.pricing_mode !== 'flat')
    lines.push(t('What you use is charged from the moment it is ready.'))
  else
    lines.push(
      t(
        'It is charged from the moment it is ready, prorated for the days left in the month.',
      ),
    )
  return {
    kind: 'addon',
    action: 'activate',
    addon,
    title: t('Turn on {0}', [addon.service_name]),
    amount: cost ? price(cost) : '',
    per: !cost
      ? ''
      : monthlyFee
        ? t('a month, IVA included')
        : t('per {0}, IVA included', [unitWord(addon.meter_unit)]),
    lines,
    verb:
      cost && addon.service_key === STAMPS_ADDON && monthlyFee
        ? t('Turn on for {0} a month', [price(cost)])
        : t('Turn on'),
    danger: false,
  }
}

/** What changing an add-on opens, the same from its switch and from «Facturación electrónica»: Boat's stamp packages when CFDI is turned on where they are sold (`sheet: 'stamps'`), else one confirm. Prepaid packs are never the way: buying one adds stamps and leaves CFDI off. */
export function addonPurchase(
  row,
  { stampPackages = false, isTrial = false, keepsCycle = false } = {},
) {
  if (stampPackages && row.key === STAMPS_ADDON && !row.active)
    return { sheet: 'stamps', confirm: null }
  return {
    sheet: 'confirm',
    confirm: addonConfirm(row.addon, { isTrial, keepsCycle }),
  }
}

/** The confirm sheet before a plan request: price, cycle, and who decides. */
export function planConfirm(row) {
  const lines = [
    t(
      'Muelle confirms the change and lets you know; until then you keep your plan. Nothing is charged now.',
    ),
  ]
  return {
    kind: 'plan',
    target: row.name,
    title: t('Change to {0}', [row.display]),
    amount: row.price,
    per: row.per,
    lines,
    verb: t('Request the change'),
    danger: false,
  }
}
