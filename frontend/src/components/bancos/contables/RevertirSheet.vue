<template>
  <!-- Undoing a posted entry: the opposite entry, on the day chosen here. -->
  <BottomSheet
    v-model:open="open"
    :title="__('Reverse the entry', null, 'Contabilidad')"
    :subtitle="
      __(
        'A new entry with its debits and credits swapped cancels {0}.',
        [row.name],
        'Contabilidad',
      )
    "
    :dismissible="!saving"
  >
    <div class="space-y-3" data-revert-sheet>
      <p
        v-if="problem"
        role="alert"
        class="rounded-6 bg-surface-red-1 p-3 text-base text-ink-red-7"
        data-revert-error
      >
        {{ problem }}
      </p>
      <div class="flex items-start justify-between gap-3 text-md">
        <span class="min-w-0 break-words text-ink-gray-9">{{
          row.user_remark || voucherTypeLabel(row.voucher_type)
        }}</span>
        <span class="num whitespace-nowrap font-semibold text-ink-gray-9">{{
          money(row.total_debit, currency)
        }}</span>
      </div>
      <DateField
        v-model="date"
        :label="__('Date of the reversal', null, 'Contabilidad')"
        mode="date"
        required
      />
    </div>
    <template #actions>
      <Button
        variant="solid"
        theme="red"
        size="lg"
        :disabled="!date || saving"
        :loading="saving"
        :label="__('Reverse the entry', null, 'Contabilidad')"
        data-revert-confirm
        @click="confirm"
      />
    </template>
  </BottomSheet>
</template>

<script setup>
import { ref, watch } from 'vue'
import { BottomSheet, Button, DateField } from '@/components/ui'
import { errorText, money } from '@/components/bancos/bancos'
import { todayIso } from '@/components/bancos/contables/periodos'
import {
  newRequestId,
  polizasApi,
  voucherTypeLabel,
} from '@/components/bancos/contables/poliza'

const props = defineProps({
  row: { type: Object, required: true },
  company: { type: String, default: '' },
  currency: { type: String, default: '' },
})
const emit = defineEmits(['saved'])
const open = defineModel('open', { type: Boolean, default: false })

const date = ref(todayIso())
const saving = ref(false)
const problem = ref('')
const requestId = ref('')
watch(
  open,
  (is) => {
    if (!is) return
    date.value = todayIso()
    problem.value = ''
    requestId.value = newRequestId('rev')
  },
  { immediate: true },
)

async function confirm() {
  if (!date.value || saving.value) return
  saving.value = true
  problem.value = ''
  try {
    const reversal = await polizasApi('revertir_poliza', {
      company: props.company,
      name: props.row.name,
      posting_date: date.value,
      request_id: requestId.value,
    })
    open.value = false
    emit(
      'saved',
      __(
        'Entry {0} reversed with {1}.',
        [props.row.name, reversal.name],
        'Contabilidad',
      ),
    )
  } catch (error) {
    problem.value = errorText(error)
  } finally {
    saving.value = false
  }
}
</script>
