<template>
  <!-- What this device still owes the server, and what the server refused. -->
  <div v-if="waiting || refused.length" class="space-y-2" data-marcas>
    <div
      v-if="waiting"
      role="status"
      class="flex items-center gap-3 rounded-6 bg-surface-amber-1 px-4 py-2 text-ink-amber-8"
      data-sin-mandar
    >
      <span class="lucide-cloud-off size-5 flex-none" aria-hidden="true" />
      <p class="min-w-0 flex-1 text-base">
        {{
          waiting === 1
            ? __(
                'No connection. 1 mark is kept here and goes by itself.',
                null,
                'Asistencia',
              )
            : __(
                'No connection. {0} marks are kept here and go by themselves.',
                [waiting],
                'Asistencia',
              )
        }}
      </p>
      <button
        type="button"
        class="press min-h-11 flex-none rounded-full px-3 text-base font-medium"
        data-mandar
        @click="emit('send')"
      >
        {{ __('Send now', null, 'Asistencia') }}
      </button>
    </div>
    <div
      v-for="mark in refused"
      :key="mark.id"
      role="alert"
      class="flex items-center gap-3 rounded-6 bg-surface-red-1 px-4 py-2 text-ink-red-7"
      :data-rechazada="mark.employee"
    >
      <p class="min-w-0 flex-1 text-base">
        {{ __('{0}: not saved. {1}', [mark.name, mark.reason], 'Asistencia') }}
      </p>
      <button
        type="button"
        class="press flex size-11 flex-none items-center justify-center rounded-full"
        :aria-label="__('I have read it', null, 'Asistencia')"
        :title="__('I have read it', null, 'Asistencia')"
        @click="emit('read', mark.id)"
      >
        <span class="lucide-x size-5" aria-hidden="true" />
      </button>
    </div>
  </div>
</template>
<script setup>
import { computed } from 'vue'

const props = defineProps({ marks: { type: Array, required: true } })
const emit = defineEmits(['send', 'read'])
const waiting = computed(
  () => props.marks.filter((mark) => mark.state === 'espera').length,
)
const refused = computed(() =>
  props.marks.filter((mark) => mark.state === 'no'),
)
</script>
