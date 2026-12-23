<template>
  <!-- Ventas › Suscripciones: who owes a renewal first, then who renews next,
       and each contract's whole job in one detail. -->
  <div
    class="relative flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-surface-base"
    data-testid="suscripciones-ventas"
  >
    <AppBar
      :title="__('Subscriptions', null, 'Ventas recurrentes')"
      :context="__('Sales', null, 'Ventas recurrentes')"
      :back="{ name: 'Ventas' }"
      :back-label="__('Back to Sales', null, 'Ventas recurrentes')"
      :scopes="companies"
      :scope="company"
      :scope-title="__('Company', null, 'Ventas recurrentes')"
      :loading="loading && !!summary"
      :searchable="contracts.length > 0"
      :search="search"
      :search-label="__('Search customer or plan', null, 'Ventas recurrentes')"
      @update:scope="setCompany"
      @update:search="(value) => (search = value)"
    >
      <template v-if="canAdd && !phone" #actions>
        <Button
          icon-left="lucide-plus"
          :label="__('New subscription', null, 'Ventas recurrentes')"
          data-nueva
          @click="openNew"
        />
      </template>
    </AppBar>
    <EmptyState
      v-if="problem && !summary"
      role="alert"
      state="error"
      :title="__('The subscriptions did not load', null, 'Ventas recurrentes')"
      :message="problem"
      :action="__('Try again', null, 'Ventas recurrentes')"
      @action="load()"
    />
    <EmptyState
      v-else-if="!summary"
      state="loading"
      :title="__('Loading subscriptions…', null, 'Ventas recurrentes')"
    />
    <EmptyState
      v-else-if="!summary.available"
      :title="
        __('Subscriptions are not available here', null, 'Ventas recurrentes')
      "
      :message="
        __(
          'Ask whoever runs your shop’s system to turn them on.',
          null,
          'Ventas recurrentes',
        )
      "
    />
    <EmptyState
      v-else-if="!contracts.length"
      :title="__('No subscriptions yet', null, 'Ventas recurrentes')"
      :message="
        __(
          'What you charge every month or every year to a customer goes here.',
          null,
          'Ventas recurrentes',
        )
      "
      :action="
        canCreate ? __('New subscription', null, 'Ventas recurrentes') : ''
      "
      @action="openNew"
    />
    <ListaDetalle
      v-else
      v-model:open="detailOpen"
      :shown="!!current"
      :title="current?.customer_name || ''"
      :subtitle="current?.plan_label || ''"
      @update:split="(value) => (split = value)"
      @closed="afterDetail"
    >
      <Cifras :items="figures" @pick="toggleView" />
      <FilterChips
        class="-mx-4"
        :model-value="view"
        :chips="viewChips"
        :label="__('Subscriptions', null, 'Ventas recurrentes')"
        @update:model-value="(value) => (view = value || '')"
      />
      <EmptyState
        v-if="!shownRows.length"
        :title="__('Nothing here', null, 'Ventas recurrentes')"
        :action="__('See all', null, 'Ventas recurrentes')"
        @action="clearView"
      />
      <ListGroup v-else tag="ul" data-testid="suscripciones-list">
        <li v-for="row in shownRows" :key="row.name">
          <ListRow
            :avatar="row.customer_name"
            :title="row.customer_name"
            :meta="formatMoney(row.amount, row.currency)"
            :selected="split && row.name === current?.name"
            :data-subscription="row.name"
            @click="select(row)"
          >
            <template #subtitle>
              <span class="block truncate">{{ row.plan_label }}</span>
              <span
                class="block whitespace-normal break-words"
                :class="row.line.danger ? 'text-ink-red-7' : ''"
                data-estado
                >{{ row.line.text }}</span
              >
            </template>
            <template #trailing>
              <span class="text-sm text-ink-gray-6">{{
                cycleWord(row.billing_cycle)
              }}</span>
            </template>
          </ListRow>
        </li>
      </ListGroup>
      <template #detail>
        <ContratoDetalle
          v-if="current"
          :contract="current"
          :can-write="canWrite && !writes.pending.has(current.name)"
          @plan="openPlan"
          @state="(action) => changeState(current, action)"
        />
      </template>
      <template v-if="current && (current.owes || resumable)" #actions>
        <Button
          v-if="current.owes"
          variant="solid"
          :label="__('Remind of the payment', null, 'Ventas recurrentes')"
          data-avisar
          @click="openReminder"
        />
        <Button
          v-else-if="resumable"
          variant="solid"
          :label="__('Resume charges', null, 'Ventas recurrentes')"
          data-reanudar
          @click="changeState(current, 'resume')"
        />
      </template>
    </ListaDetalle>
    <Fab
      v-if="canAdd && phone"
      :label="__('New subscription', null, 'Ventas recurrentes')"
      data-nueva
      @click="openNew"
    />
    <NuevaSuscripcionSheet
      v-if="used.create"
      v-model:open="createOpen"
      :plans="plans"
      :today="today"
      :problem="createProblem"
      @create="create"
    />
    <CambioPlanSheet
      v-if="used.plan"
      v-model:open="planOpen"
      :contract="acting"
      :plans="plans"
      :today="today"
      @confirm="changePlan"
    />
    <AvisoSheet
      v-if="used.reminder"
      v-model:open="reminderOpen"
      :contract="acting"
    />
  </div>
</template>
<script setup>
import { computed, defineAsyncComponent, onMounted, reactive, ref } from 'vue'
import { call, toast } from 'frappe-ui'
import {
  AppBar,
  Button,
  EmptyState,
  Fab,
  FilterChips,
  ListGroup,
  ListRow,
} from '@/components/ui'
import Cifras from '@/components/ventas/recurrentes/Cifras.vue'
import ContratoDetalle from '@/components/ventas/recurrentes/ContratoDetalle.vue'
import ListaDetalle from '@/components/ventas/recurrentes/ListaDetalle.vue'
import {
  VISTAS,
  chips,
  contratos,
  kept,
  cycleWord,
  stateLine,
} from '@/components/ventas/recurrentes/suscripciones'
import { useLiveList } from '@/composables/liveList'
import { isMobile as phone } from '@/composables/breakpoint'
import { useTapWrites } from '@/composables/useTapWrites'
import { formatMoney } from '@/utils/display'
import { errorText, isDenied } from '@/utils/errorText'
import { formatCurrencyCompact } from '@/utils/tenantFormat'
import { matchTokens } from '@/vendor/muelle-shell/contracts'

const sheet = (load) => defineAsyncComponent(load)
const NuevaSuscripcionSheet = sheet(
  () => import('@/components/ventas/recurrentes/NuevaSuscripcionSheet.vue'),
)
const CambioPlanSheet = sheet(
  () => import('@/components/ventas/recurrentes/CambioPlanSheet.vue'),
)
const AvisoSheet = sheet(
  () => import('@/components/ventas/recurrentes/AvisoSheet.vue'),
)

const API = 'doco.workspaces.suscripciones_ventas.'

// Coming back paints what was read last while the page reads again.
const summary = ref(kept.summary)
const unpaid = ref(kept.unpaid)
const loading = ref(false)
const problem = ref('')
const company = ref(kept.summary?.company || '')
const view = ref('')
const search = ref('')
const split = ref(false)
const picked = ref('')
const detailOpen = ref(false)

const companies = computed(() => {
  const list = summary.value?.companies || []
  return list.length > 1 ? list : []
})
const plans = computed(() => summary.value?.plans || [])
const metrics = computed(() => summary.value?.metrics || {})
const currency = computed(() => summary.value?.currency || '')
const today = computed(() => metrics.value.as_of_date || '')
const canCreate = computed(() =>
  Boolean(summary.value?.permissions?.can_create),
)
const canAdd = computed(
  () =>
    canCreate.value && summary.value?.available && contracts.value.length > 0,
)
const canWrite = computed(() => Boolean(summary.value?.permissions?.can_write))

const contracts = computed(() =>
  contratos(summary.value?.subscriptions, unpaid.value).map((row) => ({
    ...row,
    line: stateLine(row, currency.value),
  })),
)
const viewChips = computed(() => chips(contracts.value, view.value))
const shownRows = computed(() =>
  contracts.value.filter(
    (row) =>
      VISTAS[view.value](row) &&
      matchTokens(
        search.value,
        row.customer_name,
        row.customer,
        row.plan_label,
        row.name,
      ),
  ),
)
const current = computed(
  () =>
    contracts.value.find((row) => row.name === picked.value) ||
    (split.value ? shownRows.value[0] : null) ||
    null,
)
const resumable = computed(
  () =>
    canWrite.value &&
    current.value?.can_resume &&
    !writes.pending.has(current.value.name),
)

const figures = computed(() => {
  const owed = contracts.value.reduce((sum, row) => sum + row.owed, 0)
  const short = (value) => formatCurrencyCompact(value, currency.value)
  const out = [
    {
      key: 'mes',
      label: __('A month', null, 'Ventas recurrentes'),
      value: short(metrics.value.mrr),
    },
    {
      key: 'anio',
      label: __('A year', null, 'Ventas recurrentes'),
      value: short(metrics.value.arr),
    },
  ]
  const owing = contracts.value.some((row) => row.owes)
  out.push(
    owing || view.value === 'deben'
      ? {
          key: 'deben',
          label: __('They owe you', null, 'Ventas recurrentes'),
          value: short(owed),
          tone: 'danger',
          pressed: view.value === 'deben',
        }
      : {
          key: 'renuevan',
          label: __('Next 30 days', null, 'Ventas recurrentes'),
          value: short(metrics.value.renewal_30d_revenue),
          pressed: view.value === 'renuevan',
        },
  )
  return out
})
function toggleView(key) {
  view.value = view.value === key ? '' : key
}
function clearView() {
  view.value = ''
  search.value = ''
}
function select(row) {
  picked.value = row.name
  detailOpen.value = true
}

let ticket = 0
async function load({ quiet = false } = {}) {
  const mine = ++ticket
  const from = writes.readFrom()
  loading.value = !quiet
  if (!quiet) problem.value = ''
  const args = company.value ? { company: company.value } : {}
  // What is owed fills in on its own: the contracts never wait for it.
  call(`${API}cobros_renovacion_fallidos`, args)
    .then((got) => {
      if (mine === ticket) kept.unpaid = unpaid.value = got?.items || []
    })
    .catch(() => {})
  try {
    const got = await call(`${API}resumen_suscripciones_ventas`, args)
    if (mine !== ticket || !writes.isFresh(from)) return
    kept.summary = summary.value = got
    company.value = got?.company || company.value
  } catch (error) {
    if (mine !== ticket) return
    // Who may no longer see it keeps nothing of it on screen.
    if (isDenied(error)) kept.summary = summary.value = null
    else if (quiet) return
    problem.value = errorText(
      error,
      __('The server did not answer.', null, 'Ventas recurrentes'),
    )
    if (summary.value) toast.error(problem.value)
  } finally {
    if (mine === ticket) loading.value = false
  }
}
function setCompany(value) {
  if (!value || value === company.value) return
  company.value = value
  picked.value = ''
  load()
}

const writes = useTapWrites({ settle: () => load({ quiet: true }) })
useLiveList(
  () => (summary.value?.available ? ['Subscription', 'Sales Invoice'] : ''),
  () => load({ quiet: true }),
)

function patch(name, change) {
  summary.value = {
    ...summary.value,
    subscriptions: summary.value.subscriptions.map((sub) =>
      sub.name === name ? { ...sub, ...change } : sub,
    ),
  }
}
// The contract changes at the tap; a refusal puts it back and says why.
function write(row, change, args, { done, failed }) {
  const before = summary.value.subscriptions.find(
    (sub) => sub.name === row.name,
  )
  patch(row.name, change)
  writes.pending.add(row.name)
  toast.success(done)
  writes.run(async () => {
    try {
      await call(`${API}cambiar_estado_suscripcion`, {
        name: row.name,
        request_id: writes.requestId(),
        ...args,
      })
    } catch (error) {
      patch(row.name, before)
      toast.error(errorText(error, failed))
    } finally {
      writes.pending.delete(row.name)
    }
  })
}
function changeState(row, action) {
  const name = row.customer_name
  const failed = __(
    '{0}: nothing changed. Try again.',
    [name],
    'Ventas recurrentes',
  )
  if (action === 'pause')
    write(
      row,
      {
        status_key: 'paused',
        status_label: __('Paused', null, 'Ventas recurrentes'),
        can_pause: false,
        can_resume: true,
        renewing_soon: false,
      },
      { action },
      { done: __('{0} is paused', [name], 'Ventas recurrentes'), failed },
    )
  else if (action === 'resume')
    write(
      row,
      {
        status_key: 'active',
        status_label: __('Active', null, 'Ventas recurrentes'),
        can_pause: true,
        can_resume: false,
      },
      { action },
      {
        done: __('{0} is charged again', [name], 'Ventas recurrentes'),
        failed,
      },
    )
  else
    write(
      row,
      {
        status_key: 'cancelled',
        status_label: __('It was cancelled', null, 'Ventas recurrentes'),
        can_pause: false,
        can_resume: false,
        can_cancel: false,
        can_upgrade: false,
        renewing_soon: false,
      },
      { action: 'cancel' },
      {
        done: __('{0}: subscription cancelled', [name], 'Ventas recurrentes'),
        failed,
      },
    )
}

// A sheet mounts on its first open; on a page without the pane it takes the detail's place.
const used = reactive({ create: false, plan: false, reminder: false })
const acting = ref(null)
const createOpen = ref(false)
const planOpen = ref(false)
const reminderOpen = ref(false)
const createProblem = ref('')
function openNew() {
  createProblem.value = ''
  used.create = true
  createOpen.value = true
}
// The next sheet waits for the detail's to be gone: two at once share one back step.
let next = null
function afterDetail() {
  next?.()
  next = null
}
function openAfterDetail(name, shown) {
  acting.value = current.value
  used[name] = true
  next = () => (shown.value = true)
  if (detailOpen.value && !split.value) detailOpen.value = false
  else afterDetail()
}
const openPlan = () => openAfterDetail('plan', planOpen)
const openReminder = () => openAfterDetail('reminder', reminderOpen)
function changePlan(plan) {
  const row = acting.value
  planOpen.value = false
  write(
    row,
    {
      plan: plan.name,
      plan_label: plan.plan_name,
      amount: plan.cost,
      billing_cycle: plan.billing_cycle,
    },
    { action: 'upgrade', new_plan: plan.name },
    {
      done: __(
        '{0} is now on {1}',
        [row.customer_name, plan.plan_name],
        'Ventas recurrentes',
      ),
      failed: __(
        '{0} keeps its plan. Try again.',
        [row.customer_name],
        'Ventas recurrentes',
      ),
    },
  )
}
// The same form sent again after a lost answer carries the same id.
let sent = { key: '', id: '' }
function create(form) {
  const args = {
    company: company.value,
    customer: form.customer,
    plan: form.plan,
    start_date: form.start_date || today.value,
    billing_cycle:
      plans.value.find((plan) => plan.name === form.plan)?.billing_cycle ||
      'monthly',
  }
  const key = JSON.stringify(args)
  if (sent.key !== key) sent = { key, id: writes.requestId() }
  createOpen.value = false
  createProblem.value = ''
  const saving = toast.success(
    __('Creating the subscription…', null, 'Ventas recurrentes'),
  )
  writes.run(async () => {
    try {
      const got = await call(`${API}crear_suscripcion_cliente`, {
        ...args,
        request_id: sent.id,
      })
      sent = { key: '', id: '' }
      picked.value = got?.name || ''
      toast.dismiss(saving)
      toast.success(
        got?.message || __('Subscription created', null, 'Ventas recurrentes'),
      )
    } catch (error) {
      toast.dismiss(saving)
      createProblem.value = errorText(
        error,
        __('It was not created. Try again.', null, 'Ventas recurrentes'),
      )
      createOpen.value = true
    }
  })
}

onMounted(() => load())
</script>
