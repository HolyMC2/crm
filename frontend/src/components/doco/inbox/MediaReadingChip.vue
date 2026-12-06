<!-- Under a picture or document in the thread: what doco's reading found
     («comprobante de pago, $600.00, BBVA — en revisión») or that nobody
     could read it. A payment proof opens its check card. -->
<template>
  <template v-if="chip">
    <button
      v-if="chip.proof && canReview"
      type="button"
      class="press mt-1.5 flex max-w-72 items-center gap-1.5 rounded-4 bg-[var(--muelle-secondary-container)] px-2.5 py-1.5 text-left text-sm text-[var(--muelle-on-secondary-container)]"
      data-media-reading
      data-media-proof
      @click="sheet = true"
    >
      <span class="lucide-receipt size-4 flex-none" aria-hidden="true" />
      <span class="min-w-0 [overflow-wrap:anywhere]">{{ chip.text }}</span>
    </button>
    <p
      v-else
      class="mt-1.5 flex max-w-72 items-center gap-1.5 text-sm italic text-ink-gray-7 [overflow-wrap:anywhere]"
      data-media-reading
    >
      <span
        v-if="chip.proof"
        class="lucide-receipt size-4 flex-none not-italic"
        aria-hidden="true"
      />{{ chip.text }}
    </p>
    <ProofSheet
      v-if="sheetWanted"
      v-model:open="sheet"
      :mensaje="{ doctype, name }"
    />
  </template>
</template>

<script setup>
import { computed, defineAsyncComponent, ref, watch } from 'vue'
import { lecturaChip } from './proofs'

const ProofSheet = defineAsyncComponent(() => import('./ProofSheet.vue'))

const props = defineProps({
  message: { type: Object, required: true },
  doctype: { type: String, default: 'WhatsApp Message' },
  canReview: { type: Boolean, default: true },
})
const name = computed(() => props.message?.name || props.message?.id || '')
const chip = computed(() => lecturaChip(props.message))
const sheet = ref(false)
const sheetWanted = ref(false)
watch(sheet, (on) => {
  if (on) sheetWanted.value = true
})
</script>
