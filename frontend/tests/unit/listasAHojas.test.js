import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, ref } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'

const { mockIsMobile, mockPostMethod, mockToast } = vi.hoisted(() => ({
  mockIsMobile: { value: true, __v_isRef: true },
  mockPostMethod: vi.fn(),
  mockToast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  },
}))

vi.mock('@/composables/breakpoint', async () => {
  const { ref } = await import('vue')
  const flag = ref(true)
  mockIsMobile.ref = flag
  return { isMobile: flag }
})

vi.mock('@/utils/frappeApi', () => ({
  postMethod: (...args) => mockPostMethod(...args),
}))

vi.mock('@/composables/muelleShell', () => ({
  shellBoot: ref({ currency: 'MXN' }),
}))

vi.mock('@/composables/shellTheme', () => ({
  useShellTheme: () => ({ theme: ref('light') }),
}))

vi.mock('@/components/assistant/useAssistant', () => ({
  openAssistant: vi.fn(() => Promise.resolve(true)),
  useAssistantContext: vi.fn(),
}))

vi.mock('frappe-ui', () => ({
  Button: {
    props: ['label', 'variant', 'loading', 'disabled'],
    emits: ['click'],
    setup(props, { emit, slots, attrs }) {
      return () =>
        h(
          'button',
          {
            ...attrs,
            type: attrs.type || 'button',
            disabled: props.disabled || props.loading,
            onClick: (e) => emit('click', e),
          },
          [slots.prefix?.(), props.label, slots.default?.()],
        )
    },
  },
  Dropdown: {
    props: ['options'],
    setup(_props, { slots }) {
      return () => h('div', slots.default?.())
    },
  },
  FormControl: {
    props: ['modelValue', 'label'],
    emits: ['update:modelValue'],
    setup(props, { emit }) {
      return () =>
        h('input', {
          value: props.modelValue,
          onInput: (e) => emit('update:modelValue', e.target.value),
        })
    },
  },
  toast: mockToast,
}))

vi.mock('@/components/ui', () => ({
  AppBar: {
    props: ['title', 'back', 'backLabel', 'loading'],
    setup(props, { slots }) {
      return () =>
        h('header', { 'data-testid': 'app-bar' }, [
          h('h1', props.title),
          slots.actions?.(),
        ])
    },
  },
  BottomSheet: {
    props: ['open', 'title', 'subtitle'],
    emits: ['update:open'],
    setup(props, { slots }) {
      return () =>
        props.open
          ? h('div', { 'data-testid': 'bottom-sheet', role: 'dialog' }, [
              h('h2', props.title),
              props.subtitle ? h('p', props.subtitle) : null,
              slots.default?.(),
              slots.footer?.(),
            ])
          : null
    },
  },
  EmptyState: {
    props: ['title', 'message', 'state'],
    setup(props) {
      return () => h('div', { 'data-testid': 'empty-state' }, props.title)
    },
  },
}))

import {
  buildListPayload,
  cleanListFilters,
  metricOptionsFor,
  prefetchPinToTablero,
  resetPinPrefetch,
  useListToHoja,
} from '@/composables/useListToHoja'
import { extractActiveSheetGrid, hojaLiveSource } from '@/hojas/hoja'
import PinToTableroSheet from '@/components/hojas/PinToTableroSheet.vue'
import Hoja from '@/pages/Hoja.vue'

function makeRouter(initialPath = '/compras') {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/compras', name: 'Compras', component: { render: () => null } },
      { path: '/hojas', name: 'Hojas', component: { render: () => null } },
      { path: '/hojas/:name', name: 'Hoja', component: Hoja },
      {
        path: '/tableros/:name',
        name: 'Tablero',
        component: { render: () => null },
      },
    ],
  })
  router.push(initialPath)
  return router
}

function installGlobalTranslator() {
  const map = {
    'Open in Sheet': 'Abrir en Hoja',
    'Pin to Board': 'Fijar en Tablero',
    Count: 'Conteo',
    Sum: 'Suma',
    List: 'Lista',
    Refresh: 'Actualizar',
    'Refreshing…': 'Actualizando…',
    'Updated · {0}': 'Actualizado · {0}',
    'Row {0}': 'Fila {0}',
    'Cell detail': 'Detalle de celda',
    'Live data updated': 'Datos actualizados',
    'Pinned to board': 'Fijado en el tablero',
    'My board (new)': 'Mi tablero (nuevo)',
    'What to show': 'Qué mostrar',
    'Target board': 'Tablero',
  }
  const fn = (msg, replace) => {
    let text = map[msg] || msg
    if (Array.isArray(replace)) {
      text = text.replace(/\{(\d+)\}/g, (m, idx) =>
        replace[idx] !== undefined ? String(replace[idx]) : m,
      )
    }
    return text
  }
  globalThis.__ = fn
  if (typeof window !== 'undefined') window.__ = fn
}

describe('Listas a Hojas y Tableros (Wave B2)', () => {
  let host

  beforeEach(() => {
    installGlobalTranslator()
    mockPostMethod.mockReset()
    mockToast.success.mockReset()
    mockToast.error.mockReset()
    mockToast.info.mockReset()
    if (mockIsMobile.ref) mockIsMobile.ref.value = true
    host = document.createElement('div')
    document.body.appendChild(host)
  })

  afterEach(() => {
    resetPinPrefetch()
    host?.remove()
    host = null
  })

  it('cleans filters and opens a freshly bound live Hoja via hoja_from_list', async () => {
    const router = makeRouter('/compras')
    await router.isReady()

    mockPostMethod.mockResolvedValueOnce({
      name: 'HOJA-LIVE-1',
      title: 'Compras pendientes',
    })

    const api = useListToHoja(
      () => ({
        source: 'compras',
        filters: {
          q: 'Aceros',
          segment: 'por-recibir',
          empty: '',
          ignored: null,
        },
        columns: ['name', 'supplier_name', 'status'],
        sort: { field: 'transaction_date', dir: 'desc' },
        title: 'Por recibir',
      }),
      { router },
    )

    expect(cleanListFilters({ q: 'a', blank: '', list: [] })).toEqual({
      q: 'a',
    })
    expect(
      buildListPayload({
        source: 'productos',
        filters: { q: 'cable', brand: '' },
        title: 'Productos',
      }),
    ).toEqual({
      source: 'productos',
      filters: JSON.stringify({ q: 'cable' }),
      title: 'Productos',
    })

    const created = await api.openInHoja()
    expect(created.name).toBe('HOJA-LIVE-1')
    expect(mockPostMethod).toHaveBeenCalledWith(
      'doco.hojas.api.hoja_from_list',
      expect.objectContaining({
        source: 'compras',
        filters: JSON.stringify({ q: 'Aceros', segment: 'por-recibir' }),
        columns: JSON.stringify(['name', 'supplier_name', 'status']),
        sort: JSON.stringify({ field: 'transaction_date', dir: 'desc' }),
        title: 'Por recibir',
      }),
      {},
    )
    expect(router.currentRoute.value.fullPath).toBe('/hojas/HOJA-LIVE-1')
  })

  it('hides the Sum metric in PinToTableroSheet when costHidden or moneyHidden is active', async () => {
    expect(
      metricOptionsFor({
        source: 'compras',
        costHidden: false,
        moneyHidden: false,
      }).map((o) => o.value),
    ).toEqual(['count', 'sum', 'list'])

    expect(
      metricOptionsFor({
        source: 'compras',
        costHidden: true,
        moneyHidden: false,
      }).map((o) => o.value),
    ).toEqual(['count', 'list'])

    expect(
      metricOptionsFor({
        source: 'ventas',
        costHidden: false,
        moneyHidden: true,
      }).map((o) => o.value),
    ).toEqual(['count', 'list'])

    const router = makeRouter('/compras')
    await router.isReady()

    mockPostMethod.mockResolvedValueOnce([
      { name: 'TAB-1', title: 'Mi tablero diario', mine: true },
    ])

    const app = createApp({
      render: () =>
        h(PinToTableroSheet, {
          open: true,
          spec: {
            source: 'compras',
            filters: { segment: 'por-recibir' },
            title: 'Por recibir',
            costHidden: true,
            moneyHidden: false,
          },
        }),
    })
    app.use(router)
    app.config.globalProperties.__ = globalThis.__
    app.mount(host)

    await vi.waitFor(() => {
      expect(host.querySelector('[data-testid="pin-board-TAB-1"]')).toBeTruthy()
    })

    // Cashier (costHidden=true) never sees the Sum option on compras
    expect(host.querySelector('[data-testid="pin-metric-count"]')).toBeTruthy()
    expect(host.querySelector('[data-testid="pin-metric-sum"]')).toBeNull()
    expect(host.querySelector('[data-testid="pin-metric-list"]')).toBeTruthy()

    // 2-tap pin confirmation calls tablero_widget_from_list and navigates to Tablero
    mockPostMethod.mockResolvedValueOnce({
      tablero: { name: 'TAB-1', title: 'Mi tablero diario' },
      widget: { id: 'w1', tipo: 'numero' },
    })
    host.querySelector('[data-testid="pin-confirm"]').click()

    await vi.waitFor(() => {
      expect(router.currentRoute.value.fullPath).toBe('/tableros/TAB-1')
    })
    expect(mockPostMethod).toHaveBeenCalledWith(
      'doco.hojas.api.tablero_widget_from_list',
      expect.objectContaining({
        tablero: 'TAB-1',
        source: 'compras',
        metric: 'count',
      }),
      {},
    )
    app.unmount()
  })

  it('renders mobile Hoja.vue sticky touch grid, tap-to-inspect BottomSheet, and 1-tap live refresh', async () => {
    const initialSheet = {
      name: 'HOJA-99',
      title: 'Ventas del mes',
      revision: 1,
      mine: true,
      can_write: true,
      modified: '2026-12-25 16:00:00',
      cambios: [],
      fuente: {
        source: 'ventas',
        title: 'Ventas',
        updated_at: '2026-12-25 16:00:00',
        row_count: 2,
      },
      snapshot: {
        id: 'hoja',
        sheetOrder: ['s1'],
        sheets: {
          s1: {
            id: 's1',
            name: 'Ventas',
            cellData: {
              0: {
                0: { v: 'Folio' },
                1: { v: 'Cliente' },
                2: { v: 'Total' },
              },
              1: {
                0: { v: 'SINV-1' },
                1: { v: 'Ana López' },
                2: { v: 1250 },
              },
              2: {
                0: { v: 'Total' },
                1: { v: null },
                2: { v: 1250, f: '=SUM(C2:C2)' },
              },
            },
          },
        },
      },
    }

    expect(hojaLiveSource(initialSheet)?.source).toBe('ventas')
    const grid = extractActiveSheetGrid(initialSheet)
    expect(grid.columns.map((c) => c.label)).toEqual([
      'Folio',
      'Cliente',
      'Total',
    ])
    expect(grid.rows).toHaveLength(2)
    expect(grid.rows[1].cells[2].formula).toBe('=SUM(C2:C2)')

    mockPostMethod.mockResolvedValueOnce(initialSheet)

    const router = makeRouter('/hojas/HOJA-99')
    await router.isReady()

    const app = createApp(Hoja)
    app.use(router)
    app.config.globalProperties.__ = globalThis.__
    app.mount(host)

    await vi.waitFor(() => {
      expect(
        host.querySelector('[data-testid="hoja-mobile-grid"]'),
      ).toBeTruthy()
    })

    // Sticky first column + live refresh chip + timestamp
    expect(host.querySelector('[data-sticky-col="true"]')).toBeTruthy()
    expect(host.querySelector('[data-testid="hoja-live-refresh"]')).toBeTruthy()
    expect(
      host.querySelector('[data-testid="hoja-live-timestamp"]')?.textContent,
    ).toContain('Actualizado')

    // Tap a cell to open the tap-to-inspect BottomSheet with formula + row details
    const totalCell = host.querySelector('[data-testid="hoja-cell-3-2"]')
    expect(totalCell).toBeTruthy()
    totalCell.click()
    await nextTick()

    const inspector = host.querySelector('[data-testid="hoja-cell-inspector"]')
    expect(inspector).toBeTruthy()
    expect(inspector.textContent).toContain('=SUM(C2:C2)')
    expect(inspector.textContent).toContain('Total')

    // Single-tap live refresh calls refrescar_fuente and paints fresh rows
    mockPostMethod.mockResolvedValueOnce({
      ...initialSheet,
      revision: 2,
      fuente: {
        ...initialSheet.fuente,
        updated_at: '2026-12-25 16:05:00',
        row_count: 3,
      },
      live_data: {
        source: 'ventas',
        title: 'Ventas',
        updated_at: '2026-12-25 16:05:00',
        columns: [
          { key: 'name', label: 'Folio', kind: 'text' },
          { key: 'customer_name', label: 'Cliente', kind: 'text' },
          { key: 'grand_total', label: 'Total', kind: 'money' },
        ],
        rows: [
          { name: 'SINV-1', customer_name: 'Ana López', grand_total: 1250 },
          { name: 'SINV-2', customer_name: 'Carlos Ruiz', grand_total: 800 },
        ],
      },
    })

    host.querySelector('[data-testid="hoja-live-refresh"]').click()
    await vi.waitFor(() => {
      expect(host.textContent).toContain('Carlos Ruiz')
    })
    expect(mockPostMethod).toHaveBeenCalledWith(
      'doco.hojas.api.refrescar_fuente',
      { name: 'HOJA-99' },
      {},
    )
    app.unmount()
  })

  it('consumes prefetched boards in PinToTableroSheet without duplicate listar calls', async () => {
    const router = makeRouter('/compras')
    await router.isReady()

    mockPostMethod.mockResolvedValueOnce([
      { name: 'TAB-PRE', title: 'Tablero prefetched', mine: true },
    ])

    // Menu open triggers prefetch before the sheet mounts
    prefetchPinToTablero()
    expect(mockPostMethod).toHaveBeenCalledTimes(1)

    const app = createApp({
      render: () =>
        h(PinToTableroSheet, {
          open: true,
          spec: {
            source: 'productos',
            filters: {},
            title: 'Productos',
          },
        }),
    })
    app.use(router)
    app.config.globalProperties.__ = globalThis.__
    app.mount(host)

    await vi.waitFor(() => {
      expect(
        host.querySelector('[data-testid="pin-board-TAB-PRE"]'),
      ).toBeTruthy()
    })
    // Still only 1 listar call total — PinToTableroSheet reused the prefetched promise
    expect(mockPostMethod).toHaveBeenCalledTimes(1)
    app.unmount()
  })
})
