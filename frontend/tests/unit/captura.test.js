import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { toast } from 'frappe-ui'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  POLL_LIMIT_MS,
  POLL_MS,
  allowedTargets,
  capturaApi,
  capturaMessage,
  capturaReturn,
  capturaRoute,
  captureProblem,
  captureStatus,
  discardCapture,
  draftTarget,
  heicAsJpeg,
  isHeic,
  linePriceFacts,
  lineStateLabel,
  lineStateTheme,
  loadCapturaBoot,
  loadPendingCaptures,
  pendingCaptureStatus,
  pendingLines,
  targetLabel,
  settlementText,
  totalsSummary,
} from '../../src/composables/useCaptura.js'
import CapturaRevision from '@/pages/CapturaRevision.vue'
import { scrollWithin } from '@/utils/scrollWithin'
import { memoryRouter } from './helpers/memoryRouter.js'

vi.mock('frappe-ui', async () => ({
  ...(await (
    await import('./helpers/frappeUi.js')
  ).frappeUi(['Badge', 'Button', 'FormControl', 'call', 'toast'])),
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
}))
vi.mock('@/utils/scrollWithin', async (importOriginal) => {
  const real = await importOriginal()
  return { ...real, scrollWithin: vi.fn(real.scrollWithin) }
})

const here = dirname(fileURLToPath(import.meta.url))
const source = (path) => readFileSync(resolve(here, '../../src', path), 'utf8')

describe('capturaRoute', () => {
  it('builds the review location with a safe return target', () => {
    expect(
      capturaRoute('CAP-0001', {
        doctype: 'Purchase Order',
        returnTo: '/crm/compras?segment=por-recibir',
        returnLabel: 'Compras',
      }),
    ).toEqual({
      name: 'CompraCaptura',
      params: { name: 'CAP-0001' },
      query: {
        return_to: '/crm/compras?segment=por-recibir',
        return_label: 'Compras',
      },
    })
  })
  it('drops an unsafe return target and its label', () => {
    for (const bad of [
      '//evil.test/x',
      'https://evil.test',
      '/crm/../app',
      '',
    ]) {
      expect(
        capturaRoute('CAP-1', { returnTo: bad, returnLabel: 'X' }).query,
      ).toEqual({})
    }
  })
  it('caps the label and flags a duplicate', () => {
    const route = capturaRoute('CAP-1', {
      returnTo: '/crm/gastos',
      returnLabel: 'x'.repeat(80),
      duplicate: true,
    })
    expect(route.query.duplicate).toBe('1')
    expect(Array.from(route.query.return_label).length).toBe(40)
  })
})

describe('capturaReturn', () => {
  it('reads the way back with a default label', () => {
    expect(capturaReturn({ return_to: '/crm/compras' })).toEqual({
      to: '/crm/compras',
      label: 'Compras',
    })
    expect(
      capturaReturn({
        return_to: '/crm/gastos/factura/PI-1',
        return_label: 'PI-1',
      }),
    ).toEqual({ to: '/crm/gastos/factura/PI-1', label: 'PI-1' })
    expect(capturaReturn({ return_to: '//evil' })).toBeNull()
    expect(capturaReturn({})).toBeNull()
  })
})

describe('draftTarget', () => {
  const back = { returnTo: '/crm/compras?segment=x', returnLabel: 'Compras' }
  it('opens shell drafts in the router, keeping the original return', () => {
    expect(
      draftTarget({ route: '/crm/compras/orden/PUR-ORD-2026-00012' }, back),
    ).toEqual({
      kind: 'router',
      to: {
        path: '/compras/orden/PUR-ORD-2026-00012',
        query: { return_to: '/crm/compras?segment=x', return_label: 'Compras' },
      },
    })
  })
  it('names the capture it came from, so the record stays after its decisions', () => {
    expect(
      draftTarget(
        { route: '/crm/gastos/factura/ACC-PINV-2026-00066' },
        { ...back, capture: 'CAP-2026-00056' },
      ).to.query,
    ).toEqual({
      return_to: '/crm/compras?segment=x',
      return_label: 'Compras',
      captura: 'CAP-2026-00056',
    })
    expect(
      draftTarget(
        { route: '/crm/gastos/factura/ACC-PINV-1' },
        { capture: '../x?y=1' },
      ).to.query,
    ).toEqual({})
  })
  it('omits an unsafe return', () => {
    expect(
      draftTarget(
        { route: '/crm/gastos/factura/ACC-PINV-1' },
        { returnTo: 'https://evil.test', returnLabel: 'x' },
      ),
    ).toEqual({
      kind: 'router',
      to: { path: '/gastos/factura/ACC-PINV-1', query: {} },
    })
  })
  // The engine's route of each draft it captures (doco books/shell_capture.draft_route).
  it.each([
    [
      '/crm/compras/orden/PUR-ORD-2026-00012',
      '/compras/orden/PUR-ORD-2026-00012',
    ],
    [
      '/crm/gastos/factura/ACC-PINV-2026-00066',
      '/gastos/factura/ACC-PINV-2026-00066',
    ],
    [
      '/crm/documentos/pagos/ACC-PAY-2026-00001',
      '/documentos/pagos/ACC-PAY-2026-00001',
    ],
    [
      '/crm/documentos/cobros/ACC-PAY-2026-00002',
      '/documentos/cobros/ACC-PAY-2026-00002',
    ],
    [
      '/crm/documentos/tipo/Journal%20Entry/ACC-JV-2026-00007',
      '/documentos/tipo/Journal%20Entry/ACC-JV-2026-00007',
    ],
    [
      '/crm/documentos/tipo/Payment%20Entry/ACC-PAY-2026-00003',
      '/documentos/tipo/Payment%20Entry/ACC-PAY-2026-00003',
    ],
  ])('opens %s in the shell with the return and its capture', (route, path) => {
    expect(
      draftTarget({ route }, { ...back, capture: 'CAP-2026-00056' }),
    ).toEqual({
      kind: 'router',
      to: {
        path,
        query: {
          return_to: '/crm/compras?segment=x',
          return_label: 'Compras',
          captura: 'CAP-2026-00056',
        },
      },
    })
  })
  it('opens a Desk route of an older engine on Documentos’ record, never Desk', () => {
    for (const [route, doctype, name, path] of [
      [
        '/app/payment-entry/ACC-PAY-1',
        'Payment Entry',
        'ACC-PAY-1',
        '/documentos/tipo/Payment%20Entry/ACC-PAY-1',
      ],
      [
        '/app/journal-entry/ACC-JV-1',
        'Journal Entry',
        'ACC-JV-1',
        '/documentos/tipo/Journal%20Entry/ACC-JV-1',
      ],
      [
        '/desk/journal-entry/JV 1/2026',
        'Journal Entry',
        'JV 1/2026',
        '/documentos/tipo/Journal%20Entry/JV%201%2F2026',
      ],
    ])
      expect(
        draftTarget({ route, doctype, name }, { ...back, capture: 'CAP-1' }),
      ).toEqual({
        kind: 'router',
        to: {
          path,
          query: {
            return_to: '/crm/compras?segment=x',
            return_label: 'Compras',
            captura: 'CAP-1',
          },
        },
      })
  })
  it('refuses anything else', () => {
    for (const route of [
      '',
      null,
      '//evil.test/x',
      'https://evil.test',
      '/crm/../app/x',
      '/desk/x',
    ])
      expect(draftTarget({ route }, back)).toBeNull()
    expect(draftTarget(null)).toBeNull()
    // a Desk route needs the draft's doctype and name to find its record
    expect(
      draftTarget({ route: '/app/journal-entry/X', doctype: ' ', name: 'X' }),
    ).toBeNull()
    expect(
      draftTarget({ route: '/app/x', doctype: 'Journal Entry', name: 5 }),
    ).toBeNull()
  })
  // The review page and the record it opens: documentoRecordReturn.test.js.
})

describe('line states and status', () => {
  it('labels every line state', () => {
    expect(lineStateLabel('mapped')).toBe('Item assigned')
    expect(lineStateLabel('ask')).toBe('Choose the item')
    expect(lineStateLabel('new')).toBe('No item yet')
    expect(lineStateLabel('dropped')).toBe('Left out')
    expect(lineStateLabel('weird')).toBe('No item yet')
    expect(lineStateTheme('mapped')).toBe('green')
    expect(lineStateTheme('dropped')).toBe('gray')
  })
  it('counts lines still waiting for an item', () => {
    expect(
      pendingLines([
        { state: 'mapped' },
        { state: 'ask' },
        { state: 'new' },
        { state: 'dropped' },
      ]),
    ).toHaveLength(2)
  })
  it('says where the capture stands', () => {
    expect(captureStatus({ processing: true }).label).toBe('Reading')
    expect(captureStatus({ error: 'x' }).theme).toBe('red')
    expect(captureStatus({ created: { name: 'PO-1' } }).label).toBe(
      'Draft created',
    )
    expect(captureStatus({ status: 'Descartado' }).label).toBe('Discarded')
    expect(captureStatus({ status: 'Mapeado' }).label).toBe('To review')
  })
})

describe('totalsSummary', () => {
  it('adds shipping to the lines and compares with the document', () => {
    const t = totalsSummary({
      lines: 11326.6,
      shipping: 249,
      tax: 0,
      document: 11575.6,
      currency: 'MXN',
      matches: true,
      draft: null,
    })
    expect(t.rows.map((r) => r.key)).toEqual(['lines', 'shipping'])
    expect(t.sum).toBe(11575.6)
    expect(t.difference).toBe(0)
    expect(t.verdict).toEqual({ label: 'Matches', theme: 'green' })
    expect(t.draft).toBeNull()
  })
  it('shows the difference when it does not match, and the draft total', () => {
    const t = totalsSummary({
      lines: 100,
      shipping: 0,
      tax: 16,
      document: 120,
      matches: false,
      draft: 116,
    })
    expect(t.rows.map((r) => r.key)).toEqual(['lines', 'tax'])
    expect(t.difference).toBe(4)
    expect(t.verdict.label).toBe('Does not match')
    expect(t.draft).toBe(116)
  })
  it('subtracts the supplier discount, so a discounted invoice matches', () => {
    // CAP-2026-00056: 12,783 + 279 - 383.49 = 12,678.51
    const t = totalsSummary({
      lines: 12783,
      shipping: 279,
      discount: 383.49,
      document: 12678.51,
      matches: true,
      draft: null,
    })
    expect(t.rows.map((r) => [r.key, r.amount])).toEqual([
      ['lines', 12783],
      ['shipping', 279],
      ['discount', -383.49],
    ])
    expect(t.sum).toBe(12678.51)
    expect(t.difference).toBe(0)
    expect(t.verdict.label).toBe('Matches')
  })
  it('counts the extra charges and keeps the draft in its own currency', () => {
    const t = totalsSummary({
      lines: 10,
      charges: 5,
      document: 15,
      currency: 'USD',
      matches: true,
      draft: 270,
      draft_currency: 'MXN',
    })
    expect(t.rows.map((r) => [r.key, r.amount])).toEqual([
      ['lines', 10],
      ['charges', 5],
    ])
    expect(t.sum).toBe(15)
    expect(t.difference).toBe(0)
    expect([t.currency, t.draftCurrency]).toEqual(['USD', 'MXN'])
    expect(totalsSummary({ currency: 'USD' }).draftCurrency).toBe('USD')
  })
  it('has nothing to compare without a document total', () => {
    const t = totalsSummary(null)
    expect(t.matches).toBeNull()
    expect(t.difference).toBeNull()
    expect(t.currency).toBe('MXN')
  })
})

describe('settlementText', () => {
  const format = (n) => 'MX' + n
  it('says a pending payment the worker decided, without a warning', () => {
    expect(settlementText({ state: 'pending', answered: true })).toBe(
      'Pending, as you answered',
    )
    expect(settlementText({ state: 'pending', answered: false })).toBe(
      'Pending, as your note says',
    )
    expect(
      settlementText({ state: 'pending', answered: false, source: 'document' }),
    ).toBe('Pending, as the document says')
  })
  it('says where a paid one came from', () => {
    expect(
      settlementText(
        { state: 'paid', account: 'Caja Tienda - GD', amount: 200 },
        format,
      ),
    ).toBe('Paid from Caja Tienda - GD · MX200')
    expect(settlementText({ state: 'paid' })).toBe('Paid')
  })
  it('says nothing while it is asked or unknown', () => {
    expect(settlementText(null)).toBe('')
    expect(settlementText({ state: 'asked' })).toBe('')
  })
})

describe('linePriceFacts', () => {
  const opts = { format: (n) => 'MX' + n, day: (d) => 'day ' + d }
  it('compares the price with the last one paid and flags an unusual one', () => {
    const facts = linePriceFacts(
      {
        rate: 28,
        paid: {
          rate: 216,
          date: '2026-10-01',
          supplier: 'XMovil',
          unusual: true,
        },
        selling: 450,
      },
      opts,
    )
    expect(facts.last).toEqual({
      text: 'Last paid MX216',
      when: 'day 2026-10-01 · XMovil',
      change: '\u221287%',
      unusual: true,
    })
    expect(facts.sells).toEqual({
      text: 'Sells at MX450',
      margin: '94% margin',
      thin: false,
    })
  })
  it('marks a thin margin and leaves out an unchanged price', () => {
    const facts = linePriceFacts(
      { rate: 393, paid: { rate: 393, date: '' }, selling: 420 },
      opts,
    )
    expect(facts.last.change).toBe('')
    expect(facts.last.when).toBe('')
    expect(facts.sells).toEqual({
      text: 'Sells at MX420',
      margin: '6% margin',
      thin: true,
    })
  })
  it('a dollar document shows the peso prices without a change or a margin', () => {
    const facts = linePriceFacts(
      {
        rate: 10,
        compare: false,
        prices_currency: 'MXN',
        paid: { rate: 216, date: '', supplier: '', unusual: false },
        selling: 450,
      },
      { format: (n, currency) => `${currency} ${n}` },
    )
    expect(facts.last).toMatchObject({
      text: 'Last paid MXN 216',
      change: '',
      unusual: false,
    })
    expect(facts.sells).toEqual({
      text: 'Sells at MXN 450',
      margin: '',
      thin: false,
    })
  })
  it('is null when nothing is known of the item', () => {
    expect(linePriceFacts({ rate: 10 })).toBeNull()
    expect(linePriceFacts({ rate: 10, paid: null, selling: null })).toBeNull()
  })
})

describe('boot-driven helpers', () => {
  const boot = {
    targets: {
      'Purchase Order': true,
      'Purchase Invoice': false,
      'Payment Entry': true,
    },
    labels: { 'Purchase Order': 'Orden de compra' },
    max_mb: 10,
    accept: '.pdf,.png,.jpg,.jpeg,.webp,.xml',
  }
  it('offers only targets the user may create, in caller order', () => {
    expect(
      allowedTargets(boot, ['Purchase Invoice', 'Purchase Order', 'Item']),
    ).toEqual(['Purchase Order'])
    expect(allowedTargets(null, ['Purchase Order'])).toEqual([])
  })
  it('labels targets with the server label first', () => {
    expect(targetLabel('Purchase Order', boot)).toBe('Orden de compra')
    expect(targetLabel('Payment Entry', boot)).toBe('Payment')
  })
  it('checks file type and size against the boot limits', () => {
    expect(captureProblem(null, boot)).toBe('Choose a file or take a photo.')
    expect(captureProblem({ name: 'cotizacion.PDF', size: 1000 }, boot)).toBe(
      '',
    )
    expect(captureProblem({ name: 'IMG_1.heic', size: 1000 }, boot)).toMatch(
      /JPG, PNG or WEBP/,
    )
    // Without a boot the shell's own list has no HEIC either.
    expect(captureProblem({ name: 'IMG_1.HEIC', size: 1000 }, {})).toMatch(
      /PDF/,
    )
    expect(captureProblem({ name: 'IMG_1.jpg', size: 1000 }, {})).toBe('')
    expect(captureProblem({ name: 'notes.txt', size: 10 }, boot)).toMatch(/PDF/)
    expect(
      captureProblem({ name: 'big.pdf', size: 11 * 1024 * 1024 }, boot),
    ).toMatch(/10 MB/)
  })
  it('polls every 2.5 s for up to 4 minutes', () => {
    expect(POLL_MS).toBe(2500)
    expect(POLL_LIMIT_MS).toBe(240000)
  })
})

describe('a HEIC photo goes up as JPEG (PROD-9-a)', () => {
  const heic = (name = 'IMG_0001.HEIC', type = 'image/heic') =>
    new File([new Uint8Array([0, 0, 0, 24])], name, { type })
  function kit({ width = 4032, height = 3024, decodes = true } = {}) {
    const drawn = []
    return {
      drawn,
      decode: vi.fn(async () => {
        if (!decodes) throw new Error('this browser cannot read HEIC')
        return { source: 'bitmap', width, height, close: vi.fn() }
      }),
      canvas: (w, h) => ({
        width: w,
        height: h,
        getContext: () => ({
          fillRect: () => {},
          drawImage: (src, x, y, w2, h2) => drawn.push([w2, h2]),
        }),
      }),
      blobOf: vi.fn(
        async (canvas, type) => new Blob([new Uint8Array(9)], { type }),
      ),
    }
  }

  it('knows a HEIC by its type or its name', () => {
    expect(isHeic(heic())).toBe(true)
    expect(isHeic(heic('foto.heif', ''))).toBe(true)
    expect(isHeic(heic('foto', 'image/heif'))).toBe(true)
    expect(isHeic(heic('foto.jpg', 'image/jpeg'))).toBe(false)
    expect(isHeic(undefined)).toBe(false)
  })

  it('a decoded HEIC becomes a JPEG at most 2000 px on its long side', async () => {
    const tools = kit()
    const out = await heicAsJpeg(heic(), tools)
    expect(out.name).toBe('IMG_0001.jpg')
    expect(out.type).toBe('image/jpeg')
    expect(tools.drawn).toEqual([[2000, 1500]])
    expect(tools.blobOf).toHaveBeenCalledWith(
      expect.anything(),
      'image/jpeg',
      expect.any(Number),
    )
  })

  it('a small HEIC is converted too, even when its JPEG is heavier', async () => {
    const out = await heicAsJpeg(heic(), kit({ width: 800, height: 600 }))
    expect(out.type).toBe('image/jpeg')
    expect(out.size).toBe(9)
  })

  it('a browser that cannot read it keeps the file for the server to explain', async () => {
    const file = heic()
    expect(await heicAsJpeg(file, kit({ decodes: false }))).toBe(file)
  })

  it('any other file goes as it is, without decoding', async () => {
    const tools = kit()
    const pdf = new File(['%PDF'], 'cotizacion.pdf', {
      type: 'application/pdf',
    })
    expect(await heicAsJpeg(pdf, tools)).toBe(pdf)
    expect(tools.decode).not.toHaveBeenCalled()
  })

  it('the camera converts a picked HEIC before it travels', () => {
    const sheet = source('components/captura/CameraSheet.vue')
    expect(sheet).toMatch(
      /async function fromFile\(event\) \{[\s\S]{0,240}await heicAsJpeg\(event\.target\.files\?\.\[0\]\)/,
    )
  })
})

describe('capturaApi', () => {
  afterEach(() => vi.unstubAllGlobals())
  it('posts JSON to the capture service and returns the message', async () => {
    const fetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({ message: { name: 'CAP-1' } }),
    }))
    vi.stubGlobal('fetch', fetch)
    await expect(capturaApi('review', { name: 'CAP-1' })).resolves.toEqual({
      name: 'CAP-1',
    })
    const [url, init] = fetch.mock.calls[0]
    expect(url).toBe('/api/method/doco.docoutils.books.shell_capture.review')
    expect(init.method).toBe('POST')
    expect(JSON.parse(init.body)).toEqual({ name: 'CAP-1' })
  })
  it('surfaces the server message of a refusal', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: false,
        status: 417,
        json: async () => ({
          exc_type: 'ValidationError',
          _server_messages: JSON.stringify([
            JSON.stringify({ message: 'Elige el proveedor.' }),
          ]),
        }),
      })),
    )
    const error = await capturaApi('create_draft', { name: 'CAP-1' }).catch(
      (e) => e,
    )
    expect(capturaMessage(error)).toBe('Elige el proveedor.')
  })
  it('explains a lost connection', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('offline')
      }),
    )
    const error = await capturaApi('boot').catch((e) => e)
    expect(capturaMessage(error)).toMatch(/No connection/)
  })
  it('caches the boot and degrades to no targets on failure', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: false, status: 500, json: async () => ({}) })),
    )
    const boot = await loadCapturaBoot({ refresh: true })
    expect(boot.failed).toBe(true)
    expect(allowedTargets(boot, ['Purchase Order'])).toEqual([])
  })
})

describe('pending captures', () => {
  afterEach(() => vi.unstubAllGlobals())
  it("asks the service for this page's targets", async () => {
    const fetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({ message: [{ name: 'CAP-9' }] }),
    }))
    vi.stubGlobal('fetch', fetch)
    await expect(loadPendingCaptures(['Purchase Order'])).resolves.toEqual([
      { name: 'CAP-9' },
    ])
    const [url, init] = fetch.mock.calls[0]
    expect(url).toBe('/api/method/doco.docoutils.books.shell_capture.pending')
    expect(JSON.parse(init.body)).toEqual({ targets: ['Purchase Order'] })
  })
  it('reads a blank answer as none', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, json: async () => ({}) })),
    )
    await expect(loadPendingCaptures(['Purchase Invoice'])).resolves.toEqual([])
  })
  it('says whether it is reading, failed or waits for the worker', () => {
    expect(pendingCaptureStatus({ processing: true }).theme).toBe('blue')
    expect(pendingCaptureStatus({ failed: true }).theme).toBe('red')
    expect(pendingCaptureStatus({ status: 'Mapeado' })).toEqual({
      label: 'To finish',
      theme: 'amber',
    })
  })
  it('closes one from its row through the discard service', async () => {
    const fetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({ message: { name: 'CAP-9', status: 'Descartado' } }),
    }))
    vi.stubGlobal('fetch', fetch)
    await expect(discardCapture('CAP-9')).resolves.toMatchObject({
      status: 'Descartado',
    })
    const [url, init] = fetch.mock.calls[0]
    expect(url).toBe('/api/method/doco.docoutils.books.shell_capture.discard')
    expect(JSON.parse(init.body)).toEqual({ name: 'CAP-9' })
  })
  it('a row offers ✕ then «Descartar» in place, only when the server allows it', () => {
    const list = source('components/captura/CapturasPendientes.vue')
    // the ✕ sits beside the row's link, never inside it
    expect(list).toMatch(
      /<\/RouterLink>\s*<!--[^>]*-->\s*<button\s+v-if="armed === row\.name"/,
    )
    expect(list).toMatch(
      /v-else-if="row\.can_discard"[\s\S]*?@click="arm\(row\)"/,
    )
    expect(list).toMatch(/@click="discard\(row\)"\s+@blur="disarm\(row\)"/)
    // the row leaves on the tap and comes back on a refusal
    expect(list).toMatch(
      /rows\.value = rows\.value\.filter\(\(r\) => r\.name !== row\.name\)\s*try \{\s*await discardCapture\(row\.name\)/,
    )
    expect(list).toContain('toast.error(capturaMessage(error))')
  })
  it('Compras and Gastos list the captures they draft', () => {
    // Bill captures are rows of Compras › Facturas; the strip keeps the orders.
    expect(source('pages/Compras.vue')).toMatch(
      /<CapturasPendientes\s+:targets="\['Purchase Order'\]"\s+return-label="Compras"/,
    )
    expect(source('pages/Gastos.vue')).toMatch(
      /<CapturasPendientes\s+v-if="!state.po && !finding"\s+:targets="\['Purchase Invoice', 'Payment Entry', 'Journal Entry'\]"\s+return-label="Gastos"/,
    )
  })
})

describe('entry points', () => {
  const button = (file) => {
    const text = source(file)
    expect(text).toContain(
      "import CapturarDocumentoButton from '@/components/captura/CapturarDocumentoButton.vue'",
    )
    return text
  }
  it('registers the review under the module it drafts into', () => {
    const router = source('router.js')
    expect(router).toMatch(
      /path: '\/compras\/captura\/:name',\s*name: 'CompraCaptura',\s*component: \(\) => import\('@\/pages\/CapturaRevision.vue'\),\s*props: true,\s*meta: \{ app: 'compras'/,
    )
    expect(router).toMatch(
      /path: '\/gastos\/captura\/:name',\s*name: 'GastoCaptura',\s*component: \(\) => import\('@\/pages\/CapturaRevision.vue'\),\s*props: true,\s*meta: \{ app: 'gastos'/,
    )
    expect(router).not.toMatch(/path: '\/captura\/:name'/)
  })
  it('routes a bill, payment or póliza review to Gastos', () => {
    for (const doctype of [
      'Purchase Invoice',
      'Payment Entry',
      'Journal Entry',
      undefined,
    ])
      expect(capturaRoute('CAP-2', { doctype }).name).toBe('GastoCaptura')
  })
  it('Compras offers orders and bills (desktop and phone)', () => {
    const text = button('pages/Compras.vue')
    const uses = text.match(
      /<CapturarDocumentoButton[^>]*:targets="\['Purchase Order', 'Purchase Invoice'\]"[^>]*return-label="Compras"/g,
    )
    expect(uses).toHaveLength(2)
  })
  it('Gastos offers bills (desktop and phone)', () => {
    const text = button('pages/Gastos.vue')
    expect(
      text.match(
        /<CapturarDocumentoButton[^>]*:targets="\['Purchase Invoice'\]"[^>]*return-label="Gastos"/g,
      ),
    ).toHaveLength(2)
  })
  it('a submitted bill with a balance captures its payment receipt', () => {
    const text = button('pages/GastoFactura.vue')
    // The hero's tonal «Capturar comprobante» (and the bolt) open it.
    expect(text).toMatch(
      /<CapturarDocumentoButton\s+v-model:open="captureOpen"\s+:trigger="false"\s+:label="__\('Capture receipt'\)"\s+:targets="\['Payment Entry'\]"\s+:invoice="props\.name"\s+:return-label="props\.name"/,
    )
    const page = source('pages/GastoFactura.vue')
    expect(page).toMatch(
      /const canCapture = computed\(\s*\(\) =>\s*owed\.value &&/,
    )
    expect(page).toMatch(
      /const owed = computed\(\s*\(\) =>\s*Number\(doc\.value\.docstatus\) === 1 &&\s*Number\(doc\.value\.outstanding_amount \|\| 0\) > 0/,
    )
  })
  it('the pay sheet offers the receipt capture for this bill', () => {
    const text = button('components/gastos/PayDialog.vue')
    expect(text).toContain('Already paid by transfer? Upload the receipt')
    expect(text).toMatch(
      /<CapturarDocumentoButton\s+v-model:open="captureOpen"\s+:trigger="false"[^>]*:targets="\['Payment Entry'\]"\s+:invoice="name"/,
    )
  })
  it('a supplier record offers orders and bills for that supplier', () => {
    const text = button('pages/Contacto.vue')
    expect(text).toMatch(
      /<CapturarDocumentoButton\s+v-if="record\.source === 'supplier' && record\.name"\s+:targets="\['Purchase Order', 'Purchase Invoice'\]"\s+:supplier="record\.name"/,
    )
  })
  it('the draft pages honour return_to', () => {
    expect(source('pages/CompraOrden.vue')).toContain(
      'safeReturn(route.query.return_to)',
    )
    expect(source('pages/GastoFactura.vue')).toContain(
      'ownerReturn(route.query)',
    )
  })
  it('the review never imports the buyer-only Compras pickers API', () => {
    const page = source('pages/CapturaRevision.vue')
    expect(page).not.toContain('comprasApi')
    expect(page).toContain("capturaApi('search'")
  })
  it('a payment review shows no lines totals card', () => {
    const page = source('pages/CapturaRevision.vue')
    expect(page).toMatch(
      /v-if="review\.doc_type !== 'Payment Entry'"\s*class="mb-4 space-y-2 rounded-7 border border-outline-gray-2 p-4"\s*:aria-label="__\('Totals'\)"/,
    )
  })
})

describe('review answers before the draft', () => {
  it('offers a new item for a line that already has candidates', () => {
    const page = source('pages/CapturaRevision.vue')
    expect(page).toMatch(
      /v-if="\s*\(line\.state === 'ask' \|\|\s*line\.state === 'new' \|\|\s*changing\[line\.idx\]\) &&\s*review\.can\?\.create_item\s*"/,
    )
  })
  it('offers a new item when changing a wrong match, previewed first', () => {
    const page = source('pages/CapturaRevision.vue')
    expect(page).toContain(
      "capturaApi('item_preview', { name: props.name, idx })",
    )
    expect(page).toContain("if (line.state === 'mapped') args.replace = 1")
    expect(page).toContain('@click="startChange(line)"')
  })
  it('shows the destination warehouse while its question is open', () => {
    const page = source('pages/CapturaRevision.vue')
    expect(page).toContain(
      'v-if="review.warehouse?.required || review.warehouse?.reason"',
    )
  })
  it('answers «¿Ya se pagó?» with taps as well as in the chat', () => {
    const page = source('pages/CapturaRevision.vue')
    expect(page).toContain('@click="answerPayment(option.value)"')
    expect(page).toContain("(value) => value && answerPayment('other', value)")
    expect(page).toMatch(/tap\(\s*'payment',\s*'answer_payment',\s*args,/)
  })

  it('lets a chat capture it cannot draft be discarded, and says why', () => {
    const page = source('pages/CapturaRevision.vue')
    expect(page).toContain('v-else-if="canEdit || review.can?.discard"')
    expect(page).toMatch(
      /v-if="review\.supported === false"\s*class="text-sm text-ink-gray-7"\s*data-testid="captura-unsupported"/,
    )
    expect(page).toMatch(
      /v-if="review\.supported !== false"\s*variant="solid"[^>]*:label="__\('Create draft'\)"/,
    )
  })
})

// Supplier, «Es este producto», leave out or restore, warehouse and «¿Ya se
// pagó?» answer at the tap; their writes queue one after another and the
// newest answer is the review once the run ends.
describe('review line taps answer at the tap', () => {
  const flush = async () => {
    for (let i = 0; i < 6; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
    }
  }
  const line = (idx, description, fields = {}) => ({
    idx,
    description,
    qty: 1,
    rate: 10,
    amount: 10,
    item_code: null,
    item_name: null,
    candidates: [],
    state: 'ask',
    new_item: null,
    ...fields,
  })
  const mapped = (idx, description, code, name) =>
    line(idx, description, {
      item_code: code,
      item_name: name,
      state: 'mapped',
      paid: { rate: 9, date: '2026-12-01' },
      selling: 20,
    })
  const review = (lines = {}, extra = {}) => ({
    name: 'CAP-1',
    status: 'Pendiente',
    processing: false,
    error: null,
    doc_type: 'Purchase Invoice',
    doc_label: 'Bill',
    company: 'Shop',
    supported: true,
    supplier: { name: 'SUP-1', title: 'Supplier One', read_as: '' },
    lines: [
      lines.a || mapped(0, 'LINE A', 'ITEM-A', 'Item A'),
      lines.b ||
        line(1, 'LINE B', {
          candidates: [{ item_code: 'ITEM-B', item_name: 'Item B' }],
        }),
      lines.c ||
        line(2, 'LINE C', {
          candidates: [{ item_code: 'ITEM-C', item_name: 'Item C' }],
        }),
    ],
    totals: { lines: 30, document: 30, matches: true, currency: 'MXN' },
    checks: [],
    questions: [
      {
        n: 1,
        type: 'payment_confirmation',
        text: '',
        amount: 30,
        options: [
          { value: 'yes', label: 'Yes, from Bank' },
          { value: 'no', label: 'No, still owed' },
        ],
        accounts: [{ name: 'BANK', label: 'Bank' }],
      },
    ],
    warehouse: null,
    settlement: null,
    payment: null,
    created: null,
    can: {
      edit: true,
      create_draft: true,
      create_item: false,
      discard: true,
      blockers: [],
    },
    ...extra,
  })
  const B_MAPPED = mapped(1, 'LINE B', 'ITEM-B', 'Item B')
  const C_OUT = line(2, 'LINE C', { state: 'dropped' })

  // The capture service in this test: reads answer at once, writes wait for the test.
  function captureServer(first) {
    const calls = []
    const held = []
    const state = { review: first }
    const answer = (data) => ({
      ok: true,
      status: 200,
      // a fresh copy, as a real answer is parsed anew
      json: async () => ({ message: structuredClone(data) }),
    })
    const fetch = vi.fn((url, init) => {
      const method = String(url).split('.').pop()
      const args = JSON.parse(init.body)
      calls.push(method)
      if (method === 'review') return Promise.resolve(answer(state.review))
      return new Promise((resolve, reject) =>
        held.push({ method, args, resolve, reject }),
      )
    })
    return {
      fetch,
      calls,
      state,
      waiting: () => held.map((w) => w.method),
      async ok(data) {
        held.shift().resolve(answer(data))
        await flush()
      },
      async refuse(message) {
        held.shift().resolve({
          ok: false,
          status: 417,
          json: async () => ({
            exc_type: 'ValidationError',
            _server_messages: JSON.stringify([JSON.stringify({ message })]),
          }),
        })
        await flush()
      },
      async lose() {
        held.shift().reject(new TypeError('Failed to fetch'))
        await flush()
      },
    }
  }

  let mounted = []
  beforeEach(() => {
    toast.error.mockClear()
    scrollWithin.mockClear()
  })
  afterEach(() => {
    for (const [app, el] of mounted) {
      app.unmount()
      el.remove()
    }
    mounted = []
    vi.unstubAllGlobals()
  })

  async function open(server) {
    vi.stubGlobal('fetch', server.fetch)
    const router = memoryRouter()
    await router.push('/compras/captura/CAP-1')
    const el = document.createElement('div')
    document.body.appendChild(el)
    const app = createApp({
      render: () => h(CapturaRevision, { name: 'CAP-1' }),
    })
    app.config.globalProperties.__ = window.__
    app.use(router)
    app.mount(el)
    mounted.push([app, el])
    await vi.waitFor(() => expect(el.textContent).toContain('LINE C'))
    return { el, router }
  }
  const lineOf = (el, description) =>
    [...el.querySelectorAll('li')].find((li) =>
      li.textContent.includes(description),
    )
  const buttonOf = (root, label) =>
    [...root.querySelectorAll('button')].find(
      (b) => b.textContent.trim() === label,
    )
  const tap = async (root, label) => {
    buttonOf(root, label).click()
    await nextTick()
  }

  it('a line reads as assigned or left out before the books answer', async () => {
    const server = captureServer(review())
    const { el } = await open(server)
    await tap(lineOf(el, 'LINE B'), 'Item B')
    expect(lineOf(el, 'LINE B').textContent).toContain('Item assigned')
    expect(lineOf(el, 'LINE B').textContent).toContain('Item B')
    // its prices come with the answer; the search is gone already
    expect(lineOf(el, 'LINE B').textContent).not.toContain('Search item')
    await tap(lineOf(el, 'LINE C'), 'Leave out')
    expect(lineOf(el, 'LINE C').textContent).toContain('Left out')
    expect(el.textContent).not.toContain('waiting for an item')
    await flush()
    expect(server.waiting()).toEqual(['map_line'])
  })

  it('two quick taps both land, in order, and the run ends on the newest answer', async () => {
    const server = captureServer(review())
    const { el } = await open(server)
    await tap(lineOf(el, 'LINE B'), 'Item B')
    await tap(lineOf(el, 'LINE C'), 'Leave out')
    await flush()
    // the second waits for the first
    expect(server.waiting()).toEqual(['map_line'])
    // the first answer comes before the second write: the screen keeps both taps
    await server.ok(review({ b: B_MAPPED }))
    expect(server.waiting()).toEqual(['drop_line'])
    expect(lineOf(el, 'LINE C').textContent).toContain('Left out')
    await server.ok(review({ b: B_MAPPED, c: C_OUT }))
    expect(lineOf(el, 'LINE B').textContent).toContain('Item assigned')
    expect(lineOf(el, 'LINE C').textContent).toContain('Left out')
    expect(
      lineOf(el, 'LINE B').querySelector('[data-testid="captura-line-prices"]'),
    ).not.toBeNull()
    // one write per tap and no read after: each answer is the whole review
    expect(server.calls).toEqual(['review', 'map_line', 'drop_line'])
  })

  it('a refusal puts back only that line, with the reason on it', async () => {
    const server = captureServer(review())
    const { el } = await open(server)
    await tap(lineOf(el, 'LINE B'), 'Item B')
    await tap(lineOf(el, 'LINE C'), 'Leave out')
    await server.refuse('El artículo ITEM-B no existe o está deshabilitado.')
    expect(lineOf(el, 'LINE B').textContent).toContain('Choose the item')
    expect(lineOf(el, 'LINE B').textContent).toContain(
      'El artículo ITEM-B no existe o está deshabilitado.',
    )
    expect(lineOf(el, 'LINE C').textContent).toContain('Left out')
    expect(lineOf(el, 'LINE C').textContent).not.toContain('El artículo')
    await server.ok(review({ c: C_OUT }))
    expect(lineOf(el, 'LINE B').textContent).toContain('Choose the item')
    expect(lineOf(el, 'LINE B').textContent).toContain('no existe')
    // the next tap on that line clears its reason
    await tap(lineOf(el, 'LINE B'), 'Item B')
    expect(lineOf(el, 'LINE B').textContent).not.toContain('no existe')
  })

  it('a lost answer the review lacks is told on its line; one it has says nothing', async () => {
    const server = captureServer(review())
    const { el } = await open(server)
    await tap(lineOf(el, 'LINE B'), 'Item B')
    // the write never answered and was not kept: the read says so, on that line
    await server.lose()
    expect(server.calls).toEqual(['review', 'map_line', 'review'])
    expect(lineOf(el, 'LINE B').textContent).toContain('Choose the item')
    expect(
      lineOf(el, 'LINE B').querySelector('[role="alert"]').textContent,
    ).toContain('No connection. Nothing was changed.')
    expect(lineOf(el, 'LINE C').querySelector('[role="alert"]')).toBeNull()
    // kept after all: the read shows it, and nothing is said
    await tap(lineOf(el, 'LINE B'), 'Item B')
    server.state.review = review({ b: B_MAPPED })
    await server.lose()
    expect(lineOf(el, 'LINE B').textContent).toContain('Item assigned')
    expect(el.querySelector('[role="alert"]')).toBeNull()
  })

  it('a draft waiting behind a lost tap the review lacks is not made', async () => {
    const server = captureServer(review())
    const { el } = await open(server)
    await tap(lineOf(el, 'LINE C'), 'Leave out')
    await tap(el, 'Create draft')
    await server.lose()
    expect(server.calls).toEqual(['review', 'drop_line', 'review'])
    expect(server.waiting()).toEqual([])
    expect(lineOf(el, 'LINE C').textContent).toContain('Choose the item')
    expect(lineOf(el, 'LINE C').textContent).toContain(
      'No connection. Nothing was changed.',
    )
    expect(buttonOf(el, 'Create draft').disabled).toBe(false)
    expect(scrollWithin).toHaveBeenCalledWith(
      lineOf(el, 'LINE C').querySelector('[role="alert"]'),
      { block: 'center' },
    )
  })

  it('a draft waiting behind a lost tap the review kept is made', async () => {
    const server = captureServer(review())
    const { el } = await open(server)
    await tap(lineOf(el, 'LINE C'), 'Leave out')
    await tap(el, 'Create draft')
    server.state.review = review({ c: C_OUT })
    await server.lose()
    expect(server.waiting()).toEqual(['create_draft'])
    expect(lineOf(el, 'LINE C').textContent).toContain('Left out')
    expect(el.querySelector('[role="alert"]')).toBeNull()
    expect(scrollWithin).not.toHaveBeenCalled()
  })

  it('two refusals on one line put back what the books sent', async () => {
    const server = captureServer(review())
    const { el } = await open(server)
    await tap(lineOf(el, 'LINE B'), 'Item B')
    await tap(lineOf(el, 'LINE B'), 'Leave out')
    await server.refuse('El artículo ITEM-B no existe o está deshabilitado.')
    await server.refuse('Esta captura ya no se puede cambiar.')
    expect(lineOf(el, 'LINE B').textContent).toContain('Choose the item')
    expect(lineOf(el, 'LINE B').textContent).not.toContain('Item assigned')
    expect(lineOf(el, 'LINE B').textContent).toContain(
      'Esta captura ya no se puede cambiar.',
    )
    expect(server.calls).toEqual(['review', 'map_line', 'drop_line'])
  })

  const blocked = {
    can: {
      edit: true,
      create_draft: false,
      create_item: false,
      discard: true,
      blockers: ['Assign or create the item of 2 line(s).'],
    },
  }
  const totalsOf = (el) => el.querySelector('section[aria-label="Totals"]')
  const blockersOf = (el) =>
    el.querySelector('ul[aria-label="Before creating the draft"]')

  it('while leaving out a line saves, the totals hold back their verdict and keep their rows', async () => {
    const short = {
      ...blocked,
      totals: { lines: 30, document: 35, matches: false, currency: 'MXN' },
    }
    const server = captureServer(review({}, short))
    const { el } = await open(server)
    expect(totalsOf(el).textContent).toContain('Does not match')
    expect(blockersOf(el).getAttribute('aria-busy')).toBe('false')
    await tap(lineOf(el, 'LINE C'), 'Leave out')
    expect(totalsOf(el).textContent).not.toContain('Matches')
    expect(totalsOf(el).textContent).not.toContain('Does not match')
    // the row stays, grey, so nothing below it moves
    expect(totalsOf(el).textContent).toContain('Difference')
    expect(totalsOf(el).querySelector('dl').getAttribute('aria-busy')).toBe(
      'true',
    )
    expect(blockersOf(el).getAttribute('aria-busy')).toBe('true')
    await server.ok(
      review(
        { c: C_OUT },
        {
          ...blocked,
          totals: { lines: 20, document: 35, matches: false, currency: 'MXN' },
        },
      ),
    )
    expect(totalsOf(el).textContent).toContain('Does not match')
    expect(totalsOf(el).textContent).toContain('Difference')
    expect(totalsOf(el).querySelector('dl').getAttribute('aria-busy')).toBe(
      'false',
    )
  })

  it('an item tap leaves the totals as they are; only the blockers wait', async () => {
    const server = captureServer(review({}, blocked))
    const { el } = await open(server)
    await tap(lineOf(el, 'LINE B'), 'Item B')
    expect(totalsOf(el).textContent).toContain('Matches')
    expect(totalsOf(el).querySelector('dl').getAttribute('aria-busy')).toBe(
      'false',
    )
    expect(blockersOf(el).getAttribute('aria-busy')).toBe('true')
    await server.ok(review({ b: B_MAPPED }, blocked))
    expect(blockersOf(el).getAttribute('aria-busy')).toBe('false')
  })

  it('«¿Ya se pagó?» shows as asked until the books keep the answer', async () => {
    const server = captureServer(review())
    const { el } = await open(server)
    await tap(el, 'No, still owed')
    expect(buttonOf(el, 'No, still owed').getAttribute('aria-busy')).toBe(
      'true',
    )
    expect(buttonOf(el, 'Yes, from Bank').disabled).toBe(true)
    // never claims what only the books know
    expect(el.textContent).not.toContain('Pending, as you answered')
    await server.ok(
      review(
        {},
        {
          questions: [],
          settlement: { state: 'pending', answered: true, source: 'answer' },
        },
      ),
    )
    expect(el.textContent).toContain('Pending, as you answered')
    expect(buttonOf(el, 'No, still owed')).toBeUndefined()
  })

  it('«Crear borrador» still waits, after the taps before it', async () => {
    const server = captureServer(review())
    const { el, router } = await open(server)
    await tap(lineOf(el, 'LINE C'), 'Leave out')
    await tap(el, 'Create draft')
    await flush()
    expect(server.waiting()).toEqual(['drop_line'])
    expect(buttonOf(el, 'Create draft').getAttribute('aria-busy')).toBe('true')
    await server.ok(review({ c: C_OUT }))
    expect(server.waiting()).toEqual(['create_draft'])
    expect(router.currentRoute.value.path).toBe('/compras/captura/CAP-1')
    await server.ok(
      review(
        { c: C_OUT },
        {
          created: {
            doctype: 'Purchase Invoice',
            name: 'PINV-1',
            label: 'Bill',
            route: '/app/purchase-invoice/PINV-1',
          },
        },
      ),
    )
    expect(router.currentRoute.value.path).toBe(
      '/documentos/tipo/Purchase%20Invoice/PINV-1',
    )
  })

  it('no draft is made when a tap before it was refused, and its reason is brought into view', async () => {
    const server = captureServer(review())
    const { el } = await open(server)
    await tap(lineOf(el, 'LINE B'), 'Item B')
    await tap(el, 'Create draft')
    await server.refuse('El artículo ITEM-B no existe o está deshabilitado.')
    expect(server.waiting()).toEqual([])
    expect(server.calls).not.toContain('create_draft')
    expect(lineOf(el, 'LINE B').textContent).toContain('no existe')
    expect(buttonOf(el, 'Create draft').disabled).toBe(false)
    expect(scrollWithin).toHaveBeenCalledWith(
      lineOf(el, 'LINE B').querySelector('[role="alert"]'),
      { block: 'center' },
    )
  })

  it('a refused tap a later one on the same line replaced says nothing and holds back no draft', async () => {
    const server = captureServer(review())
    const { el } = await open(server)
    await tap(lineOf(el, 'LINE B'), 'Item B')
    await tap(lineOf(el, 'LINE B'), 'Leave out')
    await tap(el, 'Create draft')
    await server.refuse('El artículo ITEM-B no existe o está deshabilitado.')
    expect(lineOf(el, 'LINE B').textContent).toContain('Left out')
    expect(lineOf(el, 'LINE B').querySelector('[role="alert"]')).toBeNull()
    await server.ok(review({ b: line(1, 'LINE B', { state: 'dropped' }) }))
    expect(lineOf(el, 'LINE B').textContent).toContain('Left out')
    expect(el.querySelector('[role="alert"]')).toBeNull()
    expect(server.waiting()).toEqual(['create_draft'])
    expect(scrollWithin).not.toHaveBeenCalled()
  })

  it('a refusal after leaving the review says so in a toast', async () => {
    const server = captureServer(review())
    const { el } = await open(server)
    await tap(lineOf(el, 'LINE B'), 'Item B')
    const [app, node] = mounted.pop()
    app.unmount()
    node.remove()
    expect(el.isConnected).toBe(false)
    await server.refuse('El artículo ITEM-B no existe o está deshabilitado.')
    expect(toast.error).toHaveBeenCalledWith(
      'A change to the capture of Supplier One was not saved: El artículo ITEM-B no existe o está deshabilitado.',
    )
  })

  it('the toast names no supplier when the capture has none', async () => {
    const server = captureServer(
      review({}, { supplier: { name: null, title: null, read_as: '' } }),
    )
    const { el } = await open(server)
    await tap(lineOf(el, 'LINE B'), 'Item B')
    const [app, node] = mounted.pop()
    app.unmount()
    node.remove()
    await server.refuse('El artículo ITEM-B no existe o está deshabilitado.')
    expect(toast.error).toHaveBeenCalledWith(
      'A change to a capture was not saved: El artículo ITEM-B no existe o está deshabilitado.',
    )
    expect(el.isConnected).toBe(false)
  })
})
