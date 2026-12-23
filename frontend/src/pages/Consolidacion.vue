<template>
  <!-- Bancos › Consolidación (/crm/bancos/consolidacion): how do my companies
       do together? One sentence, each company beside the others, and the
       statement behind it. Dates are chips; companies, currency and the sales
       between them are filters, and none of it shows to a shop with one
       company, one currency or one branch. Server:
       doco.workspaces.consolidacion_presupuestos and eliminaciones_cc. -->
  <div
    class="relative flex h-full min-w-0 flex-1 flex-col overflow-hidden"
    data-testid="consolidacion"
  >
    <AppBar
      :title="
        data && !several
          ? __('Result', null, 'Planeación')
          : __('My companies', null, 'Planeación')
      "
      :context="__('Banks', null, 'Planeación')"
      :back="{ name: 'Bancos' }"
      :back-label="__('Back to Banks', null, 'Planeación')"
      :loading="loading && !!data"
    >
      <template #actions>
        <button
          v-if="data && view !== 'between'"
          type="button"
          class="press flex size-12 flex-none items-center justify-center rounded-full text-ink-gray-8"
          :aria-label="__('Download as a spreadsheet', null, 'Planeación')"
          :title="__('Download as a spreadsheet', null, 'Planeación')"
          data-testid="download-csv"
          @click="download"
        >
          <span class="lucide-download size-5" aria-hidden="true" />
        </button>
      </template>
    </AppBar>

    <div class="min-h-0 flex-1 overflow-y-auto pb-24 lg:pb-12">
      <EmptyState v-if="failure" v-bind="failure" @action="load" />
      <EmptyState
        v-else-if="!data"
        state="loading"
        :title="__('Adding up your companies…', null, 'Planeación')"
        data-testid="consolidacion-loading"
      />
      <div v-else class="mx-auto w-full max-w-5xl px-4 pt-1 sm:px-6">
        <h2
          class="title-face text-3xl font-semibold leading-tight [text-wrap:balance]"
          :class="profit < 0 ? 'text-ink-red-7' : 'text-ink-gray-9'"
          data-testid="consolidacion-respuesta"
        >
          {{ headline }}
        </h2>
        <p
          class="num mt-0.5 text-base text-[var(--muelle-on-surface-variant)]"
          data-testid="consolidacion-detalle"
        >
          {{
            __(
              '{0} came in, {1} went out, {2} to {3}',
              [
                whole(totals.income?.net, currency),
                whole(totals.expense?.net, currency),
                date(data.from_date),
                date(data.to_date),
              ],
              'Planeación',
            )
          }}
        </p>

        <FilterChips
          class="-mx-4 mt-1"
          :model-value="period"
          :chips="PERIODS"
          :deselectable="false"
          :label="__('Dates', null, 'Planeación')"
          :filters-count="filtersOn"
          data-testid="consolidacion-periodo"
          @update:model-value="pickPeriod"
          @clear-filters="clearFilters"
        >
          <template #filters>
            <div class="space-y-4 pb-2">
              <div>
                <p class="mb-0.5 text-xs font-medium text-ink-gray-6">
                  {{ __('From', null, 'Planeación') }}
                </p>
                <DateField
                  :model-value="data.from_date"
                  required
                  :label="__('From', null, 'Planeación')"
                  data-testid="filter-from-date"
                  @update:model-value="pickDate('from', $event)"
                />
              </div>
              <div>
                <p class="mb-0.5 text-xs font-medium text-ink-gray-6">
                  {{ __('To', null, 'Planeación') }}
                </p>
                <DateField
                  :model-value="data.to_date"
                  required
                  :label="__('To', null, 'Planeación')"
                  data-testid="filter-to-date"
                  @update:model-value="pickDate('to', $event)"
                />
              </div>
              <ChipGroup
                v-if="all.length > 1"
                :model-value="chosen"
                multiple
                :allow-empty="false"
                :max="12"
                :options="all"
                :label="__('Companies', null, 'Planeación')"
                testid="company"
                @update:model-value="pickCompanies"
              />
              <ChipGroup
                v-if="currencies.length > 1"
                :model-value="currency"
                :allow-empty="false"
                :options="currencies"
                :label="__('Shown in', null, 'Planeación')"
                testid="currency"
                @update:model-value="pickCurrency"
              />
              <Switch
                v-if="all.length > 1"
                :model-value="eliminate"
                :label="
                  __('Take out what they sold each other', null, 'Planeación')
                "
                data-testid="toggle-intercompany"
                @update:model-value="setEliminate"
              />
            </div>
          </template>
        </FilterChips>

        <div
          v-if="missing.length"
          role="alert"
          class="mb-3 mt-1 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-6 bg-surface-amber-1 px-4 py-2 text-base text-ink-amber-8"
          data-testid="fx-missing"
        >
          <span class="min-w-0 flex-1 basis-56">{{
            __(
              'There is no exchange rate for {0}: it was added one to one.',
              [missing.join(', ')],
              'Planeación',
            )
          }}</span>
          <Button
            variant="ghost"
            class="min-h-11"
            :label="__('Set the rate', null, 'Planeación')"
            @click="router.push({ name: 'BancosMonedas' })"
          />
        </div>

        <Segmented
          v-if="views.length > 1"
          v-model="view"
          class="mb-4 mt-1"
          fit="content"
          :options="views"
          :label="__('View', null, 'Planeación')"
          data-testid="consolidacion-vista"
        />

        <EntreEmpresas
          v-if="view === 'between'"
          :companies="chosen"
          :from="data.from_date"
          :to="data.to_date"
        />
        <PorSucursal
          v-else-if="view === 'branches'"
          ref="branches"
          :companies="all.filter((row) => chosen.includes(row.value))"
          :from="data.from_date"
          :to="data.to_date"
        />
        <template v-else>
          <ComparaGrupo
            :key="view"
            :lines="companyLines(data, view, currency)"
            :columns="companyColumns(data)"
            :sections="statement.sections"
            :closing="statement.closing"
            :all-label="__('Together', null, 'Planeación')"
            :currency="currency"
            :data-testid="view === 'balance' ? 'table-bs' : 'table-pnl'"
          />
          <p
            v-if="empty"
            class="mt-3 text-base text-[var(--muelle-on-surface-variant)]"
            data-testid="consolidacion-vacias"
          >
            {{
              empty === 1
                ? __(
                    'Another company has nothing recorded.',
                    null,
                    'Planeación',
                  )
                : __(
                    '{0} other companies have nothing recorded.',
                    [empty],
                    'Planeación',
                  )
            }}
          </p>
          <p
            v-if="view === 'balance'"
            class="mt-3 text-base"
            :class="
              balanced
                ? 'text-[var(--muelle-on-surface-variant)]'
                : 'text-ink-amber-8'
            "
            data-testid="balance-check"
          >
            {{
              balanced
                ? __('The balance squares.', null, 'Planeación')
                : __(
                    'The balance is off by {0}.',
                    [whole(balanceGap, currency)],
                    'Planeación',
                  )
            }}
          </p>
          <p
            v-for="rate in usedRates(data)"
            :key="rate.company"
            class="num mt-3 text-sm text-[var(--muelle-on-surface-variant)]"
            data-testid="fx-rates"
          >
            {{
              __(
                '{0}: 1 {1} = {2} {3} in results, {4} in the balance',
                [
                  rate.company,
                  rate.from_currency,
                  rateText(rate.pnl_rate),
                  rate.to_currency,
                  rateText(rate.bs_rate),
                ],
                'Planeación',
              )
            }}
          </p>
        </template>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, defineAsyncComponent, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { call } from 'frappe-ui'
import {
  AppBar,
  Button,
  ChipGroup,
  DateField,
  EmptyState,
  FilterChips,
  Segmented,
  Switch,
} from '@/components/ui'
import ComparaGrupo from '@/components/bancos/planeacion/ComparaGrupo.vue'
import {
  balanceSections,
  busyCompanies,
  companyColumns,
  companyLines,
  downloadCsv,
  missingRates,
  periodDates,
  resultSections,
  statementCsv,
  usedRates,
} from '@/components/bancos/planeacion/consolidacion'
import {
  date,
  planApi,
  readFailure,
  whole,
} from '@/components/bancos/planeacion/lectura'
import { formatNumber, tenantCurrency } from '@/utils/tenantFormat'

const EntreEmpresas = defineAsyncComponent(
  () => import('@/components/bancos/planeacion/EntreEmpresas.vue'),
)
const PorSucursal = defineAsyncComponent(
  () => import('@/components/bancos/planeacion/PorSucursal.vue'),
)

const api = planApi('consolidacion_presupuestos')
const router = useRouter()

const PERIODS = [
  { value: '', label: __('This year', null, 'Planeación') },
  { value: 'month', label: __('This month', null, 'Planeación') },
  { value: 'last-month', label: __('Last month', null, 'Planeación') },
  { value: 'last-year', label: __('Last year', null, 'Planeación') },
]

const data = ref(null)
const failure = ref(null)
const loading = ref(false)
const period = ref('')
// '' is this year, 'own' the dates picked in the filters
const dates = ref({})
const companies = ref([])
const money = ref(tenantCurrency())
const eliminate = ref(true)
const view = ref('results')
const hasBranches = ref(false)
const branches = ref(null)
// the shop's own today, as the first answer closes on it
let today = ''

const num = (value) => Number(value) || 0
const all = computed(() =>
  (data.value?.available_companies || []).map((row) => ({
    value: row.name,
    label: row.company_name || row.name,
  })),
)
const chosen = computed(() =>
  (data.value?.companies || []).map((row) => row.name),
)
const busy = computed(() => busyCompanies(data.value))
const several = computed(() => busy.value.length > 1)
const empty = computed(() => chosen.value.length - busy.value.length)
const currency = computed(() => data.value?.target_currency || money.value)
const currencies = computed(() =>
  (data.value?.available_currencies || []).map((code) => ({
    value: code,
    label: code,
  })),
)
const totals = computed(() => data.value?.pnl?.totals || {})
const profit = computed(() => num(totals.value.net_profit?.net))
const headline = computed(() => {
  const amount = whole(Math.abs(profit.value), currency.value)
  if (!several.value) {
    const name = busy.value[0]?.company_name || busy.value[0]?.name || ''
    return profit.value < 0
      ? __('{0} lost {1}', [name, amount], 'Planeación')
      : __('{0} made {1}', [name, amount], 'Planeación')
  }
  return profit.value < 0
    ? __(
        'Your {0} companies lost {1}',
        [busy.value.length, amount],
        'Planeación',
      )
    : __(
        'Your {0} companies made {1}',
        [busy.value.length, amount],
        'Planeación',
      )
})
const statement = computed(() =>
  view.value === 'balance'
    ? balanceSections(data.value)
    : resultSections(data.value),
)
const views = computed(() =>
  [
    { value: 'results', label: __('Results', null, 'Planeación') },
    { value: 'balance', label: __('Balance', null, 'Planeación') },
    hasBranches.value && {
      value: 'branches',
      label: __('By branch', null, 'Planeación'),
    },
    several.value && {
      value: 'between',
      label: __('Between them', null, 'Planeación'),
    },
  ].filter(Boolean),
)
const check = computed(() => data.value?.balance_sheet?.balance_check || {})
const balanced = computed(() => check.value.is_balanced !== false)
const balanceGap = computed(() =>
  Math.abs(num(check.value.net_diff) || num(check.value.gross_diff)),
)
const missing = computed(() => missingRates(data.value))
const filtersOn = computed(
  () =>
    Number(period.value === 'own') +
    Number(chosen.value.length < all.value.length) +
    Number(Boolean(tenantCurrency()) && currency.value !== tenantCurrency()) +
    Number(!eliminate.value),
)

function rateText(value) {
  return formatNumber(num(value) || 1, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  })
}

function pickPeriod(next) {
  period.value = next
  dates.value = periodDates(next, today)
  load()
}
function pickDate(end, value) {
  if (!value) return
  const now = { from: data.value.from_date, to: data.value.to_date }
  dates.value = { ...now, ...dates.value, [end]: value }
  period.value = 'own'
  load()
}
function pickCompanies(next) {
  companies.value = next
  load()
}
function pickCurrency(next) {
  money.value = next
  load()
}
function setEliminate(next) {
  eliminate.value = Boolean(next)
  load()
}
function clearFilters() {
  period.value = ''
  dates.value = {}
  companies.value = []
  money.value = tenantCurrency()
  eliminate.value = true
  load()
}

function download() {
  if (view.value === 'branches') return branches.value?.download()
  downloadCsv(
    statementCsv(data.value),
    `consolidado-${data.value.from_date}-${data.value.to_date}.csv`,
  )
}

let turn = 0
async function load() {
  const mine = ++turn
  loading.value = true
  failure.value = null
  try {
    const answer = await api('consolidado_financiero', {
      companies: companies.value.length ? companies.value : undefined,
      from_date: dates.value.from,
      to_date: dates.value.to,
      target_currency: money.value,
      eliminate_intercompany: eliminate.value,
    })
    if (mine !== turn) return
    data.value = answer
    today ||= answer.to_date
    if (!views.value.some((row) => row.value === view.value))
      view.value = 'results'
  } catch (error) {
    if (mine === turn) failure.value = readFailure(error)
  } finally {
    if (mine === turn) loading.value = false
  }
}

// «By branch» shows where a company has more than one. When the count cannot be
// read the view stays offered and answers for itself.
async function countBranches() {
  try {
    const count = await call('frappe.client.get_count', {
      doctype: 'Cost Center',
      filters: { is_group: 0, disabled: 0, company: ['in', chosen.value] },
    })
    hasBranches.value = Number(count) > chosen.value.length
  } catch {
    hasBranches.value = true
  }
}
onMounted(async () => {
  await load()
  if (data.value) countBranches()
})
</script>
