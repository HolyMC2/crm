<template>
  <!-- Customers' calls to each WhatsApp number (crm.api.whatsapp_calls.turn):
       the switch acts at once, because Meta answers whether it could. -->
  <section
    v-if="numbers.length"
    :aria-labelledby="id"
    class="flex flex-col gap-2"
    data-whatsapp-calls
  >
    <h3 :id="id" class="title-face text-lg font-semibold">
      {{ __('WhatsApp calls') }}
    </h3>
    <SettingSwitch
      v-for="line in numbers"
      :key="line.account"
      :model-value="line.on"
      :label="line.number ? formatPhone(line.number) : line.label"
      :description="
        line.on
          ? ''
          : __(
              'Customers call your WhatsApp number and your team answers in Muelle.',
            )
      "
      :blocked="line.problem"
      :disabled="busy === line.account"
      :data-line="line.account"
      @update:model-value="(on) => turn(line, on)"
    />
    <SettingSwitch
      v-if="numbers.some((line) => line.on) && 'call_record_whatsapp' in doc"
      v-model="doc.call_record_whatsapp"
      :label="__('Record WhatsApp calls')"
      data-record
    />
    <p v-if="error" role="alert" class="text-p-sm text-ink-red-7">
      {{ error }}
    </p>
  </section>
</template>
<script setup>
import { onMounted, ref, useId } from 'vue'
import { call } from 'frappe-ui'
import { loadShell } from '@/composables/muelleShell'
import { errorText } from '@/utils/errorText'
import { formatPhone } from '@/composables/crmFormat'
import SettingSwitch from './SettingSwitch.vue'

const doc = defineModel('doc', { type: Object, required: true })
const emit = defineEmits(['changed'])
const API = 'crm.api.whatsapp_calls.'
const id = useId()
const numbers = ref([])
const busy = ref('')
const error = ref('')

onMounted(async () => {
  numbers.value = (await call(API + 'numbers').catch(() => null)) || []
})

async function turn(line, on) {
  busy.value = line.account
  error.value = ''
  try {
    numbers.value = await call(API + 'turn', { account: line.account, on })
    emit('changed')
    // This tab rings from now on, without a reload.
    loadShell({ refresh: true })
  } catch (e) {
    error.value = errorText(
      e,
      __('The change was not saved. Check your connection and try again.'),
    )
    // The switch goes back to what Meta has.
    numbers.value = [...numbers.value]
  } finally {
    busy.value = ''
  }
}
</script>
