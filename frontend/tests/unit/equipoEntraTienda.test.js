// A person's store where they are hired: the invitation asks for it with the
// obvious one chosen, and Equipo's list says who has none, with the way to fix it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'

const state = vi.hoisted(() => ({ call: vi.fn(), api: vi.fn(), boot: null }))
vi.mock('frappe-ui', async () => ({
  ...(await (
    await import('./helpers/frappeUi.js')
  ).frappeUi(['Avatar', 'Badge', 'Button', 'call', 'createResource', 'toast'])),
  call: (...args) => state.call(...args),
}))
vi.mock('@/composables/useEquipo', async (importOriginal) => {
  const { ref } = await import('vue')
  state.boot = ref(null)
  return {
    ...(await importOriginal()),
    equipoBoot: state.boot,
    loadEquipoBoot: async () => state.boot.value,
    equipoApi: (...args) => state.api(...args),
  }
})
vi.mock('@/components/shell/ModuleLayout.vue', async () => {
  const { h } = await import('vue')
  return {
    default: {
      setup:
        (_, { slots }) =>
        () =>
          h('main', slots.default?.()),
    },
  }
})
vi.mock('@/components/ui', async (importOriginal) => {
  const { h } = await import('vue')
  return {
    ...(await importOriginal()),
    BottomSheet: {
      props: ['open', 'title'],
      setup:
        (props, { slots }) =>
        () =>
          props.open
            ? h('section', { 'data-hoja': props.title }, [
                slots.default?.(),
                slots.actions?.(),
              ])
            : null,
    },
  }
})

import InvitarSheet from '@/components/primeros/InvitarSheet.vue'
import Equipo from '@/pages/Equipo.vue'

const CENTRO = { name: 'T-1', label: 'Centro' }
const NORTE = { name: 'T-2', label: 'Norte' }
const STORES = { shops: [CENTRO, NORTE], shop: 'T-1' }

let app, root
const translate = (text, values) =>
  String(text).replace(/{(\d+)}/g, (m, i) => values?.[i] ?? m)
const settle = async () => {
  for (let i = 0; i < 12; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0))
    await nextTick()
  }
}
const $ = (sel) => document.querySelector(sel)
const $id = (id) => $(`[data-testid="${id}"]`)
async function write(el, value, event = 'input') {
  el.value = value
  el.dispatchEvent(new Event(event))
  await settle()
}

async function mount(component, plugins = []) {
  root = document.createElement('div')
  document.body.appendChild(root)
  app = createApp(component)
  for (const plugin of plugins) app.use(plugin)
  app.config.globalProperties.__ = translate
  app.mount(root)
  await settle()
}

beforeEach(() => {
  window.__ = translate
  state.call.mockReset()
  state.api.mockReset()
})
afterEach(() => {
  app?.unmount()
  document.body.innerHTML = ''
})

describe('the invitation', () => {
  const PUESTOS = {
    perfiles: [
      { name: 'Cajero', description: 'Vende', pos: false },
      { name: 'Dueño', description: 'Todo', pos: false },
    ],
    pos_profiles: [],
    pos_default: '',
  }
  function site({ tiendas }) {
    state.call.mockImplementation(async (method) => {
      if (method === 'abordo.api.invitar_opciones') return PUESTOS
      if (method.endsWith('.oferta')) {
        if (tiendas instanceof Error) throw tiendas
        return tiendas
      }
      return { user: 'x', entrega: 'enlace', tienda: 'Entra a la tienda.' }
    })
  }
  const open = () => mount({ render: () => h(InvitarSheet, { open: true }) })
  async function fill(puesto) {
    await write($('[data-field="nombre"] input'), 'Eva')
    await write($('[data-field="email"] input'), 'eva@example.com')
    ;[...document.querySelectorAll('[data-field="perfil"] button')]
      .find((b) => b.textContent.includes(puesto))
      .click()
    await settle()
  }
  async function send() {
    $('form').dispatchEvent(new Event('submit'))
    await settle()
    return state.call.mock.lastCall
  }

  it('comes with the obvious shop, and account and place go in one call', async () => {
    site({ tiendas: { ...STORES, ven_todas: ['Dueño'] } })
    await open()
    await fill('Cajero')
    expect($id('invitar-tienda').value).toBe('T-1')
    const [method, values] = await send()
    expect(method).toBe('doco.erp_experience.equipo_tiendas.invitar')
    expect(values).toMatchObject({ perfil: 'Cajero', tienda: 'T-1' })
    expect($id('invitar-en-tienda').textContent).toContain('Entra a la tienda.')
  })

  it('left empty, the person is invited without a place', async () => {
    site({ tiendas: { ...STORES, ven_todas: [] } })
    await open()
    await fill('Cajero')
    await write($id('invitar-tienda'), '', 'change')
    const [method, values] = await send()
    expect(method).toBe('abordo.api.invitar_usuario')
    expect(values).not.toHaveProperty('tienda')
  })

  it('a puesto that sees every shop is not asked for one', async () => {
    site({ tiendas: { ...STORES, ven_todas: ['Dueño'] } })
    await open()
    await fill('Dueño')
    expect($id('invitar-tienda')).toBeNull()
    const [method] = await send()
    expect(method).toBe('abordo.api.invitar_usuario')
  })

  it.each([
    ['no shops', null],
    ['an older doco', new Error('404')],
  ])('with %s it is the invitation it was', async (_name, tiendas) => {
    site({ tiendas })
    await open()
    await fill('Cajero')
    expect($id('invitar-tienda')).toBeNull()
    const [method, values] = await send()
    expect(method).toBe('abordo.api.invitar_usuario')
    expect(values).not.toHaveProperty('tienda')
  })
})

describe('Equipo’s list', () => {
  const EVA = { user: 'eva@example.com', full_name: 'Eva Ruiz', status: 'x' }
  async function list(page) {
    state.boot.value = { enabled: true, capabilities: { read: true } }
    state.api.mockImplementation(async (method) =>
      method === 'list_people' ? { counts: {}, ...page } : { message: 'Listo' },
    )
    const router = createRouter({
      history: createMemoryHistory('/crm'),
      routes: [{ path: '/equipo', name: 'Equipo', component: Equipo }],
    })
    router.push('/equipo')
    await router.isReady()
    await mount({ render: () => h(RouterView) }, [router])
  }

  it('says who has no shop and places them in two taps', async () => {
    await list({
      rows: [{ ...EVA, sin_tienda: 'Shop Manager' }],
      tiendas: STORES,
    })
    expect($id('equipo-row-sin-tienda').textContent).toContain('No shop')
    $id('equipo-dar-tienda').click()
    await vi.waitFor(() => expect($id('tienda-guardar')).not.toBeNull())
    expect($('[data-tienda="T-1"]').getAttribute('aria-checked')).toBe('true')
    expect($('[data-nivel="Shop Manager"]').getAttribute('aria-checked')).toBe(
      'true',
    )
    $id('tienda-guardar').click()
    await settle()
    expect(state.api).toHaveBeenCalledWith(
      'doco.erp_experience.equipo.set_shop_access',
      {
        user: 'eva@example.com',
        shop: 'T-1',
        level: 'Shop Manager',
        enabled: 1,
      },
    )
    expect(state.api.mock.lastCall[0]).toBe('list_people')
  })

  it('a row the server did not mark says nothing', async () => {
    await list({ rows: [EVA], tiendas: null })
    expect($id('equipo-row-name').textContent).toContain('Eva Ruiz')
    expect($id('equipo-row-sin-tienda')).toBeNull()
    expect($id('equipo-dar-tienda')).toBeNull()
  })
})
