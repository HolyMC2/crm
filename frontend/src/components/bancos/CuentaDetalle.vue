<template>
  <!-- One account (Shell SPEC §6 DD19): the balance hero (Square «Balance»),
       then its movements by day with one signed amount each, the bank's
       (Bank Transaction) or the books' (GL). A bank movement opens
       «Conciliar» with its suggested match (Xero «Matched invoice»). -->
  <div
    class="relative flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-y-auto"
    data-bancos-cuenta
  >
    <AppBar
      v-model:search="search"
      v-model:search-open="searchOpen"
      :back="pane ? false : backTo"
      back-label="Volver a Bancos"
      :context="header ? context : 'Bancos'"
      :title="header?.label || 'Cuenta'"
      :bell="!pane"
      :stack="false"
      searchable
      search-label="Buscar por importe o referencia"
      :loading="loading && !!rows.length"
    >
      <template v-if="pane" #actions>
        <RouterLink
          :to="{ name: 'Bancos', query: companyQuery }"
          class="flex size-12 flex-none items-center justify-center rounded-full text-ink-gray-7 hover:bg-surface-gray-2"
          aria-label="Cerrar cuenta"
        >
          <span class="lucide-x size-6" aria-hidden="true" />
        </RouterLink>
      </template>
    </AppBar>

    <div
      v-if="loadError"
      role="alert"
      class="mx-4 my-3 space-y-3 rounded-6 bg-surface-red-1 p-4 text-sm text-ink-red-7"
    >
      <p>{{ loadError }}</p>
      <Button label="Reintentar" @click="reload()" />
    </div>

    <!-- Hero: the balance, the bank's own figure when it syncs, and what is
         left to reconcile (one tap filters to it). -->
    <section
      v-if="header"
      class="px-4 pb-2 pt-3"
      aria-label="Saldo"
      data-bancos-hero
    >
      <p class="text-sm text-ink-gray-6">
        {{
          header.kind === 'tarjeta'
            ? 'Por pagar en la tarjeta'
            : 'Saldo en libros'
        }}
      </p>
      <p
        class="break-words text-3xl font-semibold tabular-nums"
        :class="
          Number(header.balance) < 0 ? 'text-ink-red-7' : 'text-ink-gray-9'
        "
      >
        {{ money(header.balance, header.currency) }}
      </p>
      <p
        v-if="header.bank_balance"
        class="mt-1 text-sm text-ink-gray-6"
        data-bancos-bank-balance
      >
        En el banco
        <span class="tabular-nums">{{
          money(header.bank_balance.amount, header.currency)
        }}</span>
        · {{ balanceWhen(header.bank_balance.at) }}
      </p>
      <!-- Cuadre: does the book balance agree with the bank, and why not. -->
      <button
        v-if="header.reconcilable && can.saldos"
        type="button"
        class="press mt-2 flex min-h-11 w-full items-center gap-2 rounded-6 text-left text-sm hover:bg-surface-gray-1"
        data-bancos-cuadre-abrir
        @click="cuadreOpen = true"
      >
        <span :class="[cuadreIcon, 'size-4 flex-none']" aria-hidden="true" />
        <span class="min-w-0 flex-1" :class="cuadreTone">{{ cuadreLine }}</span>
        <span
          class="lucide-chevron-right size-5 flex-none text-ink-gray-5"
          aria-hidden="true"
        />
      </button>
      <!-- Bancos conectados: the login that feeds this account, how fresh
           it is, and its step right here (Sincronizar ahora). -->
      <RouterLink
        v-if="feed"
        :to="{
          name: 'BancoConexion',
          params: { conexion: feed.name },
          query: companyQuery,
        }"
        class="mt-2 flex min-h-11 items-center gap-2 rounded-6 text-sm hover:bg-surface-gray-1"
        data-bancos-cuenta-conexion
      >
        <span
          class="lucide-refresh-cw size-4 flex-none text-ink-gray-6"
          aria-hidden="true"
        />
        <span class="min-w-0 flex-1">
          <span class="block text-ink-gray-8"
            >Se sincroniza con {{ conexionBank(feed) }}</span
          >
          <span class="block" :class="toneInk(feed.tone)">{{
            conexionLine(feed)
          }}</span>
        </span>
        <span
          class="lucide-chevron-right size-5 flex-none text-ink-gray-5"
          aria-hidden="true"
        />
      </RouterLink>
      <div class="mt-3 flex flex-wrap gap-2">
        <RouterLink
          v-if="feed && waitingOf(feed).revisar"
          :to="{
            name: 'BancoConexion',
            params: { conexion: feed.name },
            query: companyQuery,
          }"
          class="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-surface-amber-2 px-4 text-sm font-medium text-ink-amber-8"
          data-bancos-cuenta-revisar
        >
          {{ waitingText({ revisar: waitingOf(feed).revisar }) }}
        </RouterLink>
        <button
          v-if="header.pending"
          type="button"
          class="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-surface-amber-2 px-4 text-sm font-medium text-ink-amber-8"
          data-bancos-pending
          @click="setFilter('pendientes')"
        >
          {{
            header.pending === 1
              ? '1 por explicar'
              : `${header.pending} por explicar`
          }}
        </button>
        <span
          v-else-if="header.reconcilable && header.pending === 0"
          class="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-surface-green-2 px-4 text-sm font-medium text-ink-green-8"
        >
          <span class="lucide-check-check size-4" aria-hidden="true" />
          Todo conciliado
        </span>
        <!-- The statement: upload it here, or see and set how it arrives. -->
        <template v-if="header.reconcilable && can.estados">
          <label
            class="press inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full bg-surface-gray-2 px-4 text-sm font-medium text-ink-gray-8"
            :aria-busy="subiendo"
            data-bancos-subir-estado
          >
            <span
              :class="
                subiendo ? 'lucide-loader-circle animate-spin' : 'lucide-upload'
              "
              class="size-4"
              aria-hidden="true"
            />
            Subir estado
            <input
              ref="fileInput"
              type="file"
              class="sr-only"
              :accept="accept"
              :disabled="subiendo"
              @change="subir"
            />
          </label>
          <button
            type="button"
            class="press inline-flex min-h-11 items-center gap-1.5 rounded-full bg-surface-gray-2 px-4 text-sm font-medium text-ink-gray-8"
            data-bancos-como-llega-cuenta
            @click="canalOpen = true"
          >
            <span class="lucide-mail size-4" aria-hidden="true" />
            Cómo llega
          </button>
        </template>
        <RouterLink
          v-if="header.ledger"
          :to="{ name: 'CatalogoCuenta', params: { cuenta: header.ledger } }"
          class="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-outline-gray-2 px-4 text-sm text-ink-gray-8 hover:bg-surface-gray-1"
        >
          <span class="lucide-folder size-4" aria-hidden="true" />
          Cuenta contable
        </RouterLink>
      </div>
      <p
        v-if="subida"
        role="status"
        class="mt-2 text-sm"
        :class="subida.error ? 'text-ink-red-7' : 'text-ink-gray-7'"
        data-bancos-subida
      >
        {{ subida.text }}
      </p>
    </section>

    <div v-if="header?.reconcilable" class="px-4 pt-2">
      <Segmented
        :model-value="state.vista"
        :options="vistas"
        label="Movimientos de"
        @update:model-value="(v) => navigate({ vista: v, filtro: '' })"
      />
    </div>
    <FilterChips
      class="py-2"
      :model-value="state.filtro"
      :chips="chips"
      deselectable
      label="Filtrar movimientos"
      @update:model-value="setFilter"
    />

    <div
      v-if="loading && !rows.length"
      role="status"
      aria-label="Cargando movimientos…"
      class="space-y-3 px-4 py-2"
    >
      <div
        v-for="n in 6"
        :key="n"
        class="h-14 animate-pulse rounded-6 bg-surface-gray-2"
      />
    </div>
    <EmptyState
      v-else-if="!rows.length && !loadError"
      class="py-10"
      :state="list && !list.readable ? 'denied' : 'empty'"
      :title="empty.title"
      :message="empty.message"
      :action="empty.action"
      @action="clearAll"
    />
    <div v-else data-bancos-movimientos>
      <section
        v-for="group in groups"
        :key="group.day"
        :aria-label="group.label"
      >
        <h2
          class="sticky top-0 z-[1] bg-surface-base px-4 pb-1 pt-3 text-sm font-semibold text-ink-gray-7"
        >
          {{ group.label }}
        </h2>
        <ul class="divide-y divide-outline-gray-1">
          <li
            v-for="row in group.rows"
            :key="row.name"
            :data-fresh="live.fresh.value.has(row.name) ? '' : undefined"
          >
            <MovimientoRow
              :row="row"
              :vista="list?.vista || state.vista"
              :currency="header?.currency"
              @open="openRow"
            />
          </li>
        </ul>
      </section>
      <div
        v-if="list?.next !== null && list?.next !== undefined"
        class="p-4 text-center"
      >
        <Button
          label="Ver movimientos anteriores"
          :loading="loading"
          class="min-h-11"
          @click="load(list.next)"
        />
      </div>
      <div class="h-24 flex-none lg:h-10" aria-hidden="true" />
    </div>

    <ConciliarSheet
      v-model:open="sheetOpen"
      :movement="current"
      @changed="onChanged"
    />
    <EstadoCanalSheet
      v-if="canalMounted && header"
      v-model:open="canalOpen"
      :company="header.company"
      :cuenta="cuenta"
      :label="header.label"
      :currency="header.currency"
      @saved="loadHeader({ quiet: true })"
    />
    <CuadreSheet
      v-if="header?.reconcilable"
      v-model:open="cuadreOpen"
      :cuenta="cuenta"
      :label="header.label"
      @ver="verDesdeCuadre"
      @changed="reload"
    />
  </div>
</template>
<script setup>
import { computed, defineAsyncComponent, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { Button } from 'frappe-ui'
import { useDebounceFn } from '@vueuse/core'
import { AppBar, EmptyState, FilterChips, Segmented } from '@/components/ui'
import { useLiveList } from '@/composables/liveList'
import { shellBoot } from '@/composables/muelleShell'
import MovimientoRow from './MovimientoRow.vue'
import {
  LIVE_DOCTYPES,
  balanceWhen,
  bancosApi,
  cardContext,
  errorText,
  groupByDay,
  money,
  voucherRoute,
} from './bancos'

import {
  conexionBank,
  conexionLine,
  toneInk,
  waitingOf,
  waitingText,
} from './conectados'
import { differenceText } from './cuadre'
import { acceptFormats, estadosApi, fileToBase64 } from './estados'

const ConciliarSheet = defineAsyncComponent(
  () => import('./ConciliarSheet.vue'),
)
const CuadreSheet = defineAsyncComponent(() => import('./CuadreSheet.vue'))
const EstadoCanalSheet = defineAsyncComponent(
  () => import('./EstadoCanalSheet.vue'),
)

const props = defineProps({
  cuenta: { type: String, required: true },
  pane: { type: Boolean, default: false },
})
const route = useRoute()
const router = useRouter()

const state = computed(() => ({
  vista: route.query.vista === 'libros' ? 'libros' : 'banco',
  filtro: String(route.query.filtro || ''),
  q: String(route.query.q || ''),
}))
const search = ref(state.value.q)
const searchOpen = ref(!!state.value.q)
const header = ref(null)
const can = ref({})
const list = ref(null)
const rows = ref([])
const loading = ref(false)
const loadError = ref('')
const sheetOpen = ref(false)
const current = ref(null)
const cuadreOpen = ref(route.query.cuadre === '1')
const canalOpen = ref(false)
const canalMounted = ref(false)
watch(canalOpen, (open) => open && (canalMounted.value = true))
const fileInput = ref(null)
const subiendo = ref(false)
const subida = ref(null)
const accept = acceptFormats()

const companyQuery = computed(() =>
  route.query.empresa ? { empresa: route.query.empresa } : {},
)
const backTo = computed(() => ({ name: 'Bancos', query: companyQuery.value }))
const context = computed(() => (header.value ? cardContext(header.value) : ''))
// The bank login that feeds this account (syncfy_connector, only while it runs), if any.
const feed = computed(() => header.value?.conexion || null)
const vistas = [
  { value: 'banco', label: 'Banco' },
  { value: 'libros', label: 'Libros' },
]
const chips = computed(() => {
  const base = [
    { value: 'entradas', label: 'Entradas' },
    { value: 'salidas', label: 'Salidas' },
  ]
  if (header.value?.reconcilable && state.value.vista === 'banco')
    base.push({
      value: 'pendientes',
      label: 'Sin conciliar',
      count: header.value.pending || undefined,
    })
  // Book entries the bank does not show (Cuadre's «registros sin movimiento del banco»).
  if (header.value?.reconcilable && state.value.vista === 'libros')
    base.push({ value: 'sin_banco', label: 'Sin banco' })
  return base
})
const cuadreLine = computed(() => {
  const diff = header.value?.diferencia
  if (diff === null || diff === undefined)
    return header.value?.kind === 'tarjeta'
      ? '¿Cuadra con tu banco? Compara lo que debes'
      : '¿Cuadra con tu banco? Compara su saldo'
  return differenceText(diff, header.value.currency)
})
const cuadreAgrees = computed(() => {
  const diff = header.value?.diferencia
  return diff !== null && diff !== undefined && Math.abs(Number(diff)) < 0.005
})
const cuadreIcon = computed(() =>
  header.value?.diferencia === null || header.value?.diferencia === undefined
    ? 'lucide-circle-help text-ink-gray-6'
    : cuadreAgrees.value
      ? 'lucide-check-check text-ink-green-7'
      : 'lucide-triangle-alert text-ink-amber-8',
)
const cuadreTone = computed(() =>
  header.value?.diferencia === null || header.value?.diferencia === undefined
    ? 'text-ink-gray-8'
    : cuadreAgrees.value
      ? 'text-ink-green-8'
      : 'font-medium text-ink-amber-8',
)
const groups = computed(() => groupByDay(rows.value))
const empty = computed(() => {
  if (list.value && !list.value.readable)
    return {
      title: 'No puedes ver estos movimientos',
      message: 'Pide a tu encargado acceso a los movimientos bancarios.',
    }
  if (state.value.filtro || state.value.q)
    return {
      title: 'Ningún movimiento coincide',
      message: 'Prueba otro importe o quita el filtro.',
      action: 'Ver todos los movimientos',
    }
  return {
    title: 'Sin movimientos todavía',
    message:
      state.value.vista === 'banco'
        ? 'Los movimientos aparecen aquí cuando llegan con los avisos del banco o con el estado de cuenta.'
        : 'Los cobros, pagos y pólizas de esta cuenta aparecen aquí.',
  }
})

function navigate(next) {
  const query = { ...route.query, ...next }
  for (const key of Object.keys(query)) if (!query[key]) delete query[key]
  router.replace({ query })
}
function verDesdeCuadre({ vista, filtro }) {
  cuadreOpen.value = false
  navigate({ vista, filtro, q: '' })
}
function setFilter(value) {
  navigate({ filtro: value === state.value.filtro ? '' : value })
}
function clearAll() {
  search.value = ''
  navigate({ filtro: '', q: '' })
}

async function loadHeader({ quiet = false } = {}) {
  try {
    const result = await bancosApi('cuenta', { cuenta: props.cuenta })
    header.value = result.header
    can.value = result.can || {}
  } catch (error) {
    if (!quiet) loadError.value = errorText(error)
  }
}

let sequence = 0
// `quiet` (a live refresh): the movements already shown are read again in
// place, and a failed read keeps them. The server reads 50 to 100 at once.
const PAGE = 50
const LIVE_MAX = 100
async function load(start = 0, { quiet = false } = {}) {
  const mine = ++sequence
  loading.value = !quiet
  if (!quiet) loadError.value = ''
  try {
    const result = await bancosApi('movimientos', {
      cuenta: props.cuenta,
      vista: state.value.vista,
      filtro: state.value.filtro,
      q: state.value.q,
      start,
      ...(quiet ? { limit: Math.max(PAGE, rows.value.length) } : {}),
    })
    if (mine !== sequence) return
    list.value = result
    rows.value = start ? [...rows.value, ...result.rows] : result.rows
  } catch (error) {
    if (mine === sequence && !quiet) loadError.value = errorText(error)
  } finally {
    if (mine === sequence) loading.value = false
  }
}
function reload() {
  loadHeader()
  load()
}

// «Subir estado»: the file goes to this account's statements; Bancos reads it
// in the background and the movements it brings show here as they import.
async function subir(event) {
  const file = event.target?.files?.[0]
  if (!file || !header.value) return
  subiendo.value = true
  subida.value = null
  try {
    const result = await estadosApi('subir_estado', {
      company: header.value.company,
      bank_account: props.cuenta,
      filename: file.name,
      content_base64: await fileToBase64(file),
    })
    subida.value = {
      text:
        result?.status === 'Held'
          ? result.error_message || 'El estado necesita revisión.'
          : `Recibimos «${file.name}». Sus movimientos aparecen aquí en un momento.`,
      error: result?.status === 'Held',
    }
  } catch (error) {
    subida.value = { text: errorText(error), error: true }
  } finally {
    subiendo.value = false
    if (fileInput.value) fileInput.value.value = ''
  }
}

async function openRow(row) {
  if ((list.value?.vista || state.value.vista) === 'banco') {
    current.value = row
    sheetOpen.value = true
    return
  }
  const to = await voucherRoute(row.voucher, shellBoot.value)
  if (to) router.push(to)
}
// A run of taps in the movement's sheet reads the hero and the list once, after it.
const refreshAfterTaps = useDebounceFn(() => {
  loadHeader({ quiet: true })
  load(0, { quiet: true })
}, 1200)
function onChanged(result) {
  // The row reads its new state at once; the hero and the list refresh behind it.
  const row = rows.value.find((r) => r.name === result?.name)
  if (row && result) Object.assign(row, result.row || {})
  refreshAfterTaps()
}

// A bank line imported, a payment or a sale posted elsewhere shows here
// without a reload, at most every 10 s on a busy day; a new movement is
// marked for a moment. A list grown past LIVE_MAX by «more» keeps its rows.
const live = useLiveList(
  LIVE_DOCTYPES,
  async () => {
    loadHeader({ quiet: true })
    if (rows.value.length > LIVE_MAX) return
    const before = rows.value.map((row) => row.name)
    await load(0, { quiet: true })
    live.mark(
      before,
      rows.value.map((row) => row.name),
    )
  },
  { minIntervalMs: 10000 },
)

const pushSearch = useDebounceFn((q) => navigate({ q }), 300)
watch(search, (q) => pushSearch((q || '').trim()))
watch(
  () =>
    [props.cuenta, state.value.vista, state.value.filtro, state.value.q].join(
      '|',
    ),
  () => load(),
  { immediate: true },
)
watch(() => props.cuenta, loadHeader, { immediate: true })
// A movement named in the URL (?movimiento=) opens its sheet: Avisos, the bot's receipts.
watch(
  () => route.query.movimiento,
  (name) => {
    if (!name) return
    current.value = { name: String(name) }
    sheetOpen.value = true
  },
  { immediate: true },
)
</script>
