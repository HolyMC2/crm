<template>
  <div
    class="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto bg-surface-base"
    data-manufactura-piso
  >
    <AppBar
      title="Piso de producción"
      context="Inventario"
      :back="{ name: 'Inventario' }"
      back-label="Volver a Inventario"
      :loading="loading"
    />

    <div
      class="mx-auto w-full max-w-5xl flex-1 space-y-5 px-4 pb-24 pt-3 sm:px-6 lg:pb-12"
    >
      <div
        class="flex flex-col gap-3 rounded-7 border border-outline-gray-2 bg-surface-gray-1 p-3 sm:flex-row sm:items-end sm:justify-between"
      >
        <label
          class="flex flex-1 flex-col gap-1 text-sm font-medium text-ink-gray-7 sm:max-w-xs"
        >
          Estado de órdenes
          <select
            v-model="selectedStatus"
            data-status-filter
            class="min-h-10 rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-sm text-ink-gray-9"
          >
            <option
              v-for="opt in STATUS_OPTIONS"
              :key="opt.value"
              :value="opt.value"
            >
              {{ opt.label }}
            </option>
          </select>
        </label>
        <div class="flex items-center gap-2">
          <Button
            label="Actualizar"
            variant="subtle"
            :loading="loading"
            data-refresh-board
            @click="loadBoard"
          />
        </div>
      </div>

      <p
        v-if="loadError"
        role="alert"
        class="rounded-7 bg-surface-red-1 p-4 text-sm text-ink-red-7"
        data-board-error
      >
        {{ loadError }}
      </p>

      <div
        v-else-if="loading && !board"
        role="status"
        aria-label="Cargando piso de producción…"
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

      <template v-else-if="board">
        <KpiGrid data-piso-kpis>
          <KpiTile
            label="Órdenes activas"
            :value="formatQty(kpis.open_orders)"
            :hint="producedTodayHint"
          />
          <KpiTile
            label="Listas para fabricar"
            :value="formatQty(kpis.ready_orders)"
            hint="Material completo en bodega"
            :tone="kpis.ready_orders > 0 ? 'success' : 'neutral'"
          />
          <KpiTile
            label="Con faltantes"
            :value="formatQty(kpis.shortfall_orders)"
            :hint="shortfallItemsHint"
            :tone="kpis.shortfall_orders > 0 ? 'warning' : 'neutral'"
          />
          <KpiTile
            label="Progreso promedio"
            :value="`${formatPct(kpis.avg_progress_pct)}%`"
            hint="Avance acumulado"
          />
        </KpiGrid>

        <div
          v-if="lastProgress"
          role="status"
          class="flex flex-wrap items-center justify-between gap-2 rounded-7 border border-outline-green-4 bg-surface-green-1 p-3 text-sm text-ink-green-8"
          data-progress-banner
        >
          <span>
            Avance guardado en
            <strong class="font-semibold">{{ lastProgress.work_order }}</strong
            >: {{ formatQty(lastProgress.produced_qty) }} pzas terminadas
            <template v-if="lastProgress.scrap_qty > 0">
              y {{ formatQty(lastProgress.scrap_qty) }} de merma
            </template>
            · Costo por pieza:
            <strong class="font-semibold">{{
              money(lastProgress.cost?.unit_cost, boardCurrency)
            }}</strong>
            <template v-if="!lastProgress.submitted"> (en borrador) </template>
          </span>
          <Button label="Cerrar" variant="ghost" @click="lastProgress = null" />
        </div>

        <div
          v-if="draftRequestResult"
          role="status"
          class="flex flex-wrap items-center justify-between gap-2 rounded-7 border border-outline-green-4 bg-surface-green-1 p-3 text-sm text-ink-green-8"
          data-draft-request-banner
        >
          <span>
            Borrador de solicitud de compra
            <strong class="font-semibold">{{
              draftRequestResult.material_request
            }}</strong>
            creado con {{ formatQty(draftRequestResult.items_count) }} insumos
            para revisión.
          </span>
          <Button
            label="Cerrar"
            variant="ghost"
            @click="draftRequestResult = null"
          />
        </div>

        <Segmented
          v-model="activeTab"
          :options="TAB_OPTIONS"
          label="Sección del piso de producción"
          data-piso-tabs
        />

        <section
          v-if="activeTab === 'ordenes'"
          class="space-y-3"
          aria-label="Órdenes de producción"
          data-tab-ordenes
        >
          <EmptyState
            v-if="!workOrders.length"
            title="Sin órdenes de producción"
            message="No hay órdenes en este estado para la empresa activa."
          />

          <article
            v-for="wo in workOrders"
            :key="wo.name"
            :data-work-order="wo.name"
            class="space-y-3 rounded-7 border border-outline-gray-2 bg-surface-base p-4"
          >
            <div class="flex flex-wrap items-start justify-between gap-2">
              <div class="min-w-0 flex-1 space-y-0.5">
                <div class="flex flex-wrap items-center gap-2">
                  <span
                    class="inline-block size-2.5 flex-none rounded-full"
                    :class="readinessDotClass(wo.readiness)"
                    aria-hidden="true"
                  />
                  <h2
                    class="truncate text-base font-semibold text-ink-gray-9"
                    :title="wo.item_name"
                  >
                    {{ wo.item_name || wo.production_item }}
                  </h2>
                </div>
                <p class="text-sm text-ink-gray-7">
                  {{ wo.name }} · {{ wo.production_item }} ·
                  {{ wo.status_label }}
                </p>
              </div>
              <StatusChip
                :label="wo.readiness_label"
                :tone="readinessTone(wo.readiness)"
              />
            </div>

            <div class="space-y-1.5">
              <div
                class="flex flex-wrap items-baseline justify-between gap-2 text-sm"
              >
                <span class="tabular-nums font-medium text-ink-gray-9">
                  {{ formatQty(wo.produced_qty) }} de {{ formatQty(wo.qty) }}
                  {{ wo.stock_uom || 'pzas' }}
                </span>
                <span class="tabular-nums text-ink-gray-7">
                  {{ formatPct(wo.progress_pct) }}% · Quedan
                  {{ formatQty(wo.remaining_qty) }}
                </span>
              </div>
              <div
                class="h-2.5 w-full overflow-hidden rounded-full bg-surface-gray-2"
                role="progressbar"
                :aria-valuenow="wo.progress_pct"
                aria-valuemin="0"
                aria-valuemax="100"
              >
                <div
                  class="h-full rounded-full transition-all duration-300"
                  :class="readinessBarClass(wo.readiness)"
                  :style="{
                    width: `${Math.min(100, Math.max(0, wo.progress_pct))}%`,
                  }"
                />
              </div>
            </div>

            <div
              class="flex flex-wrap items-center justify-between gap-2 border-t border-outline-gray-1 pt-3"
            >
              <button
                v-if="wo.shortfalls?.length"
                type="button"
                class="min-h-10 rounded-6 px-2 text-left text-sm font-medium text-ink-amber-7 hover:bg-surface-gray-1"
                :aria-expanded="String(isExpanded(wo.name))"
                :data-toggle-shortfalls="wo.name"
                @click="toggleExpand(wo.name)"
              >
                {{
                  isExpanded(wo.name)
                    ? 'Ocultar faltantes'
                    : `Ver ${wo.shortfalls.length} ${
                        wo.shortfalls.length === 1
                          ? 'material faltante'
                          : 'materiales faltantes'
                      }`
                }}
              </button>
              <span v-else class="text-sm text-ink-green-7">
                Todos los materiales están disponibles
              </span>

              <Button
                label="Registrar piezas terminadas"
                variant="solid"
                :disabled="!canRecordOrder(wo)"
                :data-record-btn="wo.name"
                @click="openProgressSheet(wo)"
              />
            </div>

            <div
              v-if="wo.shortfalls?.length && isExpanded(wo.name)"
              class="rounded-6 border border-outline-gray-2 bg-surface-gray-1 p-3"
              :data-shortfalls-panel="wo.name"
            >
              <h3 class="mb-2 text-base font-medium text-ink-gray-9">
                Materiales faltantes
              </h3>
              <ul class="divide-y divide-outline-gray-2">
                <li
                  v-for="sf in wo.shortfalls"
                  :key="`${sf.item_code}-${sf.warehouse}`"
                  class="flex flex-wrap items-baseline justify-between gap-2 py-2 text-sm first:pt-0 last:pb-0"
                >
                  <div class="min-w-0">
                    <span class="font-medium text-ink-gray-9">
                      {{ sf.item_name || sf.item_code }}
                    </span>
                    <span class="ml-1 text-ink-gray-7">
                      ({{ sf.warehouse || 'Sin bodega' }})
                    </span>
                  </div>
                  <div class="tabular-nums text-ink-gray-7">
                    Disponible {{ formatQty(sf.available_qty) }} ·
                    <strong class="font-semibold text-ink-red-7">
                      Faltan {{ formatQty(sf.shortfall_qty) }}
                      {{ sf.stock_uom }}
                    </strong>
                  </div>
                </li>
              </ul>
            </div>
          </article>
        </section>

        <section
          v-else-if="activeTab === 'faltantes'"
          class="space-y-4"
          aria-label="Faltantes de material"
          data-tab-faltantes
        >
          <div
            class="flex flex-wrap items-center justify-between gap-3 rounded-7 border border-outline-gray-2 bg-surface-gray-1 p-4"
          >
            <div>
              <h2 class="text-base font-semibold text-ink-gray-9">
                Faltantes consolidados de planta
              </h2>
              <p class="text-sm text-ink-gray-7">
                Se creará una solicitud de compra en borrador para revisión del
                encargado.
              </p>
            </div>
            <Button
              label="Crear solicitud de compra"
              variant="solid"
              :loading="requestingDraft"
              :disabled="!canCreateDraftRequest"
              data-create-purchase-request
              @click="createDraftPurchaseRequest"
            />
          </div>

          <p
            v-if="draftRequestError"
            role="alert"
            class="rounded-7 bg-surface-red-1 p-4 text-sm text-ink-red-7"
            data-draft-request-error
          >
            {{ draftRequestError }}
          </p>

          <EmptyState
            v-if="!shortfalls.length"
            title="Sin faltantes de material"
            message="Tienes existencia suficiente para cubrir las órdenes de producción abiertas."
          />

          <div
            v-else
            class="overflow-x-auto rounded-7 border border-outline-gray-2 bg-surface-base"
            data-shortfalls-table
          >
            <table class="w-full min-w-[36rem] border-collapse text-left">
              <thead>
                <tr
                  class="border-b border-outline-gray-2 bg-surface-gray-1 text-sm font-medium text-ink-gray-7"
                >
                  <th class="px-4 py-3">Material</th>
                  <th class="px-4 py-3">Bodega</th>
                  <th class="px-4 py-3 text-right">Requerido</th>
                  <th class="px-4 py-3 text-right">Disponible</th>
                  <th class="px-4 py-3 text-right">Faltante</th>
                  <th class="px-4 py-3 text-right">Órdenes</th>
                  <th class="px-4 py-3 text-right">Costo est.</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-outline-gray-1 text-sm">
                <tr
                  v-for="row in shortfalls"
                  :key="`${row.item_code}-${row.warehouse}`"
                  :data-shortfall-row="row.item_code"
                >
                  <td class="px-4 py-3">
                    <div class="font-medium text-ink-gray-9">
                      {{ row.item_name || row.item_code }}
                    </div>
                    <div class="text-sm text-ink-gray-7">
                      {{ row.item_code }}
                    </div>
                  </td>
                  <td class="px-4 py-3 text-ink-gray-7">
                    {{ row.warehouse || 'Sin bodega' }}
                  </td>
                  <td class="px-4 py-3 text-right tabular-nums text-ink-gray-7">
                    {{ formatQty(row.required_qty) }} {{ row.stock_uom }}
                  </td>
                  <td class="px-4 py-3 text-right tabular-nums text-ink-gray-7">
                    {{ formatQty(row.available_qty) }} {{ row.stock_uom }}
                  </td>
                  <td
                    class="px-4 py-3 text-right tabular-nums font-semibold text-ink-red-7"
                  >
                    {{ formatQty(row.shortfall_qty) }} {{ row.stock_uom }}
                  </td>
                  <td class="px-4 py-3 text-right tabular-nums text-ink-gray-7">
                    {{ formatQty(row.work_order_count) }}
                  </td>
                  <td class="px-4 py-3 text-right tabular-nums text-ink-gray-9">
                    {{ money(row.estimated_cost, boardCurrency) }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <MrpSimuladorPanel
          v-else
          :company="board.company"
          :currency="boardCurrency"
          :work-orders="workOrders"
          data-tab-mrp
        />
      </template>
    </div>

    <BottomSheet
      :open="Boolean(activeOrder)"
      title="Registrar piezas terminadas"
      :subtitle="sheetSubtitle"
      @update:open="onSheetOpenChange"
    >
      <div v-if="activeOrder" class="space-y-4 px-5 pb-5" data-progress-sheet>
        <div
          class="rounded-6 border border-outline-gray-2 bg-surface-gray-1 p-3 text-sm text-ink-gray-7"
        >
          Avance actual:
          <strong class="font-semibold text-ink-gray-9">
            {{ formatQty(activeOrder.produced_qty) }} /
            {{ formatQty(activeOrder.qty) }}
          </strong>
          · Pendientes:
          <strong class="font-semibold text-ink-gray-9">
            {{ formatQty(activeOrder.remaining_qty) }}
          </strong>
        </div>

        <label
          class="flex flex-col gap-1.5 text-sm font-medium text-ink-gray-9"
        >
          Piezas buenas terminadas
          <input
            v-model="producedInput"
            type="number"
            inputmode="decimal"
            step="any"
            min="0"
            :max="activeOrder.remaining_qty"
            data-input-produced
            class="min-h-11 rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-base tabular-nums text-ink-gray-9"
          />
        </label>

        <div class="flex flex-wrap gap-2">
          <Button
            label="+1"
            variant="subtle"
            data-quick-plus-one
            @click="bumpProduced(1)"
          />
          <Button
            label="+5"
            variant="subtle"
            data-quick-plus-five
            @click="bumpProduced(5)"
          />
          <Button
            label="Completar resto"
            variant="subtle"
            data-quick-complete
            @click="fillRemaining"
          />
        </div>

        <label
          class="flex flex-col gap-1.5 text-sm font-medium text-ink-gray-9"
        >
          Piezas con merma (opcional)
          <input
            v-model="scrapInput"
            type="number"
            inputmode="decimal"
            step="any"
            min="0"
            data-input-scrap
            class="min-h-11 rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-base tabular-nums text-ink-gray-9"
          />
        </label>

        <div
          v-if="sheetPreview"
          class="rounded-6 border border-outline-gray-2 bg-surface-gray-1 p-3 text-sm text-ink-gray-7"
          data-sheet-preview
        >
          Quedarán
          <strong class="font-semibold text-ink-gray-9">
            {{ formatQty(sheetPreview.remainingAfter) }}
          </strong>
          por fabricar ({{ formatPct(sheetPreview.progressAfter) }}%)
          <template v-if="sheetPreview.scrapLossPct > 0">
            · Merma del lote:
            <strong class="font-semibold text-ink-amber-7">
              {{ formatPct(sheetPreview.scrapLossPct) }}%
            </strong>
          </template>
        </div>

        <p
          v-if="progressError"
          role="alert"
          class="rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7"
          data-progress-error
        >
          {{ progressError }}
        </p>

        <div class="flex items-center justify-end gap-2 pt-2">
          <Button
            label="Cancelar"
            variant="subtle"
            :disabled="savingProgress"
            @click="closeProgressSheet"
          />
          <Button
            label="Guardar avance"
            variant="solid"
            :loading="savingProgress"
            :disabled="!canSubmitProgress"
            data-submit-progress
            @click="submitProgress"
          />
        </div>
      </div>
    </BottomSheet>
  </div>
</template>

<script>
export function computeProgressPreview(order, producedQty, scrapQty = 0) {
  if (!order) return null
  const planned = Number(order.qty) || 0
  const done = Number(order.produced_qty) || 0
  const remaining = Math.max(0, Number(order.remaining_qty) || planned - done)
  const produced = Number(producedQty)
  const scrap = Number(scrapQty || 0)

  if (!Number.isFinite(produced) || produced <= 0) return null
  if (!Number.isFinite(scrap) || scrap < 0) return null
  if (produced > remaining) return null

  const newDone = done + produced
  const remainingAfter = Math.max(
    0,
    Math.round((remaining - produced) * 10000) / 10000,
  )
  const progressAfter =
    planned > 0 ? Math.min(100, Math.round((newDone / planned) * 1000) / 10) : 0
  const totalOut = produced + scrap
  const scrapLossPct =
    totalOut > 0 ? Math.round((scrap / totalOut) * 10000) / 100 : 0

  return {
    produced,
    scrap,
    remainingAfter,
    progressAfter,
    scrapLossPct,
  }
}

export function readinessTone(readiness) {
  if (readiness === 'listo') return 'success'
  if (readiness === 'parcial') return 'warning'
  return 'danger'
}
</script>

<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import { call } from 'frappe-ui'
import {
  AppBar,
  BottomSheet,
  Button,
  EmptyState,
  KpiGrid,
  KpiTile,
  Segmented,
  StatusChip,
} from '@/components/ui'
import MrpSimuladorPanel from '@/components/inventario/MrpSimuladorPanel.vue'
import { errorText } from '@/utils/errorText'
import {
  formatCurrency,
  formatNumber,
  tenantCurrency,
} from '@/utils/tenantFormat'

const API_BASE = 'doco.workspaces.manufactura_piso'

const TAB_OPTIONS = [
  { value: 'ordenes', label: 'Órdenes de producción' },
  { value: 'faltantes', label: 'Faltantes de material' },
  { value: 'mrp', label: 'Simulador MRP y rendimiento' },
]

const STATUS_OPTIONS = [
  { value: 'todas', label: 'Todas' },
  { value: 'abiertas', label: 'Abiertas' },
  { value: 'Not Started', label: 'Sin iniciar' },
  { value: 'In Process', label: 'En proceso' },
  { value: 'Completed', label: 'Terminadas' },
]

const activeTab = ref('ordenes')
const selectedStatus = ref('abiertas')
const board = ref(null)
const loading = ref(false)
const loadError = ref('')

const expandedOrders = ref(new Set())
const activeOrder = ref(null)
const producedInput = ref('')
const scrapInput = ref('0')
const savingProgress = ref(false)
const progressError = ref('')
const progressRequestId = ref('')
const lastProgress = ref(null)

const requestingDraft = ref(false)
const draftRequestError = ref('')
const draftRequestResult = ref(null)
const draftRequestId = ref('')

const kpis = computed(
  () =>
    board.value?.kpis || {
      open_orders: 0,
      ready_orders: 0,
      shortfall_orders: 0,
      produced_today: 0,
      avg_progress_pct: 0,
      total_shortfall_items: 0,
    },
)

const workOrders = computed(() => board.value?.work_orders || [])
const shortfalls = computed(() => board.value?.shortfalls || [])
const boardCurrency = computed(() => board.value?.currency || tenantCurrency())

const producedTodayHint = computed(() => {
  const qty = Number(kpis.value.produced_today) || 0
  return qty === 1
    ? '1 pieza terminada hoy'
    : `${formatQty(qty)} piezas terminadas hoy`
})

const shortfallItemsHint = computed(() => {
  const count = Number(kpis.value.total_shortfall_items) || 0
  if (count === 0) return 'Sin materiales por pedir'
  return count === 1 ? '1 insumo por surtir' : `${count} insumos por surtir`
})

const sheetSubtitle = computed(() => {
  if (!activeOrder.value) return ''
  return `${activeOrder.value.name} · ${activeOrder.value.item_name || activeOrder.value.production_item}`
})

const sheetPreview = computed(() =>
  computeProgressPreview(
    activeOrder.value,
    producedInput.value,
    scrapInput.value,
  ),
)

const canSubmitProgress = computed(
  () => Boolean(sheetPreview.value) && !savingProgress.value,
)

const canCreateDraftRequest = computed(
  () =>
    Boolean(board.value?.can_request_materials) &&
    shortfalls.value.length > 0 &&
    !requestingDraft.value,
)

function newRequestId(prefix) {
  const rand = Math.random().toString(36).slice(2, 10)
  return `${prefix}-${Date.now()}-${rand}`
}

function money(value, currency) {
  return formatCurrency(Number(value) || 0, currency || tenantCurrency())
}

function formatQty(value) {
  return formatNumber(Number(value) || 0, { maximumFractionDigits: 2 })
}

function formatPct(value) {
  return formatNumber(Number(value) || 0, { maximumFractionDigits: 1 })
}

function readinessDotClass(readiness) {
  if (readiness === 'listo') return 'bg-surface-green-7'
  if (readiness === 'parcial') return 'bg-surface-amber-3'
  return 'bg-surface-red-3'
}

function readinessBarClass(readiness) {
  if (readiness === 'listo') return 'bg-surface-green-7'
  if (readiness === 'parcial') return 'bg-surface-amber-3'
  return 'bg-surface-red-3'
}

function canRecordOrder(wo) {
  return (
    Boolean(board.value?.can_record_progress) &&
    Number(wo.remaining_qty) > 0 &&
    (wo.status === 'Not Started' || wo.status === 'In Process')
  )
}

function isExpanded(name) {
  return expandedOrders.value.has(name)
}

function toggleExpand(name) {
  const next = new Set(expandedOrders.value)
  if (next.has(name)) next.delete(name)
  else next.add(name)
  expandedOrders.value = next
}

function openProgressSheet(wo) {
  activeOrder.value = wo
  const remaining = Number(wo.remaining_qty) || 0
  producedInput.value = remaining > 0 ? String(Math.min(1, remaining)) : ''
  scrapInput.value = '0'
  progressError.value = ''
  progressRequestId.value = newRequestId('avance')
}

function closeProgressSheet() {
  activeOrder.value = null
  progressError.value = ''
  progressRequestId.value = ''
}

function onSheetOpenChange(open) {
  if (!open && !savingProgress.value) closeProgressSheet()
}

function bumpProduced(delta) {
  if (!activeOrder.value) return
  const current = Number(producedInput.value) || 0
  const max = Number(activeOrder.value.remaining_qty) || 0
  const next = Math.min(max, Math.round((current + delta) * 10000) / 10000)
  producedInput.value = String(next)
}

function fillRemaining() {
  if (!activeOrder.value) return
  producedInput.value = String(Number(activeOrder.value.remaining_qty) || 0)
}

async function loadBoard() {
  loading.value = true
  loadError.value = ''
  try {
    const res = await call(`${API_BASE}.tablero_produccion`, {
      status: selectedStatus.value,
    })
    board.value = res
  } catch (err) {
    loadError.value = errorText(
      err,
      'No se pudo cargar el tablero del piso de producción.',
    )
  } finally {
    loading.value = false
  }
}

async function submitProgress() {
  if (!activeOrder.value || !sheetPreview.value || savingProgress.value) return
  savingProgress.value = true
  progressError.value = ''
  try {
    const res = await call(`${API_BASE}.registrar_avance_produccion`, {
      work_order: activeOrder.value.name,
      produced_qty: sheetPreview.value.produced,
      scrap_qty: sheetPreview.value.scrap,
      request_id: progressRequestId.value || newRequestId('avance'),
    })
    lastProgress.value = res
    closeProgressSheet()
    await loadBoard()
  } catch (err) {
    progressError.value = errorText(
      err,
      'No se pudo guardar el avance de producción.',
    )
  } finally {
    savingProgress.value = false
  }
}

async function createDraftPurchaseRequest() {
  if (!canCreateDraftRequest.value) return
  requestingDraft.value = true
  draftRequestError.value = ''
  if (!draftRequestId.value) draftRequestId.value = newRequestId('faltantes')
  try {
    const res = await call(`${API_BASE}.solicitar_faltantes_borrador`, {
      company: board.value?.company,
      items: shortfalls.value.map((row) => ({
        item_code: row.item_code,
        qty: row.shortfall_qty,
        warehouse: row.warehouse,
        stock_uom: row.stock_uom,
      })),
      request_id: draftRequestId.value,
    })
    draftRequestResult.value = res
    draftRequestId.value = ''
  } catch (err) {
    draftRequestError.value = errorText(
      err,
      'No se pudo crear el borrador de solicitud de compra.',
    )
  } finally {
    requestingDraft.value = false
  }
}

watch(selectedStatus, () => {
  loadBoard()
})

watch([producedInput, scrapInput], () => {
  progressError.value = ''
  if (activeOrder.value) progressRequestId.value = newRequestId('avance')
})

onMounted(() => {
  loadBoard()
})
</script>
