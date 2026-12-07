<template>
  <!-- «Pedir al proveedor»: the assistant's own card (pedir_factura_al_proveedor)
       shown first, nothing leaves before «Enviar». By mail the business's
       account sends it; by WhatsApp «Enviar» opens the person's own WhatsApp
       with the message ready, and the bill records that it was asked. -->
  <BottomSheet
    :open="open"
    :title="__('Ask the supplier for the CFDI')"
    :subtitle="party"
    :dismissible="!busy"
    @update:open="(v) => !busy && emit('update:open', v)"
  >
    <div class="space-y-4 pb-2" data-testid="request-cfdi">
      <p v-if="loading" role="status" class="text-base text-ink-gray-6">
        {{ __('Loading…') }}
      </p>
      <template v-else-if="preview">
        <div
          v-if="ready.length > 1"
          class="flex flex-wrap gap-2"
          role="radiogroup"
          :aria-label="__('How it goes')"
        >
          <button
            v-for="option in ready"
            :key="option.canal"
            type="button"
            role="radio"
            :aria-checked="preview.data?.canal === option.canal"
            :class="chipClass(preview.data?.canal === option.canal)"
            :data-canal="option.canal"
            @click="load(option.canal)"
          >
            {{ channelLabel(option.canal) }}
          </button>
        </div>
        <p v-if="preview.error" role="alert" class="text-base text-ink-red-7">
          {{ preview.error }}
        </p>
        <template v-else>
          <p class="text-sm text-ink-gray-7">
            {{ __('To {0}', [preview.data.destino]) }}
          </p>
          <pre
            class="whitespace-pre-wrap break-words rounded-6 bg-surface-gray-2 p-3 font-sans text-base text-ink-gray-9"
            data-request-text
            >{{ preview.data.texto }}</pre
          >
        </template>
        <p v-if="problem" role="alert" class="text-sm text-ink-red-7">
          {{ problem }}
        </p>
      </template>
      <p v-else-if="problem" role="alert" class="text-sm text-ink-red-7">
        {{ problem }}
      </p>
    </div>
    <template #actions>
      <button
        type="button"
        :class="['press', BTN.text]"
        :disabled="busy"
        @click="emit('update:open', false)"
      >
        {{ __('Cancel', null, 'Gastos') }}
      </button>
      <a
        v-if="sendable && preview.data.canal === 'whatsapp'"
        :href="preview.data.enlace"
        target="_blank"
        rel="noopener"
        :class="['press', BTN.filled]"
        data-request-send
        @click="send"
      >
        {{ __('Send') }}
      </a>
      <button
        v-else-if="sendable"
        type="button"
        :class="['press', BTN.filled]"
        :disabled="busy"
        data-request-send
        @click="send"
      >
        {{ __('Send') }}
      </button>
    </template>
  </BottomSheet>
</template>
<script setup>
import { computed, ref, watch } from 'vue'
import { toast } from 'frappe-ui'
import { BottomSheet } from '@/components/ui'
import { chipClass } from '@/components/ui/chipClass'
import { BTN } from '@/documentos/tools'
import { outcomeUnknown, problemOf, requestId } from '@/composables/useGastos'
import { facturaApi } from '@/composables/useFacturaCompra'

const props = defineProps({
  open: { type: Boolean, default: false },
  name: { type: String, required: true },
  party: { type: String, default: '' },
})
const emit = defineEmits(['update:open', 'sent'])
const preview = ref(null)
const loading = ref(false)
const busy = ref(false)
const problem = ref('')
let rid = null

const ready = computed(() =>
  (preview.value?.channels || []).filter((c) => c.listo),
)
const sendable = computed(
  () => preview.value && !preview.value.error && preview.value.data?.canal,
)
function channelLabel(canal) {
  return canal === 'correo' ? __('Email') : 'WhatsApp'
}

async function load(canal = '') {
  loading.value = !preview.value
  problem.value = ''
  rid = null
  try {
    preview.value = await facturaApi('request_preview', {
      name: props.name,
      canal,
    })
  } catch (error) {
    preview.value = null
    problem.value = problemOf(error).detail
  } finally {
    loading.value = false
  }
}
watch(
  () => props.open,
  (value) => {
    if (!value) return
    preview.value = null
    load()
  },
  { immediate: true },
)

// The WhatsApp link opens from the tap itself (a browser lets only a tap open
// a window); the request is recorded at the same time.
async function send() {
  busy.value = true
  problem.value = ''
  rid ||= requestId()
  try {
    await facturaApi('request_send', {
      request_id: rid,
      name: props.name,
      canal: preview.value.data.canal,
    })
    rid = null
    toast.success(
      preview.value.data.canal === 'correo'
        ? __('CFDI asked for by email')
        : __('Send the message from your WhatsApp'),
    )
    emit('sent')
    emit('update:open', false)
  } catch (error) {
    if (!outcomeUnknown(error)) rid = null
    problem.value = problemOf(error).detail
  } finally {
    busy.value = false
  }
}
</script>
