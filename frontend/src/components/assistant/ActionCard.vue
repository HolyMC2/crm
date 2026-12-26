<template>
  <!-- An action the assistant proposes, drawn as the deck's card, compact
       (kit DecideCard over decision.ts chatView): what it is, its buttons
       («No», «Cambiar» to edit it in place, the filled tap), a finding's
       «Mañana» and «No me avises». Nothing changes until the worker taps;
       after that the card is its receipt with «Abrir». The newest card of a
       thread also swipes sideways (`swipe`); older ones are buttons. -->
  <div :aria-label="__('Proposed action')" data-testid="assistant-card">
    <DecideCard
      size="compact"
      :view="face"
      :state="shown.state"
      :receipt="shown.receipt"
      :swipe="swipe"
      lock="x"
      :ways="{ up: Boolean(card.change || editable), down: false }"
      :busy="state === 'sending'"
      @decide="(o) => (o.negative ? $emit('no', card) : $emit('confirm', card))"
      @edit="$emit('change', card)"
      @later="$emit('later', card)"
      @mute="$emit('mute', card)"
      @discard="$emit('discard', card)"
      @open="open"
      @undo="onUndo"
    >
      <template v-if="powerPreview" #extra>
        <PowerCompilerPreview
          :preview="powerPreview"
          @open-link="openPowerLink"
        />
      </template>
    </DecideCard>
    <p
      v-if="undoError"
      role="alert"
      class="mt-2 text-sm text-ink-red-7"
      data-testid="assistant-card-undo-error"
    >
      {{ undoError }}
    </p>
    <p
      v-if="state === 'failed'"
      role="alert"
      class="mt-2 text-sm text-ink-red-7"
    >
      {{ __('It was not applied. Try again.') }}
    </p>
  </div>
</template>
<script setup>
import { computed, getCurrentInstance } from 'vue'
import DecideCard from '@/components/ui/DecideCard.vue'
import { cardView, chatView } from '@/vendor/muelle-shell/contracts'
import PowerCompilerPreview from './PowerCompilerPreview.vue'
import { extractRollbackToken, parsePowerPreview } from './powerCompilerCard'

const props = defineProps({
  card: { type: Object, required: true },
  /** undefined | 'sending' | 'confirmed' | 'changed' | 'failed' (the tap did not reach doco: try again) | 'notApplied' (approved, and the write failed: the reply under it says why) */
  state: { type: String, default: '' },
  /** The receipt's record link ({ to }), once the reply arrives, or the door's receipt ({ text }) of a card decided after an edit. */
  receipt: { type: Object, default: null },
  /** The card as the door has it after «Cambiar» (doco mesa.editar): drawn instead. */
  edited: { type: Object, default: null },
  /** The card's edit in place is offered (its door card has fields). */
  editable: { type: Boolean, default: false },
  /** useSwipeDeck of the thread's newest card; null: buttons only. */
  swipe: { type: Object, default: null },
  /** '' | 'undoing' | 'undone' for 1-tap rollback on applied power cards. */
  undoState: { type: String, default: '' },
  /** Error text when 1-tap undo fails. */
  undoError: { type: String, default: '' },
})
const emit = defineEmits([
  'confirm',
  'no',
  'change',
  'later',
  'mute',
  'discard',
  'navigate',
  'undo',
])
// the app's router when there is one (a card drawn in a test has none)
const router = getCurrentInstance()?.appContext.config.globalProperties.$router
const tr = (text, args) => __(text, args)

const powerPreview = computed(() => parsePowerPreview(props.card))
const rollbackToken = computed(
  () =>
    extractRollbackToken(props.receipt) ||
    extractRollbackToken(props.card?.rollbackToken),
)

const face = computed(() => {
  const view = chatView(props.card, tr)
  if (!props.edited) {
    if (!powerPreview.value) return view
    // Power Compiler preview renders structured items in #extra, avoiding raw duplicate lines.
    return {
      ...view,
      title: powerPreview.value.summary || view.title,
      why: '',
      detail: '',
    }
  }
  // the edited card's words and figures, the chat's own taps
  const now = cardView(props.edited, tr)
  return {
    ...view,
    title: now.title,
    why: now.why,
    amount: now.amount,
    currency: now.currency,
    lines: now.lines,
    visibleLines: now.visibleLines,
    moreLines: now.moreLines,
  }
})

const shown = computed(() => {
  switch (props.state) {
    case 'sending':
      return { state: 'aplicando', receipt: null }
    case 'confirmed': {
      const canUndo =
        props.undoState !== 'undone' &&
        props.undoState !== 'undoing' &&
        Boolean(props.receipt?.undo || rollbackToken.value)
      const receiptText =
        props.undoState === 'undone'
          ? __('Undone', null, 'Power compiler')
          : props.undoState === 'undoing'
            ? __('Undoing…', null, 'Power compiler')
            : props.receipt?.text ||
              (props.receipt ? __('Done') : __('Confirmed, saving…'))
      return {
        state: 'hecha',
        receipt: {
          text: receiptText,
          to: props.receipt?.to || '',
          undo: canUndo,
        },
      }
    }
    case 'changed':
      return {
        state: 'no',
        receipt: {
          text:
            props.card.later || props.card.mute
              ? __('Noted.')
              : __('Not applied.'),
        },
      }
    case 'notApplied':
      return {
        state: 'bloqueada',
        receipt: { text: __('Not applied', null, 'Assistant card') },
      }
    default:
      return { state: props.edited ? 'editada' : 'nueva', receipt: null }
  }
})

function open(receipt) {
  if (!receipt?.to) return
  emit('navigate')
  router?.push(receipt.to)
}

function openPowerLink(link) {
  if (!link?.to) return
  emit('navigate')
  router?.push(link.to)
}

function onUndo() {
  emit('undo', { card: props.card, token: rollbackToken.value })
}
</script>
