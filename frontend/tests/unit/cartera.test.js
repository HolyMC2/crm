import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import Cartera from '@/pages/Cartera.vue'
import { doorOf, pendientesDe } from '@/components/bancos/carteraPendientes'

const api = vi.hoisted(() => ({ call: vi.fn() }))
vi.mock('frappe-ui', () => ({ call: (...args) => api.call(...args) }))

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
      draft_sales_invoices: 3,
      draft_purchase_invoices: 1,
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

const [SUR, NORTE, SANA] = SAMPLE_CARTERA.empresas

describe('Cartera.vue', () => {
  let app
  let host
  let router

  beforeEach(() => {
    api.call.mockReset()
    api.call.mockResolvedValue(SAMPLE_CARTERA)
  })
  afterEach(() => {
    app?.unmount()
    host?.remove()
  })

  async function settle() {
    for (let i = 0; i < 4; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }
  async function open() {
    const page = { render: () => null }
    router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/cartera', component: Cartera },
        { path: '/bancos', name: 'Bancos', component: page },
        { path: '/:rest(.*)*', component: page },
      ],
    })
    await router.push('/cartera')
    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp({ render: () => h(Cartera) })
    app.config.globalProperties.__ = globalThis.__
    app.use(router)
    app.mount(host)
    await settle()
  }
  const $ = (selector) => host.querySelector(selector)
  const card = (name) => $(`[data-cartera-card="${name}"]`)
  const names = () =>
    [...host.querySelectorAll('[data-cartera-company]')].map((el) =>
      el.textContent.trim(),
    )
  const tap = async (el) => {
    el.click()
    await settle()
  }

  it('says how many companies need the accountant and what waits in all', async () => {
    await open()
    expect(api.call).toHaveBeenCalledWith('crm.api.cartera.resumen_cartera', {})
    expect($('[data-cartera-resumen] h2').textContent).toContain(
      '2 of 3 companies need you',
    )
    expect($('[data-cartera-resumen] p').textContent).toContain(
      '38 movements to explain, 1 company to close',
    )
  })

  it('makes each thing that waits the way to settle it, for that company', async () => {
    await open()
    const sur = card('Distribuidora Sur SA')
    const doors = [...sur.querySelectorAll('a[data-pendiente]')]
    expect(doors.map((a) => [a.dataset.pendiente, a.textContent])).toEqual([
      ['movimientos', '32 movements to explain'],
      ['ventas', '3 draft sales invoices'],
      ['compras', '1 draft supplier bill'],
      ['cierre', '52 days without closing'],
    ])
    expect(doors[0].getAttribute('href')).toBe(
      '/bancos/por-explicar?empresa=Distribuidora+Sur+SA',
    )
    expect(doors[3].getAttribute('href')).toBe(
      '/bancos/cierre?empresa=Distribuidora+Sur+SA',
    )
    const drafts = new URL(doors[1].getAttribute('href'), 'http://x')
    expect(decodeURIComponent(drafts.pathname)).toBe(
      '/documentos/tipo/Sales Invoice',
    )
    expect(JSON.parse(drafts.searchParams.get('de'))).toEqual([
      ['docstatus', '=', 0],
      ['company', '=', 'Distribuidora Sur SA'],
    ])
    expect(sur.textContent).toContain('Urgent')
    expect(card('Comercial Sana SA').textContent).toContain('Up to date')
  })

  it('opens a company of another site there, in its own tab', async () => {
    await open()
    const door = card('Taller Norte SA').querySelector('a[data-pendiente]')
    expect(door.getAttribute('href')).toBe(
      'https://norte.muelle.mx/crm/bancos/por-explicar?empresa=Taller+Norte+SA',
    )
    expect(door.getAttribute('target')).toBe('_blank')
    expect(door.getAttribute('rel')).toContain('noopener')
  })

  it('unfolds the figures and every page of a company on the phone', async () => {
    const width = window.innerWidth
    window.innerWidth = 412
    window.dispatchEvent(new Event('resize'))
    await open()
    expect($('[data-cartera-detalle]')).toBeNull()
    await tap(
      card('Distribuidora Sur SA').querySelector('[data-cartera-abrir]'),
    )
    const detail = $('[data-cartera-detalle]')
    expect(detail.textContent).toContain('85,000')
    expect(detail.textContent).toContain('22,000')
    expect(
      [...detail.querySelectorAll('[data-cartera-link]')].map((a) =>
        a.getAttribute('href'),
      ),
    ).toEqual([
      '/bancos?empresa=Distribuidora+Sur+SA',
      '/bancos/estados?empresa=Distribuidora+Sur+SA',
      '/bancos/cierre?empresa=Distribuidora+Sur+SA',
      '/bancos/polizas?empresa=Distribuidora+Sur+SA',
    ])
    window.innerWidth = width
    window.dispatchEvent(new Event('resize'))
  })

  it('narrows by state and by any part of a name or tax ID', async () => {
    await open()
    await tap($('[data-chip="urgente"]'))
    expect(names()).toEqual(['Distribuidora Sur SA'])
    await tap($('[data-chip=""]'))
    const field = $('input[type="search"]')
    field.value = 'tno1902'
    field.dispatchEvent(new Event('input'))
    await settle()
    expect(names()).toEqual(['Taller Norte SA'])
    field.value = 'nadie'
    field.dispatchEvent(new Event('input'))
    await settle()
    expect(names()).toEqual([])
    await tap($('[data-cartera-sin-coincidencias] button'))
    expect(names()).toHaveLength(3)
  })

  it('reads again when the accountant comes back, keeping the list if that fails', async () => {
    await open()
    api.call.mockRejectedValueOnce(new Error('Sin conexión'))
    window.dispatchEvent(new Event('focus'))
    await settle()
    expect(api.call).toHaveBeenCalledTimes(2)
    expect(names()).toHaveLength(3)
  })

  it('tells a refusal from a failure, and one from an empty portfolio', async () => {
    api.call.mockRejectedValueOnce(
      Object.assign(new Error('x'), {
        exc_type: 'PermissionError',
        messages: ['The owner does not share the money.'],
      }),
    )
    await open()
    expect($('[data-cartera-error]').dataset.paneState).toBe('denied')
    expect($('[data-cartera-error] button')).toBeNull()
    app.unmount()
    host.remove()
    api.call.mockRejectedValueOnce(new Error('Se cayó'))
    await open()
    expect($('[data-cartera-error]').dataset.paneState).toBe('error')
    await tap($('[data-cartera-error] button'))
    expect(names()).toHaveLength(3)
    app.unmount()
    host.remove()
    api.call.mockResolvedValue({ kpis: {}, counts: {}, empresas: [] })
    await open()
    expect(host.textContent).toContain('No company yet')
  })
})

describe('what a company is waiting for', () => {
  const keys = (empresa) => pendientesDe(empresa).map((item) => item.key)

  it('puts taxes first and the close last, and the unpaid plan over all', () => {
    expect(
      keys({
        ...SUR,
        overdue_fiscal_declarations: 1,
        subscription_health: 'past_due',
      }),
    ).toEqual([
      'plan',
      'vencidas',
      'movimientos',
      'ventas',
      'compras',
      'cierre',
    ])
    expect(keys(SANA)).toEqual([])
  })

  it('keeps drafts a site sent only as one count', () => {
    expect(keys(NORTE)).toEqual(['movimientos', 'borradores', 'cierre'])
    expect(pendientesDe(NORTE).at(-1).label).toBe('Never closed')
  })

  it('opens the tax return in the Contador of that company’s site', () => {
    const [first] = pendientesDe({ ...NORTE, overdue_fiscal_declarations: 2 })
    expect(first.to).toBe(
      'https://norte.muelle.mx/contador/impuestos?empresa=Taller+Norte+SA&tab=declaracion',
    )
    expect(doorOf(SUR, '/bancos')).toBe('/bancos?empresa=Distribuidora+Sur+SA')
  })
})
