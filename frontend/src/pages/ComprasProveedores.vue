<template>
  <!-- Compras › Proveedores: the suppliers' conversations, those with something
       to look at first, over the open tasks. ≥1024: the list stays beside the
       conversation. Off until the owner turns it on; whoever may see nothing
       is told whom to ask. -->
  <div class="flex h-full min-w-0 flex-1 overflow-hidden">
    <div
      v-if="wide || !name"
      :class="[
        'relative flex h-full min-w-0 flex-col overflow-hidden',
        wide && on ? 'w-96 flex-none border-r border-outline-gray-1' : 'flex-1',
      ]"
    >
      <AppBar
        v-model:search="search"
        v-model:search-open="searchOpen"
        :back="{ name: 'Compras' }"
        :back-label="__('Compras', null, 'Compras')"
        :title="__('Suppliers', null, 'Proveedores')"
        :searchable="on && state.todos"
        :search-label="__('Search supplier or words')"
        :loading="loading && loaded"
      >
        <template v-if="on && state.dueno" #actions>
          <button
            type="button"
            class="press flex size-12 items-center justify-center rounded-full text-ink-gray-8 sm:size-10"
            :aria-label="__('Settings')"
            :title="__('Settings')"
            data-ajustes
            @click="settings = true"
          >
            <span class="lucide-settings-2 size-5" aria-hidden="true" />
          </button>
        </template>
      </AppBar>
      <div class="min-h-0 flex-1 overflow-y-auto pb-28 sm:pb-10">
        <EmptyState
          v-if="problem"
          state="error"
          role="alert"
          :title="problem.title"
          :message="problem.detail"
          :action="__('Retry', null, 'Compras')"
          @action="load"
        />
        <EmptyState v-else-if="!loaded" state="loading" role="status" />
        <EmptyState
          v-else-if="!state.activo && state.dueno"
          :title="__('Your suppliers, apart from your customers')"
          :message="
            __(
              'Their WhatsApp and email leave the customers’ inbox and only you see them.',
            )
          "
          :action="busy ? '' : __('Turn on')"
          @action="turnOn"
        />
        <EmptyState
          v-else-if="!state.puede"
          :title="__('Closed', null, 'Proveedores')"
          :message="__('Ask the owner to let you see the suppliers.')"
        />
        <template v-else>
          <p
            v-if="state.mudanza && state.mudanza !== 'Lista'"
            class="px-4 py-2 text-sm text-ink-gray-7"
            role="status"
          >
            {{ __('Moving the earlier messages…') }}
          </p>
          <section
            v-for="doubt in state.dudas || []"
            :key="doubt.name"
            class="mx-3 mb-2 rounded-6 bg-surface-gray-2 p-3"
          >
            <p class="text-md font-medium text-ink-gray-9">
              {{
                __('Does {0} sell to you or buy from you?', [doubt.proveedor])
              }}
            </p>
            <p class="text-sm text-ink-gray-7">
              {{
                __('{0} is also your customer {1}', [
                  doubt.direccion,
                  doubt.cliente_nombre,
                ])
              }}
            </p>
            <div class="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                :class="BTN.tonal"
                @click="decide(doubt, 1)"
              >
                {{ __('They sell to me') }}
              </button>
              <button type="button" :class="BTN.text" @click="decide(doubt, 0)">
                {{ __('They buy from me') }}
              </button>
            </div>
          </section>
          <FilterChips
            v-if="state.todos"
            class="px-3 pb-1"
            :label="__('Filter')"
            :model-value="only"
            :chips="chips"
            @update:model-value="setOnly"
          />
          <ListGroup v-if="tasks.length && !search && only !== 'cosas'">
            <ListRow
              v-for="task in tasks"
              :key="task.name"
              icon="lucide-list-checks"
              :title="task.titulo"
              :subtitle="taskLine(task)"
              :to="encargoRoute(task.name)"
              :data-encargo="task.name"
            >
              <template v-if="task.por_aprobar" #trailing>
                <StatusChip
                  :label="__('{0} to send', [task.por_aprobar])"
                  tone="warning"
                />
              </template>
            </ListRow>
          </ListGroup>
          <ul v-if="only !== 'encargos'" class="mt-1" data-conversaciones>
            <li v-for="row in rows" :key="row.name">
              <ListRow
                :avatar="row.nombre"
                :title="row.nombre"
                :subtitle="row.vista"
                :meta="chatWhen(row.ultimo_en)"
                :strong="!!row.cosas"
                :selected="wide && row.name === name"
                :to="hiloRoute(row.name)"
              >
                <template #trailing>
                  <StatusChip
                    v-if="row.cosas"
                    :label="
                      row.cosas === 1
                        ? __('1 thing')
                        : __('{0} things', [row.cosas])
                    "
                    tone="warning"
                  />
                </template>
              </ListRow>
            </li>
          </ul>
          <EmptyState
            v-if="nothing"
            :title="
              search
                ? __('No supplier matches «{0}»', [search])
                : __('Nothing here yet')
            "
          />
          <button
            v-if="more && only !== 'encargos'"
            type="button"
            :class="['mx-3', BTN.text]"
            :disabled="loading"
            @click="loadThreads(true)"
          >
            {{ __('Show more', null, 'Proveedores') }}
          </button>
        </template>
      </div>
      <Fab
        v-if="on && state.dueno"
        :label="__('Ask suppliers')"
        icon="lucide-plus"
        :extended="!wide"
        @click="asking = true"
      />
    </div>
    <ProveedorHilo
      v-if="name && on"
      :key="name"
      :name="name"
      :pane="wide"
      @changed="loadThreads()"
    />
    <div v-else-if="wide && on" class="min-w-0 flex-1 bg-surface-base" />
    <AjustesProveedores
      v-if="settings"
      v-model:open="settings"
      :state="state"
      @changed="load"
    />
    <EncargoNuevo
      v-if="asking"
      v-model:open="asking"
      @created="(task) => router.push(encargoRoute(task.name))"
    />
  </div>
</template>
<script setup>
import {
  computed,
  defineAsyncComponent,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
} from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { toast } from 'frappe-ui'
import {
  AppBar,
  EmptyState,
  Fab,
  FilterChips,
  ListGroup,
  ListRow,
  StatusChip,
} from '@/components/ui'
import { isWide as wide } from '@/composables/breakpoint'
import { problemOf } from '@/composables/useCompras'
import {
  day,
  encargoRoute,
  hiloRoute,
  proveedoresApi,
  useProveedoresLive,
} from '@/composables/useProveedores'
import { BTN } from '@/documentos/tools'
import { chatWhen } from '@/utils/chatDays'

const ProveedorHilo = defineAsyncComponent(
  () => import('@/components/compras/proveedores/ProveedorHilo.vue'),
)
const AjustesProveedores = defineAsyncComponent(
  () => import('@/components/compras/proveedores/AjustesProveedores.vue'),
)
const EncargoNuevo = defineAsyncComponent(
  () => import('@/components/compras/proveedores/EncargoNuevo.vue'),
)

const route = useRoute()
const router = useRouter()
const name = computed(() => String(route.params.name || ''))
const state = ref({})
const on = computed(() => !!(state.value.activo && state.value.puede))
const rows = ref([])
const tasks = ref([])
const things = ref(0)
const more = ref(false)
const search = ref('')
const searchOpen = ref(false)
const only = ref('')
const loading = ref(false)
const loaded = ref(false)
const busy = ref(false)
const problem = ref(null)
const settings = ref(false)
const asking = ref(route.query.nuevo === '1')

const chips = computed(() => [
  { value: '', label: __('All', null, 'Proveedores') },
  {
    value: 'cosas',
    label: __('To look at', null, 'Proveedores'),
    count: things.value || undefined,
  },
  {
    value: 'encargos',
    label: __('Tasks', null, 'Proveedores'),
    count: tasks.value.length || undefined,
  },
])
const nothing = computed(
  () =>
    !loading.value &&
    !(only.value !== 'encargos' && rows.value.length) &&
    !(only.value !== 'cosas' && !search.value && tasks.value.length),
)
const taskLine = (task) =>
  [
    task.status === 'Pausado' ? __('Paused', null, 'Proveedores') : '',
    __('{0} of {1} answered', [task.contestaron, task.proveedores.length]),
    task.para_cuando ? __('for {0}', [day(task.para_cuando)]) : '',
  ]
    .filter(Boolean)
    .join(', ')

async function load() {
  loading.value = true
  problem.value = null
  try {
    state.value = await proveedoresApi('estado')
    if (on.value) await Promise.all([loadThreads(), loadTasks()])
    loaded.value = true
    // beside the list there is always a conversation, the first to look at
    if (wide.value && !name.value && rows.value[0])
      router.replace(hiloRoute(rows.value[0].name))
  } catch (e) {
    problem.value = problemOf(e)
  } finally {
    loading.value = false
  }
}
let ticket = 0
async function loadThreads(next = false) {
  if (!state.value.todos) return
  const mine = ++ticket
  const got = await proveedoresApi('conversaciones', {
    q: search.value,
    solo: only.value === 'cosas' ? 'cosas' : '',
    start: next ? rows.value.length : 0,
  })
  if (mine !== ticket) return
  rows.value = next ? rows.value.concat(got.filas) : got.filas
  more.value = got.hay_mas
  if (!search.value && !only.value) things.value = got.cosas
}
async function loadTasks() {
  tasks.value = (await proveedoresApi('encargos')).filas
}
function setOnly(value) {
  only.value = value
  if (value !== 'encargos') loadThreads()
}
async function turnOn() {
  busy.value = true
  try {
    state.value = await proveedoresApi('encender')
    await load()
  } catch (e) {
    toast.error(problemOf(e).detail)
  } finally {
    busy.value = false
  }
}
async function decide(doubt, es_proveedor) {
  try {
    state.value = await proveedoresApi('decidir_numero', {
      canal: doubt.name,
      es_proveedor,
    })
    await loadThreads()
  } catch (e) {
    toast.error(problemOf(e).detail)
  }
}

let timer = 0
watch(search, () => {
  window.clearTimeout(timer)
  timer = window.setTimeout(() => loadThreads(), 250)
})
onMounted(load)
onBeforeUnmount(() => window.clearTimeout(timer))
useProveedoresLive(
  () => on.value,
  () => {
    loadThreads()
    loadTasks()
  },
)
</script>
