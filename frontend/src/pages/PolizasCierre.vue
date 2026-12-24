<template>
  <!-- Bancos › Pólizas and Cierre (/crm/bancos/polizas, /crm/bancos/cierre):
       the journal, the rules and templates that write drafts into it, and the
       month's close. Server: doco.workspaces.polizas_cierre. -->
  <div
    class="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto"
    data-polizas-cierre
  >
    <AppBar
      :title="title"
      :context="__('Accounting', null, 'Contabilidad')"
      :back="{ name: 'Bancos', query: companyQuery }"
      :back-label="__('Back to Bancos', null, 'Contabilidad')"
      :loading="loading"
    >
      <template v-if="tab === 'polizas' && canCreate && !isMobile" #actions>
        <Button
          class="mr-3"
          variant="solid"
          size="lg"
          icon-left="lucide-plus"
          :label="__('New journal entry', null, 'Contabilidad')"
          data-polizas-new
          @click="lista?.openComposer()"
        />
      </template>
    </AppBar>
    <Fab
      v-if="tab === 'polizas' && canCreate && isMobile"
      icon="lucide-plus"
      :label="__('New journal entry', null, 'Contabilidad')"
      data-polizas-new
      @click="lista?.openComposer()"
    />

    <div class="mx-auto w-full max-w-4xl flex-none px-4">
      <Segmented
        :model-value="tab"
        :options="tabs"
        class="max-w-md max-[359px]:[&>button]:px-1.5"
        fit="content"
        :label="__('Accounting section', null, 'Contabilidad')"
        @update:model-value="switchTab"
      />
    </div>
    <p
      v-if="banner"
      role="status"
      class="mx-auto mt-3 w-[calc(100%-2rem)] max-w-3xl rounded-6 bg-surface-green-1 px-4 py-3 text-base text-ink-green-8"
      data-polizas-banner
    >
      {{ banner }}
    </p>

    <component
      :is="PANELS[tab]"
      :key="tab"
      ref="panel"
      v-bind="panelProps"
      @banner="flash"
      @loading="(on) => (loading = on)"
      @can-create="(can) => (canCreate = can)"
      @query="updateQuery"
    />
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, ref, useTemplateRef } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { AppBar, Button, Fab, Segmented } from '@/components/ui'
import PolizasRecurrentesPanel from '@/components/bancos/PolizasRecurrentesPanel.vue'
import ReglasBancoPanel from '@/components/bancos/ReglasBancoPanel.vue'
import CierrePanel from '@/components/bancos/contables/CierrePanel.vue'
import PolizasLista from '@/components/bancos/contables/PolizasLista.vue'
import { isMobile } from '@/composables/breakpoint'

const PANELS = {
  polizas: PolizasLista,
  reglas: ReglasBancoPanel,
  recurrentes: PolizasRecurrentesPanel,
  cierre: CierrePanel,
}

const route = useRoute()
const router = useRouter()
const lista = useTemplateRef('panel')

const company = computed(() => String(route.query.empresa || ''))
const companyQuery = computed(() =>
  company.value ? { empresa: company.value } : {},
)
const tab = computed(() => {
  if (route.name === 'CierrePeriodo') return 'cierre'
  const section = String(route.query.seccion || '')
  return ['reglas', 'recurrentes'].includes(section) ? section : 'polizas'
})
const tabs = computed(() => [
  { value: 'polizas', label: __('Entries', null, 'Contabilidad') },
  { value: 'reglas', label: __('Rules', null, 'Contabilidad') },
  { value: 'recurrentes', label: __('Recurring', null, 'Contabilidad') },
  { value: 'cierre', label: __('Close', null, 'Contabilidad') },
])
const title = computed(
  () =>
    ({
      polizas: __('Journal entries', null, 'Contabilidad'),
      reglas: __('Bank rules', null, 'Contabilidad'),
      recurrentes: __('Recurring entries', null, 'Contabilidad'),
      cierre: __('Month close', null, 'Contabilidad'),
    })[tab.value],
)
const panelProps = computed(() => {
  if (tab.value === 'polizas')
    return {
      company: company.value,
      estado: String(route.query.estado || 'all'),
      asked: String(route.query.buscar || ''),
    }
  if (tab.value === 'cierre')
    return { company: company.value, mes: String(route.query.mes || '') }
  return { company: company.value }
})

const loading = ref(false)
const canCreate = ref(false)
const banner = ref('')
let timer = 0
function flash(words) {
  banner.value = words
  clearTimeout(timer)
  timer = setTimeout(() => (banner.value = ''), 5000)
}
onBeforeUnmount(() => clearTimeout(timer))

function switchTab(next) {
  loading.value = false
  router.replace({
    name: next === 'cierre' ? 'CierrePeriodo' : 'Polizas',
    query: {
      ...companyQuery.value,
      ...(['reglas', 'recurrentes'].includes(next) ? { seccion: next } : {}),
    },
  })
}
function updateQuery(patch) {
  const next = { ...route.query, ...patch }
  for (const [key, value] of Object.entries(next))
    if (value === '' || value === null || value === undefined) delete next[key]
  router.replace({ query: next })
}
</script>
