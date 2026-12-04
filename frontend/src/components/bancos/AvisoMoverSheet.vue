<template>
  <!-- «Es de otra cuenta»: a notice that landed in the wrong account moves;
       its movement is made again in the chosen one. The server refuses when
       the movement was already reconciled or a statement confirmed it. -->
  <BottomSheet
    :open="open"
    title="¿De qué cuenta es?"
    :subtitle="aviso ? avisoLine(aviso) : ''"
    :dismissible="!busy"
    layer="bancos-avisos-mover"
    @update:open="(v) => emit('update:open', v)"
  >
    <div class="space-y-4" data-bancos-avisos-mover>
      <Field
        v-model="cuenta"
        type="select"
        label="Cuenta"
        :options="opciones"
        placeholder="Elige la cuenta"
      />
      <p
        v-if="problem"
        role="alert"
        class="rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7"
      >
        {{ problem }}
      </p>
    </div>
    <template #actions>
      <Button
        class="min-h-11 w-full"
        variant="solid"
        label="Mover a esta cuenta"
        :loading="busy"
        :disabled="busy || !cuenta"
        @click="mover"
      />
    </template>
  </BottomSheet>
</template>
<script setup>
import { computed, ref, watch } from 'vue'
import { Button } from 'frappe-ui'
import { BottomSheet, Field } from '@/components/ui'
import { errorText } from './bancos'
import { avisoLine, avisosApi } from './avisos'

const props = defineProps({
  open: { type: Boolean, default: false },
  company: { type: String, required: true },
  aviso: { type: Object, default: null },
  /** [{ value: bank_account, label }] of the accounts that receive notices. */
  cuentas: { type: Array, default: () => [] },
})
const emit = defineEmits(['update:open', 'moved'])
const cuenta = ref('')
const busy = ref(false)
const problem = ref('')

const opciones = computed(() =>
  props.cuentas.filter((c) => c.value !== props.aviso?.bank_account),
)

watch(
  () => [props.open, props.aviso],
  ([open]) => {
    if (!open) return
    problem.value = ''
    cuenta.value = opciones.value.length === 1 ? opciones.value[0].value : ''
  },
  { immediate: true },
)

async function mover() {
  busy.value = true
  problem.value = ''
  try {
    await avisosApi('mover_aviso', {
      company: props.company,
      aviso: props.aviso.name,
      bank_account: cuenta.value,
    })
    emit('moved')
    emit('update:open', false)
  } catch (error) {
    problem.value = errorText(error)
  } finally {
    busy.value = false
  }
}
</script>
