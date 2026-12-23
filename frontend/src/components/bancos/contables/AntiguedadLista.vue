<template>
  <!-- Who owes, or who is owed, oldest debt first: how late the money is drawn
       to scale, each stretch a filter, then one row a person. -->
  <div class="space-y-2" data-testid="estados-antiguedad">
    <BarraPartes :parts="parts" :legend="false" />
    <FilterChips
      v-if="chips.length > 1"
      class="-mx-4"
      :model-value="bucket"
      :chips="chips"
      :label="__('How late', null, 'Contabilidad')"
      data-testid="estados-aging-buckets"
      @update:model-value="bucket = $event"
    />

    <EmptyState
      v-if="!side.top_parties?.length"
      state="empty"
      :title="
        kind === 'ar'
          ? __('Nobody owes you', null, 'Contabilidad')
          : __('You owe nobody', null, 'Contabilidad')
      "
    />
    <div v-else data-testid="estados-aging-table">
      <div
        class="hidden gap-3 border-b border-outline-gray-1 py-2 text-sm text-ink-gray-6 md:grid"
        :style="COLUMNS"
      >
        <span>{{
          kind === 'ar'
            ? __('Customer', null, 'Contabilidad')
            : __('Supplier', null, 'Contabilidad')
        }}</span>
        <span v-for="b in BUCKETS" :key="b.key" class="text-right">{{
          bucketLabel(b.key)
        }}</span>
        <span class="text-right">{{ __('Total', null, 'Contabilidad') }}</span>
      </div>
      <ul class="-mx-3 divide-y divide-outline-gray-1">
        <li v-for="party in shown" :key="party.party">
          <button
            type="button"
            class="state-layer flex min-h-14 w-full items-center gap-3 rounded-6 px-3 py-2 text-left md:grid"
            :style="COLUMNS"
            data-testid="estados-aging-row"
            @click="$emit('open', party)"
          >
            <span class="min-w-0 flex-1">
              <span
                class="line-clamp-2 break-words text-md font-medium leading-tight text-ink-gray-9"
                >{{ party.party_name }}</span
              >
              <span class="block text-sm text-ink-gray-6">{{
                invoicesLine(party)
              }}</span>
            </span>
            <span
              v-for="b in BUCKETS"
              :key="b.key"
              class="num hidden whitespace-nowrap text-right text-base md:block"
              :class="
                b.key === 'd90_plus' && party[b.key] > 0
                  ? 'text-ink-red-7'
                  : 'text-ink-gray-7'
              "
              >{{ party[b.key] ? money(party[b.key], currency) : '' }}</span
            >
            <span class="flex-none text-right">
              <span
                class="num block whitespace-nowrap text-md font-semibold text-ink-gray-9"
                >{{ money(party.total, currency) }}</span
              >
              <span
                v-if="party.overdue > 0"
                class="num block whitespace-nowrap text-sm text-ink-red-7 md:hidden"
                >{{
                  party.overdue === party.total
                    ? __('all overdue', null, 'Contabilidad')
                    : __(
                        '{0} overdue',
                        [money(party.overdue, currency)],
                        'Contabilidad',
                      )
                }}</span
              >
            </span>
          </button>
        </li>
      </ul>
      <p
        v-if="more > 0"
        class="py-2 text-sm text-ink-gray-6"
        data-testid="estados-aging-more"
      >
        {{ __('{0} more in the file you download', [more], 'Contabilidad') }}
      </p>
    </div>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { EmptyState, FilterChips } from '@/components/ui'
import { money } from '@/components/bancos/bancos'
import BarraPartes from '@/components/bancos/contables/BarraPartes.vue'

// Inline: the columns matter only where the row is a grid.
const COLUMNS = {
  gridTemplateColumns: 'minmax(0, 1fr) repeat(5, 6rem) 7rem',
}
// Not due yet to three months late: the later, the stronger.
const BUCKETS = [
  { key: 'corriente', fill: 'bg-surface-green-5' },
  { key: 'd30', fill: 'bg-surface-amber-3' },
  { key: 'd60', fill: 'bg-surface-amber-5' },
  { key: 'd90', fill: 'bg-surface-red-3' },
  { key: 'd90_plus', fill: 'bg-surface-red-7' },
]

const props = defineProps({
  side: { type: Object, required: true },
  /** 'ar': what customers owe; 'ap': what the shop owes. */
  kind: { type: String, default: 'ar' },
  currency: { type: String, default: '' },
})
defineEmits(['open'])

const bucket = ref('')
watch(
  () => props.kind,
  () => (bucket.value = ''),
)

function bucketLabel(key) {
  return {
    corriente: __('Not due yet', null, 'Contabilidad'),
    d30: __('1–30 days', null, 'Contabilidad'),
    d60: __('31–60 days', null, 'Contabilidad'),
    d90: __('61–90 days', null, 'Contabilidad'),
    d90_plus: __('Over 90 days', null, 'Contabilidad'),
  }[key]
}

const parts = computed(() =>
  BUCKETS.map((b) => ({
    ...b,
    label: bucketLabel(b.key),
    value: Math.max(0, Number(props.side.buckets?.[b.key]) || 0),
  })),
)
// The list holds the largest; the file holds everyone.
const more = computed(
  () => (props.side.party_count || 0) - (props.side.top_parties || []).length,
)
const chips = computed(() => [
  { value: '', label: __('All', null, 'Contabilidad') },
  ...BUCKETS.filter((b) => Number(props.side.buckets?.[b.key])).map((b) => ({
    value: b.key,
    label: bucketLabel(b.key),
    count: money(props.side.buckets[b.key], props.currency),
  })),
])
const shown = computed(() =>
  (props.side.top_parties || []).filter(
    (party) => !bucket.value || Number(party[bucket.value]),
  ),
)

function invoicesLine(party) {
  const invoices =
    party.invoice_count === 1
      ? __('1 invoice', null, 'Contabilidad')
      : __('{0} invoices', [party.invoice_count], 'Contabilidad')
  if (!(party.max_overdue_days > 0)) return invoices
  return `${invoices}, ${
    party.max_overdue_days === 1
      ? __('1 day late', null, 'Contabilidad')
      : __('{0} days late', [party.max_overdue_days], 'Contabilidad')
  }`
}
</script>
