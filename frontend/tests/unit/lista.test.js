import {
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
  activeTier,
  belowLevel,
  canReadMore,
  changedFields,
  changeOf,
  cleanTiers,
  copyText,
  draftCounts,
  dropFiles,
  filterCounts,
  FILTERS,
  firstLines,
  formOf,
  historyModel,
  historySeries,
  isPicture,
  manualFields,
  mergeLines,
  nextTier,
  otherGap,
  promoFor,
  retireChoice,
  retireDefaults,
  rowTotal,
  specParts,
  stepQty,
  tierCells,
  toTarget,
  unitPrice,
  visibleSections,
} from '@/utils/listaPrecios'
import { addPictures, uploadPictures } from '@/utils/catalogUpload'
import { createApp, h, nextTick } from 'vue'
import { createPinia } from 'pinia'
import { RouterView, createMemoryHistory, createRouter } from 'vue-router'
import CompraLista from '@/pages/CompraLista.vue'
import ListaProveedor from '@/components/compras/lista/ListaProveedor.vue'
import PorComprarAjustes from '@/components/compras/porcomprar/PorComprarAjustes.vue'
import {
  changedLines,
  concerns,
  editorOf,
  initials,
  othersIn,
  storiesToAsk,
  storyFacts,
  storyShape,
  tellsAStory,
  viewerName,
} from '@/utils/listaVivo'
import { priceListLabel, priceListNote } from '@/utils/priceList'
import {
  changePct,
  chartModel,
  costFor,
  costLine,
  draftKey,
  historySummary,
  keepMarginPrice,
  marginPct,
  niceTicks,
  parseAmount,
  parseCsv,
  pendingLine,
  preciosHref,
  readOnlyNote,
  roundPrice,
  rulePrice,
  savePayload,
  signalChip,
  sparkPath,
  startFrom,
  toCsv,
} from '@/composables/usePrecios'
import { csvCell } from '@/utils/csv'
import {
  adoptedLevel,
  buyText,
  levelPayload,
  levelState,
  mixPresets,
  mixProblem,
  presetOf,
  toneSegments,
  visibleErp,
  visibleLevels,
} from '@/utils/niveles'
import { useStubs } from './helpers/mockSwitch.js'
import { formatCurrency } from '@/utils/tenantFormat'

const state = vi.hoisted(() => ({
  api: vi.fn(),
  toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() },
  // A chart measures its box; happy-dom has none, so a case gives it a width.
  width: 0,
}))

vi.mock('@vueuse/core', async (importOriginal) => {
  const actual = await importOriginal()
  const { ref } = await import('vue')
  return {
    ...actual,
    useElementSize: (...args) =>
      state.width
        ? { width: ref(state.width), height: ref(200) }
        : actual.useElementSize(...args),
  }
})

// The shop the boot names (tests/setup.js: pesos in Mexico), changed for one case.
async function inShop(currency, country, run) {
  const before = [window.sysdefaults, window.country_code]
  window.sysdefaults = { ...before[0], currency }
  window.country_code = country
  try {
    return await run()
  } finally {
    ;[window.sysdefaults, window.country_code] = before
  }
}

const SPANISH_MONTH = /^(ene|feb|mar|abr|may|jun|jul|ago|sept?|oct|nov|dic)$/

async function mountSized(component, props, { width = 360, router } = {}) {
  state.width = width
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp({ render: () => h(component, props) })
  app.config.globalProperties.__ = globalThis.__
  if (router) app.use(router)
  app.mount(host)
  for (let i = 0; i < 6; i++) await nextTick()
  await new Promise((resolve) => setTimeout(resolve, 0))
  await nextTick()
  return {
    host,
    done() {
      app.unmount()
      host.remove()
      state.width = 0
    },
  }
}

vi.mock('@/composables/useCompras', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      listaProveedor: async (original) => ({
        ...(await original()),
        comprasApi: (...args) => state.api(...args),
      }),
      temporadas: () => ({
        problemOf: (error) => ({
          kind: 'error',
          detail: String(error?.message),
        }),
      }),
    },
    importOriginal,
  ),
)

vi.mock('@/components/ui', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      listaProveedor: async () => {
        const { h } = await import('vue')
        return {
          BottomSheet: {
            props: ['open', 'title', 'ariaLabel'],
            setup:
              (p, { slots }) =>
              () =>
                p.open
                  ? h('div', { 'data-sheet': p.title || p.ariaLabel }, [
                      slots.default?.(),
                      slots.actions?.(),
                    ])
                  : null,
          },
          Segmented: {
            props: ['modelValue', 'options'],
            setup: () => () => null,
          },
          ChipGroup: {
            props: ['modelValue', 'options'],
            setup: () => () => null,
          },
        }
      },
      temporadas: async () => {
        const { h } = await import('vue')
        return {
          AppBar: { props: ['title'], setup: (p) => () => h('h1', p.title) },
          ListGroup: {
            setup:
              (_p, { slots }) =>
              () =>
                h('div', slots.default?.()),
          },
          EmptyState: {
            props: ['title', 'message', 'action'],
            emits: ['action'],
            setup:
              (p, { emit }) =>
              () =>
                h('div', { 'data-empty': '' }, [
                  h('p', p.title),
                  h('p', p.message),
                  p.action
                    ? h(
                        'button',
                        {
                          'data-empty-action': '',
                          onClick: () => emit('action'),
                        },
                        p.action,
                      )
                    : null,
                ]),
          },
          ListRow: {
            props: ['title', 'subtitle'],
            setup:
              (p, { slots, attrs }) =>
              () =>
                h('button', { onClick: attrs.onClick, 'data-row': '' }, [
                  h('span', p.title),
                  h('span', p.subtitle),
                  slots.trailing?.(),
                ]),
          },
          StatusChip: {
            props: ['label'],
            setup: (p) => () => h('span', p.label),
          },
          Fab: {
            props: ['label'],
            setup:
              (p, { attrs }) =>
              () =>
                h(
                  'button',
                  { 'data-fab': '', onClick: attrs.onClick },
                  p.label,
                ),
          },
          Field: {
            props: ['modelValue', 'label', 'type', 'options'],
            emits: ['update:modelValue'],
            setup:
              (p, { emit, attrs }) =>
              () =>
                h('input', {
                  ...attrs,
                  'aria-label': p.label,
                  value: p.modelValue,
                  onInput: (e) => emit('update:modelValue', e.target.value),
                }),
          },
          Switch: {
            props: ['modelValue', 'label'],
            emits: ['update:modelValue'],
            setup:
              (p, { emit, attrs }) =>
              () =>
                h('button', {
                  ...attrs,
                  type: 'button',
                  role: 'switch',
                  'aria-checked': String(Boolean(p.modelValue)),
                  onClick: () => emit('update:modelValue', !p.modelValue),
                }),
          },
          BottomSheet: {
            props: ['open', 'title'],
            setup:
              (p, { slots }) =>
              () =>
                p.open
                  ? h('section', { 'data-sheet': '' }, [
                      h('h2', p.title),
                      slots.default?.(),
                      slots.actions?.(),
                    ])
                  : null,
          },
        }
      },
      listaPagina: (original) => original(),
    },
    importOriginal,
  ),
)

vi.mock('frappe-ui', async () => {
  const base = await (
    await import('./helpers/frappeUi.js')
  ).frappeUi(['call', 'createResource', 'toast'])
  return (await import('./helpers/mockSwitch.js')).switchable(
    {
      precios: () => ({ call: vi.fn() }),
      temporadas: () => ({
        call: async (method, args) => {
          state2.calls.push([method, args])
          const answer = state2.answers[method.split('.').pop()]
          if (answer instanceof Error) throw answer
          return typeof answer === 'function' ? answer(args) : answer
        },
        toast: { success: () => {}, error: () => {} },
      }),
      listaPagina: async (original) => ({
        ...(await original()),
        toast: state.toast,
      }),
    },
    () => base,
  )
})

const state2 = vi.hoisted(() => ({ calls: [], answers: {} }))

// The price-list page names who else edits the order; no one here.
vi.mock('@/stores/users', () => ({
  usersStore: () => ({ getUser: () => null }),
}))

vi.mock('@/documentos/tools', () => ({
  BTN: { filled: 'filled', text: 'text', tonal: 'tonal', danger: 'danger' },
  ROW_OFF: 'off',
}))

// The price-list workbench (/compras/lista/:name): which lines a search, a
// filter and a section leave; the tier a quantity reaches and what the next
// one costs; the change against the previous list; the stock against the
// level; the correction form's payload; the history chart's geometry; the
// files a drop brings; and every string of the page and its sheets in es-MX.
describe('listaPrecios', () => {
  beforeAll(() => useStubs('listaPrecios'))

  const here = dirname(fileURLToPath(import.meta.url))

  const TIERS = [
    { min_qty: 1, price: 1450, label: '' },
    { min_qty: 5, price: 1400, label: 'Mayoreo' },
    { min_qty: 10, price: 1380, label: '' },
  ]

  const realme = {
    name: 'L1',
    brand: 'Realme',
    model: 'C85 Plus',
    name1: '',
    storage: '128GB',
    ram: '6GB',
    version: 'Nacional',
    nom: true,
    section: 'CELULARES',
    price: 1450,
    currency: 'MXN',
    tiers: TIERS,
    tags: ['Pay Joy'],
    item: 'ITEM-1',
    change: { kind: 'up', old_price: 1400, new_price: 1450 },
    other: {
      supplier: 'SUP-B',
      supplier_name: 'Ipsa',
      price: 1380,
      currency: 'MXN',
    },
    stock: { have: 2, ordered: 1 },
    level: { min: 3, target: 7, source: 'nivel' },
  }

  const moto = {
    name: 'L2',
    brand: 'Motorola',
    model: 'G06',
    name1: '',
    storage: '64GB',
    ram: '4GB',
    version: 'Nacional',
    nom: false,
    section: 'CELULARES',
    price: 2100,
    currency: 'MXN',
    tiers: [],
    tags: [],
    item: '',
    change: { kind: 'new', old_price: null, new_price: 2100 },
    other: null,
    stock: null,
    level: null,
  }

  const laptop = {
    name: 'L3',
    brand: 'HP',
    model: '',
    name1: 'Laptop HP 15 i5',
    section: 'LAPTOPS',
    price: 9800,
    currency: 'MXN',
    tiers: [],
    tags: [],
    item: 'ITEM-3',
    change: { kind: 'down', old_price: 10200, new_price: 9800 },
    stock: { have: 9, ordered: 0 },
    level: { min: 2, target: 4, source: 'erp' },
  }

  const sections = [
    { name: 'CELULARES', lines: [realme, moto] },
    { name: 'LAPTOPS', lines: [laptop] },
  ]

  const promos = [
    {
      name: 'P1',
      text: 'Por 3 Realme C85 Plus bocina',
      brand: 'Realme',
      model: 'C85 Plus',
      kind: 'Regalo',
      active: true,
    },
    {
      name: 'P2',
      text: 'HP 5 %',
      brand: 'HP',
      model: '',
      kind: 'Descuento',
      active: false,
    },
  ]

  describe('tiers', () => {
    it('picks the largest minimum the quantity reaches, the lowest under the first', () => {
      expect(activeTier(TIERS, 0).price).toBe(1450)
      expect(activeTier(TIERS, 4).price).toBe(1450)
      expect(activeTier(TIERS, 5).price).toBe(1400)
      expect(activeTier(TIERS, 40).price).toBe(1380)
      expect(activeTier([], 3)).toBeNull()
      expect(activeTier([{ min_qty: 5, price: 10 }], 2).price).toBe(10)
    })

    it('prints every tier and marks the one reached', () => {
      const cells = tierCells(realme, 6)
      expect(cells.map((c) => [c.min_qty, c.price, c.active])).toEqual([
        [1, 1450, false],
        [5, 1400, true],
        [10, 1380, false],
      ])
      expect(tierCells(realme, 0).every((c) => !c.active)).toBe(true)
      expect(tierCells(moto, 2)).toEqual([
        { min_qty: 1, price: 2100, label: '', active: true },
      ])
    })

    it('knows the unit price and the next step', () => {
      expect(unitPrice(realme, 0)).toBe(1450)
      expect(unitPrice(realme, 5)).toBe(1400)
      expect(unitPrice(moto, 9)).toBe(2100)
      expect(nextTier(realme, 3)).toEqual({ missing: 2, price: 1400 })
      expect(nextTier(realme, 10)).toBeNull()
      expect(nextTier(moto, 1)).toBeNull()
    })

    it('totals a row at the server price, else at the tier', () => {
      expect(rowTotal({ qty: 2, catalog_price: 1400 }, realme)).toBe(2800)
      expect(rowTotal({ qty: 5, catalog_price: null }, realme)).toBe(7000)
      expect(rowTotal(null, realme)).toBe(0)
      expect(stepQty(0, -1)).toBe(0)
      expect(stepQty('3', 1)).toBe(4)
      expect(
        draftCounts({ L1: { qty: 2 }, L2: { qty: 0 }, L3: { qty: 5 } }),
      ).toEqual({ lines: 2, pieces: 7 })
    })
  })

  describe('what changed and what the shop holds', () => {
    it('reads the change with its percentage', () => {
      expect(changeOf(realme)).toEqual({
        kind: 'up',
        oldPrice: 1400,
        newPrice: 1450,
        pct: 3.6,
        delta: 50,
      })
      expect(changeOf(laptop).pct).toBe(-3.9)
      expect(changeOf(moto)).toEqual({
        kind: 'new',
        oldPrice: null,
        newPrice: 2100,
        pct: null,
        delta: null,
      })
      expect(changeOf({})).toBeNull()
    })

    it('measures the gap to another supplier', () => {
      expect(otherGap(realme)).toBe(70)
      expect(otherGap(moto)).toBeNull()
    })

    it('counts stock and what is coming against the level', () => {
      expect(belowLevel(realme)).toBe(true)
      expect(toTarget(realme)).toBe(4)
      expect(belowLevel(laptop)).toBe(false)
      expect(toTarget(laptop)).toBe(0)
      expect(belowLevel(moto)).toBe(false)
    })

    it('writes the specs of a phone in one line', () => {
      expect(specParts(realme)).toEqual(['128GB', '6GB RAM', 'Nacional', 'NOM'])
      expect(specParts(laptop)).toEqual([])
    })
  })

  describe('a long list', () => {
    const long = [
      { name: 'A', lines: [1, 2, 3].map((i) => ({ name: `a${i}` })) },
      { name: 'B', lines: [1, 2, 3, 4].map((i) => ({ name: `b${i}` })) },
    ]

    it('draws its first rows, section by section, keeping each cut section’s count', () => {
      const shown = firstLines(long, 5)
      expect(shown.map((s) => s.lines.map((l) => l.name))).toEqual([
        ['a1', 'a2', 'a3'],
        ['b1', 'b2'],
      ])
      expect(shown[0]).toBe(long[0])
      expect(shown[1].total).toBe(4)
      expect(firstLines(long, 3)).toHaveLength(1)
      expect(firstLines(long).flatMap((s) => s.lines)).toHaveLength(7)
    })

    it('searches without case or accents, and a line edited in place is searched again', () => {
      const line = { name: 'x', brand: 'Cámara', model: 'Trasera A15' }
      const sections = [{ name: '', lines: [line] }]
      const names = (search) =>
        visibleSections(sections, { search }).flatMap((s) =>
          s.lines.map((l) => l.name),
        )
      expect(names('camara a15')).toEqual(['x'])
      expect(names('CÁMARA trasera')).toEqual(['x'])
      expect(names('frontal')).toEqual([])
      line.model = 'Frontal A15'
      expect(names('frontal')).toEqual(['x'])
    })
  })

  describe('a list still being read', () => {
    const names = (sections) =>
      sections.map((s) => [s.name, s.lines.map((l) => l.name)])

    it('takes the lines written since the last look into their sections', () => {
      const sections = [
        {
          name: 'Fundas',
          lines: [{ name: 'f1', section: 'Fundas', price: 1 }],
        },
        { name: 'Micas', lines: [{ name: 'm1', section: 'Micas' }] },
      ]
      mergeLines(
        sections,
        [
          { name: 'f1', section: 'Fundas', price: 2 },
          { name: 'f2', section: 'Fundas' },
          { name: 'c1', section: 'Cables' },
        ],
        [],
      )
      expect(names(sections)).toEqual([
        ['Fundas', ['f1', 'f2']],
        ['Micas', ['m1']],
        ['Cables', ['c1']],
      ])
      expect(sections[0].lines[0].price).toBe(2)
    })

    it('moves a line whose section changed, drops the gone ones, closes an empty section', () => {
      const sections = [
        { name: 'A', lines: [{ name: 'x', section: 'A' }] },
        { name: 'B', lines: [{ name: 'y', section: 'B' }, { name: 'z' }] },
      ]
      mergeLines(sections, [{ name: 'x', section: 'B' }], ['z'])
      expect(names(sections)).toEqual([['B', ['y', 'x']]])
    })
  })

  describe('which lines show', () => {
    it('searches across brand, model, code and marks', () => {
      const names = (out) => out.flatMap((s) => s.lines.map((l) => l.name))
      expect(
        names(visibleSections(sections, { search: 'realme 128' })),
      ).toEqual(['L1'])
      expect(names(visibleSections(sections, { search: 'pay joy' }))).toEqual([
        'L1',
      ])
      expect(names(visibleSections(sections, { search: 'laptop' }))).toEqual([
        'L3',
      ])
      expect(names(visibleSections(sections, { search: 'zzz' }))).toEqual([])
    })

    it('filters by change, promo, order and level, and by section', () => {
      const names = (opts) =>
        visibleSections(sections, opts).flatMap((s) =>
          s.lines.map((l) => l.name),
        )
      expect(names({ filter: 'nuevos' })).toEqual(['L2'])
      expect(names({ filter: 'subieron' })).toEqual(['L1'])
      expect(names({ filter: 'bajaron' })).toEqual(['L3'])
      expect(names({ filter: 'promo', promos })).toEqual(['L1'])
      expect(names({ filter: 'pedido', rows: { L3: { qty: 2 } } })).toEqual([
        'L3',
      ])
      expect(names({ filter: 'bajo' })).toEqual(['L1'])
      expect(names({ section: 'LAPTOPS' })).toEqual(['L3'])
      expect(
        visibleSections(sections, { section: 'LAPTOPS' }).map((s) => s.name),
      ).toEqual(['LAPTOPS'])
    })

    it('the order view keeps only the lines it holds, a search still finds among them', () => {
      const names = (opts) =>
        visibleSections(sections, opts).flatMap((s) =>
          s.lines.map((l) => l.name),
        )
      expect(names({ only: new Set(['L3']) })).toEqual(['L3'])
      expect(
        visibleSections(sections, { only: new Set(['L3']) }).map((s) => s.name),
      ).toEqual(['LAPTOPS'])
      expect(names({ only: new Set(), search: 'realme' })).toEqual([])
      // without `only` the whole list shows
      expect(names({})).toHaveLength(3)
    })

    it('counts each filter chip and marks the promo on the line', () => {
      expect(filterCounts(sections, { L1: { qty: 1 } }, promos)).toEqual({
        nuevos: 1,
        subieron: 1,
        bajaron: 1,
        promo: 1,
        pedido: 1,
        bajo: 1,
      })
      expect(FILTERS).toEqual([
        'nuevos',
        'subieron',
        'bajaron',
        'promo',
        'pedido',
        'bajo',
      ])
      const [first] = visibleSections(sections, { promos })
      expect(first.lines[0].promo.name).toBe('P1')
      expect(first.lines[1].promo).toBeFalsy()
    })

    it('applies a promo by brand and model as the server does, never one switched off', () => {
      expect(promoFor(realme, promos).name).toBe('P1')
      // «C85» alone is another model: the banner names the exact one, as the server reads it
      expect(promoFor(realme, [{ brand: 'Realme', model: 'C85' }])).toBeNull()
      expect(
        promoFor(
          laptop,
          promos.filter((p) => p.active),
        ),
      ).toBeNull()
      expect(promoFor(laptop, [{ brand: 'HP', model: '' }])).toBeTruthy()
      expect(promoFor(moto, [{ brand: '', model: '' }])).toBeNull()
      expect(
        promoFor({ name1: 'Bocina Realme Buds', brand: '', model: '' }, [
          { brand: 'realme', model: '' },
        ]),
      ).toBeTruthy()
    })
  })

  describe('what the paid read still offers', () => {
    it('offers the read on an indexed list with nothing read, and on the pages a read left unwritten', () => {
      expect(canReadMore({ status: 'Indexado', pages_unread: 2 }, 0)).toBe(true)
      expect(canReadMore({ status: 'Listo', pages_unread: 0 }, 35)).toBe(false)
      expect(canReadMore({ status: 'Listo', pages_unread: 1 }, 35)).toBe(true)
      expect(
        canReadMore({ status: 'Listo', pages_unread: 1, reading: true }, 35),
      ).toBe(false)
      expect(canReadMore({ status: 'Error', pages_unread: 1 }, 0)).toBe(false)
    })
  })

  describe('copying the order text', () => {
    it('copies when the browser lets it', async () => {
      const written = []
      const clipboard = { writeText: async (t) => written.push(t) }
      expect(await copyText('Telefonía\nALCATEL T451A × 10', clipboard)).toBe(
        true,
      )
      expect(written).toEqual(['Telefonía\nALCATEL T451A × 10'])
    })

    it('keeps the sheet open when the clipboard is refused or missing', async () => {
      const refused = {
        writeText: async () => {
          throw new Error('Write permission denied.')
        },
      }
      expect(await copyText('x', refused)).toBe(false)
      expect(await copyText('x', null)).toBe(false)
      expect(await copyText('', { writeText: async () => {} })).toBe(false)
    })
  })

  describe('the correction form', () => {
    it('opens with the line and four tier rows', () => {
      const form = formOf(realme)
      expect(form.brand).toBe('Realme')
      expect(form.tiers).toHaveLength(4)
      expect(form.tiers[3]).toEqual({ min_qty: '', price: '', label: '' })
      expect(formOf(null).nom).toBe(false)
    })

    it('sends only what changed, with clean tiers', () => {
      const form = { ...formOf(realme), model: 'C85+', nom: false }
      form.tiers[1].price = '1390'
      expect(changedFields(realme, form)).toEqual({
        model: 'C85+',
        nom: false,
        tiers: [
          { min_qty: 1, price: 1450, label: '' },
          { min_qty: 5, price: 1390, label: 'Mayoreo' },
          { min_qty: 10, price: 1380, label: '' },
        ],
      })
      expect(changedFields(realme, formOf(realme))).toEqual({})
      expect(
        changedFields(moto, { ...formOf(moto), tiers: [], price: '2050' }),
      ).toEqual({ price: 2050 })
      expect(
        changedFields(realme, {
          ...formOf(realme),
          tags: ['Pay Joy', 'Pieza única'],
        }),
      ).toEqual({
        tags: ['Pay Joy', 'Pieza única'],
      })
    })

    it('cleans typed tiers: a price each, one per minimum, sorted', () => {
      expect(
        cleanTiers([
          { min_qty: '10', price: '1380', label: '' },
          { min_qty: '', price: '1450', label: '' },
          { min_qty: '0', price: '1440', label: 'x' },
          { min_qty: 5, price: '', label: 'Mayoreo' },
          { min_qty: 5, price: 'abc' },
        ]),
      ).toEqual([
        { min_qty: 1, price: 1440, label: 'x' },
        { min_qty: 10, price: 1380, label: '' },
      ])
    })

    it('builds a manual line from what was typed', () => {
      const form = {
        ...formOf(null),
        brand: 'Motorola',
        model: 'G06',
        storage: '128GB',
        nom: true,
        price: '2100',
      }
      expect(manualFields(form)).toEqual({
        brand: 'Motorola',
        model: 'G06',
        storage: '128GB',
        nom: true,
        price: 2100,
      })
      form.tiers[0] = { min_qty: 1, price: 2100, label: '' }
      form.tiers[1] = { min_qty: 5, price: 2000, label: '' }
      expect(manualFields(form).tiers).toHaveLength(2)
      expect(manualFields(form).price).toBeUndefined()
    })

    it('suggests the versions the list itself uses, with no example typed in', async () => {
      const ListaForma = (
        await import('@/components/compras/lista/ListaForma.vue')
      ).default
      const view = await mountSized(ListaForma, {
        open: true,
        versions: ['Global', 'Latin'],
      })
      try {
        const options = [
          ...view.host.querySelectorAll('#lista-versions option'),
        ].map((option) => option.value)
        expect(options).toEqual(['Global', 'Latin'])
        const field = view.host.querySelector('[list="lista-versions"]')
        expect(field.getAttribute('placeholder')).toBe(null)
      } finally {
        view.done()
      }
    })
  })

  describe('the history chart', () => {
    const points = [
      {
        date: '2026-08-05',
        price: 1400,
        source: 'lista',
        supplier_name: 'Perfeccel',
      },
      {
        date: '2026-09-02',
        price: 1380,
        source: 'recibo',
        supplier_name: 'Perfeccel',
      },
      {
        date: '2026-10-07',
        price: 1450,
        source: 'lista',
        supplier_name: 'Perfeccel',
      },
      {
        date: '2026-10-20',
        price: 1420,
        source: 'orden',
        supplier_name: 'Ipsa',
      },
      { date: 'bad', price: 1, source: 'lista' },
      { date: '2026-10-21', price: null, source: 'lista' },
    ]

    it('splits list prices into steps and purchases into dots, dropping what has no date or price', () => {
      const { steps, dots } = historySeries(points)
      expect(steps.map((s) => s.value)).toEqual([1400, 1450])
      expect(dots.map((d) => [d.source, d.value])).toEqual([
        ['recibo', 1380],
        ['orden', 1420],
      ])
    })

    it('lays the steps out as a path that holds to the right edge, with ticks and months', () => {
      const m = historyModel(points, { width: 400, height: 180 })
      expect(m.empty).toBe(false)
      expect(m.path.startsWith('M')).toBe(true)
      expect(m.path.split('H').length).toBe(3)
      expect(m.lo).toBeLessThanOrEqual(1380)
      expect(m.hi).toBeGreaterThanOrEqual(1450)
      expect(m.ticks.length).toBeGreaterThanOrEqual(3)
      expect(m.months.map((x) => new Date(x.t).getUTCMonth())).toEqual([8, 9])
      expect(m.priceAt(Date.UTC(2026, 8, 15))).toBe(1400)
      expect(m.priceAt(Date.UTC(2026, 9, 10))).toBe(1450)
      expect(m.priceAt(Date.UTC(2026, 7, 1))).toBeNull()
      expect(
        m.dots.every((d) => d.x >= m.pad.left && d.x <= 400 - m.pad.right),
      ).toBe(true)
    })

    it('widens the axis gutter for a list in another currency, never narrows it', () => {
      const money = (code) => (value) =>
        formatCurrency(value, code, { decimals: 0 })
      const home = historyModel(points, { width: 305, label: money('MXN') })
      expect(home.pad.left).toBe(46)
      const usd = historyModel(points, { width: 305, label: money('USD') })
      const longest = Math.max(
        ...usd.ticks.map((t) => money('USD')(t.value).length),
      )
      expect(usd.pad.left).toBe(longest * 6 + 6)
      expect(usd.pad.left).toBeGreaterThan(46)
      expect(Math.min(...usd.dots.map((d) => d.x))).toBeGreaterThanOrEqual(
        usd.pad.left,
      )
    })

    it('says when there is nothing to draw', () => {
      expect(historyModel([]).empty).toBe(true)
      expect(
        historyModel([{ date: '2026-01-01', price: 100, source: 'lista' }])
          .empty,
      ).toBe(false)
    })

    it("reads its axis and months in the shop's currency and language", async () => {
      const ListaHistoria = (
        await import('@/components/compras/lista/ListaHistoria.vue')
      ).default
      await inShop('EUR', 'ES', async () => {
        const view = await mountSized(ListaHistoria, {
          points,
          currency: 'EUR',
        })
        try {
          const labels = [...view.host.querySelectorAll('svg text')].map(
            (text) => text.textContent.trim(),
          )
          const ticks = labels.filter((label) => /\d/.test(label))
          expect(ticks.length).toBeGreaterThan(1)
          expect(ticks.every((tick) => tick.endsWith('€'))).toBe(true)
          expect(labels.join(' ')).not.toContain('$')
          const months = labels.filter((label) => !/\d/.test(label))
          expect(months.length).toBeGreaterThan(0)
          expect(months.every((month) => SPANISH_MONTH.test(month))).toBe(true)
        } finally {
          view.done()
        }
      })
    })
  })

  describe('models the list no longer carries', () => {
    const rows = [
      {
        item: 'X7',
        item_name: 'Realme X7',
        stock: 0,
        can_archive: true,
        can_delete: true,
      },
      {
        item: 'OLD',
        item_name: 'Old part',
        stock: 2,
        can_archive: false,
        can_delete: false,
      },
      {
        item: 'SOLD',
        item_name: 'Sold once',
        stock: 0,
        can_archive: true,
        can_delete: false,
      },
    ]

    it('chooses by default every model that can go, never one with stock', () => {
      expect(retireDefaults(rows)).toEqual({ X7: true, SOLD: true })
      expect(retireDefaults([])).toEqual({})
    })

    it('allows archive without stock and delete only without a record', () => {
      expect(retireChoice(rows, { X7: true })).toEqual({
        items: ['X7'],
        canArchive: true,
        canDelete: true,
        blocked: [],
        recorded: [],
      })
      const sold = retireChoice(rows, { X7: true, SOLD: true })
      expect([sold.canArchive, sold.canDelete, sold.recorded]).toEqual([
        true,
        false,
        ['Sold once'],
      ])
      const stocked = retireChoice(rows, { OLD: true, X7: true })
      expect([stocked.canArchive, stocked.canDelete, stocked.blocked]).toEqual([
        false,
        false,
        ['Old part'],
      ])
      expect(retireChoice(rows, {}).canArchive).toBe(false)
    })

    it('the page opens the sheet from the card and sends the decision to the order', () => {
      const page = readFileSync(
        resolve(here, '../../src/pages/CompraLista.vue'),
        'utf8',
      )
      expect(page.match(/data-lista-retiro/g)).toHaveLength(2)
      expect(page).toContain("call('retire_models', {")
      expect(page).toContain(
        "call('retire_candidates', { pedido: pedidoName, refresh: 1 })",
      )
    })
  })

  describe('what a drop brings', () => {
    const pic = (name, type) => new File(['x'], name, { type })

    it('keeps pictures and documents, nothing else', () => {
      const out = dropFiles([
        pic('a.jpg', 'image/jpeg'),
        pic('b.PNG', ''),
        pic('lista.pdf', 'application/pdf'),
        pic('precios.xlsx', ''),
        pic('notas.txt', 'text/plain'),
        new File([], 'vacio.jpg', { type: 'image/jpeg' }),
      ])
      expect(out.pictures.map((f) => f.name)).toEqual(['a.jpg', 'b.PNG'])
      expect(out.documents.map((f) => f.name)).toEqual([
        'lista.pdf',
        'precios.xlsx',
      ])
      expect(isPicture(pic('c.webp', 'image/webp'))).toBe(true)
      expect(isPicture(pic('c.gif', 'image/gif'))).toBe(false)
    })

    it('uploads the first picture on the session, the rest beside it, then asks for the read', async () => {
      const calls = []
      const api = async (method, args) => {
        calls.push([method.split('.').pop(), args])
        return method.endsWith('initiate')
          ? { part_size: 8, parts: [{ n: 1, url: '/p/1' }] }
          : {}
      }
      const put = async () => 'etag-1'
      const post = async (method, args, file) => {
        calls.push([method.split('.').pop(), { ...args, file: file.name }])
        return {}
      }
      const progress = []
      await uploadPictures(
        '/catalogo_subir?t=tok',
        'CAT-1',
        [
          pic('1.jpg', 'image/jpeg'),
          pic('2.jpg', 'image/jpeg'),
          pic('3.jpg', 'image/jpeg'),
        ],
        {
          api,
          put,
          post,
          onProgress: (done, total) => progress.push([done, total]),
        },
      )
      expect(calls.map((c) => c[0])).toEqual([
        'initiate',
        'complete',
        'add_picture',
        'add_picture',
        'index_now',
      ])
      expect(calls[1][1]).toEqual({
        token: 'tok',
        parts: [{ n: 1, etag: 'etag-1' }],
        more: 1,
      })
      expect(calls[2][1]).toEqual({ catalogo: 'CAT-1', file: '2.jpg' })
      expect(progress.at(-1)).toEqual([3, 3])
    })

    it('a single picture completes without waiting for more', async () => {
      const calls = []
      const api = async (method, args) => {
        calls.push([method.split('.').pop(), args])
        return method.endsWith('initiate')
          ? { part_size: 8, parts: [{ n: 1, url: '/p/1' }] }
          : {}
      }
      await uploadPictures(
        '/catalogo_subir?t=tok',
        'CAT-1',
        [pic('1.jpg', 'image/jpeg')],
        {
          api,
          put: async () => 'e',
          post: async () => ({}),
        },
      )
      expect(calls.map((c) => c[0])).toEqual(['initiate', 'complete'])
      expect(calls[1][1]).toEqual({
        token: 'tok',
        parts: [{ n: 1, etag: 'e' }],
      })
    })

    it('adds pictures to a list that already has one, then asks for the read', async () => {
      const calls = []
      await addPictures(
        'CAT-1',
        [pic('4.jpg', 'image/jpeg'), pic('5.jpg', 'image/jpeg')],
        {
          api: async (method, args) =>
            calls.push([method.split('.').pop(), args]),
          post: async (method, args, file) =>
            calls.push([method.split('.').pop(), file.name]),
        },
      )
      expect(calls).toEqual([
        ['add_picture', '4.jpg'],
        ['add_picture', '5.jpg'],
        ['index_now', { catalogo: 'CAT-1' }],
      ])
    })
  })

  describe('lista strings (es-MX)', () => {
    const po = readFileSync(resolve(here, '../../../crm/locale/es.po'), 'utf8')
    const files = [
      '../../src/pages/CompraLista.vue',
      '../../src/components/compras/lista/ListaLinea.vue',
      '../../src/components/compras/lista/ListaForma.vue',
      '../../src/components/compras/lista/ListaPromos.vue',
      '../../src/components/compras/lista/ListaPedido.vue',
      '../../src/components/compras/lista/ListaRetiro.vue',
      '../../src/components/compras/lista/ListaHistoria.vue',
      '../../src/components/compras/lista/ListaStepper.vue',
      '../../src/components/compras/lista/ListaTipos.vue',
      '../../src/components/compras/lista/ListaTipo.vue',
      '../../src/components/compras/lista/ListaHistoriaMini.vue',
      '../../src/components/compras/lista/ListaPresencia.vue',
    ]
    const page = files
      .map((p) => readFileSync(resolve(here, p), 'utf8'))
      .join('\n')
    const CALL =
      /\b__\(\s*(['"])((?:\\.|(?!\1).)*)\1\s*,\s*(?:null|undefined|\[[^\]]*\]|[\w.$]+)\s*,\s*'Lista'\s*,?\s*\)/g
    const calls = [...page.matchAll(CALL)].map((m) => m[2])

    it('every Lista call is a literal the check can read', () => {
      expect(calls.length).toBe((page.match(/'Lista'\s*,?\s*\)/g) || []).length)
      expect(calls.length).toBeGreaterThan(200)
    })

    it('every Lista msgid has its es-MX entry', () => {
      const esc = (s) =>
        s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/"/g, '\\\\"')
      const missing = [...new Set(calls)].filter(
        (id) =>
          !new RegExp(
            `msgctxt "Lista"\\nmsgid "${esc(id)}"\\nmsgstr "[^"]+"`,
          ).test(po),
      )
      expect(missing).toEqual([])
    })

    it('keeps the reviewed words', () => {
      for (const [id, es] of [
        ['Send the order', 'Enviar pedido'],
        ['Take {0} more {1} for the {2}', 'Lleva {0} {1} más para {2}'],
        ['Correct the read', 'Corregir lectura'],
        [
          'Name the supplier of this list in Restock before ordering from it.',
          'Indica el proveedor de esta lista en Surtido antes de pedirle.',
        ],
        ['{0} pieces · {1} models', '{0} pzas · {1} modelos'],
        [
          'Models the list no longer carries',
          'Modelos que ya no vienen en la lista',
        ],
        ['Archive chosen', 'Archivar elegidos'],
        ['Delete for good', 'Borrar definitivamente'],
      ])
        expect(po).toContain(`msgctxt "Lista"\nmsgid "${id}"\nmsgstr "${es}"`)
    })

    it('Compras Hoy names the models the lists dropped and opens the list', () => {
      expect(po).toContain(
        'msgctxt "ComprasHoy"\nmsgid "Models the lists no longer carry"\nmsgstr "Modelos que ya no vienen en las listas"',
      )
      const hoy = readFileSync(
        resolve(here, '../../src/pages/CompraHoy.vue'),
        'utf8',
      )
      expect(hoy).toContain(
        ':to="{ name: \'CompraLista\', params: { name: r.catalog } }"',
      )
      expect(hoy).toContain('v-if="board.retire?.length"')
    })

    it('Surtido names the open-list link and the pictures it takes', () => {
      for (const [id, es] of [
        ['Open the list', 'Abrir lista'],
        [
          '{0} pictures uploaded; the list reads itself now',
          '{0} fotos subidas; la lista ya se está leyendo',
        ],
      ])
        expect(po).toContain(`msgctxt "Surtido"\nmsgid "${id}"\nmsgstr "${es}"`)
      const surtido = readFileSync(
        resolve(here, '../../src/pages/CompraSurtido.vue'),
        'utf8',
      )
      // Each list's row on Surtido's start opens its page (SurtidoInicio).
      const start = readFileSync(
        resolve(here, '../../src/components/compras/SurtidoInicio.vue'),
        'utf8',
      )
      expect(start).toContain(
        "to: { name: 'CompraLista', params: { name: row.name } }",
      )
      expect(surtido).toContain(':accept="LIST_ACCEPT"')
    })
  })

  describe('the route and the chunk rules', () => {
    const page = readFileSync(
      resolve(here, '../../src/pages/CompraLista.vue'),
      'utf8',
    )
    const router = readFileSync(resolve(here, '../../src/router.js'), 'utf8')

    it('is a lazy route with its sheets loaded on first open', () => {
      expect(router).toMatch(
        /path: '\/compras\/lista\/:name',\s*name: 'CompraLista',\s*component: \(\) => import\('@\/pages\/CompraLista\.vue'\)/,
      )
      for (const sheet of [
        'ListaLinea',
        'ListaForma',
        'ListaPromos',
        'ListaPedido',
        'ListaRetiro',
        'ListaTipo',
      ])
        expect(page).toMatch(
          new RegExp(
            `const ${sheet} = defineAsyncComponent\\(\\s*\\(\\) =>\\s*import\\('@/components/compras/lista/${sheet}\\.vue'\\),?\\s*\\)`,
          ),
        )
    })

    it('writes icons as literal class names', () => {
      expect(page).not.toMatch(/`lucide-\$\{/)
      expect(page).not.toContain("'lucide-' +")
    })
  })
})

// Whose price list it is and when a list is old: the workbench's supplier
// chip and its sheet (/compras/lista/:name, doco lista_precios.set_supplier),
// and the «Lista vieja después de» stepper in Por comprar › Ajustes.
describe('listaProveedor', () => {
  beforeAll(() => useStubs('listaProveedor'))

  const here = dirname(fileURLToPath(import.meta.url))

  const flush = async () => {
    for (let i = 0; i < 8; i += 1) {
      await Promise.resolve()
      await nextTick()
    }
  }

  let host, app

  beforeEach(() => {
    state.api.mockReset()
    host = document.createElement('div')
    document.body.appendChild(host)
  })

  afterEach(() => {
    app?.unmount()
    host.remove()
    vi.useRealTimers()
  })

  function mount(component, props) {
    app = createApp({ render: () => h(component, props) })
    app.config.globalProperties.__ = globalThis.__
    app.mount(host)
  }

  describe('the supplier sheet', () => {
    const SUGGESTED = [
      { value: 'SUP-NORTE', label: 'Norte' },
      { value: 'SUP-SUR', label: 'Sur Celulares' },
    ]

    it('opens on the likeliest suppliers; a tap picks, «Guardar» sets', async () => {
      const load = vi.fn().mockResolvedValue(SUGGESTED)
      const save = vi.fn()
      mount(ListaProveedor, {
        open: true,
        title: 'norte-lista-1.jpg',
        value: '',
        load,
        onSave: save,
      })
      await flush()
      expect(load).toHaveBeenCalledWith('')
      const rows = [...host.querySelectorAll('[data-lista-proveedor-opcion]')]
      expect(rows.map((r) => r.textContent.trim())).toEqual([
        'Norte',
        'Sur Celulares',
      ])
      const guardar = host.querySelector('[data-lista-proveedor-guardar]')
      expect(guardar.disabled).toBe(true)
      rows[0].click()
      await flush()
      // a tap in the sheet's list never acts on its own
      expect(save).not.toHaveBeenCalled()
      expect(rows[0].getAttribute('aria-pressed')).toBe('true')
      guardar.click()
      expect(save).toHaveBeenCalledWith('SUP-NORTE')
    })

    it('searches what is typed, and keeps «Guardar» off on the supplier it already has', async () => {
      vi.useFakeTimers()
      const load = vi
        .fn()
        .mockResolvedValueOnce(SUGGESTED)
        .mockResolvedValueOnce([{ value: 'SUP-ESTE', label: 'Este' }])
      mount(ListaProveedor, {
        open: true,
        value: 'SUP-NORTE',
        load,
        onSave: vi.fn(),
      })
      await flush()
      expect(
        host.querySelector('[data-lista-proveedor-guardar]').disabled,
      ).toBe(true)
      const input = host.querySelector('[data-lista-proveedor-buscar]')
      input.value = 'est'
      input.dispatchEvent(new Event('input'))
      await vi.advanceTimersByTimeAsync(300)
      await flush()
      expect(load).toHaveBeenLastCalledWith('est')
      expect(
        [...host.querySelectorAll('[data-lista-proveedor-opcion]')].map((r) =>
          r.textContent.trim(),
        ),
      ).toEqual(['Este'])
    })
  })

  describe('the workbench wiring', () => {
    const page = readFileSync(
      resolve(here, '../../src/pages/CompraLista.vue'),
      'utf8',
    )

    it('sets the supplier from the chip or from a suggested chip in one tap', () => {
      expect(page).toContain("call('set_supplier', {")
      expect(page).toContain("call('supplier_options', { catalogo: props.name")
      expect(page).toContain('data-lista-proveedor-sugerido')
      expect(page).toContain('@click="saveProveedor(option.value)"')
      // the supplier is set where the list is, not in Restock
      expect(page).not.toContain(
        'Name the supplier of this list in Restock before ordering from it.',
      )
    })
  })

  describe('Por comprar › Ajustes: the old-list stepper', () => {
    const API = 'doco.workspaces.por_comprar'
    const settings = (over = {}) => ({
      on: 1,
      weeks: 8,
      cycle: 14,
      lead: 7,
      groups: [],
      warehouses: [],
      receive_at: '',
      asks_receive_at: false,
      options: { weeks: [4, 8, 12], groups: [], warehouses: [] },
      ...over,
    })
    const answer = (view) =>
      state.api.mockImplementation(async (method, args) =>
        method === `${API}.settings` ? view : { ...view, ...args },
      )
    const saved = () =>
      state.api.mock.calls.filter(([m]) => m === `${API}.save_settings`)

    it('reads the shop’s days, steps them and saves them back', async () => {
      answer(settings({ list_days: 30 }))
      mount(PorComprarAjustes, { open: true })
      await flush()
      const stepper = host.querySelector('[data-pc-lista-vieja]')
      expect(stepper.textContent).toContain('30')
      stepper.querySelector('button:first-of-type').click()
      await flush()
      host.querySelector('[data-pc-guardar]').click()
      await flush()
      expect(saved()[0][1]).toMatchObject({ list_days: 29, cycle: 14, lead: 7 })
    })

    it('a server without the days shows no stepper and sends none', async () => {
      answer(settings())
      mount(PorComprarAjustes, { open: true })
      await flush()
      expect(host.querySelector('[data-pc-lista-vieja]')).toBeNull()
      host.querySelector('[data-pc-guardar]').click()
      await flush()
      expect(saved()[0][1]).not.toHaveProperty('list_days')
    })
  })
})

describe('listaVivo', () => {
  beforeAll(() => useStubs('listaVivo'))

  const here = dirname(fileURLToPath(import.meta.url))

  describe('the order as a shared sheet', () => {
    it('hears only its own supplier', () => {
      expect(concerns({ supplier: 'Gamma' }, 'Gamma')).toBe(true)
      expect(concerns({ supplier: 'Xmovil' }, 'Gamma')).toBe(false)
      expect(concerns(null, 'Gamma')).toBe(false)
      expect(concerns({ supplier: '' }, '')).toBe(false)
    })

    it('names who changed it; its own tap is no news, Muelle for the same person is', () => {
      const me = 'karla@shop.mx'
      expect(editorOf({ user: me, by: 'Karla M.', bot: false }, me)).toBeNull()
      expect(editorOf({ user: me, by: 'Karla M.', bot: true }, me)).toEqual({
        bot: true,
        name: '',
        user: me,
      })
      expect(editorOf({ user: 'jose@shop.mx', by: 'José L.' }, me)).toEqual({
        bot: false,
        name: 'José L.',
        user: 'jose@shop.mx',
      })
    })

    it('finds the rows whose quantity changed, never the ones this page is sending', () => {
      const before = { A: { qty: 2 }, B: { qty: 1 }, C: { qty: 5 } }
      const after = { A: { qty: 2 }, B: { qty: 4 }, D: { qty: 1 } }
      expect(changedLines(before, after)).toEqual([
        { line: 'B', was: 1, now: 4 },
        { line: 'C', was: 5, now: 0 },
        { line: 'D', was: 0, now: 1 },
      ])
      expect(changedLines(before, after, { B: 4 }).map((c) => c.line)).toEqual([
        'C',
        'D',
      ])
    })

    it('shows the other people once each, with their initials', () => {
      expect(othersIn(['me', 'ana', 'ana', 'luis', ''], 'me')).toEqual([
        'ana',
        'luis',
      ])
      expect(initials('Karla Martínez Soto')).toBe('KS')
      expect(initials('Muelle')).toBe('M')
      expect(initials('')).toBe('?')
    })

    it('names a person by their name, never by their login', () => {
      expect(viewerName('karla@shop.mx', 'Karla Martínez')).toBe(
        'Karla Martínez',
      )
      // the users store's stand-in before it loads the person
      expect(viewerName('jose.luis@shop.mx', 'jose.luis')).toBe('Jose Luis')
      expect(viewerName('jose.luis@shop.mx')).toBe('Jose Luis')
      expect(viewerName('')).toBe('')
    })
  })

  describe('a row’s price story', () => {
    const points = [
      {
        date: '2026-08-01',
        price: 50,
        source: 'lista',
        mine: true,
        supplier_name: 'Gamma',
      },
      {
        date: '2026-09-01',
        price: 44,
        source: 'recibo',
        mine: true,
        supplier_name: 'Gamma',
      },
      {
        date: '2026-10-01',
        price: 42,
        source: 'lista',
        mine: false,
        supplier_name: 'Xmovil',
      },
      {
        date: '2026-10-15',
        price: 46,
        source: 'lista',
        mine: false,
        supplier_name: 'Perfeccel',
      },
      {
        date: '2026-11-01',
        price: 45,
        source: 'lista',
        mine: true,
        supplier_name: 'Gamma',
      },
    ]

    it('draws this supplier as a line, the others as rings, what was paid as squares', () => {
      const shape = storyShape(points, { width: 100, height: 20, pad: 0 })
      expect(shape.mine).toHaveLength(2)
      expect(shape.others).toHaveLength(2)
      expect(shape.paid).toHaveLength(1)
      // oldest on the left, dearest on top
      expect(shape.mine[0]).toEqual({ x: 0, y: 0 })
      expect(shape.mine[1].x).toBe(100)
      expect(shape.others[0].y).toBe(20)
      expect(shape.line).toBe(`0,0 100,${shape.mine[1].y}`)
      expect([shape.low, shape.high]).toEqual([42, 50])
      expect(storyShape([])).toBeNull()
      // one price over one day sits in the middle
      expect(
        storyShape(
          [{ date: '2026-11-01', price: 5, source: 'lista', mine: true }],
          {
            width: 10,
            height: 10,
          },
        ).mine[0],
      ).toEqual({ x: 5, y: 5 })
    })

    it('tells the newest list price, the cheapest other supplier and the last payment', () => {
      const facts = storyFacts(points)
      expect(facts.mine.price).toBe(45)
      expect(facts.other.supplier_name).toBe('Xmovil')
      expect(facts.paid.price).toBe(44)
      expect(storyFacts([]).other).toBeNull()
    })

    it('draws a story only when the prices span two days', () => {
      expect(tellsAStory(points)).toBe(true)
      const sameDay = [
        { date: '2026-11-01', price: 45, source: 'lista', mine: true },
        { date: '2026-11-01 10:00:00', price: 45, source: 'lista', mine: true },
      ]
      expect(tellsAStory(sameDay)).toBe(false)
      expect(tellsAStory([])).toBe(false)
    })

    it('asks only for the rows it has no story of, at most the server’s limit', () => {
      expect(storiesToAsk(['a', 'b', 'c'], { b: [] })).toEqual(['a', 'c'])
      expect(storiesToAsk(['a', 'b', 'c'], {}, 2)).toEqual(['a', 'b'])
    })
  })

  describe('the page wiring', () => {
    const page = readFileSync(
      resolve(here, '../../src/pages/CompraLista.vue'),
      'utf8',
    )

    it('listens to the order announcements and reads the order part alone', () => {
      expect(page).toContain('socket?.on?.(LIVE_EVENT, onOrderEvent)')
      expect(page).toContain('socket?.off?.(LIVE_EVENT, onOrderEvent)')
      expect(page).toContain("call('estado', { catalogo: name })")
      expect(page).toContain('useLiveWatch(')
    })

    it('follows a list being read by what changed, not the whole list', () => {
      expect(page).toContain(
        "call('avance', { catalogo: props.name, desde: cursor })",
      )
      expect(page).toContain(
        'mergeLines(data.value.sections, out.lines, out.gone)',
      )
    })

    it('opens and closes the order for presence', () => {
      expect(page).toContain(
        "socket?.emit?.('doc_open', ORDER_DOCTYPE, openDoc)",
      )
      expect(page).toContain(
        "socket?.emit?.('doc_close', ORDER_DOCTYPE, openDoc)",
      )
      expect(page).toContain('openPresence(null)')
    })
  })
})

// The page itself: a quantity tapped and then left (back, another list) is
// saved at once, on the list it was tapped on, and a late read of another
// list never paints over the one on screen.
describe('listaPagina', () => {
  beforeAll(() => useStubs('listaPagina'))

  const LINE = {
    name: 'L-A1',
    brand: 'Moto',
    model: 'G15',
    code: 'PANT-G15',
    price: 100,
    section: '',
    tiers: [],
  }
  const bench = (catalogo, line = LINE) => ({
    catalog: { name: catalogo, supplier: 'SUP-1', supplier_name: 'Gamma' },
    can_order: true,
    sections: [{ name: '', lines: [line] }],
    rows: {
      [line.name]: {
        name: `row-${line.name}`,
        catalogo_linea: line.name,
        qty: 2,
        catalog_price: 100,
        status: 'Pendiente',
      },
    },
    totals: {},
  })
  const B_LINE = { ...LINE, name: 'L-B1', model: 'G24', code: 'PANT-G24' }

  let app, root, router, sent, answers
  const settle = async () => {
    for (let i = 0; i < 6; i++) {
      await new Promise((r) => setTimeout(r, 0))
      await nextTick()
    }
  }
  const plus = () => root.querySelector('[aria-label="One more"]')
  const writes = () => sent.filter(([name]) => name === 'set_qty')

  beforeEach(() => {
    sent = []
    answers = {
      workbench: ({ catalogo }) =>
        catalogo === 'CAT-B' ? bench('CAT-B', B_LINE) : bench(catalogo),
      set_qty: () => ({ rows: {} }),
    }
    state.toast.error.mockClear()
    state.api.mockReset()
    state.api.mockImplementation(async (method, args) => {
      const name = method.split('.').pop()
      sent.push([name, args])
      return answers[name] ? answers[name](args) : {}
    })
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
  })

  async function mount(path) {
    router = createRouter({
      history: createMemoryHistory('/crm'),
      routes: [
        {
          path: '/compras/lista/:name',
          name: 'CompraLista',
          component: CompraLista,
          props: true,
        },
        ...['CompraSurtido', 'CompraNiveles', 'Compras'].map((name) => ({
          path: `/${name}`,
          name,
          component: { render: () => null },
        })),
      ],
    })
    router.push(path)
    await router.isReady()
    root = document.createElement('div')
    document.body.appendChild(root)
    app = createApp({ render: () => h(RouterView) })
    app.config.globalProperties.__ = globalThis.__
    app.use(createPinia())
    app.use(router)
    app.mount(root)
  }

  it('saves a quantity tapped just before going back, at once', async () => {
    await mount('/compras/lista/CAT-A')
    await vi.waitFor(() => expect(plus()).not.toBeNull())
    plus().click()
    await nextTick()
    expect(writes()).toEqual([])
    app.unmount()
    app = null
    await settle()
    expect(writes()).toEqual([
      ['set_qty', { catalogo: 'CAT-A', line: 'L-A1', qty: 3 }],
    ])
  })

  it('saves it on the list it was tapped on when another list opens', async () => {
    await mount('/compras/lista/CAT-A')
    await vi.waitFor(() => expect(plus()).not.toBeNull())
    plus().click()
    await nextTick()
    await router.push('/compras/lista/CAT-B')
    await settle()
    expect(writes()).toEqual([
      ['set_qty', { catalogo: 'CAT-A', line: 'L-A1', qty: 3 }],
    ])
    await vi.waitFor(() => expect(root.textContent).toContain('G24'))
    expect(root.textContent).not.toContain('G15')
  })

  it('says which quantity was not saved once the list is gone', async () => {
    answers.set_qty = () => {
      throw new Error('That line belongs to another list')
    }
    await mount('/compras/lista/CAT-A')
    await vi.waitFor(() => expect(plus()).not.toBeNull())
    plus().click()
    await nextTick()
    app.unmount()
    app = null
    await settle()
    expect(state.toast.error).toHaveBeenCalledWith(
      'The quantity of Moto G15 was not saved: That line belongs to another list',
    )
  })

  it("suggests in «Add a line» the versions the list's own lines carry", async () => {
    answers.workbench = () => ({
      ...bench('CAT-A'),
      owner: true,
      sections: [
        {
          name: '',
          lines: [
            { ...LINE, version: 'Latin' },
            { ...B_LINE, version: 'Global' },
            { ...LINE, name: 'L-A3', model: 'G35', version: 'Latin' },
            { ...LINE, name: 'L-A4', model: 'G55', version: '' },
          ],
        },
      ],
    })
    await mount('/compras/lista/CAT-A')
    const bolt = () => root.querySelector('[data-testid="documentos-acciones"]')
    await vi.waitFor(() => expect(bolt()).not.toBeNull())
    bolt().click()
    await vi.waitFor(() =>
      expect(document.querySelector('[data-accion="add"]')).not.toBeNull(),
    )
    document.querySelector('[data-accion="add"]').click()
    const options = () =>
      [...document.querySelectorAll('#lista-versions option')].map(
        (option) => option.value,
      )
    await vi.waitFor(() => expect(options()).toEqual(['Global', 'Latin']))
  })

  describe('a typed line at the tap', () => {
    const form = () => document.querySelector('#lista-forma')
    async function addLine(model) {
      answers.workbench = () => ({ ...bench('CAT-A'), owner: true })
      await mount('/compras/lista/CAT-A')
      const bolt = () =>
        root.querySelector('[data-testid="documentos-acciones"]')
      await vi.waitFor(() => expect(bolt()).not.toBeNull())
      bolt().click()
      await vi.waitFor(() =>
        expect(document.querySelector('[data-accion="add"]')).not.toBeNull(),
      )
      document.querySelector('[data-accion="add"]').click()
      await vi.waitFor(() => expect(form()).not.toBeNull())
      const type = (input, value) => {
        input.value = value
        input.dispatchEvent(new Event('input'))
      }
      type(form().querySelectorAll('input')[1], model)
      type(form().querySelector('input[aria-label="Price"]'), '150')
      await nextTick()
      // the sheet's «Agregar la línea» submits this form
      form().dispatchEvent(new Event('submit', { cancelable: true }))
      await nextTick()
    }

    it('closes the sheet and shows the line before its answer', async () => {
      let answer
      answers.add_line_manual = () =>
        new Promise((resolve) => (answer = resolve))
      await addLine('G99')
      await vi.waitFor(() => expect(form()).toBeNull())
      // the whole list counts the typed line at once
      expect(root.textContent).toContain('Whole list2')
      answer({
        line: {
          ...LINE,
          name: 'L-NEW',
          model: 'G99',
          price: 150,
          candidates: [],
          tags: [],
        },
        rows: {},
      })
      await settle()
      expect(sent.filter(([name]) => name === 'add_line_manual')).toHaveLength(
        1,
      )
      // its sheet opens on the saved line, for its quantity
      await vi.waitFor(() => expect(document.body.textContent).toContain('G99'))
    })

    it('a refused line opens its sheet again as typed, with the reason', async () => {
      let refuse
      answers.add_line_manual = () =>
        new Promise((_, reject) => (refuse = reject))
      await addLine('G99')
      await vi.waitFor(() => expect(form()).toBeNull())
      refuse(new Error('That page belongs to another list; reload the page.'))
      await vi.waitFor(() => expect(form()).not.toBeNull())
      expect(form().querySelectorAll('input')[1].value).toBe('G99')
      expect(form().querySelector('[role=alert]').textContent).toContain(
        'That page belongs to another list; reload the page.',
      )
      expect(root.textContent).toContain('Whole list1')
    })
  })

  describe('a line corrected or linked at the tap', () => {
    const form = () => document.querySelector('#lista-forma')
    const tap = (text) =>
      [...document.querySelectorAll('button')]
        .find((b) => b.textContent.trim() === text)
        .click()
    async function openTheLine(line = LINE) {
      answers.workbench = () => ({
        ...bench('CAT-A', { candidates: [], tags: [], ...line }),
        owner: true,
      })
      await mount('/compras/lista/CAT-A')
      const row = () =>
        [...root.querySelectorAll('button')].find((b) =>
          b.textContent.includes('Moto G15'),
        )
      await vi.waitFor(() => expect(row()).toBeTruthy())
      row().click()
      await vi.waitFor(() =>
        expect(document.body.textContent).toContain('Correct the read'),
      )
    }
    async function correctModel(model) {
      await openTheLine()
      tap('Correct the read')
      await vi.waitFor(() => expect(form()).not.toBeNull())
      const input = form().querySelectorAll('input')[1]
      input.value = model
      input.dispatchEvent(new Event('input'))
      await nextTick()
      form().dispatchEvent(new Event('submit', { cancelable: true }))
      await nextTick()
    }

    it('a correction closes its sheet and shows on the line before its answer', async () => {
      let answer
      answers.edit_line = () => new Promise((resolve) => (answer = resolve))
      await correctModel('G15 Plus')
      await vi.waitFor(() => expect(form()).toBeNull())
      expect(root.textContent).toContain('Moto G15 Plus')
      expect(sent.filter(([name]) => name === 'edit_line')[0][1]).toMatchObject(
        { linea: 'L-A1', fields: { model: 'G15 Plus' } },
      )
      answer({
        line: { ...LINE, model: 'G15 Plus', candidates: [], tags: [] },
        rows: {},
      })
      await settle()
      expect(root.textContent).toContain('Moto G15 Plus')
      // its answer carries the line: the list is not read again
      expect(sent.filter(([name]) => name === 'workbench')).toHaveLength(1)
    })

    it('a refused correction opens its sheet again as typed, with the reason', async () => {
      let refuse
      answers.edit_line = () => new Promise((_, reject) => (refuse = reject))
      await correctModel('G15 Plus')
      await vi.waitFor(() => expect(form()).toBeNull())
      refuse(new Error('Esa línea ya está en un pedido enviado.'))
      await vi.waitFor(() => expect(form()).not.toBeNull())
      expect(form().querySelectorAll('input')[1].value).toBe('G15 Plus')
      expect(form().querySelector('[role=alert]').textContent).toContain(
        'Esa línea ya está en un pedido enviado.',
      )
      expect(root.textContent).not.toContain('Moto G15 Plus')
    })

    const linked = {
      ...LINE,
      item: 'PANT-G15-OLED',
      item_name: 'Pantalla G15 OLED',
    }

    it('«Desligar» shows on the line before its answer', async () => {
      let answer
      answers.link_item = () => new Promise((resolve) => (answer = resolve))
      await openTheLine(linked)
      tap('Unlink')
      await nextTick()
      expect(document.body.textContent).toContain('Not linked to a product yet')
      expect(sent.filter(([name]) => name === 'link_item')[0][1]).toEqual({
        linea: 'L-A1',
        item: null,
      })
      answer({ line: { ...LINE, candidates: [], tags: [] }, rows: {} })
      await settle()
      expect(document.body.textContent).not.toContain('Pantalla G15 OLED')
      expect(sent.filter(([name]) => name === 'workbench')).toHaveLength(1)
    })

    it('a refused link puts the product back and names the line', async () => {
      let refuse
      answers.link_item = () => new Promise((_, reject) => (refuse = reject))
      await openTheLine(linked)
      tap('Unlink')
      await nextTick()
      refuse(new Error('Ese producto está en un pedido abierto.'))
      await vi.waitFor(() =>
        expect(document.body.textContent).toContain('Pantalla G15 OLED'),
      )
      expect(state.toast.error).toHaveBeenCalledWith(
        'Moto G15: Ese producto está en un pedido abierto.',
      )
    })
  })

  describe('«Marcar como enviado» at the tap', () => {
    const order = () =>
      document.querySelector('[data-ui-sheet] [aria-label="Order rows"]')
    const strip = () => root.querySelector('[data-lista-estado]')
    let mark
    beforeEach(() => {
      answers.workbench = () => ({
        ...bench('CAT-A'),
        owner: true,
        pedido: { pedido: 'PED-1', status: 'Borrador', total: 200 },
      })
      answers.available_send_modes = () => [
        { mode: 'wa_me', label: 'WhatsApp', enabled: true },
      ]
      answers.render_text = () => 'Pedido'
      answers.send = () => ({ text: 'Pedido', url: 'https://wa.me/1' })
      answers.estado = () => ({ pedido: null, rows: {}, totals: {} })
    })
    async function markSent() {
      await mount('/compras/lista/CAT-A')
      const send = () =>
        [...root.querySelectorAll('button')].find((b) =>
          ['Send the order', 'See the order'].includes(b.textContent.trim()),
        )
      await vi.waitFor(() => expect(send()).toBeTruthy())
      send().click()
      const way = () =>
        [...document.querySelectorAll('button')].find(
          (b) => b.textContent.trim() === 'WhatsApp',
        )
      await vi.waitFor(() => expect(way()).toBeTruthy())
      way().click()
      const marked = () =>
        [...document.querySelectorAll('button')].find(
          (b) => b.textContent.trim() === 'Mark as sent' && !b.disabled,
        )
      await vi.waitFor(() => expect(marked()).toBeTruthy())
      marked().click()
      await nextTick()
    }

    it('closes the sheet and says the order went, reading only the order part', async () => {
      answers.mark_sent = () => new Promise((resolve) => (mark = resolve))
      await markSent()
      await vi.waitFor(() => expect(order()).toBeNull())
      expect(strip().textContent).toContain('Marking the order as sent…')
      // the order being marked takes no quantity
      expect(plus().disabled).toBe(true)
      mark({ pedido: 'PED-1', status: 'Enviado' })
      await vi.waitFor(() =>
        expect(strip().textContent).toContain('Order to Gamma sent'),
      )
      expect(sent.filter(([name]) => name === 'mark_sent')).toEqual([
        ['mark_sent', { pedido: 'PED-1', mode: 'wa_me' }],
      ])
      expect(sent.filter(([name]) => name === 'estado')).toHaveLength(1)
      expect(sent.filter(([name]) => name === 'workbench')).toHaveLength(1)
    })

    it('a refusal opens the order again with the reason', async () => {
      answers.mark_sent = () => new Promise((_, reject) => (mark = reject))
      await markSent()
      await vi.waitFor(() => expect(order()).toBeNull())
      mark(new Error('Falta el proveedor del pedido.'))
      await vi.waitFor(() => expect(order()).not.toBeNull())
      expect(document.body.textContent).toContain(
        'Falta el proveedor del pedido.',
      )
      expect(strip()?.textContent || '').not.toContain('sent')
    })

    it('the reason leaves with the order sheet', async () => {
      answers.mark_sent = () => new Promise((_, reject) => (mark = reject))
      await markSent()
      await vi.waitFor(() => expect(order()).toBeNull())
      mark(new Error('Falta el proveedor del pedido.'))
      await vi.waitFor(() => expect(order()).not.toBeNull())
      document.querySelector('[data-ui-sheet] [aria-label="Close"]').click()
      await vi.waitFor(() => expect(order()).toBeNull())
      ;[...root.querySelectorAll('button')]
        .find((b) =>
          ['Send the order', 'See the order'].includes(b.textContent.trim()),
        )
        .click()
      await vi.waitFor(() => expect(order()).not.toBeNull())
      expect(document.body.textContent).not.toContain(
        'Falta el proveedor del pedido.',
      )
    })

    it('an order part that cannot be read again is said', async () => {
      answers.mark_sent = () => ({ pedido: 'PED-1', status: 'Enviado' })
      answers.estado = () => {
        throw new Error('Sin conexión.')
      }
      await markSent()
      await vi.waitFor(() =>
        expect(root.querySelector('[role=alert]')?.textContent).toContain(
          'Sin conexión.',
        ),
      )
    })

    it('the list’s own state shows over the order sent', async () => {
      const waiting = answers.workbench
      answers.workbench = (args) => {
        const out = waiting(args)
        return { ...out, catalog: { ...out.catalog, status: 'Error' } }
      }
      answers.mark_sent = () => ({ pedido: 'PED-1', status: 'Enviado' })
      await markSent()
      await vi.waitFor(() => expect(order()).toBeNull())
      await settle()
      expect(sent.filter(([name]) => name === 'mark_sent')).toHaveLength(1)
      expect(strip().textContent).toContain('The list could not be read.')
    })
  })

  it('never paints a late read of the list it left', async () => {
    let answerA
    answers.workbench = ({ catalogo }) =>
      catalogo === 'CAT-A'
        ? new Promise((resolve) => (answerA = () => resolve(bench('CAT-A'))))
        : bench('CAT-B', B_LINE)
    await mount('/compras/lista/CAT-A')
    await router.push('/compras/lista/CAT-B')
    await vi.waitFor(() => expect(root.textContent).toContain('G24'))
    answerA()
    await settle()
    expect(root.textContent).toContain('G24')
    expect(root.textContent).not.toContain('G15')
  })
})

describe('priceList', () => {
  beforeAll(() => useStubs('priceList'))

  describe('price list names as a shop reads them', () => {
    it('translates ERPNext default lists', () => {
      expect(priceListLabel('Standard Selling')).toBe('Precio de venta')
      expect(priceListLabel('Standard Buying')).toBe('Precio de compra')
    })

    it('passes the shop’s own lists through', () => {
      expect(priceListLabel('Payjoy')).toBe('Payjoy')
      expect(priceListLabel('Mayoreo')).toBe('Mayoreo')
    })

    it('shows no note for the default list, a name for any other', () => {
      expect(priceListNote('Standard Selling')).toBe('')
      expect(priceListNote('Payjoy')).toBe('Payjoy')
      expect(priceListNote('')).toBe('')
      expect(priceListNote(undefined)).toBe('')
    })
  })
})

describe('precios', () => {
  beforeAll(() => useStubs('precios'))

  const LIST = 'Menudeo'

  const cell = (over = {}) => ({
    price_list: LIST,
    rate: 350,
    revision: 'r'.repeat(64),
    can_write: true,
    requires_ack: false,
    warning_percent: 30,
    uom: 'Pieza',
    ...over,
  })

  const row = (over = {}) => ({
    item_code: 'PANT-G15',
    item_name: 'Pantalla Moto G15',
    stock_uom: 'Pieza',
    uoms: { Pieza: 1, Caja: 10 },
    prices: {
      [LIST]: cell(),
      Mayoreo: cell({ price_list: 'Mayoreo', rate: 300 }),
    },
    cost: { new: 200, at_price: 160, change_pct: 25, last: 200, spark: [] },
    signal: 'costo-subio',
    ...over,
  })

  describe('where Precios starts', () => {
    it('reads a document, a list of codes or a view from the query', () => {
      expect(startFrom({ desde: 'Purchase Receipt:MAT-PRE-1' })).toEqual({
        kind: 'source',
        doctype: 'Purchase Receipt',
        name: 'MAT-PRE-1',
      })
      expect(startFrom({ desde: 'Journal Entry:X' }).kind).toBe('view')
      expect(startFrom({ codigos: 'A, B,A' })).toEqual({
        kind: 'codes',
        codes: ['A', 'B'],
      })
      expect(startFrom({ vista: 'sin-precio' })).toEqual({
        kind: 'view',
        view: 'sin-precio',
      })
      expect(startFrom({ vista: 'otra' })).toEqual({ kind: 'view', view: '' })
    })

    it('builds the link a document opens, with the way back', () => {
      expect(
        preciosHref({
          desde: 'Purchase Invoice:ACC-PINV-9',
          returnTo: '/crm/documentos/facturas-proveedor/ACC-PINV-9',
          returnLabel: 'la factura',
        }),
      ).toBe(
        '/productos/precios?desde=Purchase+Invoice%3AACC-PINV-9&return_to=%2Fcrm%2Fdocumentos%2Ffacturas-proveedor%2FACC-PINV-9&return_label=la+factura',
      )
      expect(preciosHref({ codigos: ['A', 'A', 'B'] })).toBe(
        '/productos/precios?codigos=A%2CB',
      )
    })
  })

  describe('margin and cost', () => {
    it('compares the price with the cost in the price’s unit', () => {
      expect(costFor(row(), cell())).toBe(200)
      expect(costFor(row(), cell({ uom: 'Caja' }))).toBe(2000)
      expect(marginPct(350, 200)).toBe(42.9)
      expect(marginPct(0, 200)).toBeNull()
      expect(changePct(200, 160)).toBe(25)
    })

    it('says the cost now and when the price was set', () => {
      expect(costLine(row(), cell(), 'MXN')).toMatch(
        /^Costo .*200.* · al poner el precio .*160/,
      )
      expect(costLine(row({ line: { cost: 200 } }), cell(), 'MXN')).toMatch(
        /^Costo aquí/,
      )
      expect(costLine(row({ cost: null }), cell(), 'MXN')).toBe('')
    })

    it('compares each list with the cost its own price was set on', () => {
      // Mayoreo's 300 was set when the cost was 190: keeping its margin at 200.
      const mayoreo = cell({
        price_list: 'Mayoreo',
        rate: 300,
        cost_at_price: 190,
      })
      expect(keepMarginPrice(row(), mayoreo)).toBe(315.79)
      expect(costLine(row(), mayoreo, 'MXN')).toMatch(
        /al poner el precio .*190/,
      )
      // A server without it: every list takes the active one's.
      expect(
        keepMarginPrice(row(), cell({ price_list: 'Mayoreo', rate: 300 })),
      ).toBe(375)
    })

    it('does not call a centavo of rounding a new cost', () => {
      const noisy = row({ cost: { new: 1188.8, at_price: 1188.7962 } })
      expect(costLine(noisy, cell(), 'MXN')).not.toMatch(/al poner el precio/)
      expect(keepMarginPrice(noisy, cell({ rate: 1800 }))).toBeNull()
    })

    it('suggests the price that keeps the margin it had', () => {
      // 350 at a cost of 160 → the same margin at 200 is 437.50
      expect(keepMarginPrice(row(), cell())).toBe(437.5)
      expect(keepMarginPrice(row(), cell(), 'nueve')).toBe(439)
      expect(
        keepMarginPrice(row({ cost: { new: 160, at_price: 160 } }), cell()),
      ).toBeNull()
    })

    it('names the fact that asks for a decision', () => {
      expect(signalChip(row())).toEqual({
        label: 'Costo subió 25 %',
        tone: 'warning',
      })
      expect(signalChip(row({ signal: 'sin-precio' })).label).toBe('Sin precio')
      expect(signalChip(row({ signal: null }))).toBeNull()
    })
  })

  describe('rounding', () => {
    it('rounds up to the shop’s habit, never below', () => {
      expect(roundPrice(382.3, 'peso')).toBe(383)
      expect(roundPrice(382.3, 'nueve')).toBe(389)
      expect(roundPrice(389, 'nueve')).toBe(389)
      expect(roundPrice(382.3, 'noventa')).toBe(382.9)
      expect(roundPrice(382.95, 'noventa')).toBe(383.9)
      expect(roundPrice(382.3, 'cinco')).toBe(385)
      expect(roundPrice(380, 'diez')).toBe(380)
      expect(roundPrice(1.005)).toBe(1.01)
      expect(roundPrice(0)).toBeNull()
    })
  })

  describe('bulk rules', () => {
    it('computes each rule and says why a row is skipped', () => {
      expect(rulePrice(row(), LIST, { kind: 'mantener' })).toEqual({
        price: 437.5,
      })
      expect(rulePrice(row(), LIST, { kind: 'margen', value: 50 })).toEqual({
        price: 400,
      })
      expect(
        rulePrice(row(), LIST, {
          kind: 'sobre-costo',
          value: 40,
          rounding: 'nueve',
        }),
      ).toEqual({ price: 289 })
      expect(
        rulePrice(row(), LIST, { kind: 'porcentaje', value: '−10' }),
      ).toEqual({ price: 315 })
      expect(
        rulePrice(row(), 'Mayoreo', {
          kind: 'otra-lista',
          from: LIST,
          value: -10,
        }),
      ).toEqual({ price: 315 })
      expect(
        rulePrice(row({ cost: null }), LIST, { kind: 'margen', value: 50 })
          .skip,
      ).toBe('Sin costo')
      expect(
        rulePrice(row(), LIST, { kind: 'margen', value: 120 }).skip,
      ).toMatch(/entre 1 y 99/)
      const locked = row({ prices: { [LIST]: cell({ can_write: false }) } })
      expect(
        rulePrice(locked, LIST, { kind: 'porcentaje', value: 5 }).skip,
      ).toMatch(/No puedes/)
    })
  })

  describe('the save', () => {
    it('groups drafts per product with the revision reviewed and the OKs', () => {
      const a = row()
      const b = row({
        item_code: 'B',
        prices: { [LIST]: cell({ rate: null, revision: 'n'.repeat(64) }) },
      })
      const rows = new Map([
        [a.item_code, a],
        [b.item_code, b],
      ])
      const drafts = new Map([
        [
          draftKey(a.item_code, LIST),
          { code: a.item_code, list: LIST, value: '360' },
        ],
        [
          draftKey(a.item_code, 'Mayoreo'),
          { code: a.item_code, list: 'Mayoreo', value: '300' },
        ],
        [draftKey('B', LIST), { code: 'B', list: LIST, value: '99' }],
      ])
      const payload = savePayload(drafts, rows, new Set(), new Set(['C', 'B']))
      expect(payload.changes).toEqual([
        {
          item: a.item_code,
          prices: { [LIST]: 360 },
          expected: { [LIST]: 'r'.repeat(64) },
          acknowledged: [],
        },
        {
          item: 'B',
          prices: { [LIST]: 99 },
          expected: { [LIST]: null },
          acknowledged: [],
        },
      ])
      expect(payload.keep).toEqual(['C'])
      expect(payload.problems).toEqual([])
    })

    it('holds a large change until the worker OKs it', () => {
      const a = row()
      const rows = new Map([[a.item_code, a]])
      const key = draftKey(a.item_code, LIST)
      const drafts = new Map([
        [key, { code: a.item_code, list: LIST, value: '500' }],
      ])
      expect(savePayload(drafts, rows).problems).toEqual([
        { key, reason: 'ack' },
      ])
      expect(
        savePayload(drafts, rows, new Set([key])).changes[0].acknowledged,
      ).toEqual([LIST])
    })

    it('counts what is pending in words', () => {
      expect(pendingLine(3, 1)).toBe('3 precios nuevos · 1 sigue igual')
      expect(pendingLine(1, 0)).toBe('1 precio nuevo')
    })
  })

  describe('CSV', () => {
    it('exports codes, cost and one column per list, never a formula', () => {
      const text = toCsv(
        [row({ item_name: '=HYPERLINK("x")' })],
        [LIST, 'Mayoreo'],
      )
      expect(text.split('\r\n')[0]).toBe(
        'codigo,producto,unidad,costo,Menudeo,Mayoreo',
      )
      expect(text.split('\r\n')[1]).toBe(
        `PANT-G15,"'=HYPERLINK(""x"")",Pieza,200.00,350.00,300.00`,
      )
      expect(csvCell('-12.5')).toBe('-12.5')
    })

    it('imports list columns by name, in Mexican or spreadsheet formats', () => {
      const text =
        '﻿Código;Producto;menudeo;Mayoreo\nA;Uno;"$1,234.50";\nB;Dos;89,90;0\n;;;\n'
      const parsed = parseCsv(text, [LIST, 'Mayoreo'])
      expect(parsed.lists).toEqual([LIST, 'Mayoreo'])
      expect(parsed.rows).toEqual([
        { code: 'A', prices: { [LIST]: 1234.5 } },
        { code: 'B', prices: { [LIST]: 89.9 } },
      ])
      expect(parsed.problems).toEqual([
        'Fila 3: Mayoreo no es un precio válido.',
      ])
      expect(parseCsv('producto\nx', [LIST]).problems[0]).toMatch(/codigo/)
      expect(parseCsv('codigo,otra\nA,1', [LIST]).problems[0]).toMatch(
        /Menudeo/,
      )
      expect(parseAmount('')).toBeNull()
    })
  })

  describe('the history chart', () => {
    const history = {
      since: '2026-01-01',
      today: '2026-10-30',
      item: row(),
      purchases: [
        { date: '2026-02-01', rate: 150, qty: 10, supplier: 'Uno' },
        { date: '2026-06-01', rate: 160, qty: 30, supplier: 'Uno' },
        { date: '2026-10-20', rate: 200, qty: 10, supplier: 'Dos' },
      ],
      changes: [
        {
          price_list: LIST,
          old_rate: 300,
          new_rate: 350,
          at: '2026-06-02 10:00:00',
        },
        {
          price_list: 'Mayoreo',
          old_rate: 250,
          new_rate: 300,
          at: '2026-06-02 10:00:00',
        },
      ],
      opening: { [LIST]: 300 },
    }

    it('draws the cost points and the price as steps on one axis', () => {
      const model = chartModel(history, { list: LIST, width: 300, height: 200 })
      expect(model.empty).toBe(false)
      expect(model.points.map((p) => p.value)).toEqual([150, 160, 200])
      expect(model.steps.map((s) => s.value)).toEqual([300, 350])
      expect(model.pricePath.startsWith('M48,')).toBe(true)
      expect(model.pricePath).toMatch(/H288$/)
      expect(model.lo).toBeLessThanOrEqual(135)
      expect(model.hi).toBeGreaterThanOrEqual(367.5)
      expect(model.priceAt(Date.UTC(2026, 6, 1))).toBe(350)
      expect(model.priceAt(Date.UTC(2026, 2, 1))).toBe(300)
      expect(model.months.length).toBeGreaterThan(1)
    })

    it('draws every list shown, the chosen one first', () => {
      const model = chartModel(history, {
        list: LIST,
        lists: [LIST, 'Mayoreo', 'Sin cambios'],
        width: 300,
        height: 200,
      })
      expect(model.series.map((one) => one.list)).toEqual([LIST, 'Mayoreo'])
      expect(model.series[1].steps.map((s) => s.value)).toEqual([300])
      expect(model.pricesAt(Date.UTC(2026, 6, 1))).toEqual([
        { list: LIST, value: 350 },
        { list: 'Mayoreo', value: 300 },
      ])
      expect(model.pricesAt(Date.UTC(2026, 2, 1))).toEqual([
        { list: LIST, value: 300 },
      ])
    })

    it('widens the axis gutter for a list in another currency', () => {
      const money = (code) => (value) =>
        formatCurrency(value, code, { decimals: 0 })
      const opts = { list: LIST, width: 305, height: 200 }
      expect(
        chartModel(history, { ...opts, label: money('MXN') }).pad.left,
      ).toBe(48)
      const usd = chartModel(history, { ...opts, label: money('USD') })
      expect(usd.ticks.map((t) => money('USD')(t.value))).toContain('USD 400')
      expect(usd.pad.left).toBe('USD 400'.length * 6 + 6)
      expect(usd.pricePath.startsWith(`M${usd.pad.left},`)).toBe(true)
    })

    it('is empty without purchases or prices', () => {
      expect(
        chartModel({ since: '2026-01-01', today: '2026-02-01' }, { list: LIST })
          .empty,
      ).toBe(true)
    })

    it('a shop in euros reads its own axis and months, the cost per «pza»', async () => {
      const PriceChart = (await import('@/components/precios/PriceChart.vue'))
        .default
      await inShop('EUR', 'ES', async () => {
        const view = await mountSized(PriceChart, {
          history: {
            ...history,
            item: row({ stock_uom: 'Nos', uoms: { Nos: 1 } }),
          },
          list: LIST,
          currency: 'EUR',
          unit: 'Nos',
        })
        try {
          const labels = [...view.host.querySelectorAll('svg text')].map(
            (text) => text.textContent.trim(),
          )
          const ticks = labels.filter((label) => /^\d/.test(label))
          expect(ticks.length).toBeGreaterThan(1)
          expect(ticks.every((tick) => tick.endsWith('€'))).toBe(true)
          expect(labels.join(' ')).not.toContain('$')
          const months = labels.filter((label) => !/\d/.test(label))
          expect(months.length).toBeGreaterThan(0)
          expect(months.every((month) => SPANISH_MONTH.test(month))).toBe(true)
          const legend = view.host.querySelector('figcaption').textContent
          expect(legend).toContain('Costo por pza')
          expect(legend).not.toMatch(/\bnos\b/i)
        } finally {
          view.done()
        }
      })
    })

    it('the history sheet names the product and its purchases in pieces', async () => {
      const HistorySheet = (
        await import('@/components/precios/HistorySheet.vue')
      ).default
      const item = row({
        item_code: 'MOD00485',
        stock_uom: 'Nos',
        uoms: { Nos: 1 },
        prices: { [LIST]: cell({ uom: 'Nos', rate: 1100 }) },
      })
      state.api.mockReset()
      state.api.mockResolvedValue({ ...history, item })
      const router = createRouter({
        history: createMemoryHistory('/crm'),
        routes: [
          { path: '/:any(.*)', component: { render: () => null } },
          {
            path: '/productos/:item',
            name: 'Producto',
            component: { render: () => null },
          },
        ],
      })
      const view = await mountSized(
        HistorySheet,
        { open: true, item: 'MOD00485', list: LIST, lists: [LIST] },
        { router },
      )
      try {
        await vi.waitFor(() =>
          expect(view.host.textContent).toContain('Costo por pza'),
        )
        const text = view.host.textContent
        expect(text).toContain('10 pzas')
        expect(text).not.toMatch(/\bNos\b/)
        // The sheet's subtitle: the code and the unit in the shop's words.
        expect(
          view.host.querySelector('[data-sheet]').getAttribute('subtitle'),
        ).toBe('MOD00485, pza')
      } finally {
        view.done()
      }
    })

    it('sums the window up by quantity', () => {
      expect(historySummary(history, LIST)).toEqual({
        min: 150,
        max: 200,
        avg: 166,
        change: 33.3,
        suppliers: 2,
        count: 3,
      })
    })

    it('has round ticks and a sparkline', () => {
      expect(niceTicks(0, 100)).toEqual([0, 25, 50, 75, 100])
      expect(sparkPath([['a', 1]])).toBe('')
      expect(
        sparkPath(
          [
            ['a', 1],
            ['b', 2],
          ],
          20,
          10,
        ),
      ).toBe('M2.0,8.0L18.0,2.0')
    })
  })

  describe('a workbench that only reads', () => {
    it('says the server’s reason and whom to ask where Doco owns prices', () => {
      const reason =
        'Tu puesto no cambia precios de venta. Pídeselo a Ana López: puede cambiarlo o darte el permiso «cambiar precios de venta».'
      expect(readOnlyNote({ can_write: false, write_reason: reason })).toBe(
        `${reason} Mientras, «Exportar» te deja llevarte la lista.`,
      )
      // Text only, never the server's markup.
      expect(
        readOnlyNote({
          can_write: false,
          write_reason: '<b>Ana</b> lo cambia.',
        }),
      ).toBe('Ana lo cambia. Mientras, «Exportar» te deja llevarte la lista.')
    })

    it('keeps the page’s own line where Mercado owns prices (no reason sent)', () => {
      const own =
        'Puedes ver precios y costos. Para cambiarlos pide al encargado permiso de precios; mientras, «Exportar» te deja llevarte la lista.'
      expect(readOnlyNote({ can_write: false, write_reason: null })).toBe(own)
      expect(readOnlyNote({ can_write: false })).toBe(own)
      expect(readOnlyNote(null)).toBe(own)
    })
  })
})

// Niveles de surtido: which levels a filter shows, the tone bar, the mix
// presets and check, what the sheet saves, and every string of the page in es-MX.
describe('niveles', () => {
  beforeAll(() => useStubs('niveles'))

  const here = dirname(fileURLToPath(import.meta.url))

  const TONES = ['Oscuros', 'Vivos']

  const ip12 = {
    model: 'iPhone 12',
    item_group: 'Fundas',
    target: 10,
    have: 4,
    incoming: 1,
    on: 5,
    need: 5,
    tones: [
      { tone: 'Oscuros', want: 5, have: 3, buy: 2 },
      { tone: 'Vivos', want: 5, have: 2, buy: 3 },
    ],
  }

  const a15 = {
    model: 'Samsung A15',
    item_group: 'Micas',
    target: 3,
    have: 5,
    on: 5,
    need: 0,
    tones: [],
  }

  describe('niveles list', () => {
    it('shows the short ones, a group, or all', () => {
      expect(visibleLevels([ip12, a15], 'faltan')).toEqual([ip12])
      expect(visibleLevels([ip12, a15], 'Micas')).toEqual([a15])
      expect(visibleLevels([ip12, a15], 'todos')).toEqual([ip12, a15])
    })

    it('draws each tone as its share of the level, never past the end', () => {
      expect(toneSegments(ip12).map((s) => [s.tone, s.pct])).toEqual([
        ['Oscuros', 30],
        ['Vivos', 20],
      ])
      expect(toneSegments(a15)).toEqual([{ tone: '', pieces: 5, pct: 100 }])
      expect(toneSegments({ target: 0 })).toEqual([])
      // 7 dark, 28 bright and 8 of no colour on hand: the bar shows all 43 of 60
      const real = {
        target: 60,
        on: 43,
        tones: [
          { tone: 'Oscuros', have: 7 },
          { tone: 'Vivos', have: 28 },
        ],
      }
      expect(
        toneSegments(real).map((s) => [s.pieces, Boolean(s.untoned)]),
      ).toEqual([
        [7, false],
        [28, false],
        [8, true],
      ])
    })

    it('tells a level that buys now from a full one and one waiting for its minimum', () => {
      expect(levelState(ip12)).toBe('short')
      expect(levelState(a15)).toBe('full')
      expect(
        levelState({ target: 10, min: 6, have: 8, incoming: 0, need: 0 }),
      ).toBe('waiting')
      expect(levelState({ target: 10, have: 8, incoming: 2, need: 0 })).toBe(
        'full',
      )
    })

    it('says what each tone still needs', () => {
      expect(buyText(ip12)).toBe('2 Oscuros, 3 Vivos')
      expect(buyText(a15)).toBe('')
    })
  })

  describe('niveles from the items reorder levels', () => {
    const erp = [
      {
        item_group: 'Fundas',
        model: 'Samsung A15',
        min_qty: 3,
        target_qty: 6,
        items: 1,
      },
      {
        item_group: 'Micas',
        model: 'iPhone 12',
        min_qty: 4,
        target_qty: 4,
        items: 2,
      },
    ]

    it('shows a group its own and every other filter all', () => {
      expect(visibleErp(erp, 'Micas')).toEqual([erp[1]])
      expect(visibleErp(erp, 'faltan')).toEqual(erp)
      expect(visibleErp(erp, 'todos')).toEqual(erp)
      expect(visibleErp(undefined, 'todos')).toEqual([])
    })

    it('opens a new level with the items numbers and no mix', () => {
      expect(adoptedLevel(erp[0])).toEqual({
        level: '',
        item_group: 'Fundas',
        level_model: 'Samsung A15',
        target: 6,
        min: 3,
      })
    })
  })

  describe('niveles sheet', () => {
    it('offers presets over the dark and bright tones and recognises them', () => {
      const presets = mixPresets(TONES)
      expect(presets.map((p) => p.value)).toEqual([
        'none',
        'half',
        'dark',
        'bright',
      ])
      expect(presetOf(presets[1].mix, TONES)).toBe('half')
      expect(presetOf([], TONES)).toBe('none')
      expect(
        presetOf(
          [
            { tone: 'Oscuros', share: 70 },
            { tone: 'Vivos', share: 30 },
          ],
          TONES,
        ),
      ).toBe('custom')
      expect(mixPresets([])).toEqual([])
    })

    it('saves a mix only when it adds up to 100', () => {
      expect(mixProblem([])).toBeNull()
      expect(
        mixProblem([
          { tone: 'Oscuros', share: 50 },
          { tone: 'Vivos', share: 50 },
        ]),
      ).toBeNull()
      expect(
        mixProblem([
          { tone: 'Oscuros', share: 60 },
          { tone: 'Vivos', share: 30 },
        ]),
      ).toBe(90)
    })

    it('sends whole numbers, an empty floor as 0 and only tones with a share', () => {
      const out = levelPayload({
        name: 'NS-1',
        item_group: 'Fundas',
        model: ' iPhone 12 ',
        target_qty: '10',
        min_qty: '',
        mix: [
          { tone: 'Oscuros', share: 100 },
          { tone: 'Vivos', share: 0 },
        ],
      })
      expect(out).toEqual({
        name: 'NS-1',
        item_group: 'Fundas',
        model: 'iPhone 12',
        target_qty: 10,
        min_qty: 0,
        mix: JSON.stringify([{ tone: 'Oscuros', share: 100 }]),
      })
      expect(
        levelPayload({ item_group: 'Fundas', target_qty: 4, min_qty: 2 }).name,
      ).toBeUndefined()
    })
  })

  describe('niveles strings (es-MX)', () => {
    const po = readFileSync(resolve(here, '../../../crm/locale/es.po'), 'utf8')
    const page = readFileSync(
      resolve(here, '../../src/pages/CompraNiveles.vue'),
      'utf8',
    )
    const CALL =
      /\b__\(\s*(['"])((?:\\.|(?!\1).)*)\1\s*,\s*(?:null|undefined|\[[^\]]*\]|[\w.$]+)\s*,\s*'Niveles'\s*,?\s*\)/g
    const calls = [...page.matchAll(CALL)].map((m) => m[2])

    it('every Niveles call is a literal the check can read', () => {
      expect(calls.length).toBe(
        (page.match(/'Niveles'\s*,?\s*\)/g) || []).length,
      )
    })

    it('every Niveles msgid has its es-MX entry', () => {
      for (const msgid of new Set(calls))
        expect(po, msgid).toContain(
          `msgctxt "Niveles"\nmsgid "${msgid}"\nmsgstr "`,
        )
    })

    it('reaches the levels from Compras and from Surtido', () => {
      const compras = readFileSync(
        resolve(here, '../../src/pages/Compras.vue'),
        'utf8',
      )
      const surtido = readFileSync(
        resolve(here, '../../src/pages/CompraSurtido.vue'),
        'utf8',
      )
      for (const source of [compras, surtido])
        expect(source).toContain("router.push({ name: 'CompraNiveles' })")
    })
  })
})

// Ventas › Temporadas: the shop's seasons and how far ahead they are suggested
// (composables/useTemporadas.js, pages/Temporadas.vue). Pure helpers first, then
// the page against a mocked doco_marketing.api.seasons: the list, a shop without
// seasons, the sheet's save as the server stores it, the lead time, a reader.
describe('temporadas', async () => {
  beforeAll(() => useStubs('temporadas'))

  const T = await import('@/composables/useTemporadas')

  const NAVIDAD = {
    name: 'Navidad',
    season_name: 'Navidad',
    emoji: '🎄',
    starts_mmdd: '12-01',
    ends_mmdd: '12-25',
    hashtags: '#Navidad',
    visual_hints: 'luces',
    enabled: 1,
  }

  describe('useTemporadas', () => {
    it('reads a window as days and months in the reader’s language', () => {
      expect(T.windowText('12-01', '12-25', 'es-MX')).toMatch(
        /^1 dic\.? – 25 dic\.?$/,
      )
      expect(T.windowText('12-26', '01-06', 'es-MX')).toMatch(
        /^26 dic\.? – 6 ene\.?$/,
      )
      expect(T.windowText('12-01', '12-25', 'en-US')).toBe('Dec 1 – Dec 25')
      expect(T.windowText('02-29', '03-01', 'en-US')).toBe('Feb 29 – Mar 1')
    })

    it('splits and joins month-day, refusing a day the month never has', () => {
      expect(T.splitMmdd('5-1')).toEqual({ month: '05', day: '01' })
      expect(T.splitMmdd('diciembre')).toEqual({ month: '', day: '' })
      expect(T.joinMmdd('2', '29')).toBe('02-29')
      expect(T.joinMmdd('02', '30')).toBe('')
      expect(T.joinMmdd('04', '31')).toBe('')
      expect(T.joinMmdd('', '10')).toBe('')
      expect(T.fitDay('02', '31')).toBe('')
      expect(T.fitDay('03', '31')).toBe('31')
      expect(T.dayOptions('02')).toHaveLength(29)
      expect(T.dayOptions('')).toHaveLength(31)
    })

    it('names the twelve months in the reader’s language', () => {
      const months = T.monthOptions('es-MX')
      expect(months).toHaveLength(12)
      expect(months[0]).toEqual({ value: '01', label: 'Enero' })
      expect(T.monthOptions('en-US')[11].label).toBe('December')
    })

    it('a row reads its emoji and name, then its window and hashtags', () => {
      expect(T.rowTitle(NAVIDAD)).toBe('🎄 Navidad')
      expect(T.rowSubtitle(NAVIDAD, 'en-US')).toBe('Dec 1 – Dec 25, #Navidad')
      expect(T.rowSubtitle({ ...NAVIDAD, hashtags: '' }, 'en-US')).toBe(
        'Dec 1 – Dec 25',
      )
    })

    it('offers the lead-time choices and keeps the stored value among them', () => {
      const page = { lead_choices: [7, 14, 21, 30, 45], lead_days: 10 }
      expect(T.leadOptions(page).map((o) => o.value)).toEqual([
        7, 10, 14, 21, 30, 45,
      ])
      expect(T.leadOptions(page)[0].label).toBe('7 days')
    })

    it('the sheet says what is missing before it saves', () => {
      const form = T.formFor(null)
      expect(form.enabled).toBe(true)
      expect(T.formProblem(form)).toBe('Give the season a name.')
      Object.assign(form, { season_name: 'Día del Padre', startMonth: '06' })
      expect(T.formProblem(form)).toBe('Pick the day it starts.')
      Object.assign(form, { startDay: '05', endMonth: '06', endDay: '31' })
      expect(T.formProblem(form)).toBe('Pick the day it ends.')
      form.endDay = '21'
      expect(T.formProblem(form)).toBe('')
      expect(T.seasonPayload(form)).toEqual({
        season_name: 'Día del Padre',
        emoji: '',
        starts_mmdd: '06-05',
        ends_mmdd: '06-21',
        hashtags: '',
        visual_hints: '',
        enabled: 1,
      })
    })

    it('a stored season fills the sheet as it is', () => {
      const form = T.formFor({ ...NAVIDAD, enabled: 0 })
      expect(form).toMatchObject({
        open: true,
        name: 'Navidad',
        startMonth: '12',
        startDay: '01',
        endMonth: '12',
        endDay: '25',
        enabled: false,
      })
      expect(T.seasonPayload(form).enabled).toBe(0)
    })
  })

  const here = dirname(fileURLToPath(import.meta.url))

  const po = readFileSync(resolve(here, '../../../crm/locale/es.po'), 'utf8')

  describe('Temporadas speaks es-MX', () => {
    it('names the Ventas entry and the page in Spanish', () => {
      expect(po).toMatch(/\nmsgid "Seasons"\nmsgstr "Temporadas"/)
      expect(po).toMatch(
        /msgctxt "Temporadas"\nmsgid "Suggest them ahead"\nmsgstr "Sugerirlas con anticipación"/,
      )
    })
  })

  const HALLOWEEN = {
    ...NAVIDAD,
    name: 'Halloween',
    season_name: 'Halloween',
    emoji: '🎃',
    starts_mmdd: '10-15',
    ends_mmdd: '10-31',
    hashtags: '',
    enabled: 0,
  }

  const PAGE = {
    seasons: [NAVIDAD, HALLOWEEN],
    lead_days: 14,
    lead_choices: [7, 14, 21, 30, 45],
    lead_min: 1,
    lead_max: 90,
    can_create: true,
    can_write: true,
    can_delete: true,
    can_set_lead: true,
    country: 'Mexico',
  }

  let app

  let host

  const flush = async () => {
    for (let i = 0; i < 6; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  async function mountPage(page = PAGE) {
    state2.answers.get_page = structuredClone(page)
    const { default: Temporadas } = await import('@/pages/Temporadas.vue')
    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp({ render: () => h(Temporadas) })
    app.config.globalProperties.__ = globalThis.__
    app.mount(host)
    await flush()
  }

  const $ = (sel) => host.querySelector(sel)

  const $$ = (sel) => [...host.querySelectorAll(sel)]

  async function type(sel, value) {
    const el = $(sel)
    el.value = value
    el.dispatchEvent(new Event('input'))
    await nextTick()
  }

  const submit = async () => {
    $('#temporada-form').dispatchEvent(
      new Event('submit', { cancelable: true }),
    )
    await flush()
  }

  describe('Temporadas page', () => {
    beforeEach(() => {
      state2.calls.length = 0
      state2.answers = {}
    })
    afterEach(() => {
      app?.unmount()
      host?.remove()
    })

    it('lists the seasons in the order the server gives, the switched-off one marked', async () => {
      await mountPage()
      expect(state2.calls[0][0]).toBe('doco_marketing.api.seasons.get_page')
      const rows = $$('[data-temporada]')
      expect(rows.map((r) => r.dataset.temporada)).toEqual([
        'Navidad',
        'Halloween',
      ])
      expect(rows[1].textContent).toContain('Off')
      expect(rows[0].textContent).not.toContain('Off')
      expect(rows[0].textContent).toContain('#Navidad')
    })

    it('a shop without seasons is offered to add one', async () => {
      await mountPage({ ...PAGE, seasons: [] })
      expect($('[data-empty]').textContent).toContain('No seasons yet')
      $('[data-empty-action]').click()
      await flush()
      expect($('[data-sheet]').textContent).toContain('New season')
    })

    it('a new season is saved as the server stores it, and the list shows it', async () => {
      const saved = {
        ...NAVIDAD,
        name: 'Día del Padre',
        season_name: 'Día del Padre',
        starts_mmdd: '06-05',
        ends_mmdd: '06-21',
      }
      state2.answers.save_season = () => ({
        ...structuredClone(PAGE),
        seasons: [saved, NAVIDAD, HALLOWEEN],
      })
      await mountPage()
      $('[data-fab]').click()
      await flush()
      await type('[data-temporada-nombre]', 'Día del Padre')
      await type('[data-temporada-inicia-mes]', '06')
      await type('[data-temporada-inicia-dia]', '05')
      await type('[data-temporada-termina-mes]', '06')
      await submit()
      expect($('[data-temporada-problema]').textContent).toContain(
        'Pick the day it ends.',
      )
      expect(state2.calls.some(([m]) => m.endsWith('save_season'))).toBe(false)
      await type('[data-temporada-termina-dia]', '21')
      await submit()
      const [method, args] = state2.calls.at(-1)
      expect(method).toBe('doco_marketing.api.seasons.save_season')
      expect(args).toEqual({
        season: {
          season_name: 'Día del Padre',
          emoji: '',
          starts_mmdd: '06-05',
          ends_mmdd: '06-21',
          hashtags: '',
          visual_hints: '',
          enabled: 1,
        },
        name: undefined,
      })
      expect($('[data-sheet]')).toBeNull()
      expect($$('[data-temporada]').map((r) => r.dataset.temporada)).toContain(
        'Día del Padre',
      )
    })

    it('a row opens its season and a change keeps its name', async () => {
      state2.answers.save_season = () => structuredClone(PAGE)
      await mountPage()
      $$('[data-row]')[0].click()
      await flush()
      expect($('[data-temporada-nombre]').value).toBe('Navidad')
      $('[data-temporada-activa]').click()
      await nextTick()
      await submit()
      const [, args] = state2.calls.at(-1)
      expect(args.name).toBe('Navidad')
      expect(args.season.enabled).toBe(0)
    })

    it('a tapped lead time is saved and the page shows what the server kept', async () => {
      state2.answers.set_lead_days = ({ days }) => ({
        ...structuredClone(PAGE),
        lead_days: days,
      })
      await mountPage()
      $('[data-testid="temporadas-anticipacion-21"]').click()
      await flush()
      expect(state2.calls.at(-1)).toEqual([
        'doco_marketing.api.seasons.set_lead_days',
        { days: 21 },
      ])
      expect(
        $('[data-testid="temporadas-anticipacion-21"]').getAttribute(
          'aria-pressed',
        ),
      ).toBe('true')
    })

    it('only the owner changes the lead time; the others read why', async () => {
      await mountPage({ ...PAGE, can_set_lead: false })
      expect($('[data-testid="temporadas-anticipacion-21"]').disabled).toBe(
        true,
      )
      expect($('[data-temporadas-anticipacion-dueno]')).not.toBeNull()
    })

    it('a reader without write rights sees the season but no save', async () => {
      await mountPage({
        ...PAGE,
        can_write: false,
        can_create: false,
        can_delete: false,
      })
      expect($('[data-fab]')).toBeNull()
      $$('[data-row]')[0].click()
      await flush()
      expect($('[data-temporada-guardar]')).toBeNull()
      expect($('[data-sheet]').textContent).toContain(
        'Only a marketing manager changes the seasons.',
      )
    })
  })
})
