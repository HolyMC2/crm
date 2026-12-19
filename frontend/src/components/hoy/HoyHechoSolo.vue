<template>
  <!-- «Hecho solo» (doco assistant/autonomia): what the owner's rules did
       alone in the last day, each with «Deshacer» while its window is open
       and «No lo hagas» while it still waits its hour. Only the owner reads
       it; nobody else sees the block. -->
  <HoySection
    v-if="rows.length"
    id="hecho-solo"
    title="Hecho solo"
    icon="lucide-sparkles"
    :count="String(rows.length)"
    :more="{ label: 'Ver todo', to: '/negocio/autonomia?ver=hecho' }"
    data-hoy-hecho-solo
  >
    <ul aria-label="Hecho solo">
      <li
        v-for="row in rows.slice(0, 3)"
        :key="row.name"
        class="flex min-h-12 items-center gap-2 px-4 py-1.5 sm:px-5"
        :data-hoy-hecho="row.name"
      >
        <span class="min-w-0 flex-1">
          <span class="block text-base text-ink-gray-9 [text-wrap:pretty]">{{
            row.resumen
          }}</span>
          <span
            class="block text-sm text-[var(--muelle-on-surface-variant)]"
            :role="taps.asked.has(row.name) ? 'status' : undefined"
            >{{ taps.asked.get(row.name) || stateChip(row.estado).label }}</span
          >
          <!-- Why the server refused the tap, or what an undo left. -->
          <span
            v-if="taps.notes.has(row.name)"
            :role="
              taps.notes.get(row.name).tone === 'error' ? 'alert' : 'status'
            "
            class="block text-sm"
            :class="
              taps.notes.get(row.name).tone === 'error'
                ? 'text-ink-red-7'
                : 'text-[var(--muelle-on-surface-variant)]'
            "
            data-hoy-hecho-motivo
            >{{ taps.notes.get(row.name).text }}</span
          >
        </span>
        <!-- while asked it keeps its place unseen: the rows below stay under the thumb -->
        <Button
          v-if="row.no_lo_hagas || row.deshacer"
          class="min-h-11 shrink-0"
          :class="{ invisible: taps.asked.has(row.name) }"
          :label="row.no_lo_hagas ? 'No lo hagas' : 'Deshacer'"
          @click="taps.tap(row.no_lo_hagas ? 'no_lo_hagas' : 'deshacer', row)"
        />
      </li>
    </ul>
  </HoySection>
</template>
<script setup>
import { onMounted, ref, watch } from 'vue'
import { Button, call } from 'frappe-ui'
import HoySection from '@/components/hoy/HoySection.vue'
import { API, stateChip } from '@/components/autonomia/autonomia'
import { useHechoSoloTaps } from '@/components/autonomia/hechoSoloTaps'
import { hasApp, loadCapabilities } from '@/utils/crmCapabilities'

const props = defineProps({
  initial: { type: Object, default: undefined },
  pending: { type: Boolean, default: false },
})
// A tap's answer: `{ section, rows }` puts the block on the page's day as the
// server left it, with no read of the day.
const emit = defineEmits(['changed'])

const rows = ref([])
let loaded = false
const shown = (list) => (list || []).filter((r) => r.estado !== 'Ensayo')

const taps = useHechoSoloTaps({
  rows,
  changed(list) {
    if (props.initial !== undefined)
      emit('changed', { section: 'hecho_solo', rows: list })
  },
  reread: load,
})

watch(
  () => props.initial,
  (val) => {
    if (val !== undefined) {
      loaded = true
      rows.value = taps.merge(shown(val?.rows))
    }
  },
  { immediate: true },
)

async function load() {
  loaded = true
  await loadCapabilities()
  if (!hasApp('doco')) return
  try {
    const got = await call(`${API}hecho_solo`, { dias: 1 })
    rows.value = taps.merge(shown(got?.rows))
  } catch {
    // only the owner reads it: anyone else simply has no block
    rows.value = []
  }
}
watch(
  () => props.pending,
  (waiting) => {
    if (!waiting && !loaded && props.initial === undefined) load()
  },
)
onMounted(() => {
  if (!props.pending && !loaded && props.initial === undefined) load()
})
defineExpose({ load })
</script>
