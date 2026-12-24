<!--
  A «Sin asignar» chat whose number is already a Contact (captured with «+ Cliente»
  or linked to a contact with no open deal): the person's notes and follow-ups,
  right beside the conversation. Same records and rules as the Contacto page
  (doco.contactos): a note is a Comment on the Contact, a follow-up a native task.
-->
<template>
  <section class="mb-3 rounded-8 border border-outline-gray-2 p-2.5">
    <div class="mb-1.5 flex items-center justify-between gap-2">
      <div class="min-w-0">
        <div class="truncate text-[0.78125rem] font-semibold text-ink-gray-9">
          {{ contact.name }}
        </div>
        <div class="text-[0.65625rem] text-ink-gray-5">
          {{ __('Contacto sin trato · sigue aquí hasta archivarlo') }}
        </div>
      </div>
      <RouterLink
        :to="contactoRoute({ source: 'contact', name: contact.contact })"
        class="flex-none rounded-5 border border-outline-gray-2 px-2 py-1 text-[0.6875rem] font-semibold text-ink-gray-7 hover:bg-surface-gray-2"
        >{{ __('Abrir contacto') }}</RouterLink
      >
    </div>

    <p v-if="error" class="mb-1.5 text-[0.6875rem] text-ink-red-7">
      {{ error }}
      <button class="ml-1 font-semibold underline" @click="load(true)">
        {{ __('Reintentar') }}
      </button>
    </p>

    <!-- seguimientos -->
    <div class="mt-1 flex items-center justify-between">
      <span
        class="text-[0.625rem] font-bold uppercase tracking-[.08em] text-ink-gray-4"
        >{{ __('Seguimientos') }}</span
      >
      <button
        v-if="caps.followups?.create"
        class="text-[0.6875rem] font-semibold text-ink-blue-7 hover:underline"
        @click="addFollowup"
      >
        + {{ __('Añadir') }}
      </button>
    </div>
    <div
      v-for="task in followups"
      :key="task.name"
      class="mt-1 rounded-5 bg-surface-gray-1 px-2 py-1.5"
    >
      <div class="flex items-start justify-between gap-2">
        <span class="min-w-0 text-[0.75rem] text-ink-gray-8">{{
          plain(task.description)
        }}</span>
        <span
          class="flex-none text-[0.625rem] font-semibold"
          :class="
            dueLabel(task) === 'Vencido' ? 'text-ink-red-7' : 'text-ink-gray-5'
          "
          >{{ dueLabel(task) }}</span
        >
      </div>
      <div class="mt-1 flex gap-2 text-[0.65625rem]">
        <button
          class="font-semibold text-ink-gray-6 hover:underline"
          @click="editFollowup(task)"
        >
          {{ __('Reprogramar') }}
        </button>
        <button
          class="font-semibold text-ink-green-7 hover:underline"
          @click="complete(task)"
        >
          {{ __('Hecho') }}
        </button>
      </div>
    </div>
    <p
      v-if="!loading && !followups.length"
      class="mt-1 text-[0.6875rem] text-ink-gray-4"
    >
      {{ __('Sin seguimientos pendientes.') }}
    </p>

    <!-- notas -->
    <div
      class="mt-2.5 text-[0.625rem] font-bold uppercase tracking-[.08em] text-ink-gray-4"
    >
      {{ __('Notas') }}
    </div>
    <div v-if="caps.notes?.create" class="mt-1 flex items-end gap-1.5">
      <textarea
        v-model="noteText"
        rows="2"
        :placeholder="
          __('Ej. es técnico, no compra; pregunta precios de pantallas')
        "
        class="min-w-0 flex-1 resize-none rounded-5 border border-outline-gray-2 bg-surface-gray-2 px-2 py-1 text-[0.75rem] text-ink-gray-8 focus:border-outline-gray-4 focus:bg-surface-base focus:outline-none"
      />
      <button
        class="flex-none rounded-5 px-2.5 py-1.5 text-[0.71875rem] font-semibold bg-[var(--muelle-accent)] text-[var(--muelle-accent-ink)] disabled:opacity-50"
        :disabled="!noteText.trim()"
        @click="saveNote"
      >
        {{ __('Guardar') }}
      </button>
    </div>
    <div
      v-for="note in shownNotes"
      :key="note.name"
      class="mt-1.5 border-l-2 border-outline-gray-2 pl-2"
      :data-pending="note._pending || undefined"
    >
      <p class="whitespace-pre-line text-[0.75rem] text-ink-gray-8">
        {{ plain(note.content || note.comment || note.text) }}
      </p>
      <small v-if="note._pending" class="text-[0.625rem] text-ink-gray-4">{{
        __('Saving…')
      }}</small>
      <small v-else class="text-[0.625rem] text-ink-gray-4"
        >{{ note.comment_by || note.owner }} ·
        {{ formatMoment(note.creation) }}</small
      >
    </div>
    <p
      v-if="!loading && !shownNotes.length"
      class="mt-1 text-[0.6875rem] text-ink-gray-4"
    >
      {{ __('Aún no hay notas.') }}
    </p>

    <FollowupEditor
      v-if="followupOpen && selectedFollowup"
      v-model="followupOpen"
      :source="{ source: 'contact', name: contact.contact }"
      :followup="selectedFollowup"
      @saved="load(true)"
    />
    <!-- A new follow-up is a pendiente like any other (the shared task sheet). -->
    <CreateDialog
      v-if="createLoaded"
      v-model="createOpen"
      :today="today"
      :reference="{
        reference_type: 'Contact',
        reference_name: contact.contact,
        reference_label: record?.title || contact.name || '',
      }"
      @created="load(true)"
    />
  </section>
</template>

<script setup>
import { computed, defineAsyncComponent, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import FollowupEditor from '@/components/contactos/FollowupEditor.vue'
import { shellBoot } from '@/composables/muelleShell'
import {
  contactosApi,
  readRecord,
  useFollowupTaps,
  useRequestIds,
} from '@/composables/useContactos'
import { contactoRoute, dueLabel, formatMoment } from '@/utils/contactos'
import { errorText } from '@/utils/errorText'
// The task sheet loads on the first «Añadir», not with the chat.
const CreateDialog = defineAsyncComponent(
  () => import('@/components/pendientes/CreateDialog.vue'),
)

const props = defineProps({
  // {contact, name, phone, email} from the orphan thread (unassignedThread.contact)
  contact: { type: Object, required: true },
})

const record = ref(null)
const loading = ref(false)
const error = ref('')
const noteText = ref('')
const followupOpen = ref(false)
const selectedFollowup = ref(null)
const createLoaded = ref(false)
const createOpen = ref(false)
// The shop's civil day, as Pendientes reads it.
const today = computed(() => shellBoot.value?.modules?.pendientes?.today || '')

const caps = computed(() => record.value?.capabilities || {})
const notes = computed(() => record.value?.notes?.rows || [])
// «Hecho» answers at the tap with «Deshacer», as on the Contacto page (useFollowupTaps):
// the row leaves at once, the write queues, one quiet read of the contact follows a run.
const taps = useFollowupTaps({
  key: () => `inbox-contact:${props.contact.contact}`,
  settle: () => load(true),
})
const followups = computed(
  () => taps.shown(record.value?.followups?.rows || [], []).open,
)
// Notes saved at the tap and not answered yet, newest first.
const pendingNotes = ref([])
const shownNotes = computed(() => [...pendingNotes.value, ...notes.value])

const { id } = useRequestIds(() => `inbox-contact:${props.contact.contact}`)

function plain(value) {
  return String(value || '').replace(/<[^>]*>/g, '')
}

async function load(fresh = false) {
  const name = props.contact.contact
  if (!name) return
  loading.value = true
  const from = taps.readFrom()
  try {
    const result = await readRecord({ source: 'contact', name }, { fresh })
    if (name !== props.contact.contact) return
    record.value = result
    taps.painted('open', from)
    taps.painted('done', from)
    error.value = ''
  } catch (e) {
    error.value =
      e?.messages?.[0] || __('No se pudieron cargar las notas del contacto.')
  } finally {
    loading.value = false
  }
}

// The note shows at the tap; the answer's row takes its place. A refusal gives the
// words back to the box with the reason.
let notesMade = 0
async function saveNote() {
  const text = noteText.value
  const contact = props.contact.contact
  const payload = { source: 'contact', name: contact, content: text }
  const note = { name: `tmp-${++notesMade}`, content: text, _pending: true }
  pendingNotes.value = [note, ...pendingNotes.value]
  noteText.value = ''
  error.value = ''
  try {
    const out = await contactosApi('add_note', {
      payload,
      request_id: id(payload),
    })
    if (contact !== props.contact.contact) return
    const rows = out?.rows || []
    if (record.value?.notes)
      record.value = {
        ...record.value,
        notes: {
          ...record.value.notes,
          rows: [
            ...rows,
            ...notes.value.filter((n) => !rows.some((r) => r.name === n.name)),
          ],
        },
      }
    else load(true)
  } catch (e) {
    if (contact !== props.contact.contact) return
    if (!noteText.value.trim()) noteText.value = text
    error.value = errorText(e, __('No se pudo guardar la nota.'))
  } finally {
    pendingNotes.value = pendingNotes.value.filter((n) => n.name !== note.name)
  }
}

function editFollowup(task) {
  selectedFollowup.value = task
  followupOpen.value = true
}

function addFollowup() {
  createLoaded.value = true
  createOpen.value = true
}

function complete(task) {
  taps.complete(task)
}

watch(
  () => props.contact.contact,
  () => {
    record.value = null
    noteText.value = ''
    pendingNotes.value = []
    taps.reset()
    load()
  },
  { immediate: true },
)
</script>
