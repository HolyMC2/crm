<template>
  <section
    class="space-y-4 rounded-7 border border-outline-gray-2 bg-surface-base p-4"
    aria-label="Ciclo de vida de activos fijos"
    data-testid="activos-ciclo-panel"
  >
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div>
        <h2 class="text-base font-semibold text-ink-gray-9">
          Ciclo de vida de activos
        </h2>
        <p class="text-sm text-ink-gray-7">
          Simula depreciaciones, genera la póliza borrador del mes, calcula
          bajas o ventas y revisa traslados.
        </p>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <Button
          variant="subtle"
          label="Ver calendario de depreciación"
          class="min-h-10"
          data-testid="btn-open-schedule"
          @click="openScheduleSheet()"
        />
        <Button
          v-if="canWrite"
          variant="solid"
          label="Generar borrador mensual"
          class="min-h-10"
          :loading="batchLoading"
          data-testid="btn-batch-dep-draft"
          @click="runMonthlyDraft"
        />
        <Button
          variant="subtle"
          label="Calcular baja o venta"
          class="min-h-10"
          data-testid="btn-open-disposal"
          @click="openDisposalSheet()"
        />
      </div>
    </div>

    <p
      v-if="panelNotice"
      role="status"
      class="rounded-6 bg-surface-green-1 px-4 py-3 text-sm text-ink-green-8"
      data-testid="ciclo-notice"
    >
      {{ panelNotice }}
    </p>
    <p
      v-if="panelError"
      role="alert"
      class="rounded-6 bg-surface-red-1 px-4 py-3 text-sm text-ink-red-7"
      data-testid="ciclo-error"
    >
      {{ panelError }}
    </p>

    <div class="space-y-3 border-t border-outline-gray-1 pt-4">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h3 class="text-base font-semibold text-ink-gray-9">
          Historial de traslados
        </h3>
        <Button
          variant="subtle"
          :label="transfersLoaded ? 'Actualizar traslados' : 'Ver traslados'"
          :loading="transfersLoading"
          data-testid="btn-refresh-transfers"
          @click="loadTransfers"
        />
      </div>

      <div
        v-if="transferFilterChips.length > 1"
        class="flex flex-wrap gap-2"
        role="group"
        aria-label="Filtrar traslados por tipo"
        data-testid="transfer-purpose-chips"
      >
        <button
          v-for="chip in transferFilterChips"
          :key="chip.value"
          type="button"
          class="press inline-flex min-h-9 items-center rounded-full px-3 text-sm"
          :class="
            transferPurpose === chip.value
              ? 'bg-[var(--muelle-secondary-container)] font-medium text-[var(--muelle-on-secondary-container)]'
              : 'border border-outline-gray-2 text-ink-gray-7'
          "
          :data-purpose-chip="chip.value || 'todos'"
          @click="transferPurpose = chip.value"
        >
          {{ chip.label }}
        </button>
      </div>

      <p
        v-if="!transfersLoaded && !transfersLoading && !transfersError"
        class="rounded-6 bg-surface-gray-1 px-3 py-2.5 text-sm text-ink-gray-7"
        data-testid="transfers-idle"
      >
        Consulta los cambios de ubicación o responsable registrados para tus
        activos.
      </p>
      <p
        v-else-if="transfersLoading && !transfersLoaded"
        role="status"
        class="text-sm text-ink-gray-7"
      >
        Cargando historial de traslados…
      </p>
      <p
        v-else-if="transfersError"
        role="alert"
        class="rounded-6 bg-surface-red-1 px-3 py-2 text-sm text-ink-red-7"
        data-testid="transfers-error"
      >
        {{ transfersError }}
      </p>
      <EmptyState
        v-else-if="!filteredTransfers.length"
        state="empty"
        title="Sin traslados registrados"
        message="Cuando muevas un activo de sucursal o cambies de responsable, verás aquí cada movimiento."
        data-testid="transfers-empty"
      />
      <ul
        v-else
        class="divide-y divide-outline-gray-1 rounded-6 border border-outline-gray-2"
        data-testid="transfers-list"
      >
        <li
          v-for="row in filteredTransfers"
          :key="row.movement + '-' + row.asset"
          class="flex flex-col gap-1.5 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between"
          :data-transfer="row.movement"
        >
          <div class="min-w-0 space-y-1">
            <div class="flex flex-wrap items-center gap-2">
              <span class="truncate text-sm font-medium text-ink-gray-9">
                {{ row.asset_name }}
              </span>
              <StatusChip :label="row.purpose_label" tone="info" />
            </div>
            <p class="text-sm text-ink-gray-7">
              {{ transferRouteText(row) }}
            </p>
          </div>
          <div class="text-left sm:text-right">
            <p class="text-sm font-medium text-ink-gray-8">
              {{ shortDate(row.transaction_date) }}
            </p>
            <p class="text-xs text-ink-gray-7">
              {{ row.movement }}
            </p>
          </div>
        </li>
      </ul>
    </div>

    <BottomSheet
      v-model:open="scheduleSheetOpen"
      title="Calendario de depreciación"
      subtitle="Simula periodo por periodo en línea recta o doble saldo decreciente."
    >
      <p
        v-if="scheduleError"
        role="alert"
        class="mb-3 rounded-6 bg-surface-red-1 px-3 py-2 text-sm text-ink-red-7"
        data-testid="schedule-error"
      >
        {{ scheduleError }}
      </p>
      <form class="space-y-3" @submit.prevent="previewSchedule">
        <label v-if="assets.length" class="block">
          <span class="mb-1 block text-sm font-medium text-ink-gray-8">
            Activo existente (opcional)
          </span>
          <select
            v-model="scheduleForm.asset_name"
            class="h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-base text-ink-gray-9"
            data-testid="schedule-asset-select"
            @change="onPickScheduleAsset"
          >
            <option value="">Simulación libre</option>
            <option v-for="a in assets" :key="a.name" :value="a.name">
              {{ a.asset_name }} ({{
                money(a.gross_purchase_amount, activeCurrency)
              }})
            </option>
          </select>
        </label>

        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label class="block">
            <span class="mb-1 block text-sm font-medium text-ink-gray-8">
              Valor de compra
            </span>
            <input
              v-model="scheduleForm.purchase_amount"
              inputmode="decimal"
              placeholder="0.00"
              class="h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-base tabular-nums text-ink-gray-9"
              data-testid="schedule-purchase-amount"
            />
          </label>
          <label class="block">
            <span class="mb-1 block text-sm font-medium text-ink-gray-8">
              Valor de rescate
            </span>
            <input
              v-model="scheduleForm.salvage_value"
              inputmode="decimal"
              placeholder="0.00"
              class="h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-base tabular-nums text-ink-gray-9"
              data-testid="schedule-salvage-value"
            />
          </label>
        </div>

        <div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <label class="block">
            <span class="mb-1 block text-sm font-medium text-ink-gray-8">
              Método
            </span>
            <select
              v-model="scheduleForm.method"
              class="h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-base text-ink-gray-9"
              data-testid="schedule-method"
            >
              <option value="straight_line">Línea recta</option>
              <option value="double_declining">Doble saldo decreciente</option>
            </select>
          </label>
          <label class="block">
            <span class="mb-1 block text-sm font-medium text-ink-gray-8">
              Periodos
            </span>
            <input
              v-model="scheduleForm.total_periods"
              type="number"
              min="1"
              max="600"
              class="h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-base tabular-nums text-ink-gray-9"
              data-testid="schedule-periods"
            />
          </label>
          <label class="block">
            <span class="mb-1 block text-sm font-medium text-ink-gray-8">
              Fecha inicial
            </span>
            <input
              v-model="scheduleForm.start_date"
              type="date"
              class="h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-base text-ink-gray-9"
              data-testid="schedule-start-date"
            />
          </label>
        </div>

        <div class="flex justify-end">
          <Button
            type="submit"
            variant="solid"
            label="Calcular calendario"
            class="min-h-10"
            :loading="scheduleLoading"
            data-testid="btn-calc-schedule"
          />
        </div>
      </form>

      <div
        v-if="scheduleResult"
        class="mt-4 space-y-3"
        data-testid="schedule-result"
      >
        <div
          class="grid grid-cols-3 gap-2 rounded-6 bg-surface-gray-1 p-3 text-sm"
        >
          <div>
            <span class="block text-xs text-ink-gray-7">Total depreciable</span>
            <span class="font-semibold tabular-nums text-ink-gray-9">
              {{ money(scheduleResult.total_depreciation, activeCurrency) }}
            </span>
          </div>
          <div>
            <span class="block text-xs text-ink-gray-7">Valor final</span>
            <span class="font-semibold tabular-nums text-ink-gray-9">
              {{ money(scheduleResult.final_book_value, activeCurrency) }}
            </span>
          </div>
          <div>
            <span class="block text-xs text-ink-gray-7">Método</span>
            <span class="font-medium text-ink-gray-9">
              {{ scheduleResult.method_label }}
            </span>
          </div>
        </div>

        <div
          v-if="scheduleResult.rows?.length"
          class="max-h-72 overflow-y-auto rounded-6 border border-outline-gray-2"
        >
          <table class="w-full text-left text-sm" data-testid="schedule-table">
            <thead
              class="border-b border-outline-gray-1 bg-surface-gray-1 text-xs text-ink-gray-7"
            >
              <tr>
                <th class="px-3 py-2 font-medium">#</th>
                <th class="px-3 py-2 font-medium">Fecha</th>
                <th class="px-3 py-2 text-right font-medium">Gasto</th>
                <th class="px-3 py-2 text-right font-medium">Acumulado</th>
                <th class="px-3 py-2 text-right font-medium">Valor libros</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-outline-gray-1">
              <tr v-for="row in scheduleResult.rows" :key="row.period">
                <td class="px-3 py-1.5 tabular-nums text-ink-gray-7">
                  {{ row.period }}
                </td>
                <td class="px-3 py-1.5 text-ink-gray-8">
                  {{ shortDate(row.schedule_date) }}
                </td>
                <td class="px-3 py-1.5 text-right tabular-nums text-ink-gray-9">
                  {{ money(row.depreciation_amount, activeCurrency) }}
                </td>
                <td class="px-3 py-1.5 text-right tabular-nums text-ink-gray-7">
                  {{ money(row.accumulated_depreciation, activeCurrency) }}
                </td>
                <td
                  class="px-3 py-1.5 text-right font-medium tabular-nums text-ink-gray-9"
                >
                  {{ money(row.net_book_value, activeCurrency) }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </BottomSheet>

    <BottomSheet
      v-model:open="disposalSheetOpen"
      title="Calculadora de baja o venta"
      subtitle="Calcula la utilidad o pérdida contable y crea una póliza borrador balanceada."
    >
      <p
        v-if="disposalError"
        role="alert"
        class="mb-3 rounded-6 bg-surface-red-1 px-3 py-2 text-sm text-ink-red-7"
        data-testid="disposal-error"
      >
        {{ disposalError }}
      </p>
      <form class="space-y-3" @submit.prevent="calculateDisposal(false)">
        <label class="block">
          <span class="mb-1 block text-sm font-medium text-ink-gray-8">
            Activo fijo
          </span>
          <select
            v-model="disposalForm.asset_name"
            class="h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-base text-ink-gray-9"
            data-testid="disposal-asset-select"
          >
            <option value="">Selecciona un activo</option>
            <option v-for="a in assets" :key="a.name" :value="a.name">
              {{ a.asset_name }} · En libros
              {{ money(a.value_after_depreciation, activeCurrency) }}
            </option>
          </select>
        </label>

        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label class="block">
            <span class="mb-1 block text-sm font-medium text-ink-gray-8">
              Precio de venta (0 si es baja)
            </span>
            <input
              v-model="disposalForm.sale_amount"
              inputmode="decimal"
              placeholder="0.00"
              class="h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-base tabular-nums text-ink-gray-9"
              data-testid="disposal-sale-amount"
            />
          </label>
          <label class="block">
            <span class="mb-1 block text-sm font-medium text-ink-gray-8">
              Fecha de baja o venta
            </span>
            <input
              v-model="disposalForm.disposal_date"
              type="date"
              class="h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-base text-ink-gray-9"
              data-testid="disposal-date"
            />
          </label>
        </div>

        <div class="flex justify-end">
          <Button
            type="submit"
            variant="subtle"
            label="Calcular resultado"
            class="min-h-10"
            :loading="disposalLoading"
            data-testid="btn-calc-disposal"
          />
        </div>
      </form>

      <div
        v-if="disposalResult"
        class="mt-4 space-y-3"
        data-testid="disposal-result"
      >
        <div
          class="grid grid-cols-2 gap-3 rounded-6 bg-surface-gray-1 p-3 text-sm sm:grid-cols-4"
        >
          <div>
            <span class="block text-xs text-ink-gray-7">Valor bruto</span>
            <span class="font-medium tabular-nums text-ink-gray-9">
              {{ money(disposalResult.gross_purchase_amount, activeCurrency) }}
            </span>
          </div>
          <div>
            <span class="block text-xs text-ink-gray-7">Depreciado</span>
            <span class="font-medium tabular-nums text-ink-gray-8">
              {{
                money(disposalResult.accumulated_depreciation, activeCurrency)
              }}
            </span>
          </div>
          <div>
            <span class="block text-xs text-ink-gray-7">Valor en libros</span>
            <span class="font-semibold tabular-nums text-ink-gray-9">
              {{ money(disposalResult.net_book_value, activeCurrency) }}
            </span>
          </div>
          <div>
            <span class="block text-xs text-ink-gray-7">
              {{ disposalResultLabel(disposalResult.result_type) }}
            </span>
            <span
              class="font-semibold tabular-nums"
              :class="gainLossClass(disposalResult.gain_loss)"
              data-testid="disposal-gain-loss"
            >
              {{ signedMoney(disposalResult.gain_loss, activeCurrency) }}
            </span>
          </div>
        </div>

        <ul
          v-if="disposalResult.lines?.length"
          class="divide-y divide-outline-gray-1 rounded-6 border border-outline-gray-2 text-sm"
        >
          <li
            v-for="(line, idx) in disposalResult.lines"
            :key="idx"
            class="flex items-center justify-between gap-2 px-3 py-2"
          >
            <div class="min-w-0">
              <p class="truncate font-medium text-ink-gray-9">
                {{ line.label }}
              </p>
              <p class="truncate text-xs text-ink-gray-7">
                {{ line.account || 'Cuenta pendiente de configurar' }}
              </p>
            </div>
            <span class="tabular-nums text-ink-gray-9">
              {{
                line.debit_in_account_currency > 0
                  ? 'Cargo ' +
                    money(line.debit_in_account_currency, activeCurrency)
                  : 'Abono ' +
                    money(line.credit_in_account_currency, activeCurrency)
              }}
            </span>
          </li>
        </ul>

        <p
          v-if="disposalResult.journal_entry"
          role="status"
          class="rounded-6 bg-surface-green-1 px-3 py-2 text-sm text-ink-green-8"
          data-testid="disposal-je-created"
        >
          Póliza borrador creada: {{ disposalResult.journal_entry }} (pendiente
          de revisión).
        </p>
      </div>

      <template #actions>
        <Button
          v-if="canWrite"
          variant="solid"
          label="Crear póliza borrador"
          class="min-h-11 w-full"
          :disabled="!disposalForm.asset_name || disposalLoading"
          :loading="disposalCreating"
          data-testid="btn-create-disposal-draft"
          @click="calculateDisposal(true)"
        />
      </template>
    </BottomSheet>
  </section>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { call } from 'frappe-ui'
import { BottomSheet, Button, EmptyState, StatusChip } from '@/components/ui'
import { errorText, money, signedMoney } from '@/components/bancos/bancos'
import { formatDate } from '@/utils/display'
import { tenantCurrency } from '@/utils/tenantFormat'

const CICLO_API = 'doco.workspaces.activos_ciclo'

const props = defineProps({
  company: { type: String, default: '' },
  currency: { type: String, default: '' },
  assets: { type: Array, default: () => [] },
  asOfDate: { type: String, default: '' },
  canWrite: { type: Boolean, default: false },
})

const emit = defineEmits(['draft-created'])

const activeCurrency = computed(() => props.currency || tenantCurrency())

const panelNotice = ref('')
const panelError = ref('')
const batchLoading = ref(false)

const transfers = ref([])
const transfersLoading = ref(false)
const transfersLoaded = ref(false)
const transfersError = ref('')
const transferPurpose = ref('')

const scheduleSheetOpen = ref(false)
const scheduleLoading = ref(false)
const scheduleError = ref('')
const scheduleResult = ref(null)
const scheduleForm = reactive({
  asset_name: '',
  purchase_amount: '',
  salvage_value: '0',
  total_periods: 36,
  method: 'straight_line',
  start_date: '',
})

const disposalSheetOpen = ref(false)
const disposalLoading = ref(false)
const disposalCreating = ref(false)
const disposalError = ref('')
const disposalResult = ref(null)
const disposalForm = reactive({
  asset_name: '',
  sale_amount: '0',
  disposal_date: '',
})

const transferFilterChips = computed(() => {
  const seen = new Map()
  for (const row of transfers.value) {
    if (row.purpose && !seen.has(row.purpose)) {
      seen.set(row.purpose, row.purpose_label || row.purpose)
    }
  }
  return [
    { value: '', label: 'Todos' },
    ...[...seen.entries()].map(([value, label]) => ({ value, label })),
  ]
})

const filteredTransfers = computed(() => {
  if (!transferPurpose.value) return transfers.value
  return transfers.value.filter((row) => row.purpose === transferPurpose.value)
})

function callCiclo(method, args = {}) {
  const params = {}
  for (const [key, value] of Object.entries(args)) {
    if (value === undefined || value === null || value === '') continue
    params[key] = value
  }
  return call(`${CICLO_API}.${method}`, params)
}

async function loadTransfers() {
  if (!props.company) return
  transfersLoading.value = true
  transfersError.value = ''
  try {
    const res = await callCiclo('historial_traslados_activos', {
      company: props.company,
      limit: 50,
    })
    transfers.value = res?.transfers || []
    transfersLoaded.value = true
  } catch (err) {
    transfersError.value = errorText(err)
  } finally {
    transfersLoading.value = false
  }
}

async function runMonthlyDraft() {
  batchLoading.value = true
  panelError.value = ''
  panelNotice.value = ''
  try {
    const res = await callCiclo('generar_borrador_depreciacion_mes', {
      company: props.company,
      posting_date: props.asOfDate,
    })
    if (res?.journal_entry) {
      panelNotice.value = res.replayed
        ? `Ya existe el borrador de depreciación ${res.journal_entry} para ${res.period_key} (${money(res.total_amount, res.currency || activeCurrency.value)}).`
        : `Borrador mensual ${res.journal_entry} creado por ${money(res.total_amount, res.currency || activeCurrency.value)} (${res.asset_count} activos). Revísalo antes de aplicar.`
      emit('draft-created', res)
    } else {
      panelNotice.value = `No hay depreciaciones pendientes para ${res?.period_key || 'este mes'}.`
    }
  } catch (err) {
    panelError.value = errorText(err)
  } finally {
    batchLoading.value = false
  }
}

function openScheduleSheet(asset = null) {
  scheduleError.value = ''
  scheduleResult.value = null
  const picked = asset || props.assets[0] || null
  scheduleForm.asset_name = picked?.name || ''
  scheduleForm.purchase_amount = picked?.gross_purchase_amount
    ? String(picked.gross_purchase_amount)
    : ''
  scheduleForm.salvage_value = '0'
  scheduleForm.total_periods = 36
  scheduleForm.method = 'straight_line'
  scheduleForm.start_date =
    picked?.available_for_use_date ||
    picked?.purchase_date ||
    props.asOfDate ||
    ''
  scheduleSheetOpen.value = true
}

function onPickScheduleAsset() {
  const picked = props.assets.find((a) => a.name === scheduleForm.asset_name)
  if (!picked) return
  scheduleForm.purchase_amount = String(picked.gross_purchase_amount || '')
  scheduleForm.start_date =
    picked.available_for_use_date ||
    picked.purchase_date ||
    props.asOfDate ||
    ''
}

async function previewSchedule() {
  scheduleError.value = ''
  scheduleLoading.value = true
  try {
    scheduleResult.value = await callCiclo(
      'previsualizar_depreciacion_activo',
      {
        asset_name: scheduleForm.asset_name,
        purchase_amount: Number(scheduleForm.purchase_amount || 0),
        salvage_value: Number(scheduleForm.salvage_value || 0),
        total_periods: Number(scheduleForm.total_periods || 36),
        method: scheduleForm.method,
        start_date: scheduleForm.start_date,
      },
    )
  } catch (err) {
    scheduleError.value = errorText(err)
  } finally {
    scheduleLoading.value = false
  }
}

function openDisposalSheet(asset = null) {
  disposalError.value = ''
  disposalResult.value = null
  const picked = asset || props.assets[0] || null
  disposalForm.asset_name = picked?.name || ''
  disposalForm.sale_amount = '0'
  disposalForm.disposal_date = props.asOfDate || ''
  disposalSheetOpen.value = true
}

async function calculateDisposal(createDraft = false) {
  disposalError.value = ''
  if (!disposalForm.asset_name) {
    disposalError.value = 'Selecciona el activo que vas a dar de baja o vender.'
    return
  }
  if (createDraft) disposalCreating.value = true
  else disposalLoading.value = true
  try {
    const res = await callCiclo('calcular_baja_activo', {
      asset_name: disposalForm.asset_name,
      sale_amount: Number(disposalForm.sale_amount || 0),
      disposal_date: disposalForm.disposal_date,
      create_draft: createDraft ? 1 : 0,
    })
    disposalResult.value = res
    if (createDraft && res?.journal_entry) {
      panelNotice.value = `Póliza borrador de baja ${res.journal_entry} lista para revisión.`
      emit('draft-created', res)
    }
  } catch (err) {
    disposalError.value = errorText(err)
  } finally {
    disposalLoading.value = false
    disposalCreating.value = false
  }
}

function disposalResultLabel(type) {
  if (type === 'gain') return 'Utilidad en venta'
  if (type === 'loss') return 'Pérdida en baja'
  return 'Sin diferencia'
}

function gainLossClass(amount) {
  const n = Number(amount) || 0
  if (n > 0) return 'text-ink-green-8'
  if (n < 0) return 'text-ink-red-7'
  return 'text-ink-gray-8'
}

function transferRouteText(row) {
  const parts = []
  if (row.source_location || row.target_location) {
    parts.push(
      `Ubicación: ${row.source_location || 'Sin origen'} → ${row.target_location || 'Sin destino'}`,
    )
  }
  if (row.from_employee || row.to_employee) {
    parts.push(
      `Responsable: ${row.from_employee || 'Sin asignar'} → ${row.to_employee || 'Sin asignar'}`,
    )
  }
  return parts.join(' · ') || 'Movimiento registrado'
}

function shortDate(value) {
  if (!value) return '—'
  return formatDate(value) || value
}

watch(
  () => props.company,
  (next) => {
    transfersLoaded.value = false
    transfers.value = []
    transfersError.value = ''
    if (!next) return
  },
)
</script>
