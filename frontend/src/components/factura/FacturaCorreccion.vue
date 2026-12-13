<template>
  <!-- A correction that waits on the SAT or on the customer: what is
       happening, in the fiscal app's words, and what the person can ask for. -->
  <div
    role="status"
    class="mt-4 rounded-6 bg-surface-amber-1 p-3 text-sm text-ink-amber-8"
    data-testid="factura-correccion"
  >
    <p>{{ correction.mensaje }}</p>
    <p v-if="correction.error" class="mt-1">{{ correction.error }}</p>
    <p v-if="error" role="alert" class="mt-1 text-ink-red-7">{{ error }}</p>
    <div v-if="actions.length" class="mt-2 flex flex-wrap gap-2">
      <template v-for="action in actions" :key="action.key">
        <button
          v-if="action.undo && asking"
          type="button"
          :class="[BTN.danger, 'press']"
          :disabled="!!busy"
          data-testid="factura-deshacer-si"
          @click="run(action)"
        >
          {{ __('Cancel the corrected invoice', null, CTX) }}
        </button>
        <button
          v-else
          type="button"
          :class="[action.undo ? BTN.text : BTN.tonal, 'press']"
          :disabled="!!busy"
          :data-accion="action.key"
          @click="action.undo ? (asking = true) : run(action)"
        >
          <span
            v-if="busy === action.key"
            class="lucide-loader-circle size-5 animate-spin"
            aria-hidden="true"
          />
          {{ action.label }}
        </button>
      </template>
    </div>
  </div>
</template>
<script setup>
import { computed, ref } from 'vue'
import { BTN } from '@/documentos/tools'
import { errorText } from '@/utils/errorText'
import {
  CTX,
  continueCorrection,
  correctionActions,
  undoCorrection,
} from './factura'

const props = defineProps({
  name: { type: String, required: true },
  /** The ticket's `cfdi.correccion`: its stage, message and actions. */
  correction: { type: Object, required: true },
})
const emit = defineEmits(['done'])

const busy = ref('')
const asking = ref(false)
const error = ref('')
const actions = computed(() => correctionActions(props.correction))

async function run(action) {
  if (busy.value) return
  busy.value = action.key
  error.value = ''
  try {
    const state = await (action.undo ? undoCorrection : continueCorrection)(
      props.name,
    )
    emit('done', state)
  } catch (e) {
    error.value = errorText(
      e,
      __('It could not be done. Try again.', null, CTX),
    )
  } finally {
    busy.value = ''
    asking.value = false
  }
}
</script>
