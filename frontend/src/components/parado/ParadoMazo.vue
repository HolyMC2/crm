<template>
  <!-- The deck: the card on top follows the finger, the next one waits under
       it. Right starts the play, left puts it aside; the buttons and the keys
       do the same. A price under the cost asks for its own second tap. -->
  <div class="flex min-h-0 flex-1 flex-col">
    <div class="relative isolate mx-4 min-h-0 flex-1 sm:mx-0" data-parado-mazo>
      <div
        v-for="(j, i) in dos"
        :key="j.clave"
        class="absolute inset-0 will-change-transform"
        :class="i ? '' : 'touch-pan-y'"
        :inert="i > 0"
        :style="estilo(i)"
        v-on="i === 0 ? swipe.handlers : {}"
      >
        <!-- the one waiting shows only its shape until the first one moves -->
        <ParadoCarta
          :class="i > 0 && quieta && '[&>*]:invisible'"
          :j="j"
          :cambios="mesa.cambiosDe(j)"
          :moneda="moneda"
          :fin="fin"
          :hint="i === 0 ? swipe.state.hint : ''"
          :progress="swipe.state.progress"
          @cambia="(nuevos) => mesa.cambia(j, nuevos)"
          @escribir="abreTeclado(j)"
        />
      </div>
      <div
        v-if="!dos.length"
        class="flex h-full flex-col justify-center gap-4"
        role="status"
        data-parado-fin
      >
        <h2 class="title-face text-3xl font-bold leading-none text-ink-gray-9">
          {{ fin1 }}
        </h2>
        <p class="text-lg text-ink-gray-7">{{ fin2 }}</p>
        <button
          v-if="mesa.cola.value.length"
          type="button"
          class="press min-h-12 self-start rounded-full bg-surface-gray-3 px-6 text-base font-semibold"
          @click="mesa.verTodas()"
        >
          Ver todas
        </button>
      </div>
    </div>

    <div class="flex flex-none items-center gap-2.5 px-4 pb-2 pt-3 sm:px-0">
      <button
        type="button"
        class="press flex size-14 flex-none items-center justify-center rounded-full bg-surface-red-2 text-ink-red-8 disabled:opacity-40"
        :disabled="!arriba"
        aria-label="Saltar por ahora"
        title="Saltar por ahora"
        aria-keyshortcuts="ArrowLeft"
        data-parado-saltar
        @click="swipe.fly('left')"
      >
        <span class="lucide-x size-6" aria-hidden="true" />
      </button>
      <button
        type="button"
        class="press flex size-12 flex-none items-center justify-center rounded-full bg-surface-gray-2 text-ink-gray-9 disabled:opacity-40"
        :disabled="!mesa.ultima.value"
        aria-label="Deshacer la última"
        title="Deshacer la última"
        aria-keyshortcuts="z"
        data-parado-deshacer
        @click="mesa.deshacer()"
      >
        <span class="lucide-undo-2 size-5" aria-hidden="true" />
      </button>
      <button
        type="button"
        class="press flex min-h-14 flex-1 items-center justify-center gap-2 rounded-full px-4 py-2 text-lg font-semibold leading-tight disabled:opacity-40"
        :class="
          pierde
            ? 'bg-surface-red-7 text-ink-base'
            : 'bg-[var(--muelle-accent)] text-[var(--muelle-accent-ink)]'
        "
        :disabled="!arriba || !cuenta.piezas || sinSumar"
        aria-keyshortcuts="ArrowRight"
        data-parado-aceptar
        @click="acepta"
      >
        <span
          v-if="!pierde"
          class="lucide-check size-5 flex-none"
          aria-hidden="true"
        />
        <span class="num">{{ boton }}</span>
      </button>
    </div>

    <BottomSheet
      v-model:open="teclado"
      title="Precio para todos"
      @closed="precio = ''"
    >
      <form class="grid gap-3" @submit.prevent="ponPrecio">
        <Field
          v-model="precio"
          type="money"
          :currency="moneda"
          label="Precio de cada pieza"
          data-autofocus
          data-parado-escribe
        />
        <p v-if="avisoPrecio" class="num text-sm text-ink-red-7">
          {{ avisoPrecio }}
        </p>
      </form>
      <template #actions>
        <Button variant="ghost" label="Cancelar" @click="teclado = false" />
        <Button
          variant="solid"
          label="Usar este precio"
          :disabled="!(Number(precio) > 0)"
          data-dialog-submit
          @click="ponPrecio"
        />
      </template>
    </BottomSheet>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import ParadoCarta from './ParadoCarta.vue'
import { BottomSheet, Button, Field } from '@/components/ui'
import { useSwipeDeck } from '@/components/ui/swipe.js'
import { conPrecio, cuentas, pesos, sinCambios, todosA } from '@/utils/parado'

const props = defineProps({
  mesa: { type: Object, required: true },
  moneda: { type: String, default: '' },
  fin: { type: Object, default: () => ({}) },
})
const emit = defineEmits(['decidida'])

const dos = computed(() => props.mesa.visibles.value.slice(0, 2))
const arriba = computed(() => dos.value[0])
const cambios = computed(() =>
  arriba.value ? props.mesa.cambiosDe(arriba.value) : sinCambios(),
)
const cuenta = computed(() =>
  arriba.value
    ? cuentas(arriba.value, cambios.value)
    : { piezas: 0, pierde: 0 },
)
const pierde = computed(() => cuenta.value.pierde > 0)
const sinSumar = computed(() => pierde.value && !cuenta.value.completa)
const aceptada = computed(
  () => pierde.value && cambios.value.pierde >= cuenta.value.pierde,
)
const boton = computed(() => {
  if (!arriba.value) return 'Listo'
  if (!pierde.value) return arriba.value.accion
  if (!cuenta.value.completa) return 'Sumando lo que pierdes…'
  const cuanto = pesos(cuenta.value.pierde, props.moneda)
  return aceptada.value ? `Sí, perder ${cuanto}` : `Pierdes hasta ${cuanto}`
})

const swipe = useSwipeDeck({
  allowed: () =>
    arriba.value
      ? {
          left: 'fly',
          right: sinSumar.value
            ? ''
            : pierde.value && !aceptada.value
              ? 'open'
              : 'fly',
        }
      : {},
  lock: () => 'x',
  onCommit: (dir) => (dir === 'right' ? decide() : salta()),
})
const quieta = computed(() => !swipe.state.dragging && !swipe.state.flying)
const estilo = (i) =>
  i === 0
    ? { ...swipe.style.value, zIndex: 2 }
    : { ...swipe.nextStyle.value, zIndex: 1 }

/** The first tap under the cost says how much; the second one means it. */
function pideDosToques() {
  if (sinSumar.value) return true
  if (!pierde.value || aceptada.value) return false
  props.mesa.cambia(arriba.value, {
    ...cambios.value,
    pierde: cuenta.value.pierde,
  })
  return true
}
function acepta() {
  if (!pideDosToques()) swipe.fly('right')
}
function decide() {
  const j = arriba.value
  if (!j || pideDosToques()) return
  const parado = cuenta.value.parado
  emit('decidida', { j, parado, hecha: props.mesa.aceptar(j) })
}
function salta() {
  if (arriba.value) props.mesa.saltar(arriba.value)
}

watch(
  dos,
  (vistas) => {
    for (const j of vistas) props.mesa.completar(j)
  },
  { immediate: true },
)

const teclado = ref(false)
const precio = ref('')
const avisoPrecio = computed(() => {
  const p = Number(precio.value)
  if (!arriba.value || !(p > 0)) return ''
  const c = cuentas(arriba.value, todosA(arriba.value, cambios.value, p))
  return c.pierde
    ? `A ese precio pierdes hasta ${pesos(c.pierde, props.moneda)}.`
    : ''
})
function abreTeclado(j) {
  if (conPrecio(j)) teclado.value = true
}
function ponPrecio() {
  const p = Number(precio.value)
  if (!(p > 0) || !arriba.value) return
  props.mesa.cambia(arriba.value, todosA(arriba.value, cambios.value, p))
  teclado.value = false
}

const fin1 = computed(() =>
  props.mesa.cola.value.length ? 'Nada más aquí' : 'No queda nada por decidir',
)
const fin2 = computed(() => {
  const juego = props.mesa.tablero.value?.en_juego
  return juego
    ? `${pesos(juego, props.moneda)} que estaban parados ya se están moviendo.`
    : 'Lo que se vaya parando aparece aquí solo.'
})

function tecla(event) {
  if (teclado.value || document.querySelector('[role="dialog"]')) return
  if (event.target?.closest?.('input, textarea, [contenteditable]')) return
  if (event.metaKey || event.ctrlKey || event.altKey) return
  if (event.key === 'ArrowRight') acepta()
  else if (event.key === 'ArrowLeft') swipe.fly('left')
  else if (event.key === 'z' || event.key === 'Z') props.mesa.deshacer()
  else return
  event.preventDefault()
}
onMounted(() => window.addEventListener('keydown', tecla))
onBeforeUnmount(() => window.removeEventListener('keydown', tecla))
</script>
