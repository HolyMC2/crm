<!-- What the apps propose with one file a customer sent, in a sheet: by the
     chat message it came in, or by the proposal's name. Mounts on its first
     open. -->
<template>
  <BottomSheet v-model:open="open" :title="titulo" data-media-proposal-sheet>
    <div class="flex flex-col gap-3 px-4 pb-4">
      <p
        v-if="loading && !propuestas.length"
        class="py-8 text-center text-sm text-ink-gray-6"
        aria-busy="true"
      >
        Cargando…
      </p>
      <p v-else-if="problema" role="alert" class="text-sm text-ink-red-7">
        {{ problema }}
      </p>
      <template v-else-if="propuestas.length">
        <MediaProposalCard
          v-for="(p, i) in propuestas"
          :key="p.name"
          :propuesta="p"
          @update:propuesta="(next) => (propuestas[i] = next)"
        />
      </template>
      <p v-else class="py-8 text-center text-sm text-ink-gray-6">
        No hay nada por decidir con este archivo.
      </p>
    </div>
  </BottomSheet>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { BottomSheet } from '@/components/ui'
import { errorText } from '@/utils/errorText'
import MediaProposalCard from './MediaProposalCard.vue'
import { fresher, mediaWrites, proposalTaps } from './mediaTaps'
import { mediosApi } from './proofs'

const props = defineProps({
  name: { type: String, default: '' },
  mensaje: { type: Object, default: null },
})
const open = defineModel('open', { type: Boolean, default: false })
const propuestas = ref([])
const loading = ref(false)
const problema = ref('')
const titulo = computed(
  () => propuestas.value[0]?.tipo || 'Archivo del cliente',
)

async function load() {
  if (!open.value) return
  loading.value = true
  problema.value = ''
  const from = mediaWrites.readFrom()
  try {
    const read = props.name
      ? [await mediosApi('ver', { name: props.name })]
      : (
          await mediosApi('del_mensaje', {
            doctype: props.mensaje?.doctype,
            name: props.mensaje?.name,
          })
        ).propuestas || []
    // a tap answered while this read was on its way shows its answer
    propuestas.value = read.map((p) => fresher(proposalTaps, p, from))
  } catch (e) {
    propuestas.value = []
    problema.value = errorText(e, 'No se pudo abrir.')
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
