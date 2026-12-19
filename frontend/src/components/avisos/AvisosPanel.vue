<template>
  <Teleport to="body">
    <div v-if="open" class="fixed inset-0 z-40">
      <div
        class="absolute inset-0 bg-black/10 sm:bg-transparent"
        aria-hidden="true"
        @click="close"
      />
      <section
        ref="panel"
        role="dialog"
        aria-modal="true"
        data-shell-layer="avisos"
        :aria-label="__('Avisos')"
        tabindex="-1"
        class="absolute inset-0 flex flex-col bg-surface-base text-ink-gray-9 shadow-2xl outline-none sm:bottom-0 sm:left-auto sm:right-0 sm:top-9 sm:w-[400px] sm:border-l sm:border-outline-gray-2"
      >
        <header class="flex items-center gap-1 px-4 pb-2 pt-3">
          <h2 class="flex-1 text-lg font-semibold">{{ __('Avisos') }}</h2>
          <Button
            v-if="shown.length"
            variant="ghost"
            :icon="LucideCircleCheckBig"
            class="min-h-11 min-w-11 sm:min-h-8 sm:min-w-8"
            :tooltip="__('Mark all as read')"
            :aria-label="__('Mark all as read')"
            :disabled="actions.busy.value"
            @click="readAll"
          />
          <Button
            variant="ghost"
            :icon="LucideMaximize2"
            class="min-h-11 min-w-11 sm:min-h-8 sm:min-w-8"
            :tooltip="__('See all avisos')"
            :aria-label="__('See all avisos')"
            @click="seeAll"
          />
          <Button
            variant="ghost"
            :icon="LucideX"
            class="min-h-11 min-w-11 sm:min-h-8 sm:min-w-8"
            :aria-label="__('Close')"
            @click="close"
          />
        </header>
        <FilterChips
          class="pb-1"
          :model-value="category === 'all' ? '' : category"
          :chips="chips"
          :label="__('Kind of aviso')"
          @update:model-value="(value) => (category = value || 'all')"
        />
        <p
          v-if="actions.status.value"
          role="status"
          class="mx-4 mb-2 flex items-center gap-2 rounded-6 px-3 py-2 text-sm"
          :class="
            actions.status.value.error
              ? 'bg-surface-red-1 text-ink-red-7'
              : 'bg-surface-gray-2 text-ink-gray-8'
          "
        >
          <span class="flex-1">{{ actions.status.value.text }}</span>
          <Button
            v-if="actions.status.value.undo"
            variant="ghost"
            :label="__('Undo')"
            @click="actions.undo()"
          />
        </p>
        <div class="min-h-0 flex-1 overflow-y-auto">
          <EmptyState v-if="loading && !data" state="loading" />
          <EmptyState
            v-else-if="denied"
            state="denied"
            :title="__('Avisos is not available')"
            :message="denied"
          />
          <EmptyState
            v-else-if="loadError"
            state="error"
            :message="loadError"
            :action="__('Retry')"
            @action="load()"
          />
          <template v-else>
            <AvisosList
              v-if="shown.length"
              compact
              :groups="shown"
              :label="__('Avisos')"
              @open="openGroup"
              @warm="actions.warm"
              @read="actions.read"
              @mute="actions.mute"
            />
            <EmptyState
              v-else
              :title="caughtUp.title"
              :message="caughtUp.text"
            />
            <p
              v-if="data?.more"
              class="px-4 py-3 text-center text-sm text-ink-gray-6"
            >
              <Button
                variant="ghost"
                :label="__('See all {0} avisos', [listed.total])"
                @click="seeAll"
              />
            </p>
          </template>
          <slot />
        </div>
        <footer class="border-t border-outline-gray-1 px-4 py-2">
          <Button
            variant="ghost"
            :icon-left="LucideSlidersVertical"
            :label="__('Preferences')"
            @click="seeAll({ prefs: 1 })"
          />
        </footer>
      </section>
    </div>
  </Teleport>
</template>
<script setup>
import {
  computed,
  defineAsyncComponent,
  nextTick,
  onBeforeUnmount,
  ref,
  watch,
} from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { EmptyState } from '@/components/ui'
import {
  avisosVersion,
  categoryChips,
  readingStream,
  useAvisosList,
} from '@/composables/useAvisos'
import { useShellLayer } from '@/composables/shellKeyboard'
import LucideCircleCheckBig from '~icons/lucide/circle-check-big'
import LucideMaximize2 from '~icons/lucide/maximize-2'
import LucideX from '~icons/lucide/x'
import LucideSlidersVertical from '~icons/lucide/sliders-vertical'

// The list and the chips (with their filters sheet) render only while the
// panel is open (bundle budget, SPEC §4).
const AvisosList = defineAsyncComponent(
  () => import('@/components/avisos/AvisosList.vue'),
)
const FilterChips = defineAsyncComponent(
  () => import('@/components/ui/FilterChips.vue'),
)

const open = defineModel('open', { type: Boolean, default: false })
const router = useRouter()
const route = useRoute()
const panel = ref(null)
const category = ref('all')
// The same list engine as the Avisos page, over the inbox and one kind.
const { actions, data, denied, listed, load, loadError, loading, shown } =
  useAvisosList(() => ({ view: 'inbox', category: category.value, q: '' }), {
    router,
    returnTo: () => '/crm' + route.fullPath,
    onNavigate: () => close(),
  })
const chips = computed(() => categoryChips(listed.value?.counts))
const caughtUp = {
  title: __("You're all caught up"),
  text: __('New avisos for you will show up here.'),
}

// Esc closes from wherever the focus went and Tab stays in the panel; closed,
// the focus returns to the bell unless a next page or record already took it.
let returnFocus = null
let escaped = false
function close() {
  open.value = false
}
useShellLayer(panel, {
  open: () => open.value,
  onKeydown(event) {
    if (event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    escaped = true
    close()
  },
})

async function openGroup(group) {
  await actions.open(group)
}

function readAll() {
  actions.readAll(category.value, 'inbox')
}

function seeAll(query = {}) {
  close()
  router.push({
    path: '/avisos',
    query: {
      ...(category.value !== 'all' ? { category: category.value } : {}),
      ...query,
    },
  })
}

// While open, the panel's reads carry the badge. Immediate: on a Ventas site
// the bell's first tap swaps in a panel that mounts already open, and it reads
// at once instead of saying «all caught up» over a waiting list.
let stopReading = null
watch(
  open,
  async (value, was) => {
    stopReading?.()
    stopReading = value ? readingStream() : null
    if (!value) {
      // Mounted closed: there is no focus to give back.
      if (was === undefined) return
      const focused = document.activeElement
      if (
        returnFocus?.isConnected &&
        (escaped ||
          !focused ||
          focused === document.body ||
          panel.value?.contains(focused))
      )
        returnFocus.focus?.()
      returnFocus = null
      escaped = false
      return
    }
    returnFocus = document.activeElement
    actions.status.value = null
    load()
    await nextTick()
    panel.value?.focus()
  },
  { immediate: true },
)
onBeforeUnmount(() => stopReading?.())
watch(category, () => open.value && load())
watch(avisosVersion, () => open.value && load())
watch(
  () => route.fullPath,
  () => close(),
)
</script>
