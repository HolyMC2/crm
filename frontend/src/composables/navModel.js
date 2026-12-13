// Single source of truth for the Ventas nav entries: the shell's Ventas
// sidebar and phone «Más» (composables/ventasSections.js) and the palette's
// places read them. `to` is a path.
import DashboardIcon from '~icons/lucide/layout-dashboard'
import LeadsIcon from '~icons/lucide/users'
import DealsIcon from '~icons/lucide/handshake'
import InboxIcon from '~icons/lucide/messages-square'
import ReviewQueueIcon from '~icons/lucide/clipboard-check'
import CampaignsIcon from '~icons/lucide/megaphone'
import FormsIcon from '~icons/lucide/clipboard-list'
import SocialIcon from '~icons/lucide/images'
import CalendarIcon from '~icons/lucide/calendar-days'
import CallsIcon from '~icons/lucide/phone'
import TasksIcon from '~icons/lucide/square-check-big'
import ReportsIcon from '~icons/lucide/bar-chart-3'
import FunnelIcon from '~icons/lucide/filter'
import ScoreRulesIcon from '~icons/lucide/sliders-horizontal'
import WebshopIcon from '~icons/lucide/shopping-cart'
import WorkloadIcon from '~icons/lucide/scale'
import AutomationsIcon from '~icons/lucide/workflow'
import ProspectosIcon from '~icons/lucide/user-plus'
import MercadoIcon from '~icons/lucide/tag'
import TallerIcon from '~icons/lucide/wrench'
import PosIcon from '~icons/lucide/receipt'
import DeskIcon from '~icons/lucide/layout-grid'

export const navItems = [
  {
    key: 'contactos',
    icon: LeadsIcon,
    label: 'Contactos',
    to: '/contactos',
    group: 'contactos',
  },
  {
    key: 'dashboard',
    icon: DashboardIcon,
    label: 'Dashboard',
    to: '/dashboard',
    group: 'dashboard',
  },
  {
    key: 'prospectos',
    icon: ProspectosIcon,
    label: 'Prospectos',
    to: '/prospectos',
    group: 'prospectos',
  },
  {
    // Promotions, coupons, points and groups (the tag is Mercado's icon too:
    // a new ~icons import here re-chunks every route).
    key: 'fidelidad',
    icon: MercadoIcon,
    label: 'Loyalty',
    to: '/ventas/fidelidad',
    group: 'fidelidad',
  },
  {
    // «Solicitudes de clientes»: returns, warranty, personal data, closed
    // accounts and money waiting for a person, from the customer app (doco
    // storefront_support_staff). Only for whoever reads one of its queues on
    // a site with an online store (`requires`); the cell's count is its badge
    // and adds to the rail's Ventas badge. Clipboard-check is the review queue's
    // icon too: a new ~icons import here re-chunks every route.
    key: 'solicitudes',
    icon: ReviewQueueIcon,
    label: 'Customer requests',
    to: '/ventas/solicitudes-clientes',
    group: 'solicitudes',
    badge: 'solicitudes',
    requires: 'solicitudes',
  },
  {
    key: 'inbox',
    icon: InboxIcon,
    label: 'Inbox',
    to: '/inbox',
    group: 'inbox',
    badge: 'unread',
  },
  {
    key: 'wa-queue',
    icon: ReviewQueueIcon,
    // «Aprobaciones» is Pendientes › Por aprobar; this is WhatsApp's own queue.
    label: 'Messages to review',
    to: '/whatsapp-queue',
    group: 'wa-queue',
    badge: 'pending',
  },
  {
    key: 'deals',
    icon: DealsIcon,
    label: 'Deals',
    to: '/deals',
    group: 'deals',
  },
  {
    key: 'campaigns',
    icon: CampaignsIcon,
    label: 'Campaigns',
    to: '/campaigns',
    group: 'campaigns',
  },
  // Public lead-capture forms. Managers only, like the forms API; sits beside
  // Campaigns because a form is where a campaign's traffic lands.
  {
    key: 'forms',
    icon: FormsIcon,
    label: 'Forms',
    to: '/forms',
    group: 'forms',
    managerOnly: true,
  },
  {
    key: 'social',
    icon: SocialIcon,
    label: 'Social',
    to: '/social',
    group: 'social',
  },
  {
    // The shop's sales seasons and how many days ahead they are suggested.
    // The calendar is Agenda's icon too: a new ~icons import here re-chunks
    // every route.
    key: 'temporadas',
    icon: CalendarIcon,
    label: 'Seasons',
    to: '/ventas/temporadas',
    group: 'temporadas',
  },
  {
    // The networks the shop connects itself (TikTok). The grid is the Desk
    // tile's icon too: a new ~icons import here re-chunks every route.
    key: 'canales',
    icon: DeskIcon,
    label: 'Channels',
    to: '/ventas/canales',
    group: 'canales',
  },
  {
    key: 'calendar',
    icon: CalendarIcon,
    label: 'Agenda',
    to: '/agenda',
    group: 'calendar',
  },
  {
    key: 'calls',
    icon: CallsIcon,
    label: 'Calls',
    to: '/call-logs',
    group: 'calls',
  },
  {
    key: 'tasks',
    icon: TasksIcon,
    label: 'Tasks',
    to: '/tasks',
    group: 'tasks',
    badge: 'overdue',
  },
  {
    key: 'reports',
    icon: ReportsIcon,
    label: 'Reports',
    to: '/reports',
    group: 'reports',
  },
]

export const navItemsBottom = [
  {
    key: 'automations',
    icon: AutomationsIcon,
    label: 'Automations',
    to: '/automations',
    group: 'automations',
  },
  // Pipeline Analysis had a route but no way in (gaps doc §Gap 3). It is an
  // addon-only route, so navItemVisible hides this entry on a tenant without
  // doco_marketing — no dead link.
  {
    key: 'funnel',
    icon: FunnelIcon,
    label: 'Embudo',
    to: '/pipeline-analysis',
    group: 'funnel',
  },
  {
    key: 'score-rules',
    icon: ScoreRulesIcon,
    label: 'Score Rules',
    to: '/score-rules',
    group: 'score-rules',
  },
  {
    key: 'workload',
    icon: WorkloadIcon,
    label: 'Carga de trabajo',
    to: '/workload',
    group: 'workload',
  },
  {
    key: 'webshop',
    icon: WebshopIcon,
    label: 'Webshop',
    to: '/webshop',
    group: 'webshop',
  },
]

// Role gate for nav entries (availability is navItemVisible's job).
export function navItemAllowed(item, { isManager = false } = {}) {
  return !item.managerOnly || isManager
}

// A route path lights exactly one nav group (handoff §4.1).
export function routeGroup(path) {
  if (/^\/(contactos|contacts|organizations)(\/|$)/.test(path))
    return 'contactos'
  if (/^\/automations(\/|$)/.test(path)) return 'automations'
  // An inquiry opens from Prospectos (the list is retired, Shell D3), and so
  // does a lead: «Lista de leads» is retired into Prospectos, so a lead's
  // page and the leads tools light it.
  if (/^\/(prospectos|inquiries)(\/|$)/.test(path)) return 'prospectos'
  if (/^\/ventas\/fidelidad(\/|$)/.test(path)) return 'fidelidad'
  if (/^\/ventas\/solicitudes-clientes(\/|$)/.test(path)) return 'solicitudes'
  if (/^\/inbox(\/|$)/.test(path)) return 'inbox'
  // «Por aprobar» is an Inbox space; its standalone page lights the Inbox entry.
  if (/^\/whatsapp-queue(\/|$)/.test(path)) return 'inbox'
  if (/^\/deals?(\/|$)/.test(path)) return 'deals'
  if (/^\/(campaigns|chatflows)(\/|$)/.test(path)) return 'campaigns'
  if (/^\/forms(\/|$)/.test(path)) return 'forms'
  if (/^\/social(\/|$)/.test(path)) return 'social'
  if (/^\/ventas\/temporadas(\/|$)/.test(path)) return 'temporadas'
  if (/^\/ventas\/canales(\/|$)/.test(path)) return 'canales'
  if (/^\/(calendar|agenda)(\/|$)/.test(path)) return 'calendar'
  // Ordered before the /leads rule: /pipeline-analysis is its own nav entry now,
  // and the broader pattern below would otherwise swallow it.
  if (/^\/pipeline-analysis(\/|$)/.test(path)) return 'funnel'
  if (/^\/(leads|pipeline|stage-scripts|enrichment)(\/|$)/.test(path))
    return 'prospectos'
  if (/^\/dashboard(\/|$)/.test(path)) return 'dashboard'
  if (/^\/call-logs(\/|$)/.test(path)) return 'calls'
  if (/^\/tasks(\/|$)/.test(path)) return 'tasks'
  if (/^\/reports(\/|$)/.test(path)) return 'reports'
  if (/^\/score-rules(\/|$)/.test(path)) return 'score-rules'
  if (/^\/webshop(\/|$)/.test(path)) return 'webshop'
  if (/^\/workload(\/|$)/.test(path)) return 'workload'
  return ''
}

// Sibling apps of the muelle suite — the quick access mercado / taller / POS
// offer from their user menus. None of them register on Frappe's apps screen
// (`add_to_apps_screen`), so `frappe.apps.get_apps` cannot list them: they are
// declared here and gated per tenant by installed app (crmCapabilities), so a
// site without e.g. taller never shows a dead link. Routes are the muelle ones:
// Desk at /desk (the /app→/desk rename), POS Awesome's web entry at /posapp.
// No trailing slash: /taller/ and /mercado/ answer with a 301 to the bare path,
// and /app with a 301 to /desk — each one a wasted round trip on every switch.
// Rendered by the DocoNavRail profile panel and the mobile drawer's apps grid.
export const suiteApps = [
  {
    key: 'mercado',
    app: 'mercado',
    label: 'Mercado',
    route: '/mercado',
    icon: MercadoIcon,
  },
  {
    key: 'taller',
    app: 'taller',
    label: 'Taller',
    route: '/taller',
    icon: TallerIcon,
  },
  {
    key: 'pos',
    app: 'posawesome',
    label: 'POS Awesome',
    route: '/posapp',
    icon: PosIcon,
  },
  { key: 'desk', app: null, label: 'Desk', route: '/desk', icon: DeskIcon },
]

// `hasApp(name)` is crmCapabilities.hasApp (false while the lookup is pending or
// unknown), so only Desk (`app: null` = always) shows until the list resolves.
export function visibleSuiteApps(hasApp) {
  return suiteApps.filter((app) => !app.app || hasApp(app.app))
}
