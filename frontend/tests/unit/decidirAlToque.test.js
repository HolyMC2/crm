// «Por decidir» at the tap: the next card is live while the first one's
// decision is on its way; decisions queue in tap order, each with its own
// request id kept across resends; a lost answer is never called a refusal and
// is read again; a refusal comes back on top with its diff; the sheets close at
// the tap and come back as chosen when the door refuses; a refused tap gives
// the line back to the tap before it; «Pasar a» has its people before it
// opens; «Deshacer» brings the card back without reading the deck, and keeps
// its button when its own answer is lost.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { toast } from 'frappe-ui'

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
  people: PEOPLE,
  antes: { rows: [] },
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

async function mountDeck() {
  window.__ = (text, args) =>
    String(text).replace(/\{(\d+)\}/g, (_, i) => args?.[i] ?? '')
  window.innerWidth = 412
  const { default: Decidir } = await import('@/pages/Decidir.vue')
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/decidir', name: 'Decidir', component: Decidir },
      {
        path: '/:p(.*)*',
        name: 'Pendientes',
        component: { render: () => null },
      },
    ],
  })
  router.push('/decidir')
  await router.isReady()
  const el = document.createElement('div')
  document.body.appendChild(el)
  const app = createApp({ render: () => h('div', [h(Decidir)]) })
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
  const TOP = '[data-decidir-mazo] > [data-decide-card]'
  return {
    app,
    settle,
    top: () => el.querySelector(`${TOP} [data-decide-title]`)?.textContent,
    button: (key) => el.querySelector(`${TOP} [data-decide="${key}"]`),
    line: () => el.querySelector('[data-decidir-ultimo]')?.textContent || '',
    done: () => el.querySelector('[data-decidir-hecho]').textContent.trim(),
    sheet: () => document.querySelector('[data-test-sheet]'),
  }
}

describe('Decidir at the tap', () => {
  afterEach(() => {
    document.body.replaceChildren()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    vi.useRealTimers()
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
    expect(deck.line()).not.toContain('Undo')
    expect(deck.done()).toBe('4')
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
    expect(deck.done()).toBe('5')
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
    expect(deck.done()).toBe('6')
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
      const toastError = vi.spyOn(toast, 'error')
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
      expect(toastError).toHaveBeenCalledWith(
        'Vuelve a abrir la tarjeta para decidirla.',
      )
      expect(deck.line()).toContain(
        'It goes out in a moment: Enviar: Mensaje M-1',
      )
      expect(document.querySelector('[data-decidir-deshacer]')).not.toBeNull()
      deck.app.unmount()
    },
  )

  it('a refused decision with no line before it keeps the line in place: «No se hizo»', async () => {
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
    expect(deck.line()).toContain('It was not done: Mensaje M-1')
    expect(document.querySelector('[data-decidir-deshacer]')).toBeNull()
    deck.app.unmount()
  })

  it('«Pasar a» has its people before it opens, closes at the tap, and a refusal opens it again as chosen with why in its foot', async () => {
    const gate = deferred()
    const { calls, of } = door(async (method) => {
      if (method === 'pasar_a') {
        await gate.promise
        return refusal('Esto no se pide a otra persona; pásalo como tarea.')
      }
      return READS[method]
    })
    const deck = await mountDeck()
    // the team was read with the deck, before any sheet opened
    expect(of('people')).toHaveLength(1)
    deck.button('pass').click()
    await nextTick()
    const names = () => [
      ...deck
        .sheet()
        .querySelectorAll('[data-testid="decidir-people"] [data-ui-list-row]'),
    ]
    expect(
      names().map(
        (n) => n.querySelector('[data-ui-list-row-title]').textContent,
      ),
    ).toEqual(['Ana Pérez', 'Beto Ruiz'])
    names()[1].click()
    await nextTick()
    deck.sheet().querySelector('textarea').value = 'Tú lo ves'
    deck.sheet().querySelector('textarea').dispatchEvent(new Event('input'))
    await nextTick()
    deck.sheet().querySelector('[data-dialog-submit]').click()
    await nextTick()
    // closed at the tap, the card gone and the line saying to whom
    expect(deck.sheet()).toBeNull()
    expect(deck.top()).toBe('Mensaje M-2')
    expect(deck.line()).toContain('Passed to Beto Ruiz: Mensaje M-1')
    expect(of('pasar_a')[0][1]).toMatchObject({
      card: 'whatsapp:WhatsApp Send Review:M-1',
      usuario: 'beto@tienda.mx',
      modo: 'decida',
      nota: 'Tú lo ves',
    })
    gate.resolve()
    await deck.settle()
    // refused: the card is back on top, the sheet as it was chosen, why in its
    // foot; the line stays where it was and says it was not done
    expect(deck.top()).toBe('Mensaje M-1')
    expect(deck.line()).toContain('It was not done: Mensaje M-1')
    expect(names()[1].getAttribute('aria-current')).toBe('true')
    expect(deck.sheet().querySelector('textarea').value).toBe('Tú lo ves')
    expect(
      deck
        .sheet()
        .querySelector('[data-ui-sheet-actions] [data-decision-error]')
        .textContent,
    ).toContain('Esto no se pide a otra persona')
    expect(calls.filter(([m]) => m === 'people')).toHaveLength(1)
    deck.app.unmount()
  })

  it('«Después» closes at the tap and the card says it comes back later', async () => {
    const gate = deferred()
    const { of } = door(async (method) => {
      if (method === 'posponer') {
        await gate.promise
        return { card: 'x', hasta: '2026-12-20 09:00:00' }
      }
      return READS[method]
    })
    const deck = await mountDeck()
    deck.button('later').click()
    await nextTick()
    deck.sheet().querySelector('[data-dialog-submit]').click()
    await nextTick()
    expect(deck.sheet()).toBeNull()
    expect(deck.top()).toBe('Mensaje M-2')
    expect(deck.line()).toContain('Back later: Mensaje M-1')
    expect(of('posponer')[0][1]).toMatchObject({
      hasta: 'manana',
      modo: 'recordar',
    })
    gate.resolve()
    await deck.settle()
    expect(deck.top()).toBe('Mensaje M-2')
    deck.app.unmount()
  })

  it('«Deshacer» says so at the tap and brings the card back on top without reading the deck', async () => {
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
    expect(deck.done()).toBe('5')
    document.querySelector('[data-decidir-deshacer]').click()
    await nextTick()
    expect(deck.line()).toContain('Undoing: Mensaje M-1')
    expect(document.querySelector('[data-decidir-deshacer]')).toBeNull()
    gate.resolve()
    await deck.settle()
    expect(of('cancelar')[0][1]).toEqual({ accion: 'ACC-M-1' })
    expect(deck.top()).toBe('Mensaje M-1')
    expect(deck.line()).toBe('')
    expect(deck.done()).toBe('4')
    expect(of('lista')).toHaveLength(1)
    expect(of('hoy')).toHaveLength(1)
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
    ['cancelar', SENT('M-1'), 'It goes out in a moment: Enviar: Mensaje M-1'],
    [
      'deshacer',
      {
        accion: 'ACC-M-1',
        estado: 'Aplicada',
        recibo: 'Mensaje enviado a Ana',
        deshacer: true,
      },
      'Mensaje enviado a Ana',
    ],
  ])(
    'a «Deshacer» (%s) whose answer is lost keeps «Deshacer» on the line and never says it went out',
    async (undoMethod, receipt, said) => {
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
      expect(deck.line()).toContain(said)
      expect(deck.line()).not.toContain('It already went out')
      expect(document.querySelector('[data-decidir-deshacer]')).not.toBeNull()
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
    expect(deck.done()).toBe('5')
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
    expect(deck.line()).toContain('It was not done: Mensaje M-1')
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
    const toastError = vi.spyOn(toast, 'error')
    const deck = await mountDeck()
    const receipt = () => document.querySelector('[data-decidir-recibos] li')
    receipt().querySelector('button').click()
    await deck.settle()
    expect(of('cancelar')).toHaveLength(1)
    expect(toastError).toHaveBeenCalledWith(
      'It could not be undone. Try again.',
    )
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
    const toastError = vi.spyOn(toast, 'error')
    const deck = await mountDeck()
    const receipt = () => document.querySelector('[data-decidir-recibos] li')
    receipt().querySelector('button').click()
    await deck.settle()
    expect(of('hoy')).toHaveLength(2)
    expect(toastError).toHaveBeenCalledWith(
      'Ya se hizo: usa «Deshacer» en su recibo.',
    )
    expect(receipt().textContent).toContain('Mensaje enviado a Ana')
    // the receipt as the door has it now: no «Deshacer» left to tap
    expect(receipt().querySelector('button')).toBeNull()
    deck.app.unmount()
  })
})
