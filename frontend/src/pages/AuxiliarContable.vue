<template>
  <!-- Bancos > Auxiliar contable (/crm/bancos/auxiliar): Libro mayor interactivo
       con saldo inicial, saldo acumulado, comparativo multi-periodo y presupuesto. -->
  <div
    class="relative flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-surface-base"
    data-testid="auxiliar-contable"
  >
    <AppBar
      title="Auxiliar contable"
      :context="barContext"
      :back="backTo"
      back-label="Volver a Estados"
      :scopes="companyScopes"
      :scope="activeCompany"
      scope-title="Empresa"
      :loading="loading && !!data"
      @update:scope="setCompany"
    >
      <template #actions>
        <button
          type="button"
          class="press flex size-11 flex-none items-center justify-center rounded-full text-ink-gray-7 active:bg-surface-gray-2 [@media(hover:hover)]:hover:bg-surface-gray-2 disabled:opacity-40"
          aria-label="Exportar CSV"
          title="Exportar CSV"
          :disabled="!canExport"
          data-testid="auxiliar-export-csv"
          @click="downloadCsv"
        >
          <span class="lucide-download size-5" aria-hidden="true" />
        </button>
        <button
          type="button"
          class="press flex size-11 flex-none items-center justify-center rounded-full text-ink-gray-7 active:bg-surface-gray-2 [@media(hover:hover)]:hover:bg-surface-gray-2 print:hidden"
          aria-label="Imprimir auxiliar"
          title="Imprimir"
          data-testid="auxiliar-print"
          @click="printLedger"
        >
          <span class="lucide-printer size-5" aria-hidden="true" />
        </button>
        <button
          type="button"
          class="press flex size-11 flex-none items-center justify-center rounded-full text-ink-gray-7 active:bg-surface-gray-2 [@media(hover:hover)]:hover:bg-surface-gray-2 print:hidden"
          aria-label="Actualizar"
          title="Actualizar"
          data-testid="auxiliar-refresh"
          @click="load"
        >
          <span class="lucide-refresh-cw size-5" aria-hidden="true" />
        </button>
      </template>
    </AppBar>

    <div class="min-h-0 flex-1 overflow-y-auto pb-24 lg:pb-12">
      <div class="mx-auto w-full max-w-6xl space-y-4 px-4 pt-3 sm:px-6">
        <!-- Filters panel -->
        <section
          aria-label="Filtros del auxiliar contable"
          class="space-y-3 rounded-7 border border-outline-gray-2 bg-surface-gray-1 p-3.5 print:hidden"
          data-testid="auxiliar-filters"
        >
          <div class="grid grid-cols-1 gap-2.5 md:grid-cols-12">
            <label class="flex flex-col gap-1 md:col-span-5">
              <span class="text-xs font-medium text-ink-gray-7">Cuenta</span>
              <select
                class="min-h-10 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-3 py-1.5 text-sm text-ink-gray-9"
                :value="selectedAccount"
                aria-label="Cuenta contable"
                data-testid="auxiliar-account"
                @change="setFilter({ account: $event.target.value })"
              >
                <option value="">Cuenta con actividad reciente</option>
                <option
                  v-for="acc in accountOptions"
                  :key="acc.value"
                  :value="acc.value"
                >
                  {{ acc.is_group ? `▸ ${acc.display}` : acc.display }}
                </option>
              </select>
            </label>

            <label class="flex flex-col gap-1 md:col-span-2">
              <span class="text-xs font-medium text-ink-gray-7">Desde</span>
              <input
                type="date"
                class="min-h-10 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-3 py-1.5 text-sm tabular-nums text-ink-gray-9"
                :value="fromDate"
                aria-label="Fecha inicial"
                data-testid="auxiliar-from-date"
                @change="
                  setFilter({ from_date: $event.target.value, to_period: '' })
                "
              />
            </label>

            <label class="flex flex-col gap-1 md:col-span-2">
              <span class="text-xs font-medium text-ink-gray-7">Hasta</span>
              <input
                type="date"
                class="min-h-10 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-3 py-1.5 text-sm tabular-nums text-ink-gray-9"
                :value="toDate"
                aria-label="Fecha final"
                data-testid="auxiliar-to-date"
                @change="
                  setFilter({ to_date: $event.target.value, to_period: '' })
                "
              />
            </label>

            <label class="flex flex-col gap-1 md:col-span-3">
              <span class="text-xs font-medium text-ink-gray-7"
                >Centro de costo</span
              >
              <select
                class="min-h-10 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-3 py-1.5 text-sm text-ink-gray-9"
                :value="selectedCostCenter"
                aria-label="Centro de costo"
                data-testid="auxiliar-cost-center"
                @change="setFilter({ cost_center: $event.target.value })"
              >
                <option value="">Todos los centros</option>
                <option
                  v-for="cc in costCenters"
                  :key="cc.value"
                  :value="cc.value"
                >
                  {{ cc.label }}
                </option>
              </select>
            </label>
          </div>

          <div
            class="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-end"
          >
            <label
              v-if="partyTypes.length || selectedPartyType"
              class="flex flex-col gap-1 sm:w-44"
            >
              <span class="text-xs font-medium text-ink-gray-7"
                >Tipo de tercero</span
              >
              <select
                class="min-h-10 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-3 py-1.5 text-sm text-ink-gray-9"
                :value="selectedPartyType"
                aria-label="Tipo de tercero"
                data-testid="auxiliar-party-type"
                @change="
                  setFilter({ party_type: $event.target.value, party: '' })
                "
              >
                <option value="">Todos los terceros</option>
                <option v-for="pt in partyTypes" :key="pt" :value="pt">
                  {{ partyTypeLabel(pt) }}
                </option>
              </select>
            </label>

            <label
              v-if="filteredParties.length || selectedParty"
              class="flex flex-col gap-1 sm:w-60"
            >
              <span class="text-xs font-medium text-ink-gray-7">Tercero</span>
              <select
                class="min-h-10 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-3 py-1.5 text-sm text-ink-gray-9"
                :value="selectedParty"
                aria-label="Tercero"
                data-testid="auxiliar-party"
                @change="setFilter({ party: $event.target.value })"
              >
                <option value="">Todos</option>
                <option
                  v-for="item in filteredParties"
                  :key="`${item.party_type}:${item.party}`"
                  :value="item.party"
                >
                  {{ item.party }}
                </option>
              </select>
            </label>

            <div class="flex flex-wrap items-center gap-2 sm:ml-auto">
              <button
                type="button"
                class="press inline-flex min-h-9 items-center gap-1.5 rounded-6 border border-outline-gray-2 bg-surface-base px-3 py-1.5 text-xs font-medium text-ink-gray-8 hover:bg-surface-gray-2"
                data-testid="auxiliar-preset-mes"
                @click="applyPeriodPreset('mes')"
              >
                Este mes
              </button>
              <button
                type="button"
                class="press inline-flex min-h-9 items-center gap-1.5 rounded-6 border border-outline-gray-2 bg-surface-base px-3 py-1.5 text-xs font-medium text-ink-gray-8 hover:bg-surface-gray-2"
                data-testid="auxiliar-preset-trimestre"
                @click="applyPeriodPreset('trimestre')"
              >
                Trimestre
              </button>
              <button
                type="button"
                class="press inline-flex min-h-9 items-center gap-1.5 rounded-6 border border-outline-gray-2 bg-surface-base px-3 py-1.5 text-xs font-medium text-ink-gray-8 hover:bg-surface-gray-2"
                data-testid="auxiliar-preset-anio"
                @click="applyPeriodPreset('anio')"
              >
                Año
              </button>
              <button
                v-if="hasExtraFilters"
                type="button"
                class="press inline-flex min-h-9 items-center gap-1 rounded-6 px-2.5 py-1.5 text-xs font-medium text-ink-gray-7 hover:bg-surface-gray-2"
                data-testid="auxiliar-clear-filters"
                @click="clearExtraFilters"
              >
                Limpiar filtros
              </button>
            </div>
          </div>
        </section>

        <!-- Error state -->
        <EmptyState
          v-if="error"
          role="alert"
          state="error"
          title="No pudimos cargar el auxiliar contable"
          :message="error"
          action="Reintentar"
          @action="load"
        />

        <!-- Initial loading skeleton -->
        <div
          v-else-if="loading && !data"
          role="status"
          aria-label="Cargando auxiliar contable…"
          class="space-y-3"
          data-testid="auxiliar-loading"
        >
          <div class="grid grid-cols-2 gap-2 md:grid-cols-4">
            <div
              v-for="n in 4"
              :key="n"
              class="h-24 animate-pulse rounded-7 bg-surface-gray-2"
            />
          </div>
          <div
            v-for="n in 5"
            :key="n"
            class="h-14 animate-pulse rounded-6 bg-surface-gray-2"
          />
        </div>

        <template v-else-if="data">
          <!-- Selected account summary strip -->
          <div
            class="flex flex-wrap items-center justify-between gap-2 text-sm text-ink-gray-7"
            data-testid="auxiliar-header-meta"
          >
            <div class="flex flex-wrap items-center gap-2">
              <strong class="font-semibold text-ink-gray-9">
                {{ accountHeading }}
              </strong>
              <span
                v-if="data.is_group"
                class="rounded-full bg-surface-gray-2 px-2 py-0.5 text-xs font-medium text-ink-gray-8"
              >
                Cuenta agrupadora
              </span>
              <span class="tabular-nums">
                {{ formatWindowDate(data.from_date) }} a
                {{ formatWindowDate(data.to_date) }}
              </span>
            </div>
            <div class="hidden items-center gap-2 md:flex print:hidden">
              <button
                v-if="canExport"
                type="button"
                class="press inline-flex items-center gap-1.5 rounded-full bg-surface-gray-1 px-3 py-1 text-xs font-medium text-ink-gray-8 hover:bg-surface-gray-2"
                @click="downloadCsv"
              >
                <span class="lucide-download size-3.5" aria-hidden="true" />
                Exportar CSV
              </button>
              <button
                type="button"
                class="press inline-flex items-center gap-1.5 rounded-full bg-surface-gray-1 px-3 py-1 text-xs font-medium text-ink-gray-8 hover:bg-surface-gray-2"
                @click="printLedger"
              >
                <span class="lucide-printer size-3.5" aria-hidden="true" />
                Imprimir
              </button>
            </div>
          </div>

          <!-- KPI Summary Strip -->
          <KpiGrid data-testid="auxiliar-kpis">
            <KpiTile
              label="Saldo inicial"
              :value="money(data.opening_balance)"
              :hint="`Al ${formatWindowDate(data.from_date)}`"
              data-testid="kpi-saldo-inicial"
            />
            <KpiTile
              label="Total cargos"
              :value="money(data.total_debit)"
              :hint="`${data.total_entries} ${data.total_entries === 1 ? 'movimiento' : 'movimientos'}`"
              data-testid="kpi-cargos"
            />
            <KpiTile
              label="Total abonos"
              :value="money(data.total_credit)"
              :hint="`Neto ${money(data.period_net)}`"
              data-testid="kpi-abonos"
            />
            <KpiTile
              label="Saldo final"
              :value="money(data.closing_balance)"
              :hint="`Al ${formatWindowDate(data.to_date)}`"
              :tone="
                data.closing_balance > 0
                  ? 'success'
                  : data.closing_balance < 0
                    ? 'danger'
                    : 'neutral'
              "
              data-testid="kpi-saldo-final"
            />
          </KpiGrid>

          <!-- Budget vs Actual Summary Bar -->
          <section
            v-if="data.budget?.available"
            aria-labelledby="auxiliar-presupuesto-titulo"
            class="space-y-2.5 rounded-7 border border-outline-gray-2 bg-surface-gray-1 p-4"
            data-testid="auxiliar-budget-bar"
          >
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex items-center gap-2">
                <span
                  class="lucide-target size-4 flex-none text-ink-gray-7"
                  aria-hidden="true"
                />
                <h2
                  id="auxiliar-presupuesto-titulo"
                  class="text-base font-semibold text-ink-gray-9"
                >
                  Presupuesto vs real ({{ data.budget.fiscal_year }})
                </h2>
              </div>
              <span
                class="rounded-full px-2.5 py-0.5 text-xs font-semibold tabular-nums"
                :class="budgetBadgeClass"
                data-testid="auxiliar-budget-pct"
              >
                {{
                  data.budget.execution_pct !== null
                    ? `${data.budget.execution_pct.toFixed(1)}% ejercido`
                    : 'Sin referencia'
                }}
              </span>
            </div>

            <div
              class="h-2.5 w-full overflow-hidden rounded-full bg-surface-gray-2"
              role="progressbar"
              :aria-valuenow="Math.min(100, Math.max(0, budgetProgress))"
              aria-valuemin="0"
              aria-valuemax="100"
            >
              <div
                class="h-full rounded-full transition-all"
                :class="budgetBarClass"
                :style="{
                  width: `${Math.min(100, Math.max(0, budgetProgress))}%`,
                }"
              />
            </div>

            <div class="grid grid-cols-1 gap-2 text-sm sm:grid-cols-3">
              <div>
                <p class="text-xs text-ink-gray-7">Presupuesto del periodo</p>
                <p class="font-semibold tabular-nums text-ink-gray-9">
                  {{ money(data.budget.budget_period) }}
                </p>
              </div>
              <div>
                <p class="text-xs text-ink-gray-7">Real del periodo</p>
                <p class="font-semibold tabular-nums text-ink-gray-9">
                  {{ money(data.budget.actual_period) }}
                </p>
              </div>
              <div>
                <p class="text-xs text-ink-gray-7">Variación disponible</p>
                <p
                  class="font-semibold tabular-nums"
                  :class="
                    data.budget.variance >= 0
                      ? 'text-ink-green-7'
                      : 'text-ink-red-7'
                  "
                >
                  {{ money(data.budget.variance) }}
                </p>
              </div>
            </div>
          </section>

          <!-- Multi-period Comparison (Monthly / Quarterly) -->
          <section
            v-if="data.comparison?.length"
            aria-labelledby="auxiliar-comparativo-titulo"
            class="overflow-hidden rounded-7 border border-outline-gray-2 bg-surface-base"
            data-testid="auxiliar-comparison"
          >
            <header
              class="flex flex-wrap items-center justify-between gap-2 border-b border-outline-gray-2 bg-surface-gray-1 px-4 py-2.5"
            >
              <h2
                id="auxiliar-comparativo-titulo"
                class="text-base font-semibold text-ink-gray-9"
              >
                Comparativo por periodo
              </h2>
              <Segmented
                :model-value="compareMode"
                :options="COMPARE_OPTIONS"
                label="Frecuencia de comparación"
                fit="content"
                data-testid="auxiliar-compare-mode"
                @update:model-value="setCompareMode"
              />
            </header>

            <div
              class="hidden grid-cols-12 gap-2 border-b border-outline-gray-1 px-4 py-2 text-xs font-medium text-ink-gray-7 md:grid"
            >
              <span class="col-span-3">Periodo</span>
              <span class="col-span-2 text-right">Cargos</span>
              <span class="col-span-2 text-right">Abonos</span>
              <span class="col-span-3 text-right">Movimiento neto</span>
              <span class="col-span-2 text-right">Var. %</span>
            </div>

            <ul class="divide-y divide-outline-gray-1">
              <li
                v-for="bucket in data.comparison"
                :key="bucket.key"
                class="transition-colors hover:bg-surface-gray-1"
                data-testid="auxiliar-comparison-row"
              >
                <button
                  type="button"
                  class="grid w-full grid-cols-12 items-center gap-2 px-4 py-2.5 text-left text-sm"
                  :class="
                    isActiveBucket(bucket)
                      ? 'bg-surface-gray-1 font-semibold'
                      : ''
                  "
                  @click="jumpToBucket(bucket)"
                >
                  <span
                    class="col-span-6 capitalize text-ink-gray-9 md:col-span-3"
                  >
                    {{ bucket.label }}
                  </span>
                  <span
                    class="hidden text-right tabular-nums text-ink-gray-7 md:col-span-2 md:block"
                  >
                    {{ money(bucket.debit) }}
                  </span>
                  <span
                    class="hidden text-right tabular-nums text-ink-gray-7 md:col-span-2 md:block"
                  >
                    {{ money(bucket.credit) }}
                  </span>
                  <span
                    class="col-span-4 text-right font-medium tabular-nums text-ink-gray-9 md:col-span-3"
                  >
                    {{ money(bucket.net) }}
                  </span>
                  <span
                    class="col-span-2 text-right text-xs font-medium tabular-nums"
                    :class="deltaClass(bucket.delta_pct)"
                  >
                    {{ formatDelta(bucket.delta_pct) }}
                  </span>
                </button>
              </li>
            </ul>
          </section>

          <!-- Running Balance General Ledger Table -->
          <section
            aria-labelledby="auxiliar-movimientos-titulo"
            class="overflow-hidden rounded-7 border border-outline-gray-2 bg-surface-base"
            data-testid="auxiliar-ledger-table"
          >
            <header
              class="flex flex-wrap items-center justify-between gap-2 border-b border-outline-gray-2 bg-surface-gray-1 px-4 py-2.5"
            >
              <h2
                id="auxiliar-movimientos-titulo"
                class="text-base font-semibold text-ink-gray-9"
              >
                Movimientos del periodo
              </h2>
              <span class="text-xs font-medium tabular-nums text-ink-gray-7">
                {{ data.rows.length }} de {{ data.total_entries }}
                {{ data.total_entries === 1 ? 'asiento' : 'asientos' }}
              </span>
            </header>

            <!-- Opening balance row -->
            <div
              class="flex items-center justify-between border-b border-outline-gray-1 bg-surface-gray-1 px-4 py-2.5 text-sm"
              data-testid="auxiliar-opening-row"
            >
              <span class="font-medium text-ink-gray-8">
                Saldo inicial al {{ formatWindowDate(data.from_date) }}
              </span>
              <span class="font-semibold tabular-nums text-ink-gray-9">
                {{ money(data.opening_balance) }}
              </span>
            </div>

            <EmptyState
              v-if="!data.rows.length"
              class="py-10"
              state="empty"
              title="Sin movimientos en este rango"
              message="Prueba ampliar las fechas, seleccionar otra cuenta o limpiar el filtro de centro de costo."
            />

            <template v-else>
              <div
                class="hidden grid-cols-12 gap-2 border-b border-outline-gray-1 px-4 py-2 text-xs font-medium text-ink-gray-7 md:grid"
              >
                <span class="col-span-2">Fecha</span>
                <span class="col-span-3">Comprobante</span>
                <span class="col-span-3">Contra-cuenta / concepto</span>
                <span class="col-span-1 text-right">Cargo</span>
                <span class="col-span-1 text-right">Abono</span>
                <span class="col-span-2 text-right">Saldo</span>
              </div>

              <ul class="divide-y divide-outline-gray-1">
                <li
                  v-for="row in data.rows"
                  :key="
                    row.name ||
                    `${row.posting_date}-${row.voucher_no}-${row.balance}`
                  "
                  class="px-4 py-3 transition-colors hover:bg-surface-gray-1"
                  data-testid="auxiliar-ledger-row"
                >
                  <!-- Mobile stacked row -->
                  <div class="space-y-1.5 md:hidden">
                    <div class="flex items-start justify-between gap-2">
                      <div class="min-w-0 flex-1">
                        <p class="text-xs tabular-nums text-ink-gray-7">
                          {{ formatWindowDate(row.posting_date) }} ·
                          {{ row.voucher_type_label }}
                        </p>
                        <RouterLink
                          v-if="row.voucher_route"
                          :to="row.voucher_route"
                          class="block truncate text-sm font-medium text-ink-blue-7 hover:underline"
                          data-testid="auxiliar-voucher-link-mobile"
                        >
                          {{ row.voucher_no }}
                        </RouterLink>
                        <p
                          v-else
                          class="truncate text-sm font-medium text-ink-gray-9"
                        >
                          {{ row.voucher_no || 'Asiento' }}
                        </p>
                      </div>
                      <div class="flex flex-none flex-col items-end">
                        <span
                          class="text-sm font-semibold tabular-nums text-ink-gray-9"
                        >
                          {{ money(row.balance) }}
                        </span>
                        <span
                          class="text-xs tabular-nums"
                          :class="
                            row.debit > 0
                              ? 'text-ink-gray-8'
                              : 'text-ink-green-7'
                          "
                        >
                          {{
                            row.debit > 0
                              ? `Cargo ${money(row.debit)}`
                              : `Abono ${money(row.credit)}`
                          }}
                        </span>
                      </div>
                    </div>
                    <p
                      v-if="row.against || row.remarks"
                      class="truncate text-xs text-ink-gray-7"
                    >
                      {{ row.against || row.remarks }}
                    </p>
                  </div>

                  <!-- Desktop table row -->
                  <div
                    class="hidden grid-cols-12 items-start gap-2 text-sm md:grid"
                  >
                    <span class="col-span-2 tabular-nums text-ink-gray-8">
                      {{ formatWindowDate(row.posting_date) }}
                    </span>
                    <div class="col-span-3 min-w-0">
                      <div class="flex items-center gap-1.5">
                        <RouterLink
                          v-if="row.voucher_route"
                          :to="row.voucher_route"
                          class="truncate font-medium text-ink-blue-7 hover:underline"
                          data-testid="auxiliar-voucher-link"
                        >
                          {{ row.voucher_no }}
                        </RouterLink>
                        <span
                          v-else
                          class="truncate font-medium text-ink-gray-9"
                        >
                          {{ row.voucher_no || 'Asiento' }}
                        </span>
                        <button
                          type="button"
                          class="press inline-flex size-6 flex-none items-center justify-center rounded-full text-ink-gray-7 hover:bg-surface-gray-2 print:hidden"
                          :aria-expanded="String(expandedRow === row.name)"
                          aria-label="Ver detalle del asiento"
                          data-testid="auxiliar-row-preview"
                          @click="togglePreview(row.name)"
                        >
                          <span
                            :class="
                              expandedRow === row.name
                                ? 'lucide-chevron-up'
                                : 'lucide-chevron-down'
                            "
                            class="size-3.5"
                            aria-hidden="true"
                          />
                        </button>
                      </div>
                      <p class="truncate text-xs text-ink-gray-7">
                        {{ row.voucher_type_label }}
                        <span v-if="row.party"> · {{ row.party }}</span>
                      </p>
                    </div>
                    <div class="col-span-3 min-w-0">
                      <p class="truncate text-ink-gray-9">
                        {{ row.against || '—' }}
                      </p>
                      <p
                        v-if="row.remarks"
                        class="truncate text-xs text-ink-gray-7"
                      >
                        {{ row.remarks }}
                      </p>
                    </div>
                    <span
                      class="col-span-1 text-right tabular-nums text-ink-gray-8"
                    >
                      {{ row.debit > 0 ? money(row.debit) : '—' }}
                    </span>
                    <span
                      class="col-span-1 text-right tabular-nums text-ink-gray-8"
                    >
                      {{ row.credit > 0 ? money(row.credit) : '—' }}
                    </span>
                    <span
                      class="col-span-2 text-right font-semibold tabular-nums text-ink-gray-9"
                    >
                      {{ money(row.balance) }}
                    </span>
                  </div>

                  <!-- Inline voucher preview drawer -->
                  <div
                    v-if="expandedRow === row.name"
                    class="mt-2.5 grid grid-cols-1 gap-2 rounded-6 border border-outline-gray-1 bg-surface-gray-1 p-3 text-xs text-ink-gray-8 sm:grid-cols-3"
                    data-testid="auxiliar-row-detail"
                  >
                    <div>
                      <span class="font-semibold">Cuenta:</span>
                      {{ row.account_label }}
                    </div>
                    <div>
                      <span class="font-semibold">Centro de costo:</span>
                      {{ row.cost_center || 'Sin centro asignado' }}
                    </div>
                    <div>
                      <span class="font-semibold">Tercero:</span>
                      {{ row.party || 'Sin tercero' }}
                    </div>
                    <div v-if="row.remarks" class="sm:col-span-3">
                      <span class="font-semibold">Concepto:</span>
                      {{ row.remarks }}
                    </div>
                  </div>
                </li>
              </ul>
            </template>

            <!-- Closing balance footer -->
            <div
              class="flex flex-wrap items-center justify-between gap-2 border-t border-outline-gray-2 bg-surface-gray-1 px-4 py-3 text-sm"
              data-testid="auxiliar-closing-row"
            >
              <span class="font-semibold text-ink-gray-9">
                Saldo final al {{ formatWindowDate(data.to_date) }}
              </span>
              <div class="flex items-center gap-4 tabular-nums">
                <span class="hidden text-ink-gray-7 sm:inline">
                  Cargos: {{ money(data.total_debit) }}
                </span>
                <span class="hidden text-ink-gray-7 sm:inline">
                  Abonos: {{ money(data.total_credit) }}
                </span>
                <strong class="font-semibold text-ink-gray-9">
                  {{ money(data.closing_balance) }}
                </strong>
              </div>
            </div>

            <p
              v-if="data.truncated"
              role="status"
              class="border-t border-outline-gray-1 px-4 py-2 text-xs text-ink-gray-7"
              data-testid="auxiliar-truncated"
            >
              Se muestran los primeros {{ data.rows.length }} movimientos de
              {{ data.total_entries }}. Ajusta las fechas o exporta CSV para
              revisar el detalle completo.
            </p>
          </section>
        </template>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { call } from 'frappe-ui'
import {
  AppBar,
  EmptyState,
  KpiGrid,
  KpiTile,
  Segmented,
} from '@/components/ui'
import { errorText } from '@/utils/errorText'
import {
  formatCurrency,
  formatLocaleDate,
  tenantCurrency,
} from '@/utils/tenantFormat'

const ENDPOINT = 'doco.workspaces.auxiliar_contable.listar_auxiliar_contable'

const COMPARE_OPTIONS = [
  { value: 'monthly', label: 'Mensual' },
  { value: 'quarterly', label: 'Trimestral' },
]

const PARTY_TYPE_LABELS = {
  Customer: 'Cliente',
  Supplier: 'Proveedor',
  Employee: 'Empleado',
  Shareholder: 'Socio',
}

const route = useRoute()
const router = useRouter()

const data = ref(null)
const loading = ref(false)
const error = ref('')
const expandedRow = ref('')

const selectedAccount = computed(() =>
  String(route.query.account || data.value?.account || ''),
)
const activeCompany = computed(() =>
  String(
    route.query.company || route.query.empresa || data.value?.company || '',
  ),
)
const fromDate = computed(() =>
  String(route.query.from_date || data.value?.from_date || ''),
)
const toDate = computed(() =>
  String(route.query.to_date || data.value?.to_date || ''),
)
const toPeriod = computed(() => String(route.query.to_period || ''))
const selectedCostCenter = computed(() => String(route.query.cost_center || ''))
const selectedPartyType = computed(() => String(route.query.party_type || ''))
const selectedParty = computed(() => String(route.query.party || ''))
const compareMode = computed(() => {
  const raw = String(route.query.compare_mode || 'monthly').toLowerCase()
  return raw === 'quarterly' ? 'quarterly' : 'monthly'
})

const currency = computed(() => data.value?.currency || tenantCurrency())

const companyScopes = computed(() => {
  const list = data.value?.filters?.companies || []
  return list.length > 1 ? list.map((c) => ({ value: c, label: c })) : []
})

const accountOptions = computed(() => data.value?.filters?.accounts || [])
const costCenters = computed(() => data.value?.filters?.cost_centers || [])
const partyTypes = computed(() => data.value?.filters?.party_types || [])
const filteredParties = computed(() => {
  const all = data.value?.filters?.parties || []
  if (!selectedPartyType.value) return all
  return all.filter((item) => item.party_type === selectedPartyType.value)
})

const hasExtraFilters = computed(() =>
  Boolean(
    selectedCostCenter.value || selectedPartyType.value || selectedParty.value,
  ),
)

const accountHeading = computed(() => {
  if (!data.value?.account_label) return 'Cuenta contable'
  return data.value.account_number
    ? `${data.value.account_number} · ${data.value.account_label}`
    : data.value.account_label
})

const barContext = computed(() =>
  data.value?.account_label
    ? `Libro mayor · ${data.value.account_label}`
    : 'Contabilidad · Libro mayor',
)

const backTo = computed(() => ({
  name: 'EstadosFinancieros',
  query: activeCompany.value ? { empresa: activeCompany.value } : {},
}))

const canExport = computed(() => Boolean(data.value?.export?.csv))

const budgetProgress = computed(() => {
  const pct = Number(data.value?.budget?.execution_pct ?? 0)
  return Number.isFinite(pct) ? pct : 0
})

const budgetBadgeClass = computed(() => {
  const status = data.value?.budget?.status
  if (status === 'over') return 'bg-surface-red-1 text-ink-red-7'
  if (status === 'warning') return 'bg-surface-amber-1 text-ink-amber-8'
  return 'bg-surface-green-1 text-ink-green-8'
})

const budgetBarClass = computed(() => {
  const status = data.value?.budget?.status
  if (status === 'over') return 'bg-ink-red-7'
  if (status === 'warning') return 'bg-ink-amber-7'
  return 'bg-ink-green-7'
})

function money(value) {
  return formatCurrency(Number(value || 0), currency.value)
}

function formatWindowDate(iso) {
  if (!iso) return '—'
  const text = String(iso).slice(0, 10)
  return (
    formatLocaleDate(`${text}T12:00:00`, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }) || text
  )
}

function partyTypeLabel(type) {
  return PARTY_TYPE_LABELS[type] || type
}

function formatDelta(pct) {
  if (pct === null || pct === undefined) return '—'
  const n = Number(pct)
  if (!Number.isFinite(n)) return '—'
  return n > 0 ? `+${n.toFixed(1)}%` : `${n.toFixed(1)}%`
}

function deltaClass(pct) {
  if (pct === null || pct === undefined) return 'text-ink-gray-7'
  const n = Number(pct)
  if (n > 0) return 'text-ink-green-7'
  if (n < 0) return 'text-ink-red-7'
  return 'text-ink-gray-7'
}

function updateQuery(patch) {
  const next = { ...route.query, ...patch }
  for (const [k, v] of Object.entries(next)) {
    if (v === '' || v === null || v === undefined) delete next[k]
  }
  router.replace({ query: next })
}

function setFilter(patch) {
  updateQuery(patch)
}

function setCompany(next) {
  updateQuery({
    company: next,
    empresa: '',
    account: '',
    cost_center: '',
    party_type: '',
    party: '',
  })
}

function setCompareMode(next) {
  updateQuery({ compare_mode: next })
}

function applyPeriodPreset(preset) {
  updateQuery({ from_date: '', to_date: '', to_period: preset })
}

function clearExtraFilters() {
  updateQuery({ cost_center: '', party_type: '', party: '' })
}

function isActiveBucket(bucket) {
  return (
    bucket.from_date === data.value?.from_date &&
    bucket.to_date === data.value?.to_date
  )
}

function jumpToBucket(bucket) {
  updateQuery({
    from_date: bucket.from_date,
    to_date: bucket.to_date,
    to_period: '',
  })
}

function togglePreview(name) {
  expandedRow.value = expandedRow.value === name ? '' : name
}

function downloadCsv() {
  const exp = data.value?.export
  if (!exp?.csv) return
  const blob = new Blob([`\uFEFF${exp.csv}`], {
    type: 'text/csv;charset=utf-8;',
  })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = exp.filename || 'auxiliar-contable.csv'
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

function printLedger() {
  window.print?.()
}

let sequence = 0
async function load() {
  const mine = ++sequence
  loading.value = true
  error.value = ''
  try {
    const params = {
      compare_mode: compareMode.value,
    }
    if (route.query.account) params.account = String(route.query.account)
    if (route.query.company || route.query.empresa) {
      params.company = String(route.query.company || route.query.empresa)
    }
    if (route.query.from_date) params.from_date = String(route.query.from_date)
    if (route.query.to_date) params.to_date = String(route.query.to_date)
    if (toPeriod.value) params.to_period = toPeriod.value
    if (selectedCostCenter.value) params.cost_center = selectedCostCenter.value
    if (selectedPartyType.value) params.party_type = selectedPartyType.value
    if (selectedParty.value) params.party = selectedParty.value

    const result = await call(ENDPOINT, params)
    if (mine === sequence) {
      data.value = result
      expandedRow.value = ''
    }
  } catch (err) {
    if (mine === sequence) {
      error.value = errorText(
        err,
        'No pudimos cargar el auxiliar contable. Intenta de nuevo.',
      )
    }
  } finally {
    if (mine === sequence) loading.value = false
  }
}

watch(
  () =>
    [
      route.query.account,
      route.query.company,
      route.query.empresa,
      route.query.from_date,
      route.query.to_date,
      route.query.to_period,
      route.query.cost_center,
      route.query.party_type,
      route.query.party,
      compareMode.value,
    ].join('|'),
  load,
  { immediate: true },
)
</script>
