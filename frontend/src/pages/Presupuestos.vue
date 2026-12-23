<template>
  <!-- Bancos › Presupuesto anual (/crm/bancos/presupuestos): am I over budget?
       The answer in words and one bar for the year, then each account with its
       own; a tap opens its months. Year and branch are filters a shop with one
       of each never sees. Server: doco.workspaces.consolidacion_presupuestos. -->
  <div
    class="relative flex h-full min-w-0 flex-1 flex-col overflow-hidden"
    data-testid="presupuestos"
  >
    <AppBar
      :title="
        board
          ? __('Budget {0}', [board.fiscal_year], 'Planeación')
          : __('Yearly budget', null, 'Planeación')
      "
      :context="__('Banks', null, 'Planeación')"
      :back="{ name: 'Bancos' }"
      :back-label="__('Back to Banks', null, 'Planeación')"
      :scopes="companies"
      :scope="board?.company || ''"
      :scope-title="__('Company', null, 'Planeación')"
      :loading="loading && !!board"
      @update:scope="pickCompany"
    />

    <div class="min-h-0 flex-1 overflow-y-auto pb-28">
      <EmptyState v-if="failure" v-bind="failure" @action="load" />
      <EmptyState
        v-else-if="!board"
        state="loading"
        :title="__('Comparing your year with its plan…', null, 'Planeación')"
        data-testid="budget-loading"
      />
      <div v-else class="mx-auto w-full max-w-3xl px-4 pt-1 sm:px-6">
        <section
          v-if="verdict"
          class="pb-2"
          :aria-label="__('Am I over budget?', null, 'Planeación')"
        >
          <h2
            class="title-face text-3xl font-semibold leading-tight [text-wrap:balance]"
            :class="TONE[verdict.tone]"
            data-testid="budget-respuesta"
          >
            {{ verdict.title }}
          </h2>
          <p
            class="mt-0.5 text-base text-[var(--muelle-on-surface-variant)]"
            data-testid="budget-detalle"
          >
            {{ verdict.detail }}
          </p>
          <BarraUso
            class="mt-4"
            :used="verdict.used"
            :pace="verdict.pace"
            :state="WHOLE[verdict.tone]"
            :label="__('Used of the whole year', null, 'Planeación')"
          />
          <div
            v-if="verdict.pace > 0 && verdict.pace < 99.5"
            class="relative mt-1.5 h-4 text-xs text-[var(--muelle-on-surface-variant)]"
            aria-hidden="true"
          >
            <span
              class="absolute -translate-x-1/2"
              :style="{
                left: `clamp(1rem, ${verdict.pace}%, calc(100% - 1rem))`,
              }"
              >{{ __('today', null, 'Planeación') }}</span
            >
          </div>
        </section>

        <FilterChips
          v-if="hasFilters || chips.length"
          v-model="view"
          class="-mx-4"
          :chips="chips"
          :label="__('Accounts', null, 'Planeación')"
          :filters-count="filtersOn"
          data-testid="budget-chips"
          @clear-filters="clearFilters"
        >
          <template v-if="hasFilters" #filters>
            <div class="space-y-3 pb-2">
              <Field
                v-if="years.length > 1"
                :model-value="board.fiscal_year"
                type="select"
                :options="years"
                :label="__('Year', null, 'Planeación')"
                data-testid="budget-fiscal-year"
                @update:model-value="pickYear"
              />
              <Field
                v-if="centers.length > 2"
                :model-value="center"
                type="select"
                :options="centers"
                :label="__('Branch', null, 'Planeación')"
                data-testid="budget-cost-center"
                @update:model-value="pickCenter"
              />
            </div>
          </template>
        </FilterChips>

        <EmptyState
          v-if="!rows.length"
          :title="
            __('No budget for {0} yet', [board.fiscal_year], 'Planeación')
          "
          :message="
            board.can_edit
              ? __(
                  'Say how much each expense may take this year and see here when one goes over.',
                  null,
                  'Planeación',
                )
              : __('Whoever keeps the books can set it.', null, 'Planeación')
          "
          :action="
            board.can_edit ? __('Set the budget', null, 'Planeación') : ''
          "
          data-testid="budget-empty"
          @action="openForm('')"
        />
        <ListGroup v-else tag="ul" data-testid="budget-rows">
          <li
            v-for="row in shown"
            :key="row.key"
            :data-budget-row="row.account"
          >
            <button
              type="button"
              class="state-layer block w-full px-4 py-3 text-left"
              :data-toggle-months="row.account"
              @click="openMonths(row)"
            >
              <span class="flex items-baseline justify-between gap-3">
                <span
                  class="min-w-0 break-words text-base font-medium text-ink-gray-9"
                  >{{ row.account_name }}</span
                >
                <span
                  class="num flex-none text-lg font-semibold"
                  :class="
                    row.state === 'over' ? 'text-ink-red-7' : 'text-ink-gray-9'
                  "
                  >{{ whole(row.actual_amount, currency) }}</span
                >
              </span>
              <BarraUso
                class="my-2.5"
                :used="row.used"
                :pace="row.pace"
                :state="row.state"
                :label="row.account_name"
              />
              <span
                class="num flex flex-wrap justify-between gap-x-3 text-sm text-[var(--muelle-on-surface-variant)]"
              >
                <span
                  :class="{
                    'text-ink-red-7': row.state === 'over',
                    'text-ink-amber-8': row.state === 'near',
                  }"
                  >{{ leftWords(row) }}</span
                >
                <span>{{ ofWords(row) }}</span>
              </span>
            </button>
          </li>
        </ListGroup>
      </div>
    </div>

    <Fab
      v-if="board?.can_edit && rows.length"
      icon="lucide-pencil"
      :label="__('Set the budget', null, 'Planeación')"
      data-testid="btn-definir-presupuesto"
      @click="openForm('')"
    />

    <CuentaMeses
      v-if="monthsMounted"
      v-model:open="monthsOpen"
      :row="picked"
      :currency="currency"
      :can-edit="Boolean(board?.can_edit)"
      @entries="openEntries"
      @edit="editAccount"
    />
    <PresupuestoSheet
      v-if="formMounted"
      v-model:open="formOpen"
      :board="board"
      :currency="currency"
      :cost-center="formCenter"
      @saved="onSaved"
    />
  </div>
</template>

<script setup>
import { computed, defineAsyncComponent, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { toast } from 'frappe-ui'
import {
  AppBar,
  EmptyState,
  Fab,
  Field,
  FilterChips,
  ListGroup,
} from '@/components/ui'
import BarraUso from '@/components/bancos/planeacion/BarraUso.vue'
import {
  planApi,
  readFailure,
  whole,
} from '@/components/bancos/planeacion/lectura'
import {
  budgetAnswer,
  budgetRows,
  stateChips,
} from '@/components/bancos/planeacion/presupuestos'
import { useReloadOnReturn } from '@/composables/reloadOnReturn'
import { tenantCurrency } from '@/utils/tenantFormat'

const CuentaMeses = defineAsyncComponent(
  () => import('@/components/bancos/planeacion/CuentaMeses.vue'),
)
const PresupuestoSheet = defineAsyncComponent(
  () => import('@/components/bancos/planeacion/PresupuestoSheet.vue'),
)

const api = planApi('consolidacion_presupuestos')
const router = useRouter()

const TONE = {
  ok: 'text-ink-gray-9',
  warning: 'text-ink-amber-8',
  danger: 'text-ink-red-7',
}
// The whole year's bar speaks for the total: one account over is not the year over.
const WHOLE = { ok: 'within', warning: 'near', danger: 'within' }

const board = ref(null)
const failure = ref(null)
const loading = ref(false)
const company = ref('')
const year = ref('')
const center = ref('')
// the year the server opened on: any other is a filter
const ownYear = ref('')
const view = ref('')
const picked = ref(null)
const monthsMounted = ref(false)
const monthsOpen = ref(false)
const formMounted = ref(false)
const formOpen = ref(false)
const formCenter = ref('')

const currency = computed(() => board.value?.currency || tenantCurrency())
const companies = computed(() => {
  const list = board.value?.companies || []
  return list.length > 1
    ? list.map((row) => ({
        value: row.name,
        label: row.company_name || row.name,
      }))
    : []
})
const years = computed(() =>
  (board.value?.fiscal_years || []).map((row) => ({
    value: row.name,
    label: row.name,
  })),
)
const centers = computed(() => [
  { value: '', label: __('All branches', null, 'Planeación') },
  ...(board.value?.cost_centers || []).map((row) => ({
    value: row.name,
    label: row.label,
  })),
])
const hasFilters = computed(
  () => years.value.length > 1 || centers.value.length > 2,
)
const filtersOn = computed(
  () =>
    Number(Boolean(center.value)) +
    Number(
      Boolean(ownYear.value) && board.value?.fiscal_year !== ownYear.value,
    ),
)

const rows = computed(() => budgetRows(board.value?.rows))
const verdict = computed(() => budgetAnswer(rows.value, currency.value))
const chips = computed(() => stateChips(rows.value))
const shown = computed(() =>
  chips.value.some((chip) => chip.value === view.value) && view.value
    ? rows.value.filter((row) => row.state === view.value)
    : rows.value,
)

function leftWords(row) {
  const left = Number(row.available_amount) || 0
  if (row.state === 'goal')
    return left > 0
      ? __('{0} to go', [whole(left, currency.value)], 'Planeación')
      : __('Goal met', null, 'Planeación')
  return left < 0
    ? __('{0} over', [whole(-left, currency.value)], 'Planeación')
    : __('{0} left', [whole(left, currency.value)], 'Planeación')
}
function ofWords(row) {
  const plan = __(
    'of {0}',
    [whole(row.budget_amount, currency.value)],
    'Planeación',
  )
  return centers.value.length > 2 && !center.value
    ? `${row.cost_center_name}, ${plan}`
    : plan
}

function openMonths(row) {
  picked.value = row
  monthsMounted.value = true
  monthsOpen.value = true
}
function openForm(costCenter) {
  formCenter.value = costCenter || center.value
  formMounted.value = true
  formOpen.value = true
}
function editAccount(row) {
  monthsOpen.value = false
  openForm(row.cost_center)
}
function openEntries(row) {
  const params = row.drilldown?.params || {}
  router.push({
    name: 'CatalogoCuenta',
    params: { cuenta: row.account },
    query: {
      empresa: params.company || board.value.company,
      centro: params.cost_center || '',
      desde: params.from_date || '',
      hasta: params.to_date || '',
    },
  })
}
// The server may leave it as a draft: it compares, and warns or blocks only once
// accounting approves it.
function onSaved(next, draft) {
  toast.success(
    draft
      ? __(
          'Saved as a draft: it warns once accounting approves it',
          null,
          'Planeación',
        )
      : __('Budget saved', null, 'Planeación'),
  )
  if (!next) return load()
  // The answer holds one branch: a shop with several is shown them all again.
  if (centers.value.length > 2 && !center.value) return load()
  board.value = next
}

function pickCompany(next) {
  company.value = next
  center.value = ''
  view.value = ''
  load()
}
function pickYear(next) {
  year.value = next
  load()
}
function pickCenter(next) {
  center.value = next
  load()
}
function clearFilters() {
  center.value = ''
  year.value = ''
  load()
}

let turn = 0
async function load() {
  const mine = ++turn
  loading.value = true
  failure.value = null
  try {
    const answer = await api('presupuestos_vs_real', {
      company: company.value,
      fiscal_year: year.value,
      cost_center: center.value,
    })
    if (mine !== turn) return
    board.value = answer
    if (!year.value) ownYear.value = answer.fiscal_year
  } catch (error) {
    if (mine === turn) failure.value = readFailure(error)
  } finally {
    if (mine === turn) loading.value = false
  }
}
onMounted(load)
useReloadOnReturn(load, { minIntervalMs: 60000 })
</script>
