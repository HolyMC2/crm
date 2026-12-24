<!-- Vendored from muelle/workspace/packages/ui@0.7.2 (c2db1ad9c3f5). DO NOT EDIT: change the package, then run its scripts/vendor.mjs against this directory. -->
<template>
  <!-- The one create action of a list (Shell SPEC §2.2.6), on the shop's
       accent wherever it sits, 16 px corners. On a phone it docks at the end of
       the shell's command bar (primaryDock), 48 px, in the thumb's reach and
       never over the last rows; the label stays as its accessible name and
       tooltip. Elsewhere it is an extended FAB at the bottom end of the page,
       absolute inside it (give the page `relative`). On a record the next step
       is the page's one action: dock="extended" keeps its word in the bar too,
       and the shell's search shrinks to its icon (primaryDockExtended); when
       the bar has no room for the word (a narrow phone, large text) it docks
       as its icon instead, so nothing in the bar is ever cut. With `items` (two
       kinds or more: Evento, Tarea, Cita) a tap opens them above it over a
       scrim, the action showing only its close icon, and a pick emits `pick`
       with the item's key; with one item it is a plain Fab that picks it (and
       goes to its `to`). -->
  <Teleport :key="String(primaryDock)" to="#shell-primary-action" :disabled="!primaryDock" defer>
    <Transition name="tool-scrim">
      <div
        v-if="open"
        class="tool-dock-scrim"
        aria-hidden="true"
        data-ui-fab-scrim
        @click="open = false"
      />
    </Transition>
    <UiTag
      :as="link ? RouterLink : 'button'"
      :to="link || undefined"
      :type="link ? undefined : 'button'"
      :class="
        primaryDock
          ? keepsWord
            ? DOCKED_EXTENDED
            : DOCKED
          : [
              FLOATING,
              position === 'center' ? 'left-1/2 -translate-x-1/2' : 'right-4',
              extended && !open ? 'px-5' : 'w-14',
            ]
      "
      :aria-label="label"
      :title="primaryDock && !keepsWord ? label : undefined"
      :aria-haspopup="menu ? 'menu' : undefined"
      :aria-expanded="menu ? String(open) : undefined"
      data-ui-fab
      data-testid="list-create-fab"
      v-bind="buttonAttrs"
      @click="press"
    >
      <Transition name="icon-swap" mode="out-in">
        <span
          :key="open ? 'lucide-x' : icon"
          :class="[open ? 'lucide-x' : icon, 'size-6 flex-none']"
          aria-hidden="true"
        />
      </Transition>
      <span
        v-if="primaryDock ? dock === 'extended' : extended && !open"
        ref="word"
        :class="
          primaryDock && !keepsWord
            ? 'sr-only text-base font-semibold'
            : 'whitespace-nowrap'
        "
        >{{ label }}</span
      >
    </UiTag>
    <!-- The kinds rise above the action as tonal pills, the nearest first. -->
    <Transition name="fade">
      <div
        v-if="open"
        ref="list"
        role="menu"
        :aria-label="label"
        class="absolute z-10 flex flex-col items-end gap-3"
        :class="
          primaryDock
            ? 'bottom-full right-2 mb-3'
            : [
                'bottom-[5.25rem]',
                position === 'center' ? 'left-1/2 -translate-x-1/2' : 'right-4',
              ]
        "
        data-ui-fab-menu
      >
        <UiTag
          v-for="(item, at) in items"
          :key="item.key"
          :as="item.to ? RouterLink : 'button'"
          :to="item.to || undefined"
          :type="item.to ? undefined : 'button'"
          role="menuitem"
          class="ui-fab-item press flex h-12 items-center gap-3 rounded-full bg-[var(--muelle-secondary-container)] pl-4 pr-5 text-base font-semibold text-[var(--muelle-on-secondary-container)] shadow-md"
          :style="{ animationDelay: `${(items.length - 1 - at) * 30}ms` }"
          :data-ui-fab-item="item.key"
          @click="pick(item)"
        >
          <span
            v-if="item.icon"
            :class="[item.icon, 'size-5 flex-none']"
            aria-hidden="true"
          />
          <span class="whitespace-nowrap">{{ item.label }}</span>
        </UiTag>
      </div>
    </Transition>
  </Teleport>
</template>
<script setup>
import UiTag from './UiTag'
import { RouterLink } from 'vue-router'
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  useAttrs,
  watch,
} from 'vue'
import {
  primaryDock,
  primaryDockExtended,
  primaryDockRoom,
} from './primaryDock'

// A Teleport that starts disabled looks for its target once: keyed by the dock, so
// a page opened lying down finds the bar the device gets when it turns upright.
// The root is a Teleport, so the page's attributes (data-testid, classes) are
// bound on the button itself, last, so they win over the defaults as a
// fallthrough would. Its click runs through press(), once.
defineOptions({ inheritAttrs: false })
const props = defineProps({
  label: { type: String, required: true },
  icon: { type: String, default: 'lucide-plus' },
  /** Icon and label (default); false: icon only, the label stays for screen readers. */
  extended: { type: Boolean, default: true },
  to: { type: [String, Object], default: null },
  /** 'end' (Material, as the Agenda) or 'center' (where a right-side launcher sits). */
  position: { type: String, default: 'end' },
  /** Docked in the phone's bar: 'icon' (a list's create action) or 'extended'
   *  (a record's next step keeps its word while the bar has room for it). */
  dock: { type: String, default: 'icon' },
  /** The kinds it creates: [{ key, label, icon?, to? }]. Two or more open
   *  above it; one is picked on the tap. */
  items: { type: Array, default: () => [] },
})
const emit = defineEmits(['pick'])
const attrs = useAttrs()

// The tenant accent carries the page's one primary action, floating or docked.
const FLOATING =
  'press absolute bottom-4 z-10 flex h-14 items-center justify-center gap-2 rounded-6 bg-[var(--muelle-accent)] text-base font-semibold text-[var(--muelle-accent-ink)] shadow-lg'
const DOCKED =
  'press relative ml-0.5 flex size-12 flex-none items-center justify-center rounded-6 bg-[var(--muelle-accent)] text-[var(--muelle-accent-ink)]'
const DOCKED_EXTENDED =
  'press relative ml-0.5 flex h-12 min-w-0 flex-none items-center justify-center gap-2 rounded-6 bg-[var(--muelle-accent)] px-5 text-base font-semibold text-[var(--muelle-accent-ink)]'
// What DOCKED_EXTENDED adds around its word, in rem: px-5 twice, the size-6
// icon, gap-2 and ml-0.5.
const EXTENDED_REM = 4.625

const menu = computed(() => props.items.length > 1)
// Where the action itself goes: its own `to`, or its one kind's.
const link = computed(() =>
  props.items.length > 1
    ? null
    : (props.items.length ? props.items[0].to : props.to) || null,
)
const open = ref(false)
const list = ref(null)
// The button that opened the kinds gets the focus back when Escape closes them.
let opener = null
const buttonAttrs = computed(() =>
  Object.fromEntries(
    Object.entries(attrs).filter(([key]) => key !== 'onClick'),
  ),
)

// The word's own width, measured on its span (the visible label, or the
// screen-reader copy while the action shows only its icon), against the room
// the shell measured in its bar.
const word = ref(null)
const need = ref(0)
function measure() {
  const el = word.value
  if (!el) return
  const rem =
    parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
  need.value = el.scrollWidth + EXTENDED_REM * rem
}
watch(word, measure, { flush: 'post' })
watch(() => props.label, measure, { flush: 'post' })
const keepsWord = computed(
  () =>
    primaryDock.value &&
    props.dock === 'extended' &&
    need.value <= primaryDockRoom.value,
)
// The bar's search makes room only while the word shows.
watch(
  keepsWord,
  (now, before) => {
    if (now && !before) primaryDockExtended.value += 1
    else if (!now && before)
      primaryDockExtended.value = Math.max(0, primaryDockExtended.value - 1)
  },
  { immediate: true },
)
onMounted(() => {
  document.fonts?.ready?.then(measure)
})
onBeforeUnmount(() => {
  if (keepsWord.value)
    primaryDockExtended.value = Math.max(0, primaryDockExtended.value - 1)
  document.removeEventListener('keydown', onKey, true)
})

function press(event) {
  if (props.items.length === 1) return pick(props.items[0])
  if (!menu.value) {
    const handlers = [attrs.onClick].flat().filter(Boolean)
    for (const handler of handlers) handler(event)
    return
  }
  opener = event?.currentTarget || null
  open.value = !open.value
  // From the keyboard (a click with no pointer) the first kind takes the focus.
  if (open.value && event?.detail === 0)
    nextTick(() => list.value?.querySelector('[role="menuitem"]')?.focus())
}
function pick(item) {
  open.value = false
  emit('pick', item.key)
}
// While the kinds are open (capture: before the page's keys) Escape closes
// them and nothing else, and from the action or a kind the arrows, Home and
// End move between the kinds.
function onKey(event) {
  if (event.key === 'Escape') {
    event.stopPropagation()
    open.value = false
    opener?.focus?.()
    return
  }
  const kinds = [...(list.value?.querySelectorAll('[role="menuitem"]') || [])]
  const at = kinds.indexOf(document.activeElement)
  if (!kinds.length || (at < 0 && document.activeElement !== opener)) return
  const last = kinds.length - 1
  const to = {
    ArrowDown: at < 0 || at === last ? 0 : at + 1,
    ArrowUp: at <= 0 ? last : at - 1,
    Home: 0,
    End: last,
  }[event.key]
  if (to === undefined) return
  event.preventDefault()
  event.stopPropagation()
  kinds[to].focus()
}
watch(open, (now) => {
  if (now) document.addEventListener('keydown', onKey, true)
  else document.removeEventListener('keydown', onKey, true)
})
</script>
