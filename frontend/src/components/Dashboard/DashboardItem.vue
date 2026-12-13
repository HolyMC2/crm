<template>
  <div class="dashboard-item relative flex h-full w-full flex-col">
    <div
      v-if="item.data?.unavailable"
      class="flex h-full w-full flex-col justify-center gap-2 rounded-4 bg-surface-base p-4 text-ink-gray-7"
      role="status"
    >
      <strong>{{ item.data.title || __('Metric unavailable') }}</strong>
      <p class="text-sm">{{ item.data.reason }}</p>
    </div>
    <div
      v-else-if="item.type == 'spacer'"
      class="rounded-4 bg-surface-base h-full overflow-hidden text-ink-gray-5 flex items-center justify-center"
      :class="editing ? 'border border-dashed border-outline-gray-2' : ''"
    >
      {{ editing ? __('Spacer') : '' }}
    </div>
    <!-- The tile is one card: the metric, and its note as the card's last
         lines, cut to what the tile holds. A tap opens the whole note over
         the tile, so nothing spills past it. -->
    <div
      v-else
      class="flex min-h-0 w-full flex-1 flex-col overflow-hidden shadow"
      :class="
        item.type == 'number_chart' ? 'rounded-4' : 'rounded-5 bg-surface-base'
      "
    >
      <div
        v-if="item.type == 'number_chart'"
        class="flex min-h-0 w-full flex-1 cursor-pointer"
      >
        <Tooltip :text="__(item.data?.tooltip || '')" class="w-full">
          <NumberCard
            v-if="item.data"
            :key="index"
            :card="false"
            class="h-full px-3 py-2"
            v-bind="numberCardProps(item.data)"
          />
        </Tooltip>
      </div>
      <div v-else-if="item.type == 'axis_chart'" class="min-h-0 w-full flex-1">
        <component
          :is="axisChartComponent(item.data)"
          v-if="item.data"
          v-bind="axisChartProps(item.data)"
        />
      </div>
      <div
        v-else-if="item.type == 'donut_chart'"
        class="min-h-0 w-full flex-1 overflow-hidden"
      >
        <DonutChart v-if="item.data" v-bind="donutChartProps(item.data)" />
      </div>
      <div
        v-if="item.data?.metric_note"
        role="note"
        class="shrink-0"
        :class="
          noteOpen
            ? 'absolute inset-0 z-10 overflow-y-auto rounded-4 bg-surface-base shadow'
            : ''
        "
      >
        <button
          type="button"
          class="block w-full px-3 pb-1 text-left text-xs leading-4 text-ink-gray-6"
          :class="[
            noteOpen
              ? 'min-h-full pt-2'
              : item.type == 'number_chart'
                ? 'truncate'
                : 'line-clamp-3',
          ]"
          :title="noteOpen ? undefined : item.data.metric_note"
          :aria-expanded="String(noteOpen)"
          data-testid="metric-note"
          @click="noteOpen = !noteOpen"
        >
          {{ item.data.metric_note }}
        </button>
      </div>
    </div>
  </div>
</template>
<script setup>
import { ref } from 'vue'
import { Tooltip } from 'frappe-ui'
import { DonutChart, NumberCard } from 'frappe-ui/charts'
import {
  axisChartComponent,
  axisChartProps,
  donutChartProps,
  numberCardProps,
} from './chartProps'

defineProps({
  index: { type: Number, required: true },
  item: { type: Object, required: true },
  editing: { type: Boolean, default: false },
})
const noteOpen = ref(false)
</script>
<style scoped>
/* frappe-ui cuts a chart's subtitle to one line; here it wraps to two. */
.dashboard-item :deep(.text-p-sm.truncate) {
  display: -webkit-box;
  overflow: hidden;
  white-space: normal;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  line-clamp: 2;
}
</style>
