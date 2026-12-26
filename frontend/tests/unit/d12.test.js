import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import {
  autoApi,
  copiaTransicion,
  datosAviso,
  demostrativo,
  errorText,
  fechasInvalidas,
  fraseCondicion,
  fraseDestinatarios,
  fraseEvento,
  fraseRegla,
  frecuenciaLabel,
  FRECUENCIAS,
  hoyISO,
  insertarCampo,
  lineaRepeticion,
  listaY,
  ordenAcciones,
  pasoPendiente,
  PASOS_AVISO,
  resumenRepeticion,
  siguienteTexto,
} from '@/components/automatizaciones/automatizaciones'
import {
  applyTab,
  copyName,
  designerUrl,
  fieldSnippet,
  filterFields,
  filterGroups,
  findFormat,
  fitScale,
  formatChips,
  formatSubtitle,
  groupTitle,
  insertAt,
  kindIcon,
  kindText,
  lineCount,
  pinchZoom,
  previewDocument,
  stepZoom,
  tableSnippet,
  valueSnippet,
  ZOOMS,
  zoomText,
} from '@/components/impresion/impresion'
import { createApp, h, nextTick, reactive } from 'vue'
import { LONG_PRESS_MS, useSeleccion } from '@/components/masivo/useSeleccion'
import {
  barActions,
  confirmCopy,
  cuantos,
  doneText,
  exportUrl,
  printUrl,
  refusedRows,
  undoneText,
  valueText,
  visiblePeople,
} from '@/components/masivo/masivo'
import BulkBar from '@/components/masivo/BulkBar.vue'
import {
  explainPrompt,
  MAX_EXPLAIN_CODE,
  numberedLines,
  rowSubtitle,
  rowTitle,
  saveCopy,
  TABS,
  toggleCopy,
} from '@/components/scripts/scripts'
import Scripts from '@/pages/Scripts.vue'
import AutomationWorkspace from '@/pages/AutomationWorkspace.vue'
import { readWorkspace } from '@/utils/automationWorkspace'
import { useStubs } from './helpers/mockSwitch.js'

const calls = vi.hoisted(() => [])

vi.mock('frappe-ui', async () => {
  const base = await (
    await import('./helpers/frappeUi.js')
  ).frappeUi(['call', 'toast'])
  return (await import('./helpers/mockSwitch.js')).switchable(
    {
      'd12-automatizaciones': () => ({
        call: async (url, args) => {
          calls.push([url, args])
          return { ok: true }
        },
      }),
      'd12-correo': () => ({
        call: (method, params) => {
          calls2.push({ method, params })
          return mail.reply ? mail.reply(method, params) : Promise.resolve({})
        },
        toast: Object.fromEntries(
          ['success', 'error', 'loading', 'dismiss'].map((kind) => [
            kind,
            (text, data) => mail.toasts.push([kind, text, data]),
          ]),
        ),
      }),
      'd12-masivo': () => ({
        call: async (url, args) => {
          const method = url.split('.').pop()
          state.calls.push([method, args])
          const reply = state.replies[method]
          if (reply instanceof Error) throw reply
          return typeof reply === 'function' ? reply(args) : reply
        },
        toast: {
          success: (text, data) => state.toasts.push(['success', text, data]),
          error: (text, data) => state.toasts.push(['error', text, data]),
        },
      }),
      'd12-scripts': () => ({
        call: async (url, args) => {
          const method = url.split('.').pop()
          state2.calls.push([method, args])
          const reply = state2.replies[method]
          if (reply instanceof Error) throw reply
          return typeof reply === 'function' ? reply(args) : reply
        },
        toast: {
          success: (text) => state2.toasts.push(['success', text]),
          error: (text) => state2.toasts.push(['error', text]),
        },
      }),
      automationWorkspace: () => ({ call: (...args) => state3.call(...args) }),
      'd12-transiciones': () => ({
        call: (url, args) => {
          const method = url.split('.').pop()
          bar.calls.push([method, args])
          return bar.reply(method, args)
        },
        toast: {
          success: (text) => bar.toasts.push(['success', text]),
          error: (text, data) => {
            bar.toasts.push(['error', text])
            if (data?.action) bar.actions.push(data.action)
          },
        },
      }),
    },
    () => base,
  )
})

// The record's workflow bar: the server's answers per call, the toasts, their
// actions and where the router went.
const bar = vi.hoisted(() => ({
  calls: [],
  toasts: [],
  actions: [],
  pushed: [],
  reply: null,
}))

const calls2 = []
// Correo's sheets in the browser: the server's answers, the toasts, the route
const mail = vi.hoisted(() => ({
  reply: null,
  toasts: [],
  route: { params: {} },
}))

const state = vi.hoisted(() => ({ calls: [], replies: {}, toasts: [] }))

vi.mock('@/components/ui', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      'd12-correo': async () => {
        const { h } = await import('vue')
        const plain = (tag) => ({
          props: ['title', 'status', 'state'],
          setup: (props) => () => h(tag, props.title || props.status || ''),
        })
        return {
          AppBar: plain('header'),
          EmptyState: plain('div'),
          StatusChip: plain('span'),
          BottomSheet: {
            props: ['open', 'title', 'subtitle'],
            setup:
              (props, { slots }) =>
              () =>
                props.open
                  ? h('div', { role: 'dialog', 'data-sheet': props.title }, [
                      slots.header?.(),
                      slots.default?.(),
                      slots.actions?.(),
                    ])
                  : null,
          },
          ListRow: {
            props: [
              'title',
              'subtitle',
              'meta',
              'avatar',
              'icon',
              'selected',
              'subtitleLines',
              'strong',
              'to',
              'href',
            ],
            setup:
              (props, { attrs }) =>
              () =>
                h(
                  attrs.onClick ? 'button' : 'div',
                  { 'data-row': props.title, onClick: attrs.onClick },
                  props.title,
                ),
          },
        }
      },
      'd12-masivo': async () => {
        const { h } = await import('vue')
        return {
          BottomSheet: {
            props: ['open', 'title', 'subtitle'],
            setup:
              (props, { slots }) =>
              () =>
                props.open
                  ? h('div', { role: 'dialog' }, [
                      h('h2', props.title),
                      slots.default?.(),
                      slots.actions?.(),
                    ])
                  : null,
          },
          ListRow: {
            props: [
              'title',
              'subtitle',
              'meta',
              'avatar',
              'icon',
              'subtitleLines',
            ],
            setup:
              (props, { attrs }) =>
              () =>
                h(
                  attrs.onClick ? 'button' : 'div',
                  { 'data-row': props.title, onClick: attrs.onClick },
                  [props.title, props.subtitle ? ` · ${props.subtitle}` : ''],
                ),
          },
        }
      },
      'd12-scripts': async () => {
        const { h } = await import('vue')
        return {
          BottomSheet: {
            props: ['open', 'title', 'subtitle'],
            setup:
              (props, { slots }) =>
              () =>
                props.open
                  ? h('div', { role: 'dialog' }, [
                      h('h2', props.title),
                      h('p', props.subtitle),
                      slots.default?.(),
                      slots.actions?.(),
                    ])
                  : null,
          },
          EmptyState: {
            props: ['title', 'message', 'state'],
            setup: (props) => () =>
              h('div', { 'data-empty': props.state || 'empty' }, [
                props.title,
                props.message,
              ]),
          },
          ListRow: {
            props: [
              'title',
              'subtitle',
              'meta',
              'icon',
              'selected',
              'subtitleLines',
            ],
            setup:
              (props, { attrs }) =>
              () =>
                h(
                  attrs.onClick ? 'button' : 'div',
                  {
                    'data-row': props.title,
                    'data-testid': attrs['data-testid'],
                    onClick: attrs.onClick,
                  },
                  [props.title, props.subtitle ? ` · ${props.subtitle}` : ''],
                ),
          },
          Segmented: {
            props: ['modelValue', 'options', 'label'],
            emits: ['update:modelValue'],
            setup:
              (props, { emit }) =>
              () =>
                h(
                  'div',
                  { role: 'radiogroup' },
                  props.options.map((o) =>
                    h(
                      'button',
                      {
                        'data-tab': o.value,
                        onClick: () => emit('update:modelValue', o.value),
                      },
                      o.label,
                    ),
                  ),
                ),
          },
        }
      },
      // The page's guard is the kit's own EmptyState.
      automationWorkspace: async (importOriginal) => ({
        EmptyState: (await importOriginal()).EmptyState,
      }),
      'd12-transiciones': async () => {
        const { h } = await import('vue')
        return {
          BottomSheet: {
            props: ['open', 'title'],
            setup:
              (props, { slots }) =>
              () =>
                props.open
                  ? h('div', { role: 'dialog' }, [
                      h('h2', props.title),
                      slots.default?.(),
                      slots.actions?.(),
                    ])
                  : null,
          },
        }
      },
    },
    importOriginal,
  ),
)

const state2 = vi.hoisted(() => ({
  calls: [],
  replies: {},
  toasts: [],
  asked: [],
  query: {},
}))

vi.mock('vue-router', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      'd12-correo': async () => {
        const { h } = await import('vue')
        return {
          useRoute: () => mail.route,
          RouterLink: {
            props: ['to'],
            setup:
              (_p, { slots }) =>
              () =>
                h('a', slots.default?.()),
          },
        }
      },
      'd12-scripts': () => ({
        useRoute: () => ({ query: state2.query }),
        useRouter: () => ({ replace: ({ query }) => (state2.query = query) }),
        RouterLink: { render: () => null },
      }),
      automationWorkspace: () => ({
        useRoute: () => ({ query: state3.query, fullPath: '/automations' }),
        useRouter: () => ({ back: vi.fn(), replace: state3.replace }),
      }),
      'd12-transiciones': () => ({
        useRouter: () => ({ push: (to) => bar.pushed.push(to) }),
      }),
    },
    importOriginal,
  ),
)

vi.mock('@/components/assistant/useAssistant', async () => {
  const { computed } = await import('vue')
  return {
    assistantEnabled: computed(() => true),
    openAssistant: async (args) => {
      state2.asked.push(args)
      return true
    },
    useAssistantContext: () => () => {},
  }
})

const state3 = vi.hoisted(() => ({
  call: vi.fn(),
  replace: vi.fn(),
  query: {},
}))

// Automatizaciones nativas (Shell D12): the words and guards of the shell's
// faces for Frappe Notification, Assignment Rule, Auto Repeat and Workflow.
describe('d12-automatizaciones', () => {
  beforeAll(() => useStubs('d12-automatizaciones'))

  const NOW = new Date(2026, 9, 18, 12, 0, 0)

  describe('Repetir cada…', () => {
    it('offers Frappe’s seven frequencies in worker words', () => {
      expect(FRECUENCIAS.map((f) => f.value)).toEqual([
        'Daily',
        'Weekly',
        'Fortnightly',
        'Monthly',
        'Quarterly',
        'Half-yearly',
        'Yearly',
      ])
      expect(FRECUENCIAS.map((f) => f.label)).toEqual([
        'Cada día',
        'Cada semana',
        'Cada 15 días',
        'Cada mes',
        'Cada 3 meses',
        'Cada 6 meses',
        'Cada año',
      ])
      expect(frecuenciaLabel('Fortnightly')).toBe('Cada 15 días')
      expect(frecuenciaLabel('Hourly')).toBe('')
    })

    it('says the confirm sentence with es-MX dates, never ISO', () => {
      const text = resumenRepeticion({
        demostrativo: demostrativo('la factura'),
        frecuencia: 'Monthly',
        inicio: '2026-11-01',
        now: NOW,
      })
      expect(text).toBe(
        'Se creará una copia de esta factura cada mes desde el 1 nov, sin fin.',
      )
      expect(text).not.toMatch(/\d{4}-\d{2}-\d{2}/)
      expect(
        resumenRepeticion({
          demostrativo: demostrativo('el pedido'),
          frecuencia: 'Weekly',
          inicio: '2026-10-18',
          fin: '2027-03-01',
          now: NOW,
        }),
      ).toBe(
        'Se creará una copia de este pedido cada semana hoy, hasta el 1 mar 2027.',
      )
      expect(
        resumenRepeticion({ frecuencia: 'Nope', inicio: '2026-11-01' }),
      ).toBe('')
    })

    it('refuses dates the server would refuse', () => {
      expect(fechasInvalidas({ inicio: '', now: NOW })).toBe(
        'Elige cuándo empieza.',
      )
      expect(fechasInvalidas({ inicio: '2026-10-17', now: NOW })).toMatch(
        /antes de hoy/,
      )
      expect(fechasInvalidas({ inicio: '2026-10-18', now: NOW })).toBe('')
      expect(
        fechasInvalidas({ inicio: '2026-11-01', fin: '2026-11-01', now: NOW }),
      ).toMatch(/después/)
      expect(
        fechasInvalidas({ inicio: '2026-11-01', fin: '2026-12-01', now: NOW }),
      ).toBe('')
      expect(hoyISO(NOW)).toBe('2026-10-18')
    })

    it('words the next copy, and an overdue one, from the server row', () => {
      const row = {
        activo: true,
        frecuencia: 'Monthly',
        frecuencia_texto: 'Cada mes',
        siguiente: '2026-11-01',
        fin: null,
      }
      expect(lineaRepeticion(row, { now: NOW })).toBe(
        'Cada mes · la siguiente el 1 nov · sin fin',
      )
      expect(
        siguienteTexto({ ...row, siguiente: '2026-09-01' }, { now: NOW }),
      ).toBe('atrasada desde el 1 sep')
      expect(siguienteTexto({ activo: false, estado: 'Terminada' })).toBe(
        'Terminada',
      )
    })
  })

  describe('Nuevo aviso', () => {
    it('has the seven picker steps in order', () => {
      expect(PASOS_AVISO.map((p) => p.title)).toEqual([
        'Documento',
        'Cuándo',
        'Condición',
        'A quién',
        'Por dónde',
        'Mensaje',
        'Confirmar',
      ])
    })

    it('says when an aviso fires in words, like the server', () => {
      const a = 'una factura'
      expect(fraseEvento({ evento: 'New', articulo: a })).toBe(
        'Al crear una factura',
      )
      expect(fraseEvento({ evento: 'Submit', articulo: a })).toBe(
        'Al confirmar una factura',
      )
      expect(
        fraseEvento({
          evento: 'Days Before',
          campo: 'Fecha de vencimiento',
          dias: 3,
        }),
      ).toBe('3 días antes de la fecha de vencimiento')
      expect(
        fraseEvento({ evento: 'Days After', campo: 'Entrega', dias: 1 }),
      ).toBe('1 día después de la fecha «Entrega»')
      expect(
        fraseEvento({ evento: 'Days After', campo: 'Fecha', dias: 0 }),
      ).toBe('El mismo día de la fecha')
      expect(fraseEvento({ evento: 'Value Change', campo: 'Estado' })).toBe(
        'Cuando cambia estado',
      )
      expect(fraseEvento({ evento: 'Value Change', campo: 'RFC' })).toBe(
        'Cuando cambia RFC',
      )
    })

    it('words a condition with the option label, never the stored value', () => {
      const estado = {
        label: 'Estado',
        fieldtype: 'Select',
        options: [{ value: 'Overdue', label: 'Vencida' }],
      }
      expect(fraseCondicion(estado, 'Overdue')).toBe('Estado es Vencida')
      expect(
        fraseCondicion({ label: 'Público', fieldtype: 'Check' }, '1'),
      ).toBe('Público es sí')
      expect(fraseCondicion(estado, '')).toBe('')
    })

    it('says who receives it', () => {
      expect(listaY(['Ana', 'Beto', 'Carla'])).toBe('Ana, Beto y Carla')
      expect(
        fraseDestinatarios({
          roles: [{ role: 'Accounts Manager', label: 'Gerente de cuentas' }],
          dueno: true,
          campo: { fieldname: 'contact_email', label: 'Correo del contacto' },
        }),
      ).toBe('Gerente de cuentas, el dueño del documento y correo del contacto')
    })

    it('does not move on until each step has what the server needs', () => {
      expect(pasoPendiente('documento', {})).toBeTruthy()
      expect(pasoPendiente('cuando', { evento: 'Days Before' })).toBe(
        'Elige la fecha.',
      )
      expect(pasoPendiente('cuando', { evento: 'New' })).toBe('')
      expect(pasoPendiente('condicion', { condicion: null })).toBe('')
      expect(
        pasoPendiente('condicion', {
          condicion: { campo: { fieldname: 'status' }, valor: '' },
        }),
      ).toBeTruthy()
      expect(
        pasoPendiente('quien', { destinatarios: { roles: [] } }),
      ).toBeTruthy()
      expect(pasoPendiente('quien', { destinatarios: { dueno: true } })).toBe(
        '',
      )
      expect(pasoPendiente('mensaje', { asunto: '  ' })).toBe(
        'Escribe el título.',
      )
      expect(pasoPendiente('mensaje', { asunto: 'x'.repeat(141) })).toBeTruthy()
    })

    it('inserts a field as a [Campo] token at the cursor, not as Jinja', () => {
      expect(insertarCampo('Factura de', 10, 'Cliente')).toEqual({
        text: 'Factura de [Cliente]',
        cursor: 20,
      })
      expect(insertarCampo('Hola ', 5, 'Número').text).toBe('Hola [Número]')
      expect(insertarCampo('', undefined, 'Total').text).toBe('[Total]')
    })

    it('sends only picks (names, never labels or code) to the server', () => {
      const payload = datosAviso({
        doctype: 'Sales Invoice',
        evento: 'Days After',
        campo: 'due_date',
        dias: '3',
        condicion: {
          campo: { fieldname: 'status', label: 'Estado' },
          valor: 'Overdue',
        },
        destinatarios: {
          roles: [{ role: 'Accounts Manager', label: 'Gerente de cuentas' }],
          dueno: true,
          campo: null,
        },
        canal: 'System Notification',
        asunto: '[Cliente] no ha pagado',
        mensaje: '',
      })
      expect(payload).toMatchObject({
        doctype: 'Sales Invoice',
        evento: 'Days After',
        campo: 'due_date',
        dias: 3,
        condicion: { campo: 'status', valor: 'Overdue' },
        destinatarios: { roles: ['Accounts Manager'], dueno: 1 },
        canal: 'System Notification',
      })
      expect(JSON.stringify(payload)).not.toMatch(/\{\{|\{%/)
      expect(
        datosAviso({ evento: 'New', destinatarios: {} }).dias,
      ).toBeUndefined()
    })
  })

  describe('Reglas de asignación', () => {
    it('says a rule as one sentence', () => {
      expect(
        fraseRegla({
          plural: 'las garantías',
          modo: 'Round Robin',
          usuarios: ['Ana', 'Beto'],
        }),
      ).toBe('Las garantías se reparten por turnos entre Ana y Beto')
      expect(
        fraseRegla({
          plural: 'las facturas',
          modo: 'Load Balancing',
          usuarios: ['Ana'],
          condicion: 'Estado es Vencida',
        }),
      ).toBe(
        'Las facturas cuando Estado es Vencida se reparten al que tenga menos pendientes entre Ana',
      )
      expect(
        fraseRegla({
          plural: 'los tratos',
          modo: 'Based on Field',
          campo: 'Vendedor',
        }),
      ).toBe('Los tratos se asignan a la persona de «Vendedor»')
    })
  })

  describe('Aprobaciones', () => {
    it('puts the filled action first and confirms with the next state', () => {
      const order = ordenAcciones([
        { accion: 'Reject', label: 'Rechazar', tono: 'danger' },
        { accion: 'Review', label: 'Revisar', tono: 'tonal' },
        { accion: 'Approve', label: 'Aprobar', tono: 'filled' },
      ])
      expect(order.map((a) => a.label)).toEqual([
        'Aprobar',
        'Revisar',
        'Rechazar',
      ])
      expect(
        copiaTransicion(
          { ...order[0], siguiente: 'Aprobada' },
          'Cliente prueba',
        ),
      ).toEqual({
        title: '¿Aprobar?',
        message: '«Cliente prueba» quedará en «Aprobada».',
        confirm: 'Aprobar',
        tone: 'primary',
      })
      expect(copiaTransicion(order[0]).message).toBe(
        'El documento cambia de estado.',
      )
      expect(
        copiaTransicion({
          label: 'Rechazar',
          siguiente: 'Rechazada',
          tono: 'danger',
        }),
      ).toEqual({
        title: '¿Rechazar?',
        message: 'El documento quedará en «Rechazada».',
        confirm: 'Rechazar',
        tone: 'danger',
      })
      expect(copiaTransicion(null)).toBeNull()
    })
  })

  describe('calls', () => {
    it('reaches crm.api.automatizaciones with JSON for objects', async () => {
      await autoApi('crear_aviso', { datos: { doctype: 'Note' }, vacio: '' })
      expect(calls.at(-1)).toEqual([
        'crm.api.automatizaciones.crear_aviso',
        { datos: '{"doctype":"Note"}' },
      ])
    })

    it('shows the server’s Spanish reason, never a traceback', () => {
      expect(
        errorText({
          messages: ['Solo el dueño puede cambiar las automatizaciones.'],
        }),
      ).toBe('Solo el dueño puede cambiar las automatizaciones.')
      expect(
        errorText({ message: 'Traceback (most recent call last)' }),
      ).toMatch(/conexión/)
      expect(errorText({ message: 'ValidationError' }, 'Otra vez')).toBe(
        'Otra vez',
      )
    })
  })
})

// A record's workflow bar (TransicionesBar): a step answers at the tap. The
// sheet closes on the next state, the write carries its request id and the
// state it was shown in, and the server's answer is the new bar (no read
// after it); a refusal puts the state back and says why.
describe('d12-transiciones', async () => {
  beforeAll(() => useStubs('d12-transiciones'))
  const { default: TransicionesBar } = await import(
    '@/components/automatizaciones/TransicionesBar.vue'
  )
  const PENDIENTE = {
    flujo: 'Aprobación de requisiciones',
    estado: 'Pendiente',
    clave: 'Pending',
    acciones: [
      {
        accion: 'Approve',
        label: 'Aprobar',
        siguiente: 'Aprobada',
        a: 'Approved',
        tono: 'filled',
      },
      {
        accion: 'Reject',
        label: 'Rechazar',
        siguiente: 'Rechazada',
        a: 'Rejected',
        tono: 'danger',
      },
    ],
    motivo: null,
  }
  const APROBADA = {
    flujo: 'Aprobación de requisiciones',
    estado: 'Aprobada',
    clave: 'Approved',
    acciones: [],
    motivo: 'Lo decide: Gerencia de compras.',
  }
  const REGISTRO = {
    workflow_state: { value: 'Approved', label: 'Aprobada' },
    actions: { edit: { allowed: false } },
  }
  const refusal = (exc_type, message) =>
    Object.assign(new Error(message), {
      exc_type,
      messages: [message],
      status: 417,
    })
  const lost = () => Object.assign(new Error('Failed to fetch'), { status: 0 })

  let app, root, events
  afterEach(() => {
    app?.unmount()
    root?.remove()
    bar.calls.length = 0
    bar.toasts.length = 0
    bar.actions.length = 0
    bar.pushed.length = 0
    vi.useRealTimers()
  })
  const flush = async () => {
    for (let i = 0; i < 6; i++) {
      await Promise.resolve()
      await nextTick()
    }
  }
  async function mount(reply) {
    events = []
    bar.reply = reply
    root = document.createElement('div')
    document.body.appendChild(root)
    const record = { doctype: 'Material Request', name: 'MAT-MR-1' }
    app = createApp(TransicionesBar, {
      ...record,
      title: 'Pantallas',
      onPaso: (value) => events.push(['paso', value]),
      onDone: (value) => events.push(['done', value]),
      onRefused: (value) => events.push(['refused', value]),
    })
    app.mount(root)
    await flush()
  }
  const sent = (method) => bar.calls.filter(([m]) => m === method)
  const estado = () => root.querySelector('[data-transiciones] p')?.textContent
  const sheet = () => root.querySelector('[role="dialog"]')
  async function confirmar(accion = 'Approve') {
    root.querySelector(`[data-transicion="${accion}"]`).click()
    await nextTick()
    sheet().querySelector('[data-testid="documentos-confirm"]').click()
    await nextTick()
  }

  it('shows the next state at the tap and reads nothing after the answer', async () => {
    let answer
    await mount((method) =>
      method === 'transiciones'
        ? Promise.resolve(PENDIENTE)
        : new Promise((resolve) => (answer = resolve)),
    )
    await confirmar()
    expect(sheet()).toBeNull()
    expect(estado()).toContain('Aprobada')
    expect(root.querySelector('[data-transicion]')).toBeNull()
    // the row keeps its place until the answer says what comes next
    expect(root.querySelector('[data-transiciones-acciones]')).not.toBeNull()
    expect(events).toEqual([['paso', { value: 'Approved', label: 'Aprobada' }]])
    const [[, args]] = sent('aplicar_transicion')
    expect(args).toMatchObject({
      doctype: 'Material Request',
      name: 'MAT-MR-1',
      accion: 'Approve',
      desde: 'Pending',
    })
    expect(args.request_id).toBeTruthy()

    answer({
      estado: 'Aprobada',
      mensaje: 'Listo: quedó en «Aprobada».',
      barra: APROBADA,
      registro: REGISTRO,
    })
    await flush()
    expect(root.textContent).toContain('Lo decide: Gerencia de compras.')
    expect(root.querySelector('[data-transicion]')).toBeNull()
    expect(root.querySelector('[data-transiciones-acciones]')).toBeNull()
    expect(events.at(-1)).toEqual([
      'done',
      { accion: 'Approve', estado: 'Aprobada', registro: REGISTRO },
    ])
    expect(sent('transiciones')).toHaveLength(1)
    expect(bar.toasts).toEqual([['success', 'Listo: quedó en «Aprobada».']])
  })

  const conAprobar = (extra) => ({
    ...PENDIENTE,
    acciones: PENDIENTE.acciones.map((accion) =>
      accion.accion === 'Approve' ? { ...accion, ...extra } : accion,
    ),
  })

  it('the last step: the row leaves at the tap for the line its answer shows', async () => {
    let answer
    const motivo = 'Lo decide: Gerencia de compras.'
    await mount((method) =>
      method === 'transiciones'
        ? Promise.resolve(conAprobar({ sigue: false, motivo }))
        : new Promise((resolve) => (answer = resolve)),
    )
    await confirmar()
    expect(estado()).toContain('Aprobada')
    expect(root.querySelector('[data-transiciones-acciones]')).toBeNull()
    expect(root.textContent).toContain(motivo)
    answer({ estado: 'Aprobada', barra: APROBADA, registro: REGISTRO })
    await flush()
    expect(root.querySelector('[data-transiciones-acciones]')).toBeNull()
    expect(root.textContent).toContain(motivo)
  })

  it('a step that confirms the document keeps its state until the server says', async () => {
    let answer
    await mount((method) =>
      method === 'transiciones'
        ? Promise.resolve(conAprobar({ confirma: true, sigue: false }))
        : new Promise((resolve) => (answer = resolve)),
    )
    await confirmar()
    expect(sheet()).toBeNull()
    expect(estado()).toContain('Pendiente')
    expect(root.querySelector('[data-transicion]')).toBeNull()
    expect(root.querySelector('[data-transiciones-acciones]')).not.toBeNull()
    expect(events).toEqual([['paso', null]])
    answer({ estado: 'Aprobada', barra: APROBADA, registro: REGISTRO })
    await flush()
    expect(estado()).toContain('Aprobada')
    expect(events.at(-1)[0]).toBe('done')
  })

  it('a refusal puts the state back and reopens the sheet with the server’s sentence', async () => {
    const said = 'Ya no puedes hacer «Aprobar» en este documento.'
    await mount((method) =>
      method === 'transiciones'
        ? Promise.resolve(PENDIENTE)
        : Promise.reject(refusal('ValidationError', said)),
    )
    await confirmar()
    expect(sheet()).toBeNull()
    await flush()
    expect(estado()).toContain('Pendiente')
    expect(sheet().textContent).toContain(said)
    expect(root.querySelector('[data-transicion="Approve"]')).not.toBeNull()
    expect(events.at(-1)).toEqual(['refused', { moved: false }])
    expect(sent('aplicar_transicion')).toHaveLength(1)
  })

  it('a state that moved under the step is read again, never put back', async () => {
    const said = 'Este documento ya pasó a «Aprobada».'
    let reads = 0
    await mount((method) => {
      if (method === 'aplicar_transicion')
        return Promise.reject(refusal('TimestampMismatchError', said))
      return Promise.resolve(reads++ ? APROBADA : PENDIENTE)
    })
    await confirmar()
    await flush()
    expect(sheet()).toBeNull()
    expect(estado()).toContain('Aprobada')
    expect(root.textContent).toContain('Lo decide: Gerencia de compras.')
    expect(bar.toasts).toEqual([['error', said]])
    expect(events.at(-1)).toEqual(['refused', { moved: true }])
  })

  it('a lost answer goes again with the same request and the state it was shown in', async () => {
    vi.useFakeTimers()
    let tries = 0
    await mount((method) => {
      if (method === 'transiciones') return Promise.resolve(PENDIENTE)
      return tries++
        ? Promise.resolve({ estado: 'Aprobada', barra: APROBADA })
        : Promise.reject(lost())
    })
    await confirmar()
    await flush()
    expect(sent('aplicar_transicion')).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1500)
    await flush()
    const [[, first], [, again]] = sent('aplicar_transicion')
    expect(again).toEqual(first)
    expect(estado()).toContain('Aprobada')
    expect(events.at(-1)[0]).toBe('done')
  })

  it('answers lost to the end: the bar read again says the step landed', async () => {
    vi.useFakeTimers()
    let reads = 0
    await mount((method) => {
      if (method === 'aplicar_transicion') return Promise.reject(lost())
      return Promise.resolve(reads++ ? APROBADA : PENDIENTE)
    })
    await confirmar()
    await vi.advanceTimersByTimeAsync(1500 + 4000)
    await flush()
    expect(sent('aplicar_transicion')).toHaveLength(3)
    expect(sheet()).toBeNull()
    expect(estado()).toContain('Aprobada')
    expect(events.at(-1)).toEqual([
      'done',
      { accion: 'Approve', estado: 'Aprobada', registro: null },
    ])
  })

  it('answers lost to the end and nothing landed: the sheet says so and the next try keeps the request', async () => {
    vi.useFakeTimers()
    await mount((method) =>
      method === 'transiciones'
        ? Promise.resolve(PENDIENTE)
        : Promise.reject(lost()),
    )
    await confirmar()
    await vi.advanceTimersByTimeAsync(1500 + 4000)
    await flush()
    expect(estado()).toContain('Pendiente')
    expect(sheet().textContent).toContain('Revisa tu conexión')
    expect(events.at(-1)).toEqual(['refused', { moved: false }])
    const first = sent('aplicar_transicion')[0][1].request_id
    sheet().querySelector('[data-testid="documentos-confirm"]').click()
    await flush()
    expect(sent('aplicar_transicion').at(-1)[1].request_id).toBe(first)
  })

  // The chip says «Aprobada» at the tap, so the worker may leave before the
  // server answers: what it says still reaches them, naming the record.
  const leave = () => {
    app.unmount()
    app = null
  }

  it('a refusal after the page left still says why, naming the record', async () => {
    const said = 'Ya no puedes hacer «Aprobar» en este documento.'
    let refuse
    await mount((method) =>
      method === 'transiciones'
        ? Promise.resolve(PENDIENTE)
        : new Promise((_resolve, reject) => (refuse = reject)),
    )
    await confirmar()
    leave()
    refuse(refusal('ValidationError', said))
    await flush()
    expect(bar.toasts).toEqual([['error', `«Pantallas»: ${said}`]])
    // the toast offers the way back to the record
    const [abrir] = bar.actions
    expect(abrir.label).toBe('Abrir')
    abrir.onClick()
    expect(JSON.stringify(bar.pushed)).toContain('MAT-MR-1')
  })

  it('answers lost to the end after the page left: the bar read says nothing landed', async () => {
    vi.useFakeTimers()
    await mount((method) =>
      method === 'transiciones'
        ? Promise.resolve(PENDIENTE)
        : Promise.reject(lost()),
    )
    await confirmar()
    leave()
    await vi.advanceTimersByTimeAsync(1500 + 4000)
    await flush()
    expect(sent('aplicar_transicion')).toHaveLength(3)
    expect(sent('transiciones')).toHaveLength(2)
    expect(bar.toasts).toEqual([
      ['error', '«Pantallas»: Revisa tu conexión e inténtalo de nuevo.'],
    ])
  })

  it('answers lost to the end after the page left: the bar read says the step landed', async () => {
    vi.useFakeTimers()
    let reads = 0
    await mount((method) => {
      if (method === 'aplicar_transicion') return Promise.reject(lost())
      return Promise.resolve(reads++ ? APROBADA : PENDIENTE)
    })
    await confirmar()
    leave()
    await vi.advanceTimersByTimeAsync(1500 + 4000)
    await flush()
    expect(bar.toasts).toEqual([
      ['success', '«Pantallas» quedó en «Aprobada».'],
    ])
  })

  it('in the split, another record open: the refusal names the record it was for', async () => {
    const said = 'Ya no puedes hacer «Aprobar» en este documento.'
    let refuse
    bar.reply = (method) =>
      method === 'transiciones'
        ? Promise.resolve(PENDIENTE)
        : new Promise((_resolve, reject) => (refuse = reject))
    const shown = reactive({ name: 'MAT-MR-1', title: 'Pantallas' })
    root = document.createElement('div')
    document.body.appendChild(root)
    app = createApp({
      render: () =>
        h(TransicionesBar, { doctype: 'Material Request', ...shown }),
    })
    app.mount(root)
    await flush()
    await confirmar()
    Object.assign(shown, { name: 'MAT-MR-2', title: 'Cables' })
    await flush()
    refuse(refusal('ValidationError', said))
    await flush()
    expect(sheet()).toBeNull()
    expect(bar.toasts).toEqual([['error', `«Pantallas»: ${said}`]])
  })
})

// Correo (Shell D12): the compose sheet's rules (recipients, review, the PDF
// name), the queue's words (time, category rows, who) and where a linked
// record opens.
describe('d12-correo', async () => {
  beforeAll(() => useStubs('d12-correo'))

  const {
    addRecipients,
    attachmentName,
    bandeja,
    categoryLabel,
    cleanSubject,
    documentChip,
    documentTo,
    emptyCopy,
    enviar,
    isEmail,
    newRequestId,
    recipientName,
    reviewOf,
    rowWho,
    scrollSheetToTop,
    senderInitials,
    senderName,
    sentToast,
    shortWhen,
    splitEmails,
    splitTemplates,
  } = await import('@/components/correo/correo')

  const NOW = new Date(2026, 9, 18, 17, 0)

  describe('recipients', () => {
    it('accepts plain addresses only and keeps typos in the field', () => {
      expect(isEmail('ana@cliente.mx')).toBe(true)
      for (const bad of ['ana', 'ana@', 'ana@cliente', 'a b@x.mx', ''])
        expect(isEmail(bad)).toBe(false)
      expect(splitEmails('Ana <Ana@X.mx>, beto@y.mx; ana@x.mx')).toEqual([
        'ana@x.mx',
        'beto@y.mx',
      ])
      expect(addRecipients(['ana@x.mx'], 'beto@y.mx, mal@, ana@x.mx')).toEqual({
        para: ['ana@x.mx', 'beto@y.mx'],
        invalid: ['mal@'],
      })
    })

    it('names people by the suggestion, never inventing one', () => {
      const sugg = [{ email: 'ana@x.mx', nombre: 'Ana López' }]
      expect(recipientName('ana@x.mx', sugg)).toBe('Ana López')
      expect(recipientName('beto@y.mx', sugg)).toBe('beto@y.mx')
      expect(sentToast(['ana@x.mx'], sugg)).toBe('Enviado a Ana López')
      expect(sentToast(['ana@x.mx', 'beto@y.mx'], sugg)).toBe(
        'Enviado a Ana López y beto@y.mx',
      )
      expect(sentToast(['a@x.mx', 'b@x.mx', 'c@x.mx'])).toBe(
        'Enviado a a@x.mx y 2 más',
      )
    })
  })

  describe('review before sending', () => {
    const base = {
      puede: true,
      para: ['ana@x.mx'],
      asunto: ' Factura ACC-SINV-2026-03523 de Grupo Doco ',
      cuerpo: 'Hola Ana,\n\nTe compartimos la factura.',
      pdf: true,
      formato: 'Factura CFDI 4.0',
      adjunto: attachmentName('ACC-SINV-2026-03523'),
    }

    it('shows exactly what goes, trimmed, with the PDF name', () => {
      const r = reviewOf(base)
      expect(r.ok).toBe(true)
      expect(r.para).toEqual(['ana@x.mx'])
      expect(r.asunto).toBe('Factura ACC-SINV-2026-03523 de Grupo Doco')
      expect(r.adjunto).toBe('ACC-SINV-2026-03523.pdf')
      // as Frappe's attach_print names it: no spaces, «/» → «-»
      expect(attachmentName('PAG 2026/07')).toBe('PAG2026-07.pdf')
      expect(reviewOf({ ...base, pdf: false }).adjunto).toBe('')
    })

    it('says why it cannot go yet, permission first', () => {
      expect(
        reviewOf({ ...base, puede: false, motivo: 'Sin permiso' }),
      ).toEqual({
        ok: false,
        reason: 'Sin permiso',
      })
      expect(reviewOf({ ...base, para: [] }).reason).toMatch(/destinatario/)
      expect(reviewOf({ ...base, para: ['mal@'] }).reason).toMatch(/Revisa/)
      expect(reviewOf({ ...base, asunto: '  ' }).reason).toMatch(/asunto/)
      expect(reviewOf({ ...base, cuerpo: '' }).reason).toMatch(/mensaje/)
    })

    it('makes one key per confirmed send', () => {
      const a = newRequestId(1000, () => 0.5)
      expect(a).toBe(newRequestId(1000, () => 0.5))
      expect(a).not.toBe(newRequestId(1001, () => 0.5))
      expect(a.startsWith('correo-')).toBe(true)
    })

    it('puts the templates made for this record first', () => {
      const { propias, otras } = splitTemplates([
        { name: 'A', encaja: false },
        { name: 'B', encaja: true },
      ])
      expect(propias.map((p) => p.name)).toEqual(['B'])
      expect(otras.map((p) => p.name)).toEqual(['A'])
    })

    it('sends lists as JSON and drops empty arguments', async () => {
      calls2.length = 0
      await enviar({
        doctype: 'Sales Invoice',
        name: 'X',
        para: ['a@x.mx'],
        cc: '',
      })
      expect(calls2[0].method).toBe('crm.api.correo.enviar')
      expect(calls2[0].params).toEqual({
        doctype: 'Sales Invoice',
        name: 'X',
        para: '["a@x.mx"]',
      })
      await bandeja({ vista: 'enviados', inicio: 0 })
      expect(calls2[1].params).toEqual({ vista: 'enviados', inicio: 0 })
    })
  })

  describe('the queue', () => {
    it('writes time as Gmail does', () => {
      expect(shortWhen('2026-10-18 09:05:00', { now: NOW })).toBe('09:05')
      expect(shortWhen('2026-10-17 09:05:00', { now: NOW })).toBe('ayer')
      expect(shortWhen('2026-10-02 09:05:00', { now: NOW })).toMatch(/^2 oct/)
      expect(shortWhen('2025-12-02 09:05:00', { now: NOW })).toMatch(/2025/)
      expect(shortWhen('', { now: NOW })).toBe('')
    })

    it('folds alerts into one row with a count, in Spanish', () => {
      const cat = {
        categoria: 'sistema',
        titulo: 'System alerts',
        total: 424,
        nuevos: 0,
        remitentes: ['System'],
        asuntos: [
          '⚠️ Saldo TAECEL bajo en 2 bolsa(s)',
          'MAT-MR-1 has been received',
        ],
      }
      expect(categoryLabel(cat)).toEqual({
        title: 'Avisos del sistema',
        line: '424 avisos automáticos',
        badge: '424',
        fresh: false,
      })
      // No raw (English) alert subject; the latest one's time instead.
      expect(
        categoryLabel({ ...cat, fecha: '2026-10-18 14:00:00' }, { now: NOW })
          .line,
      ).toBe('424 avisos automáticos · último hace 3 h')
      expect(categoryLabel({ ...cat, total: 1 }).line).toBe(
        '1 aviso automático',
      )
      expect(categoryLabel({ ...cat, nuevos: 12 }).badge).toBe('12 nuevos')
      expect(categoryLabel({ ...cat, nuevos: 1 }).badge).toBe('1 nuevo')
      expect(
        categoryLabel({
          categoria: 'asunto',
          titulo: '⚠️ Pedido listo',
          remitentes: ['Proveedor'],
          total: 4,
          nuevos: 0,
        }).title,
      ).toBe('Pedido listo')
      expect(cleanSubject('¿Me mandas la factura?')).toBe(
        '¿Me mandas la factura?',
      )
    })

    it('names who: the sender, «Sistema» for alerts, «Para …» for sent mail', () => {
      expect(senderName({ nombre: 'System', correo: '' })).toBe('Sistema')
      expect(senderInitials({ nombre: 'System', correo: '' })).toBe('')
      expect(senderInitials({ nombre: 'Ana López', correo: 'ana@x.mx' })).toBe(
        'AL',
      )
      expect(
        rowWho({
          direccion: 'enviado',
          de: { nombre: 'Yo', correo: 'yo@x.mx' },
          para: [{ correo: 'ana@x.mx', nombre: 'Ana López' }],
        }),
      ).toBe('Para Ana López')
      expect(
        rowWho({
          direccion: 'enviado',
          para: [
            { correo: 'a@x.mx' },
            { correo: 'b@x.mx' },
            { correo: 'c@x.mx' },
          ],
        }),
      ).toBe('Para a@x.mx y 2 más')
      expect(
        rowWho({
          direccion: 'recibido',
          de: { nombre: 'Ana', correo: 'a@x.mx' },
        }),
      ).toBe('Ana')
    })

    it('titles the document chip by party, never the ID alone', () => {
      expect(
        documentChip({
          etiqueta: 'Factura',
          titulo: 'Cliente prueba D5',
          nombre: 'ACC-SINV-2026-03523',
        }),
      ).toBe('Factura · Cliente prueba D5')
      expect(
        documentChip({ etiqueta: 'Factura', titulo: '', nombre: 'X' }),
      ).toBe('Factura')
      expect(documentChip(null)).toBe('')
    })

    it('opens a linked invoice on its shell page, and nothing when unreadable', () => {
      const to = documentTo({
        doctype: 'Sales Invoice',
        nombre: 'ACC-SINV-2026-03523',
        ruta: '/documentos/tipo/Sales%20Invoice/ACC-SINV-2026-03523',
      })
      expect(to.path).toBe('/documentos/facturas/ACC-SINV-2026-03523')
      expect(
        documentTo({ doctype: 'Sales Invoice', nombre: 'X', ruta: null }),
      ).toBe(null)
      expect(
        documentTo({
          doctype: 'Note',
          nombre: 'n1',
          ruta: '/documentos/tipo/Note/n1',
        }).path,
      ).toBe('/documentos/tipo/Note/n1')
    })

    it('explains an empty queue in plain Spanish', () => {
      const recibidos = emptyCopy({ vista: 'recibidos', cuentas: 2 })
      expect(recibidos.message).toMatch(/cuentas que puedes leer/)
      expect(emptyCopy({ vista: 'recibidos', cuentas: 0 }).message).toMatch(
        /encargado/,
      )
      expect(emptyCopy({ vista: 'enviados' }).title).toBe('Aún no hay enviados')
      expect(emptyCopy({ buscar: 'taecel' }).message).toMatch(/taecel/)
    })
  })

  describe('the sheets answer at the tap', async () => {
    const { default: CorreoSheet } = await import(
      '@/components/correo/CorreoSheet.vue'
    )
    const { default: CorreoMensaje } = await import('@/pages/CorreoMensaje.vue')
    const DRAFT = {
      doctype: 'Sales Invoice',
      name: 'SINV-1',
      etiqueta: 'Factura',
      titulo: 'Ana López',
      para: [{ email: 'ana@x.mx', nombre: 'Ana López' }],
      asunto: 'Factura SINV-1',
      cuerpo: 'Hola Ana',
      plantillas: [
        {
          name: 'Seguimiento',
          label: 'Seguimiento',
          asunto: 'Tu factura SINV-1',
          cuerpo: 'Hola Ana, va tu factura.',
          vista: 'Tu factura SINV-1 · Hola Ana…',
          encaja: true,
        },
      ],
      formatos: [],
      puede_enviar: true,
      remitente: null,
    }
    const MAIL = {
      name: 'MAIL-1',
      asunto: 'Hola',
      de: { correo: 'ana@x.mx', nombre: 'Ana López' },
      para: [],
      cc: [],
      fecha: '2026-12-19 10:00:00',
      texto: 'Hola',
      html: '',
      adjuntos: [],
      hilo: [],
      leido: true,
      documento: null,
      puede_responder: true,
      puede_vincular: true,
      puede_marcar: false,
      responder: {
        para: ['ana@x.mx'],
        asunto: 'Re: Hola',
        doctype: 'Sales Invoice',
        name: 'SINV-1',
      },
    }
    const cleanups = []
    afterEach(() => {
      cleanups.splice(0).forEach((fn) => fn())
      mail.reply = null
      mail.toasts.length = 0
      calls2.length = 0
    })
    const said = (method) => calls2.filter((c) => c.method.endsWith(method))
    async function settle() {
      for (let i = 0; i < 4; i++) {
        await Promise.resolve()
        await nextTick()
      }
    }
    function later() {
      const out = {}
      out.promise = new Promise((resolve, reject) =>
        Object.assign(out, { resolve, reject }),
      )
      return out
    }
    async function mountIt(component, props) {
      const el = document.createElement('div')
      document.body.append(el)
      const app = createApp({ render: () => h(component, props) })
      app.mount(el)
      cleanups.push(() => {
        app.unmount()
        el.remove()
      })
      await settle()
      return el
    }
    function sheetOn(extra = {}) {
      const props = reactive({
        open: true,
        doctype: 'Sales Invoice',
        name: 'SINV-1',
        reply: { para: ['ana@x.mx'], asunto: 'Re: Hola', en_respuesta_a: 'M1' },
        draft: () => Promise.resolve(DRAFT),
        onSent: vi.fn(),
        ...extra,
      })
      props['onUpdate:open'] = (value) => (props.open = value)
      return props
    }
    const typeIn = async (el, selector, value) => {
      const field = el.querySelector(selector)
      field.value = value
      field.dispatchEvent(new Event('input'))
      await nextTick()
    }
    const tap = async (el, selector) => {
      el.querySelector(selector).click()
      await nextTick()
    }

    it('opens on the draft the page read with the mail, with no read of its own', async () => {
      const props = sheetOn()
      const el = await mountIt(CorreoSheet, props)
      expect(said('borrador')).toEqual([])
      expect(el.querySelector('[data-testid="correo-redactar"]')).not.toBeNull()
      expect(el.querySelector('[data-testid="correo-asunto"]').value).toBe(
        'Re: Hola',
      )
    })

    it('fills a template on the device from the list', async () => {
      const el = await mountIt(CorreoSheet, sheetOn())
      await tap(el, '[data-testid="correo-plantilla"]')
      ;[...el.querySelectorAll('[data-row]')]
        .find((row) => row.dataset.row === 'Seguimiento')
        .click()
      await nextTick()
      expect(el.querySelector('[data-testid="correo-asunto"]').value).toBe(
        'Tu factura SINV-1',
      )
      expect(el.querySelector('[data-testid="correo-cuerpo"]').value).toBe(
        'Hola Ana, va tu factura.',
      )
      expect(said('borrador')).toEqual([])
    })

    it('a template that fills a part empty takes the record’s own there, as the server’s draft does', async () => {
      const draft = {
        ...DRAFT,
        plantillas: [
          ...DRAFT.plantillas,
          {
            name: 'Solo mensaje',
            label: 'Solo mensaje',
            asunto: '',
            cuerpo: 'Gracias por tu compra.',
            vista: 'Gracias por tu compra.',
            encaja: true,
          },
        ],
      }
      const el = await mountIt(
        CorreoSheet,
        sheetOn({ draft: () => Promise.resolve(draft) }),
      )
      const pick = async (name) => {
        await tap(el, '[data-testid="correo-plantilla"]')
        ;[...el.querySelectorAll('[data-row]')]
          .find((row) => row.dataset.row === name)
          .click()
        await nextTick()
      }
      await pick('Seguimiento')
      await pick('Solo mensaje')
      expect(el.querySelector('[data-testid="correo-asunto"]').value).toBe(
        'Factura SINV-1',
      )
      expect(el.querySelector('[data-testid="correo-cuerpo"]').value).toBe(
        'Gracias por tu compra.',
      )
    })

    it('«Enviar» closes at the tap and says «Enviando…» until the server answers', async () => {
      const sent = later()
      mail.reply = (method) =>
        method.endsWith('enviar') ? sent.promise : Promise.resolve({})
      const props = sheetOn()
      const el = await mountIt(CorreoSheet, props)
      await typeIn(el, '[data-testid="correo-cuerpo"]', 'Gracias')
      await tap(el, '[data-testid="correo-revisar-btn"]')
      await tap(el, '[data-testid="correo-enviar"]')
      expect(props.open).toBe(false)
      expect(said('enviar')).toHaveLength(1)
      expect(mail.toasts.map(([kind, text]) => [kind, text])).toEqual([
        ['loading', 'Enviando…'],
      ])
      sent.resolve({ comunicacion: 'C-1', para: ['ana@x.mx'] })
      await settle()
      expect(mail.toasts.at(-1)[0]).toBe('success')
      expect(mail.toasts.at(-1)[1]).toBe('Enviado a Ana López')
      expect(props.onSent).toHaveBeenCalled()
    })

    it('a refused send opens the sheet again on what was sent, with the reason, and sends again with the same key', async () => {
      const first = later()
      mail.reply = (method) =>
        method.endsWith('enviar') ? first.promise : Promise.resolve({})
      const props = sheetOn()
      const el = await mountIt(CorreoSheet, props)
      await typeIn(el, '[data-testid="correo-cuerpo"]', 'Gracias')
      await tap(el, '[data-testid="correo-revisar-btn"]')
      await tap(el, '[data-testid="correo-enviar"]')
      expect(props.open).toBe(false)
      first.reject(
        Object.assign(new Error('enviar'), {
          exc_type: 'ValidationError',
          messages: ['Revisa este correo: ana@x'],
        }),
      )
      await settle()
      expect(props.open).toBe(true)
      expect(el.querySelector('[data-testid="correo-revisar"]')).not.toBeNull()
      expect(
        el.querySelector('[data-testid="correo-error"]').textContent,
      ).toContain('Revisa este correo: ana@x')
      expect(el.textContent).toContain('Gracias')
      await tap(el, '[data-testid="correo-enviar"]')
      const [one, two] = said('enviar')
      expect(two.params.request_id).toBe(one.params.request_id)
    })

    const readsMail = (mails) => {
      const queue = [...mails]
      mail.route = { params: { name: 'MAIL-1' } }
      mail.reply = (method) =>
        Promise.resolve(
          method.endsWith('mensaje')
            ? queue.length > 1
              ? queue.shift()
              : queue[0]
            : method.endsWith('borrador')
              ? DRAFT
              : {},
        )
    }

    it('a mail that stays open reads the reply’s draft, and «Responder» opens on it; skimming reads none', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      cleanups.push(() => vi.useRealTimers())
      readsMail([MAIL])
      const el = await mountIt(CorreoMensaje, {})
      expect(said('borrador')).toEqual([])
      await vi.advanceTimersByTimeAsync(400)
      expect(said('borrador').map((c) => c.params)).toEqual([
        { doctype: 'Sales Invoice', name: 'SINV-1' },
      ])
      vi.useRealTimers()
      await tap(el, '[data-testid="correo-responder"]')
      await vi.waitFor(() =>
        expect(
          el.querySelector('[data-testid="correo-redactar"]'),
        ).not.toBeNull(),
      )
      expect(said('borrador')).toHaveLength(1)
    })

    it('a finger on «Responder» reads the draft before the tap ends', async () => {
      readsMail([MAIL])
      const el = await mountIt(CorreoMensaje, {})
      expect(said('borrador')).toEqual([])
      el.querySelector('[data-testid="correo-responder"]').dispatchEvent(
        new Event('pointerdown'),
      )
      expect(said('borrador')).toHaveLength(1)
      await tap(el, '[data-testid="correo-responder"]')
      await vi.waitFor(() =>
        expect(
          el.querySelector('[data-testid="correo-redactar"]'),
        ).not.toBeNull(),
      )
      expect(said('borrador')).toHaveLength(1)
    })

    it('a reply that now goes to another record opens on that record’s draft', async () => {
      const sent = later()
      readsMail([
        MAIL,
        { ...MAIL, responder: { ...MAIL.responder, name: 'SINV-2' } },
      ])
      const reply = mail.reply
      mail.reply = (method, params) =>
        method.endsWith('enviar') ? sent.promise : reply(method, params)
      const el = await mountIt(CorreoMensaje, {})
      await tap(el, '[data-testid="correo-responder"]')
      await vi.waitFor(() =>
        expect(
          el.querySelector('[data-testid="correo-redactar"]'),
        ).not.toBeNull(),
      )
      await typeIn(el, '[data-testid="correo-cuerpo"]', 'Gracias')
      await tap(el, '[data-testid="correo-revisar-btn"]')
      await tap(el, '[data-testid="correo-enviar"]')
      sent.resolve({ comunicacion: 'C-1', para: ['ana@x.mx'] })
      await settle()
      await tap(el, '[data-testid="correo-responder"]')
      await vi.waitFor(() =>
        expect(said('borrador').map((c) => c.params.name)).toEqual([
          'SINV-1',
          'SINV-2',
        ]),
      )
    })

    it('«Vincular» shows the card and closes at the tap; a refusal opens it again on the choice, with the reason', async () => {
      mail.route = { params: { name: 'MAIL-1' } }
      const link = later()
      mail.reply = (method) => {
        if (method.endsWith('mensaje')) return Promise.resolve(MAIL)
        if (method.endsWith('documentos.search'))
          return Promise.resolve([
            {
              doctype: 'Sales Invoice',
              name: 'SINV-9',
              title: 'Beto Ruiz',
              status: 'Paid',
              amount: 100,
              currency: 'MXN',
            },
          ])
        if (method.endsWith('vincular')) return link.promise
        return Promise.resolve({})
      }
      const el = await mountIt(CorreoMensaje, {})
      await tap(el, '[data-testid="correo-vincular"]')
      await typeIn(el, '[data-testid="correo-vincular-buscar"]', 'SINV-9')
      await vi.waitFor(() =>
        expect(el.querySelector('[data-row="Beto Ruiz"]')).not.toBeNull(),
      )
      await tap(el, '[data-row="Beto Ruiz"]')
      await tap(el, '[data-testid="correo-vincular-confirmar"]')
      expect(el.querySelector('[data-sheet]')).toBeNull()
      expect(
        el.querySelector('[data-testid="correo-tarjeta"]').textContent,
      ).toContain('Beto Ruiz')
      expect(said('vincular')[0].params).toEqual({
        name: 'MAIL-1',
        doctype: 'Sales Invoice',
        docname: 'SINV-9',
      })
      link.reject(
        Object.assign(new Error('vincular'), {
          exc_type: 'PermissionError',
          messages: ['Tu usuario no puede cambiar este correo.'],
        }),
      )
      await settle()
      expect(el.querySelector('[data-testid="correo-tarjeta"]')).toBeNull()
      const sheet = el.querySelector('[data-sheet="¿Vincular este correo?"]')
      expect(sheet.textContent).toContain('Beto Ruiz')
      expect(sheet.textContent).toContain(
        'Tu usuario no puede cambiar este correo.',
      )
    })
  })

  describe('sheet steps', () => {
    it('starts each step at the top of the sheet scroller', () => {
      document.body.innerHTML = `<div data-ui-sheet-body style="overflow-y:auto;height:100px">
      <div><span id="anchor"></span><div style="height:900px"></div></div></div>`
      const body = document.querySelector('[data-ui-sheet-body]')
      body.scrollTop = 83
      expect(scrollSheetToTop(document.getElementById('anchor'))).toBe(body)
      expect(body.scrollTop).toBe(0)
    })
    it('does nothing outside a sheet', () => {
      document.body.innerHTML = '<span id="loose"></span>'
      expect(scrollSheetToTop(document.getElementById('loose'))).toBeNull()
      expect(scrollSheetToTop(null)).toBeNull()
    })
  })
})

// Impresión (Shell D12): the print preview and the owner's format editor
// rules, plus the owner-default rule of the «Imprimir o PDF» curation.
describe('d12-impresion', () => {
  beforeAll(() => useStubs('d12-impresion'))

  describe('kinds and rows in the owner’s words', () => {
    it('names every kind the server sends, and a fallback', () => {
      expect(kindText('jinja')).toBe('Jinja')
      expect(kindText('pd')).toBe('Print Designer')
      expect(kindText('builder')).toBe('Constructor')
      expect(kindText('standard')).toBe('Estándar')
      expect(kindText('js')).toBe('Punto de venta')
      expect(kindText('nope')).toBe('Constructor')
      expect(kindIcon('jinja')).toBe('lucide-code')
      expect(kindIcon('pd')).toBe('lucide-palette')
      expect(kindIcon('builder')).toBe('lucide-file-text')
    })

    it('says standard and disabled on the second line, never English', () => {
      expect(
        formatSubtitle({ kind: 'jinja', standard: true, disabled: false }),
      ).toBe('Jinja · de fábrica')
      expect(
        formatSubtitle({ kind: 'pd', standard: false, disabled: true }),
      ).toBe('Print Designer · apagado')
      expect(formatSubtitle({ kind: 'standard' })).toBe(
        'Diseño básico con todos los campos',
      )
    })

    it('titles a section with the shell’s word for the type', () => {
      expect(
        groupTitle({ doctype: 'Sales Invoice', label: 'Factura de venta' }),
      ).toBe('Factura')
      expect(groupTitle({ doctype: 'Quotation', label: 'Cotización' })).toBe(
        'Cotización',
      )
      expect(groupTitle({ doctype: 'Dhru Order', label: 'Orden Dhru' })).toBe(
        'Orden Dhru',
      )
    })

    it('searches types and formats without accents', () => {
      const groups = [
        {
          doctype: 'Quotation',
          label: 'Cotización',
          formats: [{ label: 'Cotización' }, { label: 'Estándar' }],
        },
        {
          doctype: 'Sales Invoice',
          label: 'Factura de venta',
          formats: [
            { label: 'Factura CFDI 4.0' },
            { label: 'Ticket de enganche' },
          ],
        },
      ]
      expect(filterGroups(groups, 'cotizacion').map((g) => g.doctype)).toEqual([
        'Quotation',
      ])
      const found = filterGroups(groups, 'enganche')
      expect(found).toHaveLength(1)
      expect(found[0].formats.map((f) => f.label)).toEqual([
        'Ticket de enganche',
      ])
      expect(filterGroups(groups, '')).toBe(groups)
    })

    it('finds a format and its section in the list the page last loaded', () => {
      const groups = [
        {
          doctype: 'Sales Invoice',
          label: 'Factura de venta',
          formats: [{ name: 'Factura CFDI' }, { name: 'Ticket 80mm' }],
        },
      ]
      const found = findFormat(groups, 'Ticket 80mm')
      expect(found.group.doctype).toBe('Sales Invoice')
      expect(found.format.name).toBe('Ticket 80mm')
      expect(findFormat(groups, 'Nope')).toBeNull()
      expect(findFormat(null, 'Ticket 80mm')).toBeNull()
    })
  })

  describe('preview scale and zoom', () => {
    it('fits an A4 page in a 412px phone and never upscales', () => {
      const s = fitScale(412, 800)
      expect(s).toBeCloseTo((412 - 32) / 800)
      expect(fitScale(1440, 800)).toBe(1)
      expect(fitScale(412, 302)).toBe(1) // an 80 mm ticket fits as is
      expect(fitScale(0, 800)).toBe(1)
      expect(fitScale(305, 800)).toBeGreaterThan(0.3)
    })

    it('steps through the zoom levels and clamps a pinch', () => {
      expect(stepZoom(1, 1)).toBe(1.25)
      expect(stepZoom(1, -1)).toBe(0.75)
      expect(stepZoom(ZOOMS.at(-1), 1)).toBe(ZOOMS.at(-1))
      expect(stepZoom(ZOOMS[0], -1)).toBe(ZOOMS[0])
      expect(stepZoom(1.1, 1)).toBe(1.25)
      expect(pinchZoom(1, 100, 200)).toBe(2)
      expect(pinchZoom(1, 100, 10)).toBe(ZOOMS[0])
      expect(pinchZoom(2, 100, 1000)).toBe(ZOOMS.at(-1))
      expect(pinchZoom(1.5, 0, 50)).toBe(1.5)
      expect(zoomText(1)).toBe('100%')
      expect(zoomText(0.75)).toBe('75%')
    })

    it('builds the iframe page with printview’s stylesheet and no scripts', () => {
      const doc = previewDocument({
        html: '<h1>Ana López</h1>',
        style: '.print-format{width:8.3in}',
        css: '/assets/frappe/dist/css/print.bundle.X.css',
      })
      expect(doc).toContain('<h1>Ana López</h1>')
      expect(doc).toContain('href="/assets/frappe/dist/css/print.bundle.X.css"')
      expect(doc).toContain('.print-format{width:8.3in}')
      expect(doc).toContain('lang="es-MX"')
      expect(doc).not.toContain('<script')
    })
  })

  describe('field snippets', () => {
    it('prints plain fields as is and money, numbers and dates formatted', () => {
      expect(
        valueSnippet({ fieldname: 'customer_name', fieldtype: 'Data' }),
      ).toBe('{{ doc.customer_name }}')
      expect(
        valueSnippet({ fieldname: 'grand_total', fieldtype: 'Currency' }),
      ).toBe('{{ doc.get_formatted("grand_total") }}')
      expect(
        fieldSnippet({ fieldname: 'posting_date', fieldtype: 'Date' }),
      ).toBe('{{ doc.get_formatted("posting_date") }}')
      expect(
        fieldSnippet({ fieldname: 'qty', fieldtype: 'Float', row: true }),
      ).toBe('{{ row.get_formatted("qty") }}')
    })

    it('loops a child table with its usual columns', () => {
      const items = {
        fieldname: 'items',
        table: true,
        children: [
          { fieldname: 'item_code', fieldtype: 'Link' },
          { fieldname: 'item_name', fieldtype: 'Data' },
          { fieldname: 'description', fieldtype: 'Text Editor' },
          { fieldname: 'qty', fieldtype: 'Float' },
          { fieldname: 'rate', fieldtype: 'Currency' },
          { fieldname: 'amount', fieldtype: 'Currency' },
        ],
      }
      const loop = fieldSnippet(items)
      expect(loop.split('\n')[0]).toBe('{% for row in doc.items %}')
      expect(loop.split('\n').at(-1)).toBe('{% endfor %}')
      expect(loop).toContain('{{ row.item_name }}')
      expect(loop).toContain('{{ row.get_formatted("qty") }}')
      expect(loop).not.toContain('row.description')
      expect(loop).not.toContain('row.item_code')
      // A table without the usual columns loops over its first ones.
      expect(
        tableSnippet({
          fieldname: 'taxes',
          table: true,
          children: [{ fieldname: 'account_head', fieldtype: 'Link' }],
        }),
      ).toContain('{{ row.account_head }}')
    })

    it('finds fields by Spanish label or name', () => {
      const fields = [
        { fieldname: 'customer_name', label: 'Nombre del cliente' },
        { fieldname: 'tax_id', label: 'RFC' },
      ]
      expect(filterFields(fields, 'rfc').map((f) => f.fieldname)).toEqual([
        'tax_id',
      ])
      expect(filterFields(fields, 'customer')).toHaveLength(1)
      expect(filterFields(fields, '')).toBe(fields)
    })
  })

  describe('the code editor', () => {
    it('counts lines and inserts at the caret', () => {
      expect(lineCount('')).toBe(1)
      expect(lineCount('a\nb\n')).toBe(3)
      expect(insertAt('<p></p>', 3, 3, '{{ doc.x }}')).toEqual({
        text: '<p>{{ doc.x }}</p>',
        start: 14,
        end: 14,
      })
      expect(insertAt('abc', 1, 2, 'X').text).toBe('aXc')
    })

    it('indents with Tab and outdents with Shift+Tab', () => {
      expect(applyTab('ab', 1, 1)).toEqual({ text: 'a  b', start: 3, end: 3 })
      const block = applyTab('a\nb\nc', 0, 3)
      expect(block.text).toBe('  a\n  b\nc')
      expect(applyTab(block.text, 0, 7, true).text).toBe('a\nb\nc')
      expect(applyTab('  a', 3, 3, true)).toEqual({
        text: 'a',
        start: 1,
        end: 1,
      })
      expect(applyTab('a', 1, 1, true).text).toBe('a')
    })

    it('names a copy and links Print Designer', () => {
      expect(copyName('Factura CFDI 4.0')).toBe('Factura CFDI 4.0 (copia)')
      expect(copyName('X', ['X (copia)'])).toBe('X (copia 2)')
      expect(designerUrl('Sales Invoice PD Format v2')).toBe(
        '/desk/print-designer/Sales%20Invoice%20PD%20Format%20v2',
      )
    })
  })

  describe('Vista previa format chips', () => {
    const formats = [
      { name: 'Standard', label: 'Standard', default: true },
      { name: 'Factura CFDI 4.0', label: 'Factura CFDI 4.0' },
    ]
    it('says «Estándar» and keeps the curated order', () => {
      expect(formatChips(formats, 'Standard')).toEqual([
        { value: 'Standard', label: 'Estándar' },
        { value: 'Factura CFDI 4.0', label: 'Factura CFDI 4.0' },
      ])
    })
    it('puts the opening format first when the list left it out', () => {
      expect(formatChips(formats, 'Ticket').map((c) => c.value)).toEqual([
        'Ticket',
        'Standard',
        'Factura CFDI 4.0',
      ])
      expect(formatChips([], '')).toEqual([])
    })
  })

  describe('Compartir from the preview', () => {
    it('shares the PDF without the letterhead when «Membrete» is off', async () => {
      const { shareDocument } = await import('@/documentos/tools')
      const urls = []
      const shared = []
      const prev = { fetch: globalThis.fetch, nav: globalThis.navigator }
      globalThis.fetch = async (url) => {
        urls.push(String(url))
        return { ok: true, blob: async () => new Blob(['%PDF']) }
      }
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: {
          canShare: () => true,
          share: async (data) => shared.push(data),
        },
      })
      try {
        const base = {
          doctype: 'Sales Invoice',
          name: 'ACC-1',
          title: 'Factura ACC-1',
        }
        expect(await shareDocument({ ...base, letterhead: false })).toBe(
          'shared',
        )
        expect(await shareDocument(base)).toBe('shared')
      } finally {
        globalThis.fetch = prev.fetch
        Object.defineProperty(globalThis, 'navigator', {
          configurable: true,
          value: prev.nav,
        })
      }
      expect(urls[0]).toContain('no_letterhead=1')
      expect(urls[1]).not.toContain('no_letterhead')
      expect(shared[0].files[0].name).toBe('Factura ACC-1.pdf')
    })
  })
})

// Ediciones masivas (Shell D12): the selection state (toggle, range, page,
// limit, Esc, long press), the worker's sentences, and the bar's flow
// select → confirm → apply → «Deshacer».
describe('d12-masivo', () => {
  beforeAll(() => useStubs('d12-masivo'))

  let restoreTranslate
  beforeAll(() => {
    restoreTranslate = globalThis.__
    globalThis.__ = (msg) => msg
  })
  afterAll(() => {
    globalThis.__ = restoreTranslate
  })

  const flush = async () => {
    for (let i = 0; i < 5; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  describe('useSeleccion', () => {
    const rows = ['A', 'B', 'C', 'D', 'E']

    it('toggles, picks a shift-range and the whole page, and clears', () => {
      const sel = useSeleccion()
      expect(sel.active).toBe(false)
      sel.toggle('B', 1)
      expect(sel.active).toBe(true)
      expect(sel.count).toBe(1)
      sel.range(3, rows)
      expect(sel.names).toEqual(['B', 'C', 'D'])
      sel.toggle('C', 2)
      expect(sel.isSelected('C')).toBe(false)
      sel.allOnPage(rows)
      expect(sel.count).toBe(5)
      sel.allOnPage(rows) // all picked: unpicks the page
      expect(sel.count).toBe(0)
      expect(sel.active).toBe(true) // still in selection mode until cleared
      sel.clear()
      expect(sel.active).toBe(false)
      sel.dispose()
    })

    it('never holds more than the limit and says so', () => {
      const onLimit = vi.fn()
      const sel = useSeleccion({ max: 3, onLimit })
      sel.allOnPage(rows)
      expect(sel.names).toEqual(['A', 'B', 'C'])
      expect(onLimit).toHaveBeenCalledWith(3)
      sel.dispose()
    })

    it('prunes rows that left the list', () => {
      const sel = useSeleccion()
      sel.allOnPage(rows)
      sel.prune(['A', 'E', 'Z'])
      expect(sel.names).toEqual(['A', 'E'])
      sel.dispose()
    })

    it('Esc leaves selection mode, unless a sheet is open', async () => {
      const sel = useSeleccion()
      sel.toggle('A', 0)
      await nextTick()
      const dialog = document.createElement('div')
      dialog.setAttribute('role', 'dialog')
      document.body.appendChild(dialog)
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
      expect(sel.count).toBe(1)
      dialog.remove()
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
      expect(sel.active).toBe(false)
      sel.dispose()
    })

    it('a long touch press picks the row and swallows the click that follows', () => {
      vi.useFakeTimers()
      try {
        const sel = useSeleccion()
        const on = sel.press('B', 1)
        on.pointerdown({
          pointerType: 'touch',
          button: 0,
          clientX: 10,
          clientY: 10,
        })
        vi.advanceTimersByTime(LONG_PRESS_MS + 10)
        expect(sel.names).toEqual(['B'])
        const click = {
          preventDefault: vi.fn(),
          stopPropagation: vi.fn(),
          shiftKey: false,
        }
        expect(sel.onRowClick(click, 'B', 1, rows)).toBe(true)
        expect(click.preventDefault).toHaveBeenCalled()
        expect(sel.names).toEqual(['B']) // the swallowed click did not untoggle
        // while selecting, a tap toggles instead of opening the record
        expect(sel.onRowClick({ ...click }, 'C', 2, rows)).toBe(true)
        expect(sel.names).toEqual(['B', 'C'])
        // a scroll gesture is not a long press
        const other = sel.press('D', 3)
        other.pointerdown({
          pointerType: 'touch',
          button: 0,
          clientX: 0,
          clientY: 0,
        })
        other.pointermove({ clientX: 0, clientY: 40 })
        vi.advanceTimersByTime(LONG_PRESS_MS + 10)
        expect(sel.isSelected('D')).toBe(false)
        // the mouse never long-presses
        const mouse = sel.press('E', 4)
        mouse.pointerdown({
          pointerType: 'mouse',
          button: 0,
          clientX: 0,
          clientY: 0,
        })
        vi.advanceTimersByTime(LONG_PRESS_MS + 10)
        expect(sel.isSelected('E')).toBe(false)
        sel.dispose()
      } finally {
        vi.useRealTimers()
      }
    })

    it('outside selection mode a click opens the record', () => {
      const sel = useSeleccion()
      const click = { preventDefault: vi.fn(), stopPropagation: vi.fn() }
      expect(sel.onRowClick(click, 'A', 0, rows)).toBe(false)
      expect(click.preventDefault).not.toHaveBeenCalled()
      sel.dispose()
    })
  })

  describe('masivo words', () => {
    const words = { singular: 'Factura', plural: 'Facturas' }

    it('counts in the list’s words', () => {
      expect(cuantos(1, words)).toBe('1 factura')
      expect(cuantos(5, words)).toBe('5 facturas')
      expect(cuantos(2)).toBe('2 documentos')
    })

    it('confirms the exact action', () => {
      expect(
        confirmCopy('asignar', {
          ...words,
          count: 5,
          persona: 'Beto',
          horas: 24,
        }).title,
      ).toBe('Asignar 5 facturas a Beto')
      expect(
        confirmCopy('etiquetar', { ...words, count: 1, etiquetas: ['urgente'] })
          .title,
      ).toBe('Etiquetar 1 factura con «urgente»')
      const field = {
        label: 'Estado',
        fieldtype: 'Select',
        options: [{ value: 'Open', label: 'Abierta' }],
        solo_borrador: true,
      }
      const copy = confirmCopy('campo', {
        ...words,
        count: 3,
        campo: field,
        valor: 'Open',
      })
      expect(copy.title).toBe('Cambiar «Estado» a Abierta en 3 facturas')
      expect(copy.message).toMatch(/borradores/)
      expect(copy.confirm).toBe('Cambiar')
    })

    it('values in words, never raw', () => {
      expect(valueText({ fieldtype: 'Check' }, 1)).toBe('Sí')
      expect(valueText({ fieldtype: 'Data' }, '')).toBe('vacío')
      expect(valueText({ fieldtype: 'Date' }, '2026-10-20')).not.toMatch(
        /2026-10-20/,
      )
    })

    it('reports done, unchanged, refused and undone', () => {
      expect(doneText({ hechos: 5, rechazados: [] }, words)).toBe(
        'Listo: 5 facturas',
      )
      expect(
        doneText(
          { hechos: 3, rechazados: [{ name: 'X' }, { name: 'Y' }] },
          words,
        ),
      ).toBe('Listo: 3 facturas · 2 sin cambiar')
      expect(
        doneText({ hechos: 0, rechazados: [], sin_cambio: ['A'] }),
      ).toMatch(/ya estaban así/)
      expect(undoneText({ revertidos: 5, fallidos: [] }, words)).toBe(
        'Deshecho: 5 facturas',
      )
      expect(
        refusedRows([
          { name: 'ACC-1', titulo: 'Juan', motivo: 'Ya está confirmado' },
        ]),
      ).toEqual([
        {
          key: 'ACC-1',
          title: 'Juan',
          subtitle: 'Ya está confirmado',
          meta: 'ACC-1',
        },
      ])
    })

    it('builds the print and export links from the selection', () => {
      const pdf = new URL(
        printUrl('Sales Invoice', ['A', 'B'], 'Factura CFDI 4.0'),
        'http://x',
      )
      expect(pdf.pathname).toBe('/api/method/crm.api.masivo.imprimir')
      expect(JSON.parse(pdf.searchParams.get('nombres'))).toEqual(['A', 'B'])
      expect(pdf.searchParams.get('formato')).toBe('Factura CFDI 4.0')
      expect(
        new URL(
          printUrl('Note', ['A'], 'Standard'),
          'http://x',
        ).searchParams.has('formato'),
      ).toBe(false)
      expect(exportUrl('Note', ['A'])).toMatch(/crm\.api\.masivo\.exportar\?/)
    })

    it('orders the bar and only shows what the role allows', () => {
      const bar = barActions({
        acciones: [
          { clave: 'exportar' },
          { clave: 'asignar' },
          { clave: 'nuevo' },
        ],
      })
      expect(bar.map((a) => a.clave)).toEqual(['asignar', 'exportar'])
      expect(bar[0].icon).toBe('lucide-user-plus')
    })
  })

  describe('BulkBar', () => {
    let app, root
    function mount(props) {
      root = document.createElement('div')
      document.body.appendChild(root)
      const events = { done: [], clear: 0 }
      const bound = reactive(props)
      app = createApp({
        render: () =>
          h(BulkBar, {
            ...bound,
            onDone: (r) => events.done.push(r),
            onClear: () => (events.clear += 1),
          }),
      })
      app.mount(root)
      return events
    }
    const button = (label) =>
      [...document.querySelectorAll('button')].find(
        (b) =>
          b.textContent.trim() === label ||
          b.getAttribute('aria-label') === label ||
          b.dataset.row === label,
      )

    afterEach(() => {
      app?.unmount()
      root?.remove()
      state.calls = []
      state.replies = {}
      state.toasts = []
    })

    it('assigns after a confirm that names who and how many, then undoes', async () => {
      state.replies.opciones = {
        acciones: [{ clave: 'asignar', etiqueta: 'Asignar' }],
        deshacer_horas: 24,
      }
      state.replies.people = [{ user: 'beto@x', name: 'Beto' }]
      state.replies.aplicar = {
        hechos: 4,
        nombres: ['A', 'B', 'C', 'D'],
        sin_cambio: [],
        rechazados: [
          { name: 'E', titulo: 'Juan', motivo: 'No tienes permiso' },
        ],
        deshacer: 'masivo-abc',
      }
      state.replies.deshacer = { revertidos: 4, fallidos: [] }
      const events = mount({
        doctype: 'Sales Invoice',
        nombres: ['A', 'B', 'C', 'D', 'E'],
        singular: 'Factura',
        plural: 'Facturas',
      })
      await flush()
      button('Asignar').click()
      await flush()
      button('Beto').click()
      await flush()
      expect(document.body.textContent).toContain('Asignar 5 facturas a Beto')
      expect(state.calls.some(([m]) => m === 'aplicar')).toBe(false) // nothing before confirm
      document.querySelector('[data-testid="documentos-confirm"]').click()
      await flush()
      const [, args] = state.calls.find(([m]) => m === 'aplicar')
      expect(args.accion).toBe('asignar')
      expect(JSON.parse(args.nombres)).toHaveLength(5)
      expect(JSON.parse(args.datos)).toEqual({ usuarios: ['beto@x'] })
      expect(args.request_id).toMatch(/^masivo-/)
      const [kind, text, data] = state.toasts.at(-1)
      expect(kind).toBe('success')
      expect(text).toBe('Listo: 4 facturas · 1 sin cambiar')
      expect(data.action.label).toBe('Deshacer')
      // the refused one, in words
      expect(document.body.textContent).toContain('Juan · No tienes permiso')
      expect(events.clear).toBe(1)
      await data.action.onClick()
      await flush()
      expect(state.calls.at(-1)).toEqual(['deshacer', { token: 'masivo-abc' }])
      expect(state.toasts.at(-1)[1]).toBe('Deshecho: 4 facturas')
      expect(events.done.at(-1).deshecho).toBe(true)
    })

    it('says it when the role allows nothing', async () => {
      state.replies.opciones = { acciones: [] }
      mount({ doctype: 'Note', nombres: ['A'] })
      await flush()
      expect(document.body.textContent).toContain(
        'no puede cambiar estos documentos',
      )
    })
  })

  describe('the bar and the people picker at 305px', () => {
    it('uses one short word per action', () => {
      const acciones = [
        'asignar',
        'etiquetar',
        'campo',
        'imprimir',
        'exportar',
      ].map((clave) => ({ clave, etiqueta: clave }))
      expect(barActions({ acciones }).map((a) => a.short)).toEqual([
        'Asignar',
        'Etiqueta',
        'Cambiar',
        'Imprimir',
        'Excel',
      ])
    })
    it('leaves lab test users out of Asignar', () => {
      expect(
        visiblePeople([
          { user: 'a@x.mx', name: 'Beto Vendedor' },
          { user: 't@x.mx', name: '_Test' },
          { user: 't5@x.mx', name: "_Test'5" },
        ]).map((p) => p.name),
      ).toEqual(['Beto Vendedor'])
      expect(visiblePeople(null)).toEqual([])
    })
  })
})

// Scripts de usuario (Shell D12): words for the list and the confirms, the
// assistant's question, the numbered code view, and the page's flows: the
// switch always confirms, the engine-off banner, «¿Qué hace?», save with a
// confirm and the version stamp.
describe('d12-scripts', () => {
  beforeAll(() => useStubs('d12-scripts'))

  let restoreTranslate
  beforeAll(() => {
    restoreTranslate = globalThis.__
    globalThis.__ = (msg) => msg
  })
  afterAll(() => {
    globalThis.__ = restoreTranslate
  })

  const flush = async () => {
    for (let i = 0; i < 6; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  describe('scripts words', () => {
    it('says what a row applies to and who changed it, without ISO dates', () => {
      const text = rowSubtitle({
        aplica: 'Artículo · la lista del escritorio',
        modificado: '2025-06-15 20:12:49.663021',
        modificado_por: 'Marco Ponce',
      })
      expect(text).toMatch(
        /^Artículo · la lista del escritorio · Marco Ponce, /,
      )
      expect(text).not.toMatch(/2025-06-15/)
    })

    it('titles a script by what it applies to, its raw name as meta', () => {
      const script = {
        titulo: 'Sales Order-doco-storefront-fulfillment',
        aplica: 'Pedido de venta · el formulario del escritorio',
        modificado_por: 'Marco Ponce',
      }
      expect(rowTitle(script)).toBe(
        'Pedido de venta · el formulario del escritorio',
      )
      expect(rowSubtitle(script)).toBe(
        'Sales Order-doco-storefront-fulfillment · Marco Ponce',
      )
      const field = {
        ...script,
        titulo: 'RFC',
        campo: 'tax_id',
        aplica: 'Cliente · texto',
      }
      expect(rowTitle(field)).toBe('RFC')
      expect(rowSubtitle(field)).toBe('Cliente · texto · Marco Ponce')
    })

    it('confirms switching on with when it runs, and warns when the engine is off', () => {
      const row = {
        activo: false,
        cuando: 'Se ejecutará cada vez que un documento «Nota» se guarda.',
      }
      const on = toggleCopy(row, { tipo: 'cliente' })
      expect(on.title).toBe('¿Activar este script?')
      expect(on.message).toContain('Se ejecutará cada vez')
      expect(on.confirm).toBe('Activar')
      const off = toggleCopy({ ...row, activo: true }, { tipo: 'cliente' })
      expect(off.title).toBe('¿Apagar este script?')
      const engine = toggleCopy(row, { tipo: 'servidor', motorActivo: false })
      expect(engine.message).toMatch(/no se ejecutará/)
    })

    it('warns that saving an active script counts at once', () => {
      expect(saveCopy({ activo: true, cuando: 'Cada vez.' }).message).toMatch(
        /activo/,
      )
      expect(saveCopy({ activo: false }).message).toMatch(/no lo activa/)
    })

    it('says a code step is tried on real records before it saves, and pauses rather than turns off', () => {
      expect(TABS.map((t) => t.value)).toContain('codigo')
      const save = saveCopy({ tipo: 'codigo', activo: true })
      expect(save.confirm).toBe('Probar y guardar')
      expect(save.message).toMatch(/registros reales/)
      const row = { activo: true, cuando: 'Corre cada lunes 09:00.' }
      expect(toggleCopy(row, { tipo: 'codigo' }).title).toBe(
        '¿Pausar este paso de código?',
      )
      const on = toggleCopy({ ...row, activo: false }, { tipo: 'codigo' })
      expect(on.confirm).toBe('Encender')
      expect(on.message).toContain('cada lunes')
    })

    it('asks the assistant in plain words with the code, cut when very long', () => {
      const prompt = explainPrompt({
        name: 'bulk_add',
        aplica: 'Artículo · la lista del escritorio',
        activo: true,
        lenguaje: 'javascript',
        codigo: 'frappe.listview_settings["Item"] = {}',
      })
      expect(
        prompt.startsWith(
          'Explica en palabras sencillas qué hace este script y cuándo se ejecuta.',
        ),
      ).toBe(true)
      expect(prompt).toContain('```javascript\nfrappe.listview_settings')
      const long = explainPrompt({ codigo: 'x'.repeat(MAX_EXPLAIN_CODE + 50) })
      expect(long).toContain('solo el principio')
      expect(long.length).toBeLessThan(MAX_EXPLAIN_CODE + 400)
    })

    it('numbers the code lines', () => {
      expect(numberedLines('a\nb\n')).toEqual([
        { n: 1, text: 'a' },
        { n: 2, text: 'b' },
      ])
      expect(numberedLines('')).toEqual([])
    })
  })

  describe('Scripts page', () => {
    let app, root
    function mount() {
      root = document.createElement('div')
      document.body.appendChild(root)
      app = createApp({ render: () => h(Scripts) })
      app.mount(root)
    }
    const byText = (text) =>
      [...document.querySelectorAll('button')].find(
        (b) =>
          b.textContent.trim() === text ||
          b.getAttribute('aria-label') === text,
      )
    afterEach(() => {
      app?.unmount()
      root?.remove()
      state2.calls = []
      state2.replies = {}
      state2.toasts = []
      state2.asked = []
      state2.query = {}
    })

    const row = {
      name: 'bulk_add_or_update_item_price',
      titulo: 'bulk_add_or_update_item_price',
      aplica: 'Artículo · la lista del escritorio',
      cuando:
        'Se ejecutará cada vez que alguien abra la lista de «Artículo» en el escritorio.',
      activo: false,
      modificado: '2025-06-15 20:11:47',
      modificado_por: 'Marco Ponce',
    }
    const detail = {
      ...row,
      tipo: 'cliente',
      lenguaje: 'javascript',
      codigo: 'line one\nline two\n',
      puede_editar: true,
      versiones: [
        {
          quien: 'Marco Ponce',
          cuando: '2025-06-15 20:11:47',
          texto: 'Creado',
          diff: [],
        },
      ],
    }

    it('switching on asks first, says when it runs, then saves', async () => {
      state2.replies.lista = {
        filas: [row],
        total: 1,
        hay_mas: false,
        puede_editar: true,
        puede_crear: true,
      }
      state2.replies.activar = { ...detail, activo: true }
      mount()
      await flush()
      expect(state2.calls[0]).toEqual([
        'lista',
        { tipo: 'cliente', inicio: 0, limite: 50 },
      ])
      document.querySelector('[data-ajustes-switch]').click()
      await flush()
      expect(state2.calls.some(([m]) => m === 'activar')).toBe(false)
      expect(document.body.textContent).toContain('¿Activar este script?')
      expect(document.body.textContent).toContain('abra la lista de «Artículo»')
      document.querySelector('[data-testid="documentos-confirm"]').click()
      await flush()
      const [, args] = state2.calls.find(([m]) => m === 'activar')
      expect(args).toMatchObject({ tipo: 'cliente', name: row.name, activo: 1 })
      expect(state2.toasts.at(-1)).toEqual(['success', 'Activado.'])
    })

    it('opens a script: numbered code, «¿Qué hace?» asks the assistant, save confirms', async () => {
      state2.replies.lista = {
        filas: [row],
        total: 1,
        hay_mas: false,
        puede_editar: true,
      }
      state2.replies.ver = detail
      state2.replies.guardar = {
        ...detail,
        codigo: 'line one\nline 2\n',
        versiones: [
          {
            quien: 'Tú',
            cuando: '2026-10-18 17:00:00',
            texto: 'Código: +1 −1 líneas',
            diff: ['-line two', '+line 2'],
          },
          ...detail.versiones,
        ],
      }
      mount()
      await flush()
      document
        .querySelector('[data-row="Artículo · la lista del escritorio"]')
        .click()
      await flush()
      const code = document.querySelector('[data-testid="scripts-code"]')
      expect(code.textContent).toContain('1line one')
      expect(code.textContent).toContain('2line two')
      byText('¿Qué hace?').click()
      await flush()
      expect(state2.asked[0].send).toBe(true)
      expect(state2.asked[0].text).toContain('qué hace este script')
      expect(state2.asked[0].text).toContain('line two')

      document.querySelector('[data-testid="scripts-edit"]').click()
      await flush()
      const editor = document.querySelector('[data-testid="scripts-editor"]')
      editor.value = 'line one\nline 2\n'
      editor.dispatchEvent(new Event('input'))
      await flush()
      document.querySelector('[data-testid="scripts-save"]').click()
      await flush()
      expect(state2.calls.some(([m]) => m === 'guardar')).toBe(false)
      expect(document.body.textContent).toContain('¿Guardar los cambios?')
      document.querySelector('[data-testid="documentos-confirm"]').click()
      await flush()
      const [, args] = state2.calls.find(([m]) => m === 'guardar')
      expect(args).toMatchObject({
        tipo: 'cliente',
        name: row.name,
        codigo: 'line one\nline 2\n',
        modificado: row.modificado,
      })
      expect(document.body.textContent).toContain('Código: +1 −1 líneas')
    })

    it('shows the engine-off banner on Servidor', async () => {
      state2.replies.lista = (args) =>
        args.tipo === 'servidor'
          ? {
              filas: [],
              total: 0,
              hay_mas: false,
              motor_activo: false,
              nota: 'En este sitio los scripts de servidor están apagados; ninguno se ejecuta.',
            }
          : { filas: [], total: 0, hay_mas: false }
      mount()
      await flush()
      document.querySelector('[data-tab="servidor"]').click()
      await flush()
      expect(
        document.querySelector('[data-testid="scripts-engine-off"]')
          .textContent,
      ).toContain('ninguno se ejecuta')
      expect(document.body.textContent).toContain('No hay scripts de servidor')
    })

    it('a worker who is not the owner sees why, not a list', async () => {
      state2.replies.lista = Object.assign(
        new Error(
          'Solo el dueño o quien administra el sistema puede ver y cambiar los scripts.',
        ),
        { exc_type: 'PermissionError' },
      )
      mount()
      await flush()
      expect(
        document.querySelector('[data-empty="denied"]').textContent,
      ).toContain('Solo el dueño')
    })
  })
})

describe('automationWorkspace', () => {
  beforeAll(() => useStubs('automationWorkspace'))

  let app, root

  const leave = vi.fn()

  beforeEach(() =>
    vi.stubGlobal('location', { ...window.location, replace: leave }),
  )

  afterEach(() => {
    app?.unmount()
    root?.remove()
    state3.call.mockReset()
    state3.replace.mockReset()
    leave.mockReset()
    state3.query = {}
    vi.unstubAllGlobals()
  })

  async function mount() {
    root = document.createElement('div')
    document.body.append(root)
    app = createApp({ render: () => h(AutomationWorkspace) })
    app.config.globalProperties.__ = (text) => text
    app.mount(root)
    await settle()
  }

  async function settle() {
    for (let i = 0; i < 4; i++) {
      await Promise.resolve()
      await nextTick()
    }
  }

  const button = (label) =>
    [...root.querySelectorAll('button')].find(
      (node) => node.textContent.trim() === label,
    )

  // The router opens the workspace before this page mounts; the page is the guard.
  describe('the automation workspace guard', () => {
    it('opens the workspace when its own read finds it, keeping the deal’s source and return', async () => {
      state3.query = {
        reference_doctype: 'CRM Deal',
        reference_name: 'DEAL-1',
        return_to: '/crm/deals?owner=me#offers',
      }
      state3.call.mockResolvedValue({
        available: true,
        reference: { doctype: 'CRM Deal', name: 'DEAL-1' },
        workspace_url: '/desk/automatizaciones?dept=sales&crm_name=DEAL-1',
      })
      await mount()
      expect(state3.call).toHaveBeenCalledExactlyOnceWith(
        'crm.api.automation_workspace.get_context',
        state3.query,
      )
      expect(leave).toHaveBeenCalledWith(
        '/desk/automatizaciones?dept=sales&crm_name=DEAL-1',
      )
    })
    it('says why when the workspace is not installed, with one way back and no steps', async () => {
      state3.call.mockResolvedValue({
        available: false,
        reason: 'not_installed',
      })
      await mount()
      expect(state3.call.mock.calls[0][1].return_to).toBe('/crm/ventas')
      expect(root.textContent).toContain(
        'The automation workspace is not installed on this site.',
      )
      expect(root.textContent).not.toContain('continue managing sales')
      expect(root.textContent).not.toContain('Choose a sales recipe')
      expect(root.querySelectorAll('button')).toHaveLength(1)
      button('Go back').click()
      expect(state3.replace).toHaveBeenCalledWith({ name: 'Ventas' })
      expect(leave).not.toHaveBeenCalled()
    })
    it('says who finishes the setup while it is still being set up', async () => {
      state3.call.mockResolvedValue({
        available: false,
        reason: 'migration_required',
      })
      await mount()
      expect(root.textContent).toContain('Ask your administrator or support')
    })
    it('a refusal says why, with the way back instead of a retry', async () => {
      state3.call.mockRejectedValue(
        Object.assign(new Error('forbidden'), {
          exc_type: 'PermissionError',
          messages: ['A sales manager must configure sales automations.'],
        }),
      )
      await mount()
      expect(
        root.querySelector('[data-pane-state="denied"]').textContent,
      ).toContain('A sales manager must configure sales automations.')
      expect(button('Go back')).toBeTruthy()
      expect(button('Retry')).toBeUndefined()
    })
    it('retains a retry action after outage, and opens the workspace once it answers', async () => {
      state3.call.mockRejectedValue(new Error('Service unavailable'))
      await mount()
      expect(root.querySelector('[role="alert"]').textContent).toContain(
        'Service unavailable',
      )
      state3.call.mockResolvedValue({
        available: true,
        workspace_url: '/desk/automatizaciones?dept=sales',
      })
      button('Retry').click()
      await settle()
      expect(leave).toHaveBeenCalledWith('/desk/automatizaciones?dept=sales')
    })
    it('draws the guard from the router’s read, asking nothing again', async () => {
      state3.call.mockResolvedValue({
        available: false,
        reason: 'not_installed',
      })
      await readWorkspace(
        { fullPath: '/automations', query: {} },
        '/crm/disparadores',
      )
      state3.call.mockClear()
      await mount()
      expect(state3.call).not.toHaveBeenCalled()
      expect(root.textContent).toContain('not installed')
    })
    it('a retry after the router’s failed read asks with the router’s way back', async () => {
      state3.call.mockRejectedValue(new Error('Service unavailable'))
      await readWorkspace(
        { fullPath: '/automations', query: {} },
        '/crm/disparadores',
      )
      state3.call.mockClear()
      await mount()
      expect(state3.call).not.toHaveBeenCalled()
      expect(root.querySelector('[role="alert"]').textContent).toContain(
        'Service unavailable',
      )
      state3.call.mockResolvedValue({
        available: true,
        workspace_url: '/desk/automatizaciones?dept=sales',
      })
      button('Retry').click()
      await settle()
      expect(state3.call).toHaveBeenCalledExactlyOnceWith(
        'crm.api.automation_workspace.get_context',
        expect.objectContaining({ return_to: '/crm/disparadores' }),
      )
      expect(leave).toHaveBeenCalledWith('/desk/automatizaciones?dept=sales')
    })
    it('rejects an incomplete or external workspace destination', async () => {
      state3.call.mockResolvedValue({
        available: true,
        workspace_url: 'https://evil.invalid/',
      })
      await mount()
      expect(root.querySelector('[role="alert"]').textContent).toContain(
        'incomplete',
      )
      expect(leave).not.toHaveBeenCalled()
    })
  })
})
