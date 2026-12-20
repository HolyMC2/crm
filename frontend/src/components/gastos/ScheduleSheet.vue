<template>
  <!-- «Programar pago»: the day it gets paid and who pays it. The payer gets
       the pendiente for that day; Compras › Facturas and the morning round
       order the bill by it. It closes at the tap (the page saves it); a
       refusal opens it again as typed (`kept`), with why. -->
  <BottomSheet
    :open="open"
    :title="__('Schedule payment')"
    :subtitle="party"
    @update:open="(v) => emit('update:open', v)"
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
    </div>
    <template #actions>
      <!-- in the foot, so a sheet that comes back refused shows why at once -->
      <p
        v-if="problem"
        role="alert"
        class="text-sm text-ink-red-7"
        data-schedule-problem
      >
        {{ problem }}
      </p>
      <button
        v-if="options?.schedule"
        type="button"
        :class="['press', BTN.text]"
        data-schedule-clear
        @click="save(true)"
      >
        {{ __('Take back the plan') }}
      </button>
      <button
        type="button"
        :class="['press', BTN.filled]"
        :disabled="!form.date || !form.payer"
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
import { BottomSheet, DateField, Field } from '@/components/ui'
import { BTN } from '@/documentos/tools'
import { problemOf } from '@/composables/useGastos'
import { facturaApi } from '@/composables/useFacturaCompra'

const props = defineProps({
  open: { type: Boolean, default: false },
  name: { type: String, required: true },
  party: { type: String, default: '' },
  // A refused save: { options, form, problem, rid } (rid while its answer is unknown).
  kept: { type: Object, default: null },
})
const emit = defineEmits(['update:open', 'save'])
const options = ref(null)
const loading = ref(false)
const problem = ref('')
const form = reactive({ date: '', payer: '', note: '' })

watch(
  () => props.open,
  async (value) => {
    if (!value) return
    problem.value = ''
    if (props.kept) {
      options.value = props.kept.options
      Object.assign(form, props.kept.form)
      problem.value = props.kept.problem || ''
      return
    }
    loading.value = true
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

// The page saves it: the sheet closes at the tap. The same plan asked again
// after a lost answer carries its request id, so the server answers it once.
function save(clear) {
  const typed = { ...form }
  const kept = props.kept
  const same =
    kept?.rid &&
    ['date', 'payer', 'note'].every((key) => kept.form[key] === typed[key])
  emit('save', {
    clear,
    form: typed,
    options: options.value,
    payerName:
      options.value?.payers.find((p) => p.user === typed.payer)?.full_name ||
      '',
    rid: same && !clear ? kept.rid : null,
  })
  emit('update:open', false)
}
</script>
