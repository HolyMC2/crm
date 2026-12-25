<template>
  <!-- One batch: what it is and why, one big price with − and +, what it
       leaves, four likely prices and its products, each with its own. Only
       the head moves with the finger; the list scrolls. On a desk (`ancha`)
       the products read as a table. The card decides nothing: it says what the
       person touched. -->
  <article
    ref="root"
    class="tanda"
    :class="{ 'tanda-ancha': ancha }"
    :aria-label="tanda.titulo"
    data-tanda
    :data-tanda-id="tanda.id"
  >
    <div class="tanda-cabeza" data-tanda-cabeza>
      <p
        class="flex gap-x-3 text-sm text-[var(--muelle-on-surface-variant)] large-text:block"
      >
        <span class="flex-none">{{ tanda.de }}</span>
        <span
          class="min-w-0 flex-1 text-right large-text:block large-text:text-left"
          data-tanda-por
          >{{ tanda.por }}</span
        >
      </p>
      <h2 class="tanda-titulo" data-tanda-titulo>
        {{ tanda.titulo
        }}<span
          v-if="tanda.para"
          class="font-normal text-[var(--muelle-on-surface-variant)]"
        >
          {{ tanda.para }}</span
        >
      </h2>

      <template v-if="!tanda.lista">
        <div class="skel h-24 rounded-6" aria-hidden="true" />
      </template>
      <!-- each product has its own price: no big one speaks for them -->
      <p v-else-if="tanda.variada" class="tanda-rango num" data-tanda-rango>
        {{ dinero(numeros.desde) }}
        <span class="tanda-a">a</span> {{ dinero(numeros.hasta) }}
      </p>
      <template v-else>
        <div class="tanda-mueve">
          <button
            type="button"
            class="tanda-paso press"
            :disabled="!numeros.precio"
            :aria-label="`Bajar a ${dinero(bajo)}`"
            data-tanda-baja
            @click="$emit('precio', bajo)"
          >
            <span class="lucide-minus size-6" aria-hidden="true" />
          </button>
          <button
            type="button"
            class="tanda-precio"
            :aria-label="
              numeros.precio
                ? `Precio ${dinero(numeros.precio)}. Escribir otro`
                : 'Escribir el precio'
            "
            data-tanda-precio
            @click="$emit('escribir', null)"
          >
            <b class="num" :class="{ 'tanda-falta': !numeros.precio }">{{
              numeros.precio ? dinero(numeros.precio) : '¿Cuánto?'
            }}</b>
            <small>
              <template v-if="numeros.hoy && numeros.hoy !== numeros.precio"
                >antes <s class="num">{{ dinero(numeros.hoy) }}</s
                ><template v-if="numeros.costo">, </template></template
              >
              <template v-if="numeros.costo">
                {{ tanda.n > 1 ? 'cuestan' : 'cuesta' }}
                <span class="num">{{ redondo_(numeros.costo) }}</span></template
              >
            </small>
          </button>
          <button
            type="button"
            class="tanda-paso press"
            :disabled="!numeros.precio"
            :aria-label="`Subir a ${dinero(alto)}`"
            data-tanda-sube
            @click="$emit('precio', alto)"
          >
            <span class="lucide-plus size-6" aria-hidden="true" />
          </button>
        </div>
        <template v-if="numeros.pct !== null">
          <div
            class="tanda-barra"
            :data-tono="numeros.pct < 15 ? 'mal' : 'bien'"
            aria-hidden="true"
          >
            <i :style="{ transform: `scaleX(${ancho})` }" />
          </div>
          <p class="tanda-gana" data-tanda-gana>
            <span>
              {{ numeros.gana < 0 ? 'Pierdes' : 'Ganas' }}
              <b class="num">{{ redondo_(Math.abs(numeros.gana)) }}</b>
              <template v-if="tanda.n > 1"> en cada uno</template></span
            >
            <!-- under zero the share says nothing: the loss is said in money -->
            <b v-if="numeros.pct >= 0" class="num"
              >{{ Math.round(numeros.pct) }} %</b
            >
          </p>
        </template>
        <div
          v-if="opciones.length"
          class="tanda-opciones"
          role="group"
          aria-label="Precios probables"
        >
          <button
            v-for="(precio, i) in opciones"
            :key="precio"
            type="button"
            class="tanda-opcion num press"
            :aria-pressed="precio === numeros.precio ? 'true' : 'false'"
            :aria-keyshortcuts="String(i + 1)"
            :data-tanda-opcion="precio"
            @click="$emit('precio', precio)"
          >
            {{ dinero(precio) }}
          </button>
        </div>
      </template>
    </div>

    <div
      v-if="ancha && tanda.lista"
      class="tanda-fila tanda-encabezado"
      aria-hidden="true"
    >
      <span>Producto</span>
      <span class="text-right">{{ conCosto ? 'Cuesta' : '' }}</span>
      <span class="text-right">Hoy</span>
      <span class="text-right">Nuevo</span>
      <span class="text-right">{{ conCosto ? 'Ganas' : '' }}</span>
      <span />
    </div>
    <ul
      ref="lista"
      class="tanda-lista"
      data-no-swipe
      :aria-label="`Productos de ${tanda.titulo}`"
      @scroll.passive="crecer"
    >
      <li
        v-for="linea in a_la_vista"
        :key="linea.codigo"
        class="tanda-fila"
        :class="{ 'tanda-rara': tono(linea), 'tanda-fuera': linea.fuera }"
        :data-tanda-linea="linea.codigo"
      >
        <span class="tanda-nombre">
          {{ cortos.get(linea.codigo) || linea.nombre }}
          <small v-if="debajo(linea)">{{ debajo(linea) }}</small>
        </span>
        <template v-if="ancha">
          <span class="num text-right">{{
            linea.costo ? redondo_(linea.costo) : ''
          }}</span>
          <span class="num text-right">{{
            linea.hoy ? dinero(linea.hoy) : '—'
          }}</span>
        </template>
        <button
          type="button"
          class="tanda-suyo num press"
          :disabled="linea.fuera"
          :aria-label="`${linea.nombre}, ${linea.precio ? dinero(linea.precio) : 'sin precio'}. Cambiar`"
          data-tanda-suyo
          @click="$emit('escribir', linea)"
        >
          {{ linea.precio ? dinero(linea.precio) : '¿Cuánto?' }}
        </button>
        <span v-if="ancha" class="num text-right">{{ queda(linea) }}</span>
        <button
          type="button"
          class="tanda-quita press"
          :aria-label="
            linea.fuera ? `Regresar ${linea.nombre}` : `Quitar ${linea.nombre}`
          "
          :title="linea.fuera ? 'Regresar' : 'Quitar de esta tanda'"
          data-tanda-quita
          @click="$emit('sacar', linea)"
        >
          <span
            :class="linea.fuera ? 'lucide-undo-2' : 'lucide-x'"
            class="size-5"
            aria-hidden="true"
          />
        </button>
      </li>
    </ul>
    <!-- how far a drag is into its decision; painted by the deck, not by Vue -->
    <div ref="tinte" class="tanda-tinte" aria-hidden="true" />
    <span ref="sello" class="tanda-sello" aria-hidden="true" />
  </article>
</template>
<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { cara, deja, mover, pesos, redondo, sinRepetir } from '@/utils/tandas'

const props = defineProps({
  tanda: { type: Object, required: true },
  final: { type: Object, required: true },
  moneda: { type: String, default: '' },
  iva: { type: Number, default: 0 },
  /** The table of a desk, not the rows of a phone. */
  ancha: { type: Boolean, default: false },
  /** The one behind the top draws only what will show. */
  detras: { type: Boolean, default: false },
})
defineEmits(['precio', 'escribir', 'sacar'])

const root = ref(null)
const lista = ref(null)
const tinte = ref(null)
const sello = ref(null)
const dinero = (valor) => pesos(valor, props.moneda)
const redondo_ = (valor) => redondo(valor, props.moneda)
const numeros = computed(() => cara(props.tanda, props.iva))
const cortos = computed(() => {
  const nombres = sinRepetir(props.tanda.lineas.map((linea) => linea.nombre))
  return new Map(props.tanda.lineas.map((l, i) => [l.codigo, nombres[i]]))
})
// a cost out of place is said with its numbers: that purchase is what to look at
const porque = computed(() => {
  const { normal, lineas, por } = props.tanda
  const costo = lineas[0]?.costo
  return normal && lineas.length === 1 && costo
    ? `Costó ${redondo_(costo)}; las demás, ${redondo_(normal)}`
    : por
})
const conCosto = computed(() => props.tanda.lineas.some((l) => l.costo))
const bajo = computed(() => mover(numeros.value.precio, -1, props.final))
const alto = computed(() => mover(numeros.value.precio, 1, props.final))
const ancho = computed(() =>
  Math.max(0.02, Math.min(1, (numeros.value.pct || 0) / 100)),
)
// The four stay where they are while the price moves, so a second tap lands on
// the same one; a price past them keeps them as they came.
const opciones = computed(() => props.tanda.opciones || [])

// A batch of two hundred draws what is seen and the rest as it scrolls.
const PRIMERAS = 8
const MAS = 30
const cuantas = ref(PRIMERAS)
const a_la_vista = computed(() => props.tanda.lineas.slice(0, cuantas.value))
// the ones under the fold come once the card has settled on top
let llega = 0
watch(
  () => props.detras,
  (atras) => {
    clearTimeout(llega)
    if (!atras) llega = setTimeout(() => (cuantas.value += MAS), 400)
  },
  { immediate: true },
)
onBeforeUnmount(() => clearTimeout(llega))
function crecer(event) {
  const el = event.currentTarget
  if (cuantas.value >= props.tanda.lineas.length) return
  if (el.scrollHeight - el.scrollTop - el.clientHeight < 600)
    cuantas.value += MAS
}

const tono = (linea) => !linea.fuera && Boolean(linea.raro || linea.motivo)
function debajo(linea) {
  if (linea.fuera) return 'Fuera de esta tanda'
  const partes = [linea.motivo || linea.raro].filter(Boolean)
  if (!props.ancha) {
    const suyo = []
    if (linea.costo) suyo.push(`Cuesta ${redondo_(linea.costo)}`)
    if (linea.hoy) suyo.push(`hoy ${dinero(linea.hoy)}`)
    if (suyo.length) {
      const dicho = suyo.join(', ')
      partes.push(dicho[0].toUpperCase() + dicho.slice(1))
    }
  }
  return [...partes, ...(linea.avisos || [])].join('. ')
}
function queda(linea) {
  const d = deja(linea.precio, linea.costo, props.iva)
  if (!d) return ''
  return d.pct >= 0 ? `${Math.round(d.pct)} %` : 'Pierdes'
}
defineExpose({ root, tinte, sello, lista })
</script>
<style scoped>
.tanda {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border-radius: var(--muelle-shape-2xl);
  background: var(--muelle-surface-container-low);
  color: var(--ink-gray-9);
  box-shadow: var(--elevation-md);
  will-change: transform;
}
.tanda-cabeza {
  display: grid;
  flex: none;
  grid-template-columns: minmax(0, 1fr);
  gap: 0.625rem;
  padding: 1rem 1.125rem 0.625rem;
  touch-action: pan-y;
  cursor: grab;
  user-select: none;
}
.tanda-titulo {
  font-size: 1.4375rem;
  line-height: 1.15;
  font-weight: 620;
  font-stretch: 94%;
  letter-spacing: -0.01em;
  text-wrap: balance;
  overflow-wrap: anywhere;
}
.tanda-mueve {
  display: flex;
  align-items: center;
  gap: 0.625rem;
}
.tanda-paso {
  display: grid;
  width: 3.25rem;
  height: 3.25rem;
  flex: none;
  place-items: center;
  border-radius: 50%;
  background: var(--muelle-surface-container-high);
}
.tanda-precio {
  min-width: 0;
  flex: 1;
  border-radius: var(--muelle-shape-lg);
  text-align: center;
}
.tanda-precio b {
  display: block;
  font-size: min(3.375rem, 15vw);
  line-height: 1;
  font-weight: 700;
  letter-spacing: -0.03em;
}
.tanda-precio b.tanda-falta {
  font-size: min(2.25rem, 10vw);
  letter-spacing: -0.02em;
}
.tanda-precio small {
  display: block;
  min-height: 1.25rem;
  margin-top: 0.125rem;
  font-size: 0.875rem;
  color: var(--muelle-on-surface-variant);
}
.tanda-rango {
  padding: 0.25rem 0;
  font-size: min(2.5rem, 11vw);
  line-height: 1.1;
  font-weight: 700;
  letter-spacing: -0.02em;
}
.tanda-a {
  font-size: 1rem;
  font-weight: 400;
  letter-spacing: 0;
  color: var(--muelle-on-surface-variant);
}
.tanda-barra {
  height: 0.625rem;
  overflow: hidden;
  border-radius: 0.3125rem;
  background: var(--muelle-surface-container-high);
}
.tanda-barra i {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: var(--ink-green-7);
  transform-origin: 0 0;
  transition: transform 0.18s ease-out;
}
.tanda-barra[data-tono='mal'] i {
  background: var(--ink-red-7);
}
.tanda-gana {
  display: flex;
  justify-content: space-between;
  gap: 0.75rem;
  font-size: 0.875rem;
  color: var(--muelle-on-surface-variant);
}
.tanda-gana b {
  font-weight: 600;
  color: var(--ink-gray-9);
}
.tanda-opciones {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 0.5rem;
}
.tanda-opcion {
  font-size: min(1rem, 5vw);
  min-height: 2.75rem;
  border-radius: var(--muelle-shape-lg);
  background: var(--muelle-surface-container);
  font-weight: 600;
}
.tanda-opcion[aria-pressed='true'] {
  background: var(--muelle-secondary-container);
  color: var(--muelle-on-secondary-container);
}
.tanda-lista {
  min-height: 0;
  flex: 1;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 0 0.625rem 0.625rem;
}
.tanda-fila {
  display: flex;
  min-height: 3.25rem;
  align-items: center;
  gap: 0.625rem;
  border-radius: var(--muelle-shape-lg);
  padding: 0.25rem 0.25rem 0.25rem 0.5rem;
}
.tanda-nombre {
  min-width: 0;
  flex: 1;
  font-size: 0.9375rem;
  line-height: 1.2;
  overflow-wrap: anywhere;
}
.tanda-nombre small {
  display: block;
  margin-top: 0.0625rem;
  font-size: 0.8125rem;
  color: var(--muelle-on-surface-variant);
}
.tanda-suyo {
  min-width: 4.875rem;
  min-height: 2.75rem;
  flex: none;
  border-radius: var(--muelle-shape-md);
  background: var(--muelle-surface-container);
  padding: 0 0.5rem;
  text-align: center;
  font-size: 1.0625rem;
  font-weight: 620;
}
.tanda-quita {
  display: grid;
  width: 2.75rem;
  height: 2.75rem;
  flex: none;
  place-items: center;
  border-radius: 50%;
  color: var(--muelle-on-surface-variant);
}
.tanda-rara {
  margin-bottom: 0.25rem;
  background: var(--surface-amber-1);
  color: var(--ink-amber-8);
}
.tanda-rara small,
.tanda-rara .tanda-quita {
  color: inherit;
}
.tanda-rara .tanda-suyo {
  background: var(--surface-base);
  color: var(--ink-gray-9);
}
.tanda-fuera .tanda-nombre,
.tanda-fuera .tanda-suyo {
  opacity: 0.5;
}
.tanda-fuera .tanda-nombre {
  text-decoration: line-through;
}
.tanda-fuera small {
  text-decoration: none;
}
/* The desk: a table with one template for its header and its rows. */
.tanda-ancha .tanda-fila {
  display: grid;
  min-height: 2.75rem;
  grid-template-columns: minmax(0, 1fr) 5rem 5rem 6rem 4rem 2.5rem;
  gap: 0.75rem;
  padding: 0 0.25rem 0 0.75rem;
}
.tanda-ancha .tanda-encabezado {
  min-height: 2rem;
  flex: none;
  margin: 0 0.625rem;
  border-radius: 0;
  font-size: 0.8125rem;
  color: var(--muelle-on-surface-variant);
}
.tanda-ancha .tanda-suyo {
  min-height: 2.25rem;
  min-width: 0;
  text-align: right;
}
.tanda-ancha .tanda-quita {
  width: 2.25rem;
  height: 2.25rem;
}
.tanda-ancha .tanda-cabeza {
  cursor: default;
}
.tanda-tinte {
  position: absolute;
  inset: 0;
  border-radius: inherit;
  opacity: 0;
  pointer-events: none;
}
.tanda-tinte[data-dir='right'] {
  background: var(--surface-green-1);
}
.tanda-tinte[data-dir='left'] {
  background: var(--surface-red-1);
}
.tanda-sello {
  position: absolute;
  top: 1rem;
  border-radius: var(--muelle-shape-lg);
  padding: 0.5rem 1rem;
  font-size: 1.25rem;
  font-weight: 700;
  color: var(--surface-base);
  opacity: 0;
  pointer-events: none;
}
.tanda-sello[data-dir='right'] {
  left: 1.125rem;
  background: var(--ink-green-7);
}
.tanda-sello[data-dir='left'] {
  right: 1.125rem;
  background: var(--ink-red-7);
}
/* Text at 130 % and up on a phone (rem), or a phone lying down: the head alone
   fills the card, so the whole card scrolls and the price takes its own row. */
@media (max-width: 18rem), (max-height: 34rem) {
  .tanda {
    overflow-y: auto;
  }
  .tanda-lista {
    flex: none;
    overflow: visible;
  }
}
@media (max-width: 18rem) {
  .tanda-opciones {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .tanda-mueve {
    flex-wrap: wrap;
    justify-content: space-between;
  }
  .tanda-precio {
    order: -1;
    flex-basis: 100%;
  }
  .tanda-paso {
    flex: 1;
    border-radius: var(--muelle-shape-2xl);
  }
  .tanda-fila {
    flex-wrap: wrap;
  }
  .tanda-nombre {
    flex-basis: 100%;
  }
  .tanda-suyo {
    flex: 1;
  }
}
@media (prefers-reduced-motion: reduce) {
  .tanda-barra i {
    transition: none;
  }
}
</style>
