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
        <div
          class="flex gap-1 overflow-x-auto px-4 pb-2"
          role="tablist"
          :aria-label="__('Kind of aviso')"
        >
          <button
            v-for="chip in chips"
            :key="chip.value"
            role="tab"
            :aria-selected="category === chip.value"
            class="min-h-9 shrink-0 rounded-full px-3 text-sm"
            :class="
              category === chip.value
                ? 'bg-surface-gray-10 text-ink-base'
                : 'bg-surface-gray-2 text-ink-gray-7 hover:bg-surface-gray-3'
            "
            @click="category = chip.value"
          >
            {{ chip.label }}
          </button>
        </div>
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
          <div v-if="loading && !data" role="status" class="p-4 text-sm">
            {{ __('Loading avisos…') }}
          </div>
          <div v-else-if="loadError" role="alert" class="space-y-3 p-4">
            <p class="text-sm text-ink-gray-7">{{ loadError }}</p>
            <Button :label="__('Retry')" @click="load" />
          </div>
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
            <div v-else class="space-y-2 p-6 text-center">
              <LucideCircleCheckBig class="mx-auto size-8 text-ink-gray-4" />
              <p class="text-base-medium">
                {{ __("You're all caught up") }}
              </p>
              <p class="text-sm text-ink-gray-6">
                {{ __('New avisos for you will show up here.') }}
              </p>
            </div>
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
import {
  avisoWrites,
  avisosVersion,
  categoryMeta,
  countedBack,
  countedWithout,
  errorText,
  loadStream,
  paintBadge,
  readingStream,
  useAvisosActions,
  withGroup,
} from '@/composables/useAvisos'
import { useShellLayer } from '@/composables/shellKeyboard'
import LucideCircleCheckBig from '~icons/lucide/circle-check-big'
import LucideMaximize2 from '~icons/lucide/maximize-2'
import LucideX from '~icons/lucide/x'
import LucideSlidersVertical from '~icons/lucide/sliders-vertical'

// The list renders only while the panel is open (bundle budget, SPEC §4).
const AvisosList = defineAsyncComponent(
  () => import('@/components/avisos/AvisosList.vue'),
)

const open = defineModel('open', { type: Boolean, default: false })
const router = useRouter()
const route = useRoute()
const panel = ref(null)
const category = ref('all')
const data = ref(null)
const loading = ref(false)
const loadError = ref('')
// The write generation and the chip the rows on screen were read at (see Avisos.vue).
const shownFrom = ref(-1)
const shownCategory = ref('')
const shown = computed(() =>
  (data.value?.groups || []).filter(
    (g) => !avisoWrites.isHidden(g.key, shownFrom.value),
  ),
)
const listed = computed(() =>
  countedWithout(
    data.value,
    (data.value?.groups || []).filter((g) =>
      avisoWrites.isHidden(g.key, shownFrom.value),
    ),
  ),
)

const actions = useAvisosActions(router, {
  returnTo: () => '/crm' + route.fullPath,
  onNavigate: () => close(),
  listKey: () => category.value,
  restore(group) {
    if (!data.value) return
    const back = withGroup(data.value.groups, group)
    if (back !== data.value.groups)
      data.value = { ...countedBack(data.value, group), groups: back }
  },
})

const chips = computed(() => {
  const counts = listed.value?.counts || {}
  const label = (text, count) => (count ? `${text} · ${count}` : text)
  return [
    { value: 'all', label: __('All') },
    ...['direct', 'messages', 'alerts'].map((cat) => ({
      value: cat,
      label: label(categoryMeta(cat).label, counts[cat]),
    })),
  ]
})

let sequence = 0
async function load() {
  const mine = ++sequence
  const from = avisoWrites.readFrom()
  const chip = category.value
  loading.value = true
  loadError.value = ''
  try {
    const result = await loadStream({
      view: 'inbox',
      category: chip,
      q: '',
    })
    if (mine !== sequence) return
    // read before a tap's write ended, over the same chip: the read after the run paints
    if (
      data.value &&
      chip === shownCategory.value &&
      !avisoWrites.isFresh(from)
    )
      return
    data.value = result
    shownFrom.value = from
    shownCategory.value = chip
    paintBadge(result, 'inbox', from)
  } catch (error) {
    if (mine === sequence) loadError.value = errorText(error)
  } finally {
    if (mine === sequence) loading.value = false
  }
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

// While open, the panel's reads carry the badge.
let stopReading = null
watch(open, async (value) => {
  stopReading?.()
  stopReading = value ? readingStream() : null
  if (!value) {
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
})
onBeforeUnmount(() => stopReading?.())
watch(category, () => open.value && load())
watch(avisosVersion, () => open.value && load())
watch(
  () => route.fullPath,
  () => close(),
)
</script>
