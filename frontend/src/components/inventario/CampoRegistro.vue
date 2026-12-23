<template>
  <!-- Picking a record in a sheet, drawn as the kit's Field: the label inside,
       what was picked under it. The search is Controls/Link's own. -->
  <Link
    class="[&_label]:hidden"
    :model-value="modelValue"
    :doctype="doctype"
    :filters="filters"
    :label="label"
    @update:model-value="(value) => emit('update:modelValue', value)"
  >
    <template #target="{ togglePopover, targetAttrs }">
      <button
        v-bind="targetAttrs"
        type="button"
        class="ui-field ui-focus state-layer flex h-14 w-full min-w-0 flex-col justify-center rounded-6 bg-[var(--muelle-surface-container-highest)] px-4 text-left sm:h-[52px]"
        :data-autofocus="autofocus ? '' : undefined"
        @click="togglePopover()"
      >
        <span
          class="block w-full truncate text-xs font-medium text-[var(--muelle-on-surface-variant)]"
          >{{ label }}</span
        >
        <span class="block w-full truncate text-base text-ink-gray-9">{{
          shown || modelValue || __('Choose', null, CTX)
        }}</span>
      </button>
    </template>
  </Link>
</template>

<script setup>
import Link from '@/components/Controls/Link.vue'
import { CTX } from './profundo'

defineProps({
  modelValue: { type: String, default: '' },
  doctype: { type: String, required: true },
  filters: { type: [Array, Object], default: () => ({}) },
  label: { type: String, required: true },
  /** The name to read instead of the picked record's key. */
  shown: { type: String, default: '' },
  /** The field a desktop dialog opens on. */
  autofocus: { type: Boolean, default: false },
})
const emit = defineEmits(['update:modelValue'])
</script>
