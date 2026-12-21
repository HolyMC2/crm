import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import CuentaPortabilidadCard from './CuentaPortabilidadCard.vue'

const mockState = vi.hoisted(() => ({
  call: vi.fn(),
}))

vi.mock('frappe-ui', () => ({
  call: (...args) => mockState.call(...args),
  Button: {
    props: ['label', 'variant', 'size', 'loading', 'disabled'],
    emits: ['click'],
    setup:
      (props, { emit, slots }) =>
      () =>
        h(
          'button',
          {
            type: 'button',
            disabled: props.disabled || props.loading,
            onClick: () => emit('click'),
          },
          [slots.prefix?.(), props.label],
        ),
  },
}))

const SAMPLE_PAYLOAD = {
  accountant_seats: {
    billable_seats: 3,
    external_accountant_seats: 2,
    total_active_seats: 5,
    inactive_seats: 0,
    external_accountant_seat_price: 0,
    unlimited: true,
    badge: '0 costo / asientos de despacho sin límite',
    external_accountant_users: [
      {
        email: 'cp@despacho.test',
        full_name: 'Laura Contadora',
        roles: ['Contador Externo'],
      },
      {
        email: 'aux@despacho.test',
        full_name: 'Carlos Auxiliar',
        roles: ['Despacho'],
      },
    ],
  },
  export_manifest: {
    tenant: 'miempresa.muelle.test',
    manifest_version: '1.0',
    open_formats_only: true,
    lock_in_fee: 0,
    available_count: 5,
    estimated_records: 1455,
    entries: [
      {
        key: 'customers',
        label: 'Clientes',
        doctype: 'Customer',
        formats: ['csv', 'json'],
        record_count: 120,
        available: true,
        csv_url:
          '/api/method/frappe.desk.reportview.export_query?doctype=Customer&file_format_type=CSV&title=Clientes',
        json_url: '/api/resource/Customer?limit_page_length=0',
      },
      {
        key: 'suppliers',
        label: 'Proveedores',
        doctype: 'Supplier',
        formats: ['csv', 'json'],
        record_count: 1,
        available: true,
        csv_url:
          '/api/method/frappe.desk.reportview.export_query?doctype=Supplier&file_format_type=CSV&title=Proveedores',
        json_url: '/api/resource/Supplier?limit_page_length=0',
      },
      {
        key: 'items',
        label: 'Productos',
        doctype: 'Item',
        formats: ['csv', 'json'],
        record_count: 300,
        available: true,
        csv_url:
          '/api/method/frappe.desk.reportview.export_query?doctype=Item&file_format_type=CSV&title=Productos',
        json_url: '/api/resource/Item?limit_page_length=0',
      },
      {
        key: 'invoices',
        label: 'Facturas',
        doctype: 'Sales Invoice',
        formats: ['csv', 'json'],
        record_count: 684,
        available: true,
        csv_url:
          '/api/method/frappe.desk.reportview.export_query?doctype=Sales+Invoice&file_format_type=CSV&title=Facturas',
        json_url: '/api/resource/Sales%20Invoice?limit_page_length=0',
      },
      {
        key: 'journal_entries',
        label: 'Pólizas contables',
        doctype: 'Journal Entry',
        formats: ['csv', 'json'],
        record_count: 350,
        available: true,
        csv_url:
          '/api/method/frappe.desk.reportview.export_query?doctype=Journal+Entry&file_format_type=CSV&title=Polizas',
        json_url: '/api/resource/Journal%20Entry?limit_page_length=0',
      },
      {
        key: 'bank_transactions',
        label: 'Movimientos bancarios',
        doctype: 'Bank Transaction',
        formats: ['csv', 'json'],
        record_count: 0,
        available: false,
        csv_url: '',
        json_url: '',
      },
    ],
  },
}

describe('CuentaPortabilidadCard', () => {
  let app
  let root

  const flush = async () => {
    for (let i = 0; i < 4; i++) {
      await nextTick()
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
  }

  async function mountCard() {
    root = document.createElement('div')
    document.body.appendChild(root)
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', component: { render: () => null } },
        { path: '/cartera', component: { render: () => null } },
        { path: '/equipo', component: { render: () => null } },
      ],
    })
    await router.push('/')
    await router.isReady()
    app = createApp({ render: () => h(CuentaPortabilidadCard) })
    app.use(router)
    app.config.globalProperties.__ = (...args) => window.__(...args)
    app.mount(root)
    await flush()
    return router
  }

  beforeEach(() => {
    mockState.call.mockReset()
    window.__ = (text, values) =>
      String(text).replace(/{(\d+)}/g, (m, i) => values?.[i] ?? m)
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
    document.body.innerHTML = ''
  })

  it('shows external accountant seats at zero cost with links to cartera and equipo', async () => {
    mockState.call.mockResolvedValue(SAMPLE_PAYLOAD)
    await mountCard()

    expect(mockState.call).toHaveBeenCalledWith(
      'crm.api.cuenta_portabilidad.get_portabilidad',
    )
    expect(
      root.querySelector('[data-testid="cuenta-portabilidad-badge"]')
        .textContent,
    ).toContain('0 costo / asientos de despacho sin límite')
    const listText = root.querySelector(
      '[data-testid="cuenta-portabilidad-contadores"]',
    ).textContent
    expect(listText).toContain('Laura Contadora')
    expect(listText).toContain('cp@despacho.test')
    expect(listText).toContain('Carlos Auxiliar')

    const carteraLink = root.querySelector(
      '[data-testid="cuenta-portabilidad-cartera"]',
    )
    const equipoLink = root.querySelector(
      '[data-testid="cuenta-portabilidad-equipo"]',
    )
    expect(carteraLink.getAttribute('href')).toBe('/cartera')
    expect(equipoLink.getAttribute('href')).toBe('/equipo')

    const reloadBtn = root.querySelector(
      '[data-testid="cuenta-portabilidad-recargar"]',
    )
    expect(reloadBtn).not.toBeNull()
    expect(reloadBtn.textContent.trim()).toBe('Refresh')
    expect(reloadBtn.textContent).not.toContain('Try again')
  })

  it('renders portable export manifest counts and CSV/JSON triggers for available datasets', async () => {
    mockState.call.mockResolvedValue(SAMPLE_PAYLOAD)
    await mountCard()

    const csvCustomers = root.querySelector(
      '[data-testid="export-csv-customers"]',
    )
    const jsonCustomers = root.querySelector(
      '[data-testid="export-json-customers"]',
    )
    expect(csvCustomers.getAttribute('href')).toContain(
      'frappe.desk.reportview.export_query',
    )
    expect(jsonCustomers.getAttribute('href')).toBe(
      '/api/resource/Customer?limit_page_length=0',
    )

    const suppliersRow = root.querySelector(
      '[data-testid="cuenta-export-suppliers"]',
    )
    expect(suppliersRow.textContent).toContain('1 record')

    expect(
      root.querySelector('[data-testid="export-csv-bank_transactions"]'),
    ).toBeNull()
    expect(
      root.querySelector('[data-testid="cuenta-export-bank_transactions"]')
        .textContent,
    ).toContain('Not available on this site')
  })

  it('shows the empty firm hint when there are no external accountants yet', async () => {
    mockState.call.mockResolvedValue({
      ...SAMPLE_PAYLOAD,
      accountant_seats: {
        ...SAMPLE_PAYLOAD.accountant_seats,
        external_accountant_seats: 0,
        external_accountant_users: [],
      },
    })
    await mountCard()

    expect(
      root.querySelector('[data-testid="cuenta-portabilidad-sin-contadores"]'),
    ).not.toBeNull()
    expect(
      root.querySelector('[data-testid="cuenta-portabilidad-contadores"]'),
    ).toBeNull()
  })

  it('shows a clean error message and retries when the endpoint fails', async () => {
    mockState.call
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(SAMPLE_PAYLOAD)
    await mountCard()

    const alert = root.querySelector(
      '[data-testid="cuenta-portabilidad-error"]',
    )
    expect(alert).not.toBeNull()
    expect(alert.textContent).toContain(
      'We could not load portability details.',
    )
    expect(alert.querySelector('button').textContent.trim()).toBe('Try again')

    alert.querySelector('button').click()
    await flush()

    expect(mockState.call).toHaveBeenCalledTimes(2)
    expect(
      root.querySelector('[data-testid="cuenta-portabilidad-error"]'),
    ).toBeNull()
    expect(
      root.querySelector('[data-testid="cuenta-portabilidad-catalogo"]'),
    ).not.toBeNull()
  })

  it('keeps zero-cost accountant seats and team links visible when the endpoint fails on a degraded/mirror site', async () => {
    mockState.call.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await mountCard()

    expect(
      root.querySelector('[data-testid="cuenta-portabilidad-error"]'),
    ).not.toBeNull()
    const fallback = root.querySelector(
      '[data-testid="cuenta-portabilidad-fallback"]',
    )
    expect(fallback).not.toBeNull()
    expect(fallback.textContent).toContain('0 cost / unlimited firm seats')
    expect(
      root
        .querySelector('[data-testid="cuenta-portabilidad-cartera"]')
        .getAttribute('href'),
    ).toBe('/cartera')
    expect(
      root
        .querySelector('[data-testid="cuenta-portabilidad-equipo"]')
        .getAttribute('href'),
    ).toBe('/equipo')
  })

  it('renders a graceful local fallback with export links when the endpoint returns an empty payload', async () => {
    mockState.call.mockResolvedValueOnce({})
    await mountCard()

    expect(
      root.querySelector('[data-testid="cuenta-portabilidad-fallback-aviso"]'),
    ).not.toBeNull()
    expect(
      root.querySelector('[data-testid="cuenta-portabilidad-badge"]'),
    ).not.toBeNull()
    expect(
      root.querySelector('[data-testid="cuenta-portabilidad-catalogo"]'),
    ).not.toBeNull()
    expect(
      root
        .querySelector('[data-testid="export-csv-customers"]')
        .getAttribute('href'),
    ).toContain('doctype=Customer')
  })
})
