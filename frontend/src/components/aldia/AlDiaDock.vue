<template>
  <!-- The dock at the thumb: ✕ and ✓ large, with this card's own words, and
       between them what else can be done with it. An action the card cannot
       take is not here; its place stays, so ✓ never moves. -->
  <div
    class="al-dia-dock"
    role="toolbar"
    :aria-label="di('What to do')"
    data-al-dia-dock
  >
    <button
      v-for="item in items"
      :key="item.way"
      type="button"
      class="al-dia-boton"
      :class="{ 'al-dia-grande': item.big, invisible: !item.on }"
      :data-way="item.way"
      :disabled="!item.on"
      :aria-label="item.big ? undefined : item.label"
      :title="item.big ? undefined : item.label"
      :aria-expanded="
        item.big ? undefined : panel === item.way ? 'true' : 'false'
      "
      :aria-keyshortcuts="item.key"
      @click="$emit('act', item.way)"
    >
      <span class="al-dia-rueda" aria-hidden="true"
        ><span :class="item.icon"
      /></span>
      <span class="al-dia-palabra">{{ item.label }}</span>
    </button>
  </div>
</template>
<script setup>
import { di } from '@/utils/alDia'
import { computed } from 'vue'

const props = defineProps({
  card: { type: Object, default: null },
  /** way → its word; a missing one is not shown (utils/alDia). */
  words: { type: Object, default: () => ({}) },
  /** The way whose panel is open. */
  panel: { type: String, default: '' },
})
defineEmits(['act'])
const items = computed(() =>
  [
    { way: 'no', big: true, icon: 'lucide-x', key: 'ArrowLeft X' },
    { way: 'later', icon: 'lucide-clock', key: 'ArrowDown D' },
    { way: 'note', icon: 'lucide-message-square', key: 'N' },
    { way: 'pass', icon: 'lucide-user-plus', key: 'P' },
    { way: 'muelle', icon: 'lucide-sparkles', key: 'ArrowUp M' },
    { way: 'yes', big: true, icon: 'lucide-check', key: 'ArrowRight' },
  ].map((item) => ({
    ...item,
    label: props.words[item.way] || '',
    on: Boolean(props.words[item.way]),
  })),
)
</script>
<style scoped>
.al-dia-dock {
  /* a card on its way down goes behind the buttons */
  position: relative;
  z-index: 10;
  display: flex;
  flex: none;
  align-items: flex-start;
  justify-content: space-between;
  padding: 0.75rem min(0.75rem, 1.4vw) max(env(safe-area-inset-bottom), 0.25rem);
}
.al-dia-boton {
  display: grid;
  flex: 1 1 0;
  /* a finger's 44 px at any width and any size of text */
  min-width: min(2.75rem, 44px);
  justify-items: center;
  gap: 0.3125rem;
  padding: 0.5rem 0 0;
  border: 0;
  background: none;
  font-size: min(0.78125rem, 3.5vw);
  line-height: 1.15;
  text-align: center;
  color: var(--muelle-on-surface-variant);
}
.al-dia-grande {
  flex: 1.3 1 0;
  padding-top: 0;
  font-weight: 550;
  color: var(--muelle-ink-gray-9);
}
.al-dia-rueda {
  display: grid;
  place-items: center;
  width: min(3rem, 13.4vw);
  height: min(3rem, 13.4vw);
  border-radius: 9999px;
  background: var(--muelle-surface-container);
  color: var(--muelle-ink-gray-9);
  transition: transform 100ms ease-out;
}
.al-dia-rueda > span {
  width: min(1.375rem, 6vw);
  height: min(1.375rem, 6vw);
}
.al-dia-grande .al-dia-rueda {
  width: min(4rem, 17vw);
  height: min(4rem, 17vw);
}
.al-dia-grande .al-dia-rueda > span {
  width: min(1.75rem, 7.5vw);
  height: min(1.75rem, 7.5vw);
}
.al-dia-boton[data-way='no'] .al-dia-rueda {
  background: var(--muelle-status-red-bg);
  color: var(--muelle-status-red-ink);
}
.al-dia-boton[data-way='yes'] .al-dia-rueda {
  background: var(--muelle-accent);
  color: var(--muelle-accent-ink);
}
.al-dia-boton[aria-expanded='true'] .al-dia-rueda {
  background: var(--muelle-secondary-container);
  color: var(--muelle-on-secondary-container);
}
.al-dia-boton:focus-visible {
  outline: none;
}
.al-dia-boton:focus-visible .al-dia-rueda {
  outline: 2px solid var(--muelle-accent);
  outline-offset: 2px;
}
.al-dia-boton:active .al-dia-rueda {
  transform: scale(0.94);
}
.al-dia-palabra {
  max-width: 100%;
  /* room for a second line, so a longer word never moves the card */
  min-height: 2.3em;
  text-wrap: balance;
}
/* With larger text the four in the middle keep their icon and their name for
   a reader; ✕ and ✓ keep their words. */
@media (--large-text) {
  .al-dia-boton:not(.al-dia-grande) .al-dia-palabra {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
  .al-dia-grande {
    flex: 1.7 1 0;
    font-size: min(1rem, 5vw);
  }
}
@media (prefers-reduced-motion: reduce) {
  .al-dia-rueda {
    transition: none;
  }
}
</style>
