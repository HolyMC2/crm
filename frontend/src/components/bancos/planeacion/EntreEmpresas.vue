<template>
  <!-- What the group's companies sold each other: what matches on both sides
       and can be taken out of the total, and what does not. -->
  <div data-testid="intercompany-panel">
    <EmptyState
      v-if="failure"
      v-bind="failure"
      data-testid="ic-error"
      @action="load"
    />
    <EmptyState
      v-else-if="!data"
      state="loading"
      :title="__('Matching what they sold each other…', null, 'Planeación')"
    />
    <EmptyState
      v-else-if="!pairs.length"
      :title="
        __('They sold each other nothing in these dates', null, 'Planeación')
      "
      :message="
        __(
          'A sale shows here when its customer is marked as one of your companies.',
          null,
          'Planeación',
        )
      "
      data-testid="ic-empty"
    />
    <template v-else>
      <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p class="min-w-0 text-lg font-medium text-ink-gray-9">
          {{
            __(
              '{0} to take out of the total',
              [whole(removable, currency)],
              'Planeación',
            )
          }}
          <span
            v-if="unmatched"
            class="block text-base font-normal text-ink-amber-8"
            >{{
              __(
                '{0} does not match on both sides',
                [whole(unmatched, currency)],
                'Planeación',
              )
            }}</span
          >
        </p>
        <Button
          v-if="data.can_create_draft && toRemove.length && !draft"
          variant="solid"
          class="min-h-11"
          :label="__('Create draft entry', null, 'Planeación')"
          :loading="saving"
          data-testid="btn-create-ic-draft"
          @click="createDraft"
        />
      </div>
      <RouterLink
        v-if="draft"
        :to="documentRoute('Journal Entry', draft.journal_entry)"
        class="press mt-3 flex min-h-11 items-center justify-between gap-3 rounded-6 bg-surface-green-1 px-4 py-2 text-base text-ink-green-8"
        data-testid="ic-draft-notice"
      >
        <span>{{
          __(
            'Draft {0} for {1} is waiting for review',
            [draft.journal_entry, whole(draft.total_debit, currency)],
            'Planeación',
          )
        }}</span>
        <span
          class="lucide-chevron-right size-5 flex-none"
          aria-hidden="true"
        />
      </RouterLink>
      <p
        v-if="problem"
        role="alert"
        class="mt-3 text-base text-ink-red-7"
        data-testid="ic-problem"
      >
        {{ problem }}
      </p>
      <FilterChips
        v-if="chips.length"
        v-model="view"
        class="-mx-4 mt-2"
        :chips="chips"
        :label="__('Sales between them', null, 'Planeación')"
        data-testid="ic-filter-chips"
      />
      <ListGroup tag="ul" class="mt-2" data-testid="ic-pairs-list">
        <li
          v-for="pair in shown"
          :key="pair.pair_id"
          class="px-4 py-3"
          :data-pair="pair.pair_id"
        >
          <span class="flex items-baseline justify-between gap-3">
            <span
              class="min-w-0 break-words text-base font-medium text-ink-gray-9"
              >{{
                __(
                  '{0} sold to {1}',
                  [pair.seller_company, pair.buyer_company],
                  'Planeación',
                )
              }}</span
            >
            <span class="num flex-none text-lg font-semibold text-ink-gray-9">{{
              whole(pair.sales_total, currency)
            }}</span>
          </span>
          <span
            class="num mt-0.5 block text-sm text-[var(--muelle-on-surface-variant)]"
            >{{
              __(
                'Recorded as a purchase {0}. Still owed {1}, recorded as debt {2}',
                [
                  whole(pair.purchase_total, currency),
                  whole(pair.ar_total, currency),
                  whole(pair.ap_total, currency),
                ],
                'Planeación',
              )
            }}</span
          >
          <span
            v-if="pair.has_unmatched_diff"
            class="num mt-0.5 block text-sm text-ink-amber-8"
            >{{ difference(pair) }}</span
          >
        </li>
      </ListGroup>
    </template>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { Button, EmptyState, FilterChips, ListGroup } from '@/components/ui'
import { documentRoute } from '@/documentos/registry'
import { tenantCurrency } from '@/utils/tenantFormat'
import { planApi, readFailure, whole, why } from './lectura'

const props = defineProps({
  // company names, the ones on the page
  companies: { type: Array, default: () => [] },
  from: { type: String, default: '' },
  to: { type: String, default: '' },
})
const api = planApi('eliminaciones_cc')

const data = ref(null)
const failure = ref(null)
const view = ref('')
const saving = ref(false)
const problem = ref('')
const draft = ref(null)

const num = (value) => Number(value) || 0
const currency = computed(() => data.value?.currency || tenantCurrency())
const pairs = computed(() => data.value?.pairs || [])
const toRemove = computed(() =>
  pairs.value.filter(
    (pair) =>
      num(pair.matched_revenue_expense) > 0 || num(pair.matched_ar_ap) > 0,
  ),
)
const removable = computed(
  () =>
    num(data.value?.summary?.total_eliminable_pnl) +
    num(data.value?.summary?.total_eliminable_bs),
)
const unmatched = computed(() => num(data.value?.summary?.total_unmatched_diff))
const chips = computed(() => {
  const off = pairs.value.filter((pair) => pair.has_unmatched_diff).length
  if (!off || off === pairs.value.length) return []
  return [
    {
      value: '',
      label: __('All', null, 'Planeación'),
      count: pairs.value.length,
    },
    {
      value: 'off',
      label: __('Do not match', null, 'Planeación'),
      count: off,
    },
    {
      value: 'even',
      label: __('Match', null, 'Planeación'),
      count: pairs.value.length - off,
    },
  ]
})
const shown = computed(() =>
  chips.value.length && view.value
    ? pairs.value.filter(
        (pair) => pair.has_unmatched_diff === (view.value === 'off'),
      )
    : pairs.value,
)

function difference(pair) {
  const parts = []
  if (num(pair.revenue_expense_diff))
    parts.push(
      __(
        '{0} apart between the sale and the purchase',
        [whole(pair.revenue_expense_diff, currency.value)],
        'Planeación',
      ),
    )
  if (num(pair.ar_ap_diff))
    parts.push(
      __(
        '{0} apart in what is owed',
        [whole(pair.ar_ap_diff, currency.value)],
        'Planeación',
      ),
    )
  return parts.join('. ')
}

let turn = 0
async function load() {
  const mine = ++turn
  failure.value = null
  draft.value = null
  problem.value = ''
  try {
    const answer = await api('detectar_eliminaciones_intercompania', {
      companies: props.companies,
      from_date: props.from,
      to_date: props.to,
    })
    if (mine === turn) data.value = answer
  } catch (error) {
    if (mine === turn) failure.value = readFailure(error)
  }
}

async function createDraft() {
  saving.value = true
  problem.value = ''
  try {
    draft.value = await api('crear_borrador_eliminacion', {
      company: props.companies[0] || data.value.companies?.[0],
      posting_date: props.to || data.value.to_date,
      pairs: toRemove.value,
    })
  } catch (error) {
    problem.value = why(error)
  } finally {
    saving.value = false
  }
}
watch(() => [props.companies.join('|'), props.from, props.to], load, {
  immediate: true,
})
</script>
