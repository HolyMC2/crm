// «Lo que Muelle hace solo»: what each area's row says, the cap chips from
// the shop's own amounts, the form the server takes, the taps a decision
// still allows, how the owner signs, and what a link opens; and «Hecho solo»
// (Autonomía's list and Hoy's block), whose taps answer on the row at once.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, ref } from 'vue'
import HoyHechoSolo from '@/components/hoy/HoyHechoSolo.vue'
import { useHechoSoloTaps } from '@/components/autonomia/hechoSoloTaps'
import {
  NO_CAP,
  areaLine,
  capOptions,
  entryOf,
  formOf,
  formProblem,
  payloadOf,
  rowActions,
  signWays,
  stateChip,
} from '@/components/autonomia/autonomia'

const server = vi.hoisted(() => ({ call: vi.fn() }))

vi.mock('frappe-ui', async () => {
  const { h } = await import('vue')
  return {
    call: (...args) => server.call(...args),
    toast: { success: vi.fn(), error: vi.fn() },
    Button: {
      props: ['label', 'loading'],
      setup:
        (p, { attrs }) =>
        () =>
          h('button', { ...attrs }, p.label),
    },
  }
})

vi.mock('@/components/hoy/HoySection.vue', async () => {
  const { h } = await import('vue')
  return {
    default: {
      setup:
        (p, { slots, attrs }) =>
        () =>
          h('section', attrs, slots.default?.()),
    },
  }
})

vi.mock('@/utils/crmCapabilities', () => ({
  hasApp: () => true,
  loadCapabilities: () => Promise.resolve(),
}))

describe('autonomia', () => {
  it('says each area in one line: its stop, Pausa, the second key, its rules', () => {
    expect(areaLine({ dial: null, reglas: [] })).toBe('Pregúntame')
    const dial = {
      describe:
        'Inventario y compras: Hazlo y avísame, hasta $3,000 por acción',
      firma_doble_desde: 20000,
      segundo_firmante_nombre: 'Ana López',
    }
    expect(areaLine({ dial, reglas: [{}, {}] })).toBe(
      'Hazlo y avísame, hasta $3,000 por acción, segunda firma de Ana López, 2 reglas',
    )
    expect(areaLine({ dial, reglas: [] }, true)).toBe(
      'En pausa, segunda firma de Ana López',
    )
  })

  it('offers caps from the shop amounts, keeping the one held now', () => {
    const labels = capOptions([500, 1500], 800, 'MXN').map((o) => o.label)
    expect(labels[0]).toBe('Nada solo')
    expect(labels.at(-1)).toBe('Sin tope')
    expect(capOptions([500, 1500], 800, 'MXN').map((o) => o.value)).toEqual([
      0,
      500,
      1500,
      800,
      NO_CAP,
    ])
    expect(capOptions([], 0, 'MXN').map((o) => o.value)).toEqual([0, NO_CAP])
  })

  it('sends the rule as the server takes it, and says what is missing', () => {
    const area = formOf(null, { tipo: 'Área', area: 'inventario' })
    expect(area.nivel).toBe(1)
    area.nivel = 2
    area.hora_veto = ''
    expect(formProblem(area, false)).toBe('Elige a qué hora.')
    area.hora_veto = '18:00'
    expect(formProblem(area, true)).toBe(
      'Escribe desde cuánto pide la segunda firma.',
    )
    area.firma_doble_desde = 20000
    expect(formProblem(area, true)).toBe('Elige quién da la segunda firma.')
    area.segundo_firmante = 'ana@x.mx'
    expect(formProblem(area, true)).toBe('')
    expect(payloadOf(area, true)).toMatchObject({
      tipo: 'Área',
      area: 'inventario',
      nivel: 2,
      hora_veto: '18:00',
      firma_doble_desde: 20000,
      segundo_firmante: 'ana@x.mx',
    })
    expect(payloadOf(area, false)).toMatchObject({
      firma_doble_desde: 0,
      segundo_firmante: null,
    })
    const hold = formOf(null, {
      tipo: 'Permiso',
      area: 'clientes',
      herramienta: 'apartado',
      enviar_sin_revisar: 1,
    })
    expect(payloadOf(hold, false)).toMatchObject({
      herramienta: 'apartado',
      enviar_sin_revisar: 1,
    })
    expect(payloadOf(area, false)).not.toHaveProperty('enviar_sin_revisar')
  })

  it('lists what a decision still allows and its state in words', () => {
    expect(
      rowActions({ deshacer: true, no_lo_hagas: false, estuvo_mal: true }),
    ).toEqual({ deshacer: true, noLoHagas: false, estuvoMal: true })
    expect(stateChip('Ensayo')).toEqual({
      label: 'Lo habría hecho',
      tone: 'neutral',
    })
    expect(stateChip('Programada').label).toBe('A su hora')
  })

  it('signs with the password, or a code by what the identity has', () => {
    expect(signWays({ contrasena: true, canales: ['correo'] })).toEqual([
      'contraseña',
      'correo',
    ])
    expect(
      signWays({ contrasena: false, canales: ['correo', 'whatsapp'] }),
    ).toEqual(['correo', 'whatsapp'])
  })

  it('opens what a link from the round, the bot or a receipt names', () => {
    expect(entryOf({ firmar: 'abc' })).toEqual({ kind: 'firmar', token: 'abc' })
    expect(entryOf({ desde: 'ACC-00001' })).toEqual({
      kind: 'desde',
      accion: 'ACC-00001',
    })
    expect(entryOf({ regla: 'PERM-00001', nivel: '4' })).toEqual({
      kind: 'regla',
      name: 'PERM-00001',
      nivel: 4,
    })
    expect(entryOf({ area: 'inventario' })).toEqual({
      kind: 'area',
      area: 'inventario',
    })
    expect(entryOf({})).toBeNull()
  })
})

// «Hecho solo»: what a rule did alone (doco autonomia hecho_solo rows).
const API = 'doco.docoutils.assistant.autonomia.api.'
const applied = () => ({
  name: 'ACC-1',
  estado: 'Aplicada',
  resumen: 'Pedí 6 micas al proveedor',
  deshacer: true,
  no_lo_hagas: false,
  estuvo_mal: true,
})
const waiting = () => ({
  name: 'ACC-2',
  estado: 'Programada',
  resumen: 'Confirmar un apartado a las 18:00',
  deshacer: false,
  no_lo_hagas: true,
  estuvo_mal: true,
})
const deferred = () => {
  let resolve
  let reject
  const promise = new Promise((ok, no) => {
    resolve = ok
    reject = no
  })
  return { promise, resolve, reject }
}
const flush = async () => {
  for (let i = 0; i < 6; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0))
    await nextTick()
  }
}
const refusal = (text) =>
  Object.assign(new Error(text), { status: 417, messages: [text] })

describe('hecho solo taps', () => {
  afterEach(() => server.call.mockReset())

  it('says what was asked at the tap, and «Deshecho» only with the answer', async () => {
    const rows = ref([applied(), waiting()])
    const taps = useHechoSoloTaps({ rows })
    const undo = deferred()
    server.call.mockReturnValueOnce(undo.promise)
    taps.tap('deshacer', rows.value[0])
    expect(taps.asked.get('ACC-1')).toBe('Deshaciendo…')
    await flush()
    expect(server.call).toHaveBeenCalledWith(`${API}deshacer`, {
      accion: 'ACC-1',
    })
    expect(rows.value[0].estado).toBe('Aplicada')
    undo.resolve({
      done: [1],
      failed: [],
      queued: [],
      aviso: '',
      fila: { ...applied(), estado: 'Deshecha', deshacer: false },
    })
    await flush()
    expect(taps.asked.has('ACC-1')).toBe(false)
    expect(stateChip(rows.value[0].estado).label).toBe('Deshecho')
    expect(taps.notes.has('ACC-1')).toBe(false)
  })

  it('keeps the row with why when an undo left a line', async () => {
    const rows = ref([applied()])
    const taps = useHechoSoloTaps({ rows })
    server.call.mockResolvedValueOnce({
      done: [2],
      failed: [{ n: 1, error: 'el pedido ya se recibió' }],
      queued: [],
      aviso: 'No se pudo deshacer todo: el pedido ya se recibió',
      fila: applied(),
    })
    taps.tap('deshacer', rows.value[0])
    await flush()
    expect(rows.value[0].deshacer).toBe(true)
    expect(stateChip(rows.value[0].estado).label).toBe('Hecho')
    expect(taps.notes.get('ACC-1')).toEqual({
      text: 'No se pudo deshacer todo: el pedido ya se recibió',
      tone: 'error',
    })
  })

  it('sends «No lo hagas» at once, ahead of a queued tap', async () => {
    const rows = ref([applied(), waiting(), { ...applied(), name: 'ACC-3' }])
    const settle = vi.fn()
    const taps = useHechoSoloTaps({ rows, settle })
    const first = deferred()
    server.call.mockImplementation((method) =>
      method === `${API}deshacer` ? first.promise : Promise.resolve({}),
    )
    const sent = () => server.call.mock.calls.map(([method]) => method)
    taps.tap('deshacer', rows.value[0])
    taps.tap('estuvo_mal', rows.value[2])
    taps.tap('no_lo_hagas', rows.value[1])
    await flush()
    // the undo is still on its way: «Estuvo mal» waits behind it, «No lo hagas» does not
    expect(sent()).toContain(`${API}no_lo_hagas`)
    expect(sent()).toContain(`${API}deshacer`)
    expect(sent()).not.toContain(`${API}estuvo_mal`)
    first.resolve({ fila: applied() })
    await flush()
    expect(sent().at(-1)).toBe(`${API}estuvo_mal`)
  })

  it('reads again once after a run of queued taps', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const rows = ref([applied(), { ...applied(), name: 'ACC-3' }])
      const settle = vi.fn()
      const taps = useHechoSoloTaps({ rows, settle })
      server.call.mockResolvedValue({ fila: applied() })
      taps.tap('deshacer', rows.value[0])
      taps.tap('estuvo_mal', rows.value[1])
      await flush()
      await vi.runOnlyPendingTimersAsync()
      expect(settle).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('a read that started before the answer does not bring the old row back', async () => {
    const rows = ref([applied()])
    const taps = useHechoSoloTaps({ rows })
    server.call.mockResolvedValueOnce({
      fila: { ...applied(), estado: 'Deshecha', deshacer: false },
    })
    taps.tap('deshacer', rows.value[0])
    await flush()
    expect(taps.merge([applied()])[0].estado).toBe('Deshecha')
    expect(taps.merge([{ ...applied(), estado: 'Deshecha' }])[0].estado).toBe(
      'Deshecha',
    )
    expect(taps.merge([applied()])[0].estado).toBe('Aplicada')
  })

  describe("on Hoy's block", () => {
    let app
    let host
    const $ = (sel) => host.querySelector(sel)

    async function mount(initial, changed = () => {}) {
      host = document.createElement('div')
      document.body.appendChild(host)
      app = createApp({
        render: () => h(HoyHechoSolo, { initial, onChanged: changed }),
      })
      app.mount(host)
      await flush()
    }
    afterEach(() => {
      app?.unmount()
      host?.remove()
    })

    it('answers at the tap and hands the page its rows, with no read', async () => {
      const changed = vi.fn()
      await mount({ rows: [applied(), waiting()] }, changed)
      const undo = deferred()
      server.call.mockReturnValueOnce(undo.promise)
      $('[data-hoy-hecho="ACC-1"] button').click()
      await nextTick()
      expect($('[data-hoy-hecho="ACC-1"]').textContent).toContain(
        'Deshaciendo…',
      )
      expect($('[data-hoy-hecho="ACC-1"] button')).toBeNull()
      // the rest of the block stays live
      expect($('[data-hoy-hecho="ACC-2"] button').textContent).toBe(
        'No lo hagas',
      )
      const fila = { ...applied(), estado: 'Deshecha', deshacer: false }
      undo.resolve({ done: [1], failed: [], queued: [], aviso: '', fila })
      await flush()
      expect($('[data-hoy-hecho="ACC-1"]').textContent).toContain('Deshecho')
      expect(changed).toHaveBeenCalledWith({
        section: 'hecho_solo',
        rows: [fila, waiting()],
      })
      expect(
        server.call.mock.calls.filter(([m]) => m === `${API}hecho_solo`),
      ).toEqual([])
    })

    it("a refusal brings the row back with the server's sentence", async () => {
      await mount({ rows: [applied()] })
      server.call.mockRejectedValueOnce(
        refusal('Ya pasó su tiempo para deshacer: revísalo en su registro.'),
      )
      $('[data-hoy-hecho="ACC-1"] button').click()
      await flush()
      expect($('[data-hoy-hecho="ACC-1"] button').textContent).toBe('Deshacer')
      expect($('[data-hoy-hecho-motivo]').textContent).toBe(
        'Ya pasó su tiempo para deshacer: revísalo en su registro.',
      )
    })
  })
})
