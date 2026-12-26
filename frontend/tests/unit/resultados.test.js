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
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import {
  accessRequest,
  axisLabel,
  boardHref,
  cardSpan,
  cardState,
  cardTitle,
  clockText,
  compactValue,
  dayText,
  deltaChip,
  documentFromMemory,
  drillHref,
  fetchDocument,
  formatValue,
  lensFromMemory,
  lensMatch,
  lensToMemory,
  paymentSplit,
  productHref,
  readLensQuery,
  readQuery,
  routerPath,
  rowFromMemory,
  rowRoute,
  saleLine,
  saleState,
  toQuery,
  walkInName,
} from '../../src/composables/useResultados.js'
import { accesos } from '../../src/composables/useHoy.js'
import { hostedModules } from '../../src/composables/muelleShell.js'
import { recoveryModule } from '../../src/utils/shellRoutes.js'
import ResultadosCard from '../../src/components/resultados/ResultadosCard.vue'
import ResultadosChart from '../../src/components/resultados/ResultadosChart.vue'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  itemCount,
  localDay,
  ticketChips,
  ticketCustomer,
  ticketDetails,
  ticketLine,
  ticketProfit,
  ticketRepair,
  invoiceZipHref,
  ticketSteps,
  ticketTotals,
} from '../../src/composables/resultadosTicket.js'
import {
  bucketText,
  trendAxis,
  trendBuckets,
  trendGrain,
  trendLabels,
} from '../../src/components/resultados/trendBars.js'
import ResultadosTrend from '../../src/components/resultados/ResultadosTrend.vue'
import { formatCurrency } from '@/utils/tenantFormat'
import EquipoMetas from '@/pages/EquipoMetas.vue'
import {
  barWidth,
  blankGoal,
  groupedIndicators,
  lineText,
  metText,
  periodFromQuery,
  periodQuery,
} from '@/composables/useMetas'
import ResultadosDocumentos from '@/pages/ResultadosDocumentos.vue'
import { useStubs } from './helpers/mockSwitch.js'
import { at, mountPage, text } from './helpers/planeacion.js'

const spaced = (text) => text.replace(/[\u00a0\u202f]/g, ' ')

vi.mock('frappe-ui', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      resultados: () => ({
        Button: {
          props: ['label'],
          emits: ['click'],
          setup:
            (props, { emit }) =>
            () =>
              h('button', { onClick: () => emit('click') }, props.label),
        },
        Dropdown: {
          props: ['options', 'align'],
          setup:
            (_p, { slots }) =>
            () =>
              h('div', slots.default?.()),
        },
        FormControl: (props, { attrs }) =>
          h('input', { type: attrs.type, placeholder: attrs.placeholder }),
        call: vi.fn(),
      }),
      resultadosTicket: () => ({ call: vi.fn(), toast: {} }),
    },
    importOriginal,
  ),
)

describe('resultados', () => {
  beforeAll(() => useStubs('resultados'))

  describe('period and comparison live in the URL', () => {
    it('reads known values and falls back to Mes vs anterior', () => {
      expect(readQuery({})).toEqual({
        periodo: 'mes',
        compara: 'anterior',
        empresa: '',
        tienda: '',
      })
      expect(
        readQuery({
          periodo: 'hoy',
          compara: 'anio',
          empresa: 'Doco',
          tienda: 'T1',
        }),
      ).toEqual({
        periodo: 'hoy',
        compara: 'anio',
        empresa: 'Doco',
        tienda: 'T1',
      })
      expect(readQuery({ periodo: 'year', compara: '<b>' })).toMatchObject({
        periodo: 'mes',
        compara: 'anterior',
      })
      expect(readQuery({ periodo: ['semana', 'hoy'] }).periodo).toBe('semana')
      expect(readQuery({ tienda: 'x'.repeat(500) }).tienda).toHaveLength(140)
    })

    it('writes only what differs from the defaults, and round-trips', () => {
      expect(toQuery(readQuery({}))).toEqual({})
      const state = {
        periodo: 'semana',
        compara: 'no',
        empresa: 'Doco',
        tienda: 'T1',
      }
      expect(readQuery(toQuery(state))).toEqual(state)
    })

    it('Ayer, Mes anterior and a date range; a broken range is Mes', () => {
      expect(readQuery({ periodo: 'ayer' }).periodo).toBe('ayer')
      expect(readQuery({ periodo: 'mes_anterior' }).periodo).toBe(
        'mes_anterior',
      )
      const range = readQuery({
        periodo: 'rango',
        desde: '2026-10-09',
        hasta: '2026-09-20',
      })
      expect(range).toMatchObject({
        periodo: 'rango',
        desde: '2026-09-20',
        hasta: '2026-10-09',
      })
      expect(toQuery(range)).toEqual({
        periodo: 'rango',
        desde: '2026-09-20',
        hasta: '2026-10-09',
      })
      expect(readQuery(toQuery(range))).toEqual(range)
      for (const [desde, hasta] of [
        ['2026-10-09', undefined],
        ['2026-02-30', '2026-03-01'],
        ['ayer', '2026-03-01'],
      ]) {
        const state = readQuery({ periodo: 'rango', desde, hasta })
        expect(state.periodo).toBe('mes')
        expect(state).not.toHaveProperty('desde')
      }
      expect(
        readLensQuery({
          tipo: 'ventas',
          periodo: 'rango',
          desde: '2026-09-01',
          hasta: '2026-09-30',
        }),
      ).toMatchObject({ desde: '2026-09-01', hasta: '2026-09-30' })
    })

    it('the lens keeps the board query and picks a known list', () => {
      expect(readLensQuery({ tipo: 'cierres', periodo: 'hoy' })).toMatchObject({
        tipo: 'cierres',
        periodo: 'hoy',
      })
      expect(readLensQuery({ tipo: 'nope' }).tipo).toBe('ventas')
      expect(
        boardHref({
          periodo: 'hoy',
          compara: 'anterior',
          empresa: '',
          tienda: 'T1',
        }),
      ).toBe('/crm/resultados?periodo=hoy&tienda=T1')
      expect(boardHref(readQuery({}))).toBe('/crm/resultados')
    })
  })

  describe('drills carry the way back', () => {
    const back = '/crm/resultados?periodo=hoy&compara=anio'

    it('a lens drill keeps the query and adds return_to and return_label', () => {
      const href = drillHref(
        {
          path: '/crm/resultados/documentos',
          query: { tipo: 'ventas', periodo: 'hoy' },
        },
        back,
      )
      const url = new URL(href, 'https://x.invalid')
      expect(url.pathname).toBe('/crm/resultados/documentos')
      expect(url.searchParams.get('tipo')).toBe('ventas')
      expect(url.searchParams.get('return_to')).toBe(back)
      expect(url.searchParams.get('return_label')).toBe('Resultados')
      expect(routerPath(href)).toBe(href.slice(4))
    })

    it('a Taller drill opens the orders queue by plain link with the same return', () => {
      const href = drillHref(
        { path: '/taller/orders', query: { group: 'ready' } },
        back,
      )
      const url = new URL(href, 'https://x.invalid')
      expect(url.pathname).toBe('/taller/orders')
      expect(url.searchParams.get('group')).toBe('ready')
      expect(url.searchParams.get('return_to')).toBe(back)
      expect(routerPath(href)).toBeNull()
    })

    it('refuses a drill outside the Muelle apps', () => {
      expect(drillHref({ href: 'https://evil.invalid/x' }, back)).toBeNull()
      expect(drillHref({ path: '//evil.invalid/crm/x' }, back)).toBeNull()
      expect(drillHref(null, back)).toBeNull()
    })

    it('a lens row opens its Ventas deal, its customer or the ticket, and comes back to the lens', () => {
      const lens = '/crm/resultados/documentos?tipo=ventas&periodo=hoy'
      const deal = new URL(
        rowRoute(
          { doctype: 'Sales Invoice', name: 'SINV-1', deal: 'CRM-DEAL-1' },
          lens,
        ),
        'https://x.invalid',
      )
      expect(deal.pathname).toBe('/crm/ventas/deal/CRM-DEAL-1')
      expect(deal.searchParams.get('return_to')).toBe(lens)
      const ticket = new URL(
        rowRoute({ doctype: 'Sales Invoice', name: 'SINV 1' }, lens),
        'https://x.invalid',
      )
      expect(ticket.pathname).toBe(
        '/crm/resultados/documento/Sales%20Invoice/SINV%201',
      )
      // The shell's back arrow returns to the lens, not to the board.
      expect(ticket.searchParams.get('list')).toBe(
        '/resultados/documentos?tipo=ventas&periodo=hoy',
      )
      const customer = new URL(
        rowRoute({ doctype: 'Customer', name: 'Ana' }, lens),
        'https://x.invalid',
      )
      expect(customer.pathname).toBe('/crm/contactos/customer/Ana')
    })
  })

  describe('card states and numbers', () => {
    it('loading, blocked, error, empty and ready', () => {
      expect(cardState(null, { loading: true })).toBe('loading')
      expect(cardState(null)).toBe('empty')
      expect(
        cardState({ key: 'margen', blocked_reason: 'Solo contabilidad' }),
      ).toBe('blocked')
      expect(
        cardState({ key: 'ventas', blocked_reason: 'No cargó', retry: true }),
      ).toBe('error')
      expect(cardState({ key: 'ventas', value: null })).toBe('empty')
      expect(cardState({ key: 'ventas', value: 0 })).toBe('ready')
    })

    it('a missing value is a dash, never a zero', () => {
      expect(formatValue(null, 'money', 'MXN')).toBe('—')
      expect(formatValue(undefined, 'count')).toBe('—')
      expect(formatValue(12, 'count')).toBe((12).toLocaleString())
      expect(formatValue(-5, 'signed_money', 'MXN')).not.toMatch(/^\+/)
      expect(formatValue(5, 'signed_money', 'MXN')).toMatch(/^\+/)
    })

    it('delta chips use points for margin and vanish without a comparison', () => {
      expect(deltaChip({ delta_pct: 6 }, 'anterior')).toMatchObject({
        tone: 'up',
      })
      expect(
        deltaChip({ delta_pct: -1.4, delta_unit: 'pp' }, 'anterior').label,
      ).toMatch(/pp$/)
      expect(deltaChip({ delta_pct: 6 }, 'no')).toBeNull()
      // More returns is bad news: red, though the arrow still points up.
      expect(
        deltaChip({ delta_pct: 20, invert: true }, 'anterior'),
      ).toMatchObject({ tone: 'down', arrow: 'up' })
      expect(
        deltaChip({ delta_pct: -20, invert: true }, 'anterior'),
      ).toMatchObject({ tone: 'up', arrow: 'down' })
      expect(deltaChip({ delta_pct: null }, 'anterior')).toBeNull()
    })

    it('the access request names the card and its reason', () => {
      const text = accessRequest({
        key: 'margen',
        label: 'Margen',
        blocked_reason: 'Solo contabilidad ve el margen.',
      })
      expect(text).toContain('Margen')
      expect(text).toContain('Solo contabilidad ve el margen.')
    })
  })

  describe('ResultadosCard', () => {
    let app
    afterEach(() => app?.unmount())

    async function mount(props) {
      const router = createRouter({
        history: createMemoryHistory('/crm'),
        routes: [{ path: '/:any(.*)*', component: { render: () => null } }],
      })
      const root = document.createElement('div')
      document.body.appendChild(root)
      app = createApp({ render: () => h(ResultadosCard, props) })
      app.config.globalProperties.__ = globalThis.__
      app.use(router)
      app.mount(root)
      await nextTick()
      return root
    }

    it('shows a skeleton while loading', async () => {
      const root = await mount({ cardKey: 'ventas', card: null, loading: true })
      expect(root.querySelector('[data-state="loading"]')).not.toBeNull()
      expect(root.textContent).not.toMatch(/\$|0/)
    })

    it('a blocked card shows its reason and the access request, never a number', async () => {
      const root = await mount({
        cardKey: 'margen',
        card: {
          key: 'margen',
          label: 'Margen',
          blocked_reason: 'Solo contabilidad ve el margen.',
        },
      })
      expect(root.querySelector('[data-testid="guard"]').textContent).toContain(
        'Solo contabilidad ve el margen.',
      )
      expect(root.textContent).toContain('Copy access request')
      expect(root.querySelector('[data-testid="delta"]')).toBeNull()
    })

    it('a card with nothing to measure explains why instead of showing zero', async () => {
      const root = await mount({
        cardKey: 'margen',
        card: {
          key: 'margen',
          label: 'Margen',
          value: null,
          note: 'Ninguna venta del periodo tiene costo todavía.',
        },
      })
      expect(root.querySelector('[data-testid="empty"]').textContent).toContain(
        'Ninguna venta del periodo tiene costo',
      )
      expect(root.textContent).not.toMatch(/0 %/)
    })

    it('a failed card offers a retry for that card only', async () => {
      const onRetry = vi.fn()
      const root = await mount({
        cardKey: 'ventas',
        card: {
          key: 'ventas',
          blocked_reason: 'No pudimos cargar esta tarjeta.',
          retry: true,
        },
        onRetry,
      })
      root.querySelector('button').click()
      expect(onRetry).toHaveBeenCalledWith('ventas')
    })

    it('a ready card links its attention line and its list with the way back', async () => {
      const back = '/crm/resultados?periodo=hoy'
      const root = await mount({
        cardKey: 'reparaciones',
        back,
        card: {
          key: 'reparaciones',
          label: 'Reparaciones',
          format: 'count',
          value: 9,
          delta_pct: null,
          attention: {
            label: '7 listas sin recoger',
            drill: { path: '/taller/orders', query: { group: 'ready' } },
          },
          drill: {
            label: 'Ver órdenes abiertas',
            path: '/taller/orders',
            query: { group: 'open' },
          },
        },
      })
      const attention = root.querySelector('[data-testid="attention"]')
      expect(attention.textContent).toContain('7 listas sin recoger')
      const url = new URL(attention.getAttribute('href'), 'https://x.invalid')
      expect(url.pathname).toBe('/taller/orders')
      expect(url.searchParams.get('return_to')).toBe(back)
      expect(
        root.querySelector('[data-testid="drill"]').getAttribute('href'),
      ).toContain('group=open')
    })
  })

  describe('board layout helpers', () => {
    it('wide cards span two columns and full cards the row', () => {
      expect(cardSpan('')).toBe('')
      expect(cardSpan('wide')).toBe('sm:col-span-2 lg:col-span-2')
      expect(cardSpan('full')).toBe('sm:col-span-2 lg:col-span-4')
      expect(cardSpan('', 3)).toBe('lg:col-span-3')
    })

    // The specs' shop is in Mexico; the runner's own language is not Spanish.
    it("weekday 0 is Monday, and days and hours read in the shop's language", () => {
      expect(axisLabel('weekday', 0, true)).toBe('lunes')
      expect(spaced(axisLabel('hour', 13))).toBe('1 p.m.')
      expect(dayText('2026-12-05')).toBe('5 dic')
      expect(
        bucketText({ from: '2026-11-01', to: '2026-11-30' }, 'month'),
      ).toBe('nov 2026')
    })

    it("chart amounts read in the shop's format, never the phone's «MX$»", () => {
      expect(spaced(compactValue(20000, 'money', 'MXN'))).toBe('$20 k')
      expect(compactValue(5401, 'money', 'MXN')).not.toContain('MX$')
      expect(compactValue(20000, 'money')).not.toContain('MX$')
    })
  })

  describe('ResultadosChart', () => {
    let app
    afterEach(() => app?.unmount())

    async function mount(props) {
      const router = createRouter({
        history: createMemoryHistory('/crm'),
        routes: [{ path: '/:any(.*)*', component: { render: () => null } }],
      })
      const root = document.createElement('div')
      document.body.appendChild(root)
      app = createApp({ render: () => h(ResultadosChart, props) })
      app.config.globalProperties.__ = globalThis.__
      app.use(router)
      app.mount(root)
      await nextTick()
      return root
    }

    it('draws the trend as a bar per day, the comparison over them unless off', async () => {
      const chart = {
        type: 'trend',
        points: [
          { date: '2026-10-01', value: 100, tickets: 2 },
          { date: '2026-10-02', value: 300, tickets: 4 },
        ],
        prev: [
          { date: '2026-09-01', value: 50 },
          { date: '2026-09-02', value: 80 },
        ],
      }
      let root = await mount({ chart, currency: 'MXN' })
      expect(root.querySelectorAll('[data-testid="trend-bar"]')).toHaveLength(2)
      expect(root.querySelector('[data-testid="trend-prev"]')).not.toBeNull()
      app.unmount()
      root = await mount({ chart, currency: 'MXN', compara: 'no' })
      expect(root.querySelectorAll('[data-testid="trend-bar"]')).toHaveLength(2)
      expect(root.querySelector('[data-testid="trend-prev"]')).toBeNull()
    })

    it('ranked rows link their record, filter the board, and fold after six', async () => {
      const onFilter = vi.fn()
      const rows = Array.from({ length: 8 }, (_, i) => ({
        label: `Fila ${i}`,
        value: 100 - i,
      }))
      rows[0].drill = { href: '/crm/productos/ABC' }
      rows[1].filter = { tienda: 'T2' }
      const root = await mount({
        chart: { type: 'bars', format: 'money', rows },
        back: '/crm/resultados',
        onFilter,
      })
      const items = root.querySelectorAll('[data-testid="chart-bars"] > li')
      expect(items).toHaveLength(7) // six rows and «Show 2 more»
      const link = items[0].querySelector('a')
      expect(link.getAttribute('href')).toContain('/crm/productos/ABC')
      expect(link.getAttribute('href')).toContain('return_to=')
      const filter = items[1].querySelector('a')
      expect(filter.getAttribute('href')).toBe('/crm/resultados?tienda=T2')
      filter.click()
      expect(onFilter).toHaveBeenCalledWith({ tienda: 'T2' })
      items[6].querySelector('button').click()
      await nextTick()
      expect(
        root.querySelectorAll('[data-testid="chart-bars"] > li'),
      ).toHaveLength(9)
    })

    it('columns highlight the peak; the heatmap has one row per weekday', async () => {
      let root = await mount({
        chart: {
          type: 'columns',
          axis: 'hour',
          format: 'count',
          rows: [
            { key: 9, value: 1 },
            { key: 10, value: 5 },
          ],
        },
      })
      expect(
        root.querySelector('[data-testid="chart-columns"]').textContent,
      ).toContain('5')
      app.unmount()
      root = await mount({
        chart: {
          type: 'heatmap',
          format: 'money',
          hours: [9, 10],
          values: Array.from({ length: 7 }, () => [0, 10]),
        },
      })
      expect(root.querySelectorAll('tbody tr')).toHaveLength(7)
    })
  })

  describe('shell wiring', () => {
    it('Resultados is hosted under Dinero order and recovers on its own path', () => {
      const keys = hostedModules.map((m) => m.key)
      expect(keys).toContain('resultados')
      expect(keys.indexOf('resultados')).toBe(keys.indexOf('gastos') + 1)
      expect(hostedModules.find((m) => m.key === 'resultados')).toMatchObject({
        icon: 'lucide-chart-column',
        to: '/resultados',
      })
      expect(recoveryModule('/resultados/documentos?tipo=ventas')).toBe(
        'resultados',
      )
    })

    it('Hoy offers one Resultados shortcut, only when the module is on', () => {
      const boot = (enabled) => ({
        modules: {
          resultados: {
            key: 'resultados',
            enabled,
            capabilities: { read: enabled },
          },
        },
      })
      expect(accesos(boot(true)).map((i) => i.key)).toEqual(['resultados.read'])
      expect(accesos(boot(true))[0].to).toBe('/resultados')
      expect(accesos(boot(false))).toEqual([])
    })
  })

  describe('Resultados: the walk-in customer and es-MX numbers', () => {
    it('reads «Público en general» on the list and the record', () => {
      expect(walkInName('Publico en General')).toBe('Público en general')
      expect(walkInName(' público en general ')).toBe('Público en general')
      expect(walkInName('CellCity')).toBe('CellCity')
      expect(walkInName('')).toBe('')
    })
    it('formats percents and counts in es-MX whatever the browser locale', () => {
      expect(formatValue(1234.56, 'percent')).toBe('1,234.6 %')
      expect(formatValue(2179, 'count')).toBe('2,179')
      expect(deltaChip({ delta_pct: -84.6 }, 'anterior')).toMatchObject({
        label: '−84.6 %',
        tone: 'down',
      })
    })
  })

  describe('Recomendación (Encuestas) on the board', () => {
    let app
    afterEach(() => app?.unmount())

    it('reads like the Encuestas page: a signed number, no unit', () => {
      expect(formatValue(40, 'signed')).toBe('+40')
      expect(formatValue(-25, 'signed')).toBe('-25')
      expect(formatValue(0, 'signed')).toBe('0')
      expect(formatValue(null, 'signed')).toBe('—')
      expect(cardTitle('encuestas')).toBe('Recommendation')
    })

    it('shows the number, the three groups and opens Encuestas', async () => {
      const router = createRouter({
        history: createMemoryHistory('/crm'),
        routes: [{ path: '/:any(.*)*', component: { render: () => null } }],
      })
      const root = document.createElement('div')
      document.body.appendChild(root)
      app = createApp({
        render: () =>
          h(ResultadosCard, {
            cardKey: 'encuestas',
            back: '/crm/resultados',
            card: {
              key: 'encuestas',
              label: 'Recomendación',
              format: 'signed',
              value: 40,
              prev: 20,
              delta_pct: 20,
              delta_unit: 'pp',
              facts: [
                { label: 'Contentos (9–10)', value: 6, format: 'count' },
                { label: 'Neutrales (7–8)', value: 2, format: 'count' },
                { label: 'Inconformes (0–6)', value: 2, format: 'count' },
              ],
              note: '% contentos menos % inconformes',
              drill: {
                label: 'Ver respuestas',
                path: '/crm/encuestas',
                query: { view: 'todas' },
              },
            },
          }),
      })
      app.config.globalProperties.__ = globalThis.__
      app.use(router)
      app.mount(root)
      await nextTick()
      const text = root.textContent.replace(/\s+/g, ' ')
      expect(text).toContain('+40')
      expect(text).toContain('before +20')
      expect(root.querySelector('[data-testid="delta"]').textContent).toContain(
        '+20 pp',
      )
      const facts = [...root.querySelectorAll('dl > div')].map((row) => [
        row.querySelector('dt').textContent.trim(),
        row.querySelector('dd').textContent.trim(),
      ])
      expect(facts).toEqual([
        ['Contentos (9–10)', '6'],
        ['Neutrales (7–8)', '2'],
        ['Inconformes (0–6)', '2'],
      ])
      const url = new URL(
        root.querySelector('[data-testid="drill"]').getAttribute('href'),
        'https://x.invalid',
      )
      expect(url.pathname).toBe('/crm/encuestas')
      expect(url.searchParams.get('view')).toBe('todas')
    })
  })

  describe('a ticket in the lens', () => {
    const sale = {
      doctype: 'Sales Invoice',
      name: 'ACC-SINV-2026-03969',
      title: 'vianey de jesus rojas faustos',
      owner: 'trgc111409',
      posting_time: '16:23',
      amount: 952,
      outstanding: 0,
      status: 'Paid',
      items: [
        { item_code: 'IPN003282', item_name: 'Mica 9D Samsung A16', qty: 1 },
        {
          item_code: 'IPN003707',
          item_name: 'Samsung A16 128GB+4GB Negro',
          qty: 1,
        },
      ],
      items_count: 4,
      payments: [{ mode: 'Cash', amount: 952 }],
    }

    it('the search finds it by what was sold, in any order and without accents', () => {
      expect(lensMatch(sale, 'a16 mica')).toBe(true)
      expect(lensMatch(sale, 'IPN003707')).toBe(true)
      expect(lensMatch(sale, 'vianey')).toBe(true)
      expect(lensMatch(sale, 'iphone')).toBe(false)
    })

    it('reads how it was paid and who rang it', () => {
      expect(saleLine(sale, (m) => (m === 'Cash' ? 'Efectivo' : m))).toBe(
        'Efectivo · trgc111409',
      )
      expect(
        saleLine({ payments: [{ mode: 'Cash' }, { mode: 'Credit Card' }] }),
      ).toBe('Cash + Credit Card')
    })

    it('shows a state only when it changes what the worker does', () => {
      expect(saleState(sale)).toBe(null)
      expect(saleState({ ...sale, outstanding: 200 })).toEqual({
        status: 'Unpaid',
      })
      expect(saleState({ ...sale, return_against: 'X' })).toEqual({
        status: 'Return',
      })
    })

    it('splits the period by payment mode, the biggest first', () => {
      const split = paymentSplit([
        sale,
        { payments: [{ mode: 'Credit Card', amount: 100 }] },
        { payments: [{ mode: 'Cash', amount: 200 }] },
      ])
      expect(split.map((p) => [p.mode, p.amount, p.share])).toEqual([
        ['Cash', 1152, 92],
        ['Credit Card', 100, 8],
      ])
      expect(paymentSplit([])).toEqual([])
    })

    it('a sold item opens its product and comes back to the ticket', () => {
      const back = '/crm/resultados/documento/Sales%20Invoice/X'
      const url = new URL(productHref('IPN 1', back, 'X'), 'https://x.invalid')
      expect(url.pathname).toBe('/crm/productos/IPN%201')
      expect(url.searchParams.get('return_to')).toBe(back)
      expect(productHref('', back)).toBe(null)
    })

    it('posting times read as hours and minutes', () => {
      expect(clockText('16:23:05.123')).toBe('16:23')
      expect(clockText('9:05:00')).toBe('09:05')
      expect(clockText('')).toBe('')
      expect(clockText('nope')).toBe('')
    })
  })

  describe('the lens says what is missing, and no figure', () => {
    const assign = vi.fn()
    let page
    const open = async (status, body) => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => ({
          ok: status === 200,
          status,
          json: async () => body,
          text: async () => JSON.stringify(body),
        })),
      )
      page = await mountPage(ResultadosDocumentos, {
        name: 'ResultadosDocumentos',
        path: '/resultados/documentos',
      })
    }
    const setup = (action) => ({
      message: {
        tipo: 'ventas',
        rows: [],
        setup: { title: 'Falta tu tienda', message: 'Aquí verás.', action },
      },
    })
    beforeEach(() => {
      assign.mockReset()
      vi.stubGlobal('location', {
        hostname: 'shop.test',
        origin: 'http://shop.test',
        assign,
      })
    })
    afterEach(() => {
      page?.unmount()
      vi.unstubAllGlobals()
    })

    it('a shop not set up reads its step, with the door for whom may take it', async () => {
      await open(
        200,
        setup({ label: 'Preparar tiendas', href: '/mercado/settings' }),
      )
      expect(text(at('lens-setup'))).toContain('Falta tu tienda')
      expect(document.querySelector('[role="alert"]')).toBeNull()
      expect(document.querySelector('[type="search"]')).toBeNull()
      expect(at('lens-summary')).toBeNull()
      at('lens-setup-go').click()
      expect(assign.mock.calls[0][0]).toMatch(/^\/mercado\/settings\?/)
    })

    it('a door inside the shell opens without leaving it', async () => {
      await open(
        200,
        setup({ label: 'Preparar tiendas', href: '/crm/tiendas?crear=1' }),
      )
      at('lens-setup-go').click()
      expect(assign).not.toHaveBeenCalled()
      await vi.waitFor(() =>
        expect(page.router.currentRoute.value.path).toBe('/tiendas'),
      )
      const { crear, return_to: back } = page.router.currentRoute.value.query
      expect(crear).toBe('1')
      expect(back).toMatch(/^\/crm\/resultados\/documentos/)
    })

    it('whoever may not take the step gets no door', async () => {
      await open(200, setup(null))
      expect(text(at('lens-setup'))).toContain('Aquí verás.')
      expect(at('lens-setup-go')).toBeNull()
    })

    it('a refusal stays a refusal, without an amount nobody read', async () => {
      await open(403, {
        exc_type: 'PermissionError',
        _server_messages: JSON.stringify([
          JSON.stringify({ message: 'Pide acceso a tu encargado.' }),
        ]),
      })
      const alert = text(document.querySelector('[role="alert"]'))
      expect(alert).toContain('Not allowed')
      expect(alert).toContain('Pide acceso a tu encargado.')
      expect(alert).toContain('Copy access request')
      expect(at('lens-setup')).toBeNull()
      expect(at('lens-summary')).toBeNull()
    })
  })

  describe('the lens answers from memory', () => {
    afterEach(() => vi.unstubAllGlobals())

    it('a list read once shows again at once, and its rows seed their tickets', () => {
      const rows = [{ doctype: 'Sales Invoice', name: 'MEM-1', title: 'Ana' }]
      lensToMemory('k', { rows, capped: false, period: {} })
      expect(lensFromMemory('k').rows).toBe(rows)
      expect(rowFromMemory('Sales Invoice', 'MEM-1').title).toBe('Ana')
      expect(lensFromMemory('other')).toBe(null)
    })

    it('a ticket prefetched on press is read once, and kept for the next open', async () => {
      const fetch = vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({ message: { name: 'MEM-2', items: [] } }),
      }))
      vi.stubGlobal('fetch', fetch)
      const first = fetchDocument('Sales Invoice', 'MEM-2')
      const again = fetchDocument('Sales Invoice', 'MEM-2')
      expect(again).toBe(first)
      await first
      expect(fetch).toHaveBeenCalledTimes(1)
      expect(documentFromMemory('Sales Invoice', 'MEM-2').name).toBe('MEM-2')
    })

    it('a failed read is forgotten, so the next open asks again', async () => {
      const fetch = vi.fn(async () => {
        throw new Error('offline')
      })
      vi.stubGlobal('fetch', fetch)
      await expect(fetchDocument('Sales Invoice', 'MEM-3')).rejects.toBeTruthy()
      await expect(fetchDocument('Sales Invoice', 'MEM-3')).rejects.toBeTruthy()
      expect(fetch).toHaveBeenCalledTimes(2)
      expect(documentFromMemory('Sales Invoice', 'MEM-3')).toBe(null)
    })
  })
})

describe('resultadosTicket', () => {
  beforeAll(() => useStubs('resultadosTicket'))

  const TODAY = '2026-11-17'

  // The shop's pesos (tests/setup.js), whatever the runner's own language.
  const money = (n) => formatCurrency(n, 'MXN')

  // A repair ticket as crm.api.resultados.document sends it.
  function ticket(extra = {}) {
    return {
      doctype: 'Sales Invoice',
      name: 'ACC-SINV-2026-03526',
      docstatus: 1,
      owner: 'jeydici',
      header: {
        status: 'Paid',
        customer: 'Alfredo Oleta',
        customer_name: 'Alfredo Oleta Toledo',
        pos_profile: 'Doco Ventas',
        currency: 'MXN',
        total: 350,
        net_total: 301.72,
        total_taxes_and_charges: 48.28,
        grand_total: 350,
        rounded_total: 350,
        outstanding_amount: 0,
        total_qty: 1,
        ...extra.header,
      },
      items: [
        {
          item_code: 'MO-1',
          item_name: 'Mano de obra',
          qty: 1,
          rate: 350,
          amount: 350,
          price_list_rate: 350,
        },
      ],
      payments: [
        { mode_of_payment: 'Cash', amount: 350 },
        { mode_of_payment: 'Credit Card', amount: 0 },
      ],
      taxes: [
        {
          description: 'IVA 16% (incluido)',
          tax_amount: 48.28,
          included_in_print_rate: 1,
        },
      ],
      register: { pos: true, return_until: '2026-11-19' },
      cfdi: {
        stamped: false,
        self_billing_url: 'https://x.invalid/facturacion?folio=A&total=350.00',
      },
      ...extra,
    }
  }

  describe('the ticket hero', () => {
    it('says how it was paid, that it has no invoice and until when it can be returned', () => {
      const chips = ticketChips(ticket(), TODAY)
      expect(chips.map((c) => c.key)).toEqual(['paid', 'cfdi', 'return'])
      expect(chips[0].label).toBe('Cash')
      expect(chips[1].label).toBe('No invoice yet')
      expect(chips[2].label).toMatch(/^Returnable until /)
    })

    it('a closed return window and a stamped sale read as such', () => {
      const chips = ticketChips(
        ticket({
          cfdi: { stamped: true },
          register: { pos: true, return_until: '2026-11-01' },
        }),
        TODAY,
      )
      expect(chips.find((c) => c.key === 'cfdi').label).toBe('Invoiced (CFDI)')
      expect(chips.find((c) => c.key === 'return').label).toBe(
        'Return window closed',
      )
    })

    it('names the credit provider of a financed sale', () => {
      const chips = ticketChips(
        ticket({ header: { is_financed: 1, credit_provider: 'PayJoy' } }),
        TODAY,
      )
      expect(chips.find((c) => c.key === 'credit').label).toBe(
        'On credit with PayJoy',
      )
    })

    it('counts items in the singular and plural', () => {
      expect(itemCount(1)).toBe('1 item')
      expect(itemCount(3)).toBe('3 items')
    })

    it('today is the device calendar day', () => {
      expect(localDay(new Date(2026, 10, 7, 23, 50))).toBe('2026-11-07')
    })
  })

  describe('what was sold', () => {
    it('a line paints the small copy of its photo, else the photo', () => {
      expect(
        ticketLine({ qty: 1, image: '/files/a.jpg' }, null, 'MXN').image,
      ).toBe('/files/a.jpg')
      expect(
        ticketLine(
          { qty: 1, image: '/files/a.jpg', thumb: '/files/a-card.webp' },
          null,
          'MXN',
        ).image,
      ).toBe('/files/a-card.webp')
    })

    it('a single piece shows no «1 × price» line; a discount and its cost do', () => {
      const plain = ticketLine(ticket().items[0], null, 'MXN')
      expect(plain.detail).toBe('')
      expect(plain.cost).toBe('')
      const line = ticketLine(
        {
          item_name: 'Funda',
          qty: 2,
          rate: 80,
          price_list_rate: 100,
          uom: 'Nos',
        },
        { cost: 60, margin: 77.93 },
        'MXN',
      )
      expect(line.detail).toContain(money(80))
      expect(line.discount).toBe(`${money(40)} off the list price`)
      expect(line.cost).toBe(`Cost ${money(60)} · profit ${money(77.93)}`)
      expect(line.loss).toBe(false)
      expect(
        ticketLine({ qty: 1 }, { cost: 90, margin: -10 }, 'MXN').loss,
      ).toBe(true)
    })
  })

  describe('the payment block', () => {
    it('shows the tax included, the total and nothing owed', () => {
      const rows = ticketTotals(ticket())
      expect(rows.map((r) => r.key)).toEqual(['tax0', 'total'])
      expect(rows[0]).toMatchObject({
        label: 'IVA 16% (incluido)',
        amount: 48.28,
        quiet: true,
      })
    })

    it('a discount shows what it was before, the discount, the change and what is owed', () => {
      const rows = ticketTotals(
        ticket({
          header: {
            total: 400,
            discount_amount: 50,
            additional_discount_percentage: 12.5,
            grand_total: 350,
            change_amount: 50,
            outstanding_amount: 100,
          },
          taxes: [],
        }),
      )
      expect(rows.map((r) => [r.key, r.amount])).toEqual([
        ['before', 400],
        ['discount', -50],
        ['change', 50],
        ['total', 350],
        ['owed', 100],
      ])
      expect(rows[1].label).toBe('Discount, 12.5 %')
    })

    it('a cash closing has no ticket totals', () => {
      expect(
        ticketTotals({ doctype: 'POS Closing Shift', header: {} }),
      ).toEqual([])
    })
  })

  describe('the profit, for whom sees cost', () => {
    it('adds up: the costed lines without tax, their cost and the profit', () => {
      const p = ticketProfit(
        {
          net: 1422.41,
          cost: 450,
          margin: 843.1,
          margin_pct: 65.2,
          uncosted: 1,
          provider: 0,
          credit_unknown: false,
        },
        'MXN',
      )
      expect(p.headline).toBe(`Profit ${money(843.1)} · 65.2 %`)
      expect(p.rows.map((r) => [r.key, r.amount])).toEqual([
        ['costed', 1293.1],
        ['cost', -450],
        ['profit', 843.1],
      ])
      expect(p.notes[0]).toBe(
        `Plus ${money(129.31)} of labour or services, which have no cost.`,
      )
    })

    it('a ticket of labour only has nothing to compare', () => {
      const p = ticketProfit(
        { net: 301.72, cost: 0, margin: 0, margin_pct: null, uncosted: 1 },
        'MXN',
      )
      expect(p.rows).toEqual([])
      expect(p.headline).toBe('No cost to compare')
    })

    it('a loss reads as one and a credit sale says what it leaves out', () => {
      const p = ticketProfit(
        {
          net: 465,
          cost: 3000,
          margin: -2535,
          margin_pct: -545,
          credit_unknown: true,
        },
        'MXN',
      )
      expect(p.loss).toBe(true)
      expect(p.notes).toContain(
        'The credit price was never captured, so what the provider pays is left out.',
      )
    })

    it('nobody without margin gets a block', () => {
      expect(ticketProfit(undefined, 'MXN')).toBe(null)
    })
  })

  describe('the customer and the repair', () => {
    it('a regular reads their purchases, last visit, repairs and what they owe', () => {
      const c = ticketCustomer(
        {
          customer: 'C-1',
          name: 'Alfredo Oleta Toledo',
          tickets: 6,
          spent: 4250,
          since: '2025-03-02',
          previous: '2026-10-02',
          owed: 300,
        },
        { customer_orders: { count: 3, open: 1 } },
        'MXN',
      )
      expect(c.facts[0]).toBe(`6 purchases · ${money(4250)}`)
      expect(c.facts[1]).toMatch(/^Previous visit /)
      expect(c.facts[2]).toMatch(/^Customer since /)
      expect(c.facts[3]).toBe('3 repairs · 1 open')
      expect(c.owed).toBe(`Owes ${money(300)}`)
    })

    it('a first-time buyer says so; the walk-in customer has no block', () => {
      const c = ticketCustomer(
        { name: 'Ana', tickets: 1, spent: 350 },
        null,
        'MXN',
      )
      expect(c.facts).toEqual(['First purchase'])
      expect(c.owed).toBe('')
      expect(ticketCustomer(null, null, 'MXN')).toBe(null)
    })

    it('the repair names the device, the work, the people and the warranty', () => {
      const r = ticketRepair(
        {
          name: 'RO-02230',
          device: 'Apple iPhone 12',
          identifiers: [{ kind: 'IMEI', value: '353207809426830' }],
          status: 'Entregado',
          fault: 'No carga',
          work: 'Cambio de centro de carga',
          technician: 'Luis',
          received_by: 'Karla',
          delivered_by: 'Jeydici',
          received_on: '2026-11-10',
          delivered_on: '2026-11-17',
          warranty_until: '2026-12-02',
          parts: [{ item_name: 'Centro de carga', qty: 1, cost: 140 }],
          parts_cost: 140,
        },
        'MXN',
        TODAY,
      )
      expect(r.device).toBe('Apple iPhone 12')
      expect(r.identifiers).toEqual(['IMEI 353207809426830'])
      expect(r.facts.map((f) => f.label)).toEqual(['Reported', 'Work done'])
      expect(r.people).toBe(
        'Received by Karla · Repaired by Luis · Delivered by Jeydici',
      )
      expect(r.warrantyOn).toBe(true)
      expect(r.warranty).toMatch(/^Warranty until /)
      expect(r.parts).toEqual([{ name: 'Centro de carga', cost: money(140) }])
      // One part is its own total.
      expect(r.partsCost).toBe('')
      const two = ticketRepair(
        {
          parts: [
            { item_name: 'Pantalla', qty: 1, cost: 900 },
            { item_name: 'Tornillos', qty: 4, cost: 20 },
          ],
          parts_cost: 920,
        },
        'MXN',
        TODAY,
      )
      expect(two.partsCost).toBe(money(920))
      expect(two.parts[1].name).toBe('Tornillos × 4')
    })

    it('an expired warranty and one counted from delivery', () => {
      expect(
        ticketRepair({ warranty_until: '2026-10-01' }, 'MXN', TODAY).warranty,
      ).toMatch(/^Warranty ended /)
      const pending = ticketRepair({ warranty_days: 15 }, 'MXN', TODAY)
      expect(pending.warranty).toBe('15 days of warranty from delivery')
      expect(pending.partsCost).toBe('')
    })
  })

  describe('the ticket details', () => {
    it('lists the folio to copy, who sold it and the pieces, never what the hero says', () => {
      const rows = ticketDetails(
        ticket({ sales_team: [{ sales_person: 'Jessica' }] }),
      )
      expect(rows.map((r) => [r.key, r.value])).toEqual([
        ['folio', 'ACC-SINV-2026-03526'],
        ['sellers', 'Jessica'],
        ['qty', '1'],
      ])
      expect(rows[0].copy).toBe(true)
    })
  })

  describe('the bolt', () => {
    const ctx = {
      pos: true,
      canPrint: true,
      today: TODAY,
      returnTo: '/crm/resultados/documento/Sales%20Invoice/A',
      returnLabel: 'Alfredo',
      repairHref: '/taller/orders/RO-1',
    }

    it('a paid repair ticket: print, invoice, send the link, return, open the repair', () => {
      expect(ticketSteps(ticket(), ctx).map((s) => s.key)).toEqual([
        'print',
        'invoice',
        'invoice_link',
        'return',
        'repair',
      ])
      const steps = ticketSteps(ticket(), ctx)
      expect(steps.find((s) => s.key === 'invoice').external).toBe(true)
      expect(steps.find((s) => s.key === 'return').href).toBe(
        '/posapp?return_sale=ACC-SINV-2026-03526&return_doctype=Sales%20Invoice',
      )
      expect(steps.find((s) => s.key === 'invoice_link').share.url).toContain(
        '/facturacion?',
      )
    })

    it('money owed leads with collecting at the register, and comes back here', () => {
      const steps = ticketSteps(
        ticket({ header: { outstanding_amount: 100 } }),
        ctx,
      )
      expect(steps[0].key).toBe('collect')
      const url = new URL(steps[0].href, 'https://x.invalid')
      expect(url.pathname).toBe('/posapp/payments')
      expect(url.searchParams.get('invoice')).toBe('ACC-SINV-2026-03526')
      expect(url.searchParams.get('return_to')).toBe(ctx.returnTo)
    })

    it('the invoice steps are the ones the fiscal app lets this person take', () => {
      const steps = (cfdi) => ticketSteps(ticket({ cfdi }), ctx)
      const keys = (cfdi) => steps(cfdi).map((s) => s.key)
      const url = 'https://x.invalid/facturacion?folio=A&total=350.00'
      // who may stamp does it here; the link for the customer stays
      expect(
        keys({
          stamped: false,
          self_billing_url: url,
          puede: { timbrar: true },
        }),
      ).toEqual(['print', 'stamp_invoice', 'invoice_link', 'return', 'repair'])
      expect(
        steps({ stamped: false, puede: { timbrar: true } }).find(
          (s) => s.key === 'stamp_invoice',
        ).sheet,
      ).toBe('timbrar')
      // who may not still opens the shop's invoicing page
      expect(
        keys({
          stamped: false,
          self_billing_url: url,
          puede: { timbrar: false },
        }),
      ).toEqual(['print', 'invoice', 'invoice_link', 'return', 'repair'])

      const owner = steps({
        stamped: true,
        puede: {
          corregir: true,
          reenviar: true,
          descargar: true,
          cancelar: true,
        },
      })
      expect(owner.map((s) => s.key)).toEqual([
        'print',
        'fix_invoice',
        'resend_invoice',
        'download_invoice',
        'cancel_invoice',
        'return',
        'repair',
      ])
      expect(owner.filter((s) => s.sheet).map((s) => s.sheet)).toEqual([
        'corregir',
        'reenviar',
        'cancelar',
      ])
      const download = owner.find((s) => s.key === 'download_invoice')
      expect(download.download).toBe(true)
      expect(download.href).toBe(
        '/api/method/erpnext_mexico_compliance.api.v1.download_cfdi_zip?doctype=Sales+Invoice&docname=ACC-SINV-2026-03526',
      )
      expect(invoiceZipHref('A/1 ñ')).toContain('docname=A%2F1+%C3%B1')

      // a cashier reads and downloads; nobody cancels twice
      expect(keys({ stamped: true, puede: { descargar: true } })).toEqual([
        'print',
        'download_invoice',
        'return',
        'repair',
      ])
      expect(
        keys({ stamped: true, puede: { descargar: true, consultar: true } }),
      ).toEqual([
        'print',
        'download_invoice',
        'check_cancellation',
        'return',
        'repair',
      ])
      expect(
        steps({ stamped: true, puede: { consultar: true } }).find(
          (s) => s.key === 'check_cancellation',
        ).action,
      ).toBe('consultar')
    })

    it('the chip says what is happening to the invoice', () => {
      const label = (cfdi) =>
        ticketChips(ticket({ cfdi }), TODAY).find((c) => c.key === 'cfdi').label
      expect(
        label({ stamped: true, sat_status: 'Valid', estado: 'Vigente' }),
      ).toBe('Invoiced (CFDI)')
      expect(
        label({
          stamped: true,
          sat_status: 'Cancellation Pending',
          estado: 'Cancelación en proceso',
        }),
      ).toBe('Invoice: Cancelación en proceso')
      expect(
        label({
          stamped: true,
          sat_status: 'Cancellation Pending',
          estado: 'Cancelación en proceso',
          correccion: { etapa: 'cancelling' },
        }),
      ).toBe('Invoice being corrected')
      expect(label({ stamped: true, correccion: { etapa: '' } })).toBe(
        'Invoiced (CFDI)',
      )
    })

    it('no register, a closed window, a stamped or returned sale leave those steps out', () => {
      const keys = (doc, extra = {}) =>
        ticketSteps(doc, { ...ctx, ...extra }).map((s) => s.key)
      expect(keys(ticket(), { pos: false })).not.toContain('return')
      expect(
        keys(ticket({ register: { pos: true, return_until: '2026-11-01' } })),
      ).not.toContain('return')
      expect(keys(ticket({ cfdi: { stamped: true } }))).not.toContain('invoice')
      expect(keys(ticket({ header: { is_return: 1 } }))).not.toContain('return')
      expect(keys(ticket(), { canPrint: false })).not.toContain('print')
      expect(keys({ ...ticket(), docstatus: 2 }, { repairHref: null })).toEqual(
        ['print', 'invoice', 'invoice_link'],
      )
    })
  })

  describe('es.po', () => {
    const po = readFileSync(
      resolve(__dirname, '../../../crm/locale/es.po'),
      'utf8',
    )
    const source = readFileSync(
      resolve(__dirname, '../../src/composables/resultadosTicket.js'),
      'utf8',
    )

    it('translates every string the ticket shows', () => {
      const keys = [...source.matchAll(/\bt\(\s*'([^']+)'/g)].map((m) => m[1])
      expect(keys.length).toBeGreaterThan(40)
      for (const key of keys)
        expect(po, key).toContain(`msgctxt "Resultados"\nmsgid "${key}"\n`)
    })
  })
})

describe('resultadosTrend', () => {
  beforeAll(() => useStubs('resultadosTrend'))

  const days = (from, n, value = (i) => (i + 1) * 100) =>
    Array.from({ length: n }, (_, i) => {
      const d = new Date(`${from}T12:00:00`)
      d.setDate(d.getDate() + i)
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
      return { date: iso, value: value(i), tickets: 1 }
    })

  describe('trend bars', () => {
    it('keeps a bar per day up to six weeks, then weeks, then months', () => {
      expect(trendGrain(1)).toBe('day')
      expect(trendGrain(45)).toBe('day')
      expect(trendGrain(46)).toBe('week')
      expect(trendGrain(190)).toBe('week')
      expect(trendGrain(191)).toBe('month')
    })

    it('rolls weeks up Monday to Sunday, the comparison over the same days', () => {
      const points = days('2026-11-01', 9)
      const prev = days('2026-10-23', 9, () => 10)
      const weeks = trendBuckets(points, prev, 'week')
      expect(weeks.map((w) => [w.from, w.to])).toEqual([
        ['2026-11-01', '2026-11-01'],
        ['2026-11-02', '2026-11-08'],
        ['2026-11-09', '2026-11-09'],
      ])
      expect(weeks.map((w) => w.value)).toEqual([100, 3500, 900])
      expect(weeks.map((w) => w.prev)).toEqual([10, 70, 10])
      expect(weeks[1].tickets).toBe(7)
      expect(weeks[1].prevFrom).toBe('2026-10-24')
    })

    it('leaves the comparison empty where it has no point', () => {
      const [first, second] = trendBuckets(days('2026-11-01', 2), [
        { date: '2026-10-01', value: 5 },
      ])
      expect(first.prev).toBe(5)
      expect(second.prev).toBeNull()
    })

    it('puts the value axis on round steps from zero', () => {
      expect(trendAxis([19880, 1800, 0]).ticks).toEqual([
        0, 5000, 10000, 15000, 20000,
      ])
      expect(trendAxis([340887, 90000]).max).toBe(400000)
      const mixed = trendAxis([-300, 900])
      expect(mixed.min).toBeLessThan(0)
      expect(mixed.ticks).toContain(0)
      expect(trendAxis([0, 0]).ticks).toEqual([0])
    })

    it('labels about six days by their number, the month only where it starts', () => {
      const buckets = trendBuckets(days('2026-10-28', 22), null, 'day')
      const labels = trendLabels(buckets, 'day')
      expect(labels.map((l) => l.i)).toEqual([0, 4, 8, 12, 16, 20])
      // 28 Oct carries its month, 1 Nov (the first label in November) its own.
      expect(labels[0].text).not.toBe('28')
      expect(labels[1].text).not.toBe('1')
      expect(labels[2].text).toBe('5')
    })
  })

  describe('ResultadosTrend', () => {
    let app
    afterEach(() => app?.unmount())

    async function mount(props) {
      const root = document.createElement('div')
      document.body.appendChild(root)
      app = createApp({ render: () => h(ResultadosTrend, props) })
      app.config.globalProperties.__ = globalThis.__
      app.mount(root)
      await nextTick()
      const plot = root.querySelector('[data-testid="trend-plot"]')
      plot.getBoundingClientRect = () => ({
        left: 0,
        top: 0,
        width: 300,
        height: 200,
      })
      return { root, plot }
    }
    function pointer(el, type, clientX, pointerType) {
      const event = new MouseEvent(type, { bubbles: true, clientX })
      Object.defineProperty(event, 'pointerType', { value: pointerType })
      el.dispatchEvent(event)
    }

    it('a click narrows the board to that day', async () => {
      const onFilter = vi.fn()
      const { root, plot } = await mount({
        points: days('2026-11-01', 3),
        onFilter,
      })
      pointer(plot, 'pointerdown', 150, 'mouse')
      await nextTick()
      expect(root.querySelector('[data-testid="trend-tooltip"]')).not.toBeNull()
      plot.click()
      expect(onFilter).toHaveBeenCalledWith({
        periodo: 'rango',
        desde: '2026-11-02',
        hasta: '2026-11-02',
      })
    })

    it('a first tap shows the day, the same bar tapped again narrows', async () => {
      const onFilter = vi.fn()
      const { root, plot } = await mount({
        points: days('2026-11-01', 3),
        onFilter,
      })
      pointer(plot, 'pointerdown', 250, 'touch')
      plot.click()
      await nextTick()
      expect(onFilter).not.toHaveBeenCalled()
      expect(
        root.querySelector('[data-testid="trend-hint"]').textContent,
      ).toContain('Tap again')
      pointer(plot, 'pointerdown', 250, 'touch')
      plot.click()
      expect(onFilter).toHaveBeenCalledWith({
        periodo: 'rango',
        desde: '2026-11-03',
        hasta: '2026-11-03',
      })
    })

    it('one day has nothing to narrow to', async () => {
      const onFilter = vi.fn()
      const { root, plot } = await mount({
        points: days('2026-11-01', 1),
        onFilter,
      })
      pointer(plot, 'pointerdown', 10, 'mouse')
      plot.click()
      await nextTick()
      expect(onFilter).not.toHaveBeenCalled()
      expect(root.querySelector('[data-testid="trend-hint"]')).toBeNull()
    })
  })
})

// Equipo › Metas: the pure helpers, and the page with a mocked doco.metas.api
// (each person's score and bars, team goals, the empty state for an owner).
describe('metas', () => {
  beforeAll(() => useStubs('metas'))

  const flush = async () => {
    for (let i = 0; i < 8; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  const line = (extra = {}) => ({
    goal: 'g1',
    label: 'Primera respuesta a tiempo',
    value_text: '80 %',
    target_text: '90 %',
    progress: 0.889,
    reached: false,
    gap: 'faltan 10 puntos',
    detail: '12 conversaciones',
    ...extra,
  })

  const period = (extra = {}) => ({
    goals: [
      {
        name: 'g1',
        label: 'Primera respuesta a tiempo',
        target_text: '90 %',
        better: 'higher',
        period: 'Semana',
        scope: 'Cada quien lo suyo',
        puestos: [],
        weight: 2,
      },
    ],
    team: [],
    people: [
      {
        key: 'ana@example.invalid',
        name: 'Ana',
        designation: 'Cajera',
        score: 89,
        color: 'amber',
        met: 0,
        goals: [line()],
      },
    ],
    unavailable: [],
    period: {
      kind: 'week',
      start: '2026-11-10',
      end: '2026-11-16',
      previous: '2026-11-03',
      next: '2026-11-17',
    },
    periods: [{ value: 'week', label: 'Semana' }],
    can_edit: true,
    ...extra,
  })

  describe('useMetas helpers', () => {
    it('draws bars, words and counts from the server figures', () => {
      expect(barWidth(line())).toBe('89%')
      expect(barWidth(line({ progress: 1.4 }))).toBe('100%')
      expect(barWidth(line({ progress: null }))).toBe('0%')
      expect(lineText(line())).toBe('80 % of 90 % · faltan 10 puntos')
      expect(lineText(line({ reached: true }))).toBe('80 % of 90 % · Met ✓')
      expect(metText({ met: 1, goals: [line(), line()] })).toBe(
        '1 of 2 goals met',
      )
    })

    it('groups measures and starts a goal on the first one', () => {
      const rows = [
        { key: 'a', group: 'Ventas', unit: 'money' },
        { key: 'b', group: 'Atención', unit: 'percent' },
        { key: 'c', group: 'Ventas', unit: 'count' },
      ]
      expect(groupedIndicators(rows).map((g) => g.group)).toEqual([
        'Ventas',
        'Atención',
      ])
      expect(blankGoal([rows[1]]).target).toBe(90)
      expect(blankGoal(rows).indicator).toBe('a')
    })

    it('keeps the period in the address', () => {
      expect(periodQuery('week', null)).toEqual({})
      expect(periodQuery('month', '2026-11-01')).toEqual({
        periodo: 'mes',
        desde: '2026-11-01',
      })
      expect(periodFromQuery({ periodo: 'quincena', desde: 'x' })).toEqual({
        period: 'fortnight',
        start: null,
      })
    })
  })

  let app

  let root

  let answer

  beforeEach(() => {
    answer = period()
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ message: answer }),
    }))
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
    app = null
  })

  async function mount() {
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/equipo/metas', name: 'EquipoMetas', component: EquipoMetas },
        {
          path: '/equipo',
          component: defineComponent({ render: () => h('p', 'equipo') }),
        },
      ],
    })
    router.push('/equipo/metas')
    await router.isReady()
    root = document.createElement('div')
    document.body.appendChild(root)
    app = createApp({ render: () => h(RouterView) })
    app.use(router)
    app.config.globalProperties.__ = window.__ || globalThis.__
    app.mount(root)
    await flush()
  }

  describe('EquipoMetas', () => {
    it('lists each person with their score and opens their goals', async () => {
      await mount()
      const row = document.querySelector('[data-person="ana@example.invalid"]')
      expect(row.textContent).toContain('Ana')
      expect(
        row.querySelector('[data-testid="metas-score"]').textContent.trim(),
      ).toBe('89')
      row.querySelector('button').click()
      await flush()
      expect(row.querySelector('[data-goal="g1"]').textContent).toContain(
        'faltan 10 puntos',
      )
      // The owner sees the goals to edit them.
      expect(document.querySelector('[data-edit="g1"]')).not.toBeNull()
    })

    it('offers the suggested goals when the shop has none', async () => {
      answer = period({ goals: [], people: [] })
      await mount()
      expect(
        document.querySelector('[data-testid="metas-empty"]'),
      ).not.toBeNull()
      expect(
        document.querySelector('[data-testid="metas-sugeridas"]'),
      ).not.toBeNull()
    })

    it('a manager who cannot edit sees no goal buttons', async () => {
      answer = period({ can_edit: false })
      await mount()
      expect(document.querySelector('[data-testid="metas-agregar"]')).toBeNull()
      expect(document.querySelector('[data-edit="g1"]')).toBeNull()
    })
  })
})
