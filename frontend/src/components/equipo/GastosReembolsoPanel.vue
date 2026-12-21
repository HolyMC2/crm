<template>
  <div class="space-y-5" data-testid="gastos-reembolso-panel">
    <div
      v-if="notice"
      role="status"
      data-testid="gastos-notice"
      class="rounded-6 bg-surface-green-1 px-3.5 py-2.5 text-sm text-ink-green-8"
    >
      {{ notice }}
    </div>
    <div
      v-if="errorMsg"
      role="alert"
      data-testid="gastos-error"
      class="rounded-6 bg-surface-red-1 px-3.5 py-2.5 text-sm text-ink-red-7"
    >
      {{ errorMsg }}
    </div>

    <EmptyState
      v-if="loading && !board"
      role="status"
      state="loading"
      title="Cargando gastos por reembolsar…"
    />

    <template v-else-if="board">
      <KpiGrid
        aria-label="Resumen de gastos de equipo"
        data-testid="gastos-kpis"
      >
        <KpiTile
          label="Solicitudes"
          :value="board.kpis.total"
          :hint="`${board.kpis.con_comprobante} con comprobante`"
          tone="neutral"
        />
        <KpiTile
          label="Borradores"
          :value="board.kpis.borradores"
          hint="Listos para revisión contable"
          :tone="board.kpis.borradores > 0 ? 'warning' : 'neutral'"
        />
        <KpiTile
          label="Por reembolsar"
          :value="formatCurrency(board.kpis.monto_pendiente)"
          :hint="`${board.kpis.pendientes} pendientes`"
          :tone="board.kpis.monto_pendiente > 0 ? 'warning' : 'neutral'"
        />
        <KpiTile
          label="Aprobados"
          :value="board.kpis.aprobados"
          :hint="`Total acumulado ${formatCurrency(board.kpis.monto_total)}`"
          :tone="board.kpis.aprobados > 0 ? 'success' : 'neutral'"
        />
      </KpiGrid>

      <!-- Quick receipt capture -> instant accounting draft -->
      <section
        v-if="board.can_create"
        class="space-y-3 rounded-7 border border-outline-gray-2 bg-surface-base p-4"
        aria-label="Capturar gasto de equipo"
        data-testid="gasto-capture-card"
      >
        <div class="space-y-1">
          <h2 class="text-base font-semibold text-ink-gray-9">
            Capturar comprobante de gasto
          </h2>
          <p class="text-sm text-ink-gray-7">
            Crea un borrador contable inmediato visible para Contabilidad sin
            aplicar el pago ni aprobarlo automáticamente.
          </p>
        </div>

        <form
          class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3"
          data-testid="gasto-form"
          @submit.prevent="submitExpense"
        >
          <label class="space-y-1">
            <span class="block text-xs font-medium text-ink-gray-7">
              Persona
            </span>
            <select
              v-model="form.employee"
              required
              aria-label="Persona que realizó el gasto"
              data-testid="gasto-employee"
              class="min-h-10 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-sm text-ink-gray-9"
            >
              <option value="" disabled>Selecciona…</option>
              <option
                v-for="emp in board.employees"
                :key="emp.name"
                :value="emp.name"
              >
                {{ emp.employee_name }}
              </option>
            </select>
          </label>

          <label class="space-y-1">
            <span class="block text-xs font-medium text-ink-gray-7">
              Fecha del comprobante
            </span>
            <input
              v-model="form.expense_date"
              type="date"
              required
              aria-label="Fecha del gasto"
              data-testid="gasto-date"
              class="min-h-10 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-sm text-ink-gray-9"
            />
          </label>

          <label class="space-y-1">
            <span class="block text-xs font-medium text-ink-gray-7">
              Categoría
            </span>
            <select
              v-model="form.category"
              required
              aria-label="Categoría del gasto"
              data-testid="gasto-category"
              class="min-h-10 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-sm text-ink-gray-9"
            >
              <option value="" disabled>Selecciona…</option>
              <option v-for="cat in board.categories" :key="cat" :value="cat">
                {{ cat }}
              </option>
            </select>
          </label>

          <label class="space-y-1">
            <span class="block text-xs font-medium text-ink-gray-7">
              Monto
            </span>
            <input
              v-model.number="form.amount"
              type="number"
              min="0.01"
              step="0.01"
              required
              inputmode="decimal"
              placeholder="0.00"
              aria-label="Monto del gasto"
              data-testid="gasto-amount"
              class="min-h-10 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-right text-sm tabular-nums text-ink-gray-9"
            />
          </label>

          <label class="space-y-1">
            <span class="block text-xs font-medium text-ink-gray-7">
              Folio o referencia de comprobante
            </span>
            <input
              v-model="form.receipt_ref"
              type="text"
              maxlength="120"
              placeholder="Ej. TICKET-402 o FAC-889"
              aria-label="Referencia de comprobante"
              data-testid="gasto-receipt-ref"
              class="min-h-10 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-sm text-ink-gray-9"
            />
          </label>

          <label class="space-y-1">
            <span class="block text-xs font-medium text-ink-gray-7">
              Concepto o nota
            </span>
            <input
              v-model="form.description"
              type="text"
              maxlength="240"
              placeholder="Ej. Transporte a visita de cliente"
              aria-label="Descripción del gasto"
              data-testid="gasto-description"
              class="min-h-10 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-sm text-ink-gray-9"
            />
          </label>

          <div class="flex items-end sm:col-span-2 lg:col-span-3">
            <button
              type="submit"
              class="press min-h-11 rounded-6 bg-ink-gray-9 px-4 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50"
              :disabled="submitting"
              data-testid="gasto-submit"
            >
              {{
                submitting
                  ? 'Creando borrador…'
                  : 'Crear borrador para Contabilidad'
              }}
            </button>
          </div>
        </form>
      </section>

      <!-- Pending reimbursements list -->
      <section
        class="space-y-3 rounded-7 border border-outline-gray-2 bg-surface-base p-4"
        aria-label="Lista de reembolsos de equipo"
        data-testid="gastos-list-section"
      >
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 class="text-base font-semibold text-ink-gray-9">
            Reembolsos y borradores contables
          </h2>
          <div
            class="flex flex-wrap gap-1.5"
            role="group"
            aria-label="Filtrar estado de reembolsos"
            data-testid="gastos-filters"
          >
            <button
              v-for="chip in ESTADO_FILTERS"
              :key="chip.value"
              type="button"
              class="press min-h-10 rounded-full px-3 text-xs font-medium"
              :class="
                estadoFilter === chip.value
                  ? 'bg-ink-gray-9 text-white'
                  : 'bg-surface-gray-2 text-ink-gray-7'
              "
              :aria-pressed="String(estadoFilter === chip.value)"
              :data-gasto-filter="chip.value"
              @click="setEstado(chip.value)"
            >
              {{ chip.label }}
            </button>
          </div>
        </div>

        <input
          v-model="search"
          type="search"
          placeholder="Buscar por persona, categoría o comprobante…"
          aria-label="Buscar reembolsos"
          data-testid="gastos-search"
          class="min-h-10 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-sm text-ink-gray-9 placeholder:text-ink-gray-5"
        />

        <EmptyState
          v-if="!filteredItems.length"
          title="Sin gastos en esta vista"
          :message="
            board.items.length
              ? 'Prueba con otro filtro o limpia la búsqueda.'
              : 'Cuando captures un comprobante aparecerá aquí como borrador listo para Contabilidad.'
          "
        />

        <ul
          v-else
          class="divide-y divide-outline-gray-1 rounded-6 border border-outline-gray-2"
          data-testid="gastos-list"
        >
          <li
            v-for="item in filteredItems"
            :key="item.name"
            class="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
            :data-gasto-name="item.name"
          >
            <div class="min-w-0 flex-1 space-y-1">
              <div class="flex flex-wrap items-center gap-2">
                <span class="truncate text-base font-medium text-ink-gray-9">
                  {{ item.employee_name || item.employee }}
                </span>
                <StatusChip
                  :label="estadoLabel(item.estado)"
                  :tone="estadoTone(item.estado)"
                />
                <span
                  class="inline-flex h-6 items-center rounded-full px-2 text-xs font-medium"
                  :class="
                    item.has_receipt
                      ? 'bg-surface-green-1 text-ink-green-8'
                      : 'bg-surface-amber-1 text-ink-amber-8'
                  "
                >
                  {{ item.has_receipt ? 'Con comprobante' : 'Sin comprobante' }}
                </span>
              </div>
              <p class="text-sm text-ink-gray-7">
                {{ item.category }} · {{ item.expense_date }}
                <span v-if="item.receipt_ref">
                  · Ref. {{ item.receipt_ref }}</span
                >
                <span v-if="item.description"> · {{ item.description }}</span>
              </p>
              <p class="text-xs text-ink-gray-7">
                Documento: {{ item.name }} ({{
                  item.doctype === 'Expense Claim'
                    ? 'Comprobación de gastos'
                    : 'Póliza borrador'
                }})
              </p>
            </div>

            <div class="flex-none text-left sm:text-right">
              <div class="text-base font-semibold tabular-nums text-ink-gray-9">
                {{ formatCurrency(item.amount) }}
              </div>
              <div class="text-xs text-ink-gray-7">
                {{
                  item.docstatus === 0 ? 'Borrador en Contabilidad' : 'Aplicado'
                }}
              </div>
            </div>
          </li>
        </ul>
      </section>
    </template>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { EmptyState, KpiGrid, KpiTile, StatusChip } from '@/components/ui'
import { comprasApi } from '@/composables/useCompras'
import { errorText } from '@/utils/errorText'
import { formatCurrency } from '@/utils/tenantFormat'

const API = 'doco.workspaces.equipo_turnos_gastos.'

const ESTADO_FILTERS = Object.freeze([
  { value: 'todos', label: 'Todos' },
  { value: 'borrador', label: 'Borrador' },
  { value: 'pendiente', label: 'Pendiente' },
  { value: 'aprobado', label: 'Aprobado' },
  { value: 'rechazado', label: 'Rechazado' },
])

const ESTADO_META = Object.freeze({
  borrador: { label: 'Borrador', tone: 'warning' },
  pendiente: { label: 'Pendiente', tone: 'info' },
  aprobado: { label: 'Aprobado', tone: 'success' },
  rechazado: { label: 'Rechazado', tone: 'danger' },
})

const props = defineProps({
  company: { type: String, default: '' },
})

function localIsoDate(d = new Date()) {
  const year = d.getFullYear()
  const month = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

const board = ref(null)
const loading = ref(false)
const submitting = ref(false)
const errorMsg = ref('')
const notice = ref('')
const estadoFilter = ref('todos')
const search = ref('')

const form = reactive({
  employee: '',
  expense_date: localIsoDate(),
  category: '',
  amount: '',
  receipt_ref: '',
  description: '',
})

const filteredItems = computed(() => {
  const list = board.value?.items || []
  const query = search.value.trim().toLowerCase()
  if (!query) return list
  return list.filter((item) =>
    [
      item.employee_name,
      item.employee,
      item.category,
      item.receipt_ref,
      item.description,
      item.name,
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
      .includes(query),
  )
})

function estadoLabel(code) {
  return ESTADO_META[code]?.label || code || 'Borrador'
}

function estadoTone(code) {
  return ESTADO_META[code]?.tone || 'neutral'
}

function setEstado(value) {
  estadoFilter.value = value
  load()
}

async function load() {
  loading.value = true
  errorMsg.value = ''
  try {
    const args = { estado: estadoFilter.value, limit: 50 }
    if (props.company) args.company = props.company
    board.value = await comprasApi(`${API}listar_gastos_reembolso`, args)
    if (!form.employee && board.value?.employees?.length) {
      form.employee = board.value.employees[0].name
    }
    if (!form.category && board.value?.categories?.length) {
      form.category = board.value.categories[0]
    }
  } catch (error) {
    errorMsg.value = errorText(
      error,
      'No se pudieron cargar los gastos de equipo.',
    )
  } finally {
    loading.value = false
  }
}

async function submitExpense() {
  submitting.value = true
  errorMsg.value = ''
  notice.value = ''
  try {
    const res = await comprasApi(`${API}crear_borrador_gasto_empleado`, {
      employee: form.employee,
      expense_date: form.expense_date,
      category: form.category,
      amount: Number(form.amount),
      receipt_ref: form.receipt_ref,
      description: form.description,
      company: props.company || board.value?.company || '',
    })
    notice.value =
      res?.message || 'Borrador contable creado para revisión de Contabilidad.'
    form.amount = ''
    form.receipt_ref = ''
    form.description = ''
    await load()
  } catch (error) {
    errorMsg.value = errorText(error, 'No se pudo crear el borrador del gasto.')
  } finally {
    submitting.value = false
  }
}

watch(
  () => props.company,
  () => {
    load()
  },
)

onMounted(() => {
  load()
})
</script>
