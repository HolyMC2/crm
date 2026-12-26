<template>
  <div class="min-w-0">
    <div
      v-if="loading && !row && !approval"
      role="status"
      class="py-8 text-sm text-ink-gray-6"
    >
      {{ __('Loading pendiente…') }}
    </div>
    <!-- An ask for a decision: it is decided on its owner's screen, never ticked here. -->
    <section
      v-else-if="approval"
      role="status"
      class="mt-4 space-y-3 rounded-6 bg-surface-gray-1 p-4"
    >
      <p class="text-base-medium text-ink-gray-9">
        {{ __('This is decided in {0}.', [approval.where]) }}
      </p>
      <p class="text-sm text-ink-gray-7">
        {{
          __(
            'Open it there to decide; it also waits for you in Pendientes, in To decide.',
          )
        }}
      </p>
      <div class="flex flex-wrap gap-2">
        <Button
          v-if="approvalOpen"
          variant="solid"
          class="min-h-11 sm:min-h-8"
          :label="__('Open in {0}', [approval.where])"
          @click="openApproval"
        />
        <Button
          class="min-h-11 sm:min-h-8"
          :label="
            approval.list?.includes('segment=waiting')
              ? __('Waiting for an answer')
              : __('To decide')
          "
          @click="router.push(approval.list.replace(/^\/crm/, ''))"
        />
      </div>
    </section>
    <section
      v-else-if="problem && !row"
      role="alert"
      class="mt-4 space-y-3 rounded-6 bg-surface-red-1 p-4 text-ink-red-7"
    >
      <p>
        <strong>{{ problem.title }}.</strong> {{ problem.detail }}
      </p>
      <div class="flex flex-wrap gap-2">
        <Button :label="__('Retry')" @click="load" />
        <slot name="leave" />
      </div>
    </section>
    <div v-else-if="row" class="contents" :inert="copy || null">
      <RecordCopy :copy="copy" />
      <!-- Phone full record: the AppBar owns the title and #summary holds the
           state chip, so the page never repeats the name under the bar. -->
      <header v-if="!(phone && docked)" class="mt-3 space-y-2">
        <div class="flex flex-wrap items-center gap-2 text-sm">
          <span
            class="rounded-full px-2 py-0.5 font-medium"
            :class="statusClass"
            >{{ statusText }}</span
          >
          <span
            v-if="row.doctype === 'CRM Task'"
            class="rounded-full bg-surface-gray-2 px-2 py-0.5 text-ink-gray-7"
            >{{ sourceLabel(row) }}</span
          >
          <span
            v-if="row.priority === 'High'"
            class="rounded-full bg-surface-amber-1 px-2 py-0.5 text-ink-amber-9"
            >{{ priorityLabel(row.priority) }}</span
          >
        </div>
        <h1
          class="whitespace-pre-line text-xl font-semibold text-ink-gray-9 [overflow-wrap:break-word] [text-wrap:balance]"
          :class="row.status === 'Closed' ? 'text-ink-gray-6 line-through' : ''"
        >
          {{ row.description }}
        </h1>
      </header>
      <!-- «Que lo haga Muelle»: how the assistant's encargo about it goes. -->
      <PendienteMuelleStatus
        :muelle="row.muelle"
        :continuing="continuing"
        :disabled="busy"
        @chat="openMuelle"
        @continue="continueEncargo"
      />
      <p
        v-if="row.notes"
        class="mt-3 whitespace-pre-line text-base text-ink-gray-8 [overflow-wrap:break-word]"
      >
        {{ row.notes }}
      </p>
      <!-- The light checklist: lines of the notes, ticked in place. -->
      <section
        v-if="row.checklist?.length || canAct"
        class="mt-4"
        aria-labelledby="pendiente-checklist"
      >
        <h2
          id="pendiente-checklist"
          class="text-sm font-medium text-ink-gray-6"
          :class="row.checklist?.length ? '' : 'sr-only'"
        >
          {{ __('Checklist') }}
          <template v-if="row.checklist?.length"
            >· {{ checklistText(row.checklist) }}</template
          >
        </h2>
        <ul class="mt-1">
          <li v-for="item in row.checklist" :key="item.index">
            <button
              type="button"
              role="checkbox"
              :aria-checked="item.checked"
              class="flex min-h-11 w-full items-center gap-3 rounded-6 text-left text-base disabled:cursor-default"
              :disabled="busy || !row.can_change"
              @click="tick(item)"
            >
              <span
                class="flex size-5 shrink-0 items-center justify-center rounded-4 border-2"
                :class="
                  item.checked
                    ? 'border-outline-green-4 bg-surface-green-7 text-white'
                    : 'border-outline-gray-4'
                "
                ><span
                  v-if="item.checked"
                  class="lucide-check size-3.5"
                  aria-hidden="true"
              /></span>
              <span
                :class="
                  item.checked
                    ? 'text-ink-gray-5 line-through'
                    : 'text-ink-gray-9'
                "
                >{{ item.text }}</span
              >
            </button>
          </li>
        </ul>
        <!-- «Agregar subtarea» (Google Tasks): one more «- [ ]» line in the notes. -->
        <form
          v-if="canAct && row.status === 'Open'"
          class="flex min-h-11 items-center gap-3"
          @submit.prevent="addItem"
        >
          <span
            class="lucide-plus size-5 shrink-0 text-ink-gray-5"
            aria-hidden="true"
          />
          <input
            v-model="newItem"
            type="text"
            maxlength="200"
            class="min-h-11 min-w-0 flex-1 border-0 bg-transparent p-0 text-base text-ink-gray-9 placeholder:text-ink-gray-5 focus:ring-0"
            :placeholder="__('Add a subtask')"
            :aria-label="__('Add a subtask')"
            :disabled="busy"
          />
        </form>
      </section>

      <div
        v-if="problem"
        role="alert"
        class="mt-4 rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7"
      >
        <strong>{{ problem.title }}.</strong> {{ problem.detail }}
        <Button
          class="ml-2"
          :label="
            problem.kind === 'conflict'
              ? __('Load current version')
              : __('Retry')
          "
          @click="load"
        />
      </div>

      <!-- Desktop (and desktop split): inline actions. On a full record page
           «Marcar hecho» is filled; in the desktop split the list's «Nuevo
           pendiente» stays the one filled button and «Marcar hecho» is tonal.
           On a phone, «Marcar hecho» (or «Reabrir») docks in the shell's
           command bar via Fab dock="extended", and Edit + «⋯» sit in AppBar. -->
      <div
        v-if="!(phone && docked)"
        class="mt-5 flex flex-wrap gap-2"
        data-pendiente-actions
      >
        <template v-if="canAct && row.status === 'Open'">
          <Button
            :variant="primary ? 'solid' : 'subtle'"
            class="min-h-11 sm:min-h-8"
            :label="__('Mark done')"
            :disabled="busy"
            @click="markDone"
          />
          <Button
            class="min-h-11 sm:min-h-8"
            :icon-left="LucidePen"
            :label="__('Edit')"
            :disabled="busy"
            @click="edit()"
          />
          <Dropdown :options="moreOptions">
            <Button
              class="min-h-11 min-w-11 sm:min-h-8 sm:min-w-8"
              :icon="LucideEllipsis"
              :aria-label="__('More actions')"
              :disabled="busy"
            />
          </Dropdown>
        </template>
        <!-- Closed and cancelled work both come back through Reopen. -->
        <Button
          v-else-if="canReopen"
          :variant="primary ? 'solid' : 'subtle'"
          class="min-h-11 sm:min-h-8"
          :label="__('Reopen')"
          :disabled="busy"
          @click="reopen()"
        />
        <PendienteMuelleDoor
          :row="row"
          :disabled="busy"
          @hand="handOver"
          @chat="openMuelle"
        />
      </div>
      <!-- Phone: the next step docks in the shell's command bar at the thumb. -->
      <Fab
        v-if="phone && docked && canAct && row.status === 'Open'"
        :label="__('Mark done')"
        icon="lucide-check"
        dock="extended"
        :disabled="busy"
        data-testid="pendiente-primary-action"
        @click="markDone"
      />
      <Fab
        v-else-if="phone && docked && canReopen"
        :label="__('Reopen')"
        icon="lucide-rotate-ccw"
        dock="extended"
        :disabled="busy"
        data-testid="pendiente-primary-action"
        @click="reopen()"
      />
      <p
        v-if="!row.can_change && row.blocked_reason"
        class="mt-2 text-sm text-ink-gray-6"
      >
        {{ row.blocked_reason }}
      </p>
      <p
        v-else-if="canReopen && row.cancelled"
        class="mt-2 text-sm text-ink-gray-6"
      >
        {{ __('This pendiente was cancelled. Reopen it to work on it again.') }}
      </p>

      <dl
        class="mt-6 grid grid-cols-1 gap-x-6 gap-y-4"
        :class="wide ? 'sm:grid-cols-2' : ''"
      >
        <div>
          <dt class="text-sm text-ink-gray-6">{{ __('Due') }}</dt>
          <dd
            class="text-base"
            :class="row.group === 'overdue' ? 'text-ink-red-7' : ''"
            data-pendiente-due
          >
            <!-- Overdue reads «dom 18 de oct · hace 61 días» in red without repeating «Vencido». -->
            <template v-if="row.date">
              {{ formatDay(row.date)
              }}<template v-if="row.time">, {{ row.time }}</template> ·
              {{ dueRelative(row) }}
            </template>
            <template v-else>{{ __('No date') }}</template>
          </dd>
        </div>
        <div>
          <dt class="text-sm text-ink-gray-6">
            {{ __('For', null, 'Pendiente') }}
          </dt>
          <dd class="text-base">
            <button
              v-if="row.can_change"
              type="button"
              class="min-h-11 text-left text-ink-gray-9 underline-offset-2 hover:underline sm:min-h-0"
              data-pendiente-assignee
              @click="edit('person')"
            >
              {{ assigneeText }}
            </button>
            <span v-else data-pendiente-assignee>{{ assigneeText }}</span>
          </dd>
        </div>
        <div v-if="row.assigned_by && row.assigned_by !== row.assigned_to">
          <dt class="text-sm text-ink-gray-6">
            {{ __('Asked by', null, 'Pendiente') }}
          </dt>
          <dd class="text-base">
            {{ row.assigned_by_name || personName(row.assigned_by) }}
          </dd>
        </div>
        <div v-if="row.reminder">
          <dt class="text-sm text-ink-gray-6">{{ __('Reminder') }}</dt>
          <dd class="text-base">{{ reminderText(row.reminder) }}</dd>
        </div>
        <div v-if="row.repeat">
          <dt class="text-sm text-ink-gray-6">{{ __('Repeats') }}</dt>
          <dd class="text-base">{{ repeatLabel(row.repeat) }}</dd>
        </div>
        <div v-if="row.project">
          <dt class="text-sm text-ink-gray-6">{{ __('Project') }}</dt>
          <dd class="text-base">
            <!-- The project as a chip: it opens the project, back returns here. -->
            <RouterLink
              :to="proyectoRoute(row.project)"
              class="inline-flex min-h-11 max-w-full items-center gap-2 rounded-full bg-surface-gray-2 px-3 text-left text-base text-ink-gray-9 sm:min-h-8"
              data-pendiente-project
            >
              <span
                class="lucide-folder-kanban size-4 flex-none text-ink-gray-6"
                aria-hidden="true"
              />
              <span class="truncate">{{
                row.project_name || row.project
              }}</span>
            </RouterLink>
            <span v-if="row.start" class="mt-1 block text-sm text-ink-gray-6">
              {{ __('Starts {0}', [formatDay(row.start)]) }}
            </span>
          </dd>
        </div>
        <div v-if="row.activity_type && row.activity_type !== 'Task'">
          <dt class="text-sm text-ink-gray-6">{{ __('Activity') }}</dt>
          <dd class="text-base">{{ __(row.activity_type) }}</dd>
        </div>
        <div v-if="row.reference_name" data-pendiente-record>
          <dt class="text-sm text-ink-gray-6">
            {{ referenceKind }}
          </dt>
          <dd class="text-base">
            <!-- The linked record as a chip: it opens the record, back returns here. -->
            <button
              v-if="reference"
              type="button"
              class="inline-flex min-h-11 max-w-full items-center gap-2 rounded-full bg-surface-gray-2 px-3 text-left text-base text-ink-gray-9 sm:min-h-8"
              @click="openReference"
            >
              <span class="lucide-link size-4 shrink-0" aria-hidden="true" />
              <span class="truncate">{{ referenceName }}</span>
            </button>
            <span v-else>{{ referenceName }}</span>
          </dd>
        </div>
      </dl>

      <RecordQuickButtons
        v-if="row.name"
        doctype="ToDo"
        :name="row.name"
        class="mt-4"
      />

      <DocumentChainStrip
        v-if="row.reference_type && row.reference_name"
        :doctype="row.reference_type"
        :name="row.reference_name"
        class="mt-5"
      />

      <section
        v-if="row.reference_name"
        class="mt-8"
        aria-labelledby="pendiente-next"
      >
        <h2 id="pendiente-next" class="text-base font-semibold">
          {{ __('Next on {0}', [referenceName]) }}
        </h2>
        <ul class="mt-2 divide-y divide-outline-gray-1">
          <li v-for="task in row.next" :key="task.doctype + task.name">
            <!-- A new one still saving opens nothing yet. -->
            <component
              :is="task.pending ? 'div' : 'RouterLink'"
              :to="task.pending ? undefined : pendienteRoute(task, route.query)"
              class="flex min-h-11 items-center justify-between gap-3 py-2 text-base"
              :class="task.pending ? 'opacity-70' : 'hover:text-ink-gray-9'"
              :data-next-pending="task.pending ? '' : undefined"
            >
              <span class="min-w-0 truncate">{{ task.description }}</span>
              <span class="shrink-0 text-sm text-ink-gray-6">{{
                dueText(task, today)
              }}</span>
            </component>
          </li>
        </ul>
        <p v-if="!row.next.length" class="mt-1 text-sm text-ink-gray-6">
          {{ __('Nothing else is planned on this record.') }}
        </p>
        <Button
          v-if="canCreateOn(row, boot)"
          class="mt-3 min-h-11 sm:min-h-8"
          :icon-left="LucidePlus"
          :label="__('Add next pendiente')"
          @click="createOpen = true"
        />
      </section>

      <input
        ref="cameraInput"
        type="file"
        accept="image/*"
        capture="environment"
        class="hidden"
        @change="upload"
      />
      <input ref="fileInput" type="file" class="hidden" @change="upload" />

      <CustomFieldsSection
        v-if="row.doctype === 'ToDo' && row.name"
        doctype="ToDo"
        :name="String(row.name)"
        :can-edit="Boolean(canAct && row.status === 'Open')"
      />

      <div class="-mx-4 mt-8">
        <RecordActivity
          ref="recordActivity"
          :doctype="row.doctype"
          :name="String(row.name)"
          :title="row.description"
          :noun="__('the pendiente')"
          :files="true"
          :can-attach="Boolean(row.can_comment)"
          :camera="Boolean(row.can_comment)"
          :extra-files="rowFiles"
          :uploading="uploading"
          @attach="fileInput?.click()"
          @camera="cameraInput?.click()"
          @retry-upload="sendFile"
          @drop-upload="dropUpload"
        />
      </div>
    </div>
    <CompleteDialog
      v-model="completeOpen"
      :row="row"
      :today="today"
      :with-next="true"
      @done="afterComplete"
      @reload="reloadAfterConflict"
    />
    <CreateDialog
      v-model="createOpen"
      :today="today"
      :reference="row && row.reference_name ? row : null"
    />
    <CreateDialog
      v-model="editOpen"
      :today="today"
      :row="row"
      :focus="editFocus"
      @saved="saved"
    />
  </div>
</template>
<script setup>
import {
  computed,
  defineAsyncComponent,
  onBeforeUnmount,
  reactive,
  ref,
  watch,
} from 'vue'
import { useEventListener } from '@vueuse/core'
import { useRoute, useRouter } from 'vue-router'
import { Button, Dropdown, toast } from 'frappe-ui'
import { Fab } from '@/components/ui'
import { isMobile as phone } from '@/composables/breakpoint'
import { kindLabel, personName } from '@/utils/display'
import { proyectoRoute } from '@/composables/useProyectos'
import CompleteDialog from '@/components/pendientes/CompleteDialog.vue'
import CreateDialog from '@/components/pendientes/CreateDialog.vue'
import RecordCopy from '@/components/shell/RecordCopy.vue'
import { loadRecord } from '@/utils/recordPrefetch'
import { prepareImage } from '@/components/ui/imageFiles'
import { uploadAttachment } from '@/documentos/tools'
import { loadShell, shellBoot } from '@/composables/muelleShell'
import { formatDay, stableRequest } from '@/utils/contactos'
import { errorText, lost as unanswered } from '@/utils/errorText'
import { approvalTarget } from '@/composables/useAprobaciones'
import { assistantOn } from '@/components/assistant/assistantDoor'
import {
  assistant,
  openAssistant,
  useAssistantContext,
} from '@/components/assistant/useAssistant'
import PendienteMuelleDoor from '@/components/pendientes/PendienteMuelleDoor.vue'
import PendienteMuelleStatus from '@/components/pendientes/PendienteMuelleStatus.vue'
import {
  continueMuelle,
  handToMuelle,
  muelleBeat,
  muelleOpen,
} from '@/components/pendientes/pendienteMuelle'
import {
  CHECK_LINE,
  canCreateOn,
  checklistText,
  datePresets,
  dueText,
  lateText,
  parseQuery,
  pendienteError,
  pendienteRoute,
  pendientesApi,
  SOURCE_SLUGS,
  priorityLabel,
  referenceTarget,
  reminderText,
  repeatLabel,
  rowKey,
  sourceLabel,
  sourceSlug,
  stateLabel,
} from '@/composables/usePendientes'
import {
  answerLost,
  pendienteToast,
  usePendienteActions,
} from '@/composables/usePendienteActions'
import LucideCircleCheckBig from '~icons/lucide/circle-check-big'
import LucideCalendar from '~icons/lucide/calendar'
import LucidePen from '~icons/lucide/pen'
import LucideEllipsis from '~icons/lucide/ellipsis'
import LucidePlus from '~icons/lucide/plus'
import LucideBot from '~icons/lucide/bot'

const RecordActivity = defineAsyncComponent(
  () => import('@/components/documentos/RecordActivity.vue'),
)
const CustomFieldsSection = defineAsyncComponent(
  () => import('@/components/campos/CustomFieldsSection.vue'),
)

const props = defineProps({
  doctype: { type: String, default: '' },
  name: { type: String, required: true },
  /** Phone record page: the next step docks in the shell's command bar. */
  docked: { type: Boolean, default: false },
  /** Room for two columns of details (record page on a tablet or desktop). */
  wide: { type: Boolean, default: true },
  /** True on the full Pendiente page (filled button); false in the desktop split (tonal). */
  primary: { type: Boolean, default: true },
})
const emit = defineEmits(['loaded', 'changed', 'redirect'])
const DocumentChainStrip = defineAsyncComponent(
  () => import('@/components/common/DocumentChainStrip.vue'),
)
const RecordQuickButtons = defineAsyncComponent(
  () => import('@/components/disparadores/RecordQuickButtons.vue'),
)
const route = useRoute(),
  router = useRouter()
const row = ref(null),
  approval = ref(null),
  loading = ref(false),
  problem = ref(null),
  completeOpen = ref(false),
  createOpen = ref(false),
  editOpen = ref(false),
  editFocus = ref(''),
  recordActivity = ref(null),
  cameraInput = ref(null),
  fileInput = ref(null)
const boot = computed(() => shellBoot.value?.modules?.pendientes || null)
const today = computed(() => boot.value?.today || '')
// The saved copy is on screen while the fresh read runs: nothing acts on it.
// A tap never holds the page: it answers at once and its write queues.
const copy = ref(false)
const busy = computed(() => copy.value)
const canAct = computed(
  () => Boolean(row.value?.can_change) && !row.value?.cancelled,
)
// Cancelled work is not completable, but whoever may change it can reopen it.
const canReopen = computed(
  () => Boolean(row.value?.can_change) && row.value?.status === 'Closed',
)
const reference = computed(() => {
  const target = referenceTarget(row.value)
  // No Desk dead ends from a phone: a record without a shell page is a label.
  return target?.href && globalThis.innerWidth < 1024 ? null : target
})
// «Contacto», «Trato»…: the linked record says what it is (pattern 6).
const referenceKind = computed(
  () => kindLabel(row.value?.reference_type) || __('Record'),
)
const referenceName = computed(
  () => row.value?.reference_label || row.value?.reference_name || '',
)
const assigneeText = computed(() =>
  row.value.mine
    ? __('Me')
    : row.value.assigned_to_name || personName(row.value.assigned_to) || '—',
)
const statusText = computed(() => {
  const value = row.value
  if (value.cancelled) return __('Cancelled')
  if (value.status === 'Closed') return __('Completed')
  if (['in_progress', 'blocked', 'backlog'].includes(value.state))
    return stateLabel(value.state)
  return value.group === 'overdue' ? __('Late') : stateLabel('open')
})
const statusClass = computed(() => {
  const value = row.value
  if (value.status === 'Closed') return 'bg-surface-green-1 text-ink-green-7'
  if (value.state === 'blocked' || value.group === 'overdue')
    return 'bg-surface-red-1 text-ink-red-7'
  return 'bg-surface-blue-1 text-ink-blue-7'
})
const rowFiles = computed(() =>
  (row.value?.files || []).map((file) => ({
    name: file.name,
    file_name: file.file_name,
    file_url: file.url || file.file_url,
    preview: file.preview || '',
  })),
)
function dueRelative(target) {
  if (target?.group === 'overdue') {
    const text = lateText({ ...target, time: '' }, today.value)
    return text ? text.charAt(0).toLowerCase() + text.slice(1) : ''
  }
  return dueText({ ...target, time: '' }, today.value)
}
const moreOptions = computed(() => {
  const value = row.value
  const states = (value?.states || [])
    .filter((state) => !['done', value.state].includes(state))
    .map((state) => ({
      label:
        state === 'cancelled'
          ? __('Cancel pendiente')
          : __('Mark as: {0}', [stateLabel(state)]),
      icon: state === 'cancelled' ? 'x-circle' : 'circle',
      onClick: () => setState(state),
    }))
  const muelle =
    phone.value && props.docked && assistantOn.value && value
      ? [
          muelleOpen(value.muelle)
            ? {
                label: __('See how Muelle is doing'),
                icon: LucideBot,
                onClick: () => openMuelle(),
              }
            : {
                label: __('Let Muelle do it'),
                icon: LucideBot,
                onClick: () => handOver(),
              },
        ]
      : []
  return [
    {
      label: __('Done and schedule next'),
      icon: LucideCircleCheckBig,
      onClick: () => (completeOpen.value = true),
    },
    ...muelle,
    ...datePresets(today.value)
      .filter((preset) => preset.value !== value?.date)
      .map((preset) => ({
        label: __('Reschedule: {0}', [preset.label]),
        icon: LucideCalendar,
        onClick: () => reschedule(preset.value),
      })),
    ...states,
  ]
})

// «Pregúntale a Muelle» knows which pendiente this is, not just the route (S2c).
useAssistantContext(() =>
  row.value
    ? {
        doctype: row.value.doctype || props.doctype,
        name: String(row.value.name || props.name),
        title: row.value.description,
      }
    : null,
)

// Only the latest request for this record may fill the screen.
let generation = 0
async function load() {
  const current = ++generation
  if (row.value && !showing(row.value)) row.value = null
  approval.value = null
  if (!props.doctype) {
    row.value = null
    problem.value = {
      kind: 'missing',
      title: __('Unknown pendiente link'),
      detail: __('Open it again from your list.'),
    }
    return
  }
  loading.value = true
  problem.value = null
  try {
    const args = { doctype: props.doctype, name: props.name }
    const response = await loadRecord(
      'Pendiente',
      { source: SOURCE_SLUGS[props.doctype], name: props.name },
      {
        read: async () => {
          await loadShell().catch(() => null)
          return pendientesApi('item', args)
        },
        paint: (saved) => {
          if (current !== generation || row.value) return
          row.value = saved
          copy.value = true
          emit('loaded', saved)
        },
      },
    )
    if (current !== generation) return
    copy.value = false
    if (response.redirect) {
      emit('redirect', response.redirect)
      return
    }
    if (response.approval) {
      row.value = null
      approval.value = response.approval
      return
    }
    row.value = response
    emit('loaded', response)
  } catch (error) {
    if (current !== generation) return
    if (copy.value) row.value = null
    copy.value = false
    problem.value = pendienteError(error)
  } finally {
    if (current === generation) loading.value = false
  }
}
// The page's taps (done, reopen, a date, a state, a subtask) go through the
// list's actions: the page answers at once, the writes queue with the version
// each answer leaves, a refusal puts the page back and says why, and the
// pendiente is read once a run of taps has settled.
const actions = usePendienteActions({
  locate: (key) => (row.value && rowKey(row.value) === key ? row.value : null),
  replace: patchShown,
  place: placeNext,
  settle: settleRead,
  today: () => today.value,
  settleMs: 600,
  slideMs: 0,
})
function patchShown(key, patch) {
  if (!row.value || rowKey(row.value) !== key) return () => {}
  const kept = Object.fromEntries(
    Object.keys(patch).map((field) => [field, row.value[field]]),
  )
  row.value = { ...row.value, ...patch }
  // The list beside it (desktop) moves the row at once.
  emit('changed', row.value)
  return () => {
    if (!row.value || rowKey(row.value) !== key) return
    row.value = { ...row.value, ...kept }
    emit('changed', row.value)
  }
}
// A new pendiente on this record shows in «Siguiente en…» at once, still saving.
function placeNext(temp) {
  const target = row.value
  if (
    !target?.reference_name ||
    temp.reference_type !== target.reference_type ||
    temp.reference_name !== target.reference_name
  )
    return null
  const key = rowKey(temp)
  row.value = { ...target, next: [...(target.next || []), temp] }
  return (real) => {
    if (!row.value?.next) return
    const next = row.value.next.flatMap((task) =>
      rowKey(task) !== key ? [task] : real ? [real] : [],
    )
    row.value = { ...row.value, next }
  }
}
// After a run: the whole pendiente once (its activity, its next work). A read
// that failed stays owed: it goes again when the connection or the tab is back.
let readOwed = false
async function settleRead() {
  const target = row.value
  readOwed = false
  if (!target || !showing(target)) return
  const from = actions.writes.readFrom()
  try {
    const fresh = await pendientesApi('item', {
      doctype: target.doctype,
      name: String(target.name),
    })
    if (!actions.writes.isFresh(from) || !showing(fresh)) return
    if (!showing(row.value)) return
    row.value = withUploads(fresh)
  } catch {
    readOwed = true
  }
}
const owedRead = () => {
  if (readOwed && document.visibilityState !== 'hidden') settleRead()
}
useEventListener(window, 'online', owedRead)
useEventListener(document, 'visibilitychange', owedRead)
function markDone() {
  if (row.value && !copy.value) actions.complete(row.value)
}
function reopen(target = row.value) {
  if (target && !copy.value) actions.reopen(target)
}
function reschedule(date) {
  if (row.value && !copy.value) actions.reschedule(row.value, date)
}
function setState(state) {
  if (row.value && !copy.value) actions.move(row.value, state)
}
const newItem = ref('')
// «Agregar subtarea»: the line shows at once; a refusal gives the words back.
async function addItem() {
  const text = newItem.value.trim()
  const target = row.value
  if (!text || !target || copy.value) return
  const notes = String(target.notes_text || '').replace(/\s+$/, '')
  const line = `- [ ] ${text}`
  const checklist = target.checklist || []
  newItem.value = ''
  const answer = await actions.edit(
    target,
    { notes: `${notes ? `${notes}\n` : ''}${line}` },
    {
      notes_text: `${notes ? `${notes}\n` : ''}${line}`,
      checklist: [
        ...checklist,
        { index: checklist.length, text, checked: false },
      ],
    },
  )
  if (!answer && !newItem.value) newItem.value = text
}
function tick(item) {
  const target = row.value
  if (!target || copy.value) return
  // The notes keep the tick too, so a subtask added next keeps it.
  const notes = toggleLine(target.notes_text, item.index, !item.checked)
  actions.step(
    target,
    item,
    'checklist',
    notes === null ? null : { notes_text: notes },
  )
}
// The index-th «- [ ]» line of the notes, ticked or not (null: not found).
function toggleLine(text, index, checked) {
  const lines = String(text || '').split('\n')
  let seen = -1
  for (const [at, line] of lines.entries()) {
    if (!CHECK_LINE.test(line)) continue
    seen += 1
    if (seen !== index) continue
    lines[at] = line.replace(/\[[ xX]\]/, checked ? '[x]' : '[ ]')
    return lines.join('\n')
  }
  return null
}
// A photo or a file shows in RecordActivity at the tap, from this phone,
// while it goes up cut to 2000 px via uploadAttachment; the server's answer
// files it with no extra read of the record. A refusal keeps the tile with
// the server's reason, and a lost answer offers «Reintentar».
const uploads = ref([])
const uploading = computed(() =>
  uploads.value.filter((entry) => showing(entry.target)),
)
const previews = []
let uploadId = 0
function upload(event) {
  const file = event.target.files?.[0]
  event.target.value = ''
  if (!file || !row.value || copy.value) return
  const image = /^image\//.test(file.type || '')
  const preview = image ? URL.createObjectURL(file) : ''
  if (preview) previews.push(preview)
  const entry = reactive({
    key: `subiendo-${++uploadId}`,
    file,
    file_name: file.name || 'foto.jpg',
    is_image: image,
    preview,
    failed: '',
    lost: false,
    target: { doctype: row.value.doctype, name: String(row.value.name) },
    // The files already there: a read after a lost answer tells this one apart.
    before: new Set((row.value.files || []).map((item) => item.name)),
  })
  uploads.value = [...uploads.value, entry]
  sendFile(entry)
}
async function sendFile(entry) {
  entry.failed = ''
  entry.lost = false
  try {
    // A photo goes up cut to the kit's size (2000 px), never as the camera took it.
    const file = entry.is_image ? await prepareImage(entry.file) : entry.file
    entry.file = file
    const saved =
      (await uploadAttachment({
        doctype: entry.target.doctype,
        name: entry.target.name,
        file,
      })) || {}
    filed(entry, {
      name: saved.name,
      file_name: saved.file_name,
      url: saved.file_url,
    })
  } catch (error) {
    const reason = pendienteError(error)
    // A reasoned «no» (too big, not allowed) meets the same file again.
    const lost = answerLost(error, reason.kind)
    // A lost answer may hide a file the server kept: one read says which.
    const kept = lost ? await keptMeanwhile(entry) : false
    if (kept) return
    entry.lost = lost
    // Lost: «Reintentar» says the rest; when that read got no answer either, the line says so.
    entry.failed = !lost
      ? errorText(error) || __('Try again.')
      : kept === null
        ? __('No connection')
        : __('Not uploaded')
  }
}
// The server's file takes the upload's place in RecordActivity.
function filed(entry, saved) {
  dropUpload(entry)
  if (!showing(entry.target) || !showing(row.value)) return
  const item = {
    name: saved.name || entry.key,
    file_name: saved.file_name || entry.file_name,
    url: saved.url || entry.preview,
    file_url: saved.url || entry.preview,
    is_image: entry.is_image,
    preview: entry.preview,
    uploaded: true,
  }
  row.value = {
    ...row.value,
    files: [...(row.value.files || []), item],
  }
  recordActivity.value?.addAttachment(item)
  toast.success(__('File attached'))
}
// null: that read got no answer either.
async function keptMeanwhile(entry) {
  const name = entry.file?.name || entry.file_name
  try {
    const fresh = await pendientesApi('item', { ...entry.target })
    const kept = (fresh.files || []).find(
      (item) => !entry.before.has(item.name) && item.file_name === name,
    )
    if (kept) filed(entry, kept)
    return Boolean(kept)
  } catch (error) {
    return unanswered(error) ? null : false
  }
}
// A read that started before an upload's answer lacks its file: it stays.
function withUploads(fresh) {
  const names = new Set((fresh.files || []).map((file) => file.name))
  const kept = (row.value?.files || []).filter(
    (file) => file.uploaded && !names.has(file.name),
  )
  return kept.length
    ? { ...fresh, files: [...(fresh.files || []), ...kept] }
    : fresh
}
function dropUpload(entry) {
  uploads.value = uploads.value.filter((item) => item.key !== entry.key)
}
onBeforeUnmount(() => {
  for (const url of previews) URL.revokeObjectURL(url)
})
function edit(focus = '') {
  if (copy.value) return
  editFocus.value = focus
  editOpen.value = true
}
// The page took the edit at the tap; the read after the run brings the rest.
function saved() {
  toast.success(__('Pendiente saved'))
}
function showing(item) {
  return (
    Boolean(item) &&
    item.doctype === props.doctype &&
    String(item.name) === props.name
  )
}
function afterComplete(response) {
  toast.success(
    response.created
      ? __('Done. Next pendiente scheduled.')
      : __('Pendiente completed'),
  )
}
function openReference() {
  const target = reference.value
  if (target?.to) router.push(target.to)
  else if (target?.href) window.location.assign(target.href)
}
// The owner screen of an ask, with the way back to the approval list.
const approvalOpen = computed(() =>
  approval.value?.url
    ? approvalTarget(
        { url: approval.value.url },
        parseQuery(
          Object.fromEntries(
            new URL(approval.value.list, 'https://muelle.invalid').searchParams,
          ),
        ),
      )
    : null,
)
function openApproval() {
  const target = approvalOpen.value
  if (target?.to) router.push(target.to)
  else if (target?.href) window.location.assign(target.href)
}
function reloadAfterConflict() {
  completeOpen.value = false
  load()
}

// «Que lo haga Muelle» (doco pendientes/muelle.py): the assistant takes the
// pendiente as an encargo and works it in the person's conversation, so the
// worker can hand over several and keep going; the page follows it.
const continuing = ref(false)
// The card says Muelle is starting at the tap; the hand-off queues behind the
// page's taps and its answer says how it goes. A refusal takes the card back
// with the reason; a hand-off whose answer was lost goes again with its id.
let handing = 0,
  muelleTicket = null
function handOver() {
  const target = row.value
  if (busy.value || !target) return
  const where = { doctype: target.doctype, name: String(target.name) }
  muelleTicket = stableRequest(muelleTicket, where)
  const ticket = muelleTicket
  const before = target.muelle
  problem.value = null
  handing++
  patchShown(rowKey(target), { muelle: { estado: 'Programado' } })
  actions.writes.run(
    async () => {
      try {
        const response = await handToMuelle(where, ticket.id)
        if (muelleTicket === ticket) muelleTicket = null
        if (showing(response.row) && showing(row.value)) {
          row.value = {
            ...row.value,
            muelle: response.row.muelle,
            timeline: response.row.timeline,
          }
          // The list beside it (desktop) marks the row at once.
          emit('changed', row.value)
        }
        toast.success(
          response.started
            ? __('Muelle is on it')
            : __('Muelle was already on it'),
          {
            duration: 8000,
            action: { label: __('See', null, 'Muelle'), onClick: openMuelle },
          },
        )
      } catch (error) {
        const reason = pendienteError(error)
        if (muelleTicket === ticket && !answerLost(error, reason.kind))
          muelleTicket = null
        if (showing(row.value) && showing(where)) {
          patchShown(rowKey(where), { muelle: before })
          problem.value = reason
        } else pendienteToast(error, { reason })
      } finally {
        handing--
      }
    },
    { settle: false },
  )
}
function openMuelle() {
  // The page's context (useAssistantContext above) names this pendiente.
  openAssistant()
}
async function continueEncargo() {
  const encargo = row.value?.muelle?.encargo
  if (!encargo || continuing.value) return
  continuing.value = true
  problem.value = null
  try {
    await continueMuelle(encargo)
    toast.success(__('Muelle continues in a minute'))
    await followMuelle()
  } catch (error) {
    problem.value = pendienteError(error)
  } finally {
    continuing.value = false
  }
}
// An open dialog keeps the row it opened with.
const settled = () =>
  !busy.value &&
  !handing &&
  !editOpen.value &&
  !completeOpen.value &&
  !createOpen.value
// A quiet read while Muelle has it: no spinner, nothing disabled; the whole
// row only when the pendiente itself changed (a card closed it, say).
async function followMuelle() {
  const target = row.value
  if (!target || !settled() || document.visibilityState === 'hidden') return
  try {
    const fresh = await pendientesApi('item', {
      doctype: target.doctype,
      name: String(target.name),
    })
    if (row.value !== target || !showing(fresh) || !settled()) return
    row.value =
      fresh.modified === target.modified
        ? { ...target, muelle: fresh.muelle, timeline: fresh.timeline }
        : withUploads(fresh)
  } catch {
    // The next beat reads it again.
  }
}
let beat = null
watch(
  () => muelleBeat(row.value?.muelle),
  (every) => {
    clearInterval(beat)
    beat = every ? setInterval(followMuelle, every) : null
  },
)
// Back from the conversation, the page says where it stands at once.
watch(
  () => assistant.open,
  (open) => {
    if (!open && row.value?.muelle) followMuelle()
  },
)
onBeforeUnmount(() => clearInterval(beat))
watch(() => [props.doctype, props.name], load, { immediate: true })
defineExpose({
  load,
  row,
  sourceSlug,
  edit,
  canAct,
  busy,
  statusText,
  statusClass,
  moreOptions,
})
</script>
