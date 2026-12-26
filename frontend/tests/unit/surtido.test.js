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
import {
  budgetShare,
  buildChanges,
  closeSpecs,
  lineMeta,
  missingGroups,
  readyRows,
} from '@/utils/surtido'
import {
  canPlan,
  DEFAULT_ASK,
  parseFocus,
  planArgs,
  printedText,
  saveAsk,
  savedAsk,
  settingsChanged,
  underMinimum,
} from '@/utils/surtidoAsk'
import { createApp, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import CompraSurtido from '@/pages/CompraSurtido.vue'
import { builds } from '@/composables/useArmarPedido'
import { loadAssistant } from '@/components/assistant/assistantDoor'
import { saveCart, savedCart } from '@/utils/surtidoShop'
import { useStubs } from './helpers/mockSwitch.js'

vi.mock('frappe-ui', async () =>
  (await import('./helpers/frappeUi.js')).frappeUi([
    'call',
    'getConfig',
    'setConfig',
    'toast',
  ]),
)

const state = vi.hoisted(() => ({ answers: {}, calls: [] }))

vi.mock('@/composables/useCompras', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      surtidoInicio: async (importOriginal) => {
        const actual = await importOriginal()
        return {
          ...actual,
          comprasApi: vi.fn(async (method, args) => {
            const name = method.split('.').pop()
            state.calls.push([name, args])
            const answer = state.answers[name]
            return typeof answer === 'function' ? answer(args) : answer ?? {}
          }),
        }
      },
      surtidoPage: async (importOriginal) => {
        const actual = await importOriginal()
        return {
          ...actual,
          comprasApi: vi.fn(async (method, args) => {
            state2.calls.push([method, args])
            if (method.endsWith('.bootstrap'))
              return { enabled: true, catalogs: state2.catalogs, pedidos: [] }
            if (method.endsWith('.plan_page'))
              return { id: args.plan, lines: [], total: 0, owner: false }
            return {}
          }),
        }
      },
    },
    importOriginal,
  ),
)

const state2 = vi.hoisted(() => ({ catalogs: [], calls: [] }))

describe('surtido', () => {
  beforeAll(() => useStubs('surtido'))

  const here = dirname(fileURLToPath(import.meta.url))

  const plan = {
    budget: 20000,
    total: 15000,
    lines: [
      { line: 'L1', qty: 18, colour: 'Negro' },
      { line: 'L2', qty: 3, colour: 'Azul' },
      { line: 'L3', qty: 5, colour: '' },
    ],
    left_out: [{ line: 'L9', qty: 0, suggested: 4 }],
  }

  describe('surtido plan corrections', () => {
    it('turns edits into remove / qty / colour / add changes', () => {
      const changes = buildChanges(
        plan,
        {
          L1: { qty: 10 },
          L2: { remove: true, qty: 7 },
          L3: { qty: 5, colour: 'Rojo' },
        },
        { L9: 4, NOPE: 2 },
      )
      expect(changes).toEqual([
        { op: 'qty', line: 'L1', qty: 10 },
        { op: 'remove', line: 'L2' },
        { op: 'colour', line: 'L3', colour: 'Rojo' },
        { op: 'add', line: 'L9', qty: 4 },
      ])
    })

    it('ignores no-op and invalid edits', () => {
      expect(
        buildChanges(plan, { L1: { qty: 18 }, L2: { qty: 0 } }, { L9: 0 }),
      ).toEqual([])
      expect(buildChanges(null, { L1: { qty: 2 } })).toEqual([])
    })

    it('budget bar stays within 0–100', () => {
      expect(budgetShare(plan)).toBe(75)
      expect(budgetShare({ budget: 100, total: 130 })).toBe(100)
      expect(budgetShare({ budget: 0, total: 5 })).toBe(0)
    })

    it('a plan line says its code, model and colour once, with commas', () => {
      expect(
        lineMeta({
          name: 'Display Samsung A16 5G negro',
          code: 'PF-A165G',
          model: 'Galaxy A16 5G',
          colour: 'negro',
        }),
      ).toBe('PF-A165G, Galaxy A16 5G')
      expect(lineMeta({ name: 'PF-IP11', code: 'PF-IP11' })).toBe('')
      expect(lineMeta({ name: 'Mica', model: 'iPhone 11' })).toBe('iPhone 11')
    })

    it('create-items rows need batches and serials said for every row', () => {
      expect(readyRows([3], { 3: '1' }, {})).toEqual({ ok: false, rows: [] })
      expect(readyRows([], {}, {}).ok).toBe(false)
      expect(readyRows([3, 4], { 3: '1', 4: '0' }, { 3: '0', 4: '1' })).toEqual(
        {
          ok: true,
          rows: [
            { index: 3, has_batch: true, has_serial: false },
            { index: 4, has_batch: false, has_serial: true },
          ],
        },
      )
    })
  })

  describe('the items the close creates', () => {
    const items = [
      {
        catalogo_linea: 'L1',
        name: 'SAMSUNG A07 64GB/4GB NACIONAL',
        section: 'CELULARES',
        has_serial_default: true,
        group_missing: false,
      },
      {
        catalogo_linea: 'L2',
        name: 'HP 15-FD',
        section: 'LAPTOP',
        has_serial_default: false,
        group_missing: true,
      },
    ]

    it('answers serials from the section unless the owner said, and no batches by default', () => {
      expect(closeSpecs(items)).toEqual({
        L1: { has_serial: true, has_batch: false },
        L2: { has_serial: false, has_batch: false },
      })
      expect(closeSpecs(items, { L2: '1' }, { L1: '0' })).toEqual({
        L1: { has_serial: false, has_batch: false },
        L2: { has_serial: false, has_batch: true },
      })
      expect(closeSpecs([{ name: 'no line' }])).toEqual({})
    })

    it('names the items whose section has no product type', () => {
      expect(missingGroups(items)).toEqual(['HP 15-FD'])
      expect(missingGroups([])).toEqual([])
    })

    it('the page sends the specs with the close and holds it while a section lacks a type', () => {
      const page = readFileSync(
        resolve(here, '../../src/pages/CompraSurtido.vue'),
        'utf8',
      )
      expect(page).toContain(
        "act('close', 'close', { specs: JSON.stringify(specs) }, (out) => {",
      )
      expect(page).toContain(
        ':disabled="busy === \'close\' || Boolean(firstMissing)"',
      )
      expect(page).toContain('data-testid="surtido-new-items"')
    })
  })

  describe('surtido strings (es-MX)', () => {
    const po = readFileSync(resolve(here, '../../../crm/locale/es.po'), 'utf8')
    const page = [
      '../../src/pages/CompraSurtido.vue',
      '../../src/pages/Compras.vue',
      '../../src/components/compras/SurtidoTienda.vue',
      '../../src/components/compras/SurtidoProducto.vue',
      '../../src/utils/surtidoShop.js',
    ]
      .map((p) => readFileSync(resolve(here, p), 'utf8'))
      .join('\n')
    // trailing comma allowed: prettier wraps the long sentences
    const CALL =
      /\b__\(\s*(['"])((?:\\.|(?!\1).)*)\1\s*,\s*(?:null|undefined|\[[^\]]*\]|[\w.$]+)\s*,\s*'Surtido'\s*,?\s*\)/g
    const calls = [...page.matchAll(CALL)].map((m) => m[2])

    it('every Surtido call is a literal the check can read', () => {
      expect(calls.length).toBe(
        (page.match(/'Surtido'\s*,?\s*\)/g) || []).length,
      )
      expect(calls.length).toBeGreaterThan(100)
    })

    it('every Surtido msgid has its es-MX entry', () => {
      const esc = (s) =>
        s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/"/g, '\\\\"')
      const missing = calls.filter(
        (id) =>
          !new RegExp(
            `msgctxt "Surtido"\\nmsgid "${esc(id)}"\\nmsgstr "[^"]+"`,
          ).test(po),
      )
      expect(missing).toEqual([])
    })

    it('keeps the reviewed words', () => {
      for (const [id, es] of [
        ['Restock from a list', 'Surtir desde una lista'],
        [
          'Approve: draft order to the supplier',
          'Aprobar: pedido en borrador al proveedor',
        ],
        ['The supplier did not send ({0})', 'El proveedor no surtió ({0})'],
        ['p. {0}', 'pág. {0}'],
      ])
        expect(po).toContain(`msgctxt "Surtido"\nmsgid "${id}"\nmsgstr "${es}"`)
    })
  })

  describe('surtido supplier pickers', () => {
    const page = readFileSync(
      resolve(here, '../../src/pages/CompraSurtido.vue'),
      'utf8',
    )

    it('search through Surtido, which asks for the owner rather than the right to buy', () => {
      const loads = [...page.matchAll(/:load="\(q\) => (\w+)\('suppliers'/g)]
      expect(loads.map((m) => m[1])).toEqual(['call', 'call'])
      expect(page).toContain("const API = 'doco.workspaces.sourcing.'")
    })
  })
})

describe('surtidoAsk', () => {
  beforeAll(() => useStubs('surtidoAsk'))

  describe('the models first, in the owner words', () => {
    it('reads the pieces after a model', () => {
      expect(parseFocus('SM A16 (2), SM A27 1, iPhone 16 x3')).toEqual({
        models: ['SM A16', 'SM A27', 'iPhone 16'],
        qty: { 'SM A16': 2, 'SM A27': 1, 'iPhone 16': 3 },
      })
    })

    it('keeps a model number as the name', () => {
      expect(parseFocus('iPhone 16, Note 80, Moto G06')).toEqual({
        models: ['iPhone 16', 'Note 80', 'Moto G06'],
        qty: {},
      })
      expect(parseFocus('iPhone 16 2').qty).toEqual({ 'iPhone 16': 2 })
    })

    it('ignores blanks and repeats', () => {
      expect(parseFocus(' , A07,,A07 ;').models).toEqual(['A07'])
    })
  })

  describe('the plan request', () => {
    const ask = {
      ...DEFAULT_ASK,
      budget: '41300',
      marks: ['Pay Joy'],
      section: 'Telefonía',
      item_group: 'Celulares',
      focus: 'A16 2, A27 1',
    }

    it('sends the marks, the section, the group and the pieces named', () => {
      const args = planArgs(ask, 'cat-1')
      expect(args.budget).toBe(41300)
      expect(JSON.parse(args.marks)).toEqual(['Pay Joy', 'Telefonía'])
      expect(args.item_group).toBe('Celulares')
      expect(JSON.parse(args.focus)).toEqual(['A16', 'A27'])
      expect(JSON.parse(args.changes)).toEqual([
        { op: 'qty', match: 'A16', qty: 2 },
        { op: 'qty', match: 'A27', qty: 1 },
      ])
      expect([args.low_stock, args.new_models, args.missing]).toEqual([1, 1, 0])
    })

    it('leaves out what was not asked', () => {
      const args = planArgs({ ...DEFAULT_ASK, budget: 5000 }, 'cat-1')
      expect([args.marks, args.focus, args.changes, args.terms]).toEqual([
        '',
        '',
        '',
        '',
      ])
    })

    it('plans only a list with products and a budget', () => {
      expect(canPlan(ask, { lines: 88 })).toBe(true)
      expect(canPlan({ ...ask, budget: '' }, { lines: 88 })).toBe(false)
      expect(canPlan(ask, { lines: 0 })).toBe(false)
    })

    it('counts the settings that differ from the usual ones', () => {
      expect(settingsChanged(DEFAULT_ASK)).toBe(0)
      expect(
        settingsChanged({ ...DEFAULT_ASK, months: 6, missing: true }),
      ).toBe(2)
    })

    it('remembers the request per list', () => {
      const store = new Map()
      const storage = {
        getItem: (k) => store.get(k) ?? null,
        setItem: (k, v) => store.set(k, v),
      }
      saveAsk('cat-1', ask, storage)
      expect(savedAsk('cat-1', storage).marks).toEqual(['Pay Joy'])
      expect(savedAsk('cat-2', storage)).toBeNull()
    })
  })

  describe('a plan line', () => {
    it('says what the list printed, with commas, without repeating the name', () => {
      expect(
        printedText({
          name: 'SAMSUNG A27 5G',
          printed: ['LATIN', '128GB/6GB', 'Pay Joy', '5G'],
        }),
      ).toBe('LATIN, 128GB/6GB, Pay Joy')
    })

    it('knows a price that asks for more pieces', () => {
      expect(underMinimum({ qty: 3, min_qty: 10 })).toBe(true)
      expect(underMinimum({ qty: 12, min_qty: 10 })).toBe(false)
      expect(underMinimum({ qty: 1, min_qty: 1 })).toBe(false)
    })
  })
})

// Surtido opens on its start: the drop for a new list, the saved lists and the
// orders made from them. A row continues it, «⋯» copies it to start another
// order (the cart goes with a list's copy) or deletes it while it is a draft;
// what cannot be done says why. Nothing opens by itself.
describe('surtidoInicio', () => {
  beforeAll(() => useStubs('surtidoInicio'))

  const READ = {
    name: 'cat-nov',
    title: 'Perfeccel noviembre',
    supplier: 'PERFECCEL',
    status: 'Listo',
    page_count: 2,
    lines: 88,
    modified: '2026-11-11 10:00:00',
    orders: [{ name: 'ped-1', status: 'Borrador' }],
    blocks: { delete: null, duplicate: null },
  }

  const SENT = {
    name: 'cat-oct',
    title: 'Perfeccel octubre',
    supplier: 'PERFECCEL',
    status: 'Listo',
    page_count: 1,
    lines: 40,
    modified: '2026-10-11 10:00:00',
    orders: [{ name: 'ped-0', status: 'Enviado' }],
    blocks: {
      delete:
        'Ya hay un pedido enviado de esta lista (ped-0); se queda para el historial.',
      duplicate: null,
    },
  }

  const DRAFT = {
    name: 'ped-1',
    supplier: 'PERFECCEL',
    status: 'Borrador',
    ceiling: 41300,
    lines: 12,
    lists: ['cat-nov'],
    modified: '2026-11-11 11:00:00',
    blocks: { delete: null, duplicate: null },
  }

  let app, root, router

  const settle = async () => {
    for (let i = 0; i < 6; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  beforeEach(() => {
    window.__ = (text, values) =>
      String(text).replace(/{(\d+)}/g, (match, i) => values?.[i] ?? match)
    localStorage.clear()
    state.calls.length = 0
    state.answers = {
      bootstrap: () => ({
        enabled: true,
        owner: true,
        catalogs: [READ, SENT],
        pedidos: [DRAFT],
      }),
    }
  })

  // CompraSurtido hands its screen to the assistant through a lazy import: the
  // file waits for it, so it never loads after the environment is torn down
  afterAll(() => loadAssistant().catch(() => {}))

  afterEach(() => {
    app?.unmount()
    root?.remove()
    document.body.innerHTML = ''
  })

  async function mount(query = '') {
    router = createRouter({
      history: createMemoryHistory(),
      routes: [
        {
          path: '/compras',
          name: 'Compras',
          component: { render: () => null },
        },
        ...['CompraNiveles', 'CompraLista'].map((name) => ({
          path: `/${name}/:name?`,
          name,
          component: { render: () => null },
        })),
        {
          path: '/compras/surtido',
          name: 'CompraSurtido',
          component: CompraSurtido,
        },
      ],
    })
    router.push(`/compras/surtido${query}`)
    await router.isReady()
    root = document.createElement('div')
    document.body.appendChild(root)
    app = createApp(CompraSurtido)
    app.config.globalProperties.__ = window.__
    app.use(router)
    app.mount(root)
    await settle()
  }

  const called = (name) => state.calls.filter(([method]) => method === name)

  const row = (name) =>
    root.querySelector(
      `[data-inicio-lista="${name}"], [data-inicio-pedido="${name}"]`,
    )

  async function more(name) {
    row(name).querySelector('[data-testid="inicio-mas"]').click()
    await settle()
  }

  const action = (key) =>
    document.querySelector(`[data-inicio-accion="${key}"]`)

  describe('Surtido’s start', () => {
    it('opens on the start, never on a list by itself', async () => {
      await mount()
      expect(root.querySelector('[data-testid="surtido-actual"]')).toBeNull()
      expect(root.querySelector('[data-testid="surtido-drop"]')).not.toBeNull()
      const start = root.querySelector('[data-testid="surtido-inicio"]')
      expect(start.textContent).toContain('Perfeccel noviembre')
      expect(start.textContent).toContain('Perfeccel octubre')
      expect(row('ped-1').textContent).toContain('12 products')
      expect(row('ped-1').textContent).not.toContain('ped-1')
      expect(called('catalog_lines')).toHaveLength(0)
    })

    it('a list opens by the address, and «All lists» comes back', async () => {
      await mount()
      row('cat-nov').querySelector('[data-testid="inicio-abrir"]').click()
      await settle()
      expect(router.currentRoute.value.query).toEqual({ catalogo: 'cat-nov' })
      expect(
        root.querySelector('[data-testid="surtido-actual"]'),
      ).not.toBeNull()
      expect(root.querySelector('[data-testid="surtido-inicio"]')).toBeNull()

      root.querySelector('[data-testid="surtido-cambiar"]').click()
      await settle()
      expect(router.currentRoute.value.query).toEqual({})
      expect(root.querySelector('[data-testid="surtido-actual"]')).toBeNull()
      expect(
        root.querySelector('[data-testid="surtido-inicio"]'),
      ).not.toBeNull()
    })

    it('a copy of a list carries its cart, product by product', async () => {
      saveCart('cat-nov', { 'line-a': 3, 'line-b': 1 })
      state.answers.duplicate_catalog = {
        catalog: 'cat-copy',
        title: 'Perfeccel noviembre (copia)',
        lines: { 'line-a': 'copy-a', 'line-b': 'copy-b' },
      }
      await mount()
      const boots = called('bootstrap').length
      await more('cat-nov')
      action('duplicar').click()
      await settle()
      expect(called('duplicate_catalog')[0][1]).toEqual({ catalog: 'cat-nov' })
      expect(savedCart('cat-copy')).toEqual({ 'copy-a': 3, 'copy-b': 1 })
      expect(savedCart('cat-nov')).toEqual({ 'line-a': 3, 'line-b': 1 })
      expect(called('bootstrap').length).toBeGreaterThan(boots)
    })

    it('a list an order was sent from says why it stays; a draft one asks first', async () => {
      state.answers.delete_catalog = { deleted: 'cat-nov', orders: ['ped-1'] }
      await mount()
      await more('cat-oct')
      expect(action('eliminar').disabled).toBe(true)
      expect(action('eliminar').textContent).toContain(
        'se queda para el historial',
      )

      await more('cat-nov')
      action('eliminar').click()
      await settle()
      expect(called('delete_catalog')).toHaveLength(0)
      const confirm = document.querySelector(
        '[data-testid="documentos-confirm"]',
      )
      expect(confirm.textContent).toContain('Delete the list')
      confirm.click()
      await settle()
      expect(called('delete_catalog')[0][1]).toEqual({ catalog: 'cat-nov' })
      expect(
        document.querySelector('[data-testid="documentos-confirm"]'),
      ).toBeNull()
    })

    it('a draft order is deleted from its row; an order opens by the address', async () => {
      state.answers.delete_pedido = { deleted: 'ped-1' }
      state.answers.pedido_state = {
        pedido: 'ped-1',
        supplier: 'PERFECCEL',
        status: 'Borrador',
        owner: true,
        ceiling: 41300,
        total: 0,
        quote_revision: 0,
        lines: [],
        pending_rows: [],
        new_items: [],
        missing: [],
      }
      await mount()
      await more('ped-1')
      action('eliminar').click()
      await settle()
      document.querySelector('[data-testid="documentos-confirm"]').click()
      await settle()
      expect(called('delete_pedido')[0][1]).toEqual({ pedido: 'ped-1' })

      row('ped-1').querySelector('[data-testid="inicio-abrir"]').click()
      await settle()
      expect(router.currentRoute.value.query).toEqual({
        paso: 'respuesta',
        pedido: 'ped-1',
      })
      expect(called('pedido_state').at(-1)[1]).toEqual({ name: 'ped-1' })
      // The reply step draws (its label once read a step that no longer exists).
      expect(root.querySelector('section[aria-label="Reply"]')).not.toBeNull()
    })
  })
})

// CompraSurtido mounted: a list with no products yet (a picture still being
// read, or one that read 0 products) opens the screen instead of a blank
// page.
describe('surtidoPage', () => {
  beforeAll(() => useStubs('surtidoPage'))

  let app, root, router

  const settle = async () => {
    for (let i = 0; i < 5; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  async function mount(query = '') {
    router = createRouter({
      history: createMemoryHistory(),
      routes: [
        {
          path: '/compras',
          name: 'Compras',
          component: { render: () => null },
        },
        {
          path: '/compras/hoy',
          name: 'CompraHoy',
          component: { render: () => null },
        },
        {
          path: '/compras/niveles',
          name: 'CompraNiveles',
          component: { render: () => null },
        },
        {
          path: '/compras/surtido',
          name: 'CompraSurtido',
          component: CompraSurtido,
        },
      ],
    })
    router.push(`/compras/surtido${query}`)
    await router.isReady()
    root = document.createElement('div')
    document.body.appendChild(root)
    const errors = []
    app = createApp(CompraSurtido)
    app.config.errorHandler = (error) => errors.push(error)
    app.config.globalProperties.__ = (text, args) =>
      String(text).replace(/\{(\d+)\}/g, (_, i) => args?.[i] ?? '')
    app.use(router)
    app.mount(root)
    await settle()
    return errors
  }

  afterEach(() => {
    app?.unmount()
    root?.remove()
    state2.calls.length = 0
  })

  describe('«Armar pedido» from Hoy', () => {
    function building(supplier) {
      const entry = { supplier, state: 'building', shown: false }
      entry.promise = new Promise((resolve, reject) =>
        Object.assign(entry, { resolve, reject }),
      )
      entry.promise.catch(() => {})
      builds.set(supplier, entry)
      return entry
    }
    afterEach(() => builds.clear())

    it('opens at the tap saying it builds the order, then shows the draft', async () => {
      window.__ = (text) => text
      const entry = building('Perfeccel')
      await mount('?armando=Perfeccel')
      expect(
        root.querySelector('[data-surtido-armando]').textContent,
      ).toContain('Building the order for Perfeccel…')
      expect(entry.shown).toBe(true)
      entry.resolve({ pedido: 'PED-0009', total: 450, notes: [] })
      await settle()
      expect(
        state2.calls.find(([method]) => method.endsWith('.pedido_state'))[1],
      ).toEqual({ name: 'PED-0009' })
      expect(root.querySelector('[data-surtido-armando]')).toBeNull()
    })

    it('a refused build goes back to Hoy, which says why', async () => {
      window.__ = (text) => text
      const entry = building('Perfeccel')
      await mount('?armando=Perfeccel')
      entry.reject(new Error('El plan no tiene líneas.'))
      await settle()
      expect(router.currentRoute.value.name).toBe('CompraHoy')
      expect(root.querySelector('[data-surtido-armando]')).toBeNull()
    })
  })

  describe('Surtido page', () => {
    it('a list with no products yet opens the screen, not a blank page', async () => {
      window.__ = (text) => text
      state2.catalogs = [
        {
          name: '9tbus8cpt9',
          title: 'Perfeccel',
          supplier: 'PERFECCEL',
          status: 'Indexado',
          page_count: 1,
          lines: 0,
          modified: '2026-11-10 18:00:00',
        },
      ]
      const errors = await mount('?catalogo=9tbus8cpt9')
      expect(errors).toEqual([])
      expect(
        root.querySelector('[data-testid="surtido-actual"]'),
      ).not.toBeNull()
      expect(root.textContent).toContain('Restock from a list')
      // no facets asked for a list with nothing to read
      expect(state2.calls.some(([method]) => method.endsWith('.facets'))).toBe(
        false,
      )
    })

    it("?plan= opens the assistant's buy plan instead of the lists", async () => {
      window.__ = (text) => text
      const errors = await mount('?plan=sp-1')
      // the plan view is its own chunk: wait for its first read
      await vi.waitFor(
        () =>
          expect(state2.calls.map(([method]) => method)).toContain(
            'doco.workspaces.surtido_plan.plan_page',
          ),
        { timeout: 15000 },
      )
      expect(errors).toEqual([])
      expect(
        state2.calls.some(([method]) => method.endsWith('.bootstrap')),
      ).toBe(false)
    })
  })
})
