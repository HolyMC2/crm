<template>
  <!-- One bag in Efectivo's lists: its seal, where it came from and who
       answers for it, the amount, and a chip only where the list mixes states.
       While choosing several, the bag icon turns into the check target; a bag
       of another safe keeps its icon, since it cannot join. The page binds the
       long press on the root. -->
  <li
    class="select-none [-webkit-touch-callout:none]"
    :class="flash ? 'ef-flash' : ''"
    :data-bag="bag.name"
  >
    <ListRow
      :title="bag.seal || 'Sello asignándose'"
      :subtitle="line"
      :subtitle-lines="2"
      :subtitle-tone="bag.state === 'Disputed' ? 'danger' : ''"
      :to="
        selecting || bag.unsaved
          ? null
          : { name: 'EfectivoBolsa', params: { name: bag.name } }
      "
      :selected="selected"
      :aria-pressed="selecting ? selected : undefined"
      :disabled="selecting && !pickable"
      @click="selecting && $emit('toggle')"
    >
      <template #leading>
        <span
          class="ef-glyph relative grid size-9 flex-none place-items-center rounded-full"
          :class="
            selecting && selected
              ? 'bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)]'
              : 'bg-surface-gray-2 text-ink-gray-7'
          "
          aria-hidden="true"
          :data-efectivo-check="(selecting && pickable) || undefined"
        >
          <Transition name="ef-pop">
            <span
              v-if="selecting && selected"
              class="lucide-check absolute size-5"
            />
            <span
              v-else-if="!selecting || !pickable"
              class="lucide-banknote absolute size-5"
            />
          </Transition>
          <span
            v-if="!selecting || !pickable"
            class="ef-dot absolute -bottom-0.5 -right-0.5 size-3 rounded-full"
            :class="stateDot(bag.state)"
            :data-state-dot="bag.state"
          />
        </span>
      </template>
      <template #trailing>
        <span class="num text-base font-semibold text-ink-gray-9">{{
          money(bag.amount, bag.currency)
        }}</span>
        <StatusChip v-if="chip" :label="chip.label" :tone="chip.tone" />
      </template>
    </ListRow>
  </li>
</template>
<script setup>
import { ListRow, StatusChip } from '@/components/ui'
import { money, stateDot } from './efectivo'

defineProps({
  /** A bag of the home read, tagged with its safe's currency; a bag still being sealed is `unsaved` (no page yet, its seal maybe still to come). */
  bag: { type: Object, required: true },
  /** bagLine(bag, people) */
  line: { type: String, default: '' },
  /** bagChip(bag, mixed): { label, tone } or null */
  chip: { type: Object, default: null },
  selecting: { type: Boolean, default: false },
  selected: { type: Boolean, default: false },
  /** Another safe's bag cannot join the selection. */
  pickable: { type: Boolean, default: true },
  /** Lit once when the cash card or Te toca opened its bags. */
  flash: { type: Boolean, default: false },
})
defineEmits(['toggle'])
</script>
<style scoped>
/* The bags a cash-map tile opened light up once, after the scroll arrives. */
@keyframes ef-flash {
  from {
    background-color: var(--surface-gray-3);
  }
  to {
    background-color: transparent;
  }
}
.ef-flash {
  animation: ef-flash 1.2s ease-out 0.3s both;
}
/* The selection mark: the check pops in where the bag icon was. */
.ef-glyph {
  transition:
    background-color 160ms ease,
    color 160ms ease;
}
.ef-pop-enter-active,
.ef-pop-leave-active {
  transition:
    opacity 140ms ease,
    transform 180ms cubic-bezier(0.2, 0.8, 0.2, 1);
}
.ef-pop-enter-from,
.ef-pop-leave-to {
  opacity: 0;
  transform: scale(0.5);
}
/* The state dot sits on the icon's edge, cut out of the page around it. */
.ef-dot {
  box-shadow: 0 0 0 2px var(--surface-base);
}
@media (prefers-reduced-motion: reduce) {
  .ef-pop-enter-active,
  .ef-pop-leave-active {
    transition: opacity 120ms;
  }
  .ef-pop-enter-from,
  .ef-pop-leave-to {
    transform: none;
    opacity: 0;
  }
}
</style>
