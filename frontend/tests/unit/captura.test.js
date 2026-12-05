import { afterEach, describe, expect, it, vi } from 'vitest'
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
  it('the review opens a draft only through the router', () => {
    const page = source('pages/CapturaRevision.vue')
    expect(page).toContain('return router.push(target.to)')
    expect(page).not.toContain('target.href')
  })
  it('a draft opened from its capture stays after its Workflow step', () => {
    expect(source('pages/DocumentoRecord.vue')).toMatch(
      /async function onWorkflowDone\(\) \{\s*if \(route\.query\.captura\) return saved\(\)/,
    )
  })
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
    expect(source('pages/Compras.vue')).toMatch(
      /<CapturasPendientes\s+:targets="\['Purchase Order', 'Purchase Invoice'\]"\s+return-label="Compras"/,
    )
    expect(source('pages/Gastos.vue')).toMatch(
      /<CapturasPendientes\s+v-if="!state.po"\s+:targets="\['Purchase Invoice', 'Payment Entry', 'Journal Entry'\]"\s+return-label="Gastos"/,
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
    expect(page).toContain("act('answer_payment', { choice: option.value })")
    expect(page).toMatch(
      /act\('answer_payment', \{\s*choice: 'other',\s*account: value,?\s*\}\)/,
    )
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
