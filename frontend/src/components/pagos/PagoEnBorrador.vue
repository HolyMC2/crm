<template>
  <!-- A payment someone already left in draft for these invoices: confirm that
       one instead of paying them again. -->
  <RouterLink
    v-for="d in waiting"
    :key="d.name"
    :to="
      documentRoute('Payment Entry', d.name, { hint: { payment_type: kind } })
    "
    class="press flex min-h-11 items-center gap-3 rounded-6 bg-surface-amber-1 px-4 py-2 text-base text-ink-amber-8"
    data-pago-en-borrador
  >
    <span class="min-w-0 flex-1">{{
      __(
        '{0} from {1} is already in draft for these invoices',
        [formatCurrency(d.amount, d.currency), d.by],
        'Pagos',
      )
    }}</span>
    <span class="lucide-chevron-right size-5 flex-none" aria-hidden="true" />
  </RouterLink>
</template>

<script setup>
import { computed } from 'vue'
import { RouterLink } from 'vue-router'
import { documentRoute } from '@/documentos/registry'
import { formatCurrency } from '@/utils/tenantFormat'

const props = defineProps({
  // the server's drafts of this customer or supplier (doco pago_repartido.py)
  drafts: { type: Array, default: () => [] },
  // the invoices on screen
  invoices: { type: Array, required: true },
  // Receive (a customer's payment) or Pay (to a supplier)
  kind: { type: String, default: 'Receive' },
})
const waiting = computed(() =>
  props.drafts.filter((d) =>
    d.invoices.some((row) => props.invoices.includes(row.invoice)),
  ),
)
</script>
