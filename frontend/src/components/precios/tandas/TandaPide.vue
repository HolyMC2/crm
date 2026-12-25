<template>
  <!-- One field for requests and questions. Its answer is batches in the same
       cards; what was understood shows as chips (TandaEntendido). -->
  <div>
    <div
      v-if="ayuda && ejemplos.length"
      class="flex flex-wrap gap-x-2 px-4"
      data-tandas-ejemplos
    >
      <!-- mousedown would take the focus, and the row with it, before the click -->
      <button
        v-for="ejemplo in ejemplos"
        :key="ejemplo"
        type="button"
        :class="chipClass(false)"
        class="!whitespace-normal text-left"
        @mousedown.prevent
        @click="mandar(ejemplo)"
      >
        {{ ejemplo }}
      </button>
    </div>
    <form
      class="mx-4 flex items-center gap-1.5 rounded-7 bg-[var(--muelle-surface-container-highest)] py-0.5 pl-3.5 pr-1 focus-within:ring-2 focus-within:ring-[var(--muelle-accent)]"
      data-tandas-pide
      @submit.prevent="mandar(texto)"
    >
      <span
        class="size-4.5 flex-none text-[var(--muelle-on-surface-variant)]"
        :class="
          leyendo
            ? 'lucide-loader-circle animate-spin motion-reduce:animate-none'
            : 'lucide-sparkles'
        "
        aria-hidden="true"
      />
      <input
        ref="campo"
        v-model="texto"
        type="text"
        enterkeyhint="send"
        autocomplete="off"
        maxlength="400"
        class="min-h-12 min-w-0 flex-1 border-0 bg-transparent p-0 text-base text-ink-gray-9 placeholder:text-[var(--muelle-on-surface-variant)] focus:ring-0"
        aria-label="Pide o pregunta sobre tus precios"
        aria-keyshortcuts="/"
        :placeholder="ejemplos[0] || 'Pide o pregunta'"
        data-tandas-campo
        @focus="enfocado = true"
        @blur="enfocado = false"
        @keydown.esc.stop="$event.target.blur()"
      />
      <button
        type="submit"
        class="press grid size-11 flex-none place-items-center rounded-full bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)]"
        aria-label="Pedir"
        title="Pedir"
      >
        <span class="lucide-arrow-up size-5" aria-hidden="true" />
      </button>
    </form>
  </div>
</template>
<script setup>
import { computed, ref } from 'vue'
import { chipClass } from '@/components/ui'

const props = defineProps({
  ejemplos: { type: Array, default: () => [] },
  leyendo: { type: Boolean, default: false },
})
const emit = defineEmits(['pedir'])
const texto = ref('')
const campo = ref(null)
const enfocado = ref(false)
const ayuda = computed(() => enfocado.value && !texto.value.trim())
function mandar(que) {
  const dicho = String(que || '').trim()
  if (!dicho || props.leyendo) return
  texto.value = ''
  campo.value?.blur()
  emit('pedir', dicho)
}
function enfocar(dicho = '') {
  if (dicho) texto.value = dicho
  campo.value?.focus()
}
defineExpose({ enfocar })
</script>
