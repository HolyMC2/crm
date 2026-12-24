<template>
  <!-- The devices a person signs in with by fingerprint. Each leaves with two
       taps in place («Quitar», then «Sí, quitar»). Mi perfil and Equipo. -->
  <div data-testid="huella-lista">
    <ul class="divide-y divide-outline-gray-1">
      <li
        v-for="row in devices"
        :key="row.id"
        class="flex min-h-14 items-center gap-3 py-2"
        data-testid="huella-dispositivo"
      >
        <span class="min-w-0 flex-1">
          <span class="block break-words text-md font-medium text-ink-gray-9">
            {{ row.device }}
          </span>
          <span class="block text-sm text-ink-gray-6">{{ line(row) }}</span>
        </span>
        <button
          :ref="(el) => (buttons[row.id] = el)"
          type="button"
          class="press min-h-11 flex-none rounded-full px-3 text-base"
          :class="
            armed === row.id
              ? 'bg-surface-red-1 text-ink-red-7'
              : 'bg-surface-gray-2 text-ink-gray-8'
          "
          :disabled="Boolean(busy)"
          :aria-label="
            armed === row.id
              ? t('Yes, remove {0}', [row.device])
              : t('Remove {0}', [row.device])
          "
          data-testid="huella-quitar"
          @click="tap(row)"
          @blur="disarm(row.id)"
        >
          {{ armed === row.id ? t('Yes, remove') : t('Remove') }}
        </button>
      </li>
    </ul>
    <p
      v-if="problem"
      class="pt-2 text-sm text-ink-red-7"
      role="alert"
      data-testid="huella-lista-problema"
    >
      {{ problem }}
    </p>
  </div>
</template>
<script setup>
import { nextTick, onBeforeUnmount, ref } from 'vue'
import { errorText } from '@/utils/errorText'
import { formatDate, relativeTime } from '@/utils/display'

const props = defineProps({
  devices: { type: Array, required: true },
  /** The row this browser added, when it did. */
  here: { type: String, default: '' },
  /** (row) => Promise with the server's answer. */
  remove: { type: Function, required: true },
})
const emit = defineEmits(['removed'])

const t = (text, replace) => __(text, replace, 'Perfil')
// How long a «Quitar» waits for its second tap.
const DISARM_MS = 4000

const armed = ref('')
const busy = ref('')
const problem = ref('')
const buttons = {}
let timer = null
onBeforeUnmount(() => clearTimeout(timer))

function line(row) {
  if (row.old_address)
    return t('Made at your previous address: it no longer signs in here.')
  const used = row.last_used
    ? t('Used {0}', [relativeTime(row.last_used)])
    : t('Added {0}', [formatDate(row.added, { relative: false })])
  return row.id === props.here ? t('This device. {0}', [used]) : used
}

function disarm(id) {
  if (armed.value !== id || busy.value) return
  clearTimeout(timer)
  armed.value = ''
}

async function tap(row) {
  problem.value = ''
  if (armed.value !== row.id) {
    armed.value = row.id
    await nextTick()
    buttons[row.id]?.focus?.()
    clearTimeout(timer)
    timer = setTimeout(() => disarm(row.id), DISARM_MS)
    return
  }
  clearTimeout(timer)
  busy.value = row.id
  try {
    emit('removed', row, await props.remove(row))
  } catch (error) {
    problem.value = errorText(
      error,
      t('That device was not removed. Try again.'),
    )
  } finally {
    busy.value = ''
    armed.value = ''
  }
}
</script>
