<!--
  ResultsList — the posts or the branches of the results board. A table where its
  own column has room for one; rows with the chosen number (reach unless a tile
  says another) where it does not, and a post's row opens the rest.
-->
<template>
  <div ref="root">
    <table v-if="table" class="w-full text-base" data-testid="results-table">
      <thead>
        <tr
          class="border-b border-outline-gray-1 text-sm text-[var(--muelle-on-surface-variant)]"
        >
          <th class="py-2 pr-3 text-left font-medium" scope="col">
            {{ branches ? __('Sucursal') : __('Publicación') }}
          </th>
          <th
            v-for="col in columns"
            :key="col.key"
            class="whitespace-nowrap px-3 py-2 text-right font-medium last:pr-0"
            :class="metric === col.key ? 'text-ink-gray-9' : ''"
            scope="col"
          >
            {{ col.label }}
          </th>
        </tr>
      </thead>
      <tbody>
        <tr
          v-for="row in rows"
          :key="row.name || row.shop"
          class="border-b border-outline-gray-1"
          :class="branches ? '' : 'state-layer cursor-pointer'"
          @click="branches || $emit('open', row)"
        >
          <td class="max-w-0 py-2.5 pr-3" style="width: 40%">
            <button
              v-if="!branches"
              type="button"
              class="block w-full truncate text-left font-medium text-ink-gray-9"
              @click.stop="$emit('open', row)"
            >
              {{ title(row) }}
            </button>
            <span v-else class="block truncate font-medium text-ink-gray-9">{{
              title(row)
            }}</span>
            <span class="block truncate text-sm text-ink-gray-6">{{
              under(row)
            }}</span>
          </td>
          <td
            v-for="col in columns"
            :key="col.key"
            class="num whitespace-nowrap px-3 py-2.5 text-right align-top last:pr-0"
            :class="
              metric === col.key
                ? 'font-semibold text-ink-gray-9'
                : 'text-ink-gray-7'
            "
          >
            {{ col.text(row) }}
          </td>
        </tr>
      </tbody>
    </table>
    <ListGroup v-else tag="ul" data-testid="results-rows">
      <li v-for="row in rows" :key="row.name || row.shop">
        <ListRow
          :title="title(row)"
          :subtitle="under(row)"
          v-bind="branches ? {} : { onClick: () => $emit('open', row) }"
        >
          <template #trailing>
            <span class="num text-md font-semibold text-ink-gray-9">{{
              chosen.text(row)
            }}</span>
            <span class="text-xs text-ink-gray-6">{{ chosen.label }}</span>
          </template>
        </ListRow>
      </li>
    </ListGroup>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue'
import { ListGroup, ListRow } from '@/components/ui'
import { useTableWidth } from '@/composables/useTableWidth'
import {
  countText,
  dayWords,
  networkWords,
  soldText,
} from '@/composables/socialResults'

const props = defineProps({
  rows: { type: Array, required: true },
  /** Whether the server sent amounts; without it there is no money column. */
  money: { type: Boolean, default: false },
  branches: { type: Boolean, default: false },
  /** The number the rows are ordered by. */
  metric: { type: String, default: '' },
})
defineEmits(['open'])

const root = ref(null)
const table = useTableWidth(root, 640)

const count = (key) => (row) => countText(row[key])
const columns = computed(() => [
  { key: 'reach', label: __('Alcance'), text: count('reach') },
  { key: 'engagement', label: __('Interacciones'), text: count('engagement') },
  { key: 'link_clicks', label: __('Clics'), text: count('link_clicks') },
  { key: 'wrote', label: __('Escribieron'), text: count('wrote') },
  { key: 'sales', label: __('Ventas'), text: count('sales') },
  ...(props.money
    ? [{ key: 'sold', label: __('Vendido'), text: (row) => soldText(row) }]
    : []),
])
const chosen = computed(
  () => columns.value.find((c) => c.key === props.metric) || columns.value[0],
)

const title = (row) =>
  props.branches ? row.shop_name : row.title || __('Publicación sin título')
const under = (row) =>
  props.branches
    ? row.posts === 1
      ? __('1 publicación')
      : __('{0} publicaciones', [countText(row.posts)])
    : [dayWords(row.when), networkWords(row.channels), row.shop_name]
        .filter(Boolean)
        .join(', ')
</script>
