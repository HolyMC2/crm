<template>
  <!-- The reminder for who owes a renewal: the words are ready to edit, and
       the button opens the person's WhatsApp or mail with them written.
       Nothing leaves until the worker sends it there. -->
  <BottomSheet
    :open="open"
    :title="__('Remind of the payment', null, 'Ventas recurrentes')"
    :subtitle="draft?.recipient_name || contract?.customer_name || ''"
    @update:open="(value) => emit('update:open', value)"
  >
    <div class="space-y-3">
      <Segmented
        v-model="channel"
        :options="CHANNELS"
        :label="__('How to remind', null, 'Ventas recurrentes')"
      />
      <p v-if="problem" role="alert" class="text-sm text-ink-red-7">
        {{ problem }}
      </p>
      <Field
        v-if="channel === 'email'"
        v-model="subject"
        :label="__('Subject', null, 'Ventas recurrentes')"
        data-asunto
      />
      <Field
        v-model="message"
        type="textarea"
        :label="__('Message', null, 'Ventas recurrentes')"
        :rows="8"
        :disabled="!draft"
        data-mensaje
      />
      <p
        v-if="draft && !href"
        class="text-sm text-ink-gray-7"
        data-sin-contacto
      >
        {{
          channel === 'email'
            ? __(
                'This customer has no email. Copy the message.',
                null,
                'Ventas recurrentes',
              )
            : __(
                'This customer has no mobile number. Copy the message.',
                null,
                'Ventas recurrentes',
              )
        }}
      </p>
    </div>
    <template #actions>
      <Button
        :label="
          copied
            ? __('Copied', null, 'Ventas recurrentes')
            : __('Copy', null, 'Ventas recurrentes')
        "
        :disabled="!draft"
        data-copiar
        @click="copy"
      />
      <Button
        v-if="href"
        variant="solid"
        :label="
          channel === 'email'
            ? __('Open the email', null, 'Ventas recurrentes')
            : __('Open WhatsApp', null, 'Ventas recurrentes')
        "
        data-abrir
        @click="openChannel"
      />
    </template>
  </BottomSheet>
</template>
<script setup>
import { computed, ref, watch } from 'vue'
import { call } from 'frappe-ui'
import { BottomSheet, Button, Field, Segmented } from '@/components/ui'
import { waLink } from '@/composables/useCobranza'
import { errorText } from '@/utils/errorText'

const props = defineProps({
  open: { type: Boolean, default: false },
  contract: { type: Object, default: null },
})
const emit = defineEmits(['update:open'])

const CHANNELS = [
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'email', label: __('Email', null, 'Ventas recurrentes') },
]
const channel = ref('whatsapp')
const draft = ref(null)
const subject = ref('')
const message = ref('')
const problem = ref('')
const copied = ref(false)
let ticket = 0

const href = computed(() => {
  if (!draft.value) return ''
  if (channel.value === 'email') {
    const to = draft.value.recipient_contact
    return to
      ? `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject.value)}&body=${encodeURIComponent(message.value)}`
      : ''
  }
  return draft.value.wa_digits
    ? waLink(draft.value.wa_digits, message.value)
    : ''
})

async function read() {
  const mine = ++ticket
  draft.value = null
  problem.value = ''
  copied.value = false
  message.value = ''
  try {
    const got = await call(
      'doco.workspaces.suscripciones_ventas.preparar_aviso_renovacion',
      { subscription_name: props.contract.name, canal: channel.value },
    )
    if (mine !== ticket) return
    draft.value = got
    subject.value = got?.subject || ''
    message.value = got?.message || ''
  } catch (error) {
    if (mine === ticket)
      problem.value = errorText(
        error,
        __(
          'The reminder could not be written. Try again.',
          null,
          'Ventas recurrentes',
        ),
      )
  }
}
function openChannel() {
  window.open(href.value, '_blank', 'noopener')
  emit('update:open', false)
}
async function copy() {
  try {
    await navigator.clipboard.writeText(message.value)
    copied.value = true
  } catch {
    problem.value = __(
      'Your browser did not copy it. Select the message and copy it.',
      null,
      'Ventas recurrentes',
    )
  }
}
watch(
  [() => props.open, () => props.contract?.name, channel],
  ([on]) => {
    if (on) read()
  },
  { immediate: true },
)
</script>
