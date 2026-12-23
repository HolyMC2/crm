<template>
  <!-- Inventario › Valor: where the money stands still, what has to leave a
       store, and the freight that belongs in the cost. -->
  <div
    class="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto bg-surface-base"
    data-inventario-valuacion
  >
    <AppBar
      :title="__('Inventory value', null, CTX)"
      :context="__('Inventory', null, CTX)"
      :back="{ name: 'Inventario' }"
      :back-label="__('Back to Inventory', null, CTX)"
      :loading="[aging, queue, receipts].some((read) => read.loading)"
    />
    <div class="isolate mx-auto w-full max-w-3xl flex-1 px-4 pb-24 sm:px-6">
      <Segmented
        :model-value="tab"
        :options="TABS"
        :label="__('Inventory value', null, CTX)"
        data-valuacion-tabs
        @update:model-value="show"
      />
      <SurtirCola v-if="tab === 'surtir'" :read="queue" />
      <GastosCompra
        v-else-if="tab === 'gastos'"
        :read="receipts"
        @applied="applied"
      />
      <QuietoLista v-else :read="aging" />
    </div>
  </div>
</template>

<script setup>
import { computed, defineAsyncComponent } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { call } from 'frappe-ui'
import { AppBar, Segmented } from '@/components/ui'
import QuietoLista from '@/components/inventario/QuietoLista.vue'
import { useRead } from '@/components/inventario/useRead'
import { API, CTX } from '@/components/inventario/profundo'

const SurtirCola = defineAsyncComponent(
  () => import('@/components/inventario/SurtirCola.vue'),
)
const GastosCompra = defineAsyncComponent(
  () => import('@/components/inventario/GastosCompra.vue'),
)

const VALUE = 'doco.workspaces.valuacion_landed_cost'
const TABS = [
  { value: 'quieto', label: __('Still', null, CTX) },
  { value: 'surtir', label: __('Fulfil', null, CTX) },
  { value: 'gastos', label: __('Freight', null, CTX) },
]

const route = useRoute()
const router = useRouter()
const tab = computed(() =>
  TABS.some((one) => one.value === route.query.vista)
    ? route.query.vista
    : 'quieto',
)
const show = (vista) =>
  router.replace({
    query: { ...route.query, vista: vista === 'quieto' ? undefined : vista },
  })

const aging = useRead(
  (params) => call(`${VALUE}.antiguedad_inventario`, params),
  () => __('Try again in a moment.', null, CTX),
)
const queue = useRead(
  () => call(`${API}.cola_surtido_bodegas`, { estado: 'todos' }),
  () => __('Try again in a moment.', null, CTX),
)
const receipts = useRead(
  () => call(`${VALUE}.recibos_para_gastos_importacion`, { limit: 30 }),
  () => __('Try again in a moment.', null, CTX),
)
// The cost moved: both lists that show it are read again when they come back.
function applied() {
  aging.data = null
  receipts.load()
}
</script>
