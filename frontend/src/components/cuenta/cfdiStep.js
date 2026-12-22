// Turning on electronic invoicing outside Mi cuenta: the step «Activar» of
// «Facturación electrónica» (ajustes/facturacionCamino.js says what it shows).
// It buys the CFDI add-on with Mi cuenta's own sheets and payment door, saves
// the RFC through the setup app, and reads Boat's delivery again until the
// business has its key. Only the owner's tap on the sheet's button buys; the
// retry after a missing RFC goes as a retry, which Boat refuses when the add-on
// is no longer on.
import { computed, ref, shallowRef } from 'vue'
import {
  caminoView,
  cfdiRow,
  inProgress,
} from '@/components/ajustes/facturacionCamino'
import { normRfc } from '@/components/ajustes/facturacion'
import { loadNegocio, saveNegocio } from '@/components/primeros/primerosPasos'
import { errorText } from '@/utils/errorText'
import { mutate, read, seam } from './api'
import { capable, failureText, refusalView } from './autoservicio'
import { planView } from './cuenta'
import { cuentaRoute } from './seatStep'
import { addonConfirm, addonPurchase } from './tienda'

/** Seconds between two reads while Boat delivers; the last one repeats. */
export const WAITS = Object.freeze([3, 5, 8, 13, 21, 30])
/** After this long without an end the page stops asking and offers to. */
export const GIVE_UP_MS = 10 * 60_000

const browserTimers = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (id) => clearTimeout(id),
}

/**
 * @param {object} options
 * @param {() => boolean} options.canBuy whether this person may open Mi cuenta on this site
 * @param {(to: object) => void} options.navigate the router's push
 * @param {() => Promise<boolean>} options.arrived asks the fiscal app whether the business has its key; true ends the step
 */
export function createCfdiStep({
  canBuy,
  navigate,
  arrived,
  pagos = () => import('./pagos'),
  io = { read, mutate, seam },
  negocioIo = { load: loadNegocio, save: saveNegocio },
  timers = browserTimers,
  now = () => Date.now(),
  page = document,
}) {
  const door = shallowRef(null)
  const owner = ref(true)
  const boot = shallowRef(null)
  const negocio = shallowRef(null)
  const failed = ref(false)
  const hold = ref('')
  const paused = ref(false)
  const busy = ref(false)
  const error = ref('')
  // The purchase sheet over the step: '' (none), 'stamps' or 'confirm'.
  const sheet = ref('')
  const confirm = shallowRef(null)
  const refused = ref('')

  let running = false
  let timer = null
  let turn = 0
  let since = 0

  const row = computed(() => cfdiRow(boot.value))
  const view = computed(() =>
    caminoView({
      owner: owner.value,
      canBuy: canBuy(),
      boot: boot.value,
      negocio: negocio.value,
      failed: failed.value,
      hold: hold.value,
      paused: paused.value,
    }),
  )

  async function openDoor() {
    if (!door.value) {
      const { createPagos } = await pagos()
      door.value ??= createPagos({
        read: io.read,
        mutate: io.mutate,
        panel: 'cuenta',
        tab: () => 'tienda',
      })
    }
    return door.value
  }

  // What the account answered last. Its door clears the error while it reads
  // again, so the step takes each answer whole and never flashes between two.
  function take() {
    const one = door.value
    failed.value = Boolean(one.error.value) || !negocio.value
    if (one.error.value) return
    boot.value = one.boot.value
    hold.value = one.paymentHold.value ? one.paymentActionReason.value : ''
  }

  async function readAll() {
    const one = await openDoor()
    const [mine] = await Promise.all([
      negocioIo.load().catch(() => null),
      one.load(),
    ])
    if (mine) negocio.value = mine
    take()
  }

  function rest() {
    timers.clear(timer)
    timer = null
  }

  // Asks again while Boat is at it, the sheet is open and the tab is in sight.
  function follow() {
    rest()
    if (!running || page.hidden || paused.value || !inProgress(row.value))
      return
    if (now() - since >= GIVE_UP_MS) {
      paused.value = true
      return
    }
    const wait = WAITS[Math.min(turn, WAITS.length - 1)]
    turn += 1
    timer = timers.set(tick, wait * 1000)
  }

  async function tick() {
    timer = null
    if (busy.value || sheet.value) return follow()
    await door.value.load()
    take()
    await settle()
  }

  // Boat delivered (or, on an older Boat, says nothing): the fiscal app answers.
  async function settle() {
    if (!running) return
    const delivery = row.value?.addon.delivery
    if (
      !failed.value &&
      row.value?.active &&
      (!delivery || delivery.state === 'ready') &&
      (await arrived())
    )
      return stop()
    follow()
  }

  function restart() {
    turn = 0
    since = now()
    paused.value = false
  }

  function seen() {
    if (page.hidden || !running) return rest()
    if (!inProgress(row.value)) return
    restart()
    tick()
  }

  async function start({ isOwner = true } = {}) {
    stop()
    owner.value = isOwner
    error.value = ''
    if (!isOwner || !canBuy()) return
    running = true
    page.addEventListener('visibilitychange', seen)
    await check()
  }

  function stop() {
    running = false
    rest()
    page.removeEventListener('visibilitychange', seen)
  }

  // One job at a time: a second tap while one is on its way does nothing.
  async function alone(work) {
    if (busy.value) return
    busy.value = true
    error.value = ''
    rest()
    try {
      await work()
    } catch (failure) {
      error.value = failureText(failure)
    } finally {
      busy.value = false
    }
  }

  async function check() {
    await alone(async () => {
      restart()
      await readAll()
    })
    await settle()
  }

  async function saveRfc(rfc) {
    try {
      negocio.value = await negocioIo.save({ rfc: normRfc(rfc) })
      return true
    } catch (failure) {
      error.value = errorText(
        failure,
        __('It did not go through. Try again.', null, 'Cuenta'),
      )
      return false
    }
  }

  function purchase() {
    const data = boot.value
    const buys = addonPurchase(row.value, {
      stampPackages: capable(data, 'stamp_packages'),
      isTrial: planView(data).isTrial,
    })
    refused.value = ''
    confirm.value = buys.confirm
    sheet.value = buys.sheet
  }

  /** «Activar facturación»: the RFC when one was asked for (already checked), then the purchase sheet; nothing is bought here. */
  const buy = (rfc = '') =>
    alone(async () => {
      if (rfc && !(await saveRfc(rfc))) return
      if (view.value.state === 'activar' && !view.value.askRfc) purchase()
    })

  /** «Reanudar» an add-on turned off that still runs: its own confirm. */
  function resume() {
    if (busy.value || !row.value?.endsOn) return
    refused.value = ''
    confirm.value = addonConfirm(row.value.addon, { resume: true })
    sheet.value = 'confirm'
  }

  /** The purchase waited for the RFC: save it when asked, read the account, and ask for the delivery again when it is still on and still waiting. Turned off meanwhile, Boat changes nothing and the step offers the purchase again, with its price. */
  async function retry(rfc = '') {
    await alone(async () => {
      if (rfc && !(await saveRfc(rfc))) return
      await readAll()
      const again = row.value
      if (
        failed.value ||
        !again?.active ||
        again.addon.delivery?.next !== 'rfc'
      )
        return
      const out = await door.value.toggleAddon(again.addon, 'retry')
      take()
      if (!out.ok)
        error.value =
          out.reason === 'changed'
            ? __(
                'Electronic invoicing was turned off; turn it on again to continue.',
                null,
                'Cuenta',
              )
            : out.error || door.value.paymentActionReason.value
      restart()
    })
    await settle()
  }

  /** The confirm sheet's one button. */
  async function confirmed() {
    const asked = confirm.value
    await alone(async () => {
      refused.value = ''
      if (asked.action === 'resume') {
        const out = await io.seam('resume_addon', {
          service_key: asked.addon.service_key,
        })
        if (out?.ok !== true) {
          refused.value = refusalView(out).text
          return
        }
        await door.value.load()
      } else {
        const out = await door.value.toggleAddon(asked.addon, 'activate')
        if (!out.ok) {
          refused.value = out.error || door.value.paymentActionReason.value
          return
        }
      }
      sheet.value = ''
      restart()
      take()
    })
    if (error.value) {
      refused.value = error.value
      error.value = ''
    }
    await settle()
  }

  /** Boat took the stamp package (TimbresSheet's answer). */
  async function done() {
    sheet.value = ''
    await check()
  }

  /** The purchase sheet closed. A refusal it showed stays on the step, and the account is read again: a confirm whose answer was lost may have gone through. */
  async function close() {
    if (busy.value) return
    sheet.value = ''
    const said = refused.value
    await check()
    if (view.value.action) error.value = said
  }

  /** Boat does not sell packages here after all: the plain confirm. */
  function noPackages() {
    refused.value = ''
    confirm.value = addonConfirm(row.value.addon, {
      isTrial: planView(boot.value).isTrial,
    })
    sheet.value = 'confirm'
  }

  async function help() {
    const one = await openDoor()
    one.contactSupport(
      __('I need help to turn on my electronic invoicing.', null, 'Cuenta'),
    )
    error.value = one.supportError.value
  }

  /** A next step out of the purchase sheet (an unpaid invoice, the plan, support). */
  function act(key) {
    sheet.value = ''
    if (key === 'support') help()
    else navigate(cuentaRoute(key))
  }

  return {
    door,
    view,
    negocio,
    busy,
    error,
    sheet,
    confirm,
    refused,
    start,
    stop,
    check,
    buy,
    resume,
    retry,
    confirmed,
    done,
    close,
    noPackages,
    help,
    act,
    dispose() {
      stop()
      door.value?.dispose()
    },
  }
}
