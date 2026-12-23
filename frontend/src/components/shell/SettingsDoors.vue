<!-- The settings doors (settingsDoors.js) as rows of a menu or tiles of a
     sheet: the caller gives the look, a door knows how it opens. -->
<template>
  <template v-for="door in doors" :key="door.key">
    <RouterLink
      v-if="door.to"
      :to="door.to"
      :role="role"
      :class="itemClass"
      :data-testid="`${prefix}-${door.key}`"
      @click="$emit('done')"
    >
      <span :class="[door.icon, ICON]" aria-hidden="true" />
      <span class="min-w-0 flex-1">{{ door.label }}</span>
    </RouterLink>
    <a
      v-else-if="door.desk"
      :href="door.desk"
      target="_blank"
      rel="noopener"
      :role="role"
      :class="itemClass"
      :data-testid="`${prefix}-${door.key}`"
      @click="$emit('done')"
    >
      <span :class="[door.icon, ICON]" aria-hidden="true" />
      <span class="min-w-0 flex-1">{{ door.label }}</span>
    </a>
    <button
      v-else
      type="button"
      :role="role"
      :class="itemClass"
      :data-testid="`${prefix}-${door.key}`"
      @click="openSales"
    >
      <span :class="[door.icon, ICON]" aria-hidden="true" />
      <span class="min-w-0 flex-1">{{ door.label }}</span>
    </button>
  </template>
</template>
<script setup>
import { useRouter } from 'vue-router'
import { openSalesSettings } from '@/composables/muelleShell'

defineProps({
  /** settingsDoors(boot) */
  doors: { type: Array, required: true },
  itemClass: { type: [String, Array], default: '' },
  /** `<prefix>-<door key>` is each door's test id. */
  prefix: { type: String, default: 'door' },
  role: { type: String, default: undefined },
})
const emit = defineEmits(['done'])
const router = useRouter()
const ICON = 'size-4 flex-none text-ink-gray-6'
function openSales() {
  emit('done')
  openSalesSettings(router)
}
</script>
