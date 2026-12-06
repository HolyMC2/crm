<template>
  <!-- A card in a room: what is asked of one person, its answer once given,
       and, for that person only, its buttons (the server checks the tap is
       theirs). The first button is the filled one. A button that passes the
       work on opens the room's people as chips in place, one that asks why
       opens a field; the button's own word confirms. Everyone else reads what
       it asks, of whom, and its answer. -->
  <article
    class="rounded-7 border border-outline-gray-2 bg-surface-base px-3 pb-3 pt-3"
    :aria-label="
      card.mine ? 'Tarjeta para ti' : `Tarjeta para ${card.for_name}`
    "
    data-testid="sala-card"
    :data-mine="card.mine ? '' : undefined"
  >
    <p class="text-sm font-medium text-ink-gray-8">
      {{ card.mine ? 'Para ti' : `Para ${card.for_name}` }}
    </p>
    <p
      class="mt-1 whitespace-pre-line break-words text-base leading-normal text-ink-gray-9"
      data-testid="sala-card-summary"
    >
      {{ card.summary }}
    </p>
    <p
      v-if="card.detail"
      class="mt-1 whitespace-pre-line break-words text-sm text-ink-gray-7"
    >
      {{ card.detail }}
    </p>
    <p
      v-if="card.answer?.text"
      class="mt-2 flex min-h-8 items-center gap-1 text-sm text-ink-gray-8"
      data-testid="sala-card-answer"
    >
      <span class="lucide-check size-4 flex-none" aria-hidden="true" />
      <span class="min-w-0"
        >{{ card.answer.text
        }}<template v-if="card.answer.by">
          · {{ card.answer.by }}</template
        ></span
      >
    </p>

    <template v-if="card.mine && actions.length">
      <div
        v-if="picking"
        class="mt-2"
        role="group"
        :aria-label="picking.label"
        data-testid="sala-card-pick"
      >
        <Field
          v-if="picking.pick === 'text'"
          v-model="reason"
          type="textarea"
          label="Motivo"
          :rows="2"
          data-testid="sala-card-reason"
        />
        <div v-else class="flex flex-wrap gap-2">
          <button
            v-for="person in candidates"
            :key="person.user"
            type="button"
            :class="chipClass(chosen === person.user)"
            :aria-pressed="chosen === person.user"
            :disabled="busy"
            @click="chosen = person.user"
          >
            {{ person.name }}
          </button>
        </div>
        <p
          v-if="picking.pick === 'member' && !candidates.length"
          class="mt-1 text-sm text-ink-gray-7"
        >
          No hay nadie más en la sala. Agrega a alguien desde Personas.
        </p>
        <div class="mt-2 flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            class="press min-h-11 rounded-full px-4 text-sm font-medium text-ink-gray-8"
            :disabled="busy"
            @click="cancelPick"
          >
            Cancelar
          </button>
          <button
            type="button"
            class="press min-h-11 rounded-full bg-surface-gray-10 px-5 text-sm font-medium text-ink-base disabled:opacity-50"
            :disabled="busy || !picked"
            data-testid="sala-card-pick-confirm"
            @click="$emit('answer', picking.key, picked)"
          >
            {{ picking.label }}
          </button>
        </div>
      </div>
      <div v-else class="mt-2 flex flex-wrap items-center justify-end gap-2">
        <button
          v-for="(action, index) in actions"
          :key="action.key"
          type="button"
          class="press min-h-11 rounded-full px-4 text-sm font-medium disabled:opacity-50"
          :class="
            index === 0
              ? 'bg-surface-gray-10 px-5 text-ink-base'
              : 'text-ink-gray-8'
          "
          :disabled="busy"
          :data-action="action.key"
          data-testid="sala-card-action"
          @click="tap(action)"
        >
          {{ busy && pressed === action.key ? 'Enviando…' : action.label }}
        </button>
      </div>
      <p
        v-if="state === 'failed'"
        role="alert"
        class="mt-2 text-sm text-ink-red-7"
      >
        No se aplicó. Inténtalo de nuevo.
      </p>
    </template>
  </article>
</template>
<script setup>
import { computed, ref, watch } from 'vue'
import { Field, chipClass } from '@/components/ui'

const props = defineProps({
  card: { type: Object, required: true },
  /** The room's people ({ user, name, me, bot }), for a button that passes the work on. */
  members: { type: Array, default: () => [] },
  /** '' | 'sending' | 'failed' */
  state: { type: String, default: '' },
})
const emit = defineEmits(['answer'])

const actions = computed(() =>
  (props.card.actions || []).filter((a) => a && a.key),
)
const busy = computed(() => props.state === 'sending')
const picking = ref(null)
const chosen = ref('')
const reason = ref('')
const pressed = ref('')
const candidates = computed(() =>
  props.members.filter((m) => !m.me && !m.bot && m.user),
)
const picked = computed(() =>
  picking.value?.pick === 'text' ? reason.value.trim() : chosen.value,
)

function tap(action) {
  pressed.value = action.key
  if (action.pick === 'member' || action.pick === 'text') {
    picking.value = action
    chosen.value = ''
    reason.value = ''
    return
  }
  emit('answer', action.key)
}

function cancelPick() {
  picking.value = null
  chosen.value = ''
  reason.value = ''
}

// A new answer from the server closes the picker.
watch(
  () => props.card.answer?.at,
  () => cancelPick(),
)
</script>
