// Ajustes › Cambios del sistema (doco cambios): the words of a change (who and
// through what door, its state, its diff), which settings need the owner's
// signature, and the screen: the list, a change's detail with «Deshacer» and
// «Probar otra vez», the review queue and the destinations.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

const state = vi.hoisted(() => ({
  calls: [],
  replies: {},
  toasts: [],
  query: {},
}))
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
vi.mock('vue-router', () => ({
  useRoute: () => ({ query: state.query }),
  useRouter: () => ({ replace: ({ query }) => (state.query = query) }),
  RouterLink: { render: () => null },
}))
vi.mock('@/composables/breakpoint', async () => {
  const { ref } = await import('vue')
  return { isMobile: ref(false) }
})
vi.mock('@/components/ui', async () => {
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
      setup: (props) => () => h('div', { 'data-empty': '' }, [props.title]),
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
})

import {
  aflojaAjustes,
  estadoDe,
  lineasDiff,
  quienYPorDonde,
  VISTAS,
} from '@/components/cambios/cambios'
import CambiosSistema from '@/pages/CambiosSistema.vue'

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
  state.calls = []
  state.replies = {}
  state.toasts = []
  state.query = {}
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
    state.replies.lista = lista
    state.replies.ver = detalle
    state.replies.deshacer = () => ({
      recibo: 'Deshacer CAMBIO-00001',
      cambio: { ...detalle, estado: 'Revertido', deshacible: false },
    })
    const el = mount()
    await flush()
    const row = el.querySelector('[data-row="Campo «Color» en Producto"]')
    expect(row.textContent).toContain('Ana López, con el asistente')
    row.click()
    await flush()
    expect(state.calls.find(([m]) => m === 'ver')[1]).toEqual({
      name: 'CAMBIO-00001',
    })
    expect(el.querySelector('[data-prueba]').textContent).toContain('«Color»')
    el.querySelector('[data-deshacer]').click()
    await flush()
    expect(state.calls.find(([m]) => m === 'deshacer')[1]).toEqual({
      name: 'CAMBIO-00001',
    })
    expect(state.toasts).toContainEqual(['success', 'Deshecho.'])
    expect(el.querySelector('[data-deshacer]')).toBeNull()
  })

  it('trying again shows today apart from the test it passed before', async () => {
    state.replies.lista = lista
    state.replies.ver = detalle
    state.replies.probar = () => ({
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
    expect(state.calls.find(([m]) => m === 'probar')[1]).toEqual({
      name: 'CAMBIO-00001',
    })
    expect(el.querySelector('[data-prueba]').textContent).toContain('visible')
    expect(el.querySelector('[data-prueba-otra-vez]').textContent).toContain(
      'oculto',
    )
  })

  it('a refused undo says why in the sheet', async () => {
    state.replies.lista = lista
    state.replies.ver = detalle
    state.replies.deshacer = Object.assign(new Error('x'), {
      messages: ['«Color» cambió después de este cambio: no lo regreso solo.'],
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
    state.replies.lista = lista
    state.replies.por_revisar = [
      {
        name: 'REV-AVISO-00001',
        asunto: 'Tu factura',
        destinatarios: 'cliente@ejemplo.com\notro@ejemplo.com',
      },
    ]
    state.replies.enviar_revision = {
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
    expect(state.calls.find(([m]) => m === 'enviar_revision')[1]).toEqual({
      name: 'REV-AVISO-00001',
    })
    expect(el.querySelector('[data-revisar]')).toBeNull()
  })

  it('takes a destination away in two taps', async () => {
    state.replies.lista = lista
    state.replies.destinos_lista = [
      { host: 'hooks.ejemplo.com', activo: 1, webhooks: ['W1'] },
    ]
    state.replies.quitar_destino = {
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
    expect(state.calls.some(([m]) => m === 'quitar_destino')).toBe(false)
    el.querySelector('[aria-label="Quitar hooks.ejemplo.com"]').click()
    await flush()
    expect(state.calls.find(([m]) => m === 'quitar_destino')[1]).toEqual({
      host: 'hooks.ejemplo.com',
    })
  })
})
