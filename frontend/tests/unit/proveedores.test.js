import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

const calls = vi.hoisted(() => ({ api: vi.fn() }))
vi.mock('@/composables/useCompras', async (original) => ({
  ...(await original()),
  comprasApi: (method, args) => calls.api(method.split('.').at(-1), args),
}))
vi.mock('@/stores/global', () => ({
  globalStore: () => ({ $socket: { on: vi.fn(), off: vi.fn() } }),
}))
const push = vi.fn()
const replace = vi.fn()
const route = { params: {}, query: {} }
vi.mock('vue-router', () => ({
  useRoute: () => route,
  useRouter: () => ({ push, replace }),
}))

import MensajePorSalir from '@/components/compras/proveedores/MensajePorSalir.vue'
import CosasProveedor from '@/components/compras/proveedores/CosasProveedor.vue'
import ComprasProveedores from '@/pages/ComprasProveedores.vue'
import { threadRows } from '@/composables/useProveedores'

vi.mock('frappe-ui', async () =>
  (await import('./helpers/frappeUi.js')).frappeUi([
    'call',
    'createResource',
    'dayjs',
    'dayjsLocal',
    'getConfig',
    'setConfig',
    'toast',
  ]),
)

const __ = (text, r) => text.replace(/{(\d+)}/g, (m, n) => r?.[n] ?? m)
const settle = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve()
  await nextTick()
}
/** Mount one component on its own: its root, its text and what it emitted. */
function mount(component, props = {}) {
  const done = vi.fn()
  const root = document.createElement('div')
  const app = createApp({
    render: () => h(component, { ...props, onDone: done }),
  })
  app.config.globalProperties.__ = __
  app.config.warnHandler = () => {}
  app.component('RouterLink', {
    render() {
      return h('a', this.$slots.default?.())
    },
  })
  app.mount(root)
  const all = (css) => [...root.querySelectorAll(css)]
  return {
    done,
    all,
    find: (css) => root.querySelector(css),
    text: () => root.textContent,
    button: (words) => all('button').find((b) => b.textContent.includes(words)),
  }
}
vi.stubGlobal('__', __)
vi.mock('@/components/ui', async (original) => {
  const { h } = await import('vue')
  const plain = (tag) => ({
    render() {
      return h(
        tag,
        Object.values(this.$slots).flatMap((slot) => slot()),
      )
    },
  })
  return {
    ...(await original()),
    AppBar: plain('header'),
    ListRow: plain('div'),
    Fab: plain('i'),
  }
})

beforeEach(() => {
  calls.api.mockReset()
  route.params = {}
})

describe('a supplier’s thread', () => {
  it('folds runs of promotions and never what matters', () => {
    const m = (name, more) => ({
      name,
      sentido: 'Entrante',
      clase: 'platica',
      ...more,
    })
    const rows = threadRows([
      m('a', { clase: 'promocion' }),
      m('b', { clase: 'automatico' }),
      m('c'),
      m('d', { clase: 'promocion', cosa: 'G20 a $320: pagas $350' }),
    ])
    expect(rows.map((r) => [r.quiet, r.items.length])).toEqual([
      [true, 2],
      [false, 1],
      [false, 1],
    ])
  })

  it('shows two things and the rest on a tap, an account whole', async () => {
    const things = [
      { name: '1', cosa: 'Otra cuenta', tema: 'cuenta', destino: 'preguntar' },
      { name: '2', cosa: 'Pregunta', tema: 'otra', destino: 'preguntar' },
      { name: '3', cosa: 'Bajó', tema: '', destino: 'guardar' },
    ]
    const w = mount(CosasProveedor, { things, canWrite: true })
    expect(w.text()).not.toContain('Bajó')
    expect(w.find('span.line-clamp-2').textContent.trim()).toBe('Pregunta')
    w.button('See the 3 things').click()
    await nextTick()
    expect(w.text()).toContain('Bajó')
  })
})

describe('a message that has not left', () => {
  const message = {
    name: 'm1',
    texto: '¿A cómo?',
    estado: 'Por aprobar',
    paso: 'pedir_precio',
  }
  it('sends the words as changed, once', async () => {
    calls.api.mockResolvedValue({ estado: 'Enviado' })
    const w = mount(MensajePorSalir, { message, canWrite: true, lead: true })
    const field = w.find('textarea')
    field.value = '¿A cómo la G20?'
    field.dispatchEvent(new Event('input'))
    await nextTick()
    w.find('[data-enviar]').click()
    await settle()
    expect(calls.api).toHaveBeenCalledWith('mensaje_enviar', {
      mensaje: 'm1',
      texto: '¿A cómo la G20?',
      modo: '',
    })
    expect(w.done).toHaveBeenCalledTimes(1)
  })

  it('past 24 hours offers the ways left instead of failing', async () => {
    calls.api.mockImplementation((method, args) =>
      Promise.resolve(
        args.modo === 'enlace'
          ? { estado: 'Por aprobar', enlace: 'https://wa.me/1' }
          : {
              estado: 'Por aprobar',
              fuera_de_ventana: true,
              opciones: ['correo', 'enlace'],
            },
      ),
    )
    const w = mount(MensajePorSalir, { message, canWrite: true })
    w.find('[data-enviar]').click()
    await settle()
    expect(w.done).not.toHaveBeenCalled()
    expect(w.find('a').getAttribute('href')).toBe('https://wa.me/1')
    expect(w.button('By email')).toBeTruthy()
    expect(w.button('With the template')).toBeFalsy()
  })

  it('gives whoever only sees no way to send', () => {
    const w = mount(MensajePorSalir, { message })
    expect(w.all('button')).toHaveLength(0)
    expect(w.find('textarea').disabled).toBe(true)
  })
})

describe('the suppliers’ page', () => {
  const open = async (estado) => {
    calls.api.mockImplementation((method) =>
      Promise.resolve(
        method === 'estado'
          ? estado
          : method === 'conversaciones'
            ? { filas: [], hay_mas: false, cosas: 0 }
            : { filas: [] },
      ),
    )
    const w = mount(ComprasProveedores)
    await settle()
    return w
  }
  it('off: the owner turns it on, nobody else is asked anything', async () => {
    const owner = await open({ activo: false, dueno: true, puede: true })
    expect(owner.text()).toContain('Turn on')
    const other = await open({ activo: false, dueno: false, puede: false })
    expect(other.text()).toContain('Ask the owner to let you see')
    expect(other.text()).not.toContain('Turn on')
    expect(calls.api.mock.calls.map((c) => c[0])).not.toContain(
      'conversaciones',
    )
  })
  it('without access it reads nothing of any supplier', async () => {
    calls.api.mockClear()
    const w = await open({ activo: true, dueno: false, puede: false })
    expect(calls.api.mock.calls.map((c) => c[0])).toEqual(['estado'])
    expect(w.find('[data-ajustes]')).toBeNull()
  })
  it('with one task only, it shows the task and no conversations', async () => {
    await open({ activo: true, dueno: false, puede: true, todos: false })
    const asked = calls.api.mock.calls.map((c) => c[0])
    expect(asked).toContain('encargos')
    expect(asked).not.toContain('conversaciones')
  })
})
