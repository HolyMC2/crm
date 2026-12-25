<template>
  <!-- A desk: what waits, at the left. The one on the card is marked; any other
       comes up with a click. -->
  <nav
    class="flex min-h-0 flex-col overflow-y-auto pb-4 pl-4 pr-2"
    aria-label="Tandas que esperan"
    data-tandas-cola
  >
    <button
      v-for="tanda in tandas.slice(0, tope)"
      :key="tanda.llave"
      type="button"
      class="state-layer flex w-full flex-none items-center gap-3 rounded-6 px-3 py-2 text-left"
      :class="
        tanda.llave === actual
          ? 'bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)]'
          : 'text-ink-gray-9'
      "
      :aria-current="tanda.llave === actual ? 'true' : undefined"
      @click="$emit('traer', tanda.llave)"
    >
      <span class="min-w-0 flex-1">
        <span class="block truncate text-[0.9375rem] font-medium">{{
          tanda.titulo
        }}</span>
        <span
          class="block truncate text-[0.8125rem]"
          :class="
            tanda.llave === actual
              ? ''
              : 'text-[var(--muelle-on-surface-variant)]'
          "
          >{{ tanda.de }}, {{ tanda.por.toLowerCase() }}</span
        >
      </span>
      <span class="num flex-none text-[0.9375rem]">{{ precio(tanda) }}</span>
    </button>
    <button
      v-if="tandas.length > tope"
      type="button"
      class="press min-h-11 flex-none rounded-full px-3 text-sm font-medium text-ink-gray-9"
      @click="tope += 60"
    >
      {{ tandas.length - tope }} tandas más
    </button>
  </nav>
</template>
<script setup>
import { ref } from 'vue'
import { pesos } from '@/utils/tandas'

const props = defineProps({
  tandas: { type: Array, default: () => [] },
  actual: { type: String, default: '' },
  moneda: { type: String, default: '' },
})
defineEmits(['traer'])
const tope = ref(60)
function precio(tanda) {
  if (tanda.variada) return `${tanda.n}`
  return tanda.base ? pesos(tanda.base, props.moneda) : '—'
}
</script>
