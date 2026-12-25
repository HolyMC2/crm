<template>
  <!-- Desk: what waits, in the deck's order; a click brings one up. -->
  <ul
    class="w-72 flex-none space-y-1 overflow-y-auto pb-6 pl-6 pt-4"
    :aria-label="di('Waiting')"
    data-decidir-lista
  >
    <li v-for="card in cards" :key="card.id">
      <button
        type="button"
        class="state-layer flex w-full min-w-0 items-start gap-2.5 rounded-6 px-3 py-2 text-left text-sm"
        :class="
          card.id === current
            ? 'bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)]'
            : 'text-ink-gray-8'
        "
        :aria-current="card.id === current ? 'true' : undefined"
        @click="$emit('pick', card.id)"
      >
        <span
          :class="card.icon"
          class="mt-0.5 size-4 flex-none"
          aria-hidden="true"
        />
        <span class="min-w-0 flex-1">
          <span class="block truncate font-medium">{{ titleOf(card) }}</span>
          <span class="flex gap-2 text-xs">
            <span class="min-w-0 truncate">{{ card.source }}</span>
            <span
              class="flex-none"
              :class="card.late ? 'text-ink-red-7' : ''"
              >{{ card.when }}</span
            >
          </span>
        </span>
        <span v-if="card.view.amount !== null" class="num flex-none">{{
          money(card.view.amount, card.view.currency)
        }}</span>
      </button>
    </li>
  </ul>
</template>
<script setup>
import { di } from '@/utils/alDia'
import { titleOf } from '@/composables/alDiaFuentes'

defineProps({
  cards: { type: Array, default: () => [] },
  current: { type: String, default: '' },
  money: { type: Function, required: true },
})
defineEmits(['pick'])
</script>
