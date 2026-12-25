<template>
  <!-- One supplier's price for one product: with its tax, and what a buyer
       asks about it (stock, time, how old it is). -->
  <div
    v-if="offer"
    :class="[
      'inline-block rounded-5 px-2 py-1 text-right',
      offer.elegida
        ? 'bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)]'
        : 'text-ink-gray-9',
    ]"
    :data-elegida="offer.elegida || undefined"
  >
    <span class="num text-md font-medium">{{
      money(offer.price, currency)
    }}</span>
    <span
      v-for="note in notes"
      :key="note"
      class="block text-sm leading-snug"
      :class="offer.elegida ? '' : 'text-ink-gray-7'"
      >{{ note }}</span
    >
  </div>
  <span v-else class="px-2 text-ink-gray-6">—</span>
</template>
<script setup>
import { computed } from 'vue'
import { money, qty } from '@/composables/useCompras'

const props = defineProps({
  offer: { type: Object, default: null },
  currency: { type: String, default: '' },
})
const notes = computed(() => {
  const o = props.offer
  if (!o) return []
  return [
    !o.hay ? __('Sold out', null, 'Proveedores') : o.existencia,
    !o.alcanza ? __('from {0} pieces', [qty(o.desde)]) : '',
    o.impuesto_sabido
      ? ''
      : o.impuesto === 'Aparte'
        ? __('plus tax')
        : __('tax not said'),
    o.entrega_dias
      ? o.entrega_dias === 1
        ? __('arrives in 1 day')
        : __('arrives in {0} days', [o.entrega_dias])
      : '',
    o.dias > 1 ? __('{0} days old', [o.dias]) : '',
  ].filter(Boolean)
})
</script>
