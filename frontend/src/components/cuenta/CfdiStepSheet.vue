<template>
  <!-- The purchase of the CFDI add-on over «Facturación electrónica»: Mi
       cuenta's own sheets on the step's payment door (cfdiStep.js). -->
  <TimbresSheet
    v-if="step.door.value && stampsMounted"
    :door="step.door.value"
    :open="step.sheet.value === 'stamps'"
    turning-on
    @close="step.close"
    @act="step.act"
    @done="done"
    @off="step.noPackages"
  />
  <ConfirmarSheet
    v-if="step.door.value"
    :open="step.sheet.value === 'confirm'"
    :confirm="step.confirm.value"
    :busy="step.busy.value"
    :disabled="step.busy.value"
    :error="step.refused.value"
    @close="step.close"
    @confirm="step.confirmed"
  />
</template>
<script setup>
import { defineAsyncComponent, ref, watch } from 'vue'
import { toast } from 'frappe-ui'
import ConfirmarSheet from './ConfirmarSheet.vue'

const TimbresSheet = defineAsyncComponent(() => import('./TimbresSheet.vue'))

const props = defineProps({
  /** createCfdiStep's answer. */
  step: { type: Object, required: true },
})
const stampsMounted = ref(false)
watch(
  () => props.step.sheet.value,
  (sheet) => {
    if (sheet === 'stamps') stampsMounted.value = true
  },
  { immediate: true },
)

function done(_answer, said = '') {
  if (said) toast.success(said)
  props.step.done()
}
</script>
