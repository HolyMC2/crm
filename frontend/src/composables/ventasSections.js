import { navItems, navItemsBottom } from '@/composables/navModel'

// Ventas sections for the shell (desktop sidebar, phone «Más», the palette's
// places), CRM program S5.1 and Shell D3. No reactive state here: the palette
// reads it without the Ventas runtime.

// Keys of navModel entries, in order. «Prospectos» (CRM-S3.4, D4) is leads and
// inquiries in one list, at every width: the old «Lista de leads» is retired
// into it (lane ventas-parejo), and /leads opens it.
export const VENTAS_SECTIONS = Object.freeze({
  daily: ['deals', 'prospectos', 'inbox', 'fidelidad'],
  // «Solicitudes de clientes» leads «Más» (shown only where someone reads its
  // queues): its count shows on the folded section and on the rail.
  more: [
    'solicitudes',
    'dashboard',
    'tasks',
    'calls',
    'reports',
    'funnel',
    'workload',
  ],
  settings: [
    'campaigns',
    'forms',
    'social',
    'temporadas',
    'automations',
    'score-rules',
    'webshop',
  ],
})

// Labels that differ from navModel's (English source, es-MX in crm/locale/es.po).
// Inbox keeps «Bandeja de entrada», the page's own title: its «Conversaciones»
// tab is one of the two spaces inside it.
const LABELS = {}
// Manager views besides the whole «Configuración» section.
const MANAGER_ONLY = new Set(['workload', ...VENTAS_SECTIONS.settings])
// Screens built for a desk (Shell SPEC D3, an explicit list: not a section):
// below 768px Más leaves them out and their routes show «Ábrelo en una
// computadora». Dashboard's numbers fold into Resultados on a phone. The
// Forms list stays on a phone (S4 reworked it); only its builder
// (/forms/:formId) is desk-only.
export const DESKTOP_ONLY = new Set([
  'dashboard',
  'campaigns',
  'automations',
  'chatflows',
  'score-rules',
  'webshop',
])
// Shell-module entries never shown inside Ventas.
const NOT_IN_VENTAS = new Set(['contactos', 'calendar'])

const ALL = [...navItems, ...navItemsBottom]

/** navModel entries of one section, with the Ventas label and role gate. */
export function ventasSection(section) {
  return VENTAS_SECTIONS[section]
    .map((key) => ALL.find((item) => item.key === key))
    .filter((item) => item && !NOT_IN_VENTAS.has(item.key))
    .map((item) => ({
      ...item,
      label: LABELS[item.key] || item.label,
      managerOnly: item.managerOnly || MANAGER_ONLY.has(item.key),
      desktopOnly: DESKTOP_ONLY.has(item.key),
    }))
}
