<template>
  <!-- «Por decidir»: every choice that waits for the person, from doco's
       door (pendientes/mesa). Mazo: one big card at a time, swiped (right
       does it, left says no, up edits, down puts it off) or decided with its
       buttons and keys; on a desk the list, the card and its record side by
       side. Lista: the same rows as Pendientes «Por decidir». Chips narrow by
       area and kind; the view and the order stay per device. «Elegir varias»
       (or a long press on the card) fans the deck into tiles on a phone and
       a table on a desk: each chosen card carries its option, note, person or
       time, «Revisar N» shows the preview and «Aplicar N» decides them;
       «Aplicar las N sugeridas» takes the cards the door recommends. -->
  <div class="relative flex min-h-0 min-w-0 flex-1 flex-col" data-decidir>
    <AppBar
      v-if="isPhone"
      :title="__('To decide')"
      back
      :back-label="__('Pendientes')"
    />
    <div class="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div class="flex flex-wrap items-center gap-2 px-4 pb-2 pt-3 lg:px-6">
        <h1
          v-if="!isPhone"
          class="title-face mr-2 text-2xl font-semibold text-ink-gray-9"
        >
          {{ __('To decide') }}
        </h1>
        <div class="w-44">
          <Segmented
            :model-value="state.view"
            :label="__('View')"
            :options="[
              { value: 'mazo', label: __('Deck') },
              { value: 'lista', label: __('List') },
            ]"
            @update:model-value="(v) => setState({ view: v })"
          />
        </div>
        <template v-if="state.view === 'mazo'">
          <label class="sr-only" for="decidir-orden">{{ __('Sort') }}</label>
          <select
            id="decidir-orden"
            class="h-10 rounded-full border border-outline-gray-2 bg-surface-base pl-3 pr-8 text-sm text-ink-gray-8"
            :value="state.sort"
            data-decidir-orden
            @change="setState({ sort: $event.target.value })"
          >
            <option v-for="sort in SORTS" :key="sort" :value="sort">
              {{ sortLabel(sort) }}
            </option>
          </select>
        </template>
        <Button
          v-if="suggested && !pick"
          :label="__('Apply the {0} suggested', [suggested])"
          :loading="lote.busy && lote.suggested"
          data-decidir-sugeridas
          @click="openSuggested"
        />
        <span class="ml-auto flex items-center gap-1">
          <button
            v-if="state.view === 'mazo' && cards.length"
            type="button"
            class="press grid size-11 place-items-center rounded-full text-ink-gray-8"
            :class="
              pick
                ? 'bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)]'
                : ''
            "
            :aria-pressed="pick ? 'true' : 'false'"
            :aria-label="__('Choose several')"
            :title="__('Choose several')"
            data-decidir-varias
            @click="pick ? leavePick() : enterPick(top?.id || '')"
          >
            <span class="lucide-square-check size-5" aria-hidden="true" />
          </button>
          <span
            v-if="state.view === 'mazo' && cards.length && !pick"
            class="num text-sm text-ink-gray-7"
            data-decidir-posicion
            >{{ positionText(decidedHere, total, tr) }}</span
          >
          <span
            ref="counter"
            class="num inline-flex min-h-8 items-center gap-1 rounded-full bg-[var(--muelle-secondary-container)] px-3 text-sm text-[var(--muelle-on-secondary-container)]"
            :title="__('Done today')"
            data-decidir-hecho
          >
            <span class="lucide-check size-4" aria-hidden="true" />{{
              today.hechas
            }}
          </span>
        </span>
      </div>
      <div v-if="state.view === 'mazo' && chips.length > 1" class="pb-2">
        <FilterChips
          :model-value="chipValue(state)"
          :label="__('What to see')"
          :chips="chips"
          @update:model-value="(v) => setState(fromChip(v))"
        />
      </div>
      <p
        v-if="last"
        role="status"
        class="mx-4 mb-2 flex min-h-11 items-center gap-2 rounded-6 bg-surface-gray-2 pl-3 pr-1 text-sm text-ink-gray-8 lg:mx-6"
        data-decidir-ultimo
      >
        <span
          class="min-w-0 flex-1"
          :class="
            last.undo || last.retry ? 'line-clamp-2 leading-tight' : 'truncate'
          "
          >{{ last.text }}</span
        >
        <button
          v-if="last.undo"
          type="button"
          class="press min-h-11 rounded-full px-3 font-medium text-ink-gray-9"
          aria-keyshortcuts="Z"
          data-decidir-deshacer
          @click="undoLast"
        >
          {{ __('Undo') }}
        </button>
        <button
          v-else-if="last.retry"
          type="button"
          class="press min-h-11 rounded-full px-3 font-medium text-ink-gray-9"
          data-decidir-reintentar
          @click="last.retry()"
        >
          {{ __('Retry') }}
        </button>
      </p>
      <p
        v-if="problem"
        role="alert"
        class="mx-4 mb-2 rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7 lg:mx-6"
      >
        {{ problem }}
        <Button class="ml-2 min-h-11" :label="__('Retry')" @click="load" />
      </p>

      <ApprovalList
        v-if="state.view === 'lista'"
        class="min-h-0 flex-1 overflow-y-auto"
        route-name="Decidir"
        :state="{ segment: 'approve', kind: state.kind, q: '' }"
        @segment="
          (segment) => router.push({ name: 'Pendientes', query: { segment } })
        "
      />

      <div
        v-else-if="!loaded"
        role="status"
        class="mx-auto w-full max-w-[560px] px-4 pt-2"
      >
        <div class="h-96 animate-pulse rounded-8 bg-surface-gray-2" />
      </div>

      <div
        v-else-if="!pending.length"
        class="mx-auto w-full max-w-md px-6 py-10 text-center"
        data-decidir-vacio
      >
        <span
          class="lucide-check-check mx-auto block size-10 text-ink-gray-5"
          aria-hidden="true"
        />
        <p class="title-face mt-3 text-2xl font-semibold text-ink-gray-9">
          {{ __('Nothing to decide') }}
        </p>
        <p v-if="today.regla" class="mt-1 text-sm text-ink-gray-7">
          {{ __('Your rules decided {0} today', [today.regla]) }}
        </p>
        <ul
          v-if="today.recibos.length"
          class="mt-6 space-y-2 text-left"
          data-decidir-recibos
        >
          <li
            v-for="receipt in today.recibos"
            :key="receipt.accion"
            class="flex min-h-11 items-center gap-2 rounded-6 bg-surface-gray-1 pl-3 pr-1 text-sm text-ink-gray-8"
          >
            <span class="min-w-0 flex-1 truncate">{{
              undoing.has(receipt.accion)
                ? __('Undoing: {0}', [receipt.recibo || receipt.resumen])
                : receipt.recibo || receipt.resumen
            }}</span>
            <button
              v-if="undoOf(receipt) && !undoing.has(receipt.accion)"
              type="button"
              class="press min-h-11 rounded-full px-3 font-medium text-ink-gray-9"
              @click="undo(receipt)"
            >
              {{ __('Undo') }}
            </button>
          </li>
        </ul>
      </div>

      <div
        v-else-if="pick"
        ref="grid"
        class="px-4 pb-40 lg:px-6"
        data-decidir-elegir
      >
        <LoteGrid
          :views="pickViews"
          :tiles="tiles"
          :selected="selected"
          :results="lote.results"
          :wide="wide"
          :money="money"
          @pick="choose"
          @set="setTile"
          @more="openTile"
        />
      </div>

      <div v-else class="flex min-h-0 flex-1 gap-4 px-4 pb-28 lg:px-6 lg:pb-6">
        <!-- desk: the list of what waits -->
        <ul
          v-if="wide"
          class="w-72 flex-none space-y-1 overflow-y-auto"
          :aria-label="__('Waiting')"
          data-decidir-lista
        >
          <li v-for="card in pending" :key="card.id">
            <button
              type="button"
              class="state-layer flex w-full min-w-0 items-center gap-2 rounded-6 px-3 py-2 text-left text-sm"
              :class="
                card.id === top?.id
                  ? 'bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)]'
                  : 'text-ink-gray-8'
              "
              :aria-current="card.id === top?.id ? 'true' : undefined"
              @click="bringUp(card.id)"
            >
              <span class="min-w-0 flex-1">
                <span class="block truncate font-medium">{{ card.title }}</span>
                <span class="block truncate text-xs text-ink-gray-6">{{
                  card.sourceLabel
                }}</span>
              </span>
              <span v-if="card.amount !== null" class="num flex-none">{{
                money(card.amount, card.currency)
              }}</span>
            </button>
          </li>
        </ul>

        <!-- the deck: the card on top and the one under it -->
        <div
          ref="deckBox"
          class="relative mx-auto w-full max-w-[560px] flex-none self-start"
          data-decidir-mazo
          @pointerdown="pressStart"
          @pointermove="pressMove"
          @pointerup="pressEnd"
          @pointercancel="pressEnd"
        >
          <!-- the card under the top one: as tall as it, rising as it leaves -->
          <div
            v-if="under"
            :key="under.id"
            class="pointer-events-none absolute inset-0 overflow-hidden rounded-8"
            :style="swipe.nextStyle.value"
            aria-hidden="true"
          >
            <DecideCard :view="under" :money="money" />
          </div>
          <DecideCard
            v-if="top"
            :key="top.id"
            ref="topCard"
            class="relative"
            :view="top"
            :state="topState.state"
            :diff="topState.diff || []"
            :receipt="topState.receipt"
            :who="topState.who"
            :age="ageOf(top)"
            :money="money"
            :swipe="topBusy ? null : swipe"
            :lock="lying ? 'x' : ''"
            :ways="ways"
            :passable="passable(top)"
            :busy="topBusy"
            :option="choice[top.id] || ''"
            @update:option="(key) => (choice[top.id] = key)"
            @decide="(o) => act(o.negative ? 'no' : 'yes', o)"
            @later="act('later')"
            @edit="act('edit')"
            @pass="act('pass')"
            @apply-changed="applyChanged"
            @guard="runGuard"
          />
        </div>

        <!-- desk: the record the card is about, and what was decided before -->
        <aside
          v-if="wide && top"
          class="min-w-0 flex-1 space-y-4 overflow-y-auto"
          data-decidir-registro
        >
          <!-- «Antes»: the last decisions of this kind, who took them -->
          <ul
            v-if="antes.length"
            class="space-y-1 text-sm text-ink-gray-8"
            :aria-label="__('Before')"
            data-decidir-antes
          >
            <li v-for="row in antes" :key="row.name" class="flex gap-2">
              <span class="min-w-0 flex-1 truncate">{{ row.resumen }}</span>
              <span class="flex-none text-ink-gray-6">{{
                row.decidido_por
              }}</span>
            </li>
          </ul>
          <RecordActivity
            v-if="recordOf(top)"
            :key="top.id"
            :doctype="recordOf(top).doctype"
            :name="recordOf(top).name"
            :title="top.title"
            :currency="top.currency || undefined"
            :files="false"
          />
          <RouterLink
            v-if="top.url && top.url.startsWith('/crm/')"
            :to="top.url.slice(4)"
            class="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-ink-gray-8"
          >
            {{ __('Open it') }}
            <span class="lucide-arrow-up-right size-4" aria-hidden="true" />
          </RouterLink>
        </aside>
      </div>
    </div>
    <LoteBar
      v-if="pick && !lote.result"
      :count="selected.size"
      :total="pickViews.length"
      :busy="lote.busy"
      :options="sharedOptions"
      :records="hasRecords"
      @all="selected = new Set(pickViews.map((v) => v.id))"
      @none="selected = new Set()"
      @option="(key) => setChosen({ opcion: key })"
      @action="bulkAction"
      @review="review"
    />
    <LoteSheet
      v-if="lote.mounted"
      :open="lote.open"
      :plan="lote.plan"
      :result="lote.result"
      :progress="lote.progress"
      :busy="lote.busy"
      :error="lote.error"
      :money="money"
      @close="closeLote"
      @apply="applyLote"
      @undo-all="undoLote"
      @fix="fixLine"
    />
    <LoteTileSheet
      v-if="tileSheet.view"
      :view="tileSheet.view"
      :tile="tiles[tileSheet.view.id]"
      :passable="passable(tileSheet.view)"
      @close="tileSheet.view = null"
      @save="saveTile"
      @drop="dropTile"
      @later="tileTo('later')"
      @pass="tileTo('pass')"
    />
    <DecisionSheet
      :mode="sheet.mode"
      :view="sheet.view"
      :option="sheet.option"
      :busy="batchBusy"
      :error="sheet.error"
      :draft="sheet.draft"
      :warm="loaded && state.view === 'mazo'"
      @close="closeSheet"
      @later="postpone"
      @pass="passTo"
      @edit="saveEdit"
      @note="withNote"
      @ask="askMuelle"
      @task="makeTask"
      @reassign="reassign"
    />
  </div>
</template>
<script setup>
import {
  computed,
  defineAsyncComponent,
  nextTick,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  watch,
} from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Button, toast } from 'frappe-ui'
import { AppBar, FilterChips, Segmented } from '@/components/ui'
import DecideCard from '@/components/ui/DecideCard.vue'
import { useSwipeDeck } from '@/components/ui/swipe.js'
import ApprovalList from '@/components/pendientes/ApprovalList.vue'
import DecisionSheet from '@/components/decidir/DecisionSheet.vue'
import LoteGrid from '@/components/decidir/LoteGrid.vue'
import LoteBar from '@/components/decidir/LoteBar.vue'
import { isMobile as isPhone } from '@/composables/breakpoint'
import { useTapWrites } from '@/composables/useTapWrites'
import { loadAssistant } from '@/components/assistant/assistantDoor'
import { formatMoney } from '@/utils/display'
import { formatMoment } from '@/utils/contactos'
import { errorText } from '@/utils/errorText'
import {
  cardDiff,
  cardView,
  positionText,
  stateOf,
  swipeMap,
} from '@/vendor/muelle-shell/contracts'
import {
  PERSONAL,
  SORTS,
  allCards,
  allowedOf,
  chipRows,
  chipValue,
  decidirArgs,
  deckCards,
  fromChip,
  intentOf,
  keyAction,
  mesaApi,
  passable,
  refusalOf,
  remember,
  remembered,
  requestId,
  sortLabel,
  stateFrom,
  toQuery,
  undoOf,
} from '@/utils/decidir'
import {
  commonOptions,
  fromBatch,
  linesOf,
  noToAll,
  rangeOf,
  setAll,
  suggestedCount,
  tileFor,
  toggle,
} from '@/utils/lote'
import { masivoApi } from '@/components/masivo/masivo.js'

const RecordActivity = defineAsyncComponent(
  () => import('@/components/documentos/RecordActivity.vue'),
)
const LoteSheet = defineAsyncComponent(
  () => import('@/components/decidir/LoteSheet.vue'),
)
const LoteTileSheet = defineAsyncComponent(
  () => import('@/components/decidir/LoteTileSheet.vue'),
)

const tr = (text, replace) => __(text, replace)
const route = useRoute()
const router = useRouter()
const state = reactive(stateFrom(route.query, remembered()))
function setState(patch) {
  Object.assign(state, patch)
  remember(state)
  router.replace({ query: toQuery(state) })
}
watch(
  () => route.query,
  (query) => Object.assign(state, stateFrom(query, remembered())),
)

const wide = ref(false)
// a screen lying down is shorter than a card (DecideCard's own 560 px): a finger
// on it scrolls the page, and only a sideways swipe decides
const lying = ref(false)
function measure() {
  if (typeof window === 'undefined') return
  wide.value = window.innerWidth >= 1024
  lying.value = window.innerHeight <= 560
}

const data = ref({ rows: [], kinds: [] })
const loaded = ref(false)
const problem = ref('')
const today = ref({ hechas: 0, regla: 0, recibos: [] })
const done = reactive(new Set())
// cards that came back (a refusal, an undo): first in the deck
const back = ref([])
const states = reactive({})
const choice = reactive({})

let loadSeq = 0
async function load() {
  const mine = ++loadSeq
  problem.value = ''
  try {
    const [lista, hoy] = await Promise.all([
      allCards((start, size) => mesaApi('lista', { start, page_length: size })),
      mesaApi('hoy').catch(() => null),
    ])
    if (mine !== loadSeq) return
    data.value = lista || { rows: [], kinds: [] }
    if (hoy) today.value = hoy
    // a phone notice or a mail opens its own card first (doco pendientes/aviso)
    const own =
      typeof route.query.tarjeta === 'string' ? route.query.tarjeta : ''
    if (own && !back.value.includes(own)) back.value = [own, ...back.value]
    // a batch opens once per visit of its link
    if (route.query.lote && route.query.lote !== batchSeen.value) {
      batchSeen.value = String(route.query.lote)
      openBatch(batchSeen.value)
    }
  } catch (e) {
    if (mine === loadSeq) problem.value = errorText(e)
  } finally {
    if (mine === loadSeq) loaded.value = true
  }
}

const cards = computed(() => deckCards(data.value.rows, state))
const total = computed(() => cards.value.length)
const chips = computed(() =>
  chipRows(
    data.value.rows.filter((r) => r.card),
    data.value.kinds,
  ),
)
const pending = computed(() => {
  const waiting = cards.value.filter((c) => !done.has(c.id))
  const first = back.value
    .map((id) => waiting.find((c) => c.id === id))
    .filter(Boolean)
  return [...first, ...waiting.filter((c) => !back.value.includes(c.id))]
})
// «3 de 18»: the cards of this read decided here, then the one on top
const decidedHere = computed(
  () => cards.value.filter((c) => done.has(c.id)).length,
)
const top = computed(() => pending.value[0] || null)
const under = computed(() => pending.value[1] || null)
const topState = computed(
  () => (top.value && states[top.value.id]) || { state: 'nueva' },
)
const ways = computed(() => (top.value ? swipeMap(top.value) : null))

// the record's currency; a card that names none shows the figure alone
function money(amount, currency) {
  return currency
    ? formatMoney(amount, currency)
    : new Intl.NumberFormat(undefined, { minimumFractionDigits: 2 }).format(
        amount,
      )
}
function ageOf(card) {
  return card.requestedAt ? formatMoment(card.requestedAt) : ''
}
function recordOf(card) {
  const row = card?.row
  if (!row || PERSONAL.includes(card.source) || !row.doctype || !row.name)
    return null
  return { doctype: row.doctype, name: row.name }
}
function bringUp(id) {
  back.value = [id, ...back.value.filter((x) => x !== id)]
}

// Decisions and the sheets' writes go one by one in tap order, each with its
// request id; a card waits only for its own write, so the next one is live at once.
const writes = useTapWrites()
const saving = writes.pending
const topBusy = computed(() => Boolean(top.value && saving.has(top.value.id)))
// the batch sheets' own calls (a task, a reassignment) keep their sheet open
const batchBusy = ref(false)
const swipe = useSwipeDeck({
  allowed: () =>
    states[top.value?.id]?.state === 'cambio'
      ? {}
      : allowedOf(top.value, { busy: topBusy.value }),
  lock: () => (lying.value ? 'x' : ''),
  onCommit: (dir) =>
    act({ right: 'yes', left: 'no', up: 'edit', down: 'later' }[dir]),
})
watch(
  () => top.value?.id,
  () => swipe.reset(),
)

// `target`: '' one card on top, 'tile' one chosen card, 'lote' every chosen card;
// `draft`: the sheet as it was chosen, when a refusal brings it back
const sheet = reactive({
  mode: '',
  view: null,
  option: null,
  error: '',
  target: '',
  draft: null,
})
// The line over the deck: the last tap and how it went. A decision says what
// was asked at the tap and takes the door's answer when it comes, so a send or
// money never reads as done before the server says so.
const last = ref(null)
// Every tap's line as it stands now, answered or not: a tap whose write comes
// back undone gives the line back to the tap before it.
const lines = new Map()
let lineSeq = 0
function say(view, text, more = {}) {
  lineSeq += 1
  const line = { id: lineSeq, view, text, undo: null, retry: null, ...more }
  return show({ ...line, prior: last.value?.id || 0 })
}
const ownsLine = (line) => Boolean(line) && last.value?.id === line
// the line takes this tap at once
function show(line) {
  lines.set(line.id, line)
  last.value = line
  return line.id
}
// a tap as it stands now; on the line only while the line is still that tap's
function keep(id, line) {
  if (line) lines.set(id, line)
  else lines.delete(id)
  if (ownsLine(id)) last.value = line
}
// a tap given back stands for the one before it
function lineNow(id) {
  let line = lines.get(id)
  while (line?.given) line = lines.get(line.prior)
  return line || null
}
/** A tap whose write came back undone (refused, changed, decided elsewhere, its sheet open again): the line goes back to the tap before it as that one stands now, or says `text` («No se hizo») in place, so the deck never moves under the card that returns; the card, its sheet or a toast says why. */
function giveBack(line, view, text = __('It was not done: {0}', [view.title])) {
  const mine = lines.get(line)
  if (!mine) return
  lines.set(
    line,
    lineNow(mine.prior)
      ? { ...mine, given: true }
      : {
          id: line,
          view,
          text,
          undo: null,
          retry: null,
          prior: 0,
        },
  )
  if (ownsLine(line)) last.value = lineNow(line)
}

function act(action, option = null) {
  const view = top.value
  if (!view || saving.has(view.id)) return
  const chosen =
    option ||
    (action === 'yes'
      ? view.options.find((o) => o.key === choice[view.id]) || view.primary
      : null)
  const intent = intentOf(action, view, chosen)
  if (!intent) return
  if (intent.next) return bringUp(pending.value[1]?.id || view.id)
  if (intent.call === 'undo') return undoLast()
  if (intent.open) return goTo(intent.open)
  if (intent.sheet)
    return Object.assign(sheet, {
      mode: intent.sheet,
      view,
      option: view.options.find((o) => o.key === intent.option) || chosen,
      error: '',
      draft: null,
    })
  return decide(view, intent.option)
}

function askedText(view, option) {
  if (option?.effect === 'send') return __('Sending: {0}', [view.title])
  if (option?.negative) return __('You said no: {0}', [view.title])
  return __('Approving: {0}', [view.title])
}

// No answer, or one that says nothing ran yet (the line dropped, a proxy page,
// a busy server, a twin of the same request still saving): sent again with
// the same request id.
const RESEND_MS = [500, 1500]
const BUSY = [429, 502, 503, 504]
const twin = (error) => /sigue guard/i.test(errorText(error))
function resendable(error) {
  return !error?.exc_type || BUSY.includes(Number(error.status)) || twin(error)
}
// it may have been done: a lost answer or a server fault is never a refusal
function inDoubt(error) {
  return resendable(error) || Number(error?.status || 0) >= 500
}
async function resend(method, args) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await mesaApi(method, args)
    } catch (error) {
      if (!resendable(error) || attempt >= RESEND_MS.length) throw error
      await new Promise((resolve) => setTimeout(resolve, RESEND_MS[attempt]))
    }
  }
}

/** One write of a card, queued: `answered` takes the door's answer; a refusal comes back on the card (and its sheet); a decision with no answer is read again; still unknown, the line keeps «Reintentar», the same request again. */
function queue(
  view,
  method,
  args,
  { text = '', answered = null, reopen = null },
) {
  saving.add(view.id)
  const line = text ? say(view, text) : 0
  return writes.run(async () => {
    let result
    try {
      result = await resend(method, args)
    } catch (error) {
      if (!inDoubt(error)) {
        delete unanswered[view.id]
        refused(view, error, line, reopen)
      } else if (
        method !== 'decidir' ||
        twin(error) ||
        !(await readAgain(view, args, { answered, line, reopen }))
      )
        doubt(view, line, () =>
          queue(view, method, args, { text, answered, reopen }),
        )
      return null
    } finally {
      saving.delete(view.id)
    }
    // only the request's own failure is a doubt: the page's handler runs once
    delete unanswered[view.id]
    answered?.(result, line)
    return result
  })
}

// «No sabemos si se hizo» takes the line; «Reintentar» steps it aside for the same request
function doubt(view, line, again) {
  const id = line || ++lineSeq
  const mine = {
    id,
    view,
    text: __('We do not know if it was done: {0}', [view.title]),
    undo: null,
    retry: () => {
      lines.set(id, { ...mine, given: true })
      return again()
    },
    prior: lines.get(line)?.prior || 0,
  }
  show(mine)
}

async function todayRead() {
  try {
    return (await mesaApi('hoy')) || null
  } catch {
    return null
  }
}

/** A decision whose answer never came, read again: its receipt today says it was done; its card still waiting as shown says it was not (back on top); false while either read is unanswered. A twin still saving never gets here: only the same request knows. */
async function readAgain(view, args, { answered, line, reopen }) {
  const [hoy, una] = await Promise.all([
    todayRead(),
    mesaApi('una', { card: view.id }).then(
      (got) => ({ row: got?.row || null }),
      (error) => ({ error }),
    ),
  ])
  if (!hoy) return false
  const receipt = (hoy.recibos || []).find((r) => r.card === view.id)
  if (receipt) answered?.(receipt, line)
  // «Hecho hoy» as the door counts it
  today.value = hoy
  if (receipt) return true
  if (una.error) {
    const why = refusalOf(una.error)
    // no longer waiting: decided, here or elsewhere
    if (why.state === 'decidida') {
      giveBack(line, view, why.message)
      return true
    }
    if (why.state !== 'cambio' || !why.row) return false
    changed(view, why.row, line)
    return true
  }
  if (!una.row) return false
  if ((una.row.card?.snapshot_hash || '') !== (args.huella || ''))
    changed(view, una.row, line)
  else {
    unanswered[view.id] = args
    notDone(view, line, reopen)
  }
  return true
}

// the sheet as it is now, to bring back if its write is refused
function sheetAgain(draft) {
  return {
    mode: sheet.mode,
    view: sheet.view,
    option: sheet.option,
    target: '',
    draft: draft || null,
  }
}

// A decision the read found not done keeps its request id: tapped again the
// same way, a first send still on its way is answered once, never twice.
const unanswered = {}
const sameAsked = (a, b) =>
  JSON.stringify({ ...a, request_id: '' }) ===
  JSON.stringify({ ...b, request_id: '' })

function decide(view, option, extra = {}, reopen = null) {
  const chosen = view.options.find((o) => o.key === option) || null
  const asked = decidirArgs(view, option, extra)
  const before = unanswered[view.id]
  const args = before && sameAsked(before, asked) ? before : asked
  if (reopen) closeSheet()
  // the card leaves at once; a refusal brings it back on top with why
  done.add(view.id)
  return queue(view, 'decidir', args, {
    text: askedText(view, chosen),
    reopen,
    answered: (result, line) => finish(view, result, chosen, line),
  })
}

// «En espera» with no hour is held for the other signature (segunda.retener), not the grace window
function receiptState(result, chosen) {
  const state = stateOf(result, chosen)
  return state === 'espera' && !result?.ejecutar_en ? 'firma' : state
}

function finish(view, result, chosen, line) {
  const state = receiptState(result, chosen)
  states[view.id] = {
    state,
    receipt: { text: result?.recibo || '', undo: Boolean(undoOf(result)) },
  }
  done.add(view.id)
  back.value = back.value.filter((id) => id !== view.id)
  if (state !== 'bloqueada')
    today.value = { ...today.value, hechas: today.value.hechas + 1 }
  const now = {
    id: line,
    view,
    text:
      state === 'espera'
        ? __('It goes out in a moment: {0}', [result?.recibo || view.title])
        : state === 'firma'
          ? __('Waiting for the second signature: {0}', [view.title])
          : state === 'bloqueada'
            ? __('It was not done: {0}', [result?.recibo || view.title])
            : result?.recibo || view.title,
    undo: undoOf(result),
    retry: null,
    sent: chosen?.effect === 'send',
    prior: lines.get(line)?.prior || 0,
  }
  // a failure takes the line; any other answer only while the line is still this tap's
  if (state === 'bloqueada') show(now)
  else keep(line, now)
}

// the card as it is now, back on top with what changed
function changed(view, row, line) {
  done.delete(view.id)
  const now = cardView(row, tr)
  replaceRow(view.id, row)
  states[now.id] = { state: 'cambio', diff: cardDiff(view, now, tr) }
  bringUp(now.id)
  giveBack(line, view)
}

// the door never did it: the card back on top, a sheet's as it was chosen
function notDone(view, line, reopen) {
  const why = __('It was not done: {0}', [view.title])
  done.delete(view.id)
  states[view.id] = { state: 'nueva' }
  bringUp(view.id)
  if (reopen && !sheet.mode) {
    Object.assign(sheet, { ...reopen, error: why })
    giveBack(line, view)
  } else
    show({
      id: line || ++lineSeq,
      view,
      text: why,
      undo: null,
      retry: null,
      prior: lines.get(line)?.prior || 0,
    })
}

function refused(view, error, line = 0, reopen = null) {
  const why = refusalOf(error)
  if (why.state === 'cambio' && why.row) changed(view, why.row, line)
  else if (why.state === 'decidida') {
    states[view.id] = { state: 'decidida' }
    show({
      id: line || ++lineSeq,
      view,
      text: why.message,
      undo: null,
      retry: null,
      prior: lines.get(line)?.prior || 0,
    })
  } else {
    done.delete(view.id)
    states[view.id] = { state: 'nueva' }
    bringUp(view.id)
    giveBack(line, view)
    // a sheet's write comes back as it was chosen, with why (a toast while another sheet is open)
    if (reopen && !sheet.mode)
      Object.assign(sheet, { ...reopen, error: why.message })
    else toast.error(why.message || __('It was not applied. Try again.'))
  }
}

function replaceRow(oldId, row) {
  const rows = data.value.rows
  const at = rows.findIndex((r) => r.id === oldId)
  data.value = {
    ...data.value,
    rows:
      at >= 0
        ? [...rows.slice(0, at), row, ...rows.slice(at + 1)]
        : [row, ...rows],
  }
}

function applyChanged() {
  const view = top.value
  if (!view) return
  delete states[view.id]
  act('yes')
}

// a card back on the deck after an undo: from memory, or that one card read
// again (mesa.una); the whole deck only when that read brings nothing
async function bringBack(id) {
  if (!id) return
  done.delete(id)
  delete states[id]
  let card = id
  if (!data.value.rows.some((r) => r.id === id)) {
    try {
      const found = await mesaApi('una', { card: id })
      if (!found?.row) return load()
      replaceRow(id, found.row)
      card = found.row.id
    } catch {
      return load()
    }
  }
  bringUp(card)
}

// «Deshacer» on a receipt of the empty deck: the row says so at the tap
const undoing = reactive(new Set())
async function undo(receipt) {
  const call = undoOf(receipt)
  if (!call || undoing.has(receipt.accion)) return
  undoing.add(receipt.accion)
  try {
    await mesaApi(call.method, call.args)
    toast.success(__('Undone'))
    today.value = {
      ...today.value,
      recibos: today.value.recibos.filter((r) => r.accion !== receipt.accion),
    }
    await bringBack(receipt.card)
    // «Hecho hoy» as the door counts it
    mesaApi('hoy').then(
      (hoy) => hoy && (today.value = hoy),
      () => {},
    )
  } catch (e) {
    // a cancel that came too late: the row shows its receipt as it is now
    if (!inDoubt(e)) {
      const hoy = await todayRead()
      if (hoy) today.value = hoy
    }
    toast.error(errorText(e, __('It could not be undone. Try again.')))
  } finally {
    undoing.delete(receipt.accion)
  }
}

// The line's «Deshacer» runs at once, beside the queue: its decision has
// answered already, and a waiting send's grace window must not pass behind
// later decisions.
async function undoLast() {
  const current = last.value
  if (!current?.undo || batchBusy.value) return
  if (current.undo.run) {
    batchBusy.value = true
    try {
      await current.undo.run()
      keep(current.id, null)
      toast.success(__('Undone'))
      return load()
    } catch (e) {
      toast.error(errorText(e))
    } finally {
      batchBusy.value = false
    }
    return
  }
  const { view, undo: call } = current
  const line = say(view, __('Undoing: {0}', [view.title]))
  try {
    await mesaApi(call.method, call.args)
    await bringBack(view.id)
    today.value = {
      ...today.value,
      hechas: Math.max(0, today.value.hechas - 1),
    }
    // that «Deshacer» is spent: nothing gives the line back to it
    lines.delete(current.id)
    keep(line, null)
  } catch (e) {
    const lost = inDoubt(e)
    // the door's receipt says how a cancel that came too late ended
    const hoy = !lost && call.method === 'cancelar' ? await todayRead() : null
    if (hoy) today.value = hoy
    const why = errorText(e, __('It could not be undone. Try again.'))
    const receipt = hoy?.recibos?.find((r) => r.accion === call.args.accion)
    const mine = ownsLine(line)
    // no answer: a waiting send may still be in its window, so «Deshacer» stays
    keep(
      line,
      lost
        ? { ...current, id: line }
        : {
            id: line,
            view,
            text: receipt ? lateText(view, receipt, current.sent) : why,
            undo: receipt ? undoOf(receipt) : null,
            retry: null,
            prior: current.prior,
          },
    )
    if (!mine) toast.error(__('It could not be undone: {0}', [view.title]))
    else if (lost) toast.error(why)
  }
}

// «Ya salió» only when the receipt says it went
function lateText(view, receipt, sent) {
  const said = receipt.recibo || view.title
  return sent && stateOf(receipt) === 'hecha'
    ? __('It already went out: {0}', [said])
    : said
}

function closeSheet() {
  Object.assign(sheet, {
    mode: '',
    view: null,
    option: null,
    error: '',
    target: '',
    draft: null,
  })
}

// the batch sheets' calls: the sheet waits for their answer
async function call(method, args) {
  batchBusy.value = true
  sheet.error = ''
  try {
    const result = await mesaApi(method, args)
    closeSheet()
    return result
  } catch (e) {
    const why = refusalOf(e)
    sheet.error = why.message
    return null
  } finally {
    batchBusy.value = false
  }
}

// «Después», «Pasar a», «Editar» and the note close at the tap; the card takes its state
function postpone({ hasta, modo }, draft) {
  if (sheet.target)
    return setChosen(
      modo === 'hacer'
        ? { programar: hasta, despues: '', pasar: null }
        : { despues: hasta, programar: '', pasar: null },
    )
  const view = sheet.view
  const reopen = sheetAgain(draft)
  closeSheet()
  done.add(view.id)
  states[view.id] = { state: 'pospuesta' }
  return queue(
    view,
    'posponer',
    {
      card: view.id,
      hasta,
      modo,
      opcion: view.primary?.key || '',
      request_id: requestId(),
    },
    { text: __('Back later: {0}', [view.title]), reopen },
  )
}

function passTo(args, draft) {
  if (sheet.target)
    return setChosen({
      pasar: {
        usuario: args.usuario,
        modo: args.modo,
        fecha: args.fecha,
        label: args.nombre,
      },
      nota: args.nota,
      despues: '',
      programar: '',
    })
  const view = sheet.view
  const reopen = sheetAgain(draft)
  closeSheet()
  done.add(view.id)
  states[view.id] = { state: 'pasada' }
  return queue(
    view,
    'pasar_a',
    {
      card: view.id,
      request_id: requestId(),
      usuario: args.usuario,
      modo: args.modo,
      fecha: args.fecha,
      nota: args.nota,
    },
    {
      text: args.nombre
        ? __('Passed to {0}: {1}', [args.nombre, view.title])
        : __('Passed on: {0}', [view.title]),
      reopen,
    },
  )
}

function saveEdit(cambios, draft) {
  const view = sheet.view
  const reopen = sheetAgain(draft)
  if (view.source !== 'asistente') {
    const option = view.primary?.key
    if (option) decide(view, option, { cambios }, reopen)
    return
  }
  // an assistant card is prepared again under a new id: it stays on top,
  // «Editada», and waits for that id before it can be decided
  closeSheet()
  states[view.id] = { state: 'editada' }
  return queue(
    view,
    'editar',
    { card: view.id, cambios, request_id: requestId() },
    {
      reopen,
      answered: (result) => {
        delete states[view.id]
        // the edited card is read again with the rest
        if (!result?.row) return load()
        replaceRow(view.id, result.row)
        states[result.card] = { state: 'editada' }
        bringUp(result.card)
      },
    },
  )
}

function withNote({ nota, option }, draft) {
  if (sheet.target === 'lote' && sheet.mode === 'reason') {
    const got = noToAll(pickViews.value, selected.value, tiles, nota)
    Object.assign(tiles, got.tiles)
    if (got.left)
      toast.info(__('{0} have no «No»; they keep their option', [got.left]))
    return closeSheet()
  }
  if (sheet.target) return setChosen({ nota })
  const view = sheet.view
  const key = option?.key || choice[view.id] || view.primary?.key
  if (key) decide(view, key, { nota }, sheetAgain(draft))
}

function askMuelle(text) {
  closeSheet()
  loadAssistant().then((m) => m.openAssistant({ text }))
}

function runGuard(action) {
  if (action?.method === 'activar' || action?.code === 'no_desk')
    return mesaApi('activar').then(load, (e) => toast.error(errorText(e)))
  if (action?.url) goTo(action.url)
}

function goTo(url) {
  if (url.startsWith('/crm/')) router.push(url.slice(4))
  else window.location.assign(url)
}

const antes = ref([])
watch(
  () => [wide.value, top.value?.id],
  async ([isWide, id]) => {
    antes.value = []
    if (!isWide || !id) return
    try {
      const found = await mesaApi('antes', { card: id })
      if (top.value?.id === id) antes.value = found?.rows || []
    } catch {
      antes.value = []
    }
  },
)

const pick = ref(false)
const selected = ref(new Set())
const tiles = reactive({})
const anchor = ref('')
const batchName = ref('')
const batchSeen = ref('')
const deckBox = ref(null)
const grid = ref(null)
const tileSheet = reactive({ view: null })
const lote = reactive({
  mounted: false,
  open: false,
  plan: null,
  result: null,
  progress: null,
  busy: false,
  error: '',
  rid: '',
  lines: [],
  suggested: false,
  results: {},
})
// the cards on screen while choosing; a decided one keeps its tile with how it went
const pickViews = computed(() =>
  cards.value.filter((c) => !done.has(c.id) || lote.results[c.id]),
)
const suggested = computed(() =>
  state.view === 'mazo' ? suggestedCount(data.value.sugeridas, state) : 0,
)
const sharedOptions = computed(() =>
  commonOptions(pickViews.value, selected.value),
)
const hasRecords = computed(() =>
  pickViews.value.some((v) => selected.value.has(v.id) && passable(v)),
)

function enterPick(first = '', presets = null) {
  const from = deckBox.value?.getBoundingClientRect?.() || null
  for (const view of cards.value)
    tiles[view.id] = tileFor(view, presets?.[view.id] || null)
  const ids = presets ? Object.keys(presets) : first ? [first] : []
  selected.value = new Set(ids.filter((id) => tiles[id]))
  anchor.value = first || ids[0] || ''
  lote.results = {}
  lote.result = null
  pick.value = true
  nextTick(() => fan(from))
}
function leavePick() {
  const decided = Object.keys(lote.results).length > 0
  pick.value = false
  selected.value = new Set()
  lote.results = {}
  lote.result = null
  batchName.value = ''
  if (route.query.lote) {
    const rest = { ...route.query }
    delete rest.lote
    router.replace({ query: rest })
  }
  if (decided) load()
}

// the deck fans out from where the card was (transform only)
function fan(from) {
  if (!from || !grid.value) return
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
  const cx = from.left + from.width / 2
  const cy = from.top + Math.min(from.height, 320) / 2
  for (const el of grid.value.querySelectorAll('[data-lote-tile]')) {
    const r = el.getBoundingClientRect()
    const dx = cx - (r.left + r.width / 2)
    const dy = cy - (r.top + r.height / 2)
    el.animate?.(
      [
        { transform: `translate(${dx}px, ${dy}px) scale(0.92)` },
        { transform: 'none' },
      ],
      { duration: 280, easing: 'cubic-bezier(0.2, 0, 0, 1)' },
    )
  }
}

// a long press on the card fans the deck out (touch; a desk has the button)
let pressTimer = 0
let pressAt = null
function pressStart(event) {
  if (pick.value) return
  if (event.pointerType !== 'touch' && event.pointerType !== 'pen') return
  pressAt = { x: event.clientX, y: event.clientY }
  clearTimeout(pressTimer)
  pressTimer = setTimeout(() => {
    pressAt = null
    navigator.vibrate?.(10)
    swipe.reset()
    enterPick(top.value?.id || '')
  }, 450)
}
function pressMove(event) {
  if (!pressAt) return
  if (Math.hypot(event.clientX - pressAt.x, event.clientY - pressAt.y) > 10)
    pressEnd()
}
function pressEnd() {
  clearTimeout(pressTimer)
  pressAt = null
}

function choose(id, shift = false) {
  if (lote.results[id]) return
  const ids = pickViews.value.map((v) => v.id)
  selected.value = toggle(
    selected.value,
    rangeOf(ids, anchor.value, id, shift),
    id,
  )
  anchor.value = id
}
function setTile(id, patch) {
  const view = pickViews.value.find((v) => v.id === id)
  tiles[id] = { ...(tiles[id] || tileFor(view)), ...patch }
  if (!selected.value.has(id)) selected.value = new Set([...selected.value, id])
}
// a field on the card the sheet is for ('tile'), or on every chosen card ('lote')
function setChosen(patch) {
  if (sheet.target === 'tile' && sheet.view) setTile(sheet.view.id, patch)
  else
    Object.assign(tiles, setAll(pickViews.value, selected.value, tiles, patch))
  closeSheet()
}
function openTile(id) {
  tileSheet.view = pickViews.value.find((v) => v.id === id) || null
}
function saveTile({ opcion, nota }) {
  const view = tileSheet.view
  if (view) setTile(view.id, { opcion, nota })
  tileSheet.view = null
}
function dropTile() {
  const view = tileSheet.view
  if (view) {
    const next = new Set(selected.value)
    next.delete(view.id)
    selected.value = next
  }
  tileSheet.view = null
}
function tileTo(mode) {
  const view = tileSheet.view
  tileSheet.view = null
  if (view)
    Object.assign(sheet, {
      mode,
      view,
      option: null,
      error: '',
      target: 'tile',
    })
}

// the bar's sheets speak for every chosen card
function chosenView() {
  const n = selected.value.size
  return {
    title: n === 1 ? __('1 card') : __('{0} cards', [n]),
    primary: { key: 'lote', label: __('Save') },
    act: true,
    options: [],
    editable: [],
  }
}
function bulkAction(key) {
  const mode = {
    pasar: 'pass',
    despues: 'later',
    nota: 'note',
    tarea: 'task',
    reasignar: 'reassign',
    no: 'reason',
  }[key]
  if (!mode) return
  Object.assign(sheet, {
    mode,
    view: chosenView(),
    option: key === 'no' ? { key: 'no', label: __('No to all') } : null,
    error: '',
    target: 'lote',
  })
}

async function makeTask(args) {
  const cards = [...selected.value]
  const result = await call('tarea_lote', {
    cards,
    usuario: args.usuario,
    modo: args.modo,
    fecha: args.fecha,
    nota: args.nota,
    request_id: requestId(),
  })
  if (!result) return
  say(null, __('Task for {0}', [args.nombre || '']), {
    undo: result.deshacer_todo
      ? { run: () => mesaApi('deshacer_lote', { lote: result.lote }) }
      : null,
  })
}

// «Reasignar»: the records behind the chosen cards, assigned through the lists' bulk edit
async function reassign({ usuario, nombre }) {
  const byType = {}
  for (const view of pickViews.value) {
    const row = view.row
    if (!selected.value.has(view.id) || !passable(view) || !row?.doctype)
      continue
    ;(byType[row.doctype] ||= []).push(row.name)
  }
  batchBusy.value = true
  const tokens = []
  let doneCount = 0
  const refused = []
  try {
    for (const [doctype, nombres] of Object.entries(byType)) {
      try {
        const got = await masivoApi('aplicar', {
          doctype,
          nombres,
          accion: 'asignar',
          datos: { usuarios: [usuario] },
          request_id: requestId(),
        })
        doneCount += got?.hechos || 0
        if (got?.deshacer) tokens.push(got.deshacer)
        refused.push(...(got?.rechazados || []).map((r) => r.motivo))
      } catch (e) {
        refused.push(errorText(e))
      }
    }
    closeSheet()
    say(
      null,
      refused.length
        ? __('Assigned to {0}: {1}. {2}', [nombre, doneCount, refused[0]])
        : __('Assigned to {0}: {1}', [nombre, doneCount]),
      {
        undo: tokens.length
          ? {
              run: () =>
                Promise.all(
                  tokens.map((token) => masivoApi('deshacer', { token })),
                ),
            }
          : null,
      },
    )
  } finally {
    batchBusy.value = false
  }
}

function openLote() {
  Object.assign(lote, {
    mounted: true,
    error: '',
    result: null,
    progress: null,
    rid: requestId(),
  })
}
async function review() {
  if (lote.busy) return
  const lines = linesOf(pickViews.value, tiles, selected.value)
  if (!lines.length) return
  openLote()
  lote.suggested = false
  lote.lines = lines
  lote.busy = true
  try {
    lote.plan = await mesaApi('preview', { lineas: lines })
    lote.open = true
  } catch (e) {
    toast.error(errorText(e))
  } finally {
    lote.busy = false
  }
}
async function openSuggested() {
  if (lote.busy) return
  openLote()
  lote.suggested = true
  lote.busy = true
  try {
    const plan = await mesaApi('sugeridas', {
      kind: state.kind,
      area: state.area,
    })
    lote.plan = plan
    lote.lines = (plan?.lineas || []).map((l) => ({
      card: l.card,
      opcion: l.opcion,
      huella: l.huella || '',
    }))
    lote.open = true
  } catch (e) {
    toast.error(errorText(e))
  } finally {
    lote.busy = false
  }
}
async function applyLote() {
  if (lote.busy) return
  lote.busy = true
  lote.error = ''
  try {
    let result = await mesaApi('aplicar_lote', {
      lineas: lote.lines,
      request_id: lote.rid,
      de_lote: batchName.value,
    })
    if (result?.en_fondo) {
      lote.progress = result
      result = await follow(result.lote)
    }
    finishLote(result)
  } catch (e) {
    lote.progress = null
    lote.error = errorText(e)
  } finally {
    lote.busy = false
  }
}
async function follow(name) {
  for (;;) {
    await new Promise((resolve) => setTimeout(resolve, 1500))
    const now = await mesaApi('estado_lote', { lote: name })
    if (now?.fin) return now
    lote.progress = now
  }
}
function finishLote(result) {
  lote.progress = null
  lote.result = result
  const byCard = {}
  let decided = 0
  for (const line of result?.lineas || []) {
    byCard[line.card] = line
    if (line.estado && !['fuera', 'Fallida'].includes(line.estado)) {
      done.add(line.card)
      decided += 1
    }
  }
  lote.results = byCard
  if (!pick.value && Object.keys(byCard).length) pick.value = true
  selected.value = new Set()
  today.value = { ...today.value, hechas: today.value.hechas + decided }
}
function closeLote() {
  lote.open = false
  if (lote.result) leavePick()
}
async function undoLote() {
  lote.busy = true
  try {
    await mesaApi('deshacer_lote', { lote: lote.result.lote })
    toast.success(__('Undone'))
    lote.open = false
    for (const card of Object.keys(lote.results)) done.delete(card)
    lote.results = {}
    lote.result = null
    leavePick()
    load()
  } catch (e) {
    lote.error = errorText(e)
  } finally {
    lote.busy = false
  }
}
function fixLine(line) {
  const fix = line.arreglo || {}
  if (fix.kind === 'route' && fix.target) return goTo(fix.target)
  lote.open = false
  if (fix.kind === 'pedir') {
    leavePick()
    return askMuelle(__('Ask the owner to approve: {0}', [line.titulo]))
  }
  if (fix.kind === 'nota' || fix.kind === 'opcion') {
    lote.result = null
    return openTile(line.card)
  }
  if (fix.kind === 'card') {
    leavePick()
    bringUp(fix.target || line.card)
  }
}

// a batch the bot left on the deck (doco pendientes/lote.armar): its cards chosen
async function openBatch(name) {
  batchName.value = name
  try {
    const found = await mesaApi('lista', { lote: name, page_length: 100 })
    const { ids, presets } = fromBatch(found?.rows || [])
    if (ids.length) enterPick(ids[0], presets)
  } catch (e) {
    toast.error(errorText(e))
  }
}

function onKey(event) {
  if (
    state.view !== 'mazo' ||
    sheet.mode ||
    pick.value ||
    event.defaultPrevented
  )
    return
  const target = event.target
  if (
    target?.closest?.(
      'input, textarea, select, [contenteditable="true"], [role="dialog"], [role="radiogroup"]',
    )
  )
    return
  const action = keyAction(event)
  if (!action) return
  // Space on a focused button presses that button
  if (action === 'next' && target?.closest?.('button, a')) return
  event.preventDefault()
  if (action === 'yes' || action === 'no') {
    const dir = action === 'yes' ? 'right' : 'left'
    if (allowedOf(top.value, { busy: topBusy.value })[dir] === 'fly')
      return swipe.fly(dir)
  }
  act(action)
}

onMounted(() => {
  measure()
  window.addEventListener('resize', measure, { passive: true })
  window.addEventListener('keydown', onKey)
  load()
})
onBeforeUnmount(() => {
  clearTimeout(pressTimer)
  window.removeEventListener('resize', measure)
  window.removeEventListener('keydown', onKey)
})
</script>
