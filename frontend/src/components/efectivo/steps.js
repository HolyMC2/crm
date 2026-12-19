// Each custody step the shell offers, as the sheet that asks for it (Shell-S14).
// A step = { sheet: 'conteo' | 'paso' | 'viaje', props for that sheet, submit(values) };
// submit sends one instruction (oneInstruction keeps its request ID across a
// retry) and rethrows the server's sentence, never a traceback.
// `tap(values)` is what the page shows the moment the worker confirms and `answered(result)`
// what the server's answer shows until the read after the run (alToque.js runs them).
// «Autorizar» has no `tap`: its sheet waits for the server.
import {
  assignRequest,
  authorizePosting,
  bagsTotal,
  bagsWord,
  cancelTransfer,
  custody,
  custodyBatch,
  declineRequest,
  dispatchTransfer,
  errorText,
  fromMinor,
  fundSources,
  money,
  oneInstruction,
  prepareTransfer,
  shiftLine,
  uploadPhoto,
  who,
} from './efectivo'
import { custodyWrites, sentence } from './alToque'
import { docApi } from '@/documentos/api'
import { tenantCurrency } from '@/utils/tenantFormat'

function guarded(fn) {
  const one = oneInstruction()
  return async (values) => {
    try {
      return await one.send((id) => fn(values, id))
    } catch (error) {
      throw sentence(error)
    }
  }
}

// What a step shows from the tap until the read after it (alToque.js reads these marks).
function marking(safe, extra = {}) {
  return { scope: safe?.safe ? [safe.safe] : [], hide: [], ...extra }
}
const each = (names, row) => Object.fromEntries(names.map((n) => [n, row]))
// Rows a step adds before the server names them.
let added = 0

const DOING = {
  prepare: 'Sellando…',
  verify: 'Contada · guardando',
  count_safe: 'Contado · guardando',
  dispatch: 'Saliendo al banco…',
  confirm_bank: 'Registrando el depósito…',
  deposit: 'Registrando el depósito…',
  return_bank: 'Regresando a la caja fuerte…',
  unpack: 'Abriendo…',
  transfer_safe: 'Saliendo de la tienda…',
  review: 'Resolviendo…',
  hand: 'Entregando…',
  cancel: 'Cancelando…',
}
/** Where a bag stands once the server answered the step (verify: the answer's own state). */
const AFTER = {
  dispatch: 'In Transit',
  confirm_bank: 'Deposited',
  deposit: 'Deposited',
  return_bank: 'Available',
  unpack: 'Unpacked',
  transfer_safe: 'Transferred',
}
/** Who holds a bag once the server answered the step, as the home read says it (shell.holder). */
const HOLDER = {
  dispatch: (me) => ({ kind: 'carrier', user: me }),
  confirm_bank: () => ({ kind: 'bank' }),
  deposit: () => ({ kind: 'bank' }),
  return_bank: () => ({ kind: 'safe' }),
  unpack: () => ({ kind: 'loose' }),
  transfer_safe: (me) => ({ kind: 'offsite', user: me }),
}
const moved = (action, me) => ({
  state: AFTER[action],
  holder: HOLDER[action](me),
})
/** A step on some bags: they wear its pending label and leave Te toca; the answer moves them. */
function onBags(action, safe, names) {
  const hide = names.map((n) => `bag:${n}`)
  return {
    tap: () =>
      marking(safe, { hide, bags: each(names, { pending: DOING[action] }) }),
    answered: (_result, _v, { me }) =>
      marking(safe, { hide, bags: each(names, moved(action, me)) }),
  }
}

/** Sent after the step's own instruction, in the same queue; the bag is sealed either way and a photo that fails is added again from the bag. */
function attachLater(name, photo) {
  if (!photo || !name) return
  custodyWrites.run(
    () => uploadPhoto('POS Cash Bag', name, photo).catch(() => null),
    { settle: false },
  )
}

export function sealBag(safe) {
  return {
    sheet: 'conteo',
    props: {
      mode: 'prepare',
      title: 'Sellar una bolsa',
      subtitle: safe.title,
      currency: safe.currency,
      custody: `Sale del efectivo suelto de ${safe.title}. Queda sellada en la caja fuerte a tu cargo hasta que otra persona la cuente.`,
      confirmLabel: 'Sellar bolsa',
    },
    // A new bag at once with its amount; the server gives its seal when none was typed.
    // `row`: the key the bag's row keeps once the server names it.
    tap: (v, { me }) => {
      const row = `nueva-${++added}`
      return marking(safe, {
        row,
        newBags: [
          {
            name: row,
            key: row,
            unsaved: true,
            seal: v.seal,
            purpose: v.purpose,
            state: '',
            amount: fromMinor(v.total),
            holder: { kind: 'safe', user: me },
            pending: DOING.prepare,
          },
        ],
      })
    },
    answered: (result, v, { me, row }) =>
      marking(safe, {
        newBags: [
          {
            name: result?.bag,
            key: row,
            seal: result?.seal,
            purpose: v.purpose,
            state: 'Unverified',
            amount: result?.amount ?? fromMinor(v.total),
            prepared_by: me,
            holder: { kind: 'safe', user: me },
          },
        ],
      }),
    submit: guarded(async (v, id) => {
      const result = await custody(
        'prepare',
        safe,
        {
          count: v.count,
          seal: v.seal || undefined,
          purpose: v.purpose,
          note: v.note,
        },
        id,
      )
      attachLater(result?.bag, v.photo)
      return { ...result, toast: `Bolsa ${result?.seal || ''} sellada` }
    }),
  }
}

export function verifyBag(bag, safe, people) {
  return {
    sheet: 'conteo',
    props: {
      mode: 'verify',
      title: `Contar la bolsa ${bag.seal}`,
      subtitle: 'Cuenta sin ver lo que dice la etiqueta',
      currency: safe.currency,
      // The turn it came from first: the counter knows which corte this cash closed.
      custody: `${bag.shift ? `${shiftLine(bag.shift, people)}. ` : ''}La selló ${who(bag.prepared_by, people)}. Si tu conteo cuadra queda verificada en la caja fuerte; si no, queda con diferencia para que la revise otra persona.`,
      confirmLabel: 'Guardar conteo',
    },
    // Counted, never «cuadra» before the server compares it with the label.
    tap: () =>
      marking(safe, {
        hide: [`bag:${bag.name}`],
        bags: { [bag.name]: { pending: DOING.verify } },
      }),
    answered: (result) =>
      marking(safe, {
        hide: [`bag:${bag.name}`],
        bags: { [bag.name]: { state: result?.state || bag.state } },
      }),
    submit: guarded(async (v, id) => {
      const result = await custody(
        'verify',
        safe,
        { bag: bag.name, count: v.count, note: v.note },
        id,
      )
      attachLater(bag.name, v.photo)
      return {
        ...result,
        toast:
          result?.state === 'Disputed'
            ? 'No cuadró: la bolsa queda con diferencia'
            : 'Bolsa verificada',
      }
    }),
  }
}

export function countSafe(safe) {
  return {
    sheet: 'conteo',
    props: {
      mode: 'count_safe',
      title: 'Contar la caja fuerte',
      subtitle: safe.title,
      currency: safe.currency,
      custody:
        'Cuenta todo el efectivo de la caja fuerte, también el de las bolsas selladas. El dinero en el banco no cuenta.',
      confirmLabel: 'Guardar arqueo',
    },
    tap: (v, { me }) =>
      marking(safe, {
        newCounts: [
          {
            name: `nuevo-${++added}`,
            scope: 'Safe',
            state: '',
            amount: fromMinor(v.total),
            counted_by: me,
            pending: DOING.count_safe,
          },
        ],
      }),
    answered: (result, v, { me }) =>
      marking(safe, {
        newCounts: [
          {
            name: result?.cash_count,
            scope: 'Safe',
            state: result?.state,
            amount: result?.amount ?? fromMinor(v.total),
            counted_by: me,
            note: v.note,
            modified: new Date(),
          },
        ],
      }),
    submit: guarded(async (v, id) => {
      const result = await custody(
        'count_safe',
        safe,
        { count: v.count, note: v.note },
        id,
      )
      return {
        ...result,
        toast:
          result?.state === 'Exception'
            ? 'No cuadró: el arqueo queda para revisión'
            : 'Arqueo guardado: cuadra',
      }
    }),
  }
}

// The bank: leaving, the slip and the trip that came back are one card (ViajeCard),
// for one bag or several, whatever the safe's switch says. The card says what the
// worker chose ({action, bags, carrier?, reference?, note?}); the step sends it.
const TRIP_TOAST = {
  dispatch: (n) => `${bagsWord(n)} en camino al banco`,
  return_bank: () => 'De vuelta en la caja fuerte',
  confirm_bank: () => 'Depósito registrado',
}
function trip(safe) {
  // One request ID per instruction: a retry after a lost answer reuses it.
  const send = Object.fromEntries(
    Object.keys(TRIP_TOAST).map((action) => [
      action,
      guarded(async (v, id) => ({
        ...(await custodyBatch(
          action,
          safe,
          {
            bags: v.bags,
            ...(action === 'dispatch'
              ? { carrier: v.carrier || undefined }
              : {}),
            ...(action === 'return_bank' ? { note: v.note } : {}),
            ...(action === 'confirm_bank' ? { reference: v.reference } : {}),
          },
          id,
        )),
        toast: TRIP_TOAST[action](v.bags.length),
      })),
    ]),
  )
  const marks = (v, label) =>
    marking(safe, {
      hide: [
        ...v.bags.map((n) => `bag:${n}`),
        ...(v.action === 'dispatch' ? ['trip'] : []),
      ],
      bags: each(v.bags, label),
    })
  return {
    submit: (v) => send[v.action](v),
    tap: (v) => marks(v, { pending: DOING[v.action] }),
    answered: (_result, v, { me }) => marks(v, moved(v.action, me)),
  }
}

function viaje(stage, bags, safe, extra = {}) {
  const rows = bags.map((b) => ({
    name: b.name,
    seal: b.seal,
    amount: b.amount,
  }))
  return {
    sheet: 'viaje',
    props: {
      stage,
      bags: rows,
      safe,
      bank: safe.bank_trip?.bank || '',
      showsMoney: rows.every(
        (b) => b.amount !== null && b.amount !== undefined,
      ),
      ...extra,
    },
    ...trip(safe),
  }
}

const trips = new Map()
/** A trip card on the page (home.js tripCards) as a step; the same card with the same bags keeps its request IDs across reads until the server answers, other bags get new ones. */
export function tripStep(card) {
  const key = [card.key, ...card.props.bags.map((b) => b.name)].join('|')
  if (!trips.has(key)) {
    const one = trip(card.props.safe)
    // answered, its request ID is spent: the card shown next gets a fresh one
    const spent = () => trips.get(key) === kept && trips.delete(key)
    const kept = {
      ...one,
      async submit(v) {
        try {
          const answer = await one.submit(v)
          spent()
          return answer
        } catch (error) {
          if (!error?.lost) spent()
          throw error
        }
      },
    }
    trips.set(key, kept)
  }
  return { sheet: 'viaje', props: card.props, ...trips.get(key) }
}

export function dispatchBag(bag, safe, people, me) {
  return viaje('salir', [bag], safe, { people, me })
}

export function confirmDeposit(bag, safe, people) {
  return viaje('ficha', [bag], safe, {
    people,
    by: bag.holder?.user || bag.dispatched_by || '',
  })
}

export function returnFromBank(bag, safe, people) {
  return viaje('ficha', [bag], safe, {
    people,
    by: bag.holder?.user || bag.dispatched_by || '',
    startReturning: true,
  })
}

export function unpackBag(bag, safe) {
  return {
    sheet: 'paso',
    props: {
      title: `Abrir ${bag.seal}`,
      amount: bag.amount,
      currency: safe.currency,
      custody:
        'El efectivo vuelve a estar suelto en la caja fuerte y la bolsa se cierra.',
      fields: [{ key: 'note', label: 'Por qué se abre', kind: 'reason' }],
      confirmLabel: 'Abrir la bolsa',
      danger: true,
    },
    ...onBags('unpack', safe, [bag.name]),
    submit: guarded(async (v, id) => ({
      ...(await custody('unpack', safe, { bag: bag.name, note: v.note }, id)),
      toast: 'Bolsa abierta',
    })),
  }
}

/** The whole bag, sealed and unopened, leaves the store for the safe's off-site ledger (the owner's or the head office's cash). */
export function sendOffsite(bag, safe, people) {
  const choice = destinationField(safe)
  const toDestination = choice
    ? 'al destino que elijas'
    : safe.offsite
      ? `a ${safe.offsite}`
      : 'al efectivo fuera de la tienda'
  const unverified = !bag.verified_by
  return {
    sheet: 'paso',
    props: {
      title: `Sacar ${bag.seal} de la tienda`,
      amount: bag.amount,
      currency: safe.currency,
      custody: `Sale completa de la caja fuerte ${toDestination}. Deja de estar a cargo de la tienda.`,
      message: unverified
        ? `Nadie la ha verificado: sale solo con el conteo de ${who(bag.prepared_by, people)} y sigue marcada sin verificar.`
        : `La verificó ${who(bag.verified_by, people)}.`,
      guard: safe.can?.transfer_safe ? '' : safe.transfer_blocker || '',
      fields: [
        ...(choice ? [choice] : []),
        {
          key: 'note',
          label: 'Quién se la lleva y a dónde',
          kind: 'reason',
          placeholder: 'Se la lleva el dueño a la matriz',
        },
        {
          key: 'confirmed',
          label: followsChoice(
            choice,
            (to) =>
              `La bolsa completa, sellada y sin abrir, ya salió hacia ${destinationName(safe, to)}.`,
          ),
          kind: 'confirm',
        },
      ],
      confirmLabel: 'Sacar de la tienda',
    },
    ...onBags('transfer_safe', safe, [bag.name]),
    submit: guarded(async (v, id) => ({
      ...(await custody(
        'transfer_safe',
        safe,
        { bag: bag.name, note: v.note, ...destinationOf(choice, v) },
        id,
      )),
      toast: 'La bolsa salió de la tienda',
    })),
  }
}

/** Where a whole bag may go, when the safe lists more than one place (`safe.destinations`). */
function destinationField(safe) {
  const listed = safe.destinations || []
  if (listed.length < 2) return null
  return {
    key: 'destination',
    label: 'A dónde va',
    kind: 'choice',
    options: listed.map((d) => ({ value: d.account, label: d.label })),
  }
}

function destinationName(safe, account) {
  const listed = safe.destinations || []
  return (
    listed.find((d) => d.account === account)?.label ||
    safe.offsite ||
    listed[0]?.label ||
    'el efectivo fuera de la tienda'
  )
}

/** A sentence that names the chosen destination, as it changes. */
const followsChoice = (choice, text) =>
  choice ? (v) => text(v.destination) : text()

/** Only a worker who chose among several destinations names one; otherwise the server's default. */
const destinationOf = (choice, v) =>
  choice ? { destination: v.destination } : {}

const names = (bags) => bags.map((b) => b.name)

/** The bags a step acts on, as the sheet lists them. */
const listed = (bags, safe) =>
  bags.map((b) => ({
    key: b.name,
    title: b.seal,
    meta: money(b.amount, safe.currency),
  }))

function several(action, bags, safe, props, payload, toast) {
  return {
    sheet: 'paso',
    props: {
      amount: bagsTotal(bags),
      currency: safe.currency,
      items: listed(bags, safe),
      ...props,
    },
    ...onBags(action, safe, names(bags)),
    submit: guarded(async (v, id) => ({
      ...(await custodyBatch(
        action,
        safe,
        { bags: names(bags), ...payload(v) },
        id,
      )),
      toast,
    })),
  }
}

export function dispatchBags(bags, safe, people, me) {
  return viaje('salir', bags, safe, { people, me })
}

/** The bank trip and its slip in one step, once the cash is already in the bank. */
export function depositBags(bags, safe) {
  return several(
    'deposit',
    bags,
    safe,
    {
      title: `Depositar ${bagsWord(bags.length)}`,
      custody:
        'Para cuando ya las depositaste: se registra la salida al banco y la ficha de una vez, y el efectivo queda en el banco.',
      fields: [
        {
          key: 'reference',
          label: 'Número de la ficha de depósito',
          kind: 'text',
          placeholder: 'Folio o referencia del banco',
        },
        {
          key: 'note',
          label: 'Banco y quién las llevó (opcional)',
          kind: 'reason',
          min: 0,
          placeholder: 'BBVA sucursal centro, las llevó Karla',
        },
      ],
      confirmLabel: 'Registrar depósito',
    },
    (v) => ({ reference: v.reference, note: v.note || undefined }),
    `Depósito de ${bagsWord(bags.length)} registrado`,
  )
}

export function confirmDeposits(bags, safe, people) {
  const by = bags[0]?.holder?.user || bags[0]?.dispatched_by || ''
  return viaje('ficha', bags, safe, { people, by })
}

export function returnBags(bags, safe, people) {
  const by = bags[0]?.holder?.user || bags[0]?.dispatched_by || ''
  return viaje('ficha', bags, safe, { people, by, startReturning: true })
}

export function unpackBags(bags, safe) {
  return several(
    'unpack',
    bags,
    safe,
    {
      title: `Abrir ${bagsWord(bags.length)}`,
      custody:
        'El efectivo vuelve a estar suelto en la caja fuerte y las bolsas se cierran.',
      fields: [{ key: 'note', label: 'Por qué se abren', kind: 'reason' }],
      confirmLabel: 'Abrir las bolsas',
      danger: true,
    },
    (v) => ({ note: v.note }),
    'Bolsas abiertas',
  )
}

export function sendOffsiteBags(bags, safe) {
  const choice = destinationField(safe)
  const unverified = bags.filter((b) => b.state === 'Unverified').length
  return several(
    'transfer_safe',
    bags,
    safe,
    {
      title: `Sacar ${bagsWord(bags.length)} de la tienda`,
      custody: `Salen completas de la caja fuerte ${choice ? 'al destino que elijas' : `a ${destinationName(safe)}`}. Dejan de estar a cargo de la tienda.`,
      message: !unverified
        ? 'Todas están verificadas.'
        : unverified === bags.length
          ? 'Nadie las ha verificado: salen solo con el conteo de quien las selló y siguen marcadas sin verificar.'
          : `${unverified} de ${bags.length} no se han verificado: salen solo con el conteo de quien las selló y siguen marcadas sin verificar.`,
      guard: safe.can?.transfer_safe ? '' : safe.transfer_blocker || '',
      fields: [
        ...(choice ? [choice] : []),
        {
          key: 'note',
          label: 'Quién se las lleva y a dónde',
          kind: 'reason',
          placeholder: 'Se las lleva el dueño a la matriz',
        },
        {
          key: 'confirmed',
          label: followsChoice(
            choice,
            (to) =>
              `Las bolsas completas, selladas y sin abrir, ya salieron hacia ${destinationName(safe, to)}.`,
          ),
          kind: 'confirm',
        },
      ],
      confirmLabel: 'Sacar de la tienda',
    },
    (v) => ({ note: v.note, ...destinationOf(choice, v) }),
    `${bagsWord(bags.length)} salieron de la tienda`,
  )
}

/** One count of the whole pile. */
export function verifyTogether(bags, safe, people) {
  return {
    sheet: 'conteo',
    props: {
      mode: 'verify_together',
      title: `Contar ${bags.length} bolsas juntas`,
      subtitle: 'Cuenta el efectivo de todas, sin ver las etiquetas',
      currency: safe.currency,
      items: bags.map((b) => ({
        key: b.name,
        title: b.seal,
        meta: `la selló ${who(b.prepared_by, people)}`,
      })),
      custody:
        'Si tu conteo cuadra con lo que suman, cada bolsa queda verificada con su conteo. Si no cuadra, no se verifica ninguna: cuéntalas una por una para encontrar la diferencia.',
      confirmLabel: 'Verificar las bolsas',
      fallbackLabel: 'Contar una por una',
      fallback: () => verifyEach(bags, safe, people),
    },
    tap: () =>
      marking(safe, {
        hide: names(bags).map((n) => `bag:${n}`),
        bags: each(names(bags), { pending: DOING.verify }),
      }),
    answered: (result) =>
      marking(safe, {
        hide: names(bags).map((n) => `bag:${n}`),
        bags: Object.fromEntries(
          (result?.results || []).map((r) => [r.bag, { state: r.state }]),
        ),
      }),
    submit: guarded(async (v, id) => ({
      ...(await custodyBatch(
        'verify_together',
        safe,
        { bags: names(bags), count: v.count, note: v.note },
        id,
      )),
      toast: `${bagsWord(bags.length)} verificadas`,
    })),
  }
}

/** The single verification, bag after bag: each tap opens the next count while the last one saves. */
export function verifyEach(bags, safe, people, index = 0) {
  const bag = bags[index]
  const one = verifyBag(bag, safe, people)
  const left = bags.length - index - 1
  if (bags.length < 2) return one
  return {
    ...one,
    props: {
      ...one.props,
      title: `Contar ${bag.seal} · ${index + 1} de ${bags.length}`,
    },
    then: left ? verifyEach(bags, safe, people, index + 1) : null,
    submit: async (v) => {
      const result = await one.submit(v)
      if (!left) return result
      return {
        ...result,
        toast: `${result.toast} · ${left === 1 ? 'falta 1' : `faltan ${left}`}`,
      }
    },
  }
}

/** Outside money into the safe: the owner's cash, a bank withdrawal, a loan or a capital contribution. */
export function fundSafe(safe) {
  return {
    sheet: 'conteo',
    props: {
      mode: 'fund',
      title: 'Ingresar efectivo',
      subtitle: safe.title,
      currency: safe.currency,
      custody: `Entra suelto a ${safe.title}, a tu cargo. Cuenta lo que metes; el sistema registra de dónde viene.`,
      confirmLabel: 'Ingresar',
      fetchSources: async () => {
        try {
          return await fundSources(safe)
        } catch (error) {
          throw new Error(errorText(error), { cause: error })
        }
      },
    },
    // The cash card says it is coming in until the read after it brings the balance.
    tap: (v) => marking(safe, { fund: fromMinor(v.total) }),
    settleMs: 0,
    submit: guarded(async (v, id) => ({
      ...(await custody(
        'fund',
        safe,
        { count: v.count, source_account: v.source, note: v.note },
        id,
      )),
      toast: 'Efectivo ingresado a la caja fuerte',
    })),
  }
}

/** A count that did not match (bag, safe or drawer): the reviewer books the difference. */
/** `source`: the turn the count closed (`shiftSource`), shown above the sentence. */
export function reviewCount(count, safe, people, source = null) {
  const diff = Number(count.difference)
  const sentence =
    count.expected_amount === null || count.expected_amount === undefined
      ? ''
      : `Se esperaban ${money(count.expected_amount, safe.currency)} y ${who(count.counted_by, people)} contó ${money(count.amount, safe.currency)}.`
  return {
    sheet: 'paso',
    props: {
      title:
        diff < 0
          ? 'Faltante por revisar'
          : diff > 0
            ? 'Sobrante por revisar'
            : 'Diferencia por revisar',
      amount: Math.abs(diff) || count.amount,
      currency: safe.currency,
      source,
      message: sentence,
      custody:
        'Al resolverla, el conteo queda como lo correcto y la diferencia se registra en la cuenta de diferencias de la caja fuerte.',
      fields: [{ key: 'note', label: 'Qué pasó', kind: 'reason' }],
      confirmLabel: 'Resolver diferencia',
    },
    tap: () =>
      marking(safe, {
        hide: [`count:${count.name}`],
        counts: { [count.name]: { pending: DOING.review } },
        bags: count.bag ? { [count.bag]: { pending: DOING.review } } : {},
      }),
    settleMs: 0,
    submit: guarded(async (v, id) => ({
      ...(await custody(
        'review',
        safe,
        { cash_count: count.name, note: v.note },
        id,
      )),
      toast: 'Diferencia resuelta',
    })),
  }
}

export function approveChange(request, safe, people) {
  return {
    sheet: 'paso',
    props: {
      title: `Cambio para ${request.register_label || 'una caja'}`,
      amount: fromMinor(request.amount_minor),
      currency: safe.currency,
      message: `Lo pide ${who(request.requested_by, people)}.`,
      custody:
        'Sale de la caja fuerte: después cuentas y entregas el cambio, y la caja lo recibe en el POS.',
      confirmLabel: 'Aprobar desde la caja fuerte',
    },
    // The traslado it opens arrives with the read right after.
    tap: () => marking(safe, { hide: [`request:${request.name}`] }),
    settleMs: 0,
    submit: guarded(async (_v, id) => ({
      ...(await assignRequest(request, id)),
      toast: 'Cambio aprobado: prepara el traslado',
    })),
  }
}

export function declineChange(request, safe, people) {
  return {
    sheet: 'paso',
    props: {
      title: 'No dar el cambio',
      amount: fromMinor(request.amount_minor),
      currency: safe.currency,
      message: `${who(request.requested_by, people)} verá el motivo en su caja.`,
      fields: [{ key: 'reason', label: 'Motivo', kind: 'reason' }],
      confirmLabel: 'No dar el cambio',
      danger: true,
    },
    tap: () => marking(safe, { hide: [`request:${request.name}`] }),
    submit: guarded(async (v, id) => ({
      ...(await declineRequest(request, v.reason, id)),
      toast: 'Solicitud rechazada',
    })),
  }
}

const onTransfer = (safe, transfer, pending) =>
  marking(safe, {
    hide: [`transfer:${transfer.name}`],
    transfers: { [transfer.name]: { pending } },
  })

/** A safe-sourced traslado: count what leaves, seal it and hand it to the caja. */
export function handTransfer(transfer, safe) {
  return {
    sheet: 'conteo',
    props: {
      mode: 'transfer',
      title: `Traslado a ${transfer.destination_label || 'una caja'}`,
      subtitle: transfer.declared_minor
        ? `Piden ${money(fromMinor(transfer.declared_minor), safe.currency)}`
        : '',
      currency: safe.currency,
      custody:
        'Sale de la caja fuerte contigo; la caja lo cuenta al recibirlo en el POS y desde ese momento es suyo.',
      confirmLabel: 'Sellar y entregar',
    },
    tap: () => onTransfer(safe, transfer, DOING.hand),
    settleMs: 0,
    submit: guarded(async (v, id) => {
      let row = transfer
      if (row.state === 'Draft')
        row = await prepareTransfer(row, v.rows, `${id}-p`)
      const sent = await dispatchTransfer(row, v.rows, `${id}-d`)
      return { ...sent, toast: 'Traslado entregado' }
    }),
  }
}

export function cancelHand(transfer, safe) {
  return {
    sheet: 'paso',
    props: {
      title: 'Cancelar el traslado',
      currency: safe.currency,
      fields: [{ key: 'reason', label: 'Motivo', kind: 'reason' }],
      confirmLabel: 'Cancelar traslado',
      danger: true,
    },
    tap: () => onTransfer(safe, transfer, DOING.cancel),
    settleMs: 0,
    submit: guarded(async (v, id) => ({
      ...(await cancelTransfer(transfer, v.reason, id)),
      toast: 'Traslado cancelado',
    })),
  }
}

export function authorize(row, people, currency = tenantCurrency()) {
  const verb = row.event === 'cancel' ? 'cancelar' : 'registrar'
  // An approved cancellation is finished here when the approver may cancel:
  // the request asked for the cancellation, not for a second visit.
  const finishes = row.event === 'cancel' && !!row.can_cancel
  return {
    sheet: 'paso',
    props: {
      title: `Autorizar ${verb} ${row.title || row.document_name}`,
      amount: fromMinor(row.amount_minor),
      currency,
      message: `${who(row.requested_by, people)} lo pide: «${row.request_reason || 'sin motivo'}». Mueve el efectivo de una caja o de la caja fuerte, por eso necesita tu firma.`,
      fields: [
        { key: 'reason', label: 'Por qué lo autorizas', kind: 'reason' },
        {
          key: 'password',
          label: 'Tu contraseña',
          kind: 'password',
          hint: finishes
            ? 'Firmas y el documento se cancela en el mismo paso.'
            : 'Firma la autorización. Vale una hora y una sola vez.',
        },
      ],
      confirmLabel: finishes ? 'Autorizar y cancelar' : 'Autorizar',
    },
    answered: () => ({
      scope: [
        ...new Set((row.legs || []).map((leg) => leg.safe).filter(Boolean)),
      ],
      hide: [`authorization:${row.name}`],
    }),
    submit: async (v) => {
      let result
      try {
        result = await authorizePosting(row, v.reason, v.password)
      } catch (error) {
        throw new Error(errorText(error), { cause: error })
      }
      if (!finishes) return { ...result, toast: 'Autorizado por una hora' }
      try {
        await docApi('act', {
          doctype: row.document_type,
          name: row.document_name,
          action: 'cancel',
        })
      } catch (error) {
        // The signature stands for an hour: whoever asked can cancel it now.
        throw new Error(
          `Quedó autorizado por una hora, pero no se canceló: ${errorText(error)}`,
          { cause: error },
        )
      }
      return { ...result, toast: 'Autorizado y cancelado' }
    },
  }
}
