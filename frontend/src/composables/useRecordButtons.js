import { computed, ref, toValue, watch } from 'vue'
import { call } from 'frappe-ui'
import { errorText } from '@/utils/errorText'

export const BOTONES_CTX = 'Botones'
export const BOTONES_API = 'doco.docoutils.assistant.automation.botones_api'
export const BOTONES_PARA_ENDPOINT = `${BOTONES_API}.botones_para`
export const EJECUTAR_BOTON_ENDPOINT = `${BOTONES_API}.ejecutar_boton`
export const DESHACER_BOTON_ENDPOINT = `${BOTONES_API}.deshacer_boton`
export const MAX_RECORD_BUTTONS = 3
export const BUTTONS_CACHE_TTL_MS = 30_000
const MAX_CACHE_ENTRIES = 120

// Scoped short-TTL cache per (site, user_id, shell_scope) so switching records
// feels instant while never leaking permissions between users.
const cache = new Map()
const inflightReads = new Map()
let requestCounter = 0

function cacheKey(doctype, name) {
  let scope = ''
  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    const cookieUser =
      document.cookie
        .split('; ')
        .find((part) => part.startsWith('user_id='))
        ?.slice(8) || ''
    scope = `${window.site_name || window.location?.host || ''}:${decodeURIComponent(cookieUser)}:${window.shell_scope || ''}`
  }
  return `${scope}\u0000${doctype}\u0000${name}`
}

function readCache(key, now = Date.now()) {
  const entry = cache.get(key)
  if (!entry) return null
  if (now - entry.at > BUTTONS_CACHE_TTL_MS) {
    cache.delete(key)
    return null
  }
  return entry.data
}

function writeCache(key, data, now = Date.now()) {
  if (cache.has(key)) cache.delete(key)
  cache.set(key, { at: now, data })
  while (cache.size > MAX_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value
    cache.delete(oldest)
  }
}

export function clearRecordButtonsCache() {
  cache.clear()
  inflightReads.clear()
}

export function makeClientRequestId(boton) {
  requestCounter += 1
  const stamp = Date.now().toString(36)
  const rand =
    typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID().slice(0, 12)
      : Math.random().toString(36).slice(2, 10)
  return `btn-${String(boton || 'x').slice(0, 16)}-${stamp}-${requestCounter}-${rand}`
}

function normalizeButtonsPayload(raw) {
  if (!raw || typeof raw !== 'object') return []
  const msg = raw.message && typeof raw.message === 'object' ? raw.message : raw
  const list = Array.isArray(msg.buttons) ? msg.buttons : []
  return list.slice(0, MAX_RECORD_BUTTONS)
}

async function defaultFetchRecordButtons(doctype, name) {
  try {
    const raw = await call(BOTONES_PARA_ENDPOINT, { doctype, name })
    return normalizeButtonsPayload(raw)
  } catch {
    // Forbidden, unauthenticated, or unsupported records degrade silently (0 leak).
    return []
  }
}

async function defaultExecuteButton({
  boton,
  doctype,
  name,
  client_request_id,
  confirm_money = 0,
}) {
  return call(EJECUTAR_BOTON_ENDPOINT, {
    boton,
    doctype,
    name,
    client_request_id,
    confirm_money: confirm_money ? 1 : 0,
  })
}

async function defaultUndoButton(undoToken) {
  return call(DESHACER_BOTON_ENDPOINT, { undo_token: undoToken })
}

/** Admin CRUD helpers for /crm/disparadores -> «Botones» tab. */
export const fetchBotonCatalog = () => call(`${BOTONES_API}.boton_catalog`)
export const fetchBotones = (referenceDoctype = null) =>
  call(
    `${BOTONES_API}.list_botones`,
    referenceDoctype ? { reference_doctype: referenceDoctype } : {},
  )
export const saveBoton = (spec) =>
  call(`${BOTONES_API}.save_boton`, { spec: JSON.stringify(spec) })
export const reorderBotones = (referenceDoctype, orderedNames) =>
  call(`${BOTONES_API}.reorder_botones`, {
    reference_doctype: referenceDoctype,
    ordered_names: JSON.stringify(orderedNames),
  })
export const toggleBoton = (name, active) =>
  call(`${BOTONES_API}.toggle_boton`, { name, active: active ? 1 : 0 })

/**
 * Load and execute pinned custom buttons («Botones propios») for a single record.
 * Guarantees <= 3 pills, <100 ms optimistic tap state, double-tap idempotency,
 * and 1-tap undo when the server returns an `undo_token`.
 */
export function useRecordButtons(
  doctypeSource,
  nameSource,
  {
    immediate = true,
    fetcher = defaultFetchRecordButtons,
    executor = defaultExecuteButton,
    undoer = defaultUndoButton,
  } = {},
) {
  const buttons = ref([])
  const loading = ref(false)
  const error = ref('')
  const busyId = ref('')
  const optimisticText = ref('')
  const lastReceipt = ref(null)
  const undoing = ref(false)

  let readToken = 0
  const inflightExecs = new Map()
  const activeRequestIds = new Map()

  async function load({ force = false } = {}) {
    const doctype = String(toValue(doctypeSource) || '').trim()
    const name = String(toValue(nameSource) || '').trim()
    if (!doctype || !name || name === 'nuevo') {
      buttons.value = []
      error.value = ''
      loading.value = false
      return []
    }

    const key = cacheKey(doctype, name)
    if (!force) {
      const cached = readCache(key)
      if (cached) {
        buttons.value = cached
        error.value = ''
        loading.value = false
        return cached
      }
    }

    const token = ++readToken
    loading.value = true
    error.value = ''

    let promise = !force ? inflightReads.get(key) : null
    if (!promise) {
      promise = Promise.resolve()
        .then(() => fetcher(doctype, name))
        .then((raw) => {
          const list = Array.isArray(raw)
            ? raw.slice(0, MAX_RECORD_BUTTONS)
            : normalizeButtonsPayload(raw)
          writeCache(key, list)
          return list
        })
        .finally(() => {
          if (inflightReads.get(key) === promise) inflightReads.delete(key)
        })
      inflightReads.set(key, promise)
    }

    try {
      const list = await promise
      if (token === readToken) {
        buttons.value = list
        error.value = ''
      }
      return list
    } catch {
      // Custom buttons are optional; fail silently on read so the core record never degrades.
      if (token === readToken) {
        buttons.value = []
      }
      return []
    } finally {
      if (token === readToken) loading.value = false
    }
  }

  async function execute(
    button,
    { confirmMoney = false, clientRequestId } = {},
  ) {
    const doctype = String(toValue(doctypeSource) || '').trim()
    const name = String(toValue(nameSource) || '').trim()
    const boton = typeof button === 'string' ? button : button?.name
    const label = typeof button === 'string' ? '' : button?.label || ''
    if (!boton || !doctype || !name) return null

    const execKey = `${boton}\u0000${doctype}\u0000${name}`
    // Double-tap safe: if this exact button is already running, return the in-flight promise.
    if (inflightExecs.has(execKey)) {
      return inflightExecs.get(execKey)
    }

    const reqId =
      clientRequestId ||
      activeRequestIds.get(execKey) ||
      makeClientRequestId(boton)
    activeRequestIds.set(execKey, reqId)

    // <100 ms optimistic feedback painted synchronously before awaiting network.
    busyId.value = boton
    optimisticText.value = label
    error.value = ''

    const run = Promise.resolve()
      .then(() =>
        executor({
          boton,
          doctype,
          name,
          client_request_id: reqId,
          confirm_money: confirmMoney ? 1 : 0,
        }),
      )
      .then((res) => {
        const result =
          res?.message && typeof res.message === 'object' ? res.message : res
        lastReceipt.value = {
          boton,
          label,
          status: result?.status || 'aplicada',
          receipt: result?.receipt || '',
          undo_token: result?.undo_token || null,
          proposal_name: result?.proposal_name || null,
          idempotent_replay: Boolean(result?.idempotent_replay),
        }
        return lastReceipt.value
      })
      .catch((failure) => {
        error.value = errorText(
          failure,
          typeof window !== 'undefined' && typeof window.__ === 'function'
            ? window.__(
                'Could not run this button. Try again.',
                null,
                BOTONES_CTX,
              )
            : 'No se pudo ejecutar este botón. Intenta de nuevo.',
        )
        return null
      })
      .finally(() => {
        inflightExecs.delete(execKey)
        activeRequestIds.delete(execKey)
        if (busyId.value === boton) {
          busyId.value = ''
          optimisticText.value = ''
        }
      })

    inflightExecs.set(execKey, run)
    return run
  }

  async function undo(tokenOverride = null) {
    const token = tokenOverride || lastReceipt.value?.undo_token
    if (!token || undoing.value) return null
    undoing.value = true
    error.value = ''
    try {
      const res = await undoer(token)
      const result =
        res?.message && typeof res.message === 'object' ? res.message : res
      lastReceipt.value = {
        ...(lastReceipt.value || {}),
        status: result?.status || 'deshecho',
        receipt:
          result?.receipt ||
          (typeof window !== 'undefined' && typeof window.__ === 'function'
            ? window.__('Change undone.', null, BOTONES_CTX)
            : 'Cambio deshecho.'),
        undo_token: null,
      }
      return result
    } catch (failure) {
      error.value = errorText(
        failure,
        typeof window !== 'undefined' && typeof window.__ === 'function'
          ? window.__('Could not undo this action.', null, BOTONES_CTX)
          : 'No se pudo deshacer esta acción.',
      )
      return null
    } finally {
      undoing.value = false
    }
  }

  function dismissReceipt() {
    lastReceipt.value = null
    error.value = ''
  }

  const visibleButtons = computed(() =>
    buttons.value.slice(0, MAX_RECORD_BUTTONS),
  )

  if (immediate) {
    watch(
      () => [
        String(toValue(doctypeSource) || '').trim(),
        String(toValue(nameSource) || '').trim(),
      ],
      () => {
        lastReceipt.value = null
        error.value = ''
        load()
      },
      { immediate: true },
    )
  }

  return {
    buttons: visibleButtons,
    loading,
    error,
    busyId,
    optimisticText,
    lastReceipt,
    undoing,
    load,
    reload: () => load({ force: true }),
    execute,
    undo,
    dismissReceipt,
  }
}
