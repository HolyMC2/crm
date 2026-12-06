import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import {
  canAddMore,
  isOutOfStock,
  isSelectionInvalid,
  isValidQty,
  keepSelected,
  MAX_ITEMS,
  MAX_QTY,
  quoteLineCount,
  selectedLines,
  stepQty,
} from '@/utils/itemPicker'
import {
  fold,
  isCandidate,
  queryTerms,
  rank,
  searchable,
  termPatterns,
  words,
} from '@/utils/itemRank'
import { createApp, defineComponent, h, nextTick, ref } from 'vue'
import { call } from 'frappe-ui'
import { reloadSalesSummary } from '@/composables/salesDocs'
import ItemWorkspace from '@/components/doco/inbox/ItemWorkspace.vue'
import IconPicker from '@/components/IconPicker.vue'
import { useStubs } from './helpers/mockSwitch.js'

vi.mock('frappe-ui', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      itemWorkspace: () => ({
        call: vi.fn(),
        Button: defineComponent({
          props: ['disabled', 'loading', 'icon'],
          setup:
            (p, { slots }) =>
            () =>
              h(
                'button',
                { disabled: p.disabled || p.loading },
                p.icon ? null : slots.default?.(),
              ),
        }),
        Dialog: defineComponent({
          props: ['modelValue'],
          setup:
            (p, { slots }) =>
            () =>
              p.modelValue
                ? h('div', { role: 'dialog' }, slots.default?.())
                : null,
        }),
      }),
      iconPicker: () => ({
        Popover: defineComponent({
          setup(_, { slots }) {
            const open = ref(false)
            const setOpen = (value) => (open.value = value)
            return () =>
              h('div', [
                slots.trigger?.({ open: open.value, setOpen }),
                open.value
                  ? slots.default?.({ close: () => setOpen(false) })
                  : null,
              ])
          },
        }),
      }),
    },
    importOriginal,
  ),
)

vi.mock('@/composables/salesDocs', () => ({ reloadSalesSummary: vi.fn() }))

vi.mock('vue-router', () => ({
  useRoute: () => ({ fullPath: '/inbox?deal=D1&doctype=CRM+Deal' }),
}))

vi.mock('@/components/doco/inbox/WorkspaceItemPicker.vue', () => ({
  default: defineComponent({ render: () => null }),
}))

const state = vi.hoisted(() => ({ tableLoads: 0 }))

vi.mock('gemoji', () => {
  state.tableLoads++
  return {
    gemoji: [
      {
        emoji: '😀',
        description: 'grinning face',
        names: ['grinning'],
        tags: ['smile'],
        category: 'Smileys & Emotion',
      },
      {
        emoji: '🛠️',
        description: 'hammer and wrench',
        names: ['hammer_and_wrench'],
        tags: ['tools'],
        category: 'Objects',
      },
    ],
  }
})

describe('itemPicker', () => {
  beforeAll(() => useStubs('itemPicker'))

  // { 'ITEM-1': qty, …, 'ITEM-n': qty }
  const many = (n, qty = 1) =>
    Object.fromEntries(
      Array.from({ length: n }, (_, i) => [`ITEM-${i + 1}`, qty]),
    )

  // The codes of n lines already on the draft: ['ITEM-1', …, 'ITEM-n']
  const codes = (n) => Array.from({ length: n }, (_, i) => `ITEM-${i + 1}`)

  describe('itemPicker limits', () => {
    it('caps a quote at 30 lines of up to 999 each', () => {
      expect(MAX_ITEMS).toBe(30)
      expect(MAX_QTY).toBe(999)
    })
  })

  describe('isValidQty', () => {
    it('accepts 0 to 999, fractions and numeric strings included', () => {
      for (const value of [0, 0.5, 1, 998.5, 999, '0', '0.5', '999']) {
        expect(isValidQty(value), String(value)).toBe(true)
      }
    })

    it('rejects negative, above 999 and non-finite values', () => {
      for (const value of [-1, -0.5, 999.01, 1000, NaN, Infinity, 'abc']) {
        expect(isValidQty(value), String(value)).toBe(false)
      }
    })

    it('treats an empty input as skipped, not invalid', () => {
      expect(isValidQty('')).toBe(true)
      expect(isValidQty(null)).toBe(true)
      expect(isValidQty(undefined)).toBe(true)
    })
  })

  describe('selectedLines', () => {
    it('keeps quantities above zero as numbers, in entry order', () => {
      expect(
        selectedLines({
          A: 2,
          B: 0,
          C: '',
          D: 0.5,
          E: '3',
          F: -1,
          G: NaN,
          H: null,
          I: 1000,
        }),
      ).toEqual([
        { item_code: 'A', qty: 2 },
        { item_code: 'D', qty: 0.5 },
        { item_code: 'E', qty: 3 },
        { item_code: 'I', qty: 1000 },
      ])
    })

    it('returns an empty list when nothing is entered', () => {
      expect(selectedLines({})).toEqual([])
      expect(selectedLines(undefined)).toEqual([])
    })
  })

  describe('keepSelected', () => {
    it('drops zero, empty, negative and NaN entries and keeps the rest', () => {
      expect(
        keepSelected({ A: 2, B: 0, C: '', D: -1, E: NaN, F: '0.5' }),
      ).toEqual({ A: 2, F: 0.5 })
    })

    it('keeps an out-of-range selection so Save stays blocked on it', () => {
      const kept = keepSelected({ A: 1000 })
      expect(kept).toEqual({ A: 1000 })
      expect(isSelectionInvalid(kept)).toBe(true)
    })
  })

  describe('quoteLineCount', () => {
    it('counts the new picks when the draft has no lines yet', () => {
      expect(quoteLineCount(many(3))).toBe(3)
      expect(quoteLineCount({})).toBe(0)
    })

    it('adds the picks to the lines the draft already has', () => {
      expect(quoteLineCount({ NEW: 1, 'ITEM-9': 1 }, codes(25))).toBe(26)
    })

    it('a pick of a line the draft already has adds no line', () => {
      expect(quoteLineCount({ 'ITEM-1': 4 }, codes(25))).toBe(25)
    })

    it('ignores zero, empty and negative entries', () => {
      expect(quoteLineCount({ NEW: 0, B: '', C: -2 }, codes(2))).toBe(2)
    })
  })

  describe('canAddMore', () => {
    it('allows a new line below 30 and stops at 30', () => {
      expect(canAddMore({})).toBe(true)
      expect(canAddMore(many(29))).toBe(true)
      expect(canAddMore(many(30))).toBe(false)
    })

    it('counts the lines the draft already has against the 30', () => {
      // 28 on the draft + 1 pick = 29: one more still fits.
      expect(canAddMore({ NEW: 1 }, codes(28))).toBe(true)
      // 29 on the draft + 1 pick = 30: the quote is full.
      expect(canAddMore({ NEW: 1 }, codes(29))).toBe(false)
      expect(canAddMore({}, codes(29))).toBe(true)
    })
  })

  describe('isSelectionInvalid', () => {
    it('is valid when nothing is entered', () => {
      expect(isSelectionInvalid({})).toBe(false)
    })

    it('accepts 30 items and rejects 31', () => {
      expect(isSelectionInvalid(many(30))).toBe(false)
      expect(isSelectionInvalid(many(31))).toBe(true)
    })

    it('counts the lines the draft already has', () => {
      // NEW-n are not on the draft, so each one is a new line.
      // 25 on the draft + 5 new = 30: fine. + 6 new = 31: blocked before the server does.
      const fresh = (n) =>
        Object.fromEntries(
          Array.from({ length: n }, (_, i) => [`NEW-${i + 1}`, 1]),
        )
      expect(isSelectionInvalid(fresh(5), codes(25))).toBe(false)
      expect(isSelectionInvalid(fresh(6), codes(25))).toBe(true)
    })

    it('does not count a pick of a line already on the draft', () => {
      expect(isSelectionInvalid({ 'ITEM-1': 2 }, codes(30))).toBe(false)
    })

    it('does not count zero or empty entries towards the 30', () => {
      expect(isSelectionInvalid({ ...many(30), X: 0, Y: '' })).toBe(false)
    })

    it('accepts the boundary quantities 0, 0.5 and 999', () => {
      expect(isSelectionInvalid({ A: 0, B: 0.5, C: 999, D: '' })).toBe(false)
    })

    it('rejects 1000, a negative or NaN on any row', () => {
      expect(isSelectionInvalid({ A: 1, B: 1000 })).toBe(true)
      expect(isSelectionInvalid({ A: 1, B: -1 })).toBe(true)
      expect(isSelectionInvalid({ A: 1, B: NaN })).toBe(true)
    })
  })

  describe('stepQty', () => {
    it('starts an empty row at 1', () => {
      expect(stepQty('', 1)).toBe(1)
      expect(stepQty(undefined, 1)).toBe(1)
      expect(stepQty(NaN, 1)).toBe(1)
    })

    it('steps down to 0, never below', () => {
      expect(stepQty(1, -1)).toBe(0)
      expect(stepQty(0, -1)).toBe(0)
      expect(stepQty(0.5, -1)).toBe(0)
    })

    it('keeps fractions and rounds away float noise', () => {
      expect(stepQty(0.5, 1)).toBe(1.5)
      expect(stepQty(2.3, -1)).toBe(1.3)
      expect(stepQty('1.25', 1)).toBe(2.25)
    })

    it('stays within 0..999 from an out-of-range value', () => {
      expect(stepQty(999, 1)).toBe(999)
      expect(stepQty(1000, -1)).toBe(999)
      expect(stepQty(-3, 1)).toBe(1)
    })
  })

  describe('isOutOfStock', () => {
    it('flags zero or negative stock', () => {
      expect(isOutOfStock(0)).toBe(true)
      expect(isOutOfStock(-2)).toBe(true)
    })

    it('does not flag stock on hand or a missing value', () => {
      expect(isOutOfStock(1)).toBe(false)
      expect(isOutOfStock(null)).toBe(false)
      expect(isOutOfStock(undefined)).toBe(false)
    })
  })
})

// The item ranker the shell runs on the device (utils/itemRank). Real
// catalogue names from the doco mirror: doco/docoutils/test_search.py and the
// Taller and Mercado search.spec.ts carry the same cases; change them together.
describe('itemRank', () => {
  beforeAll(() => useStubs('itemRank'))

  const ITEMS = [
    ['MOD00131', 'Pantalla iPhone XS INCELL', 'Pantallas y Displays'],
    ['MOD00135', 'Pantalla iPhone 11 INCELL', 'Pantallas y Displays'],
    ['MOD00139', 'Pantalla iPhone 12 INCELL', 'Pantallas y Displays'],
    ['MOD00154', 'Pantalla iPhone 13 PRO MAX INCELL', 'Pantallas y Displays'],
    ['MOD00148', 'Pantalla iPhone 13 INCELL', 'Pantallas y Displays'],
    ['IPN003214', 'Bateria para iPhone 13', 'Baterías'],
    ['IPN003216', 'Bateria para iPhone 13 Pro Max', 'Baterías'],
    ['IPN003215', 'Bateria para iPhone 13 Pro', 'Baterías'],
    ['IPN000180', 'Anillo Case Samsung A13 5G Azul', 'Fundas y Carcasas'],
    ['IPN002697', 'Anillo Case Redmi 13C Gris', 'Fundas y Carcasas'],
    ['IPN004713', 'Camara Trasera para IPhone XS MAX', 'Refacciones'],
    ['IPN000017', 'Cable C a C IP 1m OEM', 'Cargadores y Cables'],
    ['IPN001339', 'Adaptador para cargador Europeo', 'Cargadores y Cables'],
    ['IPN004720', 'Flex de Carga para Equipo 13', 'Refacciones'],
  ].map(([code, name, group]) => ({
    code,
    name,
    texts: `${name}\n${group}`,
    search: searchable(name, [group], [code]),
  }))

  const ranked = (query, limit) =>
    rank(ITEMS, query, (row) => row.search, limit).map((row) => row.name)

  describe('words', () => {
    it('splits glued model numbers and suffixes', () => {
      expect(words('iPhone13ProMax')).toEqual(['iphone', '13', 'pro', 'max'])
      expect(words('Redmi Note 13Pro+')).toEqual(['redmi', 'note', '13', 'pro'])
    })
    it('keeps short model codes whole', () => {
      expect(words('Samsung A13 5G / G13')).toEqual([
        'samsung',
        'a13',
        '5g',
        'g13',
      ])
    })
    it('folds accents', () => {
      expect(words('Batería Cámara')).toEqual(['bateria', 'camara'])
    })
  })

  describe('queryTerms', () => {
    it('joins a lone letter to the following number', () => {
      expect(queryTerms('sam a 13')).toEqual([['sam'], ['a13']])
    })
    it('lists stems and aliases as alternatives', () => {
      expect(queryTerms('fundas sm')).toEqual([
        ['fundas', 'funda'],
        ['sm', 'samsung'],
      ])
    })
  })

  describe('rank', () => {
    it('never matches a model number inside codes or other words', () => {
      // The technician's report: «ip 13» listed XS/11/12 screens through MOD0013x
      // codes, «Samsung A13» and «Redmi 13C» through substrings.
      expect(ranked('ip 13')).toEqual([
        'Pantalla iPhone 13 INCELL',
        'Bateria para iPhone 13',
        'Bateria para iPhone 13 Pro',
        // Equal scores keep the caller's order.
        'Pantalla iPhone 13 PRO MAX INCELL',
        'Bateria para iPhone 13 Pro Max',
      ])
    })
    it('ranks the exact model before longer variants', () => {
      expect(ranked('bateria iphone 13')).toEqual([
        'Bateria para iPhone 13',
        'Bateria para iPhone 13 Pro',
        'Bateria para iPhone 13 Pro Max',
      ])
    })
    it('matches a generic word through the group field', () => {
      expect(ranked('funda a13')).toEqual(['Anillo Case Samsung A13 5G Azul'])
    })
    it('finds an item by code fragment', () => {
      expect(ranked('4713')).toEqual(['Camara Trasera para IPhone XS MAX'])
      expect(ranked('MOD00148')).toEqual(['Pantalla iPhone 13 INCELL'])
    })
    it('needs a word start for short words', () => {
      expect(ranked('ip 13')).not.toContain('Flex de Carga para Equipo 13')
      expect(ranked('ip')).not.toContain('Adaptador para cargador Europeo')
    })
    it('uses loose matches only when nothing is strict', () => {
      expect(ranked('iphone 1')).toContain('Pantalla iPhone 11 INCELL')
      expect(ranked('cable 1')).toEqual(['Cable C a C IP 1m OEM'])
    })
    it('keeps the caller order for ties', () => {
      const rows = ['Case iPhone 13 Azul', 'Case iPhone 13 Rojo'].map(
        (name) => ({
          name,
          search: searchable(name),
        }),
      )
      expect(rank(rows, 'iphone 13')).toEqual(rows)
    })
    it('returns rows unchanged for an empty query', () => {
      expect(rank(ITEMS, '  ')).toEqual(ITEMS)
    })
    it('caps the rows', () => {
      expect(ranked('ip 13', 2)).toEqual([
        'Pantalla iPhone 13 INCELL',
        'Bateria para iPhone 13',
      ])
    })
  })

  describe('fold', () => {
    it('lowercases and drops accents, with or without them', () => {
      expect(fold('Batería CÁMARA Ñu')).toBe('bateria camara nu')
      expect(fold('Pantalla SM A05')).toBe('pantalla sm a05')
      expect(fold(null)).toBe('')
    })
  })

  // doco/docoutils/search.py term_patterns and candidate_clause: the prefilter
  // the server runs in SQL before it ranks.
  describe('the prefilter', () => {
    const candidates = (query) => {
      const patterns = termPatterns(query)
      return ITEMS.filter((row) =>
        isCandidate(patterns, fold(row.texts), fold(row.code)),
      ).map((row) => row.code)
    }
    it('a term is somewhere in a text, or starts the code', () => {
      expect(termPatterns('fundas sm a05 13')).toEqual([
        { texts: ['fundas', 'funda'], code: 'fundas', inside: false },
        { texts: ['sm', 'samsung'], code: null, inside: false },
        { texts: ['a05'], code: 'a05', inside: false },
        { texts: ['13'], code: null, inside: false },
      ])
      expect(termPatterns('4713')).toEqual([
        { texts: ['4713'], code: '4713', inside: true },
      ])
    })
    it('keeps every row rank() keeps, and the near misses it will drop', () => {
      for (const query of ['ip 13', 'bateria iphone 13', 'funda a13', '4713'])
        for (const row of rank(ITEMS, query))
          expect(candidates(query)).toContain(row.code)
      // «13» is inside «A13» and «13C»: candidates here, dropped by rank().
      expect(candidates('13')).toContain('IPN000180')
      expect(candidates('mod')).toEqual([
        'MOD00131',
        'MOD00135',
        'MOD00139',
        'MOD00154',
        'MOD00148',
      ])
      expect(candidates('4713')).toEqual(['IPN004713'])
      // A match never spans the name and the group.
      expect(candidates('incell pantallas')).toHaveLength(5)
      expect(candidates('incellpantallas')).toEqual([])
    })
  })

  // The shop's word list: doco/docoutils/test_search_synonyms_pure.py and the
  // Taller, Mercado and POS specs carry the same cases; change them together.
  describe('the shop word list', () => {
    const GROUPS = [
      ['funda', 'case', 'carcasa', 'cover', 'estuche'],
      ['mica', 'protector', 'cristal', 'templado'],
      ['bateria', 'pila'],
      ['audifonos', 'auriculares'],
      ['cargador', 'cubo'],
      ['centro carga', 'puerto carga', 'pin carga', 'conector'],
    ]
    const ROWS = [
      'Case iPhone 13',
      'Funda iPhone 13 Pro Max',
      'Funda iPhone 13',
      'Base cargador iPhone',
      'Showcase vitrina',
      'Protector cerámica Samsung A54',
      'Mica Samsung A54',
      'Auriculares Bluetooth',
      'Puerto de Carga iPhone 11',
      'Centro de carga iPhone 11',
      'Pin carga iPhone 12',
      'Batería iPhone 11',
      'Pilas AA',
    ].map((name) => ({ name, search: searchable(name), texts: fold(name) }))
    const withList = (query, synonyms = GROUPS) =>
      rank(ROWS, query, undefined, undefined, synonyms).map((row) => row.name)
    const candidates = (query) => {
      const patterns = termPatterns(query, GROUPS)
      return ROWS.filter((row) => isCandidate(patterns, row.texts, '')).map(
        (row) => row.name,
      )
    }

    it('gives a member its group', () => {
      const [term] = queryTerms('fundas', 8, GROUPS)
      expect(term.synonyms).toEqual(['case', 'carcasa', 'cover', 'estuche'])
      expect(queryTerms('fundas', 8, GROUPS)).toEqual([['fundas', 'funda']])
    })
    it('puts the typed word first', () => {
      expect(withList('funda iphone 13').slice(0, 3)).toEqual([
        'Funda iPhone 13',
        'Funda iPhone 13 Pro Max',
        'Case iPhone 13',
      ])
    })
    it('matches members as whole words only', () => {
      const found = withList('case')
      expect(found[0]).toBe('Case iPhone 13')
      expect(found).not.toContain('Base cargador iPhone')
      expect(found).not.toContain('Showcase vitrina')
      expect(withList('cristal a54')).toEqual([
        'Mica Samsung A54',
        'Protector cerámica Samsung A54',
      ])
    })
    it('finds accents, plurals and phrases', () => {
      expect(withList('audífonos')).toEqual(['Auriculares Bluetooth'])
      expect(withList('pila iphone')).toEqual(['Batería iPhone 11'])
      expect(withList('centro de carga iphone 11')).toEqual([
        'Centro de carga iPhone 11',
        'Puerto de Carga iPhone 11',
      ])
      expect(withList('puerto')).toEqual(['Puerto de Carga iPhone 11'])
      expect(withList('audifonos', null)).toEqual([])
    })
    it('the prefilter keeps every row the list finds', () => {
      for (const query of ['case', 'cristal a54', 'pila iphone', 'conector'])
        for (const name of withList(query))
          expect(candidates(query)).toContain(name)
      expect(termPatterns('puerto de carga', GROUPS)).toEqual([
        {
          texts: ['conector'],
          phrases: [
            ['puerto', 'carga'],
            ['centro', 'carga'],
            ['pin', 'carga'],
          ],
          code: null,
          inside: false,
        },
      ])
    })
  })
})

describe('itemWorkspace', () => {
  beforeAll(() => useStubs('itemWorkspace'))

  let app, root

  const settle = async () => {
    for (let i = 0; i < 8; i++) {
      await Promise.resolve()
      await nextTick()
    }
  }

  const doc = (type, name, extra = {}) => ({
    doctype: type,
    name,
    docstatus: 0,
    date: '2026-09-09 10:30:00',
    currency: 'MXN',
    grand_total: 200,
    ...extra,
  })

  const workspace = (documents = []) => ({
    documents,
    customers: ['C1'],
    customer_totals: [],
    totals: [],
    can_write: true,
    can_invoice: true,
  })

  function mount(props = {}) {
    root = document.createElement('div')
    document.body.append(root)
    app = createApp(ItemWorkspace, {
      deal: 'D1',
      doctype: 'CRM Deal',
      enabled: true,
      hasTaller: false,
      ...props,
    })
    app.config.globalProperties.__ = globalThis.__
    app.mount(root)
  }

  const button = (text) =>
    [...root.querySelectorAll('button')].find((b) =>
      b.textContent.includes(text),
    )

  beforeEach(() => {
    vi.clearAllMocks()
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
    app = null
  })

  describe('Inbox item workspace', () => {
    it('opens a repair in the same tab and other records in a new one', async () => {
      call.mockImplementation(async (method) =>
        method.endsWith('get_workspace')
          ? workspace([
              doc('Repair Order', 'RO-7'),
              doc('Payment Entry', 'PE-1'),
            ])
          : null,
      )
      mount()
      await settle()
      const link = (name) =>
        [...root.querySelectorAll('a')].find((a) =>
          a.textContent.includes(name),
        )
      expect(link('RO-7').getAttribute('href')).toMatch(
        /^\/taller\/orders\/RO-7/,
      )
      expect(link('RO-7').hasAttribute('target')).toBe(false)
      expect(link('PE-1').getAttribute('target')).toBe('_blank')
    })

    it('shows persisted ERP lines, not a chat search grid', async () => {
      call.mockImplementation(async (method) =>
        method.endsWith('get_workspace')
          ? workspace([doc('Quotation', 'Q1')])
          : {
              name: 'Q1',
              doctype: 'Quotation',
              docstatus: 0,
              currency: 'MXN',
              total: 200,
              lines: [
                {
                  name: 'L1',
                  item_name: 'Batería iPhone',
                  item_code: 'BAT1',
                  qty: 2,
                  rate: 100,
                  amount: 200,
                },
              ],
            },
      )
      mount()
      await settle()
      expect(root.textContent).toContain('Batería iPhone')
      expect(root.querySelector('table')).not.toBeNull()
      expect(button('Crear orden de venta')).toBeDefined()
      expect(button('Agregar artículos')).toBeDefined()
      expect(button('Vincular documento')).toBeDefined()
      expect(root.textContent).not.toContain('Nueva reparación')
      expect(
        call.mock.calls.some(([method]) => method.includes('catalog')),
      ).toBe(false)
    })

    it('requires explicit confirmation before accepting a quotation', async () => {
      call.mockImplementation(async (method) =>
        method.endsWith('get_workspace')
          ? workspace([doc('Quotation', 'Q1')])
          : {
              name: 'Q1',
              doctype: 'Quotation',
              docstatus: 0,
              currency: 'MXN',
              total: 200,
              lines: [{ name: 'L1', item_code: 'ITEM', qty: 2, amount: 200 }],
            },
      )
      mount()
      await settle()
      button('Crear orden de venta').click()
      await settle()
      expect(root.querySelector('[role=dialog]').textContent).toContain(
        'dejará de ser editable',
      )
      expect(
        call.mock.calls.some(([m]) => m.endsWith('accept_quotation')),
      ).toBe(false)
      button('Cancelar').click()
      await settle()
      expect(root.querySelector('[role=dialog]')).toBeNull()
    })

    it('confirms a draft sales order here before it can be invoiced', async () => {
      const modified = '2026-10-05 09:00:00.000001'
      call.mockImplementation(async (method) =>
        method.endsWith('get_workspace')
          ? workspace([doc('Sales Order', 'SO1', { modified })])
          : method.endsWith('confirm_sales_order')
            ? { sales_order: 'SO1', already: false }
            : { lines: [], name: 'SO1', doctype: 'Sales Order', docstatus: 0 },
      )
      mount()
      await settle()
      expect(button('Crear factura').disabled).toBe(true)
      // no hand-off to Desk: the next step is right here
      expect(root.textContent).not.toContain('ERP')
      button('Confirm order').click()
      await settle()
      expect(call).toHaveBeenCalledWith(
        'doco_marketing.api.sales_docs.confirm_sales_order',
        expect.objectContaining({ deal: 'D1', sales_order: 'SO1', modified }),
      )
    })

    it('keeps financial APIs out of leads and disabled tenants', async () => {
      mount({ doctype: 'CRM Lead' })
      await settle()
      expect(call).not.toHaveBeenCalled()
      expect(root.textContent).toContain('Convierte este prospecto')
      app.unmount()
      root.remove()
      app = null
      mount({ enabled: false })
      await settle()
      expect(call).not.toHaveBeenCalled()
    })

    it('hands repair intake to taller only on repair tenants that can write', async () => {
      call.mockResolvedValue(workspace())
      mount({ hasTaller: true })
      await settle()
      const link = [...root.querySelectorAll('a')].find((a) =>
        a.textContent.includes('Nueva reparación'),
      )
      const url = new URL(link.href)
      expect(url.pathname).toBe('/taller/intake')
      expect(url.searchParams.get('deal')).toBe('D1')
      expect(url.searchParams.get('return_to')).toMatch(/^\/crm\/inbox\?/)
      expect(
        new URL(url.searchParams.get('return_to'), url).searchParams.get(
          'deal',
        ),
      ).toBe('D1')
      expect(root.querySelector('[role="dialog"]')).toBeNull()
      app.unmount()
      root.remove()
      call.mockResolvedValue({ ...workspace(), can_write: false })
      mount({ hasTaller: true })
      await settle()
      expect(root.textContent).not.toContain('Nueva reparación')
    })

    it('reloads the workspace when the operator returns from taller', async () => {
      call.mockResolvedValue(workspace())
      mount({ hasTaller: true })
      await settle()
      const reads = () =>
        call.mock.calls.filter(([m]) => m.endsWith('get_workspace')).length
      expect(reads()).toBe(1)
      window.dispatchEvent(new Event('focus'))
      await settle()
      expect(reads()).toBe(2)
      app.unmount()
      root.remove()
      call.mockClear()
      mount({ hasTaller: false })
      await settle()
      window.dispatchEvent(new Event('focus'))
      await settle()
      expect(reads()).toBe(1)
    })

    it('does not let a late response paint a newly selected conversation', async () => {
      let resolveOld
      call.mockReturnValueOnce(
        new Promise((resolve) => {
          resolveOld = resolve
        }),
      )
      mount()
      await settle()
      app.unmount()
      root.remove()
      app = null
      call.mockResolvedValue(workspace())
      mount({ deal: 'D2' })
      await settle()
      resolveOld(workspace([doc('Quotation', 'OLD-PRIVATE-QUOTE')]))
      await settle()
      expect(root.textContent).not.toContain('OLD-PRIVATE-QUOTE')
      expect(reloadSalesSummary).not.toHaveBeenCalled()
    })

    it('rejects invalid quantities without calling the mutation endpoint', async () => {
      call.mockImplementation(async (method) =>
        method.endsWith('get_workspace')
          ? workspace([doc('Quotation', 'Q1')])
          : {
              name: 'Q1',
              doctype: 'Quotation',
              docstatus: 0,
              currency: 'MXN',
              total: 200,
              lines: [{ name: 'L1', item_name: 'Item', qty: 2 }],
            },
      )
      mount()
      await settle()
      const input = root.querySelector('input[type=number]')
      input.value = '-1'
      input.dispatchEvent(new Event('change'))
      await settle()
      expect(input.value).toBe('2')
      expect(
        call.mock.calls.some(([m]) => m.endsWith('update_quotation_line')),
      ).toBe(false)
    })
  })
})

// The emoji table loads when the picker opens, not when a composer mounts.
describe('iconPicker', () => {
  beforeAll(() => useStubs('iconPicker'))

  const flush = async () => {
    for (let i = 0; i < 6; i++) {
      await nextTick()
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
  }

  let app

  let root

  afterEach(() => {
    app?.unmount()
    root?.remove()
  })

  describe('IconPicker emoji table', () => {
    it('loads gemoji on the first open and offers its emojis', async () => {
      let picked = ''
      root = document.createElement('div')
      document.body.appendChild(root)
      app = createApp({
        render: () =>
          h(
            IconPicker,
            {
              modelValue: '',
              'onUpdate:modelValue': (value) => (picked = value),
            },
            {
              default: ({ togglePopover }) =>
                h('button', { id: 'open', onClick: togglePopover }, 'abrir'),
            },
          ),
      })
      app.component('Button', { template: '<button><slot /></button>' })
      app.component('FormControl', { template: '<input />' })
      app.config.globalProperties.__ = (text) => text
      app.mount(root)
      await flush()
      expect(state.tableLoads).toBe(0)

      root.querySelector('#open').click()
      await flush()
      expect(state.tableLoads).toBe(1)
      const grinning = root.querySelector('button[title="grinning face"]')
      expect(grinning).not.toBeNull()
      expect(root.textContent).toContain('Objects')

      grinning.click()
      await flush()
      expect(picked).toBe('😀')
    })
  })
})
