<template>
  <!-- «Registrar llamada»: who, which way, how it went. Saving closes the
       sheet at the tap; the page shows the call and its queue saves it
       (registrarLlamada.js). A refusal opens it again as typed. -->
  <BottomSheet
    :open="open"
    :title="__('Registrar llamada')"
    :dismissible="!dirty"
    layer="llamada-registrar"
    @update:open="emit('update:open', $event)"
  >
    <form
      class="space-y-4 pb-2 pt-0.5"
      data-llamada-registrar
      @submit.prevent="save"
    >
      <div v-if="picked" class="flex items-center gap-1">
        <ListRow
          class="min-w-0 flex-1 rounded-6"
          :title="picked.label"
          :subtitle="kindLabel(picked.doctype)"
          :avatar="picked.label"
          selected
          data-llamada-persona
        />
        <button
          type="button"
          class="press flex size-11 flex-none items-center justify-center rounded-full text-ink-gray-7"
          :aria-label="__('Quitar')"
          :title="__('Quitar')"
          @click="unpick"
        >
          <span class="lucide-x size-5" aria-hidden="true" />
        </button>
      </div>
      <template v-else>
        <Field
          v-model="query"
          :label="__('Persona o trato')"
          enterkeyhint="search"
          autocomplete="off"
          data-enter-keeps
          data-llamada-buscar
        />
        <RecentPicks
          v-if="!query.trim()"
          :picks="recent.picks.value"
          @pick="pickRecent"
          @clear="recent.clear()"
        />
        <div v-else-if="found.length" data-llamada-resultados>
          <ListRow
            v-for="p in found"
            :key="p.doctype + p.name"
            class="rounded-6"
            :title="p.label"
            :subtitle="
              [kindLabel(p.doctype), p.phone && formatPhone(p.phone)]
                .filter(Boolean)
                .join(', ')
            "
            :avatar="p.label"
            @click="pick(p)"
          />
        </div>
        <p
          v-else-if="searched"
          class="px-4 text-sm text-[var(--muelle-on-surface-variant)]"
        >
          {{ __('Sin coincidencias') }}
        </p>
      </template>

      <Field
        v-model="number"
        type="tel"
        inputmode="tel"
        autocomplete="off"
        :label="__('Número')"
        data-llamada-numero
      />

      <div class="space-y-1">
        <div
          v-for="group in CHIPS"
          :key="group.key"
          class="flex flex-wrap gap-x-2"
          role="radiogroup"
          :aria-label="group.label"
        >
          <button
            v-for="value in group.options"
            :key="value"
            type="button"
            role="radio"
            :class="chipClass(form[group.key] === value)"
            :aria-checked="form[group.key] === value"
            :data-llamada-chip="value"
            @click="form[group.key] = value"
          >
            {{ group.word(value) }}
          </button>
        </div>
      </div>

      <Field
        v-if="form.outcome === 'Completed'"
        v-model="duration"
        inputmode="numeric"
        autocomplete="off"
        placeholder="0:00"
        :label="__('Duración')"
        :error="
          duration && seconds === null
            ? __('Escribe minutos y segundos, como 3:20.')
            : ''
        "
        data-llamada-duracion
      />
      <Field
        v-model="note"
        type="textarea"
        :rows="2"
        :label="__('Notas')"
        data-llamada-notas
      />
    </form>
    <template #actions>
      <p
        v-if="problem"
        role="alert"
        class="text-sm text-ink-red-7"
        data-llamada-problema
      >
        {{ problem }}
      </p>
      <div class="flex gap-2">
        <Button
          class="flex-1"
          size="lg"
          :label="__('Cancelar')"
          @click="emit('update:open', false)"
        />
        <Button
          class="flex-1"
          size="lg"
          variant="solid"
          :label="missing || __('Registrar llamada')"
          :disabled="!ready"
          data-llamada-guardar
          @click="save"
        />
      </div>
    </template>
  </BottomSheet>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { call } from 'frappe-ui'
import {
  BottomSheet,
  Button,
  Field,
  ListRow,
  RecentPicks,
  chipClass,
} from '@/components/ui'
import { useRecentPicks } from '@/composables/useRecentPicks'
import { newRequestId } from '@/composables/useTapWrites'
import { formatPhone } from '@/composables/crmFormat'
import { kindLabel, statusLabel } from '@/utils/display'
import {
  DIRECTIONS,
  OUTCOMES,
  dialDigits,
  parseDuration,
} from '@/components/doco/calls/registrarLlamada'

const props = defineProps({
  open: { type: Boolean, default: false },
})
const emit = defineEmits(['update:open', 'registrar'])

// the list's own words for a call: its direction and statusLabel(…, 'call')
const CHIPS = [
  {
    key: 'direction',
    label: __('Entrante o saliente'),
    options: DIRECTIONS,
    word: (value) => (value === 'Outgoing' ? __('Saliente') : __('Entrante')),
  },
  {
    key: 'outcome',
    label: __('Cómo salió'),
    options: OUTCOMES,
    word: (value) => statusLabel(value, 'call'),
  },
]

const recent = useRecentPicks('muelle:llamadas-recent')
const form = reactive({ direction: 'Outgoing', outcome: 'Completed' })
const query = ref('')
const picked = ref(null)
const number = ref('')
const duration = ref('')
const note = ref('')
const problem = ref('')
const found = ref([])
const searched = ref(false)

const seconds = computed(() => parseDuration(duration.value))
// the button names a missing number; a bad duration has its field's own line
const missing = computed(() =>
  dialDigits(number.value) ? '' : __('Falta el número'),
)
const ready = computed(
  () =>
    !missing.value && !(form.outcome === 'Completed' && seconds.value === null),
)
const dirty = computed(
  () => !!(picked.value || number.value.trim() || note.value.trim()),
)

// A refused save opens the sheet again on what was typed, with the reason.
let reopening = false
// saved once: a second tap while the sheet slides away logs nothing more
let sent = false
// The save a retry repeats: sent again as typed, it keeps its request id, so
// a call the server kept while its answer was lost is not logged twice.
let again = null

watch(
  () => props.open,
  (open) => {
    if (!open) return
    sent = false
    if (reopening) {
      reopening = false
      return
    }
    again = null
    Object.assign(form, { direction: 'Outgoing', outcome: 'Completed' })
    query.value = ''
    picked.value = null
    number.value = ''
    duration.value = ''
    note.value = ''
    problem.value = ''
    found.value = []
    searched.value = false
  },
  { immediate: true },
)

// Search as you type: words or a number find contacts, deals and leads.
let timer = 0
let asked = 0
watch(query, (text) => {
  clearTimeout(timer)
  const q = text.trim()
  // a number typed here is the number, until someone is picked
  if (/^[+\d\s()-]{7,}$/.test(q)) number.value = q
  if (q.length < 2) {
    found.value = []
    searched.value = false
    return
  }
  timer = setTimeout(() => look(q), 250)
})
async function look(q) {
  const mine = ++asked
  let rows = null
  try {
    rows = (await call('crm.api.calls.people', { q })) || []
  } catch {
    // an unanswered search says nothing: «Sin coincidencias» is for an answer
  }
  if (mine !== asked) return
  found.value = rows || []
  searched.value = !!rows
}

function pick(person) {
  picked.value = person
  if (person.phone) number.value = person.phone
  query.value = ''
}
// A recent pick knows who, not the number: one read brings it.
async function pickRecent(entry) {
  const person = {
    doctype: entry.doctype,
    name: entry.name,
    label: entry.label,
  }
  picked.value = person
  try {
    const [row] = await call('crm.api.calls.people', {
      doctype: entry.doctype,
      name: entry.name,
    })
    const still =
      picked.value?.doctype === person.doctype &&
      picked.value?.name === person.name
    if (row?.phone && still && !number.value.trim()) number.value = row.phone
  } catch {
    // the number stays to type
  }
}
function unpick() {
  picked.value = null
}

function save() {
  if (!ready.value || sent) return
  sent = true
  const who = picked.value
  const args = {
    direction: form.direction,
    outcome: form.outcome,
    number: number.value.trim(),
    duration: form.outcome === 'Completed' ? seconds.value : 0,
    note: note.value.trim(),
    reference_doctype: who?.doctype || '',
    reference_docname: who?.name || '',
  }
  const key = JSON.stringify(args)
  args.request_id = again?.key === key ? again.request_id : newRequestId()
  const typed = {
    form: { ...form },
    picked: who,
    number: number.value,
    duration: duration.value,
    note: note.value,
  }
  const retryAs = { key, request_id: args.request_id }
  again = null
  problem.value = ''
  if (who) recent.touch(who)
  emit('registrar', {
    args,
    label: who?.label || '',
    reopen: (reason) => reopen(typed, reason, retryAs),
  })
  emit('update:open', false)
}

function reopen(typed, reason, retryAs) {
  Object.assign(form, typed.form)
  picked.value = typed.picked
  number.value = typed.number
  duration.value = typed.duration
  note.value = typed.note
  query.value = ''
  problem.value = reason
  again = retryAs
  sent = false
  reopening = !props.open
  emit('update:open', true)
}
</script>
