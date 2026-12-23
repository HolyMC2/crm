<template>
  <!-- One lot or serial from its supplier to its customers: what to do about
       it first, then who has it, then how it got there. -->
  <section class="flex flex-col gap-3" data-tab-rastreo>
    <EmptyState
      v-if="read.error"
      state="error"
      :title="__('It could not be followed', null, CTX)"
      :message="read.error"
      :action="__('Retry', null, CTX)"
      data-trace-error
      @action="emit('retry')"
    />
    <div
      v-else-if="!trace"
      role="status"
      :aria-label="__('Following the lot…', null, CTX)"
      class="space-y-3"
    >
      <div class="skel h-28 rounded-7" />
      <div v-for="n in 4" :key="n" class="skel h-14 rounded-6" />
    </div>
    <EmptyState
      v-else-if="!trace.found"
      :title="__('No lot or serial «{0}»', [trace.query], CTX)"
      :message="__('Check the label: it has to be the whole code.', null, CTX)"
      data-trace-not-found
    />
    <template v-else>
      <div
        class="rounded-7 bg-surface-gray-1 px-4 py-3"
        role="status"
        data-recall-banner
      >
        <p
          class="text-2xl font-semibold leading-tight title-face"
          :class="TONE[alert.nivel_riesgo] || 'text-ink-gray-9'"
        >
          {{ verdict }}
        </p>
        <p class="mt-1 text-sm text-[var(--muelle-on-surface-variant)]">
          {{ trace.resumen.item_name }}, {{ facts }}
        </p>
        <Button
          v-if="canInspect"
          class="mt-3 min-h-11"
          :label="__('Inspect it', null, CTX)"
          data-inspect-traced-lot
          @click="
            emit('inspect', {
              item_code: trace.resumen.item_code,
              item_name: trace.resumen.item_name,
              batch_no: trace.resumen.batch_no,
            })
          "
        />
      </div>
      <ListGroup
        v-if="people.length"
        tag="ul"
        :aria-label="__('Who has it', null, CTX)"
        data-stage-clientes
      >
        <li v-for="one in people" :key="one.key">
          <ListRow
            :avatar="one.name"
            :title="one.name || __('Counter sale', null, CTX)"
            :subtitle="
              one.papers.length === 1
                ? formatDate(one.papers[0].fecha)
                : one.papers.map(paper).join(', ')
            "
            :meta="pieces(one.qty)"
            :to="one.id ? recordTo('Customer', one.id) : null"
          />
        </li>
      </ListGroup>
      <ListGroup
        tag="ul"
        :aria-label="__('How it got here', null, CTX)"
        data-recall-timeline
      >
        <li v-for="(event, index) in life" :key="index">
          <ListRow v-bind="rowOf(event)">
            <template v-if="event.kind === 'check'" #trailing>
              <StatusChip
                :label="
                  event.status === 'Rejected'
                    ? __('Rejected', null, CTX)
                    : __('Approved', null, CTX)
                "
                :tone="event.status === 'Rejected' ? 'danger' : 'success'"
              />
            </template>
          </ListRow>
        </li>
      </ListGroup>
    </template>
  </section>
</template>

<script setup>
import { computed } from 'vue'
import {
  Button,
  EmptyState,
  ListGroup,
  ListRow,
  StatusChip,
} from '@/components/ui'
import { storeName } from '@/documentos/profiles/_generic'
import { formatDate } from '@/utils/display'
import { CTX, pieces, recordTo } from './profundo'
import { holders, lifeOf, moveWord, stageWords } from './calidad'

const props = defineProps({
  /** The page's read of `rastrear_lote_o_serie`. */
  read: { type: Object, required: true },
  canInspect: { type: Boolean, default: false },
})
const emit = defineEmits(['retry', 'inspect'])

const TONE = { alto: 'text-ink-red-7', medio: 'text-ink-amber-8' }

const trace = computed(() => props.read.data)
const alert = computed(() => trace.value?.alerta_retiro || {})
const people = computed(() => holders(trace.value))
const life = computed(() => lifeOf(trace.value))
const verdict = computed(() => {
  const count = people.value.length
  if (alert.value.requiere_retiro)
    return count === 1
      ? __('Take it back: 1 customer has it', null, CTX)
      : __('Take it back: {0} customers have it', [count], CTX)
  if (alert.value.inspecciones_rechazadas > 0)
    return __('Rejected, and still in your stores', null, CTX)
  return __('Nothing wrong with it', null, CTX)
})
const facts = computed(() =>
  [
    __('{0} in stock', [pieces(alert.value.unidades_en_stock)], CTX),
    __('{0} delivered', [pieces(alert.value.unidades_entregadas)], CTX),
    trace.value.resumen.fecha_caducidad &&
      __('expires {0}', [formatDate(trace.value.resumen.fecha_caducidad)], CTX),
  ]
    .filter(Boolean)
    .join(', '),
)
const paper = (row) => `${pieces(row.cantidad)} ${formatDate(row.fecha)}`.trim()

const signed = (qty) => `${qty > 0 ? '+' : ''}${pieces(qty)}`
function rowOf(event) {
  const at = [formatDate(event.fecha), event.bodega && storeName(event.bodega)]
  if (event.kind === 'check')
    return {
      icon: 'lucide-clipboard-check',
      title: stageWords().find((one) => one.value === event.inspection_type)
        ?.label,
      subtitle: [formatDate(event.fecha), event.remarks]
        .filter(Boolean)
        .join(', '),
      to: recordTo('Quality Inspection', event.name),
    }
  const origin = event.kind === 'origin'
  return {
    icon: origin ? 'lucide-truck' : 'lucide-arrow-left-right',
    title: origin
      ? event.proveedor ||
        event.orden_produccion ||
        __('Where it came from', null, CTX)
      : moveWord(event.proposito),
    subtitle: at.filter(Boolean).join(', '),
    meta: signed(event.cantidad),
    to: recordTo(event.voucher_type, event.voucher_no),
  }
}
</script>
