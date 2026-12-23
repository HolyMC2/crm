<template>
  <!-- Freight, customs or insurance joined to what the goods cost: tick the
       receipts it came with, then say how much; the sheet shows each product's
       new cost before anything is posted. -->
  <section class="flex flex-col gap-3 pt-3" data-tab-gastos>
    <SearchPanel
      v-model:open="panel"
      class="-mx-3.5"
      :query="query"
      :placeholder="__('Search a supplier or receipt', null, CTX)"
      @update:query="(value) => (query = value)"
    />
    <EmptyState
      v-if="read.error && !read.data"
      :state="read.refused ? 'denied' : 'error'"
      :title="
        read.refused
          ? __('This is not in your access', null, CTX)
          : __('The receipts did not load', null, CTX)
      "
      :message="read.error"
      :action="read.refused ? '' : __('Retry', null, CTX)"
      @action="read.load()"
    />
    <div
      v-else-if="!read.data"
      role="status"
      :aria-label="__('Looking for your receipts…', null, CTX)"
      class="space-y-3"
    >
      <div v-for="n in 6" :key="n" class="skel h-14 rounded-6" />
    </div>
    <EmptyState
      v-else-if="!rows.length"
      :title="
        query
          ? __('No receipt by that name', null, CTX)
          : __('Nothing received yet', null, CTX)
      "
      :message="
        query
          ? ''
          : __('Confirm a purchase receipt to add its freight.', null, CTX)
      "
      :action="query ? __('Clear the search', null, CTX) : ''"
      @action="query = ''"
    />
    <ListGroup v-else tag="ul" data-receipt-list>
      <li v-for="row in rows" :key="row.name">
        <ListRow
          :title="row.supplier_name || row.name"
          :subtitle="receiptLine(row)"
          :meta="
            known(row.grand_total)
              ? formatCurrency(row.grand_total, currency)
              : ''
          "
          :selected="picked.has(row.name)"
          role="checkbox"
          :aria-checked="String(picked.has(row.name))"
          :data-receipt-option="row.name"
          @click="toggle(row.name)"
        >
          <template #leading>
            <span
              class="flex size-6 flex-none items-center justify-center rounded-4 border border-outline-gray-3"
              aria-hidden="true"
            >
              <span v-if="picked.has(row.name)" class="lucide-check size-4" />
            </span>
          </template>
        </ListRow>
      </li>
    </ListGroup>

    <!-- The next step says its word at the thumb while something is ticked. -->
    <Button
      v-if="picked.size"
      class="sticky bottom-3 z-10 min-h-12 w-full"
      variant="solid"
      size="lg"
      :label="
        picked.size === 1
          ? __('Add its freight', null, CTX)
          : __('Share a cost over {0}', [picked.size], CTX)
      "
      data-open-charges
      @click="open = true"
    />

    <BottomSheet
      v-model:open="open"
      :title="__('Freight and other costs', null, CTX)"
      :subtitle="pickedLine"
      data-charges-sheet
    >
      <div class="space-y-3">
        <p
          v-if="error"
          role="alert"
          class="rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7"
          data-lcv-error
        >
          {{ error }}
        </p>
        <div class="space-y-2" data-charges-list>
          <div
            v-for="(charge, index) in charges"
            :key="charge.id"
            class="flex items-start gap-2"
            data-charge-row
          >
            <div class="grid min-w-0 flex-1 grid-cols-2 gap-2">
              <Field
                v-model="charge.description"
                :label="__('What for', null, CTX)"
                :data-charge-desc="index"
              />
              <Field
                v-model="charge.amount"
                type="money"
                :currency="currency"
                :label="__('Amount', null, CTX)"
                :data-charge-amount="index"
              />
              <Field
                v-if="accounts.length > 1"
                v-model="charge.expense_account"
                class="col-span-2"
                type="select"
                :label="__('Expense account', null, CTX)"
                :options="accounts"
              />
            </div>
            <button
              v-if="charges.length > 1"
              type="button"
              class="press flex size-11 flex-none items-center justify-center rounded-full text-ink-gray-7"
              :aria-label="__('Remove {0}', [charge.description], CTX)"
              :title="__('Remove {0}', [charge.description], CTX)"
              @click="charges.splice(index, 1)"
            >
              <span class="lucide-trash-2 size-5" aria-hidden="true" />
            </button>
          </div>
          <div class="flex flex-wrap gap-x-2">
            <button
              v-for="kind in kinds"
              :key="kind"
              type="button"
              :class="chipClass(false)"
              data-add-charge
              @click="add(kind)"
            >
              <span class="lucide-plus size-4 flex-none" aria-hidden="true" />
              {{ kind }}
            </button>
          </div>
        </div>
        <Segmented
          v-if="costs"
          v-model="by"
          :options="[
            { value: 'Amount', label: __('By what it cost', null, CTX) },
            { value: 'Qty', label: __('By pieces', null, CTX) },
          ]"
          :label="__('How to share it', null, CTX)"
          data-distribute-mode
        />
        <div v-if="preview" data-lcv-preview>
          <p
            v-if="known(preview.totalNewAmount)"
            class="pb-1 text-sm text-ink-gray-7"
          >
            {{
              __(
                'The goods go from {0} to {1}.',
                [
                  money(preview.totalOriginalAmount),
                  money(preview.totalNewAmount),
                ],
                CTX,
              )
            }}
          </p>
          <ListGroup tag="ul">
            <li
              v-for="row in preview.items.slice(0, all ? undefined : FEW)"
              :key="`${row.purchase_receipt}::${row.receipt_document_item}`"
              data-preview-row
            >
              <ListRow :title="row.item_name" :meta="newCost(row)">
                <template #subtitle>
                  {{
                    __(
                      '{0}, {1} more',
                      [
                        formatQty(row.qty, row.stock_uom),
                        money(row.applicableCharges),
                      ],
                      CTX,
                    )
                  }}
                </template>
              </ListRow>
            </li>
          </ListGroup>
          <Button
            v-if="!all && preview.items.length > FEW"
            class="mt-2 min-h-11 w-full"
            variant="ghost"
            :label="
              __('Show {0} more products', [preview.items.length - FEW], CTX)
            "
            @click="all = true"
          />
        </div>
        <p
          v-if="!read.data?.can_apply_landed_cost"
          class="text-sm text-ink-gray-7"
          data-lcv-readonly
        >
          {{
            __(
              'You can see how it would be shared. Whoever runs the inventory or the accounts saves it.',
              null,
              CTX,
            )
          }}
        </p>
      </div>
      <template #actions>
        <Button
          :label="__('Cancel', null, CTX)"
          variant="ghost"
          size="lg"
          class="min-h-11 w-full"
          @click="open = false"
        />
        <Button
          v-if="read.data?.can_apply_landed_cost"
          :label="
            preview
              ? __('Add {0} to the cost', [money(preview.totalCharges)], CTX)
              : __('Write the amount', null, CTX)
          "
          variant="solid"
          size="lg"
          class="min-h-11 w-full"
          :loading="saving"
          :disabled="!preview"
          data-submit-lcv
          @click="apply"
        />
      </template>
    </BottomSheet>
  </section>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { call, toast } from 'frappe-ui'
import { matchTokens } from '@/vendor/muelle-shell/contracts'
import {
  BottomSheet,
  Button,
  EmptyState,
  Field,
  ListGroup,
  ListRow,
  SearchPanel,
  Segmented,
  chipClass,
} from '@/components/ui'
import { newRequestId } from '@/composables/useTapWrites'
import { formatDate, formatQty } from '@/utils/display'
import { errorText } from '@/utils/errorText'
import { formatCurrency, tenantCurrency } from '@/utils/tenantFormat'
import { CTX, known, percent, previewLandedCost, recordTo } from './profundo'

const props = defineProps({
  /** The page's read of `recibos_para_gastos_importacion`. */
  read: { type: Object, required: true },
})
const emit = defineEmits(['applied'])
const router = useRouter()

const FEW = 6
const KINDS = [
  __('Freight', null, CTX),
  __('Customs', null, CTX),
  __('Insurance', null, CTX),
  __('Handling', null, CTX),
]

const query = ref('')
const panel = ref(false)
const picked = ref(new Set())
const open = ref(false)
const all = ref(false)
const by = ref('Amount')
const error = ref('')
const saving = ref(false)
let id = 0
let requestId = ''

if (!props.read.data && !props.read.loading) props.read.load()

const receipts = computed(() => props.read.data?.receipts || [])
const currency = computed(() => props.read.data?.currency || tenantCurrency())
const money = (value) => formatCurrency(value, currency.value)
const accounts = computed(() => props.read.data?.expense_accounts || [])
const account = computed(
  () =>
    (accounts.value.find((row) => row.default) || accounts.value[0])?.value ||
    '',
)
const costs = computed(() =>
  receipts.value.some((row) => known(row.grand_total)),
)
watch(costs, (seen) => (by.value = seen ? 'Amount' : 'Qty'), {
  immediate: true,
})

const line = (description) => ({
  id: ++id,
  description,
  amount: '',
  expense_account: account.value,
})
const charges = ref([line(KINDS[0])])
const add = (kind) => charges.value.push(line(kind))
const kinds = computed(() =>
  KINDS.filter(
    (kind) => !charges.value.some((row) => row.description === kind),
  ),
)
watch(account, (value) => {
  for (const row of charges.value) row.expense_account ||= value
})

const rows = computed(() =>
  query.value.trim()
    ? receipts.value.filter((row) =>
        matchTokens(query.value, row.supplier_name, row.name),
      )
    : receipts.value,
)
const receiptLine = (row) =>
  [
    formatDate(row.posting_date),
    row.item_count === 1
      ? __('1 product', null, CTX)
      : __('{0} products', [row.item_count], CTX),
  ].join(', ')
const pickedLine = computed(() =>
  [
    ...new Set(
      receipts.value
        .filter((row) => picked.value.has(row.name))
        .map((row) => row.supplier_name || row.name),
    ),
  ].join(', '),
)

function toggle(name) {
  const next = new Set(picked.value)
  if (!next.delete(name)) next.add(name)
  picked.value = next
}

const preview = computed(() =>
  previewLandedCost(
    receipts.value
      .filter((row) => picked.value.has(row.name))
      .flatMap((row) => row.items || []),
    charges.value,
    by.value,
  ),
)
const newCost = (row) =>
  known(row.newRate)
    ? `${money(row.newRate)} (+${percent(row.increasePct)})`
    : ''

// The same charge sent again after a lost answer keeps its id, so it is posted
// once; anything changed is another charge.
watch([picked, charges, by], () => (requestId = ''), { deep: true })

async function apply() {
  if (!preview.value || saving.value) return
  saving.value = true
  error.value = ''
  requestId ||= newRequestId()
  try {
    const answer = await call(
      'doco.workspaces.valuacion_landed_cost.aplicar_gastos_adicionales',
      {
        company: props.read.data.company,
        purchase_receipts: JSON.stringify([...picked.value]),
        charges: JSON.stringify(
          charges.value
            .filter((row) => Number(row.amount) > 0)
            .map((row) => ({
              description: String(row.description || KINDS[0]).trim(),
              amount: Number(row.amount),
              expense_account: row.expense_account || account.value,
            })),
        ),
        distribute_by: by.value,
        request_id: requestId,
      },
    )
    open.value = false
    picked.value = new Set()
    charges.value = [line(KINDS[0])]
    all.value = false
    const to = recordTo('Landed Cost Voucher', answer.voucher)
    toast.success(
      __('{0} added to the cost', [money(answer.total_charges)], CTX),
      to
        ? {
            action: {
              label: __('Open', null, CTX),
              onClick: () => router.push(to),
            },
          }
        : undefined,
    )
    emit('applied')
  } catch (failure) {
    error.value = errorText(failure, __('It was not saved.', null, CTX))
  } finally {
    saving.value = false
  }
}
</script>
