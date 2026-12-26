// Puestos al día (F-222, F-223): Equipo shows which puestos are behind, what
// each already-hired person would gain, completes them in one tap of the owner,
// and PuestoSheet puts «Ojo» warnings at the top above the fold on 412px phones.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'

const state = vi.hoisted(() => ({ api: vi.fn(), boot: null }))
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

import {
  behindPuestos,
  behindSummaryLine,
  personGainLines,
  puestoGainsText,
} from '@/composables/useEquipo'
import PuestoSheet from '@/components/equipo/PuestoSheet.vue'
import Equipo from '@/pages/Equipo.vue'

vi.mock('frappe-ui', async () =>
  (await import('./helpers/frappeUi.js')).frappeUi([
    'Avatar',
    'Badge',
    'Button',
    'call',
    'createResource',
    'toast',
  ]),
)

let app, root
const translate = (text, values) =>
  String(text).replace(/{(\d+)}/g, (m, i) => values?.[i] ?? m)
const settle = async () => {
  for (let i = 0; i < 8; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0))
    await nextTick()
  }
}
const $ = (sel) => document.querySelector(sel)
const $id = (id) => $(`[data-testid="${id}"]`)

async function mount(component, plugins = []) {
  root = document.createElement('div')
  document.body.appendChild(root)
  app = createApp(component)
  for (const plugin of plugins) app.use(plugin)
  app.config.globalProperties.__ = translate
  app.mount(root)
  await settle()
}

const CAJERO_BEHIND = {
  puesto: 'Cajero',
  label: 'Cajero',
  gains: ['cobrar en la caja', 'recibir y entregar equipos'],
  gains_more: 0,
  landing: null,
  token: 'tok-cajero',
  people: [
    {
      user: 'ana@example.com',
      full_name: 'Ana Cajera',
      gains: ['cobrar en la caja', 'recibir y entregar equipos'],
      gains_more: 0,
      workshop: 'Entra al laboratorio Taller Centro y ve sus órdenes.',
      places_in_lab: true,
      landing: null,
    },
  ],
}

const ENCARGADO_BEHIND = {
  puesto: 'Encargado',
  label: 'Encargado',
  gains: ['administrar el taller'],
  gains_more: 0,
  landing: null,
  token: 'tok-encargado',
  people: [
    {
      user: 'luis@example.com',
      full_name: 'Luis Encargado',
      gains: ['administrar el taller'],
      gains_more: 0,
      workshop:
        'Sin laboratorio todavía, así que no ve órdenes de reparación: agrégalo en Taller, Ajustes, Usuarios.',
      places_in_lab: false,
      landing: null,
    },
  ],
}

beforeEach(() => {
  window.__ = translate
  state.api.mockReset()
})
afterEach(() => {
  app?.unmount()
  document.body.innerHTML = ''
})

describe('pure helpers for puestos al día', () => {
  it('formats behind summaries and per-person gains without raw role names', () => {
    expect(behindPuestos(null)).toEqual([])
    expect(behindSummaryLine([CAJERO_BEHIND])).toBe('Cajero')
    expect(behindSummaryLine([CAJERO_BEHIND, ENCARGADO_BEHIND])).toBe(
      'Cajero and Encargado',
    )
    expect(puestoGainsText(['vender y cotizar', 'rol «Custom»'], 1)).toBe(
      'vender y cotizar, 2 more permissions',
    )
    expect(personGainLines(CAJERO_BEHIND.people[0])).toEqual({
      abilities: 'cobrar en la caja, recibir y entregar equipos',
      workshop: 'Entra al laboratorio Taller Centro y ve sus órdenes.',
      placesInLab: true,
      landing: '',
    })
  })
})

describe('PuestoSheet', () => {
  it('places «Ojo» warnings at the top before gains, losses and keeps', async () => {
    state.api.mockImplementation(async (method) => {
      if (method.endsWith('.list_team')) {
        return {
          authority: 'dueno',
          puestos: [{ puesto: 'Cajero' }, { puesto: 'Técnico' }],
          behind: [],
        }
      }
      if (method.endsWith('.preview_change')) {
        return {
          token: 'tok-move',
          before: { landing: 'Caja' },
          after: { landing: 'Taller' },
          gains: ['trabajar órdenes de reparación'],
          losses: ['cobrar en la caja'],
          keeps: ['mover y consultar inventario'],
          warnings: [
            'Alguien le dio aparte: registrar compras; el cambio se lo quita.',
          ],
        }
      }
      return {}
    })
    await mount({
      render: () =>
        h(PuestoSheet, {
          open: true,
          user: 'ana@example.com',
          who: 'Ana Cajera',
          current: 'Cajero',
        }),
    })
    await vi.waitFor(() => expect($id('puesto-Técnico')).not.toBeNull())
    $id('puesto-Técnico').click()
    await vi.waitFor(() => expect($id('puesto-cambios')).not.toBeNull())

    const rows = [...$id('puesto-cambios').children].map((el) =>
      el.textContent.replace(/\s+/g, ' ').trim(),
    )
    expect(rows[0]).toContain('Note')
    expect(rows[0]).toContain('registrar compras')
    expect(rows[1]).toContain('trabajar órdenes de reparación')
    expect(rows[2]).toContain('cobrar en la caja')
    expect(rows[3]).toContain('Taller')
    expect(rows[4]).toContain('mover y consultar inventario')
  })

  it('shows when the current puesto is behind and upgrades it with one tap', async () => {
    const saved = vi.fn()
    state.api.mockImplementation(async (method) => {
      if (method.endsWith('.list_team')) {
        return {
          authority: 'dueno',
          puestos: [{ puesto: 'Cajero' }, { puesto: 'Técnico' }],
          behind: [CAJERO_BEHIND],
        }
      }
      if (method.endsWith('.apply_upgrade')) {
        return {
          ok: true,
          puesto: 'Cajero',
          already_current: false,
          message: 'El puesto Cajero quedó al día.',
          remaining: [],
        }
      }
      return {}
    })
    await mount({
      render: () =>
        h(PuestoSheet, {
          open: true,
          user: 'ana@example.com',
          who: 'Ana Cajera',
          current: 'Cajero',
          onSaved: saved,
        }),
    })
    await vi.waitFor(() => expect($id('puesto-al-dia')).not.toBeNull())
    expect($id('puesto-al-dia').textContent).toContain('Ana Cajera')
    expect($id('puesto-al-dia').textContent).toContain(
      'recibir y entregar equipos',
    )
    expect($id('puesto-al-dia').textContent).toContain('Taller Centro')
    // Nobody changes without the tap.
    expect(
      state.api.mock.calls.filter(([m]) => m.endsWith('.apply_upgrade')),
    ).toHaveLength(0)

    $id('puesto-actualizar').click()
    await vi.waitFor(() => expect(saved).toHaveBeenCalledOnce())
    expect(state.api).toHaveBeenCalledWith(
      'doco.erp_experience.puesto_perfil.apply_upgrade',
      { puesto: 'Cajero', token: 'tok-cajero' },
    )
  })
})

describe('Equipo list and PuestosAlDiaSheet', () => {
  async function openList(puestosAtrasados, onUpgrade) {
    state.boot.value = { enabled: true, capabilities: { read: true } }
    state.api.mockImplementation(async (method, args) => {
      if (method === 'list_people') {
        return {
          rows: [
            {
              user: 'ana@example.com',
              full_name: 'Ana Cajera',
              puesto: 'Cajero',
              status: 'Active',
            },
          ],
          counts: { todos: 1 },
          puestos_atrasados: puestosAtrasados,
        }
      }
      if (method.endsWith('.apply_upgrade')) {
        return onUpgrade(args)
      }
      return {}
    })
    const router = createRouter({
      history: createMemoryHistory('/crm'),
      routes: [{ path: '/equipo', name: 'Equipo', component: Equipo }],
    })
    router.push('/equipo')
    await router.isReady()
    await mount({ render: () => h(RouterView) }, [router])
  }

  it('shows behind puestos on Equipo, previews each person, and completes on tap', async () => {
    let remaining = [CAJERO_BEHIND, ENCARGADO_BEHIND]
    await openList(remaining, (args) => {
      remaining = remaining.filter((item) => item.puesto !== args.puesto)
      return {
        ok: true,
        puesto: args.puesto,
        already_current: false,
        message: `El puesto ${args.puesto} quedó al día.`,
        remaining,
      }
    })

    expect($id('equipo-puestos-atrasados').textContent).toContain(
      'Cajero and Encargado',
    )
    $id('equipo-puestos-revisar').click()
    await vi.waitFor(() =>
      expect($id('puestos-al-dia-personas')).not.toBeNull(),
    )
    expect($id('puestos-al-dia-personas').textContent).toContain('Ana Cajera')
    expect($id('puestos-al-dia-personas').textContent).toContain(
      'Taller Centro',
    )

    // First tap upgrades Cajero; sheet advances to Encargado.
    $id('puestos-al-dia-aplicar').click()
    await vi.waitFor(() =>
      expect($id('puestos-al-dia-personas').textContent).toContain(
        'Luis Encargado',
      ),
    )
    expect(state.api).toHaveBeenCalledWith(
      'doco.erp_experience.puesto_perfil.apply_upgrade',
      { puesto: 'Cajero', token: 'tok-cajero' },
    )
    expect($id('puestos-al-dia-personas').textContent).toContain(
      'Sin laboratorio todavía',
    )

    // Second tap upgrades Encargado and closes the sheet.
    $id('puestos-al-dia-aplicar').click()
    await vi.waitFor(() => expect($id('puestos-al-dia-hoja')).toBeNull())
    expect(state.api).toHaveBeenCalledWith(
      'doco.erp_experience.puesto_perfil.apply_upgrade',
      { puesto: 'Encargado', token: 'tok-encargado' },
    )
  })

  it('shows no banner when all puestos are up to date', async () => {
    await openList([], () => ({}))
    expect($id('equipo-puestos-atrasados')).toBeNull()
  })
})
