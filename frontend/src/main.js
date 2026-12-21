// Build tag — a global side-effect (survives minification, unlike a comment) so
// bumping it forces a fresh content-hashed bundle when an old hash gets poisoned
// in a CDN cache (a 404 cached during a deploy/warm-up window).
window.__CRM_BUILD__ = '2026-06-24a'
import './index.css'
import './utils/resourceConfig'
import './uiHost'

import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { createDialog } from './utils/dialogs'
import { initSocket } from './socket'
import router from './router'
import { setAppRouter } from './utils/appRouter'
import { listenForPushNavigation } from './utils/pushNavigate'
import { installRecordPrefetch } from './utils/recordPrefetch'
import './utils/recordLoaders'
import { installTelemetry } from './utils/startupTelemetry'
import {
  loadWholeDictionary,
  mountWhenTranslated,
  wholeDictionaryFor,
} from './utils/translationsReady'
import { loadShell } from './composables/muelleShell'
import translationPlugin from './translation'
import App from './App.vue'

setAppRouter(router)

// A signed-in page shows the shell chrome on every route and the chrome needs
// the boot: both start with the entry instead of after the mount has rendered
// App.vue and fetched MuelleShell's chunk (the same specifier as App.vue, so
// it is that chunk). A saved boot refreshes in the background as before.
// The socket's handshake authenticates against the backend: it waits for the
// first screen's data like the other deferred work. Pages bind their listeners
// on setup, before the connect; an event in the meantime is not replayed, so
// the wait is short.
const SOCKET_DELAY_MS = 1500
function connectAfterFirstRoute(socket) {
  afterFirstRoute(router, () => socket.connect(), { delay: SOCKET_DELAY_MS })
}

function startShell() {
  const user = document.cookie
    .split('; ')
    .find((part) => part.startsWith('user_id='))
    ?.slice(8)
  if (!user || user === 'Guest') return
  loadShell().catch(() => {})
  import('@/components/shell/MuelleShell.vue').catch(() => {})
}

function loadPrintingRuntime() {
  if (
    !Array.isArray(window.installed_apps) ||
    !window.installed_apps.includes('doco')
  ) {
    return
  }
  const src = '/assets/doco/js/printing_runtime.js?v=20260926a'
  const url = new URL(src, document.baseURI).href
  if (Array.from(document.scripts).some((script) => script.src === url)) return
  const printRuntime = document.createElement('script')
  printRuntime.src = src
  document.head.appendChild(printRuntime)
}

import { FrappeUI, Button, frappeRequest } from 'frappe-ui'
import { lazyGlobalComponents, prefetchGlobals } from './utils/lazyGlobals'

// The lucide sprite for Icon.vue / IconPicker loads after first paint (idle).
import { ensureLucideSprite } from './utils/lucideSprite'
import { installSilentUpdate } from './utils/silentUpdate'
import { afterFirstRoute, warmAfterFirstRoute } from './utils/prefetch'
import { watchInstallPrompt } from './composables/shellInstall'

let globalComponents = {
  Button,
  ...lazyGlobalComponents,
}

// create a pinia instance
let pinia = createPinia()

let app = createApp(App)

app.config.errorHandler = (err, _instance, info) => {
  console.error('[CRM]', info, err)
  if (typeof window === 'undefined') return
  try {
    if (typeof window.docoSupport?.captureError === 'function') {
      window.docoSupport.captureError(err, info)
      return
    }
    if (window.docoSupport && typeof ErrorEvent === 'function') {
      const error = err instanceof Error ? err : new Error(String(err))
      window.dispatchEvent(
        new ErrorEvent('error', {
          error,
          message: String(error),
          filename: window.location?.href || '',
        }),
      )
    }
  } catch {
    // Reporting cannot disrupt error handling.
  }
}

// The landing route mounts with the dictionary's first part: a route it does
// not cover waits for the whole set (utils/translationsReady.js) before its
// chunk loads, so the page and any table its modules translate once are in
// the worker's language. Registered after router.js's own guard (which sends
// Home to Hoy) and before the router starts its first navigation.
router.beforeEach(wholeDictionaryFor)

// frappe-ui 1.0 opens no socket and installs no v1 `resources` option API
// (crm uses neither); the boot-aware socket is created below and set as $socket.
app.use(FrappeUI)
app.use(pinia)
app.use(router)
app.use(translationPlugin)
for (let key in globalComponents) {
  app.component(key, globalComponents[key])
}
// Optional telemetry asks boot_config: after the first route, not during it.
afterFirstRoute(router, () => installTelemetry(app))

app.config.globalProperties.$dialog = createDialog

let socket
if (import.meta.env.DEV) {
  // Signed-in users get the path-aware boot (Contactos is neutral); a guest
  // falls back to the upstream guest boot, which leads to the login page.
  frappeRequest({
    url: '/api/method/crm.www.crm.get_shell_context_for_dev',
    params: { path: window.location.pathname },
  })
    .catch(() =>
      frappeRequest({ url: '/api/method/crm.www.crm.get_context_for_dev' }),
    )
    .then((values) => {
      for (let key in values) {
        window[key] = values[key]
      }
      loadPrintingRuntime()
      socket = initSocket()
      app.config.globalProperties.$socket = socket
      connectAfterFirstRoute(socket)
      startShell()
      mountWhenTranslated(() => app.mount('#app'))
    })
} else {
  // The print-job consumer polls every 5 s anyway: it starts once the first
  // route is up instead of competing with its load.
  afterFirstRoute(router, loadPrintingRuntime)
  socket = initSocket()
  app.config.globalProperties.$socket = socket
  connectAfterFirstRoute(socket)
  startShell()
  // The first render reads the dictionary (App.vue): the mount waits for its
  // script, which the page loads after this entry so both come in parallel,
  // or mounts at once with the dictionary this browser kept from its last load.
  mountWhenTranslated(() => app.mount('#app'))
  // On the landing route that script is the first part: the whole set loads
  // once the first route's chunks are in, not beside them.
  const loadWhole = () => loadWholeDictionary()
  Promise.resolve(router.isReady()).then(loadWhole, loadWhole)
  setTimeout(loadWhole, 10000)
}

if (import.meta.env.DEV) {
  window.$dialog = createDialog
}

// Push click → open the conversation in THIS tab. The SW cannot navigate a page it
// does not control (scope trap below), so it posts the URL and we route in-app.
listenForPushNavigation(router)
// A finger on a row starts its record's read (utils/recordPrefetch.js).
installRecordPrefetch(router)
watchInstallPrompt()

if (!import.meta.env.DEV) installSilentUpdate(router, import.meta.url)

// Warm the icon sprite (~480 KB) and the lazy form widgets once the first
// route is up, not during its load (Icon.vue requests the sprite itself when an
// icon renders first). SPEC §4: the first route loads ≤ 60 scripts. A phone or
// a slow line skips the warm-up: both load on first use (F22).
warmAfterFirstRoute(router, () => {
  ensureLucideSprite()
  prefetchGlobals()
})
