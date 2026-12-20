<template>
  <div
    class="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto bg-surface-base"
    data-cartera-page
  >
    <AppBar
      title="Cartera de empresas"
      context="Despacho"
      :back="{ name: 'Bancos' }"
      back-label="Volver a Bancos"
      :loading="loading && !!data"
    >
      <template #actions>
        <button
          type="button"
          class="ui-focus inline-flex min-h-11 min-w-11 items-center justify-center rounded-full text-ink-gray-7 hover:bg-surface-gray-2"
          aria-label="Actualizar cartera"
          data-cartera-refresh
          @click="load"
        >
          <span
            class="lucide-refresh-cw size-5"
            :class="loading ? 'animate-spin' : ''"
            aria-hidden="true"
          />
        </button>
      </template>
    </AppBar>

    <div
      v-if="error"
      role="alert"
      class="mx-4 my-4 rounded-7 bg-surface-red-1 p-4 text-sm text-ink-red-7"
      data-cartera-error
    >
      <p>{{ error }}</p>
      <button
        type="button"
        class="mt-3 inline-flex min-h-10 items-center rounded-full bg-surface-base px-4 text-sm font-medium text-ink-gray-9"
        data-cartera-retry
        @click="load"
      >
        Intentar de nuevo
      </button>
    </div>

    <div
      v-else-if="!data"
      role="status"
      aria-label="Cargando cartera de empresas…"
      class="space-y-4 px-4 py-4"
      data-cartera-loading
    >
      <div class="grid grid-cols-2 gap-2 md:grid-cols-4">
        <div
          v-for="n in 4"
          :key="n"
          class="h-24 animate-pulse rounded-7 bg-surface-gray-2"
        />
      </div>
      <div class="space-y-3">
        <div
          v-for="n in 3"
          :key="n"
          class="h-40 animate-pulse rounded-7 bg-surface-gray-2"
        />
      </div>
    </div>

    <template v-else>
      <section class="px-4 pt-2" aria-label="Resumen de la cartera">
        <KpiGrid data-cartera-kpis>
          <KpiTile
            label="Empresas atendidas"
            :value="kpis.empresas_atendidas"
            tone="neutral"
            data-kpi="empresas_atendidas"
          />
          <KpiTile
            label="Requieren atención hoy"
            :value="kpis.requieren_atencion"
            :tone="kpis.requieren_atencion > 0 ? 'danger' : 'success'"
            data-kpi="requieren_atencion"
          />
          <KpiTile
            label="Movimientos sin explicar"
            :value="kpis.movimientos_sin_explicar"
            :tone="kpis.movimientos_sin_explicar > 0 ? 'warning' : 'neutral'"
            data-kpi="movimientos_sin_explicar"
          />
          <KpiTile
            label="Períodos por cerrar"
            :value="kpis.periodos_por_cerrar"
            :tone="kpis.periodos_por_cerrar > 0 ? 'warning' : 'neutral'"
            data-kpi="periodos_por_cerrar"
          />
        </KpiGrid>
      </section>

      <section class="px-4 pt-4" aria-label="Buscar empresa o RFC">
        <div class="relative">
          <span
            class="lucide-search pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-gray-5"
            aria-hidden="true"
          />
          <input
            v-model="search"
            type="search"
            placeholder="Buscar por empresa o RFC…"
            aria-label="Buscar por empresa o RFC"
            class="ui-focus h-11 w-full rounded-full border border-outline-gray-2 bg-surface-gray-1 pl-10 pr-10 text-sm text-ink-gray-9 placeholder:text-ink-gray-5"
            data-cartera-search
          />
          <button
            v-if="search"
            type="button"
            class="absolute right-1.5 top-1/2 inline-flex size-8 -translate-y-1/2 items-center justify-center rounded-full text-ink-gray-5 hover:bg-surface-gray-2"
            aria-label="Limpiar búsqueda"
            data-cartera-clear-search
            @click="search = ''"
          >
            <span class="lucide-x size-4" aria-hidden="true" />
          </button>
        </div>
      </section>

      <FilterChips
        v-model="estado"
        class="pt-3"
        :chips="filterChips"
        :deselectable="false"
        label="Estado de las empresas"
      />

      <EmptyState
        v-if="!filteredEmpresas.length"
        class="py-12"
        state="empty"
        :title="
          allEmpresas.length
            ? 'Ninguna empresa coincide con el filtro'
            : 'Todavía no tienes empresas asignadas'
        "
        :message="
          allEmpresas.length
            ? 'Prueba otro nombre, RFC o vuelve a ver todas las empresas.'
            : 'Cuando te den acceso a una o más empresas aparecerán aquí.'
        "
      >
        <button
          v-if="allEmpresas.length"
          type="button"
          class="inline-flex min-h-10 items-center rounded-full bg-surface-gray-2 px-4 text-sm font-medium text-ink-gray-9"
          data-cartera-reset-filters
          @click="resetFilters"
        >
          Ver todas las empresas
        </button>
      </EmptyState>

      <ul
        v-else
        class="grid grid-cols-1 gap-3 px-4 pt-3 md:grid-cols-2 xl:grid-cols-3"
        data-cartera-list
      >
        <li
          v-for="empresa in filteredEmpresas"
          :key="empresa.id || empresa.company"
          class="flex flex-col justify-between gap-3 rounded-7 border border-outline-gray-1 bg-surface-gray-1 p-4"
          :data-cartera-card="empresa.company"
          :data-status="empresa.status"
        >
          <div class="space-y-3">
            <div class="flex items-start justify-between gap-2">
              <div class="min-w-0">
                <h2
                  class="truncate text-base font-semibold text-ink-gray-9"
                  data-cartera-company
                >
                  {{ empresa.company_name || empresa.company }}
                </h2>
                <p
                  class="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-ink-gray-6"
                >
                  <span v-if="empresa.rfc" class="font-mono" data-cartera-rfc>
                    {{ empresa.rfc }}
                  </span>
                  <span v-else data-cartera-rfc>Sin RFC registrado</span>
                  <span v-if="empresa.external && empresa.tenant">
                    · {{ empresa.tenant }}
                  </span>
                </p>
              </div>
              <StatusChip
                :label="statusMeta(empresa.status).label"
                :tone="statusMeta(empresa.status).tone"
                data-cartera-status
              />
            </div>

            <dl
              class="grid grid-cols-2 gap-2 rounded-6 bg-surface-base p-3 text-xs"
            >
              <div>
                <dt class="text-ink-gray-6">Sin explicar</dt>
                <dd
                  class="mt-0.5 text-sm font-semibold tabular-nums"
                  :class="
                    empresa.unreconciled_bank_count > 0
                      ? 'text-ink-amber-8'
                      : 'text-ink-gray-9'
                  "
                >
                  {{ empresa.unreconciled_bank_count }}
                </dd>
              </div>
              <div>
                <dt class="text-ink-gray-6">Facturas borrador</dt>
                <dd
                  class="mt-0.5 text-sm font-semibold tabular-nums text-ink-gray-9"
                >
                  {{ empresa.draft_invoices_count }}
                </dd>
              </div>
              <div>
                <dt class="text-ink-gray-6">Por cobrar</dt>
                <dd
                  class="mt-0.5 text-sm font-semibold tabular-nums text-ink-gray-9"
                >
                  {{ formatAmount(empresa.open_ar_total, empresa.currency) }}
                </dd>
              </div>
              <div>
                <dt class="text-ink-gray-6">Por pagar</dt>
                <dd
                  class="mt-0.5 text-sm font-semibold tabular-nums text-ink-gray-9"
                >
                  {{ formatAmount(empresa.open_ap_total, empresa.currency) }}
                </dd>
              </div>
              <div class="col-span-2 border-t border-outline-gray-1 pt-2">
                <dt class="text-ink-gray-6">Último cierre</dt>
                <dd class="mt-0.5 font-medium text-ink-gray-8">
                  {{ lockLabel(empresa) }}
                </dd>
              </div>
            </dl>

            <ul
              v-if="empresa.reasons?.length"
              class="space-y-1 text-xs text-ink-gray-7"
              data-cartera-reasons
            >
              <li
                v-for="reason in empresa.reasons"
                :key="reason"
                class="flex items-start gap-1.5"
              >
                <span
                  class="mt-1 size-1.5 flex-none rounded-full"
                  :class="statusMeta(empresa.status).dot"
                  aria-hidden="true"
                />
                <span>{{ reason }}</span>
              </li>
            </ul>
          </div>

          <nav
            class="grid grid-cols-2 gap-1.5 border-t border-outline-gray-1 pt-3 sm:grid-cols-4"
            :aria-label="`Accesos rápidos de ${empresa.company_name || empresa.company}`"
            data-cartera-links
          >
            <template v-for="action in QUICK_ACTIONS" :key="action.key">
              <a
                v-if="empresa.external"
                :href="linkFor(empresa, action.key)"
                target="_blank"
                rel="noopener noreferrer"
                class="ui-focus inline-flex min-h-9 items-center justify-center gap-1 rounded-6 bg-surface-base px-2.5 text-xs font-medium text-ink-gray-9 hover:bg-surface-gray-2"
                :data-cartera-link="action.key"
              >
                <span
                  :class="[action.icon, 'size-3.5 flex-none']"
                  aria-hidden="true"
                />
                <span class="truncate">{{ action.label }}</span>
              </a>
              <RouterLink
                v-else
                :to="linkFor(empresa, action.key)"
                class="ui-focus inline-flex min-h-9 items-center justify-center gap-1 rounded-6 bg-surface-base px-2.5 text-xs font-medium text-ink-gray-9 hover:bg-surface-gray-2"
                :data-cartera-link="action.key"
              >
                <span
                  :class="[action.icon, 'size-3.5 flex-none']"
                  aria-hidden="true"
                />
                <span class="truncate">{{ action.label }}</span>
              </RouterLink>
            </template>
          </nav>
        </li>
      </ul>

      <div class="h-24 flex-none lg:h-10" aria-hidden="true" />
    </template>
  </div>
</template>
<script setup>
import { computed, onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { call } from 'frappe-ui'
import {
  AppBar,
  EmptyState,
  FilterChips,
  KpiGrid,
  KpiTile,
  StatusChip,
} from '@/components/ui'
import { formatDate, formatMoney } from '@/utils/display'
import { errorText as sentenceOf } from '@/utils/errorText'
import { tenantCurrency } from '@/utils/tenantFormat'

const STATUS_META = {
  urgente: { label: 'Urgente', tone: 'danger', dot: 'bg-ink-red-7' },
  atencion: {
    label: 'Con pendientes',
    tone: 'warning',
    dot: 'bg-ink-amber-8',
  },
  al_dia: { label: 'Al día', tone: 'success', dot: 'bg-ink-green-8' },
}

const QUICK_ACTIONS = [
  { key: 'bancos', label: 'Bancos', icon: 'lucide-landmark', path: '/bancos' },
  {
    key: 'estados',
    label: 'Estados',
    icon: 'lucide-file-text',
    path: '/bancos/estados',
  },
  {
    key: 'cierre',
    label: 'Cierre',
    icon: 'lucide-lock',
    path: '/bancos/cierre',
  },
  {
    key: 'polizas',
    label: 'Pólizas',
    icon: 'lucide-book-open',
    path: '/bancos/polizas',
  },
]

const data = ref(null)
const loading = ref(false)
const error = ref('')
const estado = ref('')
const search = ref('')

const allEmpresas = computed(() => data.value?.empresas || [])

const kpis = computed(() => ({
  empresas_atendidas: data.value?.kpis?.empresas_atendidas ?? 0,
  requieren_atencion: data.value?.kpis?.requieren_atencion ?? 0,
  movimientos_sin_explicar: data.value?.kpis?.movimientos_sin_explicar ?? 0,
  periodos_por_cerrar: data.value?.kpis?.periodos_por_cerrar ?? 0,
}))

const counts = computed(() => {
  const fromServer = data.value?.counts
  if (fromServer) return fromServer
  const list = allEmpresas.value
  return {
    todas: list.length,
    urgente: list.filter((e) => e.status === 'urgente').length,
    atencion: list.filter((e) => e.status === 'atencion').length,
    al_dia: list.filter((e) => e.status === 'al_dia').length,
  }
})

const filterChips = computed(() => [
  { value: '', label: 'Todas', count: counts.value.todas },
  { value: 'urgente', label: 'Urgentes', count: counts.value.urgente },
  { value: 'atencion', label: 'Con pendientes', count: counts.value.atencion },
  { value: 'al_dia', label: 'Al día', count: counts.value.al_dia },
])

const filteredEmpresas = computed(() => {
  const needle = search.value.trim().toLowerCase()
  return allEmpresas.value.filter((item) => {
    if (estado.value && item.status !== estado.value) return false
    if (!needle) return true
    const haystack = [item.company_name, item.company, item.rfc, item.tenant]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
    return haystack.includes(needle)
  })
})

function statusMeta(code) {
  return STATUS_META[code] || STATUS_META.atencion
}

function formatAmount(value, currency) {
  return formatMoney(Number(value) || 0, currency || tenantCurrency())
}

function lockLabel(empresa) {
  if (empresa.accounts_frozen_upto) {
    const formatted = formatDate(empresa.accounts_frozen_upto)
    if (
      empresa.open_period_days !== null &&
      empresa.open_period_days !== undefined
    ) {
      return `${formatted} (hace ${empresa.open_period_days} días)`
    }
    return formatted
  }
  if (
    empresa.open_period_days !== null &&
    empresa.open_period_days !== undefined
  ) {
    return `${empresa.open_period_days} días abiertos`
  }
  return 'Sin cierre registrado'
}

function linkFor(empresa, key) {
  if (empresa.links?.[key]) return empresa.links[key]
  const action = QUICK_ACTIONS.find((a) => a.key === key)
  const base = action ? action.path : '/bancos'
  if (!empresa.company) return base
  return `${base}?empresa=${encodeURIComponent(empresa.company)}`
}

function resetFilters() {
  estado.value = ''
  search.value = ''
}

function readableError(err) {
  const message = sentenceOf(err)
  if (!message || /Traceback|Error \d{3}|^[A-Z][a-zA-Z]+Error/.test(message)) {
    return 'No pudimos cargar tu cartera. Revisa tu conexión e inténtalo de nuevo.'
  }
  return message
}

let sequence = 0
async function load() {
  const mine = ++sequence
  loading.value = true
  error.value = ''
  try {
    const result = await call('crm.api.cartera.resumen_cartera', {})
    if (mine === sequence) data.value = result
  } catch (err) {
    if (mine === sequence) error.value = readableError(err)
  } finally {
    if (mine === sequence) loading.value = false
  }
}

onMounted(load)
</script>
