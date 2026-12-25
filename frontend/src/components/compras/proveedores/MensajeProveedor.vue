<template>
  <!-- One message of the thread. A file says what it is; a mail says so. -->
  <div
    :class="['flex py-0.5', out ? 'justify-end' : 'justify-start']"
    :data-mensaje="message.name"
  >
    <div
      class="chat-bubble"
      :data-out="out || undefined"
      :data-first="first || undefined"
    >
      <button
        v-if="message.archivo && picture"
        type="button"
        class="press mb-1 block overflow-hidden rounded-4"
        :aria-label="message.archivo_nombre"
        @click="
          emit('media', {
            url: message.archivo,
            kind: 'image',
            name: message.archivo_nombre,
          })
        "
      >
        <img
          :src="message.archivo"
          :alt="message.archivo_nombre"
          class="max-h-64 w-full object-cover"
          loading="lazy"
        />
      </button>
      <a
        v-else-if="message.archivo"
        class="mb-1 flex min-h-11 items-center gap-2 rounded-4 !bg-[var(--chat-quote)] px-2.5 py-1.5"
        :href="message.archivo"
        target="_blank"
        rel="noopener"
      >
        <span class="lucide-file-text size-5 flex-none" aria-hidden="true" />
        <span class="min-w-0 flex-1 break-words text-sm">{{
          message.archivo_nombre
        }}</span>
      </a>
      <span
        v-if="kind"
        class="mb-1 inline-flex rounded-4 !bg-[var(--chat-quote)] px-2 py-0.5 text-sm font-medium"
        >{{ kind }}</span
      >
      <p class="chat-said">
        <span class="chat-text whitespace-pre-wrap">{{ message.texto }}</span>
        <span class="chat-meta">
          <span
            v-if="message.canal === 'Correo'"
            class="lucide-mail size-3.5"
            :aria-label="__('Email', null, 'Proveedores')"
          />
          <span v-if="out && message.quien">{{ message.quien }}</span>
          <span class="num">{{ formatClock(message.momento) }}</span>
          <span
            v-if="message.estado === 'Fallido'"
            class="lucide-circle-alert size-3.5 text-ink-red-7"
            :title="message.error"
            :aria-label="message.error"
          />
        </span>
      </p>
    </div>
  </div>
</template>
<script setup>
import { computed } from 'vue'
import { fileKind } from '@/composables/useProveedores'
import { formatClock } from '@/utils'

const props = defineProps({
  message: { type: Object, required: true },
  first: { type: Boolean, default: false },
})
const emit = defineEmits(['media'])
const out = computed(() => props.message.sentido === 'Saliente')
// An account in a chat says so to everybody who reads it, not only to the owner.
const kind = computed(() =>
  props.message.tema === 'cuenta'
    ? __('Account to pay: the owner confirms it')
    : fileKind(props.message.archivo_clase),
)
const picture = computed(() =>
  /\.(png|jpe?g|webp|gif)$/i.test(props.message.archivo_nombre || ''),
)
</script>
