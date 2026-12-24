import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createApp, h } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import {
  nextActions,
  normalizeCommercialDocs,
  paidPercent,
  posCollectHref,
  posReturnHref,
  safeReturnPath,
  statusLabel,
} from '@/utils/ventasDocs'
import {
  dealReturnLink,
  legacyDealRedirect,
  legacyVentasRoute,
} from '@/utils/ventasRoutes'
import { conversionQueueReturn } from '@/utils/salesQueueContext'
import { fitColumns } from '@/utils/fitColumns'
import { useStubs } from './helpers/mockSwitch.js'

vi.mock('frappe-ui', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      ventasNav: () => ({
        createResource: () => ({ data: null, fetch: () => {} }),
      }),
      ventasArrange: () => ({
        call: vi.fn(),
        createResource: () => ({ data: null, fetch: () => {} }),
      }),
    },
    importOriginal,
  ),
)

const usersRead = vi.hoisted(() => ({ count: 0 }))
vi.mock('@/stores/users', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      ventasNav: () => ({
        usersStore: () => ({ isManager: () => false }),
      }),
      ventasArrange: () => ({
        usersStore: () => (usersRead.count++, { isManager: () => true }),
      }),
    },
    importOriginal,
  ),
)

vi.mock('@/utils/crmCapabilities', () => ({
  addonAvailable: { value: true },
  loadCapabilities: () => {},
  navItemVisible: () => true,
}))

// … and reads the customer requests' queues, so «Solicitudes de clientes» shows.
vi.mock('@/components/solicitudesClientes/api', () => ({
  readCounts: async () => ({ count: 2, urgent: false }),
}))

describe('ventasNav', async () => {
  beforeAll(() => useStubs('ventasNav'))

  const { DESKTOP_ONLY, VENTAS_SECTIONS, ventasSection, ventasSectionOf } =
    await import('@/composables/ventasNav')

  const { navItems, navItemsBottom, navItemAllowed } = await import(
    '@/composables/navModel'
  )

  const here = dirname(fileURLToPath(import.meta.url))

  const po = readFileSync(resolve(here, '../../../crm/locale/es.po'), 'utf8')

  const catalog = new Map()

  for (const m of po.matchAll(
    /^msgid "((?:[^"\\]|\\.)*)"\nmsgstr "((?:[^"\\]|\\.)+)"/gm,
  ))
    catalog.set(m[1], m[2])

  const keys = (section) => ventasSection(section).map((item) => item.key)

  describe('Ventas navigation (S5.1)', () => {
    it('opens on four daily lists: Tratos, Prospectos, Bandeja de entrada, Fidelidad', () => {
      expect(keys('daily')).toEqual([
        'deals',
        'prospectos',
        'inbox',
        'fidelidad',
      ])
      expect(ventasSection('daily').map((item) => item.label)).toEqual([
        'Deals',
        'Prospectos',
        'Inbox',
        'Loyalty',
      ])
    })

    it('never repeats a shell module (Agenda, Contactos) inside Ventas', () => {
      const all = [...keys('daily'), ...keys('more'), ...keys('settings')]
      expect(all).not.toContain('calendar')
      expect(all).not.toContain('contactos')
    })

    it('places every other Ventas screen exactly once', () => {
      const all = [...keys('daily'), ...keys('more'), ...keys('settings')]
      expect(new Set(all).size).toBe(all.length)
      const expected = [...navItems, ...navItemsBottom]
        .map((item) => item.key)
        .filter((key) => !['calendar', 'contactos', 'wa-queue'].includes(key))
      expect([...all].sort()).toEqual([...expected].sort())
    })

    it('keeps set-up screens and the workload view for managers', () => {
      for (const item of ventasSection('settings')) {
        expect(navItemAllowed(item, { isManager: false })).toBe(false)
        expect(navItemAllowed(item, { isManager: true })).toBe(true)
      }
      const workload = ventasSection('more').find(
        (item) => item.key === 'workload',
      )
      expect(navItemAllowed(workload, { isManager: false })).toBe(false)
      for (const item of ventasSection('daily'))
        expect(navItemAllowed(item, { isManager: false })).toBe(true)
    })

    it('knows which section a page lives in, so its section opens', () => {
      expect(ventasSectionOf('/deals/view/list')).toBe('daily')
      expect(ventasSectionOf('/prospectos')).toBe('daily')
      expect(ventasSectionOf('/leads')).toBe('daily')
      expect(ventasSectionOf('/inbox')).toBe('daily')
      expect(ventasSectionOf('/dashboard')).toBe('more')
      expect(ventasSectionOf('/whatsapp-queue')).toBe('daily')
      expect(ventasSectionOf('/automations/x')).toBe('settings')
      expect(ventasSectionOf('/agenda')).toBe('')
    })

    it('shows every label in Spanish', () => {
      // Labels written in Spanish in navModel are shown as they are.
      const spanishSource = new Set([
        'Prospectos',
        'Consultas',
        'Embudo',
        'Carga de trabajo',
      ])
      const labels = Object.keys(VENTAS_SECTIONS)
        .flatMap((section) => ventasSection(section))
        .map((item) => item.label)
        .concat([
          'Ventas',
          'More',
          'Other lists',
          'Settings',
          'Ventas sections',
        ])
        .filter((label) => !spanishSource.has(label))
      const missing = labels.filter((label) => !catalog.get(label))
      expect(missing).toEqual([])
      expect(catalog.get('Deals')).toBe('Tratos')
    })
  })

  describe('legacy screens (Shell D3, S1.3)', () => {
    const router = readFileSync(resolve(here, '../../src/router.js'), 'utf8')
    const routeBlock = (path) => {
      const start = router.indexOf(`path: '${path}',`)
      expect(start, path).toBeGreaterThan(-1)
      return router.slice(start, router.indexOf('\n  },', start))
    }

    it('desk-only set-up screens are flagged in Más and on their routes', () => {
      const flagged = ['more', 'settings']
        .flatMap((section) => ventasSection(section))
        .filter((item) => item.desktopOnly)
        .map((item) => item.key)
      expect(flagged).toEqual([
        'dashboard',
        'campaigns',
        'automations',
        'score-rules',
        'webshop',
      ])
      // Pinned to SPEC D3: Dashboard, Campaigns, Automations, Chatflows, Score
      // rules, Webshop and the Form builder (route only); «Lista de leads» is
      // retired into Prospectos.
      expect([...DESKTOP_ONLY].sort()).toEqual(
        [
          'automations',
          'campaigns',
          'chatflows',
          'dashboard',
          'score-rules',
          'webshop',
        ].sort(),
      )
      // D3 keeps these on a phone, reworked.
      for (const key of [
        'forms',
        'reports',
        'funnel',
        'workload',
        'calls',
        'social',
      ])
        expect(DESKTOP_ONLY.has(key), key).toBe(false)
      expect(routeBlock('/forms')).not.toMatch(/desktopOnly/)
      expect(
        routeBlock(
          '/social/:vista(calendario|comentarios|biblioteca|resultados)?',
        ),
      ).not.toMatch(/desktopOnly/)
      expect(ventasSection('daily').some((item) => item.desktopOnly)).toBe(
        false,
      )
      for (const path of [
        '/dashboard',
        '/campaigns',
        '/campaigns/:campaignId',
        '/chatflows',
        '/forms/:formId',
        '/automations',
        '/score-rules',
        '/webshop',
      ])
        expect(routeBlock(path), path).toMatch(/desktopOnly: true/)
      // The library and the mentions are views of Redes now: old links land on them.
      expect(routeBlock('/social/evergreen')).toMatch(/vista: 'biblioteca'/)
      expect(routeBlock('/social/mentions')).toMatch(/vista: 'comentarios'/)
    })

    it('the Consultas list, data import and the welcome page are retired', () => {
      expect(Object.values(VENTAS_SECTIONS).flat()).not.toContain('inquiries')
      expect([...navItems, ...navItemsBottom].map((i) => i.key)).not.toContain(
        'inquiries',
      )
      // A bare /inquiries opens Prospectos › Consultas; ?name= still opens one
      // and ?capture=1 («Nueva consulta» from Prospectos) still opens the form.
      expect(routeBlock('/inquiries')).toMatch(
        /to\.query\.name \|\| to\.query\.capture\s*\? true\s*: \{ path: '\/prospectos', query: \{ tipo: 'inquiry' \}/,
      )
      expect(router).toMatch(
        /\{ path: '\/welcome', name: 'Welcome', redirect: '\/hoy' \}/,
      )
      for (const path of [
        '/data-import',
        '/data-import/doctype/:doctype',
        '/data-import/:importName',
      ])
        expect(routeBlock(path), path).toMatch(/toDesk\(/)
      expect(router).not.toMatch(/pages\/(Welcome|DataImport)\.vue/)
    })

    it('the palette jumps to the Ventas lists from VENTAS_SECTIONS, never a retired one', async () => {
      vi.doMock('@/composables/useContactos', () => ({ contactosApi: vi.fn() }))
      const { VENTAS_PLACES } = await import('@/utils/shellPalette')
      expect(VENTAS_PLACES.map(([path]) => path)).toEqual([
        '/deals',
        '/prospectos',
        '/inbox',
        '/dashboard',
        '/call-logs',
        '/reports',
      ])
      // Dashboard is desk-only (D3): the palette offers it only from 768px.
      expect(
        VENTAS_PLACES.filter(([, , , deskOnly]) => deskOnly).map(([p]) => p),
      ).toEqual(['/dashboard'])
    })
  })
})

// Ventas' own lists follow the same three layers as the bar (suggested →
// puesto → mine): the daily lists and «Más» as the boot's module layout
// arranges them, and «Ordenar Ventas» opens the sheet with both parts.
describe('ventasArrange', async () => {
  beforeAll(() => useStubs('ventasArrange'))

  let restoreTranslate
  beforeAll(() => {
    restoreTranslate = globalThis.__
    globalThis.__ = (text) => text
  })
  afterAll(() => {
    globalThis.__ = restoreTranslate
  })

  const { useVentasNav, ventasSection } = await import(
    '@/composables/ventasNav'
  )

  const { sectionsSheet, shellBoot } = await import('@/composables/muelleShell')

  const { resetSolicitudesCountsForTests } = await import(
    '@/components/solicitudesClientes/counts'
  )

  const keys = (items) => items.map((item) => item.key)

  function mountNav() {
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/:rest(.*)*', component: { render: () => null } }],
    })
    let nav
    const app = createApp({
      setup() {
        nav = useVentasNav()
        return () => h('div')
      },
    })
    app.use(router)
    app.mount(document.createElement('div'))
    return { nav, app }
  }

  describe('Ventas lists arranged per worker', () => {
    let mounted
    beforeEach(() =>
      resetSolicitudesCountsForTests({ count: 2, urgent: false }),
    )
    afterEach(() => {
      mounted?.app.unmount()
      shellBoot.value = null
      sectionsSheet.value = null
    })

    // Opening Más read every CRM user (61 KB here, 76 KB more for an
    // admin) only to know whether the worker manages sales.
    it('the shell boot says who manages sales, with no read of the CRM users', () => {
      usersRead.count = 0
      shellBoot.value = { modules: {}, user: { manages_sales: false } }
      mounted = mountNav()
      expect(mounted.nav.settings.value).toEqual([])
      expect(usersRead.count).toBe(0)
      shellBoot.value = { modules: {}, user: { manages_sales: true } }
      expect(mounted.nav.settings.value.length).toBeGreaterThan(0)
      mounted.app.unmount()
      // A boot from before the flag: the CRM user list answers.
      shellBoot.value = { modules: {}, user: {} }
      mounted = mountNav()
      expect(usersRead.count).toBe(1)
      expect(mounted.nav.settings.value.length).toBeGreaterThan(0)
    })

    it('ships its daily lists first and the rest in Más when nobody arranged them', () => {
      shellBoot.value = { modules: {} }
      mounted = mountNav()
      expect(keys(mounted.nav.primary.value)).toEqual(
        keys(ventasSection('daily')),
      )
      expect(keys(mounted.nav.more.value)).toEqual(keys(ventasSection('more')))
    })

    it('follows the layout: its daily lists lead, a list moved down joins Más in order, a hidden one leaves Más', () => {
      const extra = keys(ventasSection('more'))
      shellBoot.value = {
        modules: {},
        module_layouts: {
          ventas: {
            dock: ['inbox', 'deals', extra[0]],
            order: ['prospectos', extra[2], extra[1]],
            hidden: [extra[1]],
            source: 'personal',
          },
        },
      }
      mounted = mountNav()
      // Fidelidad was named nowhere: a suggested daily list stays on top.
      expect(keys(mounted.nav.primary.value)).toEqual([
        'inbox',
        'deals',
        extra[0],
        'fidelidad',
      ])
      const more = keys(mounted.nav.more.value)
      expect(more.slice(0, 2)).toEqual(['prospectos', extra[2]])
      expect(more).not.toContain(extra[1])
      expect(more).not.toContain(extra[0])
    })

    it('«Ordenar Ventas» opens the sheet with the daily lists and the others', () => {
      shellBoot.value = { modules: {} }
      mounted = mountNav()
      mounted.nav.arrange()
      expect(sectionsSheet.value).toMatchObject({
        module: 'ventas',
        title: 'Ventas',
        top: keys(ventasSection('daily')),
        parts: { top: 'Daily lists', rest: 'Other lists' },
      })
      expect(keys(sectionsSheet.value.items)).toEqual([
        ...keys(ventasSection('daily')),
        ...keys(ventasSection('more')),
      ])
    })
  })
})

describe('ventasDocs', () => {
  beforeAll(() => useStubs('ventasDocs'))

  const ALL = {
    can_write: true,
    can_confirm_order: true,
    can_invoice: true,
    can_issue_invoice: true,
    has_pos: true,
  }

  const deal = (row, caps = ALL, extra = {}) =>
    nextActions(row, { scope: 'deal', caps, ...extra })

  const row = (over) => ({
    doctype: 'Quotation',
    name: 'DOC-1',
    status: '',
    docstatus: 0,
    outstanding: 0,
    isReturn: false,
    perBilled: 0,
    customer: 'CUST-1',
    ...over,
  })

  describe('normalizeCommercialDocs', () => {
    it('splits deal returns into credit notes and keeps capabilities', () => {
      const model = normalizeCommercialDocs({
        quotations: [{ name: 'Q-1', docstatus: 1, grand_total: 100 }],
        sales_orders: [],
        invoices: [
          {
            doctype: 'Sales Invoice',
            name: 'SI-1',
            docstatus: 1,
            grand_total: 100,
            outstanding_amount: 40,
            is_return: 0,
            modified: '2026-10-05 10:00:00.000001',
          },
          {
            doctype: 'Sales Invoice',
            name: 'SI-2',
            docstatus: 1,
            grand_total: -20,
            is_return: 1,
          },
        ],
        payments: [
          { name: 'PE-1', allocated_amount: 60, payment_type: 'Receive' },
        ],
        rollup: { invoiced: 100, paid: 60, outstanding: 40, currency: 'MXN' },
        capabilities: ALL,
      })
      expect(model.groups.map((g) => g.key)).toEqual([
        'quotations',
        'invoices',
        'credit_notes',
        'payments',
      ])
      const invoice = model.groups[1].rows[0]
      expect(invoice).toMatchObject({
        doctype: 'Sales Invoice',
        outstanding: 40,
        modified: '2026-10-05 10:00:00.000001',
      })
      expect(model.groups[2].rows[0].isReturn).toBe(true)
      expect(model.groups[3].rows[0]).toMatchObject({
        doctype: 'Payment Entry',
        amount: 60,
        docstatus: 1,
      })
      expect(model.capabilities).toEqual(ALL)
      expect(model.counters.find((c) => c.key === 'outstanding').amount).toBe(
        40,
      )
    })

    it('reads the contact shape with truncation totals', () => {
      const model = normalizeCommercialDocs({
        quotations: [],
        sales_orders: [{ name: 'SO-1', docstatus: 1, grand_total: 5 }],
        invoices: [],
        credit_notes: [{ doctype: 'POS Invoice', name: 'R-1', is_return: 1 }],
        payments: [],
        rollup: { outstanding: null, by_currency: [] },
        truncated: {
          sales_orders: { shown: 1, total: 140, is_truncated: true },
        },
      })
      expect(model.groups.map((g) => g.key)).toEqual([
        'sales_orders',
        'credit_notes',
      ])
      expect(model.counters.find((c) => c.key === 'sales_orders').count).toBe(
        140,
      )
      // mixed currencies: no single balance is invented
      expect(model.counters.find((c) => c.key === 'outstanding').amount).toBe(
        null,
      )
      expect(model.capabilities).toBe(null)
    })

    it('is empty, not broken, without documents', () => {
      expect(normalizeCommercialDocs({}).empty).toBe(true)
      expect(normalizeCommercialDocs(null)).toBe(null)
    })
  })

  describe('nextActions — one primary step per document state', () => {
    it('walks the chain quote → order → invoice → collection', () => {
      expect(deal(row({ docstatus: 0 })).primary.key).toBe('edit_quote')
      expect(deal(row({ docstatus: 1, status: 'Open' })).primary.key).toBe(
        'accept_quote',
      )
      expect(deal(row({ docstatus: 1, status: 'Ordered' })).primary).toBe(null)
      const so = { doctype: 'Sales Order' }
      expect(deal(row({ ...so, docstatus: 0 })).primary.method).toBe(
        'confirm_sales_order',
      )
      expect(
        deal(row({ ...so, docstatus: 1, status: 'To Deliver and Bill' }))
          .primary.method,
      ).toBe('make_invoice')
      expect(
        deal(row({ ...so, docstatus: 1, status: 'Completed', perBilled: 100 }))
          .primary,
      ).toBe(null)
      const si = { doctype: 'Sales Invoice' }
      expect(deal(row({ ...si, docstatus: 0 })).primary.method).toBe(
        'issue_invoice',
      )
      const unpaid = deal(row({ ...si, docstatus: 1, outstanding: 50 }))
      expect(unpaid.primary.key).toBe('collect')
      expect(unpaid.primary.href).toContain('/posapp/payments?')
      expect(unpaid.secondary.map((a) => a.key)).toEqual(['return', 'view'])
      const paid = deal(row({ ...si, docstatus: 1, status: 'Paid' }))
      expect(paid.primary).toBe(null)
      expect(paid.secondary.map((a) => a.key)).toEqual(['return', 'view'])
    })

    it('explains a missing right instead of hiding the step', () => {
      const confirm = deal(row({ doctype: 'Sales Order', docstatus: 0 }), {
        ...ALL,
        can_confirm_order: false,
      }).primary
      expect(confirm.disabled).toBe(true)
      expect(confirm.reason).toBeTruthy()
      expect(confirm.resolve.key).toBe('copy_request')
      const invoice = deal(
        row({ doctype: 'Sales Order', docstatus: 1, status: 'To Bill' }),
        { ...ALL, can_invoice: false },
      ).primary
      expect(invoice.disabled).toBe(true)
      const readOnly = deal(row({ docstatus: 0 }), {
        ...ALL,
        can_write: false,
      }).primary
      expect(readOnly.disabled).toBe(true)
    })

    it('without POS the collection step says why and offers the folio', () => {
      const out = deal(
        row({ doctype: 'Sales Invoice', docstatus: 1, outstanding: 9 }),
        { ...ALL, has_pos: false },
      )
      expect(out.primary.disabled).toBe(true)
      expect(out.primary.resolve.key).toBe('copy_folio')
      expect(out.secondary.map((a) => a.key)).toEqual(['view'])
    })

    it('offers the payment link only where a composer exists', () => {
      const r = row({ doctype: 'Sales Invoice', docstatus: 1, outstanding: 9 })
      expect(deal(r).secondary.map((a) => a.key)).not.toContain('payment_link')
      expect(
        deal(r, ALL, { paymentLink: true }).secondary.map((a) => a.key),
      ).toContain('payment_link')
    })

    it('contact scope never offers deal-bound actions', () => {
      const contact = (r) => nextActions(r, { scope: 'contact', caps: {} })
      expect(contact(row({ docstatus: 0 })).primary).toBe(null)
      expect(
        contact(row({ doctype: 'Sales Order', docstatus: 0 })).primary,
      ).toBe(null)
      const pos = contact(
        row({ doctype: 'POS Invoice', docstatus: 1, outstanding: 3 }),
      )
      expect(pos.primary.key).toBe('collect')
      expect(pos.secondary.find((a) => a.key === 'return').href).toBe(
        '/posapp?return_sale=DOC-1&return_doctype=POS%20Invoice',
      )
    })

    it('returns and cancelled documents only open the viewer', () => {
      const credit = deal(
        row({ doctype: 'Sales Invoice', docstatus: 1, isReturn: true }),
      )
      expect(credit.primary).toBe(null)
      expect(credit.secondary.map((a) => a.key)).toEqual(['view'])
      expect(deal(row({ docstatus: 2 })).secondary.map((a) => a.key)).toEqual([
        'view',
      ])
      expect(
        deal(row({ doctype: 'Payment Entry', docstatus: 1 })).secondary,
      ).toEqual([])
    })
  })

  describe('blocked and shared documents keep a way forward', () => {
    it('collection is an assisted hand-off naming the exact invoice', () => {
      const out = deal(
        row({
          doctype: 'Sales Invoice',
          name: 'SI-9',
          docstatus: 1,
          outstanding: 50,
          customer: 'Ana',
        }),
      )
      expect(out.primary.kind).toBe('handoff')
      expect(out.primary.href).toContain('invoice=SI-9')
      // POS does not preselect it yet: the worker is told what to pick
      expect(out.primary.assist).toContain('SI-9')
      expect(out.primary.assist).toContain('Ana')
    })

    it('a held or closed order offers «resume», not only «view»', () => {
      for (const status of ['On Hold', 'Closed']) {
        const out = deal(row({ doctype: 'Sales Order', docstatus: 1, status }))
        expect(out.primary.method).toBe('reopen_sales_order')
        expect(out.primary.reason).toBe(true)
        expect(out.primary.blocked).toContain(
          status === 'On Hold' ? 'hold' : 'closed',
        )
      }
      const denied = deal(
        row({ doctype: 'Sales Order', docstatus: 1, status: 'On Hold' }),
        { ...ALL, can_confirm_order: false },
      ).primary
      expect(denied.disabled).toBe(true)
      expect(denied.resolve.key).toBe('copy_request')
    })

    it('an invoice shared with other deals is not opened or issued from here', () => {
      const shared = deal(
        row({
          doctype: 'Sales Invoice',
          docstatus: 0,
          mixed: true,
          viewable: false,
        }),
      )
      expect(shared.primary.disabled).toBe(true)
      expect(shared.primary.reason).toMatch(/other deals/)
      expect(shared.secondary.map((a) => a.key)).not.toContain('view')
      const normalized = normalizeCommercialDocs({
        invoices: [
          {
            name: 'SI-M',
            grand_total: 60,
            mixed: 1,
            viewable: 0,
            docstatus: 1,
          },
        ],
      }).groups[0].rows[0]
      expect(normalized).toMatchObject({ mixed: true, viewable: false })
    })

    it('refuses encoded dot segments in return paths', () => {
      for (const bad of [
        '/crm/%2e%2e/login',
        '/crm/%2E/x',
        '/crm/a%5cb',
        '/crm/%00',
      ])
        expect(safeReturnPath(bad)).toBe('')
      expect(safeReturnPath('/crm/ventas/deal/D%201')).toBe(
        '/crm/ventas/deal/D%201',
      )
    })
  })

  describe('POS hand-offs', () => {
    it('carries a validated return path and a short label', () => {
      const href = posCollectHref(
        { doctype: 'Sales Invoice', name: 'SI/1', customer: 'Ana & Co' },
        {
          returnTo: '/crm/ventas/deal/D-1?tab=overview',
          returnLabel: 'x'.repeat(60),
        },
      )
      const params = new URL(href, 'https://x.invalid').searchParams
      expect(params.get('invoice')).toBe('SI/1')
      expect(params.get('customer')).toBe('Ana & Co')
      expect(params.get('return_to')).toBe('/crm/ventas/deal/D-1?tab=overview')
      expect(params.get('return_label')).toHaveLength(40)
    })

    it('drops unsafe return paths', () => {
      for (const bad of [
        'https://evil.invalid/crm/',
        '//evil.invalid/crm/',
        '/crm/../desk',
        '/crm/./x',
        '/posapp/',
        '/crm/a\\b',
        '/crm/\u0001',
      ])
        expect(safeReturnPath(bad)).toBe('')
      expect(safeReturnPath('/crm/inbox?deal=1')).toBe('/crm/inbox?deal=1')
      const href = posCollectHref(
        { doctype: 'Sales Invoice', name: 'SI-1' },
        { returnTo: '//evil.invalid/crm/' },
      )
      expect(href).not.toContain('return_to')
    })

    it('only allowlisted doctypes get a return link', () => {
      expect(posReturnHref({ doctype: 'Sales Order', name: 'SO-1' })).toBe('')
      expect(posReturnHref({ doctype: 'Sales Invoice', name: 'A B' })).toBe(
        '/posapp?return_sale=A%20B&return_doctype=Sales%20Invoice',
      )
    })
  })

  describe('status and rollup', () => {
    it('labels drafts, cancellations and payments', () => {
      expect(statusLabel(row({ docstatus: 0, status: 'Open' }))).toBe('Draft')
      expect(statusLabel(row({ docstatus: 2 }))).toBe('Cancelled')
      expect(
        statusLabel({
          doctype: 'Payment Entry',
          docstatus: 1,
          paymentType: 'Pay',
        }),
      ).toBe('Refund')
    })
    it('bounds the paid share', () => {
      expect(paidPercent({ invoiced: 0 })).toBe(0)
      expect(paidPercent({ invoiced: 100, paid: 140 })).toBe(100)
      expect(paidPercent({ invoiced: 200, paid: 50 })).toBe(25)
    })
  })
})

// Real vue-router navigation through the Ventas legacy guard and the deal
// record's return link: what callers send is what the worker gets back.
describe('ventasNavigation', () => {
  beforeAll(() => useStubs('ventasNavigation'))

  const page = { render: () => null }

  function makeRouter() {
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', name: 'Home', component: page },
        { path: '/leads', name: 'Leads List', component: page },
        { path: '/deals', name: 'Deals List', component: page },
        { path: '/call-logs', name: 'Calls List', component: page },
        { path: '/deals/view/:viewType?', name: 'Deals', component: page },
        { path: '/leads/view/:viewType?', name: 'Leads', component: page },
        { path: '/deals/:dealId', name: 'Deal', component: page },
        { path: '/ventas/deal/:dealId', name: 'Deal 360', component: page },
        { path: '/deal/:dealId', redirect: legacyDealRedirect },
        { path: '/reports', name: 'Reports', component: page },
        { path: '/forms/:name?', name: 'Forms', component: page },
      ],
    })
    // the same decision router.js makes with the addon installed
    router.beforeEach((to, from) => legacyVentasRoute(to, true, from) || true)
    return router
  }

  describe('legacy lists keep working flows', () => {
    it('«Vista clásica» stays on the classic list with all its filters', async () => {
      const router = makeRouter()
      await router.push('/deals')
      await router.push({ path: '/deals/view', query: { classic: '1' } })
      expect(router.currentRoute.value.name).toBe('Deals')
      // working inside the classic list (layout, filters) never bounces out
      await router.push({ name: 'Deals', params: { viewType: 'kanban' } })
      expect(router.currentRoute.value.name).toBe('Deals')
      await router.push({
        name: 'Deals',
        params: { viewType: 'list' },
        query: { status: 'Open' },
      })
      expect(router.currentRoute.value.name).toBe('Deals')
    })

    it('a saved upstream view link opens that view, not a silent default', async () => {
      const router = makeRouter()
      await router.push('/deals/view/list?view=VIEW-7')
      expect(router.currentRoute.value.name).toBe('Deals')
      expect(router.currentRoute.value.query.view).toBe('VIEW-7')
      await router.push('/leads/view/kanban?view=Mine')
      expect(router.currentRoute.value.name).toBe('Leads')
    })

    it('a plain legacy list link still lands on the redesigned list', async () => {
      const router = makeRouter()
      await router.push('/deals/view/kanban?status=Open')
      expect(router.currentRoute.value.name).toBe('Deals List')
      expect(router.currentRoute.value.query).toEqual({
        status: 'Open',
        layout: 'board',
      })
    })
  })

  describe('the deal record returns to its caller', () => {
    const open = async (location) => {
      const router = makeRouter()
      await router.push(location)
      const route = router.currentRoute.value
      expect(route.name).toBe('Deal 360')
      return dealReturnLink(route.query)
    }

    it('reports', async () => {
      const back = await open({
        name: 'Deal',
        params: { dealId: 'D-1' },
        query: { returnTo: '/reports?report=funnel' },
      })
      expect(back).toEqual({
        to: '/reports?report=funnel',
        label: 'Return to report',
      })
    })

    it('form submissions', async () => {
      const back = await open({
        name: 'Deal',
        params: { dealId: 'D-1' },
        query: { returnTo: '/forms/Contacto?tab=submissions' },
      })
      expect(back.to).toBe('/forms/Contacto?tab=submissions')
      expect(back.label).toBe('Return to form submissions')
    })

    it('lead conversion (through the old /deal/ path too)', async () => {
      const returnTo = conversionQueueReturn({
        fullPath: '/leads?status=New',
        query: {},
      })
      for (const location of [
        { name: 'Deal', params: { dealId: 'D-1' }, query: { returnTo } },
        `/deal/D-1?returnTo=${encodeURIComponent(returnTo)}`,
      ]) {
        const back = await open(location)
        expect(back).toEqual({ to: returnTo, label: 'Return to queue' })
      }
    })

    it('shell return_to wins; junk falls back to the deals list', async () => {
      expect(
        dealReturnLink({
          return_to: '/crm/contactos/C-1',
          return_label: 'Ana',
          returnTo: '/reports',
        }).to,
      ).toBe('/contactos/C-1')
      expect(dealReturnLink({ returnTo: 'https://evil.example/' })).toEqual({
        to: { name: 'Deals List' },
        label: 'Back to deals',
      })
    })
  })
})

describe('ventasParejo', () => {
  beforeAll(() => useStubs('ventasParejo'))

  describe('Tratos fits its columns to the list (no sideways scroll)', () => {
    const widths = {
      customer: '150px',
      stage: '130px',
      value: '110px',
      owner: 44,
    }
    const dropOrder = ['owner', 'customer', 'stage', 'value']
    const chosen = ['customer', 'stage', 'owner', 'value']

    it('shows every chosen column before the list is measured, or when it fits', () => {
      expect([...fitColumns(chosen, { widths, dropOrder, room: 0 })]).toEqual(
        chosen,
      )
      expect(
        fitColumns(chosen, {
          widths,
          dropOrder,
          room: 2000,
          fixed: 300,
          gap: 16,
        }).size,
      ).toBe(4)
    })

    it('steps columns aside in the drop order until the row fits', () => {
      // 300 fixed + stage 146 + value 126 = 572: owner and customer step aside
      const shown = fitColumns(chosen, {
        widths,
        dropOrder,
        room: 600,
        fixed: 300,
        gap: 16,
      })
      expect([...shown].sort()).toEqual(['stage', 'value'])
    })

    it('never keeps a column the worker did not choose', () => {
      const shown = fitColumns(['value'], { widths, dropOrder, room: 2000 })
      expect([...shown]).toEqual(['value'])
    })
  })

  describe('«Llamar» without a phone integration', () => {
    afterEach(() => {
      vi.resetModules()
      vi.unstubAllGlobals()
    })

    async function store({ enabled }) {
      const toast = { info: vi.fn() }
      vi.doMock('frappe-ui', () => ({ toast }))
      vi.doMock('@/composables/telephony', async () => {
        const { ref } = await import('vue')
        return {
          callEnabled: ref(enabled),
          integrationsKnown: Promise.resolve(),
        }
      })
      vi.doMock('vue', async (orig) => ({
        ...(await orig()),
        getCurrentInstance: () => ({
          appContext: { config: { globalProperties: {} } },
        }),
      }))
      vi.stubGlobal('__', (text) => text)
      const location = { href: '' }
      vi.stubGlobal('location', location)
      const { createPinia, setActivePinia } = await import('pinia')
      setActivePinia(createPinia())
      const { globalStore } = await import('@/stores/global')
      return { store: globalStore(), location, toast }
    }

    it('dials through the device instead of doing nothing', async () => {
      const { store: s, location } = await store({ enabled: false })
      await s.makeCall('+52 669 442 1311')
      expect(location.href).toBe('tel:+526694421311')
    })

    it('places the call on the shop line once the integration is ready', async () => {
      const { store: s, location } = await store({ enabled: true })
      const placed = []
      s.setMakeCall((number) => placed.push(number))
      await s.makeCall('6694421311')
      expect(placed).toEqual(['6694421311'])
      expect(location.href).toBe('')
    })

    it('never dials around a shop line that is still getting ready', async () => {
      const { store: s, location, toast } = await store({ enabled: true })
      await s.makeCall('6694421311')
      expect(location.href).toBe('')
      expect(toast.info).toHaveBeenCalled()
    })
  })
})
