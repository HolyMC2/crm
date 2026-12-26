// Precios (Productos › Precios): what the worker sees when a receipt opens
// it, what typing a price, «Sigue igual» and «Guardar» send, and that
// «Guardar» answers at the tap while its save runs behind.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { RouterView, createMemoryHistory, createRouter } from 'vue-router'

import Precios from '@/pages/Precios.vue'
import { importDrafts, reviewEntries } from '@/composables/usePrecios'

vi.mock('frappe-ui', async () =>
  (await import('./helpers/frappeUi.js')).frappeUi([
    'Button',
    'call',
    'createResource',
    'toast',
  ]),
)

const LIST = 'Menudeo'
const cell = (over = {}) => ({
  price_list: LIST,
  rate: 350,
  revision: 'r'.repeat(64),
  can_write: true,
  requires_ack: false,
  warning_percent: 30,
  uom: 'Pieza',
  currency: 'MXN',
  ...over,
})
const ROWS = {
  A: {
    item_code: 'A',
    item_name: 'Pantalla Moto G15',
    stock_uom: 'Pieza',
    uoms: { Pieza: 1 },
    stock: 4,
    prices: { [LIST]: cell() },
    cost: { new: 200, at_price: 160, change_pct: 25, last: 200, spark: [] },
    line: { qty: 4, uom: 'Pieza', lines: 1, kind: 'compra', cost: 200 },
    signal: 'costo-subio',
  },
  B: {
    item_code: 'B',
    item_name: 'Mica 9H',
    stock_uom: 'Pieza',
    uoms: { Pieza: 1 },
    stock: 20,
    prices: { [LIST]: cell({ rate: 80, revision: 'b'.repeat(64) }) },
    cost: { new: 30, at_price: 30, change_pct: 0, last: 30, spark: [] },
    line: { qty: 20, uom: 'Pieza', lines: 1, kind: 'compra', cost: 30 },
    signal: '',
  },
}

let app
let root
let calls
let answers

function stubApi() {
  calls = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url, init) => {
      const method = String(url).split('doco.workspaces.precios.')[1]
      const args = JSON.parse(init?.body || '{}')
      calls.push([method, args])
      const answer = answers[method]
      const message = await (typeof answer === 'function'
        ? answer(args)
        : answer)
      // { status, body }: the server answered with an error
      if (message?.status)
        return {
          ok: false,
          status: message.status,
          json: async () => message.body,
        }
      return { ok: true, json: async () => ({ message }) }
    }),
  )
}

async function flush() {
  for (let i = 0; i < 10; i++) {
    await Promise.resolve()
    await nextTick()
  }
  await new Promise((resolve) => setTimeout(resolve, 0))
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
      { path: '/productos/precios', name: 'Precios', component: Precios },
      {
        path: '/productos/etiquetas',
        name: 'Etiquetas',
        component: { render: () => null },
      },
      {
        path: '/productos/:item',
        name: 'Producto',
        component: { render: () => null },
      },
      { path: '/:rest(.*)*', component: { render: () => null } },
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

// A sheet is its own chunk: the first open waits for its import, which a loaded host
// stretches past any fixed budget. Wait for the condition.
async function waitFor(check) {
  await vi.waitFor(() => {
    if (!check()) throw new Error('the sheet never showed')
  })
  await flush()
}

const text = () => document.body.textContent.replace(/\s+/g, ' ')
const button = (label) =>
  [...document.body.querySelectorAll('button')].find((b) =>
    b.textContent.replace(/\s+/g, ' ').trim().includes(label),
  )
const priceInput = (code) =>
  root.querySelector(
    `[data-precio-row="${code}"] [data-precio-input="${LIST}"]`,
  )
async function type(input, value) {
  input.value = value
  input.dispatchEvent(new Event('input'))
  await flush()
}

beforeEach(() => {
  sessionStorage.clear()
  localStorage.clear()
  answers = {
    bootstrap: {
      enabled: true,
      today: '2026-10-30',
      default_price_list: LIST,
      price_lists: [{ name: LIST, currency: 'MXN' }],
      price_setup: null,
      cost_visible: true,
      can_write: true,
      cost_moved_pct: 2,
      views: ['costo', 'sin-precio', 'recientes', 'todos'],
      sources: ['Purchase Receipt'],
      page: 30,
    },
    counts: { costo: 1, 'sin-precio': 0, recientes: 0 },
    rows: (args) => {
      const codes = args.doctype
        ? ['A', 'B']
        : args.items
          ? JSON.parse(args.items)
          : ['A']
      return {
        rows: codes.map((code) => ROWS[code]).filter(Boolean),
        total: codes.length,
        start: 0,
        more: false,
        price_list: LIST,
        source: args.doctype
          ? {
              doctype: args.doctype,
              name: args.name,
              kind: 'compra',
              party: 'Refacciones del Norte',
              date: '2026-10-28',
              docstatus: 1,
              products: 2,
            }
          : null,
        unknown: [],
      }
    },
    save: (args) => {
      const changes = JSON.parse(args.changes)
      const keep = JSON.parse(args.keep)
      // The saved products' rows as the server reads them after the save.
      const saved = (entry) => {
        const row = ROWS[entry.item]
        const prices = { ...row.prices }
        for (const [list, rate] of Object.entries(entry.prices))
          prices[list] = { ...prices[list], rate, revision: 's'.repeat(64) }
        return { ...row, line: null, prices, signal: '' }
      }
      return {
        results: [
          ...changes.map((entry) => ({
            item: entry.item,
            ok: true,
            updated: 1,
            inserted: 0,
          })),
          ...keep.map((code) => ({ item: code, ok: true, kept: true })),
        ],
        saved: changes.length,
        kept: keep.length,
        failed: 0,
        rows: [
          ...changes.map(saved),
          ...keep.map((code) => ({ ...ROWS[code], signal: '' })),
        ],
        counts: { costo: 0, 'sin-precio': 0, recientes: 1 },
      }
    },
  }
  stubApi()
})
afterEach(() => {
  app?.unmount()
  root?.remove()
  document.body.innerHTML = ''
  vi.unstubAllGlobals()
})

describe('Precios from a receipt', () => {
  it('lists its products with why each asks for a decision', async () => {
    await mountAt(
      '/productos/precios?desde=Purchase%20Receipt:MAT-PRE-7&return_to=/crm/documentos/x&return_label=Recepción',
    )
    const rows = calls.find(([method]) => method === 'rows')[1]
    expect(rows).toMatchObject({
      doctype: 'Purchase Receipt',
      name: 'MAT-PRE-7',
      price_list: LIST,
    })
    expect(text()).toContain('Recepción de Refacciones del Norte')
    expect(text()).toContain('Pantalla Moto G15')
    expect(text()).toContain('Costo subió 25 %')
    // The receipt's cost per piece against the cost when the price was set.
    expect(text()).toMatch(
      /Costo aquí \S*\$200\.00 · al poner el precio \S*\$160\.00/,
    )
    expect(text()).not.toContain('MAT-PRE-7')
  })

  it('offers the price that keeps the margin, and saves it with the revision it was read at', async () => {
    await mountAt(
      '/productos/precios?desde=Purchase%20Receipt:MAT-PRE-7&return_to=/crm/documentos/x',
    )
    button('Mantener margen').click()
    await flush()
    expect(priceInput('A').value).toBe('437.5')
    expect(text()).toContain('1 precio nuevo')
    button('Revisar y guardar').click()
    await waitFor(() => button('Guardar 1 cambio'))
    expect(text()).toMatch(/\$350\.00 · ▲ 25 %/)
    button('Guardar 1 cambio').click()
    await flush()
    const save = calls.find(([method]) => method === 'save')[1]
    expect(JSON.parse(save.changes)).toEqual([
      {
        item: 'A',
        prices: { [LIST]: 437.5 },
        expected: { [LIST]: 'r'.repeat(64) },
        acknowledged: [],
      },
    ])
    expect(save.request_id).toBeTruthy()
    expect(text()).toContain('Guardé el precio de 1 producto')
    expect(text()).toContain('Imprimir etiquetas de los cambiados')
    expect(text()).toContain('Volver a Recepción')
  })

  it('asks for an OK on a large change before it saves', async () => {
    await mountAt('/productos/precios?desde=Purchase%20Receipt:MAT-PRE-7')
    await type(priceInput('B'), '200')
    expect(text()).toContain('Es un cambio grande (150 %). Lo revisé.')
    button('Revisar y guardar').click()
    await waitFor(() => button('Guardar 1 cambio'))
    expect(button('Guardar 1 cambio').disabled).toBe(true)
    const ok = [
      ...document.body.querySelectorAll(
        '[data-precios-revision] input[type=checkbox]',
      ),
    ][0]
    ok.click()
    await flush()
    expect(button('Guardar 1 cambio').disabled).toBe(false)
  })

  it('confirms «Sigue igual» without a price', async () => {
    await mountAt('/productos/precios?desde=Purchase%20Receipt:MAT-PRE-7')
    root.querySelector('[data-precio-row="A"] footer button').click()
    await flush()
    expect(text()).toContain('1 sigue igual')
    button('Revisar y guardar').click()
    await waitFor(() => button('Guardar 1 cambio'))
    button('Guardar 1 cambio').click()
    await flush()
    const save = calls.find(([method]) => method === 'save')[1]
    expect(JSON.parse(save.changes)).toEqual([])
    expect(JSON.parse(save.keep)).toEqual(['A'])
    expect(text()).toContain('Confirmé 1 que sigue igual')
  })
})

describe('«Guardar» answers at the tap', () => {
  // The save's answer waits until the test lets it go.
  function holdSave() {
    let release
    const gate = new Promise((resolve) => (release = resolve))
    const answer = answers.save
    answers.save = (args) =>
      gate.then(() => (typeof answer === 'function' ? answer(args) : answer))
    return () => release()
  }
  async function saveA(value) {
    await type(priceInput('A'), value)
    button('Revisar y guardar').click()
    await waitFor(() => button('Guardar 1 cambio'))
    button('Guardar 1 cambio').click()
    await flush()
  }
  const row = (code) => root.querySelector(`[data-precio-row="${code}"]`)
  const rowButton = (code, label) =>
    [...row(code).querySelectorAll('button')].find((b) =>
      b.textContent.includes(label),
    )
  const saves = () => calls.filter(([method]) => method === 'save')

  it('shows «Listo» and the new price before the server answers, and reads nothing after', async () => {
    const release = holdSave()
    await mountAt('/productos/precios')
    expect(text()).toMatch(/Costo cambió\s*1/)
    const before = calls.length
    await saveA('420')
    expect(text()).toContain('Listo')
    expect(text()).toContain('Guardando el precio de 1 producto…')
    expect(row('A').textContent).toMatch(/Hoy \S*\$420\.00/)
    expect(row('A').querySelector('[data-precio-guardando]')).not.toBeNull()
    expect(priceInput('A').value).toBe('')
    expect(root.querySelector('[data-precios-pendientes]')).toBeNull()
    // Nothing on the row takes a tap it would ignore while it saves.
    expect(rowButton('A', 'Sigue igual').disabled).toBe(true)
    expect(rowButton('A', 'Mantener margen').disabled).toBe(true)
    release()
    await flush()
    expect(text()).toContain('Guardé el precio de 1 producto.')
    expect(row('A').querySelector('[data-precio-guardando]')).toBeNull()
    expect(row('A').textContent).toContain('Precio guardado.')
    expect(rowButton('A', 'Sigue igual').disabled).toBe(false)
    // The save's answer carries the row and the counts: no read after it.
    expect(calls.slice(before).map(([method]) => method)).toEqual(['save'])
    expect(saves()[0][1].price_list).toBe(LIST)
    expect(text()).toMatch(/Costo cambió\s*0/)
    // The next price on that product goes against the revision the save answered.
    await saveA('430')
    expect(JSON.parse(saves()[1][1].changes)[0].expected).toEqual({
      [LIST]: 's'.repeat(64),
    })
  })

  it('opens the labels once the save has answered', async () => {
    const release = holdSave()
    const router = await mountAt(
      '/productos/precios?desde=Purchase%20Receipt:MAT-PRE-7',
    )
    await saveA('420')
    document.querySelector('[data-precios-etiquetas]').click()
    await flush()
    expect(router.currentRoute.value.name).toBe('Precios')
    release()
    await flush()
    expect(router.currentRoute.value.name).toBe('Etiquetas')
  })

  it('a refused product comes back on its row with the reason and the draft', async () => {
    let release
    const gate = new Promise((resolve) => (release = resolve))
    answers.save = () =>
      gate.then(() => ({
        results: [
          {
            item: 'A',
            ok: false,
            kind: 'conflict',
            reason: 'Otro equipo cambió este precio.',
            prices: { [LIST]: cell({ rate: 390, revision: 'n'.repeat(64) }) },
          },
        ],
        saved: 0,
        kept: 0,
        failed: 1,
        rows: [],
        counts: { costo: 1, 'sin-precio': 0, recientes: 0 },
      }))
    await mountAt('/productos/precios?desde=Purchase%20Receipt:MAT-PRE-7')
    await saveA('420')
    expect(priceInput('A').value).toBe('')
    expect(text()).not.toContain('Revisar los que faltan')
    release()
    await flush()
    expect(text()).toContain('1 producto no se guardó')
    button('Revisar los que faltan').click()
    await flush()
    expect(row('A').textContent).toContain('Cambió en otro equipo.')
    expect(row('A').textContent).toContain('Otro equipo cambió este precio.')
    expect(row('A').textContent).toMatch(/Hoy \S*\$390\.00/)
    expect(priceInput('A').value).toBe('420')
    expect(text()).toContain('1 precio nuevo')
  })

  it('a refusal of an earlier save shows over the list while the sheet shows a later one', async () => {
    let release
    const gate = new Promise((resolve) => (release = resolve))
    const answer = answers.save
    answers.save = (args) =>
      saves().length === 1
        ? gate.then(() => ({
            results: [
              {
                item: 'A',
                ok: false,
                kind: 'conflict',
                reason: 'Otro equipo cambió este precio.',
                prices: {
                  [LIST]: cell({ rate: 390, revision: 'n'.repeat(64) }),
                },
              },
            ],
            saved: 0,
            kept: 0,
            failed: 1,
            rows: [],
            counts: { costo: 1, 'sin-precio': 0, recientes: 0 },
          }))
        : answer(args)
    await mountAt('/productos/precios?desde=Purchase%20Receipt:MAT-PRE-7')
    await saveA('420')
    await type(priceInput('B'), '90')
    button('Revisar y guardar').click()
    await waitFor(() => button('Guardar 1 cambio'))
    button('Guardar 1 cambio').click()
    await flush()
    expect(text()).toContain('Guardando el precio de 1 producto…')
    release()
    await flush()
    // The sheet tells the later save; the earlier one's refusal is over the list.
    expect(text()).toContain('Guardé el precio de 1 producto.')
    expect(text()).toContain('1 producto no se guardó.')
    button('Revisar los que faltan').click()
    await flush()
    expect(priceInput('A').value).toBe('420')
    expect(row('A').textContent).toContain('Otro equipo cambió este precio.')
  })

  it('a refusal of the whole save puts the drafts back with its reason', async () => {
    answers.save = {
      status: 417,
      body: {
        exc_type: 'ValidationError',
        _server_messages: JSON.stringify([
          JSON.stringify({ message: 'Guarda hasta 200 productos a la vez.' }),
        ]),
      },
    }
    const release = holdSave()
    await mountAt('/productos/precios?desde=Purchase%20Receipt:MAT-PRE-7')
    await saveA('420')
    expect(row('A').textContent).toMatch(/Hoy \S*\$420\.00/)
    release()
    await flush()
    expect(text()).toContain('Guarda hasta 200 productos a la vez.')
    expect(text()).toContain('Revisar y guardar')
    expect(priceInput('A').value).toBe('420')
    expect(row('A').textContent).toMatch(/Hoy \S*\$350\.00/)
    expect(row('A').querySelector('[data-precio-guardando]')).toBeNull()
    // A refusal is an answer: the next try is a new request.
    button('Guardar 1 cambio').click()
    await flush()
    expect(saves()[1][1].request_id).not.toBe(saves()[0][1].request_id)
  })

  it('a lost answer asks again with the same request id', async () => {
    const answer = answers.save
    answers.save = (args) =>
      saves().length === 1 ? { status: 502, body: {} } : answer(args)
    await mountAt('/productos/precios?desde=Purchase%20Receipt:MAT-PRE-7')
    await type(priceInput('A'), '420')
    button('Revisar y guardar').click()
    await waitFor(() => button('Guardar 1 cambio'))
    // The waits between resends run on a fake clock.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      button('Guardar 1 cambio').click()
      await vi.advanceTimersByTimeAsync(1100)
    } finally {
      vi.useRealTimers()
    }
    await flush()
    expect(saves()).toHaveLength(2)
    expect(saves()[1][1].request_id).toBe(saves()[0][1].request_id)
    expect(text()).toContain('Guardé el precio de 1 producto.')
    expect(row('A').textContent).toContain('Precio guardado.')
  })

  it('an answer that never comes puts the draft back, and «Guardar» resends the same id', async () => {
    answers.save = () => {
      throw new TypeError('Failed to fetch')
    }
    await mountAt('/productos/precios?desde=Purchase%20Receipt:MAT-PRE-7')
    await type(priceInput('A'), '420')
    button('Revisar y guardar').click()
    await waitFor(() => button('Guardar 1 cambio'))
    // The waits between resends run on a fake clock.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      button('Guardar 1 cambio').click()
      await vi.advanceTimersByTimeAsync(4100)
    } finally {
      vi.useRealTimers()
    }
    await flush()
    expect(saves()).toHaveLength(3)
    expect(new Set(saves().map(([, args]) => args.request_id)).size).toBe(1)
    // Nothing claims it saved: the draft is back with the reason in the sheet.
    expect(priceInput('A').value).toBe('420')
    expect(row('A').textContent).toMatch(/Hoy \S*\$350\.00/)
    expect(document.querySelector('[role="alert"]')).not.toBeNull()
    answers.save = {
      results: [{ item: 'A', ok: true, updated: 1, inserted: 0 }],
      saved: 1,
      kept: 0,
      failed: 0,
      rows: [],
      counts: null,
      replayed: true,
    }
    const before = calls.length
    button('Guardar 1 cambio').click()
    await flush()
    expect(saves()[3][1].request_id).toBe(saves()[0][1].request_id)
    expect(text()).toContain('Guardé el precio de 1 producto.')
    // The replay brought no row for A: it is read once, so its revision is the saved one.
    expect(
      calls
        .slice(before)
        .filter(([method]) => method === 'rows')
        .map(([, args]) => JSON.parse(args.items)),
    ).toEqual([['A']])
  })
})

describe('typing prices one after another', () => {
  const key = (input, name, extra = {}) =>
    input.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: name,
        bubbles: true,
        cancelable: true,
        ...extra,
      }),
    )

  it('Tab, Enter and the arrows go from price to price, skipping the buttons', async () => {
    await mountAt('/productos/precios?desde=Purchase%20Receipt:MAT-PRE-7')
    priceInput('A').focus()
    key(priceInput('A'), 'Tab')
    expect(document.activeElement).toBe(priceInput('B'))
    key(priceInput('B'), 'ArrowUp')
    expect(document.activeElement).toBe(priceInput('A'))
    key(priceInput('A'), 'Enter')
    expect(document.activeElement).toBe(priceInput('B'))
    key(priceInput('B'), 'Tab', { shiftKey: true })
    expect(document.activeElement).toBe(priceInput('A'))
  })

  it('Enter on the last price goes to «Revisar y guardar»', async () => {
    await mountAt('/productos/precios?desde=Purchase%20Receipt:MAT-PRE-7')
    await type(priceInput('A'), '400')
    priceInput('B').focus()
    key(priceInput('B'), 'Enter')
    expect(document.activeElement?.textContent).toContain('Revisar y guardar')
  })

  it('a price marked «Sigue igual» is skipped', async () => {
    await mountAt('/productos/precios?desde=Purchase%20Receipt:MAT-PRE-7')
    root.querySelector('[data-precio-row="A"] footer button').click()
    await flush()
    priceInput('B').focus()
    key(priceInput('B'), 'ArrowUp')
    expect(document.activeElement).toBe(priceInput('B'))
  })
})

describe('choosing the lists on screen', () => {
  const PAYJOY = 'Precios Payjoy'
  const TECNICOS = 'Tecnicos Celular'
  beforeEach(() => {
    answers.bootstrap.price_lists = [LIST, PAYJOY, TECNICOS].map((name) => ({
      name,
      currency: 'MXN',
    }))
    const withLists = (row) => ({
      ...row,
      prices: {
        ...row.prices,
        [PAYJOY]: cell({ price_list: PAYJOY, rate: 600, cost_at_price: 200 }),
        [TECNICOS]: cell({ price_list: TECNICOS, rate: null }),
      },
    })
    const plain = answers.rows
    answers.rows = (args) => {
      const answer = plain(args)
      return { ...answer, rows: answer.rows.map(withLists) }
    }
  })
  const field = (code, list) =>
    root.querySelector(
      `[data-precio-row="${code}"] [data-precio-input="${list}"]`,
    )
  const chip = (list) =>
    root.querySelector(`[data-precios-listas] [data-precios-lista="${list}"]`)

  it('shows a list with its own chip and remembers it', async () => {
    await mountAt('/productos/precios?desde=Purchase%20Receipt:MAT-PRE-7')
    expect(field('A', PAYJOY)).toBeNull()
    chip(PAYJOY).click()
    await flush()
    expect(field('A', PAYJOY)).not.toBeNull()
    expect(field('A', TECNICOS)).toBeNull()
    expect(chip(PAYJOY).getAttribute('aria-pressed')).toBe('true')
    expect(JSON.parse(localStorage.getItem('muelle:precios:listas'))).toEqual([
      LIST,
      PAYJOY,
    ])
    // Tab runs through both lists of a product before the next product.
    field('A', LIST).focus()
    field('A', LIST).dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Tab',
        bubbles: true,
        cancelable: true,
      }),
    )
    expect(document.activeElement).toBe(field('A', PAYJOY))
    // Payjoy's price was set at today's cost: only Menudeo offers a new one.
    const keepers = [
      ...root.querySelectorAll('[data-precio-row="A"] [data-precio-lista]'),
    ].filter((box) => box.textContent.includes('Mantener margen'))
    expect(keepers.map((box) => box.dataset.precioLista)).toEqual([LIST])
    app.unmount()
    root.remove()
    await mountAt('/productos/precios?desde=Purchase%20Receipt:MAT-PRE-7')
    expect(field('B', PAYJOY)).not.toBeNull()
  })

  it('hiding the main list hands its place to the next one shown', async () => {
    localStorage.setItem(
      'muelle:precios:listas',
      JSON.stringify([LIST, PAYJOY]),
    )
    await mountAt('/productos/precios?desde=Purchase%20Receipt:MAT-PRE-7')
    calls.length = 0
    chip(LIST).click()
    await flush()
    expect(field('A', LIST)).toBeNull()
    expect(field('A', PAYJOY)).not.toBeNull()
    const rows = calls.find(([method]) => method === 'rows')[1]
    expect(rows.price_list).toBe(PAYJOY)
    // The last list on screen stays.
    chip(PAYJOY).click()
    await flush()
    expect(field('A', PAYJOY)).not.toBeNull()
  })
})

describe('Precios standalone', () => {
  it('opens on the view whose costs moved, with the views and their counts', async () => {
    await mountAt('/productos/precios')
    const rows = calls.find(([method]) => method === 'rows')[1]
    expect(rows.view).toBe('costo')
    expect(text()).toMatch(/Costo cambió\s*1/)
    expect(text()).toContain('Pantalla Moto G15')
    // The title, the views and the rows: no lede, no key hint.
    expect(text()).not.toContain('Lo que te costó')
    expect(text()).not.toContain('Tab o Enter')
  })
})

describe('the review and import arithmetic', () => {
  const known = new Map(Object.entries(ROWS))
  it('lists only changed drafts, and names those the worker cannot write', () => {
    const locked = new Map([
      ...known,
      [
        'C',
        {
          ...ROWS.B,
          item_code: 'C',
          item_name: 'Funda',
          prices: { [LIST]: cell({ can_write: false }) },
        },
      ],
    ])
    const drafts = new Map([
      ['A|Menudeo', { code: 'A', list: LIST, value: '400' }],
      ['B|Menudeo', { code: 'B', list: LIST, value: '80' }],
      ['C|Menudeo', { code: 'C', list: LIST, value: '99' }],
    ])
    const { entries, blocked } = reviewEntries(drafts, locked, new Set())
    expect(
      entries.map((entry) => [
        entry.code,
        entry.before,
        entry.value,
        entry.pct,
        entry.margin,
      ]),
    ).toEqual([['A', 350, 400, 14.3, 50]])
    expect(blocked).toEqual(['Funda'])
  })

  it('turns a CSV into drafts, leaving equal prices and unknown codes out', () => {
    const result = importDrafts(
      {
        rows: [
          { code: 'A', prices: { [LIST]: 399 } },
          { code: 'B', prices: { [LIST]: 80 } },
          { code: 'Z', prices: { [LIST]: 5 } },
        ],
      },
      known,
    )
    expect(result).toEqual({
      drafts: [{ code: 'A', list: LIST, value: '399' }],
      same: 1,
      missing: ['Z'],
    })
  })
})
