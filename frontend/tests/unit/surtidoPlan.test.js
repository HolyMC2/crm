import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, ref } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import {
  changedLines,
  changesOf,
  coloursText,
  filterCounts,
  followsEvent,
  modelKey,
  movedText,
  piecesOf,
  planScope,
  priceSourceText,
  removals,
  shownLines,
  stockState,
  yearChips,
} from '@/utils/surtidoPlan'
import CompraPlan from '@/pages/CompraPlan.vue'
import {
  cartFromPlan,
  cartLines,
  cartMinimums,
  cartTotals,
  categoriesOf,
  hasMark,
  pictureShop,
  saveCart,
  savedCart,
  searchMatcher,
  setPieces,
  shownRows,
  similarRows,
} from '@/utils/surtidoShop'

vi.mock('frappe-ui', async () =>
  (await import('./helpers/frappeUi.js')).frappeUi([
    'call',
    'getConfig',
    'setConfig',
    'toast',
  ]),
)

const state = vi.hoisted(() => ({ calls: [], plan: null, hold: null }))

vi.mock('@/composables/useCompras', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    comprasApi: vi.fn(async (method, args) => {
      state.calls.push([method, args])
      if (method.endsWith('.plan_page') && args.plan === 'sp-3')
        return {
          ...state.plan,
          id: 'sp-3',
          lines: [{ ...state.plan.lines[0], qty: 3 }],
        }
      if (method.endsWith('.plan_change') && state.hold) await state.hold
      if (method.endsWith('.plan_change'))
        return {
          ...state.plan,
          id: 'sp-2',
          lines: [{ ...state.plan.lines[0], qty: 7 }],
        }
      return state.plan
    }),
  }
})

// A line of a supplier's sheet lists many models, each with the colours the sheet numbers.
describe('a line with models', () => {
  const line = {
    line: 'l1',
    qty: 7,
    models: [
      {
        model: 'Samsung A07',
        qty: 5,
        colours: [
          { n: 1, name: 'negro', qty: 3 },
          { n: 2, name: '', qty: 2 },
        ],
      },
      { model: 'Samsung A17 / A26', qty: 2, colours: [] },
    ],
  }

  it('adds up what the person set on each model', () => {
    const key = modelKey(line, line.models[1])
    expect(piecesOf(line)).toBe(7)
    expect(piecesOf(line, { [key]: 4 })).toBe(9)
    expect(piecesOf({ line: 'x', qty: 3 }, { x: 1 })).toBe(1)
  })

  it('sends one model of the line, and a model at 0 is removed', () => {
    const [first, second] = line.models.map((row) => modelKey(line, row))
    expect(changesOf({ [first]: 6, [second]: 0, l2: 3 })).toEqual([
      [
        { op: 'qty', line: 'l1', match: 'Samsung A07', qty: 6 },
        { op: 'remove', line: 'l1', match: 'Samsung A17 / A26' },
        { op: 'qty', line: 'l2', qty: 3 },
      ],
    ])
  })

  it('reads the colours by their number, with their name when it is known', () => {
    expect(coloursText(line.models[0].colours)).toBe('#1 negro 3, #2 2')
    expect(coloursText()).toBe('')
  })
})

// The assistant's buy plan on its page (CompraPlan): which lines a filter
// shows, what a −/+ sends, and what the worker reads on a line.
describe('surtidoPlan', () => {
  const LINES = [
    { line: 'm:a58', model: 'OPPO A58 4G', stock: 7, moved: 6, qty: 6 },
    { line: 'm:a05', model: 'SM A05 ORI', stock: 2, moved: 4, qty: 4 },
    {
      line: 'm:edge',
      model: 'Moto Edge 50 Fusion',
      stock: 0,
      moved: 2,
      qty: 2,
    },
  ]

  describe('surtidoPlan helpers', () => {
    it('sorts a line by what is left against what the period used', () => {
      expect(LINES.map(stockState)).toEqual(['alcanzan', 'pocas', 'agotadas'])
      expect(filterCounts(LINES)).toEqual({
        todas: 3,
        agotadas: 1,
        pocas: 1,
        alcanzan: 1,
      })
      expect(shownLines(LINES, 'agotadas').map((l) => l.line)).toEqual([
        'm:edge',
      ])
      expect(shownLines(LINES, 'todas')).toHaveLength(3)
    })

    it('sends pieces per line, a line at 0 removed, in batches the server takes', () => {
      expect(changesOf({ 'm:a58': 2, 'm:a05': 0 })).toEqual([
        [
          { op: 'qty', line: 'm:a58', qty: 2 },
          { op: 'remove', line: 'm:a05' },
        ],
      ])
      const many = Object.fromEntries(
        Array.from({ length: 45 }, (_, i) => [`m:${i}`, 0]),
      )
      expect(changesOf(many).map((b) => b.length)).toEqual([40, 5])
      expect(removals(LINES.slice(0, 1))).toEqual({ 'm:a58': 0 })
    })

    it('follows a newer plan of its own chain only, and marks what changed', () => {
      const plan = { id: 'sp-2', chain: 'sp-1' }
      expect(followsEvent(plan, { chain: 'sp-1', id: 'sp-3' })).toBe(true)
      expect(followsEvent(plan, { chain: 'sp-1', id: 'sp-2' })).toBe(false)
      expect(followsEvent(plan, { chain: 'sp-9', id: 'sp-10' })).toBe(false)
      expect(followsEvent({ id: 'sp-2' }, { chain: 'sp-1', id: 'sp-3' })).toBe(
        false,
      )
      const after = [
        { line: 'm:a58', qty: 6 },
        { line: 'm:a05', qty: 2 },
        { line: 'm:new', qty: 1 },
      ]
      expect([...changedLines(LINES, after)]).toEqual(['m:a05', 'm:new'])
    })

    it('offers every year, then the last six, four and two', () => {
      expect(yearChips(new Date(2026, 10, 12))).toEqual([0, 2020, 2022, 2024])
    })

    it('says installed for a repairs plan and where the price came from', () => {
      expect(movedText({ moved: 6, moved_kind: 'installed' })).toBe('Used 6')
      expect(movedText({ moved: 6, moved_kind: 'sold' })).toBe('Sold 6')
      expect(priceSourceText({ price_source: 'compra' })).toBe('last purchase')
      expect(priceSourceText({ price_source: '' })).toBe('')
      expect(
        planScope({
          supplier: 'Perfeccel',
          installed: { from: '2026-08-15', to: '2026-11-12' },
        }),
      ).toBe('Perfeccel, installed in repairs 2026-08-15 to 2026-11-12')
    })
  })

  let app, root, router

  const settle = async () => {
    for (let i = 0; i < 6; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  async function mount(id = ref('sp-1')) {
    router = createRouter({
      history: createMemoryHistory(),
      routes: [
        {
          path: '/compras/surtido',
          name: 'CompraSurtido',
          component: { render: () => null },
        },
      ],
    })
    router.push('/compras/surtido?plan=sp-1')
    await router.isReady()
    root = document.createElement('div')
    document.body.appendChild(root)
    app = createApp({ render: () => h(CompraPlan, { id: id.value }) })
    state.socket = {
      handlers: {},
      on(event, fn) {
        this.handlers[event] = fn
      },
      off(event) {
        delete this.handlers[event]
      },
    }
    app.config.globalProperties.$socket = state.socket
    app.config.globalProperties.__ = (text, args) =>
      String(text).replace(/\{(\d+)\}/g, (_, i) => args?.[i] ?? '')
    app.use(router)
    app.mount(root)
    await settle()
  }

  afterEach(() => {
    vi.useRealTimers()
    app?.unmount()
    root?.remove()
    state.calls.length = 0
    state.hold = null
  })

  describe('Buy plan page', () => {
    it("takes the chat's newer plan of its chain in place and marks the line", async () => {
      window.__ = (text, args) =>
        String(text).replace(/\{(\d+)\}/g, (_, i) => args?.[i] ?? '')
      state.plan = {
        id: 'sp-1',
        chain: 'sp-1',
        source: 'tienda',
        total: 100,
        owner: true,
        lines: [
          {
            line: 'm:a58',
            model: 'OPPO A58 4G',
            stock: 7,
            moved: 6,
            qty: 6,
            price: 10,
            reasons: [],
            history: [],
          },
        ],
        left_out: [],
        notes: [],
        warehouses: [],
      }
      await mount()
      // another plan's chain is not this page's
      state.socket.handlers.surtido_plan({ chain: 'sp-9', id: 'sp-10' })
      await settle()
      expect(
        state.calls.filter(([m]) => m.endsWith('.plan_page')),
      ).toHaveLength(1)
      state.socket.handlers.surtido_plan({ chain: 'sp-1', id: 'sp-3' })
      await settle()
      expect(state.calls.at(-1)).toEqual([
        'doco.workspaces.surtido_plan.plan_page',
        { plan: 'sp-3' },
      ])
      expect(router.currentRoute.value.query.plan).toBe('sp-3')
      const row = root.querySelector('[data-testid="plan-linea-m:a58"]')
      expect(row.dataset.cambio).toBe('true')
      expect(row.textContent).toContain('10 after')
      app.unmount()
      app = null
      expect(state.socket.handlers.surtido_plan).toBeUndefined()
    })

    it('shows each line with its year, stock and reasons, and a + corrects the plan', async () => {
      window.__ = (text, args) =>
        String(text).replace(/\{(\d+)\}/g, (_, i) => args?.[i] ?? '')
      state.plan = {
        id: 'sp-1',
        source: 'tienda',
        supplier: 'Perfeccel',
        installed: { from: '2026-08-15', to: '2026-11-12' },
        total: 712.44,
        currency: 'MXN',
        owner: true,
        lines: [
          {
            line: 'm:a58',
            model: 'OPPO A58 4G',
            year: 2023,
            stock: 7,
            moved: 6,
            moved_kind: 'installed',
            qty: 6,
            after: 13,
            price: 118.74,
            price_source: 'compra',
            reasons: ['instalada en reparaciones 6', 'quedan 7'],
            history: [
              { date: '2026-11-02', rate: 118.74, supplier: 'Perfeccel' },
            ],
          },
        ],
        left_out: [{ name: 'Honor X7A', why: 'límite de 60 líneas por plan' }],
        notes: [],
        warehouses: [],
      }
      await mount()
      expect(state.calls[0]).toEqual([
        'doco.workspaces.surtido_plan.plan_page',
        { plan: 'sp-1' },
      ])
      const row = root.querySelector('[data-testid="plan-linea-m:a58"]')
      expect(row.textContent).toContain('OPPO A58 4G')
      expect(row.textContent).toContain('2023')
      expect(row.textContent).toContain('7 on hand, 13 after')
      expect(row.textContent).toContain('instalada en reparaciones 6; quedan 7')
      expect(row.textContent).toContain('Bought before')
      expect(root.textContent).toContain('Honor X7A')

      vi.useFakeTimers()
      row.querySelector('button[aria-label="One more"]').click()
      await nextTick()
      expect(row.textContent).toContain('14 after')
      await vi.advanceTimersByTimeAsync(500)
      vi.useRealTimers()
      await settle()
      const sent = state.calls.find(([m]) => m.endsWith('.plan_change'))
      expect(sent[1]).toEqual({
        plan: 'sp-1',
        changes: JSON.stringify([{ op: 'qty', line: 'm:a58', qty: 7 }]),
      })
      expect(router.currentRoute.value.query.plan).toBe('sp-2')
    })

    const onePlan = () => ({
      id: 'sp-1',
      chain: 'sp-1',
      source: 'tienda',
      total: 60,
      owner: true,
      lines: [
        {
          line: 'm:a58',
          model: 'OPPO A58 4G',
          stock: 7,
          moved: 6,
          qty: 6,
          price: 10,
          reasons: [],
          history: [],
        },
      ],
      left_out: [],
      notes: [],
      warehouses: [],
    })
    const changes = () =>
      state.calls.filter(([m]) => m.endsWith('.plan_change'))

    it('a + tapped just before leaving still corrects the plan, and the route stays put', async () => {
      window.__ = (text, args) =>
        String(text).replace(/\{(\d+)\}/g, (_, i) => args?.[i] ?? '')
      state.plan = onePlan()
      await mount()
      root.querySelector('button[aria-label="One more"]').click()
      await nextTick()
      expect(changes()).toHaveLength(0)
      const replace = vi.spyOn(router, 'replace')
      app.unmount()
      app = null
      await settle()
      expect(changes().map(([, args]) => args)).toEqual([
        {
          plan: 'sp-1',
          changes: JSON.stringify([{ op: 'qty', line: 'm:a58', qty: 7 }]),
        },
      ])
      // the answer names the chain's next plan; the page that left moves nothing
      expect(replace).not.toHaveBeenCalled()
    })

    it('leaving while a correction is on its way sends it once, not again', async () => {
      window.__ = (text, args) =>
        String(text).replace(/\{(\d+)\}/g, (_, i) => args?.[i] ?? '')
      state.plan = onePlan()
      let arrive
      state.hold = new Promise((resolve) => (arrive = resolve))
      await mount()
      vi.useFakeTimers()
      root.querySelector('button[aria-label="One more"]').click()
      await vi.advanceTimersByTimeAsync(500)
      vi.useRealTimers()
      expect(changes()).toHaveLength(1)
      app.unmount()
      app = null
      arrive()
      await settle()
      expect(changes().map(([, args]) => args)).toEqual([
        {
          plan: 'sp-1',
          changes: JSON.stringify([{ op: 'qty', line: 'm:a58', qty: 7 }]),
        },
      ])
    })

    it('another plan opening sends the last one its + and shows only its own lines', async () => {
      window.__ = (text, args) =>
        String(text).replace(/\{(\d+)\}/g, (_, i) => args?.[i] ?? '')
      state.plan = onePlan()
      const id = ref('sp-1')
      await mount(id)
      root.querySelector('button[aria-label="One more"]').click()
      await nextTick()
      id.value = 'sp-3'
      await settle()
      expect(changes().map(([, args]) => args.plan)).toEqual(['sp-1'])
      const row = root.querySelector('[data-testid="plan-linea-m:a58"]')
      expect(row.textContent).toContain('7 on hand, 10 after')
      expect(router.currentRoute.value.query.plan).not.toBe('sp-2')
    })
  })
})

describe('surtidoShop', () => {
  const row = (line, name, extra = {}) => ({
    line,
    name,
    model: '',
    category: 'Telefonía',
    printed: [],
    price: 1000,
    min_qty: 1,
    sold: 0,
    stock: 0,
    family: '',
    ...extra,
  })

  const ROWS = [
    row('a17', 'Samsung A17 4G', {
      model: 'A17 4G',
      family: 'samsung a17 4g',
      printed: ['Latin', 'Pay Joy'],
      sold: 8,
      stock: 0,
      price: 2879,
      min_qty: 10,
    }),
    row('a16', 'Samsung A16', {
      model: 'A16',
      family: 'samsung a16',
      printed: ['Latin'],
      sold: 26,
      stock: 3,
    }),
    row('a27t', 'Samsung A27 5G', {
      model: 'A27 5G',
      family: 'samsung a27 5g',
      printed: ['Telcel', 'Pay Joy'],
      price: 4299,
      min_qty: 10,
    }),
    row('a27l', 'Samsung A27 5G', {
      model: 'A27 5G',
      family: 'samsung a27 5g',
      printed: ['Latin', 'Pay Joy'],
      price: 4299,
      min_qty: 10,
    }),
    row('j012', 'Blu Bold Joy J012', {
      category: 'Telefonía (Económicos)',
      price: 398,
      min_qty: 20,
    }),
    row('sp52', 'Mochila SP5234', { category: 'Mochilas', price: 129 }),
  ]

  describe('the search box', () => {
    it('takes words in any order, accents aside', () => {
      expect(
        ROWS.filter(searchMatcher('latin a17')).map((r) => r.line),
      ).toEqual(['a17'])
      expect(
        ROWS.filter(searchMatcher('telefonia economicos')).map((r) => r.line),
      ).toEqual(['j012'])
    })

    it('takes a pattern between slashes', () => {
      expect(ROWS.filter(searchMatcher('/a1[67]/')).map((r) => r.line)).toEqual(
        ['a17', 'a16'],
      )
      expect(ROWS.filter(searchMatcher('/^samsung a27/')).length).toBe(2)
    })

    it('searches a broken pattern as words', () => {
      expect(ROWS.filter(searchMatcher('/a1[/')).length).toBe(0)
      expect(() => searchMatcher('/(/')).not.toThrow()
    })
  })

  describe('browsing the list', () => {
    it('names its categories in order with their counts', () => {
      expect(categoriesOf(ROWS)).toEqual([
        { value: 'Telefonía', label: 'Telefonía', count: 4 },
        {
          value: 'Telefonía (Económicos)',
          label: 'Telefonía (Económicos)',
          count: 1,
        },
        { value: 'Mochilas', label: 'Mochilas', count: 1 },
      ])
    })

    it('narrows by category, marks and the shop history together', () => {
      const lines = (f) => shownRows(ROWS, f).map((r) => r.line)
      expect(lines({ marks: ['pay joy'] })).toEqual(['a17', 'a27t', 'a27l'])
      expect(lines({ marks: ['Pay Joy', 'Latin'] })).toEqual(['a17', 'a27l'])
      expect(lines({ history: 'agotado' })).toEqual(['a17'])
      expect(lines({ history: 'vendo' })).toEqual(['a17', 'a16'])
      expect(lines({ history: 'nuevo', category: 'Telefonía' })).toEqual([
        'a27t',
        'a27l',
      ])
      expect(hasMark(ROWS[0], 'PAYJOY')).toBe(true)
    })

    it('finds similar products: the same family first, then words of the category', () => {
      expect(similarRows(ROWS, ROWS[2]).map((r) => r.line)[0]).toBe('a27l')
      expect(similarRows(ROWS, ROWS[0]).map((r) => r.line)).toContain('a16')
      expect(similarRows(ROWS, ROWS[0])).not.toContain(ROWS[0])
      expect(
        shownRows(ROWS, { similarTo: ROWS[2] }).map((r) => r.line),
      ).toEqual(expect.arrayContaining(['a27t', 'a27l']))
    })

    it('reads as a grid only when the list has pictures', () => {
      expect(pictureShop(ROWS, 0)).toBe(false)
      expect(pictureShop(ROWS, 4)).toBe(true)
    })
  })

  describe('the cart', () => {
    it('keeps pieces per line and drops a line at zero', () => {
      let cart = setPieces({}, 'a17', 2)
      cart = setPieces(cart, 'a27l', 1)
      cart = setPieces(cart, 'a27l', 0)
      expect(cart).toEqual({ a17: 2 })
    })

    it('totals lines, pieces and money in the list order', () => {
      const lines = cartLines({ a27t: 1, a17: 2 }, ROWS)
      expect(lines.map((l) => l.line)).toEqual(['a17', 'a27t'])
      expect(cartTotals(lines)).toEqual({ lines: 2, pieces: 3, total: 10057 })
    })

    it('says where a price asks for more pieces than the cart holds', () => {
      const got = cartMinimums(cartLines({ a17: 2, a27t: 1, sp52: 1 }, ROWS))
      expect(got).toHaveLength(1)
      expect(got[0]).toMatchObject({
        category: 'Telefonía',
        need: 10,
        pieces: 3,
      })
      expect(got[0].short.map((l) => l.line)).toEqual(['a17', 'a27t'])
    })

    it('fills from a suggestion and is kept per list', () => {
      expect(cartFromPlan({ lines: [{ line: 'a17', qty: 2 }] })).toEqual({
        a17: 2,
      })
      const store = new Map()
      const storage = {
        getItem: (k) => store.get(k) ?? null,
        setItem: (k, v) => store.set(k, v),
        removeItem: (k) => store.delete(k),
      }
      saveCart('cat', { a17: 2 }, storage)
      expect(savedCart('cat', storage)).toEqual({ a17: 2 })
      saveCart('cat', {}, storage)
      expect(savedCart('cat', storage)).toEqual({})
    })
  })

  describe('what the shop knows of a product', () => {
    const row = {
      price: 2879,
      sold: 8,
      stock: 0,
      selling: 3999,
      paid: { rate: 2950, date: '2026-10-02' },
      change: { kind: 'down', old_price: 2950, new_price: 2879 },
      other: { price: 2800, supplier_name: 'FixCell' },
    }

    it('reads the numbers in the order an owner decides', async () => {
      const { productFacts } = await import('@/utils/surtidoShop')
      const facts = productFacts(row)
      expect(facts.map((f) => f.label)).toEqual([
        'Sold in 12 months',
        'In stock',
        'You paid',
        'You sell it at',
        'Margin at this price',
        'Since the last list',
        'Cheaper at',
      ])
      expect(facts.find((f) => f.label === 'Margin at this price').value).toBe(
        '28%',
      )
      expect(facts.find((f) => f.label === 'Cheaper at').note).toBe('FixCell')
    })

    it('says the change, the margin and a cheaper supplier in one line', async () => {
      const { productLine, marginOf } = await import('@/utils/surtidoShop')
      expect(productLine(row)).toMatch(
        /^Down .*71, margin 28%, .*2,800.* at FixCell$/,
      )
      expect(productLine({ price: 100 })).toBe('')
      expect(marginOf(100, 0)).toBeNull()
    })
  })
})
