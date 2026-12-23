<template>
  <!-- One account month by month against its plan, and the way to what it is
       made of. -->
  <BottomSheet
    v-model:open="open"
    :title="row?.account_name || ''"
    :subtitle="subtitle"
    layer="bancos-presupuesto-cuenta"
  >
    <div v-if="row" class="pb-2" data-testid="monthly-breakdown">
      <div
        class="flex gap-3 border-b border-outline-gray-1 py-2 text-sm text-[var(--muelle-on-surface-variant)]"
      >
        <span class="w-10 flex-none">{{
          __('Month', null, 'Planeación')
        }}</span>
        <span class="min-w-0 flex-1" />
        <span class="w-20 flex-none text-right">{{
          row.state === 'goal'
            ? __('Came in', null, 'Planeación')
            : __('Spent', null, 'Planeación')
        }}</span>
        <span class="w-20 flex-none text-right">{{
          __('Plan', null, 'Planeación')
        }}</span>
      </div>
      <div
        v-for="month in row.months"
        :key="month.month"
        class="num flex min-h-9 items-center gap-3 text-base"
        :data-month="month.month"
      >
        <span class="w-10 flex-none text-ink-gray-8">{{ month.label }}</span>
        <BarraUso
          class="min-w-0 flex-1"
          :used="month.utilization_pct"
          :state="monthState(month)"
          :label="month.label"
        />
        <span
          class="w-20 flex-none text-right font-medium"
          :class="
            monthState(month) === 'over' ? 'text-ink-red-7' : 'text-ink-gray-9'
          "
          >{{ month.actual ? whole(month.actual, currency) : '—' }}</span
        >
        <span
          class="w-20 flex-none text-right text-[var(--muelle-on-surface-variant)]"
          >{{ whole(month.budget, currency) }}</span
        >
      </div>
    </div>
    <template #actions>
      <Button
        v-if="canEdit"
        size="lg"
        class="min-h-11 w-full"
        :label="__('Change the budget', null, 'Planeación')"
        data-testid="cuenta-cambiar"
        @click="emit('edit', row)"
      />
      <Button
        variant="solid"
        size="lg"
        class="min-h-11 w-full"
        :label="__('See its entries', null, 'Planeación')"
        :data-drilldown="row?.account"
        @click="emit('entries', row)"
      />
    </template>
  </BottomSheet>
</template>

<script setup>
import { computed } from 'vue'
import { BottomSheet, Button } from '@/components/ui'
import BarraUso from './BarraUso.vue'
import { whole } from './lectura'

const props = defineProps({
  // one of budgetRows()
  row: { type: Object, default: null },
  currency: { type: String, default: '' },
  canEdit: { type: Boolean, default: false },
})
const emit = defineEmits(['edit', 'entries'])
const open = defineModel('open', { type: Boolean, default: false })

const subtitle = computed(() =>
  props.row
    ? __(
        '{0} of {1}',
        [
          whole(props.row.actual_amount, props.currency),
          whole(props.row.budget_amount, props.currency),
        ],
        'Planeación',
      )
    : '',
)
function monthState(month) {
  if (props.row.state === 'goal') return 'goal'
  return month.actual > month.budget ? 'over' : 'within'
}
</script>
