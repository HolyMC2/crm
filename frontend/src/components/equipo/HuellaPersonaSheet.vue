<template>
  <!-- «Entrar con huella» of a person on the team, for the owner: their devices
       and «Quitar». Only the person adds one, from Mi perfil. -->
  <BottomSheet
    :open="open"
    :title="t('How {0} signs in with fingerprint', [who])"
    @update:open="(value) => emit('update:open', value)"
  >
    <div class="pb-2" data-testid="equipo-huella-hoja">
      <HuellaLista
        v-if="devices.length"
        :devices="devices"
        :remove="(row) => removeDeviceOf(user, row.id)"
        @removed="(row, answer) => emit('removed', answer?.devices || [])"
      />
      <p v-else class="text-base text-ink-gray-8" role="status">
        {{ t('No device signs them in. They use their password.') }}
      </p>
    </div>
    <template #actions>
      <button
        type="button"
        :class="['press w-full', BTN.tonal]"
        @click="emit('update:open', false)"
      >
        {{ t('Done') }}
      </button>
    </template>
  </BottomSheet>
</template>
<script setup>
import { BottomSheet } from '@/components/ui'
import { BTN } from '@/documentos/tools'
import HuellaLista from '@/components/perfil/HuellaLista.vue'
import { removeDeviceOf } from '@/components/perfil/huella'

defineProps({
  open: { type: Boolean, default: false },
  user: { type: String, required: true },
  /** Their name, for the title. */
  who: { type: String, default: '' },
  devices: { type: Array, required: true },
})
const emit = defineEmits(['update:open', 'removed'])

const t = (text, replace) => __(text, replace, 'Perfil')
</script>
