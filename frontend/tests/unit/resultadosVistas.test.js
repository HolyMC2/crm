import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { createApp, defineComponent, h, nextTick } from 'vue'
import {
  boardDataArgs,
  cardKeyOf,
  cardPayload,
  copyTitle,
  DEFAULT_VISTA,
  forkWidgets,
  ownCopy,
  pickVista,
  readVistaCopy,
  VISTA_KEY,
  VISTAS,
  vistaTabs,
  vistaWidgets,
  writeVistaCopy,
} from '@/composables/resultadosVistas'
import { readQuery, toQuery } from '@/composables/useResultados'
import {
  BOX_CSP,
  boxDocument,
  COLS,
  editOps,
  fitRows,
  gridOf,
  moveOps,
  newWidget,
  paramFields,
  paramValue,
  readingOrder,
  rowsFor,
  safeColor,
  safeOpenPath,
  sizeOf,
  startParams,
  withParam,
} from '@/tableros/board'
import { useBoard } from '@/tableros/useBoard'
import VersionsSheet from '@/components/tableros/VersionsSheet.vue'
import LibrarySheet from '@/components/tableros/LibrarySheet.vue'
import WidgetSheet from '@/components/tableros/WidgetSheet.vue'
import TableroWidget from '@/components/tableros/TableroWidget.vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import WidgetBox from '@/components/tableros/WidgetBox.vue'
import { equipoApi } from '@/composables/useEquipo'
import EquipoOrganigrama from '@/pages/EquipoOrganigrama.vue'
import {
  bossOptions,
  buildTree,
  canDrop,
  chainOf,
  crmGain,
  crmLine,
  descendants,
  lensSet,
  roleLine,
  visibleFor,
  withMove,
} from '@/components/equipo/organigrama'
import { useStubs } from './helpers/mockSwitch.js'

vi.mock('frappe-ui', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      resultadosVistas: () => ({
        call: vi.fn(),
        toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
        Button: {
          props: ['label'],
          emits: ['click'],
          setup:
            (props, { emit, attrs }) =>
            () =>
              h(
                'button',
                {
                  'data-testid': attrs['data-testid'],
                  onClick: () => emit('click'),
                },
                props.label,
              ),
        },
        FormControl: { render: () => null },
      }),
      tableros: () => ({
        call: vi.fn(),
        toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
        Button: { render: () => null },
        FormControl: { render: () => null },
      }),
      organigrama: () => ({
        call: vi.fn(),
        toast: { success: vi.fn(), error: vi.fn() },
      }),
    },
    importOriginal,
  ),
)

vi.mock('@/components/ui/BottomSheet.vue', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      resultadosVistas: () => ({
        default: {
          props: ['open'],
          setup:
            (props, { slots }) =>
            () =>
              props.open
                ? h('div', [
                    slots.default?.(),
                    slots.actions?.(),
                    slots.footer?.(),
                  ])
                : null,
        },
      }),
      tableros: () => ({
        default: {
          props: ['open'],
          setup:
            (props, { slots }) =>
            () =>
              props.open
                ? h('div', [slots.default?.(), slots.actions?.()])
                : null,
        },
      }),
    },
    importOriginal,
  ),
)

const api = vi.fn()

vi.mock('@/composables/useCompras', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      resultadosVistas: async (importOriginal) => ({
        ...(await importOriginal()),
        comprasApi: (...args) => api(...args),
      }),
      tableros: async (importOriginal) => ({
        ...(await importOriginal()),
        comprasApi: vi.fn(async () => ({
          fuentes: [
            {
              id: 'resultados.tendencia',
              titulo: 'Tendencia diaria',
              tipos: ['grafica'],
            },
          ],
          assistant: false,
        })),
      }),
    },
    importOriginal,
  ),
)

// echarts does not draw in jsdom: each chart prints what it was asked to draw.
vi.mock('frappe-ui/charts', () => {
  const stub = (name) => ({
    props: ['data', 'seriesConfig', 'title'],
    setup: (props) => () =>
      h('div', {
        'data-chart': name,
        'data-points': props.data?.length,
        'data-color': props.seriesConfig?.s0?.color || '',
      }),
  })
  return {
    BarChart: stub('bar'),
    DonutChart: stub('donut'),
    LineChart: stub('line'),
  }
})

vi.mock('@/composables/useEquipo', async (importOriginal) => ({
  ...(await importOriginal()),
  equipoApi: vi.fn(),
}))

describe('resultadosVistas', () => {
  beforeAll(() => useStubs('resultadosVistas'))

  let mounted = []

  beforeEach(() => {
    api.mockReset()
  })

  afterEach(() => {
    for (const app of mounted) app.unmount()
    mounted = []
    document.body.innerHTML = ''
  })

  async function settle() {
    await vi.dynamicImportSettled()
    for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0))
    await nextTick()
  }

  async function mount(component, props) {
    const el = document.createElement('div')
    document.body.appendChild(el)
    const events = []
    const listeners = Object.fromEntries(
      ['onRestored', 'onInserted', 'onUpdate:open', 'onSave', 'onKept'].map(
        (name) => [name, (...args) => events.push([name, ...args])],
      ),
    )
    const app = createApp({
      render: () => h(component, { ...props, ...listeners }),
    })
    app.mount(el)
    mounted.push(app)
    await settle()
    return { el, events }
  }

  const click = async (el) => {
    el.dispatchEvent(new Event('click', { bubbles: true }))
    await settle()
  }

  const byTestId = (el, id) => el.querySelector(`[data-testid="${id}"]`)

  describe('Muelle’s three views', () => {
    it('fill every row of the grid, once per card, with Resumen first', () => {
      expect(VISTAS.map((v) => v.id)).toEqual(['resumen', 'ventas', 'dinero'])
      expect(DEFAULT_VISTA).toBe('resumen')
      for (const vista of VISTAS) {
        const keys = vista.filas.flat().map((c) => c.key)
        expect(new Set(keys).size, vista.id).toBe(keys.length)
        for (const row of vista.filas)
          expect(
            row.reduce((sum, c) => sum + c.w, 0),
            vista.id,
          ).toBe(COLS)
      }
    })

    it('a card the person does not have leaves its row to the others', () => {
      const [resumen] = VISTAS
      const present = new Set(['ventas', 'margen', 'por_cobrar', 'tendencia'])
      const widgets = vistaWidgets(resumen, present)
      expect(widgets.map((w) => w.id)).toEqual([
        'ventas',
        'margen',
        'por_cobrar',
        'tendencia',
      ])
      const first = widgets.slice(0, 3)
      expect(first.reduce((sum, w) => sum + w.layout.w, 0)).toBe(COLS)
      expect(first.map((w) => w.layout.x)).toEqual([0, 7, 14])
      expect(widgets[3].layout).toMatchObject({ x: 0, y: 10, w: 20 })
      expect(widgets[0]).toMatchObject({
        tipo: 'numero',
        fuente: { id: 'resultados.ventas', params: {} },
      })
      // before the board answers, every card holds its place
      expect(vistaWidgets(resumen, null)).toHaveLength(
        resumen.filas.flat().length,
      )
    })

    it('a copy starts as the person’s own board and is found again', () => {
      const [resumen] = VISTAS
      const copy = forkWidgets(resumen, new Set(['ventas', 'tendencia']))
      expect(copy.every((w) => !('id' in w))).toBe(true)
      expect(copy.map((w) => w.tipo)).toEqual(['numero', 'grafica'])
      expect(copyTitle(resumen)).toBe('Mi resumen')
      const boards = [
        { name: 'b1', title: 'Mi resumen', mine: false },
        { name: 'b2', title: 'Mi resumen', mine: true },
      ]
      expect(ownCopy(resumen, boards).name).toBe('b2')
      expect(ownCopy(resumen, [])).toBeNull()
    })

    it('draws a card from the page’s own board, still on its way or not', () => {
      const cards = { ventas: { key: 'ventas', label: 'Ventas' } }
      expect(cardPayload('ventas', cards, { currency: 'MXN' })).toMatchObject({
        kind: 'card',
        card: { label: 'Ventas' },
        currency: 'MXN',
      })
      expect(cardPayload('margen', cards, null).card).toBeNull()
    })

    it('only a plain card is drawn from the page: one with params is asked for', () => {
      const card = (params) => ({
        tipo: 'numero',
        fuente: { id: 'resultados.margen', params },
      })
      expect(cardKeyOf(card({}))).toBe('margen')
      expect(cardKeyOf(card({ compara: '' }))).toBe('margen')
      expect(cardKeyOf(card({ compara: 'anio' }))).toBe('')
      expect(cardKeyOf({ tipo: 'grafica', fuente: { id: 'consulta' } })).toBe(
        '',
      )
      expect(
        cardKeyOf({ tipo: 'custom', fuente: { id: 'resultados.margen' } }),
      ).toBe('')
      expect(cardKeyOf({ tipo: 'nota' })).toBe('')
    })
  })

  describe('the period bar drives every view', () => {
    it('reads the page’s period and filters as a board’s', () => {
      expect(boardDataArgs(readQuery({}))).toEqual({ periodo: 'este_mes' })
      expect(
        boardDataArgs(
          readQuery({ periodo: 'semana', compara: 'anio', tienda: 'Norte' }),
        ),
      ).toEqual({
        periodo: 'esta_semana',
        filtros: { compara: 'anio', tienda: 'Norte' },
      })
      expect(
        boardDataArgs(
          readQuery({
            periodo: 'rango',
            desde: '2026-10-31',
            hasta: '2026-10-01',
          }),
        ),
      ).toEqual({ periodo: 'rango', desde: '2026-10-01', hasta: '2026-10-31' })
    })

    it('the link carries the view, and the cards query stays as it was', () => {
      expect(readQuery({ vista: 'dinero' }).vista).toBe('dinero')
      expect(readQuery({ vista: '<b>' })).not.toHaveProperty('vista')
      expect(readQuery({})).not.toHaveProperty('vista')
      expect(toQuery({ ...readQuery({}), vista: 'ventas' })).toEqual({
        vista: 'ventas',
      })
    })
  })

  describe('which view opens', () => {
    const boards = [{ name: 'abc123', title: 'Lunes', mine: true }]
    it('the link, then the account, then this device, then Resumen', () => {
      expect(pickVista({ query: 'ventas', saved: 'dinero', boards })).toBe(
        'ventas',
      )
      expect(pickVista({ saved: 'dinero', local: 'ventas', boards })).toBe(
        'dinero',
      )
      expect(pickVista({ local: 'abc123', boards })).toBe('abc123')
      expect(pickVista({ boards })).toBe('resumen')
    })

    it('skips a board that is gone, trusts one while the list is on its way', () => {
      expect(pickVista({ query: 'gone', saved: 'abc123', boards })).toBe(
        'abc123',
      )
      expect(pickVista({ query: 'gone', boards: [] })).toBe('resumen')
      expect(pickVista({ query: 'gone', boards: null })).toBe('gone')
    })

    it('this device keeps its copy and survives private mode', () => {
      const data = {}
      const storage = {
        getItem: (k) => data[k] ?? null,
        setItem: (k, v) => (data[k] = v),
        removeItem: (k) => delete data[k],
      }
      writeVistaCopy('dinero', storage)
      expect(data[VISTA_KEY]).toBe('dinero')
      expect(readVistaCopy(storage)).toBe('dinero')
      writeVistaCopy('', storage)
      expect(readVistaCopy(storage)).toBe('')
      const broken = {
        getItem: () => {
          throw new Error('private')
        },
        setItem: () => {
          throw new Error('private')
        },
      }
      expect(readVistaCopy(broken)).toBe('')
      expect(() => writeVistaCopy('x', broken)).not.toThrow()
    })

    it('tabs: Muelle’s, then the person’s own, then the shared ones', () => {
      const tabs = vistaTabs([
        { name: 's1', title: 'De Ana', mine: false, owner_name: 'Ana' },
        { name: 'm1', title: 'Mi resumen', mine: true },
      ])
      expect(tabs.map((t) => t.label)).toEqual([
        'Resumen',
        'Ventas',
        'Dinero',
        'Mi resumen',
        'De Ana',
      ])
      expect(tabs.at(-1)).toMatchObject({ shared: true, owner: 'Ana' })
    })
  })

  describe('the chart builder', () => {
    const params = {
      doctype: {
        default: 'Sales Invoice',
        opciones: ['Sales Invoice', 'Purchase Invoice'],
        etiquetas: ['Ventas', 'Compras'],
        etiqueta: 'De qué',
      },
      group_by: {
        default: 'none',
        opciones: ['none', 'day', 'usuario'],
        etiquetas: ['Un solo número', 'Día', 'Vendedor'],
        etiqueta: 'Por',
      },
      top: {
        default: 20,
        opciones: null,
        min: 1,
        max: 20,
        etiqueta: 'Cuántos mostrar',
      },
      party: {
        default: null,
        opciones: null,
        etiqueta: 'Solo del cliente o proveedor',
      },
      periodo: {
        default: 'esta_semana',
        opciones: ['esta_semana'],
        etiqueta: 'Periodo',
      },
      secreto: { default: null, opciones: null },
    }

    it('asks each param in the owner’s words, never one it cannot name', () => {
      const fields = paramFields(params)
      expect(fields.map((f) => [f.name, f.kind])).toEqual([
        ['doctype', 'choice'],
        ['group_by', 'choice'],
        ['top', 'number'],
        ['party', 'text'],
      ])
      expect(fields[0].choices).toEqual([
        { value: 'Sales Invoice', label: 'Ventas' },
        { value: 'Purchase Invoice', label: 'Compras' },
      ])
    })

    it('keeps a number in its limits and drops an emptied param', () => {
      const [, by, top, party] = paramFields(params)
      expect(withParam({}, top, '50')).toEqual({ top: 20 })
      expect(withParam({ top: 5 }, top, '')).toEqual({})
      expect(withParam({}, party, 'Ana')).toEqual({ party: 'Ana' })
      expect(paramValue({}, by)).toBe('none')
      expect(paramValue({ group_by: 'day' }, by)).toBe('day')
    })

    it('a new chart of a query starts drawn by day, a number as one number', () => {
      expect(startParams(params, 'grafica')).toEqual({
        doctype: 'Sales Invoice',
        group_by: 'day',
      })
      expect(startParams(params, 'numero')).toEqual({
        doctype: 'Sales Invoice',
        group_by: 'none',
      })
    })
  })

  describe('a board on screen', () => {
    it('never asks doco for what the page already draws', async () => {
      api.mockImplementation(async (method) =>
        method.endsWith('.abrir')
          ? {
              name: 'b1',
              revision: 1,
              widgets: [
                {
                  id: 'w1',
                  tipo: 'numero',
                  fuente: { id: 'resultados.ventas', params: {} },
                },
                {
                  id: 'w2',
                  tipo: 'grafica',
                  fuente: { id: 'consulta', params: {} },
                },
              ],
            }
          : { datos: { w2: { kind: 'number', text: '5' } } },
      )
      let board
      const Probe = defineComponent({
        setup() {
          board = useBoard({
            name: () => 'b1',
            dataArgs: () => ({ periodo: 'hoy' }),
            local: (w) => Boolean(cardKeyOf(w)),
          })
          return () => null
        },
      })
      await mount(Probe, {})
      await board.load()
      await settle()
      const datos = api.mock.calls.find(([m]) => m.endsWith('.datos'))
      expect(datos[1]).toEqual({ name: 'b1', periodo: 'hoy', ids: ['w2'] })
      expect(Object.keys(board.datos)).toEqual(['w2'])
      api.mockClear()
      await board.loadData(['w1'])
      expect(api).not.toHaveBeenCalled()
    })
  })

  describe('versions of a view', () => {
    const versiones = {
      name: 'b1',
      revision: 4,
      can_write: true,
      versiones: [
        {
          name: 'v1',
          etiqueta: 'Antes de diciembre',
          revision: 2,
          por: 'page',
          mine: true,
          owner_name: 'Dueña',
          at: '2026-11-06 12:00:00',
          widgets: 3,
        },
      ],
      cambios: [
        {
          revision: 3,
          by: 'bot',
          mine: true,
          resumen: 'agregó «Por vendedor»',
          at: '2026-11-06 12:05:00',
        },
        {
          revision: 2,
          by: 'page',
          mine: false,
          user_name: 'Ana',
          resumen: 'quitó una nota',
          at: '2026-11-06 12:01:00',
        },
      ],
    }

    it('says who changed what, and a restore takes two taps', async () => {
      api.mockImplementation(async (method) =>
        method.endsWith('.versiones') ? versiones : { name: 'b1', widgets: [] },
      )
      const { el, events } = await mount(VersionsSheet, {
        open: true,
        board: {
          name: 'b1',
          title: 'Mi resumen',
          can_write: true,
          revision: 4,
        },
      })
      expect(byTestId(el, 'versions').textContent).toContain(
        'Antes de diciembre',
      )
      expect(byTestId(el, 'versions').textContent).toContain('3 piezas')
      const changes = byTestId(el, 'changes').textContent
      expect(changes).toContain('Muelle agregó «Por vendedor»')
      expect(changes).toContain('Ana: quitó una nota')
      const restore = byTestId(el, 'version-restore-v1')
      await click(restore)
      expect(api.mock.calls.some(([m]) => m.endsWith('.restaurar'))).toBe(false)
      await click(byTestId(el, 'version-restore-v1'))
      const call = api.mock.calls.find(([m]) => m.endsWith('.restaurar'))
      expect(call[1]).toEqual({ name: 'b1', version: 'v1' })
      expect(events.find(([name]) => name === 'onRestored')).toBeTruthy()
    })
  })

  describe('the library', () => {
    it('lists what the person kept and puts a copy on the view', async () => {
      api.mockImplementation(async (method) =>
        method.endsWith('.componentes')
          ? [
              {
                name: 'c1',
                title: 'Ventas por vendedor',
                revision: 3,
                mine: true,
                widget: { tipo: 'grafica' },
              },
            ]
          : { name: 'b1', widgets: [] },
      )
      const { el, events } = await mount(LibrarySheet, {
        open: true,
        tablero: 'b1',
        canWrite: true,
      })
      expect(byTestId(el, 'library').textContent).toContain(
        'Ventas por vendedor',
      )
      expect(byTestId(el, 'library').textContent).toContain('versión 3')
      await click(byTestId(el, 'component-insert-c1'))
      const call = api.mock.calls.find(([m]) =>
        m.endsWith('.insertar_componente'),
      )
      expect(call[1]).toEqual({ name: 'c1', tablero: 'b1' })
      expect(events.find(([name]) => name === 'onInserted')).toBeTruthy()
    })

    it('an empty library says how to fill it', async () => {
      api.mockResolvedValue([])
      const { el } = await mount(LibrarySheet, { open: true, tablero: 'b1' })
      expect(byTestId(el, 'library-empty').textContent).toContain(
        'Guardar en la biblioteca',
      )
    })
  })

  describe('the widget editor builds charts', () => {
    const consulta = {
      id: 'consulta',
      titulo: 'Consulta',
      tipos: ['grafica', 'numero', 'tabla'],
      params: {
        doctype: {
          default: 'Sales Invoice',
          opciones: ['Sales Invoice'],
          etiquetas: ['Ventas'],
          etiqueta: 'De qué',
        },
        group_by: {
          default: 'none',
          opciones: ['none', 'day'],
          etiquetas: ['Un solo número', 'Día'],
          etiqueta: 'Por',
        },
      },
    }

    it('offers «Arma tu gráfica», asks in words and previews with the page’s period', async () => {
      api.mockImplementation(async (method) =>
        method.endsWith('.fuentes')
          ? { fuentes: [consulta], assistant: true }
          : { kind: 'number', text: '$1,200' },
      )
      const { el } = await mount(WidgetSheet, {
        open: true,
        widget: { tipo: 'grafica', titulo: '', layout: { w: 10, h: 8 } },
        tablero: 'b1',
        periodArgs: {
          periodo: 'rango',
          desde: '2026-10-01',
          hasta: '2026-10-31',
        },
        periodLabel: '1 oct – 31 oct',
      })
      await click(byTestId(el, 'fuente-consulta'))
      const params = byTestId(el, 'widget-params')
      expect(params.textContent).toContain('De qué')
      expect(params.textContent).toContain('Ventas')
      expect(
        byTestId(el, 'param-group_by-day').getAttribute('aria-pressed'),
      ).toBe('true')
      // the preview waits for the person to stop choosing
      await vi.waitFor(
        () =>
          expect(api.mock.calls.some(([m]) => m.endsWith('.probar'))).toBe(
            true,
          ),
        { timeout: 5000 },
      )
      await settle()
      const probe = api.mock.calls.find(([m]) => m.endsWith('.probar'))
      expect(probe[1]).toEqual({
        fuente: {
          id: 'consulta',
          params: { doctype: 'Sales Invoice', group_by: 'day' },
        },
        periodo: 'rango',
        desde: '2026-10-01',
        hasta: '2026-10-31',
      })
      expect(byTestId(el, 'widget-preview').textContent).toContain(
        '1 oct – 31 oct',
      )
      expect(byTestId(el, 'widget-keep')).toBeTruthy()
    })
  })

  describe('a Resultados card on a board being edited', () => {
    it('keeps its pencil in the card’s own title row, over nothing', async () => {
      const { el } = await mount(TableroWidget, {
        widget: {
          id: 'w1',
          tipo: 'lista',
          titulo: '',
          fuente: { id: 'resultados.top_articulos', params: {} },
          vista: {},
          layout: { x: 0, y: 0, w: 10, h: 13 },
        },
        payload: { kind: 'card', key: 'top_articulos', card: null },
        canEdit: true,
      })
      const pencil = byTestId(el, 'widget-edit')
      expect(pencil.closest('header')).toBeTruthy()
      expect(pencil.getAttribute('aria-label')).toContain('Editar')
    })
  })

  describe('the workspace reads in Spanish', () => {
    it('every Resultados string of the page has its es-MX entry', () => {
      const here = dirname(fileURLToPath(import.meta.url))
      const page = readFileSync(
        resolve(here, '../../src/pages/Resultados.vue'),
        'utf8',
      )
      const po = readFileSync(
        resolve(here, '../../../crm/locale/es.po'),
        'utf8',
      )
      const keys = [
        ...page.matchAll(
          /__\(\s*'((?:[^'\\]|\\.)*)'\s*,\s*(?:null|\[[^\]]*\])\s*,\s*CTX/g,
        ),
      ].map((m) => m[1])
      expect(keys.length).toBeGreaterThan(30)
      const missing = keys.filter(
        (key) =>
          !po.includes(
            `msgctxt "Resultados"\nmsgid "${key.replace(/"/g, '\\"')}"\nmsgstr "`,
          ),
      )
      expect(missing).toEqual([])
    })
  })
})

describe('tableros', () => {
  beforeAll(() => useStubs('tableros'))

  const ventas = {
    id: 'wv1',
    tipo: 'grafica',
    titulo: 'Ventas por día',
    fuente: { id: 'grafica.ventas_dia', params: {} },
    vista: { kind: 'bar', color: '#e34948' },
    layout: { x: 0, y: 0, w: 10, h: 8 },
  }

  const nota = {
    id: 'wn1',
    tipo: 'nota',
    titulo: '',
    texto: 'Meta del mes: **100 mil**',
    vista: {},
    layout: { x: 10, y: 0, w: 5, h: 4 },
  }

  const chartPayload = {
    kind: 'chart',
    chart: {
      kind: 'line',
      labels: ['2026-11-01', '2026-11-02'],
      series: [{ name: 'Ventas', values: [1200, 900] }],
      format: 'money',
    },
  }

  let mounted = []

  afterEach(() => {
    for (const app of mounted) app.unmount()
    mounted = []
    document.body.innerHTML = ''
  })

  async function mount(component, props) {
    const el = document.createElement('div')
    document.body.appendChild(el)
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/:p(.*)*', component: { render: () => null } }],
    })
    const app = createApp({ render: () => h(component, props) })
    app.config.globalProperties.__ = globalThis.__
    app.use(router)
    app.mount(el)
    mounted.push(app)
    await router.isReady()
    // async children (the chart, the box) resolve after their imports
    await vi.dynamicImportSettled()
    for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0))
    await nextTick()
    return { el, router }
  }

  describe('the grid a board is drawn on', () => {
    it('turns widgets into grid items and a drag back into operations', () => {
      const grid = gridOf([ventas, nota])
      expect(grid[0]).toMatchObject({ i: 'wv1', x: 0, y: 0, w: 10, h: 8 })
      // nothing moved: nothing to save
      expect(moveOps([ventas, nota], grid)).toEqual([])
      grid[1] = { ...grid[1], x: 0, y: 8, w: 20 }
      expect(moveOps([ventas, nota], grid)).toEqual([
        { op: 'mover', id: 'wn1', layout: { x: 0, y: 8, w: 20, h: 4 } },
      ])
    })

    it('reads a phone column top to bottom, then left to right', () => {
      const low = { ...nota, id: 'wlow', layout: { x: 0, y: 9, w: 5, h: 4 } }
      expect(readingOrder([low, nota, ventas]).map((w) => w.id)).toEqual([
        'wv1',
        'wn1',
        'wlow',
      ])
    })

    it('grows a card that asked for more rows, never shrinks one', () => {
      expect(fitRows(190)).toBe(7)
      const grid = gridOf([ventas, nota], { wv1: 12, wn1: 2 })
      expect(grid.map((g) => g.h)).toEqual([12, 4])
      // a grown card is not a move until the person arranges the board
      expect(moveOps([ventas], gridOf([ventas]))).toEqual([])
    })

    it('names the size a layout reads as', () => {
      expect(sizeOf({ w: 10, h: 8 })).toBe('m')
      expect(sizeOf({ w: 7, h: 8 })).toBe('')
    })
  })

  describe('what the page sends', () => {
    it('a new widget leaves its place to the board', () => {
      expect(newWidget('numero', { id: 'resultados.ventas' })).toEqual({
        tipo: 'numero',
        titulo: '',
        layout: { w: 5, h: 4 },
        fuente: { id: 'resultados.ventas' },
      })
      expect(
        newWidget('custom', { id: 'consulta', params: {} }).fuentes,
      ).toEqual([{ alias: 'datos', id: 'consulta', params: {} }])
    })

    it('an edit sends only what changed, and clears a colour on purpose', () => {
      expect(editOps(ventas, { ...ventas })).toEqual([])
      const ops = editOps(ventas, {
        ...ventas,
        titulo: 'Ventas',
        vista: { kind: 'bar' },
      })
      expect(ops).toEqual([
        {
          op: 'editar',
          id: 'wv1',
          campos: { titulo: 'Ventas', vista: { kind: 'bar', color: '' } },
        },
      ])
    })

    it('paints named colours and hex only, never CSS', () => {
      expect(safeColor('Rojo')).toBe('#e34948')
      expect(safeColor('#ABC')).toBe('#abc')
      expect(safeColor('red; background: url(x)')).toBe('')
      expect(safeColor('url(https://x)')).toBe('')
    })
  })

  describe('the locked box', () => {
    it('carries a policy with no network and keeps the code inside its tags', () => {
      const doc = boxDocument({
        html: '<div id="x"></div>',
        css: 'body{color:red}</style><script>alert(1)</script>',
        js: 'muelle.onData(function(){}) </script><img src=x>',
      })
      expect(doc).toContain(`content="${BOX_CSP}"`)
      expect(BOX_CSP).toContain("default-src 'none'")
      expect(BOX_CSP).not.toContain('connect-src')
      // the widget's own `</style>` and `</script>` cannot close the page's tags
      expect(doc).not.toContain('color:red}</style>')
      expect(doc).not.toContain('{}) </script>')
      expect(doc).toContain('<div id="x"></div>')
    })

    it('opens only paths inside Muelle or the Desk', () => {
      expect(safeOpenPath('/crm/ventas/abc')).toBe('/crm/ventas/abc')
      expect(safeOpenPath('/app/sales-invoice/X')).toBe('/app/sales-invoice/X')
      for (const bad of [
        'https://evil.example',
        '//evil.example/crm/',
        'javascript:alert(1)',
        '/crm//evil',
        '/api/method/frappe.auth.logout',
        '/crm/x y',
      ])
        expect(safeOpenPath(bad)).toBe('')
    })

    it('runs with scripts but no same origin, and answers only its own frame', async () => {
      const { el, router } = await mount(WidgetBox, {
        codigo: { js: 'muelle.resize()' },
        data: { datos: chartPayload },
      })
      const frame = el.querySelector('iframe')
      expect(frame.getAttribute('sandbox')).toBe('allow-scripts')
      expect(frame.getAttribute('srcdoc')).toContain('muelle.resize()')
      const push = vi.spyOn(router, 'push')
      // another window's message is ignored
      window.dispatchEvent(
        new MessageEvent('message', {
          data: { type: 'muelle:open', value: '/crm/ventas' },
          source: window,
        }),
      )
      expect(push).not.toHaveBeenCalled()
      window.dispatchEvent(
        new MessageEvent('message', {
          data: { type: 'muelle:open', value: '/crm/ventas' },
          source: frame.contentWindow,
        }),
      )
      window.dispatchEvent(
        new MessageEvent('message', {
          data: { type: 'muelle:open', value: 'https://evil.example' },
          source: frame.contentWindow,
        }),
      )
      expect(push.mock.calls).toEqual([['/ventas']])
      window.dispatchEvent(
        new MessageEvent('message', {
          data: { type: 'muelle:height', value: 99999 },
          source: frame.contentWindow,
        }),
      )
      await nextTick()
      expect(frame.style.height).toBe('2400px')
    })
  })

  describe('a widget on the board', () => {
    it('draws its chart in its own kind and colour', async () => {
      const { el } = await mount(TableroWidget, {
        widget: ventas,
        payload: chartPayload,
        canEdit: true,
      })
      expect(el.textContent).toContain('Ventas por día')
      const chart = el.querySelector('[data-chart]')
      expect(chart.dataset.chart).toBe('bar')
      expect(chart.dataset.color).toBe('#e34948')
      expect(el.querySelector('[data-testid="widget-edit"]')).not.toBeNull()
    })

    it('a Resultados card carries the widget title', async () => {
      const { el } = await mount(TableroWidget, {
        widget: { ...ventas, tipo: 'numero', titulo: 'Ventas de la tienda' },
        payload: {
          kind: 'card',
          currency: 'MXN',
          card: {
            key: 'ventas',
            label: 'Sales',
            value: 12590,
            format: 'money',
          },
        },
      })
      expect(el.querySelector('h2').textContent).toContain(
        'Ventas de la tienda',
      )
      expect(el.textContent).not.toContain('Sales')
    })

    it('a reader sees no pencil', async () => {
      const { el } = await mount(TableroWidget, {
        widget: ventas,
        payload: chartPayload,
        canEdit: false,
      })
      expect(el.querySelector('[data-testid="widget-edit"]')).toBeNull()
    })

    it('says why it is blocked and offers a retry only when one helps', async () => {
      const { el } = await mount(TableroWidget, {
        widget: ventas,
        payload: {
          kind: 'blocked',
          reason: 'No tienes acceso a la cobranza.',
          retry: false,
        },
      })
      expect(
        el.querySelector('[data-testid="widget-blocked"]').textContent,
      ).toContain('No tienes acceso a la cobranza.')
      expect(el.textContent).not.toContain('Reintentar')
    })

    it('a table shows rows, a number its figure', async () => {
      const { el } = await mount(TableroWidget, {
        widget: { ...ventas, tipo: 'tabla' },
        payload: {
          kind: 'table',
          columns: ['Cliente', 'Saldo'],
          rows: [['Ana', '$1,200.00']],
        },
      })
      expect(el.querySelector('tbody').textContent).toContain('Ana')
      const number = await mount(TableroWidget, {
        widget: { ...ventas, tipo: 'numero' },
        payload: {
          kind: 'number',
          text: '$12,520.00',
          label: 'Ventas del mes',
        },
      })
      expect(number.el.textContent).toContain('$12,520.00')
    })

    it('rows for every payload kind', () => {
      expect(rowsFor(chartPayload).rows).toEqual([
        ['2026-11-01', 1200],
        ['2026-11-02', 900],
      ])
      expect(
        rowsFor({
          kind: 'card',
          card: { items: [{ label: 'Ana', value_text: '$5' }] },
        }).rows,
      ).toEqual([['Ana', '$5']])
      expect(rowsFor({ kind: 'blocked' })).toBeNull()
    })
  })

  describe('the widget editor', () => {
    it('names the source a widget already reads, never its id', async () => {
      const { el } = await mount(WidgetSheet, {
        open: true,
        widget: {
          ...ventas,
          fuente: { id: 'resultados.tendencia', params: {} },
        },
      })
      const pick = el.querySelector('[data-testid="fuente-pick"]')
      expect(pick.textContent).toContain('Tendencia diaria')
      expect(el.textContent).not.toContain('resultados.tendencia')
    })
  })
})

describe('organigrama', () => {
  beforeAll(() => useStubs('organigrama'))

  const person = (employee, full_name, extra = {}) => ({
    employee,
    full_name,
    user: `${employee}@example.invalid`,
    puesto: '',
    designation: null,
    reports_to: null,
    loose: !extra.reports_to,
    boss_gone: false,
    boss_hidden: false,
    capabilities: [],
    can_do: [],
    can_do_more: 0,
    editable: true,
    blocked: null,
    ...extra,
  })

  const TEAM = [
    person('E1', 'Diana Dueña', {
      puesto: 'Dueño',
      capabilities: ['cobrar', 'dinero'],
    }),
    person('E2', 'Teresa García', {
      puesto: 'Encargado',
      reports_to: 'E1',
      capabilities: ['cobrar', 'autorizar'],
      sees_reports: true,
      can_do: ['autorizar ventas, descuentos y clientes', 'cobrar en la caja'],
      can_do_more: 1,
    }),
    person('E3', 'Ana Cajera', {
      puesto: 'Cajero',
      reports_to: 'E2',
      capabilities: ['cobrar'],
    }),
    person('E4', 'Brandon López', {
      puesto: 'Técnico',
      designation: 'Técnico de celulares',
    }),
  ]

  describe('organigrama tree', () => {
    it('nests people under whom they report to, the owner first', () => {
      const { roots, nodes } = buildTree(TEAM)
      expect(roots.map((r) => r.employee)).toEqual(['E1', 'E4'])
      expect(nodes.get('E1').children.map((c) => c.employee)).toEqual(['E2'])
      expect(nodes.get('E1').total).toBe(2)
      expect([...descendants(nodes.get('E1'))].sort()).toEqual(['E2', 'E3'])
      expect(chainOf('E3', nodes).map((n) => n.employee)).toEqual(['E1', 'E2'])
    })

    it('roots a loop and a hidden boss instead of losing the person', () => {
      const { roots, nodes } = buildTree([
        person('A', 'Ana', { reports_to: 'B' }),
        person('B', 'Beto', { reports_to: 'A' }),
        person('C', 'Carla', { reports_to: 'ZZ' }),
      ])
      expect(roots.map((r) => r.employee).sort()).toEqual(['B', 'C'])
      expect(nodes.get('B').children.map((c) => c.employee)).toEqual(['A'])
    })

    it('a search keeps the bosses above a match', () => {
      const { nodes } = buildTree(TEAM)
      expect([...visibleFor('ana', nodes)].sort()).toEqual(['E1', 'E2', 'E3'])
      expect([...visibleFor('celulares', nodes)]).toEqual(['E4'])
      expect(visibleFor('  ', nodes)).toBeNull()
    })

    it('offers every boss but the person’s own team, the current one first', () => {
      const { nodes } = buildTree(TEAM)
      const options = bossOptions('E2', nodes)
      expect(options[0]).toMatchObject({ employee: 'E1', current: true })
      expect(options.find((o) => o.employee === 'E3').under).toBe(true)
      expect(options.some((o) => o.employee === 'E2')).toBe(false)
    })

    it('never drops a person under their own team or where they already are', () => {
      const { nodes } = buildTree(TEAM)
      expect(canDrop(nodes.get('E2'), nodes.get('E3'))).toBe(false)
      expect(canDrop(nodes.get('E2'), nodes.get('E1'))).toBe(false)
      expect(canDrop(nodes.get('E3'), nodes.get('E4'))).toBe(true)
      expect(canDrop(nodes.get('E3'), null)).toBe(true)
      expect(canDrop(nodes.get('E4'), null)).toBe(false)
      expect(
        canDrop({ ...nodes.get('E3'), editable: false }, nodes.get('E4')),
      ).toBe(false)
    })

    it('the lens answers who can, and a move shows before the server', () => {
      expect([...lensSet('autorizar', TEAM)]).toEqual(['E2'])
      expect(lensSet('', TEAM)).toBeNull()
      const moved = withMove(TEAM, 'E4', 'E2')
      expect(moved.find((p) => p.employee === 'E4')).toMatchObject({
        reports_to: 'E2',
        loose: false,
      })
      expect(roleLine(TEAM[3])).toBe('Técnico, Técnico de celulares')
    })

    it('says what each person sees of prospects and deals', () => {
      expect(crmLine(null)).toBe('')
      expect(crmLine({ scope: 'all' })).toBe('Sees every prospect and deal.')
      expect(crmLine({ scope: 'own', shops: ['Centro'] })).toBe(
        'Sees their own prospects and deals. Also those of Centro.',
      )
      expect(crmLine({ scope: 'team', team: 1 })).toBe(
        'Sees their own prospects and deals and those of the person under them.',
      )
      expect(crmLine({ scope: 'team', team: 3, unowned: true })).toBe(
        'Sees their own prospects and deals and those of the 3 people under them. Also the ones nobody owns yet.',
      )
    })

    it('a new boss gains prospects only when the chart decides and they lack them', () => {
      const on = {
        state: { enabled: true, follows_org_chart: true },
        people: {
          'E2@example.invalid': { scope: 'team', team: 1 },
          'E1@example.invalid': { scope: 'all' },
          'E4@example.invalid': { scope: 'own' },
        },
      }
      const [diana, teresa, ana, brandon] = TEAM
      expect(crmGain(on, brandon, teresa)).toBe(true)
      expect(crmGain(on, brandon, diana)).toBe(false) // already sees all
      expect(crmGain(on, ana, teresa)).toBe(false) // Ana does not use prospects
      expect(
        crmGain({ ...on, state: { enabled: false } }, brandon, teresa),
      ).toBe(false)
    })
  })

  // ── The page ──

  const cleanups = []

  afterEach(() => {
    cleanups.splice(0).forEach((fn) => fn())
    vi.resetAllMocks()
  })

  const originalWidth = window.innerWidth

  function resize(width) {
    window.innerWidth = width
    window.dispatchEvent(new Event('resize'))
  }

  afterEach(() => resize(originalWidth))

  const flush = async (n = 10) => {
    for (let i = 0; i < n; i++) {
      await new Promise((r) => setTimeout(r, 0))
      await nextTick()
    }
  }

  const text = (el) => el.textContent.replace(/\s+/g, ' ')

  const CHART = (extra = {}) => ({
    hr: false,
    capabilities: [
      { key: 'cobrar', label: 'Charge at the register', count: 3 },
      { key: 'autorizar', label: 'Authorize discounts and sales', count: 1 },
    ],
    people: TEAM,
    without_record: [],
    suggestion: { boss: 'E1', boss_name: 'Diana Dueña', people: ['E4'] },
    companies: ['Grupo'],
    guard: null,
    ...extra,
  })

  function answer(map) {
    equipoApi.mockImplementation(async (method, args) => {
      const key = method.split('.').pop()
      const value = map[key]
      if (value instanceof Error) throw value
      return typeof value === 'function' ? value(args) : value
    })
  }

  async function mountPage(path = '/equipo/organigrama') {
    const page = { template: '<div />' }
    const router = createRouter({
      history: createMemoryHistory('/crm'),
      routes: [
        { path: '/equipo', name: 'Equipo', component: page },
        {
          path: '/equipo/persona/:employee',
          name: 'EquipoPersona',
          component: page,
        },
        {
          path: '/equipo/organigrama',
          name: 'EquipoOrganigrama',
          component: page,
        },
      ],
    })
    await router.push(path)
    const el = document.createElement('div')
    document.body.appendChild(el)
    const app = createApp(EquipoOrganigrama)
    app.config.globalProperties.__ = globalThis.__
    app.use(router).mount(el)
    cleanups.push(() => {
      app.unmount()
      el.remove()
    })
    await flush()
    return { el, router }
  }

  const names = (el) =>
    [...el.querySelectorAll('[data-testid=org-name]')].map((n) =>
      n.textContent.trim(),
    )

  describe('Organigrama page', () => {
    beforeEach(() => resize(1280))

    it('draws the tree with the owner on top and the loose person beside', async () => {
      answer({ get_chart: CHART() })
      const { el } = await mountPage()
      expect(names(el)).toEqual([
        'Diana Dueña',
        'Teresa García',
        'Ana Cajera',
        'Brandon López',
      ])
      expect(text(el.querySelector('[data-testid=org-summary]'))).toContain(
        '4 people',
      )
      expect(text(el.querySelector('[data-testid=org-suggestion]'))).toContain(
        'Brandon López reports to nobody.',
      )
      // The desk's pane: who can do what, before anyone is picked.
      expect(text(el.querySelector('[data-testid=org-pane]'))).toContain(
        'Charge at the register',
      )
    })

    it('a lens says who can and marks them on the tree', async () => {
      answer({ get_chart: CHART() })
      const { el, router } = await mountPage(
        '/equipo/organigrama?puede=autorizar',
      )
      expect(router.currentRoute.value.query.puede).toBe('autorizar')
      expect(text(el.querySelector('[data-testid=org-lens-line]'))).toContain(
        'Only Teresa García can: Authorize discounts and sales.',
      )
    })

    it('a tap opens the person beside the tree with their boss and team', async () => {
      answer({ get_chart: CHART() })
      const { el, router } = await mountPage()
      const rows = [...el.querySelectorAll('[data-testid=org-row]')]
      rows[1].click()
      await flush()
      expect(router.currentRoute.value.query.persona).toBe('E2')
      const pane = el.querySelector('[data-testid=org-pane]')
      expect(
        text(pane.querySelector('[data-testid=org-persona-boss]')).trim(),
      ).toBe('Diana Dueña')
      expect(
        text(pane.querySelector('[data-testid=org-persona-team]')),
      ).toContain('Ana Cajera')
      expect(text(pane)).toContain('Everything their roles allow (3)')
      // The tree is a permission: her user, limited to her own record, opens her team's.
      expect(
        pane.querySelector('[data-testid=org-persona-sees]'),
      ).not.toBeNull()
    })

    it('the suggestion moves the loose people in one request', async () => {
      const moved = vi.fn(() => ({
        ok: true,
        moved: ['E4'],
        message: 'Done: 1 people now report to Diana Dueña.',
      }))
      answer({ get_chart: CHART(), set_reports_to_many: moved })
      const { el } = await mountPage()
      el.querySelector('[data-testid=org-suggestion-apply]').click()
      await flush()
      expect(moved).toHaveBeenCalledWith({
        employees: ['E4'],
        reports_to: 'E1',
      })
      expect(el.querySelector('[data-testid=org-suggestion]')).toBeNull()
      expect(text(el.querySelector('[data-testid=org-notice]'))).toContain(
        'Done',
      )
    })

    it('a refused move puts the tree back and says why', async () => {
      const error = new Error('refused')
      error.messages = ['Only the owner changes whom an owner reports to.']
      answer({ get_chart: CHART(), set_reports_to_many: error })
      const { el } = await mountPage()
      el.querySelector('[data-testid=org-suggestion-apply]').click()
      await flush()
      expect(el.querySelector('[data-testid=org-suggestion]')).not.toBeNull()
      expect(text(el.querySelector('[data-testid=org-notice]'))).toContain(
        'Only the owner',
      )
    })

    it('the chart can decide who sees whose prospects and deals', async () => {
      const state = (enabled) => ({
        enabled,
        org_chart_available: true,
        follows_org_chart: true,
        can_change: true,
      })
      let on = false
      const scopes = () => ({
        state: state(on),
        people: on
          ? {
              'E1@example.invalid': { scope: 'all' },
              'E2@example.invalid': { scope: 'team', team: 1, unowned: true },
              'E4@example.invalid': { scope: 'own' },
            }
          : {
              'E1@example.invalid': { scope: 'all' },
              'E2@example.invalid': { scope: 'all' },
              'E4@example.invalid': { scope: 'own' },
            },
      })
      const follow = vi.fn(({ on: value }) => {
        on = Boolean(value)
        return {
          state: state(on),
          message:
            'Done: each boss sees the prospects and deals of whoever reports to them.',
        }
      })
      const moved = vi.fn(() => ({
        ok: true,
        message: 'Done: Brandon López now reports to Teresa García.',
      }))
      answer({
        get_chart: CHART(),
        people_scope: scopes,
        follow_org_chart: follow,
        set_reports_to: moved,
      })
      const { el, router } = await mountPage()
      const toggle = el.querySelector('[data-testid=org-crm-switch]')
      expect(toggle.getAttribute('aria-checked')).toBe('false')
      toggle.click()
      await flush()
      expect(follow).toHaveBeenCalledWith({ on: 1 })
      expect(toggle.getAttribute('aria-checked')).toBe('true')
      expect(text(el.querySelector('[data-testid=org-notice]'))).toContain(
        'Done: each boss',
      )

      await router.replace({ query: { persona: 'E2' } })
      await flush()
      expect(text(el.querySelector('[data-testid=org-persona-crm]'))).toContain(
        'and those of the person under them. Also the ones nobody owns',
      )

      // Brandon goes under Teresa: the picker says what she will see, the notice too.
      await router.replace({ query: { persona: 'E4' } })
      await flush()
      el.querySelector('[data-testid=org-persona-move]').click()
      // The picker is an async component: it mounts on its first open.
      const option = await vi.waitFor(() => {
        const found = document.querySelector('[data-testid=org-reporta-E2]')
        if (!found) throw new Error('the picker is not open yet')
        return found
      })
      expect(text(option)).toContain(
        'Will see their employee record, prospects and deals',
      )
      option.click()
      await flush()
      expect(moved).toHaveBeenCalledWith({ employee: 'E4', reports_to: 'E2' })
      expect(text(el.querySelector('[data-testid=org-notice]'))).toContain(
        'Teresa García also sees their prospects and deals.',
      )
    })

    it('who cannot change it reads where prospects stand', async () => {
      answer({
        get_chart: CHART(),
        people_scope: {
          state: {
            enabled: true,
            org_chart_available: true,
            follows_org_chart: true,
            can_change: false,
          },
          people: {},
        },
      })
      const { el } = await mountPage()
      const section = el.querySelector('[data-testid=org-crm]')
      expect(section.querySelector('[data-testid=org-crm-switch]')).toBeNull()
      expect(text(section)).toContain(
        'Bosses see the prospects and deals of their team.',
      )
    })

    it('a guard explains and offers the way back to Equipo', async () => {
      answer({
        get_chart: CHART({
          people: [],
          guard: {
            code: 'no_employee_access',
            message: 'No access.',
            actions: [],
          },
        }),
      })
      const { el } = await mountPage()
      expect(text(el.querySelector('[data-testid=org-guard]'))).toContain(
        'No access.',
      )
      expect(el.querySelector('[data-testid=org-tree]')).toBeNull()
    })
  })
})
