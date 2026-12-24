import {
  createBundleWatcher,
  isChunkLoadError,
  registerSwapBlocker,
} from '@/vendor/muelle-shell/live-sync'
import {
  nobodyAsked,
  opensLater,
  serverAnswers,
  signalBack,
} from '@/utils/signal'
import { toast } from 'frappe-ui'

// Silent update: @muelle/live-sync moves the tab to a new build at a safe moment
// (hidden, idle or the next route change), never with typed text, an open dialog
// or an unsaved draft, and recovers lazy chunks that vanished after a deploy. A
// prompt only when a vanished chunk cannot be recovered silently (recoverChunk).
// A file that does not load because there is no signal is not a new version: the
// page stays, says so, and tries again when the server answers.
// Components with unsaved in-memory edits or a live call add their own blockers
// (editSwapBlocker, callSwapBlocker).
export function installSwapBlockers() {
  return [
    registerSwapBlocker('muelle-drafts', () =>
      Boolean(window.__MUELLE_HAS_DRAFT__),
    ),
  ]
}

export const NEW_VERSION_TOAST = 'crm-new-version'
export const NO_SIGNAL_TOAST = 'crm-no-signal'
let reloading = false
let promptedAt = 0
let recovering = null
let reported = new WeakSet()
let pressedAt = -Infinity
// A file that fails this long after a press is what the press needed.
const PRESS_MS = 3000

function showNewVersion(target) {
  toast.info('Hay una versión nueva de Muelle', {
    id: NEW_VERSION_TOAST,
    description: 'Recarga para seguir; te quedas en esta página.',
    duration: Infinity,
    action: {
      label: 'Recargar',
      // The signal may be gone by now: without the server there is no page to go to.
      onClick: async () => {
        if (await serverAnswers()) window.location.assign(target)
        else showNoSignal()
      },
    },
  })
}

function showNoSignal(opens = false) {
  toast.info(__('No signal'), {
    id: NO_SIGNAL_TOAST,
    description: opens
      ? __('It opens by itself when the signal returns.')
      : __('Try again when the signal returns. You stay on this page.'),
    // it lies over the box the person writes in; the amber line stays
    duration: 6000,
  })
  signalBack().then(() => toast.dismiss(NO_SIGNAL_TOAST))
}

/**
 * A lazy chunk of this tab's build failed to load (`error`). With no signal the page
 * stays and says so, and `again` (the page the person was going to) runs when it
 * returns. A file nobody pressed for (loaded ahead, or by the page itself) says
 * nothing: a notice would cover what the person is doing. Else the deploy outran the
 * retention of old builds (retain-builds.mjs) or the server is restarting: 'reload',
 * or 'prompt' when something on screen would be lost.
 */
export async function recoverChunk(
  watcher,
  target,
  {
    error = null,
    notify = showNewVersion,
    offline = showNoSignal,
    again = null,
    pressed = Date.now() - pressedAt < PRESS_MS,
  } = {},
) {
  if (reloading) return 'reload'
  // One failure reaches us twice (router.onError and vite:preloadError): the first,
  // which knows the page asked for, answers for both.
  if (error && reported.has(error)) return 'reported'
  if (error) reported.add(error)
  const opens = !again && opensLater()
  if (!(await serverAnswers())) {
    const later = Boolean(again) || opensLater()
    if (later || (pressed && !nobodyAsked(error))) offline(later)
    if (again) signalBack().then(again)
    return 'no-signal'
  }
  // It is being loaded again (withSignal); a second failure comes back here.
  if (opens) return 'later'
  if (reloading) return 'reload'
  if (Date.now() - promptedAt < 1000) return 'prompt'
  return (recovering ||= vanished().finally(() => (recovering = null)))

  async function vanished() {
    const outcome = await watcher.recoverChunk(target)
    if (outcome === 'reload') reloading = true
    // the signal went while it asked: the next press says so
    if (outcome !== 'later') return outcome
    promptedAt = Date.now()
    notify(target)
    return 'prompt'
  }
}

export function resetChunkRecoveryForTests() {
  reloading = false
  promptedAt = 0
  recovering = null
  reported = new WeakSet()
  pressedAt = -Infinity
}

function currentHref() {
  const { pathname, search, hash } = window.location
  return pathname + search + hash
}

// `runningEntry` is the entry chunk's import.meta.url (passed from main.js).
export function installSilentUpdate(router, runningEntry) {
  const watcher = createBundleWatcher({
    versionUrl: '/assets/crm/frontend/version.json',
    runningEntry,
    app: 'crm',
  })
  installSwapBlockers()
  window.addEventListener('click', () => (pressedAt = Date.now()), {
    capture: true,
    passive: true,
  })
  router.beforeEach((to) => {
    if (watcher.navigateIfStale('/crm' + to.fullPath)) return false
  })
  router.onError((error, to) => {
    if (!isChunkLoadError(error)) return
    // the page asked for with no signal opens when it returns, unless the person
    // went somewhere else meanwhile
    const from = router.currentRoute.value.fullPath
    const again = () =>
      router.currentRoute.value.fullPath === from && router.push(to.fullPath)
    recoverChunk(watcher, '/crm' + to.fullPath, { error, again })
  })
  // Lazy components outside the router (command palette, shortcut sheet,
  // notifications, the Ventas frame) fail here; Vite reports every failed
  // dynamic import and preload as `vite:preloadError`. A failed route chunk
  // fires it too: wait a task so router.onError recovers to the route the
  // worker was going to, not the one they are leaving.
  window.addEventListener('vite:preloadError', ({ payload: error }) => {
    setTimeout(() => recoverChunk(watcher, currentHref(), { error }), 0)
  })
  // The SW's scope is /assets/crm/frontend/ and never controls /crm: ask for
  // that scope explicitly so its push handler stays current.
  navigator.serviceWorker
    ?.getRegistration('/assets/crm/frontend/')
    .then((registration) => registration?.update())
    .catch(() => {})
  return watcher
}
