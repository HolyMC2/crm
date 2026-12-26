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
import { createApp, h, nextTick, ref } from 'vue'
import { scrollWithin } from '@/utils/scrollWithin'
import PorComprarCola from '@/components/compras/porcomprar/PorComprarCola.vue'
import {
  asksAgain,
  blocksOf,
  draftsShown,
  listChips,
  openBlocks,
  pillOf,
  placedQueue,
  proposedCount,
  putLines,
  shortDay,
} from '@/components/compras/porcomprar/porComprar'
import {
  createPliegue,
  PLIEGUE_STORAGE,
  SUPPLIERS_MAX,
} from '@/components/compras/porcomprar/pliegue'
import {
  accountNames,
  accountsFor,
  accountState,
  answerText,
  dayOf,
  differenceText,
  effectLines,
  everyText,
  merchantTitle,
  hourText,
  journalsOf,
  kindsFor,
  lastCountText,
  ownBalances,
  rangeText,
  receiptText,
  shownAccountsFor,
  stillWaiting,
  whyText,
} from '@/components/dinero/porExplicar'
import PorExplicar from '@/pages/PorExplicar.vue'
import {
  budgetBar,
  listLabel,
  monthBars,
  monthlyAverage,
  otherLists,
  supplierLists,
  typeRows,
} from '@/utils/hojaPedido'
import {
  askPrompt,
  bookOf,
  botNote,
  changeAuthor,
  changeRows,
  excelUrl,
  liveStep,
  loadEditor,
  prefetchEditor,
  presenceRows,
  sheetContext,
} from '@/hojas/hoja'
import {
  edgeStep,
  gridShifts,
  LONG_PRESS,
  nearestSlot,
  scrollerOf,
  useReorder,
} from '@/composables/useReorder'
import {
  bancoCorto,
  clabeEnGrupos,
  clabeValida,
  cruceTexto,
  diaTexto,
  enCajaTexto,
  faltaParaRevisar,
  filtroChips,
  MAX_ERRORES,
  PASOS_SEGUIR,
  porDia,
  quienTexto,
  rango,
  rechazoDefinitivo,
  rutaTexto,
  siguienteConsulta,
  tarjetaEnGrupos,
  tarjetaValida,
  titleCase,
  transcurrido,
  ventaTexto,
} from '@/components/dinero/transferencias'
import RevisarTransferenciaSheet from '@/components/dinero/RevisarTransferenciaSheet.vue'
import TransferenciasAjustesSheet from '@/components/dinero/TransferenciasAjustesSheet.vue'
import TransferenciaSheet from '@/components/dinero/TransferenciaSheet.vue'
import Transferencias from '@/pages/Transferencias.vue'
import { useStubs } from './helpers/mockSwitch.js'

const state = vi.hoisted(() => ({ api: vi.fn(), push: vi.fn(), live: [] }))

vi.mock('@/composables/useCompras', async (original) => ({
  ...(await original()),
  comprasApi: (...args) => state.api(...args),
}))

vi.mock('@/composables/liveList', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      porComprar: () => ({
        useLiveList: (doctypes, refresh, options) => {
          state.live.push({ doctypes, refresh, options })
          return {}
        },
      }),
      porExplicar: async () => {
        const { ref } = await import('vue')
        return {
          sessionUser: () => state2.user,
          useLiveList: (doctypes, refresh, options) => {
            const fresh = ref(new Set())
            state2.live = { doctypes, refresh, options }
            return {
              fresh,
              mark: (before, after) =>
                (fresh.value = new Set(
                  after.filter((k) => !before.includes(k)),
                )),
            }
          },
        }
      },
    },
    importOriginal,
  ),
)

vi.mock('vue-router', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      porComprar: () => ({
        useRoute: () => ({ fullPath: '/compras?segment=por-comprar' }),
        useRouter: () => ({ push: state.push }),
      }),
      porExplicar: () => ({
        useRoute: () => ({ query: state2.query, params: {} }),
        useRouter: () => ({ push: state2.push }),
      }),
      transferencias: () => ({
        useRoute: () => ({ query: state3.query, params: {} }),
        useRouter: () => ({ replace: state3.replace }),
      }),
    },
    importOriginal,
  ),
)

vi.mock('@/components/ui', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      porComprar: async () => {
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
            props: ['modelValue', 'options', 'label'],
            emits: ['update:modelValue'],
            setup:
              (p, { emit, attrs }) =>
              () =>
                h(
                  'div',
                  attrs,
                  p.options.map((o) =>
                    h(
                      'button',
                      {
                        'aria-checked': String(o.value === p.modelValue),
                        'data-value': o.value,
                        onClick: () => emit('update:modelValue', o.value),
                      },
                      o.label,
                    ),
                  ),
                ),
          },
          ChipGroup: {
            props: ['modelValue', 'options', 'label', 'testid'],
            emits: ['update:modelValue'],
            setup:
              (p, { emit }) =>
              () =>
                h(
                  'div',
                  p.options.map((o) =>
                    h(
                      'button',
                      {
                        'data-testid': `${p.testid}-${o.value}`,
                        'aria-pressed': String(p.modelValue.includes(o.value)),
                        onClick: () =>
                          emit(
                            'update:modelValue',
                            p.modelValue.includes(o.value)
                              ? p.modelValue.filter((v) => v !== o.value)
                              : [...p.modelValue, o.value],
                          ),
                      },
                      o.label,
                    ),
                  ),
                ),
          },
        }
      },
      porExplicar: async (importOriginal) => {
        const { h } = await import('vue')
        const real = await importOriginal()
        return {
          ...real,
          AppBar: {
            props: ['title'],
            setup:
              (p, { slots }) =>
              () =>
                h('div', [h('h1', p.title), slots.actions?.()]),
          },
          EmptyState: {
            props: ['title', 'message'],
            setup: (p) => () => h('p', { 'data-empty': '' }, p.title),
          },
          BottomSheet: {
            props: ['open', 'title'],
            setup:
              (p, { slots }) =>
              () =>
                p.open
                  ? h('div', { 'data-sheet': p.title }, [
                      h('h2', p.title),
                      slots.default?.(),
                      h('div', { 'data-sheet-actions': '' }, slots.actions?.()),
                    ])
                  : null,
          },
        }
      },
      transferencias: async () => {
        const { h } = await import('vue')
        const slotDiv = (name) => ({
          props: [
            'open',
            'title',
            'label',
            'value',
            'hint',
            'tone',
            'pressed',
            'chips',
            'modelValue',
            'options',
            'state',
            'message',
          ],
          emits: ['click', 'update:modelValue'],
          setup:
            (p, { slots, attrs, emit }) =>
            () =>
              h(
                'div',
                {
                  ...attrs,
                  [`data-stub-${name}`]: '',
                  onClick: () => emit('click'),
                },
                [
                  p.title ? h('h2', p.title) : null,
                  p.label ? h('span', p.label) : null,
                  p.value !== undefined ? h('span', String(p.value)) : null,
                  p.hint ? h('span', p.hint) : null,
                  p.message ? h('p', p.message) : null,
                  ...(p.chips || []).map((c) =>
                    h(
                      'button',
                      {
                        'data-chip': c.value,
                        onClick: (e) => (
                          e.stopPropagation(),
                          emit('update:modelValue', c.value)
                        ),
                      },
                      `${c.label}${c.count ? ` ${c.count}` : ''}`,
                    ),
                  ),
                  slots.default?.(),
                  slots.actions?.(),
                ],
              ),
        })
        return {
          AppBar: {
            props: ['title'],
            setup:
              (p, { slots }) =>
              () =>
                h('header', [h('h1', p.title), slots.actions?.()]),
          },
          BottomSheet: {
            props: ['open', 'title', 'subtitle'],
            setup:
              (p, { slots }) =>
              () =>
                p.open
                  ? h('div', { 'data-sheet': p.title }, [
                      h('h2', p.title),
                      slots.default?.(),
                      h('div', { 'data-sheet-actions': '' }, slots.actions?.()),
                    ])
                  : null,
          },
          EmptyState: slotDiv('empty'),
          Fab: slotDiv('fab'),
          FilterChips: slotDiv('chips'),
          KpiTile: slotDiv('kpi'),
          Segmented: slotDiv('segmented'),
          StatusChip: {
            props: ['label', 'tone'],
            setup: (p) => () =>
              h('span', { 'data-chip-estado': p.tone }, p.label),
          },
        }
      },
    },
    importOriginal,
  ),
)

const state2 = vi.hoisted(() => ({
  call: vi.fn(),
  query: {},
  push: vi.fn(),
  live: null,
  user: '',
  toasts: [],
}))

vi.mock('frappe-ui', async () => {
  const base = await (
    await import('./helpers/frappeUi.js')
  ).frappeUi(['Button', 'call', 'createResource', 'toast'])
  return (await import('./helpers/mockSwitch.js')).switchable(
    {
      porExplicar: async () => {
        const { h } = await import('vue')
        return {
          call: (...args) => state2.call(...args),
          toast: { error: (text) => state2.toasts.push(text) },
          Button: {
            props: ['label', 'variant', 'loading', 'disabled', 'type'],
            emits: ['click'],
            setup:
              (props, { emit, attrs }) =>
              () =>
                h(
                  'button',
                  {
                    ...attrs,
                    type: props.type || 'button',
                    disabled: props.disabled,
                    onClick: () => emit('click'),
                  },
                  props.label,
                ),
          },
        }
      },
      transferencias: async () => {
        const { h } = await import('vue')
        return {
          call: (...args) => state3.call(...args),
          toast: { error: (text) => state3.toasts.push(text) },
          Button: {
            props: [
              'label',
              'variant',
              'loading',
              'disabled',
              'type',
              'theme',
              'icon',
            ],
            emits: ['click'],
            setup:
              (props, { emit, attrs }) =>
              () =>
                h(
                  'button',
                  {
                    ...attrs,
                    type: 'button',
                    disabled: props.disabled,
                    onClick: () => emit('click'),
                  },
                  props.label,
                ),
          },
        }
      },
    },
    () => base,
  )
})

const state3 = vi.hoisted(() => ({
  call: vi.fn(),
  query: {},
  replace: vi.fn(),
  toasts: [],
}))

vi.mock('@/components/ui/imageFiles', () => ({ prepareImage: async (f) => f }))
vi.mock('@/utils/scrollWithin', async (importOriginal) => {
  const real = await importOriginal()
  return { ...real, scrollWithin: vi.fn(real.scrollWithin) }
})

// Compras › Por comprar: the queue Muelle proposes (doco por_comprar), its
// blocks per supplier (folded to one header row, remembered per device), the
// supplier sheet and the owner's settings sheet.
describe('porComprar', () => {
  beforeAll(() => useStubs('porComprar'))

  const API = 'doco.workspaces.por_comprar'

  function line(over = {}) {
    return {
      item: 'PANT-11',
      item_name: 'Pantalla iPhone 11 Incell',
      item_group: 'Pantallas',
      uom: 'Pieza',
      stock_uom: 'Pieza',
      proposed: true,
      qty: 4,
      pack: 1,
      stock_qty: 4,
      sold: 9,
      on_hand: 0,
      on_way: 0,
      per_week: 1.1,
      floor: 2,
      target: 4,
      min: false,
      minimum: 0,
      cover_days: 0,
      state: 'agotado',
      supplier: 'SUP-ALT',
      price: 412,
      price_date: '2026-11-03',
      price_source: 'lista',
      price_currency: 'MXN',
      price_stale: false,
      price_foreign: false,
      offers: [
        {
          supplier: 'SUP-ALT',
          price: 412,
          price_date: '2026-11-03',
          price_source: 'lista',
          price_currency: 'MXN',
          price_stale: false,
          price_foreign: false,
          price_extra: false,
        },
        {
          supplier: 'SUP-PIX',
          price: 438,
          price_date: '2026-11-12',
          price_source: 'compra',
          price_currency: 'MXN',
          price_stale: false,
          price_foreign: false,
          price_extra: false,
        },
      ],
      in_draft: null,
      ...over,
    }
  }

  function queue(over = {}) {
    return {
      on: 1,
      can_configure: true,
      can_add: true,
      quantities_only: false,
      company: 'Doco',
      currency: 'MXN',
      today: '2026-11-23',
      weeks: 8,
      cycle: 14,
      lead: 7,
      receive_at: null,
      needs_receive_at: false,
      reason: null,
      hidden: 0,
      capped: 0,
      lines: [
        line(),
        line({
          item: 'BAT-A32',
          item_name: 'Batería Samsung A32',
          qty: 5,
          sold: 14,
          on_hand: 1,
          cover_days: 4,
          state: 'dias',
          price: 96,
        }),
        line({
          item: 'MICA-13',
          item_name: 'Mica cristal iPhone 13',
          qty: 11,
          sold: 33,
          on_hand: 0,
          supplier: 'SUP-PIX',
          price: 14,
          offers: [
            {
              supplier: 'SUP-PIX',
              price: 14,
              price_currency: 'MXN',
              price_extra: false,
            },
          ],
        }),
        line({
          item: 'FUNDA-G54',
          item_name: 'Funda uso rudo G54',
          qty: 3,
          sold: 8,
          supplier: null,
          price: null,
          offers: [],
        }),
      ],
      suppliers: [
        {
          supplier: 'SUP-ALT',
          label: 'Refacciones Altamar',
          lead_days: 7,
          lead_source: 'proveedor',
        },
        {
          supplier: 'SUP-PIX',
          label: 'Mayoreo Pixel',
          lead_days: 3,
          lead_source: 'medido',
        },
      ],
      drafts: [],
      ...over,
    }
  }

  const flush = async () => {
    for (let i = 0; i < 8; i += 1) {
      await Promise.resolve()
      await nextTick()
    }
  }

  describe('porComprar helpers', () => {
    it('groups by supplier, most urgent first, «Sin proveedor» last', () => {
      const blocks = blocksOf(queue())
      expect(blocks.map((b) => b.supplier)).toEqual(['SUP-ALT', 'SUP-PIX', ''])
      expect(blocks[0].entries.map((e) => e.line.item)).toEqual([
        'PANT-11',
        'BAT-A32',
      ])
      // 4 × 412 + 5 × 96
      expect(blocks[0].amount).toBe(2128)
      expect(blocks[0].open).toHaveLength(2)
      expect(blocks[2].amount).toBe(0)
    })

    it('sorts by what sold and by what is left', () => {
      const q = queue()
      const sold = blocksOf(q, { sort: 'vendido' })
      expect(sold[0].supplier).toBe('SUP-PIX')
      expect(blocksOf(q, { sort: 'vendido' })[1].entries[0].line.item).toBe(
        'BAT-A32',
      )
      const left = blocksOf(q, { sort: 'quedan' })
      expect(left[0].entries.map((e) => e.line.item)).toEqual([
        'PANT-11',
        'BAT-A32',
      ])
    })

    it('a supplier picked on screen moves the line to its block with its price', () => {
      const blocks = blocksOf(queue(), { picks: { 'PANT-11': 'SUP-PIX' } })
      const pixel = blocks.find((b) => b.supplier === 'SUP-PIX')
      expect(pixel.entries.map((e) => e.line.item)).toEqual([
        'PANT-11',
        'MICA-13',
      ])
      expect(pixel.amount).toBe(4 * 438 + 11 * 14)
    })

    it('a price in another currency stays out of the block total', () => {
      const q = queue({
        lines: [
          line({ price_foreign: true, price_currency: 'USD', price: 20 }),
          line({ item: 'X', qty: 2, price: 10 }),
        ],
      })
      expect(blocksOf(q)[0].amount).toBe(20)
    })

    it('a block with a draft shows the draft amount and leaves the list', () => {
      const q = queue({
        lines: [
          line({ in_draft: { order: 'PUR-ORD-1', qty: 4 } }),
          line({ item: 'X' }),
        ],
        drafts: [
          {
            supplier: 'SUP-ALT',
            order: 'PUR-ORD-1',
            count: 3,
            net_total: 3193,
            currency: 'MXN',
            created_here: true,
          },
        ],
      })
      const [block] = blocksOf(q)
      expect(block.draft.order).toBe('PUR-ORD-1')
      expect(block.amount).toBe(3193)
      expect(block.open.map((e) => e.line.item)).toEqual(['X'])
      expect([...draftsShown(q)]).toEqual(['PUR-ORD-1'])
      expect(proposedCount(q)).toBe(1)
    })

    it('a tap on its way shows in the block: in or out of the draft, the total moved by what changed', () => {
      const q = queue({
        lines: [
          line({ in_draft: { order: 'PUR-ORD-1', qty: 4 } }),
          line({ item: 'BAT-A32', qty: 5, price: 96 }),
        ],
        drafts: [
          {
            supplier: 'SUP-ALT',
            order: 'PUR-ORD-1',
            count: 1,
            net_total: 1648,
            currency: 'MXN',
          },
        ],
      })
      // BAT-A32 added, then PANT-11 stepped to 6 while its save waits
      const added = placedQueue(q, {
        'BAT-A32': { qty: 5, supplier: 'SUP-ALT' },
      })
      const [block] = blocksOf(added, { typed: { 'PANT-11': 6 } })
      expect(block.added).toBe(2)
      expect(block.open).toHaveLength(0)
      // 1648 + 5 × 96 + 2 × 412
      expect(block.amount).toBe(1648 + 480 + 824)
      expect(proposedCount(added)).toBe(0)
      // PANT-11 taken out: the draft's total drops by its line
      const [out] = blocksOf(placedQueue(q, { 'PANT-11': { out: true } }))
      expect(out.draft).toBeNull()
      expect(out.open.map((e) => e.line.item)).toEqual(['PANT-11', 'BAT-A32'])
      expect(placedQueue(q, {})).toBe(q)
    })

    it('a draft a tap is still making waits for its name, then takes the one the write answered', () => {
      const q = placedQueue(queue(), {
        'PANT-11': { qty: 4, supplier: 'SUP-ALT' },
      })
      const [making] = blocksOf(q)
      expect(making.draft).toEqual({ supplier: 'SUP-ALT', order: null })
      // no server total yet: the lines in the draft
      expect(making.amount).toBe(4 * 412)
      const [named] = blocksOf(q, { orders: { 'SUP-ALT': 'PUR-ORD-9' } })
      expect(named.draft.order).toBe('PUR-ORD-9')
    })

    it('a supplier picked on screen and added keeps the line in that block', () => {
      const q = placedQueue(queue(), {
        'PANT-11': { qty: 4, supplier: 'SUP-PIX' },
      })
      const pixel = blocksOf(q).find((b) => b.supplier === 'SUP-PIX')
      expect(pixel.entries.map((e) => e.line.item)).toContain('PANT-11')
      expect(pixel.added).toBe(1)
    })

    it('a product struck on screen takes the server line’s place until the next visit', () => {
      const q = queue()
      const struckLine = {
        line: { ...q.lines[0], in_draft: null },
        rank: 0,
        always: false,
        was: { inDraft: false, qty: 4, supplier: 'SUP-ALT' },
      }
      const [block] = blocksOf(q, { struck: [struckLine] })
      expect(block.entries.map((e) => e.line.item)).toEqual([
        'PANT-11',
        'BAT-A32',
      ])
      expect(block.entries[0].line.struck).toBe(struckLine)
      expect(block.total).toBe(1)
      // brought back: the line as it was, until a read lists it again
      const [back] = blocksOf(queue({ lines: q.lines.slice(1) }), {
        struck: [{ ...struckLine, shown: true }],
      })
      expect(back.entries[0].line.struck).toBeUndefined()
      expect(back.total).toBe(2)
    })

    it('a struck line brought back after a read shows in the draft it was in', () => {
      // PANT-11 was SUP-ALT's draft's only line; struck, the draft went and a read
      // no longer lists it
      const q = queue({ lines: queue().lines.slice(1) })
      const back = {
        line: { ...queue().lines[0], in_draft: null, placed_supplier: '' },
        rank: 0,
        always: false,
        was: { inDraft: true, qty: 6, supplier: 'SUP-ALT' },
        shown: true,
      }
      const [block] = blocksOf(q, { struck: [back] })
      expect(block.entries[0].line.item).toBe('PANT-11')
      expect(block.entries[0].line.in_draft).toEqual({ qty: 6 })
      expect(block.added).toBe(1)
      expect(block.open.map((e) => e.line.item)).toEqual(['BAT-A32'])
      expect(block.draft).toEqual({ supplier: 'SUP-ALT', order: null })
      // the draft's lines, not every line of the block
      expect(block.amount).toBe(6 * 412)
      // picked from another supplier: back in that supplier's block
      const pixel = blocksOf(q, {
        struck: [{ ...back, was: { ...back.was, supplier: 'SUP-PIX' } }],
      }).find((b) => b.supplier === 'SUP-PIX')
      expect(pixel.entries.map((e) => e.line.item)).toContain('PANT-11')
      expect(pixel.added).toBe(1)
    })

    it('a supplier block carries every one of its current lists', () => {
      const block = blocksOf(
        queue({
          suppliers: [
            {
              supplier: 'SUP-PIX',
              label: 'Mayoreo Pixel',
              lead_days: 7,
              lista: {
                name: 'micas',
                title: 'MICAS DICIEMBRE 2026.pdf',
                date: '2026-11-20',
                stale: false,
                all: [
                  {
                    name: 'fundas',
                    title: 'CASES DICIEMBRE 2026.pdf',
                    date: '2026-11-22',
                    stale: false,
                  },
                  {
                    name: 'micas',
                    title: 'MICAS DICIEMBRE 2026.pdf',
                    date: '2026-11-20',
                    stale: true,
                  },
                ],
              },
            },
          ],
        }),
      ).find((row) => row.supplier === 'SUP-PIX')
      expect(listChips(block, new Date('2026-11-23T00:00:00Z'))).toEqual([
        {
          name: 'fundas',
          title: 'CASES DICIEMBRE 2026.pdf',
          date: '2026-11-22',
          stale: false,
          text: `List ${shortDay('2026-11-22', new Date('2026-11-23T00:00:00Z'))}`,
        },
        {
          name: 'micas',
          title: 'MICAS DICIEMBRE 2026.pdf',
          date: '2026-11-20',
          stale: true,
          text: `List ${shortDay('2026-11-20', new Date('2026-11-23T00:00:00Z'))}`,
        },
      ])
    })

    it('a block whose list carries no list of lists keeps its one chip', () => {
      const block = blocksOf(
        queue({
          suppliers: [
            {
              supplier: 'SUP-PIX',
              label: 'Mayoreo Pixel',
              lead_days: 7,
              lista: {
                name: 'micas',
                title: '',
                date: '2026-11-20',
                stale: false,
              },
            },
          ],
        }),
      ).find((row) => row.supplier === 'SUP-PIX')
      expect(listChips(block).map((row) => row.name)).toEqual(['micas'])
    })

    it('reads the pill from state, never from a minimum alone', () => {
      expect(pillOf(line()).label).toBe('Out of stock')
      expect(pillOf(line({ state: 'min', minimum: 3 })).label).toBe('min 3')
      expect(
        pillOf(line({ state: 'dias', cover_days: 5, minimum: 3 })).label,
      ).toBe('5 days')
      // the model's day: red when the order cannot wait past today
      const soon = { state: 'dias', cover_days: 3, runs_out: '2026-12-10' }
      expect(pillOf(line({ ...soon, order_now: true }))).toMatchObject({
        kind: 'pide',
        label: `Runs out ${shortDay('2026-12-10')}`,
        short: shortDay('2026-12-10'),
      })
      expect(pillOf(line({ ...soon, order_now: false })).kind).toBe('dias')
    })

    it('the search finds a product or a supplier', () => {
      expect(
        blocksOf(queue(), { search: 'bateria' }).flatMap((b) =>
          b.entries.map((e) => e.line.item),
        ),
      ).toEqual(['BAT-A32'])
      expect(
        blocksOf(queue(), { search: 'pixel' }).map((b) => b.supplier),
      ).toEqual(['SUP-PIX'])
    })

    it('block order: by the most urgent line of each supplier, «Sin proveedor» last even when it is the most urgent', () => {
      const q = queue({
        lines: [
          line({ item: 'NADIE', supplier: null, price: null, offers: [] }),
          line({ item: 'PIX-1', supplier: 'SUP-PIX', sold: 2 }),
          line({ item: 'ALT-1', supplier: 'SUP-ALT', sold: 40 }),
        ],
      })
      expect(blocksOf(q).map((b) => b.supplier)).toEqual([
        'SUP-PIX',
        'SUP-ALT',
        '',
      ])
      expect(blocksOf(q, { sort: 'vendido' }).map((b) => b.supplier)).toEqual([
        'SUP-ALT',
        'SUP-PIX',
        '',
      ])
    })

    it('folded by default: two or more blocks start folded, a block alone starts open', () => {
      const blocks = blocksOf(queue())
      expect([...openBlocks(blocks)]).toEqual([])
      expect([...openBlocks(blocks.slice(0, 1))]).toEqual(['SUP-ALT'])
    })

    it('the person’s own choice on this device wins over the default', () => {
      const blocks = blocksOf(queue())
      expect([
        ...openBlocks(blocks, {
          remembered: { 'SUP-PIX': true, 'sin-proveedor': true },
        }),
      ]).toEqual(['SUP-PIX', 'sin-proveedor'])
      expect([
        ...openBlocks(blocks.slice(0, 1), { remembered: { 'SUP-ALT': false } }),
      ]).toEqual([])
    })

    it('a search opens every block it found, over what was folded; a tap during it lasts for it', () => {
      const q = queue()
      const found = blocksOf(q, { search: 'bateria' })
      expect(
        openBlocks(found, {
          remembered: { 'SUP-ALT': false },
          search: 'bateria',
        }),
      ).toEqual(new Set(['SUP-ALT']))
      const many = blocksOf(q, { search: 'i' })
      expect(many.length).toBeGreaterThan(1)
      expect(openBlocks(many, { search: 'i' }).size).toBe(many.length)
      expect(
        openBlocks(many, { search: 'i', toggles: { 'SUP-PIX': false } }).has(
          'SUP-PIX',
        ),
      ).toBe(false)
      // spaces alone are no search
      expect(openBlocks(blocksOf(q), { search: '  ' }).size).toBe(0)
    })

    it('asks again on the «Vuelve a intentarlo» answer with the same request id', async () => {
      const busy = Object.assign(new Error('put'), {
        status: 417,
        exc_type: 'TimestampMismatchError',
      })
      const api = vi
        .fn()
        .mockRejectedValueOnce(busy)
        .mockRejectedValueOnce(busy)
        .mockResolvedValue({ name: 'PUR-ORD-1' })
      const args = { request_id: 'r1', supplier: 'S', lines: [] }
      await expect(putLines(args, { api, wait: 0 })).resolves.toEqual({
        name: 'PUR-ORD-1',
      })
      expect(api).toHaveBeenCalledTimes(3)
      expect(api.mock.calls.every(([, a]) => a.request_id === 'r1')).toBe(true)
      const refused = Object.assign(new Error('put'), {
        status: 417,
        exc_type: 'ValidationError',
      })
      expect(asksAgain(refused)).toBe(false)
      const once = vi.fn().mockRejectedValue(refused)
      await expect(putLines(args, { api: once, wait: 0 })).rejects.toBe(refused)
      expect(once).toHaveBeenCalledTimes(1)
    })
  })

  describe('Por comprar queue', () => {
    let host, app, events
    beforeEach(() => {
      state.api.mockReset()
      state.push.mockReset()
      state.live.length = 0
      localStorage.clear()
      host = document.createElement('div')
      document.body.appendChild(host)
      events = { on: vi.fn(), count: vi.fn(), drafts: vi.fn() }
    })
    afterEach(() => {
      app?.unmount()
      host.remove()
    })
    const mount = (props = {}) => {
      app = createApp({
        render: () =>
          h(PorComprarCola, {
            onOn: events.on,
            onCount: events.count,
            onDrafts: events.drafts,
            ...props,
          }),
      })
      app.config.globalProperties.__ = globalThis.__
      app.mount(host)
    }
    const answer = (handlers) =>
      state.api.mockImplementation(async (method, args) => {
        const name = method.replace(`${API}.`, '')
        const reply = handlers[name]
        if (!reply) throw new Error(`unexpected ${method}`)
        return typeof reply === 'function' ? reply(args) : reply
      })
    const calls = (name) =>
      state.api.mock.calls.filter(([m]) => m === `${API}.${name}`)
    const block = (key) => host.querySelector(`[data-pc-bloque="${key}"]`)
    const openBlock = async (key) => {
      block(key).querySelector('[data-pc-plegar]').click()
      await flush()
    }

    it('off: the owner sees one tile with the switch, and one tap turns it on', async () => {
      let on = 0
      answer({
        queue: () => (on ? queue() : { on: 0, can_configure: true }),
        save_settings: () => {
          on = 1
          return {}
        },
      })
      mount()
      await flush()
      expect(host.querySelector('[data-pc-apagado]')).not.toBeNull()
      expect(host.querySelector('[data-pc-orden]')).toBeNull()
      expect(host.querySelectorAll('[data-pc-bloque]')).toHaveLength(0)
      host.querySelector('[data-pc-encender]').click()
      await flush()
      expect(calls('save_settings')[0][1]).toEqual({ on: 1 })
      expect(host.querySelectorAll('[data-pc-bloque]')).toHaveLength(3)
    })

    it('off: a worker who cannot set it up sees nothing', async () => {
      answer({ queue: { on: 0, can_configure: false } })
      mount()
      await flush()
      expect(host.querySelector('[data-por-comprar]')).toBeNull()
      expect(events.on).toHaveBeenLastCalledWith(false)
    })

    it('off with two stores and no «Recibe en»: the tile opens the sheet with the field lit', async () => {
      answer({
        queue: { on: 0, can_configure: true, needs_receive_at: true },
        settings: {
          on: 0,
          weeks: 8,
          cycle: 14,
          lead: 7,
          groups: [],
          warehouses: [],
          receive_at: null,
          asks_receive_at: true,
          options: {
            weeks: [4, 8, 12],
            groups: [],
            warehouses: [
              { value: 'Centro - D', label: 'Centro' },
              { value: 'Norte - D', label: 'Plaza Norte' },
            ],
          },
        },
      })
      mount()
      await flush()
      host.querySelector('[data-pc-encender]').click()
      await flush()
      expect(calls('save_settings')).toHaveLength(0)
      const select = host.querySelector('[data-pc-recibe]')
      expect(select.getAttribute('aria-invalid')).toBe('true')
      expect(host.querySelector('[data-pc-guardar]').disabled).toBe(true)
    })

    it('shows the blocks, the top one first, every block action tonal, and the count', async () => {
      answer({ queue: queue() })
      mount()
      await flush()
      const blocks = [...host.querySelectorAll('[data-pc-bloque]')]
      expect(blocks.map((b) => b.dataset.pcBloque)).toEqual([
        'SUP-ALT',
        'SUP-PIX',
        'sin-proveedor',
      ])
      // A phone's button is the icon and its count; the words are its label.
      const adds = [...host.querySelectorAll('[data-pc-agregar]')]
      expect(adds.map((b) => b.getAttribute('aria-label'))).toEqual([
        'Add 2',
        'Add 1',
      ])
      expect(adds.map((b) => b.textContent.trim())).toEqual(['2', '1'])
      // the screen's one filled button is «Nueva compra»: the top block leads by
      // its place, every block's action is the kit's tonal button
      expect(adds[0].closest('[data-pc-bloque]').dataset.pcBloque).toBe(
        'SUP-ALT',
      )
      expect(adds.map((b) => b.dataset.kitButton)).toEqual(['subtle', 'subtle'])
      expect(
        blocks[0].querySelector('[data-pc-importe]').textContent,
      ).toContain('2,128')
      expect(events.count).toHaveBeenLastCalledWith(4)
      // «Sin proveedor»: the price slot is the supplier chip and the add waits
      await openBlock('sin-proveedor')
      const funda = host.querySelector('[data-pc-linea="FUNDA-G54"]')
      expect(funda.querySelector('[data-pc-proveedor]')).not.toBeNull()
      expect(funda.querySelector('[data-pc-linea-agregar]').disabled).toBe(true)
    })

    it('sorts by each chip', async () => {
      answer({ queue: queue() })
      mount()
      await flush()
      host.querySelector('[data-pc-sort="vendido"]').click()
      await flush()
      expect(
        host
          .querySelector('[data-pc-sort="vendido"]')
          .getAttribute('aria-pressed'),
      ).toBe('true')
      expect(host.querySelector('[data-pc-bloque]').dataset.pcBloque).toBe(
        'SUP-PIX',
      )
      host.querySelector('[data-pc-sort="quedan"]').click()
      await flush()
      expect(host.querySelector('[data-pc-bloque]').dataset.pcBloque).toBe(
        'SUP-ALT',
      )
    })

    it('«Agregar N» shows the lines in the draft at once, posts the block once and reads the queue once after the run', async () => {
      vi.useFakeTimers()
      try {
        let arrive
        answer({
          queue: queue(),
          put: () =>
            new Promise((resolve) => {
              arrive = () => resolve({ name: 'PUR-ORD-9', created: true })
            }),
        })
        mount()
        await flush()
        block('SUP-ALT').querySelector('[data-pc-agregar]').click()
        await flush()
        // at the tap: the lines are in the draft, «Revisar» waits for its name
        const header = block('SUP-ALT')
        expect(header.querySelector('[data-pc-agregar]')).toBeNull()
        expect(
          header.querySelector('[data-pc-borrador]').textContent.trim(),
        ).toBe('Draft 2 of 2')
        const review = header.querySelector('[data-pc-revisar]')
        expect(review.getAttribute('aria-busy')).toBe('true')
        expect(events.count).toHaveBeenLastCalledWith(2)
        const puts = calls('put')
        expect(puts).toHaveLength(1)
        expect(puts[0][1]).toMatchObject({
          supplier: 'SUP-ALT',
          lines: [
            { item: 'PANT-11', qty: 4 },
            { item: 'BAT-A32', qty: 5 },
          ],
        })
        expect(puts[0][1].request_id).toBeTruthy()
        arrive()
        await flush()
        // the write's answer names the draft before any read
        expect(
          block('SUP-ALT')
            .querySelector('[data-pc-revisar]')
            .getAttribute('aria-busy'),
        ).toBeNull()
        expect(calls('queue')).toHaveLength(1)
        await vi.advanceTimersByTimeAsync(1000)
        await flush()
        expect(calls('queue')).toHaveLength(2)
      } finally {
        vi.useRealTimers()
      }
    })

    it('taps on several blocks in a row: one put each, behind each other, and one read after the run', async () => {
      vi.useFakeTimers()
      try {
        const arrivals = []
        answer({
          queue: queue(),
          put: (args) =>
            new Promise((resolve) =>
              arrivals.push(() =>
                resolve({ name: `PUR-${args.supplier}`, created: true }),
              ),
            ),
        })
        mount()
        await flush()
        block('SUP-ALT').querySelector('[data-pc-agregar]').click()
        block('SUP-PIX').querySelector('[data-pc-agregar]').click()
        await flush()
        // both show at once; the second waits for the first
        expect(host.querySelectorAll('[data-pc-agregar]')).toHaveLength(0)
        expect(calls('put')).toHaveLength(1)
        arrivals.shift()()
        await flush()
        expect(calls('put').map(([, args]) => args.supplier)).toEqual([
          'SUP-ALT',
          'SUP-PIX',
        ])
        await vi.advanceTimersByTimeAsync(600)
        arrivals.shift()()
        await flush()
        expect(calls('queue')).toHaveLength(1)
        await vi.advanceTimersByTimeAsync(1000)
        await flush()
        expect(calls('queue')).toHaveLength(2)
      } finally {
        vi.useRealTimers()
      }
    })

    it('a refused put brings the lines back with the reason and a way to try again', async () => {
      vi.useFakeTimers()
      try {
        let refuse = true
        answer({
          queue: queue(),
          put: () => {
            if (refuse) {
              const error = new Error('Ese proveedor está desactivado.')
              error.messages = ['Ese proveedor está desactivado. Elige otro.']
              throw error
            }
            return { name: 'PUR-ORD-9' }
          },
        })
        mount()
        await flush()
        await openBlock('SUP-ALT')
        const add = () =>
          host.querySelector(
            '[data-pc-linea="PANT-11"] [data-pc-linea-agregar]',
          )
        add().click()
        await flush()
        expect(add().dataset.pcLineaAgregar).toBe('no')
        const alert = host.querySelector('[data-pc-problema]')
        expect(alert.textContent).toContain('desactivado')
        expect(
          block('SUP-ALT').querySelector('[data-pc-agregar]'),
        ).not.toBeNull()
        refuse = false
        alert.querySelector('button').click()
        await flush()
        expect(add().dataset.pcLineaAgregar).toBe('agregada')
        expect(host.querySelector('[data-pc-problema]')).toBeNull()
        expect(calls('put')).toHaveLength(2)
      } finally {
        vi.useRealTimers()
      }
    })

    const refusal = () => {
      const error = new Error('Ese proveedor está desactivado.')
      error.messages = ['Ese proveedor está desactivado. Elige otro.']
      return error
    }

    it('a refusal in a run of taps keeps its reason while the next write of the run saves', async () => {
      vi.useFakeTimers()
      try {
        answer({
          queue: queue(),
          put: (args) => {
            if (args.supplier === 'SUP-ALT') throw refusal()
            return { name: 'PUR-ORD-9', created: true }
          },
        })
        mount()
        await flush()
        block('SUP-ALT').querySelector('[data-pc-agregar]').click()
        block('SUP-PIX').querySelector('[data-pc-agregar]').click()
        await flush()
        expect(calls('put').map(([, args]) => args.supplier)).toEqual([
          'SUP-ALT',
          'SUP-PIX',
        ])
        // SUP-ALT's lines are back, SUP-PIX's stay in its draft
        expect(
          block('SUP-ALT').querySelector('[data-pc-agregar]'),
        ).not.toBeNull()
        expect(
          block('SUP-PIX').querySelector('[data-pc-revisar]'),
        ).not.toBeNull()
        const alert = host.querySelector('[data-pc-problema]')
        expect(alert.textContent).toContain('desactivado')
        expect(alert.querySelector('button')).not.toBeNull()
        // the read after the run says nothing over it
        await vi.advanceTimersByTimeAsync(1000)
        await flush()
        expect(host.querySelector('[data-pc-problema]')).not.toBeNull()
      } finally {
        vi.useRealTimers()
      }
    })

    it('two refusals in one run: «Volver a intentar» sends both again, in order', async () => {
      vi.useFakeTimers()
      try {
        let refuse = true
        answer({
          queue: queue(),
          put: (args) => {
            if (refuse) throw refusal()
            return { name: `PUR-${args.supplier}`, created: true }
          },
        })
        mount()
        await flush()
        block('SUP-ALT').querySelector('[data-pc-agregar]').click()
        block('SUP-PIX').querySelector('[data-pc-agregar]').click()
        await flush()
        expect(
          block('SUP-ALT').querySelector('[data-pc-agregar]'),
        ).not.toBeNull()
        expect(
          block('SUP-PIX').querySelector('[data-pc-agregar]'),
        ).not.toBeNull()
        refuse = false
        host.querySelector('[data-pc-problema] button').click()
        await flush()
        expect(calls('put').map(([, args]) => args.supplier)).toEqual([
          'SUP-ALT',
          'SUP-PIX',
          'SUP-ALT',
          'SUP-PIX',
        ])
        expect(host.querySelectorAll('[data-pc-agregar]')).toHaveLength(0)
        expect(host.querySelector('[data-pc-problema]')).toBeNull()
      } finally {
        vi.useRealTimers()
      }
    })

    it('a new tap clears the last refusal’s reason', async () => {
      vi.useFakeTimers()
      try {
        answer({
          queue: queue(),
          put: (args) => {
            if (args.supplier === 'SUP-ALT') throw refusal()
            return { name: 'PUR-ORD-9', created: true }
          },
        })
        mount()
        await flush()
        block('SUP-ALT').querySelector('[data-pc-agregar]').click()
        await flush()
        expect(host.querySelector('[data-pc-problema]')).not.toBeNull()
        block('SUP-PIX').querySelector('[data-pc-agregar]').click()
        await flush()
        expect(host.querySelector('[data-pc-problema]')).toBeNull()
      } finally {
        vi.useRealTimers()
      }
    })

    it('a line answers its taps while its save is on its way: added, then out, in order', async () => {
      vi.useFakeTimers()
      try {
        let arrive
        answer({
          queue: queue(),
          put: (args) =>
            args.lines[0].qty
              ? new Promise((resolve) => {
                  arrive = () => resolve({ name: 'PUR-ORD-9', created: true })
                })
              : { name: 'PUR-ORD-9', deleted: true },
        })
        mount()
        await flush()
        await openBlock('SUP-ALT')
        const add = () =>
          host.querySelector(
            '[data-pc-linea="PANT-11"] [data-pc-linea-agregar]',
          )
        add().click()
        await flush()
        expect(add().disabled).toBe(false)
        expect(add().dataset.pcLineaAgregar).toBe('agregada')
        add().click()
        await flush()
        expect(add().dataset.pcLineaAgregar).toBe('no')
        expect(calls('put')).toHaveLength(1)
        arrive()
        await flush()
        expect(calls('put').map(([, args]) => args.lines)).toEqual([
          [{ item: 'PANT-11', qty: 4 }],
          [{ item: 'PANT-11', qty: 0 }],
        ])
        expect(add().dataset.pcLineaAgregar).toBe('no')
      } finally {
        vi.useRealTimers()
      }
    })

    it('«Revisar» opens the draft the queue filled', async () => {
      answer({
        queue: queue({
          lines: [line({ in_draft: { order: 'PUR-ORD-1', qty: 4 } })],
          drafts: [
            {
              supplier: 'SUP-ALT',
              order: 'PUR-ORD-1',
              count: 1,
              net_total: 1648,
              currency: 'MXN',
            },
          ],
        }),
      })
      mount()
      await flush()
      expect(host.querySelector('[data-pc-agregar]')).toBeNull()
      host.querySelector('[data-pc-revisar]').click()
      expect(state.push).toHaveBeenCalledWith({
        name: 'CompraOrden',
        params: { name: 'PUR-ORD-1' },
        query: { list: '/compras?segment=por-comprar' },
      })
      expect([...events.drafts.mock.calls.at(-1)[0]]).toEqual(['PUR-ORD-1'])
    })

    it('stepper to 0 hides the product in place; «Siempre» and undo', async () => {
      let hidden = false
      answer({
        queue: () =>
          hidden
            ? queue({ lines: queue().lines.slice(1), hidden: 1 })
            : queue(),
        hide: (args) => {
          hidden = true
          return {
            item: args.item,
            until: args.always ? null : '2026-12-07',
            always: Boolean(args.always),
          }
        },
        show: (args) => {
          hidden = false
          return { item: args.item, until: null, always: false }
        },
      })
      mount()
      await flush()
      await openBlock('SUP-ALT')
      const row = () => host.querySelector('[data-pc-linea="PANT-11"]')
      // 4 → 0 by typing
      const input = row().querySelector('input')
      input.value = '0'
      input.dispatchEvent(new Event('change'))
      await flush()
      expect(calls('hide')[0][1]).toEqual({ item: 'PANT-11' })
      expect(row().querySelector('[data-pc-oculta]')).not.toBeNull()
      expect(
        row()
          .querySelector('[data-pc-ocultar-dias]')
          .getAttribute('aria-pressed'),
      ).toBe('true')
      row().querySelector('[data-pc-ocultar-siempre]').click()
      await flush()
      expect(calls('hide')[1][1]).toEqual({ item: 'PANT-11', always: 1 })
      expect(
        row()
          .querySelector('[data-pc-ocultar-siempre]')
          .getAttribute('aria-pressed'),
      ).toBe('true')
      row().querySelector('[data-pc-deshacer]').click()
      await flush()
      expect(calls('show')[0][1]).toEqual({ item: 'PANT-11' })
      expect(row().querySelector('[data-pc-oculta]')).toBeNull()
    })

    it('undo on a line struck out of its draft, after a read: back in the draft at once', async () => {
      vi.useFakeTimers()
      try {
        let hidden = false
        let arrive
        const pixel = queue().lines[2]
        const inDraft = queue({
          lines: [line({ in_draft: { order: 'PUR-ORD-1', qty: 4 } }), pixel],
          drafts: [
            {
              supplier: 'SUP-ALT',
              order: 'PUR-ORD-1',
              count: 1,
              net_total: 1648,
              currency: 'MXN',
            },
          ],
        })
        answer({
          queue: () =>
            hidden ? queue({ lines: [pixel], hidden: 1 }) : inDraft,
          put: (args) =>
            args.lines[0].qty
              ? new Promise((resolve) => {
                  arrive = () => {
                    hidden = false
                    resolve({ name: 'PUR-ORD-2', created: true })
                  }
                })
              : { name: 'PUR-ORD-1', deleted: true },
          hide: (args) => {
            hidden = true
            return { item: args.item, until: '2026-12-07', always: false }
          },
          show: (args) => ({ item: args.item, until: null, always: false }),
        })
        mount()
        await flush()
        await openBlock('SUP-ALT')
        const row = () => host.querySelector('[data-pc-linea="PANT-11"]')
        const input = row().querySelector('input')
        input.value = '0'
        input.dispatchEvent(new Event('change'))
        await flush()
        // the read after the strike no longer lists it
        await vi.advanceTimersByTimeAsync(1000)
        await flush()
        expect(calls('queue')).toHaveLength(2)
        expect(row().querySelector('[data-pc-oculta]')).not.toBeNull()
        row().querySelector('[data-pc-deshacer]').click()
        await flush()
        expect(
          row().querySelector('[data-pc-linea-agregar]').dataset.pcLineaAgregar,
        ).toBe('agregada')
        expect(block('SUP-ALT').querySelector('[data-pc-agregar]')).toBeNull()
        expect(
          block('SUP-ALT').querySelector('[data-pc-revisar]'),
        ).not.toBeNull()
        expect(calls('put').at(-1)[1].lines).toEqual([
          { item: 'PANT-11', qty: 4 },
        ])
        arrive()
        await flush()
        expect(
          row().querySelector('[data-pc-linea-agregar]').dataset.pcLineaAgregar,
        ).toBe('agregada')
      } finally {
        vi.useRealTimers()
      }
    })

    it('«Ocultos N» unfolds the hidden products and brings one back', async () => {
      answer({
        queue: queue({ hidden: 1 }),
        hidden: {
          rows: [
            {
              item: 'AUD-BT',
              item_name: 'Audífonos Bluetooth',
              until: null,
              always: true,
            },
          ],
          count: 1,
        },
        show: { item: 'AUD-BT' },
      })
      mount()
      await flush()
      host.querySelector('[data-pc-ocultos] button').click()
      await flush()
      const row = host.querySelector('[data-pc-oculto="AUD-BT"]')
      expect(row.textContent).toContain('Always')
      row.querySelector('[data-pc-traer]').click()
      await flush()
      expect(calls('show')[0][1]).toEqual({ item: 'AUD-BT' })
    })

    it('a supplier picked in the sheet regroups the line and opens its block', async () => {
      answer({ queue: queue() })
      mount()
      await flush()
      await openBlock('SUP-ALT')
      expect(block('SUP-PIX').hasAttribute('data-pc-plegado')).toBe(true)
      host
        .querySelector('[data-pc-linea="PANT-11"] [data-pc-precio-abrir]')
        .click()
      await flush()
      const sheet = host.querySelector('[data-pc-hoja]')
      expect(sheet).not.toBeNull()
      sheet.querySelector('[data-pc-oferta="SUP-PIX"]').click()
      await flush()
      const pixel = host.querySelector('[data-pc-bloque="SUP-PIX"]')
      expect(pixel.hasAttribute('data-pc-plegado')).toBe(false)
      expect(pixel.querySelector('[data-pc-linea="PANT-11"]')).not.toBeNull()
      expect(calls('put')).toHaveLength(0)
    })

    it('without the shop money: no price, no total, no currency sign', async () => {
      // as the server sends it: every key that starts with «price» is gone
      const lines = queue().lines.map((full) => ({
        ...Object.fromEntries(
          Object.entries(full).filter(([key]) => !key.startsWith('price')),
        ),
        offers: full.offers.map((o) => ({ supplier: o.supplier })),
      }))
      answer({ queue: queue({ quantities_only: true, lines }) })
      mount()
      await flush()
      expect(host.querySelector('[data-pc-importe]')).toBeNull()
      expect(host.querySelector('[data-pc-precio]')).toBeNull()
      expect(host.textContent).not.toContain('$')
    })

    it('the owner steps a supplier’s delivery days in place', async () => {
      vi.useFakeTimers()
      try {
        answer({
          queue: queue(),
          lead: (args) => ({ supplier: args.supplier, lead_days: args.days }),
        })
        mount()
        await flush()
        host
          .querySelector('[data-pc-bloque="SUP-PIX"] [data-pc-entrega]')
          .click()
        await flush()
        const stepper = host.querySelector(
          '[data-pc-bloque="SUP-PIX"] [data-pc-entrega-editar]',
        )
        stepper.querySelectorAll('button')[1].click()
        await flush()
        stepper.querySelectorAll('button')[1].click()
        await flush()
        vi.advanceTimersByTime(700)
        await flush()
        expect(calls('lead')).toEqual([
          [`${API}.lead`, { supplier: 'SUP-PIX', days: 5 }],
        ])
      } finally {
        vi.useRealTimers()
      }
    })

    it('a quantity stepped on an added line and left at once is saved', async () => {
      answer({
        queue: queue({
          lines: [line({ in_draft: { order: 'PUR-ORD-1', qty: 4 } })],
        }),
        put: { name: 'PUR-ORD-1' },
      })
      mount()
      await flush()
      // one supplier: its block opens by itself
      host
        .querySelector('[data-pc-linea="PANT-11"] [aria-label="One more"]')
        .click()
      await flush()
      expect(calls('put')).toHaveLength(0)
      app.unmount()
      app = null
      await flush()
      expect(calls('put').map(([, args]) => args.lines)).toEqual([
        [{ item: 'PANT-11', qty: 5 }],
      ])
      // the queue is gone: nothing reads it again
      expect(calls('queue')).toHaveLength(1)
    })

    it('delivery days stepped and left at once are saved; a refusal says so', async () => {
      state2.toasts.length = 0
      answer({
        queue: queue(),
        lead: () => {
          throw new Error('Not allowed to change it')
        },
      })
      mount()
      await flush()
      host.querySelector('[data-pc-bloque="SUP-PIX"] [data-pc-entrega]').click()
      await flush()
      host
        .querySelector('[data-pc-bloque="SUP-PIX"] [data-pc-entrega-editar]')
        .querySelectorAll('button')[1]
        .click()
      await flush()
      app.unmount()
      app = null
      await flush()
      expect(calls('lead')).toEqual([
        [`${API}.lead`, { supplier: 'SUP-PIX', days: 4 }],
      ])
      expect(state2.toasts.at(-1)).toMatch(
        /^The delivery days of .+ were not saved: Not allowed to change it$/,
      )
    })

    it('a block added and left before its put is refused: a toast names the supplier', async () => {
      state2.toasts.length = 0
      const answers = []
      answer({
        queue: queue(),
        put: () =>
          new Promise((resolve, reject) => answers.push({ resolve, reject })),
      })
      mount()
      await flush()
      block('SUP-PIX').querySelector('[data-pc-agregar]').click()
      await flush()
      expect(answers).toHaveLength(1)
      app.unmount()
      app = null
      answers[0].reject(new Error('Ese proveedor está desactivado.'))
      await flush()
      expect(state2.toasts).toEqual([
        'The change to Mayoreo Pixel was not saved: Ese proveedor está desactivado.',
      ])
    })

    it('delivery days left while the last save is still on its way follow it', async () => {
      vi.useFakeTimers()
      try {
        let arrive
        answer({
          queue: queue(),
          lead: (args) =>
            args.days === 4
              ? new Promise((resolve) => {
                  arrive = () => resolve({ supplier: args.supplier })
                })
              : { supplier: args.supplier },
        })
        mount()
        await flush()
        host
          .querySelector('[data-pc-bloque="SUP-PIX"] [data-pc-entrega]')
          .click()
        await flush()
        const more = () =>
          host
            .querySelector(
              '[data-pc-bloque="SUP-PIX"] [data-pc-entrega-editar]',
            )
            .querySelectorAll('button')[1]
        more().click()
        await flush()
        vi.advanceTimersByTime(700)
        await flush()
        more().click()
        await flush()
        app.unmount()
        app = null
        await flush()
        expect(calls('lead').map(([, args]) => args.days)).toEqual([4])
        arrive()
        await flush()
        expect(calls('lead').map(([, args]) => args.days)).toEqual([4, 5])
      } finally {
        vi.useRealTimers()
      }
    })

    it('folded: one header row per supplier with no line on the page, «Agregar N» and the delivery days at hand', async () => {
      answer({ queue: queue() })
      mount()
      await flush()
      const blocks = [...host.querySelectorAll('[data-pc-bloque]')]
      expect(blocks.every((b) => b.hasAttribute('data-pc-plegado'))).toBe(true)
      expect(host.querySelector('[data-pc-linea]')).toBeNull()
      expect(host.querySelector('[data-pc-lineas]')).toBeNull()
      const toggle = blocks[0].querySelector('[data-pc-plegar]')
      expect(toggle.tagName).toBe('BUTTON')
      expect(toggle.getAttribute('type')).toBe('button')
      expect(toggle.getAttribute('aria-expanded')).toBe('false')
      // no button holds another one
      for (const button of host.querySelectorAll('button'))
        expect(button.querySelector('button')).toBeNull()
      // the toggle reads as the supplier and its total
      const label = toggle
        .getAttribute('aria-labelledby')
        .split(' ')
        .map((id) => host.querySelector(`[id="${id}"]`)?.textContent.trim())
        .join(' ')
      expect(label).toContain('Refacciones Altamar')
      expect(label).toContain('2,128')
      const meta = blocks[0].querySelector('[data-pc-productos]').parentElement
      expect(meta.textContent).toMatch(/^2 products\s*·\s*7 days$/)
      expect(
        blocks[2].querySelector('[data-pc-productos]').textContent.trim(),
      ).toBe('1 product')
      expect(blocks[0].querySelector('[data-pc-agregar]')).not.toBeNull()
      expect(blocks[1].querySelector('[data-pc-entrega]')).not.toBeNull()
    })

    it('a tap on the header opens the block and the device remembers it, with the sort and «Ocultos»', async () => {
      answer({ queue: queue({ hidden: 1 }), hidden: { rows: [], count: 1 } })
      mount()
      await flush()
      await openBlock('SUP-PIX')
      const toggle = block('SUP-PIX').querySelector('[data-pc-plegar]')
      expect(toggle.getAttribute('aria-expanded')).toBe('true')
      const lines = host.querySelector(
        `[id="${toggle.getAttribute('aria-controls')}"]`,
      )
      expect(lines.querySelector('[data-pc-linea="MICA-13"]')).not.toBeNull()
      host.querySelector('[data-pc-sort="quedan"]').click()
      host.querySelector('[data-pc-ocultos-abrir]').click()
      await flush()
      expect(JSON.parse(localStorage.getItem(PLIEGUE_STORAGE))).toEqual({
        Doco: { open: { 'SUP-PIX': true }, sort: 'quedan', hiddenOpen: true },
      })
      // a new visit on this device
      app.unmount()
      host.innerHTML = ''
      mount()
      await flush()
      expect(block('SUP-PIX').hasAttribute('data-pc-plegado')).toBe(false)
      expect(block('SUP-ALT').hasAttribute('data-pc-plegado')).toBe(true)
      expect(
        host
          .querySelector('[data-pc-sort="quedan"]')
          .getAttribute('aria-pressed'),
      ).toBe('true')
      expect(
        host
          .querySelector('[data-pc-ocultos-abrir]')
          .getAttribute('aria-expanded'),
      ).toBe('true')
      expect(calls('hidden').length).toBeGreaterThan(1)
      // folded again by a second tap
      await openBlock('SUP-PIX')
      expect(block('SUP-PIX').querySelector('[data-pc-linea]')).toBeNull()
      expect(
        JSON.parse(localStorage.getItem(PLIEGUE_STORAGE)).Doco.open['SUP-PIX'],
      ).toBe(false)
    })

    it('each company keeps its own memory', async () => {
      localStorage.setItem(
        PLIEGUE_STORAGE,
        JSON.stringify({
          Mumu: { open: { 'SUP-ALT': true }, sort: 'vendido' },
        }),
      )
      answer({ queue: queue() })
      mount()
      await flush()
      expect(block('SUP-ALT').hasAttribute('data-pc-plegado')).toBe(true)
      expect(
        host
          .querySelector('[data-pc-sort="alcanza"]')
          .getAttribute('aria-pressed'),
      ).toBe('true')
    })

    it('«Plegar todo» folds every block, «Abrir todo» opens them', async () => {
      answer({ queue: queue() })
      mount()
      await flush()
      const all = () => host.querySelector('[data-pc-plegar-todo]')
      expect(all().getAttribute('aria-label')).toBe('Open all')
      expect(all().getAttribute('title')).toBe('Open all')
      all().click()
      await flush()
      expect(host.querySelectorAll('[data-pc-plegado]')).toHaveLength(0)
      expect(host.querySelectorAll('[data-pc-linea]')).toHaveLength(4)
      expect(all().getAttribute('aria-label')).toBe('Fold all')
      all().click()
      await flush()
      expect(host.querySelectorAll('[data-pc-plegado]')).toHaveLength(3)
      expect(host.querySelector('[data-pc-linea]')).toBeNull()
      // the title row keeps one island: fold all and the settings
      const island = host.querySelectorAll(
        '[data-pc-orden] button:not([data-pc-sort])',
      )
      expect(island.length).toBeLessThanOrEqual(4)
    })

    it('a search opens only the suppliers it found and writes no memory', async () => {
      localStorage.setItem(
        PLIEGUE_STORAGE,
        JSON.stringify({ Doco: { open: { 'SUP-ALT': false } } }),
      )
      answer({ queue: queue() })
      mount({ search: 'mica' })
      await flush()
      const blocks = [...host.querySelectorAll('[data-pc-bloque]')]
      expect(blocks.map((b) => b.dataset.pcBloque)).toEqual(['SUP-PIX'])
      expect(blocks[0].hasAttribute('data-pc-plegado')).toBe(false)
      expect(host.querySelector('[data-pc-linea="MICA-13"]')).not.toBeNull()
      await openBlock('SUP-PIX')
      expect(block('SUP-PIX').hasAttribute('data-pc-plegado')).toBe(true)
      expect(JSON.parse(localStorage.getItem(PLIEGUE_STORAGE))).toEqual({
        Doco: { open: { 'SUP-ALT': false } },
      })
    })

    it('more lines than the queue holds: a last row «+N»; the owner opens the groups', async () => {
      answer({
        queue: queue({ capped: 37 }),
        settings: {
          on: 1,
          weeks: 8,
          cycle: 14,
          lead: 7,
          groups: [],
          warehouses: [],
          options: { weeks: [4, 8, 12], groups: [], warehouses: [] },
        },
      })
      mount()
      await flush()
      const more = host.querySelector('[data-pc-mas]')
      expect(more.tagName).toBe('BUTTON')
      expect(
        more.querySelector('[data-pc-mas-cuenta]').textContent.trim(),
      ).toBe('+37')
      more.click()
      await flush()
      expect(calls('settings')).toHaveLength(1)
      expect(host.querySelector('[data-pc-grupos]')).not.toBeNull()
    })

    it('more lines than the queue holds, for a worker: the row only reads', async () => {
      answer({ queue: queue({ capped: 5, can_configure: false }) })
      mount()
      await flush()
      const more = host.querySelector('[data-pc-mas]')
      expect(more.tagName).toBe('DIV')
      expect(more.textContent).toContain('+5')
      expect(host.querySelector('[data-pc-mas] button')).toBeNull()
    })

    it('live: a purchase saved elsewhere reads the queue again, keeping the fold and the typed quantities', async () => {
      let lines = queue().lines
      let drafts = []
      answer({ queue: () => queue({ lines, drafts }) })
      mount()
      await flush()
      expect(state.live).toHaveLength(1)
      expect([...state.live[0].doctypes].sort()).toEqual([
        'Material Request',
        'Purchase Invoice',
        'Purchase Order',
        'Purchase Receipt',
      ])
      // the assistant saves under the owner's own login
      expect(state.live[0].options).toMatchObject({ ownSaves: true })
      await openBlock('SUP-ALT')
      const input = host.querySelector('[data-pc-linea="PANT-11"] input')
      input.value = '9'
      input.dispatchEvent(new Event('change'))
      await flush()
      // the assistant made a draft for Mayoreo Pixel
      lines = lines.map((l) =>
        l.item === 'MICA-13'
          ? { ...l, in_draft: { order: 'PUR-ORD-7', qty: 11 } }
          : l,
      )
      drafts = [
        {
          supplier: 'SUP-PIX',
          order: 'PUR-ORD-7',
          count: 1,
          net_total: 154,
          currency: 'MXN',
        },
      ]
      const before = calls('queue').length
      await state.live[0].refresh()
      await flush()
      expect(calls('queue')).toHaveLength(before + 1)
      expect(block('SUP-ALT').hasAttribute('data-pc-plegado')).toBe(false)
      expect(block('SUP-PIX').hasAttribute('data-pc-plegado')).toBe(true)
      expect(host.querySelector('[data-pc-linea="PANT-11"] input').value).toBe(
        '9',
      )
      expect(
        block('SUP-PIX').querySelector('[data-pc-borrador]').textContent.trim(),
      ).toBe('Draft 1 of 1')
    })

    it('live: a save while a run of taps is on its way waits for the read after the run; one after that reads again', async () => {
      vi.useFakeTimers()
      try {
        answer({ queue: queue(), put: { name: 'PUR-ORD-9', created: true } })
        mount()
        await flush()
        block('SUP-ALT').querySelector('[data-pc-agregar]').click()
        await flush()
        // this tap's own echo, or a teammate's save meanwhile: the read after the
        // run shows both
        await state.live[0].refresh()
        await flush()
        expect(calls('queue')).toHaveLength(1)
        await vi.advanceTimersByTimeAsync(1000)
        await flush()
        expect(calls('queue')).toHaveLength(2)
        // a save after that read began is read again
        await state.live[0].refresh()
        await flush()
        expect(calls('queue')).toHaveLength(3)
      } finally {
        vi.useRealTimers()
      }
    })

    it('one options door per supplier header, on the phone and on a desk', async () => {
      answer({ queue: queue() })
      mount()
      await flush()
      for (const key of ['SUP-ALT', 'SUP-PIX'])
        expect(
          block(key).querySelectorAll('[data-pc-opciones-abrir]'),
        ).toHaveLength(1)
      expect(
        block('sin-proveedor').querySelectorAll('[data-pc-opciones-abrir]'),
      ).toHaveLength(0)
      app.unmount()
      host.innerHTML = ''
      mount({ wide: true })
      await flush()
      const door = block('SUP-ALT').querySelectorAll('[data-pc-opciones-abrir]')
      expect(door).toHaveLength(1)
      // the desk's door ends the fact line
      expect(door[0].closest('.pc-meta')).not.toBeNull()
      door[0].click()
      await flush()
      expect(host.querySelector('[data-pc-opciones]')).not.toBeNull()
    })

    it('the options sheet steps the delivery days from what the header shows', async () => {
      vi.useFakeTimers()
      try {
        answer({
          queue: queue(),
          lead: (args) => ({ supplier: args.supplier, lead_days: args.days }),
        })
        mount()
        await flush()
        block('SUP-PIX').querySelector('[data-pc-opciones-abrir]').click()
        await flush()
        const more = () =>
          host
            .querySelector('[data-pc-opcion-entrega]')
            .querySelectorAll('button')[1]
        more().click()
        await flush()
        more().click()
        await flush()
        expect(
          block('SUP-PIX').querySelector('[data-pc-entrega]').textContent,
        ).toContain('5 days')
        await vi.advanceTimersByTimeAsync(700)
        await flush()
        expect(calls('lead')).toEqual([
          [`${API}.lead`, { supplier: 'SUP-PIX', days: 5 }],
        ])
      } finally {
        vi.useRealTimers()
      }
    })

    it('«Se acaba» reads as words: «Agotado» in red, a day plain, no chip; the desk’s column names the day', async () => {
      answer({
        queue: queue({
          lines: [
            line(),
            line({
              item: 'BAT-A32',
              state: 'dias',
              cover_days: 12,
              runs_out: '2026-12-10',
              order_now: false,
            }),
          ],
        }),
      })
      for (const wide of [false, true]) {
        mount({ wide })
        await flush()
        const out = host.querySelector(
          '[data-pc-linea="PANT-11"] [data-pc-acaba="agotado"]',
        )
        expect(out.textContent.trim()).toBe('Out of stock')
        expect(out.className).toContain('text-ink-red-7')
        expect(out.className).not.toMatch(/bg-surface|rounded-full/)
        const day = host.querySelector(
          '[data-pc-linea="BAT-A32"] [data-pc-acaba="dias"]',
        )
        expect(day.textContent.trim()).toBe(
          wide ? shortDay('2026-12-10') : `Runs out ${shortDay('2026-12-10')}`,
        )
        expect(day.className).not.toContain('text-ink-red')
        app.unmount()
        app = null
        host.innerHTML = ''
      }
    })

    it('the tab shown again and a live save at once read the queue once more, not twice', async () => {
      let release
      answer({ queue: queue() })
      mount()
      await flush()
      const before = calls('queue').length
      state.api.mockImplementationOnce(
        () => new Promise((resolve) => (release = () => resolve(queue()))),
      )
      document.dispatchEvent(new Event('visibilitychange'))
      state.live[0].refresh()
      state.live[0].refresh()
      await flush()
      expect(calls('queue')).toHaveLength(before + 1)
      release()
      await flush()
      // one more after the read in flight, for what arrived meanwhile
      expect(calls('queue')).toHaveLength(before + 2)
    })

    it('the settings sheet sends only its fields', async () => {
      answer({
        queue: queue(),
        settings: {
          on: 1,
          weeks: 8,
          cycle: 14,
          lead: 7,
          groups: ['Pantallas'],
          warehouses: [],
          receive_at: null,
          asks_receive_at: false,
          can_configure: true,
          options: {
            weeks: [4, 8, 12],
            groups: [
              { value: 'Pantallas', label: 'Pantallas' },
              { value: 'Baterías', label: 'Baterías' },
            ],
            warehouses: [{ value: 'Centro - D', label: 'Centro' }],
          },
        },
        save_settings: (args) => ({ ...args }),
      })
      mount()
      await flush()
      host.querySelector('[data-pc-ajustes]').click()
      await flush()
      host.querySelector('[data-pc-semanas] [data-value="12"]').click()
      host.querySelector('[data-testid="pc-grupo-Baterías"]').click()
      host.querySelector('[data-pc-ciclo] button:last-of-type').click()
      await flush()
      host.querySelector('[data-pc-guardar]').click()
      await flush()
      expect(calls('save_settings')[0][1]).toEqual({
        on: 1,
        weeks: 12,
        cycle: 15,
        lead: 7,
        groups: ['Pantallas', 'Baterías'],
        warehouses: [],
      })
      expect(calls('queue')).toHaveLength(2)
    })
  })

  describe('Por comprar copy', () => {
    const here = dirname(fileURLToPath(import.meta.url))
    const dir = resolve(here, '../../src/components/compras/porcomprar')
    it('no hint paragraphs: a <p> is only a guard or an error', () => {
      for (const file of [
        'PorComprarCola.vue',
        'PorComprarLinea.vue',
        'ProveedorSheet.vue',
        'PorComprarAjustes.vue',
        'DiasStepper.vue',
      ]) {
        const source = readFileSync(resolve(dir, file), 'utf8')
        const template = source.slice(0, source.indexOf('<script'))
        for (const p of template.match(/<p\b[^>]*>/g) || [])
          expect(p, `${file}: ${p}`).toMatch(/role="alert"|role="status"/)
      }
    })
  })
})

// Compras › Por comprar on this device (porcomprar/pliegue.js): which supplier
// blocks are open, the sort chip and «Ocultos», per company, in one
// localStorage key; private mode keeps them for the tab.
describe('porComprarPliegue', () => {
  beforeAll(() => useStubs('porComprarPliegue'))

  function memoryStorage() {
    const data = new Map()
    return {
      data,
      getItem: (key) => (data.has(key) ? data.get(key) : null),
      setItem: (key, value) => data.set(key, String(value)),
    }
  }

  describe('Por comprar memory on the device', () => {
    it('reads nothing as every block untouched, the first sort and «Ocultos» shut', () => {
      const pliegue = createPliegue(() => memoryStorage())
      expect(pliegue.read('Doco')).toEqual({
        open: {},
        sort: '',
        hiddenOpen: false,
      })
    })

    it('writes and reads back the open blocks, the sort and «Ocultos»', () => {
      const storage = memoryStorage()
      const pliegue = createPliegue(() => storage)
      pliegue.write('Doco', {
        open: { 'SUP-ALT': true, 'sin-proveedor': false },
      })
      pliegue.write('Doco', { sort: 'vendido' })
      pliegue.write('Doco', { hiddenOpen: true })
      const again = createPliegue(() => storage)
      expect(again.read('Doco')).toEqual({
        open: { 'SUP-ALT': true, 'sin-proveedor': false },
        sort: 'vendido',
        hiddenOpen: true,
      })
      expect(JSON.parse(storage.data.get(PLIEGUE_STORAGE))).toEqual({
        Doco: {
          open: { 'SUP-ALT': true, 'sin-proveedor': false },
          sort: 'vendido',
          hiddenOpen: true,
        },
      })
    })

    it('keeps each company apart', () => {
      const storage = memoryStorage()
      const pliegue = createPliegue(() => storage)
      pliegue.write('Doco', { open: { 'SUP-ALT': true }, sort: 'quedan' })
      pliegue.write('Mumu', { open: { 'SUP-ALT': false } })
      expect(pliegue.read('Doco')).toMatchObject({
        open: { 'SUP-ALT': true },
        sort: 'quedan',
      })
      expect(pliegue.read('Mumu')).toMatchObject({
        open: { 'SUP-ALT': false },
        sort: '',
      })
    })

    it('private mode: a refused write keeps the choices for the tab', () => {
      const refusing = {
        getItem: () => null,
        setItem: () => {
          throw new DOMException('quota', 'QuotaExceededError')
        },
      }
      const pliegue = createPliegue(() => refusing)
      expect(
        pliegue.write('Doco', { open: { 'SUP-ALT': true } }),
      ).toMatchObject({
        open: { 'SUP-ALT': true },
      })
      pliegue.write('Doco', { sort: 'vendido' })
      expect(pliegue.read('Doco')).toEqual({
        open: { 'SUP-ALT': true },
        sort: 'vendido',
        hiddenOpen: false,
      })
    })

    it('blocked site data: even reaching the storage throws, the tab still remembers', () => {
      const pliegue = createPliegue(() => {
        throw new DOMException('denied', 'SecurityError')
      })
      pliegue.write('Doco', { open: { 'SUP-PIX': true }, hiddenOpen: true })
      expect(pliegue.read('Doco')).toMatchObject({
        open: { 'SUP-PIX': true },
        hiddenOpen: true,
      })
    })

    it('a stored value that is not ours, or a sort it does not know, reads as nothing', () => {
      const storage = memoryStorage()
      storage.setItem(PLIEGUE_STORAGE, '{not json')
      expect(createPliegue(() => storage).read('Doco').open).toEqual({})
      storage.setItem(
        PLIEGUE_STORAGE,
        JSON.stringify({
          Doco: { open: { A: 'yes', B: true }, sort: 'precio', hiddenOpen: 1 },
        }),
      )
      expect(createPliegue(() => storage).read('Doco')).toEqual({
        open: { B: true },
        sort: '',
        hiddenOpen: false,
      })
    })

    it(`keeps at most ${SUPPLIERS_MAX} suppliers per company, the oldest choice dropped first`, () => {
      const storage = memoryStorage()
      const pliegue = createPliegue(() => storage)
      for (let n = 0; n < SUPPLIERS_MAX; n += 1)
        pliegue.write('Doco', { open: { [`SUP-${n}`]: true } })
      // touched again, the first one is now the newest
      pliegue.write('Doco', { open: { 'SUP-0': false } })
      pliegue.write('Doco', { open: { 'SUP-NEW': true } })
      const open = pliegue.read('Doco').open
      expect(Object.keys(open)).toHaveLength(SUPPLIERS_MAX)
      expect(open).not.toHaveProperty('SUP-1')
      expect(open['SUP-0']).toBe(false)
      expect(open['SUP-NEW']).toBe(true)
      // another company keeps its own
      pliegue.write('Mumu', { open: { 'SUP-1': true } })
      expect(pliegue.read('Mumu').open).toEqual({ 'SUP-1': true })
    })
  })
})

// Por explicar (crm docs/DINERO_EN_ORDEN.md §3d): the helpers' words, and the
// page's flows: a group answered with its guess in one tap, undo, «¿Qué fue?»
// with an answer and an account, and the empty state.
describe('porExplicar', () => {
  beforeAll(() => useStubs('porExplicar'))

  // the sheets load on their first open (defineAsyncComponent)
  const flush = async () => {
    for (let i = 0; i < 4; i++) {
      await Promise.resolve()
      await nextTick()
    }
    await vi.dynamicImportSettled()
    for (let i = 0; i < 8; i++) {
      await Promise.resolve()
      await nextTick()
    }
  }

  const CHOICES = {
    gasto: [
      { account: 'Software - E', label: 'Software', uses: 9 },
      { account: 'Gasolina - E', label: 'Gasolina', uses: 4 },
    ],
    personal: [{ account: 'Retiros - E', label: 'Retiros del dueño', uses: 1 }],
    traspaso: [
      { account: 'Amex - E', label: 'Amex Platinum', uses: 3 },
      { account: 'Caja Fuerte - E', label: 'Caja fuerte', uses: 2 },
    ],
    ingreso: [{ account: 'Ventas - E', label: 'Ventas', uses: 50 }],
  }

  function estado(groups) {
    const count = groups.reduce((n, g) => n + g.count, 0)
    return {
      company: 'Mi Empresa',
      currency: 'MXN',
      engine: 'erpnext',
      can_explain: true,
      cash_account: 'Caja Fuerte - E',
      summary: {
        count,
        total: groups.reduce((n, g) => n + g.total, 0),
        guessed: groups.filter((g) => g.guess).reduce((n, g) => n + g.count, 0),
        oldest: '2026-10-23',
      },
      truncated: false,
      groups,
      choices: CHOICES,
      efectivo: [
        {
          account: 'Caja Fuerte - E',
          label: 'Caja fuerte',
          balance: 12000,
          last_count: null,
        },
      ],
      can_book: true,
      recordatorio: { remind: 1, hour: 20, every: 7 },
      can_set: true,
    }
  }

  const ANTHROPIC = {
    id: 'Amex|Withdrawal|ANTHROPIC',
    bank_account: 'Amex',
    bank_label: 'Amex Platinum',
    direction: 'Withdrawal',
    label: 'ANTHROPIC',
    example: 'ANTHROPIC* CLAUDE SUB',
    count: 2,
    total: 7275.29,
    first: '2026-11-04',
    last: '2026-11-13',
    guess: { kind: 'gasto', account: 'Software - E', why: 'antes', times: 3 },
    rows: [
      {
        name: 'BT1',
        date: '2026-11-13',
        description: 'ANTHROPIC* CLAUDE SUB',
        amount: 3449,
        twin: null,
      },
      {
        name: 'BT2',
        date: '2026-11-04',
        description: 'ANTHROPIC* CLAUDE SUB',
        amount: 3826.29,
        twin: null,
      },
    ],
  }

  const PETRO = {
    id: 'Amex|Withdrawal|PETROPLAZAS',
    bank_account: 'Amex',
    bank_label: 'Amex Platinum',
    direction: 'Withdrawal',
    label: 'PETROPLAZAS',
    example: 'PETROPLAZAS 4711',
    count: 1,
    total: 479.8,
    first: '2026-11-06',
    last: '2026-11-06',
    guess: null,
    rows: [
      {
        name: 'BT7',
        date: '2026-11-06',
        description: 'PETROPLAZAS 4711',
        amount: 479.8,
        twin: null,
      },
    ],
  }

  describe('porExplicar helpers', () => {
    it('offers the answers that fit each side, in words', () => {
      expect(kindsFor('Withdrawal').map((k) => k.kind)).toEqual([
        'gasto',
        'personal',
        'traspaso',
      ])
      const deposit = kindsFor('Deposit')
      expect(deposit.map((k) => k.kind)).toEqual([
        'traspaso',
        'ingreso',
        'personal',
        'gasto',
      ])
      expect(deposit.find((k) => k.kind === 'personal').label).toBe(
        'Dinero que tú pusiste',
      )
    })

    it('says why the guess and what it books', () => {
      const names = accountNames(CHOICES)
      expect(answerText('gasto', 'Software - E', 'Withdrawal', names)).toBe(
        'Gasto del negocio · Software',
      )
      expect(whyText({ why: 'antes', times: 1 }, names)).toBe(
        'Así lo explicaste la vez pasada.',
      )
      expect(whyText({ why: 'pareja', account: 'Amex - E' }, names)).toContain(
        'Amex Platinum',
      )
      expect(
        whyText({ why: 'efectivo', account: 'Caja Fuerte - E' }, names),
      ).toBe('Depósito en efectivo: sale de Caja fuerte.')
    })

    it('titles a group by its merchant, without the bank metadata or a cut word', () => {
      // what the bank glued after the merchant goes; acronyms stay
      expect(
        merchantTitle(
          'OPENPAY*EMPACK ; Tarjeta Digital ***2750 | BBVA Oro **4190 | corte 202',
        ),
      ).toBe('Openpay*empack')
      expect(
        merchantTitle('SPEI ENVIADO Mercado Pago | liquidación 23/MAR'),
      ).toBe('SPEI Enviado Mercado Pago')
      // a small word stays down and a glued rail comes apart
      expect(merchantTitle('PAGO DE SERVICIOS')).toBe('Pago de Servicios')
      expect(merchantTitle('SPEI RECIBIDOMERCADO PAGO | liq')).toBe(
        'SPEI Recibido Mercado Pago',
      )
      expect(merchantTitle('SPEI ENVIADOSANTANDER')).toBe(
        'SPEI Enviado Santander',
      )
      // the label stopped mid-phrase: the row's own line finishes it
      expect(
        merchantTitle('PAGO CUENTA DE', 'PAGO CUENTA DE TERCERO | liq'),
      ).toBe('Pago Cuenta de Tercero')
      expect(
        merchantTitle('PAGO TARJETA DE', 'PAGO TARJETA DE CREDITO | liq'),
      ).toBe('Pago Tarjeta de Credito')
      // a label that is not a prefix of the row is not extended
      expect(merchantTitle('SAT', 'SPEI RECIBIDO')).toBe('SAT')
      // a title already in the bank's sentence case stays as it is
      expect(merchantTitle('aliexpress ; Tarjeta Digital ***2750')).toBe(
        'aliexpress',
      )
      expect(merchantTitle('')).toBe('')
      expect(merchantTitle('CAFETERIA SINTETICA CENTRO')).toBe(
        'Cafeteria Sintetica Centro',
      )
      expect(merchantTitle('CFE SUM SERV BAS CR MU')).toBe(
        'CFE Sum Serv Bas Cr Mu',
      )
      expect(merchantTitle('A'.repeat(90))).toHaveLength(60)
    })

    it('finds an account by any word, without accents, and keeps the picked one first', () => {
      expect(
        accountsFor(CHOICES, 'personal', 'dueno').map((a) => a.account),
      ).toEqual(['Retiros - E'])
      expect(
        accountsFor(CHOICES, 'personal', 'dueno retiros').map((a) => a.account),
      ).toEqual(['Retiros - E'])
      expect(
        accountsFor(CHOICES, 'gasto', '/gaso/i').map((a) => a.account),
      ).toEqual(['Gasolina - E'])
      expect(accountsFor(CHOICES, 'gasto', '')).toHaveLength(2)

      // picked sits past the 40-item cap: it comes first, capped at 40, no duplicates
      const many = {
        traspaso: Array.from({ length: 50 }, (_, i) => ({
          account: `Cuenta ${i} - E`,
          label: `Cuenta ${i}`,
          uses: 50 - i,
        })),
      }
      const shown = shownAccountsFor(many, 'traspaso', '', 'Cuenta 45 - E', 40)
      expect(shown).toHaveLength(40)
      expect(shown[0].account).toBe('Cuenta 45 - E')
      expect(new Set(shown.map((a) => a.account)).size).toBe(40)

      // picked missing from choices[kind]: synthesized first when query is empty
      const names = new Map([['Legacy - E', 'Cuenta Legacy']])
      const fallback = shownAccountsFor(
        CHOICES,
        'gasto',
        '',
        'Legacy - E',
        40,
        names,
      )
      expect(fallback[0]).toEqual({
        account: 'Legacy - E',
        label: 'Cuenta Legacy',
      })
      // searching for something else hides an unmatched picked account from the list
      expect(
        shownAccountsFor(CHOICES, 'gasto', 'gasolina', 'Software - E', 40).map(
          (a) => a.account,
        ),
      ).toEqual(['Gasolina - E'])
    })

    it('counts a pair as two movements and lists each entry once', () => {
      const done = {
        results: [
          { name: 'BT4', ok: true, journal: 'JV-1', twin: 'BT3' },
          { name: 'BT9', ok: false, message: 'Este mes está cerrado.' },
        ],
      }
      expect(receiptText(done, 'PAGO TARJETA')).toBe(
        'Listo: 2 movimientos de PAGO TARJETA explicados. 1 no se pudo: Este mes está cerrado.',
      )
      expect(journalsOf(done)).toEqual(['JV-1'])
      expect(rangeText('2026-11-06', '2026-11-06')).not.toContain('al')
    })
  })

  describe('cash and reminder helpers', () => {
    const fmt = (n) => `$${n.toFixed(2)}`
    it('says the hour, the days and the difference in words', () => {
      expect(hourText(20)).toBe('8 de la noche')
      expect(hourText(18)).toBe('6 de la tarde')
      expect(everyText(7)).toBe('Cada 7 días')
      expect(everyText(0)).toBe('Nunca')
      expect(differenceText(-1200, fmt)).toBe('Faltan $1200.00')
      expect(differenceText(200, fmt)).toBe('Sobran $200.00')
      expect(differenceText(0, fmt)).toBe('Cuadra con tus libros')
    })

    it('says when the cash was counted and which day was picked', () => {
      const today = new Date('2026-11-17T10:00:00')
      expect(lastCountText(null, today)).toBe('Nunca contada')
      expect(lastCountText('2026-11-17', today)).toBe('Contada hoy')
      expect(lastCountText('2026-11-08', today)).toBe('Contada hace 9 días')
      expect(dayOf('hoy', today)).toBe('2026-11-17')
      expect(dayOf('ayer', today)).toBe('2026-11-16')
    })
  })

  describe('what a tap does, and where each account lands', () => {
    const fmt = (n) =>
      `$${Number(n).toLocaleString('en-US', { minimumFractionDigits: 2 })}`
    const DEPOSITOS = {
      id: 'BBVA|Deposit|DEPOSITO EFECTIVO',
      bank_account: 'BBVA',
      bank_label: 'BBVA Débito',
      direction: 'Deposit',
      label: 'DEPOSITO EFECTIVO',
      count: 3,
      total: 900,
      rows: [
        { name: 'BT30', amount: 500 },
        { name: 'BT31', amount: 300 },
      ],
      guess: { kind: 'traspaso', account: 'Caja Fuerte - E', why: 'efectivo' },
    }
    const ctx = {
      fmt,
      names: accountNames(CHOICES),
      own: ownBalances(
        [
          {
            cuenta: 'Amex',
            label: 'Amex Platinum',
            kind: 'tarjeta',
            ledger: 'Amex - E',
            balance: 20000,
          },
        ],
        [{ account: 'Caja Fuerte - E', label: 'Caja fuerte', balance: 12000 }],
      ),
    }

    it('says where the money goes and where the other account lands', () => {
      expect(
        effectLines(DEPOSITOS, 'traspaso', 'Caja Fuerte - E', ctx),
      ).toEqual([
        'Pasan $800.00 de Caja fuerte a BBVA Débito.',
        'Caja fuerte queda en $11,200.00 en tus libros.',
        'Toma los 2 más recientes; el otro sigue aquí.',
      ])
      const pago = {
        ...DEPOSITOS,
        direction: 'Withdrawal',
        count: 1,
        rows: [{ name: 'BT32', amount: 5000 }],
      }
      expect(effectLines(pago, 'traspaso', 'Amex - E', ctx)).toEqual([
        'Se pagan $5,000.00 de Amex Platinum desde BBVA Débito.',
        'Tu deuda de Amex Platinum queda en $15,000.00 en tus libros.',
      ])
      expect(effectLines(pago, 'personal', 'Retiros - E', ctx, true)).toEqual([
        'Salió $5,000.00 de BBVA Débito como dinero tuyo (Retiros del dueño), no como gasto.',
      ])
    })

    it('tells whether explaining what waits makes the account agree with its bank', () => {
      const bank = { kind: 'banco', diferencia: 800 }
      expect(accountState(bank, { count: 2, net: 800 }, fmt)).toMatchObject({
        known: true,
        agrees: false,
        figure: '$800.00',
        line: '2 movimientos por explicar: al explicarlos, cuadra con el banco.',
      })
      expect(accountState(bank, { count: 2, net: 300 }, fmt).line).toBe(
        '2 movimientos por explicar. Al explicarlos quedan $500.00 sin cuadrar: toca para ver por qué.',
      )
      // a card: what waits is a charge (the ledger owes more), the bank says it is owed
      const card = { kind: 'tarjeta', diferencia: 400 }
      expect(accountState(card, { count: 1, net: -400 }, fmt).line).toContain(
        'cuadra con el banco',
      )
      expect(
        accountState({ kind: 'banco', diferencia: 0 }, null, fmt),
      ).toMatchObject({
        agrees: true,
        figure: 'Cuadra',
        line: 'Cuadra con el banco.',
      })
      expect(accountState(null, { count: 3, net: 0 }, fmt).known).toBe(false)
      // with no bank figure the row names its next step, not what is missing
      expect(accountState(null, { count: 3, net: 0 }, fmt).line).toBe(
        '3 movimientos por explicar · escribe lo que dice tu banco',
      )
      expect(
        accountState({ kind: 'tarjeta', diferencia: null }, null, fmt).line,
      ).toBe('Escribe lo que debes según tu banco.')
    })

    it('finds which movements still wait after a call that never answered', () => {
      const page = {
        groups: [{ rows: [{ name: 'BT1' }] }],
        facturas: [{ name: 'BT9' }],
      }
      expect(stillWaiting(page, ['BT1', 'BT2', 'BT9'])).toEqual(['BT1', 'BT9'])
    })
  })

  describe('PorExplicar page', () => {
    let app
    let host
    beforeEach(() => {
      state2.call.mockReset()
      state2.query = {}
      host = document.createElement('div')
      document.body.appendChild(host)
    })
    afterEach(() => {
      app?.unmount()
      host.remove()
      vi.useRealTimers()
    })
    const mount = async () => {
      app = createApp({ render: () => h(PorExplicar) })
      app.mount(host)
      await flush()
    }
    const button = (text) =>
      [...host.querySelectorAll('button')].find(
        (b) => b.textContent.trim() === text,
      )
    // the read after a run of taps waits a moment for more taps (fake timers)
    const settle = async () => {
      await vi.advanceTimersByTimeAsync(1000)
      await flush()
    }

    it('books a group with its guess in one tap and undoes it', async () => {
      vi.useFakeTimers()
      let page = estado([ANTHROPIC, PETRO])
      state2.call.mockImplementation(async (method, args) => {
        if (method.endsWith('.estado')) return page
        if (method.endsWith('.explicar')) {
          page = estado([PETRO])
          return {
            results: [
              { name: 'BT1', ok: true, journal: 'JV-1', twin: null },
              { name: 'BT2', ok: true, journal: 'JV-2', twin: null },
            ],
            explained: 2,
          }
        }
        if (method.endsWith('.deshacer')) {
          page = estado([ANTHROPIC, PETRO])
          return { undone: ['JV-1', 'JV-2'] }
        }
        throw new Error(method + JSON.stringify(args))
      })
      await mount()
      expect(host.textContent).toContain('3 movimientos')
      expect(host.textContent).toContain('Parece: Gasto del negocio · Software')
      expect(host.textContent).toContain(
        'Así lo explicaste las últimas 3 veces.',
      )

      button('Sí, es eso').click()
      await flush()
      expect(state2.call).toHaveBeenCalledWith(
        'doco.workspaces.por_explicar.explicar',
        {
          company: 'Mi Empresa',
          movimientos: JSON.stringify(['BT1', 'BT2']),
          tipo: 'gasto',
          cuenta: 'Software - E',
          pagina: 0,
        },
      )
      // the result stays where the group was, with what it booked
      const hecho = host.querySelector('[data-por-explicar-hecho]')
      expect(hecho.textContent).toContain('ANTHROPIC: 2 movimientos explicados')
      expect(hecho.textContent).toContain(
        'Salió $7,275.29 de Amex Platinum como gasto en Software.',
      )
      expect(
        host.querySelector('[data-por-explicar-grupos] li').contains(hecho),
      ).toBe(true)
      expect(
        host.querySelector('[data-por-explicar-grupo="ANTHROPIC"]'),
      ).toBeNull()

      button('Deshacer').click()
      await flush()
      const undos = state2.call.mock.calls.filter(([m]) =>
        m.endsWith('.deshacer'),
      )
      expect(undos).toHaveLength(1)
      expect(undos[0][1].polizas).toBe(JSON.stringify(['JV-1', 'JV-2']))
      expect(undos[0][1].pagina).toBe(0)
      // the group comes back with the read after the undo
      await settle()
      expect(
        host.querySelector('[data-por-explicar-grupo="ANTHROPIC"]'),
      ).not.toBeNull()
      expect(host.querySelector('[data-por-explicar-hecho]')).toBeNull()
    })

    describe('a group’s undo answers at the tap', () => {
      const booked = {
        results: [
          { name: 'BT1', ok: true, journal: 'JV-1', twin: null },
          { name: 'BT2', ok: true, journal: 'JV-2', twin: null },
        ],
        explained: 2,
      }
      // ANTHROPIC booked and its page read again: only PETROPLAZAS waits
      const bookAnthropic = async (undo) => {
        let page = estado([ANTHROPIC, PETRO])
        state2.call.mockImplementation(async (method, args) => {
          if (method.endsWith('.estado')) return page
          if (method.endsWith('.explicar')) {
            if (JSON.parse(args.movimientos).includes('BT7'))
              return undo.again()
            page = estado([PETRO])
            return booked
          }
          if (method.endsWith('.deshacer'))
            return undo.answer(() => (page = estado([ANTHROPIC, PETRO])))
          if (method.endsWith('.cuentas')) return { cards: [] }
          throw new Error(method)
        })
        await mount()
        button('Sí, es eso').click()
        await settle()
        expect(
          host.querySelector('[data-por-explicar-grupo="ANTHROPIC"]'),
        ).toBeNull()
        return (next) => (page = next)
      }
      const group = () =>
        host.querySelector('[data-por-explicar-grupo="ANTHROPIC"]')

      it('brings the group back in its place at once, and the group takes no answer until the books answer', async () => {
        vi.useFakeTimers()
        let answered
        await bookAnthropic({
          answer: (undone) =>
            new Promise((resolve) => {
              answered = () => {
                undone()
                resolve({ undone: ['JV-1', 'JV-2'] })
              }
            }),
        })
        const reads = () =>
          state2.call.mock.calls.filter(([m]) => m.endsWith('.estado')).length
        const before = reads()
        button('Deshacer').click()
        await nextTick()
        // the group is where its result was, in the same frame
        expect(host.querySelector('[data-por-explicar-hecho]')).toBeNull()
        expect(
          host.querySelector('[data-por-explicar-grupos] li').contains(group()),
        ).toBe(true)
        // until the books answer, «Sí, es eso» books nothing
        group().querySelector('[data-por-explicar-si]').click()
        await flush()
        expect(
          state2.call.mock.calls.filter(([m]) => m.endsWith('.explicar')),
        ).toHaveLength(1)
        answered()
        await settle()
        // one read of the page after the undo, and the group stays
        expect(reads()).toBe(before + 1)
        expect(group()).not.toBeNull()
        expect(host.querySelector('[data-por-explicar-hecho]')).toBeNull()
      })

      it('a refused undo brings the result back with the reason and takes the group off again', async () => {
        vi.useFakeTimers()
        let refuse
        await bookAnthropic({
          answer: () => new Promise((resolve, reject) => (refuse = reject)),
        })
        button('Deshacer').click()
        await nextTick()
        expect(group()).not.toBeNull()
        refuse(refusal('Aquí solo se deshace lo que se explicó en Bancos.'))
        await flush()
        expect(group()).toBeNull()
        const hecho = host.querySelector('[data-por-explicar-hecho]')
        expect(hecho.textContent).toContain(
          'ANTHROPIC: 2 movimientos explicados',
        )
        expect(hecho.textContent).toContain(
          'Aquí solo se deshace lo que se explicó en Bancos.',
        )
        expect(
          hecho.querySelector('[data-por-explicar-deshacer]'),
        ).not.toBeNull()
        await settle()
        expect(group()).toBeNull()
      })

      it('an undo whose answer was lost is decided by a read: undone, the group stays; kept, the result comes back', async () => {
        vi.useFakeTimers()
        let undid = true
        await bookAnthropic({
          answer: (undone) => {
            if (undid) undone()
            return Promise.reject(lost())
          },
        })
        button('Deshacer').click()
        await flush()
        await settle()
        expect(group()).not.toBeNull()
        expect(host.querySelector('[data-por-explicar-hecho]')).toBeNull()
        expect(group().textContent).not.toContain('conexión')
        // booked again, and this time the books kept it
        undid = false
        state2.call.mockClear()
        button('Sí, es eso').click()
        await settle()
        button('Deshacer').click()
        await flush()
        await settle()
        expect(group()).toBeNull()
        expect(
          host.querySelector('[data-por-explicar-hecho]').textContent,
        ).toContain('ANTHROPIC: 2 movimientos explicados')
      })

      it('answered again before the read after its undo, the group shows once: as its new result', async () => {
        vi.useFakeTimers()
        const setPage = await bookAnthropic({
          answer: (undone) => {
            undone()
            return Promise.resolve({ undone: ['JV-1', 'JV-2'] })
          },
        })
        button('Deshacer').click()
        await flush()
        // the books undid it; the read after the undo has not painted yet
        expect(group()).not.toBeNull()
        const base = state2.call.getMockImplementation()
        let explained
        state2.call.mockImplementation((method, args) =>
          method.endsWith('.explicar')
            ? new Promise((resolve) => (explained = resolve))
            : base(method, args),
        )
        group().querySelector('[data-por-explicar-si]').click()
        await flush()
        const shown = () => ({
          groups: host.querySelectorAll('[data-por-explicar-grupo="ANTHROPIC"]')
            .length,
          results: host.querySelectorAll('[data-por-explicar-hecho]').length,
        })
        expect(shown()).toEqual({ groups: 0, results: 1 })
        setPage(estado([PETRO]))
        explained(booked)
        await flush()
        // answered, still before a read: one result, with its undo
        expect(shown()).toEqual({ groups: 0, results: 1 })
        expect(
          host.querySelector(
            '[data-por-explicar-hecho] [data-por-explicar-deshacer]',
          ),
        ).not.toBeNull()
        await settle()
        expect(shown()).toEqual({ groups: 0, results: 1 })
        expect(
          state2.call.mock.calls.filter(([m]) => m.endsWith('.explicar')),
        ).toHaveLength(2)
      })

      describe('two results of one group undone back to back', () => {
        // BT1 booked while the month refused BT2, then BT2 booked: two results
        const bookInTwo = async () => {
          let page = estado([ANTHROPIC, PETRO])
          let tries = 0
          const undos = []
          state2.call.mockImplementation(async (method) => {
            if (method.endsWith('.estado')) return page
            if (method.endsWith('.explicar')) {
              tries += 1
              if (tries === 1) {
                page = estado([
                  { ...ANTHROPIC, count: 1, rows: [ANTHROPIC.rows[1]] },
                  PETRO,
                ])
                return {
                  results: [
                    { name: 'BT1', ok: true, journal: 'JV-1', twin: null },
                    {
                      name: 'BT2',
                      ok: false,
                      message: 'Este mes está cerrado.',
                    },
                  ],
                  explained: 1,
                }
              }
              page = estado([PETRO])
              return {
                results: [
                  { name: 'BT2', ok: true, journal: 'JV-2', twin: null },
                ],
                explained: 1,
              }
            }
            if (method.endsWith('.deshacer'))
              return new Promise((resolve, reject) =>
                undos.push({ resolve, reject }),
              )
            if (method.endsWith('.cuentas')) return { cards: [] }
            throw new Error(method)
          })
          await mount()
          group().querySelector('[data-por-explicar-si]').click()
          await settle()
          expect(group().textContent).toContain('Este mes está cerrado.')
          group().querySelector('[data-por-explicar-si]').click()
          await settle()
          expect(group()).toBeNull()
          const undoButton = () =>
            host.querySelector(
              '[data-por-explicar-hecho] [data-por-explicar-deshacer]',
            )
          expect(
            host.querySelectorAll('[data-por-explicar-hecho]'),
          ).toHaveLength(2)
          undoButton().click()
          await flush()
          undoButton().click()
          await flush()
          expect(host.querySelector('[data-por-explicar-hecho]')).toBeNull()
          expect(group()).not.toBeNull()
          return { undos, setPage: (next) => (page = next) }
        }
        const explains = () =>
          state2.call.mock.calls.filter(([m]) => m.endsWith('.explicar')).length

        it('the first answered, the group still takes no answer until the second answers', async () => {
          vi.useFakeTimers()
          const { undos, setPage } = await bookInTwo()
          undos[0].resolve({ undone: ['JV-1'] })
          await flush()
          expect(undos).toHaveLength(2)
          // the second undo is on its way: «Sí, es eso» books nothing
          group().querySelector('[data-por-explicar-si]').click()
          await flush()
          expect(group()).not.toBeNull()
          expect(host.querySelector('[data-por-explicar-hecho]')).toBeNull()
          setPage(estado([ANTHROPIC, PETRO]))
          undos[1].resolve({ undone: ['JV-2'] })
          await settle()
          expect(explains()).toBe(2)
          expect(group().textContent).toContain('2 movimientos')
          // both answered: the group takes an answer again
          group().querySelector('[data-por-explicar-si]').click()
          await flush()
          expect(explains()).toBe(3)
        })

        it('the first refused, the second kept: the first result comes back with the reason, the group stays', async () => {
          vi.useFakeTimers()
          const { undos, setPage } = await bookInTwo()
          undos[0].reject(
            refusal('Aquí solo se deshace lo que se explicó en Bancos.'),
          )
          await flush()
          const hecho = host.querySelector('[data-por-explicar-hecho]')
          expect(hecho.textContent).toContain(
            'Aquí solo se deshace lo que se explicó en Bancos.',
          )
          expect(group()).not.toBeNull()
          setPage(
            estado([
              { ...ANTHROPIC, count: 1, rows: [ANTHROPIC.rows[1]] },
              PETRO,
            ]),
          )
          undos[1].resolve({ undone: ['JV-2'] })
          await settle()
          expect(group()).not.toBeNull()
          expect(
            host.querySelectorAll('[data-por-explicar-hecho]'),
          ).toHaveLength(1)
        })
      })
    })

    it('asks what it was, then which account, and books it', async () => {
      vi.useFakeTimers()
      let page = estado([PETRO])
      state2.call.mockImplementation(async (method) => {
        if (method.endsWith('.estado')) return page
        if (method.endsWith('.explicar')) {
          page = estado([])
          return {
            results: [{ name: 'BT7', ok: true, journal: 'JV-7', twin: null }],
            explained: 1,
          }
        }
        throw new Error(method)
      })
      await mount()
      button('¿Qué fue?').click()
      await flush()
      const save = host.querySelector('[data-por-explicar-guardar]')
      expect(save.disabled).toBe(true)
      host.querySelector('[data-testid="por-explicar-tipo-gasto"]').click()
      await flush()
      // the most used account of that answer comes chosen; the person picks another
      host.querySelector('[data-por-explicar-cuenta="Gasolina - E"]').click()
      await flush()
      expect(save.textContent).toBe('Explicar 1 movimiento')
      save.click()
      await flush()
      const [, args] = state2.call.mock.calls.find(([m]) =>
        m.endsWith('.explicar'),
      )
      expect(args.tipo).toBe('gasto')
      expect(args.cuenta).toBe('Gasolina - E')
      await settle()
      expect(host.querySelector('[data-empty]').textContent).toBe(
        'Todo explicado',
      )
    })

    it('keeps a note alone, and the group shows it after', async () => {
      const noted = { ...PETRO, nota: 'Gasolina del reparto a Escuinapa' }
      let page = estado([PETRO])
      state2.call.mockImplementation(async (method) => {
        if (method.endsWith('.estado')) return page
        if (method.endsWith('.anotar')) {
          page = estado([noted])
          return { anotados: 1 }
        }
        throw new Error(method)
      })
      await mount()
      expect(host.querySelector('[data-por-explicar-nota]')).toBeNull()
      button('¿Qué fue?').click()
      await flush()
      expect(host.querySelector('[data-por-explicar-guardar-nota]')).toBeNull()
      const field = host.querySelector('[data-por-explicar-nota-campo]')
      field.value = '  Gasolina del reparto a Escuinapa '
      field.dispatchEvent(new Event('input'))
      await flush()
      // no answer yet: the note alone is what the sheet saves
      host.querySelector('[data-por-explicar-guardar-nota]').click()
      await flush()
      expect(state2.call).toHaveBeenCalledWith(
        'doco.workspaces.por_explicar.anotar',
        {
          company: 'Mi Empresa',
          movimientos: JSON.stringify(['BT7']),
          nota: 'Gasolina del reparto a Escuinapa',
          pagina: 0,
        },
      )
      expect(
        host.querySelector('[data-por-explicar-nota]').textContent,
      ).toContain('Gasolina del reparto a Escuinapa')
    })

    it('a guessed group can keep the note alone too', async () => {
      state2.call.mockImplementation(async (method) => {
        if (method.endsWith('.estado')) return estado([ANTHROPIC])
        if (method.endsWith('.anotar'))
          return { anotados: 2, estado: estado([ANTHROPIC]) }
        throw new Error(method)
      })
      await mount()
      button('Otra cosa').click()
      await flush()
      // the guess fills the answer: explaining stays the main action
      expect(host.querySelector('[data-por-explicar-guardar]')).not.toBeNull()
      expect(host.querySelector('[data-por-explicar-solo-nota]')).toBeNull()
      const field = host.querySelector('[data-por-explicar-nota-campo]')
      field.value = 'Suscripción del equipo'
      field.dispatchEvent(new Event('input'))
      await flush()
      host.querySelector('[data-por-explicar-solo-nota]').click()
      await flush()
      const [, args] = state2.call.mock.calls.find(([m]) =>
        m.endsWith('.anotar'),
      )
      expect(args.nota).toBe('Suscripción del equipo')
      expect(args.movimientos).toBe(JSON.stringify(['BT1', 'BT2']))
      expect(
        state2.call.mock.calls.some(([m]) => m.endsWith('.explicar')),
      ).toBe(false)
    })

    it('books with the note: one tap carries the merchant’s, the sheet the typed one', async () => {
      const gym = 'Mensualidad del gym de Escuinapa'
      state2.call.mockImplementation(async (method) => {
        if (method.endsWith('.estado'))
          return estado([{ ...ANTHROPIC, nota: gym }, PETRO])
        if (method.endsWith('.explicar'))
          return { results: [], explained: 0, estado: estado([PETRO]) }
        throw new Error(method)
      })
      await mount()
      expect(
        host.querySelector('[data-por-explicar-nota]').textContent,
      ).toContain(gym)
      button('Sí, es eso').click()
      await flush()
      const calls = () =>
        state2.call.mock.calls.filter(([m]) => m.endsWith('.explicar'))
      expect(calls()[0][1].nota).toBe(gym)

      button('¿Qué fue?').click()
      await flush()
      host.querySelector('[data-testid="por-explicar-tipo-gasto"]').click()
      await flush()
      const field = host.querySelector('[data-por-explicar-nota-campo]')
      field.value = 'Diésel de la camioneta'
      field.dispatchEvent(new Event('input'))
      await flush()
      host.querySelector('[data-por-explicar-guardar]').click()
      await flush()
      expect(calls()[1][1].nota).toBe('Diésel de la camioneta')
    })

    it('docks the picked account beside Explicar, puts it first even past 40, trims copy, and sends the exact picked account', async () => {
      const manyTraspaso = Array.from({ length: 45 }, (_, i) => ({
        account: `Banco ${i} - E`,
        label: `Banco ${i}`,
        uses: 50 - i,
      }))
      manyTraspaso[44] = { account: 'BBVA Oro - E', label: 'BBVA Oro', uses: 1 }
      const PAGO_TDC = {
        ...ANTHROPIC,
        id: 'BBVA|Withdrawal|PAGO TARJETA',
        bank_account: 'BBVA Debito',
        bank_label: 'BBVA Debito',
        label: 'PAGO TARJETA',
        guess: { kind: 'traspaso', account: 'BBVA Oro - E', why: 'pareja' },
      }
      const choices = { ...CHOICES, traspaso: manyTraspaso }
      state2.call.mockImplementation(async (method) => {
        if (method.endsWith('.estado'))
          return { ...estado([PAGO_TDC]), choices }
        if (method.endsWith('.explicar'))
          return {
            results: [
              { name: 'BT1', ok: true, journal: 'JV-1', twin: null },
              { name: 'BT2', ok: true, journal: 'JV-2', twin: null },
            ],
            explained: 2,
          }
        if (method.endsWith('.cuentas')) return { cards: [] }
        throw new Error(method)
      })
      await mount()
      button('Otra cosa').click()
      await flush()

      const actions = host.querySelector('[data-sheet-actions]')
      const body = host.querySelector('[data-por-explicar-sheet]')
      const docked = actions.querySelector('[data-por-explicar-elegida]')
      // picked account and «Al guardar» sit in #actions beside «Explicar», not in the body
      expect(docked).not.toBeNull()
      expect(docked.textContent).toContain('BBVA Oro')
      expect(docked.className).toContain(
        'bg-[var(--muelle-secondary-container)]',
      )
      expect(docked.className).toContain(
        'text-[var(--muelle-on-secondary-container)]',
      )
      const effect = docked.querySelector('[data-por-explicar-sheet-efecto]')
      expect(effect).not.toBeNull()
      expect(effect.textContent).toContain('Al guardar:')
      expect(effect.textContent).toContain('BBVA Oro')
      expect(body.querySelector('[data-por-explicar-sheet-efecto]')).toBeNull()

      // in the list, the picked account is first (even past 40), highlighted in secondary container
      const rows = [...body.querySelectorAll('[data-por-explicar-cuenta]')]
      expect(rows).toHaveLength(40)
      expect(rows[0].getAttribute('data-por-explicar-cuenta')).toBe(
        'BBVA Oro - E',
      )
      expect(rows[0].getAttribute('aria-checked')).toBe('true')
      expect(rows[0].className).toContain(
        'bg-[var(--muelle-secondary-container)]',
      )

      // kinds are ChipGroup chips with no hint lines, no «Cambiar» button, no Escuinapa placeholder
      expect(
        body
          .querySelector('[data-testid="por-explicar-tipo-traspaso"]')
          .getAttribute('aria-pressed'),
      ).toBe('true')
      expect(body.textContent).not.toContain('Lo pagó el negocio')
      expect(body.textContent).not.toContain('Fue para ti, no para el negocio')
      expect(body.textContent).not.toContain('Pago de tarjeta, retiro')
      expect(button('Cambiar')).toBeUndefined()
      const notaField = body.querySelector('[data-por-explicar-nota-campo]')
      expect(notaField.getAttribute('placeholder') || '').toBe('')

      // submitting books to the exact displayed account
      actions.querySelector('[data-por-explicar-guardar]').click()
      await flush()
      const [, args] = state2.call.mock.calls.find(([m]) =>
        m.endsWith('.explicar'),
      )
      expect(args.tipo).toBe('traspaso')
      expect(args.cuenta).toBe('BBVA Oro - E')
    })

    it('keeps the docked account exact during search and manual override, and handles missing or empty accounts', async () => {
      const LEGACY = {
        ...PETRO,
        nota: '',
        guess: { kind: 'gasto', account: 'Cuenta Legacy - E', why: 'antes' },
      }
      const choices = { ...CHOICES, personal: [] }
      state2.call.mockImplementation(async (method) => {
        if (method.endsWith('.estado')) return { ...estado([LEGACY]), choices }
        if (method.endsWith('.explicar'))
          return {
            results: [{ name: 'BT7', ok: true, journal: 'JV-7', twin: null }],
            explained: 1,
          }
        if (method.endsWith('.cuentas')) return { cards: [] }
        throw new Error(method)
      })
      await mount()
      button('Otra cosa').click()
      await flush()

      // fallback account not in choices.gasto is still shown in the dock and first in the list
      expect(
        host.querySelector('[data-por-explicar-elegida]').textContent,
      ).toContain('Cuenta Legacy - E')
      expect(
        host
          .querySelector('[data-por-explicar-cuenta]')
          .getAttribute('data-por-explicar-cuenta'),
      ).toBe('Cuenta Legacy - E')

      // switching to a kind with no accounts clears selection and disables Explicar
      host.querySelector('[data-testid="por-explicar-tipo-personal"]').click()
      await flush()
      expect(host.querySelector('[data-por-explicar-elegida]')).toBeNull()
      expect(host.querySelector('[data-por-explicar-guardar]').disabled).toBe(
        true,
      )
      expect(
        host.querySelector('[data-por-explicar-sheet]').textContent,
      ).toContain('No hay cuentas disponibles.')

      // back to gasto: Software preselected; searching for gasolina keeps Software docked until tapped
      host.querySelector('[data-testid="por-explicar-tipo-gasto"]').click()
      await flush()
      expect(
        host.querySelector('[data-por-explicar-elegida]').textContent,
      ).toContain('Software')
      const search = host.querySelector('[data-por-explicar-buscar]')
      search.value = 'gasolina'
      search.dispatchEvent(new Event('input'))
      await flush()
      expect(host.querySelectorAll('[data-por-explicar-cuenta]')).toHaveLength(
        1,
      )
      expect(
        host.querySelector('[data-por-explicar-elegida]').textContent,
      ).toContain('Software')

      // tapping Gasolina updates both the docked account and the submitted payload
      host.querySelector('[data-por-explicar-cuenta="Gasolina - E"]').click()
      await flush()
      expect(
        host.querySelector('[data-por-explicar-elegida]').textContent,
      ).toContain('Gasolina')
      host.querySelector('[data-por-explicar-guardar]').click()
      await flush()
      const [, args] = state2.call.mock.calls.find(([m]) =>
        m.endsWith('.explicar'),
      )
      expect(args.tipo).toBe('gasto')
      expect(args.cuenta).toBe('Gasolina - E')
    })

    it('mounts the page sheets on first open rather than up front', async () => {
      state2.call.mockImplementation(async (method) => {
        if (method.endsWith('.estado'))
          return { ...estado([PETRO]), etiquetas: [] }
        if (method.endsWith('.etiquetas_sugeridas')) return []
        if (method.endsWith('.cuentas')) return { cards: [] }
        throw new Error(method)
      })
      await mount()
      // none of the lazy sheets are mounted until first open
      expect(host.querySelector('[data-por-explicar-sheet]')).toBeNull()
      expect(
        state2.call.mock.calls.some(([m]) =>
          m.endsWith('.etiquetas_sugeridas'),
        ),
      ).toBe(false)
      host.querySelector('[data-por-explicar-etiquetas]').click()
      await flush()
      expect(
        state2.call.mock.calls.some(([m]) =>
          m.endsWith('.etiquetas_sugeridas'),
        ),
      ).toBe(true)
    })

    it('shows what waits but no buttons to whoever may not book', async () => {
      state2.call.mockResolvedValue({
        ...estado([ANTHROPIC]),
        can_explain: false,
      })
      await mount()
      expect(host.querySelector('[data-por-explicar-solo-ver]')).not.toBeNull()
      expect(button('Sí, es eso')).toBeUndefined()
      expect(button('Ver movimientos')).toBeDefined()
    })

    const type = async (selector, value) => {
      const input = host.querySelector(selector)
      input.value = value
      input.dispatchEvent(new Event('input'))
      await flush()
    }
    // the books' own no: Frappe answers with its exception type and sentence
    const refusal = (text) =>
      Object.assign(new Error(text), {
        exc_type: 'ValidationError',
        messages: [text],
      })
    // no answer at all: the line dropped or the proxy timed out
    const lost = () => new TypeError('Failed to fetch')

    it('books cash spent in three taps and undoes it', async () => {
      state2.call.mockImplementation(async (method) => {
        if (method.endsWith('.estado')) return estado([])
        if (method.endsWith('.gaste'))
          return { journal: 'JV-9', amount: 350, estado: estado([]) }
        if (method.endsWith('.deshacer_efectivo')) return { estado: estado([]) }
        throw new Error(method)
      })
      await mount()
      expect(
        host.querySelector('[data-por-explicar-efectivo]').textContent,
      ).toContain('Nunca contada')
      button('Gasté en efectivo').click()
      await flush()
      await type('[data-gasto-monto]', '350')
      host.querySelector('[data-gasto-cuenta="Gasolina - E"]').click()
      await flush()
      host.querySelector('[data-gasto-guardar]').click()
      await flush()
      const [, args] = state2.call.mock.calls.find(([m]) =>
        m.endsWith('.gaste'),
      )
      expect(args).toMatchObject({
        company: 'Mi Empresa',
        monto: 350,
        cuenta: 'Gasolina - E',
        caja: 'Caja Fuerte - E',
      })
      expect(
        host.querySelector('[data-por-explicar-recibo]').textContent,
      ).toContain('en efectivo, en tus libros')
      button('Deshacer').click()
      await flush()
      const undo = state2.call.mock.calls.find(([m]) =>
        m.endsWith('.deshacer_efectivo'),
      )
      expect(undo[1].poliza).toBe('JV-9')
    })

    it('counts the safe, says what is missing and books the answer', async () => {
      state2.call.mockImplementation(async (method) => {
        if (method.endsWith('.estado')) return estado([])
        if (method.endsWith('.ajustar'))
          return { journal: 'JV-10', difference: -1000, estado: estado([]) }
        throw new Error(method)
      })
      await mount()
      button('Contar caja').click()
      await flush()
      await type('[data-conteo-monto]', '11,000')
      expect(
        host.querySelector('[data-conteo-diferencia]').textContent,
      ).toContain('Faltan')
      const save = host.querySelector('[data-conteo-guardar]')
      expect(save.disabled).toBe(true)
      host.querySelector('[data-conteo-tipo="personal"]').click()
      await flush()
      expect(save.disabled).toBe(false)
      save.click()
      await flush()
      const [, args] = state2.call.mock.calls.find(([m]) =>
        m.endsWith('.ajustar'),
      )
      expect(args).toMatchObject({
        caja: 'Caja Fuerte - E',
        contado: 11000,
        tipo: 'personal',
        cuenta: 'Retiros - E',
      })
    })

    it('answers «Gasté en efectivo» at the tap; a refusal puts the receipt back and reopens the sheet', async () => {
      const answers = []
      state2.call.mockImplementation(async (method) => {
        if (method.endsWith('.estado')) return estado([])
        if (method.endsWith('.gaste'))
          return new Promise((resolve, reject) =>
            answers.push({ resolve, reject }),
          )
        if (method.endsWith('.deshacer_efectivo'))
          throw new Error('El mes ya está cerrado.')
        if (method.endsWith('.cuentas')) return { cards: [] }
        throw new Error(method)
      })
      await mount()
      button('Gasté en efectivo').click()
      await flush()
      await type('[data-gasto-monto]', '350')
      host.querySelector('[data-gasto-cuenta="Gasolina - E"]').click()
      await flush()
      const save = host.querySelector('[data-gasto-guardar]')
      save.click()
      save.click() // a second tap while the sheet slides away
      await nextTick()
      // the receipt is there at the tap and the sheet is gone; undo once it is saved
      let recibo = host.querySelector('[data-por-explicar-recibo]')
      expect(recibo.textContent).toContain(
        'Listo: $350.00 en efectivo, en tus libros.',
      )
      expect(recibo.hasAttribute('data-por-explicar-guardando')).toBe(true)
      expect(host.querySelector('[data-gasto-efectivo]')).toBeNull()
      expect(recibo.querySelector('[data-por-explicar-deshacer]')).toBeNull()
      await flush()
      const [, args] = state2.call.mock.calls.find(([m]) =>
        m.endsWith('.gaste'),
      )
      expect(args).toMatchObject({ monto: 350, pagina: 0 })
      expect(answers).toHaveLength(1) // booked once
      answers[0].resolve({ journal: 'JV-9', amount: 350 })
      await flush()
      recibo = host.querySelector('[data-por-explicar-recibo]')
      expect(recibo.hasAttribute('data-por-explicar-guardando')).toBe(false)

      // an undo the books refuse puts the receipt and its undo back, with the reason
      recibo.querySelector('[data-por-explicar-deshacer]').click()
      await nextTick()
      expect(
        host.querySelector('[data-por-explicar-recibo]').textContent,
      ).toContain('Deshecho: el efectivo vuelve a como estaba.')
      await flush()
      recibo = host.querySelector('[data-por-explicar-recibo]')
      expect(recibo.textContent).toContain('en efectivo, en tus libros')
      expect(recibo.textContent).toContain('El mes ya está cerrado.')
      expect(
        recibo.querySelector('[data-por-explicar-deshacer]'),
      ).not.toBeNull()

      // a refused save: the receipt before it comes back, the sheet reopens as typed
      button('Gasté en efectivo').click()
      await flush()
      await type('[data-gasto-monto]', '80')
      host.querySelector('[data-gasto-cuenta="Software - E"]').click()
      await flush()
      host.querySelector('[data-gasto-guardar]').click()
      await flush()
      answers[1].reject(refusal('Esa caja ya está cerrada.'))
      await flush()
      recibo = host.querySelector('[data-por-explicar-recibo]')
      expect(recibo.textContent).toContain('Listo: $350.00 en efectivo')
      expect(host.querySelector('[data-gasto-efectivo]')).not.toBeNull()
      expect(host.querySelector('[data-gasto-monto]').value).toBe('80')
      // the reason sits in the sheet's foot, beside «Registrar», in view at once
      expect(
        host.querySelector('[data-sheet-actions] [data-gasto-problema]')
          .textContent,
      ).toContain('Esa caja ya está cerrada.')
    })

    // Two cash saves on their way: each answer touches its own save only.
    const twoCashSaves = async (first, second) => {
      const answers = []
      state2.call.mockImplementation(async (method, args) => {
        if (method.endsWith('.estado')) return estado([])
        if (method.endsWith('.gaste'))
          return new Promise((resolve, reject) =>
            answers.push({ args, resolve, reject }),
          )
        if (method.endsWith('.deshacer_efectivo')) return {}
        if (method.endsWith('.cuentas')) return { cards: [] }
        throw new Error(method)
      })
      await mount()
      for (const amount of ['3', '5']) {
        button('Gasté en efectivo').click()
        await flush()
        await type('[data-gasto-monto]', amount)
        host.querySelector('[data-gasto-cuenta="Gasolina - E"]').click()
        await flush()
        host.querySelector('[data-gasto-guardar]').click()
        await flush()
      }
      const recibo = () =>
        host.querySelector(
          '[data-por-explicar-efectivo] [data-por-explicar-recibo]',
        )
      // the newest save shows, saving; the books get them one by one
      expect(recibo().textContent).toContain('Listo: $5.00 en efectivo')
      expect(recibo().hasAttribute('data-por-explicar-guardando')).toBe(true)
      expect(answers).toHaveLength(1)
      first(answers[0])
      await flush()
      expect(answers).toHaveLength(2)
      expect(recibo().textContent).toContain('Listo: $5.00 en efectivo')
      expect(recibo().hasAttribute('data-por-explicar-guardando')).toBe(true)
      second(answers[1])
      await flush()
      return recibo
    }
    const undoneJournal = () =>
      state2.call.mock.calls.find(([m]) =>
        m.endsWith('.deshacer_efectivo'),
      )?.[1].poliza

    it('a first cash save refused while the next one saves: the receipt is the one booked, its undo its own', async () => {
      const recibo = await twoCashSaves(
        (a) => a.reject(refusal('El mes está cerrado.')),
        (a) => a.resolve({ journal: 'JV-5', amount: 5 }),
      )
      expect(recibo().textContent).toContain('Listo: $5.00 en efectivo')
      expect(recibo().textContent).not.toContain('$3.00')
      expect(recibo().hasAttribute('data-por-explicar-guardando')).toBe(false)
      // the refused $3 came back in its sheet, as typed, with the reason
      expect(host.querySelector('[data-gasto-monto]').value).toBe('3')
      expect(
        host.querySelector('[data-sheet-actions] [data-gasto-problema]')
          .textContent,
      ).toContain('El mes está cerrado.')
      recibo().querySelector('[data-por-explicar-deshacer]').click()
      await flush()
      expect(undoneJournal()).toBe('JV-5')
    })

    it('two cash saves both booked: the receipt and its undo are the last one’s', async () => {
      const recibo = await twoCashSaves(
        (a) => a.resolve({ journal: 'JV-3', amount: 3 }),
        (a) => a.resolve({ journal: 'JV-5', amount: 5 }),
      )
      expect(recibo().textContent).toContain('Listo: $5.00 en efectivo')
      expect(host.querySelectorAll('[data-por-explicar-recibo]')).toHaveLength(
        1,
      )
      recibo().querySelector('[data-por-explicar-deshacer]').click()
      await flush()
      expect(undoneJournal()).toBe('JV-5')
    })

    it('a cash save refused while the worker types another keeps their form, and waits beside the receipt to retry', async () => {
      const answers = []
      state2.call.mockImplementation(async (method) => {
        if (method.endsWith('.estado')) return estado([])
        if (method.endsWith('.gaste'))
          return new Promise((resolve, reject) =>
            answers.push({ resolve, reject }),
          )
        if (method.endsWith('.cuentas')) return { cards: [] }
        throw new Error(method)
      })
      await mount()
      button('Gasté en efectivo').click()
      await flush()
      await type('[data-gasto-monto]', '3')
      host.querySelector('[data-gasto-cuenta="Gasolina - E"]').click()
      await flush()
      host.querySelector('[data-gasto-guardar]').click()
      await flush()
      // the next one is being typed when the first is refused
      button('Gasté en efectivo').click()
      await flush()
      await type('[data-gasto-monto]', '7')
      answers[0].reject(refusal('El mes está cerrado.'))
      await flush()
      expect(host.querySelector('[data-gasto-monto]').value).toBe('7')
      expect(host.querySelector('[data-gasto-problema]')).toBeNull()
      const refused = [
        ...host.querySelectorAll('[data-por-explicar-recibo]'),
      ].find((r) => r.querySelector('[data-por-explicar-reintentar]'))
      expect(refused.textContent).toContain(
        'No se registró: $3.00 en efectivo.',
      )
      expect(refused.textContent).toContain('El mes está cerrado.')
      // the worker leaves that sheet; «Volver a intentar» brings the $3 back as typed
      button('Cancelar').click()
      await flush()
      refused.querySelector('[data-por-explicar-reintentar]').click()
      await flush()
      expect(host.querySelector('[data-gasto-monto]').value).toBe('3')
      expect(
        host.querySelector('[data-sheet-actions] [data-gasto-problema]')
          .textContent,
      ).toContain('El mes está cerrado.')
      expect(host.querySelector('[data-por-explicar-reintentar]')).toBeNull()
    })

    it('a gasto whose answer was lost is not called unbooked, and its retry goes with the same request id', async () => {
      const answers = []
      state2.call.mockImplementation(async (method, args) => {
        if (method.endsWith('.estado')) return estado([])
        if (method.endsWith('.gaste'))
          return new Promise((resolve, reject) =>
            answers.push({ args, resolve, reject }),
          )
        if (method.endsWith('.cuentas')) return { cards: [] }
        throw new Error(method)
      })
      await mount()
      button('Gasté en efectivo').click()
      await flush()
      await type('[data-gasto-monto]', '3')
      host.querySelector('[data-gasto-cuenta="Gasolina - E"]').click()
      await flush()
      host.querySelector('[data-gasto-guardar]').click()
      await flush()
      // the next one is being typed when the first one's answer is lost
      button('Gasté en efectivo').click()
      await flush()
      await type('[data-gasto-monto]', '7')
      answers[0].reject(lost())
      await flush()
      const row = [...host.querySelectorAll('[data-por-explicar-recibo]')].find(
        (r) => r.querySelector('[data-por-explicar-reintentar]'),
      )
      // the books may have kept it: the row says what it was and why, never «No se registró»
      expect(row.textContent).toContain('$3.00 en efectivo.')
      expect(row.textContent).not.toContain('No se registró')
      expect(row.textContent).toContain('Revisa tu conexión')
      button('Cancelar').click()
      await flush()
      row.querySelector('[data-por-explicar-reintentar]').click()
      await flush()
      host.querySelector('[data-gasto-guardar]').click()
      await flush()
      // as typed: the same request id, so a gasto the books kept is answered, not booked again
      expect(answers).toHaveLength(2)
      expect(answers[0].args.request_id).toBeTruthy()
      expect(answers[1].args.request_id).toBe(answers[0].args.request_id)
      expect(answers[1].args.fecha).toBe(answers[0].args.fecha)
      answers[1].reject(lost())
      await flush()
      // lost again, no sheet open: it reopens as typed; another amount is another gasto
      expect(host.querySelector('[data-gasto-monto]').value).toBe('3')
      await type('[data-gasto-monto]', '4')
      host.querySelector('[data-gasto-guardar]').click()
      await flush()
      expect(answers).toHaveLength(3)
      expect(answers[2].args.request_id).toBeTruthy()
      expect(answers[2].args.request_id).not.toBe(answers[0].args.request_id)
      answers[2].resolve({ journal: 'JV-4', amount: 4, replayed: false })
      await flush()
      expect(
        host.querySelector('[data-por-explicar-recibo]').textContent,
      ).toContain('Listo: $4.00 en efectivo, en tus libros.')
      // a new gasto just like it later is its own booking
      button('Gasté en efectivo').click()
      await flush()
      await type('[data-gasto-monto]', '4')
      host.querySelector('[data-gasto-cuenta="Gasolina - E"]').click()
      await flush()
      host.querySelector('[data-gasto-guardar]').click()
      await flush()
      expect(answers[3].args.request_id).not.toBe(answers[2].args.request_id)
    })

    it('a cash save that fails after the worker left the page still says so', async () => {
      state2.toasts.length = 0
      const answers = []
      state2.call.mockImplementation(async (method) => {
        if (method.endsWith('.estado')) return estado([])
        if (method.endsWith('.gaste'))
          return new Promise((resolve, reject) =>
            answers.push({ resolve, reject }),
          )
        if (method.endsWith('.cuentas')) return { cards: [] }
        throw new Error(method)
      })
      await mount()
      button('Gasté en efectivo').click()
      await flush()
      await type('[data-gasto-monto]', '3')
      host.querySelector('[data-gasto-cuenta="Gasolina - E"]').click()
      await flush()
      host.querySelector('[data-gasto-guardar]').click()
      await flush()
      app.unmount()
      app = null
      answers[0].reject(refusal('El mes está cerrado.'))
      await flush()
      expect(state2.toasts).toEqual([
        'No se registró: $3.00 en efectivo. El mes está cerrado.',
      ])
    })

    it('answers «Contar caja» at the tap with what was counted', async () => {
      let answer
      state2.call.mockImplementation(async (method) => {
        if (method.endsWith('.estado')) return estado([])
        if (method.endsWith('.ajustar'))
          return new Promise((resolve) => (answer = resolve))
        if (method.endsWith('.cuentas')) return { cards: [] }
        throw new Error(method)
      })
      await mount()
      button('Contar caja').click()
      await flush()
      await type('[data-conteo-monto]', '11,000')
      host.querySelector('[data-conteo-tipo="personal"]').click()
      await flush()
      host.querySelector('[data-conteo-guardar]').click()
      await nextTick()
      const recibo = host.querySelector('[data-por-explicar-recibo]')
      expect(recibo.textContent).toContain(
        'Listo: Caja fuerte queda en $11,000.00.',
      )
      expect(recibo.hasAttribute('data-por-explicar-guardando')).toBe(true)
      await flush()
      const [, args] = state2.call.mock.calls.find(([m]) =>
        m.endsWith('.ajustar'),
      )
      expect(args.pagina).toBe(0)
      answer({ journal: 'JV-10', difference: -1000 })
      await flush()
      expect(
        host.querySelector(
          '[data-por-explicar-recibo] [data-por-explicar-deshacer]',
        ),
      ).not.toBeNull()
    })

    it('a refused count reopens its sheet as counted, the reason in its foot', async () => {
      state2.call.mockImplementation(async (method) => {
        if (method.endsWith('.estado')) return estado([])
        if (method.endsWith('.ajustar'))
          throw refusal('Esa caja ya está cerrada.')
        if (method.endsWith('.cuentas')) return { cards: [] }
        throw new Error(method)
      })
      await mount()
      button('Contar caja').click()
      await flush()
      await type('[data-conteo-monto]', '12,000')
      host.querySelector('[data-conteo-guardar]').click()
      await flush()
      expect(host.querySelector('[data-conteo-monto]').value).toBe('12,000')
      expect(
        host.querySelector('[data-sheet-actions] [data-conteo-problema]')
          .textContent,
      ).toContain('Esa caja ya está cerrada.')
      expect(host.querySelector('[data-por-explicar-recibo]')).toBeNull()
    })

    it('one queue for the page: a sheet’s write waits its turn, and its answer never brings back a group a later tap took', async () => {
      let explained
      let reminded
      state2.call.mockImplementation(async (method, args) => {
        if (method.endsWith('.estado')) return estado([ANTHROPIC, PETRO])
        if (method.endsWith('.explicar')) {
          if (JSON.parse(args.movimientos).includes('BT7'))
            return {
              results: [{ name: 'BT7', ok: true, journal: 'JV-7', twin: null }],
              explained: 1,
            }
          return new Promise((resolve) => (explained = resolve))
        }
        if (method.endsWith('.recordatorio_guardar'))
          return new Promise((resolve) => (reminded = resolve))
        if (method.endsWith('.cuentas')) return { cards: [] }
        throw new Error(method)
      })
      await mount()
      button('Sí, es eso').click()
      await flush()
      host.querySelector('[data-por-explicar-recordatorio]').click()
      await flush()
      host.querySelector('[data-recordatorio-hora="21"]').click()
      await flush()
      host.querySelector('[data-recordatorio-guardar]').click()
      await flush()
      const sent = () =>
        state2.call.mock.calls
          .map(([m]) => m.split('.').pop())
          .filter((m) => ['explicar', 'recordatorio_guardar'].includes(m))
      // the reminder waits for the tap before it
      expect(sent()).toEqual(['explicar'])
      explained({
        results: [
          { name: 'BT1', ok: true, journal: 'JV-1', twin: null },
          { name: 'BT2', ok: true, journal: 'JV-2', twin: null },
        ],
        explained: 2,
      })
      await flush()
      expect(sent()).toEqual(['explicar', 'recordatorio_guardar'])
      // PETROPLAZAS is tapped while the reminder saves
      button('¿Qué fue?').click()
      await flush()
      host.querySelector('[data-testid="por-explicar-tipo-gasto"]').click()
      await flush()
      host.querySelector('[data-por-explicar-guardar]').click()
      await flush()
      // the reminder answers its own part, never a page from before PETROPLAZAS' write
      reminded({ recordatorio: { remind: 1, hour: 21, every: 7 } })
      await flush()
      expect(
        host.querySelector('[data-por-explicar-grupo="ANTHROPIC"]'),
      ).toBeNull()
      expect(
        host.querySelector('[data-por-explicar-grupo="PETROPLAZAS"]'),
      ).toBeNull()
      expect(host.querySelectorAll('[data-por-explicar-hecho]')).toHaveLength(2)
      expect(sent()).toEqual(['explicar', 'recordatorio_guardar', 'explicar'])
    })

    it('another company starts clean, and an answer for the one before paints nothing', async () => {
      const { reactive: live } = await import('vue')
      state2.query = live({})
      let explained
      state2.call.mockImplementation(async (method, args) => {
        if (method.endsWith('.estado'))
          return args.company === 'Otra'
            ? { ...estado([ANTHROPIC]), company: 'Otra' }
            : estado([ANTHROPIC, PETRO])
        if (method.endsWith('.explicar'))
          return new Promise((resolve) => (explained = resolve))
        if (method.endsWith('.cuentas')) return { cards: [] }
        throw new Error(method)
      })
      await mount()
      button('Ver movimientos').click()
      await flush()
      button('Sí, es eso').click()
      await flush()
      state2.query.empresa = 'Otra'
      await flush()
      explained({
        results: [
          { name: 'BT1', ok: true, journal: 'JV-1', twin: null },
          { name: 'BT2', ok: true, journal: 'JV-2', twin: null },
        ],
        explained: 2,
      })
      await flush()
      // the tap went with the company it was made in
      const [, args] = state2.call.mock.calls.find(([m]) =>
        m.endsWith('.explicar'),
      )
      expect(args.company).toBe('Mi Empresa')
      // the other company's ANTHROPIC shows, folded, with nothing of the tap
      expect(
        host.querySelector('[data-por-explicar-grupo="ANTHROPIC"]'),
      ).not.toBeNull()
      expect(host.querySelector('[data-por-explicar-hecho]')).toBeNull()
      expect(button('Ocultar')).toBeUndefined()
    })

    it('skips this person’s own saves only during and just after a run of taps', async () => {
      state2.user = 'ana@tienda.test'
      let explained
      state2.call.mockImplementation(async (method) => {
        if (method.endsWith('.estado')) return estado([ANTHROPIC, PETRO])
        if (method.endsWith('.explicar'))
          return new Promise((resolve) => (explained = resolve))
        if (method.endsWith('.cuentas')) return { cards: [] }
        throw new Error(method)
      })
      await mount()
      // at rest a save of theirs comes from their other phone: it is read
      expect(state2.live.options.me()).toBe('')
      button('Sí, es eso').click()
      await flush()
      expect(state2.live.options.me()).toBe('ana@tienda.test')
      explained({ results: [], explained: 0 })
      await flush()
      expect(state2.live.options.me()).toBe('ana@tienda.test')
      state2.user = ''
    })

    it('saves the reminder from the bell', async () => {
      vi.useFakeTimers()
      let answer
      state2.call.mockImplementation(async (method) => {
        if (method.endsWith('.estado')) return estado([])
        if (method.endsWith('.recordatorio_guardar'))
          return new Promise((resolve) => (answer = resolve))
        throw new Error(method)
      })
      await mount()
      const bell = () =>
        host.querySelector('[data-por-explicar-recordatorio] span').className
      expect(bell()).toContain('lucide-alarm-clock ')
      host.querySelector('[data-por-explicar-recordatorio]').click()
      await flush()
      host.querySelector('[data-recordatorio-activo]').click()
      host.querySelector('[data-recordatorio-cada="14"]').click()
      await flush()
      const reads = () =>
        state2.call.mock.calls.filter(([m]) => m.endsWith('.estado')).length
      const before = reads()
      host.querySelector('[data-recordatorio-guardar]').click()
      await flush()
      // the sheet closes and the bell shows the choice at the tap
      expect(host.querySelector('[data-recordatorio]')).toBeNull()
      expect(bell()).toContain('lucide-alarm-clock-off')
      const [, args] = state2.call.mock.calls.find(([m]) =>
        m.endsWith('.recordatorio_guardar'),
      )
      expect(args).toMatchObject({
        activo: 0,
        hora: 20,
        contar_cada: 14,
        pagina: 0,
      })
      answer({ recordatorio: { remind: 0, hour: 20, every: 14 } })
      // its answer is the settings: no read of the page after it
      await settle()
      expect(reads()).toBe(before)
      expect(bell()).toContain('lucide-alarm-clock-off')
    })

    it('a reminder that did not change closes and saves nothing', async () => {
      state2.call.mockImplementation(async (method) => {
        if (method.endsWith('.estado'))
          return {
            ...estado([]),
            recordatorio: { remind: 1, hour: 21, every: 7 },
          }
        throw new Error(method)
      })
      await mount()
      host.querySelector('[data-por-explicar-recordatorio]').click()
      await flush()
      host.querySelector('[data-recordatorio-hora="21"]').click()
      host.querySelector('[data-recordatorio-guardar]').click()
      await flush()
      expect(host.querySelector('[data-recordatorio]')).toBeNull()
      expect(
        state2.call.mock.calls.filter(([m]) =>
          m.endsWith('.recordatorio_guardar'),
        ),
      ).toHaveLength(0)
    })

    it('a refused reminder puts the bell back and reopens the sheet as chosen, the reason in its foot', async () => {
      state2.call.mockImplementation(async (method) => {
        if (method.endsWith('.estado')) return estado([])
        if (method.endsWith('.recordatorio_guardar'))
          throw refusal(
            'Pídele a tu encargado permiso para cambiar el plan de dinero.',
          )
        throw new Error(method)
      })
      await mount()
      host.querySelector('[data-por-explicar-recordatorio]').click()
      await flush()
      host.querySelector('[data-recordatorio-activo]').click()
      host.querySelector('[data-recordatorio-guardar]').click()
      await flush()
      expect(
        host.querySelector('[data-por-explicar-recordatorio] span').className,
      ).toContain('lucide-alarm-clock ')
      expect(
        host
          .querySelector('[data-recordatorio-activo]')
          .getAttribute('aria-checked'),
      ).toBe('false')
      expect(
        host.querySelector('[data-sheet-actions] [data-recordatorio-problema]')
          .textContent,
      ).toContain('permiso para cambiar el plan de dinero')
    })

    it('a reminder refused while its sheet is open again keeps what the worker is choosing, the reason in its foot', async () => {
      let refuse
      state2.call.mockImplementation(async (method) => {
        if (method.endsWith('.estado')) return estado([])
        if (method.endsWith('.recordatorio_guardar'))
          return new Promise((resolve, reject) => (refuse = reject))
        throw new Error(method)
      })
      await mount()
      const checked = (selector) =>
        host.querySelector(selector).getAttribute('aria-checked')
      host.querySelector('[data-por-explicar-recordatorio]').click()
      await flush()
      host.querySelector('[data-recordatorio-hora="21"]').click()
      host.querySelector('[data-recordatorio-guardar]').click()
      await flush()
      host.querySelector('[data-por-explicar-recordatorio]').click()
      await flush()
      host.querySelector('[data-recordatorio-cada="14"]').click()
      await flush()
      refuse(
        refusal(
          'Pídele a tu encargado permiso para cambiar el plan de dinero.',
        ),
      )
      await flush()
      expect(checked('[data-recordatorio-hora="21"]')).toBe('true')
      expect(checked('[data-recordatorio-cada="14"]')).toBe('true')
      expect(
        host.querySelector('[data-sheet-actions] [data-recordatorio-problema]')
          .textContent,
      ).toContain('permiso para cambiar el plan de dinero')
    })

    const YA = [
      {
        name: 'BT20',
        date: '2026-11-06',
        description: 'PETROPLAZAS 4711',
        amount: 480,
        direction: 'Withdrawal',
        bank_label: 'Amex Platinum',
        entry: {
          doctype: 'Journal Entry',
          name: 'JV-30',
          word: 'Póliza',
          party: '',
          ligable: true,
        },
      },
      {
        name: 'BT21',
        date: '2026-11-07',
        description: 'SPEI RECIBIDO',
        amount: 900,
        direction: 'Deposit',
        bank_label: 'BBVA Débito',
        entry: {
          doctype: 'Sales Invoice',
          name: 'SINV-4',
          word: 'Venta',
          party: 'Mostrador',
          ligable: false,
        },
      },
    ]
    const FACTURAS = [
      {
        name: 'BT22',
        date: '2026-11-05',
        description: 'GASOLINERA',
        amount: 615,
        direction: 'Withdrawal',
        bank_label: 'Amex Platinum',
        invoice: {
          doctype: 'Purchase Invoice',
          name: 'PINV-7',
          party: 'Gasolinera Sur',
        },
      },
    ]

    it('links what is already in the books and never books it again', async () => {
      state2.call.mockImplementation(async (method) => {
        if (method.endsWith('.estado')) return { ...estado([]), ya: YA }
        if (method.endsWith('.ligar'))
          return {
            results: [{ name: 'BT20', ok: true }],
            explained: 1,
            estado: { ...estado([]), ya: [YA[1]] },
          }
        if (method.endsWith('.deshacer_ligados'))
          return { estado: { ...estado([]), ya: YA } }
        throw new Error(method)
      })
      await mount()
      const list = host.querySelector('[data-lista-pareada="ya"]')
      expect(list.textContent).toContain('Ya están en tus libros')
      expect(list.textContent).toContain('no lo registres otra vez') // the sale
      host.querySelector('[data-lista-pareada-accion="ya"]').click()
      await flush()
      const [, args] = state2.call.mock.calls.find(([m]) =>
        m.endsWith('.ligar'),
      )
      expect(JSON.parse(args.pares)).toEqual([
        { movimiento: 'BT20', doctype: 'Journal Entry', name: 'JV-30' },
      ])
      expect(
        host.querySelector('[data-por-explicar-recibo]').textContent,
      ).toContain('1 movimiento ligado')
      button('Deshacer').click()
      await flush()
      const undo = state2.call.mock.calls.find(([m]) =>
        m.endsWith('.deshacer_ligados'),
      )
      expect(JSON.parse(undo[1].pares)[0].name).toBe('JV-30')
      expect(undo[1].cancelar).toBe(0)
    })

    it('pays an open invoice from the charge and undoes the payment', async () => {
      state2.call.mockImplementation(async (method) => {
        if (method.endsWith('.estado'))
          return { ...estado([]), facturas: FACTURAS }
        if (method.endsWith('.pagar'))
          return {
            results: [{ name: 'BT22', ok: true, payment: 'PE-5' }],
            explained: 1,
            estado: estado([]),
          }
        if (method.endsWith('.deshacer_ligados'))
          return { estado: { ...estado([]), facturas: FACTURAS } }
        throw new Error(method)
      })
      await mount()
      expect(
        host.querySelector('[data-lista-pareada="facturas"]').textContent,
      ).toContain('Pago de la factura de Gasolinera Sur')
      host.querySelector('[data-lista-pareada-accion="facturas"]').click()
      await flush()
      const [, args] = state2.call.mock.calls.find(([m]) =>
        m.endsWith('.pagar'),
      )
      expect(JSON.parse(args.pares)).toEqual([
        { movimiento: 'BT22', doctype: 'Purchase Invoice', name: 'PINV-7' },
      ])
      button('Deshacer').click()
      await flush()
      const undo = state2.call.mock.calls.find(([m]) =>
        m.endsWith('.deshacer_ligados'),
      )
      expect(JSON.parse(undo[1].pares)).toEqual([
        { movimiento: 'BT22', doctype: 'Payment Entry', name: 'PE-5' },
      ])
      expect(undo[1].cancelar).toBe(1)
    })

    it('a payment’s undo says «Deshaciendo…» until the books answer, then its row waits again', async () => {
      let undone
      state2.call.mockImplementation(async (method) => {
        if (method.endsWith('.estado'))
          return { ...estado([]), facturas: FACTURAS }
        if (method.endsWith('.pagar'))
          return {
            results: [{ name: 'BT22', ok: true, payment: 'PE-5' }],
            explained: 1,
          }
        if (method.endsWith('.deshacer_ligados'))
          return new Promise((resolve) => (undone = resolve))
        if (method.endsWith('.cuentas')) return { cards: [] }
        throw new Error(method)
      })
      await mount()
      const list = () => host.querySelector('[data-lista-pareada="facturas"]')
      host.querySelector('[data-lista-pareada-accion="facturas"]').click()
      await flush()
      expect(list().textContent).toContain('Pago registrado y ligado.')
      button('Deshacer').click()
      await nextTick()
      // the PAC may be asked to cancel it: the row says so, never «Deshecho» first
      const row = list().querySelector('[data-lista-pareada-fila="BT22"]')
      expect(row.textContent).toContain('Deshaciendo…')
      expect(row.querySelector('[data-lista-pareada-guardando]')).not.toBeNull()
      expect(list().textContent).not.toContain('Deshecho')
      expect(list().querySelector('[data-por-explicar-deshacer]')).toBeNull()
      const [, args] = state2.call.mock.calls.find(([m]) =>
        m.endsWith('.deshacer_ligados'),
      )
      expect(args.pagina).toBe(0)
      undone({ undone: ['BT22'] })
      await flush()
      expect(list().textContent).toContain(
        'Deshecho: esos movimientos vuelven a estar por explicar.',
      )
      expect(list().textContent).toContain(
        'Pago de la factura de Gasolinera Sur',
      )
      expect(
        list().querySelector('[data-lista-pareada-accion="facturas"]'),
      ).not.toBeNull()
      expect(button('Deshacer')).toBeUndefined()
    })

    it('a payment’s undo the PAC refuses puts the row and the undo back with the reason', async () => {
      let refuse
      state2.call.mockImplementation(async (method) => {
        if (method.endsWith('.estado'))
          return { ...estado([]), facturas: FACTURAS }
        if (method.endsWith('.pagar'))
          return {
            results: [{ name: 'BT22', ok: true, payment: 'PE-5' }],
            explained: 1,
          }
        if (method.endsWith('.deshacer_ligados'))
          return new Promise((resolve, reject) => (refuse = reject))
        if (method.endsWith('.cuentas')) return { cards: [] }
        throw new Error(method)
      })
      await mount()
      const list = () => host.querySelector('[data-lista-pareada="facturas"]')
      host.querySelector('[data-lista-pareada-accion="facturas"]').click()
      await flush()
      button('Deshacer').click()
      await nextTick()
      expect(list().textContent).toContain('Deshaciendo…')
      refuse(refusal('El SAT no aceptó cancelar el complemento de pago.'))
      await flush()
      expect(list().textContent).toContain('Pago registrado y ligado.')
      expect(list().textContent).toContain(
        'El SAT no aceptó cancelar el complemento de pago.',
      )
      expect(list().textContent).not.toContain('Deshecho')
      expect(
        list().querySelector('[data-por-explicar-deshacer]'),
      ).not.toBeNull()
    })

    describe('a list’s undo touches only the rows it asked for', () => {
      const BT23 = {
        ...FACTURAS[0],
        name: 'BT23',
        description: 'PAPELERIA CENTRO',
        amount: 120,
        invoice: {
          doctype: 'Purchase Invoice',
          name: 'PINV-8',
          party: 'Papelería Centro',
        },
      }
      const list = () => host.querySelector('[data-lista-pareada="facturas"]')
      const row = (name) =>
        list().querySelector(`[data-lista-pareada-fila="${name}"]`)
      const pay = () =>
        list().querySelector('[data-lista-pareada-accion="facturas"]')
      const undos = () =>
        state2.call.mock.calls
          .filter(([m]) => m.endsWith('.deshacer_ligados'))
          .map(([, a]) => JSON.parse(a.pares).map((p) => p.name))
      // BT22 paid with its «Deshacer»; a read brings BT23, paid too, and the
      // batch of BT22 is undone while the books have not answered BT23's payment
      const undoWhilePaying = async (undo) => {
        vi.useFakeTimers()
        let page = { ...estado([]), facturas: FACTURAS }
        let paid
        state2.call.mockImplementation(async (method, args) => {
          if (method.endsWith('.estado')) return page
          if (method.endsWith('.pagar')) {
            const [p] = JSON.parse(args.pares)
            if (p.movimiento === 'BT22')
              return {
                results: [{ name: 'BT22', ok: true, payment: 'PE-5' }],
              }
            return new Promise(
              (resolve) =>
                (paid = () =>
                  resolve({
                    results: [{ name: 'BT23', ok: true, payment: 'PE-6' }],
                  })),
            )
          }
          if (method.endsWith('.deshacer_ligados')) return undo()
          if (method.endsWith('.cuentas')) return { cards: [] }
          throw new Error(method)
        })
        await mount()
        pay().click()
        await flush()
        page = { ...estado([]), facturas: [BT23] }
        await settle()
        pay().click()
        await flush()
        expect(row('BT23').textContent).toContain('Registrando el pago…')
        button('Deshacer').click()
        await nextTick()
        expect(row('BT22').textContent).toContain('Deshaciendo…')
        paid()
        await flush()
        await flush()
      }

      it('undone, the payment answered meanwhile keeps its result and its undo', async () => {
        await undoWhilePaying(async () => ({ undone: ['BT22'] }))
        expect(undos()).toEqual([['PE-5']])
        expect(row('BT22').textContent).toContain(
          'Pago de la factura de Gasolinera Sur',
        )
        expect(row('BT23').textContent).toContain('Pago registrado y ligado.')
        expect(
          row('BT23').querySelector('[data-lista-pareada-guardando]'),
        ).toBeNull()
        button('Deshacer').click()
        await flush()
        expect(undos()).toEqual([['PE-5'], ['PE-6']])
      })

      it('refused, both payments stand with the reason, under one undo', async () => {
        await undoWhilePaying(async () => {
          throw refusal('El SAT no aceptó cancelar el complemento de pago.')
        })
        expect(row('BT22').textContent).toContain('Pago registrado y ligado.')
        expect(row('BT23').textContent).toContain('Pago registrado y ligado.')
        expect(
          list().querySelector('[data-lista-pareada-guardando]'),
        ).toBeNull()
        expect(list().textContent).toContain(
          'El SAT no aceptó cancelar el complemento de pago.',
        )
        button('Deshacer').click()
        await flush()
        expect(undos()).toEqual([['PE-5'], ['PE-5', 'PE-6']])
      })
    })

    it('a list’s undo whose answer and read were both lost says «Deshaciendo…» until a read says what the books did', async () => {
      vi.useFakeTimers()
      let page = { ...estado([]), facturas: FACTURAS }
      let readLost = false
      state2.call.mockImplementation(async (method) => {
        if (method.endsWith('.estado')) {
          if (readLost) {
            readLost = false
            throw lost()
          }
          return page
        }
        if (method.endsWith('.pagar'))
          return { results: [{ name: 'BT22', ok: true, payment: 'PE-5' }] }
        if (method.endsWith('.deshacer_ligados')) {
          readLost = true
          throw lost()
        }
        if (method.endsWith('.cuentas')) return { cards: [] }
        throw new Error(method)
      })
      await mount()
      const list = () => host.querySelector('[data-lista-pareada="facturas"]')
      const row = () => list().querySelector('[data-lista-pareada-fila="BT22"]')
      list().querySelector('[data-lista-pareada-accion="facturas"]').click()
      await flush()
      page = { ...estado([]), facturas: [] }
      await settle()
      button('Deshacer').click()
      await flush()
      await flush()
      // nothing said before a read: neither «Deshecho» nor the payment with a reason
      expect(row().textContent).toContain('Deshaciendo…')
      expect(list().querySelector('[role="alert"]')).toBeNull()
      // the books did undo it: the read after the run has it waiting again
      page = { ...estado([]), facturas: FACTURAS }
      await settle()
      expect(row().textContent).toContain(
        'Pago de la factura de Gasolinera Sur',
      )
      expect(list().textContent).toContain(
        'Deshecho: esos movimientos vuelven a estar por explicar.',
      )
      expect(list().querySelector('[role="alert"]')).toBeNull()
    })

    it('shows a tap at once and keeps taking taps while the server saves them in order', async () => {
      vi.useFakeTimers()
      let page = estado([ANTHROPIC, PETRO])
      const answers = []
      state2.call.mockImplementation(async (method, args) => {
        if (method.endsWith('.estado')) return page
        if (method.endsWith('.explicar'))
          return new Promise((resolve) => answers.push({ args, resolve }))
        if (method.endsWith('.cuentas')) return { cards: [] }
        throw new Error(method)
      })
      await mount()
      const writes = () =>
        state2.call.mock.calls.filter(([m]) => m.endsWith('.explicar')).length
      const reads = () =>
        state2.call.mock.calls.filter(([m]) => m.endsWith('.estado')).length
      button('Sí, es eso').click()
      await nextTick()
      // the result is on screen in the same frame, still saving: no undo yet
      const first = host.querySelector('[data-por-explicar-hecho]')
      expect(first.textContent).toContain('ANTHROPIC: 2 movimientos explicados')
      expect(first.hasAttribute('data-por-explicar-guardando')).toBe(true)
      expect(first.querySelector('[data-por-explicar-deshacer]')).toBeNull()
      // its undo's place is kept, so the rows below do not move when it arrives
      expect(button('Deshacer').classList.contains('invisible')).toBe(true)
      expect(
        host.querySelector('[data-por-explicar-grupo="ANTHROPIC"]'),
      ).toBeNull()
      // the next group takes its tap while the first one saves
      button('¿Qué fue?').click()
      await flush()
      host.querySelector('[data-testid="por-explicar-tipo-gasto"]').click()
      await flush()
      host.querySelector('[data-por-explicar-guardar]').click()
      await flush()
      expect(
        host.querySelectorAll('[data-por-explicar-guardando]'),
      ).toHaveLength(2)
      // the server gets them one by one
      expect(writes()).toBe(1)
      expect(answers[0].args.pagina).toBe(0)
      page = estado([PETRO])
      answers[0].resolve({
        results: [
          { name: 'BT1', ok: true, journal: 'JV-1', twin: null },
          { name: 'BT2', ok: true, journal: 'JV-2', twin: null },
        ],
        explained: 2,
      })
      await flush()
      expect(writes()).toBe(2)
      expect(
        host.querySelectorAll('[data-por-explicar-guardando]'),
      ).toHaveLength(1)
      expect(button('Deshacer')).toBeTruthy()
      page = estado([])
      answers[1].resolve({
        results: [{ name: 'BT7', ok: true, journal: 'JV-7', twin: null }],
        explained: 1,
      })
      await flush()
      expect(reads()).toBe(1)
      // one read of the page for the whole run, a moment after it
      await settle()
      expect(reads()).toBe(2)
      expect(
        host.querySelectorAll('[data-por-explicar-guardando]'),
      ).toHaveLength(0)
      expect(host.querySelectorAll('[data-por-explicar-hecho]')).toHaveLength(2)
    })

    it('a refused tap brings its group back with the reason', async () => {
      state2.call.mockImplementation(async (method) => {
        if (method.endsWith('.estado')) return estado([PETRO])
        if (method.endsWith('.explicar'))
          return {
            results: [
              { name: 'BT7', ok: false, message: 'Esa cuenta no cabe aquí.' },
            ],
            explained: 0,
          }
        if (method.endsWith('.cuentas')) return { cards: [] }
        throw new Error(method)
      })
      await mount()
      button('¿Qué fue?').click()
      await flush()
      host.querySelector('[data-testid="por-explicar-tipo-gasto"]').click()
      await flush()
      host.querySelector('[data-por-explicar-guardar]').click()
      await flush()
      expect(host.querySelector('[data-por-explicar-hecho]')).toBeNull()
      const group = host.querySelector(
        '[data-por-explicar-grupo="PETROPLAZAS"]',
      )
      expect(group.textContent).toContain('Esa cuenta no cabe aquí.')
    })

    it('a payment shows as being saved at once, then done', async () => {
      let answer
      state2.call.mockImplementation(async (method) => {
        if (method.endsWith('.estado'))
          return { ...estado([]), facturas: FACTURAS }
        if (method.endsWith('.pagar'))
          return new Promise((resolve) => (answer = resolve))
        if (method.endsWith('.cuentas')) return { cards: [] }
        throw new Error(method)
      })
      await mount()
      host.querySelector('[data-lista-pareada-accion="facturas"]').click()
      await nextTick()
      const row = host.querySelector('[data-lista-pareada-fila="BT22"]')
      expect(row.querySelector('[data-lista-pareada-guardando]')).not.toBeNull()
      // nothing left to pay: the button is gone while it saves
      expect(
        host.querySelector('[data-lista-pareada-accion="facturas"]'),
      ).toBeNull()
      answer({
        results: [{ name: 'BT22', ok: true, payment: 'PE-5' }],
        explained: 1,
      })
      await flush()
      const done = host.querySelector('[data-lista-pareada-fila="BT22"]')
      expect(done.querySelector('[data-lista-pareada-guardando]')).toBeNull()
      expect(done.textContent).toContain('Pago registrado y ligado.')
    })

    it('shows each account against its bank and where it lands', async () => {
      state2.push.mockReset()
      state2.call.mockImplementation(async (method) => {
        if (method.endsWith('por_explicar.estado'))
          return {
            ...estado([ANTHROPIC]),
            cuentas: [
              {
                bank_account: 'Amex',
                label: 'Amex Platinum',
                ledger: 'Amex - E',
                count: 2,
                net: -7275.29,
              },
            ],
          }
        if (method === 'crm.api.bancos.cuentas')
          return {
            cards: [
              {
                cuenta: 'Amex',
                label: 'Amex Platinum',
                kind: 'tarjeta',
                ledger: 'Amex - E',
                balance: 10000,
                bank_balance: { amount: 17275.29 },
                diferencia: 7275.29,
              },
            ],
          }
        throw new Error(method)
      })
      await mount()
      const row = host.querySelector('[data-cuenta-contra-banco="Amex"]')
      expect(row.textContent).toContain('$7,275.29')
      expect(row.textContent).toContain(
        '2 movimientos por explicar: al explicarlos, cuadra con el banco.',
      )
      row.click()
      expect(state2.push).toHaveBeenCalledWith({
        name: 'BancoCuenta',
        params: { cuenta: 'Amex' },
        query: { cuadre: '1' },
      })
    })

    it('reads the page again when a payment never answers, and says it was kept', async () => {
      let paid = false
      state2.call.mockImplementation(async (method) => {
        if (method.endsWith('.estado'))
          return { ...estado([]), facturas: paid ? [] : FACTURAS }
        if (method.endsWith('.pagar')) {
          paid = true // the server kept it; the phone lost the answer
          throw new Error('NetworkError when attempting to fetch resource.')
        }
        throw new Error(method)
      })
      await mount()
      host.querySelector('[data-lista-pareada-accion="facturas"]').click()
      await flush()
      const list = host.querySelector('[data-lista-pareada="facturas"]')
      expect(
        list.querySelector('[data-lista-pareada-fila="BT22"]').textContent,
      ).toContain('La respuesta no llegó, pero quedó guardado.')
      expect(
        host.querySelector('[data-lista-pareada-accion="facturas"]'),
      ).toBeNull()
    })

    it('says a payment made by an earlier tap was not made twice', async () => {
      state2.call.mockImplementation(async (method) => {
        if (method.endsWith('.estado'))
          return { ...estado([]), facturas: FACTURAS }
        if (method.endsWith('.pagar'))
          return {
            results: [
              { name: 'BT22', ok: true, payment: 'PE-5', already: true },
            ],
            explained: 1,
            estado: estado([]),
          }
        throw new Error(method)
      })
      await mount()
      host.querySelector('[data-lista-pareada-accion="facturas"]').click()
      await flush()
      expect(
        host.querySelector('[data-lista-pareada-fila="BT22"]').textContent,
      ).toContain('Ya estaba registrado: no se hizo otro pago.')
      const list = host.querySelector('[data-lista-pareada="facturas"]')
      expect(list.textContent).toContain('Uno ya estaba hecho')
      expect(list.textContent).not.toContain('pagos registrados')
      expect(button('Deshacer')).toBeUndefined() // not this tap's payment
    })

    const TAGS = [
      { label: 'Muelle (software)', grupo: 'Business' },
      { label: 'Remodelación', grupo: 'Project' },
    ]

    it('books a group with its suggested tags, and a tag typed in the sheet', async () => {
      const tagged = { ...ANTHROPIC, tags: ['Muelle (software)'] }
      state2.call.mockImplementation(async (method) => {
        if (method.endsWith('.estado'))
          return { ...estado([tagged, PETRO]), etiquetas: TAGS }
        if (method.endsWith('.explicar'))
          return {
            results: [{ name: 'BT7', ok: true, journal: 'JV-8', twin: null }],
            explained: 1,
            estado: { ...estado([tagged, PETRO]), etiquetas: TAGS },
          }
        throw new Error(method)
      })
      await mount()
      expect(
        host.querySelector('[data-por-explicar-grupo-etiquetas]').textContent,
      ).toContain('Muelle (software)')
      button('Sí, es eso').click()
      await flush()
      const first = state2.call.mock.calls.find(([m]) =>
        m.endsWith('.explicar'),
      )
      expect(JSON.parse(first[1].etiquetas)).toEqual(['Muelle (software)'])

      button('¿Qué fue?').click() // PETRO: no guess, no tags
      await flush()
      host.querySelector('[data-testid="por-explicar-tipo-gasto"]').click()
      await flush()
      host.querySelector('[data-etiqueta="Remodelación"]').click()
      await type('[data-etiqueta-nueva]', 'Taller')
      host
        .querySelector('[data-etiqueta-nueva]')
        .form.dispatchEvent(new Event('submit'))
      await flush()
      host.querySelector('[data-por-explicar-guardar]').click()
      await flush()
      const second = state2.call.mock.calls.filter(([m]) =>
        m.endsWith('.explicar'),
      )[1]
      expect(JSON.parse(second[1].etiquetas)).toEqual([
        'Remodelación',
        'Taller',
      ])
    })

    it('creates the starter tags for this business in one tap', async () => {
      state2.call.mockImplementation(async (method, args) => {
        if (method.endsWith('.estado')) return { ...estado([]), etiquetas: [] }
        if (method.endsWith('.etiquetas_sugeridas'))
          return [
            { label: 'Taller', grupo: 'Business', palabras: [] },
            { label: 'Casa', grupo: 'Personal', palabras: [] },
          ]
        if (method.endsWith('.etiquetas_crear'))
          return {
            ...estado([]),
            etiquetas: JSON.parse(args.etiquetas_nuevas).map((t) => ({
              label: t.label,
              grupo: t.grupo,
            })),
          }
        throw new Error(method)
      })
      await mount()
      host.querySelector('[data-por-explicar-etiquetas]').click()
      await flush()
      host.querySelector('[data-etiqueta-sugerida="Casa"]').click() // not this one
      await flush()
      host.querySelector('[data-etiquetas-crear-sugeridas]').click()
      await flush()
      const [, args] = state2.call.mock.calls.find(([m]) =>
        m.endsWith('.etiquetas_crear'),
      )
      expect(JSON.parse(args.etiquetas_nuevas).map((t) => t.label)).toEqual([
        'Taller',
      ])
      expect(args.pagina).toBe(0)
      expect(
        host.querySelector('[data-etiquetas-sheet]').textContent,
      ).toContain('Del negocio')
    })

    it('a new tag shows in its kind at the tap; a refusal takes it off with the reason, in view', async () => {
      scrollWithin.mockClear()
      let created
      state2.call.mockImplementation(async (method) => {
        if (method.endsWith('.estado')) return { ...estado([]), etiquetas: [] }
        if (method.endsWith('.etiquetas_sugeridas')) return []
        if (method.endsWith('.etiquetas_crear'))
          return new Promise(
            (resolve, reject) => (created = { resolve, reject }),
          )
        throw new Error(method)
      })
      await mount()
      host.querySelector('[data-por-explicar-etiquetas]').click()
      await flush()
      await type('[data-etiqueta-nombre]', 'Bodega')
      host.querySelector('[data-etiqueta-agregar]').click()
      await nextTick()
      const sheet = () => host.querySelector('[data-etiquetas-sheet]')
      const chips = () =>
        [...sheet().querySelectorAll('section span')].map((c) =>
          c.textContent.trim(),
        )
      expect(chips()).toContain('Bodega')
      expect(host.querySelector('[data-etiqueta-nombre]').value).toBe('')
      await nextTick()
      // the new tag comes into the sheet's view with its kind's heading
      const [section] = scrollWithin.mock.calls.at(-1)
      expect(section.getAttribute('aria-label')).toBe('Del negocio')
      created.reject(
        refusal('Pídele a tu encargado permiso para crear etiquetas.'),
      )
      await flush()
      expect(chips()).not.toContain('Bodega')
      expect(host.querySelector('[data-etiqueta-nombre]').value).toBe('Bodega')
      const alert = sheet().querySelector('[role="alert"]')
      expect(alert.textContent).toContain(
        'Pídele a tu encargado permiso para crear etiquetas.',
      )
      // the reason sits under the form: it comes into the sheet's view
      expect(scrollWithin).toHaveBeenLastCalledWith(alert, {
        block: 'nearest',
        behavior: 'auto',
      })
    })

    it('attaches a ticket to a movement and opens its review', async () => {
      state2.push.mockReset()
      state2.call.mockImplementation(async (method, args) => {
        if (method.endsWith('.estado')) return estado([PETRO])
        if (method.endsWith('.adjuntar'))
          return {
            open_url: '/crm/captura/CAP-9?return_to=x',
            duplicate: false,
          }
        throw new Error(method + JSON.stringify(args))
      })
      await mount()
      button('Ver movimientos').click()
      await flush()
      host.querySelector('[data-por-explicar-adjuntar="BT7"]').click()
      await flush()
      const input = host.querySelector('[data-adjuntar-archivo]')
      const file = new File(['<cfdi/>'], 'factura.xml', { type: 'text/xml' })
      Object.defineProperty(input, 'files', { value: [file] })
      input.dispatchEvent(new Event('change'))
      await flush()
      // a CFDI's XML is a factura
      expect(
        host
          .querySelector('[data-adjuntar-tipo="factura"]')
          .getAttribute('aria-checked'),
      ).toBe('true')
      host.querySelector('[data-adjuntar-enviar]').click()
      // the file reader answers on a later task, not a microtask
      for (let i = 0; i < 4; i++) {
        await new Promise((resolve) => setTimeout(resolve, 10))
        await flush()
      }
      const [, args] = state2.call.mock.calls.find(([m]) =>
        m.endsWith('.adjuntar'),
      )
      expect(args).toMatchObject({
        movimiento: 'BT7',
        tipo: 'factura',
        file_name: 'factura.xml',
      })
      expect(args.content_b64.length).toBeGreaterThan(0)
      expect(state2.push).toHaveBeenCalledWith('/captura/CAP-9?return_to=x')
    })
  })

  describe('PorExplicar live', () => {
    let app
    let host
    beforeEach(() => {
      state2.call.mockReset()
      state2.query = {}
      host = document.createElement('div')
      document.body.appendChild(host)
    })
    afterEach(() => {
      app?.unmount()
      host.remove()
    })
    const mount = async () => {
      app = createApp({ render: () => h(PorExplicar) })
      app.mount(host)
      await flush()
    }
    const button = (text) =>
      [...host.querySelectorAll('button')].find(
        (b) => b.textContent.trim() === text,
      )
    const withAccounts = (page, cuentas) => ({ ...page, cuentas })
    const AMEX = {
      bank_account: 'Amex',
      label: 'Amex Platinum',
      ledger: 'Amex - E',
    }
    const PETRO_2 = {
      ...PETRO,
      count: 2,
      total: 1079.8,
      rows: [
        ...PETRO.rows,
        {
          name: 'BT8',
          date: '2026-11-19',
          description: 'PETROPLAZAS 4711',
          amount: 600,
          twin: null,
        },
      ],
    }

    it('follows every money doctype, saves by this same person too', async () => {
      state2.call.mockImplementation(async () => estado([PETRO]))
      await mount()
      expect(state2.live.doctypes).toContain('Bank Transaction')
      expect(state2.live.doctypes).toContain('Journal Entry')
      expect(state2.live.doctypes).toContain('Payment Entry')
      expect(state2.live.options.me()).toBe('')
    })

    it('reads again in place when something changes elsewhere, and marks what changed', async () => {
      let page = withAccounts(estado([ANTHROPIC, PETRO]), [
        { ...AMEX, count: 3, net: -7755.09 },
      ])
      state2.call.mockImplementation(async (method) => {
        if (method.endsWith('.estado')) return page
        if (method.endsWith('.explicar'))
          return {
            results: [
              { name: 'BT1', ok: true, journal: 'JV-1', twin: null },
              { name: 'BT2', ok: true, journal: 'JV-2', twin: null },
            ],
            explained: 2,
            estado: withAccounts(estado([PETRO]), [
              { ...AMEX, count: 1, net: -479.8 },
            ]),
          }
        if (method.endsWith('.cuentas')) return { cards: [] }
        throw new Error(method)
      })
      await mount()
      button('Sí, es eso').click()
      await flush()
      expect(host.querySelector('[data-por-explicar-hecho]')).not.toBeNull()

      // the bank brings one more PETROPLAZAS movement
      page = withAccounts(estado([PETRO_2]), [
        { ...AMEX, count: 2, net: -1079.8 },
      ])
      await state2.live.refresh()
      await flush()
      expect(
        host.querySelector('[data-por-explicar-hero]').textContent,
      ).toContain('2 movimientos')
      // the tap's result stays where it was
      expect(
        host.querySelector('[data-por-explicar-hecho]').textContent,
      ).toContain('ANTHROPIC: 2 movimientos explicados')
      const petro = host.querySelector(
        '[data-por-explicar-grupo="PETROPLAZAS"]',
      )
      expect(petro.textContent).toContain('$1,079.80')
      expect(petro.closest('li').hasAttribute('data-fresh')).toBe(true)
      const amex = host.querySelector('[data-cuenta-contra-banco="Amex"]')
      expect(amex.closest('li').hasAttribute('data-fresh')).toBe(true)
      expect(amex.textContent).toContain('2 movimientos por explicar')
    })

    it('never paints a live read older than a tap answer over it', async () => {
      let stale
      let reads = 0
      state2.call.mockImplementation(async (method) => {
        if (method.endsWith('.estado')) {
          reads++
          if (reads === 1) return estado([ANTHROPIC, PETRO])
          // the live read that started before the tap hangs; the read after the tap answers
          if (reads === 2) return new Promise((resolve) => (stale = resolve))
          return estado([PETRO])
        }
        if (method.endsWith('.explicar'))
          return {
            results: [
              { name: 'BT1', ok: true, journal: 'JV-1', twin: null },
              { name: 'BT2', ok: true, journal: 'JV-2', twin: null },
            ],
            explained: 2,
          }
        throw new Error(method)
      })
      await mount()
      const reading = state2.live.refresh()
      await flush()
      button('Sí, es eso').click()
      await flush()
      stale(estado([ANTHROPIC, PETRO]))
      await reading
      await flush()
      expect(
        host.querySelector('[data-por-explicar-grupo="ANTHROPIC"]'),
      ).toBeNull()
      expect(host.querySelector('[data-por-explicar-hecho]')).not.toBeNull()
    })

    it('keeps an open sheet on its group, and says when it was explained elsewhere', async () => {
      let page = estado([PETRO])
      state2.call.mockImplementation(async (method) => {
        if (method.endsWith('.estado')) return page
        throw new Error(method)
      })
      await mount()
      button('¿Qué fue?').click()
      await flush()
      host.querySelector('[data-testid="por-explicar-tipo-gasto"]').click()
      await flush()
      const save = () => host.querySelector('[data-por-explicar-guardar]')
      expect(save().textContent).toBe('Explicar 1 movimiento')

      page = estado([PETRO_2])
      await state2.live.refresh()
      await flush()
      expect(save().textContent).toBe('Explicar 2 movimientos')

      page = estado([])
      await state2.live.refresh()
      await flush()
      expect(
        host.querySelector('[data-por-explicar-sheet-hecho]').textContent,
      ).toContain('Ya no queda nada por explicar aquí')
      expect(save()).toBeNull()
      button('Cerrar').click()
      await flush()
      expect(host.querySelector('[data-por-explicar-sheet]')).toBeNull()
    })

    it('keeps the page when a live read fails', async () => {
      let fail = false
      state2.call.mockImplementation(async (method) => {
        if (method.endsWith('.estado')) {
          if (fail) throw new Error('offline')
          return estado([PETRO])
        }
        throw new Error(method)
      })
      await mount()
      fail = true
      await state2.live.refresh()
      await flush()
      expect(host.querySelector('[data-por-explicar-problem]')).toBeNull()
      expect(
        host.querySelector('[data-por-explicar-grupo="PETROPLAZAS"]'),
      ).not.toBeNull()
    })
  })
})

// The supplier's order sheet on the list page (utils/hojaPedido.js): the
// supplier's lists as tabs with what the open order holds of each, the other
// lists the order spans, the product types with their months, the budget bar
// and the month bars.
describe('hojaPedido', () => {
  beforeAll(() => useStubs('hojaPedido'))

  const LISTS = [
    { name: 'micas-nov', title: 'CAT MICAS', item_group: 'Micas' },
    { name: 'fundas-nov', title: 'CAT FUNDAS', item_group: 'Fundas' },
    { name: 'acc-nov', title: 'ACCESORIOS NOV', item_group: '' },
  ]

  describe('the supplier lists', () => {
    it('names a list by its type, else its title', () => {
      expect(listLabel(LISTS[0])).toBe('Micas')
      expect(listLabel(LISTS[2])).toBe('ACCESORIOS NOV')
      expect(listLabel(null)).toBe('')
    })

    it('shows what the open order holds of each list and marks this one', () => {
      const tabs = supplierLists(
        LISTS,
        { 'micas-nov': { pieces: 15, amount: 220, lines: 2 } },
        'fundas-nov',
      )
      expect(
        tabs.map((t) => [t.name, t.pieces, t.amount, t.lines, t.current]),
      ).toEqual([
        ['micas-nov', 15, 220, 2, false],
        ['fundas-nov', 0, 0, 0, true],
        ['acc-nov', 0, 0, 0, false],
      ])
      expect(supplierLists(null, null, 'x')).toEqual([])
    })

    it('the other lists are the ones the order holds lines of', () => {
      const tabs = supplierLists(
        LISTS,
        {
          'micas-nov': { pieces: 15, amount: 220, lines: 2 },
          'fundas-nov': { pieces: 4, amount: 320, lines: 1 },
        },
        'fundas-nov',
      )
      expect(otherLists(tabs, 'fundas-nov').map((l) => l.name)).toEqual([
        'micas-nov',
      ])
    })
  })

  describe('the product types', () => {
    it('takes each type its months from the sheet', () => {
      const months = [{ month: '2026-10', amount: 900 }]
      const rows = typeRows(
        [
          { item_group: 'Micas', amount: 220 },
          { item_group: 'Fundas', amount: 320, history: [{ month: 'x' }] },
          { item_group: '', amount: 30 },
        ],
        { Micas: months },
      )
      expect(rows[0].history).toBe(months)
      expect(rows[1].history).toEqual([{ month: 'x' }])
      expect(rows[2].history).toBeNull()
    })

    it('the budget bar shows the committed share and this order, never past full', () => {
      expect(
        budgetBar({ amount: 10000, committed: 6000, order: 1500 }),
      ).toEqual({
        committedPct: 60,
        orderPct: 15,
        over: false,
      })
      expect(
        budgetBar({ amount: 10000, committed: 6000, order: 4500 }),
      ).toEqual({
        committedPct: 60,
        orderPct: 40,
        over: true,
      })
      expect(budgetBar({ amount: 0, committed: 10 })).toBeNull()
      expect(budgetBar(null)).toBeNull()
    })

    it('month bars measure against the highest month and mark the running one', () => {
      const bars = monthBars([
        { month: '2026-09', amount: 500 },
        { month: '2026-10', amount: 1000, supplier: 600 },
        { month: '2026-11', amount: 250 },
      ])
      expect(bars.map((b) => [b.pct, b.supplier, b.running])).toEqual([
        [50, 0, false],
        [100, 600, false],
        [25, 0, true],
      ])
      expect(monthBars(null)).toEqual([])
      expect(monthBars([{ month: 'a', amount: 0 }])[0].pct).toBe(0)
    })

    it('the monthly average reads the full months only', () => {
      expect(
        monthlyAverage([{ amount: 500 }, { amount: 1000 }, { amount: 9999 }]),
      ).toBe(750)
      expect(monthlyAverage([{ amount: 9999 }])).toBe(0)
      expect(monthlyAverage(null)).toBe(0)
    })
  })
})

describe('hojas', () => {
  beforeAll(() => useStubs('hojas'))

  describe('Hojas', () => {
    it('replays the next change in place, reloads on a gap, skips its own', () => {
      const state = {
        sheet: { name: 'h1', revision: 4 },
        cliente: 'yo',
        seen: new Set(),
      }
      const m = [{ id: 'sheet.mutation.set-range-values', params: {} }]
      expect(liveStep({ name: 'h1', revision: 5, mutations: m }, state)).toBe(
        'apply',
      )
      expect(liveStep({ name: 'h1', revision: 5 }, state)).toBe('reload') // too big to travel
      expect(liveStep({ name: 'h1', revision: 7, mutations: m }, state)).toBe(
        'reload',
      ) // a gap
      expect(
        liveStep(
          { name: 'h1', revision: 5, mutations: m, cliente: 'yo' },
          state,
        ),
      ).toBe('ignore')
      expect(liveStep({ name: 'h1', revision: 4, mutations: m }, state)).toBe(
        'ignore',
      )
      expect(liveStep({ name: 'h2', revision: 5, mutations: m }, state)).toBe(
        'ignore',
      )
      expect(
        liveStep({ name: 'h1', revision: 5 }, { ...state, inFlight: {} }),
      ).toBe('wait')
      expect(
        liveStep(
          { name: 'h1', revision: 5, mutations: m },
          { ...state, seen: new Set([5]) },
        ),
      ).toBe('ignore')
      expect(
        liveStep({ name: 'h1', revision: 9 }, { ...state, sheet: null }),
      ).toBe('ignore')
    })

    it('shows where the others are, newest first, until they go quiet', () => {
      const now = 100000
      const rows = presenceRows(
        {
          a: { user_name: 'Ana', celda: 'Ventas!B4', at: now - 1000 },
          b: { user_name: 'Beto', celda: 'Gastos!A1', at: now - 500 },
          c: { user_name: 'Caro', celda: 'Gastos!C9', at: now - 70000 },
          d: { user_name: 'Dani', celda: null, at: now },
        },
        now,
      )
      expect(rows.map((r) => `${r.name} · ${r.celda}`)).toEqual([
        'Beto · Gastos!A1',
        'Ana · Ventas!B4',
      ])
    })

    it('says what Muelle changed and why', () => {
      expect(
        botNote({
          by: 'bot',
          resumen: '3 celdas: Gastos!B2:B4',
          porque: 'Faltaba la luz',
        }),
      ).toBe('Muelle cambió 3 celdas: Gastos!B2:B4: Faltaba la luz')
      expect(botNote({ by: 'bot' })).toBe('Muelle cambió la hoja')
      expect(botNote({ by: 'page', resumen: 'x' })).toBe('')
    })

    it('says who made each change, Muelle for the bot', () => {
      expect(changeAuthor({ by: 'bot', user_name: 'Ana' })).toBe('Muelle')
      expect(changeAuthor({ by: 'page', user_name: 'Ana' })).toBe('Ana')
      expect(changeAuthor({})).toBe('Alguien')
    })

    it('lists changes with what and why', () => {
      const rows = changeRows({
        cambios: [
          {
            revision: 3,
            by: 'bot',
            resumen: '1 celda: G!A1',
            porque: 'Faltaba la luz',
            at: 'x',
          },
        ],
      })
      expect(rows).toEqual([
        {
          revision: 3,
          author: 'Muelle',
          what: '1 celda: G!A1',
          why: 'Faltaba la luz',
          at: 'x',
        },
      ])
      expect(changeRows(null)).toEqual([])
    })

    it('gives Univer a blank book when the sheet has none', () => {
      const book = bookOf({ title: 'X', snapshot: {} })
      expect(book.sheetOrder).toEqual(['s1'])
      const own = { sheets: { a: { name: 'A' } }, sheetOrder: ['a'] }
      expect(bookOf({ snapshot: own })).toBe(own)
    })

    it('tells the assistant which sheet is on screen', () => {
      expect(sheetContext({ name: 'h1', title: 'Flujo' })).toEqual({
        doctype: 'Hoja',
        name: 'h1',
        title: 'Flujo',
      })
      expect(sheetContext(null)).toBeNull()
      expect(askPrompt({ title: 'Flujo' })).toBe('En la hoja «Flujo», ')
    })

    it('downloads the sheet from doco', () => {
      expect(excelUrl('a b')).toBe(
        '/api/method/doco.hojas.api.exportar?name=a%20b',
      )
    })

    it('still adds the stylesheet when the list already prefetched it', async () => {
      const manifest = { js: 'e.js', css: 'e.css', preload: ['c.js'] }
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => ({ ok: true, json: async () => manifest })),
      )
      prefetchEditor()
      await vi.waitFor(() =>
        expect(
          document.head.querySelector('link[rel="prefetch"]'),
        ).toBeTruthy(),
      )
      await loadEditor().catch(() => {}) // the module itself does not exist here
      const sheet = document.head.querySelector('link[rel="stylesheet"]')
      expect(sheet?.getAttribute('href')).toBe('/assets/crm/univer/e.css')
      expect(
        document.head.querySelectorAll('link[rel="modulepreload"]'),
      ).toHaveLength(2)
      vi.unstubAllGlobals()
    })
  })
})

// composables/useReorder.js on a phone: a finger on a row's grip drags at
// once (Personalizar, the sections sheet), the rest of the row still needs a
// hold so a swipe scrolls, and a finger held near the scroller's edge scrolls
// it, only toward where the finger went.
describe('useReorder', () => {
  beforeAll(() => useStubs('useReorder'))

  const ROW = 48

  const GAP = 4

  const KEYS = ['a', 'b', 'c', 'd']

  let app, host, drops, frames

  // happy-dom lays nothing out: each row reports its slot in a 4 px-gap list.
  function layOut() {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
      function () {
        const key = this.dataset?.reorderKey
        const index = KEYS.indexOf(key)
        const top = index >= 0 ? 100 + index * (ROW + GAP) : 0
        const height = index >= 0 ? ROW : 400
        return { top, bottom: top + height, height, left: 0, right: 300 }
      },
    )
  }

  function mount() {
    drops = []
    host = document.createElement('div')
    document.body.append(host)
    app = createApp({
      setup() {
        const scroller = ref(null)
        useReorder(scroller, { onDrop: (drop) => drops.push(drop) })
        return () =>
          h('div', { ref: scroller }, [
            h(
              'ul',
              { 'data-reorder-list': 'more' },
              KEYS.map((key) =>
                h('li', { key, 'data-reorder-key': key }, [
                  h('button', { 'data-drag-handle': '', id: `grip-${key}` }),
                  h('span', { id: `name-${key}` }, key),
                ]),
              ),
            ),
          ])
      },
    })
    app.mount(host)
  }

  function touch(type, target, y) {
    const point = { identifier: 1, target, clientX: 20, clientY: y }
    const event = new TouchEvent(type, {
      bubbles: true,
      cancelable: true,
      touches: type === 'touchend' ? [] : [point],
      changedTouches: [point],
    })
    target.dispatchEvent(event)
  }

  beforeEach(() => {
    vi.useFakeTimers()
    frames = []
    vi.stubGlobal('requestAnimationFrame', (fn) => frames.push(fn))
    vi.stubGlobal('cancelAnimationFrame', () => {})
    layOut()
    mount()
  })

  afterEach(() => {
    app.unmount()
    host.remove()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  describe('useReorder on touch', () => {
    it('drags from the grip without a hold', async () => {
      await nextTick()
      const grip = document.getElementById('grip-a')
      touch('touchstart', grip, 124)
      touch('touchmove', grip, 180)
      touch('touchmove', grip, 240)
      touch('touchend', grip, 240)
      expect(drops).toHaveLength(1)
      expect(drops[0]).toMatchObject({ list: 'more', key: 'a', from: 0, to: 2 })
      expect(drops[0].keys).toEqual(['b', 'c', 'a', 'd'])
    })

    it('moves nothing on a tap on the grip', async () => {
      await nextTick()
      const grip = document.getElementById('grip-b')
      touch('touchstart', grip, 176)
      touch('touchmove', grip, 178)
      touch('touchend', grip, 178)
      vi.advanceTimersByTime(LONG_PRESS * 2)
      expect(drops).toEqual([])
    })

    it('leaves a quick swipe on the name to the page', async () => {
      await nextTick()
      const name = document.getElementById('name-a')
      touch('touchstart', name, 124)
      touch('touchmove', name, 150)
      touch('touchmove', name, 182)
      touch('touchend', name, 182)
      vi.advanceTimersByTime(LONG_PRESS * 2)
      expect(drops).toEqual([])
    })

    it('drags from the name after a hold', async () => {
      await nextTick()
      const name = document.getElementById('name-d')
      touch('touchstart', name, 280)
      vi.advanceTimersByTime(LONG_PRESS + 10)
      touch('touchmove', name, 228)
      touch('touchend', name, 228)
      expect(drops[0]?.keys).toEqual(['a', 'b', 'd', 'c'])
    })

    it('lands a row held against the list end at the end', async () => {
      await nextTick()
      const grip = document.getElementById('grip-a')
      touch('touchstart', grip, 124)
      touch('touchmove', grip, 400)
      touch('touchend', grip, 400)
      expect(drops[0]?.keys).toEqual(['b', 'c', 'd', 'a'])
    })

    it('lands a row held against the list top at the top', async () => {
      await nextTick()
      const grip = document.getElementById('grip-c')
      touch('touchstart', grip, 228)
      touch('touchmove', grip, 20)
      touch('touchend', grip, 20)
      expect(drops[0]?.keys).toEqual(['c', 'a', 'b', 'd'])
    })
  })

  describe('edgeStep', () => {
    it('scrolls faster the deeper into the band, and not outside it', () => {
      expect(edgeStep(300, 0, 600)).toBe(0)
      expect(edgeStep(590, 0, 600)).toBeGreaterThan(edgeStep(560, 0, 600))
      expect(edgeStep(560, 0, 600)).toBeGreaterThan(0)
      expect(edgeStep(5, 0, 600)).toBeLessThan(edgeStep(40, 0, 600))
      expect(edgeStep(40, 0, 600)).toBeLessThan(0)
    })
  })

  describe('scrollerOf', () => {
    const box = (overflowY, scrollHeight, clientHeight) => {
      const el = document.createElement('div')
      el.style.overflowY = overflowY
      Object.defineProperty(el, 'scrollHeight', { value: scrollHeight })
      Object.defineProperty(el, 'clientHeight', { value: clientHeight })
      return el
    }

    it('finds the box that scrolls the list (a sheet body)', () => {
      const body = box('auto', 1400, 400)
      // A clipping box whose content fits does not count.
      const clip = box('auto', 900, 900)
      const list = document.createElement('ul')
      clip.append(list)
      body.append(clip)
      document.body.append(body)
      expect(scrollerOf(list)).toBe(body)
      body.remove()
    })
  })

  // A photo grid: three tiles of 100 px a row, 8 px apart.
  const TILE = 100

  const SPACE = 8

  const tileRect = (index) => {
    const left = (index % 3) * (TILE + SPACE)
    const top = 100 + Math.floor(index / 3) * (TILE + SPACE)
    return {
      left,
      top,
      width: TILE,
      height: TILE,
      right: left + TILE,
      bottom: top + TILE,
    }
  }

  describe('useReorder in a grid', () => {
    it('lands a tile on the nearest slot and slides the others to theirs', () => {
      const rects = [0, 1, 2, 3].map(tileRect)
      const centers = rects.map((r) => ({ x: r.left + 50, y: r.top + 50 }))
      expect(nearestSlot(centers, { x: 60, y: 260 })).toBe(3)
      expect(nearestSlot(centers, { x: 170, y: 140 })).toBe(1)
      // Tile 0 to the second row (where it lands): 1 and 2 move back one slot,
      // 3 climbs a row.
      expect(gridShifts(rects, 0, 3)).toEqual([
        { x: 0, y: 108 },
        { x: -108, y: 0 },
        { x: -108, y: 0 },
        { x: 216, y: -108 },
      ])
    })

    it('drags a tile after a hold, both ways, and reports the new order', async () => {
      app.unmount()
      host.remove()
      vi.restoreAllMocks()
      const tiles = ['p', 'q', 'r', 's', 't']
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
        function () {
          const index = tiles.indexOf(this.dataset?.reorderKey)
          return index >= 0
            ? tileRect(index)
            : {
                left: 0,
                top: 0,
                width: 400,
                height: 600,
                right: 400,
                bottom: 600,
              }
        },
      )
      drops = []
      host = document.createElement('div')
      document.body.append(host)
      app = createApp({
        setup() {
          const box = ref(null)
          useReorder(box, {
            grid: true,
            grab: 'item',
            onDrop: (drop) => drops.push(drop),
          })
          return () =>
            h('ul', { ref: box, 'data-reorder-list': 'tienda' }, [
              h('li', { id: 'cover' }),
              ...tiles.map((key) =>
                h('li', { key, 'data-reorder-key': key, id: `tile-${key}` }),
              ),
            ])
        },
      })
      app.mount(host)
      await nextTick()
      const held = document.getElementById('tile-p')
      const at = (type, x, y) => {
        const point = { identifier: 1, target: held, clientX: x, clientY: y }
        held.dispatchEvent(
          new TouchEvent(type, {
            bubbles: true,
            cancelable: true,
            touches: type === 'touchend' ? [] : [point],
            changedTouches: [point],
          }),
        )
      }
      at('touchstart', 50, 150)
      vi.advanceTimersByTime(LONG_PRESS + 10)
      // Down a row and across one column: the slot of «t».
      at('touchmove', 160, 258)
      expect(held.style.transform).toBe('translate(110px, 108px) scale(1.04)')
      expect(document.getElementById('tile-s').style.transform).toBe(
        'translate(216px, -108px)',
      )
      at('touchend', 160, 258)
      expect(drops).toHaveLength(1)
      expect(drops[0]).toMatchObject({
        list: 'tienda',
        key: 'p',
        from: 0,
        to: 4,
      })
      expect(drops[0].keys).toEqual(['q', 'r', 's', 't', 'p'])
    })

    it('moves nothing on a quick tap on a tile', async () => {
      app.unmount()
      host.remove()
      drops = []
      host = document.createElement('div')
      document.body.append(host)
      app = createApp({
        setup() {
          const box = ref(null)
          useReorder(box, {
            grid: true,
            grab: 'item',
            onDrop: (d) => drops.push(d),
          })
          return () =>
            h('ul', { ref: box, 'data-reorder-list': 'tienda' }, [
              h('li', { 'data-reorder-key': 'p', id: 'tile-p' }),
              h('li', { 'data-reorder-key': 'q' }),
            ])
        },
      })
      app.mount(host)
      await nextTick()
      const tile = document.getElementById('tile-p')
      const point = { identifier: 1, target: tile, clientX: 50, clientY: 150 }
      tile.dispatchEvent(
        new TouchEvent('touchstart', {
          bubbles: true,
          touches: [point],
          changedTouches: [point],
        }),
      )
      tile.dispatchEvent(
        new TouchEvent('touchend', {
          bubbles: true,
          cancelable: true,
          touches: [],
          changedTouches: [point],
        }),
      )
      vi.advanceTimersByTime(LONG_PRESS * 2)
      expect(drops).toEqual([])
    })
  })
})

// «¿Ya llegó?» (crm docs/DINERO_EN_ORDEN.md §3e): the helpers' words, the
// check sheet's flow (typed receipt → Banxico → arrived) and the page's list.
describe('transferencias', () => {
  beforeAll(() => useStubs('transferencias'))

  const flush = async () => {
    for (let i = 0; i < 10; i++) {
      await Promise.resolve()
      await nextTick()
    }
  }

  const SETUP = {
    activo: true,
    politica: 'dejar',
    avisar: true,
    ve_todas: true,
    cuentas: [
      {
        bank_account: 'BBVA Debito',
        nombre: 'BBVA Débito',
        banco: 'BBVA MEXICO',
        ultimos: '•9775',
      },
    ],
    sin_clabe: [],
    bancos: [
      { codigo: '40012', nombre: 'BBVA MEXICO', comun: true },
      { codigo: '40002', nombre: 'BANAMEX', comun: true },
      { codigo: '90722', nombre: 'Mercado Pago W', comun: true },
    ],
  }

  function check(over = {}) {
    return {
      name: 'TRF-2026-00001',
      estado: 'Searching',
      motivo: 'Buscando en Banxico.',
      monto: 500,
      currency: 'MXN',
      fecha: '2026-11-17',
      hora: '',
      ordenante: '',
      banco_emisor: 'BANAMEX',
      clave_rastreo: 'MBAN01002611170099',
      cuenta: SETUP.cuentas[0],
      intentos: 1,
      creada: new Date().toISOString(),
      mismo_banco: false,
      puede_reintentar: false,
      ...over,
    }
  }

  describe('helpers', () => {
    it('reads periods, days and people the way the counter says them', () => {
      const today = new Date(2026, 10, 17)
      expect(rango('hoy', today)).toEqual({
        desde: '2026-11-17',
        hasta: '2026-11-17',
      })
      expect(rango('7', today)).toEqual({
        desde: '2026-11-11',
        hasta: '2026-11-17',
      })
      expect(diaTexto('2026-11-17', today)).toBe('Hoy')
      expect(diaTexto('2026-11-16', today)).toBe('Ayer')
      expect(diaTexto('2026-11-11', today)).toBe('mié 11 nov')
      expect(titleCase('JOEL EDUARDO MEDINA DE LA ROSA')).toBe(
        'Joel Eduardo Medina de la Rosa',
      )
      expect(quienTexto({ ordenante: '', estado: 'Searching' })).toBe(
        'Aún sin nombre',
      )
      const fila = {
        banco_emisor: 'BANAMEX',
        cuenta: { banco: 'BBVA MEXICO', ultimos: '•9775' },
      }
      expect(rutaTexto(fila)).toBe('Banamex → BBVA •9775')
      expect(rutaTexto(fila, { unaCuenta: true })).toBe('Banamex')
      expect(bancoCorto('Mercado Pago W')).toBe('Mercado Pago')
      expect(
        ventaTexto({ estado: 'Arrived', venta: null, propia: false }),
      ).toBe('Sin venta')
      expect(ventaTexto({ estado: 'Arrived', venta: null, propia: true })).toBe(
        'Entre tus cuentas',
      )
      expect(ventaTexto({ estado: 'Not found' })).toBe('No aparece')
      expect(
        transcurrido(
          '2026-11-17 12:00:00',
          new Date('2026-11-17T12:01:20').getTime(),
        ),
      ).toBe('1 min 20 s')
    })

    it('groups rows by day and leads the views with «Todas»', () => {
      const groups = porDia([{ fecha: 'a' }, { fecha: 'a' }, { fecha: 'b' }])
      expect(groups.map((g) => g.filas.length)).toEqual([2, 1])
      const chips = filtroChips({ buscando: 2, sin_venta: 1 })
      expect(chips[0]).toEqual({ value: '', label: 'Todas' })
      expect(chips.find((c) => c.value === 'Searching').count).toBe(2)
    })

    it('says what a check still needs before Banxico', () => {
      expect(faltaParaRevisar({ monto: '' })).toMatch('monto')
      expect(faltaParaRevisar({ monto: 5, banco_emisor: '' })).toMatch('banco')
      expect(faltaParaRevisar({ monto: 5, banco_emisor: '40002' })).toMatch(
        'clave de rastreo',
      )
      expect(
        faltaParaRevisar({
          monto: 5,
          banco_emisor: '40002',
          clave_rastreo: 'AB-1',
        }),
      ).toMatch('letras y números')
      expect(
        faltaParaRevisar({
          monto: 5,
          banco_emisor: '40002',
          referencia: '0190926',
        }),
      ).toBe('')
      expect(
        faltaParaRevisar(
          { monto: 5, banco_emisor: '40012' },
          { mismoBanco: true },
        ),
      ).toBe('')
    })

    it('checks a CLABE digit by digit', () => {
      expect(clabeValida('012744015234369775')).toBe(true)
      expect(clabeValida('012744015234369776')).toBe(false)
      expect(clabeValida('0127')).toBe(false)
      expect(clabeEnGrupos('012744015234')).toBe('0127 4401 5234')
    })

    it('asks again slower and slower, then stops; a refusal is never asked again', () => {
      const MIN = 60_000
      expect(siguienteConsulta(PASOS_SEGUIR, 0)).toBe(3_000)
      expect(siguienteConsulta(PASOS_SEGUIR, 5 * MIN)).toBe(10_000)
      expect(siguienteConsulta(PASOS_SEGUIR, 31 * MIN)).toBeNull()
      expect(siguienteConsulta(PASOS_SEGUIR, 0, 2)).toBe(12_000)
      expect(siguienteConsulta(PASOS_SEGUIR, 0, MAX_ERRORES)).toBeNull()
      expect(rechazoDefinitivo({ exc_type: 'PermissionError' })).toBe(true)
      expect(rechazoDefinitivo({ status: 404 })).toBe(true)
      expect(rechazoDefinitivo({ status: 502 })).toBe(false)
      expect(rechazoDefinitivo(new Error('Failed to fetch'))).toBe(false)
    })

    it('checks a card by its last digit (a test card, Luhn-valid)', () => {
      expect(tarjetaValida('4000 0000 0000 0002')).toBe(true)
      expect(tarjetaValida('4000000000000003')).toBe(false)
      expect(tarjetaValida('012744015234369775')).toBe(false)
      expect(tarjetaEnGrupos('40000000000')).toBe('4000 0000 000')
    })

    it('says what a second bank buys and where the register charges', () => {
      const bbva = {
        banco: 'BBVA MEXICO',
        codigo: '40012',
        en_caja: ['Wire Transfer'],
      }
      const mp = { banco: 'Mercado Pago W', codigo: '90722', en_caja: [] }
      expect(cruceTexto([])).toBe('')
      expect(cruceTexto([bbva])).toMatch(
        /de BBVA a BBVA no pasa por Banxico.*otro banco/,
      )
      expect(cruceTexto([bbva, mp])).toMatch('la cuenta del otro banco')
      expect(enCajaTexto(bbva)).toBe('La caja cobra con Wire Transfer')
      expect(enCajaTexto(mp)).toBe('La caja aún no cobra a esta cuenta.')
      expect(enCajaTexto({ banco: 'BBVA MEXICO' })).toBe('')
    })
  })

  describe('the check sheet', () => {
    let host, app
    beforeEach(() => {
      state3.call.mockReset()
      host = document.createElement('div')
      document.body.appendChild(host)
      vi.useFakeTimers({
        toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'],
      })
    })
    afterEach(() => {
      app?.unmount()
      host.remove()
      vi.useRealTimers()
    })

    it('sends the typed receipt and follows Banxico until it arrives', async () => {
      const revisada = vi.fn()
      state3.call.mockImplementation(async (method) => {
        if (method.endsWith('.revisar')) return check()
        if (method.endsWith('.ver'))
          return check({
            estado: 'Arrived',
            ordenante: 'ANA LOPEZ RUIZ',
            hora: '12:01:02',
            motivo: 'Llegó: Banxico la registra de ANA LOPEZ RUIZ.',
          })
        throw new Error(method)
      })
      app = createApp({
        render: () =>
          h(RevisarTransferenciaSheet, {
            open: true,
            setup: SETUP,
            onRevisada: revisada,
          }),
      })
      app.mount(host)
      await flush()
      const monto = host.querySelector('[data-revisar-monto]')
      monto.value = '500'
      monto.dispatchEvent(new Event('input'))
      host.querySelector('[data-revisar-banco="40002"]').click()
      const clave = host.querySelector('[data-revisar-clave]')
      clave.value = 'mban01002611170099'
      clave.dispatchEvent(new Event('input'))
      await flush()
      host.querySelector('[data-revisar-enviar]').click()
      await flush()
      const [method, args] = state3.call.mock.calls[0]
      expect(method).toBe('doco.workspaces.transferencias.revisar')
      expect(JSON.parse(args.datos)).toMatchObject({
        monto: '500',
        banco_emisor: '40002',
        clave_rastreo: 'mban01002611170099',
        bank_account: 'BBVA Debito',
      })
      expect(host.querySelector('[data-revisar-estado]').textContent).toContain(
        'Buscando en Banxico',
      )
      vi.advanceTimersByTime(3000)
      await flush()
      const done = host.querySelector('[data-revisar-estado]')
      expect(done.dataset.estado).toBe('Arrived')
      expect(done.textContent).toContain('Llegó')
      expect(done.textContent).toContain('Ana Lopez Ruiz')
      expect(revisada).toHaveBeenLastCalledWith(
        expect.objectContaining({ estado: 'Arrived' }),
      )
    })

    async function typeAndSend(props = {}) {
      app = createApp({
        render: () =>
          h(RevisarTransferenciaSheet, { open: true, setup: SETUP, ...props }),
      })
      app.mount(host)
      await flush()
      const monto = host.querySelector('[data-revisar-monto]')
      monto.value = '500'
      monto.dispatchEvent(new Event('input'))
      host.querySelector('[data-revisar-banco="40002"]').click()
      const clave = host.querySelector('[data-revisar-clave]')
      clave.value = 'mban01002611170099'
      clave.dispatchEvent(new Event('input'))
      await flush()
      host.querySelector('[data-revisar-enviar]').click()
      await nextTick()
    }
    const refusal = (sentence) =>
      Object.assign(new Error('ValidationError'), {
        exc_type: 'ValidationError',
        messages: [sentence],
      })
    const PAGADA =
      'Esta transferencia ya pagó Factura ACC-SINV-1. Una transferencia paga una sola venta.'

    it('«Revisar» answers «Buscando en Banxico» at the tap; a refusal brings the form back as typed, the reason in the foot', async () => {
      let refuse
      state3.call.mockImplementation((method) =>
        method.endsWith('.revisar')
          ? new Promise((_, no) => (refuse = no))
          : Promise.reject(new Error(method)),
      )
      await typeAndSend()
      const searching = host.querySelector('[data-revisar-estado]')
      expect(searching.dataset.estado).toBe('Searching')
      expect(searching.textContent).toContain('Buscando en Banxico')
      expect(searching.textContent).toContain('MBAN01002611170099')
      expect(searching.textContent).toContain('BBVA')
      expect(host.querySelector('[data-revisar-enviar]')).toBeNull()
      refuse(refusal(PAGADA))
      await flush()
      expect(host.querySelector('[data-revisar-estado]')).toBeNull()
      expect(host.querySelector('[data-revisar-monto]').value).toBe('500')
      expect(host.querySelector('[data-revisar-clave]').value).toBe(
        'mban01002611170099',
      )
      expect(
        host.querySelector('[data-sheet-actions] [data-revisar-problema]')
          .textContent,
      ).toContain('ya pagó')
    })

    it('with no answer the form comes back and the page reads its list again', async () => {
      const revisada = vi.fn()
      state3.call.mockRejectedValue(new TypeError('Failed to fetch'))
      await typeAndSend({ onRevisada: revisada })
      await flush()
      expect(revisada).toHaveBeenCalledWith(null)
      expect(host.querySelector('[data-revisar-clave]').value).toBe(
        'mban01002611170099',
      )
      expect(host.querySelector('[data-revisar-problema]').textContent).toBe(
        'Revisa tu conexión e inténtalo de nuevo.',
      )
    })

    it('a refusal for a check the sheet already left reaches the worker as a toast', async () => {
      let refuse
      state3.toasts.length = 0
      state3.call.mockImplementation(
        () => new Promise((_, no) => (refuse = no)),
      )
      await typeAndSend()
      host.querySelector('[data-revisar-otra]').click()
      await flush()
      refuse(refusal(PAGADA))
      await flush()
      expect(host.querySelector('[data-revisar-monto]').value).toBe('')
      expect(host.querySelector('[data-revisar-problema]')).toBeNull()
      expect(state3.toasts).toEqual([PAGADA])
    })

    it('a lost answer for a check the sheet already left names the transfer in its toast', async () => {
      let lose
      state3.toasts.length = 0
      state3.call.mockImplementation(() => new Promise((_, no) => (lose = no)))
      await typeAndSend()
      host.querySelector('[data-revisar-otra]').click()
      await flush()
      lose(new TypeError('Failed to fetch'))
      await flush()
      expect(state3.toasts).toEqual([
        'No se pudo revisar la transferencia de $500.00. Revisa tu conexión e inténtalo de nuevo.',
      ])
    })

    it('a refusal brings the worker back to the field they were at, above the reason', async () => {
      // the sheet's body scrolls: the receipt's key sits below the fold
      host.style.overflowY = 'auto'
      Object.defineProperty(host, 'scrollHeight', { value: 1400 })
      // the reason in the foot takes 44 px off the body
      Object.defineProperty(host, 'clientHeight', {
        get: () => (host.querySelector('[data-revisar-problema]') ? 556 : 600),
      })
      host.scrollTop = 520
      let refuse
      state3.call.mockImplementation(
        () => new Promise((_, no) => (refuse = no)),
      )
      await typeAndSend()
      // the short check took the body back to its top
      host.scrollTop = 0
      refuse(refusal('Esa clave de rastreo ya está en TRF-9.'))
      await flush()
      expect(host.querySelector('[data-revisar-clave]').value).toBe(
        'mban01002611170099',
      )
      // the same bottom edge: the key field stays just above the reason
      expect(host.scrollTop).toBe(564)
    })

    it('a transfer between two accounts of the same bank waits for the bank, no key asked', async () => {
      app = createApp({
        render: () =>
          h(RevisarTransferenciaSheet, { open: true, setup: SETUP }),
      })
      app.mount(host)
      await flush()
      host.querySelector('[data-revisar-banco="40012"]').click()
      await flush()
      expect(
        host.querySelector('[data-revisar-mismo-banco]').textContent,
      ).toContain('no pasa por')
      expect(host.querySelector('[data-revisar-clave]')).toBeNull()
      expect(host.querySelector('[data-revisar-enviar]').textContent).toBe(
        'Revisar en el banco',
      )
    })

    it('tells what is missing instead of calling Banxico', async () => {
      app = createApp({
        render: () =>
          h(RevisarTransferenciaSheet, { open: true, setup: SETUP }),
      })
      app.mount(host)
      await flush()
      host.querySelector('[data-revisar-enviar]').click()
      await flush()
      expect(state3.call).not.toHaveBeenCalled()
      expect(host.textContent).toContain('Escribe el monto')
    })
  })

  describe('the page', () => {
    let host, app
    beforeEach(() => {
      state3.call.mockReset()
      state3.query = {}
      host = document.createElement('div')
      document.body.appendChild(host)
    })
    afterEach(() => {
      app?.unmount()
      host.remove()
    })

    it('shows the totals, a row per transfer and what lacks a sale', async () => {
      state3.call.mockImplementation(async (method) => {
        if (method.endsWith('.inicio')) return SETUP
        if (method.endsWith('.lista'))
          return {
            filas: [
              {
                name: 'TRF-1',
                estado: 'Arrived',
                monto: 2290,
                fecha: '2026-11-17',
                hora: '16:02',
                ordenante: 'MARCO ANTONIO PONCE VALDEZ',
                banco_emisor: 'Mercado Pago W',
                cuenta: SETUP.cuentas[0],
                venta: null,
                propia: true,
                sin_venta: false,
                revisada_por: '',
              },
              {
                name: 'TRF-2',
                estado: 'Arrived',
                monto: 150.1,
                fecha: '2026-11-17',
                hora: '13:24',
                ordenante: 'JOEL EDUARDO MEDINA LOPEZ',
                banco_emisor: 'BANAMEX',
                cuenta: SETUP.cuentas[0],
                venta: null,
                propia: false,
                sin_venta: true,
                revisada_por: 'Tere',
              },
              {
                name: 'TRF-3',
                estado: 'Searching',
                monto: 500,
                fecha: '2026-11-17',
                hora: '17:40',
                ordenante: '',
                banco_emisor: 'BANAMEX',
                cuenta: SETUP.cuentas[0],
                venta: null,
                revisada_por: 'Tere',
              },
            ],
            resumen: {
              llegaron: 2,
              llegaron_total: 2440.1,
              buscando: 1,
              no_coinciden: 0,
              no_aparecen: 0,
              sin_venta: 1,
              sin_venta_total: 150.1,
              propias: 1,
            },
            ve_todas: true,
            currency: 'MXN',
          }
        throw new Error(method)
      })
      app = createApp({ render: () => h(Transferencias) })
      app.mount(host)
      await flush()
      expect(host.querySelector('h1').textContent).toBe('Transferencias')
      const resumen = host.querySelector(
        '[data-transferencias-resumen]',
      ).textContent
      expect(resumen).toContain('$2,440.10')
      expect(resumen).toContain('1 sin cobrar')
      const rows = host.querySelectorAll('[data-transferencia-fila]')
      expect(rows).toHaveLength(3)
      expect(rows[0].textContent).toContain('Entre tus cuentas')
      expect(rows[1].textContent).toContain('Joel Eduardo Medina Lopez')
      expect(rows[1].textContent).toContain('Sin venta')
      expect(rows[2].textContent).toContain('Aún sin nombre')
      expect(rows[2].textContent).toContain('Buscando')
      const lista = state3.call.mock.calls.find(([m]) =>
        m.endsWith('.lista'),
      )[1]
      expect(lista.desde).toBe(lista.hasta)
    })

    it('three deposit choices answer on their cards at once, save one by one and make one deposits read; a refusal outlives it', async () => {
      state3.query = { ver: 'depositos' }
      const deposito = (n) => ({
        name: `DEP-2026-0000${n}`,
        estado: 'Por revisar',
        monto: 100 * n,
        moneda: 'MXN',
        fecha: '2026-12-18',
        banco: 'BBVA Débito',
        cliente: { customer: '', nombre: '' },
        candidatos: [],
        puede_decidir: true,
      })
      const answers = []
      state3.call.mockImplementation((method, args) => {
        if (method.endsWith('transferencias.inicio'))
          return Promise.resolve(SETUP)
        if (method.endsWith('transferencias.lista'))
          return Promise.resolve({
            filas: [],
            resumen: {
              llegaron: 0,
              llegaron_total: 0,
              buscando: 0,
              no_coinciden: 0,
              no_aparecen: 0,
              sin_venta: 0,
              sin_venta_total: 0,
              propias: 0,
            },
            ve_todas: true,
            currency: 'MXN',
          })
        if (method.endsWith('depositos.api.lista'))
          return Promise.resolve({
            filas: [1, 2, 3].map(deposito),
            por_revisar: 3,
            puede_reglas: true,
          })
        if (method.endsWith('depositos.api.no_es'))
          return new Promise((resolve, refuse) =>
            answers.push(() =>
              args.name.endsWith('3')
                ? refuse(
                    Object.assign(new Error('ValidationError'), {
                      exc_type: 'ValidationError',
                      messages: [
                        'Este depósito ya se decidió (Aplicado por regla).',
                      ],
                    }),
                  )
                : resolve({
                    ...deposito(Number(args.name.slice(-1))),
                    estado: 'No es de un cliente',
                    puede_decidir: false,
                  }),
            ),
          )
        return Promise.reject(new Error(method))
      })
      app = createApp({ render: () => h(Transferencias) })
      app.mount(host)
      await vi.waitFor(() =>
        expect(host.querySelectorAll('[data-deposito-no-es]')).toHaveLength(3),
      )
      const count = (end) =>
        state3.call.mock.calls.filter(([m]) => m.endsWith(end)).length
      const reads = count('depositos.api.lista')
      for (const button of host.querySelectorAll('[data-deposito-no-es]'))
        button.click()
      await flush()
      expect(
        [...host.querySelectorAll('[data-deposito-estado]')].map(
          (c) => c.textContent,
        ),
      ).toEqual(['Guardando', 'Guardando', 'Guardando'])
      // one write at a time
      expect(count('.no_es')).toBe(1)
      for (let i = 0; i < 3; i++) {
        await vi.waitFor(() => expect(answers).toHaveLength(1))
        answers.shift()()
        await flush()
      }
      await vi.waitFor(() =>
        expect(count('depositos.api.lista')).toBe(reads + 1),
      )
      await new Promise((r) => setTimeout(r, 30))
      expect(count('.no_es')).toBe(3)
      expect(count('depositos.api.lista')).toBe(reads + 1)
      // the read after the run brings the refused one back as it was: its reason stays
      const third = host.querySelector('[data-deposito-card="DEP-2026-00003"]')
      expect(third.querySelector('[role="alert"]').textContent).toContain(
        'ya se decidió',
      )
      expect(third.querySelector('[data-deposito-no-es]')).not.toBeNull()
    })

    it('a page left before the read after a run reads no deposits', async () => {
      state3.query = { ver: 'depositos' }
      const deposito = {
        name: 'DEP-2026-00001',
        estado: 'Por revisar',
        monto: 100,
        moneda: 'MXN',
        fecha: '2026-12-18',
        banco: 'BBVA Débito',
        cliente: { customer: '', nombre: '' },
        candidatos: [],
        puede_decidir: true,
      }
      let answer
      state3.call.mockImplementation((method) => {
        if (method.endsWith('transferencias.inicio'))
          return Promise.resolve(SETUP)
        if (method.endsWith('transferencias.lista'))
          return Promise.resolve({ filas: [], resumen: {}, ve_todas: true })
        if (method.endsWith('depositos.api.lista'))
          return Promise.resolve({ filas: [deposito], por_revisar: 1 })
        if (method.endsWith('depositos.api.no_es'))
          return new Promise((r) => (answer = r))
        return Promise.reject(new Error(method))
      })
      app = createApp({ render: () => h(Transferencias) })
      app.mount(host)
      await vi.waitFor(() =>
        expect(host.querySelector('[data-deposito-no-es]')).not.toBeNull(),
      )
      const reads = () =>
        state3.call.mock.calls.filter(([m]) =>
          m.endsWith('depositos.api.lista'),
        ).length
      const before = reads()
      host.querySelector('[data-deposito-no-es]').click()
      await vi.waitFor(() => expect(answer).toBeTypeOf('function'))
      answer({
        ...deposito,
        estado: 'No es de un cliente',
        puede_decidir: false,
      })
      await flush()
      app.unmount()
      app = null
      await new Promise((r) => setTimeout(r, 30))
      expect(reads()).toBe(before)
    })
  })

  describe('the settings sheet', () => {
    let host, app
    const CARD = '4000000000000002'
    const conTarjeta = {
      ...SETUP,
      cuentas: [
        {
          ...SETUP.cuentas[0],
          en_caja: ['Transferencia'],
          tarjetas: ['•0002'],
          tarjetas_completas: [CARD],
        },
      ],
      linea_actual: 'Ventas',
    }
    beforeEach(() => {
      state3.call.mockReset()
      state3.call.mockResolvedValue(conTarjeta)
      host = document.createElement('div')
      document.body.appendChild(host)
      app = createApp({
        render: () =>
          h(TransferenciasAjustesSheet, { open: true, setup: conTarjeta }),
      })
      app.mount(host)
    })
    afterEach(() => {
      app?.unmount()
      host.remove()
    })

    it('adds a card to the account with the ones it has, checked before it is sent', async () => {
      expect(
        host.querySelector('[data-ajustes-tarjeta]').textContent,
      ).toContain('•0002')
      host.querySelector('[data-ajustes-nueva-tarjeta]').click()
      await flush()
      const input = host.querySelector('[data-ajustes-tarjeta-input]')
      input.value = '4000 0000 0000 0003'
      input.dispatchEvent(new Event('input'))
      await flush()
      expect(
        host.querySelector('[data-ajustes-guardar-tarjeta]').disabled,
      ).toBe(true)
      input.value = '5555 5555 5555 4444'
      input.dispatchEvent(new Event('input'))
      await flush()
      host.querySelector('[data-ajustes-guardar-tarjeta]').click()
      await flush()
      expect(state3.call).toHaveBeenCalledWith(
        'doco.workspaces.transferencias.guardar_tarjetas',
        {
          bank_account: 'BBVA Debito',
          numeros: JSON.stringify([CARD, '5555555555554444']),
        },
      )
    })

    it('takes a card off in two taps', async () => {
      host.querySelector('[data-ajustes-tarjeta] button').click()
      await flush()
      expect(state3.call).not.toHaveBeenCalled()
      host.querySelector('[data-ajustes-quitar-tarjeta]').click()
      await flush()
      expect(state3.call).toHaveBeenCalledWith(
        'doco.workspaces.transferencias.guardar_tarjetas',
        { bank_account: 'BBVA Debito', numeros: '[]' },
      )
    })

    it('shows the lines that read payment proofs, not a WhatsApp line of its own', async () => {
      expect(host.querySelectorAll('[data-ajustes-linea]')).toHaveLength(0)
      expect(host.querySelector('[data-ajustes-whatsapp]')).toBeNull()
    })
  })

  describe('a check that stops', () => {
    let host, app
    beforeEach(() => {
      state3.call.mockReset()
      host = document.createElement('div')
      document.body.appendChild(host)
      vi.useFakeTimers({
        toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'],
      })
    })
    afterEach(() => {
      app?.unmount()
      host.remove()
      vi.useRealTimers()
    })

    it('stops following a check the server says is gone', async () => {
      state3.call.mockImplementation(async (method) => {
        if (method.endsWith('.revisar')) return check()
        if (method.endsWith('.ver'))
          throw Object.assign(new Error('gone'), {
            exc_type: 'DoesNotExistError',
          })
        throw new Error(method)
      })
      app = createApp({
        render: () =>
          h(RevisarTransferenciaSheet, { open: true, setup: SETUP }),
      })
      app.mount(host)
      await flush()
      const monto = host.querySelector('[data-revisar-monto]')
      monto.value = '500'
      monto.dispatchEvent(new Event('input'))
      host.querySelector('[data-revisar-banco="40002"]').click()
      const clave = host.querySelector('[data-revisar-clave]')
      clave.value = 'MBAN01'
      clave.dispatchEvent(new Event('input'))
      await flush()
      host.querySelector('[data-revisar-enviar]').click()
      await flush()
      for (let i = 0; i < 20; i++) {
        vi.advanceTimersByTime(60_000)
        await flush()
      }
      const asked = state3.call.mock.calls.filter(([m]) => m.endsWith('.ver'))
      expect(asked).toHaveLength(1)
    })

    it('corrects a wrong tracking key in place and searches again', async () => {
      const stopped = check({
        estado: 'Not found',
        motivo: 'No se puede buscar en Banxico.',
        puede_corregir: true,
        puede_reintentar: true,
      })
      state3.call.mockImplementation(async (method, args) => {
        if (method.endsWith('.ver')) return stopped
        if (method.endsWith('.corregir'))
          return check({
            clave_rastreo: args.clave_rastreo,
            puede_corregir: false,
          })
        throw new Error(method)
      })
      app = createApp({
        render: () =>
          h(TransferenciaSheet, { open: true, name: 'TRF-2026-00001' }),
      })
      app.mount(host)
      await flush()
      host.querySelector('[data-transferencia-corregir]').click()
      await flush()
      const input = host.querySelector('[data-transferencia-clave-nueva]')
      input.value = 'MBAN 0100 2611170099'
      input.dispatchEvent(new Event('input'))
      await flush()
      host.querySelector('[data-transferencia-corregir-enviar]').click()
      await flush()
      expect(state3.call).toHaveBeenCalledWith(
        'doco.workspaces.transferencias.corregir',
        { name: 'TRF-2026-00001', clave_rastreo: 'MBAN01002611170099' },
      )
      expect(
        host.querySelector('[data-transferencia-corregir-form]'),
      ).toBeNull()
    })
  })
})
