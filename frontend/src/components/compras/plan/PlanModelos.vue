<!-- The models one line of a supplier's list is for, with the numbered colours of
     each: what a worker reads to the supplier, corrected in place. -->
<template>
  <div class="min-w-0">
    <button
      type="button"
      class="press -ml-2 mt-1 inline-flex min-h-11 items-center gap-1.5 rounded-full px-2 text-sm font-medium text-ink-gray-8 sm:min-h-9"
      :aria-expanded="open"
      :data-testid="'plan-modelos-' + line.line"
      @click="open = !open"
    >
      <span
        class="lucide-chevron-down size-4 transition-transform duration-200 motion-reduce:transition-none"
        :class="open ? '' : '-rotate-90'"
        aria-hidden="true"
      />
      {{ __('{0} models', [line.models.length], 'Surtido') }}
    </button>
    <ExpandTransition>
      <ul v-if="open" class="divide-y divide-outline-gray-1">
        <li
          v-for="row in line.models"
          :key="row.model"
          class="flex items-center gap-3 py-1.5"
          :class="pieces(row) ? '' : 'opacity-50'"
          :data-testid="'plan-modelo-' + row.model"
        >
          <div class="min-w-0 flex-1">
            <p class="text-sm font-medium text-ink-gray-9">{{ row.model }}</p>
            <p v-if="colours(row)" class="num text-sm text-ink-gray-7">
              {{ colours(row) }}
            </p>
          </div>
          <div
            class="flex shrink-0 items-center gap-1"
            role="group"
            :aria-label="__('Pieces of {0}', [row.model], 'Surtido')"
          >
            <button
              v-if="owner"
              type="button"
              class="press flex size-11 items-center justify-center rounded-full bg-surface-gray-2 text-ink-gray-8 disabled:opacity-40 sm:size-9"
              :aria-label="__('One less', null, 'Surtido')"
              :title="__('One less', null, 'Surtido')"
              :disabled="!pieces(row)"
              @click="emit('step', row, -1)"
            >
              <span class="lucide-minus size-4" aria-hidden="true" />
            </button>
            <span
              class="num min-w-8 text-center text-base font-semibold text-ink-gray-9"
              aria-live="polite"
              >{{ pieces(row) }}</span
            >
            <button
              v-if="owner"
              type="button"
              class="press flex size-11 items-center justify-center rounded-full bg-surface-gray-2 text-ink-gray-8 sm:size-9"
              :aria-label="__('One more', null, 'Surtido')"
              :title="__('One more', null, 'Surtido')"
              @click="emit('step', row, 1)"
            >
              <span class="lucide-plus size-4" aria-hidden="true" />
            </button>
          </div>
        </li>
      </ul>
    </ExpandTransition>
  </div>
</template>

<script setup>
import { ref } from 'vue'
import { ExpandTransition } from '@/components/ui'
import { coloursText } from '@/utils/surtidoPlan'

const props = defineProps({
  line: { type: Object, required: true },
  owner: { type: Boolean, default: false },
  /** The pieces on screen of a model: what the person set, else the plan's. */
  pieces: { type: Function, required: true },
})
const emit = defineEmits(['step'])

// a short list reads at once; a long one opens on a tap
const open = ref(props.line.models.length <= 6)

/** The colours are the server's split of the plan's pieces: while a new quantity saves they wait. */
const colours = (row) =>
  props.pieces(row) === row.qty ? coloursText(row.colours) : ''
</script>
