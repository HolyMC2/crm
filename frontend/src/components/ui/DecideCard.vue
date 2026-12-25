<!-- Vendored from muelle/workspace/packages/ui@0.9.0 (8df5e9654f22). DO NOT EDIT: change the package, then run its scripts/vendor.mjs against this directory. -->
<template>
  <!-- One decision, big and visual (the deck) or compact (a chat card): what
       it is, its picture, the money, what the filled button does, and the
       ways out (Después, No, Pasar). The card draws a view the app built with
       @muelle/shell-contracts decision.ts (cardView, chatView); it decides
       nothing itself, it says what the person chose. Swiped when the deck
       hands it its gesture (useSwipeDeck). -->
  <article
    ref="root"
    class="ui-decide"
    :data-size="size"
    :data-state="state"
    :data-hint="hint || undefined"
    :aria-label="view.title || t('What to do')"
    :aria-busy="state === 'aplicando' ? 'true' : undefined"
    :style="swipe ? swipe.style.value : undefined"
    :class="{ 'ui-decide-grab': Boolean(gestures), 'ui-decide-lockx': lock === 'x' }"
    data-decide-card
    v-on="gestures || {}"
  >
    <span
      v-if="hint && hintLabel"
      class="ui-decide-hint"
      :data-dir="hint"
      :style="{ opacity: progress }"
      aria-hidden="true"
      >{{ hintLabel }}</span
    >
    <header v-if="size !== 'screen'" class="ui-decide-head">
      <span
        v-if="view.hero && view.hero.kind === 'initials' && view.hero.initials"
        class="ui-decide-disc"
        aria-hidden="true"
        >{{ view.hero.initials }}</span
      >
      <span class="ui-decide-source">{{ sourceText }}</span>
      <span v-if="age" class="ui-decide-age">{{ age }}</span>
      <span v-if="state === 'editada'" class="ui-decide-flag">{{ t('Edited') }}</span>
      <span v-if="view.rule" class="ui-decide-rule">
        <span class="lucide-shield-check ui-decide-icon" aria-hidden="true" />{{ view.rule }}
      </span>
    </header>

    <slot name="face">
      <div
        v-if="size !== 'compact' && bigHero"
        class="ui-decide-hero"
        :data-kind="view.hero.kind"
        @click="size === 'screen' && $emit('photo', view.hero.images)"
      >
        <img
          v-if="view.hero.kind === 'photo'"
          :src="view.hero.images[0]"
          alt=""
          loading="lazy"
          decoding="async"
          @error="broken.add(view.hero.images[0])"
        />
        <template v-else-if="view.hero.kind === 'collage'">
          <img
            v-for="image in view.hero.images.slice(0, 4)"
            :key="image"
            :src="image"
            alt=""
            loading="lazy"
            decoding="async"
          />
        </template>
        <span v-else-if="view.hero.kind === 'bars'" class="ui-decide-bars">
          <span
            v-for="(bar, i) in view.hero.bars"
            :key="i"
            :style="{ height: `${Math.max(6, (bar / maxBar) * 100)}%` }"
          />
        </span>
      </div>
    </slot>

    <p v-if="view.amount !== null && view.amount !== undefined" class="ui-decide-amount num" data-decide-amount>
      {{ moneyText(view.amount) }}
    </p>
    <p v-if="view.title" class="ui-decide-title" data-decide-title>{{ view.title }}</p>
    <!-- who it is about: the person, the last words of their chat -->
    <slot name="who" />
    <p v-if="reason" class="ui-decide-why" :class="{ 'ui-decide-clamp': !open }" data-decide-why>{{ reason }}</p>
    <button
      v-if="long && !view.moreLines"
      type="button"
      class="ui-decide-more press"
      :aria-expanded="String(open)"
      data-decide="more"
      @click="open = !open"
    >
      {{ open ? t('Less') : t('More') }}
    </button>
    <ul v-if="view.chips.length" class="ui-decide-chips">
      <li v-for="chip in view.chips" :key="chip">{{ chip }}</li>
    </ul>

    <div v-if="choices.length > 1 && live" class="ui-decide-options" role="radiogroup" :aria-label="t('What to do')">
      <button
        v-for="o in choices"
        :key="o.key"
        type="button"
        role="radio"
        class="ui-decide-option press"
        :aria-checked="o.key === lit?.key ? 'true' : 'false'"
        :data-recommended="o.recommended ? '' : undefined"
        @click="choose(o)"
      >
        <span v-if="o.recommended" class="lucide-sparkles ui-decide-icon" :title="t('Recommended')" aria-hidden="true" />
        {{ o.label }}
      </button>
    </div>

    <ul v-if="lines.length" class="ui-decide-lines" data-decide-lines>
      <li v-for="(line, i) in lines" :key="i">
        <img v-if="line.image" :src="line.image" alt="" loading="lazy" />
        <span class="ui-decide-line-label">{{ line.label }}</span>
        <span v-if="line.qty !== null" class="num">× {{ line.qty }}</span>
        <span v-if="line.rate !== null" class="num">{{ moneyText(line.rate) }}</span>
      </li>
      <li v-if="!open && view.moreLines">
        <button type="button" class="ui-decide-more press" @click="open = true">
          {{ t('{0} more', [view.moreLines]) }}
        </button>
      </li>
    </ul>

    <slot name="extra" />

    <!-- what happened, in place of the buttons -->
    <div v-if="state === 'espera' || state === 'firma'" class="ui-decide-state" role="status">
      <svg v-if="state === 'espera' && grace" class="ui-decide-ring" viewBox="0 0 36 36" aria-hidden="true">
        <circle cx="18" cy="18" r="15.5" />
        <circle cx="18" cy="18" r="15.5" :style="{ strokeDashoffset: ringOffset }" />
      </svg>
      <span class="ui-decide-state-text">
        {{
          state === 'firma'
            ? who
              ? t('Waiting for {0} to sign', [who])
              : t('Signature 1 of 2')
            : t('Goes ahead in {0} s', [secondsLeft])
        }}
      </span>
      <button type="button" class="ui-decide-text press" data-decide="undo" @click="$emit('undo')">
        {{ t('Undo') }}
      </button>
    </div>
    <div v-else-if="state === 'hecha' || state === 'no'" class="ui-decide-state" role="status">
      <span class="lucide-check ui-decide-icon" aria-hidden="true" />
      <span class="ui-decide-state-text">{{
        receipt?.text || (state === 'no' ? t('You said no') : t('Done'))
      }}</span>
      <span class="ui-decide-state-actions">
        <button v-if="receipt?.undo" type="button" class="ui-decide-text press" data-decide="undo" @click="$emit('undo')">
          {{ t('Undo') }}
        </button>
        <button
          v-if="receipt?.always"
          type="button"
          class="ui-decide-text press"
          data-decide="always"
          @click="$emit('always')"
        >
          {{ t('Always do it this way') }}
        </button>
        <button
          v-if="receipt?.to || receipt?.href"
          type="button"
          class="ui-decide-text press"
          data-decide="open"
          @click="$emit('open', receipt)"
        >
          {{ t('Open it') }}
        </button>
      </span>
    </div>
    <p v-else-if="state === 'pospuesta'" class="ui-decide-state" role="status">
      <span class="lucide-clock ui-decide-icon" aria-hidden="true" />{{ t('Comes back {0}', [when]) }}
    </p>
    <p v-else-if="state === 'pasada'" class="ui-decide-state" role="status">
      <span class="lucide-forward ui-decide-icon" aria-hidden="true" />{{ t('Passed to {0}', [who]) }}
    </p>
    <p v-else-if="state === 'decidida'" class="ui-decide-state" role="status">
      <span class="lucide-check-check ui-decide-icon" aria-hidden="true" />{{
        who ? t('Decided by {0}', [who]) : t('Already decided')
      }}
    </p>
    <div v-else-if="state === 'cambio'" class="ui-decide-changed" role="alert" data-decide-diff>
      <p class="ui-decide-state-text">{{ t('It changed') }}</p>
      <dl>
        <template v-for="change in diff" :key="change.label">
          <dt>{{ change.label }}</dt>
          <dd>
            <s v-if="change.before">{{ change.before }}</s>
            {{ change.after }}
          </dd>
        </template>
      </dl>
      <div v-if="size !== 'screen'" class="ui-decide-foot">
        <button type="button" class="ui-decide-tonal press" data-decide="later" @click="$emit('later')">
          {{ t('Later') }}
        </button>
        <button type="button" class="ui-decide-filled press" data-decide="apply-changed" @click="$emit('apply-changed')">
          {{ t('Apply like this') }}
        </button>
      </div>
    </div>
    <div v-else-if="blocked" class="ui-decide-blocked" role="note" data-decide-guard>
      <p>{{ blocked.message }}</p>
      <div v-if="blocked.actions?.length" class="ui-decide-foot">
        <button
          v-for="action in blocked.actions"
          :key="action.label"
          type="button"
          class="ui-decide-filled press"
          @click="$emit('guard', action)"
        >
          {{ action.label }}
        </button>
      </div>
    </div>

    <!-- the ways out: Después, No, the filled verb with its amount, Pasar -->
    <div v-else-if="live && size !== 'screen'" class="ui-decide-foot" :data-size="size">
      <template v-if="view.finding">
        <button
          v-if="view.mute"
          type="button"
          class="ui-decide-icon-button press"
          :aria-label="t('Do not tell me about this')"
          :title="t('Do not tell me about this')"
          data-decide="mute"
          :disabled="busy"
          @click="$emit('mute')"
        >
          <span class="lucide-bell-off ui-decide-icon" aria-hidden="true" />
        </button>
        <button
          v-if="view.discard"
          type="button"
          class="ui-decide-text press"
          data-decide="discard"
          :disabled="busy"
          @click="$emit('discard')"
        >
          {{ view.discardLabel || t('Discard') }}
        </button>
        <button
          v-if="view.later"
          type="button"
          class="ui-decide-tonal press"
          data-decide="later"
          :disabled="busy"
          @click="$emit('later')"
        >
          {{ t('Tomorrow') }}
        </button>
      </template>
      <template v-else>
        <button
          v-if="laterable"
          type="button"
          class="ui-decide-icon-button press"
          :aria-label="t('Later')"
          :title="t('Later')"
          aria-keyshortcuts="ArrowDown"
          data-decide="later"
          :disabled="busy"
          @click="$emit('later')"
        >
          <span class="lucide-clock ui-decide-icon" aria-hidden="true" />
        </button>
      <button
        v-if="passable"
        type="button"
        class="ui-decide-icon-button press"
        :aria-label="t('Pass to')"
        :title="t('Pass to')"
        data-decide="pass"
        :disabled="busy"
        @click="$emit('pass')"
      >
        <span class="lucide-forward ui-decide-icon" aria-hidden="true" />
      </button>
        <button
          v-if="view.negative"
          type="button"
          class="ui-decide-tonal press"
          aria-keyshortcuts="ArrowLeft"
          data-decide="no"
          :disabled="busy"
          @click="$emit('decide', view.negative)"
        >
          {{ view.negative.label || t('No') }}
        </button>
        <!-- the deck's card edits by its pencil; a chat card says «Cambiar» -->
        <button
          v-if="editable"
          type="button"
          :class="size === 'compact' ? 'ui-decide-tonal press' : 'ui-decide-icon-button press'"
          :aria-label="size === 'compact' ? undefined : t('Edit')"
          :title="size === 'compact' ? undefined : t('Edit')"
          aria-keyshortcuts="ArrowUp"
          data-decide="edit"
          :disabled="busy"
          @click="$emit('edit')"
        >
          <template v-if="size === 'compact'">{{ t('Change it') }}</template>
          <span v-else class="lucide-pencil ui-decide-icon" aria-hidden="true" />
        </button>
      </template>
      <button
        v-if="chosen"
        type="button"
        class="ui-decide-filled press"
        aria-keyshortcuts="ArrowRight"
        data-decide="yes"
        :disabled="busy"
        @click="$emit('decide', chosen)"
      >
        <span v-if="state === 'aplicando'" class="ui-decide-spin" aria-hidden="true" />
        {{ state === 'aplicando' ? t('Applying…') : verbText }}
      </button>
    </div>
  </article>
</template>
<script setup>
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { t } from './decideWords'

const props = defineProps({
  /** The card's view: decision.ts `cardView(row)` or `chatView(card)`. */
  view: { type: Object, required: true },
  /** 'full' (the deck), 'compact' (a chat card, a list's open row) or 'screen':
   *  what a card that fills the screen says, in a frame of the app's (its head,
   *  its tint while it is dragged) over a dock that holds its buttons. */
  size: { type: String, default: 'full' },
  /** decision.ts DecisionState: nueva, editada, aplicando, espera, hecha, no,
   *  pospuesta, pasada, firma, cambio, bloqueada, decidida. */
  state: { type: String, default: 'nueva' },
  /** v-model:option: the option the filled button applies (the recommended one at first). */
  option: { type: String, default: '' },
  /** hecha/no: { text, undo, always, to | href }. */
  receipt: { type: Object, default: null },
  /** cambio: decision.ts `cardDiff` rows. */
  diff: { type: Array, default: () => [] },
  /** espera: when it goes ahead (ms since the epoch) and the window's length (ms). */
  until: { type: Number, default: 0 },
  grace: { type: Number, default: 0 },
  /** firma: who signs second; pasada: to whom; decidida: who decided. */
  who: { type: String, default: '' },
  /** pospuesta: when it comes back, in the app's words. */
  when: { type: String, default: '' },
  /** «hace 2 h», in the app's words. */
  age: { type: String, default: '' },
  /** (amount, currency) → text; the record's own currency. */
  money: { type: Function, default: null },
  /** The deck's useSwipeDeck for the card on top; null: buttons only. */
  swipe: { type: Object, default: null },
  /** 'x': a card in a thread only goes sideways (up and down scroll it). */
  lock: { type: String, default: '' },
  /** Which ways out the card offers (decision.ts swipeMap: up edits, down puts off). */
  ways: { type: Object, default: null },
  /** «Pasar a»: the app can hand it to someone. */
  passable: { type: Boolean, default: false },
  busy: { type: Boolean, default: false },
})
const emit = defineEmits([
  'decide',
  'update:option',
  'later',
  'pass',
  'edit',
  'open',
  'undo',
  'always',
  'apply-changed',
  'guard',
  'mute',
  'discard',
  'photo',
])

const root = ref(null)
const open = ref(false)
const broken = reactive(new Set())

const gestures = computed(() => (props.swipe ? props.swipe.handlers : null))
const hint = computed(() => props.swipe?.state.hint || '')
const progress = computed(() => props.swipe?.state.progress || 0)
const hintLabel = computed(
  () =>
    ({
      right: chosen.value?.label,
      left: props.view.negative?.label || t('No'),
      up: t('Edit'),
      down: t('Later'),
    })[hint.value] || '',
)

const sourceText = computed(
  () =>
    props.view.sourceLabel ||
    (props.view.finding ? t('Muelle noticed') : t('Muelle proposes')),
)
const reason = computed(() => props.view.why || props.view.detail || '')
// a reason longer than its three lines opens in place
const long = computed(() => reason.value.length > 140 || reason.value.split('\n').length > 3)
const lines = computed(() => (open.value ? props.view.lines : props.view.visibleLines) || [])
const maxBar = computed(() => Math.max(1, ...(props.view.hero?.bars || [])))
// the big picture area is for a photo that loads, a collage or the bars; initials are a disc
const bigHero = computed(() => {
  const hero = props.view.hero
  if (!hero) return false
  if (hero.kind === 'photo') return !broken.has(hero.images[0])
  return hero.kind === 'collage' || hero.kind === 'bars'
})
const blocked = computed(() => {
  const guard = props.view.guard
  if (props.state !== 'bloqueada' && !guard) return null
  return {
    message: guard?.message || props.receipt?.text || '',
    actions: Array.isArray(guard?.actions) ? guard.actions : [],
  }
})
// The buttons show while the card waits for a decision.
const live = computed(() => ['nueva', 'editada', 'aplicando'].includes(props.state))

const choices = computed(() => (props.view.options || []).filter((o) => !o.negative))
const chosen = computed(
  () => choices.value.find((o) => o.key === props.option) || props.view.primary || choices.value[0] || null,
)
// On the card that fills the screen the button is far from the options: one that
// nobody recommended or picked is not shown as picked.
const lit = computed(() =>
  props.size !== 'screen' || props.option || chosen.value?.recommended ? chosen.value : null,
)
function choose(o) {
  emit('update:option', o.key)
}
const ways = computed(() => props.ways || { up: false, down: true })
const editable = computed(() => Boolean(ways.value.up))
const laterable = computed(() => Boolean(ways.value.down))

function moneyText(amount) {
  if (props.money) return props.money(amount, props.view.currency)
  const currency = props.view.currency
  const lang = (typeof document !== 'undefined' && document.documentElement.lang) || undefined
  try {
    return new Intl.NumberFormat(lang, currency ? { style: 'currency', currency } : { minimumFractionDigits: 2 }).format(
      amount,
    )
  } catch {
    return String(amount)
  }
}
// «Aplicar $1,250.00»: a «No» or a card without money says its verb alone.
const verbText = computed(() => {
  const o = chosen.value
  if (!o) return ''
  const amount = props.view.amount
  if (amount === null || amount === undefined || o.negative || props.size === 'compact') return o.label
  return `${o.label} ${moneyText(amount)}`
})

// espera: the ring empties until it goes ahead
const clock = ref(Date.now())
let timer = 0
watch(
  () => [props.state, props.until],
  ([state, until]) => {
    clearInterval(timer)
    timer = 0
    if (state === 'espera' && until) {
      clock.value = Date.now()
      timer = setInterval(() => {
        clock.value = Date.now()
        if (clock.value >= props.until) clearInterval(timer)
      }, 250)
    }
  },
  { immediate: true },
)
onBeforeUnmount(() => clearInterval(timer))
const left = computed(() => Math.max(0, props.until - clock.value))
const secondsLeft = computed(() => Math.ceil(left.value / 1000))
const RING = 2 * Math.PI * 15.5
const ringOffset = computed(() => (props.grace ? RING * (1 - left.value / props.grace) : 0))

defineExpose({ root })
</script>
<style scoped>
.ui-decide {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  border-radius: var(--muelle-shape-2xl, 28px);
  background: var(--muelle-surface-container-low);
  color: var(--muelle-ink-gray-9);
  padding: 1rem;
  box-shadow: var(--muelle-elevation-edge);
  overflow: hidden;
  user-select: none;
}
.ui-decide[data-size='compact'] {
  border-radius: var(--muelle-shape-xl, 20px);
  padding: 0.75rem;
  gap: 0.375rem;
  user-select: text;
}
/* The card that fills the screen: its app's frame paints the surface; big type
   first, then what lets the person decide, and the picture takes what is left. */
.ui-decide[data-size='screen'] {
  flex: 1 0 auto;
  gap: 0.75rem;
  overflow: visible;
  border-radius: 0;
  background: none;
  box-shadow: none;
  padding: 0;
}
.ui-decide[data-size='screen'] .ui-decide-amount {
  /* as large as the person's text asks, never wider than the card */
  font-size: min(2.875rem, 14vw);
  line-height: 1;
  font-weight: 680;
}
.ui-decide[data-size='screen'] .ui-decide-title {
  font-size: min(1.5625rem, 9vw);
  line-height: 1.16;
  font-weight: 620;
  font-stretch: 94%;
  letter-spacing: -0.01em;
  text-wrap: balance;
}
.ui-decide[data-size='screen'] .ui-decide-why {
  font-size: var(--muelle-text-base, 1rem);
}
.ui-decide[data-size='screen'] .ui-decide-option {
  min-height: 2.75rem;
  padding: 0 1rem;
}
.ui-decide[data-size='screen'] .ui-decide-lines {
  font-size: 0.9375rem;
}
.ui-decide[data-size='screen'] .ui-decide-hero {
  position: relative;
  order: 9;
  flex: 1 1 5.75rem;
  min-height: 5.75rem;
  aspect-ratio: auto;
  max-height: none;
  border-radius: var(--muelle-shape-xl, 20px);
  pointer-events: auto;
}
.ui-decide[data-size='screen'] .ui-decide-hero img {
  position: absolute;
  inset: 0;
  -webkit-user-drag: none;
}
.ui-decide[data-size='screen'] .ui-decide-hero[data-kind='collage'] img {
  position: static;
  min-height: 0;
}
.ui-decide-grab {
  touch-action: none;
  cursor: grab;
}
.ui-decide-grab.ui-decide-lockx {
  touch-action: pan-y;
}
/* a card that moves under the finger selects no text, compact or not */
.ui-decide.ui-decide-grab {
  user-select: none;
}
.ui-decide-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.375rem;
  font-size: var(--muelle-text-xs, 0.75rem);
  color: var(--muelle-on-surface-variant);
}
.ui-decide-source {
  font-weight: 600;
}
.ui-decide-flag,
.ui-decide-rule {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  border-radius: var(--muelle-shape-chip, 8px);
  background: var(--muelle-secondary-container);
  color: var(--muelle-on-secondary-container);
  padding: 0.125rem 0.5rem;
}
.ui-decide-rule {
  margin-left: auto;
}
.ui-decide-icon {
  display: inline-block;
  width: 1rem;
  height: 1rem;
  flex: none;
}
.ui-decide-hero {
  display: grid;
  aspect-ratio: 16 / 10;
  max-height: 14rem;
  border-radius: var(--muelle-shape-lg, 16px);
  background: var(--muelle-surface-container-high);
  overflow: hidden;
  place-items: center;
  pointer-events: none;
}
.ui-decide-hero img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.ui-decide-hero[data-kind='collage'] {
  grid-template-columns: 1fr 1fr;
  grid-template-rows: 1fr 1fr;
  gap: 2px;
}
.ui-decide-disc {
  display: grid;
  place-items: center;
  width: 2rem;
  height: 2rem;
  flex: none;
  border-radius: 9999px;
  background: var(--muelle-surface-container-highest);
  color: var(--muelle-ink-gray-7);
  font-size: var(--muelle-text-xs, 0.75rem);
  font-weight: 600;
}
.ui-decide-bars {
  display: flex;
  align-items: flex-end;
  gap: 4px;
  width: 80%;
  height: 70%;
}
.ui-decide-bars span {
  flex: 1;
  max-width: 24px;
  border-radius: 4px 4px 0 0;
  background: var(--muelle-outline-gray-4);
}
.ui-decide-amount {
  font-size: 2.5rem;
  line-height: 1.05;
  font-weight: 600;
  letter-spacing: -0.02em;
}
.ui-decide[data-size='compact'] .ui-decide-amount {
  font-size: 1.5rem;
}
.ui-decide-title {
  font-size: var(--muelle-text-lg, 1.125rem);
  line-height: 1.3;
  font-weight: 600;
  overflow-wrap: anywhere;
  white-space: pre-line;
}
.ui-decide[data-size='compact'] .ui-decide-title {
  font-size: var(--muelle-text-base, 1rem);
  font-weight: 500;
}
.ui-decide-why {
  font-size: var(--muelle-text-sm, 0.875rem);
  color: var(--muelle-on-surface-variant);
  white-space: pre-line;
  overflow-wrap: anywhere;
}
.ui-decide-clamp {
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.ui-decide-chips,
.ui-decide-options {
  display: flex;
  flex-wrap: wrap;
  gap: 0.375rem;
  list-style: none;
  margin: 0;
  padding: 0;
}
.ui-decide-chips li {
  border-radius: var(--muelle-shape-chip, 8px);
  background: var(--muelle-surface-container-high);
  color: var(--muelle-ink-gray-8);
  padding: 0.25rem 0.625rem;
  font-size: var(--muelle-text-sm, 0.875rem);
}
.ui-decide-option {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  min-height: 2rem;
  border: 1px solid var(--muelle-outline-gray-2);
  border-radius: var(--muelle-shape-chip, 8px);
  background: transparent;
  color: var(--muelle-ink-gray-8);
  padding: 0 0.75rem;
  font-size: var(--muelle-text-sm, 0.875rem);
}
.ui-decide-option[aria-checked='true'] {
  border-color: transparent;
  background: var(--muelle-secondary-container);
  color: var(--muelle-on-secondary-container);
}
.ui-decide-lines {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  list-style: none;
  margin: 0;
  padding: 0;
  font-size: var(--muelle-text-sm, 0.875rem);
}
.ui-decide-lines li {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  min-height: 1.75rem;
}
.ui-decide-lines img {
  width: 1.75rem;
  height: 1.75rem;
  border-radius: var(--muelle-shape-sm, 8px);
  object-fit: cover;
}
.ui-decide-line-label {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}
.ui-decide-more,
.ui-decide-text {
  min-height: 2.75rem;
  border: 0;
  border-radius: 9999px;
  background: transparent;
  color: var(--muelle-ink-gray-8);
  padding: 0 0.75rem;
  font-weight: 500;
  font-size: var(--muelle-text-sm, 0.875rem);
}
.ui-decide-more {
  align-self: flex-start;
  min-height: 2rem;
  padding: 0;
  color: var(--muelle-on-surface-variant);
}
.ui-decide-foot {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 0.5rem;
  margin-top: 0.25rem;
}
/* A screen lying down is shorter than the card: its buttons stay on the screen's
   edge and the text goes by under them. `clip`, since `hidden` would make the
   card their scroller. The deck locks its gesture to 'x' there, so a finger on
   the card scrolls the page. */
@media (max-height: 560px) {
  .ui-decide[data-size='full'] {
    overflow: clip;
  }
  .ui-decide-foot[data-size='full'] {
    position: sticky;
    bottom: 0;
    z-index: 1;
    margin: 0 -1rem -1rem;
    padding: 0.5rem 1rem;
    background: inherit;
  }
}

.ui-decide-filled,
.ui-decide-tonal,
.ui-decide-icon-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.375rem;
  min-height: 2.75rem;
  border: 0;
  border-radius: 9999px;
  font-weight: 500;
  font-size: var(--muelle-text-sm, 0.875rem);
}
.ui-decide-filled {
  background: var(--muelle-accent);
  color: var(--muelle-accent-ink);
  padding: 0 1.25rem;
}
/* the filled verb takes the rest of the row; on a narrow card it gets a row of its own */
.ui-decide-foot[data-size='full'] .ui-decide-filled {
  flex: 1 0 7rem;
  min-height: 3rem;
  font-size: var(--muelle-text-base, 1rem);
}
.ui-decide-tonal {
  background: var(--muelle-secondary-container);
  color: var(--muelle-on-secondary-container);
  padding: 0 1rem;
}
.ui-decide-icon-button {
  width: 2.75rem;
  flex: none;
  background: var(--muelle-surface-container-high);
  color: var(--muelle-ink-gray-8);
}
.ui-decide-filled:disabled,
.ui-decide-tonal:disabled,
.ui-decide-icon-button:disabled,
.ui-decide-text:disabled {
  opacity: 0.5;
}
.ui-decide-state {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
  min-height: 2.75rem;
  border-radius: var(--muelle-shape-lg, 16px);
  background: var(--muelle-surface-container);
  color: var(--muelle-ink-gray-8);
  padding: 0.25rem 0.25rem 0.25rem 0.75rem;
  font-size: var(--muelle-text-sm, 0.875rem);
}
.ui-decide-state-text {
  flex: 1;
  min-width: 0;
}
.ui-decide-state-actions {
  display: flex;
  flex-wrap: wrap;
}
.ui-decide-ring {
  width: 1.75rem;
  height: 1.75rem;
  transform: rotate(-90deg);
}
.ui-decide-ring circle {
  fill: none;
  stroke-width: 3;
  stroke: var(--muelle-outline-gray-2);
}
.ui-decide-ring circle + circle {
  stroke: var(--muelle-accent);
  stroke-dasharray: 97.39;
  stroke-linecap: round;
  transition: stroke-dashoffset 250ms linear;
}
.ui-decide-changed,
.ui-decide-blocked {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  border-radius: var(--muelle-shape-lg, 16px);
  background: var(--muelle-status-orange-bg);
  color: var(--muelle-status-orange-ink);
  padding: 0.75rem;
  font-size: var(--muelle-text-sm, 0.875rem);
}
.ui-decide-changed dl {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 0.25rem 0.75rem;
  margin: 0;
}
.ui-decide-changed dt {
  font-weight: 600;
}
.ui-decide-changed dd {
  margin: 0;
  overflow-wrap: anywhere;
}
.ui-decide-changed s {
  opacity: 0.8;
  margin-right: 0.25rem;
}
.ui-decide-hint {
  position: absolute;
  top: 1rem;
  z-index: 1;
  border-radius: 9999px;
  padding: 0.25rem 0.75rem;
  font-weight: 600;
  font-size: var(--muelle-text-sm, 0.875rem);
  pointer-events: none;
  background: var(--muelle-inverse-surface);
  color: var(--muelle-inverse-on-surface);
}
.ui-decide-hint[data-dir='right'] {
  left: 1rem;
  background: var(--muelle-accent);
  color: var(--muelle-accent-ink);
}
.ui-decide-hint[data-dir='left'] {
  right: 1rem;
}
.ui-decide-hint[data-dir='up'],
.ui-decide-hint[data-dir='down'] {
  left: 50%;
  transform: translateX(-50%);
}
.ui-decide-spin {
  width: 1rem;
  height: 1rem;
  border-radius: 9999px;
  border: 2px solid currentColor;
  border-right-color: transparent;
  animation: ui-decide-spin 700ms linear infinite;
}
@keyframes ui-decide-spin {
  to {
    transform: rotate(360deg);
  }
}
@media (prefers-reduced-motion: reduce) {
  .ui-decide-spin {
    animation: none;
  }
  .ui-decide-ring circle + circle {
    transition: none;
  }
}
</style>
