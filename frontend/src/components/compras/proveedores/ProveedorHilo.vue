<template>
  <!-- One supplier's conversation, WhatsApp and mail together: what it left to
       look at, the thread as a chat, what is about to leave, and one field. The
       field says who holds it: writing here makes Muelle step aside. -->
  <div class="relative flex h-full min-w-0 flex-1 flex-col overflow-hidden">
    <AppBar
      :back="pane ? false : { name: 'ComprasProveedores' }"
      :back-label="__('Suppliers', null, 'Proveedores')"
      :title="got?.nombre || ''"
      :context="got ? holder : ''"
      :loading="loading && !!got"
      :stack="false"
      :bell="pane"
      island
    >
      <template v-if="got" #actions>
        <button
          v-if="got.ficha"
          type="button"
          :class="ICON"
          :aria-label="__('What we know of them')"
          :title="__('What we know of them')"
          @click="facts = true"
        >
          <span class="lucide-info size-5" aria-hidden="true" />
        </button>
        <button
          v-if="got.puede_escribir"
          type="button"
          :class="ICON"
          :aria-label="takeLabel"
          :title="takeLabel"
          data-tomar
          @click="take"
        >
          <span
            :class="[mine ? 'lucide-undo-2' : 'lucide-hand', 'size-5']"
            aria-hidden="true"
          />
        </button>
      </template>
    </AppBar>

    <PaneState
      v-if="problem"
      state="denied"
      :title="problem.title"
      :message="problem.detail"
    />
    <EmptyState v-else-if="!got" state="loading" />
    <template v-else>
      <div
        v-if="got.cosas.length || got.encargos.length"
        class="flex-none space-y-2 px-3 pb-2 sm:px-6"
      >
        <RouterLink
          v-for="task in got.encargos"
          :key="task.name"
          :to="encargoRoute(task.name)"
          class="state-layer flex min-h-11 items-center gap-2 rounded-5 px-2 text-sm font-medium text-ink-gray-8"
        >
          <span
            class="lucide-list-checks size-4 flex-none"
            aria-hidden="true"
          />
          <span class="min-w-0 flex-1 truncate">{{ task.titulo }}</span>
          <span
            class="lucide-chevron-right size-4 flex-none"
            aria-hidden="true"
          />
        </RouterLink>
        <CosasProveedor
          :things="got.cosas"
          :can-write="got.puede_escribir"
          @open="show"
          @done="load"
        />
      </div>

      <div
        ref="scroller"
        class="chat-look chat-paper min-h-0 flex-1 overflow-y-auto px-3 pb-2 sm:px-8"
        data-hilo
      >
        <div class="flex justify-center py-2">
          <button
            v-if="got.hay_mas"
            type="button"
            class="chat-pill press"
            :disabled="loading"
            @click="older"
          >
            {{ __('Earlier messages') }}
          </button>
        </div>
        <template v-for="d in days" :key="d.day">
          <p class="flex justify-center py-1.5">
            <span class="chat-pill">{{ dayLabel(d.day) }}</span>
          </p>
          <template v-for="row in d.rows" :key="row.key">
            <button
              v-if="row.quiet && !opened.has(row.key)"
              type="button"
              class="chat-pill press mx-auto my-1 block min-h-8"
              @click="opened.add(row.key)"
            >
              {{ quietLabel(row) }}
            </button>
            <MensajeProveedor
              v-for="(m, i) in row.quiet && !opened.has(row.key)
                ? []
                : row.items"
              :key="m.name"
              :message="m"
              :first="row.first && i === 0"
              @media="viewer = $event"
            />
          </template>
        </template>
        <div v-if="got.por_salir.length" class="space-y-2 py-2">
          <MensajePorSalir
            v-for="(m, i) in got.por_salir"
            :key="m.name"
            :message="m"
            :lead="i === 0"
            :can-write="got.puede_escribir"
            @done="load"
          />
        </div>
      </div>

      <form
        v-if="got.puede_escribir"
        class="chat-look chat-paper chat-paper-foot flex flex-none items-end gap-2 px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-1.5 sm:px-6"
        @submit.prevent="write"
      >
        <textarea
          v-model="draft"
          rows="1"
          class="min-h-12 min-w-0 flex-1 resize-none rounded-[1.5rem] border-0 !bg-[var(--chat-field)] px-4 py-3 text-lg !text-[var(--chat-ink)] placeholder:!text-[var(--chat-meta)] focus:ring-2 focus:ring-[var(--chat-accent)]"
          :placeholder="__('Message', null, 'Proveedores')"
          :aria-label="__('Message to {0}', [got.nombre])"
          @keydown.enter.exact.prevent="write"
        />
        <button
          type="submit"
          class="press flex size-12 flex-none items-center justify-center rounded-full bg-[var(--chat-action)] text-[var(--chat-action-ink)] disabled:opacity-60"
          :disabled="sending || !draft.trim()"
          :aria-label="__('Send', null, 'Proveedores')"
        >
          <span class="lucide-send-horizontal size-5" aria-hidden="true" />
        </button>
      </form>
    </template>

    <FichaProveedor
      v-if="got?.ficha"
      v-model:open="facts"
      :data="got"
      @done="load"
    />
    <MediaViewer
      v-if="viewer"
      :open="!!viewer"
      :items="[viewer]"
      @update:open="viewer = null"
    />
  </div>
</template>
<script setup>
import '@/components/chat/chat.css'
import {
  computed,
  defineAsyncComponent,
  nextTick,
  reactive,
  ref,
  watch,
} from 'vue'
import { toast } from 'frappe-ui'
import { AppBar, EmptyState, PaneState } from '@/components/ui'
import CosasProveedor from './CosasProveedor.vue'
import MensajePorSalir from './MensajePorSalir.vue'
import MensajeProveedor from './MensajeProveedor.vue'
import { problemOf } from '@/composables/useCompras'
import {
  encargoRoute,
  proveedoresApi,
  threadRows,
  useProveedoresLive,
} from '@/composables/useProveedores'
import { chatDays } from '@/utils/chatDays'
import { scrollWithin } from '@/utils/scrollWithin'
import { dayLabel } from '@/salas/when'

const FichaProveedor = defineAsyncComponent(
  () => import('./FichaProveedor.vue'),
)
const MediaViewer = defineAsyncComponent(
  () => import('@/components/ui/MediaViewer.vue'),
)

const props = defineProps({
  name: { type: String, required: true },
  pane: { type: Boolean, default: false },
})
const emit = defineEmits(['changed'])
const ICON =
  'press flex size-12 items-center justify-center rounded-full text-ink-gray-8 sm:size-10'

const got = ref(null)
const problem = ref(null)
const loading = ref(false)
const sending = ref(false)
const draft = ref('')
const facts = ref(false)
const viewer = ref(null)
const scroller = ref(null)
const opened = reactive(new Set())

const mine = computed(() => got.value?.control === 'Persona')
const holder = computed(() =>
  got.value.no_escribir
    ? __('They asked not to be written to')
    : !mine.value
      ? __('Muelle has it')
      : got.value.lo_lleva
        ? __('{0} has it', [got.value.lo_lleva])
        : __('A person has it'),
)
const takeLabel = computed(() =>
  mine.value ? __('Give it back to Muelle') : __('I take the conversation'),
)
const reader = {
  at: (row) => row.m.momento,
  side: (row) => row.m.sentido,
}
const days = computed(() =>
  chatDays(threadRows(got.value?.mensajes || []), reader).map((d) => ({
    day: d.day,
    rows: d.items.map((i) => ({ ...i.m, first: i.first })),
  })),
)
const quietLabel = (row) =>
  row.items.length === 1
    ? __('1 promotion kept')
    : __('{0} promotions kept', [row.items.length])

async function load() {
  loading.value = true
  try {
    const first = !got.value
    const near = nearEnd()
    got.value = await proveedoresApi('conversacion', { name: props.name })
    problem.value = null
    if (first || near) await toEnd()
  } catch (e) {
    problem.value = problemOf(e)
    got.value = null
  } finally {
    loading.value = false
  }
}
const nearEnd = () => {
  const el = scroller.value
  return !el || el.scrollHeight - el.scrollTop - el.clientHeight < 160
}
async function toEnd() {
  await nextTick()
  if (scroller.value) scroller.value.scrollTop = scroller.value.scrollHeight
}

async function older() {
  loading.value = true
  try {
    const page = await proveedoresApi('conversacion', {
      name: props.name,
      antes: got.value.mensajes[0]?.momento,
    })
    got.value.mensajes = [...page.mensajes, ...got.value.mensajes]
    got.value.hay_mas = page.hay_mas
  } catch (e) {
    toast.error(problemOf(e).detail)
  } finally {
    loading.value = false
  }
}

async function write() {
  const texto = draft.value.trim()
  if (!texto || sending.value) return
  sending.value = true
  try {
    const sent = await proveedoresApi('escribir', { name: props.name, texto })
    if (sent.estado === 'Fallido') toast.error(sent.error)
    draft.value = ''
    await load()
    await toEnd()
    emit('changed')
  } catch (e) {
    toast.error(problemOf(e).detail)
  } finally {
    sending.value = false
  }
}

async function take() {
  try {
    got.value = await proveedoresApi(mine.value ? 'devolver' : 'tomar', {
      name: props.name,
    })
    emit('changed')
  } catch (e) {
    toast.error(problemOf(e).detail)
  }
}

function show(thing) {
  for (const row of threadRows(got.value.mensajes))
    if (row.items.some((m) => m.name === thing.name)) opened.add(row.key)
  nextTick(() => {
    const el = scroller.value?.querySelector(
      `[data-mensaje="${CSS.escape(thing.name)}"]`,
    )
    if (el) scrollWithin(el, { block: 'center' })
  })
}

watch(
  () => props.name,
  () => {
    got.value = null
    opened.clear()
    draft.value = ''
    load()
  },
  { immediate: true },
)
useProveedoresLive((event) => event.hilo === props.name, load)
</script>
