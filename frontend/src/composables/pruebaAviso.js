// «Mándame una prueba»: sends it, waits for this phone's receipt and says how
// late the notice was, now or with the phone locked (doco entrega.prueba; the
// receipt is posted by public/push-sw.js).
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { call } from 'frappe-ui'
import { freshSubscription } from '@/composables/push'
import { LATE_MS } from '@/utils/avisoTelefono'

const API = 'doco.docoutils.entrega.api.'
export const EVERY_MS = 700
export const GIVE_UP_MS = 20000
// a locked test leaves on the server's next minute; the person may take longer
// to pick the phone up again
const LOCKED_GIVE_UP_MS = 10 * 60000

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

export function usePruebaAviso() {
  // { step: sending | lock | shown | late | missing, ms, locked }
  const test = ref(null)
  let run = 0
  let wasHidden = false

  const onVisibility = () => {
    if (document.visibilityState === 'hidden') wasHidden = true
  }
  onMounted(() => document.addEventListener('visibilitychange', onVisibility))
  onBeforeUnmount(() => {
    run += 1
    document.removeEventListener('visibilitychange', onVisibility)
  })

  // This phone's receipt; on a browser without notifications, the first of my
  // other phones that showed it.
  async function receipt(notice, endpoint, mine) {
    const until = Date.now() + GIVE_UP_MS
    while (mine === run && Date.now() < until) {
      const phones = await call('doco_marketing.api.push.arrivals', {
        notice,
        endpoint,
      })
      const here = endpoint && phones.find((p) => p.este)
      const got = here || phones.find((p) => p.ms !== null)
      if (got && got.ms !== null) return got.ms
      await pause(EVERY_MS)
    }
    return null
  }

  async function lockedNotice(mine) {
    const until = Date.now() + LOCKED_GIVE_UP_MS
    while (mine === run && Date.now() < until) {
      if (document.visibilityState === 'visible') {
        const got = await call(API + 'prueba_bloqueado')
        if (!got?.espera) return got || {}
      }
      await pause(EVERY_MS * 3)
    }
    return {}
  }

  // {ok, razon, recibo}: `recibo` false when only a channel with no receipt
  // took it (the ntfy app), and the page says it was sent, as always.
  async function send({ locked = false } = {}) {
    run += 1
    const mine = run
    wasHidden = false
    test.value = { step: 'sending' }
    try {
      const subscription = await freshSubscription()
      let answer = await call(API + 'probar', { bloqueado: locked ? 1 : 0 })
      if (locked) {
        test.value = { step: 'lock' }
        answer = await lockedNotice(mine)
      }
      if (mine !== run) return { ok: true, recibo: true }
      if (!answer?.ok || !answer.prueba) {
        test.value = null
        return { ok: Boolean(answer?.ok), razon: answer?.razon, recibo: false }
      }
      const ms = await receipt(answer.prueba, subscription?.endpoint, mine)
      if (mine !== run) return { ok: true, recibo: true }
      test.value =
        ms === null
          ? { step: 'missing', locked: wasHidden }
          : { step: ms < LATE_MS ? 'shown' : 'late', ms, locked: wasHidden }
      return { ok: true, recibo: true }
    } catch (error) {
      if (mine === run) test.value = null
      throw error
    }
  }

  return { test, send }
}
