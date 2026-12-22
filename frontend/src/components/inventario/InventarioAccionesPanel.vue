<template>
  <section
    v-if="variant === 'queue'"
    class="space-y-5"
    aria-label="Surtido y traslados entre bodegas"
    data-surtido-queue
  >
    <div
      v-if="queueDraftSuccess"
      role="status"
      class="space-y-1 rounded-7 border border-outline-gray-2 bg-surface-green-2 p-4 text-sm text-ink-green-8"
      data-queue-draft-success
    >
      <p class="font-semibold">
        Borrador creado correctamente ({{ queueDraftSuccess.name }})
      </p>
      <p>
        {{ queueDraftSuccess.mensaje }} ·
        {{ queueDraftSuccess.item_count }} renglón(es) ·
        {{ formatQty(queueDraftSuccess.total_qty) }} pzas.
      </p>
    </div>

    <p
      v-if="queueError"
      role="alert"
      class="rounded-7 bg-surface-red-1 p-4 text-sm text-ink-red-7"
      data-queue-error
    >
      {{ queueError }}
    </p>

    <div
      v-else-if="queueLoading && !queueLoaded"
      role="status"
      aria-label="Cargando cola de surtido…"
      class="space-y-3"
    >
      <div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div
          v-for="n in 4"
          :key="n"
          class="h-24 animate-pulse rounded-7 bg-surface-gray-2"
        />
      </div>
      <div class="h-44 animate-pulse rounded-7 bg-surface-gray-2" />
    </div>

    <template v-else>
      <KpiGrid data-queue-kpis>
        <KpiTile
          label="Por surtir"
          :value="formatQty(queueKpis.pick)"
          hint="Listos para recolección"
          :tone="queueKpis.pick > 0 ? 'warning' : 'neutral'"
        />
        <KpiTile
          label="En empaque"
          :value="formatQty(queueKpis.pack)"
          hint="Con borrador preparado"
          tone="neutral"
        />
        <KpiTile
          label="Por enviar"
          :value="formatQty(queueKpis.ship)"
          hint="En avance parcial"
          tone="neutral"
        />
        <KpiTile
          label="Urgentes hoy"
          :value="formatQty(queueKpis.urgentes)"
          :hint="`${formatQty(queueKpis.total)} en cola`"
          :tone="queueKpis.urgentes > 0 ? 'danger' : 'success'"
        />
      </KpiGrid>

      <div
        class="flex flex-col gap-3 rounded-7 border border-outline-gray-2 bg-surface-gray-1 p-3 sm:flex-row sm:items-end sm:justify-between"
      >
        <FilterChips
          v-model="stageFilter"
          :chips="STAGE_CHIPS"
          label="Etapa de surtido"
          :deselectable="false"
          inline
          data-stage-chips
        />
        <label
          class="flex flex-col gap-1 text-xs font-medium text-ink-gray-7 sm:w-64"
        >
          Bodega
          <select
            v-model="queueWarehouse"
            data-queue-warehouse-filter
            class="min-h-10 rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-sm text-ink-gray-9"
          >
            <option value="">Todas las bodegas</option>
            <option
              v-for="wh in queueWarehouses"
              :key="wh.value"
              :value="wh.value"
            >
              {{ wh.label }}
            </option>
          </select>
        </label>
      </div>

      <section class="space-y-3" aria-label="Documentos pendientes de surtido">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 class="text-base font-semibold text-ink-gray-9">
            Cola de surtido y traslados
          </h2>
          <Button
            label="Actualizar"
            variant="subtle"
            size="sm"
            :loading="queueLoading"
            data-refresh-queue
            @click="loadQueue"
          />
        </div>

        <EmptyState
          v-if="!queueItems.length"
          state="empty"
          title="Sin pendientes de surtido"
          message="No hay solicitudes de traslado ni pedidos confirmados pendientes en esta vista."
        />

        <div
          v-else
          class="overflow-hidden rounded-7 border border-outline-gray-2 bg-surface-base"
        >
          <ul class="divide-y divide-outline-gray-1 sm:hidden" data-queue-cards>
            <li
              v-for="row in queueItems"
              :key="`${row.source_doctype}::${row.source_name}`"
              class="space-y-2 p-4"
              data-queue-row
            >
              <div class="flex items-start justify-between gap-2">
                <div class="min-w-0">
                  <p class="font-medium text-ink-gray-9">
                    {{ row.counterparty }}
                  </p>
                  <p class="text-xs text-ink-gray-7">
                    {{ row.source_name }} · {{ row.tipo_label }}
                  </p>
                </div>
                <StatusChip
                  :label="row.stage_label"
                  :tone="stageTone(row.stage)"
                />
              </div>
              <div
                class="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-gray-7"
              >
                <span>
                  {{ formatQty(row.pending_qty) }} pzas pendientes ·
                  {{ formatDate(row.required_date) }}
                </span>
                <StatusChip v-if="row.urgent" label="Urgente" tone="danger" />
              </div>
              <div class="pt-1">
                <Button
                  :label="row.action_label"
                  variant="subtle"
                  size="sm"
                  :loading="creatingDocKey === docKey(row)"
                  :disabled="!canCreateForRow(row)"
                  :data-queue-action="row.source_name"
                  @click="createFulfillmentDraft(row)"
                />
              </div>
            </li>
          </ul>

          <div class="hidden overflow-x-auto sm:block" data-queue-table>
            <table class="w-full text-left text-sm">
              <thead>
                <tr
                  class="border-b border-outline-gray-2 bg-surface-gray-1 text-xs font-medium text-ink-gray-7"
                >
                  <th class="px-4 py-2.5">Folio y destino</th>
                  <th class="px-4 py-2.5">Tipo</th>
                  <th class="px-4 py-2.5">Bodega</th>
                  <th class="px-4 py-2.5">Etapa</th>
                  <th class="px-4 py-2.5 text-right">Pendiente</th>
                  <th class="px-4 py-2.5">Fecha</th>
                  <th class="px-4 py-2.5 text-right">Acción</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-outline-gray-1">
                <tr
                  v-for="row in queueItems"
                  :key="`${row.source_doctype}::${row.source_name}`"
                  class="hover:bg-surface-gray-1"
                  data-queue-row
                >
                  <td class="px-4 py-3">
                    <p class="font-medium text-ink-gray-9">
                      {{ row.counterparty }}
                    </p>
                    <p class="text-xs text-ink-gray-7">
                      {{ row.source_name }} · {{ row.item_count }} renglón(es)
                    </p>
                  </td>
                  <td class="px-4 py-3 text-ink-gray-7">
                    {{ row.tipo_label }}
                  </td>
                  <td class="px-4 py-3 text-xs text-ink-gray-7">
                    {{ row.source_warehouse || '—' }}
                    <template v-if="row.target_warehouse">
                      → {{ row.target_warehouse }}
                    </template>
                  </td>
                  <td class="px-4 py-3">
                    <div class="flex flex-wrap items-center gap-1.5">
                      <StatusChip
                        :label="row.stage_label"
                        :tone="stageTone(row.stage)"
                      />
                      <StatusChip
                        v-if="row.urgent"
                        label="Urgente"
                        tone="danger"
                      />
                    </div>
                  </td>
                  <td class="px-4 py-3 text-right tabular-nums text-ink-gray-9">
                    {{ formatQty(row.pending_qty) }} pzas
                  </td>
                  <td class="px-4 py-3 text-xs text-ink-gray-7">
                    {{ formatDate(row.required_date) }}
                  </td>
                  <td class="px-4 py-3 text-right">
                    <Button
                      :label="row.action_label"
                      variant="subtle"
                      size="sm"
                      :loading="creatingDocKey === docKey(row)"
                      :disabled="!canCreateForRow(row)"
                      :data-queue-action="row.source_name"
                      @click="createFulfillmentDraft(row)"
                    />
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </template>
  </section>

  <BottomSheet
    v-else
    :open="open"
    :title="drawerTitle"
    :subtitle="drawerSubtitle"
    data-dead-stock-action-sheet
    @update:open="emit('update:open', $event)"
  >
    <div v-if="item" class="space-y-4">
      <div
        class="rounded-7 border border-outline-gray-2 bg-surface-gray-1 p-3 text-sm"
      >
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <p class="font-semibold text-ink-gray-9">{{ item.item_name }}</p>
            <p class="text-xs text-ink-gray-7">
              {{ item.item_code }} · {{ item.warehouse }}
            </p>
          </div>
          <StatusChip :label="`${item.oldest_age_days} d`" tone="danger" />
        </div>
        <div
          class="mt-2 flex items-baseline justify-between border-t border-outline-gray-2 pt-2 text-xs text-ink-gray-7"
        >
          <span>
            {{ formatQty(item.dead_stock_qty) }}
            {{ item.stock_uom || 'pzas' }} quietas
          </span>
          <strong class="text-sm tabular-nums text-ink-red-7">
            {{ money(item.dead_stock_value) }}
          </strong>
        </div>
      </div>

      <Segmented
        v-model="currentMode"
        :options="ACTION_TABS"
        label="Acción sobre producto quieto"
        data-action-mode-tabs
      />

      <p
        v-if="actionError"
        role="alert"
        class="rounded-7 bg-surface-red-1 p-3 text-sm text-ink-red-7"
        data-action-error
      >
        {{ actionError }}
      </p>

      <div
        v-if="actionSuccess"
        role="status"
        class="space-y-1 rounded-7 border border-outline-gray-2 bg-surface-green-2 p-3 text-sm text-ink-green-8"
        data-action-success
      >
        <p class="font-semibold">{{ actionSuccess.title }}</p>
        <p>{{ actionSuccess.detail }}</p>
      </div>

      <div
        v-if="currentMode === 'trasladar'"
        class="space-y-3"
        data-panel-trasladar
      >
        <label class="flex flex-col gap-1 text-xs font-medium text-ink-gray-7">
          Bodega de origen
          <input
            :value="item.warehouse"
            type="text"
            readonly
            class="min-h-10 rounded-6 border border-outline-gray-2 bg-surface-gray-1 px-3 text-sm text-ink-gray-8"
          />
        </label>

        <label class="flex flex-col gap-1 text-xs font-medium text-ink-gray-7">
          Bodega de destino
          <select
            v-model="transferForm.target_warehouse"
            data-transfer-target
            class="min-h-10 rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-sm text-ink-gray-9"
          >
            <option value="">Selecciona bodega destino</option>
            <option
              v-for="wh in targetWarehouseOptions"
              :key="wh.value"
              :value="wh.value"
            >
              {{ wh.label }}
            </option>
          </select>
        </label>

        <label class="flex flex-col gap-1 text-xs font-medium text-ink-gray-7">
          Cantidad a trasladar
          <input
            v-model.number="transferForm.qty"
            type="number"
            min="0.01"
            step="any"
            data-transfer-qty
            class="min-h-10 rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-right text-sm tabular-nums text-ink-gray-9"
          />
        </label>
      </div>

      <div
        v-else-if="currentMode === 'liquidar'"
        class="space-y-3"
        data-panel-liquidar
      >
        <div class="flex flex-wrap gap-1.5">
          <button
            v-for="pct in DISCOUNT_PRESETS"
            :key="pct"
            type="button"
            class="press rounded-full border border-outline-gray-2 px-3 py-1 text-xs font-medium"
            :class="
              markdownForm.discount_pct === pct
                ? 'border-outline-gray-4 bg-surface-gray-3 text-ink-gray-9'
                : 'bg-surface-gray-1 text-ink-gray-8 hover:bg-surface-gray-2'
            "
            :data-discount-preset="pct"
            @click="selectDiscount(pct)"
          >
            -{{ pct }}%
          </button>
        </div>

        <div class="flex items-end gap-2">
          <label
            class="flex flex-1 flex-col gap-1 text-xs font-medium text-ink-gray-7"
          >
            Descuento sugerido (%)
            <input
              v-model.number="markdownForm.discount_pct"
              type="number"
              min="1"
              max="95"
              step="1"
              data-discount-input
              class="min-h-10 rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-right text-sm tabular-nums text-ink-gray-9"
            />
          </label>
          <Button
            label="Recalcular"
            variant="subtle"
            :loading="markdownLoading"
            data-recalc-markdown
            @click="fetchMarkdownSuggestion"
          />
        </div>

        <div
          v-if="markdownPreview"
          class="space-y-2 rounded-7 border border-outline-gray-2 bg-surface-gray-1 p-3 text-sm"
          data-markdown-preview
        >
          <div class="grid grid-cols-2 gap-2">
            <div>
              <p class="text-xs text-ink-gray-7">Precio actual</p>
              <p class="font-medium tabular-nums text-ink-gray-9">
                {{ money(markdownPreview.current_price) }}
              </p>
            </div>
            <div>
              <p class="text-xs text-ink-gray-7">Costo de valuación</p>
              <p class="font-medium tabular-nums text-ink-gray-9">
                {{ money(markdownPreview.valuation_rate) }}
              </p>
            </div>
            <div>
              <p class="text-xs text-ink-gray-7">Precio liquidación</p>
              <p class="font-semibold tabular-nums text-ink-gray-9">
                {{ money(markdownPreview.suggested_price) }}
              </p>
            </div>
            <div>
              <p class="text-xs text-ink-gray-7">Margen estimado</p>
              <p
                class="font-semibold tabular-nums"
                :class="marginTone"
                data-markdown-margin
              >
                {{ money(markdownPreview.margin_amount) }}
                <template v-if="markdownPreview.margin_pct != null"
                  >({{ formatNum(markdownPreview.margin_pct) }}%)</template
                >
              </p>
            </div>
          </div>

          <p
            v-if="markdownPreview.below_cost"
            role="alert"
            class="rounded-6 bg-surface-red-1 p-2.5 text-xs font-medium text-ink-red-7"
            data-below-cost-warning
          >
            {{ markdownPreview.warning }}
          </p>
        </div>
      </div>

      <div v-else class="space-y-3" data-panel-reorden>
        <label class="flex flex-col gap-1 text-xs font-medium text-ink-gray-7">
          Bodega
          <select
            v-model="reorderForm.warehouse"
            data-reorder-warehouse
            class="min-h-10 rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-sm text-ink-gray-9"
          >
            <option
              v-for="wh in allWarehouseOptions"
              :key="wh.value"
              :value="wh.value"
            >
              {{ wh.label }}
            </option>
          </select>
        </label>

        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label
            class="flex flex-col gap-1 text-xs font-medium text-ink-gray-7"
          >
            Nivel mínimo (0 pausa reorden)
            <input
              v-model.number="reorderForm.reorder_level"
              type="number"
              min="0"
              step="any"
              data-reorder-level
              class="min-h-10 rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-right text-sm tabular-nums text-ink-gray-9"
            />
          </label>
          <label
            class="flex flex-col gap-1 text-xs font-medium text-ink-gray-7"
          >
            Cantidad a pedir
            <input
              v-model.number="reorderForm.reorder_qty"
              type="number"
              min="0"
              step="any"
              data-reorder-qty
              class="min-h-10 rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-right text-sm tabular-nums text-ink-gray-9"
            />
          </label>
        </div>
      </div>
    </div>

    <template #actions>
      <Button
        label="Cerrar"
        variant="ghost"
        size="lg"
        class="min-h-11 w-full"
        @click="emit('update:open', false)"
      />
      <Button
        v-if="currentMode === 'trasladar'"
        label="Crear borrador de traslado"
        variant="solid"
        size="lg"
        class="min-h-11 w-full"
        :loading="actionSaving"
        :disabled="!transferForm.target_warehouse || !(transferForm.qty > 0)"
        data-submit-transfer
        @click="submitTransfer"
      />
      <Button
        v-else-if="currentMode === 'liquidar'"
        label="Guardar borrador de liquidación"
        variant="solid"
        size="lg"
        class="min-h-11 w-full"
        :loading="actionSaving"
        :disabled="
          !(markdownForm.discount_pct > 0 && markdownForm.discount_pct < 100)
        "
        data-submit-markdown
        @click="submitMarkdownDraft"
      />
      <Button
        v-else
        label="Guardar nivel de reorden"
        variant="solid"
        size="lg"
        class="min-h-11 w-full"
        :loading="actionSaving"
        :disabled="!reorderForm.warehouse || reorderForm.reorder_level < 0"
        data-submit-reorder
        @click="submitReorder"
      />
    </template>
  </BottomSheet>
</template>

<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { call } from 'frappe-ui'
import {
  BottomSheet,
  Button,
  EmptyState,
  FilterChips,
  KpiGrid,
  KpiTile,
  Segmented,
  StatusChip,
} from '@/components/ui'
import { errorText } from '@/utils/errorText'
import {
  formatCurrency,
  formatLocaleDate,
  formatNumber,
  tenantCurrency,
} from '@/utils/tenantFormat'

const API_BASE = 'doco.workspaces.inventario_profundidad'

const ACTION_TABS = [
  { value: 'trasladar', label: 'Trasladar' },
  { value: 'liquidar', label: 'Liquidar' },
  { value: 'reorden', label: 'Reorden' },
]

const STAGE_CHIPS = [
  { value: 'todos', label: 'Todos' },
  { value: 'pick', label: 'Por surtir' },
  { value: 'pack', label: 'Empaque' },
  { value: 'ship', label: 'Por enviar' },
]

const DISCOUNT_PRESETS = [15, 20, 30, 50]

const props = defineProps({
  variant: { type: String, default: 'drawer' },
  open: { type: Boolean, default: false },
  actionMode: { type: String, default: 'trasladar' },
  item: { type: Object, default: null },
  warehouses: { type: Array, default: () => [] },
  company: { type: String, default: '' },
  currency: { type: String, default: '' },
  initialWarehouse: { type: String, default: '' },
})

const emit = defineEmits(['update:open', 'completed'])

const currentMode = ref(props.actionMode || 'trasladar')
const actionSaving = ref(false)
const actionError = ref('')
const actionSuccess = ref(null)

const transferForm = reactive({
  target_warehouse: '',
  qty: 1,
})

const markdownForm = reactive({
  discount_pct: 20,
})
const markdownLoading = ref(false)
const markdownPreview = ref(null)

const reorderForm = reactive({
  warehouse: '',
  reorder_level: 0,
  reorder_qty: 0,
})

const queueWarehouse = ref(props.initialWarehouse || '')
const stageFilter = ref('todos')
const queueLoading = ref(false)
const queueLoaded = ref(false)
const queueError = ref('')
const queueItems = ref([])
const queueWarehouses = ref([])
const queueKpis = ref({
  total: 0,
  pick: 0,
  pack: 0,
  ship: 0,
  urgentes: 0,
})
const canCreateTransfer = ref(false)
const canCreateDelivery = ref(false)
const creatingDocKey = ref('')
const queueDraftSuccess = ref(null)

const effectiveCurrency = computed(() => props.currency || tenantCurrency())

const allWarehouseOptions = computed(() => {
  const list = [...(props.warehouses || [])]
  if (
    props.item?.warehouse &&
    !list.some((w) => w.value === props.item.warehouse)
  ) {
    list.unshift({ value: props.item.warehouse, label: props.item.warehouse })
  }
  return list
})

const targetWarehouseOptions = computed(() =>
  allWarehouseOptions.value.filter((w) => w.value !== props.item?.warehouse),
)

const drawerTitle = computed(() => {
  if (currentMode.value === 'liquidar') return 'Sugerir liquidación'
  if (currentMode.value === 'reorden') return 'Ajustar punto de reorden'
  return 'Trasladar inventario quieto'
})

const drawerSubtitle = computed(() => {
  if (currentMode.value === 'liquidar') {
    return 'Calcula un descuento seguro y guarda una regla desactivada para revisión.'
  }
  if (currentMode.value === 'reorden') {
    return 'Define el mínimo y la cantidad de reposición para evitar sobreinventario.'
  }
  return 'Genera un traslado en borrador para mover mercancía a otra bodega.'
})

const marginTone = computed(() => {
  const margin = markdownPreview.value?.margin_amount
  if (margin === null || margin === undefined) return 'text-ink-gray-9'
  return markdownPreview.value.below_cost
    ? 'text-ink-red-7'
    : 'text-ink-green-8'
})

function money(value) {
  return formatCurrency(value, effectiveCurrency.value)
}

function formatNum(value) {
  return formatNumber(Number(value) || 0, { maximumFractionDigits: 1 })
}

function formatQty(value) {
  return formatNumber(Number(value) || 0, { maximumFractionDigits: 2 })
}

function formatDate(value) {
  if (!value) return '—'
  return formatLocaleDate(`${String(value).slice(0, 10)}T12:00:00`) || value
}

function stageTone(stage) {
  if (stage === 'pick') return 'warning'
  if (stage === 'pack') return 'neutral'
  return 'success'
}

function docKey(row) {
  return `${row.source_doctype}::${row.source_name}`
}

function canCreateForRow(row) {
  if (row.source_doctype === 'Material Request') return canCreateTransfer.value
  return canCreateDelivery.value
}

function resetDrawerState() {
  actionError.value = ''
  actionSuccess.value = null
  markdownPreview.value = null
  currentMode.value = props.actionMode || 'trasladar'
  if (!props.item) return
  transferForm.qty = Number(props.item.dead_stock_qty) || 1
  transferForm.target_warehouse = targetWarehouseOptions.value[0]?.value || ''
  markdownForm.discount_pct = 20
  reorderForm.warehouse = props.item.warehouse || ''
  reorderForm.reorder_level = 0
  reorderForm.reorder_qty = 0
  if (currentMode.value === 'liquidar') {
    fetchMarkdownSuggestion()
  }
}

async function fetchMarkdownSuggestion() {
  if (!props.item?.item_code) return
  markdownLoading.value = true
  actionError.value = ''
  try {
    markdownPreview.value = await call(
      `${API_BASE}.sugerir_liquidacion_producto`,
      {
        item_code: props.item.item_code,
        discount_pct: Number(markdownForm.discount_pct) || 20,
        create_draft: 0,
        company: props.company || '',
      },
    )
  } catch (err) {
    actionError.value = errorText(
      err,
      'No se pudo calcular la sugerencia de liquidación.',
    )
  } finally {
    markdownLoading.value = false
  }
}

function selectDiscount(pct) {
  markdownForm.discount_pct = pct
  fetchMarkdownSuggestion()
}

async function submitTransfer() {
  if (!props.item) return
  actionSaving.value = true
  actionError.value = ''
  actionSuccess.value = null
  try {
    const res = await call(`${API_BASE}.crear_borrador_traslado_stock`, {
      item_code: props.item.item_code,
      source_warehouse: props.item.warehouse,
      target_warehouse: transferForm.target_warehouse,
      qty: Number(transferForm.qty) || 0,
      company: props.company || '',
    })
    actionSuccess.value = {
      title: `Borrador de traslado creado (${res.name})`,
      detail: `${res.qty} pzas hacia ${res.target_warehouse}. Queda en borrador para revisión.`,
    }
    emit('completed', { mode: 'trasladar', result: res })
  } catch (err) {
    actionError.value = errorText(
      err,
      'No se pudo crear el borrador de traslado.',
    )
  } finally {
    actionSaving.value = false
  }
}

async function submitMarkdownDraft() {
  if (!props.item) return
  actionSaving.value = true
  actionError.value = ''
  actionSuccess.value = null
  try {
    const res = await call(`${API_BASE}.sugerir_liquidacion_producto`, {
      item_code: props.item.item_code,
      discount_pct: Number(markdownForm.discount_pct) || 20,
      create_draft: 1,
      company: props.company || '',
    })
    markdownPreview.value = res
    actionSuccess.value = {
      title: `Regla de liquidación guardada (${res.pricing_rule})`,
      detail: `Descuento del ${res.discount_pct}% guardado desactivado para revisión.`,
    }
    emit('completed', { mode: 'liquidar', result: res })
  } catch (err) {
    actionError.value = errorText(
      err,
      'No se pudo guardar el borrador de liquidación.',
    )
  } finally {
    actionSaving.value = false
  }
}

async function submitReorder() {
  if (!props.item) return
  actionSaving.value = true
  actionError.value = ''
  actionSuccess.value = null
  try {
    const res = await call(`${API_BASE}.ajustar_reorden_producto`, {
      item_code: props.item.item_code,
      warehouse: reorderForm.warehouse,
      reorder_level: Number(reorderForm.reorder_level) || 0,
      reorder_qty: Number(reorderForm.reorder_qty) || 0,
    })
    actionSuccess.value = {
      title: `Reorden ${res.action} correctamente`,
      detail: `${res.warehouse}: mínimo ${res.reorder_level}, pedido ${res.reorder_qty}.`,
    }
    emit('completed', { mode: 'reorden', result: res })
  } catch (err) {
    actionError.value = errorText(
      err,
      'No se pudo actualizar el nivel de reorden.',
    )
  } finally {
    actionSaving.value = false
  }
}

let queueSeq = 0
async function loadQueue() {
  if (props.variant !== 'queue') return
  const seq = ++queueSeq
  queueLoading.value = true
  queueError.value = ''
  try {
    const res = await call(`${API_BASE}.cola_surtido_bodegas`, {
      warehouse: queueWarehouse.value || '',
      estado: stageFilter.value || 'todos',
      company: props.company || '',
    })
    if (seq !== queueSeq) return
    queueItems.value = Array.isArray(res?.items) ? res.items : []
    queueWarehouses.value = Array.isArray(res?.warehouses) ? res.warehouses : []
    if (res?.kpis) {
      queueKpis.value = {
        total: res.kpis.total ?? 0,
        pick: res.kpis.pick ?? 0,
        pack: res.kpis.pack ?? 0,
        ship: res.kpis.ship ?? 0,
        urgentes: res.kpis.urgentes ?? 0,
      }
    }
    canCreateTransfer.value = Boolean(res?.can_create_transfer)
    canCreateDelivery.value = Boolean(res?.can_create_delivery)
    queueLoaded.value = true
  } catch (err) {
    if (seq === queueSeq) {
      queueError.value = errorText(
        err,
        'No se pudo cargar la cola de surtido y traslados.',
      )
    }
  } finally {
    if (seq === queueSeq) queueLoading.value = false
  }
}

async function createFulfillmentDraft(row) {
  const key = docKey(row)
  creatingDocKey.value = key
  queueError.value = ''
  queueDraftSuccess.value = null
  try {
    const res = await call(`${API_BASE}.crear_borrador_entrega_o_traslado`, {
      source_doctype: row.source_doctype,
      source_name: row.source_name,
      source_warehouse: row.source_warehouse || '',
      target_warehouse: row.target_warehouse || '',
      company: props.company || '',
    })
    queueDraftSuccess.value = res
    await loadQueue()
  } catch (err) {
    queueError.value = errorText(
      err,
      'No se pudo crear el borrador desde la cola de surtido.',
    )
  } finally {
    creatingDocKey.value = ''
  }
}

watch(
  () => [props.open, props.item, props.actionMode],
  ([isOpen]) => {
    if (props.variant === 'drawer' && isOpen) {
      resetDrawerState()
    }
  },
)

watch(currentMode, (mode) => {
  actionError.value = ''
  actionSuccess.value = null
  if (mode === 'liquidar' && props.open && !markdownPreview.value) {
    fetchMarkdownSuggestion()
  }
})

watch([queueWarehouse, stageFilter], () => {
  if (props.variant === 'queue' && queueLoaded.value) {
    loadQueue()
  }
})

onMounted(() => {
  if (props.variant === 'queue') {
    loadQueue()
  } else if (props.open) {
    resetDrawerState()
  }
})
</script>
