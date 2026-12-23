<template>
  <!-- Inventario › Producción: what to make now, what is missing for it, how
       many can be made, and how it came out. -->
  <div
    class="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto bg-surface-base"
    data-manufactura-piso
  >
    <AppBar
      :title="__('Shop floor', null, CTX)"
      :context="__('Inventory', null, 'Inventario')"
      :back="{ name: 'Inventario' }"
      :back-label="__('Back to Inventory', null, 'Inventario')"
      :loading="[board, finished, yields].some((read) => read.loading)"
    />
    <div class="isolate mx-auto w-full max-w-3xl flex-1 px-4 pb-24 sm:px-6">
      <EmptyState
        v-if="board.error && !board.data"
        :state="board.refused ? 'denied' : 'error'"
        :title="
          board.refused
            ? __('This is not in your access', null, 'Inventario')
            : __('The shop floor did not load', null, CTX)
        "
        :message="board.error"
        :action="board.refused ? '' : __('Retry', null, CTX)"
        data-board-error
        @action="board.load()"
      />
      <template v-else>
        <Segmented
          :model-value="tab"
          :options="TABS"
          fit="content"
          :label="__('Shop floor', null, CTX)"
          data-piso-tabs
          @update:model-value="show"
        />
        <div
          v-if="!board.data"
          role="status"
          :aria-label="__('Looking for the open orders…', null, CTX)"
          class="space-y-3 pt-3"
        >
          <div v-for="n in 6" :key="n" class="skel h-14 rounded-6" />
        </div>
        <FaltanLista v-else-if="tab === 'falta'" :board="board.data" />
        <CalcularLote
          v-else-if="tab === 'calcular'"
          :company="board.data.company"
          :currency="board.data.currency"
          :orders="board.data.work_orders"
        />
        <RindeLista v-else-if="tab === 'rinde'" :read="yields" />
        <OrdenesPiso v-else :read="board" :finished="finished" @saved="saved" />
      </template>
    </div>
  </div>
</template>

<script setup>
import { computed, defineAsyncComponent } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { call } from 'frappe-ui'
import { AppBar, EmptyState, Segmented } from '@/components/ui'
import OrdenesPiso from '@/components/manufactura/OrdenesPiso.vue'
import { API, CTX } from '@/components/manufactura/piso'
import { useRead } from '@/components/inventario/useRead'
import { useReloadOnReturn } from '@/composables/reloadOnReturn'

const FaltanLista = defineAsyncComponent(
  () => import('@/components/manufactura/FaltanLista.vue'),
)
const CalcularLote = defineAsyncComponent(
  () => import('@/components/manufactura/CalcularLote.vue'),
)
const RindeLista = defineAsyncComponent(
  () => import('@/components/manufactura/RindeLista.vue'),
)

const TABS = [
  { value: 'hacer', label: __('Make', null, CTX) },
  { value: 'falta', label: __('Missing', null, CTX) },
  { value: 'calcular', label: __('Work out', null, CTX) },
  { value: 'rinde', label: __('Yield', null, CTX) },
]
const route = useRoute()
const router = useRouter()
const tab = computed(() =>
  TABS.some((one) => one.value === route.query.vista)
    ? route.query.vista
    : 'hacer',
)
const show = (vista) =>
  router.replace({
    query: { ...route.query, vista: vista === 'hacer' ? undefined : vista },
  })

const again = () => __('Try again in a moment.', null, CTX)
const board = useRead(
  () => call(`${API}.tablero_produccion`, { status: 'abiertas' }),
  again,
)
const finished = useRead(
  () => call(`${API}.tablero_produccion`, { status: 'Completed' }),
  again,
)
const yields = useRead(
  () => call(`${API}.rendimiento_ordenes_produccion`, { limit: 30 }),
  again,
)
board.load()
useReloadOnReturn(() => board.load())
// The pieces are in: the stock they used and the yields are read again.
function saved() {
  board.load()
  yields.data = null
}
</script>
