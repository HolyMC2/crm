// The buying loop in the shell: the suggested levels the owner ticks and saves,
// the floor's lines, the asks without stock and the bot's drafts the seller
// confirms, the settings and budgets as the server takes them, the Compras ›
// Hoy board (its tiles, «Armar pedido» opening Surtido at the tap), the chat's
// «No lo tenía», what answers at the tap (a level, «Usar», a lost sale's
// decision, «Armar pedido») and what a refusal brings back, and every string of
// these screens in es-MX.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const state = vi.hoisted(() => ({
  api: vi.fn(),
  route: null,
  router: null,
  toast: null,
  boot: null,
}))
vi.mock('vue-router', async () => {
  const { reactive } = await import('vue')
  state.route = reactive({ name: 'CompraHoy', params: {}, query: {} })
  state.router = { push: vi.fn(), replace: vi.fn(), back: vi.fn() }
  return {
    RouterLink: {
      props: ['to'],
      setup:
        (_p, { slots }) =>
        () =>
          h('a', slots.default?.()),
    },
    useRoute: () => state.route,
    useRouter: () => state.router,
  }
})
vi.mock('@/composables/breakpoint', async () => {
  const { ref } = await import('vue')
  return { isMobile: ref(true) }
})
vi.mock('@/composables/muelleShell', async () => {
  const { ref } = await import('vue')
  state.boot = ref(null)
  return { shellBoot: state.boot }
})
vi.mock('frappe-ui', async () => {
  const { h } = await import('vue')
  state.toast = {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    dismiss: vi.fn(),
  }
  return {
    Button: {
      props: ['label', 'variant', 'loading', 'disabled'],
      emits: ['click'],
      setup:
        (props, { emit, slots }) =>
        () =>
          h(
            'button',
            { disabled: props.disabled, onClick: () => emit('click') },
            props.label || slots.default?.(),
          ),
    },
    Dropdown: {
      props: ['options', 'align'],
      setup:
        (_p, { slots }) =>
        () =>
          h('div', slots.default?.()),
    },
    FormControl: { render: () => null },
    toast: state.toast,
  }
})
vi.mock('@/components/ui', async () => {
  const { h } = await import('vue')
  const slot =
    (tag) =>
    (_p, { slots }) =>
    () =>
      h(tag, slots.default?.())
  return {
    AppBar: { props: ['title'], setup: (p) => () => h('header', p.title) },
    BottomSheet: {
      props: ['open', 'title'],
      setup:
        (p, { slots }) =>
        () =>
          p.open
            ? h('div', { 'data-sheet': p.title }, slots.default?.())
            : null,
    },
    EmptyState: {
      props: ['title', 'message', 'action'],
      emits: ['action'],
      setup:
        (p, { emit }) =>
        () =>
          h('div', { 'data-empty': '' }, [
            p.title,
            p.action
              ? h('button', { onClick: () => emit('action') }, p.action)
              : null,
          ]),
    },
    KpiGrid: { setup: slot('div') },
    KpiTile: {
      props: ['label', 'value', 'hint', 'tone'],
      setup: (p) => () =>
        h(
          'div',
          { 'data-tile': p.label, 'data-tone': p.tone },
          `${p.label}: ${p.value} ${p.hint}`,
        ),
    },
    Fab: { render: () => null },
    Segmented: { render: () => null },
    StatusChip: {
      props: ['label'],
      setup: (p) => () => h('span', { 'data-status': p.label }, p.label),
    },
    chipClass: () => 'chip',
  }
})
vi.mock('@/components/assistant/assistantDoor', async () => {
  const { ref } = await import('vue')
  return { assistantOn: ref(false), loadAssistant: vi.fn() }
})
// loaded with defineAsyncComponent: the flag makes Vue take its default export
vi.mock('@/components/compras/LostSaleSheet.vue', () => ({
  __esModule: true,
  default: {
    props: ['open', 'channel', 'referenceDoctype', 'referenceName'],
    setup: (p) => () =>
      p.open
        ? h('div', { 'data-lost-sheet': p.channel }, p.referenceName)
        : null,
  },
}))
vi.mock('@/components/compras/ComprasPicker.vue', () => ({
  default: { render: () => null },
}))
vi.mock('@/composables/useCompras', async (importOriginal) => {
  const actual = await importOriginal()
  return { ...actual, comprasApi: (...args) => state.api(...args) }
})

import {
  applyPayload,
  boardAlerts,
  budgetUse,
  cajones,
  leadRows,
  mixText,
  moveLines,
  pickable,
  priceChangeRows,
  pricesQuery,
  settingsPayload,
  splitDrafts,
  suggestionKey,
  tonesText,
} from '@/utils/comprasLoop'
import NivelesSugerencias from '@/components/compras/niveles/NivelesSugerencias.vue'
import NivelesPerdidas from '@/components/compras/niveles/NivelesPerdidas.vue'
import NivelesPiso from '@/components/compras/niveles/NivelesPiso.vue'
import InboxLostSales, {
  UNDO_MS,
} from '@/components/doco/inbox/InboxLostSales.vue'
import CompraHoy from '@/pages/CompraHoy.vue'
import CompraNiveles from '@/pages/CompraNiveles.vue'
import { builds } from '@/composables/useArmarPedido'

const here = dirname(fileURLToPath(import.meta.url))
const ip12 = {
  item_group: 'Fundas',
  model: 'iPhone 12',
  warehouse: '',
  sold: 12,
  lost: 2,
  per_week: 1.75,
  target_qty: 7,
  min_qty: 4,
  mix: [
    { tone: 'Oscuros', share: 60 },
    { tone: 'Vivos', share: 40 },
  ],
  current: null,
  change: 'nuevo',
  can_apply: true,
}
const a15 = { ...ip12, model: 'Samsung A15', change: 'igual' }
const s23 = { ...ip12, model: 'Samsung S23', change: 'subir', can_apply: false }

describe('the loop’s pure parts', () => {
  it('ticks only a level that changes and the owner may save', () => {
    expect(pickable([ip12, a15, s23])).toEqual([ip12])
    expect(suggestionKey(ip12)).toBe('Fundas|iPhone 12|')
  })

  it('saves the picked suggestions with their mix, nothing else', () => {
    const rows = JSON.parse(
      applyPayload(
        [ip12, a15],
        new Set([suggestionKey(ip12), suggestionKey(a15)]),
      ),
    )
    expect(rows).toEqual([
      {
        item_group: 'Fundas',
        model: 'iPhone 12',
        warehouse: '',
        target_qty: 7,
        min_qty: 4,
        mix: ip12.mix,
      },
    ])
  })

  it('says the mix and the tones in the shop’s words', () => {
    expect(mixText(ip12.mix)).toBe('60 % Oscuros, 40 % Vivos')
    expect(
      tonesText([
        { tone: 'Oscuros', buy: 2 },
        { tone: 'Vivos', buy: 0 },
      ]),
    ).toBe('2 Oscuros')
    expect(tonesText({ Oscuros: 1, Vivos: 3 })).toBe('1 Oscuros, 3 Vivos')
  })

  it('opens Precios on the codes of a surplus row and comes back', () => {
    expect(pricesQuery({ items: ['A', 'B'] })).toEqual({
      codigos: 'A,B',
      return_to: '/crm/compras/niveles?ver=piso',
    })
  })

  it('sends a move’s lines with pieces only, and visits each cajón once', () => {
    expect(
      JSON.parse(
        moveLines([
          { item: 'F-1', qty: 2, bin: 'C1' },
          { item: 'F-2', qty: 0 },
        ]),
      ),
    ).toEqual([{ item: 'F-1', qty: 2, bin: 'C1' }])
    expect(
      cajones([{ cajon: 'C1' }, { cajon: 'C2' }, { cajon: 'C1' }, {}]),
    ).toEqual(['C1', 'C2'])
  })

  it('keeps the bot’s drafts apart from what counts', () => {
    const got = splitDrafts([
      { name: 'VP-1', status: 'Borrador' },
      { name: 'VP-2', status: 'Confirmada' },
    ])
    expect(got.drafts.map((r) => r.name)).toEqual(['VP-1'])
    expect(got.confirmed.map((r) => r.name)).toEqual(['VP-2'])
  })

  it('measures a budget’s month', () => {
    expect(budgetUse({ amount: 1000, committed: 250 })).toEqual({
      pct: 25,
      spent: false,
      left: 750,
    })
    expect(budgetUse({ amount: 1000, committed: 1200 }).spent).toBe(true)
    expect(budgetUse({ amount: 0, committed: 10 }).pct).toBeNull()
  })

  it('gives a tile only to what the person may read', () => {
    const tiles = boardAlerts({
      levels: 4,
      met: 3,
      orders: { count: 2, late: 1 },
      arrivals: null,
      bills: { count: 1, overdue: 0 },
      lost: { qty: 0 },
    })
    expect(tiles.map((t) => [t.key, t.urgent])).toEqual([
      ['levels', true],
      ['orders', true],
      ['bills', false],
      ['lost', false],
    ])
  })

  it('edits only the owner’s own delivery days', () => {
    expect(
      leadRows([
        { supplier: 'S1', days: 5, source: 'proveedor' },
        {
          supplier: 'S2',
          label: 'Accesorios',
          days: 9,
          source: 'medido',
          samples: 3,
        },
      ]).map((r) => [r.label, r.own]),
    ).toEqual([
      ['S1', '5'],
      ['Accesorios', ''],
    ])
  })

  it('sends the settings it has and the displays with a store', () => {
    const got = settingsPayload(
      {
        suggest_weeks: '6',
        order_cycle_days: '',
        review_enabled: false,
        review_weekday: 'Lunes',
        review_hour: 9,
      },
      [
        { display: 'Mostrador', backroom: 'Bodega' },
        { display: '', backroom: '' },
      ],
    )
    expect(JSON.parse(got.values)).toEqual({
      review_enabled: 0,
      suggest_weeks: 6,
      review_hour: 9,
      review_weekday: 'Lunes',
    })
    expect(JSON.parse(got.exhibitions)).toEqual([
      { display: 'Mostrador', backroom: 'Bodega' },
    ])
  })

  it('names the model a price change prices', () => {
    const low = [
      { model: 'iPhone 12', offers: [{ catalog: 'CAT-1', code: 'f12 ' }] },
    ]
    expect(
      priceChangeRows([{ catalog: 'CAT-1', code: 'F12', kind: 'up' }], low)[0]
        .model,
    ).toBe('iPhone 12')
  })
})

let app = null
let root = null
async function flush() {
  for (let i = 0; i < 6; i++) {
    await Promise.resolve()
    await nextTick()
  }
  if (vi.isFakeTimers()) await vi.advanceTimersByTimeAsync(0)
  else await new Promise((r) => setTimeout(r, 0))
  await nextTick()
}
async function mount(component, props = {}) {
  root = document.createElement('div')
  document.body.appendChild(root)
  app = createApp({ render: () => h(component, props) })
  app.config.globalProperties.__ = globalThis.__
  app.mount(root)
  await flush()
  return root
}
function button(text) {
  return [...root.querySelectorAll('button')].find(
    (b) => b.textContent.trim() === text,
  )
}
function calls(method) {
  return state.api.mock.calls.filter(([m]) => m.endsWith(method))
}
// a write whose answer never came (comprasApi's offline rejection)
const lostAnswer = () =>
  Object.assign(new Error('Sin conexión.'), { offline: true })

beforeEach(() => {
  state.api.mockReset()
  state.router.push.mockReset()
  state.toast.success.mockReset()
  state.toast.error.mockReset()
  state.toast.dismiss.mockReset()
  state.boot.value = null
})
afterEach(() => {
  app?.unmount()
  root?.remove()
  app = root = null
})

describe('Niveles › Sugerencias', () => {
  it('ticks what changes and «Use» saves only those', async () => {
    state.api.mockImplementation(async (method) => {
      if (method.endsWith('.suggestions'))
        return {
          groups: [
            {
              item_group: 'Fundas',
              weeks: 8,
              cycle: 14,
              lead: { days: 7, source: 'medido' },
            },
          ],
          rows: [ip12, a15],
          owner: true,
        }
      return { saved: [{ name: 'NS-1' }] }
    })
    await mount(NivelesSugerencias)
    expect(root.textContent).toContain('iPhone 12')
    expect(root.textContent).toContain('Fill up to 7, order below 4')
    expect(root.querySelectorAll('input[type=checkbox]').length).toBe(1)
    button('Use 1').click()
    await flush()
    const [[, args]] = calls('.suggestions_apply')
    expect(JSON.parse(args.rows).map((r) => r.model)).toEqual(['iPhone 12'])
  })

  describe('«Use» at the tap', () => {
    const three = [
      ip12,
      { ...ip12, model: 'Moto G15', change: 'subir' },
      { ...ip12, model: 'Redmi 13', change: 'bajar' },
    ]
    const sugerencias = () => ({
      groups: [],
      rows: three,
      owner: true,
    })
    const boxes = () => [...root.querySelectorAll('input[type=checkbox]')]
    const tick = async () => {
      await vi.advanceTimersByTimeAsync(0)
      await nextTick()
    }
    afterEach(() => vi.useRealTimers())

    it('shows each used level at once and reads the list once after three taps', async () => {
      const answers = []
      state.api.mockImplementation((method) =>
        method.endsWith('.suggestions')
          ? Promise.resolve(sugerencias())
          : new Promise((resolve) => answers.push(resolve)),
      )
      await mount(NivelesSugerencias)
      vi.useFakeTimers()
      const rowOf = (model) =>
        [...root.querySelectorAll('li')].find((li) =>
          li.textContent.includes(model),
        )
      const pick = (model, on) => {
        const box = rowOf(model).querySelector('input[type=checkbox]')
        box.checked = on
        box.dispatchEvent(new Event('change'))
      }
      // each tick lets the checkbox's model catch up before the next one
      pick('Moto G15', false)
      await tick()
      pick('Redmi 13', false)
      await tick()
      for (const model of ['iPhone 12', 'Moto G15', 'Redmi 13']) {
        pick(model, true)
        await tick()
        button('Use 1').click()
        await nextTick()
        // the answer has not come: the row already reads as saved
        expect(rowOf(model).querySelector('input[type=checkbox]')).toBeNull()
        expect(rowOf(model).textContent).toContain('Saving…')
      }
      // one write at a time, behind each other
      expect(calls('.suggestions_apply')).toHaveLength(1)
      for (let i = 0; i < 3; i++) {
        answers[i]({ saved: [{ name: `NS-${i}` }], rows: [] })
        await tick()
      }
      expect(calls('.suggestions_apply')).toHaveLength(3)
      expect(root.textContent).not.toContain('Saving…')
      // the rows are the answer: no toast says it again
      expect(state.toast.success).not.toHaveBeenCalled()
      expect(calls('.suggestions')).toHaveLength(1)
      await vi.advanceTimersByTimeAsync(1000)
      expect(calls('.suggestions')).toHaveLength(2)
    })

    it('a refusal ticks them again and says why', async () => {
      state.api.mockImplementation((method) =>
        method.endsWith('.suggestions')
          ? Promise.resolve(sugerencias())
          : Promise.reject(new Error('Solo el dueño cambia los niveles.')),
      )
      await mount(NivelesSugerencias)
      button('Use 3').click()
      await flush()
      expect(boxes().filter((b) => b.checked)).toHaveLength(3)
      expect(root.querySelector('[role=alert]').textContent).toContain(
        'Solo el dueño cambia los niveles.',
      )
      expect(root.textContent).not.toContain('Saving…')
    })

    it('a lost answer sends «Use» again, and nothing is refused', async () => {
      let tries = 0
      state.api.mockImplementation((method) => {
        if (method.endsWith('.suggestions'))
          return Promise.resolve(sugerencias())
        return ++tries === 1
          ? Promise.reject(lostAnswer())
          : Promise.resolve({ saved: [], rows: [] })
      })
      await mount(NivelesSugerencias)
      vi.useFakeTimers()
      button('Use 3').click()
      await tick()
      expect(calls('.suggestions_apply')).toHaveLength(1)
      await vi.advanceTimersByTimeAsync(1500)
      expect(calls('.suggestions_apply')).toHaveLength(2)
      expect(root.querySelector('[role=alert]')).toBeNull()
    })

    it('the reason goes once a read shows the levels in use', async () => {
      const used = () => ({
        ...sugerencias(),
        rows: three.map((r) => ({
          ...r,
          change: 'igual',
          current: { target_qty: r.target_qty, min_qty: r.min_qty },
        })),
      })
      let saved = false
      state.api.mockImplementation((method) => {
        if (method.endsWith('.suggestions'))
          return Promise.resolve(saved ? used() : sugerencias())
        saved = true
        return Promise.reject(lostAnswer())
      })
      await mount(NivelesSugerencias)
      vi.useFakeTimers()
      button('Use 3').click()
      await vi.advanceTimersByTimeAsync(1500 + 3000 + 6000)
      expect(root.querySelector('[role=alert]').textContent).toContain(
        'Sin conexión.',
      )
      // the read after the run: the levels were saved after all
      await vi.advanceTimersByTimeAsync(1000)
      expect(calls('.suggestions')).toHaveLength(2)
      expect(root.querySelector('[role=alert]')).toBeNull()
    })

    it('a refusal after the section left is a toast', async () => {
      let refuse
      state.api.mockImplementation((method) =>
        method.endsWith('.suggestions')
          ? Promise.resolve(sugerencias())
          : new Promise((_, reject) => (refuse = reject)),
      )
      await mount(NivelesSugerencias)
      vi.useFakeTimers()
      button('Use 3').click()
      await nextTick()
      app.unmount()
      app = null
      refuse(new Error('Solo el dueño cambia los niveles.'))
      await tick()
      expect(state.toast.error).toHaveBeenCalledWith(
        'iPhone 12, Moto G15, Redmi 13: Solo el dueño cambia los niveles.',
      )
      // the section has gone: no read after the run
      await vi.advanceTimersByTimeAsync(1000)
      expect(calls('.suggestions')).toHaveLength(1)
    })
  })

  it('tells a non-owner who uses them', async () => {
    state.api.mockResolvedValue({ groups: [], rows: [ip12], owner: false })
    await mount(NivelesSugerencias)
    expect(root.querySelector('input[type=checkbox]')).toBeNull()
    expect(root.textContent).toContain('The owner uses the suggestions.')
  })
})

describe('Niveles › Perdidas', () => {
  it('shows the bot’s drafts to confirm', async () => {
    state.api.mockImplementation(async (method) =>
      method.endsWith('.lost')
        ? {
            rows: [
              {
                name: 'VP-1',
                title: 'Fundas · iPhone 12 · Rosa · 2',
                status: 'Borrador',
                qty: 2,
              },
              {
                name: 'VP-2',
                title: 'Micas · A15 · 1',
                status: 'Confirmada',
                qty: 1,
              },
            ],
            by_model: [{ model: 'A15', qty: 1, tones: {}, last: '' }],
            days: 90,
          }
        : {},
    )
    await mount(NivelesPerdidas)
    expect(root.textContent).toContain('Noted by the assistant')
    expect(root.textContent).toContain('1 asked')
    button('Confirm').click()
    await flush()
    expect(calls('ventas_perdidas.confirm')[0][1]).toEqual({ name: 'VP-1' })
  })
})

describe('Niveles › Perdidas at the tap', () => {
  const lost = () => ({
    rows: [
      {
        name: 'VP-1',
        title: 'Fundas · iPhone 12 · Rosa · 2',
        status: 'Borrador',
        qty: 2,
      },
    ],
    by_model: [],
    days: 90,
  })
  const drafts = () => root.querySelector('[data-testid=perdidas-borradores]')

  it('a confirmed draft leaves the drafts before its answer comes', async () => {
    let answer
    state.api.mockImplementation((method) =>
      method.endsWith('.lost')
        ? Promise.resolve(lost())
        : new Promise((resolve) => (answer = resolve)),
    )
    await mount(NivelesPerdidas)
    button('Confirm').click()
    await nextTick()
    expect(drafts()).toBeNull()
    expect(root.textContent).toContain('Fundas · iPhone 12 · Rosa · 2')
    answer({})
    await flush()
    expect(calls('ventas_perdidas.confirm')[0][1]).toEqual({ name: 'VP-1' })
    // the draft leaving is the answer: no toast says it again
    expect(state.toast.success).not.toHaveBeenCalled()
  })

  it('a refused decision brings the draft back with the reason', async () => {
    state.api.mockImplementation((method) =>
      method.endsWith('.lost')
        ? Promise.resolve(lost())
        : Promise.reject(new Error('Esa venta perdida ya está confirmada.')),
    )
    await mount(NivelesPerdidas)
    button('Discard').click()
    await flush()
    expect(drafts().textContent).toContain('Fundas · iPhone 12 · Rosa · 2')
    expect(drafts().querySelector('[role=alert]').textContent).toBe(
      'Esa venta perdida ya está confirmada.',
    )
  })

  it('a refusal after the section left is a toast naming the draft', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      let refuse
      state.api.mockImplementation((method) =>
        method.endsWith('.lost')
          ? Promise.resolve(lost())
          : new Promise((_, reject) => (refuse = reject)),
      )
      await mount(NivelesPerdidas)
      button('Discard').click()
      await nextTick()
      app.unmount()
      app = null
      refuse(new Error('Esa venta perdida ya está confirmada.'))
      await flush()
      expect(state.toast.error).toHaveBeenCalledWith(
        'Fundas · iPhone 12 · Rosa · 2: Esa venta perdida ya está confirmada.',
      )
      // the read after the run is not asked for a section that left
      await vi.advanceTimersByTimeAsync(1100)
      expect(calls('.lost')).toHaveLength(1)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('Niveles › Piso at the tap', () => {
  const floor = () => ({
    surplus: [],
    transfers: [
      {
        model: 'iPhone 12',
        qty: 2,
        source: 'Bodega',
        target: 'Centro',
        lines: [{ item: 'F12-N', qty: 2, colour: 'Negro' }],
      },
    ],
    display: [],
    counts: [],
    exhibitions: [],
    scanner: true,
    owner: true,
    surplus_days: 60,
  })
  const moves = () => root.querySelector('[data-testid=niveles-mover]')

  it('a move reads «Creando…» at the tap, then «En Escáner»', async () => {
    let answer
    state.api.mockImplementation((method) =>
      method.endsWith('.floor')
        ? Promise.resolve(floor())
        : new Promise((resolve) => (answer = resolve)),
    )
    await mount(NivelesPiso)
    button('Create transfer').click()
    await nextTick()
    expect(moves().querySelector('[data-status]').textContent).toBe('Creating…')
    expect(button('Create transfer')).toBeUndefined()
    answer({ task: 'TASK-1' })
    await flush()
    expect(moves().querySelector('[data-status]').textContent).toBe(
      'In Escáner',
    )
    // the chip is the answer: no toast says it again
    expect(state.toast.success).not.toHaveBeenCalled()
    expect(calls('.floor')).toHaveLength(1)
  })

  it('a refused move brings its button back with the reason', async () => {
    let refuse
    state.api.mockImplementation((method) =>
      method.endsWith('.floor')
        ? Promise.resolve(floor())
        : new Promise((_, reject) => (refuse = reject)),
    )
    await mount(NivelesPiso)
    button('Create transfer').click()
    await nextTick()
    expect(button('Create transfer')).toBeUndefined()
    refuse(new Error('Escáner no tiene la tienda Bodega.'))
    await flush()
    expect(button('Create transfer')).toBeTruthy()
    expect(moves().querySelector('[role=alert]').textContent).toBe(
      'Escáner no tiene la tienda Bodega.',
    )
  })

  it('a move refused after the section left is a toast naming the model', async () => {
    let refuse
    state.api.mockImplementation((method) =>
      method.endsWith('.floor')
        ? Promise.resolve(floor())
        : new Promise((_, reject) => (refuse = reject)),
    )
    await mount(NivelesPiso)
    button('Create transfer').click()
    await nextTick()
    app.unmount()
    app = null
    refuse(new Error('Escáner no tiene la tienda Bodega.'))
    await flush()
    expect(state.toast.error).toHaveBeenCalledWith(
      'iPhone 12: Escáner no tiene la tienda Bodega.',
    )
  })

  describe('«Crear conteo»', () => {
    const counted = () => ({
      ...floor(),
      transfers: [],
      counts: [
        {
          model: 'iPhone 12',
          warehouse: 'Centro',
          item_group: 'Fundas',
          reason: 'Dice 3 y no se vende',
          items: ['F12-N'],
        },
      ],
    })
    const counts = () => root.querySelector('[data-testid=niveles-contar]')
    const sheet = () => root.querySelector('[data-sheet]')
    async function countIt(create) {
      state.api.mockImplementation((method) => {
        if (method.endsWith('.floor')) return Promise.resolve(counted())
        if (method.endsWith('.count_workers'))
          return Promise.resolve([
            { user: 'ana@example.test', full_name: 'Ana' },
          ])
        return create()
      })
      await mount(NivelesPiso)
      button('Count it').click()
      await flush()
      button('Create count').click()
      await nextTick()
    }

    it('closes its sheet at the tap and the row reads «Creando…», then «En Escáner»', async () => {
      let answer
      await countIt(() => new Promise((resolve) => (answer = resolve)))
      expect(sheet()).toBeNull()
      expect(counts().querySelector('[data-status]').textContent).toBe(
        'Creating…',
      )
      answer({ task: 'TASK-2' })
      await flush()
      expect(counts().querySelector('[data-status]').textContent).toBe(
        'In Escáner',
      )
      expect(calls('.count_create')[0][1]).toMatchObject({
        model: 'iPhone 12',
        warehouse: 'Centro',
        assignee: 'ana@example.test',
      })
      expect(calls('.floor')).toHaveLength(1)
    })

    it('a refused count opens its sheet again with the person and the reason', async () => {
      let refuse
      await countIt(() => new Promise((_, reject) => (refuse = reject)))
      expect(sheet()).toBeNull()
      refuse(new Error('Ana no cuenta en Centro.'))
      await flush()
      expect(sheet().querySelector('[role=alert]').textContent).toBe(
        'Ana no cuenta en Centro.',
      )
      expect(
        sheet().querySelector('[aria-pressed=true]').textContent.trim(),
      ).toBe('Ana')
      expect(counts().querySelector('[data-status]')).toBeNull()
    })
  })
})

describe('Niveles › a level saved at the tap', () => {
  const level = {
    level: 'NS-1',
    model: 'iPhone 12',
    level_model: 'iPhone 12',
    item_group: 'Fundas',
    have: 3,
    on: 3,
    incoming: 0,
    target: 10,
    min: 5,
    need: 7,
    mix: [],
    tones: [],
  }
  const levels = (row = level) => ({
    rows: [row],
    erp: [],
    tones: ['Oscuros', 'Vivos'],
    colours: [],
    groups: ['Fundas'],
    can_edit: true,
    owner: true,
  })
  const sheet = () => root.querySelector('[data-sheet]')
  async function save() {
    root.querySelector('[data-testid=niveles-list] button').click()
    await nextTick()
    sheet().querySelector('form').dispatchEvent(new Event('submit'))
    await nextTick()
  }

  beforeEach(() => {
    state.route.query = {}
  })

  it('the sheet closes and the level says it is saving until its answer', async () => {
    let answer
    state.api.mockImplementation((method) => {
      if (method.endsWith('.levels')) return Promise.resolve(levels())
      if (method.endsWith('.level_save'))
        return new Promise((resolve) => (answer = resolve))
      return Promise.resolve([])
    })
    await mount(CompraNiveles)
    await save()
    expect(sheet()).toBeNull()
    expect(root.querySelector('[data-nivel-guardando]')).not.toBeNull()
    answer({ name: 'NS-1', ...levels({ ...level, target: 12, need: 9 }) })
    await flush()
    expect(root.querySelector('[data-nivel-guardando]')).toBeNull()
    expect(root.textContent).toContain('3 of 12')
    expect(calls('.levels')).toHaveLength(1)
    // the row is the answer: no toast says it again
    expect(state.toast.success).not.toHaveBeenCalled()
  })

  it('a refused level opens its sheet again with the reason', async () => {
    let refuse
    state.api.mockImplementation((method) => {
      if (method.endsWith('.levels')) return Promise.resolve(levels())
      if (method.endsWith('.level_save'))
        return new Promise((_, reject) => (refuse = reject))
      return Promise.resolve([])
    })
    await mount(CompraNiveles)
    await save()
    expect(sheet()).toBeNull()
    refuse(new Error('Solo el dueño guarda niveles.'))
    await flush()
    expect(sheet().dataset.sheet).toBe('Change level')
    expect(sheet().querySelector('[role=alert]').textContent).toContain(
      'Solo el dueño guarda niveles.',
    )
    expect(root.querySelector('[data-nivel-guardando]')).toBeNull()
  })

  it('a lost answer saves the level again; it stays «guardando» meanwhile', async () => {
    let tries = 0
    state.api.mockImplementation((method) => {
      if (method.endsWith('.levels')) return Promise.resolve(levels())
      if (method.endsWith('.level_save'))
        return ++tries === 1
          ? Promise.reject(lostAnswer())
          : Promise.resolve({
              name: 'NS-1',
              ...levels({ ...level, target: 12 }),
            })
      return Promise.resolve([])
    })
    await mount(CompraNiveles)
    vi.useFakeTimers()
    try {
      await save()
      await vi.advanceTimersByTimeAsync(0)
      expect(sheet()).toBeNull()
      expect(root.querySelector('[data-nivel-guardando]')).not.toBeNull()
      await vi.advanceTimersByTimeAsync(1500)
      expect(calls('.level_save')).toHaveLength(2)
      expect(root.querySelector('[data-nivel-guardando]')).toBeNull()
      expect(root.textContent).toContain('3 of 12')
    } finally {
      vi.useRealTimers()
    }
  })

  it('a level refused after the page left is a toast naming it', async () => {
    let refuse
    state.api.mockImplementation((method) => {
      if (method.endsWith('.levels')) return Promise.resolve(levels())
      if (method.endsWith('.level_save'))
        return new Promise((_, reject) => (refuse = reject))
      return Promise.resolve([])
    })
    await mount(CompraNiveles)
    await save()
    app.unmount()
    app = null
    refuse(new Error('Solo el dueño guarda niveles.'))
    await flush()
    expect(state.toast.error).toHaveBeenCalledWith(
      'iPhone 12: Solo el dueño guarda niveles.',
    )
  })
})

describe('the chat’s «No lo tenía»', () => {
  it('is hidden for someone who may not record', async () => {
    state.api.mockRejectedValue(
      Object.assign(new Error('no'), {
        status: 403,
        exc_type: 'PermissionError',
      }),
    )
    await mount(InboxLostSales, { doctype: 'CRM Deal', name: 'CRM-DEAL-1' })
    expect(root.querySelector('[data-testid=inbox-lost-sales]')).toBeNull()
  })

  it('records from the chat with its deal', async () => {
    state.api.mockResolvedValue([])
    await mount(InboxLostSales, { doctype: 'CRM Deal', name: 'CRM-DEAL-1' })
    expect(calls('.drafts')[0][1]).toEqual({
      reference_doctype: 'CRM Deal',
      reference_name: 'CRM-DEAL-1',
    })
    button('We did not have it').click()
    await flush()
    const sheet = root.querySelector('[data-lost-sheet]')
    expect(sheet.dataset.lostSheet).toBe('WhatsApp')
    expect(sheet.textContent).toBe('CRM-DEAL-1')
  })

  describe('a draft decided at the tap', () => {
    const where = { doctype: 'CRM Deal', name: 'CRM-DEAL-1' }
    const draft = (name) => ({ name, title: `Funda ${name}` })
    afterEach(() => vi.useRealTimers())

    async function withDraft(name, answer) {
      state.api.mockImplementation(async (method, args) => {
        if (method.endsWith('.drafts')) return [draft(name)]
        return answer(method, args)
      })
      await mount(InboxLostSales, where)
      expect(root.textContent).toContain(`Funda ${name}`)
      vi.useFakeTimers()
    }

    it('leaves with «Deshacer» and goes to the server when the toast does, with no read after', async () => {
      await withDraft('VP-7', async () => ({ status: 'Confirmada' }))
      button('Confirm').click()
      await nextTick()
      expect(root.textContent).not.toContain('Funda VP-7')
      expect(calls('ventas_perdidas.confirm')).toHaveLength(0)
      expect(state.toast.success).toHaveBeenCalledWith(
        'Confirmed: it counts as demand',
        expect.objectContaining({
          duration: UNDO_MS,
          action: expect.objectContaining({ label: 'Undo' }),
        }),
      )
      await vi.advanceTimersByTimeAsync(UNDO_MS)
      expect(calls('ventas_perdidas.confirm')[0][1]).toEqual({ name: 'VP-7' })
      expect(calls('.drafts')).toHaveLength(1)
      expect(root.textContent).not.toContain('Funda VP-7')
    })

    it('«Deshacer» puts it back and sends nothing', async () => {
      await withDraft('VP-8', async () => ({ status: 'Descartada' }))
      button('Discard').click()
      await nextTick()
      expect(root.textContent).not.toContain('Funda VP-8')
      state.toast.success.mock.calls[0][1].action.onClick()
      await nextTick()
      expect(root.textContent).toContain('Funda VP-8')
      await vi.advanceTimersByTimeAsync(UNDO_MS)
      expect(calls('ventas_perdidas.discard')).toHaveLength(0)
    })

    it('the toast and its «Deshacer» leave with the decision', async () => {
      await withDraft('VP-10', async () => ({ status: 'Confirmada' }))
      state.toast.success.mockReturnValueOnce('toast-10')
      button('Confirm').click()
      await nextTick()
      expect(state.toast.dismiss).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(UNDO_MS)
      expect(calls('ventas_perdidas.confirm')).toHaveLength(1)
      expect(state.toast.dismiss).toHaveBeenCalledWith('toast-10')
    })

    it('leaving the page sends what waits at once, as a keepalive write, and its toast goes', async () => {
      await withDraft('VP-11', async () => ({ status: 'Descartada' }))
      state.toast.success.mockReturnValueOnce('toast-11')
      button('Discard').click()
      await nextTick()
      window.dispatchEvent(new Event('pagehide'))
      await nextTick()
      const [sent] = calls('ventas_perdidas.discard')
      expect(sent.slice(1)).toEqual([{ name: 'VP-11' }, { keepalive: true }])
      expect(state.toast.dismiss).toHaveBeenCalledWith('toast-11')
    })

    it('a refusal brings it back with the reason', async () => {
      await withDraft('VP-9', async () => {
        throw Object.assign(new Error('confirm'), {
          status: 417,
          exc_type: 'ValidationError',
          messages: ['Esa venta perdida ya está «Confirmada»; no cambia.'],
        })
      })
      button('Confirm').click()
      await nextTick()
      expect(root.textContent).not.toContain('Funda VP-9')
      await vi.advanceTimersByTimeAsync(UNDO_MS)
      await nextTick()
      expect(root.textContent).toContain('Funda VP-9')
      expect(root.querySelector('[role=alert]').textContent).toContain(
        'Esa venta perdida ya está «Confirmada»; no cambia.',
      )
    })
  })
})

describe('Compras › Hoy', () => {
  const board = {
    levels: 4,
    met: 3,
    money: 450,
    low: [
      {
        item_group: 'Fundas',
        model: 'iPhone 12',
        warehouse: '',
        need: 5,
        tones: [{ tone: 'Oscuros', buy: 3 }],
        offers: [
          { supplier: 'Accesorios', price: 90, catalog: 'CAT-1', code: 'F12' },
        ],
        cost: 450,
        priced: true,
        lost: 2,
      },
    ],
    nobody: [],
    suppliers: [
      {
        supplier: 'Accesorios',
        catalog: 'CAT-1',
        title: 'Fundas',
        models: 1,
        pieces: 5,
        money: 450,
      },
    ],
    cheaper: [],
    changes: [],
    budgets: [],
    orders: { count: 1, pending: 900, late: 1, oldest: [] },
    arrivals: null,
    bills: null,
    lost: { qty: 2, rows: 1 },
    month: { days: 6, start: '2026-11-01', groups: [] },
    cost_visible: false,
    owner: true,
  }

  it('puts what needs the owner in its tiles', async () => {
    state.api.mockResolvedValue(board)
    await mount(CompraHoy)
    const tiles = [...root.querySelectorAll('[data-tile]')].map(
      (t) => t.dataset.tile,
    )
    expect(tiles).toEqual(['Levels met', 'Open orders', 'Asked without stock'])
    expect(
      root.querySelector('[data-tile="Open orders"]').textContent,
    ).toContain('1 late')
    expect(root.textContent).toContain('5 short')
    // The plan lives in Gastos › Presupuesto: this board only links there.
    expect(root.querySelector('[data-testid="hoy-budgets-link"]')).toBeNull()
    expect(root.textContent).toContain('Gastos › Presupuesto')
  })

  it('links to the budget page for whoever reads the plan', async () => {
    state.boot.value = {
      modules: {
        gastos: { enabled: true, capabilities: { presupuesto: true } },
      },
    }
    state.api.mockResolvedValue({
      ...board,
      budgets: [
        { item_group: 'Fundas', amount: 1000, committed: 250, remaining: 750 },
      ],
    })
    await mount(CompraHoy)
    expect(root.querySelector('[data-testid="hoy-budgets-link"]')).toBeTruthy()
    expect(
      root.querySelector('[data-testid="hoy-budgets"]').textContent,
    ).toMatch(/250.* of .*1,000/)
  })

  it('«Build the order» opens Surtido at the tap while the draft is built', async () => {
    builds.clear()
    let answer
    state.api.mockImplementation((method) =>
      method.endsWith('.board')
        ? Promise.resolve(board)
        : new Promise((resolve) => (answer = resolve)),
    )
    await mount(CompraHoy)
    button('Build the order').click()
    expect(state.router.push).toHaveBeenCalledWith({
      name: 'CompraSurtido',
      query: { armando: 'Accesorios' },
    })
    expect(calls('.build_order')[0][1]).toEqual({ supplier: 'Accesorios' })
    expect(builds.get('Accesorios').state).toBe('building')
    answer({ pedido: 'PED-0001', total: 450, budget: 450, notes: [] })
    await flush()
    // Surtido is on its way: the draft waits for it, with no toast
    expect(builds.get('Accesorios').state).toBe('built')
    expect(state.toast.success).not.toHaveBeenCalled()
  })

  it('a draft made after Surtido left is said by a toast', async () => {
    builds.clear()
    let answer
    state.api.mockImplementation((method) =>
      method.endsWith('.board')
        ? Promise.resolve(board)
        : new Promise((resolve) => (answer = resolve)),
    )
    await mount(CompraHoy)
    button('Build the order').click()
    // Surtido opened on it and left (its onBeforeUnmount)
    builds.get('Accesorios').shown = false
    state.toast.info.mockClear()
    answer({
      pedido: 'PED-0001',
      total: 450,
      budget: 450,
      notes: ['Funda A05 no tiene precio del proveedor.'],
    })
    await flush()
    expect(builds.has('Accesorios')).toBe(false)
    expect(state.toast.success.mock.calls[0][0]).toMatch(/^Draft order ready/)
    // what the build noted is said too, as Surtido would have
    expect(state.toast.info).toHaveBeenCalledWith(
      'Funda A05 no tiene precio del proveedor.',
    )
  })

  it('a build refused while neither Hoy nor Surtido shows it names the supplier', async () => {
    builds.clear()
    let refuse
    state.api.mockImplementation((method) =>
      method.endsWith('.board')
        ? Promise.resolve(board)
        : new Promise((_, reject) => (refuse = reject)),
    )
    await mount(CompraHoy)
    button('Build the order').click()
    builds.get('Accesorios').shown = false
    app.unmount()
    app = null
    refuse(new Error('El plan no tiene líneas.'))
    await flush()
    expect(state.toast.error).toHaveBeenCalledWith(
      'Accesorios: El plan no tiene líneas.',
    )
  })

  describe('a build whose answer did not come', () => {
    afterEach(() => vi.useRealTimers())
    async function build(first) {
      builds.clear()
      let tries = 0
      state.api.mockImplementation((method) => {
        if (method.endsWith('.board')) return Promise.resolve(board)
        return ++tries === 1
          ? Promise.reject(first)
          : Promise.resolve({ pedido: 'PED-0001', total: 450, notes: [] })
      })
      await mount(CompraHoy)
      vi.useFakeTimers()
      button('Build the order').click()
      await vi.advanceTimersByTimeAsync(12000)
    }

    it('is asked again when the server never took it', async () => {
      await build(Object.assign(new Error('Ocupado.'), { status: 503 }))
      expect(calls('.build_order')).toHaveLength(2)
      expect(builds.get('Accesorios').state).toBe('built')
    })

    it('is not asked again while it may still be making the draft', async () => {
      await build(lostAnswer())
      // a second ask could make a second draft: the row says why instead
      expect(calls('.build_order')).toHaveLength(1)
      const row = root.querySelector('[data-hoy-proveedor="Accesorios"]')
      expect(row.querySelector('[role=alert]').textContent).toBe(
        'Sin conexión.',
      )
    })
  })

  it('a refusal Hoy has shown goes when Hoy closes', async () => {
    builds.clear()
    state.api.mockImplementation((method) =>
      method.endsWith('.board')
        ? Promise.resolve(board)
        : Promise.reject(new Error('El plan no tiene líneas.')),
    )
    await mount(CompraHoy)
    button('Build the order').click()
    await flush()
    expect(builds.get('Accesorios').seen).toBe(true)
    app.unmount()
    app = null
    expect(builds.has('Accesorios')).toBe(false)
    // the next visit opens on a quiet board
    await mount(CompraHoy)
    const row = root.querySelector('[data-hoy-proveedor="Accesorios"]')
    expect(row.querySelector('[role=alert]')).toBeNull()
  })

  it('a refused order comes back on its supplier’s row', async () => {
    builds.clear()
    state.api.mockImplementation((method) =>
      method.endsWith('.board')
        ? Promise.resolve(board)
        : Promise.reject(new Error('El plan no tiene líneas.')),
    )
    await mount(CompraHoy)
    button('Build the order').click()
    await flush()
    const row = root.querySelector('[data-hoy-proveedor="Accesorios"]')
    expect(row.querySelector('[role=alert]').textContent).toBe(
      'El plan no tiene líneas.',
    )
    // Hoy says it on the row: no toast on top
    expect(state.toast.error).not.toHaveBeenCalled()
  })
})

describe('the loop’s strings (es-MX)', () => {
  const po = readFileSync(resolve(here, '../../../crm/locale/es.po'), 'utf8')
  const FILES = [
    'src/pages/CompraHoy.vue',
    'src/pages/CompraNiveles.vue',
    'src/components/compras/LostSaleSheet.vue',
    'src/components/compras/niveles/NivelesAjustes.vue',
    'src/components/compras/niveles/NivelesPerdidas.vue',
    'src/components/compras/niveles/NivelesPiso.vue',
    'src/components/compras/niveles/NivelesSugerencias.vue',
    'src/components/doco/inbox/InboxLostSales.vue',
  ]
  const CONTEXTS = ['Niveles', 'ComprasHoy', 'VentasPerdidas']
  const CALL =
    /\b__\(\s*(['"])((?:\\.|(?!\1).)*)\1\s*,\s*(?:null|undefined|\[[^\]]*\]|[\w.$]+)\s*,\s*'(\w+)'\s*,?\s*\)/g

  for (const file of FILES) {
    const source = readFileSync(resolve(here, '../..', file), 'utf8')
    const calls = [...source.matchAll(CALL)].filter((m) =>
      CONTEXTS.includes(m[3]),
    )

    it(`${file}: every call is a literal the check can read`, () => {
      const ends =
        source.match(/'(Niveles|ComprasHoy|VentasPerdidas)'\s*,?\s*\)/g) || []
      expect(calls.length).toBe(ends.length)
    })

    it(`${file}: every msgid has its es-MX entry`, () => {
      for (const [, , msgid, ctx] of calls)
        expect(po, `${ctx}: ${msgid}`).toContain(
          `msgctxt "${ctx}"\nmsgid "${msgid.replace(/"/g, '\\"')}"\nmsgstr "`,
        )
    })
  }

  it('reaches Hoy from Compras', () => {
    const compras = readFileSync(
      resolve(here, '../../src/pages/Compras.vue'),
      'utf8',
    )
    expect(compras).toContain("router.push({ name: 'CompraHoy' })")
  })
})
