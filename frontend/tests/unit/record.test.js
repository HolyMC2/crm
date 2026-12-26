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
  createApp,
  defineComponent,
  effectScope,
  h,
  nextTick,
  onBeforeUnmount,
  reactive,
  ref,
} from 'vue'
import fs, { readFileSync } from 'node:fs'
import path, { resolve } from 'node:path'
import {
  keyOwner,
  pageShortcuts,
  registerPageShortcuts,
  shellCheatSheet,
  useShellKeyboard,
} from '@/composables/shellKeyboard'
import {
  recordActionKeys,
  recordActions,
  runRecordAction,
  useRecordActions,
} from '@/composables/recordActions'
import { dealRecordActions } from '@/utils/dealRecordActions'
import { recordItem } from '@/utils/shellPalette'
import { takeCreateRequest } from '@/utils/shellCreate'
import Actividad from '@/components/documentos/Actividad.vue'
import {
  cleanTag,
  emailEvents,
  filterCounts,
  inFilter,
} from '@/documentos/actividad'
import { recordActionsFor } from '@/documentos/acciones'
import RecordIsland from '@/components/documentos/RecordIsland.vue'
import {
  hostedModules,
  moduleKeyFor,
  shellBoot,
} from '@/composables/muelleShell'
import {
  dueParts,
  ganttModel,
  ganttScroll,
  isClosed,
  metaOf,
  normalizeScope,
  normalizeView,
  percentOf,
  progressText,
  proyectoError,
  proyectoRoute,
  recordProyectoLine,
  scopeLabel,
  SECTIONS,
  sectionsOf,
  spanText,
  statusLabel,
} from '@/composables/useProyectos'
import RecordProyectos from '@/components/proyectos/RecordProyectos.vue'
import RecordPendientes from '@/components/pendientes/RecordPendientes.vue'
import {
  handoffFrom,
  handoffQuery,
  returnFrom,
  withoutHandoff,
} from '@/utils/proyectoHandoff'
import { recoveryModule } from '@/utils/shellRoutes'
import Cronograma from '@/components/proyectos/Cronograma.vue'
import {
  repairPath,
  repairText,
  repairMoney,
  repairOrderHref,
  repairReturnPath,
  tallerIntakeHref,
  tallerOrderHref,
} from '@/utils/repairOrders'
import { call } from 'frappe-ui'
import { useRepairOrders } from '@/composables/repairOrders'
import RepairOrdersSection from '@/components/doco/RepairOrdersSection.vue'
import RewriteMenu from '@/components/doco/inbox/RewriteMenu.vue'
import { formatMovedCounts } from '@/utils/mergeSummary'
import { useStubs } from './helpers/mockSwitch.js'

vi.mock('frappe-ui', async () => {
  const base = await (
    await import('./helpers/frappeUi.js')
  ).frappeUi([
    'Button',
    'Dropdown',
    'call',
    'createResource',
    'getConfig',
    'setConfig',
    'toast',
  ])
  return (await import('./helpers/mockSwitch.js')).switchable(
    {
      recordActions: () => ({ call: vi.fn() }),
      recordProyectos: async () => {
        const { h } = await import('vue')
        return {
          Button: {
            props: ['label'],
            emits: ['click'],
            setup:
              (props, { emit }) =>
              () =>
                h('button', { onClick: () => emit('click') }, props.label),
          },
          call: vi.fn(async () => []),
        }
      },
      repairOrders: () => ({ call: vi.fn() }),
      repairOrdersSection: () => ({
        call: (...args) => api.call(...args),
        createResource: vi.fn(),
        Button: defineComponent({
          props: {
            label: { type: String, default: '' },
            disabled: Boolean,
            loading: Boolean,
          },
          setup:
            (props, { slots }) =>
            () =>
              h(
                'button',
                { disabled: props.disabled || props.loading },
                props.label || slots.default?.(),
              ),
        }),
        Badge: defineComponent({
          props: { label: { type: String, default: '' } },
          setup: (props) => () => h('span', props.label),
        }),
      }),
      rewriteMenu: () => ({
        call: (...args) => context.call(...args),
        createResource: () => context.features,
        toast: { success: context.success, error: context.error },
        // The menu as plain buttons: what a tap on each choice does is the contract.
        Dropdown: {
          props: ['options'],
          setup(props, { slots }) {
            return () =>
              h('div', [
                slots.default?.({ open: false }),
                ...props.options.map((option) =>
                  h(
                    'button',
                    { 'data-option': option.label, onClick: option.onClick },
                    option.label,
                  ),
                ),
              ])
          },
        },
      }),
    },
    () => base,
  )
})

vi.mock('@/documentos/api', async (actual) => ({
  ...(await actual()),
  docApi: vi.fn(async () => ({ events: [], correos: [], files: [] })),
}))

const state = vi.hoisted(() => ({ api: vi.fn(), pendientes: vi.fn() }))

vi.mock('vue-router', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      recordProyectos: () => ({
        useRoute: () => ({
          fullPath: '/ventas/deal/DEAL-1?tab=overview',
          params: {},
          query: {},
        }),
        useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
      }),
      repairOrdersSection: () => ({
        useRoute: () => ({
          fullPath: '/deals/DEAL-1?returnTo=%2Fdeals%3Fowner%3Dme#activity',
        }),
      }),
    },
    importOriginal,
  ),
)

vi.mock('@/composables/useProyectos', async (importOriginal) => ({
  ...(await importOriginal()),
  proyectosApi: state.api,
}))

vi.mock('@/composables/usePendientes', async (importOriginal) => ({
  ...(await importOriginal()),
  pendientesApi: state.pendientes,
}))

// The sheets are their own units; here only that the door opens them matters.
vi.mock('@/components/proyectos/ProyectoSheet.vue', async () => {
  const { h } = await import('vue')
  return {
    __esModule: true,
    default: {
      props: ['modelValue', 'initialName'],
      setup: (props) => () =>
        props.modelValue
          ? h('div', { 'data-sheet': '', 'data-name': props.initialName })
          : null,
    },
  }
})

vi.mock('@/components/pendientes/CreateDialog.vue', async () => ({
  __esModule: true,
  default: { render: () => null },
}))

const api = vi.hoisted(() => ({
  call: vi.fn(),
  hasTaller: null,
  requestTallerPhotos: vi.fn(),
}))

vi.mock('@/composables/inbox', async () => {
  const { ref } = await import('vue')
  api.hasTaller = ref(true)
  return {
    hasTaller: api.hasTaller,
    requestTallerPhotos: (...args) => api.requestTallerPhotos(...args),
  }
})

const context = vi.hoisted(() => ({
  call: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  features: { data: { enable_ai: true }, loading: false, fetch: vi.fn() },
}))

vi.mock('@/utils/crmCapabilities', async () => {
  const { ref } = await import('vue')
  return { addonAvailable: ref(true) }
})

// Ctrl+K lists them first and the keyed ones are page keys, listed in Alt+H
// «En esta página» only while the record is mounted.
describe('recordActions', () => {
  beforeAll(() => useStubs('recordActions'))

  let app, host

  const press = (init, target = document.body) =>
    target.dispatchEvent(
      new KeyboardEvent('keydown', {
        bubbles: true,
        cancelable: true,
        ...init,
      }),
    )

  /** Mount the shell's listener plus a record component declaring `getter`. */
  function mountRecord(getter) {
    host = document.createElement('div')
    document.body.append(host)
    const shown = ref(true)
    const Record = {
      setup() {
        useRecordActions(getter)
        return () => h('p', 'record')
      },
    }
    app = createApp({
      setup() {
        useShellKeyboard({
          openPalette: vi.fn(),
          openHelp: vi.fn(),
          modules: ref([]),
          router: { push: vi.fn() },
        })
        return () => (shown.value ? h(Record) : h('p', 'list'))
      },
    })
    app.mount(host)
    return shown
  }

  const pageRows = () =>
    shellCheatSheet({ shell: { create: false } }).find((s) => s.id === 'page')
      ?.rows || []

  beforeEach(() => {
    globalThis.__ = (text, args) =>
      args ? text.replace(/{(\d+)}/g, (_, i) => args[i]) : text
  })

  afterEach(() => {
    app?.unmount()
    app = null
    host?.remove()
    document.querySelectorAll('[aria-modal]').forEach((el) => el.remove())
    delete window.lang
  })

  describe('record actions registry', () => {
    it('lists keyed actions in «En esta página» only while the record is mounted', async () => {
      const call = vi.fn()
      const shown = mountRecord(() => [
        { id: 'a.call', title: 'Call the contact', keys: ['l'], run: call },
        { id: 'a.won', title: 'Mark as won', run: vi.fn() },
        // No run: neither an action nor a key.
        { id: 'a.broken', title: 'Broken', keys: ['b'] },
      ])
      await nextTick()
      expect(recordActions.value.map((a) => a.id)).toEqual(['a.call', 'a.won'])
      expect(pageRows()).toEqual([
        { id: 'record.a.call', keys: ['L'], description: 'Call the contact' },
      ])
      press({ key: 'l' })
      expect(call).toHaveBeenCalledTimes(1)
      press({ key: 'b' })
      shown.value = false
      await nextTick()
      expect(recordActions.value).toEqual([])
      expect(pageShortcuts.value.extra).toEqual([])
      expect(pageRows()).toEqual([])
      press({ key: 'l' })
      expect(call).toHaveBeenCalledTimes(1)
    })

    it('follows the record: an action that stops applying leaves the sheet', async () => {
      const mobile = ref('+52 55 1234 5678')
      mountRecord(() =>
        mobile.value
          ? [{ id: 'a.call', title: 'Call', keys: ['l'], run: vi.fn() }]
          : [],
      )
      await nextTick()
      expect(pageRows().map((row) => row.id)).toEqual(['record.a.call'])
      mobile.value = ''
      await nextTick()
      expect(pageRows()).toEqual([])
      expect(recordActions.value).toEqual([])
    })

    it('never fires while typing or under a dialog', async () => {
      const run = vi.fn()
      mountRecord(() => [{ id: 'a.w', title: 'W', keys: ['w'], run }])
      await nextTick()
      const input = document.createElement('textarea')
      document.body.append(input)
      input.focus()
      press({ key: 'w' }, input)
      expect(run).not.toHaveBeenCalled()
      input.remove()
      const dialog = document.createElement('div')
      dialog.setAttribute('aria-modal', 'true')
      document.body.append(dialog)
      press({ key: 'w' })
      expect(run).not.toHaveBeenCalled()
      dialog.remove()
      press({ key: 'w' })
      expect(run).toHaveBeenCalledTimes(1)
    })

    it('runRecordAction runs by id, and says when the record is gone', async () => {
      const run = vi.fn()
      const shown = mountRecord(() => [{ id: 'a.q', title: 'Q', run }])
      await nextTick()
      expect(runRecordAction('a.q')).toBe(true)
      expect(run).toHaveBeenCalledTimes(1)
      shown.value = false
      await nextTick()
      expect(runRecordAction('a.q')).toBe(false)
    })

    it('keys declare the action under a record.* id with its English title', () => {
      const run = vi.fn()
      const [entry] = recordActionKeys([
        { id: 'x', title: 'Prepare quotation', keys: ['q'], run },
        { id: 'y', title: 'Mark as lost', run },
      ])
      expect(entry).toMatchObject({
        id: 'record.x',
        keys: ['q'],
        description: 'Prepare quotation',
      })
      entry.run()
      expect(run).toHaveBeenCalledTimes(1)
    })
  })

  describe('palette rows of the record', () => {
    it('a row per action: Spanish title, both languages findable, its first key', () => {
      window.lang = 'es-MX'
      globalThis.__ = (text) => ({ 'Call the contact': 'Llamar' })[text] ?? text
      expect(
        recordItem({
          id: 'deal.call',
          title: 'Call the contact',
          keywords: 'telefono',
          icon: 'lucide-phone',
          keys: ['l'],
          run: vi.fn(),
        }),
      ).toEqual({
        id: 'record.deal.call',
        group: 'acciones',
        title: 'Llamar',
        keywords: 'Call the contact telefono',
        icon: 'lucide-phone',
        action: 'record',
        args: { id: 'deal.call' },
        shortcut: 'l',
      })
      expect(
        recordItem({ id: 'deal.won', title: 'Mark as won', run: vi.fn() }),
      ).not.toHaveProperty('shortcut')
    })
  })

  describe('deal record actions (DealHeader)', () => {
    const STAGES = [
      { name: 'Nuevo', type: 'Open' },
      { name: 'Negociación', type: 'Ongoing' },
      { name: 'Ganado', type: 'Won' },
      { name: 'Cancelado', type: 'Lost' },
      { name: 'Abandonado', type: 'Lost' },
    ]
    const fns = () => ({
      call: vi.fn(),
      focusReply: vi.fn(),
      prepareQuote: vi.fn(),
      changeStage: vi.fn(),
    })

    it('a deal with a phone: l · w · q, then won and lost from the palette only', () => {
      const f = fns()
      const actions = dealRecordActions({
        isDeal: true,
        mobile: '+525512345678',
        status: 'Negociación',
        stages: STAGES,
        ...f,
      })
      expect(actions.map((a) => [a.id, a.keys?.join() || ''])).toEqual([
        ['deal.call', 'l'],
        ['deal.whatsapp', 'w'],
        ['deal.quote', 'q'],
        ['deal.won', ''],
        ['deal.lost', ''],
      ])
      for (const action of actions) action.run()
      expect(f.call).toHaveBeenCalledTimes(1)
      expect(f.focusReply).toHaveBeenCalledTimes(1)
      expect(f.prepareQuote).toHaveBeenCalledTimes(1)
      // Lost goes through changeStage → requestStage, which asks the reason.
      expect(f.changeStage.mock.calls).toEqual([['Ganado'], ['Cancelado']])
    })

    it('«Programar seguimiento» comes first, palette only (n is the next-step key)', () => {
      const schedule = vi.fn()
      const actions = dealRecordActions({
        isDeal: true,
        mobile: '1',
        stages: STAGES,
        ...fns(),
        scheduleNextStep: schedule,
      })
      expect(actions[0].id).toBe('deal.next-step')
      expect(actions[0].keys).toBeUndefined()
      actions[0].run()
      expect(schedule).toHaveBeenCalledOnce()
    })

    it('no phone, no «Llamar»; a won deal offers only «Marcar como perdido»', () => {
      const actions = dealRecordActions({
        isDeal: true,
        mobile: '',
        status: 'Ganado',
        stages: STAGES,
        ...fns(),
      })
      expect(actions.map((a) => a.id)).toEqual([
        'deal.whatsapp',
        'deal.quote',
        'deal.lost',
      ])
    })

    it('a lead (or no record) has none; a tenant without Won/Lost has no stage rows', () => {
      expect(dealRecordActions({ isDeal: false, ...fns() })).toEqual([])
      const open = dealRecordActions({
        isDeal: true,
        mobile: '1',
        stages: [{ name: 'Nuevo', type: 'Open' }],
        ...fns(),
      })
      expect(open.map((a) => a.id)).toEqual([
        'deal.call',
        'deal.whatsapp',
        'deal.quote',
      ])
    })

    it('DealHeader wires its own call, focusReply, changeStage and the Artículos tab', () => {
      const header = readFileSync(
        resolve(__dirname, '../../src/components/doco/inbox/DealHeader.vue'),
        'utf8',
      )
      expect(header).toMatch(
        /useRecordActions\(\(\) =>\s*dealRecordActions\(\{[\s\S]*?isDeal: isDeal\.value && !!activeDeal\.value,[\s\S]*?call,\s*focusReply,\s*prepareQuote: \(\) => \(activeTab\.value = 'items'\),\s*changeStage,/,
      )
      // «Preparar cotización» in Resumen does the same: the Artículos tab.
      const overview = readFileSync(
        resolve(__dirname, '../../src/components/doco/inbox/DealOverview.vue'),
        'utf8',
      )
      expect(overview).toMatch(
        /:title="__\('Preparar cotización'\)"\s*@click="\$emit\('navigate', 'items'\)"/,
      )
    })

    it('every title is in the es-MX catalog', () => {
      const po = readFileSync(
        resolve(__dirname, '../../../crm/locale/es.po'),
        'utf8',
      )
      const actions = dealRecordActions({
        isDeal: true,
        mobile: '1',
        stages: STAGES,
        ...fns(),
      })
      for (const { title } of actions) {
        const entry = new RegExp(`msgid "${title}"\\nmsgstr "([^"]+)"`)
        expect(po, title).toMatch(entry)
      }
      expect(po).toMatch(/msgid "New Deal"\nmsgstr "Nuevo trato"/)
    })
  })

  describe('«Nuevo trato» by URL on the deals list', () => {
    it('the query leaves first; the list mounted again opens the dialog once', () => {
      const router = { replace: vi.fn() }
      const history = { state: { back: '/hoy' }, replaceState: vi.fn() }
      const route = { query: { create: '1', layout: 'list' } }
      expect(takeCreateRequest(route, router, history)).toBe(false)
      expect(router.replace).toHaveBeenCalledWith({
        query: { layout: 'list' },
        state: { muelleCreate: 1 },
      })
      history.state = { back: '/hoy', muelleCreate: 1 }
      expect(
        takeCreateRequest({ query: { layout: 'list' } }, router, history),
      ).toBe(true)
      expect(history.replaceState).toHaveBeenCalledWith(
        { back: '/hoy', muelleCreate: null },
        '',
      )
      history.state = { back: '/hoy', muelleCreate: null }
      expect(takeCreateRequest({ query: {} }, router, history)).toBe(false)
    })
  })
})

// Actividad y comentarios (RecordActivity): one timeline of events, comments and
// the record's emails, filtered by Todo / Comentarios / Correos / Cambios.
describe('recordActivity', () => {
  beforeAll(() => useStubs('recordActivity'))

  const events = [
    { kind: 'create', who: 'Ana', at: '2026-10-01 09:00:00' },
    {
      kind: 'comment',
      who: 'Beto',
      text: 'Llamar el lunes',
      at: '2026-10-02 10:00:00',
    },
    { kind: 'edit', who: 'Ana', fields: ['Monto'], at: '2026-10-03 11:00:00' },
    {
      kind: 'assignment',
      who: 'Ana',
      text: 'Asignado a Beto',
      at: '2026-10-03 12:00:00',
    },
  ]

  const correos = [
    {
      name: 'COMM-1',
      asunto: 'Cotización 12',
      de: { nombre: 'Ana López', correo: 'ana@tienda.mx' },
      fecha: '2026-10-04 08:00:00',
      direccion: 'enviado',
      snippet: 'Te mando la cotización',
    },
    {
      name: 'COMM-2',
      asunto: 'Re: Cotización 12',
      de: { nombre: 'Cliente', correo: 'cliente@x.mx' },
      fecha: '2026-10-05 08:00:00',
      direccion: 'recibido',
    },
  ]

  describe('record activity filters', () => {
    it('splits comments, emails and every other change', () => {
      const all = [...events, ...emailEvents(correos)]
      expect(filterCounts(all)).toEqual({
        all: 6,
        comment: 1,
        email: 2,
        change: 3,
      })
      expect(
        all.filter((e) => inFilter(e, 'change')).map((e) => e.kind),
      ).toEqual(['create', 'edit', 'assignment'])
      expect(inFilter(events[1], 'all')).toBe(true)
      expect(inFilter(null, 'all')).toBe(false)
    })

    it('turns the record emails into events that name a person, never an address', () => {
      const [sent, received] = emailEvents(correos, (de) => de.nombre)
      expect(sent).toMatchObject({
        kind: 'email',
        id: 'COMM-1',
        who: 'Ana López',
        text: 'Cotización 12',
        direction: 'enviado',
      })
      expect(received.direction).toBe('recibido')
      expect(emailEvents([{ asunto: 'sin nombre' }])).toEqual([])
    })

    it('cleans a tag the way the server keeps it', () => {
      expect(cleanTag('  Cliente,  VIP ')).toBe('Cliente VIP')
      expect(cleanTag('x'.repeat(60))).toHaveLength(40)
      expect(cleanTag(null)).toBe('')
    })
  })

  async function render(props) {
    const el = document.createElement('div')
    const app = createApp({ render: () => h(Actividad, props) })
    app.component('RouterLink', {
      props: ['to'],
      setup:
        (p, { slots }) =>
        () =>
          h('a', { href: p.to.path }, slots.default?.()),
    })
    app.mount(el)
    await nextTick()
    return { el, app }
  }

  describe('Actividad inside RecordActivity', () => {
    it('shows only the chosen filter, emails among the events by date', async () => {
      const { el, app } = await render({
        activity: { events },
        heading: false,
        filter: 'all',
        emails: emailEvents(correos, (de) => de.nombre),
      })
      const rows = [...el.querySelectorAll('[data-testid="documentos-event"]')]
      expect(rows).toHaveLength(6)
      // newest first: the received email leads
      expect(rows[0].textContent).toContain('Llegó un correo de Cliente')
      expect(
        el
          .querySelector('[data-testid="documentos-email"]')
          .getAttribute('href'),
      ).toBe('/correo/COMM-2')
      expect(el.querySelector('h2')).toBeNull()
      app.unmount()
    })

    it('draws a comment as a bubble and says when a filter is empty', async () => {
      const { el, app } = await render({
        activity: { events },
        heading: false,
        filter: 'comment',
      })
      expect(
        el.querySelector('[data-testid="documentos-comment"]').textContent,
      ).toBe('Llamar el lunes')
      app.unmount()
      const empty = await render({
        activity: { events },
        heading: false,
        filter: 'email',
      })
      expect(
        empty.el.querySelector('[data-testid="documentos-events-empty"]')
          .textContent,
      ).toContain('Aún no se ha mandado ningún correo')
      empty.app.unmount()
    })
  })
})

// «⋯ › Comentar» lands the cursor in the comment box: the «⋯» sheet that asked
// is still open (its focus trap refuses the box) and gives the focus back to
// «⋯» when it leaves; the box takes it after that.
describe('recordActivityFocus', async () => {
  beforeAll(() => useStubs('recordActivityFocus'))

  const { default: RecordActivity } = await import(
    '@/components/documentos/RecordActivity.vue'
  )

  const frame = () => new Promise((resolve) => requestAnimationFrame(resolve))

  let app, host

  afterEach(() => {
    app?.unmount()
    host?.remove()
    document.body.innerHTML = ''
  })

  describe('«Comentar» from the «⋯» sheet', () => {
    it('focuses the comment box once the sheet has left and handed its focus back', async () => {
      const block = ref(null)
      host = document.createElement('div')
      document.body.append(host)
      app = createApp({
        render: () =>
          h(RecordActivity, {
            ref: block,
            doctype: 'Item',
            name: 'MOD00526',
            activity: { events: [], correos: [] },
          }),
      })
      app.config.globalProperties.__ = (text) => text
      app.mount(host)
      await nextTick()
      // The «⋯» button and its open sheet, its row focused.
      const trigger = document.createElement('button')
      trigger.textContent = '⋯'
      document.body.append(trigger)
      const sheet = document.createElement('div')
      sheet.setAttribute('role', 'dialog')
      sheet.innerHTML = '<button id="row">Comentar</button>'
      document.body.append(sheet)
      sheet.querySelector('#row').focus()

      block.value.open('comment')
      await frame()
      await frame()
      const box = document.querySelector('[data-testid="record-activity-text"]')
      expect(document.activeElement).not.toBe(box)
      // The sheet leaves and gives the focus back to «⋯» (reka's close focus).
      sheet.remove()
      trigger.focus()
      for (let i = 0; i < 6; i++) await frame()
      expect(document.activeElement).toBe(box)
    })
  })
})

// A record's bar, WhatsApp-style: llamar, WhatsApp and correo share one
// island, the bolt holds the steps and the follow-ups, «⋯» the rest.
describe('recordIsland', () => {
  beforeAll(() => useStubs('recordIsland'))

  const labels = (group) => group.items.map((item) => item.label)

  describe('recordActionsFor', () => {
    it('puts the steps and «Editar» first, then what keeps the record in sight', () => {
      const groups = recordActionsFor({
        steps: [
          { label: 'Confirmar', icon: 'lucide-check' },
          { label: 'Facturar' },
        ],
        canEdit: true,
        tools: [
          { key: 'assign', label: 'Asignar', allowed: true },
          { key: 'avisame', label: 'Avísame…', allowed: true },
          { key: 'repetir', label: 'Repetir cada…', allowed: true },
          { key: 'pendiente', label: 'Nuevo pendiente', allowed: true },
        ],
      })
      expect(groups.map((g) => g.title)).toEqual([
        'Siguiente paso',
        'Dar seguimiento',
      ])
      expect(labels(groups[0])).toEqual(['Confirmar', 'Facturar', 'Editar'])
      expect(groups[0].items.map((i) => i.key)).toEqual([
        'paso:0',
        'paso:1',
        'editar',
      ])
      expect(labels(groups[1])).toEqual([
        'Nuevo pendiente',
        'Avísame…',
        'Repetir cada…',
      ])
    })

    it('has nothing to show for a record with no step and no follow-up', () => {
      expect(
        recordActionsFor({ steps: [], canEdit: false, tools: [] }),
      ).toEqual([])
    })
  })

  let app

  let root

  function mount(props) {
    const events = []
    root = document.createElement('div')
    document.body.appendChild(root)
    app = createApp({
      render: () =>
        h(RecordIsland, {
          who: 'Ana López',
          ...props,
          onMessage: () => events.push('message'),
          onMail: () => events.push('mail'),
          onTools: () => events.push('tools'),
          onPick: (item) => events.push(`pick:${item.key}`),
        }),
    })
    app.mount(root)
    return events
  }

  afterEach(() => {
    app?.unmount()
    root?.remove()
  })

  const reach = (kind) => root.querySelector(`[data-reach="${kind}"]`)

  describe('the record island', () => {
    it('calls, writes on WhatsApp and mails the record’s person', () => {
      const events = mount({
        reach: { phone: '+52 (667) 100-2000', email: 'ana@example.com' },
        mail: { allowed: true },
      })
      expect(reach('call').getAttribute('href')).toBe('tel:+526671002000')
      expect(reach('call').getAttribute('aria-label')).toBe(
        'Llamar a Ana López',
      )
      expect(reach('whatsapp').getAttribute('href')).toBe(
        'https://wa.me/526671002000',
      )
      reach('mail').click()
      root.querySelector('[data-testid="documentos-tools-open"]').click()
      expect(events).toEqual(['mail', 'tools'])
    })

    it('opens the shop’s composer for WhatsApp when Ventas is on', () => {
      const events = mount({ reach: { phone: '6671002000' }, composer: true })
      expect(reach('whatsapp').tagName).toBe('BUTTON')
      reach('whatsapp').click()
      expect(events).toEqual(['message'])
    })

    it('shows only the ways the record has; correo waits in «⋯» on a phone', () => {
      mount({ reach: { email: 'ana@example.com' }, mail: { allowed: true } })
      expect(reach('call')).toBeNull()
      expect(reach('whatsapp')).toBeNull()
      expect(reach('mail')).not.toBeNull()
      app.unmount()
      root.remove()
      mount({
        reach: { phone: '6671002000', email: 'ana@example.com' },
        mail: { allowed: true },
        phone: true,
      })
      expect(reach('call')).not.toBeNull()
      expect(reach('mail')).toBeNull()
    })

    it('answers the keyboard: «a» the bolt, «.» «⋯», Ctrl+K lists what the worker may do', async () => {
      const events = mount({
        reach: {},
        groups: recordActionsFor({
          steps: [
            { label: 'Cambiar precio', icon: 'lucide-tag' },
            { label: 'Hacer conteo', allowed: false, reason: 'Sin permiso' },
          ],
          tools: [
            { key: 'pendiente', label: 'Nuevo pendiente', allowed: true },
          ],
        }).map((group) => ({
          ...group,
          items: group.items.map((item) =>
            item.label === 'Hacer conteo' ? { ...item, allowed: false } : item,
          ),
        })),
      })
      expect(recordActions.value.map((action) => action.title)).toEqual([
        'Acciones',
        'Cambiar precio',
        'Nuevo pendiente',
        'Herramientas',
      ])
      const keys = pageShortcuts.value.extra.map((row) => row.keys.join())
      expect(keys).toEqual(['a', '.'])
      runRecordAction('bolt.paso:0')
      runRecordAction('bolt.pendiente')
      runRecordAction('herramientas')
      expect(events).toEqual(['pick:paso:0', 'pick:pendiente', 'tools'])
      expect(root.querySelector('[role="dialog"]')).toBeNull()
      runRecordAction('acciones')
      await nextTick()
      const pop = root.querySelector('[role="dialog"][aria-label="Acciones"]')
      expect(pop).not.toBeNull()
      // ↑/↓ walk its actions round, Home/End jump to the ends.
      const actions = [
        ...pop.querySelectorAll('a[href], button:not(:disabled)'),
      ]
      expect(actions.length).toBeGreaterThan(1)
      const key = (name) =>
        document.activeElement.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: name,
            bubbles: true,
            cancelable: true,
          }),
        )
      actions[0].focus()
      key('ArrowDown')
      expect(document.activeElement).toBe(actions[1])
      key('ArrowUp')
      key('ArrowUp')
      expect(document.activeElement).toBe(actions[actions.length - 1])
      key('Home')
      expect(document.activeElement).toBe(actions[0])
      key('End')
      expect(document.activeElement).toBe(actions[actions.length - 1])
      app.unmount()
      root.remove()
      app = null
      expect(recordActions.value).toEqual([])
    })

    it('a page’s own «a» wins over the bolt’s (Garantía assigns, Gasto factura asks for approval)', async () => {
      const assign = vi.fn()
      root = document.createElement('div')
      document.body.appendChild(root)
      app = createApp({
        setup() {
          useShellKeyboard({
            openPalette: vi.fn(),
            openHelp: vi.fn(),
            modules: ref([]),
            router: { push: vi.fn() },
          })
          // The record page lists «a» and answers it with its own listener.
          registerPageShortcuts(null, () => [
            {
              id: 'garantias.assign',
              keys: ['a'],
              description: 'Assign the case',
            },
          ])
          const onKey = (event) => {
            if (!event.defaultPrevented && event.key === 'a') assign()
          }
          window.addEventListener('keydown', onKey)
          onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
        },
        render: () =>
          h(RecordIsland, {
            who: 'Ana López',
            reach: {},
            groups: recordActionsFor({
              steps: [{ label: 'Cerrar caso', icon: 'lucide-check' }],
            }),
          }),
      })
      app.mount(root)
      await nextTick()
      expect(keyOwner('a')).toBe('garantias.assign')
      expect(keyOwner('.')).toBe('record.herramientas')
      document.body.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'a',
          bubbles: true,
          cancelable: true,
        }),
      )
      await nextTick()
      expect(assign).toHaveBeenCalledTimes(1)
      expect(
        root.querySelector('[role="dialog"][aria-label="Acciones"]'),
      ).toBeNull()
      // The bolt does not claim «a» there; the sheet lists the page's «a» once.
      const bolt = root.querySelector('[data-testid="documentos-acciones"]')
      expect(bolt.hasAttribute('data-shortcut')).toBe(false)
      const rows = shellCheatSheet({ modules: [] }).flatMap((section) =>
        section.rows.map((row) => row.id),
      )
      expect(rows).toContain('garantias.assign')
      expect(rows).not.toContain('record.acciones')
      expect(rows).toContain('record.herramientas')
    })

    it('keeps a refused correo in place and says why', () => {
      const events = mount({
        reach: {},
        mail: { allowed: false, reason: 'Guarda el borrador primero.' },
      })
      expect(reach('mail').getAttribute('title')).toBe(
        'Guarda el borrador primero.',
      )
      // The kit's disabled ink, never a fade.
      expect(reach('mail').className).toContain('text-ink-gray-5')
      expect(reach('mail').className).not.toMatch(/opacity-/)
      reach('mail').click()
      expect(events).toEqual(['mail'])
    })

    it('presses with the state layer alone: no fill of its own under the pointer', () => {
      mount({
        reach: { phone: '6671002000', email: 'ana@example.com' },
        mail: { allowed: true },
        groups: recordActionsFor({ steps: [{ label: 'Confirmar' }] }),
      })
      const controls = root.querySelectorAll('.press')
      expect(controls.length).toBeGreaterThanOrEqual(5)
      for (const control of controls)
        expect(control.className).not.toMatch(/(hover|active):bg-/)
    })

    it('the bolt lists steps and follow-ups as rows: no headings, a hairline between, a refused one says why', async () => {
      mount({
        reach: {},
        groups: recordActionsFor({
          steps: [{ label: 'Confirmar' }, { label: 'Facturar' }],
          canEdit: true,
          tools: [
            { key: 'pendiente', label: 'Nuevo pendiente', allowed: true },
            {
              key: 'avisame',
              label: 'Avísame…',
              allowed: false,
              reason: 'Sin permiso para avisos.',
            },
          ],
        }),
      })
      runRecordAction('acciones')
      await nextTick()
      const pop = root.querySelector('[role="dialog"][aria-label="Acciones"]')
      expect(pop.textContent).not.toContain('Siguiente paso')
      expect(pop.textContent).not.toContain('Dar seguimiento')
      expect(pop.querySelectorAll('hr')).toHaveLength(1)
      const row = (key) => pop.querySelector(`[data-accion="${key}"]`)
      expect(row('editar').textContent.trim()).toBe('Editar')
      const off = row('avisame')
      expect(off.getAttribute('aria-disabled')).toBe('true')
      expect(off.textContent).toContain('Sin permiso para avisos.')
      expect(off.className).toContain('text-ink-gray-5')
      expect(off.className).not.toMatch(/opacity-/)
    })
  })

  // The island follows the name on a desk (ui/AppBar `island`): every bar that
  // carries one has to say so, or a new record page puts it back at the far edge.
  describe('record bars', () => {
    const src = path.resolve(__dirname, '../../src')
    const vueFiles = (dir) =>
      fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const p = path.join(dir, entry.name)
        if (entry.isDirectory()) return vueFiles(p)
        return entry.name.endsWith('.vue') ? [p] : []
      })
    // The opening tag ends at the first `>` outside a quoted attribute value.
    const openingTag = (text, from) => {
      let quote = ''
      for (let i = from; i < text.length; i += 1) {
        const c = text[i]
        if (quote) quote = c === quote ? '' : quote
        else if (c === '"' || c === "'") quote = c
        else if (c === '>') return text.slice(from, i + 1)
      }
      return text.slice(from)
    }
    it('pass `island` to the AppBar whenever its actions hold a RecordIsland', () => {
      const missing = []
      let bars = 0
      for (const file of vueFiles(src)) {
        const text = fs.readFileSync(file, 'utf8')
        for (const match of text.matchAll(/<AppBar\b/g)) {
          const end = text.indexOf('</AppBar>', match.index)
          if (
            end < 0 ||
            !text.slice(match.index, end).includes('<RecordIsland')
          )
            continue
          bars += 1
          if (!/\sisland(\s|>|=)/.test(openingTag(text, match.index)))
            missing.push(path.relative(src, file))
        }
      }
      expect(bars).toBeGreaterThanOrEqual(12)
      expect(missing).toEqual([])
    })
  })
})

// Shell F14c: a record page names the projects its pendientes belong to and
// starts one; a Taller order hands a new project to Proyectos and gets the way
// back; RecordPendientes rows name their project.
describe('recordProyectos', () => {
  beforeAll(() => useStubs('recordProyectos'))

  const flush = async () => {
    for (let i = 0; i < 6; i++) await nextTick()
    await new Promise((done) => setTimeout(done, 0))
  }

  let app, root, links

  function mount(component, props = {}) {
    root = document.createElement('div')
    document.body.appendChild(root)
    links = []
    app = createApp({ render: () => h(component, reactive({ ...props })) })
    app.config.globalProperties.__ = globalThis.__
    app.component('RouterLink', {
      props: ['to'],
      setup:
        (props, { slots }) =>
        () => {
          links.push(props.to)
          return h(
            'a',
            { 'data-to': JSON.stringify(props.to) },
            slots.default?.(),
          )
        },
    })
    app.mount(root)
  }

  beforeEach(() => {
    state.api.mockReset()
    state.pendientes.mockReset()
    shellBoot.value = {
      modules: {
        pendientes: {
          enabled: true,
          today: '2026-11-15',
          capabilities: { create: true },
        },
        proyectos: { enabled: true, capabilities: { create: true } },
      },
    }
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
    shellBoot.value = null
  })

  describe('RecordProyectos', () => {
    it('names each project with its progress and opens its plan with the way back', async () => {
      state.api.mockResolvedValue({
        rows: [
          {
            name: 'PROJ-1',
            project_name: 'Motor Tsuru',
            status: 'Open',
            total: 9,
            done: 4,
          },
          { name: null, project_name: null, status: null, total: 1, done: 0 },
        ],
        can_create: true,
      })
      mount(RecordProyectos, {
        referenceType: 'CRM Deal',
        referenceName: 'DEAL-1',
        referenceLabel: 'iPhone 13 de Ana',
        returnLabel: 'el trato',
      })
      await flush()
      expect(state.api).toHaveBeenCalledWith('de_registro', {
        reference_type: 'CRM Deal',
        reference_name: 'DEAL-1',
      })
      const text = root.textContent
      expect(text).toContain('Motor Tsuru')
      expect(text).toContain('4 of 9 done')
      // a project this worker cannot read: no name, no link
      expect(text).toContain('In a project')
      expect(root.querySelectorAll('[data-record-proyecto]')).toHaveLength(1)
      const to = links.find((link) => link?.name === 'Proyecto')
      expect(to.params.name).toBe('PROJ-1')
      expect(to.query.return_to).toBe('/crm/ventas/deal/DEAL-1?tab=overview')
      expect(to.query.return_label).toBe('el trato')
    })

    it('offers a project for this record, named after it', async () => {
      state.api.mockResolvedValue({ rows: [], can_create: true })
      mount(RecordProyectos, {
        referenceType: 'CRM Deal',
        referenceName: 'DEAL-1',
        referenceLabel: 'iPhone 13 de Ana',
      })
      await flush()
      root.querySelector('[data-record-proyecto-create]').click()
      await flush()
      expect(root.querySelector('[data-sheet]').dataset.name).toBe(
        'iPhone 13 de Ana',
      )
    })

    it('says nothing without projects and without the right to create one', async () => {
      state.api.mockResolvedValue({ rows: [], can_create: false })
      mount(RecordProyectos, {
        referenceType: 'CRM Deal',
        referenceName: 'DEAL-1',
      })
      await flush()
      expect(root.querySelector('[data-record-proyectos]')).toBeNull()
    })

    it('keeps the record page whole when the read fails', async () => {
      state.api.mockRejectedValue(new Error('boom'))
      mount(RecordProyectos, {
        referenceType: 'CRM Deal',
        referenceName: 'DEAL-1',
      })
      await flush()
      expect(root.querySelector('[data-record-proyectos]')).toBeNull()
    })
  })

  describe('RecordPendientes names the project of a row', () => {
    it('shows the project beside the date', async () => {
      state.pendientes.mockResolvedValue({
        linkable: true,
        rows: [
          {
            doctype: 'CRM Task',
            name: '7',
            description: 'Pedir la pieza',
            date: '2026-11-20',
            state: 'open',
            mine: true,
            project: 'PROJ-1',
            project_name: 'Motor Tsuru',
          },
        ],
        done: [],
        has_more: false,
      })
      mount(RecordPendientes, {
        referenceType: 'CRM Deal',
        referenceName: 'DEAL-1',
      })
      await flush()
      const chip = root.querySelector('[data-record-pendiente-proyecto]')
      expect(chip?.textContent).toContain('Motor Tsuru')
    })
  })

  describe('recordProyectoLine', () => {
    it('reads progress, and the state when the project is not running', () => {
      expect(recordProyectoLine({ status: 'Open', total: 9, done: 4 })).toBe(
        '4 of 9 done',
      )
      expect(recordProyectoLine({ status: 'On hold', total: 2, done: 0 })).toBe(
        '0 of 2 done · On hold',
      )
      expect(recordProyectoLine(null)).toBe('')
    })
  })

  describe('the Taller handoff', () => {
    it('reads the record a project is made from, and refuses junk', () => {
      expect(
        handoffFrom({
          ref_type: 'Repair Order',
          ref_name: 'RO-1',
          ref_label: 'iPhone 13',
        }),
      ).toEqual({
        reference_type: 'Repair Order',
        reference_name: 'RO-1',
        reference_label: 'iPhone 13',
      })
      expect(handoffFrom({ ref_type: 'Repair Order' })).toBeNull()
      expect(
        handoffFrom({ ref_type: 'Repair Order', ref_name: 'a\nb' }),
      ).toBeNull()
      expect(
        handoffFrom({ ref_type: 'Repair Order', ref_name: 'RO-1' })
          .reference_label,
      ).toBe('RO-1')
    })

    it('forwards the record and the way back, then forgets the one-shot keys', () => {
      const query = {
        nuevo: '1',
        ref_type: 'Repair Order',
        ref_name: 'RO-1',
        return_to: '/taller/orders/RO-1',
        return_label: 'la orden',
        list: 'all',
      }
      expect(handoffQuery(query)).toEqual({
        ref_type: 'Repair Order',
        ref_name: 'RO-1',
        return_to: '/taller/orders/RO-1',
        return_label: 'la orden',
      })
      expect(withoutHandoff({ ...query, nuevo_pendiente: '1' })).toEqual({
        return_to: '/taller/orders/RO-1',
        return_label: 'la orden',
        list: 'all',
      })
    })

    it('goes back to Taller by link and to a shell page by route', () => {
      expect(
        returnFrom({
          return_to: '/taller/orders/RO-1',
          return_label: 'la orden',
        }),
      ).toEqual({
        href: '/taller/orders/RO-1',
        label: 'la orden',
      })
      expect(
        returnFrom({
          return_to: '/crm/ventas/deal/D-1',
          return_label: 'el trato',
        }),
      ).toEqual({
        route: '/ventas/deal/D-1',
        label: 'el trato',
      })
      expect(returnFrom({ return_to: 'https://evil.test/' })).toBeNull()
      expect(returnFrom({ return: '/taller/orders/RO-1' })).toBeNull()
    })
  })
})

// Proyectos (Shell SPEC §7 DE7): a project is a named group of pendientes
// with dates; the shell lists them, and one project reads as a lista, a
// tablero and a cronograma from the same Pendientes rows.
describe('proyectos', () => {
  beforeAll(() => useStubs('proyectos'))

  const TODAY = '2026-11-05'

  const row = (name, values = {}) => ({
    doctype: 'ToDo',
    name,
    description: `Tarea ${name}`,
    status: 'Open',
    state: 'open',
    modified: 'v1',
    mine: true,
    ...values,
  })

  describe('Proyectos module', () => {
    it('is hosted after Pendientes and recovers into itself', () => {
      const keys = hostedModules.map((m) => m.key)
      expect(keys.indexOf('proyectos')).toBe(keys.indexOf('pendientes') + 1)
      expect(hostedModules.find((m) => m.key === 'proyectos')?.to).toBe(
        '/proyectos',
      )
      expect(moduleKeyFor({ path: '/proyectos/PROJ-0001', meta: {} })).toBe(
        'proyectos',
      )
      expect(recoveryModule('/proyectos/PROJ-0001')).toBe('proyectos')
      expect(proyectoRoute('PROJ-0001', { list: 'all' })).toEqual({
        name: 'Proyecto',
        params: { name: 'PROJ-0001' },
        query: { list: 'all' },
      })
    })
    it('keeps unknown scopes and views on the defaults', () => {
      expect(normalizeScope('hold')).toBe('hold')
      expect(normalizeScope('x')).toBe('open')
      expect(normalizeView('gantt')).toBe('gantt')
      expect(normalizeView(undefined)).toBe('list')
      expect(scopeLabel('done')).toBe('Finished')
      expect(statusLabel('On hold')).toBe('On hold')
    })
  })

  describe('a project row', () => {
    it('says how its pendientes stand and what needs the eye', () => {
      expect(progressText({ total: 0 })).toBe('No pendientes yet')
      expect(progressText({ total: 8, done: 3 })).toBe('3 of 8 done')
      expect(percentOf({ total: 8, done: 3 })).toBe(38)
      expect(percentOf({ total: 0, percent_complete: 40 })).toBe(40)
      // Only the overdue figure is red, never the progress or the line.
      expect(
        dueParts({ status: 'Open', total: 8, done: 3, overdue: 2 }),
      ).toEqual([
        { text: '3 of 8 done', late: false },
        { text: '2 overdue', late: true },
      ])
      expect(
        dueParts({ status: 'Open', total: 2, done: 0, next_due: '2026-11-20' }),
      ).toEqual([
        { text: '0 of 2 done', late: false },
        { text: expect.stringMatching(/^Next: /), late: false },
      ])
      expect(
        dueParts({ status: 'Open', total: 1, done: 0, late: true }),
      ).toEqual([
        { text: '0 of 1 done', late: false },
        { text: 'Past its end date', late: true },
      ])
      expect(dueParts({ status: 'Completed', total: 3, done: 3 })).toEqual([
        { text: 'Finished', late: false },
      ])
      expect(
        dueParts({ status: 'Completed', late: true }).some((p) => p.late),
      ).toBe(false)
      expect(metaOf({ total: 4, done: 1 })).toBe('25 %')
      expect(spanText({})).toBe('')
      expect(
        spanText({ expected_start_date: '2026-11-01', expected_end_date: '' }),
      ).toMatch(/^From /)
    })
    it('groups rows into the list sections, empty ones left out', () => {
      const sections = sectionsOf(
        [
          row('a', { date: '2026-11-01' }),
          row('b', { date: TODAY }),
          row('c'),
          row('d', { status: 'Closed', date: '2026-11-01' }),
          row('e', { cancelled: true }),
        ],
        TODAY,
      )
      expect(sections.map((s) => s.key)).toEqual([
        'overdue',
        'today',
        'undated',
        'done',
      ])
      expect(sections.at(-1).rows.map((r) => r.name)).toEqual(['d', 'e'])
      expect(SECTIONS).toContain('upcoming')
    })
  })

  describe('cronograma', () => {
    it('spans at least two weeks from the earliest day and places a bar per dated row', () => {
      const model = ganttModel(
        [
          row('a', { start: '2026-11-03', date: '2026-11-06' }),
          row('b', { date: '2026-11-01' }),
          row('c'),
          row('d', { status: 'Closed', date: '2026-11-02' }),
        ],
        {
          project_name: 'Mes patrio',
          expected_start_date: '2026-11-01',
          expected_end_date: '2026-11-04',
        },
        TODAY,
        { dayWidth: 10 },
      )
      expect(model.from).toBe('2026-11-01')
      expect(model.to).toBe('2026-11-14')
      expect(model.days).toHaveLength(14)
      expect(model.width).toBe(140)
      expect(model.months).toEqual([
        { key: '2026-11', label: expect.any(String), days: 14 },
      ])
      expect(model.todayOffset).toBe(40)
      expect(model.project).toEqual({ left: 0, width: 40 })
      const bars = Object.fromEntries(model.bars.map((bar) => [bar.key, bar]))
      expect(bars['ToDo:a']).toMatchObject({
        left: 20,
        width: 40,
        tone: 'open',
      })
      expect(bars['ToDo:b']).toMatchObject({ left: 0, width: 10, tone: 'late' })
      expect(bars['ToDo:d']).toMatchObject({
        left: 10,
        width: 10,
        tone: 'done',
      })
      expect(model.undated.map((r) => r.name)).toEqual(['c'])
      expect(model.days[0].label).toBe('1')
      expect(model.days.filter((d) => d.weekend)).toHaveLength(4)
    })
    it('swaps a start after the due day and has nothing to draw without dates', () => {
      const swapped = ganttModel(
        [row('a', { start: '2026-11-09', date: '2026-11-07' })],
        null,
        '',
      )
      expect(swapped.bars[0]).toMatchObject({ left: 0, width: 3 * 28 })
      expect(swapped.todayOffset).toBeNull()
      const empty = ganttModel([row('x')], null, '')
      expect(empty.days).toEqual([])
      expect(empty.undated).toHaveLength(1)
    })
  })

  describe('a closed project', () => {
    it('is finished or cancelled, and says so instead of waiting for pendientes', () => {
      expect(isClosed({ status: 'Completed' })).toBe(true)
      expect(isClosed({ status: 'Cancelled' })).toBe(true)
      expect(isClosed({ status: 'On hold' })).toBe(false)
      expect(progressText({ status: 'Completed', total: 0 })).toBe(
        'No pendientes',
      )
      expect(progressText({ status: 'Open', total: 0 })).toBe(
        'No pendientes yet',
      )
    })
  })

  describe('where the cronograma opens', () => {
    it('opens two days before today, or at the first open bar when today is outside the window', () => {
      const planned = ganttModel(
        [row('a', { start: '2026-11-03', date: '2026-11-06' })],
        { expected_start_date: '2026-09-10', expected_end_date: '2026-10-05' },
        TODAY,
        { dayWidth: 10 },
      )
      expect(planned.todayOffset).toBeGreaterThan(0)
      expect(ganttScroll(planned, 10)).toBe(planned.todayOffset - 20)
      const past = ganttModel(
        [
          row('d', { status: 'Closed', date: '2026-11-02' }),
          row('a', { start: '2026-11-08', date: '2026-11-10' }),
        ],
        null,
        '',
        { dayWidth: 10 },
      )
      expect(past.todayOffset).toBeNull()
      expect(ganttScroll(past, 10)).toBe(40)
      expect(ganttScroll({ todayOffset: 5, bars: [] }, 10)).toBe(0)
    })
  })

  describe('Cronograma component', () => {
    let app, root
    afterEach(() => {
      app?.unmount()
      root?.remove()
    })
    function mount(props) {
      root = document.createElement('div')
      document.body.appendChild(root)
      app = createApp({ render: () => h(Cronograma, props) })
      app.config.globalProperties.__ = globalThis.__
      app.component('RouterLink', {
        props: ['to'],
        setup:
          (p, { slots }) =>
          () =>
            h('a', { href: JSON.stringify(p.to) }, slots.default?.()),
      })
      app.mount(root)
    }
    it('draws one bar per dated row, names the undated ones and links each row to its pendiente', () => {
      mount({
        rows: [
          row('a', { start: '2026-11-03', date: '2026-11-06' }),
          row('b', { date: '2026-11-01' }),
          row('c'),
        ],
        project: { project_name: 'Mes patrio' },
        today: TODAY,
        query: { return_to: '/crm/proyectos/PROJ-1' },
      })
      expect(root.querySelectorAll('[data-cronograma-bar]')).toHaveLength(2)
      expect(root.querySelector('[data-cronograma-bar="late"]')).not.toBeNull()
      expect(
        root.querySelector('[data-cronograma-undated]').textContent,
      ).toContain('1 without a date')
      const link = root.querySelector('[data-cronograma-row="ToDo:a"]')
      expect(link.textContent).toContain('Tarea a')
      expect(link.getAttribute('href')).toContain(
        '"return_to":"/crm/proyectos/PROJ-1"',
      )
    })
    it('opens with today two days in from the name column', async () => {
      const rows = [row('a', { start: '2026-11-03', date: '2026-11-06' })]
      const project = {
        project_name: 'Mes patrio',
        expected_start_date: '2026-09-10',
        expected_end_date: '2026-10-05',
      }
      mount({ rows, project, today: TODAY, dayWidth: 10 })
      await nextTick()
      const model = ganttModel(rows, project, TODAY, { dayWidth: 10 })
      expect(root.querySelector('[data-cronograma]').scrollLeft).toBe(
        model.todayOffset - 20,
      )
    })
  })

  describe('errors', () => {
    it('names the project in a version conflict', () => {
      const error = new Error('x')
      error.exc_type = 'TimestampMismatchError'
      expect(proyectoError(error).title).toBe('This project changed')
    })
  })
})

describe('repairOrders', () => {
  beforeAll(() => useStubs('repairOrders'))

  const context = (orders = []) => ({ orders, can_create: true })

  const deferred = () => {
    let resolve
    const promise = new Promise((yes) => {
      resolve = yes
    })
    return { promise, resolve }
  }

  const scopes = []

  const settle = async () => {
    for (let i = 0; i < 12; i++) {
      await Promise.resolve()
      await nextTick()
    }
  }

  beforeEach(() => {
    call.mockReset()
    vi.useFakeTimers({ toFake: ['Date'] })
  })

  afterEach(() => {
    scopes.splice(0).forEach((scope) => scope.stop())
    vi.useRealTimers()
  })

  async function setup(behavior) {
    call.mockImplementation(behavior || (async () => context()))
    const deal = ref('DEAL-1'),
      scope = effectScope()
    scopes.push(scope)
    const api = scope.run(() => useRepairOrders(() => deal.value))
    await settle()
    return { ...api, deal }
  }

  const reads = () =>
    call.mock.calls.filter(([method]) =>
      method.endsWith('get_deal_repair_context'),
    ).length

  describe('deal repair order list (API boundary doubles)', () => {
    it('keeps failed reads distinct from an empty list and recovers', async () => {
      const api = await setup(
        vi
          .fn()
          .mockRejectedValueOnce(new Error('offline'))
          .mockResolvedValueOnce(context()),
      )
      expect(api.state.value.context).toBeNull()
      expect(api.state.value.loadError).toBe('offline')
      await api.refresh()
      expect(api.state.value.context.orders).toEqual([])
      expect(api.state.value.loadError).toBe('')
    })
    it('clears the previous Deal immediately and ignores its late read', async () => {
      const oldRead = deferred(),
        newRead = deferred()
      const api = await setup(async () => context([{ name: 'RO-A' }]))
      call.mockImplementation((method, { deal_name }) =>
        deal_name === 'DEAL-1' ? oldRead.promise : newRead.promise,
      )
      const refresh = api.refresh()
      api.deal.value = 'DEAL-2'
      await nextTick()
      expect(api.state.value.context).toBeNull()
      expect(api.state.value.loading).toBe(true)
      oldRead.resolve(context([{ name: 'RO-A-LATE' }]))
      await refresh
      expect(api.state.value.context).toBeNull()
      newRead.resolve(context([{ name: 'RO-B' }]))
      await settle()
      expect(api.state.value.context.orders[0].name).toBe('RO-B')
    })
    it('never calls a CRM-side create endpoint', async () => {
      await setup()
      expect(call.mock.calls.map(([method]) => method)).toEqual([
        'taller.repair.repair_orders.get_deal_repair_context',
      ])
    })
  })

  describe('reload when the operator returns from taller Intake', () => {
    it('reloads the list on focus, visible tab and bfcache restore, one read per return', async () => {
      const api = await setup()
      expect(reads()).toBe(1)
      vi.setSystemTime(Date.now() + 5000)
      window.dispatchEvent(new Event('focus'))
      document.dispatchEvent(new Event('visibilitychange'))
      await settle()
      expect(reads()).toBe(2)
      vi.setSystemTime(Date.now() + 5000)
      const restored = new Event('pageshow')
      restored.persisted = true
      window.dispatchEvent(restored)
      await settle()
      expect(reads()).toBe(3)
      vi.setSystemTime(Date.now() + 5000)
      window.dispatchEvent(new Event('pageshow'))
      await settle()
      expect(reads()).toBe(3)
      expect(api.state.value.context.orders).toEqual([])
    })
    it('keeps the loaded list on screen while it reloads', async () => {
      const later = deferred()
      const api = await setup(async () => context([{ name: 'RO-A' }]))
      call.mockImplementation(() => later.promise)
      vi.setSystemTime(Date.now() + 5000)
      window.dispatchEvent(new Event('focus'))
      await nextTick()
      expect(api.state.value.context.orders[0].name).toBe('RO-A')
      later.resolve(context([{ name: 'RO-A' }, { name: 'RO-NEW' }]))
      await settle()
      expect(api.state.value.context.orders.map((ro) => ro.name)).toEqual([
        'RO-A',
        'RO-NEW',
      ])
    })
    it('ignores returns while hidden and stops listening once disposed', async () => {
      await setup()
      const hidden = vi
        .spyOn(document, 'visibilityState', 'get')
        .mockReturnValue('hidden')
      vi.setSystemTime(Date.now() + 5000)
      document.dispatchEvent(new Event('visibilitychange'))
      await settle()
      expect(reads()).toBe(1)
      hidden.mockRestore()
      scopes.splice(0).forEach((scope) => scope.stop())
      vi.setSystemTime(Date.now() + 5000)
      window.dispatchEvent(new Event('focus'))
      await settle()
      expect(reads()).toBe(1)
    })
  })

  describe('taller Intake handoff URL', () => {
    const parse = (href) => new URL(href, 'https://crm.invalid')
    it('targets taller Intake with the Deal and the current CRM path, both encoded', () => {
      const href = tallerIntakeHref(
        'DEAL 1/ñ&x=1',
        '/deals/DEAL%201%2F%C3%B1%26x%3D1?returnTo=%2Fdeals%3Fowner%3Dme#repair',
      )
      const url = parse(href)
      expect(url.pathname).toBe('/taller/intake')
      // The shell's return protocol: `return_to`, never the legacy `return`.
      expect([...url.searchParams.keys()]).toEqual(['deal', 'return_to'])
      expect(url.searchParams.get('deal')).toBe('DEAL 1/ñ&x=1')
      expect(url.searchParams.get('return_to')).toBe(
        '/crm/deals/DEAL%201%2F%C3%B1%26x%3D1?returnTo=%2Fdeals%3Fowner%3Dme#repair',
      )
    })
    it('keeps the return inside /crm/ and falls back to the Deal page otherwise', () => {
      const back = (path) =>
        parse(tallerIntakeHref('DEAL-1', path)).searchParams.get('return_to')
      expect(back('/crm/deal/DEAL-1')).toBe('/crm/deal/DEAL-1')
      expect(back('/inbox?owner=me')).toMatch(/^\/crm\/inbox\?/)
      for (const invalid of [
        'https://evil.test/crm/deals/DEAL-1',
        '//evil.test',
        '/deals/OTHER',
        '/taller/orders',
        '/deals/DEAL-1\\evil',
        null,
      ]) {
        expect(back(invalid)).toBe('/crm/deals/DEAL-1')
        expect(back(invalid).startsWith('/crm/')).toBe(true)
      }
    })
    it('refuses to build a handoff without a Deal', () => {
      expect(tallerIntakeHref('', '/deals/X')).toBeNull()
      expect(tallerIntakeHref(null, '/deals/X')).toBeNull()
    })
  })

  describe('repair display and return context', () => {
    it('places an order on its way through the shop, waits inside the work', () => {
      expect(repairPath('Recibido')).toMatchObject({ at: 0, waiting: false })
      expect(repairPath('Esperando Pieza')).toMatchObject({
        at: 1,
        waiting: true,
      })
      expect(repairPath('Entregado').at).toBe(3)
      // cancelled, or a shop's own word: no way to draw
      expect(repairPath('Cancelado')).toBeNull()
      expect(repairPath('Por Revisar')).toBeNull()
    })
    it('reads Taller’s notes as words, line by line', () => {
      expect(repairText('Pruebas por USB:<br>• carga: 87%<br/>')).toBe(
        'Pruebas por USB:\n• carga: 87%',
      )
      expect(repairText('<p>Pantalla &amp; marco</p>')).toBe('Pantalla & marco')
      expect(repairText('5 < 6 y 7 > 2')).toBe('5 < 6 y 7 > 2')
      expect(repairText(null)).toBe('')
    })
    it('preserves zero and unknown currency without an invented money unit', () => {
      expect(repairMoney(0, 'USD')).toMatch(/USD.*0[.,]00/)
      expect(repairMoney(0, null)).toBe('0')
      expect(repairMoney(null, 'USD')).toBe('—')
      expect(repairMoney('bad', 'USD')).toBe('—')
    })
    it('retains the Deal360 route and binds the legacy Inbox selection without conflicting conversation context', () => {
      expect(
        repairReturnPath(
          'DEAL-1',
          '/deal/DEAL-1?returnTo=%2Fdeals%3Fowner%3Dme#repair',
        ),
      ).toBe('/crm/deal/DEAL-1?returnTo=%2Fdeals%3Fowner%3Dme#repair')
      const inbox = new URL(
        repairReturnPath(
          'DEAL-1',
          '/inbox?deal=OLD&deal=OTHER&doctype=CRM+Lead&workspace=conversations&conversation=CONV-OLD&owner=me#repair',
        ),
        'https://crm.invalid',
      )
      expect(inbox.pathname).toBe('/crm/inbox')
      expect(inbox.searchParams.getAll('deal')).toEqual(['DEAL-1'])
      expect(inbox.searchParams.getAll('doctype')).toEqual(['CRM Deal'])
      expect(inbox.searchParams.getAll('workspace')).toEqual(['activity'])
      expect(inbox.searchParams.has('conversation')).toBe(false)
      expect(inbox.searchParams.get('owner')).toBe('me')
      expect(inbox.hash).toBe('#repair')
      expect(repairReturnPath('DEAL-1', '/inbox?' + 'x'.repeat(2040))).toBe(
        '/crm/deals/DEAL-1',
      )
    })
    it('carries the bound Deal query and tab, rejecting other deals and external paths', () => {
      const path = '/deals/DEAL-1?returnTo=%2Fdeals%3Fowner%3Dme#activity'
      const href = new URL(
        repairOrderHref('RO/1', 'DEAL-1', path),
        'https://crm.invalid',
      )
      expect(href.pathname).toBe('/taller/orders/RO%2F1')
      expect(href.searchParams.get('crm_return_to')).toBe('/crm' + path)
      for (const invalid of [
        'https://evil.test',
        '//evil.test',
        '/deals/OTHER',
        '/crm/deals/OTHER',
        '/deals/DEAL-1\\evil',
        '/deals/DEAL-1\n',
      ])
        expect(repairReturnPath('DEAL-1', invalid)).toBe('/crm/deals/DEAL-1')
    })
  })

  describe('tallerOrderHref', () => {
    const at = (pathname, search = '') => ({ pathname, search })
    it('opens the Taller record with the way back to this CRM page', () => {
      expect(
        tallerOrderHref(
          'RO 1',
          'Ana López',
          at('/crm/contactos/C-1', '?tab=repairs'),
        ),
      ).toBe(
        '/taller/orders/RO%201?return_to=%2Fcrm%2Fcontactos%2FC-1%3Ftab%3Drepairs&return_label=Ana+L%C3%B3pez',
      )
    })
    it('caps the label and omits an empty one', () => {
      const href = tallerOrderHref('RO-1', 'x'.repeat(60), at('/crm/inbox'))
      expect(
        new URL(href, 'https://x.invalid').searchParams.get('return_label'),
      ).toHaveLength(40)
      expect(tallerOrderHref('RO-1', '', at('/crm/inbox'))).toBe(
        '/taller/orders/RO-1?return_to=%2Fcrm%2Finbox',
      )
    })
    it('never forwards a location outside the CRM', () => {
      expect(tallerOrderHref('RO-1', 'A', at('/desk/contact/C-1'))).toBe(
        '/taller/orders/RO-1',
      )
      expect(tallerOrderHref('RO-1', 'A', at('/crm/a\\b'))).toBe(
        '/taller/orders/RO-1',
      )
    })
  })
})

/* eslint-disable vue/one-component-per-file -- Test-local UI boundary doubles. */
describe('repairOrdersSection', () => {
  beforeAll(() => useStubs('repairOrdersSection'))

  const context = (extra = {}) => ({ orders: [], can_create: true, ...extra })

  let app, root

  const settle = async () => {
    for (let i = 0; i < 16; i++) {
      await Promise.resolve()
      await nextTick()
    }
  }

  const button = (label) =>
    [...root.querySelectorAll('button')].find(
      (node) => node.textContent.trim() === label,
    )

  const intakeLink = () =>
    [...root.querySelectorAll('a')].find(
      (node) => node.textContent.trim() === 'Nueva reparación',
    )

  async function mount(values = { docname: 'DEAL-1' }) {
    const props = reactive(values)
    root = document.createElement('div')
    document.body.append(root)
    app = createApp({ setup: () => () => h(RepairOrdersSection, props) })
    app.config.globalProperties.__ = globalThis.__
    app.mount(root)
    await settle()
    return props
  }

  beforeEach(() => {
    api.call.mockReset()
    api.hasTaller.value = true
    api.requestTallerPhotos.mockReset()
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
    app = null
  })

  describe('CRM repair panel (real component, API doubles)', () => {
    it('renders loading/error/retry distinctly and never shows a failed read as empty', async () => {
      let resolve
      api.call.mockImplementationOnce(
        () =>
          new Promise((yes) => {
            resolve = yes
          }),
      )
      await mount()
      expect(root.textContent).toContain('Cargando reparaciones')
      expect(root.textContent).not.toContain(
        'aún no tiene órdenes de reparación',
      )
      resolve(context())
      await settle()
      expect(root.textContent).toContain('aún no tiene órdenes de reparación')
      app.unmount()
      app = null
      root.remove()
      api.call
        .mockRejectedValueOnce(new Error('offline'))
        .mockResolvedValueOnce(context())
      await mount()
      expect(root.textContent).toContain('No se pudieron cargar')
      expect(root.textContent).not.toContain(
        'aún no tiene órdenes de reparación',
      )
      const callsBeforeRetry = api.call.mock.calls.length
      button('Reintentar consulta').click()
      await settle()
      expect(api.call).toHaveBeenCalledTimes(callsBeforeRetry + 1)
      expect(api.call).toHaveBeenLastCalledWith(
        'taller.repair.repair_orders.get_deal_repair_context',
        { deal_name: 'DEAL-1' },
      )
      expect(root.textContent).toContain('aún no tiene órdenes de reparación')
    })

    it('hands «Nueva reparación» to taller Intake in the same tab with a CRM return', async () => {
      api.call.mockResolvedValue(context())
      await mount()
      const link = intakeLink()
      expect(link).toBeTruthy()
      expect(link.getAttribute('target')).toBeNull()
      const url = new URL(link.href)
      expect(url.pathname).toBe('/taller/intake')
      expect(url.searchParams.get('deal')).toBe('DEAL-1')
      expect(url.searchParams.get('return_to')).toBe(
        '/crm/deals/DEAL-1?returnTo=%2Fdeals%3Fowner%3Dme#activity',
      )
      expect(root.querySelector('input, select, textarea, fieldset')).toBeNull()
      expect(button('Add Repair Order')).toBeUndefined()
    })

    it('shows no intake handoff without taller', async () => {
      api.hasTaller.value = false
      api.call.mockResolvedValue(context())
      await mount()
      expect(intakeLink()).toBeUndefined()
      api.hasTaller.value = true
      await settle()
      expect(intakeLink()).toBeTruthy()
    })

    it('gates the handoff and printing on taller capabilities and keeps a same-window order link', async () => {
      api.call.mockResolvedValue(
        context({
          can_create: false,
          create_blocked_reason: 'Solo lectura',
          orders: [
            {
              name: 'RO-1',
              status: 'Por Revisar',
              quote_amount: 0,
              currency: 'USD',
              capabilities: { can_read: true, can_print: false },
            },
          ],
        }),
      )
      await mount()
      expect(root.textContent).toContain('Solo lectura')
      expect(root.textContent).toMatch(/USD.*0[.,]00/)
      expect(intakeLink()).toBeUndefined()
      expect(root.querySelector('[title="Print Ticket"]')).toBeNull()
      const link = root.querySelector('a[href^="/taller/orders/"]')
      expect(link.getAttribute('target')).toBeNull()
      expect(new URL(link.href).searchParams.get('crm_return_to')).toBe(
        '/crm/deals/DEAL-1?returnTo=%2Fdeals%3Fowner%3Dme#activity',
      )
    })

    it('shows the Repair Order received in taller once the operator returns', async () => {
      api.call.mockResolvedValueOnce(context())
      await mount()
      expect(root.textContent).toContain('aún no tiene órdenes de reparación')
      api.call.mockResolvedValueOnce(
        context({
          orders: [{ name: 'RO-NEW', status: 'Por Revisar', capabilities: {} }],
        }),
      )
      const restored = new Event('pageshow')
      restored.persisted = true
      window.dispatchEvent(restored)
      await settle()
      expect(root.textContent).toContain('RO-NEW')
      expect(api.call).toHaveBeenCalledTimes(2)
    })

    it('does not render the previous Deal while its replacement is loading', async () => {
      let resolve
      api.call.mockResolvedValueOnce(
        context({
          orders: [
            { name: 'RO-PRIVATE-A', status: 'Por Revisar', capabilities: {} },
          ],
        }),
      )
      const props = await mount()
      expect(root.textContent).toContain('RO-PRIVATE-A')
      api.call.mockImplementationOnce(
        () =>
          new Promise((yes) => {
            resolve = yes
          }),
      )
      props.docname = 'DEAL-2'
      await settle()
      expect(root.textContent).not.toContain('RO-PRIVATE-A')
      expect(root.textContent).toContain('Cargando reparaciones')
      resolve(context())
      await settle()
      expect(root.textContent).toContain('aún no tiene órdenes de reparación')
    })

    it('leads each order with what the seller tells the customer', async () => {
      api.call.mockResolvedValue(
        context({
          orders: [
            {
              name: 'RO-READY',
              device_model: 'iPhone 13',
              repair_to_be_done: 'Cambio de pantalla',
              status: 'Listo para Entregar',
              estimate_decision: 'Aprobado',
              quote_amount: 1800,
              advance_amount: 500,
              balance_due: 1300,
              currency: 'MXN',
              falla_reportada: 'Pantalla estrellada',
              diagnosis_summary: 'Display roto, touch sin respuesta',
              photo_count: 0,
              photos: [],
              capabilities: {},
            },
          ],
        }),
      )
      await mount()
      const card = root.querySelector('[data-order="RO-READY"]')
      expect(card.textContent).toContain('iPhone 13')
      expect(card.textContent).toContain('Cambio de pantalla')
      expect(card.querySelector('[data-next-step]').textContent).toMatch(
        /avisa al cliente y cobra .*1,300/,
      )
      expect(card.textContent).toContain('Aprobada')
      expect(card.textContent).toContain('Display roto, touch sin respuesta')
      expect(card.textContent).toContain('El técnico las sube en Taller')
      // reception and billing detail stay folded until asked for
      expect(card.textContent).not.toContain('Mano de obra')
      button('Más detalles').click()
      await settle()
      expect(card.textContent).toContain('Mano de obra')
    })

    it('puts open orders first and folds a delivered one while another is open', async () => {
      api.call.mockResolvedValue(
        context({
          orders: [
            {
              name: 'RO-OLD',
              status: 'Entregado',
              falla_reportada: 'Batería',
              capabilities: {},
            },
            {
              name: 'RO-OPEN',
              status: 'En Reparación',
              falla_reportada: 'No carga',
              pending_action: 'Probar centro de carga',
              capabilities: {},
            },
          ],
        }),
      )
      await mount()
      const cards = [...root.querySelectorAll('[data-order]')]
      expect(cards.map((c) => c.dataset.order)).toEqual(['RO-OPEN', 'RO-OLD'])
      expect(cards[0].textContent).toContain('Probar centro de carga')
      expect(cards[1].textContent).not.toContain('Batería')
      button('Ver orden').click()
      await settle()
      expect(cards[1].textContent).toContain('Batería')
    })

    it('sends an order’s photos to the open chat only beside the conversation', async () => {
      const order = {
        name: 'RO-PH',
        status: 'En Diagnóstico',
        photo_count: 12,
        photos: [
          { name: 'PH-1', image: '/private/files/a.jpg', thumbnail_url: '' },
        ],
        capabilities: {},
      }
      api.call.mockResolvedValue(context({ orders: [order] }))
      await mount()
      expect(root.textContent).toContain('Fotos del taller')
      expect(button('Enviar al chat')).toBeUndefined()
      app.unmount()
      root.remove()
      await mount({ docname: 'DEAL-1', chat: true })
      expect(root.querySelector('[data-photos]').textContent).toContain('+11')
      button('Enviar al chat').click()
      expect(api.requestTallerPhotos).toHaveBeenCalledWith({
        deal: 'DEAL-1',
        order: 'RO-PH',
      })
    })
  })
})

// «Mejorar el texto» in a composer: shown only with a draft and Marketing AI on,
// it asks the server for the rewrite and puts the answer in the draft, with
// «Deshacer». A draft changed while the server answers keeps the person's words.
describe('rewriteMenu', () => {
  beforeAll(() => useStubs('rewriteMenu'))

  const cleanups = []

  beforeEach(() => {
    context.call.mockReset()
    context.success.mockReset()
    context.error.mockReset()
    context.features.data = { enable_ai: true }
  })

  afterEach(() => cleanups.splice(0).forEach((cleanup) => cleanup()))

  async function flush() {
    for (let i = 0; i < 8; i++) {
      await Promise.resolve()
      await nextTick()
    }
  }

  function mount(values) {
    const props = reactive({
      referenceDoctype: 'CRM Deal',
      referenceName: 'CRM-DEAL-0001',
      text: '',
      ...values,
    })
    const updates = ref([])
    const el = document.createElement('div')
    document.body.append(el)
    const app = createApp({
      render: () =>
        h(RewriteMenu, {
          ...props,
          onUpdate: (text) => {
            updates.value.push(text)
            props.text = text
          },
        }),
    })
    app.config.globalProperties.__ = globalThis.__
    app.mount(el)
    cleanups.push(() => {
      app.unmount()
      el.remove()
    })
    return { el, props, updates }
  }

  const pick = async (el, label) => {
    el.querySelector(`[data-option="${label}"]`).click()
    await flush()
  }

  describe('RewriteMenu', () => {
    it('shows only while there is a draft and Marketing AI is on', async () => {
      const { el, props } = mount({ text: '   ' })
      expect(el.querySelector('[data-testid="rewrite-menu"]')).toBeNull()
      props.text = 'ya esta tu equipo'
      await nextTick()
      expect(el.querySelector('[data-testid="rewrite-menu"]')).not.toBeNull()
      expect(
        [...el.querySelectorAll('[data-option]')].map((b) => b.textContent),
      ).toEqual([
        'Que se entienda mejor',
        'Corregir ortografía',
        'Más corto',
        'Más amable',
        'Más formal',
      ])
      context.features.data = { enable_ai: false }
      props.text = 'otra cosa'
      await nextTick()
      expect(el.querySelector('[data-testid="rewrite-menu"]')).toBeNull()
    })

    it('puts the rewritten text in the draft and «Deshacer» brings the old one back', async () => {
      context.call.mockResolvedValue({
        text: 'Buenas tardes, su equipo ya está listo.',
      })
      const { el, updates } = mount({ text: 'ya esta tu equipo' })
      await pick(el, 'Más formal')
      expect(context.call).toHaveBeenCalledWith(
        'doco_marketing.api.inbox.rewrite_reply',
        {
          reference_doctype: 'CRM Deal',
          reference_name: 'CRM-DEAL-0001',
          text: 'ya esta tu equipo',
          action: 'formal',
        },
      )
      expect(updates.value).toEqual(['Buenas tardes, su equipo ya está listo.'])
      const [, options] = context.success.mock.calls[0]
      expect(options.action.label).toBe('Deshacer')
      options.action.onClick()
      expect(updates.value.at(-1)).toBe('ya esta tu equipo')
    })

    it('keeps the person’s words when they typed while the server answered', async () => {
      let answer
      context.call.mockReturnValue(new Promise((resolve) => (answer = resolve)))
      const { el, props, updates } = mount({ text: 'hola' })
      el.querySelector('[data-option="Más corto"]').click()
      props.text = 'hola, ¿cómo estás?'
      answer({ text: 'Hola.' })
      await flush()
      expect(updates.value).toEqual([])
      expect(context.success).not.toHaveBeenCalled()
    })

    it('says why when the server refuses, and leaves the draft alone', async () => {
      context.call.mockRejectedValue({
        messages: [
          'La IA no pudo reescribirla sin cambiar un dato. Tu texto sigue igual.',
        ],
      })
      const { el, updates } = mount({ text: 'llega en 3 días' })
      await pick(el, 'Más amable')
      expect(updates.value).toEqual([])
      expect(context.error).toHaveBeenCalledWith(
        'La IA no pudo reescribirla sin cambiar un dato. Tu texto sigue igual.',
      )
    })
  })
})

// Duplicate-merge toast summary. Pure formatting — mirrors the backend artifact
// keys returned by services/merge.py :: merge_conversation.
describe('mergeSummary', () => {
  beforeAll(() => useStubs('mergeSummary'))

  describe('formatMovedCounts', () => {
    it('joins non-zero counts in artifact order with es-MX labels', () => {
      expect(
        formatMovedCounts({ 'WhatsApp Message': 3, Comment: 1, Tags: 2 }),
      ).toBe('3 mensajes de WhatsApp, 1 comentario, 2 etiquetas')
    })

    it('uses singular for a count of 1 and plural otherwise', () => {
      expect(formatMovedCounts({ 'FCRM Note': 1 })).toBe('1 nota')
      expect(formatMovedCounts({ 'FCRM Note': 4 })).toBe('4 notas')
      expect(formatMovedCounts({ ToDo: 1, 'Messenger Message': 2 })).toBe(
        '2 mensajes de Messenger, 1 tarea',
      )
    })

    it('drops zero counts and unknown keys', () => {
      expect(
        formatMovedCounts({ 'WhatsApp Message': 0, Comment: 2, Bogus: 9 }),
      ).toBe('2 comentarios')
    })

    it('returns empty string for an all-zero / empty / bad input', () => {
      expect(formatMovedCounts({ 'WhatsApp Message': 0, Tags: 0 })).toBe('')
      expect(formatMovedCounts({})).toBe('')
      expect(formatMovedCounts(null)).toBe('')
      expect(formatMovedCounts(undefined)).toBe('')
      expect(formatMovedCounts('nope')).toBe('')
    })
  })
})
