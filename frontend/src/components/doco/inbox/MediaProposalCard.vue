<!-- What an app proposes with a file a customer sent (doco propuestas): add a
     device photo to the order's evidence, update the customer's fiscal data.
     The picture, what it would change, and the one tap that does it as the
     person who taps («Sí»), or «No». The same card sits in the thread's sheet
     and on the page Pendientes opens. «No» changes no record, so it reads
     «Descartada» at the tap; «Sí» reads «Aplicando…» until the app answers
     (it can refuse). Both wait in the tab's queue (mediaTaps.js), and a
     refusal brings the buttons back with the reason. -->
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
      <StatusChip
        :label="estado.label"
        :tone="estado.tone"
        data-media-proposal-estado
      />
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
      v-if="pendiente"
      class="text-sm text-ink-gray-8"
      aria-live="polite"
      data-media-proposal-pendiente
    >
      {{ pendiente.texto }}
    </p>
    <p
      v-else-if="propuesta.estado !== 'Pendiente'"
      class="text-sm text-ink-gray-8"
      data-media-proposal-decidida
    >
      {{ decidida }}
    </p>
    <template v-else-if="propuesta.puede_decidir">
      <p v-if="problema" role="alert" class="text-sm text-ink-red-7">
        {{ problema }}
      </p>
      <div class="flex gap-2">
        <Button
          class="flex-1"
          label="No"
          data-media-proposal-no
          @click="decidir('descartar')"
        />
        <Button
          class="flex-1"
          variant="solid"
          label="Sí"
          data-media-proposal-si
          @click="decidir('aplicar')"
        />
      </div>
    </template>
    <p v-else class="text-sm text-ink-gray-7">
      Esto lo decide {{ propuesta.para?.join(', ') || 'otra persona' }}.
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
import {
  computed,
  defineAsyncComponent,
  onBeforeUnmount,
  ref,
  watch,
} from 'vue'
import { Button } from 'frappe-ui'
import { StatusChip } from '@/components/ui'
import { shellBoot } from '@/composables/muelleShell'
import { onAnswer, proposalTap, proposalTaps, showing } from './mediaTaps'
import { propuestaArchivo } from './proofs'

const MediaViewer = defineAsyncComponent(
  () => import('@/components/ui/MediaViewer.vue'),
)

const props = defineProps({
  propuesta: { type: Object, default: null },
})
const emit = defineEmits(['update:propuesta', 'decidida'])

const viewing = ref(false)
// what this proposal's tap shows until the app answers ({estado, texto}), and why it was refused
const pendiente = computed(() => proposalTaps.saving.get(props.propuesta?.name))
const problema = computed(
  () => proposalTaps.refused.get(props.propuesta?.name)?.problema || '',
)

let bye = null
watch(
  () => props.propuesta?.name,
  (name) => {
    bye?.()
    bye = name ? showing(proposalTaps, name) : null
  },
  { immediate: true },
)
onBeforeUnmount(() => bye?.())

// The app's answer: the host takes the proposal as it is now.
onAnswer(
  proposalTaps,
  () => props.propuesta?.name,
  (record) => {
    emit('update:propuesta', record)
    emit('decidida', record)
  },
)

const ESTADOS = {
  Pendiente: { label: 'Por decidir', tone: 'warning' },
  Aplicada: { label: 'Hecho', tone: 'success' },
  Descartada: { label: 'Descartada', tone: 'neutral' },
}
const estado = computed(() => {
  const shown = pendiente.value?.estado || props.propuesta?.estado
  return ESTADOS[shown] || { label: shown || '', tone: 'neutral' }
})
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

// «No» touches no record: it reads as done at the tap, in the words the
// server's answer will use. «Sí» runs the app's change, which can refuse: it
// says only that it is applying.
function pendienteDe(method) {
  if (method === 'aplicar') return { estado: '', texto: 'Aplicando…' }
  const who = shellBoot.value?.user?.full_name
  return {
    estado: 'Descartada',
    texto: who ? `${who} la descartó.` : 'La descartaste.',
  }
}

function decidir(method) {
  proposalTap(props.propuesta, method, pendienteDe(method))
}
</script>
