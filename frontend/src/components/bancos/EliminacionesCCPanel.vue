<template>
  <div class="space-y-6" data-testid="eliminaciones-cc-panel">
    <section
      class="space-y-4 rounded-7 border border-outline-gray-2 bg-surface-base p-4"
      aria-label="Eliminaciones entre empresas"
      data-testid="intercompany-panel"
    >
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 class="text-base font-semibold text-ink-gray-9">
            Eliminaciones entre empresas
          </h2>
          <p class="text-sm text-ink-gray-7">
            Empareja facturas internas y saldos recíprocos para crear la póliza
            borrador de eliminación.
          </p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <Button
            variant="subtle"
            :label="icData ? 'Detectar de nuevo' : 'Detectar eliminaciones'"
            :loading="icLoading"
            data-testid="btn-detect-ic"
            @click="loadIntercompany"
          />
          <Button
            v-if="icData?.can_create_draft && eliminablePairs.length"
            variant="solid"
            label="Crear póliza borrador"
            class="min-h-10"
            :loading="creatingDraft"
            data-testid="btn-create-ic-draft"
            @click="createEliminationDraft"
          />
        </div>
      </div>

      <p
        v-if="draftNotice"
        role="status"
        class="rounded-6 bg-surface-green-1 px-4 py-3 text-sm text-ink-green-8"
        data-testid="ic-draft-notice"
      >
        {{ draftNotice }}
      </p>
      <p
        v-if="icError"
        role="alert"
        class="rounded-6 bg-surface-red-1 px-4 py-3 text-sm text-ink-red-7"
        data-testid="ic-error"
      >
        {{ icError }}
      </p>

      <p
        v-if="!icData && !icLoading && !icError"
        class="rounded-6 bg-surface-gray-1 px-3 py-2.5 text-sm text-ink-gray-7"
        data-testid="ic-idle"
      >
        Analiza facturas internas y saldos recíprocos de las empresas
        seleccionadas en este periodo.
      </p>
      <p
        v-else-if="icLoading && !icData"
        role="status"
        class="text-sm text-ink-gray-7"
      >
        Buscando operaciones entre empresas…
      </p>
      <template v-else-if="icData">
        <div class="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div class="rounded-6 bg-surface-gray-1 px-3 py-2.5">
            <span class="block text-xs text-ink-gray-7">Pares detectados</span>
            <span class="text-lg font-semibold tabular-nums text-ink-gray-9">
              {{ icData.summary?.pair_count || 0 }}
            </span>
          </div>
          <div class="rounded-6 bg-surface-gray-1 px-3 py-2.5">
            <span class="block text-xs text-ink-gray-7">Eliminable P&L</span>
            <span class="text-lg font-semibold tabular-nums text-ink-gray-9">
              {{ money(icData.summary?.total_eliminable_pnl, icCurrency) }}
            </span>
          </div>
          <div class="rounded-6 bg-surface-gray-1 px-3 py-2.5">
            <span class="block text-xs text-ink-gray-7"
              >Eliminable CxC/CxP</span
            >
            <span class="text-lg font-semibold tabular-nums text-ink-gray-9">
              {{ money(icData.summary?.total_eliminable_bs, icCurrency) }}
            </span>
          </div>
          <div class="rounded-6 bg-surface-gray-1 px-3 py-2.5">
            <span class="block text-xs text-ink-gray-7">Diferencias</span>
            <span
              class="text-lg font-semibold tabular-nums"
              :class="
                (icData.summary?.unmatched_count || 0) > 0
                  ? 'text-ink-amber-8'
                  : 'text-ink-green-8'
              "
            >
              {{ money(icData.summary?.total_unmatched_diff, icCurrency) }}
            </span>
          </div>
        </div>

        <div
          v-if="icData.pairs?.length"
          class="flex flex-wrap gap-2"
          role="group"
          aria-label="Filtrar pares entre empresas"
          data-testid="ic-filter-chips"
        >
          <button
            v-for="chip in IC_FILTERS"
            :key="chip.value"
            type="button"
            class="press inline-flex min-h-9 items-center rounded-full px-3 text-sm"
            :class="
              icFilter === chip.value
                ? 'bg-[var(--muelle-secondary-container)] font-medium text-[var(--muelle-on-secondary-container)]'
                : 'border border-outline-gray-2 text-ink-gray-7'
            "
            @click="icFilter = chip.value"
          >
            {{ chip.label }}
          </button>
        </div>

        <EmptyState
          v-if="!filteredPairs.length"
          state="empty"
          title="Sin pares intercompañía en este periodo"
          message="Cuando registres ventas o compras con clientes y proveedores internos del grupo, aparecerán aquí listos para eliminar."
          data-testid="ic-empty"
        />

        <ul
          v-else
          class="divide-y divide-outline-gray-1 rounded-6 border border-outline-gray-2"
          data-testid="ic-pairs-list"
        >
          <li
            v-for="pair in filteredPairs"
            :key="pair.pair_id"
            class="flex flex-col gap-2 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between"
            :data-pair="pair.pair_id"
          >
            <div class="min-w-0 space-y-1">
              <div class="flex flex-wrap items-center gap-2">
                <span class="text-sm font-medium text-ink-gray-9">
                  {{ pair.seller_company }} → {{ pair.buyer_company }}
                </span>
                <StatusChip
                  :label="
                    pair.has_unmatched_diff ? 'Con diferencia' : 'Cuadrado'
                  "
                  :tone="pair.has_unmatched_diff ? 'warning' : 'success'"
                />
              </div>
              <p class="text-sm text-ink-gray-7">
                Ventas {{ money(pair.sales_total, icCurrency) }} · Compras
                {{ money(pair.purchase_total, icCurrency) }} · CxC/CxP
                {{ money(pair.ar_total, icCurrency) }} /
                {{ money(pair.ap_total, icCurrency) }}
              </p>
            </div>
            <div class="text-left sm:text-right">
              <p class="text-sm font-semibold tabular-nums text-ink-gray-9">
                Eliminable:
                {{
                  money(
                    (pair.matched_revenue_expense || 0) +
                      (pair.matched_ar_ap || 0),
                    icCurrency,
                  )
                }}
              </p>
              <p
                v-if="pair.has_unmatched_diff"
                class="text-xs font-medium tabular-nums text-ink-amber-8"
              >
                Dif. P&L {{ money(pair.revenue_expense_diff, icCurrency) }} ·
                Dif. CxC/CxP {{ money(pair.ar_ap_diff, icCurrency) }}
              </p>
            </div>
          </li>
        </ul>
      </template>
    </section>

    <section
      class="space-y-4 rounded-7 border border-outline-gray-2 bg-surface-base p-4"
      aria-label="Resultados por centro de costos"
      data-testid="cc-pnl-panel"
    >
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 class="text-base font-semibold text-ink-gray-9">
            Resultados por centro de costos
          </h2>
          <p class="text-sm text-ink-gray-7">
            Compara ingresos, costo de ventas, gastos y margen neto por sucursal
            o departamento.
          </p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <select
            v-if="companyChoices.length > 1"
            v-model="ccCompany"
            aria-label="Empresa para centros de costos"
            class="form-select min-h-10 rounded-6 text-sm"
            data-testid="cc-company-select"
            @change="loadCostCenterPnl"
          >
            <option v-for="c in companyChoices" :key="c.name" :value="c.name">
              {{ c.label }}
            </option>
          </select>
          <Button
            variant="subtle"
            :label="ccData ? 'Actualizar matriz' : 'Cargar matriz por centro'"
            class="min-h-10"
            :loading="ccLoading"
            data-testid="btn-load-cc-pnl"
            @click="loadCostCenterPnl"
          />
          <Button
            v-if="ccData?.cost_centers?.length"
            variant="subtle"
            label="Exportar CSV"
            class="min-h-10"
            data-testid="btn-export-cc-csv"
            @click="exportCostCenterCsv"
          />
        </div>
      </div>

      <p
        v-if="ccError"
        role="alert"
        class="rounded-6 bg-surface-red-1 px-4 py-3 text-sm text-ink-red-7"
        data-testid="cc-error"
      >
        {{ ccError }}
      </p>
      <p
        v-else-if="!ccData && !ccLoading"
        class="rounded-6 bg-surface-gray-1 px-3 py-2.5 text-sm text-ink-gray-7"
        data-testid="cc-idle"
      >
        Genera el desglose de ingresos, costo de ventas y gastos por cada centro
        de costos.
      </p>
      <p
        v-else-if="ccLoading && !ccData"
        role="status"
        class="text-sm text-ink-gray-7"
      >
        Calculando resultados por centro de costos…
      </p>
      <template v-else-if="ccData">
        <div
          v-if="ccData.cost_centers?.length"
          class="flex flex-wrap gap-2"
          role="group"
          aria-label="Filtrar secciones de resultados"
          data-testid="cc-section-chips"
        >
          <button
            v-for="chip in SECTION_FILTERS"
            :key="chip.value"
            type="button"
            class="press inline-flex min-h-9 items-center rounded-full px-3 text-sm"
            :class="
              sectionFilter === chip.value
                ? 'bg-[var(--muelle-secondary-container)] font-medium text-[var(--muelle-on-secondary-container)]'
                : 'border border-outline-gray-2 text-ink-gray-7'
            "
            @click="sectionFilter = chip.value"
          >
            {{ chip.label }}
          </button>
        </div>

        <EmptyState
          v-if="!ccData.cost_centers?.length"
          state="empty"
          title="Sin movimientos por centro de costos"
          message="Asigna centros de costos en tus pólizas o facturas para analizar rentabilidad por sucursal."
          data-testid="cc-empty"
        />

        <div
          v-else
          class="overflow-x-auto rounded-6 border border-outline-gray-2"
        >
          <table class="w-full text-left text-sm" data-testid="cc-pnl-table">
            <thead
              class="border-b border-outline-gray-1 bg-surface-gray-1 text-xs text-ink-gray-7"
            >
              <tr>
                <th class="px-3 py-2.5 font-medium">Cuenta</th>
                <th
                  v-for="cc in ccData.cost_centers"
                  :key="cc.name"
                  class="px-3 py-2.5 text-right font-medium"
                >
                  {{ cc.label }}
                </th>
                <th class="px-3 py-2.5 text-right font-medium">Total</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-outline-gray-1">
              <template v-for="sec in visibleSections" :key="sec.key">
                <tr class="bg-surface-gray-1/60">
                  <td
                    :colspan="ccData.cost_centers.length + 2"
                    class="px-3 py-1.5 text-xs font-semibold text-ink-gray-8"
                  >
                    {{ sec.title }}
                  </td>
                </tr>
                <tr v-for="row in sec.rows" :key="sec.key + '::' + row.account">
                  <td class="px-3 py-2 text-ink-gray-9">
                    {{ row.account_name }}
                  </td>
                  <td
                    v-for="cc in ccData.cost_centers"
                    :key="cc.name"
                    class="px-3 py-2 text-right tabular-nums text-ink-gray-7"
                  >
                    {{ money(row.by_cost_center?.[cc.name] || 0, ccCurrency) }}
                  </td>
                  <td
                    class="px-3 py-2 text-right font-medium tabular-nums text-ink-gray-9"
                  >
                    {{ money(row.total, ccCurrency) }}
                  </td>
                </tr>
                <tr class="bg-surface-gray-1/40 font-medium">
                  <td class="px-3 py-2 text-ink-gray-9">
                    {{ sec.totalLabel }}
                  </td>
                  <td
                    v-for="cc in ccData.cost_centers"
                    :key="cc.name"
                    class="px-3 py-2 text-right tabular-nums text-ink-gray-9"
                  >
                    {{
                      money(
                        ccData.totals?.by_cost_center?.[sec.key]?.[cc.name] ||
                          0,
                        ccCurrency,
                      )
                    }}
                  </td>
                  <td class="px-3 py-2 text-right tabular-nums text-ink-gray-9">
                    {{ money(ccData.totals?.[sec.key] || 0, ccCurrency) }}
                  </td>
                </tr>
              </template>

              <tr class="bg-surface-gray-2/70 font-semibold">
                <td class="px-3 py-2.5 text-ink-gray-9">Margen neto</td>
                <td
                  v-for="cc in ccData.cost_centers"
                  :key="cc.name"
                  class="px-3 py-2.5 text-right tabular-nums"
                  :class="
                    cc.net_margin < 0 ? 'text-ink-red-7' : 'text-ink-gray-9'
                  "
                >
                  {{ money(cc.net_margin, ccCurrency) }}
                </td>
                <td
                  class="px-3 py-2.5 text-right tabular-nums"
                  :class="
                    (ccData.totals?.net_margin || 0) < 0
                      ? 'text-ink-red-7'
                      : 'text-ink-gray-9'
                  "
                >
                  {{ money(ccData.totals?.net_margin || 0, ccCurrency) }}
                </td>
              </tr>

              <tr class="bg-surface-gray-1/50 text-xs text-ink-gray-7">
                <td class="px-3 py-2 font-medium">
                  Participación en ingresos (%)
                </td>
                <td
                  v-for="cc in ccData.cost_centers"
                  :key="cc.name"
                  class="px-3 py-2 text-right tabular-nums"
                >
                  {{ formatPct(cc.income_share_pct) }}
                </td>
                <td class="px-3 py-2 text-right font-medium tabular-nums">
                  {{
                    (ccData.totals?.income || 0) > 0
                      ? formatPct(100)
                      : formatPct(0)
                  }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>
    </section>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { call } from 'frappe-ui'
import { Button, EmptyState, StatusChip } from '@/components/ui'
import { errorText, money } from '@/components/bancos/bancos'
import { formatNumber, tenantCurrency } from '@/utils/tenantFormat'

const API = 'doco.workspaces.eliminaciones_cc'

const IC_FILTERS = [
  { value: '', label: 'Todos' },
  { value: 'cuadrado', label: 'Cuadrados' },
  { value: 'diferencia', label: 'Con diferencia' },
]

const SECTION_FILTERS = [
  { value: '', label: 'Todas' },
  { value: 'income', label: 'Ingresos' },
  { value: 'cogs', label: 'Costo de ventas' },
  { value: 'expenses', label: 'Gastos' },
]

const props = defineProps({
  companies: { type: Array, default: () => [] },
  availableCompanies: { type: Array, default: () => [] },
  fromDate: { type: String, default: '' },
  toDate: { type: String, default: '' },
  currency: { type: String, default: '' },
})

const icData = ref(null)
const icLoading = ref(false)
const icError = ref('')
const icFilter = ref('')
const creatingDraft = ref(false)
const draftNotice = ref('')

const ccCompany = ref('')
const ccData = ref(null)
const ccLoading = ref(false)
const ccError = ref('')
const sectionFilter = ref('')

const icCurrency = computed(
  () => icData.value?.currency || props.currency || tenantCurrency(),
)
const ccCurrency = computed(
  () => ccData.value?.currency || props.currency || tenantCurrency(),
)

const companyChoices = computed(() => {
  const byName = new Map(
    (props.availableCompanies || []).map((c) => [
      c.name,
      c.company_name || c.name,
    ]),
  )
  const list = props.companies?.length
    ? props.companies
    : (props.availableCompanies || []).map((c) => c.name)
  return list.map((name) => ({ name, label: byName.get(name) || name }))
})

const filteredPairs = computed(() => {
  const pairs = icData.value?.pairs || []
  if (!icFilter.value) return pairs
  return pairs.filter((p) => p.status === icFilter.value)
})

const eliminablePairs = computed(() =>
  (icData.value?.pairs || []).filter(
    (p) =>
      Number(p.matched_revenue_expense || 0) > 0 ||
      Number(p.matched_ar_ap || 0) > 0,
  ),
)

const visibleSections = computed(() => {
  const sections = ccData.value?.sections
  if (!sections) return []
  const all = [
    {
      key: 'income',
      title: 'Ingresos',
      totalLabel: 'Total ingresos',
      rows: sections.income || [],
    },
    {
      key: 'cogs',
      title: 'Costo de ventas',
      totalLabel: 'Total costo de ventas',
      rows: sections.cogs || [],
    },
    {
      key: 'expenses',
      title: 'Gastos operativos',
      totalLabel: 'Total gastos',
      rows: sections.expenses || [],
    },
  ]
  if (!sectionFilter.value) return all
  return all.filter((s) => s.key === sectionFilter.value)
})

function formatPct(value) {
  return `${formatNumber(Number(value) || 0, { maximumFractionDigits: 1 })}%`
}

async function loadIntercompany() {
  icLoading.value = true
  icError.value = ''
  try {
    const params = {}
    if (props.companies?.length) params.companies = props.companies
    if (props.fromDate) params.from_date = props.fromDate
    if (props.toDate) params.to_date = props.toDate
    icData.value = await call(
      `${API}.detectar_eliminaciones_intercompania`,
      params,
    )
  } catch (err) {
    icError.value = errorText(err)
  } finally {
    icLoading.value = false
  }
}

async function createEliminationDraft() {
  if (!eliminablePairs.value.length) return
  creatingDraft.value = true
  icError.value = ''
  draftNotice.value = ''
  try {
    const hostCompany =
      ccCompany.value ||
      props.companies?.[0] ||
      icData.value?.companies?.[0] ||
      ''
    const res = await call(`${API}.crear_borrador_eliminacion`, {
      company: hostCompany,
      posting_date: props.toDate || icData.value?.to_date || '',
      pairs: eliminablePairs.value,
    })
    draftNotice.value = `Póliza borrador ${res.journal_entry} creada por ${money(res.total_debit, res.currency || icCurrency.value)} (${res.pair_count} pares). Revísala antes de aplicar.`
  } catch (err) {
    icError.value = errorText(err)
  } finally {
    creatingDraft.value = false
  }
}

async function loadCostCenterPnl() {
  const target = ccCompany.value || companyChoices.value[0]?.name || ''
  if (!target) return
  ccCompany.value = target
  ccLoading.value = true
  ccError.value = ''
  try {
    const params = { company: target }
    if (props.fromDate) params.from_date = props.fromDate
    if (props.toDate) params.to_date = props.toDate
    ccData.value = await call(`${API}.estado_resultados_centros_costo`, params)
  } catch (err) {
    ccError.value = errorText(err)
  } finally {
    ccLoading.value = false
  }
}

function csvCell(value) {
  const text = String(value ?? '')
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

function exportCostCenterCsv() {
  const payload = ccData.value?.csv_export
  if (!payload) return
  const lines = [
    (payload.headers || []).map(csvCell).join(','),
    ...(payload.rows || []).map((row) => row.map(csvCell).join(',')),
  ]
  const csv = '\ufeff' + lines.join('\n')
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = payload.filename || 'resultados-centros-costo.csv'
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

watch(
  () => [props.companies?.join(','), props.fromDate, props.toDate],
  () => {
    if (props.companies?.length && !props.companies.includes(ccCompany.value)) {
      ccCompany.value = props.companies[0]
    }
    if (icData.value) loadIntercompany()
    if (ccData.value) loadCostCenterPnl()
  },
)
</script>
