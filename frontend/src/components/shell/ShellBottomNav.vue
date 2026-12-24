<template>
  <!-- sticky: Desk floating launchers (doco floating_dock.js) rise above fixed/sticky bottom bars. -->
  <nav
    class="sticky bottom-0 flex shrink-0 items-stretch bg-[var(--muelle-surface-container)] pb-[env(safe-area-inset-bottom)]"
    :aria-label="__('Main navigation')"
  >
    <!-- A docked app (Escáner on a stock worker's bar) is a plain link that
         leaves the shell with the way back (`href`, from MuelleShell). A shell
         place lights at the tap and opens after that frame (shellBarTap). -->
    <a
      v-for="module in slots"
      :key="module.key"
      :href="module.app ? module.href : hrefOf(module)"
      :data-sibling="module.app ? module.key : undefined"
      :class="[TAB, module.key === lit ? TAB_ON : TAB_OFF]"
      :aria-current="module.key === active ? 'page' : undefined"
      :data-lit="module.key === lit ? '' : undefined"
      @click="module.app || tap(module, $event)"
    >
      <span :class="PILL_BOX" aria-hidden="true">
        <span :class="[PILL, module.key === lit ? PILL_ON : PILL_OFF]" />
        <span :class="[module.icon, ICON, module.key === lit ? ICON_ON : '']" />
        <span
          v-if="counts[module.key]"
          :class="[countBadge(counts[module.key], { ring: true }), COUNT_SPOT]"
          data-bar-count
          >{{ counts[module.key].text }}</span
        >
      </span>
      <span :class="LABEL">{{ module.label }}</span>
      <span v-if="counts[module.key]" class="sr-only">
        · {{ counts[module.key].text }}</span
      >
    </a>
    <!-- «Más» lights up while the page is a module the bar does not hold: the
         worker reached it from the sheet, so the way back stays visible. -->
    <button
      :class="[TAB, moreLit ? TAB_ON : TAB_OFF]"
      aria-haspopup="dialog"
      :aria-current="moreCurrent ? 'page' : undefined"
      @click="$emit('more')"
    >
      <span :class="PILL_BOX" aria-hidden="true">
        <span :class="[PILL, moreLit ? PILL_ON : PILL_OFF]" />
        <span :class="['lucide-menu', ICON, moreLit ? ICON_ON : '']" />
        <span
          v-if="moreCount"
          :class="[countBadge(moreCount, { ring: true }), COUNT_SPOT]"
          data-bar-count
          >{{ moreCount.text }}</span
        >
      </span>
      <span :class="LABEL">{{ __('More') }}</span>
      <span v-if="moreCount" class="sr-only"> · {{ moreCount.text }}</span>
    </button>
  </nav>
</template>
<script setup>
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { countBadge, moduleCount, railCounts } from '@/composables/shellRail'
import { barPending, openBarPlace, ownClick } from '@/composables/shellBarTap'

const props = defineProps({
  slots: { type: Array, default: () => [] },
  active: { type: String, default: '' },
  /** Every module of the shell: what waits in the ones the bar leaves out adds up on «Más» (the Más sheet shows each one's count). */
  modules: { type: Array, default: () => [] },
})
defineEmits(['more'])
const router = useRouter()
const hrefOf = (module) => router.resolve(module.to).href
// The tab a tap is opening lights before its page arrives; the route's own
// tab answers again once the navigation settles, whatever it ended in.
const lit = computed(() => barPending.value?.key || props.active)
function tap(module, event) {
  if (ownClick(event)) return
  event.preventDefault()
  if (module.key === props.active && !barPending.value)
    return router.push(module.to).catch(() => {})
  openBarPlace(module, () => router.push(module.to))
}
// Five tabs below 360 px leave ~61 px each: «Documentos» at 11 px (~58 px)
// touches its neighbours. 10 px and tighter tracking keep whole words with air
// between tabs (measured at 305: «Documentos» 52 px); the ellipsis inside the
// tab is only a last resort, never an overlap. For the same reason the words
// stop growing with the phone's text at 3.6 % of its width (13 px of 360).
// px-px: with negative tracking the last glyph overhangs its box by a hair,
// and truncate's overflow:hidden would shave it («Pendiente» + half an s).
const LABEL =
  'block max-w-full truncate whitespace-nowrap px-px tracking-tight text-[min(0.6875rem,3.6vw)] max-[359px]:text-[min(0.625rem,3.6vw)]'
// The bar is a tonal block (the container role), with no rule above it. A
// tab gives under the finger (.press); its state layer is the pill's shape,
// not the tab's rectangle, so `!bg-none` takes the kit's layer off the tab
// and PILL_BOX paints it.
const TAB =
  'group press flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-1 text-[0.6875rem] !bg-none'
const TAB_ON = 'font-semibold text-ink-gray-9'
const TAB_OFF = 'font-medium text-[var(--muelle-on-surface-variant)]'
// The active tab's pill grows out from under its icon (Material's nav
// indicator, on the secondary container), so the eye follows the tap to the
// place it opened. 56 px wide: five tabs at 305 px are 61 px each.
const PILL_BOX =
  'relative flex h-8 w-14 max-w-full items-center justify-center rounded-full group-active:bg-[color:color-mix(in_srgb,currentColor_10%,transparent)] group-focus-visible:bg-[color:color-mix(in_srgb,currentColor_10%,transparent)]'
const PILL =
  'absolute inset-0 rounded-full bg-[var(--muelle-secondary-container)] transition-[opacity,transform] duration-200 ease-out motion-reduce:transition-none'
const ICON = 'relative size-5'
const ICON_ON = 'text-[var(--muelle-on-secondary-container)]'
const PILL_ON = 'opacity-100'
const PILL_OFF = 'scale-x-50 opacity-0'

const offBar = (key) => !!key && !props.slots.some((m) => m.key === key)
const moreLit = computed(() => offBar(lit.value))
const moreCurrent = computed(() => offBar(props.active))

// What waits in each module («14» on Ventas), the same counts as the desktop
// rail. The shell reads them (useRailCountsPoll): this bar comes and goes with
// the keyboard.
const counts = computed(() =>
  Object.fromEntries(
    props.slots.map((m) => [m.key, moduleCount(m, railCounts.value)]),
  ),
)
const moreCount = computed(() => {
  const onBar = new Set(props.slots.map((m) => m.key))
  let count = 0
  let urgent = false
  for (const m of props.modules) {
    if (m.app || onBar.has(m.key) || m.key === 'avisos') continue
    const found = moduleCount(m, railCounts.value)
    if (!found) continue
    count += found.count
    urgent = urgent || found.urgent
  }
  if (!count) return null
  return { count, text: count > 99 ? '99+' : String(count), urgent }
})
// The count stays inside the nav, ring included. Below 360 px the last tab's
// pill ends 2.5 px from the screen's edge, so the count keeps to the pill
// there instead of hanging past it («20» on Más was cut).
const COUNT_SPOT =
  'absolute -right-1 top-0.5 max-[359px]:right-0 large-text:right-1'
</script>
