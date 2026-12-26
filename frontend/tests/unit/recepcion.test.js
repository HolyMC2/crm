import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import {
  dismissRegistration,
  filterLines,
  learnCodes,
  lineState,
  localLine,
  orderSeedLines,
  orderedLines,
  refusals,
  registerReceipt,
  registrations,
  retryRegistration,
  scanOutcome,
  startReceiving,
  takeRefusal,
  tally,
} from '@/composables/useRecepcion'
import { receiptRoute } from '@/composables/useCompras'
import CompraRecepcion from '@/pages/CompraRecepcion.vue'
import InventarioMovimientos from '@/pages/InventarioMovimientos.vue'
import {
  applyChips,
  chipValues,
  filtersOn,
  groupByDay,
  kardexArgs,
  kardexQuery,
  kardexState,
  rowAction,
  rowPeople,
  signedQty,
  voucherLink,
} from '@/components/inventario/kardex'

vi.mock('frappe-ui', async () => ({
  ...(await (
    await import('./helpers/frappeUi.js')
  ).frappeUi([
    'Button',
    'FormControl',
    'call',
    'createResource',
    'getConfig',
    'setConfig',
    'toast',
  ])),
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
}))

// Recepción in the shell: the receipt counted against its order without
// leaving Muelle. The rules (what is missing, the tally, what a scan answer
// means) and the page as the worker sees it: the tally, a scan, a tap on the
// stepper, an item on two order rows, and confirming back to the order.
describe('recepcion', () => {
  const line = (row, extra = {}) => ({
    row,
    item_code: `IT-${row}`,
    item_name: `Artículo ${row}`,
    qty: 0,
    uom: 'Nos',
    rate: 10,
    amount: 0,
    ordered_qty: 2,
    purchase_order: 'PO-7',
    ...extra,
  })

  describe('Recepción rules', () => {
    it('reads each line against what the order still owes', () => {
      expect(lineState(line('a', { qty: 1 })).key).toBe('missing')
      expect(lineState(line('a', { qty: 2 })).key).toBe('complete')
      expect(lineState(line('a', { qty: 3 })).key).toBe('over')
      // A second delivery: what earlier receipts brought is not owed again.
      expect(lineState(line('a', { qty: 1, already_received: 1 })).key).toBe(
        'complete',
      )
      expect(lineState(line('a', { ordered_qty: undefined })).key).toBe('extra')
    })

    it('tallies pieces counted against pieces owed', () => {
      const lines = [
        line('a', { qty: 2 }),
        line('b', { qty: 1, ordered_qty: 3 }),
        line('c', { qty: 1, ordered_qty: undefined }),
      ]
      expect(tally(lines)).toMatchObject({
        counted: 4,
        toward: 3,
        expected: 5,
        missing: 2,
        over: 0,
        complete: false,
      })
      expect(tally([line('a', { qty: 2 })]).complete).toBe(true)
    })

    it('puts what is left to count first, and the field filters by name or code', () => {
      const rows = orderedLines([
        line('a', { qty: 2 }),
        line('b', { qty: 0, item_name: 'Pantalla Xiaomi 14T' }),
      ])
      expect(rows.map((r) => r.line.row)).toEqual(['b', 'a'])
      expect(
        filterLines(rows, 'xiaomi pantalla').map((r) => r.line.row),
      ).toEqual(['b'])
      expect(filterLines(rows, 'IT-a').map((r) => r.line.row)).toEqual(['a'])
    })

    it('says what a scan answer means', () => {
      expect(scanOutcome({ unknown_code: '123' }, '123').kind).toBe('unknown')
      expect(scanOutcome({ ambiguous: 'X', rows: ['a', 'b'] }, 'X')).toEqual({
        kind: 'ambiguous',
        rows: ['a', 'b'],
        code: 'X',
      })
      expect(scanOutcome({ lines: [], not_ordered: 'Funda' }).kind).toBe(
        'refused',
      )
      expect(scanOutcome({ lines: [], unit_mismatch: 'X' }).escaner).toBe(true)
      expect(scanOutcome({ lines: [], touched_row: 'a' })).toMatchObject({
        kind: 'applied',
        row: 'a',
      })
    })

    it('counts a plain code on the device only when one order line owns it in its own unit', () => {
      const lines = [
        line('a', { item_code: 'IT-a' }),
        line('b', { item_code: 'IT-b' }),
        line('c', { item_code: 'IT-c' }),
        line('d', { item_code: 'IT-d' }),
        line('e', { item_code: 'IT-e', ordered_qty: undefined }),
      ]
      const codes = learnCodes(new Map(), [
        {
          item_code: 'IT-a',
          barcodes: [
            { barcode: '750A', uom: 'Nos' },
            { barcode: '750', uom: null },
            { barcode: 'CAJA-A', uom: 'Caja' },
          ],
          has_batch_no: 0,
          has_serial_no: 0,
        },
        { item_code: 'IT-b', barcodes: [], has_batch_no: 1 },
        { item_code: 'IT-c', barcodes: [], has_serial_no: 1 },
        { item_code: 'IT-d', barcodes: [{ barcode: 'IT-a', uom: null }] },
        { item_code: 'IT-e', barcodes: [{ barcode: 'EXTRA' }] },
      ])
      const row = (code, list = lines) => localLine(list, code, codes)?.row
      expect(row('750A')).toBe('a')
      expect(row('750')).toBe('a')
      // Another unit, a lote, a serie, a code on two lines, a line not on
      // the order, a code nobody knows: the server answers those.
      expect(row('CAJA-A')).toBeUndefined()
      expect(row('IT-b')).toBeUndefined()
      expect(row('IT-c')).toBeUndefined()
      expect(row('IT-a')).toBeUndefined()
      expect(row('EXTRA')).toBeUndefined()
      expect(row('ZZZ')).toBeUndefined()
      expect(row('750A', [...lines, line('f', { item_code: 'IT-a' })])).toBe(
        undefined,
      )
      expect(row('IT-d')).toBe('d')
      // No codes from the server (an older one): nothing counts on the device.
      expect(localLine(lines, '750A', new Map())).toBeNull()
    })

    it('seeds the receipt from the order rows still to receive, keyed by their order row', () => {
      expect(
        orderSeedLines(
          [
            {
              name: 'poi-1',
              item_code: 'IT-a',
              item_name: 'Pantalla',
              qty: 3,
              received_qty: 1,
              remaining_qty: 2,
              in_receipt_qty: 1,
              uom: 'Nos',
            },
            { name: 'poi-2', qty: 1, received_qty: 1, remaining_qty: 0 },
          ],
          'PO-7',
        ),
      ).toEqual([
        expect.objectContaining({
          row: 'seed:poi-1',
          source_row: 'poi-1',
          purchase_order: 'PO-7',
          qty: 1,
          ordered_qty: 3,
          already_received: 1,
        }),
      ])
    })

    it('opens the receipt as a shell route that knows its order and queue', () => {
      expect(receiptRoute('PR-1', 'PO-7', '/compras?foco=PO-7')).toEqual({
        name: 'CompraRecepcion',
        params: { name: 'PR-1' },
        query: { orden: 'PO-7', list: '/compras?foco=PO-7' },
      })
      expect(receiptRoute('PR-1', 'PO-7', '//evil').query).toEqual({
        orden: 'PO-7',
      })
    })
  })

  const flush = async () => {
    for (let i = 0; i < 8; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  let receipt, calls, answers, app, root, router

  const payload = () => JSON.parse(JSON.stringify(receipt))

  beforeEach(() => {
    receipt = {
      kind: 'PR',
      doctype: 'Purchase Receipt',
      name: 'PR-1',
      party: 'SUP-1',
      party_label: 'Tecnomaxx',
      docstatus: 0,
      currency: 'MXN',
      total_qty: 0,
      grand_total: 255,
      pdf_url: '/printview?x',
      line_count: 2,
      lines: [
        line('a', { item_name: 'Pantalla Xiaomi 14T', qty: 0 }),
        line('b', { item_name: 'Funda rosa', qty: 1, ordered_qty: 1 }),
      ],
    }
    calls = []
    answers = {
      doc_detail: () => payload(),
      set_line_qty: (args) => {
        const target = receipt.lines.find((l) => l.row === args.row)
        target.qty = args.qty
        return payload()
      },
      scan_add_line: (args) => {
        if (args.code === 'DUP' && !args.row)
          return { ...payload(), ambiguous: 'DUP', rows: ['a', 'b'] }
        if (args.code === '750' || args.code === 'DUP') {
          const target = receipt.lines.find((l) => l.row === (args.row || 'a'))
          target.qty += 1
          return { ...payload(), touched_row: target.row }
        }
        return { unknown_code: args.code }
      },
      submit_doc: () => ({ ...payload(), docstatus: 1 }),
    }
    window.__ = (text, values) =>
      String(text).replace(/{(\d+)}/g, (match, i) => values?.[i] ?? match)
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url, init) => {
        const method = String(url).split('.').pop()
        const args = init?.body ? JSON.parse(init.body) : {}
        calls.push([method, args])
        const answer = await answers[method]?.(args)
        if (answer?.httpStatus)
          return {
            ok: false,
            status: answer.httpStatus,
            json: async () => ({
              exc_type: 'ValidationError',
              _server_messages: JSON.stringify(
                answer.said ? [JSON.stringify({ message: answer.said })] : [],
              ),
            }),
          }
        return {
          ok: true,
          status: 200,
          json: async () => ({ message: answer ?? null }),
        }
      }),
    )
    Element.prototype.scrollIntoView = () => {}
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
    document.body.innerHTML = ''
    vi.unstubAllGlobals()
    for (const name of [...registrations.keys()]) dismissRegistration(name)
    refusals.clear()
  })

  async function mountAt(path, { from = '' } = {}) {
    router = createRouter({
      history: createMemoryHistory('/crm'),
      routes: [
        {
          path: '/compras/recepcion/:name',
          name: 'CompraRecepcion',
          component: CompraRecepcion,
          props: true,
        },
        {
          path: '/compras/orden/:name',
          name: 'CompraOrden',
          component: { render: () => null },
        },
        {
          path: '/compras',
          name: 'Compras',
          component: { render: () => null },
        },
      ],
    })
    if (from) {
      router.push(from)
      await router.isReady()
    }
    router.push(path)
    await router.isReady()
    root = document.createElement('div')
    document.body.appendChild(root)
    app = createApp({ template: '<RouterView />' })
    app.use(router)
    app.config.globalProperties.__ = window.__
    app.mount(root)
    await flush()
  }

  const text = (selector) =>
    document.querySelector(selector)?.textContent.replace(/\s+/g, ' ').trim()

  const lineNames = () =>
    [...document.querySelectorAll('[data-recepcion-linea]')].map((li) =>
      li.querySelector('p').textContent.trim(),
    )

  const field = () => document.querySelector('[data-recepcion-campo]')

  const qtyOf = (row) =>
    document.querySelector(`[data-row="${row}"] input`)?.value

  // The server answers when the test says so.
  function later() {
    let resolve
    const promise = new Promise((done) => (resolve = done))
    return { promise, resolve }
  }

  const coded = (extra = {}) => ({
    barcodes: [
      { barcode: '750A', uom: 'Nos' },
      { barcode: 'CAJA-A', uom: 'Caja' },
    ],
    has_batch_no: 0,
    has_serial_no: 0,
    ...extra,
  })

  async function typeAndEnter(value) {
    field().value = value
    field().dispatchEvent(new Event('input'))
    await nextTick()
    field().form.dispatchEvent(new Event('submit', { cancelable: true }))
    await flush()
  }

  describe('Recepción page', () => {
    it('names the supplier and counts against the order, what is missing first', async () => {
      await mountAt('/compras/recepcion/PR-1?orden=PO-7')
      expect(text('[data-appbar-title]')).toBe('Tecnomaxx')
      expect(text('[data-recepcion-tally]')).toContain('1 of 3')
      expect(text('[data-recepcion-tally]')).toContain('2 still to count')
      expect(lineNames()).toEqual(['Pantalla Xiaomi 14T', 'Funda rosa'])
      expect(document.activeElement).toBe(field())
    })

    it('a scan counts one on the line it names and says so', async () => {
      await mountAt('/compras/recepcion/PR-1?orden=PO-7')
      await typeAndEnter('750')
      const scan = calls.find(([m]) => m === 'scan_add_line')[1]
      expect(scan).toMatchObject({
        kind: 'PR',
        name: 'PR-1',
        code: '750',
        qty: 1,
      })
      expect(scan.uuid).toBeTruthy()
      expect(text('[data-recepcion-aviso]')).toBe('Pantalla Xiaomi 14T: 1 of 2')
      expect(field().value).toBe('')
    })

    it('a typed name that is no code counts on the one line it names', async () => {
      await mountAt('/compras/recepcion/PR-1?orden=PO-7')
      await typeAndEnter('xiaomi')
      expect(calls.find(([m]) => m === 'set_line_qty')[1]).toMatchObject({
        row: 'a',
        qty: 1,
      })
    })

    it('the stepper answers at once and sends the exact quantity', async () => {
      await mountAt('/compras/recepcion/PR-1?orden=PO-7')
      const plus = document.querySelector(
        '[data-row="a"] button[aria-label="One more"]',
      )
      plus.click()
      plus.click()
      await nextTick()
      expect(text('[data-recepcion-tally]')).toContain('3 of 3')
      await flush()
      expect(
        calls.filter(([m]) => m === 'set_line_qty').map(([, a]) => a.qty),
      ).toEqual([1, 2])
      expect(text('[data-recepcion-tally]')).toContain(
        'Everything on the order arrived',
      )
    })

    it('an item on two order rows asks which one, then counts it there', async () => {
      await mountAt('/compras/recepcion/PR-1?orden=PO-7')
      await typeAndEnter('DUP')
      await vi.waitFor(() =>
        expect(document.body.textContent).toContain('Which line is it for?'),
      )
      const first = calls.find(([m]) => m === 'scan_add_line')[1]
      const pick = [
        ...document.querySelectorAll('[data-ui-sheet] button'),
      ].find((b) => b.textContent.includes('Funda rosa'))
      pick.click()
      await flush()
      const again = calls.filter(([m]) => m === 'scan_add_line')[1][1]
      expect(again).toMatchObject({ code: 'DUP', row: 'b', uuid: first.uuid })
    })

    it('confirming closes at the tap: the order shows the receipt registering until it posts', async () => {
      const posting = later()
      answers.submit_doc = async () => {
        await posting.promise
        return { ...payload(), docstatus: 1 }
      }
      await mountAt(
        '/compras/recepcion/PR-1?orden=PO-7&list=%2Fcompras%3Ffoco%3DPO-7',
      )
      document.querySelector('[data-recepcion-confirmar]').click()
      await vi.waitFor(() =>
        expect(
          document.querySelector('[data-recepcion-confirmar-final]'),
        ).not.toBeNull(),
      )
      expect(document.body.textContent).toContain(
        '2 pieces are still missing; they stay pending on the order for another delivery.',
      )
      document.querySelector('[data-recepcion-confirmar-final]').click()
      await flush()
      expect(router.currentRoute.value.name).toBe('CompraOrden')
      expect(router.currentRoute.value.params.name).toBe('PO-7')
      expect(router.currentRoute.value.query).toEqual({
        list: '/compras?foco=PO-7',
      })
      expect(calls.find(([m]) => m === 'submit_doc')[1]).toMatchObject({
        kind: 'PR',
        name: 'PR-1',
      })
      expect(registrations.get('PR-1')).toMatchObject({
        order: 'PO-7',
        state: 'registering',
      })
      posting.resolve()
      await flush()
      expect(registrations.get('PR-1').state).toBe('done')
    })

    it('a confirmation whose answer was lost reads the receipt before anything else, so it never posts twice', async () => {
      answers.submit_doc = () => ({ httpStatus: 502 })
      answers.doc_detail = () => ({
        ...payload(),
        docstatus: calls.some(([m]) => m === 'submit_doc') ? 1 : 0,
      })
      await mountAt('/compras/recepcion/PR-1?orden=PO-7')
      document.querySelector('[data-recepcion-confirmar]').click()
      await vi.waitFor(() =>
        expect(
          document.querySelector('[data-recepcion-confirmar-final]'),
        ).not.toBeNull(),
      )
      document.querySelector('[data-recepcion-confirmar-final]').click()
      await flush()
      expect(registrations.get('PR-1').state).toBe('done')
      expect(calls.filter(([m]) => m === 'submit_doc')).toHaveLength(1)
      const order = calls.map(([m]) => m)
      expect(order.lastIndexOf('doc_detail')).toBeGreaterThan(
        order.indexOf('submit_doc'),
      )
    })

    it('a refused confirmation says why on the order; «Try again» reads the receipt first', async () => {
      answers.submit_doc = () => ({
        httpStatus: 417,
        said: 'La orden PO-7 ya no admite recepciones.',
      })
      await mountAt('/compras/recepcion/PR-1?orden=PO-7')
      document.querySelector('[data-recepcion-confirmar]').click()
      await vi.waitFor(() =>
        expect(
          document.querySelector('[data-recepcion-confirmar-final]'),
        ).not.toBeNull(),
      )
      document.querySelector('[data-recepcion-confirmar-final]').click()
      await flush()
      expect(registrations.get('PR-1')).toMatchObject({
        state: 'failed',
        message: 'La orden PO-7 ya no admite recepciones.',
      })
      // Someone confirmed it meanwhile: the retry finds it posted and sends nothing.
      receipt.docstatus = 1
      retryRegistration('PR-1')
      await flush()
      expect(registrations.get('PR-1').state).toBe('done')
      expect(calls.filter(([m]) => m === 'submit_doc')).toHaveLength(1)
    })

    it('back on a refused receipt, the reason shows and it confirms again', async () => {
      answers.submit_doc = () => ({
        httpStatus: 417,
        said: 'La orden PO-7 ya no admite recepciones.',
      })
      await mountAt('/compras/recepcion/PR-1?orden=PO-7')
      document.querySelector('[data-recepcion-confirmar]').click()
      await vi.waitFor(() =>
        expect(
          document.querySelector('[data-recepcion-confirmar-final]'),
        ).not.toBeNull(),
      )
      document.querySelector('[data-recepcion-confirmar-final]').click()
      await flush()
      await router.push('/compras/recepcion/PR-1?orden=PO-7')
      await flush()
      expect(text('[data-recepcion-aviso]')).toBe(
        'The receipt was not confirmed. La orden PO-7 ya no admite recepciones.',
      )
      expect(
        document.querySelector('[data-recepcion-confirmar]'),
      ).not.toBeNull()
    })

    it('a plain code counts on its line at the scan; scan_add_line answers behind it', async () => {
      Object.assign(receipt.lines[0], coded())
      const held = later()
      const plain = answers.scan_add_line
      answers.scan_add_line = async (args) => {
        await held.promise
        return plain({ ...args, code: '750' })
      }
      await mountAt('/compras/recepcion/PR-1?orden=PO-7')
      await typeAndEnter('750A')
      expect(qtyOf('a')).toBe('1')
      expect(text('[data-recepcion-aviso]')).toBe('Pantalla Xiaomi 14T: 1 of 2')
      expect(text('[data-recepcion-tally]')).toContain('2 of 3')
      const scan = calls.find(([m]) => m === 'scan_add_line')[1]
      expect(scan).toMatchObject({ name: 'PR-1', code: '750A', qty: 1 })
      expect(scan.row).toBeUndefined()
      held.resolve()
      await flush()
      expect(qtyOf('a')).toBe('1')
    })

    it('a code of another unit, a lote or a serie waits for the server', async () => {
      Object.assign(receipt.lines[0], coded())
      Object.assign(receipt.lines[1], coded({ barcodes: [], has_batch_no: 1 }))
      const held = later()
      answers.scan_add_line = async () => {
        await held.promise
        return {
          ...payload(),
          unit_mismatch: 'CAJA-A',
          code_uom: 'Caja',
          row_uom: 'Nos',
        }
      }
      await mountAt('/compras/recepcion/PR-1?orden=PO-7')
      await typeAndEnter('CAJA-A')
      expect(qtyOf('a')).toBe('0')
      expect(text('[data-recepcion-aviso]')).toBe('Looking up «CAJA-A»…')
      await typeAndEnter('IT-b')
      expect(qtyOf('b')).toBe('1')
      expect(text('[data-recepcion-aviso]')).toBe('Looking up «IT-b»…')
      held.resolve()
      await flush()
      expect(text('[data-recepcion-aviso]')).toContain(
        'That label counts in Caja',
      )
    })

    it('the server counting nothing takes the piece back with its words', async () => {
      Object.assign(receipt.lines[0], coded())
      const held = later()
      answers.scan_add_line = async () => {
        await held.promise
        return { ...payload(), not_ordered: 'Pantalla Xiaomi 14T' }
      }
      await mountAt('/compras/recepcion/PR-1?orden=PO-7')
      await typeAndEnter('750A')
      expect(qtyOf('a')).toBe('1')
      held.resolve()
      await flush()
      expect(qtyOf('a')).toBe('0')
      expect(text('[data-recepcion-aviso]')).toBe(
        'Pantalla Xiaomi 14T is not on this order. Nothing was added.',
      )
    })

    async function confirmNow() {
      document.querySelector('[data-recepcion-confirmar]').click()
      await vi.waitFor(() =>
        expect(
          document.querySelector('[data-recepcion-confirmar-final]'),
        ).not.toBeNull(),
      )
      document.querySelector('[data-recepcion-confirmar-final]').click()
      await flush()
    }

    it('a count that fails after «Confirmar recepción» stops it: nothing posts and the order gets the reason', async () => {
      const held = later()
      answers.set_line_qty = async () => {
        await held.promise
        return { httpStatus: 417, said: 'La recepción cambió en otro lado.' }
      }
      await mountAt('/compras/recepcion/PR-1?orden=PO-7')
      document
        .querySelector('[data-row="a"] button[aria-label="One more"]')
        .click()
      await nextTick()
      await confirmNow()
      expect(registrations.get('PR-1').state).toBe('registering')
      held.resolve()
      await flush()
      expect(calls.some(([m]) => m === 'submit_doc')).toBe(false)
      expect(registrations.get('PR-1')).toMatchObject({
        state: 'failed',
        message: 'La recepción cambió en otro lado.',
        recount: true,
      })
      // «Try again» never posts it over the server's numbers: the receipt does.
      retryRegistration('PR-1')
      await flush()
      expect(calls.some(([m]) => m === 'submit_doc')).toBe(false)
      expect(registrations.get('PR-1').state).toBe('failed')
    })

    it('a count whose answer was lost after «Confirmar recepción» holds it and sends the worker to check the receipt', async () => {
      Object.assign(receipt.lines[0], coded())
      const held = later()
      answers.scan_add_line = async () => {
        await held.promise
        return { httpStatus: 502 }
      }
      await mountAt('/compras/recepcion/PR-1?orden=PO-7')
      await typeAndEnter('750A')
      await confirmNow()
      held.resolve()
      await flush()
      expect(calls.some(([m]) => m === 'submit_doc')).toBe(false)
      expect(registrations.get('PR-1')).toMatchObject({
        state: 'failed',
        recount: true,
        message: 'A count got no answer. Check the receipt before confirming.',
      })
      retryRegistration('PR-1')
      await flush()
      expect(calls.some(([m]) => m === 'submit_doc')).toBe(false)
    })

    it('a second tap on «Confirmar recepción» before the order opens sends nothing more', async () => {
      await mountAt('/compras/recepcion/PR-1?orden=PO-7')
      document.querySelector('[data-recepcion-confirmar]').click()
      await vi.waitFor(() =>
        expect(
          document.querySelector('[data-recepcion-confirmar-final]'),
        ).not.toBeNull(),
      )
      const final = document.querySelector('[data-recepcion-confirmar-final]')
      final.click()
      final.click()
      await flush()
      expect(calls.filter(([m]) => m === 'submit_doc')).toHaveLength(1)
      expect(registrations.get('PR-1').state).toBe('done')
    })

    it('a code counted at the scan that the server does not count stops a confirmation tapped behind it', async () => {
      Object.assign(receipt.lines[0], coded())
      const held = later()
      answers.scan_add_line = async () => {
        await held.promise
        return { ...payload(), not_ordered: 'Pantalla Xiaomi 14T' }
      }
      await mountAt('/compras/recepcion/PR-1?orden=PO-7')
      await typeAndEnter('750A')
      expect(qtyOf('a')).toBe('1')
      await confirmNow()
      held.resolve()
      await flush()
      expect(calls.some(([m]) => m === 'submit_doc')).toBe(false)
      expect(registrations.get('PR-1')).toMatchObject({
        state: 'failed',
        message: 'Pantalla Xiaomi 14T is not on this order. Nothing was added.',
      })
    })

    it('a code the server counts on its own line lets the confirmation behind it post', async () => {
      Object.assign(receipt.lines[0], coded())
      const held = later()
      const plain = answers.scan_add_line
      answers.scan_add_line = async (args) => {
        await held.promise
        return plain({ ...args, code: '750' })
      }
      await mountAt('/compras/recepcion/PR-1?orden=PO-7')
      await typeAndEnter('750A')
      await confirmNow()
      expect(calls.some(([m]) => m === 'submit_doc')).toBe(false)
      held.resolve()
      await flush()
      expect(calls.filter(([m]) => m === 'submit_doc')).toHaveLength(1)
      expect(registrations.get('PR-1').state).toBe('done')
    })

    it('a code the server counts on another line stops the confirmation and says where it did not count', async () => {
      Object.assign(receipt.lines[0], coded())
      const held = later()
      answers.scan_add_line = async () => {
        await held.promise
        receipt.lines[1].qty += 1
        return { ...payload(), touched_row: 'b' }
      }
      await mountAt('/compras/recepcion/PR-1?orden=PO-7')
      await typeAndEnter('750A')
      await confirmNow()
      held.resolve()
      await flush()
      expect(calls.some(([m]) => m === 'submit_doc')).toBe(false)
      expect(registrations.get('PR-1')).toMatchObject({
        state: 'failed',
        message: '«750A» did not count on Pantalla Xiaomi 14T.',
      })
    })

    it('an answer with no receipt (a code it does not know) takes the piece back too', async () => {
      Object.assign(receipt.lines[0], coded())
      const held = later()
      answers.scan_add_line = async (args) => {
        await held.promise
        return { unknown_code: args.code }
      }
      // Another tap waits behind, so the answer is not the end of the run.
      await mountAt('/compras/recepcion/PR-1?orden=PO-7')
      await typeAndEnter('750A')
      document
        .querySelector('[data-row="b"] button[aria-label="One more"]')
        .click()
      await nextTick()
      expect(qtyOf('a')).toBe('1')
      held.resolve()
      await flush()
      expect(qtyOf('a')).toBe('0')
      expect(qtyOf('b')).toBe('2')
    })

    it("«Recibir» opens Recepción at the tap with the order's lines; a tap made meanwhile goes to its order row", async () => {
      receipt.lines[0].source_row = 'poi-a'
      receipt.lines[1].source_row = 'poi-b'
      const started = later()
      answers.start_receipt = async () => {
        await started.promise
        return { receipt: 'PR-1', order: 'PO-7' }
      }
      startReceiving(
        'PO-7',
        {
          party_label: 'Tecnomaxx',
          lines: orderSeedLines(
            [
              {
                name: 'poi-a',
                item_code: 'IT-a',
                item_name: 'Pantalla Xiaomi 14T',
                qty: 2,
                received_qty: 0,
                remaining_qty: 2,
                uom: 'Nos',
              },
            ],
            'PO-7',
          ),
        },
        { fresh: true },
      )
      await mountAt('/compras/recepcion/nueva?orden=PO-7')
      expect(text('[data-appbar-title]')).toBe('Tecnomaxx')
      expect(text('[data-recepcion-estado]')).toBe('Preparing')
      expect(lineNames()).toEqual(['Pantalla Xiaomi 14T'])
      document
        .querySelector('[data-recepcion-linea] button[aria-label="One more"]')
        .click()
      await flush()
      expect(qtyOf('seed:poi-a')).toBe('1')
      expect(calls.filter(([m]) => m === 'set_line_qty')).toHaveLength(0)
      started.resolve()
      await flush()
      expect(calls.find(([m]) => m === 'start_receipt')[1]).toMatchObject({
        name: 'PO-7',
      })
      expect(calls.find(([m]) => m === 'set_line_qty')[1]).toMatchObject({
        name: 'PR-1',
        row: 'a',
        qty: 1,
      })
      expect(router.currentRoute.value.params.name).toBe('PR-1')
      expect(router.currentRoute.value.query).toEqual({ orden: 'PO-7' })
      expect(text('[data-recepcion-estado]')).toBe('To confirm')
      expect(qtyOf('a')).toBe('1')
    })

    it('a tap on an order row the receipt splits over two rows is not sent; the worker counts each one', async () => {
      // One item in two lotes: two receipt rows for one order row.
      receipt.lines[0].source_row = 'poi-a'
      Object.assign(receipt.lines[1], {
        source_row: 'poi-a',
        item_code: receipt.lines[0].item_code,
        item_name: 'Pantalla Xiaomi 14T',
      })
      const started = later()
      answers.start_receipt = async () => {
        await started.promise
        return { receipt: 'PR-1', order: 'PO-7' }
      }
      startReceiving(
        'PO-7',
        {
          party_label: 'Tecnomaxx',
          lines: orderSeedLines(
            [
              {
                name: 'poi-a',
                item_code: 'IT-a',
                item_name: 'Pantalla Xiaomi 14T',
                qty: 3,
                received_qty: 0,
                remaining_qty: 3,
                in_receipt_qty: 1,
                uom: 'Nos',
              },
            ],
            'PO-7',
          ),
        },
        { fresh: true },
      )
      await mountAt('/compras/recepcion/nueva?orden=PO-7')
      document
        .querySelector('[data-recepcion-linea] button[aria-label="One more"]')
        .click()
      await flush()
      expect(qtyOf('seed:poi-a')).toBe('2')
      started.resolve()
      await flush()
      expect(calls.some(([m]) => m === 'set_line_qty')).toBe(false)
      expect([qtyOf('a'), qtyOf('b')]).toEqual(['0', '1'])
      expect(text('[data-recepcion-aviso]')).toBe(
        'Pantalla Xiaomi 14T is on more than one line: count it on each.',
      )
    })

    it('a tap on an order row the receipt does not carry says that count did not go in', async () => {
      receipt.lines[0].source_row = 'poi-a'
      receipt.lines[1].source_row = 'poi-b'
      const started = later()
      answers.start_receipt = async () => {
        await started.promise
        return { receipt: 'PR-1', order: 'PO-7' }
      }
      startReceiving(
        'PO-7',
        {
          party_label: 'Tecnomaxx',
          // Another store's row: the receipt is made without it.
          lines: orderSeedLines(
            [
              {
                name: 'poi-z',
                item_code: 'IT-z',
                item_name: 'Batería Moto G24',
                qty: 2,
                received_qty: 0,
                remaining_qty: 2,
                uom: 'Nos',
              },
            ],
            'PO-7',
          ),
        },
        { fresh: true },
      )
      await mountAt('/compras/recepcion/nueva?orden=PO-7')
      document
        .querySelector('[data-recepcion-linea] button[aria-label="One more"]')
        .click()
      await flush()
      expect(qtyOf('seed:poi-z')).toBe('1')
      started.resolve()
      await flush()
      expect(calls.some(([m]) => m === 'set_line_qty')).toBe(false)
      expect(lineNames()).not.toContain('Batería Moto G24')
      expect(text('[data-recepcion-aviso]')).toBe(
        'Batería Moto G24 is not on this receipt: that count did not go in.',
      )
    })

    it('a confirmation held by a count, opened again through «Recibir», says why on the receipt', async () => {
      receipt.lines[0].source_row = 'poi-a'
      registerReceipt({
        name: 'PR-1',
        order: 'PO-7',
        after: Promise.reject(new Error('«750A» did not count on Pantalla.')),
      })
      await flush()
      expect(registrations.get('PR-1').recount).toBe(true)
      answers.start_receipt = () => ({ receipt: 'PR-1', order: 'PO-7' })
      startReceiving('PO-7', { party_label: 'Tecnomaxx' }, { fresh: true })
      await mountAt('/compras/recepcion/nueva?orden=PO-7')
      await flush()
      expect(router.currentRoute.value.params.name).toBe('PR-1')
      expect(text('[data-recepcion-aviso]')).toBe(
        'The receipt was not confirmed. «750A» did not count on Pantalla.',
      )
      expect(calls.some(([m]) => m === 'submit_doc')).toBe(false)
    })

    it('a scan made while the receipt is on its way waits for it, then counts', async () => {
      Object.assign(receipt.lines[0], coded())
      const plain = answers.scan_add_line
      answers.scan_add_line = (args) => plain({ ...args, code: '750' })
      const started = later()
      answers.start_receipt = async () => {
        await started.promise
        return { receipt: 'PR-1', order: 'PO-7' }
      }
      startReceiving('PO-7', { party_label: 'Tecnomaxx' }, { fresh: true })
      await mountAt('/compras/recepcion/nueva?orden=PO-7')
      expect(
        document.querySelector('[data-recepcion-preparando]'),
      ).not.toBeNull()
      // The tally holds its place with its own elements, its numbers unseen.
      const tallyShape = () =>
        [...document.querySelectorAll('[data-recepcion-tally] p, dd')].map(
          (el) => el.className,
        )
      const preparingShape = tallyShape()
      expect(
        document.querySelectorAll('[data-recepcion-tally] .invisible'),
      ).toHaveLength(4)
      await typeAndEnter('750A')
      expect(text('[data-recepcion-aviso]')).toBe('Looking up «750A»…')
      started.resolve()
      await flush()
      expect(qtyOf('a')).toBe('1')
      expect(calls.find(([m]) => m === 'scan_add_line')[1]).toMatchObject({
        name: 'PR-1',
        code: '750A',
      })
      expect(tallyShape()).toEqual(preparingShape)
      expect(
        document.querySelectorAll('[data-recepcion-tally] .invisible'),
      ).toHaveLength(0)
    })

    it('a refused «Recibir» goes back to the order with the reason', async () => {
      answers.start_receipt = () => ({
        httpStatus: 403,
        said: 'Escáner no está listo en esta tienda.',
      })
      startReceiving('PO-7', { party_label: 'Tecnomaxx' }, { fresh: true })
      await mountAt('/compras/recepcion/nueva?orden=PO-7', {
        from: '/compras/orden/PO-7',
      })
      await flush()
      expect(router.currentRoute.value.name).toBe('CompraOrden')
      expect(takeRefusal('PO-7').problem.detail).toBe(
        'Escáner no está listo en esta tienda.',
      )
      expect(calls.some(([m]) => m === 'doc_detail')).toBe(false)
    })

    it('a «Recibir» refused after the worker left still leaves its reason for the order', async () => {
      const refused = later()
      answers.start_receipt = async () => {
        await refused.promise
        return {
          httpStatus: 403,
          said: 'Escáner no está listo en esta tienda.',
        }
      }
      startReceiving('PO-7', { party_label: 'Tecnomaxx' }, { fresh: true })
      await mountAt('/compras/recepcion/nueva?orden=PO-7')
      await router.push('/compras')
      await flush()
      refused.resolve()
      await flush()
      expect(router.currentRoute.value.name).toBe('Compras')
      expect(takeRefusal('PO-7').problem.detail).toBe(
        'Escáner no está listo en esta tienda.',
      )
    })

    it('a confirmed receipt reads only', async () => {
      receipt.docstatus = 1
      await mountAt('/compras/recepcion/PR-1')
      expect(field()).toBeNull()
      expect(document.querySelector('button[aria-label="One more"]')).toBeNull()
      expect(text('[data-recepcion-estado]')).toBe('Confirmed')
    })
  })
})

// Kardex («Movimientos», Shell D4.1): the route query ⇄ the service's
// filters, the chip row's exclusive pairs, rows in the worker's words, the
// day-grouped log with who moved what, and Producto's «See all movements».
describe('kardex', () => {
  const row = (over = {}) => ({
    id: 'sle-1',
    item_code: 'FUNDA-13',
    item_name: 'Funda iPhone 13',
    warehouse: 'Centro - D',
    store: 'Centro',
    other_store: null,
    kind: 'venta',
    verb: 'Venta',
    qty: -2,
    uom: 'Nos',
    balance: 5,
    date: '2026-10-18',
    time: '12:41',
    by: 'Marco Ponce',
    user: 'marco@x.test',
    captured_by: null,
    party: 'Juan Pérez',
    voucher: {
      doctype: 'Sales Invoice',
      name: 'ACC-SINV-2026-00012',
      readable: true,
    },
    ...over,
  })

  describe('kardex helpers', () => {
    it('reads its state from the URL and drops what it does not know', () => {
      const state = kardexState({
        articulo: 'FUNDA-13',
        periodo: 'mes',
        sentido: 'salida',
        desde: '18/10/2026',
        hasta: '2026-10-18',
      })
      expect(state.articulo).toBe('FUNDA-13')
      expect(state.periodo).toBe('')
      expect(state.sentido).toBe('salida')
      expect(state.desde).toBe('')
      expect(kardexQuery(state)).toEqual({
        articulo: 'FUNDA-13',
        sentido: 'salida',
        hasta: '2026-10-18',
      })
    })

    it('sends the period to the server, which counts shop days', () => {
      expect(
        kardexArgs(
          kardexState({ periodo: '7d', desde: '2026-10-01', persona: 'a@x' }),
        ),
      ).toEqual({ period: '7d', user: 'a@x' })
      expect(kardexArgs(kardexState({ desde: '2026-10-01' }))).toEqual({
        from_date: '2026-10-01',
      })
    })

    it('Hoy and 7 días exclude each other, so do Entradas and Salidas', () => {
      let state = kardexState({})
      state = applyChips(state, ['hoy'])
      expect(chipValues(state)).toEqual(['hoy'])
      state = applyChips(state, ['hoy', '7d'])
      expect(state.periodo).toBe('7d')
      state = applyChips(state, ['7d', 'entradas'])
      state = applyChips(state, ['7d', 'entradas', 'salidas'])
      expect(state.sentido).toBe('salida')
      state = applyChips(state, ['7d', 'salidas', 'ajustes'])
      expect(state.tipo).toBe('ajuste')
      expect(applyChips(state, ['7d']).tipo).toBe('')
      expect(filtersOn({ ...state, almacen: 'x', persona: 'y' })).toBe(2)
    })

    it('a row reads as a verb, a signed quantity and the people', () => {
      expect(rowAction(row())).toBe('Venta · Juan Pérez')
      expect(
        rowAction(
          row({
            kind: 'traspaso',
            verb: 'Traspaso',
            qty: -4,
            party: null,
            other_store: 'Bodega',
          }),
        ),
      ).toBe('Traspaso to Bodega')
      expect(signedQty(-2, 'Nos')).toBe('−2 pzas')
      expect(signedQty(3, 'Nos')).toBe('+3 pzas')
      expect(rowPeople(row({ captured_by: 'Rosa' }))).toBe(
        'Marco Ponce · captured by Rosa',
      )
    })

    it('opens only shell pages, never Desk', () => {
      // A sale opens in Documentos (D1); an unreadable voucher is a plain row.
      expect(voucherLink(row().voucher)).toEqual({
        path: '/documentos/facturas/ACC-SINV-2026-00012',
      })
      expect(voucherLink({ ...row().voucher, readable: false })).toBeNull()
      expect(
        voucherLink({
          doctype: 'Purchase Order',
          name: 'PO-1',
          readable: true,
        }),
      ).toEqual({ name: 'CompraOrden', params: { name: 'PO-1' } })
      expect(
        voucherLink({
          doctype: 'Purchase Order',
          name: 'PO-1',
          readable: false,
        }),
      ).toBeNull()
    })

    it('groups by posting day, newest first', () => {
      const groups = groupByDay(
        [row(), row({ id: '2' }), row({ id: '3', date: '2026-10-17' })],
        new Date(2026, 9, 18, 13),
      )
      expect(groups.map((g) => [g.label, g.rows.length])).toEqual([
        ['Hoy', 2],
        ['Ayer', 1],
      ])
    })
  })

  let answers

  let calls

  let wide = false

  const flush = async () => {
    for (let i = 0; i < 8; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }

  let app

  let root

  async function mountAt(path) {
    const router = createRouter({
      history: createMemoryHistory('/crm'),
      routes: [
        {
          path: '/productos',
          name: 'Productos',
          component: { render: () => null },
        },
        {
          path: '/inventario',
          name: 'Inventario',
          component: { render: () => null },
        },
        {
          path: '/documentos/:slug/:name',
          name: 'Documento',
          component: { render: () => null },
        },
        {
          path: '/inventario/movimientos',
          name: 'InventarioMovimientos',
          component: InventarioMovimientos,
        },
        {
          path: '/productos/:item',
          name: 'Producto',
          component: { render: () => null },
        },
        {
          path: '/compras/orden/:name',
          name: 'CompraOrden',
          component: { render: () => null },
        },
      ],
    })
    router.push(path)
    await router.isReady()
    root = document.createElement('div')
    document.body.appendChild(root)
    app = createApp({ render: () => h(RouterView) })
    app.use(router)
    app.config.globalProperties.__ = window.__
    app.mount(root)
    await flush()
    return router
  }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 9, 18, 13))
  })

  afterEach(() => vi.useRealTimers())

  beforeEach(() => {
    calls = []
    answers = {
      movements: () => ({
        readable: true,
        cost_visible: false,
        next: null,
        today: '2026-10-18',
        scope: {},
        rows: [
          row(),
          row({
            id: 'sle-2',
            kind: 'compra',
            verb: 'Compra',
            qty: 10,
            party: 'Distribuidora Sur',
            by: 'Rosa Ibarra',
            voucher: {
              doctype: 'Purchase Order',
              name: 'PO-7',
              readable: true,
            },
            date: '2026-10-17',
          }),
        ],
      }),
      options: () => ({ readable: true, kinds: [], stores: [], users: [] }),
    }
    window.__ = globalThis.__
    wide = false
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query) => ({
        matches: query.includes('1024') ? wide : false,
        media: query,
        addEventListener() {},
        removeEventListener() {},
        addListener() {},
        removeListener() {},
      })),
    )
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url, init) => {
        const method = String(url).split('.').pop()
        calls.push({ method, args: JSON.parse(init?.body || '{}') })
        const answer = answers[method]
        return {
          ok: !!answer,
          status: answer ? 200 : 404,
          json: async () => ({ message: answer ? answer() : null }),
        }
      }),
    )
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
    vi.unstubAllGlobals()
  })

  describe('Movimientos page', () => {
    it('shows the log by day with who moved what, and opens shell vouchers only', async () => {
      await mountAt('/inventario/movimientos')
      const text = root.textContent
      expect(text).toContain('Hoy')
      expect(text).toContain('Ayer')
      expect(text).toContain('Funda iPhone 13')
      expect(text).toContain('Venta · Juan Pérez')
      expect(text).toContain('Marco Ponce')
      expect(text).toContain('−2 pzas')
      expect(text).toContain('5 left')
      const rows = [...root.querySelectorAll('[data-kardex-row]')]
      expect(rows).toHaveLength(2)
      // A sale opens in Documentos, a purchase in Compras; never a Desk link.
      expect(rows[0].getAttribute('href')).toBe(
        '/crm/documentos/facturas/ACC-SINV-2026-00012',
      )
      expect(rows[1].getAttribute('href')).toBe('/crm/compras/orden/PO-7')
      expect(root.querySelector('a[href^="/app/"]')).toBeNull()
    })

    it('on a desktop: the same rows as a dense table, cost only when sent', async () => {
      wide = true
      await mountAt('/inventario/movimientos')
      const table = root.querySelector('[data-kardex-table] table')
      expect(table).not.toBeNull()
      expect(table.textContent).toContain('Marco Ponce')
      expect(table.textContent).not.toContain('Unit cost')
      expect(root.querySelector('[data-kardex-log]')).toBeNull()
    })

    it('a chip filters through the URL and the service', async () => {
      const router = await mountAt('/inventario/movimientos?articulo=FUNDA-13')
      expect(calls.find((c) => c.method === 'movements').args.item).toBe(
        'FUNDA-13',
      )
      root.querySelector('[data-chip="hoy"]').click()
      await flush()
      expect(router.currentRoute.value.query).toEqual({
        articulo: 'FUNDA-13',
        periodo: 'hoy',
      })
      const last = calls.filter((c) => c.method === 'movements').pop()
      expect(last.args).toMatchObject({ item: 'FUNDA-13', period: 'hoy' })
    })

    it('pages with the cursor and says when nothing matches', async () => {
      answers.movements = () => ({
        readable: true,
        cost_visible: false,
        next: null,
        scope: {},
        rows: [],
      })
      await mountAt('/inventario/movimientos?periodo=hoy')
      expect(root.textContent).toContain('No movements match')
      expect(root.textContent).toContain('Show every movement')
    })

    it('a worker with no store assigned is told so, not that nothing moved', async () => {
      answers.movements = () => ({
        readable: true,
        cost_visible: false,
        next: null,
        scope: {},
        rows: [],
        unassigned: true,
      })
      await mountAt('/inventario/movimientos')
      expect(root.textContent).toContain("You see no store's movements")
      expect(root.textContent).toContain(
        'Ask your manager to assign you a store.',
      )
      expect(root.textContent).not.toContain('No movements yet')
    })
  })
})
