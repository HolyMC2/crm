<template>
  <!-- Compras › Cotizaciones: whose price to take, whether what came and what
       was billed match the order, and how each supplier delivers. -->
  <div
    class="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto bg-surface-base"
    data-compras-comparar
  >
    <AppBar
      :title="__('Quotes', null, CTX)"
      :context="__('Purchases', null, CTX)"
      :back="{ name: 'Compras' }"
      :back-label="__('Back to Purchases', null, CTX)"
      :loading="reads.some((read) => read.loading)"
    />
    <div
      ref="column"
      class="isolate mx-auto w-full flex-1 px-4 pb-24 sm:px-6"
      :class="tab === 'comparar' ? 'max-w-5xl' : 'max-w-3xl'"
    >
      <Segmented
        :model-value="tab"
        :options="TABS"
        fit="content"
        :label="__('Quotes', null, CTX)"
        data-comparar-tabs
        @update:model-value="show"
      />
      <CotejoLista v-if="tab === 'cotejo'" :read="match" />
      <ProveedoresLista
        v-else-if="tab === 'proveedores'"
        :scores="scores"
        :contracts="contracts"
      />
      <CompararLista
        v-else
        :read="quotes"
        :width="width"
        :asked="String(route.query.solicitud || '')"
      />
    </div>
  </div>
</template>

<script setup>
import { computed, defineAsyncComponent, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useElementSize } from '@vueuse/core'
import { call } from 'frappe-ui'
import { AppBar, Segmented } from '@/components/ui'
import CompararLista from '@/components/compras/comparar/CompararLista.vue'
import { API, CTX } from '@/components/compras/comparar/comparar'
import { useRead } from '@/components/inventario/useRead'

const CotejoLista = defineAsyncComponent(
  () => import('@/components/compras/comparar/CotejoLista.vue'),
)
const ProveedoresLista = defineAsyncComponent(
  () => import('@/components/compras/comparar/ProveedoresLista.vue'),
)

const TABS = [
  { value: 'comparar', label: __('Compare', null, CTX) },
  { value: 'cotejo', label: __('Match', null, CTX) },
  { value: 'proveedores', label: __('Suppliers', null, CTX) },
]
const route = useRoute()
const router = useRouter()
const tab = computed(() =>
  TABS.some((one) => one.value === route.query.vista)
    ? route.query.vista
    : 'comparar',
)
const show = (vista) =>
  router.replace({
    query: { ...route.query, vista: vista === 'comparar' ? undefined : vista },
  })

const column = ref(null)
const { width } = useElementSize(column)

const again = () => __('Try again in a moment.', null, CTX)
const read = (method) =>
  useRead((params = {}) => call(`${API}.${method}`, params), again)
const quotes = read('listar_comparativo_cotizaciones')
const match = read('verificar_tres_vias')
const scores = read('evaluacion_proveedores')
const contracts = read('contratos_marco_proveedores')
const reads = [quotes, match, scores, contracts]
</script>
