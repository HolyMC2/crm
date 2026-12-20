<template>
  <!-- «Cambios propuestos»: what «Enriquecer» proposed for the products, one
       card at a time. Right applies, left skips, up edits before applying;
       the buttons and the keys (→ ← ↑, Z) do the same. A kind's surest ones
       apply at once. The deck follows its job live (doco.workspaces.revisar). -->
  <section
    class="mx-auto flex h-full w-full max-w-xl flex-col px-4 pb-4 pt-3 sm:px-6"
    :aria-label="__('Proposed changes', null, 'Revisar')"
  >
    <div class="flex items-center gap-2">
      <button
        type="button"
        class="press flex size-11 flex-none items-center justify-center rounded-full text-ink-gray-7 hover:bg-surface-gray-2"
        :aria-label="__('Back to products', null, 'Revisar')"
        :title="__('Back to products', null, 'Revisar')"
        data-testid="revisar-volver"
        @click="emit('close')"
      >
        <span class="lucide-arrow-left size-5" aria-hidden="true" />
      </button>
      <div class="min-w-0 flex-1">
        <h1 class="title-face truncate text-xl font-semibold text-ink-gray-9">
          {{ __('Proposed changes', null, 'Revisar') }}
        </h1>
        <button
          v-if="ready && data.trabajos.length"
          type="button"
          class="press max-w-full truncate text-left text-sm text-ink-gray-6 underline-offset-2 hover:underline"
          data-testid="revisar-trabajo"
          @click="jobsOpen = true"
        >
          {{ data.titulo }}
        </button>
      </div>
      <button
        type="button"
        class="press flex size-11 flex-none items-center justify-center rounded-full text-ink-gray-7 hover:bg-surface-gray-2 disabled:opacity-40"
        :disabled="!last || busy"
        :aria-label="__('Undo the last one', null, 'Revisar')"
        :title="__('Undo the last one', null, 'Revisar')"
        data-testid="revisar-deshacer"
        @click="undoLast"
      >
        <span class="lucide-undo-2 size-5" aria-hidden="true" />
      </button>
    </div>

    <EmptyState
      v-if="guard"
      role="alert"
      state="error"
      :title="guard.title"
      :message="guard.detail"
    />
    <EmptyState
      v-else-if="!ready"
      role="status"
      state="loading"
      :title="__('Opening the changes…', null, 'Revisar')"
    />
    <template v-else>
      <div class="mt-3" data-testid="revisar-progreso">
        <p
          class="num flex flex-wrap items-center gap-x-1.5 text-sm text-ink-gray-7"
        >
          {{
            __(
              '{0} of {1} reviewed',
              [progress.done, progress.total],
              'Revisar',
            )
          }}
          <Guardando v-if="reverting" />
          <span v-if="data.estado === 'Preparando'" class="text-ink-gray-5">
            ·
            {{
              __(
                'still reading products: {0} of {1}',
                [data.revisados, data.articulos],
                'Revisar',
              )
            }}
          </span>
        </p>
        <div
          class="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-gray-2"
          aria-hidden="true"
        >
          <div
            class="h-full rounded-full bg-[var(--muelle-accent)] transition-[width] duration-300 motion-reduce:transition-none"
            :style="{ width: `${Math.round(progress.share * 100)}%` }"
          />
        </div>
        <p v-if="data.error" class="mt-2 text-sm text-ink-red-7">
          {{ data.error }}
        </p>
      </div>

      <div
        v-if="safeKinds.length && data.puede_editar"
        class="-mx-4 mt-3 flex gap-1.5 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0"
        role="group"
        :aria-label="__('Apply the sure ones', null, 'Revisar')"
      >
        <button
          v-for="kind in safeKinds"
          :key="kind.grupo"
          type="button"
          :class="chipClass(confirming === kind.grupo)"
          :disabled="busy"
          :data-testid="'revisar-seguras-' + kind.grupo"
          @click="applySafe(kind)"
        >
          {{
            confirming === kind.grupo
              ? __('Yes, apply {0}', [kind.seguras], 'Revisar')
              : kind.seguras === 1
                ? __('{0}: apply the sure one', [kind.label], 'Revisar')
                : __(
                    '{0}: apply the {1} sure ones',
                    [kind.label, kind.seguras],
                    'Revisar',
                  )
          }}
        </button>
      </div>

      <div
        v-if="problem"
        role="alert"
        class="mt-3 rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7"
      >
        {{ problem }}
      </div>

      <div class="relative mt-4 min-h-[22rem] flex-1 sm:max-h-[32rem]">
        <EmptyState
          v-if="!cards.length"
          :title="
            data.estado === 'Preparando'
              ? __('The first changes are on their way', null, 'Revisar')
              : __('Nothing left to review', null, 'Revisar')
          "
          :message="
            data.estado === 'Preparando'
              ? __('They show here as soon as they are ready.', null, 'Revisar')
              : __(
                  'Every proposed change of this job is decided.',
                  null,
                  'Revisar',
                )
          "
          :action="
            data.puede_editar ? __('Review more products', null, 'Revisar') : ''
          "
          @action="startOpen = true"
        />
        <article
          v-for="(card, i) in visible"
          :key="card.name"
          class="absolute inset-0 flex flex-col overflow-hidden rounded-7 border border-outline-gray-2 bg-surface-base shadow-sm"
          :class="i === 0 ? 'touch-none select-none' : 'pointer-events-none'"
          :style="cardStyle(i)"
          :aria-hidden="i > 0"
          :data-testid="i === 0 ? 'revisar-tarjeta' : null"
          v-on="i === 0 ? swipe.handlers : {}"
        >
          <div
            v-if="i === 0 && swipe.state.hint"
            class="pointer-events-none absolute top-4 z-10 rounded-full px-3 py-1 text-sm font-semibold"
            :class="
              swipe.state.hint === 'right'
                ? 'left-4 bg-surface-green-2 text-ink-green-8'
                : swipe.state.hint === 'left'
                  ? 'right-4 bg-surface-gray-3 text-ink-gray-8'
                  : 'left-1/2 -translate-x-1/2 bg-surface-amber-2 text-ink-amber-8'
            "
            :style="{ opacity: swipe.state.progress }"
          >
            {{ hintText(swipe.state.hint) }}
          </div>
          <header
            class="flex items-center gap-3 border-b border-outline-gray-1 p-4"
          >
            <img
              v-if="card.imagen"
              :src="card.imagen"
              alt=""
              class="size-12 flex-none rounded-5 object-cover"
              loading="lazy"
            />
            <div class="min-w-0 flex-1">
              <p class="truncate text-base font-medium text-ink-gray-9">
                {{ card.titulo || card.reference_name }}
              </p>
              <p class="text-sm text-ink-gray-6">{{ card.etiqueta }}</p>
            </div>
          </header>
          <div class="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
            <div>
              <p class="text-xs font-medium text-ink-gray-5">
                {{ __('Now', null, 'Revisar') }}
              </p>
              <p class="text-base text-ink-gray-6">
                {{ card.antes_texto || __('(empty)', null, 'Revisar') }}
              </p>
            </div>
            <div>
              <p class="text-xs font-medium text-ink-gray-5">
                {{ __('Proposed', null, 'Revisar') }}
              </p>
              <ul v-if="listOf(card)" class="mt-1 flex flex-wrap gap-1.5">
                <li
                  v-for="model in listOf(card)"
                  :key="model"
                  class="rounded-full bg-surface-gray-2 px-2.5 py-1 text-sm text-ink-gray-8"
                >
                  {{ model }}
                </li>
              </ul>
              <p v-else class="text-lg font-medium text-ink-gray-9">
                {{ card.despues_texto }}
              </p>
            </div>
            <p v-if="card.motivo" class="text-sm text-ink-gray-7">
              {{ card.motivo }}
            </p>
          </div>
          <footer
            class="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-outline-gray-1 px-4 py-3 text-sm text-ink-gray-6"
          >
            <a
              v-if="card.fuente_url"
              :href="card.fuente_url"
              target="_blank"
              rel="noopener noreferrer"
              class="inline-flex items-center gap-1 underline-offset-2 hover:underline"
              @pointerdown.stop
            >
              {{ sourceText(card.fuente) }}
              <span class="lucide-external-link size-3.5" aria-hidden="true" />
            </a>
            <span v-else>{{ sourceText(card.fuente) }}</span>
            <span>{{ sureText(card.confianza, data.segura) }}</span>
          </footer>
        </article>
      </div>

      <div
        v-if="cards.length && data.puede_editar"
        class="mt-4 flex items-center justify-center gap-5"
      >
        <button
          type="button"
          class="press flex size-14 items-center justify-center rounded-full bg-surface-gray-2 text-ink-gray-8 hover:bg-surface-gray-3 disabled:opacity-40"
          :disabled="busy"
          :aria-label="__('Skip', null, 'Revisar')"
          :title="__('Skip (←)', null, 'Revisar')"
          data-testid="revisar-saltar"
          @click="swipe.fly('left')"
        >
          <span class="lucide-x size-6" aria-hidden="true" />
        </button>
        <button
          type="button"
          class="press flex size-12 items-center justify-center rounded-full bg-surface-gray-2 text-ink-gray-8 hover:bg-surface-gray-3 disabled:opacity-40"
          :disabled="busy"
          :aria-label="__('Edit before applying', null, 'Revisar')"
          :title="__('Edit before applying (↑)', null, 'Revisar')"
          data-testid="revisar-editar"
          @click="openEdit"
        >
          <span class="lucide-pencil size-5" aria-hidden="true" />
        </button>
        <button
          type="button"
          class="press flex size-14 items-center justify-center rounded-full bg-surface-gray-10 text-ink-base hover:bg-surface-gray-9 disabled:opacity-40"
          :disabled="busy"
          :aria-label="__('Apply', null, 'Revisar')"
          :title="__('Apply (→)', null, 'Revisar')"
          data-testid="revisar-aplicar"
          @click="swipe.fly('right')"
        >
          <span class="lucide-check size-6" aria-hidden="true" />
        </button>
      </div>
      <p
        v-else-if="cards.length"
        class="mt-4 text-center text-sm text-ink-gray-6"
      >
        {{ __('The owner applies these changes.', null, 'Revisar') }}
      </p>
    </template>

    <BottomSheet
      v-if="editMounted"
      v-model:open="editOpen"
      :title="__('Edit before applying', null, 'Revisar')"
    >
      <form id="revisar-edicion" class="pb-4" @submit.prevent="applyEdit">
        <label class="block">
          <span class="mb-1.5 block text-sm text-ink-gray-7">{{
            editing?.etiqueta
          }}</span>
          <textarea
            v-model="draft"
            rows="5"
            class="w-full rounded-6 border-0 bg-surface-gray-2 p-3 text-base text-ink-gray-9 focus:ring-2 focus:ring-outline-gray-4"
            data-testid="revisar-texto"
          />
        </label>
      </form>
      <template #actions>
        <button
          type="button"
          :class="['press', BTN.text]"
          @click="editOpen = false"
        >
          {{ __('Cancel', null, 'Revisar') }}
        </button>
        <button
          type="submit"
          form="revisar-edicion"
          :class="['press', BTN.filled]"
          :disabled="!draft.trim()"
        >
          {{ __('Apply with my change', null, 'Revisar') }}
        </button>
      </template>
    </BottomSheet>

    <BottomSheet
      v-if="jobsOpen || startOpen"
      :open="jobsOpen || startOpen"
      :title="
        startOpen
          ? __('Review more products', null, 'Revisar')
          : __('Jobs', null, 'Revisar')
      "
      @update:open="
        (v) => {
          if (!v) jobsOpen = startOpen = false
        }
      "
    >
      <div v-if="startOpen" class="space-y-4 pb-4">
        <div
          class="flex flex-wrap gap-1.5"
          role="group"
          :aria-label="__('What to propose', null, 'Revisar')"
        >
          <button
            v-for="k in KINDS"
            :key="k.value"
            type="button"
            :class="chipClass(kindPick === k.value)"
            :aria-pressed="kindPick === k.value"
            :data-testid="'revisar-que-' + k.value"
            @click="kindPick = k.value"
          >
            {{ k.label }}
          </button>
        </div>
        <div
          class="flex flex-wrap gap-1.5"
          role="group"
          :aria-label="__('Which products', null, 'Revisar')"
        >
          <button
            v-for="g in scopes"
            :key="g.value"
            type="button"
            :class="chipClass(pick === g.value)"
            :aria-pressed="pick === g.value"
            :data-testid="'revisar-alcance-' + g.value"
            @click="pick = g.value"
          >
            {{ g.label }}
            <span v-if="g.items" class="num">{{ g.items }}</span>
          </button>
        </div>
        <Switch
          v-if="nightly?.existe && nightly.puede"
          :model-value="Boolean(nightly.encendido)"
          :label="__('Check new names every night', null, 'Revisar')"
          :description="
            nightly.encendido && nightly.avisa_nombre
              ? __('{0} hears about it', [nightly.avisa_nombre], 'Revisar')
              : ''
          "
          :disabled="nightlyBusy"
          data-testid="revisar-cada-noche"
          @update:model-value="setNightly"
        />
      </div>
      <ul v-else class="divide-y divide-outline-gray-1 pb-4">
        <li v-for="job in data.trabajos" :key="job.name">
          <button
            type="button"
            class="press flex min-h-14 w-full items-center gap-3 py-2 text-left"
            @click="openJob(job.name)"
          >
            <span class="min-w-0 flex-1">
              <span class="block truncate text-base text-ink-gray-9">{{
                job.titulo
              }}</span>
              <span class="block text-sm text-ink-gray-6">{{
                __('{0} waiting', [job.pendientes], 'Revisar')
              }}</span>
            </span>
            <span
              v-if="job.name === data.lote"
              class="lucide-check size-5 text-ink-gray-7"
              aria-hidden="true"
            />
          </button>
        </li>
      </ul>
      <template #actions>
        <button
          v-if="!startOpen && data.puede_editar"
          type="button"
          :class="['press', BTN.tonal]"
          data-testid="revisar-mas"
          @click="openStart"
        >
          {{ __('Review more products', null, 'Revisar') }}
        </button>
        <button
          v-if="startOpen"
          type="button"
          :class="['press', BTN.filled]"
          :disabled="!pick || busy"
          data-testid="revisar-empezar"
          @click="startJob"
        >
          {{ __('Start', null, 'Revisar') }}
        </button>
      </template>
    </BottomSheet>
  </section>
</template>

<script setup>
import {
  computed,
  getCurrentInstance,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  watch,
} from 'vue'
import Guardando from '@/components/productos/Guardando.vue'
import { BottomSheet, EmptyState, Switch, chipClass } from '@/components/ui'
import { useSwipeDeck } from '@/components/ui/swipe.js'
import { comprasApi, problemOf } from '@/composables/useCompras'
import { useTapWrites } from '@/composables/useTapWrites'
import { BTN } from '@/documentos/tools'
import {
  freshCards,
  listOf,
  progressOf,
  sourceText,
  startArgs,
  sureText,
} from '@/utils/revisar'

const props = defineProps({ lote: { type: String, default: '' } })
const emit = defineEmits(['close', 'lote'])

const API = 'doco.workspaces.revisar.'
const call = (method, args = {}) => comprasApi(API + method, args)
// doco books/propuestas.EVENT: {lote, counts} when its proposals change
const EVENT = 'propuestas'
const REFILL = 5

const ready = ref(false)
const guard = ref(null)
const problem = ref('')
const busy = ref(false)
const data = ref({ trabajos: [], tarjetas: [], tipos: [], conteo: {} })
const cards = ref([])
const decided = new Set()
const last = ref(null)
// Every decision and undo goes in one queue, in the order of the swipes; each
// card's decision on its way: { kind: 'apply' | 'skip', refused }.
const taps = useTapWrites()
const decisions = new Map()
// Taps whose answer has not come: each moves the waiting count by its step
// (a decision −1, a skip undone +1) until the answer's conteo has it; an
// applied change on its way back shows the saving mark by the count.
const moving = reactive(new Set())
const confirming = ref('')
const socket = getCurrentInstance()?.appContext.config.globalProperties.$socket

const visible = computed(() => cards.value.slice(0, 2))
const progress = computed(() => {
  const conteo = data.value.conteo || {}
  let step = 0
  for (const tap of moving) step += tap.pendientes
  const total = Number(conteo.total) || 0
  const pendientes = (Number(conteo.pendientes) || 0) + step
  return progressOf({
    total,
    pendientes: Math.min(total, Math.max(0, pendientes)),
  })
})
const reverting = computed(() => [...moving].some((tap) => tap.reverting))
const safeKinds = computed(() =>
  (data.value.tipos || []).filter((k) => k.seguras > 0),
)

function show(next) {
  data.value = { trabajos: [], tarjetas: [], tipos: [], conteo: {}, ...next }
  cards.value = freshCards([], next.tarjetas || [], decided)
  if (next.lote && next.lote !== props.lote) emit('lote', next.lote)
}

async function start() {
  guard.value = null
  try {
    show(await call('bootstrap', { lote: props.lote || null }))
  } catch (error) {
    guard.value = {
      title: __('Could not open the changes', null, 'Revisar'),
      detail: problemOf(error).detail,
    }
    return
  }
  ready.value = true
}

async function refill() {
  try {
    const { conteo, ...next } = await call('deck', {
      lote: data.value.lote || null,
    })
    // a count read while taps are on their way may hold some of them: their
    // answers bring the count
    data.value = {
      ...data.value,
      ...next,
      ...(moving.size || !conteo ? {} : { conteo }),
      tarjetas: [],
    }
    cards.value = [
      ...cards.value,
      ...freshCards(cards.value, next.tarjetas || [], decided),
    ]
  } catch {
    // the next decision or event reads it again
  }
}

// A swipe, a button or a key: the card flies out (kit swipe.js), then this runs.
function decide(action, value = null) {
  const card = cards.value[0]
  if (!card || busy.value) return
  problem.value = ''
  confirming.value = ''
  decided.add(card.name)
  // the card has left and «Deshacer» can bring it back; the server follows
  cards.value = cards.value.slice(1)
  last.value = card
  const kind = action === 'skip' ? 'skip' : 'apply'
  const mine = { kind, refused: false }
  decisions.set(card.name, mine)
  const step = { pendientes: -1 }
  moving.add(step)
  const lote = data.value.lote || null
  taps.run(
    async () => {
      try {
        const got = await call('decide', {
          name: card.name,
          action: kind,
          value,
          lote,
        })
        moving.delete(step)
        data.value = { ...data.value, conteo: got.conteo }
        if (got.estado === 'Caducada')
          problem.value = __(
            '«{0}» changed after the proposal; I left it as it is.',
            [card.titulo],
            'Revisar',
          )
      } catch (error) {
        moving.delete(step)
        mine.refused = true
        // Decided again since (undone, then swiped): that decision stands.
        if (decisions.get(card.name) === mine) {
          decided.delete(card.name)
          cards.value = [
            card,
            ...cards.value.filter((c) => c.name !== card.name),
          ]
          if (last.value === card) last.value = null
          problem.value = problemOf(error).detail
        }
      }
      if (cards.value.length < REFILL) refill()
    },
    { settle: false },
  )
}

// «Deshacer» answers at the tap: a skipped card is back on top at once (it
// waits again); an applied change goes back to the value it replaced and its
// card stays closed. The undo goes after the card's own decision.
function undoLast() {
  const card = last.value
  if (!card || busy.value) return
  const mine = decisions.get(card.name)
  const back = mine?.kind === 'skip'
  const lote = data.value.lote || null
  problem.value = ''
  last.value = null
  const show = () => {
    decided.delete(card.name)
    cards.value = [card, ...cards.value.filter((c) => c.name !== card.name)]
  }
  const hide = () => {
    decided.add(card.name)
    cards.value = cards.value.filter((c) => c.name !== card.name)
  }
  // a skip undone waits again: the count steps back with the card; an
  // applied one stays reviewed (Deshecha) while its field goes back
  const step = back ? { pendientes: 1 } : { pendientes: 0, reverting: true }
  moving.add(step)
  if (back) show()
  taps.run(
    async () => {
      // its decision was refused: the card is already back and nothing went
      if (mine?.refused) {
        moving.delete(step)
        return
      }
      let got = null
      let refusal = null
      try {
        got = await call('undo', { name: card.name, lote })
      } catch (error) {
        refusal = error
      }
      moving.delete(step)
      if (got) data.value = { ...data.value, conteo: got.conteo }
      if (refusal) problem.value = problemOf(refusal).detail
      // Decided again since: that decision, queued behind, places the card.
      if (decisions.get(card.name) !== mine) return
      if (refusal) {
        // Refused: the card leaves the deck again, with the reason.
        if (back) hide()
        if (!last.value) last.value = card
      } else if (got.estado === 'Pendiente') show()
      else if (back) hide()
    },
    { settle: false },
  )
}

async function applySafe(kind) {
  if (confirming.value !== kind.grupo) {
    confirming.value = kind.grupo
    return
  }
  confirming.value = ''
  busy.value = true
  problem.value = ''
  try {
    const got = await call('apply_safe', {
      lote: data.value.lote,
      grupo: kind.grupo,
    })
    show(got)
    if (got.failed?.length)
      problem.value = __(
        '{0} could not be applied: {1}',
        [got.failed.length, got.failed[0].error],
        'Revisar',
      )
  } catch (error) {
    problem.value = problemOf(error).detail
  } finally {
    busy.value = false
  }
}

const editMounted = ref(false)
const editOpen = ref(false)
const editing = ref(null)
const draft = ref('')

function openEdit() {
  const card = cards.value[0]
  if (!card) return
  editing.value = card
  draft.value = listOf(card)
    ? listOf(card).join('\n')
    : card.despues_texto || ''
  editMounted.value = true
  editOpen.value = true
}

function applyEdit() {
  editOpen.value = false
  decide('apply', draft.value.trim())
}

const swipe = useSwipeDeck({
  allowed: () =>
    data.value.puede_editar && !busy.value && cards.value.length
      ? { right: 'fly', left: 'fly', up: 'open' }
      : {},
  onCommit: (dir) =>
    dir === 'up' ? openEdit() : decide(dir === 'right' ? 'apply' : 'skip'),
})

function cardStyle(i) {
  if (i === 0) return { ...swipe.style.value, zIndex: 2 }
  return { ...swipe.nextStyle.value, zIndex: 1 }
}

function hintText(hint) {
  if (hint === 'right') return __('Apply', null, 'Revisar')
  if (hint === 'left') return __('Skip', null, 'Revisar')
  return __('Edit', null, 'Revisar')
}

function onKey(event) {
  if (editOpen.value || jobsOpen.value || startOpen.value || !ready.value)
    return
  if (event.target?.closest?.('input, textarea, [contenteditable]')) return
  if (event.key === 'ArrowRight') swipe.fly('right')
  else if (event.key === 'ArrowLeft') swipe.fly('left')
  else if (event.key === 'ArrowUp') openEdit()
  else if (event.key === 'z' || event.key === 'Z') undoLast()
  else return
  event.preventDefault()
}

const jobsOpen = ref(false)
const startOpen = ref(false)
const groups = ref([])
const pick = ref('')
const kindPick = ref('todo')
const nightly = ref(null)
const nightlyBusy = ref(false)
const KINDS = [
  { value: 'todo', label: __('Everything', null, 'Revisar') },
  { value: 'nombre', label: __('Only names', null, 'Revisar') },
]
const scopes = computed(() => [
  { value: 'nuevos', label: __('New in 30 days', null, 'Revisar') },
  { value: 'publicados', label: __('What the store shows', null, 'Revisar') },
  ...groups.value.map((g) => ({
    value: g.name,
    label: g.name,
    items: g.items,
  })),
])

async function openStart() {
  jobsOpen.value = false
  startOpen.value = true
  const [got, night] = await Promise.all([
    groups.value.length ? groups.value : call('groups').catch(() => []),
    nightly.value || call('nightly').catch(() => null),
  ])
  groups.value = got
  nightly.value = night
}

async function setNightly(on) {
  nightlyBusy.value = true
  problem.value = ''
  const before = nightly.value
  nightly.value = { ...before, encendido: on }
  try {
    nightly.value = await call('set_nightly', { on: on ? 1 : 0 })
  } catch (error) {
    nightly.value = before
    problem.value = problemOf(error).detail
  } finally {
    nightlyBusy.value = false
  }
}

async function startJob() {
  busy.value = true
  problem.value = ''
  try {
    show(await call('start', startArgs(pick.value, kindPick.value)))
    startOpen.value = false
    pick.value = ''
  } catch (error) {
    problem.value = problemOf(error).detail
    startOpen.value = false
  } finally {
    busy.value = false
  }
}

function openJob(name) {
  jobsOpen.value = false
  emit('lote', name)
}

function onEvent(payload) {
  if (!payload?.lote || payload.lote !== data.value.lote) return
  if (cards.value.length < REFILL || data.value.estado === 'Preparando')
    refill()
}

watch(
  () => props.lote,
  (lote, before) => {
    if (lote !== before && lote !== data.value.lote) {
      decided.clear()
      decisions.clear()
      moving.clear()
      last.value = null
      start()
    }
  },
)
onMounted(() => {
  start()
  socket?.on(EVENT, onEvent)
  window.addEventListener('keydown', onKey)
})
onBeforeUnmount(() => {
  socket?.off(EVENT, onEvent)
  window.removeEventListener('keydown', onKey)
})
</script>
