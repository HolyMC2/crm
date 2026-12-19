<template>
  <!-- Mounts the sheet of the step a page asked for (steps.js); each sheet
       loads on its first open. The bank's steps are the trip card in a sheet.
       With the page's `take` (useCustodySteps), a step that answers at the tap
       closes its sheet at once; a refused one comes back as `step.kept`. A
       sheet still sliding out closes nothing: the page may show another. -->
  <ConteoSheet
    v-if="used.conteo"
    v-bind="conteo?.props || {}"
    :kept="conteo?.kept || null"
    :open="!!step && step.sheet === 'conteo'"
    :submit="(v) => send(conteo, v)"
    @update:open="(v) => !v && conteo === step && $emit('close')"
    @done="done"
  />
  <PasoSheet
    v-if="used.paso"
    v-bind="paso?.props || {}"
    :kept="paso?.kept || null"
    :open="!!step && step.sheet === 'paso'"
    :submit="(v) => send(paso, v)"
    @update:open="(v) => !v && paso === step && $emit('close')"
    @done="done"
  />
  <BottomSheet
    v-if="used.viaje && viaje"
    :open="!!step && step.sheet === 'viaje'"
    :title="viaje.props.stage === 'salir' ? 'Al banco' : 'Ficha del banco'"
    :subtitle="viaje.props.safe?.title || ''"
    data-viaje-hoja
    @update:open="(v) => !v && viaje === step && $emit('close')"
  >
    <ViajeCard
      :key="viajeKey"
      v-bind="viaje.props"
      :kept="viaje.kept || null"
      class="!bg-transparent !p-0"
      @confirm="viajeConfirm"
    />
  </BottomSheet>
</template>
<script setup>
import { defineAsyncComponent, reactive, ref, shallowRef, watch } from 'vue'
import { toast } from 'frappe-ui'
import { BottomSheet } from '@/components/ui'

const ConteoSheet = defineAsyncComponent(() => import('./ConteoSheet.vue'))
const PasoSheet = defineAsyncComponent(() => import('./PasoSheet.vue'))
const ViajeCard = defineAsyncComponent(() => import('./ViajeCard.vue'))

const props = defineProps({
  step: { type: Object, default: null },
  /** useCustodySteps' take(step, values): the queue that answers at the tap; without it the sheet waits for `step.submit`. */
  take: { type: Function, default: null },
})
const emit = defineEmits(['close', 'done'])
const used = reactive({ conteo: false, paso: false, viaje: false })
// The last step of each kind stays bound while its sheet slides out.
const conteo = shallowRef(null)
const paso = shallowRef(null)
const viaje = shallowRef(null)
const viajeKey = ref(0)

watch(
  () => props.step,
  (step) => {
    if (!step) return
    used[step.sheet] = true
    if (step.sheet === 'conteo') conteo.value = step
    else if (step.sheet === 'viaje') {
      viaje.value = step
      viajeKey.value += 1
    } else paso.value = step
  },
  { immediate: true },
)

// Only the page's step is taken: a second tap on a sheet sliding out sends nothing.
function send(step, values) {
  if (!step || step !== props.step) return Promise.resolve(null)
  return props.take ? props.take(step, values) : step.submit(values)
}

function done(result) {
  if (!result) return
  if (result.toast) toast.success(result.toast)
  emit('done', result)
}
// The card in the sheet says what the worker chose; the step sends it.
async function viajeConfirm(values) {
  const step = viaje.value
  const result = await send(step, values)
  done(result)
  if (step === props.step) emit('close')
}
</script>
