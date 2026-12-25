<template>
  <!-- Proyectos: the projects in one scope, a queue of named groups of
       pendientes with their progress and their end day. -->
  <ModuleLayout title="Proyectos" :aside="false">
    <section
      v-if="guard"
      role="alert"
      class="mx-auto w-full max-w-xl space-y-4 p-6"
    >
      <h1 class="text-xl font-semibold">
        {{ __('Proyectos is not available') }}
      </h1>
      <p class="text-base text-ink-gray-7">{{ guard }}</p>
      <div class="flex flex-wrap gap-2">
        <Button :label="__('Retry permissions')" @click="retryBoot" />
        <Button :label="__('Back', null, 'Proyectos')" @click="router.back()" />
      </div>
    </section>
    <div
      v-else
      class="relative flex min-h-0 flex-1 flex-col overflow-y-auto"
      data-proyectos
    >
      <div class="mx-auto flex w-full max-w-3xl flex-1 flex-col">
        <AppBar
          v-model:search="search"
          v-model:search-open="searchOpen"
          :context="__('Proyectos')"
          :title="scopeLabel(scope)"
          :count="countOf(scope)"
          :scopes="scopeEntries"
          :scope="scope"
          :scope-title="__('Choose a list')"
          :loading="loading && rows.length > 0"
          :searchable="phone"
          :bell="phone"
          :search-label="__('Search projects')"
          @update:scope="selectScope"
        >
          <template #actions>
            <RouterLink
              v-if="phone"
              to="/proyectos/rentabilidad"
              class="press flex size-11 items-center justify-center rounded-full text-ink-gray-7"
              aria-label="Rentabilidad y horas"
              title="Rentabilidad y horas"
              data-proyectos-rentabilidad
            >
              <span class="lucide-chart-bar size-5" aria-hidden="true" />
            </RouterLink>
            <div v-else class="flex items-center gap-2 pr-3">
              <RouterLink
                to="/proyectos/rentabilidad"
                class="press inline-flex min-h-11 items-center gap-1.5 rounded-5 px-3 text-sm font-medium text-ink-gray-8 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink-blue-link sm:min-h-8"
                data-proyectos-rentabilidad
              >
                <span class="lucide-chart-bar size-4" aria-hidden="true" />
                Rentabilidad y horas
              </RouterLink>
              <Button
                v-if="canCreate"
                variant="solid"
                :label="__('New project')"
                class="min-h-11 sm:min-h-8"
                @click="createOpen = true"
              />
            </div>
          </template>
        </AppBar>
        <div
          v-if="!phone"
          class="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 pb-2"
          data-proyectos-herramientas
        >
          <FilterChips
            class="min-w-0 [&>div]:px-0"
            :label="__('Projects')"
            :model-value="scope === 'all' ? '' : scope"
            :chips="scopeChips"
            @update:model-value="(value) => selectScope(value || 'all')"
          />
          <label
            class="ui-focus ml-auto flex h-10 min-w-40 max-w-xs flex-1 items-center gap-2 rounded-full bg-surface-gray-4 px-4 text-[var(--muelle-on-surface-variant)]"
          >
            <span
              :class="[
                loading && search
                  ? 'lucide-loader-circle animate-spin'
                  : 'lucide-search',
                'size-4 flex-none',
              ]"
              aria-hidden="true"
            />
            <input
              v-model="search"
              data-list-search
              type="search"
              enterkeyhint="search"
              class="min-w-0 flex-1 border-0 bg-transparent p-0 text-[0.9375rem] text-ink-gray-9 placeholder:text-[var(--muelle-on-surface-variant)] focus:outline-none focus:ring-0 [&::-webkit-search-cancel-button]:hidden"
              :placeholder="__('Search projects')"
              :aria-label="__('Search projects')"
              :aria-keyshortcuts="'/'"
            />
            <button
              v-if="search"
              type="button"
              class="press -ml-1 -mr-3 flex size-10 flex-none items-center justify-center rounded-full"
              :aria-label="__('Clear search')"
              :title="__('Clear search')"
              @click.prevent="search = ''"
            >
              <span class="lucide-x size-4" aria-hidden="true" />
            </button>
          </label>
        </div>
        <div
          v-if="problem"
          role="alert"
          class="mx-4 mb-3 rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7"
        >
          <strong>{{ problem.title }}.</strong> {{ problem.detail }}
          <Button class="ml-2" :label="__('Retry')" @click="load()" />
        </div>
        <EmptyState
          v-else-if="!loading && !rows.length"
          :title="emptyTitle"
          :action="canCreate && !search.trim() ? __('New project') : ''"
          @action="createOpen = true"
        />
        <ul
          v-else
          class="w-full divide-y divide-outline-gray-1 pb-28 sm:pb-10"
          :aria-busy="loading"
          data-proyectos-list
        >
          <li
            v-for="row in rows"
            :key="row.name"
            :data-fresh="live.fresh.value.has(row.name) ? '' : undefined"
          >
            <ListRow
              :title="row.project_name"
              :meta="metaOf(row)"
              icon="lucide-folder-kanban"
              :to="proyectoRoute(row.name, listQuery)"
              :data-proyecto-row="row.name"
            >
              <!-- Red on the overdue figure only (MOBILE_REFERENCES 11). -->
              <template #subtitle>
                <template v-for="(part, index) in dueParts(row)" :key="index"
                  ><template v-if="index"> · </template
                  ><span
                    :class="part.late ? 'text-ink-red-7' : undefined"
                    :data-proyecto-late="part.late ? '' : undefined"
                    >{{ part.text }}</span
                  ></template
                >
              </template>
            </ListRow>
          </li>
        </ul>
      </div>
      <Fab
        v-if="phone && canCreate"
        :label="__('New project')"
        @click="createOpen = true"
      />
    </div>
    <ProyectoSheet
      v-model="createOpen"
      :today="today"
      :initial-name="handoff?.reference_label || ''"
      @saved="afterCreate"
    />
  </ModuleLayout>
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
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { Button } from 'frappe-ui'
import ModuleLayout from '@/components/shell/ModuleLayout.vue'
import { AppBar, EmptyState, Fab, FilterChips, ListRow } from '@/components/ui'
import { isMobile as phone } from '@/composables/breakpoint'
import { useLiveList } from '@/composables/liveList'
import { loadShell, shellBoot } from '@/composables/muelleShell'
import {
  SCOPES,
  dueParts,
  metaOf,
  normalizeScope,
  proyectoError,
  proyectoRoute,
  proyectosApi,
  scopeLabel,
} from '@/composables/useProyectos'
import { handoffFrom, handoffQuery } from '@/utils/proyectoHandoff'

// The sheet mounts on its first open.
const ProyectoSheet = defineAsyncComponent(
  () => import('@/components/proyectos/ProyectoSheet.vue'),
)

const route = useRoute(),
  router = useRouter()
const boot = computed(() => shellBoot.value?.modules?.proyectos || null)
const guard = computed(() =>
  boot.value && !boot.value.enabled
    ? boot.value.reason || __('Ask your manager for access to projects.')
    : '',
)
const canCreate = computed(() => Boolean(boot.value?.capabilities?.create))
// «Crear proyecto para esta orden» (Taller) arrives with ?nuevo=1 and the record.
const handoff = computed(() => handoffFrom(route.query))
// The URL is the state: the scope and the search.
const scope = computed(() => normalizeScope(route.query.list))
const listQuery = computed(() =>
  scope.value === 'open' ? {} : { list: scope.value },
)
const search = ref(String(route.query.q || '')),
  searchOpen = ref(Boolean(route.query.q))
const rows = ref([]),
  counts = ref({}),
  today = ref(''),
  loading = ref(false),
  problem = ref(null),
  createOpen = ref(false)

function countOf(key) {
  const count = counts.value[key]
  if (!count || !count.value) return undefined
  return count.capped ? `${count.value}+` : String(count.value)
}
const scopeEntries = computed(() =>
  SCOPES.map((value) => ({
    value,
    label: scopeLabel(value),
    icon: 'lucide-folder-kanban',
    count: countOf(value),
  })),
)
const scopeChips = computed(() =>
  SCOPES.map((value) => ({
    value: value === 'all' ? '' : value,
    label: scopeLabel(value),
    count: countOf(value),
  })),
)
const emptyTitle = computed(() =>
  search.value.trim()
    ? __('No project matches')
    : {
        open: __('No projects under way'),
        hold: __('No projects on hold'),
        done: __('No finished projects'),
        all: __('No projects yet'),
      }[scope.value],
)

let generation = 0,
  timer
// `quiet` (a live refresh): the rows stay on screen, and a failed read keeps them.
async function load({ quiet = false } = {}) {
  const current = ++generation
  loading.value = !quiet
  if (!quiet) problem.value = null
  try {
    const answer = await proyectosApi('lista', {
      scope: scope.value,
      search: search.value.trim(),
    })
    if (current !== generation) return
    rows.value = answer?.rows || []
    counts.value = answer?.counts || {}
    today.value = answer?.today || ''
    problem.value = null
  } catch (error) {
    if (current !== generation || quiet) return
    rows.value = []
    problem.value = proyectoError(error)
  } finally {
    if (current === generation) loading.value = false
  }
}
function selectScope(value) {
  const next = normalizeScope(value)
  router.push({
    name: 'Proyectos',
    query: {
      ...(next === 'open' ? {} : { list: next }),
      ...(search.value.trim() ? { q: search.value.trim() } : {}),
    },
  })
}
async function retryBoot() {
  await loadShell({ refresh: true })
  if (boot.value?.enabled) load()
}
function afterCreate(project) {
  // Made from a record: its plan opens the first pendiente on that record.
  const next = handoff.value
    ? { ...handoffQuery(route.query), nuevo_pendiente: '1' }
    : {}
  router.push(proyectoRoute(project.name, { ...listQuery.value, ...next }))
}
watch(scope, () => load())
watch(search, (value) => {
  clearTimeout(timer)
  timer = setTimeout(() => {
    const q = value.trim()
    if (q !== String(route.query.q || ''))
      router.replace({
        name: 'Proyectos',
        query: { ...listQuery.value, ...(q ? { q } : {}) },
      })
    load()
  }, 250)
})
onMounted(() => {
  if (!guard.value) load()
})
onBeforeUnmount(() => clearTimeout(timer))
watch(
  canCreate,
  (may) => {
    if (may && route.query.nuevo === '1') createOpen.value = true
  },
  { immediate: true },
)
// A teammate's project, or a pendiente that moves its progress, shows
// without a reload; a new project is marked for a moment.
const live = useLiveList(
  () => (guard.value ? '' : ['Project', 'ToDo']),
  async () => {
    const before = rows.value.map((row) => row.name)
    await load({ quiet: true })
    live.mark(
      before,
      rows.value.map((row) => row.name),
    )
  },
)
</script>
