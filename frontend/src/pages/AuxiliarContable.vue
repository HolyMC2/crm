<template>
  <!-- Bancos › Auxiliar contable: one account's ledger. Its name is the way to
       the next account; its movements come first, with what it opened and
       closed with over them. Server: doco.workspaces.auxiliar_contable. -->
  <div
    class="relative flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-surface-base"
    data-testid="auxiliar-contable"
  >
    <AppBar
      :title="accountTitle"
      :context="__('Account ledger', null, 'Contabilidad')"
      :back="backTo"
      :back-label="__('Back to the statements', null, 'Contabilidad')"
      :picker="accounts.length > 0"
      :picker-open="accountOpen"
      :loading="loading && !!data"
      @pick="openAccounts"
    >
      <template #actions>
        <RouterLink
          v-if="account"
          :to="{
            name: 'CatalogoCuenta',
            params: { cuenta: account },
            query: { periodo: kind === 'anio' ? 'anio' : 'mes' },
          }"
          :class="ICON"
          :aria-label="
            __('See it in the chart of accounts', null, 'Contabilidad')
          "
          :title="__('See it in the chart of accounts', null, 'Contabilidad')"
          data-testid="auxiliar-catalogo"
        >
          <span class="lucide-list-tree size-6" aria-hidden="true" />
        </RouterLink>
        <button
          type="button"
          :class="ICON"
          :aria-label="__('Download CSV', null, 'Contabilidad')"
          :title="__('Download CSV', null, 'Contabilidad')"
          :disabled="!data?.export?.csv"
          data-testid="auxiliar-export-csv"
          @click="downloadCsv(data?.export, 'auxiliar-contable.csv')"
        >
          <span class="lucide-download size-6" aria-hidden="true" />
        </button>
        <button
          type="button"
          :class="ICON"
          :aria-label="__('Print', null, 'Contabilidad')"
          :title="__('Print', null, 'Contabilidad')"
          data-testid="auxiliar-print"
          @click="printLedger"
        >
          <span class="lucide-printer size-6" aria-hidden="true" />
        </button>
      </template>
    </AppBar>

    <div class="min-h-0 flex-1 overflow-y-auto pb-24 lg:pb-12">
      <div class="mx-auto w-full max-w-5xl px-4">
        <div class="print:hidden md:flex md:items-center">
          <FilterChips
            class="-mx-4 md:mx-0"
            :model-value="kind"
            :chips="periodChips"
            :deselectable="false"
            :label="__('Period', null, 'Contabilidad')"
            :filters-count="filtersOn"
            data-testid="auxiliar-periodo"
            @update:model-value="(next) => next && setKind(next)"
            @clear-filters="clearFilters"
          >
            <template #filters>
              <div class="space-y-3" data-testid="auxiliar-filters">
                <Field
                  v-if="companies.length > 1"
                  :model-value="activeCompany"
                  type="select"
                  :label="__('Company', null, 'Contabilidad')"
                  :options="companies"
                  data-testid="auxiliar-company"
                  @update:model-value="setCompany"
                />
                <div class="grid gap-3 sm:grid-cols-2">
                  <div>
                    <p class="mb-1 text-sm text-ink-gray-6">
                      {{ __('From', null, 'Contabilidad') }}
                    </p>
                    <DateField
                      :model-value="fromDate"
                      required
                      mode="date"
                      :label="__('From', null, 'Contabilidad')"
                      data-testid="auxiliar-from-date"
                      @update:model-value="
                        (day) => day && setDates({ from_date: day })
                      "
                    />
                  </div>
                  <div>
                    <p class="mb-1 text-sm text-ink-gray-6">
                      {{ __('To', null, 'Contabilidad') }}
                    </p>
                    <DateField
                      :model-value="toDate"
                      required
                      mode="date"
                      :label="__('To', null, 'Contabilidad')"
                      data-testid="auxiliar-to-date"
                      @update:model-value="
                        (day) => day && setDates({ to_date: day })
                      "
                    />
                  </div>
                </div>
                <Field
                  v-if="costCenters.length"
                  :model-value="costCenter"
                  type="select"
                  :label="__('Cost center', null, 'Contabilidad')"
                  :options="[
                    {
                      value: '',
                      label: __('All cost centers', null, 'Contabilidad'),
                    },
                    ...costCenters,
                  ]"
                  data-testid="auxiliar-cost-center"
                  @update:model-value="
                    (value) => updateQuery({ cost_center: value })
                  "
                />
                <Field
                  v-if="partyTypes.length || partyType"
                  :model-value="partyType"
                  type="select"
                  :label="__('Kind of party', null, 'Contabilidad')"
                  :options="partyTypeOptions"
                  data-testid="auxiliar-party-type"
                  @update:model-value="
                    (value) => updateQuery({ party_type: value, party: '' })
                  "
                />
                <Field
                  v-if="parties.length || party"
                  :model-value="party"
                  type="select"
                  :label="__('Party', null, 'Contabilidad')"
                  :options="partyOptions"
                  data-testid="auxiliar-party"
                  @update:model-value="(value) => updateQuery({ party: value })"
                />
              </div>
            </template>
          </FilterChips>
          <PeriodoPaso
            :from="fromDate"
            :to="toDate"
            :kind="kind || 'mes'"
            @change="setRange"
          />
          <div class="ml-auto hidden flex-none md:flex">
            <button
              v-for="move in STEPS"
              :key="move.by"
              type="button"
              :class="ICON"
              :aria-label="move.label()"
              :title="move.label()"
              :disabled="!neighbour(move.by)"
              :data-testid="move.id"
              @click="updateQuery({ account: neighbour(move.by) })"
            >
              <span :class="[move.icon, 'size-6']" aria-hidden="true" />
            </button>
          </div>
        </div>

        <EmptyState
          v-if="problem"
          :state="problem.state"
          :title="
            problem.state === 'denied'
              ? __('You cannot see this ledger', null, 'Contabilidad')
              : __('The ledger could not be read', null, 'Contabilidad')
          "
          :message="problem.message"
          :action="
            problem.state === 'denied' ? '' : __('Retry', null, 'Contabilidad')
          "
          data-testid="auxiliar-problema"
          @action="load"
        />
        <EmptyState
          v-else-if="!data"
          state="loading"
          :title="__('Reading the books…', null, 'Contabilidad')"
        />
        <div
          v-else
          class="space-y-3"
          :class="stale ? 'opacity-40' : ''"
          :aria-busy="stale || undefined"
        >
          <div class="grid gap-3 md:grid-cols-2">
            <!-- Opening, what came and went, closing: one sum, left to right. -->
            <dl
              class="grid grid-cols-2 gap-x-4 gap-y-3 self-stretch rounded-7 bg-surface-gray-1 px-4 py-3 sm:grid-cols-4 md:grid-cols-2"
              data-testid="auxiliar-kpis"
            >
              <div v-for="cell in sum" :key="cell.key" class="min-w-0">
                <dt class="text-sm text-ink-gray-6">{{ cell.label }}</dt>
                <dd
                  class="num whitespace-nowrap text-xl font-semibold leading-tight text-ink-gray-9"
                  :data-testid="`kpi-${cell.key}`"
                >
                  {{ money(cell.value, currency) }}
                </dd>
              </div>
            </dl>
            <PeriodosBarras
              v-if="data.comparison?.length > 1"
              class="print:hidden"
              :buckets="data.comparison"
              :currency="currency"
              :from="fromDate"
              :to="toDate"
              @pick="
                (bar) => setRange({ from: bar.from_date, to: bar.to_date })
              "
            />
          </div>
          <p
            v-if="data.budget?.available"
            class="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-base text-ink-gray-7"
            data-testid="auxiliar-budget-bar"
          >
            <span
              class="h-2.5 min-w-32 flex-1 overflow-hidden rounded-full bg-surface-gray-3"
              role="progressbar"
              :aria-label="__('Budget used', null, 'Contabilidad')"
              :aria-valuenow="budget.width"
              aria-valuemin="0"
              aria-valuemax="100"
            >
              <span
                class="block h-full rounded-full"
                :class="budget.fill"
                :style="{ width: `${budget.width}%` }"
              />
            </span>
            <span data-testid="auxiliar-budget-pct"
              ><span class="num font-semibold text-ink-gray-9">{{
                budget.used
              }}</span>
              {{ budget.text }}</span
            >
          </p>

          <AuxiliarMovimientos :data="data" :currency="currency" />
        </div>
      </div>
    </div>

    <CuentaSheet
      v-if="accountUsed"
      v-model:open="accountOpen"
      :accounts="accounts"
      :selected="account"
      @pick="(value) => updateQuery({ account: value })"
    />
  </div>
</template>

<script setup>
import {
  computed,
  defineAsyncComponent,
  ref,
  shallowReactive,
  shallowRef,
  watch,
} from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { call } from 'frappe-ui'
import {
  AppBar,
  DateField,
  EmptyState,
  Field,
  FilterChips,
} from '@/components/ui'
import { money } from '@/components/bancos/bancos'
import AuxiliarMovimientos from '@/components/bancos/contables/AuxiliarMovimientos.vue'
import PeriodoPaso from '@/components/bancos/contables/PeriodoPaso.vue'
import PeriodosBarras from '@/components/bancos/contables/PeriodosBarras.vue'
import {
  downloadCsv,
  readProblem,
} from '@/components/bancos/contables/contable'
import {
  isRunning,
  kindOf,
  periodOf,
  todayIso,
} from '@/components/bancos/contables/periodos'
import { useReloadOnReturn } from '@/composables/reloadOnReturn'
import { tenantCurrency } from '@/utils/tenantFormat'

const CuentaSheet = defineAsyncComponent(
  () => import('@/components/bancos/contables/CuentaSheet.vue'),
)

const ENDPOINT = 'doco.workspaces.auxiliar_contable.listar_auxiliar_contable'
const ICON =
  'press flex size-12 flex-none items-center justify-center rounded-full text-ink-gray-7 disabled:opacity-40 print:hidden'
const STEPS = [
  {
    by: -1,
    id: 'auxiliar-account-prev',
    icon: 'lucide-chevron-up',
    label: () => __('Previous account', null, 'Contabilidad'),
  },
  {
    by: 1,
    id: 'auxiliar-account-next',
    icon: 'lucide-chevron-down',
    label: () => __('Next account', null, 'Contabilidad'),
  },
]

const route = useRoute()
const router = useRouter()
const text = (key) => String(route.query[key] || '')

// Each reading stays by what was asked, so going back to an account shows it
// at once; the last one keeps the lists while the next is read.
const readings = shallowReactive({})
const last = shallowRef(null)
const loading = ref(false)
const problem = ref(null)

const request = computed(() => {
  // Quarters side by side while a quarter or a year is on screen, else months.
  const params = {
    compare_mode:
      text('compare_mode') ||
      (['trimestre', 'anio'].includes(kind.value) ? 'quarterly' : 'monthly'),
  }
  const company = text('company') || text('empresa')
  if (company) params.company = company
  for (const key of [
    'account',
    'from_date',
    'to_date',
    'to_period',
    'cost_center',
    'party_type',
    'party',
  ])
    if (text(key)) params[key] = text(key)
  return params
})
const keyOf = (params) => JSON.stringify(params)
const current = computed(() => readings[keyOf(request.value)] || null)
const stale = computed(() => !current.value && Boolean(last.value))
const data = computed(() => current.value || last.value)

const currency = computed(() => data.value?.currency || tenantCurrency())
const activeCompany = computed(
  () => text('company') || text('empresa') || String(data.value?.company || ''),
)
const account = computed(
  () => text('account') || String(data.value?.account || ''),
)

// The two days on screen, by the server's own rules for an address that names
// only one of them, a kind of period or a month.
const dates = computed(() => {
  const from = text('from_date')
  const to = text('to_date')
  if (from) return { from, to: to || [from, todayIso()].sort()[1] }
  if (to) return { from: `${to.slice(0, 7)}-01`, to }
  const named = text('to_period')
  if (/^\d{4}-\d{2}$/u.test(named)) return periodOf('mes', `${named}-01`)
  return periodOf(named)
})
const fromDate = computed(() => dates.value.from)
const toDate = computed(() => dates.value.to)
const kind = computed(() => kindOf(fromDate.value, toDate.value))

const filters = computed(() => last.value?.filters || {})
const accounts = computed(() => filters.value.accounts || [])
const companies = computed(() =>
  (filters.value.companies || []).map((c) => ({ value: c, label: c })),
)
const costCenter = computed(() => text('cost_center'))
const partyType = computed(() => text('party_type'))
const party = computed(() => text('party'))
const costCenters = computed(() => {
  const all = filters.value.cost_centers || []
  return all.filter((c) => !c.is_group).length > 1 || costCenter.value
    ? all
    : []
})
const partyTypes = computed(() => filters.value.party_types || [])
const parties = computed(() =>
  (filters.value.parties || []).filter(
    (item) => !partyType.value || item.party_type === partyType.value,
  ),
)
const partyWord = (type) =>
  ({
    Customer: __('Customer', null, 'Contabilidad'),
    Supplier: __('Supplier', null, 'Contabilidad'),
    Employee: __('Employee', null, 'Contabilidad'),
    Shareholder: __('Partner', null, 'Contabilidad'),
  })[type] || type
const partyTypeOptions = computed(() => [
  { value: '', label: __('Everyone', null, 'Contabilidad') },
  ...partyTypes.value.map((type) => ({ value: type, label: partyWord(type) })),
])
const partyOptions = computed(() => [
  { value: '', label: __('Everyone', null, 'Contabilidad') },
  ...parties.value.map((item) => ({ value: item.party, label: item.party })),
])
const filtersOn = computed(
  () =>
    [costCenter.value, partyType.value || party.value, !kind.value].filter(
      Boolean,
    ).length,
)
const periodChips = computed(() => [
  { value: 'mes', label: __('Month', null, 'Contabilidad') },
  { value: 'trimestre', label: __('Quarter', null, 'Contabilidad') },
  { value: 'anio', label: __('Year', null, 'Contabilidad') },
])

const accountTitle = computed(() => {
  const chosen = accounts.value.find((a) => a.value === account.value)
  if (chosen) return chosen.display || chosen.label
  if (!data.value?.account_label)
    return __('Account ledger', null, 'Contabilidad')
  return [data.value.account_number, data.value.account_label]
    .filter(Boolean)
    .join(' · ')
})
const accountOpen = ref(false)
const accountUsed = ref(false)
function openAccounts() {
  accountUsed.value = true
  accountOpen.value = true
}
// Account by account, the way a period is reviewed: only the ones that carry
// entries of their own.
const leaves = computed(() => accounts.value.filter((a) => !a.is_group))
function neighbour(by) {
  const at = leaves.value.findIndex((a) => a.value === account.value)
  if (at >= 0) return leaves.value[at + by]?.value || ''
  return by > 0 ? leaves.value[0]?.value || '' : ''
}

const sum = computed(() => [
  {
    key: 'saldo-inicial',
    label: __('Opening balance', null, 'Contabilidad'),
    value: data.value.opening_balance,
  },
  {
    key: 'cargos',
    label: __('Debits', null, 'Contabilidad'),
    value: data.value.total_debit,
  },
  {
    key: 'abonos',
    label: __('Credits', null, 'Contabilidad'),
    value: data.value.total_credit,
  },
  {
    key: 'saldo-final',
    label: __('Closing balance', null, 'Contabilidad'),
    value: data.value.closing_balance,
  },
])

const budget = computed(() => {
  const plan = data.value.budget
  const pct = Number(plan.execution_pct)
  const known = plan.execution_pct !== null && Number.isFinite(pct)
  const amounts = [
    money(plan.actual_period, currency.value),
    money(plan.budget_period, currency.value),
    money(Math.abs(plan.variance), currency.value),
  ]
  return {
    width: known ? Math.min(100, Math.max(0, pct)) : 0,
    used: known ? `${pct.toFixed(1)}%` : '',
    fill:
      { over: 'bg-surface-red-7', warning: 'bg-surface-amber-5' }[
        plan.status
      ] || 'bg-surface-green-5',
    text:
      plan.variance < 0
        ? __('of the budget: {0} of {1}, {2} over', amounts, 'Contabilidad')
        : __('of the budget: {0} of {1}, {2} left', amounts, 'Contabilidad'),
  }
})

const backTo = computed(() => ({
  name: 'EstadosFinancieros',
  query: activeCompany.value ? { empresa: activeCompany.value } : {},
}))

function updateQuery(patch) {
  const next = { ...route.query, ...patch }
  for (const [key, value] of Object.entries(next))
    if (value === '' || value === null || value === undefined) delete next[key]
  router.replace({ query: next })
}
function setCompany(next) {
  updateQuery({
    company: next,
    empresa: '',
    account: '',
    cost_center: '',
    party_type: '',
    party: '',
  })
}
function setRange({ from, to }) {
  const next = kindOf(from, to)
  const running = next && isRunning(from, to)
  updateQuery({
    from_date: running ? '' : from,
    to_date: running ? '' : to,
    to_period: running && next !== 'mes' ? next : '',
  })
}
function setKind(next) {
  setRange(
    periodOf(
      next,
      isRunning(fromDate.value, toDate.value) ? todayIso() : toDate.value,
    ),
  )
}
// One end moves; the other follows when it would fall on the wrong side.
function setDates(patch) {
  const next = {
    from_date: fromDate.value,
    to_date: toDate.value,
    to_period: '',
    ...patch,
  }
  if (next.from_date > next.to_date) {
    if (patch.from_date) next.to_date = patch.from_date
    else next.from_date = patch.to_date
  }
  updateQuery(next)
}
function clearFilters() {
  updateQuery({
    cost_center: '',
    party_type: '',
    party: '',
    ...(kind.value ? {} : { from_date: '', to_date: '', to_period: '' }),
  })
}
function printLedger() {
  window.print?.()
}

let sequence = 0
async function load() {
  const mine = ++sequence
  const asked = request.value
  loading.value = true
  problem.value = null
  try {
    const answer = await call(ENDPOINT, asked)
    readings[keyOf(asked)] = answer
    if (mine === sequence) last.value = answer
  } catch (error) {
    // A reading already on screen stays there; its next refresh may work.
    if (mine === sequence && !readings[keyOf(asked)])
      problem.value = readProblem(error)
  } finally {
    if (mine === sequence) loading.value = false
  }
}
watch(() => keyOf(request.value), load, { immediate: true })
useReloadOnReturn(load, { minIntervalMs: 30000 })
</script>
