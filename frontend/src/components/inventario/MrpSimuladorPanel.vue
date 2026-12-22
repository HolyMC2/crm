<template>
  <div class="space-y-6" data-mrp-simulador-panel>
    <section
      class="space-y-4 rounded-7 border border-outline-gray-2 bg-surface-gray-1 p-4"
      aria-label="Simulador MRP y lista de materiales multinivel"
      data-testid="mrp-simulator-section"
    >
      <div class="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 class="text-base font-semibold text-ink-gray-9">
            Simulador MRP y explosión de materiales
          </h2>
          <p class="text-sm text-ink-gray-7">
            Revisa todos los niveles de la lista de materiales, calcula qué te
            falta para fabricar un lote y genera la solicitud de compra en
            borrador.
          </p>
        </div>
      </div>

      <div
        class="grid grid-cols-1 gap-3 sm:grid-cols-4 sm:items-end"
        data-testid="mrp-controls"
      >
        <label
          class="flex flex-col gap-1 text-sm font-medium text-ink-gray-7 sm:col-span-2"
        >
          Lista de materiales (BOM)
          <select
            v-model="selectedBom"
            data-mrp-bom-select
            class="min-h-10 rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-sm text-ink-gray-9"
          >
            <option value="">Selecciona una lista de materiales</option>
            <option v-for="bom in bomOptions" :key="bom.name" :value="bom.name">
              {{ bom.item_name }} ({{ bom.name }})
            </option>
          </select>
        </label>

        <label class="flex flex-col gap-1 text-sm font-medium text-ink-gray-7">
          Cantidad a fabricar
          <input
            v-model.number="targetQty"
            type="number"
            inputmode="decimal"
            min="1"
            step="1"
            data-mrp-qty-input
            class="min-h-10 rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-sm tabular-nums text-ink-gray-9"
          />
        </label>

        <div class="flex items-end gap-2">
          <Button
            label="Simular MRP"
            variant="solid"
            :loading="simulating"
            :disabled="!canSimulate"
            data-mrp-run-btn
            @click="runSimulation"
          />
        </div>
      </div>

      <label
        class="flex flex-col gap-1 text-sm font-medium text-ink-gray-7 sm:max-w-sm"
      >
        Bodega de consulta (opcional)
        <input
          v-model="warehouseFilter"
          type="search"
          placeholder="Todas las bodegas de la empresa"
          data-mrp-warehouse-input
          class="min-h-10 rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-sm text-ink-gray-9"
          @keydown.enter.prevent="runSimulation"
        />
      </label>

      <p
        v-if="bomsError"
        role="alert"
        class="rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7"
        data-mrp-boms-error
      >
        {{ bomsError }}
      </p>

      <EmptyState
        v-if="simError"
        role="alert"
        state="error"
        title="No pudimos correr la simulación MRP"
        :message="simError"
        action="Reintentar"
        data-testid="mrp-sim-error"
        @action="runSimulation"
      />

      <div
        v-else-if="simulating && !simulation"
        role="status"
        aria-label="Calculando explosión de materiales y faltantes…"
        class="space-y-3"
        data-testid="mrp-loading"
      >
        <div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div
            v-for="n in 4"
            :key="n"
            class="h-24 animate-pulse rounded-7 bg-surface-gray-2"
          />
        </div>
        <div class="h-40 animate-pulse rounded-7 bg-surface-gray-2" />
      </div>

      <template v-else-if="simulation">
        <div
          v-if="simulation.cycle_detected"
          role="alert"
          class="rounded-6 border border-outline-amber-4 bg-surface-amber-1 p-3 text-sm text-ink-amber-8"
          data-mrp-cycle-warning
        >
          Se detectó una referencia circular en la lista de materiales. La
          explosión se detuvo automáticamente para evitar ciclos infinitos.
        </div>

        <KpiGrid aria-label="Resumen MRP" data-testid="mrp-kpis">
          <KpiTile
            label="Costo unitario estimado"
            :value="money(simulation.unit_cost)"
            :hint="`Total lote: ${money(simulation.total_production_cost)}`"
            data-kpi="mrp-unit-cost"
          />
          <KpiTile
            label="Máximo fabricable hoy"
            :value="`${formatQty(simulation.max_buildable_qty)} ${simulation.uom || 'pzas'}`"
            :hint="limitingHint"
            :tone="simulation.can_build_full_qty ? 'success' : 'warning'"
            data-kpi="mrp-max-buildable"
          />
          <KpiTile
            label="Insumos faltantes"
            :value="formatQty(simulation.shortage_items_count)"
            :hint="`De ${formatQty(simulation.total_leaf_items)} materias primas`"
            :tone="simulation.shortage_items_count > 0 ? 'danger' : 'success'"
            data-kpi="mrp-shortage-count"
          />
          <KpiTile
            label="Compra estimada"
            :value="money(simulation.estimated_purchase_cost)"
            :hint="
              simulation.can_build_full_qty
                ? 'Existencia completa en bodega'
                : 'Para cubrir el lote objetivo'
            "
            :tone="purchaseTone"
            data-kpi="mrp-purchase-cost"
          />
        </KpiGrid>

        <div
          class="space-y-3 rounded-7 border border-outline-gray-2 bg-surface-base p-4"
          data-testid="bom-tree"
        >
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 class="text-base font-semibold text-ink-gray-9">
                Lista de materiales multinivel · {{ simulation.item_name }}
              </h3>
              <p class="text-sm text-ink-gray-7">
                {{ simulation.bom_no }} ·
                {{ formatQty(simulation.target_qty) }}
                {{ simulation.uom || 'pzas' }} ·
                {{ formatQty(explosionNodes.length) }} componentes
              </p>
            </div>
            <div v-if="subAssemblyIds.length" class="flex items-center gap-2">
              <Button
                label="Expandir todo"
                variant="ghost"
                data-bom-expand-all
                @click="expandAllNodes"
              />
              <Button
                label="Contraer todo"
                variant="ghost"
                data-bom-collapse-all
                @click="collapseAllNodes"
              />
            </div>
          </div>

          <EmptyState
            v-if="!visibleTreeNodes.length"
            title="Sin componentes en esta lista"
            message="Esta lista de materiales no tiene insumos registrados."
          />

          <div v-else class="overflow-x-auto">
            <table class="w-full min-w-[620px] border-collapse text-left">
              <thead>
                <tr
                  class="border-b border-outline-gray-2 text-sm text-ink-gray-7"
                >
                  <th class="pb-2 pr-3 font-medium">Componente</th>
                  <th class="pb-2 pr-3 font-medium">Nivel</th>
                  <th class="pb-2 pr-3 text-right font-medium">Requerido</th>
                  <th class="pb-2 pr-3 text-right font-medium">Costo unit.</th>
                  <th class="pb-2 text-right font-medium">Costo total</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-outline-gray-1 text-sm">
                <tr
                  v-for="node in visibleTreeNodes"
                  :key="node.id"
                  :data-bom-node="node.item_code"
                  :data-bom-level="node.level"
                >
                  <td class="py-2.5 pr-3">
                    <div
                      class="flex items-center gap-2"
                      :style="{ paddingLeft: `${(node.level - 1) * 20}px` }"
                    >
                      <button
                        v-if="hasChildren(node.id)"
                        type="button"
                        class="min-h-8 min-w-8 rounded-6 border border-outline-gray-2 bg-surface-gray-1 px-1.5 text-sm font-semibold text-ink-gray-8"
                        :aria-expanded="String(!collapsedNodes.has(node.id))"
                        :data-toggle-bom-node="node.id"
                        @click="toggleBomNode(node.id)"
                      >
                        {{ collapsedNodes.has(node.id) ? '+' : '−' }}
                      </button>
                      <span
                        v-else
                        class="inline-block w-8 text-center text-ink-gray-7"
                        aria-hidden="true"
                      >
                        •
                      </span>
                      <div class="min-w-0">
                        <div class="font-medium text-ink-gray-9">
                          {{ node.item_name }}
                        </div>
                        <div class="text-sm text-ink-gray-7">
                          {{ node.item_code }}
                          <template v-if="node.sub_bom_no">
                            · {{ node.sub_bom_no }}
                          </template>
                        </div>
                      </div>
                    </div>
                  </td>
                  <td class="py-2.5 pr-3">
                    <div class="flex flex-wrap items-center gap-1.5">
                      <StatusChip
                        :label="`Nivel ${node.level}`"
                        :tone="node.has_sub_bom ? 'info' : 'neutral'"
                      />
                      <StatusChip
                        v-if="node.cycle_detected"
                        label="Ciclo detectado"
                        tone="danger"
                      />
                    </div>
                  </td>
                  <td
                    class="py-2.5 pr-3 text-right tabular-nums text-ink-gray-9"
                  >
                    {{ formatQty(node.qty_required) }} {{ node.uom }}
                  </td>
                  <td
                    class="py-2.5 pr-3 text-right tabular-nums text-ink-gray-7"
                  >
                    {{ money(node.unit_cost) }}
                  </td>
                  <td
                    class="py-2.5 text-right tabular-nums font-semibold text-ink-gray-9"
                  >
                    {{ money(node.line_cost) }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div
          class="space-y-3 rounded-7 border border-outline-gray-2 bg-surface-base p-4"
          data-testid="mrp-shortage-section"
        >
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 class="text-base font-semibold text-ink-gray-9">
                Disponibilidad y faltantes de materia prima
              </h3>
              <p class="text-sm text-ink-gray-7">
                Comparado contra existencia disponible menos reservado en
                bodega.
              </p>
            </div>
            <Button
              label="Crear solicitud de compra (borrador)"
              variant="solid"
              :loading="creatingDraft"
              :disabled="!canCreateDraftSupply"
              data-mrp-create-mr
              @click="createDraftSupply('material_request')"
            />
          </div>

          <div
            v-if="draftCreated"
            role="status"
            class="flex flex-wrap items-center justify-between gap-2 rounded-6 border border-outline-green-4 bg-surface-green-1 p-3 text-sm text-ink-green-8"
            data-mrp-draft-banner
          >
            <span>
              Borrador
              <strong class="font-semibold">{{ draftCreated.name }}</strong>
              creado con {{ formatQty(draftCreated.items_count) }} insumos
              faltantes. Queda en borrador para revisión antes de aprobar.
            </span>
            <Button
              label="Cerrar"
              variant="ghost"
              @click="draftCreated = null"
            />
          </div>

          <p
            v-if="draftError"
            role="alert"
            class="rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7"
            data-mrp-draft-error
          >
            {{ draftError }}
          </p>

          <FilterChips
            v-model="materialFilter"
            :chips="materialFilterChips"
            label="Filtrar disponibilidad de insumos"
            data-testid="mrp-material-chips"
          />

          <EmptyState
            v-if="!filteredMaterials.length"
            title="Sin insumos en este filtro"
            message="Cambia el filtro para revisar todas las materias primas del lote."
          />

          <div v-else class="overflow-x-auto" data-testid="mrp-shortage-table">
            <table class="w-full min-w-[700px] border-collapse text-left">
              <thead>
                <tr
                  class="border-b border-outline-gray-2 text-sm text-ink-gray-7"
                >
                  <th class="pb-2 pr-3 font-medium">Insumo</th>
                  <th class="pb-2 pr-3 text-right font-medium">Requerido</th>
                  <th class="pb-2 pr-3 text-right font-medium">Disponible</th>
                  <th class="pb-2 pr-3 text-right font-medium">Reservado</th>
                  <th class="pb-2 pr-3 text-right font-medium">En pedido</th>
                  <th class="pb-2 pr-3 text-right font-medium">Faltante</th>
                  <th class="pb-2 text-right font-medium">Compra est.</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-outline-gray-1 text-sm">
                <tr
                  v-for="mat in filteredMaterials"
                  :key="mat.item_code"
                  :data-mrp-material="mat.item_code"
                >
                  <td class="py-2.5 pr-3">
                    <div class="font-medium text-ink-gray-9">
                      {{ mat.item_name }}
                    </div>
                    <div class="text-sm text-ink-gray-7">
                      {{ mat.item_code }}
                    </div>
                  </td>
                  <td
                    class="py-2.5 pr-3 text-right tabular-nums text-ink-gray-9"
                  >
                    {{ formatQty(mat.qty_required) }} {{ mat.uom }}
                  </td>
                  <td
                    class="py-2.5 pr-3 text-right tabular-nums text-ink-gray-9"
                  >
                    {{ formatQty(mat.available_qty) }} {{ mat.uom }}
                  </td>
                  <td
                    class="py-2.5 pr-3 text-right tabular-nums text-ink-gray-7"
                  >
                    {{ formatQty(mat.reserved_qty) }}
                  </td>
                  <td
                    class="py-2.5 pr-3 text-right tabular-nums text-ink-gray-7"
                  >
                    {{ formatQty(mat.ordered_qty) }}
                  </td>
                  <td
                    class="py-2.5 pr-3 text-right tabular-nums font-semibold"
                    :class="
                      mat.shortage_qty > 0
                        ? 'text-ink-red-7'
                        : 'text-ink-green-7'
                    "
                  >
                    {{
                      mat.shortage_qty > 0
                        ? `${formatQty(mat.shortage_qty)} ${mat.uom}`
                        : 'Cubierto'
                    }}
                  </td>
                  <td class="py-2.5 text-right tabular-nums text-ink-gray-9">
                    {{ money(mat.estimated_purchase_cost) }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </template>
    </section>

    <section
      class="space-y-4"
      aria-label="Rendimiento, merma y tiempos de órdenes de producción"
      data-testid="wo-yield-section"
    >
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 class="text-base font-semibold text-ink-gray-9">
            Rendimiento, merma y tiempo por orden
          </h2>
          <p class="text-sm text-ink-gray-7">
            Seguimiento de piezas buenas, merma registrada y tiempo promedio por
            unidad fabricada.
          </p>
        </div>
        <Button
          label="Actualizar rendimiento"
          variant="subtle"
          :loading="yieldLoading"
          data-refresh-yield
          @click="loadYieldMetrics"
        />
      </div>

      <EmptyState
        v-if="yieldError"
        role="alert"
        state="error"
        title="No pudimos cargar el rendimiento de producción"
        :message="yieldError"
        action="Reintentar"
        data-testid="yield-error"
        @action="loadYieldMetrics"
      />

      <div
        v-else-if="yieldLoading && !yieldData"
        role="status"
        aria-label="Cargando rendimiento de órdenes…"
        class="grid grid-cols-1 gap-3 sm:grid-cols-2"
        data-testid="yield-loading"
      >
        <div
          v-for="n in 2"
          :key="n"
          class="h-32 animate-pulse rounded-7 bg-surface-gray-2"
        />
      </div>

      <template v-else-if="yieldData">
        <KpiGrid
          aria-label="Indicadores de rendimiento"
          data-testid="yield-kpis"
        >
          <KpiTile
            label="Rendimiento promedio"
            :value="`${formatPct(yieldKpis.avg_yield_pct)}%`"
            :hint="`${formatQty(yieldKpis.total_produced_qty)} piezas buenas`"
            :tone="yieldKpis.avg_yield_pct >= 90 ? 'success' : 'warning'"
            data-kpi="yield-avg"
          />
          <KpiTile
            label="Merma promedio"
            :value="`${formatPct(yieldKpis.avg_scrap_pct)}%`"
            :hint="`${formatQty(yieldKpis.total_scrap_qty)} piezas en merma`"
            :tone="yieldKpis.avg_scrap_pct > 5 ? 'danger' : 'neutral'"
            data-kpi="scrap-avg"
          />
          <KpiTile
            label="Tiempo por pieza"
            :value="
              yieldKpis.avg_cycle_time_mins_per_unit !== null &&
              yieldKpis.avg_cycle_time_mins_per_unit !== undefined
                ? `${formatPct(yieldKpis.avg_cycle_time_mins_per_unit)} min`
                : 'Sin dato'
            "
            :hint="`Total registrado: ${formatDuration(yieldKpis.total_time_mins)}`"
            data-kpi="cycle-time-avg"
          />
          <KpiTile
            label="Órdenes analizadas"
            :value="formatQty(yieldKpis.orders_analyzed)"
            hint="Órdenes autorizadas recientes"
            data-kpi="yield-orders-count"
          />
        </KpiGrid>

        <EmptyState
          v-if="!yieldOrders.length"
          title="Sin órdenes para analizar rendimiento"
          message="Cuando se registren avances, mermas o tiempos de trabajo en piso, aquí verás el rendimiento por orden."
          data-testid="yield-empty"
        />

        <div
          v-else
          class="grid grid-cols-1 gap-3 md:grid-cols-2"
          data-testid="yield-cards"
        >
          <article
            v-for="wo in yieldOrders"
            :key="wo.work_order"
            :data-yield-card="wo.work_order"
            class="space-y-3 rounded-7 border border-outline-gray-2 bg-surface-base p-4"
          >
            <div class="flex flex-wrap items-start justify-between gap-2">
              <div class="min-w-0">
                <h3 class="truncate text-base font-semibold text-ink-gray-9">
                  {{ wo.item_name }}
                </h3>
                <p class="text-sm text-ink-gray-7">
                  {{ wo.work_order }} · {{ wo.production_item }}
                </p>
              </div>
              <StatusChip
                :label="wo.status_label"
                :tone="wo.status === 'Completed' ? 'success' : 'info'"
              />
            </div>

            <div class="grid grid-cols-3 gap-2 text-sm tabular-nums">
              <div class="rounded-6 bg-surface-gray-1 p-2.5">
                <div class="text-ink-gray-7">Rendimiento</div>
                <div class="font-semibold text-ink-green-8">
                  {{
                    wo.has_output ? `${formatPct(wo.yield_pct)}%` : 'Sin avance'
                  }}
                </div>
              </div>
              <div class="rounded-6 bg-surface-gray-1 p-2.5">
                <div class="text-ink-gray-7">Merma</div>
                <div
                  class="font-semibold"
                  :class="
                    wo.scrap_pct > 5 ? 'text-ink-red-7' : 'text-ink-gray-9'
                  "
                >
                  {{ formatPct(wo.scrap_pct) }}% ({{ formatQty(wo.scrap_qty) }})
                </div>
              </div>
              <div class="rounded-6 bg-surface-gray-1 p-2.5">
                <div class="text-ink-gray-7">Ciclo / pza</div>
                <div class="font-semibold text-ink-gray-9">
                  {{
                    wo.cycle_time_mins_per_unit !== null &&
                    wo.cycle_time_mins_per_unit !== undefined
                      ? `${formatPct(wo.cycle_time_mins_per_unit)} min`
                      : 'Sin tiempo'
                  }}
                </div>
              </div>
            </div>

            <div
              class="flex flex-wrap items-center justify-between gap-2 border-t border-outline-gray-1 pt-2 text-sm tabular-nums text-ink-gray-7"
            >
              <span>
                Producidas:
                <strong class="font-semibold text-ink-gray-9">
                  {{ formatQty(wo.produced_qty) }} /
                  {{ formatQty(wo.planned_qty) }}
                </strong>
                {{ wo.stock_uom || 'pzas' }}
              </span>
              <span>
                Tiempo total:
                <strong class="font-semibold text-ink-gray-9">
                  {{ formatDuration(wo.total_time_mins) }}
                </strong>
              </span>
            </div>
          </article>
        </div>
      </template>
    </section>
  </div>
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import { call } from 'frappe-ui'
import {
  Button,
  EmptyState,
  FilterChips,
  KpiGrid,
  KpiTile,
  StatusChip,
} from '@/components/ui'
import { errorText } from '@/utils/errorText'
import {
  formatCurrency,
  formatNumber,
  tenantCurrency,
} from '@/utils/tenantFormat'

const API_BASE = 'doco.workspaces.manufactura_piso'

const BASE_MATERIAL_CHIPS = [
  { value: '', label: 'Todos' },
  { value: 'faltante', label: 'Con faltante' },
  { value: 'disponible', label: 'Disponibles' },
]

const props = defineProps({
  company: { type: String, default: '' },
  currency: { type: String, default: '' },
  workOrders: { type: Array, default: () => [] },
})

const fetchedBoms = ref([])
const bomsError = ref('')
const selectedBom = ref('')
const targetQty = ref(10)
const warehouseFilter = ref('')

const simulating = ref(false)
const simError = ref('')
const simulation = ref(null)
const collapsedNodes = ref(new Set())
const materialFilter = ref('')

const creatingDraft = ref(false)
const draftCreated = ref(null)
const draftError = ref('')

const yieldLoading = ref(false)
const yieldError = ref('')
const yieldData = ref(null)

const activeCurrency = computed(
  () =>
    simulation.value?.currency ||
    yieldData.value?.currency ||
    props.currency ||
    tenantCurrency(),
)

const bomOptions = computed(() => {
  const seen = new Map()
  for (const b of fetchedBoms.value || []) {
    if (b.name) {
      seen.set(b.name, {
        name: b.name,
        item_name: b.item_name || b.item_code || b.name,
      })
    }
  }
  for (const wo of props.workOrders || []) {
    if (wo.bom_no && !seen.has(wo.bom_no)) {
      seen.set(wo.bom_no, {
        name: wo.bom_no,
        item_name: wo.item_name || wo.production_item || wo.bom_no,
      })
    }
  }
  return [...seen.values()]
})

const canSimulate = computed(
  () =>
    Boolean(selectedBom.value) &&
    Number.isFinite(Number(targetQty.value)) &&
    Number(targetQty.value) > 0 &&
    !simulating.value,
)

const explosionNodes = computed(() => simulation.value?.explosion?.nodes || [])

const childrenByParent = computed(() => {
  const map = new Map()
  for (const node of explosionNodes.value) {
    const parent = node.parent_id || ''
    if (!map.has(parent)) map.set(parent, [])
    map.get(parent).push(node)
  }
  return map
})

const subAssemblyIds = computed(() =>
  explosionNodes.value
    .filter((n) => (childrenByParent.value.get(n.id) || []).length > 0)
    .map((n) => n.id),
)

const visibleTreeNodes = computed(() => {
  const result = []
  function walk(parentId) {
    const kids = childrenByParent.value.get(parentId) || []
    for (const node of kids) {
      result.push(node)
      if (!collapsedNodes.value.has(node.id)) {
        walk(node.id)
      }
    }
  }
  walk('')
  return result
})

const limitingHint = computed(() => {
  if (!simulation.value) return ''
  if (simulation.value.can_build_full_qty)
    return 'Alcanza para el lote completo'
  if (simulation.value.limiting_item_name || simulation.value.limiting_item) {
    return `Limitado por ${simulation.value.limiting_item_name || simulation.value.limiting_item}`
  }
  return 'Existencia insuficiente'
})

const materialFilterChips = computed(() => {
  const all = simulation.value?.materials || []
  const missing = simulation.value?.shortage_items_count || 0
  const ready = simulation.value?.ready_items_count || 0
  return BASE_MATERIAL_CHIPS.map((chip) => ({
    ...chip,
    count:
      chip.value === 'faltante'
        ? missing
        : chip.value === 'disponible'
          ? ready
          : all.length,
  }))
})

const filteredMaterials = computed(() => {
  const list = simulation.value?.materials || []
  if (!materialFilter.value) return list
  return list.filter((m) => m.status === materialFilter.value)
})

const canCreateDraftSupply = computed(
  () =>
    Boolean(simulation.value?.shortages?.length) &&
    simulation.value?.capabilities?.create_material_request !== false &&
    !creatingDraft.value,
)

const yieldKpis = computed(
  () =>
    yieldData.value?.kpis || {
      orders_analyzed: 0,
      total_produced_qty: 0,
      total_scrap_qty: 0,
      avg_yield_pct: 0,
      avg_scrap_pct: 0,
      total_time_mins: 0,
      avg_cycle_time_mins_per_unit: null,
    },
)

const yieldOrders = computed(() => yieldData.value?.orders || [])

const purchaseTone = computed(() => {
  const cost = simulation.value?.estimated_purchase_cost
  if (cost === null || cost === undefined) return 'neutral'
  return cost > 0 ? 'warning' : 'success'
})

function money(value) {
  return formatCurrency(value, activeCurrency.value)
}

function formatQty(value) {
  return formatNumber(Number(value) || 0, { maximumFractionDigits: 2 })
}

function formatPct(value) {
  return formatNumber(Number(value) || 0, { maximumFractionDigits: 1 })
}

function formatDuration(mins) {
  const n = Number(mins) || 0
  if (n <= 0) return 'Sin tiempo'
  if (n < 60) return `${formatPct(n)} min`
  const hrs = Math.floor(n / 60)
  const rem = Math.round(n % 60)
  return rem > 0 ? `${hrs} h ${rem} min` : `${hrs} h`
}

function hasChildren(nodeId) {
  return (childrenByParent.value.get(nodeId) || []).length > 0
}

function toggleBomNode(nodeId) {
  const next = new Set(collapsedNodes.value)
  if (next.has(nodeId)) next.delete(nodeId)
  else next.add(nodeId)
  collapsedNodes.value = next
}

function expandAllNodes() {
  collapsedNodes.value = new Set()
}

function collapseAllNodes() {
  collapsedNodes.value = new Set(subAssemblyIds.value)
}

async function loadBoms() {
  bomsError.value = ''
  try {
    const res = await call(`${API_BASE}.listar_boms_activas`, {
      company: props.company || '',
    })
    fetchedBoms.value = res?.boms || []
    if (!selectedBom.value && bomOptions.value.length) {
      selectedBom.value = bomOptions.value[0].name
    }
  } catch (err) {
    bomsError.value = errorText(
      err,
      'No se pudieron cargar las listas de materiales activas.',
    )
  }
}

async function runSimulation() {
  if (!canSimulate.value) return
  simulating.value = true
  simError.value = ''
  draftCreated.value = null
  draftError.value = ''
  try {
    simulation.value = await call(`${API_BASE}.simular_faltantes_mrp`, {
      bom_no: selectedBom.value,
      target_qty: Number(targetQty.value),
      warehouse: warehouseFilter.value.trim(),
      company: props.company || '',
    })
    collapsedNodes.value = new Set()
  } catch (err) {
    simError.value = errorText(
      err,
      'No se pudo ejecutar la simulación de faltantes MRP.',
    )
  } finally {
    simulating.value = false
  }
}

async function createDraftSupply(docKind) {
  if (!canCreateDraftSupply.value) return
  creatingDraft.value = true
  draftError.value = ''
  draftCreated.value = null
  try {
    const shortageItems = (simulation.value?.shortages || []).map((row) => ({
      item_code: row.item_code,
      qty: row.shortage_qty,
      uom: row.uom,
      warehouse: warehouseFilter.value.trim(),
      rate: row.unit_cost,
    }))
    draftCreated.value = await call(`${API_BASE}.crear_borrador_abasto_mrp`, {
      items: shortageItems,
      doc_kind: docKind,
      company: props.company || simulation.value?.company || '',
    })
  } catch (err) {
    draftError.value = errorText(
      err,
      'No se pudo crear el borrador de solicitud de compra.',
    )
  } finally {
    creatingDraft.value = false
  }
}

async function loadYieldMetrics() {
  yieldLoading.value = true
  yieldError.value = ''
  try {
    yieldData.value = await call(`${API_BASE}.rendimiento_ordenes_produccion`, {
      company: props.company || '',
      limit: 30,
    })
  } catch (err) {
    yieldError.value = errorText(
      err,
      'No se pudo cargar el rendimiento de las órdenes de producción.',
    )
  } finally {
    yieldLoading.value = false
  }
}

watch(
  bomOptions,
  (opts) => {
    if (!selectedBom.value && opts.length) {
      selectedBom.value = opts[0].name
    }
  },
  { immediate: true },
)

onMounted(() => {
  loadBoms()
  loadYieldMetrics()
})
</script>
