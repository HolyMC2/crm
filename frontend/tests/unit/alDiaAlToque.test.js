// «Al día» at the tap: the next card is live while the last one's write is on
// its way; decisions queue in tap order, each with its own request id kept
// across resends; a lost answer is never called a refusal and is read again; a
// refusal comes back on top with why (and what changed); a sheet closes at the
// tap and comes back as chosen when the server refuses; a refused tap gives
// the line back to the one before it; «Deshacer» brings the card back at once
// and its write is taken back behind it; what reaches someone else waits the
// time of «Deshacer» before it goes; a slow or failed source holds nobody.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { resetAgendaMemoryForTests } from '@/composables/useAgenda'
import { civil } from '@/utils/alDia'

vi.mock('frappe-ui', async () =>
  (await import('./helpers/frappeUi.js')).frappeUi([
    'Button',
    'call',
    'getConfig',
    'setConfig',
    'toast',
  ]),
)

vi.mock('@/components/ui', async (importOriginal) => {
  const real = await importOriginal()
  const { h: render } = await import('vue')
  return {
    ...real,
    // the kit sheet as a plain box: its body, then its foot
    BottomSheet: {
      props: ['open', 'title'],
      setup:
        (p, { slots }) =>
        () =>
          p.open
            ? render('section', { 'data-test-sheet': p.title }, [
                slots.default?.(),
                render(
                  'footer',
                  { 'data-ui-sheet-actions': '' },
                  slots.actions?.(),
                ),
              ])
            : null,
    },
  }
})

const row = (id, card = {}) => ({
  id: `whatsapp:WhatsApp Send Review:${id}`,
  kind: 'whatsapp',
  kind_label: 'Mensajes',
  doctype: 'WhatsApp Send Review',
  name: id,
  title: `Mensaje ${id}`,
  requested_at: '2026-12-06 09:00:00',
  act: true,
  url: '/crm/bandeja',
  card: {
    kind: 'whatsapp',
    area: 'clientes',
    amount: null,
    options: [
      { key: 'enviar', label: 'Enviar', effect: 'send', recommended: true },
      { key: 'no', label: 'No', effect: 'write' },
    ],
    editable: [],
    snapshot_hash: `h-${id}`,
    ...card,
  },
})
const PEOPLE = [
  { user: 'ana@tienda.mx', name: 'Ana Pérez' },
  { user: 'beto@tienda.mx', name: 'Beto Ruiz' },
]
const READS = {
  lista: { rows: [row('M-1'), row('M-2'), row('M-3')], kinds: [], count: 3 },
  hoy: { hechas: 4, regla: 0, recibos: [] },
  // the panel's team (pendientes: rows) and the sheet's (documentos: the list itself)
  people: Object.assign([...PEOPLE], { rows: PEOPLE }),
  antes: { rows: [] },
  queue: { sections: {} },
  get_stream: { groups: [] },
  get_capabilities: { enabled: false },
  bootstrap: { enabled: false },
  get_badge: { count: 0 },
  status: { enabled: true },
  apartadas: { rows: [] },
  ficha: {},
  item: {},
}
// a send of the empty deck still in its window
const EMPTY_DAY = {
  hechas: 3,
  regla: 0,
  recibos: [
    {
      accion: 'ACC-9',
      estado: 'En espera',
      recibo: 'Enviar: Mensaje M-9',
      deshacer: false,
      ejecutar_en: '2026-12-19 10:00:08',
      card: 'whatsapp:WhatsApp Send Review:M-9',
    },
  ],
}
const SENT = (id) => ({
  accion: `ACC-${id}`,
  estado: 'En espera',
  recibo: `Enviar: Mensaje ${id}`,
  deshacer: false,
  ejecutar_en: '2026-12-19 10:00:08',
})

function deferred() {
  let resolve
  const promise = new Promise((r) => (resolve = r))
  return { promise, resolve }
}

const refusal = (message, extra = {}) => ({
  ok: false,
  status: 417,
  json: async () => ({
    exc_type: 'ValidationError',
    _server_messages: JSON.stringify([JSON.stringify({ message })]),
    ...extra,
  }),
})

/** The door: `answer(method, args)` gives the message, a response (a refusal) or throws (no answer). */
function door(answer) {
  const calls = []
  const flight = { now: 0, most: 0 }
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url, init) => {
      const method = String(url).split('.').pop()
      const args = JSON.parse(init?.body || '{}')
      calls.push([method, args])
      const write = !(method in READS) && method !== 'una'
      if (write) flight.most = Math.max(flight.most, ++flight.now)
      try {
        const got = await answer(method, args)
        if (got && typeof got.json === 'function') return got
        return { ok: true, status: 200, json: async () => ({ message: got }) }
      } finally {
        if (write) flight.now -= 1
      }
    }),
  )
  return { calls, flight, of: (m) => calls.filter(([x]) => x === m) }
}

async function mountDeck(path = '/decidir') {
  window.__ = (text, args) =>
    String(text).replace(/\{(\d+)\}/g, (_, i) => args?.[i] ?? '')
  window.innerWidth = 412
  const { default: AlDia } = await import('@/pages/AlDia.vue')
  await import('@/components/decidir/DecisionSheet.vue')
  resetAgendaMemoryForTests()
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/decidir', name: 'Decidir', component: AlDia },
      {
        path: '/:p(.*)*',
        name: 'Pendientes',
        component: { render: () => null },
      },
    ],
  })
  router.push(path)
  await router.isReady()
  const el = document.createElement('div')
  document.body.appendChild(el)
  const app = createApp({ render: () => h('div', [h(AlDia)]) })
  app.config.globalProperties.__ = window.__
  app.use(router)
  app.mount(el)
  const settle = async () => {
    for (let i = 0; i < 8; i++) {
      await new Promise((r) => setTimeout(r, 0))
      await nextTick()
    }
  }
  await settle()
  return {
    app,
    el,
    settle,
    top: () =>
      el.querySelector('[data-depth="0"] [data-decide-title]')?.textContent,
    why: () => el.querySelector('[data-depth="0"] [data-al-dia-motivo]'),
    button: (way) => el.querySelector(`[data-al-dia-dock] [data-way="${way}"]`),
    line: () => el.querySelector('[data-decidir-ultimo]')?.textContent || '',
    left: () => el.querySelector('[data-al-dia-quedan]').textContent.trim(),
    panel: (selector) => el.querySelector(`[data-al-dia-panel] ${selector}`),
    sheet: () => document.querySelector('[data-test-sheet]'),
  }
}
const undoButton = () => document.querySelector('[data-decidir-deshacer]')

describe('«Al día» at the tap', () => {
  afterEach(() => {
    document.body.replaceChildren()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    vi.useRealTimers()
    localStorage.clear()
  })

  it('the next card is live while the first one is on its way; a send never reads as sent before the door says so', async () => {
    const gate = deferred()
    const { of } = door(async (method) => {
      if (method === 'decidir') {
        await gate.promise
        return SENT('M-1')
      }
      return READS[method]
    })
    const deck = await mountDeck()
    deck.button('yes').click()
    await nextTick()
    expect(deck.top()).toBe('Mensaje M-2')
    expect(deck.button('yes').disabled).toBe(false)
    expect(deck.button('no').disabled).toBe(false)
    expect(deck.line()).toContain('Sending: Mensaje M-1')
    expect(deck.left()).toBe('2 left')
    await deck.settle()
    expect(of('decidir')[0][1]).toMatchObject({
      card: 'whatsapp:WhatsApp Send Review:M-1',
      opcion: 'enviar',
      huella: 'h-M-1',
    })
    gate.resolve()
    await deck.settle()
    expect(deck.line()).toContain(
      'It goes out in a moment: Enviar: Mensaje M-1',
    )
    expect(deck.line()).toContain('Undo')
    deck.app.unmount()
  })

  it('two fast decisions go in tap order, one at a time, each with its id; a lost answer goes again with the same id', async () => {
    let lostOnce = false
    const { of, flight } = door(async (method, args) => {
      if (method !== 'decidir') return READS[method]
      await new Promise((r) => setTimeout(r, 5))
      if (args.card.endsWith('M-1') && !lostOnce) {
        lostOnce = true
        throw new TypeError('Failed to fetch')
      }
      return SENT(args.card.split(':').pop())
    })
    const deck = await mountDeck()
    deck.button('yes').click()
    await nextTick()
    deck.button('yes').click()
    await nextTick()
    expect(deck.top()).toBe('Mensaje M-3')
    expect(deck.line()).toContain('Sending: Mensaje M-2')
    await vi.waitFor(() => expect(of('decidir')).toHaveLength(3))
    await vi.waitFor(() => expect(deck.line()).toContain('Enviar: Mensaje M-2'))
    await deck.settle()
    const sent = of('decidir').map(([, a]) => [
      a.card.split(':').pop(),
      a.request_id,
    ])
    expect(sent.map(([card]) => card)).toEqual(['M-1', 'M-1', 'M-2'])
    expect(sent[1][1]).toBe(sent[0][1])
    expect(sent[2][1]).not.toBe(sent[0][1])
    expect(flight.most).toBe(1)
    // the line is the last tap's: M-2's answer
    expect(deck.line()).toContain('Enviar: Mensaje M-2')
    deck.app.unmount()
  })

  it('no answer even after resending is never a refusal: the card stays off and «Reintentar» sends the same request', async () => {
    let down = false
    const { of } = door(async (method) => {
      if (down) throw new TypeError('Failed to fetch')
      if (method === 'decidir') return SENT('M-1')
      return READS[method]
    })
    const deck = await mountDeck()
    vi.useFakeTimers({ shouldAdvanceTime: true })
    down = true
    deck.button('yes').click()
    await vi.advanceTimersByTimeAsync(2300)
    await deck.settle()
    expect(of('decidir')).toHaveLength(3)
    expect(new Set(of('decidir').map(([, a]) => a.request_id)).size).toBe(1)
    // the read after it found no door either
    expect(of('una')).toHaveLength(1)
    expect(deck.top()).toBe('Mensaje M-2')
    expect(deck.line()).toContain('We do not know if it was done: Mensaje M-1')
    down = false
    document.querySelector('[data-decidir-reintentar]').click()
    await nextTick()
    expect(deck.line()).toContain('Sending: Mensaje M-1')
    await deck.settle()
    expect(of('decidir')).toHaveLength(4)
    expect(of('decidir')[3][1].request_id).toBe(of('decidir')[0][1].request_id)
    expect(deck.line()).toContain(
      'It goes out in a moment: Enviar: Mensaje M-1',
    )
    expect(deck.top()).toBe('Mensaje M-2')
    deck.app.unmount()
  })

  it('a refusal comes back on top with its diff, and the decision tapped after it still goes', async () => {
    const gate = deferred()
    const { of } = door(async (method, args) => {
      if (method !== 'decidir') return READS[method]
      if (args.card.endsWith('M-1')) {
        await gate.promise
        return refusal('Esa tarjeta cambió: vuelve a revisarla.', {
          tarjeta: row('M-1', {
            amount: 1300,
            currency: 'MXN',
            snapshot_hash: 'h2',
          }),
        })
      }
      return SENT('M-2')
    })
    const deck = await mountDeck()
    deck.button('yes').click()
    await nextTick()
    deck.button('yes').click()
    await nextTick()
    gate.resolve()
    await deck.settle()
    expect(of('decidir').map(([, a]) => a.card.split(':').pop())).toEqual([
      'M-1',
      'M-2',
    ])
    expect(deck.top()).toBe('Mensaje M-1')
    expect(document.querySelector('[data-decide-diff]')).not.toBeNull()
    expect(document.querySelector('[data-decide-diff]').textContent).toContain(
      'Amount',
    )
    deck.app.unmount()
  })

  it.each([
    ['answered before B is tapped', true],
    ['answered after B is tapped', false],
  ])(
    'a waiting send keeps its «Deshacer» when the next decision is refused (A %s)',
    async (_, first) => {
      const gate = deferred()
      const refuse = deferred()
      const { of } = door(async (method, args) => {
        if (method !== 'decidir') return READS[method]
        if (args.card.endsWith('M-1')) {
          await gate.promise
          return SENT('M-1')
        }
        await refuse.promise
        return refusal('Vuelve a abrir la tarjeta para decidirla.')
      })
      const deck = await mountDeck()
      deck.button('yes').click()
      await nextTick()
      if (first) {
        gate.resolve()
        await deck.settle()
      }
      deck.button('yes').click()
      await nextTick()
      expect(deck.line()).toContain('Sending: Mensaje M-2')
      gate.resolve()
      await deck.settle()
      refuse.resolve()
      await deck.settle()
      expect(of('decidir')).toHaveLength(2)
      // B is back on top with why; the line is A's, its «Deshacer» still there
      expect(deck.top()).toBe('Mensaje M-2')
      expect(deck.why().textContent).toContain(
        'Vuelve a abrir la tarjeta para decidirla.',
      )
      expect(deck.line()).toContain(
        'It goes out in a moment: Enviar: Mensaje M-1',
      )
      expect(undoButton()).not.toBeNull()
      deck.app.unmount()
    },
  )

  it('a refused decision is back on top with why; nothing is left to undo', async () => {
    door(async (method) => {
      if (method === 'decidir')
        return refusal('Vuelve a abrir la tarjeta para decidirla.')
      return READS[method]
    })
    const deck = await mountDeck()
    deck.button('yes').click()
    await nextTick()
    expect(deck.line()).toContain('Sending: Mensaje M-1')
    await deck.settle()
    expect(deck.top()).toBe('Mensaje M-1')
    expect(deck.why().textContent).toContain('Vuelve a abrir la tarjeta')
    expect(deck.line()).toBe('')
    expect(undoButton()).toBeNull()
    deck.app.unmount()
  })

  it('«Pasar» is one tap on a face, read before the panel opens; it goes only when «Deshacer» has passed', async () => {
    const { of } = door(async (method) =>
      method === 'pasar_a' ? { ok: 1 } : READS[method],
    )
    const deck = await mountDeck()
    // the team was read with the deck, before the panel opened
    expect(of('people')).toHaveLength(1)
    vi.useFakeTimers({ shouldAdvanceTime: true })
    deck.button('pass').click()
    await nextTick()
    await nextTick()
    deck.panel('[data-person="beto@tienda.mx"]').click()
    await nextTick()
    expect(deck.top()).toBe('Mensaje M-2')
    expect(deck.line()).toContain('You passed it to Beto Ruiz: Mensaje M-1')
    expect(of('pasar_a')).toHaveLength(0)
    // taken back in time: nobody ever hears about it
    undoButton().click()
    await vi.advanceTimersByTimeAsync(6000)
    expect(deck.top()).toBe('Mensaje M-1')
    expect(of('pasar_a')).toHaveLength(0)
    deck.button('pass').click()
    await nextTick()
    await nextTick()
    deck.panel('[data-person="ana@tienda.mx"]').click()
    await vi.advanceTimersByTimeAsync(6000)
    expect(of('pasar_a')).toHaveLength(1)
    expect(of('pasar_a')[0][1]).toMatchObject({
      card: 'whatsapp:WhatsApp Send Review:M-1',
      usuario: 'ana@tienda.mx',
      modo: 'haga',
    })
    deck.app.unmount()
  })

  it('«Pasar» with a date and a note closes at the tap, and a refusal opens it again as chosen with why in its foot', async () => {
    const { of } = door(async (method) =>
      method === 'pasar_a'
        ? refusal('Esto no se pide a otra persona; pásalo como tarea.')
        : READS[method],
    )
    const deck = await mountDeck()
    deck.button('pass').click()
    await nextTick()
    await nextTick()
    deck.panel('[data-al-dia-pasar-mas]').click()
    await deck.settle()
    const names = () => [
      ...deck
        .sheet()
        .querySelectorAll('[data-testid="decidir-people"] [data-ui-list-row]'),
    ]
    await vi.waitFor(() => expect(names()).toHaveLength(2))
    names()[1].click()
    await nextTick()
    deck.sheet().querySelector('textarea').value = 'Tú lo ves'
    deck.sheet().querySelector('textarea').dispatchEvent(new Event('input'))
    await nextTick()
    vi.useFakeTimers({ shouldAdvanceTime: true })
    deck.sheet().querySelector('[data-dialog-submit]').click()
    await nextTick()
    expect(deck.sheet()).toBeNull()
    expect(deck.top()).toBe('Mensaje M-2')
    // moving on sends it: the next action does not wait for the clock
    deck.button('yes').click()
    await vi.advanceTimersByTimeAsync(50)
    await deck.settle()
    expect(of('pasar_a')[0][1]).toMatchObject({
      usuario: 'beto@tienda.mx',
      nota: 'Tú lo ves',
    })
    expect(deck.top()).toBe('Mensaje M-1')
    expect(names()[1].getAttribute('aria-current')).toBe('true')
    expect(deck.sheet().querySelector('textarea').value).toBe('Tú lo ves')
    expect(
      deck.sheet().querySelector('[data-ui-sheet-actions]').textContent,
    ).toContain('Esto no se pide a otra persona')
    deck.app.unmount()
  })

  it('«Después» is one tap on a time; the card is off until then, and «Deshacer» brings it back through the door', async () => {
    const { of } = door(async (method) =>
      method === 'posponer'
        ? { card: 'x', hasta: '2099-12-20 09:00:00' }
        : READS[method] ?? {},
    )
    const deck = await mountDeck()
    deck.button('later').click()
    await nextTick()
    await nextTick()
    deck.panel('[data-time="manana"]').click()
    await nextTick()
    expect(deck.button('later').getAttribute('aria-expanded')).toBe('false')
    expect(deck.top()).toBe('Mensaje M-2')
    await deck.settle()
    expect(of('posponer')[0][1]).toMatchObject({
      hasta: 'manana',
      modo: 'recordar',
    })
    await deck.settle()
    expect(deck.top()).toBe('Mensaje M-2')
    expect(deck.left()).toBe('2 left')
    undoButton().click()
    await deck.settle()
    expect(of('volver')[0][1]).toEqual({
      card: 'whatsapp:WhatsApp Send Review:M-1',
    })
    expect(deck.top()).toBe('Mensaje M-1')
    deck.app.unmount()
  })

  it('«Deshacer» brings the card back on top at the tap, without reading the deck', async () => {
    const gate = deferred()
    const { of } = door(async (method) => {
      if (method === 'decidir') return SENT('M-1')
      if (method === 'cancelar') {
        await gate.promise
        return { accion: 'ACC-M-1', estado: 'Cancelada' }
      }
      return READS[method]
    })
    const deck = await mountDeck()
    deck.button('yes').click()
    await deck.settle()
    undoButton().click()
    await nextTick()
    // back before the door answers
    expect(deck.top()).toBe('Mensaje M-1')
    await vi.waitFor(() => expect(undoButton()).toBeNull())
    gate.resolve()
    await deck.settle()
    expect(of('cancelar')[0][1]).toEqual({ accion: 'ACC-M-1' })
    expect(deck.top()).toBe('Mensaje M-1')
    expect(deck.line()).toBe('')
    expect(of('lista')).toHaveLength(1)
    deck.app.unmount()
  })

  it.each([
    ['Aplicada', 'It already went out: Mensaje enviado a Ana'],
    ['Rechazada', 'Mensaje enviado a Ana'],
    [null, 'Ya se hizo: usa «Deshacer» en su recibo.'],
  ])(
    'a waiting send whose window passed (%s): the line says how its receipt ended, «Ya salió» only when it went',
    async (estado, said) => {
      let cancelled = false
      const { of } = door(async (method) => {
        if (method === 'decidir') return SENT('M-1')
        if (method === 'cancelar') {
          cancelled = true
          return refusal('Ya se hizo: usa «Deshacer» en su recibo.')
        }
        if (method === 'hoy' && cancelled && estado)
          return {
            hechas: 5,
            regla: 0,
            recibos: [
              {
                accion: 'ACC-M-1',
                estado,
                recibo: 'Mensaje enviado a Ana',
                deshacer: false,
                card: 'whatsapp:WhatsApp Send Review:M-1',
              },
            ],
          }
        return READS[method]
      })
      const deck = await mountDeck()
      deck.button('yes').click()
      await deck.settle()
      document.querySelector('[data-decidir-deshacer]').click()
      await deck.settle()
      expect(of('hoy')).toHaveLength(2)
      expect(deck.line()).toContain(said)
      expect(deck.line()).not.toContain('It already went out: Ya se hizo')
      if (estado !== 'Aplicada')
        expect(deck.line()).not.toContain('It already went out')
      expect(document.querySelector('[data-decidir-deshacer]')).toBeNull()
      expect(deck.top()).toBe('Mensaje M-2')
      deck.app.unmount()
    },
  )

  it.each([
    ['cancelar', SENT('M-1')],
    [
      'deshacer',
      {
        accion: 'ACC-M-1',
        estado: 'Aplicada',
        recibo: 'Mensaje enviado a Ana',
        deshacer: true,
      },
    ],
  ])(
    'a «Deshacer» (%s) whose answer is lost keeps «Deshacer» on the line and never says it went out',
    async (undoMethod, receipt) => {
      let lost = true
      const { of } = door(async (method) => {
        if (method === 'decidir') return receipt
        if (method === undoMethod) {
          if (lost) throw new TypeError('Failed to fetch')
          return { accion: 'ACC-M-1', estado: 'Cancelada' }
        }
        return READS[method]
      })
      const deck = await mountDeck()
      deck.button('yes').click()
      await deck.settle()
      document.querySelector('[data-decidir-deshacer]').click()
      await deck.settle()
      expect(of(undoMethod)).toHaveLength(1)
      expect(deck.line()).toContain('It could not be undone: Mensaje M-1')
      expect(deck.line()).not.toContain('It already went out')
      expect(undoButton()).not.toBeNull()
      expect(deck.top()).toBe('Mensaje M-2')
      // the owner taps it again and it goes through
      lost = false
      document.querySelector('[data-decidir-deshacer]').click()
      await deck.settle()
      expect(of(undoMethod)).toHaveLength(2)
      expect(deck.top()).toBe('Mensaje M-1')
      expect(deck.line()).toBe('')
      deck.app.unmount()
    },
  )

  it('a decision held for the second signature says so, with «Deshacer», and never that it goes out', async () => {
    door(async (method) => {
      if (method === 'decidir')
        return {
          ...SENT('M-1'),
          recibo: 'Enviar: Mensaje M-1',
          ejecutar_en: null,
        }
      return READS[method]
    })
    const deck = await mountDeck()
    deck.button('yes').click()
    await deck.settle()
    expect(deck.line()).toContain(
      'Waiting for the second signature: Mensaje M-1',
    )
    expect(deck.line()).not.toContain('It goes out in a moment')
    expect(document.querySelector('[data-decidir-deshacer]')).not.toBeNull()
    deck.app.unmount()
  })

  it('a decision whose answer was lost is read again: its receipt today says it went', async () => {
    let tried = false
    const { of } = door(async (method) => {
      if (method === 'decidir') {
        tried = true
        throw new TypeError('Failed to fetch')
      }
      if (method === 'hoy' && tried)
        return {
          hechas: 5,
          regla: 0,
          recibos: [
            { ...SENT('M-1'), card: 'whatsapp:WhatsApp Send Review:M-1' },
          ],
        }
      if (method === 'una') return { row: row('M-1') }
      return READS[method]
    })
    const deck = await mountDeck()
    vi.useFakeTimers({ shouldAdvanceTime: true })
    deck.button('yes').click()
    await vi.advanceTimersByTimeAsync(2300)
    await deck.settle()
    expect(of('decidir')).toHaveLength(3)
    expect(deck.line()).toContain(
      'It goes out in a moment: Enviar: Mensaje M-1',
    )
    expect(deck.line()).not.toContain('We do not know')
    expect(document.querySelector('[data-decidir-deshacer]')).not.toBeNull()
    expect(deck.top()).toBe('Mensaje M-2')
    deck.app.unmount()
  })

  it('a server fault is not sent again; the read finds the card still waiting as shown: back on top «No se hizo», and a second tap keeps the request id', async () => {
    let fault = true
    const { of } = door(async (method, args) => {
      if (method === 'decidir') {
        if (fault)
          return {
            ok: false,
            status: 500,
            json: async () => ({ exc_type: 'OperationalError' }),
          }
        return SENT(args.card.split(':').pop())
      }
      if (method === 'una') return { row: row(args.card.split(':').pop()) }
      return READS[method]
    })
    const deck = await mountDeck()
    deck.button('yes').click()
    await deck.settle()
    expect(of('decidir')).toHaveLength(1)
    expect(deck.top()).toBe('Mensaje M-1')
    expect(deck.why().textContent).toContain('It was not done: Mensaje M-1')
    expect(deck.line()).not.toContain('We do not know')
    fault = false
    deck.button('yes').click()
    await deck.settle()
    expect(of('decidir')).toHaveLength(2)
    expect(of('decidir')[1][1].request_id).toBe(of('decidir')[0][1].request_id)
    expect(deck.line()).toContain(
      'It goes out in a moment: Enviar: Mensaje M-1',
    )
    deck.app.unmount()
  })

  it('a decision whose answer was lost and whose card no longer waits leaves no doubt behind', async () => {
    const { of } = door(async (method) => {
      if (method === 'decidir') throw new TypeError('Failed to fetch')
      if (method === 'una')
        return refusal(
          'Esto ya no espera tu decisión: lo decidieron en otro lado.',
        )
      return READS[method]
    })
    const deck = await mountDeck()
    vi.useFakeTimers({ shouldAdvanceTime: true })
    deck.button('yes').click()
    await vi.advanceTimersByTimeAsync(2300)
    await deck.settle()
    expect(of('una')).toHaveLength(1)
    // the door's sentence in place of the doubt; the deck does not move
    expect(deck.line()).toContain('lo decidieron en otro lado')
    expect(deck.line()).not.toContain('We do not know')
    expect(deck.line()).not.toContain('It was not done')
    expect(deck.top()).toBe('Mensaje M-2')
    deck.app.unmount()
  })

  it('a receipt of the empty deck undoes in place and reads only its own card back', async () => {
    const { of } = door(async (method, args) => {
      if (method === 'lista') return { rows: [], kinds: [], count: 0 }
      if (method === 'hoy')
        return {
          hechas: 2,
          regla: 0,
          recibos: [
            {
              accion: 'ACC-9',
              estado: 'Aplicada',
              recibo: 'Mensaje enviado a Ana',
              deshacer: true,
              card: 'whatsapp:WhatsApp Send Review:M-9',
            },
          ],
        }
      if (method === 'deshacer') return { ok: true }
      if (method === 'una') return { row: row(args.card.split(':').pop()) }
      return READS[method]
    })
    const deck = await mountDeck()
    const receipt = () => document.querySelector('[data-decidir-recibos] li')
    receipt().querySelector('button').click()
    await nextTick()
    expect(receipt().textContent).toContain('Undoing: Mensaje enviado a Ana')
    expect(receipt().querySelector('button')).toBeNull()
    await deck.settle()
    expect(of('deshacer')[0][1]).toEqual({ accion: 'ACC-9' })
    expect(of('una')[0][1]).toEqual({
      card: 'whatsapp:WhatsApp Send Review:M-9',
    })
    expect(deck.top()).toBe('Mensaje M-9')
    expect(of('lista')).toHaveLength(1)
    deck.app.unmount()
  })

  it('a receipt of the empty deck whose «Deshacer» answer is lost keeps its button and says to try again', async () => {
    const { of } = door(async (method) => {
      if (method === 'lista') return { rows: [], kinds: [], count: 0 }
      if (method === 'hoy') return EMPTY_DAY
      if (method === 'cancelar') throw new TypeError('Failed to fetch')
      return READS[method]
    })
    const deck = await mountDeck()
    const receipt = () => document.querySelector('[data-decidir-recibos] li')
    receipt().querySelector('button').click()
    await deck.settle()
    expect(of('cancelar')).toHaveLength(1)
    expect(
      document.querySelector('[data-al-dia-fin] [role="alert"]').textContent,
    ).toContain('It could not be undone. Try again.')
    expect(receipt().textContent).toContain('Enviar: Mensaje M-9')
    expect(receipt().textContent).not.toContain('Undoing')
    expect(receipt().querySelector('button')).not.toBeNull()
    // nothing is read again: the door never said no
    expect(of('hoy')).toHaveLength(1)
    deck.app.unmount()
  })

  it('a receipt of the empty deck whose cancel came too late shows the receipt as it is now', async () => {
    let cancelled = false
    const { of } = door(async (method) => {
      if (method === 'lista') return { rows: [], kinds: [], count: 0 }
      if (method === 'hoy')
        return cancelled
          ? {
              ...EMPTY_DAY,
              recibos: [
                {
                  ...EMPTY_DAY.recibos[0],
                  estado: 'Aplicada',
                  recibo: 'Mensaje enviado a Ana',
                  deshacer: false,
                },
              ],
            }
          : EMPTY_DAY
      if (method === 'cancelar') {
        cancelled = true
        return refusal('Ya se hizo: usa «Deshacer» en su recibo.')
      }
      return READS[method]
    })
    const deck = await mountDeck()
    const receipt = () => document.querySelector('[data-decidir-recibos] li')
    receipt().querySelector('button').click()
    await deck.settle()
    expect(of('hoy')).toHaveLength(2)
    expect(
      document.querySelector('[data-al-dia-fin] [role="alert"]').textContent,
    ).toContain('Ya se hizo: usa «Deshacer» en su recibo.')
    expect(receipt().textContent).toContain('Mensaje enviado a Ana')
    // the receipt as the door has it now: no «Deshacer» left to tap
    expect(receipt().querySelector('button')).toBeNull()
    deck.app.unmount()
  })

  // ── the other four sources ────────────────────────────────────────────────
  const today = () => civil().date
  const TASK = (name, extra = {}) => ({
    doctype: 'ToDo',
    name,
    description: `Pendiente ${name}`,
    date: today(),
    time: null,
    status: 'Open',
    modified: 'v1',
    steps: [],
    ...extra,
  })
  const MIXED = {
    ...READS,
    lista: { rows: [], kinds: [], count: 0 },
    queue: { sections: { today: { rows: [TASK('T-1'), TASK('T-2')] } } },
    get_stream: {
      groups: [
        {
          key: 'alerta',
          kind: 'alerts|x',
          category: 'alerts',
          title: 'Vence el certificado',
          latest: `${today()} 00:01:00`,
          count: 1,
          unread: 1,
          mutable: true,
          target: {},
          names: { native: ['N-1'], crm: [] },
        },
        {
          key: 'tarea',
          category: 'direct',
          type: 'Assignment',
          title: 'Ana te asignó «Pendiente T-1»',
          doctype: 'ToDo',
          docname: 'T-1',
          latest: `${today()} 00:01:00`,
          count: 1,
          unread: 1,
          target: {},
          names: { native: ['N-2'], crm: [] },
        },
      ],
    },
  }

  it('a pendiente is done at the tap, its aviso read with it; «Deshacer» opens it again with the version it left', async () => {
    const { of } = door(async (method) => {
      if (method === 'complete') return { row: { modified: 'v2' } }
      if (method === 'mark_read') return { native: ['N-2'], crm: [] }
      return MIXED[method] ?? {}
    })
    const deck = await mountDeck()
    expect(deck.left()).toBe('3 left')
    expect(deck.top()).toBe('Pendiente T-1')
    deck.button('yes').click()
    await nextTick()
    expect(deck.top()).toBe('Pendiente T-2')
    await deck.settle()
    expect(of('complete')[0][1]).toMatchObject({ name: 'T-1', modified: 'v1' })
    expect(JSON.parse(of('mark_read')[0][1].keys)).toEqual(['tarea'])
    undoButton().click()
    await nextTick()
    expect(deck.top()).toBe('Pendiente T-1')
    await deck.settle()
    expect(of('reopen')[0][1]).toMatchObject({ name: 'T-1', modified: 'v2' })
    expect(JSON.parse(of('mark_unread')[0][1].native)).toEqual(['N-2'])
    deck.app.unmount()
  })

  it('a refused pendiente is back with the server’s sentence and can be tapped again', async () => {
    let no = true
    const { of } = door(async (method) => {
      if (method === 'update' && no)
        return refusal('Solo quien lo pidió puede cambiarlo.')
      return MIXED[method] ?? {}
    })
    const deck = await mountDeck()
    deck.button('no').click()
    await deck.settle()
    expect(deck.top()).toBe('Pendiente T-1')
    expect(deck.why().textContent).toContain('Solo quien lo pidió')
    expect(deck.left()).toBe('3 left')
    no = false
    deck.button('no').click()
    await deck.settle()
    expect(of('update')[1][1].values).toEqual({ state: 'cancelled' })
    expect(deck.top()).toBe('Pendiente T-2')
    deck.app.unmount()
  })

  it('a note stays on the card and the card does not leave; free words go to Muelle with it', async () => {
    const { of } = door(async (method) => MIXED[method] ?? {})
    const deck = await mountDeck()
    const write = async (way, text) => {
      deck.button(way).click()
      await nextTick()
      await nextTick()
      const field = deck.panel('input')
      field.value = text
      field.dispatchEvent(new Event('input'))
      await nextTick()
      deck
        .panel('form')
        .dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }))
      await nextTick()
    }
    await write('note', 'Ya no contesta')
    await deck.settle()
    expect(deck.top()).toBe('Pendiente T-1')
    expect(
      deck.el.querySelector('[data-depth="0"] [data-al-dia-notas]').textContent,
    ).toContain('Ya no contesta')
    expect(of('comment')[0][1]).toMatchObject({
      name: 'T-1',
      text: 'Ya no contesta',
    })
    await write('muelle', 'Márcale en la noche')
    expect(deck.top()).toBe('Pendiente T-2')
    expect(of('encargar')).toHaveLength(0)
    deck.button('yes').click()
    await deck.settle()
    expect(of('comment')[1][1].text).toBe('Márcale en la noche')
    expect(of('encargar')[0][1]).toMatchObject({ name: 'T-1' })
    deck.app.unmount()
  })

  it('a slow source holds nobody and never moves the card on screen; a failed one says which, and is read again alone', async () => {
    const slow = deferred()
    let down = true
    const { of } = door(async (method) => {
      if (method === 'lista') {
        await slow.promise
        return READS.lista
      }
      if (method === 'get_stream' && down) return refusal('No se pudo leer.')
      return MIXED[method] ?? {}
    })
    const deck = await mountDeck()
    expect(deck.top()).toBe('Pendiente T-1')
    slow.resolve()
    await deck.settle()
    expect(deck.top()).toBe('Pendiente T-1')
    expect(deck.left()).toBe('5 left')
    const failed = () => deck.el.querySelector('[data-al-dia-falla]')
    expect(failed().textContent).toContain('Avisos')
    down = false
    failed().querySelector('button').click()
    await deck.settle()
    expect(failed()).toBeNull()
    expect(deck.left()).toBe('6 left')
    expect(of('queue')).toHaveLength(1)
    deck.app.unmount()
  })

  it('the first card paints from what the device last had, before any source answers', async () => {
    door(async (method) => MIXED[method] ?? {})
    const first = await mountDeck()
    first.app.unmount()
    document.body.replaceChildren()
    const never = deferred()
    door(async () => never.promise)
    const deck = await mountDeck()
    expect(deck.top()).toBe('Pendiente T-1')
    expect(deck.button('yes').disabled).toBe(false)
    never.resolve({})
    deck.app.unmount()
  })

  it('a notice opens on its own card, and a record’s deck holds only what is about it, of any day', async () => {
    const ABOUT = { reference_type: 'Customer', reference_name: 'C-1' }
    const { of } = door(async (method) => {
      if (method === 'queue')
        return { sections: { today: { rows: [TASK('T-1')] } } }
      if (method === 'on_record')
        return {
          rows: [
            TASK('T-2', ABOUT),
            TASK('T-3', { ...ABOUT, date: '2099-01-01' }),
          ],
        }
      if (method === 'ficha') return { persona: 'Rosa Lizárraga' }
      return READS[method] ?? {}
    })
    const card = encodeURIComponent('whatsapp:WhatsApp Send Review:M-3')
    const notice = await mountDeck(`/decidir?tarjeta=${card}`)
    expect(notice.top()).toBe('Mensaje M-3')
    notice.app.unmount()
    document.body.replaceChildren()
    const record = await mountDeck('/decidir?registro=Customer%3AC-1')
    expect(of('on_record')[0][1]).toEqual(ABOUT)
    expect(record.top()).toBe('Pendiente T-2')
    expect(record.left()).toBe('2 left')
    expect(
      record.el.querySelector('[data-al-dia-filtro]').textContent,
    ).toContain('Rosa Lizárraga')
    record.app.unmount()
  })

  it('several ways to say yes and none recommended: ✓ and → decide nothing until one is chosen', async () => {
    const { of } = door(async (method) =>
      method === 'lista'
        ? {
            rows: [
              row('M-1', {
                options: [
                  { key: 'a', label: 'Renta' },
                  { key: 'b', label: 'Otros gastos' },
                ],
              }),
            ],
          }
        : READS[method] ?? { accion: 'A', estado: 'Aplicada' },
    )
    const deck = await mountDeck()
    const radios = () => [...deck.el.querySelectorAll('[role="radio"]')]
    expect(
      radios().map((r) => r.ariaChecked ?? r.getAttribute('aria-checked')),
    ).toEqual(['false', 'false'])
    deck.button('yes').click()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }))
    await deck.settle()
    expect(of('decidir')).toHaveLength(0)
    radios()[1].click()
    await deck.settle()
    expect(deck.button('yes').textContent).toContain('Otros gastos')
    deck.button('yes').click()
    await deck.settle()
    expect(of('decidir')[0][1].opcion).toBe('b')
    deck.app.unmount()
  })

  it('a required reason is always asked; every action has its key', async () => {
    const { of } = door(async (method) =>
      method === 'lista'
        ? {
            rows: ['M-1', 'M-2'].map((id) =>
              row(id, {
                options: [
                  { key: 'si', label: 'Aprobar', recommended: true },
                  { key: 'rechazar', label: 'Rechazar', needs: 'reason' },
                ],
              }),
            ),
          }
        : READS[method] ?? { accion: 'A', estado: 'Aplicada' },
    )
    const deck = await mountDeck()
    const press = async (key) => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', { key, cancelable: true }),
      )
      await deck.settle()
    }
    // a note already on the card is the reason half written
    await press('n')
    deck.panel('input').value = 'Está duplicado'
    deck.panel('input').dispatchEvent(new Event('input'))
    await nextTick()
    deck
      .panel('form')
      .dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }))
    await deck.settle()
    await press('ArrowLeft')
    expect(of('decidir')).toHaveLength(0)
    expect(deck.sheet().dataset.testSheet).toBe('Rechazar')
    expect(deck.sheet().querySelector('textarea').value).toBe('Está duplicado')
    deck.sheet().querySelector('[data-dialog-submit]').click()
    await deck.settle()
    expect(of('decidir')[0][1]).toMatchObject({
      opcion: 'rechazar',
      nota: 'Está duplicado',
    })
    await press('n')
    expect(deck.panel('input')).not.toBeNull()
    deck
      .panel('input')
      .dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      )
    await deck.settle()
    await press('ArrowDown')
    expect(of('posponer')).toHaveLength(1)
    await press('z')
    expect(deck.top()).toBe('Mensaje M-2')
    deck.app.unmount()
  })

  it('a card its person cannot take yet says why, and its button turns it on; it can be put off, not passed', async () => {
    let on = false
    const { of } = door(async (method) => {
      if (method === 'activar') on = true
      if (method === 'lista')
        return {
          rows: [
            {
              ...row('M-1'),
              act: on,
              guard: on
                ? null
                : {
                    code: 'no_desk',
                    message: 'Activa el asistente para decidir aquí.',
                    actions: [
                      {
                        label: 'Activar el asistente',
                        kind: 'call',
                        target: 'doco.pendientes.mesa.activar',
                      },
                    ],
                  },
            },
          ],
        }
      return READS[method] ?? {}
    })
    const deck = await mountDeck()
    expect(deck.button('yes').disabled).toBe(true)
    expect(deck.button('pass').disabled).toBe(true)
    expect(deck.button('later').disabled).toBe(false)
    deck.el.querySelector('[data-decide-guard] button').click()
    await deck.settle()
    expect(of('activar')).toHaveLength(1)
    expect(deck.button('yes').disabled).toBe(false)
    deck.app.unmount()
  })
})
