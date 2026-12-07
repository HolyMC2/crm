<template>
  <!-- «Por decidir»: every choice that waits for the person, from doco's
       door (pendientes/mesa). Mazo: one big card at a time, swiped (right
       does it, left says no, up edits, down puts it off) or decided with its
       buttons and keys; on a desk the list, the card and its record side by
       side. Lista: the same rows as Pendientes «Por decidir». Chips narrow by
       area and kind; the view and the order stay per device. -->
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
        <span class="ml-auto flex items-center gap-1">
          <span
            v-if="state.view === 'mazo' && cards.length"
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
        <span class="min-w-0 flex-1 truncate">{{ last.text }}</span>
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
              receipt.recibo || receipt.resumen
            }}</span>
            <button
              v-if="undoOf(receipt)"
              type="button"
              class="press min-h-11 rounded-full px-3 font-medium text-ink-gray-9"
              @click="undo(receipt)"
            >
              {{ __('Undo') }}
            </button>
          </li>
        </ul>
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
          class="relative mx-auto w-full max-w-[560px] flex-none self-start"
          data-decidir-mazo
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
            :swipe="busy ? null : swipe"
            :ways="ways"
            :passable="passable(top)"
            :busy="busy"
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
          <section v-if="antes.length" data-decidir-antes>
            <h2 class="mb-1 text-sm font-semibold text-ink-gray-8">
              {{ __('Before') }}
            </h2>
            <ul class="space-y-1 text-sm text-ink-gray-8">
              <li v-for="row in antes" :key="row.name" class="flex gap-2">
                <span class="min-w-0 flex-1 truncate">{{ row.resumen }}</span>
                <span class="flex-none text-ink-gray-6">{{
                  row.decidido_por
                }}</span>
              </li>
            </ul>
          </section>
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
    <DecisionSheet
      :mode="sheet.mode"
      :view="sheet.view"
      :option="sheet.option"
      :busy="busy"
      :error="sheet.error"
      @close="closeSheet"
      @later="postpone"
      @pass="passTo"
      @edit="saveEdit"
      @note="withNote"
      @ask="askMuelle"
    />
  </div>
</template>
<script setup>
import {
  computed,
  defineAsyncComponent,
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
import { isMobile as isPhone } from '@/composables/breakpoint'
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

const RecordActivity = defineAsyncComponent(
  () => import('@/components/documentos/RecordActivity.vue'),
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
function measure() {
  wide.value = typeof window !== 'undefined' && window.innerWidth >= 1024
}

// ── the door's cards ──────────────────────────────────────────────────────
const data = ref({ rows: [], kinds: [] })
const loaded = ref(false)
const problem = ref('')
const today = ref({ hechas: 0, regla: 0, recibos: [] })
const done = reactive(new Set())
// cards that came back (a refusal, an undo): first in the deck
const back = ref([])
const states = reactive({})
const choice = reactive({})

async function load() {
  problem.value = ''
  try {
    const [lista, hoy] = await Promise.all([
      mesaApi('lista', { page_length: 100 }),
      mesaApi('hoy').catch(() => null),
    ])
    data.value = lista || { rows: [], kinds: [] }
    if (hoy) today.value = hoy
  } catch (e) {
    problem.value = errorText(e)
  } finally {
    loaded.value = true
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

// ── the gesture ───────────────────────────────────────────────────────────
const busy = ref(false)
const swipe = useSwipeDeck({
  allowed: () =>
    states[top.value?.id]?.state === 'cambio'
      ? {}
      : allowedOf(top.value, { busy: busy.value }),
  onCommit: (dir) =>
    act({ right: 'yes', left: 'no', up: 'edit', down: 'later' }[dir]),
})
watch(
  () => top.value?.id,
  () => swipe.reset(),
)

// ── deciding ──────────────────────────────────────────────────────────────
const sheet = reactive({ mode: '', view: null, option: null, error: '' })
const last = ref(null)

function act(action, option = null) {
  const view = top.value
  if (!view || busy.value) return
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
    })
  return decide(view, intent.option)
}

async function decide(view, option, extra = {}) {
  busy.value = true
  // the card leaves at once; a refusal brings it back on top with why
  done.add(view.id)
  try {
    const result = await mesaApi('decidir', decidirArgs(view, option, extra))
    const chosen = view.options.find((o) => o.key === option)
    finish(view, result, chosen)
    closeSheet()
    return true
  } catch (e) {
    refused(view, e)
    return false
  } finally {
    busy.value = false
  }
}

function finish(view, result, chosen) {
  const state = stateOf(result, chosen)
  states[view.id] = {
    state,
    receipt: { text: result?.recibo || '', undo: Boolean(undoOf(result)) },
  }
  done.add(view.id)
  back.value = back.value.filter((id) => id !== view.id)
  if (state !== 'bloqueada')
    today.value = { ...today.value, hechas: today.value.hechas + 1 }
  last.value = {
    text:
      state === 'espera'
        ? __('It goes out in a moment: {0}', [result?.recibo || view.title])
        : state === 'bloqueada'
          ? __('It was not done: {0}', [result?.recibo || view.title])
          : result?.recibo || view.title,
    undo: undoOf(result),
    view,
  }
}

function refused(view, error) {
  const why = refusalOf(error)
  if (why.state === 'cambio' && why.row) {
    done.delete(view.id)
    const now = cardView(why.row, tr)
    replaceRow(view.id, why.row)
    states[now.id] = { state: 'cambio', diff: cardDiff(view, now, tr) }
    bringUp(now.id)
  } else if (why.state === 'decidida') {
    states[view.id] = { state: 'decidida' }
    last.value = { text: why.message, undo: null, view }
  } else {
    done.delete(view.id)
    states[view.id] = { state: 'nueva' }
    bringUp(view.id)
    if (sheet.mode) sheet.error = why.message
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

async function undo(target) {
  const call = undoOf(target)
  if (!call) return
  try {
    await mesaApi(call.method, call.args)
    toast.success(__('Undone'))
    await load()
  } catch (e) {
    toast.error(errorText(e))
  }
}
async function undoLast() {
  const current = last.value
  if (!current?.undo) return
  busy.value = true
  try {
    await mesaApi(current.undo.method, current.undo.args)
    done.delete(current.view.id)
    delete states[current.view.id]
    bringUp(current.view.id)
    today.value = {
      ...today.value,
      hechas: Math.max(0, today.value.hechas - 1),
    }
    last.value = null
    load()
  } catch (e) {
    toast.error(errorText(e))
  } finally {
    busy.value = false
  }
}

function closeSheet() {
  Object.assign(sheet, { mode: '', view: null, option: null, error: '' })
}

async function call(view, method, args) {
  busy.value = true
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
    busy.value = false
  }
}

async function postpone({ hasta, modo }) {
  const view = sheet.view
  const option = view.primary?.key || ''
  const result = await call(view, 'posponer', {
    card: view.id,
    hasta,
    modo,
    opcion: option,
    request_id: requestId(),
  })
  if (!result) return
  done.add(view.id)
  states[view.id] = { state: 'pospuesta' }
  last.value = { text: __('Back later: {0}', [view.title]), undo: null, view }
}

async function passTo(args) {
  const view = sheet.view
  const result = await call(view, 'pasar_a', {
    card: view.id,
    request_id: requestId(),
    ...args,
  })
  if (!result) return
  done.add(view.id)
  states[view.id] = { state: 'pasada' }
  last.value = { text: __('Passed on: {0}', [view.title]), undo: null, view }
}

async function saveEdit(cambios) {
  const view = sheet.view
  if (view.source !== 'asistente') {
    const option = view.primary?.key
    if (option) await decide(view, option, { cambios })
    return
  }
  const result = await call(view, 'editar', {
    card: view.id,
    cambios,
    request_id: requestId(),
  })
  // the edited card is read again with the rest
  if (!result?.row) return load()
  replaceRow(view.id, result.row)
  states[result.card] = { state: 'editada' }
  bringUp(result.card)
}

async function withNote({ nota, option }) {
  const view = sheet.view
  const key = option?.key || choice[view.id] || view.primary?.key
  if (key) await decide(view, key, { nota })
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

// ── «Antes»: the last decisions of this kind, beside the card on a desk ───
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

// ── keys: → ← ↑ ↓ Space X Z P D N ⌘↵ ─────────────────────────────────────
function onKey(event) {
  if (state.view !== 'mazo' || sheet.mode || event.defaultPrevented) return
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
    if (allowedOf(top.value)[dir] === 'fly') return swipe.fly(dir)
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
  window.removeEventListener('resize', measure)
  window.removeEventListener('keydown', onKey)
})
</script>
