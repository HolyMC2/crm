<template>
  <!-- The end of the queue (or of a kind, or of a request): what was done, in
       how long, what it adds, and what is next. -->
  <section
    class="absolute inset-0 flex flex-col justify-center gap-4 overflow-y-auto"
    data-tandas-fin
  >
    <h2 class="title-face text-4xl font-semibold leading-tight text-ink-gray-9">
      <template v-if="hechos"
        ><span class="num">{{ cuantos(hechos, 'precio') }}</span>
        <template v-if="tiempo">
          en <span class="num">{{ tiempo }}</span></template
        ></template
      >
      <template v-else>{{
        quedan ? 'Aquí ya no hay' : 'Tus precios están al día'
      }}</template>
    </h2>
    <p
      v-if="mas"
      class="text-lg text-[var(--muelle-on-surface-variant)]"
      data-tandas-mas-al-mes
    >
      <b class="num text-ink-gray-9">{{ dinero(mas) }}</b> más al mes, si vendes
      lo mismo que el mes pasado.
    </p>
    <p
      v-if="record"
      class="text-lg text-[var(--muelle-on-surface-variant)]"
      data-tandas-record
    >
      <template v-if="hechos > record">Tu mejor día hasta hoy.</template>
      <template v-else
        >Tu mejor día: <b class="num text-ink-gray-9">{{ record }}</b
        >.</template
      >
    </p>
    <div class="flex flex-wrap gap-2">
      <button
        v-if="quedan"
        type="button"
        class="press min-h-13 rounded-full bg-[var(--muelle-accent)] px-6 font-semibold text-[var(--muelle-accent-ink)]"
        data-tandas-seguir
        @click="$emit('seguir')"
      >
        Seguir con {{ cuantos(quedan) }}
      </button>
      <button
        type="button"
        class="press min-h-13 rounded-full bg-[var(--muelle-secondary-container)] px-6 font-semibold text-[var(--muelle-on-secondary-container)]"
        @click="$emit('tabla')"
      >
        Ver la tabla
      </button>
    </div>
  </section>
</template>
<script setup>
import { cuantos, pesos } from '@/utils/tandas'

const props = defineProps({
  hechos: { type: Number, default: 0 },
  tiempo: { type: String, default: '' },
  mas: { type: Number, default: 0 },
  record: { type: Number, default: 0 },
  quedan: { type: Number, default: 0 },
  moneda: { type: String, default: '' },
})
defineEmits(['seguir', 'tabla'])
const dinero = (valor) => pesos(valor, props.moneda)
</script>
