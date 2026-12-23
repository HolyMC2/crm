<template>
  <!-- One sale from the quote to the money: how much of each part is done,
       what is missing, and every document behind a step, one tap away. -->
  <Cifras :items="figures" />
  <ul
    v-if="sale.gaps?.length"
    class="space-y-1 rounded-6 bg-surface-amber-1 px-4 py-3 text-sm text-ink-amber-8"
    data-faltantes
  >
    <li v-for="gap in sale.gaps" :key="gap">{{ gap }}</li>
  </ul>
  <ListGroup tag="ol" data-testid="chain-detail-content">
    <li v-for="step in steps" :key="step.key">
      <ListRow
        :title="step.title"
        :subtitle="step.subtitle"
        :meta="step.meta"
        :to="step.to"
        :data-stage="step.stage"
      >
        <template #leading>
          <span
            :class="[ICON[step.status] || ICON.pendiente, 'size-5 flex-none']"
            aria-hidden="true"
          />
        </template>
      </ListRow>
    </li>
  </ListGroup>
</template>
<script setup>
import { computed } from 'vue'
import { ListGroup, ListRow } from '@/components/ui'
import { shellBoot } from '@/composables/muelleShell'
import { documentRoute } from '@/documentos/registry'
import { formatDate, formatMoney } from '@/utils/display'
import Cifras from './Cifras.vue'
import { percent } from './proyectos'

const props = defineProps({ sale: { type: Object, required: true } })
const ICON = {
  completado: 'lucide-circle-check text-ink-green-8',
  parcial: 'lucide-circle-dashed text-ink-amber-8',
  pendiente: 'lucide-circle text-ink-gray-5',
}
const figures = computed(() => [
  {
    key: 'entregado',
    label: __('Delivered', null, 'Ventas recurrentes'),
    value: percent(props.sale.pct_delivered),
  },
  {
    key: 'facturado',
    label: __('Invoiced', null, 'Ventas recurrentes'),
    value: percent(props.sale.pct_billed),
  },
  {
    key: 'cobrado',
    label: __('Collected', null, 'Ventas recurrentes'),
    value: percent(props.sale.pct_paid),
  },
])
// A step with several documents (two deliveries) gives each its own row.
const steps = computed(() =>
  (props.sale.stages || []).flatMap((stage) => {
    const names = stage.references?.length
      ? stage.references
      : stage.reference
        ? [stage.reference]
        : ['']
    return names.map((name, i) => ({
      key: `${stage.key} ${name}`,
      stage: stage.key,
      status: stage.status,
      title: stage.label,
      subtitle: name
        ? [name, stage.date && i === 0 ? formatDate(stage.date) : '']
            .filter(Boolean)
            .join(', ')
        : stage.direct_order
          ? __('Ordered without a quote', null, 'Ventas recurrentes')
          : __('Not yet', null, 'Ventas recurrentes'),
      meta:
        name && i === 0 && stage.amount
          ? formatMoney(stage.amount, props.sale.currency)
          : '',
      to: name
        ? documentRoute(stage.doctype, name, { boot: shellBoot.value })
        : null,
    }))
  }),
)
</script>
