<template>
  <!-- One room, WhatsApp-style: the room's name over its record's kind, the
       record and the people as the bar's two icons; the thread fills the
       screen and the composer sits at the thumb. New messages arrive live
       (crm_sala on the person's own channel); reading the room clears its
       count and its mentions in the bell. What the person does here shows at
       the tap (salas/writes.js). Opened from a record whose room is still to
       start, the page waits on it under /salas/nueva. -->
  <div class="flex h-full w-full min-w-0 flex-col" data-sala-room>
    <AppBar
      v-if="phone"
      :back="backTo"
      back-label="Salas"
      :title="title"
      :context="kind"
      :stack="false"
    >
      <template #actions>
        <component
          :is="recordLink.tag"
          v-if="recordLink"
          v-bind="recordLink.attrs"
          class="press flex size-12 flex-none items-center justify-center rounded-full text-ink-gray-7"
          :aria-label="`Abrir ${room.record.kind || 'registro'}`"
          :title="`Abrir ${room.record.kind || 'registro'}`"
          data-testid="sala-record"
        >
          <span class="lucide-file-text size-6" aria-hidden="true" />
        </component>
        <RouterLink
          v-if="room?.customer"
          :to="room.customer.route"
          class="press flex size-12 flex-none items-center justify-center rounded-full text-ink-gray-7"
          :aria-label="`Conversación con el cliente: ${room.customer.label}`"
          :title="`Conversación con el cliente: ${room.customer.label}`"
          data-testid="sala-customer"
        >
          <span class="lucide-message-circle size-6" aria-hidden="true" />
        </RouterLink>
        <button
          v-if="room"
          type="button"
          class="press relative flex size-12 flex-none items-center justify-center rounded-full text-ink-gray-7"
          :aria-label="`Personas en la sala: ${people}`"
          title="Personas en la sala"
          data-testid="sala-members-open"
          @click="membersOpen = true"
        >
          <span class="lucide-users size-6" aria-hidden="true" />
          <span
            class="num absolute bottom-1.5 right-1 min-w-4 rounded-full bg-surface-gray-4 px-1 text-center text-[0.625rem] font-semibold leading-4 text-ink-gray-8"
            aria-hidden="true"
            >{{ people }}</span
          >
        </button>
      </template>
    </AppBar>
    <header
      v-else
      class="mx-auto flex w-full max-w-3xl items-center gap-3 px-4 pb-2 pt-6"
    >
      <RouterLink
        :to="backTo"
        class="press flex size-11 flex-none items-center justify-center rounded-full text-ink-gray-7 hover:bg-surface-gray-2"
        aria-label="Volver"
        title="Volver"
      >
        <span class="lucide-arrow-left size-5" aria-hidden="true" />
      </RouterLink>
      <span class="flex min-w-0 flex-1 flex-col">
        <span v-if="kind" class="text-sm text-ink-gray-6">{{ kind }}</span>
        <h1 class="title-face truncate text-2xl font-semibold text-ink-gray-9">
          {{ title }}
        </h1>
      </span>
      <component
        :is="recordLink.tag"
        v-if="recordLink"
        v-bind="recordLink.attrs"
        class="press flex min-h-11 flex-none items-center gap-2 rounded-full px-4 text-sm font-medium text-ink-gray-8 hover:bg-surface-gray-2"
        data-testid="sala-record"
      >
        <span class="lucide-file-text size-4" aria-hidden="true" />
        Abrir {{ (room.record.kind || 'registro').toLowerCase() }}
      </component>
      <RouterLink
        v-if="room?.customer"
        :to="room.customer.route"
        class="press flex min-h-11 flex-none items-center gap-2 rounded-full px-4 text-sm font-medium text-ink-gray-8 hover:bg-surface-gray-2"
        :title="room.customer.label"
        data-testid="sala-customer"
      >
        <span class="lucide-message-circle size-4" aria-hidden="true" />
        Cliente
      </RouterLink>
      <button
        v-if="room"
        type="button"
        class="press flex min-h-11 flex-none items-center gap-2 rounded-full px-4 text-sm font-medium text-ink-gray-8 hover:bg-surface-gray-2"
        data-testid="sala-members-open"
        @click="membersOpen = true"
      >
        <span class="lucide-users size-4" aria-hidden="true" />
        <span class="num">{{ people }}</span>
      </button>
    </header>

    <div
      ref="scroller"
      class="relative min-h-0 flex-1 overflow-y-auto"
      data-testid="sala-thread"
      @scroll.passive="onScroll"
    >
      <div class="mx-auto w-full max-w-3xl px-3 pb-3">
        <EmptyState
          v-if="problem && !messages.length"
          state="error"
          title="No se pudo abrir la sala"
          :message="problem"
          :action="denied ? 'Ir a mis salas' : 'Reintentar'"
          @action="denied ? router.push('/salas') : load()"
        />
        <EmptyState
          v-else-if="loading && !messages.length"
          state="loading"
          title="Abriendo la sala…"
        />
        <div v-if="more" class="flex justify-center pt-3">
          <button
            type="button"
            class="press min-h-11 rounded-full px-4 text-sm font-medium text-ink-gray-8 hover:bg-surface-gray-2"
            :disabled="older"
            data-testid="sala-older"
            @click="loadOlder"
          >
            {{ older ? 'Cargando…' : 'Ver mensajes anteriores' }}
          </button>
        </div>
        <template v-for="row in rows" :key="row.key">
          <div v-if="row.type === 'day'" class="flex justify-center pb-1 pt-4">
            <span
              class="rounded-full bg-surface-gray-2 px-3 py-1 text-xs font-medium text-ink-gray-7"
              >{{ dayLabel(row.day) }}</span
            >
          </div>
          <template v-else>
            <div
              v-if="row.key === unreadFrom"
              class="my-3 flex items-center gap-3 text-xs font-medium text-ink-gray-7"
              data-testid="sala-unread-line"
            >
              <span class="h-px flex-1 bg-outline-gray-2" />
              Mensajes nuevos
              <span class="h-px flex-1 bg-outline-gray-2" />
            </div>
            <p
              v-if="row.type === 'system'"
              class="my-2 text-center text-sm text-ink-gray-6"
              data-testid="sala-system"
            >
              {{ row.message.body }}
            </p>
            <SalaMessage
              v-else
              :message="row.message"
              :first="row.first"
              :last="row.last"
              :card-error="writes.cardErrors[row.message.name] || ''"
              :editable="!archived"
              :members="room?.members || []"
              @view="view"
              @card="writes.answerCard"
              @retry="writes.retry"
              @edit="edit"
            />
          </template>
        </template>
      </div>
      <div
        v-if="behind"
        class="pointer-events-none sticky bottom-3 flex justify-center"
      >
        <button
          type="button"
          class="ui-inverse press pointer-events-auto flex min-h-11 items-center gap-2 rounded-full px-4 text-sm font-medium shadow-md"
          data-testid="sala-new-below"
          @click="toBottom(true)"
        >
          <span class="lucide-arrow-down size-4" aria-hidden="true" />
          Mensajes nuevos
        </button>
      </div>
    </div>

    <div class="mx-auto w-full max-w-3xl flex-none">
      <div
        v-if="archived"
        class="m-3 flex flex-wrap items-center gap-3 rounded-7 bg-surface-gray-2 px-4 py-3"
        data-testid="sala-archived"
      >
        <span class="min-w-0 flex-1 text-sm text-ink-gray-8"
          >La sala está archivada.</span
        >
        <Button
          v-if="room.record"
          variant="solid"
          class="min-h-11"
          label="Abrir de nuevo"
          @click="reopen"
        />
      </div>
      <SalaComposer
        v-else-if="room"
        ref="composer"
        :room="name"
        :members="room.members"
        :outside="room.outside || []"
        :customer="room.customer"
        @send="send"
      />
    </div>

    <SalaMembersSheet
      v-if="room && membersWanted"
      v-model:open="membersOpen"
      :room="name"
      :title="room.title"
      :members="room.members"
      :outside="room.outside || []"
      :can-add-outside="!!room.can_add_outside"
      :manages="room.manages"
      :archived="archived"
      @changed="(members) => (room.members = members)"
      @outside="(list) => (room.outside = list)"
      @left="left"
    />
    <MediaViewer
      v-if="viewer.items.length"
      v-model:open="viewer.open"
      v-model:index="viewer.index"
      :items="viewer.items"
      :title="room?.title || ''"
    />
  </div>
</template>
<script setup>
import {
  computed,
  defineAsyncComponent,
  getCurrentInstance,
  nextTick,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  watch,
} from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Button, toast } from 'frappe-ui'
import { AppBar, EmptyState } from '@/components/ui'
import SalaComposer from '@/components/salas/SalaComposer.vue'
import SalaMessage from '@/components/salas/SalaMessage.vue'
import { isMobile as phone } from '@/composables/breakpoint'
import { NEW_ROOM, failedWith, openForRecord, salasApi } from '@/salas/api'
import { onSalaEvent, refreshSalas, startSalasLive } from '@/salas/live'
import { firstUnread, threadRows } from '@/salas/text'
import { dayLabel } from '@/salas/when'
import { useSalaWrites } from '@/salas/writes'
import { kindLabel } from '@/utils/display'
import { errorText } from '@/utils/errorText'
import { scrollWithin } from '@/utils/scrollWithin'

const SalaMembersSheet = defineAsyncComponent(
  () => import('@/components/salas/SalaMembersSheet.vue'),
)
const MediaViewer = defineAsyncComponent(
  () => import('@/components/ui/MediaViewer.vue'),
)

const route = useRoute()
const router = useRouter()
const name = computed(() => String(route.params.name || ''))
const room = ref(null)
const messages = ref([])
const more = ref(false)
const loading = ref(false)
const older = ref(false)
const problem = ref('')
const denied = ref(false)
const unreadFrom = ref('')
const behind = ref(false)
const membersOpen = ref(false)
const membersWanted = ref(false)
const viewer = reactive({ open: false, index: 0, items: [] })
const scroller = ref(null)
const composer = ref(null)
// The record's title and kind its door sent, for the bar until the room's own arrive.
const arriving = ref('')
const arrivingKind = ref('')

watch(membersOpen, (open) => {
  if (open) membersWanted.value = true
})

const writes = useSalaWrites({
  room: () => name.value,
  header: () => room.value,
  messages,
  merge,
  readAgain: fresh,
})

// The thread as read, a card answered at the tap as it shows now, then the
// messages still on their way (one a read already brought shows once).
const rows = computed(() =>
  threadRows([
    ...messages.value.map((m) =>
      writes.cardsAsked[m.name] ? { ...m, card: writes.cardsAsked[m.name] } : m,
    ),
    ...writes.outbox.value.filter(
      (m) => m.room === name.value && !writes.isKnown(m.client_id),
    ),
  ]),
)
const archived = computed(
  () => !!room.value && room.value.status !== 'Open' && !writes.reopening(),
)
const title = computed(() => room.value?.title || arriving.value || 'Sala')
const kind = computed(
  () => (room.value ? room.value.record?.kind : arrivingKind.value) || '',
)
// Everyone in the room, the people from outside too.
const people = computed(
  () => (room.value?.members.length || 0) + (room.value?.outside?.length || 0),
)

// Back to the page the room was opened from (a record), else the rooms list.
const backTo = computed(() => {
  const from = String(route.query.de || '')
  return from.startsWith('/') && !from.startsWith('//') ? from : '/salas'
})

// The record opens where the shell opens it: a /crm page, a sibling app or the Desk.
const recordLink = computed(() => {
  const record = room.value?.record
  if (!record) return null
  if (record.route) return { tag: 'RouterLink', attrs: { to: record.route } }
  const href = record.href || record.desk
  return href ? { tag: 'a', attrs: { href } } : null
})

function merge(list) {
  const seen = new Map(messages.value.map((m) => [m.name, m]))
  for (const m of list) seen.set(m.name, m)
  messages.value = [...seen.values()].sort((a, b) =>
    String(a.at).localeCompare(String(b.at)),
  )
}

function nearBottom() {
  const el = scroller.value
  if (!el) return true
  return el.scrollHeight - el.scrollTop - el.clientHeight < 120
}

function toBottom(smooth = false) {
  nextTick(() => {
    const el = scroller.value
    if (!el) return
    el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' })
    behind.value = false
  })
}

function onScroll() {
  if (behind.value && nearBottom()) {
    behind.value = false
    markRead()
  }
}

let readTimer = null
function markRead() {
  clearTimeout(readTimer)
  readTimer = setTimeout(async () => {
    if (document.visibilityState === 'hidden' || !room.value) return
    try {
      await salasApi('mark_read', { room: name.value })
      refreshSalas()
    } catch {
      // the next read marks it
    }
  }, 600)
}

let seq = 0
async function load() {
  const sent = window.history.state || {}
  arriving.value = String(sent.titulo || '')
  arrivingKind.value = kindLabel(String(sent.tipo || route.query.tipo || ''))
  if (name.value === NEW_ROOM) return start()
  const mine = ++seq
  loading.value = true
  problem.value = ''
  denied.value = false
  try {
    const data = await salasApi('read', { room: name.value })
    if (mine !== seq) return
    room.value = data.room
    messages.value = data.messages || []
    more.value = Boolean(data.more)
    const index = firstUnread(messages.value, data.last_read)
    unreadFrom.value = index >= 0 ? messages.value[index].name : ''
    toBottom()
    markRead()
  } catch (error) {
    if (mine !== seq) return
    denied.value = failedWith(error, 'PermissionError|DoesNotExistError')
    problem.value = errorText(error, 'Revisa tu conexión e inténtalo de nuevo.')
  } finally {
    if (mine === seq) loading.value = false
  }
}

// A record's room opened from its door: the page shows at the tap and waits
// here on the open (or the start) the door already asked for.
async function start() {
  const mine = ++seq
  loading.value = true
  problem.value = ''
  denied.value = false
  const doctype = String(route.query.tipo || '')
  const record = String(route.query.registro || '')
  if (!doctype || !record) {
    denied.value = true
    problem.value = 'Ábrela desde su registro.'
    loading.value = false
    return
  }
  try {
    const out = await openForRecord(doctype, record, { take: true })
    if (mine !== seq) return
    router.replace({
      path: `/salas/${encodeURIComponent(out.room)}`,
      query: route.query.de ? { de: route.query.de } : {},
      state: { titulo: arriving.value, tipo: doctype },
    })
  } catch (error) {
    if (mine !== seq) return
    denied.value = failedWith(error, 'PermissionError|DoesNotExistError')
    problem.value = errorText(
      error,
      'No se pudo abrir la sala. Inténtalo de nuevo.',
    )
    loading.value = false
  }
}

// What arrived since: the newest page merged into what is shown.
async function fresh() {
  try {
    const stick = nearBottom()
    const data = await salasApi('read', { room: name.value })
    room.value = data.room
    merge(data.messages || [])
    if (stick) {
      toBottom(true)
      markRead()
    } else behind.value = true
  } catch (error) {
    if (failedWith(error, 'PermissionError')) {
      // Taken out of the room, or the record closed to this person.
      toast.error(errorText(error, 'Ya no puedes ver esta sala.'))
      router.replace('/salas')
    }
  }
}

async function loadOlder() {
  if (older.value || !messages.value.length) return
  older.value = true
  const el = scroller.value
  const height = el?.scrollHeight || 0
  try {
    const data = await salasApi('read', {
      room: name.value,
      before: messages.value[0].at,
    })
    merge(data.messages || [])
    more.value = Boolean(data.more)
    nextTick(() => {
      if (el) el.scrollTop += el.scrollHeight - height
    })
  } catch (error) {
    toast.error(errorText(error, 'No se pudieron cargar.'))
  } finally {
    older.value = false
  }
}

function send(draft) {
  writes.send(draft)
  unreadFrom.value = ''
  toBottom()
}

// «Abrir de nuevo»: the composer takes the strip's place; a thread read to
// its end stays at its end.
function reopen() {
  const stick = nearBottom()
  writes.reopen()
  if (stick) toBottom()
}

// A tap that did not go says why under its row (a card's buttons back, a
// message «No se mandó»): the thread moves just enough to show that line.
let said = new Set()
watch(
  () => [
    ...Object.keys(writes.cardErrors).map((key) => [key, 'sala-card-error']),
    ...writes.outbox.value
      .filter((m) => m.state === 'failed')
      .map((m) => [m.name, 'sala-not-sent']),
  ],
  (lines) => {
    const now = new Set()
    for (const [key, testid] of lines) {
      now.add(`${key} ${testid}`)
      if (!said.has(`${key} ${testid}`)) reveal(key, testid)
    }
    said = now
  },
  { flush: 'post' },
)

function reveal(key, testid) {
  const row = [
    ...(scroller.value?.querySelectorAll('[data-message]') || []),
  ].find((el) => el.dataset.message === key)
  const why = row?.querySelector(`[data-testid="${testid}"]`)
  if (!why) return
  // A card's reason sits inside it: the whole card shows, its foot under the
  // reason, unless the card is taller than the thread.
  const card = why.closest('[data-testid="sala-card"]')
  const fits = card && card.offsetHeight <= (scroller.value?.clientHeight || 0)
  scrollWithin(fits ? card : why, { block: 'nearest' })
}

// «Editar» on a refused message: its words and files go back to the box.
function edit(message) {
  composer.value?.restore(writes.edit(message))
}

function view(message, index) {
  viewer.items = (message.files || [])
    .filter((f) => f.kind === 'image' || f.kind === 'video')
    .map((f) => ({ url: f.url, kind: f.kind, key: f.name, name: f.file_name }))
  viewer.index = index
  viewer.open = true
}

function left() {
  membersOpen.value = false
  toast.success('Saliste de la sala')
  refreshSalas()
  router.replace('/salas')
}

function onVisible() {
  if (document.visibilityState !== 'hidden' && room.value) writes.changed()
}

const socket = getCurrentInstance()?.appContext.config.globalProperties.$socket
const stop = onSalaEvent((data) => {
  if (data?.room && data.room !== name.value) return
  if (data?.type === 'read' || !room.value) return
  writes.changed()
})
onMounted(() => {
  startSalasLive(socket)
  document.addEventListener('visibilitychange', onVisible)
  load()
})
onBeforeUnmount(() => {
  stop()
  clearTimeout(readTimer)
  document.removeEventListener('visibilitychange', onVisible)
})
watch(name, (value, before) => {
  if (value && value !== before) {
    messages.value = []
    room.value = null
    writes.reset()
    load()
  }
})
</script>
