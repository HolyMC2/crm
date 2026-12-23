import {
  can,
  matchTokens,
  moduleEnabled,
} from '@/vendor/muelle-shell/contracts'
import { hasApp } from '@/utils/crmCapabilities'
import { FISCAL_MX_APP } from '@/utils/shellLayout'
import { shopUses } from '@/utils/shopUses'

/** Whether this user can open owner/admin business configuration screens. */
export function canManageBusiness(boot) {
  return Boolean(
    boot?.user?.is_admin === true ||
      boot?.user?.nav_role === 'dueno' ||
      boot?.user?.arranges_team === true,
  )
}

/** Static native ERP, Accounting, Business Settings and Onboarding places. */
export const NATIVE_PALETTE_PLACES = Object.freeze([
  Object.freeze({
    id: 'bancos.estados',
    title: 'Bancos › Estados financieros',
    href: '/bancos/estados',
    icon: 'lucide-file-spreadsheet',
    module: 'bancos',
    keywords:
      'estado de resultados balance general flujo de efectivo pnl p&l pyge perdidas ganancias financial statements contabilidad',
  }),
  Object.freeze({
    id: 'bancos.auxiliar',
    title: 'Bancos › Auxiliar contable',
    href: '/bancos/auxiliar',
    icon: 'lucide-book-open-text',
    module: 'bancos',
    keywords:
      'auxiliar contable libro mayor general ledger movimientos cuenta cargos abonos saldos gl entry',
  }),
  Object.freeze({
    id: 'bancos.pronostico',
    title: 'Bancos › Pronóstico',
    href: '/bancos/pronostico',
    icon: 'lucide-trending-up',
    module: 'bancos',
    keywords:
      'flujo efectivo 7 dias 30 dias 13 semanas tesoreria liquidez pronostico cash flow runway proyeccion me va a alcanzar',
  }),
  Object.freeze({
    id: 'bancos.polizas',
    title: 'Bancos › Pólizas',
    href: '/bancos/polizas',
    icon: 'lucide-book-open-check',
    module: 'bancos',
    keywords:
      'polizas contables asientos diario cargo abono journal entry contabilidad',
  }),
  Object.freeze({
    id: 'bancos.cierre',
    title: 'Bancos › Cierre contable',
    href: '/bancos/cierre',
    icon: 'lucide-calendar-check-2',
    module: 'bancos',
    keywords:
      'cierre periodo mensual anual ejercicio contable bloquear mes period close',
  }),
  Object.freeze({
    id: 'bancos.activos',
    title: 'Bancos › Activos fijos',
    href: '/bancos/activos',
    icon: 'lucide-building',
    module: 'bancos',
    keywords:
      'activos fijos depreciacion amortizacion maquinaria equipo patrimonio fixed assets',
  }),
  Object.freeze({
    id: 'bancos.monedas',
    title: 'Bancos › Monedas y tipo de cambio',
    href: '/bancos/monedas',
    icon: 'lucide-coins',
    module: 'bancos',
    keywords:
      'monedas tipo de cambio fx divisas dolares usd eur banxico revaluacion cambiaria exchange rate',
  }),
  Object.freeze({
    id: 'bancos.consolidacion',
    title: 'Bancos › Consolidación',
    href: '/bancos/consolidacion',
    icon: 'lucide-layers',
    module: 'bancos',
    keywords:
      'consolidacion financiera multiempresa grupo empresas intercompania eliminaciones estados consolidados',
  }),
  Object.freeze({
    id: 'bancos.presupuestos',
    title: 'Bancos › Presupuesto anual',
    href: '/bancos/presupuestos',
    icon: 'lucide-piggy-bank',
    module: 'bancos',
    keywords:
      'presupuestos contables budget real vs presupuestado variacion centro de costos metas financieras',
  }),
  Object.freeze({
    id: 'contador',
    title: 'Bancos › Contador',
    href: '/bancos/fiscal-mx',
    icon: 'lucide-landmark',
    module: 'bancos',
    keywords:
      'fiscal sat diot 69-b efos cfdi nomina imss ptu impuestos iva isr retenciones xml anexo 24 contabilidad electronica mexico',
    app: FISCAL_MX_APP,
  }),
  Object.freeze({
    id: 'equipo.asistencia',
    title: 'Equipo › Asistencia',
    href: '/equipo/asistencia',
    icon: 'lucide-clock',
    module: 'equipo',
    keywords:
      'asistencia reloj checador entradas salidas retardos turnos faltas attendance',
  }),
  Object.freeze({
    id: 'equipo.prenomina',
    title: 'Equipo › Pre-nómina',
    href: '/equipo/prenomina',
    icon: 'lucide-wallet',
    module: 'equipo',
    capability: 'hr',
    keywords:
      'prenomina nomina pagar sueldos salarios horas extra retardos faltas vacaciones aguinaldo payroll',
  }),
  Object.freeze({
    id: 'compras.comparar',
    title: 'Compras › Comparar cotizaciones',
    href: '/compras/comparar',
    icon: 'lucide-git-compare-arrows',
    module: 'compras',
    uses: ['quotes'],
    keywords:
      'comparar cotizaciones proveedores rfq cotejo 3 vias orden compra factura recepcion',
  }),
  Object.freeze({
    id: 'inventario.valuacion',
    title: 'Inventario › Valuación de inventario',
    href: '/inventario/valuacion',
    icon: 'lucide-calculator',
    module: 'inventario',
    keywords:
      'valuacion inventario costos costo promedio fifo peps valor existencias stock valuation',
  }),
  Object.freeze({
    id: 'inventario.calidad',
    title: 'Inventario › Calidad y trazabilidad',
    href: '/inventario/calidad',
    icon: 'lucide-shield-check',
    module: 'inventario',
    uses: ['lots', 'serials', 'quality'],
    keywords:
      'calidad inspeccion lotes series trazabilidad caducidad vencimientos quality inspection batch',
  }),
  Object.freeze({
    id: 'ventas.suscripciones',
    title: 'Ventas › Suscripciones de clientes',
    href: '/ventas/suscripciones',
    icon: 'lucide-repeat',
    module: 'ventas',
    keywords:
      'suscripciones contratos mrr arr recurrentes renovaciones membresias planes billing',
  }),
  Object.freeze({
    id: 'ventas.ciclo',
    title: 'Ciclo de venta',
    href: '/ventas/ciclo',
    icon: 'lucide-chart-bar',
    module: 'ventas',
    keywords:
      'ciclo venta cotizacion pedido entrega factura cobro pendientes por entregar por facturar quote to cash',
  }),
  Object.freeze({
    id: 'productos.descuentos',
    title: 'Productos › Precios: descuentos',
    href: '/productos/precios?vista=reglas',
    icon: 'lucide-badge-percent',
    module: 'productos',
    keywords:
      'descuentos reglas de precio mayoreo volumen listas de precios simulador margen pricing rule',
  }),
  Object.freeze({
    id: 'proyectos.rentabilidad',
    title: 'Proyectos › Rentabilidad y horas',
    href: '/proyectos/rentabilidad',
    icon: 'lucide-folder-kanban',
    module: 'proyectos',
    keywords:
      'proyectos rentabilidad horas timesheet margen facturable costo proyecto profitability',
  }),
  Object.freeze({
    id: 'manufactura.piso',
    title: 'Inventario › Piso de producción',
    href: '/manufactura/piso',
    icon: 'lucide-factory',
    module: 'inventario',
    uses: ['makes'],
    keywords:
      'manufactura produccion piso ordenes trabajo fabricacion bom taller planta manufacturing',
  }),
  Object.freeze({
    id: 'negocio.ajustes',
    title: 'Ajustes del negocio',
    href: '/negocio',
    icon: 'lucide-sliders-horizontal',
    businessAdmin: true,
    keywords:
      'ajustes negocio configuracion preferencias switches opciones tienda settings',
  }),
  Object.freeze({
    id: 'negocio.modulos',
    title: 'Negocio › Módulos por giro',
    href: '/negocio/modulos',
    icon: 'lucide-blocks',
    businessAdmin: true,
    keywords:
      'modulos giro industria perfiles activar funciones negocio verticales',
  }),
  Object.freeze({
    id: 'negocio.integraciones',
    title: 'Negocio › Integraciones',
    href: '/negocio/integraciones',
    icon: 'lucide-plug',
    businessAdmin: true,
    keywords:
      'integraciones mcp api tokens llaves conectores automatizacion desarrolladores',
  }),
  Object.freeze({
    id: 'negocio.terminales',
    title: 'Negocio › Terminales de pago',
    href: '/negocio/terminales',
    icon: 'lucide-credit-card',
    businessAdmin: true,
    keywords:
      'terminales pago clip point mercado pago lector tarjeta cobro pinpad pos',
  }),
  Object.freeze({
    id: 'negocio.avisos',
    title: 'Negocio › Avisos del equipo',
    href: '/negocio/avisos',
    icon: 'lucide-bell',
    businessAdmin: true,
    keywords:
      'avisos equipo notificaciones entrega canales whatsapp telegram push alertas',
  }),
  Object.freeze({
    id: 'negocio.tiendas',
    title: 'Tiendas',
    href: '/tiendas',
    icon: 'lucide-store',
    businessAdmin: true,
    keywords:
      'tiendas sucursales locales puntos venta encargados almacenes branches stores',
  }),
  Object.freeze({
    id: 'negocio.disparadores',
    title: 'Disparadores',
    href: '/disparadores',
    icon: 'lucide-zap',
    businessAdmin: true,
    keywords:
      'disparadores automatizaciones reglas eventos avisos triggers workflows',
  }),
  Object.freeze({
    id: 'automatizaciones.webhooks',
    title: 'Disparadores › Webhooks',
    href: '/automatizaciones/webhooks',
    icon: 'lucide-webhook',
    businessAdmin: true,
    keywords:
      'webhooks avisar otro sistema enviar eventos url firma automatizacion desarrolladores',
  }),
  Object.freeze({
    id: 'asistente.herramientas',
    title: 'Herramientas del asistente',
    href: '/asistente/herramientas',
    icon: 'lucide-sliders-horizontal',
    businessAdmin: true,
    keywords:
      'asistente herramientas muelle ia bot limites permisos acciones tools',
  }),
  Object.freeze({
    id: 'asistente.avisos',
    title: 'Avisos del asistente',
    href: '/asistente/avisos',
    icon: 'lucide-bell-ring',
    businessAdmin: true,
    keywords:
      'asistente avisos ronda resumen manana notificaciones muelle alertas',
  }),
  Object.freeze({
    id: 'asistente.clientes',
    title: 'Asistente para clientes',
    href: '/asistente/clientes',
    icon: 'lucide-messages-square',
    businessAdmin: true,
    keywords:
      'asistente clientes bot canales whatsapp respuestas atencion automatizada',
  }),
  Object.freeze({
    id: 'negocio.impresion',
    title: 'Formatos de impresión',
    href: '/impresion',
    icon: 'lucide-file-text',
    adminOnly: true,
    keywords:
      'impresion formatos imprimir ticket factura pdf plantilla print format',
  }),
  Object.freeze({
    id: 'negocio.scripts',
    title: 'Scripts',
    href: '/scripts',
    icon: 'lucide-code',
    adminOnly: true,
    desktopOnly: true,
    keywords:
      'scripts codigo cliente servidor campos personalizados automatizacion',
  }),
  Object.freeze({
    id: 'empezar.negocio',
    title: 'Configurar tu negocio',
    href: '/empezar',
    icon: 'lucide-rocket',
    module: 'hoy',
    businessAdmin: true,
    keywords:
      'empezar onboarding configurar negocio inicio asistente pais moneda giro puesta en marcha',
  }),
])

const BY_HREF = new Map(
  NATIVE_PALETTE_PLACES.map((entry) => [entry.href, entry]),
)

function foldPaletteText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim()
}

function splitWords(value) {
  return foldPaletteText(value)
    .split(/[^a-z0-9]+/i)
    .filter(Boolean)
}

/**
 * Relevance score for a native workspace item against a typed query:
 * - 3: every query word starts a word in the workspace's own title (after `›`)
 * - 2: every query word starts a word in the workspace's title or keywords
 * - 1: weaker token match (keeps default `ir_a` priority)
 * - 0: does not match
 */
export function nativePlaceScore(item, query) {
  const clean = foldPaletteText(query)
  if (!clean || !item) return 0
  if (!matchTokens(clean, item.title, item.keywords)) return 0
  const tokens = splitWords(clean)
  if (!tokens.length || clean.length < 3) return 1

  const rawTitle = String(item.title || '')
  const sep = rawTitle.indexOf('›')
  const ownTitle = sep >= 0 ? rawTitle.slice(sep + 1) : rawTitle
  const titleWords = splitWords(ownTitle)
  const keywordWords = splitWords(item.keywords)
  const allWords = [...titleWords, ...keywordWords]

  const allInTitlePrefix = tokens.every((token) =>
    titleWords.some((word) => word.startsWith(token)),
  )
  if (allInTitlePrefix) return 3

  const allInWordPrefix = tokens.every((token) =>
    allWords.some((word) => word.startsWith(token)),
  )
  if (allInWordPrefix) return 2

  return 1
}

/** Whether a single native place entry is accessible under the given shell boot. */
export function nativePlaceAllowed(entry, boot) {
  if (!entry || !boot) return false
  if (entry.module) {
    if (entry.capability) {
      if (!can(boot, entry.module, entry.capability)) return false
    } else if (!moduleEnabled(boot, entry.module)) {
      return false
    }
  }
  if (entry.app && !hasApp(entry.app)) return false
  if (entry.uses && !shopUses(boot, ...entry.uses)) return false
  if (entry.adminOnly && boot?.user?.is_admin !== true) return false
  if (entry.businessAdmin && !canManageBusiness(boot)) return false
  return true
}

/** Whether a stored recent href is still allowed if it points to a native place. */
export function nativeHrefAllowed(href, boot) {
  const clean = String(href || '').split(/[?#]/)[0]
  const entry = BY_HREF.get(clean)
  return entry ? nativePlaceAllowed(entry, boot) : true
}

/** Command Palette `ir_a` items for all native places this user may open. */
export function nativePlaces(boot) {
  const items = []
  for (const entry of NATIVE_PALETTE_PLACES) {
    if (!nativePlaceAllowed(entry, boot)) continue
    items.push({
      id: entry.id,
      group: 'ir_a',
      title: entry.title,
      keywords: entry.keywords,
      icon: entry.icon,
      href: entry.href,
      ...(entry.desktopOnly ? { desktopOnly: true } : {}),
      nativePlace: true,
    })
  }
  return items
}

/** Filter and rank permitted native places with the shell's accent-insensitive token matcher. */
export function searchNativePlaces(query, boot) {
  return nativePlaces(boot)
    .map((item, index) => ({
      item,
      index,
      score: nativePlaceScore(item, query),
    }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map(({ item }) => item)
}
