<template>
  <!-- What was understood, one chip per piece: a tap changes it, its ✕ takes
       it off, and the batches follow. One line says how many. -->
  <section
    class="px-4"
    :aria-label="pedido.entendido ? 'Lo que entendí' : undefined"
    data-tandas-entendido
  >
    <template v-if="pedido.entendido">
      <div class="flex items-center gap-2">
        <p
          class="min-w-0 flex-1 text-[0.9375rem] text-ink-gray-9"
          role="status"
          data-tandas-dice
        >
          {{ pedido.dice }}
          <span
            v-for="fila in pedido.fuera || []"
            :key="fila.por"
            class="text-[var(--muelle-on-surface-variant)]"
          >
            {{ fila.por }}: {{ fila.n }}.</span
          >
        </p>
        <button
          type="button"
          class="press min-h-11 flex-none rounded-full px-3 text-sm font-medium text-ink-gray-9"
          data-tandas-salir
          @click="$emit('salir')"
        >
          Ver todo
        </button>
      </div>
      <div
        class="flex gap-x-2 overflow-x-auto [scrollbar-width:none] sm:flex-wrap"
      >
        <span
          v-for="ficha in pedido.fichas"
          :key="ficha.clave"
          :class="chipClass(true)"
          class="!pr-0.5"
          :data-ficha="ficha.clave"
        >
          <button
            type="button"
            class="min-h-8"
            :aria-label="`Cambiar: ${ficha.dice}`"
            @click="$emit('cambiar', ficha)"
          >
            {{ ficha.dice }}
          </button>
          <button
            v-if="ficha.clave !== 'regla' || ficha.cuanto !== null"
            type="button"
            class="relative grid size-7 place-items-center rounded-full"
            :aria-label="`Quitar: ${ficha.dice}`"
            @click="$emit('quitar', ficha)"
          >
            <span class="lucide-x size-3.5" aria-hidden="true" />
          </button>
        </span>
        <!-- «sube las fundas»: how much is one tap -->
        <template v-if="pedido.falta">
          <button
            v-for="valor in [5, 10, 15]"
            :key="valor"
            type="button"
            :class="chipClass(false)"
            :data-cuanto="valor"
            @click="
              $emit('regla', {
                regla: 'porcentaje',
                valor: pedido.falta === 'baja' ? -valor : valor,
              })
            "
          >
            {{ pedido.falta === 'baja' ? 'Baja' : 'Sube' }} {{ valor }} %
          </button>
        </template>
      </div>
    </template>
    <div v-else class="flex items-start gap-2" role="status">
      <div class="min-w-0 flex-1">
        <p class="text-[0.9375rem] text-ink-gray-9" data-tandas-dice>
          {{ pedido.dice }}
        </p>
        <div class="flex flex-wrap gap-x-2">
          <button
            v-for="ejemplo in pedido.ejemplos || []"
            :key="ejemplo"
            type="button"
            :class="chipClass(false)"
            class="!whitespace-normal text-left"
            @click="$emit('pedir', ejemplo)"
          >
            {{ ejemplo }}
          </button>
        </div>
      </div>
      <button
        type="button"
        class="press grid size-11 flex-none place-items-center rounded-full"
        aria-label="Cerrar"
        @click="$emit('salir')"
      >
        <span class="lucide-x size-5" aria-hidden="true" />
      </button>
    </div>
  </section>
</template>
<script setup>
import { chipClass } from '@/components/ui'

defineProps({
  /** The server's answer to a request (precios_tandas.pedir). */
  pedido: { type: Object, required: true },
})
defineEmits(['salir', 'cambiar', 'quitar', 'regla', 'pedir'])
</script>
