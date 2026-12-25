<template>
  <!-- A number pad over the card: a price for one product or for the whole
       batch. What it leaves shows as it is typed; the shop's own ending is one
       key. A desk types on its keyboard and sees the same. -->
  <Transition name="tanda-teclado">
    <section
      v-if="abierto"
      ref="panel"
      class="tanda-teclado"
      role="dialog"
      :aria-label="`Precio de ${titulo}`"
      tabindex="-1"
      data-tanda-teclado
    >
      <div class="flex items-baseline gap-3 px-1 pb-2.5">
        <b class="num tanda-escrito" aria-live="polite" data-tanda-escrito>{{
          valor ? dinero(valor) : '$0'
        }}</b>
        <span
          class="min-w-0 flex-1 text-right text-sm text-[var(--muelle-on-surface-variant)]"
        >
          <span class="line-clamp-2">{{ titulo }}</span>
          <span v-if="deja_" class="num block" data-tanda-deja>{{
            deja_
          }}</span>
        </span>
      </div>
      <div class="tanda-teclas">
        <button
          v-for="tecla in teclas"
          :key="tecla.clave"
          type="button"
          class="press"
          :class="tecla.clase"
          :disabled="tecla.clave === 'ok' && !valor"
          :aria-label="tecla.nombre"
          :data-tecla="tecla.clave"
          @click="tocar(tecla.clave)"
        >
          <span
            v-if="tecla.icono"
            :class="[tecla.icono, 'size-6']"
            aria-hidden="true"
          />
          <template v-else>{{ tecla.dice }}</template>
        </button>
      </div>
    </section>
  </Transition>
</template>
<script setup>
import { computed, nextTick, ref, watch } from 'vue'
import { deja, pesos, redondo, terminar } from '@/utils/tandas'

const props = defineProps({
  abierto: { type: Boolean, default: false },
  titulo: { type: String, default: '' },
  /** The price before typing: the ending key works on it too. */
  antes: { type: Number, default: null },
  costo: { type: Number, default: null },
  iva: { type: Number, default: 0 },
  final: { type: Object, required: true },
  moneda: { type: String, default: '' },
  /** Offer «Igual a todos» (one product of several). */
  varios: { type: Boolean, default: false },
  /** What was typed on a keyboard before the pad opened. */
  empieza: { type: String, default: '' },
})
const emit = defineEmits(['listo', 'todos', 'cerrar'])

const escrito = ref('')
const panel = ref(null)
const dinero = (valor) => pesos(valor, props.moneda)
const valor = computed(() =>
  escrito.value ? Number(escrito.value) || 0 : props.antes || 0,
)
const deja_ = computed(() => {
  const d = deja(valor.value, props.costo, props.iva)
  if (!d) return ''
  return d.gana < 0
    ? `Pierdes ${redondo(-d.gana, props.moneda)}`
    : `Ganas ${redondo(d.gana, props.moneda)}, ${Math.round(d.pct)} %`
})
const cola = computed(
  () =>
    ({ 9: '…9', 0: '…0', 5: '…5', '.90': '.90', '.99': '.99' })[
      props.final.clave
    ] || '',
)
const conCentavos = computed(
  () =>
    props.final.decimales > 0 &&
    ['.90', '.99', 'libre'].includes(props.final.clave),
)
const numero = (n) => ({ clave: n, dice: n, nombre: n, clase: 'tecla' })
const teclas = computed(() => {
  const chicas = [
    conCentavos.value && {
      clave: '.',
      dice: '.',
      nombre: 'Punto',
      clase: 'tecla',
    },
    cola.value && {
      clave: 'cola',
      dice: cola.value,
      nombre: `Que termine en ${cola.value.replace('…', '')}`,
      clase: 'tecla tecla-suave',
    },
  ].filter(Boolean)
  const todos = props.varios
    ? {
        clave: 'todos',
        dice: chicas.length > 1 ? 'A todos' : 'Igual a todos',
        nombre: 'Poner este precio a todos los de la tanda',
        clase: `tecla tecla-suave ${['tecla-3', 'tecla-2', ''][chicas.length]}`,
      }
    : null
  return [
    ...['1', '2', '3'].map(numero),
    {
      clave: 'borrar',
      icono: 'lucide-delete',
      nombre: 'Borrar',
      clase: 'tecla tecla-suave',
    },
    ...['4', '5', '6'].map(numero),
    {
      clave: 'ok',
      icono: 'lucide-check',
      nombre: 'Poner este precio',
      clase: 'tecla tecla-ok',
    },
    ...['7', '8', '9'].map(numero),
    ...chicas.slice(0, 1),
    {
      ...numero('0'),
      clase: `tecla ${todos ? '' : ['tecla-4', 'tecla-3', 'tecla-2'][chicas.length]}`,
    },
    ...chicas.slice(1),
    todos,
  ].filter(Boolean)
})

function tocar(clave) {
  if (/^\d$/.test(clave)) escrito.value = (escrito.value + clave).slice(0, 9)
  else if (clave === '.') {
    if (!escrito.value.includes('.')) escrito.value = `${escrito.value || '0'}.`
  } else if (clave === 'borrar') escrito.value = escrito.value.slice(0, -1)
  else if (clave === 'cola')
    escrito.value = String(terminar(valor.value, props.final) || '')
  else if (!valor.value) return
  else if (clave === 'ok') emit('listo', valor.value)
  else if (clave === 'todos') emit('todos', valor.value)
}
/** A key of the page's keyboard; true when the pad took it. */
function tecla(event) {
  if (/^\d$/.test(event.key)) tocar(event.key)
  else if (event.key === '.' || event.key === ',') tocar('.')
  else if (event.key === 'Backspace') tocar('borrar')
  else if (event.key === 'Enter') tocar('ok')
  else if (event.key === 'Escape') emit('cerrar')
  else return false
  return true
}
watch(
  () => props.abierto,
  async (abierto) => {
    if (!abierto) return
    escrito.value = props.empieza
    await nextTick()
    panel.value?.focus({ preventScroll: true })
  },
)
defineExpose({ tecla, tocar })
</script>
<style scoped>
.tanda-teclado {
  position: absolute;
  inset: auto 0 0;
  z-index: 40;
  max-height: 100%;
  overflow-y: auto;
  border-radius: var(--muelle-shape-2xl) var(--muelle-shape-2xl) 0 0;
  background: var(--muelle-surface-container);
  padding: 0.875rem 1rem max(1rem, env(safe-area-inset-bottom));
  color: var(--ink-gray-9);
  box-shadow: 0 -8px 32px rgb(0 0 0 / 0.14);
  outline: 0;
}
/* A desk types on its keyboard: the pad only shows it, out of the table's way. */
@media (min-width: 640px) {
  .tanda-teclado {
    inset: auto 1.25rem 0 auto;
    width: 22rem;
  }
}
.tanda-escrito {
  font-size: min(2.25rem, 11vw);
  line-height: 1.1;
  font-weight: 700;
  letter-spacing: -0.02em;
}
.tanda-teclas {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 0.5rem;
}
.tecla {
  display: grid;
  min-height: 3.25rem;
  place-items: center;
  border-radius: var(--muelle-shape-lg);
  background: var(--surface-base);
  font-size: 1.3125rem;
  font-weight: 550;
}
.tecla-suave {
  background: var(--muelle-surface-container-highest);
  font-size: 1rem;
}
.tecla-ok {
  grid-row: span 2;
  background: var(--muelle-accent);
  color: var(--muelle-accent-ink);
}
.tecla-ok:disabled {
  background: var(--muelle-surface-container-highest);
  color: var(--muelle-on-surface-variant);
}
.tecla-2 {
  grid-column: span 2;
}
.tecla-3 {
  grid-column: span 3;
}
.tecla-4 {
  grid-column: span 4;
}
.tanda-teclado-enter-active,
.tanda-teclado-leave-active {
  transition: transform 0.22s cubic-bezier(0.2, 0.8, 0.2, 1);
}
.tanda-teclado-leave-active {
  pointer-events: none;
}
.tanda-teclado-enter-from,
.tanda-teclado-leave-to {
  transform: translateY(105%);
}
@media (prefers-reduced-motion: reduce) {
  .tanda-teclado-enter-active,
  .tanda-teclado-leave-active {
    transition: opacity 0.12s linear;
  }
  .tanda-teclado-enter-from,
  .tanda-teclado-leave-to {
    transform: none;
    opacity: 0;
  }
}
</style>
