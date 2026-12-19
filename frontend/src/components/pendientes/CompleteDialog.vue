<template>
  <Dialog
    :model-value="modelValue"
    :title="scheduleNext ? __('Done and schedule next') : __('Mark done')"
    @update:model-value="$emit('update:modelValue', $event)"
  >
    <template #default>
      <form class="space-y-4" @submit.prevent="save">
        <p class="text-base text-ink-gray-8">{{ row?.description }}</p>
        <p v-if="row?.reference_label" class="text-sm text-ink-gray-6">
          {{ __('On {0}', [row.reference_label]) }}
        </p>
        <FormControl
          v-model="result"
          type="textarea"
          :label="__('Outcome (optional)')"
          :placeholder="__('What happened? It is saved on the record.')"
          :rows="2"
        />
        <FormControl
          v-model="scheduleNext"
          type="checkbox"
          :label="__('Schedule the next pendiente on this record')"
        />
        <fieldset v-if="scheduleNext" class="space-y-3">
          <legend class="sr-only">{{ __('Next pendiente') }}</legend>
          <FormControl
            ref="nextInput"
            v-model="next.description"
            :label="__('What comes next?')"
            :placeholder="__('Call to confirm, send the invoice…')"
          />
          <div class="space-y-1.5">
            <span class="block text-xs text-ink-gray-5">{{ __('Due') }}</span>
            <DateField v-model="next.date" mode="date" :label="__('Due')" />
          </div>
          <FormControl
            v-model="next.priority"
            type="select"
            :label="__('Priority')"
            :options="priorityOptions"
          />
        </fieldset>
        <div
          v-if="problem"
          role="alert"
          class="rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7"
        >
          <strong>{{ problem.title }}.</strong> {{ problem.detail }}
          <div class="mt-2 flex flex-wrap gap-2">
            <Button
              v-if="problem.kind === 'conflict'"
              :label="__('Load current version')"
              @click="$emit('reload')"
            />
            <Button v-else :label="__('Retry')" @click="save" />
          </div>
        </div>
        <div class="flex flex-wrap justify-end gap-2">
          <Button
            :label="__('Cancel')"
            @click="$emit('update:modelValue', false)"
          />
          <Button
            type="submit"
            variant="solid"
            :disabled="scheduleNext && !next.description.trim()"
            :label="scheduleNext ? __('Done and schedule') : __('Mark done')"
          />
        </div>
        <p
          v-if="scheduleNext && !next.description.trim()"
          class="text-right text-sm text-ink-gray-6"
        >
          {{ __('Write what comes next to schedule it.') }}
        </p>
      </form>
    </template>
  </Dialog>
</template>
<script setup>
import { inject, nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { Button, Dialog, FormControl, toast } from 'frappe-ui'
import DateField from '@/components/ui/DateField.vue'
import { stableRequest } from '@/utils/contactos'
import {
  datePresets,
  groupOf,
  priorityLabel,
  savesAsSalesTask,
} from '@/composables/usePendientes'
import {
  PENDIENTE_ACTIONS,
  answerLost,
  usePendienteActions,
} from '@/composables/usePendienteActions'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  row: { type: Object, default: null },
  today: { type: String, default: '' },
  withNext: { type: Boolean, default: false },
})
const emit = defineEmits(['update:modelValue', 'done', 'reload'])
const result = ref(''),
  scheduleNext = ref(false),
  problem = ref(null),
  nextInput = ref(null)
const next = reactive({ description: '', date: '', priority: 'Medium' })
const priorityOptions = ['High', 'Medium', 'Low'].map((value) => ({
  label: priorityLabel(value),
  value,
}))
let receipt = null
// The page's actions mark the row done at the tap and queue the write; opened
// anywhere else, the dialog keeps a queue of its own.
const actions =
  inject(PENDIENTE_ACTIONS, null) ||
  usePendienteActions({ locate: () => null, replace: () => () => {} })
// saved once: a second tap while the dialog leaves saves nothing more
let sent = false
// a refused save opens the dialog again as typed, with the reason
let reopening = false
let gone = false
onBeforeUnmount(() => (gone = true))
// A new task resets the form; reopening the same task keeps unsaved text.
watch(
  () => [props.modelValue, props.row?.doctype, props.row?.name],
  ([open], previous) => {
    if (!open) return
    sent = false
    if (reopening) {
      reopening = false
      return
    }
    const same =
      previous &&
      previous[1] === props.row?.doctype &&
      previous[2] === props.row?.name
    if (!same) {
      result.value = ''
      next.description = ''
      next.priority = props.row?.priority || 'Medium'
      next.date = datePresets(props.today)[1]?.value || ''
      receipt = null
    }
    scheduleNext.value = props.withNext || scheduleNext.value
    problem.value = null
  },
  { immediate: true },
)
watch(scheduleNext, async (value) => {
  if (value) {
    await nextTick()
    nextInput.value?.$el?.querySelector?.('input')?.focus()
  }
})
// The row is done at the tap (and its next one in place) and the dialog
// closes; the write queues behind the page's other taps. The same words keep
// their request id, so a lost answer never schedules a second follow-up.
function save() {
  const row = props.row
  if (!row || sent) return
  if (scheduleNext.value && !next.description.trim()) return
  const args = {
    result: result.value.trim(),
    next_task: scheduleNext.value
      ? {
          description: next.description.trim(),
          date: next.date,
          priority: next.priority,
        }
      : null,
  }
  receipt = stableRequest(receipt, {
    doctype: row.doctype,
    name: String(row.name),
    ...args,
  })
  const ticket = receipt
  sent = true
  problem.value = null
  emit('update:modelValue', false)
  actions
    .finish(row, args, args.next_task && nextRow(row, args.next_task), {
      ticket,
      refused: (reason, error) => {
        if (receipt === ticket && !(error && answerLost(error, reason.kind)))
          receipt = null
        const say = () => toast.error(`${reason.title}. ${reason.detail}`)
        if (gone || props.modelValue) return say()
        problem.value = reason
        reopening = true
        emit('update:modelValue', true)
        // A page that does not open it again still hears why.
        nextTick(() => {
          if (props.modelValue || !reopening) return
          reopening = false
          say()
        })
      },
    })
    .then((answer) => {
      if (!answer) return
      if (receipt === ticket) receipt = null
      emit('done', answer)
    })
}

// The next pendiente on the page while it saves: on the same record, for me.
let tempId = 0
function nextRow(row, task) {
  const crm = row.doctype === 'CRM Task' || savesAsSalesTask(row)
  const temp = {
    doctype: crm ? 'CRM Task' : 'ToDo',
    name: `siguiente-${++tempId}`,
    description: task.description,
    date: task.date || null,
    time: null,
    priority: task.priority,
    status: 'Open',
    state: 'open',
    cancelled: false,
    mine: true,
    reference_type: row.reference_type || null,
    reference_name: row.reference_name || null,
    reference_label: row.reference_label || null,
    steps: [],
    pending: true,
  }
  temp.group = groupOf(temp, props.today)
  return temp
}
</script>
