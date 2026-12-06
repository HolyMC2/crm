// Muelle on screen (doco entrega.presencia): while this tab is visible it tells
// the server every minute, and that it hid the moment it hides, so a mention or
// a pendiente reaches a person who is looking at Muelle on screen instead of
// buzzing their phone. A site without doco answers «no such method» once and
// the heartbeat stops for the visit.
import { call } from 'frappe-ui'
import { onBeforeUnmount, onMounted } from 'vue'

export const PRESENCE_METHOD = 'doco.docoutils.entrega.api.presente'
export const PRESENCE_MS = 60_000
const DEVICE_KEY = 'muelle-presence-device'

// One id per browser, so two phones of one person count apart.
export function deviceId(storage = globalThis.localStorage) {
  try {
    let id = storage?.getItem(DEVICE_KEY)
    if (!id) {
      id = Math.random().toString(36).slice(2, 12)
      storage?.setItem(DEVICE_KEY, id)
    }
    return id
  } catch {
    return 'web'
  }
}

// The hide must reach the server even as the page goes away: a keepalive fetch.
function sendHidden(device) {
  try {
    fetch(`/api/method/${PRESENCE_METHOD}`, {
      method: 'POST',
      keepalive: true,
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'X-Frappe-CSRF-Token': globalThis.window?.csrf_token || '',
      },
      body: JSON.stringify({ dispositivo: device, visible: 0 }),
    }).catch(() => {})
  } catch {
    // nothing to do: the server forgets the device on its own
  }
}

export function startPresence({
  doc = globalThis.document,
  send = (args) => call(PRESENCE_METHOD, args),
  hide = sendHidden,
  every = PRESENCE_MS,
} = {}) {
  const device = deviceId()
  let timer = null
  let stopped = false
  const visible = () => doc?.visibilityState === 'visible'
  const ping = () => {
    if (stopped || !visible()) return
    Promise.resolve(send({ dispositivo: device, visible: 1 })).catch(() => {
      stopped = true
      clearInterval(timer)
    })
  }
  const onChange = () => {
    if (stopped) return
    if (visible()) ping()
    else hide(device)
  }
  ping()
  timer = setInterval(ping, every)
  doc?.addEventListener?.('visibilitychange', onChange)
  globalThis.window?.addEventListener?.('pagehide', onChange)
  return () => {
    stopped = true
    clearInterval(timer)
    doc?.removeEventListener?.('visibilitychange', onChange)
    globalThis.window?.removeEventListener?.('pagehide', onChange)
  }
}

export function usePresence() {
  let stop = null
  onMounted(() => {
    stop = startPresence()
  })
  onBeforeUnmount(() => stop?.())
}
