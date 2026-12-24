// Web Push subscribe/unsubscribe flow. Server side lives in doco_marketing.api.push
// + services/push.py; the SW handlers in public/push-sw.js.
//
// State model (pushState): 'unsupported'  — browser lacks SW/Push/Notification APIs
// 'unconfigured' — server has no VAPID keys (feature dark) 'denied'       — user
// blocked notifications at the browser level 'off'          — available, not
// subscribed 'on'           — this browser is subscribed enablePush() MUST be
// called from a user gesture (permission prompt rules).
import { ref } from 'vue'
import { call, toast } from 'frappe-ui'

export const pushState = ref('unsupported')
export const pushBusy = ref(false)

const SW_URL = '/assets/crm/frontend/sw.js'
const SW_SCOPE = '/assets/crm/frontend/'

const supported = () =>
  'serviceWorker' in navigator &&
  'PushManager' in window &&
  'Notification' in window

function b64ToUint8(base64) {
  const pad = '='.repeat((4 - (base64.length % 4)) % 4)
  const raw = atob((base64 + pad).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)))
}

// The workbox SW registers under /assets/crm/frontend/ (its serving path), which
// does NOT control /crm — `navigator.serviceWorker.ready` therefore NEVER resolves
// on CRM pages and everything awaiting it hangs. Push doesn't need page control:
// fetch the registration by its scope, register it ourselves if missing (or
// `again`, which also checks the worker for an update), and wait (bounded) for
// activation.
async function swRegistration({ again = false } = {}) {
  if (!('serviceWorker' in navigator)) return null
  let reg = again
    ? null
    : await navigator.serviceWorker.getRegistration(SW_SCOPE).catch(() => null)
  if (!reg) {
    reg = await navigator.serviceWorker
      .register(SW_URL, { scope: SW_SCOPE })
      .catch(() => null)
  }
  if (!reg) return null
  if (reg.active) return reg
  await new Promise((resolve) => {
    const t = setTimeout(resolve, 8000)
    const sw = reg.installing || reg.waiting
    if (!sw) {
      clearTimeout(t)
      resolve()
      return
    }
    sw.addEventListener('statechange', () => {
      if (sw.state === 'activated') {
        clearTimeout(t)
        resolve()
      }
    })
  })
  return reg.active ? reg : null
}

// Turning push on asks for the worker again, a little later each time, when
// it is not active yet (still installing, or a first install that failed): the
// person waits on the switch and is never asked to reload the page.
export const SW_RETRY_MS = [1500, 4000]

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function activeRegistration() {
  let reg = await swRegistration()
  for (const wait of SW_RETRY_MS) {
    if (reg) break
    await pause(wait)
    reg = await swRegistration({ again: true })
  }
  return reg
}

export async function refreshPushState() {
  if (!supported()) {
    pushState.value = 'unsupported'
    return
  }
  try {
    const st = await call('doco_marketing.api.push.status')
    if (!st?.configured) {
      pushState.value = 'unconfigured'
      return
    }
    if (Notification.permission === 'denied') {
      pushState.value = 'denied'
      return
    }
    // don't block the drawer on SW activation — resolve subscribed state lazily
    const reg = await swRegistration()
    const sub = reg ? await reg.pushManager.getSubscription() : null
    pushState.value = sub && st.subscribed ? 'on' : 'off'
  } catch (e) {
    pushState.value = 'unconfigured'
  }
}

export async function enablePush() {
  if (pushBusy.value || !supported()) return
  pushBusy.value = true
  try {
    const perm = await Notification.requestPermission()
    if (perm !== 'granted') {
      pushState.value = perm === 'denied' ? 'denied' : 'off'
      return
    }
    const key = await call('doco_marketing.api.push.vapid_public_key')
    if (!key) {
      pushState.value = 'unconfigured'
      return
    }
    const reg = await activeRegistration()
    if (!reg) {
      pushState.value = 'off'
      toast.error(
        __(
          'Notifications did not turn on on this device. Try again in a moment.',
        ),
      )
      return
    }
    const sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: b64ToUint8(key),
    })
    await call('doco_marketing.api.push.subscribe', {
      subscription: JSON.stringify(sub.toJSON()),
      user_agent: navigator.userAgent,
    })
    pushState.value = 'on'
    toast.success(__('Notificaciones activadas en este dispositivo'))
  } catch (e) {
    // subscribe throws on push-service blocks. Brave ships with its push
    // transport OFF — tell the operator exactly where to flip it.
    pushState.value = 'off'
    const brave = !!navigator.brave
    toast.error(
      brave
        ? __(
            'Brave bloquea push: activa «Usar servicios de Google para mensajería push» en Configuración → Privacidad y vuelve a intentar',
          )
        : __('No se pudo activar push en este navegador'),
    )
  } finally {
    pushBusy.value = false
  }
}

// This browser's subscription, with its worker brought up to date first: a test
// waits for the receipt only a current worker sends. Bounded: a phone with a bad
// network still gets its test.
export async function freshSubscription() {
  const reg = supported() ? await swRegistration() : null
  if (!reg) return null
  const update = async () => {
    await reg.update()
    const next = reg.installing || reg.waiting
    if (!next) return
    await new Promise((resolve) =>
      next.addEventListener('statechange', () => {
        if (['activated', 'redundant'].includes(next.state)) resolve()
      }),
    )
  }
  await Promise.race([update().catch(() => {}), pause(4000)])
  return reg.pushManager.getSubscription()
}

export async function disablePush() {
  if (pushBusy.value || !supported()) return
  pushBusy.value = true
  try {
    const reg = await swRegistration()
    const sub = reg ? await reg.pushManager.getSubscription() : null
    if (sub) {
      await call('doco_marketing.api.push.unsubscribe', {
        endpoint: sub.endpoint,
      })
      await sub.unsubscribe()
    }
    pushState.value = 'off'
  } catch (e) {
    pushState.value = 'off'
  } finally {
    pushBusy.value = false
  }
}
