<template>
  <!-- The account's movements in order, each with the balance it left: from the
       opening balance over the list to the closing one. A row unfolds
       what the line leaves out; its folio opens the document. -->
  <section
    :aria-label="__('Movements', null, 'Contabilidad')"
    data-testid="auxiliar-ledger-table"
  >
    <div
      class="sticky top-0 z-[1] hidden gap-3 border-b border-outline-gray-1 bg-surface-base py-2 text-sm text-ink-gray-6 md:grid"
      :style="COLUMNS"
    >
      <span>{{ __('Date', null, 'Contabilidad') }}</span>
      <span>{{ __('Entry', null, 'Contabilidad') }}</span>
      <span>{{ __('Other account', null, 'Contabilidad') }}</span>
      <span class="text-right">{{ __('Debit', null, 'Contabilidad') }}</span>
      <span class="text-right">{{ __('Credit', null, 'Contabilidad') }}</span>
      <span class="text-right">{{ __('Balance', null, 'Contabilidad') }}</span>
    </div>

    <EmptyState
      v-if="!data.rows.length"
      state="empty"
      :title="__('Nothing moved in this period', null, 'Contabilidad')"
    />
    <ul v-else class="divide-y divide-outline-gray-1">
      <li
        v-for="(row, index) in data.rows"
        :key="row.name || index"
        data-testid="auxiliar-ledger-row"
      >
        <div
          class="state-layer relative -mx-3 flex items-start gap-3 rounded-6 px-3 py-2.5 md:grid"
          :style="COLUMNS"
        >
          <span class="num hidden text-base text-ink-gray-7 md:block">{{
            formatDate(row.posting_date, { relative: false })
          }}</span>
          <span class="min-w-0 flex-1">
            <button
              type="button"
              class="block w-full text-left text-md font-medium leading-tight text-ink-gray-9 after:absolute after:inset-0"
              :aria-expanded="String(open === index)"
              data-testid="auxiliar-row-preview"
              @click="open = open === index ? -1 : index"
            >
              {{ row.voucher_type_label || __('Entry', null, 'Contabilidad') }}
            </button>
            <span
              class="flex flex-wrap items-center gap-x-2 text-sm text-ink-gray-6"
            >
              <span class="num md:hidden">{{
                formatDate(row.posting_date, { relative: false })
              }}</span>
              <RouterLink
                v-if="row.voucher_route"
                :to="row.voucher_route"
                class="num relative -my-1 break-all py-1 underline underline-offset-2"
                data-testid="auxiliar-voucher-link"
                >{{ row.voucher_no }}</RouterLink
              >
              <span v-else class="num break-all">{{ row.voucher_no }}</span>
            </span>
            <span
              v-if="row.party || row.against"
              class="block truncate text-sm text-ink-gray-7 md:hidden"
              >{{ row.party || row.against }}</span
            >
          </span>
          <span class="hidden min-w-0 md:block">
            <span class="block truncate text-base text-ink-gray-8">{{
              row.party || row.against
            }}</span>
            <span
              v-if="row.remarks"
              class="block truncate text-sm text-ink-gray-6"
              >{{ row.remarks }}</span
            >
          </span>
          <span
            class="num hidden text-right text-base text-ink-gray-9 md:block"
            >{{ row.debit > 0 ? money(row.debit, currency) : '' }}</span
          >
          <span
            class="num hidden text-right text-base text-ink-gray-9 md:block"
            >{{ row.credit > 0 ? money(row.credit, currency) : '' }}</span
          >
          <span class="flex-none text-right">
            <span class="block text-sm text-ink-gray-6 md:hidden"
              >{{
                row.debit > 0
                  ? __('Debit', null, 'Contabilidad')
                  : __('Credit', null, 'Contabilidad')
              }}
              <span class="num text-md font-semibold text-ink-gray-9">{{
                money(row.debit > 0 ? row.debit : row.credit, currency)
              }}</span></span
            >
            <span
              class="num block whitespace-nowrap text-sm text-ink-gray-6 md:hidden"
              >{{ money(row.balance, currency) }}</span
            >
            <span
              class="num hidden whitespace-nowrap text-base font-semibold text-ink-gray-9 md:block"
              >{{ money(row.balance, currency) }}</span
            >
          </span>
        </div>
        <ExpandTransition>
          <dl
            v-if="open === index"
            class="mb-2 grid gap-x-6 gap-y-2 rounded-6 bg-surface-gray-1 px-4 py-3 text-base sm:grid-cols-3"
            data-testid="auxiliar-row-detail"
          >
            <div
              v-for="fact in facts(row)"
              :key="fact.label"
              class="min-w-0"
              :class="fact.wide ? 'sm:col-span-3' : ''"
            >
              <dt class="text-sm text-ink-gray-6">{{ fact.label }}</dt>
              <dd class="break-words text-ink-gray-9">{{ fact.value }}</dd>
            </div>
          </dl>
        </ExpandTransition>
      </li>
    </ul>

    <p
      v-if="data.truncated"
      role="status"
      class="mt-2 text-base text-ink-gray-7"
      data-testid="auxiliar-truncated"
    >
      {{
        __(
          'These are the first {0} of {1} movements. Choose fewer days to see the rest.',
          [data.rows.length, data.total_entries],
          'Contabilidad',
        )
      }}
    </p>
  </section>
</template>

<script setup>
import { ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { EmptyState, ExpandTransition } from '@/components/ui'
import { money } from '@/components/bancos/bancos'
import { formatDate } from '@/utils/display'

// Inline: the columns matter only where the row is a grid.
const COLUMNS = {
  gridTemplateColumns:
    '4rem minmax(9rem, 1fr) minmax(0, 1fr) repeat(2, 6rem) 7.5rem',
}

const props = defineProps({
  data: { type: Object, required: true },
  currency: { type: String, default: '' },
})

const open = ref(-1)
watch(
  () => props.data,
  () => (open.value = -1),
)

// Only what the line has: an empty fact says nothing.
function facts(row) {
  return [
    { label: __('Account', null, 'Contabilidad'), value: row.account_label },
    {
      label: __('Cost center', null, 'Contabilidad'),
      value: row.cost_center,
    },
    { label: __('Party', null, 'Contabilidad'), value: row.party },
    {
      label: __('Other account', null, 'Contabilidad'),
      value: row.against,
      wide: true,
    },
    {
      label: __('Concept', null, 'Contabilidad'),
      value: row.remarks,
      wide: true,
    },
  ].filter((fact) => fact.value)
}
</script>
