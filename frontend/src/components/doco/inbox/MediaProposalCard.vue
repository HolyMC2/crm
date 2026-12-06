<!-- What an app proposes with a file a customer sent (doco propuestas): add a
     device photo to the order's evidence, update the customer's fiscal data.
     The picture, what it would change, and the one tap that does it as the
     person who taps («Sí»), or «No». The same card sits in the thread's sheet
     and on the page Pendientes opens. -->
<template>
  <article
    v-if="propuesta"
    class="flex flex-col gap-3 rounded-7 bg-surface-gray-1 p-4"
    :data-media-proposal="propuesta.name"
    :data-estado="propuesta.estado"
  >
    <header class="flex items-start gap-3">
      <button
        v-if="propuesta.archivo && (propuesta.es_imagen || propuesta.es_video)"
        type="button"
        class="press size-16 flex-none overflow-hidden rounded-5 bg-surface-gray-3"
        aria-label="Ver archivo"
        title="Ver archivo"
        data-media-proposal-foto
        @click="viewing = true"
      >
        <img
          v-if="propuesta.es_imagen"
          :src="url"
          alt=""
          class="size-full object-cover"
        />
        <span
          v-else
          class="lucide-play mx-auto block size-6 text-ink-gray-7"
          aria-hidden="true"
        />
      </button>
      <a
        v-else-if="propuesta.archivo"
        :href="url"
        target="_blank"
        rel="noopener"
        class="press grid size-16 flex-none place-items-center rounded-5 bg-surface-gray-3 text-ink-gray-7"
        aria-label="Ver archivo"
        title="Ver archivo"
      >
        <span class="lucide-file-text size-6" aria-hidden="true" />
      </a>
      <div class="min-w-0 flex-1">
        <p
          class="text-base font-medium text-ink-gray-9"
          data-media-proposal-titulo
        >
          {{ propuesta.titulo }}
        </p>
        <p
          v-if="propuesta.detalle"
          class="text-sm text-[var(--muelle-on-surface-variant)] [overflow-wrap:anywhere]"
        >
          {{ propuesta.detalle }}
        </p>
      </div>
      <StatusChip :label="estado.label" :tone="estado.tone" />
    </header>

    <dl
      v-if="propuesta.cambios.length"
      class="divide-y divide-outline-gray-1 overflow-hidden rounded-5 bg-surface-base"
      data-media-proposal-cambios
    >
      <div
        v-for="c in propuesta.cambios"
        :key="c.label"
        class="grid grid-cols-[7rem_1fr] gap-2 px-3 py-2 text-sm"
      >
        <dt class="text-[var(--muelle-on-surface-variant)]">{{ c.label }}</dt>
        <dd class="min-w-0 [overflow-wrap:anywhere]">
          <span v-if="c.actual" class="text-ink-gray-6 line-through">{{
            c.actual
          }}</span>
          <span class="font-medium text-ink-gray-9">
            {{ c.actual ? ' ' : '' }}{{ c.nuevo }}</span
          >
        </dd>
      </div>
    </dl>

    <p
      v-if="propuesta.estado !== 'Pendiente'"
      class="text-sm text-ink-gray-8"
      data-media-proposal-decidida
    >
      {{ decidida }}
    </p>
    <div v-else-if="propuesta.puede_decidir" class="flex gap-2">
      <Button
        class="flex-1"
        label="No"
        :disabled="busy"
        data-media-proposal-no
        @click="decidir('descartar')"
      />
      <Button
        class="flex-1"
        variant="solid"
        label="Sí"
        :loading="busy"
        data-media-proposal-si
        @click="decidir('aplicar')"
      />
    </div>
    <p v-else class="text-sm text-ink-gray-7">
      Esto lo decide {{ propuesta.para?.join(', ') || 'otra persona' }}.
    </p>
    <p v-if="problema" role="alert" class="text-sm text-ink-red-7">
      {{ problema }}
    </p>
    <MediaViewer
      v-if="viewing"
      v-model:open="viewing"
      :items="[
        {
          url,
          kind: propuesta.es_video ? 'video' : 'image',
          thumb: propuesta.es_video ? undefined : url,
        },
      ]"
    >
      <template #caption>{{ propuesta.tipo }}</template>
    </MediaViewer>
  </article>
</template>

<script setup>
import { computed, defineAsyncComponent, ref } from 'vue'
import { Button } from 'frappe-ui'
import { StatusChip } from '@/components/ui'
import { errorText } from '@/utils/errorText'
import { mediosApi, propuestaArchivo } from './proofs'

const MediaViewer = defineAsyncComponent(
  () => import('@/components/ui/MediaViewer.vue'),
)

const props = defineProps({
  propuesta: { type: Object, default: null },
})
const emit = defineEmits(['update:propuesta', 'decidida'])

const busy = ref(false)
const problema = ref('')
const viewing = ref(false)

const ESTADOS = {
  Pendiente: { label: 'Por decidir', tone: 'warning' },
  Aplicada: { label: 'Hecho', tone: 'success' },
  Descartada: { label: 'Descartada', tone: 'neutral' },
}
const estado = computed(
  () =>
    ESTADOS[props.propuesta?.estado] || {
      label: props.propuesta?.estado || '',
      tone: 'neutral',
    },
)
const url = computed(() => propuestaArchivo(props.propuesta?.name || ''))
const decidida = computed(() => {
  const p = props.propuesta || {}
  const who = p.decidida_por || 'Alguien'
  if (p.estado === 'Aplicada')
    return p.resultado_texto
      ? `Lo hizo ${who}: ${p.resultado_texto}.`
      : `Lo hizo ${who}.`
  return p.motivo ? `${who} la descartó: ${p.motivo}` : `${who} la descartó.`
})

async function decidir(method) {
  busy.value = true
  problema.value = ''
  try {
    const next = await mediosApi(method, { name: props.propuesta.name })
    emit('update:propuesta', next)
    emit('decidida', next)
  } catch (e) {
    problema.value = errorText(e, 'No se pudo guardar. Intenta otra vez.')
  } finally {
    busy.value = false
  }
}
</script>
