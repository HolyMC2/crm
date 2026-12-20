import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import PiezasTaller from '@/pages/PiezasTaller.vue'

// Inventario › Piezas en el taller: «Confirmar» and «Quitar de la orden» answer
// on the part's line at the tap (pages/PiezasTaller.vue on
// composables/useTapWrites.js); the writes go one by one and one quiet read of
// the page follows a run of them, instead of a whole-page load per tap.

const state = vi.hoisted(() => ({ api: vi.fn() }))
vi.mock('frappe-ui', async () => ({
  toast: { success: vi.fn(), error: vi.fn() },
  Button: (await import('@/components/ui/Button.vue')).default,
}))
vi.mock('@/composables/useCompras', async (actual) => ({
  ...(await actual()),
  comprasApi: (...args) => state.api(...args),
}))
vi.mock('@/components/taller/WipFixSheet.vue', () => ({
  __esModule: true,
  default: { render: () => null },
}))
vi.mock('@/components/ui', async () => {
  const { h } = await import('vue')
  return {
    AppBar: {
      props: ['title', 'loading'],
      setup: (p) => () =>
        h('header', { 'data-loading': p.loading || undefined }, p.title),
    },
    EmptyState: {
      props: ['title', 'message'],
      setup: (p) => () => h('div', { 'data-empty': '' }, p.title),
    },
    FilterChips: {
      props: ['chips'],
      setup: (p) => () =>
        h(
          'div',
          { 'data-chips': '' },
          p.chips.map((c) =>
            h('span', { 'data-chip': c.value }, `${c.label} ${c.count ?? ''}`),
          ),
        ),
    },
    Segmented: { render: () => null },
    StatusChip: {
      props: ['label'],
      setup: (p) => () => h('span', p.label),
    },
  }
})
vi.mock('vue-router', async () => {
  const { h } = await import('vue')
  return {
    RouterLink: {
      setup:
        (_p, { slots }) =>
        () =>
          h('a', slots.default?.()),
    },
    useRoute: () => ({ query: {} }),
    useRouter: () => ({
      replace: vi.fn(),
      resolve: () => ({ href: '#' }),
    }),
  }
})

const API = 'taller.api.wip'
const hold = (row, extra = {}) => ({
  doctype: 'Repair Order',
  kind: 'Orden',
  name: 'RO-00854',
  title: 'Realme C63',
  who: 'Ana López',
  qty: 1,
  days: 2,
  old: false,
  readable: true,
  adopted: true,
  pending_confirm: true,
  rows: [row],
  pending_rows: [row],
  ...extra,
})
const slot = (item, item_name, extra = {}) => ({
  warehouse: 'Taller WIP - T',
  warehouse_label: 'Taller WIP',
  item,
  item_name,
  uom: 'Nos',
  serial: false,
  batch: false,
  rate: 120,
  currency: 'MXN',
  orphan: 0,
  held: 0,
  orphan_days: null,
  entered: null,
  holds: [],
  ...extra,
})
// The workshop: 6 loose cables, a battery and one of 4 flexes waiting for
// RO-00854's technician (rows r1 and r2).
function piezas({ confirmed = [], removed = [] } = {}) {
  const pendiente = (row) => {
    if (removed.includes(row)) return []
    const done = confirmed.includes(row)
    return [
      hold(row, {
        pending_confirm: !done,
        pending_rows: done ? [] : [row],
      }),
    ]
  }
  const bateria = pendiente('r1')
  const flex = pendiente('r2')
  return {
    warehouses: [{ name: 'Taller WIP - T', label: 'Taller WIP' }],
    slots: [
      slot('CAB-1', 'Cable USB-C', { orphan: 6, orphan_days: 30 }),
      slot('FLX-1', 'Flex de carga', {
        orphan: flex.length ? 3 : 4,
        held: flex.length,
        orphan_days: 9,
        holds: flex,
      }),
      slot('BAT-1', 'Batería BL-5C', {
        orphan: bateria.length ? 0 : 1,
        held: bateria.length,
        holds: bateria,
      }),
    ],
    totals: {
      units: 11,
      orphans: 6 + (flex.length ? 3 : 4) + (bateria.length ? 0 : 1),
      value: null,
    },
    can: { link: true, bin: true, merma: true },
  }
}

// RO-00854 holding two of the same battery: `rows` in the order, `pending`
// still waiting for its technician; whatever left the order is «Sin orden».
function compartida({ rows = ['r0', 'r1'], pending = ['r1'] } = {}) {
  return {
    warehouses: [{ name: 'Taller WIP - T', label: 'Taller WIP' }],
    slots: [
      slot('BAT-1', 'Batería BL-5C', {
        orphan: 2 - rows.length,
        held: rows.length,
        orphan_days: rows.length < 2 ? 0 : null,
        holds: [
          hold(rows[0], {
            qty: rows.length,
            rows,
            pending_rows: pending,
            pending_confirm: pending.length > 0,
          }),
        ],
      }),
    ],
    totals: { units: 2, orphans: 2 - rows.length, value: null },
    can: { link: true, bin: true, merma: true },
  }
}

// A server call answered by hand: `answer(value)` or `fail(error)`.
function held() {
  let answer, fail
  const promise = new Promise((resolve, reject) => {
    answer = resolve
    fail = reject
  })
  return { promise, answer, fail }
}
const refusal = (sentence) =>
  Object.assign(new Error(`${API}.confirmar ValidationError`), {
    exc_type: 'ValidationError',
    status: 417,
    messages: [sentence],
  })
const offline = () =>
  Object.assign(new Error(`${API}.confirmar`), {
    offline: true,
    messages: [
      'No connection. Your changes stay on screen; reconnect and check the result.',
    ],
  })

const flush = async () => {
  for (let i = 0; i < 8; i++) {
    await Promise.resolve()
    await nextTick()
  }
}

describe('piezas en el taller al toque', () => {
  let host, app, writes, reads, readFails
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const { toast } = await import('frappe-ui')
    toast.success.mockReset()
    toast.error.mockReset()
    state.api.mockReset()
    writes = []
    reads = [piezas()]
    readFails = 0
    // piezas answers a copy of `reads[0]` (the next one while there are more);
    // writes wait in `writes`
    state.api.mockImplementation((method, args) => {
      if (method === `${API}.piezas`) {
        if (readFails && readFails--) return Promise.reject(offline())
        return Promise.resolve(
          structuredClone(reads.length > 1 ? reads.shift() : reads[0]),
        )
      }
      const w = { method, args, ...held() }
      writes.push(w)
      return w.promise
    })
    await mountPage()
  })
  async function mountPage() {
    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp({ render: () => h(PiezasTaller) })
    app.component('RouterLink', {
      setup:
        (_p, { slots }) =>
        () =>
          h('a', slots.default?.()),
    })
    app.mount(host)
    await flush()
  }
  afterEach(() => {
    app?.unmount()
    host.remove()
    vi.useRealTimers()
  })
  const $ = (sel) => host.querySelector(sel)
  const group = (kind) => $(`[data-piezas-grupo="${kind}"]`)
  // the part's line in its order (or in «Sin orden»)
  const line = (name, kind = 'order') =>
    [...(group(kind)?.querySelectorAll('[data-piezas-linea]') || [])].find(
      (li) => li.textContent.includes(name),
    )
  const press = (name, label) =>
    [...line(name).querySelectorAll('[data-piezas-confirmar] button')]
      .find((b) => b.textContent.trim() === label)
      .click()
  const readCalls = () =>
    state.api.mock.calls.filter(([m]) => m === `${API}.piezas`).length
  const settle = async () => {
    await flush()
    await vi.advanceTimersByTimeAsync(800)
    await flush()
  }

  it('«Confirmar» answers on the line before the call resolves; one quiet read follows, no page reload', async () => {
    const { toast } = await import('frappe-ui')
    expect(line('Batería').querySelector('[data-piezas-confirmar]')).not.toBe(
      null,
    )
    expect($('[data-chip="por-confirmar"]').textContent).toBe('Por confirmar 2')
    press('Batería', 'Confirmar')
    await nextTick()
    // the tap's answer: the line is confirmed, the view counts follow
    expect(line('Batería').querySelector('[data-piezas-confirmar]')).toBe(null)
    expect($('[data-chip="por-confirmar"]').textContent).toBe('Por confirmar 1')
    await flush()
    expect(writes.map((w) => [w.method, w.args])).toEqual([
      [`${API}.confirmar`, { repair_order: 'RO-00854', row: 'r1' }],
    ])
    expect(readCalls()).toBe(1)
    reads = [piezas({ confirmed: ['r1'] })]
    writes[0].answer({ repair_order: 'RO-00854', row: 'r1', confirmed: true })
    await flush()
    // the page is not read again at the answer…
    expect(readCalls()).toBe(1)
    expect($('[data-loading]')).toBe(null)
    await settle()
    // …but once, quietly, after the run
    expect(readCalls()).toBe(2)
    expect($('[data-loading]')).toBe(null)
    expect(line('Batería').querySelector('[data-piezas-confirmar]')).toBe(null)
    // the line says it: no toast repeats it
    expect(toast.success).not.toHaveBeenCalled()
  })

  it('two taps in a row write one after the other and share one read', async () => {
    press('Batería', 'Confirmar')
    press('Flex', 'Confirmar')
    await nextTick()
    expect(line('Batería').querySelector('[data-piezas-confirmar]')).toBe(null)
    expect(line('Flex').querySelector('[data-piezas-confirmar]')).toBe(null)
    expect($('[data-chip="por-confirmar"]').textContent).toBe('Por confirmar 0')
    await flush()
    expect(writes.length).toBe(1)
    writes[0].answer({})
    await flush()
    expect(writes.map((w) => w.args.row)).toEqual(['r1', 'r2'])
    reads = [piezas({ confirmed: ['r1', 'r2'] })]
    writes[1].answer({})
    await settle()
    expect(readCalls()).toBe(2)
    expect($('[data-piezas-confirmar]')).toBe(null)
  })

  it('«Quitar de la orden» puts the part «Sin orden» at the tap; the toast follows the save', async () => {
    const { toast } = await import('frappe-ui')
    expect($('[data-piezas-totales]').textContent).toContain('9 sin orden')
    press('Batería', 'Quitar de la orden')
    await nextTick()
    expect(line('Batería', 'orphans')).toBeTruthy()
    expect(line('Batería')).toBeUndefined()
    expect($('[data-piezas-totales]').textContent).toContain('10 sin orden')
    await flush()
    expect(writes[0].method).toBe(`${API}.quitar_de_orden`)
    expect(toast.success).not.toHaveBeenCalled()
    reads = [piezas({ removed: ['r1'] })]
    writes[0].answer({ removed: true })
    await flush()
    expect(toast.success).toHaveBeenCalledWith(
      'Salió de RO-00854: vuelve a estar sin orden',
    )
    await settle()
    expect(readCalls()).toBe(2)
    expect(line('Batería', 'orphans')).toBeTruthy()
    expect($('[data-piezas-totales]').textContent).toContain('10 sin orden')
  })

  it('a refusal puts the line back with the reason under it; the next tap clears it', async () => {
    press('Batería', 'Confirmar')
    await flush()
    writes[0].fail(refusal('Solo el técnico de la orden la confirma.'))
    await flush()
    const back = line('Batería')
    expect(back.querySelector('[data-piezas-confirmar]')).not.toBe(null)
    const why = back.querySelector('[data-piezas-rechazo]')
    expect(why.getAttribute('role')).toBe('alert')
    expect(why.textContent.trim()).toBe(
      'Solo el técnico de la orden la confirma.',
    )
    expect($('[data-chip="por-confirmar"]').textContent).toBe('Por confirmar 2')
    press('Batería', 'Confirmar')
    await nextTick()
    expect(line('Batería').querySelector('[data-piezas-rechazo]')).toBe(null)
  })

  it('a refused «Quitar de la orden» brings the part back to its order with the reason', async () => {
    press('Batería', 'Quitar de la orden')
    await flush()
    writes[0].fail(
      refusal(
        'Ya se cobró o se usó parte de esta refacción: quítala desde la orden.',
      ),
    )
    await flush()
    expect(line('Batería', 'orphans')).toBeUndefined()
    expect(
      line('Batería').querySelector('[data-piezas-rechazo]').textContent,
    ).toContain('Ya se cobró')
    expect($('[data-piezas-totales]').textContent).toContain('9 sin orden')
  })

  it('a lost answer is decided by the read after the run: saved', async () => {
    press('Batería', 'Confirmar')
    await flush()
    writes[0].fail(offline())
    await flush()
    // not shown as refused before the read says so
    expect(line('Batería').querySelector('[data-piezas-confirmar]')).toBe(null)
    expect($('[data-piezas-rechazo]')).toBe(null)
    reads = [piezas({ confirmed: ['r1'] })]
    await settle()
    expect(readCalls()).toBe(2)
    expect(line('Batería').querySelector('[data-piezas-confirmar]')).toBe(null)
    expect($('[data-piezas-rechazo]')).toBe(null)
  })

  it('a lost answer is decided by the read after the run: not saved, the line is back saying so', async () => {
    press('Batería', 'Confirmar')
    await flush()
    writes[0].fail(offline())
    await settle()
    expect(readCalls()).toBe(2)
    const back = line('Batería')
    expect(back.querySelector('[data-piezas-confirmar]')).not.toBe(null)
    expect(back.querySelector('[data-piezas-rechazo]').textContent.trim()).toBe(
      'No llegó la respuesta y no se guardó.',
    )
  })

  it('a lost answer with no read to decide it goes back and says it is not known', async () => {
    press('Batería', 'Confirmar')
    await flush()
    writes[0].fail(offline())
    readFails = 1
    await settle()
    const back = line('Batería')
    expect(back.querySelector('[data-piezas-confirmar]')).not.toBe(null)
    expect(back.querySelector('[data-piezas-rechazo]').textContent.trim()).toBe(
      'Sin conexión: no se pudo saber si se guardó.',
    )
    // the page keeps what it showed: a quiet read failing is no error page
    expect($('[data-empty]')).toBe(null)
  })

  it('a write refused after the page left says so in a toast', async () => {
    const { toast } = await import('frappe-ui')
    press('Batería', 'Confirmar')
    await flush()
    app.unmount()
    app = null
    writes[0].fail(refusal('Esa refacción ya no está en la orden.'))
    await flush()
    expect(toast.error).toHaveBeenCalledWith(
      'RO-00854 · Esa refacción ya no está en la orden.',
    )
    await vi.advanceTimersByTimeAsync(800)
    expect(readCalls()).toBe(1)
  })

  describe('an order holding more than one of the part', () => {
    const remount = async (first) => {
      app.unmount()
      host.remove()
      state.api.mockClear()
      reads = [first]
      await mountPage()
    }

    it('«Quitar de la orden» takes the row off at the tap; how many units leave comes with the read', async () => {
      await remount(compartida())
      expect($('[data-piezas-totales]').textContent).toContain('0 sin orden')
      press('Batería', 'Quitar de la orden')
      await nextTick()
      // the row is off the order: nothing left to confirm on the line…
      expect(line('Batería').querySelector('[data-piezas-confirmar]')).toBe(
        null,
      )
      expect($('[data-chip="por-confirmar"]').textContent).toBe(
        'Por confirmar 0',
      )
      // …but the read model gives no per-row quantity: the units stay put
      expect(line('Batería', 'orphans')).toBeUndefined()
      expect($('[data-piezas-totales]').textContent).toContain('0 sin orden')
      await flush()
      expect(writes[0].method).toBe(`${API}.quitar_de_orden`)
      reads = [compartida({ rows: ['r0'], pending: [] })]
      writes[0].answer({ removed: true })
      await settle()
      expect(readCalls()).toBe(2)
      expect(line('Batería')).toBeTruthy()
      expect(line('Batería', 'orphans')).toBeTruthy()
      expect($('[data-piezas-totales]').textContent).toContain('1 sin orden')
    })

    it('«Confirmar» with two rows waiting confirms one per tap; the line waits for the second', async () => {
      await remount(compartida({ rows: ['r1', 'r2'], pending: ['r1', 'r2'] }))
      press('Batería', 'Confirmar')
      await nextTick()
      // one of two confirmed: the line still asks for the other
      expect(line('Batería').querySelector('[data-piezas-confirmar]')).not.toBe(
        null,
      )
      press('Batería', 'Confirmar')
      await nextTick()
      expect(line('Batería').querySelector('[data-piezas-confirmar]')).toBe(
        null,
      )
      await flush()
      writes[0].answer({})
      await flush()
      expect(writes.map((w) => [w.method, w.args.row])).toEqual([
        [`${API}.confirmar`, 'r1'],
        [`${API}.confirmar`, 'r2'],
      ])
      reads = [compartida({ rows: ['r1', 'r2'], pending: [] })]
      writes[1].answer({})
      await settle()
      expect(readCalls()).toBe(2)
      expect($('[data-piezas-confirmar]')).toBe(null)
    })
  })
})
