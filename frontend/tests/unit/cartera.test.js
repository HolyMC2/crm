import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const state = vi.hoisted(() => ({ call: vi.fn() }))

vi.mock('frappe-ui', () => ({
  call: (...args) => state.call(...args),
}))

import Cartera from '@/pages/Cartera.vue'

const SAMPLE_CARTERA = {
  kpis: {
    empresas_atendidas: 3,
    requieren_atencion: 2,
    urgentes: 1,
    con_pendientes: 1,
    al_dia: 1,
    movimientos_sin_explicar: 38,
    periodos_por_cerrar: 1,
  },
  counts: { todas: 3, urgente: 1, atencion: 1, al_dia: 1 },
  empresas: [
    {
      id: 'local:local:Distribuidora Sur SA',
      source: 'local',
      external: false,
      company: 'Distribuidora Sur SA',
      company_name: 'Distribuidora Sur SA',
      rfc: 'DSU180303QWE',
      currency: 'MXN',
      unreconciled_bank_count: 32,
      draft_invoices_count: 4,
      accounts_frozen_upto: '2026-04-01',
      open_period_days: 52,
      period_needs_close: true,
      open_ar_total: 85000,
      open_ap_total: 22000,
      status: 'urgente',
      urgency_score: 88,
      reasons: ['32 movimientos sin explicar', '52 días sin cerrar periodo'],
      links: {
        bancos: '/bancos?empresa=Distribuidora+Sur+SA',
        estados: '/bancos/estados?empresa=Distribuidora+Sur+SA',
        cierre: '/bancos/cierre?empresa=Distribuidora+Sur+SA',
        polizas: '/bancos/polizas?empresa=Distribuidora+Sur+SA',
      },
    },
    {
      id: 'boat:norte.muelle.mx:Taller Norte SA',
      source: 'boat',
      tenant: 'norte.muelle.mx',
      external: true,
      company: 'Taller Norte SA',
      company_name: 'Taller Norte SA',
      rfc: 'TNO190202XYZ',
      currency: 'MXN',
      unreconciled_bank_count: 6,
      draft_invoices_count: 1,
      accounts_frozen_upto: null,
      open_period_days: null,
      period_needs_close: true,
      open_ar_total: 12000,
      open_ap_total: 4000,
      status: 'atencion',
      urgency_score: 25,
      reasons: [
        '6 movimientos sin explicar',
        'Sin cierre de periodo registrado',
      ],
      links: {
        bancos: 'https://norte.muelle.mx/crm/bancos?empresa=Taller+Norte+SA',
        estados:
          'https://norte.muelle.mx/crm/bancos/estados?empresa=Taller+Norte+SA',
        cierre:
          'https://norte.muelle.mx/crm/bancos/cierre?empresa=Taller+Norte+SA',
        polizas:
          'https://norte.muelle.mx/crm/bancos/polizas?empresa=Taller+Norte+SA',
      },
    },
    {
      id: 'local:local:Comercial Sana SA',
      source: 'local',
      external: false,
      company: 'Comercial Sana SA',
      company_name: 'Comercial Sana SA',
      rfc: 'CSA200101ABC',
      currency: 'MXN',
      unreconciled_bank_count: 0,
      draft_invoices_count: 0,
      accounts_frozen_upto: '2026-06-10',
      open_period_days: 5,
      period_needs_close: false,
      open_ar_total: 5000,
      open_ap_total: 0,
      status: 'al_dia',
      urgency_score: 0,
      reasons: [],
      links: {
        bancos: '/bancos?empresa=Comercial+Sana+SA',
        estados: '/bancos/estados?empresa=Comercial+Sana+SA',
        cierre: '/bancos/cierre?empresa=Comercial+Sana+SA',
        polizas: '/bancos/polizas?empresa=Comercial+Sana+SA',
      },
    },
  ],
}

async function flush() {
  await Promise.resolve()
  await Promise.resolve()
  await nextTick()
  await nextTick()
}

async function mountCartera() {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/cartera', name: 'CarteraDespacho', component: Cartera },
      {
        path: '/bancos',
        name: 'Bancos',
        component: { render: () => h('div') },
      },
      {
        path: '/bancos/:rest(.*)*',
        name: 'BancosSub',
        component: { render: () => h('div') },
      },
    ],
  })
  await router.push('/cartera')
  await router.isReady()

  const host = document.createElement('div')
  document.body.appendChild(host)
  const app = createApp({ render: () => h(Cartera) })
  app.use(router)
  app.mount(host)
  await flush()

  return {
    host,
    unmount: () => {
      app.unmount()
      host.remove()
    },
  }
}

describe('Cartera de empresas (/cartera)', () => {
  let active = null

  beforeEach(() => {
    state.call.mockReset()
  })

  afterEach(() => {
    active?.unmount()
    active = null
  })

  it('renders KPI strip and RFC cards with traffic-light badges and quick-jump deep links', async () => {
    state.call.mockResolvedValue(SAMPLE_CARTERA)
    active = await mountCartera()

    expect(state.call).toHaveBeenCalledWith(
      'crm.api.cartera.resumen_cartera',
      {},
    )

    const kpi = (name) =>
      active.host.querySelector(`[data-kpi="${name}"]`)?.textContent || ''
    expect(kpi('empresas_atendidas')).toContain('3')
    expect(kpi('requieren_atencion')).toContain('2')
    expect(kpi('movimientos_sin_explicar')).toContain('38')
    expect(kpi('periodos_por_cerrar')).toContain('1')

    const cards = active.host.querySelectorAll('[data-cartera-card]')
    expect(cards).toHaveLength(3)

    const urgentCard = active.host.querySelector(
      '[data-cartera-card="Distribuidora Sur SA"]',
    )
    expect(urgentCard.textContent).toContain('DSU180303QWE')
    expect(urgentCard.textContent).toContain('Urgente')
    expect(urgentCard.textContent).toContain('32 movimientos sin explicar')

    const localLinks = ['bancos', 'estados', 'cierre', 'polizas'].map((key) =>
      urgentCard
        .querySelector(`[data-cartera-link="${key}"]`)
        ?.getAttribute('href'),
    )
    expect(localLinks).toEqual([
      '/bancos?empresa=Distribuidora+Sur+SA',
      '/bancos/estados?empresa=Distribuidora+Sur+SA',
      '/bancos/cierre?empresa=Distribuidora+Sur+SA',
      '/bancos/polizas?empresa=Distribuidora+Sur+SA',
    ])

    const externalCard = active.host.querySelector(
      '[data-cartera-card="Taller Norte SA"]',
    )
    expect(externalCard.textContent).toContain('Sin cierre registrado')
    const extBancoLink = externalCard.querySelector(
      '[data-cartera-link="bancos"]',
    )
    expect(extBancoLink.getAttribute('href')).toBe(
      'https://norte.muelle.mx/crm/bancos?empresa=Taller+Norte+SA',
    )
    expect(extBancoLink.getAttribute('target')).toBe('_blank')
  })

  it('filters cards by status pill and by company or RFC search', async () => {
    state.call.mockResolvedValue(SAMPLE_CARTERA)
    active = await mountCartera()

    active.host.querySelector('[data-chip="urgente"]').click()
    await flush()
    expect(active.host.querySelectorAll('[data-cartera-card]')).toHaveLength(1)
    expect(
      active.host.querySelector('[data-cartera-company]').textContent.trim(),
    ).toBe('Distribuidora Sur SA')

    active.host.querySelector('[data-chip="atencion"]').click()
    await flush()
    expect(active.host.querySelectorAll('[data-cartera-card]')).toHaveLength(1)
    expect(
      active.host.querySelector('[data-cartera-company]').textContent.trim(),
    ).toBe('Taller Norte SA')

    active.host.querySelector('[data-chip="al_dia"]').click()
    await flush()
    expect(active.host.querySelectorAll('[data-cartera-card]')).toHaveLength(1)
    expect(
      active.host.querySelector('[data-cartera-company]').textContent.trim(),
    ).toBe('Comercial Sana SA')

    active.host.querySelector('[data-chip=""]').click()
    await flush()
    expect(active.host.querySelectorAll('[data-cartera-card]')).toHaveLength(3)

    const input = active.host.querySelector('[data-cartera-search]')
    input.value = 'tno1902'
    input.dispatchEvent(new Event('input'))
    await flush()
    expect(active.host.querySelectorAll('[data-cartera-card]')).toHaveLength(1)
    expect(
      active.host.querySelector('[data-cartera-company]').textContent.trim(),
    ).toBe('Taller Norte SA')

    active.host.querySelector('[data-cartera-clear-search]').click()
    await flush()
    expect(active.host.querySelectorAll('[data-cartera-card]')).toHaveLength(3)

    input.value = 'inexistente'
    input.dispatchEvent(new Event('input'))
    await flush()
    expect(active.host.querySelectorAll('[data-cartera-card]')).toHaveLength(0)

    active.host.querySelector('[data-cartera-reset-filters]').click()
    await flush()
    expect(active.host.querySelectorAll('[data-cartera-card]')).toHaveLength(3)
  })

  it('refreshes portfolio data when clicking the refresh button', async () => {
    state.call.mockResolvedValue(SAMPLE_CARTERA)
    active = await mountCartera()

    expect(state.call).toHaveBeenCalledTimes(1)
    active.host.querySelector('[data-cartera-refresh]').click()
    await flush()
    expect(state.call).toHaveBeenCalledTimes(2)
  })

  it('shows empty portfolio state when accountant has no assigned companies', async () => {
    state.call.mockResolvedValue({
      kpis: {
        empresas_atendidas: 0,
        requieren_atencion: 0,
        movimientos_sin_explicar: 0,
        periodos_por_cerrar: 0,
      },
      counts: { todas: 0, urgente: 0, atencion: 0, al_dia: 0 },
      empresas: [],
    })
    active = await mountCartera()

    expect(active.host.textContent).toContain(
      'Todavía no tienes empresas asignadas',
    )
    expect(active.host.querySelector('[data-cartera-reset-filters]')).toBeNull()
  })

  it('renders a friendly error banner and retries on click', async () => {
    state.call
      .mockRejectedValueOnce(new Error('PermissionError: sin permiso'))
      .mockResolvedValueOnce(SAMPLE_CARTERA)
    active = await mountCartera()

    expect(active.host.querySelector('[data-cartera-error]')).not.toBeNull()
    active.host.querySelector('[data-cartera-retry]').click()
    await flush()

    expect(active.host.querySelector('[data-cartera-error]')).toBeNull()
    expect(active.host.querySelectorAll('[data-cartera-card]')).toHaveLength(3)
  })

  it('registers /cartera as CarteraDespacho in router.js', () => {
    const routerSource = readFileSync(
      resolve(__dirname, '../../src/router.js'),
      'utf8',
    )
    expect(routerSource).toMatch(/path:\s*'\/cartera'/)
    expect(routerSource).toMatch(/name:\s*'CarteraDespacho'/)
    expect(routerSource).toMatch(/import\('@\/pages\/Cartera\.vue'\)/)
  })
})
