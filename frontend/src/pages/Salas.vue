<template>
  <div class="flex h-full w-full min-w-0 flex-col overflow-y-auto">
    <AppBar
      v-if="phone"
      back
      back-label="Más"
      title="Salas"
      :loading="loading"
      searchable
      search-label="Buscar sala"
      :search="query"
      :search-open="searchOpen"
      @update:search="(value) => (query = value)"
      @update:search-open="(value) => (searchOpen = value)"
    >
      <template #actions>
        <RouterLink
          v-if="salas.canChange"
          to="/salas/ajustes"
          class="press flex size-12 flex-none items-center justify-center rounded-full text-ink-gray-7"
          aria-label="Ajustes de salas"
          title="Ajustes de salas"
          data-testid="salas-ajustes"
        >
          <span class="lucide-settings-2 size-6" aria-hidden="true" />
        </RouterLink>
      </template>
      <template #search-panel>
        <FilterChips
          v-model="view"
          inline
          :chips="chips"
          :deselectable="false"
          label="Mostrar"
        />
      </template>
      <template v-if="view" #active>
        <button
          type="button"
          :class="chipClass(true)"
          :aria-label="`Quitar filtro ${viewLabel}`"
          @click="view = ''"
        >
          {{ viewLabel }}
          <span class="lucide-x size-3 flex-none" aria-hidden="true" />
        </button>
      </template>
    </AppBar>
    <div class="mx-auto w-full max-w-3xl space-y-3 px-4 pb-24 pt-3 sm:pt-6">
      <header v-if="!phone" class="flex flex-wrap items-center gap-3">
        <h1 class="title-face flex-1 text-2xl font-semibold text-ink-gray-9">
          Salas
        </h1>
        <label class="relative w-72">
          <span class="sr-only">Buscar sala</span>
          <span
            class="lucide-search pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-gray-5"
            aria-hidden="true"
          />
          <input
            v-model="query"
            type="search"
            placeholder="Buscar sala"
            class="min-h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-base pl-9 pr-3 text-base text-ink-gray-9 placeholder:text-ink-gray-5"
          />
        </label>
        <RouterLink
          v-if="salas.canChange"
          to="/salas/ajustes"
          class="press flex size-11 flex-none items-center justify-center rounded-full text-ink-gray-7 hover:bg-surface-gray-2"
          aria-label="Ajustes de salas"
          title="Ajustes de salas"
        >
          <span class="lucide-settings-2 size-5" aria-hidden="true" />
        </RouterLink>
      </header>

      <FilterChips
        v-if="!phone && on"
        v-model="view"
        :chips="chips"
        :deselectable="false"
        label="Mostrar"
      />

      <EmptyState
        v-if="!on && salas.loaded"
        title="Las salas están apagadas"
        :message="
          salas.canChange
            ? 'Enciéndelas para que tu equipo hable de cada registro en su sala.'
            : 'El dueño las enciende en Ajustes del negocio.'
        "
        :action="salas.canChange ? 'Encender salas' : ''"
        @action="router.push('/salas/ajustes')"
      />
      <EmptyState
        v-else-if="loading && !rows.length"
        state="loading"
        title="Cargando salas…"
      />
      <EmptyState
        v-else-if="problem"
        state="error"
        title="No se pudieron cargar las salas"
        :message="problem"
        action="Reintentar"
        @action="load"
      />
      <EmptyState
        v-else-if="loaded && !rows.length"
        :title="emptyTitle"
        :message="emptyMessage"
      />
      <EmptyState
        v-else-if="loaded && !shown.length"
        title="Ninguna sala coincide"
        message="Prueba con otra palabra."
      />

      <ul
        v-if="shown.length"
        class="-mx-4 divide-y divide-outline-gray-1 sm:mx-0"
        data-testid="salas-list"
      >
        <li v-for="row in shown" :key="row.name">
          <ListRow
            :to="`/salas/${encodeURIComponent(row.name)}`"
            icon="lucide-messages-square"
            :title="row.title"
            :subtitle="row.preview || row.kind"
            :meta="when(row.at)"
            :strong="!!row.unread"
            :data-testid="`sala-${row.name}`"
          >
            <template v-if="row.unread" #trailing>
              <span
                class="num min-w-5 rounded-full bg-[var(--muelle-accent)] px-1.5 text-center text-xs font-semibold leading-5 text-[var(--muelle-accent-ink)]"
                :aria-label="`${row.unread} sin leer`"
                >{{ countLabel(row.unread) }}</span
              >
            </template>
          </ListRow>
        </li>
      </ul>
    </div>
  </div>
</template>
<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  AppBar,
  EmptyState,
  FilterChips,
  ListRow,
  chipClass,
} from '@/components/ui'
import { isMobile as phone } from '@/composables/breakpoint'
import { salasApi } from '@/salas/api'
import {
  countLabel,
  onSalaEvent,
  refreshSalas,
  salas,
  salasOn,
} from '@/salas/live'
import { whenLabel } from '@/salas/when'
import { errorText } from '@/utils/errorText'
import { matchTokens } from '@/vendor/muelle-shell/contracts/search'

const router = useRouter()
const rows = ref([])
const loading = ref(false)
const loaded = ref(false)
const problem = ref('')
const query = ref('')
const searchOpen = ref(false)
// '' = open rooms («Todas»), 'unread', 'archived'
const view = ref('')

const on = computed(() => salasOn())
const unreadCount = computed(() => salas.rooms || 0)
const chips = computed(() => [
  { value: '', label: 'Todas' },
  {
    value: 'unread',
    label: 'Sin leer',
    count: unreadCount.value || undefined,
  },
  { value: 'archived', label: 'Archivadas' },
])
const viewLabel = computed(
  () => chips.value.find((c) => c.value === view.value)?.label || '',
)
const shown = computed(() =>
  rows.value.filter((row) =>
    matchTokens(query.value, row.title, row.preview, row.kind),
  ),
)
const emptyTitle = computed(
  () =>
    ({
      unread: 'Estás al día',
      archived: 'Sin salas archivadas',
    })[view.value] || 'Todavía no estás en ninguna sala',
)
const emptyMessage = computed(() =>
  view.value
    ? ''
    : 'Abre la sala de un registro desde su botón de sala, junto a llamar y WhatsApp.',
)

function when(at) {
  return whenLabel(at)
}

let seq = 0
async function load() {
  if (!on.value) return
  const mine = ++seq
  loading.value = true
  problem.value = ''
  try {
    const data = await salasApi('mine', { view: view.value || 'open' })
    if (mine !== seq) return
    rows.value = data || []
    loaded.value = true
  } catch (error) {
    if (mine !== seq) return
    problem.value = errorText(error, 'Revisa tu conexión e inténtalo de nuevo.')
  } finally {
    if (mine === seq) loading.value = false
  }
}

watch(view, load)
watch(on, (value) => value && load())
const stop = onSalaEvent(() => load())
onBeforeUnmount(stop)
onMounted(() => {
  refreshSalas()
  load()
})
</script>
