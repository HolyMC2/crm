// Web Push handlers, imported into the generated workbox service worker via
// vite-plugin-pwa `workbox.importScripts`. Payload contract matches
// doco_marketing.services.push: { title, body, tag, url }, and a deck card's
// notice (doco entrega.router → pendientes/aviso) adds `acciones: [{ accion,
// titulo, t }]`: at most two buttons, each with its signed token. A button posts
// its token to the deck's door with no session (a service worker has no CSRF
// token; the door is a guest one that trusts only the token). iOS shows no
// buttons: a tap opens the card. `mostrado` is the token of the notice's receipt.
//
// A notice is shown with what came inside the push: nothing here waits for the
// network first. Chrome loads the icon and the badge before it puts a notice on
// the screen and waits up to 90 s for each (blink's
// notification_resources_loader.cc, kImageFetchTimeout), and a phone with its
// screen off may have no network, so both pictures live in this file: the app's
// icon (manifest-icon-192.maskable.png) and its glyph in white, which is what
// Android draws in the status bar.
const ICON =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAMAAAADACAMAAABlApw1AAAAMFBMVEUPa3hKkJmGtLuexMmvztLJ3uFyqK8neobS4+b///9amqI5hZCTvMIedIBinqfD2t26Ko72AAADLUlEQVR42u2c2W7tIAxFEyDEhAz//7dtT28q3cwDNlja67VVawYbY29SVQAAAAAAAAAAAAAAAAAAAAAAAAAAmqiNdY2zvtVpvqEwQ16f+T78B3XK7LdhiVFlfxPWWEX2u7CFnjUwYZvMfhA7701v9zD1/Ivtjv2BMgZ0R+GUOdLY3d/IEk0H78JVfg08GKK8+d116+ddPh78XPpM9uEmtBuCMuyhwYT7fHvykbfYkmd/jvVHA5jkYmbzyP6fKT7bYlmPoisrEPKvQDs9tf8nDB1tIScTOsNzTqKQSDo0vrDfn3h/LHn7z1GyzevD/Qv7zVEyLbSDTuaf9nF/d/d45CHZTi+yYz08vk9KJRJ7/tvcrIxQpjyi3nHN27Gj3RpBw5+9bU6cfZICb4xA4Azbih5UJ6qr+DwO/OLfRvd2Ge+uesLp//cX/ecmTVamGrGOfaSqKLuOQNOgyf516G5Umb9OoUnX/K+rscqaEnVhZczXZ1ivzP62mCpsokNY2wZaxtBGm/1R+wJ45R6wjEH6mrqLHTQodwGnbgFG7Tuo586CYhwEfTh1DPq9WtIodowldoG/EO0GoSDU89jPeb4z+nArER0GxjzCSNR2W8YB0LIHK3CO1Xy7c9Q+AC+yhfQNgNOJZZIUxv+SYwC9vgEwphIiUYgxmWtl7to9WzedM0KLXGg6mQHwXSm9UMGY7VLvhBr1bGUVEqo3cRW2xModXKVFI1buYCrukpjaaVleT3NkdnJiG54GRyNY8XMMypguyGRCHziafCQq10rfZjWycqfkje56QxbOSmKpwUrxxN72SSz2IPnOeVK5zZRB8jqkEzxtKOYkGp8+ldQ2ZlH8VclEfz7f458UsstIGR8hxtfC1+jyvpzZkx7TNenxOGV/PfZY/N12Zjp4miXHQ/n9+ftEMd48gCjjFbFPa38G8dqo3P7dZwRPXzVl4MVDuFKkXyaF+U1O8ezTx6AFaU9f+jLVVW6GF/uolI+peFJt/qda4W6bP41VUdz5LMP35JsidfsXP4xhu6IVm/ufJumN97XSzzgBAAAAAAAAAAAAAAAAAAAAAAAAAAAAAKiqL59xkLv/fxoOAAAAAElFTkSuQmCC'
const BADGE =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAGAAAABgCAQAAABIkb+zAAAE+ElEQVR42u1bXWxURRT+Lm1VbEsL20JTrRTTUrQlxUiisdosJIooggRjjfhTSX3gAYMxSmL0RcTogw9gYmJENBpjYgiJaTBBk6WAFASLlkJtGwtGSwEBK3Qr/dn286UVtp25d2Z37r27yf0e754z8535OXPmzFkgQIAAAQIkASsVSXE+lqIYc3ABZ9FknUyj8eQ0ruUJxqOLLzIzPejP5RGK0caK1Ke/mOcpRx+XpDb9YvbQHpdZ6fomZhZylARHrGicnoUDqHHUOoFF1qj5kXuKb/Nr/sJLHKQ6uvkmp//fyhpFrQaT/mIJP+SvTAatnD3e2iFFjU5T3mIL/6AJ7BmfxTFljTuTJV/BTzlMc6gBWKchvz6ezzQt8gX8BO2oR5bBTbQMwC0a8pNklU84WmjAu5hl3H/OBjBTQz6UkAEswOdY7soB0Avgoob8XwkYwAfwldY062A3gDMa8mf0t+1ao5s2HjsBgCGOKGuU69LfqOHidLGfeeO97FU9OXTpb3KJ+hB/5PprQTIfUtSr06O/Tmn0R9nC9/kc72Ex8xM+X75V6KmZOrEbVyiszKPcwEIjp3uIvzn0dY4lOg3OY59TGMBao2HhHTxl01sv79YKi9nsEEs+6sKdoEC6kJqo58b5ni39j68FwsaNeJARxuJ22A9cpZmV4EK0SOOdYTRYX7h8OwshjFtRiIvoxT7rvK66ZeOVo3w49S/X8uD2X7Pb1h36Flul/n5VOuRmVkrH/630SC7tk9A/wIx0oF8qCR6Gkr6LuoTJV8rnJZmibVZ7eiygLuH4D0ykP1Kd/jzJ+v8gdTnHL6GlEqnt6WJAWChz3GpNFwMWC2UaU3nZX5eVYCZuF8rs9S8qQA3uRy460Wj1OYuXCTfwGHN8ol/Ow9cFkS85KywTGtDjE/0SnpvE5A0nlSfFdyGfDNg1hUmMC+w3ca6wpT5f6BdiauSbgRcSMSDqywRUC/Pm1c6xUKogW/g1x96AflWlVD3IxAbMTB8D/hFKlKWPAaeEEsW+HGQ3C78O2BvwO4aFmaN7fTBghvBrv60BVgzdQjU/ahRKEzAAQItQ7TEfDFgg/PqnkwHiuHMhF3kehYqXbYeTARFJiw0ej38VioTfu5xt75SkFOd4OgObJSxucg4lvhS2OB2bPKSfgWeEPzRbg87KssTWCKs9M+BpSW7kdTX1Jon6QW8K75jFdgmDKrUGVkiTu1s8MeBVSe/HlF0Yf5am19e4Tr+SA5LeX1Zv5AnpHFxl2FX6M3hSWvCXr3GMMGLzxLTcNfo3cI+h5ctKm/KOIda7Qj/b5q3+ivZjOt+xfWbdwWzD9OfyqE1/ryTizA7bmnDa5HsZ63jJpq82JlLixlL+7VBqEDFRDMy7+J1tL8NM9D7CRxSKPY5xI4sS3rSPc7djPYzD8rEtX2E9digUJxPHEUEbOtCDqFMSlvnIQzkqEUYYzq7xG6y2mMwEv0Y/cciAs+AGjvpEv50hMz5iNa/6QP8ngw+LvM9QpbQ6vmeu2YMmjzs9Iz/Grcwyf9RbXMcLHtA/6160Bc7iR3HVVKYR47aJSlL3jCjjdg65snB2eXZt5W3czNMGyUf5meKF0eieqOXWKX9a08UVNvLZZNLHSf+LiUWoRRUqMB8lyMGNCiqDuIxudKADB3HEiiXXv+m/YWXCyX/3J0s5QIAAAQIECBAgwAT+Ay5au/oehdReAAAAAElFTkSuQmCC'
const DOOR = '/api/method/doco.pendientes.aviso.desde_aviso'
const SHOWN = '/api/method/doco_marketing.api.push.mostrado'

self.addEventListener('push', (event) => {
  const received = Date.now()
  let data
  try {
    data = event.data ? event.data.json() : {}
  } catch (e) {
    data = { body: event.data ? event.data.text() : '' }
  }
  const acciones = (Array.isArray(data.acciones) ? data.acciones : [])
    .filter((a) => a && a.accion && a.t)
    .slice(0, 2)
  const shown = self.registration.showNotification(data.title || 'CRM', {
    body: data.body || '',
    icon: ICON,
    badge: BADGE,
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
      tokens: Object.fromEntries(acciones.map((a) => [String(a.accion), a.t])),
    },
  })
  // The event ends soon after the notice is up: Chrome counts the notices on the
  // screen when it ends, and one the person already opened would look like a push
  // that showed nothing.
  event.waitUntil(
    shown.then(() =>
      Promise.race([tellShown(data.mostrado, received), pause(1500)]),
    ),
  )
})

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

// The receipt: this phone showed the notice, how long ago, and how long the
// browser took to paint it. No session and no answer; it never throws.
async function tellShown(token, received) {
  if (!token) return
  const shownAt = Date.now()
  for (const wait of [0, 2000, 8000]) {
    if (wait) await pause(wait)
    try {
      const res = await fetch(SHOWN, {
        method: 'POST',
        credentials: 'omit',
        keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          t: token,
          hace: Date.now() - shownAt,
          tardo: shownAt - received,
        }),
      })
      if (res.status < 500 && res.status !== 429) return
    } catch (e) {
      /* no network yet: once more in a moment */
    }
  }
}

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
          badge: BADGE,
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
