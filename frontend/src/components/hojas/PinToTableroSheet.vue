<template>
  <BottomSheet
    :open="open"
    :title="__('Pin to Board', null, CTX)"
    :subtitle="spec?.title || ''"
    @update:open="(value) => emit('update:open', value)"
  >
    <div class="space-y-4 py-1" data-testid="pin-to-tablero-sheet">
      <section class="space-y-2">
        <p class="text-sm font-medium text-ink-gray-7">
          {{ __('What to show', null, CTX) }}
        </p>
        <div
          class="grid grid-cols-1 gap-2 sm:grid-cols-2"
          role="radiogroup"
          :aria-label="__('What to show', null, CTX)"
        >
          <button
            v-for="opt in metrics"
            :key="opt.value"
            type="button"
            role="radio"
            :aria-checked="String(metric === opt.value)"
            :data-testid="`pin-metric-${opt.value}`"
            class="press flex min-h-11 items-center gap-3 rounded-6 px-3.5 py-2.5 text-left transition-colors"
            :class="
              metric === opt.value
                ? 'bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)]'
                : 'bg-[var(--muelle-surface-container-low)] text-ink-gray-9'
            "
            @click="metric = opt.value"
          >
            <span :class="[opt.icon, 'size-4 flex-none']" aria-hidden="true" />
            <span class="min-w-0 flex-1">
              <span class="block text-base font-medium leading-snug">{{
                opt.label
              }}</span>
              <span class="block text-sm opacity-80">{{ opt.hint }}</span>
            </span>
          </button>
        </div>
      </section>

      <section class="space-y-2">
        <p class="text-sm font-medium text-ink-gray-7">
          {{ __('Target board', null, CTX) }}
        </p>
        <div
          v-if="loadingBoards"
          class="space-y-2"
          role="status"
          :aria-label="__('Loading boards', null, CTX)"
        >
          <div class="skel h-11 rounded-6" />
          <div class="skel h-11 rounded-6" />
        </div>
        <div
          v-else
          class="space-y-1.5"
          role="radiogroup"
          :aria-label="__('Target board', null, CTX)"
        >
          <button
            v-for="board in boardChoices"
            :key="board.name"
            type="button"
            role="radio"
            :aria-checked="String(selectedBoard === board.name)"
            :data-testid="`pin-board-${board.name}`"
            class="press flex min-h-11 w-full items-center gap-3 rounded-6 px-3.5 py-2.5 text-left transition-colors"
            :class="
              selectedBoard === board.name
                ? 'bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)]'
                : 'bg-[var(--muelle-surface-container-low)] text-ink-gray-9'
            "
            @click="selectedBoard = board.name"
          >
            <span
              class="lucide-layout-dashboard size-4 flex-none"
              aria-hidden="true"
            />
            <span class="min-w-0 flex-1 truncate text-base font-medium">{{
              board.title
            }}</span>
          </button>
        </div>
      </section>
    </div>

    <template #footer>
      <Button
        variant="solid"
        class="min-h-11 w-full"
        :label="__('Pin to Board', null, CTX)"
        :loading="pinning"
        :disabled="pinning || !spec?.source"
        data-testid="pin-confirm"
        @click="confirmPin"
      />
    </template>
  </BottomSheet>
</template>
<script setup>
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { Button, toast } from 'frappe-ui'
import { BottomSheet } from '@/components/ui'
import { hojasApi, problemOf } from '@/hojas/hoja'
import { HOME as TABLEROS_HOME, tablerosApi } from '@/tableros/board'
import {
  cleanListFilters,
  metricOptionsFor,
  takePrefetchedPinBoards,
} from '@/composables/useListToHoja'

const CTX = 'ListasAHojas'

const props = defineProps({
  open: { type: Boolean, default: false },
  spec: { type: Object, default: null },
})
const emit = defineEmits(['update:open', 'pinned'])

const router = useRouter()
const boards = ref([])
const loadingBoards = ref(false)
const pinning = ref(false)
const metric = ref('count')
const selectedBoard = ref('default')

const metrics = computed(() =>
  metricOptionsFor({
    source: props.spec?.source,
    costHidden: Boolean(props.spec?.costHidden),
    moneyHidden: Boolean(props.spec?.moneyHidden),
  }),
)

const boardChoices = computed(() => {
  const mine = boards.value.filter((b) => b.mine !== false)
  if (!mine.length) {
    return [
      {
        name: 'default',
        title: __('My board (new)', null, CTX),
      },
    ]
  }
  return mine
})

async function loadBoards() {
  loadingBoards.value = true
  try {
    const rows = await (takePrefetchedPinBoards() || tablerosApi('listar'))
    boards.value = Array.isArray(rows) ? rows : []
    const mine = boards.value.filter((b) => b.mine !== false)
    selectedBoard.value = mine.length ? mine[0].name : 'default'
  } catch {
    boards.value = []
    selectedBoard.value = 'default'
  } finally {
    loadingBoards.value = false
  }
}

watch(
  () => props.open,
  (isOpen) => {
    if (!isOpen) return
    const opts = metrics.value
    if (!opts.some((o) => o.value === metric.value)) {
      metric.value = opts[0]?.value || 'count'
    }
    loadBoards()
  },
  { immediate: true },
)

async function confirmPin() {
  if (pinning.value || !props.spec?.source) return
  pinning.value = true
  try {
    const res = await hojasApi('tablero_widget_from_list', {
      tablero: selectedBoard.value === 'default' ? '' : selectedBoard.value,
      source: props.spec.source,
      filters: JSON.stringify(cleanListFilters(props.spec.filters)),
      metric: metric.value,
      title: props.spec.title || undefined,
    })
    emit('update:open', false)
    emit('pinned', res)
    toast.success(__('Pinned to board', null, CTX))
    if (res?.tablero?.name) {
      await router.push(`${TABLEROS_HOME}/${res.tablero.name}`)
    }
  } catch (error) {
    toast.error(problemOf(error).detail)
  } finally {
    pinning.value = false
  }
}
</script>
