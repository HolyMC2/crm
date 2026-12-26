import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { movementView } from '@/components/documentos/movimiento/movimiento'
import { isWordList, tableRows } from '@/components/documentos/tablas/tablas'
import { loadProfile } from '@/documentos/profiles'
import { genericProfile } from '@/documentos/profiles/_generic'
import { documentRoute } from '@/documentos/registry'

const server = vi.hoisted(() => ({ call: vi.fn(), week: vi.fn() }))
vi.mock('vue-router', async (importOriginal) => {
  const { h } = await import('vue')
  return {
    ...(await importOriginal()),
    RouterLink: {
      props: ['to'],
      setup:
        (props, { slots }) =>
        () =>
          h('a', { 'data-to': props.to?.path || props.to }, slots.default?.()),
    },
  }
})
vi.mock('frappe-ui', async () => ({
  ...(await (await import('./helpers/frappeUi.js')).frappeUi(['call'])),
  call: server.call,
}))

vi.mock('@/composables/useEquipo', async (importOriginal) => ({
  ...(await importOriginal()),
  equipoApi: server.week,
}))

let app
let host
async function mount(component, props) {
  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp({ render: () => h(component, props) })
  app.config.globalProperties.__ = globalThis.__
  app.mount(host)
  for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r))
  await nextTick()
  return host
}
beforeEach(() => {
  server.call.mockReset()
  server.week.mockReset()
})
afterEach(() => {
  app?.unmount()
  host?.remove()
})

const col = (fieldname, fieldtype, label = fieldname, over = {}) => ({
  fieldname,
  fieldtype,
  label,
  options: null,
  ...over,
})
const PAGOS = {
  fieldname: 'payment_entries',
  label: 'Pagos',
  count: 2,
  columns: [
    col('payment_entry', 'Dynamic Link'),
    col('qty', 'Float', 'Cantidad'),
    col('allocated_amount', 'Currency', 'Asignado'),
  ],
  rows: ['ACC-PAY-1', 'ACC-PAY-2'].map((name, i) => ({
    name: `r${i}`,
    cells: {
      payment_entry: {
        value: name,
        doctype: 'Payment Entry',
        title: i ? null : 'Ana López',
      },
      qty: { value: 3 },
      allocated_amount: { value: 120 },
    },
  })),
}

describe('a record’s tables', () => {
  it('lead with a name, close with the money and label a bare number', () => {
    const [first, second] = tableRows(PAGOS, { currency: 'MXN' })
    expect(first).toMatchObject({
      title: 'Ana López',
      link: { doctype: 'Payment Entry', name: 'ACC-PAY-1' },
      detail: 'Cantidad 3',
    })
    expect(first.meta).toContain('120.00')
    expect(second.title).toBe('ACC-PAY-2')
  })

  it('a day closes the row when there is no money', () => {
    const [row] = tableRows({
      columns: [col('holiday_date', 'Date'), col('description', 'Text Editor')],
      rows: [
        {
          name: 'h',
          cells: {
            holiday_date: { value: '2026-12-25' },
            description: { value: '<div>Navidad</div>' },
          },
        },
      ],
    })
    expect(`${row.title} ${row.detail} ${row.meta}`).toContain('Navidad')
    expect(`${row.title} ${row.detail}`).not.toContain('<div>')
  })

  it('draws rows with their doors, names as chips, and the rest on a tap', async () => {
    const Panel = (
      await import('@/components/documentos/tablas/TablasPanel.vue')
    ).default
    const groups = {
      fieldname: 'item_groups',
      label: 'Grupos',
      count: 20,
      columns: [col('item_group', 'Link', 'Grupo', { options: 'Item Group' })],
      rows: Array.from({ length: 20 }, (_, i) => ({
        name: `g${i}`,
        cells: { item_group: { value: `Grupo ${i}`, doctype: 'Item Group' } },
      })),
    }
    expect([isWordList(PAGOS), isWordList(groups)]).toEqual([false, true])
    const root = await mount(Panel, { tables: [PAGOS, groups] })
    expect(
      root.querySelector('[data-tabla="payment_entries"] a').dataset.to,
    ).toBe('/documentos/cobros/ACC-PAY-1')
    const chips = root.querySelector('[data-tabla="item_groups"]')
    expect(chips.querySelectorAll('a')).toHaveLength(16)
    chips.querySelector('button').click()
    await nextTick()
    expect(chips.querySelectorAll('a')).toHaveLength(20)
  })
})

describe('a ledger row', () => {
  const says = (doctype, doc, fields = []) =>
    movementView({ doctype, doc, fields }, 'MXN')

  it('says what moved, where, and which document did it', () => {
    const view = says(
      'Stock Ledger Entry',
      {
        actual_qty: -1,
        qty_after_transaction: 4,
        warehouse: 'Centro - GD',
        item_code: 'MOD1',
        voucher_type: 'Sales Invoice',
        voucher_no: 'ACC-SINV-1',
      },
      [
        { fieldname: 'item_code', title: 'Mica' },
        { fieldname: 'voucher_no', title: 'Ana López' },
      ],
    )
    expect(view.headline).toBe('Salió 1 de Centro')
    expect(view.note).toBe('Quedaron 4')
    expect(view.rows.map((r) => [r.title, r.detail])).toEqual([
      ['Mica', 'MOD1'],
      ['Factura', 'Ana López, ACC-SINV-1'],
    ])
  })

  it('a bundle says the pieces it moved, and an account opens its statement', () => {
    const doc = {
      total_qty: -2,
      type_of_transaction: 'Outward',
      warehouse: 'Centro - GD',
      item_code: 'MOD1',
      item_name: 'Samsung A07',
    }
    const bundle = says('Serial and Batch Bundle', doc)
    expect(bundle.headline).toBe('Salieron 2 de Centro')
    expect(bundle.rows[0]).toMatchObject({
      title: 'Samsung A07',
      detail: 'MOD1',
    })
    const account = movementView({ doctype: 'Account', name: 'Caja - GD', doc })
    expect(account.rows[0].to).toBe('/bancos/catalogo/Caja%20-%20GD')
  })

  it('a charge or a credit, and a bank movement nobody explained', () => {
    expect(
      says('GL Entry', { debit: 0, credit: 50, account: 'Caja - GD' }).headline,
    ).toMatch(/^Abono de \$50\.00 a Caja$/)
    const bank = says('Bank Transaction', {
      withdrawal: 120,
      unallocated_amount: 120,
      docstatus: 1,
      description: 'CAFETERIA',
    })
    expect(bank.headline).toBe('Salieron $120.00')
    expect(bank.warning).toBe('Falta explicar $120.00')
    expect(movementView({ doctype: 'Note', doc: {} })).toBeNull()
  })
})

describe('the header', () => {
  it('never says a record’s name twice', () => {
    const header = (title, name) =>
      genericProfile.header({ doctype: 'Warehouse', name, header: { title } })
        .number
    expect(header('Centro', 'Centro - GD')).toBe('')
    expect(header('Tablets', 'Tablets')).toBe('')
    expect(header('Perfeccel', 'ACC-JV-1')).toBe('ACC-JV-1')
  })
})

describe('a warehouse', () => {
  const props = { name: 'Centro - GD', record: { doc: {} } }
  const panel = async () =>
    (await import('@/components/documentos/almacen/AlmacenPanel.vue')).default
  const HELD = {
    products: 12,
    pieces: 340,
    negative: 0,
    value: null,
    top: [{ name: 'MOD1', item_name: 'Mica', qty: 90 }],
    children: [],
  }

  it('says what it holds, and its value only to who may see costs', async () => {
    server.call.mockResolvedValue(HELD)
    let root = await mount(await panel(), props)
    expect(root.textContent).toContain('340')
    expect(root.textContent).not.toContain('Valor a costo')
    expect(root.querySelector('[data-to="/productos/MOD1"]')).not.toBeNull()
    app.unmount()
    server.call.mockResolvedValue({ ...HELD, value: 5000, negative: 2 })
    root = await mount(await panel(), props)
    expect(root.textContent).toMatch(/Valor a costo.*5,000/)
    expect(root.textContent).toContain('En negativo')
  })

  it('who may not read stock keeps the record without a warning', async () => {
    server.call.mockImplementation(async (method) => {
      if (method.endsWith('contenido')) throw new Error('no')
    })
    const root = await mount(await panel(), props)
    expect(root.textContent.trim()).toBe('')
  })
})

describe('a day of someone’s work', () => {
  it('opens their week on that day', async () => {
    const day = (date) => ({
      date,
      status: 'trabaja',
      plan: [540, 1080],
      work: [],
      hours: 0,
      late: 0,
      missing: false,
    })
    server.week.mockResolvedValue({
      period: {
        kind: 'week',
        start: '2026-08-24',
        end: '2026-08-30',
        previous: '2026-08-17',
        next: '2026-08-31',
      },
      today: '2026-12-22',
      minute: 600,
      days: [day('2026-08-26'), day('2026-08-27')],
      now: null,
      hours: null,
    })
    const Panel = (
      await import('@/components/documentos/persona/DiaPersonaPanel.vue')
    ).default
    const root = await mount(Panel, {
      doctype: 'Employee Checkin',
      name: 'CK-1',
      record: {
        doc: { employee: 'HR-EMP-1', time: '2026-08-27 18:02:00' },
        header: { title: 'Teresa' },
      },
    })
    expect(server.week.mock.calls[0][1]).toEqual({
      employee: 'HR-EMP-1',
      start: '2026-08-27',
    })
    expect(root.querySelector('[aria-pressed="true"]').dataset.dia).toBe(
      '2026-08-27',
    )
    expect(
      root.querySelector('[data-to="/equipo/persona/HR-EMP-1"]'),
    ).not.toBeNull()
  })

  it('an account opens the page of its person, and nothing without one', async () => {
    const Panel = (
      await import('@/components/documentos/persona/UsuarioPanel.vue')
    ).default
    const props = {
      name: 'ana@example.test',
      record: { doc: { full_name: 'Ana Ríos' } },
    }
    server.call.mockResolvedValue({ name: 'HR-EMP-1' })
    let root = await mount(Panel, props)
    expect(
      root.querySelector('[data-to="/equipo/persona/HR-EMP-1"]').textContent,
    ).toContain('Ana Ríos')
    app.unmount()
    server.call.mockResolvedValue({})
    root = await mount(Panel, props)
    expect(root.querySelector('a')).toBeNull()
  })

  it('what a worker may create stays creatable', async () => {
    for (const doctype of ['Account', 'Bank Transaction', 'Item Group'])
      expect((await loadProfile({ doctype })).creatable).not.toBe(false)
  })

  it('reads in a person’s words, and an expense opens on its own page', async () => {
    const own = await loadProfile({ doctype: 'Attendance' })
    const header = own.header({
      doctype: 'Attendance',
      name: 'HR-ATT-1',
      header: { status: 'Absent', title: 'Teresa' },
    })
    expect([header.statusLabel, header.tone]).toEqual(['Faltó', 'danger'])
    expect(documentRoute('Expense Claim', 'HR-EXP-1').path).toBe(
      '/gastos/gasto/HR-EXP-1',
    )
  })
})
