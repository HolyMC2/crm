import { errorText } from '@/utils/errorText'
import { computed, ref, shallowRef } from 'vue'
import { call } from 'frappe-ui'
import {
  SHELL_MODULES,
  bootScope,
  moduleEnabled,
  moduleForPath,
  railModules,
} from '@/vendor/muelle-shell/contracts'
import { installedSiblings, sortSiblings } from '@/composables/siblingApps'
import { arrangeShell, withAlDia } from '@/utils/shellLayout'
import { hasApp } from '@/utils/crmCapabilities'
import { ACCOUNT_PAGES, NO_MODULE } from '@/utils/shellRoutes'
import { sessionBack, sessionEnded, sessionLost } from '@/utils/sessionGuard'

// One boot call (crm.api.shell.boot → ShellBoot) for every shell route; the
// cache never crosses site or user.
export const shellBoot = ref(null)
export const shellError = ref('')
export const shellLoading = ref(false)
/** True while the shell runs on the last boot this browser saw for this user. */
export const shellBootStale = ref(false)
let pending
let scope

// The last boot per site+user, so a reload paints the worker's modules at
// once and the page starts its own requests without waiting for the boot;
// the fresh boot replaces it a moment later. Capabilities only steer the UI:
// every module API rechecks permissions, and a refusal from the server drops
// the copy. Swept on logout (stores/session.js, prefix «muelle:boot:»).
export const BOOT_CACHE_PREFIX = 'muelle:boot:'
export const BOOT_CACHE_MAX_AGE_MS = 7 * 24 * 3600 * 1000
function readCachedBoot(key) {
  try {
    const saved = JSON.parse(localStorage.getItem(BOOT_CACHE_PREFIX + key))
    if (
      saved?.boot?.modules &&
      typeof saved.at === 'number' &&
      Date.now() - saved.at < BOOT_CACHE_MAX_AGE_MS
    )
      return saved.boot
  } catch {
    // Unreadable or private mode: boot from the server only.
  }
  return null
}
function writeCachedBoot(key, boot) {
  try {
    // Copies under this site+user's older roles+permissions scope are dead.
    const mine = BOOT_CACHE_PREFIX + key.slice(0, key.lastIndexOf(':') + 1)
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const stored = localStorage.key(i)
      if (stored?.startsWith(mine) && stored !== BOOT_CACHE_PREFIX + key)
        localStorage.removeItem(stored)
    }
    localStorage.setItem(
      BOOT_CACHE_PREFIX + key,
      JSON.stringify({ at: Date.now(), boot }),
    )
  } catch {
    // Full storage: the next reload simply waits for the boot.
  }
}
function dropCachedBoot(key) {
  try {
    localStorage.removeItem(BOOT_CACHE_PREFIX + key)
  } catch {
    // Nothing to drop.
  }
}
/** The server answered and refused (signed out, no permission): not a blip. */
export function refused(error) {
  return (
    [401, 403].includes(error?.status) ||
    /PermissionError|AuthenticationError|SessionExpired/.test(
      error?.exc_type || '',
    )
  )
}

export function currentScope() {
  const cookieUser =
    document.cookie
      .split('; ')
      .find((part) => part.startsWith('user_id='))
      ?.slice(8) || ''
  // The page boot's roles+permissions hash (crm.api.shell.scope_hash) is part of
  // the key: after a role, puesto or permission change the old copy is never read.
  return bootScope(
    window.site_name || location.host,
    decodeURIComponent(cookieUser),
    window.shell_scope || '',
  )
}

function takeInlineBoot() {
  if (typeof window === 'undefined') return null
  const inline = window.muelle_shell_boot
  if (!inline?.modules) return null
  if (window.shell_scope && inline.scope && inline.scope !== window.shell_scope)
    return null
  delete window.muelle_shell_boot
  return inline
}

export function loadShell({ refresh = false } = {}) {
  const key = currentScope()
  // After the session ended the server's Guest answer resets the user_id
  // cookie, so the scope would read Guest: keep the signed-in person's boot on
  // screen until they sign in again (a full page load).
  if (key !== scope && !sessionEnded.value) {
    const inline = !refresh ? takeInlineBoot() : null
    if (inline) {
      shellBoot.value = inline
      shellBootStale.value = false
      scope = key
      writeCachedBoot(key, inline)
      return Promise.resolve(inline)
    }
    shellBoot.value = readCachedBoot(key)
    shellBootStale.value = !!shellBoot.value
    scope = key
  }
  if (!refresh) {
    const inline = takeInlineBoot()
    if (inline) {
      shellBoot.value = inline
      shellBootStale.value = false
      writeCachedBoot(key, inline)
      return Promise.resolve(inline)
    }
  }
  if (shellBoot.value && !refresh && !shellBootStale.value)
    return Promise.resolve(shellBoot.value)
  if (pending) return pending
  shellLoading.value = true
  shellError.value = ''
  // A refresh follows a change the boot shows: it asks past the server's copy.
  pending = (
    refresh
      ? call('crm.api.shell.boot', { fresh: 1 })
      : call('crm.api.shell.boot')
  )
    .then((data) => {
      if (sessionEnded.value) {
        // The server answered as a signed-in person again (a sign-in in
        // another tab): this boot is theirs, and refusals are permission
        // answers once more.
        sessionBack()
        scope = key
      }
      if (scope === key) {
        shellBoot.value = data
        shellBootStale.value = false
        writeCachedBoot(key, data)
      }
      return data
    })
    .catch(async (error) => {
      if (refused(error) && (await sessionLost(error))) {
        // Signed out (an expired sid answers as Guest), not refused: the saved
        // boot stays (also when a call in the meantime read the Guest scope),
        // and the shell asks the worker to sign in instead of asking for access.
        scope = key
        shellBoot.value ||= readCachedBoot(key)
        shellError.value = __('Your session ended')
        throw error
      }
      if (scope === key && refused(error)) {
        dropCachedBoot(key)
        shellBoot.value = null
        shellBootStale.value = false
      } else if (scope === key && shellBoot.value) {
        // Offline or a server hiccup: keep working on the saved boot.
        return shellBoot.value
      }
      shellError.value = errorText(
        error,
        __(
          'We could not load your permissions. Retry, or ask your manager for access.',
        ),
      )
      throw error
    })
    .finally(() => {
      pending = null
      shellLoading.value = false
    })
  return pending
}

/** Tests: forget the scope, the in-flight call and the boot in memory. */
export function resetShellForTests() {
  scope = undefined
  pending = null
  shellBoot.value = null
  shellBootStale.value = false
  shellError.value = ''
  shellLoading.value = false
}

// Modules this frontend hosts, in contracts order. Each adds its key here and
// its routes in router.js; the boot decides whether it is enabled.
const HOSTED = [
  'hoy',
  'pendientes',
  'proyectos',
  'agenda',
  'contactos',
  'ventas',
  'cobranza',
  'compras',
  'gastos',
  'resultados',
  'bancos',
  'efectivo',
  'productos',
  'garantias',
  'encuestas',
  'equipo',
  'archivos',
  'manual',
  'documentos',
  'inventario',
  'inmobiliaria',
  'gsm',
  'avisos',
]
const ROUTE_HOME = { contactos: '/contactos', ventas: '/ventas' }

export const hostedModules = SHELL_MODULES.filter((meta) =>
  HOSTED.includes(meta.key),
).map((meta) => ({ ...meta, to: ROUTE_HOME[meta.key] || meta.basePath }))

export const shellModules = computed(() =>
  railModules(hostedModules, (module) =>
    moduleEnabled(shellBoot.value, module.key),
  ),
)

/** Hosted modules whose builder failed on the server (boot entry state «unavailable»): the rail keeps a tile that says why, and the module's page answers with the reason and a retry. */
export const unavailableModules = computed(() =>
  hostedModules.flatMap((meta) => {
    const entry = shellBoot.value?.modules?.[meta.key]
    return entry?.state === 'unavailable'
      ? [{ ...meta, reason: entry.reason_text || '', retry: !!entry.retry }]
      : []
  }),
)

/** Shell modules other than Ventas, and the account pages, boot without the CRM runtime (sales stores, Ventas chrome): their routes carry meta.app, a hard refresh window.muelle_module. */
export function isNeutralModule(key) {
  return (
    key !== 'ventas' &&
    (key === NO_MODULE ||
      ACCOUNT_PAGES.includes(key) ||
      SHELL_MODULES.some((meta) => meta.key === key))
  )
}

/** Where a worker keeps working: the first hosted module (contracts order) the boot enables, other than `except`; null when there is none. */
export function firstModuleRoute(boot, except = null) {
  const module = hostedModules.find(
    (meta) => meta.key !== except && moduleEnabled(boot, meta.key),
  )
  return module ? { key: module.key, label: module.label, to: module.to } : null
}

/** The module owning a route: its meta.app or path, every other CRM page is Ventas; '' for a page of no module (the 404, the refusal). */
export function moduleKeyFor(route) {
  if (route?.meta?.app === NO_MODULE) return ''
  if (route?.meta?.app) return route.meta.app
  return moduleForPath(route?.path || '', hostedModules)?.key || 'ventas'
}

// The boot's layout; a boot from before layouts carries only its bar order.
function bootLayout(boot) {
  if (boot?.layout) return boot.layout
  return boot?.mobile_slots ? { dock: boot.mobile_slots } : null
}

/** Tenant's resolved operational tier (`starter | growing | multi_branch | controller`). */
export const operationTier = computed(
  () => shellBoot.value?.operation_tier || null,
)

/** Per-user Accountant Lens flag (surfaces full Contabilidad/Bancos power tools on any tier). */
export const accountantLens = computed(() =>
  Boolean(shellBoot.value?.accountant_lens),
)

/** Where each of my places sits: {bar, more, hidden, accountantTools} (utils/shellLayout.js). */
export const shellLayout = computed(() =>
  arrangeShell({
    role: shellBoot.value?.user?.nav_role,
    modules: withAlDia(shellModules.value),
    apps: sortSiblings(installedSiblings()),
    layout: bootLayout(shellBoot.value),
    operationTier: operationTier.value,
    accountantLens: accountantLens.value,
    canManageBranches: Boolean(
      shellBoot.value?.user?.is_admin ||
        shellBoot.value?.user?.nav_role === 'dueno',
    ),
    hasApp,
  }),
)

/** Switch the tenant's operational tier in 1 tap (owner/admin); shell updates at once. */
export async function setOperationTier(tier) {
  const answer = await call('crm.api.shell.set_operation_tier', { tier })
  const saved = answer?.operation_tier || tier
  if (shellBoot.value)
    shellBoot.value = { ...shellBoot.value, operation_tier: saved }
  return saved
}

/** Toggle the current user's Accountant Lens in 1 tap; shell updates at once. */
export async function setAccountantLens(enabled) {
  const answer = await call('crm.api.shell.set_accountant_lens', {
    enabled: enabled ? 1 : 0,
  })
  const saved = Boolean(answer?.accountant_lens)
  if (shellBoot.value)
    shellBoot.value = { ...shellBoot.value, accountant_lens: saved }
  return saved
}

export const navSlots = computed(() => shellLayout.value.bar)

function applyLayout(layout) {
  if (shellBoot.value)
    shellBoot.value = {
      ...shellBoot.value,
      layout,
      mobile_slots: layout.dock?.length ? layout.dock : null,
    }
  return layout
}

/** Save my own arrangement ({dock, order, hidden}); the shell follows at once. */
export async function saveLayout(layout) {
  return applyLayout(
    await call('crm.api.shell.save_layout', { layout: JSON.stringify(layout) }),
  )
}

/** Drop my arrangement: back to the one my puesto has. */
export async function resetLayout() {
  return applyLayout(
    await call('crm.api.shell.reset_layout', {
      nav_class: shellBoot.value?.user?.nav_role || null,
    }),
  )
}

// «Personalizar» (mode 'mine') or the owner's «Barra por puesto» ('team'):
// null while closed; MuelleShell mounts the sheet on its first open.
export const layoutSheet = ref(null)
export function openLayoutSheet(mode = 'mine') {
  layoutSheet.value = { mode }
}

// A module's own sections (Ventas' lists, Inmobiliaria's homes), arranged by
// the same three layers as the bar: what the module ships, the owner's per
// puesto, the worker's own. The boot carries the layout for the modules
// someone arranged ({dock, order, hidden, source}); the rest keep their order.
export function moduleLayout(module) {
  return shellBoot.value?.module_layouts?.[module] || null
}
function applyModuleLayout(module, layout) {
  if (shellBoot.value) {
    const layouts = { ...(shellBoot.value.module_layouts || {}) }
    if (layout && layout.source !== 'default') layouts[module] = layout
    else delete layouts[module]
    shellBoot.value = { ...shellBoot.value, module_layouts: layouts }
  }
  return layout
}
/** Save my own arrangement of a module's sections; the module follows at once. */
export async function saveModuleLayout(module, layout) {
  return applyModuleLayout(
    module,
    await call('crm.api.shell.save_layout', {
      layout: JSON.stringify(layout),
      module,
    }),
  )
}
/** Drop my arrangement of a module: back to my puesto's (or the suggested). */
export async function resetModuleLayout(module) {
  return applyModuleLayout(
    module,
    await call('crm.api.shell.reset_layout', {
      nav_class: shellBoot.value?.user?.nav_role || null,
      module,
    }),
  )
}

// The sheet that arranges one module's sections, opened from its title:
// { module, title, items: [{ key, label, icon }], top: [keys], parts, hint }.
// shallowRef: items may carry icon components. MuelleShell mounts it.
export const sectionsSheet = shallowRef(null)
export function openSectionsSheet(options) {
  sectionsSheet.value = options
}

// The settings modal lives in the Ventas runtime: enter Ventas first when the
// worker opens it from another module (desktop account menu or phone Más).
export async function openSalesSettings(router) {
  if (moduleKeyFor(router.currentRoute.value) !== 'ventas')
    await router.push('/ventas')
  // Lazy: a static import pulls the settings chunk into the entry bundle.
  const { showSettings } = await import('@/composables/settings')
  showSettings.value = true
}
