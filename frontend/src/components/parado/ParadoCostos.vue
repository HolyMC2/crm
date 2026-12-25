<template>
  <!-- Costs that look wrong: they stay out of every play until somebody says
       what each one really costs. One tap takes the likely one. -->
  <ul
    class="grid min-h-0 flex-1 content-start overflow-y-auto px-4 pb-6 sm:px-0"
    aria-label="Costos por revisar"
    data-parado-costos
  >
    <li
      v-for="r in raros"
      :key="r.codigo"
      class="grid gap-1 border-b border-outline-gray-1 py-3"
    >
      <p class="flex items-baseline gap-3">
        <span class="min-w-0 flex-1 text-base leading-snug">{{
          r.nombre
        }}</span>
        <span class="num flex-none text-sm text-ink-gray-6">{{
          cuantas(r.piezas)
        }}</span>
      </p>
      <p class="num text-sm text-ink-gray-6">
        {{ r.porque }}{{ r.hoy ? ` Lo vendes a ${$(r.hoy)}.` : '' }}
      </p>
      <form
        v-if="abierto === r.codigo"
        class="flex items-end gap-2 pt-1"
        @submit.prevent="guarda(r)"
      >
        <Field
          v-model="valor"
          class="min-w-0 flex-1"
          type="money"
          :currency="moneda"
          label="Cuesta cada pieza, sin impuestos"
          data-autofocus
        />
        <Button
          type="submit"
          variant="solid"
          label="Guardar"
          :disabled="!(Number(valor) > 0)"
        />
      </form>
      <div v-else class="flex flex-wrap gap-x-2">
        <button
          v-if="r.otro"
          type="button"
          :class="chipClass(false)"
          @click="emit('aclara', r, r.otro)"
        >
          <span class="num">Cuesta {{ $(r.otro) }}</span>
        </button>
        <button
          v-if="r.dice > 0"
          type="button"
          :class="chipClass(false)"
          @click="emit('aclara', r, r.dice)"
        >
          <span class="num">Sí cuesta {{ $(r.dice) }}</span>
        </button>
        <button type="button" :class="chipClass(false)" @click="escribe(r)">
          Otro costo
        </button>
      </div>
    </li>
  </ul>
</template>

<script setup>
import { nextTick, ref } from 'vue'
import { Button, Field, chipClass } from '@/components/ui'
import { cuantas, pesos } from '@/utils/parado'

const props = defineProps({
  raros: { type: Array, default: () => [] },
  moneda: { type: String, default: '' },
})
const emit = defineEmits(['aclara'])
const $ = (v) => pesos(v, props.moneda)
const abierto = ref('')
const valor = ref('')
async function escribe(r) {
  abierto.value = r.codigo
  valor.value = ''
  await nextTick()
  document
    .querySelector('[data-parado-costos] form input')
    ?.focus({ preventScroll: true })
}
function guarda(r) {
  const costo = Number(valor.value)
  if (!(costo > 0)) return
  abierto.value = ''
  emit('aclara', r, costo)
}
</script>
