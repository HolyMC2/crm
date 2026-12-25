import { computed, ref, toValue, watch } from 'vue'
import { errorText } from '@/utils/errorText'

export const CHAIN_ENDPOINT = 'doco.docoutils.cadena.grafo.cadena_de'
export const CHAIN_CACHE_TTL_MS = 45_000
const MAX_CACHE_ENTRIES = 120

// In-memory short-TTL cache scoped per (site, user, roles hash) so switching
// back and forth between connected records paints at once without leaking across users.
const cache = new Map()
const inflight = new Map()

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
  if (now - entry.at > CHAIN_CACHE_TTL_MS) {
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

export function clearDocumentChainCache() {
  cache.clear()
  inflight.clear()
}

function normalizePayload(raw) {
  if (!raw || typeof raw !== 'object') return null
  const msg = raw.message && typeof raw.message === 'object' ? raw.message : raw
  if (!Array.isArray(msg.nodes)) return null
  return {
    root: msg.root || null,
    nodes: msg.nodes,
    edges: Array.isArray(msg.edges) ? msg.edges : [],
    ledger: msg.ledger && typeof msg.ledger === 'object' ? msg.ledger : null,
    meta: msg.meta && typeof msg.meta === 'object' ? msg.meta : {},
  }
}

async function defaultFetchChain(doctype, name) {
  if (typeof globalThis.fetch !== 'function') return null
  const query = new URLSearchParams({ doctype, name })
  const headers = { Accept: 'application/json' }
  if (typeof window !== 'undefined' && window.location?.hostname) {
    headers['X-Frappe-Site-Name'] = window.location.hostname
  }
  const response = await globalThis.fetch(
    `/api/method/${CHAIN_ENDPOINT}?${query.toString()}`,
    {
      method: 'GET',
      headers,
      credentials: 'same-origin',
    },
  )
  if (!response) return null
  // Missing endpoint, unsupported type or forbidden record degrades quietly.
  if (
    response.status === 401 ||
    response.status === 403 ||
    response.status === 404
  ) {
    return {
      root: { doctype, name },
      nodes: [],
      edges: [],
      ledger: null,
      meta: { total_nodes: 0, hidden: true },
    }
  }
  let body
  try {
    body = await response.json()
  } catch {
    body = null
  }
  if (!response.ok) {
    const err = new Error(CHAIN_ENDPOINT)
    err.status = response.status
    err.exc_type = body?.exc_type || ''
    err.messages = body?._server_messages || body?.message || ''
    throw err
  }
  return (
    normalizePayload(body) || {
      root: { doctype, name },
      nodes: [],
      edges: [],
      ledger: null,
      meta: { total_nodes: 0 },
    }
  )
}

/**
 * Fetch and cache the document chain for `(doctype, name)`.
 * Accepts reactive refs/getters or plain strings and an optional `fetcher` for tests.
 */
export function useDocumentChain(
  doctypeSource,
  nameSource,
  { immediate = true, fetcher = defaultFetchChain } = {},
) {
  const chain = ref(null)
  const loading = ref(false)
  const error = ref('')
  let requestToken = 0

  async function load({ force = false } = {}) {
    const doctype = String(toValue(doctypeSource) || '').trim()
    const name = String(toValue(nameSource) || '').trim()
    if (!doctype || !name || name === 'nuevo') {
      chain.value = null
      error.value = ''
      loading.value = false
      return null
    }

    const key = cacheKey(doctype, name)
    if (!force) {
      const cached = readCache(key)
      if (cached) {
        chain.value = cached
        error.value = ''
        loading.value = false
        return cached
      }
    }

    const token = ++requestToken
    loading.value = true
    error.value = ''

    let promise = !force ? inflight.get(key) : null
    if (!promise) {
      promise = Promise.resolve()
        .then(() => fetcher(doctype, name))
        .then((raw) => {
          const parsed = normalizePayload(raw)
          if (parsed) writeCache(key, parsed)
          return parsed
        })
        .finally(() => {
          if (inflight.get(key) === promise) inflight.delete(key)
        })
      inflight.set(key, promise)
    }

    try {
      const data = await promise
      if (token === requestToken) {
        chain.value = data
        error.value = ''
      }
      return data
    } catch (err) {
      if (token === requestToken) {
        error.value = errorText(
          err,
          typeof window !== 'undefined' && typeof window.__ === 'function'
            ? window.__('Could not load the document chain.', null, 'Cadena')
            : 'No se pudo cargar la cadena de documentos.',
        )
      }
      return null
    } finally {
      if (token === requestToken) loading.value = false
    }
  }

  const reload = () => load({ force: true })
  const isEmpty = computed(
    () => !loading.value && !error.value && !(chain.value?.nodes?.length > 1),
  )

  if (immediate) {
    watch(
      () => [
        String(toValue(doctypeSource) || '').trim(),
        String(toValue(nameSource) || '').trim(),
      ],
      () => {
        load()
      },
      { immediate: true },
    )
  }

  return {
    chain,
    loading,
    error,
    reload,
    load,
    isEmpty,
  }
}
