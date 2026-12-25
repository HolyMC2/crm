<template>
  <!-- One running play: what it brought, its sign, its message and its labels,
       more days, stop it or take it back. -->
  <BottomSheet
    :open="open"
    :title="j?.titulo || ''"
    @update:open="(v) => emit('update:open', v)"
  >
    <p v-if="problema" role="alert" class="py-6 text-base text-ink-red-7">
      {{ problema }}
    </p>
    <div
      v-else-if="!d"
      class="grid gap-3 py-2"
      role="status"
      aria-label="Abriendo…"
    >
      <div class="h-16 animate-pulse rounded-6 bg-surface-gray-2" />
      <div class="h-28 animate-pulse rounded-6 bg-surface-gray-2" />
    </div>
    <div v-else class="grid gap-4 pb-2">
      <dl
        class="grid grid-cols-3 gap-2 large-text:grid-cols-1"
        data-parado-numeros
      >
        <div
          v-for="[cifra, dice] in numeros"
          :key="dice"
          class="rounded-6 bg-surface-gray-2 px-3 py-2"
        >
          <dd class="num text-lg font-semibold leading-tight">{{ cifra }}</dd>
          <dt class="text-xs text-ink-gray-7">{{ dice }}</dt>
        </div>
      </dl>

      <template v-if="corre">
        <div
          v-if="d.letrero"
          class="rounded-7 bg-surface-gray-2 px-4 py-5 text-center"
          data-parado-letrero
        >
          <p
            class="title-face num text-balance text-3xl font-bold leading-none text-ink-gray-9"
          >
            {{ d.letrero.grande }}
          </p>
          <p class="num mt-2 text-sm text-ink-gray-7">{{ d.letrero.letra }}</p>
        </div>
        <div class="flex flex-wrap gap-2">
          <Button v-if="d.letrero" label="Imprimir letrero" @click="imprime" />
          <Button
            v-if="conEtiquetas"
            label="Etiquetas"
            @click="router.push(etiquetas)"
          />
          <Button
            v-if="d.mensaje"
            :label="copiado ? 'Copiado' : 'Copiar mensaje'"
            @click="copia"
          />
          <Button
            v-if="d.mensaje && publica && d.clase !== 'proveedor'"
            label="Borrador para redes"
            :loading="ocupado === 'publicar'"
            @click="publicar"
          />
        </div>
      </template>

      <ul class="grid" aria-label="Productos">
        <li
          v-for="ln in lineas"
          :key="ln.codigo"
          class="flex min-h-12 items-center gap-3 border-b border-outline-gray-1 py-1"
        >
          <span class="min-w-0 flex-1">
            <span class="block text-base leading-snug">{{ ln.nombre }}</span>
            <span class="num block text-sm text-ink-gray-7">{{
              ln.vendidas
                ? `${ln.vendidas} de ${cuantas(ln.piezas)}`
                : cuantas(ln.piezas)
            }}</span>
          </span>
          <span
            v-if="ln.precio"
            class="num flex-none text-base font-semibold"
            >{{ $(ln.precio) }}</span
          >
        </li>
      </ul>
      <button
        v-if="d.lineas.length > lineas.length"
        type="button"
        class="press min-h-11 rounded-full bg-surface-gray-3 text-base font-medium"
        @click="todas = true"
      >
        Ver los {{ d.lineas.length }} productos
      </button>
    </div>
    <template v-if="d && corre && puede" #actions>
      <Button
        v-if="!d.vendidas"
        variant="ghost"
        label="Deshacer"
        :loading="ocupado === 'deshacer'"
        @click="emit('deshacer', d)"
      />
      <Button
        v-if="d.hasta && d.clase !== 'precio'"
        label="15 días más"
        :loading="ocupado === 'extender'"
        @click="emit('extender', d)"
      />
      <Button
        variant="solid"
        :label="seguro ? 'Sí, terminarla' : 'Terminarla'"
        :loading="ocupado === 'detener'"
        @click="termina"
      />
    </template>
  </BottomSheet>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { BottomSheet, Button } from '@/components/ui'
import { cuantas, pesos } from '@/utils/parado'
import { imprimeLetrero } from '@/utils/letrero'

const props = defineProps({
  open: { type: Boolean, default: false },
  j: { type: Object, default: null },
  abrir: { type: Function, required: true },
  moneda: { type: String, default: '' },
  puede: { type: Boolean, default: false },
  publica: { type: Boolean, default: false },
  ocupado: { type: String, default: '' },
})
const emit = defineEmits([
  'update:open',
  'deshacer',
  'extender',
  'detener',
  'publicar',
])
const router = useRouter()
const $ = (v) => pesos(v, props.moneda)
const d = ref(null)
const problema = ref('')
const todas = ref(false)
const seguro = ref(false)
const copiado = ref(false)

watch(
  () => [props.open, props.j?.name, props.j?.hasta],
  async ([abierto, name]) => {
    if (!abierto || !name) return
    d.value = null
    problema.value = ''
    todas.value = seguro.value = copiado.value = false
    try {
      d.value = await props.abrir(name)
    } catch (error) {
      problema.value =
        error?.messages?.[0] || 'No se pudo abrir. Inténtalo otra vez.'
    }
  },
  { immediate: true },
)
const corre = computed(() => d.value?.estado === 'En marcha')
const numeros = computed(() => {
  const v = d.value
  const fila = [
    [`${v.vendidas || 0} de ${v.tope || v.piezas}`, 'piezas'],
    [
      v.faltan === 0 ? 'Hoy' : v.faltan === null ? 'Sin fin' : v.faltan,
      v.faltan > 0 ? (v.faltan === 1 ? 'día queda' : 'días quedan') : 'termina',
    ],
  ]
  if (v.regresado !== undefined) fila.unshift([$(v.regresado), 'regresó'])
  return fila
})
const lineas = computed(() =>
  todas.value ? d.value.lineas : d.value.lineas.slice(0, 8),
)
const conEtiquetas = computed(() =>
  ['precio', 'costo', 'caja', 'perder'].includes(d.value?.clase),
)
const etiquetas = computed(
  () =>
    `/productos/etiquetas?codigos=${d.value.lineas
      .slice(0, 200)
      .map((ln) => encodeURIComponent(ln.codigo))
      .join(',')}`,
)
function imprime() {
  imprimeLetrero(d.value.letrero)
}
async function copia() {
  await navigator.clipboard.writeText(d.value.mensaje)
  copiado.value = true
}
function publicar() {
  emit('publicar', d.value)
}
function termina() {
  if (!seguro.value) {
    seguro.value = true
    return
  }
  emit('detener', d.value)
}
</script>
