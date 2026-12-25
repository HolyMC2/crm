<template>
  <!-- «Al día» (/crm/decidir): everything that waits for the person as one
       deck: decisions, pendientes, avisos, today's agenda and what Muelle did
       alone. One card fills the screen between a slim head and the dock; a
       swipe, a button or a key settles it and the next one is already there.
       What the old deck did (choose several, the suggested ones, the list, the
       order, the kinds of decision, edit, a note with the decision) is behind
       «⋯», a long press, or in the card. On a desk, the queue at the left and
       the record at the right. -->
  <div
    ref="paneRow"
    class="relative flex min-h-0 min-w-0 flex-1 overflow-hidden bg-surface-base"
    data-decidir
  >
    <template v-if="wide && deckShown">
      <AlDiaCola
        v-if="panes.queue"
        :cards="dia.cards.value"
        :current="top?.id || ''"
        :money="money"
        @pick="dia.bringUp"
      />
      <PaneFold
        v-else
        side="left"
        :open="false"
        :label="di('Waiting')"
        data-decidir-lista-fold
        @click="showQueue"
      />
    </template>
    <section
      class="relative flex min-h-0 min-w-0 flex-col"
      :class="
        deckShown
          ? wide && top && panes.panel
            ? 'w-full flex-none lg:mx-0 lg:w-[27rem]'
            : 'mx-auto w-full max-w-[30rem] flex-none max-sm:max-w-none lg:w-[27rem]'
          : 'flex-1'
      "
    >
      <!-- over the deck: a card on its way up goes behind it -->
      <div class="relative z-10 flex-none bg-surface-base">
        <header
          class="flex flex-none items-center gap-1 px-1 pt-[max(env(safe-area-inset-top),0.5rem)] sm:pl-4"
        >
          <button
            v-if="phone || !deckShown"
            type="button"
            class="press grid size-11 flex-none place-items-center rounded-full text-ink-gray-8"
            :aria-label="di('Back')"
            :title="di('Back')"
            data-al-dia-atras
            @click="goBack"
          >
            <span class="lucide-arrow-left size-6" aria-hidden="true" />
          </button>
          <h1
            class="title-face min-w-0 flex-1 truncate text-[min(1.75rem,9vw)] font-semibold leading-tight text-ink-gray-9"
          >
            Al día
          </h1>
          <span
            class="num flex-none text-[min(0.875rem,5vw)] text-[var(--muelle-on-surface-variant)]"
            data-al-dia-quedan
            >{{ leftText }}</span
          >
          <button
            type="button"
            class="press grid size-11 flex-none place-items-center rounded-full text-ink-gray-8"
            :aria-label="di('More')"
            :title="di('More')"
            aria-haspopup="dialog"
            aria-keyshortcuts="."
            data-al-dia-mas-abrir
            @click="openMore"
          >
            <span class="lucide-ellipsis size-6" aria-hidden="true" />
          </button>
        </header>
        <div
          class="mx-4 mt-1 h-1 flex-none overflow-hidden rounded-full bg-surface-gray-2"
          role="progressbar"
          :aria-label="di('How far you are')"
          :aria-valuenow="Math.round(dia.progress.value * 100)"
          aria-valuemin="0"
          aria-valuemax="100"
        >
          <span
            class="block size-full origin-left rounded-full bg-[var(--muelle-accent)] transition-transform duration-300 ease-out motion-reduce:transition-none"
            :style="{ transform: `scaleX(${dia.progress.value})` }"
          />
        </div>

        <!-- the chips; «Deshacer» takes their place for a few seconds, never the card's -->
        <div class="relative flex min-h-[3.75rem] flex-none items-center">
          <div
            class="flex w-full min-w-0 items-center"
            :class="line ? 'invisible' : ''"
            :inert="line ? true : undefined"
          >
            <button
              v-if="narrowed"
              type="button"
              :class="chipClass(true)"
              class="ml-4 !mr-0 max-w-[60%]"
              :aria-label="di('Remove filter {0}', [narrowed])"
              data-al-dia-filtro
              @click="setState({ record: null, area: '', kind: '' })"
            >
              <span class="truncate">{{ narrowed }}</span>
              <span class="lucide-x size-3.5 flex-none" aria-hidden="true" />
            </button>
            <FilterChips
              class="min-w-0 flex-1"
              :model-value="state.tipo"
              :label="di('What to see')"
              :chips="dia.chips.value"
              :deselectable="false"
              @update:model-value="
                (tipo) => setState({ tipo: tipo || '', area: '', kind: '' })
              "
            />
          </div>
          <Transition name="al-dia-linea">
            <p
              v-if="line"
              class="ui-inverse absolute inset-x-4 top-1.5 z-10 flex min-h-12 items-center gap-2 rounded-5 pl-4 pr-1 text-[0.9375rem]"
              data-decidir-ultimo
            >
              <span class="line-clamp-2 min-w-0 flex-1 py-1 leading-tight">{{
                line.text
              }}</span>
              <button
                v-if="line.retry"
                type="button"
                class="press min-h-11 flex-none rounded-4 px-3.5 font-semibold"
                data-decidir-reintentar
                @click="line.retry()"
              >
                {{ di('Retry') }}
              </button>
              <button
                v-else-if="line.undo"
                type="button"
                class="press min-h-11 flex-none rounded-4 px-3.5 font-semibold"
                aria-keyshortcuts="Z"
                data-decidir-deshacer
                @click="line.undo()"
              >
                {{ di('Undo') }}
              </button>
            </p>
          </Transition>
        </div>
      </div>
      <p class="sr-only" role="status" data-al-dia-dice>
        {{ line?.text }}
        {{ top ? `${top.source}: ${titleOf(top)}. ${top.when}` : '' }}
      </p>

      <div
        v-if="state.view === 'lista'"
        class="flex min-h-0 flex-1 flex-col overflow-y-auto"
      >
        <Button
          class="mx-4 mb-2 min-h-11 self-start"
          :label="di('See the cards')"
          data-al-dia-tarjetas
          @click="setState({ view: 'mazo' })"
        />
        <ApprovalList
          class="min-h-0 flex-1"
          route-name="Decidir"
          :state="{ segment: 'approve', kind: state.kind, q: '' }"
          @segment="
            (segment) => router.push({ name: 'Pendientes', query: { segment } })
          "
        />
      </div>

      <div
        v-else-if="lotes.pick.value"
        ref="lotGrid"
        class="min-h-0 flex-1 overflow-y-auto px-4 pb-40 lg:px-6"
        data-decidir-elegir
      >
        <LoteGrid
          :views="lotes.pickViews.value"
          :tiles="lotes.tiles"
          :selected="lotes.selected.value"
          :results="lotes.lote.results"
          :wide="wide"
          :money="money"
          @pick="lotes.choose"
          @set="lotes.setTile"
          @more="lotes.openTile"
        />
      </div>

      <template v-else>
        <div
          ref="deckBox"
          class="mx-4 flex min-h-0 flex-1 flex-col lg:max-h-[46rem]"
        >
          <AlDiaMazo
            v-if="top"
            ref="mazo"
            :cards="dia.cards.value"
            :details="dia.details"
            :states="dia.states"
            :notes="dia.notes"
            :choice="dia.choice"
            :money="money"
            :reach-of="reach"
            :can="can"
            :words="stamps"
            :busy="Boolean(panel)"
            @decide="(way) => settle(way, {}, true)"
            @ask="(way) => settle(way)"
            @option="pickOption"
            @guard="runGuard"
            @photo="openPhoto"
            @touch="panel = ''"
            @hold="chooseSeveral"
          />
          <div
            v-else-if="!dia.ready.value"
            class="min-h-0 flex-1 animate-pulse rounded-8 bg-surface-gray-1 motion-reduce:animate-none"
            data-al-dia-cargando
          >
            <span class="sr-only">{{ di('Loading...') }}</span>
          </div>
          <AlDiaFin
            v-else
            :more="dia.waiting.value.length > 0"
            :tally="dia.tally.value"
            :today="dia.today.value"
            :undo="dia.undoReceipt"
            :refresh="dia.refreshToday"
            @all="setState({ tipo: '', area: '', kind: '', record: null })"
            @back="goBack"
          />
        </div>
        <p
          v-if="dia.failed.value.length"
          role="alert"
          class="mx-4 mt-2 flex flex-none items-center gap-2 rounded-6 bg-surface-amber-1 pl-3 pr-1 text-sm text-ink-amber-8"
          data-al-dia-falla
        >
          <span class="min-w-0 flex-1 py-1">{{
            di('We could not read: {0}', [
              dia.failed.value.map(tipoLabel).join(', '),
            ])
          }}</span>
          <button
            type="button"
            class="press min-h-11 flex-none rounded-full px-3 font-medium"
            @click="dia.load({ only: [] })"
          >
            {{ di('Retry') }}
          </button>
        </p>
        <AlDiaDock
          :class="top ? '' : 'invisible'"
          :card="top"
          :words="words"
          :panel="panel"
          :inert="top ? undefined : true"
          @act="fromDock"
        />
        <AlDiaPanel
          :way="panel"
          :card="top"
          :warm="Boolean(top)"
          @close="panel = ''"
          @pick="fromPanel"
          @more="openSheet('pass')"
        />
      </template>
    </section>
    <template v-if="wide && deckShown && top">
      <PaneFold
        v-if="panes.fold"
        side="right"
        :open="panes.panel"
        :label="panes.panel ? di('Hide record') : di('Record')"
        data-decidir-registro-fold
        @click="panelChoice = !panes.panel"
      />
      <AlDiaRegistro
        v-if="panes.panel"
        :card="top"
        :door="doorOf(top, router)"
      />
    </template>

    <AlDiaMas
      v-if="moreSeen"
      :open="more"
      :card="top"
      :card-rows="cardRows"
      :deck-rows="deckRows"
      :state="state"
      :chips="decisionChips"
      :filter="chipValue(state)"
      @close="more = false"
      @pick="fromMore"
      @state="setState"
      @filter="filterDecisions"
    />
    <LoteBar
      v-if="lotes.pick.value && !lotes.lote.result"
      :count="lotes.selected.value.size"
      :total="lotes.pickViews.value.length"
      :busy="lotes.lote.busy"
      :options="lotes.sharedOptions.value"
      :records="lotes.hasRecords.value"
      @all="
        lotes.selected.value = new Set(lotes.pickViews.value.map((v) => v.id))
      "
      @none="lotes.selected.value = new Set()"
      @option="(key) => lotes.setChosen({ opcion: key })"
      @action="lotes.bulkAction"
      @review="lotes.review"
    />
    <LoteSheet
      v-if="lotes.lote.mounted"
      :open="lotes.lote.open"
      :plan="lotes.lote.plan"
      :result="lotes.lote.result"
      :progress="lotes.lote.progress"
      :busy="lotes.lote.busy"
      :error="lotes.lote.error"
      :money="money"
      @close="lotes.closeLote"
      @apply="lotes.applyLote"
      @undo-all="lotes.undoLote"
      @fix="lotes.fixLine"
    />
    <LoteTileSheet
      v-if="lotes.tileSheet.view"
      :view="lotes.tileSheet.view"
      :tile="lotes.tiles[lotes.tileSheet.view.id]"
      :passable="passable(lotes.tileSheet.view)"
      @close="lotes.tileSheet.view = null"
      @save="lotes.saveTile"
      @drop="lotes.dropTile"
      @later="lotes.tileTo('later')"
      @pass="lotes.tileTo('pass')"
    />
    <DecisionSheet
      v-if="sheetSeen"
      :mode="sheet.mode"
      :view="sheet.view"
      :option="sheet.option"
      :busy="lotes.batchBusy.value"
      :error="sheet.error"
      :draft="sheet.draft"
      :warm="sheet.mode === 'pass'"
      @close="closeSheet"
      @later="sheetLater"
      @pass="sheetPass"
      @edit="sheetEdit"
      @note="sheetNote"
      @ask="askMuelle"
      @task="lotes.makeTask"
      @reassign="lotes.reassign"
    />
    <MediaViewer
      v-if="photo.items.length"
      :items="photo.items"
      :index="0"
      @close="photo.items = []"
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
import { useElementSize } from '@vueuse/core'
import { Button, toast } from 'frappe-ui'
import { FilterChips, chipClass } from '@/components/ui'
import PaneFold from '@/components/doco/inbox/PaneFold.vue'
import AlDiaMazo from '@/components/aldia/AlDiaMazo.vue'
import AlDiaDock from '@/components/aldia/AlDiaDock.vue'
import AlDiaPanel from '@/components/aldia/AlDiaPanel.vue'
import AlDiaFin from '@/components/aldia/AlDiaFin.vue'
import { deckSources, useAlDia } from '@/composables/useAlDia'
import { useLote } from '@/composables/useLote'
import { sheetOf, titleOf } from '@/composables/alDiaFuentes'
import { doorOf, reachOf } from '@/composables/alDiaPuertas'
import { avisosVersion, setMuted } from '@/composables/useAvisos'
import { isMobile as phone, isWide as wide } from '@/composables/breakpoint'
import { shellBoot } from '@/composables/muelleShell'
import {
  assistantOn,
  loadAssistant,
  loadAssistantStatus,
} from '@/components/assistant/assistantDoor'
import {
  defaultLater,
  muelleIdeas,
  recordQuery,
  stateFrom,
  tipoLabel,
  toQuery,
  di,
} from '@/utils/alDia'
import {
  areaLabel,
  chipRows,
  chipValue,
  fromChip,
  keyAction,
  mesaApi,
  passable,
  postApi,
  remember,
} from '@/utils/decidir'
import { API as AUTONOMIA } from '@/components/autonomia/autonomia'
import { formatMoney, kindLabel } from '@/utils/display'
import { errorText } from '@/utils/errorText'
import { DECIDIR_ROOM_W, inboxPanes } from '@/utils/inboxPanes'
import { formatNumber } from '@/utils/tenantFormat'

const AlDiaCola = defineAsyncComponent(
  () => import('@/components/aldia/AlDiaCola.vue'),
)
const AlDiaRegistro = defineAsyncComponent(
  () => import('@/components/aldia/AlDiaRegistro.vue'),
)
const AlDiaMas = defineAsyncComponent(
  () => import('@/components/aldia/AlDiaMas.vue'),
)
const ApprovalList = defineAsyncComponent(
  () => import('@/components/pendientes/ApprovalList.vue'),
)
const DecisionSheet = defineAsyncComponent(
  () => import('@/components/decidir/DecisionSheet.vue'),
)
const LoteGrid = defineAsyncComponent(
  () => import('@/components/decidir/LoteGrid.vue'),
)
const LoteBar = defineAsyncComponent(
  () => import('@/components/decidir/LoteBar.vue'),
)
const LoteSheet = defineAsyncComponent(
  () => import('@/components/decidir/LoteSheet.vue'),
)
const LoteTileSheet = defineAsyncComponent(
  () => import('@/components/decidir/LoteTileSheet.vue'),
)
const MediaViewer = defineAsyncComponent(
  () => import('@/components/ui/MediaViewer.vue'),
)

const route = useRoute()
const router = useRouter()
const state = reactive(stateFrom(route.query))
function setState(patch) {
  Object.assign(state, patch)
  remember(state)
  const { tarjeta, lote, ...rest } = route.query
  const kept = { ...(tarjeta ? { tarjeta } : {}), ...(lote ? { lote } : {}) }
  for (const key of ['ver', 'area', 'kind', 'vista', 'orden', 'registro'])
    delete rest[key]
  router.replace({ query: { ...rest, ...kept, ...toQuery(state) } })
}
watch(
  () => route.query,
  (query) => {
    if (route.name === 'Decidir') Object.assign(state, stateFrom(query))
  },
)

const sources = () => deckSources(shellBoot.value)
const paneRow = ref(null)
const { width: paneRowWidth } = useElementSize(paneRow)
const paneRoom = computed(
  () => !paneRowWidth.value || paneRowWidth.value >= DECIDIR_ROOM_W,
)
const queueFolded = ref(false)
const panelChoice = ref(null)
const mazo = ref(null)
const deckBox = ref(null)
const dia = useAlDia({
  state: () => state,
  sources,
  first: () =>
    typeof route.query.tarjeta === 'string' ? route.query.tarjeta : '',
  onBack: (id, way) => mazo.value?.bring(id, way),
})
const { top, line } = dia
const panes = computed(() =>
  inboxPanes({
    room: paneRoom.value,
    queueFolded: queueFolded.value,
    panelChoice: top.value ? panelChoice.value : false,
  }),
)
function showQueue() {
  queueFolded.value = false
  if (!paneRoom.value) panelChoice.value = false
}
const deckShown = computed(() => state.view !== 'lista' && !lotes.pick.value)
const leftText = computed(() => {
  const n = dia.cards.value.length
  if (!n || !dia.ready.value) return ''
  return n === 1 ? di('1 left') : di('{0} left', [n])
})

function money(amount, currency) {
  return currency
    ? formatMoney(amount, currency)
    : formatNumber(amount, { minimumFractionDigits: 2 })
}
async function dial(phone, who, boot) {
  if (boot?.whatsapp_calls) {
    const { dial } = await import('@/telephony/whatsappCall')
    return dial(phone, who)
  }
  const { globalStore } = await import('@/stores/global')
  return globalStore().makeCall(phone)
}
// kept while the card and what it read stay the same
const reached = new WeakMap()
function reach(card, detail = {}) {
  const kept = reached.get(card)
  if (kept?.detail === detail) return kept.ways
  const ways = reachOf(card, detail, { router, call: dial })
  reached.set(card, { detail, ways })
  return ways
}

const positives = (card) =>
  (card.view.options || []).filter((option) => !option.negative)
function chosenOption(card) {
  return (
    positives(card).find((o) => o.key === dia.choice[card.id]) ||
    card.view.primary
  )
}
// several ways to say yes and none recommended: the person chooses first
const mustChoose = (card) =>
  card.tipo === 'decidir' &&
  !card.yes?.opens &&
  positives(card).length > 1 &&
  !positives(card).some((option) => option.recommended) &&
  !dia.choice[card.id]
const busy = (card) => Boolean(dia.states[card.id]?.busy)

const words = computed(() => {
  const card = top.value
  if (!card || busy(card)) return {}
  const changed = dia.states[card.id]?.state === 'cambio'
  const chosen = card.tipo === 'decidir' && !card.yes?.opens
  return {
    yes: card.yes
      ? changed
        ? di('Apply like this')
        : mustChoose(card)
          ? di('Choose')
          : (chosen && chosenOption(card)?.label) || card.yes.label
      : '',
    no: card.no?.label || '',
    later: card.ways.later && defaultLater(card) ? di('Later') : '',
    note: card.ways.note ? di('Note') : '',
    pass: card.ways.pass ? di('Pass on') : '',
    muelle: card.ways.muelle && assistantOn.value ? 'Muelle' : '',
  }
})
const stamps = computed(() => ({
  ...words.value,
  muelle: words.value.muelle ? di('Let Muelle do it') : '',
}))
/** What a swipe does: 'fly' settles, 'open' asks first (a reason, a choice, its own screen), '' nothing. */
function can(card) {
  if (card.id !== top.value?.id) return {}
  const said = words.value
  const needs = (option) => (option?.needs ? 'open' : 'fly')
  const decision = card.tipo === 'decidir'
  return {
    yes: !said.yes
      ? ''
      : card.yes.opens || mustChoose(card)
        ? 'open'
        : decision
          ? needs(chosenOption(card))
          : 'fly',
    no: !said.no ? '' : decision ? needs(card.view.negative) : 'fly',
    later: said.later ? 'fly' : '',
    muelle: said.muelle ? 'fly' : '',
  }
}

const NOTED = (card) =>
  card.record ? '' : (dia.notes[card.id] || []).join('\n')

/** One way out of the card on top. `flown`: the finger already sent it off. */
function settle(way, payload = {}, flown = false) {
  const card = top.value
  if (!card || !words.value[way]) return
  panel.value = ''
  if (way === 'yes' && card.yes.opens) return goThrough(doorOf(card, router))
  let extra = payload
  if (card.tipo === 'decidir' && (way === 'yes' || way === 'no')) {
    const option =
      payload.option ||
      (way === 'yes' ? chosenOption(card) : card.view.negative)
    if (way === 'yes' && !payload.option && mustChoose(card))
      return showOptions()
    if (option?.needs === 'reason' && !payload.nota)
      return openSheet('reason', option)
    // a date, a person or a password is asked on its own screen
    if (option?.needs && option.needs !== 'reason')
      return goThrough(doorOf(card, router))
    extra = { ...payload, option, nota: payload.nota || NOTED(card) }
  }
  if (way === 'later' && !extra.time) extra = { time: defaultLater(card) }
  if (way === 'muelle' && !extra.texto)
    extra = { texto: muelleIdeas(card)[0], first: true }
  if (way !== 'note' && !flown) mazo.value?.leave(way)
  dia.act(card, way, extra)
}
// picked: the keyboard is on ✓, which now says that option
function pickOption(card, key) {
  dia.choice[card.id] = key
  nextTick(() =>
    deckBox.value?.parentElement
      ?.querySelector('[data-way="yes"]:not(:disabled)')
      ?.focus({ preventScroll: true }),
  )
}
function showOptions() {
  toast.info(di('Choose one of the options first'))
  deckBox.value
    ?.querySelector('[data-depth="0"] [role="radio"]')
    ?.focus({ preventScroll: true })
}

const panel = ref('')
function fromDock(way) {
  if (way === 'yes' || way === 'no') return settle(way)
  panel.value = panel.value === way ? '' : way
}
function fromPanel(payload) {
  const way = panel.value
  settle(way, payload)
}
watch(
  () => top.value?.id,
  () => (panel.value = ''),
)

const more = ref(false)
const moreSeen = ref(false)
function openMore() {
  panel.value = ''
  moreSeen.value = true
  more.value = true
}
const editable = (card) =>
  card?.tipo === 'decidir' &&
  card.view.act &&
  !card.view.guard &&
  (card.view.editable.length > 0 || card.view.source === 'asistente')
const photosOf = (card) => {
  const own = card?.view.hero.images || []
  const image = dia.details[card?.id]?.image
  return own.length ? own : image ? [image] : []
}
const cardRows = computed(() => {
  const card = top.value
  if (!card || !deckShown.value) return []
  const decides = card.tipo === 'decidir' && card.view.act && !card.view.guard
  return [
    doorOf(card, router) && {
      key: 'abrir',
      label: di('Open it'),
      icon: 'lucide-arrow-up-right',
    },
    editable(card) && {
      key: 'editar',
      label: di('Edit'),
      icon: 'lucide-pencil',
    },
    decides &&
      card.view.primary && {
        key: 'con-nota',
        label: di('{0} with a note', [chosenOption(card)?.label]),
        icon: 'lucide-message-square',
      },
    photosOf(card).length > 0 && {
      key: 'foto',
      label: di('See the picture'),
      icon: 'lucide-image',
    },
    card.tipo === 'aviso' &&
      card.row.mutable && {
        key: 'silenciar',
        label: di('Do not notify me about this kind'),
        icon: 'lucide-bell-off',
      },
    card.tipo === 'hizo' &&
      card.row.estuvo_mal && {
        key: 'estuvo-mal',
        label: di('It was wrong: ask me next time'),
        icon: 'lucide-thumbs-down',
      },
    dia.cards.value.length > 1 && {
      key: 'saltar',
      label: di('Skip for now'),
      icon: 'lucide-skip-forward',
    },
  ].filter(Boolean)
})
const decisions = computed(() =>
  dia.cards.value.filter((card) => card.tipo === 'decidir'),
)
const deckRows = computed(() =>
  [
    dia.undoable.value && {
      key: 'deshacer',
      label: di('Undo the last one'),
      icon: 'lucide-undo-2',
      meta: 'Z',
    },
    decisions.value.length > 0 &&
      deckShown.value && {
        key: 'varias',
        label: di('Choose several'),
        icon: 'lucide-square-check',
      },
    lotes.suggested.value > 0 &&
      !lotes.pick.value && {
        key: 'sugeridas',
        label: di('Apply the {0} suggested', [lotes.suggested.value]),
        icon: 'lucide-check-check',
      },
    lotes.pick.value && {
      key: 'salir-varias',
      label: di('One by one'),
      icon: 'lucide-layers',
    },
    {
      key: state.view === 'lista' ? 'tarjetas' : 'lista',
      label: state.view === 'lista' ? di('See the cards') : di('See as a list'),
      icon: state.view === 'lista' ? 'lucide-layers' : 'lucide-list',
    },
  ].filter(Boolean),
)
const decisionChips = computed(() =>
  chipRows(dia.rows.decidir, dia.kinds.value),
)
function filterDecisions(value) {
  const { area, kind } = fromChip(value)
  setState({ area, kind, tipo: area || kind ? 'decidir' : '' })
}
// whose deck it is: the person or the title of the record, never its key
const recordName = ref('')
watch(
  () => recordQuery(state.record),
  async (key) => {
    recordName.value = ''
    if (!key) return
    const about = await sheetOf(state.record).catch(() => null)
    if (recordQuery(state.record) === key)
      recordName.value = about?.persona || about?.titulo || ''
  },
  { immediate: true },
)
const narrowed = computed(() => {
  if (state.record) return recordName.value || kindLabel(state.record.doctype)
  if (state.area) return areaLabel(state.area)
  if (state.kind)
    return (
      dia.kinds.value.find((kind) => kind.key === state.kind)?.label ||
      state.kind
    )
  return ''
})
const RUN = {
  abrir: () => goThrough(doorOf(top.value, router)),
  editar: () => openSheet('edit'),
  'con-nota': () => openSheet('note'),
  foto: () => openPhoto(photosOf(top.value)),
  saltar: () => dia.skip(),
  silenciar: silence,
  'estuvo-mal': wasWrong,
  deshacer: () => dia.undo(),
  varias: chooseSeveral,
  sugeridas: () => lotes.openSuggested(),
  'salir-varias': () => lotes.leavePick(),
  lista: () => setState({ view: 'lista' }),
  tarjetas: () => setState({ view: 'mazo' }),
}
function fromMore(key) {
  more.value = false
  RUN[key]?.()
}
async function silence() {
  const { kind } = top.value.row
  settle('no')
  try {
    await setMuted(kind, true)
    dia.say(di('You will not be notified about this kind'), () =>
      setMuted(kind, false),
    )
  } catch (error) {
    toast.error(errorText(error))
  }
}
async function wasWrong() {
  const card = top.value
  try {
    const got = await postApi(`${AUTONOMIA}estuvo_mal`, {
      accion: card.row.name,
    })
    toast.success(got?.recibo || di('Noted'))
    dia.load({ only: ['hizo'] })
  } catch (error) {
    toast.error(errorText(error))
  }
}

const sheet = reactive({
  mode: '',
  view: null,
  option: null,
  error: '',
  // '' the card on top, 'tile' one chosen card, 'lote' every chosen card
  target: '',
  draft: null,
})
const sheetSeen = ref(false)
watch(
  () => sheet.mode,
  (mode) => mode && (sheetSeen.value = true),
)
// the card the sheet is about: the one on top may change under it
let sheetCard = null
// the sheet as it opens (DecisionSheet's own draft)
const DRAFT = Object.freeze({
  when: 'manana',
  at: '',
  laterMode: 'recordar',
  passMode: 'decida',
  taskMode: 'cada',
  search: '',
  who: '',
  date: '',
  note: '',
  values: {},
})
function openSheet(mode, option = null) {
  const card = top.value
  if (!card) return
  panel.value = ''
  sheetCard = card
  // a note already on the card is a reason half written; a pendiente is done, never «decided»
  const note = (dia.notes[card.id] || []).join('\n')
  const draft =
    mode === 'edit'
      ? null
      : {
          ...DRAFT,
          passMode: card.asks,
          note: mode === 'pass' ? '' : note,
        }
  Object.assign(sheet, {
    mode,
    view: { ...card.view, title: titleOf(card) },
    option,
    error: '',
    target: '',
    draft,
  })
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
/** What a sheet asked, settled: it closes at the tap and comes back as it was chosen when the server refuses. */
function sheetSettles(way, payload, draft) {
  const card = sheetCard
  const kept = { mode: sheet.mode, view: sheet.view, option: sheet.option }
  closeSheet()
  const reopen = (error) => {
    if (sheet.mode) return
    sheetCard = card
    Object.assign(sheet, { ...kept, draft, error, target: '' })
  }
  if (top.value?.id === card.id) mazo.value?.leave(way)
  dia.act(card, way, { ...payload, reopen })
}
function sheetLater(args) {
  // only a chosen card of the batch asks here: the deck's panel asks for itself
  lotes.setChosen(
    args.modo === 'hacer'
      ? { programar: args.hasta, despues: '', pasar: null }
      : { despues: args.hasta, programar: '', pasar: null },
  )
}
function sheetPass(args, draft) {
  if (sheet.target)
    return lotes.setChosen({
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
  sheetSettles('pass', args, draft)
}
function sheetEdit(cambios, draft) {
  const card = sheetCard
  if (card.view.source !== 'asistente')
    return sheetSettles('yes', { option: card.view.primary, cambios }, draft)
  const kept = { mode: sheet.mode, view: sheet.view, option: sheet.option }
  closeSheet()
  dia.edit(card, cambios, (error) => {
    if (sheet.mode) return
    sheetCard = card
    Object.assign(sheet, { ...kept, draft, error, target: '' })
  })
}
function sheetNote({ nota, option }, draft) {
  if (sheet.target) return lotes.sheetNote({ nota })
  const chosen = option || chosenOption(sheetCard)
  sheetSettles(chosen?.negative ? 'no' : 'yes', { option: chosen, nota }, draft)
}
function askMuelle(text) {
  closeSheet()
  loadAssistant().then((m) => m.openAssistant({ text }))
}

const lotGrid = ref(null)
const lotes = useLote({
  state,
  views: computed(() =>
    decisions.value.map((card) => ({ ...card.view, row: card.row })),
  ),
  done: dia.gone,
  sugeridas: dia.sugeridas,
  sheet,
  closeSheet,
  deckBox: () => deckBox.value,
  say: (text, undo) => dia.say(text, undo),
  load: () => dia.load(),
  refreshToday: () => dia.refreshToday(),
  bringUp: (id) => dia.bringUp(id),
  askMuelle,
  goTo: (url) => goThrough(urlDoor(url)),
})
watch(lotGrid, (el) => (lotes.grid.value = el))
function chooseSeveral() {
  if (!decisions.value.length) return
  panel.value = ''
  lotes.enterPick(top.value?.tipo === 'decidir' ? top.value.id : '')
}

const urlDoor = (url) =>
  url?.startsWith('/crm/') ? { to: url.slice(4) } : { href: url }
function goThrough(door) {
  if (door?.to) router.push(door.to)
  else if (door?.href) window.location.assign(door.href)
}
function goBack() {
  // one step at a time: from the tiles or the list to the cards, then out
  if (lotes.pick.value) return lotes.leavePick()
  if (state.view === 'lista') return setState({ view: 'mazo' })
  if (window.history.state?.back) router.back()
  else router.push('/hoy')
}
function runGuard(action) {
  // «Activar el asistente» of a card its person cannot take yet (doco no_desk)
  if (action?.kind === 'call' && /mesa\.activar$/.test(action.target))
    return mesaApi('activar').then(
      () => dia.load(),
      (error) => toast.error(errorText(error)),
    )
  const url = action?.url || action?.target
  if (url?.startsWith('/')) goThrough(urlDoor(url))
}
const photo = reactive({ items: [] })
function openPhoto(images) {
  photo.items = (images || []).map((url) => ({ url, kind: 'image' }))
}

// → ← settle, ↓ ↑ do what the swipe does, D and M open their panel; N, P, Z, E, Space and «.»
function onKey(event) {
  if (
    !deckShown.value ||
    sheet.mode ||
    more.value ||
    photo.items.length ||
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
  if (event.repeat) return
  if (action === 'undo') return dia.undo()
  if (action === 'next') return dia.skip()
  if (action === 'more') return openMore()
  if (action === 'edit') return editable(top.value) && openSheet('edit')
  if (['yes', 'no', 'later', 'muelle'].includes(action)) return settle(action)
  const way = action.replace('panel:', '')
  if (words.value[way]) panel.value = way
}

const FRESH_MS = 60000
let readAt = 0
async function load() {
  readAt = Date.now()
  await dia.load()
  lotes.openLinked()
}
const seen = () => {
  if (document.visibilityState === 'visible' && Date.now() - readAt > FRESH_MS)
    load()
}
const poll = setInterval(seen, 2 * FRESH_MS)
// a new aviso joins the deck behind the card on screen
let avisosTimer = 0
watch(avisosVersion, () => {
  clearTimeout(avisosTimer)
  avisosTimer = setTimeout(() => dia.load({ only: ['aviso'] }), 1500)
})
// the next cards are whole before they come up
watch(
  () =>
    dia.cards.value
      .slice(0, 3)
      .map((card) => card.id)
      .join('|'),
  () => dia.warm(),
)
watch(
  () => recordQuery(state.record),
  () => load(),
)
onMounted(() => {
  dia.paintCopy()
  dia.warm()
  loadAssistantStatus().catch(() => {})
  window.addEventListener('keydown', onKey)
  document.addEventListener('visibilitychange', seen)
  load()
})
onBeforeUnmount(() => {
  clearInterval(poll)
  clearTimeout(avisosTimer)
  window.removeEventListener('keydown', onKey)
  document.removeEventListener('visibilitychange', seen)
})
</script>
<style scoped>
.al-dia-linea-enter-active,
.al-dia-linea-leave-active {
  transition:
    transform 180ms ease-out,
    opacity 180ms ease-out;
}
.al-dia-linea-enter-from,
.al-dia-linea-leave-to {
  opacity: 0;
  transform: translateY(-0.5rem);
}
@media (prefers-reduced-motion: reduce) {
  .al-dia-linea-enter-active,
  .al-dia-linea-leave-active {
    transition: opacity 120ms linear;
  }
  .al-dia-linea-enter-from,
  .al-dia-linea-leave-to {
    transform: none;
  }
}
</style>
