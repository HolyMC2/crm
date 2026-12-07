<template>
  <!-- The owner's rooms: on or off, the text in notifications, how long a
       closed record keeps its room, how the assistant takes part, and which
       kinds of record have rooms,
       each with the people who join and the state that closes it. Every
       value is also settable by the owner's bot (Ajustes del negocio). -->
  <div class="flex h-full flex-col overflow-y-auto">
    <AppBar
      v-if="phone"
      back="/salas"
      back-label="Salas"
      title="Ajustes de salas"
      :loading="loading"
    />
    <div class="mx-auto w-full max-w-3xl space-y-4 px-4 pb-24 pt-3 sm:pt-6">
      <h1
        v-if="!phone"
        class="title-face text-2xl font-semibold text-ink-gray-9"
      >
        Ajustes de salas
      </h1>

      <EmptyState
        v-if="loading && !page"
        state="loading"
        title="Cargando ajustes…"
      />
      <EmptyState
        v-else-if="problem && !page"
        state="error"
        title="No se pudieron cargar los ajustes"
        :message="problem"
        action="Reintentar"
        @action="load"
      />

      <template v-if="page">
        <ListGroup>
          <div class="px-4 py-2">
            <Switch
              :model-value="page.enabled"
              label="Salas"
              :description="
                page.enabled
                  ? 'El equipo habla de cada registro en su sala.'
                  : 'Apagadas: nadie puede abrir una sala.'
              "
              :disabled="saving"
              data-testid="salas-enabled"
              @update:model-value="(v) => save({ enabled: v })"
            />
          </div>
          <div class="px-4 py-2">
            <Switch
              :model-value="page.show_text"
              label="Texto en las notificaciones"
              :description="
                page.show_text
                  ? 'Las menciones muestran lo que se escribió.'
                  : 'Las menciones dicen quién y en qué sala, sin el texto.'
              "
              :disabled="saving"
              data-testid="salas-show-text"
              @update:model-value="(v) => save({ show_text: v })"
            />
          </div>
          <div class="flex items-center gap-3 px-4 py-3">
            <span class="flex min-w-0 flex-1 flex-col">
              <span class="text-base font-medium text-ink-gray-9"
                >Archivar al cerrar</span
              >
              <span class="text-sm text-ink-gray-6">{{ archiveLine }}</span>
            </span>
            <Field
              class="w-24 flex-none"
              type="number"
              label="Días"
              :model-value="days"
              min="0"
              max="365"
              data-testid="salas-days"
              @update:model-value="(v) => (days = v)"
              @change="saveDays"
              @blur="saveDays"
            />
          </div>
        </ListGroup>

        <!-- The assistant an installed app puts in rooms (doco's): when it
             takes part, and whether it shows a card before it acts. -->
        <ListGroup v-if="page.bot" data-testid="salas-bot">
          <div class="px-4 py-2">
            <Switch
              :model-value="page.bot_follows_all"
              :label="`${page.bot.name} sigue cada conversación`"
              :description="
                page.bot_follows_all
                  ? 'Lee cada mensaje y le propone a quien escribió qué hacer.'
                  : 'Participa solo cuando alguien lo menciona en la sala.'
              "
              :disabled="saving"
              data-testid="salas-bot-follows"
              @update:model-value="(v) => save({ bot_follows_all: v })"
            />
          </div>
          <div class="px-4 py-2">
            <Switch
              :model-value="page.bot_card_first"
              :label="`${page.bot.name} confirma con una tarjeta`"
              :description="
                page.bot_card_first
                  ? 'Antes de abrir una sala o asignar una tarea, muestra una tarjeta a quien lo pidió.'
                  : 'Si lo pide el dueño o un encargado, abre la sala o asigna la tarea al momento.'
              "
              :disabled="saving"
              data-testid="salas-bot-card"
              @update:model-value="(v) => save({ bot_card_first: v })"
            />
          </div>
        </ListGroup>

        <!-- People outside the business (crm.salas.outside): suppliers,
             outside contacts and workers without an account, reached by
             WhatsApp or email; a room can also write to its customer. What
             goes to them waits in Por aprobar, except a worker whose phone
             confirmed their number when the owner allows it. -->
        <ListGroup v-if="page.outside?.available" data-testid="salas-outside">
          <div class="px-4 py-2">
            <Switch
              :model-value="page.outside.enabled"
              label="Gente de fuera en las salas"
              :description="
                page.outside.enabled
                  ? 'Lo que va a un proveedor, un contacto o el cliente espera en Por aprobar.'
                  : 'Las salas son solo del equipo.'
              "
              :disabled="saving"
              data-testid="salas-outside-enabled"
              @update:model-value="(v) => save({ outside_enabled: v })"
            />
          </div>
          <template v-if="page.outside.enabled">
            <div
              class="flex flex-wrap gap-2 px-4 py-3"
              role="group"
              aria-label="Quiénes de fuera"
            >
              <button
                v-for="kind in OUTSIDE_KINDS"
                :key="kind.key"
                type="button"
                :class="chipClass(!!page.outside.kinds?.[kind.kind])"
                :aria-pressed="String(!!page.outside.kinds?.[kind.kind])"
                :disabled="saving"
                :data-chip="kind.key"
                @click="save({ [kind.key]: !page.outside.kinds?.[kind.kind] })"
              >
                {{ kind.label }}
              </button>
            </div>
            <div v-if="page.outside.kinds?.Employee" class="px-4 py-2">
              <Switch
                :model-value="page.outside.workers_direct"
                label="Trabajadores sin cuenta, sin revisión"
                :description="
                  page.outside.workers_direct
                    ? 'Con su número confirmado desde su teléfono, les llega al momento.'
                    : 'Lo que se les manda espera en Por aprobar.'
                "
                :disabled="saving"
                data-testid="salas-workers-direct"
                @update:model-value="(v) => save({ workers_direct: v })"
              />
            </div>
          </template>
        </ListGroup>

        <!-- doco entrega: who is reached how when a mention waits unread. -->
        <ListGroup>
          <ListRow
            icon="lucide-bell"
            title="Avisos del equipo"
            subtitle="Por dónde le llega a cada quien una mención que no ha visto"
            to="/negocio/avisos"
            data-testid="salas-avisos-equipo"
          />
        </ListGroup>

        <ListGroup tag="ul" aria-label="Registros con sala">
          <li v-for="type in page.types" :key="type.doctype">
            <ListRow
              icon="lucide-messages-square"
              :title="type.label"
              :subtitle="typeLine(type)"
              :subtitle-lines="2"
              :data-testid="`salas-type-${type.doctype}`"
              @click="edit(type)"
            />
          </li>
          <li>
            <button
              type="button"
              class="state-layer flex min-h-14 w-full items-center gap-3 px-4 text-left text-base font-medium text-ink-gray-8"
              data-testid="salas-add-type"
              @click="adding = true"
            >
              <span
                class="flex size-10 flex-none items-center justify-center rounded-full bg-surface-gray-4"
                aria-hidden="true"
              >
                <span class="lucide-plus size-5" />
              </span>
              Agregar tipo de registro
            </button>
          </li>
        </ListGroup>
      </template>
    </div>

    <!-- One kind of record: who joins its room and what closes it. -->
    <BottomSheet
      :open="!!editing"
      :title="editing?.label || ''"
      subtitle="Quién entra a la sala y cuándo se cierra"
      @update:open="(v) => !v && (editing = null)"
    >
      <template v-if="editing">
        <section aria-label="Quién entra">
          <p class="mb-1 text-sm font-medium text-ink-gray-7">Entran</p>
          <div class="flex flex-wrap gap-2">
            <button
              v-for="option in editing.member_options"
              :key="option.fieldname"
              type="button"
              :class="chipClass(draft.members.includes(option.fieldname))"
              :aria-pressed="String(draft.members.includes(option.fieldname))"
              :data-chip="option.fieldname"
              @click="toggle(draft.members, option.fieldname)"
            >
              {{ option.label }}
            </button>
          </div>
        </section>
        <section class="mt-4" aria-label="Qué la cierra">
          <p class="mb-1 text-sm font-medium text-ink-gray-7">Se cierra con</p>
          <div class="flex flex-wrap gap-2">
            <button
              type="button"
              :class="chipClass(!draft.closed_field)"
              :aria-pressed="String(!draft.closed_field)"
              @click="setClosedField('')"
            >
              Nunca
            </button>
            <button
              v-for="option in editing.closed_options"
              :key="option.fieldname"
              type="button"
              :class="chipClass(draft.closed_field === option.fieldname)"
              :aria-pressed="String(draft.closed_field === option.fieldname)"
              :data-chip="option.fieldname"
              @click="setClosedField(option.fieldname)"
            >
              {{ option.label }}
            </button>
          </div>
          <div
            v-if="closedChoices.length > 1"
            class="mt-3 flex flex-wrap gap-2"
          >
            <button
              v-for="choice in closedChoices"
              :key="choice.value"
              type="button"
              :class="chipClass(draft.closed_values.includes(choice.value))"
              :aria-pressed="String(draft.closed_values.includes(choice.value))"
              :data-chip="choice.value"
              @click="toggle(draft.closed_values, choice.value)"
            >
              {{ choice.label }}
            </button>
          </div>
        </section>
        <div class="mt-6">
          <button
            v-if="removing"
            type="button"
            class="press min-h-11 rounded-full bg-surface-red-7 px-4 text-sm font-medium text-white"
            :disabled="saving"
            data-testid="salas-type-remove-confirm"
            @click="removeType"
          >
            Quitar {{ editing.label }}
          </button>
          <button
            v-else
            type="button"
            class="press flex min-h-11 items-center gap-2 rounded-full px-3 text-sm font-medium text-ink-gray-8 hover:bg-surface-gray-2"
            data-testid="salas-type-remove"
            @click="removing = true"
          >
            <span class="lucide-trash-2 size-4" aria-hidden="true" />
            Sin salas para este registro
          </button>
        </div>
      </template>
      <template #actions>
        <Button class="min-h-11" label="Cancelar" @click="editing = null" />
        <Button
          variant="solid"
          class="min-h-11"
          label="Guardar"
          :loading="saving"
          :disabled="!draft.members.length || closedIncomplete"
          data-testid="salas-type-save"
          @click="saveType"
        />
      </template>
    </BottomSheet>

    <!-- Add a kind of record: search, pick, then «Agregar». -->
    <BottomSheet
      :open="adding"
      title="Agregar tipo de registro"
      flush
      @update:open="(v) => (adding = v)"
    >
      <div class="px-4 pb-2 pt-1">
        <label class="relative block">
          <span class="sr-only">Buscar tipo de registro</span>
          <span
            class="lucide-search pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-ink-gray-5"
            aria-hidden="true"
          />
          <input
            v-model="search"
            type="search"
            placeholder="Orden, compra, cliente…"
            class="min-h-12 w-full rounded-6 border border-outline-gray-2 bg-surface-base pl-10 pr-3 text-base text-ink-gray-9 placeholder:text-ink-gray-5"
            data-testid="salas-type-search"
          />
        </label>
      </div>
      <ul class="pb-2" data-testid="salas-candidates">
        <li v-for="row in candidates" :key="row.doctype">
          <button
            type="button"
            class="state-layer flex min-h-12 w-full items-center px-4 text-left text-base"
            :class="
              chosen === row.doctype
                ? 'bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)]'
                : 'text-ink-gray-9'
            "
            :aria-pressed="chosen === row.doctype"
            :data-candidate="row.doctype"
            @click="chosen = row.doctype"
          >
            {{ row.label }}
          </button>
        </li>
      </ul>
      <template v-if="chosen" #actions>
        <Button
          variant="solid"
          class="min-h-11 w-full"
          :label="`Agregar ${candidateLabel}`"
          :loading="saving"
          data-testid="salas-type-add"
          @click="addType"
        />
      </template>
    </BottomSheet>
  </div>
</template>
<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { Button, toast } from 'frappe-ui'
import {
  AppBar,
  BottomSheet,
  EmptyState,
  Field,
  ListGroup,
  ListRow,
  Switch,
  chipClass,
} from '@/components/ui'
import { isMobile as phone } from '@/composables/breakpoint'
import { salasApi } from '@/salas/api'
import { refreshSalas } from '@/salas/live'
import { errorText } from '@/utils/errorText'

// The kinds of people from outside the owner allows (Salas Settings).
const OUTSIDE_KINDS = [
  { key: 'outside_suppliers', kind: 'Supplier', label: 'Proveedores' },
  { key: 'outside_contacts', kind: 'Contact', label: 'Contactos de fuera' },
  {
    key: 'outside_workers',
    kind: 'Employee',
    label: 'Trabajadores sin cuenta',
  },
]

const page = ref(null)
const loading = ref(false)
const problem = ref('')
const saving = ref(false)
const days = ref(7)
const editing = ref(null)
const removing = ref(false)
const draft = reactive({ members: [], closed_field: '', closed_values: [] })
const adding = ref(false)
const search = ref('')
const candidates = ref([])
const chosen = ref('')

const archiveLine = computed(() => {
  const n = Number(page.value?.archive_after_days || 0)
  if (!n) return 'El mismo día que se cierra el registro.'
  return n === 1
    ? 'Un día después de que se cierra el registro.'
    : `${n} días después de que se cierra el registro.`
})

function labelOf(options, value, key = 'fieldname') {
  return options.find((o) => o[key] === value)?.label || value
}

function typeLine(type) {
  const people = type.members
    .map((m) => labelOf(type.member_options, m))
    .join(', ')
  const field = type.closed_options.find(
    (o) => o.fieldname === type.closed_field,
  )
  const closed = field
    ? type.closed_values
        .map((v) => labelOf(field.choices, v, 'value'))
        .join(', ') || field.label
    : 'nunca se archiva'
  return `Entran: ${people || 'nadie'}. Se cierra: ${closed}.`
}

const closedChoices = computed(() => {
  const field = editing.value?.closed_options.find(
    (o) => o.fieldname === draft.closed_field,
  )
  return field?.choices || []
})
const closedIncomplete = computed(
  () => !!draft.closed_field && !draft.closed_values.length,
)

function toggle(list, value) {
  const at = list.indexOf(value)
  if (at >= 0) list.splice(at, 1)
  else list.push(value)
}

function setClosedField(fieldname) {
  draft.closed_field = fieldname
  const field = editing.value?.closed_options.find(
    (o) => o.fieldname === fieldname,
  )
  // A switch or a cancellation has one value: it is the rule.
  draft.closed_values =
    field && field.choices.length === 1 ? [field.choices[0].value] : []
}

function edit(type) {
  editing.value = type
  removing.value = false
  draft.members = [...type.members]
  draft.closed_field = type.closed_field
  draft.closed_values = [...type.closed_values]
}

function types(change) {
  return page.value.types.map((t) => ({
    doctype: t.doctype,
    members: t.members,
    closed_field: t.closed_field,
    closed_values: t.closed_values,
    ...(change && change.doctype === t.doctype ? change : {}),
  }))
}

async function load() {
  loading.value = true
  problem.value = ''
  try {
    page.value = await salasApi('settings_page')
    days.value = page.value.archive_after_days
  } catch (error) {
    problem.value = errorText(error, 'Revisa tu conexión e inténtalo de nuevo.')
  } finally {
    loading.value = false
  }
}

async function save(values) {
  saving.value = true
  try {
    page.value = await salasApi('save_settings', {
      values: JSON.stringify(values),
    })
    days.value = page.value.archive_after_days
    refreshSalas()
    return true
  } catch (error) {
    toast.error(errorText(error, 'No se guardó. Inténtalo de nuevo.'))
    return false
  } finally {
    saving.value = false
  }
}

function saveDays() {
  const n = Math.max(0, Math.min(365, Math.round(Number(days.value) || 0)))
  if (page.value && n !== page.value.archive_after_days)
    save({ archive_after_days: n })
}

async function saveType() {
  if (!editing.value) return
  const ok = await save({
    types: types({
      doctype: editing.value.doctype,
      members: [...draft.members],
      closed_field: draft.closed_field,
      closed_values: [...draft.closed_values],
    }),
  })
  if (ok) editing.value = null
}

async function removeType() {
  saving.value = true
  try {
    page.value = await salasApi('remove_record_type', {
      doctype: editing.value.doctype,
    })
    editing.value = null
    refreshSalas()
  } catch (error) {
    toast.error(errorText(error, 'No se pudo quitar.'))
  } finally {
    saving.value = false
  }
}

let timer = null
let seq = 0
async function findCandidates() {
  const mine = ++seq
  try {
    const rows = await salasApi('record_type_candidates', { q: search.value })
    if (mine === seq) candidates.value = rows || []
  } catch {
    if (mine === seq) candidates.value = []
  }
}
watch(search, () => {
  clearTimeout(timer)
  chosen.value = ''
  timer = setTimeout(findCandidates, 250)
})
watch(adding, (open) => {
  if (open) {
    search.value = ''
    chosen.value = ''
    findCandidates()
  }
})
const candidateLabel = computed(
  () => candidates.value.find((c) => c.doctype === chosen.value)?.label || '',
)

async function addType() {
  if (!chosen.value) return
  saving.value = true
  try {
    page.value = await salasApi('add_record_type', { doctype: chosen.value })
    adding.value = false
    refreshSalas()
    const added = page.value.types.find((t) => t.doctype === chosen.value)
    if (added) edit(added)
  } catch (error) {
    toast.error(errorText(error, 'No se pudo agregar.'))
  } finally {
    saving.value = false
  }
}

onMounted(load)
</script>
