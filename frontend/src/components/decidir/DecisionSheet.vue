<template>
  <!-- The sheets of a decision card (/crm/decidir, the chat): «Después»
       (when, and Recordármelo | Hacerlo a esa hora), «Pasar a» (who, Que lo
       decida | Que lo haga, a date, a note), the editor (the card's own
       fields, «Otra cosa…» hands words to Muelle while the card waits) and
       the note a «No» or a decision takes; for many chosen cards also «Crear
       tarea» (one for all or one each) and «Reasignar». Each ends in one
       filled button; the page calls the door with what it says, and hands
       the sheet back as it was chosen (`draft`) when the door refuses. -->
  <BottomSheet
    :open="Boolean(mode)"
    :title="title"
    :subtitle="view?.title || ''"
    :dismissible="!busy"
    @update:open="(open) => !open && $emit('close')"
  >
    <!-- the message these words go in, as the customer will read it -->
    <template v-if="message" #header>
      <p
        ref="preview"
        class="max-h-[28dvh] overflow-y-auto whitespace-pre-line rounded-6 bg-surface-gray-2 px-4 py-2 text-sm leading-5 text-ink-gray-7"
        data-decidir-mensaje
      >
        <template v-for="(part, i) in message" :key="i"
          ><b
            v-if="part.key"
            class="font-semibold text-ink-gray-9"
            :data-dato="part.key"
            >{{ part.text }}</b
          ><template v-else>{{ part.text }}</template></template
        >
      </p>
    </template>

    <div v-if="mode === 'later'" class="space-y-4" data-sheet="later">
      <ChipGroup
        v-model="when"
        :label="__('When')"
        :options="presetOptions"
        clear-value=""
      />
      <Field
        v-model="at"
        type="datetime-local"
        :label="__('Another time')"
        data-autofocus
      />
      <Segmented
        v-if="canSchedule"
        v-model="laterMode"
        fit="content"
        :label="__('What happens then')"
        :options="[
          { value: 'recordar', label: __('Remind me') },
          { value: 'hacer', label: __('Do it then') },
        ]"
      />
    </div>

    <div
      v-else-if="mode === 'pass' || mode === 'task' || mode === 'reassign'"
      class="space-y-4"
      :data-sheet="mode"
    >
      <Segmented
        v-if="mode === 'task'"
        v-model="taskMode"
        :label="__('How many tasks')"
        :options="[
          { value: 'una', label: __('One for all') },
          { value: 'cada', label: __('One each') },
        ]"
      />
      <Segmented
        v-if="mode === 'pass'"
        v-model="passMode"
        :label="__('What they do')"
        :options="[
          { value: 'decida', label: __('They decide') },
          { value: 'haga', label: __('They do it') },
        ]"
      />
      <Field
        v-model="search"
        type="search"
        :label="__('Person')"
        autocomplete="off"
      />
      <ul class="-mx-4" data-testid="decidir-people">
        <li v-for="person in people" :key="person.user">
          <ListRow
            :avatar="person.name"
            :title="person.name"
            :selected="person.user === who"
            @click="who = person.user"
          />
        </li>
        <li
          v-if="!loadingPeople && !people.length"
          class="px-4 py-2 text-sm text-ink-gray-6"
        >
          {{ __('Nobody on your team is called that.') }}
        </li>
      </ul>
      <Field
        v-if="(mode === 'pass' && passMode === 'haga') || mode === 'task'"
        v-model="date"
        type="date"
        :label="__('By')"
      />
      <Field
        v-if="mode !== 'reassign'"
        v-model="note"
        type="textarea"
        :rows="2"
        :label="__('Note')"
      />
    </div>

    <div v-else-if="mode === 'edit'" class="space-y-3" data-sheet="edit">
      <Field
        v-for="(field, i) in fields"
        :key="field.key"
        v-model="values[field.key]"
        :type="fieldType(field)"
        :rows="4"
        :label="field.label"
        :options="field.options.map((o) => ({ value: o, label: o }))"
        :currency="field.type === 'money' ? view?.currency || '' : ''"
        :error="errors[field.key] || ''"
        :data-autofocus="i === 0 ? '' : undefined"
        @focus="writing = field.key"
      />
      <button
        type="button"
        class="press flex min-h-11 items-center gap-2 rounded-full px-3 text-sm font-medium text-ink-gray-8"
        data-decidir-otra
        @click="$emit('ask', askText)"
      >
        <span class="lucide-sparkles size-4" aria-hidden="true" />
        {{ __('Something else…') }}
      </button>
    </div>

    <div v-else-if="mode === 'reason' || mode === 'note'" data-sheet="note">
      <Field
        v-model="note"
        type="textarea"
        :rows="3"
        :label="mode === 'reason' ? __('Why') : __('Note')"
        :error="noteError"
        data-autofocus
      />
    </div>

    <template #actions>
      <!-- in the foot, so a sheet that comes back refused shows why at once -->
      <p
        v-if="error"
        role="alert"
        class="text-sm text-ink-red-7"
        data-decision-error
      >
        {{ error }}
      </p>
      <Button :label="__('Cancel')" :disabled="busy" @click="$emit('close')" />
      <Button
        variant="solid"
        :label="submitLabel"
        :loading="busy"
        :disabled="!ready"
        data-dialog-submit
        @click="submit"
      />
    </template>
  </BottomSheet>
</template>
<script setup>
import { computed, nextTick, reactive, ref, watch } from 'vue'
import { Button } from 'frappe-ui'
import {
  BottomSheet,
  ChipGroup,
  Field,
  ListRow,
  Segmented,
} from '@/components/ui'
import { docApi, errorText } from '@/documentos/api'
import { isLongText, laterPresets, messageWith } from '@/utils/decidir'
import { scrollWithin } from '@/utils/scrollWithin'

const props = defineProps({
  /** '' | 'later' | 'pass' | 'edit' | 'reason' | 'note' | 'task' | 'reassign' */
  mode: { type: String, default: '' },
  /** The card's view (decision.ts cardView). */
  view: { type: Object, default: null },
  /** The option a «reason» note goes with. */
  option: { type: Object, default: null },
  busy: { type: Boolean, default: false },
  error: { type: String, default: '' },
  /** The sheet as it was when it was sent (the second argument of every emit): it opens like that again. */
  draft: { type: Object, default: null },
  /** Read the team for «Pasar a» now, before the sheet opens (the deck has loaded). */
  warm: { type: Boolean, default: false },
})
const emit = defineEmits([
  'close',
  'later',
  'pass',
  'edit',
  'note',
  'ask',
  'task',
  'reassign',
])

const title = computed(
  () =>
    ({
      later: __('Later'),
      pass: __('Pass to'),
      edit: __('Edit'),
      reason: props.option?.label || __('No'),
      note: __('Note'),
      task: __('Create a task'),
      reassign: __('Reassign'),
    })[props.mode] || '',
)

const presets = ref(laterPresets())
const presetOptions = computed(() =>
  presets.value.map((p) => ({ value: p.key, label: p.label })),
)
const when = ref('manana')
const at = ref('')
const laterMode = ref('recordar')
// «Hacerlo a esa hora» needs an option to do: a card that only opens its screen has none
const canSchedule = computed(() =>
  Boolean(props.view?.primary && props.view?.act),
)

const passMode = ref('decida')
const taskMode = ref('cada')
const search = ref('')
const people = ref([])
const loadingPeople = ref(false)
const who = ref('')
const date = ref('')
let timer = 0
let seq = 0
async function loadPeople() {
  const mine = ++seq
  loadingPeople.value = true
  try {
    const found = await docApi('people', { search: search.value })
    if (mine === seq) people.value = found || []
  } catch (e) {
    if (mine === seq) people.value = []
    localError.value = errorText(e)
  } finally {
    if (mine === seq) loadingPeople.value = false
  }
}
watch(search, () => {
  clearTimeout(timer)
  timer = setTimeout(loadPeople, 250)
})
watch(
  () => props.warm,
  (on) => {
    if (on && !people.value.length && !loadingPeople.value) loadPeople()
  },
  { immediate: true },
)

const fields = computed(() => props.view?.editable || [])
const values = reactive({})
const errors = reactive({})
function fieldType(field) {
  return (
    {
      number: 'number',
      money: 'money',
      date: 'date',
      select: 'select',
      check: 'select',
    }[field.type] || (isLongText(field) ? 'textarea' : 'text')
  )
}
const message = computed(() =>
  props.mode === 'edit' ? messageWith(props.view, values) : null,
)
// The message follows the field being written: its words stay in sight.
const preview = ref(null)
const writing = ref('')
watch(
  [writing, message],
  async () => {
    await nextTick()
    const words = preview.value?.querySelector(
      `[data-dato="${CSS.escape(writing.value)}"]`,
    )
    if (words) scrollWithin(words, { block: 'center', behavior: 'auto' })
  },
  { flush: 'post' },
)
const askText = computed(() =>
  props.view ? __('About «{0}»: ', [props.view.title]) : '',
)
function changes() {
  const out = {}
  for (const field of fields.value) {
    const value = values[field.key]
    const before =
      field.value === null || field.value === undefined
        ? ''
        : String(field.value)
    if (String(value ?? '') === before) continue
    out[field.key] =
      field.type === 'number' || field.type === 'money' ? Number(value) : value
  }
  return out
}
function validate() {
  let ok = true
  for (const field of fields.value) {
    errors[field.key] = ''
    if (field.type === 'number' || field.type === 'money') {
      const n = Number(values[field.key])
      if (values[field.key] !== '' && !Number.isFinite(n)) {
        errors[field.key] = __('Write a number')
        ok = false
      } else if (n < 0) {
        errors[field.key] = __('It cannot be less than zero')
        ok = false
      }
    }
  }
  return ok
}

const note = ref('')
const noteError = computed(() =>
  props.mode === 'reason' && touched.value && !note.value.trim()
    ? __('Write why; whoever asked will read it.')
    : '',
)
const touched = ref(false)
const localError = ref('')
const error = computed(() => props.error || localError.value)

// what was chosen, to open the sheet like that again
function draftOf() {
  return {
    when: when.value,
    at: at.value,
    laterMode: laterMode.value,
    passMode: passMode.value,
    taskMode: taskMode.value,
    search: search.value,
    who: who.value,
    date: date.value,
    note: note.value,
    values: { ...values },
  }
}
function restore(kept) {
  when.value = kept.when
  at.value = kept.at
  laterMode.value = kept.laterMode
  passMode.value = kept.passMode
  taskMode.value = kept.taskMode
  search.value = kept.search
  who.value = kept.who
  date.value = kept.date
  note.value = kept.note
  for (const key of Object.keys(values)) delete values[key]
  Object.assign(values, kept.values)
}

watch(
  () => [props.mode, props.draft],
  ([mode, kept]) => {
    localError.value = ''
    touched.value = false
    if (mode && kept) return restore(kept)
    if (mode === 'later') {
      presets.value = laterPresets()
      when.value = 'manana'
      at.value = ''
      laterMode.value = 'recordar'
    } else if (mode === 'pass' || mode === 'task' || mode === 'reassign') {
      passMode.value = 'decida'
      taskMode.value = 'cada'
      who.value = ''
      date.value = ''
      note.value = ''
      if (!people.value.length) loadPeople()
    } else if (mode === 'edit') {
      writing.value = ''
      for (const key of Object.keys(values)) delete values[key]
      for (const field of fields.value)
        values[field.key] =
          field.value === null || field.value === undefined ? '' : field.value
    } else if (mode === 'reason' || mode === 'note') {
      note.value = ''
    }
  },
  { immediate: true },
)

const ready = computed(() => {
  if (props.busy) return false
  if (props.mode === 'later') return Boolean(at.value || when.value)
  if (['pass', 'task', 'reassign'].includes(props.mode))
    return Boolean(who.value)
  if (props.mode === 'edit') return Object.keys(changes()).length > 0
  if (props.mode === 'reason') return Boolean(note.value.trim())
  return true
})
const submitLabel = computed(() => {
  if (props.mode === 'later')
    return laterMode.value === 'hacer' ? __('Do it then') : __('Remind me')
  if (props.mode === 'pass')
    return passMode.value === 'haga' ? __('Give it to them') : __('Ask them')
  if (props.mode === 'task') return __('Create the task')
  if (props.mode === 'reassign') return __('Reassign')
  if (props.mode === 'edit')
    return props.view?.source === 'asistente'
      ? __('Save the change')
      : __('{0} with the change', [props.view?.primary?.label || __('Apply')])
  if (props.mode === 'reason') return props.option?.label || __('No')
  return props.view?.primary?.label || __('Apply')
})

function submit() {
  touched.value = true
  if (!ready.value) return
  const draft = draftOf()
  if (props.mode === 'later') {
    const preset = presets.value.find((p) => p.key === when.value)
    const hasta = at.value ? at.value.replace('T', ' ') + ':00' : preset?.hasta
    return emit(
      'later',
      { hasta, modo: canSchedule.value ? laterMode.value : 'recordar' },
      draft,
    )
  }
  const nombre = people.value.find((p) => p.user === who.value)?.name || ''
  if (props.mode === 'pass')
    return emit(
      'pass',
      {
        usuario: who.value,
        nombre,
        modo: passMode.value,
        fecha: passMode.value === 'haga' ? date.value : '',
        nota: note.value.trim(),
      },
      draft,
    )
  if (props.mode === 'task')
    return emit('task', {
      usuario: who.value,
      nombre,
      modo: taskMode.value,
      fecha: date.value,
      nota: note.value.trim(),
    })
  if (props.mode === 'reassign')
    return emit('reassign', { usuario: who.value, nombre })
  if (props.mode === 'edit') {
    if (!validate()) return
    return emit('edit', changes(), draft)
  }
  return emit('note', { nota: note.value.trim(), option: props.option }, draft)
}
</script>
