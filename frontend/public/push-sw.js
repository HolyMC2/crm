// Web Push handlers, imported into the generated workbox service worker via
// vite-plugin-pwa `workbox.importScripts`. Payload contract matches
// doco_marketing.services.push: { title, body, tag, url }, and a deck card's
// notice (doco entrega.router → pendientes/aviso) adds `acciones: [{ accion,
// titulo, t }]`: at most two buttons, each with its signed token. A button posts
// its token to the deck's door with no session (a service worker has no CSRF
// token; the door is a guest one that trusts only the token). iOS shows no
// buttons: a tap opens the card.
const ICON = '/assets/crm/manifest/manifest-icon-192.maskable.png'
const DOOR = '/api/method/doco.pendientes.aviso.desde_aviso'

self.addEventListener('push', (event) => {
  let data
  try {
    data = event.data ? event.data.json() : {}
  } catch (e) {
    data = { body: event.data ? event.data.text() : '' }
  }
  const acciones = (Array.isArray(data.acciones) ? data.acciones : [])
    .filter((a) => a && a.accion && a.t)
    .slice(0, 2)
  event.waitUntil(
    self.registration.showNotification(data.title || 'CRM', {
      body: data.body || '',
      icon: ICON,
      badge: ICON,
      // same tag per conversation → OS stacks instead of spamming
      tag: data.tag || 'crm',
      renotify: true,
      // A ringing call stays on screen and buzzes longer.
      requireInteraction: Boolean(data.urgent),
      vibrate: data.urgent ? [400, 200, 400, 200, 400] : undefined,
      actions: acciones.map((a) => ({
        action: String(a.accion),
        title: String(a.titulo || a.accion),
      })),
      data: {
        url: data.url || '/crm/inbox',
        tokens: Object.fromEntries(
          acciones.map((a) => [String(a.accion), a.t]),
        ),
      },
    }),
  )
})

// A button of a deck card's notice: decided by the door as the person; the
// notice says so, or the card opens (it changed, the button expired, no network).
async function decide(token, url, tag) {
  try {
    const res = await fetch(DOOR, {
      method: 'POST',
      credentials: 'omit',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ t: token }),
    })
    const out = ((await res.json().catch(() => ({}))) || {}).message || {}
    if (res.ok && out.ok) {
      return self.registration.showNotification(
        out.estado === 'En espera' ? 'Se hace en unos segundos' : 'Hecho',
        {
          body: out.recibo || '',
          icon: ICON,
          badge: ICON,
          tag: tag || 'crm',
          data: { url: out.url || url },
        },
      )
    }
    return openUrl(out.url || url)
  } catch (e) {
    return openUrl(url)
  }
}

// A CRM SPA tab: /crm or /crm/... — NOT the Desk (/app/crm-deal/... also contains
// "/crm", which is how a click used to focus a Desk tab and go nowhere).
function isCrmWindow(url) {
  try {
    const p = new URL(url).pathname
    return p === '/crm' || p.startsWith('/crm/')
  } catch (e) {
    return false
  }
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const data = event.notification.data || {}
  const url = data.url || '/crm/inbox'
  const token = event.action && data.tokens && data.tokens[event.action]
  event.waitUntil(
    token ? decide(token, url, event.notification.tag) : openUrl(url),
  )
})

function openUrl(url) {
  return self.clients
    .matchAll({ type: 'window', includeUncontrolled: true })
    .then(async (wins) => {
      const crm = wins.filter((w) => isCrmWindow(w.url))
      // prefer the tab the operator is already looking at
      const target =
        crm.find((w) => w.focused) ||
        crm.find((w) => w.visibilityState === 'visible') ||
        crm[0]
      if (!target) return self.clients.openWindow(url)
      try {
        await target.focus()
      } catch (e) {
        /* focus can be refused; the message below still lands */
      }
      // This SW is scoped to /assets/crm/frontend/ and never controls /crm pages
      // (see composables/push.js), so WindowClient.navigate() rejects there — that
      // rejection was the "click and nothing happens". Try it for a controlled
      // client, otherwise hand the URL to the page: main.js routes in-app, no
      // reload, drafts survive.
      try {
        if ('navigate' in target) {
          await target.navigate(url)
          return
        }
      } catch (e) {
        /* uncontrolled client — expected */
      }
      target.postMessage({ type: 'crm:navigate', url })
    })
}
