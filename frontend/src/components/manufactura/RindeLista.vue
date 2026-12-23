<template>
  <!-- How the finished pieces came out: what each order yields, loses and
       takes per piece. -->
  <section class="flex flex-col gap-3 pt-3" data-tab-rinde>
    <EmptyState
      v-if="read.error && !read.data"
      :state="read.refused ? 'denied' : 'error'"
      :title="__('The yields did not load', null, CTX)"
      :message="read.error"
      :action="read.refused ? '' : __('Retry', null, CTX)"
      data-yield-error
      @action="read.load()"
    />
    <div
      v-else-if="!read.data"
      role="status"
      :aria-label="__('Adding up what came out…', null, CTX)"
      class="space-y-3"
    >
      <div class="skel h-20 rounded-7" />
      <div v-for="n in 4" :key="n" class="skel h-14 rounded-6" />
    </div>
    <EmptyState
      v-else-if="!orders.length"
      :title="__('Nothing made to measure yet', null, CTX)"
      :message="
        __('Record what comes out and its yield shows here.', null, CTX)
      "
    />
    <template v-else>
      <div class="rounded-7 bg-surface-gray-1 px-4 py-3" data-yield-answer>
        <p class="num text-4xl font-semibold leading-none text-ink-gray-9">
          {{ percent(kpis.avg_yield_pct) }}
        </p>
        <p class="mt-1 text-sm text-[var(--muelle-on-surface-variant)]">
          {{ answer }}
        </p>
      </div>
      <ListGroup tag="ul" data-yield-list>
        <li v-for="row in orders" :key="row.work_order">
          <ListRow
            :title="row.item_name"
            :meta="row.has_output ? percent(row.yield_pct) : ''"
            :subtitle-lines="2"
            :to="recordTo('Work Order', row.work_order)"
            :data-yield-row="row.work_order"
          >
            <template #subtitle>
              <span
                v-if="row.scrap_qty > 0"
                :class="row.scrap_pct > 5 ? 'text-ink-red-7' : ''"
                >{{
                  __(
                    '{0} to waste, {1}',
                    [
                      formatQty(row.scrap_qty, row.stock_uom),
                      percent(row.scrap_pct),
                    ],
                    CTX,
                  )
                }}, </span
              >{{ lineOf(row) }}
            </template>
          </ListRow>
        </li>
      </ListGroup>
    </template>
  </section>
</template>

<script setup>
import { computed } from 'vue'
import { EmptyState, ListGroup, ListRow } from '@/components/ui'
import { formatQty } from '@/utils/display'
import { formatNumber } from '@/utils/tenantFormat'
import { known, percent, recordTo } from '@/components/inventario/profundo'
import { CTX, duration } from './piso'

const props = defineProps({
  /** The page's read of `rendimiento_ordenes_produccion`. */
  read: { type: Object, required: true },
})
if (!props.read.data && !props.read.loading) props.read.load()

const kpis = computed(() => props.read.data?.kpis || {})
// An order nothing came out of has no yield to read.
const orders = computed(() =>
  (props.read.data?.orders || []).filter(
    (row) => row.has_output || row.scrap_qty > 0 || row.total_time_mins > 0,
  ),
)
const minutes = (value) =>
  __('{0} min each', [formatNumber(value, { maximumFractionDigits: 1 })], CTX)
const answer = computed(() =>
  [
    __(
      'came out right of {0} made',
      [formatQty(kpis.value.total_produced_qty, 'Nos')],
      CTX,
    ),
    known(kpis.value.avg_cycle_time_mins_per_unit) &&
      minutes(kpis.value.avg_cycle_time_mins_per_unit),
  ]
    .filter(Boolean)
    .join(', '),
)
const lineOf = (row) =>
  [
    __(
      '{0} of {1}',
      [formatQty(row.produced_qty), formatQty(row.planned_qty, row.stock_uom)],
      CTX,
    ),
    known(row.cycle_time_mins_per_unit) &&
      minutes(row.cycle_time_mins_per_unit),
    duration(row.total_time_mins) &&
      __('{0} in all', [duration(row.total_time_mins)], CTX),
  ]
    .filter(Boolean)
    .join(', ')
</script>
