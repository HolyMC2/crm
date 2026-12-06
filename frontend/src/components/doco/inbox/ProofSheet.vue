<!-- One payment proof in a sheet: by its name, or by the chat message it
     came in. Mounts on its first open. -->
<template>
  <BottomSheet v-model:open="open" title="Comprobante de pago" data-proof-sheet>
    <div class="px-4 pb-4">
      <p
        v-if="loading && !proof"
        class="py-8 text-center text-sm text-ink-gray-6"
        aria-busy="true"
      >
        Cargando…
      </p>
      <p v-else-if="problema" role="alert" class="text-sm text-ink-red-7">
        {{ problema }}
      </p>
      <ProofCheckCard
        v-else-if="proof"
        v-model:proof="proof"
        @decidido="(p) => emit('decidido', p)"
      />
      <p v-else class="py-8 text-center text-sm text-ink-gray-6">
        Esta imagen no es un comprobante de pago.
      </p>
    </div>
  </BottomSheet>
</template>

<script setup>
import { ref, watch } from 'vue'
import { BottomSheet } from '@/components/ui'
import ProofCheckCard from './ProofCheckCard.vue'
import { errorText } from '@/utils/errorText'
import { proofsApi } from './proofs'

const props = defineProps({
  name: { type: String, default: '' },
  mensaje: { type: Object, default: null },
})
const open = defineModel('open', { type: Boolean, default: false })
const emit = defineEmits(['decidido'])
const proof = ref(null)
const loading = ref(false)
const problema = ref('')

async function load() {
  if (!open.value) return
  loading.value = true
  problema.value = ''
  try {
    proof.value = props.name
      ? await proofsApi('ver', { name: props.name })
      : await proofsApi('del_mensaje', {
          doctype: props.mensaje?.doctype,
          name: props.mensaje?.name,
        })
  } catch (e) {
    proof.value = null
    problema.value = errorText(e, 'No se pudo abrir el comprobante.')
  } finally {
    loading.value = false
  }
}

watch(
  () => [open.value, props.name, props.mensaje?.name],
  () => load(),
  { immediate: true },
)
</script>
