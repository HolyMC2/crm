<template>
  <!-- Bancos › Estados financieros: how the business is doing, answered by one
       figure, then the statement it comes from, account by account down to the
       ledger. Server: doco.workspaces.estados_financieros. -->
  <div
    class="relative flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-surface-base"
    data-testid="estados-financieros"
  >
    <AppBar
      :title="__('Financial statements', null, 'Contabilidad')"
      :context="__('Accounting', null, 'Contabilidad')"
      :back="backTo"
      :back-label="__('Back to Bancos', null, 'Contabilidad')"
      :scopes="companyScopes"
      :scope="activeCompany"
      :scope-title="__('Company', null, 'Contabilidad')"
      :loading="loading && !!data"
      @update:scope="setCompany"
    >
      <template #actions>
        <button
          type="button"
          :class="[ICON, 'max-sm:hidden']"
          :aria-label="__('Account ledger', null, 'Contabilidad')"
          :title="__('Account ledger', null, 'Contabilidad')"
          data-testid="estados-open-auxiliar"
          @click="openLedger('')"
        >
          <span class="lucide-book-open-text size-6" aria-hidden="true" />
        </button>
        <button
          type="button"
          :class="ICON"
          :aria-label="__('Download CSV', null, 'Contabilidad')"
          :title="__('Download CSV', null, 'Contabilidad')"
          :disabled="!data?.export?.csv"
          data-testid="estados-export-csv"
          @click="downloadCsv(data?.export, 'estado-financiero.csv')"
        >
          <span class="lucide-download size-6" aria-hidden="true" />
        </button>
      </template>
    </AppBar>

    <div class="min-h-0 flex-1 overflow-y-auto pb-24 lg:pb-12">
      <div class="mx-auto w-full max-w-5xl px-4">
        <div class="flex flex-col gap-1 md:flex-row md:items-center">
          <Segmented
            :model-value="vista"
            :options="tabs"
            :label="__('Statement', null, 'Contabilidad')"
            :class="TABS"
            fit="content"
            data-testid="estados-tabs"
            @update:model-value="(next) => updateQuery({ vista: next })"
          />

          <FilterChips
            v-if="!aging || hasFilters"
            class="-mx-4 flex-none md:mx-0"
            :model-value="aging ? '' : periodo"
            :chips="aging ? [] : periodChips"
            :deselectable="false"
            :label="__('Period', null, 'Contabilidad')"
            :filters-count="(costCenter ? 1 : 0) + (store ? 1 : 0)"
            @update:model-value="(kind) => kind && setPeriodo(kind)"
            @clear-filters="updateQuery({ cc: '', tienda: '' })"
          >
            <template v-if="hasFilters" #filters>
              <div class="space-y-3">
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
                  data-testid="estados-cost-center"
                  @update:model-value="
                    (value) => updateQuery({ cc: value, tienda: '' })
                  "
                />
                <Field
                  v-if="stores.length"
                  :model-value="store"
                  type="select"
                  :label="__('Store', null, 'Contabilidad')"
                  :options="[
                    {
                      value: '',
                      label: __('All stores', null, 'Contabilidad'),
                    },
                    ...stores,
                  ]"
                  data-testid="estados-store"
                  @update:model-value="
                    (value) => updateQuery({ tienda: value, cc: '' })
                  "
                />
              </div>
            </template>
          </FilterChips>
        </div>

        <EmptyState
          v-if="problem"
          :state="problem.state"
          :title="
            problem.state === 'denied'
              ? __('You cannot see these statements', null, 'Contabilidad')
              : __('The statement could not be read', null, 'Contabilidad')
          "
          :message="problem.message"
          :action="
            problem.state === 'denied' ? '' : __('Retry', null, 'Contabilidad')
          "
          data-testid="estados-problema"
          @action="load"
        />
        <EmptyState
          v-else-if="!data"
          state="loading"
          :title="__('Reading the books…', null, 'Contabilidad')"
        />

        <div
          v-else
          class="space-y-4 pt-2"
          :class="stale ? 'opacity-40' : ''"
          :aria-busy="stale || undefined"
        >
          <!-- The answer: one figure, what it is made of, what it was. -->
          <section
            class="flex flex-col gap-3 md:flex-row md:items-end md:justify-between"
            data-testid="estados-hero"
          >
            <div class="min-w-0">
              <PeriodoPaso
                v-if="!aging"
                :from="range.from"
                :to="range.to"
                :kind="periodo"
                @change="setRange"
              />
              <Segmented
                v-else
                class="mb-2 max-w-sm"
                :model-value="side"
                :options="sideOptions"
                fit="content"
                :label="__('Who owes', null, 'Contabilidad')"
                data-testid="estados-aging-side"
                @update:model-value="side = $event"
              />
              <p class="text-base text-ink-gray-7">{{ hero.label }}</p>
              <p
                class="num whitespace-nowrap text-5xl font-semibold leading-none"
                :class="hero.bad ? 'text-ink-red-7' : 'text-ink-gray-9'"
                data-testid="estados-cifra"
              >
                {{ money(hero.value, currency) }}
              </p>
              <p
                v-if="hero.note || hero.delta"
                class="mt-1.5 text-base text-ink-gray-7"
                data-testid="estados-nota"
              >
                <span
                  v-if="hero.delta"
                  class="num font-semibold"
                  :class="deltaTone(hero.delta, hero.good)"
                  >{{ deltaText(hero.delta) }}</span
                >
                {{ hero.note?.replaceAll('−', '−\u2060') }}
              </p>
            </div>
            <div
              v-if="hero.parts || hero.check"
              class="w-full max-w-lg space-y-3"
            >
              <BarraPartes v-if="hero.parts" :parts="hero.parts" />
              <p
                v-if="hero.check"
                class="flex items-start gap-2 text-base"
                :class="hero.check.ok ? 'text-ink-green-8' : 'text-ink-red-7'"
                :role="hero.check.ok ? undefined : 'alert'"
                data-testid="estados-balance-check"
              >
                <span
                  :class="
                    hero.check.ok
                      ? 'lucide-circle-check'
                      : 'lucide-triangle-alert'
                  "
                  class="mt-0.5 size-4 flex-none"
                  aria-hidden="true"
                />
                {{ hero.check.text }}
              </p>
            </div>
          </section>

          <p
            v-if="data.filter_note"
            role="status"
            class="rounded-6 bg-surface-amber-1 px-4 py-3 text-base text-ink-amber-8"
            data-testid="estados-filter-note"
          >
            {{ data.filter_note }}
          </p>

          <AntiguedadLista
            v-if="aging"
            :side="data[side] || {}"
            :kind="side"
            :currency="currency"
            @open="openParty"
          />
          <EmptyState
            v-else-if="!hasRows"
            state="empty"
            :title="__('No entries in this period', null, 'Contabilidad')"
            :action="
              periodo === 'anio'
                ? ''
                : __('See the whole year', null, 'Contabilidad')
            "
            @action="setPeriodo('anio')"
          />
          <EstadoTabla
            v-else
            :data="data"
            :currency="currency"
            :detail="detail"
            :sections-open="!isNarrow"
            @detail="(on) => updateQuery({ detalle: on ? '1' : '' })"
            @ledger="openLedger"
          />
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, ref, shallowReactive, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { call } from 'frappe-ui'
import {
  AppBar,
  EmptyState,
  Field,
  FilterChips,
  Segmented,
} from '@/components/ui'
import { money } from '@/components/bancos/bancos'
import AntiguedadLista from '@/components/bancos/contables/AntiguedadLista.vue'
import BarraPartes from '@/components/bancos/contables/BarraPartes.vue'
import EstadoTabla from '@/components/bancos/contables/EstadoTabla.vue'
import PeriodoPaso from '@/components/bancos/contables/PeriodoPaso.vue'
import {
  deltaText,
  deltaTone,
  downloadCsv,
  readProblem,
} from '@/components/bancos/contables/contable'
import {
  KINDS,
  isRunning,
  periodOf,
  todayIso,
} from '@/components/bancos/contables/periodos'
import { isNarrow } from '@/composables/breakpoint'
import { useReloadOnReturn } from '@/composables/reloadOnReturn'
import { tenantCurrency } from '@/utils/tenantFormat'

const SERVICE = 'doco.workspaces.estados_financieros'
const ICON =
  'press flex size-12 flex-none items-center justify-center rounded-full text-ink-gray-7 disabled:opacity-40'
// Four words in reach of one hand: on the narrowest phone they give up padding.
const TABS = 'max-w-md max-[359px]:[&>button]:px-1.5'
const VISTAS = {
  resultados: 'estado_resultados',
  pnl: 'estado_resultados',
  estado_resultados: 'estado_resultados',
  balance: 'balance_general',
  balance_general: 'balance_general',
  flujo: 'flujo_efectivo',
  flujo_efectivo: 'flujo_efectivo',
  antiguedad: 'antiguedad',
}

const route = useRoute()
const router = useRouter()

const tabs = computed(() => [
  {
    value: 'estado_resultados',
    label: __('Results', null, 'Contabilidad'),
  },
  {
    value: 'balance_general',
    label: __('Balance sheet', null, 'Contabilidad'),
  },
  { value: 'flujo_efectivo', label: __('Cash flow', null, 'Contabilidad') },
  { value: 'antiguedad', label: __('Debts', null, 'Contabilidad') },
])
const periodChips = computed(() => [
  { value: 'mes', label: __('Month', null, 'Contabilidad') },
  { value: 'trimestre', label: __('Quarter', null, 'Contabilidad') },
  { value: 'anio', label: __('Year', null, 'Contabilidad') },
])

const vista = computed(
  () =>
    VISTAS[String(route.query.vista || '').toLowerCase()] ||
    'estado_resultados',
)
const aging = computed(() => vista.value === 'antiguedad')
const periodo = computed(() =>
  KINDS.includes(route.query.periodo) ? route.query.periodo : 'mes',
)
// The period on screen: the one the address names, else the running one.
const range = computed(() =>
  route.query.desde && route.query.hasta
    ? { from: String(route.query.desde), to: String(route.query.hasta) }
    : periodOf(periodo.value),
)
const detail = computed(() => route.query.detalle === '1')
const costCenter = computed(() => String(route.query.cc || ''))
const store = computed(() => String(route.query.tienda || ''))
const side = ref('ar')

// Each reading stays by what was asked: going back to a tab or a period shows
// it at once and refreshes it in place.
const readings = shallowReactive({})
const last = shallowRef(null)
const loading = ref(false)
const problem = ref(null)

const request = computed(() => {
  const params = {}
  if (route.query.empresa) params.company = String(route.query.empresa)
  if (costCenter.value) params.cost_center = costCenter.value
  if (store.value) params.store = store.value
  if (!aging.value) {
    params.period = periodo.value
    params.detail = detail.value ? 1 : 0
    if (route.query.desde && route.query.hasta) {
      params.from_date = range.value.from
      params.to_date = range.value.to
    }
  }
  return { method: `${SERVICE}.${vista.value}`, params }
})
const keyOf = ({ method, params }) => `${method}?${JSON.stringify(params)}`
const current = computed(() => readings[keyOf(request.value)] || null)
const stale = computed(
  () => !current.value && last.value?.statement === vista.value,
)
const data = computed(() => current.value || (stale.value ? last.value : null))

const currency = computed(() => last.value?.currency || tenantCurrency())
const activeCompany = computed(() =>
  String(route.query.empresa || last.value?.company || ''),
)
const companyScopes = computed(() => {
  const list = last.value?.filters?.companies || []
  return list.length > 1 ? list.map((c) => ({ value: c, label: c })) : []
})
// A choice of one is no choice; a store without a cost center cannot be told
// apart in the books. What the address already asks for always shows.
const costCenters = computed(() => {
  const all = last.value?.filters?.cost_centers || []
  return all.filter((c) => !c.is_group).length > 1 || costCenter.value
    ? all
    : []
})
const stores = computed(() => {
  const all = (last.value?.filters?.stores || []).filter(
    (s) => s.cost_center || s.value === store.value,
  )
  return all.length > 1 || store.value ? all : []
})
const hasFilters = computed(
  () => costCenters.value.length > 0 || stores.value.length > 0,
)
const hasRows = computed(() =>
  (data.value?.sections || []).some((s) => (s.rows || []).length > 0),
)
const sideOptions = computed(() => [
  {
    value: 'ar',
    label: __('Owed to you', null, 'Contabilidad'),
    count: data.value?.ar?.party_count ?? null,
  },
  {
    value: 'ap',
    label: __('You owe', null, 'Contabilidad'),
    count: data.value?.ap?.party_count ?? null,
  },
])

const kpi = (key) => (data.value?.kpis || []).find((k) => k.key === key) || {}
const share = (key, label, value, fill) => ({
  key,
  label,
  value: Number(value) || 0,
  fill,
})

// What the month is compared with; while it runs, it is half a month against a
// whole one, and the note says so.
const against = computed(() =>
  isRunning(range.value.from, range.value.to)
    ? __(
        'against all of {0}; this one is still running',
        [data.value?.prior_label],
        'Contabilidad',
      )
    : __('against {0}', [data.value?.prior_label], 'Contabilidad'),
)

const hero = computed(() => {
  const totals = data.value?.totals || {}
  if (vista.value === 'balance_general') {
    const capital = kpi('capital')
    const year = kpi('resultado_ejercicio')
    return {
      label: __('What is yours', null, 'Contabilidad'),
      value: capital.value,
      note:
        year.value === undefined
          ? ''
          : __(
              '{0} of it earned this year',
              [money(year.value, currency.value)],
              'Contabilidad',
            ),
      parts: [
        share(
          'pasivo',
          __('You owe', null, 'Contabilidad'),
          kpi('pasivo').value,
          'bg-surface-gray-5',
        ),
        share(
          'capital',
          __('Yours', null, 'Contabilidad'),
          capital.value,
          'bg-surface-green-5',
        ),
      ],
      check: data.value?.totals && {
        ok: totals.balanced,
        text: totals.balanced
          ? __('The books balance', null, 'Contabilidad')
          : __(
              'The books are off by {0}. Review the period’s entries with your accountant.',
              [money(totals.difference, currency.value)],
              'Contabilidad',
            ),
      },
    }
  }
  if (vista.value === 'flujo_efectivo') {
    return {
      label: __('Cash at the end', null, 'Contabilidad'),
      value: totals.efectivo_final,
      bad: totals.efectivo_final < 0,
      note:
        totals.flujo_neto < 0
          ? __(
              'It started with {0} and {1} went out',
              [
                money(totals.efectivo_inicial, currency.value),
                money(-totals.flujo_neto, currency.value),
              ],
              'Contabilidad',
            )
          : __(
              'It started with {0} and {1} came in',
              [
                money(totals.efectivo_inicial, currency.value),
                money(totals.flujo_neto, currency.value),
              ],
              'Contabilidad',
            ),
      check: totals.reconciled
        ? {
            ok: true,
            text: __(
              'Matches the bank and cash accounts',
              null,
              'Contabilidad',
            ),
          }
        : null,
    }
  }
  if (aging.value) {
    const shown = data.value?.[side.value] || {}
    return {
      label:
        side.value === 'ar'
          ? __('Your customers owe you', null, 'Contabilidad')
          : __('You owe your suppliers', null, 'Contabilidad'),
      value: shown.total || 0,
      note: __(
        '{0} overdue. What you are owed less what you owe: {1}',
        [
          money(shown.overdue || 0, currency.value),
          money(totals.neto_por_cobrar, currency.value),
        ],
        'Contabilidad',
      ),
    }
  }
  const net = kpi('utilidad_neta')
  return {
    label: __('Net profit', null, 'Contabilidad'),
    value: net.value,
    bad: net.value < 0,
    delta: net.delta_pct,
    good: 1,
    note: against.value,
    parts: [
      share(
        'costo',
        __('Cost', null, 'Contabilidad'),
        kpi('costo_ventas').value,
        'bg-surface-gray-5',
      ),
      share(
        'gastos',
        __('Expenses', null, 'Contabilidad'),
        kpi('gastos').value,
        'bg-surface-gray-7',
      ),
      share(
        'utilidad',
        __('You keep', null, 'Contabilidad'),
        net.value,
        'bg-surface-green-5',
      ),
    ],
  }
})

const backTo = computed(() => ({
  name: 'Bancos',
  query: route.query.empresa ? { empresa: route.query.empresa } : {},
}))

function updateQuery(patch) {
  const next = { ...route.query, ...patch }
  for (const [key, value] of Object.entries(next))
    if (value === '' || value === null || value === undefined) delete next[key]
  router.replace({ query: next })
}
function setCompany(next) {
  updateQuery({ empresa: next, cc: '', tienda: '' })
}
// The running period needs no dates: tomorrow the same address follows it.
function setRange({ from, to }) {
  const running = isRunning(from, to)
  updateQuery({ desde: running ? '' : from, hasta: running ? '' : to })
}
function setPeriodo(kind) {
  const { from, to } = range.value
  const next = periodOf(kind, isRunning(from, to) ? todayIso() : to)
  const running = isRunning(next.from, next.to)
  updateQuery({
    periodo: kind,
    desde: running ? '' : next.from,
    hasta: running ? '' : next.to,
  })
}

// The ledger opens on the same company, days and cost center, so its closing
// figure explains the one that was tapped.
function openLedger(account) {
  const query = {}
  if (account) query.account = account
  if (data.value?.from_date) query.from_date = data.value.from_date
  if (data.value?.to_date) query.to_date = data.value.to_date
  if (activeCompany.value) query.company = activeCompany.value
  if (costCenter.value) query.cost_center = costCenter.value
  router.push({ name: 'AuxiliarContable', query })
}
// A customer opens where they are collected from; a supplier, their entries
// since the oldest bill still open.
function openParty(party) {
  if (side.value === 'ar') {
    router.push({ name: 'CobranzaCliente', params: { customer: party.party } })
    return
  }
  const since = String(party.oldest_due_date || todayIso()).slice(0, 4)
  router.push({
    name: 'AuxiliarContable',
    query: {
      ...(party.account ? { account: party.account } : {}),
      ...(activeCompany.value ? { company: activeCompany.value } : {}),
      party_type: 'Supplier',
      party: party.party,
      from_date: `${since}-01-01`,
      to_date: todayIso(),
    },
  })
}

let sequence = 0
async function load() {
  const mine = ++sequence
  const asked = request.value
  loading.value = true
  problem.value = null
  try {
    const answer = await call(asked.method, asked.params)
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
