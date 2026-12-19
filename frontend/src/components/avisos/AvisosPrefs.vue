<template>
  <BottomSheet v-model:open="open" :title="__('Aviso preferences')">
    <!-- The choices say what they do; «For you» has no «Hide». -->
    <div class="grid gap-2 pb-2 sm:grid-cols-2" data-avisos-preferencias>
      <Field
        v-for="cat in CATEGORIES"
        :key="cat"
        type="select"
        :label="categoryMeta(cat).label"
        :model-value="draft[cat]"
        :options="options(cat)"
        @update:model-value="(value) => (draft[cat] = value)"
      />
    </div>
    <p v-if="error" role="alert" class="pb-2 text-sm text-ink-red-6">
      {{ error }}
    </p>
    <template #actions>
      <Button
        class="min-h-11 w-full"
        :label="__('Cancel')"
        @click="open = false"
      />
      <Button
        class="min-h-11 w-full"
        variant="solid"
        :label="__('Save')"
        :loading="saving"
        @click="save"
      />
    </template>
  </BottomSheet>
</template>
<script setup>
import { reactive, ref, watch } from 'vue'
import { BottomSheet, Field } from '@/components/ui'
import {
  CATEGORIES,
  MODES,
  categoryMeta,
  errorText,
  modeLabel,
  savePreferences,
} from '@/composables/useAvisos'

const open = defineModel('open', { type: Boolean, default: false })
const props = defineProps({ prefs: { type: Object, default: null } })
const emit = defineEmits(['saved'])
const draft = reactive({})
const saving = ref(false)
const error = ref('')

function options(cat) {
  return MODES.filter((mode) => cat !== 'direct' || mode !== 'off').map(
    (mode) => ({ label: modeLabel(mode), value: mode }),
  )
}

watch(open, (value) => {
  if (!value) return
  error.value = ''
  Object.assign(draft, props.prefs?.categories || {})
})

async function save() {
  saving.value = true
  error.value = ''
  try {
    emit('saved', await savePreferences({ ...draft }))
    open.value = false
  } catch (failure) {
    error.value = errorText(failure)
  } finally {
    saving.value = false
  }
}
</script>
