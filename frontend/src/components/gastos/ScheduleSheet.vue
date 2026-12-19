<template>
  <!-- «Programar pago»: the day it gets paid and who pays it. The payer gets
       the pendiente for that day; Compras › Facturas and the morning round
       order the bill by it. -->
  <BottomSheet
    :open="open"
    :title="__('Schedule payment')"
    :subtitle="party"
    :dismissible="!busy"
    @update:open="(v) => !busy && emit('update:open', v)"
  >
    <div class="space-y-4 pb-2" data-testid="schedule-sheet">
      <p v-if="loading" role="status" class="text-base text-ink-gray-6">
        {{ __('Loading…') }}
      </p>
      <template v-else-if="options">
        <DateField v-model="form.date" :label="__('Pay on')" required />
        <Field
          v-model="form.payer"
          type="select"
          :label="__('Who pays it')"
          :placeholder="__('Choose who pays it')"
          :options="
            options.payers.map((p) => ({
              label:
                p.user === options.me
                  ? __('Me ({0})', [p.full_name])
                  : p.full_name,
              value: p.user,
            }))
          "
        />
        <Field
          v-model="form.note"
          type="textarea"
          :rows="2"
          :label="__('Note for who pays it')"
        />
      </template>
      <p v-if="problem" role="alert" class="text-sm text-ink-red-7">
        {{ problem }}
      </p>
    </div>
    <template #actions>
      <button
        v-if="options?.schedule"
        type="button"
        :class="['press', BTN.text]"
        :disabled="busy"
        data-schedule-clear
        @click="save(true)"
      >
        {{ __('Take back the plan') }}
      </button>
      <button
        type="button"
        :class="['press', BTN.filled]"
        :disabled="busy || !form.date || !form.payer"
        data-schedule-save
        @click="save(false)"
      >
        {{ __('Schedule', null, 'Gastos') }}
      </button>
    </template>
  </BottomSheet>
</template>
<script setup>
import { reactive, ref, watch } from 'vue'
import { toast } from 'frappe-ui'
import { BottomSheet, DateField, Field } from '@/components/ui'
import { BTN } from '@/documentos/tools'
import { outcomeUnknown, problemOf, requestId } from '@/composables/useGastos'
import { facturaApi } from '@/composables/useFacturaCompra'

const props = defineProps({
  open: { type: Boolean, default: false },
  name: { type: String, required: true },
  party: { type: String, default: '' },
})
const emit = defineEmits(['update:open', 'saved'])
const options = ref(null)
const loading = ref(false)
const busy = ref(false)
const problem = ref('')
const form = reactive({ date: '', payer: '', note: '' })
let rid = null

watch(
  () => props.open,
  async (value) => {
    if (!value) return
    loading.value = true
    problem.value = ''
    rid = null
    try {
      options.value = await facturaApi('schedule_options', { name: props.name })
      Object.assign(form, {
        date: options.value.schedule?.date || options.value.today,
        payer:
          options.value.schedule?.payer ||
          (options.value.payers.some((p) => p.user === options.value.me)
            ? options.value.me
            : ''),
        note: '',
      })
    } catch (error) {
      options.value = null
      problem.value = problemOf(error).detail
    } finally {
      loading.value = false
    }
  },
  { immediate: true },
)

async function save(clear) {
  busy.value = true
  problem.value = ''
  rid ||= requestId()
  try {
    const answer = await facturaApi('schedule_payment', {
      request_id: rid,
      name: props.name,
      date: clear ? '' : form.date,
      payer: clear ? '' : form.payer,
      note: clear ? '' : form.note,
    })
    rid = null
    toast.success(
      clear ? __('The payment plan was taken back') : __('Payment scheduled'),
    )
    emit('saved', answer)
    emit('update:open', false)
  } catch (error) {
    if (!outcomeUnknown(error)) rid = null
    problem.value = problemOf(error).detail
  } finally {
    busy.value = false
  }
}
</script>
