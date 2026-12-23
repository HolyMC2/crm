<template>
  <!-- The kit's date with its name in sight. -->
  <div>
    <p class="mb-1 text-sm text-[var(--muelle-on-surface-variant)]">
      {{ label }}
    </p>
    <DateField v-model="day" :label="label" v-bind="$attrs" />
  </div>
</template>

<script setup>
import { DateField } from '@/components/ui'

defineOptions({ inheritAttrs: false })
defineProps({ label: { type: String, required: true } })
const day = defineModel({ type: String, default: '' })
</script>
