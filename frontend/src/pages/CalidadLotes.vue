<template>
  <!-- Inventario › Calidad: the lots about to expire, what was inspected, and
       any lot or serial followed from its supplier to its customers. A shop
       without lots sees only its inspections. -->
  <div
    class="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto bg-surface-base"
    data-calidad-lotes
  >
    <AppBar
      :title="__('Quality', null, CTX)"
      :context="__('Inventory', null, CTX)"
      :back="{ name: 'Inventario' }"
      :back-label="__('Back to Inventory', null, CTX)"
      :loading="[radar, checks, trace].some((read) => read.loading)"
    />
    <div
      class="isolate mx-auto flex w-full max-w-3xl flex-1 flex-col gap-3 px-4 pb-24 sm:px-6"
    >
      <SearchPanel
        v-if="traces"
        v-model:open="panel"
        class="-mx-3.5"
        :query="query"
        :placeholder="__('Follow a lot or serial', null, CTX)"
        @update:query="type"
      >
        <ChipGroup
          v-if="alerted.length"
          :label="__('Rejected lots', null, CTX)"
          :options="alerted.map((code) => ({ value: code, label: code }))"
          :model-value="code"
          testid="lote-alerta"
          @update:model-value="follow"
        />
      </SearchPanel>
      <template v-if="code">
        <button
          type="button"
          class="self-start"
          :class="chipClass(true)"
          :aria-label="__('Stop following {0}', [code], CTX)"
          data-trace-close
          @click="follow('')"
        >
          {{ code }}
          <span class="lucide-x -mr-1 size-4 flex-none" aria-hidden="true" />
        </button>
        <RastroLote
          :read="trace"
          :can-inspect="mayInspect"
          @retry="trace.load(code)"
          @inspect="inspect"
        />
      </template>
      <template v-else>
        <Segmented
          v-if="tabs.length > 1"
          :model-value="tab"
          :options="tabs"
          :label="__('Quality', null, CTX)"
          data-calidad-tabs
          @update:model-value="show"
        />
        <CaducidadLista
          v-if="tab === 'caducidad'"
          :read="radar"
          @trace="follow"
        />
        <InspeccionesLista v-else :read="checks" @trace="follow" />
      </template>
    </div>
    <Fab
      v-if="mayInspect && !code"
      :label="__('New inspection', null, CTX)"
      data-open-draft
      @click="inspect({})"
    />
    <InspeccionSheet
      v-if="prefill"
      v-model:open="drafting"
      :prefill="prefill"
      :lots="shopUses(shellBoot, 'lots')"
      :makes="shopUses(shellBoot, 'makes')"
      @saving="saving"
      @saved="checks.load()"
      @refused="refused"
    />
  </div>
</template>

<script setup>
import { computed, defineAsyncComponent, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useDebounceFn } from '@vueuse/core'
import { call } from 'frappe-ui'
import {
  AppBar,
  ChipGroup,
  Fab,
  SearchPanel,
  Segmented,
  chipClass,
} from '@/components/ui'
import { claimScans } from '@/components/escaneo/scanDoor'
import CaducidadLista from '@/components/inventario/CaducidadLista.vue'
import InspeccionesLista from '@/components/inventario/InspeccionesLista.vue'
import { useRead } from '@/components/inventario/useRead'
import { API, CTX } from '@/components/inventario/profundo'
import { shellBoot } from '@/composables/muelleShell'
import { shopUses } from '@/utils/shopUses'

const RastroLote = defineAsyncComponent(
  () => import('@/components/inventario/RastroLote.vue'),
)
const InspeccionSheet = defineAsyncComponent(
  () => import('@/components/inventario/InspeccionSheet.vue'),
)

const QUALITY = 'doco.workspaces.calidad_lotes'
const again = () => __('Try again in a moment.', null, CTX)
const route = useRoute()
const router = useRouter()

const radar = useRead(
  (params) => call(`${API}.radar_caducidad_fefo`, params),
  again,
)
const checks = useRead(
  () => call(`${QUALITY}.listar_inspecciones_calidad`, { limit: 100 }),
  again,
)
const trace = useRead(
  (lot) => call(`${QUALITY}.rastrear_lote_o_serie`, { query: lot }),
  again,
)

const traces = computed(() => shopUses(shellBoot.value, 'lots', 'serials'))
const tabs = computed(() =>
  [
    shopUses(shellBoot.value, 'lots') && {
      value: 'caducidad',
      label: __('Expiry', null, CTX),
    },
    { value: 'inspecciones', label: __('Inspections', null, CTX) },
  ].filter(Boolean),
)
const tab = computed(() =>
  tabs.value.some((one) => one.value === route.query.vista)
    ? route.query.vista
    : tabs.value[0].value,
)
const show = (vista) => router.replace({ query: { ...route.query, vista } })

// Who may record one is known from the list of inspections, whichever tab is open.
if (!checks.data) checks.load()
const mayInspect = computed(() => Boolean(checks.data?.can_create))
const alerted = computed(() => checks.data?.kpis?.lotes_alerta_codigos || [])

// The lot being followed lives in the address: Back returns to the list, and
// the link can be sent.
const code = computed(() => String(route.query.lote || ''))
const query = ref(code.value)
const panel = ref(false)
function follow(lot) {
  const next = String(lot || '').trim()
  if (next === code.value) return
  const to = { query: { ...route.query, lote: next || undefined } }
  // One entry in the history per visit, however many letters it took.
  if (code.value) router.replace(to)
  else router.push(to)
}
const followTyped = useDebounceFn(() => follow(query.value), 400)
function type(value) {
  query.value = value
  if (!value.trim()) follow('')
  else if (value.trim().length > 2) followTyped()
}
watch(
  code,
  (lot) => {
    if (query.value.trim() !== lot) query.value = lot
    trace.data = null
    if (lot) trace.load(lot)
  },
  { immediate: true },
)
if (traces.value)
  claimScans((read) => {
    panel.value = false
    follow(read)
  })

const prefill = ref(null)
const drafting = ref(false)
function inspect(values) {
  prefill.value = values
  drafting.value = true
}
// The new one is the first row while the server files it.
let before = null
function saving(draft) {
  if (!checks.data) return
  before = checks.data.inspecciones
  checks.data.inspecciones = [
    {
      ...draft,
      name: 'saving',
      saving: true,
      item_name: draft.item_name || draft.item_code,
      es_borrador: true,
      report_date: new Date().toISOString(),
    },
    ...before,
  ]
}
function refused() {
  if (before) checks.data.inspecciones = before
  before = null
}
</script>
