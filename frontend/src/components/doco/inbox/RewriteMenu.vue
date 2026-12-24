<!--
  «Mejorar el texto» in a composer (doco_marketing services/rewrite.py): the reply the
  person typed comes back clearer, corrected, shorter, warmer or more formal. Only
  their own text goes to the model; links, phones, amounts and folios come back as
  they were or the server refuses. Shows only while there is text and Marketing AI is
  on. Nothing sends from here: the new text replaces the draft, with «Deshacer».
-->
<template>
  <Dropdown v-if="shown && !bare" :options="options" side="top" align="start">
    <template #default="{ open }">
      <button
        type="button"
        class="press flex h-10 w-9 items-center justify-center rounded-full text-current opacity-80 hover:opacity-100 disabled:opacity-50"
        :disabled="busy || disabled"
        :title="busy ? __('Reescribiendo…') : __('Mejorar el texto')"
        :aria-label="__('Mejorar el texto')"
        :aria-expanded="open"
        aria-haspopup="menu"
        data-testid="rewrite-menu"
        @mousedown.prevent
      >
        <span
          class="lucide-wand-sparkles size-5"
          :class="busy && 'animate-pulse'"
          aria-hidden="true"
        />
      </button>
    </template>
  </Dropdown>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { Dropdown, call, createResource, toast } from 'frappe-ui'
import { addonAvailable } from '@/utils/crmCapabilities'
import { errorText } from '@/utils/errorText'
import { rewriteActions } from './rewriteActions'

const props = defineProps({
  text: { type: String, default: '' },
  referenceDoctype: { type: String, required: true },
  referenceName: { type: String, required: true },
  disabled: Boolean,
  /** No button of its own: the chat's star runs its actions (`options`). */
  bare: Boolean,
})
const emit = defineEmits(['update'])

// The inbox's own feature flags (same cache as composables/inbox), so a composer
// outside the Bandeja does not pull the whole inbox state to know AI is on.
const features = createResource({
  url: 'doco_marketing.api.inbox.get_inbox_features',
  cache: 'inbox-features',
  auto: false,
})
watch(
  addonAvailable,
  (on) => {
    if (on && !features.data && !features.loading) features.fetch()
  },
  { immediate: true },
)

const busy = ref(false)
const shown = computed(
  () =>
    addonAvailable.value &&
    !!features.data?.enable_ai &&
    !!props.referenceName &&
    !!props.text.trim(),
)
const options = computed(() =>
  rewriteActions().map((action) => ({
    label: action.label,
    icon: action.icon,
    onClick: () => rewrite(action.value),
  })),
)

defineExpose({
  options: computed(() => (shown.value ? options.value : [])),
  busy,
})

async function rewrite(action) {
  if (busy.value) return
  const before = props.text
  const doctype = props.referenceDoctype,
    name = props.referenceName
  busy.value = true
  try {
    const out = await call('doco_marketing.api.inbox.rewrite_reply', {
      reference_doctype: doctype,
      reference_name: name,
      text: before,
      action,
    })
    // The person moved to another chat or kept typing: their text wins.
    if (
      name !== props.referenceName ||
      doctype !== props.referenceDoctype ||
      props.text !== before ||
      !out?.text
    )
      return
    emit('update', out.text)
    toast.success(__('Texto cambiado. Revísalo antes de enviarlo.'), {
      action: {
        label: __('Deshacer'),
        onClick: () => {
          if (name === props.referenceName && props.text === out.text)
            emit('update', before)
        },
      },
      duration: 8000,
    })
  } catch (failure) {
    toast.error(
      errorText(failure, __('No se pudo reescribir en este momento.')),
    )
  } finally {
    busy.value = false
  }
}
</script>
