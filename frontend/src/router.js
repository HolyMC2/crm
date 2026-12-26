import { createRouter, createWebHistory } from 'vue-router'
import { sessionStore } from '@/stores/session'
import {
  isNeutralModule,
  loadShell,
  moduleKeyFor,
  refused as shellRefused,
  shellBoot,
  shellBootStale,
} from '@/composables/muelleShell'
import { SCAN_PICK_PARAM, scanPickTarget } from '@/composables/shellRail'
import { SHELL_MODULES, moduleEnabled } from '@/vendor/muelle-shell/contracts'
import {
  ADDON_APP,
  gateRoute,
  hasApp,
  loadCapabilities,
} from '@/utils/crmCapabilities'
import { FISCAL_MX_APP } from '@/utils/shellLayout'
import { legacyDealRedirect, legacyVentasRoute } from '@/utils/ventasRoutes'
import {
  NO_MODULE,
  legacyIdentityRoute,
  safeIntendedRoute,
} from '@/utils/shellRoutes'
import { sessionEnded } from '@/utils/sessionGuard'
import { legacyTasksRoute } from '@/composables/usePendientesRoutes'
import { prefetchHoy } from '@/utils/hoyPrefetch'
import { whenWholeDictionary } from '@/utils/translationsReady'
import { readWorkspace } from '@/utils/automationWorkspace'
// Before createWebHistory: the sheets' popstate gate must run before the router's.
import '@/components/ui/sheetGate'

const UI_LAB =
  import.meta.env.DEV ||
  /\.lab\./.test(globalThis.window?.location?.hostname || '')

// A retired screen that lives in Desk now: leave the SPA for it. A first load
// (`replace`) leaves no SPA entry behind, so Back never bounces into the Desk again.
function toDesk(href, replace = false) {
  if (replace) window.location.replace(href)
  else window.location.assign(href)
  return false
}

// Documentos family (Shell SPEC §6 DD2/DD4): list, /nuevo and record under
// one base. Names keep D1.1's: Documentos{Lista,Tipo}, Documento, DocumentoTipo,
// InventarioLista, InventarioDocumento, plus …Nuevo.
const DOCUMENTOS_NAMES = {
  Lista: ['DocumentosLista', 'DocumentoNuevo', 'Documento'],
  Tipo: ['DocumentosTipo', 'DocumentoTipoNuevo', 'DocumentoTipo'],
  InventarioLista: [
    'InventarioLista',
    'InventarioNuevo',
    'InventarioDocumento',
  ],
}
// ≥1024 a list and its records are one page instance (master-detail).
function documentosSplitKey(route) {
  if (typeof window === 'undefined' || window.innerWidth < 1024) return null
  const depth = route.params.doctype ? 4 : 3
  return `split:${route.path.split('/').slice(0, depth).join('/')}`
}
function documentosRoutes(path, kind, app) {
  const [list, create, record] = DOCUMENTOS_NAMES[kind]
  const title = app === 'inventario' ? 'Inventario' : 'Documentos'
  const meta = { app, title, ownPhoneHeader: true, stableKey: true }
  const split = () => import('@/pages/DocumentosSplit.vue')
  return [
    {
      path,
      name: list,
      component: split,
      meta: { ...meta, splitKey: documentosSplitKey },
    },
    {
      path: `${path}/nuevo`,
      name: create,
      component: () => import('@/pages/DocumentoNuevo.vue'),
      meta: { ...meta, ownBottomBar: true },
    },
    {
      path: `${path}/:name`,
      name: record,
      component: split,
      meta: { ...meta, splitKey: documentosSplitKey },
      // An old or typed floor link to a record another page owns (a ToDo →
      // Pendientes, an Employee → Equipo) goes to that page.
      ...(kind === 'Tipo' && {
        // The registry loads with the floor (not in the entry chunk).
        beforeEnter: async (to) => {
          const { handoffRoute } = await import('@/documentos/registry')
          const boot = shellBoot.value || (await loadShell().catch(() => null))
          const { doctype, name } = to.params
          const owned = handoffRoute(doctype, name, boot)
          return owned ? { ...owned, query: to.query, replace: true } : true
        },
      }),
    },
  ]
}

// Compras' rules (CompraReglas): ≥1024 a list and its rule are one page
// instance (master-detail), as documentosSplitKey.
const reglas = () => import('@/pages/CompraReglas.vue')
function reglasMeta(kind) {
  return {
    app: 'compras',
    ownPhoneHeader: true,
    reglas: kind,
    splitKey: () =>
      typeof window !== 'undefined' && window.innerWidth >= 1024
        ? `split:/compras/${kind}`
        : null,
  }
}

const proveedores = () => import('@/pages/ComprasProveedores.vue')
const PROVEEDORES = {
  app: 'compras',
  title: 'Compras',
  ownPhoneHeader: true,
  splitKey: () => 'split:/compras/proveedores',
  ownGate: true,
}

// Shell D12 pages draw their own phone header.
const d12 = (meta) => ({ ownPhoneHeader: true, ...meta })

const routes = [
  // Ventas module home in the Muelle shell (contracts basePath). Like Home it
  // has no page: the guard sends it to Ventas' landing list (gateRoute).
  { path: '/ventas', name: 'Ventas' },
  {
    path: '/hoy',
    name: 'Hoy',
    component: () => import('@/pages/Hoy.vue'),
    meta: { app: 'hoy', title: 'Hoy', stableKey: true },
    // The landing page's one read starts with the shell boot, not after it.
    beforeEnter: () => {
      prefetchHoy()
    },
  },
  {
    path: '/empezar',
    name: 'EmpezarNegocio',
    component: () => import('@/pages/Empezar.vue'),
    meta: {
      app: 'hoy',
      title: 'Configurar tu negocio',
      ownPhoneHeader: true,
    },
  },
  {
    path: '/agenda',
    name: 'Agenda',
    component: () => import('@/pages/Agenda.vue'),
    // On a phone the Agenda brings its own calendar app bar (☰ · month · search · today).
    meta: {
      app: 'agenda',
      title: 'Agenda',
      stableKey: true,
      ownPhoneHeader: true,
    },
  },
  {
    path: '/contactos',
    name: 'Contactos',
    component: () => import('@/pages/Contactos.vue'),
    meta: { app: 'contactos', title: 'Contactos', stableKey: true },
  },
  {
    path: '/contactos/duplicados',
    name: 'ContactosDuplicados',
    component: () => import('@/pages/ContactosDuplicados.vue'),
    meta: {
      app: 'contactos',
      title: 'Posibles duplicados',
      ownPhoneHeader: true,
    },
  },
  {
    // «Contactos en los teléfonos»: the shop's phones get Contactos as a
    // read-only address book (doco.contactos.telefonos), set up by the owner.
    path: '/contactos/telefonos',
    name: 'ContactosTelefonos',
    component: () => import('@/pages/ContactosTelefonos.vue'),
    meta: {
      app: 'contactos',
      title: 'Contactos en los teléfonos',
      ownPhoneHeader: true,
    },
  },
  {
    // «Importar del teléfono»: a phone's .vcf export, reviewed row by row.
    path: '/contactos/importar/telefono',
    name: 'ContactosImportarTelefono',
    component: () => import('@/pages/ContactosImportarTelefono.vue'),
    meta: {
      app: 'contactos',
      title: 'Importar del teléfono',
      ownPhoneHeader: true,
    },
  },
  {
    // «Importar de Intercom o Freshdesk»: customers and what was said with them.
    path: '/contactos/importar/historial',
    name: 'ImportarHistorial',
    component: () => import('@/pages/ImportarHistorial.vue'),
    meta: {
      app: 'contactos',
      title: 'Importar de Intercom o Freshdesk',
      ownPhoneHeader: true,
    },
  },
  {
    // «Importar clientes» from the owner's sheet, the same page as products'.
    path: '/contactos/importar',
    name: 'ImportarClientes',
    component: () => import('@/pages/Importar.vue'),
    props: { que: 'clientes' },
    meta: {
      app: 'contactos',
      title: 'Importar clientes',
      ownPhoneHeader: true,
    },
  },
  {
    path: '/contactos/:source/:name',
    name: 'Contacto',
    component: () => import('@/pages/Contacto.vue'),
    props: true,
    // The record's AppBar: up to the list and the pencil (Shell S4.2).
    meta: {
      app: 'contactos',
      title: 'Contactos',
      stableKey: true,
      ownPhoneHeader: true,
    },
  },
  {
    path: '/pendientes',
    name: 'Pendientes',
    component: () => import('@/pages/Pendientes.vue'),
    // On a phone the list brings its AppBar (list picker as the title, search, bell).
    meta: {
      app: 'pendientes',
      title: 'Pendientes',
      stableKey: true,
      ownPhoneHeader: true,
    },
  },
  {
    // «Al día»: everything that waits for the person, one card at a time
    // (doco pendientes/mesa and al_dia, avisos, agenda). It keeps the address of
    // «Por decidir», whose links, notices and mails open here. On a phone the
    // card takes the screen: its own head, and the dock in the nav's place.
    path: '/decidir',
    alias: '/al-dia',
    name: 'Decidir',
    component: () => import('@/pages/AlDia.vue'),
    meta: {
      app: 'pendientes',
      title: 'Al día',
      // its own place on the rail and in Más (utils/shellLayout AL_DIA_PLACE)
      place: 'aldia',
      stableKey: true,
      ownPhoneHeader: true,
      ownBottomBar: true,
    },
  },
  {
    path: '/pendientes/:source/:name',
    name: 'Pendiente',
    component: () => import('@/pages/Pendiente.vue'),
    props: true,
    // The record's AppBar: up to the list, its title, the edit pencil.
    meta: {
      app: 'pendientes',
      title: 'Pendientes',
      stableKey: true,
      ownPhoneHeader: true,
    },
  },
  {
    // What an app proposes with a file a customer sent (Pendientes «Por aprobar»).
    path: '/medios/:name',
    name: 'MedioPropuesta',
    component: () => import('@/pages/MedioPropuesta.vue'),
    props: true,
    meta: {
      app: 'pendientes',
      title: 'Pendientes',
      ownPhoneHeader: true,
    },
  },
  {
    path: '/proyectos',
    name: 'Proyectos',
    component: () => import('@/pages/Proyectos.vue'),
    // Phone: the list brings its AppBar (list picker as the title, search, bell).
    meta: {
      app: 'proyectos',
      title: 'Proyectos',
      stableKey: true,
      ownPhoneHeader: true,
    },
  },
  {
    path: '/proyectos/rentabilidad',
    name: 'ProyectosRentabilidad',
    component: () => import('@/pages/ProyectosRentabilidad.vue'),
    meta: {
      app: 'proyectos',
      title: 'Proyectos y rentabilidad',
      ownPhoneHeader: true,
    },
  },
  {
    path: '/proyectos/:name',
    name: 'Proyecto',
    component: () => import('@/pages/Proyecto.vue'),
    props: true,
    // The record's AppBar: up to the list, its name, the edit pencil.
    meta: {
      app: 'proyectos',
      title: 'Proyectos',
      stableKey: true,
      ownPhoneHeader: true,
    },
  },
  {
    path: '/cobranza',
    name: 'Cobranza',
    component: () => import('@/pages/Cobranza.vue'),
    // On a phone Cobranza brings its own app bar (list · search · select), like the Agenda.
    meta: {
      app: 'cobranza',
      title: 'Cobranza',
      stableKey: true,
      ownPhoneHeader: true,
    },
  },
  {
    path: '/cobranza/cliente/:customer',
    name: 'CobranzaCliente',
    component: () => import('@/pages/CobranzaCliente.vue'),
    props: true,
    // Its phone app bar: back to the same row of the list · customer · next customer.
    meta: {
      app: 'cobranza',
      title: 'Cobranza',
      listParent: 'Cobranza',
      ownPhoneHeader: true,
      ownBottomBar: true,
    },
  },
  {
    path: '/compras',
    name: 'Compras',
    component: () => import('@/pages/Compras.vue'),
    // Its phone app bar: the list as its title, search, select; totals in sight.
    meta: {
      app: 'compras',
      title: 'Compras',
      stableKey: true,
      ownPhoneHeader: true,
    },
  },
  {
    path: '/compras/nueva',
    name: 'CompraNueva',
    component: () => import('@/pages/CompraOrden.vue'),
    // The order owns its bars, new or saved: the AppBar with the way back, and
    // at the bottom «Guardar compra», where the nav would be under it.
    meta: {
      app: 'compras',
      title: 'Compras',
      ownPhoneHeader: true,
      ownBottomBar: true,
    },
  },
  {
    // Surtido: supplier price list → budgeted buy plan → supplier reply
    // (doco.workspaces.sourcing). Query `?pedido=` reopens a Pedido Catalogo;
    // `?plan=` opens the assistant's buy plan whole (CompraPlan, no route of
    // its own: a route record grows the entry chunk).
    path: '/compras/surtido',
    name: 'CompraSurtido',
    component: () => import('@/pages/CompraSurtido.vue'),
    meta: { app: 'compras', title: 'Compras', ownPhoneHeader: true },
  },
  {
    // The price-list workbench: one supplier list, its lines by section with
    // tiers, changes, other suppliers and stock, and the order built in place
    // (doco.workspaces.lista_precios). Lazy: its sheets load on first open.
    path: '/compras/lista/:name',
    name: 'CompraLista',
    component: () => import('@/pages/CompraLista.vue'),
    props: true,
    meta: { app: 'compras', title: 'Compras', ownPhoneHeader: true },
  },
  {
    // Niveles de surtido: pieces per model over every style and colour, with
    // the dark / bright mix (doco.workspaces.sourcing.levels).
    path: '/compras/niveles',
    name: 'CompraNiveles',
    component: () => import('@/pages/CompraNiveles.vue'),
    meta: { app: 'compras', title: 'Compras', ownPhoneHeader: true },
  },
  {
    // Compras › En línea: what Mercado Pago and Mercado Libre bring in, registered
    // with the assistant's own cards (doco.workspaces.compras_en_linea).
    path: '/compras/en-linea',
    name: 'CompraEnLinea',
    component: () => import('@/pages/CompraEnLinea.vue'),
    meta: { app: 'compras', title: 'Compras', ownPhoneHeader: true },
  },
  {
    path: '/compras/en-linea/:name',
    name: 'CompraEnLineaDetalle',
    component: () => import('@/pages/CompraEnLineaDetalle.vue'),
    meta: { app: 'compras', title: 'Compras', ownPhoneHeader: true },
  },
  {
    // Compras › Hoy: the owner's buying board (doco.workspaces.compras_hoy).
    path: '/compras/hoy',
    name: 'CompraHoy',
    component: () => import('@/pages/CompraHoy.vue'),
    meta: { app: 'compras', title: 'Compras', ownPhoneHeader: true },
  },
  {
    // Compras › Comparar cotizaciones y cotejo 3 vías (doco.workspaces.compras_comparar).
    path: '/compras/comparar',
    name: 'ComprasComparar',
    component: () => import('@/pages/ComprasComparar.vue'),
    meta: { app: 'compras', title: 'Compras', ownPhoneHeader: true },
  },
  {
    // Compras › Proveedores: each supplier's conversation, closed to whoever the
    // owner has not let in (doco.proveedores). ≥1024 the list stays beside it.
    path: '/compras/proveedores',
    name: 'ComprasProveedores',
    component: proveedores,
    meta: { ...PROVEEDORES, title: 'Compras' },
  },
  {
    // On a phone the conversation has the whole screen: its field is the bar.
    path: '/compras/proveedores/:name',
    name: 'ComprasProveedor',
    component: proveedores,
    meta: { ...PROVEEDORES, title: 'Compras', ownBottomBar: true },
  },
  {
    path: '/compras/encargo/:name',
    name: 'CompraEncargo',
    component: () => import('@/pages/CompraEncargo.vue'),
    meta: {
      ownGate: true,
      app: 'compras',
      title: 'Compras',
      ownPhoneHeader: true,
      ownBottomBar: true,
    },
  },
  {
    path: '/compras/orden/:name',
    name: 'CompraOrden',
    component: () => import('@/pages/CompraOrden.vue'),
    props: true,
    meta: { app: 'compras', title: 'Compras', ownPhoneHeader: true },
  },
  {
    // Compras › Facturas opens a supplier bill inside Compras: the same page as
    // Gastos' bill, and back returns to Facturas at its scroll.
    path: '/compras/factura/:name',
    name: 'CompraFactura',
    component: () => import('@/pages/GastoFactura.vue'),
    props: true,
    meta: {
      app: 'compras',
      title: 'Compras',
      listParent: 'Compras',
      ownPhoneHeader: true,
    },
  },
  {
    path: '/compras/recepcion/:name',
    name: 'CompraRecepcion',
    component: () => import('@/pages/CompraRecepcion.vue'),
    props: true,
    meta: { app: 'compras', title: 'Compras', ownPhoneHeader: true },
  },
  {
    path: '/compras/solicitud/:name',
    name: 'CompraSolicitud',
    component: () => import('@/pages/CompraSolicitud.vue'),
    props: true,
    meta: { app: 'compras', title: 'Compras', ownPhoneHeader: true },
  },
  {
    // Descuentos de proveedor: the buying Pricing Rules ERPNext applies on
    // every purchase save (doco.workspaces.descuentos).
    path: '/compras/descuentos',
    name: 'CompraDescuentos',
    component: reglas,
    meta: { title: 'Compras', ...reglasMeta('descuentos') },
  },
  {
    // One discount; `nuevo` starts one (`?supplier=` from a purchase).
    path: '/compras/descuento/:name',
    name: 'CompraDescuento',
    component: reglas,
    // The editor's save bar takes the phone nav's place.
    meta: { title: 'Compras', ...reglasMeta('descuentos'), ownBottomBar: true },
  },
  {
    // Compras «Reglas de envío»: buying Shipping Rules a purchase picks in
    // «Más datos» (doco.workspaces.envios). List and rule share CompraReglas:
    // ≥1024 side by side as one instance, below one page each.
    path: '/compras/envios',
    name: 'CompraEnvios',
    component: reglas,
    meta: { title: 'Compras', ...reglasMeta('envios') },
  },
  {
    // One shipping rule; `nuevo` starts one.
    path: '/compras/envio/:name',
    name: 'CompraEnvio',
    component: reglas,
    meta: { title: 'Compras', ...reglasMeta('envios'), ownBottomBar: true },
  },
  {
    // «Capturar documento» review (books capture pipeline → a draft record).
    // It lives under the module it drafts into, so a reload gets that
    // module's shell (crm/www/crm.py classifies the path server-side).
    path: '/compras/captura/:name',
    name: 'CompraCaptura',
    component: () => import('@/pages/CapturaRevision.vue'),
    props: true,
    meta: { app: 'compras', title: 'Compras', listParent: 'Compras' },
  },
  {
    path: '/gastos/captura/:name',
    name: 'GastoCaptura',
    component: () => import('@/pages/CapturaRevision.vue'),
    props: true,
    meta: { app: 'gastos', title: 'Gastos', listParent: 'Gastos' },
  },
  {
    path: '/gastos',
    name: 'Gastos',
    component: () => import('@/pages/Gastos.vue'),
    // Its phone app bar: the list as its title, search, select; totals in sight.
    meta: {
      app: 'gastos',
      title: 'Gastos',
      stableKey: true,
      ownPhoneHeader: true,
    },
  },
  {
    // Gastos › Presupuesto: the month's plan per concept against what it used
    // (doco.workspaces.presupuesto). Its own bar with the way back to Gastos.
    path: '/gastos/presupuesto',
    name: 'Presupuesto',
    component: () => import('@/pages/Presupuesto.vue'),
    meta: { app: 'gastos', title: 'Gastos', ownPhoneHeader: true },
  },
  {
    // Gastos › Suscripciones: the payments that repeat, each charge booked once
    // and tied to its bank line and its CFDI (doco.workspaces.suscripciones).
    path: '/gastos/suscripciones',
    name: 'Suscripciones',
    component: () => import('@/pages/Suscripciones.vue'),
    meta: { app: 'gastos', title: 'Gastos', ownPhoneHeader: true },
  },
  {
    path: '/gastos/factura/:name',
    name: 'GastoFactura',
    component: () => import('@/pages/GastoFactura.vue'),
    props: true,
    // The bill draws its own record bar: the supplier, the island, the bolt.
    meta: { app: 'gastos', title: 'Gastos', ownPhoneHeader: true },
  },
  {
    path: '/gastos/gasto/:name',
    name: 'GastoEmpleado',
    component: () => import('@/pages/GastoEmpleado.vue'),
    props: true,
    // The expense owns its bar (AppBar with the way back), like the bill.
    meta: { app: 'gastos', title: 'Gastos', ownPhoneHeader: true },
  },
  {
    path: '/productos',
    name: 'Productos',
    component: () => import('@/pages/Productos.vue'),
    // Deep links with `?ver=<item>` (legacy Mercado/POS price-fix shape) open
    // the product directly in-SPA so `window.opener` stays intact for hand-off.
    beforeEnter: (to) => {
      const item = typeof to.query.ver === 'string' ? to.query.ver.trim() : ''
      if (!item) return true
      const query = { ...to.query }
      delete query.ver
      return { name: 'Producto', params: { item }, query }
    },
    meta: { app: 'productos', title: 'Productos', stableKey: true },
  },
  {
    // The kardex lived here until Inventario (Shell D4.1 → D4.3); old links
    // (assistant answers, bookmarks) keep their filters.
    path: '/productos/movimientos',
    redirect: (to) => ({ name: 'InventarioMovimientos', query: to.query }),
  },
  {
    // «Nuevo producto». Listed before `:item`, which would also match «nuevo».
    path: '/productos/nuevo',
    name: 'ProductoNuevo',
    component: () => import('@/pages/ProductoNuevo.vue'),
    meta: { app: 'productos', title: 'Productos', listParent: 'Productos' },
  },
  {
    // «Importar productos» from the owner's sheet (doco's importer). Before `:item`.
    path: '/productos/importar',
    name: 'ImportarProductos',
    component: () => import('@/pages/Importar.vue'),
    props: { que: 'productos' },
    meta: {
      app: 'productos',
      title: 'Importar productos',
      listParent: 'Productos',
      ownPhoneHeader: true,
    },
  },
  {
    // Etiquetas (Shell-S13): print, jobs and templates. Before `:item`.
    path: '/productos/etiquetas',
    name: 'Etiquetas',
    component: () => import('@/pages/Etiquetas.vue'),
    meta: {
      app: 'productos',
      title: 'Etiquetas',
      listParent: 'Productos',
      ownPhoneHeader: true,
    },
  },
  {
    // Precios: what each product should cost, in batches to accept or ask for;
    // alone or from a purchase, a request or a movement (`desde`), or some
    // products (`codigos`). A link to one of the table's views goes to the
    // table. On a phone the card takes the screen. Before `:item`.
    path: '/productos/precios',
    name: 'Precios',
    component: () => import('@/pages/PreciosTandas.vue'),
    beforeEnter: (to) =>
      to.query.vista ? { name: 'PreciosTabla', query: to.query } : true,
    meta: {
      app: 'productos',
      title: 'Precios',
      listParent: 'Productos',
      ownPhoneHeader: true,
      ownBottomBar: true,
    },
  },
  {
    // The same prices as a table: its views, filters, rules, quotes, history
    // and spreadsheet.
    path: '/productos/precios/tabla',
    name: 'PreciosTabla',
    component: () => import('@/pages/Precios.vue'),
    meta: {
      app: 'productos',
      title: 'Precios',
      listParent: 'Productos',
      ownPhoneHeader: true,
    },
  },
  {
    // «Mover lo parado»: the stock that stopped selling, one play at a time
    // (doco.parados). Before `:item`.
    path: '/productos/parado',
    name: 'Parado',
    component: () => import('@/pages/Parado.vue'),
    meta: {
      app: 'productos',
      title: 'Mover lo parado',
      listParent: 'Productos',
      ownPhoneHeader: true,
    },
  },
  {
    path: '/productos/etiquetas/trabajo/:name',
    name: 'EtiquetasTrabajo',
    component: () => import('@/pages/EtiquetasTrabajo.vue'),
    props: true,
    meta: {
      app: 'productos',
      title: 'Etiquetas',
      listParent: 'Productos',
      ownPhoneHeader: true,
    },
  },
  {
    // «Palabras que significan lo mismo»: the shop's word list every product
    // search reads (doco.workspaces.palabras). Its door is in «Ajustes del
    // negocio» › Inventario. Before `:item`.
    path: '/productos/palabras',
    name: 'PalabrasTienda',
    component: () => import('@/pages/PalabrasTienda.vue'),
    meta: {
      app: 'productos',
      title: 'Palabras',
      listParent: 'Productos',
      ownPhoneHeader: true,
    },
  },
  {
    // «Claves SAT»: the SAT key of each product group (the fiscal app's
    // fiscal.claves_sat). Before `:item`.
    path: '/productos/claves-sat',
    name: 'ClavesSat',
    component: () => import('@/pages/ClavesSat.vue'),
    meta: {
      app: 'productos',
      title: 'Claves SAT',
      listParent: 'Productos',
      ownPhoneHeader: true,
    },
  },
  {
    // «Altas por revisar» and «Registrar algo nuevo» (doco.workspaces.altas). Before `:item`.
    path: '/productos/altas',
    name: 'ProductosAltas',
    component: () => import('@/pages/ProductosAltas.vue'),
    meta: {
      app: 'productos',
      title: 'Altas',
      listParent: 'Productos',
      ownPhoneHeader: true,
    },
  },
  {
    path: '/productos/altas/nueva',
    name: 'AltaNueva',
    component: () => import('@/pages/AltaNueva.vue'),
    meta: {
      app: 'productos',
      title: 'Altas',
      listParent: 'Productos',
      ownPhoneHeader: true,
    },
  },
  {
    path: '/productos/altas/:name',
    name: 'Alta',
    component: () => import('@/pages/Alta.vue'),
    props: true,
    meta: {
      app: 'productos',
      title: 'Altas',
      listParent: 'Productos',
      ownPhoneHeader: true,
    },
  },
  {
    path: '/productos/:item',
    name: 'Producto',
    component: () => import('@/pages/Producto.vue'),
    props: true,
    // Phone: Etiqueta · Conteo · Precios take the nav's place (Shell D4e).
    meta: {
      app: 'productos',
      title: 'Productos',
      ownPhoneHeader: true,
      ownBottomBar: true,
    },
  },
  // «Ficha completa» of a hard record (Shell SPEC DD13, SHELL-D6).
  {
    path: '/productos/:item/ajustes',
    name: 'ProductoAjustes',
    component: () => import('@/pages/Ajustes.vue'),
    props: (route) => ({
      doctype: 'Item',
      name: route.params.item,
      back: { name: 'Producto', params: { item: route.params.item } },
    }),
    meta: {
      app: 'productos',
      title: 'Productos',
      listParent: 'Productos',
      ownPhoneHeader: true,
      ownBottomBar: true,
    },
  },
  {
    path: '/ajustes/:slug/:name',
    name: 'Ajustes',
    component: () => import('@/pages/Ajustes.vue'),
    props: (route) => ({ slug: route.params.slug, name: route.params.name }),
    meta: {
      title: 'Ficha completa',
      ownPhoneHeader: true,
      ownBottomBar: true,
    },
  },
  {
    path: '/resultados',
    name: 'Resultados',
    component: () => import('@/pages/Resultados.vue'),
    // the page's own bar: its title opens the views
    meta: {
      app: 'resultados',
      title: 'Resultados',
      stableKey: true,
      ownPhoneHeader: true,
    },
  },
  {
    path: '/resultados/documentos',
    name: 'ResultadosDocumentos',
    component: () => import('@/pages/ResultadosDocumentos.vue'),
    meta: { app: 'resultados', title: 'Resultados', listParent: 'Resultados' },
  },
  {
    path: '/resultados/documento/:doctype/:name',
    name: 'ResultadosDocumento',
    component: () => import('@/pages/ResultadosDocumento.vue'),
    props: true,
    meta: {
      app: 'resultados',
      title: 'Resultados',
      listParent: 'ResultadosDocumentos',
      ownPhoneHeader: true,
    },
  },
  // Bancos y catálogo de cuentas (Shell SPEC §6 DD19, contracts 0.13.0
  // module «bancos»). Cards and the
  // account share Bancos.vue (≥1024 side by side, stableKey keeps one
  // instance); the tree and an account's Mayor share CatalogoCuentas.vue.
  {
    path: '/bancos',
    name: 'Bancos',
    component: () => import('@/pages/Bancos.vue'),
    meta: {
      app: 'bancos',
      title: 'Bancos',
      ownPhoneHeader: true,
      stableKey: true,
    },
  },
  {
    path: '/bancos/cuenta/:cuenta',
    name: 'BancoCuenta',
    component: () => import('@/pages/Bancos.vue'),
    meta: {
      app: 'bancos',
      title: 'Bancos',
      ownPhoneHeader: true,
      stableKey: true,
    },
  },
  {
    // One bank login (Bancos conectados, syncfy_connector): beside the cards on desktop.
    path: '/bancos/conexion/:conexion',
    name: 'BancoConexion',
    component: () => import('@/pages/Bancos.vue'),
    meta: {
      app: 'bancos',
      title: 'Bancos',
      ownPhoneHeader: true,
      stableKey: true,
    },
  },
  {
    // Avisos del banco: phones and alert mails that feed the accounts (emc).
    path: '/bancos/avisos',
    name: 'BancoAvisos',
    component: () => import('@/pages/Bancos.vue'),
    meta: {
      app: 'bancos',
      title: 'Bancos',
      ownPhoneHeader: true,
      stableKey: true,
    },
  },
  {
    path: '/bancos/catalogo',
    name: 'CatalogoCuentas',
    component: () => import('@/pages/CatalogoCuentas.vue'),
    meta: {
      app: 'bancos',
      title: 'Catálogo de cuentas',
      ownPhoneHeader: true,
      stableKey: true,
    },
  },
  {
    path: '/bancos/catalogo/:cuenta',
    name: 'CatalogoCuenta',
    component: () => import('@/pages/CatalogoCuentas.vue'),
    meta: {
      app: 'bancos',
      title: 'Catálogo de cuentas',
      ownPhoneHeader: true,
      stableKey: true,
    },
  },
  {
    // Tu dinero (crm docs/DINERO_EN_ORDEN.md §3b-§3c): Deudas y plan de pago, ¿A
    // dónde va el dinero?, Colchón, Por explicar, Transferencias (§3e) and Pronóstico, one record
    // (pages/TuDinero.vue picks the page) so the router in the entry chunk carries one route.
    path: '/bancos/:dinero(deudas|a-donde-va|colchon|por-explicar|transferencias|pronostico)',
    name: 'TuDinero',
    component: () => import('@/pages/TuDinero.vue'),
    meta: { app: 'bancos', title: 'Tu dinero', ownPhoneHeader: true },
  },
  {
    path: '/bancos/consolidacion',
    name: 'BancosConsolidacion',
    component: () => import('@/pages/Consolidacion.vue'),
    meta: {
      app: 'bancos',
      title: 'Consolidación financiera',
      ownPhoneHeader: true,
    },
  },
  {
    path: '/bancos/presupuestos',
    name: 'BancosPresupuestos',
    component: () => import('@/pages/Presupuestos.vue'),
    meta: {
      app: 'bancos',
      title: 'Presupuesto anual',
      ownPhoneHeader: true,
    },
  },
  {
    path: '/bancos/balanza',
    name: 'Balanza',
    component: () => import('@/pages/Balanza.vue'),
    meta: {
      app: 'bancos',
      title: 'Balanza de comprobación',
      ownPhoneHeader: true,
    },
  },
  {
    path: '/bancos/fiscal-mx',
    name: 'BancosFiscalMx',
    // The Mexican tax work is Contador's; without that app there is none. Its
    // panel says what is due and what blocks the month.
    beforeEnter: async (to, from) => {
      await loadCapabilities()
      return hasApp(FISCAL_MX_APP)
        ? toDesk('/contador', !from.matched.length)
        : { name: 'Bancos', replace: true }
    },
    component: { render: () => null },
    meta: { app: 'bancos', title: 'Contador' },
  },
  {
    path: '/cartera',
    name: 'CarteraDespacho',
    component: () => import('@/pages/Cartera.vue'),
    meta: {
      app: 'bancos',
      title: 'Cartera de empresas',
      ownPhoneHeader: true,
    },
  },
  {
    path: '/bancos/activos',
    name: 'BancosActivos',
    component: () => import('@/pages/ActivosFijos.vue'),
    meta: {
      app: 'bancos',
      title: 'Activos fijos',
      ownPhoneHeader: true,
      stableKey: true,
    },
  },
  {
    path: '/bancos/monedas',
    name: 'BancosMonedas',
    component: () => import('@/pages/Monedas.vue'),
    meta: {
      app: 'bancos',
      title: 'Monedas y tipo de cambio',
      ownPhoneHeader: true,
      stableKey: true,
    },
  },
  {
    path: '/bancos/polizas',
    name: 'Polizas',
    component: () => import('@/pages/PolizasCierre.vue'),
    meta: {
      app: 'bancos',
      title: 'Pólizas contables',
      ownPhoneHeader: true,
      stableKey: true,
    },
  },
  {
    path: '/bancos/cierre',
    name: 'CierrePeriodo',
    component: () => import('@/pages/PolizasCierre.vue'),
    meta: {
      app: 'bancos',
      title: 'Cierre contable',
      ownPhoneHeader: true,
      stableKey: true,
    },
  },
  {
    path: '/bancos/estados',
    name: 'EstadosFinancieros',
    component: () => import('@/pages/EstadosFinancieros.vue'),
    meta: {
      app: 'bancos',
      title: 'Estados financieros',
      ownPhoneHeader: true,
    },
  },
  {
    path: '/bancos/auxiliar',
    name: 'AuxiliarContable',
    component: () => import('@/pages/AuxiliarContable.vue'),
    meta: {
      app: 'bancos',
      title: 'Auxiliar contable',
      ownPhoneHeader: true,
    },
  },
  {
    path: '/bancos/flujo-13-semanas',
    name: 'Flujo13Semanas',
    redirect: (to) => ({
      name: 'TuDinero',
      params: { dinero: 'pronostico' },
      query: { ...to.query, dias: '90' },
    }),
  },
  // Servidor GSM (contracts 0.20.0 module «gsm»): the GSM server's catalog;
  // dhru_connector's muelle_shell_modules hook enables it where the server runs.
  {
    path: '/gsm',
    name: 'GsmCatalogo',
    component: () => import('@/pages/GsmCatalogo.vue'),
    meta: { app: 'gsm', title: 'Servidor GSM', ownPhoneHeader: true },
  },
  // …and where its website's «Novedades» come from (dhru_connector feeds_admin)
  {
    path: '/gsm/fuentes',
    name: 'GsmFuentes',
    component: () => import('@/pages/GsmFuentes.vue'),
    meta: { app: 'gsm', title: 'Servidor GSM', ownPhoneHeader: true },
  },
  // Efectivo (Shell-S14, contracts 0.16.0 module «efectivo»): POS Awesome's
  // cash custody in the shell; posawesome's muelle_shell_modules hook enables it.
  {
    path: '/efectivo',
    name: 'Efectivo',
    component: () => import('@/pages/Efectivo.vue'),
    meta: { app: 'efectivo', title: 'Efectivo', ownPhoneHeader: true },
  },
  {
    path: '/efectivo/cajas',
    name: 'EfectivoCajas',
    component: () => import('@/pages/EfectivoCajas.vue'),
    meta: {
      app: 'efectivo',
      title: 'Cajas',
      ownPhoneHeader: true,
      listParent: 'Efectivo',
    },
  },
  {
    path: '/efectivo/caja/:name',
    name: 'EfectivoCaja',
    component: () => import('@/pages/EfectivoCaja.vue'),
    props: true,
    meta: {
      app: 'efectivo',
      title: 'Cajas',
      ownPhoneHeader: true,
      listParent: 'EfectivoCajas',
    },
  },
  {
    path: '/efectivo/bolsa/:name',
    name: 'EfectivoBolsa',
    component: () => import('@/pages/EfectivoBolsa.vue'),
    props: true,
    meta: {
      app: 'efectivo',
      title: 'Efectivo',
      ownPhoneHeader: true,
      listParent: 'Efectivo',
    },
  },
  {
    path: '/garantias',
    name: 'Garantias',
    component: () => import('@/pages/Garantias.vue'),
    // Its phone app bar: the list as its title, search, select; SLA in sight.
    meta: {
      app: 'garantias',
      title: 'Garantías',
      stableKey: true,
      ownPhoneHeader: true,
    },
  },
  {
    path: '/garantias/:name',
    name: 'Garantia',
    component: () => import('@/pages/Garantia.vue'),
    props: true,
    meta: { app: 'garantias', title: 'Garantías', ownPhoneHeader: true },
  },
  {
    path: '/encuestas',
    name: 'Encuestas',
    component: () => import('@/pages/Encuestas.vue'),
    meta: { app: 'encuestas', title: 'Encuestas', stableKey: true },
  },
  {
    path: '/encuestas/:name',
    name: 'Encuesta',
    component: () => import('@/pages/Encuesta.vue'),
    props: true,
    meta: { app: 'encuestas', title: 'Encuestas', ownPhoneHeader: true },
  },
  {
    path: '/equipo',
    name: 'Equipo',
    component: () => import('@/pages/Equipo.vue'),
    meta: { app: 'equipo', title: 'Equipo', stableKey: true },
  },
  {
    path: '/equipo/persona/:employee',
    name: 'EquipoPersona',
    component: () => import('@/pages/EquipoPersona.vue'),
    props: true,
    meta: { app: 'equipo', title: 'Equipo', ownPhoneHeader: true },
  },
  {
    path: '/equipo/vacaciones',
    name: 'EquipoVacaciones',
    component: () => import('@/pages/EquipoVacaciones.vue'),
    meta: { app: 'equipo', title: 'Equipo', listParent: 'Equipo' },
  },
  {
    path: '/equipo/asistencia',
    name: 'EquipoAsistencia',
    component: () => import('@/pages/Asistencia.vue'),
    // What the team paid lives in Gastos › De empleados.
    beforeEnter: (to) =>
      to.query.vista !== 'gastos' || {
        path: '/gastos',
        query: { segment: 'empleados', chip: 'todos' },
        replace: true,
      },
    meta: {
      app: 'equipo',
      title: 'Asistencia',
      listParent: 'Equipo',
      ownPhoneHeader: true,
    },
  },
  {
    path: '/equipo/prenomina',
    name: 'EquipoPrenomina',
    component: () => import('@/pages/EquipoPrenomina.vue'),
    meta: {
      app: 'equipo',
      title: 'Equipo',
      listParent: 'Equipo',
      ownPhoneHeader: true,
    },
  },
  {
    // «¿Cómo pagas a tu equipo?»: doco.nomina's one-time pay setup. The back
    // arrow returns to Prenómina through `list` (Prenómina passes it).
    path: '/equipo/como-pago',
    name: 'EquipoComoPago',
    component: () => import('@/pages/EquipoComoPago.vue'),
    meta: { app: 'equipo', title: 'Equipo', listParent: 'Equipo' },
  },
  {
    path: '/equipo/bonos',
    name: 'EquipoBonos',
    component: () => import('@/pages/EquipoBonos.vue'),
    meta: { app: 'equipo', title: 'Equipo', listParent: 'Equipo' },
  },
  {
    // Equipo › Carga (S47): what each person contributed and what was on them.
    path: '/equipo/carga',
    name: 'EquipoCarga',
    component: () => import('@/pages/EquipoCarga.vue'),
    meta: { app: 'equipo', title: 'Equipo', listParent: 'Equipo' },
  },
  {
    // Equipo › Metas: each person's goals and score (doco.metas).
    path: '/equipo/metas',
    name: 'EquipoMetas',
    component: () => import('@/pages/EquipoMetas.vue'),
    meta: { app: 'equipo', title: 'Equipo', listParent: 'Equipo' },
  },
  {
    // Equipo › Organigrama: who reports to whom and what each person can do
    // (doco.erp_experience.organigrama).
    path: '/equipo/organigrama',
    name: 'EquipoOrganigrama',
    component: () => import('@/pages/EquipoOrganigrama.vue'),
    meta: { app: 'equipo', title: 'Equipo', listParent: 'Equipo' },
  },
  {
    path: '/equipo/bonos/reglas',
    name: 'EquipoBonosReglas',
    component: () => import('@/pages/EquipoBonosReglas.vue'),
    // The back arrow returns to Bonos through `list` (EquipoBonos passes it).
    meta: { app: 'equipo', title: 'Equipo', listParent: 'Equipo' },
  },
  {
    // Mi cuenta: the plan over doco's Mi plan relays. ?tab= opens a section,
    // ?activar=1 (Hoy's trial card) the activation sheet.
    path: '/cuenta',
    name: 'Cuenta',
    component: () => import('@/pages/Cuenta.vue'),
    meta: { app: 'cuenta', title: 'My account', stableKey: true },
  },
  {
    // Mi perfil: everyone's own name, photo, password and preferences.
    path: '/perfil',
    name: 'Perfil',
    component: () => import('@/pages/Perfil.vue'),
    meta: { app: 'perfil', title: 'My profile' },
  },
  {
    // «Recibido»: what «Compartir › Muelle» brought in from another app, and
    // where it goes (public/recibido-sw.js). Everyone's own, on this device.
    path: '/recibido',
    name: 'Recibido',
    component: () => import('@/pages/Recibido.vue'),
    meta: { app: 'recibido', title: 'Received' },
  },
  {
    // «Cómo me avisan» (doco entrega): this phone (install, notifications, a
    // test) and where a notice goes when it waits unread. Everyone's own.
    path: '/perfil/avisos',
    name: 'ComoMeAvisan',
    component: () => import('@/pages/ComoMeAvisan.vue'),
    meta: {
      app: 'perfil',
      title: 'How I get notified',
      ownPhoneHeader: true,
      listParent: 'Perfil',
    },
  },
  {
    path: '/manual',
    name: 'Manual',
    component: () => import('@/pages/Manual.vue'),
    meta: { app: 'manual', title: 'Manual de la tienda', stableKey: true },
  },
  {
    // One editor instance for a new article and its later edits: the first save
    // moves the URL to /editar without rebuilding the page.
    path: '/manual/nuevo',
    name: 'ManualNuevo',
    component: () => import('@/pages/ManualEditor.vue'),
    meta: { app: 'manual', title: 'Manual de la tienda', listParent: 'Manual' },
  },
  {
    path: '/manual/:name/editar',
    name: 'ManualEditar',
    component: () => import('@/pages/ManualEditor.vue'),
    props: true,
    meta: { app: 'manual', title: 'Manual de la tienda', listParent: 'Manual' },
  },
  {
    path: '/manual/:name',
    name: 'ManualArticulo',
    component: () => import('@/pages/ManualArticulo.vue'),
    props: true,
    meta: { app: 'manual', title: 'Manual de la tienda', listParent: 'Manual' },
  },
  // Documentos and Inventario (Shell Wave D, SPEC §6 DD2): hub, a profile's
  // list and record, /nuevo, and the generic floor for any readable doctype.
  // Each page owns its phone bar (the record's back keeps the list's filters).
  // List and record share DocumentosSplit: ≥1024 they sit side by side and
  // keep one instance (splitKey), below they are one page each.
  {
    // «Importar» any other kind of record the person may import (doco's
    // generic import), the same page as products' and customers'.
    path: '/importar',
    name: 'Importar',
    component: () => import('@/pages/Importar.vue'),
    props: { que: 'datos' },
    meta: { app: 'documentos', title: 'Importar', ownPhoneHeader: true },
  },
  {
    path: '/documentos',
    name: 'Documentos',
    component: () => import('@/pages/DocumentosHub.vue'),
    meta: { app: 'documentos', title: 'Documentos', ownPhoneHeader: true },
  },
  ...documentosRoutes('/documentos/tipo/:doctype', 'Tipo', 'documentos'),
  ...documentosRoutes('/documentos/:slug', 'Lista', 'documentos'),
  {
    path: '/inventario',
    name: 'Inventario',
    component: () => import('@/pages/DocumentosHub.vue'),
    meta: { app: 'inventario', title: 'Inventario', ownPhoneHeader: true },
  },
  {
    // Kardex (Shell D4.1, DD10): before /inventario/:slug so «movimientos»
    // is never read as a document list.
    path: '/inventario/movimientos',
    name: 'InventarioMovimientos',
    component: () => import('@/pages/InventarioMovimientos.vue'),
    meta: {
      app: 'inventario',
      title: 'Movimientos',
      listParent: 'Inventario',
      ownPhoneHeader: true,
    },
  },
  {
    // Conteos del día (scanner_kit plan_dia): before /inventario/:slug, as
    // «movimientos», so «conteos» is never read as a document list.
    path: '/inventario/conteos',
    name: 'InventarioConteos',
    component: () => import('@/pages/Conteos.vue'),
    meta: {
      app: 'inventario',
      title: 'Conteos del día',
      listParent: 'Inventario',
      ownPhoneHeader: true,
    },
  },
  {
    // «Piezas en el taller» (taller.api.wip): every unit in a workshop WIP
    // warehouse with its order, the orphans first. Before /inventario/:slug,
    // as «movimientos», so «taller» is never read as a document list.
    path: '/inventario/taller',
    name: 'PiezasTaller',
    component: () => import('@/pages/PiezasTaller.vue'),
    meta: {
      app: 'inventario',
      title: 'Piezas en el taller',
      listParent: 'Inventario',
      ownPhoneHeader: true,
    },
  },
  {
    // Envíos (envia_connector): what must go out today and each parcel. Before
    // /inventario/:slug, as «movimientos».
    path: '/inventario/envios',
    name: 'EnviosBandeja',
    component: () => import('@/pages/EnviosBandeja.vue'),
    meta: {
      app: 'inventario',
      title: 'Envíos',
      listParent: 'Inventario',
      ownPhoneHeader: true,
      stableKey: true,
    },
  },
  {
    path: '/inventario/envios/:name',
    name: 'EnvioPaquete',
    component: () => import('@/pages/EnvioPaquete.vue'),
    meta: {
      app: 'inventario',
      title: 'Envío',
      listParent: 'EnviosBandeja',
      ownPhoneHeader: true,
      stableKey: true,
    },
  },
  {
    path: '/inventario/valuacion',
    name: 'InventarioValuacion',
    component: () => import('@/pages/InventarioValuacion.vue'),
    meta: {
      app: 'inventario',
      title: 'Valuación de inventario',
      listParent: 'Inventario',
      ownPhoneHeader: true,
    },
  },
  {
    path: '/inventario/calidad',
    name: 'CalidadLotes',
    component: () => import('@/pages/CalidadLotes.vue'),
    meta: {
      app: 'inventario',
      title: 'Calidad y trazabilidad',
      listParent: 'Inventario',
      ownPhoneHeader: true,
    },
  },
  {
    path: '/manufactura/piso',
    name: 'ManufacturaPiso',
    component: () => import('@/pages/ManufacturaPiso.vue'),
    meta: {
      app: 'inventario',
      title: 'Piso de producción',
      ownPhoneHeader: true,
    },
  },
  ...documentosRoutes('/inventario/:slug', 'InventarioLista', 'inventario'),
  // Inmobiliaria (INMO-SH): the real-estate app's homes, queues, board and
  // records. The pages draw what inmobiliaria.api.shell answers.
  {
    path: '/inmobiliaria',
    name: 'Inmobiliaria',
    component: () => import('@/pages/Inmobiliaria.vue'),
    meta: { app: 'inmobiliaria', title: 'Inmobiliaria', ownPhoneHeader: true },
  },
  {
    path: '/inmobiliaria/disponibilidad',
    name: 'InmobiliariaDisponibilidad',
    component: () => import('@/pages/InmobiliariaDisponibilidad.vue'),
    meta: {
      app: 'inmobiliaria',
      title: 'Disponibilidad',
      listParent: 'Inmobiliaria',
      ownPhoneHeader: true,
    },
  },
  {
    path: '/inmobiliaria/cola/:cola',
    name: 'InmobiliariaCola',
    component: () => import('@/pages/InmobiliariaCola.vue'),
    props: true,
    meta: {
      app: 'inmobiliaria',
      title: 'Inmobiliaria',
      listParent: 'Inmobiliaria',
      ownPhoneHeader: true,
    },
  },
  {
    // Every record screen the app serves: the tipos of the server's TIPOS
    // (inmobiliaria/shell.py), the same keys as utils/inmobiliariaTipos.js.
    path: '/inmobiliaria/:tipo(unidad|apartado|venta|expediente|contrato|mantenimiento|aviso|liquidacion|comision|entrega|garantia|etapa|captacion|oferta|ajuste|solicitud|propiedad)/:name',
    name: 'InmobiliariaFicha',
    component: () => import('@/pages/InmobiliariaFicha.vue'),
    props: true,
    meta: {
      app: 'inmobiliaria',
      title: 'Inmobiliaria',
      listParent: 'Inmobiliaria',
      ownPhoneHeader: true,
    },
  },
  {
    path: '/archivos',
    name: 'Archivos',
    component: () => import('@/pages/Archivos.vue'),
    meta: { app: 'archivos', title: 'Archivos', stableKey: true },
  },
  {
    path: '/archivos/conectores',
    name: 'ArchivosConectores',
    component: () => import('@/pages/ArchivosConectores.vue'),
    meta: { app: 'archivos', title: 'Archivos', listParent: 'Archivos' },
  },
  {
    path: '/',
    name: 'Home',
  },
  {
    path: '/avisos',
    name: 'Avisos',
    component: () => import('@/pages/Avisos.vue'),
    // On a phone the page brings its AppBar (the scope as title, search, ⋮ menu).
    meta: {
      app: 'avisos',
      title: 'Avisos',
      stableKey: true,
      ownPhoneHeader: true,
    },
  },
  {
    // Más › Tableros (doco docs/TABLEROS.md): the person's saved boards, edited
    // by hand or by Muelle. Every desk user has them, so they light «Más» like
    // the other pages any worker opens from there, never a module they lack.
    path: '/tableros',
    name: 'Tableros',
    component: () => import('@/pages/Tableros.vue'),
    meta: { app: 'avisos', title: 'Tableros', ownPhoneHeader: true },
  },
  {
    path: '/tableros/:name',
    name: 'Tablero',
    component: () => import('@/pages/Tablero.vue'),
    meta: {
      app: 'avisos',
      title: 'Tablero',
      ownPhoneHeader: true,
      listParent: 'Tableros',
    },
  },
  {
    // Más › Hojas (doco docs/HOJAS.md): live spreadsheets the person and Muelle
    // edit together, on Univer. Every desk user has them, like Tableros.
    path: '/hojas',
    name: 'Hojas',
    component: () => import('@/pages/Hojas.vue'),
    meta: { app: 'avisos', title: 'Hojas', ownPhoneHeader: true },
  },
  {
    path: '/hojas/:name',
    name: 'Hoja',
    component: () => import('@/pages/Hoja.vue'),
    meta: {
      app: 'avisos',
      title: 'Hoja',
      ownPhoneHeader: true,
      listParent: 'Hojas',
    },
  },
  {
    // Salas (crm.salas): rooms on records. The list opens from Más and the
    // door beside the bell; a room from its record's island or a mention.
    // Lights «Más» like Tableros: every staff account may be in a room.
    path: '/salas',
    name: 'Salas',
    component: () => import('@/pages/Salas.vue'),
    meta: { app: 'avisos', title: 'Salas', ownPhoneHeader: true },
  },
  {
    // The owner's settings: on or off, which records, who joins, archive.
    path: '/salas/ajustes',
    name: 'SalasAjustes',
    component: () => import('@/pages/SalasAjustes.vue'),
    meta: {
      app: 'avisos',
      title: 'Salas',
      ownPhoneHeader: true,
      listParent: 'Salas',
    },
  },
  {
    // One room: the thread with its composer at the thumb, no bottom bar.
    path: '/salas/:name',
    name: 'Sala',
    component: () => import('@/pages/Sala.vue'),
    meta: {
      app: 'avisos',
      title: 'Sala',
      ownPhoneHeader: true,
      ownBottomBar: true,
      listParent: 'Salas',
    },
  },
  {
    // Más › Configuración › Disparadores (Shell Wave D, DD8): team recipes on
    // business events. Lights Avisos, where their avisos land.
    path: '/disparadores',
    name: 'Disparadores',
    component: () => import('@/pages/Disparadores.vue'),
    meta: { app: 'avisos', title: 'Disparadores', ownPhoneHeader: true },
  },
  // Shell D12: mail per record and its queue, print formats, the team's
  // native automations (assignment rules, repeats) and owner-only scripts.
  {
    path: '/correo',
    name: 'Correo',
    component: () => import('@/pages/Correo.vue'),
    meta: d12({ app: 'documentos', title: 'Correo', stableKey: true }),
  },
  {
    path: '/correo/:name',
    name: 'CorreoMensaje',
    component: () => import('@/pages/CorreoMensaje.vue'),
    props: true,
    meta: d12({ app: 'documentos', title: 'Correo' }),
  },
  {
    // «Ajustes del negocio»: every switch the owner may change (crm.business_settings).
    path: '/negocio',
    name: 'AjustesNegocio',
    component: () => import('@/pages/AjustesNegocio.vue'),
    // The owner's own page beside Mi cuenta; its bar carries the search.
    meta: {
      app: 'negocio',
      title: 'Ajustes del negocio',
      ownPhoneHeader: true,
    },
  },
  {
    path: '/configuracion',
    redirect: '/negocio',
  },
  {
    // Curated industry profiles: activate vertical doctypes in the shell without Desk.
    path: '/negocio/modulos',
    name: 'NegocioModulos',
    component: () => import('@/pages/PerfilesGiro.vue'),
    meta: {
      app: 'negocio',
      title: 'Módulos por giro',
      ownPhoneHeader: true,
      listParent: 'AjustesNegocio',
    },
  },
  {
    // «Avisos del equipo» (doco entrega): how a mention, a pendiente or an
    // approval reaches each person. Its door: a row in «Ajustes del negocio».
    // The page says who may change it (Entrega Settings' write).
    path: '/negocio/avisos',
    name: 'AvisosEquipo',
    component: () => import('@/pages/AvisosEquipo.vue'),
    meta: {
      app: 'negocio',
      title: 'Team notices',
      ownPhoneHeader: true,
      listParent: 'AjustesNegocio',
    },
  },
  {
    // «Lo que Muelle hace solo» (doco assistant/autonomia): each area's dial,
    // its caps and second key, the standing rules, Pausa and «Hecho solo».
    // Its door: a row in «Ajustes del negocio»; the round, the bot and a
    // receipt's «Hazlo siempre así» link here.
    path: '/negocio/autonomia',
    name: 'Autonomia',
    component: () => import('@/pages/Autonomia.vue'),
    meta: {
      app: 'negocio',
      title: 'Lo que Muelle hace solo',
      ownPhoneHeader: true,
      listParent: 'AjustesNegocio',
      stableKey: true,
    },
  },
  {
    path: '/negocio/campos',
    name: 'CamposPropios',
    component: () => import('@/pages/CamposPropios.vue'),
    meta: {
      app: 'negocio',
      title: 'Datos propios',
      ownPhoneHeader: true,
      listParent: 'AjustesNegocio',
    },
  },
  {
    path: '/negocio/integraciones',
    name: 'NegocioIntegraciones',
    component: () => import('@/pages/IntegracionesApi.vue'),
    meta: {
      app: 'avisos',
      title: 'Integraciones',
      ownPhoneHeader: true,
      listParent: 'AjustesNegocio',
    },
  },
  {
    // «App de tus clientes»: what each shop's customers see in their account
    // on the online store (doco.docoutils.storefront_customer_app_admin). Its
    // doors: a doco row in «Ajustes del negocio», Fidelidad, Tu tienda en línea.
    path: '/negocio/app-clientes',
    name: 'AppClientes',
    component: () => import('@/pages/AppClientes.vue'),
    // Read: Sales Manager and System Manager, as the cell; it draws its own bar.
    meta: {
      app: 'negocio',
      title: 'App de tus clientes',
      ownPhoneHeader: true,
      managerOnly: true,
    },
  },
  {
    // «Solicitudes de clientes»: returns, warranty, personal data, closed
    // accounts and money waiting for a person, from the customer app
    // (doco.docoutils.storefront_support_staff). Its doors: the door on
    // /negocio/app-clientes and the bell notices (?id= opens one), which land
    // here. Whoever has Ventas reads it there, as the Ventas section with its
    // badge (/ventas/solicitudes-clientes, below); the accounts staff without
    // Ventas keep this page.
    path: '/negocio/solicitudes-clientes',
    name: 'SolicitudesClientes',
    component: () => import('@/pages/SolicitudesClientes.vue'),
    beforeEnter: async (to) => {
      const boot = shellBoot.value || (await loadShell().catch(() => null))
      if (moduleEnabled(boot, 'ventas'))
        return {
          path: '/ventas/solicitudes-clientes',
          query: to.query,
          replace: true,
        }
    },
    // Each queue has its roles on the cell (sales, managers, accounts): no
    // manager-only gate here; the page shows what the person may read.
    meta: {
      app: 'negocio',
      title: 'Solicitudes de clientes',
      ownPhoneHeader: true,
    },
  },
  {
    path: '/negocio/terminales',
    name: 'NegocioTerminales',
    component: () => import('@/pages/TerminalesPago.vue'),
    meta: {
      app: 'negocio',
      title: 'Terminales de pago',
      ownPhoneHeader: true,
      listParent: 'AjustesNegocio',
    },
  },
  {
    path: '/negocio/cobros',
    name: 'NegocioCobros',
    component: () => import('@/pages/CobrosAjustes.vue'),
    meta: {
      app: 'negocio',
      title: 'Cobros',
      ownPhoneHeader: true,
      listParent: 'AjustesNegocio',
    },
  },
  {
    path: '/negocio/envios',
    name: 'NegocioEnvios',
    component: () => import('@/pages/EnviosAjustes.vue'),
    meta: {
      app: 'negocio',
      title: 'Envíos',
      ownPhoneHeader: true,
      listParent: 'AjustesNegocio',
    },
  },
  {
    path: '/impresion',
    name: 'Impresion',
    component: () => import('@/pages/Impresion.vue'),
    meta: d12({ app: 'documentos', title: 'Formatos de impresión' }),
  },
  {
    path: '/impresion/:formato',
    name: 'ImpresionFormato',
    component: () => import('@/pages/ImpresionFormato.vue'),
    meta: d12({ app: 'documentos', title: 'Formato de impresión' }),
  },
  {
    path: '/automatizaciones/asignacion',
    name: 'AutomatizacionesAsignacion',
    component: () => import('@/pages/AutomatizacionesAsignacion.vue'),
    meta: d12({
      app: 'avisos',
      title: 'Reglas de asignación',
      listParent: 'Disparadores',
    }),
  },
  {
    path: '/automatizaciones/repeticiones',
    name: 'AutomatizacionesRepeticiones',
    component: () => import('@/pages/AutomatizacionesRepeticiones.vue'),
    meta: d12({
      app: 'avisos',
      title: 'Repeticiones',
      listParent: 'Disparadores',
    }),
  },
  {
    path: '/automatizaciones/webhooks',
    name: 'AutomatizacionesWebhooks',
    component: () => import('@/pages/AutomatizacionesWebhooks.vue'),
    meta: d12({
      app: 'avisos',
      title: 'Webhooks',
      listParent: 'Disparadores',
    }),
  },
  {
    path: '/automatizaciones/aprobaciones',
    name: 'AutomatizacionesAprobaciones',
    component: () => import('@/pages/AutomatizacionesAprobaciones.vue'),
    meta: d12({
      app: 'avisos',
      title: 'Aprobaciones',
      listParent: 'Disparadores',
    }),
  },
  {
    // Ajustes › Cambios del sistema (doco cambios): every change to the
    // configuration with its diff, «Deshacer» and «Probar otra vez».
    path: '/ajustes/cambios',
    name: 'CambiosSistema',
    component: () => import('@/pages/CambiosSistema.vue'),
    meta: d12({ app: 'avisos', title: 'Cambios del sistema' }),
  },
  {
    path: '/scripts',
    name: 'Scripts',
    component: () => import('@/pages/Scripts.vue'),
    meta: { desktopOnly: true, title: 'Scripts' },
  },
  {
    // Más › Configuración › Herramientas del asistente (Shell Wave D, DD17):
    // the owner turns Pregúntale a Muelle's tools on/off, limits and roles.
    // app: Más › Configuración like Disparadores (lights «Más», not Ventas).
    path: '/asistente/herramientas',
    name: 'AsistenteHerramientas',
    component: () => import('@/pages/AsistenteHerramientas.vue'),
    meta: {
      app: 'avisos',
      title: 'Herramientas del asistente',
      ownPhoneHeader: true,
    },
  },
  {
    // Más › Tiendas (doco erp_experience/tiendas.py, S50): the business's
    // stores, who runs each and the store switches; the owner's page.
    path: '/tiendas',
    name: 'Tiendas',
    component: () => import('@/pages/Tiendas.vue'),
    meta: {
      app: 'avisos',
      title: 'Tiendas',
      ownPhoneHeader: true,
      // ?crear=1 opens a sheet and leaves the address: the same page stays.
      stableKey: true,
    },
  },
  {
    // Más › Configuración › Avisos del asistente (doco assistant/ronda): what
    // Muelle watches for each person and tells them each morning. The owner
    // and every person with the assistant see it; each sees their own part.
    path: '/asistente/avisos',
    name: 'AsistenteAvisos',
    component: () => import('@/pages/AsistenteAvisos.vue'),
    meta: {
      app: 'avisos',
      title: 'Avisos del asistente',
      ownPhoneHeader: true,
    },
  },
  {
    // Más › Configuración › Asistente para clientes (S46): the customer agent per
    // channel, its mode, tools and notices, and a test chat that sends nothing.
    path: '/asistente/clientes',
    name: 'AsistenteClientes',
    component: () => import('@/pages/AsistenteClientes.vue'),
    meta: {
      app: 'avisos',
      title: 'Asistente para clientes',
      ownPhoneHeader: true,
    },
  },
  {
    // The CRM notifications page merged into Avisos; old links keep working.
    path: '/notifications',
    name: 'Notifications',
    redirect: () => ({ path: '/avisos' }),
  },
  {
    // The door of «Tienes mensajes de clientes sin ver» (doco entrega.clientes):
    // Meta keeps the address of an approved template's button, so it names no
    // page. The inbox, or Avisos for whoever has no Ventas (a técnico asked
    // about an order).
    path: '/sin-ver',
    name: 'Sin ver',
    beforeEnter: async () => {
      const boot = shellBoot.value || (await loadShell().catch(() => null))
      return moduleEnabled(boot, 'ventas')
        ? { path: '/inbox', query: { sin_ver: '1' }, replace: true }
        : { path: '/avisos', replace: true }
    },
    component: { render: () => null },
    meta: { app: 'avisos', title: 'Avisos' },
  },
  {
    path: '/dashboard',
    name: 'Dashboard',
    component: () => import('@/pages/Dashboard.vue'),
    // Shell D3: desk-only; on a phone its numbers live in Resultados.
    meta: { desktopOnly: true, title: 'Dashboard' },
  },
  {
    path: '/prospectos',
    name: 'Prospectos',
    component: () => import('@/pages/Prospectos.vue'),
    meta: { navLabel: 'Prospectos', title: 'Prospectos' },
  },
  {
    // Shell D4: on a phone a prospect opens a contact-style record.
    path: '/prospectos/:leadId',
    name: 'Prospecto',
    component: () => import('@/pages/Prospecto.vue'),
    props: true,
    meta: { title: 'Prospectos', ownPhoneHeader: true },
  },
  {
    // Shell D3: the Consultas list is retired into Prospectos; an inquiry
    // link (?name=…, from Prospectos or Social) and «Nueva consulta»
    // (?capture=1, from Prospectos) still open it here.
    path: '/inquiries',
    name: 'Inquiries',
    beforeEnter: (to) =>
      to.query.name || to.query.capture
        ? true
        : { path: '/prospectos', query: { tipo: 'inquiry' }, replace: true },
    component: () => import('@/pages/Inquiries.vue'),
    // listParent: the phone bar's back arrow, to the list it came from (?list=).
    meta: {
      navLabel: 'Consultas',
      title: 'Consultas',
      listParent: 'Prospectos',
    },
  },
  {
    // Prospectos is the leads list (/leads redirects there); the upstream list
    // stays reachable at /leads/view/:viewType for the kanban/calendar view
    // system (a saved view, «Vista clásica»).
    path: '/leads/view/:viewType?',
    name: 'Leads',
    component: () => import('@/pages/Leads.vue'),
    meta: { title: 'Leads' },
  },
  {
    path: '/leads/:leadId',
    name: 'Lead',
    component: () =>
      isPhone() ? import('@/pages/MobileLead.vue') : import('@/pages/Lead.vue'),
    props: true,
    meta: { title: 'Lead' },
  },
  {
    // FCRM redesign owns /deals (DealsView.vue); upstream list stays reachable
    // at /deals/view/:viewType for the kanban/calendar view system.
    path: '/deals/view/:viewType?',
    name: 'Deals',
    component: () => import('@/pages/Deals.vue'),
    meta: { title: 'Deals' },
  },
  {
    path: '/deals/:dealId',
    name: 'Deal',
    component: () =>
      isPhone() ? import('@/pages/MobileDeal.vue') : import('@/pages/Deal.vue'),
    props: true,
    meta: { title: 'Deal' },
  },
  {
    alias: '/notes',
    path: '/notes/view/:viewType?',
    name: 'Notes',
    component: () => import('@/pages/Notes.vue'),
    meta: { title: 'Notes' },
  },
  {
    // Both CRM task lists merged into Pendientes; old links keep their scope.
    path: '/tasks/view/:viewType?',
    name: 'Tasks',
    redirect: legacyTasksRoute,
  },
  {
    alias: '/contacts',
    path: '/contacts/view/:viewType?',
    name: 'Contacts',
    redirect: (to) => legacyIdentityRoute(to, 'contact'),
  },
  {
    path: '/contacts/:contactId',
    name: 'Contact',
    redirect: (to) => legacyIdentityRoute(to, 'contact'),
  },
  {
    alias: '/organizations',
    path: '/organizations/view/:viewType?',
    name: 'Organizations',
    redirect: (to) => legacyIdentityRoute(to, 'organization'),
  },
  {
    path: '/organizations/:organizationId',
    name: 'Organization',
    redirect: (to) => legacyIdentityRoute(to, 'organization'),
  },
  {
    // FCRM redesign owns /call-logs (CallsView.vue); upstream list at /call-logs/view/.
    path: '/call-logs/view/:viewType?',
    name: 'Call Logs',
    component: () => import('@/pages/CallLogs.vue'),
    meta: { title: 'Calls' },
  },
  {
    // Retired CRM Calendar: Event notifications and bookmarks land in the Agenda.
    path: '/calendar',
    name: 'Calendar',
    redirect: (to) => ({
      path: '/agenda',
      query: {
        ...(typeof to.query.date === 'string' ? { date: to.query.date } : {}),
        ...(typeof to.query.eventId === 'string'
          ? { event: `Event:${to.query.eventId}`, view: 'day' }
          : {}),
      },
    }),
  },
  // Shell D3: data import and the welcome page are retired. Imports live in
  // Desk (the list views' «Importar» opens it there); /welcome opens Hoy.
  {
    path: '/data-import',
    name: 'DataImportList',
    beforeEnter: () => toDesk('/desk/data-import'),
    component: { render: () => null },
    meta: { title: 'Data Import' },
  },
  {
    path: '/data-import/doctype/:doctype',
    name: 'NewDataImport',
    beforeEnter: (to) =>
      toDesk(
        '/desk/data-import/new?reference_doctype=' +
          encodeURIComponent(to.params.doctype),
      ),
    component: { render: () => null },
    meta: { title: 'Data Import' },
  },
  {
    path: '/data-import/:importName',
    name: 'DataImport',
    beforeEnter: (to) =>
      toDesk('/desk/data-import/' + encodeURIComponent(to.params.importName)),
    component: { render: () => null },
    meta: { title: 'Data Import' },
  },
  { path: '/welcome', name: 'Welcome', redirect: '/hoy' },
  // ── FCRM redesign surfaces (handoff §4.1). Placeholder component until each
  //    phase ships its real page; meta drives the nav-rail label + back label.
  {
    path: '/inbox',
    name: 'Inbox',
    component: () => import('@/pages/Inbox.vue'),
    // stableKey: the page keys its own state off the query (workspace, deal,
    // conversation), so a query change must not remount it — a remount
    // re-ran the whole bootstrap on every thread click.
    meta: { navLabel: 'Inbox', title: 'Inbox', stableKey: true },
  },
  {
    // «Lista de leads» is retired into Prospectos: one leads list at every
    // width. Old links keep their search.
    path: '/leads',
    name: 'Leads List',
    redirect: (to) => ({
      name: 'Prospectos',
      query: typeof to.query?.q === 'string' ? { q: to.query.q } : {},
    }),
  },
  {
    path: '/deals',
    name: 'Deals List',
    component: () => import('@/pages/DealsView.vue'),
    meta: { navLabel: 'Deals', title: 'Deals' },
  },
  {
    // Ventas: the one deal record. /deal/:id and legacy /deals/:id land here.
    path: '/ventas/deal/:dealId',
    name: 'Deal 360',
    component: () => import('@/pages/Deal360.vue'),
    props: true,
    // stableKey: ?tab= changes must not remount the record (path still does).
    meta: {
      navLabel: 'Deals',
      title: 'Deal 360°',
      app: 'ventas',
      stableKey: true,
    },
  },
  {
    // Ventas › Fidelidad: promotions, coupons, points and groups, with the
    // quick sheets on top (doco.fidelidad.api).
    path: '/ventas/fidelidad',
    name: 'Fidelidad',
    component: () => import('@/pages/Fidelidad.vue'),
    meta: {
      navLabel: 'Loyalty',
      title: 'Fidelidad',
      app: 'ventas',
      ownPhoneHeader: true,
    },
  },
  {
    // Ventas › Temporadas: the shop's sales seasons (window, hashtags, picture
    // hints, on/off) and how many days ahead the composer suggests one
    // (doco_marketing.api.seasons decides who changes what).
    path: '/ventas/temporadas',
    name: 'Temporadas',
    component: () => import('@/pages/Temporadas.vue'),
    meta: {
      navLabel: 'Seasons',
      title: 'Temporadas',
      app: 'ventas',
      ownPhoneHeader: true,
    },
  },
  {
    // Ventas › Canales: the networks the shop connects itself (TikTok's
    // accounts, their sync and the site's switch; doco_marketing.api.tiktok
    // decides who changes what). stableKey: TikTok's answer (?tiktok=) and the
    // assistant's link (?conectar=) are cleaned off the URL without remounting
    // the page, which would lose what they said.
    path: '/ventas/canales',
    name: 'Canales',
    component: () => import('@/pages/Canales.vue'),
    meta: {
      navLabel: 'Channels',
      title: 'Canales',
      app: 'ventas',
      ownPhoneHeader: true,
      stableKey: true,
    },
  },
  {
    // Ventas › Solicitudes de clientes: the same page as a Ventas section
    // (navModel `solicitudes`), its count on the section and the rail's badge.
    path: '/ventas/solicitudes-clientes',
    name: 'VentasSolicitudesClientes',
    component: () => import('@/pages/SolicitudesClientes.vue'),
    meta: {
      navLabel: 'Customer requests',
      title: 'Solicitudes de clientes',
      app: 'ventas',
      ownPhoneHeader: true,
    },
  },
  {
    path: '/ventas/suscripciones',
    name: 'VentasSuscripciones',
    component: () => import('@/pages/SuscripcionesVentas.vue'),
    meta: {
      app: 'ventas',
      title: 'Suscripciones de clientes',
      ownPhoneHeader: true,
    },
  },
  {
    // Prices have one home, Productos › Precios; the discounts are a view of it.
    path: '/ventas/precios',
    redirect: (to) => ({
      name: 'PreciosTabla',
      query: { vista: 'reglas', ...to.query },
    }),
  },
  {
    // Every recent sale from its quote until it is collected.
    path: '/ventas/ciclo',
    name: 'VentasCiclo',
    component: () => import('@/pages/VentasCiclo.vue'),
    meta: {
      app: 'ventas',
      title: 'Ciclo de venta',
      ownPhoneHeader: true,
    },
  },
  {
    path: '/deal/:dealId',
    redirect: legacyDealRedirect,
  },
  {
    path: '/pipeline-analysis',
    name: 'Pipeline Analysis',
    component: () => import('@/pages/PipelineAnalysis.vue'),
    meta: { navLabel: 'Leads', title: 'Pipeline Analysis' },
  },
  {
    path: '/campaigns',
    name: 'Campaigns',
    component: () => import('@/pages/Campaigns.vue'),
    meta: { desktopOnly: true, navLabel: 'Campaigns', title: 'Campaigns' },
  },
  {
    path: '/campaigns/:campaignId',
    name: 'Campaign',
    component: () => import('@/pages/CampaignDetail.vue'),
    props: true,
    meta: { desktopOnly: true, navLabel: 'Campaigns', title: 'Campaign' },
  },
  {
    path: '/forms',
    name: 'Forms',
    component: () => import('@/pages/Forms.vue'),
    // Shell D3: the list stays on a phone (S4); the builder is desk-only.
    meta: {
      navLabel: 'Forms',
      title: 'Forms',
      managerOnly: true,
    },
  },
  {
    path: '/forms/:formId',
    name: 'Form',
    component: () => import('@/pages/FormBuilder.vue'),
    props: true,
    meta: {
      desktopOnly: true,
      navLabel: 'Forms',
      title: 'Form',
      managerOnly: true,
    },
  },
  {
    path: '/automations',
    name: 'Automations',
    component: () => import('@/pages/AutomationWorkspace.vue'),
    meta: {
      desktopOnly: true,
      navLabel: 'Automations',
      title: 'Sales automations',
    },
    // The row, Disparadores and a deal's link open the workspace itself, and its
    // «Volver» comes back to where the worker was. The page only says why it
    // can't open (not installed, still being set up, refused), from this same
    // read; a phone gets the desktop-only guard.
    beforeEnter: async (to, from) => {
      if (isPhone()) return true
      const first = !from.matched.length
      const { context } = await readWorkspace(
        to,
        first ? '/crm/ventas' : `/crm${from.fullPath}`,
      )
      return context?.available ? toDesk(context.workspace_url, first) : true
    },
  },
  {
    path: '/chatflows',
    name: 'Chatflows',
    component: () => import('@/pages/Chatflows.vue'),
    // The page's own name (Chatflows.vue), not «Flujos de chat».
    meta: {
      desktopOnly: true,
      navLabel: 'Campaigns',
      title: 'Flujos de bot',
    },
  },
  {
    path: '/tasks',
    name: 'Tasks List',
    redirect: legacyTasksRoute,
  },
  {
    path: '/call-logs',
    name: 'Calls List',
    component: () => import('@/pages/CallsView.vue'),
    meta: { navLabel: 'Calls', title: 'Calls' },
  },
  {
    path: '/reports',
    name: 'Reports',
    component: () => import('@/pages/Reports.vue'),
    meta: { navLabel: 'Reports', title: 'Reports' },
  },
  {
    path: '/workload',
    name: 'Workload',
    component: () => import('@/pages/WorkloadView.vue'),
    meta: { navLabel: 'Workload', title: 'Carga de trabajo' },
  },
  {
    path: '/score-rules',
    name: 'Score Rules',
    component: () => import('@/pages/ScoreRules.vue'),
    meta: { desktopOnly: true, navLabel: 'Score Rules', title: 'Score Rules' },
  },
  {
    path: '/webshop',
    name: 'Webshop',
    component: () => import('@/pages/Webshop.vue'),
    meta: { desktopOnly: true, navLabel: 'Webshop', title: 'Webshop' },
  },
  {
    path: '/whatsapp-queue',
    name: 'WhatsApp Queue',
    component: () => import('@/pages/WhatsAppQueue.vue'),
    meta: { navLabel: 'Messages to review', title: 'Messages to review' },
  },
  {
    // Redes is one page with five views: the address names the view and the page stays
    // mounted between them (splitKey), so its data and an open post are kept. ?post= opens
    // a post and is cleaned off. On a phone too: a post is reviewed from the shop floor.
    path: '/social/:vista(calendario|comentarios|biblioteca|resultados)?',
    name: 'Social',
    component: () => import('@/pages/SocialCalendar.vue'),
    meta: {
      navLabel: 'Social',
      title: 'Social',
      ownPhoneHeader: true,
      splitKey: () => 'redes',
    },
  },
  // The library and the mentions had pages of their own.
  {
    path: '/social/evergreen',
    redirect: { name: 'Social', params: { vista: 'biblioteca' } },
  },
  {
    path: '/social/mentions',
    redirect: { name: 'Social', params: { vista: 'comentarios' } },
  },
  // An old /onboarding link lands on Hoy.
  { path: '/onboarding', redirect: { name: 'Hoy' } },
  // The shared phone primitives (components/ui), live: dev and lab only.
  ...(UI_LAB
    ? [
        {
          path: '/_ui',
          name: 'Ui Lab',
          component: () => import('@/pages/UiLab.vue'),
          meta: { app: 'hoy', title: 'Componentes', ownPhoneHeader: true },
        },
      ]
    : []),
  // A stale or mistyped link, and the refusal: no module's page, so neither
  // asks for Ventas or lights a rail item. On a phone both say it all in their
  // pane, without a bar title saying it again.
  {
    path: '/:invalidpath',
    name: 'Invalid Page',
    component: () => import('@/pages/InvalidPage.vue'),
    meta: { app: NO_MODULE, title: 'Page not found', ownPhoneHeader: true },
  },
  {
    path: '/not-permitted',
    name: 'Not Permitted',
    meta: {
      app: NO_MODULE,
      title: 'No access',
      recovery: true,
      ownPhoneHeader: true,
    },
    component: () => import('@/pages/NotPermitted.vue'),
  },
]

// The phone or desktop record page, as two literal imports: a template-string
// import makes the build embed a loader for every page in the entry chunk.
const isPhone = () => window.innerWidth < 768

let router = createRouter({
  history: createWebHistory('/crm'),
  routes,
})

/** What a Ventas page opens inside (App.vue, CrmRuntime): two chunks, one after the other, read once the whole dictionary is in. Until then the page being left, or a bar tap's skeleton, stays. A failure is theirs to show. */
const ventasFrame = () =>
  Promise.resolve(whenWholeDictionary())
    .then(() => import('@/components/Layouts/CrmRuntime.vue'))
    .then((runtime) => runtime.loadFrame())
    .catch(() => {})

router.beforeEach(async (to, from, next) => {
  router.previousRoute = from

  const { isLoggedIn, user } = sessionStore()
  if (!isLoggedIn) {
    window.location.href =
      '/login?redirect-to=' +
      encodeURIComponent(safeIntendedRoute('/crm' + to.fullPath))
    return
  }
  // The server already said this browser is Guest (utils/sessionGuard.js):
  // every route waits behind «Tu sesión terminó» and its sign-in, which comes
  // back here, instead of opening a page whose calls all fail.
  if (sessionEnded.value && to.name !== 'Not Permitted')
    return next({ name: 'Not Permitted', query: { intended: to.fullPath } })
  // Back from Escáner's «Escanear» picker: the scanned artículo opens in
  // Productos before any page reads `done` as its own.
  if (to.query[SCAN_PICK_PARAM] !== undefined) {
    const boot = shellBoot.value || (await loadShell().catch(() => null))
    const from = moduleKeyFor(to)
    return next(
      scanPickTarget(to, {
        productos: moduleEnabled(boot, 'productos'),
        label: SHELL_MODULES.find((module) => module.key === from)?.label,
      }),
    )
  }
  // A link to nowhere, at any depth, is the 404 and never a Ventas refusal
  // ('/:invalidpath' takes one segment; a deeper one keeps its words, encoded).
  if (!to.matched.length)
    return next({
      name: 'Invalid Page',
      params: { invalidpath: to.path.slice(1) },
      query: to.query,
      hash: to.hash,
    })
  if (isNeutralModule(to.meta.app)) {
    // Shell modules are separate capabilities; no sales stores/boot here.
    return next()
  }
  let boot = null
  if (isNeutralModule(window.muelle_module) || shellBoot.value) {
    try {
      // The saved boot answers at once; the shell refreshes it meanwhile and
      // every Ventas API rechecks the permission anyway.
      boot = shellBootStale.value ? shellBoot.value : await loadShell()
      if (!moduleEnabled(boot, 'ventas'))
        return next({ name: 'Not Permitted', query: { intended: to.fullPath } })
    } catch (error) {
      // Only a refusal is a permission answer. A server blip (a deploy or a
      // restart) is not: go on, every Ventas API rechecks the permission.
      // An ended session also lands there (loadShell asked the server): the
      // screen then asks the worker to sign in and come back to this route.
      if (shellRefused(error))
        return next({ name: 'Not Permitted', query: { intended: to.fullPath } })
    }
  }
  const [{ usersStore }] = await Promise.all([
    import('@/stores/users'),
    ventasFrame(),
  ])
  const { users, isCrmUser, isManager } = usersStore()

  // The boot already says both things this guard asks: Ventas enabled means a
  // CRM role (crm.api.check_app_permission), and `manages_sales` is isManager().
  // The list of users then arrives behind the page. Without a boot (a deploy, a
  // copy from an older version) the list is the answer, and the page waits.
  const manages = boot?.user?.manages_sales
  const bootAnswers = typeof manages === 'boolean'

  if (isLoggedIn && !bootAnswers && !users.fetched) {
    try {
      await users.promise
    } catch (error) {
      console.error('Error loading users', error)
    }
  }

  // Installed-app availability (not permissions): Home and the addon-backed
  // surfaces below need it before they can resolve. Cached after the first
  // answer, so later navigations do not wait.
  if (isLoggedIn && (bootAnswers || isCrmUser())) await loadCapabilities()

  // The CRM user list did not load (a deploy or a restart): unknown is not
  // "no access", and the server still checks every call.
  const usersKnown = !bootAnswers && Array.isArray(users.data?.crmUsers)
  if (isLoggedIn && to.name !== 'Not Permitted' && usersKnown && !isCrmUser()) {
    next({ name: 'Not Permitted' })
  } else if (['Home', 'Ventas'].includes(to.name) && isLoggedIn) {
    // Every logged-in worker lands on Hoy, with or without doco_marketing
    // (Shell SPEC Q1); /ventas opens Ventas' own landing list.
    next(gateRoute(to))
  } else if (!isLoggedIn) {
    window.location.href = '/login?redirect-to=/crm'
  } else if (
    to.meta?.managerOnly &&
    !(bootAnswers ? manages : isManager()) &&
    user !== 'Administrator'
  ) {
    // same gate as the server (Sales Manager / System Manager)
    next({ name: 'Not Permitted' })
  } else if (gateRoute(to)) {
    // Addon-backed surface on a site without the addon: native fallback (the
    // upstream list / Deal page) or Home. See utils/crmCapabilities.js.
    next(gateRoute(to))
  } else if (legacyVentasRoute(to, hasApp(ADDON_APP), from)) {
    // One list family and one deal record: legacy lists/Deal page redirect
    // when the redesigned surfaces exist on this site (classic lists stay
    // reachable on explicit intent — see ventasRoutes).
    next(legacyVentasRoute(to, hasApp(ADDON_APP), from))
  } else if (['Deal', 'Lead'].includes(to.name) && !to.hash) {
    let storageKey = to.name === 'Deal' ? 'lastDealTab' : 'lastLeadTab'
    const activeTab = localStorage.getItem(storageKey) || 'activity'
    const hash = '#' + activeTab
    next({ ...to, hash })
  } else if (
    ['Leads', 'Deals', 'Notes', 'Call Logs'].includes(to.name) &&
    !to.query?.view
  ) {
    const { viewsStore } = await import('@/stores/views')
    const { views, standardViews, getDefaultView } = viewsStore()
    await views.promise

    const viewType = to.params?.viewType ?? ''
    const standardViewTypes = ['list', 'kanban', 'group_by']

    if (!viewType) {
      const doctypeMap = {
        Leads: 'CRM Lead',
        Deals: 'CRM Deal',
        Notes: 'FCRM Note',
        'Call Logs': 'CRM Call Log',
      }

      const doctype = doctypeMap[to.name]
      let defaultViewType = 'list'

      let globalDefault = getDefaultView()
      if (globalDefault && globalDefault.route_name === to.name) {
        defaultViewType = globalDefault.type || 'list'
        if (globalDefault.name && !globalDefault.is_standard) {
          next({
            name: to.name,
            params: { viewType: defaultViewType },
            query: { ...to.query, view: globalDefault.name },
          })
          return
        }
      }

      for (const viewType of standardViewTypes) {
        const standardView = standardViews.value?.[doctype + ' ' + viewType]
        if (standardView?.is_default) {
          defaultViewType = viewType
          break
        }
      }

      next({
        name: to.name,
        params: { viewType: defaultViewType },
        query: to.query,
      })
    } else if (!standardViewTypes.includes(viewType)) {
      const viewNameOrLabel = viewType

      let view = views.data?.find(
        (v) => v.name == viewNameOrLabel || v.label === viewNameOrLabel,
      )

      if (view) {
        next({
          name: to.name,
          params: { viewType: view.type || 'list' },
          query: { ...to.query, view: view.name },
        })
      } else {
        next({
          name: to.name,
          params: { viewType: 'list' },
          query: to.query,
        })
      }
    } else {
      next()
    }
  } else {
    next()
  }
})

export default router
