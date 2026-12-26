// «Al día» (utils/alDia.js): each source's row becomes a card with its own
// words and only the actions it takes; one thing is one card; what expires or
// a customer waits for goes first, then money, then the rest, and what Muelle
// did alone last; the times of «Después»; the address of a record's own deck.
import { describe, expect, it, vi } from 'vitest'
import {
  alDiaRoute,
  cardOfAviso,
  cardOfDecision,
  cardOfEvento,
  cardOfHecho,
  cardOfPendiente,
  chipsOf,
  civil,
  deckFromCopy,
  deckOf,
  defaultLater,
  hourText,
  laterTimes,
  minutesTo,
  orderCards,
  stateFrom,
  tallyOf,
  toQuery,
  withoutRepeats,
} from '@/utils/alDia'
import { readDetail, titleOf } from '@/composables/alDiaFuentes'
import { alDiaTool, recordActionsFor } from '@/documentos/acciones'
import { arrangeShell, withAlDia } from '@/utils/shellLayout'

vi.mock('frappe-ui', async () =>
  (await import('./helpers/frappeUi.js')).frappeUi(['call']),
)

const now = { date: '2026-12-24', time: '15:00' }
const at = { now }
const decision = (name, extra = {}, card = {}) => ({
  id: `gastos:Expense Claim:${name}`,
  kind: 'gastos',
  kind_label: 'Gastos',
  doctype: 'Expense Claim',
  name,
  title: `Gasto ${name}`,
  requested_at: '2026-12-24 14:00:00',
  act: true,
  url: '/crm/gastos',
  ...extra,
  card: {
    kind: 'gasto',
    area: 'dinero',
    amount: 620,
    currency: 'MXN',
    options: [
      { key: 'aprobar', label: 'Aprobar', recommended: true },
      { key: 'rechazar', label: 'Rechazar', needs: 'reason' },
    ],
    snapshot_hash: 'h',
    ...card,
  },
})
const task = (name, extra = {}) => ({
  doctype: 'ToDo',
  name,
  description: `Pendiente ${name}`,
  date: '2026-12-24',
  time: null,
  status: 'Open',
  modified: 'v1',
  steps: [],
  ...extra,
})
const aviso = (key, extra = {}) => ({
  key,
  kind: 'alerts|x',
  category: 'alerts',
  type: 'Alert',
  title: `Aviso ${key}`,
  body: '',
  latest: '2026-12-24 14:30:00',
  count: 1,
  unread: 1,
  target: {},
  ...extra,
})
const event = (id, hour, extra = {}) => ({
  id,
  source: 'Event',
  kind: 'event',
  title: `Evento ${id}`,
  timeZone: 'UTC',
  start: `2026-12-24T${hour}:00Z`,
  end: `2026-12-24T${hour.slice(0, 2)}:59:00Z`,
  status: 'Scheduled',
  canEdit: true,
  actions: [
    { id: 'complete', label: 'Hecho' },
    { id: 'cancel', label: 'Cancelar' },
  ],
  ...extra,
})
const hecho = (name, extra = {}) => ({
  name,
  estado: 'Aplicada',
  resumen: 'Corregí 37 nombres',
  creation: '2026-12-24 08:05:00',
  deshacer: true,
  ...extra,
})
const takes = (card) =>
  Object.entries(card.ways)
    .filter(([, on]) => on)
    .map(([way]) => way)
const labels = (card) => [card.yes?.label ?? null, card.no?.label ?? null]

describe('one adapter per source', () => {
  it('a decision keeps its own words; one another screen settles opens it, and a blocked one offers no ✓', () => {
    const card = cardOfDecision(decision('E-1'), at)
    expect(labels(card)).toEqual(['Aprobar', 'Rechazar'])
    expect(takes(card)).toEqual(['later', 'note', 'pass', 'muelle'])
    const elsewhere = cardOfDecision(decision('E-2', { act: false }), at)
    expect(elsewhere.yes).toEqual({ label: 'Open it', opens: true })
    expect(elsewhere.no).toBeNull()
    expect(takes(elsewhere)).toEqual(['later', 'muelle'])
    const blocked = cardOfDecision(
      decision('E-3', { guard: { message: 'Pídelo a Marta' } }),
      at,
    )
    expect(labels(blocked)).toEqual([null, null])
    // the conversation's own cards go to nobody else
    const mine = cardOfDecision(
      decision('R', { kind: 'asistente', doctype: 'Asistente Agent Run' }),
      at,
    )
    expect(takes(mine)).toEqual(['later', 'note', 'muelle'])
    expect(mine.record).toBeNull()
  })

  it('a pendiente shows when it is due, overdue or has no date; not one for another day, closed, or that Muelle has', () => {
    const late = cardOfPendiente(task('T-1', { date: '2026-12-23' }), at)
    expect(labels(late)).toEqual(['Done', 'Not needed'])
    expect(late.late).toBe(true)
    expect(takes(late)).toEqual(['later', 'note', 'pass', 'muelle'])
    expect(cardOfPendiente(task('T-2', { date: null }), at).when).toBe(
      'No date',
    )
    expect(cardOfPendiente(task('T', { date: '2026-12-25' }), at)).toBeNull()
    expect(cardOfPendiente(task('T', { status: 'Closed' }), at)).toBeNull()
    expect(
      cardOfPendiente(task('T', { muelle: { estado: 'En curso' } }), at),
    ).toBeNull()
    // Muelle waits for the person's answer: that is a card again
    expect(
      cardOfPendiente(task('T', { muelle: { estado: 'Esperando' } }), at)
        .source,
    ).toBe('Muelle asks you')
  })

  it('a message shows its chat; a newer one of the same chat is a new card; an aviso with no record is not noted', () => {
    const row = aviso('chat', {
      category: 'messages',
      type: 'WhatsApp',
      hash: '#whatsapp',
      doctype: 'CRM Lead',
      docname: 'L-1',
      title: 'You received a WhatsApp message in lead: CRM-LEAD-2026-1',
      target: { label: 'Andrés' },
    })
    const card = cardOfAviso(row, at)
    expect(card.thread).toEqual({ doctype: 'CRM Lead', name: 'L-1' })
    expect(card.person).toMatchObject({ name: 'Andrés', initials: 'AN' })
    // the notice itself names the record by its key: the card never shows it
    expect(card.view.title).toBe('')
    expect(titleOf(card)).toBe('Message from Andrés')
    expect(takes(card)).toEqual(['later', 'note', 'pass', 'muelle'])
    expect(
      cardOfAviso({ ...row, latest: '2026-12-24 14:50:00' }, at).id,
    ).not.toBe(card.id)
    expect(takes(cardOfAviso(aviso('a'), at))).toEqual(['later', 'muelle'])
    expect(cardOfAviso(aviso('a', { unread: 0 }), at)).toBeNull()
  })

  it('an event: «Voy» before it starts and «Hecho» once it did; a series and an appointment are never cancelled by a swipe', () => {
    const all = [event('A', '14:00'), event('B', '15:40'), event('C', '18:00')]
    const card = cardOfEvento(all[1], { ...at, all, zone: 'UTC' })
    expect([card.yes.does, card.no.does]).toEqual(['seen', 'cancel'])
    expect(card.day.map((e) => [e.title, e.current])).toEqual([
      ['Evento A', false],
      ['Evento B', true],
      ['Evento C', false],
    ])
    const begun = cardOfEvento(event('A', '14:30'), { ...at, zone: 'UTC' })
    expect(begun.yes).toEqual({ label: 'Done', does: 'complete' })
    const series = cardOfEvento(event('S', '15:40', { seriesId: 'S' }), {
      ...at,
      zone: 'UTC',
    })
    expect(series.no).toBeNull()
    const visit = event('V', '16:00', { kind: 'cita' })
    expect(cardOfEvento(visit, { ...at, zone: 'UTC' }).no).toBeNull()
    const came = cardOfEvento(event('V', '14:50', { kind: 'cita' }), {
      ...at,
      zone: 'UTC',
    })
    expect([came.yes.does, came.no.does]).toEqual(['arrived', 'no_show'])
    // somebody else's, another day's, a finished one
    expect(
      cardOfEvento(event('O', '16:00', { actions: [] }), { ...at, zone: 'UTC' })
        .no,
    ).toBeNull()
    expect(cardOfEvento(event('D', '16:00', { status: 'Done' }), at)).toBeNull()
    expect(
      cardOfEvento(
        { ...event('T', '16:00'), start: '2026-12-25T16:00:00Z' },
        { ...at, zone: 'UTC' },
      ),
    ).toBeNull()
  })

  it('what Muelle did: «Deshacer» only while it can, and what waits its hour can be stopped', () => {
    expect(labels(cardOfHecho(hecho('A'), at))).toEqual(['It is fine', 'Undo'])
    expect(cardOfHecho(hecho('A', { deshacer: false }), at).no).toBeNull()
    const waits = cardOfHecho(
      hecho('B', { estado: 'Programada', no_lo_hagas: true }),
      at,
    )
    expect(waits.no.does).toBe('no_lo_hagas')
    expect(cardOfHecho(hecho('C', { estado: 'Deshecha' }), at)).toBeNull()
  })
})

describe('the deck', () => {
  it('one thing is one card: its aviso rides on it and is read with it', () => {
    const cards = withoutRepeats([
      cardOfDecision(decision('E-1', { ask: 'TD-9' }), at),
      cardOfPendiente(
        task('T-1', { reference_type: 'Customer', reference_name: 'C-1' }),
        at,
      ),
      cardOfAviso(
        aviso('gasto', { doctype: 'Expense Claim', docname: 'E-1' }),
        at,
      ),
      cardOfAviso(aviso('pedido', { doctype: 'ToDo', docname: 'TD-9' }), at),
      cardOfAviso(aviso('tarea', { doctype: 'ToDo', docname: 'T-1' }), at),
      cardOfAviso(
        aviso('asignado', {
          type: 'Assignment',
          category: 'direct',
          doctype: 'Customer',
          docname: 'C-1',
        }),
        at,
      ),
      // about the same customer, but another matter
      cardOfAviso(aviso('otro', { doctype: 'Customer', docname: 'C-1' }), at),
      null,
    ])
    expect(cards.map((card) => card.id.split('@')[0])).toEqual([
      'gastos:Expense Claim:E-1',
      'pendiente:ToDo:T-1',
      'aviso:otro',
    ])
    expect(cards[0].covers.map((row) => row.key)).toEqual(['gasto', 'pedido'])
    expect(cards[1].covers.map((row) => row.key)).toEqual(['tarea', 'asignado'])
  })

  it('what expires or a customer waits for, then money, then the rest, then what Muelle did', () => {
    const cards = [
      cardOfHecho(hecho('H'), at),
      cardOfAviso(aviso('alerta'), at),
      cardOfDecision(decision('chico', {}, { amount: 100 }), at),
      cardOfDecision(decision('grande', {}, { amount: 9000 }), at),
      cardOfPendiente(task('sin fecha', { date: null }), at),
      cardOfPendiente(task('viejo', { date: '2026-12-20' }), at),
      cardOfPendiente(task('ayer', { date: '2026-12-23' }), at),
      cardOfAviso(
        aviso('chat', {
          category: 'messages',
          doctype: 'CRM Lead',
          docname: 'L',
        }),
        at,
      ),
      cardOfEvento(event('pronto', '15:40'), { ...at, zone: 'UTC' }),
      cardOfEvento(event('noche', '20:00'), { ...at, zone: 'UTC' }),
    ]
    const names = (list) =>
      list.map(
        (card) => card.view.title.split(' ').slice(1).join(' ') || 'chat',
      )
    expect(names(orderCards(cards))).toEqual([
      'pronto',
      'chat',
      'ayer',
      'viejo',
      'grande',
      'chico',
      'alerta',
      'noche',
      'sin fecha',
      '37 nombres',
    ])
    expect(names(orderCards(cards, 'dinero')).slice(0, 2)).toEqual([
      'grande',
      'chico',
    ])
    expect(names(orderCards(cards, 'viejo'))[0]).toBe('viejo')
  })

  it('chips count what each kind holds; an area narrows the decisions; a record keeps only what is about it', () => {
    const cards = [
      cardOfDecision(decision('E-1'), at),
      cardOfDecision(
        decision(
          'E-2',
          { party: 'C-1', party_type: 'Customer' },
          { area: 'ventas' },
        ),
        at,
      ),
      cardOfPendiente(
        task('T', { reference_type: 'Customer', reference_name: 'C-1' }),
        at,
      ),
    ]
    expect(chipsOf(cards).map((chip) => [chip.value, chip.count])).toEqual([
      ['', 3],
      ['decidir', 2],
      ['pendiente', 1],
    ])
    expect(deckOf(cards, { tipo: 'pendiente' })).toHaveLength(1)
    expect(
      deckOf(cards, { tipo: 'decidir', area: 'ventas' }).map((c) => c.row.name),
    ).toEqual(['E-2'])
    const record = { doctype: 'Customer', name: 'C-1' }
    expect(deckOf(cards, { record }).map((c) => c.row.name)).toEqual([
      'T',
      'E-2',
    ])
    expect(chipsOf(cards, { record })[0].count).toBe(2)
  })

  it('the address keeps the chip, the old links and the record', () => {
    const state = stateFrom({ area: 'clientes' }, {})
    expect(state).toMatchObject({ tipo: 'decidir', area: 'clientes' })
    expect(toQuery(state)).toEqual({ area: 'clientes' })
    const record = { doctype: 'Sales Order', name: 'SO:1' }
    const { query } = alDiaRoute(record)
    expect(stateFrom(query, {}).record).toEqual(record)
    expect(toQuery(stateFrom({ ver: 'aviso', vista: 'lista' }, {}))).toEqual({
      ver: 'aviso',
      vista: 'lista',
    })
    expect(
      stateFrom({ ver: 'x', orden: 'x', registro: 'x' }, {}),
    ).toMatchObject({ tipo: '', sort: 'vence', record: null })
  })
})

describe('the copy a device keeps (Hoy’s tile)', () => {
  it('says how many wait and which is first, without what was put off or settled itself since', () => {
    const copy = {
      pendiente: [task('T-1'), task('T-2', { date: '2026-12-23' })],
      aviso: [aviso('a'), aviso('leído', { unread: 0 })],
      apartadas: [
        { card: 'pendiente:ToDo:T-2', hasta: '2026-12-24 17:00:00' },
        { card: 'aviso:a@2026-12-24 14:30:00', hasta: '2026-12-24 14:59:00' },
      ],
      total: 4,
    }
    const deck = deckFromCopy(copy, now)
    expect(deck.total).toBe(2)
    expect(deck.first.id).toBe('pendiente:ToDo:T-1')
    // it keeps the first ones of each source: the rest still count
    expect(deckFromCopy({ ...copy, total: 40 }, now).total).toBe(38)
    expect(deckFromCopy(null, now)).toEqual({ total: 0, first: null })
  })
})

describe('«Después» and the shop’s clock', () => {
  it('times go by the site’s zone, whatever the device’s', () => {
    vi.stubGlobal('timezone', { system: 'America/Mazatlan' })
    expect(civil(new Date('2026-12-25T02:30:00Z'))).toEqual({
      date: '2026-12-24',
      time: '19:30',
    })
    vi.unstubAllGlobals()
    expect(minutesTo('2026-12-24 15:40:00', now)).toBe(40)
    expect(minutesTo('nada', now)).toBeNull()
    expect(hourText('16:30', 'en-US')).toBe('4:30 PM')
  })

  it('offers only times that have not passed, and an event only before it starts', () => {
    const keys = (card, clock) => laterTimes(card, clock).map((t) => t.key)
    const card = cardOfPendiente(task('T'), at)
    expect(keys(card, now)).toEqual([
      'hora',
      'tarde',
      'manana',
      'lunes',
      'semana',
    ])
    expect(keys(card, { ...now, time: '17:00' })).toEqual([
      'hora',
      'noche',
      'manana',
      'lunes',
      'semana',
    ])
    expect(keys(card, { ...now, time: '23:30' })).toEqual([
      'manana',
      'lunes',
      'semana',
    ])
    // on a Sunday «mañana» is Monday already; on a Monday «el lunes» is «en una semana»
    expect(keys(card, { date: '2026-12-27', time: '10:00' })).toEqual([
      'hora',
      'tarde',
      'manana',
      'semana',
    ])
    expect(keys(card, { date: '2026-12-28', time: '10:00' })).toEqual([
      'hora',
      'tarde',
      'manana',
      'lunes',
    ])
    expect(defaultLater(card, now)).toMatchObject({
      key: 'manana',
      date: '2026-12-25',
    })
    vi.stubGlobal('timezone', { system: 'UTC' })
    const soon = cardOfEvento(event('B', '15:40'), { ...at, zone: 'UTC' })
    expect(laterTimes(soon, now).map((t) => t.time)).toEqual([
      '15:10',
      '15:30',
      '15:40',
    ])
    expect(defaultLater(soon, { ...now, time: '15:45' })).toBeNull()
    vi.unstubAllGlobals()
  })

  it('the end counts what each way out took', () => {
    const entries = ['yes', 'yes', 'pass', 'muelle'].map((way) => ({ way }))
    expect(tallyOf(entries).map((row) => [row.count, row.label])).toEqual([
      [2, 'settled'],
      [1, 'your team has'],
      [1, 'Muelle is doing'],
    ])
  })
})

describe('its place on the rail and in Más', () => {
  const modules = ['hoy', 'pendientes', 'ventas'].map((key) => ({ key }))
  const keys = (list) => list.map((place) => place.key)

  it('goes after Hoy where Pendientes or Avisos is on, and leads an order saved before it existed', () => {
    expect(keys(withAlDia(modules))).toEqual([
      'hoy',
      'aldia',
      'pendientes',
      'ventas',
    ])
    expect(keys(withAlDia([{ key: 'ventas' }]))).toEqual(['ventas'])
    const arranged = arrangeShell({
      modules: withAlDia(modules),
      layout: { dock: ['ventas'], order: ['pendientes'], source: 'personal' },
    })
    expect(keys(arranged.bar)).toContain('ventas')
    expect(keys(arranged.rest)[0]).toBe('aldia')
    // where the person put it, it stays
    const mine = arrangeShell({
      modules: withAlDia(modules),
      layout: {
        dock: ['aldia'],
        order: ['pendientes', 'ventas'],
        source: 'personal',
      },
    })
    expect(keys(mine.bar)).toContain('aldia')
  })

  it('a record’s bolt opens its own deck', () => {
    const [group] = recordActionsFor({ tools: [alDiaTool('Customer', 'C-1')] })
    expect(group.items[0].to).toEqual(
      alDiaRoute({ doctype: 'Customer', name: 'C-1' }),
    )
  })

  it('reads an automatic action detail with GET as herramientas.api.accion requires', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        message: {
          lineas: [{ label: 'Producto', before: 'A', after: 'B' }],
        },
      }),
    })
    vi.stubGlobal('fetch', fetchMock)
    try {
      const detail = await readDetail(cardOfHecho(hecho('ACC-77'), at))
      expect(fetchMock).toHaveBeenCalledTimes(1)
      const [url, init] = fetchMock.mock.calls[0]
      expect(url).toBe(
        '/api/method/doco.docoutils.assistant.herramientas.api.accion?accion=ACC-77',
      )
      expect(init.method).toBe('GET')
      expect(detail.changes).toEqual([
        { label: 'Producto', before: 'A', after: 'B' },
      ])
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
