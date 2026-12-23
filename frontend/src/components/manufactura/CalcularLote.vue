<template>
  <!-- How many can be made with what there is, what a lot costs and what it is
       missing: change the recipe or the amount and the answer follows. -->
  <section class="flex flex-col gap-3 pt-3" data-tab-calcular>
    <EmptyState
      v-if="recipes.error && !options.length"
      :state="recipes.refused ? 'denied' : 'error'"
      :title="__('The recipes did not load', null, CTX)"
      :message="recipes.error"
      :action="recipes.refused ? '' : __('Retry', null, CTX)"
      @action="recipes.load()"
    />
    <div
      v-else-if="!options.length && !recipes.data"
      role="status"
      :aria-label="__('Looking for your recipes…', null, CTX)"
      class="skel h-28 rounded-7"
    />
    <EmptyState
      v-else-if="!options.length"
      :title="__('No recipe yet', null, CTX)"
      :message="
        __(
          'A list of materials says what each product takes; with one, this works out the rest.',
          null,
          CTX,
        )
      "
    />
    <template v-else>
      <div class="grid grid-cols-3 gap-2">
        <Field
          v-model="recipe"
          class="col-span-2"
          type="select"
          :label="__('What to make', null, CTX)"
          :options="options"
          data-mrp-bom-select
        />
        <Field
          v-model="amount"
          type="number"
          :label="__('How many', null, CTX)"
          min="0"
          step="any"
          inputmode="decimal"
          data-mrp-qty-input
        />
        <CampoRegistro
          v-model="store"
          class="col-span-3"
          doctype="Warehouse"
          :filters="{ is_group: 0, disabled: 0, company }"
          :label="__('With the material of', null, CTX)"
          :shown="store ? storeName(store) : __('Every store', null, CTX)"
          data-mrp-warehouse
        />
      </div>
      <EmptyState
        v-if="sim.error && !sim.data"
        :state="sim.refused ? 'denied' : 'error'"
        :title="__('It could not be worked out', null, CTX)"
        :message="sim.error"
        :action="sim.refused ? '' : __('Retry', null, CTX)"
        data-mrp-error
        @action="run"
      />
      <div
        v-else-if="!sim.data"
        role="status"
        :aria-label="__('Working it out…', null, CTX)"
        class="space-y-3"
      >
        <div class="skel h-24 rounded-7" />
        <div v-for="n in 4" :key="n" class="skel h-14 rounded-6" />
      </div>
      <template v-else>
        <div
          class="rounded-7 bg-surface-gray-1 px-4 py-3"
          :aria-busy="sim.loading || undefined"
          data-mrp-answer
        >
          <p
            class="num text-4xl font-semibold leading-none"
            :class="
              sim.data.can_build_full_qty ? 'text-ink-gray-9' : 'text-ink-red-7'
            "
          >
            {{ formatQty(sim.data.max_buildable_qty, sim.data.uom) }}
          </p>
          <p class="mt-1 text-sm text-[var(--muelle-on-surface-variant)]">
            {{ answer }}
          </p>
          <p
            v-if="known(sim.data.unit_cost)"
            class="mt-1 text-sm text-ink-gray-8"
            data-mrp-cost
          >
            {{
              __(
                'Each costs {0}, the lot {1}.',
                [
                  money(sim.data.unit_cost),
                  money(sim.data.total_production_cost),
                ],
                CTX,
              )
            }}
          </p>
          <p
            v-if="sim.data.cycle_detected"
            role="alert"
            class="mt-1 text-sm text-ink-amber-8"
            data-mrp-cycle
          >
            {{
              __(
                'This recipe uses itself somewhere inside; the count stops there. Fix the list of materials.',
                null,
                CTX,
              )
            }}
          </p>
        </div>
        <ListGroup v-if="request">
          <ListRow
            icon="lucide-file-text"
            :title="__('Purchase request in draft', null, CTX)"
            :subtitle="request.name || __('Saving…', null, CTX)"
            :to="
              request.name ? recordTo('Material Request', request.name) : null
            "
            data-mrp-draft
          />
        </ListGroup>
        <Button
          v-else-if="mayAsk"
          class="min-h-12 w-full"
          variant="solid"
          size="lg"
          :label="
            known(sim.data.estimated_purchase_cost)
              ? __(
                  'Ask for what is missing, about {0}',
                  [bigMoney(sim.data.estimated_purchase_cost, currency)],
                  CTX,
                )
              : __('Ask for what is missing', null, CTX)
          "
          data-mrp-create-mr
          @click="ask"
        />
        <Segmented
          v-model="view"
          :options="[
            {
              value: 'materials',
              label: __('Materials', null, CTX),
              count: (sim.data.materials || []).length,
            },
            { value: 'recipe', label: __('Recipe', null, CTX) },
          ]"
          :label="__('What it takes', null, CTX)"
        />
        <template v-if="view === 'materials'">
          <ListGroup tag="ul" data-mrp-materials>
            <li v-for="row in materials" :key="row.item_code">
              <ListRow
                :title="row.item_name || row.item_code"
                :subtitle="stockOf(row)"
                :subtitle-lines="2"
                :meta="
                  row.shortage_qty > 0
                    ? __(
                        'Missing {0}',
                        [formatQty(row.shortage_qty, row.uom)],
                        CTX,
                      )
                    : ''
                "
                meta-tone="danger"
                :to="recordTo('Item', row.item_code)"
                :data-mrp-material="row.item_code"
              />
            </li>
          </ListGroup>
        </template>
        <ListGroup v-else tag="ul" data-bom-tree>
          <li
            v-for="node in rows"
            :key="node.id"
            :data-bom-node="node.item_code"
          >
            <ListRow
              v-if="node.holds"
              :title="node.item_name || node.item_code"
              :subtitle="formatQty(node.qty_required, node.uom)"
              :meta="known(node.line_cost) ? money(node.line_cost) : ''"
              :aria-expanded="String(!closed.has(node.id))"
              :style="indent(node)"
              @click="toggle(node.id)"
            >
              <template #leading>
                <span
                  class="lucide-chevron-right size-5 flex-none text-ink-gray-6 transition-transform"
                  :class="closed.has(node.id) ? '' : 'rotate-90'"
                  aria-hidden="true"
                />
              </template>
            </ListRow>
            <ListRow
              v-else
              :title="node.item_name || node.item_code"
              :subtitle="formatQty(node.qty_required, node.uom)"
              :meta="known(node.line_cost) ? money(node.line_cost) : ''"
              :style="indent(node)"
            >
              <template #leading>
                <span class="size-5 flex-none" aria-hidden="true" />
              </template>
              <template v-if="node.cycle_detected" #trailing>
                <StatusChip
                  :label="__('Uses itself', null, CTX)"
                  tone="danger"
                />
              </template>
            </ListRow>
          </li>
        </ListGroup>
      </template>
    </template>
  </section>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { useDebounceFn } from '@vueuse/core'
import { call, toast } from 'frappe-ui'
import {
  Button,
  EmptyState,
  Field,
  ListGroup,
  ListRow,
  Segmented,
  StatusChip,
} from '@/components/ui'
import CampoRegistro from '@/components/inventario/CampoRegistro.vue'
import { useRead } from '@/components/inventario/useRead'
import { bigMoney, known, recordTo } from '@/components/inventario/profundo'
import { storeName } from '@/documentos/profiles/_generic'
import { formatQty } from '@/utils/display'
import { errorText } from '@/utils/errorText'
import { formatCurrency } from '@/utils/tenantFormat'
import { API, CTX, openRows } from './piso'

const props = defineProps({
  company: { type: String, default: '' },
  currency: { type: String, default: '' },
  orders: { type: Array, default: () => [] },
})

const again = () => __('Try again in a moment.', null, CTX)
const recipes = useRead(
  () => call(`${API}.listar_boms_activas`, { company: props.company }),
  again,
)
const sim = useRead(
  (params) => call(`${API}.simular_faltantes_mrp`, params),
  again,
)
recipes.load()

const recipe = ref('')
const amount = ref(10)
const store = ref('')
const view = ref('materials')
const closed = ref(new Set())
const request = ref(null)
const money = (value) => formatCurrency(value, props.currency)

// The active recipes, and the ones an open order uses even when they are not.
const options = computed(() => {
  // Until the recipes are in there is nothing to choose from: what an order
  // uses would win the first place only by arriving first.
  if (!recipes.data && !recipes.error) return []
  const all = new Map()
  for (const row of recipes.data?.boms || [])
    all.set(row.name, row.item_name || row.item_code || row.name)
  for (const order of props.orders)
    if (order.bom_no && !all.has(order.bom_no))
      all.set(order.bom_no, order.item_name || order.production_item)
  const names = [...all.values()]
  return [...all].map(([value, label]) => ({
    value,
    // Two recipes of one product are told apart by their number.
    label:
      names.filter((name) => name === label).length > 1
        ? `${label} (${value})`
        : label,
  }))
})
watch(options, (list) => (recipe.value ||= list[0]?.value || ''), {
  immediate: true,
})

function run() {
  request.value = null
  if (!recipe.value || !(Number(amount.value) > 0)) return
  sim.load({
    bom_no: recipe.value,
    target_qty: Number(amount.value),
    warehouse: store.value,
    company: props.company,
  })
}
const runSoon = useDebounceFn(run, 250)
watch(
  [recipe, store],
  () => {
    closed.value = new Set()
    sim.data = null
    run()
  },
  { immediate: true },
)
watch(amount, runSoon)

const answer = computed(() => {
  const { limiting_item_name: name, limiting_item: code } = sim.data
  if (sim.data.can_build_full_qty)
    return __(
      'There is material for the {0}.',
      [formatQty(sim.data.target_qty, sim.data.uom)],
      CTX,
    )
  return name || code
    ? __(
        'can be made today of {0}: {1} runs out first',
        [formatQty(sim.data.target_qty), name || code],
        CTX,
      )
    : __('can be made today of {0}', [formatQty(sim.data.target_qty)], CTX)
})
// What is missing leads; the rest is only there to be checked.
const materials = computed(() =>
  [...(sim.data.materials || [])].sort(
    (a, b) => (b.shortage_qty > 0) - (a.shortage_qty > 0),
  ),
)
const stockOf = (row) =>
  [
    __(
      '{0} of {1}',
      [formatQty(row.available_qty), formatQty(row.qty_required, row.uom)],
      CTX,
    ),
    row.reserved_qty > 0 &&
      __('{0} set aside', [formatQty(row.reserved_qty)], CTX),
    row.ordered_qty > 0 &&
      __('{0} on order', [formatQty(row.ordered_qty)], CTX),
  ]
    .filter(Boolean)
    .join(', ')
const rows = computed(() =>
  openRows(sim.data.explosion?.nodes || [], closed.value),
)
const indent = (node) => ({ paddingLeft: `${16 + (node.level - 1) * 20}px` })
function toggle(id) {
  const next = new Set(closed.value)
  if (!next.delete(id)) next.add(id)
  closed.value = next
}

const mayAsk = computed(
  () =>
    sim.data.shortages?.length > 0 &&
    sim.data.capabilities?.create_material_request !== false,
)
async function ask() {
  request.value = {}
  try {
    request.value = await call(`${API}.crear_borrador_abasto_mrp`, {
      items: sim.data.shortages.map((row) => ({
        item_code: row.item_code,
        qty: row.shortage_qty,
        uom: row.uom,
        warehouse: store.value,
        rate: row.unit_cost,
      })),
      doc_kind: 'material_request',
      company: props.company || sim.data.company || '',
    })
  } catch (failure) {
    request.value = null
    toast.error(errorText(failure, __('It was not saved.', null, CTX)))
  }
}
</script>
