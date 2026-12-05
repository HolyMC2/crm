<template>
  <!-- «¿Cuánto gana?» as a sheet, from Equipo › persona and from a Prenómina
       row. Saving closes it and hands the server's answer to the page. -->
  <BottomSheet
    :open="open"
    :title="__('How much does {0} earn?', [who], 'Equipo')"
    :dismissible="!busy"
    @update:open="(value) => emit('update:open', value)"
  >
    <div class="pb-2" data-testid="sueldo-hoja">
      <SueldoForm
        v-if="open"
        ref="form"
        v-model:busy="busy"
        v-model:ready="ready"
        :employee="employee"
        :ajustes="ajustes"
        :pago="pago"
        @saved="onSaved"
      />
    </div>
    <template #actions>
      <div class="flex gap-2">
        <button
          type="button"
          :class="['press flex-none', BTN.tonal]"
          :disabled="busy"
          data-testid="sueldo-cancelar"
          @click="emit('update:open', false)"
        >
          {{ __('Cancel', null, 'Equipo') }}
        </button>
        <button
          type="button"
          :class="['press flex-1', BTN.filled]"
          :disabled="!ready || busy"
          data-testid="sueldo-guardar"
          @click="form?.save()"
        >
          <span
            v-if="busy"
            class="lucide-loader-circle size-5 animate-spin"
            aria-hidden="true"
          />
          {{ __('Save', null, 'Equipo') }}
        </button>
      </div>
    </template>
  </BottomSheet>
</template>
<script setup>
import { ref } from 'vue'
import { BottomSheet } from '@/components/ui'
import { BTN } from '@/documentos/tools'
import SueldoForm from '@/components/equipo/SueldoForm.vue'

defineProps({
  open: { type: Boolean, default: false },
  employee: { type: String, required: true },
  /** Their name, for the title. */
  who: { type: String, default: '' },
  /** doco.nomina ajustes_get's answer for the person's company. */
  ajustes: { type: Object, default: null },
  /** Their pay when the page already read it (sueldoOf). */
  pago: { type: Object, default: undefined },
})
const emit = defineEmits(['update:open', 'saved'])

const form = ref(null)
const busy = ref(false)
const ready = ref(false)

function onSaved(answer) {
  emit('saved', answer)
  emit('update:open', false)
}
</script>
