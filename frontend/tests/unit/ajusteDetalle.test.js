import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { createApp, h, nextTick } from 'vue'
import ItemsCards from '@/components/documentos/ItemsCards.vue'
import {
  ajusteOrigin,
  readCycleNote,
  readMotivo,
} from '@/components/documentos/inventario/ajusteOrigen'
import stock from '@/documentos/profiles/stock_reconciliation'
import CampoSheet from '@/components/scripts/CampoSheet.vue'
import WebhookSheet from '@/components/automatizaciones/WebhookSheet.vue'
import AprobacionSheet from '@/components/automatizaciones/AprobacionSheet.vue'
import {
  aflojaAjustes,
  estadoDe,
  lineasDiff,
  quienYPorDonde,
  VISTAS,
} from '@/components/cambios/cambios'
import CambiosSistema from '@/pages/CambiosSistema.vue'
import { useStubs } from './helpers/mockSwitch.js'

vi.mock('vue-router', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      ajusteDetalle: () => ({
        RouterLink: { props: ['to'], template: '<a><slot /></a>' },
      }),
      cambiosSistema: () => ({
        useRoute: () => ({ query: state2.query }),
        useRouter: () => ({ replace: ({ query }) => (state2.query = query) }),
        RouterLink: { render: () => null },
      }),
    },
    importOriginal,
  ),
)

const state = vi.hoisted(() => ({ calls: [], replies: {}, toasts: [] }))

vi.mock('frappe-ui', async () => {
  const base = await (
    await import('./helpers/frappeUi.js')
  ).frappeUi(['call', 'toast'])
  return (await import('./helpers/mockSwitch.js')).switchable(
    {
      cambiosSheets: () => ({
        call: async (url, args) => {
          const method = url.split('.').pop()
          state.calls.push([method, args])
          const reply = state.replies[method]
          if (reply instanceof Error) throw reply
          return typeof reply === 'function' ? reply(args) : reply
        },
        toast: {
          success: (text) => state.toasts.push(['success', text]),
          error: (text) => state.toasts.push(['error', text]),
        },
      }),
      cambiosSistema: () => ({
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
    },
    () => base,
  )
})

vi.mock('@/components/ui', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      cambiosSheets: async () => {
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
          Field: {
            props: ['modelValue', 'label', 'type', 'options'],
            emits: ['update:modelValue'],
            setup:
              (props, { emit }) =>
              () =>
                h('input', {
                  'data-field': props.label,
                  value: props.modelValue ?? '',
                  onInput: (e) => emit('update:modelValue', e.target.value),
                }),
          },
        }
      },
      cambiosSistema: async () => {
        const { h } = await import('vue')
        const pass =
          (tag) =>
          (props, { slots }) =>
          () =>
            h(tag, slots.default?.())
        return {
          AppBar: { render: () => null },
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
          EmptyState: {
            props: ['title', 'message', 'state'],
            setup: (props) => () =>
              h('div', { 'data-empty': '' }, [props.title]),
          },
          FilterChips: { render: () => null },
          ListGroup: { setup: pass('ul') },
          ListRow: {
            props: ['title', 'subtitle', 'icon'],
            setup:
              (props, { attrs }) =>
              () =>
                h(
                  attrs.onClick ? 'button' : 'div',
                  { 'data-row': props.title, onClick: attrs.onClick },
                  [props.title, props.subtitle ? ` · ${props.subtitle}` : ''],
                ),
          },
          Segmented: {
            props: ['modelValue', 'options'],
            emits: ['update:modelValue'],
            setup:
              (props, { emit }) =>
              () =>
                h(
                  'div',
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
          StatusChip: {
            props: ['label', 'tone'],
            setup: (props) => () =>
              h('span', { 'data-chip': props.tone }, props.label),
          },
        }
      },
    },
    importOriginal,
  ),
)

vi.mock('@/components/ajustes/AjustesLink.vue', async () => {
  const { h } = await import('vue')
  return {
    default: {
      props: ['modelValue', 'label'],
      emits: ['update:modelValue'],
      setup:
        (props, { emit }) =>
        () =>
          h('input', {
            'data-field': props.label,
            value: props.modelValue,
            onInput: (e) => emit('update:modelValue', e.target.value),
          }),
    },
  }
})

vi.mock('@/components/ajustes/AjustesSwitch.vue', async () => {
  const { h } = await import('vue')
  return {
    default: {
      props: ['modelValue', 'label'],
      emits: ['update:modelValue'],
      setup:
        (props, { emit }) =>
        () =>
          h('input', {
            type: 'checkbox',
            'data-switch': props.label,
            checked: props.modelValue,
            onChange: (e) => emit('update:modelValue', e.target.checked),
          }),
    },
  }
})

const state2 = vi.hoisted(() => ({
  calls: [],
  replies: {},
  toasts: [],
  query: {},
}))

vi.mock('@/composables/breakpoint', async () => {
  const { ref } = await import('vue')
  return { isMobile: ref(false) }
})

// Ajustes de inventario en la ficha: a row says what the count found and what it
// moved («Antes 10 pzas · ahora 7 pzas · Diferencia −3 pzas», «−$300.00») instead
// of a sale's qty × price, and the record says at a glance how it was made («Cómo
// se hizo»): who created it, from which cycle count, its Motivo and its store —
// read from Actividad, never invented.
describe('ajusteDetalle', () => {
  beforeAll(() => useStubs('ajusteDetalle'))

  const CYCLE_NOTE =
    'Ajuste por conteo cíclico · tarea CC-260929-CONTEO-CENTRO-0033 · fila u2fo0f9f8v · sistema 10.0 → contado 7.0 · verificó Jennifer Corona'

  const COUNT_ROW = {
    name: 'row1',
    item_code: 'IPN007542',
    item_name: 'Pantalla iPhone 13 PRO MAX INCELL',
    qty: 7,
    uom: 'Nos',
    stock_uom: 'Nos',
    rate: 100,
    amount: 700,
    warehouse: 'W3TEST-Conteo Auto - GD',
    current_qty: 10,
    quantity_difference: -3,
    amount_difference: -300,
  }

  const SALE_ROW = {
    name: 'row2',
    item_code: 'IPN000001',
    item_name: 'Concha',
    qty: 1,
    uom: 'Nos',
    stock_uom: 'Nos',
    rate: 650,
    amount: 650,
  }

  function record(overrides = {}) {
    return {
      doctype: 'Stock Reconciliation',
      name: 'MAT-RECO-2026-00052',
      label: 'Stock Reconciliation',
      doc: {
        purpose: 'Stock Reconciliation',
        set_warehouse: null,
        docstatus: 1,
      },
      header: {
        title: '',
        number: 'MAT-RECO-2026-00052',
        random_name: false,
        status: 'Submitted',
        docstatus: 1,
        amount: -300,
        currency: null,
        date: '2026-09-29',
      },
      items: { fieldname: 'items', label: 'Productos', rows: [COUNT_ROW] },
      activity: {
        events: [
          {
            kind: 'comment',
            at: '2026-09-29 00:15:46',
            who: 'Administrator',
            text: CYCLE_NOTE,
          },
          { kind: 'create', at: '2026-09-29 00:15:45', who: 'Administrator' },
        ],
        assigned: [],
        attachments: [],
      },
      ...overrides,
    }
  }

  let app

  let root

  function mountCards(items) {
    root = document.createElement('div')
    document.body.appendChild(root)
    app = createApp(ItemsCards, { items, currency: 'MXN' })
    app.mount(root)
  }

  function text(testid) {
    return (
      root.querySelector(`[data-testid="${testid}"]`)?.textContent.trim() || ''
    )
  }

  afterEach(() => {
    app?.unmount()
    root?.remove()
  })

  describe('Ajuste rows: antes, ahora y la diferencia', () => {
    it('says what the count found and what it left, never «qty × price»', async () => {
      mountCards({ rows: [COUNT_ROW] })
      await nextTick()
      expect(text('documentos-item-cantidad')).toBe(
        'Antes 10 pzas · ahora 7 pzas',
      )
      expect(text('documentos-item-diferencia')).toBe('Diferencia −3 pzas')
      // The amount that moved is the difference, signed and in red (stock went down).
      expect(text('documentos-item-monto')).toBe('−$300.00')
      expect(
        root.querySelector('[data-testid="documentos-item-monto"]').className,
      ).toContain('text-ink-red-7')
    })

    it('keeps a sale row as qty × price', async () => {
      mountCards({ rows: [SALE_ROW] })
      await nextTick()
      expect(text('documentos-item-cantidad')).toBe('1 pza × $650.00')
      expect(text('documentos-item-diferencia')).toBe('')
      expect(text('documentos-item-monto')).toBe('$650.00')
    })

    it('names the store on each row when one count moves several', async () => {
      mountCards({
        rows: [
          COUNT_ROW,
          { ...COUNT_ROW, name: 'row3', warehouse: 'Centro - GD' },
        ],
      })
      await nextTick()
      expect(text('documentos-item-diferencia')).toBe(
        'Diferencia −3 pzas · W3TEST-Conteo Auto',
      )
    })

    it('says «Sin diferencia» when the count left the quantity alone', async () => {
      mountCards({
        rows: [
          {
            ...COUNT_ROW,
            quantity_difference: 0,
            amount_difference: 0,
            qty: 10,
          },
        ],
      })
      await nextTick()
      expect(text('documentos-item-diferencia')).toBe('Sin diferencia')
      expect(text('documentos-item-monto')).toBe('')
    })
  })

  describe('Cómo se hizo', () => {
    it('reads the Escáner cycle-count note', () => {
      expect(readCycleNote(CYCLE_NOTE)).toEqual({
        task: 'CC-260929-CONTEO-CENTRO-0033',
        quantity: 'sistema 10.0 → contado 7.0',
        verified: 'verificó Jennifer Corona',
      })
      expect(readCycleNote('Motivo: Conteo físico')).toBeNull()
      expect(readCycleNote('')).toBeNull()
    })

    it('reads the Motivo a Producto adjustment leaves', () => {
      expect(readMotivo('Motivo: Conteo físico · se cayó')).toBe(
        'Conteo físico · se cayó',
      )
      expect(readMotivo('Motivo: Dañado')).toBe('Dañado')
      expect(readMotivo(CYCLE_NOTE)).toBe('')
      expect(readMotivo('Una nota cualquiera')).toBe('')
    })

    it('shows who created it, the count, its task, the Motivo and the store', () => {
      const rows = ajusteOrigin(record())
      const byKey = Object.fromEntries(rows.map((row) => [row.key, row]))
      expect(byKey.creado.value).toBe('Administrator')
      expect(byKey.creado.detail).toContain('29 sep')
      expect(byKey.origen.value).toBe('Conteo cíclico (Escáner)')
      expect(byKey.origen.detail).toBe(
        'sistema 10.0 → contado 7.0 · verificó Jennifer Corona',
      )
      expect(byKey.tarea.value).toBe('CC-260929-CONTEO-CENTRO-0033')
      expect(byKey.tarea.to).toBe(
        '/app/mercado-cycle-count-task/CC-260929-CONTEO-CENTRO-0033',
      )
      // No Motivo note on this one: it says so instead of inventing a reason.
      expect(byKey.motivo.value).toBe('Sin motivo registrado')
      // The header does not name a store, so the row store is the record's.
      expect(byKey.bodega.value).toBe('W3TEST-Conteo Auto')
    })

    it('does not repeat a store the header already names', () => {
      const doc = {
        ...record(),
        doc: { ...record().doc, set_warehouse: 'Centro - GD' },
      }
      const rows = ajusteOrigin(doc)
      expect(rows.find((row) => row.key === 'bodega')).toBeUndefined()
    })

    it('shows an old adjustment with no notes as «Sin registro», not as a guess', () => {
      const old = record()
      old.activity.events = [
        { kind: 'create', at: '2026-10-06 10:13:48', who: 'Jennifer Corona' },
      ]
      const rows = ajusteOrigin(old)
      const byKey = Object.fromEntries(rows.map((row) => [row.key, row]))
      expect(byKey.creado.value).toBe('Jennifer Corona')
      expect(byKey.origen.value).toBe('Sin registro en el ajuste')
      expect(byKey.origen.muted).toBe(true)
      expect(byKey.tarea).toBeUndefined()
      expect(byKey.motivo.value).toBe('Sin motivo registrado')
    })

    it('shows the Motivo and any other comment as a note', () => {
      const withNotes = record()
      withNotes.activity.events = [
        {
          kind: 'comment',
          at: '2026-10-06 10:13:49',
          who: 'Jennifer Corona',
          text: 'Motivo: Conteo físico',
        },
        {
          kind: 'comment',
          at: '2026-10-06 10:14:00',
          who: 'Marco',
          text: 'Revisar la segunda fila',
        },
        { kind: 'create', at: '2026-10-06 10:13:48', who: 'Jennifer Corona' },
      ]
      const byKey = Object.fromEntries(
        ajusteOrigin(withNotes).map((row) => [row.key, row]),
      )
      expect(byKey.motivo.value).toBe('Conteo físico')
      expect(byKey.nota.value).toBe('Revisar la segunda fila')
      // No cycle-count note: the Motivo does not become the origin.
      expect(byKey.origen.value).toBe('Sin registro en el ajuste')
    })
  })

  describe('la ficha del Ajuste', () => {
    it('titles the record by the store its rows moved', () => {
      const view = stock.header(record())
      expect(view.title).toBe('W3TEST-Conteo Auto')
      expect(view.kind).toBe('Ajuste')
    })

    it('shows the movement as the amount, signed', () => {
      expect(stock.header(record()).amount).toBe('−$300.00')
      const up = stock.header({
        ...record(),
        header: { ...record().header, amount: 70 },
      })
      expect(up.amount).toBe('+$70.00')
    })

    it('offers «Cómo se hizo» on the record', async () => {
      const panel = stock.panels.find((entry) => entry.key === 'origen')
      expect(panel.at).toBe('hero')
      const loaded = await panel.load()
      expect(loaded.default).toBeTruthy()
    })
  })
})

// The owner's configuration sheets that save through Cambios del sistema: a
// custom field (new, edit, remove), one property of any field, a webhook
// (picked fields, a fixed address, the secret typed only here) and the
// Aprobaciones designer (states, steps, its preview).
describe('cambiosSheets', () => {
  beforeAll(() => useStubs('cambiosSheets'))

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

  let app = null

  let root = null

  function mount(component, props) {
    root = document.createElement('div')
    document.body.appendChild(root)
    app = createApp({ render: () => h(component, { open: true, ...props }) })
    app.mount(root)
    return root
  }

  function type(el, label, value) {
    const input = el.querySelector(`[data-field="${label}"]`)
    input.value = value
    input.dispatchEvent(new Event('input'))
  }

  function lastCall(method) {
    return [...state.calls].reverse().find(([m]) => m === method)?.[1]
  }

  afterEach(() => {
    app?.unmount()
    root?.remove()
    app = null
    state.calls = []
    state.replies = {}
    state.toasts = []
  })

  describe('CampoSheet', () => {
    it('adds a field of the owners own, after the one they pick', async () => {
      state.replies.opciones_campo = {
        campos: [{ fieldname: 'item_name', label: 'Nombre', valores: {} }],
        propiedades: [],
      }
      state.replies.crear_campo = {
        name: 'Item-custom_color',
        cambio: 'CAMBIO-00001',
      }
      const el = mount(CampoSheet, { modo: 'crear' })
      type(el, 'Tipo de documento', 'Item')
      await flush()
      type(el, 'Nombre del campo', 'Color')
      type(el, 'Después de', 'item_name')
      await flush()
      el.querySelector('[data-campo-guardar]').click()
      await flush()
      expect(JSON.parse(lastCall('crear_campo').datos)).toMatchObject({
        doctype: 'Item',
        etiqueta: 'Color',
        tipo: 'Data',
        despues_de: 'item_name',
        obligatorio: 0,
      })
      expect(state.toasts[0][1]).toContain('Cambios del sistema')
    })

    it('edits a custom field and removes it in two taps', async () => {
      state.replies.editar_campo = { name: 'Item-custom_color' }
      state.replies.borrar_campo = { ok: true }
      const campo = {
        name: 'Item-custom_color',
        titulo: 'Color',
        propiedades: [{ campo: 'hidden', valor: '1' }],
      }
      const el = mount(CampoSheet, { modo: 'editar', campo })
      await flush()
      expect(el.querySelector('[data-switch="Oculto"]').checked).toBe(true)
      type(el, 'Nombre del campo', 'Color del equipo')
      el.querySelector('[data-campo-guardar]').click()
      await flush()
      expect(JSON.parse(lastCall('editar_campo').cambios)).toMatchObject({
        etiqueta: 'Color del equipo',
        oculto: 1,
      })
    })

    it('removing asks twice', async () => {
      state.replies.borrar_campo = { ok: true }
      const el = mount(CampoSheet, {
        modo: 'editar',
        campo: { name: 'Item-custom_color', titulo: 'Color', propiedades: [] },
      })
      await flush()
      el.querySelector('[data-campo-borrar]').click()
      await flush()
      expect(lastCall('borrar_campo')).toBeUndefined()
      el.querySelector('[data-campo-borrar]').click()
      await flush()
      expect(lastCall('borrar_campo')).toEqual({ name: 'Item-custom_color' })
    })

    it('adjusts one property of any field', async () => {
      state.replies.opciones_campo = {
        campos: [
          {
            fieldname: 'description',
            label: 'Descripción',
            valores: { hidden: 0 },
          },
        ],
        propiedades: [{ propiedad: 'hidden', label: 'Oculto', tipo: 'Check' }],
      }
      state.replies.cambiar_propiedad = { ok: true, cambio: 'CAMBIO-00002' }
      const el = mount(CampoSheet, { modo: 'propiedad' })
      type(el, 'Tipo de documento', 'Item')
      await flush()
      type(el, 'Campo', 'description')
      type(el, 'Qué cambia', 'hidden')
      await flush()
      const box = el.querySelector('[data-switch="Valor"]')
      box.checked = true
      box.dispatchEvent(new Event('change'))
      await flush()
      el.querySelector('[data-campo-guardar]').click()
      await flush()
      expect(lastCall('cambiar_propiedad')).toEqual({
        doctype: 'Item',
        campo: 'description',
        propiedad: 'hidden',
        valor: 1,
      })
    })
  })

  describe('WebhookSheet', () => {
    it('builds a webhook from picks, previews it and sends the secret apart', async () => {
      state.replies.tipos = [{ doctype: 'Sales Invoice', label: 'Factura' }]
      state.replies.opciones_webhook = {
        eventos: [{ value: 'on_submit', label: 'Al confirmar' }],
        campos: [
          { fieldname: 'name', label: 'Número' },
          { fieldname: 'grand_total', label: 'Total' },
        ],
        condiciones: [],
      }
      state.replies.probar_webhook = {
        registro: 'Ana',
        datos: { name: 'SINV-1' },
      }
      state.replies.guardar_webhook = { name: 'WH-1' }
      state.replies.secreto_webhook = { name: 'WH-1' }
      const el = mount(WebhookSheet, {})
      await flush()
      type(el, 'Documento', 'Sales Invoice')
      await flush()
      ;[...el.querySelectorAll('button')]
        .find((b) => b.textContent.trim() === 'Al confirmar')
        .click()
      ;[...el.querySelectorAll('button')]
        .find((b) => b.textContent.trim() === 'Total')
        .click()
      type(el, 'Dirección (https://…)', 'https://hooks.ejemplo.com/ventas')
      type(el, 'Clave para firmar', 's3cr3t')
      await flush()
      el.querySelector('[data-probar-webhook]').click()
      await flush()
      expect(el.querySelector('[data-webhook-preview]').textContent).toContain(
        'SINV-1',
      )
      el.querySelector('[data-guardar-webhook]').click()
      await flush()
      const datos = JSON.parse(lastCall('guardar_webhook').datos)
      expect(datos).toEqual({
        doctype: 'Sales Invoice',
        evento: 'on_submit',
        url: 'https://hooks.ejemplo.com/ventas',
        campos: ['grand_total'],
        condicion: null,
      })
      expect(JSON.stringify(datos)).not.toContain('s3cr3t')
      expect(lastCall('secreto_webhook')).toMatchObject({
        name: 'WH-1',
        secreto: 's3cr3t',
      })
    })
  })

  describe('AprobacionSheet', () => {
    it('designs states and steps from pickers and previews who moves what', async () => {
      state.replies.tipos = [
        { doctype: 'Purchase Order', label: 'Orden de compra' },
      ]
      state.replies.opciones_aprobacion = {
        roles: [{ role: 'Purchase Manager', label: 'Gerente de compras' }],
        condiciones: [],
        confirmable: true,
        datos: null,
        flujo: null,
      }
      state.replies.probar_aprobacion = {
        por_rol: [
          {
            rol: 'Gerente de compras',
            pasos: ['Aprobar (Por aprobar → Aprobada)'],
          },
        ],
        documentos: [
          {
            estado: 'Por aprobar',
            texto: '12 órdenes de compra quedarían en «Por aprobar»',
          },
        ],
      }
      state.replies.guardar_aprobacion = { flujo: 'Aprobación de órdenes' }
      const el = mount(AprobacionSheet, {})
      await flush()
      type(el, 'Documento', 'Purchase Order')
      await flush()
      const estados = el.querySelectorAll('[data-field="Estado"]')
      estados[0].value = 'Por aprobar'
      estados[0].dispatchEvent(new Event('input'))
      estados[1].value = 'Aprobada'
      estados[1].dispatchEvent(new Event('input'))
      for (const input of el.querySelectorAll('[data-field="Lo cambia"]')) {
        input.value = 'Purchase Manager'
        input.dispatchEvent(new Event('input'))
      }
      type(el, 'De', 'Por aprobar')
      type(el, 'Acción', 'Aprobar')
      type(el, 'A', 'Aprobada')
      type(el, 'Lo hace', 'Purchase Manager')
      await flush()
      ;[...el.querySelectorAll('button')]
        .find((b) => b.textContent.trim() === 'Probar')
        .click()
      await flush()
      expect(
        el.querySelector('[data-aprobacion-preview]').textContent,
      ).toContain('12 órdenes')
      el.querySelector('[data-guardar-aprobacion]').click()
      await flush()
      const datos = JSON.parse(lastCall('guardar_aprobacion').datos)
      expect(datos.estados.map((s) => s.nombre)).toEqual([
        'Por aprobar',
        'Aprobada',
      ])
      expect(datos.transiciones[0]).toMatchObject({
        de: 'Por aprobar',
        accion: 'Aprobar',
        a: 'Aprobada',
        rol: 'Purchase Manager',
        condicion: null,
      })
    })
  })
})

// Ajustes › Cambios del sistema (doco cambios): the words of a change (who and
// through what door, its state, its diff), which settings need the owner's
// signature, and the screen: the list, a change's detail with «Deshacer» and
// «Probar otra vez», the review queue and the destinations.
describe('cambiosSistema', () => {
  beforeAll(() => useStubs('cambiosSistema'))

  const flush = async () => {
    for (let i = 0; i < 6; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  let app = null

  let root = null

  function mount() {
    root = document.createElement('div')
    document.body.appendChild(root)
    app = createApp({ render: () => h(CambiosSistema) })
    app.mount(root)
    return root
  }

  afterEach(() => {
    app?.unmount()
    root?.remove()
    app = null
    state2.calls = []
    state2.replies = {}
    state2.toasts = []
    state2.query = {}
  })

  describe('cambios words', () => {
    it('says who and through which door, never a login or a key', () => {
      expect(quienYPorDonde({ canal: 'chat', quien: 'Ana López' })).toBe(
        'Ana López, con el asistente',
      )
      expect(quienYPorDonde({ canal: 'pantalla', quien: 'Ana López' })).toBe(
        'Ana López, en su pantalla',
      )
      expect(quienYPorDonde({ canal: 'sistema' })).toBe('El sistema')
    })

    it('names the states in the owner words, a reverted change as undone', () => {
      expect(estadoDe('Revertido').label).toBe('Deshecho')
      expect(estadoDe('Fallido').tone).toBe('red')
      expect(VISTAS[0].value).toBe('')
    })

    it('reads a diff: words for a field, added and removed lines of a template', () => {
      const lines = lineasDiff(
        'Etiqueta: Color → Color del equipo\nhtml: +1 -1 líneas\n    -<p>a</p>\n    +<p>b</p>',
      )
      expect(lines.map((l) => l.kind)).toEqual(['head', 'head', 'del', 'add'])
      expect(lines[3].text).toBe('+<p>b</p>')
    })

    it('asks for the signature only when a change loosens', () => {
      const now = {
        modo: 'Apagado',
        por_dia: 20,
        por_hora: 5,
        avisos_a_clientes: false,
      }
      expect(
        aflojaAjustes(now, { cambios_asistente: 'Proponer y confirmar' }),
      ).toEqual(['cambios_asistente'])
      expect(aflojaAjustes(now, { cambios_por_dia: 10 })).toEqual([])
      expect(
        aflojaAjustes(now, { cambios_por_dia: 30, avisos_a_clientes: 1 }),
      ).toEqual(['cambios_por_dia', 'avisos_a_clientes'])
      expect(
        aflojaAjustes(
          { ...now, modo: 'Proponer y confirmar' },
          { cambios_asistente: 'Apagado' },
        ),
      ).toEqual([])
      const code = { ...now, codigo: false, codigo_por_dia: 5 }
      expect(
        aflojaAjustes(code, { codigo_pasos: 1, codigo_por_dia: 8 }),
      ).toEqual(['codigo_pasos', 'codigo_por_dia'])
      expect(
        aflojaAjustes(
          { ...code, codigo: true },
          { codigo_pasos: 0, codigo_por_dia: 2 },
        ),
      ).toEqual([])
    })
  })

  describe('Cambios del sistema screen', () => {
    const lista = {
      filas: [
        {
          name: 'CAMBIO-00001',
          titulo: 'Campo «Color» en Producto',
          estado: 'Aplicado',
          canal: 'chat',
          quien: 'Ana López',
          aplicado_en: '2026-12-06 10:00:00',
        },
      ],
      hay_mas: false,
    }
    const detalle = {
      name: 'CAMBIO-00001',
      titulo: 'Campo «Color» en Producto',
      estado: 'Aplicado',
      canal: 'chat',
      quien: 'Ana López',
      prueba: 'En la forma de Producto: «Color» (Data, visible).',
      deshacible: true,
      lineas: [
        {
          n: 1,
          etiqueta: 'Campo «Color» en Producto',
          estado: 'Aplicada',
          diff: 'label: — → Color',
          cambio_despues: false,
        },
      ],
    }

    it('lists the changes, opens one with its test and undoes it', async () => {
      state2.replies.lista = lista
      state2.replies.ver = detalle
      state2.replies.deshacer = () => ({
        recibo: 'Deshacer CAMBIO-00001',
        cambio: { ...detalle, estado: 'Revertido', deshacible: false },
      })
      const el = mount()
      await flush()
      const row = el.querySelector('[data-row="Campo «Color» en Producto"]')
      expect(row.textContent).toContain('Ana López, con el asistente')
      row.click()
      await flush()
      expect(state2.calls.find(([m]) => m === 'ver')[1]).toEqual({
        name: 'CAMBIO-00001',
      })
      expect(el.querySelector('[data-prueba]').textContent).toContain('«Color»')
      el.querySelector('[data-deshacer]').click()
      await flush()
      expect(state2.calls.find(([m]) => m === 'deshacer')[1]).toEqual({
        name: 'CAMBIO-00001',
      })
      expect(state2.toasts).toContainEqual(['success', 'Deshecho.'])
      expect(el.querySelector('[data-deshacer]')).toBeNull()
    })

    it('trying again shows today apart from the test it passed before', async () => {
      state2.replies.lista = lista
      state2.replies.ver = detalle
      state2.replies.probar = () => ({
        texto: 'Prueba de CAMBIO-00001, otra vez: …',
        cambio: {
          ...detalle,
          prueba_otra_vez: 'En la forma de Producto: «Color» (Data, oculto).',
          prueba_otra_vez_en: '2026-12-06 12:00:00',
        },
      })
      const el = mount()
      await flush()
      el.querySelector('[data-row="Campo «Color» en Producto"]').click()
      await flush()
      el.querySelector('[data-probar]').click()
      await flush()
      expect(state2.calls.find(([m]) => m === 'probar')[1]).toEqual({
        name: 'CAMBIO-00001',
      })
      expect(el.querySelector('[data-prueba]').textContent).toContain('visible')
      expect(el.querySelector('[data-prueba-otra-vez]').textContent).toContain(
        'oculto',
      )
    })

    it('a refused undo says why in the sheet', async () => {
      state2.replies.lista = lista
      state2.replies.ver = detalle
      state2.replies.deshacer = Object.assign(new Error('x'), {
        messages: [
          '«Color» cambió después de este cambio: no lo regreso solo.',
        ],
      })
      const el = mount()
      await flush()
      el.querySelector('[data-row="Campo «Color» en Producto"]').click()
      await flush()
      el.querySelector('[data-deshacer]').click()
      await flush()
      expect(el.textContent).toContain('cambió después')
    })

    it('sends or discards an aviso waiting for review', async () => {
      state2.replies.lista = lista
      state2.replies.por_revisar = [
        {
          name: 'REV-AVISO-00001',
          asunto: 'Tu factura',
          destinatarios: 'cliente@ejemplo.com\notro@ejemplo.com',
        },
      ]
      state2.replies.enviar_revision = {
        name: 'REV-AVISO-00001',
        estado: 'Enviado',
      }
      const el = mount()
      await flush()
      el.querySelector('[data-tab="revisar"]').click()
      await flush()
      expect(el.textContent).toContain('cliente@ejemplo.com y 1 más')
      const send = [...el.querySelectorAll('button')].find(
        (b) => b.textContent.trim() === 'Mandar',
      )
      send.click()
      await flush()
      expect(state2.calls.find(([m]) => m === 'enviar_revision')[1]).toEqual({
        name: 'REV-AVISO-00001',
      })
      expect(el.querySelector('[data-revisar]')).toBeNull()
    })

    it('takes a destination away in two taps', async () => {
      state2.replies.lista = lista
      state2.replies.destinos_lista = [
        { host: 'hooks.ejemplo.com', activo: 1, webhooks: ['W1'] },
      ]
      state2.replies.quitar_destino = {
        host: 'hooks.ejemplo.com',
        webhooks: ['W1'],
      }
      const el = mount()
      await flush()
      el.querySelector('[data-tab="destinos"]').click()
      await flush()
      const button = el.querySelector('[aria-label="Quitar hooks.ejemplo.com"]')
      button.click()
      await flush()
      expect(state2.calls.some(([m]) => m === 'quitar_destino')).toBe(false)
      el.querySelector('[aria-label="Quitar hooks.ejemplo.com"]').click()
      await flush()
      expect(state2.calls.find(([m]) => m === 'quitar_destino')[1]).toEqual({
        host: 'hooks.ejemplo.com',
      })
    })
  })
})
