<template>
  <!-- The record's room, in its island beside the ways to reach the person:
       one tap opens it (and starts it the first time: the room page shows at
       once and waits there on the start). The count is what is new for this
       person in it. Shown only where the shop turned rooms on for this kind of
       record. -->
  <button
    v-if="shown"
    type="button"
    :class="ICON"
    class="relative"
    :aria-label="label"
    :title="label"
    :aria-busy="going ? 'true' : undefined"
    data-reach="sala"
    data-testid="sala-door"
    @pointerdown="warm"
    @click="open()"
  >
    <span
      :class="[
        going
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
import { NEW_ROOM, openForRecord, salasApi } from '@/salas/api'
import { countLabel, onSalaEvent, salasFor } from '@/salas/live'
import { useSalaRecord } from '@/salas/record'

const ICON =
  'press flex size-10 flex-none items-center justify-center rounded-full text-ink-gray-7 active:bg-surface-gray-3 [@media(hover:hover)]:hover:bg-surface-gray-3'

const record = useSalaRecord()
const route = useRoute()
const router = useRouter()
const state = ref(null)
// the room page is on its way (it loads while the tap lands)
const going = ref(false)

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

function go(room, query = {}) {
  going.value = true
  router
    .push({
      path: `/salas/${encodeURIComponent(room)}`,
      query: { ...query, de: route.fullPath },
      // the room page's bar reads the record until the room's own title comes
      state: { titulo: record?.title?.() || '' },
    })
    .finally(() => (going.value = false))
}

// A press starts loading the room page, so the tap lands on it.
function warm() {
  const page = router.resolve(`/salas/${NEW_ROOM}`).matched.at(-1)
  const load = page?.components?.default
  if (typeof load === 'function') Promise.resolve(load()).catch(() => {})
}

function open() {
  if (going.value) return
  if (mine.value) return go(mine.value.name)
  if (state.value && state.value.can_open === false) {
    toast.error(
      'Esta sala ya tiene su equipo. Pídele a alguien de la sala que te agregue.',
    )
    return
  }
  // The room page shows now and waits on this call; a refusal reads there.
  openForRecord(doctype.value, name.value).catch(() => {})
  go(NEW_ROOM, { tipo: doctype.value, registro: name.value })
}
</script>
