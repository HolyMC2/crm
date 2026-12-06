<template>
  <!-- Who is in the room, and adding or taking people out in place. A search
       finds coworkers who can open the room's record; a tap picks one (the row
       takes the selected tone) and «Agregar» at the foot adds them. Taking
       someone out is the bin, then «Sacar» where the bin was; leaving is the
       same for yourself. -->
  <BottomSheet
    :open="open"
    title="Personas en la sala"
    :subtitle="title"
    flush
    @update:open="(value) => $emit('update:open', value)"
  >
    <ul class="divide-y divide-outline-gray-1" data-testid="sala-members">
      <li
        v-for="person in members"
        :key="person.user"
        class="flex min-h-14 items-center gap-3 px-4 py-2"
      >
        <span
          class="flex size-10 flex-none items-center justify-center rounded-full bg-surface-gray-4 text-sm font-semibold text-ink-gray-7"
          aria-hidden="true"
          ><span v-if="person.bot" class="lucide-sparkles size-5" /><template
            v-else
            >{{ initials(person.name) }}</template
          ></span
        >
        <span class="flex min-w-0 flex-1 flex-col">
          <span class="truncate text-base font-medium text-ink-gray-9"
            >{{ person.name }}<template v-if="person.me"> (tú)</template></span
          >
          <span
            v-if="person.bot || person.role === 'Admin' || person.auto"
            class="truncate text-sm text-ink-gray-6"
            >{{
              person.bot
                ? 'Asistente'
                : person.role === 'Admin'
                  ? 'Administra la sala'
                  : 'Por el registro'
            }}</span
          >
        </span>
        <template v-if="canRemove(person)">
          <button
            v-if="confirming === person.user"
            type="button"
            class="press min-h-11 flex-none rounded-full bg-surface-red-7 px-4 text-sm font-medium text-white"
            :disabled="busy"
            :data-testid="`sala-member-confirm-${person.me ? 'me' : 'other'}`"
            @click="removeMember(person)"
          >
            {{ person.me ? 'Salir' : 'Sacar' }}
          </button>
          <button
            v-else
            type="button"
            class="press flex size-11 flex-none items-center justify-center rounded-full text-ink-gray-7 hover:bg-surface-gray-2"
            :aria-label="
              person.me ? 'Salir de la sala' : `Sacar a ${person.name}`
            "
            :title="person.me ? 'Salir de la sala' : `Sacar a ${person.name}`"
            @click="confirming = person.user"
          >
            <span
              :class="[
                person.me ? 'lucide-log-out' : 'lucide-trash-2',
                'size-5',
              ]"
              aria-hidden="true"
            />
          </button>
        </template>
      </li>
    </ul>

    <section
      v-if="!archived"
      class="px-4 pb-2 pt-4"
      aria-label="Agregar a alguien"
    >
      <label class="relative block">
        <span class="sr-only">Buscar a quién agregar</span>
        <span
          class="lucide-user-plus pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-ink-gray-5"
          aria-hidden="true"
        />
        <input
          v-model="query"
          type="search"
          placeholder="Agregar a alguien"
          class="min-h-12 w-full rounded-6 border border-outline-gray-2 bg-surface-base pl-10 pr-10 text-base text-ink-gray-9 placeholder:text-ink-gray-5"
          data-testid="sala-people-search"
        />
        <span
          v-if="searching"
          class="lucide-loader-circle pointer-events-none absolute right-4 top-1/2 size-4 -translate-y-1/2 animate-spin text-ink-gray-5 motion-reduce:animate-none"
          aria-hidden="true"
        />
      </label>
      <ul v-if="people.length" class="mt-2" data-testid="sala-people">
        <li v-for="person in people" :key="person.user">
          <button
            type="button"
            class="state-layer flex min-h-12 w-full items-center gap-3 rounded-5 px-3 text-left text-base"
            :class="
              chosen?.user === person.user
                ? 'bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)]'
                : 'text-ink-gray-9'
            "
            :aria-pressed="chosen?.user === person.user"
            @click="chosen = person"
          >
            <span
              class="flex size-8 flex-none items-center justify-center rounded-full bg-surface-gray-4 text-xs font-semibold text-ink-gray-7"
              aria-hidden="true"
              >{{ initials(person.name) }}</span
            >
            <span class="min-w-0 truncate">{{ person.name }}</span>
          </button>
        </li>
      </ul>
      <p
        v-else-if="query.trim() && !searching && searched"
        class="mt-2 px-1 text-sm text-ink-gray-6"
      >
        Nadie más con ese nombre puede abrir este registro.
      </p>
    </section>

    <template v-if="chosen" #actions>
      <Button
        variant="solid"
        class="min-h-11 w-full"
        :label="`Agregar a ${chosen.name}`"
        :loading="busy"
        data-testid="sala-add"
        @click="add"
      />
    </template>
  </BottomSheet>
</template>
<script setup>
import { ref, watch } from 'vue'
import { Button, toast } from 'frappe-ui'
import { BottomSheet } from '@/components/ui'
import { salasApi } from '@/salas/api'
import { errorText } from '@/utils/errorText'

const props = defineProps({
  open: { type: Boolean, default: false },
  room: { type: String, required: true },
  title: { type: String, default: '' },
  members: { type: Array, default: () => [] },
  manages: { type: Boolean, default: false },
  archived: { type: Boolean, default: false },
})
const emit = defineEmits(['update:open', 'changed', 'left'])

const query = ref('')
const people = ref([])
const searching = ref(false)
const searched = ref(false)
const chosen = ref(null)
const confirming = ref('')
const busy = ref(false)

function initials(name) {
  return String(name || '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('')
}

function canRemove(person) {
  return person.me || props.manages
}

let timer = null
let seq = 0
watch(query, (value) => {
  clearTimeout(timer)
  chosen.value = null
  if (!value.trim()) {
    people.value = []
    searched.value = false
    return
  }
  timer = setTimeout(() => search(value), 250)
})

async function search(q) {
  const mine = ++seq
  searching.value = true
  try {
    const rows = await salasApi('people', { room: props.room, q })
    if (mine === seq) {
      people.value = rows || []
      searched.value = true
    }
  } catch (error) {
    if (mine === seq) toast.error(errorText(error, 'No se pudo buscar.'))
  } finally {
    if (mine === seq) searching.value = false
  }
}

async function add() {
  if (!chosen.value || busy.value) return
  busy.value = true
  try {
    const members = await salasApi('add_member', {
      room: props.room,
      user: chosen.value.user,
    })
    toast.success(`Agregaste a ${chosen.value.name}`)
    chosen.value = null
    query.value = ''
    emit('changed', members)
  } catch (error) {
    toast.error(errorText(error, 'No se pudo agregar. Inténtalo de nuevo.'))
  } finally {
    busy.value = false
  }
}

async function removeMember(person) {
  if (busy.value) return
  busy.value = true
  try {
    const members = await salasApi('remove_member', {
      room: props.room,
      user: person.user,
    })
    confirming.value = ''
    if (person.me) emit('left')
    else emit('changed', members)
  } catch (error) {
    toast.error(errorText(error, 'No se pudo. Inténtalo de nuevo.'))
  } finally {
    busy.value = false
  }
}

watch(
  () => props.open,
  (open) => {
    if (!open) {
      confirming.value = ''
      chosen.value = null
      query.value = ''
    }
  },
)
</script>
