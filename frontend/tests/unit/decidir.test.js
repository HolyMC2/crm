// «Por decidir» (/crm/decidir) and the kit's decision card: what a release
// decides (the 100 ms velocity window, the thresholds, the thread's sideways
// lock), what each swipe, key or button calls on doco's door, the card's
// states, and the deck deciding the card on top through mesa.decidir.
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
import {
  allowedOf,
  chipRows,
  deckCards,
  intentOf,
  keyAction,
  stateFrom,
  toQuery,
} from '@/utils/decidir'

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

describe('what a swipe, a key or a button calls on the door', () => {
  it('right decides the chosen option, left the «No», up edits, down puts off', () => {
    const view = cardView(row('PC-1'))
    expect(intentOf('right', view)).toEqual({
      call: 'decidir',
      option: 'aplicar',
    })
    expect(intentOf('left', view)).toEqual({
      call: 'decidir',
      option: 'saltar',
    })
    expect(intentOf('up', view)).toEqual({ sheet: 'edit' })
    expect(intentOf('down', view)).toEqual({ sheet: 'later' })
    // a product proposal is the shop's own: it can be passed on
    expect(intentOf('pass', view)).toEqual({ sheet: 'pass' })
    const reason = cardView(
      row(
        'PC-2',
        {},
        {
          options: [
            { key: 'aprobar', label: 'Aprobar', recommended: true },
            {
              key: 'rechazar',
              label: 'No aprobar',
              effect: 'read',
              needs: 'reason',
            },
          ],
        },
      ),
    )
    expect(intentOf('left', reason)).toEqual({
      sheet: 'reason',
      option: 'rechazar',
    })
    expect(allowedOf(reason)).toMatchObject({ right: 'fly', left: 'open' })
    // the assistant's own cards never go to someone else; a screen's row decides nothing here
    expect(
      intentOf('pass', cardView({ ...row('R'), kind: 'asistente' })),
    ).toBeNull()
    expect(allowedOf(cardView(row('PC-3', { act: false })))).toEqual({
      right: '',
      left: '',
      up: '',
      down: '',
    })
  })

  it('keys: → ← ↑ ↓ Space X Z P D N ⌘↵', () => {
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
      ].map((k) => key(k)),
    ).toEqual([
      'yes',
      'no',
      'edit',
      'later',
      'next',
      'no',
      'undo',
      'pass',
      'later',
      'note',
    ])
    expect(key('Enter', { metaKey: true })).toBe('yes')
    expect(key('x', { ctrlKey: true })).toBeNull()
  })

  it('the URL keeps the filters and the view; chips count areas and kinds; the deck sorts', () => {
    const state = stateFrom(
      { area: 'inventario', vista: 'lista', orden: 'nope' },
      { sort: 'dinero' },
    )
    expect(state).toEqual({
      view: 'lista',
      sort: 'dinero',
      area: 'inventario',
      kind: '',
    })
    expect(toQuery(state)).toEqual({
      area: 'inventario',
      vista: 'lista',
      orden: 'dinero',
    })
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
    expect(deckCards(rows, { sort: 'dinero' }).map((c) => c.row.name)).toEqual([
      'B',
      'A',
      'C',
    ])
    expect(
      deckCards(rows, { area: 'inventario' }).map((c) => c.row.name),
    ).toEqual(['A', 'C'])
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
})

describe('the deck (/crm/decidir)', () => {
  afterEach(() => {
    document.body.replaceChildren()
    vi.unstubAllGlobals()
  })

  it('decides the card on top through the door, as shown, and the next one comes up', async () => {
    const calls = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url, init) => {
        const method = String(url).split('.').pop()
        const args = JSON.parse(init.body || '{}')
        calls.push([method, args])
        const answer = {
          lista: {
            rows: [row('PC-1'), row('PC-2')],
            kinds: [{ key: 'propuestas', label: 'Productos' }],
            count: 2,
          },
          hoy: { hechas: 4, regla: 1, recibos: [] },
          decidir: {
            accion: 'ACC-1',
            estado: 'Aplicada',
            recibo: 'Nombre cambiado',
            deshacer: true,
          },
          antes: { rows: [] },
        }[method]
        return { ok: true, json: async () => ({ message: answer }) }
      }),
    )
    window.__ = (text, args) =>
      String(text).replace(/\{(\d+)\}/g, (_, i) => args?.[i] ?? '')
    // a phone: one card, no record pane beside it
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
      for (let i = 0; i < 6; i++) {
        await new Promise((r) => setTimeout(r, 0))
        await nextTick()
      }
    }
    await settle()
    const top = () =>
      el.querySelector(
        '[data-decidir-mazo] article.relative [data-decide-title]',
      )?.textContent
    expect(top()).toBe('Funda PC-1')
    expect(el.querySelector('[data-decidir-posicion]').textContent).toBe(
      '1 of 2',
    )
    expect(el.querySelector('[data-decidir-hecho]').textContent.trim()).toBe(
      '4',
    )
    el.querySelector(
      '[data-decidir-mazo] article.relative [data-decide="yes"]',
    ).click()
    await settle()
    expect(calls.find(([m]) => m === 'decidir')[1]).toMatchObject({
      card: 'propuestas:Propuesta Cambio:PC-1',
      opcion: 'aplicar',
      huella: 'h-PC-1',
    })
    expect(top()).toBe('Funda PC-2')
    expect(el.querySelector('[data-decidir-hecho]').textContent.trim()).toBe(
      '5',
    )
    expect(el.querySelector('[data-decidir-ultimo]').textContent).toContain(
      'Nombre cambiado',
    )
    app.unmount()
  })
})
