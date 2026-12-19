<!-- Under a picture, document or video in the thread: what doco's reading
     found («comprobante de pago, $600.00, BBVA — en revisión», «Foto del
     equipo: pantalla estrellada») or that nobody could read it. A payment
     proof opens its check card, drawn from what the thread carried, its
     sheet's code loaded while the chip is on screen; a file an app proposed
     something with opens that proposal. -->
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
    <button
      v-else-if="chip.propuesta"
      type="button"
      class="press mt-1.5 flex max-w-72 items-center gap-1.5 rounded-4 bg-[var(--muelle-secondary-container)] px-2.5 py-1.5 text-left text-sm text-[var(--muelle-on-secondary-container)]"
      data-media-reading
      data-media-proposal-open
      @click="proposals = true"
    >
      <span class="lucide-sparkles size-4 flex-none" aria-hidden="true" />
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
      :carried="message.media_card || null"
    />
    <MediaProposalSheet
      v-if="proposalsWanted"
      v-model:open="proposals"
      :mensaje="{ doctype, name }"
    />
  </template>
</template>

<script setup>
import { computed, defineAsyncComponent, ref, watch } from 'vue'
import { lecturaChip } from './proofs'

const loadProofSheet = () => import('./ProofSheet.vue')
const ProofSheet = defineAsyncComponent(loadProofSheet)
const MediaProposalSheet = defineAsyncComponent(
  () => import('./MediaProposalSheet.vue'),
)

const props = defineProps({
  message: { type: Object, required: true },
  doctype: { type: String, default: 'WhatsApp Message' },
  canReview: { type: Boolean, default: true },
})
const name = computed(() => props.message?.name || props.message?.id || '')
const chip = computed(() => lecturaChip(props.message))
const sheet = ref(false)
const sheetWanted = ref(false)
// the check opens in the frame of the tap: its code is here before the tap
watch(
  () => Boolean(chip.value?.proof && props.canReview),
  (on) => on && loadProofSheet().catch(() => {}),
  { immediate: true },
)
watch(sheet, (on) => {
  if (on) sheetWanted.value = true
})
const proposals = ref(false)
const proposalsWanted = ref(false)
watch(proposals, (on) => {
  if (on) proposalsWanted.value = true
})
</script>
