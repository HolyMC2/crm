<!-- One proposal on a file a customer sent (doco propuestas), as Pendientes
     «Por aprobar» opens it: the picture, what it would change and the tap
     that does it. The person asked may not read the chat it came in. -->
<template>
  <div class="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto">
    <AppBar
      v-if="phone"
      :back="backTarget"
      back-label="Pendientes"
      context="Pendientes"
      :title="propuesta?.tipo || 'Archivo del cliente'"
    />
    <div
      class="mx-auto flex w-full max-w-xl flex-col gap-3 px-4 pb-28 pt-4 sm:px-6 sm:pb-10 sm:pt-6"
    >
      <p
        v-if="loading && !propuesta"
        class="py-8 text-center text-sm text-ink-gray-6"
        aria-busy="true"
      >
        Cargando…
      </p>
      <p v-else-if="problema" role="alert" class="text-sm text-ink-red-7">
        {{ problema }}
      </p>
      <MediaProposalCard
        v-else-if="propuesta"
        v-model:propuesta="propuesta"
      />
      <Button
        v-if="propuesta && propuesta.estado !== 'Pendiente'"
        label="Volver a Pendientes"
        @click="router.push(backTarget)"
      />
    </div>
  </div>
</template>

<script setup>
import { ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { Button } from 'frappe-ui'
import { AppBar } from '@/components/ui'
import { isMobile as phone } from '@/composables/breakpoint'
import MediaProposalCard from '@/components/doco/inbox/MediaProposalCard.vue'
import { mediosApi } from '@/components/doco/inbox/proofs'
import { errorText } from '@/utils/errorText'

const props = defineProps({
  name: { type: String, required: true },
})
const router = useRouter()
const backTarget = { name: 'Pendientes', query: { segment: 'approve' } }
const propuesta = ref(null)
const loading = ref(false)
const problema = ref('')

async function load() {
  loading.value = true
  problema.value = ''
  try {
    propuesta.value = await mediosApi('ver', { name: props.name })
  } catch (e) {
    propuesta.value = null
    problema.value = errorText(e, 'No se pudo abrir.')
  } finally {
    loading.value = false
  }
}
watch(() => props.name, load, { immediate: true })
</script>
