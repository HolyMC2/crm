<template>
  <!-- Bancos (Shell SPEC §6 DD19): what is in the accounts, as a bank app
       shows it (BBVA «Tus productos», Xero «Bank accounts»): the total, then
       one card per account with its balance and what is left to reconcile. -->
  <div
    class="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto"
    data-bancos-lista
  >
    <AppBar
      title="Bancos"
      context="Dinero"
      :scopes="scopes"
      :scope="company"
      scope-title="Empresa"
      :bell="!pane"
      :stack="!pane"
      @update:scope="pickCompany"
    />

    <div
      v-if="loadError"
      role="alert"
      class="mx-4 my-3 space-y-3 rounded-6 bg-surface-red-1 p-4 text-sm text-ink-red-7"
    >
      <p>{{ loadError }}</p>
      <Button label="Reintentar" @click="load()" />
    </div>
    <div
      v-else-if="!data"
      role="status"
      aria-label="Cargando cuentas…"
      class="space-y-3 px-4 py-4"
    >
      <div class="h-28 animate-pulse rounded-7 bg-surface-gray-2" />
      <div
        v-for="n in 4"
        :key="n"
        class="h-20 animate-pulse rounded-7 bg-surface-gray-2"
      />
    </div>
    <template v-else>
      <!-- Hero: the money across accounts, as of today (Xero «Overall cash balance»). -->
      <section
        class="mx-4 mt-2 rounded-8 bg-surface-gray-1 p-4"
        aria-label="Dinero en tus cuentas"
        data-bancos-total
      >
        <p class="text-sm text-ink-gray-6">Dinero en tus cuentas</p>
        <p
          class="mt-1 break-words text-3xl font-semibold tabular-nums text-ink-gray-9"
        >
          {{ data.total === null ? '—' : money(data.total, data.currency) }}
        </p>
        <p class="mt-1 text-sm text-ink-gray-6">
          {{
            data.total === null
              ? 'Pide acceso a los saldos para ver el total.'
              : 'Saldo en libros, hoy. Las tarjetas no suman.'
          }}
        </p>
        <div
          v-if="data.pending || needs.length"
          class="mt-3 flex flex-wrap items-center gap-2"
        >
          <!-- What waits to be explained opens Por explicar (pages/PorExplicar.vue). -->
          <RouterLink
            v-if="data.pending"
            :to="porExplicar"
            class="press inline-flex min-h-8 items-center gap-1 rounded-full bg-surface-amber-2 py-1 pl-3 pr-2 text-sm font-medium text-ink-amber-8"
            data-bancos-pending
          >
            {{ pendingText(data.pending) }}
            <span
              class="lucide-chevron-right size-4 flex-none"
              aria-hidden="true"
            />
          </RouterLink>
          <!-- A bank login that needs the person sits far below the cards;
               the chip brings it up here and opens it (several: the list). -->
          <button
            v-if="needs.length"
            type="button"
            class="press inline-flex min-h-8 items-center gap-1 rounded-full bg-surface-amber-2 py-1 pl-3 pr-2 text-left text-sm font-medium leading-tight text-ink-amber-8"
            data-bancos-conexion-aviso
            @click="openNeeds"
          >
            {{ needsChipText(needs) }}
            <span
              class="lucide-chevron-right size-4 flex-none"
              aria-hidden="true"
            />
          </button>
        </div>
      </section>

      <EmptyState
        v-if="!data.cards.length"
        class="py-10"
        state="empty"
        title="Sin cuentas de banco ni de efectivo"
        message="Cuando tu contador dé de alta una cuenta bancaria o una caja, aparece aquí con su saldo."
      />
      <section
        v-for="group in groups"
        :key="group.kind"
        :aria-label="group.label"
        class="mt-4"
      >
        <h2
          class="flex items-baseline justify-between gap-3 px-4 pb-2 text-sm font-semibold text-ink-gray-7"
        >
          <span>{{ group.label }}</span>
          <span
            v-if="group.total !== null"
            class="tabular-nums font-medium text-ink-gray-6"
            >{{ money(group.total, data.currency) }}</span
          >
        </h2>
        <ul class="space-y-2 px-4">
          <li v-for="card in group.cards" :key="card.cuenta">
            <CuentaCard :card="card" :selected="card.cuenta === selected" />
          </li>
        </ul>
      </section>

      <!-- How the bank's movements arrive: Muelle never logs in to online banking.
           The bank's notices bring them at the moment; the statements it mails, or
           one uploaded, bring the month (Contador's Bancos, Fuentes tab). -->
      <section
        v-if="data.can?.avisos || data.can?.estados"
        class="mt-6"
        aria-label="Cómo llega tu banco"
        data-bancos-como-llega
      >
        <h2 class="px-4 pb-1 text-sm font-semibold text-ink-gray-7">
          Cómo llega tu banco
        </h2>
        <ul class="divide-y divide-outline-gray-1">
          <AvisosSeccion
            v-if="data.can?.avisos"
            :company="data.company"
            :selected="selectedAvisos"
          />
          <template v-if="data.can?.estados">
            <li data-bancos-estados-correo>
              <ListRow
                title="Estados de cuenta por correo"
                subtitle="El banco te los manda cada mes y entran solos a la cuenta"
                :subtitle-lines="2"
                icon="lucide-mail"
                :href="FUENTES"
              >
                <template #trailing>
                  <span
                    class="lucide-chevron-right size-5 text-ink-gray-5"
                    aria-hidden="true"
                  />
                </template>
              </ListRow>
            </li>
            <li data-bancos-subir-estado>
              <ListRow
                title="Subir un estado de cuenta"
                subtitle="El PDF, Excel o ZIP que bajas de tu banca en línea"
                :subtitle-lines="2"
                icon="lucide-upload"
                :href="FUENTES"
              >
                <template #trailing>
                  <span
                    class="lucide-chevron-right size-5 text-ink-gray-5"
                    aria-hidden="true"
                  />
                </template>
              </ListRow>
            </li>
          </template>
        </ul>
      </section>

      <!-- The bank logins Syncfy brought (retired): history to read, nothing to connect. -->
      <ConexionesSeccion
        v-if="data.can?.conectados"
        :company="data.company"
        :can="data.can"
        :selected="selectedConexion"
        @needs="needs = $event"
      />

      <!-- What customers say they transferred, checked with Banxico (§3e). -->
      <section
        v-if="data.can?.saldos"
        class="mt-6"
        aria-label="Cobros por transferencia"
      >
        <ul class="divide-y divide-outline-gray-1">
          <li data-bancos-transferencias>
            <ListRow
              title="Transferencias de clientes"
              :subtitle="transferenciasLine"
              :subtitle-tone="
                transferencias?.resumen?.no_aparecen ? 'danger' : ''
              "
              icon="lucide-badge-check"
              :to="{
                name: 'TuDinero',
                params: { dinero: 'transferencias' },
                query: companyQuery,
              }"
            >
              <template #trailing>
                <span
                  class="lucide-chevron-right size-5 text-ink-gray-5"
                  aria-hidden="true"
                />
              </template>
            </ListRow>
          </li>
        </ul>
      </section>

      <!-- Tu dinero, in the plan's order: what waits to be explained, the debts, the cushion, where the money goes (pages/TuDinero.vue). -->
      <section v-if="data.can?.saldos" class="mt-6" aria-label="Tu dinero">
        <h2 class="px-4 pb-1 text-sm font-semibold text-ink-gray-7">
          Tu dinero
        </h2>
        <ul class="divide-y divide-outline-gray-1">
          <li data-bancos-por-explicar>
            <ListRow
              title="Por explicar"
              :subtitle="
                data.pending
                  ? `${pendingText(data.pending)}: di qué fueron`
                  : 'Lo que traen el banco y tus tarjetas, explicado'
              "
              icon="lucide-list-checks"
              :to="porExplicar"
            >
              <template #trailing>
                <span
                  class="lucide-chevron-right size-5 text-ink-gray-5"
                  aria-hidden="true"
                />
              </template>
            </ListRow>
          </li>
          <li data-bancos-deudas>
            <ListRow
              title="Deudas y plan de pago"
              :subtitle="deudasLine"
              icon="lucide-trending-down"
              :to="{
                name: 'TuDinero',
                params: { dinero: 'deudas' },
                query: companyQuery,
              }"
            >
              <template #trailing>
                <span
                  class="lucide-chevron-right size-5 text-ink-gray-5"
                  aria-hidden="true"
                />
              </template>
            </ListRow>
          </li>
          <li data-bancos-pronostico>
            <ListRow
              title="Pronóstico"
              subtitle="Lo que tendrás en 7 y 30 días, y tus ventas del mes"
              icon="lucide-calendar-clock"
              :to="{
                name: 'TuDinero',
                params: { dinero: 'pronostico' },
                query: companyQuery,
              }"
            >
              <template #trailing>
                <span
                  class="lucide-chevron-right size-5 text-ink-gray-5"
                  aria-hidden="true"
                />
              </template>
            </ListRow>
          </li>
          <li data-bancos-colchon>
            <ListRow
              title="Colchón"
              subtitle="Meses de gastos que tienes guardados"
              icon="lucide-piggy-bank"
              :to="{
                name: 'TuDinero',
                params: { dinero: 'colchon' },
                query: companyQuery,
              }"
            >
              <template #trailing>
                <span
                  class="lucide-chevron-right size-5 text-ink-gray-5"
                  aria-hidden="true"
                />
              </template>
            </ListRow>
          </li>
          <li data-bancos-adondeva>
            <ListRow
              title="¿A dónde va el dinero?"
              subtitle="Lo que entró y salió del mes, por destino, y tus gastos fijos"
              icon="lucide-chart-pie"
              :to="{
                name: 'TuDinero',
                params: { dinero: 'a-donde-va' },
                query: companyQuery,
              }"
            >
              <template #trailing>
                <span
                  class="lucide-chevron-right size-5 text-ink-gray-5"
                  aria-hidden="true"
                />
              </template>
            </ListRow>
          </li>
        </ul>
      </section>

      <section v-if="data.can?.catalogo" class="mt-6" aria-label="Contabilidad">
        <h2 class="px-4 pb-1 text-sm font-semibold text-ink-gray-7">
          Contabilidad
        </h2>
        <ul class="divide-y divide-outline-gray-1">
          <li>
            <ListRow
              title="Catálogo de cuentas"
              subtitle="Todas tus cuentas con su saldo y su código SAT"
              icon="lucide-folder"
              :to="{ name: 'CatalogoCuentas', query: companyQuery }"
            >
              <template #trailing>
                <span
                  class="lucide-chevron-right size-5 text-ink-gray-5"
                  aria-hidden="true"
                />
              </template>
            </ListRow>
          </li>
          <li v-if="data.can?.saldos">
            <ListRow
              title="Balanza de comprobación"
              subtitle="Saldos, cargos y abonos del mes"
              icon="lucide-chart-column"
              :to="{ name: 'Balanza', query: companyQuery }"
            >
              <template #trailing>
                <span
                  class="lucide-chevron-right size-5 text-ink-gray-5"
                  aria-hidden="true"
                />
              </template>
            </ListRow>
          </li>
          <li v-if="data.can?.saldos" data-bancos-estados-financieros>
            <ListRow
              title="Estados financieros"
              subtitle="Resultados, balance general, flujo y antigüedad"
              icon="lucide-file-spreadsheet"
              :to="{ name: 'EstadosFinancieros', query: companyQuery }"
            >
              <template #trailing>
                <span
                  class="lucide-chevron-right size-5 text-ink-gray-5"
                  aria-hidden="true"
                />
              </template>
            </ListRow>
          </li>
        </ul>
      </section>
      <div class="h-24 flex-none lg:h-10" aria-hidden="true" />
    </template>
  </div>
</template>
<script setup>
import { computed, defineAsyncComponent, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { Button } from 'frappe-ui'
import { AppBar, EmptyState, ListRow } from '@/components/ui'
import CuentaCard from './CuentaCard.vue'
import { LIVE_DOCTYPES, bancosApi, errorText, money } from './bancos'
import { useLiveList } from '@/composables/liveList'
import { createListCache } from '@/utils/listCache'
import { needsChipText } from './conectados'
import { deudasApi, monthLabel } from '@/components/deudas/deudas'
import { hoyIso, transferenciasApi } from '@/components/dinero/transferencias'

// Bancos conectados (syncfy_connector, retired): its own chunk, only where its logins are.
const ConexionesSeccion = defineAsyncComponent(
  () => import('./ConexionesSeccion.vue'),
)
// Avisos del banco (erpnext_mexico_compliance): only where the plan includes it.
const AvisosSeccion = defineAsyncComponent(() => import('./AvisosSeccion.vue'))
// Statements by mail and uploads are set and sent in Contador's Bancos, Fuentes tab.
const FUENTES = '/contador/bancos?tab=fuentes'

const props = defineProps({
  /** Left column of the desktop split: a compact bar, no bell. */
  pane: { type: Boolean, default: false },
  selected: { type: String, default: '' },
  selectedConexion: { type: String, default: '' },
  selectedAvisos: { type: Boolean, default: false },
})

const route = useRoute()
const router = useRouter()
const data = ref(null)
const loadError = ref('')
const company = computed(() =>
  String(route.query.empresa || data.value?.company || ''),
)
const companyQuery = computed(() =>
  route.query.empresa ? { empresa: route.query.empresa } : {},
)
const scopes = computed(() =>
  (data.value?.empresas || []).length > 1
    ? data.value.empresas.map((name) => ({ value: name, label: name }))
    : [],
)

const LABELS = {
  banco: 'Bancos',
  tarjeta: 'Tarjetas de crédito',
  efectivo: 'Efectivo',
}
const groups = computed(() => {
  const out = []
  for (const card of data.value?.cards || []) {
    let group = out.find((g) => g.kind === card.kind)
    if (!group) {
      group = { kind: card.kind, label: LABELS[card.kind], cards: [], total: 0 }
      out.push(group)
    }
    group.cards.push(card)
    if (card.balance === null || card.currency !== data.value.currency)
      group.total = null
    else if (group.total !== null) group.total += Number(card.balance) || 0
  }
  return out
})

const porExplicar = computed(() => ({
  name: 'TuDinero',
  params: { dinero: 'por-explicar' },
  query: companyQuery.value,
}))

function pendingText(n) {
  return n === 1 ? '1 movimiento por explicar' : `${n} movimientos por explicar`
}

// Logins that need the person, reported by «Conexiones con tu banco».
const needs = ref([])
function openNeeds() {
  if (needs.value.length === 1) {
    router.push({
      name: 'BancoConexion',
      params: { conexion: needs.value[0].name },
      query: companyQuery.value,
    })
    return
  }
  const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  document
    .querySelector('[data-bancos-conexiones]')
    ?.scrollIntoView({ block: 'start', behavior: still ? 'auto' : 'smooth' })
}

// «Deudas y plan de pago»: what is owed and when it ends, read after the cards.
const deudas = ref(null)
const deudasLine = computed(() => {
  const b = deudas.value
  if (!b || !b.debts?.length)
    return 'Cuándo terminas de pagar tus tarjetas y préstamos'
  const owed = `Debes ${money(b.owed, b.currency || data.value?.currency)}`
  return b.plan?.finished
    ? `${owed} · libre en ${monthLabel(b.plan.free_on)}`
    : owed
})
// «Transferencias de clientes»: today's checks in one line.
const transferencias = ref(null)
const transferenciasLine = computed(() => {
  const r = transferencias.value?.resumen
  if (!r) return 'Revisa con Banxico si una transferencia llegó'
  const parts = []
  if (r.llegaron)
    parts.push(`${r.llegaron} ${r.llegaron === 1 ? 'llegó' : 'llegaron'} hoy`)
  if (r.buscando) parts.push(`${r.buscando} buscando`)
  if (r.no_aparecen)
    parts.push(
      `${r.no_aparecen} no ${r.no_aparecen === 1 ? 'aparece' : 'aparecen'}`,
    )
  if (r.sin_venta) parts.push(`${r.sin_venta} sin venta`)
  return parts.length ? parts.join(', ') : 'Hoy no hay transferencias revisadas'
})
async function loadTransferencias() {
  if (!data.value?.can?.saldos) return
  try {
    const today = hoyIso()
    transferencias.value = await transferenciasApi('lista', {
      company: route.query.empresa || undefined,
      desde: today,
      hasta: today,
    })
  } catch {
    transferencias.value = null // the row still opens the page, which says why
  }
}

async function loadDeudas() {
  if (!data.value?.can?.saldos) return
  try {
    deudas.value = await deudasApi('board', {
      company: route.query.empresa || undefined,
    })
  } catch {
    deudas.value = null // the row still opens the page, which says why
  }
}

function pickCompany(value) {
  router.replace({ query: { ...route.query, empresa: value } })
}

// The accounts' last answer paints at once on a visit; the read replaces it.
const listCache = createListCache('bancos', () => [
  String(route.query.empresa || ''),
])

let sequence = 0
// `quiet` (a live refresh): the cards on screen stay, and a failed read keeps them.
async function load({ quiet = false } = {}) {
  const mine = ++sequence
  const listAt = listCache.key()
  if (!quiet) {
    listCache.paint((result) => (data.value = result))
    loadError.value = ''
  }
  try {
    const result = await bancosApi('cuentas', {
      company: route.query.empresa || '',
    })
    if (mine !== sequence) return
    data.value = result
    listCache.save(listAt, result)
    if (!quiet) {
      loadDeudas()
      loadTransferencias()
    }
  } catch (error) {
    if (mine === sequence && !quiet) loadError.value = errorText(error)
  }
}
watch(
  () => route.query.empresa,
  () => load(),
  { immediate: true },
)
// Money that moves elsewhere moves the balances here, read again at most
// every 10 s on a busy day.
useLiveList(LIVE_DOCTYPES, () => load({ quiet: true }), {
  minIntervalMs: 10000,
})
defineExpose({ reload: load, props })
</script>
