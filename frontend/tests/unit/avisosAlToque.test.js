// Avisos del banco at the tap: a decision («Registrar», «Asignar», «Es un
// movimiento nuevo», «No es un movimiento», «Sí, es esa», «No es esa», «Quitar»)
// takes its row off and paints its receipt before the books answer; decisions
// go one by one in tap order and one resumen read follows a run; a refusal
// brings the row back as typed with the reason on it; an answer that never came
// reads the page before it says anything, and its «Reintentar» only sends what
// the row still holds; «Quitar» takes two taps, never one double click.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'

vi.mock('frappe-ui', async () =>
  (await import('./helpers/frappeUi.js')).frappeUi(['Button', 'call']),
)

vi.mock('@/components/ui', async (importOriginal) => {
  const real = await importOriginal()
  const { h: render } = await import('vue')
  return {
    ...real,
    AppBar: { props: ['title'], setup: (p) => () => render('h1', p.title) },
  }
})
vi.mock('@/composables/liveList', () => ({
  useLiveList: () => ({ fresh: { value: new Set() }, mark: () => {} }),
}))

const CUENTAS = [
  {
    bank_account: 'BA-1',
    nombre: 'BBVA Débito',
    avisos: true,
    conexion: { enabled: 1, source: 'Avisos' },
  },
]
// two accounts: the worker picks one
const DOS_CUENTAS = [
  ...CUENTAS,
  {
    bank_account: 'BA-2',
    nombre: 'Santander Crédito',
    avisos: true,
    conexion: { enabled: 1, source: 'Avisos' },
  },
]
const aviso = (name, over = {}) => ({
  name,
  canal: 'App',
  app_nombre: 'BBVA',
  recibido_en: '2026-12-19 09:00:00',
  tipo: 'Cargo',
  importe: 480,
  contraparte: 'FERRETERIA',
  texto: 'Compraste $480.00 en FERRETERIA',
  estado: 'Por asignar',
  ...over,
})
const PAGE = () => ({
  por_revisar: [
    aviso('A-1', { estado: 'Sin leer', tipo: '', importe: 0 }),
    aviso('A-2'),
    aviso('A-3', { estado: 'Posible duplicado', importe: 245 }),
  ],
  pares: [
    {
      name: 'P-1',
      importe: 500,
      par_diferencia: 75,
      fila: { description: 'RESTAURANTE', withdrawal: 575 },
    },
  ],
  no_aparecen: [
    {
      name: 'M-1',
      date: '2026-12-12',
      withdrawal: 120,
      deposit: 0,
      description: 'CAFETERIA',
    },
  ],
  cuentas: CUENTAS,
  telefonos: [],
  recientes: [],
  buzones: [],
})

function deferred() {
  let resolve
  const promise = new Promise((r) => (resolve = r))
  return { promise, resolve }
}
const refusal = (message) => ({
  ok: false,
  status: 417,
  json: async () => ({
    exc_type: 'ValidationError',
    _server_messages: JSON.stringify([JSON.stringify({ message })]),
  }),
  text: async () =>
    JSON.stringify({
      exc_type: 'ValidationError',
      _server_messages: JSON.stringify([JSON.stringify({ message })]),
    }),
})

/**
 * The books: resumen lists what nobody decided yet; `answer(method, args)` answers
 * a write (a message, a refusal response, or a throw for an answer that never came)
 * and `keep(method, args)` says whether the books kept it; `recientes` is what
 * they hold in an account; `cuentas` the accounts that receive notices.
 */
function books(
  answer = async () => ({ ok: true }),
  keep = () => true,
  cuentas = CUENTAS,
) {
  const calls = []
  const flight = { now: 0, most: 0 }
  const decided = new Set()
  const recientes = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url, init) => {
      const method = String(url).split('.').pop()
      const args = JSON.parse(init?.body || '{}')
      calls.push([method, args])
      let message
      if (method === 'resumen') {
        const page = { ...PAGE(), cuentas, recientes: [...recientes] }
        page.por_revisar = page.por_revisar.filter((a) => !decided.has(a.name))
        page.pares = page.pares.filter((p) => !decided.has(p.name))
        page.no_aparecen = page.no_aparecen.filter((m) => !decided.has(m.name))
        message = page
      } else {
        flight.most = Math.max(flight.most, ++flight.now)
        try {
          const name = args.aviso || args.bank_transaction
          let got
          try {
            got = await answer(method, args)
          } catch (error) {
            if (keep(method, args)) decided.add(name)
            throw error
          }
          if (got && typeof got.json === 'function') return got
          decided.add(name)
          message = got
        } finally {
          flight.now -= 1
        }
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ message }),
        text: async () => JSON.stringify({ message }),
      }
    }),
  )
  return {
    calls,
    flight,
    decided,
    recientes,
    of: (m) => calls.filter(([x]) => x === m),
    writes: () => calls.filter(([x]) => x !== 'resumen'),
  }
}

async function mountPage() {
  if (!vi.isFakeTimers())
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const { default: AvisosBanco } = await import(
    '@/components/bancos/AvisosBanco.vue'
  )
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/bancos/avisos', name: 'Avisos', component: AvisosBanco },
      { path: '/bancos', name: 'Bancos', component: { render: () => null } },
    ],
  })
  router.push('/bancos/avisos?empresa=Tienda')
  await router.isReady()
  const el = document.createElement('div')
  document.body.appendChild(el)
  const app = createApp({ render: () => h(AvisosBanco) })
  app.use(router)
  app.mount(el)
  // Only what is due now runs: the page's quiet read waits 800 ms after a tap,
  // and on a loaded host eight real turns can take longer than that.
  const settle = async () => {
    for (let i = 0; i < 8; i++) {
      await vi.advanceTimersByTimeAsync(0)
      await nextTick()
    }
  }
  await settle()
  const q = (sel) => el.querySelector(sel)
  const byText = (root, text) =>
    [...(root?.querySelectorAll('button') || [])].find(
      (b) => b.textContent.trim() === text,
    )
  return {
    app,
    el,
    settle,
    row: (name) => q(`[data-aviso="${name}"]`),
    tap: (name, label) => byText(q(`[data-aviso="${name}"]`), label).click(),
    pick: async (name, account) => {
      const select = q(`[data-aviso="${name}"] select`)
      select.value = account
      select.dispatchEvent(new Event('change'))
      await nextTick()
    },
    par: (name) => q(`[data-avisos-par="${name}"]`),
    mov: () => q('[data-avisos-no-aparecen] li:not([data-avisos-recibo])'),
    quitar: () => q('[data-avisos-quitar]'),
    receipts: () =>
      [...el.querySelectorAll('[data-avisos-recibo]')].map((r) => ({
        name: r.getAttribute('data-avisos-recibo'),
        text: r.textContent.trim(),
        saving: r.hasAttribute('data-avisos-guardando'),
      })),
    problem: (root) =>
      root?.querySelector('[data-aviso-problema] p')?.textContent.trim() || '',
  }
}

describe('Avisos del banco at the tap', () => {
  afterEach(() => {
    document.body.replaceChildren()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('a decision takes its row off and paints its receipt before the books answer', async () => {
    const gate = deferred()
    const door = books(async () => {
      await gate.promise
      return { name: 'A-2', estado: 'Pendiente' }
    })
    const page = await mountPage()
    expect(page.row('A-2')).not.toBeNull()
    page.tap('A-2', 'Asignar')
    await nextTick()
    expect(page.row('A-2')).toBeNull()
    // the asked state until the books answer
    expect(page.receipts()).toEqual([
      {
        name: 'A-2',
        text: 'Asignando a BBVA Débito: salió $480.00',
        saving: true,
      },
    ])
    // where the row was: between the two notices still waiting
    const order = [
      ...page.el.querySelectorAll('[data-avisos-revisar] > li'),
    ].map(
      (li) =>
        li.getAttribute('data-aviso') || li.getAttribute('data-avisos-recibo'),
    )
    expect(order).toEqual(['A-1', 'A-2', 'A-3'])
    expect(door.of('asignar_aviso')).toEqual([
      [
        'asignar_aviso',
        { company: 'Tienda', aviso: 'A-2', bank_account: 'BA-1' },
      ],
    ])
    gate.resolve()
    await page.settle()
    expect(page.receipts()).toEqual([
      {
        name: 'A-2',
        text: 'Asignado a BBVA Débito: salió $480.00',
        saving: false,
      },
    ])
    expect(page.row('A-2')).toBeNull()
  })

  it('decisions go one by one in tap order, each with its own receipt', async () => {
    const gates = [deferred(), deferred()]
    let n = 0
    const door = books(async () => {
      await gates[n++].promise
      return { ok: true }
    })
    const page = await mountPage()
    page.tap('A-1', 'No es un movimiento')
    page.tap('A-3', 'Es un movimiento nuevo')
    await nextTick()
    expect(page.receipts().map((r) => r.text)).toEqual([
      'Descartando: Compraste $480.00 en FERRETERIA',
      'Registrando como nuevo: salió $245.00',
    ])
    await page.settle()
    expect(door.writes().map(([m, a]) => [m, a.aviso])).toEqual([
      ['descartar_aviso', 'A-1'],
    ])
    gates[0].resolve()
    await page.settle()
    expect(door.writes().map(([m, a]) => [m, a.aviso])).toEqual([
      ['descartar_aviso', 'A-1'],
      ['registrar_aviso', 'A-3'],
    ])
    gates[1].resolve()
    await page.settle()
    expect(door.flight.most).toBe(1)
  })

  it('a run of three decisions reads resumen once, after the run', async () => {
    const door = books()
    const page = await mountPage()
    const before = door.of('resumen').length
    vi.useFakeTimers()
    page.tap('A-1', 'No es un movimiento')
    page.tap('A-2', 'Asignar')
    page.tap('A-3', 'Ya está en Bancos')
    await vi.advanceTimersByTimeAsync(700)
    expect(door.writes()).toHaveLength(3)
    expect(door.of('resumen').length - before).toBe(0)
    await vi.advanceTimersByTimeAsync(200)
    expect(door.of('resumen').length - before).toBe(1)
    await vi.advanceTimersByTimeAsync(5000)
    expect(door.of('resumen').length - before).toBe(1)
    expect(page.receipts().map((r) => [r.name, r.text])).toEqual([
      ['A-1', 'Descartado: Compraste $480.00 en FERRETERIA'],
      ['A-2', 'Asignado a BBVA Débito: salió $480.00'],
      ['A-3', 'Descartado: ya está en Bancos'],
    ])
    expect(page.receipts().every((r) => !r.saving)).toBe(true)
  })

  it('a refusal brings the row back where it was, as typed, with the reason', async () => {
    const gate = deferred()
    const door = books(async () => {
      await gate.promise
      return refusal('Este aviso ya se registró.')
    })
    const page = await mountPage()
    const row = page.row('A-1')
    ;[...row.querySelectorAll('[role="radio"]')]
      .find((b) => b.textContent.includes('Salió dinero'))
      .click()
    await nextTick()
    const input = row.querySelector('input')
    input.value = '480'
    input.dispatchEvent(new Event('input'))
    await nextTick()
    page.tap('A-1', 'Registrar')
    await nextTick()
    expect(page.row('A-1')).toBeNull()
    expect(page.receipts()[0].text).toBe(
      'Registrando en BBVA Débito: salió $480.00',
    )
    const reads = door.of('resumen').length
    gate.resolve()
    await page.settle()
    const back = page.row('A-1')
    expect(back).not.toBeNull()
    expect(page.receipts()).toEqual([])
    expect(page.problem(back)).toBe('Este aviso ya se registró.')
    expect(back.querySelector('[data-aviso-reintentar]')).toBeNull()
    expect(back.querySelector('input').value).toBe('480')
    expect(
      back.querySelector('[role="radio"][aria-checked="true"]').textContent,
    ).toContain('Salió dinero')
    // first in the list again, its buttons live
    expect(
      page.el
        .querySelector('[data-avisos-revisar] > li')
        .getAttribute('data-aviso'),
    ).toBe('A-1')
    expect(door.of('resumen').length).toBe(reads)
    expect(door.of('corregir_aviso')[0][1]).toEqual({
      company: 'Tienda',
      aviso: 'A-1',
      tipo: 'Cargo',
      importe: '480',
      bank_account: 'BA-1',
    })
  })

  it('an answer that never came reads the page first: the receipt stays when the books kept it', async () => {
    const door = books(
      async () => {
        throw new TypeError('Failed to fetch')
      },
      () => true,
    )
    const page = await mountPage()
    const reads = door.of('resumen').length
    page.tap('A-2', 'Asignar')
    await page.settle()
    expect(door.of('resumen').length).toBe(reads + 1)
    expect(page.row('A-2')).toBeNull()
    expect(page.receipts()).toEqual([
      {
        name: 'A-2',
        text: 'Asignado a BBVA Débito: salió $480.00',
        saving: false,
      },
    ])
    expect(page.el.querySelector('[data-aviso-problema]')).toBeNull()
  })

  it('an answer that never came, and the books did not keep it: the row comes back with «Reintentar», which sends the same decision', async () => {
    let fail = true
    const door = books(
      async () => {
        if (fail) throw new TypeError('Failed to fetch')
        return { ok: true }
      },
      () => false,
    )
    const page = await mountPage()
    const reads = door.of('resumen').length
    page.tap('A-2', 'Asignar')
    await nextTick()
    // nothing said before the page is read again
    expect(page.el.querySelector('[data-aviso-problema]')).toBeNull()
    await page.settle()
    expect(door.of('resumen').length).toBe(reads + 1)
    const back = page.row('A-2')
    expect(page.problem(back)).toBe('No se pudo guardar.')
    fail = false
    back.querySelector('[data-aviso-reintentar]').click()
    await nextTick()
    expect(page.row('A-2')).toBeNull()
    await page.settle()
    expect(door.of('asignar_aviso').map(([, a]) => a)).toEqual([
      { company: 'Tienda', aviso: 'A-2', bank_account: 'BA-1' },
      { company: 'Tienda', aviso: 'A-2', bank_account: 'BA-1' },
    ])
    expect(page.receipts()[0]).toMatchObject({ name: 'A-2', saving: false })
  })

  it('a retry the books refuse is read first: a decision kept by the lost call stays', async () => {
    let tries = 0
    const door = books(
      async () => {
        tries += 1
        if (tries === 1) throw new TypeError('Failed to fetch')
        return refusal('Este aviso ya no espera una cuenta.')
      },
      () => false,
    )
    const page = await mountPage()
    page.tap('A-2', 'Asignar')
    await page.settle()
    // the first call was kept after all, but the read before showed it waiting
    door.decided.add('A-2')
    page.row('A-2').querySelector('[data-aviso-reintentar]').click()
    await page.settle()
    expect(page.row('A-2')).toBeNull()
    expect(page.el.querySelector('[data-aviso-problema]')).toBeNull()
    // the same decision: the books hold what was asked
    expect(page.receipts()).toEqual([
      {
        name: 'A-2',
        text: 'Asignado a BBVA Débito: salió $480.00',
        saving: false,
      },
    ])
  })

  it('a pair answered the other way after a lost answer, refused because the first went through, says it was already decided', async () => {
    let tries = 0
    const door = books(
      async () => {
        tries += 1
        if (tries === 1) throw new TypeError('Failed to fetch')
        return refusal(
          'Este aviso ya no tiene una fila del estado que confirmar.',
        )
      },
      () => false,
    )
    const page = await mountPage()
    page.par('P-1').querySelector('[data-avisos-par-si]').click()
    await page.settle()
    expect(page.problem(page.par('P-1'))).toBe('No se pudo guardar.')
    door.decided.add('P-1')
    page.par('P-1').querySelector('[data-avisos-par-no]').click()
    await page.settle()
    expect(page.el.querySelector('[data-aviso-problema]')).toBeNull()
    expect(page.receipts()).toEqual([
      {
        name: 'P-1',
        text: 'Aviso de $500.00: ya estaba decidido',
        saving: false,
      },
    ])
  })

  it('«Sí, es esa» leaves at the tap; a refusal comes back on its own pair with the reason', async () => {
    const gate = deferred()
    books(async (method) => {
      await gate.promise
      return method === 'aceptar_par'
        ? refusal('Este aviso ya no tiene una fila del estado que confirmar.')
        : { ok: true }
    })
    const page = await mountPage()
    page.par('P-1').querySelector('[data-avisos-par-si]').click()
    await nextTick()
    expect(page.par('P-1')).toBeNull()
    expect(page.receipts()[0].text).toBe(
      'Aviso de $500.00: es la fila del estado',
    )
    gate.resolve()
    await page.settle()
    expect(page.problem(page.par('P-1'))).toBe(
      'Este aviso ya no tiene una fila del estado que confirmar.',
    )
    expect(
      page.el.querySelector('[role="alert"]:not([data-aviso-problema])'),
    ).toBeNull()
  })

  it('«Quitar» asks first; the question goes after 3 s or another tap, and the second tap quits at once', async () => {
    const gate = deferred()
    const door = books(async () => {
      await gate.promise
      return { ok: true }
    })
    const page = await mountPage()
    vi.useFakeTimers({ now: new Date(2026, 11, 19, 10) })
    page.quitar().click()
    await nextTick()
    expect(door.of('quitar_movimiento')).toEqual([])
    expect(page.quitar().textContent.trim()).toBe('¿Quitar?')
    await vi.advanceTimersByTimeAsync(3000)
    expect(page.quitar().textContent.trim()).toBe('Quitar')

    page.quitar().click()
    await nextTick()
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    await nextTick()
    expect(page.quitar().textContent.trim()).toBe('Quitar')

    page.quitar().click()
    await vi.advanceTimersByTimeAsync(400)
    page.quitar().click()
    await nextTick()
    expect(page.mov()).toBeNull()
    expect(page.receipts()).toEqual([
      {
        name: 'M-1',
        text: 'Quitando: salió $120.00, sáb 12 dic',
        saving: true,
      },
    ])
    await vi.advanceTimersByTimeAsync(0)
    expect(door.of('quitar_movimiento')).toEqual([
      ['quitar_movimiento', { company: 'Tienda', bank_transaction: 'M-1' }],
    ])
    gate.resolve()
    await vi.advanceTimersByTimeAsync(1000)
    expect(page.receipts()).toEqual([
      {
        name: 'M-1',
        text: 'Quitado: salió $120.00, sáb 12 dic',
        saving: false,
      },
    ])
  })

  it('a double click on «Quitar» only asks', async () => {
    const door = books()
    const page = await mountPage()
    vi.useFakeTimers()
    page.quitar().click()
    await vi.advanceTimersByTimeAsync(120)
    page.quitar().click()
    await vi.advanceTimersByTimeAsync(0)
    expect(page.quitar().textContent.trim()).toBe('¿Quitar?')
    expect(page.receipts()).toEqual([])
    expect(door.of('quitar_movimiento')).toEqual([])
  })

  it('after a lost answer, a row the worker changed sends what it holds: «Reintentar» goes', async () => {
    let fail = true
    const door = books(
      async () => {
        if (fail) throw new TypeError('Failed to fetch')
        return { name: 'A-2', estado: 'Pendiente' }
      },
      () => false,
      DOS_CUENTAS,
    )
    const page = await mountPage()
    await page.pick('A-2', 'BA-1')
    page.tap('A-2', 'Asignar')
    await page.settle()
    const back = () => page.row('A-2')
    expect(page.problem(back())).toBe('No se pudo guardar.')
    expect(back().querySelector('select').value).toBe('BA-1')
    expect(back().querySelector('[data-aviso-reintentar]')).not.toBeNull()
    await page.pick('A-2', 'BA-2')
    expect(back().querySelector('[data-aviso-reintentar]')).toBeNull()
    expect(page.problem(back())).toBe('No se pudo guardar.')
    // the line keeps its height: «Asignar» does not move under the thumb
    expect(
      back()
        .querySelector('[data-aviso-problema]')
        .classList.contains('min-h-11'),
    ).toBe(true)
    // back to what was sent: the same decision again
    await page.pick('A-2', 'BA-1')
    expect(back().querySelector('[data-aviso-reintentar]')).not.toBeNull()
    await page.pick('A-2', 'BA-2')
    fail = false
    page.tap('A-2', 'Asignar')
    await page.settle()
    expect(door.of('asignar_aviso').map(([, a]) => a.bank_account)).toEqual([
      'BA-1',
      'BA-2',
    ])
    expect(page.receipts()).toEqual([
      {
        name: 'A-2',
        text: 'Asignado a Santander Crédito: salió $480.00',
        saving: false,
      },
    ])
  })

  it('a changed decision the books refuse because the lost one went through says what they hold', async () => {
    let tries = 0
    const door = books(
      async () => {
        tries += 1
        if (tries === 1) throw new TypeError('Failed to fetch')
        return refusal('Este aviso ya no espera una cuenta.')
      },
      () => false,
      DOS_CUENTAS,
    )
    const page = await mountPage()
    await page.pick('A-2', 'BA-1')
    page.tap('A-2', 'Asignar')
    await page.settle()
    // the lost call reached the books after the read that showed it waiting
    door.decided.add('A-2')
    door.recientes.push(
      aviso('A-2', { estado: 'Pendiente', bank_account: 'BA-1' }),
    )
    await page.pick('A-2', 'BA-2')
    page.tap('A-2', 'Asignar')
    await nextTick()
    expect(page.receipts()[0].text).toBe(
      'Asignando a Santander Crédito: salió $480.00',
    )
    await page.settle()
    expect(page.el.querySelector('[data-aviso-problema]')).toBeNull()
    expect(page.receipts()).toEqual([
      {
        name: 'A-2',
        text: 'Ya estaba en BBVA Débito: salió $480.00',
        saving: false,
      },
    ])
  })

  it('a notice the other channel already brought says so once the books answer', async () => {
    books(async () => ({
      name: 'A-2',
      estado: 'Ya estaba',
      tipo: 'Cargo',
      importe: 480,
      bank_account: 'BA-1',
    }))
    const page = await mountPage()
    page.tap('A-2', 'Asignar')
    await page.settle()
    expect(page.receipts()).toEqual([
      {
        name: 'A-2',
        text: 'Ya estaba en BBVA Débito: salió $480.00',
        saving: false,
      },
    ])
  })
})
