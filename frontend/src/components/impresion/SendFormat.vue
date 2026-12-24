<!-- What the customer will receive, before it is sent: the page itself in the
     format it goes out in, the shop's formats to choose from, and the whole page
     (with its zoom and its PDF) one tap away. The last choice stays for the next
     document of that kind. -->
<template>
  <section class="space-y-1" data-testid="send-format">
    <div
      v-if="formats.length > 1 || more > 0"
      role="group"
      :aria-label="__('Formato')"
      class="flex flex-wrap gap-x-2"
    >
      <button
        v-for="f in formatChips(formats, format)"
        :key="f.value"
        type="button"
        :class="chipClass(f.value === format)"
        :aria-pressed="String(f.value === format)"
        :data-formato="f.value"
        @click="pick(f.value)"
      >
        {{ f.label }}
      </button>
      <button
        v-if="more > 0"
        type="button"
        :class="chipClass(false)"
        data-testid="send-format-more"
        @click="showAll"
      >
        {{ __('Otros formatos') }}
        <span class="num font-normal">{{ more }}</span>
      </button>
    </div>

    <p
      v-if="error"
      role="alert"
      class="rounded-6 bg-surface-amber-2 px-3 py-2 text-sm text-ink-amber-9"
      data-testid="send-format-error"
    >
      {{ error }}
    </p>
    <div
      v-else
      class="relative h-72 w-full overflow-hidden rounded-6 bg-surface-gray-2"
      :aria-busy="loading ? 'true' : undefined"
      data-testid="send-format-page"
    >
      <span v-if="!srcdoc" class="skel absolute inset-4 rounded-4" />
      <PreviewFrame
        v-else
        class="pointer-events-none"
        :srcdoc="srcdoc"
        :loading="loading"
        :title="__('Vista previa')"
      />
      <button
        type="button"
        class="absolute inset-0"
        :aria-label="__('Ver completo')"
        data-testid="send-format-whole"
        @click="openWhole(false)"
      />
      <span
        class="pointer-events-none absolute inset-x-0 bottom-0 flex flex-wrap justify-center gap-2 bg-gradient-to-t from-black/40 to-transparent pb-2 pt-8"
      >
        <span
          class="ui-inverse inline-flex min-h-11 items-center gap-1.5 rounded-full px-4 text-sm font-medium"
          aria-hidden="true"
        >
          <span class="lucide-maximize-2 size-4" />
          {{ __('Ver completo') }}
        </span>
        <button
          v-if="page?.pide"
          type="button"
          class="ui-inverse press pointer-events-auto inline-flex min-h-11 items-center gap-1.5 rounded-full px-4 text-sm font-medium"
          data-testid="send-format-change"
          @click="openWhole(true)"
        >
          <span class="lucide-sparkles size-4" aria-hidden="true" />
          {{ __('Cambiar con Muelle') }}
        </button>
      </span>
    </div>

    <PrintPreview
      v-if="wanted"
      v-model:open="whole"
      sends
      :doctype="doctype"
      :name="name"
      :formato="format"
      :formats="formats"
      :title="title || name"
      :asking="asking"
      @update:formato="pick"
      @saved="added"
    />
  </section>
</template>

<script setup>
import { computed, defineAsyncComponent, ref, watch } from 'vue'
import { chipClass } from '@/components/ui'
import { errorText } from '@/documentos/api'
import { useSendFormat } from '@/composables/sendFormat'
import { impresionApi } from './api'
import { formatChips, previewDocument } from './impresion'
import PreviewFrame from './PreviewFrame.vue'

const PrintPreview = defineAsyncComponent(() => import('./PrintPreview.vue'))

const props = defineProps({
  doctype: { type: String, required: true },
  name: { type: String, required: true },
  title: { type: String, default: '' },
  /** The format it goes out in when nobody chooses, as the server says. */
  usual: { type: String, default: '' },
})
/** v-model:format, what the send carries. */
const chosen = defineModel('format', { type: String, default: '' })

const { added, format, formats, more, pick, showAll } = useSendFormat(
  () => props.doctype,
  () => props.usual,
)
watch(format, (name) => (chosen.value = name), { immediate: true })

const page = ref(null)
const loading = ref(false)
const error = ref('')
const wanted = ref(false)
const whole = ref(false)
const asking = ref(false)
function openWhole(ask) {
  asking.value = ask
  whole.value = wanted.value = true
}
const srcdoc = computed(() =>
  page.value?.html ? previewDocument(page.value) : '',
)
let asked = 0
watch(
  () => [props.doctype, props.name, format.value],
  async ([doctype, name, formato], before) => {
    const mine = ++asked
    // another document's page never stands in for this one
    if (before && (before[0] !== doctype || before[1] !== name))
      page.value = null
    if (!name) return
    loading.value = true
    error.value = ''
    try {
      const out = await impresionApi('vista_previa', {
        doctype,
        name,
        formato: formato || undefined,
        membrete: 1,
      })
      if (mine !== asked) return
      page.value = out
      // a damaged format answers with its own sentence; the others still go
      const damaged = out?.error
      if (damaged) error.value = damaged.message
    } catch (e) {
      if (mine === asked) error.value = errorText(e)
    } finally {
      if (mine === asked) loading.value = false
    }
  },
  { immediate: true },
)
</script>
