<template>
  <div
    class="scb min-h-0 flex-1 overflow-y-auto bg-surface-base p-3 sm:p-5"
    data-testid="deal-overview"
  >
    <div class="mx-auto flex max-w-5xl flex-col gap-4">
      <div
        v-if="record.loading && !record.data"
        role="status"
        class="flex flex-col gap-2"
      >
        <span class="sr-only">{{ __('Cargando resumen…') }}</span>
        <span class="skel block h-24 rounded-7" />
        <span class="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <span v-for="i in 4" :key="i" class="skel block h-20 rounded-7" />
        </span>
        <span class="skel block h-40 rounded-7" />
      </div>
      <div
        v-else-if="record.error"
        role="alert"
        class="flex flex-wrap items-center gap-3 rounded-7 bg-surface-gray-1 p-4 text-sm text-ink-red-8"
      >
        <span class="min-w-0 flex-1">{{
          __('No se pudo cargar el trato.')
        }}</span>
        <Button variant="subtle" :label="__('Reintentar')" @click="refresh()" />
      </div>
      <template v-else-if="record.data">
        <!-- what comes next, with its action lit -->
        <section
          class="flex flex-col gap-3 rounded-7 bg-surface-gray-1 p-4 md:flex-row md:items-center"
          :aria-label="__('Próximo seguimiento')"
        >
          <div class="flex min-w-0 flex-1 items-center gap-3">
            <span
              class="flex size-11 flex-none items-center justify-center rounded-full"
              :class="
                doc.next_activity_task
                  ? 'bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)]'
                  : 'bg-surface-gray-3 text-ink-gray-6'
              "
              aria-hidden="true"
            >
              <span
                :class="[
                  doc.next_activity_task
                    ? 'lucide-calendar-check'
                    : closed
                      ? 'lucide-check'
                      : 'lucide-calendar-plus',
                  'size-5',
                ]"
              />
            </span>
            <div class="min-w-0">
              <p class="text-xs text-ink-gray-6">
                {{ __('Próximo seguimiento') }}
              </p>
              <p
                class="break-words text-base font-semibold leading-snug text-ink-gray-9"
              >
                {{
                  doc.next_activity_title ||
                  (closed
                    ? __('Trato cerrado')
                    : __('Sin seguimiento programado'))
                }}
              </p>
              <NextActivityChip
                v-if="doc.next_activity_task"
                class="mt-1"
                :at="doc.next_activity_at || ''"
                :type="doc.next_activity_type || ''"
                :empty-label="__('Pendiente sin fecha')"
              />
            </div>
          </div>
          <div class="flex flex-wrap gap-2">
            <button
              v-if="doc.next_activity_task"
              type="button"
              :class="tonal"
              aria-keyshortcuts="h"
              @click="completeTask"
            >
              {{ __('Marcar como hecha') }}
              <kbd class="ml-1 hidden text-xs font-normal md:inline">H</kbd>
            </button>
            <button
              v-if="!closed"
              type="button"
              :class="tonal"
              aria-keyshortcuts="p"
              @click="snooze"
            >
              {{ __('Snooze one day') }}
              <kbd class="ml-1 hidden text-xs font-normal md:inline">P</kbd>
            </button>
            <button
              type="button"
              class="press inline-flex min-h-11 items-center rounded-full bg-[var(--muelle-accent)] px-4 text-sm font-medium text-[var(--muelle-accent-ink)] sm:min-h-9"
              aria-keyshortcuts="n"
              @click="schedule"
            >
              {{
                doc.next_activity_task
                  ? __('Editar seguimiento')
                  : __('Programar seguimiento')
              }}
              <!-- On the filled accent the hint keeps the label's full ink:
                   faded, it read 3.3:1 on a coloured shop's dark accent. -->
              <kbd class="ml-1 hidden text-xs font-normal md:inline">N</kbd>
            </button>
          </div>
        </section>

        <DocumentChainStrip v-if="name" doctype="CRM Deal" :name="name" />

        <!-- The deal in four facts, each the way to change it: the value comes
             from its quote, the date opens the calendar, the stage its list. -->
        <div class="grid grid-cols-2 gap-2 sm:grid-cols-4" data-deal-facts>
          <button
            type="button"
            :class="fact"
            :title="
              value.outlier
                ? __(
                    'Unusually large amount: left out of totals and averages. Check the value.',
                  )
                : __('Preparar cotización')
            "
            data-fact="valor"
            @click="$emit('navigate', 'items')"
          >
            <!-- metric contract v2: the same value as the list, board and totals -->
            <span :class="factLabel">{{ __('Valor') }}</span>
            <span
              class="num text-lg font-semibold leading-tight"
              :class="value.outlier ? 'text-ink-amber-9' : 'text-ink-gray-9'"
            >
              {{
                value.amount
                  ? formatMoney(value.amount, value.currency)
                  : __('Sin estimar')
              }}<span v-if="value.outlier"> ⚠</span>
            </span>
            <span v-if="value.weighted" class="num text-xs text-ink-gray-6">
              {{ __('Pronóstico ponderado') }}
              {{ formatMoney(value.weighted, value.currency) }}
            </span>
          </button>
          <label :class="[fact, 'relative cursor-pointer']" data-fact="cierre">
            <span :class="factLabel">{{ __('Cierre previsto') }}</span>
            <span class="text-base font-semibold leading-tight text-ink-gray-9">
              {{ dateLabel(doc.expected_closure_date) }}
            </span>
            <!-- the phone's own calendar, over the whole tile -->
            <input
              type="date"
              class="absolute inset-0 size-full cursor-pointer opacity-0"
              :value="doc.expected_closure_date || ''"
              :aria-label="__('Cierre previsto')"
              @click="$event.target.showPicker?.()"
              @change="saveClosing($event.target.value)"
            />
          </label>
          <button
            type="button"
            :class="fact"
            :title="__('Ver trato y contacto')"
            data-fact="responsable"
            @click="openContext"
          >
            <span :class="factLabel">{{ __('Responsable del trato') }}</span>
            <span
              class="break-words text-base font-semibold leading-tight text-ink-gray-9"
            >
              {{
                getUser(doc.deal_owner)?.full_name ||
                ownerWord(doc.deal_owner) ||
                __('Sin asignar')
              }}
            </span>
          </button>
          <component
            :is="stageChoices.length ? Dropdown : 'div'"
            :options="stageOptions"
          >
            <button
              type="button"
              :class="[fact, 'w-full']"
              :disabled="!stageChoices.length"
              :title="__('Cambiar etapa')"
              data-fact="etapa"
            >
              <span :class="factLabel">{{ __('Etapa comercial') }}</span>
              <span
                class="flex items-center gap-1 text-base font-semibold leading-tight text-ink-gray-9"
              >
                <span class="min-w-0 break-words">{{
                  stageLabel(doc.status) || '—'
                }}</span>
                <span
                  v-if="stageChoices.length"
                  class="lucide-chevron-down size-4 flex-none text-ink-gray-6"
                  aria-hidden="true"
                />
              </span>
            </button>
          </component>
        </div>

        <div class="grid items-start gap-4 lg:grid-cols-2">
          <section
            v-if="hasTaller"
            class="min-w-0"
            :aria-label="__('Trabajo de reparación')"
          >
            <ListGroup tag="ul">
              <li v-if="repairs.loading && !repairs.data" role="status">
                <span class="sr-only">{{ __('Cargando órdenes…') }}</span>
                <span class="skel m-4 block h-8 rounded-4" />
              </li>
              <li
                v-else-if="repairs.error"
                role="alert"
                class="flex items-center gap-2 px-4 py-2 text-sm text-ink-red-8"
              >
                <span class="min-w-0 flex-1">{{
                  __('No se pudieron cargar las órdenes.')
                }}</span>
                <Button
                  variant="ghost"
                  :label="__('Reintentar')"
                  @click="loadDealRepairs(name, { force: true })"
                />
              </li>
              <template v-else>
                <li v-for="ro in repairs.data || []" :key="ro.name">
                  <ListRow
                    icon="lucide-wrench"
                    strong
                    :title="ro.device_model || ro.name"
                    :subtitle="repairMoneyLine(ro)"
                    :subtitle-lines="2"
                    :href="orderHref(ro.name)"
                  >
                    <template #trailing>
                      <StatusChip
                        :label="__(ro.status)"
                        :tone="repairTone(ro.status)"
                      />
                      <!-- the folio stays for desk lookups -->
                      <span
                        class="num hidden text-xs text-ink-gray-6 md:block"
                        >{{ ro.name }}</span
                      >
                    </template>
                  </ListRow>
                </li>
              </template>
              <li>
                <ListRow
                  :icon="
                    repairs.data?.length
                      ? 'lucide-list-checks'
                      : 'lucide-wrench'
                  "
                  :title="
                    repairs.data?.length
                      ? __('Gestionar reparaciones')
                      : __('Recibir un equipo')
                  "
                  @click="$emit('navigate', 'repair')"
                >
                  <template #trailing>
                    <span
                      class="lucide-chevron-right size-5 text-ink-gray-6"
                      aria-hidden="true"
                    />
                  </template>
                </ListRow>
              </li>
            </ListGroup>
          </section>
          <section class="min-w-0" :aria-label="__('Documentos y cobros')">
            <div
              v-if="salesDocsEnabled"
              class="overflow-hidden rounded-7 bg-surface-gray-1"
            >
              <DealCommercialDocs :deal="name" payment-link />
            </div>
            <ListGroup>
              <ListRow
                v-if="salesDocsEnabled"
                class="mt-2"
                icon="lucide-receipt"
                :title="__('Preparar cotización')"
                @click="$emit('navigate', 'items')"
              >
                <template #trailing>
                  <span
                    class="lucide-chevron-right size-5 text-ink-gray-6"
                    aria-hidden="true"
                  />
                </template>
              </ListRow>
              <ListRow
                v-else
                icon="lucide-package"
                :title="__('Artículos')"
                :subtitle="
                  __('Los documentos de venta no están habilitados aquí.')
                "
                :subtitle-lines="2"
                @click="$emit('navigate', 'items')"
              />
            </ListGroup>
          </section>
        </div>
        <!-- Shell F14c: the deal's pendientes (everyone's this worker reads) and
             the projects they belong to, with the door to start one here. -->
        <section class="min-w-0 space-y-2" data-deal-pendientes>
          <RecordPendientes
            reference-type="CRM Deal"
            :reference-name="name"
            :reference-label="dealLabel"
            :return-label="__('the deal')"
          />
          <RecordProyectos
            reference-type="CRM Deal"
            :reference-name="name"
            :reference-label="dealLabel"
            :return-label="__('the deal')"
          />
        </section>
        <div class="overflow-hidden rounded-7 bg-surface-gray-1">
          <DealConversations :doctype="'CRM Deal'" :name="name" />
        </div>
      </template>
    </div>
  </div>
</template>

<script setup>
import { computed, defineAsyncComponent, onMounted, watch } from 'vue'
import { Button, Dropdown, call, createResource, toast } from 'frappe-ui'
import { ListGroup, ListRow, StatusChip } from '@/components/ui'
import { errorText } from '@/utils/errorText'
import { DEAL_OVERVIEW_FIELDS, pageRead } from '@/utils/recordPage'
import { usersStore } from '@/stores/users'
import { statusesStore } from '@/stores/statuses'
import {
  nextStepChanged,
  openNextStep,
  snoozeNextStep,
} from '@/composables/useNextStep'
import {
  hasTaller,
  salesDocsEnabled,
  dealSaved,
  dealWrites,
  reloadQueueOnBandeja,
  shownStage,
  stageChoices,
  requestStage,
  openContext,
} from '@/composables/inbox'
import { ensureSalesSummary, reloadSalesSummary } from '@/composables/salesDocs'
import { dealRepairs, loadDealRepairs } from '@/composables/dealRepairs'
import { formatMoney } from '@/composables/crmFormat'
import { useReloadOnReturn } from '@/composables/reloadOnReturn'
import NextActivityChip from '@/components/doco/NextActivityChip.vue'
const DocumentChainStrip = defineAsyncComponent(
  () => import('@/components/common/DocumentChainStrip.vue'),
)
import { repairOrderHref, repairTone } from '@/utils/repairOrders'
import { stageLabel } from '@/utils/stageLabel'
import DealConversations from './DealConversations.vue'
import DealCommercialDocs from '@/components/ventas/DealCommercialDocs.vue'
import { tenantLocale } from '@/utils/tenantFormat'
// The deal's pendientes and projects load after the overview paints.
const RecordPendientes = defineAsyncComponent(
  () => import('@/components/pendientes/RecordPendientes.vue'),
)
const RecordProyectos = defineAsyncComponent(
  () => import('@/components/proyectos/RecordProyectos.vue'),
)

const props = defineProps({ name: { type: String, required: true } })
defineEmits(['navigate'])
// Bound to this Deal: the inbox URL can still name a Deal selected earlier.
const orderHref = (name) =>
  repairOrderHref(
    name,
    props.name,
    `${window.location.pathname}${window.location.search}`,
  )
// The kit's shapes for this page: a tonal pill, and a fact that is pressed.
const tonal =
  'press inline-flex min-h-11 items-center rounded-full bg-surface-gray-3 px-4 text-sm font-medium text-ink-gray-9 sm:min-h-9'
const fact =
  'press flex min-h-[4.75rem] min-w-0 flex-col items-start justify-center gap-0.5 rounded-7 bg-surface-gray-1 px-4 py-2.5 text-left'
const factLabel = 'text-xs text-ink-gray-6'
const { getUser } = usersStore(),
  stages = statusesStore()
// Someone the users list does not know: their name before the «@», never the
// e-mail itself (the shell never shows a login).
function ownerWord(owner) {
  return owner ? String(owner).split('@')[0] : ''
}
const record = createResource({
  url: 'frappe.client.get_value',
  params: {
    doctype: 'CRM Deal',
    filters: props.name,
    fieldname: DEAL_OVERVIEW_FIELDS,
  },
})
// Shared with the deal header's chips (composables/dealRepairs): one read per deal.
const repairs = computed(() => dealRepairs(props.name))
const amounts = createResource({
  url: 'crm.pipeline.api.get_deal_amounts',
  params: { names: [props.name] },
  onError: () => {},
})
// a stage picked and not answered yet shows over what was read
const doc = computed(() => {
  const data = record.data || {}
  const status = shownStage('CRM Deal', props.name, data.status)
  return status === data.status ? data : { ...data, status }
})
// The deal in words, for the pendiente and project it hands off (never its ID alone).
const dealLabel = computed(() => doc.value.deal_name || props.name)
// The contract's value; before it answers (or if it cannot), the deal's own
// expected amount, so the card never goes blank.
const value = computed(() => {
  const a = amounts.data?.deals?.[props.name]
  if (!a)
    return {
      amount: Number(doc.value.expected_deal_value) || 0,
      currency: doc.value.currency,
    }
  return {
    amount: Number(a.outlier ? a.size : a.commercial_value) || 0,
    currency: a.currency || doc.value.currency,
    outlier: !!a.outlier,
    weighted: a.open ? Number(a.weighted_forecast) || 0 : 0,
  }
})
const closed = computed(() =>
  ['Won', 'Lost'].includes(stages.getDealStatus(doc.value.status)?.type),
)
function dateLabel(value) {
  return value
    ? new Date(value + 'T12:00:00').toLocaleDateString(tenantLocale(), {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })
    : __('Sin fecha')
}
// What an order says in one line: what was quoted and what is owed.
function repairMoneyLine(ro) {
  const money = (v) => formatMoney(v || 0, doc.value.currency)
  return [
    `${__('Cotizado')}: ${money(ro.quote_amount)}`,
    `${__('Saldo de la orden')}: ${money(ro.balance_due)}`,
  ].join(', ')
}
// The stages come from the deal header, which knows the deal's own pipeline.
const stageOptions = computed(() =>
  stageChoices.value.map((s) => ({
    label: stageLabel(s.name),
    icon: s.name === doc.value.status ? 'lucide-check' : undefined,
    onClick: () =>
      s.name !== doc.value.status &&
      requestStage(s.name, s.type, { from: doc.value.status }),
  })),
)
// The date answers at the tap; a refusal puts it back and says why.
function saveClosing(date) {
  const before = doc.value.expected_closure_date || null
  const next = date || null
  if (next === before) return
  const show = (v) =>
    record.setData({ ...record.data, expected_closure_date: v })
  show(next)
  dealWrites('CRM Deal', props.name).run(
    async () => {
      try {
        await call('frappe.client.set_value', {
          doctype: 'CRM Deal',
          name: props.name,
          fieldname: 'expected_closure_date',
          value: next,
        })
        reloadQueueOnBandeja()
      } catch (error) {
        // a later pick is already on screen: leave it
        if ((record.data?.expected_closure_date || null) === next) show(before)
        toast.error(errorText(error, __('No se pudo guardar la fecha.')))
      }
    },
    { settle: false },
  )
}
// The first read leaves alone what the deal header already asked for (the
// sales summary, the repair orders); a refresh asks again.
function refresh({ first = false } = {}) {
  if (first) {
    // Deal 360's page read carries both on the first open (utils/recordPage).
    seed(record, 'frappe.client.get_value', {
      doctype: 'CRM Deal',
      filters: props.name,
      fieldname: DEAL_OVERVIEW_FIELDS,
    })
    seed(amounts, 'crm.pipeline.api.get_deal_amounts', { names: [props.name] })
  } else {
    record.fetch()
    amounts.fetch()
  }
  if (hasTaller.value) loadDealRepairs(props.name, { force: !first })
  if (!salesDocsEnabled.value) return
  if (first) ensureSalesSummary(props.name)
  else reloadSalesSummary(props.name)
}
// One next-step path (crm.api.next_step) for this card, the list and the keys.
function schedule() {
  openNextStep({ deal: props.name, mode: 'schedule' })
}
function completeTask() {
  if (!doc.value.next_activity_task) return
  openNextStep({ deal: props.name, mode: 'complete' })
}
// The card's step as the server keeps it: the deal's next_activity_* fields.
const STEP_FIELDS = {
  next_activity_task: 'task',
  next_activity_title: 'title',
  next_activity_at: 'at',
  next_activity_type: 'type',
}
function patchStep(step) {
  if (!record.data) return
  const patch = {}
  for (const [field, key] of Object.entries(STEP_FIELDS))
    patch[field] = step[key] || null
  record.setData({ ...record.data, ...patch })
}
const pad = (n) => String(n).padStart(2, '0')
// Today on the site's calendar, which the server snoozes by (the phone's may differ).
function siteToday() {
  try {
    const [y, m, d] = new Intl.DateTimeFormat('en-CA', {
      timeZone: globalThis.window?.timezone?.system || undefined,
    })
      .format(new Date())
      .split('-')
      .map(Number)
    return new Date(y, m - 1, d)
  } catch {
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    return today
  }
}
// One day later, as the server moves it: from the step's day (today when it is
// late), same hour; a step without a date or no step at all: tomorrow at 10:00.
function dayLater(at) {
  const today = siteToday()
  const [date = '', time = ''] = String(at || '').split(' ')
  const [y, m, d] = date.split('-').map(Number)
  const step = y ? new Date(y, m - 1, d) : today
  const base = step > today ? step : today
  base.setDate(base.getDate() + 1)
  const clock = at && time ? time.slice(0, 8) : '10:00:00'
  return `${base.getFullYear()}-${pad(base.getMonth() + 1)}-${pad(base.getDate())} ${clock}`
}
// «Posponer» moves the step's date at the tap; the snooze runs on the deal's queue (its
// toast offers «Deshacer») and a refusal puts the date back.
let snoozing = 0
function snooze() {
  const before = { ...doc.value }
  patchStep({
    task: before.next_activity_task || 'new',
    title: before.next_activity_title || __('Follow up'),
    at: dayLater(before.next_activity_at),
    type: before.next_activity_type || 'Task',
  })
  snoozing++
  dealWrites('CRM Deal', props.name).run(
    async () => {
      try {
        if (await snoozeNextStep(props.name)) return
      } finally {
        snoozing--
      }
      const back = {}
      for (const [field, key] of Object.entries(STEP_FIELDS))
        back[key] = before[field]
      patchStep(back)
    },
    { settle: false },
  )
}
// A saved step (the dialog, a snooze, the keys) answers with the deal's step: the card
// takes it from the answer, no read of the deal after it. Of snoozes tapped in a row only
// the last answer moves the card, so it never steps back to an earlier day.
watch(nextStepChanged, (change) => {
  if (change?.deal !== props.name) return
  if (change.state && snoozing > 1) return
  if (change.state) patchStep(change.state)
  else record.fetch()
  reloadQueueOnBandeja()
})
// A stage write answered: the card keeps it.
watch(dealSaved, (saved) => {
  if (saved?.doctype !== 'CRM Deal' || saved.name !== props.name) return
  if (record.data) record.setData({ ...record.data, status: saved.doc.status })
})
function seed(resource, method, params) {
  resource.loading = true
  pageRead(method, params).then((hit) => {
    if (hit) {
      resource.setData(hit.data)
      resource.loading = false
    } else resource.fetch()
  })
}
onMounted(() => refresh({ first: true }))
watch(hasTaller, (enabled) => {
  if (enabled && record.data) loadDealRepairs(props.name)
})
// Repair Orders received in taller Intake show up once the operator is back.
useReloadOnReturn(
  () => hasTaller.value && loadDealRepairs(props.name, { force: true }),
)
// The Bandeja keeps this pane mounted and refreshes it quietly on return.
defineExpose({ refresh })
</script>
