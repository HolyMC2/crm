import { describe, expect, it, vi } from 'vitest'
import {
  documentRoute,
  floorRoute,
  handoffRoute,
  listRoute,
  moduleOf,
  profileBySlug,
  profileFor,
  PROFILES,
  readableDoctypes,
} from '@/documentos/registry'
import {
  chipCountFilters,
  fieldFilters,
  filterOptions,
  listFilters,
  periodRange,
  PERIODS,
  readListQuery,
  writeListQuery,
} from '@/documentos/listState'
import {
  docStatus,
  genericProfile,
  storeName,
  titleOf,
} from '@/documentos/profiles/_generic'
import salesInvoice from '@/documentos/profiles/sales_invoice'
import quotation from '@/documentos/profiles/quotation'
import stockEntry from '@/documentos/profiles/stock_entry'
import stockReconciliation from '@/documentos/profiles/stock_reconciliation'
import { loadProfile } from '@/documentos/profiles'
import { documentItem, documentosPlaces } from '@/documentos/palette'
import { TIPOS } from '@/utils/inmobiliariaTipos'
import { createApp, h, nextTick } from 'vue'
import Actividad from '@/components/documentos/Actividad.vue'
import {
  dependsOk,
  itemFromQuery,
  makeTarget,
  missingRequired,
  prefillFromQuery,
  relabel,
  rowsChanged,
  rowsForSave,
  sourceFromQuery,
  wantedFields,
} from '@/documentos/form'
import materialRequest from '@/documentos/profiles/material_request'
import rfq from '@/documentos/profiles/request_for_quotation'
import supplierQuotation from '@/documentos/profiles/supplier_quotation'
import purchaseOrder from '@/documentos/profiles/purchase_order'
import purchaseReceipt from '@/documentos/profiles/purchase_receipt'
import purchaseInvoice from '@/documentos/profiles/purchase_invoice'
import pago from '@/documentos/profiles/payment_entry_pay'
import {
  arrivalLine,
  itemsLine,
  localToday,
  requestTitle,
} from '@/documentos/profiles/_compras'
import { chainSteps, pendingStep } from '@/components/documentos/compras/cadena'
import {
  cellText,
  facetGroups,
  facetOptions,
  floorChips,
  floorProfile,
} from '@/documentos/profiles/_floor'
import {
  confirmCopy,
  curateFormats,
  deskUrl,
  pdfUrl,
  shellUrl,
  toolsFor,
} from '@/documentos/tools'
import quotation2 from '@/documentos/profiles/quotation.js'
import salesOrder, { deliveryLine } from '@/documentos/profiles/sales_order.js'
import deliveryNote from '@/documentos/profiles/delivery_note.js'
import salesInvoice2 from '@/documentos/profiles/sales_invoice.js'
import posInvoice from '@/documentos/profiles/pos_invoice.js'
import cobro from '@/documentos/profiles/payment_entry_receive.js'
import {
  itemsLine as itemsLine2,
  PRINT,
} from '@/documentos/profiles/_ventas.js'
import {
  attributionRows,
  chainViews,
  stepView,
  whoLine,
} from '@/components/documentos/ventas/origen.js'

vi.mock('frappe-ui', async () =>
  (await import('./helpers/frappeUi.js')).frappeUi(['call']),
)

describe('documentos', () => {
  const boot = (doctypes, extra = {}) => ({
    modules: {
      documentos: { enabled: true, capabilities: { doctypes } },
      inventario: {
        enabled: true,
        capabilities: { doctypes: ['Stock Entry', 'Warehouse'] },
      },
      ...extra,
    },
  })

  describe('documentos registry', () => {
    it('has unique slugs per module and Spanish labels', () => {
      const keys = PROFILES.map((p) => `${p.base || '/documentos'}/${p.slug}`)
      expect(new Set(keys).size).toBe(keys.length)
      for (const p of PROFILES)
        expect(p.label).not.toMatch(/Invoice|Order|Entry/)
    })

    it('opens a document in its profile, a handoff page or the floor', () => {
      expect(documentRoute('Sales Invoice', 'ACC-SINV-2026-00001')).toEqual({
        path: '/documentos/facturas/ACC-SINV-2026-00001',
      })
      expect(documentRoute('Purchase Order', 'PUR-ORD-1')).toEqual({
        path: '/compras/orden/PUR-ORD-1',
      })
      expect(documentRoute('Purchase Invoice', 'X/1')).toEqual({
        path: '/gastos/factura/X%2F1',
      })
      expect(documentRoute('Item', 'IPHONE 13')).toEqual({
        path: '/productos/IPHONE%2013',
      })
      expect(documentRoute('Venta Inmobiliaria', 'VTA-2026-00001')).toEqual({
        path: '/inmobiliaria/venta/VTA-2026-00001',
      })
      expect(documentRoute('Expediente de Cliente', 'Laura Smith')).toEqual({
        path: '/inmobiliaria/expediente/Laura%20Smith',
      })
      expect(documentRoute('Stock Entry', 'MAT-STE-1')).toEqual({
        path: '/inventario/entradas/MAT-STE-1',
      })
      expect(documentRoute('Journal Entry', 'ACC-JV-1')).toEqual({
        path: '/documentos/tipo/Journal%20Entry/ACC-JV-1',
      })
      expect(documentRoute('', 'x')).toBeNull()
      expect(documentRoute('Sales Invoice', '')).toBeNull()
    })

    it('hands every Inmobiliaria record to its screen in the shell', () => {
      expect(Object.keys(TIPOS)).toHaveLength(17)
      for (const [tipo, { doctype }] of Object.entries(TIPOS))
        expect(documentRoute(doctype, 'A/1 B')).toEqual({
          path: `/inmobiliaria/${tipo}/A%2F1%20B`,
        })
    })

    it('picks cobros or pagos for a Payment Entry by its type', () => {
      expect(
        documentRoute('Payment Entry', 'PE-1', {
          hint: { payment_type: 'Pay' },
        }).path,
      ).toBe('/documentos/pagos/PE-1')
      expect(
        documentRoute('Payment Entry', 'PE-1', {
          hint: { payment_type: 'Receive' },
        }).path,
      ).toBe('/documentos/cobros/PE-1')
      expect(profileFor('Payment Entry').slug).toBe('cobros')
    })

    it('returns null for a curated doctype the boot says this worker cannot read', () => {
      const b = boot(['Quotation'])
      expect(documentRoute('Sales Invoice', 'A', { boot: b })).toBeNull()
      expect(documentRoute('Quotation', 'Q', { boot: b }).path).toBe(
        '/documentos/cotizaciones/Q',
      )
      expect(
        documentRoute('Note', 'abc', {
          boot: { modules: { documentos: { enabled: false } } },
        }),
      ).toBeNull()
      expect(readableDoctypes(b).has('Stock Entry')).toBe(true)
      expect(readableDoctypes(null)).toBeNull()
    })

    it('names the module that owns a list', () => {
      expect(moduleOf(profileBySlug('ajustes', '/inventario'))).toBe(
        'inventario',
      )
      expect(moduleOf(profileBySlug('facturas'))).toBe('documentos')
      expect(profileBySlug('ajustes')).toBeNull()
      expect(listRoute(profileBySlug('facturas'), { q: 'ana' })).toEqual({
        path: '/documentos/facturas',
        query: { q: 'ana' },
      })
      expect(floorRoute('Item Price')).toEqual({
        path: '/documentos/tipo/Item%20Price',
      })
    })
  })

  describe('documentos list state', () => {
    it('round-trips chip, search, sort, «Filtros» and a connection scope through the URL', () => {
      const state = {
        chip: 'vencidas',
        search: ' ana ',
        sort: 'due_date asc',
        filters: { is_return: '1' },
        scope: [['Sales Invoice Item', 'sales_order', '=', 'SO-1']],
        scopeLabel: 'el pedido de Ana',
      }
      const query = writeListQuery(state, { defaultChip: 'por-cobrar' })
      expect(query).toMatchObject({
        estado: 'vencidas',
        q: 'ana',
        orden: 'due_date asc',
        f_is_return: '1',
      })
      const back = readListQuery(JSON.parse(JSON.stringify(query)))
      expect(back).toEqual({ ...state, search: 'ana' })
    })

    it('keeps the default chip out of the URL and survives a broken scope', () => {
      expect(
        writeListQuery(
          { chip: 'por-cobrar', filters: {} },
          { defaultChip: 'por-cobrar' },
        ),
      ).toEqual({})
      expect(readListQuery({ de: '{nope' }).scope).toBeNull()
      expect(readListQuery({}).chip).toBeNull()
    })

    it('builds server filters from the base list, chip, «Filtros» and scope', () => {
      const profile = {
        filters: [['payment_type', '=', 'Receive']],
        chips: salesInvoice.chips,
        defaultChip: 'por-cobrar',
      }
      const filters = listFilters(profile, {
        chip: null,
        filters: { is_return: '0' },
        scope: [['x', '=', 1]],
      })
      expect(filters[0]).toEqual(['payment_type', '=', 'Receive'])
      expect(filters).toContainEqual(['docstatus', '=', 1])
      expect(filters).toContainEqual(['is_return', '=', '0'])
      expect(filters).toContainEqual(['x', '=', 1])
      const counts = chipCountFilters(profile, {
        chip: 'vencidas',
        filters: {},
      })
      expect(Object.keys(counts)).toEqual([
        'todos',
        'por-cobrar',
        'vencidas',
        'borradores',
        'pagadas',
      ])
      expect(counts.todos).toEqual([['payment_type', '=', 'Receive']])
    })

    it('drops the implicit default status chip while searching, but respects an explicit chip', () => {
      const profile = {
        filters: [['company', '=', 'Shop']],
        chips: salesInvoice.chips,
        defaultChip: 'por-cobrar',
      }
      // Implicit default + search: searches across all statuses so paid/cancelled IDs turn up.
      expect(
        listFilters(profile, {
          chip: null,
          search: 'ACC-SINV-2026-04537',
          filters: {},
        }),
      ).toEqual([['company', '=', 'Shop']])
      // Explicit chip + search: keeps the chosen status filter.
      const explicit = listFilters(profile, {
        chip: 'por-cobrar',
        search: 'ACC-SINV-2026-04537',
        filters: {},
      })
      expect(explicit).toContainEqual(['docstatus', '=', 1])
      // Clearing the search returns to the default chip.
      const cleared = listFilters(profile, {
        chip: null,
        search: '   ',
        filters: {},
      })
      expect(cleared).toContainEqual(['docstatus', '=', 1])
    })
  })

  describe('documentos profiles', () => {
    it('never titles a row with its ID', () => {
      expect(
        titleOf(
          { title: 'ACC-SINV-2026-00001', name: 'ACC-SINV-2026-00001' },
          'Sales Invoice',
        ),
      ).toBe('Factura')
      expect(
        titleOf({ title: '', name: 'Tienda Centro - DM' }, 'Warehouse'),
      ).toBe('Tienda Centro - DM')
      expect(titleOf({ title: 'Ana López', name: 'X' }, 'Quotation')).toBe(
        'Ana López',
      )
      const row = genericProfile.row(
        {
          name: 'MAT-STE-2026-00004',
          title: '',
          docstatus: 0,
          date: '2026-10-01',
        },
        { doctype: 'Stock Entry' },
      )
      expect(row.title).toBe('Movimiento de inventario')
      expect(row.subtitle).toContain('Borrador')
      expect(row.subtitle).toContain('MAT-STE-2026-00004')
    })

    it('reads draft and cancelled without a status field', () => {
      expect(docStatus({ docstatus: 0 })).toBe('Draft')
      expect(docStatus({ docstatus: 2, status: 'Paid' })).toBe('Cancelled')
      expect(docStatus({ docstatus: 1, status: 'Overdue' })).toBe('Overdue')
    })

    it('a factura row says what is owed and marks overdue', () => {
      const row = salesInvoice.row({
        name: 'ACC-SINV-1',
        title: 'Ana López',
        status: 'Overdue',
        docstatus: 1,
        amount: 1500,
        outstanding: 500,
        currency: 'MXN',
        due: '2020-01-01',
        date: '2019-12-01',
        fields: {},
      })
      expect(row.title).toBe('Ana López')
      expect(row.subtitle).toMatch(/^Venció hace \d+ días · debe \$500\.00$/)
      expect(row.subtitleTone).toBe('danger')
      expect(row.meta).toBe('$1,500.00')
    })

    it('a cotización row says until when it is valid', () => {
      const future = new Date(Date.now() + 10 * 864e5)
        .toISOString()
        .slice(0, 10)
      const row = quotation.row({
        name: 'Q',
        title: 'Ana',
        status: 'Open',
        docstatus: 1,
        amount: 10,
        due: future,
      })
      expect(row.subtitle).toMatch(/^Válida hasta /)
    })

    it('a movimiento reads by purpose and stores, never its ID', () => {
      const base = {
        name: 'MAT-STE-2026-00012',
        title: 'Material Transfer',
        docstatus: 1,
        date: '2020-03-05',
        amount: 1250,
        currency: 'MXN',
      }
      const traspaso = stockEntry.row({
        ...base,
        fields: {
          purpose: 'Material Transfer',
          from_warehouse: 'Centro - D',
          to_warehouse: 'Bodega Norte - D',
        },
      })
      // A traspaso reads by its two stores; the kind leads the line.
      expect(traspaso.title).toBe('Centro → Bodega Norte')
      expect(traspaso.subtitle).toBe('Traspaso · 5 mar 2020')
      expect(traspaso.meta).toBe('$1,250.00')
      expect(traspaso.statusLabel).toBe('Confirmado')
      expect(traspaso.icon).toBe('lucide-arrow-left-right')
      const entrada = stockEntry.row({
        ...base,
        docstatus: 0,
        amount: 0,
        fields: { purpose: 'Material Receipt', to_warehouse: 'Centro - D' },
      })
      expect(entrada.title).toBe('Entrada · Centro')
      expect(entrada.subtitle).toMatch(/^Borrador · /)
      expect(entrada.meta).toBe('')
      expect(
        stockEntry.row({
          ...base,
          docstatus: 2,
          fields: { purpose: 'Material Issue', from_warehouse: 'Bodega - D' },
        }),
      ).toMatchObject({ title: 'Salida · Bodega', statusLabel: 'Cancelado' })
      expect(
        stockEntry.row({ ...base, fields: { purpose: 'Repack' } }).title,
      ).toBe('Reempaque')
      expect(
        stockEntry.row({
          ...base,
          fields: {
            purpose: 'Material Consumption for Manufacture',
            from_warehouse: 'Taller - D',
          },
        }).title,
      ).toBe('Consumo · Taller')
      // A salida registered as merma on a product says so.
      expect(
        stockEntry.row({
          ...base,
          fields: {
            purpose: 'Material Issue',
            stock_entry_type: 'Merma',
            from_warehouse: 'Centro - D',
          },
        }).title,
      ).toBe('Merma · Centro')
      // Unknown purpose and no server title: the kind, never MAT-STE-…
      const bare = stockEntry.row({ ...base, title: '', fields: {} })
      expect(bare.title).toBe('Movimiento de inventario')
      for (const r of [traspaso, entrada, bare])
        expect(r.title).not.toContain('MAT-STE')
    })

    it('stock rows read by what moved, then kind · store · date (DD1)', () => {
      expect(stockEntry.fields).toContain('_items')
      expect(stockReconciliation.fields).toContain('_items')
      const base = { name: 'MAT-STE-9', docstatus: 1, date: '2020-03-05' }
      const items = (count, extra = {}) => ({
        count,
        first: [{ name: 'Loyal Item', qty: 2, uom: 'Nos' }],
        ...extra,
      })
      // The lab keeps an entry's store on its rows, not the header.
      const entrada = stockEntry.row({
        ...base,
        amount: 300,
        currency: 'MXN',
        fields: { purpose: 'Material Receipt' },
        items: items(3, { source: '', target: 'Escuinapa - D' }),
      })
      expect(entrada).toMatchObject({
        title: 'Loyal Item y 2 más',
        subtitle: 'Entrada · 5 mar 2020 · Escuinapa',
        meta: '$300.00',
      })
      const traspaso = stockEntry.row({
        ...base,
        docstatus: 0,
        fields: { purpose: 'Material Transfer' },
        items: items(1, { source: 'Escuinapa - D', target: 'CCAPI-WH-A - D' }),
      })
      expect(traspaso).toMatchObject({
        title: 'Escuinapa → CCAPI-WH-A',
        subtitle: 'Traspaso · Borrador · 5 mar 2020 · Loyal Item',
      })
      const ajuste = stockReconciliation.row({
        ...base,
        name: 'MAT-RECO-9',
        lines: 3,
        fields: { purpose: 'Stock Reconciliation', set_warehouse: '' },
        items: items(3, { target: 'Centro - D' }),
      })
      expect(ajuste).toMatchObject({
        title: 'Loyal Item y 2 más',
        subtitle: 'Ajuste · 5 mar 2020 · Centro',
      })
      for (const r of [entrada, traspaso, ajuste])
        expect(r.title).not.toMatch(/MAT-|Stock /)
    })

    it('a movimiento chip filters by purpose and the header names the kind', () => {
      const chip = (v) => stockEntry.chips.find((c) => c.value === v)
      expect(stockEntry.chips.map((c) => c.label)).toEqual([
        'Todas',
        'Borradores',
        'Entradas',
        'Salidas',
        'Traspasos',
      ])
      expect(chip('traspasos').filters[1][2]).toContain(
        'Material Transfer for Manufacture',
      )
      expect(chip('salidas').filters[1][2]).toContain('Material Issue')
      const record = {
        doctype: 'Stock Entry',
        name: 'MAT-STE-1',
        submittable: true,
        header: { docstatus: 0, title: 'Traspaso · Centro → Bodega' },
        doc: {
          purpose: 'Send to Subcontractor',
          from_warehouse: 'Centro - D',
          to_warehouse: 'Maquila - D',
        },
      }
      const view = stockEntry.header(record)
      expect(view).toMatchObject({
        title: 'Centro → Maquila',
        kind: 'Traspaso',
        number: 'MAT-STE-1',
        statusLabel: 'Borrador',
        amount: '',
      })
      expect(stockEntry.nextStep(record)).toMatchObject({ submit: true })
      expect(stockEntry.stages(record).map((s) => s.current)).toEqual([
        true,
        false,
      ])
      expect(stockEntry.sections).not.toContain('totals')
    })

    it('an ajuste reads by its store and counts its rows', () => {
      const row = stockReconciliation.row({
        name: 'MAT-RECO-2026-00003',
        title: 'Stock Reconciliation',
        docstatus: 1,
        date: '2020-03-05',
        lines: 3,
        fields: {
          purpose: 'Stock Reconciliation',
          set_warehouse: 'Centro - D',
        },
      })
      expect(row).toMatchObject({
        title: 'Ajuste · Centro',
        subtitle: 'Confirmado · 5 mar 2020',
        meta: '3 artículos',
      })
      const opening = stockReconciliation.row({
        name: 'MAT-RECO-2026-00004',
        title: 'Opening Stock',
        docstatus: 0,
        date: '2020-03-05',
        lines: 1,
        fields: { purpose: 'Opening Stock', set_warehouse: '' },
      })
      expect(opening.title).toBe('Inventario inicial')
      expect(opening.meta).toBe('1 artículo')
      expect(
        stockReconciliation.row({
          name: 'MAT-RECO-2026-00001',
          docstatus: 0,
          fields: {},
        }).title,
      ).toBe('Ajuste de inventario')
      expect(stockReconciliation.chips.map((c) => c.label)).toEqual([
        'Todos',
        'Borradores',
        'Confirmados',
      ])
      expect(stockReconciliation.editFields).toEqual([
        'purpose',
        'set_warehouse',
      ])
      expect(
        stockReconciliation.header({
          doctype: 'Stock Reconciliation',
          name: 'MAT-RECO-1',
          header: { docstatus: 2 },
          doc: { purpose: 'Opening Stock', set_warehouse: 'Bodega - D' },
        }),
      ).toMatchObject({
        title: 'Bodega',
        kind: 'Inventario inicial',
        statusLabel: 'Cancelado',
      })
    })

    it('strips the company suffix from a store', () => {
      expect(storeName('Centro - D')).toBe('Centro')
      expect(storeName('Bodega - Norte - DM')).toBe('Bodega - Norte')
      expect(storeName('Stores')).toBe('Stores')
      expect(storeName(null)).toBe('')
    })

    it('merges a curated profile over the generic one', async () => {
      const p = await loadProfile({ doctype: 'Sales Invoice' })
      expect(p.slug).toBe('facturas')
      expect(p.defaultChip).toBe('por-cobrar')
      expect(p.sections).toEqual(genericProfile.sections)
      for (const [slug, doctype] of [
        ['entradas', 'Stock Entry'],
        ['ajustes', 'Stock Reconciliation'],
      ]) {
        const entry = profileBySlug(slug, '/inventario')
        expect(entry.doctype).toBe(doctype)
        const inv = await loadProfile({ doctype, entry })
        expect(inv.slug).toBe(slug)
        expect(inv.base).toBe('/inventario')
        expect(inv.defaultChip).toBe('')
        // «Todas» leads the row, and is the default view of both
        expect(inv.chips.map((c) => c.value).slice(0, 2)).toEqual([
          '',
          'borradores',
        ])
      }
      const floor = await loadProfile({ doctype: 'ToDo' })
      expect(floor.slug).toBeNull()
      expect(floor.chips).toEqual(genericProfile.chips)
    })
  })

  describe('documentos palette', () => {
    it('a found document reads party first, opens its record', () => {
      const item = documentItem(
        {
          doctype: 'Sales Invoice',
          name: 'ACC-SINV-1',
          title: 'Ana',
          status: 'Paid',
          amount: 10,
          currency: 'MXN',
        },
        boot(['Sales Invoice']),
      )
      expect(item.title).toBe('Ana')
      expect(item.subtitle).toBe('Factura · Pagada · $10.00')
      expect(item.href).toBe('/documentos/facturas/ACC-SINV-1')
    })

    it('a folio shows only to whoever typed it; a random name never does', () => {
      const line = (row, typed) => {
        const item = documentItem(
          { doctype: 'Material Request', status: 'Draft', ...row },
          boot(['Material Request']),
          typed,
        )
        return [item.title, item.subtitle]
      }
      const series = {
        name: 'MAT-MR-2025-00005',
        title: 'Fundas para tablet',
        date: '2025-09-30',
      }
      const quiet = [
        'Fundas para tablet',
        'Solicitud de material · Borrador · 30 sep 2025',
      ]
      // Recientes and a search by the words of the row itself.
      expect(line(series)).toEqual(quiet)
      expect(line(series, 'funda')).toEqual(quiet)
      expect(line(series, 'fundas de tablet')).toEqual(quiet)
      // By its number, or by its number beside a word.
      const asked =
        'Solicitud de material · MAT-MR-2025-00005 · Borrador · 30 sep 2025'
      expect(line(series, '00005')[1]).toBe(asked)
      expect(line(series, 'mat-mr-2025-00005')[1]).toBe(asked)
      expect(line(series, 'funda 00005')[1]).toBe(asked)
      // A type that numbers its records sends the name as a number.
      expect(line({ ...series, name: 5042 }, '5042')[1]).toBe(
        'Solicitud de material · 5042 · Borrador · 30 sep 2025',
      )
      expect(line({ ...series, name: 5042 }, 'goma')).toEqual(quiet)
      // «de» is no part of a folio.
      expect(line(series, 'vidrio de goma')).toEqual(quiet)
      for (const name of [
        'l6g2au3ao9',
        '217c7ul31c',
        'a1b2c3d4e5',
        'cececacd8a6fdda93569e7a0',
      ])
        for (const title of ['', name])
          expect(line({ name, title }, name)).toEqual([
            'Solicitud de material',
            'Borrador',
          ])
    })

    it('an amount keeps its day, which tells two of a customer apart', () => {
      const item = documentItem(
        {
          doctype: 'Sales Invoice',
          name: 'ACC-SINV-2025-00001',
          title: 'Ana',
          status: 'Paid',
          amount: 10,
          currency: 'MXN',
          date: '2025-09-30',
        },
        boot(['Sales Invoice']),
      )
      expect(item.subtitle).toBe('Factura · Pagada · $10.00 · 30 sep 2025')
    })

    it('places only the readable lists', () => {
      const titles = documentosPlaces(boot(['Sales Invoice'])).map(
        (i) => i.title,
      )
      expect(titles).toContain('Documentos')
      expect(titles).toContain('Documentos › Facturas')
      expect(titles).toContain('Inventario › Entradas y traspasos')
      expect(titles).not.toContain('Documentos › Cotizaciones')
    })
  })

  describe('records another page owns and random names', () => {
    it('a ToDo or CRM Task opens in Pendientes, never on the floor', () => {
      expect(documentRoute('ToDo', 't68pjubv9e')).toEqual({
        path: '/pendientes/todo/t68pjubv9e',
      })
      expect(documentRoute('CRM Task', 'TASK 1')).toEqual({
        path: '/pendientes/crm-task/TASK%201',
      })
      expect(handoffRoute('ToDo', 't68pjubv9e')).toEqual({
        path: '/pendientes/todo/t68pjubv9e',
      })
      expect(handoffRoute('ToDo', 'nuevo')).toBeNull()
      expect(handoffRoute('Sales Invoice', 'ACC-SINV-1')).toBeNull()
    })

    it('a person, a customer or a project opens on the page that owns it', () => {
      const path = (doctype, name) => documentRoute(doctype, name).path
      expect(path('Employee', 'HR-EMP-00009')).toBe(
        '/equipo/persona/HR-EMP-00009',
      )
      expect(path('Customer', 'Ana López')).toBe(
        '/contactos/customer/Ana%20L%C3%B3pez',
      )
      expect(path('Supplier', 'Refacciones MX')).toBe(
        '/contactos/supplier/Refacciones%20MX',
      )
      expect(path('Project', 'PROJ-1')).toBe('/proyectos/PROJ-1')
      expect(path('Warranty Claim', 'WC-1')).toBe('/garantias/WC-1')
      expect(path('CRM Deal', 'CRM-DEAL-1')).toBe('/deals/CRM-DEAL-1')
      expect(path('Item', 'nuevo')).toBe('/productos/nuevo')
      expect(path('Employee', 'nuevo')).toBe('/documentos/tipo/Employee/nuevo')
    })

    it('a worker without the module that owns the page keeps the floor', () => {
      const boot = {
        modules: { documentos: { enabled: true }, equipo: { enabled: false } },
      }
      expect(handoffRoute('Employee', 'HR-EMP-1', boot)).toBeNull()
      expect(documentRoute('Employee', 'HR-EMP-1', { boot })).toEqual({
        path: '/documentos/tipo/Employee/HR-EMP-1',
      })
      boot.modules.equipo.enabled = true
      expect(documentRoute('Employee', 'HR-EMP-1', { boot }).path).toBe(
        '/equipo/persona/HR-EMP-1',
      )
    })

    it('the generic header leaves a random name out of the app bar', () => {
      const base = { doctype: 'Note', label: 'Nota', name: 'ab12cd34ef' }
      const random = genericProfile.header({
        ...base,
        header: { title: 'Llamar a Ana', random_name: true },
      })
      expect(random.number).toBe('')
      expect(random.title).toBe('Llamar a Ana')
      const numbered = genericProfile.header({
        ...base,
        name: 'NOTE-0001',
        header: { title: 'Llamar a Ana' },
      })
      expect(numbered.number).toBe('NOTE-0001')
    })
  })
})

// Actividad (Shell SPEC §6 DD7): ERPNext notes a status change with the bare
// English status («To Bill»); the worker reads it as a change in the list's
// words, never «Marco: To Bill». Other notes keep their text.
describe('documentosActividad', () => {
  async function sentences(events) {
    const el = document.createElement('div')
    const app = createApp({
      render: () => h(Actividad, { activity: { events }, noun: 'la orden' }),
    })
    app.mount(el)
    await nextTick()
    const out = [
      ...el.querySelectorAll('[data-testid="documentos-event"]'),
    ].map((li) => li.querySelector('span.text-base').textContent.trim())
    app.unmount()
    return out
  }

  describe('Actividad attribution', () => {
    it('names the person the assistant built the record for, with the assistant', async () => {
      const [bot, own] = await sentences([
        {
          kind: 'create',
          who: 'Ernesto Encargado',
          via: 'Contabot',
          at: '2026-10-18 12:00:00',
        },
        { kind: 'create', who: 'Marco', at: '2026-10-18 12:00:00' },
      ])
      expect(bot).toBe('Ernesto Encargado creó la orden · con Contabot')
      expect(own).toBe('Marco creó la orden')
    })
  })

  describe('Actividad contact rows', () => {
    it('reads an address, a phone and a toggled principal without quantities', async () => {
      const { sentences, lines } = await ledger([
        edit({
          rows: 3,
          tables: [
            { label: 'Correos', count: 2 },
            { label: 'Teléfonos', count: 1 },
          ],
          items: {
            added: [{ label: 'ana@x.mx', qty: null, amount: null }],
            removed: [{ label: 'vieja@x.mx', qty: null, amount: null }],
            changed: [
              {
                label: '55 1234 5678',
                changes: [
                  {
                    label: 'Es principal',
                    type: 'check',
                    from: 'No',
                    to: 'Sí',
                  },
                ],
              },
            ],
          },
        }),
      ])
      expect(sentences).toEqual(['Contabot cambió la factura'])
      expect(lines).toEqual([
        '+ ana@x.mx',
        '− vieja@x.mx',
        '55 1234 5678: Es principal No → Sí',
      ])
    })
  })

  describe('Actividad status notes', () => {
    it('says a status note in either language as a change', async () => {
      const [en, es, none] = await sentences([
        {
          kind: 'status',
          who: 'Marco',
          text: 'To Bill',
          at: '2026-10-18 12:00:00',
        },
        {
          kind: 'status',
          who: 'Ana',
          text: 'Por facturar',
          at: '2026-10-18 11:00:00',
        },
        { kind: 'status', who: 'Ana', text: '', at: '2026-10-18 10:00:00' },
      ])
      expect(en).toBe('Marco cambió el estado a Por facturar')
      expect(es).toBe('Ana cambió el estado a Por facturar')
      expect(none).toBe('Ana cambió el estado')
    })

    it('says a bare English status as «cambió el estado a» with the list word', async () => {
      const [line] = await sentences([
        {
          kind: 'info',
          who: 'Marco',
          text: 'To Bill',
          at: '2026-10-18 10:00:00',
        },
      ])
      expect(line).toBe('Marco cambió el estado a Por facturar')
      expect(line).not.toMatch(/To Bill/)
    })

    it('keeps a note that is not a status as it is', async () => {
      const [line] = await sentences([
        {
          kind: 'info',
          who: 'Marco',
          text: 'Pedí precios al proveedor',
          at: '2026-10-18 10:00:00',
        },
      ])
      expect(line).toBe('Marco: Pedí precios al proveedor')
    })

    it('names nobody as «Alguien» and an empty note as just the person', async () => {
      const [a, b] = await sentences([
        { kind: 'info', text: 'Completed', at: '2026-10-18 10:00:00' },
        { kind: 'workflow', who: 'Ana', at: '2026-10-18 09:00:00' },
      ])
      expect(a).toMatch(/^Alguien cambió el estado a /)
      expect(a).not.toMatch(/Completed/)
      expect(b).toBe('Ana')
    })
  })

  // ── The attribution ledger: what each person changed, not only that they changed it ──

  async function ledger(events, props = {}) {
    const el = document.createElement('div')
    const app = createApp({
      render: () =>
        h(Actividad, {
          activity: { events },
          noun: 'la factura',
          ...props,
        }),
    })
    app.mount(el)
    await nextTick()
    const sentences = [
      ...el.querySelectorAll('[data-testid="documentos-event"]'),
    ].map((li) => li.querySelector('span.text-base').textContent.trim())
    const lines = [
      ...el.querySelectorAll('[data-testid="documentos-diff-line"]'),
    ].map((li) => li.textContent.trim())
    app.unmount()
    return { sentences, lines }
  }

  const edit = (extra) => ({
    kind: 'edit',
    who: 'Contabot',
    at: '2026-10-18 12:00:00',
    ...extra,
  })

  describe('Actividad edit diff', () => {
    it('shows a money field as old → new in the record currency', async () => {
      const { sentences, lines } = await ledger([
        edit({
          changes: [{ label: 'Monto', type: 'money', from: 2000, to: 2500 }],
        }),
      ])
      expect(sentences[0]).toBe('Contabot cambió la factura')
      expect(lines).toEqual(['Monto: $2,000.00 → $2,500.00'])
    })

    it('keeps another currency in its code', async () => {
      const { lines } = await ledger(
        [
          edit({
            changes: [{ label: 'Monto', type: 'money', from: 12, to: 15 }],
          }),
        ],
        { currency: 'USD' },
      )
      expect(lines).toEqual(['Monto: USD 12.00 → USD 15.00'])
    })

    it('says an emptied field as «—» and a percentage with its sign', async () => {
      const { lines } = await ledger([
        edit({
          changes: [
            { label: 'Nota', type: 'text', from: 'Pagar el lunes', to: '' },
            { label: 'IVA', type: 'percent', from: 16, to: 8 },
          ],
        }),
      ])
      expect(lines).toEqual(['Nota: Pagar el lunes → —', 'IVA: 16% → 8%'])
    })

    it('names the items that came, went or changed', async () => {
      const { lines } = await ledger([
        edit({
          rows: 3,
          tables: [{ label: 'Artículos', count: 3 }],
          items: {
            added: [{ label: 'Funda iPhone', qty: 2, amount: 250 }],
            removed: [{ label: 'Mica templada', qty: 1, amount: null }],
            changed: [
              {
                label: 'Funda iPhone',
                changes: [
                  { label: 'Cantidad', type: 'number', from: 1, to: 2 },
                ],
              },
            ],
          },
        }),
      ])
      expect(lines).toEqual([
        '+ Funda iPhone · 2 · $250.00',
        '− Mica templada · 1',
        'Funda iPhone: Cantidad 1 → 2',
      ])
    })

    it('counts the rows it did not detail and the fields it trimmed', async () => {
      const { lines } = await ledger([
        edit({
          rows: 5,
          changes: [{ label: 'Monto', type: 'money', from: 1, to: 2 }],
          changes_more: 2,
          items: { added: [{ label: 'Funda iPhone', qty: 1, amount: 10 }] },
        }),
      ])
      expect(lines).toContain('y 2 campos más')
      expect(lines).toContain('y 4 cambios más en las filas')
    })

    it('keeps the older sentence when the server sends only labels and a row count', async () => {
      const { sentences, lines } = await ledger([
        edit({ fields: ['Monto'], more: 1, rows: 2 }),
      ])
      expect(sentences[0]).toBe('Contabot cambió monto y 1 más y los artículos')
      expect(lines).toEqual([])
    })

    it('names the table that moved when there are no item details', async () => {
      const { sentences, lines } = await ledger([
        edit({ rows: 1, tables: [{ label: 'Pagos', count: 1 }] }),
      ])
      expect(sentences[0]).toBe('Contabot cambió pagos')
      expect(lines).toEqual([])
    })

    it('shows no diff lines under a comment or a submit', async () => {
      const { lines } = await ledger([
        {
          kind: 'comment',
          who: 'Ana',
          text: 'Revisado',
          at: '2026-10-18 11:00:00',
        },
        { kind: 'submit', who: 'Marco', at: '2026-10-18 10:00:00' },
      ])
      expect(lines).toEqual([])
    })
  })

  // ── A person's record (Equipo): the steps the owner took, never a field or a login ──

  describe('Actividad on a person', () => {
    it('says the steps in one sentence, with no ledger under it', async () => {
      const { sentences, lines } = await ledger(
        [
          {
            kind: 'edit',
            who: 'Sistema',
            at: '2026-11-11 12:00:00',
            steps: ['le dio acceso', 'cambió su cargo a Vendedor'],
          },
          {
            kind: 'edit',
            who: 'Karla M.',
            at: '2026-11-11 11:00:00',
            steps: ['actualizó sus datos'],
          },
        ],
        { noun: 'la persona del equipo' },
      )
      expect(sentences).toEqual([
        'Sistema le dio acceso y cambió su cargo a Vendedor',
        'Karla M. actualizó sus datos',
      ])
      expect(lines).toEqual([])
      for (const text of sentences) expect(text).not.toMatch(/@|→|ID de/)
    })
  })

  describe('Actividad files', () => {
    it('says a file was attached or taken off, never «Name: file»', async () => {
      const { sentences } = await ledger([
        {
          kind: 'attachment',
          who: 'Marco Ponce',
          text: 'INE frente.jpeg ',
          at: '2026-11-11 12:00:00',
        },
        {
          kind: 'attachment',
          who: 'Marco Ponce',
          text: 'INE vieja.jpeg',
          removed: true,
          at: '2026-11-11 11:00:00',
        },
      ])
      expect(sentences).toEqual([
        'Marco Ponce adjuntó «INE frente.jpeg»',
        'Marco Ponce quitó el archivo «INE vieja.jpeg»',
      ])
    })
  })
})

// Shell SPEC §6, D3: the purchase and payment profiles, the chain, late deliveries.
describe('documentosCompras', () => {
  const iso = (days) => {
    const d = new Date()
    d.setDate(d.getDate() + days)
    return localToday(d)
  }

  const record = (header, doc = {}, extra = {}) => ({
    header,
    doc,
    submittable: true,
    actions: { submit: { allowed: true } },
    ...extra,
  })

  const items = (count, name = 'Pantalla Moto G15') => ({
    count,
    first: [{ name, qty: 2, uom: 'Nos' }],
  })

  describe('purchase profiles', () => {
    it('loads a curated profile for every purchase list', async () => {
      for (const doctype of [
        'Material Request',
        'Request for Quotation',
        'Supplier Quotation',
        'Purchase Order',
        'Purchase Receipt',
        'Purchase Invoice',
      ]) {
        const profile = await loadProfile({ doctype })
        expect(profile.nextStep, doctype).toBeTypeOf('function')
        expect(profile.chips.length, doctype).toBeGreaterThan(2)
        expect(profile.row, doctype).not.toBe(undefined)
      }
      const pagos = await loadProfile({
        doctype: 'Payment Entry',
        entry: {
          doctype: 'Payment Entry',
          slug: 'pagos',
          filters: [['payment_type', '=', 'Pay']],
        },
      })
      expect(pagos.editFields.slice(0, 3)).toEqual([
        'party',
        'paid_amount',
        'mode_of_payment',
      ])
    })

    it('names órdenes chips as the brief asks, with Atrasadas by the local day', () => {
      const labels = purchaseOrder.chips.map((c) => c.label)
      expect(labels).toEqual(
        expect.arrayContaining([
          'Por recibir',
          'Atrasadas',
          'Por facturar',
          'Todas',
        ]),
      )
      const late = purchaseOrder.chips.find((c) => c.value === 'atrasadas')
      expect(late.filters).toContainEqual(['schedule_date', '<', localToday()])
      const filters = listFilters(purchaseOrder, {
        chip: 'atrasadas',
        filters: {},
      })
      expect(filters).toContainEqual(['schedule_date', '<', localToday()])
    })

    it('names facturas de proveedor chips Por pagar · Vencidas · Pagadas', () => {
      const labels = purchaseInvoice.chips.map((c) => c.label)
      for (const l of ['Por pagar', 'Vencidas', 'Pagadas'])
        expect(labels).toContain(l)
      expect(purchaseInvoice.defaultChip).toBe('por-pagar')
    })

    it('offers proveedor, tienda, comprador and fechas in «Filtros»', () => {
      const kinds = purchaseOrder.filterFields.map((f) => [f.fieldname, f.kind])
      expect(kinds).toEqual([
        ['supplier', 'link'],
        ['set_warehouse', 'link'],
        ['owner', 'link'],
        ['fecha', 'period'],
      ])
      expect(purchaseOrder.fields).toContain('_items')
    })

    it('titles an order row with the supplier, items, and a late delivery in red', () => {
      const row = purchaseOrder.row({
        name: 'PUR-ORD-2026-00001',
        title: 'Refacciones del Pacífico',
        status: 'To Receive and Bill',
        docstatus: 1,
        amount: 1840,
        currency: 'MXN',
        due: iso(-3),
        date: iso(-10),
        items: items(3),
        fields: {},
      })
      expect(row.title).toBe('Refacciones del Pacífico')
      expect(row.subtitle).toBe('Atrasada 3 días · Pantalla Moto G15 y 2 más')
      expect(row.subtitleTone).toBe('danger')
      expect(row.meta).toMatch(/\$1,840\.00/)
      expect(row.title).not.toMatch(/PUR-ORD/)
    })

    it('says when an order arrives in words', () => {
      expect(arrivalLine(iso(0)).label).toBe('Llega hoy')
      expect(arrivalLine(iso(1)).label).toBe('Llega mañana')
      expect(arrivalLine(iso(-1))).toEqual({
        label: 'Atrasada 1 día',
        late: true,
      })
    })

    it('titles a requisición with what it asks for, never ERPNext’s English', () => {
      expect(requestTitle('Purchase Request for Samsung A55')).toBe(
        'Samsung A55',
      )
      const row = materialRequest.row({
        name: 'MAT-MR-2025-00003',
        title: 'Purchase Request for Samsung A55',
        status: 'Pending',
        docstatus: 1,
        due: iso(2),
        date: iso(-1),
        items: items(1, 'Samsung A55'),
        fields: {},
      })
      expect(row.title).toBe('Samsung A55')
      expect(row.subtitle).toMatch(/^Para /)
      expect(row.subtitle).not.toMatch(/Purchase|MAT-MR/)
      expect(itemsLine({ items: items(1) })).toBe('Pantalla Moto G15')
    })

    it('bills: what is owed, overdue in red, and Pagar as the next step', () => {
      const row = purchaseInvoice.row({
        name: 'ACC-PINV-2026-00001',
        title: 'Distribuidora Sinaloa',
        status: 'Overdue',
        docstatus: 1,
        amount: 900,
        outstanding: 400,
        currency: 'MXN',
        due: iso(-2),
        date: iso(-30),
        fields: {},
      })
      expect(row.subtitle).toMatch(/^Venció hace 2 días · debes \$400\.00/)
      expect(row.subtitleTone).toBe('danger')
      const step = purchaseInvoice.nextStep(
        record({ docstatus: 1, outstanding: 400 }),
      )
      expect(step).toMatchObject({ label: 'Pagar', make: 'payment' })
      expect(makeTarget('Purchase Invoice', 'payment')).toEqual({
        doctype: 'Payment Entry',
        hint: { payment_type: 'Pay' },
      })
    })
  })

  describe('next step by state (DD4)', () => {
    it('requisición → Pedir, and Cotizar beside it', () => {
      const r = record(
        { docstatus: 1, status: 'Pending' },
        { material_request_type: 'Purchase' },
      )
      expect(materialRequest.nextStep(r)).toMatchObject({
        label: 'Pedir',
        make: 'purchase_order',
      })
      expect(materialRequest.altSteps(r)).toEqual([
        expect.objectContaining({
          label: 'Cotizar',
          make: 'supplier_quotation',
        }),
      ])
      // A transfer between stores is not bought.
      const transfer = record(
        { docstatus: 1, status: 'Pending' },
        { material_request_type: 'Material Transfer' },
      )
      expect(materialRequest.nextStep(transfer)).toBe(null)
    })

    it('orden → Recibir, then Facturar', () => {
      expect(
        purchaseOrder.nextStep(
          record({ docstatus: 1, status: 'To Receive and Bill' }),
        ),
      ).toMatchObject({ label: 'Recibir', make: 'purchase_receipt' })
      expect(
        purchaseOrder.nextStep(record({ docstatus: 1, status: 'To Bill' })),
      ).toMatchObject({ label: 'Facturar', make: 'purchase_invoice' })
    })

    it('recepción → Facturar; cotización → Pedir; solicitud → Registrar cotización', () => {
      expect(
        purchaseReceipt.nextStep(record({ docstatus: 1, status: 'To Bill' })),
      ).toMatchObject({ label: 'Facturar', make: 'purchase_invoice' })
      expect(
        supplierQuotation.nextStep(
          record({ docstatus: 1, status: 'Submitted' }),
        ),
      ).toMatchObject({ label: 'Pedir', make: 'purchase_order' })
      expect(
        rfq.nextStep(record({ docstatus: 1, status: 'Submitted' })),
      ).toMatchObject({
        make: 'supplier_quotation',
      })
      expect(
        makeTarget('Request for Quotation', 'supplier_quotation').doctype,
      ).toBe('Supplier Quotation')
    })

    it('a draft confirms first, a pago has nothing after it', () => {
      for (const profile of [
        materialRequest,
        purchaseOrder,
        purchaseReceipt,
        pago,
      ])
        expect(profile.nextStep(record({ docstatus: 0 }))).toMatchObject({
          label: 'Confirmar',
          submit: true,
        })
      expect(pago.nextStep(record({ docstatus: 1 }))).toBe(null)
    })

    it('draws the order stepper from what was received and billed', () => {
      const stages = purchaseOrder.stages(
        record({ docstatus: 1, status: 'To Bill' }, { per_received: 100 }),
      )
      expect(stages.map((s) => s.label)).toEqual([
        'Borrador',
        'Por recibir',
        'Recibida',
        'Facturada',
      ])
      expect(stages.find((s) => s.current).label).toBe('Recibida')
    })
  })

  describe('routes', () => {
    it('opens a new orden or factura in the engine form, records in their pages', () => {
      expect(documentRoute('Purchase Order', 'nuevo')).toEqual({
        path: '/documentos/ordenes-compra/nuevo',
      })
      expect(documentRoute('Purchase Invoice', 'nuevo')).toEqual({
        path: '/documentos/facturas-proveedor/nuevo',
      })
      expect(documentRoute('Purchase Order', 'PUR-ORD-1')).toEqual({
        path: '/compras/orden/PUR-ORD-1',
      })
      expect(
        documentRoute('Payment Entry', 'ACC-PAY-1', {
          hint: { payment_type: 'Pay' },
        }),
      ).toEqual({ path: '/documentos/pagos/ACC-PAY-1' })
    })
  })

  describe('«Creado desde» chain', () => {
    const data = {
      stages: [
        {
          key: 'requisicion',
          label: 'Requisición',
          docs: [
            {
              doctype: 'Material Request',
              name: 'MAT-MR-1',
              status: 'Ordered',
              docstatus: 1,
              people: [{ verb: 'Pidió', name: 'Ana López' }],
            },
          ],
        },
        { key: 'cotizacion', label: 'Cotización', docs: [] },
        {
          key: 'orden',
          label: 'Orden',
          docs: [
            {
              doctype: 'Purchase Order',
              name: 'PUR-ORD-1',
              status: 'To Receive and Bill',
              docstatus: 1,
              here: true,
              people: [{ verb: 'Aprobó', name: 'Marco' }],
            },
          ],
        },
        { key: 'recepcion', label: 'Recepción', docs: [] },
        { key: 'factura', label: 'Factura', docs: [] },
        { key: 'pago', label: 'Pago', docs: [] },
      ],
    }

    it('lists each document in chain order with its Spanish kind', () => {
      expect(chainSteps(data).map((s) => [s.stage, s.label])).toEqual([
        ['requisicion', 'Requisición'],
        ['orden', 'Orden de compra'],
      ])
    })

    it('waits for the next step in grey, and none after a draft or a payment', () => {
      expect(pendingStep(data)).toMatchObject({
        key: 'recepcion',
        line: 'Todavía no llega',
      })
      const draft = structuredClone(data)
      draft.stages[2].docs[0].docstatus = 0
      expect(pendingStep(draft)).toBe(null)
      const billed = structuredClone(data)
      billed.stages[2].docs[0].status = 'To Bill'
      expect(pendingStep(billed).key).toBe('factura')
    })
  })

  describe('requisition titles from what it asks for (walk 2026-10-18)', () => {
    it('the record title reads the rows, not the cut ERPNext title', () => {
      const r = record(
        {
          title: 'Purchase Request for Pantalla A, Pantalla B, Pantalla i',
          docstatus: 1,
        },
        {},
        {
          items: {
            rows: [
              { item_name: 'Pantalla A' },
              { item_name: 'Pantalla B' },
              { item_code: 'X' },
            ],
          },
        },
      )
      expect(materialRequest.header(r).title).toBe('Pantalla A y 2 más')
      const one = record(
        { title: 'Purchase Request for Pantalla A', docstatus: 0 },
        {},
        { items: { rows: [] } },
      )
      expect(materialRequest.header(one).title).toBe('Pantalla A')
    })

    it('the chain shortens a joined requisition title', async () => {
      const { requestShort } = await import(
        '@/components/documentos/compras/words'
      )
      expect(
        requestShort('Purchase Request for Pantalla A, Pantalla B, Pantalla i'),
      ).toBe('Pantalla A y más')
      expect(requestShort('Purchase Request for Funda')).toBe('Funda')
    })

    it('a bare English status in the activity is a known status', async () => {
      const { statusEntry } = await import('@/utils/display')
      expect(statusEntry('To Receive and Bill')?.[0]).toBe(
        'Por recibir y facturar',
      )
      expect(statusEntry('Pedí precios al proveedor')).toBeNull()
    })
  })

  describe('a blank Pago (walk 2026-10-18: «Contraparte», no supplier search)', () => {
    it('is a payment to a supplier, in the worker words', () => {
      expect(pago.defaults).toEqual({
        payment_type: 'Pay',
        party_type: 'Supplier',
      })
      expect(pago.fieldLabels.party).toBe('Proveedor')
      expect(pago.moreFields).toEqual(['paid_from', 'paid_to', 'remarks'])
      for (const f of [...pago.editFields, ...pago.moreFields])
        expect(pago.fieldLabels[f], f).toBeTruthy()
    })
  })

  describe('an unpaid bill past its due date', () => {
    it('reads Vencida on the chip as on the red line', () => {
      const row = purchaseInvoice.row({
        name: 'ACC-PINV-2026-00048',
        title: 'Refacciones',
        status: 'Unpaid',
        docstatus: 1,
        amount: 1500,
        outstanding: 1500,
        due: iso(-3),
        date: iso(-10),
        fields: {},
      })
      expect(row.subtitleTone).toBe('danger')
      expect(row.status).toBe('Vencida')
      expect(row.tone).toBe('danger')
      const later = purchaseInvoice.row({
        name: 'B',
        title: 'B',
        status: 'Unpaid',
        docstatus: 1,
        amount: 1,
        outstanding: 1,
        due: iso(3),
        fields: {},
      })
      expect(later.status).not.toBe('Vencida')
    })
  })

  describe('feminine document nouns', () => {
    it('orden is la orden; pago is el pago', async () => {
      const { feminineNoun } = await import('@/utils/display')
      expect(
        [
          'Orden de compra',
          'factura',
          'Recepción',
          'Solicitud de cotización',
        ].every(feminineNoun),
      ).toBe(true)
      expect(['Pago', 'pedido', 'Ajuste'].some(feminineNoun)).toBe(false)
    })
  })

  describe('a chain step the worker cannot read', () => {
    it('is counted, never named, and stops the pending guess', () => {
      const data = {
        stages: [
          {
            key: 'orden',
            label: 'Orden de compra',
            docs: [
              {
                doctype: 'Purchase Order',
                name: 'PO-1',
                docstatus: 1,
                status: 'To Bill',
                here: true,
              },
            ],
            hidden: 0,
          },
          { key: 'recepcion', label: 'Recepción', docs: [], hidden: 0 },
          {
            key: 'factura',
            label: 'Factura de proveedor',
            docs: [],
            hidden: 1,
          },
        ],
      }
      const steps = chainSteps(data)
      expect(steps.at(-1)).toMatchObject({
        stage: 'factura',
        hidden: 1,
        title: '1 que no puedes ver',
      })
      expect(steps.at(-1).doctype).toBeUndefined()
      expect(pendingStep(data)).toBe(null)
    })
  })

  describe('chain titles from the server summary', () => {
    it("keeps «A, B y 3 más» when it is not ERPNext's own title", async () => {
      const { requestShort } = await import(
        '@/components/documentos/compras/words'
      )
      expect(requestShort('Pantalla 13C / POCO C65 y 18 más')).toBe(
        'Pantalla 13C / POCO C65 y 18 más',
      )
      expect(requestShort('Cable, USB-C y 3 más')).toBe('Cable, USB-C y 3 más')
    })
  })
})

// The generic floor reads a doctype from its meta: the row carries the fields
// Desk lists («Entrada · hoy 09:02»), the chips come from its status or its
// confirmation, the facets become «Filtros» and the summary's groups, and a
// document that is never confirmed never reads «Borrador».
describe('documentosFloor', () => {
  const NOW = new Date(2026, 10, 6, 12, 58)

  // Employee Checkin as `floor` describes it: titled by the employee's name, no
  // draft, the moment is «time», the row lists the log type, filtered by employee.
  const CHECKIN = {
    label: 'Registro de entrada',
    submittable: false,
    title: ['employee_name'],
    date: { fieldname: 'time', fieldtype: 'Datetime', label: 'Hora' },
    status: null,
    columns: [
      {
        fieldname: 'log_type',
        label: 'Tipo de registro',
        fieldtype: 'Select',
        options: null,
        // What the server sends: Frappe's literal translation of IN/OUT.
        choices: { IN: 'EN', OUT: 'FUERA' },
      },
    ],
    facets: [
      {
        fieldname: 'log_type',
        label: 'Tipo de registro',
        fieldtype: 'Select',
        options: null,
      },
      {
        fieldname: 'employee',
        label: 'Empleado',
        fieldtype: 'Link',
        options: 'Employee',
      },
    ],
  }

  const checkinRow = (over = {}) => ({
    name: 'EMP-CKIN-11-2026-000017',
    title: 'Jennifer Corona',
    status: null,
    docstatus: 0,
    amount: null,
    currency: null,
    date: '2026-11-06 09:02:11.000000',
    fields: {
      employee: 'HR-EMP-00003',
      employee_name: 'Jennifer Corona',
      log_type: 'IN',
      time: '2026-11-06 09:02:11.000000',
    },
    titles: {},
    ...over,
  })

  describe('a floor row', () => {
    it('names the record, lists what Desk lists and ends with the moment', () => {
      const profile = floorProfile(CHECKIN)
      const row = profile.row(checkinRow(), {
        doctype: 'Employee Checkin',
        now: NOW,
      })
      expect(row.title).toBe('Jennifer Corona')
      // The shell's word wins over the server's literal «EN».
      expect(row.subtitle).toBe('Entrada')
      expect(row.meta).toBe('hoy 09:02')
      expect(row.status).toBe('')
      expect(row.subtitle).not.toContain('Borrador')
      expect(row.subtitle).not.toContain('EMP-CKIN')
    })

    it('keeps the ID off the line when a cell says more, and shows it only alone', () => {
      const bare = floorProfile({ ...CHECKIN, columns: [], date: null })
      const row = bare.row(checkinRow({ date: null }), {
        doctype: 'Employee Checkin',
        now: NOW,
      })
      expect(row.subtitle).toBe('EMP-CKIN-11-2026-000017')
      expect(row.meta).toBe('')
    })

    it('a list of people reads as people', async () => {
      const own = await loadProfile({ doctype: 'Employee' })
      const profile = floorProfile(
        {
          title: ['employee_name'],
          status: [{ value: 'Active' }, { value: 'Left' }],
          columns: [],
          facets: [],
        },
        own,
      )
      expect(profile.chips.map((c) => c.label)).toEqual([
        'Todos',
        'Trabaja aquí',
        'Ya no trabaja aquí',
      ])
      const row = profile.row(
        { name: 'HR-EMP-1', title: 'Ana Ríos', status: 'Left', docstatus: 0 },
        { doctype: 'Employee' },
      )
      expect(row).toMatchObject({
        avatar: 'Ana Ríos',
        statusLabel: 'Ya no trabaja aquí',
        subtitle: 'Ya no trabaja aquí', // never the employee ID
      })
      expect(row.icon).toBeUndefined()
    })

    it('leads with the status and puts the amount at the end, the date on the line', () => {
      const profile = floorProfile({
        submittable: true,
        title: ['customer_name'],
        date: { fieldname: 'posting_date', fieldtype: 'Date', label: 'Fecha' },
        status: [
          { value: 'Open', label: 'Open' },
          { value: 'Closed', label: 'Closed' },
        ],
        columns: [
          {
            fieldname: 'territory',
            label: 'Territorio',
            fieldtype: 'Link',
            options: 'Territory',
          },
          { fieldname: 'qty', label: 'Cantidad', fieldtype: 'Float' },
          { fieldname: 'is_vip', label: 'VIP', fieldtype: 'Check' },
        ],
        facets: [],
      })
      const row = profile.row(
        {
          name: 'X-1',
          title: 'Ana López',
          status: 'Open',
          docstatus: 1,
          amount: 1500,
          currency: 'MXN',
          date: '2026-11-05',
          fields: { territory: 'MX-NORTE', qty: 1250.5, is_vip: 1 },
          titles: { territory: 'Norte' },
        },
        { doctype: 'Custom Thing', now: NOW },
      )
      expect(row.subtitle).toBe('Abierta · ayer · Norte · 1,250.5 · VIP')
      expect(row.subtitleLines).toBe(2)
      expect(row.meta).toBe('$1,500.00')
      expect(row.status).toBe('Open')
    })

    it('reads each kind of cell in the worker’s words and skips what says nothing', () => {
      const row = {
        fields: {
          shift: 'SHIFT-0001',
          kind: 'OUT',
          when: '2026-11-05 18:30:00',
          day: '2026-11-06',
          at: '08:15:00',
          price: 99.5,
          pct: 12.345,
          done: 0,
          note: 'Llamar   el lunes',
          ref: 'EMP-CKIN-11-2026-000017',
          empty: '',
        },
        titles: {},
        currency: 'MXN',
      }
      const cell = (col) => cellText(col, row, { now: NOW })
      // A link with no title the worker may read is no cell: never a stored key.
      expect(cell({ fieldname: 'shift', fieldtype: 'Link' })).toBe('')
      expect(
        cellText(
          { fieldname: 'shift', fieldtype: 'Link' },
          { ...row, titles: { shift: 'Turno matutino' } },
        ),
      ).toBe('Turno matutino')
      expect(
        cell({
          fieldname: 'kind',
          fieldtype: 'Select',
          choices: { OUT: 'FUERA' },
        }),
      ).toBe('Salida')
      expect(
        cell({
          fieldname: 'kind',
          fieldtype: 'Select',
          choices: { OUT: 'Fuera de turno' },
        }),
      ).toBe('Salida')
      expect(
        cellText(
          { fieldname: 'kind', fieldtype: 'Select', choices: { X: 'Equis' } },
          { fields: { kind: 'X' }, titles: {} },
        ),
      ).toBe('Equis')
      expect(cell({ fieldname: 'when', fieldtype: 'Datetime' })).toBe(
        'ayer 18:30',
      )
      expect(cell({ fieldname: 'day', fieldtype: 'Date' })).toBe('hoy')
      expect(cell({ fieldname: 'at', fieldtype: 'Time' })).toBe('08:15')
      expect(cell({ fieldname: 'price', fieldtype: 'Currency' })).toBe('$99.50')
      expect(cell({ fieldname: 'pct', fieldtype: 'Percent' })).toBe('12.35 %')
      expect(
        cell({ fieldname: 'done', fieldtype: 'Check', label: 'Hecho' }),
      ).toBe('')
      expect(cell({ fieldname: 'note', fieldtype: 'Small Text' })).toBe(
        'Llamar el lunes',
      )
      expect(cell({ fieldname: 'ref', fieldtype: 'Data' })).toBe('')
      expect(cell({ fieldname: 'empty', fieldtype: 'Data' })).toBe('')
      expect(cell({ fieldname: 'missing', fieldtype: 'Data' })).toBe('')
    })
  })

  describe('a document that is never confirmed', () => {
    it('is no draft, in the generic row and header either', () => {
      expect(docStatus({ docstatus: 0 })).toBe('Draft')
      expect(docStatus({ docstatus: 0 }, { submittable: false })).toBe('')
      expect(
        docStatus({ docstatus: 0, status: 'Open' }, { submittable: false }),
      ).toBe('Open')
      const row = genericProfile.row(
        { name: 'EMP-CKIN-1', title: 'Jennifer Corona', docstatus: 0 },
        { doctype: 'Employee Checkin', submittable: false },
      )
      expect(row.status).toBe('')
      expect(row.subtitle).not.toContain('Borrador')
      const header = genericProfile.header({
        doctype: 'Employee Checkin',
        name: 'EMP-CKIN-1',
        submittable: false,
        header: { title: 'Jennifer Corona', docstatus: 0 },
      })
      expect(header.status).toBe('')
      const draft = genericProfile.header({
        doctype: 'Sales Invoice',
        name: 'ACC-SINV-1',
        submittable: true,
        header: { title: 'Ana López', docstatus: 0 },
      })
      expect(draft.status).toBe('Draft')
    })
  })

  describe('the floor chips and filters', () => {
    it('chip by status when there is one, by confirmation when confirmed, else none', () => {
      const byStatus = floorChips({
        status: [
          { value: 'Open', label: 'Open' },
          { value: 'Closed', label: 'Closed' },
          { value: 'En revisión', label: 'En revisión' },
        ],
      })
      expect(byStatus.map((c) => c.label)).toEqual([
        'Todos',
        'Abierta',
        'Cerrada',
        'En revisión',
      ])
      expect(byStatus[3].value).toBe('en-revision')
      expect(byStatus[1].filters).toEqual([['status', '=', 'Open']])
      const confirmed = floorChips({ submittable: true })
      expect(confirmed.map((c) => c.label)).toEqual([
        'Todos',
        'Borradores',
        'Confirmados',
        'Cancelados',
      ])
      expect(floorChips({ submittable: false })).toEqual([])
    })

    it('turns the facets into «Filtros» and adds the date as periods', () => {
      const profile = floorProfile(CHECKIN)
      expect(profile.chips).toEqual([])
      expect(profile.filterFields.map((f) => f.fieldname)).toEqual([
        'log_type',
        'employee',
        'time',
      ])
      expect(profile.filterFields[2]).toMatchObject({
        kind: 'period',
        field: 'time',
        label: 'Hora',
      })
      expect(profile.sorts.map((s) => s.value)).toContain('employee_name asc')
    })

    it('drops the status facet when the status chips already count it', () => {
      const profile = floorProfile({
        submittable: false,
        status: [{ value: 'Open', label: 'Open' }],
        facets: [
          { fieldname: 'status', label: 'Estado', fieldtype: 'Select' },
          { fieldname: 'priority', label: 'Prioridad', fieldtype: 'Select' },
        ],
      })
      expect(profile.facets.map((f) => f.fieldname)).toEqual(['priority'])
    })

    it('fills a facet’s options from the counts and keeps the picked value', () => {
      const counts = {
        employee: {
          values: [
            { value: 'HR-EMP-00003', label: 'Jennifer Corona', count: 812 },
            { value: 'HR-EMP-00001', label: 'Teresa Rubí', count: 803 },
          ],
          more: false,
        },
      }
      const field = { fieldname: 'employee', fieldtype: 'Link', facet: true }
      expect(facetOptions(field, counts, '')).toEqual([
        { value: 'HR-EMP-00003', label: 'Jennifer Corona', count: 812 },
        { value: 'HR-EMP-00001', label: 'Teresa Rubí', count: 803 },
      ])
      expect(facetOptions(field, counts, 'HR-EMP-00009').at(-1)).toEqual({
        value: 'HR-EMP-00009',
        label: 'HR-EMP-00009',
      })
      expect(facetOptions(field, {}, '')).toEqual([])
    })

    it('groups the summary by facet with each value’s share of the largest', () => {
      const groups = facetGroups(
        CHECKIN.facets,
        {
          log_type: {
            values: [
              { value: 'IN', label: 'EN', count: 812 },
              { value: 'OUT', label: 'FUERA', count: 406 },
            ],
            more: false,
          },
        },
        { log_type: 'OUT' },
      )
      expect(groups).toHaveLength(1)
      expect(groups[0].values.map((v) => v.label)).toEqual([
        'Entrada',
        'Salida',
      ])
      expect(groups[0]).toMatchObject({
        fieldname: 'log_type',
        label: 'Tipo de registro',
        selected: 'OUT',
        more: false,
      })
      expect(groups[0].values.map((v) => v.share)).toEqual([1, 0.5])
    })
  })
})

// Documentos engine additions for the sales and purchase profiles (Shell D2):
// «Filtros» by period, link and child table; the print-format curation.
describe('documentosMotor', () => {
  const NOW = new Date(2026, 9, 18, 15, 30)

  describe('«Filtros» by period', () => {
    it('words presets as calendar days, never a date input', () => {
      expect(periodRange('hoy', NOW)).toEqual(['2026-10-18', '2026-10-18'])
      expect(periodRange('7-dias', NOW)).toEqual(['2026-10-12', '2026-10-18'])
      expect(periodRange('mes', NOW)).toEqual(['2026-10-01', '2026-10-31'])
      expect(periodRange('mes-pasado', NOW)).toEqual([
        '2026-09-01',
        '2026-09-30',
      ])
      expect(periodRange('anio', NOW)).toEqual(['2026-01-01', '2026-12-31'])
      expect(periodRange('nope', NOW)).toBeNull()
      expect(periodRange('mes-pasado', new Date(2026, 0, 5))).toEqual([
        '2025-12-01',
        '2025-12-31',
      ])
    })

    it('offers the presets in Spanish and filters the field with between', () => {
      const field = {
        fieldname: 'fecha',
        kind: 'period',
        field: 'posting_date',
      }
      expect(filterOptions(field)).toBe(PERIODS)
      expect(PERIODS.map((p) => p.label)).toContain('Este mes')
      expect(fieldFilters(field, 'fecha', 'mes', NOW)).toEqual([
        ['posting_date', 'between', ['2026-10-01', '2026-10-31']],
      ])
      expect(fieldFilters(field, 'fecha', 'nope', NOW)).toEqual([])
    })
  })

  describe('«Filtros» by link and child table', () => {
    it('keeps a link as equality and lets a field say its own filters', () => {
      const cliente = {
        fieldname: 'customer',
        kind: 'link',
        doctype: 'Customer',
      }
      expect(fieldFilters(cliente, 'customer', 'Ana López')).toEqual([
        ['customer', '=', 'Ana López'],
      ])
      const vendedor = {
        fieldname: 'vendedor',
        kind: 'link',
        doctype: 'Sales Person',
        filters: (v) => [['Sales Team', 'sales_person', '=', v]],
      }
      expect(fieldFilters(vendedor, 'vendedor', 'Karla')).toEqual([
        ['Sales Team', 'sales_person', '=', 'Karla'],
      ])
      expect(fieldFilters(vendedor, 'vendedor', '')).toEqual([])
      expect(fieldFilters(undefined, 'is_return', '1')).toEqual([
        ['is_return', '=', '1'],
      ])
    })

    it('builds the list filters from every kind at once', () => {
      const profile = {
        chips: [],
        filterFields: [
          { fieldname: 'fecha', kind: 'period', field: 'transaction_date' },
          {
            fieldname: 'vendedor',
            kind: 'link',
            doctype: 'Sales Person',
            filters: (v) => [['Sales Team', 'sales_person', '=', v]],
          },
        ],
      }
      const out = listFilters(
        profile,
        { filters: { fecha: 'hoy', vendedor: 'Karla', customer: 'Ana' } },
        NOW,
      )
      expect(out).toEqual([
        ['transaction_date', 'between', ['2026-10-18', '2026-10-18']],
        ['Sales Team', 'sales_person', '=', 'Karla'],
        ['customer', '=', 'Ana'],
      ])
    })
  })

  describe('print formats, curated per profile', () => {
    const server = [
      {
        name: 'Detailed Tax Invoice',
        label: 'Detailed Tax Invoice',
        default: false,
      },
      { name: 'Factura CFDI 4.0', label: 'Factura CFDI 4.0', default: false },
      { name: 'Punto de venta', label: 'Punto de venta', default: true },
      {
        name: 'Sales Auditing Voucher',
        label: 'Sales Auditing Voucher',
        default: false,
      },
      { name: 'Standard', label: 'Standard', default: false },
    ]

    it('passes the server list through without a curation', () => {
      expect(curateFormats(server, null)).toBe(server)
    })

    it('keeps the named ones, names them in Spanish and puts the default first', () => {
      const out = curateFormats(server, {
        only: ['Factura CFDI 4.0', 'Punto de venta'],
        labels: { 'Punto de venta': 'Ticket de caja' },
        hints: { 'Factura CFDI 4.0': 'Con sello del SAT' },
        first: 'Factura CFDI 4.0',
      })
      expect(out.map((f) => f.label)).toEqual([
        'Factura CFDI 4.0',
        'Ticket de caja',
      ])
      expect(out[0]).toMatchObject({ default: true, hint: 'Con sello del SAT' })
      expect(out.filter((f) => f.default)).toHaveLength(1)
    })

    it('hides internal formats and never ends without a default', () => {
      const out = curateFormats(server, {
        hide: [
          'Detailed Tax Invoice',
          'Sales Auditing Voucher',
          'Punto de venta',
        ],
      })
      expect(out.map((f) => f.name)).toEqual(['Factura CFDI 4.0', 'Standard'])
      expect(out[0].default).toBe(true)
      // `only` naming nothing that exists keeps the rest instead of an empty picker.
      expect(curateFormats(server, { only: ['Gone'] })).toHaveLength(5)
    })
  })
})

// Documentos D1.2: the tools sheet rules, draft editing helpers, the worked
// profiles' next steps and the /nuevo and master-detail routes.
describe('documentosTools', () => {
  const allowed = (keys) =>
    Object.fromEntries(keys.map((k) => [k, { allowed: true, reason: null }]))

  const ACTIONS = allowed([
    'edit',
    'submit',
    'cancel',
    'amend',
    'delete',
    'duplicate',
    'comment',
    'assign',
    'attach',
    'share',
    'print',
    'email',
  ])

  const record = (docstatus, extra = {}) => ({
    doctype: 'Sales Invoice',
    name: 'ACC-SINV-2026-00001',
    submittable: true,
    header: { docstatus, status: 'Unpaid', outstanding: 100, ...extra },
    actions: ACTIONS,
  })

  describe('tools sheet (DD5)', () => {
    const keys = (r, opts) => toolsFor(r, opts).map((t) => t.key)

    it('a draft offers delete, not cancel or amend', () => {
      const k = keys(record(0))
      expect(k).toContain('delete')
      expect(k).not.toContain('cancel')
      expect(k).not.toContain('amend')
    })
    it('a confirmed document offers cancel and never delete', () => {
      const k = keys(record(1))
      expect(k).toContain('cancel')
      expect(k).not.toContain('delete')
    })
    it('a cancelled document offers amend («Modificar»)', () => {
      const tools = toolsFor(record(2))
      expect(tools.find((t) => t.key === 'amend')?.label).toBe('Modificar')
    })
    it('«Abrir en escritorio» only at ≥1024, and «Avísame…» only when asked', () => {
      expect(keys(record(1))).not.toContain('desk')
      expect(keys(record(1), { wide: true })).toContain('desk')
      expect(keys(record(1))).not.toContain('avisame')
      expect(keys(record(1), { avisame: true })).toContain('avisame')
    })
    it('«Tomar foto» sits right after «Adjuntar» when the camera door is there', () => {
      expect(keys(record(1))).not.toContain('camera')
      const k = keys(record(1), { camera: true })
      expect(k.indexOf('camera')).toBe(k.indexOf('attach') + 1)
      const r = record(1)
      r.actions = {
        ...ACTIONS,
        attach: { allowed: false, reason: 'Sin permiso.' },
      }
      const cam = toolsFor(r, { camera: true }).find((t) => t.key === 'camera')
      expect(cam.allowed).toBe(false)
    })
    it('a refused tool stays with the reason the server gave', () => {
      const r = record(1)
      r.actions = {
        ...ACTIONS,
        cancel: { allowed: false, reason: 'Tu usuario no tiene este permiso.' },
      }
      const cancel = toolsFor(r).find((t) => t.key === 'cancel')
      expect(cancel.allowed).toBe(false)
      expect(cancel.reason).toBe('Tu usuario no tiene este permiso.')
    })
    it('other packages add their entries (D6) before Duplicar', () => {
      const k = keys(record(1), {
        extra: [{ key: 'ajustes', label: 'Ficha completa', allowed: true }],
      })
      expect(k.indexOf('ajustes')).toBeLessThan(k.indexOf('duplicate'))
    })
    it('a tool says what it does in its label, with no gloss under it', () => {
      const tools = toolsFor(record(0), {
        wide: true,
        avisame: true,
        camera: true,
      })
      expect(tools.length).toBeGreaterThan(10)
      for (const t of tools) expect(t.hint ?? '', t.key).toBe('')
    })
    it('every label is Spanish', () => {
      for (const t of toolsFor(record(2), { wide: true, avisame: true }))
        expect(t.label).not.toMatch(/\b(Assign|Print|Cancel|Delete|Share)\b/)
    })
    it('links: Desk only through deskUrl, the PDF in Spanish, the shell link under /crm', () => {
      expect(deskUrl('Sales Invoice', 'A/1')).toBe('/app/sales-invoice/A%2F1')
      expect(pdfUrl('Sales Invoice', 'X', 'Factura MX')).toContain(
        'format=Factura+MX',
      )
      expect(pdfUrl('Sales Invoice', 'X')).toContain('language=es-MX')
      expect(shellUrl('/documentos/facturas/X', 'https://a.b')).toBe(
        'https://a.b/crm/documentos/facturas/X',
      )
    })
    it('confirm copy says what happens, in Spanish', () => {
      const c = confirmCopy('cancel', {
        noun: 'la factura',
        title: 'Ana López',
      })
      expect(c.title).toBe('¿Cancelar la factura de Ana López?')
      expect(c.tone).toBe('danger')
      expect(confirmCopy('submit').confirm).toBe('Confirmar')
      // Each family names what it leaves standing (D3b: no sales words on purchases).
      const sale = confirmCopy('cancel', { doctype: 'Sales Invoice' }).message
      const buy = confirmCopy('cancel', {
        doctype: 'Supplier Quotation',
      }).message
      expect(sale).toContain('entregas, cobros')
      expect(buy).toContain('recepciones, pagos')
      expect(buy).not.toContain('cobros')
      expect(
        confirmCopy('cancel', { doctype: 'Stock Entry' }).message,
      ).toContain('Lo que se creó a partir de él')
    })
  })

  describe('draft editing', () => {
    it('depends_on: simple shapes evaluate, anything else shows the field', () => {
      expect(dependsOk('customer', { customer: 'A' })).toBe(true)
      expect(dependsOk('customer', {})).toBe(false)
      expect(
        dependsOk("eval:doc.quotation_to=='Customer'", {
          quotation_to: 'Lead',
        }),
      ).toBe(false)
      expect(dependsOk('eval:doc.is_return', { is_return: 1 })).toBe(true)
      expect(dependsOk('eval:!doc.is_return', { is_return: 1 })).toBe(false)
      expect(dependsOk('eval:in_list(["a"], doc.x)', {})).toBe(true)
    })
    it('missing required fields are named by label', () => {
      const fields = [
        { fieldname: 'customer', label: 'Cliente', reqd: 1 },
        { fieldname: 'remarks', label: 'Notas', reqd: 0 },
      ]
      expect(missingRequired(fields, {}, {})).toEqual(['Cliente'])
      expect(missingRequired(fields, { customer: 'C1' }, {})).toEqual([])
    })
    it('rows: kept rows by _idx, new rows by item_code; changes detected', () => {
      const before = [{ _idx: 1, item_code: 'A', qty: 1, item_name: 'Mica' }]
      const after = [
        { _idx: 1, item_code: 'A', qty: 3, item_name: 'Mica' },
        { item_code: 'B', qty: 1, _key: 'r9' },
      ]
      expect(rowsForSave(after)).toEqual([
        { _idx: 1, qty: 3 },
        { item_code: 'B', qty: 1 },
      ])
      expect(rowsChanged(before, before)).toBe(false)
      expect(rowsChanged(before, after)).toBe(true)
    })
    it('/nuevo reads its source and field prefills from the query', () => {
      expect(
        sourceFromQuery({
          origen: 'Quotation',
          desde: 'SAL-QTN-1',
          con: 'sales_order',
        }),
      ).toEqual({
        make: 'sales_order',
        doctype: 'Quotation',
        name: 'SAL-QTN-1',
      })
      expect(sourceFromQuery({ duplicar: 'X' }, 'Quotation')).toEqual({
        duplicate: 'X',
        doctype: 'Quotation',
      })
      expect(sourceFromQuery({})).toBeNull()
      expect(
        prefillFromQuery({ customer: 'C1', origen: 'x', evil: '1' }, [
          { fieldname: 'customer' },
        ]),
      ).toEqual({ customer: 'C1' })
    })
    it('a mapper lands on the right list: cobros from a sale, pagos from a purchase', () => {
      expect(makeTarget('Sales Invoice', 'payment')).toEqual({
        doctype: 'Payment Entry',
        hint: { payment_type: 'Receive' },
      })
      const pago = makeTarget('Purchase Invoice', 'payment')
      expect(
        documentRoute(pago.doctype, 'nuevo', { hint: pago.hint }).path,
      ).toBe('/documentos/pagos/nuevo')
      expect(makeTarget('Sales Invoice', 'return').doctype).toBe(
        'Sales Invoice',
      )
    })
  })

  describe('worked profiles: the next step by state (DD4)', () => {
    it('Facturas: the stepper Borrador · Por cobrar · Pagada', async () => {
      const p = await loadProfile({ doctype: 'Sales Invoice' })
      const at = (r) => {
        const st = p.stages(r)
        return (
          st && [
            st.findIndex((x) => x.current),
            st.filter((x) => x.done).length,
          ]
        )
      }
      expect(at(record(0))).toEqual([0, 0])
      expect(at(record(1))).toEqual([1, 1])
      expect(at(record(1, { outstanding: 0, status: 'Paid' }))).toEqual([-1, 3])
      expect(p.stages(record(1, { is_return: 1 }))).toBeNull()
      expect(p.stages(record(2))).toBeNull()
    })
    it('Facturas speak as the seller: «Por cobrar», not «Por pagar»', async () => {
      const p = await loadProfile({ doctype: 'Sales Invoice' })
      expect(p.header(record(1)).statusLabel).toBe('Por cobrar')
      expect(p.header(record(1, { status: 'Paid' })).statusLabel).toBe('Pagada')
    })
    it('Facturas: draft → Confirmar, owed → Registrar cobro, paid → none', async () => {
      const p = await loadProfile({ doctype: 'Sales Invoice' })
      expect(p.nextStep(record(0)).submit).toBe(true)
      expect(p.nextStep(record(1))).toMatchObject({
        label: 'Registrar cobro',
        make: 'payment',
      })
      expect(
        p.nextStep(record(1, { outstanding: 0, status: 'Paid' })),
      ).toBeNull()
      expect(p.nextStep(record(1, { is_return: 1 }))).toBeNull()
      expect(p.editFields).toContain('customer')
    })
    it('Cotizaciones: open → Crear pedido, ordered → none', async () => {
      const p = await loadProfile({ doctype: 'Quotation' })
      const q = (docstatus, status) => ({
        ...record(docstatus),
        doctype: 'Quotation',
        header: { docstatus, status },
      })
      expect(p.nextStep(q(1, 'Open'))).toMatchObject({
        label: 'Crear pedido',
        make: 'sales_order',
      })
      expect(p.nextStep(q(1, 'Ordered'))).toBeNull()
      expect(p.nextStep(q(0, 'Draft')).label).toBe('Confirmar')
    })
    it('the generic floor confirms a submittable draft and nothing else', async () => {
      const p = await loadProfile({ doctype: 'Journal Entry' })
      expect(p.nextStep(record(0)).label).toBe('Confirmar')
      expect(p.nextStep({ ...record(0), submittable: false })).toBeNull()
      expect(p.nextStep(record(1))).toBeNull()
    })
  })

  describe('curateFormats: the owner default wins (Shell D12)', () => {
    const PRINT = {
      only: [
        'Factura CFDI 4.0',
        'Sales Invoice Standard',
        'Ticket de enganche',
      ],
      hide: ['Sales Auditing Voucher'],
      labels: { 'Factura CFDI 4.0': 'Factura (CFDI 4.0)' },
      first: 'Factura CFDI 4.0',
    }
    const server = (owner) =>
      [
        'Factura CFDI 4.0',
        'Sales Auditing Voucher',
        'Sales Invoice Standard',
        'Ticket de enganche',
        'Point of Sale',
      ]
        .map((name) => ({
          name,
          label: name,
          default: name === owner,
          owner_default: name === owner,
        }))
        .concat([
          {
            name: 'Standard',
            label: 'Standard',
            default: !owner,
            owner_default: false,
          },
        ])

    it('puts the owner default first over PRINT.first', () => {
      const out = curateFormats(server('Ticket de enganche'), PRINT)
      expect(out[0].name).toBe('Ticket de enganche')
      expect(out.filter((f) => f.default).map((f) => f.name)).toEqual([
        'Ticket de enganche',
      ])
    })
    it('keeps the one the owner chose when the profile does not know it', () => {
      const out = curateFormats(server('Point of Sale'), PRINT)
      expect(out.map((f) => f.name)).toEqual(['Point of Sale', ...PRINT.only])
      expect(out.filter((f) => f.default).map((f) => f.name)).toEqual([
        'Point of Sale',
      ])
    })
    it('an internal voucher never leads, whoever chose it', () => {
      const out = curateFormats(server('Sales Auditing Voucher'), PRINT)
      expect(out[0]).toMatchObject({
        name: 'Factura CFDI 4.0',
        label: 'Factura (CFDI 4.0)',
      })
      expect(out.map((f) => f.name)).not.toContain('Sales Auditing Voucher')
    })
    it('keeps PRINT.first without an owner default', () => {
      const out = curateFormats(server(null), PRINT)
      expect(out[0].name).toBe('Factura CFDI 4.0')
      expect(out.filter((f) => f.default)).toHaveLength(1)
    })
  })
})

// Ventas profiles (Shell D2): rows in worker words, the next step by state
// (DD4), «Filtros», the «Creado desde» steps and «¿De dónde vino?».
describe('documentosVentas', () => {
  const items = {
    count: 3,
    first: [
      { name: 'Concha', qty: 2, uom: 'Nos' },
      { name: 'Bolillo', qty: 1, uom: 'Nos' },
    ],
  }

  const row = (over = {}) => ({
    name: 'SAL-ORD-2026-00012',
    title: 'Ana López',
    docstatus: 1,
    amount: 420,
    currency: 'MXN',
    date: '2026-10-14',
    items,
    fields: {},
    ...over,
  })

  const record = (header, extra = {}) => ({
    doctype: 'Sales Order',
    name: 'SAL-ORD-2026-00012',
    submittable: true,
    header: { docstatus: 1, title: 'Ana López', ...header },
    actions: { submit: { allowed: true } },
    ...extra,
  })

  describe('rows: the customer, what they carry, when, the amount', () => {
    it('says the items in one line', () => {
      expect(itemsLine2({ items })).toBe('Concha, 2 pzas y 2 más')
      expect(
        itemsLine2({ items: { count: 1, first: [{ name: 'Pan', qty: 1 }] } }),
      ).toBe('Pan')
      expect(itemsLine2({})).toBe('')
    })

    it('names the customer, never the ID, on every sales list', () => {
      for (const [profile, doctype] of [
        [quotation2, 'Quotation'],
        [salesOrder, 'Sales Order'],
        [deliveryNote, 'Delivery Note'],
        [salesInvoice2, 'Sales Invoice'],
        [posInvoice, 'POS Invoice'],
      ]) {
        const view = profile.row(row({ status: 'Draft', docstatus: 0 }), {
          doctype,
        })
        expect(view.title).toBe('Ana López')
        expect(view.subtitle).toContain('Concha, 2 pzas y 2 más')
        expect(view.meta).toBe('$420.00')
        expect(view.subtitle).not.toMatch(/SAL-|ACC-|\d{4}-\d{2}-\d{2}/)
      }
      const nameless = salesOrder.row(row({ title: '' }), {})
      expect(nameless.title).toBe('Pedido')
    })

    it('words a pedido as «él» and its late delivery in red', () => {
      const now = new Date(2026, 9, 18)
      const late = row({ status: 'To Deliver', due: '2026-10-15' })
      expect(deliveryLine(late, now)).toEqual({
        label: 'Entrega atrasada 3 días',
        late: true,
      })
      expect(
        deliveryLine(row({ status: 'To Deliver', due: '2026-10-18' }), now),
      ).toEqual({ label: 'Entrega hoy', late: false })
      expect(
        deliveryLine(row({ status: 'To Bill', due: '2026-10-15' }), now),
      ).toBe(null)
      const view = salesOrder.row(row({ status: 'Completed' }))
      expect(view.statusLabel).toBe('Completado')
      // the list chip is short (305/412); the record header keeps the whole state
      expect(
        salesOrder.row(row({ status: 'To Deliver and Bill' })).statusLabel,
      ).toBe('Por entregar')
      expect(
        salesOrder.header({
          doctype: 'Sales Order',
          header: { status: 'To Deliver and Bill', docstatus: 1 },
        }).statusLabel,
      ).toBe('Por entregar y facturar')
    })

    it('keeps tickets quiet when paid and cobros when registered', () => {
      expect(posInvoice.row(row({ status: 'Paid' })).tone).toBe('neutral')
      expect(posInvoice.row(row({ status: 'Consolidated' })).statusLabel).toBe(
        'En factura global',
      )
      const c = cobro.row(
        row({ status: 'Submitted', fields: { mode_of_payment: 'Efectivo' } }),
      )
      expect(c.subtitle).toMatch(/^Efectivo · /)
      expect(c.tone).toBe('neutral')
      expect(cobro.row(row({ status: 'Draft', docstatus: 0 })).tone).toBe(
        'warning',
      )
    })
  })

  describe('chips and «Filtros» per queue', () => {
    it('Pedidos: Todos · Por entregar · Por facturar · Atrasados', async () => {
      const profile = await loadProfile({
        doctype: 'Sales Order',
        entry: profileFor('Sales Order'),
      })
      expect(profile.chips.map((c) => c.label)).toEqual([
        'Todos',
        'Por entregar',
        'Por facturar',
        'Atrasados',
        'Borradores',
        'Completados',
      ])
      expect(profile.defaultChip).toBe('por-entregar')
      const late = profile.chips.find((c) => c.value === 'atrasados').filters
      expect(late[2][0]).toBe('delivery_date')
      expect(late[2][1]).toBe('<')
      expect(late[2][2]).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(profile.filterFields.map((f) => f.label)).toEqual([
        'Cliente',
        'Vendedor',
        'Fechas',
      ])
      const filters = listFilters(profile, {
        chip: '',
        filters: { customer: 'Ana López', vendedor: 'Karla' },
      })
      expect(filters).toEqual([
        ['customer', '=', 'Ana López'],
        ['Sales Team', 'sales_person', '=', 'Karla'],
      ])
    })

    it('every sales profile loads and asks for the items line', async () => {
      for (const doctype of [
        'Quotation',
        'Sales Order',
        'Delivery Note',
        'Sales Invoice',
        'POS Invoice',
      ]) {
        const profile = await loadProfile({
          doctype,
          entry: profileFor(doctype),
        })
        expect(profile.fields).toContain('_items')
        expect(profile.panels?.length).toBeGreaterThan(0)
      }
      const cobros = await loadProfile({
        doctype: 'Payment Entry',
        entry: profileFor('Payment Entry', { payment_type: 'Receive' }),
      })
      expect(cobros.slug).toBe('cobros')
      expect(cobros.defaults).toEqual({
        payment_type: 'Receive',
        party_type: 'Customer',
      })
      const pagos = await loadProfile({
        doctype: 'Payment Entry',
        entry: profileFor('Payment Entry', { payment_type: 'Pay' }),
      })
      // Pagos keeps its own defaults (Shell D3), never the cobros ones.
      expect(pagos.defaults).toEqual({
        payment_type: 'Pay',
        party_type: 'Supplier',
      })
      expect(posInvoice.creatable).toBe(false)
    })
  })

  describe('the next step by state (DD4)', () => {
    it('Pedido: Entregar (filled) and Facturar (tonal), then Facturar', () => {
      const both = record({ status: 'To Deliver and Bill' })
      expect(salesOrder.nextStep(both)).toMatchObject({
        label: 'Entregar',
        make: 'delivery_note',
      })
      expect(salesOrder.altSteps(both)).toEqual([
        expect.objectContaining({ label: 'Facturar', make: 'sales_invoice' }),
      ])
      const bill = record({ status: 'To Bill' })
      expect(salesOrder.nextStep(bill)).toMatchObject({ make: 'sales_invoice' })
      expect(salesOrder.altSteps(bill)).toEqual([])
      expect(salesOrder.nextStep(record({ status: 'Completed' }))).toBeNull()
      expect(salesOrder.nextStep(record({ docstatus: 0 }))).toMatchObject({
        submit: true,
      })
    })

    it('Entrega → Facturar; Cotización → Crear pedido; Factura → Registrar cobro', () => {
      expect(
        deliveryNote.nextStep(record({ status: 'To Bill' })),
      ).toMatchObject({
        label: 'Facturar',
        make: 'sales_invoice',
      })
      expect(
        deliveryNote.nextStep(record({ status: 'To Bill', is_return: 1 })),
      ).toBeNull()
      expect(quotation2.nextStep(record({ status: 'Open' }))).toMatchObject({
        label: 'Crear pedido',
        make: 'sales_order',
      })
      expect(
        salesInvoice2.nextStep(record({ status: 'Unpaid', outstanding: 420 })),
      ).toMatchObject({ label: 'Registrar cobro', make: 'payment' })
      expect(posInvoice.nextStep(record({ status: 'Paid' }))).toBeNull()
      expect(cobro.nextStep(record({ docstatus: 0 }))).toMatchObject({
        submit: true,
      })
    })
  })

  describe('the cobro form: the worker first, the accounts behind «Más datos»', () => {
    it('asks cliente, monto, forma de pago first and words the labels', () => {
      expect(cobro.editFields.slice(0, 3)).toEqual([
        'party',
        'paid_amount',
        'mode_of_payment',
      ])
      expect(cobro.moreFields).toContain('paid_to')
      expect(wantedFields(cobro)).toEqual([
        ...cobro.editFields,
        ...cobro.moreFields,
      ])
      const shape = relabel(
        {
          fields: [
            { fieldname: 'party', label: 'Contraparte' },
            { fieldname: 'naming_series', label: 'Serie' },
          ],
        },
        cobro.fieldLabels,
      )
      expect(shape.fields.map((f) => f.label)).toEqual(['Cliente', 'Serie'])
      expect(relabel({ fields: [] }, null)).toEqual({ fields: [] })
    })

    it('a pedido asks for its delivery date before saving (ERPNext requires it in code)', async () => {
      const pedido = (await import('@/documentos/profiles/sales_order.js'))
        .default
      const shape = relabel(
        {
          fields: [
            { fieldname: 'delivery_date', label: 'Delivery Date', reqd: 0 },
          ],
        },
        pedido.fieldLabels,
      )
      expect(shape.fields[0]).toMatchObject({
        label: 'Fecha de entrega',
        reqd: 1,
      })
    })

    it('starts a cotización with the item Producto sent', () => {
      expect(itemFromQuery({ articulo: 'CONCHA', cantidad: '3' })).toEqual({
        item_code: 'CONCHA',
        qty: 3,
      })
      expect(itemFromQuery({ articulo: 'CONCHA', cantidad: 'x' }).qty).toBe(1)
      expect(itemFromQuery({})).toBeNull()
    })
  })

  describe('print formats a customer can get', () => {
    const server = [
      'Detailed Tax Invoice',
      'Factura CFDI 4.0',
      'Point of Sale',
      'POSA Nota de Crédito',
      'print 80mm',
      'Sales Auditing Voucher',
      'Ticket 80mm factura de venta',
      'Sales Invoice Standard',
      'Standard',
    ].map((name) => ({ name, label: name, default: name === 'Standard' }))

    it('the Factura picker shows Spanish names, the one that always prints first', () => {
      const out = curateFormats(server, PRINT['Sales Invoice'])
      // the CFDI one prints only once stamped; the Print Designer tickets fail on the lab
      expect(out.map((f) => f.label)).toEqual([
        'Factura sencilla',
        'Factura (CFDI 4.0)',
      ])
      expect(out[0].default).toBe(true)
      // where Muelle's own is installed it leads
      const own = { name: 'Nota de venta moderna', label: 'x' }
      expect(
        curateFormats([...server, own], PRINT['Sales Invoice'])[0],
      ).toMatchObject({ label: 'Nota de venta', default: true })
      expect(out.some((f) => /Voucher|Detailed|80mm|80 mm/.test(f.label))).toBe(
        false,
      )
    })

    it('a site without «Sales Invoice Standard» offers «Standard» as the plain one, not only the CFDI', () => {
      const mirror = server.filter((f) => f.name !== 'Sales Invoice Standard')
      const out = curateFormats(mirror, PRINT['Sales Invoice'])
      expect(out.map((f) => [f.name, f.label])).toEqual([
        ['Standard', 'Factura sencilla'],
        ['Factura CFDI 4.0', 'Factura (CFDI 4.0)'],
      ])
      expect(out.filter((f) => f.default).map((f) => f.name)).toEqual([
        'Standard',
      ])
      // an unstamped invoice: the server already left the CFDI layouts out
      const unstamped = mirror.filter((f) => f.name !== 'Factura CFDI 4.0')
      expect(
        curateFormats(unstamped, PRINT['Sales Invoice']).map((f) => f.label),
      ).toEqual(['Factura sencilla'])
    })
  })

  describe('«Creado desde» and «¿De dónde vino?»', () => {
    const doc = (name, over = {}) => ({
      name,
      title: 'Ana López',
      docstatus: 1,
      amount: 420,
      currency: 'MXN',
      date: '2026-10-14',
      fields: {},
      ...over,
    })

    it('words each step and opens its one document or its list', () => {
      const done = stepView({
        key: 'pedido',
        doctype: 'Sales Order',
        label: 'Pedido',
        state: 'done',
        docs: [doc('SAL-ORD-1')],
      })
      expect(done.line).toMatch(/^Confirmado · 14 oct( 2026)? · \$420\.00$/)
      expect(done.to).toEqual({ path: '/documentos/pedidos/SAL-ORD-1' })
      const partial = stepView({
        key: 'entrega',
        doctype: 'Delivery Note',
        label: 'Entrega',
        state: 'done',
        partial: true,
        docs: [doc('DN-1'), doc('DN-2')],
      })
      expect(partial.state).toBe('partial')
      expect(partial.line).toBe('Entregado en parte · 2 documentos')
      expect(partial.to.path).toBe('/documentos/entregas')
      expect(JSON.parse(partial.to.query.de)).toEqual([
        ['Delivery Note', 'name', 'in', ['DN-1', 'DN-2']],
      ])
      const none = stepView({
        key: 'cobro',
        doctype: 'Payment Entry',
        label: 'Cobro',
        state: 'none',
        docs: [],
      })
      expect(none).toMatchObject({ line: 'Falta cobrar', to: null })
      const cobroDoc = stepView({
        key: 'cobro',
        doctype: 'Payment Entry',
        label: 'Cobro',
        state: 'draft',
        docs: [
          doc('ACC-PAY-1', {
            docstatus: 0,
            fields: { payment_type: 'Receive' },
          }),
        ],
      })
      expect(cobroDoc.to).toEqual({ path: '/documentos/cobros/ACC-PAY-1' })
      expect(cobroDoc.line).toMatch(/^En borrador/)
    })

    it('a sale paid at the invoice ends in «Cobrado», with no payment document', () => {
      const invoice = (over = {}) =>
        doc('ACC-SINV-1', { outstanding: 0, ...over })
      const paid = chainViews([
        {
          key: 'factura',
          doctype: 'Sales Invoice',
          label: 'Factura',
          state: 'done',
          current: true,
          docs: [invoice()],
        },
        {
          key: 'cobro',
          doctype: 'Payment Entry',
          label: 'Cobro',
          state: 'none',
          docs: [],
        },
      ])
      expect(paid.at(-1)).toMatchObject({
        line: 'Cobrado',
        state: 'done',
        to: null,
      })
      // Still owed, or not yet submitted: the chain keeps asking for the cobro.
      expect(
        chainViews([
          { key: 'factura', docs: [invoice({ outstanding: 725 })] },
          { key: 'cobro', state: 'none', docs: [] },
        ]).at(-1).line,
      ).toBe('Falta cobrar')
      expect(
        chainViews([
          { key: 'factura', docs: [invoice({ docstatus: 0 })] },
          { key: 'cobro', state: 'none', docs: [] },
        ]).at(-1).line,
      ).toBe('Falta cobrar')
      // A real payment keeps its own line and its link.
      const withPayment = chainViews([
        { key: 'factura', docs: [invoice()] },
        {
          key: 'cobro',
          doctype: 'Payment Entry',
          state: 'done',
          docs: [doc('ACC-PAY-1', { fields: { payment_type: 'Receive' } })],
        },
      ])
      expect(withPayment.at(-1).line).toMatch(/^Cobrado · /)
      expect(withPayment.at(-1).to.path).toBe('/documentos/cobros/ACC-PAY-1')
    })

    it('reads the channel, campaign and seller as icon rows', () => {
      const rows = attributionRows({
        canal: {
          kind: 'web',
          label: 'Tienda en línea',
          detail: 'Pedido en la web',
        },
        campana: {
          label: 'Buen Fin',
          source: 'facebook',
          medium: 'cpc',
          first_touch: '',
        },
        vendedor: {
          kind: 'equipo',
          people: [
            { name: 'Karla Ruiz', percent: 60 },
            { name: 'Juan Pérez', percent: 40 },
          ],
        },
      })
      expect(rows.map((r) => [r.label, r.value])).toEqual([
        ['Canal', 'Tienda en línea'],
        ['Campaña', 'Buen Fin'],
        ['Vendedor', 'Karla Ruiz (60 %), Juan Pérez (40 %)'],
      ])
      expect(rows[1].detail).toBe('facebook / cpc')
      expect(attributionRows(null)).toEqual([])
      const counter = attributionRows({
        canal: { kind: 'mostrador', label: 'Mostrador' },
        campana: null,
        vendedor: { kind: 'captura', people: [{ name: 'Ana', percent: null }] },
      })
      expect(counter.map((r) => r.label)).toEqual([
        'Canal',
        'Vendedor (quien la capturó)',
      ])
    })

    it('says who did each step with names, never emails', () => {
      expect(
        whoLine({
          created_by: 'Ana López',
          confirmed_by: 'Karla Ruiz',
          confirmed_at: '2026-10-14 12:30:00',
        }),
      ).toMatch(
        /^Capturó Ana López · confirmó Karla Ruiz 14 oct( 2026)? 12:30$/,
      )
      expect(
        whoLine({
          created_by: 'Ana López',
          confirmed_by: 'Ana López',
          confirmed_at: '2026-10-14 12:30:00',
        }),
      ).toMatch(/^Ana López capturó y confirmó/)
      expect(whoLine({ created_by: 'Ana López' })).toBe('Capturó Ana López')
    })
  })
})
