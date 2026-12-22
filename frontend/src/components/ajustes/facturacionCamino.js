// «Activar», the first step of «Facturación electrónica»: from a business that
// does not invoice yet to the stamping key of its own. Boat sells the add-on
// and delivers it; what its account answers, and the RFC the business has,
// decide the one state on screen, its sentence and its one next step. Pure.
import { addonRows } from '@/components/cuenta/tienda'
import { STAMPS_ADDON } from '@/components/cuenta/timbres'
import { CTX, rfcProblem } from './facturacion'

const t = (text, replace) => __(text, replace, CTX)

const ACTIONS = {
  buy: () => t('Turn on invoicing'),
  save: () => t('Save RFC and continue'),
  retry: () => t('Continue'),
  resume: () => t('Resume'),
  check: () => t('Check status'),
  help: () => t('Ask support for help'),
}
const CHIPS = {
  neutral: () => ({ label: t('In progress'), tone: 'info' }),
  next: () => ({ label: t('Next'), tone: 'info' }),
  warning: () => ({ label: t('To review'), tone: 'warning' }),
  danger: () => ({ label: t('Stopped'), tone: 'danger' }),
}

/** The CFDI add-on in Boat's store as Mi cuenta reads it, or null when Boat does not list it. */
export function cfdiRow(boot) {
  return (
    addonRows(boot?.store, { resume: true }).find(
      (row) => row.key === STAMPS_ADDON,
    ) || null
  )
}

/** Whether Boat is still at it: the state changes by itself and is worth reading again. */
export function inProgress(row) {
  if (!row?.active) return false
  const { state, next } = row.addon.delivery || {}
  if (!state) return false
  return next !== 'rfc' && next !== 'support' && state !== 'failed'
}

function screen(state, chip, { action = '', ...rest } = {}) {
  return {
    state,
    text: '',
    tone: 'neutral',
    price: '',
    askRfc: false,
    waiting: false,
    chip: CHIPS[chip](),
    action: action ? { key: action, label: ACTIONS[action]() } : null,
    ...rest,
  }
}

/**
 * The state «Activar» shows, with one next step at most.
 * @param {object} facts
 * @param {boolean} facts.owner whether this person changes the business's invoicing
 * @param {boolean} facts.canBuy whether this site has an account with Muelle this person may open
 * @param {object|null} facts.boot Boat's bootstrap (Mi cuenta's), null before the first read
 * @param {object|null} facts.negocio what the business has (its RFC and whether it may change here)
 * @param {boolean} facts.failed the last read of either did not go through
 * @param {string} facts.hold why the account holds every change, '' when it does not
 * @param {boolean} facts.paused the page stopped asking by itself
 */
export function caminoView({
  owner = true,
  canBuy = true,
  boot = null,
  negocio = null,
  failed = false,
  hold = '',
  paused = false,
} = {}) {
  if (!owner)
    return screen('solo_dueno', 'warning', {
      text: t('Only the owner changes electronic invoicing.'),
    })
  if (!canBuy)
    return screen('sin_cuenta', 'warning', {
      text: t('This site has no account with Muelle to turn it on from.'),
      action: 'help',
    })
  if (failed)
    return screen('sin_leer', 'warning', {
      text: t('We could not check where your invoicing stands.'),
      action: 'check',
    })
  if (!boot || !negocio) return screen('cargando', 'next')
  const row = cfdiRow(boot)
  if (row?.active) return bought(row, negocio, paused)
  if (hold)
    return screen('cuenta_detenida', 'warning', { text: hold, action: 'check' })
  if (row?.endsOn)
    return screen('se_apaga', 'warning', { text: row.price, action: 'resume' })
  if (!row || !row.available)
    return screen('no_ofrecida', 'warning', {
      text:
        row?.reason || t('Electronic invoicing is not on sale for this site.'),
      action: 'help',
    })
  const askRfc = Boolean(rfcProblem(negocio.rfc))
  if (askRfc && !negocio.rfc_editable) return lockedRfc()
  return screen('activar', 'next', {
    askRfc,
    // Mi cuenta reads it inside a row («desde $149 al mes»); here it stands alone.
    price: row.price.charAt(0).toUpperCase() + row.price.slice(1),
    action: 'buy',
  })
}

const lockedRfc = () =>
  screen('rfc_fijo', 'warning', {
    text: t('The RFC of your business is not valid and cannot change here.'),
    action: 'help',
  })

function bought(row, negocio, paused) {
  const { delivery } = row.addon
  // Boat keeps no account of it: it starts with the daily run, and asking again shows nothing new.
  if (!delivery?.state)
    return screen('en_marcha', 'neutral', {
      text: t('Your invoicing is being turned on; look again here tomorrow.'),
    })
  if (delivery.next === 'rfc') {
    if (!rfcProblem(negocio.rfc))
      return screen('rfc_listo', 'next', {
        text: t('Your RFC is saved. Continue to finish turning it on.'),
        action: 'retry',
      })
    if (!negocio.rfc_editable) return lockedRfc()
    return screen('falta_rfc', 'warning', {
      text: row.delivery?.label,
      tone: 'warning',
      askRfc: true,
      action: 'save',
    })
  }
  if (row.delivery?.help) {
    const failure = delivery.state === 'failed'
    return screen(
      delivery.reason || 'en_revision',
      failure ? 'danger' : 'warning',
      {
        text: row.delivery.label,
        tone: row.delivery.tone,
        action: 'help',
      },
    )
  }
  if (paused)
    return screen('tarda', 'neutral', {
      text: t('It is taking longer than usual.'),
      action: 'check',
    })
  return screen(
    delivery.state === 'blocked' ? 'en_espera' : 'preparando',
    'neutral',
    {
      // Ready at Boat and not here yet: the site is still taking its key.
      text:
        delivery.state === 'ready' || !row.delivery
          ? t('Opening your electronic invoicing…')
          : row.delivery.label,
      waiting: true,
    },
  )
}
