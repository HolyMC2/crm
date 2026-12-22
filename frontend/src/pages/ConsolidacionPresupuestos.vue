<template>
  <!-- Consolidación entre empresas y Presupuestos por sucursal (/bancos/consolidacion y /bancos/presupuestos). -->
  <div
    class="relative flex h-full min-w-0 flex-1 flex-col overflow-hidden"
    data-testid="consolidacion-presupuestos"
  >
    <AppBar
      :back="{ name: 'Bancos' }"
      back-label="Volver a Bancos"
      context="Bancos"
      :title="
        activeTab === 'consolidacion'
          ? 'Consolidación financiera'
          : 'Presupuesto anual'
      "
      :loading="loading"
    >
      <template #actions>
        <Button
          v-if="activeTab === 'consolidacion' && consolidado"
          label="Descargar CSV"
          variant="subtle"
          class="min-h-10"
          data-testid="download-csv"
          @click="downloadCsv"
        />
        <Button
          v-if="activeTab === 'presupuestos' && presupuestos?.can_edit"
          label="Definir presupuesto"
          variant="solid"
          class="min-h-10"
          data-testid="btn-definir-presupuesto"
          @click="openBudgetSheet"
        />
      </template>
    </AppBar>

    <div class="min-h-0 flex-1 overflow-y-auto pb-28 sm:pb-12">
      <div class="mx-auto w-full max-w-6xl space-y-5 px-4 pt-3 sm:px-6">
        <Segmented
          :model-value="activeTab"
          :options="TABS"
          label="Vista financiera"
          fit="content"
          data-testid="section-tabs"
          @update:model-value="switchTab"
        />

        <template v-if="activeTab === 'consolidacion'">
          <section
            class="space-y-4 rounded-7 border border-outline-gray-2 bg-surface-base p-4"
            aria-label="Filtros de consolidación"
          >
            <div v-if="availableCompanies.length" class="space-y-2">
              <p class="text-xs font-medium text-ink-gray-7">Empresas</p>
              <div
                class="flex flex-wrap gap-2"
                role="group"
                aria-label="Empresas incluidas"
                data-testid="company-pills"
              >
                <button
                  v-for="co in availableCompanies"
                  :key="co.name"
                  type="button"
                  class="press min-h-10 rounded-full px-3.5 text-sm font-medium transition-colors"
                  :class="
                    isCompanySelected(co.name)
                      ? 'bg-[var(--muelle-accent)] text-[var(--muelle-accent-ink)]'
                      : 'border border-outline-gray-2 bg-surface-base text-ink-gray-8'
                  "
                  :aria-pressed="String(isCompanySelected(co.name))"
                  :data-company-pill="co.name"
                  @click="toggleCompany(co.name)"
                >
                  {{ co.company_name || co.name }}
                </button>
              </div>
            </div>

            <div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label class="block">
                <span class="mb-1 block text-xs text-ink-gray-6">Desde</span>
                <input
                  v-model="fromDate"
                  type="date"
                  class="form-input block min-h-11 w-full rounded-6 text-sm"
                  data-testid="filter-from-date"
                  @change="loadConsolidado"
                />
              </label>
              <label class="block">
                <span class="mb-1 block text-xs text-ink-gray-6">Hasta</span>
                <input
                  v-model="toDate"
                  type="date"
                  class="form-input block min-h-11 w-full rounded-6 text-sm"
                  data-testid="filter-to-date"
                  @change="loadConsolidado"
                />
              </label>
              <label v-if="availableCurrencies.length > 1" class="block">
                <span class="mb-1 block text-xs text-ink-gray-6"
                  >Moneda del reporte</span
                >
                <select
                  v-model="targetCurrency"
                  class="form-select block min-h-11 w-full rounded-6 text-sm"
                  data-testid="filter-currency"
                  @change="loadConsolidado"
                >
                  <option
                    v-for="cur in availableCurrencies"
                    :key="cur"
                    :value="cur"
                  >
                    {{ cur }}
                  </option>
                </select>
              </label>
            </div>

            <div class="border-t border-outline-gray-1 pt-2">
              <Switch
                :model-value="eliminateIntercompany"
                label="Eliminar movimientos entre empresas"
                description="Descuenta ventas, compras, cobros y préstamos entre empresas del mismo grupo."
                data-testid="toggle-intercompany"
                @update:model-value="toggleEliminations"
              />
            </div>
          </section>

          <EmptyState
            v-if="consolidadoError"
            role="alert"
            state="error"
            title="No pudimos armar la consolidación"
            :message="consolidadoError"
            action="Intentar de nuevo"
            @action="loadConsolidado"
          />
          <EmptyState
            v-else-if="!consolidado"
            role="status"
            state="loading"
            title="Consolidando saldos…"
          />
          <template v-else>
            <div
              v-if="foreignRates.length"
              class="rounded-6 bg-surface-gray-1 px-4 py-3 text-xs text-ink-gray-7"
              data-testid="fx-rates-banner"
            >
              <p class="font-medium text-ink-gray-9">Tipos de cambio usados</p>
              <ul class="mt-1 space-y-0.5">
                <li v-for="fx in foreignRates" :key="fx.company">
                  {{ fx.company }} ({{ fx.from_currency }} a
                  {{ fx.to_currency }}): promedio resultados
                  {{ formatRate(fx.pnl_rate) }} · cierre balance
                  {{ formatRate(fx.bs_rate) }}
                </li>
              </ul>
            </div>

            <div
              class="flex flex-wrap items-center justify-between gap-2 rounded-6 border border-outline-gray-2 px-4 py-2.5 text-sm"
              data-testid="balance-check-bar"
            >
              <span class="text-ink-gray-7">
                Movimientos entre empresas detectados:
                <strong class="font-semibold text-ink-gray-9">{{
                  consolidado.eliminations_summary?.count || 0
                }}</strong>
              </span>
              <StatusChip
                :label="
                  consolidado.balance_sheet?.balance_check?.is_balanced
                    ? 'Balance cuadrado'
                    : 'Diferencia por revisar'
                "
                :tone="
                  consolidado.balance_sheet?.balance_check?.is_balanced
                    ? 'success'
                    : 'warning'
                "
              />
            </div>

            <KpiGrid aria-label="Resumen consolidado">
              <KpiTile
                label="Ingresos consolidados"
                :value="
                  money(
                    consolidado.pnl?.totals?.income?.net,
                    consolidado.target_currency,
                  )
                "
                data-tile="ingresos"
              />
              <KpiTile
                label="Gastos consolidados"
                :value="
                  money(
                    consolidado.pnl?.totals?.expense?.net,
                    consolidado.target_currency,
                  )
                "
                data-tile="gastos"
              />
              <KpiTile
                label="Utilidad neta"
                :value="
                  money(
                    consolidado.pnl?.totals?.net_profit?.net,
                    consolidado.target_currency,
                  )
                "
                :tone="
                  (consolidado.pnl?.totals?.net_profit?.net || 0) < 0
                    ? 'danger'
                    : 'default'
                "
                data-tile="utilidad"
              />
              <KpiTile
                label="Activos totales"
                :value="
                  money(
                    consolidado.balance_sheet?.totals?.assets?.net,
                    consolidado.target_currency,
                  )
                "
                data-tile="activos"
              />
            </KpiGrid>

            <div class="grid grid-cols-1 gap-6 xl:grid-cols-2">
              <section
                class="overflow-hidden rounded-7 border border-outline-gray-2 bg-surface-base"
                aria-label="Estado de resultados consolidado"
                data-testid="table-pnl"
              >
                <div class="border-b border-outline-gray-1 px-4 py-3">
                  <h2
                    class="title-face text-base font-semibold text-ink-gray-9"
                  >
                    Estado de resultados consolidado
                  </h2>
                </div>
                <div class="overflow-x-auto">
                  <table class="w-full text-left text-sm">
                    <thead
                      class="border-b border-outline-gray-1 bg-surface-gray-1 text-xs text-ink-gray-6"
                    >
                      <tr>
                        <th class="px-3 py-2.5 font-medium">Concepto</th>
                        <th
                          v-for="co in consolidado.companies"
                          :key="co.name"
                          class="px-3 py-2.5 text-right font-medium"
                        >
                          {{ co.abbr || co.company_name }}
                        </th>
                        <th class="px-3 py-2.5 text-right font-medium">
                          Eliminaciones
                        </th>
                        <th class="px-3 py-2.5 text-right font-medium">
                          Total consolidado
                        </th>
                      </tr>
                    </thead>
                    <tbody class="divide-y divide-outline-gray-1">
                      <tr class="bg-surface-gray-1/60">
                        <td
                          :colspan="consolidadoColCount"
                          class="px-3 py-1.5 text-xs font-semibold text-ink-gray-7"
                        >
                          Ingresos
                        </td>
                      </tr>
                      <tr
                        v-for="row in consolidado.pnl?.income || []"
                        :key="row.key"
                      >
                        <td class="px-3 py-2 text-ink-gray-9">
                          {{ row.account_name }}
                        </td>
                        <td
                          v-for="co in consolidado.companies"
                          :key="co.name"
                          class="px-3 py-2 text-right tabular-nums text-ink-gray-7"
                        >
                          {{
                            money(
                              row.by_company?.[co.name] || 0,
                              consolidado.target_currency,
                            )
                          }}
                        </td>
                        <td
                          class="px-3 py-2 text-right tabular-nums"
                          :class="
                            row.elimination
                              ? 'text-ink-amber-7'
                              : 'text-ink-gray-5'
                          "
                        >
                          {{
                            money(row.elimination, consolidado.target_currency)
                          }}
                        </td>
                        <td
                          class="px-3 py-2 text-right font-medium tabular-nums text-ink-gray-9"
                        >
                          {{ money(row.net, consolidado.target_currency) }}
                        </td>
                      </tr>
                      <tr class="bg-surface-gray-1/40 font-medium">
                        <td class="px-3 py-2 text-ink-gray-9">
                          Total ingresos
                        </td>
                        <td
                          v-for="co in consolidado.companies"
                          :key="co.name"
                          class="px-3 py-2 text-right tabular-nums text-ink-gray-9"
                        >
                          {{
                            money(
                              consolidado.pnl?.totals?.income?.by_company?.[
                                co.name
                              ] || 0,
                              consolidado.target_currency,
                            )
                          }}
                        </td>
                        <td
                          class="px-3 py-2 text-right tabular-nums text-ink-gray-7"
                        >
                          {{
                            money(
                              consolidado.pnl?.totals?.income?.elimination,
                              consolidado.target_currency,
                            )
                          }}
                        </td>
                        <td
                          class="px-3 py-2 text-right tabular-nums text-ink-gray-9"
                          data-testid="pnl-income-net"
                        >
                          {{
                            money(
                              consolidado.pnl?.totals?.income?.net,
                              consolidado.target_currency,
                            )
                          }}
                        </td>
                      </tr>

                      <tr class="bg-surface-gray-1/60">
                        <td
                          :colspan="consolidadoColCount"
                          class="px-3 py-1.5 text-xs font-semibold text-ink-gray-7"
                        >
                          Gastos
                        </td>
                      </tr>
                      <tr
                        v-for="row in consolidado.pnl?.expense || []"
                        :key="row.key"
                      >
                        <td class="px-3 py-2 text-ink-gray-9">
                          {{ row.account_name }}
                        </td>
                        <td
                          v-for="co in consolidado.companies"
                          :key="co.name"
                          class="px-3 py-2 text-right tabular-nums text-ink-gray-7"
                        >
                          {{
                            money(
                              row.by_company?.[co.name] || 0,
                              consolidado.target_currency,
                            )
                          }}
                        </td>
                        <td
                          class="px-3 py-2 text-right tabular-nums"
                          :class="
                            row.elimination
                              ? 'text-ink-amber-7'
                              : 'text-ink-gray-5'
                          "
                        >
                          {{
                            money(row.elimination, consolidado.target_currency)
                          }}
                        </td>
                        <td
                          class="px-3 py-2 text-right font-medium tabular-nums text-ink-gray-9"
                        >
                          {{ money(row.net, consolidado.target_currency) }}
                        </td>
                      </tr>
                      <tr class="bg-surface-gray-1/40 font-medium">
                        <td class="px-3 py-2 text-ink-gray-9">Total gastos</td>
                        <td
                          v-for="co in consolidado.companies"
                          :key="co.name"
                          class="px-3 py-2 text-right tabular-nums text-ink-gray-9"
                        >
                          {{
                            money(
                              consolidado.pnl?.totals?.expense?.by_company?.[
                                co.name
                              ] || 0,
                              consolidado.target_currency,
                            )
                          }}
                        </td>
                        <td
                          class="px-3 py-2 text-right tabular-nums text-ink-gray-7"
                        >
                          {{
                            money(
                              consolidado.pnl?.totals?.expense?.elimination,
                              consolidado.target_currency,
                            )
                          }}
                        </td>
                        <td
                          class="px-3 py-2 text-right tabular-nums text-ink-gray-9"
                          data-testid="pnl-expense-net"
                        >
                          {{
                            money(
                              consolidado.pnl?.totals?.expense?.net,
                              consolidado.target_currency,
                            )
                          }}
                        </td>
                      </tr>

                      <tr class="bg-surface-gray-2/70 font-semibold">
                        <td class="px-3 py-2.5 text-ink-gray-9">
                          Utilidad neta
                        </td>
                        <td
                          v-for="co in consolidado.companies"
                          :key="co.name"
                          class="px-3 py-2.5 text-right tabular-nums text-ink-gray-9"
                        >
                          {{
                            money(
                              consolidado.pnl?.totals?.net_profit?.by_company?.[
                                co.name
                              ] || 0,
                              consolidado.target_currency,
                            )
                          }}
                        </td>
                        <td
                          class="px-3 py-2.5 text-right tabular-nums text-ink-gray-7"
                        >
                          {{
                            money(
                              consolidado.pnl?.totals?.net_profit?.elimination,
                              consolidado.target_currency,
                            )
                          }}
                        </td>
                        <td
                          class="px-3 py-2.5 text-right tabular-nums text-ink-gray-9"
                          data-testid="pnl-net-profit"
                        >
                          {{
                            money(
                              consolidado.pnl?.totals?.net_profit?.net,
                              consolidado.target_currency,
                            )
                          }}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </section>

              <section
                class="overflow-hidden rounded-7 border border-outline-gray-2 bg-surface-base"
                aria-label="Balance general consolidado"
                data-testid="table-bs"
              >
                <div class="border-b border-outline-gray-1 px-4 py-3">
                  <h2
                    class="title-face text-base font-semibold text-ink-gray-9"
                  >
                    Balance general consolidado
                  </h2>
                </div>
                <div class="overflow-x-auto">
                  <table class="w-full text-left text-sm">
                    <thead
                      class="border-b border-outline-gray-1 bg-surface-gray-1 text-xs text-ink-gray-6"
                    >
                      <tr>
                        <th class="px-3 py-2.5 font-medium">Concepto</th>
                        <th
                          v-for="co in consolidado.companies"
                          :key="co.name"
                          class="px-3 py-2.5 text-right font-medium"
                        >
                          {{ co.abbr || co.company_name }}
                        </th>
                        <th class="px-3 py-2.5 text-right font-medium">
                          Eliminaciones
                        </th>
                        <th class="px-3 py-2.5 text-right font-medium">
                          Total consolidado
                        </th>
                      </tr>
                    </thead>
                    <tbody class="divide-y divide-outline-gray-1">
                      <template
                        v-for="section in bsSections"
                        :key="section.key"
                      >
                        <tr class="bg-surface-gray-1/60">
                          <td
                            :colspan="consolidadoColCount"
                            class="px-3 py-1.5 text-xs font-semibold text-ink-gray-7"
                          >
                            {{ section.title }}
                          </td>
                        </tr>
                        <tr v-for="row in section.rows" :key="row.key">
                          <td class="px-3 py-2 text-ink-gray-9">
                            {{ row.account_name }}
                          </td>
                          <td
                            v-for="co in consolidado.companies"
                            :key="co.name"
                            class="px-3 py-2 text-right tabular-nums text-ink-gray-7"
                          >
                            {{
                              money(
                                row.by_company?.[co.name] || 0,
                                consolidado.target_currency,
                              )
                            }}
                          </td>
                          <td
                            class="px-3 py-2 text-right tabular-nums"
                            :class="
                              row.elimination
                                ? 'text-ink-amber-7'
                                : 'text-ink-gray-5'
                            "
                          >
                            {{
                              money(
                                row.elimination,
                                consolidado.target_currency,
                              )
                            }}
                          </td>
                          <td
                            class="px-3 py-2 text-right font-medium tabular-nums text-ink-gray-9"
                          >
                            {{ money(row.net, consolidado.target_currency) }}
                          </td>
                        </tr>
                        <tr class="bg-surface-gray-1/40 font-medium">
                          <td class="px-3 py-2 text-ink-gray-9">
                            {{ section.totalLabel }}
                          </td>
                          <td
                            v-for="co in consolidado.companies"
                            :key="co.name"
                            class="px-3 py-2 text-right tabular-nums text-ink-gray-9"
                          >
                            {{
                              money(
                                section.total?.by_company?.[co.name] || 0,
                                consolidado.target_currency,
                              )
                            }}
                          </td>
                          <td
                            class="px-3 py-2 text-right tabular-nums text-ink-gray-7"
                          >
                            {{
                              money(
                                section.total?.elimination,
                                consolidado.target_currency,
                              )
                            }}
                          </td>
                          <td
                            class="px-3 py-2 text-right tabular-nums text-ink-gray-9"
                            :data-testid="'bs-' + section.key + '-net'"
                          >
                            {{
                              money(
                                section.total?.net,
                                consolidado.target_currency,
                              )
                            }}
                          </td>
                        </tr>
                      </template>

                      <tr class="bg-surface-gray-2/70 font-semibold">
                        <td class="px-3 py-2.5 text-ink-gray-9">
                          Pasivo + Capital
                        </td>
                        <td
                          v-for="co in consolidado.companies"
                          :key="co.name"
                          class="px-3 py-2.5 text-right tabular-nums text-ink-gray-9"
                        >
                          {{
                            money(
                              consolidado.balance_sheet?.totals
                                ?.liabilities_and_equity?.by_company?.[
                                co.name
                              ] || 0,
                              consolidado.target_currency,
                            )
                          }}
                        </td>
                        <td
                          class="px-3 py-2.5 text-right tabular-nums text-ink-gray-7"
                        >
                          {{
                            money(
                              consolidado.balance_sheet?.totals
                                ?.liabilities_and_equity?.elimination,
                              consolidado.target_currency,
                            )
                          }}
                        </td>
                        <td
                          class="px-3 py-2.5 text-right tabular-nums text-ink-gray-9"
                          data-testid="bs-liab-eq-net"
                        >
                          {{
                            money(
                              consolidado.balance_sheet?.totals
                                ?.liabilities_and_equity?.net,
                              consolidado.target_currency,
                            )
                          }}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
            <EliminacionesCCPanel
              :companies="selectedCompanies"
              :available-companies="availableCompanies"
              :from-date="fromDate"
              :to-date="toDate"
              :currency="consolidado.target_currency || targetCurrency"
            />
          </template>
        </template>

        <template v-else>
          <section
            class="grid grid-cols-1 gap-3 rounded-7 border border-outline-gray-2 bg-surface-base p-4 sm:grid-cols-3"
            aria-label="Filtros de presupuesto"
          >
            <label
              v-if="(presupuestos?.companies?.length || 0) > 1"
              class="block"
            >
              <span class="mb-1 block text-xs text-ink-gray-6">Empresa</span>
              <select
                v-model="budgetCompany"
                class="form-select block min-h-11 w-full rounded-6 text-sm"
                data-testid="budget-company"
                @change="onBudgetCompanyChange"
              >
                <option
                  v-for="c in presupuestos?.companies || []"
                  :key="c.name"
                  :value="c.name"
                >
                  {{ c.company_name || c.name }}
                </option>
              </select>
            </label>

            <label class="block">
              <span class="mb-1 block text-xs text-ink-gray-6">Año fiscal</span>
              <select
                v-model="budgetFiscalYear"
                class="form-select block min-h-11 w-full rounded-6 text-sm"
                data-testid="budget-fiscal-year"
                @change="loadPresupuestos"
              >
                <option
                  v-for="fy in presupuestos?.fiscal_years || []"
                  :key="fy.name"
                  :value="fy.name"
                >
                  {{ fy.name }}
                </option>
              </select>
            </label>

            <label class="block">
              <span class="mb-1 block text-xs text-ink-gray-6"
                >Sucursal o centro de costos</span
              >
              <select
                v-model="budgetCostCenter"
                class="form-select block min-h-11 w-full rounded-6 text-sm"
                data-testid="budget-cost-center"
                @change="loadPresupuestos"
              >
                <option value="">Todas las sucursales</option>
                <option
                  v-for="cc in presupuestos?.cost_centers || []"
                  :key="cc.name"
                  :value="cc.name"
                >
                  {{ cc.label }}
                </option>
              </select>
            </label>
          </section>

          <EmptyState
            v-if="presupuestosError"
            role="alert"
            state="error"
            title="No pudimos cargar los presupuestos"
            :message="presupuestosError"
            action="Intentar de nuevo"
            @action="loadPresupuestos"
          />
          <EmptyState
            v-else-if="!presupuestos"
            role="status"
            state="loading"
            title="Leyendo presupuestos…"
          />
          <template v-else>
            <KpiGrid aria-label="Resumen de presupuestos">
              <KpiTile
                label="Presupuestado"
                :value="
                  money(
                    presupuestos.summary?.total_budget,
                    presupuestos.currency || tenantCurrency(),
                  )
                "
                data-tile="presupuestado"
              />
              <KpiTile
                label="Ejercido"
                :value="
                  money(
                    presupuestos.summary?.total_actual,
                    presupuestos.currency || tenantCurrency(),
                  )
                "
                :hint="
                  formatPct(presupuestos.summary?.utilization_pct) + ' del plan'
                "
                data-tile="ejercido"
              />
              <KpiTile
                label="Disponible"
                :value="
                  money(
                    presupuestos.summary?.total_available,
                    presupuestos.currency || tenantCurrency(),
                  )
                "
                :tone="
                  (presupuestos.summary?.total_available || 0) < 0
                    ? 'danger'
                    : 'default'
                "
                data-tile="disponible"
              />
              <KpiTile
                label="En alerta"
                :value="String(presupuestos.summary?.counts?.at_risk || 0)"
                :hint="alertHint"
                :tone="
                  (presupuestos.summary?.counts?.excedido || 0) > 0
                    ? 'danger'
                    : (presupuestos.summary?.counts?.alerta || 0) > 0
                      ? 'warning'
                      : 'default'
                "
                data-tile="en-alerta"
              />
            </KpiGrid>

            <EmptyState
              v-if="!presupuestos.rows?.length"
              title="Sin presupuesto definido todavía"
              :message="
                presupuestos.can_edit
                  ? 'Asigna montos anuales por cuenta y sucursal para seguir lo ejercido mes a mes.'
                  : 'El responsable de contabilidad puede definir el presupuesto de este año.'
              "
              :action="presupuestos.can_edit ? 'Definir presupuesto' : ''"
              data-testid="budget-empty"
              @action="openBudgetSheet"
            />

            <ul
              v-else
              class="divide-y divide-outline-gray-1 rounded-7 border border-outline-gray-2 bg-surface-base"
              data-testid="budget-rows"
            >
              <li
                v-for="row in presupuestos.rows"
                :key="rowKey(row)"
                class="space-y-2 px-4 py-3.5"
                :data-budget-row="row.account"
              >
                <div
                  class="flex flex-wrap items-baseline justify-between gap-2"
                >
                  <div class="min-w-0 flex-1">
                    <p class="truncate text-base font-medium text-ink-gray-9">
                      {{ row.account_name }}
                    </p>
                    <p class="text-xs text-ink-gray-7">
                      {{ row.cost_center_name }}
                    </p>
                  </div>
                  <div class="text-right">
                    <p
                      class="text-sm font-medium tabular-nums"
                      :class="
                        row.status === 'excedido'
                          ? 'text-ink-red-7'
                          : 'text-ink-gray-9'
                      "
                    >
                      {{
                        money(
                          row.actual_amount,
                          presupuestos.currency || tenantCurrency(),
                        )
                      }}
                      de
                      {{
                        money(
                          row.budget_amount,
                          presupuestos.currency || tenantCurrency(),
                        )
                      }}
                    </p>
                    <p class="text-xs tabular-nums text-ink-gray-7">
                      {{ formatPct(row.utilization_pct) }} ejercido
                    </p>
                  </div>
                </div>

                <div
                  role="progressbar"
                  :aria-label="row.account_name"
                  :aria-valuenow="
                    Math.min(Math.round(row.utilization_pct), 100)
                  "
                  aria-valuemin="0"
                  aria-valuemax="100"
                  class="flex h-2 w-full overflow-hidden rounded-full bg-surface-gray-2"
                >
                  <span
                    class="h-full rounded-full transition-all"
                    :class="STATUS_BAR[row.status] || STATUS_BAR.en_meta"
                    :style="{
                      width:
                        Math.min(Math.max(row.utilization_pct, 0), 100) + '%',
                    }"
                  />
                </div>

                <div
                  class="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-gray-6"
                >
                  <div class="flex flex-wrap items-center gap-2">
                    <StatusChip
                      :label="STATUS_META[row.status]?.label || 'En meta'"
                      :tone="STATUS_META[row.status]?.tone || 'success'"
                    />
                    <span class="tabular-nums">
                      {{
                        row.available_amount >= 0
                          ? 'Disponible: ' +
                            money(
                              row.available_amount,
                              presupuestos.currency || tenantCurrency(),
                            )
                          : 'Excedido por: ' +
                            money(
                              Math.abs(row.available_amount),
                              presupuestos.currency || tenantCurrency(),
                            )
                      }}
                    </span>
                  </div>
                  <div class="flex items-center gap-3">
                    <button
                      type="button"
                      class="font-medium text-ink-gray-7 underline-offset-2 hover:underline"
                      :data-toggle-months="row.account"
                      @click="toggleExpanded(rowKey(row))"
                    >
                      {{
                        expandedKey === rowKey(row)
                          ? 'Ocultar meses'
                          : 'Ver por mes'
                      }}
                    </button>
                    <button
                      type="button"
                      class="font-medium text-[var(--muelle-accent)] underline-offset-2 hover:underline"
                      :data-drilldown="row.account"
                      @click="openDrilldown(row)"
                    >
                      Ver movimientos
                    </button>
                  </div>
                </div>

                <div
                  v-if="expandedKey === rowKey(row)"
                  class="mt-2 grid grid-cols-2 gap-2 rounded-6 bg-surface-gray-1 p-3 text-xs sm:grid-cols-4 lg:grid-cols-6"
                  data-testid="monthly-breakdown"
                >
                  <div
                    v-for="m in row.months"
                    :key="m.month"
                    class="rounded-5 bg-surface-base p-2"
                  >
                    <p class="font-medium text-ink-gray-9">{{ m.label }}</p>
                    <p class="tabular-nums text-ink-gray-7">
                      Real:
                      {{
                        money(
                          m.actual,
                          presupuestos.currency || tenantCurrency(),
                        )
                      }}
                    </p>
                    <p class="tabular-nums text-ink-gray-5">
                      Plan:
                      {{
                        money(
                          m.budget,
                          presupuestos.currency || tenantCurrency(),
                        )
                      }}
                    </p>
                  </div>
                </div>
              </li>
            </ul>
          </template>
        </template>
      </div>
    </div>

    <BottomSheet
      v-if="sheetMounted"
      v-model:open="sheetOpen"
      title="Definir presupuesto"
      :subtitle="
        'Asigna el monto anual por cuenta para ' + (budgetFiscalYear || '')
      "
      :dismissible="!savingBudget"
    >
      <form
        class="space-y-4 pb-4"
        data-testid="budget-form"
        @submit.prevent="saveBudget"
      >
        <label class="block">
          <span class="mb-1 block text-xs text-ink-gray-6"
            >Sucursal o centro de costos</span
          >
          <select
            v-model="formCostCenter"
            required
            class="form-select block min-h-11 w-full rounded-6 text-sm"
            data-testid="form-cost-center"
          >
            <option value="" disabled>Elige una sucursal</option>
            <option
              v-for="cc in presupuestos?.cost_centers || []"
              :key="cc.name"
              :value="cc.name"
            >
              {{ cc.label }}
            </option>
          </select>
        </label>

        <label class="block">
          <span class="mb-1 block text-xs text-ink-gray-6"
            >Al superar el presupuesto anual</span
          >
          <select
            v-model="formAction"
            class="form-select block min-h-11 w-full rounded-6 text-sm"
            data-testid="form-action"
          >
            <option value="Warn">Avisar</option>
            <option value="Stop">Detener registro</option>
            <option value="Ignore">Solo registrar</option>
          </select>
        </label>

        <div class="space-y-2.5">
          <p class="text-xs font-medium text-ink-gray-7">
            Cuentas y monto anual
          </p>
          <div
            v-for="(line, idx) in formLines"
            :key="line.id"
            class="grid grid-cols-[1fr_7.5rem_auto] items-end gap-2"
            data-testid="form-account-row"
          >
            <label class="block">
              <span class="mb-1 block text-xs text-ink-gray-6">Cuenta</span>
              <select
                v-model="line.account"
                required
                class="form-select block min-h-11 w-full rounded-6 text-sm"
                :data-form-account="idx"
              >
                <option value="" disabled>Elige una cuenta</option>
                <option
                  v-for="acc in presupuestos?.accounts_catalog || []"
                  :key="acc.name"
                  :value="acc.name"
                >
                  {{ acc.label }}
                </option>
              </select>
            </label>
            <label class="block">
              <span class="mb-1 block text-xs text-ink-gray-6">Anual</span>
              <input
                v-model="line.budget_amount"
                type="number"
                min="0"
                step="0.01"
                required
                inputmode="decimal"
                class="form-input block min-h-11 w-full rounded-6 text-sm tabular-nums"
                :data-form-amount="idx"
              />
            </label>
            <button
              type="button"
              class="press flex size-11 items-center justify-center rounded-full text-ink-gray-6 hover:bg-surface-gray-2"
              aria-label="Quitar cuenta"
              :disabled="formLines.length <= 1"
              @click="removeFormLine(line.id)"
            >
              <span class="lucide-trash-2 size-4" aria-hidden="true" />
            </button>
          </div>
          <Button
            type="button"
            label="Agregar cuenta"
            variant="subtle"
            class="min-h-10"
            data-testid="btn-add-account"
            @click="addFormLine()"
          />
        </div>

        <p
          v-if="saveError"
          role="alert"
          class="text-sm text-ink-red-7"
          data-testid="form-error"
        >
          {{ saveError }}
        </p>

        <div class="flex justify-end gap-2 pt-2">
          <Button
            type="button"
            label="Cancelar"
            variant="subtle"
            class="min-h-11"
            @click="sheetOpen = false"
          />
          <Button
            type="submit"
            label="Guardar presupuesto"
            variant="solid"
            class="min-h-11"
            :loading="savingBudget"
            data-testid="btn-save-budget"
          />
        </div>
      </form>
    </BottomSheet>
  </div>
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { call, toast } from 'frappe-ui'
import {
  AppBar,
  BottomSheet,
  Button,
  EmptyState,
  KpiGrid,
  KpiTile,
  Segmented,
  StatusChip,
  Switch,
} from '@/components/ui'
import EliminacionesCCPanel from '@/components/bancos/EliminacionesCCPanel.vue'
import { errorText, money } from '@/components/bancos/bancos'
import { formatNumber, tenantCurrency } from '@/utils/tenantFormat'

const API_BASE = 'doco.workspaces.consolidacion_presupuestos'

const TABS = [
  { value: 'consolidacion', label: 'Consolidación' },
  { value: 'presupuestos', label: 'Presupuesto anual' },
]

const STATUS_META = {
  en_meta: { label: 'En meta', tone: 'success' },
  alerta: { label: 'En alerta', tone: 'warning' },
  excedido: { label: 'Excedido', tone: 'danger' },
}

const STATUS_BAR = {
  en_meta: 'bg-surface-green-7',
  alerta: 'bg-surface-amber-5',
  excedido: 'bg-surface-red-5',
}

const route = useRoute()
const router = useRouter()

const activeTab = computed(() =>
  route.name === 'BancosPresupuestos' || route.path?.endsWith('/presupuestos')
    ? 'presupuestos'
    : 'consolidacion',
)

const loading = ref(false)

const consolidado = ref(null)
const consolidadoError = ref('')
const selectedCompanies = ref([])
const fromDate = ref('')
const toDate = ref('')
const targetCurrency = ref('')
const eliminateIntercompany = ref(true)

const presupuestos = ref(null)
const presupuestosError = ref('')
const budgetCompany = ref('')
const budgetFiscalYear = ref('')
const budgetCostCenter = ref('')
const expandedKey = ref('')

const sheetMounted = ref(false)
const sheetOpen = ref(false)
const savingBudget = ref(false)
const saveError = ref('')
const formCostCenter = ref('')
const formAction = ref('Warn')
const formLines = ref([])
let nextLineId = 1

const availableCompanies = computed(
  () => consolidado.value?.available_companies || [],
)
const availableCurrencies = computed(
  () => consolidado.value?.available_currencies || [],
)
const consolidadoColCount = computed(
  () => (consolidado.value?.companies?.length || 0) + 3,
)
const foreignRates = computed(() =>
  (consolidado.value?.exchange_rates || []).filter(
    (fx) => fx.from_currency && fx.from_currency !== fx.to_currency,
  ),
)
const bsSections = computed(() => {
  const bs = consolidado.value?.balance_sheet
  if (!bs) return []
  return [
    {
      key: 'assets',
      title: 'Activos',
      totalLabel: 'Total activos',
      rows: bs.assets || [],
      total: bs.totals?.assets,
    },
    {
      key: 'liabilities',
      title: 'Pasivos',
      totalLabel: 'Total pasivos',
      rows: bs.liabilities || [],
      total: bs.totals?.liabilities,
    },
    {
      key: 'equity',
      title: 'Capital',
      totalLabel: 'Total capital',
      rows: bs.equity || [],
      total: bs.totals?.equity,
    },
  ]
})

const alertHint = computed(() => {
  const counts = presupuestos.value?.summary?.counts
  if (!counts) return ''
  if (!counts.at_risk) return 'Todas las cuentas en meta'
  const parts = []
  if (counts.alerta) parts.push(`${counts.alerta} cerca del límite`)
  if (counts.excedido) parts.push(`${counts.excedido} excedidas`)
  return parts.join(' · ')
})

function formatPct(value) {
  return `${formatNumber(Number(value) || 0, { maximumFractionDigits: 1 })}%`
}

function formatRate(value) {
  return formatNumber(Number(value) || 1, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  })
}

function rowKey(row) {
  return `${row.cost_center}::${row.account}`
}

function isCompanySelected(name) {
  return selectedCompanies.value.includes(name)
}

function switchTab(tab) {
  const targetName =
    tab === 'presupuestos' ? 'BancosPresupuestos' : 'BancosConsolidacion'
  if (route.name !== targetName) router.push({ name: targetName })
}

let consolidadoSeq = 0
async function loadConsolidado() {
  const mine = ++consolidadoSeq
  loading.value = true
  consolidadoError.value = ''
  try {
    const params = {
      eliminate_intercompany: eliminateIntercompany.value,
    }
    if (selectedCompanies.value.length)
      params.companies = selectedCompanies.value
    if (fromDate.value) params.from_date = fromDate.value
    if (toDate.value) params.to_date = toDate.value
    if (targetCurrency.value) params.target_currency = targetCurrency.value
    const data = await call(`${API_BASE}.consolidado_financiero`, params)
    if (mine !== consolidadoSeq) return
    consolidado.value = data
    if (!selectedCompanies.value.length && data?.companies?.length)
      selectedCompanies.value = data.companies.map((c) => c.name)
    if (!fromDate.value && data?.from_date) fromDate.value = data.from_date
    if (!toDate.value && data?.to_date) toDate.value = data.to_date
    if (!targetCurrency.value && data?.target_currency)
      targetCurrency.value = data.target_currency
  } catch (err) {
    if (mine !== consolidadoSeq) return
    consolidadoError.value = errorText(err)
  } finally {
    if (mine === consolidadoSeq) loading.value = false
  }
}

function toggleCompany(name) {
  const current = selectedCompanies.value
  if (current.includes(name)) {
    if (current.length <= 1) return
    selectedCompanies.value = current.filter((c) => c !== name)
  } else {
    selectedCompanies.value = [...current, name]
  }
  loadConsolidado()
}

function toggleEliminations(next) {
  eliminateIntercompany.value = Boolean(next)
  loadConsolidado()
}

function csvCell(value) {
  const text = String(value ?? '')
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

function buildConsolidadoCsv(data) {
  const cos = data.companies || []
  const header = [
    'Reporte',
    'Sección',
    'Concepto',
    ...cos.map((c) => c.company_name || c.name),
    'Eliminaciones',
    'Total consolidado',
  ]
  const lines = [header.map(csvCell).join(',')]
  const pushRow = (report, section, label, rowObj) => {
    lines.push(
      [
        report,
        section,
        label,
        ...cos.map((c) => rowObj?.by_company?.[c.name] ?? 0),
        rowObj?.elimination ?? 0,
        rowObj?.net ?? 0,
      ]
        .map(csvCell)
        .join(','),
    )
  }
  for (const r of data.pnl?.income || [])
    pushRow('Resultados', 'Ingresos', r.account_name, r)
  pushRow('Resultados', 'Ingresos', 'Total ingresos', data.pnl?.totals?.income)
  for (const r of data.pnl?.expense || [])
    pushRow('Resultados', 'Gastos', r.account_name, r)
  pushRow('Resultados', 'Gastos', 'Total gastos', data.pnl?.totals?.expense)
  pushRow('Resultados', 'Total', 'Utilidad neta', data.pnl?.totals?.net_profit)
  for (const r of data.balance_sheet?.assets || [])
    pushRow('Balance', 'Activos', r.account_name, r)
  pushRow(
    'Balance',
    'Activos',
    'Total activos',
    data.balance_sheet?.totals?.assets,
  )
  for (const r of data.balance_sheet?.liabilities || [])
    pushRow('Balance', 'Pasivos', r.account_name, r)
  pushRow(
    'Balance',
    'Pasivos',
    'Total pasivos',
    data.balance_sheet?.totals?.liabilities,
  )
  for (const r of data.balance_sheet?.equity || [])
    pushRow('Balance', 'Capital', r.account_name, r)
  pushRow(
    'Balance',
    'Capital',
    'Total capital',
    data.balance_sheet?.totals?.equity,
  )
  pushRow(
    'Balance',
    'Total',
    'Pasivo + Capital',
    data.balance_sheet?.totals?.liabilities_and_equity,
  )
  return '\ufeff' + lines.join('\n')
}

function downloadCsv() {
  if (!consolidado.value) return
  const csv = buildConsolidadoCsv(consolidado.value)
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `consolidado-${consolidado.value.from_date || 'periodo'}-${consolidado.value.to_date || 'cierre'}.csv`
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

let presupuestoSeq = 0
async function loadPresupuestos() {
  const mine = ++presupuestoSeq
  loading.value = true
  presupuestosError.value = ''
  try {
    const params = {}
    if (budgetCompany.value) params.company = budgetCompany.value
    if (budgetFiscalYear.value) params.fiscal_year = budgetFiscalYear.value
    if (budgetCostCenter.value) params.cost_center = budgetCostCenter.value
    const data = await call(`${API_BASE}.presupuestos_vs_real`, params)
    if (mine !== presupuestoSeq) return
    presupuestos.value = data
    if (data?.company) budgetCompany.value = data.company
    if (data?.fiscal_year) budgetFiscalYear.value = data.fiscal_year
    budgetCostCenter.value = data?.cost_center || ''
  } catch (err) {
    if (mine !== presupuestoSeq) return
    presupuestosError.value = errorText(err)
  } finally {
    if (mine === presupuestoSeq) loading.value = false
  }
}

function onBudgetCompanyChange() {
  budgetCostCenter.value = ''
  loadPresupuestos()
}

function toggleExpanded(key) {
  expandedKey.value = expandedKey.value === key ? '' : key
}

function openDrilldown(row) {
  const params = row.drilldown?.params || {}
  router.push({
    name: 'CatalogoCuenta',
    params: { cuenta: row.account },
    query: {
      empresa: params.company || budgetCompany.value || '',
      centro: params.cost_center || '',
      desde: params.from_date || '',
      hasta: params.to_date || '',
    },
  })
}

function addFormLine(account = '', budget_amount = '') {
  formLines.value.push({ id: nextLineId++, account, budget_amount })
}

function removeFormLine(id) {
  if (formLines.value.length <= 1) return
  formLines.value = formLines.value.filter((l) => l.id !== id)
}

function openBudgetSheet() {
  saveError.value = ''
  const existing = presupuestos.value?.existing_budget
  formCostCenter.value =
    existing?.cost_center ||
    budgetCostCenter.value ||
    presupuestos.value?.cost_centers?.[0]?.name ||
    ''
  formAction.value = existing?.action_if_annual_budget_exceeded || 'Warn'
  formLines.value = []
  if (existing?.accounts?.length) {
    for (const acc of existing.accounts)
      addFormLine(acc.account, String(acc.budget_amount))
  } else {
    addFormLine(presupuestos.value?.accounts_catalog?.[0]?.name || '', '')
  }
  sheetMounted.value = true
  sheetOpen.value = true
}

function makeRequestId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID()
  return `budget-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

async function saveBudget() {
  savingBudget.value = true
  saveError.value = ''
  try {
    const accounts = formLines.value
      .filter((l) => l.account)
      .map((l) => ({
        account: l.account,
        budget_amount: Number(l.budget_amount || 0),
      }))
    const res = await call(`${API_BASE}.guardar_presupuesto`, {
      company: budgetCompany.value || presupuestos.value?.company,
      fiscal_year: budgetFiscalYear.value || presupuestos.value?.fiscal_year,
      cost_center: formCostCenter.value,
      action_if_annual_budget_exceeded: formAction.value,
      accounts,
      request_id: makeRequestId(),
    })
    if (res?.board) {
      presupuestos.value = res.board
      budgetCostCenter.value = res.board.cost_center || formCostCenter.value
    } else {
      await loadPresupuestos()
    }
    sheetOpen.value = false
    toast?.success?.('Presupuesto guardado')
  } catch (err) {
    saveError.value = errorText(err)
  } finally {
    savingBudget.value = false
  }
}

watch(activeTab, (tab) => {
  if (tab === 'consolidacion' && !consolidado.value) loadConsolidado()
  if (tab === 'presupuestos' && !presupuestos.value) loadPresupuestos()
})

onMounted(() => {
  if (activeTab.value === 'presupuestos') loadPresupuestos()
  else loadConsolidado()
})
</script>
