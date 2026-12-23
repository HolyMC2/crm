<template>
  <!-- An asset's depreciation, period by period. -->
  <table class="num w-full text-base" data-testid="schedule-table">
    <thead class="text-sm text-[var(--muelle-on-surface-variant)]">
      <tr>
        <th scope="col" class="py-2 text-left font-normal">
          {{ __('Date', null, 'Planeación') }}
        </th>
        <th scope="col" class="py-2 text-right font-normal">
          {{ __('Expense', null, 'Planeación') }}
        </th>
        <th scope="col" class="py-2 text-right font-normal">
          {{ __('Worth', null, 'Planeación') }}
        </th>
      </tr>
    </thead>
    <tbody>
      <tr
        v-for="row in shown"
        :key="row.period"
        class="border-t border-outline-gray-1"
      >
        <td class="py-2 text-ink-gray-8">{{ date(row.schedule_date) }}</td>
        <td class="py-2 text-right text-ink-gray-9">
          {{ money(row.depreciation_amount, currency) }}
        </td>
        <td class="py-2 text-right font-medium text-ink-gray-9">
          {{ money(row.net_book_value, currency) }}
        </td>
      </tr>
    </tbody>
  </table>
  <Button
    v-if="rows.length > shown.length"
    variant="ghost"
    class="-ml-2 min-h-11"
    :label="__('See all {0} periods', [rows.length], 'Planeación')"
    @click="all = true"
  />
</template>

<script setup>
import { computed, ref } from 'vue'
import { Button } from '@/components/ui'
import { money } from '@/components/bancos/bancos'
import { date } from './lectura'

const props = defineProps({
  rows: { type: Array, default: () => [] },
  currency: { type: String, default: '' },
})
const all = ref(false)
const shown = computed(() => (all.value ? props.rows : props.rows.slice(0, 12)))
</script>
