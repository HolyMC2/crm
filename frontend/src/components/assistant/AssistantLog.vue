<template>
  <!-- The conversation: questions, answers, action cards and choices. -->
  <div
    ref="root"
    class="space-y-5 py-2"
    :class="[
      docked ? 'min-h-0 flex-1 overflow-y-auto overscroll-contain px-4' : '',
      empty ? 'flex flex-col' : '',
    ]"
    aria-live="polite"
    data-testid="assistant-log"
  >
    <div
      v-if="settled"
      role="status"
      class="flex items-center gap-2 rounded-7 bg-surface-gray-1 py-1 pl-3 pr-1 text-sm text-ink-gray-8"
      data-testid="assistant-settled"
    >
      <span
        class="lucide-check-check size-4 flex-none text-ink-gray-6"
        aria-hidden="true"
      />
      <span class="min-w-0 flex-1">{{ settled }}</span>
      <button
        v-if="sessions.settled.closed || sessions.settled.archived.length"
        type="button"
        class="press min-h-11 flex-none rounded-full px-3 font-medium text-ink-gray-9 disabled:opacity-50"
        :disabled="sessions.busy"
        data-testid="assistant-settled-undo"
        @click="undoSettle"
      >
        {{ __('Undo') }}
      </button>
    </div>
    <p
      v-if="hidden && shown.length"
      class="text-center text-sm text-ink-gray-5"
      data-testid="assistant-hidden"
    >
      {{
        __(
          'Earlier answers are not shown again. Ask again to see them with your access today.',
        )
      }}
    </p>
    <!-- A new conversation: the mark and one question in the middle, a
         chat app's first screen; the screen's suggestions wait above the
         composer. -->
    <div
      v-if="empty"
      class="m-auto flex max-w-xs flex-col items-center gap-2 py-10 text-center"
      data-testid="assistant-empty"
    >
      <span
        class="text-3xl leading-none text-[var(--muelle-accent)]"
        aria-hidden="true"
        >✦</span
      >
      <p class="title-face text-2xl font-semibold text-ink-gray-9">
        {{ __('What shall we do today?') }}
      </p>
      <p class="text-sm text-ink-gray-6">
        {{
          __(
            'Ask about your customers, sales and to-dos. Muelle prepares the change and you confirm it.',
          )
        }}
      </p>
    </div>
    <template v-for="message in shown" :key="message.id">
      <div
        v-if="message.role === 'user'"
        class="relative ml-auto w-fit max-w-[85%] rounded-8 bg-surface-gray-2 px-4 py-2.5 text-base text-ink-gray-9"
        data-role="user"
      >
        <!-- On its way: said beside the bubble, whose words keep their ink. -->
        <span
          v-if="message.pending"
          class="absolute -left-6 bottom-3 lucide-loader-circle size-4 animate-spin text-ink-gray-6"
          role="status"
          :aria-label="__('Sending…')"
          data-testid="assistant-sending"
        />
        <!-- The files it went with: one photo large, several as square
             thumbnails, any other file by its icon and name. -->
        <div
          v-if="message.files?.length"
          class="mb-1 flex flex-wrap gap-1.5 text-sm"
          data-testid="assistant-sent-files"
        >
          <template v-for="file in message.files" :key="file.id">
            <img
              v-if="file.previewUrl && !unshown.has(file.id)"
              :src="file.previewUrl"
              :alt="file.name"
              class="rounded-6 object-cover"
              :class="
                message.files.length > 1 ? 'size-16' : 'max-h-48 max-w-full'
              "
              data-testid="assistant-sent-file"
              @error="unshown.add(file.id)"
            />
            <span
              v-else
              class="flex w-full min-w-0 items-center gap-2"
              data-testid="assistant-sent-file"
            >
              <span
                :class="SENT_ICONS[file.kind || fileKind(file)]"
                class="size-4 flex-none text-ink-gray-7"
                aria-hidden="true"
              />
              <span class="min-w-0 truncate">{{ file.name }}</span>
            </span>
          </template>
        </div>
        <p
          v-if="message.voice && !message.text"
          class="flex items-center gap-2"
          data-testid="assistant-voice"
        >
          <span class="lucide-mic size-4 flex-none" aria-hidden="true" />
          <span class="num">{{ clock(message.voice.ms || 0) }}</span>
          <span
            v-if="!message.kept || message.pending"
            class="text-sm text-ink-gray-6"
            >{{ __('Listening to your note…') }}</span
          >
        </p>
        <p v-if="message.text" class="whitespace-pre-line break-words">
          <span
            v-if="message.voice"
            class="lucide-mic mr-1 inline-block size-3.5 align-[-2px] text-ink-gray-6"
            role="img"
            :aria-label="__('Voice note')"
          />{{ message.text }}
        </p>
        <button
          v-if="message.waits"
          type="button"
          class="-mb-1.5 min-h-9 text-sm font-medium text-ink-gray-7"
          data-testid="assistant-waiting"
          @click="openOutbox()"
        >
          {{ __('Waiting to send') }}
        </button>
        <p
          v-if="message.failed"
          class="mt-1 flex items-center gap-2 text-sm text-ink-red-7"
        >
          {{ __('Not sent.') }} {{ message.reason }}
          <button
            type="button"
            class="min-h-9 font-medium underline"
            @click="retry(message)"
          >
            {{ __('Retry') }}
          </button>
        </p>
      </div>
      <div
        v-else-if="message.down"
        role="alert"
        class="flex items-center gap-2 rounded-7 bg-surface-gray-1 py-1 pl-3 pr-1 text-sm text-ink-gray-8"
        data-role="bot"
        data-down
      >
        <span
          class="lucide-cloud-off size-4 flex-none text-ink-gray-6"
          aria-hidden="true"
        />
        <span class="min-w-0 flex-1">{{
          __('Muelle cannot answer right now. Try again in a few minutes.')
        }}</span>
        <button
          type="button"
          class="min-h-11 flex-none rounded-full px-3 font-medium text-ink-gray-9 hover:bg-surface-gray-2 disabled:opacity-50"
          :disabled="assistant.thinking"
          @click="retryAnswer(message)"
        >
          {{ __('Retry') }}
        </button>
      </div>
      <div v-else class="space-y-2" data-role="bot">
        <!-- how the turn was worked, once, over its first answer -->
        <AssistantWork
          v-if="workOf(message)"
          :turn-id="message.turnId"
          :usage="message.usage"
        />
        <AssistantProse
          v-if="prose(message)"
          :text="prose(message)"
          @navigate="$emit('navigate')"
        />
        <div
          v-if="messageRollbackToken(message)"
          class="flex flex-wrap items-center gap-2"
          data-testid="assistant-power-undo"
        >
          <span
            v-if="powerUndoStateFor(messageRollbackToken(message)) === 'undone'"
            role="status"
            class="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-surface-gray-2 px-3 text-sm font-medium text-ink-gray-7"
            data-testid="assistant-power-undone"
          >
            <span class="lucide-check size-4" aria-hidden="true" />
            {{ __('Undone', null, 'Power compiler') }}
          </span>
          <button
            v-else
            type="button"
            class="press inline-flex min-h-11 items-center gap-1.5 rounded-full bg-[var(--muelle-secondary-container)] px-4 text-sm font-medium text-[var(--muelle-on-secondary-container)] disabled:opacity-50"
            :disabled="
              powerUndoStateFor(messageRollbackToken(message)) === 'undoing'
            "
            data-testid="assistant-power-undo-btn"
            @click="undoPowerToken(messageRollbackToken(message))"
          >
            <span
              :class="
                powerUndoStateFor(messageRollbackToken(message)) === 'undoing'
                  ? 'lucide-loader-circle animate-spin motion-reduce:animate-none'
                  : 'lucide-rotate-ccw'
              "
              class="size-4"
              aria-hidden="true"
            />
            {{
              powerUndoStateFor(messageRollbackToken(message)) === 'undoing'
                ? __('Undoing…', null, 'Power compiler')
                : __('Undo')
            }}
          </button>
          <p
            v-if="powerUndoErrorFor(messageRollbackToken(message))"
            role="alert"
            class="w-full text-sm text-ink-red-7"
            data-testid="assistant-power-undo-error"
          >
            {{ powerUndoErrorFor(messageRollbackToken(message)) }}
          </p>
        </div>
        <template v-if="view(message).chart">
          <dl
            v-if="view(message).stats.length"
            class="flex flex-wrap gap-x-6 gap-y-1"
          >
            <div v-for="(stat, index) in view(message).stats" :key="index">
              <dt class="text-sm text-ink-gray-6">{{ stat.label }}</dt>
              <dd class="num text-lg font-semibold text-ink-gray-9">
                {{ stat.value }}
              </dd>
            </div>
          </dl>
          <AssistantChart
            :chart="view(message).chart"
            :answer="message.answer"
          />
          <!-- The chart as a live widget on one of the person's boards. -->
          <button
            v-if="message.answer?.id"
            type="button"
            class="press inline-flex min-h-11 items-center gap-1.5 rounded-6 px-2 text-sm font-medium text-ink-gray-7 hover:text-ink-gray-9"
            data-testid="add-to-board"
            @click="pinning = message"
          >
            <span class="lucide-layout-dashboard size-4" aria-hidden="true" />
            Agregar a un tablero
          </button>
          <p
            v-for="(line, index) in view(message).insights"
            :key="index"
            class="text-base text-ink-gray-8"
          >
            {{ line }}
          </p>
        </template>
        <DecisionCard
          v-if="view(message).decision"
          :card="view(message).decision"
          @navigate="$emit('navigate')"
        />
        <ActionCard
          v-for="card in view(message).cards"
          :key="card.id"
          :card="card"
          :state="assistant.cards[card.id]"
          :receipt="receipts[card.id] || edits[card.id]?.receipt || null"
          :edited="edits[card.id]?.row || null"
          :editable="Boolean(deckIdOf(card.confirm))"
          :swipe="card.id === newest ? swipe : null"
          :undo-state="powerUndoStateFor(cardRollbackToken(card))"
          :undo-error="powerUndoErrorFor(cardRollbackToken(card))"
          @confirm="confirmCard(card)"
          @no="tap(card.change, card.id)"
          @change="change(card)"
          @later="tap(card.later, card.id)"
          @mute="tap(card.mute, card.id)"
          @discard="tap(card.discard, card.id)"
          @undo="undoPowerCard"
          @navigate="$emit('navigate')"
        />
        <AssistantCanvasFile
          v-for="file in canvasOf(message)"
          :key="file.file"
          :file="file"
          @open="openFile"
        />
        <CatalogProgress
          v-if="latestProgress[view(message).progress] === message"
          :catalog="view(message).progress"
          card
          @navigate="$emit('navigate')"
        />
        <button
          v-if="readable(message)"
          type="button"
          class="press -ml-2.5 flex size-11 items-center justify-center rounded-full text-ink-gray-6"
          :aria-label="
            reading.id === message.id ? __('Stop reading') : __('Read aloud')
          "
          :title="
            reading.id === message.id ? __('Stop reading') : __('Read aloud')
          "
          :aria-pressed="reading.id === message.id"
          data-testid="assistant-read"
          @click="readAloud(message.id, prose(message) || message.text)"
        >
          <span
            :class="
              reading.id !== message.id
                ? 'lucide-volume-2'
                : reading.loading
                  ? 'lucide-loader-circle animate-spin motion-reduce:animate-none'
                  : 'lucide-square'
            "
            class="size-4"
            aria-hidden="true"
          />
        </button>
        <p
          v-if="message.answered"
          class="inline-flex min-h-8 items-center gap-1.5 self-start rounded-4 bg-[var(--muelle-secondary-container)] px-3 text-sm font-medium text-[var(--muelle-on-secondary-container)]"
          data-testid="assistant-answered"
        >
          <span class="lucide-check size-4" aria-hidden="true" />
          {{ stripEmoji(message.answered) }}
        </p>
        <div
          v-else-if="view(message).choices.length"
          class="flex flex-wrap gap-2"
        >
          <button
            v-for="choice in view(message).choices"
            :key="choice.data"
            type="button"
            class="press min-h-11 rounded-full bg-surface-gray-2 px-4 text-sm font-medium text-ink-gray-8"
            data-testid="assistant-choice"
            @click="choose(message, choice)"
          >
            {{ choice.label }}
          </button>
        </div>
      </div>
    </template>
    <AssistantWork
      v-if="assistant.thinking"
      live
      :progress="stripEmoji(assistant.progress)"
    />
    <p v-if="assistant.error" role="alert" class="text-sm text-ink-red-7">
      {{ assistant.error }}
    </p>
    <span ref="end" aria-hidden="true" />
    <DecisionSheet
      v-if="editing.view"
      :mode="editing.view ? 'edit' : ''"
      :view="editing.view"
      :busy="editing.busy"
      :error="editing.error"
      @close="editing.view = null"
      @edit="saveEdit"
      @ask="askInstead"
    />
    <AddToBoard
      v-if="pinning"
      :open="Boolean(pinning)"
      :answer="pinning.answer"
      :title="view(pinning).chart?.title || ''"
      @update:open="(value) => !value && (pinning = null)"
      @added="$emit('navigate')"
    />
  </div>
</template>
<script setup>
import {
  computed,
  defineAsyncComponent,
  nextTick,
  onMounted,
  reactive,
  ref,
  watch,
} from 'vue'
import { call } from 'frappe-ui'
import ActionCard from './ActionCard.vue'
import {
  extractRollbackToken,
  stripRollbackTokenProse,
} from './powerCompilerCard'
import AssistantCanvasFile from './AssistantCanvasFile.vue'
import AssistantProse from './AssistantProse.vue'
import AssistantWork from './AssistantWork.vue'
import { stepsOf, work } from './assistantActivity'
import { chartOf } from './assistantChart'
import {
  canvas,
  canvasByAnswer,
  loadCanvas,
  openInCanvas,
} from './assistantCanvas'
import {
  sessions,
  settledLine,
  showView,
  undoSettle,
} from './assistantSessions'
import {
  firstRecordLink,
  isProgress,
  proseOf,
  splitButtons,
  stripEmoji,
  visibleMessages,
  withoutLink,
} from './assistantText'
import { cardOf, leadOf } from './decisionCardState'
import { useSwipeDeck } from '@/components/ui/swipe.js'
import { cardView, deckIdOf } from '@/vendor/muelle-shell/contracts'
import { decidirArgs, mesaApi, refusalOf } from '@/utils/decidir'
import { fileKind } from './assistantFiles'
import { readAloud, reading } from './readAloud'
import { clock } from './voiceNote'
import { openOutbox } from '@/composables/outbox'
import {
  assistant,
  choose,
  retry,
  retryAnswer,
  tap,
  waitingForMuelle,
} from './useAssistant'

// docked: the log scrolls itself; in the sheet the sheet's body scrolls.
const props = defineProps({ docked: { type: Boolean, default: false } })
// the newest answer offers its voice; one being read keeps its button to stop
const lastAnswer = computed(() =>
  assistant.messages.findLast((m) => m.role === 'bot' && !isProgress(m)),
)
const readable = (message) =>
  Boolean(
    assistant.status?.voice?.enabled &&
      message.text &&
      (message === lastAnswer.value || reading.id === message.id),
  )
// a sent file's icon (literal classes: one built at runtime is never generated)
const SENT_ICONS = {
  audio: 'lucide-file-audio-2',
  video: 'lucide-file-video-2',
  image: 'lucide-file-text',
  file: 'lucide-file-text',
}
// sent pictures the browser could not draw (a TIFF, a HEIC): shown as files
const unshown = reactive(new Set())
defineEmits(['navigate'])
// The charts library loads with the first answer that carries a chart.
const AssistantChart = defineAsyncComponent(
  () => import('./AssistantChart.vue'),
)
const AddToBoard = defineAsyncComponent(
  () => import('@/components/tableros/AddToBoard.vue'),
)
// A question about a document, drawn whole, loads with the first one.
const DecisionCard = defineAsyncComponent(() => import('./DecisionCard.vue'))
// A supplier list's bar loads with the first message that carries one.
const CatalogProgress = defineAsyncComponent(
  () => import('@/components/compras/CatalogProgress.vue'),
)
// The chart answer whose «Agregar a un tablero» sheet is open.
const pinning = ref(null)

const end = ref(null)

// What the log shows: no unreplayable answers, no progress lines, no outage
// line a later answer has made old news (visibleMessages).
// What waits on this device for signal comes last.
const shown = computed(() =>
  visibleMessages([...assistant.messages, ...waitingForMuelle.value]),
)
const empty = computed(
  () =>
    !shown.value.length &&
    assistant.loaded &&
    !assistant.thinking &&
    !assistant.error,
)
const hidden = computed(() => assistant.messages.some((m) => m.stale))
const settled = computed(() => settledLine(sessions.settled))

// Lienzo files under the answer they came with: the live link, or after a
// reload the first answer logged after the file was written.
const joined = computed(() => canvasByAnswer(assistant.messages, canvas.files))
function canvasOf(message) {
  return message.canvas || joined.value[message.id] || []
}
function openFile(file) {
  openInCanvas(file)
  showView('canvas')
}
watch(
  () => assistant.loaded,
  (loaded) => loaded && !canvas.loaded && loadCanvas(),
  { immediate: true },
)

// A reply's prose, its action cards, its plain choices and its chart, computed
// once per text. A report's text is its chart's values as a list, so a drawn
// report shows its totals, the chart, the findings and the values behind «Ver
// valores» instead (the Desk bubble's report card).
const views = new WeakMap()
function view(message) {
  const cached = views.get(message)
  if (cached) return cached
  // A decision card carries its own line, choices and actions: the message
  // shows only what heads it (the document the questions are about).
  const decision = cardOf(message)
  if (decision) {
    const out = {
      decision,
      cards: [],
      choices: [],
      progress: '',
      prose: leadOf(message).split('\n').map(stripEmoji).join('\n'),
      chart: null,
      insights: [],
      stats: [],
    }
    views.set(message, out)
    return out
  }
  const { cards, choices, progress } = splitButtons(message)
  const chart = chartOf(message.answer)
  const report = Boolean(chart && message.answer.spec)
  const out = {
    decision: null,
    cards,
    choices,
    progress,
    prose: report ? '' : proseOf(message, cards),
    chart,
    insights: report ? (message.answer.insights || []).map(String) : [],
    stats: report
      ? (message.answer.stats || []).filter((s) => s?.label && s.value != null)
      : [],
  }
  views.set(message, out)
  return out
}

// «Trabajó 9 s en 4 pasos» heads a turn's first answer once that turn has
// ended (its steps) or has a receipt (an answer read back from history).
const firstOfTurn = computed(() => {
  const out = new Map()
  for (const m of shown.value)
    if (m.role === 'bot' && m.turnId && !out.has(m.turnId)) out.set(m.turnId, m)
  return out
})
function workOf(message) {
  const id = message.turnId
  if (!id || firstOfTurn.value.get(id) !== message) return false
  if (message.usage || work.usage[id]) return true
  const turn = work.turns[id]
  return Boolean(turn && stepsOf(turn).ended)
}

// A list's bar shows once, under the newest message about that list.
const latestProgress = computed(() => {
  const out = {}
  for (const m of shown.value)
    if (m.role === 'bot' && view(m).progress) out[view(m).progress] = m
  return out
})

// A receipt's record link is its card's «Abrir»: the reply does not repeat
// it while that card is on screen, confirmed, with this link. Without the
// card (a reload whose history edited it away) the reply keeps its link.
const shownCards = computed(
  () =>
    new Set(
      shown.value.flatMap((m) =>
        m.role === 'bot' ? view(m).cards.map((c) => c.id) : [],
      ),
    ),
)
function prose(message) {
  const text = stripRollbackTokenProse(view(message).prose)
  const id = message.receiptOf
  if (!id || assistant.cards[id] !== 'confirmed' || !shownCards.value.has(id))
    return text
  const href = receipts.value[id]?.href
  return href && firstRecordLink(message.text)?.href === href
    ? withoutLink(text, href)
    : text
}

// The receipt of a confirmed card: the first record link of the reply after it,
// plus any 1-tap rollback token returned by `configurar_poder`.
const receipts = computed(() => {
  const out = {}
  for (const message of assistant.messages)
    if (message.receiptOf) {
      const link = firstRecordLink(message.text)
      const rollbackToken = extractRollbackToken(message.text)
      const prev = out[message.receiptOf] || {}
      if (link || rollbackToken || !out[message.receiptOf]) {
        out[message.receiptOf] = {
          ...prev,
          ...(link || {}),
          ...(rollbackToken ? { rollbackToken } : {}),
        }
      }
    }
  return out
})

const POWER_UNDO_API =
  'doco.docoutils.assistant.automation.poder_compilador_api.deshacer_poder_token'
const powerUndo = reactive({})

function cardRollbackToken(card) {
  return (
    extractRollbackToken(receipts.value[card?.id]) ||
    extractRollbackToken(card?.rollbackToken)
  )
}

function powerUndoStateFor(token) {
  return token ? powerUndo[token]?.state || '' : ''
}

function powerUndoErrorFor(token) {
  return token ? powerUndo[token]?.error || '' : ''
}

// Rollback tokens already attached to a confirmed ActionCard on screen so
// the receipt bubble underneath does not render a duplicate «Deshacer» pill.
const cardOwnedRollbackTokens = computed(() => {
  const owned = new Set()
  for (const id of shownCards.value) {
    if (assistant.cards[id] !== 'confirmed') continue
    const token = extractRollbackToken(receipts.value[id])
    if (token) owned.add(token)
  }
  return owned
})

function messageRollbackToken(message) {
  if (message.role !== 'bot') return ''
  const token = extractRollbackToken(message.text)
  if (!token) return ''
  if (
    message.receiptOf &&
    assistant.cards[message.receiptOf] === 'confirmed' &&
    shownCards.value.has(message.receiptOf)
  ) {
    return ''
  }
  if (cardOwnedRollbackTokens.value.has(token)) return ''
  return token
}

async function undoPowerToken(token) {
  if (!token) return
  if (
    powerUndo[token]?.state === 'undoing' ||
    powerUndo[token]?.state === 'undone'
  )
    return
  powerUndo[token] = { state: 'undoing', error: '' }
  try {
    await call(POWER_UNDO_API, { token })
    powerUndo[token] = { state: 'undone', error: '' }
  } catch (e) {
    powerUndo[token] = {
      state: '',
      error:
        refusalOf(e).message ||
        __('Could not undo. Try again.', null, 'Power compiler'),
    }
  }
}

function undoPowerCard({ token }) {
  return undoPowerToken(token)
}

// A card's main button. A finding's may be another card's door («Revisar y
// validar») or «Ya lo vi»: only an approval waits for its receipt. A card
// edited in place is decided through the door, as its new card.
function confirmCard(card) {
  const edited = edits[card.id]?.row
  if (edited) return decideEdited(card, edited)
  const data = card.confirm
  if (!card.finding || /^(agr|act):/.test(data)) return tap(data, card.id)
  return tap(data, data.startsWith('rda:') ? card.id : null)
}

// The thread's newest card that still waits: the only one that swipes, and
// only sideways (a vertical move scrolls the thread). Right taps it, left says no.
const newest = computed(() => {
  for (let i = shown.value.length - 1; i >= 0; i--) {
    const message = shown.value[i]
    if (message.role !== 'bot') continue
    const cards = view(message).cards
    if (!cards.length) continue
    const card = cards[cards.length - 1]
    return assistant.cards[card.id] ? '' : card.id
  }
  return ''
})
function newestCard() {
  for (const message of shown.value)
    for (const card of message.role === 'bot' ? view(message).cards : [])
      if (card.id === newest.value) return card
  return null
}
const swipe = useSwipeDeck({
  allowed: () => {
    const card = newestCard()
    return card ? { right: 'open', left: card.change ? 'open' : '' } : {}
  },
  lock: () => 'x',
  onCommit: (dir) => {
    const card = newestCard()
    if (!card) return
    if (dir === 'right') confirmCard(card)
    else if (card.change) tap(card.change, card.id)
  },
})

// «Cambiar» edits the card in place: its fields (the door's card, doco
// pendientes/mesa) in a sheet, prepared again as a new card. A card the door
// cannot edit is declined and the worker says what to change, as before.
const edits = reactive({})
const editing = reactive({ card: null, view: null, busy: false, error: '' })
const DecisionSheet = defineAsyncComponent(
  () => import('@/components/decidir/DecisionSheet.vue'),
)
async function change(card) {
  const id = edits[card.id]?.row?.id || deckIdOf(card.confirm)
  if (id) {
    try {
      const found = await mesaApi('una', { card: id })
      const row = found?.row
      if (row?.card?.editable?.length) {
        Object.assign(editing, {
          card,
          view: cardView(row, tr),
          busy: false,
          error: '',
        })
        return
      }
    } catch {
      // the door has no editable card for it: say what to change instead
    }
  }
  retype(card)
}
function retype(card) {
  if (card.change) tap(card.change, card.id)
  else assistant.cards = { ...assistant.cards, [card.id]: 'changed' }
  assistant.draft = `${__('Change it:')} `
  assistant.focus += 1
}
const tr = (text, args) => __(text, args)
async function saveEdit(cambios) {
  const card = editing.card
  editing.busy = true
  editing.error = ''
  try {
    const result = await mesaApi('editar', { card: editing.view.id, cambios })
    edits[card.id] = { row: result.row, receipt: null }
    editing.view = null
  } catch (e) {
    editing.error = refusalOf(e).message
  } finally {
    editing.busy = false
  }
}
function askInstead(text) {
  const card = editing.card
  editing.view = null
  retype(card)
  assistant.draft = text
}
async function decideEdited(card, row) {
  const face = cardView(row, tr)
  const option = face.primary?.key
  if (!option) return
  assistant.cards = { ...assistant.cards, [card.id]: 'sending' }
  try {
    const result = await mesaApi('decidir', decidirArgs(face, option))
    edits[card.id] = { row, receipt: { text: result?.recibo || __('Done') } }
    assistant.cards = { ...assistant.cards, [card.id]: 'confirmed' }
  } catch (e) {
    const why = refusalOf(e)
    if (why.row) edits[card.id] = { row: why.row, receipt: null }
    assistant.cards = { ...assistant.cards, [card.id]: undefined }
    assistant.error = why.message
  }
}

// While Muelle works, the status line stays in view. When an answer lands,
// it is read from its start: the question it answers at the top (Gemini,
// ChatGPT), not the end of a long answer with its beginning scrolled away.
const root = ref(null)
function follow() {
  nextTick(() => {
    const rows = root.value?.querySelectorAll?.('[data-role]') || []
    const last = rows[rows.length - 1]
    if (assistant.thinking || !last || last.dataset.role !== 'bot')
      return end.value?.scrollIntoView?.({ block: 'end' })
    const before = rows[rows.length - 2]
    const top = before?.dataset.role === 'user' ? before : last
    // The first question: the log from its top, so the «Las respuestas
    // anteriores…» line above it is read whole, not cut by the header.
    if (top !== rows[0]) return top.scrollIntoView?.({ block: 'start' })
    if (props.docked) root.value.scrollTop = 0
    else root.value.scrollIntoView?.({ block: 'start' })
  })
}
watch(() => [assistant.messages.length, assistant.thinking], follow)
// A refusal the composer raises (a file over the site's size, a video that
// could not be made smaller) is read where it shows: at the end of the log.
watch(
  () => assistant.error,
  (text) => {
    if (text) nextTick(() => end.value?.scrollIntoView?.({ block: 'end' }))
  },
)
onMounted(follow)
</script>
