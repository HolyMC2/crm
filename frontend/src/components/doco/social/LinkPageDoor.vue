<!-- LinkPageDoor — «Enlaces» in the toolbar of Redes; its sheet loads on the first tap. -->
<template>
  <button
    type="button"
    class="inline-flex items-center gap-1.5 rounded-6 border border-outline-gray-2 px-3 py-1.5 text-[0.78125rem] font-semibold text-ink-gray-7 hover:bg-surface-gray-2"
    :title="__('La página con los enlaces de tu tienda, para la bio')"
    data-testid="open-link-page"
    @click="show"
  >
    <span class="lucide-link size-4" aria-hidden="true" />
    {{ __('Enlaces') }}
  </button>
  <LinkPageSheet v-if="mounted" v-model:open="open" :shop="shop" />
</template>

<script setup>
import { defineAsyncComponent, ref } from 'vue'

const LinkPageSheet = defineAsyncComponent(
  () => import('@/components/doco/social/LinkPageSheet.vue'),
)

defineProps({ shop: { type: String, default: '' } })

const mounted = ref(false)
const open = ref(false)
function show() {
  mounted.value = true
  open.value = true
}
</script>
