<!-- Vendored from muelle/workspace/packages/ui@0.9.0 (8df5e9654f22). DO NOT EDIT: change the package, then run its scripts/vendor.mjs against this directory. -->
<template>
  <!-- The one sheet for bounded tasks (Shell SPEC §2.2.3, Material bottom
       sheet): drag handle, title, scrim; back, swipe down, Esc or the scrim
       close it. It opens at about 60% of the screen and drags (or taps on the
       handle) up to full height when its content is longer; with the keyboard
       up it takes what is left. Actions sit at the bottom, in thumb reach. On
       wider screens it is a centred dialog.
       Sheet and dialog are one step of tone (container-low) with 28 px
       corners; what a page fills inside sits a step higher (shell.css).
       With v-model:fullscreen it also fills the screen: on a phone the handle
       always offers it, in the dialog a button beside the close does, and
       the content keeps a readable column.
       It moves as one thing (glide.js): it grows and shrinks from the size it
       had when its content changes, its foot in place, and a finger catches it
       wherever it is, on its way up or down. -->
  <DialogRoot :open="open" @update:open="setOpen">
    <DialogPortal>
      <DialogOverlay
        ref="scrim"
        class="ui-sheet-scrim ui-scrim fixed inset-0 z-50"
        :data-gone="gone || undefined"
      />
      <DialogContent
        :class="[
          'ui-sheet-surface z-50 flex flex-col text-ink-gray-9 shadow-xl focus:outline-none',
          phone
            ? [
                'ui-sheet fixed inset-x-0 bottom-0 mx-auto w-full transform-gpu',
                full
                  ? 'h-[100dvh] pt-[env(safe-area-inset-top)]'
                  : [
                      'max-w-2xl rounded-t-8',
                      expanded ? 'h-[96dvh]' : 'max-h-[60dvh]',
                    ],
              ]
            : full
              ? 'ui-dialog fixed inset-0'
              : 'ui-dialog fixed left-1/2 top-1/2 max-h-[85dvh] w-[min(32rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-8',
        ]"
        v-bind="subtitle ? {} : { 'aria-describedby': undefined }"
        data-ui-sheet
        :data-shell-layer="layer || undefined"
        :data-expanded="expanded || undefined"
        :data-fullscreen="full || undefined"
        :data-leaving="leaving || undefined"
        :data-gone="gone || undefined"
        @pointerdown="grab"
        @pointermove="pull"
        @pointerup="letGo"
        @pointercancel="letGo"
        @escape-key-down="onDismissAttempt"
        @interact-outside="onDismissAttempt"
        @open-auto-focus="focusSheet"
      >
        <div
          ref="handle"
          :class="phone ? 'touch-none select-none' : ''"
          class="flex-none"
        >
          <div v-if="phone" class="flex justify-center pt-1">
            <!-- The handle is also a button: tap to expand or shrink. -->
            <button
              v-if="canExpand"
              type="button"
              class="flex h-6 w-16 items-center justify-center"
              :aria-label="handleLabel"
              :title="fullscreenable ? handleLabel : undefined"
              :aria-expanded="String(expanded)"
              data-ui-sheet-handle
              @click="setExpanded(!expanded)"
            >
              <span class="h-1 w-8 rounded-full bg-[var(--muelle-outline)] opacity-50" />
            </button>
            <span v-else class="flex h-6 w-16 items-center justify-center">
              <span class="h-1 w-8 rounded-full bg-[var(--muelle-outline)] opacity-50" />
            </span>
          </div>
          <div
            v-if="title || !phone"
            class="flex items-start gap-2 px-5"
            :class="phone ? 'pb-2' : 'pb-2 pt-4'"
          >
            <div class="min-w-0 flex-1">
              <DialogTitle
                class="break-words text-[1.375rem] font-semibold leading-7 [text-wrap:balance] max-[359px]:text-2xl"
                :class="title ? '' : 'sr-only'"
              >
                {{ title || ariaLabel || t('Options') }}
              </DialogTitle>
              <DialogDescription
                v-if="subtitle"
                class="pt-0.5 text-sm text-ink-gray-6"
              >
                {{ subtitle }}
              </DialogDescription>
            </div>
            <button
              v-if="!phone && fullscreenable"
              type="button"
              class="press -mt-1 flex size-11 flex-none items-center justify-center rounded-full text-ink-gray-7"
              :class="dismissible ? '' : '-mr-2'"
              :aria-label="fullscreenLabel"
              :title="fullscreenLabel"
              :aria-pressed="String(full)"
              data-ui-sheet-fullscreen
              @click="emit('update:fullscreen', !full)"
            >
              <span
                :class="full ? 'lucide-minimize-2' : 'lucide-maximize-2'"
                class="size-5"
                aria-hidden="true"
              />
            </button>
            <DialogClose
              v-if="!phone && dismissible"
              class="press -mr-2 -mt-1 flex size-11 flex-none items-center justify-center rounded-full text-ink-gray-7"
              :aria-label="t('Close')"
            >
              <span class="lucide-x size-5" aria-hidden="true" />
            </DialogClose>
          </div>
        </div>
        <DialogTitle v-if="!title && phone" class="sr-only">
          {{ ariaLabel || t('Options') }}
        </DialogTitle>
        <!-- Fixed under the title, outside the drag area (a chip, a search field). -->
        <div
          v-if="$slots.header"
          class="flex-none px-5 pb-2"
          :class="column"
          data-ui-sheet-header
        >
          <slot name="header" />
        </div>
        <div
          ref="body"
          class="min-h-0 flex-1 overflow-y-auto overscroll-contain"
          :class="flush ? '' : 'px-5 pb-4'"
          data-ui-sheet-body
        >
          <div ref="content" :class="column">
            <slot />
          </div>
        </div>
        <!-- Full width, stacked (a row on a short screen): the primary action last,
             nearest the thumb. -->
        <div
          v-if="$slots.actions"
          class="grid flex-none gap-2 px-5 pt-2"
          :class="[
            phone ? 'pb-[max(0.75rem,env(safe-area-inset-bottom))]' : 'pb-4',
            column,
          ]"
          data-ui-sheet-actions
        >
          <slot name="actions" />
        </div>
        <!-- Fixed at the bottom, unstyled: a composer or a custom bar. -->
        <div
          v-else-if="$slots.footer"
          class="flex-none"
          :class="[phone ? 'pb-[env(safe-area-inset-bottom)]' : '', column]"
          data-ui-sheet-footer
        >
          <slot name="footer" />
        </div>
        <div
          v-else-if="phone"
          class="h-[env(safe-area-inset-bottom)] flex-none"
        />
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
<script setup>
import { t } from './host'
import {
  computed,
  nextTick,
  onBeforeUnmount,
  provide,
  ref,
  watch,
} from 'vue'
import {
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogOverlay,
  DialogPortal,
  DialogRoot,
  DialogTitle,
} from 'reka-ui'
import { useRouter } from 'vue-router'
import { createGlide, still } from './glide'
import { isMobile } from './host'
import { closeSheet, installSheetHistory, openSheet } from './sheetHistory'
import { releaseVelocity, SHEET_ROOM, SPRINGS } from './swipe'

const props = defineProps({
  open: { type: Boolean, default: false },
  title: { type: String, default: '' },
  subtitle: { type: String, default: '' },
  /** The sheet's name for screen readers when it shows no title. */
  ariaLabel: { type: String, default: '' },
  /** false: only the sheet's own actions close it (an unsaved form). */
  dismissible: { type: Boolean, default: true },
  /** No side padding in the body: for lists of full-width rows. */
  flush: { type: Boolean, default: false },
  /** The shell's layer name (data-shell-layer): the shortcuts and the keys skip it. */
  layer: { type: String, default: '' },
  /** v-model:fullscreen. null (left out): the sheet offers no full screen. */
  fullscreen: { type: Boolean, default: null },
})
const emit = defineEmits(['update:open', 'update:fullscreen', 'closed'])

const phone = isMobile
const scrim = ref(null)
const handle = ref(null)
const body = ref(null)
const content = ref(null)
const expanded = ref(false)
const expandable = ref(false)
// A drag threw it down: it is on its way out, then out of sight.
const leaving = ref(false)
const gone = ref(false)

// ── full screen: the phone's expanded sheet, or the dialog grown to the screen
const fullscreenable = computed(() => props.fullscreen !== null)
const canExpand = computed(() => fullscreenable.value || expandable.value)
const full = computed(() => fullscreenable.value && Boolean(props.fullscreen))
// A dialog that fills a wide screen keeps its content to a readable column.
const column = computed(() =>
  full.value && !phone.value ? 'mx-auto w-full max-w-3xl' : '',
)
const fullscreenLabel = computed(() =>
  full.value ? t('Exit full screen') : t('Full screen'),
)
const handleLabel = computed(() => {
  if (fullscreenable.value) return fullscreenLabel.value
  return expanded.value
    ? t('Collapse', null, 'Bottom sheet')
    : t('Expand', null, 'Bottom sheet')
})
// On a phone full screen is the expanded sheet; the parent keeps the choice.
function setExpanded(value) {
  expanded.value = value
  if (fullscreenable.value && value !== full.value)
    emit('update:fullscreen', value)
}
watch(full, (value) => {
  if (props.open) expanded.value = value
})

// Focus the sheet itself, so a screen reader announces it, without
// opening the keyboard on its first field.
function focusSheet(event) {
  event.preventDefault()
  event.target?.focus?.({ preventScroll: true })
}
function setOpen(value) {
  if (!value && !props.dismissible) return
  emit('update:open', value)
}
function onDismissAttempt(event) {
  if (!props.dismissible) event.preventDefault()
}

// ── expand: only when the content is longer than the 60% sheet ───────────
let resize = null
function measure() {
  const el = body.value
  if (!el) return
  expandable.value = expanded.value || el.scrollHeight > el.clientHeight + 4
}
watch(
  () => props.open,
  async (open, was) => {
    resize?.disconnect()
    resize = null
    if (!open) {
      expanded.value = false
      if (was) emit('closed')
      return
    }
    expanded.value = full.value
    await nextTick()
    measure()
    if (typeof ResizeObserver !== 'undefined' && content.value) {
      resize = new ResizeObserver(measure)
      resize.observe(content.value)
    }
  },
  { immediate: true },
)

// ── back closes the sheet: one history entry while it is open ──────────
// sheetHistory keeps the entries of every open sheet in order and keeps
// vue-router out of it (see sheetHistory.js).
installSheetHistory(useRouter())
const token = `ui-sheet-${Math.random().toString(36).slice(2)}`
let registered = false
watch(
  () => props.open,
  (open) => {
    if (open && !registered) {
      registered = true
      openSheet(token, onHistoryClose)
    } else if (!open && registered) {
      registered = false
      closeSheet(token)
    }
  },
  { immediate: true },
)
// Back closes it, unless it guards unsaved input; leaving the page always does.
function onHistoryClose(reason) {
  registered = false
  if (!props.open) return
  if (reason === 'back' && !props.dismissible) {
    registered = true
    openSheet(token, onHistoryClose)
  } else emit('update:open', false)
}
onBeforeUnmount(() => {
  resize?.disconnect()
  rest()
  if (registered) closeSheet(token)
  registered = false
})

// Where it is: two lengths added up.
// `place`: px under its own place, for the finger, the way in and the way out
// (phone). `growth`: px its content grew by that it has not covered yet; it
// shows at the size it had and goes to the new one, its foot staying put.
const place = createGlide()
const growth = createGlide()
let surface = null
let shown = false // some frame has drawn it
let tall = 0 // its height at the last look
let screen = ''
let corners = ''
let sizes = null
let changes = null
const screenNow = () =>
  `${window.innerWidth} ${window.innerHeight} ${!phone.value && full.value}`

// What follows them: the sheet, its scrim, and its foot.
function follow() {
  place.bind(surface, (v) => ({ y: v }))
  const dim = scrim.value?.$el ?? scrim.value
  if (phone.value && dim?.style)
    place.bind(dim, (v) => ({
      opacity: 1 - Math.max(0, v) / Math.max(1, tall),
    }))
}
function followGrowth() {
  growth.bind(surface, (v) =>
    phone.value
      ? { y: v }
      : { y: v / 2, bottom: v, round: corners },
  )
  const foot = surface.querySelector(
    ':scope > [data-ui-sheet-actions], :scope > [data-ui-sheet-footer]',
  )
  if (foot) growth.bind(foot, (v) => ({ y: -v }))
  surface.toggleAttribute('data-growing', true)
}
const settleGrowth = () => {
  growth.end()
  surface?.removeAttribute('data-growing')
}
function grown() {
  const [was, seen] = [tall, screen]
  tall = surface.offsetHeight
  screen = screenNow()
  // The keyboard, a turned phone, full screen: it follows the screen at once.
  if (!was || seen !== screen || still()) return settleGrowth()
  if (Math.abs(tall - was) < 1) return
  // What it opens with was a moment late: that is its size, not a change.
  if (!shown) return rise(tall)
  growth.shift(tall - was)
  if (Math.abs(growth.to) < 0.5 && !growth.moving) return settleGrowth()
  followGrowth()
  growth.go({ to: 0, done: settleGrowth })
}
watch([expanded, full], () => surface && grown(), { flush: 'post' })
// A panel inside folds and will take `px` of the sheet with it.
provide(SHEET_ROOM, {
  give(px) {
    if (!surface || still()) return
    followGrowth()
    growth.go({ to: growth.to + px })
  },
})

let kept = 0
function rest() {
  clearTimeout(kept)
  sizes?.disconnect()
  changes?.disconnect()
  sizes = changes = null
  place.end()
  growth.end()
  surface = null
}
// The way in, from the foot of the screen or from where a reopened one is.
function rise(from) {
  leaving.value = gone.value = false
  if (phone.value)
    place.go({ from, to: 0, velocity: 0, spring: SPRINGS.next })
}
watch(
  handle,
  (el) => {
    rest()
    surface = el?.closest('[data-ui-sheet]') || null
    if (!surface) return
    tall = surface.offsetHeight
    screen = screenNow()
    corners = getComputedStyle(surface).borderRadius
    // Not a listener of Vue's: it stamps the click for every later one, and a
    // button drawn in that same millisecond would then ignore it.
    surface.addEventListener('click', afterDrag, true)
    follow()
    rise(tall)
    shown = false
    requestAnimationFrame(() => (shown = true))
    // Its content changed: seen before the next frame, so none shows it at a
    // size it jumped to. A picture or a font that arrives has no such notice.
    changes = new MutationObserver(grown)
    changes.observe(surface, {
      childList: true,
      characterData: true,
      subtree: true,
    })
    if (typeof ResizeObserver === 'undefined') return
    sizes = new ResizeObserver(grown)
    sizes.observe(surface, { box: 'border-box' })
  },
  { flush: 'post' },
)
watch(
  () => props.open,
  (open) => {
    if (!surface || !phone.value) return
    if (!open) {
      // The way out is CSS (reka keeps it on screen for it), from here.
      if (!gone.value) place.set(place.value)
      return
    }
    // Reopened while it was leaving: the same sheet, back up from where it is.
    const { bottom } = surface.getBoundingClientRect()
    const low = Math.max(0, bottom - window.innerHeight - growth.value)
    void nextTick(() => surface && rise(low))
  },
)

// The drag, on the handle and the title: up expands, down shrinks or closes.
const CLOSE_RATIO = 0.25
const FLICK = 0.5 // px per ms
const MOVE = 48 // px to expand or shrink
const FLICK_MIN = 16 // px a flick must travel (a tap jitters a few)
const SLOP = 6 // px before a press is a drag
const KEPT_MS = 300 // after it, a sheet still open was meant to stay
let finger = null
let samples = []
let quiet = 0 // until then a click is the end of a drag: it presses nothing

function grab(event) {
  if (!phone.value || !surface || event.button > 0) return
  if (finger && !event.isPrimary) return // a second finger
  // On its way out all of it can be caught; at rest, the handle and the title.
  if (!leaving.value && !handle.value?.contains(event.target)) return
  const caught = place.moving
  finger = {
    id: event.pointerId,
    from: event.clientY,
    at: place.value,
    caught,
    leaving: leaving.value,
    moved: false,
  }
  samples = [{ x: 0, y: finger.at, t: performance.now() }]
  // It stops under the finger, and goes on from there.
  if (caught) place.set(finger.at)
  const holder = leaving.value ? surface : event.target
  holder.setPointerCapture?.(event.pointerId)
}
function pull(event) {
  if (event.pointerId !== finger?.id) return
  const by = event.clientY - finger.from
  if (!finger.moved && Math.abs(by) < SLOP) return
  finger.moved = true
  const y = finger.at + by // + down, − up
  // Up follows with resistance (it expands on release, it does not stretch).
  place.set(y >= 0 ? y : -Math.min(MOVE, Math.sqrt(-y) * 4))
  samples.push({ x: 0, y, t: performance.now() })
  if (samples.length > 24) samples.shift()
}
function letGo(event) {
  if (event.pointerId !== finger?.id) return
  const { moved, caught, leaving: wasLeaving } = finger
  finger = null
  if (!moved && !caught) return
  if (moved || wasLeaving) quiet = performance.now() + 100
  // The system took the gesture, or a touch that only stopped it: it goes on
  // to where it was going.
  if (event.type === 'pointercancel' || !moved)
    return wasLeaving ? leave(0) : home(0)
  const { y } = samples[samples.length - 1]
  const flick = releaseVelocity(samples).vy
  const speed = flick * 1000
  if (y < -MOVE / 2 || (flick < -FLICK && y < -FLICK_MIN)) {
    if (canExpand.value) setExpanded(true)
    return home(speed)
  }
  if (y <= 0 || flick < -FLICK) return home(speed)
  const flickDown = flick > FLICK && y > FLICK_MIN
  if (expanded.value && (y > MOVE || flickDown)) {
    setExpanded(false)
    return home(speed)
  }
  if (props.dismissible && (y > tall * CLOSE_RATIO || flickDown))
    return leave(speed)
  home(speed)
}
function afterDrag(event) {
  if (performance.now() >= quiet) return
  event.stopPropagation()
  event.preventDefault()
}
function home(velocity) {
  leaving.value = false
  place.go({ to: 0, velocity, spring: velocity ? SPRINGS.release : SPRINGS.next })
}
function leave(velocity) {
  leaving.value = true
  place.go({
    to: Math.max(tall, 1),
    velocity,
    spring: SPRINGS.release,
    through: true,
    async done() {
      gone.value = true
      await nextTick()
      emit('update:open', false)
      // Who opened it kept it open (a draft to keep): it comes back. A page that
      // keeps `open` in its address closes it a moment later.
      clearTimeout(kept)
      kept = setTimeout(() => props.open && gone.value && rise(tall), KEPT_MS)
    },
  })
}

defineExpose({ expanded, expandable })
</script>
<style>
@keyframes ui-sheet-out {
  to {
    transform: translateY(100%);
  }
}
@keyframes ui-fade-in {
  from {
    opacity: 0;
  }
}
@keyframes ui-fade-out {
  to {
    opacity: 0;
  }
}
.ui-sheet-scrim[data-state='open'] {
  animation: ui-fade-in 150ms ease-out;
}
.ui-sheet-scrim[data-state='closed'] {
  animation: ui-fade-out 200ms ease-in forwards;
}
.ui-sheet[data-state='closed'] {
  animation: ui-sheet-out 200ms ease-in forwards;
}
.ui-dialog[data-state='open'] {
  animation: ui-fade-in 150ms ease-out;
}
/* Dragged out of sight already: nothing left to show leaving. */
.ui-sheet[data-gone],
.ui-sheet-scrim[data-gone] {
  animation: none;
}
/* On its way out a finger anywhere on it catches it, or just over it: it lands
   where the sheet was when the eye aimed. */
.ui-sheet[data-leaving],
.ui-sheet[data-leaving] [data-ui-sheet-body] {
  touch-action: none;
}
.ui-sheet[data-leaving]::before {
  content: '';
  position: absolute;
  inset: -4rem 0 100%;
}
/* The same surface past its foot, under what the sheet holds, for a sheet above
   its place for a moment (it is getting shorter, or a finger lifts it); it
   starts over the sheet's own corners. While it moves its foot is drawn over
   what slides behind it (at rest a fill there would square the corners). */
.ui-sheet::after,
.ui-dialog[data-growing]::after {
  content: '';
  position: absolute;
  z-index: -1;
  inset: calc(100% - var(--muelle-shape-2xl)) 0 auto;
  height: 100dvh;
  background-color: inherit;
}
[data-growing] > :is([data-ui-sheet-actions], [data-ui-sheet-footer]) {
  background-color: inherit;
}
/* A text being written grows with its words, from the rows it asked for. */
@supports (min-height: calc(attr(rows type(<number>), 2) * 1lh)) {
  [data-ui-sheet-body] textarea {
    field-sizing: content;
    min-height: calc(attr(rows type(<number>), 2) * 1lh);
  }
}
/* A short screen: a phone whose keyboard is up leaves about 380 px, 310 with its
   suggestions (the app's page shrinks with it: interactive-widget=resizes-content).
   The sheet takes all of it and its buttons share a row, for what is written. */
@media (max-height: 600px) {
  .ui-sheet:not([data-fullscreen]) {
    max-height: calc(100dvh - 0.5rem);
  }
  .ui-sheet > [data-ui-sheet-actions] {
    display: flex;
    flex-wrap: wrap;
  }
  .ui-sheet > [data-ui-sheet-actions] > * {
    flex: 1 1 100%;
    min-width: 0;
  }
  .ui-sheet > [data-ui-sheet-actions] > :is(button, a) {
    flex-basis: 0;
    min-width: fit-content;
  }
}
@media (prefers-reduced-motion: reduce) {
  .ui-sheet,
  .ui-sheet-scrim,
  .ui-dialog {
    animation: none !important;
    transition: none !important;
  }
}
</style>
