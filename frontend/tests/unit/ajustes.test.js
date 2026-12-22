import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, reactive } from 'vue'
import {
  ajustesRoute,
  askPrompts,
  controlKind,
  createdLink,
  createPending,
  currentValue,
  doctypeFromSlug,
  filterSections,
  fold,
  loadGuide,
  partyOfLink,
  pendingDisplay,
  RECORD_FIELDS,
  saveChanges,
} from '@/components/ajustes/ajustes'
import AjustesField from '@/components/ajustes/AjustesField.vue'
import AjustesLink from '@/components/ajustes/AjustesLink.vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import AjustesNegocio from '@/pages/AjustesNegocio.vue'
import { ajusteComment, parseQty } from '@/components/productos/ajustar'
import { useStubs } from './helpers/mockSwitch.js'

const mocks = vi.hoisted(() => ({ call: vi.fn(), created: null }))

vi.mock('frappe-ui', async (importOriginal) =>
  (await import('./helpers/mockSwitch.js')).switchable(
    {
      ajustes: () => ({ call: mocks.call }),
      ajustesNegocio: async () => {
        const { h } = await import('vue')
        return {
          call: (...args) => state.call(...args),
          toast: {
            success: (...args) => state.toast(...args),
            error: (...args) => state.error(...args),
          },
          Button: {
            props: ['label'],
            setup: (p) => () => h('button', p.label),
          },
        }
      },
    },
    importOriginal,
  ),
)

// Contactos' «Nuevo contacto»: shows what it was opened with and saves on a tap.
vi.mock('@/components/contactos/IdentityEditor.vue', async () => {
  const { h: render } = await import('vue')
  return {
    __esModule: true,
    default: {
      props: ['modelValue', 'defaults'],
      emits: ['saved', 'update:modelValue'],
      setup(props, { emit }) {
        return () =>
          render(
            'button',
            {
              'data-identity-editor': JSON.stringify(props.defaults),
              onClick: () => {
                emit('saved', mocks.created)
                emit('update:modelValue', false)
              },
            },
            'Revisar y crear',
          )
      },
    },
  }
})

const state = vi.hoisted(() => ({
  call: vi.fn(),
  toast: vi.fn(),
  error: vi.fn(),
}))

vi.mock('@/composables/breakpoint', async () => {
  const { ref } = await import('vue')
  return { isMobile: ref(false) }
})

vi.mock('@/components/ui', async () => {
  const { chipClass } = await import('@/components/ui/chipClass')
  return { AppBar: { render: () => null }, chipClass }
})

const shell = vi.hoisted(() => ({ apply: vi.fn(), load: vi.fn() }))

vi.mock('@/utils/shellAppearance', async (original) => ({
  ...(await original()),
  applyShellAppearance: (...args) => shell.apply(...args),
}))

vi.mock('@/composables/muelleShell', () => ({
  loadShell: (...args) => shell.load(...args),
}))

vi.mock('@/components/ajustes/FacturacionSheet.vue', async () => {
  const { h } = await import('vue')
  return {
    __esModule: true,
    default: {
      props: ['open'],
      emits: ['close', 'changed'],
      setup:
        (props, { emit }) =>
        () =>
          h('div', {
            'data-sheet-facturacion': String(props.open),
            onClick: () => emit('close'),
          }),
    },
  }
})

// «Ficha completa» (Shell SPEC DD13, SHELL-D6): search and «Solo lo
// activado» over the field guide, the pending change set, and the field row.
describe('ajustes', () => {
  beforeAll(() => useStubs('ajustes'))

  const SECTIONS = [
    {
      key: 'unidades',
      title: 'Unidades y conversiones',
      fields: [
        {
          fieldname: 'purchase_uom',
          label: 'Unidad de compra',
          help: 'La unidad que se propone al pedir al proveedor.',
          keywords: 'caja comprar',
          fieldtype: 'Link',
          link: 'UOM',
          display: 'Sin definir',
          value: null,
          set: false,
          can_write: true,
        },
      ],
    },
    {
      key: 'series',
      title: 'Números de serie y lotes',
      fields: [
        {
          fieldname: 'has_serial_no',
          label: 'Lleva número de serie',
          help: 'Cada pieza se registra con su número.',
          keywords: 'serie imei',
          fieldtype: 'Check',
          display: 'No',
          value: 0,
          set: false,
          can_write: true,
          when: 'Solo aplica si «Lleva inventario» está activado.',
          applies: true,
        },
        {
          fieldname: 'has_batch_no',
          label: 'Lleva lote',
          fieldtype: 'Check',
          display: 'Sí',
          value: 1,
          set: true,
          can_write: false,
          reason: 'No tienes permiso para cambiar el producto.',
        },
      ],
    },
    {
      key: 'sat',
      title: 'Facturación e impuestos (SAT)',
      fields: [
        {
          fieldname: 'mx_product_service_key',
          label: 'Clave de producto o servicio (SAT)',
          keywords: 'sat cfdi',
          fieldtype: 'Link',
          display: 'Sin definir',
          set: false,
          can_write: true,
        },
      ],
    },
  ]

  describe('field search', () => {
    it('folds accents and case', () => {
      expect(fold('Número de SERIE')).toBe('numero de serie')
    })

    it('finds fields by label, keywords and section, every word', () => {
      const keys = (q, onlySet = false) =>
        filterSections(SECTIONS, q, onlySet).flatMap((s) =>
          s.fields.map((f) => f.fieldname),
        )
      expect(keys('serie')).toEqual(['has_serial_no', 'has_batch_no'])
      expect(keys('numero serie')).toEqual(['has_serial_no', 'has_batch_no'])
      expect(keys('SAT')).toEqual(['mx_product_service_key'])
      expect(keys('caja')).toEqual(['purchase_uom'])
      expect(keys('')).toHaveLength(4)
      expect(keys('', true)).toEqual(['has_batch_no'])
      expect(keys('nada que ver')).toEqual([])
    })

    it('counts pending edits as on for «Solo lo activado»', () => {
      const isSet = (f) => f.fieldname === 'has_serial_no' || f.set
      const shown = filterSections(SECTIONS, '', true, isSet)
      expect(shown.map((s) => s.key)).toEqual(['series'])
      expect(shown[0].fields).toHaveLength(2)
    })
  })

  describe('the pending change set', () => {
    it('keeps scalar edits and drops an edit back to the saved value', () => {
      const pending = reactive(createPending())
      const field = SECTIONS[1].fields[0]
      pending.setValue(field, 1, 0)
      expect(pending.count()).toBe(1)
      expect(currentValue(field, pending)).toBe(1)
      pending.setValue(field, 0, 0)
      expect(pending.count()).toBe(0)
      expect(currentValue(field, pending)).toBe(0)
    })

    it('turns row edits into table operations', () => {
      const pending = reactive(createPending())
      const saved = [
        { name: 'r1', values: { uom: 'Nos', conversion_factor: 1 } },
        { name: 'r2', values: { uom: 'Box', conversion_factor: 10 } },
      ]
      pending.addRow('uoms', { uom: 'Pack', conversion_factor: 6 })
      pending.setRow('uoms', saved[1], { uom: 'Box', conversion_factor: 12 })
      pending.removeRow('uoms', saved[0])
      const rows = pending.tableRows('uoms', saved)
      expect(rows.map((r) => r.values.uom)).toEqual(['Box', 'Pack'])
      expect(rows[0].values.conversion_factor).toBe(12)
      pending.setValue({ fieldname: 'purchase_uom' }, 'Box', null)
      expect(pending.changes()).toEqual([
        { field: 'purchase_uom', value: 'Box' },
        {
          table: 'uoms',
          op: 'add',
          values: { uom: 'Pack', conversion_factor: 6 },
        },
        {
          table: 'uoms',
          op: 'set',
          row: 'r2',
          values: { conversion_factor: 12 },
        },
        { table: 'uoms', op: 'remove', row: 'r1' },
      ])
      // Editing a row that is not saved yet edits its «add».
      const added = rows.find((r) => r.added)
      pending.setRow('uoms', added, { conversion_factor: 8 })
      expect(pending.changes()[1].values.conversion_factor).toBe(8)
      pending.removeRow('uoms', added)
      expect(pending.changes().filter((c) => c.op === 'add')).toEqual([])
      pending.clear()
      expect(pending.count()).toBe(0)
    })

    it('reads pending values in words', () => {
      const select = {
        fieldtype: 'Select',
        options: [
          { value: 'FIFO', label: 'PEPS: primeras entradas, primeras salidas' },
        ],
      }
      expect(pendingDisplay(select, 'FIFO')).toBe(
        'PEPS: primeras entradas, primeras salidas',
      )
      expect(pendingDisplay({ fieldtype: 'Check' }, 1)).toBe('Sí')
      expect(pendingDisplay({ fieldtype: 'Link', link: 'UOM' }, 'Box')).toBe(
        'Caja',
      )
      expect(pendingDisplay({ fieldtype: 'Data' }, '')).toBe('Sin definir')
      expect(pendingDisplay({ fieldtype: 'Currency' }, 1234.5)).toMatch(
        /^\$1,234\.50$/,
      )
    })

    it('picks a control by fieldtype', () => {
      expect(controlKind('Check')).toBe('switch')
      expect(controlKind('Select')).toBe('select')
      expect(controlKind('Link')).toBe('link')
      expect(controlKind('Currency')).toBe('number')
      expect(controlKind('Table')).toBe('table')
      expect(controlKind('Text Editor')).toBe('text')
      expect(controlKind('Data')).toBe('line')
    })
  })

  describe('routes and server calls', () => {
    it('maps Spanish slugs and record routes', () => {
      expect(doctypeFromSlug('producto')).toBe('Item')
      expect(doctypeFromSlug('cliente')).toBe('Customer')
      expect(doctypeFromSlug('Sales%20Order')).toBe('Sales Order')
      expect(ajustesRoute('Item', 'TOR-1')).toEqual({
        name: 'ProductoAjustes',
        params: { item: 'TOR-1' },
      })
      expect(ajustesRoute('Supplier', 'ACME')).toEqual({
        name: 'Ajustes',
        params: { slug: 'proveedor', name: 'ACME' },
      })
    })

    it('calls doco record_fields with the change set as JSON', async () => {
      mocks.call.mockResolvedValue({ ok: true })
      await loadGuide('Item', 'TOR-1')
      expect(mocks.call).toHaveBeenLastCalledWith(`${RECORD_FIELDS}.guide`, {
        doctype: 'Item',
        name: 'TOR-1',
      })
      await saveChanges(
        'Item',
        'TOR-1',
        [{ field: 'has_serial_no', value: 1 }],
        'm1',
      )
      expect(mocks.call).toHaveBeenLastCalledWith(`${RECORD_FIELDS}.save`, {
        doctype: 'Item',
        name: 'TOR-1',
        changes: '[{"field":"has_serial_no","value":1}]',
        modified: 'm1',
      })
    })
  })

  function mount(props) {
    const el = document.createElement('div')
    document.body.appendChild(el)
    const events = []
    const app = createApp({
      render: () =>
        h(AjustesField, {
          ...props,
          onEdit: (f) => events.push(['edit', f.fieldname]),
          onToggle: (f, v) => events.push(['toggle', f.fieldname, v]),
        }),
    })
    app.config.globalProperties.__ = globalThis.__
    // The app registers frappe-ui's Button globally; a row must not become one.
    app.component('Button', {
      render: () => h('span', { 'data-frappe-button': '' }),
    })
    app.mount(el)
    return { el, events, unmount: () => app.unmount() }
  }

  describe('a field row', () => {
    it('toggles a switch in place and says when it applies', async () => {
      const field = SECTIONS[1].fields[0]
      const { el, events, unmount } = mount({ field, value: 0 })
      expect(el.textContent).toContain('Solo aplica si «Lleva inventario»')
      const sw = el.querySelector('[role="switch"]')
      expect(sw.getAttribute('aria-checked')).toBe('false')
      sw.click()
      await nextTick()
      expect(events).toEqual([['toggle', 'has_serial_no', 1]])
      unmount()
    })

    it('shows why a locked field cannot change and does not toggle', async () => {
      const field = SECTIONS[1].fields[1]
      const { el, events, unmount } = mount({ field, value: 1 })
      expect(el.querySelector('[data-ajustes-locked]').textContent).toContain(
        'No tienes permiso para cambiar el producto.',
      )
      const sw = el.querySelector('[role="switch"]')
      expect(sw.disabled).toBe(true)
      unmount()
      expect(events).toEqual([])
    })

    it('opens the editor for other types and shows the pending value', async () => {
      const field = SECTIONS[0].fields[0]
      const { el, events, unmount } = mount({
        field,
        value: 'Box',
        pending: true,
      })
      expect(el.querySelector('[data-frappe-button]')).toBeNull()
      const row = el.querySelector('button')
      expect(row.getAttribute('type')).toBe('button')
      expect(row.getAttribute('aria-label')).toContain('Cambiar')
      expect(el.querySelector('[data-ajustes-value]').textContent).toBe('Caja')
      expect(el.textContent).toContain('Sin guardar')
      el.querySelector('button').click()
      await nextTick()
      expect(events).toEqual([['edit', 'purchase_uom']])
      unmount()
    })
  })

  describe('assistant doors on a record', () => {
    it('offers the three Item questions and none elsewhere', () => {
      expect(askPrompts('Item')).toEqual([
        '¿Cómo lo vendo por pieza y lo compro por caja?',
        'Activar números de serie',
        '¿Qué me falta para facturarlo?',
      ])
      expect(askPrompts('Customer')).toEqual([])
      expect(askPrompts('')).toEqual([])
    })
  })

  describe('a link value', () => {
    it('shows the linked record by its title, not its ID', async () => {
      mocks.call.mockReset()
      mocks.call.mockImplementation((method, args) =>
        Promise.resolve(
          method === `${RECORD_FIELDS}.title` && args.name === 'General'
            ? 'Público en General'
            : [],
        ),
      )
      const el = document.createElement('div')
      document.body.appendChild(el)
      const app = createApp({
        render: () =>
          h(AjustesLink, { modelValue: 'General', doctype: 'Customer' }),
      })
      app.config.globalProperties.__ = globalThis.__
      app.mount(el)
      expect(el.querySelector('input').value).toBe('General')
      await new Promise((resolve) => setTimeout(resolve))
      await nextTick()
      expect(el.querySelector('input').value).toBe('Público en General')
      expect(mocks.call).toHaveBeenCalledWith(`${RECORD_FIELDS}.title`, {
        doctype: 'Customer',
        name: 'General',
      })
      app.unmount()
    })

    it('names units in Spanish without asking the server', async () => {
      mocks.call.mockReset()
      const el = document.createElement('div')
      document.body.appendChild(el)
      const app = createApp({
        render: () => h(AjustesLink, { modelValue: 'Box', doctype: 'UOM' }),
      })
      app.config.globalProperties.__ = globalThis.__
      app.mount(el)
      await new Promise((resolve) => setTimeout(resolve))
      expect(el.querySelector('input').value).toBe('Caja')
      expect(mocks.call).not.toHaveBeenCalled()
      app.unmount()
    })
  })

  describe('a link list on the phone', () => {
    const settle = async () => {
      for (let i = 0; i < 4; i++) {
        await new Promise((resolve) => setTimeout(resolve))
        await nextTick()
      }
    }
    function mountLink(doctype, onPick = () => {}) {
      mocks.call.mockReset()
      mocks.call.mockImplementation((method) =>
        Promise.resolve(
          method === 'frappe.desk.search.search_link'
            ? [{ value: 'Abigail Henandez', description: 'Reparaciones' }]
            : '',
        ),
      )
      const el = document.createElement('div')
      document.body.appendChild(el)
      const value = { current: '' }
      const app = createApp({
        render: () =>
          h(AjustesLink, {
            modelValue: value.current,
            doctype,
            'onUpdate:modelValue': (next) => {
              value.current = next
              onPick(next)
            },
          }),
      })
      app.config.globalProperties.__ = globalThis.__
      app.mount(el)
      const type = async (text) => {
        const input = el.querySelector('input')
        input.value = text
        input.dispatchEvent(new Event('input'))
        await new Promise((resolve) => setTimeout(resolve, 250))
        await settle()
      }
      return { el, app, type, value }
    }

    it('closes on a tap outside and shows the value again', async () => {
      const outside = document.createElement('p')
      document.body.appendChild(outside)
      const { el, app, type } = mountLink('Customer')
      await type('Abi')
      expect(el.querySelector('[role="listbox"]')).not.toBe(null)
      el.querySelector('[role="option"]').dispatchEvent(
        new Event('pointerdown', { bubbles: true }),
      )
      expect(el.querySelector('[role="listbox"]')).not.toBe(null)
      outside.dispatchEvent(new Event('pointerdown', { bubbles: true }))
      await nextTick()
      expect(el.querySelector('[role="listbox"]')).toBe(null)
      expect(el.querySelector('input').value).toBe('')
      app.unmount()
      outside.remove()
    })

    it('creates a customer from what was typed and picks it', async () => {
      mocks.created = {
        touched_refs: [
          { doctype: 'Contact', name: 'Ana Ruiz' },
          { doctype: 'Customer', name: 'Ana Ruiz' },
        ],
      }
      const picked = []
      const { el, app, type } = mountLink('Customer', (v) => picked.push(v))
      await type('Ana Ruiz')
      const create = el.querySelector('[data-ajustes-link-create]')
      expect(create.textContent.trim()).toBe('Crear cliente «Ana Ruiz»')
      create.click()
      await settle()
      expect(el.querySelector('[role="listbox"]')).toBe(null)
      const editor = el.querySelector('[data-identity-editor]')
      expect(JSON.parse(editor.dataset.identityEditor)).toMatchObject({
        source: 'contact',
        fields: { first_name: 'Ana Ruiz' },
        party_source: 'customer',
        party_fields: { customer_name: 'Ana Ruiz' },
      })
      editor.click()
      await settle()
      expect(picked).toEqual(['Ana Ruiz'])
      app.unmount()
    })

    it('offers no create for a link it cannot make in place', async () => {
      const { el, app, type } = mountLink('UOM')
      await type('ca')
      expect(el.querySelector('[data-ajustes-link-create]')).toBe(null)
      app.unmount()
    })

    it("reads the new record out of Contactos' answer", () => {
      expect(partyOfLink('Customer')).toBe('customer')
      expect(partyOfLink('Supplier')).toBe('supplier')
      expect(partyOfLink('Lead')).toBe('')
      expect(
        createdLink(
          { touched_refs: [{ doctype: 'Contact', name: 'C-1' }] },
          'Customer',
        ),
      ).toBe('')
      expect(
        createdLink({ doctype: 'Customer', name: 'Ana' }, 'Customer'),
      ).toBe('Ana')
    })
  })
})

// «Ajustes del negocio» (crm.api.business_settings): the apps' own rows by
// area, every other switch folded and searchable, a tap that saves and a
// refusal that puts the switch back.
describe('ajustesNegocio', () => {
  beforeAll(() => useStubs('ajustesNegocio'))

  const PAGE = {
    areas: [
      { key: 'ventas', label: 'Ventas y prospectos' },
      { key: 'inventario', label: 'Inventario' },
      { key: 'otros', label: 'Otros' },
    ],
    curated: [
      {
        key: 'crm.prospectos',
        area: 'ventas',
        kind: 'screen',
        label: 'Cómo registras prospectos',
        help: 'Lo que pide el alta.',
        to: '/prospectos?ajustes=1',
      },
      {
        key: 'scanner.conteo_ui',
        area: 'inventario',
        kind: 'switch',
        label: 'Conteo del día en Escáner',
        on: 'Quien cuenta ve «Mi día».',
        off: 'El conteo se abre desde Hoy.',
        value: false,
        can_change: true,
      },
    ],
    advanced: [
      {
        key: 'Scanner Settings:enabled',
        doctype: 'Scanner Settings',
        doctype_label: 'Ajustes del Escáner',
        field: 'enabled',
        label: 'Escáner activo',
        help: 'Activa el Escáner.',
        value: true,
        can_change: true,
      },
      {
        key: 'Taller App Settings:x',
        doctype: 'Taller App Settings',
        doctype_label: 'Ajustes de Taller',
        field: 'x',
        label: 'Garantía con fotos',
        help: '',
        value: false,
        can_change: false,
      },
    ],
  }

  const WITH_INVOICING = {
    ...PAGE,
    curated: [
      ...PAGE.curated,
      {
        key: 'crm.facturacion_electronica',
        area: 'ventas',
        kind: 'screen',
        label: 'Facturación electrónica',
        help: '',
        to: '/negocio?hoja=facturacion',
      },
    ],
  }

  let app

  let host

  const flush = async () => {
    for (let i = 0; i < 6; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  async function mount(query = null, page = PAGE) {
    state.call.mockResolvedValueOnce(JSON.parse(JSON.stringify(page)))
    host = document.createElement('div')
    document.body.appendChild(host)
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/:all(.*)', component: { render: () => null } }],
    })
    if (query) await router.push({ path: '/negocio', query })
    app = createApp({ render: () => h(AjustesNegocio) })
    app.config.globalProperties.__ = globalThis.__
    app.use(router)
    app.mount(host)
    await flush()
  }

  const $ = (sel) => host.querySelector(sel)

  const $$ = (sel) => [...host.querySelectorAll(sel)]

  const switchOf = (key) => $(`[data-negocio="${key}"] [role="switch"]`)

  async function search(text) {
    const box = $('[data-negocio-buscar]')
    box.value = text
    box.dispatchEvent(new Event('input'))
    await flush()
  }

  afterEach(() => {
    app?.unmount()
    host?.parentNode?.removeChild(host)
    state.call.mockReset()
    state.toast.mockReset()
    state.error.mockReset()
  })

  describe('Ajustes del negocio', () => {
    it('opens «Facturación electrónica» from ?hoja=facturacion and leaves the address clean', async () => {
      await mount({ hoja: 'facturacion', ajuste: 'x' }, WITH_INVOICING)
      await vi.dynamicImportSettled()
      await flush()
      const sheet = $('[data-sheet-facturacion]')
      expect(sheet?.dataset.sheetFacturacion).toBe('true')
      const route = app.config.globalProperties.$router.currentRoute.value
      expect(route.query).toEqual({ ajuste: 'x' })
      sheet.click()
      await flush()
      expect($('[data-sheet-facturacion]').dataset.sheetFacturacion).toBe(
        'false',
      )
    })

    it('mounts no sheet without the link', async () => {
      await mount()
      expect($('[data-sheet-facturacion]')).toBeNull()
    })

    it('opens nothing from the link when the page does not list the sheet’s row (another country, not the owner)', async () => {
      await mount({ hoja: 'facturacion' })
      await vi.dynamicImportSettled()
      await flush()
      expect($('[data-sheet-facturacion]')).toBeNull()
      const route = app.config.globalProperties.$router.currentRoute.value
      expect(route.query).toEqual({})
    })

    it('opens it from its own row while the page is open', async () => {
      await mount(null, WITH_INVOICING)
      $('[data-negocio="crm.facturacion_electronica"] a').click()
      await flush()
      await vi.dynamicImportSettled()
      await flush()
      expect($('[data-sheet-facturacion]').dataset.sheetFacturacion).toBe(
        'true',
      )
    })

    it('shows the apps’ rows by area, with what each one does now', async () => {
      await mount()
      expect(state.call).toHaveBeenCalledWith('crm.api.business_settings.page')
      expect(
        $$('[data-negocio-area]').map((s) => s.dataset.negocioArea),
      ).toEqual(['ventas', 'inventario'])
      expect($('[data-negocio="crm.prospectos"] a').getAttribute('href')).toBe(
        '/prospectos?ajustes=1',
      )
      expect($('[data-negocio="scanner.conteo_ui"]').textContent).toContain(
        'El conteo se abre desde Hoy.',
      )
      // Every other switch starts folded.
      expect($('[data-negocio="Scanner Settings:enabled"]')).toBeNull()
    })

    it('saves a tap and says it', async () => {
      await mount()
      state.call.mockResolvedValueOnce({
        key: 'scanner.conteo_ui',
        value: true,
      })
      switchOf('scanner.conteo_ui').click()
      await flush()
      expect(state.call).toHaveBeenLastCalledWith(
        'crm.api.business_settings.set_switch',
        { key: 'scanner.conteo_ui', value: 1 },
      )
      expect(switchOf('scanner.conteo_ui').getAttribute('aria-checked')).toBe(
        'true',
      )
      expect(state.toast).toHaveBeenCalledWith(
        'Turned on: Conteo del día en Escáner',
      )
    })

    it('puts the switch back when the server refuses', async () => {
      await mount()
      state.call.mockRejectedValueOnce({ messages: ['No tienes permiso.'] })
      switchOf('scanner.conteo_ui').click()
      await flush()
      expect(switchOf('scanner.conteo_ui').getAttribute('aria-checked')).toBe(
        'false',
      )
      expect(state.error).toHaveBeenCalled()
    })

    it('finds any switch by its words, accents or not, and opens the rest', async () => {
      await mount()
      await search('escaner')
      expect($('[data-negocio="scanner.conteo_ui"]')).toBeTruthy()
      expect($('[data-negocio="Scanner Settings:enabled"]')).toBeTruthy()
      expect($('[data-negocio="crm.prospectos"]')).toBeNull()
      await search('garantía')
      const locked = switchOf('Taller App Settings:x')
      expect(
        locked.disabled || locked.getAttribute('aria-disabled') === 'true',
      ).toBe(true)
      await search('nada así')
      expect($('[data-negocio-vacio]')).toBeTruthy()
    })

    it('?ajuste= brings the row another page sends the owner to into focus', async () => {
      await mount({ ajuste: 'scanner.conteo_ui' })
      expect(document.activeElement).toBe(switchOf('scanner.conteo_ui'))
      app.unmount()
      host.remove()
      // a key the page does not list focuses nothing
      await mount({ ajuste: 'doco.online_coupons' })
      expect(document.activeElement).toBe(document.body)
      expect($('[data-fresh]')).toBeNull()
    })

    it('?ajuste= washes that row once, so the owner sees which switch it is', async () => {
      // the page's own waits still run; the wash's 2.4 s are skipped
      vi.useFakeTimers({
        toFake: ['setTimeout', 'clearTimeout'],
        shouldAdvanceTime: true,
      })
      try {
        await mount({ ajuste: 'scanner.conteo_ui' })
        // the shell's [data-fresh] wash, on that row only
        expect($$('[data-fresh]').map((el) => el.dataset.negocio)).toEqual([
          'scanner.conteo_ui',
        ])
        // then it fades and the row is plain again
        vi.advanceTimersByTime(2400)
        await nextTick()
        expect($('[data-fresh]')).toBeNull()
      } finally {
        vi.useRealTimers()
      }
    })

    it('a plain visit washes no row', async () => {
      await mount()
      expect($('[data-fresh]')).toBeNull()
    })

    it('?ajuste= finds the first of a setting with one row per shop', async () => {
      PAGE.curated.push({
        key: 'doco.online_coupons:Tienda Norte',
        area: 'ventas',
        kind: 'switch',
        label: 'Cupones en la tienda en línea: Norte',
        on: 'Tus clientes pueden usar cupones al pagar en línea.',
        value: true,
        can_change: true,
      })
      try {
        await mount({ ajuste: 'doco.online_coupons' })
        expect(document.activeElement).toBe(
          switchOf('doco.online_coupons:Tienda Norte'),
        )
      } finally {
        PAGE.curated.pop()
      }
    })
  })

  // The shop's colour (doco appearance through the hook): six swatches and its own.
  const COLOR = {
    key: 'doco.color',
    area: 'otros',
    kind: 'palette',
    label: 'Color del negocio',
    doctype: 'Doco Business Settings',
    save: 'doco.erp_experience.appearance.save',
    stored: { accent: '', tone: 'Neutral', density: 'Comfortable' },
    palette: { accent: '#171717' },
    can_change: true,
    swatches: [
      ['gris', 'Gris', '', '#171717', '#ededed'],
      ['azul', 'Azul', '#0070cc', '#0070cc', '#5aaef2'],
      ['verde', 'Verde', '#137949', '#137949', '#58c08e'],
      ['morado', 'Morado', '#6e399d', '#6e399d', '#b168e8'],
      ['rosa', 'Rosa', '#9c2671', '#9c2671', '#e359ab'],
      ['muelle', 'Muelle', '#0f7a8f', '#0f7a8f', '#5cb8ca'],
    ].map(([key, label, accent, light, dark]) => ({
      key,
      label,
      accent,
      light,
      dark,
    })),
  }

  const withColor = (over = {}) => ({
    ...PAGE,
    curated: [...PAGE.curated, { ...COLOR, ...over }],
  })

  const swatch = (key) => $(`[data-negocio-color] [data-color="${key}"]`)

  describe('Ajustes del negocio › the shop’s colour', () => {
    afterEach(() => {
      shell.apply.mockReset()
      shell.load.mockReset()
    })

    it('shows six swatches and its own colour, Gris on while nothing is chosen', async () => {
      await mount(null, withColor())
      expect(
        $$('[data-negocio-color] [role="radio"]').map((b) => b.dataset.color),
      ).toEqual(['gris', 'azul', 'verde', 'morado', 'rosa', 'muelle'])
      expect(swatch('gris').getAttribute('aria-checked')).toBe('true')
      expect(swatch('propio')).not.toBeNull()
      expect($('[data-negocio-color]').querySelector('p')).toBeNull()
    })

    it('a tap saves once with the stored tone and density, and recolours the shell', async () => {
      await mount(null, withColor())
      state.call.mockResolvedValueOnce({
        accent: '#6e399d',
        accent_light: '#6e399d',
        accent_light_ink: '#ffffff',
        accent_dark: '#b168e8',
        accent_dark_ink: '#16222a',
        tone: 'neutral',
        density: 'comfortable',
        adjusted: false,
        surfaces: {},
      })
      swatch('morado').click()
      swatch('morado').click()
      await flush()
      const saves = state.call.mock.calls.filter(
        ([method]) => method === 'doco.erp_experience.appearance.save',
      )
      expect(saves).toEqual([
        [
          'doco.erp_experience.appearance.save',
          { accent: '#6e399d', tone: 'Neutral', density: 'Comfortable' },
        ],
      ])
      expect(shell.apply).toHaveBeenCalledWith(
        expect.objectContaining({ accent: '#6e399d', accent_dark: '#b168e8' }),
      )
      expect(shell.apply.mock.calls[0][0]).not.toHaveProperty('surfaces')
      expect(shell.load).toHaveBeenCalledWith({ refresh: true })
      expect(swatch('morado').getAttribute('aria-checked')).toBe('true')
    })

    it('a swatch shows the colour with the ink that reads on it in each theme', async () => {
      await mount(
        null,
        withColor({ stored: { ...COLOR.stored, accent: '#ffee00' } }),
      )
      const paint = (key) => {
        const style = swatch(key).querySelector('.negocio-swatch').style
        return [
          '--swatch-light',
          '--swatch-ink-light',
          '--swatch-dark',
          '--swatch-ink-dark',
        ].map((name) => style.getPropertyValue(name))
      }
      // Gris: white on near-black in light, dark on near-white in dark.
      expect(paint('gris')).toEqual([
        '#171717',
        '#ffffff',
        '#ededed',
        '#16222a',
      ])
      // The shop's own yellow is darkened for the light page and kept in dark.
      const [light, lightInk, dark, darkInk] = paint('propio')
      expect(light).not.toBe('#ffee00')
      expect(lightInk).toBe('#ffffff')
      expect([dark, darkInk]).toEqual(['#ffee00', '#16222a'])
    })

    it('who may not change it sees the colour and cannot tap it', async () => {
      await mount(null, withColor({ can_change: false }))
      expect(swatch('azul').disabled).toBe(true)
      swatch('azul').click()
      await flush()
      expect(state.call).toHaveBeenCalledTimes(1)
    })

    it('a refusal puts the swatch back and says why', async () => {
      await mount(null, withColor())
      state.call.mockRejectedValueOnce(
        Object.assign(new Error('save'), { messages: ['No tienes permiso'] }),
      )
      swatch('verde').click()
      await flush()
      expect(swatch('gris').getAttribute('aria-checked')).toBe('true')
      expect(state.error).toHaveBeenCalled()
      expect(shell.apply).not.toHaveBeenCalled()
    })
  })

  // A choice among a few options (a register's level), and a set of options each
  // on or off (the item groups with variable price).
  const LEVEL = {
    key: 'posawesome.assistant_access.Caja Centro',
    area: 'caja',
    kind: 'select',
    label: 'Pregúntale a Muelle en Caja Centro',
    help: 'Quién abre el asistente en esta caja.',
    value: 'Encargados',
    multiple: false,
    can_change: true,
    options: [
      { value: 'Nadie', label: 'Nadie', help: 'Nadie lo abre en esta caja.' },
      {
        value: 'Encargados',
        label: 'Encargados',
        help: 'Solo los encargados lo abren.',
      },
      {
        value: 'Todos',
        label: 'Todos',
        help: 'Todos los de la caja lo abren.',
      },
    ],
  }

  const GROUPS = {
    key: 'posawesome.variable_price',
    area: 'caja',
    kind: 'select',
    label: 'Precio variable',
    help: 'En estos grupos la caja acepta el precio que se escriba.',
    value: ['Servicio Técnico'],
    multiple: true,
    can_change: true,
    options: [
      { value: 'Servicio Técnico', label: 'Servicio Técnico', help: '' },
      { value: 'Recargas', label: 'Recargas', help: '' },
    ],
  }

  const withChoices = (level = {}, groups = {}) => ({
    ...PAGE,
    areas: [...PAGE.areas, { key: 'caja', label: 'Caja' }],
    curated: [
      ...PAGE.curated,
      { ...LEVEL, ...level },
      { ...GROUPS, ...groups },
    ],
  })

  const option = (key, value) =>
    $$(`[data-negocio="${key}"] [data-opcion]`).find(
      (el) => el.dataset.opcion === value,
    )

  describe('Ajustes del negocio › a choice among options', () => {
    it('shows each option as a chip, the chosen one checked, with its own words', async () => {
      await mount(null, withChoices())
      const row = $(`[data-negocio="${LEVEL.key}"]`)
      expect(row.querySelector('[role="radiogroup"]')).toBeTruthy()
      expect(
        $$(`[data-negocio="${LEVEL.key}"] [role="radio"]`).map((el) =>
          el.textContent.trim(),
        ),
      ).toEqual(['Nadie', 'Encargados', 'Todos'])
      expect(option(LEVEL.key, 'Encargados').getAttribute('aria-checked')).toBe(
        'true',
      )
      expect(row.textContent).toContain('Solo los encargados lo abren.')
      expect(row.textContent).not.toContain('Nadie lo abre en esta caja.')
    })

    it('a tap saves the option, says it, and the row reads the new words', async () => {
      await mount(null, withChoices())
      state.call.mockResolvedValueOnce({ key: LEVEL.key, value: 'Todos' })
      option(LEVEL.key, 'Todos').click()
      await flush()
      expect(state.call).toHaveBeenLastCalledWith(
        'crm.api.business_settings.set_choice',
        { key: LEVEL.key, value: 'Todos' },
      )
      expect(option(LEVEL.key, 'Todos').getAttribute('aria-checked')).toBe(
        'true',
      )
      expect($(`[data-negocio="${LEVEL.key}"]`).textContent).toContain(
        'Todos los de la caja lo abren.',
      )
      expect(state.toast).toHaveBeenCalledWith(
        'Changed: Pregúntale a Muelle en Caja Centro: Todos',
      )
    })

    it('the chosen option again sends nothing', async () => {
      await mount(null, withChoices())
      option(LEVEL.key, 'Encargados').click()
      await flush()
      expect(state.call).toHaveBeenCalledTimes(1)
    })

    it('a refusal puts the choice back and says why', async () => {
      await mount(null, withChoices())
      state.call.mockRejectedValueOnce({ messages: ['No tienes permiso.'] })
      option(LEVEL.key, 'Nadie').click()
      await flush()
      expect(option(LEVEL.key, 'Encargados').getAttribute('aria-checked')).toBe(
        'true',
      )
      expect(option(LEVEL.key, 'Nadie').getAttribute('aria-checked')).toBe(
        'false',
      )
      expect(state.error).toHaveBeenCalled()
    })

    it('a disabled option, or a row the person may not change, cannot be tapped', async () => {
      await mount(
        null,
        withChoices({
          options: [
            ...LEVEL.options,
            { value: 'Soporte', label: 'Lo pone soporte', disabled: true },
          ],
        }),
      )
      expect(option(LEVEL.key, 'Soporte').disabled).toBe(true)
      expect(option(LEVEL.key, 'Nadie').disabled).toBe(false)
      app.unmount()
      host.remove()
      await mount(null, withChoices({ can_change: false }))
      expect(option(LEVEL.key, 'Nadie').disabled).toBe(true)
      option(LEVEL.key, 'Nadie').click()
      await flush()
      expect(state.call).toHaveBeenCalledTimes(2)
    })

    // The fiscal app's row: the owner alone at first, then the roles they tick.
    const CANCEL = {
      key: 'emc.quien_cancela',
      area: 'ventas',
      kind: 'select',
      label: 'Quién puede cancelar facturas',
      help: 'El dueño siempre puede. Marca los puestos que también.',
      value: [],
      multiple: true,
      can_change: true,
      options: [
        { value: 'Accounts Manager', label: 'Gerente de Cuentas', help: '' },
        { value: 'Sales Manager', label: 'Gerente de Ventas', help: '' },
      ],
    }
    const withCancel = (extra = {}) => ({
      ...PAGE,
      curated: [...PAGE.curated, { ...CANCEL, ...extra }],
    })

    it('«Quién puede cancelar facturas» starts with the owner alone and adds a role per tap', async () => {
      await mount(null, withCancel())
      const row = $(`[data-negocio="${CANCEL.key}"]`)
      expect(row.textContent).toContain('Quién puede cancelar facturas')
      expect(row.textContent).toContain('El dueño siempre puede.')
      expect(
        $$(`[data-negocio="${CANCEL.key}"] [role="checkbox"]`).map((el) =>
          el.getAttribute('aria-checked'),
        ),
      ).toEqual(['false', 'false'])
      state.call.mockResolvedValueOnce({
        key: CANCEL.key,
        value: ['Accounts Manager'],
      })
      option(CANCEL.key, 'Accounts Manager').click()
      await flush()
      expect(state.call).toHaveBeenLastCalledWith(
        'crm.api.business_settings.set_choice',
        { key: CANCEL.key, value: 'Accounts Manager', on: 1 },
      )
      expect(
        option(CANCEL.key, 'Accounts Manager').getAttribute('aria-checked'),
      ).toBe('true')
    })

    it('who is not the owner reads who may cancel and changes nothing', async () => {
      await mount(
        null,
        withCancel({ can_change: false, value: ['Sales Manager'] }),
      )
      expect(
        option(CANCEL.key, 'Sales Manager').getAttribute('aria-checked'),
      ).toBe('true')
      expect(option(CANCEL.key, 'Accounts Manager').disabled).toBe(true)
      option(CANCEL.key, 'Accounts Manager').click()
      await flush()
      expect(state.call).toHaveBeenCalledTimes(1)
    })

    it('a set of options turns one on or off per tap', async () => {
      await mount(null, withChoices())
      expect($(`[data-negocio="${GROUPS.key}"] [role="group"]`)).toBeTruthy()
      expect(
        option(GROUPS.key, 'Servicio Técnico').getAttribute('aria-checked'),
      ).toBe('true')
      state.call.mockResolvedValueOnce({
        key: GROUPS.key,
        value: ['Recargas', 'Servicio Técnico'],
      })
      option(GROUPS.key, 'Recargas').click()
      await flush()
      expect(state.call).toHaveBeenLastCalledWith(
        'crm.api.business_settings.set_choice',
        { key: GROUPS.key, value: 'Recargas', on: 1 },
      )
      expect(option(GROUPS.key, 'Recargas').getAttribute('aria-checked')).toBe(
        'true',
      )
      expect(state.toast).toHaveBeenLastCalledWith(
        'Turned on: Precio variable: Recargas',
      )
      state.call.mockResolvedValueOnce({ key: GROUPS.key, value: ['Recargas'] })
      option(GROUPS.key, 'Servicio Técnico').click()
      await flush()
      expect(state.call).toHaveBeenLastCalledWith(
        'crm.api.business_settings.set_choice',
        { key: GROUPS.key, value: 'Servicio Técnico', on: 0 },
      )
      expect(
        option(GROUPS.key, 'Servicio Técnico').getAttribute('aria-checked'),
      ).toBe('false')
    })

    it('search finds a row by one of its options', async () => {
      await mount(null, withChoices())
      await search('recargas')
      expect($(`[data-negocio="${GROUPS.key}"]`)).toBeTruthy()
      expect($(`[data-negocio="${LEVEL.key}"]`)).toBeNull()
    })

    it('?ajuste= focuses the chosen option of a choice row', async () => {
      await mount({ ajuste: LEVEL.key }, withChoices())
      expect(document.activeElement).toBe(option(LEVEL.key, 'Encargados'))
    })
  })
})

// «Ajustar existencia» helpers: the typed quantity in es-MX and the Motivo
// line that goes to the draft's Actividad.
describe('ajustar', () => {
  beforeAll(() => useStubs('ajustar'))

  describe('ajustar', () => {
    it('reads es-MX quantities of 0 or more, never a negative or text', () => {
      expect(parseQty('48')).toBe(48)
      expect(parseQty(' 1,250.5 ')).toBe(1250.5)
      expect(parseQty('0')).toBe(0)
      expect(parseQty('.5')).toBe(0.5)
      expect(parseQty('-3')).toBeNull()
      expect(parseQty('')).toBeNull()
      expect(parseQty('tres')).toBeNull()
    })

    it('says the motivo, with the note after it; «Otro» is the note itself', () => {
      expect(ajusteComment('correccion', '')).toBe('Motivo: Corrección')
      expect(ajusteComment('danado', ' se cayó ')).toBe(
        'Motivo: Dañado · se cayó',
      )
      expect(ajusteComment('otro', 'Muestra para cliente')).toBe(
        'Motivo: Muestra para cliente',
      )
      expect(ajusteComment('otro', '')).toBe('')
    })
  })
})
