<template>
  <!-- Ventas › Ciclo de venta: every recent sale in the queue it waits in
       (confirm, deliver, invoice, collect), with its documents one tap away. -->
  <div
    class="relative flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-surface-base"
    data-testid="ventas-ciclo"
  >
    <AppBar
      :title="__('Sales in progress', null, 'Ventas recurrentes')"
      :context="__('Sales', null, 'Ventas recurrentes')"
      :back="{ name: 'Ventas' }"
      :back-label="__('Back to Sales', null, 'Ventas recurrentes')"
      :loading="loading && !!data"
      :searchable="rows.length > 0"
      :search="search"
      :search-label="
        __('Search customer or number', null, 'Ventas recurrentes')
      "
      @update:search="(value) => (search = value)"
    />
    <EmptyState
      v-if="problem && !data"
      role="alert"
      state="error"
      :title="__('The sales did not load', null, 'Ventas recurrentes')"
      :message="problem"
      :action="__('Try again', null, 'Ventas recurrentes')"
      @action="load()"
    />
    <EmptyState
      v-else-if="!data"
      state="loading"
      :title="__('Loading sales…', null, 'Ventas recurrentes')"
    />
    <EmptyState
      v-else-if="!rows.length"
      :title="__('No quotes or orders yet', null, 'Ventas recurrentes')"
      :message="
        __(
          'A sale shows here from its quote until it is collected.',
          null,
          'Ventas recurrentes',
        )
      "
    />
    <ListaDetalle
      v-else
      v-model:open="detailOpen"
      :shown="!!current"
      :title="current?.who || ''"
      :subtitle="
        current ? formatMoney(current.order_amount, current.currency) : ''
      "
      @update:split="(value) => (split = value)"
    >
      <Cifras :items="figures" @pick="toggleView" />
      <FilterChips
        class="-mx-4"
        :model-value="view"
        :chips="viewChips"
        :label="__('Sales in progress', null, 'Ventas recurrentes')"
        @update:model-value="(value) => (view = value || '')"
      />
      <EmptyState
        v-if="!shownRows.length"
        :title="__('Nothing here', null, 'Ventas recurrentes')"
        :action="__('See all', null, 'Ventas recurrentes')"
        @action="clearView"
      />
      <ListGroup v-else tag="ul" data-testid="ciclo-list">
        <li v-for="row in shownRows" :key="row.key">
          <ListRow
            :title="row.who"
            :meta="formatMoney(row.order_amount, row.currency)"
            :selected="split && row.key === current?.key"
            :data-chain="row.reference_name"
            @click="select(row)"
          >
            <template #subtitle>
              <span
                :class="row.waits === 'completas' ? '' : 'text-ink-amber-8'"
                data-espera
                >{{ waitWord(row.waits) }}</span
              >, {{ formatDate(row.date) }}
            </template>
            <template #trailing>
              <VentaPasos :stages="row.stages" />
            </template>
          </ListRow>
        </li>
      </ListGroup>
      <div v-if="more" class="flex justify-center">
        <Button
          :label="__('See older ones', null, 'Ventas recurrentes')"
          :loading="loading"
          data-mas
          @click="load({ all: true })"
        />
      </div>
      <template #detail>
        <VentaDetalle v-if="current" :sale="current" />
      </template>
      <template v-if="step" #actions>
        <Button
          variant="solid"
          :label="step.label"
          data-siguiente
          @click="router.push(step.to)"
        />
      </template>
    </ListaDetalle>
  </div>
</template>
<script setup>
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { call, toast } from 'frappe-ui'
import {
  AppBar,
  Button,
  EmptyState,
  FilterChips,
  ListGroup,
  ListRow,
} from '@/components/ui'
import Cifras from '@/components/ventas/recurrentes/Cifras.vue'
import ListaDetalle from '@/components/ventas/recurrentes/ListaDetalle.vue'
import VentaDetalle from '@/components/ventas/recurrentes/VentaDetalle.vue'
import VentaPasos from '@/components/ventas/recurrentes/VentaPasos.vue'
import {
  VISTAS,
  chips,
  kept,
  nextDocument,
  ventas,
  waitWord,
} from '@/components/ventas/recurrentes/ciclo'
import { useLiveList } from '@/composables/liveList'
import { shellBoot } from '@/composables/muelleShell'
import { documentRoute } from '@/documentos/registry'
import { formatDate, formatMoney } from '@/utils/display'
import { errorText, isDenied } from '@/utils/errorText'
import { formatCurrencyCompact } from '@/utils/tenantFormat'
import { matchTokens } from '@/vendor/muelle-shell/contracts'

const API = 'doco.workspaces.ventas_precios_ciclo.ciclo_venta_timeline'
const PAGE = 30
const MOST = 100
const router = useRouter()

const data = ref(kept.data)
const loading = ref(false)
const problem = ref('')
const limit = ref(PAGE)
const view = ref('')
const search = ref('')
const split = ref(false)
const picked = ref('')
const detailOpen = ref(false)

const rows = computed(() => ventas(data.value?.chains))
const more = computed(
  () => limit.value < MOST && rows.value.length >= limit.value,
)
const viewChips = computed(() => chips(rows.value, view.value))
const shownRows = computed(() =>
  rows.value.filter(
    (row) =>
      VISTAS[view.value](row) &&
      matchTokens(
        search.value,
        row.who,
        row.reference_name,
        ...(row.stages || []).map((stage) => stage.reference),
      ),
  ),
)
const current = computed(
  () =>
    rows.value.find((row) => row.key === picked.value) ||
    (split.value ? shownRows.value[0] : null) ||
    null,
)
const OPEN = {
  cotizacion: () => __('Open the quote', null, 'Ventas recurrentes'),
  orden_venta: () => __('Open the order', null, 'Ventas recurrentes'),
  factura: () => __('Open the invoice', null, 'Ventas recurrentes'),
}
// The next step starts from a document: the button opens it.
const step = computed(() => {
  const doc = current.value && nextDocument(current.value)
  const to =
    doc && documentRoute(doc.doctype, doc.name, { boot: shellBoot.value })
  return to ? { to, label: OPEN[doc.key]() } : null
})

const figures = computed(() => {
  const s = data.value?.summary || {}
  const short = (value) =>
    formatCurrencyCompact(value, data.value?.currency || '')
  return [
    {
      key: 'pendientes',
      label: __('Unfinished', null, 'Ventas recurrentes'),
      value: String(rows.value.filter(VISTAS.pendientes).length),
      tone: 'warning',
      pressed: view.value === 'pendientes',
    },
    {
      key: 'pedido',
      label: __('Ordered', null, 'Ventas recurrentes'),
      value: short(s.total_ordered_amount),
    },
    {
      key: 'cobrado',
      label: __('Collected', null, 'Ventas recurrentes'),
      value: short(s.total_collected_amount),
    },
  ]
})
function toggleView(key) {
  view.value = view.value === key ? '' : key
}
function clearView() {
  view.value = ''
  search.value = ''
}
function select(row) {
  picked.value = row.key
  detailOpen.value = true
}

let ticket = 0
async function load({ quiet = false, all = false } = {}) {
  const mine = ++ticket
  loading.value = !quiet
  if (!quiet) problem.value = ''
  if (all) limit.value = MOST
  try {
    const got = await call(API, { limit: limit.value })
    if (mine === ticket) kept.data = data.value = got
  } catch (error) {
    if (mine !== ticket) return
    // Who may no longer see it keeps nothing of it on screen.
    if (isDenied(error)) kept.data = data.value = null
    else if (quiet) return
    problem.value = errorText(
      error,
      __('The server did not answer.', null, 'Ventas recurrentes'),
    )
    if (data.value) toast.error(problem.value)
  } finally {
    if (mine === ticket) loading.value = false
  }
}
useLiveList(
  () =>
    data.value
      ? ['Sales Order', 'Quotation', 'Delivery Note', 'Sales Invoice']
      : '',
  () => load({ quiet: true }),
)
onMounted(() => load())
</script>
