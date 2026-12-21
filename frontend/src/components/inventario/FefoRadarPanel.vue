<template>
  <section
    class="space-y-5"
    aria-label="Radar de caducidad FEFO"
    data-fefo-radar-panel
  >
    <div
      v-if="quarantineSuccess"
      role="status"
      class="space-y-1 rounded-7 border border-outline-gray-2 bg-surface-green-2 p-4 text-sm text-ink-green-8"
      data-quarantine-success
    >
      <p class="font-semibold">
        Borrador de cuarentena creado ({{ quarantineSuccess.name }})
      </p>
      <p>
        Lote
        <strong class="font-mono">{{ quarantineSuccess.batch_no }}</strong> ·
        {{ formatQty(quarantineSuccess.qty) }} pzas hacia
        {{ quarantineSuccess.quarantine_warehouse }} (en borrador para
        revisión).
      </p>
    </div>

    <p
      v-if="radarError"
      role="alert"
      class="rounded-7 bg-surface-red-1 p-4 text-sm text-ink-red-7"
      data-fefo-error
    >
      {{ radarError }}
    </p>

    <div
      v-else-if="radarLoading && !radarLoaded"
      role="status"
      aria-label="Cargando radar de caducidad FEFO…"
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
      <KpiGrid data-fefo-kpis>
        <KpiTile
          label="Vencidos"
          :value="formatQty(kpis.vencidos)"
          :hint="money(kpis.vencidos_valor)"
          :tone="kpis.vencidos > 0 ? 'danger' : 'neutral'"
        />
        <KpiTile
          label="1 a 30 días"
          :value="formatQty(kpis.en_30d)"
          :hint="money(kpis.en_30d_valor)"
          :tone="kpis.en_30d > 0 ? 'danger' : 'neutral'"
        />
        <KpiTile
          label="31 a 60 días"
          :value="formatQty(kpis.en_60d)"
          :hint="money(kpis.en_60d_valor)"
          :tone="kpis.en_60d > 0 ? 'warning' : 'neutral'"
        />
        <KpiTile
          label="61 a 90 días"
          :value="formatQty(kpis.en_90d)"
          :hint="money(kpis.en_90d_valor)"
          tone="neutral"
        />
      </KpiGrid>

      <div
        class="flex flex-col gap-3 rounded-7 border border-outline-gray-2 bg-surface-gray-1 p-3 sm:flex-row sm:items-end sm:justify-between"
      >
        <FilterChips
          v-model="bucketFilter"
          :chips="BUCKET_CHIPS"
          label="Ventana de caducidad"
          :deselectable="false"
          inline
          data-fefo-bucket-chips
        />
        <label
          class="flex flex-col gap-1 text-xs font-medium text-ink-gray-7 sm:w-60"
        >
          Bodega
          <select
            v-model="selectedWarehouse"
            data-fefo-warehouse-filter
            class="min-h-10 rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-sm text-ink-gray-9"
          >
            <option value="">Todas las bodegas</option>
            <option v-for="wh in warehouses" :key="wh.value" :value="wh.value">
              {{ wh.label }}
            </option>
          </select>
        </label>
      </div>

      <section class="space-y-3" aria-label="Lotes ordenados por FEFO">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 class="text-base font-semibold text-ink-gray-9">
              Prioridad de salida FEFO (primero en caducar, primero en salir)
            </h2>
            <p class="text-xs text-ink-gray-7">
              Valor total en riesgo:
              <strong class="tabular-nums text-ink-gray-9">
                {{ money(kpis.total_value_at_risk) }}
              </strong>
            </p>
          </div>
          <Button
            label="Actualizar"
            variant="subtle"
            size="sm"
            :loading="radarLoading"
            data-fefo-refresh
            @click="loadRadar"
          />
        </div>

        <EmptyState
          v-if="!filteredBatches.length"
          state="empty"
          title="Sin lotes en riesgo de caducidad"
          message="No hay lotes vencidos ni próximos a vencer dentro de los próximos 90 días."
        />

        <div
          v-else
          class="overflow-hidden rounded-7 border border-outline-gray-2 bg-surface-base"
        >
          <ul class="divide-y divide-outline-gray-1 sm:hidden" data-fefo-cards>
            <li
              v-for="row in filteredBatches"
              :key="`${row.batch_no}::${row.warehouse}`"
              class="space-y-2 p-4"
              data-fefo-row
            >
              <div class="flex items-start justify-between gap-2">
                <div class="min-w-0">
                  <p class="font-medium text-ink-gray-9">
                    {{ row.item_name }}
                  </p>
                  <p class="text-xs text-ink-gray-7">
                    <span class="font-mono">{{ row.batch_no }}</span> ·
                    {{ row.warehouse || 'Sin bodega' }}
                  </p>
                </div>
                <StatusChip
                  :label="expiryBadgeLabel(row)"
                  :tone="bucketTone(row.bucket)"
                />
              </div>
              <div
                class="flex items-baseline justify-between text-xs text-ink-gray-7"
              >
                <span>
                  Caduca {{ formatDate(row.expiry_date) }} ·
                  {{ formatQty(row.qty) }} {{ row.stock_uom || 'pzas' }}
                </span>
                <strong class="text-sm tabular-nums text-ink-red-7">
                  {{ money(row.value_at_risk) }}
                </strong>
              </div>
              <div class="flex flex-wrap items-center gap-2 pt-1">
                <Button
                  v-if="canQuarantine && row.warehouse"
                  label="Enviar a cuarentena (borrador)"
                  variant="subtle"
                  size="sm"
                  :data-quarantine-btn="row.batch_no"
                  @click="openQuarantineSheet(row)"
                />
                <Button
                  label="Rastrear"
                  variant="ghost"
                  size="sm"
                  :data-fefo-trace-btn="row.batch_no"
                  @click="emit('trace', row.batch_no)"
                />
              </div>
            </li>
          </ul>

          <div class="hidden overflow-x-auto sm:block" data-fefo-table>
            <table class="w-full text-left text-sm">
              <thead>
                <tr
                  class="border-b border-outline-gray-2 bg-surface-gray-1 text-xs font-medium text-ink-gray-7"
                >
                  <th class="px-4 py-2.5">Producto y lote</th>
                  <th class="px-4 py-2.5">Bodega</th>
                  <th class="px-4 py-2.5">Caducidad</th>
                  <th class="px-4 py-2.5 text-right">Existencia</th>
                  <th class="px-4 py-2.5 text-right">Valor en riesgo</th>
                  <th class="px-4 py-2.5 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-outline-gray-1">
                <tr
                  v-for="row in filteredBatches"
                  :key="`${row.batch_no}::${row.warehouse}`"
                  class="hover:bg-surface-gray-1"
                  data-fefo-row
                >
                  <td class="px-4 py-3">
                    <p class="font-medium text-ink-gray-9">
                      {{ row.item_name }}
                    </p>
                    <p class="text-xs text-ink-gray-7">
                      <span class="font-mono">{{ row.batch_no }}</span> ·
                      {{ row.item_code }}
                    </p>
                  </td>
                  <td class="px-4 py-3 text-ink-gray-7">
                    {{ row.warehouse || '—' }}
                  </td>
                  <td class="px-4 py-3">
                    <div class="flex flex-wrap items-center gap-1.5">
                      <span class="text-xs text-ink-gray-7">
                        {{ formatDate(row.expiry_date) }}
                      </span>
                      <StatusChip
                        :label="expiryBadgeLabel(row)"
                        :tone="bucketTone(row.bucket)"
                      />
                    </div>
                  </td>
                  <td class="px-4 py-3 text-right tabular-nums text-ink-gray-9">
                    {{ formatQty(row.qty) }}
                    <span v-if="row.stock_uom" class="text-xs text-ink-gray-7">
                      {{ row.stock_uom }}
                    </span>
                  </td>
                  <td
                    class="px-4 py-3 text-right font-semibold tabular-nums text-ink-red-7"
                  >
                    {{ money(row.value_at_risk) }}
                  </td>
                  <td class="px-4 py-3 text-right">
                    <div class="flex flex-wrap justify-end gap-1.5">
                      <Button
                        v-if="canQuarantine && row.warehouse"
                        label="Enviar a cuarentena (borrador)"
                        variant="subtle"
                        size="sm"
                        :data-quarantine-btn="row.batch_no"
                        @click="openQuarantineSheet(row)"
                      />
                      <Button
                        label="Rastrear"
                        variant="ghost"
                        size="sm"
                        :data-fefo-trace-btn="row.batch_no"
                        @click="emit('trace', row.batch_no)"
                      />
                    </div>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </template>

    <BottomSheet
      v-model:open="quarantineSheetOpen"
      title="Enviar lote a cuarentena (borrador)"
      subtitle="Crea un traslado en borrador para aislar este lote antes de confirmar."
      data-quarantine-sheet
    >
      <div v-if="selectedLot" class="space-y-3">
        <p
          v-if="quarantineError"
          role="alert"
          class="rounded-7 bg-surface-red-1 p-3 text-sm text-ink-red-7"
          data-quarantine-error
        >
          {{ quarantineError }}
        </p>

        <div
          class="rounded-7 border border-outline-gray-2 bg-surface-gray-1 p-3 text-sm"
        >
          <p class="font-semibold text-ink-gray-9">
            {{ selectedLot.item_name }}
          </p>
          <p class="text-xs text-ink-gray-7">
            Lote <span class="font-mono">{{ selectedLot.batch_no }}</span> ·
            Origen: {{ selectedLot.warehouse }} · Caduca
            {{ formatDate(selectedLot.expiry_date) }}
          </p>
        </div>

        <label class="flex flex-col gap-1 text-xs font-medium text-ink-gray-7">
          Bodega de cuarentena
          <select
            v-model="quarantineForm.quarantine_warehouse"
            data-quarantine-warehouse
            class="min-h-10 rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-sm text-ink-gray-9"
          >
            <option value="">Selecciona bodega destino</option>
            <option
              v-for="wh in quarantineDestinationOptions"
              :key="wh.value"
              :value="wh.value"
            >
              {{ wh.label }}{{ wh.recommended ? ' (Recomendada)' : '' }}
            </option>
          </select>
        </label>

        <label class="flex flex-col gap-1 text-xs font-medium text-ink-gray-7">
          Cantidad a aislar
          <input
            v-model.number="quarantineForm.qty"
            type="number"
            min="0.01"
            step="any"
            data-quarantine-qty
            class="min-h-10 rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-right text-sm tabular-nums text-ink-gray-9"
          />
        </label>
      </div>

      <template #actions>
        <Button
          label="Cancelar"
          variant="ghost"
          size="lg"
          class="min-h-11 w-full"
          @click="quarantineSheetOpen = false"
        />
        <Button
          label="Crear borrador de cuarentena"
          variant="solid"
          size="lg"
          class="min-h-11 w-full"
          :loading="quarantineSaving"
          :disabled="
            !quarantineForm.quarantine_warehouse || !(quarantineForm.qty > 0)
          "
          data-submit-quarantine
          @click="submitQuarantine"
        />
      </template>
    </BottomSheet>
  </section>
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

const BUCKET_CHIPS = [
  { value: '', label: 'Todos' },
  { value: 'vencidos', label: 'Vencidos' },
  { value: '30d', label: '1 a 30 días' },
  { value: '60d', label: '31 a 60 días' },
  { value: '90d', label: '61 a 90 días' },
]

const props = defineProps({
  company: { type: String, default: '' },
})

const emit = defineEmits(['trace'])

const selectedWarehouse = ref('')
const bucketFilter = ref('')
const radarLoading = ref(false)
const radarLoaded = ref(false)
const radarError = ref('')
const currency = ref('')
const resolvedCompany = ref('')
const warehouses = ref([])
const quarantineWarehouses = ref([])
const canQuarantine = ref(false)
const batches = ref([])
const kpis = ref({
  total_batches: 0,
  total_qty: 0,
  total_value_at_risk: 0,
  vencidos: 0,
  vencidos_valor: 0,
  en_30d: 0,
  en_30d_valor: 0,
  en_60d: 0,
  en_60d_valor: 0,
  en_90d: 0,
  en_90d_valor: 0,
})

const quarantineSheetOpen = ref(false)
const selectedLot = ref(null)
const quarantineSaving = ref(false)
const quarantineError = ref('')
const quarantineSuccess = ref(null)
const quarantineForm = reactive({
  quarantine_warehouse: '',
  qty: 1,
})

const effectiveCurrency = computed(() => currency.value || tenantCurrency())

const filteredBatches = computed(() => {
  if (!bucketFilter.value) return batches.value
  return batches.value.filter((row) => row.bucket === bucketFilter.value)
})

const quarantineDestinationOptions = computed(() => {
  const src = selectedLot.value?.warehouse || ''
  const source = quarantineWarehouses.value.length
    ? quarantineWarehouses.value
    : warehouses.value
  return source.filter((w) => w.value !== src)
})

function money(value) {
  return formatCurrency(Number(value) || 0, effectiveCurrency.value)
}

function formatQty(value) {
  return formatNumber(Number(value) || 0, { maximumFractionDigits: 2 }) || '0'
}

function formatDate(value) {
  if (!value) return '—'
  return formatLocaleDate(`${String(value).slice(0, 10)}T12:00:00`) || value
}

function bucketTone(bucket) {
  if (bucket === 'vencidos' || bucket === '30d') return 'danger'
  if (bucket === '60d') return 'warning'
  return 'neutral'
}

function expiryBadgeLabel(row) {
  const days = Number(row.days_to_expiry) || 0
  if (days < 0) return `Vencido hace ${Math.abs(days)} d`
  if (days === 0) return 'Caduca hoy'
  return `En ${days} d`
}

let radarSeq = 0
async function loadRadar() {
  const seq = ++radarSeq
  radarLoading.value = true
  radarError.value = ''
  try {
    const res = await call(`${API_BASE}.radar_caducidad_fefo`, {
      warehouse: selectedWarehouse.value || '',
      horizon_days: 90,
      company: props.company || '',
    })
    if (seq !== radarSeq) return
    batches.value = Array.isArray(res?.lotes) ? res.lotes : []
    warehouses.value = Array.isArray(res?.warehouses) ? res.warehouses : []
    quarantineWarehouses.value = Array.isArray(res?.quarantine_warehouses)
      ? res.quarantine_warehouses
      : []
    currency.value = res?.currency || ''
    resolvedCompany.value = res?.company || props.company || ''
    canQuarantine.value = Boolean(res?.can_quarantine)
    if (res?.kpis) {
      kpis.value = {
        total_batches: res.kpis.total_batches ?? 0,
        total_qty: res.kpis.total_qty ?? 0,
        total_value_at_risk: res.kpis.total_value_at_risk ?? 0,
        vencidos: res.kpis.vencidos ?? 0,
        vencidos_valor: res.kpis.vencidos_valor ?? 0,
        en_30d: res.kpis.en_30d ?? 0,
        en_30d_valor: res.kpis.en_30d_valor ?? 0,
        en_60d: res.kpis.en_60d ?? 0,
        en_60d_valor: res.kpis.en_60d_valor ?? 0,
        en_90d: res.kpis.en_90d ?? 0,
        en_90d_valor: res.kpis.en_90d_valor ?? 0,
      }
    }
    radarLoaded.value = true
  } catch (err) {
    if (seq === radarSeq) {
      radarError.value = errorText(
        err,
        'No se pudo cargar el radar de caducidad FEFO.',
      )
    }
  } finally {
    if (seq === radarSeq) radarLoading.value = false
  }
}

function openQuarantineSheet(lot) {
  selectedLot.value = lot
  quarantineError.value = ''
  quarantineForm.qty = Number(lot.qty) || 1
  const dests = quarantineDestinationOptions.value
  quarantineForm.quarantine_warehouse = dests[0]?.value || ''
  quarantineSheetOpen.value = true
}

async function submitQuarantine() {
  if (!selectedLot.value) return
  quarantineSaving.value = true
  quarantineError.value = ''
  quarantineSuccess.value = null
  try {
    const res = await call(`${API_BASE}.crear_borrador_cuarentena_lote`, {
      item_code: selectedLot.value.item_code,
      batch_no: selectedLot.value.batch_no,
      source_warehouse: selectedLot.value.warehouse,
      quarantine_warehouse: quarantineForm.quarantine_warehouse,
      qty: Number(quarantineForm.qty) || 0,
      company: resolvedCompany.value || props.company || '',
    })
    quarantineSuccess.value = res
    quarantineSheetOpen.value = false
    await loadRadar()
  } catch (err) {
    quarantineError.value = errorText(
      err,
      'No se pudo crear el borrador de cuarentena.',
    )
  } finally {
    quarantineSaving.value = false
  }
}

watch(selectedWarehouse, () => {
  if (radarLoaded.value) loadRadar()
})

onMounted(() => {
  loadRadar()
})
</script>
