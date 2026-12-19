<template>
  <!-- The bolt in a list's bar: every list-wide action behind one icon
       (documentos/acciones.js). A sheet on the phone, a menu grown from the
       bolt on wider screens, toward the side that has room for it. -->
  <div v-if="!phone" ref="wrap" class="relative flex-none">
    <button
      ref="bolt"
      type="button"
      :class="[BOLT, openState ? HELD : '']"
      aria-label="Acciones"
      title="Acciones"
      aria-haspopup="true"
      :aria-expanded="String(openState)"
      :aria-keyshortcuts="shortcut ? shortcut.toUpperCase() : undefined"
      :data-shortcut="shortcut || undefined"
      data-testid="documentos-acciones"
      @click="openState = !openState"
    >
      <span class="lucide-zap size-6" aria-hidden="true" />
    </button>
    <Transition name="acciones-pop">
      <div
        v-if="openState"
        ref="pop"
        role="dialog"
        aria-label="Acciones"
        class="absolute top-full z-50 mt-1 max-h-[min(70dvh,34rem)] w-80 overflow-y-auto rounded-8 border border-outline-gray-1 bg-surface-base pt-1 text-ink-gray-9 shadow-xl"
        :style="placed"
        @keydown.esc.stop="close(true)"
        @keydown="onMenuKey"
      >
        <AccionesPanel :groups="groups" @pick="pick" />
      </div>
    </Transition>
  </div>
  <template v-else>
    <button
      type="button"
      :class="BOLT"
      aria-label="Acciones"
      aria-haspopup="dialog"
      :aria-expanded="String(openState)"
      :aria-keyshortcuts="shortcut ? shortcut.toUpperCase() : undefined"
      :data-shortcut="shortcut || undefined"
      data-testid="documentos-acciones"
      @click="openState = true"
    >
      <span class="lucide-zap size-6" aria-hidden="true" />
    </button>
    <BottomSheet
      v-if="sheetUsed"
      v-model:open="openState"
      title="Acciones"
      :subtitle="subtitle"
      flush
    >
      <AccionesPanel :groups="groups" @pick="pick" />
    </BottomSheet>
  </template>
</template>
<script setup>
import { nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { BottomSheet } from '@/components/ui'
import { leaveTo } from '@/composables/leavePage'
import AccionesPanel from './AccionesPanel.vue'
import { menuPlace, roomFor } from './menuPlace'
import { isTypingTarget } from '@/vendor/muelle-shell/contracts'

const props = defineProps({
  // listActionsFor(profile, ctx) groups
  groups: { type: Array, default: () => [] },
  phone: { type: Boolean, default: false },
  // The list's name under the sheet's title.
  subtitle: { type: String, default: '' },
  // The page's key for the bolt (a record's «a»), shown to who looks for it.
  shortcut: { type: String, default: '' },
})
const emit = defineEmits(['pick'])

const BOLT =
  'press flex size-12 flex-none items-center justify-center rounded-full text-ink-gray-7'
// Open, the bolt stays held: the kit Button's one step of the ink, the same
// layer a press paints, so a pointer over it adds nothing.
const HELD =
  'bg-[image:linear-gradient(color-mix(in_srgb,currentColor_12%,transparent)_0_0)]'

const openState = ref(false)
// The sheet mounts on its first open.
const sheetUsed = ref(false)
const wrap = ref(null)
const bolt = ref(null)
const pop = ref(null)
// Where the menu hangs from the bolt: a record's bolt follows its name, so a
// short name leaves no room on the bolt's left.
const placed = ref(menuPlace())
function place() {
  const el = wrap.value
  if (el) placed.value = menuPlace(el.getBoundingClientRect(), roomFor(el))
}

// Desktop menu: a tap outside or Esc closes it; it opens with focus on its
// first action and gives focus back to the bolt on Esc.
function outside(event) {
  if (!wrap.value?.contains(event.target)) close()
}
function close(refocus = false) {
  openState.value = false
  if (refocus) bolt.value?.focus()
}
function listen(on) {
  const act = on ? 'addEventListener' : 'removeEventListener'
  document[act]('pointerdown', outside, true)
  window[act]('resize', place)
}
watch(openState, async (on) => {
  if (on) sheetUsed.value = true
  if (props.phone) return
  listen(on)
  if (!on) return
  place()
  await nextTick()
  pop.value?.querySelector('a, button')?.focus({ preventScroll: true })
})
onBeforeUnmount(() => listen(false))

// ↑/↓ walk the menu's actions (round), Home/End jump to the ends; a field
// in it (the sort) keeps its own arrows.
const MOVES = { ArrowDown: 1, ArrowUp: -1, Home: 'first', End: 'last' }
function onMenuKey(event) {
  const move = MOVES[event.key]
  if (move === undefined || isTypingTarget(event.target)) return
  const items = [
    ...(pop.value?.querySelectorAll('a[href], button:not(:disabled)') || []),
  ]
  if (!items.length) return
  event.preventDefault()
  event.stopPropagation()
  const at = items.indexOf(document.activeElement)
  const next =
    move === 'first'
      ? 0
      : move === 'last'
        ? items.length - 1
        : (at + move + items.length) % items.length
  items[next].focus()
}

// The record's «a» key (RecordIsland) opens it as the bolt would.
defineExpose({ open: () => (openState.value = true) })

function pick(action) {
  openState.value = false
  // Another app's page loads once the sheet has left history (leavePage.js).
  if (action.href) return leaveTo(action.href)
  emit('pick', action)
}
</script>
<style>
/* Grows from the bolt (feel.md «Space»): no overshoot on a menu. */
.acciones-pop-enter-active {
  transition:
    opacity 160ms cubic-bezier(0.2, 0, 0, 1),
    transform 160ms cubic-bezier(0.2, 0, 0, 1);
}
.acciones-pop-leave-active {
  transition: opacity 100ms ease-in;
}
.acciones-pop-enter-from {
  opacity: 0;
  transform: scale(0.96);
}
.acciones-pop-leave-to {
  opacity: 0;
}
@media (prefers-reduced-motion: reduce) {
  .acciones-pop-enter-from {
    transform: none;
  }
}
</style>
