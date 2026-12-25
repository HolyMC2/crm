<template>
  <BottomSheet
    :open="open"
    title="Qué cuenta como parado"
    @update:open="(v) => emit('update:open', v)"
  >
    <form class="grid gap-3 pb-2" @submit.prevent="guarda">
      <Field v-model="dias" type="number" label="Días sin venderse" />
      <Field v-model="edad" type="number" label="Días en la tienda" />
      <label class="flex min-h-12 items-center justify-between gap-3 text-base">
        Avisarme cuando una termina
        <Switch v-model="avisar" />
      </label>
      <p v-if="falla" role="alert" class="text-sm text-ink-red-7">
        {{ falla }}
      </p>
    </form>
    <template #actions>
      <Button
        variant="ghost"
        label="Cancelar"
        @click="emit('update:open', false)"
      />
      <Button
        variant="solid"
        label="Guardar"
        :loading="guardando"
        @click="guarda"
      />
    </template>
  </BottomSheet>
</template>

<script setup>
import { ref, watch } from 'vue'
import { BottomSheet, Button, Field, Switch } from '@/components/ui'
import { problemOf } from '@/composables/useProductos'

const props = defineProps({
  open: { type: Boolean, default: false },
  ajustes: { type: Object, default: () => ({}) },
  guardar: { type: Function, required: true },
})
const emit = defineEmits(['update:open'])
const dias = ref('')
const edad = ref('')
const avisar = ref(true)
const guardando = ref(false)
const falla = ref('')
watch(
  () => props.open,
  (abierto) => {
    if (!abierto) return
    dias.value = String(props.ajustes.dias || '')
    edad.value = String(props.ajustes.edad || '')
    avisar.value = Boolean(props.ajustes.avisar)
    falla.value = ''
  },
  { immediate: true },
)
async function guarda() {
  if (guardando.value) return
  guardando.value = true
  falla.value = ''
  try {
    await props.guardar({
      dias: Number(dias.value) || 0,
      edad: Number(edad.value) || 0,
      avisar: avisar.value ? 1 : 0,
    })
    emit('update:open', false)
  } catch (error) {
    falla.value = problemOf(error).detail || problemOf(error).title
  } finally {
    guardando.value = false
  }
}
</script>
