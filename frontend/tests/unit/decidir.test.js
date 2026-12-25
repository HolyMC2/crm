// Decisions on «Al día» (/crm/decidir) and the kit's decision card: what a
// release decides (the 100 ms velocity window, the thresholds, the thread's
// sideways lock), what each key does, the card's states, and many cards at
// once (chosen, previewed, applied as one batch, undone together). The deck
// itself: alDia.test.js and alDiaAlToque.test.js.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import {
  releaseDirection,
  releaseVelocity,
  rubberband,
  springAt,
  useSwipeDeck,
} from '@/components/ui/swipe.js'
import DecideCard from '@/components/ui/DecideCard.vue'
import { cardView } from '@/vendor/muelle-shell/contracts'
import { allCards, chipRows, keyAction } from '@/utils/decidir'
import {
  commonOptions,
  linesOf,
  noToAll,
  rangeOf,
  setAll,
  suggestedCount,
  tileFor,
  toggle,
} from '@/utils/lote'

const row = (id, extra = {}, card = {}) => ({
  id: `propuestas:Propuesta Cambio:${id}`,
  kind: 'propuestas',
  kind_label: 'Productos',
  doctype: 'Propuesta Cambio',
  name: id,
  title: `Funda ${id}`,
  requested_at: '2026-12-06 09:00:00',
  act: true,
  url: '/crm/productos',
  ...extra,
  card: {
    kind: 'propuesta',
    area: 'inventario',
    amount: 1250,
    currency: 'MXN',
    options: [
      { key: 'aplicar', label: 'Aplicar', effect: 'write', recommended: true },
      { key: 'saltar', label: 'Saltar', effect: 'read' },
    ],
    editable: [{ key: 'valor', label: 'Nombre', type: 'text', value: 'X' }],
    snapshot_hash: `h-${id}`,
    ...card,
  },
})

describe('the gesture (kit swipe.js)', () => {
  it('reads the release velocity from the last 100 ms, not the whole drag', () => {
    // a slow drag of 1 s that ends in a flick
    const samples = [
      { x: 0, y: 0, t: 0 },
      { x: 40, y: 0, t: 900 },
      { x: 120, y: 0, t: 1000 },
    ]
    expect(releaseVelocity(samples).vx).toBeCloseTo(0.8)
    expect(releaseVelocity([{ x: 0, y: 0, t: 0 }]).vx).toBe(0)
  })

  it('decides past a share of the card or on a flick; a guarded way and a thread decide nothing else', () => {
    const box = { width: 400, height: 500 }
    const all = { right: 'fly', left: 'fly', up: 'open', down: 'open' }
    expect(releaseDirection({ ...box, dx: 150, allowed: all })).toBe('right')
    expect(releaseDirection({ ...box, dx: -150, allowed: all })).toBe('left')
    expect(releaseDirection({ ...box, dx: 60, allowed: all })).toBe('')
    expect(releaseDirection({ ...box, dx: 60, vx: 0.9, allowed: all })).toBe(
      'right',
    )
    // a flick back toward home is no flick
    expect(releaseDirection({ ...box, dx: 60, vx: -0.9, allowed: all })).toBe(
      '',
    )
    expect(releaseDirection({ ...box, dx: 10, dy: -130, allowed: all })).toBe(
      'up',
    )
    expect(releaseDirection({ ...box, dx: 10, dy: 130, allowed: all })).toBe(
      'down',
    )
    expect(
      releaseDirection({ ...box, dx: 150, allowed: { left: 'fly' } }),
    ).toBe('')
    expect(
      releaseDirection({ ...box, dx: 10, dy: -300, lock: 'x', allowed: all }),
    ).toBe('')
    // past the edge it gives less and less
    expect(rubberband(400, 400)).toBeLessThan(200)
    expect(
      springAt(5, {
        from: 100,
        to: 0,
        velocity: 2000,
        damping: 0.8,
        response: 0.3,
      }).value,
    ).toBeCloseTo(0, 1)
  })

  it('in a thread a vertical move is the scroll, a sideways one swipes the card', () => {
    const commits = []
    let swipe
    const app = createApp({
      setup() {
        swipe = useSwipeDeck({
          allowed: () => ({ right: 'open' }),
          lock: () => 'x',
          onCommit: (dir) => commits.push(dir),
        })
        return () => h('div')
      },
    })
    app.mount(document.createElement('div'))
    const el = {
      getBoundingClientRect: () => ({ width: 300, height: 200 }),
      setPointerCapture: vi.fn(),
    }
    const ev = (x, y) => ({
      pointerId: 1,
      clientX: x,
      clientY: y,
      button: 0,
      currentTarget: el,
      target: el,
    })
    swipe.handlers.pointerdown(ev(100, 100))
    swipe.handlers.pointermove(ev(102, 160))
    swipe.handlers.pointerup(ev(102, 160))
    expect([swipe.state.y, commits]).toEqual([0, []])
    swipe.handlers.pointerdown(ev(100, 100))
    swipe.handlers.pointermove(ev(150, 104))
    swipe.handlers.pointermove(ev(220, 104))
    expect(swipe.state.y).toBe(0)
    swipe.handlers.pointerup(ev(220, 104))
    expect(commits).toEqual(['right'])
    app.unmount()
  })
})

describe('what a key does, the chips and the door’s pages', () => {
  it('keys: the arrows do what a swipe does; D, N, P and M open their panel; Space, X, Z, E, «.» and ⌘↵', () => {
    const key = (k, extra = {}) => keyAction({ key: k, ...extra })
    expect(
      [
        'ArrowRight',
        'ArrowLeft',
        'ArrowUp',
        'ArrowDown',
        ' ',
        'x',
        'Z',
        'p',
        'd',
        'n',
        'm',
        'e',
        '.',
      ].map((k) => key(k)),
    ).toEqual([
      'yes',
      'no',
      'muelle',
      'later',
      'next',
      'no',
      'undo',
      'panel:pass',
      'panel:later',
      'panel:note',
      'panel:muelle',
      'edit',
      'more',
    ])
    expect(key('Enter', { metaKey: true })).toBe('yes')
    expect(key('x', { ctrlKey: true })).toBeNull()
  })

  it('chips count the areas and the kinds of decision', () => {
    const rows = [
      row('A'),
      row('B', {}, { area: 'dinero', amount: 9000 }),
      row('C', { kind: 'asistente' }, { amount: null }),
    ]
    expect(
      chipRows(rows, [{ key: 'propuestas', label: 'Productos' }]).map((c) => [
        c.value,
        c.count,
      ]),
    ).toEqual([
      ['', 3],
      ['area:inventario', 2],
      ['area:dinero', 1],
      ['kind:propuestas', 2],
      ['kind:asistente', 1],
    ])
  })

  it('the deck reads every page of the door, each card once', async () => {
    const all = Array.from({ length: 5 }, (_, i) => row(`P${i}`))
    const asked = []
    const page = async (start, size) => {
      asked.push([start, size])
      // a card decided elsewhere between two pages shifts the next one back
      const from = start ? start - 1 : 0
      return {
        rows: all.slice(from, from + size),
        has_more: from + size < all.length,
        kinds: [{ key: 'propuestas', label: 'Productos' }],
        count: all.length,
      }
    }
    const got = await allCards(page, { size: 2 })
    expect(got.rows.map((r) => r.name)).toEqual(['P0', 'P1', 'P2', 'P3', 'P4'])
    expect(got.kinds).toEqual([{ key: 'propuestas', label: 'Productos' }])
    expect(got.has_more).toBe(false)
    expect(asked).toEqual([
      [0, 2],
      [2, 2],
      [4, 2],
    ])
    // a cap on the pages it reads: what is left says so
    const capped = await allCards(page, { size: 2, pages: 2 })
    expect(capped.rows.map((r) => r.name)).toEqual(['P0', 'P1', 'P2'])
    expect(capped.has_more).toBe(true)
  })
})

function mountCard(props) {
  const el = document.createElement('div')
  document.body.appendChild(el)
  const app = createApp({ render: () => h(DecideCard, props) })
  app.mount(el)
  return { el, app }
}

describe('the card (kit DecideCard)', () => {
  afterEach(() => document.body.replaceChildren())

  it('waiting: «Después» and «Pasar», «No», the pencil, the filled verb with the amount', () => {
    const onDecide = vi.fn()
    const { el } = mountCard({
      view: cardView(row('PC-1')),
      passable: true,
      ways: { up: true, down: true },
      money: (n) => `$${n}`,
      onDecide,
    })
    expect(el.querySelector('[data-decide-amount]').textContent.trim()).toBe(
      '$1250',
    )
    expect(el.querySelector('[data-decide="yes"]').textContent.trim()).toBe(
      'Aplicar $1250',
    )
    expect(
      [...el.querySelectorAll('[data-decide]')].map((b) => b.dataset.decide),
    ).toEqual(['later', 'pass', 'no', 'edit', 'yes'])
    el.querySelector('[data-decide="no"]').click()
    expect(onDecide.mock.calls[0][0].key).toBe('saltar')
  })

  it('after the tap: the grace ring with Deshacer, the receipt, a change, a guard', async () => {
    const view = cardView(row('PC-1'))
    const onUndo = vi.fn()
    const espera = mountCard({
      view,
      state: 'espera',
      until: Date.now() + 8000,
      grace: 8000,
      onUndo,
    })
    expect(espera.el.textContent).toMatch(/8 s/)
    espera.el.querySelector('[data-decide="undo"]').click()
    expect(onUndo).toHaveBeenCalled()
    expect(espera.el.querySelector('[data-decide="yes"]')).toBeNull()
    const done = mountCard({
      view,
      state: 'hecha',
      receipt: { text: 'Nombre cambiado', undo: true, to: '/productos/X' },
    })
    expect(done.el.textContent).toContain('Nombre cambiado')
    expect(
      [...done.el.querySelectorAll('[data-decide]')].map(
        (b) => b.dataset.decide,
      ),
    ).toEqual(['undo', 'open'])
    const changed = mountCard({
      view,
      state: 'cambio',
      diff: [{ label: 'Amount', before: '1250', after: '1300' }],
    })
    expect(
      changed.el.querySelector('[data-decide-diff]').textContent,
    ).toContain('1300')
    expect(
      changed.el.querySelector('[data-decide="apply-changed"]'),
    ).not.toBeNull()
    const guarded = mountCard({
      view: cardView(
        row('PC-4', {
          guard: {
            message: 'Activa tu asistente',
            actions: [{ label: 'Activar' }],
          },
        }),
      ),
    })
    expect(
      guarded.el.querySelector('[data-decide-guard]').textContent,
    ).toContain('Activa tu asistente')
    expect(guarded.el.querySelector('[data-decide="yes"]')).toBeNull()
    await nextTick()
  })

  it('a WhatsApp draft reads as the customer will see it, without its marks', () => {
    const { el } = mountCard({
      view: cardView({
        title: 'WhatsApp a Alfonso Maya',
        detail: 'Tu celular ya está listo en *Celulares Doco*.',
        act: true,
        card: {
          kind: 'mensaje',
          lines: [
            { label: '¡Buenas noticias, Alfonso!' },
            { label: 'Tu celular ya está listo en *Celulares Doco*. ✅' },
            { label: '📋 *Orden:* RO-00391' },
          ],
          options: [
            {
              key: 'enviar',
              label: 'Enviar',
              effect: 'send',
              recommended: true,
            },
            { key: 'no', label: 'No enviar' },
          ],
        },
      }),
    })
    expect(el.textContent).toContain('listo en Celulares Doco. ✅')
    expect(el.textContent).toContain('📋 Orden: RO-00391')
    expect(el.textContent).not.toContain('*')
  })
})

describe('«Decidir N»: many cards at once (utils/lote)', () => {
  it('a shift click chooses the range; each line carries its option, note, time or person', () => {
    const views = ['A', 'B', 'C', 'D'].map((id) => cardView(row(id)))
    const ids = views.map((v) => v.id)
    let chosen = toggle(new Set(), rangeOf(ids, '', ids[0]), ids[0])
    chosen = toggle(chosen, rangeOf(ids, ids[0], ids[2], true), ids[2])
    expect([...chosen]).toEqual(ids.slice(0, 3))
    chosen = toggle(chosen, rangeOf(ids, ids[2], ids[1]), ids[1])
    expect([...chosen]).toEqual([ids[0], ids[2]])

    let tiles = Object.fromEntries(views.map((v) => [v.id, tileFor(v)]))
    tiles = setAll(views, chosen, tiles, { nota: 'revisado' })
    tiles[ids[2]] = { ...tiles[ids[2]], despues: 'manana' }
    expect(linesOf(views, tiles, chosen)).toEqual([
      {
        card: ids[0],
        huella: 'h-A',
        opcion: 'aplicar',
        nota: 'revisado',
      },
      { card: ids[2], huella: 'h-C', despues: 'manana' },
    ])
    const no = noToAll(views, new Set([ids[3]]), tiles, 'ya no')
    expect(no.tiles[ids[3]]).toMatchObject({ opcion: 'saltar', nota: 'ya no' })
    expect(commonOptions(views, chosen).map((o) => o.key)).toEqual([
      'aplicar',
      'saltar',
    ])
    expect(suggestedCount({ propuestas: 3, hallazgo: 2 }, {})).toBe(5)
    expect(suggestedCount({ propuestas: 3 }, { kind: 'propuestas' })).toBe(3)
  })

  async function mountDeck(answers) {
    const calls = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url, init) => {
        const method = String(url).split('.').pop()
        const args = JSON.parse(init.body || '{}')
        calls.push([method, args])
        return { ok: true, json: async () => ({ message: answers[method] }) }
      }),
    )
    window.__ = (text, args) =>
      String(text).replace(/\{(\d+)\}/g, (_, i) => args?.[i] ?? '')
    window.innerWidth = 412
    const { default: Decidir } = await import('@/pages/AlDia.vue')
    // the sheets load on their first open
    await import('@/components/decidir/LoteGrid.vue')
    await import('@/components/decidir/LoteBar.vue')
    await import('@/components/decidir/LoteSheet.vue')
    await import('@/components/decidir/LoteTileSheet.vue')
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
      for (let i = 0; i < 10; i++) {
        await new Promise((r) => setTimeout(r, 0))
        await nextTick()
      }
    }
    await settle()
    // «⋯» on the head, then one of its rows
    const more = async (accion) => {
      await import('@/components/aldia/AlDiaMas.vue')
      el.querySelector('[data-al-dia-mas-abrir]').click()
      await settle()
      document.querySelector(`[data-accion="${accion}"]`).click()
      await settle()
    }
    return { app, el, calls, settle, more }
  }

  const lista = {
    rows: [row('PC-1'), row('PC-2'), row('PC-3')],
    kinds: [{ key: 'propuestas', label: 'Productos' }],
    count: 3,
    sugeridas: { propuestas: 2 },
  }
  const verdict = (id, estado, extra = {}) => ({
    n: 1,
    card: `propuestas:Propuesta Cambio:${id}`,
    titulo: `Funda ${id}`,
    estado,
    opcion: 'aplicar',
    opcion_label: 'Aplicar',
    huella: `h-${id}`,
    monto: 1250,
    moneda: 'MXN',
    efecto: 'write',
    ...extra,
  })

  it('chosen cards are previewed with their totals, applied as one batch and undone together', async () => {
    const { app, el, calls, settle, more } = await mountDeck({
      lista,
      hoy: { hechas: 0, regla: 0, recibos: [] },
      antes: { rows: [] },
      preview: {
        lineas: [
          verdict('PC-1', 'lista'),
          verdict('PC-2', 'bloqueada', {
            por_que: 'Esto se decide en Gastos.',
          }),
        ],
        totales: [{ moneda: 'MXN', monto: 1250, n: 1 }],
        grupos: [],
      },
      aplicar_lote: {
        lote: 'LT-1',
        deshacer_todo: true,
        lineas: [
          {
            card: 'propuestas:Propuesta Cambio:PC-1',
            titulo: 'Funda PC-1',
            estado: 'Aplicada',
            recibo: 'Aplicada',
          },
          {
            card: 'propuestas:Propuesta Cambio:PC-2',
            titulo: 'Funda PC-2',
            estado: 'fuera',
            recibo: 'Esto se decide en Gastos.',
          },
        ],
      },
      deshacer_lote: { lote: 'LT-1' },
    })
    await more('varias')
    const tile = (id) =>
      el.querySelector(
        `[data-lote-tile="propuestas:Propuesta Cambio:${id}"] button`,
      )
    expect(tile('PC-1').getAttribute('aria-pressed')).toBe('true')
    tile('PC-2').click()
    await settle()
    expect(document.querySelector('[data-lote-revisar]').textContent).toContain(
      'Review 2',
    )
    document.querySelector('[data-lote-revisar]').click()
    await settle()
    const preview = calls.find(([m]) => m === 'preview')[1]
    expect(preview.lineas.map((l) => l.card)).toEqual([
      'propuestas:Propuesta Cambio:PC-1',
      'propuestas:Propuesta Cambio:PC-2',
    ])
    expect(document.querySelector('[data-lote-totales]').textContent).toContain(
      '1,250',
    )
    expect(document.querySelector('[data-lote-fuera]').textContent).toContain(
      'Gastos',
    )
    const apply = document.querySelector('[data-lote-aplicar]')
    expect(apply.textContent).toContain('Apply 1')
    apply.click()
    await settle()
    const sent = calls.find(([m]) => m === 'aplicar_lote')[1]
    expect(sent.lineas).toEqual(preview.lineas)
    expect(sent.request_id).toMatch(/^mesa-/)
    expect(document.querySelector('[data-lote-resumen]').textContent).toBe(
      '1 done, 1 left out',
    )
    document.querySelector('[data-lote-deshacer]').click()
    await settle()
    expect(calls.find(([m]) => m === 'deshacer_lote')[1]).toEqual({
      lote: 'LT-1',
    })
    app.unmount()
  })

  it('«Aplicar las N sugeridas»: the button, then «Aplicar N»', async () => {
    const { app, calls, settle, more } = await mountDeck({
      lista,
      hoy: { hechas: 0, regla: 0, recibos: [] },
      antes: { rows: [] },
      sugeridas: {
        lineas: [verdict('PC-1', 'lista'), verdict('PC-3', 'lista')],
        totales: [],
        grupos: [],
      },
      aplicar_lote: { lote: 'LT-2', lineas: [], deshacer_todo: false },
    })
    await more('sugeridas')
    document.querySelector('[data-lote-aplicar]').click()
    await settle()
    expect(calls.find(([m]) => m === 'aplicar_lote')[1].lineas).toEqual([
      {
        card: 'propuestas:Propuesta Cambio:PC-1',
        opcion: 'aplicar',
        huella: 'h-PC-1',
      },
      {
        card: 'propuestas:Propuesta Cambio:PC-3',
        opcion: 'aplicar',
        huella: 'h-PC-3',
      },
    ])
    app.unmount()
  })
})
