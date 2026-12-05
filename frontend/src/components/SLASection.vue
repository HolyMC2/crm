<template>
  <div class="flex flex-col gap-1.5 border-b sm:px-6 py-3 px-4">
    <div
      v-for="s in slaSection"
      :key="s.label"
      class="flex items-center gap-2 text-base leading-5"
    >
      <div class="sm:w-[106px] w-36 text-sm text-ink-gray-5">
        {{ s.label }}
      </div>
      <div class="grid min-h-[28px] items-center">
        <Tooltip v-if="s.tooltipText" :text="s.tooltipText">
          <div class="ml-2 cursor-pointer">
            <Badge
              v-if="s.type == 'Badge'"
              class="-ml-1"
              :label="s.value"
              variant="subtle"
              :theme="s.color"
            />
            <div v-else>{{ s.value }}</div>
          </div>
        </Tooltip>
        <Dropdown v-if="s.type == 'Select'" :options="s.options">
          <template #default="{ open }">
            <Button
              class="form-control bg-surface-base hover:bg-surface-base"
              :label="s.value"
              :iconRight="open ? LucideChevronUp : LucideChevronDown"
            />
          </template>
        </Dropdown>
      </div>
    </div>
  </div>
</template>
<script setup>
import { Dropdown, Tooltip } from 'frappe-ui'
import { statusesStore } from '@/stores/statuses'
import { useTelemetry } from '@framework/ui'
import {
  communicationStatusLabel,
  slaBadge,
  slaResponseLabel,
} from '@/utils/sla'
import { computed } from 'vue'
import LucideChevronUp from '~icons/lucide/chevron-up'
import LucideChevronDown from '~icons/lucide/chevron-down'

const data = defineModel({ type: Object, default: () => ({}) })
const emit = defineEmits(['updateField'])

const { communicationStatuses } = statusesStore()
const { capture } = useTelemetry()

let slaSection = computed(() => {
  const badge = slaBadge(data.value, { withTime: true })
  return [
    {
      label: slaResponseLabel(data.value),
      type: 'Badge',
      value: badge?.label || '',
      tooltipText: badge?.tooltip || '',
      color: badge?.color || 'orange',
    },
    {
      label: __('Status'),
      value: communicationStatusLabel(data.value.communication_status),
      type: 'Select',
      options: communicationStatuses.data?.map((status) => ({
        label: communicationStatusLabel(status.name),
        value: status.name,
        onClick: () => {
          capture('sla_status_change')
          emit('updateField', 'communication_status', status.name)
        },
      })),
    },
  ]
})
</script>

<style scoped>
:deep(.form-control button) {
  border-color: transparent;
  background: transparent;
}
</style>
