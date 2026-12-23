// The doors to the settings pages: one list for Más on the phone, the account
// menu on a computer and ⌘K, so the three offer the same pages to the same
// people. A door says who sees it; each page still checks it on the server.
import { assistantOn } from '@/components/assistant/assistantDoor'
import { isMobile, isNarrow } from '@/composables/breakpoint'
import { moduleEnabled } from '@/vendor/muelle-shell/contracts'

/** Whether this user can open owner/admin business configuration screens. */
export function canManageBusiness(boot) {
  return Boolean(
    boot?.user?.is_admin === true ||
      boot?.user?.nav_role === 'dueno' ||
      boot?.user?.arranges_team === true,
  )
}
const isAdmin = (boot) => boot?.user?.is_admin === true

/**
 * `to` is a page of the shell, `desk` a Desk page (a computer only), `action`
 * something the shell opens itself ('sales-settings').
 */
export const SETTINGS_DOORS = Object.freeze([
  {
    key: 'negocio',
    label: () => __('Business settings'),
    icon: 'lucide-sliders-horizontal',
    to: '/negocio',
    allowed: canManageBusiness,
  },
  {
    // With its context: another app's bare «Stores» is a warehouse.
    key: 'tiendas',
    label: () => __('Stores', null, 'Shell'),
    icon: 'lucide-store',
    to: '/tiendas',
    allowed: canManageBusiness,
  },
  {
    key: 'impresion',
    label: () => __('Print formats'),
    icon: 'lucide-file-text',
    to: '/impresion',
    allowed: isAdmin,
  },
  {
    key: 'disparadores',
    label: () => __('Triggers'),
    icon: 'lucide-zap',
    to: '/disparadores',
    allowed: canManageBusiness,
  },
  {
    key: 'avisos-equipo',
    label: () => __('Team notices'),
    icon: 'lucide-bell',
    to: '/negocio/avisos',
    allowed: canManageBusiness,
  },
  {
    key: 'herramientas',
    label: () => __('Assistant tools'),
    icon: 'lucide-sliders-horizontal',
    to: '/asistente/herramientas',
    allowed: canManageBusiness,
  },
  {
    // Everyone with the assistant has a part of their own on that page.
    key: 'avisos-asistente',
    label: () => __('Assistant notices'),
    icon: 'lucide-bell-ring',
    to: '/asistente/avisos',
    allowed: (boot) => assistantOn.value === true || canManageBusiness(boot),
  },
  {
    key: 'asistente-clientes',
    label: () => __('Customer assistant'),
    icon: 'lucide-messages-square',
    to: '/asistente/clientes',
    allowed: canManageBusiness,
  },
  {
    key: 'ventas',
    label: () => __('Ventas settings'),
    icon: 'lucide-settings',
    action: 'sales-settings',
    allowed: (boot) => moduleEnabled(boot, 'ventas'),
  },
  {
    key: 'scripts',
    label: () => __('Scripts'),
    icon: 'lucide-code',
    to: '/scripts',
    allowed: isAdmin,
    fits: () => !isNarrow.value,
  },
  {
    // The Desk is a computer's: a phone stays in the shell.
    key: 'administracion',
    label: () => __('Administration'),
    icon: 'lucide-layout-grid',
    desk: '/desk',
    allowed: isAdmin,
    fits: () => !isMobile.value,
  },
])
const BY_KEY = new Map(SETTINGS_DOORS.map((door) => [door.key, door]))

export const settingsDoor = (key) => BY_KEY.get(key)

/** The doors this person sees on this screen, in order, with their names. */
export function settingsDoors(boot) {
  if (!boot) return []
  return SETTINGS_DOORS.filter(
    (door) => door.allowed(boot) && (!door.fits || door.fits()),
  ).map((door) => ({ ...door, label: door.label() }))
}
