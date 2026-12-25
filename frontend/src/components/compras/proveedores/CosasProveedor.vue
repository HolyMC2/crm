<template>
  <!-- What a supplier left to look at, instead of its twenty messages. -->
  <ul
    v-if="things.length"
    class="overflow-hidden rounded-6 bg-surface-gray-1"
    :aria-label="__('To look at', null, 'Proveedores')"
    data-cosas
  >
    <li
      v-for="thing in shown"
      :key="thing.name"
      class="flex items-center gap-1 pl-3"
    >
      <span :class="[icon(thing), 'size-4 flex-none']" aria-hidden="true" />
      <button
        type="button"
        class="state-layer min-h-12 min-w-0 flex-1 px-2 py-2 text-left text-md leading-snug text-ink-gray-9"
        @click="emit('open', thing)"
      >
        <span :class="all || urgent(thing) ? '' : 'line-clamp-2'">{{
          thing.cosa
        }}</span>
      </button>
      <button
        v-if="canWrite"
        type="button"
        class="press flex size-12 flex-none items-center justify-center rounded-full text-ink-gray-7"
        :aria-label="__('Seen', null, 'Proveedores')"
        :title="__('Seen', null, 'Proveedores')"
        @click="seen(thing)"
      >
        <span class="lucide-check size-5" aria-hidden="true" />
      </button>
    </li>
    <li v-if="things.length > shown.length">
      <button
        type="button"
        class="state-layer min-h-11 w-full px-4 text-left text-sm font-medium text-ink-gray-8"
        @click="all = true"
      >
        {{ __('See the {0} things', [things.length]) }}
      </button>
    </li>
  </ul>
</template>
<script setup>
import { computed, ref } from 'vue'
import { proveedoresApi } from '@/composables/useProveedores'
import { problemOf } from '@/composables/useCompras'
import { toast } from 'frappe-ui'

const props = defineProps({
  things: { type: Array, default: () => [] },
  canWrite: { type: Boolean, default: false },
})
const emit = defineEmits(['open', 'done'])

// Two in sight, so the conversation keeps its place on a phone.
const FEW = 2
const all = ref(false)
const shown = computed(() =>
  all.value || props.things.length <= FEW
    ? props.things
    : props.things.slice(0, FEW),
)
// An account to pay is read whole: what it asks to do is at its end.
const urgent = (thing) => ['cuenta', 'ordena'].includes(thing.tema)
const icon = (thing) =>
  urgent(thing)
    ? 'lucide-shield-alert text-ink-red-7'
    : thing.destino === 'preguntar'
      ? 'lucide-message-circle-question text-ink-gray-7'
      : 'lucide-tag text-ink-gray-7'

async function seen(thing) {
  try {
    await proveedoresApi('visto', { mensaje: thing.name })
    emit('done')
  } catch (e) {
    toast.error(problemOf(e).detail)
  }
}
</script>
