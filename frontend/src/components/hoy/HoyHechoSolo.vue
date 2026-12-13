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
          <span class="block text-sm text-[var(--muelle-on-surface-variant)]">{{
            stateChip(row.estado).label
          }}</span>
        </span>
        <Button
          v-if="row.no_lo_hagas || row.deshacer"
          class="min-h-11 shrink-0"
          :label="row.no_lo_hagas ? 'No lo hagas' : 'Deshacer'"
          :loading="busy === row.name"
          @click="act(row)"
        />
      </li>
    </ul>
  </HoySection>
</template>
<script setup>
import { onMounted, ref, watch } from 'vue'
import { Button, call, toast } from 'frappe-ui'
import HoySection from '@/components/hoy/HoySection.vue'
import { API, stateChip } from '@/components/autonomia/autonomia'
import { hasApp, loadCapabilities } from '@/utils/crmCapabilities'
import { errorText } from '@/utils/errorText'

const props = defineProps({
  initial: { type: Object, default: undefined },
  pending: { type: Boolean, default: false },
})
const emit = defineEmits(['changed'])

const rows = ref([])
const busy = ref('')
let loaded = false

watch(
  () => props.initial,
  (val) => {
    if (val !== undefined) {
      loaded = true
      rows.value = (val?.rows || []).filter((r) => r.estado !== 'Ensayo')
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
    rows.value = (got?.rows || []).filter((r) => r.estado !== 'Ensayo')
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

async function act(row) {
  busy.value = row.name
  try {
    const method = row.no_lo_hagas ? 'no_lo_hagas' : 'deshacer'
    const got = await call(`${API}${method}`, { accion: row.name })
    toast.success(got?.recibo || (row.no_lo_hagas ? 'No se hará' : 'Deshecho'))
    await load()
    emit('changed')
  } catch (error) {
    toast.error(errorText(error, 'No se pudo.'))
  } finally {
    busy.value = ''
  }
}
</script>
