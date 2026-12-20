<template>
  <div
    class="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto bg-surface-base"
    data-proyectos-rentabilidad
  >
    <AppBar
      title="Proyectos y rentabilidad"
      context="Proyectos"
      :back="{ name: 'Proyectos' }"
      back-label="Volver a Proyectos"
      :loading="loading"
    >
      <template #actions>
        <Button
          v-if="data?.can_log_hours && defaultLogProject"
          variant="solid"
          size="sm"
          icon-left="lucide-clock"
          label="Registrar horas"
          data-header-log-hours
          @click="openHoursSheet(defaultLogProject)"
        />
      </template>
    </AppBar>

    <div
      class="mx-auto w-full max-w-4xl flex-none space-y-4 px-4 pb-24 pt-3 sm:px-6 lg:pb-10"
    >
      <p
        v-if="banner"
        role="status"
        class="rounded-6 bg-surface-green-2 px-4 py-3 text-sm font-medium text-ink-green-8"
        data-rentabilidad-banner
      >
        {{ banner }}
      </p>

      <div
        v-if="errorMessage"
        role="alert"
        class="flex flex-wrap items-center justify-between gap-2 rounded-6 bg-surface-red-1 p-4 text-sm text-ink-red-7"
        data-rentabilidad-error
      >
        <span>{{ errorMessage }}</span>
        <Button
          size="sm"
          label="Reintentar"
          data-rentabilidad-retry
          @click="load()"
        />
      </div>

      <div
        v-if="!data && loading"
        role="status"
        aria-label="Cargando proyectos y rentabilidad"
        class="space-y-3"
      >
        <div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div
            v-for="n in 4"
            :key="n"
            class="h-24 animate-pulse rounded-7 bg-surface-gray-2"
          />
        </div>
        <div
          v-for="n in 3"
          :key="`card-${n}`"
          class="h-40 animate-pulse rounded-7 bg-surface-gray-2"
        />
      </div>

      <template v-else-if="data">
        <KpiGrid data-rentabilidad-kpis>
          <KpiTile
            label="Proyectos activos"
            :value="formatCount(kpis.active_projects)"
            :hint="`${formatCount(kpis.total_projects)} en total`"
            data-kpi-activos
          />
          <KpiTile
            label="Horas sin facturar"
            :value="formatHours(kpis.unbilled_hours)"
            :tone="kpis.unbilled_hours > 0 ? 'warning' : 'neutral'"
            data-kpi-horas
          />
          <KpiTile
            label="Por cobrar en horas"
            :value="formatCurrencyCompact(kpis.unbilled_amount, currency)"
            :tone="kpis.unbilled_amount > 0 ? 'warning' : 'neutral'"
            data-kpi-por-cobrar
          />
          <KpiTile
            label="Margen promedio"
            :value="formatPercent(kpis.average_margin_pct)"
            :tone="marginKpiTone"
            data-kpi-margen
          />
        </KpiGrid>

        <div class="space-y-2">
          <FilterChips
            :model-value="statusFilter"
            :chips="filterChips"
            :deselectable="false"
            label="Filtrar proyectos"
            data-rentabilidad-filters
            @update:model-value="onFilterChange"
          />
          <Field
            v-model="searchQuery"
            type="search"
            label="Buscar proyecto"
            placeholder="Nombre, cliente o folio…"
            data-rentabilidad-search
          />
        </div>

        <EmptyState
          v-if="!visibleProjects.length"
          state="empty"
          :title="emptyTitle"
          :message="emptyMessage"
          data-rentabilidad-empty
        />

        <ul
          v-else
          class="space-y-3"
          aria-label="Rentabilidad por proyecto"
          data-rentabilidad-list
        >
          <li
            v-for="project in visibleProjects"
            :key="project.name"
            class="space-y-3 rounded-7 border border-outline-gray-2 bg-surface-base p-4"
            :data-project-card="project.name"
          >
            <div class="flex flex-wrap items-start justify-between gap-2">
              <div class="min-w-0 flex-1 space-y-0.5">
                <h2 class="truncate text-base font-semibold text-ink-gray-9">
                  {{ project.project_name }}
                </h2>
                <p class="truncate text-sm text-ink-gray-7">
                  <span>{{ project.customer || 'Sin cliente asignado' }}</span>
                  <span aria-hidden="true"> · </span>
                  <span>{{ project.name }}</span>
                </p>
              </div>
              <div class="flex flex-wrap items-center gap-1.5">
                <StatusChip
                  :label="project.health_label || healthLabel(project.health)"
                  :tone="healthTone(project.health)"
                  :data-health-badge="project.name"
                />
                <span
                  class="inline-flex h-6 items-center rounded-full px-2.5 text-xs font-medium tabular-nums"
                  :class="marginBadgeClass(project)"
                  :data-margin-badge="project.name"
                >
                  Margen {{ formatPercent(project.gross_margin_pct) }}
                </span>
              </div>
            </div>

            <div class="grid grid-cols-3 gap-2 rounded-6 bg-surface-gray-1 p-3">
              <div class="min-w-0">
                <p class="text-xs text-ink-gray-7">Facturado</p>
                <p
                  class="truncate text-sm font-semibold tabular-nums text-ink-gray-9"
                >
                  {{ formatCurrency(project.billed_revenue, currency) }}
                </p>
              </div>
              <div class="min-w-0">
                <p class="text-xs text-ink-gray-7">Costo real</p>
                <p
                  class="truncate text-sm font-semibold tabular-nums text-ink-gray-9"
                >
                  {{ formatCurrency(project.actual_cost, currency) }}
                </p>
              </div>
              <div class="min-w-0">
                <p class="text-xs text-ink-gray-7">Margen bruto</p>
                <p
                  class="truncate text-sm font-semibold tabular-nums"
                  :class="
                    project.gross_margin < 0
                      ? 'text-ink-red-7'
                      : 'text-ink-green-8'
                  "
                >
                  {{ formatCurrency(project.gross_margin, currency) }}
                </p>
              </div>
            </div>

            <div class="space-y-1.5" :data-budget-bar="project.name">
              <div
                class="flex flex-wrap items-center justify-between gap-2 text-sm text-ink-gray-7"
              >
                <span>
                  Presupuesto:
                  <strong class="font-medium tabular-nums text-ink-gray-9">
                    {{
                      project.budget > 0
                        ? formatCurrency(project.budget, currency)
                        : 'Sin definir'
                    }}
                  </strong>
                </span>
                <span
                  v-if="project.budget > 0"
                  class="tabular-nums font-medium"
                  :class="utilizationTextClass(project)"
                >
                  {{ formatPercent(project.budget_utilization_pct) }} usado
                </span>
              </div>
              <div
                v-if="project.budget > 0"
                class="h-2 w-full overflow-hidden rounded-full bg-surface-gray-2"
                role="progressbar"
                :aria-valuenow="Math.round(project.budget_utilization_pct)"
                aria-valuemin="0"
                aria-valuemax="100"
                :aria-label="`Uso de presupuesto de ${project.project_name}`"
              >
                <div
                  class="h-full rounded-full transition-all"
                  :class="barFillClass(project)"
                  :style="{ width: `${barWidth(project)}%` }"
                />
              </div>
            </div>

            <div
              class="flex flex-wrap items-center justify-between gap-2 border-t border-outline-gray-1 pt-3"
            >
              <span
                v-if="project.unbilled_hours > 0"
                class="inline-flex items-center gap-1.5 rounded-full bg-surface-amber-2 px-3 py-1 text-xs font-medium text-ink-amber-8 tabular-nums"
                :data-unbilled-pill="project.name"
              >
                <span class="lucide-clock size-3.5" aria-hidden="true" />
                {{ formatHours(project.unbilled_hours) }} sin facturar ·
                {{ formatCurrency(project.unbilled_amount, currency) }}
              </span>
              <span
                v-else
                class="text-sm text-ink-gray-7"
                :data-unbilled-empty="project.name"
              >
                Sin horas pendientes por facturar
              </span>

              <div class="flex flex-wrap items-center gap-2">
                <Button
                  v-if="data.can_log_hours && project.status !== 'Cancelled'"
                  size="sm"
                  icon-left="lucide-clock"
                  label="Registrar horas"
                  :data-log-hours-btn="project.name"
                  @click="openHoursSheet(project)"
                />
                <Button
                  v-if="
                    data.can_create_invoice &&
                    project.unbilled_hours > 0 &&
                    project.customer
                  "
                  variant="solid"
                  size="sm"
                  icon-left="lucide-file-text"
                  label="Crear borrador de factura"
                  :loading="invoicingProject === project.name"
                  :disabled="Boolean(invoicingProject)"
                  :data-invoice-draft-btn="project.name"
                  @click="createDraftInvoice(project)"
                />
              </div>
            </div>

            <p
              v-if="project.unbilled_hours > 0 && !project.customer"
              class="text-sm text-ink-gray-7"
            >
              Asigna un cliente al proyecto para crear el borrador de factura.
            </p>
          </li>
        </ul>
      </template>
    </div>

    <BottomSheet
      :open="sheetOpen"
      title="Registrar horas"
      :subtitle="activeProject?.project_name || ''"
      @update:open="sheetOpen = $event"
    >
      <form class="space-y-3" data-hours-form @submit.prevent="submitHours">
        <p
          v-if="sheetError"
          role="alert"
          class="rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7"
          data-hours-error
        >
          {{ sheetError }}
        </p>

        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field
            v-model="hoursForm.hours"
            type="number"
            label="Horas trabajadas"
            placeholder="2.5"
            step="0.25"
            min="0.25"
            required
            data-hours-input
          />
          <Field
            v-model="hoursForm.date"
            type="date"
            label="Fecha"
            required
            data-hours-date
          />
        </div>

        <Field
          v-model="hoursForm.activity_type"
          type="select"
          label="Actividad"
          :options="activityOptions"
          data-hours-activity
        />

        <div
          class="flex items-center justify-between rounded-6 bg-surface-gray-1 px-4 py-3"
        >
          <div>
            <p class="text-sm font-medium text-ink-gray-9">
              Horas facturables al cliente
            </p>
            <p class="text-sm text-ink-gray-7">
              Se suman al monto por cobrar del proyecto.
            </p>
          </div>
          <Switch
            v-model="hoursForm.billable"
            aria-label="Horas facturables al cliente"
            data-hours-billable
          />
        </div>

        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field
            v-if="hoursForm.billable"
            v-model="hoursForm.billing_rate"
            type="money"
            label="Tarifa por hora"
            :currency="currency"
            placeholder="0.00"
            data-hours-billing-rate
          />
          <Field
            v-model="hoursForm.costing_rate"
            type="money"
            label="Costo interno por hora"
            :currency="currency"
            placeholder="0.00"
            data-hours-costing-rate
          />
        </div>

        <Field
          v-model="hoursForm.description"
          type="textarea"
          label="Descripción del trabajo"
          placeholder="Qué avance se realizó…"
          :rows="2"
          data-hours-description
        />

        <p
          v-if="estimatedPreview"
          class="rounded-6 bg-surface-gray-1 px-3 py-2 text-sm text-ink-gray-7 tabular-nums"
          data-hours-preview
        >
          {{ estimatedPreview }}
        </p>
      </form>

      <template #actions>
        <div class="flex w-full items-center justify-end gap-2">
          <Button
            label="Cancelar"
            :disabled="savingHours"
            data-hours-cancel
            @click="sheetOpen = false"
          />
          <Button
            variant="solid"
            label="Guardar horas"
            :loading="savingHours"
            :disabled="savingHours"
            data-hours-submit
            @click="submitHours"
          />
        </div>
      </template>
    </BottomSheet>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { useRoute } from 'vue-router'
import { call } from 'frappe-ui'
import {
  AppBar,
  BottomSheet,
  Button,
  EmptyState,
  Field,
  FilterChips,
  KpiGrid,
  KpiTile,
  StatusChip,
  Switch,
} from '@/components/ui'
import { errorText } from '@/utils/errorText'
import {
  formatCurrency,
  formatCurrencyCompact,
  formatNumber,
} from '@/utils/tenantFormat'

const API_BASE = 'doco.workspaces.proyectos_rentabilidad'

const route = useRoute()

const data = ref(null)
const loading = ref(false)
const errorMessage = ref('')
const banner = ref('')
const statusFilter = ref('')
const searchQuery = ref('')
const invoicingProject = ref('')

const sheetOpen = ref(false)
const activeProject = ref(null)
const savingHours = ref(false)
const sheetError = ref('')
const hoursRequestId = ref('')
const hoursForm = reactive({
  hours: '',
  activity_type: 'Servicio',
  date: '',
  billable: true,
  billing_rate: '',
  costing_rate: '',
  description: '',
})

const kpis = computed(
  () =>
    data.value?.kpis || {
      active_projects: 0,
      total_projects: 0,
      healthy_projects: 0,
      at_risk_projects: 0,
      over_budget_projects: 0,
      unbilled_hours: 0,
      unbilled_amount: 0,
      billed_revenue: 0,
      actual_cost: 0,
      gross_margin: 0,
      average_margin_pct: 0,
    },
)

const currency = computed(() => data.value?.currency || '')

const filterChips = computed(() => [
  { value: '', label: 'Todos', count: kpis.value.total_projects },
  { value: 'activos', label: 'Activos', count: kpis.value.active_projects },
  {
    value: 'en_riesgo',
    label: 'En riesgo',
    count: kpis.value.at_risk_projects,
  },
  {
    value: 'excedido',
    label: 'Excedidos',
    count: kpis.value.over_budget_projects,
  },
])

const visibleProjects = computed(() => {
  const list = data.value?.projects || []
  const query = searchQuery.value.trim().toLowerCase()
  if (!query) return list
  return list.filter((p) => {
    const hay = [p.project_name, p.customer, p.name]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
    return hay.includes(query)
  })
})

const defaultLogProject = computed(() => {
  const list = visibleProjects.value.length
    ? visibleProjects.value
    : data.value?.projects || []
  return list.find((p) => p.status !== 'Cancelled') || null
})

const activityOptions = computed(() => {
  const list = data.value?.activity_types?.length
    ? data.value.activity_types
    : ['Servicio']
  return list.map((name) => ({ value: name, label: name }))
})

const marginKpiTone = computed(() => {
  if (!kpis.value.billed_revenue) return 'neutral'
  if (kpis.value.average_margin_pct < 0) return 'danger'
  if (kpis.value.average_margin_pct < 15) return 'warning'
  return 'success'
})

const emptyTitle = computed(() => {
  if (searchQuery.value.trim())
    return 'Ningún proyecto coincide con la búsqueda'
  if (statusFilter.value === 'excedido') return 'Sin proyectos excedidos'
  if (statusFilter.value === 'en_riesgo') return 'Sin proyectos en riesgo'
  if (statusFilter.value === 'activos') return 'Sin proyectos activos'
  return 'Aún no hay proyectos registrados'
})

const emptyMessage = computed(() => {
  if (searchQuery.value.trim()) {
    return 'Prueba con otro nombre, cliente o cambia el filtro.'
  }
  if (statusFilter.value) {
    return 'Cambia el filtro para revisar el resto de tus proyectos.'
  }
  return 'Crea un proyecto para seguir horas, costos y rentabilidad en un solo lugar.'
})

const estimatedPreview = computed(() => {
  const hrs = Number(hoursForm.hours)
  if (!Number.isFinite(hrs) || hrs <= 0) return ''
  const parts = []
  if (hoursForm.billable) {
    const rate = Number(hoursForm.billing_rate || 0)
    if (Number.isFinite(rate) && rate > 0) {
      parts.push(`Por cobrar: ${formatCurrency(hrs * rate, currency.value)}`)
    }
  }
  const costRate = Number(hoursForm.costing_rate || 0)
  if (Number.isFinite(costRate) && costRate > 0) {
    parts.push(
      `Costo estimado: ${formatCurrency(hrs * costRate, currency.value)}`,
    )
  }
  return parts.join(' · ')
})

function newRequestId(prefix) {
  const random =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
  return `${prefix}-${random}`.slice(0, 96)
}

function formatCount(value) {
  return formatNumber(Number(value || 0), { maximumFractionDigits: 0 })
}

function formatHours(value) {
  const num = Number(value || 0)
  const formatted = formatNumber(num, {
    minimumFractionDigits: num % 1 === 0 ? 0 : 1,
    maximumFractionDigits: 2,
  })
  return `${formatted} h`
}

function formatPercent(value) {
  const num = Number(value || 0)
  const formatted = formatNumber(num, {
    minimumFractionDigits: num % 1 === 0 ? 0 : 1,
    maximumFractionDigits: 1,
  })
  return `${formatted}%`
}

function healthLabel(health) {
  if (health === 'excedido') return 'Excedido'
  if (health === 'en_riesgo') return 'En riesgo'
  return 'Saludable'
}

function healthTone(health) {
  if (health === 'excedido') return 'danger'
  if (health === 'en_riesgo') return 'warning'
  return 'success'
}

function marginBadgeClass(project) {
  if (project.billed_revenue <= 0) {
    return 'bg-surface-gray-2 text-ink-gray-7'
  }
  if (project.gross_margin_pct < 0) {
    return 'bg-surface-red-2 text-ink-red-7'
  }
  if (project.gross_margin_pct < 15) {
    return 'bg-surface-amber-2 text-ink-amber-8'
  }
  return 'bg-surface-green-2 text-ink-green-8'
}

function utilizationTextClass(project) {
  if (project.budget_utilization_pct > 100) return 'text-ink-red-7'
  if (project.budget_utilization_pct >= 80) return 'text-ink-amber-8'
  return 'text-ink-green-8'
}

function barFillClass(project) {
  if (project.budget_utilization_pct > 100) return 'bg-surface-red-5'
  if (project.budget_utilization_pct >= 80) return 'bg-surface-amber-5'
  return 'bg-surface-green-5'
}

function barWidth(project) {
  const pct = Number(project.budget_utilization_pct || 0)
  if (!Number.isFinite(pct) || pct <= 0) return 0
  return Math.min(100, Math.round(pct))
}

async function load() {
  loading.value = true
  errorMessage.value = ''
  try {
    const params = {}
    if (route.query.company) params.company = String(route.query.company)
    if (statusFilter.value) params.status = statusFilter.value
    data.value = await call(`${API_BASE}.resumen_proyectos`, params)
  } catch (err) {
    errorMessage.value = errorText(
      err,
      'No se pudo cargar la rentabilidad de proyectos.',
    )
  } finally {
    loading.value = false
  }
}

function onFilterChange(value) {
  statusFilter.value = String(value || '')
  load()
}

function openHoursSheet(project) {
  activeProject.value = project
  sheetError.value = ''
  hoursRequestId.value = newRequestId('hrs')
  hoursForm.hours = ''
  hoursForm.activity_type = activityOptions.value[0]?.value || 'Servicio'
  hoursForm.date = data.value?.today || ''
  hoursForm.billable = true
  hoursForm.billing_rate = ''
  hoursForm.costing_rate = ''
  hoursForm.description = ''
  sheetOpen.value = true
}

async function submitHours() {
  if (!activeProject.value || savingHours.value) return
  const hrs = Number(hoursForm.hours)
  if (!Number.isFinite(hrs) || hrs <= 0) {
    sheetError.value = 'Ingresa una cantidad de horas mayor que cero.'
    return
  }
  savingHours.value = true
  sheetError.value = ''
  try {
    const answer = await call(`${API_BASE}.registrar_horas`, {
      project: activeProject.value.name,
      hours: hrs,
      activity_type: hoursForm.activity_type || 'Servicio',
      description: hoursForm.description || '',
      billable: hoursForm.billable ? 1 : 0,
      billing_rate: hoursForm.billable
        ? Number(hoursForm.billing_rate || 0)
        : 0,
      costing_rate: Number(hoursForm.costing_rate || 0),
      date: hoursForm.date || undefined,
      request_id: hoursRequestId.value,
    })
    sheetOpen.value = false
    banner.value = `Se registraron ${formatHours(answer?.hours ?? hrs)} en ${activeProject.value.project_name}.`
    await load()
  } catch (err) {
    sheetError.value = errorText(err, 'No se pudieron guardar las horas.')
  } finally {
    savingHours.value = false
  }
}

async function createDraftInvoice(project) {
  if (invoicingProject.value) return
  invoicingProject.value = project.name
  errorMessage.value = ''
  try {
    const answer = await call(`${API_BASE}.facturar_horas_borrador`, {
      project: project.name,
      company: data.value?.company || undefined,
      request_id: newRequestId('borrador'),
    })
    const folio = answer?.sales_invoice || ''
    banner.value = folio
      ? `Borrador de factura ${folio} creado por ${formatCurrency(answer?.total_amount, currency.value)}. Revísalo antes de emitirlo.`
      : 'Borrador de factura creado. Revísalo antes de emitirlo.'
    await load()
  } catch (err) {
    errorMessage.value = errorText(
      err,
      'No se pudo crear el borrador de factura.',
    )
  } finally {
    invoicingProject.value = ''
  }
}

onMounted(() => {
  load()
})
</script>
