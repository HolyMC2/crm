<template>
  <!-- Who is in the room, and adding or taking people out in place. A search
       finds coworkers who can open the room's record and, for the room's
       admin, people from outside (suppliers, outside contacts, workers
       without an account); a tap picks one (the row takes the selected tone)
       and «Agregar» at the foot adds them, someone from outside at the
       WhatsApp or email chosen there. Taking someone out is the bin, then
       «Sacar» where the bin was; leaving is the same for yourself. A worker
       from outside confirms their number by sending a code from their phone;
       the number that sent it waits for «Es suyo». -->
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
      <li
        v-for="person in outside"
        :key="person.member"
        class="flex flex-col px-4 py-2"
        data-testid="sala-outside-member"
      >
        <div class="flex min-h-12 items-center gap-3">
          <span
            class="flex size-10 flex-none items-center justify-center rounded-full bg-surface-gray-4 text-ink-gray-7"
            aria-hidden="true"
            ><span :class="[KIND_ICONS[person.kind], 'size-5']"
          /></span>
          <span class="flex min-w-0 flex-1 flex-col">
            <span class="truncate text-base font-medium text-ink-gray-9">{{
              person.name
            }}</span>
            <span class="truncate text-sm text-ink-gray-6">{{
              outsideLine(person)
            }}</span>
          </span>
          <template v-if="person.can_remove">
            <button
              v-if="confirming === person.member"
              type="button"
              class="press min-h-11 flex-none rounded-full bg-surface-red-7 px-4 text-sm font-medium text-white"
              :disabled="busy"
              data-testid="sala-outside-remove-confirm"
              @click="removeOutside(person)"
            >
              Sacar
            </button>
            <button
              v-else
              type="button"
              class="press flex size-11 flex-none items-center justify-center rounded-full text-ink-gray-7 hover:bg-surface-gray-2"
              :aria-label="`Sacar a ${person.name}`"
              :title="`Sacar a ${person.name}`"
              @click="confirming = person.member"
            >
              <span class="lucide-trash-2 size-5" aria-hidden="true" />
            </button>
          </template>
        </div>
        <div
          v-if="manages && person.confirmable && person.pending"
          class="ml-[52px] flex flex-wrap items-center gap-2 pb-1"
          data-testid="sala-outside-pending"
        >
          <span class="w-full text-sm text-ink-gray-8"
            >Mandó el código desde {{ person.pending }}</span
          >
          <Button
            class="min-h-11"
            label="Es suyo"
            :loading="busy"
            data-testid="sala-outside-yes"
            @click="confirmNumber(person, 1)"
          />
          <Button
            variant="ghost"
            class="min-h-11"
            label="No es suyo"
            :disabled="busy"
            @click="confirmNumber(person, 0)"
          />
        </div>
        <div
          v-else-if="manages && person.confirmable && !person.confirmed"
          class="ml-[52px] pb-1"
        >
          <div
            v-if="code.member === person.member"
            class="flex flex-wrap items-center gap-3"
            data-testid="sala-outside-code"
          >
            <img
              v-if="code.qr"
              :src="code.qr"
              alt="Código para su teléfono"
              class="size-36 rounded-5 bg-white p-1"
            />
            <span class="flex min-w-0 flex-col gap-1 text-sm text-ink-gray-8">
              <span
                >Que lo mande desde su WhatsApp:
                <span class="num font-semibold">{{ code.code }}</span></span
              >
              <a
                v-if="code.url"
                :href="code.url"
                target="_blank"
                rel="noopener"
                class="press min-h-11 self-start rounded-full px-3 py-2.5 font-medium text-ink-gray-9 hover:bg-surface-gray-2"
                >Abrir WhatsApp</a
              >
            </span>
          </div>
          <Button
            v-else
            class="min-h-11"
            label="Confirmar su número"
            :loading="busy && code.asking === person.member"
            data-testid="sala-outside-code-ask"
            @click="askCode(person)"
          />
        </div>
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
      <ul
        v-if="people.length || parties.length"
        class="mt-2"
        data-testid="sala-people"
      >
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
            @click="pick(person)"
          >
            <span
              class="flex size-8 flex-none items-center justify-center rounded-full bg-surface-gray-4 text-xs font-semibold text-ink-gray-7"
              aria-hidden="true"
              >{{ initials(person.name) }}</span
            >
            <span class="min-w-0 truncate">{{ person.name }}</span>
          </button>
        </li>
        <li v-for="party in parties" :key="`${party.doctype}:${party.name}`">
          <button
            type="button"
            class="state-layer flex min-h-12 w-full items-center gap-3 rounded-5 px-3 text-left text-base"
            :class="
              chosen?.party === party
                ? 'bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)]'
                : 'text-ink-gray-9'
            "
            :aria-pressed="chosen?.party === party"
            data-testid="sala-outside-candidate"
            @click="pickParty(party)"
          >
            <span
              class="flex size-8 flex-none items-center justify-center rounded-full bg-surface-gray-4 text-ink-gray-7"
              aria-hidden="true"
              ><span :class="[KIND_ICONS[party.kind], 'size-4']"
            /></span>
            <span class="flex min-w-0 flex-col">
              <span class="truncate">{{ party.label }}</span>
              <span class="truncate text-sm font-normal">{{
                party.kind_label
              }}</span>
            </span>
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
      <div v-if="chosen.party" class="flex w-full flex-col gap-2">
        <div
          v-if="chosen.party.addresses.length"
          class="flex flex-wrap gap-2"
          role="group"
          aria-label="Por dónde le llega"
        >
          <button
            v-for="way in chosen.party.addresses"
            :key="`${way.channel}:${way.address}`"
            type="button"
            :class="chipClass(chosen.way === way)"
            :aria-pressed="String(chosen.way === way)"
            data-testid="sala-outside-way"
            @click="chosen.way = way"
          >
            {{ way.channel === 'Email' ? 'Correo' : 'WhatsApp' }}
            {{ way.hint }}
          </button>
        </div>
        <p v-else class="text-sm text-ink-gray-8">
          Sin WhatsApp ni correo en su ficha: agrégalo ahí primero.
        </p>
        <Button
          variant="solid"
          class="min-h-11 w-full"
          :label="`Agregar a ${chosen.name}`"
          :loading="busy"
          :disabled="!chosen.way"
          data-testid="sala-add"
          @click="addOutside"
        />
      </div>
      <Button
        v-else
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
import { reactive, ref, watch } from 'vue'
import { Button, toast } from 'frappe-ui'
import { BottomSheet, chipClass } from '@/components/ui'
import { salasApi } from '@/salas/api'
import { outsideLine } from '@/salas/text'
import { errorText } from '@/utils/errorText'

const props = defineProps({
  open: { type: Boolean, default: false },
  room: { type: String, required: true },
  title: { type: String, default: '' },
  members: { type: Array, default: () => [] },
  /** The room's people from outside (crm.salas.outside.listing). */
  outside: { type: Array, default: () => [] },
  /** Whether this person may add someone from outside. */
  canAddOutside: { type: Boolean, default: false },
  manages: { type: Boolean, default: false },
  archived: { type: Boolean, default: false },
})
const emit = defineEmits(['update:open', 'changed', 'left', 'outside'])

// One literal class per kind (an icon class built at run time is never generated).
const KIND_ICONS = {
  Supplier: 'lucide-truck',
  Contact: 'lucide-contact',
  Employee: 'lucide-wrench',
}

const query = ref('')
const people = ref([])
const parties = ref([])
const code = reactive({ member: '', code: '', qr: '', url: '', asking: '' })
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
    parties.value = []
    searched.value = false
    return
  }
  timer = setTimeout(() => search(value), 250)
})

function pick(person) {
  chosen.value = person
}

function pickParty(party) {
  chosen.value = {
    name: party.label,
    party,
    way: party.addresses.length === 1 ? party.addresses[0] : null,
  }
}

async function search(q) {
  const mine = ++seq
  searching.value = true
  try {
    const [rows, outside] = await Promise.all([
      salasApi('people', { room: props.room, q }),
      props.canAddOutside
        ? salasApi('outside_candidates', { room: props.room, q })
        : Promise.resolve([]),
    ])
    if (mine === seq) {
      people.value = rows || []
      parties.value = outside || []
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

async function addOutside() {
  const pickd = chosen.value
  if (!pickd?.party || !pickd.way || busy.value) return
  busy.value = true
  try {
    const list = await salasApi('add_outside', {
      room: props.room,
      doctype: pickd.party.doctype,
      name: pickd.party.name,
      channel: pickd.way.channel,
      address: pickd.way.address,
    })
    toast.success(`Agregaste a ${pickd.name}`)
    chosen.value = null
    query.value = ''
    emit('outside', list)
  } catch (error) {
    toast.error(errorText(error, 'No se pudo agregar. Inténtalo de nuevo.'))
  } finally {
    busy.value = false
  }
}

async function removeOutside(person) {
  if (busy.value) return
  busy.value = true
  try {
    const list = await salasApi('remove_outside', {
      room: props.room,
      member: person.member,
    })
    confirming.value = ''
    emit('outside', list)
  } catch (error) {
    toast.error(errorText(error, 'No se pudo. Inténtalo de nuevo.'))
  } finally {
    busy.value = false
  }
}

async function askCode(person) {
  if (busy.value) return
  busy.value = true
  code.asking = person.member
  try {
    const out = await salasApi('outside_code', {
      room: props.room,
      member: person.member,
    })
    Object.assign(code, {
      member: person.member,
      code: out.code,
      qr: out.qr || '',
      url: out.url || '',
    })
  } catch (error) {
    toast.error(errorText(error, 'No se pudo. Inténtalo de nuevo.'))
  } finally {
    busy.value = false
    code.asking = ''
  }
}

async function confirmNumber(person, ok) {
  if (busy.value) return
  busy.value = true
  try {
    const list = await salasApi('outside_confirm', {
      room: props.room,
      member: person.member,
      ok,
    })
    if (code.member === person.member) code.member = ''
    emit('outside', list)
  } catch (error) {
    toast.error(errorText(error, 'No se pudo. Inténtalo de nuevo.'))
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
      code.member = ''
    }
  },
)
</script>
