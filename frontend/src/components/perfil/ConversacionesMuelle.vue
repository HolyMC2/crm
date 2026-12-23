<template>
  <!-- The person's own yes or no: their history is private, from the owner too
       (doco assistant/calidad). Shown to whoever has the assistant. -->
  <div v-if="state" data-testid="perfil-conversaciones">
    <Switch
      :model-value="state.shares"
      :disabled="saving"
      :label="__('Muelle may read what I ask the assistant', null, 'Perfil')"
      :description="line"
      data-testid="perfil-conversaciones-switch"
      @update:model-value="save"
    />
    <p v-if="problem" class="mt-1 text-sm text-ink-red-7" role="alert">
      {{ problem }}
    </p>
  </div>
</template>
<script setup>
import { computed, ref, watch } from 'vue'
import { call } from 'frappe-ui'
import { Switch } from '@/components/ui'
import { assistantOn } from '@/components/assistant/assistantDoor'
import { formatDate } from '@/utils/display'
import { errorText } from '@/utils/errorText'

const API = 'doco.docoutils.assistant.calidad.'
const state = ref(null)
const saving = ref(false)
const problem = ref('')
const line = computed(() =>
  state.value?.last_reading
    ? __(
        'Last read on {0}. Without phones, emails or links.',
        [formatDate(state.value.last_reading)],
        'Perfil',
      )
    : __('To improve it. Without phones, emails or links.', null, 'Perfil'),
)

// A site whose doco has no such door shows nothing.
watch(
  assistantOn,
  async (on) => {
    if (!on || state.value) return
    state.value = await call(`${API}mine`).catch(() => null)
  },
  { immediate: true },
)

async function save(shares) {
  const before = state.value
  state.value = { ...before, shares }
  saving.value = true
  problem.value = ''
  try {
    state.value = await call(`${API}set_mine`, { on: shares ? 1 : 0 })
  } catch (error) {
    state.value = before
    problem.value = errorText(
      error,
      __('It was not saved. Try again.', null, 'Perfil'),
    )
  } finally {
    saving.value = false
  }
}
</script>
