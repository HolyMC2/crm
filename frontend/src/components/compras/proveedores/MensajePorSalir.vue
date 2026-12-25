<template>
  <!-- A message to a supplier that has not left: its words as they will go, to
       change in place. One tap sends it; outside WhatsApp's 24 hours it offers
       the ways that are left. -->
  <article
    class="rounded-6 bg-surface-gray-1 p-3"
    :data-por-salir="message.name"
    :aria-label="__('Message to {0}', [message.nombre || ''])"
  >
    <header
      v-if="message.nombre || leaving"
      class="mb-1.5 flex items-center gap-2 text-sm text-ink-gray-7"
    >
      <span class="min-w-0 flex-1 truncate">
        <strong v-if="message.nombre" class="font-semibold text-ink-gray-9">{{
          message.nombre
        }}</strong>
      </span>
      <span v-if="leaving" class="num flex-none">{{
        __('Leaves at {0}', [formatClock(message.sale_en)])
      }}</span>
    </header>
    <Field
      v-model="text"
      type="textarea"
      :rows="lines"
      :label="stepLabel(message.paso) || __('Message', null, 'Proveedores')"
      :disabled="!canWrite || busy"
      :error="error"
    />
    <p v-if="closed" class="mt-2 text-sm text-ink-gray-7" role="status">
      {{ __('24 hours passed since their last message.') }}
    </p>
    <footer v-if="canWrite" class="mt-2.5 flex flex-wrap justify-end gap-2">
      <button type="button" :class="BTN.text" :disabled="busy" @click="stop">
        {{ __('Do not send') }}
      </button>
      <template v-if="closed">
        <button
          v-if="closed.includes('plantilla')"
          type="button"
          :class="BTN.tonal"
          :disabled="busy"
          @click="send('plantilla')"
        >
          {{ __('With the template') }}
        </button>
        <button
          v-if="closed.includes('correo')"
          type="button"
          :class="BTN.tonal"
          :disabled="busy"
          @click="send('correo')"
        >
          {{ __('By email', null, 'Proveedores') }}
        </button>
        <a
          v-if="link"
          :class="BTN.tonal"
          :href="link"
          target="_blank"
          rel="noopener"
          @click="opened = true"
          >{{ __('Open my WhatsApp') }}</a
        >
        <button
          v-if="opened"
          type="button"
          :class="BTN.tonal"
          :disabled="busy"
          @click="run('mensaje_ya_lo_mande')"
        >
          {{ __('I already sent it') }}
        </button>
      </template>
      <button
        v-else
        type="button"
        :class="lead ? BTN.filled : BTN.tonal"
        :disabled="busy || !text.trim()"
        data-enviar
        @click="send('')"
      >
        {{ __('Send', null, 'Proveedores') }}
      </button>
    </footer>
  </article>
</template>
<script setup>
import { computed, ref, watch } from 'vue'
import { Field } from '@/components/ui'
import { BTN } from '@/documentos/tools'
import { problemOf } from '@/composables/useCompras'
import { proveedoresApi, stepLabel } from '@/composables/useProveedores'
import { formatClock } from '@/utils'

const props = defineProps({
  message: { type: Object, required: true },
  canWrite: { type: Boolean, default: false },
  // The page has one filled button: the first message waiting.
  lead: { type: Boolean, default: false },
})
const emit = defineEmits(['done'])

const text = ref(props.message.texto || '')
const busy = ref(false)
const error = ref(
  props.message.estado === 'Fallido' ? props.message.error || '' : '',
)
const closed = ref(null)
const link = ref('')
const opened = ref(false)
const leaving = computed(
  () => props.message.estado === 'Programado' && props.message.sale_en,
)
const lines = computed(() =>
  Math.min(Math.max(Math.ceil(text.value.length / 42), 2), 8),
)
watch(
  () => props.message.texto,
  (value) => {
    if (!busy.value) text.value = value || ''
  },
)

async function run(method, args = {}) {
  busy.value = true
  error.value = ''
  try {
    const got = await proveedoresApi(method, {
      mensaje: props.message.name,
      ...args,
    })
    if (got?.fuera_de_ventana) await outside(got.opciones)
    else if (got?.estado === 'Fallido') error.value = got.error
    else emit('done')
  } catch (e) {
    error.value = problemOf(e).detail
  } finally {
    busy.value = false
  }
}
const send = (modo) => run('mensaje_enviar', { texto: text.value, modo })
const stop = () => run('mensaje_detener')

// The link is prepared before it is offered, so its tap opens WhatsApp itself.
async function outside(options) {
  closed.value = options || []
  if (!closed.value.includes('enlace')) return
  const got = await proveedoresApi('mensaje_enviar', {
    mensaje: props.message.name,
    texto: text.value,
    modo: 'enlace',
  })
  link.value = got?.enlace || ''
}
</script>
