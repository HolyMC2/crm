<template>
  <!-- A unit's life: where it is now, then every document it went through,
       newest first, each one tap away. -->
  <section class="flex flex-col gap-3 px-4" data-testid="serie-panel">
    <p
      v-if="now"
      class="title-face text-2xl font-semibold leading-tight text-ink-gray-9"
      data-testid="serie-ahora"
    >
      {{ now }}
    </p>
    <KpiGrid v-if="tiles.length">
      <KpiTile v-for="tile in tiles" :key="tile.label" v-bind="tile" />
    </KpiGrid>
    <p v-if="error" role="alert" class="text-base text-ink-red-7">
      {{ error }}
      <button
        type="button"
        class="min-h-11 text-base-medium underline"
        @click="load"
      >
        Reintentar
      </button>
    </p>
    <div
      v-else-if="!events"
      role="status"
      aria-label="Cargando su historia…"
      class="h-40 animate-pulse rounded-7 bg-surface-gray-1"
    />
    <ol
      v-else-if="events.length"
      class="flex flex-col"
      data-testid="serie-vida"
    >
      <li v-for="(row, i) in rows" :key="row.key" class="relative">
        <span
          v-if="i < rows.length - 1"
          class="absolute bottom-0 left-9 top-12 w-px bg-surface-gray-4"
          aria-hidden="true"
        />
        <ListRow
          :icon="row.icon"
          :title="row.title"
          :subtitle="row.detail"
          :subtitle-lines="2"
          :meta="row.when"
          v-bind="row.door"
        />
      </li>
    </ol>
  </section>
</template>
<script setup>
import { computed, ref, watch } from 'vue'
import { call } from 'frappe-ui'
import { KpiGrid, KpiTile, ListRow } from '@/components/ui'
import { shellBoot } from '@/composables/muelleShell'
import { errorText } from '@/documentos/api'
import { documentRoute } from '@/documentos/registry'
import { formatDate } from '@/utils/display'
import { daysToSell, eventView, whereNow } from './serie'

const props = defineProps({
  record: { type: Object, required: true },
  doctype: { type: String, default: '' },
  name: { type: String, required: true },
})
const events = ref(null)
const error = ref('')
let asked = 0
async function load() {
  const ticket = ++asked
  error.value = ''
  try {
    const answer = await call('crm.api.documentos_serie.vida', {
      name: props.name,
    })
    if (ticket === asked) events.value = answer?.events || []
  } catch (e) {
    if (ticket === asked) error.value = errorText(e)
  }
}
watch(
  () => props.name,
  () => {
    events.value = null
    load()
  },
  { immediate: true },
)

// Taller owns its orders: the shell opens them in Taller.
function door(event) {
  if (!event.name) return {}
  if (event.doctype === 'Repair Order')
    return { href: `/taller/orders/${encodeURIComponent(event.name)}` }
  const to = documentRoute(event.doctype, event.name, { boot: shellBoot.value })
  return to ? { to } : {}
}
const rows = computed(() =>
  (events.value || []).map((event) => ({
    ...eventView(event),
    door: door(event),
  })),
)
const now = computed(() => whereNow(events.value, props.record.doc))
const tiles = computed(() => {
  const out = []
  const until = props.record.doc?.warranty_expiry_date
  if (until) out.push({ label: 'Garantía hasta', value: formatDate(until) })
  const days = daysToSell(events.value)
  if (days !== null)
    out.push({ label: 'Días en venderse', value: String(days) })
  const repairs = (events.value || []).filter((e) => e.kind === 'reparacion')
  if (repairs.length)
    out.push({ label: 'Reparaciones', value: String(repairs.length) })
  return out
})
</script>
