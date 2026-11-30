// Más › Tiendas (doco erp_experience/tiendas.py, S50): each store's registers,
// safes and managers with what they move through the assistant, and the
// switch that lets the managers run their store there. A tap saves at once
// and a refusal puts the screen back.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

const state = vi.hoisted(() => ({
  call: vi.fn(),
  error: vi.fn(),
}))
vi.mock('frappe-ui', async () => {
  const { h } = await import('vue')
  return {
    call: (...args) => state.call(...args),
    toast: { success: vi.fn(), error: (...args) => state.error(...args) },
    Button: {
      props: ['label'],
      setup:
        (p, { attrs }) =>
        () =>
          h('button', { ...attrs }, p.label),
    },
  }
})
vi.mock('@/composables/breakpoint', async () => {
  const { ref } = await import('vue')
  return { isMobile: ref(false) }
})
vi.mock('@/components/ui', async () => {
  const { h } = await import('vue')
  return {
    AppBar: { render: () => null },
    Fab: {
      props: ['label'],
      setup:
        (p, { attrs }) =>
        () =>
          h('button', { ...attrs }, p.label),
    },
    BottomSheet: {
      props: ['open', 'title'],
      setup:
        (p, { slots }) =>
        () =>
          p.open
            ? h('section', { 'data-sheet': '' }, [
                slots.default?.(),
                h('footer', slots.actions?.()),
              ])
            : null,
    },
    Field: {
      props: ['modelValue', 'label'],
      emits: ['update:modelValue'],
      setup:
        (p, { emit, attrs }) =>
        () =>
          h('input', {
            ...attrs,
            value: p.modelValue,
            onInput: (e) => emit('update:modelValue', e.target.value),
          }),
    },
    EmptyState: {
      props: ['title'],
      setup: (p) => () => h('p', { 'data-empty': '' }, p.title),
    },
    ListGroup: {
      setup:
        (_p, { slots, attrs }) =>
        () =>
          h('div', { ...attrs }, slots.default?.()),
    },
    Switch: {
      props: ['modelValue', 'label', 'disabled'],
      emits: ['update:modelValue'],
      setup:
        (p, { emit, attrs }) =>
        () =>
          h('label', { ...attrs }, [
            h('span', p.label),
            h('button', {
              role: 'switch',
              'aria-checked': String(Boolean(p.modelValue)),
              disabled: p.disabled,
              onClick: () => emit('update:modelValue', !p.modelValue),
            }),
          ]),
    },
  }
})

import Tiendas from '@/pages/Tiendas.vue'

globalThis.__ ??= (text, args = []) =>
  String(text).replace(/\{(\d+)\}/g, (_, index) => args[index] ?? '')

const PAGE = {
  ajustes: { encargados_asistente: 0, gastos_compartidos: 'aparte' },
  separar: true,
  tiendas: [
    {
      key: 'TIENDA1',
      label: 'Centro',
      company: 'Grupo Ejemplo',
      currency: 'USD',
      ventas_mes: 12000,
      utilidad_mes: 2500,
      comparte_centro: true,
      registros: ['Caja Centro'],
      almacenes: ['Centro - GE'],
      cajas_fuertes: [{ name: 'CASH-SAFE-1', title: 'Caja fuerte Centro' }],
      encargados: [
        {
          user: 'ana@example.com',
          name: 'Ana López',
          employee: 'HR-EMP-1',
          tope_tarjeta: 1000,
          tope_dia: null,
        },
        {
          user: 'luis@example.com',
          name: 'Luis Ruiz',
          employee: null,
          tope_tarjeta: 0,
          tope_dia: 0,
        },
      ],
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
async function mount(page = PAGE) {
  state.call.mockResolvedValueOnce(JSON.parse(JSON.stringify(page)))
  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp({ render: () => h(Tiendas) })
  app.config.globalProperties.__ = globalThis.__
  app.component('RouterLink', {
    props: ['to'],
    setup:
      (p, { slots, attrs }) =>
      () =>
        h('a', { href: p.to, ...attrs }, slots.default?.()),
  })
  app.mount(host)
  await flush()
}
const $ = (sel) => host.querySelector(sel)

afterEach(() => {
  app?.unmount()
  host?.parentNode?.removeChild(host)
  state.call.mockReset()
  state.error.mockReset()
})

describe('Tiendas', () => {
  it('shows each store with its registers, safes and managers', async () => {
    await mount()
    expect(state.call).toHaveBeenCalledWith(
      'doco.erp_experience.tiendas.pagina',
    )
    const store = $('[data-tienda="TIENDA1"]')
    expect(store.textContent).toContain('Centro')
    expect(store.textContent).toContain('Caja Centro')
    expect(store.textContent).toContain('Caja fuerte Centro')
    const ana = $('[data-tienda-encargado="ana@example.com"]')
    expect(ana.getAttribute('href')).toBe('/equipo/persona/HR-EMP-1')
    expect(ana.textContent).toContain('no limit')
    expect(ana.textContent).toMatch(/1,000/)
    const luis = $('[data-tienda-encargado="luis@example.com"]')
    expect(luis.tagName).toBe('DIV')
    expect(luis.textContent).toContain('Moves no money through the assistant')
    expect(store.textContent).not.toContain('Grupo Ejemplo')
  })

  it('the switch saves at once and a refusal puts it back', async () => {
    await mount()
    const sw = () => $('[data-tiendas-encargados] [role="switch"]')
    expect(sw().getAttribute('aria-checked')).toBe('false')
    state.call.mockResolvedValueOnce({
      ...PAGE,
      ajustes: { encargados_asistente: 1 },
    })
    sw().click()
    await flush()
    expect(state.call).toHaveBeenLastCalledWith(
      'doco.erp_experience.tiendas.guardar',
      { cambios: { encargados_asistente: 1 } },
    )
    expect(sw().getAttribute('aria-checked')).toBe('true')
    state.call.mockRejectedValueOnce(new Error('no'))
    sw().click()
    await flush()
    expect(state.error).toHaveBeenCalled()
    expect(sw().getAttribute('aria-checked')).toBe('true')
  })

  it('the businesses switch says what the other businesses see', async () => {
    await mount()
    const sw = () => $('[data-tiendas-negocios] [role="switch"]')
    const line = () => $('[data-tiendas-negocios-estado]').textContent
    expect(sw().getAttribute('aria-checked')).toBe('false')
    expect(line()).toContain('do not see this one')
    state.call.mockResolvedValueOnce({
      ...PAGE,
      ajustes: { ...PAGE.ajustes, mostrar_en_mis_negocios: 1 },
    })
    sw().click()
    await flush()
    expect(state.call).toHaveBeenLastCalledWith(
      'doco.erp_experience.tiendas.guardar',
      { cambios: { mostrar_en_mis_negocios: 1 } },
    )
    expect(sw().getAttribute('aria-checked')).toBe('true')
    expect(line()).toContain('sales, profit, cash and stock')
  })

  it('says the month per store and separates the profit', async () => {
    await mount()
    const month = $('[data-tienda="TIENDA1"] [data-tienda-mes]').textContent
    expect(month).toMatch(/12,000/)
    expect(month).toMatch(/2,500/)
    expect(month).toContain('together with another store')
    state.call.mockResolvedValueOnce({ ...PAGE, separar: false })
    $('[data-tiendas-separar] button').click()
    await flush()
    expect(state.call).toHaveBeenLastCalledWith(
      'doco.erp_experience.tiendas.separar_utilidad',
    )
    expect($('[data-tiendas-separar]')).toBeNull()
  })

  it('picks how the shared expenses read', async () => {
    await mount()
    state.call.mockResolvedValueOnce({
      ...PAGE,
      ajustes: { ...PAGE.ajustes, gastos_compartidos: 'por_ventas' },
    })
    $('[data-testid="tiendas-gastos-por_ventas"]').click()
    await flush()
    expect(state.call).toHaveBeenLastCalledWith(
      'doco.erp_experience.tiendas.guardar',
      { cambios: { gastos_compartidos: 'por_ventas' } },
    )
    expect(
      $('[data-testid="tiendas-gastos-por_ventas"]').getAttribute(
        'aria-pressed',
      ),
    ).toBe('true')
  })

  it('opens another store after showing what it makes', async () => {
    await mount()
    $('[data-tiendas-abrir]').click()
    await flush()
    const name = $('[data-tiendas-abrir-nombre]')
    name.value = 'Mazatlán'
    name.dispatchEvent(new Event('input'))
    await flush()
    state.call.mockResolvedValueOnce({
      ok: true,
      plan: { notes: [] },
      summary: { Como: 'Centro', Caja: 'Mazatlán' },
    })
    $('[data-tiendas-abrir-boton]').click()
    await flush()
    expect(state.call).toHaveBeenLastCalledWith(
      'doco.erp_experience.abrir_tienda.preparar',
      { nombre: 'Mazatlán', como: 'Centro', encargado: null },
    )
    expect($('[data-tiendas-abrir-resumen]').textContent).toContain('Mazatlán')
    state.call.mockResolvedValueOnce(PAGE)
    $('[data-tiendas-abrir-boton]').click()
    await flush()
    expect(state.call).toHaveBeenLastCalledWith(
      'doco.erp_experience.abrir_tienda.abrir',
      { nombre: 'Mazatlán', como: 'Centro', encargado: null },
    )
    expect($('[data-sheet]')).toBeNull()
  })

  it('says why a store cannot be opened', async () => {
    await mount()
    $('[data-tiendas-abrir]').click()
    await flush()
    const name = $('[data-tiendas-abrir-nombre]')
    name.value = 'Centro'
    name.dispatchEvent(new Event('input'))
    await flush()
    state.call.mockResolvedValueOnce({
      ok: false,
      message: 'ya hay una tienda que se llama «Centro»',
    })
    $('[data-tiendas-abrir-boton]').click()
    await flush()
    expect($('[data-tiendas-abrir-error]').textContent).toContain('ya hay')
  })

  it('says when there is no store', async () => {
    await mount({ ...PAGE, tiendas: [] })
    expect($('[data-empty]').textContent).toBe('No stores yet')
  })
})
