import { contactosApi } from '@/composables/useContactos'
import { identityTypeLabel } from '@/utils/contactos'
import { call } from 'frappe-ui'
import {
  SHELL_MODULES,
  moduleEnabled,
  moduleForPath,
  can,
  bootScope,
  safeReturn,
  DESK_PREFIXES,
  matchTokens,
  pushRecent,
  PALETTE_PER_GROUP,
} from '@/vendor/muelle-shell/contracts'
import { keyOwner, shellT } from '@/composables/shellKeyboard'
import { letterHintsOn } from '@/composables/letterHintsSwitch'
import { ventasSection } from '@/composables/ventasSections'
import { isMobile, isNarrow } from '@/composables/breakpoint'
import { installedSiblings, sortSiblings } from '@/composables/shellRail'
import { createTargets } from '@/utils/shellCreate'
import { looksLikeDocument } from '@/components/captura/cameraDoor'
import { recordActions } from '@/composables/recordActions'
import {
  createDocumentosProvider,
  createEtiquetasProvider,
  createOtrosProvider,
  createTiposProvider,
  documentItem,
  documentosPlaces,
  findIn,
  findItem,
  listsToSearch,
} from '@/documentos/palette'
import {
  REACH_FIT,
  loadPaletteReach,
  named,
  reachRanked,
} from '@/utils/paletteReach'
import { profileBySlug } from '@/documentos/registry'
// «1250*1.16»: the awesomebar's calculator.
import { createCalculatorProvider } from '@/utils/paletteCalc'
// Manual de la tienda: one self-contained provider (articles, categories, «Nuevo artículo»).
import { createManualProvider } from '@/utils/manualPalette'
// «Pregúntale a Muelle»: a question gets «Preguntar a Muelle» first (SHELL-S2).
import { createAssistantProvider } from '@/components/assistant/assistantPalette'
// Reportes and Desk workspaces, as Desk lists them for this worker (E7).
import { createDeskProviders } from '@/utils/deskPalette'
import {
  nativeHrefAllowed,
  nativePlaceScore,
  nativePlaces,
} from '@/utils/nativePlacesPalette'
// The worker's products on this device: Ctrl+K ranks them on the keystroke.
import {
  PRODUCT_ROWS,
  findProducts,
  keepProductDetails,
  noteProductStamp,
  productDetails,
} from '@/utils/productIndex'
import {
  formatDate,
  formatMoney,
  formatQty,
  kindLabel,
  statusLabel,
} from '@/utils/display'
import {
  TIPOS,
  deskTipo,
  fichaFromDesk,
  parseFicha,
} from '@/utils/inmobiliariaTipos'
import { tenantCurrency } from '@/utils/tenantFormat'

// ¿…, …? or an interrogative first word (PM rule, SHELL-S1.2). Narrower than
// the assistant's looksLikeQuestion, which also counts any 5+ word query.
const INTERROGATIVE =
  /^(qu[eé]|c[oó]mo|cu[aá]nt[oa]s?|cu[aá]l(es)?|qui[eé]n(es)?|d[oó]nde|cu[aá]ndo|por ?qu[eé])(?!\p{L})/iu
export function explicitQuestion(text) {
  const value = String(text || '').trim()
  return /^[¿?]/u.test(value) || /\?$/u.test(value) || INTERROGATIVE.test(value)
}

// Palette providers for the shell: Contactos records and Ventas deals. Each answers on its own and is cut off by
// the shared abort signal; the server rechecks every record. The rows the shell filters itself use the shell's
// search rule (matchTokens): every word, in any order, without accents («cob venc», «garantias»).

/** Row rank (Shell E7b): a shell place or record matching the term is 0 (the default), a hand-written action specific to it 1, generic fan-out 2 («Nuevo contacto «term»», «Buscar «term» en Escáner», a readable DocType's «Crear X»). */
export const PALETTE_RANK = Object.freeze({ place: 0, specific: 1, generic: 2 })

/** A record search asks the server from the second letter, as the Desk awesomebar does: one letter matches half the shop and costs every provider a request. */
export function asksServer(query) {
  return query.kind !== 'empty' && String(query.text || '').trim().length >= 2
}

/** What each answering provider with `instant` knows of the query before it asks the server (Productos ranks the device's product list), by provider key: the rows the palette shows while that provider is still asking, shaped as federatedSearch shapes an answer (its source, the rows a group shows). */
export function instantRows(providers, query) {
  const known = new Map()
  for (const provider of providers) {
    const items = provider.instant?.(query)
    if (!items) continue
    const counts = new Map()
    known.set(
      provider.key,
      items
        .filter((item) => {
          const shown = counts.get(item.group) ?? 0
          counts.set(item.group, shown + 1)
          return shown < PALETTE_PER_GROUP
        })
        .map((item) => ({ ...item, source: provider.key })),
    )
  }
  return known
}

/** The provider states the palette shows for an update of federatedSearch. */
export function statesToShow(next, last, known, text) {
  const before = new Map(last.map((state) => [state.key, state]))
  return next.map((state) => {
    if (state.status === 'done') return state
    const rows = known.get(state.key)
    if (rows) return { ...state, items: rows }
    if (state.status === 'error') return state
    return {
      ...state,
      items: (before.get(state.key)?.items || []).filter((item) =>
        matchTokens(text, item.title, item.subtitle),
      ),
    }
  })
}

const CONTACTOS_PLACES = [
  ['people', 'Personas'],
  ['companies', 'Empresas'],
  ['customers', 'Clientes'],
  ['suppliers', 'Proveedores'],
  ['followups', 'Mis seguimientos'],
  ['addresses', 'Direcciones'],
]
// The DocType each Contactos segment lists, for «juan en clientes» and
// «juan in customer»; the generic floor leaves these types to Contactos.
const CONTACTOS_TYPES = {
  people: 'Contact',
  companies: 'CRM Organization',
  customers: 'Customer',
  suppliers: 'Supplier',
  addresses: 'Address',
}
// The lists a «buscar X en Y» offers when Y names several.
const FIND_ROWS = 3
const AGENDA_PLACES = [
  ['day', 'Día'],
  ['week', 'Semana'],
  ['list', 'Lista'],
]
const COBRANZA_PLACES = [
  ['vencidas', 'Vencidas'],
  ['hoy', 'Vence pronto'],
  ['promesas', 'Promesas'],
  ['todas', 'Todas'],
]
const GASTOS_PLACES = [
  ['segment=por-pagar', 'Por pagar', 'read'],
  ['segment=por-pagar&chip=vencidas', 'Vencidas', 'read'],
  ['segment=por-registrar', 'Por registrar', 'read'],
  ['segment=empleados', 'De empleados', 'claims'],
  ['presupuesto', 'Presupuesto', 'presupuesto'],
  ['suscripciones', 'Suscripciones que pagas', 'read'],
]
const PRODUCTOS_PLACES = [
  ['todos', 'Todos'],
  ['sin-precio', 'Sin precio'],
  ['precio-revisar', 'Precio por revisar'],
  ['faltan', 'Faltan'],
  ['bajo-minimo', 'Bajo mínimo'],
  ['sin-cajon', 'Sin cajón'],
  ['sin-contar', 'Sin contar'],
  ['negativo', 'Existencia negativa'],
  ['por-revisar', 'Diferencias por revisar'],
  ['conteos-abiertos', 'Conteos abiertos'],
]
const COMPRAS_PLACES = [
  ['por-comprar', 'Por comprar'],
  ['por-recibir', 'Por recibir'],
  ['historial', 'Historial'],
]
const GARANTIAS_PLACES = [
  ['nuevas', 'Nuevas'],
  ['en-revision', 'En revisión'],
  ['con-proveedor', 'Con proveedor'],
  ['cerradas', 'Cerradas'],
]
const ENCUESTAS_PLACES = [
  ['atender', 'Por atender'],
  ['seguimiento', 'En seguimiento'],
  ['todas', 'Todas las respuestas'],
]
const RESULTADOS_PLACES = [
  ['periodo=hoy', 'Hoy'],
  ['periodo=semana', 'Semana'],
  ['', 'Mes'],
  ['periodo=mes&compara=anio', 'Mes vs año pasado'],
]
const EQUIPO_PLACES = [
  ['hoy', 'Hoy trabajan'],
  ['por-revisar', 'Por revisar'],
  ['sin-horario', 'Sin horario'],
  ['todos', 'Todo el equipo'],
]
const ARCHIVOS_PLACES = [
  ['', 'Por clasificar', 'comprobantes facturas recibir subir documentos'],
  ['ayuda', 'Requieren atención', 'ayuda errores problemas'],
  ['archivo', 'Archivo', 'archivados vinculados buscar documentos'],
]
// Escáner (scanner_kit) places a worker jumps to from anywhere in the shell;
// they open in Escáner with «Volver a …» back to the page they left.
const ESCANER_PLACES = [
  ['/scan/inicio', 'Inicio', 'lucide-scan-barcode', 'escaner scanner inicio'],
  ['/scan/items', 'Artículos', 'lucide-package-search', 'buscar articulo item'],
  ['/scan/bins', 'Cajones', 'lucide-layout-grid', 'cajon ubicacion bin'],
  ['/scan/bins/move', 'Mover de cajón', 'lucide-move', 'mover cajon traspaso'],
  // The owner's review of what the team changed in the shop's places.
  [
    '/scan/control',
    'Control del almacén',
    'lucide-clipboard-check',
    'control almacen revisar cambios lugares anaqueles encargado',
  ],
  ['/scan/conteo', 'Conteo del día', 'lucide-list-checks', 'contar inventario'],
  [
    '/scan/conteo/revision',
    'Revisión de conteo',
    'lucide-clipboard-check',
    'diferencias revisar ajuste inventario',
  ],
  ['/scan/inbound', 'Recepción', 'lucide-package-open', 'recibir mercancia'],
  ['/scan/tasks', 'Tareas', 'lucide-square-check-big', 'tareas escaneo'],
]
// The Ventas daily lists first, then the «Más» lists people jump to by name,
// derived from VENTAS_SECTIONS (composables/ventasSections.js) so the palette
// never offers a retired list. Not the manager or desk-only screens; Tareas
// is Pendientes and the funnel needs the add-on, so they have no icon here.
const PLACE_ICONS = {
  deals: 'lucide-handshake',
  prospectos: 'lucide-user-plus',
  inbox: 'lucide-messages-square',
  dashboard: 'lucide-layout-dashboard',
  calls: 'lucide-phone',
  reports: 'lucide-chart-column',
}
// The 4th field marks a desk-only place (Dashboard, Shell D3): the palette
// leaves it out below 768px, where its route says «Ábrelo en una computadora».
export const VENTAS_PLACES = ['daily', 'more']
  .flatMap(ventasSection)
  .filter((item) => !item.managerOnly && PLACE_ICONS[item.key])
  .map((item) => [item.to, item.label, PLACE_ICONS[item.key], item.desktopOnly])

/** An action of the record on screen as a palette row (CommandPalette runs it). */
export function recordItem(action) {
  return {
    id: `record.${action.id}`,
    group: 'acciones',
    title: shellT(action.title),
    // Found by its Spanish title, its English source and its own words.
    keywords: [action.title, action.keywords].filter(Boolean).join(' '),
    icon: action.icon || 'lucide-circle-dot',
    action: 'record',
    args: { id: action.id },
    // Its key unless another part of the page has it (Garantía's «a» assigns).
    ...(action.keys?.length &&
    [null, `record.${action.id}`].includes(keyOwner(action.keys[0]))
      ? { shortcut: action.keys[0] }
      : {}),
  }
}

export function createShellProviders({ boot, modules }) {
  const actions = {
    key: 'acciones',
    label: 'Actions',
    scopes: ['actions'],
    local: true,
    async search(query) {
      // The record on screen first (Deal 360: Llamar, WhatsApp…), then create.
      const own = recordActions.value.map(recordItem)
      const items = []
      // An explicit question («¿Qué tengo pendiente hoy?») is for «Preguntar a
      // Muelle»: never offer to file it as a contact's name or an Escáner
      // search. A long query alone is not: «Jose Oswaldo Rodriguez Estrada
      // Lopez» is a name, and keeps «Nuevo contacto».
      const question = explicitQuestion(query.raw ?? query.text)
      for (const target of createTargets(boot.value)) {
        if (question && target.id === 'contactos.create') continue
        items.push({
          id: target.id,
          group: 'acciones',
          title: target.title(query.text),
          ...(target.keywords ? { keywords: target.keywords } : {}),
          icon: target.icon,
          href: target.href,
          shortcut: 'c',
          // «Nuevo contacto «term»» files whatever was typed: generic.
          rank:
            target.id === 'contactos.create' && query.text
              ? PALETTE_RANK.generic
              : PALETTE_RANK.specific,
        })
      }
      // Ventas creates in its list's deal dialog; «c» stays the list's own.
      if (moduleEnabled(boot.value, 'ventas'))
        items.push({
          id: 'ventas.create',
          group: 'acciones',
          title: __('New Deal'),
          keywords: 'nuevo trato venta oportunidad negocio new deal',
          icon: 'lucide-handshake',
          href: '/deals?create=1',
          rank: PALETTE_RANK.specific,
        })
      // «Al día»: everything that waits for the person, one card at a time.
      items.push({
        id: 'decidir',
        group: 'acciones',
        title: 'Al día',
        keywords:
          'al dia ponerme al dia decidir por decidir aprobar mazo tarjetas pendientes avisos agenda notificaciones aprobaciones propuestas swipe deslizar catch up decide approve',
        icon: 'lucide-layers',
        href: '/decidir',
        rank: PALETTE_RANK.specific,
      })
      // «¿Ya llegó?» (crm docs/DINERO_EN_ORDEN.md §3e): anyone on the team checks
      // a customer's transfer with Banxico; the page shows them what they checked.
      items.push({
        id: 'transferencias.revisar',
        group: 'acciones',
        title: __('Check a transfer'),
        keywords:
          'ya llego transferencia spei revisar confirmar deposito pago cliente banxico cep clave de rastreo comprobante',
        icon: 'lucide-badge-check',
        href: '/bancos/transferencias?revisar=1',
        rank: PALETTE_RANK.specific,
      })
      // «Escanear documento» (Shell D7): first when the words say «ticket»,
      // «factura», «foto»… (cameraDoor.looksLikeDocument).
      const cameraItem = {
        id: 'camara.documento',
        group: 'acciones',
        title: __('Scan document'),
        keywords:
          'escanear documento foto camara ticket factura recibo comprobante transferencia spei cotizacion orden de compra ine identificacion domicilio capturar ocr scan document',
        icon: 'lucide-camera',
        action: 'camera',
        rank: PALETTE_RANK.specific,
      }
      if (looksLikeDocument(query.text)) items.unshift(cameraItem)
      else items.push(cameraItem)
      // «Escanear un código»: the shell's own scanner where the worker has
      // Productos (its answer opens a product), else Escáner's picker.
      const scanInline = moduleEnabled(boot.value, 'productos')
      if (scanInline || installedSiblings().some((app) => app.key === 'scan'))
        items.push({
          id: 'escaner.pick',
          group: 'acciones',
          title: __('Scan a code'),
          keywords:
            'escanear codigo barras camara scan barcode articulo imei serie alta',
          icon: 'lucide-scan-barcode',
          ...(scanInline ? { action: 'scan' } : { scanPick: true }),
          rank: PALETTE_RANK.specific,
        })
      if (
        query.text &&
        !question &&
        installedSiblings().some((app) => app.key === 'scan')
      )
        items.push({
          id: 'escaner.search',
          group: 'acciones',
          title: __('Find «{0}» in Escáner', [query.text]),
          keywords: `${query.text} escaner existencia cajon stock`,
          icon: 'lucide-scan-barcode',
          external: `/scan/items?q=${encodeURIComponent(query.text)}`,
          rank: PALETTE_RANK.generic,
        })
      // A phone has no keys to learn.
      if (!isMobile.value)
        items.push({
          id: 'shortcuts',
          group: 'acciones',
          title: shellT('View keyboard shortcuts'),
          // Found by either language's words, and by the key itself.
          keywords: 'keyboard shortcuts atajos teclado alt+h',
          icon: 'lucide-keyboard',
          action: 'shortcuts',
          shortcut: 'alt+h',
          rank: PALETTE_RANK.specific,
        })
      items.push(
        {
          id: 'theme.light',
          group: 'acciones',
          title: __('Light theme'),
          icon: 'lucide-sun',
          action: 'theme',
          args: { theme: 'light' },
          rank: PALETTE_RANK.specific,
        },
        {
          id: 'theme.dark',
          group: 'acciones',
          title: __('Dark theme'),
          icon: 'lucide-moon',
          action: 'theme',
          args: { theme: 'dark' },
          rank: PALETTE_RANK.specific,
        },
        {
          id: 'letters',
          group: 'acciones',
          title: letterHintsOn.value
            ? shellT('Turn off jump with letters')
            : shellT('Turn on jump with letters'),
          // Found by the browser extension's name too.
          keywords: 'saltar con letras vimium hints teclado f',
          icon: 'lucide-keyboard',
          action: 'letters',
          rank: PALETTE_RANK.specific,
        },
      )
      items.push({
        id: 'support.help',
        group: 'acciones',
        title: __('Help & support'),
        keywords: 'ayuda soporte guia manual preguntas ticket help support',
        icon: 'lucide-circle-help',
        action: 'help',
        rank: PALETTE_RANK.specific,
      })
      if (typeof window !== 'undefined') {
        if (typeof window.docoSupport?.openReport === 'function')
          items.push({
            id: 'support.report',
            group: 'acciones',
            title: __('Report a problem'),
            keywords:
              'reportar problema error fallo bug soporte ayuda ticket report issue',
            icon: 'lucide-flag',
            action: 'support',
            args: { method: 'openReport' },
            rank: PALETTE_RANK.specific,
          })
        if (typeof window.docoSupport?.openReports === 'function')
          items.push({
            id: 'support.reports',
            group: 'acciones',
            title: __('My support reports'),
            keywords:
              'mis reportes soporte tickets seguimiento estado ayuda my reports',
            icon: 'lucide-clipboard-list',
            action: 'support',
            args: { method: 'openReports' },
            rank: PALETTE_RANK.specific,
          })
      }
      return query.kind === 'empty'
        ? [...own, ...items.slice(0, 1)]
        : [...own, ...items].filter((item) =>
            matchTokens(query.text, item.title, item.keywords),
          )
    },
  }
  const places = {
    key: 'ir_a',
    label: 'Go to',
    local: true,
    async search(query) {
      const items = modules.value.map((module) => ({
        id: `module.${module.key}`,
        group: 'ir_a',
        title: module.label,
        icon: module.icon,
        href: module.to,
        shortcut: module.go ? `g ${module.go}` : undefined,
        keywords: module.key === 'resultados' ? 'reportes informes' : undefined,
      }))
      // An empty palette opens on Recientes plus the modules (S1.2).
      if (query.kind === 'empty') return items
      if (moduleEnabled(boot.value, 'contactos'))
        for (const [segment, label] of CONTACTOS_PLACES)
          items.push({
            id: `contactos.${segment}`,
            group: 'ir_a',
            title: `Contactos › ${label}`,
            icon: 'lucide-users',
            href: `/contactos?segment=${segment}`,
          })
      if (moduleEnabled(boot.value, 'contactos'))
        items.push({
          id: 'contactos.duplicates',
          group: 'ir_a',
          title: 'Contactos › Posibles duplicados',
          keywords: 'duplicados repetidos fusionar unir merge',
          icon: 'lucide-copy',
          href: '/contactos/duplicados',
        })
      if (moduleEnabled(boot.value, 'agenda'))
        for (const [view, label] of AGENDA_PLACES)
          items.push({
            id: `agenda.${view}`,
            group: 'ir_a',
            title: `Agenda › ${label}`,
            icon: 'lucide-calendar-days',
            href: `/agenda?view=${view}`,
          })
      if (moduleEnabled(boot.value, 'cobranza'))
        for (const [segment, label] of COBRANZA_PLACES)
          items.push({
            id: `cobranza.${segment}`,
            group: 'ir_a',
            title: `Cobranza › ${label}`,
            icon: 'lucide-hand-coins',
            href: `/cobranza?segment=${segment}`,
          })
      if (moduleEnabled(boot.value, 'compras'))
        for (const [segment, label] of COMPRAS_PLACES)
          items.push({
            id: `compras.${segment}`,
            group: 'ir_a',
            title: `Compras › ${label}`,
            icon: 'lucide-shopping-cart',
            href: `/compras?segment=${segment}`,
          })
      if (moduleEnabled(boot.value, 'gastos'))
        for (const [query, label, need] of GASTOS_PLACES)
          if (can(boot.value, 'gastos', need))
            items.push({
              id: `gastos.${query}`,
              group: 'ir_a',
              title: `Gastos › ${label}`,
              icon: 'lucide-receipt',
              // A list of the queue, or a page of its own.
              href: query.includes('=')
                ? `/gastos?${query}`
                : `/gastos/${query}`,
            })
      if (moduleEnabled(boot.value, 'productos'))
        for (const [view, label] of PRODUCTOS_PLACES)
          items.push({
            id: `productos.${view}`,
            group: 'ir_a',
            title: `Productos › ${label}`,
            icon: 'lucide-package',
            href: view === 'todos' ? '/productos' : `/productos?vista=${view}`,
          })
      if (moduleEnabled(boot.value, 'resultados'))
        for (const [query, label] of RESULTADOS_PLACES)
          items.push({
            id: `resultados.${query || 'mes'}`,
            group: 'ir_a',
            title: `Resultados › ${label}`,
            icon: 'lucide-chart-column',
            href: query ? `/resultados?${query}` : '/resultados',
          })
      // Tableros: every desk user's own boards (Más › Tableros).
      items.push({
        id: 'tableros',
        group: 'ir_a',
        title: 'Tableros',
        keywords: 'dashboard graficas widgets panel',
        icon: 'lucide-layout-dashboard',
        href: '/tableros',
      })
      // Hojas: every desk user's live spreadsheets (Más › Hojas).
      items.push({
        id: 'hojas',
        group: 'ir_a',
        title: 'Hojas',
        keywords: 'hoja de calculo excel presupuesto proyeccion escenario',
        icon: 'lucide-sheet',
        href: '/hojas',
      })
      // Bancos (Shell D11): its places besides the module itself.
      if (moduleEnabled(boot.value, 'bancos'))
        for (const [path, label, keywords] of [
          ['/bancos', 'Cuentas', 'banco saldo conciliar movimientos tarjeta'],
          ['/bancos/catalogo', 'Catálogo de cuentas', 'contabilidad sat mayor'],
          ['/bancos/balanza', 'Balanza', 'balanza comprobacion saldos'],
        ])
          items.push({
            id: `bancos.${path}`,
            group: 'ir_a',
            title: `Bancos › ${label}`,
            keywords,
            icon: 'lucide-wallet',
            href: path,
          })
      if (moduleEnabled(boot.value, 'garantias'))
        for (const [segment, label] of GARANTIAS_PLACES)
          items.push({
            id: `garantias.${segment}`,
            group: 'ir_a',
            title: `Garantías › ${label}`,
            icon: 'lucide-shield-check',
            href: `/garantias?segment=${segment}`,
          })
      if (moduleEnabled(boot.value, 'encuestas')) {
        for (const [view, label] of ENCUESTAS_PLACES)
          items.push({
            id: `encuestas.${view}`,
            group: 'ir_a',
            title: `Encuestas › ${label}`,
            icon: 'lucide-smile',
            href: `/encuestas?view=${view}`,
          })
        // Formularios shares Encuestas' front (Q7 = B). Encuestas readers are
        // Sales and System Managers (encuestas D2), the roles /forms admits.
        items.push({
          id: 'encuestas.formularios',
          group: 'ir_a',
          title: 'Encuestas › Formularios',
          keywords: 'forms captacion prospectos',
          icon: 'lucide-clipboard-list',
          href: '/forms',
        })
      }
      if (moduleEnabled(boot.value, 'equipo'))
        for (const [segment, label] of EQUIPO_PLACES)
          if (segment === 'todos' || can(boot.value, 'equipo', 'hr'))
            items.push({
              id: `equipo.${segment}`,
              group: 'ir_a',
              title: `Equipo › ${label}`,
              icon: 'lucide-id-card',
              href: `/equipo?segment=${segment}`,
            })
      if (moduleEnabled(boot.value, 'archivos'))
        for (const [view, label, keywords] of ARCHIVOS_PLACES)
          items.push({
            id: `archivos.${view || 'por_clasificar'}`,
            group: 'ir_a',
            title: `Archivos › ${label}`,
            keywords,
            icon: 'lucide-folder',
            href: view ? `/archivos?view=${view}` : '/archivos',
          })
      const siblings = sortSiblings(installedSiblings())
      for (const app of siblings)
        if (app.key !== 'scan')
          items.push({
            id: `app.${app.key}`,
            group: 'ir_a',
            title: app.label,
            icon: app.icon,
            external: app.path,
          })
      if (siblings.some((app) => app.key === 'scan'))
        for (const [path, label, icon, keywords] of ESCANER_PLACES)
          items.push({
            id: `escaner.${path}`,
            group: 'ir_a',
            title: path === '/scan/inicio' ? 'Escáner' : `Escáner › ${label}`,
            keywords,
            icon,
            external: path,
          })
      items.push(...documentosPlaces(boot.value))
      const native = nativePlaces(boot.value)
      items.push(...native.filter((item) => item.nativePlace))
      if (moduleEnabled(boot.value, 'ventas'))
        for (const [path, label, icon, deskOnly] of VENTAS_PLACES)
          if (!(deskOnly && isNarrow.value))
            items.push({
              id: `ventas.${path}`,
              group: 'ir_a',
              title: `Ventas › ${__(label)}`,
              icon,
              href: path,
            })
      // «Ajustes de Ventas» and the Desk, after the lists people work from.
      items.push(...native.filter((item) => !item.nativePlace))
      return items
        .filter((item) => matchTokens(query.text, item.title, item.keywords))
        .map((item, index) => {
          const score = item.nativePlace
            ? nativePlaceScore(item, query.text)
            : 0
          const boost = score >= 2 ? score : 0
          return {
            item:
              boost > 0
                ? {
                    ...item,
                    nativeScore: boost,
                    nativeMatch: true,
                    named: true,
                  }
                : item,
            index,
            boost,
          }
        })
        .sort((a, b) => b.boost - a.boost || a.index - b.index)
        .map(({ item }) => item)
    },
  }
  const contactos = {
    key: 'contactos',
    label: 'Contactos',
    scopes: ['people'],
    async search(query, signal) {
      if (!asksServer(query) || !moduleEnabled(boot.value, 'contactos'))
        return []
      const result = await contactosApi('search', { q: query.text })
      if (signal.aborted) return []
      return (result?.rows || []).map((row) => ({
        id: `${row.source}:${row.name}`,
        group: 'registros',
        title: row.title || row.name,
        subtitle: [
          identityTypeLabel(row),
          row.fields?.mobile_no || row.fields?.email_id,
        ]
          .filter(Boolean)
          .join(' · '),
        icon: row.kind === 'company' ? 'lucide-building-2' : 'lucide-user',
        href: `/contactos/${row.source}/${encodeURIComponent(row.name)}`,
        record: { source: row.source, name: row.name },
      }))
    },
  }
  // Deals: title, person, phone in any spelling or RO number; open deals first,
  // then the most recently touched. The server applies permissions.
  const ventas = {
    key: 'ventas',
    label: 'Ventas',
    scopes: ['documents'],
    async search(query, signal) {
      if (!asksServer(query) || !moduleEnabled(boot.value, 'ventas')) return []
      const rows = await call('crm.api.palette.search_deals', {
        q: query.text,
      })
      if (signal.aborted) return []
      return (rows || []).map(dealItem)
    },
  }
  // Productos (doco.workspaces.products.palette): products by the shared item
  // ranker («pan sm a05» finds «Pantalla SM A05»), and a serial number (IMEI)
  // or batch typed or scanned whole says what it is and where.
  // The device keeps the worker's products (utils/productIndex) and ranks
  // them itself: `instant` answers on the keystroke, as Taller's parts do,
  // and `search` then asks only for those rows' price and stock, and for the
  // serial or batch. Without a list on the device the server searches.
  const productText = (query) => {
    if (query.kind === 'empty' || !moduleEnabled(boot.value, 'productos'))
      return ''
    const text = query.text.slice(0, 140)
    return text.length < 2 ? '' : text
  }
  const withTaller = () => ({
    taller: installedSiblings().some((app) => app.key === 'taller'),
  })
  const productos = {
    key: 'productos',
    label: 'Productos',
    scopes: ['documents'],
    instant(query) {
      const text = productText(query)
      const found = text ? findProducts(text) : null
      if (!found) return null
      return productosItems(
        { items: found.rows.map((row) => productDetails(row.name) || row) },
        text,
        withTaller(),
      )
    },
    async search(query, signal) {
      const text = productText(query)
      if (!text) return []
      const found = findProducts(text)
      const result = await call(
        'doco.workspaces.products.palette',
        found
          ? { q: text, names: found.names, stamp: found.stamp }
          : { q: text },
      )
      keepProductDetails(result?.items)
      noteProductStamp(result?.stamp)
      if (signal.aborted) return []
      return productosItems(result, text, withTaller())
    },
  }
  // Clínica answers for its own records (patients, today's appointments) when its module is on
  // for this user (clinica.shell.module). Items open in /clinica with the way back to here.
  const clinica = {
    key: 'clinica',
    label: 'Clínica',
    scopes: ['people'],
    async search(query, signal) {
      if (!asksServer(query) || !moduleEnabled(boot.value, 'clinica')) return []
      const result = await call('clinica.shell.search', { q: query.text })
      if (signal.aborted) return []
      return clinicaItems(result)
    },
  }
  // Inmobiliaria answers for its units, sales, holds, client files and leases when the app is
  // installed on this site (the CRM boot's installed_apps). Its records open their shell
  // screens under /inmobiliaria (INMO-SH), with the way back.
  const inmobiliaria = {
    key: 'inmobiliaria',
    label: 'Inmobiliaria',
    scopes: ['people', 'documents'],
    async search(query, signal) {
      if (query.kind === 'empty' || !inmobiliariaInstalled()) return []
      const text = query.text.slice(0, 80)
      if (text.length < 2) return []
      const result = await call('inmobiliaria.busqueda.palette', { q: text })
      if (signal.aborted) return []
      return inmobiliariaItems(result)
    },
  }
  // «juan en clientes», «bateria in item» (the awesomebar's «Find X in Y»):
  // the list Y names, opened on a search for X. Contactos and Productos are
  // searched on their own pages, a curated list on its own, any other
  // readable type on the generic floor.
  const buscarEn = {
    key: 'buscar_en',
    label: 'Search',
    scopes: ['actions'],
    local: true,
    async search(query) {
      const within = query.kind === 'empty' ? null : findIn(query.text)
      if (!within) return []
      const lists = (await loadPaletteReach())?.lists || []
      // «Work In Progress» is a list's name, not a search in «Progress».
      if (
        reachRanked(lists, query.text).some(
          ({ fit }) => fit <= REACH_FIT.inside,
        )
      )
        return []
      const labels = new Map(lists.map((row) => [row.doctype, row.label]))
      const owned = new Set()
      const places = []
      if (moduleEnabled(boot.value, 'contactos'))
        for (const [segment, label] of CONTACTOS_PLACES) {
          const doctype = CONTACTOS_TYPES[segment]
          if (!doctype) continue
          owned.add(doctype)
          places.push(
            named(
              {
                id: `buscar:contactos.${segment}`,
                label,
                path: `/contactos?segment=${segment}`,
              },
              label,
              labels.get(doctype),
              doctype,
            ),
          )
        }
      if (moduleEnabled(boot.value, 'productos')) {
        owned.add('Item')
        places.push(
          named(
            { id: 'buscar:productos', label: 'Productos', path: '/productos' },
            'Productos',
            labels.get('Item'),
            'Item',
          ),
        )
      }
      places.push(...listsToSearch(boot.value, lists, owned))
      const items = []
      for (const { row, fit } of reachRanked(places, within.where)) {
        if (fit > REACH_FIT.words || items.length >= FIND_ROWS) break
        items.push(
          findItem(
            within.what,
            row.label,
            row.path,
            row.id,
            PALETTE_RANK.specific,
          ),
        )
      }
      return items
    },
  }
  const manual = createManualProvider({ boot })
  // The assistant's question row lands in Acciones, above every record, so a
  // question still gets «Preguntar a Muelle» first; its place row is in Ir a.
  return [
    actions,
    contactos,
    places,
    ventas,
    productos,
    createDocumentosProvider({ boot }),
    createTiposProvider({ boot }),
    clinica,
    inmobiliaria,
    manual,
    // After every provider that knows its own records: the rest of them.
    createOtrosProvider({ boot }),
    createEtiquetasProvider({ boot }),
    createCalculatorProvider(),
    buscarEn,
    ...createDeskProviders({ modules }),
    createAssistantProvider(),
  ]
}

/** Whether the inmobiliaria app is installed on this site (the CRM boot's installed_apps). */
export function inmobiliariaInstalled(
  apps = globalThis.window?.installed_apps,
) {
  return Array.isArray(apps) && apps.includes('inmobiliaria')
}

// The icons Inmobiliaria may ask for: one per record screen, spelled out in
// TIPOS so their lucide classes are built.
const INMOBILIARIA_ICONS = Object.freeze(
  Object.values(TIPOS).map((t) => t.icono),
)

/** Inmobiliaria's palette rows. */
export function inmobiliariaItems(result) {
  return (result?.items || [])
    .map((item) => {
      if (!item || typeof item.id !== 'string' || typeof item.href !== 'string')
        return null
      const shell = item.href.startsWith('/crm/inmobiliaria/')
        ? safeReturn(item.href, ['/crm/inmobiliaria/'])?.slice('/crm'.length)
        : fichaFromDesk(safeReturn(item.href, DESK_PREFIXES))
      // A Desk address of a doctype with a screen that is not a record (a
      // list, a new form) is no row at all.
      const desk =
        shell || deskTipo(item.href) ? null : safeReturn(item.href, ['/desk/'])
      if (!shell && !desk) return null
      return {
        id: `inmobiliaria:${item.id}`,
        group: 'registros',
        title: String(item.title || ''),
        subtitle: String(item.subtitle || ''),
        // Another icon (or none) shows the record screen's own.
        icon: INMOBILIARIA_ICONS.includes(item.icon)
          ? item.icon
          : TIPOS[parseFicha(shell)?.tipo]?.icono || 'lucide-building-2',
        ...(shell ? { href: shell } : { desk }),
      }
    })
    .filter(Boolean)
}

// A full page of products (PRODUCT_ROWS) may have more, so it offers the
// whole Productos list for the same words.
const productHref = (code) => `/productos/${encodeURIComponent(code)}`
const deviceHistory = (code) =>
  `/taller/imei?identifier=${encodeURIComponent(code)}`

/** Productos' palette rows. */
export function productosItems(result, text, { taller = false } = {}) {
  const items = []
  for (const unit of result?.units || []) {
    if (!unit?.name || !unit.item_code) continue
    const serial = unit.kind === 'serial'
    items.push({
      id: `${unit.kind}:${unit.name}`,
      group: 'registros',
      title: serial
        ? __('Serial {0}', [unit.name])
        : __('Batch {0}', [unit.name]),
      subtitle: [
        unit.item_name,
        serial ? unit.status_label : '',
        serial ? unit.warehouse : formatQty(unit.qty),
        !serial && unit.expiry
          ? __(unit.expired ? 'Expired on {0}' : 'Expires {0}', [
              formatDate(unit.expiry, { relative: false }),
            ])
          : '',
        serial && unit.warranty_until
          ? __('Warranty until {0}', [
              formatDate(unit.warranty_until, { relative: false }),
            ])
          : '',
        unit.disabled ? __('Disabled') : '',
      ]
        .filter(Boolean)
        .join(' · '),
      icon: serial ? 'lucide-barcode' : 'lucide-boxes',
      href: productHref(unit.item_code),
    })
    if (serial && taller)
      items.push({
        id: `serial:${unit.name}:historial`,
        group: 'acciones',
        title: __('Device history of {0}', [unit.name]),
        keywords: `${unit.name} imei historial equipo reparaciones ventas`,
        icon: 'lucide-history',
        external: deviceHistory(unit.name),
        rank: PALETTE_RANK.specific,
      })
  }
  const products = (result?.items || []).filter((row) => row?.name)
  if (result?.checked && !items.length && !products.length)
    items.push({
      id: `unit:${text}:ninguna`,
      group: 'registros',
      title: __('No serial or batch «{0}»', [text]),
      subtitle: taller
        ? __('Not in the system. Look up the device history in Taller.')
        : __('Not in the system. Check the code and try again.'),
      icon: 'lucide-circle-help',
      // After any record the same words did find: a folio is no serial.
      rank: PALETTE_RANK.specific,
      ...(taller
        ? { external: deviceHistory(text) }
        : { href: `/productos?q=${encodeURIComponent(text)}` }),
    })
  for (const row of products)
    items.push({
      id: `item:${row.name}`,
      group: 'registros',
      title: row.title || row.name,
      subtitle: [
        kindLabel('Item'),
        row.item_group,
        row.price?.rate != null
          ? formatMoney(row.price.rate, row.price.currency || tenantCurrency())
          : '',
        !row.stock || !row.stock_item
          ? ''
          : row.stock.qty > 0
            ? __('{0} in stock', [formatQty(row.stock.qty, row.uom)])
            : __('Out of stock'),
      ]
        .filter(Boolean)
        .join(' · '),
      icon: 'lucide-package',
      href: productHref(row.name),
    })
  if (products.length >= PRODUCT_ROWS)
    items.push({
      id: 'productos.todos',
      group: 'acciones',
      title: __('See «{0}» in Productos', [text]),
      keywords: `${text} productos articulos inventario`,
      icon: 'lucide-package-search',
      href: `/productos?q=${encodeURIComponent(text)}`,
      rank: PALETTE_RANK.specific,
    })
  return items
}

/** Clínica's palette rows: only links into /clinica/ are kept, opened as a sibling app. */
export function clinicaItems(result) {
  return (result?.items || [])
    .filter(
      (item) =>
        item &&
        typeof item.id === 'string' &&
        typeof item.href === 'string' &&
        item.href.startsWith('/clinica/'),
    )
    .map((item) => ({
      id: `clinica:${item.id}`,
      group: 'registros',
      title: String(item.title || ''),
      subtitle: String(item.subtitle || ''),
      icon: item.icon || 'lucide-stethoscope',
      external: item.href,
    }))
}

// An empty input opens on Recientes, then the actions for the record on
// screen (and «Nuevo contacto»), then the modules to go to; a typed query
// ranks the records (a deal, a customer) above «Nuevo …».
// Listas, Reportes and Desk (E7) follow the shell's own places, never lead them.
// The Desk group holds workspaces, pages and dashboards, then the forms only
// Desk opens (a single's settings, a tree).
const SECTION_ORDER = {
  empty: ['recientes', 'acciones', 'ir_a', 'registros'],
  typed: [
    'registros',
    'acciones',
    'ir_a',
    'listas',
    'reportes',
    'desk',
    'recientes',
  ],
}

const rankOf = (item) => item.rank ?? PALETTE_RANK.place
const bestRank = (items) => Math.min(...items.map(rankOf))
const nativeScoreOf = (item) => item.nativeScore ?? 0
// The surest rows of a section first, each rank in its providers' order.
const bySureness = (items) =>
  items
    .map((item, index) => ({ item, index }))
    .sort(
      (a, b) =>
        rankOf(a.item) - rankOf(b.item) ||
        nativeScoreOf(b.item) - nativeScoreOf(a.item) ||
        a.index - b.index,
    )
    .map(({ item }) => item)

/** The palette's sections (from groupPaletteItems) in display order. */
export function orderPaletteSections(grouped, { empty = false } = {}) {
  const order = SECTION_ORDER[empty ? 'empty' : 'typed']
  // The question row (Acciones) leads, and so does the answer to a sum; the
  // door «Pregúntale a Muelle» (Ir a) stays put.
  const asks = (section, item) =>
    !empty &&
    section.group === 'acciones' &&
    (item.action === 'assistant' || item.lead === true)
  const ask = grouped.flatMap((section) =>
    section.items.filter((item) => asks(section, item)),
  )
  const rest = grouped
    .map((section) => ({
      ...section,
      items: bySureness(section.items.filter((item) => !asks(section, item))),
    }))
    .filter((section) => section.items.length)
  const afterPlaces = order.indexOf('ir_a') + 0.5
  const afterNamed = Math.max(
    afterPlaces,
    ...rest
      .filter((section) => section.items.some((item) => item.named))
      .map((section) => order.indexOf(section.group) + 0.5),
  )
  const position = (section) => {
    const index = order.indexOf(section.group)
    if (index < 0) return order.length
    if (
      !empty &&
      section.group === 'ir_a' &&
      section.items.some((item) => item.nativeMatch === true)
    ) {
      return -1
    }
    return !empty &&
      index < afterPlaces &&
      bestRank(section.items) === PALETTE_RANK.generic
      ? afterNamed
      : index
  }
  const sorted = [...rest].sort((a, b) => position(a) - position(b))
  return ask.length
    ? [{ group: 'acciones', items: ask, lead: true }, ...sorted]
    : sorted
}

/** A deal row from crm.api.palette.search_deals as a palette record. */
export function dealItem(row) {
  const title = row.title || kindLabel('CRM Deal')
  return {
    id: `deal:${row.name}`,
    group: 'registros',
    title,
    subtitle: [
      kindLabel('CRM Deal'),
      row.status_label || (row.status ? statusLabel(row.status, 'deal') : ''),
      row.amount
        ? formatMoney(row.amount, row.currency || tenantCurrency())
        : '',
      row.repair_order,
      row.mobile_no,
    ]
      .filter(Boolean)
      .join(' · '),
    icon: row.closed ? 'lucide-archive' : 'lucide-handshake',
    href: `/ventas/deal/${encodeURIComponent(row.name)}`,
    record: { source: 'deal', name: row.name },
  }
}
function recentKey() {
  const user = decodeURIComponent(
    document.cookie
      .split('; ')
      .find((part) => part.startsWith('user_id='))
      ?.slice(8) || '',
  )
  return `muelle:palette-recent:${bootScope(window.site_name || location.host, user)}`
}
// Recents hold references only. Names, phones and emails are fetched again
// through a permission check each time, so revoked access shows nothing. A
// place, list, report or workspace row carries only its label, so it is kept
// as chosen (E7); an action row is never a recent.
// A chosen row comes back from pushRecent already regrouped as «recientes».
const STABLE_GROUPS = new Set([
  'ir_a',
  'listas',
  'reportes',
  'desk',
  'recientes',
])
function recordFromHref(href) {
  // Older builds stored no `record`; their href is /contactos/<source>/<name>.
  const match = /^\/contactos\/([a-z-]+)\/([^/?#]+)$/.exec(String(href || ''))
  if (!match) return {}
  try {
    return { source: match[1], name: decodeURIComponent(match[2]) }
  } catch {
    return {}
  }
}
export function toRecentRef(item) {
  if (!item || item.action || item.external || item.scanPick) return null
  const record = item.record || recordFromHref(item.href)
  const { source, name, doctype } = record
  if (typeof name === 'string' && typeof source === 'string')
    return {
      id: String(item.id),
      href: String(item.href),
      record: { source, name },
    }
  if (typeof name === 'string' && typeof doctype === 'string')
    return {
      id: String(item.id),
      href: String(item.href),
      record: { doctype, name },
    }
  if (!STABLE_GROUPS.has(item.group) || !item.title) return null
  if (typeof item.href !== 'string' && typeof item.desk !== 'string')
    return null
  return {
    id: String(item.id),
    group: item.group,
    title: String(item.title),
    ...(item.subtitle ? { subtitle: String(item.subtitle) } : {}),
    ...(typeof item.href === 'string' ? { href: item.href } : {}),
    ...(typeof item.desk === 'string' ? { desk: item.desk } : {}),
  }
}
const decoded = (part) => {
  try {
    return decodeURIComponent(part)
  } catch {
    return null
  }
}
/** The reference of a record page opened in the shell (utils/visited): a contact, a deal, a document on its curated list or the generic floor, a product. */
export function visitedRef(path) {
  const clean = String(path || '').split(/[?#]/)[0]
  const parts = clean.split('/').slice(1).map(decoded)
  if (parts.includes(null) || parts.at(-1) === 'nuevo') return null
  const [area, second, third, fourth] = parts
  const ref = (id, record) => ({ id, href: clean, record })
  if (area === 'contactos' && parts.length === 3 && /^[a-z-]+$/.test(second))
    return ref(`${second}:${third}`, { source: second, name: third })
  if (area === 'ventas' && second === 'deal' && parts.length === 3)
    return ref(`deal:${third}`, { source: 'deal', name: third })
  if (area === 'productos' && parts.length === 2)
    return ref(`item:${second}`, { doctype: 'Item', name: second })
  if (area !== 'documentos' && area !== 'inventario') return null
  if (area === 'documentos' && second === 'tipo' && parts.length === 4)
    return ref(`documentos:${third}:${fourth}`, {
      doctype: third,
      name: fourth,
    })
  const entry = parts.length === 3 && profileBySlug(second, `/${area}`)
  return entry
    ? ref(`documentos:${entry.doctype}:${third}`, {
        doctype: entry.doctype,
        name: third,
      })
    : null
}
/** Recientes with the record pages opened since (oldest first, so the last one opened leads), as the awesomebar's recent pages: the palette is where a worker goes back to what they had open, not only to what it opened. */
export function recentWithVisits(refs, paths) {
  let next = refs
  for (const path of paths) {
    const ref = visitedRef(path)
    if (ref) next = pushRecent(next, ref).map(toRecentRef).filter(Boolean)
  }
  return next
}
export function loadRecent() {
  try {
    const items = JSON.parse(localStorage.getItem(recentKey()) || '[]')
    // Older builds stored titles and subtitles; keep only the reference.
    return Array.isArray(items) ? items.map(toRecentRef).filter(Boolean) : []
  } catch {
    return []
  }
}
// Deals belong to Ventas; every other source is a Contactos record. A
// documentos record is resolved by its own endpoint; a place or list by the
// module its path belongs to; a report or workspace stays (Desk refuses it).
const recentModule = (ref) => {
  if (ref.record)
    return ref.record.source
      ? ref.record.source === 'deal'
        ? 'ventas'
        : 'contactos'
      : 'documentos'
  if (ref.href) return moduleForPath(ref.href, SHELL_MODULES)?.key || null
  return null
}
const recentKeyOf = (record) =>
  record.source
    ? `${record.source}:${record.name}`
    : `${record.doctype}:${record.name}`
export async function resolveRecent(refs, boot) {
  refs = refs.filter((ref) => {
    if (ref.href && !nativeHrefAllowed(ref.href, boot)) return false
    const key = recentModule(ref)
    return !key || moduleEnabled(boot, key)
  })
  if (!refs.length) return []
  const sources = refs.filter((ref) => ref.record?.source)
  const documents = refs.filter((ref) => ref.record?.doctype)
  let rows
  try {
    const [found, docs] = await Promise.all([
      sources.length
        ? call('crm.api.shell.resolve_recent', {
            records: sources.map((ref) => ref.record),
          })
        : [],
      documents.length
        ? call('crm.api.shell.resolve_documents', {
            records: documents.map((ref) => ref.record),
          })
        : [],
    ])
    rows = [...(found || []), ...(docs || [])]
  } catch {
    return null // unknown (offline, server error): show nothing, keep refs
  }
  const allowed = new Map(rows.map((row) => [recentKeyOf(row), row]))
  return refs
    .map((ref) => {
      if (!ref.record)
        return { ...ref, group: 'recientes', icon: 'lucide-history' }
      const row = allowed.get(recentKeyOf(ref.record))
      if (!row) return null
      const item = row.doctype ? documentItem(row, boot) : {}
      return {
        ...ref,
        group: 'recientes',
        title: item.title || row.title || row.name,
        ...(item.subtitle ? { subtitle: item.subtitle } : {}),
        icon: 'lucide-history',
      }
    })
    .filter(Boolean)
}
export function saveRecent(items) {
  try {
    localStorage.setItem(recentKey(), JSON.stringify(items))
  } catch {
    // Storage may be unavailable; recents stay for this palette only.
  }
}
