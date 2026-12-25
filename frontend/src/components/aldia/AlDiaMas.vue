<template>
  <!-- «⋯»: what else this card takes, then what the deck as a whole does: the
       old deck's tools, one step behind the first look. -->
  <BottomSheet
    :open="open"
    :title="card ? titleOf(card) : 'Al día'"
    @update:open="(on) => !on && $emit('close')"
  >
    <ul v-if="cardRows.length" class="-mx-4" data-al-dia-mas="tarjeta">
      <li v-for="row in cardRows" :key="row.key">
        <ListRow
          :icon="row.icon"
          :title="row.label"
          :data-accion="row.key"
          @click="$emit('pick', row.key)"
        />
      </li>
    </ul>
    <hr
      v-if="cardRows.length && deckRows.length"
      class="my-2 border-outline-gray-1"
    />
    <ul v-if="deckRows.length" class="-mx-4" data-al-dia-mas="mazo">
      <li v-for="row in deckRows" :key="row.key">
        <ListRow
          :icon="row.icon"
          :title="row.label"
          :meta="row.meta || ''"
          :data-accion="row.key"
          @click="$emit('pick', row.key)"
        />
      </li>
    </ul>
    <ChipGroup
      class="mt-3"
      :label="di('Sort')"
      :options="sorts"
      :model-value="state.sort"
      data-decidir-orden
      @update:model-value="(sort) => $emit('state', { sort: sort || 'vence' })"
    />
    <ChipGroup
      v-if="filters.length > 2"
      class="mt-1"
      :label="di('Which decisions')"
      :options="filters"
      :model-value="filter"
      clear-value=""
      data-al-dia-decisiones
      @update:model-value="(value) => $emit('filter', value || '')"
    />
  </BottomSheet>
</template>
<script setup>
import { di } from '@/utils/alDia'
import { computed } from 'vue'
import { BottomSheet, ChipGroup, ListRow } from '@/components/ui'
import { SORTS, sortLabel } from '@/utils/decidir'
import { titleOf } from '@/composables/alDiaFuentes'

const props = defineProps({
  open: { type: Boolean, default: false },
  card: { type: Object, default: null },
  /** [{ key, label, icon }] this card takes. */
  cardRows: { type: Array, default: () => [] },
  /** [{ key, label, icon, meta }] of the deck. */
  deckRows: { type: Array, default: () => [] },
  state: { type: Object, required: true },
  /** The decisions' areas and kinds (utils/decidir chipRows) and the one on. */
  chips: { type: Array, default: () => [] },
  filter: { type: String, default: '' },
})
defineEmits(['close', 'pick', 'state', 'filter'])
const sorts = computed(() =>
  SORTS.map((sort) => ({ value: sort, label: sortLabel(sort) })),
)
const filters = computed(() =>
  props.chips.map((chip) => ({
    value: chip.value,
    label: chip.count ? `${chip.label} ${chip.count}` : chip.label,
  })),
)
</script>
