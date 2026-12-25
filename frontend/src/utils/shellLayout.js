import { MOBILE_SLOTS, mobileSlots } from '@/vendor/muelle-shell/contracts'

/** The app that serves Contador (/contador): DIOT, 69-B, Anexo 24, IMSS, PTU. */
export const FISCAL_MX_APP = 'erpnext_mexico_compliance'

// Where each place the worker may open sits (Más › Personalizar). Frappe
// decides what exists (DD18); a layout only arranges it:
//   bar     the phone's bottom bar (Hoy first) and the top of the desktop rail
//   more    Más on the phone, the rest of the rail on desktop, in the saved order
//   hidden  folded under «Ocultos» in Más and the rail's «Más» menu; the palette
//           and links still open them
// A place is a module ({key, label, icon, to}) or a sibling app ({…, app: true}).
// The layout is the boot's: the worker's own, else the one the owner set for
// their puesto, else empty, and then the operational tier + contracts defaults
// fill the bar. Hidden is a flag: the saved order names hidden places too, so
// one shown again goes back to where it was.

/** 4 Operational Tiers (zero data migration, zero paywall gating). */
export const OPERATION_TIERS = Object.freeze([
  'starter',
  'growing',
  'multi_branch',
  'controller',
])

export const OPERATION_TIER_META = Object.freeze({
  starter: Object.freeze({
    key: 'starter',
    label: 'Empezar',
    short: 'Barra enfocada en 4 lugares para vender y cobrar hoy.',
    detail:
      'Deja al frente Hoy, POS, Productos (o tu giro) y Dinero. El resto queda disponible en Más y en la búsqueda.',
    surfaces: Object.freeze(['Hoy', 'POS', 'Productos', 'Dinero']),
  }),
  growing: Object.freeze({
    key: 'growing',
    label: 'En marcha',
    short:
      'Suma operación completa: ventas, compras, inventario, equipo y resultados.',
    detail:
      'Despliega Ventas, Compras, Inventario, Equipo y Resultados en tu navegación diaria.',
    surfaces: Object.freeze([
      'Ventas',
      'Compras',
      'Inventario',
      'Equipo',
      'Resultados',
    ]),
  }),
  multi_branch: Object.freeze({
    key: 'multi_branch',
    label: 'Cadena',
    short: 'Eleva Tiendas y operación multisucursal al frente.',
    detail:
      'Destaca Tiendas junto con Resultados, Inventario, Compras y Equipo para varias sucursales.',
    surfaces: Object.freeze([
      'Tiendas',
      'Resultados',
      'Inventario',
      'Compras',
      'Equipo',
    ]),
  }),
  controller: Object.freeze({
    key: 'controller',
    label: 'Modo Contador',
    short:
      'Superficie completa de Contabilidad y Bancos para cierre y control.',
    detail:
      'Pone al frente Bancos, Estados financieros, Pólizas, Cierre contable, Balanza y Catálogo.',
    surfaces: Object.freeze([
      'Bancos',
      'Estados financieros',
      'Pólizas',
      'Cierre contable',
      'Balanza',
      'Catálogo',
    ]),
  }),
})

/** Tiendas place elevated in `multi_branch` for owners/admins. */
export const TIENDAS_PLACE = Object.freeze({
  key: 'tiendas',
  label: 'Tiendas',
  icon: 'lucide-store',
  to: '/tiendas',
})

/** «Al día» (/crm/decidir): everything that waits for the person as one deck. A place, not a module: it reads Pendientes, Avisos and Agenda, so it shows where one of the first two is on, and carries no count of its own (theirs say it). */
export const AL_DIA_PLACE = Object.freeze({
  key: 'aldia',
  label: 'Al día',
  icon: 'lucide-layers',
  to: '/decidir',
})
/** The worker's modules with «Al día» after Hoy. */
export function withAlDia(modules) {
  const on = modules.some(({ key }) => ['pendientes', 'avisos'].includes(key))
  if (!on) return modules
  const at = modules[0]?.key === 'hoy' ? 1 : 0
  return [...modules.slice(0, at), { ...AL_DIA_PLACE }, ...modules.slice(at)]
}
// An order saved (or written) before «Al día» was a place leads with it.
const leads = (order) =>
  order?.length && !order.includes(AL_DIA_PLACE.key)
    ? [AL_DIA_PLACE.key, ...order]
    : order

/**
 * Full Contabilidad / Bancos power tools surfaced by `accountantLens` (on any tier) or `controller`.
 * The one list of these doors: Más, the rail's menu and the Bancos bar read it, and the
 * palette's entries (utils/nativePlacesPalette.js) carry the same names and icons.
 */
export const ACCOUNTANT_POWER_TOOLS = Object.freeze([
  Object.freeze({
    key: 'estados-financieros',
    label: 'Estados financieros',
    icon: 'lucide-file-spreadsheet',
    to: '/bancos/estados',
    module: 'bancos',
  }),
  Object.freeze({
    key: 'polizas',
    label: 'Pólizas',
    icon: 'lucide-book-open-check',
    to: '/bancos/polizas',
    module: 'bancos',
  }),
  Object.freeze({
    key: 'cierre',
    label: 'Cierre contable',
    icon: 'lucide-calendar-check-2',
    to: '/bancos/cierre',
    module: 'bancos',
  }),
  Object.freeze({
    key: 'balanza',
    label: 'Balanza',
    icon: 'lucide-scale',
    to: '/bancos/balanza',
    module: 'bancos',
  }),
  Object.freeze({
    key: 'catalogo',
    label: 'Catálogo',
    icon: 'lucide-folder-tree',
    to: '/bancos/catalogo',
    module: 'bancos',
  }),
  Object.freeze({
    key: 'activos',
    label: 'Activos fijos',
    icon: 'lucide-building',
    to: '/bancos/activos',
    module: 'bancos',
  }),
  Object.freeze({
    key: 'monedas',
    label: 'Monedas y tipo de cambio',
    icon: 'lucide-coins',
    to: '/bancos/monedas',
    module: 'bancos',
  }),
  Object.freeze({
    key: 'consolidacion',
    label: 'Consolidación',
    icon: 'lucide-layers',
    to: '/bancos/consolidacion',
    module: 'bancos',
  }),
  Object.freeze({
    key: 'presupuestos',
    label: 'Presupuesto anual',
    icon: 'lucide-piggy-bank',
    to: '/bancos/presupuestos',
    module: 'bancos',
  }),
  Object.freeze({
    key: 'contador',
    label: 'Contador',
    icon: 'lucide-landmark',
    to: '/bancos/fiscal-mx',
    module: 'bancos',
    app: FISCAL_MX_APP,
  }),
])

const VERTICAL_KEYS = ['taller', 'clinica', 'inmobiliaria', 'mercado']
const DINERO_KEYS = ['bancos', 'efectivo', 'cobranza', 'gastos']
const ACCOUNTING_KEYS = [
  'bancos',
  'efectivo',
  'gastos',
  'cobranza',
  'resultados',
  'documentos',
]
const ACCOUNTING_SET = new Set(ACCOUNTING_KEYS)

const STARTER_FALLBACK = [
  'contactos',
  'agenda',
  'pendientes',
  'efectivo',
  'gastos',
  'cobranza',
]
const STARTER_FOLDED = new Set([
  'ventas',
  'compras',
  'inventario',
  'equipo',
  'resultados',
  'proyectos',
  'garantias',
  'encuestas',
  'archivos',
  'manual',
  'documentos',
  'gsm',
  'tiendas',
])

const GROWING_ORDER = [
  'ventas',
  'compras',
  'inventario',
  'equipo',
  'resultados',
  'cobranza',
  'gastos',
  'bancos',
  'efectivo',
]
const MULTI_BRANCH_DOCK = [
  'tiendas',
  'resultados',
  'inventario',
  'equipo',
  'compras',
  'ventas',
  'productos',
]
const MULTI_BRANCH_ORDER = [
  'tiendas',
  'resultados',
  'inventario',
  'compras',
  'equipo',
  'efectivo',
  'ventas',
  'bancos',
]
const CONTROLLER_DOCK = [
  'bancos',
  'efectivo',
  'gastos',
  'resultados',
  'cobranza',
  'documentos',
]
const CONTROLLER_ORDER = [
  'bancos',
  'efectivo',
  'gastos',
  'resultados',
  'cobranza',
  'documentos',
  'archivos',
  'tiendas',
  'ventas',
  'compras',
  'inventario',
  'equipo',
]
const STARTER_ORDER = [
  'pos',
  'productos',
  ...VERTICAL_KEYS,
  'bancos',
  'efectivo',
  'contactos',
  'agenda',
  'pendientes',
  'cobranza',
  'gastos',
]

/** Places the bar holds after Hoy: three, or four when the worker has no Hoy. */
export function barRoom(places) {
  return MOBILE_SLOTS - (places.some((place) => place.key === 'hoy') ? 1 : 0)
}

// `places` in the saved order, then whatever it does not name (a module the
// worker just got) in their own order.
function inSavedOrder(places, order, total) {
  const rank = new Map((order || []).map((key, index) => [key, index]))
  return places
    .map((place, index) => ({ place, index }))
    .sort(
      (a, b) =>
        (rank.get(a.place.key) ?? total + a.index) -
        (rank.get(b.place.key) ?? total + b.index),
    )
    .map(({ place }) => place)
}

function normalizeTier(tier) {
  return OPERATION_TIERS.includes(tier) ? tier : null
}

/** Focused 4-slot dock for `starter`: Hoy, POS, Productos/active vertical, Dinero. */
function starterDockPreference(shownKeys, activeVertical) {
  const allowed = new Set(shownKeys)
  const dock = []
  const pick = (...candidates) => {
    for (const key of candidates) {
      if (key && allowed.has(key) && !dock.includes(key)) {
        dock.push(key)
        return true
      }
    }
    return false
  }
  // Slot 2: POS (if installed)
  pick('pos')
  // Slot 3: Productos or active vertical
  if (activeVertical && allowed.has(activeVertical)) {
    pick(activeVertical, 'productos', ...VERTICAL_KEYS)
  } else {
    pick('productos', ...VERTICAL_KEYS)
  }
  // Slot 4: Dinero (Bancos / Efectivo / Cobranza / Gastos)
  pick(...DINERO_KEYS)
  // Fill any remaining slots if a shop lacks POS or one of the above
  for (const key of [...VERTICAL_KEYS, 'productos', ...STARTER_FALLBACK]) {
    if (dock.length >= MOBILE_SLOTS) break
    pick(key)
  }
  return dock
}

function tierOrderFor(tier, effectiveAccountantLens) {
  let base = []
  if (tier === 'starter') base = STARTER_ORDER
  else if (tier === 'growing') base = GROWING_ORDER
  else if (tier === 'multi_branch') base = MULTI_BRANCH_ORDER
  else if (tier === 'controller') base = CONTROLLER_ORDER
  if (!effectiveAccountantLens) return base
  return [...new Set([...ACCOUNTING_KEYS, ...base])]
}

function resolvedAccountantTools(byKey, effectiveAccountantLens, hasApp) {
  if (!effectiveAccountantLens) return []
  return ACCOUNTANT_POWER_TOOLS.filter(
    (tool) => byKey.has(tool.module) && (!tool.app || hasApp(tool.app)),
  )
}

/** Split the worker's places into bar, more, hidden and accountant power tools. */
export function arrangeShell({
  role,
  modules = [],
  apps = [],
  layout = null,
  operationTier = null,
  accountantLens = false,
  activeVertical = null,
  canManageBranches = undefined,
  hasApp = () => false,
}) {
  const tier = normalizeTier(operationTier)
  const effectiveAccountantLens = Boolean(
    accountantLens || tier === 'controller',
  )
  const places = [
    ...modules.filter((module) => module.key !== 'avisos'),
    ...apps.map((app) => ({ ...app, app: true })),
  ]
  const allowBranches =
    canManageBranches !== undefined
      ? Boolean(canManageBranches)
      : role === 'dueno'
  if (
    tier === 'multi_branch' &&
    allowBranches &&
    !places.some((place) => place.key === 'tiendas')
  ) {
    places.push({ ...TIENDAS_PLACE })
  }

  const byKey = new Map(places.map((place) => [place.key, place]))
  const hasCustomDock = Boolean(layout?.dock?.length)
  const hasCustomOrder = Boolean(layout?.order?.length)
  const hasCustomHidden = Boolean(layout?.hidden?.length)
  const isExplicitLayout =
    layout?.source === 'personal' || layout?.source === 'team'

  const hiddenKeys = new Set(
    (layout?.hidden || []).filter((key) => key !== 'hoy'),
  )
  // In `starter`, fold advanced modules cleanly into Más/Ocultos & search
  // without removing access — unless the user explicitly customized hidden/layout.
  if (tier === 'starter' && !isExplicitLayout && !hasCustomHidden) {
    const pinned = new Set(layout?.dock || [])
    for (const place of places) {
      if (!STARTER_FOLDED.has(place.key)) continue
      if (pinned.has(place.key) || place.key === activeVertical) continue
      if (effectiveAccountantLens && ACCOUNTING_SET.has(place.key)) continue
      hiddenKeys.add(place.key)
    }
  }

  const shown = places.filter((place) => !hiddenKeys.has(place.key))
  const shownKeys = shown.map((place) => place.key)

  let dockOverride = layout?.dock
  if (!hasCustomDock) {
    if (tier === 'starter') {
      dockOverride = starterDockPreference(shownKeys, activeVertical)
    } else if (tier === 'multi_branch' && shownKeys.includes('tiendas')) {
      dockOverride = MULTI_BRANCH_DOCK
    } else if (tier === 'controller') {
      dockOverride = CONTROLLER_DOCK
    }
  }

  const barKeys = mobileSlots(role, shownKeys, dockOverride)
  for (const key of barKeys) hiddenKeys.delete(key)

  const order = leads(
    hasCustomOrder
      ? layout.order
      : tier || effectiveAccountantLens
        ? tierOrderFor(tier, effectiveAccountantLens)
        : layout?.order,
  )

  const rest = inSavedOrder(
    places.filter((place) => !barKeys.includes(place.key)),
    order,
    places.length,
  )
  return {
    bar: barKeys.map((key) => byKey.get(key)),
    more: rest.filter((place) => !hiddenKeys.has(place.key)),
    hidden: rest.filter((place) => hiddenKeys.has(place.key)),
    rest,
    accountantTools: resolvedAccountantTools(
      byKey,
      effectiveAccountantLens,
      hasApp,
    ),
    operationTier: tier,
    accountantLens: effectiveAccountantLens,
  }
}

/** What a save sends: the arrangement's keys, Hoy left out (always first). */
export function layoutOf({ bar, more, hidden }) {
  const keys = (list) =>
    list.map((place) => place.key ?? place).filter((key) => key !== 'hoy')
  const flagged = new Set(keys(hidden))
  const order = keys(more)
  return {
    dock: keys(bar),
    order,
    // Flagged in Más's order; a flag on a place Más does not list goes last.
    hidden: [
      ...order.filter((key) => flagged.has(key)),
      ...[...flagged].filter((key) => !order.includes(key)),
    ],
  }
}

/** A module's own sections (Ventas' lists, Inmobiliaria's homes) arranged by the worker's layout, same shape as the bar's: `top` holds the sections that lead (Ventas' daily lists; empty for a module with one list), `rest` the others in the saved order, hidden ones in their spot, and `hidden` the keys folded away. */
export function arrangeSections({ items = [], top = [], layout = null }) {
  const byKey = new Map(items.map((item) => [item.key, item]))
  const suggested = new Set(top)
  const saved = !!layout && (layout.dock?.length || layout.order?.length)
  const dock = saved
    ? [
        ...(layout.dock || []).filter((key) => byKey.has(key)),
        ...items
          .filter(
            (item) =>
              suggested.has(item.key) &&
              !layout.dock?.includes(item.key) &&
              !layout.order?.includes(item.key),
          )
          .map((item) => item.key),
      ]
    : items.filter((item) => suggested.has(item.key)).map((item) => item.key)
  const hidden = new Set(
    (layout?.hidden || []).filter(
      (key) => byKey.has(key) && !dock.includes(key),
    ),
  )
  const rest = inSavedOrder(
    items.filter((item) => !dock.includes(item.key)),
    saved ? layout.order : [],
    items.length,
  )
  return {
    top: dock.map((key) => byKey.get(key)),
    rest,
    hidden,
  }
}

// Bar classes as the owner reads them («Barra por puesto»): the puesto, or
// the roles when there is none (crm.api.shell.nav_role).
export const NAV_CLASS_LABELS = Object.freeze({
  vendedor: 'Vendedor',
  cajero: 'Cajero',
  almacen: 'Almacén',
  compras: 'Compras',
  contador: 'Contador',
  recepcion: 'Recepción y técnicos',
  dueno: 'Dueño y encargado',
  inmobiliaria: 'Inmobiliaria',
  fallback: 'Sin puesto',
})
