<template>
  <!-- One access the owner gives a person, as a row with its switch. It moves
       on the tap and the server follows; its answer, or why it was refused, is
       said under the row. A switch the owner cannot use says why. -->
  <div class="px-4 py-2" :data-testid="item.testid">
    <div class="flex min-h-11 items-center gap-3">
      <label
        :for="`${item.testid}-switch`"
        class="min-w-0 flex-1 text-base text-ink-gray-9"
        >{{ item.label }}</label
      >
      <AjustesSwitch
        :id="`${item.testid}-switch`"
        :model-value="on"
        :label="item.label"
        :disabled="!view.can_change || busy"
        :aria-describedby="view.reason ? `${item.testid}-motivo` : undefined"
        @update:model-value="set"
      />
    </div>
    <p
      v-if="view.reason"
      :id="`${item.testid}-motivo`"
      class="text-sm text-[var(--muelle-on-surface-variant)]"
    >
      {{ view.reason }}
    </p>
    <p
      :role="said?.error ? 'alert' : undefined"
      :aria-live="said?.error ? undefined : 'polite'"
      class="text-sm"
      :class="said?.error ? 'text-ink-red-7' : 'text-ink-green-8'"
      :data-testid="`${item.testid}-dicho`"
    >
      {{ said?.text }}
    </p>
  </div>
</template>
<script setup>
import { ref, watch } from 'vue'
import AjustesSwitch from '@/components/ajustes/AjustesSwitch.vue'
import { equipoApi, problemOf } from '@/composables/useEquipo'

const props = defineProps({
  // { key, testid, method, label }
  item: { type: Object, required: true },
  // the server's view: { on, can_change, reason }
  view: { type: Object, required: true },
  user: { type: String, required: true },
})
const emit = defineEmits(['update'])

const on = ref(!!props.view.on)
const busy = ref(false)
// The switch's last answer: { text, error }.
const said = ref(null)
watch(
  () => props.view.on,
  (value) => (on.value = !!value),
)

async function set(allow) {
  if (!props.view.can_change || busy.value) return
  on.value = allow
  busy.value = true
  said.value = null
  try {
    const answer = await equipoApi(
      `doco.erp_experience.equipo.${props.item.method}`,
      { user: props.user, allow: allow ? 1 : 0 },
    )
    if (answer?.[props.item.key]) emit('update', answer[props.item.key])
    said.value = { text: answer?.message || '', error: false }
  } catch (error) {
    on.value = !allow
    said.value = { text: problemOf(error).detail, error: true }
  } finally {
    busy.value = false
  }
}
</script>
