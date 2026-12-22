<template>
  <div
    class="relative flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-surface-base"
    data-testid="ventas-precios"
  >
    <AppBar
      title="Precios y ciclo de venta"
      context="Ventas"
      :back="{ name: 'Ventas' }"
      back-label="Volver a Ventas"
      :scopes="companyScopes"
      :scope="activeCompany"
      scope-title="Empresa"
      :loading="loading && (!!pricingData || !!timelineData)"
      @update:scope="setCompany"
    >
      <template #actions>
        <Button
          v-if="canCreateRule && activeTab === 'precios'"
          variant="solid"
          size="sm"
          icon-left="lucide-plus"
          label="Nueva regla"
          data-testid="precios-new-rule"
          @click="openRuleSheet"
        />
        <button
          type="button"
          class="press flex size-11 flex-none items-center justify-center rounded-full text-ink-gray-7 active:bg-surface-gray-2 [@media(hover:hover)]:hover:bg-surface-gray-2"
          aria-label="Actualizar"
          title="Actualizar"
          data-testid="precios-refresh"
          @click="refreshActiveTab"
        >
          <span class="lucide-refresh-cw size-5" aria-hidden="true" />
        </button>
      </template>
    </AppBar>

    <div class="min-h-0 flex-1 overflow-y-auto pb-24 lg:pb-12">
      <div class="mx-auto w-full max-w-5xl space-y-4 px-4 pt-3 sm:px-6">
        <Segmented
          :model-value="activeTab"
          :options="TAB_OPTIONS"
          label="Vista de precios y ciclo de venta"
          data-testid="precios-tabs"
          @update:model-value="setActiveTab"
        />

        <p
          v-if="notice"
          role="status"
          class="rounded-6 bg-surface-green-2 px-4 py-3 text-sm font-medium text-ink-green-8"
          data-testid="precios-notice"
        >
          {{ notice }}
        </p>

        <EmptyState
          v-if="error"
          role="alert"
          state="error"
          title="No pudimos cargar la información"
          :message="error"
          action="Reintentar"
          @action="refreshActiveTab"
        />

        <template v-else-if="activeTab === 'precios'">
          <div
            v-if="loading && !pricingData"
            role="status"
            aria-label="Cargando listas y reglas de precio…"
            class="space-y-3"
            data-testid="precios-loading"
          >
            <div class="grid grid-cols-2 gap-2 md:grid-cols-4">
              <div
                v-for="n in 4"
                :key="n"
                class="h-24 animate-pulse rounded-7 bg-surface-gray-2"
              />
            </div>
            <div class="h-36 animate-pulse rounded-7 bg-surface-gray-2" />
          </div>

          <template v-else-if="pricingData">
            <KpiGrid data-testid="precios-kpis">
              <KpiTile
                label="Listas activas"
                :value="String(pricingKpis.active_price_lists || 0)"
                :hint="`${pricingKpis.total_item_prices || 0} precios registrados`"
                tone="neutral"
              />
              <KpiTile
                label="Reglas activas"
                :value="String(pricingKpis.active_rules || 0)"
                hint="Descuentos por volumen y cliente"
                tone="success"
              />
              <KpiTile
                label="Borradores"
                :value="String(pricingKpis.draft_rules || 0)"
                hint="Pendientes de revisión"
                tone="neutral"
              />
              <KpiTile
                v-if="pricingKpis.below_cost_items != null"
                label="Bajo costo"
                :value="String(pricingKpis.below_cost_items || 0)"
                :hint="
                  pricingKpis.below_cost_items > 0
                    ? 'Requieren ajuste de precio'
                    : 'Todos con margen positivo'
                "
                :tone="pricingKpis.below_cost_items > 0 ? 'danger' : 'success'"
              />
            </KpiGrid>

            <section
              class="space-y-4 rounded-7 bg-surface-gray-1 p-4"
              data-testid="price-simulator"
            >
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 class="text-base font-semibold text-ink-gray-9">
                    Simulador de precio y margen
                  </h2>
                  <p class="text-sm text-ink-gray-7">
                    Calcula el precio final con descuentos por cantidad o
                    cliente y revisa tu margen real.
                  </p>
                </div>
              </div>

              <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
                <div class="space-y-1">
                  <label
                    for="sim-item"
                    class="block text-sm font-medium text-ink-gray-9"
                  >
                    Producto
                  </label>
                  <select
                    v-if="catalogItems.length"
                    id="sim-item"
                    v-model="simForm.item_code"
                    class="min-h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-3 py-2 text-sm text-ink-gray-9"
                    data-testid="sim-item"
                  >
                    <option value="">Selecciona producto…</option>
                    <option
                      v-for="item in catalogItems"
                      :key="item.item_code"
                      :value="item.item_code"
                    >
                      {{ item.item_name }} ({{ item.item_code }})
                    </option>
                  </select>
                  <input
                    v-else
                    id="sim-item"
                    v-model="simForm.item_code"
                    type="text"
                    placeholder="Código de producto"
                    class="min-h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-3 py-2 text-sm text-ink-gray-9"
                    data-testid="sim-item"
                  />
                </div>

                <div class="space-y-1">
                  <label
                    for="sim-qty"
                    class="block text-sm font-medium text-ink-gray-9"
                  >
                    Cantidad
                  </label>
                  <input
                    id="sim-qty"
                    v-model="simForm.qty"
                    type="number"
                    min="1"
                    step="1"
                    class="min-h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-3 py-2 text-sm text-ink-gray-9"
                    data-testid="sim-qty"
                  />
                </div>

                <div class="space-y-1">
                  <label
                    for="sim-customer"
                    class="block text-sm font-medium text-ink-gray-9"
                  >
                    Cliente
                  </label>
                  <select
                    id="sim-customer"
                    v-model="simForm.customer"
                    class="min-h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-3 py-2 text-sm text-ink-gray-9"
                    data-testid="sim-customer"
                  >
                    <option value="">Público general</option>
                    <option
                      v-for="c in customers"
                      :key="c.name"
                      :value="c.name"
                    >
                      {{ c.customer_name }}
                    </option>
                  </select>
                </div>

                <div class="space-y-1">
                  <label
                    for="sim-list"
                    class="block text-sm font-medium text-ink-gray-9"
                  >
                    Lista de precios
                  </label>
                  <select
                    id="sim-list"
                    v-model="simForm.price_list"
                    class="min-h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-3 py-2 text-sm text-ink-gray-9"
                    data-testid="sim-price-list"
                  >
                    <option value="">Automática</option>
                    <option
                      v-for="pl in priceLists"
                      :key="pl.name"
                      :value="pl.name"
                    >
                      {{ pl.price_list_name }}
                    </option>
                  </select>
                </div>

                <div class="flex items-end">
                  <Button
                    variant="solid"
                    label="Calcular precio"
                    class="w-full"
                    :loading="simState.busy"
                    :disabled="simState.busy || !simForm.item_code"
                    data-testid="sim-run"
                    @click="runSimulation"
                  />
                </div>
              </div>

              <p
                v-if="simState.error"
                role="alert"
                class="rounded-6 bg-surface-red-1 px-3 py-2 text-sm text-ink-red-7"
                data-testid="sim-error"
              >
                {{ simState.error }}
              </p>

              <div
                v-if="simState.result"
                class="space-y-3 rounded-6 border border-outline-gray-2 bg-surface-base p-4"
                data-testid="sim-result"
              >
                <div
                  v-if="simState.result.below_cost"
                  role="alert"
                  class="rounded-6 bg-surface-red-1 px-3 py-2 text-sm font-semibold text-ink-red-7"
                  data-testid="sim-below-cost-alert"
                >
                  ¡Atención! {{ simState.result.margin_warning }}
                </div>
                <div
                  v-else-if="simState.result.margin_warning"
                  role="status"
                  class="rounded-6 bg-surface-amber-1 px-3 py-2 text-sm font-medium text-ink-amber-8"
                  data-testid="sim-low-margin-alert"
                >
                  {{ simState.result.margin_warning }}
                </div>

                <div class="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div>
                    <p class="text-sm text-ink-gray-7">Precio lista</p>
                    <p class="num text-base font-semibold text-ink-gray-9">
                      {{
                        money(
                          simState.result.base_unit_price,
                          simState.result.currency,
                        )
                      }}
                    </p>
                  </div>
                  <div>
                    <p class="text-sm text-ink-gray-7">Precio final unitario</p>
                    <p
                      class="num text-base font-semibold text-ink-gray-9"
                      data-testid="sim-final-unit"
                    >
                      {{
                        money(
                          simState.result.final_unit_price,
                          simState.result.currency,
                        )
                      }}
                    </p>
                  </div>
                  <div>
                    <p class="text-sm text-ink-gray-7">
                      Total ({{ formatQty(simState.result.qty) }} u.)
                    </p>
                    <p
                      class="num text-base font-semibold text-ink-gray-9"
                      data-testid="sim-total"
                    >
                      {{
                        money(simState.result.total, simState.result.currency)
                      }}
                    </p>
                  </div>
                  <div v-if="simState.result.gross_margin_pct != null">
                    <p class="text-sm text-ink-gray-7">Margen bruto</p>
                    <p
                      class="num text-base font-semibold"
                      :class="
                        simState.result.below_cost
                          ? 'text-ink-red-7'
                          : 'text-ink-green-8'
                      "
                      data-testid="sim-margin"
                    >
                      {{ formatPct(simState.result.gross_margin_pct) }}
                    </p>
                  </div>
                </div>

                <p class="text-sm text-ink-gray-7">
                  Descuento aplicado:
                  <strong class="font-medium text-ink-gray-9">
                    {{ formatPct(simState.result.discount_pct) }}
                  </strong>
                  <span v-if="simState.result.applied_rule">
                    · Regla: {{ simState.result.applied_rule.title }}
                  </span>
                  <span v-else>· Sin regla de descuento aplicable</span>
                  <template v-if="simState.result.valuation_rate != null">
                    · Costo unitario:
                    {{
                      money(
                        simState.result.valuation_rate,
                        simState.result.currency,
                      )
                    }}
                  </template>
                </p>
              </div>
            </section>

            <section class="space-y-3" data-testid="pricing-rules-section">
              <div
                class="flex flex-col gap-3 md:flex-row md:items-center md:justify-between"
              >
                <div class="-mx-4 md:mx-0">
                  <FilterChips
                    :model-value="ruleFilter"
                    :chips="ruleFilterChips"
                    :deselectable="false"
                    label="Estado de reglas de descuento"
                    @update:model-value="(val) => val && (ruleFilter = val)"
                  />
                </div>

                <div class="relative w-full md:w-72">
                  <label class="sr-only" for="precios-search">
                    Buscar regla o producto
                  </label>
                  <span
                    class="lucide-search pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-gray-6"
                    aria-hidden="true"
                  />
                  <input
                    id="precios-search"
                    v-model="searchQuery"
                    type="search"
                    placeholder="Buscar regla, cliente o producto…"
                    class="min-h-10 w-full rounded-6 border border-outline-gray-2 bg-surface-gray-1 py-2 pl-9 pr-3 text-sm text-ink-gray-9 placeholder:text-ink-gray-6 focus:border-outline-gray-4 focus:outline-none"
                    data-testid="precios-search"
                  />
                </div>
              </div>

              <h2 class="text-base font-semibold text-ink-gray-9">
                Reglas de descuento por volumen y cliente
              </h2>

              <EmptyState
                v-if="!filteredRules.length"
                title="Sin reglas de descuento en esta vista"
                message="Crea una regla borrador para configurar precios por volumen o descuentos para grupos de clientes."
                :action="canCreateRule ? 'Nueva regla' : ''"
                @action="openRuleSheet"
              />

              <ul
                v-else
                class="grid grid-cols-1 gap-3 md:grid-cols-2"
                data-testid="pricing-rules-list"
              >
                <li
                  v-for="rule in filteredRules"
                  :key="rule.name"
                  class="space-y-2 rounded-7 bg-surface-gray-1 p-4"
                  :data-rule="rule.name"
                >
                  <div class="flex items-start justify-between gap-2">
                    <div class="min-w-0 flex-1">
                      <h3
                        class="truncate text-base font-semibold text-ink-gray-9"
                      >
                        {{ rule.title }}
                      </h3>
                      <p class="truncate text-sm text-ink-gray-7">
                        {{ rule.apply_on_label }}:
                        {{ rule.item_or_group || 'Sin asignar' }}
                      </p>
                    </div>
                    <StatusChip
                      :label="rule.status_label"
                      :tone="ruleToneFor(rule.status_key)"
                    />
                  </div>

                  <div
                    class="flex flex-wrap items-center gap-2 text-sm text-ink-gray-8"
                  >
                    <span
                      class="rounded-full bg-surface-gray-2 px-2.5 py-0.5 font-semibold text-ink-gray-9"
                    >
                      {{ formatPct(rule.discount_percentage) }} desc.
                    </span>
                    <span class="text-ink-gray-7">
                      {{ qtyRangeLabel(rule) }}
                    </span>
                  </div>

                  <p class="text-sm text-ink-gray-7">
                    <span v-if="rule.customer"
                      >Cliente: {{ rule.customer }}</span
                    >
                    <span v-else-if="rule.customer_group">
                      Grupo: {{ rule.customer_group }}
                    </span>
                    <span v-else>Todos los clientes</span>
                    <span v-if="rule.valid_from || rule.valid_upto">
                      · Vigencia: {{ formatDate(rule.valid_from) }} a
                      {{ formatDate(rule.valid_upto) }}
                    </span>
                  </p>
                </li>
              </ul>
            </section>

            <section class="space-y-3" data-testid="item-prices-section">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <h2 class="text-base font-semibold text-ink-gray-9">
                  Listas de precios y márgenes
                </h2>
              </div>

              <div v-if="priceLists.length" class="-mx-4 md:mx-0">
                <FilterChips
                  :model-value="selectedPriceList"
                  :chips="priceListChips"
                  :deselectable="false"
                  label="Filtrar por lista de precios"
                  @update:model-value="
                    (val) => val && (selectedPriceList = val)
                  "
                />
              </div>

              <EmptyState
                v-if="!filteredItemPrices.length"
                title="Sin precios registrados"
                message="No encontramos precios de venta para el filtro actual."
              />

              <ul v-else class="space-y-2" data-testid="item-prices-list">
                <li
                  v-for="ip in filteredItemPrices"
                  :key="ip.name"
                  class="flex flex-col gap-2 rounded-7 bg-surface-gray-1 p-4 sm:flex-row sm:items-center sm:justify-between"
                  :data-item-price="ip.item_code"
                >
                  <div class="min-w-0 flex-1">
                    <div class="flex flex-wrap items-center gap-2">
                      <h3
                        class="truncate text-base font-semibold text-ink-gray-9"
                      >
                        {{ ip.item_name }}
                      </h3>
                      <StatusChip
                        v-if="ip.below_cost"
                        label="Bajo costo"
                        tone="danger"
                      />
                      <StatusChip
                        v-else-if="ip.low_margin"
                        label="Margen bajo"
                        tone="warning"
                      />
                    </div>
                    <p class="text-sm text-ink-gray-7">
                      {{ ip.item_code }} · {{ ip.price_list }}
                    </p>
                  </div>

                  <div class="flex flex-wrap items-center gap-4 text-sm">
                    <div>
                      <p class="text-ink-gray-7">Lista</p>
                      <p class="num font-semibold text-ink-gray-9">
                        {{ money(ip.price_list_rate, ip.currency) }}
                      </p>
                    </div>
                    <div v-if="ip.valuation_rate != null">
                      <p class="text-ink-gray-7">Costo</p>
                      <p class="num font-medium text-ink-gray-8">
                        {{ money(ip.valuation_rate, ip.currency) }}
                      </p>
                    </div>
                    <div v-if="ip.margin_pct != null">
                      <p class="text-ink-gray-7">Margen</p>
                      <p
                        class="num font-semibold"
                        :class="
                          ip.below_cost ? 'text-ink-red-7' : 'text-ink-green-8'
                        "
                      >
                        {{ formatPct(ip.margin_pct) }}
                      </p>
                    </div>
                  </div>
                </li>
              </ul>
            </section>
          </template>
        </template>

        <template v-else>
          <div
            v-if="loading && !timelineData"
            role="status"
            aria-label="Cargando ciclo de venta…"
            class="space-y-3"
            data-testid="ciclo-loading"
          >
            <div class="grid grid-cols-2 gap-2 md:grid-cols-4">
              <div
                v-for="n in 4"
                :key="n"
                class="h-24 animate-pulse rounded-7 bg-surface-gray-2"
              />
            </div>
            <div class="h-44 animate-pulse rounded-7 bg-surface-gray-2" />
          </div>

          <template v-else-if="timelineData">
            <KpiGrid data-testid="ciclo-kpis">
              <KpiTile
                label="Operaciones"
                :value="String(timelineSummary.total_chains || 0)"
                :hint="`${timelineSummary.complete_chains || 0} cerradas de punta a punta`"
                tone="neutral"
              />
              <KpiTile
                label="Con pendientes"
                :value="String(timelineSummary.with_gaps || 0)"
                :hint="`${timelineSummary.pending_delivery_count || 0} por entregar · ${timelineSummary.pending_billing_count || 0} por facturar`"
                :tone="timelineSummary.with_gaps > 0 ? 'warning' : 'success'"
              />
              <KpiTile
                label="Monto pedido"
                :value="
                  money(timelineSummary.total_ordered_amount, timelineCurrency)
                "
                hint="Pedidos y cotizaciones recientes"
                tone="neutral"
              />
              <KpiTile
                label="Cobrado"
                :value="
                  money(
                    timelineSummary.total_collected_amount,
                    timelineCurrency,
                  )
                "
                :hint="`${timelineSummary.pending_payment_count || 0} facturas por cobrar`"
                tone="success"
              />
            </KpiGrid>

            <div
              class="flex flex-col gap-3 md:flex-row md:items-center md:justify-between"
            >
              <div class="-mx-4 md:mx-0">
                <FilterChips
                  :model-value="chainFilter"
                  :chips="chainFilterChips"
                  :deselectable="false"
                  label="Filtrar operaciones del ciclo de venta"
                  @update:model-value="(val) => val && (chainFilter = val)"
                />
              </div>

              <div class="relative w-full md:w-72">
                <label class="sr-only" for="ciclo-search">
                  Buscar cliente o folio
                </label>
                <span
                  class="lucide-search pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-gray-6"
                  aria-hidden="true"
                />
                <input
                  id="ciclo-search"
                  v-model="chainSearch"
                  type="search"
                  placeholder="Buscar cliente o folio…"
                  class="min-h-10 w-full rounded-6 border border-outline-gray-2 bg-surface-gray-1 py-2 pl-9 pr-3 text-sm text-ink-gray-9 placeholder:text-ink-gray-6 focus:border-outline-gray-4 focus:outline-none"
                  data-testid="ciclo-search"
                />
              </div>
            </div>

            <EmptyState
              v-if="!filteredChains.length"
              title="Sin operaciones en esta vista"
              message="Cuando registres cotizaciones o pedidos de venta verás aquí su avance completo hasta el cobro."
            />

            <ul v-else class="space-y-4" data-testid="ciclo-list">
              <li
                v-for="chain in filteredChains"
                :key="`${chain.reference_doctype}-${chain.reference_name}`"
                class="space-y-4 rounded-7 bg-surface-gray-1 p-4"
                :data-chain="chain.reference_name"
              >
                <div class="flex flex-wrap items-start justify-between gap-2">
                  <div class="min-w-0 flex-1">
                    <div class="flex flex-wrap items-center gap-2">
                      <h2
                        class="truncate text-base font-semibold text-ink-gray-9"
                      >
                        {{ chain.customer_name || chain.customer || 'Cliente' }}
                      </h2>
                      <StatusChip
                        :label="
                          chain.is_complete
                            ? 'Ciclo completo'
                            : 'En seguimiento'
                        "
                        :tone="chain.is_complete ? 'success' : 'warning'"
                      />
                    </div>
                    <p class="text-sm text-ink-gray-7">
                      {{ chain.reference_name }} ·
                      {{ formatDate(chain.date) }} ·
                      <strong class="num font-semibold text-ink-gray-9">
                        {{ money(chain.order_amount, chain.currency) }}
                      </strong>
                    </p>
                  </div>

                  <div class="flex flex-wrap items-center gap-2">
                    <span
                      v-if="chain.next_action_label"
                      class="rounded-full bg-surface-amber-1 px-3 py-1 text-xs font-semibold text-ink-amber-8"
                      data-testid="chain-next-action"
                    >
                      Siguiente paso: {{ chain.next_action_label }}
                    </span>
                    <Button
                      variant="subtle"
                      size="sm"
                      label="Ver detalle"
                      :data-chain-detail="chain.reference_name"
                      @click="openChainDetail(chain)"
                    />
                  </div>
                </div>

                <div
                  class="grid grid-cols-1 gap-2 sm:grid-cols-5"
                  data-testid="chain-stages"
                >
                  <div
                    v-for="stage in chain.stages"
                    :key="stage.key"
                    class="space-y-1 rounded-6 border border-outline-gray-2 bg-surface-base p-3"
                    :data-stage="stage.key"
                  >
                    <div class="flex items-center justify-between gap-1">
                      <span class="text-sm font-semibold text-ink-gray-9">
                        {{ stage.label }}
                      </span>
                      <StatusChip
                        :label="stageStatusLabel(stage.status)"
                        :tone="stageToneFor(stage.status)"
                      />
                    </div>
                    <p class="truncate text-sm text-ink-gray-7">
                      {{
                        stage.reference ||
                        (stage.direct_order ? 'Pedido directo' : 'Pendiente')
                      }}
                    </p>
                    <p class="num text-sm font-medium text-ink-gray-9">
                      {{ money(stage.amount, chain.currency) }}
                    </p>
                    <p class="text-xs font-medium text-ink-gray-7">
                      {{ stage.date ? formatDate(stage.date) : 'Sin fecha' }}
                    </p>
                  </div>
                </div>

                <div
                  class="flex flex-wrap items-center gap-4 text-sm text-ink-gray-7"
                >
                  <span>
                    Entregado:
                    <strong class="num font-semibold text-ink-gray-9">
                      {{ formatPct(chain.pct_delivered) }}
                    </strong>
                  </span>
                  <span>
                    Facturado:
                    <strong class="num font-semibold text-ink-gray-9">
                      {{ formatPct(chain.pct_billed) }}
                    </strong>
                  </span>
                  <span>
                    Cobrado:
                    <strong class="num font-semibold text-ink-gray-9">
                      {{ formatPct(chain.pct_paid) }}
                    </strong>
                  </span>
                </div>

                <ul
                  v-if="chain.gaps && chain.gaps.length"
                  class="space-y-1 rounded-6 bg-surface-amber-1 px-3 py-2 text-sm text-ink-amber-8"
                  data-testid="chain-gaps"
                >
                  <li v-for="(gap, idx) in chain.gaps" :key="idx">
                    • {{ gap }}
                  </li>
                </ul>
              </li>
            </ul>
          </template>
        </template>
      </div>
    </div>

    <BottomSheet
      :open="ruleSheet.open"
      title="Nueva regla de descuento (borrador)"
      subtitle="Se guarda desactivada para revisión antes de aplicarse en ventas"
      @update:open="(v) => (ruleSheet.open = v)"
    >
      <div class="space-y-4">
        <div class="space-y-1">
          <label
            for="regla-titulo"
            class="block text-sm font-medium text-ink-gray-9"
          >
            Nombre de la regla
          </label>
          <input
            id="regla-titulo"
            v-model="ruleForm.titulo"
            type="text"
            placeholder="Ej. Descuento mayoreo 10+"
            class="min-h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-gray-1 px-3 py-2 text-sm text-ink-gray-9"
            data-testid="rule-title"
          />
        </div>

        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div class="space-y-1">
            <label
              for="regla-apply-on"
              class="block text-sm font-medium text-ink-gray-9"
            >
              Aplica sobre
            </label>
            <select
              id="regla-apply-on"
              v-model="ruleForm.apply_on"
              class="min-h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-gray-1 px-3 py-2 text-sm text-ink-gray-9"
              data-testid="rule-apply-on"
            >
              <option value="Item Code">Producto</option>
              <option value="Item Group">Grupo de productos</option>
              <option value="Brand">Marca</option>
              <option value="Transaction">Toda la venta</option>
            </select>
          </div>

          <div v-if="ruleForm.apply_on !== 'Transaction'" class="space-y-1">
            <label
              for="regla-target"
              class="block text-sm font-medium text-ink-gray-9"
            >
              Producto, grupo o marca
            </label>
            <input
              id="regla-target"
              v-model="ruleForm.item_or_group"
              type="text"
              placeholder="Ej. CAFE-1KG o Bebidas"
              class="min-h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-gray-1 px-3 py-2 text-sm text-ink-gray-9"
              data-testid="rule-target"
            />
          </div>
        </div>

        <div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div class="space-y-1">
            <label
              for="regla-descuento"
              class="block text-sm font-medium text-ink-gray-9"
            >
              Descuento (%)
            </label>
            <input
              id="regla-descuento"
              v-model="ruleForm.discount_pct"
              type="number"
              min="0.1"
              max="95"
              step="0.5"
              class="min-h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-gray-1 px-3 py-2 text-sm text-ink-gray-9"
              data-testid="rule-discount"
            />
          </div>
          <div class="space-y-1">
            <label
              for="regla-min-qty"
              class="block text-sm font-medium text-ink-gray-9"
            >
              Cantidad mínima
            </label>
            <input
              id="regla-min-qty"
              v-model="ruleForm.min_qty"
              type="number"
              min="0"
              step="1"
              class="min-h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-gray-1 px-3 py-2 text-sm text-ink-gray-9"
              data-testid="rule-min-qty"
            />
          </div>
          <div class="space-y-1">
            <label
              for="regla-max-qty"
              class="block text-sm font-medium text-ink-gray-9"
            >
              Cantidad máxima (0 = sin límite)
            </label>
            <input
              id="regla-max-qty"
              v-model="ruleForm.max_qty"
              type="number"
              min="0"
              step="1"
              class="min-h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-gray-1 px-3 py-2 text-sm text-ink-gray-9"
              data-testid="rule-max-qty"
            />
          </div>
        </div>

        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div class="space-y-1">
            <label
              for="regla-customer"
              class="block text-sm font-medium text-ink-gray-9"
            >
              Cliente (opcional)
            </label>
            <select
              id="regla-customer"
              v-model="ruleForm.customer"
              class="min-h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-gray-1 px-3 py-2 text-sm text-ink-gray-9"
              data-testid="rule-customer"
            >
              <option value="">Cualquier cliente</option>
              <option v-for="c in customers" :key="c.name" :value="c.name">
                {{ c.customer_name }}
              </option>
            </select>
          </div>
          <div class="space-y-1">
            <label
              for="regla-group"
              class="block text-sm font-medium text-ink-gray-9"
            >
              Grupo de clientes (opcional)
            </label>
            <select
              id="regla-group"
              v-model="ruleForm.customer_group"
              class="min-h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-gray-1 px-3 py-2 text-sm text-ink-gray-9"
              data-testid="rule-customer-group"
            >
              <option value="">Cualquier grupo</option>
              <option v-for="g in customerGroups" :key="g" :value="g">
                {{ g }}
              </option>
            </select>
          </div>
        </div>

        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div class="space-y-1">
            <label
              for="regla-desde"
              class="block text-sm font-medium text-ink-gray-9"
            >
              Vigente desde
            </label>
            <input
              id="regla-desde"
              v-model="ruleForm.valid_from"
              type="date"
              class="min-h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-gray-1 px-3 py-2 text-sm text-ink-gray-9"
            />
          </div>
          <div class="space-y-1">
            <label
              for="regla-hasta"
              class="block text-sm font-medium text-ink-gray-9"
            >
              Vigente hasta
            </label>
            <input
              id="regla-hasta"
              v-model="ruleForm.valid_upto"
              type="date"
              class="min-h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-gray-1 px-3 py-2 text-sm text-ink-gray-9"
            />
          </div>
        </div>

        <p
          v-if="ruleSheet.error"
          role="alert"
          class="rounded-6 bg-surface-red-1 px-3 py-2 text-sm text-ink-red-7"
          data-testid="rule-error"
        >
          {{ ruleSheet.error }}
        </p>
      </div>

      <template #actions>
        <Button
          variant="subtle"
          label="Cancelar"
          :disabled="ruleSheet.busy"
          @click="ruleSheet.open = false"
        />
        <Button
          variant="solid"
          label="Guardar borrador"
          :loading="ruleSheet.busy"
          :disabled="ruleSheet.busy"
          data-testid="rule-submit"
          @click="submitRuleDraft"
        />
      </template>
    </BottomSheet>

    <BottomSheet
      :open="detailSheet.open"
      title="Detalle del ciclo de venta"
      :subtitle="
        detailSheet.chain
          ? `${detailSheet.chain.customer_name} · ${detailSheet.chain.reference_name}`
          : ''
      "
      @update:open="(v) => (detailSheet.open = v)"
    >
      <div
        v-if="detailSheet.loading"
        class="h-28 animate-pulse rounded-6 bg-surface-gray-2"
      />
      <p
        v-else-if="detailSheet.error"
        role="alert"
        class="rounded-6 bg-surface-red-1 px-3 py-2 text-sm text-ink-red-7"
      >
        {{ detailSheet.error }}
      </p>
      <div
        v-else-if="detailSheet.chain"
        class="space-y-3"
        data-testid="chain-detail-content"
      >
        <div
          v-for="stage in detailSheet.chain.stages"
          :key="stage.key"
          class="flex items-center justify-between gap-3 rounded-6 bg-surface-gray-1 p-3"
        >
          <div class="min-w-0 flex-1">
            <h3 class="text-base font-semibold text-ink-gray-9">
              {{ stage.label }}
            </h3>
            <p class="text-sm text-ink-gray-7">
              {{ stage.reference || 'Sin documento registrado' }}
              <span v-if="stage.date">· {{ formatDate(stage.date) }}</span>
            </p>
          </div>
          <div class="text-right">
            <StatusChip
              :label="stageStatusLabel(stage.status)"
              :tone="stageToneFor(stage.status)"
            />
            <p class="num mt-1 text-sm font-semibold text-ink-gray-9">
              {{ money(stage.amount, detailSheet.chain.currency) }}
            </p>
          </div>
        </div>
      </div>

      <template #actions>
        <Button
          variant="solid"
          label="Cerrar"
          @click="detailSheet.open = false"
        />
      </template>
    </BottomSheet>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { call } from 'frappe-ui'
import {
  AppBar,
  BottomSheet,
  Button,
  EmptyState,
  FilterChips,
  KpiGrid,
  KpiTile,
  Segmented,
  StatusChip,
} from '@/components/ui'
import {
  formatCurrency,
  formatLocaleDate,
  formatNumber,
  tenantCurrency,
} from '@/utils/tenantFormat'
import { errorText } from '@/utils/errorText'

const API = 'doco.workspaces.ventas_precios_ciclo.'

const TAB_OPTIONS = [
  { value: 'precios', label: 'Listas y descuentos' },
  { value: 'ciclo', label: 'Ciclo de venta' },
]

const activeTab = ref('precios')
const loading = ref(false)
const error = ref('')
const notice = ref('')
const activeCompany = ref('')

const pricingData = ref(null)
const timelineData = ref(null)

const ruleFilter = ref('all')
const selectedPriceList = ref('all')
const searchQuery = ref('')

const chainFilter = ref('all')
const chainSearch = ref('')

const simForm = reactive({
  item_code: '',
  qty: 1,
  customer: '',
  price_list: '',
})

const simState = reactive({
  busy: false,
  error: '',
  result: null,
})

const ruleSheet = reactive({
  open: false,
  busy: false,
  error: '',
})

const ruleForm = reactive({
  titulo: '',
  apply_on: 'Item Code',
  item_or_group: '',
  discount_pct: 10,
  min_qty: 1,
  max_qty: 0,
  customer: '',
  customer_group: '',
  valid_from: '',
  valid_upto: '',
})

const detailSheet = reactive({
  open: false,
  loading: false,
  error: '',
  chain: null,
})

const currency = computed(() => pricingData.value?.currency || tenantCurrency())
const timelineCurrency = computed(
  () => timelineData.value?.currency || currency.value,
)
const companyScopes = computed(() => pricingData.value?.companies || [])
const pricingKpis = computed(() => pricingData.value?.kpis || {})
const priceLists = computed(() => pricingData.value?.price_lists || [])
const pricingRules = computed(() => pricingData.value?.pricing_rules || [])
const itemPrices = computed(() => pricingData.value?.item_prices || [])
const customers = computed(() => pricingData.value?.customers || [])
const customerGroups = computed(() => pricingData.value?.customer_groups || [])
const canCreateRule = computed(() =>
  Boolean(pricingData.value?.permissions?.can_create_rule),
)

const catalogItems = computed(() => {
  const seen = new Map()
  for (const ip of itemPrices.value) {
    if (ip.item_code && !seen.has(ip.item_code)) {
      seen.set(ip.item_code, {
        item_code: ip.item_code,
        item_name: ip.item_name || ip.item_code,
      })
    }
  }
  return Array.from(seen.values())
})

const ruleFilterChips = computed(() => [
  { value: 'all', label: 'Todas', count: pricingRules.value.length },
  {
    value: 'active',
    label: 'Activas',
    count: pricingRules.value.filter((r) => r.status_key === 'active').length,
  },
  {
    value: 'draft',
    label: 'Borradores',
    count: pricingRules.value.filter((r) => r.status_key === 'draft').length,
  },
])

const priceListChips = computed(() => [
  { value: 'all', label: 'Todas', count: itemPrices.value.length },
  ...priceLists.value.map((pl) => ({
    value: pl.name,
    label: pl.price_list_name,
    count: itemPrices.value.filter((ip) => ip.price_list === pl.name).length,
  })),
])

const filteredRules = computed(() => {
  const q = searchQuery.value.trim().toLowerCase()
  return pricingRules.value.filter((rule) => {
    if (ruleFilter.value !== 'all' && rule.status_key !== ruleFilter.value) {
      return false
    }
    if (!q) return true
    const haystack = [
      rule.title,
      rule.item_or_group,
      rule.customer,
      rule.customer_group,
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
    return haystack.includes(q)
  })
})

const filteredItemPrices = computed(() => {
  const q = searchQuery.value.trim().toLowerCase()
  return itemPrices.value.filter((ip) => {
    if (
      selectedPriceList.value !== 'all' &&
      ip.price_list !== selectedPriceList.value
    ) {
      return false
    }
    if (!q) return true
    return `${ip.item_code} ${ip.item_name} ${ip.price_list}`
      .toLowerCase()
      .includes(q)
  })
})

const timelineSummary = computed(() => timelineData.value?.summary || {})
const chains = computed(() => timelineData.value?.chains || [])

const chainFilterChips = computed(() => [
  { value: 'all', label: 'Todas', count: chains.value.length },
  {
    value: 'gaps',
    label: 'Con pendientes',
    count: chains.value.filter((c) => c.has_gaps).length,
  },
  {
    value: 'complete',
    label: 'Completas',
    count: chains.value.filter((c) => c.is_complete).length,
  },
])

const filteredChains = computed(() => {
  const q = chainSearch.value.trim().toLowerCase()
  return chains.value.filter((chain) => {
    if (chainFilter.value === 'gaps' && !chain.has_gaps) return false
    if (chainFilter.value === 'complete' && !chain.is_complete) return false
    if (!q) return true
    const haystack = [
      chain.customer_name,
      chain.customer,
      chain.reference_name,
      ...(chain.stages || []).map((s) => s.reference),
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
    return haystack.includes(q)
  })
})

function money(value, curr = currency.value) {
  return formatCurrency(value ?? 0, curr || currency.value)
}

function formatPct(value) {
  return `${formatNumber(Number(value || 0), { maximumFractionDigits: 1 })}%`
}

function formatQty(value) {
  return formatNumber(Number(value || 0), { maximumFractionDigits: 2 })
}

function formatDate(iso) {
  if (!iso) return 'Sin fecha'
  const parts = String(iso).slice(0, 10).split('-').map(Number)
  if (parts.length !== 3 || parts.some(Number.isNaN)) return String(iso)
  return formatLocaleDate(new Date(parts[0], parts[1] - 1, parts[2]))
}

function qtyRangeLabel(rule) {
  const min = Number(rule.min_qty || 0)
  const max = Number(rule.max_qty || 0)
  if (min > 0 && max > 0) return `De ${formatQty(min)} a ${formatQty(max)} u.`
  if (min > 0) return `Desde ${formatQty(min)} u.`
  return 'Cualquier cantidad'
}

function ruleToneFor(statusKey) {
  if (statusKey === 'active') return 'success'
  if (statusKey === 'draft') return 'warning'
  return 'neutral'
}

function stageToneFor(status) {
  if (status === 'completado') return 'success'
  if (status === 'parcial') return 'warning'
  return 'neutral'
}

function stageStatusLabel(status) {
  if (status === 'completado') return 'Completado'
  if (status === 'parcial') return 'Parcial'
  return 'Pendiente'
}

async function loadPricing() {
  loading.value = true
  error.value = ''
  try {
    const params = {}
    if (activeCompany.value) params.company = activeCompany.value
    const res = await call(API + 'listar_listas_y_reglas_precio', params)
    pricingData.value = res
    if (res?.company) activeCompany.value = res.company
    if (!simForm.item_code && res?.item_prices?.length) {
      simForm.item_code = res.item_prices[0].item_code
    }
  } catch (err) {
    error.value = errorText(err, 'No pudimos cargar las listas de precios.')
  } finally {
    loading.value = false
  }
}

async function loadTimeline() {
  loading.value = true
  error.value = ''
  try {
    const res = await call(API + 'ciclo_venta_timeline', { limit: 30 })
    timelineData.value = res
  } catch (err) {
    error.value = errorText(err, 'No pudimos cargar el ciclo de venta.')
  } finally {
    loading.value = false
  }
}

function refreshActiveTab() {
  if (activeTab.value === 'ciclo') {
    loadTimeline()
  } else {
    loadPricing()
  }
}

function setActiveTab(next) {
  if (!next || next === activeTab.value) return
  activeTab.value = next
  error.value = ''
  if (next === 'ciclo' && !timelineData.value) {
    loadTimeline()
  } else if (next === 'precios' && !pricingData.value) {
    loadPricing()
  }
}

function setCompany(company) {
  activeCompany.value = company
  loadPricing()
}

async function runSimulation() {
  simState.error = ''
  if (!simForm.item_code) {
    simState.error = 'Selecciona un producto para simular.'
    return
  }
  simState.busy = true
  try {
    const res = await call(API + 'simular_precio_cliente', {
      item_code: simForm.item_code,
      qty: Number(simForm.qty || 1),
      customer: simForm.customer || '',
      price_list: simForm.price_list || '',
    })
    simState.result = res
  } catch (err) {
    simState.result = null
    simState.error = errorText(err, 'No pudimos calcular la simulación.')
  } finally {
    simState.busy = false
  }
}

function openRuleSheet() {
  ruleForm.titulo = ''
  ruleForm.apply_on = 'Item Code'
  ruleForm.item_or_group = simForm.item_code || ''
  ruleForm.discount_pct = 10
  ruleForm.min_qty = 1
  ruleForm.max_qty = 0
  ruleForm.customer = ''
  ruleForm.customer_group = ''
  ruleForm.valid_from = ''
  ruleForm.valid_upto = ''
  ruleSheet.error = ''
  ruleSheet.open = true
}

async function submitRuleDraft() {
  ruleSheet.error = ''
  if (!ruleForm.titulo.trim()) {
    ruleSheet.error = 'Escribe un nombre para la regla.'
    return
  }
  const disc = Number(ruleForm.discount_pct)
  if (Number.isNaN(disc) || disc <= 0 || disc > 95) {
    ruleSheet.error = 'El descuento debe ser mayor a 0% y no superar 95%.'
    return
  }
  ruleSheet.busy = true
  try {
    const res = await call(API + 'guardar_regla_precio_borrador', {
      titulo: ruleForm.titulo.trim(),
      apply_on: ruleForm.apply_on,
      item_or_group: ruleForm.item_or_group.trim(),
      discount_pct: disc,
      min_qty: Number(ruleForm.min_qty || 0),
      max_qty: Number(ruleForm.max_qty || 0),
      customer: ruleForm.customer,
      customer_group: ruleForm.customer_group,
      valid_from: ruleForm.valid_from,
      valid_upto: ruleForm.valid_upto,
      company: activeCompany.value,
    })
    ruleSheet.open = false
    notice.value = res?.message || 'Regla guardada como borrador desactivado.'
    await loadPricing()
  } catch (err) {
    ruleSheet.error = errorText(err, 'No pudimos guardar el borrador.')
  } finally {
    ruleSheet.busy = false
  }
}

async function openChainDetail(chain) {
  detailSheet.open = true
  detailSheet.loading = true
  detailSheet.error = ''
  detailSheet.chain = chain
  try {
    const res = await call(API + 'ciclo_venta_timeline', {
      reference_doctype: chain.reference_doctype,
      reference_name: chain.reference_name,
    })
    if (res?.chain) detailSheet.chain = res.chain
  } catch (err) {
    detailSheet.error = errorText(
      err,
      'No pudimos actualizar el detalle de esta operación.',
    )
  } finally {
    detailSheet.loading = false
  }
}

onMounted(loadPricing)
</script>
