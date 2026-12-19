<template>
  <!-- Transferencias (crm docs/DINERO_EN_ORDEN.md §3e): every transfer a
       customer said they sent and what Banxico or the bank says, with the
       ones that reached the bank without a sale. Who cannot see the money
       sees the transfers they checked. -->
  <div
    class="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto"
    data-transferencias
  >
    <AppBar
      title="Transferencias"
      context="Bancos"
      :back="{ name: 'Bancos', query: companyQuery }"
      back-label="Volver a Bancos"
      :loading="loading && !!data"
    >
      <template v-if="setup?.ve_todas" #actions>
        <button
          v-if="depositos"
          type="button"
          class="press grid size-10 place-items-center rounded-full text-ink-gray-7"
          aria-label="Reglas de aplicación"
          title="Reglas de aplicación"
          data-depositos-reglas-abrir
          @click="openReglas"
        >
          <span class="lucide-list-checks size-5" aria-hidden="true" />
        </button>
        <button
          type="button"
          class="press grid size-10 place-items-center rounded-full text-ink-gray-7"
          aria-label="Cómo se revisan"
          title="Cómo se revisan"
          data-transferencias-ajustes-abrir
          @click="sheets.ajustes = true"
        >
          <span class="lucide-settings-2 size-5" aria-hidden="true" />
        </button>
      </template>
    </AppBar>

    <p
      v-if="error"
      role="alert"
      class="mx-4 my-3 rounded-6 bg-surface-red-1 p-4 text-sm text-ink-red-7"
      data-transferencias-problema
    >
      {{ error }}
    </p>

    <!-- Nothing can be checked until an account has its CLABE. -->
    <section
      v-if="setup && !setup.cuentas.length"
      class="mx-4 mt-2 flex-none rounded-7 border border-outline-gray-2 p-4"
      data-transferencias-sin-cuenta
    >
      <p class="text-base font-medium text-ink-gray-9">
        Falta la CLABE donde te transfieren
      </p>
      <p class="mt-1 text-sm text-ink-gray-6">
        Con ella Muelle pregunta a Banxico si una transferencia llegó.
        {{
          setup.ve_todas
            ? 'Agrégala en un minuto.'
            : 'Pídele al dueño que la agregue.'
        }}
      </p>
      <Button
        v-if="setup.ve_todas"
        class="mt-3 min-h-11"
        variant="solid"
        label="Agregar la CLABE"
        @click="sheets.ajustes = true"
      />
    </section>

    <div
      v-if="!data && !error"
      role="status"
      aria-label="Cargando…"
      class="space-y-3 px-4 py-4"
    >
      <div class="h-24 animate-pulse rounded-7 bg-surface-gray-2" />
      <div class="h-14 animate-pulse rounded-7 bg-surface-gray-2" />
      <div class="h-14 animate-pulse rounded-7 bg-surface-gray-2" />
    </div>

    <template v-else-if="data">
      <!-- The period's totals; each tile is also its list's filter. -->
      <section
        class="mx-4 mt-2 grid flex-none grid-cols-2 gap-2 lg:grid-cols-4"
        aria-label="Resumen"
        data-transferencias-resumen
      >
        <KpiTile
          label="Llegaron"
          :value="fmt(data.resumen.llegaron_total)"
          :hint="
            countText(data.resumen.llegaron, 'transferencia', 'transferencias')
          "
          :pressed="filtro === 'Arrived'"
          @click="toggle('Arrived')"
        />
        <KpiTile
          label="Buscando"
          :value="String(data.resumen.buscando)"
          :tone="data.resumen.buscando ? 'warning' : 'neutral'"
          hint="Banxico o tu banco"
          :pressed="filtro === 'Searching'"
          @click="toggle('Searching')"
        />
        <KpiTile
          label="Sin venta"
          :value="fmt(data.resumen.sin_venta_total)"
          :tone="data.resumen.sin_venta ? 'warning' : 'neutral'"
          :hint="
            data.resumen.sin_venta
              ? countText(data.resumen.sin_venta, 'sin cobrar', 'sin cobrar')
              : 'Todo tiene venta'
          "
          :pressed="filtro === 'sin_venta'"
          @click="toggle('sin_venta')"
        />
        <KpiTile
          label="No llegan"
          :value="String(data.resumen.no_aparecen + data.resumen.no_coinciden)"
          :tone="
            data.resumen.no_aparecen + data.resumen.no_coinciden
              ? 'danger'
              : 'neutral'
          "
          :hint="
            data.resumen.no_coinciden
              ? `${data.resumen.no_coinciden} no coinciden`
              : 'Ni Banxico ni el banco'
          "
          :pressed="filtro === 'Not found'"
          @click="toggle('Not found')"
        />
      </section>

      <div class="mx-4 mt-3 flex-none">
        <Segmented
          v-model="periodo"
          label="Periodo"
          :options="PERIODOS"
          data-transferencias-periodo
        />
      </div>
      <FilterChips
        v-model="filtro"
        class="mt-3 flex-none"
        label="Ver"
        :chips="chips"
      />
      <div class="mx-4 mt-3 flex-none">
        <input
          v-model="q"
          type="search"
          autocomplete="off"
          class="min-h-11 w-full rounded-full border border-outline-gray-2 bg-surface-base px-4 text-base text-ink-gray-9"
          placeholder="Buscar nombre, banco, clave o monto"
          aria-label="Buscar transferencias"
          data-transferencias-buscar
        />
      </div>

      <!-- Payment proofs customers sent by chat: each a check for one person. -->
      <div
        v-if="filtro === 'comprobantes'"
        class="mx-4 mt-3 flex flex-col gap-3 pb-28"
        data-transferencias-comprobantes
      >
        <EmptyState
          v-if="proofs && !proofs.filas.length"
          state="empty"
          title="Sin comprobantes por revisar"
          message="Cuando un cliente mande su comprobante por chat, aparece aquí."
        />
        <ProofCheckCard
          v-for="(p, i) in proofs?.filas || []"
          :key="p.name"
          :proof="p"
          @update:proof="(next) => (proofs.filas[i] = next)"
          @decidido="loadProofs()"
        />
      </div>

      <!-- Deposits nothing explained: whose each one is, one tap books it. -->
      <div
        v-else-if="filtro === 'depositos'"
        class="mx-4 mt-3 flex flex-col gap-3 pb-28"
        data-transferencias-depositos
      >
        <EmptyState
          v-if="depositos && !depositos.filas.length"
          state="empty"
          title="Cada depósito tiene dueño"
        />
        <DepositoCard
          v-for="(d, i) in depositos?.filas || []"
          :key="d.name"
          :deposito="d"
          :writes="depositWrites"
          @update:deposito="(next) => (depositos.filas[i] = next)"
          @comprobante="openProof"
        />
      </div>

      <VentasSinComprobar
        v-else-if="filtro === 'sin_comprobar'"
        class="mx-4 mt-3 pb-28"
        :company="String(route.query.empresa || '')"
        @cambio="load()"
      />

      <EmptyState
        v-else-if="!data.filas.length"
        class="mt-6"
        state="empty"
        :title="emptyTitle"
        :message="emptyMessage"
      />

      <div v-else class="trf-list mt-3 pb-28" data-transferencias-lista>
        <section
          v-for="g in grupos"
          :key="g.fecha"
          :aria-label="diaTexto(g.fecha)"
        >
          <h2
            class="sticky top-0 z-10 flex items-baseline justify-between gap-3 bg-surface-base px-4 py-2 text-sm"
          >
            <span class="font-semibold text-ink-gray-8">{{
              diaTexto(g.fecha)
            }}</span>
            <span class="num text-ink-gray-6">{{ dayTotal(g) }}</span>
          </h2>
          <div
            class="trf-head px-4 pb-1 text-xs text-ink-gray-6"
            aria-hidden="true"
          >
            <span>Hora</span><span>Quién envió</span
            ><span class="trf-col-ruta">{{
              unaCuenta ? 'Banco' : 'Banco y cuenta'
            }}</span
            ><span class="text-right">Monto</span><span>Estado</span
            ><span class="trf-col-venta">Venta</span
            ><span class="trf-col-quien">Revisó</span>
          </div>
          <ul class="divide-y divide-outline-gray-1">
            <li v-for="f in g.filas" :key="f.name">
              <button
                type="button"
                class="trf-row press w-full px-4 py-2.5 text-left hover:bg-surface-gray-1"
                :data-transferencia-fila="f.name"
                :data-estado="f.estado"
                @click="openDetail(f.name)"
              >
                <span class="trf-hora num text-sm text-ink-gray-6">{{
                  f.hora || '—'
                }}</span>
                <span class="trf-quien min-w-0">
                  <span
                    class="block break-words text-base"
                    :class="f.ordenante ? 'text-ink-gray-9' : 'text-ink-gray-6'"
                    >{{ quienTexto(f) }}</span
                  >
                  <span
                    class="trf-sub block truncate text-sm text-ink-gray-6"
                    >{{ rutaTexto(f, { unaCuenta }) }}</span
                  >
                </span>
                <span class="trf-col-ruta truncate text-sm text-ink-gray-7">{{
                  rutaTexto(f, { unaCuenta })
                }}</span>
                <span class="trf-monto text-right">
                  <span
                    class="num block text-base font-medium text-ink-gray-9"
                    >{{ fmt(f.monto) }}</span
                  >
                  <span
                    class="trf-sub trf-venta block truncate text-sm"
                    :class="ventaTono(f)"
                    >{{ ventaTexto(f) }}</span
                  >
                </span>
                <span class="trf-estado">
                  <StatusChip
                    :label="estadoDe(f.estado).label"
                    :tone="estadoDe(f.estado).tone"
                  />
                </span>
                <span
                  class="trf-col-venta truncate text-sm"
                  :class="ventaTono(f)"
                  >{{
                    f.venta?.name ||
                    (f.propia
                      ? 'Entre tus cuentas'
                      : f.sin_venta
                        ? 'Sin venta'
                        : '—')
                  }}</span
                >
                <span class="trf-col-quien truncate text-sm text-ink-gray-7">{{
                  f.revisada_por || 'El banco'
                }}</span>
              </button>
            </li>
          </ul>
        </section>
      </div>
    </template>

    <Fab
      v-if="setup?.activo && setup?.cuentas?.length"
      label="Revisar transferencia"
      icon="lucide-badge-check"
      data-transferencias-revisar
      @click="sheets.revisar = true"
    />

    <RevisarTransferenciaSheet
      v-model:open="sheets.revisar"
      :setup="setup"
      :company="String(route.query.empresa || '')"
      @revisada="load()"
    />
    <TransferenciaSheet
      v-model:open="sheets.detalle"
      :name="detalle"
      :can-link="Boolean(setup?.ve_todas)"
      @cambio="load()"
    />
    <TransferenciasAjustesSheet
      v-model:open="sheets.ajustes"
      v-model:setup="setup"
    />
    <DepositosReglasSheet
      v-if="reglasWanted"
      v-model:open="sheets.reglas"
      :company="String(route.query.empresa || '')"
      :writes="depositWrites"
      @guardado="loadDepositos()"
    />
    <ProofSheet
      v-if="proofWanted"
      v-model:open="sheets.comprobante"
      :name="proofName"
      @decidido="loadProofs()"
    />
  </div>
</template>

<script setup>
import {
  computed,
  defineAsyncComponent,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  watch,
} from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Button } from 'frappe-ui'
import {
  AppBar,
  EmptyState,
  Fab,
  FilterChips,
  KpiTile,
  Segmented,
  StatusChip,
} from '@/components/ui'
import { errorText, money } from '@/components/bancos/bancos'
import {
  PASOS_LISTA,
  PERIODOS,
  diaTexto,
  estadoDe,
  filtroChips,
  porDia,
  quienTexto,
  rango,
  rechazoDefinitivo,
  rutaTexto,
  siguienteConsulta,
  transferenciasApi,
  ventaTexto,
  ventaTono,
} from '@/components/dinero/transferencias'
import { proofsApi, proofsAvailable } from '@/components/doco/inbox/proofs'
import { depositosApi } from '@/components/dinero/depositos'
import { useTapWrites } from '@/composables/useTapWrites'
import { tenantCurrency } from '@/utils/tenantFormat'

const RevisarTransferenciaSheet = defineAsyncComponent(
  () => import('@/components/dinero/RevisarTransferenciaSheet.vue'),
)
const TransferenciaSheet = defineAsyncComponent(
  () => import('@/components/dinero/TransferenciaSheet.vue'),
)
const TransferenciasAjustesSheet = defineAsyncComponent(
  () => import('@/components/dinero/TransferenciasAjustesSheet.vue'),
)
const ProofCheckCard = defineAsyncComponent(
  () => import('@/components/doco/inbox/ProofCheckCard.vue'),
)
const ProofSheet = defineAsyncComponent(
  () => import('@/components/doco/inbox/ProofSheet.vue'),
)
const DepositoCard = defineAsyncComponent(
  () => import('@/components/dinero/DepositoCard.vue'),
)
const VentasSinComprobar = defineAsyncComponent(
  () => import('@/components/dinero/VentasSinComprobar.vue'),
)
const DepositosReglasSheet = defineAsyncComponent(
  () => import('@/components/dinero/DepositosReglasSheet.vue'),
)

const route = useRoute()
const router = useRouter()
const setup = ref(null)
const data = ref(null)
const loading = ref(false)
const error = ref('')
const periodo = ref(String(route.query.periodo || 'hoy'))
const filtro = ref(String(route.query.ver || ''))
const q = ref('')
const detalle = ref('')
const sheets = reactive({
  revisar: route.query.revisar === '1',
  detalle: false,
  ajustes: false,
  comprobante: false,
  reglas: route.query.reglas === '1',
})
const proofs = ref(null)
const proofName = ref('')
const proofWanted = ref(false)
const depositos = ref(null)
// The deposit cards' and the rules sheet's taps: one write at a time, one
// deposits read after a run of them.
const depositWrites = useTapWrites({ settle: () => loadDepositos() })
const reglasWanted = ref(sheets.reglas)
let timer = null
let searchTimer = null
// Views with their own lists: the transfers list is not filtered by them.
const VISTAS_PROPIAS = ['comprobantes', 'depositos', 'sin_comprobar']

const companyQuery = computed(() =>
  route.query.empresa ? { empresa: route.query.empresa } : {},
)
const chips = computed(() =>
  filtroChips(
    data.value?.resumen,
    proofs.value ? proofs.value.por_revisar : null,
    depositos.value ? depositos.value.por_revisar : null,
  ),
)
const grupos = computed(() => porDia(data.value?.filas || []))
const fmt = (amount) => money(amount, data.value?.currency || tenantCurrency())
const unaCuenta = computed(() => (setup.value?.cuentas?.length || 0) <= 1)

const emptyTitle = computed(() =>
  filtro.value
    ? 'Nada en esta vista'
    : periodo.value === 'hoy'
      ? 'Hoy no hay transferencias'
      : 'Sin transferencias en estos días',
)
const emptyMessage = computed(() =>
  setup.value?.cuentas?.length
    ? 'Cuando un cliente te transfiera, revísala aquí o en caja: Muelle la busca en Banxico.'
    : 'Agrega la CLABE de tu cuenta para revisar transferencias.',
)

function countText(n, one, many) {
  return n === 1 ? `1 ${one}` : `${n} ${many}`
}

function dayTotal(group) {
  const arrived = group.filas.filter((f) => f.estado === 'Arrived')
  const total = arrived.reduce((sum, f) => sum + f.monto, 0)
  return `${countText(arrived.length, 'llegó', 'llegaron')}, ${fmt(total)}`
}

function toggle(value) {
  filtro.value = filtro.value === value ? '' : value
}

async function loadSetup() {
  try {
    setup.value = await transferenciasApi('inicio', {
      company: route.query.empresa || undefined,
    })
  } catch (e) {
    error.value = errorText(e)
  }
}

/** → true when the list came, 'rechazo' when the server refused it for good, false on a blip. */
async function load() {
  loading.value = true
  try {
    loadProofs()
    loadDepositos()
    data.value = await transferenciasApi('lista', {
      company: route.query.empresa || undefined,
      ...rango(periodo.value),
      filtro:
        filtro.value && !VISTAS_PROPIAS.includes(filtro.value)
          ? filtro.value
          : undefined,
      q: q.value.trim() || undefined,
    })
    error.value = ''
    return true
  } catch (e) {
    error.value = errorText(e)
    return rechazoDefinitivo(e) ? 'rechazo' : false
  } finally {
    loading.value = false
  }
}

/** The chat payment proofs (doco comprobantes_pago), for who reviews them. */
async function loadProofs() {
  if (!proofsAvailable()) return
  try {
    proofs.value = await proofsApi('lista', {
      company: route.query.empresa || undefined,
    })
  } catch {
    proofs.value = null
  }
}

/** Deposits nobody said whose they are (doco depositos), for who sees the money. */
async function loadDepositos() {
  if (!proofsAvailable()) return
  // a read a write overtook would paint the cards from before it
  const from = depositWrites.readFrom()
  try {
    const out = await depositosApi('lista', {
      company: route.query.empresa || undefined,
    })
    // The one a bell or Pendientes opened goes first, read even when older.
    const wanted = String(route.query.d || '')
    if (wanted) {
      const at = out.filas.findIndex((f) => f.name === wanted)
      const row =
        at >= 0
          ? out.filas.splice(at, 1)[0]
          : await depositosApi('ver', { name: wanted }).catch(() => null)
      if (row) out.filas.unshift(row)
    }
    if (depositWrites.isFresh(from)) depositos.value = out
  } catch {
    if (depositWrites.isFresh(from)) depositos.value = null
  }
}

function openReglas() {
  reglasWanted.value = true
  sheets.reglas = true
}

function openProof(name) {
  proofName.value = name
  proofWanted.value = true
  sheets.comprobante = true
}

function openDetail(name) {
  detalle.value = name
  sheets.detalle = true
}

watch([periodo, filtro], () => {
  router.replace({
    query: {
      ...route.query,
      periodo: periodo.value === 'hoy' ? undefined : periodo.value,
      ver: filtro.value || undefined,
    },
  })
  load()
})
watch(q, () => {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(load, 250)
})
watch(
  () => route.query.t,
  (name) => {
    if (name) openDetail(String(name))
  },
  { immediate: true },
)
watch(
  () => route.query.c,
  (name) => {
    if (name) openProof(String(name))
  },
  { immediate: true },
)

// Checks settle on the server while the page is open: the list follows them quietly while someone
// uses it, and stops 30 minutes after the last touch, after a refusal or after failures in a row
// (siguienteConsulta). A touch, a key or coming back to the tab starts it again.
let refreshSince = Date.now()
let refreshErrors = 0
let refreshStopped = false

function scheduleRefresh() {
  clearTimeout(timer)
  timer = null
  const wait = siguienteConsulta(
    PASOS_LISTA,
    Date.now() - refreshSince,
    refreshErrors,
  )
  if (wait === null || refreshStopped) return
  timer = setTimeout(async () => {
    timer = null
    if (!document.hidden && !loading.value) {
      const ok = await load()
      if (ok === 'rechazo') refreshStopped = true
      refreshErrors = ok === true ? 0 : refreshErrors + 1
    }
    scheduleRefresh()
  }, wait)
}

function wakeRefresh() {
  refreshSince = Date.now()
  if (refreshStopped) return
  if (!timer) {
    refreshErrors = 0
    scheduleRefresh()
  }
}

function onVisible() {
  if (!document.hidden) wakeRefresh()
}

onMounted(() => {
  loadSetup()
  load()
  scheduleRefresh()
  window.addEventListener('pointerdown', wakeRefresh, { passive: true })
  window.addEventListener('keydown', wakeRefresh)
  document.addEventListener('visibilitychange', onVisible)
})
onBeforeUnmount(() => {
  clearTimeout(timer)
  clearTimeout(searchTimer)
  // no deposits read after the page left
  depositWrites.reset()
  window.removeEventListener('pointerdown', wakeRefresh)
  window.removeEventListener('keydown', wakeRefresh)
  document.removeEventListener('visibilitychange', onVisible)
})
</script>

<style scoped>
/* One list, two shapes: rows on a phone, a table where the list has room. */
.trf-list {
  container-type: inline-size;
}
.trf-head {
  display: none;
}
.trf-row {
  display: grid;
  grid-template-columns: 3rem minmax(0, 1fr) auto;
  grid-template-areas: 'hora quien monto';
  align-items: start;
  column-gap: 0.75rem;
}
.trf-hora {
  grid-area: hora;
  padding-top: 0.15rem;
}
.trf-quien {
  grid-area: quien;
}
.trf-monto {
  grid-area: monto;
  max-width: 9rem;
}
.trf-estado,
.trf-col-ruta,
.trf-col-venta,
.trf-col-quien {
  display: none;
}
@container (min-width: 720px) {
  .trf-head,
  .trf-row {
    display: grid;
    grid-template-columns:
      3.5rem minmax(10rem, 1.4fr) minmax(9rem, 1fr) 7.5rem 7.5rem minmax(
        7rem,
        0.8fr
      )
      minmax(6rem, 0.7fr);
    grid-template-areas: none;
    column-gap: 1rem;
    align-items: center;
  }
  .trf-hora,
  .trf-quien,
  .trf-monto {
    grid-area: auto;
    padding-top: 0;
    max-width: none;
  }
  .trf-sub {
    display: none;
  }
  .trf-estado,
  .trf-col-ruta,
  .trf-col-venta,
  .trf-col-quien {
    display: block;
  }
}
@container (min-width: 720px) and (max-width: 959px) {
  .trf-head,
  .trf-row {
    grid-template-columns: 3.5rem minmax(10rem, 1.4fr) minmax(8rem, 1fr) 7rem 7rem;
  }
  .trf-col-venta,
  .trf-col-quien {
    display: none;
  }
}
</style>
