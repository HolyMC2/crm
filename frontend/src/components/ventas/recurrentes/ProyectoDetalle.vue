<template>
  <!-- One project's money: what came in, what it cost and what is left, the
       budget as a track, and the hours nobody has invoiced. -->
  <Cifras :items="figures" />
  <div v-if="project.budget > 0" class="space-y-1.5" data-presupuesto>
    <div class="flex justify-between gap-2 text-sm text-ink-gray-7">
      <span
        >{{ __('Budget', null, 'Ventas recurrentes') }}
        <span class="num text-ink-gray-9">{{
          formatMoney(project.budget, currency)
        }}</span></span
      >
      <span class="num font-medium" :class="spent.ink">{{
        percent(project.budget_utilization_pct)
      }}</span>
    </div>
    <div
      class="h-2 w-full overflow-hidden rounded-full bg-surface-gray-2"
      role="progressbar"
      :aria-valuenow="Math.round(project.budget_utilization_pct)"
      aria-valuemin="0"
      aria-valuemax="100"
      :aria-label="__('Budget spent', null, 'Ventas recurrentes')"
    >
      <div
        class="h-full rounded-full"
        :class="spent.fill"
        :style="{
          width: `${Math.min(100, Math.max(0, project.budget_utilization_pct))}%`,
        }"
      />
    </div>
  </div>
  <ListGroup>
    <ListRow
      v-if="project.logged_hours > 0"
      icon="lucide-clock"
      :title="__('Labour', null, 'Ventas recurrentes')"
      :subtitle="hours(project.logged_hours)"
      :meta="
        project.labor_cost > 0 ? formatMoney(project.labor_cost, currency) : ''
      "
      data-mano-de-obra
    />
    <ListRow
      v-if="project.supplier_expenses > 0"
      icon="lucide-receipt"
      :title="__('Purchases', null, 'Ventas recurrentes')"
      :meta="formatMoney(project.supplier_expenses, currency)"
    />
    <ListRow
      v-if="canLog && project.status !== 'Cancelled'"
      icon="lucide-plus"
      :title="__('Log hours', null, 'Ventas recurrentes')"
      data-registrar
      @click="emit('hours')"
    />
    <ListRow
      icon="lucide-folder-kanban"
      :title="__('Open the project', null, 'Ventas recurrentes')"
      :to="documentRoute('Project', project.name, { boot })"
      data-abrir
    />
  </ListGroup>
</template>
<script setup>
import { computed } from 'vue'
import { ListGroup, ListRow } from '@/components/ui'
import { shellBoot as boot } from '@/composables/muelleShell'
import { documentRoute } from '@/documentos/registry'
import { formatMoney } from '@/utils/display'
import { formatCurrencyCompact } from '@/utils/tenantFormat'
import Cifras from './Cifras.vue'
import { hours, marginTone, percent } from './proyectos'

const props = defineProps({
  project: { type: Object, required: true },
  currency: { type: String, default: '' },
  canLog: { type: Boolean, default: false },
})
const emit = defineEmits(['hours'])

const figures = computed(() => {
  const p = props.project
  const short = (value) => formatCurrencyCompact(value, props.currency)
  const out = [
    {
      key: 'facturado',
      label: __('Invoiced', null, 'Ventas recurrentes'),
      value: short(p.billed_revenue),
    },
  ]
  if (p.actual_cost !== undefined)
    out.push(
      {
        key: 'costo',
        label: __('Cost', null, 'Ventas recurrentes'),
        value: short(p.actual_cost),
      },
      {
        key: 'margen',
        label: p.billed_revenue
          ? `${__('Margin', null, 'Ventas recurrentes')} ${percent(p.gross_margin_pct)}`
          : __('Margin', null, 'Ventas recurrentes'),
        value: short(p.gross_margin),
        tone: marginTone(p),
      },
    )
  return out
})
const spent = computed(() => {
  const used = props.project.budget_utilization_pct
  if (used > 100) return { ink: 'text-ink-red-7', fill: 'bg-surface-red-5' }
  if (used >= 80) return { ink: 'text-ink-amber-8', fill: 'bg-surface-amber-5' }
  return { ink: 'text-ink-green-8', fill: 'bg-surface-green-5' }
})
</script>
