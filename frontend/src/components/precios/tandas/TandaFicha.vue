<template>
  <!-- One piece of a request, changed in place: its amount, its rule or its
       words; the batches follow when it closes. -->
  <BottomSheet
    :open="open"
    :title="TITULOS[ficha?.clave] || 'Cambiar'"
    @update:open="(value) => $emit('update:open', value)"
  >
    <div v-if="ficha" class="space-y-3 pb-2">
      <ChipGroup
        v-if="ficha.tipo === 'regla'"
        :model-value="regla"
        label="Qué hacer"
        :options="REGLAS"
        @update:model-value="(value) => (regla = value || 'sugerir')"
      />
      <ChipGroup
        v-else-if="ficha.opciones"
        :model-value="String(valor)"
        :label="TITULOS[ficha.clave]"
        :options="opciones"
        @update:model-value="(value) => (valor = value)"
      />
      <Field
        v-if="ficha.tipo === 'texto'"
        v-model="valor"
        label="Productos"
        data-autofocus
      />
      <Field
        v-else-if="pideNumero"
        v-model="valor"
        type="number"
        :label="unidad"
        inputmode="decimal"
        :error="problema"
        data-autofocus
      />
    </div>
    <template #actions>
      <Button
        variant="solid"
        size="md"
        label="Listo"
        data-dialog-submit
        @click="listo"
      />
    </template>
  </BottomSheet>
</template>
<script setup>
import { computed, ref, watch } from 'vue'
import { Button } from 'frappe-ui'
import { BottomSheet, ChipGroup, Field } from '@/components/ui'
import { currencySymbol } from '@/utils/tenantFormat'

const TITULOS = {
  texto: 'Qué productos',
  excepto: 'Menos cuáles',
  estado: 'Cuáles',
  dias: 'Sin cambio en',
  ventas: 'Cuánto se vende',
  regla: 'Qué hago con el precio',
  termina: 'Cómo termina',
  minimo: 'Mínimo',
  maximo: 'Máximo',
  ganancia_menos: 'Ganas menos de',
  ganancia_mas: 'Ganas más de',
  precio_desde: 'Precio desde',
  precio_hasta: 'Precio hasta',
  costo_desde: 'Costo desde',
  costo_hasta: 'Costo hasta',
}
const REGLAS = [
  { value: 'sugerir', label: 'Como sugieres' },
  { value: 'porcentaje+', label: 'Sube %' },
  { value: 'porcentaje-', label: 'Baja %' },
  { value: 'monto+', label: 'Sube $' },
  { value: 'monto-', label: 'Baja $' },
  { value: 'margen', label: 'Ganancia %' },
  { value: 'sobre_costo', label: 'Costo más %' },
  { value: 'fijo', label: 'Todos a' },
]

const props = defineProps({
  open: { type: Boolean, default: false },
  ficha: { type: Object, default: null },
  consulta: { type: Object, default: () => ({}) },
  moneda: { type: String, default: '' },
})
const emit = defineEmits(['update:open', 'cambio'])
const valor = ref('')
const regla = ref('sugerir')
const problema = ref('')

const opciones = computed(() =>
  Object.entries(props.ficha?.opciones || {}).map(([value, label]) => ({
    value,
    label,
  })),
)
const pideNumero = computed(
  () =>
    props.ficha?.tipo === 'numero' ||
    (props.ficha?.tipo === 'regla' && regla.value !== 'sugerir'),
)
const unidad = computed(() => {
  if (props.ficha?.clave === 'dias') return 'Días'
  const enDinero =
    props.ficha?.tipo === 'regla'
      ? /^(monto|fijo)/.test(regla.value)
      : props.ficha?.unidad === '$'
  return enDinero ? currencySymbol(props.moneda || undefined) || '$' : '%'
})
watch(
  () => [props.open, props.ficha],
  () => {
    if (!props.open || !props.ficha) return
    problema.value = ''
    const { clave, tipo } = props.ficha
    if (tipo !== 'regla') {
      valor.value = props.consulta[clave] ?? ''
      return
    }
    const { regla: cual, valor: cuanto } = props.consulta
    regla.value = ['porcentaje', 'monto'].includes(cual)
      ? `${cual}${cuanto < 0 ? '-' : '+'}`
      : cual
    valor.value = cuanto === null ? '' : Math.abs(cuanto)
  },
  { immediate: true },
)

function listo() {
  const { clave, tipo } = props.ficha
  if (pideNumero.value && !(Number(valor.value) >= 0 && valor.value !== '')) {
    problema.value = 'Escribe un número'
    return
  }
  let cambio = { [clave]: valor.value }
  if (tipo === 'numero') cambio = { [clave]: Number(valor.value) }
  if (tipo === 'regla') {
    const signo = regla.value.endsWith('-') ? -1 : 1
    cambio = {
      regla: regla.value.replace(/[+-]$/, ''),
      valor: regla.value === 'sugerir' ? null : signo * Number(valor.value),
    }
  }
  emit('update:open', false)
  emit('cambio', cambio)
}
</script>
