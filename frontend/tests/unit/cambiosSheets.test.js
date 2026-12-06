// The owner's configuration sheets that save through Cambios del sistema: a
// custom field (new, edit, remove), one property of any field, a webhook
// (picked fields, a fixed address, the secret typed only here) and the
// Aprobaciones designer (states, steps, its preview).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

const state = vi.hoisted(() => ({ calls: [], replies: {}, toasts: [] }))
vi.mock('frappe-ui', () => ({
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
}))
vi.mock('@/components/ui', async () => {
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
})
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

import CampoSheet from '@/components/scripts/CampoSheet.vue'
import WebhookSheet from '@/components/automatizaciones/WebhookSheet.vue'
import AprobacionSheet from '@/components/automatizaciones/AprobacionSheet.vue'

globalThis.__ = (msg) => msg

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
    expect(el.querySelector('[data-aprobacion-preview]').textContent).toContain(
      '12 órdenes',
    )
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
