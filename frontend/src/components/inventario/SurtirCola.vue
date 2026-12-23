<template>
  <!-- What has to leave a store: customers' orders and transfers between
       stores, the late ones first. «Preparar» leaves the delivery or the
       transfer in draft; a row that has one opens it. -->
  <section class="flex flex-col gap-3 pt-3" data-surtido-queue>
    <SearchPanel
      v-model:open="panel"
      class="-mx-3.5"
      :query="query"
      :placeholder="__('Search a customer, store or number', null, CTX)"
      @update:query="(value) => (query = value)"
    >
      <template v-if="store" #active>
        <button
          type="button"
          :class="chipClass(true)"
          :aria-label="__('Remove filter {0}', [storeLabel(store)], CTX)"
          @click="store = ''"
        >
          {{ storeLabel(store) }}
          <span class="lucide-x -mr-1 size-4 flex-none" aria-hidden="true" />
        </button>
      </template>
      <ChipGroup
        v-if="storeOptions.length > 1"
        :label="__('Store', null, CTX)"
        :model-value="store"
        :options="[{ value: '', label: __('All', null, CTX) }, ...storeOptions]"
        :allow-empty="false"
        testid="surtir-bodega"
        @update:model-value="(value) => (store = value)"
      />
    </SearchPanel>

    <EmptyState
      v-if="read.error && !read.data"
      :state="read.refused ? 'denied' : 'error'"
      :title="
        read.refused
          ? __('This is not in your access', null, CTX)
          : __('The queue did not load', null, CTX)
      "
      :message="read.error"
      :action="read.refused ? '' : __('Retry', null, CTX)"
      @action="read.load()"
    />
    <div
      v-else-if="!read.data"
      role="status"
      :aria-label="__('Looking for what to prepare…', null, CTX)"
      class="space-y-3"
    >
      <div v-for="n in 6" :key="n" class="skel h-14 rounded-6" />
    </div>
    <template v-else>
      <FilterChips
        v-if="waiting.length"
        class="-mx-4"
        :model-value="filter"
        :chips="chips"
        :label="__('What to prepare', null, CTX)"
        data-stage-chips
        @update:model-value="(value) => (filter = value)"
      />
      <EmptyState
        v-if="!rows.length"
        :title="
          waiting.length
            ? __('Nothing here with that', null, CTX)
            : __('Nothing left to prepare', null, CTX)
        "
        :action="waiting.length ? __('See everything', null, CTX) : ''"
        @action="(query = ''), (filter = ''), (store = '')"
      />
      <ListGroup v-else tag="ul" data-queue-list>
        <li
          v-for="row in rows"
          :key="keyOf(row)"
          class="flex items-center gap-1 pr-3"
          data-queue-row
        >
          <ListRow
            class="min-w-0 flex-1"
            :title="titleOf(row)"
            :subtitle-lines="2"
            :to="recordTo(row.source_doctype, row.source_name)"
          >
            <template #subtitle>
              <span
                v-if="row.required_date"
                :class="row.urgent ? 'text-ink-red-7' : ''"
                >{{ whenOf(row) }}, </span
              >{{ workOf(row) }}
            </template>
          </ListRow>
          <RouterLink
            v-if="row.draft_name && draftTo(row)"
            :to="draftTo(row)"
            :class="chipClass(false)"
            :aria-label="__('Open the draft {0}', [row.draft_name], CTX)"
            :title="__('Open the draft {0}', [row.draft_name], CTX)"
            :data-queue-draft="row.source_name"
          >
            {{ __('Open', null, CTX) }}
          </RouterLink>
          <StatusChip
            v-else-if="row.has_draft"
            :label="__('In draft', null, CTX)"
            tone="neutral"
          />
          <Button
            v-else-if="mayPrepare(row)"
            class="min-h-11 flex-none"
            :label="__('Prepare', null, CTX)"
            :title="
              isTransfer(row)
                ? __('Leaves the transfer in draft', null, CTX)
                : __('Leaves the delivery in draft', null, CTX)
            "
            :data-queue-action="row.source_name"
            @click="prepare(row)"
          />
        </li>
      </ListGroup>
    </template>
  </section>
</template>

<script setup>
import { computed, ref } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import { call, toast } from 'frappe-ui'
import { matchTokens } from '@/vendor/muelle-shell/contracts'
import {
  Button,
  ChipGroup,
  EmptyState,
  FilterChips,
  ListGroup,
  ListRow,
  SearchPanel,
  StatusChip,
  chipClass,
} from '@/components/ui'
import { useReloadOnReturn } from '@/composables/reloadOnReturn'
import { storeName } from '@/documentos/profiles/_generic'
import { formatDate } from '@/utils/display'
import { errorText } from '@/utils/errorText'
import {
  API,
  CTX,
  pieces,
  queueCounts,
  recordTo,
  stores,
  waitsAt,
  withDraft,
} from './profundo'

const props = defineProps({
  /** The page's read of `cola_surtido_bodegas`. */
  read: { type: Object, required: true },
})
const router = useRouter()
const query = ref('')
const panel = ref(false)
const filter = ref('')
const store = ref('')

if (!props.read.loading) props.read.load()
useReloadOnReturn(() => props.read.load())

const isTransfer = (row) => row.source_doctype === 'Material Request'
const keyOf = (row) => `${row.source_doctype}::${row.source_name}`
const titleOf = (row) =>
  isTransfer(row)
    ? __('To {0}', [storeName(row.target_warehouse || row.counterparty)], CTX)
    : row.counterparty
const whenOf = (row) =>
  row.urgent
    ? __('Was for {0}', [formatDate(row.required_date)], CTX)
    : __('For {0}', [formatDate(row.required_date)], CTX)
const workOf = (row) =>
  [
    pieces(row.pending_qty),
    row.item_count > 1 && __('{0} products', [row.item_count], CTX),
    row.source_warehouse &&
      __('from {0}', [storeName(row.source_warehouse)], CTX),
  ]
    .filter(Boolean)
    .join(', ')
const draftTo = (row) => recordTo(row.draft_doctype, row.draft_name)
const mayPrepare = (row) =>
  isTransfer(row)
    ? props.read.data.can_create_transfer
    : props.read.data.can_create_delivery

const items = computed(() => props.read.data?.items || [])
const waiting = computed(() =>
  items.value.filter((row) => waitsAt(row, store.value)),
)
// A store shows here when something waits at it.
const storeOptions = computed(() =>
  stores(props.read.data?.warehouses).filter((option) =>
    items.value.some((row) => waitsAt(row, option.value)),
  ),
)
const storeLabel = (name) => storeName(name)
const chips = computed(() => {
  const count = queueCounts(waiting.value)
  return [
    { value: '', label: __('All', null, CTX), count: count[''] },
    { value: 'urgent', label: __('Late', null, CTX) },
    { value: 'pick', label: __('To prepare', null, CTX) },
    { value: 'pack', label: __('In draft', null, CTX) },
    { value: 'ship', label: __('Partly out', null, CTX) },
  ]
    .map((chip) => ({ ...chip, count: count[chip.value] }))
    .filter((chip) => !chip.value || chip.count || chip.value === filter.value)
})
const rows = computed(() =>
  waiting.value.filter(
    (row) =>
      (!filter.value ||
        (filter.value === 'urgent'
          ? row.urgent
          : row.stage === filter.value)) &&
      (!query.value.trim() ||
        matchTokens(
          query.value,
          titleOf(row),
          row.source_name,
          row.source_warehouse,
        )),
  ),
)

const put = (key, change) =>
  props.read.patch(({ items: all }) => ({
    items: all.map((row) => (keyOf(row) === key ? change(row) : row)),
  }))

// The row has its draft at the tap; a refusal gives it back as it was.
async function prepare(row) {
  const key = keyOf(row)
  put(key, (one) => withDraft(one))
  try {
    const answer = await call(`${API}.crear_borrador_entrega_o_traslado`, {
      source_doctype: row.source_doctype,
      source_name: row.source_name,
      source_warehouse: row.source_warehouse || '',
      target_warehouse: row.target_warehouse || '',
      company: props.read.data.company || '',
    })
    put(key, (one) => withDraft(one, answer.doctype, answer.name))
    const to = recordTo(answer.doctype, answer.name)
    toast.success(
      isTransfer(row)
        ? __('Transfer in draft', null, CTX)
        : __('Delivery in draft', null, CTX),
      to
        ? {
            action: {
              label: __('Open', null, CTX),
              onClick: () => router.push(to),
            },
          }
        : undefined,
    )
  } catch (failure) {
    put(key, () => row)
    toast.error(errorText(failure, __('It was not saved.', null, CTX)))
  }
}
</script>
