<template>
  <nav
    v-if="visible"
    aria-label="Accesos rápidos de contabilidad"
    class="flex flex-none items-center gap-2 overflow-x-auto border-b border-outline-gray-1 bg-surface-base px-4 py-2.5"
    data-testid="contabilidad-power-bar"
  >
    <span class="flex-none text-sm font-semibold text-ink-gray-7">
      Contabilidad
    </span>
    <div class="flex flex-none items-center gap-2">
      <RouterLink
        v-for="item in POWER_BAR_LINKS"
        :key="item.key"
        :to="linkTarget(item)"
        :data-power-link="item.key"
        class="press inline-flex min-h-9 flex-none items-center gap-2 whitespace-nowrap rounded-full border border-outline-gray-2 bg-surface-gray-1 px-3 py-1.5 text-sm font-medium text-ink-gray-8 transition-colors hover:border-outline-gray-3 hover:bg-surface-gray-2"
      >
        <span
          :class="[item.icon, 'size-4 flex-none text-ink-gray-7']"
          aria-hidden="true"
        />
        <span>{{ item.label }}</span>
      </RouterLink>
    </div>
  </nav>
</template>

<script>
export const POWER_BAR_LINKS = Object.freeze([
  Object.freeze({
    key: 'estados',
    label: 'Estados financieros',
    to: '/bancos/estados',
    icon: 'lucide-file-spreadsheet',
  }),
  Object.freeze({
    key: 'polizas',
    label: 'Pólizas',
    to: '/bancos/polizas',
    icon: 'lucide-book-open-check',
  }),
  Object.freeze({
    key: 'cierre',
    label: 'Cierre de mes',
    to: '/bancos/cierre',
    icon: 'lucide-calendar-check-2',
  }),
  Object.freeze({
    key: 'activos',
    label: 'Activos fijos',
    to: '/bancos/activos',
    icon: 'lucide-building',
  }),
  Object.freeze({
    key: 'monedas',
    label: 'Monedas y cambio',
    to: '/bancos/monedas',
    icon: 'lucide-coins',
  }),
  Object.freeze({
    key: 'consolidacion',
    label: 'Consolidación',
    to: '/bancos/consolidacion',
    icon: 'lucide-layers',
  }),
  Object.freeze({
    key: 'presupuestos',
    label: 'Presupuestos',
    to: '/bancos/presupuestos',
    icon: 'lucide-calculator',
  }),
  Object.freeze({
    key: 'fiscal-mx',
    label: 'Fiscal MX',
    to: '/bancos/fiscal-mx',
    icon: 'lucide-landmark',
  }),
  Object.freeze({
    key: 'cartera',
    label: 'Cartera multi-RFC',
    to: '/cartera',
    icon: 'lucide-hand-coins',
  }),
])
</script>

<script setup>
import { computed } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import {
  accountantLens,
  operationTier,
  shellBoot,
} from '@/composables/muelleShell'

const route = useRoute()

const visible = computed(() => {
  if (accountantLens.value) return true
  if (operationTier.value === 'controller') return true
  if (operationTier.value === 'starter') return false
  return shellBoot.value?.user?.nav_role === 'contador'
})

function linkTarget(item) {
  const empresa = route?.query?.empresa
  if (empresa && item.key !== 'cartera') {
    return { path: item.to, query: { empresa: String(empresa) } }
  }
  return item.to
}
</script>
