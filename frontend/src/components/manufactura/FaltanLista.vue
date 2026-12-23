<template>
  <!-- What the open orders are missing, all together, and the one step that
       solves it: a purchase request in draft with every line. -->
  <section class="flex flex-col gap-3 pt-3" data-tab-faltantes>
    <EmptyState
      v-if="!rows.length"
      :title="__('No material is missing', null, CTX)"
      :message="__('What you have covers the orders that are open.', null, CTX)"
    />
    <template v-else>
      <ListGroup tag="ul" data-shortfalls-list>
        <li v-for="row in rows" :key="`${row.item_code}-${row.warehouse}`">
          <ListRow
            :title="row.item_name || row.item_code"
            :subtitle="lineOf(row)"
            :subtitle-lines="2"
            :meta="
              __(
                'Missing {0}',
                [formatQty(row.shortfall_qty, row.stock_uom)],
                CTX,
              )
            "
            meta-tone="danger"
            :to="recordTo('Item', row.item_code)"
            :data-shortfall-row="row.item_code"
          />
        </li>
      </ListGroup>
      <ListGroup v-if="request">
        <ListRow
          icon="lucide-file-text"
          :title="__('Purchase request in draft', null, CTX)"
          :subtitle="request.material_request || __('Saving…', null, CTX)"
          :to="
            request.material_request
              ? recordTo('Material Request', request.material_request)
              : null
          "
          data-draft-request
        />
      </ListGroup>
      <Button
        v-else-if="board.can_request_materials"
        class="sticky bottom-3 z-10 min-h-12 w-full"
        variant="solid"
        size="lg"
        :label="
          known(cost)
            ? __('Ask for what is missing, about {0}', [cost], CTX)
            : __('Ask for what is missing', null, CTX)
        "
        data-create-purchase-request
        @click="ask"
      />
    </template>
  </section>
</template>

<script setup>
import { computed, ref } from 'vue'
import { call, toast } from 'frappe-ui'
import { Button, EmptyState, ListGroup, ListRow } from '@/components/ui'
import { newRequestId } from '@/composables/useTapWrites'
import { storeName } from '@/documentos/profiles/_generic'
import { formatQty } from '@/utils/display'
import { errorText } from '@/utils/errorText'
import { bigMoney, known, recordTo } from '@/components/inventario/profundo'
import { API, CTX } from './piso'

const props = defineProps({
  /** The answer of `tablero_produccion`. */
  board: { type: Object, required: true },
})

const request = ref(null)
let requestId = ''

const rows = computed(() => props.board.shortfalls || [])
const cost = computed(() => {
  if (!rows.value.some((row) => known(row.estimated_cost))) return null
  return bigMoney(
    rows.value.reduce((sum, row) => sum + (Number(row.estimated_cost) || 0), 0),
    props.board.currency,
  )
})
const lineOf = (row) =>
  [
    __(
      '{0} of {1} in {2}',
      [
        formatQty(row.available_qty),
        formatQty(row.required_qty, row.stock_uom),
        storeName(row.warehouse) || __('no store', null, CTX),
      ],
      CTX,
    ),
    row.work_order_count > 1 &&
      __('for {0} orders', [row.work_order_count], CTX),
  ]
    .filter(Boolean)
    .join(', ')

async function ask() {
  request.value = {}
  requestId ||= newRequestId()
  try {
    request.value = await call(`${API}.solicitar_faltantes_borrador`, {
      company: props.board.company,
      items: rows.value.map((row) => ({
        item_code: row.item_code,
        qty: row.shortfall_qty,
        warehouse: row.warehouse,
        stock_uom: row.stock_uom,
      })),
      request_id: requestId,
    })
    requestId = ''
  } catch (failure) {
    request.value = null
    toast.error(errorText(failure, __('It was not saved.', null, CTX)))
  }
}
</script>
