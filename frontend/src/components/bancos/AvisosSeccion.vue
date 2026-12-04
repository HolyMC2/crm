<template>
  <!-- «Avisos del banco» on the Bancos cards: one row that says how many
       accounts and phones send notices, with a chip when something waits
       for the owner (a notice to decide, a phone without permission). -->
  <section class="mt-6" aria-label="Avisos del banco" data-bancos-avisos>
    <ul class="divide-y divide-outline-gray-1">
      <li>
        <ListRow
          title="Avisos del banco"
          :subtitle="line"
          :subtitle-lines="2"
          icon="lucide-bell-ring"
          :to="{ name: 'BancoAvisos', query: companyQuery }"
          :class="selected ? 'bg-surface-gray-1' : ''"
        >
          <template #trailing>
            <span
              v-if="waiting"
              class="block max-w-full rounded-7 bg-surface-amber-2 px-2 py-0.5 text-center text-xs font-medium leading-tight text-ink-amber-8"
              data-bancos-avisos-pendientes
              >{{
                waiting === 1 ? '1 por revisar' : `${waiting} por revisar`
              }}</span
            >
            <span
              v-else
              class="lucide-chevron-right size-5 text-ink-gray-5"
              aria-hidden="true"
            />
          </template>
        </ListRow>
      </li>
    </ul>
  </section>
</template>
<script setup>
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { ListRow } from '@/components/ui'
import { useLiveList } from '@/composables/liveList'
import { LIVE_AVISOS, avisosApi, pendientes, resumenLine } from './avisos'

const props = defineProps({
  company: { type: String, required: true },
  selected: { type: Boolean, default: false },
})
const route = useRoute()
const data = ref(null)
const companyQuery = computed(() =>
  route.query.empresa ? { empresa: route.query.empresa } : {},
)
const line = computed(() =>
  data.value
    ? resumenLine(data.value)
    : 'Movimientos al momento desde tu teléfono o tus correos',
)
const waiting = computed(() => pendientes(data.value))

let sequence = 0
async function load() {
  if (!props.company) return
  const mine = ++sequence
  try {
    const result = await avisosApi('resumen', { company: props.company })
    if (mine === sequence) data.value = result
  } catch {
    // The row still opens the page, which says what went wrong.
  }
}
watch(
  () => props.company,
  () => load(),
  { immediate: true },
)
useLiveList(LIVE_AVISOS, load, { minIntervalMs: 10000 })
</script>
