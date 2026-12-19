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
import { nextTick, reactive, ref, watch } from 'vue'
import { Button, Dialog, FormControl } from 'frappe-ui'
import DateField from '@/components/ui/DateField.vue'
import { stableRequest } from '@/utils/contactos'
import {
  datePresets,
  priorityLabel,
  rowKey,
  savesAsSalesTask,
  tempRow,
} from '@/composables/usePendientes'
import { sheetActions, sheetRefusal } from '@/composables/usePendienteActions'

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
// The page's actions mark the row done at the tap and queue the write.
const actions = sheetActions()
// saved once: a second tap while the dialog leaves saves nothing more
let sent = false
// a refused save opens the dialog again as typed, with the reason
const refusal = sheetRefusal({
  isOpen: () => props.modelValue,
  reopen: () => emit('update:modelValue', true),
})
// A new task resets the form; reopening the same task keeps unsaved text.
watch(
  () => [props.modelValue, props.row?.doctype, props.row?.name],
  ([open], previous) => {
    if (!open) return
    sent = false
    if (refusal.opening()) return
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
// their request id, so a lost answer never schedules a second follow-up. A
// refusal opens the dialog again on them, unless it is on another row by then.
function save() {
  const row = props.row
  if (!row || sent) return
  if (scheduleNext.value && !next.description.trim()) return
  const typed = {
    result: result.value,
    scheduleNext: scheduleNext.value,
    next: { ...next },
  }
  const key = rowKey(row)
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
  const today = props.today
  const refused = refusal.refused({
    forget: () => {
      if (receipt === ticket) receipt = null
    },
    restore: (reason) => {
      result.value = typed.result
      scheduleNext.value = typed.scheduleNext
      Object.assign(next, typed.next)
      problem.value = reason
    },
    holds: () => rowKey(props.row) === key,
    retry: () => send(),
  })
  const send = () =>
    actions
      .finish(
        row,
        args,
        args.next_task && nextRow(row, args.next_task, today),
        {
          ticket,
          refused,
        },
      )
      .then((answer) => {
        if (!answer) return
        if (receipt === ticket) receipt = null
        emit('done', answer)
      })
  send()
}

// The next pendiente on the page while it saves: on the same record, for me.
function nextRow(row, task, today) {
  const crm = row.doctype === 'CRM Task' || savesAsSalesTask(row)
  return tempRow(
    {
      doctype: crm ? 'CRM Task' : 'ToDo',
      description: task.description,
      date: task.date || null,
      time: null,
      priority: task.priority,
      reference_type: row.reference_type || null,
      reference_name: row.reference_name || null,
      reference_label: row.reference_label || null,
    },
    today,
  )
}
</script>
