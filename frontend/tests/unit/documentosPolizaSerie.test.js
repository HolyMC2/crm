import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { accountName, moneyPath } from '@/components/documentos/poliza/poliza'
import {
  daysToSell,
  eventView,
  whereNow,
} from '@/components/documentos/serie/serie'
import { loadProfile } from '@/documentos/profiles'
import { floorProfile } from '@/documentos/profiles/_floor'

vi.mock('vue-router', async (importOriginal) => {
  const { h } = await import('vue')
  return {
    ...(await importOriginal()),
    RouterLink: {
      props: ['to'],
      setup:
        (props, { slots }) =>
        () =>
          h('a', { 'data-to': props.to?.path }, slots.default?.()),
    },
  }
})
const server = vi.hoisted(() => ({ call: vi.fn() }))
vi.mock('frappe-ui', async () => ({
  ...(await (await import('./helpers/frappeUi.js')).frappeUi(['call'])),
  call: server.call,
}))

let app
let host
async function mount(component, props) {
  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp({ render: () => h(component, props) })
  app.config.globalProperties.__ = globalThis.__
  app.mount(host)
  for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r))
  await nextTick()
  return host
}
afterEach(() => {
  app?.unmount()
  host?.remove()
})

const POLIZA = {
  user_remark: 'Abono a la cuenta',
  accounts: [
    {
      name: 'a',
      account: 'Acreedores - GD',
      party_type: 'Supplier',
      party: 'Refacciones MX',
      debit: 200,
      reference_type: 'Purchase Invoice',
      reference_name: 'ACC-PINV-1',
    },
    { name: 'b', account: 'Caja - GD', credit: 50 },
    { name: 'c', account: 'BBVA - Debito - GD', credit: 150 },
  ],
}

describe('una póliza', () => {
  it('reads as what the money leaves and where it goes, the largest first', () => {
    const path = moneyPath(POLIZA)
    expect(path.from.rows.map((r) => [r.account, r.amount, r.share])).toEqual([
      ['BBVA - Debito', 150, 0.75],
      ['Caja', 50, 0.25],
    ])
    expect(path.to.rows[0]).toMatchObject({ party: 'Refacciones MX', share: 1 })
    expect(path.balanced).toBe(true)
    expect(accountName('Ventas')).toBe('Ventas')
  })

  it('draws both sides with their doors, and says when it does not balance', async () => {
    const Panel = (
      await import('@/components/documentos/poliza/PolizaPanel.vue')
    ).default
    const root = await mount(Panel, { record: { doc: POLIZA } })
    expect(root.textContent).toContain('Abono a la cuenta')
    const to = root.querySelector('[data-lado="to"]')
    expect([...to.querySelectorAll('a')].map((a) => a.dataset.to)).toEqual([
      '/contactos/supplier/Refacciones%20MX',
      '/gastos/factura/ACC-PINV-1',
    ])
    expect(root.querySelector('[role="alert"]')).toBeNull()
    app.unmount()
    const off = structuredClone(POLIZA)
    off.accounts[1].credit = 40
    const again = await mount(Panel, { record: { doc: off } })
    expect(again.querySelector('[role="alert"]').textContent).toContain('10.00')
  })
})

const VIDA = [
  {
    kind: 'reparacion',
    at: '2026-10-02 10:00:00',
    doctype: 'Repair Order',
    name: 'RO-1',
    status: 'Listo',
  },
  {
    kind: 'venta',
    at: '2026-08-04 14:09:36',
    doctype: 'Sales Invoice',
    name: 'ACC-SINV-1',
    party: 'Ana López',
    warehouse: 'Centro',
  },
  {
    kind: 'traslado',
    at: '2026-08-01 09:00:00',
    doctype: 'Stock Entry',
    name: 'STE-1',
    origin: 'Bodega',
    warehouse: 'Centro',
  },
  {
    kind: 'compra',
    at: '2026-07-30 19:27:26',
    doctype: 'Purchase Invoice',
    name: null,
    warehouse: null,
  },
]

describe('un número de serie', () => {
  it('says where the unit is from its last move', () => {
    expect(whereNow(VIDA)).toBe('La tiene Ana López')
    expect(whereNow(VIDA.slice(2))).toBe('Está en Centro')
    expect(whereNow([])).toBe('')
    expect(daysToSell(VIDA)).toBe(5)
    expect(daysToSell(VIDA.slice(2))).toBeNull()
  })

  it('tells each event, and only what the worker may read', () => {
    expect(eventView(VIDA[1]).title).toBe('Vendida a Ana López')
    expect(eventView(VIDA[2]).detail).toBe('De Bodega a Centro')
    expect(eventView(VIDA[3])).toMatchObject({ title: 'Comprada', detail: '' })
  })

  it('draws the life with a door per document', async () => {
    server.call.mockResolvedValue({ events: VIDA, more: false })
    const Panel = (await import('@/components/documentos/serie/SeriePanel.vue'))
      .default
    const root = await mount(Panel, {
      name: '3531',
      record: { doc: { warranty_expiry_date: '2027-08-04' } },
    })
    expect(
      root.querySelector('[data-testid="serie-ahora"]').textContent,
    ).toContain('La tiene Ana López')
    const rows = [...root.querySelectorAll('[data-ui-list-row]')]
    expect(rows.map((r) => r.tagName)).toEqual(['A', 'A', 'A', 'DIV'])
    expect(rows[0].getAttribute('href')).toBe('/taller/orders/RO-1')
    expect(rows[1].dataset.to).toBe('/documentos/facturas/ACC-SINV-1')
  })
})

describe('when its life cannot be read', () => {
  it('says so in plain words and offers to try again', async () => {
    server.call.mockRejectedValue(new Error("No module named 'crm.api.x'"))
    const Panel = (await import('@/components/documentos/serie/SeriePanel.vue'))
      .default
    const root = await mount(Panel, { name: '3531', record: { doc: {} } })
    const alert = root.querySelector('[role="alert"]')
    expect(alert.textContent).toMatch(/^\s*No se pudo leer su historia/)
    expect(alert.textContent).not.toContain('module')
    server.call.mockResolvedValue({ events: VIDA })
    alert.querySelector('button').click()
    for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r))
    expect(root.querySelector('[data-testid="serie-vida"]')).not.toBeNull()
  })
})

describe('their lists', () => {
  it('never say the title twice', () => {
    const field = (fieldname) => ({ fieldname, label: '', fieldtype: 'Data' })
    const row = floorProfile(
      {
        title: ['item_name'],
        columns: ['serial_no', 'item_code', 'item_name'].map(field),
      },
      { statusKind: 'serie' },
    ).row({
      name: '3531',
      title: 'Samsung A17',
      status: 'Delivered',
      fields: {
        serial_no: 'SN 3531',
        item_code: 'Samsung A17',
        item_name: 'Samsung A17',
      },
    })
    expect(row).toMatchObject({
      title: 'Samsung A17',
      subtitle: 'Vendida · SN 3531',
    })
  })
})

describe('their profiles', () => {
  it('name the unit by its product and the póliza by its kind', async () => {
    const serie = await loadProfile({ doctype: 'Serial No' })
    expect(
      serie.header({
        doctype: 'Serial No',
        name: '3531',
        header: { status: 'Delivered' },
        doc: { item_name: 'Samsung A17' },
      }),
    ).toMatchObject({
      title: 'Samsung A17',
      number: '3531',
      statusLabel: 'Vendida',
    })
    const poliza = await loadProfile({ doctype: 'Journal Entry' })
    expect(
      poliza.header({
        doctype: 'Journal Entry',
        name: 'ACC-JV-1',
        header: {},
        doc: { voucher_type: 'Bank Entry' },
      }).kind,
    ).toBe('Póliza de banco')
  })
})
