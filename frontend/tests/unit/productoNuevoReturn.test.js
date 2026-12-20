// Nuevo producto opened from Hoy's «Agregar producto» (return_to): the saved
// product goes back to Hoy saying which, and «Cancelar» goes back too. Without a
// return the product opens as before.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'

const state = vi.hoisted(() => ({ api: vi.fn(), boot: null }))
vi.mock('@/composables/useProductos', async (importOriginal) => {
  const { ref } = await import('vue')
  state.boot = ref({ enabled: true, capabilities: { create_item: true } })
  return {
    ...(await importOriginal()),
    productosBoot: state.boot,
    loadProductosBoot: async () => state.boot.value,
    productosApi: (...args) => state.api(...args),
  }
})
vi.mock('frappe-ui', async (importOriginal) => ({
  ...(await importOriginal()),
  toast: { error: vi.fn(), success: vi.fn() },
}))
vi.mock('@/components/Controls/Link.vue', async () => {
  const { h } = await import('vue')
  return {
    default: {
      props: ['modelValue', 'label'],
      emits: ['update:modelValue'],
      setup:
        (props, { emit }) =>
        () =>
          h('input', {
            'data-link': props.label,
            value: props.modelValue,
            onInput: (e) => emit('update:modelValue', e.target.value),
          }),
    },
  }
})

import { toast } from 'frappe-ui'
import ProductoNuevo from '@/pages/ProductoNuevo.vue'
import { productOnTheWay } from '@/components/productos/enCamino'

let app, root
const flush = async () => {
  for (let i = 0; i < 10; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0))
    await nextTick()
  }
}
async function mount(path) {
  state.api.mockImplementation(async (method) =>
    method === 'create_item'
      ? { name: 'COCA-600', item_name: 'Coca 600' }
      : { rows: [] },
  )
  const page = { render: () => h('p', 'page') }
  const router = createRouter({
    history: createMemoryHistory('/crm'),
    routes: [
      {
        path: '/productos/nuevo',
        name: 'ProductoNuevo',
        component: ProductoNuevo,
      },
      { path: '/productos', name: 'Productos', component: page },
      { path: '/productos/:item', name: 'Producto', component: page },
      { path: '/hoy', name: 'Hoy', component: page },
    ],
  })
  router.push(path)
  await router.isReady()
  root = document.createElement('div')
  document.body.appendChild(root)
  app = createApp({ render: () => h(RouterView) })
  app.use(router)
  app.config.globalProperties.__ = (text, values) =>
    String(text).replace(/{(\d+)}/g, (m, i) => values?.[i] ?? m)
  window.__ = app.config.globalProperties.__
  app.mount(root)
  await flush()
  return router
}
// The return helpers load on the first save or cancel: wait for the route.
async function until(check, tries = 300) {
  for (let i = 0; i < tries && !check(); i++) {
    await new Promise((resolve) => setTimeout(resolve, 10))
    await nextTick()
  }
}
function fill() {
  for (const [selector, value] of [
    ['[data-field="item_name"] input', 'Coca 600'],
    ['[data-link="Group"]', 'Bebidas'],
    ['[data-field="rate"] input', '22'],
  ]) {
    const input = root.querySelector(selector)
    input.value = value
    input.dispatchEvent(new Event('input'))
  }
}
afterEach(() => {
  app?.unmount()
  root?.remove()
  state.api.mockReset()
})

const FROM_HOY = '/productos/nuevo?return_to=%2Fcrm%2Fhoy&return_label=Hoy'

// What a create answers, held until the test lets it go.
function holdCreate() {
  const held = {}
  state.api.mockImplementation((method) =>
    method === 'create_item'
      ? new Promise((resolve, reject) =>
          Object.assign(held, { resolve, reject }),
        )
      : Promise.resolve({ rows: [] }),
  )
  return held
}

describe('a new product from Hoy', () => {
  it('goes back to Hoy at the tap, and the saved product follows the answer', async () => {
    const router = await mount(FROM_HOY)
    const created = holdCreate()
    fill()
    await flush()
    root.querySelector('form').dispatchEvent(new Event('submit'))
    await until(() => router.currentRoute.value.path === '/hoy')
    expect(router.currentRoute.value.query).toEqual({})
    created.resolve({ name: 'COCA-600', item_name: 'Coca 600' })
    await until(() => router.currentRoute.value.query.done)
    expect(router.currentRoute.value.path).toBe('/hoy')
    expect(router.currentRoute.value.query).toEqual({ done: 'Item:COCA-600' })
  })

  it('«Cancelar» goes back to Hoy', async () => {
    const router = await mount(FROM_HOY)
    const cancel = [...root.querySelectorAll('button')].find(
      (b) => b.textContent.trim() === 'Cancel',
    )
    cancel.click()
    await until(() => router.currentRoute.value.path === '/hoy')
    expect(router.currentRoute.value.fullPath).toBe('/hoy')
  })

  it('the form opens on its fields: no sentence under the title or the barcode', async () => {
    await mount('/productos/nuevo')
    expect(root.textContent).toContain('New product')
    expect(root.textContent).not.toContain('Only what you need')
    expect(root.textContent).not.toContain('printed on the package')
  })

  it('without a return the product opens at the tap with the typed name; the real one follows the answer', async () => {
    const router = await mount('/productos/nuevo')
    const created = holdCreate()
    fill()
    await flush()
    root.querySelector('form').dispatchEvent(new Event('submit'))
    await until(() => router.currentRoute.value.path !== '/productos/nuevo')
    const standIn = router.currentRoute.value.path.split('/').pop()
    expect(productOnTheWay(standIn)).toEqual({ item_name: 'Coca 600' })
    created.resolve({ name: 'COCA-600', item_name: 'Coca 600' })
    await until(() => router.currentRoute.value.path === '/productos/COCA-600')
    expect(router.currentRoute.value.query).toEqual({ creado: '1' })
    expect(productOnTheWay(standIn)).toBeNull()
  })

  it('a refused create comes back to the form as typed, with the reason', async () => {
    const router = await mount('/productos/nuevo')
    const created = holdCreate()
    fill()
    await flush()
    root.querySelector('form').dispatchEvent(new Event('submit'))
    await until(() => router.currentRoute.value.path !== '/productos/nuevo')
    expect(router.currentRoute.value.path).toMatch(/^\/productos\/nuevo-/)
    const why = 'Ya hay un producto con el código 7501.'
    created.reject(
      Object.assign(new Error(why), { status: 417, messages: [why] }),
    )
    await until(() => router.currentRoute.value.path === '/productos/nuevo')
    await until(() => root.querySelector('[data-nuevo-error]'))
    expect(root.querySelector('[data-field="item_name"] input').value).toBe(
      'Coca 600',
    )
    expect(root.querySelector('[data-field="rate"] input').value).toBe('22')
    expect(root.querySelector('[data-nuevo-error]').textContent).toContain(why)
  })

  it('a create refused after the worker left says why in a toast whose «Abrir» brings the form back as typed', async () => {
    const router = await mount('/productos/nuevo')
    const created = holdCreate()
    toast.error.mockClear()
    fill()
    await flush()
    root.querySelector('form').dispatchEvent(new Event('submit'))
    await until(() => router.currentRoute.value.path !== '/productos/nuevo')
    await router.push('/hoy')
    const why = 'Ya hay un producto con el código 7501.'
    created.reject(
      Object.assign(new Error(why), { status: 417, messages: [why] }),
    )
    await until(() => toast.error.mock.calls.length)
    const [said, { action }] = toast.error.mock.calls[0]
    expect(said).toBe(`«Coca 600» was not created: ${why}`)
    expect(router.currentRoute.value.path).toBe('/hoy')
    expect(action.label).toBe('Open it')
    action.onClick()
    await until(() => root.querySelector('[data-nuevo-error]'))
    expect(router.currentRoute.value.path).toBe('/productos/nuevo')
    expect(root.querySelector('[data-field="item_name"] input').value).toBe(
      'Coca 600',
    )
    expect(root.querySelector('[data-nuevo-error]').textContent).toContain(why)
  })

  it('a lost answer goes again as the same request before anything reads as failed', async () => {
    const router = await mount('/productos/nuevo')
    let tries = 0
    state.api.mockImplementation(async (method) => {
      if (method !== 'create_item') return { rows: [] }
      tries += 1
      if (tries === 1)
        throw Object.assign(new Error('offline'), { offline: true })
      return { name: 'COCA-600', item_name: 'Coca 600' }
    })
    fill()
    await flush()
    root.querySelector('form').dispatchEvent(new Event('submit'))
    await until(() => router.currentRoute.value.path === '/productos/COCA-600')
    const ids = state.api.mock.calls
      .filter(([method]) => method === 'create_item')
      .map(([, args]) => args.request_id)
    expect(ids).toHaveLength(2)
    expect(ids[0]).toBe(ids[1])
  })
})
