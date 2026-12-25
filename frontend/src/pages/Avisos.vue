<template>
  <ModuleLayout :title="__('Avisos')" :aside="false">
    <!-- One column on every width: the title is the door to the lists (a sheet),
         the kinds are chips beside the search on a desk, and the list keeps
         max-w-3xl instead of a second column next to the rail. -->
    <div class="mx-auto flex w-full max-w-3xl flex-col pb-6">
      <AppBar
        v-model:search="search"
        v-model:search-open="searchOpen"
        :context="__('Avisos')"
        :title="heading"
        :scopes="scopeEntries"
        :scope="phone ? activeEntry(state) : state.view"
        :scope-title="__('Choose a list')"
        :searchable="phone && !denied"
        :bell="phone"
        :search-label="__('Search avisos')"
        @update:scope="select"
      >
        <template v-if="!denied" #actions>
          <!-- Phone: «Mark all as read» and «Preferences» share one ⋮ menu. -->
          <Dropdown v-if="phone" :options="pageMenu">
            <Button
              variant="ghost"
              :icon="LucideEllipsisVertical"
              class="min-h-12 min-w-12"
              :aria-label="__('More actions')"
            />
          </Dropdown>
          <div v-else class="flex items-center gap-2 pr-3">
            <Button
              label="Al día"
              :title="__('One by one, as cards')"
              data-al-dia-puerta
              @click="router.push('/decidir?ver=aviso')"
            >
              <template #prefix>
                <span class="lucide-layers size-4" aria-hidden="true" />
              </template>
            </Button>
            <Button
              v-if="canReadAll"
              :icon-left="LucideCircleCheckBig"
              :label="__('Mark all as read')"
              :disabled="actions.busy.value"
              @click="actions.readAll(state.category, 'inbox')"
            />
            <Button
              :icon-left="LucideSlidersVertical"
              :label="__('Preferences')"
              @click="prefsOpen = true"
            />
          </div>
        </template>
      </AppBar>
      <EmptyState
        v-if="denied"
        state="denied"
        :title="__('Avisos is not available')"
        :message="denied"
        :action="__('Retry')"
        @action="load()"
      >
        <Button variant="ghost" :label="__('Back')" @click="router.back()" />
      </EmptyState>
      <template v-else>
        <div
          v-if="!phone"
          class="flex flex-wrap items-center gap-x-3 px-4 pb-2"
          data-avisos-herramientas
        >
          <FilterChips
            v-if="state.view === 'inbox'"
            class="min-w-0 [&>div]:px-0"
            :model-value="state.category === 'all' ? '' : state.category"
            :chips="chips"
            :label="__('Kind of aviso')"
            @update:model-value="pickKind"
          />
          <label
            class="ui-focus flex h-10 min-w-40 max-w-xs flex-1 items-center gap-2 rounded-full bg-surface-gray-4 px-4 text-[var(--muelle-on-surface-variant)]"
            :class="state.view === 'inbox' ? 'ml-auto' : ''"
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
              :placeholder="__('Search avisos')"
              :aria-label="__('Search avisos')"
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
        <AvisosStatus :actions="actions" class="mx-4 mb-3" />
        <p v-if="data?.capped" class="mx-4 mb-3 text-sm text-ink-gray-6">
          {{
            __(
              'Showing the most recent avisos. Mark these as read to see older ones.',
            )
          }}
        </p>
        <!-- Muted: the kinds turned off, one tonal group, each with its way back. -->
        <ListGroup
          v-if="state.view === 'muted' && data?.muted_kinds?.length"
          tag="ul"
          class="mx-4 mb-4"
          :aria-label="__('Muted kinds')"
          data-avisos-silenciados
        >
          <li
            v-for="kind in data.muted_kinds"
            :key="kind.kind"
            class="flex min-h-14 items-center gap-3 px-4"
          >
            <Icon
              :icon="categoryMeta(kind.category).icon"
              class="size-4 text-ink-gray-6"
              aria-hidden="true"
            />
            <span class="min-w-0 flex-1 truncate text-base">{{
              kind.label
            }}</span>
            <Button
              :label="__('Unmute')"
              class="min-h-11 sm:min-h-8"
              @click="actions.mute(kind, false)"
            />
          </li>
        </ListGroup>
        <EmptyState v-if="loading && !data" state="loading" />
        <EmptyState
          v-else-if="loadError"
          state="error"
          :message="loadError"
          :action="__('Retry')"
          @action="load()"
        />
        <template v-else-if="shown.length">
          <AvisosList
            :groups="shown"
            :label="heading"
            @open="actions.open"
            @warm="actions.warm"
            @read="actions.read"
            @mute="actions.mute"
          />
          <div v-if="data?.more" class="p-4 text-center">
            <Button
              :label="__('Load more')"
              :loading="loading"
              @click="load(groups.length)"
            />
          </div>
        </template>
        <EmptyState
          v-else
          :title="empty.title"
          :message="empty.text"
          :action="state.view === 'inbox' ? __('See history') : ''"
          @action="select('history')"
        />
      </template>
    </div>
    <AvisosPrefs v-model:open="prefsOpen" :prefs="data?.prefs" />
  </ModuleLayout>
</template>
<script setup>
import {
  computed,
  getCurrentInstance,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
} from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Dropdown } from 'frappe-ui'
import { useDebounceFn } from '@vueuse/core'
import ModuleLayout from '@/components/shell/ModuleLayout.vue'
import { AppBar, EmptyState, FilterChips, ListGroup } from '@/components/ui'
import AvisosList from '@/components/avisos/AvisosList.vue'
import AvisosPrefs from '@/components/avisos/AvisosPrefs.vue'
import AvisosStatus from '@/components/avisos/AvisosStatus.vue'
import { isMobile as phone } from '@/composables/breakpoint'
import { useListKeys } from '@/composables/pageKeys'
import {
  CATEGORIES,
  activeEntry,
  avisosQuery,
  avisosState,
  avisosVersion,
  categoryChips,
  categoryMeta,
  entryState,
  listEntries,
  readingStream,
  startAvisosLive,
  useAvisosList,
} from '@/composables/useAvisos'
import { createListCache } from '@/utils/listCache'
import Icon from '@/components/Icon.vue'
import LucideCircleCheckBig from '~icons/lucide/circle-check-big'
import LucideLayers from '~icons/lucide/layers'
import LucideSlidersVertical from '~icons/lucide/sliders-vertical'
import LucideEllipsisVertical from '~icons/lucide/ellipsis-vertical'

const route = useRoute()
const router = useRouter()
const socket = getCurrentInstance()?.appContext.config.globalProperties.$socket
const state = computed(() => avisosState(route.query))
const search = ref(state.value.q)
const searchOpen = ref(false)
const prefsOpen = ref(false)
// Keyboard standard: search, j/k avisos, Enter opens where it is settled.
useListKeys({ page: 'avisos', search: true, rows: true, open: true })

// The stream's last answer paints at once on a visit or a filter change; a
// search is not kept.
const listCache = createListCache('avisos', () =>
  state.value.q ? null : [state.value.view, state.value.category],
)
const {
  actions,
  data,
  denied,
  groups,
  listed,
  load,
  loadError,
  loading,
  paintCached,
  shown,
} = useAvisosList(() => state.value, {
  router,
  cache: listCache,
  returnTo: () => '/crm' + route.fullPath,
})

const entries = computed(() => listEntries(listed.value?.counts))
// The title's sheet: on a phone every list; on a desk the kinds are chips, so
// the sheet holds the views (to review, history, muted).
const scopeEntries = computed(() =>
  entries.value
    .filter((e) => phone.value || !CATEGORIES.includes(e.value))
    .map(({ value, label, count }) => ({ value, label, count })),
)
// A search counts only its own matches: the chip in use carries that count and
// the other kinds go bare, so no figure disagrees with the rows below.
const chips = computed(() => {
  if (!state.value.q) return categoryChips(listed.value?.counts)
  const inUse = state.value.category === 'all' ? '' : state.value.category
  return categoryChips().map((chip) =>
    chip.value === inUse
      ? { ...chip, count: listed.value?.total || undefined }
      : chip,
  )
})
const canReadAll = computed(
  () => state.value.view === 'inbox' && shown.value.length > 0,
)
const pageMenu = computed(() => {
  const items = [
    {
      label: 'Al día',
      icon: LucideLayers,
      onClick: () => router.push('/decidir?ver=aviso'),
    },
  ]
  if (canReadAll.value)
    items.push({
      label: __('Mark all as read'),
      icon: LucideCircleCheckBig,
      onClick: () => actions.readAll(state.value.category, 'inbox'),
    })
  items.push({
    label: __('Preferences'),
    icon: LucideSlidersVertical,
    onClick: () => (prefsOpen.value = true),
  })
  return items
})
const heading = computed(() => {
  const key = phone.value ? activeEntry(state.value) : state.value.view
  return entries.value.find((e) => e.value === key)?.label || __('Avisos')
})
const empty = computed(() =>
  state.value.view === 'inbox'
    ? { title: __("You're all caught up"), text: '' }
    : state.value.view === 'muted'
      ? {
          title: __('Nothing muted'),
          text: __('Use «Mute this kind» on a repeating alert to quiet it.'),
        }
      : {
          title: __('No history yet'),
          text: __('Avisos you mark as read stay here for 30 days.'),
        },
)

function select(value) {
  router.replace({ query: avisosQuery(entryState(value, search.value)) })
}

function pickKind(value) {
  router.replace({
    query: avisosQuery({
      view: 'inbox',
      category: value || 'all',
      q: search.value.trim(),
    }),
  })
}

const pushSearch = useDebounceFn((q) => {
  router.replace({ query: avisosQuery({ ...state.value, q }) })
}, 250)
watch(search, (q) => pushSearch(q.trim()))

watch(
  [() => state.value.view, () => state.value.category, () => state.value.q],
  () => {
    paintCached()
    load()
  },
)
watch(avisosVersion, () => load())

// This page's reads carry the badge: the read after a run of taps is the only one.
onBeforeUnmount(readingStream())

onMounted(async () => {
  startAvisosLive(socket)
  const query = { ...route.query }
  // Returning from a record (§8.3 done=) or the panel's «Preferences».
  if (query.done) actions.status.value = { text: __('Aviso handled.') }
  const prefs = Boolean(query.prefs)
  paintCached()
  load()
  if (query.done || query.prefs) {
    delete query.done
    delete query.prefs
    // A navigation closes open sheets: the preferences open once the URL is clean.
    await router.replace({ query })
  }
  if (prefs) prefsOpen.value = true
})
</script>
