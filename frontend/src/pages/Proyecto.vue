<template>
  <!-- One project (Shell SPEC §7 DE7): its state and progress, then its
       pendientes as a lista, a tablero (the Pendientes board) or a
       cronograma. The rows are Pendientes rows: a tap opens the pendiente,
       back returns here. -->
  <div
    class="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto"
    data-proyecto
  >
    <AppBar
      v-if="phone"
      :back="backTarget"
      :back-label="backLabel"
      :context="__('Proyectos')"
      :title="project?.project_name || __('Project')"
    >
      <template v-if="project?.can_write" #actions>
        <button
          type="button"
          class="flex size-12 items-center justify-center rounded-full text-ink-gray-7"
          :aria-label="__('Edit project')"
          :title="__('Edit project')"
          data-proyecto-edit
          @click="editOpen = true"
        >
          <span class="lucide-pencil size-6" aria-hidden="true" />
        </button>
      </template>
    </AppBar>
    <div
      class="mx-auto w-full max-w-5xl px-4 pb-28 pt-4 sm:px-6 sm:pb-10 sm:pt-6"
    >
      <RouterLink
        v-if="!phone"
        :to="backTarget"
        class="inline-flex min-h-11 items-center gap-1 rounded-6 text-sm text-ink-gray-6 hover:text-ink-gray-9 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink-blue-link sm:min-h-8"
      >
        <span class="lucide-arrow-left size-4" aria-hidden="true" />{{
          backLabel
        }}
      </RouterLink>
      <a
        v-if="away?.href"
        :href="away.href"
        class="press inline-flex min-h-11 items-center gap-1 rounded-6 text-sm text-ink-gray-6 hover:text-ink-gray-9 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink-blue-link sm:min-h-8"
        data-proyecto-return
      >
        <span class="lucide-arrow-left size-4" aria-hidden="true" />{{
          __('Return to {0}', [away.label])
        }}
      </a>
      <EmptyState
        v-if="problem"
        state="error"
        :title="problem.title"
        :message="problem.detail"
        reload
        @action="load()"
      />
      <template v-else-if="project">
        <header class="flex flex-wrap items-start gap-3">
          <div class="min-w-0 flex-1">
            <h1
              v-if="!phone"
              class="title-face text-2xl font-semibold text-ink-gray-9 [overflow-wrap:break-word]"
            >
              {{ project.project_name }}
            </h1>
            <div
              class="mt-1 flex flex-wrap items-center gap-2 text-sm text-ink-gray-6"
            >
              <StatusChip
                :label="statusLabel(project.status)"
                :tone="statusTone(project.status)"
              />
              <span v-if="spanText(project)">{{ spanText(project) }}</span>
              <span v-if="project.late" class="text-ink-red-7">{{
                __('Past its end date')
              }}</span>
            </div>
          </div>
          <Button
            v-if="!phone && project.can_write"
            :label="__('Edit project')"
            class="min-h-11 sm:min-h-8"
            @click="editOpen = true"
          />
          <Button
            v-if="!phone && canCreate"
            variant="solid"
            :label="__('New pendiente')"
            class="min-h-11 sm:min-h-8"
            @click="openCreate"
          />
        </header>
        <!-- Progress: done over total, then how many are late; it follows each tap. -->
        <div class="mt-4 space-y-1" data-proyecto-progress>
          <div class="flex items-baseline justify-between gap-3 text-sm">
            <span class="text-ink-gray-7"
              >{{ progressText(progress)
              }}<template v-if="progress.overdue">
                · {{ overdueText(progress.overdue) }}</template
              ></span
            >
            <span class="num text-ink-gray-6">{{ percentOf(progress) }} %</span>
          </div>
          <div
            class="h-2 overflow-hidden rounded-full bg-surface-gray-2"
            role="progressbar"
            :aria-valuenow="percentOf(progress)"
            aria-valuemin="0"
            aria-valuemax="100"
            :aria-label="progressText(progress)"
          >
            <div
              class="h-full rounded-full bg-[var(--muelle-accent)] transition-[width] motion-reduce:transition-none"
              :style="{ width: `${percentOf(progress)}%` }"
            />
          </div>
        </div>
        <p
          v-if="project.notes"
          class="mt-3 whitespace-pre-line text-sm text-ink-gray-7 [text-wrap:pretty]"
        >
          {{ project.notes }}
        </p>
        <Segmented
          class="mt-4"
          :fit="phone ? 'content' : 'equal'"
          :label="__('View', null, 'Proyecto')"
          :model-value="view"
          :options="viewOptions"
          @update:model-value="selectView"
        />
        <EmptyState
          v-if="!rows.length && !loading"
          :title="
            closed
              ? __('This project ended with no pendientes')
              : __('No pendientes in this project yet')
          "
          :message="
            closed
              ? __('A finished or cancelled project takes no new pendientes.')
              : __(
                  'Add the first one: it shows here, in the board and in the timeline.',
                )
          "
          :action="canCreate ? __('New pendiente') : ''"
          @action="openCreate"
        />
        <PendientesBoard
          v-else-if="view === 'board'"
          class="mt-3 !px-0"
          :rows="rows"
          :today="today"
          :query="returnQuery"
          show-assignee
          movable-all
          @move="actions.move"
        />
        <Cronograma
          v-else-if="view === 'gantt'"
          class="mt-3"
          :rows="rows"
          :project="project"
          :today="today"
          :query="returnQuery"
        />
        <div v-else class="mt-3" :aria-busy="loading" data-proyecto-list>
          <section
            v-for="section in openSections"
            :key="section.key"
            class="mb-4"
            :data-proyecto-section="section.key"
          >
            <h2
              class="flex items-baseline gap-2 px-1 pb-1 text-sm font-semibold text-ink-gray-8"
            >
              {{ section.label }}
              <span
                class="num font-medium"
                :class="
                  section.key === 'overdue'
                    ? 'text-ink-red-7'
                    : 'text-ink-gray-5'
                "
                >{{ section.rows.length }}</span
              >
            </h2>
            <ul>
              <li v-for="row in section.rows" :key="row.doctype + row.name">
                <PendienteRow
                  :row="row"
                  :today="today"
                  :query="returnQuery"
                  show-assignee
                  :completing="actions.completing.has(rowKey(row))"
                  v-on="rowEvents"
                />
              </li>
            </ul>
          </section>
          <!-- Done work folds under the open work, as in Pendientes; the
               last row's own hairline is the one rule above it. -->
          <section v-if="doneRows.length" data-proyecto-section="done">
            <button
              type="button"
              class="state-layer flex min-h-14 w-full items-center gap-2 px-1 text-left text-base font-semibold text-ink-gray-8"
              :aria-expanded="String(doneOpen)"
              aria-controls="proyecto-done"
              data-proyecto-done
              @click="doneOpen = !doneOpen"
            >
              <span
                class="lucide-chevron-right size-5 text-ink-gray-5 transition-transform duration-150"
                :class="doneOpen ? 'rotate-90' : ''"
                aria-hidden="true"
              />
              {{ __('Completed', null, 'Pendientes') }}
              <span class="num font-medium text-ink-gray-5">{{
                doneRows.length
              }}</span>
            </button>
            <ExpandTransition>
              <ul v-if="doneOpen" id="proyecto-done">
                <li v-for="row in doneRows" :key="row.doctype + row.name">
                  <PendienteRow
                    :row="row"
                    :today="today"
                    :query="returnQuery"
                    show-assignee
                    v-on="rowEvents"
                  />
                </li>
              </ul>
            </ExpandTransition>
          </section>
        </div>
        <ProyectoFicha
          :name="name"
          :title="project.project_name"
          @changed="load()"
        />
      </template>
      <EmptyState v-else state="loading" />
    </div>
    <Fab
      v-if="phone && project && canCreate"
      :label="__('New pendiente')"
      @click="openCreate"
    />
    <CreateDialog v-model="createOpen" :today="today" :prefill="prefill" />
    <CompleteDialog
      v-model="completeOpen"
      :row="completeRow"
      :today="today"
      :with-next="true"
      @done="afterComplete"
      @reload="reloadAfterConflict"
    />
    <OutcomeSheet
      v-if="outcomeRow"
      :open="outcomeOpen"
      :row="outcomeRow"
      :return-to="returnQuery.return_to"
      :return-label="returnQuery.return_label"
      @close="outcomeOpen = false"
      @done="load({ quiet: true })"
    />
    <ProyectoSheet
      v-model="editOpen"
      :project="project"
      :today="today"
      @saved="afterEdit"
    />
  </div>
</template>
<script setup>
import { computed, defineAsyncComponent, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Button, toast } from 'frappe-ui'
import {
  AppBar,
  EmptyState,
  ExpandTransition,
  Fab,
  Segmented,
  StatusChip,
} from '@/components/ui'
import PendienteRow from '@/components/pendientes/PendienteRow.vue'
import { isMobile as phone } from '@/composables/breakpoint'
import { shellBoot } from '@/composables/muelleShell'
import { rowKey } from '@/composables/usePendientes'
import { usePendienteActions } from '@/composables/usePendienteActions'
import {
  VIEWS,
  normalizeScope,
  normalizeView,
  overdueText,
  percentOf,
  isClosed,
  progressOf,
  progressText,
  proyectoError,
  proyectosApi,
  sectionsOf,
  spanText,
  statusLabel,
  statusTone,
  viewLabel,
} from '@/composables/useProyectos'
import {
  handoffFrom,
  returnFrom,
  withoutHandoff,
} from '@/utils/proyectoHandoff'

// The board, the timeline and the sheets load with their first view.
const PendientesBoard = defineAsyncComponent(
  () => import('@/components/pendientes/PendientesBoard.vue'),
)
const Cronograma = defineAsyncComponent(
  () => import('@/components/proyectos/Cronograma.vue'),
)
const ProyectoFicha = defineAsyncComponent(
  () => import('@/components/proyectos/ProyectoFicha.vue'),
)
const CreateDialog = defineAsyncComponent(
  () => import('@/components/pendientes/CreateDialog.vue'),
)
const ProyectoSheet = defineAsyncComponent(
  () => import('@/components/proyectos/ProyectoSheet.vue'),
)
const CompleteDialog = defineAsyncComponent(
  () => import('@/components/pendientes/CompleteDialog.vue'),
)
// «¿Qué pasó?» on a follow-up of a prospect or a deal.
const OutcomeSheet = defineAsyncComponent(
  () => import('@/components/hoy/OutcomeSheet.vue'),
)

const props = defineProps({ name: { type: String, required: true } })
const route = useRoute(),
  router = useRouter()
const boot = computed(() => shellBoot.value?.modules?.proyectos || null)
const project = ref(null),
  rows = ref([]),
  // The server cut the rows: the progress comes from the project's totals.
  rowsCapped = ref(false),
  today = ref(''),
  loading = ref(false),
  problem = ref(null),
  createOpen = ref(false),
  editOpen = ref(false),
  pendientesAllowed = ref(false)
const closed = computed(() => isClosed(project.value))
const canCreate = computed(
  () =>
    pendientesAllowed.value &&
    Boolean(boot.value?.capabilities?.pendientes) &&
    !closed.value,
)
const view = computed(() => normalizeView(route.query.view))
const viewOptions = VIEWS.map((value) => ({ value, label: viewLabel(value) }))
const sections = computed(() => sectionsOf(rows.value, today.value))
const openSections = computed(() =>
  sections.value.filter((section) => section.key !== 'done'),
)
const doneRows = computed(
  () => sections.value.find((section) => section.key === 'done')?.rows || [],
)
const doneOpen = ref(false)
// The progress the rows on screen add up to, so a tick moves it at once.
const progress = computed(() => ({
  ...project.value,
  ...(progressOf(rows.value, today.value, rowsCapped.value) || {}),
}))
// Up goes to the list it came from; a pendiente opened from here comes back here.
const listScope = computed(() => normalizeScope(route.query.list))
const listTarget = computed(() => ({
  name: 'Proyectos',
  query: listScope.value === 'open' ? {} : { list: listScope.value },
}))
// Opened from a record (a deal, a Taller order): back goes there, with its words.
const away = computed(() => returnFrom(route.query))
const backTarget = computed(() =>
  away.value?.route ? away.value.route : listTarget.value,
)
const backLabel = computed(() =>
  away.value?.route
    ? __('Return to {0}', [away.value.label])
    : __('Back to Proyectos'),
)
const returnQuery = computed(() => ({
  return_to: `/crm/proyectos/${encodeURIComponent(props.name)}`,
  return_label: String(project.value?.project_name || 'Proyectos').slice(0, 40),
}))
// The record that made this project names its first pendiente (once, then the URL forgets it).
const handoff = ref(
  route.query.nuevo_pendiente === '1' ? handoffFrom(route.query) : null,
)
const prefill = computed(() =>
  project.value
    ? {
        project: project.value.name,
        project_name: project.value.project_name,
        ...(handoff.value || {}),
      }
    : null,
)

let generation = 0,
  handoffShown = false
// The record's first pendiente is offered once; a later «Nuevo pendiente» starts blank.
watch(createOpen, (open) => {
  if (!open && handoffShown) handoff.value = null
})
// `quiet` (the read after a run of taps): the page stays as it is, a failed
// read keeps it, and a read a newer tap overtook leaves it to that tap's read.
async function load({ quiet = false } = {}) {
  const current = ++generation
  const from = actions.writes.readFrom()
  if (!quiet) {
    loading.value = true
    problem.value = null
  }
  try {
    const answer = await proyectosApi('proyecto', { name: props.name })
    if (current !== generation) return
    if (quiet && !actions.writes.isFresh(from)) return
    project.value = answer?.project || null
    rows.value = answer?.rows || []
    rowsCapped.value = Boolean(answer?.rows_capped)
    today.value = answer?.today || ''
    pendientesAllowed.value = Boolean(answer?.capabilities?.pendientes)
    if (handoff.value && canCreate.value && !handoffShown) {
      handoffShown = true
      createOpen.value = true
      router.replace({ query: withoutHandoff(route.query) })
    }
  } catch (error) {
    if (current !== generation || quiet) return
    problem.value = proyectoError(error)
  } finally {
    if (current === generation) loading.value = false
  }
}
function selectView(value) {
  const next = normalizeView(value)
  router.replace({
    query: { ...route.query, view: next === 'list' ? undefined : next },
  })
}
function openCreate() {
  createOpen.value = true
}
function afterEdit(saved) {
  if (saved) project.value = saved
  load()
}

// A project's rows act as Pendientes' rows do, through the same actions: the
// tap answers here at once, the write queues, one read follows a run of taps.
function locate(key) {
  return rows.value.find((row) => rowKey(row) === key) || null
}
function patchRow(key, patch) {
  const at = rows.value.findIndex((row) => rowKey(row) === key)
  if (at < 0) return () => {}
  const before = rows.value[at]
  rows.value[at] = { ...before, ...patch }
  const kept = Object.fromEntries(Object.keys(patch).map((k) => [k, before[k]]))
  return () => {
    const now = rows.value.findIndex((row) => rowKey(row) === key)
    if (now >= 0) rows.value[now] = { ...rows.value[now], ...kept }
  }
}
// A new pendiente of this project shows on top of its section at once, still
// saving → a function that takes the server's row in its place (null: off).
function placeNew(temp) {
  if (!project.value || temp.project !== project.value.name) return null
  rows.value.unshift(temp)
  const key = rowKey(temp)
  return (real) => {
    const at = rows.value.findIndex((row) => rowKey(row) === key)
    if (at < 0) return
    if (real) rows.value.splice(at, 1, real)
    else rows.value.splice(at, 1)
  }
}
const actions = usePendienteActions({
  locate,
  replace: patchRow,
  place: placeNew,
  settle: () => load({ quiet: true }),
  today: () => today.value,
})
const completeOpen = ref(false),
  completeRow = ref(null),
  outcomeOpen = ref(false),
  outcomeRow = ref(null)
const rowEvents = {
  // The check of a done row takes it back, as in Pendientes.
  complete: (row) =>
    row.status === 'Open' ? actions.complete(row) : actions.reopen(row),
  completeNext: (row) => {
    completeRow.value = locate(rowKey(row)) || row
    completeOpen.value = true
  },
  star: actions.star,
  reschedule: actions.reschedule,
  step: actions.step,
  outcome: (row) => {
    outcomeRow.value = row
    outcomeOpen.value = true
  },
}
// The row was done at the tap; the read after the run brings the rest.
function afterComplete(response) {
  toast.success(
    response?.created
      ? __('Done. Next pendiente scheduled.')
      : __('Pendiente completed'),
  )
}
function reloadAfterConflict() {
  completeOpen.value = false
  load()
}
watch(
  () => props.name,
  () => load(),
)
onMounted(() => load())
</script>
