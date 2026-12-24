import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import {
  activeView,
  describeView,
  normalQuery,
  sameQuery,
  suggestName,
} from '@/documentos/vistas'
import profile from '@/documentos/profiles/sales_invoice'
import salesInvoice from '@/documentos/profiles/sales_invoice'
import DocumentosList from '@/pages/DocumentosList.vue'
import { listActionsFor } from '@/documentos/acciones'
import { genericProfile } from '@/documentos/profiles/_generic'
import stockEntry from '@/documentos/profiles/stock_entry'
import { shellBoot } from '@/composables/muelleShell'
import DocumentoNuevo from '@/pages/DocumentoNuevo.vue'

const api = vi.hoisted(() => ({ docApi: vi.fn() }))

vi.mock('@/documentos/api', async (importOriginal) => ({
  ...(await importOriginal()),
  docApi: (...args) => api.docApi(...args),
}))

const call = vi.fn()

vi.mock('frappe-ui', () => ({ call: (...args) => call(...args) }))

// «Vistas» on a document list: a saved view is the list's URL query under a
// name; the title shows the view the list is on and opens the sheet to switch,
// save or delete one.
describe('documentosVistas', () => {
  const VENCIDAS = {
    name: '7',
    label: 'Vencidas de devoluciones',
    query: { estado: 'vencidas', f_is_return: '1' },
    public: false,
    mine: true,
    can_change: true,
  }

  const EQUIPO = {
    name: '8',
    label: 'Deben más',
    query: { orden: 'outstanding_amount desc' },
    public: true,
    mine: false,
    can_change: false,
  }

  describe('vistas helpers', () => {
    it('compares queries without order or empty values', () => {
      expect(normalQuery({ q: '', orden: 'x', estado: 'a' })).toEqual({
        estado: 'a',
        orden: 'x',
      })
      expect(sameQuery({ a: '1', b: '2' }, { b: '2', a: '1', c: '' })).toBe(
        true,
      )
      expect(sameQuery({ a: '1' }, {})).toBe(false)
      expect(
        activeView([VENCIDAS, EQUIPO], {
          f_is_return: '1',
          estado: 'vencidas',
        }),
      ).toBe(VENCIDAS)
      expect(activeView([VENCIDAS], {})).toBeNull()
    })

    it('says what a view shows in the worker’s words', () => {
      const query = {
        estado: 'vencidas',
        f_is_return: '1',
        q: 'acme',
        orden: 'due_date asc',
      }
      expect(describeView(query, profile)).toBe(
        'Vencidas · Tipo: Devoluciones · “acme” · Vencen primero',
      )
      expect(describeView({ de: '[]', de_label: 'Pedido 12' }, profile)).toBe(
        'Pedido 12',
      )
      expect(suggestName({ q: 'x'.repeat(80) })).toHaveLength(60)
    })
  })

  let app, root

  afterEach(() => {
    app?.unmount()
    root?.remove()
    api.docApi.mockReset()
  })

  async function settle() {
    for (let i = 0; i < 6; i++) {
      await new Promise((done) => setTimeout(done, 0))
      await nextTick()
    }
  }

  async function mount(path) {
    api.docApi.mockImplementation(async (method) => {
      if (method === 'views')
        return { views: [VENCIDAS, EQUIPO], can_publish: false }
      if (method === 'rows') return { rows: [], has_more: false }
      if (method === 'counts') return {}
      if (method === 'save_view')
        return {
          views: [
            VENCIDAS,
            EQUIPO,
            {
              ...VENCIDAS,
              name: '9',
              label: 'Pagadas',
              query: { estado: 'pagadas' },
            },
          ],
          can_publish: false,
        }
      return null
    })
    const router = createRouter({
      history: createMemoryHistory('/crm'),
      routes: [
        { path: '/documentos', component: { template: '<p>hub</p>' } },
        { path: '/documentos/:slug', component: DocumentosList },
      ],
    })
    router.push(path)
    await router.isReady()
    root = document.createElement('div')
    document.body.appendChild(root)
    app = createApp({ template: '<RouterView />' })
    app.use(router)
    app.config.globalProperties.__ = (text) => text
    app.mount(root)
    await settle()
    return router
  }

  // The sheet and its BottomSheet load on the first open.
  async function openSheet() {
    root.querySelector('[aria-haspopup="dialog"]').click()
    for (let i = 0; i < 50; i++) {
      await settle()
      if (document.querySelector('[data-testid="vistas-list"]')) return
    }
  }

  const title = () => root.querySelector('[data-appbar-title]').textContent

  describe('a list on a saved view', () => {
    it('names the view in the title and goes back to the list from the sheet', async () => {
      const router = await mount(
        '/documentos/facturas?estado=vencidas&f_is_return=1',
      )
      expect(title()).toContain('Vencidas de devoluciones')
      expect(api.docApi).toHaveBeenCalledWith('views', {
        doctype: 'Sales Invoice',
      })

      await openSheet()
      const rows = [...document.querySelectorAll('[data-testid="vistas-view"]')]
      expect(rows.map((r) => r.textContent)).toEqual([
        expect.stringContaining('Vencidas de devoluciones'),
        expect.stringContaining('Del equipo · Deben más'),
      ])
      // Only the worker's own view can be deleted, and only on a second tap.
      expect(
        document.querySelectorAll('[data-testid="vistas-delete"]'),
      ).toHaveLength(1)
      // Already saved: the sheet says so instead of offering the form.
      expect(document.body.textContent).toContain(
        'Ya la tienes guardada como «Vencidas de devoluciones»',
      )

      document.querySelector('[data-testid="vistas-all"]').click()
      await settle()
      expect(router.currentRoute.value.query).toEqual({})
      expect(title()).toContain('Facturas')
    })

    it('saves the list as it is under a name', async () => {
      await mount('/documentos/facturas?estado=pagadas')
      expect(title()).toContain('Facturas')
      await openSheet()
      const name = document.querySelector('[data-testid="vistas-name"]')
      expect(name.value).toBe('Pagadas')
      expect(document.querySelector('[data-testid="vistas-team"]')).toBeNull()
      document.querySelector('[data-testid="vistas-save"]').click()
      await settle()
      expect(api.docApi).toHaveBeenCalledWith('save_view', {
        doctype: 'Sales Invoice',
        label: 'Pagadas',
        query: { estado: 'pagadas' },
        public: 0,
      })
      expect(title()).toContain('Pagadas')
    })

    it('searches across all statuses when no explicit status chip was picked, and widens from an explicit chip without erasing the search', async () => {
      await mount('/documentos/facturas?q=ACC-SINV-2026-04537')
      const implicitCall = api.docApi.mock.calls.find(
        ([method]) => method === 'rows',
      )
      expect(implicitCall?.[1]).toMatchObject({
        doctype: 'Sales Invoice',
        search: 'ACC-SINV-2026-04537',
        filters: [],
      })

      app.unmount()
      root.remove()
      api.docApi.mockReset()

      const router = await mount(
        '/documentos/facturas?estado=por-cobrar&q=ACC-SINV-2026-04537',
      )
      const explicitCall = api.docApi.mock.calls.find(
        ([method]) => method === 'rows',
      )
      expect(explicitCall?.[1]?.filters?.length).toBeGreaterThan(0)
      const widenBtn = [...root.querySelectorAll('button')].find((b) =>
        b.textContent.includes('Buscar en todas'),
      )
      expect(widenBtn).toBeTruthy()
      widenBtn.click()
      await settle()
      expect(router.currentRoute.value.query).toMatchObject({
        estado: '',
        q: 'ACC-SINV-2026-04537',
      })
    })
  })
})

// «Acciones» on a document list: one bolt holds what the worker can do with
// the whole list. Every list gets sort, views and select; a profile adds its
// own kinds of new document and shortcuts.
describe('documentosAcciones', () => {
  const ON = { enabled: true }

  const labels = (group) => group.items.map((item) => item.label)

  const group = (groups, key) => groups.find((g) => g.key === key)

  describe('listActionsFor', () => {
    it('gives every list sort, views and select, and says why select waits', () => {
      const groups = listActionsFor(
        { ...genericProfile, sorts: [{ value: '', label: 'Más recientes' }] },
        { rows: 0, vistas: true },
      )
      expect(groups.map((g) => g.key)).toEqual(['lista'])
      expect(labels(groups[0])).toEqual(['Vistas', 'Seleccionar varios'])
      const select = groups[0].items[1]
      expect(select.allowed).toBe(false)
      expect(select.reason).toContain('La lista está vacía')
    })

    it('offers export and import only where the person may, export waiting for rows', () => {
      const [none] = listActionsFor(genericProfile, { rows: 2 })
      expect(labels(none)).not.toContain('Exportar a Excel')
      expect(labels(none)).not.toContain('Importar desde una hoja')
      const [both] = listActionsFor(genericProfile, {
        rows: 0,
        exportar: true,
        importar: true,
      })
      const exportar = both.items.find((item) => item.key === 'exportar')
      expect(exportar.allowed).toBe(false)
      expect(exportar.reason).toContain('vacía')
      expect(labels(both)).toContain('Importar desde una hoja')
    })

    it('folds the sorts into one dropdown with the current one checked', () => {
      const [lista] = listActionsFor(salesInvoice, {
        rows: 3,
        sort: 'due_date asc',
        hasFilters: true,
      })
      const sort = lista.items[0]
      expect(sort.label).toBe('Ordenar')
      expect(sort.hint).toBe('Vencen primero')
      expect(sort.options.filter((o) => o.selected)).toEqual([
        { value: 'due_date asc', label: 'Vencen primero', selected: true },
      ])
      expect(labels(lista)).toContain('Quitar filtros')
    })

    it('says a row in its label: a second line only for a state', () => {
      const groups = listActionsFor(
        { ...stockEntry, sorts: salesInvoice.sorts },
        {
          createTo: { path: '/inventario/entradas/nuevo' },
          modules: { inventario: ON },
          rows: 3,
          sort: 'due_date asc',
          vistas: true,
          exportar: true,
          importar: true,
          hasFilters: true,
        },
      )
      const lines = Object.fromEntries(
        groups.flatMap((g) => g.items).map((item) => [item.key, item.hint]),
      )
      expect(lines).toEqual({
        'crear:entrada': '',
        'crear:salida': '',
        'crear:traspaso': '',
        movimientos: '',
        ordenar: 'Vencen primero',
        vistas: '',
        exportar: '',
        importar: '',
        seleccionar: '',
        limpiar: '',
      })
      const [lista] = listActionsFor(genericProfile, {
        rows: 1,
        vistas: true,
        saved: 2,
      })
      expect(lista.items.find((i) => i.key === 'vistas').hint).toBe(
        '2 guardadas',
      )
    })

    it('opens each kind of stock entry with its type picked, only for who may create', () => {
      const createTo = { path: '/inventario/entradas/nuevo' }
      const groups = listActionsFor(stockEntry, {
        createTo,
        modules: { inventario: ON },
        rows: 1,
      })
      const crear = group(groups, 'crear')
      expect(crear.tiles).toBe(true)
      expect(labels(crear)).toEqual(['Entrada', 'Salida', 'Traspaso'])
      expect(crear.items[2].to).toEqual({
        path: '/inventario/entradas/nuevo',
        query: { stock_entry_type: 'Material Transfer' },
      })
      expect(labels(group(groups, 'atajos'))).toEqual(['Movimientos'])

      const reader = listActionsFor(stockEntry, { modules: {}, rows: 1 })
      expect(reader.map((g) => g.key)).toEqual(['lista'])
    })

    it('offers the order by value only to who may see costs', () => {
      const orders = (costs) =>
        listActionsFor(stockEntry, { rows: 1, costs })
          .flatMap((g) => g.items)
          .filter((item) => item.key === 'ordenar')
      expect(orders(true)[0].options.map((o) => o.label)).toEqual([
        'Más recientes',
        'Valor mayor',
      ])
      expect(orders(false)).toEqual([])
    })
  })

  let app, root, width

  beforeEach(() => {
    width = window.innerWidth
    shellBoot.value = {
      modules: {
        inventario: {
          enabled: true,
          capabilities: { doctypes: ['Stock Entry'], create: ['Stock Entry'] },
        },
      },
    }
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
    api.docApi.mockReset()
    shellBoot.value = null
    setWidth(width)
    document.body.innerHTML = ''
  })

  function setWidth(value) {
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value,
    })
    window.dispatchEvent(new Event('resize'))
  }

  async function settle(times = 6) {
    for (let i = 0; i < times; i++) {
      await new Promise((done) => setTimeout(done, 0))
      await nextTick()
    }
  }

  const ROW = {
    name: 'MAT-STE-1',
    docstatus: 1,
    fields: { purpose: 'Material Receipt', to_warehouse: 'Centro - D' },
  }

  async function mount(path) {
    api.docApi.mockImplementation(async (method) => {
      if (method === 'views') return { views: [], can_publish: false }
      if (method === 'rows') return { rows: [ROW], has_more: false }
      if (method === 'counts') return {}
      return null
    })
    const router = createRouter({
      history: createMemoryHistory('/crm'),
      routes: [
        { path: '/inventario', component: { template: '<p>hub</p>' } },
        {
          path: '/inventario/movimientos',
          component: { template: '<p>k</p>' },
        },
        {
          path: '/inventario/:slug/nuevo',
          component: { template: '<p>new</p>' },
        },
        { path: '/inventario/:slug', component: DocumentosList },
        {
          path: '/inventario/:slug/:name',
          component: { template: '<p>r</p>' },
        },
      ],
    })
    router.push(path)
    await router.isReady()
    root = document.createElement('div')
    document.body.appendChild(root)
    app = createApp({ template: '<RouterView />' })
    app.use(router)
    app.config.globalProperties.__ = (text) => text
    app.mount(root)
    await settle()
    return router
  }

  async function openAcciones() {
    const bolt = root.querySelector('[data-testid="documentos-acciones"]')
    bolt.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    bolt.click()
    for (let i = 0; i < 50; i++) {
      await settle(1)
      if (document.querySelector('[data-testid="acciones"]')) return
    }
  }

  const accion = (key) => document.querySelector(`[data-accion="${key}"]`)

  describe('the bolt on a list', () => {
    it('starts a traspaso with its type already picked', async () => {
      setWidth(400)
      const router = await mount('/inventario/entradas')
      // The bolt replaces the sort and select icons in the bar.
      expect(root.querySelector('[aria-label="Ordenar"]')).toBeNull()
      expect(root.querySelector('[aria-label="Seleccionar"]')).toBeNull()
      await openAcciones()
      expect(document.body.textContent).toContain('Entradas y traspasos')
      accion('crear:traspaso').click()
      await settle()
      expect(router.currentRoute.value.fullPath).toBe(
        '/inventario/entradas/nuevo?stock_entry_type=Material+Transfer',
      )
    })

    it('reads as rows in words: no group headings, no glosses, a hairline between groups', async () => {
      setWidth(400)
      await mount('/inventario/entradas')
      await openAcciones()
      const panel = document.querySelector('[data-testid="acciones"]')
      const groups = panel.querySelectorAll('[data-acciones-group]')
      expect([...groups].map((g) => g.dataset.accionesGroup)).toEqual([
        'crear',
        'atajos',
        'lista',
      ])
      // The titles name the groups for readers; nothing on screen says them.
      expect(groups[2].getAttribute('aria-label')).toBe('Esta lista')
      for (const heading of ['Crear', 'Ir a', 'Esta lista'])
        expect(
          [...panel.querySelectorAll('p, h2, h3')].map((el) =>
            el.textContent.trim(),
          ),
        ).not.toContain(heading)
      expect(panel.querySelectorAll('hr')).toHaveLength(2)
      expect(accion('crear:entrada').getAttribute('title')).toBeNull()
      const line = (key) =>
        accion(key).querySelectorAll('[data-ui-list-row-title] ~ span').length
      expect(accion('movimientos').textContent.trim()).toBe('Movimientos')
      expect(line('movimientos')).toBe(0)
      expect(line('seleccionar')).toBe(0)
      // Ordenar keeps its state: the sort the list is in.
      expect(line('ordenar')).toBe(1)
    })

    it('holds the open bolt with the kit layer, never a fill of its own', async () => {
      await mount('/inventario/entradas')
      await openAcciones()
      const bolt = root.querySelector('[data-testid="documentos-acciones"]')
      expect(bolt.getAttribute('aria-expanded')).toBe('true')
      expect(bolt.className).toContain(
        'bg-[image:linear-gradient(color-mix(in_srgb,currentColor_12%,transparent)_0_0)]',
      )
      expect(bolt.className).not.toMatch(/(?<![\w-])bg-surface-/)
    })

    it('sorts from the dropdown and starts selecting from the menu', async () => {
      const router = await mount('/inventario/entradas')
      await openAcciones()
      accion('ordenar').click()
      await settle()
      document.querySelector('[data-accion-option="total_amount desc"]').click()
      await settle()
      expect(router.currentRoute.value.query.orden).toBe('total_amount desc')
      expect(api.docApi).toHaveBeenLastCalledWith(
        'rows',
        expect.objectContaining({ order_by: 'total_amount desc' }),
      )

      await openAcciones()
      accion('seleccionar').click()
      await settle()
      expect(
        root.querySelectorAll('[data-testid="documentos-row-check"]'),
      ).toHaveLength(1)
    })
  })
})

// An unknown /documentos/:slug (an old or mistyped link) says the list does not exist and
// leads back to the hub; it never asks the server for an empty doctype (lab: «Internal
// Server Error» on /documentos/compras before).
describe('documentosListMissing', () => {
  let app, root

  afterEach(() => {
    app?.unmount()
    root?.remove()
    api.docApi.mockReset()
  })

  async function mount(path) {
    const router = createRouter({
      history: createMemoryHistory('/crm'),
      routes: [
        {
          path: '/documentos',
          name: 'Documentos',
          component: { template: '<p>hub</p>' },
        },
        { path: '/documentos/:slug', component: DocumentosList },
      ],
    })
    router.push(path)
    await router.isReady()
    root = document.createElement('div')
    document.body.appendChild(root)
    app = createApp({ template: '<RouterView />' })
    app.use(router)
    app.config.globalProperties.__ = (text) => text
    app.mount(root)
    for (let i = 0; i < 4; i++) {
      await new Promise((done) => setTimeout(done, 0))
      await nextTick()
    }
    return router
  }

  describe('an unknown documentos list', () => {
    it('says so, calls nothing and goes back to the hub', async () => {
      const router = await mount('/documentos/compras')
      expect(root.textContent).toContain('Esta lista no existe')
      expect(root.textContent).not.toContain('Cargando')
      expect(api.docApi).not.toHaveBeenCalled()
      const button = [...root.querySelectorAll('button')].find((b) =>
        b.textContent.includes('Ir a Documentos'),
      )
      button.click()
      await new Promise((done) => setTimeout(done, 0))
      expect(router.currentRoute.value.path).toBe('/documentos')
    })
  })
})

// A new draft opened from a queue with the shell's return protocol (Gastos
// «Nueva factura» passes return_to/return_label): the arrow says «Volver a
// Gastos» and goes there, and the saved draft returns there with done=…
// instead of opening the record. Without return_to the record opens as before.
describe('documentoNuevoReturn', () => {
  const SAVED = {
    doctype: 'Purchase Invoice',
    name: 'ACC-PINV-2026-00009',
    docstatus: 0,
    slug_hint: 'facturas-proveedor',
  }

  const answers = {
    form: {
      fields: [
        { fieldname: 'bill_no', label: 'Número', fieldtype: 'Data', reqd: 0 },
      ],
      items: null,
    },
    draft: { doc: {}, title: '' },
    save: SAVED,
  }

  let app, root

  afterEach(() => {
    app?.unmount()
    root?.remove()
    api.docApi.mockReset()
  })

  const flush = async () => {
    for (let i = 0; i < 6; i++) {
      await new Promise((done) => setTimeout(done, 0))
      await nextTick()
    }
  }

  // The form loads its profile with a dynamic import: under a full parallel run
  // that takes longer than a few ticks, so wait for the button itself.
  async function createButton() {
    for (let i = 0; i < 300; i++) {
      const button = root.querySelector('[data-testid="documentos-create"]')
      if (button) return button
      await new Promise((done) => setTimeout(done, 10))
    }
    throw new Error('the draft form never loaded')
  }

  async function mount(path) {
    api.docApi.mockImplementation(async (method) => answers[method])
    const page = { template: '<p>page</p>' }
    const router = createRouter({
      history: createMemoryHistory('/crm'),
      routes: [
        { path: '/documentos/:slug/nuevo', component: DocumentoNuevo },
        { path: '/documentos/:slug', component: page },
        { path: '/gastos', name: 'Gastos', component: page },
        { path: '/gastos/factura/:name', component: page },
      ],
    })
    router.push(path)
    await router.isReady()
    root = document.createElement('div')
    document.body.appendChild(root)
    app = createApp({ template: '<RouterView />' })
    app.use(router)
    app.config.globalProperties.__ = (text, values) =>
      String(text).replace(/{(\d+)}/g, (m, i) => values?.[i] ?? m)
    app.mount(root)
    await flush()
    return router
  }

  const FROM_GASTOS =
    '/documentos/facturas-proveedor/nuevo?return_to=%2Fcrm%2Fgastos%3Fsegment%3Dpor-registrar&return_label=Gastos'

  describe('a new draft opened from a queue', () => {
    it('says «Volver a Gastos» and the arrow goes back to that queue', async () => {
      const router = await mount(FROM_GASTOS)
      const back = root.querySelector('[data-appbar-back]')
      expect(back.getAttribute('aria-label')).toBe('Back to Gastos')
      back.click()
      await flush()
      expect(router.currentRoute.value.path).toBe('/gastos')
      expect(router.currentRoute.value.query).toEqual({
        segment: 'por-registrar',
      })
    })

    it('saves the draft and returns to the queue, saying which draft', async () => {
      const router = await mount(FROM_GASTOS)
      const push = vi.spyOn(router, 'push')
      const replace = vi.spyOn(router, 'replace')
      const create = await createButton()
      create.click()
      await flush()
      expect(api.docApi).toHaveBeenCalledWith(
        'save',
        expect.objectContaining({ doctype: 'Purchase Invoice' }),
      )
      expect(router.currentRoute.value.path).toBe('/gastos')
      expect(router.currentRoute.value.query).toEqual({
        segment: 'por-registrar',
        done: 'Purchase Invoice:ACC-PINV-2026-00009',
      })
      // The form leaves history: back from the queue does not reopen a blank form.
      expect(replace).toHaveBeenCalledTimes(1)
      expect(push).not.toHaveBeenCalled()
    })

    it('without a return, the saved draft opens its record as before', async () => {
      const router = await mount('/documentos/facturas-proveedor/nuevo')
      expect(
        root.querySelector('[data-appbar-back]').getAttribute('aria-label'),
      ).toBe('Volver')
      const create = await createButton()
      create.click()
      await flush()
      expect(router.currentRoute.value.path).toBe(
        '/gastos/factura/ACC-PINV-2026-00009',
      )
    })

    it('with ?abrir=1 (Hoy’s «Nueva venta») the draft opens on its record to be confirmed there', async () => {
      const router = await mount(
        '/documentos/facturas-proveedor/nuevo?abrir=1&return_to=%2Fcrm%2Fhoy&return_label=Hoy',
      )
      const create = await createButton()
      create.click()
      await flush()
      expect(router.currentRoute.value.path).toBe(
        '/gastos/factura/ACC-PINV-2026-00009',
      )
    })

    it('ignores a return target outside the shell', async () => {
      const router = await mount(
        '/documentos/facturas-proveedor/nuevo?return_to=https%3A%2F%2Fevil.invalid%2Fx&return_label=Gastos',
      )
      expect(
        root.querySelector('[data-appbar-back]').getAttribute('aria-label'),
      ).toBe('Volver')
      const create = await createButton()
      create.click()
      await flush()
      expect(router.currentRoute.value.path).toBe(
        '/gastos/factura/ACC-PINV-2026-00009',
      )
    })
  })

  describe('who a new draft is for', () => {
    it('names the party only on a mapped draft, never ERPNext’s blank title', async () => {
      answers.draft = { doc: {}, title: 'Salida' }
      await mount('/documentos/facturas-proveedor/nuevo')
      await createButton()
      expect(root.textContent).not.toContain('Para Salida')
      app.unmount()
      root.remove()

      answers.draft = { doc: {}, title: 'Acme' }
      await mount(
        '/documentos/facturas-proveedor/nuevo?origen=Purchase+Order&desde=PO-1&con=purchase_invoice',
      )
      await createButton()
      expect(root.textContent).toContain('Para Acme')
      answers.draft = { doc: {}, title: '' }
    })
  })
})

// Contacto's Actividad (E3) reads the one timeline API, once per record version.
describe('documentosTimeline', async () => {
  const { loadTimeline } = await import('@/components/documentos/timeline')

  describe('loadTimeline', () => {
    beforeEach(() => call.mockReset())

    it('asks the timeline API for the record and shares the answer per version', async () => {
      call.mockResolvedValue({ events: [{ kind: 'create', who: 'Ana' }] })
      const first = await loadTimeline(
        'Contact',
        'Ana Pérez',
        '2026-10-24 10:00:00',
      )
      const again = await loadTimeline(
        'Contact',
        'Ana Pérez',
        '2026-10-24 10:00:00',
      )
      expect(first.events[0].who).toBe('Ana')
      expect(again).toBe(first)
      expect(call).toHaveBeenCalledTimes(1)
      expect(call).toHaveBeenCalledWith('crm.api.documentos.timeline', {
        doctype: 'Contact',
        name: 'Ana Pérez',
      })
    })

    it('asks again after a save (new modified) and after a failure', async () => {
      call.mockRejectedValueOnce(new Error('403'))
      await expect(
        loadTimeline('Contact', 'Beto', '2026-10-24 10:00:00'),
      ).rejects.toThrow('403')
      call.mockResolvedValue({ events: [] })
      await loadTimeline('Contact', 'Beto', '2026-10-24 10:00:00')
      await loadTimeline('Contact', 'Beto', '2026-10-24 10:05:00')
      expect(call).toHaveBeenCalledTimes(3)
    })
  })
})
