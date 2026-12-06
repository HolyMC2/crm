// Whose price list it is and when a list is old: the workbench's supplier
// chip and its sheet (/compras/lista/:name, doco lista_precios.set_supplier),
// and the «Lista vieja después de» stepper in Por comprar › Ajustes.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createApp, h, nextTick } from 'vue'

const state = vi.hoisted(() => ({ api: vi.fn() }))

vi.mock('@/composables/useCompras', async (original) => ({
  ...(await original()),
  comprasApi: (...args) => state.api(...args),
}))
vi.mock('@/components/ui', async () => {
  const { h } = await import('vue')
  return {
    BottomSheet: {
      props: ['open', 'title', 'ariaLabel'],
      setup:
        (p, { slots }) =>
        () =>
          p.open
            ? h('div', { 'data-sheet': p.title || p.ariaLabel }, [
                slots.default?.(),
                slots.actions?.(),
              ])
            : null,
    },
    Segmented: { props: ['modelValue', 'options'], setup: () => () => null },
    ChipGroup: { props: ['modelValue', 'options'], setup: () => () => null },
  }
})

import ListaProveedor from '@/components/compras/lista/ListaProveedor.vue'
import PorComprarAjustes from '@/components/compras/porcomprar/PorComprarAjustes.vue'

const here = dirname(fileURLToPath(import.meta.url))
const flush = async () => {
  for (let i = 0; i < 8; i += 1) {
    await Promise.resolve()
    await nextTick()
  }
}

let host, app
beforeEach(() => {
  state.api.mockReset()
  host = document.createElement('div')
  document.body.appendChild(host)
})
afterEach(() => {
  app?.unmount()
  host.remove()
  vi.useRealTimers()
})
function mount(component, props) {
  app = createApp({ render: () => h(component, props) })
  app.config.globalProperties.__ = globalThis.__
  app.mount(host)
}

describe('the supplier sheet', () => {
  const SUGGESTED = [
    { value: 'SUP-NORTE', label: 'Norte' },
    { value: 'SUP-SUR', label: 'Sur Celulares' },
  ]

  it('opens on the likeliest suppliers; a tap picks, «Guardar» sets', async () => {
    const load = vi.fn().mockResolvedValue(SUGGESTED)
    const save = vi.fn()
    mount(ListaProveedor, {
      open: true,
      title: 'norte-lista-1.jpg',
      value: '',
      load,
      onSave: save,
    })
    await flush()
    expect(load).toHaveBeenCalledWith('')
    const rows = [...host.querySelectorAll('[data-lista-proveedor-opcion]')]
    expect(rows.map((r) => r.textContent.trim())).toEqual([
      'Norte',
      'Sur Celulares',
    ])
    const guardar = host.querySelector('[data-lista-proveedor-guardar]')
    expect(guardar.disabled).toBe(true)
    rows[0].click()
    await flush()
    // a tap in the sheet's list never acts on its own
    expect(save).not.toHaveBeenCalled()
    expect(rows[0].getAttribute('aria-pressed')).toBe('true')
    guardar.click()
    expect(save).toHaveBeenCalledWith('SUP-NORTE')
  })

  it('searches what is typed, and keeps «Guardar» off on the supplier it already has', async () => {
    vi.useFakeTimers()
    const load = vi
      .fn()
      .mockResolvedValueOnce(SUGGESTED)
      .mockResolvedValueOnce([{ value: 'SUP-ESTE', label: 'Este' }])
    mount(ListaProveedor, {
      open: true,
      value: 'SUP-NORTE',
      load,
      onSave: vi.fn(),
    })
    await flush()
    expect(host.querySelector('[data-lista-proveedor-guardar]').disabled).toBe(
      true,
    )
    const input = host.querySelector('[data-lista-proveedor-buscar]')
    input.value = 'est'
    input.dispatchEvent(new Event('input'))
    await vi.advanceTimersByTimeAsync(300)
    await flush()
    expect(load).toHaveBeenLastCalledWith('est')
    expect(
      [...host.querySelectorAll('[data-lista-proveedor-opcion]')].map((r) =>
        r.textContent.trim(),
      ),
    ).toEqual(['Este'])
  })
})

describe('the workbench wiring', () => {
  const page = readFileSync(
    resolve(here, '../../src/pages/CompraLista.vue'),
    'utf8',
  )

  it('sets the supplier from the chip or from a suggested chip in one tap', () => {
    expect(page).toContain("call('set_supplier', {")
    expect(page).toContain("call('supplier_options', { catalogo: props.name")
    expect(page).toContain('data-lista-proveedor-sugerido')
    expect(page).toContain('@click="saveProveedor(option.value)"')
    // the supplier is set where the list is, not in Restock
    expect(page).not.toContain(
      'Name the supplier of this list in Restock before ordering from it.',
    )
  })
})

describe('Por comprar › Ajustes: the old-list stepper', () => {
  const API = 'doco.workspaces.por_comprar'
  const settings = (over = {}) => ({
    on: 1,
    weeks: 8,
    cycle: 14,
    lead: 7,
    groups: [],
    warehouses: [],
    receive_at: '',
    asks_receive_at: false,
    options: { weeks: [4, 8, 12], groups: [], warehouses: [] },
    ...over,
  })
  const answer = (view) =>
    state.api.mockImplementation(async (method, args) =>
      method === `${API}.settings` ? view : { ...view, ...args },
    )
  const saved = () =>
    state.api.mock.calls.filter(([m]) => m === `${API}.save_settings`)

  it('reads the shop’s days, steps them and saves them back', async () => {
    answer(settings({ list_days: 30 }))
    mount(PorComprarAjustes, { open: true })
    await flush()
    const stepper = host.querySelector('[data-pc-lista-vieja]')
    expect(stepper.textContent).toContain('30')
    stepper.querySelector('button:first-of-type').click()
    await flush()
    host.querySelector('[data-pc-guardar]').click()
    await flush()
    expect(saved()[0][1]).toMatchObject({ list_days: 29, cycle: 14, lead: 7 })
  })

  it('a server without the days shows no stepper and sends none', async () => {
    answer(settings())
    mount(PorComprarAjustes, { open: true })
    await flush()
    expect(host.querySelector('[data-pc-lista-vieja]')).toBeNull()
    host.querySelector('[data-pc-guardar]').click()
    await flush()
    expect(saved()[0][1]).not.toHaveProperty('list_days')
  })
})
