<template>
  <!-- Bancos > Estados financieros (/crm/bancos/estados): P&L, Balance Sheet,
       Cash Flow and AR/AP Aging backed by doco.workspaces.estados_financieros.
       Mobile 412px stacked rows; desktop 1280px accounting table. -->
  <div
    class="relative flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-surface-base"
    data-testid="estados-financieros"
  >
    <AppBar
      title="Estados financieros"
      :context="barContext"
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
          aria-label="Abrir auxiliar contable"
          title="Auxiliar contable"
          data-testid="estados-open-auxiliar"
          @click="drillAuxiliar('')"
        >
          <span class="lucide-book-open-text size-5" aria-hidden="true" />
        </button>
        <button
          type="button"
          class="press flex size-11 flex-none items-center justify-center rounded-full text-ink-gray-7 active:bg-surface-gray-2 [@media(hover:hover)]:hover:bg-surface-gray-2 disabled:opacity-40"
          aria-label="Descargar CSV"
          title="Descargar CSV"
          :disabled="!canExport"
          data-testid="estados-export-csv"
          @click="downloadCsv"
        >
          <span class="lucide-download size-5" aria-hidden="true" />
        </button>
        <button
          type="button"
          class="press flex size-11 flex-none items-center justify-center rounded-full text-ink-gray-7 active:bg-surface-gray-2 [@media(hover:hover)]:hover:bg-surface-gray-2"
          aria-label="Actualizar"
          title="Actualizar"
          data-testid="estados-refresh"
          @click="load"
        >
          <span class="lucide-refresh-cw size-5" aria-hidden="true" />
        </button>
      </template>
    </AppBar>

    <div class="min-h-0 flex-1 overflow-y-auto pb-24 lg:pb-12">
      <div class="mx-auto w-full max-w-5xl space-y-4 px-4 pt-2 sm:px-6">
        <!-- Statement tabs: P&L · Balance · Flujo · Antigüedad -->
        <Segmented
          :model-value="vista"
          :options="STATEMENT_TABS"
          label="Estado financiero"
          fit="content"
          data-testid="estados-tabs"
          @update:model-value="setVista"
        />

        <!-- Period selector + scope filters + Ver detalle toggle -->
        <div
          class="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between"
          data-testid="estados-controls"
        >
          <div class="-mx-4 lg:mx-0">
            <FilterChips
              v-if="vista !== 'antiguedad'"
              :model-value="periodo"
              :chips="PERIOD_OPTIONS"
              :deselectable="false"
              label="Periodo"
              @update:model-value="(v) => v && setPeriodo(v)"
            />
            <div
              v-else
              class="flex items-center gap-2 px-4 text-sm text-ink-gray-6 lg:px-0"
            >
              <span class="lucide-calendar size-4" aria-hidden="true" />
              <span>Al corte {{ data?.as_of_date || 'hoy' }}</span>
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <label
              v-if="costCenters.length"
              class="flex min-w-0 flex-1 items-center gap-1.5 sm:flex-initial"
            >
              <span class="sr-only">Centro de costo</span>
              <select
                class="min-h-10 w-full rounded-6 border border-outline-gray-2 bg-surface-gray-1 px-3 py-1.5 text-sm text-ink-gray-9 sm:w-44"
                :value="selectedCostCenter"
                aria-label="Centro de costo"
                data-testid="estados-cost-center"
                @change="setCostCenter($event.target.value)"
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

            <label
              v-if="stores.length"
              class="flex min-w-0 flex-1 items-center gap-1.5 sm:flex-initial"
            >
              <span class="sr-only">Tienda</span>
              <select
                class="min-h-10 w-full rounded-6 border border-outline-gray-2 bg-surface-gray-1 px-3 py-1.5 text-sm text-ink-gray-9 sm:w-44"
                :value="selectedStore"
                aria-label="Tienda"
                data-testid="estados-store"
                @change="setStore($event.target.value)"
              >
                <option value="">Todas las tiendas</option>
                <option v-for="st in stores" :key="st.value" :value="st.value">
                  {{ st.label }}
                </option>
              </select>
            </label>

            <div
              v-if="vista !== 'antiguedad'"
              class="flex items-center rounded-6 bg-surface-gray-1 px-3 py-0.5"
              data-testid="estados-detail-wrap"
            >
              <Switch
                :model-value="verDetalle"
                label="Ver detalle"
                :wide="false"
                @update:model-value="toggleDetalle"
              />
            </div>
          </div>
        </div>

        <!-- Comparison window + optional filter note -->
        <div
          v-if="data"
          class="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-gray-6"
          data-testid="estados-window"
        >
          <span v-if="vista !== 'antiguedad'">
            {{ data.period_label }} ({{ data.from_date }} a {{ data.to_date }})
            · comparado contra {{ data.prior_label }}
          </span>
          <span v-else>
            Saldos pendientes al {{ data.as_of_date }} · Neto por cobrar:
            <strong class="font-semibold tabular-nums text-ink-gray-9">
              {{ money(data.totals?.neto_por_cobrar, currency) }}
            </strong>
          </span>
          <button
            v-if="canExport"
            type="button"
            class="hidden items-center gap-1.5 rounded-full bg-surface-gray-1 px-3 py-1 text-xs font-medium text-ink-gray-8 hover:bg-surface-gray-2 md:inline-flex"
            @click="downloadCsv"
          >
            <span class="lucide-download size-3.5" aria-hidden="true" />
            Exportar CSV
          </button>
        </div>

        <p
          v-if="data?.filter_note"
          role="status"
          class="rounded-6 bg-surface-amber-1 px-4 py-3 text-sm text-ink-amber-8"
          data-testid="estados-filter-note"
        >
          {{ data.filter_note }}
        </p>

        <!-- Error state -->
        <EmptyState
          v-if="error"
          role="alert"
          state="error"
          title="No pudimos cargar el estado financiero"
          :message="error"
          action="Reintentar"
          @action="load"
        />

        <!-- Loading skeleton -->
        <div
          v-else-if="loading && !data"
          role="status"
          aria-label="Cargando estado financiero…"
          class="space-y-3"
          data-testid="estados-loading"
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

        <!-- Statement content -->
        <template v-else-if="data">
          <!-- AGING VIEW (AR / AP) -->
          <template v-if="vista === 'antiguedad'">
            <Segmented
              :model-value="agingSide"
              :options="agingSideOptions"
              label="Cartera"
              data-testid="estados-aging-side"
              @update:model-value="agingSide = $event"
            />

            <KpiGrid data-testid="estados-kpis">
              <KpiTile
                v-for="kpi in activeAging.kpis"
                :key="kpi.key"
                :label="kpi.label"
                :value="money(kpi.value, currency)"
                :hint="kpi.hint"
                :tone="kpi.tone"
              />
            </KpiGrid>

            <div
              class="flex flex-wrap items-center justify-between gap-2 rounded-7 bg-surface-gray-1 px-4 py-3 text-sm"
              data-testid="estados-aging-summary"
            >
              <div>
                <span class="text-ink-gray-6">Total cartera: </span>
                <strong class="font-semibold tabular-nums text-ink-gray-9">
                  {{ money(activeAging.total, currency) }}
                </strong>
              </div>
              <div>
                <span class="text-ink-gray-6">Vencido: </span>
                <strong
                  class="font-semibold tabular-nums"
                  :class="
                    activeAging.overdue > 0
                      ? 'text-ink-red-7'
                      : 'text-ink-green-7'
                  "
                >
                  {{ money(activeAging.overdue, currency) }}
                </strong>
              </div>
            </div>

            <EmptyState
              v-if="!activeAging.top_parties?.length"
              class="py-8"
              state="empty"
              :title="
                agingSide === 'ar'
                  ? 'Sin cuentas por cobrar pendientes'
                  : 'Sin cuentas por pagar pendientes'
              "
              message="Cuando haya facturas abiertas aparecerán ordenadas por saldo."
            />

            <section
              v-else
              class="overflow-hidden rounded-7 border border-outline-gray-2 bg-surface-base"
              aria-label="Principales saldos por tercero"
              data-testid="estados-aging-table"
            >
              <!-- Desktop header -->
              <div
                class="hidden grid-cols-12 gap-2 border-b border-outline-gray-2 bg-surface-gray-1 px-4 py-2.5 text-xs font-semibold text-ink-gray-6 md:grid"
              >
                <span class="col-span-4">{{
                  agingSide === 'ar' ? 'Cliente' : 'Proveedor'
                }}</span>
                <span class="col-span-2 text-right">Corriente</span>
                <span class="col-span-1 text-right">30d</span>
                <span class="col-span-1 text-right">60d</span>
                <span class="col-span-1 text-right">90d</span>
                <span class="col-span-1 text-right">90d+</span>
                <span class="col-span-2 text-right">Total</span>
              </div>

              <ul class="divide-y divide-outline-gray-1">
                <li
                  v-for="party in activeAging.top_parties"
                  :key="party.party"
                  class="px-4 py-3 transition-colors hover:bg-surface-gray-1"
                  data-testid="estados-aging-row"
                >
                  <!-- Mobile card-row -->
                  <div
                    class="flex items-start justify-between gap-3 md:hidden"
                    :class="party.account ? 'cursor-pointer' : ''"
                    @click="party.account && drillAccount(party.account)"
                  >
                    <div class="min-w-0 flex-1">
                      <p class="truncate text-sm font-medium text-ink-gray-9">
                        {{ party.party_name }}
                      </p>
                      <p class="mt-0.5 text-xs text-ink-gray-7">
                        {{ party.invoice_count }}
                        {{ party.invoice_count === 1 ? 'factura' : 'facturas' }}
                        <span v-if="party.max_overdue_days > 0">
                          · {{ party.max_overdue_days }} d vencido
                        </span>
                      </p>
                      <div
                        class="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs tabular-nums text-ink-gray-6"
                      >
                        <span v-if="party.corriente">
                          Corr: {{ money(party.corriente, currency) }}
                        </span>
                        <span v-if="party.d30" class="text-ink-amber-8">
                          30d: {{ money(party.d30, currency) }}
                        </span>
                        <span v-if="party.d60" class="text-ink-amber-8">
                          60d: {{ money(party.d60, currency) }}
                        </span>
                        <span
                          v-if="party.d90 || party.d90_plus"
                          class="text-ink-red-7"
                        >
                          61d+:
                          {{ money(party.d90 + party.d90_plus, currency) }}
                        </span>
                      </div>
                    </div>
                    <div class="flex flex-none flex-col items-end">
                      <span
                        class="text-sm font-semibold tabular-nums text-ink-gray-9"
                      >
                        {{ money(party.total, currency) }}
                      </span>
                      <span
                        v-if="party.overdue > 0"
                        class="text-xs tabular-nums text-ink-red-7"
                      >
                        Venc. {{ money(party.overdue, currency) }}
                      </span>
                    </div>
                  </div>

                  <!-- Desktop table row -->
                  <div
                    class="hidden grid-cols-12 items-center gap-2 text-sm md:grid"
                    :class="party.account ? 'cursor-pointer' : ''"
                    @click="party.account && drillAccount(party.account)"
                  >
                    <div class="col-span-4 min-w-0">
                      <p class="truncate font-medium text-ink-gray-9">
                        {{ party.party_name }}
                      </p>
                      <p class="text-xs text-ink-gray-7">
                        {{ party.invoice_count }}
                        {{ party.invoice_count === 1 ? 'factura' : 'facturas' }}
                        <span v-if="party.max_overdue_days > 0">
                          · máx. {{ party.max_overdue_days }} d
                        </span>
                      </p>
                    </div>
                    <span
                      class="col-span-2 text-right tabular-nums text-ink-gray-7"
                    >
                      {{ money(party.corriente, currency) }}
                    </span>
                    <span
                      class="col-span-1 text-right tabular-nums text-ink-gray-7"
                    >
                      {{ money(party.d30, currency) }}
                    </span>
                    <span
                      class="col-span-1 text-right tabular-nums text-ink-gray-7"
                    >
                      {{ money(party.d60, currency) }}
                    </span>
                    <span
                      class="col-span-1 text-right tabular-nums text-ink-amber-8"
                    >
                      {{ money(party.d90, currency) }}
                    </span>
                    <span
                      class="col-span-1 text-right tabular-nums"
                      :class="
                        party.d90_plus > 0
                          ? 'font-medium text-ink-red-7'
                          : 'text-ink-gray-6'
                      "
                    >
                      {{ money(party.d90_plus, currency) }}
                    </span>
                    <span
                      class="col-span-2 text-right font-semibold tabular-nums text-ink-gray-9"
                    >
                      {{ money(party.total, currency) }}
                    </span>
                  </div>
                </li>
              </ul>
            </section>
          </template>

          <!-- HIERARCHICAL STATEMENTS (P&L, BALANCE SHEET, CASH FLOW) -->
          <template v-else>
            <KpiGrid data-testid="estados-kpis">
              <KpiTile
                v-for="kpi in data.kpis"
                :key="kpi.key"
                :label="kpi.label"
                :value="money(kpi.value, currency)"
                :hint="kpiHint(kpi)"
                :tone="kpi.tone"
              />
            </KpiGrid>

            <!-- Balance Sheet equation banner -->
            <div
              v-if="vista === 'balance_general' && data.totals"
              class="flex items-center gap-2 rounded-7 px-4 py-3 text-sm"
              :class="
                data.totals.balanced
                  ? 'bg-surface-green-1 text-ink-green-8'
                  : 'bg-surface-red-1 text-ink-red-7'
              "
              data-testid="estados-balance-check"
            >
              <span
                :class="
                  data.totals.balanced
                    ? 'lucide-circle-check'
                    : 'lucide-triangle-alert'
                "
                class="size-4 flex-none"
                aria-hidden="true"
              />
              <span v-if="data.totals.balanced">
                Cuadra: Activo ({{ money(data.totals.activo, currency) }}) =
                Pasivo + Capital ({{
                  money(data.totals.pasivo_mas_capital, currency)
                }}).
              </span>
              <span v-else>
                Diferencia de {{ money(data.totals.difference, currency) }}
                entre Activo y Pasivo + Capital. Revisa tus pólizas con tu
                contador.
              </span>
            </div>

            <!-- Cash Flow reconciliation strip -->
            <div
              v-if="vista === 'flujo_efectivo' && data.totals"
              class="grid grid-cols-1 gap-2 rounded-7 bg-surface-gray-1 p-4 text-sm sm:grid-cols-3"
              data-testid="estados-cash-reconciliation"
            >
              <div>
                <p class="text-xs text-ink-gray-7">Efectivo inicial</p>
                <p class="font-semibold tabular-nums text-ink-gray-9">
                  {{ money(data.totals.efectivo_inicial, currency) }}
                </p>
              </div>
              <div>
                <p class="text-xs text-ink-gray-7">Flujo neto del periodo</p>
                <p
                  class="font-semibold tabular-nums"
                  :class="
                    data.totals.flujo_neto >= 0
                      ? 'text-ink-green-7'
                      : 'text-ink-red-7'
                  "
                >
                  {{ money(data.totals.flujo_neto, currency) }}
                </p>
              </div>
              <div>
                <p class="text-xs text-ink-gray-7">
                  Efectivo final
                  <span
                    v-if="data.totals.reconciled"
                    class="ml-1 text-ink-green-7"
                    >· Conciliado</span
                  >
                </p>
                <p class="font-semibold tabular-nums text-ink-gray-9">
                  {{ money(data.totals.efectivo_final, currency) }}
                </p>
              </div>
            </div>

            <EmptyState
              v-if="!hasAnyRows"
              class="py-10"
              state="empty"
              title="Sin movimientos contables en este periodo"
              message="Prueba cambiar el periodo a «Trimestre» o «Año», o limpia el filtro de centro de costo."
            />

            <!-- Sections table -->
            <div v-else class="space-y-4" data-testid="estados-sections">
              <section
                v-for="section in data.sections"
                :key="section.key"
                class="overflow-hidden rounded-7 border border-outline-gray-2 bg-surface-base"
                :aria-label="section.label"
                :data-section="section.key"
              >
                <!-- Section header -->
                <header
                  class="grid grid-cols-12 items-center gap-2 border-b border-outline-gray-2 bg-surface-gray-1 px-4 py-2.5"
                >
                  <h2
                    class="col-span-7 text-base font-semibold text-ink-gray-9 md:col-span-6"
                  >
                    {{ section.label }}
                  </h2>
                  <span
                    class="col-span-5 text-right text-sm font-semibold tabular-nums text-ink-gray-9 md:col-span-2"
                  >
                    {{ money(section.current, currency) }}
                  </span>
                  <span
                    class="hidden text-right text-xs font-medium tabular-nums text-ink-gray-6 md:col-span-2 md:block"
                  >
                    {{ money(section.prior, currency) }}
                  </span>
                  <span
                    class="hidden text-right text-xs font-medium tabular-nums md:col-span-2 md:block"
                    :class="deltaClass(section.delta_pct)"
                  >
                    {{ formatDelta(section.delta_pct) }}
                  </span>
                </header>

                <!-- Desktop column labels -->
                <div
                  v-if="visibleRows(section).length"
                  class="hidden grid-cols-12 gap-2 border-b border-outline-gray-1 px-4 py-1.5 text-xs text-ink-gray-5 md:grid"
                >
                  <span class="col-span-6">Cuenta</span>
                  <span class="col-span-2 text-right">{{
                    data.period_label
                  }}</span>
                  <span class="col-span-2 text-right">{{
                    data.prior_label
                  }}</span>
                  <span class="col-span-2 text-right">Var. %</span>
                </div>

                <p
                  v-if="!visibleRows(section).length"
                  class="px-4 py-3 text-sm text-ink-gray-5"
                >
                  Sin movimientos en esta sección.
                </p>

                <ul v-else class="divide-y divide-outline-gray-1">
                  <li
                    v-for="row in visibleRows(section)"
                    :key="row.key"
                    class="transition-colors hover:bg-surface-gray-1"
                    data-testid="estados-account-row"
                  >
                    <div
                      class="grid grid-cols-12 items-center gap-2 px-4 py-2.5"
                    >
                      <!-- Account label + optional expand toggle -->
                      <div
                        class="col-span-7 flex min-w-0 items-center gap-1 md:col-span-6"
                        :style="{ paddingLeft: `${row.depth * 14}px` }"
                      >
                        <button
                          v-if="row.hasChildren"
                          type="button"
                          class="flex size-7 flex-none items-center justify-center rounded-full text-ink-gray-6 hover:bg-surface-gray-2"
                          :aria-expanded="String(row.expanded)"
                          :aria-label="
                            row.expanded
                              ? `Contraer ${row.label}`
                              : `Expandir ${row.label}`
                          "
                          data-testid="estados-row-toggle"
                          @click.stop="toggleRow(row.key)"
                        >
                          <span
                            :class="
                              row.expanded
                                ? 'lucide-chevron-down'
                                : 'lucide-chevron-right'
                            "
                            class="size-4"
                            aria-hidden="true"
                          />
                        </button>
                        <span v-else class="w-7 flex-none" aria-hidden="true" />

                        <button
                          v-if="row.account"
                          type="button"
                          class="min-w-0 flex-1 truncate text-left text-sm hover:underline"
                          :class="
                            row.is_group
                              ? 'font-semibold text-ink-gray-9'
                              : 'font-normal text-ink-gray-8'
                          "
                          data-testid="estados-row-link"
                          @click="drillAccount(row.account)"
                        >
                          <span
                            v-if="row.account_number"
                            class="mr-1.5 text-xs tabular-nums text-ink-gray-5"
                            >{{ row.account_number }}</span
                          >
                          <span>{{ row.label }}</span>
                        </button>
                        <button
                          v-if="row.account"
                          type="button"
                          class="press inline-flex min-h-7 flex-none items-center gap-1 rounded-full bg-surface-gray-1 px-2 py-0.5 text-xs font-medium text-ink-gray-7 hover:bg-surface-gray-2"
                          :aria-label="`Ver auxiliar contable de ${row.label}`"
                          title="Ver auxiliar contable"
                          data-testid="estados-row-auxiliar"
                          @click.stop="drillAuxiliar(row.account)"
                        >
                          <span
                            class="lucide-book-open-text size-3.5"
                            aria-hidden="true"
                          />
                          <span class="hidden sm:inline">Auxiliar</span>
                        </button>
                        <span
                          v-else
                          class="min-w-0 flex-1 truncate text-sm"
                          :class="
                            row.is_group
                              ? 'font-semibold text-ink-gray-9'
                              : 'text-ink-gray-8'
                          "
                        >
                          {{ row.label }}
                        </span>
                      </div>

                      <!-- Mobile right stack: current + delta + prior -->
                      <div
                        class="col-span-5 flex flex-col items-end text-right md:hidden"
                      >
                        <span
                          class="text-sm tabular-nums text-ink-gray-9"
                          :class="row.is_group ? 'font-semibold' : ''"
                        >
                          {{ money(row.current, currency) }}
                        </span>
                        <span class="text-xs tabular-nums text-ink-gray-5">
                          Ant. {{ money(row.prior, currency) }}
                          <span
                            v-if="row.delta_pct !== null"
                            class="ml-1 font-medium"
                            :class="deltaClass(row.delta_pct)"
                          >
                            ({{ formatDelta(row.delta_pct) }})
                          </span>
                        </span>
                      </div>

                      <!-- Desktop columns -->
                      <span
                        class="hidden text-right text-sm tabular-nums text-ink-gray-9 md:col-span-2 md:block"
                        :class="row.is_group ? 'font-semibold' : ''"
                      >
                        {{ money(row.current, currency) }}
                      </span>
                      <span
                        class="hidden text-right text-sm tabular-nums text-ink-gray-6 md:col-span-2 md:block"
                      >
                        {{ money(row.prior, currency) }}
                      </span>
                      <span
                        class="hidden text-right text-xs font-medium tabular-nums md:col-span-2 md:block"
                        :class="deltaClass(row.delta_pct)"
                      >
                        {{ formatDelta(row.delta_pct) }}
                      </span>
                    </div>
                  </li>
                </ul>
              </section>

              <!-- Computed Summary Rows (Utilidad bruta / Utilidad neta / Totals) -->
              <section
                v-if="data.summary_rows?.length"
                class="overflow-hidden rounded-7 border border-outline-gray-2 bg-surface-gray-1"
                aria-label="Totales del estado"
                data-testid="estados-summary-rows"
              >
                <ul class="divide-y divide-outline-gray-2">
                  <li
                    v-for="srow in data.summary_rows"
                    :key="srow.key"
                    class="grid grid-cols-12 items-center gap-2 px-4 py-3"
                  >
                    <span
                      class="col-span-7 text-sm font-semibold text-ink-gray-9 md:col-span-6"
                    >
                      {{ srow.label }}
                      <span
                        v-if="
                          srow.margin_pct !== undefined &&
                          srow.margin_pct !== null
                        "
                        class="ml-1.5 text-xs font-normal text-ink-gray-6"
                      >
                        ({{ srow.margin_pct }}%)
                      </span>
                    </span>
                    <div
                      class="col-span-5 flex flex-col items-end text-right md:hidden"
                    >
                      <span
                        class="text-sm font-semibold tabular-nums text-ink-gray-9"
                      >
                        {{ money(srow.current, currency) }}
                      </span>
                      <span class="text-xs tabular-nums text-ink-gray-6">
                        Ant. {{ money(srow.prior, currency) }}
                      </span>
                    </div>
                    <span
                      class="hidden text-right text-sm font-semibold tabular-nums text-ink-gray-9 md:col-span-2 md:block"
                    >
                      {{ money(srow.current, currency) }}
                    </span>
                    <span
                      class="hidden text-right text-sm tabular-nums text-ink-gray-6 md:col-span-2 md:block"
                    >
                      {{ money(srow.prior, currency) }}
                    </span>
                    <span
                      class="hidden text-right text-xs font-semibold tabular-nums md:col-span-2 md:block"
                      :class="deltaClass(srow.delta_pct)"
                    >
                      {{ formatDelta(srow.delta_pct) }}
                    </span>
                  </li>
                </ul>
              </section>
            </div>
          </template>
        </template>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { call } from 'frappe-ui'
import {
  AppBar,
  EmptyState,
  FilterChips,
  KpiGrid,
  KpiTile,
  Segmented,
  Switch,
} from '@/components/ui'
import { errorText, money } from '@/components/bancos/bancos'
import { tenantCurrency } from '@/utils/tenantFormat'

const SERVICE = 'doco.workspaces.estados_financieros'

const STATEMENT_TABS = [
  { value: 'estado_resultados', label: 'Resultados' },
  { value: 'balance_general', label: 'Balance' },
  { value: 'flujo_efectivo', label: 'Flujo' },
  { value: 'antiguedad', label: 'Antigüedad' },
]

const PERIOD_OPTIONS = [
  { value: 'mes', label: 'Mes' },
  { value: 'trimestre', label: 'Trimestre' },
  { value: 'anio', label: 'Año' },
]

const VISTA_ALIASES = {
  resultados: 'estado_resultados',
  pnl: 'estado_resultados',
  estado_resultados: 'estado_resultados',
  balance: 'balance_general',
  balance_general: 'balance_general',
  flujo: 'flujo_efectivo',
  flujo_efectivo: 'flujo_efectivo',
  antiguedad: 'antiguedad',
}

const route = useRoute()
const router = useRouter()

const data = ref(null)
const loading = ref(false)
const error = ref('')
const agingSide = ref('ar')
const expanded = reactive({})

const vista = computed(() => {
  const raw = String(route.query.vista || 'estado_resultados').toLowerCase()
  return VISTA_ALIASES[raw] || 'estado_resultados'
})

const periodo = computed(() => {
  const raw = String(route.query.periodo || 'mes').toLowerCase()
  return PERIOD_OPTIONS.some((p) => p.value === raw) ? raw : 'mes'
})

const verDetalle = computed(() => route.query.detalle === '1')
const selectedCostCenter = computed(() => String(route.query.cc || ''))
const selectedStore = computed(() => String(route.query.tienda || ''))
const activeCompany = computed(() =>
  String(route.query.empresa || data.value?.company || ''),
)
const currency = computed(() => data.value?.currency || tenantCurrency())

const companyScopes = computed(() => {
  const list = data.value?.filters?.companies || []
  return list.length > 1 ? list.map((c) => ({ value: c, label: c })) : []
})
const costCenters = computed(() => data.value?.filters?.cost_centers || [])
const stores = computed(() => data.value?.filters?.stores || [])

const barContext = computed(() => {
  const tab = STATEMENT_TABS.find((t) => t.value === vista.value)
  return tab ? `Contabilidad · ${tab.label}` : 'Contabilidad'
})

const backTo = computed(() => ({
  name: 'Bancos',
  query: route.query.empresa ? { empresa: route.query.empresa } : {},
}))

const canExport = computed(() => Boolean(data.value?.export?.csv))

const activeAging = computed(() => {
  if (!data.value) return { kpis: [], top_parties: [], total: 0, overdue: 0 }
  return agingSide.value === 'ap'
    ? data.value.ap || { kpis: [], top_parties: [], total: 0, overdue: 0 }
    : data.value.ar || { kpis: [], top_parties: [], total: 0, overdue: 0 }
})

const agingSideOptions = computed(() => [
  {
    value: 'ar',
    label: 'Por cobrar',
    count: data.value?.ar?.party_count ?? null,
  },
  {
    value: 'ap',
    label: 'Por pagar',
    count: data.value?.ap?.party_count ?? null,
  },
])

const hasAnyRows = computed(() => {
  const sections = data.value?.sections || []
  return sections.some((s) => (s.rows || []).length > 0)
})

function updateQuery(patch) {
  const next = { ...route.query, ...patch }
  for (const [k, v] of Object.entries(next)) {
    if (v === '' || v === null || v === undefined) delete next[k]
  }
  router.replace({ query: next })
}

function setVista(next) {
  updateQuery({ vista: next })
}

function setPeriodo(next) {
  updateQuery({ periodo: next })
}

function setCompany(next) {
  updateQuery({ empresa: next, cc: '', tienda: '' })
}

function setCostCenter(next) {
  updateQuery({ cc: next, tienda: '' })
}

function setStore(next) {
  updateQuery({ tienda: next, cc: '' })
}

function toggleDetalle(on) {
  for (const k of Object.keys(expanded)) delete expanded[k]
  updateQuery({ detalle: on ? '1' : '' })
}

function toggleRow(key) {
  const current = key in expanded ? expanded[key] : verDetalle.value
  expanded[key] = !current
}

function visibleRows(section) {
  const out = []
  function walk(nodes, prefix) {
    for (const node of nodes || []) {
      const key = `${prefix}:${node.account || node.label}`
      const hasChildren = Boolean(node.children?.length)
      const isExpanded = key in expanded ? expanded[key] : verDetalle.value
      out.push({
        ...node,
        key,
        hasChildren,
        expanded: isExpanded,
      })
      if (hasChildren && isExpanded) {
        walk(node.children, key)
      }
    }
  }
  walk(section.rows, section.key)
  return out
}

function drillAccount(account) {
  if (!account) return
  const mayorPeriodo = periodo.value === 'anio' ? 'anio' : 'mes'
  router.push({
    name: 'CatalogoCuenta',
    params: { cuenta: account },
    query: { periodo: mayorPeriodo },
  })
}

function drillAuxiliar(account) {
  const query = {}
  if (account) query.account = account
  if (data.value?.from_date) query.from_date = data.value.from_date
  if (data.value?.to_date) query.to_date = data.value.to_date
  if (activeCompany.value) query.company = activeCompany.value
  if (selectedCostCenter.value) query.cost_center = selectedCostCenter.value
  router.push({
    name: 'AuxiliarContable',
    query,
  })
}

function formatDelta(pct) {
  if (pct === null || pct === undefined) return '—'
  const n = Number(pct)
  if (!Number.isFinite(n)) return '—'
  return n > 0 ? `+${n.toFixed(1)}%` : `${n.toFixed(1)}%`
}

function deltaClass(pct) {
  if (pct === null || pct === undefined) return 'text-ink-gray-5'
  const n = Number(pct)
  if (n > 0) return 'text-ink-green-7'
  if (n < 0) return 'text-ink-red-7'
  return 'text-ink-gray-6'
}

function kpiHint(kpi) {
  const parts = []
  if (kpi.hint) parts.push(kpi.hint)
  if (kpi.delta_pct !== null && kpi.delta_pct !== undefined) {
    parts.push(`${formatDelta(kpi.delta_pct)} vs ant.`)
  }
  return parts.join(' · ')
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
  link.download = exp.filename || 'estado-financiero.csv'
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

let sequence = 0
async function load() {
  const mine = ++sequence
  loading.value = true
  error.value = ''
  try {
    const params = {}
    if (route.query.empresa) params.company = String(route.query.empresa)
    if (selectedCostCenter.value) params.cost_center = selectedCostCenter.value
    if (selectedStore.value) params.store = selectedStore.value
    if (vista.value !== 'antiguedad') {
      params.period = periodo.value
      params.detail = verDetalle.value ? 1 : 0
    }
    const result = await call(`${SERVICE}.${vista.value}`, params)
    if (mine === sequence) data.value = result
  } catch (err) {
    if (mine === sequence) error.value = errorText(err)
  } finally {
    if (mine === sequence) loading.value = false
  }
}

watch(
  () =>
    [
      vista.value,
      periodo.value,
      route.query.empresa,
      selectedCostCenter.value,
      selectedStore.value,
      verDetalle.value,
    ].join('|'),
  () => {
    for (const k of Object.keys(expanded)) delete expanded[k]
    load()
  },
  { immediate: true },
)
</script>
