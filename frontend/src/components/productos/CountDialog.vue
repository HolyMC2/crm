<template>
  <Dialog v-model="open" :title="title">
    <template #default>
      <div class="space-y-4">
        <p class="text-sm text-ink-gray-7">
          {{
            task
              ? __(
                  'The count stays the same; another person counts it in Escáner.',
                )
              : __(
                  'Stock is corrected by counting it. The person counts in Escáner and the difference is reviewed before the stock changes.',
                )
          }}
        </p>
        <FormControl
          v-if="!task && groups.length > 1"
          v-model="warehouse"
          type="select"
          :label="__('Store', null, 'Productos')"
          :options="[
            { label: __('Choose a store'), value: '' },
            ...groups.map((g) => ({
              label:
                g.items.length > 1
                  ? __('{0} ({1} products)', [g.label, g.items.length])
                  : g.label,
              value: g.warehouse,
            })),
          ]"
        />
        <p v-if="!task && items.length" class="text-sm text-ink-gray-8">
          {{
            items.length === 1
              ? __('{0} in {1}', [items[0].title || items[0].name, storeLabel])
              : __('{0} products in {1}', [items.length, storeLabel])
          }}
          <span
            v-if="groups.length > 1"
            class="block text-xs text-ink-gray-6"
            >{{
              __(
                'One store at a time: the products of the other stores stay selected.',
              )
            }}</span
          >
        </p>
        <p v-if="loading" role="status" class="text-sm text-ink-gray-6">
          {{ __('Looking for who can count…') }}
        </p>
        <template v-else-if="options && options.mode === 'ask'">
          <p class="rounded-6 bg-surface-amber-1 p-3 text-sm text-ink-amber-7">
            {{ options.reason }}
          </p>
          <FormControl
            v-if="options.managers?.length"
            v-model="assignee"
            type="select"
            :label="__('Who assigns counts there')"
            :options="[
              { label: __('Choose a person'), value: '' },
              ...options.managers.map((m) => ({
                label: m.full_name,
                value: m.user,
              })),
            ]"
          />
          <p v-else class="rounded-6 bg-surface-gray-2 p-3 text-sm">
            {{
              __(
                'Nobody manages counts in this store yet: the request goes to the administrators.',
              )
            }}
          </p>
          <FormControl
            v-model="note"
            type="textarea"
            :label="__('Note (optional)')"
            :placeholder="__('E.g. we sold more than we had')"
          />
        </template>
        <template v-else-if="options">
          <FormControl
            v-if="options.workers?.length"
            v-model="assignee"
            type="select"
            :label="__('Who counts')"
            :options="[
              { label: __('Choose a person'), value: '' },
              ...options.workers
                .filter((w) => !task || w.user !== task.assigned_to)
                .map((w) => ({
                  label: workerLabel(w),
                  value: w.user,
                })),
            ]"
          />
          <p v-else class="rounded-6 bg-surface-gray-2 p-3 text-sm">
            {{
              __(
                'Nobody can count in this store yet. Ask your manager to give a counter access to it in Escáner.',
              )
            }}
          </p>
          <p
            v-for="row in options.excluded || []"
            :key="row.user"
            class="text-sm text-ink-gray-6"
          >
            {{ __('{0}: {1}', [row.full_name, row.reason]) }}
          </p>
          <template v-if="!task">
            <template v-if="asList">
              <FormControl
                v-model="listName"
                type="text"
                :maxlength="options.list.label_max"
                :label="__('List name')"
                :placeholder="__('E.g. iPhone screens')"
                :description="
                  __(
                    'One count with this name: it lands in their Pendientes and you hear when it is sent. Leave it empty to ask a recount of each product instead.',
                  )
                "
              />
              <FormControl
                v-if="listName.trim()"
                v-model="repeat"
                type="select"
                :label="__('Repeat')"
                :options="repeatOptions"
              />
            </template>
            <FormControl
              v-model="day"
              type="date"
              :label="__('Count on')"
              :min="options.today"
              :max="options.max_date"
            />
            <FormControl
              v-model="note"
              type="textarea"
              :label="__('Note (optional)')"
              :placeholder="__('E.g. check the back shelf too')"
            />
          </template>
        </template>
        <p v-if="problem" role="alert" class="text-sm text-ink-red-7">
          {{ problem }}
        </p>
        <div v-if="sent" role="status" class="text-sm text-ink-green-7">
          <p>{{ sent.text }}</p>
          <p
            v-for="(line, index) in sent.skipped"
            :key="index"
            class="text-ink-gray-7"
          >
            {{ line }}
          </p>
        </div>
      </div>
    </template>
    <template #actions>
      <div class="flex flex-wrap justify-end gap-2">
        <Button
          :label="__('Close', null, 'Productos')"
          class="min-h-11 sm:min-h-8"
          @click="open = false"
        />
        <Button
          variant="solid"
          class="min-h-11 sm:min-h-8"
          :label="sendLabel"
          :loading="sending"
          :disabled="!canSend"
          @click="submit"
        />
      </div>
    </template>
  </Dialog>
</template>
<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { Button, Dialog, FormControl } from 'frappe-ui'
import {
  nothingAsked,
  outcomeUnknown,
  problemOf,
  productosApi,
  requestId,
  skippedLines,
  toastFailure,
} from '@/composables/useProductos'

// «Pedir conteo a…» for one or many products of a store: Escáner's own
// recount (its manager gate, counter rules and drift guard), optionally for a
// later day. Several products with a list name go as ONE list count by that
// name (repeated every 7, 14 or 30 days when asked), with the counter's
// Pendiente on it. A worker who cannot assign counts asks the store's conteo
// manager instead (a ToDo on the store). With `task`, «Reasignar» an open
// count. The review in Escáner turns a count into a Stock Reconciliation.
const props = defineProps({
  // [{ warehouse, label, items: [{ name, title }] }]
  groups: { type: Array, default: () => [] },
  store: { type: String, default: '' },
  // { task, warehouse, warehouse_label, assigned_to } to reassign it
  task: { type: Object, default: null },
  // The list name to offer for several products (the filter that found them).
  suggestedName: { type: String, default: '' },
  // The page's write ({ kind, method, args, name, day, said, titles }): with it the dialog
  // closes at the tap, the page says `said` and queues the call; a refusal
  // opens the dialog again as typed, with the reason. Without it the dialog
  // waits for Doco and says the answer itself.
  send: { type: Function, default: null },
})
// sent: Doco's answer with its `kind` and `text`, what the page says now.
const emit = defineEmits(['sent'])
const open = defineModel({ type: Boolean, default: false })
const warehouse = ref('')
const options = ref(null)
const loading = ref(false)
const sending = ref(false)
const assignee = ref('')
const note = ref('')
const day = ref('')
const listName = ref('')
const repeat = ref('0')
const problem = ref('')
const sent = ref(null)
let rid = requestId()
// Opened again by a refusal: what was typed, the people read and the reason stay.
let reopening = false
let gone = false
onBeforeUnmount(() => (gone = true))

const group = computed(() =>
  props.groups.find((g) => g.warehouse === warehouse.value),
)
const items = computed(() => group.value?.items || [])
// Several products a manager assigns go as one named list count.
const asList = computed(
  () =>
    !props.task &&
    options.value?.mode === 'assign' &&
    Boolean(options.value?.list) &&
    items.value.length > 1,
)
function repeatLabel(days) {
  if (days === 0) return __('Only once')
  if (days === 7) return __('Every week')
  if (days === 14) return __('Every two weeks')
  if (days === 30) return __('Every month')
  return __('Every {0} days', [days])
}
const repeatOptions = computed(() =>
  (options.value?.list?.repeat_days || [0]).map((days) => ({
    label: repeatLabel(days),
    value: String(days),
  })),
)
const storeLabel = computed(
  () =>
    group.value?.label || props.task?.warehouse_label || warehouse.value || '',
)
const title = computed(() =>
  props.task
    ? __('Reassign the count')
    : options.value?.mode === 'ask'
      ? __('Ask the manager for a count')
      : __('Ask for a count'),
)
const sendLabel = computed(() =>
  props.task
    ? __('Reassign')
    : options.value?.mode === 'ask'
      ? __('Send the request')
      : __('Ask for the count'),
)
const canSend = computed(() => {
  if (sent.value || !warehouse.value || !options.value) return false
  if (props.task) return Boolean(assignee.value)
  if (!items.value.length) return false
  if (options.value.mode === 'ask')
    return Boolean(assignee.value || !options.value.managers?.length)
  return Boolean(assignee.value)
})

function workerLabel(worker) {
  const conflicts = worker.conflicts?.length || 0
  if (worker.open_task && conflicts)
    return __('{0} (has a count today; counted the last difference of {1})', [
      worker.full_name,
      conflicts,
    ])
  if (worker.open_task) return __('{0} (has a count today)', [worker.full_name])
  if (conflicts)
    return __('{0} (counted the last difference of {1})', [
      worker.full_name,
      conflicts,
    ])
  return worker.full_name
}

watch(open, (value) => {
  if (!value) return
  if (reopening) {
    reopening = false
    return
  }
  sent.value = null
  problem.value = ''
  listName.value = props.suggestedName || ''
  repeat.value = '0'
  rid = requestId()
  const preferred = props.task?.warehouse || props.store
  const next = props.groups.some((g) => g.warehouse === preferred)
    ? preferred
    : props.task?.warehouse ||
      (props.groups.length === 1 ? props.groups[0].warehouse : '')
  // A new store reads its people in the watch below; the same one, here.
  if (next === warehouse.value) {
    if (next) loadOptions()
    else options.value = null
  }
  warehouse.value = next
})
watch(warehouse, (value, previous) => {
  if (!open.value || value === previous) return
  if (value) loadOptions()
  else options.value = null
})

async function loadOptions() {
  const keep = assignee.value
  options.value = null
  problem.value = ''
  loading.value = true
  try {
    options.value = await productosApi('count_options', {
      warehouse: warehouse.value,
      items: props.task ? [] : items.value.map((item) => item.name),
    })
    const people =
      options.value.mode === 'ask'
        ? options.value.managers || []
        : options.value.workers || []
    // The chosen person survives a reload when they are still offered.
    assignee.value = people.some((p) => p.user === keep) ? keep : ''
    if (!day.value || day.value < options.value.today)
      day.value = options.value.today || ''
  } catch (error) {
    problem.value = problemOf(error).detail
  } finally {
    loading.value = false
  }
}

// The chosen person as the dialog lists them.
function chosenName() {
  const people =
    options.value?.mode === 'ask'
      ? options.value.managers || []
      : options.value?.workers || []
  return people.find((p) => p.user === assignee.value)?.full_name || ''
}

/** The call the dialog sends, what the page says at the tap, and the products' names (`titles`) its answer's lines use. */
function request() {
  const name = chosenName()
  const titles = Object.fromEntries(
    items.value.map((item) => [item.name, item.title]),
  )
  if (props.task)
    return {
      kind: 'reassign',
      method: 'reassign_count',
      name,
      args: {
        request_id: rid,
        task: props.task.task,
        assignee: assignee.value,
      },
      said: __('Count reassigned to {0}.', [name]),
    }
  const products = items.value.map((item) => item.name)
  if (options.value.mode === 'ask')
    return {
      kind: 'ask',
      method: 'ask_count',
      name,
      args: {
        request_id: rid,
        warehouse: warehouse.value,
        items: products,
        assignee: assignee.value,
        note: note.value,
      },
      said: name
        ? __('Asked of {0}.', [name])
        : __('Asked of the administrators.'),
      titles,
    }
  const label = asList.value ? listName.value.trim() : ''
  return {
    kind: 'count',
    method: 'request_counts',
    name,
    day: day.value || options.value.today,
    args: {
      request_id: rid,
      warehouse: warehouse.value,
      items: products,
      assignee: assignee.value,
      note: note.value,
      date: day.value === options.value.today ? '' : day.value,
      label,
      repeat: label ? Number(repeat.value) : 0,
    },
    said: label
      ? __('List «{0}» asked of {1}.', [label, name])
      : __('Asked of {0}.', [name]),
    titles,
  }
}

/** What Doco's answer says, in the words the tap used. */
function answerText(kind, result) {
  if (kind === 'reassign')
    return __('Count reassigned to {0}.', [result.assigned_to_name])
  if (kind === 'ask')
    return result.already
      ? __(
          '{0} already had a request for this store; your list was added to it.',
          [result.assigned.join(', ')],
        )
      : __('Asked of {0}.', [result.assigned.join(', ')])
  if (result.label && result.existing)
    return __('{0} already has the list «{1}» that day; it stays as it was.', [
      result.assigned_to_name,
      result.label,
    ])
  if (result.label)
    return __('List «{0}» asked of {1}.', [
      result.label,
      result.assigned_to_name,
    ])
  return __('Asked of {0}.', [result.assigned_to_name])
}

/** Doco's answer with its `kind`, its `text`, its `request_id`, a line per product it could not ask and whether it `adds` to what the tap said. */
function answered(asked, result) {
  const lines = skippedLines(result.skipped, asked.titles)
  return {
    ...result,
    kind: asked.kind,
    request_id: asked.args.request_id,
    text: answerText(asked.kind, result),
    skipped: result.skipped || [],
    lines,
    adds: Boolean(
      lines.length || result.already || (result.label && result.existing),
    ),
  }
}

async function submit() {
  // A second tap while the dialog leaves sends nothing more.
  if (props.send && !open.value) return
  const asked = request()
  problem.value = ''
  if (props.send) return sendAtTap(asked)
  sending.value = true
  try {
    const result = await productosApi(asked.method, asked.args)
    // Nothing asked (each product skipped) reads as the refusal it is.
    const refusal = nothingAsked(asked, result)
    if (refusal) throw refusal
    const said = answered(asked, result)
    sent.value = { text: said.text, skipped: said.lines }
    emit('sent', said)
  } catch (error) {
    // The choice and the note stay; a lost answer keeps its request id.
    problem.value = problemOf(error).detail
    if (!outcomeUnknown(error)) rid = requestId()
  } finally {
    sending.value = false
  }
}

// What a refusal says when the dialog cannot come back with it.
const NOT_DONE = {
  count: () => __('Count not asked'),
  ask: () => __('Request not sent'),
  reassign: () => __('Count not reassigned'),
}

// The dialog closes at the tap; the page says it and queues the call. A
// refusal brings the dialog back with what was typed and Doco's reason; open
// again meanwhile, or on other products or another count, a toast says it.
async function sendAtTap(asked) {
  const typed = {
    warehouse: warehouse.value,
    assignee: assignee.value,
    note: note.value,
    day: day.value,
    listName: listName.value,
    repeat: repeat.value,
    options: options.value,
  }
  const task = props.task?.task || ''
  open.value = false
  try {
    const result = await props.send(asked)
    // The page undoes a count that asked nothing; this says it never was.
    const refusal = nothingAsked(asked, result)
    if (refusal) throw refusal
    if (result) emit('sent', answered(asked, result))
  } catch (error) {
    if (gone || open.value || !sameScope(task, asked)) {
      toastFailure(error, NOT_DONE[asked.kind]())
      return
    }
    // A lost answer goes again as the same request; a refused one, as a new one.
    rid = outcomeUnknown(error) ? asked.args.request_id : requestId()
    reopening = true
    options.value = typed.options
    warehouse.value = typed.warehouse
    assignee.value = typed.assignee
    note.value = typed.note
    day.value = typed.day
    listName.value = typed.listName
    repeat.value = typed.repeat
    problem.value = problemOf(error).detail
    open.value = true
  }
}

// The dialog still holds what was sent: the same count, or the same products
// of the same store.
function sameScope(task, asked) {
  if (task || props.task) return props.task?.task === task
  const products = props.groups.find(
    (g) => g.warehouse === asked.args.warehouse,
  )?.items
  return (
    products?.length === asked.args.items.length &&
    products.every((item) => asked.args.items.includes(item.name))
  )
}
</script>
