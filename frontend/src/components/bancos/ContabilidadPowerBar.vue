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
        v-for="item in links"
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
import { ACCOUNTANT_POWER_TOOLS } from '@/utils/shellLayout'

// Bancos already opens these two from its own rows.
const IN_BANCOS = new Set(['balanza', 'catalogo'])
export const POWER_BAR_LINKS = Object.freeze(
  ACCOUNTANT_POWER_TOOLS.filter((tool) => !IN_BANCOS.has(tool.key)),
)
</script>

<script setup>
import { computed } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import {
  accountantLens,
  operationTier,
  shellBoot,
} from '@/composables/muelleShell'
import { hasApp } from '@/utils/crmCapabilities'

const route = useRoute()

const links = computed(() =>
  POWER_BAR_LINKS.filter((item) => !item.app || hasApp(item.app)),
)

const visible = computed(() => {
  if (accountantLens.value) return true
  if (operationTier.value === 'controller') return true
  if (operationTier.value === 'starter') return false
  return shellBoot.value?.user?.nav_role === 'contador'
})

function linkTarget(item) {
  const empresa = route?.query?.empresa
  if (empresa) {
    return { path: item.to, query: { empresa: String(empresa) } }
  }
  return item.to
}
</script>
