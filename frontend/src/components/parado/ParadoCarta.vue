<template>
  <!-- One play: what it does, at what price against what it cost, what it
       frees and can bring, why, for how long, and its products. The top part
       is the handle the finger drags; the rest scrolls. -->
  <article
    class="flex h-full flex-col overflow-hidden rounded-8 bg-surface-gray-1 shadow-md"
    :aria-label="j.dice"
    :data-parado-carta="j.clase"
  >
    <div class="relative grid flex-none grid-cols-1 gap-2.5 px-4 pb-2 pt-4">
      <p
        class="flex items-baseline justify-between gap-2 text-sm text-ink-gray-6"
      >
        <span>{{ j.nombre }}</span>
        <span class="num">{{ cuantas(c.piezas) }}</span>
      </p>
      <h2
        class="title-face text-balance text-xl font-semibold leading-tight text-ink-gray-9"
      >
        {{ j.dice }}
      </h2>
      <template v-if="mide">
        <div class="flex items-center gap-2">
          <button
            type="button"
            class="press flex size-12 flex-none items-center justify-center rounded-full bg-surface-gray-3 text-ink-gray-9"
            aria-label="Bajar el precio"
            title="Bajar el precio"
            data-parado-menos
            @click="cambia(mueve(j, cambios, -1, fin))"
          >
            <span class="lucide-minus size-5" aria-hidden="true" />
          </button>
          <button
            type="button"
            class="press min-w-0 flex-1 rounded-6 text-center"
            :aria-label="`${g.cifra}, ${g.dice}. Escribir otro precio`"
            data-parado-precio
            @click="emit('escribir')"
          >
            <span
              class="num block font-bold leading-none tracking-tight text-ink-gray-9"
              :class="tallaCifra"
              >{{ g.cifra }}</span
            >
            <span class="num mt-1 block text-sm text-ink-gray-6"
              >{{ g.dice
              }}<s v-if="g.antes" class="ml-1">{{ g.antes }}</s></span
            >
          </button>
          <button
            type="button"
            class="press flex size-12 flex-none items-center justify-center rounded-full bg-surface-gray-3 text-ink-gray-9"
            aria-label="Subir el precio"
            title="Subir el precio"
            data-parado-mas
            @click="cambia(mueve(j, cambios, 1, fin))"
          >
            <span class="lucide-plus size-5" aria-hidden="true" />
          </button>
        </div>
        <!-- The price against its floor: the mark is what it cost. -->
        <div
          v-if="c.costo && c.precio !== null"
          class="relative h-2.5 rounded-full bg-surface-gray-3"
          aria-hidden="true"
        >
          <span
            class="absolute inset-y-0 left-0 rounded-full transition-[width] duration-150 motion-reduce:transition-none"
            :class="pierde ? 'bg-surface-red-5' : 'bg-surface-green-6'"
            :style="{ width: `${barra.precio}%` }"
          />
          <span
            class="absolute -inset-y-1 w-[3px] rounded-full bg-[var(--ink-gray-9)]"
            :style="{ left: `${barra.costo}%` }"
          />
        </div>
        <p class="num flex justify-between gap-2 text-sm text-ink-gray-6">
          <span :class="pierde && 'font-semibold text-ink-red-7'">{{
            queda
          }}</span>
          <span v-if="c.costo">{{ costoDice }}</span>
        </p>
      </template>
      <dl class="grid grid-cols-3 gap-2 large-text:grid-cols-1">
        <div
          v-for="[cifra, dice] in tres"
          :key="dice"
          class="rounded-6 bg-surface-base px-3 py-2"
        >
          <dd class="num text-lg font-semibold leading-tight text-ink-gray-9">
            {{ cifra }}
          </dd>
          <dt class="text-xs text-ink-gray-6">{{ dice }}</dt>
        </div>
      </dl>
      <span
        v-if="hint"
        class="pointer-events-none absolute top-3 rounded-5 px-4 py-2 text-lg font-bold"
        :class="
          hint === 'right'
            ? 'left-4 bg-surface-green-3 text-ink-green-9'
            : 'right-4 bg-surface-red-2 text-ink-red-8'
        "
        :style="{ opacity: progress }"
        aria-hidden="true"
        >{{ hint === 'right' ? 'Va' : 'Saltar' }}</span
      >
    </div>

    <div
      class="grid min-h-0 flex-1 content-start gap-3 overflow-y-auto overscroll-contain px-4 pb-4 pt-1"
      data-no-swipe
    >
      <p class="text-base text-ink-gray-7">{{ j.porque }}</p>
      <div
        v-if="conDias"
        class="grid grid-cols-[repeat(auto-fit,minmax(4.9rem,1fr))] gap-2"
        role="group"
        aria-label="Cuánto dura"
      >
        <button
          v-for="d in opcionesDias"
          :key="d"
          type="button"
          :class="[...chipClass(d === dias), 'justify-center !px-1']"
          :aria-pressed="d === dias"
          @click="cambia({ ...cambios, dias: d })"
        >
          {{ d }} días
        </button>
      </div>
      <ul class="grid" :aria-label="`Productos de ${j.dice}`">
        <li
          v-for="ln in lineas"
          :key="ln.codigo"
          class="flex min-h-12 items-center gap-2"
          :class="fuera.has(ln.codigo) && 'text-ink-gray-5'"
        >
          <span class="min-w-0 flex-1 py-1">
            <span
              class="block text-base leading-snug"
              :class="fuera.has(ln.codigo) && 'line-through'"
              >{{ ln.nombre }}</span
            >
            <span class="num block text-sm text-ink-gray-6">{{
              detalle(ln)
            }}</span>
          </span>
          <span
            v-if="mide && c.precio === null && !fuera.has(ln.codigo)"
            class="num flex-none text-base font-semibold"
            >{{ $(cambios.precios[ln.codigo] ?? ln.precio) }}</span
          >
          <button
            type="button"
            class="press flex size-11 flex-none items-center justify-center rounded-full text-ink-gray-6"
            :aria-label="`${fuera.has(ln.codigo) ? 'Regresar' : 'Quitar'} ${ln.nombre}`"
            :title="fuera.has(ln.codigo) ? 'Regresar' : 'Quitar'"
            @click="cambia(alterna(cambios, ln.codigo))"
          >
            <span
              :class="fuera.has(ln.codigo) ? 'lucide-undo-2' : 'lucide-x'"
              class="size-5"
              aria-hidden="true"
            />
          </button>
        </li>
      </ul>
      <button
        v-if="j.lineas.length > lineas.length"
        type="button"
        class="press min-h-11 rounded-full bg-surface-gray-2 text-base font-medium"
        @click="todas = true"
      >
        Ver los {{ j.lineas.length + (j.mas || 0) }} productos
      </button>
    </div>
  </article>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { chipClass } from '@/components/ui'
import {
  DIAS,
  alterna,
  cifras,
  conPrecio,
  cuantas,
  cuentas,
  grande,
  mueve,
  pesos,
} from '@/utils/parado'

const PRIMERAS = 8

const props = defineProps({
  j: { type: Object, required: true },
  cambios: { type: Object, required: true },
  moneda: { type: String, default: '' },
  fin: { type: Object, default: () => ({}) },
  /** The drag's side and how far it is (swipe.js), for the card on top. */
  hint: { type: String, default: '' },
  progress: { type: Number, default: 0 },
})
const emit = defineEmits(['cambia', 'escribir'])
const cambia = (nuevos) => emit('cambia', nuevos)

const $ = (v) => pesos(v, props.moneda)
const c = computed(() => cuentas(props.j, props.cambios))
const mide = computed(() => conPrecio(props.j))
const g = computed(() => grande(props.j, c.value, props.moneda))
const tallaCifra = computed(() => {
  const largo = g.value.cifra.length
  return largo > 9 ? 'text-3xl' : largo > 5 ? 'text-4xl' : 'text-[3.25rem]'
})
const tres = computed(() =>
  cifras(
    props.j,
    { ...c.value, dias: props.cambios.dias || props.j.dias },
    props.moneda,
  ),
)
const pierde = computed(() => c.value.pierde > 0)
const queda = computed(() => {
  if (pierde.value)
    return c.value.completa
      ? `Pierdes hasta ${$(c.value.pierde)}`
      : 'Abajo de lo que cuesta'
  if (c.value.sobre === null) return 'Todos arriba de lo que cuestan'
  return `${$(c.value.sobre)} arriba de lo que cuesta`
})
const costoDice = computed(() =>
  c.value.precio === null ? '' : `costó ${$(c.value.costo)}`,
)
const barra = computed(() => {
  const max = Math.max(
    c.value.precio * 1.1,
    c.value.costo * 1.8,
    ...props.j.lineas.map((l) => l.hoy || 0),
  )
  return {
    precio: (c.value.precio / max) * 100,
    costo: (c.value.costo / max) * 100,
  }
})
const dias = computed(() => props.cambios.dias || props.j.dias)
const conDias = computed(
  () => !['precio', 'proveedor', 'tienda'].includes(props.j.clase),
)
const opcionesDias = computed(() =>
  DIAS.includes(props.j.dias)
    ? DIAS
    : [props.j.dias, ...DIAS.filter((d) => d !== props.j.dias)]
        .slice(0, 4)
        .sort((a, b) => a - b),
)
const fuera = computed(() => new Set(props.cambios.quitar))
const todas = ref(false)
watch(
  () => props.j.clave,
  () => (todas.value = false),
)
const lineas = computed(() =>
  todas.value ? props.j.lineas : props.j.lineas.slice(0, PRIMERAS),
)
function detalle(ln) {
  const partes = [cuantas(ln.piezas)]
  if (ln.costo) partes.push(`costó ${$(ln.costo)}`)
  if (props.j.clase === 'reparar' && ln.n)
    partes.push(`usaste ${ln.n} de ese modelo`)
  return partes.join(', ')
}
</script>
