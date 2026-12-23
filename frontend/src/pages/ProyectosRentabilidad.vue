<template>
  <!-- Proyectos › Rentabilidad: the hours nobody has invoiced first, then the
       projects that lose money, and each one's sums in one detail. -->
  <div
    class="relative flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-surface-base"
    data-proyectos-rentabilidad
  >
    <AppBar
      :title="__('Hours and margin', null, 'Ventas recurrentes')"
      :context="__('Projects', null, 'Ventas recurrentes')"
      :back="{ name: 'Proyectos' }"
      :back-label="__('Back to Projects', null, 'Ventas recurrentes')"
      :loading="loading && !!data"
      :searchable="projects.length > 0"
      :search="search"
      :search-label="
        __('Search project or customer', null, 'Ventas recurrentes')
      "
      @update:search="(value) => (search = value)"
    >
      <template v-if="canAdd && !phone" #actions>
        <Button
          icon-left="lucide-clock"
          :label="__('Log hours', null, 'Ventas recurrentes')"
          data-nueva
          @click="openHours(null)"
        />
      </template>
    </AppBar>
    <EmptyState
      v-if="problem && !data"
      role="alert"
      state="error"
      :title="__('The projects did not load', null, 'Ventas recurrentes')"
      :message="problem"
      :action="__('Try again', null, 'Ventas recurrentes')"
      @action="load()"
    />
    <EmptyState
      v-else-if="!data"
      state="loading"
      :title="__('Loading projects…', null, 'Ventas recurrentes')"
    />
    <EmptyState
      v-else-if="!projects.length"
      :title="__('No projects yet', null, 'Ventas recurrentes')"
      :message="
        __(
          'A job with hours, costs and invoices of its own goes here.',
          null,
          'Ventas recurrentes',
        )
      "
      :action="__('Go to Projects', null, 'Ventas recurrentes')"
      @action="router.push({ name: 'Proyectos' })"
    />
    <ListaDetalle
      v-else
      v-model:open="detailOpen"
      :shown="!!current"
      :title="current?.project_name || ''"
      :subtitle="current?.customer || ''"
      @update:split="(value) => (split = value)"
      @closed="afterDetail"
    >
      <Cifras :items="figures" @pick="toggleView" />
      <FilterChips
        class="-mx-4"
        :model-value="view"
        :chips="viewChips"
        :label="__('Projects', null, 'Ventas recurrentes')"
        @update:model-value="(value) => (view = value || '')"
      />
      <EmptyState
        v-if="!shownRows.length"
        :title="__('Nothing here', null, 'Ventas recurrentes')"
        :action="__('See all', null, 'Ventas recurrentes')"
        @action="clearView"
      />
      <ListGroup v-else tag="ul" data-rentabilidad-list>
        <li v-for="row in shownRows" :key="row.name">
          <ListRow
            :title="row.project_name"
            :meta="margin(row)"
            :meta-tone="row.gross_margin_pct < 0 ? 'danger' : ''"
            :selected="split && row.name === current?.name"
            :data-project="row.name"
            @click="select(row)"
          >
            <template #subtitle>
              <span v-if="row.customer" class="block truncate">{{
                row.customer
              }}</span>
              <span
                class="block whitespace-normal break-words"
                :class="INK[row.line.tone] || ''"
                data-estado
                >{{ row.line.text }}</span
              >
              <span
                v-if="
                  row.unbilled_hours > 0 && row.budget_utilization_pct > 100
                "
                class="block"
                :class="INK.danger"
                data-excedido
                >{{
                  __(
                    '{0} of its budget spent',
                    [percent(row.budget_utilization_pct)],
                    'Ventas recurrentes',
                  )
                }}</span
              >
            </template>
            <template v-if="margin(row)" #trailing>
              <span class="text-sm text-ink-gray-6">{{
                __('margin', null, 'Ventas recurrentes')
              }}</span>
            </template>
          </ListRow>
        </li>
      </ListGroup>
      <template #detail>
        <ProyectoDetalle
          v-if="current"
          :project="current"
          :currency="currency"
          :can-log="!!data.can_log_hours"
          @hours="openHours(current)"
        />
      </template>
      <template v-if="current?.unbilled_hours > 0" #actions>
        <Button
          v-if="data.can_create_invoice && current.customer"
          variant="solid"
          :label="
            __(
              'Draft the invoice for {0}',
              [formatMoney(current.unbilled_amount, currency)],
              'Ventas recurrentes',
            )
          "
          :loading="invoicing === current.name"
          :disabled="!!invoicing"
          data-facturar
          @click="invoice(current)"
        />
        <p
          v-else-if="data.can_create_invoice"
          class="text-sm text-ink-gray-7"
          data-sin-cliente
        >
          {{
            __(
              'Give the project a customer to invoice its hours.',
              null,
              'Ventas recurrentes',
            )
          }}
        </p>
      </template>
    </ListaDetalle>
    <Fab
      v-if="canAdd && phone"
      :label="__('Log hours', null, 'Ventas recurrentes')"
      icon="lucide-clock"
      data-nueva
      @click="openHours(null)"
    />
    <HorasSheet
      v-if="hoursUsed"
      v-model:open="hoursOpen"
      :project="target"
      :projects="choosing ? openProjects : []"
      :activities="data?.activity_types || []"
      :currency="currency"
      :today="data?.today || ''"
      :costs="data?.cost_visible !== false"
      :problem="hoursProblem"
      @project="(name) => (targetName = name)"
      @save="saveHours"
    />
  </div>
</template>
<script setup>
import { computed, defineAsyncComponent, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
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
import ListaDetalle from '@/components/ventas/recurrentes/ListaDetalle.vue'
import ProyectoDetalle from '@/components/ventas/recurrentes/ProyectoDetalle.vue'
import {
  INK,
  VISTAS,
  chips,
  hours,
  kept,
  moved,
  ordered,
  percent,
  stateLine,
} from '@/components/ventas/recurrentes/proyectos'
import { isMobile as phone } from '@/composables/breakpoint'
import { useLiveList } from '@/composables/liveList'
import { shellBoot } from '@/composables/muelleShell'
import { useTapWrites } from '@/composables/useTapWrites'
import { documentRoute } from '@/documentos/registry'
import { formatMoney } from '@/utils/display'
import { errorText, isDenied } from '@/utils/errorText'
import { formatCurrencyCompact } from '@/utils/tenantFormat'
import { matchTokens } from '@/vendor/muelle-shell/contracts'

const HorasSheet = defineAsyncComponent(
  () => import('@/components/ventas/recurrentes/HorasSheet.vue'),
)

const API = 'doco.workspaces.proyectos_rentabilidad.'
const route = useRoute()
const router = useRouter()

const data = ref(kept.data)
const loading = ref(false)
const problem = ref('')
const view = ref('')
const search = ref('')
const split = ref(false)
const picked = ref('')
const detailOpen = ref(false)

const currency = computed(() => data.value?.currency || '')
const projects = computed(() =>
  ordered(data.value?.projects).map((row) => ({
    ...row,
    line: stateLine(row, currency.value),
  })),
)
const openProjects = computed(() =>
  projects.value
    .filter((row) => row.status !== 'Cancelled')
    .map((row) => ({ value: row.name, label: row.project_name })),
)
const canAdd = computed(
  () => Boolean(data.value?.can_log_hours) && openProjects.value.length > 0,
)
const viewChips = computed(() => chips(projects.value, view.value))
const shownRows = computed(() =>
  projects.value.filter(
    (row) =>
      VISTAS[view.value](row) &&
      matchTokens(search.value, row.project_name, row.customer, row.name),
  ),
)
const current = computed(
  () =>
    projects.value.find((row) => row.name === picked.value) ||
    (split.value ? shownRows.value[0] : null) ||
    null,
)
// A project with nothing invoiced has no margin to show, not one of 0 %.
const margin = (row) =>
  row.billed_revenue > 0 && row.gross_margin_pct !== undefined
    ? percent(row.gross_margin_pct)
    : ''

const figures = computed(() => {
  const k = data.value?.kpis || {}
  const short = (value) => formatCurrencyCompact(value, currency.value)
  const out = [
    {
      key: 'facturar',
      label: __(
        'To invoice, {0}',
        [hours(k.unbilled_hours)],
        'Ventas recurrentes',
      ),
      value: short(k.unbilled_amount),
      tone: k.unbilled_amount > 0 ? 'warning' : 'neutral',
      pressed: view.value === 'facturar',
    },
    {
      key: 'facturado',
      label: __('Invoiced', null, 'Ventas recurrentes'),
      value: short(k.billed_revenue),
    },
  ]
  if (k.average_margin_pct !== undefined)
    out.push({
      key: 'margen',
      label: __('Margin', null, 'Ventas recurrentes'),
      value: k.billed_revenue ? percent(k.average_margin_pct) : '—',
      tone: k.average_margin_pct < 0 ? 'danger' : 'neutral',
    })
  return projects.value.some(moved) ? out : out.slice(0, 2)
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
  try {
    const got = await call(
      `${API}resumen_proyectos`,
      route.query.company ? { company: String(route.query.company) } : {},
    )
    if (mine !== ticket || !writes.isFresh(from)) return
    kept.data = data.value = got
  } catch (error) {
    if (mine !== ticket) return
    // Who may no longer see it keeps nothing of it on screen.
    if (isDenied(error)) kept.data = data.value = null
    else if (quiet) return
    problem.value = errorText(
      error,
      __('The server did not answer.', null, 'Ventas recurrentes'),
    )
    if (data.value) toast.error(problem.value)
  } finally {
    if (mine === ticket) loading.value = false
  }
}
const writes = useTapWrites({ settle: () => load({ quiet: true }) })
useLiveList(
  () => (data.value ? ['Timesheet', 'Project', 'Sales Invoice'] : ''),
  () => load({ quiet: true }),
)

const hoursUsed = ref(false)
const hoursOpen = ref(false)
const hoursProblem = ref('')
const choosing = ref(false)
const targetName = ref('')
const target = computed(
  () => projects.value.find((row) => row.name === targetName.value) || null,
)
// The hours sheet waits for the detail's to be gone: two at once share one back step.
let next = null
function afterDetail() {
  next?.()
  next = null
}
function openHours(project) {
  hoursProblem.value = ''
  choosing.value = !project
  targetName.value = project?.name || openProjects.value[0]?.value || ''
  hoursUsed.value = true
  next = () => (hoursOpen.value = true)
  if (detailOpen.value && !split.value) detailOpen.value = false
  else afterDetail()
}
// The same hours sent again after a lost answer carry the same id.
let sent = { key: '', id: '' }
function saveHours(form) {
  const project = target.value
  const args = { project: project.name, ...form }
  const key = JSON.stringify(args)
  if (sent.key !== key) sent = { key, id: writes.requestId() }
  hoursOpen.value = false
  hoursProblem.value = ''
  toast.success(
    __(
      '{0} logged on {1}',
      [hours(form.hours), project.project_name],
      'Ventas recurrentes',
    ),
  )
  writes.run(async () => {
    try {
      await call(`${API}registrar_horas`, { ...args, request_id: sent.id })
      sent = { key: '', id: '' }
    } catch (error) {
      hoursProblem.value = errorText(
        error,
        __('The hours were not saved. Try again.', null, 'Ventas recurrentes'),
      )
      targetName.value = project.name
      hoursOpen.value = true
    }
  })
}

const invoicing = ref('')
async function invoice(project) {
  if (invoicing.value) return
  invoicing.value = project.name
  try {
    const got = await call(`${API}facturar_horas_borrador`, {
      project: project.name,
      company: data.value?.company || undefined,
      request_id: writes.requestId(),
    })
    const to = documentRoute('Sales Invoice', got?.sales_invoice, {
      boot: shellBoot.value,
    })
    toast.success(
      __(
        'Draft ready: check it before you issue it',
        null,
        'Ventas recurrentes',
      ),
      {
        action: to
          ? {
              label: __('See the draft', null, 'Ventas recurrentes'),
              onClick: () => router.push(to),
            }
          : undefined,
      },
    )
    load({ quiet: true })
  } catch (error) {
    toast.error(
      errorText(
        error,
        __(
          'The invoice was not drafted. Try again.',
          null,
          'Ventas recurrentes',
        ),
      ),
    )
  } finally {
    invoicing.value = ''
  }
}

onMounted(() => load())
</script>
