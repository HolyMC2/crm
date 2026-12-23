<template>
  <!-- Where assets went and who keeps them: one asset's, or the shop's. -->
  <div data-testid="traslados">
    <EmptyState
      v-if="failure"
      v-bind="failure"
      data-testid="transfers-error"
      @action="load"
    />
    <EmptyState
      v-else-if="!moves"
      state="loading"
      :title="__('Reading the moves…', null, 'Planeación')"
    />
    <p
      v-else-if="!moves.length"
      class="py-3 text-base text-[var(--muelle-on-surface-variant)]"
      data-testid="transfers-empty"
    >
      {{ __('It has not moved.', null, 'Planeación') }}
    </p>
    <template v-else>
      <FilterChips
        v-if="chips.length > 2"
        v-model="purpose"
        class="-mx-4"
        :chips="chips"
        :label="__('Moves', null, 'Planeación')"
        data-testid="transfer-purpose-chips"
      />
      <ul data-testid="transfers-list">
        <li
          v-for="row in shown"
          :key="`${row.movement}-${row.asset}`"
          class="flex items-baseline justify-between gap-3 border-b border-outline-gray-1 py-3"
          :data-transfer="row.movement"
        >
          <span class="min-w-0 break-words text-base text-ink-gray-9">
            <span v-if="!asset" class="block font-medium">{{
              row.asset_name
            }}</span>
            {{ row.purpose_label
            }}<template v-if="moveWords(row)">. {{ moveWords(row) }}</template>
          </span>
          <span
            class="num flex-none text-sm text-[var(--muelle-on-surface-variant)]"
            >{{ date(row.transaction_date) }}</span
          >
        </li>
      </ul>
    </template>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { EmptyState, FilterChips } from '@/components/ui'
import { moveWords } from './activos'
import { date, planApi, readFailure } from './lectura'

const props = defineProps({
  company: { type: String, default: '' },
  // one asset's own moves; '' for every asset's
  asset: { type: String, default: '' },
})
const api = planApi('activos_ciclo')
const moves = ref(null)
const failure = ref(null)
const purpose = ref('')

const chips = computed(() => {
  const kinds = new Map(
    (moves.value || []).map((row) => [
      row.purpose,
      row.purpose_label || row.purpose,
    ]),
  )
  return [
    { value: '', label: __('All', null, 'Planeación') },
    ...[...kinds].map(([value, label]) => ({ value, label })),
  ]
})
const shown = computed(() =>
  purpose.value
    ? moves.value.filter((row) => row.purpose === purpose.value)
    : moves.value,
)

let turn = 0
async function load() {
  const mine = ++turn
  failure.value = null
  moves.value = null
  try {
    const answer = await api('historial_traslados_activos', {
      company: props.company,
      asset_name: props.asset,
      limit: 50,
    })
    if (mine === turn) moves.value = answer?.transfers || []
  } catch (error) {
    if (mine === turn) failure.value = readFailure(error)
  }
}
watch(() => [props.company, props.asset], load, { immediate: true })
</script>
