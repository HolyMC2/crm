<template>
  <BottomSheet
    v-model:open="open"
    :title="__('Rule history')"
    :subtitle="rule?.label || ''"
  >
    <div class="space-y-3 pb-4">
      <EmptyState
        v-if="loading && !items.length"
        state="loading"
        :title="__('Loading history…')"
      />
      <EmptyState
        v-else-if="error && !items.length"
        state="error"
        :title="__('Could not load history')"
        :message="error"
        :action="__('Retry')"
        @action="load"
      />
      <EmptyState
        v-else-if="!items.length"
        icon="lucide-history"
        :title="__('No executions yet')"
        :message="__('Each time this rule fires, its receipt appears here.')"
      />

      <ul v-else class="space-y-2" data-rule-history-list>
        <li
          v-for="item in items"
          :key="item.name"
          class="space-y-1.5 rounded-6 bg-[var(--muelle-surface-container-low)] p-3"
          data-history-item
        >
          <div class="flex flex-wrap items-center justify-between gap-2">
            <StatusChip
              :label="statusMeta(item.status).label"
              :tone="statusMeta(item.status).tone"
            />
            <span class="text-xs tabular-nums text-ink-gray-6">
              {{ formatHistoryDateTime(item.fired_at) }}
            </span>
          </div>
          <p v-if="item.receipt" class="break-words text-sm text-ink-gray-9">
            {{ item.receipt }}
          </p>
          <p v-if="item.error" class="break-words text-sm text-ink-red-7">
            {{ item.error }}
          </p>
          <p v-if="item.reference_name" class="text-xs text-ink-gray-6">
            {{ item.reference_name }}
          </p>
        </li>
      </ul>
    </div>
  </BottomSheet>
</template>

<script setup>
import { ref, watch } from 'vue'
import { BottomSheet, EmptyState, StatusChip } from '@/components/ui'
import {
  errorText,
  formatHistoryDateTime,
  historyStatusMeta,
  ruleHistory,
} from './reglasApi'

const open = defineModel('open', { type: Boolean, default: false })
const props = defineProps({
  rule: { type: Object, default: null },
})

const loading = ref(false)
const error = ref('')
const items = ref([])

function statusMeta(status) {
  return historyStatusMeta(status, __)
}

async function load() {
  if (!props.rule?.name) return
  loading.value = true
  error.value = ''
  try {
    const res = await ruleHistory(props.rule.name, 30)
    items.value = res?.items || []
  } catch (failure) {
    error.value = errorText(failure, __('Could not load history.'))
  } finally {
    loading.value = false
  }
}

watch(
  () => [open.value, props.rule?.name],
  ([isOpen]) => {
    if (isOpen) load()
  },
  { immediate: true },
)
</script>
