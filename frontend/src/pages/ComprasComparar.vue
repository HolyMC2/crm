<template>
  <div
    class="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto bg-surface-base"
    data-compras-comparar
  >
    <AppBar
      title="Comparar cotizaciones y cotejo"
      context="Compras"
      :back="{ name: 'Compras' }"
      back-label="Volver a Compras"
      :loading="activeLoading"
    />

    <div
      class="mx-auto w-full max-w-5xl flex-1 space-y-5 px-4 pb-24 pt-3 sm:px-6 lg:pb-12"
    >
      <Segmented
        :model-value="activeTab"
        :options="TABS"
        label="Sección de compras"
        data-testid="compras-comparar-tabs"
        @update:model-value="switchTab"
      />

      <template v-if="activeTab === 'comparar'">
        <div
          class="flex flex-col gap-3 rounded-7 border border-outline-gray-2 bg-surface-gray-1 p-3 sm:flex-row sm:items-end sm:justify-between"
        >
          <label
            class="flex flex-1 flex-col gap-1 text-sm font-medium text-ink-gray-7 sm:max-w-sm"
          >
            Filtrar por artículo
            <input
              v-model="itemFilter"
              type="search"
              placeholder="Código o nombre del artículo"
              data-item-filter
              class="min-h-10 rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-sm text-ink-gray-9"
              @keydown.enter.prevent="loadQuotes"
            />
          </label>
          <div class="flex items-center gap-2">
            <Button
              label="Actualizar"
              variant="subtle"
              :loading="quotesLoading"
              data-refresh-quotes
              @click="loadQuotes"
            />
          </div>
        </div>

        <div
          v-if="draftCreated"
          role="status"
          class="flex flex-wrap items-center justify-between gap-3 rounded-7 border border-outline-green-4 bg-surface-green-1 p-3 text-sm text-ink-green-8"
          data-draft-po-banner
        >
          <span>
            Borrador
            <strong class="font-semibold">{{
              draftCreated.purchase_order
            }}</strong>
            creado para {{ draftCreated.supplier_name }} ({{
              money(draftCreated.grand_total, draftCreated.currency)
            }}). Queda en borrador para que lo revises antes de confirmar.
          </span>
          <div class="flex items-center gap-2">
            <Button
              label="Abrir borrador"
              variant="solid"
              data-open-draft-po
              @click="openRoute(draftCreated.route)"
            />
            <Button
              label="Cerrar"
              variant="ghost"
              @click="draftCreated = null"
            />
          </div>
        </div>

        <p
          v-if="draftError"
          role="alert"
          class="rounded-7 bg-surface-red-1 p-3 text-sm text-ink-red-7"
          data-draft-po-error
        >
          {{ draftError }}
        </p>

        <EmptyState
          v-if="quotesError"
          role="alert"
          state="error"
          title="No pudimos cargar las cotizaciones"
          :message="quotesError"
          action="Reintentar"
          data-testid="quotes-error"
          @action="loadQuotes"
        />

        <div
          v-else-if="quotesLoading && !quotesData"
          role="status"
          aria-label="Cargando cotizaciones…"
          class="space-y-3"
          data-testid="quotes-loading"
        >
          <div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div
              v-for="n in 4"
              :key="n"
              class="h-24 animate-pulse rounded-7 bg-surface-gray-2"
            />
          </div>
          <div class="h-44 animate-pulse rounded-7 bg-surface-gray-2" />
        </div>

        <template v-else-if="quotesData">
          <KpiGrid
            aria-label="Resumen de cotizaciones"
            data-testid="quotes-kpis"
          >
            <KpiTile
              label="Cotizaciones abiertas"
              :value="qty(quoteKpis.open_quotations)"
              data-kpi="open-quotes"
            />
            <KpiTile
              label="Artículos cotizados"
              :value="qty(quoteKpis.items_compared)"
              data-kpi="items-compared"
            />
            <KpiTile
              label="Con varias ofertas"
              :value="qty(quoteKpis.comparable_items)"
              data-kpi="comparable-items"
            />
            <KpiTile
              label="Ahorro potencial"
              :value="money(quoteKpis.total_potential_savings, quotesCurrency)"
              :hint="
                quoteKpis.avg_savings_pct > 0
                  ? `${pct(quoteKpis.avg_savings_pct)}% promedio vs oferta más alta`
                  : 'Sin brecha de precio'
              "
              :tone="
                quoteKpis.total_potential_savings > 0 ? 'success' : 'neutral'
              "
              data-kpi="potential-savings"
            />
          </KpiGrid>

          <EmptyState
            v-if="!filteredGroups.length"
            title="Sin cotizaciones para comparar"
            message="Cuando los proveedores respondan tus solicitudes de cotización, aquí verás sus precios puestos en bodega, tiempos de entrega y ahorro."
            data-testid="quotes-empty"
          />

          <div v-else class="space-y-4" data-testid="quote-groups">
            <section
              v-for="group in filteredGroups"
              :key="group.group_key"
              class="rounded-7 border border-outline-gray-2 bg-surface-gray-1 p-4"
              :data-group-key="group.group_key"
            >
              <div
                class="mb-3 flex flex-wrap items-start justify-between gap-2"
              >
                <div class="min-w-0">
                  <h2 class="text-base font-semibold text-ink-gray-9">
                    {{ group.item_name }}
                  </h2>
                  <p class="text-sm text-ink-gray-7">
                    {{ group.item_code }}
                    <template v-if="group.stock_uom">
                      · {{ group.stock_uom }}
                    </template>
                    <template v-if="group.request_for_quotation">
                      · Solicitud {{ group.request_for_quotation }}
                    </template>
                  </p>
                </div>
                <div class="flex flex-wrap items-center gap-2">
                  <StatusChip
                    v-if="group.savings_amount > 0"
                    :label="`Ahorro ${money(group.savings_amount, quotesCurrency)} (${pct(group.savings_pct)}%)`"
                    tone="success"
                    data-group-savings
                  />
                  <StatusChip
                    :label="`${group.bid_count} oferta${group.bid_count === 1 ? '' : 's'}`"
                    tone="neutral"
                  />
                </div>
              </div>

              <div class="overflow-x-auto">
                <table class="w-full min-w-[640px] border-collapse text-left">
                  <thead>
                    <tr
                      class="border-b border-outline-gray-2 text-sm text-ink-gray-7"
                    >
                      <th class="pb-2 pr-3 font-medium">Proveedor</th>
                      <th class="pb-2 pr-3 font-medium">Precio unitario</th>
                      <th class="pb-2 pr-3 font-medium">Costo total</th>
                      <th class="pb-2 pr-3 font-medium">Entrega</th>
                      <th class="pb-2 pr-3 font-medium">Destacados</th>
                      <th class="pb-2 text-right font-medium">Acción</th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-outline-gray-1 text-sm">
                    <tr
                      v-for="bid in group.bids"
                      :key="`${group.group_key}-${bid.quotation}`"
                      :class="[
                        bid.is_lowest_price && !bid.expired
                          ? 'bg-surface-green-1/40'
                          : '',
                      ]"
                      :data-bid-quotation="bid.quotation"
                    >
                      <td class="py-3 pr-3 align-top">
                        <div class="font-medium text-ink-gray-9">
                          {{ bid.supplier_name }}
                        </div>
                        <p class="text-sm text-ink-gray-7">
                          {{ bid.quotation }}
                          <template v-if="bid.valid_till">
                            · Vigente hasta {{ dateLabel(bid.valid_till) }}
                          </template>
                        </p>
                      </td>
                      <td class="py-3 pr-3 align-top tabular-nums">
                        <div class="font-semibold text-ink-gray-9">
                          {{
                            money(
                              bid.landed_unit_rate,
                              bid.currency || quotesCurrency,
                            )
                          }}
                        </div>
                        <p
                          v-if="bid.savings_vs_highest_total > 0"
                          class="text-sm text-ink-green-8"
                        >
                          Ahorras
                          {{
                            money(
                              bid.savings_vs_highest_total,
                              bid.currency || quotesCurrency,
                            )
                          }}
                        </p>
                      </td>
                      <td class="py-3 pr-3 align-top tabular-nums">
                        <div class="font-medium text-ink-gray-9">
                          {{
                            money(
                              bid.landed_total,
                              bid.currency || quotesCurrency,
                            )
                          }}
                        </div>
                        <p class="text-sm text-ink-gray-7">
                          {{ qty(bid.qty) }} {{ bid.uom || group.stock_uom }}
                        </p>
                      </td>
                      <td class="py-3 pr-3 align-top tabular-nums">
                        <span class="text-ink-gray-9">
                          {{ leadTimeLabel(bid.lead_time_days) }}
                        </span>
                      </td>
                      <td class="py-3 pr-3 align-top">
                        <div class="flex flex-wrap gap-1.5">
                          <StatusChip
                            v-if="bid.is_lowest_price"
                            label="Mejor precio"
                            tone="success"
                            data-badge-lowest
                          />
                          <StatusChip
                            v-if="bid.is_fastest_delivery"
                            label="Más rápido"
                            tone="info"
                            data-badge-fastest
                          />
                          <StatusChip
                            v-if="bid.expired"
                            label="Vencida"
                            tone="warning"
                            data-badge-expired
                          />
                        </div>
                      </td>
                      <td class="py-3 text-right align-top">
                        <Button
                          label="Crear borrador de orden"
                          :variant="
                            bid.is_lowest_price && !bid.expired
                              ? 'solid'
                              : 'subtle'
                          "
                          :loading="creatingQuotation === bid.quotation"
                          :disabled="
                            !canCreatePo ||
                            bid.expired ||
                            Boolean(creatingQuotation)
                          "
                          :data-create-draft-po="bid.quotation"
                          @click="createDraftPo(bid.quotation)"
                        />
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        </template>
      </template>

      <template v-else-if="activeTab === 'cotejo'">
        <div
          class="flex flex-col gap-3 rounded-7 border border-outline-gray-2 bg-surface-gray-1 p-3 sm:flex-row sm:items-end sm:justify-between"
        >
          <div class="flex flex-1 flex-wrap items-end gap-3">
            <label
              class="flex flex-1 flex-col gap-1 text-sm font-medium text-ink-gray-7 sm:max-w-xs"
            >
              Orden de compra
              <input
                v-model="poFilter"
                type="search"
                placeholder="Folio de orden (opcional)"
                data-po-filter
                class="min-h-10 rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-sm text-ink-gray-9"
                @keydown.enter.prevent="loadMatch"
              />
            </label>
            <label
              class="flex w-36 flex-col gap-1 text-sm font-medium text-ink-gray-7"
            >
              Tolerancia (%)
              <input
                v-model.number="toleranceInput"
                type="number"
                min="0"
                max="100"
                step="0.5"
                data-tolerance-input
                class="min-h-10 rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-sm tabular-nums text-ink-gray-9"
              />
            </label>
          </div>
          <div class="flex items-center gap-2">
            <Button
              label="Verificar cotejo"
              variant="subtle"
              :loading="matchLoading"
              data-refresh-match
              @click="loadMatch"
            />
          </div>
        </div>

        <EmptyState
          v-if="matchError"
          role="alert"
          state="error"
          title="No pudimos verificar el cotejo a 3 vías"
          :message="matchError"
          action="Reintentar"
          data-testid="match-error"
          @action="loadMatch"
        />

        <div
          v-else-if="matchLoading && !matchData"
          role="status"
          aria-label="Verificando cotejo a 3 vías…"
          class="space-y-3"
          data-testid="match-loading"
        >
          <div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div
              v-for="n in 4"
              :key="n"
              class="h-24 animate-pulse rounded-7 bg-surface-gray-2"
            />
          </div>
          <div class="h-44 animate-pulse rounded-7 bg-surface-gray-2" />
        </div>

        <template v-else-if="matchData">
          <KpiGrid
            aria-label="Resumen de cotejo 3 vías"
            data-testid="match-kpis"
          >
            <KpiTile
              label="Órdenes revisadas"
              :value="qty(matchKpis.total)"
              data-kpi="match-total"
            />
            <KpiTile
              label="Coinciden"
              :value="qty(matchKpis.coincide)"
              :tone="matchKpis.coincide > 0 ? 'success' : 'neutral'"
              data-kpi="match-ok"
            />
            <KpiTile
              label="Con diferencia"
              :value="qty(matchKpis.discrepancy_count)"
              :hint="
                matchKpis.total_discrepancy_amount > 0
                  ? `Variación ${money(matchKpis.total_discrepancy_amount, matchCurrency)}`
                  : 'Sin diferencias de monto'
              "
              :tone="matchKpis.discrepancy_count > 0 ? 'danger' : 'neutral'"
              data-kpi="match-discrepancies"
            />
            <KpiTile
              label="Pendientes"
              :value="qty(matchKpis.pending_count)"
              hint="Falta recepción o factura"
              :tone="matchKpis.pending_count > 0 ? 'warning' : 'neutral'"
              data-kpi="match-pending"
            />
          </KpiGrid>

          <FilterChips
            v-model="selectedMatchStatus"
            :chips="matchStatusChips"
            label="Filtrar estado de cotejo"
            data-testid="match-status-chips"
          />

          <EmptyState
            v-if="!filteredMatchRows.length"
            title="Sin órdenes en este estado"
            message="Ajusta el filtro o la tolerancia para revisar otras órdenes de compra."
            data-testid="match-empty"
          />

          <div
            v-else
            class="overflow-x-auto rounded-7 border border-outline-gray-2 bg-surface-gray-1"
            data-testid="match-table"
          >
            <table class="w-full min-w-[740px] border-collapse text-left">
              <thead>
                <tr
                  class="border-b border-outline-gray-2 text-sm text-ink-gray-7"
                >
                  <th class="px-4 py-3 font-medium">Orden / Proveedor</th>
                  <th class="px-3 py-3 font-medium">Estado</th>
                  <th class="px-3 py-3 text-right font-medium">
                    Pedida / Recibida / Facturada
                  </th>
                  <th class="px-3 py-3 text-right font-medium">
                    Ordenado vs Facturado
                  </th>
                  <th class="px-3 py-3 text-right font-medium">Variación</th>
                  <th class="px-4 py-3 text-right font-medium">Detalle</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-outline-gray-1 text-sm">
                <template
                  v-for="row in filteredMatchRows"
                  :key="row.purchase_order"
                >
                  <tr :data-match-po="row.purchase_order">
                    <td class="px-4 py-3 align-top">
                      <button
                        type="button"
                        class="font-semibold text-ink-gray-9 underline-offset-2 hover:underline"
                        @click="openRoute(row.route)"
                      >
                        {{ row.purchase_order }}
                      </button>
                      <p class="text-sm text-ink-gray-7">
                        {{ row.supplier_name }}
                        <template v-if="row.transaction_date">
                          · {{ dateLabel(row.transaction_date) }}
                        </template>
                      </p>
                    </td>
                    <td class="px-3 py-3 align-top">
                      <StatusChip
                        :label="row.status_label"
                        :tone="matchStatusTone(row.status)"
                      />
                    </td>
                    <td class="px-3 py-3 text-right align-top tabular-nums">
                      <div class="font-medium text-ink-gray-9">
                        {{ qty(row.ordered_qty) }} /
                        {{ qty(row.received_qty) }} /
                        {{ qty(row.billed_qty) }}
                      </div>
                      <p
                        v-if="row.qty_variance_received !== 0"
                        class="text-sm text-ink-gray-7"
                      >
                        Dif. rec.: {{ signedQty(row.qty_variance_received) }}
                      </p>
                    </td>
                    <td class="px-3 py-3 text-right align-top tabular-nums">
                      <div class="font-medium text-ink-gray-9">
                        {{
                          money(
                            row.ordered_amount,
                            row.currency || matchCurrency,
                          )
                        }}
                      </div>
                      <p class="text-sm text-ink-gray-7">
                        Fact.:
                        {{
                          money(
                            row.billed_amount,
                            row.currency || matchCurrency,
                          )
                        }}
                      </p>
                    </td>
                    <td class="px-3 py-3 text-right align-top tabular-nums">
                      <div
                        :class="[
                          'font-semibold',
                          row.status === 'diferencia_precio' ||
                          row.status === 'diferencia_cantidad'
                            ? 'text-ink-red-7'
                            : 'text-ink-gray-9',
                        ]"
                      >
                        {{
                          money(
                            row.amount_variance,
                            row.currency || matchCurrency,
                          )
                        }}
                      </div>
                      <p
                        v-if="row.price_variance_pct > 0"
                        class="text-sm text-ink-gray-7"
                      >
                        {{ pct(row.price_variance_pct) }}% precio
                      </p>
                    </td>
                    <td class="px-4 py-3 text-right align-top">
                      <Button
                        :label="
                          expandedOrders.has(row.purchase_order)
                            ? 'Ocultar'
                            : 'Ver partidas'
                        "
                        variant="ghost"
                        :data-toggle-lines="row.purchase_order"
                        @click="toggleOrderLines(row.purchase_order)"
                      />
                    </td>
                  </tr>
                  <tr
                    v-if="expandedOrders.has(row.purchase_order)"
                    class="bg-surface-base"
                    :data-match-lines="row.purchase_order"
                  >
                    <td colspan="6" class="px-4 py-3">
                      <div class="space-y-2">
                        <h3 class="text-base font-medium text-ink-gray-9">
                          Partidas de {{ row.purchase_order }}
                        </h3>
                        <ul class="divide-y divide-outline-gray-1 text-sm">
                          <li
                            v-for="line in row.lines"
                            :key="`${row.purchase_order}-${line.item_code}`"
                            class="flex flex-wrap items-center justify-between gap-2 py-2"
                          >
                            <div class="min-w-0">
                              <span class="font-medium text-ink-gray-9">
                                {{ line.item_name }}
                              </span>
                              <span class="ml-1.5 text-ink-gray-7">
                                ({{ line.item_code }})
                              </span>
                            </div>
                            <div
                              class="flex flex-wrap items-center gap-3 tabular-nums"
                            >
                              <span class="text-ink-gray-7">
                                Ped. {{ qty(line.ordered_qty) }} · Rec.
                                {{ qty(line.received_qty) }} · Fact.
                                {{ qty(line.billed_qty) }}
                              </span>
                              <StatusChip
                                :label="line.status_label"
                                :tone="matchStatusTone(line.status)"
                              />
                            </div>
                          </li>
                        </ul>
                      </div>
                    </td>
                  </tr>
                </template>
              </tbody>
            </table>
          </div>
        </template>
      </template>

      <template v-else>
        <div
          class="flex flex-col gap-3 rounded-7 border border-outline-gray-2 bg-surface-gray-1 p-3 sm:flex-row sm:items-end sm:justify-between"
        >
          <div class="flex flex-1 flex-wrap items-end gap-3">
            <label
              class="flex w-44 flex-col gap-1 text-sm font-medium text-ink-gray-7"
            >
              Periodo de evaluación
              <select
                v-model.number="scorecardMonths"
                data-scorecard-months
                class="min-h-10 rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-sm text-ink-gray-9"
                @change="loadScorecards"
              >
                <option :value="3">Últimos 3 meses</option>
                <option :value="6">Últimos 6 meses</option>
                <option :value="12">Últimos 12 meses</option>
              </select>
            </label>
            <label
              class="flex w-52 flex-col gap-1 text-sm font-medium text-ink-gray-7"
            >
              Ordenar por
              <select
                v-model="scorecardSortKey"
                data-scorecard-sort
                class="min-h-10 rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-sm text-ink-gray-9"
              >
                <option value="score">Mejor calificación</option>
                <option value="on_time_pct">Entrega a tiempo</option>
                <option value="price_variance_pct">
                  Menor variación de precio
                </option>
                <option value="quality_pass_pct">Calidad aprobada</option>
                <option value="total_spend">Mayor compra total</option>
                <option value="order_count">Más órdenes</option>
              </select>
            </label>
          </div>
          <div class="flex items-center gap-2">
            <Button
              label="Actualizar"
              variant="subtle"
              :loading="scorecardsLoading || blanketLoading"
              data-refresh-vendors
              @click="loadVendorDepth"
            />
          </div>
        </div>

        <section
          class="space-y-4"
          aria-label="Evaluación de proveedores"
          data-testid="scorecards-section"
        >
          <EmptyState
            v-if="scorecardsError"
            role="alert"
            state="error"
            title="No pudimos cargar la evaluación de proveedores"
            :message="scorecardsError"
            action="Reintentar"
            data-testid="scorecards-error"
            @action="loadScorecards"
          />

          <div
            v-else-if="scorecardsLoading && !scorecardsData"
            role="status"
            aria-label="Cargando evaluación de proveedores…"
            class="space-y-3"
            data-testid="scorecards-loading"
          >
            <div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <div
                v-for="n in 4"
                :key="n"
                class="h-24 animate-pulse rounded-7 bg-surface-gray-2"
              />
            </div>
            <div class="h-44 animate-pulse rounded-7 bg-surface-gray-2" />
          </div>

          <template v-else-if="scorecardsData">
            <KpiGrid
              aria-label="Resumen de desempeño de proveedores"
              data-testid="scorecards-kpis"
            >
              <KpiTile
                label="Proveedores evaluados"
                :value="qty(scorecardKpis.total_suppliers)"
                :hint="`Últimos ${scorecardMonths} meses`"
                data-kpi="vendors-total"
              />
              <KpiTile
                label="Grado A"
                :value="qty(scorecardKpis.grade_a_count)"
                :hint="`Calificación promedio ${pct(scorecardKpis.avg_score)} pts`"
                :tone="scorecardKpis.grade_a_count > 0 ? 'success' : 'neutral'"
                data-kpi="vendors-grade-a"
              />
              <KpiTile
                label="Entregas a tiempo"
                :value="
                  scorecardKpis.avg_on_time_pct !== null &&
                  scorecardKpis.avg_on_time_pct !== undefined
                    ? `${pct(scorecardKpis.avg_on_time_pct)}%`
                    : 'Sin dato'
                "
                hint="Recepciones en fecha prometida"
                :tone="
                  (scorecardKpis.avg_on_time_pct || 0) >= 85
                    ? 'success'
                    : 'warning'
                "
                data-kpi="vendors-ontime"
              />
              <KpiTile
                label="Compra total"
                :value="money(scorecardKpis.total_spend, scorecardsCurrency)"
                hint="Órdenes autorizadas del periodo"
                data-kpi="vendors-spend"
              />
            </KpiGrid>

            <FilterChips
              v-model="selectedGrade"
              :chips="gradeFilterChips"
              label="Filtrar por calificación de proveedor"
              data-testid="grade-filter-chips"
            />

            <EmptyState
              v-if="!sortedSuppliers.length"
              title="Sin proveedores en este filtro"
              message="Cuando tengas órdenes de compra confirmadas en este periodo, aquí verás la calificación automática de cada proveedor."
              data-testid="scorecards-empty"
            />

            <div
              v-else
              class="overflow-x-auto rounded-7 border border-outline-gray-2 bg-surface-gray-1"
              data-testid="scorecards-table"
            >
              <table class="w-full min-w-[760px] border-collapse text-left">
                <thead>
                  <tr
                    class="border-b border-outline-gray-2 text-sm text-ink-gray-7"
                  >
                    <th class="px-4 py-3 font-medium">Proveedor</th>
                    <th class="px-3 py-3 font-medium">
                      <button
                        type="button"
                        class="font-medium text-ink-gray-7 hover:text-ink-gray-9"
                        data-sort-col="score"
                        @click="toggleScorecardSort('score')"
                      >
                        Calificación {{ sortArrow('score') }}
                      </button>
                    </th>
                    <th class="px-3 py-3 text-right font-medium">
                      <button
                        type="button"
                        class="font-medium text-ink-gray-7 hover:text-ink-gray-9"
                        data-sort-col="on_time_pct"
                        @click="toggleScorecardSort('on_time_pct')"
                      >
                        A tiempo {{ sortArrow('on_time_pct') }}
                      </button>
                    </th>
                    <th class="px-3 py-3 text-right font-medium">
                      <button
                        type="button"
                        class="font-medium text-ink-gray-7 hover:text-ink-gray-9"
                        data-sort-col="price_variance_pct"
                        @click="toggleScorecardSort('price_variance_pct')"
                      >
                        Var. precio {{ sortArrow('price_variance_pct') }}
                      </button>
                    </th>
                    <th class="px-3 py-3 text-right font-medium">
                      <button
                        type="button"
                        class="font-medium text-ink-gray-7 hover:text-ink-gray-9"
                        data-sort-col="quality_pass_pct"
                        @click="toggleScorecardSort('quality_pass_pct')"
                      >
                        Calidad {{ sortArrow('quality_pass_pct') }}
                      </button>
                    </th>
                    <th class="px-4 py-3 text-right font-medium">
                      <button
                        type="button"
                        class="font-medium text-ink-gray-7 hover:text-ink-gray-9"
                        data-sort-col="total_spend"
                        @click="toggleScorecardSort('total_spend')"
                      >
                        Compra total {{ sortArrow('total_spend') }}
                      </button>
                    </th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-outline-gray-1 text-sm">
                  <tr
                    v-for="sup in sortedSuppliers"
                    :key="sup.supplier"
                    :data-supplier-row="sup.supplier"
                  >
                    <td class="px-4 py-3 align-top">
                      <div class="font-semibold text-ink-gray-9">
                        {{ sup.supplier_name }}
                      </div>
                      <p class="text-sm text-ink-gray-7">
                        {{ qty(sup.order_count) }}
                        {{ sup.order_count === 1 ? 'orden' : 'órdenes' }}
                        <template v-if="sup.deliveries_count > 0">
                          · {{ qty(sup.on_time_deliveries) }}/{{
                            qty(sup.deliveries_count)
                          }}
                          entregas a tiempo
                        </template>
                      </p>
                    </td>
                    <td class="px-3 py-3 align-top">
                      <div class="flex flex-wrap items-center gap-2">
                        <StatusChip
                          :label="`Grado ${sup.grade}`"
                          :tone="gradeTone(sup.grade)"
                          :data-grade-badge="sup.grade"
                        />
                        <span
                          class="tabular-nums font-semibold text-ink-gray-9"
                        >
                          {{ pct(sup.score) }}/100
                        </span>
                      </div>
                    </td>
                    <td class="px-3 py-3 text-right align-top tabular-nums">
                      <span
                        v-if="
                          sup.on_time_pct !== null &&
                          sup.on_time_pct !== undefined
                        "
                        class="font-medium text-ink-gray-9"
                      >
                        {{ pct(sup.on_time_pct) }}%
                      </span>
                      <span v-else class="text-ink-gray-7">Sin entregas</span>
                    </td>
                    <td class="px-3 py-3 text-right align-top tabular-nums">
                      <span
                        v-if="
                          sup.price_variance_pct !== null &&
                          sup.price_variance_pct !== undefined
                        "
                        :class="[
                          'font-medium',
                          Math.abs(sup.price_variance_pct) > 2
                            ? 'text-ink-red-7'
                            : 'text-ink-gray-9',
                        ]"
                      >
                        {{ signedPct(sup.price_variance_pct) }}
                      </span>
                      <span v-else class="text-ink-gray-7">Sin facturas</span>
                    </td>
                    <td class="px-3 py-3 text-right align-top tabular-nums">
                      <span
                        v-if="
                          sup.quality_pass_pct !== null &&
                          sup.quality_pass_pct !== undefined
                        "
                        class="font-medium text-ink-gray-9"
                      >
                        {{ pct(sup.quality_pass_pct) }}%
                      </span>
                      <span v-else class="text-ink-gray-7"
                        >Sin inspecciones</span
                      >
                    </td>
                    <td
                      class="px-4 py-3 text-right align-top tabular-nums font-semibold text-ink-gray-9"
                    >
                      {{
                        money(
                          sup.total_spend,
                          sup.currency || scorecardsCurrency,
                        )
                      }}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </template>
        </section>

        <section
          class="space-y-4"
          aria-label="Contratos marco vigentes"
          data-testid="blanket-orders-section"
        >
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 class="text-base font-semibold text-ink-gray-9">
                Contratos marco con proveedores
              </h2>
              <p class="text-sm text-ink-gray-7">
                Avance de consumo contra cantidad pactada y alertas de
                vencimiento.
              </p>
            </div>
            <StatusChip
              v-if="blanketKpis.expiring_soon_count > 0"
              :label="`${qty(blanketKpis.expiring_soon_count)} por vencer`"
              tone="warning"
              data-blanket-expiring-alert
            />
          </div>

          <EmptyState
            v-if="blanketError"
            role="alert"
            state="error"
            title="No pudimos cargar los contratos marco"
            :message="blanketError"
            action="Reintentar"
            data-testid="blanket-error"
            @action="loadBlanketOrders"
          />

          <div
            v-else-if="blanketLoading && !blanketData"
            role="status"
            aria-label="Cargando contratos marco…"
            class="h-32 animate-pulse rounded-7 bg-surface-gray-2"
            data-testid="blanket-loading"
          />

          <EmptyState
            v-else-if="!blanketContracts.length"
            title="Sin contratos marco activos"
            message="Cuando registres acuerdos de compra por volumen o precio pactado, aquí verás su consumo y vigencia."
            data-testid="blanket-empty"
          />

          <div v-else class="space-y-3" data-testid="blanket-list">
            <article
              v-for="contract in blanketContracts"
              :key="contract.name"
              :data-blanket-order="contract.name"
              class="space-y-3 rounded-7 border border-outline-gray-2 bg-surface-gray-1 p-4"
            >
              <div class="flex flex-wrap items-start justify-between gap-2">
                <div class="min-w-0">
                  <h3 class="text-base font-semibold text-ink-gray-9">
                    {{ contract.supplier_name }}
                  </h3>
                  <p class="text-sm text-ink-gray-7">
                    {{ contract.name }}
                    <template v-if="contract.from_date || contract.to_date">
                      · Vigencia
                      {{
                        contract.from_date ? dateLabel(contract.from_date) : '—'
                      }}
                      a
                      {{ contract.to_date ? dateLabel(contract.to_date) : '—' }}
                    </template>
                  </p>
                </div>
                <div class="flex flex-wrap items-center gap-2">
                  <StatusChip
                    :label="contract.status_label"
                    :tone="blanketStatusTone(contract.status)"
                  />
                  <StatusChip
                    v-if="contract.expiring_soon"
                    :label="daysRemainingLabel(contract.days_remaining)"
                    tone="warning"
                    data-contract-expiring-chip
                  />
                </div>
              </div>

              <div class="space-y-1.5">
                <div
                  class="flex flex-wrap items-baseline justify-between gap-2 text-sm tabular-nums"
                >
                  <span class="font-medium text-ink-gray-9">
                    {{ qty(contract.ordered_qty) }} de
                    {{ qty(contract.contracted_qty) }} unidades consumidas ({{
                      pct(contract.consumed_pct)
                    }}%)
                  </span>
                  <span class="text-ink-gray-7">
                    {{ money(contract.ordered_amount, blanketCurrency) }} /
                    {{ money(contract.contracted_amount, blanketCurrency) }}
                  </span>
                </div>
                <div
                  class="h-2.5 w-full overflow-hidden rounded-full bg-surface-gray-2"
                  role="progressbar"
                  :aria-valuenow="Math.min(100, contract.consumed_pct)"
                  aria-valuemin="0"
                  aria-valuemax="100"
                >
                  <div
                    class="h-full rounded-full transition-all duration-300"
                    :class="blanketBarClass(contract)"
                    :style="{
                      width: `${Math.min(100, Math.max(0, contract.consumed_pct))}%`,
                    }"
                  />
                </div>
              </div>
            </article>
          </div>
        </section>
      </template>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { call } from 'frappe-ui'
import {
  AppBar,
  Button,
  EmptyState,
  FilterChips,
  KpiGrid,
  KpiTile,
  Segmented,
  StatusChip,
} from '@/components/ui'
import { errorText } from '@/utils/errorText'
import {
  formatCurrency,
  formatLocaleDate,
  formatNumber,
  tenantCurrency,
} from '@/utils/tenantFormat'

const API = 'doco.workspaces.compras_comparar'

const TABS = [
  { value: 'comparar', label: 'Comparar cotizaciones' },
  { value: 'cotejo', label: 'Cotejo 3 vías' },
  { value: 'proveedores', label: 'Proveedores y contratos' },
]

const BASE_GRADE_CHIPS = [
  { value: '', label: 'Todos' },
  { value: 'A', label: 'Grado A' },
  { value: 'B', label: 'Grado B' },
  { value: 'C', label: 'Grado C' },
  { value: 'D', label: 'Grado D' },
]

const BASE_MATCH_CHIPS = [
  { value: '', label: 'Todas' },
  { value: 'coincide', label: 'Coincide' },
  { value: 'diferencia_cantidad', label: 'Dif. cantidad' },
  { value: 'diferencia_precio', label: 'Dif. precio' },
  { value: 'pendiente_recepcion', label: 'Sin recepción' },
  { value: 'pendiente_factura', label: 'Sin factura' },
]

const router = useRouter()

const activeTab = ref('comparar')

const itemFilter = ref('')
const quotesLoading = ref(false)
const quotesError = ref('')
const quotesData = ref(null)

const creatingQuotation = ref('')
const draftCreated = ref(null)
const draftError = ref('')

const poFilter = ref('')
const toleranceInput = ref(1)
const selectedMatchStatus = ref('')
const matchLoading = ref(false)
const matchError = ref('')
const matchData = ref(null)
const expandedOrders = ref(new Set())

const scorecardMonths = ref(6)
const selectedGrade = ref('')
const scorecardSortKey = ref('score')
const scorecardSortDir = ref('desc')
const scorecardsLoading = ref(false)
const scorecardsError = ref('')
const scorecardsData = ref(null)

const blanketLoading = ref(false)
const blanketError = ref('')
const blanketData = ref(null)

const activeLoading = computed(() => {
  if (activeTab.value === 'comparar') return quotesLoading.value
  if (activeTab.value === 'cotejo') return matchLoading.value
  return scorecardsLoading.value || blanketLoading.value
})

const quotesCurrency = computed(
  () => quotesData.value?.currency || tenantCurrency(),
)
const matchCurrency = computed(
  () => matchData.value?.currency || tenantCurrency(),
)
const canCreatePo = computed(() =>
  Boolean(quotesData.value?.capabilities?.create_po),
)

const quoteKpis = computed(
  () =>
    quotesData.value?.kpis || {
      open_quotations: 0,
      items_compared: 0,
      comparable_items: 0,
      total_potential_savings: 0,
      avg_savings_pct: 0,
    },
)

const matchKpis = computed(
  () =>
    matchData.value?.kpis || {
      total: 0,
      coincide: 0,
      discrepancy_count: 0,
      pending_count: 0,
      total_discrepancy_amount: 0,
    },
)

const filteredGroups = computed(() => {
  const groups = quotesData.value?.groups || []
  const needle = itemFilter.value.trim().toLowerCase()
  if (!needle) return groups
  return groups.filter(
    (g) =>
      String(g.item_code || '')
        .toLowerCase()
        .includes(needle) ||
      String(g.item_name || '')
        .toLowerCase()
        .includes(needle) ||
      String(g.request_for_quotation || '')
        .toLowerCase()
        .includes(needle),
  )
})

const matchStatusChips = computed(() => {
  const counts = matchData.value?.counts || {}
  const total = matchKpis.value.total || 0
  return BASE_MATCH_CHIPS.map((chip) => ({
    ...chip,
    count: chip.value ? counts[chip.value] ?? 0 : total,
  }))
})

const filteredMatchRows = computed(() => {
  const rows = matchData.value?.rows || []
  if (!selectedMatchStatus.value) return rows
  return rows.filter((row) => row.status === selectedMatchStatus.value)
})

const scorecardsCurrency = computed(
  () => scorecardsData.value?.currency || tenantCurrency(),
)
const blanketCurrency = computed(
  () => blanketData.value?.currency || tenantCurrency(),
)

const scorecardKpis = computed(
  () =>
    scorecardsData.value?.kpis || {
      total_suppliers: 0,
      grade_a_count: 0,
      grade_b_count: 0,
      grade_c_count: 0,
      grade_d_count: 0,
      avg_score: 0,
      avg_on_time_pct: null,
      total_spend: 0,
    },
)

const blanketKpis = computed(
  () =>
    blanketData.value?.kpis || {
      total_contracts: 0,
      active_contracts: 0,
      expiring_soon_count: 0,
      expired_count: 0,
      avg_consumed_pct: 0,
      total_contracted_amount: 0,
      total_ordered_amount: 0,
    },
)

const blanketContracts = computed(() => blanketData.value?.contracts || [])

const gradeFilterChips = computed(() => {
  const counts = scorecardsData.value?.grade_counts || {}
  const total = scorecardKpis.value.total_suppliers || 0
  return BASE_GRADE_CHIPS.map((chip) => ({
    ...chip,
    count: chip.value ? counts[chip.value] ?? 0 : total,
  }))
})

const sortedSuppliers = computed(() => {
  const list = [...(scorecardsData.value?.suppliers || [])]
  const filtered = selectedGrade.value
    ? list.filter((s) => s.grade === selectedGrade.value)
    : list
  const key = scorecardSortKey.value
  const dir = scorecardSortDir.value === 'asc' ? 1 : -1

  return filtered.sort((a, b) => {
    const rawA = a[key]
    const rawB = b[key]
    const missingA = rawA === null || rawA === undefined
    const missingB = rawB === null || rawB === undefined
    if (missingA && missingB)
      return String(a.supplier_name).localeCompare(String(b.supplier_name))
    if (missingA) return 1
    if (missingB) return -1
    const valA =
      key === 'price_variance_pct' ? Math.abs(Number(rawA)) : Number(rawA)
    const valB =
      key === 'price_variance_pct' ? Math.abs(Number(rawB)) : Number(rawB)
    if (valA !== valB) {
      if (key === 'price_variance_pct')
        return (valA - valB) * (dir === -1 ? 1 : -1)
      return (valA - valB) * dir
    }
    return String(a.supplier_name).localeCompare(String(b.supplier_name))
  })
})

function money(value, currency) {
  return formatCurrency(value, currency || tenantCurrency())
}

function qty(value) {
  return formatNumber(value ?? 0, { maximumFractionDigits: 2 }) || '0'
}

function signedQty(value) {
  const n = Number(value || 0)
  const formatted = qty(Math.abs(n))
  return n > 0 ? `+${formatted}` : n < 0 ? `-${formatted}` : '0'
}

function pct(value) {
  return formatNumber(value ?? 0, { maximumFractionDigits: 1 }) || '0'
}

function signedPct(value) {
  const n = Number(value || 0)
  const formatted = pct(Math.abs(n))
  if (n > 0) return `+${formatted}%`
  if (n < 0) return `-${formatted}%`
  return '0%'
}

function gradeTone(grade) {
  if (grade === 'A') return 'success'
  if (grade === 'B') return 'info'
  if (grade === 'C') return 'warning'
  return 'danger'
}

function blanketStatusTone(status) {
  if (status === 'vigente') return 'success'
  if (status === 'por_vencer') return 'warning'
  if (status === 'vencido') return 'danger'
  return 'neutral'
}

function blanketBarClass(contract) {
  if (contract.expired) return 'bg-surface-red-3'
  if (contract.expiring_soon) return 'bg-surface-amber-3'
  return 'bg-surface-green-7'
}

function daysRemainingLabel(days) {
  if (days === null || days === undefined) return 'Sin vencimiento'
  const n = Number(days)
  if (n === 0) return 'Vence hoy'
  if (n === 1) return 'Vence en 1 día'
  return `Vence en ${qty(n)} días`
}

function toggleScorecardSort(col) {
  if (scorecardSortKey.value === col) {
    scorecardSortDir.value = scorecardSortDir.value === 'desc' ? 'asc' : 'desc'
  } else {
    scorecardSortKey.value = col
    scorecardSortDir.value = 'desc'
  }
}

function sortArrow(col) {
  if (scorecardSortKey.value !== col) return ''
  return scorecardSortDir.value === 'asc' ? '↑' : '↓'
}

function dateLabel(value) {
  return formatLocaleDate(value)
}

function leadTimeLabel(days) {
  if (days === null || days === undefined || days === '') return 'Sin dato'
  const n = Number(days)
  if (!Number.isFinite(n)) return 'Sin dato'
  return n === 1 ? '1 día' : `${qty(n)} días`
}

function matchStatusTone(status) {
  if (status === 'coincide') return 'success'
  if (status === 'diferencia_cantidad' || status === 'diferencia_precio')
    return 'danger'
  return 'warning'
}

function openRoute(route) {
  if (route) router.push(route)
}

function toggleOrderLines(poName) {
  const next = new Set(expandedOrders.value)
  if (next.has(poName)) next.delete(poName)
  else next.add(poName)
  expandedOrders.value = next
}

async function loadQuotes() {
  quotesLoading.value = true
  quotesError.value = ''
  try {
    const params = {}
    const code = itemFilter.value.trim()
    if (code) params.item_code = code
    quotesData.value = await call(
      `${API}.listar_comparativo_cotizaciones`,
      params,
    )
  } catch (err) {
    quotesError.value = errorText(
      err,
      'No se pudieron cargar las cotizaciones de proveedor.',
    )
  } finally {
    quotesLoading.value = false
  }
}

async function createDraftPo(quotationName) {
  if (!quotationName || creatingQuotation.value) return
  creatingQuotation.value = quotationName
  draftError.value = ''
  draftCreated.value = null
  try {
    draftCreated.value = await call(
      `${API}.crear_borrador_orden_desde_cotizacion`,
      {
        supplier_quotation: quotationName,
      },
    )
  } catch (err) {
    draftError.value = errorText(
      err,
      'No se pudo crear el borrador de la orden de compra.',
    )
  } finally {
    creatingQuotation.value = ''
  }
}

async function loadMatch() {
  matchLoading.value = true
  matchError.value = ''
  try {
    const params = {
      tolerance_pct: Number.isFinite(Number(toleranceInput.value))
        ? Number(toleranceInput.value)
        : 1,
    }
    const po = poFilter.value.trim()
    if (po) params.purchase_order = po
    matchData.value = await call(`${API}.verificar_tres_vias`, params)
  } catch (err) {
    matchError.value = errorText(
      err,
      'No se pudo verificar el cotejo a 3 vías.',
    )
  } finally {
    matchLoading.value = false
  }
}

async function loadScorecards() {
  scorecardsLoading.value = true
  scorecardsError.value = ''
  try {
    scorecardsData.value = await call(`${API}.evaluacion_proveedores`, {
      months: Number(scorecardMonths.value) || 6,
    })
  } catch (err) {
    scorecardsError.value = errorText(
      err,
      'No se pudo cargar la evaluación de proveedores.',
    )
  } finally {
    scorecardsLoading.value = false
  }
}

async function loadBlanketOrders() {
  blanketLoading.value = true
  blanketError.value = ''
  try {
    blanketData.value = await call(`${API}.contratos_marco_proveedores`, {})
  } catch (err) {
    blanketError.value = errorText(
      err,
      'No se pudieron cargar los contratos marco.',
    )
  } finally {
    blanketLoading.value = false
  }
}

function loadVendorDepth() {
  loadScorecards()
  loadBlanketOrders()
}

function switchTab(tab) {
  activeTab.value = tab
  if (tab === 'cotejo' && !matchData.value && !matchLoading.value) {
    loadMatch()
  }
  if (tab === 'proveedores') {
    if (!scorecardsData.value && !scorecardsLoading.value) loadScorecards()
    if (!blanketData.value && !blanketLoading.value) loadBlanketOrders()
  }
}

onMounted(loadQuotes)
</script>
