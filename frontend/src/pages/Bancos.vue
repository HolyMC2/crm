<template>
  <!-- Bancos (Shell SPEC §6 DD19). ≥1024: master-detail, the account cards
       on the left and the chosen account or bank login on the right. Below:
       one page at a time; the back returns to the cards. -->
  <div class="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
    <ContabilidadPowerBar v-if="showPowerBar" />
    <div
      v-if="wide"
      class="flex min-h-0 min-w-0 flex-1 overflow-hidden"
      data-testid="bancos-split"
    >
      <div
        class="bancos-master flex flex-none flex-col overflow-hidden border-r border-outline-gray-1"
      >
        <CuentasLista
          pane
          :selected="cuenta"
          :selected-conexion="conexion"
          :selected-avisos="avisos"
        />
      </div>
      <div class="relative flex min-w-0 flex-1 flex-col overflow-hidden">
        <AvisosBanco v-if="avisos" pane />
        <ConexionDetalle
          v-else-if="conexion"
          :key="`c:${conexion}`"
          :name="conexion"
          pane
        />
        <CuentaDetalle v-else-if="cuenta" :key="cuenta" :cuenta="cuenta" pane />
        <EmptyState
          v-else
          state="empty"
          title="Elige una cuenta"
          message="Ábrela de la lista para ver sus movimientos y conciliarlos."
        />
      </div>
    </div>
    <AvisosBanco v-else-if="avisos" />
    <ConexionDetalle
      v-else-if="conexion"
      :key="`c:${conexion}`"
      :name="conexion"
    />
    <CuentaDetalle v-else-if="cuenta" :key="cuenta" :cuenta="cuenta" />
    <CuentasLista v-else />
  </div>
</template>
<script setup>
import { computed, defineAsyncComponent } from 'vue'
import { useRoute } from 'vue-router'
import { EmptyState } from '@/components/ui'
import { isWide } from '@/composables/breakpoint'
import ContabilidadPowerBar from '@/components/bancos/ContabilidadPowerBar.vue'
import CuentaDetalle from '@/components/bancos/CuentaDetalle.vue'
import CuentasLista from '@/components/bancos/CuentasLista.vue'

// A bank login's page loads only where syncfy_connector feeds Bancos.
const ConexionDetalle = defineAsyncComponent(
  () => import('@/components/bancos/ConexionDetalle.vue'),
)

// Avisos del banco: its own chunk, opened from its row on the cards.
const AvisosBanco = defineAsyncComponent(
  () => import('@/components/bancos/AvisosBanco.vue'),
)

const route = useRoute()
const wide = isWide
const avisos = computed(() => route.name === 'BancoAvisos')
const cuenta = computed(() => String(route.params.cuenta || ''))
const conexion = computed(() => String(route.params.conexion || ''))
const showPowerBar = computed(
  () => wide.value || (!avisos.value && !conexion.value && !cuenta.value),
)
</script>
<style scoped>
/* scoped, not Tailwind arbitrary values: keeps the global sheet in budget */
.bancos-master {
  width: 24rem;
}
@media (min-width: 1280px) {
  .bancos-master {
    width: 28rem;
  }
}
</style>
