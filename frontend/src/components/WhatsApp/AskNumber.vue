<!-- WhatsApp's own «share my number» button, for a customer who hides theirs
     (crm.api.whatsapp_number). Draws nothing once the number is known. -->
<template>
  <button
    v-if="isUserId(customer)"
    type="button"
    class="inline-flex min-h-11 items-center gap-2 rounded-full border border-outline-gray-2 bg-surface-base px-4 text-sm font-medium text-ink-gray-8 hover:bg-surface-gray-2 disabled:text-ink-gray-5 sm:min-h-8"
    :disabled="busy || asked.has(customer)"
    data-testid="ask-number"
    @click="ask"
  >
    <LucideCheck v-if="asked.has(customer)" class="size-4" />
    <LucidePhone v-else class="size-4" />
    {{
      asked.has(customer) ? __('Number requested') : __('Ask for their number')
    }}
  </button>
</template>

<script>
import { reactive } from 'vue'

// Kept while the app is open: going to another chat and back does not offer it twice.
const asked = reactive(new Set())
</script>

<script setup>
import { ref } from 'vue'
import { call, toast } from 'frappe-ui'
import LucideCheck from '~icons/lucide/check'
import LucidePhone from '~icons/lucide/phone'
import { newRequestId } from '@/composables/useTapWrites'
import { isUserId } from '@/utils/whatsappPeer'
import { errorText } from '@/utils/errorText'

const props = defineProps({ customer: { type: String, default: '' } })
const emit = defineEmits(['asked'])

const busy = ref(false)
// A lost answer is asked again with the same id, so the customer gets one question.
let request = null

async function ask() {
  const customer = props.customer
  if (request?.customer !== customer) request = { customer, id: newRequestId() }
  busy.value = true
  try {
    await call('crm.api.whatsapp_number.ask', {
      customer,
      request_id: request.id,
    })
    asked.add(customer)
    request = null
    emit('asked')
  } catch (error) {
    toast.error(errorText(error, __('Could not ask for the number.')))
  } finally {
    busy.value = false
  }
}
</script>
