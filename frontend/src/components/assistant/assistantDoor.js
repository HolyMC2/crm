// The shell's side of «Pregúntale a Muelle» before anyone asks. Boot asks
// shell_api.status once (E7: the rail item, the AppBar icon, ⌘J and the
// Surtido button show only when it says yes); nothing else of the assistant
// loads until a door opens it. MuelleShell mounts the sheet once a door has.
// The last answer is kept with the lists (utils/listCache.js), so the doors
// show at once and the check (about 800 ms on the server) waits until the
// first screen has its data.
import { ref } from 'vue'
import { call } from 'frappe-ui'
import { refused } from '@/composables/muelleShell'
import {
  dropCachedList,
  readCachedList,
  writeCachedList,
} from '@/utils/listCache'
import { afterFirstRoute, savesData } from '@/utils/prefetch'
import { ahead, withSignal } from '@/utils/signal'

export const ASSISTANT_API = 'doco.docoutils.assistant.shell_api'

/** True once a door opened the sheet; the sheet stays mounted after that. */
export const assistantWanted = ref(false)

/** shell_api.status said yes (null until the answer is in). */
export const assistantOn = ref(null)

/** What the shop's voice allows ({enabled, max_seconds}), known with the status. */
export const assistantVoice = ref(null)

const SAVED = 'assistant:status'
// After the first route: the check never competes with the first screen.
const CHECK_DELAY_MS = 1500
// A copy this young is not checked again: the answer changes when the Dueño
// turns the assistant on or off, which is rare, and the check is the
// heaviest call of the boot (about 400 ms and 300 queries on the server).
export const STATUS_FRESH_MS = 5 * 60 * 1000

let statusPromise = null
/** shell_api.status, asked once; every door reuses the answer, and a saved one younger than STATUS_FRESH_MS answers as the boot's does. */
export function loadAssistantStatus({ refresh = false } = {}) {
  if (statusPromise && !refresh) return statusPromise
  // A reload inside the window asked nothing at boot: Más, ⌘J and the sheet
  // answer from the same copy instead of asking on their first open.
  const saved = !refresh && readCachedList(SAVED, undefined, STATUS_FRESH_MS)
  if (saved) {
    settle(saved)
    return (statusPromise = Promise.resolve(saved))
  }
  statusPromise = call(`${ASSISTANT_API}.status`)
    .then((status) => {
      if (status) writeCachedList(SAVED, status)
      return status || { enabled: false }
    })
    .catch((error) => {
      // Offline or a blip keeps the last answer; a refusal drops it.
      if (!refused(error)) return readCachedList(SAVED) || { enabled: false }
      dropCachedList(SAVED)
      return { enabled: false }
    })
    .then((status) => {
      settle(status)
      return status
    })
  return statusPromise
}

function settle(status) {
  assistantOn.value = Boolean(status.enabled)
  assistantVoice.value = status.voice || null
}

/** The boot's ask: the last answer shows the doors at once and the fresh check runs once the first route has its data, unless the answer is younger than STATUS_FRESH_MS. */
export function bootAssistantStatus(router) {
  if (statusPromise || assistantOn.value !== null) return
  const saved = readCachedList(SAVED)
  if (saved) {
    settle(saved)
    if (readCachedList(SAVED, undefined, STATUS_FRESH_MS)) return
  }
  afterFirstRoute(router, () => loadAssistantStatus(), {
    delay: CHECK_DELAY_MS,
  })
}

/** Tests only. */
export function _resetAssistantDoor() {
  statusPromise = null
  warmed = false
  assistantWanted.value = false
  assistantOn.value = null
  assistantVoice.value = null
  dropCachedList(SAVED)
}

const assistantCode = () => import('./useAssistant')
const sheetCode = () => import('./AssistantSheet.vue')
let loading = null
/** useAssistant, loaded on first use; with no signal, when it returns. */
export function loadAssistant() {
  return (loading ||= withSignal(assistantCode)().catch((error) => {
    loading = null
    throw error
  }))
}

export const loadVoiceNoteBar = () => import('./VoiceNoteBar.vue')

const FILES_DELAY_MS = 8000
/** The assistant's files, once the first screen has long had its own: with no signal later, the star opens and holds a note. Never on data saver or 2g. */
export function warmAssistantFiles(router) {
  afterFirstRoute(
    router,
    () => {
      if (assistantOn.value !== true || savesData()) return
      ahead(assistantCode)
      ahead(loadVoiceNoteBar)
      ahead(sheetCode)
    },
    { delay: FILES_DELAY_MS },
  )
}

let warmed = false
/** A door's hover, focus or press: the sheet's code and the conversation are fetched while the pointer is still on its way, so the click opens a sheet with its messages instead of an empty one. */
export function warmAssistant() {
  if (assistantOn.value !== true) return
  if (!warmed) {
    warmed = true
    ahead(sheetCode).then((module) => (warmed = Boolean(module)))
  }
  ahead(assistantCode).then((module) => module?.prefetchHistory())
}
