<template>
  <!-- «Al día» on Hoy: how much waits and the first card, one tap to settle
       them all as a deck (/crm/decidir). It paints from the deck this device
       last had and reads it again in idle time, so the deck itself opens on a
       card that is already here. Nothing waiting: no tile. -->
  <RouterLink
    v-if="deck.first"
    to="/decidir"
    class="press mb-1 flex items-center gap-4 rounded-7 bg-surface-gray-1 py-3 pl-5 pr-3"
    :aria-label="`Al día, ${deck.total}. ${deck.first.source}: ${title}`"
    data-hoy-al-dia
  >
    <span
      class="num flex-none text-4xl font-semibold leading-none text-ink-gray-9"
      aria-hidden="true"
      >{{ deck.total }}</span
    >
    <span class="min-w-0 flex-1" aria-hidden="true">
      <span class="title-face block text-lg font-semibold text-ink-gray-9"
        >Al día</span
      >
      <span class="line-clamp-2 block text-sm text-ink-gray-8">{{
        title
      }}</span>
      <span
        class="block text-sm"
        :class="
          deck.first.late
            ? 'text-ink-red-7'
            : 'text-[var(--muelle-on-surface-variant)]'
        "
        >{{ deck.first.source }}, {{ deck.first.when }}</span
      >
    </span>
    <span
      class="lucide-chevron-right size-5 flex-none text-ink-gray-6"
      aria-hidden="true"
    />
  </RouterLink>
</template>
<script setup>
import {
  computed,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  watch,
} from 'vue'
import { deckCopy, refreshDeckCopy } from '@/composables/useAlDia'
import { titleOf } from '@/composables/alDiaFuentes'
import { loadShell, shellBoot } from '@/composables/muelleShell'
import { civil, deckFromCopy } from '@/utils/alDia'

// younger than this, the copy is what the deck itself would show
const FRESH_MS = 3 * 60 * 1000
const copy = shallowRef(deckCopy())
const now = ref(civil())
const deck = computed(() =>
  copy.value ? deckFromCopy(copy.value, now.value) : { total: 0, first: null },
)
const title = computed(() => titleOf(deck.value.first))
// nothing waits: Hoy gives its place to the rest
const emit = defineEmits(['empty'])
watch(
  () => Boolean(deck.value.first),
  (some) => !some && emit('empty'),
  { immediate: true },
)
let gone = false
let idle = 0
onMounted(() => {
  if (deckCopy(FRESH_MS)) return
  // the day's own reads go first
  idle = setTimeout(async () => {
    try {
      const boot = shellBoot.value || (await loadShell())
      const fresh = await refreshDeckCopy(boot)
      if (!gone) copy.value = fresh
    } catch {
      // the tile stays as the device had it; the deck says what it could not read
    }
  }, 1200)
})
onBeforeUnmount(() => {
  gone = true
  clearTimeout(idle)
})
</script>
