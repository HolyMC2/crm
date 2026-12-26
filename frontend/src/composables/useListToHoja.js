// Reusable 1-tap «Abrir en Hoja» & «Fijar en Tablero» actions for /crm lists.
import { computed, defineAsyncComponent, ref } from 'vue'
import { useRouter } from 'vue-router'
import { toast } from 'frappe-ui'
import { HOME as HOJAS_HOME, hojasApi, problemOf } from '@/hojas/hoja'
import { tablerosApi } from '@/tableros/board'

const PIN_BOARDS_PREFETCH_TTL_MS = 15000
let pinSheetModulePromise = null
let prefetchedPinBoards = null

const loadPinSheetModule = () => {
  if (!pinSheetModulePromise) {
    pinSheetModulePromise = import('@/components/hojas/PinToTableroSheet.vue')
  }
  return pinSheetModulePromise
}

export const PinToTableroSheet = defineAsyncComponent(loadPinSheetModule)

/** Warm the PinToTableroSheet chunk and user's board list before tapping «Fijar en Tablero». */
export function prefetchPinToTablero() {
  loadPinSheetModule().catch(() => {
    pinSheetModulePromise = null
  })
  const now = Date.now()
  if (
    !prefetchedPinBoards ||
    now - prefetchedPinBoards.at >= PIN_BOARDS_PREFETCH_TTL_MS
  ) {
    const promise = Promise.resolve(tablerosApi('listar'))
    promise.catch(() => {
      if (prefetchedPinBoards?.promise === promise) prefetchedPinBoards = null
    })
    prefetchedPinBoards = { at: now, promise }
  }
}

/** Consume a fresh prefetched boards promise once (returns null when cold/stale). */
export function takePrefetchedPinBoards() {
  const entry = prefetchedPinBoards
  prefetchedPinBoards = null
  if (!entry) return null
  if (Date.now() - entry.at >= PIN_BOARDS_PREFETCH_TTL_MS) return null
  return entry.promise
}

/** Test helper to clear any in-flight boards prefetch. */
export function resetPinPrefetch() {
  prefetchedPinBoards = null
}

const SUMMABLE_SOURCES = new Set([
  'ventas',
  'compras',
  'productos',
  'reparaciones',
  'cobranza',
])
const COST_GATED_SOURCES = new Set(['compras'])

function tr(message, replace, context = null) {
  if (typeof window !== 'undefined' && typeof window.__ === 'function')
    return window.__(message, replace, context)
  return message.replace(/{(\d+)}/g, (match, n) =>
    replace?.[n] !== undefined ? replace[n] : match,
  )
}

/** True when the signed-in user must not see buying costs or margins. */
export function isCostHidden(boot = null) {
  if (boot?.cost_hidden === true || boot?.cost_visible === false) return true
  if (boot?.money_hidden === true) return true
  const frappeBoot =
    typeof window !== 'undefined' ? window.frappe?.boot || window.boot : null
  if (Number(frappeBoot?.muelle_cost_hidden) === 1) return true
  if (Number(frappeBoot?.muelle_money_hidden) === 1) return true
  return false
}

/** True when the signed-in user must not see business money totals. */
export function isMoneyHidden(boot = null) {
  if (boot?.money_hidden === true) return true
  const frappeBoot =
    typeof window !== 'undefined' ? window.frappe?.boot || window.boot : null
  return Number(frappeBoot?.muelle_money_hidden) === 1
}

/** Remove empty/nullish filter values while keeping booleans and numbers. */
export function cleanListFilters(filters) {
  if (!filters || typeof filters !== 'object' || Array.isArray(filters))
    return {}
  const out = {}
  for (const [key, value] of Object.entries(filters)) {
    if (value === undefined || value === null || value === '') continue
    if (Array.isArray(value) && value.length === 0) continue
    out[key] = value
  }
  return out
}

/** Build the wire payload for `doco.hojas.api.hoja_from_list`. */
export function buildListPayload({
  source,
  filters,
  columns,
  sort,
  title,
  limit,
} = {}) {
  const payload = {
    source: String(source || '').trim(),
    filters: JSON.stringify(cleanListFilters(filters)),
  }
  if (Array.isArray(columns) && columns.length)
    payload.columns = JSON.stringify(columns)
  if (sort)
    payload.sort = typeof sort === 'string' ? sort : JSON.stringify(sort)
  if (title) payload.title = String(title).trim()
  if (limit) payload.limit = Number(limit)
  return payload
}

/**
 * Metrics offered in «Fijar en Tablero»:
 * - Always offers `Conteo` and `Lista`.
 * - Offers `Suma` ONLY when money is visible, cost is visible (for cost-gated
 *   sources like `compras`), the source is summable, and `allowedMetrics` (if
 *   supplied) includes `'sum'`.
 */
export function metricOptionsFor({
  source,
  costHidden = false,
  moneyHidden = false,
  allowedMetrics = null,
} = {}) {
  const key = String(source || '')
    .trim()
    .toLowerCase()
  const sumAllowed =
    SUMMABLE_SOURCES.has(key) &&
    !moneyHidden &&
    !(costHidden && COST_GATED_SOURCES.has(key)) &&
    (!Array.isArray(allowedMetrics) || allowedMetrics.includes('sum'))

  const options = [
    {
      value: 'count',
      label: tr('Count', null, 'ListasAHojas'),
      hint: tr('Number of records in this list', null, 'ListasAHojas'),
      icon: 'lucide-hash',
    },
  ]
  if (sumAllowed) {
    options.push({
      value: 'sum',
      label: tr('Sum', null, 'ListasAHojas'),
      hint: tr('Total of visible amounts', null, 'ListasAHojas'),
      icon: 'lucide-sigma',
    })
  }
  options.push({
    value: 'list',
    label: tr('List', null, 'ListasAHojas'),
    hint: tr('Live rows table', null, 'ListasAHojas'),
    icon: 'lucide-table',
  })
  return options
}

/**
 * Wire «Abrir en Hoja» and «Fijar en Tablero» into any `/crm` list menu.
 *
 * `getSpec()` returns `{ source, filters, columns?, sort?, title?, boot?, costHidden?, moneyHidden? }`.
 */
export function useListToHoja(getSpec, options = {}) {
  const router = options.router || useRouter()
  const openingHoja = ref(false)
  const pinOpen = ref(false)
  const pinMounted = ref(false)
  const pinSpec = ref(null)

  function snapshotSpec() {
    const raw = typeof getSpec === 'function' ? getSpec() || {} : getSpec || {}
    const costHidden =
      typeof raw.costHidden === 'boolean'
        ? raw.costHidden
        : isCostHidden(raw.boot)
    const moneyHidden =
      typeof raw.moneyHidden === 'boolean'
        ? raw.moneyHidden
        : isMoneyHidden(raw.boot)
    return {
      source: raw.source || '',
      filters: cleanListFilters(raw.filters),
      columns: Array.isArray(raw.columns) ? [...raw.columns] : undefined,
      sort: raw.sort || undefined,
      title: raw.title || '',
      costHidden,
      moneyHidden,
    }
  }

  async function openInHoja() {
    if (openingHoja.value) return null
    const spec = snapshotSpec()
    if (!spec.source) return null
    openingHoja.value = true
    try {
      const created = await hojasApi('hoja_from_list', buildListPayload(spec))
      if (created?.name) {
        await router.push(`${HOJAS_HOME}/${created.name}`)
      }
      return created
    } catch (error) {
      toast.error(problemOf(error).detail)
      return null
    } finally {
      openingHoja.value = false
    }
  }

  function openPinSheet() {
    pinSpec.value = snapshotSpec()
    pinMounted.value = true
    pinOpen.value = true
  }

  function prefetchPin() {
    prefetchPinToTablero()
  }

  const dropdownItems = computed(() => [
    {
      label: tr('Open in Sheet', null, 'ListasAHojas'),
      icon: 'table',
      onClick: () => openInHoja(),
    },
    {
      label: tr('Pin to Board', null, 'ListasAHojas'),
      icon: 'layout-dashboard',
      onClick: () => openPinSheet(),
    },
  ])

  const accionesItems = computed(() => [
    {
      key: 'hoja-abrir',
      label: tr('Open in Sheet', null, 'ListasAHojas'),
      icon: 'lucide-sheet',
      allowed: true,
    },
    {
      key: 'tablero-fijar',
      label: tr('Pin to Board', null, 'ListasAHojas'),
      icon: 'lucide-layout-dashboard',
      allowed: true,
    },
  ])

  function handleAction(action) {
    const key = typeof action === 'string' ? action : action?.key
    if (key === 'hoja-abrir') {
      openInHoja()
      return true
    }
    if (key === 'tablero-fijar') {
      openPinSheet()
      return true
    }
    return false
  }

  return {
    openingHoja,
    pinOpen,
    pinMounted,
    pinSpec,
    openInHoja,
    openPinSheet,
    prefetchPin,
    dropdownItems,
    accionesItems,
    handleAction,
  }
}
