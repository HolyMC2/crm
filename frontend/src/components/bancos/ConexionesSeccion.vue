<template>
  <!-- The bank logins Syncfy brought, on the Bancos cards. Syncfy is retired:
       while the connector is off they are history («Lo que trajo Syncfy»),
       each opening its read-only page; while it runs, a login that needs the
       person comes first (and is reported up for the chip on the total) and
       the ones that no longer sync fold at the end. Nothing here connects a
       bank. -->
  <section v-if="shown" class="mt-6" :aria-label="title" data-bancos-conexiones>
    <h2 class="px-4 pb-1 text-sm font-semibold text-ink-gray-7">
      {{ title }}
    </h2>
    <p
      v-if="loadError"
      role="alert"
      class="mx-4 rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7"
    >
      {{ loadError }}
    </p>
    <div
      v-else-if="!data"
      role="status"
      aria-label="Cargando conexiones…"
      class="mx-4 h-16 animate-pulse rounded-7 bg-surface-gray-2"
    />
    <template v-else>
      <p
        v-if="retired"
        class="px-4 pb-2 text-sm text-ink-gray-6"
        data-bancos-conexiones-historial
      >
        Ya no se sincroniza. Sus movimientos se quedan en tus cuentas.
      </p>
      <ul class="divide-y divide-outline-gray-1">
        <li v-for="c in active" :key="c.name" :data-conexion="c.name">
          <ListRow
            :title="conexionName(c, all)"
            :subtitle="retired ? c.kind_word : rowLine(c)"
            :subtitle-lines="2"
            :icon="kindIcon(c.kind)"
            :to="{
              name: 'BancoConexion',
              params: { conexion: c.name },
              query: companyQuery,
            }"
            :class="c.name === selected ? 'bg-surface-gray-1' : ''"
          >
            <template #trailing>
              <span
                v-if="c.tone === 'needs' || waiting(c)"
                class="block max-w-full rounded-7 bg-surface-amber-2 px-2 py-0.5 text-center text-xs font-medium leading-tight text-ink-amber-8"
                data-conexion-aviso
                >{{ c.tone === 'needs' ? c.word : waiting(c) }}</span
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
      <template v-if="off.length">
        <button
          type="button"
          class="press flex min-h-11 w-full items-center gap-2 px-4 text-sm text-ink-gray-6"
          :aria-expanded="showOff"
          data-bancos-conexiones-apagadas
          @click="showOff = !showOff"
        >
          <span
            class="lucide-chevron-down size-4 transition-transform"
            :class="showOff ? 'rotate-180' : ''"
            aria-hidden="true"
          />
          Desconectadas
          <span class="num">{{ off.length }}</span>
        </button>
        <ExpandTransition>
          <ul v-if="showOff" class="divide-y divide-outline-gray-1">
            <li v-for="c in off" :key="c.name">
              <ListRow
                :title="conexionName(c, all)"
                :subtitle="c.word"
                :icon="kindIcon(c.kind)"
                :to="{
                  name: 'BancoConexion',
                  params: { conexion: c.name },
                  query: companyQuery,
                }"
              />
            </li>
          </ul>
        </ExpandTransition>
      </template>
    </template>
  </section>
</template>
<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { ExpandTransition, ListRow } from '@/components/ui'
import { useLiveList } from '@/composables/liveList'
import { bancosApi, errorText } from './bancos'
import {
  LIVE_CONEXIONES,
  conexionListLine,
  conexionName,
  waitingOf,
  countText,
  unlinkedText,
} from './conectados'

const props = defineProps({
  company: { type: String, required: true },
  can: { type: Object, default: () => ({}) },
  selected: { type: String, default: '' },
})
/** `needs`: the logins that need the person, for the chip on Bancos' total. */
const emit = defineEmits(['needs'])
const route = useRoute()
const data = ref(null)
const loadError = ref('')
const showOff = ref(false)

const visible = computed(() => !!props.can.conectados)
// The connector is off here: its logins are history, listed as they are.
const retired = computed(() => !!data.value && !data.value.enabled)
// History only shows where this company has some: another company's logins open the section.
const shown = computed(
  () => visible.value && !(retired.value && !data.value.conexiones?.length),
)
const title = computed(() =>
  retired.value ? 'Lo que trajo Syncfy' : 'Conexiones con tu banco',
)
const companyQuery = computed(() =>
  route.query.empresa ? { empresa: route.query.empresa } : {},
)
const all = computed(() => data.value?.conexiones || [])
const active = computed(() =>
  retired.value ? all.value : all.value.filter((c) => c.tone !== 'off'),
)
const off = computed(() =>
  retired.value ? [] : all.value.filter((c) => c.tone === 'off'),
)
watch(
  () => active.value.filter((c) => c.tone === 'needs'),
  (needs) => emit('needs', needs),
  { immediate: true },
)
onBeforeUnmount(() => emit('needs', []))

const KIND_ICONS = {
  Bank: 'lucide-wallet',
  Tax: 'lucide-file-text',
  Wallet: 'lucide-wallet',
  Other: 'lucide-wallet',
}
function kindIcon(kind) {
  return KIND_ICONS[kind] || 'lucide-wallet'
}
// One number on the list, the most pressing; the login's page has the rest.
function waiting(c) {
  if (retired.value) return ''
  const { revisar, sin_enlazar } = waitingOf(c)
  if (revisar) return `${countText(revisar)} por revisar`
  return sin_enlazar ? unlinkedText(c, sin_enlazar) : ''
}
function rowLine(c) {
  return conexionListLine(c)
}

let sequence = 0
async function load({ quiet = false } = {}) {
  if (!visible.value || !props.company) return
  const mine = ++sequence
  if (!quiet) loadError.value = ''
  try {
    const result = await bancosApi('conexiones', { company: props.company })
    if (mine === sequence) data.value = result
  } catch (error) {
    if (mine === sequence && !quiet) loadError.value = errorText(error)
  }
}
watch(
  () => [props.company, visible.value],
  () => load(),
  { immediate: true },
)
useLiveList(LIVE_CONEXIONES, () => load({ quiet: true }), {
  minIntervalMs: 10000,
})

defineExpose({ reload: load })
</script>
