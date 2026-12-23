<template>
  <!-- One contract: what it charges, what it is owed (each unpaid invoice
       opens), and what can be done with it. Cancelling is two taps in place. -->
  <StatusChip
    v-if="contract.status_key !== 'active'"
    :label="contract.status_label"
    :tone="TONES[contract.status_key] || 'neutral'"
  />
  <Cifras :items="figures" />
  <ListGroup v-if="contract.debts.length" tag="ul" data-adeudos>
    <li v-for="debt in contract.debts" :key="debt.invoice_name">
      <ListRow
        icon="lucide-file-text"
        :title="
          __('Due {0}', [formatDate(debt.due_date)], 'Ventas recurrentes')
        "
        :subtitle="debt.invoice_name"
        :meta="
          debt.outstanding_amount
            ? formatMoney(debt.outstanding_amount, debt.currency)
            : ''
        "
        :to="documentRoute('Sales Invoice', debt.invoice_name, { boot })"
      />
    </li>
  </ListGroup>
  <ListGroup data-pasos>
    <ListRow
      v-if="canWrite && contract.can_upgrade"
      icon="lucide-repeat"
      :title="__('Change plan', null, 'Ventas recurrentes')"
      data-paso="plan"
      @click="emit('plan')"
    />
    <ListRow
      v-if="canWrite && contract.can_pause"
      icon="lucide-pause"
      :title="__('Pause charges', null, 'Ventas recurrentes')"
      data-paso="pausar"
      @click="emit('state', 'pause')"
    />
    <ListRow
      icon="lucide-file-text"
      :title="__('Open the contract', null, 'Ventas recurrentes')"
      :to="documentRoute('Subscription', contract.name, { boot })"
      data-paso="contrato"
    />
    <ListRow
      v-if="canWrite && contract.can_cancel"
      icon="lucide-circle-x"
      :title="
        sure
          ? __('Yes, cancel it', null, 'Ventas recurrentes')
          : __('Cancel subscription', null, 'Ventas recurrentes')
      "
      :subtitle="
        sure
          ? __(
              'It stops renewing and cannot be resumed',
              null,
              'Ventas recurrentes',
            )
          : ''
      "
      :subtitle-tone="sure ? 'danger' : ''"
      data-paso="cancelar"
      @click="cancel"
      @blur="sure = false"
    />
  </ListGroup>
</template>
<script setup>
import { computed, ref, watch } from 'vue'
import { ListGroup, ListRow, StatusChip } from '@/components/ui'
import { shellBoot as boot } from '@/composables/muelleShell'
import { documentRoute } from '@/documentos/registry'
import { formatDate, formatMoney } from '@/utils/display'
import Cifras from './Cifras.vue'
import { cycleWord } from './suscripciones'

const props = defineProps({
  contract: { type: Object, required: true },
  canWrite: { type: Boolean, default: false },
})
const emit = defineEmits(['plan', 'state'])

const TONES = {
  paused: 'warning',
  trial: 'warning',
  past_due: 'danger',
  cancelled: 'neutral',
}
const upper = (word) => word.charAt(0).toUpperCase() + word.slice(1)
const figures = computed(() => {
  const row = props.contract
  const out = [
    {
      key: 'importe',
      label: upper(cycleWord(row.billing_cycle)),
      value: formatMoney(row.amount, row.currency),
    },
  ]
  if (row.billing_cycle !== 'monthly')
    out.push({
      key: 'mes',
      label: upper(cycleWord('monthly')),
      value: formatMoney(row.mrr_amount, row.currency),
    })
  if (row.next_renewal_date && row.status_key !== 'cancelled')
    out.push({
      key: 'renueva',
      label:
        row.days_to_renewal < 0
          ? __('It was due', null, 'Ventas recurrentes')
          : __('It renews', null, 'Ventas recurrentes'),
      value: formatDate(row.next_renewal_date),
    })
  return out
})

const sure = ref(false)
watch(
  () => props.contract.name,
  () => (sure.value = false),
)
function cancel() {
  if (!sure.value) {
    sure.value = true
    return
  }
  sure.value = false
  emit('state', 'cancel')
}
</script>
