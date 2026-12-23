import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, reactive } from 'vue'
import {
  alcanceTexto,
  conMeta,
  fechasDelMes,
  filasSemana,
  gastoEnFuentes,
  ordenGastos,
  paginaDe,
  semanaTexto,
} from '@/components/dinero/pronostico'
import Pronostico from '@/pages/Pronostico.vue'

// Tu dinero › Pronóstico: «7 días / 30 días», «Sí cuenta / No» and the goal,
// settings and expense sheets answer at the tap (pages/Pronostico.vue on
// composables/useTapWrites.js); the writes go without the forecast (pagina=0)
// and one read of it follows a run of them.

const state = vi.hoisted(() => ({
  call: vi.fn(),
  route: null,
  replace: vi.fn(),
}))
vi.mock('frappe-ui', async () => ({
  call: (...args) => state.call(...args),
  toast: { success: vi.fn(), error: vi.fn() },
  Button: (await import('@/components/ui/Button.vue')).default,
}))
vi.mock('@/components/ui', async () => {
  const { h } = await import('vue')
  return {
    AppBar: {
      props: ['title', 'loading', 'scopes', 'scope'],
      emits: ['update:scope'],
      setup:
        (p, { slots, emit }) =>
        () =>
          h('header', { 'data-loading': p.loading || undefined }, [
            h('h1', p.title),
            ...(p.scopes || []).map((s) =>
              h(
                'button',
                {
                  'data-scope': s.value,
                  onClick: () => emit('update:scope', s.value),
                },
                s.label,
              ),
            ),
            slots.actions?.(),
          ]),
    },
    BottomSheet: {
      props: ['open', 'title'],
      setup:
        (p, { slots }) =>
        () =>
          p.open
            ? h('div', { 'data-sheet': p.title }, [
                slots.default?.(),
                h('footer', { 'data-sheet-actions': '' }, slots.actions?.()),
              ])
            : null,
    },
    chipClass: (await import('@/components/ui/chipClass')).chipClass,
    ChipGroup: (await import('@/components/ui/ChipGroup.vue')).default,
    ExpandTransition: (await import('@/components/ui/ExpandTransition.vue'))
      .default,
    Field: (await import('@/components/ui/Field.vue')).default,
    Segmented: (await import('@/components/ui/Segmented.vue')).default,
    Switch: (await import('@/components/ui/Switch.vue')).default,
  }
})
vi.mock('vue-router', async () => {
  const { h } = await import('vue')
  return {
    RouterLink: {
      props: ['to'],
      setup:
        (_p, { slots, attrs }) =>
        () =>
          h(
            'a',
            { ...attrs, 'data-to': JSON.stringify(_p.to) },
            slots.default?.(),
          ),
    },
    useRoute: () => state.route,
    useRouter: () => ({ replace: state.replace }),
  }
})

const API = 'doco.workspaces.pronostico'
const fila = (fecha, saldo) => ({
  fecha,
  entra: 0,
  sale: 0,
  saldo,
  bajo: saldo - 500,
  alto: saldo + 500,
})
const renta = (en = 'banda') => ({
  fecha: '2026-12-25',
  fuente: 'recurrentes',
  etiqueta: en === 'banda' ? 'Renta (sin confirmar)' : 'Renta',
  monto: -12000,
  en,
})
const nomina = {
  fuente: 'nomina',
  nombre: 'Nómina',
  base: -8500,
  banda: 0,
  n: 1,
  lineas: [
    {
      fecha: '2026-12-21',
      fuente: 'nomina',
      etiqueta: 'Nómina del periodo',
      monto: -8500,
      en: 'base',
    },
  ],
}
const recurrentes = (lineas = [renta()]) => ({
  fuente: 'recurrentes',
  nombre: 'Gastos que se repiten',
  base: lineas.filter((l) => l.en === 'base').reduce((a, l) => a + l.monto, 0),
  banda: lineas
    .filter((l) => l.en === 'banda')
    .reduce((a, l) => a + l.monto, 0),
  n: lineas.length,
  lineas,
})

// What estado answers: 7 days on top and the 30 under «horizontes».
function estado(extra = {}) {
  return {
    company: 'Mi Empresa',
    currency: 'MXN',
    hoy: '2026-12-19',
    dias: 7,
    apertura: { monto: 8000, cuentas: [] },
    filas: [fila('2026-12-20', 9000), fila('2026-12-21', 500)],
    final: 500,
    bajo: fila('2026-12-21', 500),
    piso: { monto: 0, de: 'cero' },
    falta: null,
    fuentes: [nomina],
    avisos: [],
    ventas: {
      llevas: 40000,
      pronostico: 90000,
      meta: 100000,
      falta: 10000,
      llega: false,
    },
    recurrentes: [
      {
        cuenta: 'Renta - E',
        concepto: 'Renta',
        monto: 12000,
        dia: 25,
        estado: 'sugerido',
        meses: 3,
      },
      {
        cuenta: 'Luz - E',
        concepto: 'Luz',
        monto: 900,
        dia: 3,
        estado: 'confirmado',
      },
    ],
    ajustes: { horizonte: 7, avisar: true, cuidar_colchon: true, minimo: 0 },
    todas_las_fuentes: [
      { fuente: 'nomina', nombre: 'Nómina', cuenta: true },
      { fuente: 'recurrentes', nombre: 'Gastos que se repiten', cuenta: true },
    ],
    can_edit: true,
    horizontes: {
      30: {
        dias: 30,
        filas: [fila('2026-12-20', 9000), fila('2027-01-18', 41000)],
        final: 41000,
        bajo: fila('2026-12-20', 9000),
        falta: null,
        fuentes: [nomina, recurrentes()],
      },
    },
    ...extra,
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
  Object.assign(new Error(`${API}.guardar ValidationError`), {
    exc_type: 'ValidationError',
    messages: [sentence],
  })

const flush = async () => {
  for (let i = 0; i < 8; i++) {
    await Promise.resolve()
    await nextTick()
  }
}

describe('pronostico al toque', () => {
  let host, app, writes, reads, waiting
  // the server: estado answers a copy of `reads[0]` (the next one while there are more),
  // or waits in `waiting` once a test sets it; writes wait in `writes`
  beforeEach(() => {
    state.call.mockReset()
    state.route = reactive({ query: {}, params: {} })
    writes = []
    reads = [estado()]
    waiting = null
    state.call.mockImplementation((method, args) => {
      if (method === `${API}.estado` && waiting) {
        const r = { args, ...held() }
        waiting.push(r)
        return r.promise
      }
      if (method === `${API}.estado`)
        return Promise.resolve(
          structuredClone(reads.length > 1 ? reads.shift() : reads[0]),
        )
      const w = { method, args, ...held() }
      writes.push(w)
      return w.promise
    })
    host = document.createElement('div')
    document.body.appendChild(host)
  })
  afterEach(() => {
    app?.unmount()
    host.remove()
    vi.useRealTimers()
  })
  const mount = async () => {
    app = createApp({ render: () => h(Pronostico) })
    app.config.globalProperties.__ = (...args) => window.__(...args)
    app.mount(host)
    await flush()
  }
  const $ = (sel) => host.querySelector(sel)
  const segment = (i) => $(`[data-ui-segmented] [data-index="${i}"]`)
  const estadoCalls = () =>
    state.call.mock.calls.filter(([m]) => m === `${API}.estado`).length

  it('7 días / 30 días repaints at the tap from what the page holds', async () => {
    await mount()
    expect($('[data-pronostico-hero]').textContent).toContain('En 7 días')
    segment(1).click()
    await nextTick()
    expect(segment(1).getAttribute('aria-checked')).toBe('true')
    expect($('[data-pronostico-hero]').textContent).toContain('En 30 días')
    expect($('[data-pronostico-hero]').textContent).toContain('$41,000.00')
    expect($('[data-pronostico-fuente="recurrentes"]').textContent).toContain(
      '$12,000.00 posible',
    )
    await flush()
    // remembered for the next visit by a write without the forecast; nothing is read
    expect(writes.map((w) => w.args)).toEqual([
      {
        company: 'Mi Empresa',
        cambios: JSON.stringify({ horizonte: 30 }),
        pagina: 0,
      },
    ])
    expect(estadoCalls()).toBe(1)
  })

  it('fast taps leave the horizon tapped last, on screen and remembered', async () => {
    await mount()
    for (const i of [1, 0, 1, 0, 1, 0]) {
      segment(i).click()
      await nextTick()
    }
    await flush()
    expect($('[data-pronostico-hero]').textContent).toContain('En 7 días')
    // one write in flight (30), the taps after it fold into one more
    expect(writes.length).toBe(1)
    writes[0].answer({})
    await flush()
    expect(writes.length).toBe(2)
    writes[1].answer({})
    await flush()
    expect(writes.map((w) => JSON.parse(w.args.cambios).horizonte)).toEqual([
      30, 7,
    ])
    expect(segment(0).getAttribute('aria-checked')).toBe('true')
    expect(estadoCalls()).toBe(1)
  })

  // What estado answers for 90 days: 13 weeks and no other horizon.
  const semana = (desde, hasta, saldo, minimo = saldo) => ({
    desde,
    hasta,
    entra: 1000,
    sale: 700,
    saldo,
    minimo,
  })
  const trece = (extra = {}) => {
    const { horizontes: _none, ...one } = estado()
    return {
      ...one,
      dias: 90,
      final: 9100,
      alcanza: { hasta: null, semanas: 31 },
      semanas: [
        semana('2026-12-20', '2026-12-26', 8300),
        semana('2026-12-27', '2027-01-02', 8600, -50),
        semana('2027-01-03', '2027-01-09', 9100),
      ],
      vencido: {
        cobrar: { monto: 1500.4, n: 2 },
        pagar: { monto: 0, n: 0 },
      },
      ...extra,
    }
  }

  it('13 semanas reads them once, lists each week and is never kept as the horizon', async () => {
    reads = [estado(), trece()]
    await mount()
    segment(2).click()
    await flush()
    expect(state.call.mock.lastCall).toEqual([`${API}.estado`, { dias: 90 }])
    expect($('[data-pronostico-hero]').textContent).toContain('En 13 semanas')
    expect($('[data-pronostico-alcance]').textContent).toContain('31')
    const rows = [...host.querySelectorAll('[data-pronostico-semana]')]
    expect(rows).toHaveLength(3)
    // starts with, in, out, net, left: each week starts with what the last left
    expect(
      [...rows[1].querySelectorAll('[role="cell"]')].map((c) =>
        c.textContent.trim(),
      ),
    ).toEqual([
      '27 dic27 dic – 2 ene',
      '$8,300',
      '$1,000',
      '$700',
      '$300',
      '$8,600',
    ])
    // the whole window: today's money, all in, all out, the difference, the end
    expect(
      [
        ...$('[data-pronostico-semanas-total]').querySelectorAll(
          '[role="cell"]',
        ),
      ].map((c) => c.textContent.trim()),
    ).toEqual(['Total', '$8,000', '$3,000', '$2,100', '$1,100', '$9,100'])
    // a week that ends well but dips under the floor is marked
    expect(rows[1].innerHTML).toContain('text-ink-red-7')
    expect(rows[0].innerHTML).not.toContain('text-ink-red-7')
    expect(
      host.querySelectorAll('[data-pronostico-barras] [title]'),
    ).toHaveLength(3)
    // back to 30 at the tap, from what the page still holds
    segment(1).click()
    await nextTick()
    expect($('[data-pronostico-hero]').textContent).toContain('En 30 días')
    await flush()
    expect(estadoCalls()).toBe(2)
    expect(writes.map((w) => JSON.parse(w.args.cambios))).toEqual([
      { horizonte: 30 },
    ])
  })

  it('an answer for 13 weeks never shows under another horizon', async () => {
    await mount()
    waiting = []
    segment(2).click()
    await flush()
    segment(0).click()
    await flush()
    waiting[0].answer(trece())
    await flush()
    expect($('[data-pronostico-hero]').textContent).toContain('En 7 días')
    expect($('[data-pronostico-semanas]')).toBeNull()
  })

  it('?dias=90 opens on the 13 weeks; another company keeps them', async () => {
    state.route = reactive({ query: { dias: '90' }, params: {} })
    reads = [trece({ empresas: ['Mi Empresa', 'Tienda Sur'] })]
    await mount()
    expect(state.call.mock.calls[0]).toEqual([`${API}.estado`, { dias: 90 }])
    expect(segment(2).getAttribute('aria-checked')).toBe('true')
    $('[data-scope="Tienda Sur"]').click()
    expect(state.replace).toHaveBeenLastCalledWith({
      query: { empresa: 'Tienda Sur', dias: '90' },
    })
  })

  it('what is overdue opens the list that collects it, only the side that has some', async () => {
    reads = [trece()]
    await mount()
    const links = [...host.querySelectorAll('[data-pronostico-vencido]')]
    expect(links.map((a) => a.dataset.pronosticoVencido)).toEqual(['cobrar'])
    expect(links[0].textContent).toContain('$1,500')
    expect(JSON.parse(links[0].dataset.to)).toEqual({
      name: 'Cobranza',
      query: { segment: 'vencidas', company: 'Mi Empresa' },
    })
  })

  it('a refused horizon keeps the screen and says why', async () => {
    const { toast } = await import('frappe-ui')
    await mount()
    segment(1).click()
    await flush()
    writes[0].fail(refusal('Solo el dueño cambia el pronóstico.'))
    await flush()
    expect($('[data-pronostico-hero]').textContent).toContain('En 30 días')
    expect(toast.error).toHaveBeenCalledWith(
      'No se guardó «30 días». Solo el dueño cambia el pronóstico.',
    )
  })

  it('«No» answers the row and «Gastos que se repiten» at the tap; one read follows the run', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    await mount()
    segment(1).click()
    await flush()
    writes[0].answer({})
    await flush()
    $('[data-pronostico-gasto-no="Renta - E"]').click()
    await nextTick()
    expect($('[data-pronostico-gasto-no="Renta - E"]')).toBeNull()
    expect($('[data-pronostico-gasto="Renta - E"]').textContent).toContain(
      'No cuenta',
    )
    // its only line left the source, so the source leaves too
    expect($('[data-pronostico-fuente="recurrentes"]')).toBeNull()
    await flush()
    expect(writes[1].args).toEqual({
      company: 'Mi Empresa',
      cambios: JSON.stringify({
        gastos: [{ cuenta: 'Renta - E', estado: 'descartado' }],
      }),
      pagina: 0,
    })
    writes[1].answer({})
    await flush()
    expect(estadoCalls()).toBe(1)
    await vi.advanceTimersByTimeAsync(500)
    await flush()
    expect(estadoCalls()).toBe(2)
    expect(state.call.mock.lastCall[1]).toEqual({ dias: 30 })
  })

  it('«Sí cuenta» counts the expense at the tap; a refusal brings the row and the total back with the reason', async () => {
    await mount()
    segment(1).click()
    await flush()
    writes[0].answer({})
    await flush()
    $('[data-pronostico-gasto-si="Renta - E"]').click()
    await nextTick()
    expect($('[data-pronostico-gasto="Renta - E"]').textContent).toContain(
      '$12,000.00 el día 25 cada mes',
    )
    expect($('[data-pronostico-gasto-editar="Renta - E"]')).not.toBeNull()
    expect(
      $('[data-pronostico-fuente="recurrentes"]').textContent.trim(),
    ).toContain('−$12,000.00')
    await flush()
    writes[1].fail(refusal('Ese gasto no es una cuenta de Mi Empresa.'))
    await flush()
    expect($('[data-pronostico-gasto-si="Renta - E"]')).not.toBeNull()
    expect($('[data-pronostico-fuente="recurrentes"]').textContent).toContain(
      '$12,000.00 posible',
    )
    expect($('[data-pronostico-recurrentes]').textContent).toContain(
      'Ese gasto no es una cuenta de Mi Empresa.',
    )
  })

  it('a lost answer is settled by the read after the run, which says what the server kept', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    await mount()
    $('[data-pronostico-gasto-no="Renta - E"]').click()
    await flush()
    writes[0].fail(new TypeError('Failed to fetch'))
    await flush()
    // no answer is no refusal: the row stays as tapped until the read
    expect($('[data-pronostico-gasto="Renta - E"]').textContent).toContain(
      'No cuenta',
    )
    await vi.advanceTimersByTimeAsync(500)
    await flush()
    expect($('[data-pronostico-gasto-no="Renta - E"]')).not.toBeNull()
    expect($('[data-pronostico-recurrentes]').textContent).toContain(
      'Revisa tu conexión e inténtalo de nuevo.',
    )
  })

  it('the goal sheet closes at the tap with the new goal; the same goal writes nothing; a refusal reopens it as typed', async () => {
    await mount()
    $('[data-pronostico-meta-editar]').click()
    await flush()
    $('[data-pronostico-meta-guardar]').click()
    await flush()
    expect($('[data-sheet="Meta de ventas del mes"]')).toBeNull()
    expect(writes.length).toBe(0)

    $('[data-pronostico-meta-editar]').click()
    await flush()
    const input = $('[data-pronostico-meta-sheet] input')
    input.value = '120000'
    input.dispatchEvent(new Event('input'))
    await nextTick()
    $('[data-pronostico-meta-guardar]').click()
    await nextTick()
    expect($('[data-sheet="Meta de ventas del mes"]')).toBeNull()
    expect($('[data-pronostico-meta]').textContent).toContain(
      'Meta $120,000.00',
    )
    expect($('[data-pronostico-meta]').textContent).toContain(
      'te faltan $30,000.00',
    )
    await flush()
    expect(writes[0].method).toBe(`${API}.meta`)
    expect(writes[0].args).toEqual({
      company: 'Mi Empresa',
      monto: 120000,
      pagina: 0,
    })
    writes[0].fail(refusal('La meta va en cero o más.'))
    await flush()
    expect($('[data-pronostico-meta]').textContent).toContain(
      'Meta $100,000.00',
    )
    expect($('[data-sheet="Meta de ventas del mes"]').textContent).toContain(
      'La meta va en cero o más.',
    )
    expect($('[data-pronostico-meta-sheet] input').value).toBe('120000')
  })

  it('the settings sheet closes at the tap and a source left out leaves «De dónde sale»', async () => {
    await mount()
    $('[data-pronostico-ajustes]').click()
    await flush()
    $('[data-testid="pronostico-fuentes-nomina"]').click()
    await flush()
    $('[data-pronostico-guardar]').click()
    await nextTick()
    expect($('[data-sheet="Ajustes del pronóstico"]')).toBeNull()
    expect($('[data-pronostico-fuente="nomina"]')).toBeNull()
    await flush()
    expect(JSON.parse(writes[0].args.cambios).fuentes).toEqual({
      nomina: false,
      recurrentes: true,
    })
    expect(writes[0].args.pagina).toBe(0)
    // refused: the sheet comes back as typed, the reason in its foot by «Guardar»
    writes[0].fail(refusal('Solo el dueño cambia el pronóstico.'))
    await flush()
    expect($('[data-pronostico-fuente="nomina"]')).not.toBeNull()
    expect(
      $(
        '[data-sheet="Ajustes del pronóstico"] [data-sheet-actions] [data-pronostico-ajustes-problema]',
      ).textContent,
    ).toContain('Solo el dueño cambia el pronóstico.')
    expect(
      $('[data-testid="pronostico-fuentes-nomina"]').getAttribute(
        'aria-pressed',
      ),
    ).toBe('false')
    expect($('[data-pronostico-guardar]').disabled).toBe(false)
  })

  it('the read after a run of answers is silent: no loader in the bar', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    await mount()
    waiting = []
    // «No»: its write, then the read after the run
    $('[data-pronostico-gasto-no="Renta - E"]').click()
    await flush()
    writes[0].answer({})
    await flush()
    await vi.advanceTimersByTimeAsync(500)
    await flush()
    expect(waiting.length).toBe(1)
    expect($('[data-loading]')).toBeNull()
    waiting[0].answer(estado())
    await flush()
    expect($('[data-loading]')).toBeNull()
    // a new goal: its read follows at once, as silent
    $('[data-pronostico-meta-editar]').click()
    await flush()
    const input = $('[data-pronostico-meta-sheet] input')
    input.value = '120000'
    input.dispatchEvent(new Event('input'))
    await nextTick()
    $('[data-pronostico-meta-guardar]').click()
    await flush()
    writes[1].answer({ meta: 120000 })
    await flush()
    await vi.advanceTimersByTimeAsync(10)
    await flush()
    expect(waiting.length).toBe(2)
    expect($('[data-loading]')).toBeNull()
    // it fails: no problem over the page either
    waiting[1].fail(new TypeError('Failed to fetch'))
    await flush()
    expect($('[data-loading]')).toBeNull()
    expect($('[data-pronostico-problema]')).toBeNull()
    expect($('[data-pronostico-meta]').textContent).toContain(
      'Meta $120,000.00',
    )
    // another company is a read the worker waits for: the bar shows it, the
    // old horizon stays selected and the read asks for the company's own
    segment(1).click()
    await flush()
    state.route.query = { empresa: 'Otra Empresa' }
    await flush()
    expect($('[data-loading]')).not.toBeNull()
    expect(segment(1).getAttribute('aria-checked')).toBe('true')
    const other = waiting.at(-1)
    expect(other.args.dias).toBeUndefined()
    other.answer(estado({ company: 'Otra Empresa' }))
    await flush()
    expect($('[data-loading]')).toBeNull()
    expect(segment(0).getAttribute('aria-checked')).toBe('true')
  })

  it('a read that began while the horizon was being saved does not say what is kept', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    await mount()
    waiting = []
    $('[data-pronostico-meta-editar]').click()
    await flush()
    const input = $('[data-pronostico-meta-sheet] input')
    input.value = '120000'
    input.dispatchEvent(new Event('input'))
    await nextTick()
    $('[data-pronostico-meta-guardar]').click()
    await flush()
    segment(1).click()
    await flush()
    // the goal answers; the horizon goes and the goal's read starts beside it
    writes[0].answer({ meta: 120000 })
    await flush()
    await vi.advanceTimersByTimeAsync(10)
    await flush()
    expect(JSON.parse(writes[1].args.cambios)).toEqual({ horizonte: 30 })
    expect(waiting.length).toBe(1)
    writes[1].answer({})
    await flush()
    // read before the horizon was saved: it still says 7
    waiting[0].answer(estado())
    await flush()
    // 30 is kept, so 7 is a change to save
    segment(0).click()
    await flush()
    expect(writes.length).toBe(3)
    expect(JSON.parse(writes[2].args.cambios)).toEqual({ horizonte: 7 })
  })

  it('the expense sheet closes at the tap; unchanged it writes nothing', async () => {
    await mount()
    $('[data-pronostico-gasto-editar="Luz - E"]').click()
    await flush()
    $('[data-pronostico-gasto-guardar]').click()
    await flush()
    expect($('[data-sheet="Luz"]')).toBeNull()
    expect(writes.length).toBe(0)
    $('[data-pronostico-gasto-editar="Luz - E"]').click()
    await flush()
    $('[data-pronostico-gasto-quitar]').click()
    await nextTick()
    expect($('[data-sheet="Luz"]')).toBeNull()
    expect($('[data-pronostico-gasto="Luz - E"]').textContent).toContain(
      'No cuenta',
    )
    await flush()
    expect(JSON.parse(writes[0].args.cambios)).toEqual({
      gastos: [{ cuenta: 'Luz - E', estado: 'descartado' }],
    })
    // refused: the row comes back and the sheet says why in its foot
    writes[0].fail(refusal('Ese gasto no es una cuenta de Mi Empresa.'))
    await flush()
    expect($('[data-pronostico-gasto="Luz - E"]').textContent).not.toContain(
      'No cuenta',
    )
    expect(
      $(
        '[data-sheet="Luz"] [data-sheet-actions] [data-pronostico-gasto-problema]',
      ).textContent,
    ).toContain('Ese gasto no es una cuenta de Mi Empresa.')
  })
})

describe('pronostico al toque: what the page holds', () => {
  it('reads each horizon of an estado answer', () => {
    const page = paginaDe(estado())
    expect(Object.keys(page.cortes)).toEqual(['7', '30'])
    expect(page.cortes[7].final).toBe(500)
    expect(page.cortes[30].final).toBe(41000)
    expect(page.horizontes).toBeUndefined()
  })

  it('places a monthly expense as the forecast does', () => {
    expect(fechasDelMes(31, '2027-02-01', '2027-03-31')).toEqual([
      '2027-02-28',
      '2027-03-31',
    ])
    expect(fechasDelMes(5, '2026-12-20', '2027-01-18')).toEqual(['2027-01-05'])
  })

  it('moves an expense between the band, the base and out', () => {
    const opts = {
      hoy: '2026-12-19',
      dias: 30,
      todas: estado().todas_las_fuentes,
    }
    const antes = {
      concepto: 'Renta',
      estado: 'sugerido',
      monto: 12000,
      dia: 25,
    }
    const si = gastoEnFuentes(
      [nomina, recurrentes()],
      antes,
      {
        ...antes,
        estado: 'confirmado',
      },
      opts,
    )
    expect(si[1]).toMatchObject({ base: -12000, banda: 0, n: 1 })
    expect(si[1].lineas[0]).toMatchObject({ etiqueta: 'Renta', en: 'base' })
    // a new day places it again
    const otro = gastoEnFuentes(
      si,
      { ...antes, estado: 'confirmado' },
      {
        ...antes,
        estado: 'confirmado',
        dia: 2,
      },
      opts,
    )
    expect(otro[1].lineas.map((l) => l.fecha)).toEqual(['2027-01-02'])
    // dismissed, nothing of it is left
    expect(
      gastoEnFuentes(
        [nomina, recurrentes()],
        antes,
        {
          ...antes,
          estado: 'descartado',
        },
        opts,
      ),
    ).toEqual([nomina])
    // a source cut short by the line cap waits for the read
    const capped = { ...recurrentes(), n: 40 }
    expect(
      gastoEnFuentes([capped], antes, { ...antes, estado: 'descartado' }, opts),
    ).toEqual([capped])
  })

  it('weeks add up on screen and say how long the money lasts', () => {
    const [a, b] = filasSemana(
      [
        { desde: '2026-12-22', hasta: '2026-12-28', saldo: 70.1 },
        { desde: '2026-12-29', hasta: '2027-01-04', saldo: 100.3, minimo: 40 },
      ],
      100.2,
      50,
    )
    expect([a.inicia, a.neto, a.corta]).toEqual([100.2, -30.1, false])
    expect([b.inicia, b.neto, b.corta]).toEqual([70.1, 30.2, true])
    expect([semanaTexto(a), semanaTexto(b)]).toEqual([
      '22–28 dic',
      '29 dic – 4 ene',
    ])
    const low = { dias: 90, bajo: '2027-01-26' }
    expect(alcanceTexto({ hasta: '2027-01-24' }, low)).toContain('24 ene')
    expect(alcanceTexto({ hasta: '2027-01-26' }, low)).toBe('')
    expect(alcanceTexto({ semanas: 12 }, low)).toBe('')
    expect(alcanceTexto({ semanas: 20 }, low)).toContain('20')
    expect(alcanceTexto(null, low)).toBe('')
  })

  it('orders the expenses and the goal as the server does', () => {
    expect(
      ordenGastos([
        { cuenta: 'a', estado: 'confirmado', monto: 5 },
        { cuenta: 'b', estado: 'sugerido', monto: 1 },
        { cuenta: 'c', estado: 'descartado', monto: 9 },
      ]).map((g) => g.cuenta),
    ).toEqual(['b', 'c', 'a'])
    expect(
      conMeta({ llevas: 1, pronostico: 90000, meta: null }, 80000),
    ).toMatchObject({ meta: 80000, falta: 0, llega: true })
    expect(conMeta({ pronostico: 1, meta: 5 }, 0)).toMatchObject({
      meta: null,
      falta: null,
    })
  })
})
