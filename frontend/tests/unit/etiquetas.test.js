// Etiquetas (Productos › Etiquetas, Shell-S13): what the worker sees on the
// print screen, the job list and a job, and what each tap calls.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { RouterView, createMemoryHistory, createRouter } from 'vue-router'

vi.mock('@/composables/useEtiquetas', async (original) => ({
  ...(await original()),
  // happy-dom has no print dialog; the screen's reaction is what we test.
  printHtml: vi.fn(async () => ({ ok: true })),
}))

// Muelle QZ, the way labels go straight to this computer's label printer.
const qzClient = vi.hoisted(() => ({
  listQzPrinters: vi.fn(async () => ['M110S', 'EPSON-TM-T20IIIL']),
  printLabelPdfViaQz: vi.fn(async () => {}),
}))
vi.mock('@/services/doco/qzTray', () => qzClient)

import * as etq from '@/composables/useEtiquetas'
import { chooseLabelPrinter } from '@/composables/etiquetasDirecto'
import { scrollWithin } from '@/utils/scrollWithin'
import Etiquetas from '@/pages/Etiquetas.vue'

vi.mock('@/utils/scrollWithin', async (importOriginal) => {
  const real = await importOriginal()
  return { ...real, scrollWithin: vi.fn(real.scrollWithin) }
})
import EtiquetasTrabajo from '@/pages/EtiquetasTrabajo.vue'
import TagSheet from '@/components/documentos/TagSheet.vue'

vi.mock('frappe-ui', async () =>
  (await import('./helpers/frappeUi.js')).frappeUi([
    'Button',
    'call',
    'createResource',
    'toast',
  ]),
)

const {
  cleanDesign,
  customKey,
  customLayout,
  etiquetasFor,
  etiquetasHref,
  findLayout,
  jobLine,
  jobState,
  layoutGroups,
  mergeRows,
  parsePasted,
  partsSummary,
  partsText,
  pdfFile,
  printBlock,
  printLabel,
  keptScroll,
  previewStale,
  rowHidden,
  searchState,
  sendPdf,
  sizeText,
  startFrom,
  startLayout,
  totalLabels,
  withBase,
} = etq

const LAYOUTS = [
  {
    key: 'preset:medium',
    kind: 'size',
    label: 'Mediana',
    size: '50 × 30 mm',
    w_mm: 50,
    h_mm: 30,
  },
  {
    key: 'preset:gondola',
    kind: 'size',
    label: 'Góndola',
    size: '100 × 60 mm',
    w_mm: 100,
    h_mm: 60,
  },
  {
    key: 'printformat:Mercado Etiqueta 50x30 mm (Mediana)',
    kind: 'format',
    label: 'Mercado Etiqueta 50x30 mm (Mediana)',
    size: '50 × 30 mm',
    w_mm: 50,
    h_mm: 30,
  },
  {
    key: 'template:57x40mm',
    kind: 'template',
    label: '57x40mm',
    size: '',
    w_mm: 0,
    h_mm: 0,
    problem: 'Le falta el tamaño de la etiqueta.',
  },
]
// bootstrap's `design`, as doco sends it.
const PARTS = [
  ['shop', 'Tienda'],
  ['name', 'Nombre'],
  ['brand', 'Marca'],
  ['price', 'Precio'],
  ['sku', 'Código'],
  ['qr', 'QR'],
  ['bar', 'Código de barras'],
  ['sn', 'Serie'],
  ['batch', 'Lote y caducidad'],
  ['date', 'Fecha'],
  ['text', 'Texto libre'],
].map(([key, label]) => ({ key, label }))
const DEFAULT_PARTS = ['shop', 'name', 'price', 'sku', 'qr', 'sn', 'batch']
const META = {
  parts: PARTS,
  default: DEFAULT_PARTS,
  custom: { min: 10, max: 300 },
  text_max: 60,
  shop: 'Perfeccel',
  shop_max: 40,
}
const ROWS = {
  A: {
    item_code: 'A',
    item_name: 'Cargador rápido',
    barcode: '750',
    price: '149.5',
    qty: 1,
    uom: 'Pza',
    serial_no: '',
    batch_no: '',
  },
  B: {
    item_code: 'B',
    item_name: 'Funda sin precio',
    barcode: '',
    price: '',
    qty: 1,
    uom: 'Pza',
    serial_no: '',
    batch_no: '',
  },
  C: {
    item_code: 'C',
    item_name: 'Teléfono A14',
    barcode: '',
    price: '3999',
    qty: 1,
    uom: 'Pza',
    serial_no: '',
    batch_no: '',
    units: 'serie',
  },
}
const JOB = {
  name: 'LPJ-2026-00013',
  title: 'Cambios de precio',
  status: 'Failed',
  layout: 'preset:gondola',
  layout_label: 'Góndola · 100 × 60 mm',
  label_count: 24,
  owner_name: 'Lupe R.',
  mine: false,
  created: '2026-10-28 14:00:00',
  printed: '',
  print_count: 0,
  source: null,
  error: 'El navegador bloqueó la impresión.',
}

describe('helpers', () => {
  it('adds the same product to the line already there, a serial once', () => {
    const rows = mergeRows(
      [{ ...ROWS.A, qty: 2 }],
      [{ ...ROWS.A, qty: 3 }, ROWS.B],
    )
    expect(rows.map((r) => [r.item_code, r.qty])).toEqual([
      ['A', 5],
      ['B', 1],
    ])
    const serial = { ...ROWS.A, serial_no: 'IMEI1', qty: 4 }
    expect(mergeRows([], [serial, serial]).map((r) => r.qty)).toEqual([1])
    expect(totalLabels([{ ...ROWS.A, qty: 500 }, serial])).toBe(201)
  })
  it('says why it cannot print yet, beside the button', () => {
    expect(printBlock({ rows: [], layout: 'preset:medium' })).toBe(
      'Agrega al menos un producto para imprimir.',
    )
    expect(printBlock({ rows: [ROWS.A], layout: '' })).toBe(
      'Elige la medida de la etiqueta.',
    )
    const many = Array.from({ length: 6 }, (_, i) => ({
      ...ROWS.A,
      item_code: `X${i}`,
      qty: 200,
    }))
    expect(printBlock({ rows: many, layout: 'preset:medium' })).toMatch(
      /^Son 1,200 etiquetas/,
    )
    expect(printBlock({ rows: [ROWS.A], layout: 'preset:medium' })).toBe('')
    expect(printLabel([{ ...ROWS.A, qty: 3 }])).toBe('Imprimir 3 etiquetas')
    expect(printLabel([ROWS.A])).toBe('Imprimir 1 etiqueta')
  })
  it('starts from a selection, a document or a job link', () => {
    expect(startFrom({ codigos: 'A, B,,' }).items).toEqual([
      { code: 'A', qty: 1 },
      { code: 'B', qty: 1 },
    ])
    expect(startFrom({ codes: 'A, B,,' }).items).toEqual([
      { code: 'A', qty: 1 },
      { code: 'B', qty: 1 },
    ])
    expect(startFrom({ desde: 'Purchase Receipt:MAT-PRE-1' })).toMatchObject({
      doctype: 'Purchase Receipt',
      name: 'MAT-PRE-1',
    })
    expect(startFrom({ desde: 'Sales Invoice:X' }).doctype).toBe('')
    expect(etiquetasHref(['A', 'A', 'B'])).toBe(
      '/productos/etiquetas?codigos=A%2CB',
    )
    expect(etiquetasHref([], { desde: 'Stock Entry:STE-1' })).toBe(
      '/productos/etiquetas?desde=Stock+Entry%3ASTE-1',
    )
    // A record's door: a product's own labels, a document's lines, or none.
    expect(etiquetasFor('Item', 'A')).toBe('/productos/etiquetas?codigos=A')
    expect(etiquetasFor('Purchase Invoice', 'PINV-1')).toBe(
      '/productos/etiquetas?desde=Purchase+Invoice%3APINV-1',
    )
    expect(etiquetasFor('Sales Invoice', 'SINV-1')).toBe('')
  })
  it('names each job state in the worker’s words', () => {
    expect(jobState('Dispatched').label).toBe('Enviada a la impresora')
    expect(jobState('Failed')).toEqual({
      label: 'No se imprimió',
      tone: 'danger',
    })
    expect(jobState('nonsense').label).toBe('Sin imprimir')
    const line = jobLine(JOB, { now: new Date('2026-10-28T15:00:00') })
    expect(line.startsWith('24 etiquetas · ')).toBe(true)
    expect(line).toContain('Lupe R.')
    expect(line.endsWith('Góndola · 100 × 60 mm')).toBe(true)
  })
  it('groups layouts and starts with one that prints', () => {
    expect(
      layoutGroups(LAYOUTS).map((g) => [g.title, g.layouts.length]),
    ).toEqual([
      ['Medidas', 2],
      ['Formatos de la tienda', 1],
      ['Plantillas de diseño', 1],
    ])
    expect(startLayout(LAYOUTS, 'template:57x40mm', 'preset:medium')).toBe(
      'preset:medium',
    )
    expect(startLayout(LAYOUTS, 'preset:gondola', 'preset:medium')).toBe(
      'preset:gondola',
    )
    expect(startLayout(LAYOUTS, '', '')).toBe('preset:medium')
  })
  it('resolves label images against the site inside the frame', () => {
    expect(
      withBase('<html><head><title>x</title></head></html>', 'https://t.test'),
    ).toBe(
      '<html><head><base href="https://t.test/"><title>x</title></head></html>',
    )
    expect(withBase('<base href="/x/">y', 'https://t.test')).toBe(
      '<base href="/x/">y',
    )
  })
  it('takes a measure the worker types when it is one that prints', () => {
    expect(customLayout('custom:62x29')).toMatchObject({
      kind: 'size',
      label: 'Medida',
      size: '62 × 29 mm',
      w_mm: 62,
      h_mm: 29,
    })
    expect(customLayout('custom:5x29')).toBeNull()
    expect(customLayout('custom:62x29', { min: 10, max: 50 })).toBeNull()
    expect(customLayout('preset:medium')).toBeNull()
    expect(customKey('62.5', 29.04)).toBe('custom:62.5x29')
    expect(sizeText(62.5, 29)).toBe('62.5 × 29 mm')
    expect(findLayout('custom:62x29', LAYOUTS).size).toBe('62 × 29 mm')
    expect(findLayout('preset:gondola', LAYOUTS).label).toBe('Góndola')
    expect(startLayout(LAYOUTS, 'custom:62x29', 'preset:medium')).toBe(
      'custom:62x29',
    )
    expect(startLayout(LAYOUTS, 'custom:900x29', 'preset:medium')).toBe(
      'preset:medium',
    )
  })
  it('cleans a design as doco reads it', () => {
    const design = cleanDesign(
      {
        parts: ['qr', 'name', 'nope'],
        name_size: 'xl',
        price_size: 'xl',
        code: 'serial',
        text: 'x'.repeat(80),
      },
      META,
    )
    expect(design).toMatchObject({
      parts: ['name', 'qr'],
      name_size: 'm',
      price_size: 'xl',
      code: 'unit',
    })
    expect(design.text).toHaveLength(60)
    // What older screens kept: the parts alone.
    expect(cleanDesign(['price', 'name'], META).parts).toEqual([
      'name',
      'price',
    ])
    expect(cleanDesign(null, META).parts).toEqual(DEFAULT_PARTS)
    expect(cleanDesign({ parts: [] }, META).parts).toEqual(DEFAULT_PARTS)
    expect(partsText({ parts: ['name', 'qr', 'batch'] }, PARTS)).toBe(
      'Nombre, QR, Lote y caducidad',
    )
  })

  it('sums up a long design in one short line for the phone', () => {
    expect(partsSummary({ parts: DEFAULT_PARTS }, PARTS)).toBe(
      'Tienda, Nombre, Precio y 4 más',
    )
    expect(partsSummary({ parts: ['name', 'price', 'sku'] }, PARTS)).toBe(
      'Nombre, Precio y Código',
    )
    expect(partsSummary({ parts: ['name', 'price'] }, PARTS)).toBe(
      'Nombre y Precio',
    )
    expect(partsSummary({ parts: ['name'] }, PARTS)).toBe('Nombre')
    expect(partsSummary({ parts: [] }, PARTS)).toBe('')
  })
  it('reads codes pasted from a sheet or a message, with their copies', () => {
    expect(
      parsePasted('750123 3\nA-1\tx2\n\nB;C\n750123\nD, 4\nE 900'),
    ).toEqual([
      { code: '750123', qty: 4 },
      { code: 'A-1', qty: 2 },
      { code: 'B', qty: 1 },
      { code: 'C', qty: 1 },
      { code: 'D', qty: 4 },
      { code: 'E', qty: 200 },
    ])
    expect(parsePasted('  \n')).toEqual([])
  })
  it('says «no product» only for a search that answered the text typed', () => {
    expect(searchState({ query: '  ' })).toBe('idle')
    // Typed, the debounced search not run yet: still searching.
    expect(searchState({ query: 'fun', answered: '' })).toBe('searching')
    expect(searchState({ query: 'funda', answered: 'fun' })).toBe('searching')
    expect(
      searchState({ query: 'funda', answered: 'funda', searching: true }),
    ).toBe('searching')
    expect(searchState({ query: 'funda ', answered: 'funda' })).toBe('none')
    expect(searchState({ query: 'funda', answered: 'f', count: 2 })).toBe(
      'results',
    )
  })
  it('knows when the drawing on the stage is of something else than the list', () => {
    const A = { item_code: 'A', qty: 1 }
    const B = { item_code: 'B', qty: 1 }
    const keyA = etq.rowKey(A)
    const keyB = etq.rowKey(B)
    // Nothing drawn yet: nothing stale to hide.
    expect(previewStale({ drawn: null, rows: [A] })).toBe(false)
    // The sample while a product is listed, and products after emptying.
    expect(previewStale({ drawn: [], rows: [A] })).toBe(true)
    expect(previewStale({ drawn: [], rows: [] })).toBe(false)
    expect(previewStale({ drawn: [keyA], rows: [] })).toBe(true)
    // The product on the stage must be the one drawn at its place.
    expect(previewStale({ drawn: [keyA], rows: [A], index: 0 })).toBe(false)
    expect(previewStale({ drawn: [keyA], rows: [A, B], index: 1 })).toBe(true)
    expect(previewStale({ drawn: [keyB, keyA], rows: [A, B], index: 0 })).toBe(
      true,
    )
    // A later window: its offset places the row.
    expect(
      previewStale({ drawn: [keyB], rows: [A, B], index: 1, offset: 1 }),
    ).toBe(false)
    // «Ver todas» shows the drawing as it is until the next one.
    expect(
      previewStale({ drawn: [keyA], rows: [A, B], index: 1, view: 'todas' }),
    ).toBe(false)
  })
  it('tells a row out of sight from one in sight, the bars taken off', () => {
    const view = { top: 0, bottom: 800 }
    const pads = { padTop: 56, padBottom: 90 }
    expect(rowHidden({ row: { top: 300, bottom: 360 }, view, ...pads })).toBe(
      false,
    )
    // Under the print bar, or under the sticky header.
    expect(rowHidden({ row: { top: 680, bottom: 740 }, view, ...pads })).toBe(
      true,
    )
    expect(rowHidden({ row: { top: 30, bottom: 90 }, view, ...pads })).toBe(
      true,
    )
    // Below and above the scroller.
    expect(rowHidden({ row: { top: 900, bottom: 960 }, view })).toBe(true)
    expect(rowHidden({ row: { top: -90, bottom: -30 }, view })).toBe(true)
    // Not laid out: cannot tell.
    expect(
      rowHidden({ row: { top: 0, bottom: 0 }, view: { top: 0, bottom: 0 } }),
    ).toBeNull()
  })
  it('opens at the top unless the worker comes back to where it left', () => {
    const saved = { at: 4, top: 320 }
    expect(keptScroll(saved, { position: 4, forward: '/productos/A' })).toBe(
      320,
    )
    // A new visit (no page ahead) or another entry opens at the top.
    expect(keptScroll(saved, { position: 4, forward: null })).toBe(0)
    expect(keptScroll(saved, { position: 6, forward: '/x' })).toBe(0)
    expect(keptScroll(null, { position: 4, forward: '/x' })).toBe(0)
    expect(keptScroll(saved, null)).toBe(0)
  })
  it('shares the PDF on a phone and saves it on a computer', async () => {
    const file = pdfFile(btoa('%PDF-1.4'), 'LPJ-9.pdf')
    expect([file.name, file.type, file.size]).toEqual([
      'LPJ-9.pdf',
      'application/pdf',
      8,
    ])
    const share = vi.fn(async () => {})
    const nav = { canShare: () => true, share }
    expect(await sendPdf(file, { share: true, nav })).toBe('shared')
    expect(share).toHaveBeenCalledWith({ files: [file], title: 'LPJ-9.pdf' })
    const cancelled = Object.assign(new Error('x'), { name: 'AbortError' })
    share.mockRejectedValueOnce(cancelled)
    expect(await sendPdf(file, { share: true, nav })).toBe('cancelled')
    const saved = await saving(() => sendPdf(file, { share: false, nav }))
    expect(saved.result).toBe('saved')
    expect(saved.clicks).toBe(1)
    expect(share).toHaveBeenCalledTimes(2)
  })
})

// A file saved through a download link: the link is clicked, nothing opens.
async function saving(run) {
  const create = URL.createObjectURL
  const revoke = URL.revokeObjectURL
  URL.createObjectURL = vi.fn(() => 'blob:etiquetas')
  URL.revokeObjectURL = vi.fn()
  const click = vi
    .spyOn(HTMLAnchorElement.prototype, 'click')
    .mockImplementation(() => {})
  try {
    const result = await run()
    return { result, clicks: click.mock.calls.length }
  } finally {
    click.mockRestore()
    URL.createObjectURL = create
    URL.revokeObjectURL = revoke
  }
}

let app
let root
let calls
let answers

function boot(extra = {}) {
  return {
    capabilities: {
      print: true,
      reason: '',
      all_jobs: true,
      design: false,
      desk: false,
    },
    layouts: LAYOUTS,
    default_layout: 'preset:medium',
    fields: PARTS,
    design: META,
    price_list: 'Standard Selling',
    printer: { kind: 'browser', text: 'Imprime con la impresora que elijas.' },
    counts: { today: 2, failed: 1 },
    new_template_url: '',
    pdf: true,
    ...extra,
  }
}

function stubApi() {
  calls = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url, init) => {
      const method =
        String(url).split('doco.workspaces.labels.')[1] ??
        String(url).split('/api/method/')[1]
      const args = JSON.parse(init?.body || '{}')
      calls.push([method, args])
      const answer = answers[method]
      const message = typeof answer === 'function' ? answer(args) : answer
      if (message instanceof Error)
        return {
          ok: false,
          status: 403,
          json: async () => ({
            exc_type: 'PermissionError',
            _server_messages: JSON.stringify([
              JSON.stringify({ message: message.message }),
            ]),
          }),
        }
      return { ok: true, json: async () => ({ message }) }
    }),
  )
}

async function flush() {
  for (let i = 0; i < 8; i++) {
    await Promise.resolve()
    await nextTick()
  }
  await vi.advanceTimersByTimeAsync(0)
  await nextTick()
}

async function mountAt(path) {
  const router = createRouter({
    history: createMemoryHistory('/crm'),
    routes: [
      {
        path: '/productos',
        name: 'Productos',
        component: { render: () => null },
      },
      { path: '/productos/etiquetas', name: 'Etiquetas', component: Etiquetas },
      {
        path: '/productos/etiquetas/trabajo/:name',
        name: 'EtiquetasTrabajo',
        component: EtiquetasTrabajo,
        props: true,
      },
      {
        path: '/productos/:item',
        name: 'Producto',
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

const text = () => root.textContent.replace(/\s+/g, ' ')
const button = (label, scope = root) =>
  [...scope.querySelectorAll('button')].find((b) =>
    b.textContent.trim().includes(label),
  )
// Sheets open in the page's body, outside the screen's root.
const sheetButton = (label) => button(label, document.body)
// The preview waits 250 ms for the last change before drawing.
async function settle() {
  await vi.advanceTimersByTimeAsync(400)
  await flush()
}
function type(input, value, event = 'input') {
  input.value = value
  input.dispatchEvent(new Event(event))
}
const lastCall = (method) => calls.filter(([m]) => m === method).at(-1)?.[1]

// Two products, one label each, as doco's design engine draws them.
const LABELS_HTML =
  '<html><head></head><body><div class="doco-label">A</div><div class="doco-label">B</div></body></html>'
function sizeOf(key) {
  const custom = /^custom:(\d+)x(\d+)$/.exec(key || '')
  if (custom) return { w_mm: Number(custom[1]), h_mm: Number(custom[2]) }
  const layout = LAYOUTS.find((entry) => entry.key === key)
  return { w_mm: layout?.w_mm || 0, h_mm: layout?.h_mm || 0 }
}

beforeEach(() => {
  // The page's debounces and the preview's wait run on a fake clock: a test
  // moves it past them instead of sleeping.
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
  })
  sessionStorage.clear()
  localStorage.clear()
  answers = {
    bootstrap: boot(),
    rows: (args) => ({
      rows: JSON.parse(args.items || '[]')
        .map((it) => ROWS[it.code] && { ...ROWS[it.code], qty: it.qty || 1 })
        .filter(Boolean),
      unknown: JSON.parse(args.items || '[]')
        .map((it) => it.code)
        .filter((code) => !ROWS[code]),
      source: null,
    }),
    preview: (args) => ({
      html: LABELS_HTML,
      label_count: 2,
      shown: JSON.parse(args.rows || '[]').length || 1,
      size: sizeOf(args.layout),
      fit: { dropped: [], text: '', notes: [] },
      warnings: [
        {
          key: 'sin_precio',
          items: ['B'],
          text: '1 sin precio en Standard Selling: su etiqueta sale sin precio.',
        },
      ],
    }),
    print_labels: (args) => ({
      job: {
        ...JOB,
        name: 'LPJ-9',
        status: 'Rendered',
        label_count: JSON.parse(args.rows).length,
      },
      html: '<html><body>labels</body></html>',
    }),
    mark: (args) => ({
      job: {
        ...JOB,
        name: args.job,
        status: args.outcome === 'printed' ? 'Dispatched' : 'Failed',
        label_count: 2,
        layout_label: 'Mediana · 50 × 30 mm',
      },
    }),
    jobs: {
      rows: [JOB],
      more: false,
      counts: { today: 2, failed: 1 },
      all: true,
    },
    job: {
      ...JOB,
      rows: [ROWS.A],
      preview: '<html></html>',
      problem: '',
      can_reprint: true,
      desk_url: '',
    },
    reprint: {
      job: { ...JOB, status: 'Rendered' },
      html: '<html>again</html>',
    },
    candidates: (args) =>
      args.kind === 'piezas'
        ? {
            rows: ['S1', 'S2'].map((serial) => ({
              ...ROWS.C,
              serial_no: serial,
            })),
            more: false,
          }
        : { rows: [] },
  }
  stubApi()
  etq.printHtml.mockClear()
})
afterEach(() => {
  app?.unmount()
  root?.remove()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('Etiquetas › Imprimir', () => {
  it('loads the selected products with their price and the guard for the one without', async () => {
    await mountAt('/productos/etiquetas?codigos=A,B,ZZZ')
    expect(calls.map(([m]) => m).slice(0, 2)).toEqual(['bootstrap', 'rows'])
    expect(text()).toContain('Cargador rápido')
    expect(text()).toContain('$149.50')
    expect(root.querySelector('[data-etq-sin-precio]').textContent).toContain(
      'Sin precio · ponle uno',
    )
    expect(text()).toContain('No encontré ZZZ')
    await settle()
    expect(calls.some(([m]) => m === 'preview')).toBe(true)
    // The stage names the size it draws.
    expect(text()).toContain('Mediana · 50 × 30 mm')
    expect(text()).toContain('1 sin precio en Standard Selling')
    expect(button('Imprimir 2 etiquetas')).toBeTruthy()
  })

  it('without products the print button says why it waits', async () => {
    await mountAt('/productos/etiquetas')
    const print = root.querySelector('[data-etq-print] button')
    expect(print.disabled).toBe(true)
    expect(root.querySelector('[data-etq-print-why]').textContent).toContain(
      'Agrega al menos un producto para imprimir.',
    )
  })

  it('copies go up and down, and «Quitar los sin precio» removes them', async () => {
    await mountAt('/productos/etiquetas?codigos=A,B')
    root
      .querySelector('[aria-label="Una copia más de Cargador rápido"]')
      .click()
    await flush()
    expect(button('Imprimir 3 etiquetas')).toBeTruthy()
    await vi.advanceTimersByTimeAsync(400)
    await flush()
    button('Quitar el que no tiene precio').click()
    await flush()
    expect(text()).not.toContain('Funda sin precio')
    expect(button('Imprimir 2 etiquetas')).toBeTruthy()
  })

  it('prints: records the job, prints in the browser and shows how it went', async () => {
    await mountAt('/productos/etiquetas?codigos=A')
    root.querySelector('[data-etq-print] button').click()
    await flush()
    const [, printed] = calls.find(([m]) => m === 'print_labels')
    expect(printed.layout).toBe('preset:medium')
    expect(JSON.parse(printed.rows).map((r) => r.item_code)).toEqual(['A'])
    expect(JSON.parse(printed.design).parts).toEqual(DEFAULT_PARTS)
    expect(printed.output).toBe('html')
    expect(printed.request_key).toBeTruthy()
    expect(etq.printHtml).toHaveBeenCalledWith(
      '<html><body>labels</body></html>',
    )
    expect(calls.find(([m]) => m === 'mark')[1]).toMatchObject({
      job: 'LPJ-9',
      outcome: 'printed',
    })
    expect(root.querySelector('[data-etq-result]').textContent).toContain(
      'Enviada a la impresora',
    )
    expect(button('Ver trabajo')).toBeTruthy()
  })

  it('a browser that cannot print marks the job and offers the way on', async () => {
    etq.printHtml.mockResolvedValueOnce({
      ok: false,
      reason: 'Este navegador no puede imprimir.',
    })
    await mountAt('/productos/etiquetas?codigos=A')
    root.querySelector('[data-etq-print] button').click()
    await flush()
    expect(calls.find(([m]) => m === 'mark')[1]).toMatchObject({
      outcome: 'failed',
      error: 'Este navegador no puede imprimir.',
    })
    const result = root.querySelector('[data-etq-result]').textContent
    expect(result).toContain('No se imprimió')
    expect(result).toContain('Este navegador no puede imprimir.')
    expect(button('Volver a intentar')).toBeTruthy()
    expect(button('Descargar etiquetas')).toBeTruthy()
    // The same labels again at the tap, under the same job.
    button('Volver a intentar').click()
    await flush()
    expect(etq.printHtml).toHaveBeenCalledTimes(2)
    expect(etq.printHtml).toHaveBeenLastCalledWith(
      '<html><body>labels</body></html>',
    )
    expect(calls.some(([m]) => m === 'reprint')).toBe(false)
    expect(calls.filter(([m]) => m === 'print_labels')).toHaveLength(1)
    expect(lastCall('mark')).toMatchObject({ job: 'LPJ-9', outcome: 'printed' })
    expect(root.querySelector('[data-etq-result]').textContent).toContain(
      'Enviada a la impresora',
    )
  })

  it('a document link loads its lines and prints them as that document', async () => {
    answers.rows = (args) => ({
      rows: [{ ...ROWS.A, qty: 10 }],
      unknown: [],
      source: {
        doctype: args.doctype,
        name: args.name,
        title: `Recepción ${args.name} · Perfeccel`,
      },
    })
    await mountAt('/productos/etiquetas?desde=Purchase%20Receipt:MAT-PRE-1')
    expect(calls.find(([m]) => m === 'rows')[1]).toEqual({
      doctype: 'Purchase Receipt',
      name: 'MAT-PRE-1',
    })
    expect(root.querySelector('[data-etq-source-line]').textContent).toContain(
      'Recepción MAT-PRE-1 · Perfeccel',
    )
    root.querySelector('[data-etq-print] button').click()
    await flush()
    expect(calls.find(([m]) => m === 'print_labels')[1]).toMatchObject({
      source_doctype: 'Purchase Receipt',
      source_name: 'MAT-PRE-1',
    })
  })

  it('without the right to print it says why and leads back', async () => {
    answers.bootstrap = boot({
      capabilities: {
        print: false,
        design: false,
        reason: 'Tu usuario no imprime etiquetas en esta tienda.',
      },
    })
    await mountAt('/productos/etiquetas')
    expect(text()).toContain('No puedes imprimir etiquetas')
    expect(text()).toContain('Tu usuario no imprime etiquetas en esta tienda.')
    expect(button('Volver a Productos')).toBeTruthy()
  })

  it('with no template that prints it says who makes one', async () => {
    answers.bootstrap = boot({ layouts: [LAYOUTS[3]] })
    await mountAt('/productos/etiquetas')
    expect(text()).toContain('Aún no hay plantillas de etiqueta')
    expect(text()).toContain('Pide al encargado')
  })
})

describe('Etiquetas › prints at the tap', () => {
  // The stage's read draws the whole list as it prints (print_html): every
  // row times its copies, of the list it was asked for.
  const printed = (rows) => rows.map((r) => `${r.item_code}×${r.qty}`).join(' ')
  // print_labels answers only when the test lets it.
  let recorded
  beforeEach(() => {
    const preview = answers.preview
    answers.preview = (args) => ({
      ...preview(args),
      ...(args.printable
        ? { print_html: printed(JSON.parse(args.rows || '[]')) }
        : {}),
    })
    recorded = []
    answers.print_labels = () =>
      new Promise((resolve) =>
        recorded.push(() =>
          resolve({
            job: { ...JOB, name: 'LPJ-9', status: 'Rendered', label_count: 3 },
          }),
        ),
      )
  })
  const tap = () => root.querySelector('[data-etq-print] button').click()

  it('asks the stage for the whole list with its copies', async () => {
    await mountAt('/productos/etiquetas?codigos=A,B')
    root
      .querySelector('[aria-label="Una copia más de Cargador rápido"]')
      .click()
    await settle()
    const asked = lastCall('preview')
    expect(asked).toMatchObject({ printable: 1, start: 0 })
    expect(JSON.parse(asked.rows).map((r) => [r.item_code, r.qty])).toEqual([
      ['A', 2],
      ['B', 1],
    ])
  })

  it('prints what the stage drew before print_labels answers, and records the job behind', async () => {
    await mountAt('/productos/etiquetas?codigos=A,B')
    root
      .querySelector('[aria-label="Una copia más de Cargador rápido"]')
      .click()
    await settle()
    tap()
    expect(etq.printHtml).toHaveBeenCalledWith('A×2 B×1')
    await flush()
    // The button never waited on the server.
    expect(root.querySelector('[data-etq-print] button').disabled).toBe(false)
    const job = lastCall('print_labels')
    expect(job.output).toBe('none')
    expect(job.request_key).toBeTruthy()
    expect(JSON.parse(job.rows).map((r) => [r.item_code, r.qty])).toEqual([
      ['A', 2],
      ['B', 1],
    ])
    expect(calls.some(([m]) => m === 'mark')).toBe(false)
    recorded.shift()()
    await flush()
    expect(lastCall('mark')).toMatchObject({ job: 'LPJ-9', outcome: 'printed' })
    expect(root.querySelector('[data-etq-result]').textContent).toContain(
      'Enviada a la impresora',
    )
  })

  it('a list changed after its drawing waits for the server to draw it', async () => {
    answers.print_labels = () => ({
      job: { ...JOB, name: 'LPJ-9', status: 'Rendered' },
      html: '<html><body>labels</body></html>',
    })
    await mountAt('/productos/etiquetas?codigos=A')
    await settle()
    root
      .querySelector('[aria-label="Una copia más de Cargador rápido"]')
      .click()
    await flush()
    tap()
    await flush()
    expect(lastCall('print_labels').output).toBe('html')
    expect(etq.printHtml).toHaveBeenCalledWith(
      '<html><body>labels</body></html>',
    )
    expect(etq.printHtml).not.toHaveBeenCalledWith('A×1')
  })

  it('a refused job shows beside the button with its reason, and no retry that would meet the same refusal', async () => {
    answers.print_labels = () =>
      new Error('Esa medida ya no se imprime. Elige otra.')
    await mountAt('/productos/etiquetas?codigos=A')
    await settle()
    tap()
    await flush()
    await vi.advanceTimersByTimeAsync(2000)
    await flush()
    const result = root.querySelector('[data-etq-result]').textContent
    expect(result).toContain('No se guardó el trabajo')
    expect(result).toContain('Esa medida ya no se imprime. Elige otra.')
    expect(button('Volver a intentar')).toBeFalsy()
    expect(button('Ver trabajo')).toBeFalsy()
    expect(button('Descargar etiquetas')).toBeFalsy()
    // The server's «no» is not asked again, and the labels printed once.
    expect(calls.filter(([m]) => m === 'print_labels')).toHaveLength(1)
    expect(etq.printHtml).toHaveBeenCalledTimes(1)
    expect(calls.some(([m]) => m === 'mark')).toBe(false)
  })

  it('a lost answer goes again on its own with the same request_key', async () => {
    let lost = true
    answers.print_labels = () => {
      if (lost) {
        lost = false
        throw new TypeError('Failed to fetch')
      }
      return { job: { ...JOB, name: 'LPJ-9' } }
    }
    await mountAt('/productos/etiquetas?codigos=A')
    await settle()
    tap()
    await flush()
    expect(root.querySelector('[data-etq-result]')).toBeFalsy()
    await vi.advanceTimersByTimeAsync(1500)
    await flush()
    const keys = calls
      .filter(([m]) => m === 'print_labels')
      .map(([, a]) => a.request_key)
    expect(keys).toHaveLength(2)
    expect(keys[1]).toBe(keys[0])
    expect(lastCall('mark')).toMatchObject({ job: 'LPJ-9', outcome: 'printed' })
    expect(root.querySelector('[data-etq-result]').textContent).toContain(
      'Enviada a la impresora',
    )
  })

  it('an answer still lost after its resend offers «Volver a intentar» with the same request_key', async () => {
    let lost = true
    answers.print_labels = () => {
      if (lost) throw new TypeError('Failed to fetch')
      return { job: { ...JOB, name: 'LPJ-9' } }
    }
    await mountAt('/productos/etiquetas?codigos=A')
    await settle()
    tap()
    await flush()
    await vi.advanceTimersByTimeAsync(1500)
    await flush()
    const result = root.querySelector('[data-etq-result]').textContent
    // The server may have recorded it: the chip does not say it did not.
    expect(result).toContain('No se confirmó el trabajo')
    expect(result).toContain('Sin conexión')
    const first = lastCall('print_labels').request_key
    lost = false
    button('Volver a intentar').click()
    await flush()
    const keys = calls
      .filter(([m]) => m === 'print_labels')
      .map(([, a]) => a.request_key)
    expect(keys).toEqual([first, first, first])
    expect(etq.printHtml).toHaveBeenCalledTimes(1)
    expect(lastCall('mark')).toMatchObject({ job: 'LPJ-9', outcome: 'printed' })
  })

  it('a job opens its print at the tap from its own read', async () => {
    answers.job = (args) => ({
      ...JOB,
      rows: [ROWS.A],
      preview: '<html></html>',
      problem: '',
      can_reprint: true,
      desk_url: '',
      print_html: args.printable ? '<html>job whole</html>' : '',
    })
    answers.mark = () => new Promise(() => {})
    await mountAt('/productos/etiquetas/trabajo/LPJ-2026-00013')
    expect(lastCall('job')).toMatchObject({ printable: 1 })
    button('Volver a imprimir').click()
    expect(etq.printHtml).toHaveBeenCalledWith('<html>job whole</html>')
    await flush()
    expect(calls.some(([m]) => m === 'reprint')).toBe(false)
    expect(lastCall('mark')).toMatchObject({
      job: 'LPJ-2026-00013',
      outcome: 'printed',
    })
  })
})

describe('Etiquetas › straight to the label printer', () => {
  beforeEach(() => {
    qzClient.listQzPrinters.mockClear()
    qzClient.printLabelPdfViaQz.mockReset()
    answers.print_labels = (args) => ({
      job: { ...JOB, name: 'LPJ-9', status: 'Rendered', label_count: 1 },
      ...(args.output === 'pdf'
        ? { pdf: 'JVBERi0x', filename: 'LPJ-9.pdf' }
        : { html: '<html><body>labels</body></html>' }),
    })
  })
  afterEach(() => chooseLabelPrinter(''))
  const line = () => root.querySelector('[data-etq-printer-line]').textContent
  // The sheet is its own chunk: it shows once its import resolves (a cold
  // import compiles the component first).
  function sheet(selector) {
    return vi.waitFor(
      () => {
        const found = document.body.querySelector(selector)
        if (!found) throw new Error(`no ${selector} yet`)
        return found
      },
      { timeout: 5000, interval: 20 },
    )
  }

  it('picks this computer’s printer from the ones Muelle QZ sees', async () => {
    await mountAt('/productos/etiquetas?codigos=A')
    // With no printer chosen the line is the choice alone, no sentence.
    expect(line().trim()).toBe('Elegir impresora')
    button('Elegir impresora').click()
    const printers = await sheet('[data-etq-printer="M110S"]')
    const list = document.body.querySelector('[data-etq-printers]')
    expect(list.textContent).toContain('Diálogo del navegador')
    expect(list.textContent).toContain('EPSON-TM-T20IIIL')
    printers.click()
    await flush()
    expect(localStorage.getItem('muelle:etiquetas:impresora')).toBe('M110S')
    expect(
      root.querySelector('[data-etq-printer-line] p').textContent.trim(),
    ).toBe('M110S')
    expect(button('Cambiar')).toBeTruthy()
  })

  it('prints the PDF on it with no dialog and says where it went', async () => {
    chooseLabelPrinter('M110S')
    await mountAt('/productos/etiquetas?codigos=A')
    root.querySelector('[data-etq-print] button').click()
    await flush()
    expect(lastCall('print_labels').output).toBe('pdf')
    expect(qzClient.printLabelPdfViaQz).toHaveBeenCalledWith('JVBERi0x', {
      printerName: 'M110S',
      widthMm: 50,
      heightMm: 30,
      jobName: 'Cambios de precio',
    })
    expect(etq.printHtml).not.toHaveBeenCalled()
    expect(lastCall('mark')).toMatchObject({ job: 'LPJ-9', outcome: 'printed' })
    const result = root.querySelector('[data-etq-result]').textContent
    expect(result).toContain('Enviada a la impresora')
    expect(result).toContain('a «M110S»')
  })

  it('with Muelle QZ closed it marks the job and offers the dialog', async () => {
    // The QZ client's refusal (QzError): its code says why, its message is
    // already in the worker's words.
    qzClient.printLabelPdfViaQz.mockRejectedValueOnce(
      Object.assign(new Error('Muelle QZ no está abierto en este equipo.'), {
        code: 'qz_unavailable',
      }),
    )
    chooseLabelPrinter('M110S')
    await mountAt('/productos/etiquetas?codigos=A')
    root.querySelector('[data-etq-print] button').click()
    await flush()
    expect(lastCall('mark')).toMatchObject({
      outcome: 'failed',
      error:
        'Muelle QZ no está abierto en este equipo. Ábrelo y vuelve a intentar, o imprime con el diálogo.',
    })
    expect(root.querySelector('[data-etq-result]').textContent).toContain(
      'No se imprimió',
    )
    expect(button('Volver a intentar')).toBeTruthy()
    root.querySelector('[data-etq-dialog]').click()
    await flush()
    expect(lastCall('reprint')).toMatchObject({ job: 'LPJ-9' })
    expect(etq.printHtml).toHaveBeenCalledWith('<html>again</html>')
  })

  it('a retry goes to the printer again', async () => {
    qzClient.printLabelPdfViaQz.mockRejectedValueOnce(new Error('boom'))
    answers.reprint = { job: { ...JOB, status: 'Rendered' }, pdf: 'JVBERi0y' }
    chooseLabelPrinter('M110S')
    await mountAt('/productos/etiquetas?codigos=A')
    root.querySelector('[data-etq-print] button').click()
    await flush()
    button('Volver a intentar').click()
    await flush()
    expect(lastCall('reprint')).toMatchObject({ job: 'LPJ-9', output: 'pdf' })
    expect(qzClient.printLabelPdfViaQz).toHaveBeenLastCalledWith(
      'JVBERi0y',
      expect.objectContaining({ printerName: 'M110S' }),
    )
    expect(root.querySelector('[data-etq-result]').textContent).toContain(
      'Enviada a la impresora',
    )
  })

  it('a computer without Muelle QZ says how to get it', async () => {
    qzClient.listQzPrinters.mockRejectedValueOnce(
      new Error('QZ Tray is not available.'),
    )
    answers['doco.docoutils.printing.bundles.get_bundle_info'] = {
      available: true,
      platforms: { win: { present: true }, linux: { present: false } },
    }
    await mountAt('/productos/etiquetas?codigos=A')
    button('Elegir impresora').click()
    await sheet('[data-etq-qz-installer]')
    const missing = document.body.querySelector('[data-etq-qz-missing]')
    expect(missing.textContent).toContain('necesita Muelle QZ abierto')
    expect(
      missing
        .querySelector('[data-etq-qz-installer="win"]')
        .getAttribute('href'),
    ).toBe(
      '/api/method/doco.docoutils.printing.bundles.download_bundle?platform=win',
    )
    expect(missing.querySelector('[data-etq-qz-installer="linux"]')).toBeNull()
  })
})

describe('Etiquetas › the label and its design', () => {
  it('pages through the products, a tap shows a row’s label and renames it for this print', async () => {
    await mountAt('/productos/etiquetas?codigos=A,B')
    await settle()
    const pager = () => root.querySelector('[data-etq-pager]').textContent
    expect(pager()).toContain('1 de 2')
    root
      .querySelector(
        '[aria-label="Funda sin precio: ver su etiqueta y editarla"]',
      )
      .click()
    await flush()
    expect(pager()).toContain('2 de 2')
    // The foot counts the copies; the label itself names the product.
    const foot = root.querySelector('[data-etq-preview] [data-etq-caption]')
    expect(foot.textContent.trim()).toBe('1 copia')
    const name = root.querySelector('[aria-label="Nombre en la etiqueta de B"]')
    type(name, 'Funda azul A14', 'change')
    await flush()
    expect(text()).toContain('el producto se sigue llamando «Funda sin precio»')
    expect(button('Volver al nombre')).toBeTruthy()
    await settle()
    expect(
      JSON.parse(lastCall('preview').rows).map((r) => r.item_name),
    ).toEqual(['Cargador rápido', 'Funda azul A14'])
    root.querySelector('[data-etq-print] button').click()
    await flush()
    expect(
      JSON.parse(lastCall('print_labels').rows).map((r) => r.item_name),
    ).toEqual(['Cargador rápido', 'Funda azul A14'])
  })

  it('switching a part off redraws the label without it and prints it so', async () => {
    await mountAt('/productos/etiquetas?codigos=A')
    await vi.waitFor(
      () => expect(root.querySelector('[data-etq-part="qr"]')).toBeTruthy(),
      { timeout: 3000 },
    )
    const qr = () => root.querySelector('[data-etq-part="qr"] [role="switch"]')
    expect(qr().getAttribute('aria-checked')).toBe('true')
    expect(text()).toContain('Se escanea en caja')
    qr().click()
    await settle()
    expect(qr().getAttribute('aria-checked')).toBe('false')
    const drawn = JSON.parse(lastCall('preview').design)
    expect(drawn.parts).not.toContain('qr')
    expect(drawn.parts).toContain('name')
    // The next visit starts with the same design.
    expect(
      JSON.parse(localStorage.getItem('muelle:etiquetas:diseno')).parts,
    ).toEqual(drawn.parts)
    root.querySelector('[data-etq-print] button').click()
    await flush()
    expect(JSON.parse(lastCall('print_labels').design).parts).toEqual(
      drawn.parts,
    )
  })

  it('a measure the worker types says why until it prints, then draws and prints at it', async () => {
    await mountAt('/productos/etiquetas?codigos=A')
    await vi.waitFor(
      () => expect(root.querySelector('[data-etq-otra-medida]')).toBeTruthy(),
      { timeout: 3000 },
    )
    root.querySelector('[data-etq-otra-medida]').click()
    await flush()
    const form = root.querySelector('[data-etq-medida-form]')
    const width = form.querySelector('[aria-label^="Ancho"]')
    const height = form.querySelector('[aria-label^="Alto"]')
    type(width, '5')
    type(height, '29')
    await flush()
    expect(root.querySelector('[data-etq-medida-why]').textContent).toContain(
      'Cada lado va de 10 a 300 mm.',
    )
    expect(button('Usar').disabled).toBe(true)
    type(width, '62')
    await flush()
    expect(button('Usar').disabled).toBe(false)
    form.dispatchEvent(new Event('submit', { cancelable: true }))
    await settle()
    expect(lastCall('preview').layout).toBe('custom:62x29')
    expect(text()).toContain('Medida · 62 × 29 mm')
    expect(localStorage.getItem('muelle:etiquetas:plantilla')).toBe(
      'custom:62x29',
    )
    expect(
      JSON.parse(localStorage.getItem('muelle:etiquetas:medidas')),
    ).toEqual(['custom:62x29'])
    root.querySelector('[data-etq-print] button').click()
    await flush()
    expect(lastCall('print_labels').layout).toBe('custom:62x29')
  })

  it('pasted codes come in with their copies', async () => {
    await mountAt('/productos/etiquetas')
    button('Pegar códigos').click()
    await vi.waitFor(
      () => expect(document.querySelector('[data-etq-pegar]')).toBeTruthy(),
      { timeout: 3000 },
    )
    type(document.querySelector('[data-etq-pegar]'), 'A 3\nB')
    await flush()
    expect(document.body.textContent).toContain('2 códigos, 4 etiquetas.')
    sheetButton('Agregar 2 códigos').click()
    await flush()
    expect(JSON.parse(lastCall('rows').items)).toEqual([
      { code: 'A', qty: 3 },
      { code: 'B', qty: 1 },
    ])
    expect(button('Imprimir 4 etiquetas')).toBeTruthy()
  })

  it('a product with serials gives way to the pieces picked, one label each', async () => {
    await mountAt('/productos/etiquetas?codigos=C')
    const serie = () => root.querySelector('[data-etq-part="sn"]')?.textContent
    await vi.waitFor(() =>
      expect(serie()).toContain(
        'Para que salga, elige las piezas por serie en la lista.',
      ),
    )
    root
      .querySelector('[aria-label="Teléfono A14: ver su etiqueta y editarla"]')
      .click()
    await flush()
    button('Elegir piezas por serie').click()
    await vi.waitFor(
      () => expect(sheetButton('Agregar 2 etiquetas')).toBeTruthy(),
      { timeout: 3000 },
    )
    expect(lastCall('candidates')).toMatchObject({
      kind: 'piezas',
      query: 'C',
    })
    sheetButton('Agregar 2 etiquetas').click()
    await flush()
    const rows = [...root.querySelectorAll('[data-etq-row]')]
    expect(rows.map((row) => row.textContent)).toEqual([
      expect.stringContaining('Serie S1'),
      expect.stringContaining('Serie S2'),
    ])
    expect(text()).toContain('1 pieza')
    expect(button('Imprimir 2 etiquetas')).toBeTruthy()
    expect(serie()).toContain('La serie o el IMEI de cada pieza')
  })

  it('a PDF records the job and is saved on a computer', async () => {
    answers.print_labels = (args) => ({
      job: { ...JOB, name: 'LPJ-10', status: 'Rendered', label_count: 1 },
      pdf: btoa('%PDF-1.4'),
      filename: 'LPJ-10.pdf',
      output: args.output,
    })
    await mountAt('/productos/etiquetas?codigos=A')
    const saved = await saving(async () => {
      root.querySelector('[data-etq-pdf]').click()
      await flush()
    })
    expect(lastCall('print_labels')).toMatchObject({
      layout: 'preset:medium',
      output: 'pdf',
    })
    expect(saved.clicks).toBe(1)
    const result = root.querySelector('[data-etq-result]').textContent
    expect(result).toContain('PDF guardado')
    expect(result).toContain('1 etiqueta, una por página.')
    expect(etq.printHtml).not.toHaveBeenCalled()
  })
})

describe('Etiquetas › on a phone', () => {
  const scrolled = () => scrollWithin.mock.calls
  beforeEach(() => {
    window.innerWidth = 412
    window.dispatchEvent(new Event('resize'))
    scrollWithin.mockClear()
  })
  afterEach(() => {
    window.innerWidth = 1024
    window.dispatchEvent(new Event('resize'))
  })
  const preview = () => root.querySelector('[data-etq-preview]')
  const search = () => root.querySelector('[data-etq-search]')

  it('the design line says the parts in short instead of cutting them', async () => {
    await mountAt('/productos/etiquetas?codigos=A')
    await settle()
    const parts = root.querySelector('[data-etq-layout-parts]')
    expect(parts.textContent.trim()).toBe('Tienda, Nombre, Precio y 4 más')
    expect(parts.className).not.toContain('truncate')
  })

  it('focusing and typing in the search leave the label and the field in place', async () => {
    answers.candidates = (args) =>
      args.query ? { rows: [ROWS.A] } : { rows: [ROWS.B] }
    await mountAt('/productos/etiquetas')
    await settle()
    const scroller = root.querySelector('[data-etiquetas]')
    const before = scroller.scrollTop
    scrollWithin.mockClear()
    search().dispatchEvent(new Event('focus'))
    await flush()
    // Focus alone neither hides the label nor scrolls anything: the field
    // stays under the thumb that tapped it, the results open below it.
    expect(preview().style.display).not.toBe('none')
    expect(root.querySelector('[data-etq-results]')).toBeTruthy()
    expect(
      preview().compareDocumentPosition(
        root.querySelector('[data-etq-results]'),
      ) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    type(search(), 'Fu')
    await vi.advanceTimersByTimeAsync(300)
    await flush()
    expect(preview().style.display).not.toBe('none')
    expect(scrolled()).toEqual([])
    expect(scroller.scrollTop).toBe(before)
    button('Cargador rápido', root.querySelector('[data-etq-results]')).click()
    await flush()
    expect(preview().style.display).not.toBe('none')
  })

  it('opens at the top: the products it opens with do not scroll the page', async () => {
    await mountAt('/productos/etiquetas?codigos=A,B')
    await settle()
    expect(root.querySelectorAll('[data-etq-row]').length).toBe(2)
    expect(scrolled().filter(([el]) => el.matches('[data-etq-row]'))).toEqual(
      [],
    )
    expect(root.querySelector('[data-etiquetas]').scrollTop).toBe(0)
  })

  it('a product just added sits just above the print bar, clear of the header', async () => {
    answers.candidates = (args) =>
      args.query ? { rows: [ROWS.B] } : { rows: [] }
    await mountAt('/productos/etiquetas?codigos=A')
    const scroller = root.querySelector('[data-etiquetas]')
    expect(scroller.style.getPropertyValue('--etq-bar')).toMatch(/^\d+px$/)
    expect(scroller.style.getPropertyValue('--etq-head')).toMatch(/^\d+px$/)
    search().dispatchEvent(new Event('focus'))
    type(search(), 'Funda')
    await vi.advanceTimersByTimeAsync(300)
    await flush()
    button('Funda', root.querySelector('[data-etq-results]')).click()
    await flush()
    const rows = [...root.querySelectorAll('[data-etq-row]')]
    expect(rows.length).toBe(2)
    const row = rows.find((el) => el.dataset.etqKey === etq.rowKey(ROWS.B))
    // The scroller pads its scroll by the bar and the header, so a row
    // brought into sight from any scroll position stops clear of both.
    expect(scroller.style.scrollPaddingBottom).toBe(
      scroller.style.getPropertyValue('--etq-bar'),
    )
    expect(scroller.style.scrollPaddingTop).toBe(
      scroller.style.getPropertyValue('--etq-head'),
    )
    await settle()
    expect(scrolled().map(([el]) => el)).toContain(row)
    expect(scrolled().find(([el]) => el === row)[1].block).toBe('end')
  })

  it('a pick moves the page once, as it lands: the drawing does not move it', async () => {
    answers.candidates = (args) =>
      args.query ? { rows: [ROWS.B] } : { rows: [] }
    const drawing = []
    const draw = answers.preview
    answers.preview = (args) =>
      new Promise((resolve) => drawing.push(() => resolve(draw(args))))
    await mountAt('/productos/etiquetas?codigos=A')
    await settle()
    drawing.splice(0).forEach((done) => done())
    await flush()
    search().dispatchEvent(new Event('focus'))
    type(search(), 'Funda')
    await vi.advanceTimersByTimeAsync(300)
    await flush()
    button('Funda', root.querySelector('[data-etq-results]')).click()
    await settle()
    // Asked for the drawing, not answered: the row is already in sight.
    expect(drawing.length).toBe(1)
    const rowsScrolled = () =>
      scrolled().filter(([el]) => el.matches('[data-etq-row]'))
    expect(rowsScrolled().length).toBe(1)
    expect(rowsScrolled()[0][0].dataset.etqKey).toBe(etq.rowKey(ROWS.B))
    // The drawing lands: nothing it brings pushed the row away, so the page
    // stays (a row that cannot be measured is not moved twice).
    drawing.splice(0).forEach((done) => done())
    await flush()
    await flush()
    expect(rowsScrolled().length).toBe(1)
  })

  it('a row already in sight is not scrolled; one under the print bar is', async () => {
    answers.candidates = (args) =>
      args.query ? { rows: [ROWS.B] } : { rows: [] }
    await mountAt('/productos/etiquetas?codigos=A')
    await settle()
    const scroller = root.querySelector('[data-etiquetas]')
    const rect = (top, bottom) => () => ({ top, bottom, height: bottom - top })
    scroller.getBoundingClientRect = rect(0, 800)
    const pick = async () => {
      search().dispatchEvent(new Event('focus'))
      type(search(), 'Funda')
      await vi.advanceTimersByTimeAsync(300)
      await flush()
      button('Funda', root.querySelector('[data-etq-results]')).click()
      await settle()
    }
    const rowsScrolled = () =>
      scrolled().filter(([el]) => el.matches('[data-etq-row]'))
    const proto = Element.prototype.getBoundingClientRect
    try {
      Element.prototype.getBoundingClientRect = rect(300, 360)
      await pick()
      expect(rowsScrolled()).toEqual([])
      Element.prototype.getBoundingClientRect = rect(900, 960)
      await pick()
      expect(rowsScrolled().length).toBeGreaterThan(0)
      expect(rowsScrolled()[0][1].block).toBe('end')
    } finally {
      Element.prototype.getBoundingClientRect = proto
    }
  })

  it('the stage never shows the sample under the product just picked', async () => {
    answers.candidates = (args) =>
      args.query ? { rows: [ROWS.B] } : { rows: [] }
    const drawing = []
    answers.preview = (args) => {
      const rows = JSON.parse(args.rows || '[]')
      const html = rows.length
        ? `<html><head></head><body>${rows.map((r) => `<div class="doco-label">${r.item_name}</div>`).join('')}</body></html>`
        : '<html><head></head><body><div class="doco-label">Producto de ejemplo</div></body></html>'
      const answer = {
        html,
        shown: rows.length || 1,
        size: sizeOf(args.layout),
        fit: { dropped: [], text: '', notes: [] },
        warnings: [],
      }
      return new Promise((resolve) => drawing.push(() => resolve(answer)))
    }
    await mountAt('/productos/etiquetas')
    await settle()
    drawing.splice(0).forEach((done) => done())
    await flush()
    const stage = () =>
      root.querySelector('[data-etq-preview] [data-etq-stage]')
    const frame = () => stage().querySelector('iframe')
    const caption = () =>
      stage().querySelector('[data-etq-caption]')?.textContent.trim() || ''
    expect(frame().getAttribute('srcdoc')).toContain('Producto de ejemplo')
    // The sample shows itself: no caption in the stage's foot, and nothing
    // under the stage waits for one.
    expect(caption()).toBe('')
    for (const el of root.querySelectorAll('[data-etq-caption]'))
      expect(stage().contains(el)).toBe(true)
    search().dispatchEvent(new Event('focus'))
    type(search(), 'Funda')
    await vi.advanceTimersByTimeAsync(300)
    await flush()
    button('Funda', root.querySelector('[data-etq-results]')).click()
    await flush()
    // The stage's foot holds the product's copies while it draws it.
    expect(caption()).toBe('1 copia')
    for (const el of root.querySelectorAll('[data-etq-caption]'))
      expect(stage().contains(el)).toBe(true)
    expect(frame()).toBeNull()
    expect(stage().textContent).toContain('Dibujando las etiquetas…')
    await settle()
    drawing.splice(0).forEach((done) => done())
    await flush()
    expect(frame().getAttribute('srcdoc')).toContain(ROWS.B.item_name)
    expect(frame().getAttribute('srcdoc')).not.toContain('Producto de ejemplo')
  })

  it('while the search runs it says «Buscando…», and «ninguno» only after it answered', async () => {
    let answer
    answers.candidates = (args) =>
      args.query ? new Promise((resolve) => (answer = resolve)) : { rows: [] }
    await mountAt('/productos/etiquetas')
    const results = () => root.querySelector('[data-etq-results]')
    search().dispatchEvent(new Event('focus'))
    type(search(), 'zz')
    await flush()
    // Debounce pending: no verdict yet.
    expect(results().querySelector('[data-etq-searching]')).toBeTruthy()
    expect(results().textContent).not.toContain('Ningún producto')
    await vi.advanceTimersByTimeAsync(300)
    await flush()
    // Asked, not answered.
    expect(results().querySelector('[data-etq-searching]')).toBeTruthy()
    expect(results().textContent).not.toContain('Ningún producto')
    answer({ rows: [] })
    await flush()
    expect(results().querySelector('[data-etq-searching]')).toBeNull()
    expect(results().textContent).toContain('Ningún producto se llama así')
    // A new letter: back to searching until its answer.
    type(search(), 'zzz')
    await flush()
    expect(results().textContent).not.toContain('Ningún producto')
    expect(results().querySelector('[data-etq-searching]')).toBeTruthy()
  })

  it('a document that replaces the list does not jump to its first row', async () => {
    answers.rows = () => ({
      rows: [ROWS.A, ROWS.C],
      unknown: [],
      source: { doctype: 'Purchase Receipt', name: 'PR-1', title: 'PR-1' },
    })
    await mountAt('/productos/etiquetas?desde=Purchase%20Receipt:PR-1')
    expect(root.querySelectorAll('[data-etq-row]').length).toBe(2)
    expect(scrolled().filter(([el]) => el.matches('[data-etq-row]'))).toEqual(
      [],
    )
  })
})

describe('Etiquetas › on a computer (unchanged)', () => {
  it('the label stays in place while searching and nothing scrolls', async () => {
    scrollWithin.mockClear()
    await mountAt('/productos/etiquetas?codigos=A')
    const search = root.querySelector('[data-etq-search]')
    search.dispatchEvent(new Event('focus'))
    await flush()
    expect(root.querySelector('[data-etq-preview]').style.display).not.toBe(
      'none',
    )
    expect(root.querySelector('[data-etq-layout]')).toBeNull()
    expect(
      scrollWithin.mock.calls.filter(([el]) => el.matches('[data-etq-search]')),
    ).toEqual([])
  })
})

describe('Etiquetas › Trabajos', () => {
  it('lists the jobs with their state and filters the ones that did not print', async () => {
    await mountAt('/productos/etiquetas?vista=trabajos')
    // «Trabajos» loads with its own chunk.
    await vi.waitFor(() => expect(text()).toContain('Cambios de precio'), {
      timeout: 3000,
    })
    expect(text()).toContain('No se imprimió')
    expect(text()).toContain('Lupe R.')
    button('No se imprimieron').click()
    await flush()
    await flush()
    const last = calls.filter(([m]) => m === 'jobs').at(-1)[1]
    expect(last).toMatchObject({ status: 'Failed', mine: 0 })
  })
})

describe('Etiquetas › a job', () => {
  it('shows why it failed and reprints it', async () => {
    await mountAt('/productos/etiquetas/trabajo/LPJ-2026-00013')
    expect(text()).toContain('No se imprimió')
    expect(text()).toContain('El navegador bloqueó la impresión.')
    expect(text()).toContain('Góndola · 100 × 60 mm')
    button('Volver a imprimir').click()
    await flush()
    expect(
      calls.some(([m, a]) => m === 'reprint' && a.job === 'LPJ-2026-00013'),
    ).toBe(true)
    expect(etq.printHtml).toHaveBeenCalledWith('<html>again</html>')
    expect(calls.find(([m]) => m === 'mark')[1]).toMatchObject({
      outcome: 'printed',
    })
    expect(text()).toContain('Enviada a la impresora')
  })
})

describe('a record’s tags', () => {
  it('point a document with products to the labels that print', async () => {
    const router = await mountAt('/productos')
    const sheet = (doctype) => {
      const host = document.createElement('div')
      document.body.appendChild(host)
      const view = createApp({
        render: () =>
          h(TagSheet, {
            open: true,
            doctype,
            name: 'PINV-1',
            tags: ['38x35mm'],
          }),
      })
      view.use(router)
      view.mount(host)
      return { view, host }
    }
    const invoice = sheet('Purchase Invoice')
    await flush()
    const door = document.querySelector('[data-testid="tag-sheet-labels"] a')
    expect(door.textContent).toContain('Imprimir etiquetas')
    expect(door.getAttribute('href')).toBe(
      '/crm/productos/etiquetas?desde=Purchase+Invoice%3APINV-1',
    )
    invoice.view.unmount()
    invoice.host.remove()
    const sale = sheet('Sales Invoice')
    await flush()
    expect(
      document.querySelector('[data-testid="tag-sheet-labels"]'),
    ).toBeNull()
    sale.view.unmount()
    sale.host.remove()
  })
})
