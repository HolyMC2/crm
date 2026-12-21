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
          @click="refreshAll()"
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
                      <button
                        v-if="week.vencido_cobrar > 0"
                        type="button"
                        class="rounded-4 bg-surface-amber-1 px-1.5 py-0.5 font-medium text-ink-amber-8 hover:bg-surface-amber-2"
                        data-testid="flujo-vencido-cobrar"
                        @click="focusCartera('cxc')"
                      >
                        Vencido cobrar: {{ money(week.vencido_cobrar) }}
                      </button>
                      <button
                        v-if="week.vencido_pagar > 0"
                        type="button"
                        class="rounded-4 bg-surface-red-1 px-1.5 py-0.5 font-medium text-ink-red-8 hover:bg-surface-red-2"
                        data-testid="flujo-vencido-pagar"
                        @click="focusCartera('cxp')"
                      >
                        Vencido pagar: {{ money(week.vencido_pagar) }}
                      </button>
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

          <!-- Seguimiento de cobranza y vencidos (CxC / CxP + niveles de aviso) -->
          <section
            ref="carteraSection"
            class="overflow-hidden rounded-7 border border-outline-gray-2 bg-surface-base"
            aria-label="Seguimiento de cobranza y vencidos"
            data-testid="cobranza-dunning-section"
          >
            <div
              class="flex flex-col gap-3 border-b border-outline-gray-2 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
            >
              <div>
                <h2 class="text-base font-semibold text-ink-gray-9">
                  Seguimiento de cobranza y vencidos
                </h2>
                <p class="text-sm text-ink-gray-7">
                  {{ carteraSummaryLine }}
                </p>
              </div>

              <!-- Selector CxC / CxP -->
              <div
                role="tablist"
                aria-label="Tipo de cartera vencida"
                class="inline-grid grid-cols-2 gap-1 rounded-6 bg-surface-gray-2 p-1"
                data-testid="cobranza-tipo-toggle"
              >
                <button
                  type="button"
                  role="tab"
                  :aria-selected="String(carteraTipo === 'cxc')"
                  class="min-h-9 rounded-5 px-3 py-1 text-xs font-semibold transition-colors"
                  :class="
                    carteraTipo === 'cxc'
                      ? 'bg-surface-base text-ink-gray-9 shadow-sm'
                      : 'text-ink-gray-7 hover:text-ink-gray-9'
                  "
                  data-testid="cobranza-tipo-cxc"
                  @click="setCarteraTipo('cxc')"
                >
                  Por cobrar (CxC)
                </button>
                <button
                  type="button"
                  role="tab"
                  :aria-selected="String(carteraTipo === 'cxp')"
                  class="min-h-9 rounded-5 px-3 py-1 text-xs font-semibold transition-colors"
                  :class="
                    carteraTipo === 'cxp'
                      ? 'bg-surface-base text-ink-gray-9 shadow-sm'
                      : 'text-ink-gray-7 hover:text-ink-gray-9'
                  "
                  data-testid="cobranza-tipo-cxp"
                  @click="setCarteraTipo('cxp')"
                >
                  Por pagar (CxP)
                </button>
              </div>
            </div>

            <!-- Filtros por nivel de aviso: «Todos» siempre primero -->
            <div
              role="group"
              aria-label="Filtrar por nivel de aviso"
              class="flex flex-wrap items-center gap-2 border-b border-outline-gray-2 bg-surface-gray-1 px-4 py-2.5"
              data-testid="cobranza-nivel-chips"
            >
              <button
                v-for="chip in nivelChips"
                :key="chip.value"
                type="button"
                :aria-pressed="String(carteraNivel === chip.value)"
                :data-chip="chip.value"
                class="inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors"
                :class="
                  carteraNivel === chip.value
                    ? 'border-outline-gray-7 bg-surface-gray-7 text-ink-base'
                    : 'border-outline-gray-2 bg-surface-base text-ink-gray-8 hover:bg-surface-gray-2'
                "
                @click="setCarteraNivel(chip.value)"
              >
                <span>{{ chip.label }}</span>
                <span class="tabular-nums opacity-85">{{ chip.count }}</span>
              </button>
            </div>

            <div class="p-4">
              <p
                v-if="carteraError"
                role="alert"
                class="rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-8"
                data-testid="cobranza-error"
              >
                {{ carteraError }}
              </p>

              <div
                v-else-if="carteraLoading && !carteraData"
                role="status"
                aria-label="Cargando cartera vencida…"
                class="space-y-2"
                data-testid="cobranza-loading"
              >
                <div
                  v-for="n in 3"
                  :key="n"
                  class="h-16 animate-pulse rounded-6 bg-surface-gray-2"
                />
              </div>

              <p
                v-else-if="tercerosList.length === 0"
                class="py-6 text-center text-sm text-ink-gray-7"
                data-testid="cobranza-empty"
              >
                No hay facturas vencidas en este nivel de aviso.
              </p>

              <ul v-else class="space-y-3" data-testid="cobranza-terceros-list">
                <li
                  v-for="tercero in tercerosList"
                  :key="`${tercero.party}-${tercero.currency}`"
                  class="overflow-hidden rounded-6 border border-outline-gray-2 bg-surface-base"
                  data-testid="cobranza-tercero-row"
                >
                  <button
                    type="button"
                    class="flex w-full flex-wrap items-center justify-between gap-2 bg-surface-gray-1 px-3.5 py-2.5 text-left transition-colors hover:bg-surface-gray-2"
                    :data-testid="`cobranza-open-tercero-${tercero.party}`"
                    @click="openDrawer(tercero, null)"
                  >
                    <div class="min-w-0 flex-1">
                      <div class="flex flex-wrap items-center gap-2">
                        <span
                          class="truncate text-sm font-semibold text-ink-gray-9"
                        >
                          {{ tercero.party_name }}
                        </span>
                        <span
                          class="inline-flex rounded-4 px-2 py-0.5 text-xs font-medium"
                          :class="nivelBadgeClass(tercero.nivel)"
                        >
                          {{ tercero.nivel_short || tercero.nivel_label }}
                        </span>
                      </div>
                      <p class="mt-0.5 text-xs text-ink-gray-7">
                        {{ tercero.invoice_count }}
                        {{
                          tercero.invoice_count === 1
                            ? 'factura vencida'
                            : 'facturas vencidas'
                        }}
                        · Máximo {{ tercero.max_days_overdue }}d de atraso
                        <template v-if="tercero.last_reminder">
                          · Último aviso:
                          {{ formatDateShort(tercero.last_reminder.at) }}
                        </template>
                      </p>
                    </div>
                    <div class="text-right">
                      <span
                        class="block text-sm font-semibold tabular-nums text-ink-gray-9"
                      >
                        {{
                          formatCurrency(
                            tercero.total_overdue,
                            tercero.currency,
                          )
                        }}
                      </span>
                      <span class="block text-xs font-medium text-ink-gray-7">
                        Gestionar
                      </span>
                    </div>
                  </button>

                  <ul class="divide-y divide-outline-gray-1">
                    <li
                      v-for="inv in tercero.facturas"
                      :key="inv.name"
                      data-testid="cobranza-factura-row"
                    >
                      <button
                        type="button"
                        class="flex w-full items-center justify-between gap-2 px-3.5 py-2 text-left text-xs transition-colors hover:bg-surface-gray-1"
                        :data-testid="`cobranza-open-factura-${inv.name}`"
                        @click="openDrawer(tercero, inv)"
                      >
                        <div class="min-w-0">
                          <span class="font-medium text-ink-gray-9">
                            {{ inv.name }}
                          </span>
                          <span class="ml-2 text-ink-gray-7">
                            Venció {{ formatDateShort(inv.due_date) }} ({{
                              inv.days_overdue
                            }}d)
                          </span>
                        </div>
                        <span
                          class="flex-none font-semibold tabular-nums text-ink-gray-9"
                        >
                          {{
                            formatCurrency(inv.outstanding_amount, inv.currency)
                          }}
                        </span>
                      </button>
                    </li>
                  </ul>
                </li>
              </ul>
            </div>
          </section>
        </template>
      </div>
    </div>

    <CobranzaDunningDrawer
      :open="drawerOpen"
      :company="activeCompany"
      :tipo="carteraTipo"
      :tercero="selectedTercero"
      :initial-invoice="selectedInvoice"
      :modos-pago="carteraData?.modos_pago || []"
      :can-create-payment="Boolean(carteraData?.permisos?.crear_pago ?? true)"
      @update:open="(val) => (drawerOpen = val)"
      @reminder-logged="loadCartera()"
      @payment-created="onPaymentCreated"
    />
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { call } from 'frappe-ui'
import { AppBar, EmptyState, KpiGrid, KpiTile } from '@/components/ui'
import CobranzaDunningDrawer from '@/components/bancos/CobranzaDunningDrawer.vue'
import {
  formatCurrency,
  formatCurrencyCompact,
  formatLocaleDate,
  tenantCurrency,
} from '@/utils/tenantFormat'
import { errorText } from '@/utils/errorText'

const ENDPOINT = 'doco.workspaces.flujo_13_semanas.obtener_flujo_13_semanas'
const CARTERA_ENDPOINT =
  'doco.workspaces.cobranza_dunning.resumen_cartera_dunning'
const FALLBACK_ERROR = 'No pudimos cargar el pronóstico de flujo a 13 semanas.'
const CARTERA_FALLBACK_ERROR =
  'No pudimos cargar el seguimiento de cobranza y vencidos.'

const route = useRoute()
const router = useRouter()

const data = ref(null)
const loading = ref(false)
const error = ref('')
const bufferInput = ref('0')

const carteraSection = ref(null)
const carteraData = ref(null)
const carteraLoading = ref(false)
const carteraError = ref('')
const carteraTipo = ref('cxc')
const carteraNivel = ref('todos')

const drawerOpen = ref(false)
const selectedTercero = ref(null)
const selectedInvoice = ref(null)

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

const tercerosList = computed(() => carteraData.value?.terceros || [])

const nivelChips = computed(() => {
  const niveles = carteraData.value?.niveles || []
  const byKey = Object.fromEntries(niveles.map((item) => [item.key, item]))
  const totalCount = Number(carteraData.value?.resumen?.total_facturas || 0)
  return [
    { value: 'todos', label: 'Todos', count: totalCount },
    {
      value: 'nivel_1',
      label: byKey.nivel_1?.short_label || 'Aviso 7d',
      count: Number(byKey.nivel_1?.count || 0),
    },
    {
      value: 'nivel_2',
      label: byKey.nivel_2?.short_label || 'Recordatorio 15d',
      count: Number(byKey.nivel_2?.count || 0),
    },
    {
      value: 'nivel_3',
      label: byKey.nivel_3?.short_label || 'Formal 30d',
      count: Number(byKey.nivel_3?.count || 0),
    },
    {
      value: 'nivel_4',
      label: byKey.nivel_4?.short_label || 'Crítico 60d+',
      count: Number(byKey.nivel_4?.count || 0),
    },
  ]
})

const carteraSummaryLine = computed(() => {
  const resumen = carteraData.value?.resumen
  if (!resumen) {
    return carteraTipo.value === 'cxp'
      ? 'Revisa facturas de proveedores vencidas y prepara borradores de pago.'
      : 'Revisa clientes con saldo vencido, prepara recordatorios y aplica cobros.'
  }
  const count = Number(resumen.total_facturas || 0)
  if (!count) {
    return carteraTipo.value === 'cxp'
      ? 'Sin facturas de compra vencidas.'
      : 'Sin facturas de venta vencidas.'
  }
  const byCurrency = resumen.totales_por_moneda || {}
  const moneyParts = Object.entries(byCurrency).map(([cur, amt]) =>
    formatCurrency(amt, cur),
  )
  const totalsText = moneyParts.length
    ? moneyParts.join(' · ')
    : money(resumen.total_vencido || 0)
  return `${count} ${count === 1 ? 'factura vencida' : 'facturas vencidas'} · ${totalsText}`
})

function nivelBadgeClass(nivel) {
  if (nivel === 'nivel_4') return 'bg-surface-red-2 text-ink-red-8'
  if (nivel === 'nivel_3') return 'bg-surface-red-1 text-ink-red-8'
  if (nivel === 'nivel_2') return 'bg-surface-amber-1 text-ink-amber-8'
  return 'bg-surface-blue-1 text-ink-blue-7'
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

function setCarteraTipo(nextTipo) {
  if (carteraTipo.value === nextTipo) return
  carteraTipo.value = nextTipo
  carteraNivel.value = 'todos'
  loadCartera()
}

function setCarteraNivel(nextNivel) {
  if (carteraNivel.value === nextNivel) return
  carteraNivel.value = nextNivel
  loadCartera()
}

function focusCartera(nextTipo) {
  if (carteraTipo.value !== nextTipo) {
    carteraTipo.value = nextTipo
    carteraNivel.value = 'todos'
    loadCartera()
  }
  carteraSection.value?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
}

function openDrawer(tercero, invoice) {
  selectedTercero.value = tercero
  selectedInvoice.value = invoice
  drawerOpen.value = true
}

function refreshAll() {
  load()
  loadCartera()
}

function onPaymentCreated() {
  loadCartera()
}

let carteraSeq = 0
async function loadCartera() {
  const mine = ++carteraSeq
  carteraLoading.value = true
  carteraError.value = ''
  try {
    const params = {
      tipo: carteraTipo.value,
      nivel: carteraNivel.value,
    }
    if (route.query.empresa) params.company = String(route.query.empresa)
    const result = await call(CARTERA_ENDPOINT, params)
    if (mine === carteraSeq) {
      carteraData.value = result
      if (drawerOpen.value && selectedTercero.value) {
        const updated = (result?.terceros || []).find(
          (t) =>
            t.party === selectedTercero.value.party &&
            t.currency === selectedTercero.value.currency,
        )
        if (updated) selectedTercero.value = updated
      }
    }
  } catch (err) {
    if (mine === carteraSeq) {
      carteraError.value = errorText(err, CARTERA_FALLBACK_ERROR)
    }
  } finally {
    if (mine === carteraSeq) carteraLoading.value = false
  }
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
    refreshAll()
  },
  { immediate: true },
)
</script>
