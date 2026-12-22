<template>
  <div
    class="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto bg-surface-base"
    data-inventario-valuacion
  >
    <AppBar
      title="Valor del inventario"
      context="Inventario"
      :back="{ name: 'Inventario' }"
      back-label="Volver a Inventario"
      :loading="activeLoading"
    />

    <div
      class="mx-auto w-full max-w-5xl flex-1 space-y-5 px-4 pb-24 pt-3 sm:px-6 lg:pb-12"
    >
      <Segmented
        v-model="activeTab"
        :options="TAB_OPTIONS"
        label="Sección de valuación"
        data-valuacion-tabs
      />

      <section
        v-if="activeTab === 'antiguedad'"
        class="space-y-5"
        aria-label="Antigüedad y valor"
        data-tab-antiguedad
      >
        <div
          class="flex flex-col gap-3 rounded-7 border border-outline-gray-2 bg-surface-gray-1 p-3 sm:flex-row sm:items-end sm:justify-between"
        >
          <div class="grid flex-1 grid-cols-1 gap-3 sm:grid-cols-2">
            <label
              class="flex flex-col gap-1 text-xs font-medium text-ink-gray-7"
            >
              Bodega
              <select
                v-model="selectedWarehouse"
                data-warehouse-filter
                class="min-h-10 rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-sm text-ink-gray-9"
              >
                <option value="">Todas las bodegas</option>
                <option
                  v-for="wh in warehouseOptions"
                  :key="wh.value"
                  :value="wh.value"
                >
                  {{ wh.label }}
                </option>
              </select>
            </label>
            <label
              class="flex flex-col gap-1 text-xs font-medium text-ink-gray-7"
            >
              Marcar como quieto después de
              <select
                v-model.number="deadStockDays"
                data-dead-days-filter
                class="min-h-10 rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-sm text-ink-gray-9"
              >
                <option :value="60">60 días</option>
                <option :value="90">90 días</option>
                <option :value="180">180 días</option>
              </select>
            </label>
          </div>
          <div class="flex items-center gap-2">
            <Button
              label="Exportar CSV"
              variant="subtle"
              :disabled="!filteredDeadStock.length"
              data-export-csv
              @click="exportCsv"
            />
          </div>
        </div>

        <p
          v-if="agingError"
          role="alert"
          class="rounded-7 bg-surface-red-1 p-4 text-sm text-ink-red-7"
          data-aging-error
        >
          {{ agingError }}
        </p>

        <div
          v-else-if="agingLoading && !aging"
          role="status"
          aria-label="Cargando valor del inventario…"
          class="space-y-3"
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

        <template v-else-if="aging">
          <KpiGrid data-aging-kpis>
            <KpiTile
              label="Valor en inventario"
              :value="money(aging.total_value, agingCurrency)"
              :hint="itemsCountHint"
            />
            <KpiTile
              :label="`+${aging.dead_stock_days} días quieto`"
              :value="money(aging.dead_stock_value, agingCurrency)"
              :hint="`${formatNum(aging.dead_stock_pct)}% del inventario`"
              :tone="aging.dead_stock_value > 0 ? 'danger' : 'neutral'"
            />
            <KpiTile
              label="Rotación lenta"
              :value="money(aging.slow_moving_value, agingCurrency)"
              :hint="`${formatNum(aging.slow_moving_pct)}% con más de 60 días`"
              :tone="aging.slow_moving_value > 0 ? 'warning' : 'neutral'"
            />
            <KpiTile
              label="Edad promedio"
              :value="`${formatNum(aging.weighted_avg_age)} d`"
              hint="Tiempo promedio en bodega"
            />
          </KpiGrid>

          <section
            class="rounded-7 border border-outline-gray-2 bg-surface-base p-4"
            aria-label="Distribución por antigüedad"
            data-aging-buckets
          >
            <div
              class="mb-3 flex flex-wrap items-baseline justify-between gap-2"
            >
              <h2 class="text-base font-semibold text-ink-gray-9">
                Antigüedad del inventario
              </h2>
              <span class="text-xs text-ink-gray-6">
                Corte al {{ aging.as_of_date }}
              </span>
            </div>
            <ul class="space-y-3">
              <li
                v-for="bucket in aging.buckets"
                :key="bucket.key"
                :data-bucket="bucket.key"
                class="space-y-1"
              >
                <div class="flex items-baseline justify-between gap-2 text-sm">
                  <span class="font-medium text-ink-gray-9">
                    {{ bucket.label }}
                  </span>
                  <span class="tabular-nums text-ink-gray-7">
                    <strong class="font-semibold text-ink-gray-9">
                      {{ money(bucket.value, agingCurrency) }}
                    </strong>
                    · {{ formatNum(bucket.pct) }}% ·
                    {{ formatQty(bucket.qty) }} pzas
                  </span>
                </div>
                <div
                  class="h-2.5 w-full overflow-hidden rounded-full bg-surface-gray-2"
                >
                  <div
                    class="h-full rounded-full transition-all duration-300"
                    :class="BUCKET_BAR_CLASS[bucket.key] || 'bg-surface-gray-5'"
                    :style="{
                      width: `${Math.min(100, Math.max(0, bucket.pct))}%`,
                    }"
                  />
                </div>
              </li>
            </ul>
          </section>

          <section
            class="space-y-3"
            aria-label="Productos sin movimiento"
            data-dead-stock-section
          >
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 class="text-base font-semibold text-ink-gray-9">
                  Productos quietos (+{{ aging.dead_stock_days }} días)
                </h2>
                <p class="text-xs text-ink-gray-7">
                  Mercancía que lleva tiempo guardada y tiene dinero detenido.
                </p>
              </div>
              <StatusChip
                v-if="filteredDeadStock.length"
                :label="`${filteredDeadStock.length} por revisar`"
                tone="danger"
              />
            </div>

            <EmptyState
              v-if="!filteredDeadStock.length"
              state="empty"
              title="Todo tu inventario está en movimiento"
              :message="`No hay productos con más de ${aging.dead_stock_days} días quietos en esta vista.`"
            />

            <div
              v-else
              class="overflow-hidden rounded-7 border border-outline-gray-2 bg-surface-base"
            >
              <ul
                class="divide-y divide-outline-gray-1 sm:hidden"
                data-dead-stock-cards
              >
                <li
                  v-for="item in filteredDeadStock"
                  :key="`${item.item_code}::${item.warehouse}`"
                  class="space-y-1.5 p-4"
                  data-dead-stock-row
                >
                  <div class="flex items-start justify-between gap-2">
                    <div class="min-w-0">
                      <p class="font-medium text-ink-gray-9">
                        {{ item.item_name }}
                      </p>
                      <p class="text-xs text-ink-gray-7">
                        {{ item.item_code }} ·
                        {{ warehouseLabel(item.warehouse) }}
                      </p>
                    </div>
                    <StatusChip
                      :label="`${item.oldest_age_days} días`"
                      tone="danger"
                    />
                  </div>
                  <div class="flex items-baseline justify-between text-sm">
                    <span class="text-ink-gray-7">
                      {{ formatQty(item.dead_stock_qty) }}
                      {{ item.stock_uom || 'pzas' }} quietas
                    </span>
                    <span class="font-semibold tabular-nums text-ink-red-7">
                      {{ money(item.dead_stock_value, agingCurrency) }}
                    </span>
                  </div>
                  <div
                    class="flex flex-wrap items-center gap-1.5 pt-1"
                    data-dead-stock-actions
                  >
                    <Button
                      label="Trasladar"
                      variant="subtle"
                      size="sm"
                      :data-action-trasladar="item.item_code"
                      @click="openDeadStockAction(item, 'trasladar')"
                    />
                    <Button
                      label="Liquidar"
                      variant="subtle"
                      size="sm"
                      :data-action-liquidar="item.item_code"
                      @click="openDeadStockAction(item, 'liquidar')"
                    />
                    <Button
                      label="Reorden"
                      variant="ghost"
                      size="sm"
                      :data-action-reorden="item.item_code"
                      @click="openDeadStockAction(item, 'reorden')"
                    />
                  </div>
                </li>
              </ul>

              <div
                class="hidden overflow-x-auto sm:block"
                data-dead-stock-table
              >
                <table class="w-full text-left text-sm">
                  <thead>
                    <tr
                      class="border-b border-outline-gray-2 bg-surface-gray-1 text-xs font-medium text-ink-gray-6"
                    >
                      <th class="px-4 py-2.5">Producto</th>
                      <th class="px-4 py-2.5">Bodega</th>
                      <th class="px-4 py-2.5 text-right">Piezas quietas</th>
                      <th class="px-4 py-2.5 text-right">Días sin mover</th>
                      <th class="px-4 py-2.5 text-right">Valor detenido</th>
                      <th class="px-4 py-2.5 text-right">Acciones</th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-outline-gray-1">
                    <tr
                      v-for="item in filteredDeadStock"
                      :key="`${item.item_code}::${item.warehouse}`"
                      data-dead-stock-row
                      class="hover:bg-surface-gray-1"
                    >
                      <td class="px-4 py-3">
                        <p class="font-medium text-ink-gray-9">
                          {{ item.item_name }}
                        </p>
                        <p class="text-xs text-ink-gray-7">
                          {{ item.item_code }}
                        </p>
                      </td>
                      <td class="px-4 py-3 text-ink-gray-7">
                        {{ warehouseLabel(item.warehouse) }}
                      </td>
                      <td
                        class="px-4 py-3 text-right tabular-nums text-ink-gray-9"
                      >
                        {{ formatQty(item.dead_stock_qty) }}
                        <span
                          v-if="item.stock_uom"
                          class="text-xs text-ink-gray-7"
                        >
                          {{ item.stock_uom }}
                        </span>
                      </td>
                      <td class="px-4 py-3 text-right tabular-nums">
                        <StatusChip
                          :label="`${item.oldest_age_days} d`"
                          tone="danger"
                        />
                      </td>
                      <td
                        class="px-4 py-3 text-right font-semibold tabular-nums text-ink-red-7"
                      >
                        {{ money(item.dead_stock_value, agingCurrency) }}
                      </td>
                      <td class="px-4 py-3 text-right">
                        <div
                          class="flex flex-wrap justify-end gap-1"
                          data-dead-stock-actions
                        >
                          <Button
                            label="Trasladar"
                            variant="subtle"
                            size="sm"
                            :data-action-trasladar="item.item_code"
                            @click="openDeadStockAction(item, 'trasladar')"
                          />
                          <Button
                            label="Liquidar"
                            variant="subtle"
                            size="sm"
                            :data-action-liquidar="item.item_code"
                            @click="openDeadStockAction(item, 'liquidar')"
                          />
                          <Button
                            label="Reorden"
                            variant="ghost"
                            size="sm"
                            :data-action-reorden="item.item_code"
                            @click="openDeadStockAction(item, 'reorden')"
                          />
                        </div>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        </template>
      </section>

      <section
        v-else-if="activeTab === 'gastos'"
        class="space-y-5"
        aria-label="Gastos adicionales de compra"
        data-tab-gastos
      >
        <p class="text-sm text-ink-gray-7">
          Reparte flete, aduana o seguro entre los productos que recibiste para
          que tu costo refleje lo que realmente pagaste.
        </p>

        <p
          v-if="receiptsError"
          role="alert"
          class="rounded-7 bg-surface-red-1 p-4 text-sm text-ink-red-7"
          data-receipts-error
        >
          {{ receiptsError }}
        </p>

        <div
          v-else-if="receiptsLoading && !receiptsData"
          role="status"
          aria-label="Cargando recepciones…"
          class="space-y-3"
        >
          <div
            v-for="n in 4"
            :key="n"
            class="h-16 animate-pulse rounded-7 bg-surface-gray-2"
          />
        </div>

        <template v-else-if="receiptsData">
          <div
            v-if="submitSuccess"
            role="status"
            class="space-y-2 rounded-7 border border-outline-gray-2 bg-surface-green-2 p-4 text-sm text-ink-green-8"
            data-lcv-success
          >
            <p class="font-semibold">
              Gastos aplicados al costo correctamente ({{
                submitSuccess.voucher
              }})
            </p>
            <p>
              Se repartieron
              <strong class="tabular-nums">{{
                money(submitSuccess.total_charges, landedCurrency)
              }}</strong>
              entre {{ submitSuccess.items.length }} producto(s).
            </p>
          </div>

          <p
            v-if="submitError"
            role="alert"
            class="rounded-7 bg-surface-red-1 p-4 text-sm text-ink-red-7"
            data-lcv-error
          >
            {{ submitError }}
          </p>

          <p
            v-if="!receiptsData.can_apply_landed_cost"
            class="rounded-7 bg-surface-amber-2 p-3 text-sm text-ink-amber-8"
            data-lcv-readonly
          >
            Puedes simular el reparto, pero solo un encargado de inventario o
            contabilidad puede guardar el cambio en el costo.
          </p>

          <section class="space-y-2" aria-label="Recepciones de compra">
            <h2 class="text-base font-semibold text-ink-gray-9">
              1. Elige las recepciones de compra
            </h2>
            <EmptyState
              v-if="!receiptsData.receipts.length"
              state="empty"
              title="No hay recepciones confirmadas"
              message="Cuando confirmes una recepción de compra aparecerá aquí para repartir sus gastos."
            />
            <ul
              v-else
              class="divide-y divide-outline-gray-1 overflow-hidden rounded-7 border border-outline-gray-2 bg-surface-base"
              data-receipt-list
            >
              <li v-for="rec in receiptsData.receipts" :key="rec.name">
                <label
                  class="flex min-h-14 cursor-pointer items-center gap-3 px-4 py-3 hover:bg-surface-gray-1"
                  :data-receipt-option="rec.name"
                >
                  <input
                    v-model="selectedReceipts"
                    type="checkbox"
                    :value="rec.name"
                    class="size-5 rounded border-outline-gray-3"
                  />
                  <div class="min-w-0 flex-1">
                    <p class="truncate font-medium text-ink-gray-9">
                      {{ rec.supplier_name || rec.name }}
                    </p>
                    <p class="text-xs text-ink-gray-7">
                      {{ rec.name }} · {{ rec.posting_date }} ·
                      {{ rec.item_count }}
                      {{ rec.item_count === 1 ? 'producto' : 'productos' }}
                    </p>
                  </div>
                  <span
                    class="whitespace-nowrap font-semibold tabular-nums text-ink-gray-9"
                  >
                    {{ money(rec.grand_total, landedCurrency) }}
                  </span>
                </label>
              </li>
            </ul>
          </section>

          <section class="space-y-3" aria-label="Gastos por repartir">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h2 class="text-base font-semibold text-ink-gray-9">
                2. Agrega flete, aduana o seguro
              </h2>
              <div class="flex flex-wrap gap-1.5">
                <button
                  v-for="preset in CHARGE_PRESETS"
                  :key="preset"
                  type="button"
                  class="press rounded-full border border-outline-gray-2 bg-surface-gray-1 px-3 py-1 text-xs font-medium text-ink-gray-8 hover:bg-surface-gray-2"
                  @click="addCharge(preset)"
                >
                  + {{ preset }}
                </button>
              </div>
            </div>

            <div class="space-y-2" data-charges-list>
              <div
                v-for="(charge, idx) in charges"
                :key="charge.id"
                class="grid grid-cols-1 gap-2 rounded-7 border border-outline-gray-2 bg-surface-base p-3 sm:grid-cols-12 sm:items-end"
                data-charge-row
              >
                <label
                  class="flex flex-col gap-1 text-xs font-medium text-ink-gray-7 sm:col-span-5"
                >
                  Concepto
                  <input
                    v-model="charge.description"
                    type="text"
                    placeholder="Ej. Flete de importación"
                    class="min-h-10 rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-sm text-ink-gray-9"
                    :data-charge-desc="idx"
                  />
                </label>
                <label
                  class="flex flex-col gap-1 text-xs font-medium text-ink-gray-7 sm:col-span-3"
                >
                  Monto
                  <input
                    v-model.number="charge.amount"
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="0.00"
                    class="min-h-10 rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-right text-sm tabular-nums text-ink-gray-9"
                    :data-charge-amount="idx"
                  />
                </label>
                <label
                  v-if="receiptsData.expense_accounts.length"
                  class="flex flex-col gap-1 text-xs font-medium text-ink-gray-7 sm:col-span-3"
                >
                  Cuenta de gasto
                  <select
                    v-model="charge.expense_account"
                    class="min-h-10 rounded-6 border border-outline-gray-2 bg-surface-base px-2 text-sm text-ink-gray-9"
                  >
                    <option
                      v-for="acc in receiptsData.expense_accounts"
                      :key="acc.value"
                      :value="acc.value"
                    >
                      {{ acc.label }}
                    </option>
                  </select>
                </label>
                <div class="flex justify-end sm:col-span-1">
                  <button
                    v-if="charges.length > 1"
                    type="button"
                    class="press min-h-10 rounded-6 px-2 text-xs text-ink-red-7 hover:bg-surface-red-1"
                    aria-label="Quitar gasto"
                    @click="removeCharge(idx)"
                  >
                    Quitar
                  </button>
                </div>
              </div>
            </div>
          </section>

          <section class="space-y-3" aria-label="Método de reparto">
            <h2 class="text-base font-semibold text-ink-gray-9">
              3. Cómo repartir el gasto
            </h2>
            <Segmented
              v-model="distributeBy"
              :options="DISTRIBUTE_OPTIONS"
              label="Cómo repartir el gasto"
              data-distribute-mode
            />
          </section>

          <section
            v-if="preview"
            class="space-y-3 rounded-7 border border-outline-gray-2 bg-surface-base p-4"
            aria-label="Vista previa del nuevo costo"
            data-lcv-preview
          >
            <div class="flex flex-wrap items-baseline justify-between gap-2">
              <h2 class="text-base font-semibold text-ink-gray-9">
                Vista previa del nuevo costo
              </h2>
              <span class="text-sm font-semibold tabular-nums text-ink-gray-9">
                Total extra: {{ money(preview.totalCharges, landedCurrency) }}
              </span>
            </div>

            <div class="overflow-x-auto">
              <table class="w-full text-left text-sm">
                <thead>
                  <tr
                    class="border-b border-outline-gray-2 text-xs font-medium text-ink-gray-6"
                  >
                    <th class="py-2 pr-3">Producto</th>
                    <th class="py-2 pr-3 text-right">Cantidad</th>
                    <th class="py-2 pr-3 text-right">Costo actual</th>
                    <th class="py-2 pr-3 text-right">Gasto extra</th>
                    <th class="py-2 text-right">Nuevo costo unit.</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-outline-gray-1">
                  <tr
                    v-for="row in preview.items"
                    :key="`${row.purchase_receipt}::${row.receipt_document_item || row.item_code}`"
                    data-preview-row
                  >
                    <td class="py-2.5 pr-3">
                      <p class="font-medium text-ink-gray-9">
                        {{ row.item_name }}
                      </p>
                      <p class="text-xs text-ink-gray-7">
                        {{ row.item_code }}
                      </p>
                    </td>
                    <td
                      class="py-2.5 pr-3 text-right tabular-nums text-ink-gray-7"
                    >
                      {{ formatQty(row.qty) }}
                    </td>
                    <td
                      class="py-2.5 pr-3 text-right tabular-nums text-ink-gray-7"
                    >
                      {{ money(row.originalRate, landedCurrency) }}
                    </td>
                    <td
                      class="py-2.5 pr-3 text-right tabular-nums text-ink-amber-8"
                    >
                      +{{ money(row.applicableCharges, landedCurrency) }}
                    </td>
                    <td class="py-2.5 text-right tabular-nums">
                      <span class="font-semibold text-ink-gray-9">
                        {{ money(row.newRate, landedCurrency) }}
                      </span>
                      <span class="ml-1 text-xs text-ink-gray-6">
                        (+{{ formatNum(row.increasePct) }}%)
                      </span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div
              class="flex flex-col gap-2 pt-2 sm:flex-row sm:items-center sm:justify-between"
            >
              <p class="text-xs text-ink-gray-7">
                El costo anterior era
                <strong class="tabular-nums">{{
                  money(preview.totalOriginalAmount, landedCurrency)
                }}</strong>
                y quedará en
                <strong class="tabular-nums">{{
                  money(preview.totalNewAmount, landedCurrency)
                }}</strong
                >.
              </p>
              <Button
                label="Aplicar gastos al costo"
                variant="solid"
                :loading="submitting"
                :disabled="!canSubmit"
                data-submit-lcv
                @click="submitLandedCost"
              />
            </div>
          </section>
        </template>
      </section>

      <InventarioAccionesPanel
        v-else
        variant="queue"
        :company="aging?.company || ''"
        :currency="agingCurrency"
        :initial-warehouse="selectedWarehouse"
        data-tab-surtido
      />
    </div>

    <InventarioAccionesPanel
      v-model:open="actionDrawerOpen"
      variant="drawer"
      :action-mode="actionMode"
      :item="activeActionItem"
      :warehouses="warehouseOptions"
      :company="aging?.company || ''"
      :currency="agingCurrency"
    />
  </div>
</template>

<script>
const FORMULA_PREFIX = /^[=+\-@\t\r]/

export function previewLandedCost(items, charges, distributeBy = 'Amount') {
  if (!Array.isArray(items) || !items.length) return null
  const validCharges = (charges || [])
    .map((c) => ({
      description: String(c?.description || 'Gasto adicional').trim(),
      amountCents: Math.round((Number(c?.amount) || 0) * 100),
    }))
    .filter((c) => c.amountCents > 0)

  const totalChargesCents = validCharges.reduce(
    (sum, c) => sum + c.amountCents,
    0,
  )
  if (totalChargesCents <= 0) return null

  // The server leaves the cost out for who may not see it: the charge still
  // splits by pieces, and every figure that needs the cost stays missing.
  const costKnown = items.every((it) => it.rate != null || it.amount != null)
  const withCost = (value) => (costKnown ? value : null)

  const normalized = items
    .map((it) => {
      const qty = Number(it.qty) || 0
      const rate = Number(it.rate) || 0
      const amount =
        it.amount !== undefined && it.amount !== null
          ? Number(it.amount)
          : qty * rate
      return {
        ...it,
        qty,
        originalRate: rate,
        originalAmountCents: Math.round(amount * 100),
      }
    })
    .filter((it) => it.qty > 0)

  if (!normalized.length) return null

  const weights = normalized.map((it) =>
    distributeBy === 'Qty' ? it.qty : it.originalAmountCents,
  )
  const totalWeight = weights.reduce((sum, w) => sum + w, 0)
  if (totalWeight <= 0) return null

  const allocCents = weights.map((w) =>
    Math.round((totalChargesCents * w) / totalWeight),
  )
  const allocatedSum = allocCents.reduce((sum, c) => sum + c, 0)
  const remainder = totalChargesCents - allocatedSum
  if (remainder !== 0) {
    let largestIdx = 0
    for (let i = 1; i < weights.length; i += 1) {
      if (weights[i] > weights[largestIdx]) largestIdx = i
    }
    allocCents[largestIdx] += remainder
  }

  let totalOrigCents = 0
  let totalNewCents = 0
  const outItems = normalized.map((it, idx) => {
    const chargeCents = allocCents[idx]
    const newAmtCents = it.originalAmountCents + chargeCents
    totalOrigCents += it.originalAmountCents
    totalNewCents += newAmtCents
    const applicableCharges = chargeCents / 100
    const unitDelta = applicableCharges / it.qty
    const newRate = newAmtCents / 100 / it.qty
    const increasePct =
      it.originalAmountCents > 0
        ? Math.round((chargeCents / it.originalAmountCents) * 10000) / 100
        : 0
    return {
      ...it,
      originalRate: withCost(it.originalRate),
      originalAmount: withCost(it.originalAmountCents / 100),
      applicableCharges,
      unitDelta: Math.round(unitDelta * 10000) / 10000,
      newRate: withCost(Math.round(newRate * 10000) / 10000),
      newAmount: withCost(newAmtCents / 100),
      increasePct: withCost(increasePct),
    }
  })

  return {
    distributeBy,
    totalCharges: totalChargesCents / 100,
    totalOriginalAmount: withCost(totalOrigCents / 100),
    totalNewAmount: withCost(totalNewCents / 100),
    items: outItems,
  }
}

function escapeCsvCell(value) {
  let text = String(value ?? '')
  if (FORMULA_PREFIX.test(text)) text = `'${text}`
  if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`
  return text
}

export function buildDeadStockCsv(items) {
  const header = [
    'Producto',
    'Código',
    'Bodega',
    'Piezas quietas',
    'Días sin movimiento',
    'Valor detenido',
    'Último movimiento',
  ]
  const lines = [header.map(escapeCsvCell).join(',')]
  for (const row of items || []) {
    lines.push(
      [
        row.item_name || row.item_code,
        row.item_code,
        row.warehouse,
        row.dead_stock_qty,
        row.oldest_age_days,
        row.dead_stock_value,
        row.last_movement_date || '',
      ]
        .map(escapeCsvCell)
        .join(','),
    )
  }
  return `\uFEFF${lines.join('\r\n')}`
}
</script>

<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import { call } from 'frappe-ui'
import {
  AppBar,
  Button,
  EmptyState,
  KpiGrid,
  KpiTile,
  Segmented,
  StatusChip,
} from '@/components/ui'
import { errorText } from '@/utils/errorText'
import {
  formatCurrency,
  formatNumber,
  tenantCurrency,
} from '@/utils/tenantFormat'
import InventarioAccionesPanel from '@/components/inventario/InventarioAccionesPanel.vue'

const API_BASE = 'doco.workspaces.valuacion_landed_cost'

const TAB_OPTIONS = [
  { value: 'antiguedad', label: 'Antigüedad y valor' },
  { value: 'gastos', label: 'Gastos adicionales' },
  { value: 'surtido', label: 'Surtido y traslados' },
]

const DISTRIBUTE_OPTIONS = [
  { value: 'Amount', label: 'Por monto' },
  { value: 'Qty', label: 'Por cantidad' },
]

const CHARGE_PRESETS = ['Flete', 'Aduana', 'Seguro', 'Maniobras']

const BUCKET_BAR_CLASS = {
  '0-30': 'bg-surface-green-3',
  '31-60': 'bg-surface-blue-3',
  '61-90': 'bg-surface-amber-3',
  '90+': 'bg-surface-red-3',
}

const activeTab = ref('antiguedad')
const selectedWarehouse = ref('')
const deadStockDays = ref(90)

const aging = ref(null)
const agingLoading = ref(false)
const agingError = ref('')

const actionDrawerOpen = ref(false)
const actionMode = ref('trasladar')
const activeActionItem = ref(null)

function openDeadStockAction(item, mode) {
  activeActionItem.value = item
  actionMode.value = mode
  actionDrawerOpen.value = true
}

const receiptsData = ref(null)
const receiptsLoading = ref(false)
const receiptsError = ref('')

const selectedReceipts = ref([])
const distributeBy = ref('Amount')
let nextChargeId = 1
const charges = ref([
  { id: nextChargeId++, description: 'Flete', amount: '', expense_account: '' },
])

const submitting = ref(false)
const submitError = ref('')
const submitSuccess = ref(null)
const pendingRequestId = ref('')

const activeLoading = computed(() =>
  activeTab.value === 'antiguedad' ? agingLoading.value : receiptsLoading.value,
)

const agingCurrency = computed(() => aging.value?.currency || tenantCurrency())
const landedCurrency = computed(
  () =>
    receiptsData.value?.currency || aging.value?.currency || tenantCurrency(),
)

const warehouseOptions = computed(() => aging.value?.warehouses || [])
const warehouseLabelMap = computed(() => {
  const map = new Map()
  for (const wh of warehouseOptions.value) map.set(wh.value, wh.label)
  return map
})

const filteredDeadStock = computed(() => {
  const list = aging.value?.dead_stock_items || []
  if (!selectedWarehouse.value) return list
  return list.filter((it) => it.warehouse === selectedWarehouse.value)
})

const itemsCountHint = computed(() => {
  const count = aging.value?.items?.length || 0
  return count === 1
    ? '1 producto con existencia'
    : `${count} productos con existencia`
})

const selectedReceiptItems = computed(() => {
  const wanted = new Set(selectedReceipts.value)
  const out = []
  for (const rec of receiptsData.value?.receipts || []) {
    if (!wanted.has(rec.name)) continue
    for (const item of rec.items || []) out.push(item)
  }
  return out
})

const preview = computed(() =>
  previewLandedCost(
    selectedReceiptItems.value,
    charges.value,
    distributeBy.value,
  ),
)

const canSubmit = computed(
  () =>
    Boolean(receiptsData.value?.can_apply_landed_cost) &&
    selectedReceipts.value.length > 0 &&
    Boolean(preview.value) &&
    !submitting.value,
)

function money(value, currency) {
  return formatCurrency(value, currency || tenantCurrency())
}

// A missing figure is one the server keeps from this person, not a zero.
function formatNum(value) {
  if (value === null || value === undefined) return '—'
  return formatNumber(Number(value) || 0, { maximumFractionDigits: 1 })
}

function formatQty(value) {
  return formatNumber(Number(value) || 0, { maximumFractionDigits: 2 })
}

function warehouseLabel(name) {
  return warehouseLabelMap.value.get(name) || name
}

function defaultAccount() {
  const accounts = receiptsData.value?.expense_accounts || []
  return (accounts.find((a) => a.default) || accounts[0])?.value || ''
}

function addCharge(label = '') {
  charges.value.push({
    id: nextChargeId++,
    description: label,
    amount: '',
    expense_account: defaultAccount(),
  })
}

function removeCharge(index) {
  charges.value.splice(index, 1)
}

function makeRequestId() {
  if (globalThis.crypto?.randomUUID)
    return `lcv-${globalThis.crypto.randomUUID()}`
  return `lcv-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

let agingSeq = 0
async function loadAging() {
  const seq = ++agingSeq
  agingLoading.value = true
  agingError.value = ''
  try {
    const params = { dead_stock_days: deadStockDays.value }
    if (selectedWarehouse.value) params.warehouse = selectedWarehouse.value
    const res = await call(`${API_BASE}.antiguedad_inventario`, params)
    if (seq === agingSeq) aging.value = res
  } catch (err) {
    if (seq === agingSeq) {
      agingError.value =
        errorText(err) || 'No se pudo cargar el valor del inventario.'
    }
  } finally {
    if (seq === agingSeq) agingLoading.value = false
  }
}

let receiptsSeq = 0
async function loadReceipts() {
  const seq = ++receiptsSeq
  receiptsLoading.value = true
  receiptsError.value = ''
  try {
    const res = await call(`${API_BASE}.recibos_para_gastos_importacion`, {
      limit: 30,
    })
    if (seq !== receiptsSeq) return
    receiptsData.value = res
    const defAcc = defaultAccount()
    if (defAcc) {
      for (const ch of charges.value) {
        if (!ch.expense_account) ch.expense_account = defAcc
      }
    }
  } catch (err) {
    if (seq === receiptsSeq) {
      receiptsError.value =
        errorText(err) || 'No se pudieron cargar las recepciones de compra.'
    }
  } finally {
    if (seq === receiptsSeq) receiptsLoading.value = false
  }
}

function exportCsv() {
  if (!filteredDeadStock.value.length) return
  const csv = buildDeadStockCsv(filteredDeadStock.value)
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `inventario-sin-movimiento-${aging.value?.as_of_date || 'hoy'}.csv`
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

async function submitLandedCost() {
  if (!canSubmit.value) return
  submitting.value = true
  submitError.value = ''
  submitSuccess.value = null
  if (!pendingRequestId.value) pendingRequestId.value = makeRequestId()

  const payloadCharges = charges.value
    .filter((c) => Number(c.amount) > 0)
    .map((c) => ({
      description: String(c.description || 'Gasto adicional').trim(),
      amount: Number(c.amount),
      expense_account: c.expense_account || defaultAccount(),
    }))

  try {
    const res = await call(`${API_BASE}.aplicar_gastos_adicionales`, {
      company: receiptsData.value.company,
      purchase_receipts: JSON.stringify(selectedReceipts.value),
      charges: JSON.stringify(payloadCharges),
      distribute_by: distributeBy.value,
      request_id: pendingRequestId.value,
    })
    submitSuccess.value = res
    pendingRequestId.value = ''
    selectedReceipts.value = []
    charges.value = [
      {
        id: nextChargeId++,
        description: 'Flete',
        amount: '',
        expense_account: defaultAccount(),
      },
    ]
    await loadAging()
  } catch (err) {
    submitError.value =
      errorText(err) || 'No se pudieron aplicar los gastos adicionales.'
  } finally {
    submitting.value = false
  }
}

watch([selectedWarehouse, deadStockDays], () => {
  loadAging()
})

watch(activeTab, (tab) => {
  if (tab === 'gastos' && !receiptsData.value && !receiptsLoading.value) {
    loadReceipts()
  }
})

watch(
  [selectedReceipts, charges, distributeBy],
  () => {
    pendingRequestId.value = ''
  },
  { deep: true },
)

onMounted(() => {
  loadAging()
})
</script>
