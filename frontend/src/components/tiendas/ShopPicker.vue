<template>
  <!-- Multi-shop picker: rendered ONLY when the worker has access to >1 shop.
       Single-shop workers see nothing here (zero UI clutter). -->
  <Dropdown
    v-if="visible"
    :options="menuOptions"
    :align="align === 'end' ? 'end' : 'start'"
    data-testid="shop-picker"
  >
    <template #default="{ open }">
      <button
        type="button"
        class="press inline-flex min-w-0 max-w-52 items-center gap-1.5 rounded-full text-sm font-medium text-ink-gray-8 transition-colors hover:bg-surface-gray-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink-blue-link"
        :class="
          compact
            ? 'h-7 px-2.5 text-xs'
            : 'min-h-11 border border-outline-gray-2 bg-surface-base px-3'
        "
        :aria-label="__('Switch active shop')"
        :aria-expanded="open ? 'true' : 'false'"
        :disabled="busy"
        data-testid="shop-picker-trigger"
      >
        <span
          class="lucide-store shrink-0 text-ink-gray-6"
          :class="compact ? 'size-3.5' : 'size-4'"
          aria-hidden="true"
        />
        <span class="min-w-0 truncate" data-testid="shop-picker-label">{{
          currentLabel
        }}</span>
        <span
          class="lucide-chevrons-up-down shrink-0 text-ink-gray-5"
          :class="compact ? 'size-3' : 'size-3.5'"
          aria-hidden="true"
        />
      </button>
    </template>
  </Dropdown>
</template>
<script setup>
import { computed } from 'vue'
import { Dropdown } from 'frappe-ui'
import {
  ALL_SHOPS,
  activeShop,
  authorizedShops,
  labelForShop,
  selectSessionShop,
  switchingShop,
} from '@/composables/useShopContext'

const props = defineProps({
  /** Optional explicit shop list; defaults to the worker's authorized shops from boot. */
  shops: { type: Array, default: null },
  /** Optional explicit selected shop; defaults to the active session shop. */
  modelValue: { type: String, default: null },
  /** Compact pill for the desktop top bar. */
  compact: { type: Boolean, default: false },
  /** Menu alignment: start (left) or end (right). */
  align: { type: String, default: 'start' },
  /** When false, emits only `switched` without persisting the session shop. */
  persistSession: { type: Boolean, default: true },
})
const emit = defineEmits(['switched'])

const items = computed(() =>
  Array.isArray(props.shops) ? props.shops : authorizedShops.value,
)
const visible = computed(() => items.value.length > 1)
const current = computed(() =>
  props.modelValue !== null && props.modelValue !== undefined
    ? props.modelValue || ALL_SHOPS
    : activeShop.value || ALL_SHOPS,
)
const currentLabel = computed(() => labelForShop(current.value, items.value))
const busy = computed(() => switchingShop.value)

async function pick(shopId) {
  if (busy.value) return
  if (shopId === current.value) return
  if (props.persistSession) {
    try {
      const ctx = await selectSessionShop(shopId)
      emit('switched', {
        shop: shopId === ALL_SHOPS ? '' : shopId,
        raw: shopId,
        context: ctx,
      })
    } catch {
      // selectSessionShop already shows the error toast and keeps the previous shop.
    }
    return
  }
  emit('switched', {
    shop: shopId === ALL_SHOPS ? '' : shopId,
    raw: shopId,
    context: null,
  })
}

const menuOptions = computed(() => {
  const options = [
    {
      label: __('All shops'),
      icon: current.value === ALL_SHOPS ? 'check' : undefined,
      onClick: () => pick(ALL_SHOPS),
    },
  ]
  for (const row of items.value) {
    const label = row.label || row.shop_name || row.name
    options.push({
      label,
      icon: current.value === row.name ? 'check' : undefined,
      onClick: () => pick(row.name),
    })
  }
  return options
})
</script>
