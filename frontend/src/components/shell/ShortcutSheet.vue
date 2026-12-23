<template>
  <!-- The Alt+H cheat sheet: the kit's dialog, with a section menu beside the
       rows; on a phone the menu is a scrolling row of tabs over one column. -->
  <BottomSheet
    open
    layer="shortcuts"
    :title="shellT('Keyboard shortcuts')"
    @update:open="(open) => !open && closeShortcutSheet()"
  >
    <!-- One height for every section, so the dialog does not jump. -->
    <div class="sm:flex sm:h-[min(29rem,58dvh)] sm:gap-6">
      <div
        class="sticky top-0 z-10 -mx-5 flex gap-1 overflow-x-auto bg-[var(--muelle-surface-container-low)] px-5 pb-2 sm:static sm:mx-0 sm:w-52 sm:flex-none sm:flex-col sm:overflow-y-auto sm:px-0"
        role="tablist"
        :aria-label="shellT('Keyboard shortcut sections')"
        :aria-orientation="phone ? 'horizontal' : 'vertical'"
      >
        <button
          v-for="(section, index) in sections"
          :id="`${uid}-tab-${section.id}`"
          :key="section.id"
          :ref="(el) => (tabs[index] = el)"
          type="button"
          role="tab"
          class="state-layer flex min-h-11 flex-none items-center justify-between gap-3 whitespace-nowrap rounded-6 px-3 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-outline-gray-4 sm:whitespace-normal"
          :class="
            index === selected
              ? 'bg-[var(--muelle-secondary-container)] font-semibold text-[var(--muelle-on-secondary-container)]'
              : 'text-ink-gray-7'
          "
          :aria-selected="index === selected"
          :aria-controls="`${uid}-panel-${section.id}`"
          :tabindex="index === selected ? 0 : -1"
          :data-section="section.id"
          @click="select(index)"
          @keydown="onTabKey($event, index)"
        >
          <span class="min-w-0 sm:truncate">{{ section.title }}</span>
          <span class="num text-xs font-normal">{{ section.rows.length }}</span>
        </button>
      </div>
      <div
        ref="content"
        class="min-w-0 sm:flex-1 sm:overflow-y-auto sm:overscroll-contain"
        tabindex="-1"
      >
        <section
          v-for="(section, index) in sections"
          :id="`${uid}-panel-${section.id}`"
          :key="section.id"
          role="tabpanel"
          :aria-labelledby="`${uid}-tab-${section.id}`"
          :hidden="index !== selected"
          tabindex="0"
          class="focus-visible:outline-none"
        >
          <ul class="grid gap-x-8 lg:grid-cols-2">
            <li
              v-for="row in section.rows"
              :key="row.id"
              class="grid grid-cols-[minmax(6rem,auto)_minmax(0,1fr)] items-baseline gap-3 border-b border-outline-gray-1 py-2.5"
            >
              <div class="text-sm leading-loose">
                <template v-for="(key, k) in row.keys" :key="key"
                  ><span v-if="k" class="text-ink-gray-5"> / </span
                  ><kbd
                    class="whitespace-nowrap rounded-[5px] border border-outline-gray-2 bg-surface-gray-2 px-[7px] py-[3px] font-sans text-xs text-ink-gray-8"
                    >{{ key }}</kbd
                  ></template
                >
              </div>
              <div class="break-words text-sm leading-normal">
                {{ row.description }}
              </div>
            </li>
          </ul>
        </section>
      </div>
    </div>
    <!-- «Saltar con letras»: per person and per browser, off at first. -->
    <template #actions>
      <div data-letters-switch>
        <Switch v-model="letters" :label="shellT('Jump with letters (F)')" />
      </div>
    </template>
  </BottomSheet>
</template>
<script setup>
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { isMobile as phone } from '@/composables/breakpoint'
import { shellModules } from '@/composables/muelleShell'
import BottomSheet from '@/components/ui/BottomSheet.vue'
import Switch from '@/components/ui/Switch.vue'
import { letterHintsOn } from '@/composables/letterHintsSwitch'
import {
  closeShortcutSheet,
  shellCheatSheet,
  shellT,
  shortcutSheet,
  useShellLayer,
} from '@/composables/shellKeyboard'

const uid = `muelle-kbd-${Math.random().toString(36).slice(2, 8)}`
// The switch itself (a ref shared with the shell's `f`), bound here.
const letters = letterHintsOn
const dialog = ref(null)
const tabs = ref([])
const content = ref(null)
const selected = ref(0)
// Generated from the keymap the moment the sheet opens: only keys that work
// on this page and for this worker's modules appear.
const sections = computed(() =>
  shellCheatSheet({ modules: shellModules.value }),
)
// Esc returns the focus to the trigger; when the trigger went away with its
// layer (the palette's input), to what that layer gave the focus back to.
const trigger = shortcutSheet.value.trigger?.isConnected
  ? shortcutSheet.value.trigger
  : document.activeElement

function select(index, focus = false) {
  selected.value = index
  if (content.value) content.value.scrollTop = 0
  if (focus) tabs.value[index]?.focus()
  tabs.value[index]?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
}
function onTabKey(event, index) {
  const count = sections.value.length
  const next = {
    ArrowRight: (index + 1) % count,
    ArrowDown: (index + 1) % count,
    ArrowLeft: (index + count - 1) % count,
    ArrowUp: (index + count - 1) % count,
    Home: 0,
    End: count - 1,
  }[event.key]
  if (next === undefined) return
  event.preventDefault()
  event.stopPropagation()
  select(next, true)
}
// The shell's layer keys: Tab cycles inside the sheet and Esc answers from
// wherever the focus went (the sheet's element is the one with the layer name).
useShellLayer(dialog, {
  onKeydown(event) {
    if (event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    closeShortcutSheet()
  },
})
function focusTab() {
  nextTick(() => tabs.value[selected.value]?.focus())
}
// Alt+H again (or another entry point) while open brings the focus back here.
watch(() => shortcutSheet.value.focus, focusTab)
onMounted(() =>
  nextTick(() => {
    dialog.value = document.querySelector('[data-shell-layer="shortcuts"]')
    // The sheet takes the focus as it opens; the open section's tab has it next.
    focusTab()
  }),
)
// Once it is gone: an open sheet keeps the focus to itself.
onUnmounted(() => {
  if (trigger?.isConnected) trigger.focus?.()
})
</script>
<style>
/* Wider than the kit's dialog: the section menu beside two columns of keys. */
@media (min-width: 640px) {
  [data-ui-sheet][data-shell-layer='shortcuts'] {
    width: min(60rem, calc(100vw - 2rem));
  }
}
</style>
