<template>
  <!-- The record's room, in its island beside the ways to reach the person:
       one tap opens it (and starts it the first time). The count is what is
       new for this person in it. Shown only where the shop turned rooms on for
       this kind of record. -->
  <button
    v-if="shown"
    type="button"
    :class="ICON"
    class="relative"
    :aria-label="label"
    :title="label"
    :aria-busy="busy ? 'true' : undefined"
    data-reach="sala"
    data-testid="sala-door"
    @click="open()"
  >
    <span
      :class="[
        busy
          ? 'lucide-loader-circle animate-spin motion-reduce:animate-none'
          : 'lucide-message-square-text',
        'size-5',
      ]"
      aria-hidden="true"
    />
    <span
      v-if="unread"
      class="num pointer-events-none absolute right-0 top-0 min-w-4 rounded-full bg-[var(--muelle-accent)] px-1 text-center text-[10px] font-semibold leading-4 text-[var(--muelle-accent-ink)]"
      aria-hidden="true"
      data-testid="sala-door-count"
      >{{ countLabel(unread) }}</span
    >
  </button>
</template>
<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { toast } from 'frappe-ui'
import { failedWith, salasApi } from '@/salas/api'
import { countLabel, onSalaEvent, salasFor } from '@/salas/live'
import { useSalaRecord } from '@/salas/record'
import { errorText } from '@/utils/errorText'

const ICON =
  'press flex size-10 flex-none items-center justify-center rounded-full text-ink-gray-7 active:bg-surface-gray-3 [@media(hover:hover)]:hover:bg-surface-gray-3'

const record = useSalaRecord()
const route = useRoute()
const router = useRouter()
const state = ref(null)
const busy = ref(false)

const doctype = computed(() => record?.doctype() || '')
const name = computed(() => record?.name() || '')
const on = computed(() => salasFor(doctype.value) && !!name.value)
const shown = computed(() => on.value && state.value?.enabled !== false)
const mine = computed(
  () => (state.value?.rooms || []).find((room) => room.member) || null,
)
const unread = computed(() => mine.value?.unread || 0)
const label = computed(() => {
  if (unread.value)
    return unread.value === 1
      ? 'Sala, 1 mensaje nuevo'
      : `Sala, ${unread.value} mensajes nuevos`
  return mine.value || state.value?.can_open !== false
    ? 'Sala'
    : 'Sala de su equipo'
})

async function load() {
  if (!on.value) return
  try {
    state.value = await salasApi('for_record', {
      doctype: doctype.value,
      name: name.value,
    })
  } catch {
    state.value = { enabled: false }
  }
}

watch([doctype, name, on], load, { immediate: true })
const stop = onSalaEvent((data) => {
  if (!mine.value || !data?.room || data.room === mine.value.name) load()
})
onBeforeUnmount(stop)

function go(room) {
  router.push({
    path: `/salas/${encodeURIComponent(room)}`,
    query: { de: route.fullPath },
  })
}

async function open(retry = true) {
  if (busy.value) return
  if (mine.value) return go(mine.value.name)
  if (state.value && state.value.can_open === false) {
    toast.error(
      'Esta sala ya tiene su equipo. Pídele a alguien de la sala que te agregue.',
    )
    return
  }
  busy.value = true
  try {
    const out = await salasApi('open_for_record', {
      doctype: doctype.value,
      name: name.value,
    })
    busy.value = false
    go(out.room)
  } catch (error) {
    busy.value = false
    // Two people started the room in the same instant: once more finds it.
    if (retry && failedWith(error, 'RoomRace')) {
      return open(false)
    }
    toast.error(
      errorText(error, 'No se pudo abrir la sala. Inténtalo de nuevo.'),
    )
  }
}
</script>
