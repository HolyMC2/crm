import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import Prospectos from '@/pages/Prospectos.vue'
import {
  isOverdue,
  prospectArgs,
  prospectRoute,
  sourceWord,
  waitingLabel,
} from '@/utils/prospects'
import SolicitudesClientes from '@/pages/SolicitudesClientes.vue'
import SolicitudesDoor from '@/components/solicitudesClientes/SolicitudesDoor.vue'
import {
  actionButtons,
  ALL,
  citasLink,
  detailFacts,
  detailSubtitle,
  documentLink,
  doorLine,
  dueChip,
  emptyText,
  guideText,
  hasMessage,
  itemRow,
  itemRows,
  modeChoice,
  modeLabel,
  MODES,
  queueChips,
  reachLinks,
  stateChip,
  stepPayload,
  stepProblem,
  stepToast,
  tellsCustomer,
  whenText,
} from '@/components/solicitudesClientes/view'
import { useStubs } from './helpers/mockSwitch.js'

const state = vi.hoisted(() => ({
  call: vi.fn(),
  toast: null,
  phone: null,
  wide: null,
  addon: false,
}))

vi.mock('frappe-ui', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      prospectosPage: async () => {
        const { h } = await import('vue')
        state.toast = Object.assign(vi.fn(), {
          success: vi.fn(),
          error: vi.fn(),
        })
        return {
          Button: {
            props: ['label'],
            setup:
              (props, { attrs }) =>
              () =>
                h('button', attrs, props.label),
          },
          Dropdown: {
            props: ['options'],
            setup:
              (p, { slots }) =>
              () => [
                slots.default?.(),
                ...(p.options || []).map((o) =>
                  h(
                    'button',
                    { 'data-menu': o.label, onClick: o.onClick },
                    o.label,
                  ),
                ),
              ],
          },
          call: (...args) => state.call(...args),
          toast: state.toast,
        }
      },
      solicitudesClientesPage: () => ({
        // FilterChips' «Filtros» sheet button (never shown here).
        Button: { props: ['label'], render: () => null },
        call: (...args) => mocks.call(...args),
        frappeRequest: (...args) => mocks.request(...args),
        toast: {
          success: (...args) => mocks.success(...args),
          error: (...args) => mocks.error(...args),
        },
      }),
    },
    importOriginal,
  ),
)

vi.mock('@/composables/breakpoint', async (importOriginal) => {
  const { ref } = await import('vue')
  state.phone = ref(false)
  return { ...(await importOriginal()), isMobile: state.phone }
})

vi.mock('@/composables/useTableWidth', async () => {
  const { ref } = await import('vue')
  state.wide = ref(true)
  return { useTableWidth: () => state.wide }
})

vi.mock('@/composables/liveList', () => ({
  useLiveList: () => ({ fresh: { value: new Set() }, mark: () => {} }),
}))

vi.mock('@/utils/crmCapabilities', () => ({
  ADDON_APP: 'doco_marketing',
  hasApp: () => state.addon,
}))

vi.mock('@/components/Modals/LeadModal.vue', () => ({
  __esModule: true,
  default: { render: () => null },
}))

vi.mock('@/components/ventas/ProspectosAjustesSheet.vue', async () => {
  const { h } = await import('vue')
  return {
    __esModule: true,
    default: {
      props: ['open', 'inquiriesAvailable'],
      setup: (p) => () =>
        p.open ? h('div', { 'data-testid': 'settings-sheet' }) : null,
    },
  }
})

vi.mock('@/components/doco/ScoreExplainPopover.vue', async () => {
  const { h } = await import('vue')
  return {
    __esModule: true,
    default: {
      props: ['score', 'grade'],
      setup:
        (props, { slots }) =>
        () =>
          h('button', { 'data-testid': 'score' }, slots.trigger?.()),
    },
  }
})

vi.mock('@/components/Modals/ConvertToDealModal.vue', async () => {
  const { h } = await import('vue')
  return {
    __esModule: true,
    default: {
      props: ['lead', 'modelValue'],
      emits: ['converted', 'update:modelValue', 'pending', 'failed'],
      setup:
        (props, { emit }) =>
        () =>
          props.modelValue
            ? h(
                'div',
                { 'data-testid': 'convert-form', 'data-lead': props.lead.name },
                [
                  h('button', {
                    'data-testid': 'convert-ok',
                    onClick: () => emit('converted', `DEAL-${props.lead.name}`),
                  }),
                  h('button', {
                    'data-testid': 'convert-refused',
                    onClick: () => emit('failed', 'Falta el embudo'),
                  }),
                ],
              )
            : null,
    },
  }
})

const mocks = vi.hoisted(() => ({
  request: vi.fn(),
  call: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  rail: vi.fn(),
  counts: vi.fn(),
}))

// A step reads the badges again: the rail's and the Ventas section's.
vi.mock('@/composables/shellRail', () => ({
  refreshRailCounts: (...args) => mocks.rail(...args),
}))

vi.mock('@/components/solicitudesClientes/counts', () => ({
  refreshSolicitudesCounts: (...args) => mocks.counts(...args),
}))

vi.mock('@/composables/muelleShell', async () => {
  const { ref } = await import('vue')
  return { shellBoot: ref(null) }
})

vi.mock('@/components/ui', async (importOriginal) => {
  const { h } = await import('vue')
  return {
    ...(await importOriginal()),
    AppBar: {
      props: ['title', 'count', 'scopes', 'scope', 'back', 'loading'],
      emits: ['update:scope', 'back'],
      setup: (props) => () =>
        h('header', { 'data-atras': props.back ? '' : undefined }, [
          h('h1', props.title),
          props.count !== undefined
            ? h('span', { 'data-cuenta': '' }, String(props.count))
            : null,
        ]),
    },
    BottomSheet: {
      props: ['open', 'title', 'subtitle'],
      setup:
        (props, { slots }) =>
        () =>
          props.open
            ? h('section', { role: 'dialog', 'aria-label': props.title }, [
                h('h2', props.title),
                h('p', { 'data-subtitulo': '' }, props.subtitle),
                slots.default?.(),
                slots.actions?.(),
              ])
            : null,
    },
    DateField: {
      props: ['modelValue', 'id'],
      emits: ['update:modelValue'],
      setup:
        (props, { emit }) =>
        () =>
          h('input', {
            id: props.id,
            value: props.modelValue,
            'data-fecha': '',
            onInput: (event) => emit('update:modelValue', event.target.value),
          }),
    },
  }
})

// Prospectos (lane ventas-parejo): the one leads list. On a desk it reads as
// the shell's list (title with its count, kinds as tabs, a table with one
// header), every lead opens the prospect record, a failed read keeps the rows,
// and several leads convert one reviewed form after another.
describe('prospectosPage', () => {
  beforeAll(() => useStubs('prospectosPage'))

  const ROWS = [
    {
      kind: 'lead',
      name: 'CRM-LEAD-1',
      title: 'Karla Martínez',
      phone: '5550001234',
      source: 'web',
      source_label: 'Sitio web',
      source_raw: 'Website',
      status: 'New',
      next_action_at: null,
      modified: '2026-11-13 09:00:00',
    },
    {
      // the server's fallback to the id is no name
      kind: 'lead',
      name: 'CRM-LEAD-2',
      title: 'CRM-LEAD-2',
      phone: '6694421311',
      source: 'otro',
      source_label: 'Otro',
      source_raw: null,
      status: 'Contacted',
      modified: '2026-11-12 09:00:00',
    },
    {
      kind: 'inquiry',
      name: 'inq-1',
      title: 'Pregunta por fundas',
      source: 'facebook',
      source_label: 'Facebook',
      status: 'In Progress',
      modified: '2026-11-11 09:00:00',
    },
  ]

  const PAGE = {
    rows: ROWS,
    has_more: true,
    counts: { lead: 2, inquiry: 1 },
    sources: [
      { key: 'web', label: 'Sitio web', count: 1 },
      { key: 'facebook', label: 'Facebook', count: 1 },
    ],
    inquiries_enabled: true,
  }

  let app, root, router

  const flush = async () => {
    for (let i = 0; i < 8; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  async function mount() {
    const page = { render: () => h('p', 'page') }
    router = createRouter({
      history: createMemoryHistory('/crm'),
      routes: [
        { path: '/prospectos', name: 'Prospectos', component: Prospectos },
        { path: '/prospectos/:leadId', name: 'Prospecto', component: page },
        { path: '/inquiries', name: 'Inquiries', component: page },
      ],
    })
    router.push('/prospectos')
    await router.isReady()
    root = document.createElement('div')
    document.body.appendChild(root)
    globalThis.__ = (text, values) =>
      String(text).replace(/{(\d+)}/g, (m, i) => values?.[i] ?? m)
    app = createApp({ render: () => h(RouterView) })
    app.use(router)
    app.config.globalProperties.__ = globalThis.__
    app.mount(root)
    await flush()
  }

  const $ = (sel) => root.querySelector(sel)

  const $$ = (sel) => [...root.querySelectorAll(sel)]

  afterEach(() => {
    app?.unmount()
    root?.remove()
    state.call.mockReset()
    state.toast.success.mockReset()
    state.phone.value = false
    state.wide.value = true
    state.addon = false
  })

  describe('Prospectos on a desk', () => {
    it('reads as the shell list: the count, the kinds as tabs, one header', async () => {
      state.call.mockResolvedValue(PAGE)
      await mount()
      expect($('h1').textContent).toContain('Prospectos')
      expect($('[data-testid=prospects-total]').textContent).toBe('3')
      const tabs = $$('[data-testid=prospects-kind] [role=radio]').map((b) =>
        b.textContent.replace(/\s+/g, ''),
      )
      expect(tabs).toEqual(['Todos3', 'Prospectos2', 'Consultas1'])
      expect($('[data-testid=prospects-columns]').textContent).toMatch(
        /Nombre.*Origen.*Estado.*Seguimiento.*Esperando/,
      )
      expect($('[data-testid=prospects-new-inquiry]')).toBeTruthy()
    })

    it('names every row in words and opens a lead on its record', async () => {
      state.call.mockResolvedValue(PAGE)
      await mount()
      const rows = $$('[data-testid=prospect-row]')
      expect(rows.map((r) => r.querySelector('span span').textContent)).toEqual(
        ['Karla Martínez', '+52 669 442 1311', 'Pregunta por fundas'],
      )
      // the name already is the phone: the second line does not repeat it,
      // and a lead with no source says nothing instead of «Otro»
      expect(rows[1].textContent).not.toContain('Otro')
      expect(rows[1].textContent).toContain('Contactado')
      // an inquiry reads the Consultas words
      expect(rows[2].textContent).toContain('En seguimiento')
      expect(rows[0].getAttribute('href')).toBe('/crm/prospectos/CRM-LEAD-1')
      expect(rows[2].getAttribute('href')).toContain(
        '/crm/inquiries?name=inq-1',
      )
      expect(root.textContent).not.toContain('CRM-LEAD-2')
    })

    it('keeps the rows when «Cargar más» fails, and retries the same page', async () => {
      state.call.mockResolvedValueOnce(PAGE)
      await mount()
      state.call.mockRejectedValueOnce(new Error('Network'))
      $('[data-testid=prospects-load-more]').click()
      await flush()
      expect($('[data-testid=prospects-error]')).toBeTruthy()
      expect($$('[data-testid=prospect-row]')).toHaveLength(3)
      state.call.mockResolvedValueOnce({
        ...PAGE,
        rows: [{ ...ROWS[0], name: 'CRM-LEAD-9', title: 'Ana' }],
        has_more: false,
      })
      $('[data-testid=prospects-error] button').click()
      await flush()
      expect(state.call.mock.calls.at(-1)[1]).toMatchObject({ start: 30 })
      expect($$('[data-testid=prospect-row]')).toHaveLength(4)
      expect($('[data-testid=prospects-error]')).toBeNull()
    })

    it('converts several leads one reviewed form after another', async () => {
      state.call.mockResolvedValue(PAGE)
      await mount()
      for (const box of $$('li input[type=checkbox]')) box.click()
      await flush()
      // an inquiry has no checkbox: it converts in Consultas
      expect($$('li input[type=checkbox]')).toHaveLength(2)
      $('[data-testid=prospects-convert]').click()
      await flush()
      expect($('[data-testid=convert-form]').dataset.lead).toBe('CRM-LEAD-1')
      $('[data-testid=convert-ok]').click()
      await flush()
      expect($('[data-testid=convert-form]').dataset.lead).toBe('CRM-LEAD-2')
      $('[data-testid=convert-ok]').click()
      await flush()
      expect($('[data-testid=convert-form]')).toBeNull()
      expect(state.toast.success).toHaveBeenCalledWith('Se crearon 2 tratos.')
    })

    it('keeps a refused form open, with its reason and what was filled in', async () => {
      state.call.mockResolvedValue(PAGE)
      await mount()
      $$('li input[type=checkbox]')[0].click()
      await flush()
      $('[data-testid=prospects-convert]').click()
      await flush()
      $('[data-testid=convert-refused]').click()
      await flush()
      expect($('[data-testid=convert-form]').dataset.lead).toBe('CRM-LEAD-1')
      expect(state.toast.success).not.toHaveBeenCalled()
    })

    it('shows the score where the shop scores its leads', async () => {
      state.addon = true
      state.call.mockImplementation(async (method) =>
        method === 'frappe.client.get_list'
          ? [{ name: 'CRM-LEAD-1', lead_score: 82, score_grade: 'A' }]
          : PAGE,
      )
      await mount()
      expect($('[data-testid=prospects-columns]').textContent).toContain(
        'Puntaje',
      )
      expect($$('[data-testid=prospect-row]')[0].textContent).toContain('82')
    })
  })

  describe('Prospectos follows how the shop registers them', () => {
    it('with «Registrar consultas» off, offers no door to a new one', async () => {
      state.call.mockResolvedValue({
        ...PAGE,
        rows: ROWS.slice(0, 2),
        counts: { lead: 2, inquiry: 0 },
        inquiries_capture: false,
      })
      await mount()
      expect($('[data-testid=prospects-new-inquiry]')).toBeNull()
      expect($('[data-testid=prospects-kind]')).toBeNull()
    })

    it('keeps the Consultas that arrived by themselves, with their tab', async () => {
      state.call.mockResolvedValue({ ...PAGE, inquiries_capture: false })
      await mount()
      expect($('[data-testid=prospects-new-inquiry]')).toBeNull()
      expect($('[data-testid=prospects-kind]')).toBeTruthy()
      expect($$('[data-testid=prospect-row]')).toHaveLength(3)
    })

    it('shows the settings door only to whoever may change them', async () => {
      state.call.mockResolvedValue({ ...PAGE, can_change_settings: false })
      await mount()
      expect($('[data-menu="Cómo registras prospectos"]')).toBeNull()
    })

    it('opens the settings from the «⋯» menu', async () => {
      state.call.mockResolvedValue({ ...PAGE, can_change_settings: true })
      await mount()
      $('[data-menu="Cómo registras prospectos"]').click()
      await flush()
      expect($('[data-testid=settings-sheet]')).toBeTruthy()
    })
  })

  describe('Prospectos on a phone', () => {
    it('keeps the rows and opens the same record', async () => {
      state.phone.value = true
      state.call.mockResolvedValue(PAGE)
      await mount()
      const rows = $$('[data-testid=prospect-row]')
      expect(rows).toHaveLength(3)
      expect(rows[0].getAttribute('href')).toBe('/crm/prospectos/CRM-LEAD-1')
      expect($('[data-testid=prospects-columns]')).toBeNull()
    })
  })
})

describe('prospects', () => {
  beforeAll(() => useStubs('prospects'))

  describe('Prospectos helpers (CRM-S3.4)', () => {
    it('opens a lead on its record and an inquiry in Consultas, with the way back', () => {
      expect(prospectRoute({ kind: 'lead', name: 'CRM-LEAD-1' })).toEqual({
        name: 'Prospecto',
        params: { leadId: 'CRM-LEAD-1' },
      })
      expect(prospectRoute({ kind: 'inquiry', name: 'abc' })).toEqual({
        name: 'Inquiries',
        query: { name: 'abc', list: '/prospectos' },
      })
      expect(
        prospectRoute(
          { kind: 'inquiry', name: 'abc' },
          { list: '/prospectos?tipo=inquiry' },
        ).query.list,
      ).toBe('/prospectos?tipo=inquiry')
    })

    it('says how long a prospect has waited, in Spanish', () => {
      const now = new Date('2026-10-15T12:00:00').getTime()
      expect(waitingLabel('2026-10-15 11:59:30', now)).toBe('hace 1 min')
      expect(waitingLabel('2026-10-15 11:20:00', now)).toBe('hace 40 min')
      expect(waitingLabel('2026-10-15 09:00:00', now)).toBe('hace 3 h')
      expect(waitingLabel('2026-10-14 12:00:00', now)).toBe('hace 1 día')
      expect(waitingLabel('2026-10-10 12:00:00', now)).toBe('hace 5 días')
      expect(waitingLabel('', now)).toBe('')
    })

    it('flags a past next action as overdue', () => {
      const now = new Date('2026-10-15T12:00:00').getTime()
      expect(isOverdue({ next_action_at: '2026-10-15 10:00:00' }, now)).toBe(
        true,
      )
      expect(isOverdue({ next_action_at: '2026-10-16 10:00:00' }, now)).toBe(
        false,
      )
      expect(isOverdue({}, now)).toBe(false)
    })

    it('sends only the filters in use', () => {
      expect(prospectArgs({ kind: '', source: '', q: '  ' })).toEqual({
        start: 0,
        page_length: 30,
      })
      expect(
        prospectArgs({ kind: 'lead', source: 'tienda', q: ' ana ', start: 30 }),
      ).toEqual({
        start: 30,
        page_length: 30,
        kind: 'lead',
        source: 'tienda',
        q: 'ana',
      })
    })

    it('says where a prospect came from, never a bare «Otro»', () => {
      expect(sourceWord({ source: 'web', source_label: 'Sitio web' })).toBe(
        'Sitio web',
      )
      // no source at all: nothing to say
      expect(sourceWord({ source: 'otro', source_label: 'Otro' })).toBe('')
      // an unknown source keeps its own name
      expect(
        sourceWord({
          source: 'otro',
          source_label: 'Otro',
          source_raw: 'Feria',
        }),
      ).toBe('Feria')
    })
  })

  describe('prospect record (Shell D4)', () => {
    it('opens the contact-style record at every width', async () => {
      const { prospectRoute } = await import('@/utils/prospects')
      expect(prospectRoute({ kind: 'lead', name: 'L-1' })).toEqual({
        name: 'Prospecto',
        params: { leadId: 'L-1' },
      })
    })
    it('never names a prospect with a generated id', async () => {
      const { prospectName } = await import('@/utils/prospects')
      expect(prospectName({ title: 'Karla Martínez' })).toBe('Karla Martínez')
      // the phone reads the way the list writes phones, not twice in two shapes
      expect(
        prospectName({ title: 'Prospecto 67a3f9', phone: '5550001234' }),
      ).toBe('+52 555 000 1234')
      expect(prospectName({ lead_name: 'CRM-LEAD-2026-00012' })).toBe(
        'Prospecto sin nombre',
      )
      // the server's fallback to the record's id is no name either
      expect(
        prospectName({ name: 'a1b2c3', title: 'a1b2c3', kind: 'inquiry' }),
      ).toBe('Consulta sin título')
    })
    it('says Prospecto, not Lead', async () => {
      const { KIND_LABELS, KIND_CHIPS } = await import('@/utils/prospects')
      expect(KIND_LABELS.lead).toBe('Prospecto')
      expect(KIND_CHIPS.map((c) => c.label)).not.toContain('Leads')
    })
  })
})

// «Solicitudes de clientes» (/negocio/solicitudes-clientes): the page over the
// cell's queue (doco.docoutils.storefront_support_staff). What staff see, the
// queue chips with «Todas» first, a row that opens its sheet (and ?id= from a
// bell notice), a step that tells the customer, a refusal without its reason,
// scheduling a pickup, the closed requests and the door on /negocio/app-clientes.
describe('solicitudesClientesPage', () => {
  beforeAll(() => useStubs('solicitudesClientesPage'))

  const API = 'doco.docoutils.storefront_support_staff.'

  const item = (extra = {}) => ({
    id: 'rr:abc123',
    queue: 'devoluciones',
    kind: 'devolucion',
    reason: 'defectuoso',
    who: 'Ana López',
    date: '2026-11-21T10:00:00',
    due: null,
    overdue: false,
    state: 'open',
    ref: { doctype: 'Sales Order', name: 'SAL-ORD-0001' },
    amount: 1250,
    currency: 'MXN',
    ...extra,
  })

  const BOARD = (extra = {}) => ({
    profile: null,
    profiles: [{ name: 'Tienda Centro', label: 'Centro' }],
    queues: [
      { key: 'todas', count: 3, overdue: 1 },
      { key: 'devoluciones', count: 1, overdue: 0 },
      { key: 'garantias', count: 0, overdue: 0 },
      { key: 'datos', count: 1, overdue: 1 },
      { key: 'pagos', count: 1, overdue: 0 },
    ],
    items: [
      item({
        id: 'ld:lead1',
        queue: 'datos',
        kind: 'acceso',
        reason: null,
        who: 'Beto',
        due: '2020-01-10',
        amount: null,
        ref: null,
      }),
      item(),
      item({
        id: 'dp:SFDP-1',
        queue: 'pagos',
        kind: 'pago',
        reason: 'unbooked',
        who: 'Carla',
        amount: 900,
        ref: { doctype: 'Storefront Debt Payment', name: 'SFDP-1' },
      }),
    ],
    closed: false,
    ...extra,
  })

  const DETAIL = (extra = {}) => ({
    ...item(),
    words: 'La pantalla parpadea',
    contact: { email: 'ana@example.com', phone: '+52 55 1234 5678' },
    customer: { name: 'CUST-0001', label: 'Ana López' },
    documents: [],
    history: [
      { date: '2026-11-21T10:05:00', text: 'Pidió desde la app', who: '' },
    ],
    actions: ['aceptar', 'programar', 'rechazar', 'resolver'],
    citas: { contact: 'CONT-1', contact_label: 'Ana López' },
    scheduled: null,
    notifies: true,
    ...extra,
  })

  const copy = (value) => JSON.parse(JSON.stringify(value))

  let app

  let host

  let router

  const flush = async (n = 8) => {
    for (let i = 0; i < n; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  async function mount(
    component = SolicitudesClientes,
    query = {},
    path = '/negocio/solicitudes-clientes',
  ) {
    host = document.createElement('div')
    document.body.appendChild(host)
    router = createRouter({
      history: createMemoryHistory(),
      routes: [
        {
          path: '/negocio/solicitudes-clientes',
          name: 'SolicitudesClientes',
          component: { render: () => null },
        },
        {
          path: '/ventas/solicitudes-clientes',
          name: 'VentasSolicitudesClientes',
          component: { render: () => null },
        },
        { path: '/:all(.*)*', component: { render: () => null } },
      ],
    })
    await router.push({ path, query })
    app = createApp({ render: () => h(component) })
    app.config.globalProperties.__ = globalThis.__
    app.use(router)
    app.mount(host)
    await flush()
  }

  const $ = (selector) => host.querySelector(selector)

  const $$ = (selector) => [...host.querySelectorAll(selector)]

  // The sheet is an async component: its first open compiles its module, which a
  // loaded host stretches past any fixed number of turns. Wait for the element.
  async function waitFor(selector) {
    await vi.waitFor(() => {
      if (!$(selector)) throw new Error(`${selector} never showed`)
    })
    return $(selector)
  }

  const text = (el) => el?.textContent.replace(/\s+/g, ' ').trim()

  beforeEach(() => {
    for (const mock of Object.values(mocks)) mock.mockReset()
    globalThis.__ = (value, args) =>
      String(value).replace(/\{(\d+)\}/g, (m, i) => args?.[i] ?? m)
  })

  afterEach(() => {
    app?.unmount()
    host?.remove()
    app = null
  })

  describe('its two homes', () => {
    it('in Ventas it is a section, with no way back of its own', async () => {
      mocks.request.mockResolvedValueOnce(copy(BOARD()))
      await mount(SolicitudesClientes, {}, '/ventas/solicitudes-clientes')
      expect($('[data-solicitudes-lista]')).not.toBeNull()
      expect($('header').hasAttribute('data-atras')).toBe(false)
    })

    it('outside Ventas (the accounts staff) it keeps the way back', async () => {
      mocks.request.mockResolvedValueOnce(copy(BOARD()))
      await mount()
      expect($('[data-solicitudes-lista]')).not.toBeNull()
      expect($('header').hasAttribute('data-atras')).toBe(true)
    })
  })

  describe('what staff see', () => {
    it('reads the queue by GET, «Todas» first with its counts, overdue first', async () => {
      mocks.request.mockResolvedValueOnce(copy(BOARD()))
      await mount()
      expect(mocks.request).toHaveBeenCalledWith({
        url: API + 'queue',
        method: 'GET',
        params: {},
      })
      expect(text($('h1'))).toBe('Customer requests')
      expect(text($('[data-cuenta]'))).toBe('3')
      const chips = $$('[data-ui-filter-chips] [data-chip]')
      expect(chips.map((chip) => chip.getAttribute('data-chip'))).toEqual([
        '',
        'devoluciones',
        'garantias',
        'datos',
        'pagos',
      ])
      expect(chips[0].querySelector('.whitespace-nowrap').textContent).toBe(
        'All',
      )
      expect(chips[0].querySelector('.tabular-nums').textContent).toBe('3')
      expect(chips[0].getAttribute('aria-pressed')).toBe('true')
      expect(
        $$('[data-solicitud]').map((row) => row.getAttribute('data-solicitud')),
      ).toEqual(['ld:lead1', 'rr:abc123', 'dp:SFDP-1'])
      const late = $('[data-solicitud="ld:lead1"]')
      expect(text(late)).toContain('Beto')
      expect(
        late.querySelector('[data-ui-status]').getAttribute('data-tone'),
      ).toBe('danger')
      expect(text($('[data-solicitud="rr:abc123"]'))).toContain('$1,250.00')
    })

    it('a chip keeps its queue in the URL and lists only its rows', async () => {
      mocks.request.mockResolvedValueOnce(copy(BOARD()))
      await mount()
      $('[data-chip="pagos"]').click()
      await flush()
      expect(router.currentRoute.value.query.cola).toBe('pagos')
      expect(
        $$('[data-solicitud]').map((row) => row.getAttribute('data-solicitud')),
      ).toEqual(['dp:SFDP-1'])
      expect(mocks.request).toHaveBeenCalledTimes(1) // the queue filters what it already has
    })

    it('nothing waiting: the empty state', async () => {
      mocks.request.mockResolvedValueOnce(
        copy(
          BOARD({
            items: [],
            queues: [{ key: 'todas', count: 0, overdue: 0 }],
          }),
        ),
      )
      await mount()
      expect(text($('[data-solicitudes-vacia]'))).toContain('Nothing waiting')
    })

    it('a person who reads no queue reads why', async () => {
      mocks.request.mockRejectedValueOnce(
        new Error(
          'Customer requests are for the shop’s managers, sales and accounts staff. Ask the owner for access.',
        ),
      )
      await mount()
      expect(text($('[data-solicitudes-problema]'))).toContain(
        'Ask the owner for access',
      )
    })

    it('the closed requests are one tap away', async () => {
      mocks.request.mockResolvedValueOnce(copy(BOARD()))
      await mount()
      mocks.request.mockResolvedValueOnce(
        copy(BOARD({ closed: true, items: [item({ state: 'resolved' })] })),
      )
      $('[data-solicitudes-cerradas]').click()
      await flush()
      expect(router.currentRoute.value.query.cerradas).toBe('1')
      expect(mocks.request).toHaveBeenLastCalledWith({
        url: API + 'queue',
        method: 'GET',
        params: { closed: 1 },
      })
      expect(text($('[data-solicitud="rr:abc123"] [data-ui-status]'))).toBe(
        'Resolved',
      )
      expect(text($('[data-solicitudes-cerradas]'))).toBe('See what waits')
    })
  })

  describe('the sheet', () => {
    async function openSheet(detail = DETAIL()) {
      mocks.request.mockResolvedValueOnce(copy(BOARD()))
      await mount()
      mocks.request.mockResolvedValueOnce(copy(detail))
      $('[data-solicitud="rr:abc123"]').click()
      await waitFor('[data-solicitud-hoja]')
    }

    it('a row opens its request: words, facts as links, ways to reach, history', async () => {
      await openSheet()
      expect(router.currentRoute.value.query.id).toBe('rr:abc123')
      // the open sheet may already ask for more, so not «last»
      expect(mocks.request).toHaveBeenCalledWith({
        url: API + 'request',
        method: 'GET',
        params: { id: 'rr:abc123' },
      })
      expect(text($('[role="dialog"] h2'))).toBe('Ana López')
      expect(text($('[data-subtitulo]'))).toBe('Return, defective')
      expect(text($('[data-solicitud-palabras]'))).toBe('La pantalla parpadea')
      const order = $('[data-dato="ref"] a')
      expect(text(order)).toBe('SAL-ORD-0001')
      expect(order.getAttribute('href')).toBe(
        '/documentos/pedidos/SAL-ORD-0001',
      )
      expect($('[data-dato="customer"] a').getAttribute('href')).toBe(
        '/contactos/customer/CUST-0001',
      )
      expect(
        $$('[data-solicitud-contacto]').map((link) =>
          link.getAttribute('data-solicitud-contacto'),
        ),
      ).toEqual(['llamar', 'whatsapp', 'correo'])
      expect(text($('[data-solicitud-actividad]'))).toContain(
        'Pidió desde la app',
      )
      expect(
        $$('[data-solicitud-paso]').map((button) =>
          button.getAttribute('data-solicitud-paso'),
        ),
      ).toEqual(['rechazar', 'programar', 'resolver', 'aceptar'])
    })

    it('?id= from a bell notice opens the sheet at once', async () => {
      mocks.request.mockResolvedValueOnce(copy(BOARD()))
      mocks.request.mockResolvedValueOnce(copy(DETAIL()))
      await mount(SolicitudesClientes, { id: 'rr:abc123' })
      await waitFor('[data-solicitud-hoja]')
      expect(text($('[role="dialog"] h2'))).toBe('Ana López')
    })

    it('accepting with a message tells the customer and the row follows', async () => {
      await openSheet()
      $('[data-solicitud-mensaje]').value = 'Tráelo cuando puedas'
      $('[data-solicitud-mensaje]').dispatchEvent(new Event('input'))
      mocks.call.mockResolvedValueOnce(
        copy({
          ...DETAIL({
            state: 'in_progress',
            actions: ['programar', 'rechazar', 'resolver'],
          }),
          notified: true,
        }),
      )
      mocks.request.mockResolvedValueOnce(copy(BOARD()))
      $('[data-solicitud-paso="aceptar"]').click()
      await flush()
      expect(mocks.call).toHaveBeenCalledWith(API + 'act', {
        id: 'rr:abc123',
        action: 'aceptar',
        reason: 'Tráelo cuando puedas',
      })
      expect(mocks.success).toHaveBeenCalledWith(
        'Accepted. The customer sees it in their app.',
      )
      expect(text($('[data-solicitud-estado]'))).toBe('In progress')
      expect($('[data-solicitud-mensaje]').value).toBe('')
    })

    it('a refusal without its reason is not sent', async () => {
      await openSheet()
      $('[data-solicitud-paso="rechazar"]').click()
      await flush(2)
      expect(mocks.call).not.toHaveBeenCalled()
      expect(text($('[data-solicitud-problema]'))).toBe(
        'Write why: the customer reads it.',
      )
    })

    it('a refusal the cell takes back says why and keeps the sheet', async () => {
      await openSheet()
      $('[data-solicitud-mensaje]').value = 'Daño por agua'
      $('[data-solicitud-mensaje]').dispatchEvent(new Event('input'))
      mocks.call.mockRejectedValueOnce(
        new Error(
          'This request is already rejected: that step is no longer possible.',
        ),
      )
      $('[data-solicitud-paso="rechazar"]').click()
      await flush()
      expect(mocks.error).toHaveBeenCalledWith(
        'This request is already rejected: that step is no longer possible.',
      )
      expect($('[data-solicitud-hoja]')).not.toBeNull()
    })

    it('scheduling a pickup opens in place, with the appointments link', async () => {
      await openSheet()
      $('[data-solicitud-paso="programar"]').click()
      await flush(2)
      expect($('[data-solicitud-citas]').getAttribute('href')).toBe(
        '/agenda?new_cita=1&contact=CONT-1&contact_label=Ana+L%C3%B3pez',
      )
      $('[data-solicitud-paso="programar"]').click()
      await flush(2)
      expect(text($('[data-solicitud-problema]'))).toBe(
        'Choose pickup or visit.',
      )
      $('[data-solicitud-modo="recoleccion"]').click()
      const when = $('[data-fecha]')
      when.value = '2026-11-25 10:30:00'
      when.dispatchEvent(new Event('input'))
      mocks.call.mockResolvedValueOnce(
        copy({
          ...DETAIL({
            state: 'in_progress',
            scheduled: { mode: 'recoleccion', when: '2026-11-25T10:30' },
          }),
          notified: false,
        }),
      )
      mocks.request.mockResolvedValueOnce(copy(BOARD()))
      $('[data-solicitud-paso="programar"]').click()
      await flush()
      expect(mocks.call).toHaveBeenCalledWith(API + 'act', {
        id: 'rr:abc123',
        action: 'programar',
        mode: 'recoleccion',
        when: '2026-11-25T10:30',
      })
      expect(mocks.success).toHaveBeenCalledWith(
        'Scheduled. Tell the customer by WhatsApp or email.',
      )
      expect(text($('[data-dato="scheduled"]'))).toContain('25 nov, 10:30')
    })

    it('a hand-over at the shop takes a note the customer reads with the date', async () => {
      await openSheet(DETAIL({ notifies: false }))
      $('[data-solicitud-paso="programar"]').click()
      await flush(2)
      expect(
        $$('[data-solicitud-modo]').map((b) => b.dataset.solicitudModo),
      ).toEqual(['recoleccion', 'visita', 'entrega_en_tienda'])
      // no Avisos: the note has its own box in the form (no message box below)
      expect($('[data-solicitud-mensaje]')).toBeNull()
      $('[data-solicitud-modo="entrega_en_tienda"]').click()
      const note = $('[data-solicitud-nota]')
      note.value = 'Trae tu ticket'
      note.dispatchEvent(new Event('input'))
      const when = $('[data-fecha]')
      when.value = '2026-11-26 17:00:00'
      when.dispatchEvent(new Event('input'))
      mocks.call.mockResolvedValueOnce(
        copy({
          ...DETAIL({
            notifies: false,
            state: 'in_progress',
            scheduled: {
              mode: 'entrega_en_tienda',
              when: '2026-11-26T17:00',
              note: 'Trae tu ticket',
            },
          }),
          notified: false,
        }),
      )
      mocks.request.mockResolvedValueOnce(copy(BOARD()))
      $('[data-solicitud-paso="programar"]').click()
      await flush()
      expect(mocks.call).toHaveBeenCalledWith(API + 'act', {
        id: 'rr:abc123',
        action: 'programar',
        mode: 'entrega_en_tienda',
        when: '2026-11-26T17:00',
        reason: 'Trae tu ticket',
      })
      expect(text($('[data-dato="scheduled"]'))).toContain(
        'Hand-over at the shop',
      )
      expect(text($('[data-dato="scheduled-note"]'))).toContain(
        'Trae tu ticket',
      )
      // the Ventas section's badge and the rail read again
      expect(mocks.counts).toHaveBeenCalledWith({ force: true })
      expect(mocks.rail).toHaveBeenCalledWith({ force: true })
    })

    it('a customer without notices: no message box, a note to reach them', async () => {
      await openSheet(DETAIL({ notifies: false }))
      expect($('[data-solicitud-mensaje]')).toBeNull()
      expect($('[data-solicitud-sin-avisos]')).not.toBeNull()
    })

    it('money waiting for a person: the guide, retry as the next step', async () => {
      mocks.request.mockResolvedValueOnce(copy(BOARD()))
      await mount()
      mocks.request.mockResolvedValueOnce(
        copy(
          DETAIL({
            id: 'dp:SFDP-1',
            queue: 'pagos',
            kind: 'pago',
            reason: 'unbooked',
            words: '',
            ref: { doctype: 'Storefront Debt Payment', name: 'SFDP-1' },
            documents: [{ doctype: 'Sales Invoice', name: 'SINV-9' }],
            actions: ['resolver', 'reintentar'],
            citas: null,
            notifies: false,
          }),
        ),
      )
      $('[data-solicitud="dp:SFDP-1"]').click()
      await waitFor('[data-solicitud-hoja]')
      expect(text($('[data-solicitud-guia]'))).toContain('then retry')
      expect($('[data-solicitud-mensaje]')).toBeNull()
      expect($('[data-solicitud-sin-avisos]')).toBeNull()
      expect(
        $('[data-dato="doc:Sales Invoice:SINV-9"] a').getAttribute('href'),
      ).toBe('/documentos/facturas/SINV-9')
      const steps = $$('[data-solicitud-paso]')
      expect(steps.map((b) => b.getAttribute('data-solicitud-paso'))).toEqual([
        'resolver',
        'reintentar',
      ])
    })
  })

  describe('the door on /negocio/app-clientes', () => {
    it('shows what waits and opens the queue', async () => {
      mocks.request.mockResolvedValueOnce({ count: 4, urgent: true })
      await mount(SolicitudesDoor)
      expect(mocks.request).toHaveBeenCalledWith({
        url: API + 'counts',
        method: 'GET',
      })
      const door = $('[data-testid="solicitudes-puerta"]')
      expect(door.getAttribute('href')).toBe('/negocio/solicitudes-clientes')
      expect(text($('[data-solicitudes-puerta-cuenta]'))).toBe('4')
      expect(text($('[data-solicitudes-puerta-linea]'))).toBe('4 waiting')
    })

    it('nobody who reads no queue sees a door', async () => {
      mocks.request.mockResolvedValueOnce(null)
      await mount(SolicitudesDoor)
      expect($('[data-testid="solicitudes-puerta-bloque"]')).toBeNull()
      mocks.request.mockRejectedValueOnce(new Error('403'))
      app.unmount()
      host.remove()
      await mount(SolicitudesDoor)
      expect($('[data-testid="solicitudes-puerta-bloque"]')).toBeNull()
    })
  })
})

// «Solicitudes de clientes»: the view model over the cell's queue
// (doco.docoutils.storefront_support_staff). Chips with «Todas» first, the
// rows' words and chips, the sheet's facts, links and buttons, what a step
// sends and the toast after it.
describe('solicitudesClientesView', () => {
  beforeAll(() => useStubs('solicitudesClientesView'))

  const NOW = new Date(2026, 10, 23, 12, 0)

  // Mon 23 Nov 2026, local

  beforeEach(() => {
    globalThis.__ = (value, args) =>
      String(value).replace(/\{(\d+)\}/g, (m, i) => args?.[i] ?? m)
  })

  const item = (extra = {}) => ({
    id: 'rr:abc123',
    queue: 'devoluciones',
    kind: 'devolucion',
    reason: 'defectuoso',
    who: 'Ana López',
    date: '2026-11-21T10:00:00',
    due: null,
    overdue: false,
    state: 'open',
    ref: { doctype: 'Sales Order', name: 'SAL-ORD-0001' },
    amount: 1250,
    currency: 'MXN',
    ...extra,
  })

  describe('the queue chips', () => {
    it('«Todas» leads, then each queue the cell sent, with what waits', () => {
      const chips = queueChips([
        { key: 'devoluciones', count: 2, overdue: 0 },
        { key: 'todas', count: 5, overdue: 1 },
        { key: 'datos', count: 3, overdue: 1 },
        { key: 'sorteos', count: 9, overdue: 0 },
      ])
      expect(chips.map((chip) => [chip.value, chip.label, chip.count])).toEqual(
        [
          ['', 'All', 5],
          ['devoluciones', 'Returns', 2],
          ['datos', 'Personal data', 3],
        ],
      )
      expect(chips[0].title).toBe('1 overdue')
      expect(chips[1].title).toBeUndefined()
      expect(ALL).toBe('todas')
    })

    it('nothing sent, no chips', () => {
      expect(queueChips(null)).toEqual([])
    })
  })

  describe('a row', () => {
    it('says who, what, why and when, with the money and the state', () => {
      const row = itemRow(item(), NOW)
      expect(row).toEqual({
        id: 'rr:abc123',
        who: 'Ana López',
        line: 'Return, defective, 21 nov',
        icon: 'lucide-undo-2',
        amount: '$1,250.00',
        due: null,
        state: { label: 'New', tone: 'info' },
      })
    })

    it('a privacy request shows its legal day, red once past', () => {
      const late = itemRow(
        item({
          queue: 'datos',
          kind: 'acceso',
          reason: null,
          due: '2026-11-20',
          amount: null,
        }),
        NOW,
      )
      expect(late.line).toBe('Wants to see their data, 21 nov')
      expect(late.due).toEqual({
        label: 'Overdue since 20 nov',
        tone: 'danger',
      })
      expect(late.state).toBeNull()
      expect(late.amount).toBe('')
      expect(dueChip(item({ queue: 'datos', due: '2026-11-23' }), NOW)).toEqual(
        {
          label: 'Due today',
          tone: 'warning',
        },
      )
      expect(
        dueChip(item({ queue: 'datos', due: '2026-11-25' }), NOW).tone,
      ).toBe('warning')
      expect(dueChip(item({ queue: 'datos', due: '2026-12-21' }), NOW)).toEqual(
        {
          label: 'Due 21 dic',
          tone: 'neutral',
        },
      )
    })

    it('a return shows its scheduled pickup or visit', () => {
      expect(
        dueChip(item({ due: '2026-11-25', state: 'in_progress' }), NOW),
      ).toEqual({
        label: 'Scheduled 25 nov',
        tone: 'neutral',
      })
      expect(
        dueChip(item({ due: '2026-11-23', state: 'in_progress' }), NOW).label,
      ).toBe('Scheduled today')
      expect(
        dueChip(item({ due: '2026-11-20', state: 'in_progress' }), NOW).tone,
      ).toBe('danger')
    })

    it('the chip names what was scheduled: pickup, visit or hand-over at the shop', () => {
      const at = (mode, due = '2026-11-25') =>
        dueChip(
          item({
            due,
            state: 'in_progress',
            scheduled: { mode, when: `${due}T10:30` },
          }),
          NOW,
        )
      expect(at('recoleccion').label).toBe('Pickup 25 nov')
      expect(at('visita').label).toBe('Visit 25 nov')
      expect(at('entrega_en_tienda').label).toBe('At the shop 25 nov')
      expect(at('entrega_en_tienda', '2026-11-23')).toEqual({
        label: 'At the shop today',
        tone: 'warning',
      })
      expect(at('recoleccion', '2026-11-20').tone).toBe('danger')
      expect(
        itemRow(
          item({
            due: '2026-11-25',
            state: 'in_progress',
            scheduled: { mode: 'visita', when: '2026-11-25T10:30' },
          }),
          NOW,
        ).due.label,
      ).toBe('Visit 25 nov')
    })

    it('three ways to schedule, as the cell takes them', () => {
      expect(MODES).toEqual(['recoleccion', 'visita', 'entrega_en_tienda'])
      expect(MODES.map(modeChoice)).toEqual([
        'We pick it up',
        'They bring it',
        'They collect it at the shop',
      ])
      expect(MODES.map(modeLabel)).toEqual([
        'Pickup',
        'Visit to the shop',
        'Hand-over at the shop',
      ])
      expect(
        stepProblem('programar', {
          mode: 'entrega_en_tienda',
          when: '2026-11-26 17:00',
        }),
      ).toBe('')
      expect(
        stepPayload('rr:1', 'programar', {
          mode: 'entrega_en_tienda',
          when: '2026-11-26 17:00',
          reason: ' Trae tu ticket ',
        }),
      ).toEqual({
        id: 'rr:1',
        action: 'programar',
        mode: 'entrega_en_tienda',
        when: '2026-11-26T17:00',
        reason: 'Trae tu ticket',
      })
    })

    it('a closed request has no due chip, only its state', () => {
      const row = itemRow(
        item({ queue: 'datos', due: '2026-11-20', state: 'closed' }),
        NOW,
      )
      expect(row.due).toBeNull()
      expect(row.state).toEqual({ label: 'Closed', tone: 'neutral' })
    })

    it('money that waits for a person says what is wrong', () => {
      const row = itemRow(
        item({
          id: 'dp:SFDP-1',
          queue: 'pagos',
          kind: 'pago',
          reason: 'unbooked',
          amount: 900,
          currency: 'USD',
        }),
        NOW,
      )
      expect(row.line).toBe('Online payment, charged but not recorded, 21 nov')
      expect(row.icon).toBe('lucide-hand-coins')
      expect(row.amount).toBe('USD 900.00')
    })

    it('a queue keeps its own rows; «Todas» keeps every row', () => {
      const items = [
        item(),
        item({ id: 'ld:1', queue: 'datos', kind: 'acceso' }),
      ]
      expect(itemRows(items, '', NOW).map((row) => row.id)).toEqual([
        'rr:abc123',
        'ld:1',
      ])
      expect(itemRows(items, 'datos', NOW).map((row) => row.id)).toEqual([
        'ld:1',
      ])
    })

    it('every state has its words', () => {
      expect(stateChip('in_progress')).toEqual({
        label: 'In progress',
        tone: 'neutral',
      })
      expect(stateChip('resolved')).toEqual({
        label: 'Resolved',
        tone: 'success',
      })
      expect(stateChip('rejected').label).toBe('Rejected')
      expect(stateChip('nope')).toBeNull()
    })

    it('an empty list says why', () => {
      expect(emptyText('', false).title).toBe('Nothing waiting')
      expect(emptyText('datos', false).title).toBe(
        'Nothing waiting in Personal data',
      )
      expect(emptyText('', true).title).toBe(
        'Nothing closed in the last 60 days',
      )
    })
  })

  describe('the sheet', () => {
    const detail = (extra = {}) => ({
      ...item(),
      words: 'La pantalla parpadea',
      contact: { email: 'ana@example.com', phone: '+52 55 1234 5678' },
      customer: { name: 'CUST-0001', label: 'Ana López' },
      documents: [],
      history: [],
      actions: ['aceptar', 'programar', 'rechazar', 'resolver'],
      citas: null,
      scheduled: null,
      notifies: true,
      ...extra,
    })

    it('links each document to its page in the shell or its own app', () => {
      expect(documentLink({ doctype: 'Sales Order', name: 'SO 1' })).toEqual({
        to: { path: '/documentos/pedidos/SO%201' },
      })
      expect(documentLink({ doctype: 'POS Invoice', name: 'T-1' })).toEqual({
        to: { path: '/documentos/tickets/T-1' },
      })
      expect(
        documentLink({ doctype: 'Repair Order', name: 'RO-00706' }),
      ).toEqual({
        href: '/taller/orders/RO-00706',
      })
      expect(documentLink({ doctype: 'Customer', name: 'CUST 1' })).toEqual({
        to: '/contactos/customer/CUST%201',
      })
      expect(
        documentLink({ doctype: 'Storefront Debt Payment', name: 'SFDP-1' }),
      ).toEqual({
        to: { path: '/documentos/tipo/Storefront%20Debt%20Payment/SFDP-1' },
      })
      expect(documentLink(null)).toBeNull()
    })

    it('the facts in reading order, the purchase and the customer as links', () => {
      const facts = detailFacts(
        detail({
          scheduled: { mode: 'recoleccion', when: '2026-11-25T10:30' },
          documents: [{ doctype: 'Sales Invoice', name: 'SINV-9' }],
        }),
        { now: NOW },
      )
      expect(facts.map((fact) => [fact.key, fact.label, fact.value])).toEqual([
        ['ref', 'Order', 'SAL-ORD-0001'],
        ['customer', 'Customer', 'Ana López'],
        ['amount', 'Amount', '$1,250.00'],
        ['reason', 'Why', 'Defective'],
        ['date', 'Asked', '21 nov 10:00'],
        ['scheduled', 'Pickup', '25 nov, 10:30'],
        ['doc:Sales Invoice:SINV-9', 'Invoice', 'SINV-9'],
      ])
      expect(facts[0].link).toEqual({
        to: { path: '/documentos/pedidos/SAL-ORD-0001' },
      })
      expect(facts[1].link).toEqual({ to: '/contactos/customer/CUST-0001' })
      expect(facts[2].link).toBeUndefined()
    })

    it('the schedule’s note is a fact of its own', () => {
      const facts = detailFacts(
        detail({
          scheduled: {
            mode: 'entrega_en_tienda',
            when: '2026-11-26T17:00',
            note: 'Trae tu ticket',
          },
        }),
        { now: NOW },
      )
      const byKey = Object.fromEntries(
        facts.map((fact) => [fact.key, [fact.label, fact.value]]),
      )
      expect(byKey.scheduled).toEqual([
        'Hand-over at the shop',
        whenText('2026-11-26T17:00', NOW),
      ])
      expect(byKey['scheduled-note']).toEqual(['Note', 'Trae tu ticket'])
      const none = detailFacts(
        detail({
          scheduled: { mode: 'visita', when: '2026-11-26T17:00', note: null },
        }),
        { now: NOW },
      )
      expect(none.some((fact) => fact.key === 'scheduled-note')).toBe(false)
    })

    it('the line under the name: what and why', () => {
      expect(detailSubtitle(detail())).toBe('Return, defective')
      expect(detailSubtitle(detail({ kind: 'acceso', reason: null }))).toBe(
        'Wants to see their data',
      )
      expect(detailSubtitle(null)).toBe('')
    })

    it('a day without an hour reads as the day alone', () => {
      expect(whenText('2026-11-25T00:00', NOW)).toBe('25 nov')
      expect(whenText('', NOW)).toBe('')
    })

    it('the ways to reach the person', () => {
      expect(
        reachLinks(detail().contact).map((link) => [link.key, link.href]),
      ).toEqual([
        ['llamar', 'tel:+525512345678'],
        ['whatsapp', 'https://wa.me/525512345678'],
        ['correo', 'mailto:ana@example.com'],
      ])
      expect(reachLinks({ email: 'no es correo', phone: '123' })).toEqual([])
      expect(reachLinks(null)).toEqual([])
    })

    it('one filled button: the next step, last', () => {
      expect(actionButtons(detail())).toEqual([
        { action: 'rechazar', label: 'Reject', primary: false },
        { action: 'programar', label: 'Schedule', primary: false },
        { action: 'resolver', label: 'Mark resolved', primary: false },
        { action: 'aceptar', label: 'Accept', primary: true },
      ])
      expect(
        actionButtons(
          detail({
            state: 'in_progress',
            actions: ['programar', 'rechazar', 'resolver'],
          }),
        ).at(-1),
      ).toEqual({ action: 'resolver', label: 'Mark resolved', primary: true })
      const closedAccount = actionButtons(
        detail({
          queue: 'bajas',
          kind: 'baja',
          actions: ['aceptar', 'resolver'],
        }),
      )
      expect(closedAccount).toEqual([
        { action: 'aceptar', label: 'Start', primary: false },
        { action: 'resolver', label: 'Mark resolved', primary: true },
      ])
      const unbooked = detail({
        queue: 'pagos',
        kind: 'pago',
        reason: 'unbooked',
        actions: ['resolver', 'reintentar'],
      })
      expect(actionButtons(unbooked).at(-1)).toEqual({
        action: 'reintentar',
        label: 'Retry',
        primary: true,
      })
      expect(
        actionButtons({ ...unbooked, reason: 'unknown' }).at(-1).action,
      ).toBe('resolver')
      expect(actionButtons(detail({ actions: [] }))).toEqual([])
    })

    it('the message box only where a step reaches the customer', () => {
      expect(hasMessage(detail())).toBe(true)
      expect(hasMessage(detail({ notifies: false }))).toBe(false)
      expect(
        hasMessage(
          detail({
            queue: 'pagos',
            kind: 'pago',
            actions: ['resolver', 'reintentar'],
          }),
        ),
      ).toBe(false)
      expect(tellsCustomer(detail({ queue: 'datos' }), 'programar')).toBe(false)
      expect(tellsCustomer(detail({ queue: 'datos' }), 'rechazar')).toBe(true)
    })

    it('a refusal says why; a schedule needs pickup or visit and the day', () => {
      expect(stepProblem('rechazar', { reason: ' ' })).toBe(
        'Write why: the customer reads it.',
      )
      expect(stepProblem('rechazar', { reason: 'Daño por agua' })).toBe('')
      expect(stepProblem('aceptar', { reason: '' })).toBe('')
      expect(stepProblem('aceptar', { reason: 'x'.repeat(241) })).toBe(
        'At most 240 characters.',
      )
      expect(stepProblem('programar', { mode: '', when: '' })).toBe(
        'Choose pickup or visit.',
      )
      expect(stepProblem('programar', { mode: 'visita', when: '' })).toBe(
        'Choose the day.',
      )
      expect(
        stepProblem('programar', {
          mode: 'visita',
          when: '2026-11-25 10:30:00',
        }),
      ).toBe('')
    })

    it('what a step sends', () => {
      expect(stepPayload('rr:1', 'aceptar', { reason: '  ' })).toEqual({
        id: 'rr:1',
        action: 'aceptar',
      })
      expect(
        stepPayload('rr:1', 'rechazar', { reason: ' Daño por agua ' }),
      ).toEqual({
        id: 'rr:1',
        action: 'rechazar',
        reason: 'Daño por agua',
      })
      expect(
        stepPayload('rr:1', 'programar', {
          reason: '',
          mode: 'recoleccion',
          when: '2026-11-25 10:30:00',
        }),
      ).toEqual({
        id: 'rr:1',
        action: 'programar',
        mode: 'recoleccion',
        when: '2026-11-25T10:30',
      })
    })

    it('the toast says the verb and whether the customer was told', () => {
      expect(stepToast('aceptar', true, detail())).toBe(
        'Accepted. The customer sees it in their app.',
      )
      expect(stepToast('rechazar', false, detail())).toBe(
        'Rejected. Tell the customer by WhatsApp or email.',
      )
      expect(
        stepToast('resolver', false, detail({ queue: 'pagos', kind: 'pago' })),
      ).toBe('Marked resolved.')
      expect(
        stepToast('aceptar', false, detail({ queue: 'bajas', kind: 'baja' })),
      ).toBe('Started.')
      expect(
        stepToast(
          'reintentar',
          false,
          detail({ queue: 'pagos', kind: 'pago' }),
        ),
      ).toBe('Asked the gateway again.')
    })

    it('a guiding sentence for closed accounts and money', () => {
      expect(guideText(detail({ queue: 'bajas' }))).toContain(
        'invoices and fiscal records stay',
      )
      expect(guideText(detail({ queue: 'pagos', reason: 'review' }))).toContain(
        'Never refund it',
      )
      expect(guideText(detail())).toBe('')
    })

    it('the appointments link carries the customer’s contact', () => {
      expect(citasLink(null)).toBeNull()
      expect(citasLink({ contact: 'CONT-1', contact_label: 'Ana López' })).toBe(
        '/agenda?new_cita=1&contact=CONT-1&contact_label=Ana+L%C3%B3pez',
      )
      expect(citasLink({ contact: null, contact_label: 'Ana' })).toBe(
        '/agenda?new_cita=1',
      )
    })
  })

  describe('the door on /negocio/app-clientes', () => {
    it('says what waits', () => {
      expect(doorLine({ count: 0, urgent: false })).toBe('Nothing waiting')
      expect(doorLine({ count: 1, urgent: false })).toBe('1 waiting')
      expect(doorLine({ count: 4, urgent: true })).toBe('4 waiting')
      expect(doorLine(null)).toBe('Nothing waiting')
    })
  })
})
