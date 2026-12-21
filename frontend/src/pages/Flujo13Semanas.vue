<template>
  <!-- Bancos > Flujo a 13 semanas (/crm/bancos/flujo-13-semanas): pronóstico
       rodante de liquidez y colchón de efectivo respaldado por
       doco.workspaces.flujo_13_semanas. -->
  <div
    class="relative flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-surface-base"
    data-testid="flujo-13-semanas"
  >
    <AppBar
      title="Flujo a 13 semanas"
      context="Bancos · Liquidez"
      :back="backTo"
      back-label="Volver a Bancos"
      :scopes="companyScopes"
      :scope="activeCompany"
      scope-title="Empresa"
      :loading="loading && !!data"
      @update:scope="setCompany"
    >
      <template #actions>
        <button
          type="button"
          class="press flex size-11 flex-none items-center justify-center rounded-full text-ink-gray-7 active:bg-surface-gray-2 [@media(hover:hover)]:hover:bg-surface-gray-2"
          aria-label="Actualizar"
          title="Actualizar"
          data-testid="flujo-refresh"
          @click="load()"
        >
          <span class="lucide-refresh-cw size-5" aria-hidden="true" />
        </button>
      </template>
    </AppBar>

    <div class="min-h-0 flex-1 overflow-y-auto pb-24 lg:pb-12">
      <div class="mx-auto w-full max-w-5xl space-y-4 px-4 pt-2 sm:px-6">
        <EmptyState
          v-if="error"
          role="alert"
          state="error"
          title="No pudimos cargar el flujo a 13 semanas"
          :message="error"
          action="Reintentar"
          @action="load()"
        />

        <div
          v-else-if="loading && !data"
          role="status"
          aria-label="Cargando pronóstico de flujo…"
          class="space-y-3"
          data-testid="flujo-loading"
        >
          <div class="grid grid-cols-2 gap-2 md:grid-cols-4">
            <div
              v-for="n in 4"
              :key="n"
              class="h-24 animate-pulse rounded-7 bg-surface-gray-2"
            />
          </div>
          <div class="h-52 animate-pulse rounded-7 bg-surface-gray-2" />
          <div
            v-for="n in 4"
            :key="n"
            class="h-14 animate-pulse rounded-6 bg-surface-gray-2"
          />
        </div>

        <template v-else-if="data">
          <KpiGrid data-testid="flujo-kpis">
            <KpiTile
              label="Saldo hoy"
              :value="money(data.saldo_inicial)"
              :hint="cashAccountsHint"
              :tone="data.saldo_inicial < 0 ? 'danger' : 'neutral'"
              data-testid="kpi-saldo-hoy"
            />
            <KpiTile
              label="Entradas 13 sem"
              :value="money(data.entradas_13s)"
              :hint="inflowsHint"
              :tone="data.entradas_13s > 0 ? 'success' : 'neutral'"
              data-testid="kpi-entradas"
            />
            <KpiTile
              label="Salidas 13 sem"
              :value="money(data.salidas_13s)"
              :hint="outflowsHint"
              tone="neutral"
              data-testid="kpi-salidas"
            />
            <KpiTile
              label="Mínimo proyectado"
              :value="money(data.saldo_minimo)"
              :hint="minimumHint"
              :tone="minimumTone"
              data-testid="kpi-minimo"
            />
          </KpiGrid>

          <!-- Editable minimum cash buffer + runway summary -->
          <section
            class="flex flex-col gap-3 rounded-7 border border-outline-gray-2 bg-surface-gray-1 p-4 sm:flex-row sm:items-end sm:justify-between"
            aria-label="Colchón mínimo de efectivo"
            data-testid="flujo-buffer-card"
          >
            <div class="space-y-1">
              <h2 class="text-base font-semibold text-ink-gray-9">
                Colchón mínimo de efectivo
              </h2>
              <p class="text-sm text-ink-gray-7">
                Marca en alerta las semanas cuyo saldo proyectado baje de este
                monto.
                <span
                  class="font-medium text-ink-gray-9"
                  data-testid="flujo-runway-text"
                >
                  {{ runwaySummary }}
                </span>
              </p>
            </div>

            <form
              class="flex flex-wrap items-center gap-2"
              @submit.prevent="applyBuffer"
            >
              <label class="flex items-center gap-2">
                <span class="sr-only">Colchón mínimo de efectivo</span>
                <input
                  v-model="bufferInput"
                  type="number"
                  min="0"
                  step="any"
                  inputmode="decimal"
                  placeholder="0"
                  aria-label="Colchón mínimo de efectivo"
                  class="min-h-10 w-40 rounded-6 border border-outline-gray-2 bg-surface-base px-3 py-1.5 text-right text-sm tabular-nums text-ink-gray-9 focus:border-outline-gray-5 focus:outline-none"
                  data-testid="flujo-buffer-input"
                  @change="applyBuffer"
                />
              </label>
              <button
                type="submit"
                class="press min-h-10 rounded-6 bg-surface-gray-7 px-3.5 py-1.5 text-sm font-medium text-ink-base hover:bg-surface-gray-8"
                data-testid="flujo-buffer-apply"
              >
                Aplicar
              </button>
            </form>
          </section>

          <!-- Alert strip when any week goes negative or falls below buffer -->
          <div
            v-if="alertCount > 0"
            role="status"
            class="flex flex-wrap items-center justify-between gap-2 rounded-7 px-4 py-3 text-sm"
            :class="
              negativeCount > 0
                ? 'bg-surface-red-1 text-ink-red-8'
                : 'bg-surface-amber-1 text-ink-amber-8'
            "
            data-testid="flujo-alert-banner"
          >
            <span class="font-medium">
              <template v-if="negativeCount > 0">
                {{ negativeCount }}
                {{ negativeCount === 1 ? 'semana' : 'semanas' }} con saldo
                negativo y {{ alertCount }} bajo el colchón de
                {{ money(effectiveBuffer) }}.
              </template>
              <template v-else>
                {{ alertCount }}
                {{ alertCount === 1 ? 'semana' : 'semanas' }} por debajo del
                colchón de {{ money(effectiveBuffer) }}.
              </template>
            </span>
            <span class="tabular-nums font-semibold">
              Punto más bajo: Sem {{ data.semana_minima }} ({{
                money(data.saldo_minimo)
              }})
            </span>
          </div>

          <!-- Visual 13-week closing balance CSS bar chart -->
          <section
            class="rounded-7 border border-outline-gray-2 bg-surface-base p-4"
            aria-label="Gráfica de saldo semanal proyectado"
            data-testid="flujo-chart"
          >
            <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 class="text-base font-semibold text-ink-gray-9">
                  Saldo de cierre por semana
                </h2>
                <p class="text-sm text-ink-gray-7">
                  {{ formatDateShort(data.start_date) }} –
                  {{ formatDateShort(data.end_date) }} · Saldo final proyectado:
                  <strong class="font-semibold tabular-nums text-ink-gray-9">
                    {{ money(data.saldo_final_13s) }}
                  </strong>
                </p>
              </div>
              <div
                class="flex flex-wrap items-center gap-3 text-xs text-ink-gray-7"
              >
                <span class="inline-flex items-center gap-1.5">
                  <span
                    class="inline-block size-2.5 rounded-full bg-surface-green-5"
                    aria-hidden="true"
                  />
                  Sobre colchón
                </span>
                <span class="inline-flex items-center gap-1.5">
                  <span
                    class="inline-block size-2.5 rounded-full bg-surface-amber-5"
                    aria-hidden="true"
                  />
                  Bajo colchón
                </span>
                <span class="inline-flex items-center gap-1.5">
                  <span
                    class="inline-block size-2.5 rounded-full bg-surface-red-5"
                    aria-hidden="true"
                  />
                  Negativo
                </span>
              </div>
            </div>

            <div class="overflow-x-auto pb-1">
              <div class="relative min-w-[520px] pt-4">
                <div
                  v-if="effectiveBuffer > 0 && bufferLineBottomPct !== null"
                  class="pointer-events-none absolute inset-x-0 z-10 border-t border-dashed border-outline-amber-5"
                  :style="{ bottom: `${bufferLineBottomPct}%` }"
                  data-testid="flujo-buffer-line"
                />
                <div
                  class="grid h-44 items-end gap-1.5 border-b border-outline-gray-2 pb-1"
                  :style="{
                    gridTemplateColumns: `repeat(${displayedWeeks.length}, minmax(0, 1fr))`,
                  }"
                >
                  <div
                    v-for="week in displayedWeeks"
                    :key="week.week_index"
                    class="flex h-full flex-col items-center justify-end gap-1"
                    data-testid="flujo-bar"
                    :data-week="week.week_index"
                    :data-status="weekStatus(week)"
                    :title="`${week.week_label}: ${money(week.closing_balance)}`"
                  >
                    <span
                      class="truncate text-[11px] font-medium tabular-nums"
                      :class="balanceTextClass(week)"
                    >
                      {{ compactMoney(week.closing_balance) }}
                    </span>
                    <div
                      class="flex w-full flex-1 items-end justify-center px-0.5"
                    >
                      <div
                        class="w-full max-w-8 rounded-t-3 transition-all duration-200"
                        :class="barFillClass(week)"
                        :style="{ height: `${barHeightPct(week)}%` }"
                        :aria-label="`${week.week_label}: saldo cierre ${money(week.closing_balance)}`"
                      />
                    </div>
                  </div>
                </div>
                <div
                  class="mt-1.5 grid gap-1.5 text-center text-xs font-medium text-ink-gray-7"
                  :style="{
                    gridTemplateColumns: `repeat(${displayedWeeks.length}, minmax(0, 1fr))`,
                  }"
                >
                  <span v-for="week in displayedWeeks" :key="week.week_index">
                    S{{ week.week_index }}
                  </span>
                </div>
              </div>
            </div>
          </section>

          <!-- 13-week breakdown table -->
          <section
            class="overflow-hidden rounded-7 border border-outline-gray-2 bg-surface-base"
            aria-label="Desglose semanal de flujo de efectivo"
            data-testid="flujo-table"
          >
            <div
              class="flex flex-wrap items-center justify-between gap-2 border-b border-outline-gray-2 px-4 py-3"
            >
              <h2 class="text-base font-semibold text-ink-gray-9">
                Desglose por semana
              </h2>
              <span
                v-if="data.vencido_cobrar > 0 || data.vencido_pagar > 0"
                class="text-xs font-medium text-ink-gray-7"
                data-testid="flujo-overdue-note"
              >
                Vencido agrupado en Sem 1
              </span>
            </div>

            <!-- Desktop table header -->
            <div
              class="hidden grid-cols-12 gap-2 border-b border-outline-gray-2 bg-surface-gray-1 px-4 py-2.5 text-xs font-semibold text-ink-gray-7 md:grid"
            >
              <span class="col-span-3">Semana</span>
              <span class="col-span-2 text-right">Saldo inicial</span>
              <span class="col-span-2 text-right">Entradas</span>
              <span class="col-span-2 text-right">Salidas</span>
              <span class="col-span-1 text-right">Neto</span>
              <span class="col-span-2 text-right">Saldo final</span>
            </div>

            <ul class="divide-y divide-outline-gray-1">
              <li
                v-for="week in displayedWeeks"
                :key="week.week_index"
                class="px-4 py-3 transition-colors"
                :class="rowSurfaceClass(week)"
                data-testid="flujo-row"
                :data-week="week.week_index"
                :data-status="weekStatus(week)"
              >
                <!-- Mobile stacked row -->
                <div class="space-y-2 md:hidden">
                  <div class="flex items-start justify-between gap-2">
                    <div>
                      <span class="text-sm font-semibold text-ink-gray-9">
                        {{ week.week_label }}
                      </span>
                      <span class="ml-1.5 text-xs text-ink-gray-7">
                        {{ formatDateShort(week.week_start) }} –
                        {{ formatDateShort(week.week_end) }}
                      </span>
                    </div>
                    <span
                      class="text-sm font-semibold tabular-nums"
                      :class="balanceTextClass(week)"
                    >
                      {{ money(week.closing_balance) }}
                    </span>
                  </div>
                  <div
                    class="grid grid-cols-3 gap-2 text-xs tabular-nums text-ink-gray-7"
                  >
                    <div>
                      <span class="block">Inicio</span>
                      <strong class="font-medium text-ink-gray-9">
                        {{ money(week.opening_balance) }}
                      </strong>
                    </div>
                    <div>
                      <span class="block">Entradas</span>
                      <strong class="font-medium text-ink-green-7">
                        +{{ money(week.inflows_total) }}
                      </strong>
                    </div>
                    <div>
                      <span class="block">Salidas</span>
                      <strong class="font-medium text-ink-gray-9">
                        −{{ money(week.outflows_total) }}
                      </strong>
                    </div>
                  </div>
                  <div
                    v-if="week.vencido_cobrar > 0 || week.vencido_pagar > 0"
                    class="flex flex-wrap gap-2 text-xs"
                  >
                    <span
                      v-if="week.vencido_cobrar > 0"
                      class="rounded-4 bg-surface-amber-1 px-2 py-0.5 font-medium text-ink-amber-8"
                    >
                      Vencido por cobrar: {{ money(week.vencido_cobrar) }}
                    </span>
                    <span
                      v-if="week.vencido_pagar > 0"
                      class="rounded-4 bg-surface-red-1 px-2 py-0.5 font-medium text-ink-red-8"
                    >
                      Vencido por pagar: {{ money(week.vencido_pagar) }}
                    </span>
                  </div>
                </div>

                <!-- Desktop row -->
                <div
                  class="hidden grid-cols-12 items-center gap-2 text-sm md:grid"
                >
                  <div class="col-span-3 min-w-0">
                    <div class="flex items-center gap-2">
                      <span class="font-semibold text-ink-gray-9">
                        {{ week.week_label }}
                      </span>
                      <span class="text-xs text-ink-gray-7">
                        {{ formatDateShort(week.week_start) }} –
                        {{ formatDateShort(week.week_end) }}
                      </span>
                    </div>
                    <div
                      v-if="week.vencido_cobrar > 0 || week.vencido_pagar > 0"
                      class="mt-1 flex flex-wrap gap-1.5 text-xs"
                    >
                      <span
                        v-if="week.vencido_cobrar > 0"
                        class="rounded-4 bg-surface-amber-1 px-1.5 py-0.5 font-medium text-ink-amber-8"
                        data-testid="flujo-vencido-cobrar"
                      >
                        Vencido cobrar: {{ money(week.vencido_cobrar) }}
                      </span>
                      <span
                        v-if="week.vencido_pagar > 0"
                        class="rounded-4 bg-surface-red-1 px-1.5 py-0.5 font-medium text-ink-red-8"
                        data-testid="flujo-vencido-pagar"
                      >
                        Vencido pagar: {{ money(week.vencido_pagar) }}
                      </span>
                    </div>
                  </div>
                  <span
                    class="col-span-2 text-right tabular-nums text-ink-gray-7"
                  >
                    {{ money(week.opening_balance) }}
                  </span>
                  <span
                    class="col-span-2 text-right tabular-nums"
                    :class="
                      week.inflows_total > 0
                        ? 'font-medium text-ink-green-7'
                        : 'text-ink-gray-7'
                    "
                  >
                    {{ money(week.inflows_total) }}
                  </span>
                  <span
                    class="col-span-2 text-right tabular-nums text-ink-gray-9"
                  >
                    {{ money(week.outflows_total) }}
                  </span>
                  <span
                    class="col-span-1 text-right text-xs font-semibold tabular-nums"
                    :class="netFlowClass(week.net_flow)"
                  >
                    {{ signedMoney(week.net_flow) }}
                  </span>
                  <div class="col-span-2 text-right">
                    <span
                      class="font-semibold tabular-nums"
                      :class="balanceTextClass(week)"
                    >
                      {{ money(week.closing_balance) }}
                    </span>
                    <span
                      v-if="week.negative"
                      class="ml-1.5 inline-block rounded-4 bg-surface-red-1 px-1.5 py-0.5 text-[11px] font-medium text-ink-red-8"
                    >
                      Déficit
                    </span>
                    <span
                      v-else-if="week.below_buffer"
                      class="ml-1.5 inline-block rounded-4 bg-surface-amber-1 px-1.5 py-0.5 text-[11px] font-medium text-ink-amber-8"
                    >
                      Alerta
                    </span>
                  </div>
                </div>
              </li>
            </ul>
          </section>
        </template>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { call } from 'frappe-ui'
import { AppBar, EmptyState, KpiGrid, KpiTile } from '@/components/ui'
import {
  formatCurrency,
  formatCurrencyCompact,
  formatLocaleDate,
  tenantCurrency,
} from '@/utils/tenantFormat'
import { errorText } from '@/utils/errorText'

const ENDPOINT = 'doco.workspaces.flujo_13_semanas.obtener_flujo_13_semanas'
const FALLBACK_ERROR = 'No pudimos cargar el pronóstico de flujo a 13 semanas.'

const route = useRoute()
const router = useRouter()

const data = ref(null)
const loading = ref(false)
const error = ref('')
const bufferInput = ref('0')

const activeCompany = computed(() =>
  String(route.query.empresa || data.value?.company || ''),
)
const currency = computed(() => data.value?.currency || tenantCurrency())

const companyScopes = computed(() => {
  const list = data.value?.companies || []
  return list.length > 1 ? list.map((c) => ({ value: c, label: c })) : []
})

const backTo = computed(() => ({
  name: 'Bancos',
  query: route.query.empresa ? { empresa: route.query.empresa } : {},
}))

const effectiveBuffer = computed(() => {
  const parsed = Number(bufferInput.value)
  if (!Number.isFinite(parsed) || parsed < 0) return 0
  return Math.round(parsed * 100) / 100
})

const displayedWeeks = computed(() => {
  const rows = data.value?.semanas || []
  const buf = effectiveBuffer.value
  return rows.map((row) => {
    const closing = Number(row.closing_balance) || 0
    const inflowsTotal =
      row.inflows_total !== undefined
        ? Number(row.inflows_total)
        : (Number(row.inflows_ar) || 0) + (Number(row.inflows_recurring) || 0)
    const outflowsTotal =
      row.outflows_total !== undefined
        ? Number(row.outflows_total)
        : (Number(row.outflows_ap) || 0) + (Number(row.outflows_recurring) || 0)
    return {
      ...row,
      inflows_total: inflowsTotal,
      outflows_total: outflowsTotal,
      below_buffer: closing < buf,
      negative: closing < 0,
    }
  })
})

const alertCount = computed(
  () => displayedWeeks.value.filter((w) => w.below_buffer || w.negative).length,
)

const negativeCount = computed(
  () => displayedWeeks.value.filter((w) => w.negative).length,
)

const cashAccountsHint = computed(() => {
  const count = data.value?.cuentas_efectivo?.length || 0
  if (!count) return 'Caja y bancos'
  return count === 1 ? '1 cuenta activa' : `${count} cuentas activas`
})

const inflowsHint = computed(() => {
  const overdue = Number(data.value?.vencido_cobrar || 0)
  return overdue > 0
    ? `Incluye ${money(overdue)} vencido`
    : 'Cuentas por cobrar'
})

const outflowsHint = computed(() => {
  const overdue = Number(data.value?.vencido_pagar || 0)
  return overdue > 0 ? `Incluye ${money(overdue)} vencido` : 'Cuentas por pagar'
})

const runwaySummary = computed(() => {
  const rw = data.value?.runway_semanas
  if (rw === null || rw === undefined) {
    return 'Runway: sin agotamiento en el horizonte.'
  }
  return `Runway estimado: ${rw} ${rw === 1 ? 'semana' : 'semanas'}.`
})

const minimumHint = computed(() => {
  const sem = data.value?.semana_minima || 1
  const rw = data.value?.runway_semanas
  const runwayPart =
    rw === null || rw === undefined ? 'Sin agotamiento' : `Runway ${rw} sem`
  return `Sem ${sem} · ${runwayPart}`
})

const minimumTone = computed(() => {
  const minVal = Number(data.value?.saldo_minimo ?? 0)
  if (minVal < 0) return 'danger'
  if (minVal < effectiveBuffer.value) return 'warning'
  return 'success'
})

const chartScaleMax = computed(() => {
  const balances = displayedWeeks.value.map((w) =>
    Math.abs(Number(w.closing_balance) || 0),
  )
  return Math.max(1, effectiveBuffer.value, ...balances)
})

const bufferLineBottomPct = computed(() => {
  if (effectiveBuffer.value <= 0) return null
  const pct = (effectiveBuffer.value / chartScaleMax.value) * 78
  return Math.max(12, Math.min(88, Math.round(pct)))
})

function money(value) {
  return formatCurrency(value, currency.value)
}

function compactMoney(value) {
  return formatCurrencyCompact(value, currency.value)
}

function signedMoney(value) {
  const n = Number(value) || 0
  if (n > 0) return `+${formatCurrency(n, currency.value)}`
  return formatCurrency(n, currency.value)
}

function formatDateShort(iso) {
  if (!iso) return ''
  return formatLocaleDate(`${String(iso).slice(0, 10)}T12:00:00`, {
    day: 'numeric',
    month: 'short',
  })
}

function weekStatus(week) {
  if (week.negative) return 'negative'
  if (week.below_buffer) return 'below-buffer'
  return 'ok'
}

function barHeightPct(week) {
  const abs = Math.abs(Number(week.closing_balance) || 0)
  if (abs === 0) return 6
  return Math.max(
    10,
    Math.min(100, Math.round((abs / chartScaleMax.value) * 100)),
  )
}

function barFillClass(week) {
  if (week.negative) return 'bg-surface-red-5'
  if (week.below_buffer) return 'bg-surface-amber-5'
  return 'bg-surface-green-5'
}

function balanceTextClass(week) {
  if (week.negative) return 'text-ink-red-7'
  if (week.below_buffer) return 'text-ink-amber-8'
  return 'text-ink-gray-9'
}

function netFlowClass(value) {
  const n = Number(value) || 0
  if (n > 0) return 'text-ink-green-7'
  if (n < 0) return 'text-ink-red-7'
  return 'text-ink-gray-7'
}

function rowSurfaceClass(week) {
  if (week.negative) return 'bg-surface-red-1/40 hover:bg-surface-red-1/60'
  if (week.below_buffer)
    return 'bg-surface-amber-1/40 hover:bg-surface-amber-1/60'
  return 'hover:bg-surface-gray-1'
}

function setCompany(next) {
  const query = { ...route.query }
  if (next) query.empresa = next
  else delete query.empresa
  router.replace({ query })
}

function applyBuffer() {
  load(effectiveBuffer.value)
}

let sequence = 0
async function load(bufferOverride = null) {
  const mine = ++sequence
  loading.value = true
  error.value = ''
  try {
    const params = {
      weeks: 13,
      min_cash_buffer:
        bufferOverride !== null ? bufferOverride : effectiveBuffer.value,
    }
    if (route.query.empresa) params.company = String(route.query.empresa)
    const result = await call(ENDPOINT, params)
    if (mine === sequence) {
      data.value = result
      if (
        bufferOverride === null &&
        result?.min_cash_buffer !== undefined &&
        bufferInput.value === '0' &&
        Number(result.min_cash_buffer) > 0
      ) {
        bufferInput.value = String(result.min_cash_buffer)
      }
    }
  } catch (err) {
    if (mine === sequence) error.value = errorText(err, FALLBACK_ERROR)
  } finally {
    if (mine === sequence) loading.value = false
  }
}

watch(
  () => String(route.query.empresa || ''),
  () => {
    load()
  },
  { immediate: true },
)
</script>
