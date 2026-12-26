// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { isNeutralModule } from '../../src/composables/muelleShell.js'
import {
  PILL_WORD,
  STEP_ICONS,
  createOrder,
  followDestination,
  hasArrived,
  listMemoryKey,
  loadWholeOrder,
  missingFields,
  money,
  moreFrom,
  morePayload,
  moreValues,
  netRate,
  normalizeSegment,
  orderPayload,
  outcomeUnknown,
  parseDone,
  pendingSave,
  progressLabel,
  qty,
  queueState,
  reapplyRows,
  recordRoute,
  rowPrice,
  rowTotal,
  rowTotalAmount,
  ruleLocked,
  safeReturn,
  scannerReceiptUrl,
  stepPill,
} from '../../src/composables/useCompras.js'
import {
  acceptableCount,
  formFrom,
  normalizeState,
  purchaseSubtitle,
  purchaseTitle,
  shopArgs,
  stateChip,
  suggestionsFor,
} from '@/composables/useComprasEnLinea'

vi.mock('frappe-ui', async () =>
  (await import('./helpers/frappeUi.js')).frappeUi(['call', 'toast']),
)

describe('compras', () => {
  describe('Compras boot', () => {
    it('boots without the sales runtime', () => {
      expect(isNeutralModule('compras')).toBe(true)
      expect(isNeutralModule('contactos')).toBe(true)
      expect(isNeutralModule('ventas')).toBe(false)
      expect(isNeutralModule(undefined)).toBe(false)
    })
  })

  describe('queue and records', () => {
    it('keeps unknown segments on Por comprar', () => {
      expect(normalizeSegment('por-recibir')).toBe('por-recibir')
      expect(normalizeSegment('x')).toBe('por-comprar')
      expect(normalizeSegment(undefined)).toBe('por-comprar')
    })
    it('opens requests and orders on their own records', () => {
      expect(recordRoute({ kind: 'solicitud', name: 'MR-1' }).name).toBe(
        'CompraSolicitud',
      )
      expect(recordRoute({ kind: 'orden', name: 'PO-1' }).name).toBe(
        'CompraOrden',
      )
    })
    it('opens bills, captures and receipts of Facturas inside Compras', () => {
      expect(
        recordRoute({
          kind: 'factura',
          doctype: 'Purchase Invoice',
          name: 'B',
        }),
      ).toEqual({ name: 'CompraFactura', params: { name: 'B' } })
      expect(recordRoute({ kind: 'captura', name: 'CAP-1' }).name).toBe(
        'CompraCaptura',
      )
      expect(recordRoute({ kind: 'recepcion', name: 'PR-1' }).name).toBe(
        'CompraRecepcion',
      )
    })
    it('keeps the Facturas key so saved links still open it, with its chip', () => {
      expect(
        queueState({ segment: 'por-facturar', chip: 'por-pagar' }),
      ).toEqual({
        segment: 'por-facturar',
        chip: 'por-pagar',
        q: '',
        foco: '',
      })
      // A chip belongs to Facturas only; an unknown one is «Todas».
      expect(
        queueState({ segment: 'por-recibir', chip: 'por-pagar' }).chip,
      ).toBe('')
      expect(queueState({ segment: 'por-facturar', chip: 'x' }).chip).toBe('')
      // A list without a chip keeps the scroll key it always had.
      expect(listMemoryKey({ segment: 'por-facturar' })).toBe(
        'muelle:compras:list:por-facturar|',
      )
      expect(listMemoryKey({ segment: 'por-facturar', chip: 'sin-cfdi' })).toBe(
        'muelle:compras:list:por-facturar||sin-cfdi',
      )
    })
    it('says received and missing in the order unit through formatQty with commas', () => {
      expect(
        progressLabel({ ordered_qty: 3, received_qty: 1, uom: 'Pza' }),
      ).toBe('Received 1 of 3 pzas, 2 missing')
      expect(
        progressLabel({ ordered_qty: 3, received_qty: 3, uom: 'Nos' }),
      ).toBe('Received 3 of 3 pzas')
      expect(
        progressLabel({ ordered_qty: 2, received_qty: 0, uom: 'Nos' }),
      ).toBe('Nothing received of 2 pzas')
      expect(progressLabel({ ordered_qty: 3, received_qty: 0 })).toBe(
        'Nothing received of 3',
      )
      expect(progressLabel({ ordered_qty: null, per_received: 40 })).toBe(
        '40% received',
      )
    })
    it('uses one payable total helper for orders/requests and keeps server totals for bills, captures and receipts', () => {
      // Order with IVA: pre-tax total 6,285 vs payable grand_total 6,534.
      expect(
        rowTotalAmount({
          kind: 'orden',
          total: 6285,
          grand_total: 6534,
          currency: 'MXN',
        }),
      ).toBe(6534)
      expect(
        rowTotal({
          kind: 'orden',
          total: 6285,
          grand_total: 6534,
          currency: 'MXN',
        }),
      ).toBe('$6,534.00')
      // Order with rounded_total: payable figure is rounded_total.
      expect(
        rowTotalAmount({
          kind: 'orden',
          total: 3221.67,
          grand_total: 3737.14,
          rounded_total: 3737,
          currency: 'MXN',
        }),
      ).toBe(3737)
      // ERPNext sends rounded_total 0 when rounding is disabled: fall back to grand_total.
      expect(
        rowTotalAmount({
          kind: 'orden',
          total: 6285,
          grand_total: 6534,
          rounded_total: 0,
        }),
      ).toBe(6534)
      // Bills, captures and receipts keep what the server sends.
      expect(rowTotalAmount({ kind: 'factura', total: 300 })).toBe(300)
      expect(rowTotalAmount({ kind: 'captura', total: 206 })).toBe(206)
      expect(rowTotalAmount({ kind: 'recepcion', total: 36876.27 })).toBe(
        36876.27,
      )
      // Request without totals stays blank.
      expect(rowTotal({ kind: 'solicitud', name: 'MR-1' })).toBe('')
    })
    it('marks arrival only once something has actually been received on a confirmed order', () => {
      expect(
        hasArrived({
          kind: 'orden',
          docstatus: 1,
          ordered_qty: 2,
          received_qty: 0,
        }),
      ).toBe(false)
      expect(
        hasArrived({
          kind: 'orden',
          docstatus: 1,
          ordered_qty: 2,
          received_qty: 1,
        }),
      ).toBe(true)
      expect(
        hasArrived({
          kind: 'orden',
          docstatus: 0,
          ordered_qty: 2,
          received_qty: 1,
        }),
      ).toBe(false)
      expect(hasArrived({ kind: 'orden', docstatus: 1, per_received: 0 })).toBe(
        false,
      )
      expect(
        hasArrived({ kind: 'orden', docstatus: 1, per_received: 50 }),
      ).toBe(true)
    })
    it('every verb in STEP_ICONS has a PILL_WORD, and unknown verbs fall back to the full step label', () => {
      for (const verb of Object.keys(STEP_ICONS)) {
        expect(PILL_WORD[verb], `missing PILL_WORD for ${verb}`).toBeTruthy()
      }
      expect(
        stepPill({
          kind: 'factura',
          next: { verb: 'fiscal', label: 'Falta el CFDI' },
        }).short,
      ).toBe('Attach CFDI')
      expect(
        stepPill({
          kind: 'factura',
          next: { verb: 'abrir', label: 'Retenida' },
        }).short,
      ).toBe('Open')
      expect(
        stepPill({
          kind: 'factura',
          next: { verb: 'reparacion', label: 'Ligar a reparación' },
        }).short,
      ).toBe('Link')
      expect(
        stepPill({
          kind: 'factura',
          next: { verb: 'pedir_pago', label: 'Pedir que la paguen' },
        }).short,
      ).toBe('Ask to pay')
      expect(
        stepPill({
          kind: 'factura',
          next: { verb: 'pedir_registro', label: 'Pedir que la registren' },
        }).short,
      ).toBe('Ask to register')
      expect(
        stepPill({
          kind: 'factura',
          next: { verb: 'nuevo_paso_desconocido', label: 'Revisar con tienda' },
        }).short,
      ).toBe('Revisar con tienda')
    })
  })

  describe('editor payload', () => {
    const form = {
      name: 'PO-1',
      modified: '2026-10-05 10:00:00',
      supplier: 'SUP',
      company: 'CO',
      schedule_date: '2026-10-08',
      set_warehouse: 'WH',
      items: [
        {
          key: 1,
          name: 'row1',
          item_code: 'A',
          qty: '3',
          uom: 'Pza',
          rate: '',
          item_label: 'x',
          uoms: [],
        },
        {
          key: 2,
          name: '',
          item_code: 'B',
          qty: 1,
          uom: '',
          rate: '12.5',
          warehouse: 'WH2',
        },
      ],
    }
    it('sends only allowlisted fields and keeps exact row names', () => {
      expect(orderPayload(form)).toEqual({
        name: 'PO-1',
        modified: '2026-10-05 10:00:00',
        supplier: 'SUP',
        company: 'CO',
        schedule_date: '2026-10-08',
        set_warehouse: 'WH',
        items: [
          { name: 'row1', item_code: 'A', qty: 3, uom: 'Pza' },
          { item_code: 'B', qty: 1, rate: 12.5, warehouse: 'WH2' },
        ],
      })
    })
    it('names what is missing instead of failing silently', () => {
      expect(
        missingFields({
          supplier: '',
          company: 'CO',
          schedule_date: '',
          set_warehouse: '',
          items: [{ qty: 0 }],
        }),
      ).toEqual(['supplier', 'schedule_date', 'warehouse', 'qty'])
    })
  })

  describe('more details and line discounts', () => {
    const document = {
      transaction_date: '2026-11-06',
      taxes_and_charges: 'IVA 16 % - DC',
      taxes_and_charges_label: 'IVA 16 %',
      additional_discount_percentage: 0,
      discount_amount: 0,
      apply_discount_on: 'Grand Total',
      payment_terms_template: '',
      terms: 'Entregar en mostrador',
      terms_rich: false,
      ignore_pricing_rule: 0,
    }
    const editing = () => {
      const more = moreFrom(document)
      return { ...more, more_base: moreValues(more) }
    }
    it('sends only the details the worker changed', () => {
      const form = editing()
      expect(morePayload(form)).toEqual({})
      form.payment_terms_template = '30 días'
      expect(morePayload(form)).toEqual({ payment_terms_template: '30 días' })
    })
    it('an amount discount clears the percentage', () => {
      const form = editing()
      form.discount_kind = 'amount'
      form.discount_value = '50'
      expect(morePayload(form)).toEqual({ discount_amount: 50 })
      form.discount_kind = 'percent'
      form.discount_value = '5'
      expect(morePayload(form)).toEqual({ additional_discount_percentage: 5 })
    })
    it('reads a saved amount discount as an amount', () => {
      const more = moreFrom({ ...document, discount_amount: 120 })
      expect([more.discount_kind, more.discount_value]).toEqual(['amount', 120])
    })
    it('never sends formatted notes', () => {
      const form = { ...editing(), terms_rich: true, terms: '<b>x</b>' }
      expect(morePayload(form)).not.toHaveProperty('terms')
    })
    it('a line shows its price before the discount and what it costs after', () => {
      const row = { rate: 85, price_list_rate: 100, discount_percentage: 15 }
      expect(rowPrice(row)).toBe(100)
      expect(
        rowPrice({ rate: 85, price_list_rate: 100, discount_percentage: 0 }),
      ).toBe(85)
      expect(netRate(100, 15)).toBe(85)
      expect(netRate(100, 150)).toBe(0)
    })
    it('sends a line discount, and none when a saved one is emptied', () => {
      const payload = orderPayload({
        name: 'PO-1',
        modified: 'v1',
        items: [
          {
            name: 'row1',
            item_code: 'A',
            qty: 1,
            rate: 100,
            discount_percentage: 15,
          },
          {
            name: 'row2',
            item_code: 'B',
            qty: 1,
            rate: 10,
            discount_percentage: '',
          },
          {
            name: '',
            item_code: 'C',
            qty: 1,
            rate: 10,
            discount_percentage: '',
          },
        ],
      })
      expect(payload.items.map((row) => row.discount_percentage)).toEqual([
        15,
        0,
        undefined,
      ])
    })
    it('a supplier discount owns the line % unless automatic discounts are off', () => {
      const row = { rules: [{ name: 'PRLE-0001', title: 'Tecnomaxx 10 %' }] }
      expect(ruleLocked(row, { ignore_pricing_rule: false })).toBe(true)
      expect(ruleLocked(row, { ignore_pricing_rule: true })).toBe(false)
      expect(ruleLocked({ rules: [] }, { ignore_pricing_rule: false })).toBe(
        false,
      )
    })
    it('a line discount above 100 % blocks the save', () => {
      expect(
        missingFields({
          supplier: 'S',
          company: 'CO',
          schedule_date: '2026-11-10',
          set_warehouse: 'WH',
          items: [{ qty: 1, discount_percentage: '101' }],
        }),
      ).toEqual(['discount'])
    })
    it('hears back which supplier discount was saved', () => {
      expect(parseDone('Pricing Rule:PRLE-0001')).toEqual({
        doctype: 'Pricing Rule',
        name: 'PRLE-0001',
      })
    })
  })

  describe('return-to protocol', () => {
    it('accepts only local allowed paths', () => {
      expect(safeReturn('/posapp/pos')).toBe('/posapp/pos')
      expect(safeReturn('/crm/pendientes?x=1')).toBe('/crm/pendientes?x=1')
      for (const bad of [
        '//evil.test/crm',
        'https://evil.test/crm/',
        '/crm/../app',
        '/files/x',
        'javascript:alert(1)',
        null,
      ]) {
        expect(safeReturn(bad)).toBeNull()
      }
    })
    it('round-trips the Escáner receipt hand-off', () => {
      expect(scannerReceiptUrl('PR-1', 'PO/1')).toBe(
        '/scan/docs/PR/PR-1?return_to=%2Fcrm%2Fcompras%2Forden%2FPO%252F1&return_label=Compras',
      )
      expect(parseDone('Purchase Receipt:PR-1')).toEqual({
        doctype: 'Purchase Receipt',
        name: 'PR-1',
      })
      expect(parseDone('User:admin')).toBeNull()
    })
  })

  describe('editor recovery (review findings 3, 5, 6)', () => {
    it('moves rows that followed the old destination, keeps deliberate ones', () => {
      const items = [
        { warehouse: 'WH-A' },
        { warehouse: '' },
        { warehouse: 'WH-C' },
      ]
      followDestination(items, 'WH-A', 'WH-B')
      expect(items.map((row) => row.warehouse)).toEqual([
        'WH-B',
        'WH-B',
        'WH-C',
      ])
    })

    it('loads every row page before comparing or recovering', async () => {
      const all = Array.from({ length: 201 }, (_, i) => ({
        name: `row${i + 1}`,
        item_code: 'A',
        qty: 1,
      }))
      const api = async (_method, { row_start = 0 }) => ({
        document: { name: 'PO-1', modified: 'v2' },
        rows: all.slice(row_start, row_start + 200),
        rows_scope: { total: 201, has_more: row_start + 200 < 201 },
      })
      const whole = await loadWholeOrder(api, 'PO-1')
      expect(whole.rows).toHaveLength(201)
      expect(whole.complete).toBe(true)
      expect(whole.rows[200].name).toBe('row201')
    })

    it('reapplies without inventing identities or dropping request lineage', () => {
      const current = [{ name: 'row1' }, { name: 'row201' }]
      const mine = [
        { name: 'row1', item_code: 'A' },
        { name: 'row201', item_code: 'A', material_request: 'MR-1' },
        { name: 'gone', item_code: 'B' },
        { name: 'gone-mr', item_code: 'C', material_request: 'MR-2' },
        { name: '', item_code: 'D' },
      ]
      const { items, dropped } = reapplyRows(mine, current)
      expect(items.map((row) => row.name)).toEqual(['row1', 'row201', '', ''])
      expect(items[1].material_request).toBe('MR-1')
      expect(dropped.map((row) => row.name)).toEqual(['gone-mr'])
    })

    it('sends the loaded row count with a saved order', () => {
      const payload = orderPayload({
        name: 'PO-1',
        modified: 'v1',
        row_total: 201,
        items: [],
      })
      expect(payload.row_total).toBe(201)
      expect(orderPayload({ name: '', items: [] }).row_total).toBeUndefined()
    })

    it('a lost create answer plus a reload asks about the same operation', async () => {
      const store = new Map()
      globalThis.sessionStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
      }
      // A server that commits by request id (the creation key) and loses the
      // first answer on the wire.
      const created = new Map()
      let loseAnswer = true
      const api = async (method, { request_id, data }) => {
        expect(method).toBe('save_order')
        if (!created.has(request_id))
          created.set(request_id, { name: `PO-${created.size + 1}`, data })
        if (loseAnswer) {
          loseAnswer = false
          throw Object.assign(new Error('offline'), { offline: true })
        }
        return { name: created.get(request_id).name }
      }
      const form = {
        name: '',
        supplier: 'SUP',
        company: 'CO',
        schedule_date: '2026-10-08',
        set_warehouse: 'WH',
        items: [{ item_code: 'A', qty: 1 }],
      }
      await expect(createOrder(api, 'u:new', form)).rejects.toThrow('offline')
      expect(pendingSave('u:new')).toBeTruthy()
      // Reload: only the stored operation survives; the worker edits and saves.
      const edited = { ...form, items: [{ item_code: 'A', qty: 2 }] }
      const result = await createOrder(api, 'u:new', edited)
      expect(result.name).toBe('PO-1')
      expect(result.resent).toBe(true)
      expect(created.size).toBe(1)
      expect(pendingSave('u:new')).toBeNull()
    })

    it('a definite refusal releases the operation; an unknown outcome keeps it', async () => {
      const store = new Map()
      globalThis.sessionStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
      }
      const form = { name: '', items: [{ item_code: 'A', qty: 1 }] }
      const busy = async () => {
        throw Object.assign(new Error('busy'), { status: 429 })
      }
      await expect(createOrder(busy, 'k', form)).rejects.toThrow('busy')
      expect(outcomeUnknown({ status: 429 })).toBe(true)
      expect(pendingSave('k')).toBeTruthy()
      const refused = async () => {
        throw Object.assign(new Error('no'), { status: 417 })
      }
      await expect(createOrder(refused, 'k', form)).rejects.toThrow('no')
      expect(pendingSave('k')).toBeNull()
    })
  })

  // Gastos, Presupuesto, Suscripciones, Resultados and Productos read their
  // amounts through useCompras.money: the shop's format, never the phone's.
  describe("amounts in the shop's currency and language", () => {
    function inShop(currency, country, run) {
      const before = [window.sysdefaults, window.country_code]
      window.sysdefaults = { ...before[0], currency }
      window.country_code = country
      try {
        return run()
      } finally {
        ;[window.sysdefaults, window.country_code] = before
      }
    }

    it('a Mexican shop reads pesos as «$1,500.00», whatever the runner speaks', () => {
      expect(money(1500, 'MXN')).toBe('$1,500.00')
      expect(money(1500)).toBe('$1,500.00')
      expect(money(-80.5, 'MXN')).toBe('-$80.50')
      expect(qty(1234.5)).toBe('1,234.5')
    })

    it('another currency keeps its code and its decimals; no amount stays blank', () => {
      expect(money(12, 'USD')).toBe('USD 12.00')
      expect(money(1.234, 'KWD')).toBe('KWD 1.234')
      inShop('CLP', 'CL', () => expect(money(1500)).toBe('$1.500'))
      expect(money(null)).toBe('')
      expect(money(undefined, 'MXN')).toBe('')
    })

    it('a Colombian shop reads its own separators and whole pesos', () => {
      inShop('COP', 'CO', () => {
        expect(money(1500, 'COP')).toMatch(/^\$\s?1\.500$/)
        expect(qty(1234.5)).toBe('1.234,5')
      })
    })
  })
})

// Compras › En línea: what the worker reads of an online purchase and what a tap sends.
describe('comprasEnLinea', () => {
  const READING = {
    compra_mp: 'MPC-2026-10492',
    tienda: 'Mercado Libre',
    total: 194.97,
    moneda: 'MXN',
    articulos: [
      {
        nombre: 'Batería Para Redmi Note 12 Pro Bp4k',
        cantidad: 1,
        precio: 194.97,
        catalogo: null,
        nuevo: {
          nombre: 'Bateria para Xiaomi Redmi Note 12 Pro - BP4K',
          grupo: 'Baterías',
        },
      },
      {
        nombre: 'Funda Galaxy A27',
        cantidad: 2,
        precio: 50,
        catalogo: { articulo: 'IPN000123', nombre: 'Funda Galaxy A27' },
      },
    ],
  }

  describe('the list', () => {
    it('names a purchase by its lines, else by what Mercado Pago called it', () => {
      expect(
        purchaseTitle({ articulos: [{ titulo: 'A' }, { titulo: 'B' }] }),
      ).toBe('A; B')
      expect(purchaseTitle({ concepto: 'Suscripción a Meli+' })).toBe(
        'Suscripción a Meli+',
      )
      expect(
        purchaseSubtitle({
          vendedor: 'GADGETTROOPSMXF',
          fecha: '2026-11-21 20:51',
        }),
      ).toBe('GADGETTROOPSMXF, 2026-11-21')
    })
    it('a row reads its state as a chip, and an unknown state falls back', () => {
      expect(stateChip('por revisar').tone).toBe('warning')
      expect(stateChip('registrada').tone).toBe('success')
      expect(stateChip('por recibir').label).toBe('To receive')
      expect(normalizeState('por_recibir')).toBe('por_recibir')
      expect(normalizeState('perdidas')).toBe('por_revisar')
      expect(normalizeState('todas')).toBe('todas')
    })
  })

  describe('registering for the shop', () => {
    it('a line keeps its catalog match, else the name and group a new item gets', () => {
      const form = formFrom(READING)
      expect(form.lineas[0]).toMatchObject({
        articulo: '',
        nombre: 'Bateria para Xiaomi Redmi Note 12 Pro - BP4K',
        grupo: 'Baterías',
      })
      expect(form.lineas[1]).toMatchObject({
        articulo: 'IPN000123',
        cantidad: 2,
      })
    })
    it('sends the purchase, its lines with their repairs, the store and deals', () => {
      const form = formFrom(READING)
      form.almacen = 'Tienda Centro - GD'
      form.lineas[0].reparaciones.push({
        value: 'RO-00812',
        label: 'Redmi Note 12 Pro',
      })
      form.tratos.push({ value: 'CRM-DEAL-2026-00044', label: 'Ana López' })
      const args = shopArgs(READING, form)
      expect(args).toMatchObject({
        compra_mp: 'MPC-2026-10492',
        tienda: 'Mercado Libre',
        almacen: 'Tienda Centro - GD',
        tratos: ['CRM-DEAL-2026-00044'],
      })
      // a purchase-wide repair reaches only a one-line purchase: each line names its own
      expect(args.reparaciones).toBeUndefined()
      expect(args.lineas[0]).toMatchObject({
        nombre: 'Bateria para Xiaomi Redmi Note 12 Pro - BP4K',
        grupo: 'Baterías',
        cantidad: 1,
        reparaciones: ['RO-00812'],
      })
      expect(args.lineas[1]).toMatchObject({
        articulo: 'IPN000123',
        cantidad: 2,
      })
      expect(args.lineas[1].reparaciones).toBeUndefined()
    })
    it('a cart line starts on the open repair the reading found for its device', () => {
      const cart = {
        compra_mp: 'MPC-2026-12509',
        tienda: 'Mercado Libre',
        articulos: [
          {
            nombre: 'Batería Pila Para Zte Blade V Smart',
            cantidad: 1,
            precio: 192.77,
            nuevo: { nombre: 'Bateria ZTE Blade V Smart', grupo: 'Baterías' },
          },
          {
            nombre: 'Cristal Camara Trasera Moto Edge 60 Fusión',
            cantidad: 1,
            precio: 162,
            nuevo: {
              nombre: 'Cristal de Camara Edge 60 Fusion',
              grupo: 'Cristales de Cámara',
            },
            reparacion: {
              orden: 'RO-00784',
              equipo: 'Motorola Edge 60 Fusion · Alexis Tiznado',
              estado: 'En Trabajo',
            },
          },
        ],
      }
      const form = formFrom(cart)
      expect(form.lineas[0].reparaciones).toEqual([])
      expect(form.lineas[1].reparaciones).toEqual([
        {
          value: 'RO-00784',
          label: 'Motorola Edge 60 Fusion · Alexis Tiznado',
          hint: 'En Trabajo',
        },
      ])
      const args = shopArgs(cart, form)
      expect(args.lineas[0].reparaciones).toBeUndefined()
      expect(args.lineas[1].reparaciones).toEqual(['RO-00784'])
    })
    it('the repairs a line may be for stay as suggestions until one is picked', () => {
      const form = formFrom({
        articulos: [
          {
            nombre: 'Pantalla A15',
            reparaciones_posibles: [
              { orden: 'RO-00901', equipo: 'Galaxy A15 · Ana' },
              { orden: 'RO-00902', equipo: 'Galaxy A15 · Luis' },
            ],
          },
        ],
      })
      const line = form.lineas[0]
      expect(line.reparaciones).toEqual([])
      expect(suggestionsFor(line).map((r) => r.value)).toEqual([
        'RO-00901',
        'RO-00902',
      ])
      line.reparaciones.push(line.posibles[1])
      expect(suggestionsFor(line).map((r) => r.value)).toEqual(['RO-00901'])
    })
    it('the card applies only when a line is acceptable', () => {
      expect(acceptableCount([{ error: 'ya está registrada' }])).toBe(0)
      expect(acceptableCount([{ label: 'Factura' }, { error: 'x' }])).toBe(1)
    })
  })
})
