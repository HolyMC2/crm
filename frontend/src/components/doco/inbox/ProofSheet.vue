<!-- One payment proof in a sheet: by its name, or by the chat message it
     came in. Mounts on its first open. The card the thread carried (or the
     last one this tab saw) is drawn at once and read again behind it; a
     decision answered while the sheet was closed still reaches it. -->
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
      <ProofCheckCard v-else-if="proof" v-model:proof="proof" />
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
import { fresher, mediaWrites, proofTaps } from './mediaTaps'
import { proofsApi } from './proofs'

const props = defineProps({
  name: { type: String, default: '' },
  mensaje: { type: Object, default: null },
  /** The proof's card as the thread carried it (doco's crm_media_cards), drawn before any read. */
  carried: { type: Object, default: null },
})
const open = defineModel('open', { type: Boolean, default: false })
const emit = defineEmits(['decidido'])
const proof = ref(null)
const loading = ref(false)
const problema = ref('')

// What is known before the read: the tab's last answer for this proof, the
// thread's card, or the proof this sheet showed last time.
function known() {
  const name = props.name || props.carried?.name || proof.value?.name
  const last = name ? proofTaps.answers.get(name)?.record : null
  if (last) return last
  if (props.carried && (!props.name || props.carried.name === props.name))
    return props.carried
  return proof.value && (!props.name || proof.value.name === props.name)
    ? proof.value
    : null
}

async function load() {
  if (!open.value) return
  proof.value = known()
  loading.value = true
  problema.value = ''
  const from = mediaWrites.readFrom()
  try {
    const name = props.name || proof.value?.name
    const read = name
      ? await proofsApi('ver', { name })
      : await proofsApi('del_mensaje', {
          doctype: props.mensaje?.doctype,
          name: props.mensaje?.name,
        })
    proof.value = fresher(proofTaps, read, from)
  } catch (e) {
    if (!proof.value)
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

// A decision or an undo answered, also while the sheet was closed.
let taken = null
watch(
  () => proofTaps.answers.get(proof.value?.name),
  (answer) => {
    if (!answer || answer === taken) return
    taken = answer
    proof.value = answer.record
    emit('decidido', answer.record)
  },
)
</script>
