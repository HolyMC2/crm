<template>
  <!-- Tickets de compra in Por explicar (crm docs/DINERO_EN_ORDEN.md §3f): the
       store tickets that came by mail or photo, each with its store's answer;
       one tap books it as cash spent, and the result stays where it was tapped
       with its undo. The camera and the settings sit beside the title. -->
  <section
    v-if="tickets"
    class="mx-4 mt-6 flex-none"
    aria-label="Tickets de compra"
    data-tickets
  >
    <div class="flex items-start justify-between gap-3">
      <div class="min-w-0">
        <h2 class="text-base font-medium text-ink-gray-9">
          Tickets por registrar
        </h2>
        <p class="mt-0.5 text-sm text-ink-gray-6" data-tickets-resumen>
          {{ headline }}
        </p>
      </div>
      <div class="-mr-2 flex flex-none items-center">
        <label
          class="press grid size-12 cursor-pointer place-items-center rounded-full text-ink-gray-7"
          aria-label="Foto del ticket"
          title="Foto del ticket"
        >
          <span class="lucide-camera size-5" aria-hidden="true" />
          <input
            class="sr-only"
            type="file"
            accept="image/*,application/pdf"
            capture="environment"
            data-tickets-foto
            @change="photo"
          />
        </label>
        <button
          type="button"
          class="press grid size-12 place-items-center rounded-full text-ink-gray-7"
          aria-label="Ajustes de tickets"
          title="Ajustes de tickets"
          data-tickets-ajustes-abrir
          @click="settingsOpen = true"
        >
          <span class="lucide-settings-2 size-5" aria-hidden="true" />
        </button>
      </div>
    </div>

    <div
      v-if="!waiting.length && !hechos.length && !tickets.resumen?.buzones"
      class="mt-3 rounded-6 bg-surface-gray-1 p-3"
      data-tickets-invitacion
    >
      <p class="text-sm text-ink-gray-8">
        ¿Te dan ticket por correo? Enciende el buzón donde llegan y cada ticket
        aparece aquí, listo para registrarse en un toque. O toma la foto del
        ticket de papel.
      </p>
      <Button
        class="mt-2 min-h-11"
        variant="subtle"
        label="Leer tickets de mi correo"
        @click="settingsOpen = true"
      />
    </div>

    <ul
      v-if="items.length"
      class="mt-1 divide-y divide-outline-gray-1 border-y border-outline-gray-1"
      data-tickets-lista
    >
      <li
        v-for="item in items"
        :key="item.key"
        :data-ticket="item.ticket?.name"
      >
        <HechoPorExplicar
          v-if="item.hecho"
          :item="item.hecho"
          @undo="undo(item.hecho)"
        />
        <div v-else class="flex items-stretch gap-3 py-3">
          <button
            type="button"
            class="press flex min-h-11 min-w-0 flex-1 flex-col justify-start text-left"
            :data-ticket-abrir="item.ticket.name"
            @click="openTicket(item.ticket)"
          >
            <span
              class="block break-words text-base leading-snug"
              :class="
                item.lines.waiting
                  ? 'text-ink-gray-8'
                  : 'font-medium text-ink-gray-9'
              "
              >{{ item.lines.line }}</span
            >
            <span class="mt-0.5 block break-words text-sm text-ink-gray-6">{{
              item.lines.detail
            }}</span>
            <span
              v-if="problems[item.ticket.name]"
              role="alert"
              class="mt-1 block text-sm text-ink-red-7"
              >{{ problems[item.ticket.name] }}</span
            >
          </button>
          <div
            class="flex flex-none flex-col items-end justify-between gap-1.5"
          >
            <span class="num whitespace-nowrap text-base text-ink-gray-9">{{
              fmt(item.ticket.total)
            }}</span>
            <Button
              v-if="
                data?.can_book &&
                (oneTap(item.ticket) || approvable(item.ticket))
              "
              class="min-h-11"
              variant="subtle"
              :label="proposed(item.ticket) ? 'Aprobar' : 'Registrar'"
              :data-ticket-registrar="item.ticket.name"
              @click="answer([item.ticket])"
            />
          </div>
        </div>
      </li>
    </ul>

    <Button
      v-if="data?.can_book && quick.length > 1"
      class="mt-3 min-h-11 w-full"
      variant="solid"
      :label="
        quick.every(proposed)
          ? `Aprobar los ${quick.length}`
          : `Registrar los ${quick.length} con su cuenta`
      "
      data-tickets-todos
      @click="answer(quick)"
    />

    <div
      v-if="offer"
      class="mt-3 rounded-6 bg-surface-gray-1 p-3"
      role="status"
      data-tickets-oferta
    >
      <p class="text-sm text-ink-gray-8">{{ offer.text }}</p>
      <p v-if="offer.problem" role="alert" class="mt-1 text-sm text-ink-red-7">
        {{ offer.problem }}
      </p>
      <div v-if="!offer.done" class="mt-2 flex flex-wrap gap-2">
        <Button
          class="min-h-11"
          variant="solid"
          :label="
            offer.stop ? 'Dejar de registrarlos solos' : 'Sí, regístralos solos'
          "
          :loading="offer.busy"
          data-tickets-oferta-si
          @click="answerOffer()"
        />
        <Button
          class="min-h-11"
          variant="subtle"
          label="Ahora no"
          @click="offer = null"
        />
      </div>
    </div>

    <details v-if="solos.length" class="mt-3" data-tickets-solos>
      <summary
        class="fold-summary press flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm text-ink-gray-7"
      >
        <span
          class="lucide-chevron-right size-4 transition-transform"
          aria-hidden="true"
        />
        {{ solosText }}
      </summary>
      <ul class="divide-y divide-outline-gray-1">
        <li
          v-for="t in solos"
          :key="t.name"
          class="flex items-center justify-between gap-3 py-2 text-sm"
        >
          <span class="min-w-0">
            <span class="block break-words text-ink-gray-9"
              >{{ t.tienda }} {{ fmt(t.total) }}</span
            >
            <span class="block text-ink-gray-6"
              >{{ names[t.cuenta] || t.cuenta }} · {{ whenText(t.fecha) }}</span
            >
          </span>
          <Button
            class="min-h-11 flex-none"
            variant="subtle"
            label="Deshacer"
            :loading="writes.pending.has(t.name) || undoing.has(t.name)"
            @click="undoAlone(t)"
          />
        </li>
      </ul>
    </details>

    <details v-if="esperando.length" class="mt-1" data-tickets-banco>
      <summary
        class="fold-summary press flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm text-ink-gray-7"
      >
        <span
          class="lucide-chevron-right size-4 transition-transform"
          aria-hidden="true"
        />
        {{ ticketsCount(esperando.length) }} con tarjeta esperan su cargo del
        banco
      </summary>
      <ul class="divide-y divide-outline-gray-1">
        <li
          v-for="t in esperando"
          :key="t.name"
          class="flex items-center justify-between gap-3 py-2 text-sm"
        >
          <span class="min-w-0">
            <span class="block break-words text-ink-gray-9"
              >{{ t.tienda }} {{ fmt(t.total) }}</span
            >
            <span class="block text-ink-gray-6">{{ ticketDetail(t) }}</span>
            <span
              v-if="problems[t.name]"
              role="alert"
              class="block text-ink-red-7"
              >{{ problems[t.name] }}</span
            >
          </span>
          <Button
            class="min-h-11 flex-none"
            variant="ghost"
            label="Fue en efectivo"
            @click="openTicket({ ...t, forma_pago: 'Cash' })"
          />
        </li>
      </ul>
    </details>

    <details v-if="porFacturar.length" class="mt-1" data-tickets-facturas>
      <summary
        class="fold-summary press flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm text-ink-gray-7"
      >
        <span
          class="lucide-chevron-right size-4 transition-transform"
          aria-hidden="true"
        />
        {{ facturasTitle }}
      </summary>
      <div
        v-if="!receptor?.confirmado"
        class="flex items-center justify-between gap-3 py-2 text-sm"
        data-tickets-facturas-datos
      >
        <span class="min-w-0 text-ink-gray-7"
          >Primero confirma tus datos para facturar.</span
        >
        <Button
          class="min-h-11 flex-none"
          variant="subtle"
          label="Confirmar datos"
          @click="settingsOpen = true"
        />
      </div>
      <ul class="divide-y divide-outline-gray-1">
        <li
          v-for="t in porFacturar"
          :key="t.name"
          class="flex items-center justify-between gap-3 py-2 text-sm"
          :data-ticket-factura="t.name"
        >
          <span class="min-w-0">
            <span class="block break-words text-ink-gray-9"
              >{{ t.tienda }} {{ fmt(t.total) }}</span
            >
            <span class="block text-ink-gray-6">{{
              facturaLine(t, pedidas[t.name])
            }}</span>
            <span
              v-if="problems['f-' + t.name]"
              role="alert"
              class="block text-ink-red-7"
              >{{ problems['f-' + t.name] }}</span
            >
          </span>
          <Button
            v-if="receptor?.confirmado && !pedidas[t.name]"
            class="min-h-11 flex-none"
            variant="subtle"
            label="Pedir factura"
            :loading="writes.pending.has('f-' + t.name)"
            :data-ticket-pedir-factura="t.name"
            @click="pedirFactura(t)"
          />
        </li>
      </ul>
      <p v-if="receptor?.confirmado" class="py-2 text-sm text-ink-gray-6">
        A nombre de {{ receptor.texto }}
      </p>
    </details>

    <TicketSheet
      v-if="sheet.mounted"
      v-model:open="sheet.open"
      :ticket="sheet.ticket"
      :reading="sheet.reading"
      :problem="sheet.problem"
      :data="data"
      :names="names"
      :again="sheet.again"
      @save="sheetSave"
      @retake="photo"
    />
    <TicketsAjustesSheet
      v-if="settingsOpen || settingsMounted"
      v-model:open="settingsOpen"
      :data="data"
      :names="names"
      @changed="emit('reread')"
    />
  </section>
</template>

<script setup>
import {
  computed,
  defineAsyncComponent,
  inject,
  onBeforeUnmount,
  reactive,
  ref,
  watch,
} from 'vue'
import { useRoute } from 'vue-router'
import { Button, toast } from 'frappe-ui'
import HechoPorExplicar from '@/components/dinero/HechoPorExplicar.vue'
import { errorText, money } from '@/components/bancos/bancos'
import { blobBase64 } from '@/components/captura/scanApi'
import { prepareImage } from '@/components/ui/imageFiles'
import { booksSaidNo, PAGE_WRITES } from '@/components/dinero/porExplicar'
import {
  WAITING,
  WAITING_BANK,
  aloneDone,
  aloneOffer,
  approvable,
  doneDetail,
  doneTitle,
  facturaLine,
  oneTap,
  proposed,
  quickOnes,
  tapLine,
  rowLines,
  ticketDetail,
  ticketsApi,
  ticketsCount,
  whenText,
} from '@/components/dinero/tickets'

const TicketSheet = defineAsyncComponent(
  () => import('@/components/dinero/TicketSheet.vue'),
)
// the states a link may open: one still waiting for its answer (cash, or its card charge)
const OPEN_STATES = [WAITING, WAITING_BANK]
const TicketsAjustesSheet = defineAsyncComponent(
  () => import('@/components/dinero/TicketsAjustesSheet.vue'),
)

const props = defineProps({
  /** Por explicar's page (its `tickets` part from doco tickets.estado). */
  data: { type: Object, default: null },
  /** {account: label} of every account the page names. */
  names: { type: Object, default: () => ({}) },
})
// reread: something changed outside the page's data (the tickets settings)
const emit = defineEmits(['reread'])
const route = useRoute()
// Por explicar's one write queue: a tap answers on screen and its write waits its turn
const { run, writes, shown, painted, sheetOpen } = inject(PAGE_WRITES)

const hechos = reactive([])
const problems = reactive({})
// a ticket an undo put back, while the page on screen was read before the undo:
// name → {ticket, at, until} (until: the write generation from which a read has it)
const back = reactive(new Map())
// an undone «solo» ticket stays in its list, saving, until the read that moves it
const undoing = reactive(new Set())
// an answer whose reply never came: name → {entry, problem, after, from, ticket, retry, then}.
// Its receipt stays saving until a read from after its write says what the books kept;
// kept, what follows the booking (the «registrar solos» rule) goes then.
const unsure = new Map()
// a sheet's answer the books refused: name → {form, aside, problem}, so the sheet
// opens again on what was typed until the next answer for that ticket
const again = new Map()
const offer = ref(null)
const settingsOpen = ref(false)
const settingsMounted = ref(false)
const sheet = reactive({
  mounted: false,
  open: false,
  ticket: null,
  reading: false,
  problem: '',
  again: null,
})
let seq = 0

const tickets = computed(() => props.data?.tickets || null)
const fmt = (amount) => money(amount, props.data?.currency)
// what waits, without what a tap took off and with what an undo put back
const waiting = computed(() => {
  const listed = (tickets.value?.por_registrar || []).filter((t) =>
    shown(t.name),
  )
  const names = new Set(listed.map((t) => t.name))
  for (const b of back.values())
    if (!names.has(b.ticket.name) && painted.value < b.until)
      listed.splice(Math.min(b.at, listed.length), 0, b.ticket)
  return listed
})
const quick = computed(() => quickOnes(waiting.value))
const esperando = computed(() =>
  (tickets.value?.esperando_banco || []).filter((t) => shown(t.name)),
)
const porFacturar = computed(() => tickets.value?.facturas?.por_pedir || [])
const receptor = computed(() => tickets.value?.facturas?.receptor || null)
// what a tap asked of each store, while the page still lists the ticket
const pedidas = reactive({})
const facturasTitle = computed(() => {
  const n = porFacturar.value.length
  return n === 1 ? '1 se puede facturar' : `${n} se pueden facturar`
})
const solos = computed(() =>
  (tickets.value?.hechos || []).filter((t) => t.registrado_solo),
)
const solosText = computed(() => {
  const n = solos.value.length
  const total = solos.value.reduce((s, t) => s + Number(t.total || 0), 0)
  return `${n === 1 ? '1 se registró solo' : `${n} se registraron solos`} esta semana (${fmt(total)})`
})
// what waits as the list shows it, so a tap changes the count with the row
const headline = computed(() => {
  const count = waiting.value.length
  if (!count)
    return 'Nada por registrar: los tickets de tu correo y tus fotos llegan aquí.'
  const total = waiting.value.reduce((s, t) => s + Number(t.total || 0), 0)
  return `${ticketsCount(count)} · ${fmt(total)}. ${tapLine(count, quick.value.length, waiting.value.filter(approvable).length)}`
})
// each tap's result sits where its ticket was
const items = computed(() => {
  const list = waiting.value.map((t) => ({
    key: t.name,
    ticket: t,
    lines: rowLines(t, props.names),
  }))
  for (const h of [...hechos].sort((a, b) => a.at - b.at))
    list.splice(Math.min(h.at, list.length), 0, { key: h.key, hecho: h })
  return list
})

watch(settingsOpen, (open) => {
  if (open) settingsMounted.value = true
})

// Another company: nothing of the one before stays, and its answers paint nothing.
let scope = 0
watch(
  () => props.data?.company,
  (now, before) => {
    if (!before || now === before) return
    scope++
    hechos.splice(0)
    for (const k of Object.keys(problems)) delete problems[k]
    for (const k of Object.keys(pedidas)) delete pedidas[k]
    back.clear()
    undoing.clear()
    unsure.clear()
    again.clear()
    offer.value = null
  },
)
// The page left: an answer still on its way paints nothing here (a sheet's refusal
// says so in a toast).
onBeforeUnmount(() => scope++)

// A put-back ticket the page lists again, and an undone «solo» the page moved,
// need nothing more from here.
watch(tickets, (now) => {
  const listed = new Set((now?.por_registrar || []).map((t) => t.name))
  for (const [name, b] of back)
    if (listed.has(name) || painted.value >= b.until) back.delete(name)
  const alone = new Set(solos.value.map((t) => t.name))
  for (const name of undoing) if (!alone.has(name)) undoing.delete(name)
  // an answer with no reply: still in the list it was in means it was not kept, gone means kept
  for (const [name, u] of unsure) {
    if (painted.value < u.after) continue
    unsure.delete(name)
    writes.show(name)
    if ((now?.[u.from] || []).some((t) => t.name === name)) {
      dropHecho(u.entry)
      comeBack(u.ticket, u.problem, u.retry)
      continue
    }
    u.entry.pending = false
    if (!u.then) continue
    const mine = scope
    run(({ company }) =>
      u.then({ out: {}, company, entries: new Map([[name, u.entry]]), mine }),
    )
  }
})

// A bell or a link opens one ticket once: /bancos/por-explicar?ticket=TCK-…
// A save repaints the page, and with it this watch reads again: the same link
// must not open a second time the ticket it already opened (a booked one comes
// back with its proposal, asking to approve it over and over).
let linked = ''
watch(
  () => [route.query.ticket, props.data?.company],
  async ([name, company]) => {
    if (!name || !company || sheet.open) return
    const key = `${company}|${name}`
    if (key === linked) return
    linked = key
    const listed = waiting.value.find((t) => t.name === name)
    if (listed) return openTicket(listed)
    try {
      const t = await ticketsApi('uno', { company, ticket: name })
      // a link to a ticket already answered (booked, set aside) opens nothing to approve
      if (OPEN_STATES.includes(t?.estado)) openTicket(t)
    } catch {
      // the link is old: the list shows what waits
    }
  },
  { immediate: true },
)

// A ticket still saving opens nothing: its receipt holds its place, also after a
// lost reply until the read says what the books kept.
function saving(name) {
  return writes.pending.has(name) || unsure.has(name)
}

function openTicket(t) {
  if (saving(t.name)) return
  Object.assign(sheet, {
    mounted: true,
    open: true,
    ticket: t,
    reading: false,
    problem: '',
    again: again.get(t.name) || null,
  })
}

function indexOf(name) {
  return Math.max(
    0,
    items.value.findIndex((i) => i.ticket?.name === name),
  )
}

// A booked ticket as its store's answer books it: the row it leaves shows this at the tap.
function booked(t, row = {}) {
  const cuenta = row.cuenta || t.sugerencia?.cuenta
  return {
    ...t,
    cuenta,
    caja: t.sugerencia?.caja,
    nota: cuenta === t.sugerencia?.cuenta ? t.sugerencia?.nota : '',
  }
}

function hechoFields(kind, t, row = {}) {
  const lines = []
  if (kind === 'registrado') {
    const line = doneDetail(t, props.names)
    if (line) lines.push(line)
    if (row.already)
      lines.push('Ya estaba registrado: no se registró otra vez.')
  }
  return {
    title: doneTitle(kind, t, props.names, fmt),
    lines,
    canUndo: !row.already,
  }
}

function addHecho(kind, t, at, extra = {}) {
  const entry = {
    key: `ticket-hecho-${++seq}`,
    at,
    ticket: t.name,
    // the row as it waited, for an undo that puts it back
    row: extra.row || t,
    ...hechoFields(kind, t),
    busy: false,
    problem: '',
    pending: false,
    ...extra,
  }
  hechos.push(entry)
  return hechos[hechos.length - 1]
}

function dropHecho(entry) {
  const idx = hechos.indexOf(entry)
  if (idx >= 0) hechos.splice(idx, 1)
}

function offerFrom(out) {
  const first = out?.ofrecer_solo?.[0]
  offer.value = first
    ? {
        ...first,
        text: aloneOffer(first, props.names),
        busy: false,
        problem: '',
      }
    : offer.value
}

// A tap answers tickets, from their row (booked with their store's answer: the
// defaults) or from the sheet: each receipt takes its ticket's place at once (still
// saving, no undo yet), the write waits its turn in the page's queue, and a refusal
// brings the ticket back with the reason. `how`: the answer (kind) and its call
// (method, args), the ticket as its receipt shows it (shown), what follows in the
// same task once the books kept it (then) and, from the sheet, the sheet to open
// again as typed when they refuse it (retry).
function answer(list, how = {}) {
  const {
    kind = 'registrado',
    method = 'registrar',
    args = (fresh) => ({ tickets: fresh.map((t) => ({ ticket: t.name })) }),
    shown = booked,
    then = null,
    retry = null,
  } = how
  const fresh = list.filter((t) => t?.name && !saving(t.name))
  if (!fresh.length) return
  const entries = new Map()
  // the list each ticket waits in: still there after a lost reply means not kept
  const from = new Map()
  for (const t of fresh) {
    delete problems[t.name]
    again.delete(t.name)
    writes.pending.add(t.name)
    from.set(t.name, listOf(t.name))
    entries.set(
      t.name,
      addHecho(kind, shown(t), indexOf(t.name), {
        pending: true,
        row: waiting.value.find((w) => w.name === t.name) || t,
      }),
    )
    writes.hide(t.name)
  }
  const mine = scope
  const failed =
    kind === 'registrado' ? 'No se pudo registrar.' : 'No se pudo guardar.'
  // the books kept nothing: back in its place with the reason, or a toast once gone
  // (only the books' own no says it was not saved; without a reply it may have been)
  const refuse = (t, reason, said) => {
    if (mine !== scope) {
      if (!retry) return
      const head = doneTitle(null, t, props.names, fmt)
      const no = kind === 'registrado' ? 'No se registró' : 'No se guardó'
      toast.error(`${said ? `${no}: ${head}` : head}. ${reason}`)
      return
    }
    dropHecho(entries.get(t.name))
    writes.show(t.name)
    writes.pending.delete(t.name)
    comeBack(t, reason, retry)
  }
  return run(async ({ company }) => {
    try {
      const out = await ticketsApi(method, {
        company,
        ...args(fresh),
        pagina: 0,
      })
      const rows = new Map((out.tickets || []).map((r) => [r.ticket, r]))
      let kept = false
      for (const t of fresh) {
        const row = rows.get(t.name)
        if (!row?.ok) {
          refuse(t, row?.error || failed, Boolean(row))
          continue
        }
        kept = true
        if (mine !== scope) continue
        Object.assign(entries.get(t.name), {
          ...hechoFields(kind, shown(t, row), row),
          pending: false,
        })
        writes.leaves(t.name)
      }
      if (then && kept) await then({ out, company, entries, mine })
      else if (mine === scope) offerFrom(out)
    } catch (e) {
      const reason = errorText(e)
      // no reply: the books may have kept it, and the read after the run says so
      if (mine === scope && !booksSaidNo(e)) {
        const after = writes.readFrom() + 1
        for (const t of fresh)
          unsure.set(t.name, {
            entry: entries.get(t.name),
            problem: reason,
            after,
            from: from.get(t.name),
            ticket: t,
            retry,
            then,
          })
        return
      }
      for (const t of fresh) refuse(t, reason, booksSaidNo(e))
    } finally {
      for (const t of fresh) writes.pending.delete(t.name)
    }
  })
}

function listOf(name) {
  const bank = tickets.value?.esperando_banco || []
  return bank.some((t) => t.name === name) ? 'esperando_banco' : 'por_registrar'
}

// A ticket the books did not take, back in its list with the reason; one answered
// from the sheet opens it again as typed, unless a sheet is already on screen.
function comeBack(t, reason, retry) {
  problems[t.name] = reason
  if (!retry) return
  again.set(t.name, { ...retry.typed, problem: reason })
  if (!sheet.open && !settingsOpen.value && !sheetOpen())
    openTicket(retry.ticket)
}

// The sheet hands over the answer as chosen there; from then on it is the row's tap.
function sheetSave({ kind, ticket: t, line, motivo, solo, typed }) {
  if (!sheet.open || !t?.name || saving(t.name)) return
  sheet.open = false
  const retry = { ticket: t, typed }
  const asIs = (x) => x
  if (kind === 'apartado')
    return answer([t], {
      kind,
      method: 'apartar',
      args: () => ({ tickets: [t.name], motivo }),
      shown: asIs,
      retry,
    })
  if (kind === 'tarjeta')
    return answer([t], {
      kind,
      method: 'con_tarjeta',
      args: () => ({ tickets: [t.name] }),
      shown: asIs,
      retry,
    })
  return answer([t], {
    args: () => ({ tickets: [line] }),
    shown: (x) => ({
      ...x,
      cuenta: line.cuenta,
      caja: line.caja,
      nota: line.nota,
    }),
    then: solo === undefined ? null : (done) => storeAlone(t, line, solo, done),
    retry,
  })
}

// The «registrar solos» switch, after the booking was kept, in the same queued task.
async function storeAlone(t, line, solo, { out, company, entries, mine }) {
  try {
    await ticketsApi('regla', {
      company,
      tienda: t.tienda,
      solo: solo ? 1 : 0,
      cuenta: line.cuenta,
      caja: line.caja,
      etiquetas: line.etiquetas,
      pagina: 0,
    })
    if (mine !== scope) return
    if (!solo) return offerFrom(out)
    offer.value = {
      tienda: t.tienda,
      done: true,
      text: aloneDone(t.tienda),
    }
  } catch (e) {
    // the booking stands; its receipt says why the switch did not
    if (mine === scope) entries.get(t.name).problem = errorText(e)
  }
}

// The store's portal can take a minute and books nothing: it runs beside the
// page's queue, so no booking waits behind it; the page is read after it.
async function pedirFactura(t) {
  const key = 'f-' + t.name
  if (writes.pending.has(key)) return
  writes.pending.add(key)
  delete problems[key]
  const company = props.data.company
  const mine = scope
  try {
    const out = await ticketsApi('pedir_factura', {
      company,
      ticket: t.name,
      pagina: 0,
    })
    if (mine === scope) pedidas[t.name] = out.factura?.mensaje || 'pedida'
  } catch (e) {
    if (mine === scope) problems[key] = errorText(e)
  } finally {
    writes.pending.delete(key)
  }
  if (mine === scope) emit('reread')
}

// «Deshacer» puts the ticket back where it was at once; a refusal brings the
// receipt back with the reason.
function undo(h) {
  if (h.busy || h.pending) return
  // where the receipt is among the tickets still waiting
  const pos = items.value.findIndex((i) => i.hecho === h)
  const at = items.value
    .slice(0, Math.max(0, pos))
    .filter((i) => i.ticket).length
  dropHecho(h)
  h.problem = ''
  writes.show(h.ticket)
  back.set(h.ticket, { ticket: h.row, at, until: Infinity })
  // the booking stands: the receipt comes back where it was, with the reason
  const mine = scope
  const refuse = (reason) => {
    if (mine !== scope) return
    back.delete(h.ticket)
    writes.hide(h.ticket)
    writes.leaves(h.ticket)
    h.problem = reason
    hechos.push(h)
  }
  return run(
    async ({ company }) => {
      try {
        const out = await ticketsApi('deshacer', {
          company,
          tickets: [h.ticket],
          pagina: 0,
        })
        const row = out.tickets?.[0]
        if (row && !row.ok) return refuse(row.error)
        const put = back.get(h.ticket)
        if (put) put.until = writes.readFrom() + 1
      } catch (e) {
        refuse(errorText(e))
      }
    },
    { settleMs: 0 },
  )
}

function undoAlone(t) {
  if (writes.pending.has(t.name) || undoing.has(t.name)) return
  writes.pending.add(t.name)
  const mine = scope
  return run(
    async ({ company }) => {
      try {
        const out = await ticketsApi('deshacer', {
          company,
          tickets: [t.name],
          pagina: 0,
        })
        const row = out.tickets?.[0]
        if (mine !== scope) return
        if (row && !row.ok) {
          problems[t.name] = row.error
          return
        }
        undoing.add(t.name)
        if (row?.tienda_sola)
          offer.value = {
            tienda: row.tienda_sola,
            stop: true,
            text: `El ticket vuelve a esperar. ¿Dejar de registrar solos los de ${row.tienda_sola}?`,
            busy: false,
            problem: '',
          }
      } catch (e) {
        if (mine === scope) problems[t.name] = errorText(e)
      } finally {
        writes.pending.delete(t.name)
      }
    },
    { settleMs: 0 },
  )
}

function answerOffer() {
  const o = offer.value
  if (!o || o.busy) return
  o.busy = true
  o.problem = ''
  const mine = scope
  return run(async ({ company }) => {
    try {
      await ticketsApi('regla', {
        company,
        tienda: o.tienda,
        solo: o.stop ? 0 : 1,
        pagina: 0,
      })
      if (mine !== scope) return
      offer.value = {
        ...o,
        done: true,
        busy: false,
        text: o.stop
          ? `Listo: los tickets de ${o.tienda} vuelven a preguntarte.`
          : aloneDone(o.tienda),
      }
    } catch (e) {
      o.problem = errorText(e)
      o.busy = false
    }
  })
}

async function photo(event) {
  const file = event?.target?.files?.[0]
  if (event?.target) event.target.value = ''
  if (!file || !props.data?.company) return
  Object.assign(sheet, {
    mounted: true,
    open: true,
    ticket: null,
    reading: true,
    problem: '',
    again: null,
  })
  // the picture is read beside the page's queue (it books nothing), then the page is read
  const company = props.data.company
  const mine = scope
  try {
    const light = await prepareImage(file, { keepPng: false })
    const out = await ticketsApi('foto', {
      company,
      file_name: light.name || file.name || 'ticket.jpg',
      content_b64: await blobBase64(light),
      pagina: 0,
    })
    if (mine !== scope) return
    sheet.ticket = out.ticket
    emit('reread')
  } catch (e) {
    if (mine === scope) sheet.problem = errorText(e)
  } finally {
    sheet.reading = false
  }
}
</script>
