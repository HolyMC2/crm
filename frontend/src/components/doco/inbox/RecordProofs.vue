<!-- The payment proofs a deal's or lead's customer sent by chat, each a check
     card: the one waiting opens first. Hidden when there is none or the
     person does not review proofs. -->
<template>
  <section
    v-if="proofs.length"
    class="flex flex-none flex-col gap-2 border-b border-outline-gray-1 p-3.5"
    data-record-proofs
  >
    <span class="text-[0.875rem] font-medium text-ink-gray-8">
      Comprobantes de pago
    </span>
    <ProofCheckCard
      v-for="(p, i) in proofs"
      :key="p.name"
      :proof="p"
      @update:proof="(next) => (proofs[i] = next)"
    />
  </section>
</template>

<script setup>
import { ref, watch } from 'vue'
import ProofCheckCard from './ProofCheckCard.vue'
import { proofsApi, proofsAvailable } from './proofs'

const props = defineProps({
  doctype: { type: String, default: '' },
  name: { type: String, default: '' },
})
const proofs = ref([])

async function load() {
  proofs.value = []
  if (!props.doctype || !props.name || !proofsAvailable()) return
  try {
    const out = await proofsApi('de_registro', {
      doctype: props.doctype,
      name: props.name,
    })
    // waiting first, then the newest decided
    proofs.value = [...(out?.comprobantes || [])].sort(
      (a, b) =>
        Number(b.estado === 'Por revisar') - Number(a.estado === 'Por revisar'),
    )
  } catch {
    proofs.value = []
  }
}

watch(() => [props.doctype, props.name], load, { immediate: true })
</script>
