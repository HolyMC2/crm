<template>
  <!-- What runs: how far each play is, what came back, and what to do when it
       goes badly. The ones that ended stay below for a while. -->
  <div
    class="grid min-h-0 flex-1 content-start gap-2.5 overflow-y-auto px-4 pb-6 sm:px-0"
    data-parado-marcha
  >
    <p
      v-if="!filas.length && !terminadas.length"
      class="py-10 text-center text-base text-ink-gray-6"
    >
      Todavía no hay nada en marcha.
    </p>
    <article
      v-for="j in filas"
      :key="j.name"
      class="rounded-7 bg-surface-gray-1"
      :data-parado-fila="j.name"
    >
      <button
        type="button"
        class="state-layer grid w-full gap-2 rounded-7 px-4 py-3 text-left"
        @click="emit('abrir', j)"
      >
        <span class="flex items-baseline gap-3">
          <span class="min-w-0 flex-1 text-base font-semibold leading-snug">{{
            j.titulo
          }}</span>
          <span
            v-if="j.regresado !== undefined"
            class="num flex-none text-lg font-semibold"
            :class="j.regresado > 0 ? 'text-ink-green-7' : 'text-ink-gray-6'"
            >{{ pesos(j.regresado, moneda) }}</span
          >
          <span
            v-else-if="j.precio"
            class="num flex-none text-lg font-semibold"
          >
            {{ pesos(j.precio, moneda) }}
          </span>
        </span>
        <span
          class="block h-2 overflow-hidden rounded-full bg-surface-gray-3"
          aria-hidden="true"
        >
          <span
            class="block h-full rounded-full bg-surface-green-6"
            :style="{ width: `${avance(j) * 100}%` }"
          />
        </span>
        <span class="num text-sm text-ink-gray-6">{{ comoVa(j) }}</span>
        <span v-if="j.quitadas > 0" class="num text-sm text-ink-amber-8">
          Unas {{ j.quitadas }} se las quitó a las demás de su tipo.
        </span>
      </button>
      <div
        v-if="j.va_mal && puede"
        class="mx-3 mb-3 flex items-center gap-2 rounded-6 bg-surface-amber-2 py-1 pl-3 pr-1 text-sm text-ink-amber-8"
      >
        <span class="flex-1">Casi no sale. Mejor probar otra cosa.</span>
        <button
          type="button"
          class="press min-h-11 flex-none rounded-5 bg-surface-base px-4 text-base font-semibold text-ink-gray-9"
          @click="emit('cambiar', j)"
        >
          Cambiar
        </button>
      </div>
    </article>

    <template v-if="terminadas.length">
      <h2 class="mt-3 text-sm font-medium text-ink-gray-6">Ya terminaron</h2>
      <button
        v-for="j in terminadas"
        :key="j.name"
        type="button"
        class="state-layer flex min-h-14 items-center gap-3 rounded-6 px-3 py-2 text-left"
        @click="emit('abrir', j)"
      >
        <span class="min-w-0 flex-1">
          <span class="block text-base leading-snug">{{ j.titulo }}</span>
          <span class="num block text-sm text-ink-gray-6"
            >{{ cuantas(j.vendidas || 0) }} de {{ j.tope || j.piezas }}.
            {{ j.motivo_fin }}</span
          >
        </span>
        <span class="num flex-none text-base font-semibold">{{
          pesos(j.regresado, moneda)
        }}</span>
      </button>
    </template>
  </div>
</template>

<script setup>
import { avance, comoVa, cuantas, pesos } from '@/utils/parado'

defineProps({
  filas: { type: Array, default: () => [] },
  terminadas: { type: Array, default: () => [] },
  moneda: { type: String, default: '' },
  puede: { type: Boolean, default: false },
})
const emit = defineEmits(['abrir', 'cambiar'])
</script>
