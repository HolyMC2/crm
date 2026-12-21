<template>
  <div
    class="relative flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
    data-activos-monedas
  >
    <AppBar
      :title="
        activeTab === 'monedas' ? 'Monedas y tipo de cambio' : 'Activos fijos'
      "
      context="Bancos"
      :back="{ name: 'Bancos' }"
      back-label="Volver a Bancos"
      :loading="loading && (Boolean(activosData) || Boolean(monedasData))"
    />

    <div class="min-h-0 flex-1 overflow-y-auto pb-28 sm:pb-12">
      <div class="mx-auto w-full max-w-4xl space-y-5 px-4 pt-3 sm:px-6">
        <Segmented
          :model-value="activeTab"
          :options="TABS"
          label="Sección"
          data-testid="activos-monedas-tabs"
          @update:model-value="switchTab"
        />

        <Segmented
          v-if="companyOptions.length > 1 && companyOptions.length <= 4"
          :model-value="selectedCompany"
          :options="companyOptions"
          label="Empresa"
          fit="content"
          data-testid="activos-monedas-company"
          @update:model-value="pickCompany"
        />
        <label v-else-if="companyOptions.length > 4" class="block">
          <span class="mb-1.5 block text-xs text-ink-gray-6">Empresa</span>
          <select
            class="form-select block min-h-11 w-full rounded-6 text-base sm:min-h-9 sm:text-sm"
            :value="selectedCompany"
            data-testid="activos-monedas-company"
            @change="pickCompany($event.target.value)"
          >
            <option
              v-for="item in companyOptions"
              :key="item.value"
              :value="item.value"
            >
              {{ item.label }}
            </option>
          </select>
        </label>

        <p
          v-if="notice"
          role="status"
          class="rounded-6 bg-surface-green-1 px-4 py-3 text-sm text-ink-green-8"
          data-testid="activos-monedas-notice"
        >
          {{ notice }}
        </p>

        <EmptyState
          v-if="error"
          role="alert"
          state="error"
          title="No pudimos cargar esta información"
          :message="error"
          action="Reintentar"
          data-testid="activos-monedas-error"
          @action="reloadActive"
        />

        <div
          v-else-if="isInitialLoading"
          role="status"
          aria-label="Cargando…"
          class="space-y-3"
          data-testid="activos-monedas-loading"
        >
          <div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div class="h-24 animate-pulse rounded-7 bg-surface-gray-2" />
            <div class="h-24 animate-pulse rounded-7 bg-surface-gray-2" />
            <div class="h-24 animate-pulse rounded-7 bg-surface-gray-2" />
            <div class="h-24 animate-pulse rounded-7 bg-surface-gray-2" />
          </div>
          <div class="h-16 animate-pulse rounded-6 bg-surface-gray-2" />
          <div class="h-16 animate-pulse rounded-6 bg-surface-gray-2" />
        </div>

        <template v-else-if="activeTab === 'activos' && activosData">
          <KpiGrid
            aria-label="Resumen de activos fijos"
            data-testid="activos-kpis"
          >
            <KpiTile
              label="Valor bruto"
              :value="money(activosData.kpis.gross_value, activosCurrency)"
              :hint="activeCountLabel(activosData.kpis.active_count)"
              data-kpi="gross"
            />
            <KpiTile
              label="Depreciación acumulada"
              :value="
                money(
                  activosData.kpis.accumulated_depreciation,
                  activosCurrency,
                )
              "
              data-kpi="accumulated"
            />
            <KpiTile
              label="Valor en libros"
              :value="money(activosData.kpis.net_book_value, activosCurrency)"
              data-kpi="net"
            />
            <KpiTile
              label="Pendiente este mes"
              :value="
                money(
                  activosData.kpis.monthly_depreciation_due,
                  activosCurrency,
                )
              "
              :tone="
                activosData.kpis.monthly_depreciation_due > 0
                  ? 'warning'
                  : 'neutral'
              "
              data-kpi="due"
            />
          </KpiGrid>

          <div class="flex flex-wrap items-center gap-2">
            <Button
              v-if="activosData.capabilities?.create"
              variant="solid"
              label="Nuevo activo"
              class="min-h-11"
              data-testid="btn-nuevo-activo"
              @click="openAssetSheet"
            />
            <Button
              v-if="activosData.capabilities?.depreciate"
              variant="subtle"
              label="Correr depreciación del mes"
              class="min-h-11"
              data-testid="btn-correr-depreciacion"
              @click="openDepSheet"
            />
          </div>

          <div
            v-if="activosData.categories?.length"
            class="flex flex-wrap gap-2"
            role="group"
            aria-label="Filtrar por categoría"
            data-testid="activos-categorias"
          >
            <button
              type="button"
              class="press inline-flex min-h-9 items-center rounded-full px-3 text-sm"
              :class="
                !selectedCategory
                  ? 'bg-[var(--muelle-secondary-container)] font-medium text-[var(--muelle-on-secondary-container)]'
                  : 'border border-outline-gray-2 text-ink-gray-7'
              "
              @click="pickCategory('')"
            >
              Todas
            </button>
            <button
              v-for="cat in activosData.categories"
              :key="cat"
              type="button"
              class="press inline-flex min-h-9 items-center rounded-full px-3 text-sm"
              :class="
                selectedCategory === cat
                  ? 'bg-[var(--muelle-secondary-container)] font-medium text-[var(--muelle-on-secondary-container)]'
                  : 'border border-outline-gray-2 text-ink-gray-7'
              "
              @click="pickCategory(cat)"
            >
              {{ cat }}
            </button>
          </div>

          <EmptyState
            v-if="!activosData.assets.length"
            state="empty"
            title="Sin activos fijos registrados"
            message="Registra maquinaria, equipo, vehículos o mobiliario para llevar su valor en libros y su depreciación mensual."
            :action="activosData.capabilities?.create ? 'Nuevo activo' : ''"
            data-testid="activos-empty"
            @action="openAssetSheet"
          />

          <section v-else aria-label="Registro de activos fijos">
            <ul
              class="divide-y divide-outline-gray-1 rounded-7 border border-outline-gray-2"
              data-testid="activos-lista"
            >
              <li
                v-for="asset in activosData.assets"
                :key="asset.name"
                class="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                :data-asset="asset.name"
              >
                <div class="min-w-0 flex-1 space-y-1">
                  <div class="flex flex-wrap items-center gap-2">
                    <span
                      class="truncate text-base font-medium text-ink-gray-9"
                    >
                      {{ asset.asset_name }}
                    </span>
                    <StatusChip
                      :label="assetStatusLabel(asset.status)"
                      :tone="assetStatusTone(asset.status)"
                    />
                  </div>
                  <p class="text-sm text-ink-gray-6">
                    {{ assetMetaLine(asset) }}
                  </p>
                  <p
                    v-if="asset.depreciation_due > 0"
                    class="text-xs font-medium text-ink-amber-8"
                  >
                    Depreciación pendiente:
                    <span class="tabular-nums">{{
                      money(asset.depreciation_due, activosCurrency)
                    }}</span>
                  </p>
                </div>
                <div
                  class="grid grid-cols-3 gap-3 text-left sm:flex-none sm:text-right"
                >
                  <div>
                    <span class="block text-xs text-ink-gray-5"
                      >Valor bruto</span
                    >
                    <span
                      class="text-sm font-medium tabular-nums text-ink-gray-8"
                    >
                      {{ money(asset.gross_purchase_amount, activosCurrency) }}
                    </span>
                  </div>
                  <div>
                    <span class="block text-xs text-ink-gray-5"
                      >Depreciado</span
                    >
                    <span class="text-sm tabular-nums text-ink-gray-7">
                      {{
                        money(asset.accumulated_depreciation, activosCurrency)
                      }}
                    </span>
                  </div>
                  <div>
                    <span class="block text-xs text-ink-gray-5">En libros</span>
                    <span
                      class="text-sm font-semibold tabular-nums text-ink-gray-9"
                    >
                      {{
                        money(asset.value_after_depreciation, activosCurrency)
                      }}
                    </span>
                  </div>
                </div>
              </li>
            </ul>
          </section>
          <ActivosCicloPanel
            :company="selectedCompany || activosData.company"
            :currency="activosCurrency"
            :assets="activosData.assets || []"
            :as-of-date="activosData.as_of_date || ''"
            :can-write="
              Boolean(
                activosData.capabilities?.depreciate ||
                  activosData.capabilities?.create,
              )
            "
            @draft-created="loadActivos"
          />
        </template>

        <template v-else-if="activeTab === 'monedas' && monedasData">
          <KpiGrid
            aria-label="Resumen de monedas y diferencias cambiarias"
            data-testid="monedas-kpis"
          >
            <KpiTile
              label="Moneda base"
              :value="monedasCurrency || '—'"
              :hint="currencyCountLabel(monedasData.kpis.active_currencies)"
              data-kpi="base-currency"
            />
            <KpiTile
              label="Saldos en divisas"
              :value="String(monedasData.kpis.exposure_count)"
              data-kpi="exposure-count"
            />
            <KpiTile
              label="Ganancia estimada"
              :value="
                money(monedasData.kpis.total_unrealized_gain, monedasCurrency)
              "
              :tone="
                monedasData.kpis.total_unrealized_gain > 0
                  ? 'success'
                  : 'neutral'
              "
              data-kpi="gain"
            />
            <KpiTile
              label="Ajuste neto estimado"
              :value="
                signedMoney(monedasData.kpis.net_unrealized_fx, monedasCurrency)
              "
              :tone="fxTone(monedasData.kpis.net_unrealized_fx)"
              data-kpi="net-fx"
            />
          </KpiGrid>

          <div class="flex flex-wrap items-center gap-2">
            <Button
              v-if="monedasData.capabilities?.edit_rate"
              variant="solid"
              label="Actualizar tipo de cambio"
              class="min-h-11"
              data-testid="btn-actualizar-tc"
              @click="openRateSheet()"
            />
            <Button
              v-if="monedasData.capabilities?.revalue"
              variant="subtle"
              label="Revaluar saldos"
              class="min-h-11"
              data-testid="btn-revaluar-saldos"
              @click="openRevalSheet"
            />
          </div>

          <section aria-label="Tipos de cambio vigentes" class="space-y-2">
            <h2 class="text-base font-semibold text-ink-gray-9">
              Tipos de cambio vigentes
            </h2>
            <EmptyState
              v-if="!monedasData.rates.length"
              state="empty"
              title="Sin tipos de cambio registrados"
              message="Registra el tipo de cambio del día para valuar tus cuentas en otras monedas."
              :action="
                monedasData.capabilities?.edit_rate
                  ? 'Actualizar tipo de cambio'
                  : ''
              "
              data-testid="monedas-rates-empty"
              @action="openRateSheet()"
            />
            <ul
              v-else
              class="divide-y divide-outline-gray-1 rounded-7 border border-outline-gray-2"
              data-testid="monedas-rates-lista"
            >
              <li
                v-for="rate in monedasData.rates"
                :key="rate.from_currency + '-' + rate.to_currency"
                class="flex items-center justify-between gap-3 px-4 py-3"
                :data-rate="rate.from_currency"
              >
                <div class="min-w-0">
                  <p class="text-base font-medium text-ink-gray-9">
                    1 {{ rate.from_currency }} =
                    <span class="tabular-nums">{{
                      formatRate(rate.exchange_rate)
                    }}</span>
                    {{ rate.to_currency }}
                  </p>
                  <p class="text-xs text-ink-gray-7">
                    Actualizado el {{ shortDate(rate.date) }}
                  </p>
                </div>
                <Button
                  v-if="monedasData.capabilities?.edit_rate"
                  variant="ghost"
                  label="Cambiar"
                  :data-edit-rate="rate.from_currency"
                  @click="openRateSheet(rate)"
                />
              </li>
            </ul>
          </section>

          <section
            aria-label="Saldos abiertos en moneda extranjera"
            class="space-y-2"
          >
            <h2 class="text-base font-semibold text-ink-gray-9">
              Saldos abiertos en moneda extranjera
            </h2>
            <EmptyState
              v-if="!monedasData.exposures.length"
              state="empty"
              title="Sin saldos abiertos en moneda extranjera"
              message="Cuando tengas cuentas bancarias, cobros o pagos pendientes en otra divisa, verás aquí su diferencia estimada."
              data-testid="monedas-exposures-empty"
            />
            <ul
              v-else
              class="divide-y divide-outline-gray-1 rounded-7 border border-outline-gray-2"
              data-testid="monedas-exposures-lista"
            >
              <li
                v-for="row in monedasData.exposures"
                :key="exposureKey(row)"
                class="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                :data-exposure="row.account"
              >
                <div class="min-w-0 flex-1">
                  <div class="flex flex-wrap items-center gap-2">
                    <span
                      class="truncate text-base font-medium text-ink-gray-9"
                    >
                      {{ row.account_name }}
                    </span>
                    <StatusChip
                      :label="accountKindLabel(row.account_type)"
                      tone="neutral"
                    />
                    <StatusChip
                      v-if="!row.has_rate"
                      label="Falta tipo de cambio"
                      tone="warning"
                    />
                  </div>
                  <p class="text-sm text-ink-gray-6">
                    {{ exposureSubtitle(row) }}
                  </p>
                </div>
                <div
                  class="grid grid-cols-3 gap-3 text-left sm:flex-none sm:text-right"
                >
                  <div>
                    <span class="block text-xs text-ink-gray-5">Saldo</span>
                    <span
                      class="text-sm font-medium tabular-nums text-ink-gray-9"
                    >
                      {{ money(row.foreign_balance, row.currency) }}
                    </span>
                  </div>
                  <div>
                    <span class="block text-xs text-ink-gray-5">Valuado</span>
                    <span class="text-sm tabular-nums text-ink-gray-7">
                      {{ money(row.revalued_base_balance, monedasCurrency) }}
                    </span>
                  </div>
                  <div>
                    <span class="block text-xs text-ink-gray-5">Ajuste</span>
                    <span
                      class="text-sm font-semibold tabular-nums"
                      :class="fxTextClass(row.unrealized_gain_loss)"
                    >
                      {{
                        signedMoney(row.unrealized_gain_loss, monedasCurrency)
                      }}
                    </span>
                  </div>
                </div>
              </li>
            </ul>
          </section>
        </template>
      </div>
    </div>

    <BottomSheet
      v-model:open="assetSheetOpen"
      title="Nuevo activo"
      subtitle="Registra el bien y su calendario de depreciación."
    >
      <p
        v-if="assetFormError"
        role="alert"
        class="mb-3 rounded-6 bg-surface-red-1 px-3 py-2 text-sm text-ink-red-7"
        data-testid="asset-form-error"
      >
        {{ assetFormError }}
      </p>
      <form class="space-y-3" @submit.prevent="submitAsset">
        <label class="block">
          <span class="mb-1 block text-sm font-medium text-ink-gray-8">
            Nombre del activo
          </span>
          <input
            v-model="assetForm.asset_name"
            type="text"
            required
            placeholder="Ej. Laptop de mostrador"
            class="h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-base text-ink-gray-9"
            data-testid="input-asset-name"
          />
        </label>
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label class="block">
            <span class="mb-1 block text-sm font-medium text-ink-gray-8">
              Categoría
            </span>
            <select
              v-if="activosData?.categories?.length"
              v-model="assetForm.asset_category"
              class="h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-base text-ink-gray-9"
              data-testid="input-asset-category"
            >
              <option value="">Selecciona una categoría</option>
              <option
                v-for="cat in activosData.categories"
                :key="cat"
                :value="cat"
              >
                {{ cat }}
              </option>
            </select>
            <input
              v-else
              v-model="assetForm.asset_category"
              type="text"
              placeholder="Ej. Equipo de cómputo"
              class="h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-base text-ink-gray-9"
              data-testid="input-asset-category"
            />
          </label>
          <label class="block">
            <span class="mb-1 block text-sm font-medium text-ink-gray-8">
              Artículo de activo
            </span>
            <select
              v-if="activosData?.items?.length"
              v-model="assetForm.item_code"
              class="h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-base text-ink-gray-9"
              data-testid="input-asset-item"
            >
              <option value="">Selecciona un artículo</option>
              <option
                v-for="it in activosData.items"
                :key="it.item_code"
                :value="it.item_code"
              >
                {{ it.item_name }}
              </option>
            </select>
            <input
              v-else
              v-model="assetForm.item_code"
              type="text"
              placeholder="Clave del artículo"
              class="h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-base text-ink-gray-9"
              data-testid="input-asset-item"
            />
          </label>
        </div>
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label class="block">
            <span class="mb-1 block text-sm font-medium text-ink-gray-8">
              Valor de compra
            </span>
            <input
              v-model="assetForm.gross_purchase_amount"
              inputmode="decimal"
              placeholder="0.00"
              class="h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-base tabular-nums text-ink-gray-9"
              data-testid="input-asset-amount"
            />
          </label>
          <label class="block">
            <span class="mb-1 block text-sm font-medium text-ink-gray-8">
              Ubicación (opcional)
            </span>
            <input
              v-model="assetForm.location"
              type="text"
              placeholder="Ej. Sucursal centro"
              class="h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-base text-ink-gray-9"
              data-testid="input-asset-location"
            />
          </label>
        </div>
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label class="block">
            <span class="mb-1 block text-sm font-medium text-ink-gray-8">
              Fecha de compra
            </span>
            <input
              v-model="assetForm.purchase_date"
              type="date"
              class="h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-base text-ink-gray-9"
              data-testid="input-asset-purchase-date"
            />
          </label>
          <label class="block">
            <span class="mb-1 block text-sm font-medium text-ink-gray-8">
              Inicio de uso
            </span>
            <input
              v-model="assetForm.available_for_use_date"
              type="date"
              class="h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-base text-ink-gray-9"
              data-testid="input-asset-use-date"
            />
          </label>
        </div>
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <label class="block">
            <span class="mb-1 block text-sm font-medium text-ink-gray-8">
              Método
            </span>
            <select
              v-model="assetForm.depreciation_method"
              class="h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-base text-ink-gray-9"
              data-testid="input-asset-method"
            >
              <option value="Straight Line">Línea recta</option>
              <option value="Written Down Value">Saldo decreciente</option>
              <option value="Double Declining Balance">
                Doble saldo decreciente
              </option>
            </select>
          </label>
          <label class="block">
            <span class="mb-1 block text-sm font-medium text-ink-gray-8">
              Depreciaciones
            </span>
            <input
              v-model="assetForm.total_number_of_depreciations"
              type="number"
              min="1"
              class="h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-base tabular-nums text-ink-gray-9"
              data-testid="input-asset-periods"
            />
          </label>
          <label class="block">
            <span class="mb-1 block text-sm font-medium text-ink-gray-8">
              Cada cuántos meses
            </span>
            <input
              v-model="assetForm.frequency_of_depreciation"
              type="number"
              min="1"
              class="h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-base tabular-nums text-ink-gray-9"
              data-testid="input-asset-frequency"
            />
          </label>
        </div>
      </form>
      <template #actions>
        <Button
          variant="solid"
          label="Guardar activo"
          class="min-h-11 w-full"
          :loading="savingAsset"
          data-testid="btn-confirm-asset"
          @click="submitAsset"
        />
      </template>
    </BottomSheet>

    <BottomSheet
      v-model:open="depSheetOpen"
      title="Correr depreciación del mes"
      subtitle="Revisa el monto pendiente antes de aplicarlo."
    >
      <p
        v-if="depError"
        role="alert"
        class="mb-3 rounded-6 bg-surface-red-1 px-3 py-2 text-sm text-ink-red-7"
        data-testid="dep-error"
      >
        {{ depError }}
      </p>
      <label class="mb-3 block">
        <span class="mb-1 block text-sm font-medium text-ink-gray-8">
          Fecha de corte
        </span>
        <input
          v-model="depDate"
          type="date"
          class="h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-base text-ink-gray-9"
          data-testid="input-dep-date"
          @change="loadDepPreview"
        />
      </label>
      <p v-if="depLoading" role="status" class="py-4 text-sm text-ink-gray-6">
        Calculando depreciación pendiente…
      </p>
      <template v-else-if="depPreview">
        <p
          v-if="!depPreview.count"
          class="rounded-6 bg-surface-gray-1 px-3 py-3 text-sm text-ink-gray-7"
          data-testid="dep-empty"
        >
          No hay depreciaciones pendientes al
          {{ shortDate(depPreview.as_of_date) }}.
        </p>
        <div v-else class="space-y-3" data-testid="dep-preview">
          <div class="rounded-6 bg-surface-gray-1 px-4 py-3">
            <p class="text-xs text-ink-gray-7">Total por registrar</p>
            <p class="text-2xl font-semibold tabular-nums text-ink-gray-9">
              {{
                money(
                  depPreview.total_amount,
                  depPreview.currency || activosCurrency,
                )
              }}
            </p>
            <p class="text-xs text-ink-gray-7">
              {{ depPreview.count }}
              {{
                depPreview.count === 1
                  ? 'movimiento pendiente'
                  : 'movimientos pendientes'
              }}
            </p>
          </div>
          <ul
            class="divide-y divide-outline-gray-1 rounded-6 border border-outline-gray-2"
          >
            <li
              v-for="row in depPreview.rows"
              :key="row.schedule_row || row.asset + row.schedule_date"
              class="flex items-center justify-between gap-2 px-3 py-2 text-sm"
            >
              <div class="min-w-0">
                <p class="truncate font-medium text-ink-gray-9">
                  {{ row.asset_name }}
                </p>
                <p class="text-xs text-ink-gray-7">
                  {{ shortDate(row.schedule_date) }}
                </p>
              </div>
              <span class="font-medium tabular-nums text-ink-gray-9">
                {{
                  money(
                    row.depreciation_amount,
                    depPreview.currency || activosCurrency,
                  )
                }}
              </span>
            </li>
          </ul>
        </div>
      </template>
      <template #actions>
        <Button
          variant="solid"
          label="Aplicar depreciación"
          class="min-h-11 w-full"
          :disabled="depLoading || !depPreview?.count"
          :loading="runningDep"
          data-testid="btn-confirm-dep"
          @click="confirmDepreciation"
        />
      </template>
    </BottomSheet>

    <BottomSheet
      v-model:open="rateSheetOpen"
      title="Actualizar tipo de cambio"
      :subtitle="`Conversión hacia ${monedasCurrency || 'tu moneda base'}`"
    >
      <p
        v-if="rateError"
        role="alert"
        class="mb-3 rounded-6 bg-surface-red-1 px-3 py-2 text-sm text-ink-red-7"
        data-testid="rate-error"
      >
        {{ rateError }}
      </p>
      <form class="space-y-3" @submit.prevent="submitRate">
        <label class="block">
          <span class="mb-1 block text-sm font-medium text-ink-gray-8">
            Moneda origen
          </span>
          <select
            v-if="monedasData?.currencies?.length"
            v-model="rateForm.from_currency"
            class="h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-base text-ink-gray-9"
            data-testid="input-rate-currency"
          >
            <option value="">Selecciona una moneda</option>
            <option
              v-for="cur in monedasData.currencies"
              :key="cur.code"
              :value="cur.code"
            >
              {{ cur.code }} · {{ cur.name }}
            </option>
          </select>
          <input
            v-else
            v-model="rateForm.from_currency"
            type="text"
            maxlength="16"
            placeholder="Ej. USD"
            class="h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-base uppercase text-ink-gray-9"
            data-testid="input-rate-currency"
          />
        </label>
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label class="block">
            <span class="mb-1 block text-sm font-medium text-ink-gray-8">
              Tipo de cambio
            </span>
            <input
              v-model="rateForm.exchange_rate"
              inputmode="decimal"
              placeholder="0.0000"
              class="h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-base tabular-nums text-ink-gray-9"
              data-testid="input-rate-value"
            />
          </label>
          <label class="block">
            <span class="mb-1 block text-sm font-medium text-ink-gray-8">
              Fecha
            </span>
            <input
              v-model="rateForm.date"
              type="date"
              class="h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-base text-ink-gray-9"
              data-testid="input-rate-date"
            />
          </label>
        </div>
      </form>
      <template #actions>
        <Button
          variant="solid"
          label="Guardar tipo de cambio"
          class="min-h-11 w-full"
          :loading="savingRate"
          data-testid="btn-confirm-rate"
          @click="submitRate"
        />
      </template>
    </BottomSheet>

    <BottomSheet
      v-model:open="revalSheetOpen"
      title="Revaluar saldos"
      subtitle="Ajusta tus cuentas en moneda extranjera al tipo de cambio vigente."
    >
      <p
        v-if="revalError"
        role="alert"
        class="mb-3 rounded-6 bg-surface-red-1 px-3 py-2 text-sm text-ink-red-7"
        data-testid="reval-error"
      >
        {{ revalError }}
      </p>
      <label class="mb-3 block">
        <span class="mb-1 block text-sm font-medium text-ink-gray-8">
          Fecha de revaluación
        </span>
        <input
          v-model="revalDate"
          type="date"
          class="h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-base text-ink-gray-9"
          data-testid="input-reval-date"
        />
      </label>
      <p
        v-if="!revaluableExposures.length"
        class="rounded-6 bg-surface-gray-1 px-3 py-3 text-sm text-ink-gray-7"
        data-testid="reval-empty"
      >
        Tus saldos ya están al día con el tipo de cambio actual.
      </p>
      <div v-else class="space-y-3" data-testid="reval-preview">
        <div class="rounded-6 bg-surface-gray-1 px-4 py-3">
          <p class="text-xs text-ink-gray-7">Impacto cambiario neto</p>
          <p
            class="text-2xl font-semibold tabular-nums"
            :class="fxTextClass(revalNetImpact)"
          >
            {{ signedMoney(revalNetImpact, monedasCurrency) }}
          </p>
          <p class="text-xs text-ink-gray-7">
            {{ revaluableExposures.length }}
            {{
              revaluableExposures.length === 1
                ? 'cuenta con ajuste'
                : 'cuentas con ajuste'
            }}
          </p>
        </div>
        <ul
          class="divide-y divide-outline-gray-1 rounded-6 border border-outline-gray-2"
        >
          <li
            v-for="row in revaluableExposures"
            :key="exposureKey(row)"
            class="flex items-center justify-between gap-2 px-3 py-2 text-sm"
          >
            <span class="truncate font-medium text-ink-gray-9">
              {{ row.account_name }}
            </span>
            <span
              class="font-medium tabular-nums"
              :class="fxTextClass(row.unrealized_gain_loss)"
            >
              {{ signedMoney(row.unrealized_gain_loss, monedasCurrency) }}
            </span>
          </li>
        </ul>
      </div>
      <template #actions>
        <Button
          variant="solid"
          label="Confirmar revaluación"
          class="min-h-11 w-full"
          :disabled="!revaluableExposures.length"
          :loading="runningReval"
          data-testid="btn-confirm-reval"
          @click="confirmRevaluation"
        />
      </template>
    </BottomSheet>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { call } from 'frappe-ui'
import {
  AppBar,
  BottomSheet,
  Button,
  EmptyState,
  KpiGrid,
  KpiTile,
  Segmented,
  StatusChip,
} from '@/components/ui'
import ActivosCicloPanel from '@/components/bancos/ActivosCicloPanel.vue'
import { errorText, money, signedMoney } from '@/components/bancos/bancos'
import { formatDate } from '@/utils/display'
import { formatNumber, tenantCurrency } from '@/utils/tenantFormat'

const API = 'doco.workspaces.activos_monedas'

const TABS = [
  { value: 'activos', label: 'Activos fijos' },
  { value: 'monedas', label: 'Monedas' },
]

const ASSET_STATUS_LABELS = {
  Submitted: { label: 'Vigente', tone: 'success' },
  'Partially Depreciated': { label: 'En depreciación', tone: 'info' },
  'Fully Depreciated': { label: 'Depreciado', tone: 'neutral' },
  Draft: { label: 'Borrador', tone: 'warning' },
  Sold: { label: 'Vendido', tone: 'neutral' },
  Scrapped: { label: 'Baja', tone: 'danger' },
}

const ACCOUNT_KIND_LABELS = {
  Bank: 'Banco',
  Cash: 'Efectivo',
  Receivable: 'Por cobrar',
  Payable: 'Por pagar',
}

const route = useRoute()
const router = useRouter()

const activeTab = computed(() =>
  route.name === 'BancosMonedas' ? 'monedas' : 'activos',
)

const selectedCompany = ref('')
const selectedCategory = ref('')
const loading = ref(false)
const error = ref('')
const notice = ref('')

const activosData = ref(null)
const monedasData = ref(null)

const assetSheetOpen = ref(false)
const savingAsset = ref(false)
const assetFormError = ref('')
const assetRequestId = ref('')
const assetForm = reactive({
  asset_name: '',
  asset_category: '',
  item_code: '',
  gross_purchase_amount: '',
  purchase_date: '',
  available_for_use_date: '',
  location: '',
  depreciation_method: 'Straight Line',
  total_number_of_depreciations: 36,
  frequency_of_depreciation: 1,
})

const depSheetOpen = ref(false)
const depLoading = ref(false)
const runningDep = ref(false)
const depError = ref('')
const depDate = ref('')
const depPreview = ref(null)
const depRequestId = ref('')

const rateSheetOpen = ref(false)
const savingRate = ref(false)
const rateError = ref('')
const rateRequestId = ref('')
const rateForm = reactive({
  from_currency: '',
  exchange_rate: '',
  date: '',
})

const revalSheetOpen = ref(false)
const runningReval = ref(false)
const revalError = ref('')
const revalDate = ref('')
const revalRequestId = ref('')

const isInitialLoading = computed(
  () =>
    loading.value &&
    ((activeTab.value === 'activos' && !activosData.value) ||
      (activeTab.value === 'monedas' && !monedasData.value)),
)

const activosCurrency = computed(
  () => activosData.value?.currency || tenantCurrency(),
)
const monedasCurrency = computed(
  () => monedasData.value?.company_currency || tenantCurrency(),
)

const companyOptions = computed(() => {
  const list =
    (activeTab.value === 'monedas'
      ? monedasData.value?.companies
      : activosData.value?.companies) || []
  return list.map((name) => ({ value: name, label: name }))
})

const revaluableExposures = computed(() =>
  (monedasData.value?.exposures || []).filter(
    (row) =>
      row.has_rate && Math.abs(Number(row.unrealized_gain_loss) || 0) > 0,
  ),
)

const revalNetImpact = computed(() =>
  revaluableExposures.value.reduce(
    (sum, row) => sum + (Number(row.unrealized_gain_loss) || 0),
    0,
  ),
)

function newRequestId(prefix) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

function callApi(method, args = {}) {
  const params = {}
  for (const [key, value] of Object.entries(args)) {
    if (value === undefined || value === null || value === '') continue
    params[key] = value
  }
  return call(`${API}.${method}`, params)
}

async function loadActivos() {
  loading.value = true
  error.value = ''
  try {
    const res = await callApi('listar_activos', {
      company: selectedCompany.value,
      category: selectedCategory.value,
    })
    activosData.value = res
    if (!selectedCompany.value && res?.company)
      selectedCompany.value = res.company
  } catch (err) {
    error.value = errorText(err)
  } finally {
    loading.value = false
  }
}

async function loadMonedas() {
  loading.value = true
  error.value = ''
  try {
    const res = await callApi('resumen_monedas', {
      company: selectedCompany.value,
    })
    monedasData.value = res
    if (!selectedCompany.value && res?.company)
      selectedCompany.value = res.company
  } catch (err) {
    error.value = errorText(err)
  } finally {
    loading.value = false
  }
}

function reloadActive() {
  notice.value = ''
  if (activeTab.value === 'monedas') return loadMonedas()
  return loadActivos()
}

function switchTab(next) {
  const target = next === 'monedas' ? 'BancosMonedas' : 'BancosActivos'
  if (route.name !== target) router.push({ name: target })
}

function pickCompany(company) {
  selectedCompany.value = company
  selectedCategory.value = ''
  reloadActive()
}

function pickCategory(category) {
  selectedCategory.value = category
  loadActivos()
}

function openAssetSheet() {
  const today = activosData.value?.as_of_date || ''
  assetFormError.value = ''
  assetRequestId.value = newRequestId('activo')
  assetForm.asset_name = ''
  assetForm.asset_category = activosData.value?.categories?.[0] || ''
  assetForm.item_code = activosData.value?.items?.[0]?.item_code || ''
  assetForm.gross_purchase_amount = ''
  assetForm.purchase_date = today
  assetForm.available_for_use_date = today
  assetForm.location = activosData.value?.locations?.[0] || ''
  assetForm.depreciation_method = 'Straight Line'
  assetForm.total_number_of_depreciations = 36
  assetForm.frequency_of_depreciation = 1
  assetSheetOpen.value = true
}

async function submitAsset() {
  assetFormError.value = ''
  const amount = Number(assetForm.gross_purchase_amount)
  if (!assetForm.asset_name.trim()) {
    assetFormError.value = 'Escribe el nombre del activo.'
    return
  }
  if (!assetForm.asset_category.trim() || !assetForm.item_code.trim()) {
    assetFormError.value = 'Selecciona la categoría y el artículo del activo.'
    return
  }
  if (!Number.isFinite(amount) || amount <= 0) {
    assetFormError.value = 'El valor de compra debe ser mayor a cero.'
    return
  }
  if (!assetForm.purchase_date || !assetForm.available_for_use_date) {
    assetFormError.value = 'Indica la fecha de compra y de inicio de uso.'
    return
  }
  savingAsset.value = true
  try {
    const res = await callApi('crear_activo', {
      company: selectedCompany.value || activosData.value?.company,
      asset_name: assetForm.asset_name.trim(),
      asset_category: assetForm.asset_category.trim(),
      item_code: assetForm.item_code.trim(),
      gross_purchase_amount: amount,
      purchase_date: assetForm.purchase_date,
      available_for_use_date: assetForm.available_for_use_date,
      location: assetForm.location.trim(),
      depreciation_method: assetForm.depreciation_method,
      total_number_of_depreciations: Number(
        assetForm.total_number_of_depreciations,
      ),
      frequency_of_depreciation: Number(assetForm.frequency_of_depreciation),
      request_id: assetRequestId.value,
    })
    assetSheetOpen.value = false
    notice.value = `Activo «${res.asset_name || assetForm.asset_name.trim()}» registrado.`
    await loadActivos()
  } catch (err) {
    assetFormError.value = errorText(err)
  } finally {
    savingAsset.value = false
  }
}

async function loadDepPreview() {
  depLoading.value = true
  depError.value = ''
  try {
    depPreview.value = await callApi('depreciacion_pendiente', {
      company: selectedCompany.value || activosData.value?.company,
      as_of_date: depDate.value,
    })
  } catch (err) {
    depError.value = errorText(err)
  } finally {
    depLoading.value = false
  }
}

async function openDepSheet() {
  depDate.value = activosData.value?.as_of_date || ''
  depPreview.value = null
  depError.value = ''
  depRequestId.value = newRequestId('dep')
  depSheetOpen.value = true
  await loadDepPreview()
}

async function confirmDepreciation() {
  runningDep.value = true
  depError.value = ''
  try {
    const res = await callApi('ejecutar_depreciacion', {
      company: selectedCompany.value || activosData.value?.company,
      as_of_date: depDate.value,
      request_id: depRequestId.value,
    })
    depSheetOpen.value = false
    notice.value = `Se registraron ${res.posted_count} depreciaciones por ${money(res.total_amount, res.currency || activosCurrency.value)}.`
    await loadActivos()
  } catch (err) {
    depError.value = errorText(err)
  } finally {
    runningDep.value = false
  }
}

function openRateSheet(existing = null) {
  rateError.value = ''
  rateRequestId.value = newRequestId('tc')
  rateForm.from_currency =
    existing?.from_currency || monedasData.value?.currencies?.[0]?.code || ''
  rateForm.exchange_rate = existing?.exchange_rate
    ? String(existing.exchange_rate)
    : ''
  rateForm.date = monedasData.value?.as_of_date || existing?.date || ''
  rateSheetOpen.value = true
}

async function submitRate() {
  rateError.value = ''
  const rate = Number(rateForm.exchange_rate)
  const fromCode = String(rateForm.from_currency || '')
    .trim()
    .toUpperCase()
  const toCode = monedasCurrency.value
  if (!fromCode) {
    rateError.value = 'Selecciona la moneda que deseas actualizar.'
    return
  }
  if (!Number.isFinite(rate) || rate <= 0) {
    rateError.value = 'El tipo de cambio debe ser mayor a cero.'
    return
  }
  savingRate.value = true
  try {
    const res = await callApi('guardar_tipo_cambio', {
      from_currency: fromCode,
      to_currency: toCode,
      exchange_rate: rate,
      date: rateForm.date,
      request_id: rateRequestId.value,
    })
    rateSheetOpen.value = false
    notice.value = `Tipo de cambio guardado: 1 ${res.from_currency} = ${formatRate(res.exchange_rate)} ${res.to_currency}.`
    await loadMonedas()
  } catch (err) {
    rateError.value = errorText(err)
  } finally {
    savingRate.value = false
  }
}

function openRevalSheet() {
  revalError.value = ''
  revalDate.value = monedasData.value?.as_of_date || ''
  revalRequestId.value = newRequestId('reval')
  revalSheetOpen.value = true
}

async function confirmRevaluation() {
  runningReval.value = true
  revalError.value = ''
  try {
    const res = await callApi('revaluar_monedas', {
      company: selectedCompany.value || monedasData.value?.company,
      posting_date: revalDate.value,
      request_id: revalRequestId.value,
    })
    revalSheetOpen.value = false
    notice.value = res.voucher_name
      ? `Revaluación registrada (${res.voucher_name}) con impacto neto de ${signedMoney(res.net_fx_impact, res.currency || monedasCurrency.value)}.`
      : 'No había diferencias cambiarias pendientes por revaluar.'
    await loadMonedas()
  } catch (err) {
    revalError.value = errorText(err)
  } finally {
    runningReval.value = false
  }
}

function assetStatusLabel(status) {
  return ASSET_STATUS_LABELS[status]?.label || status || 'Activo'
}

function assetStatusTone(status) {
  return ASSET_STATUS_LABELS[status]?.tone || 'neutral'
}

function assetMetaLine(asset) {
  return [
    asset.asset_category,
    asset.location,
    asset.purchase_date ? `Compra ${shortDate(asset.purchase_date)}` : '',
  ]
    .filter(Boolean)
    .join(' · ')
}

function activeCountLabel(count) {
  const n = Number(count) || 0
  return n === 1 ? '1 activo vigente' : `${n} activos vigentes`
}

function currencyCountLabel(count) {
  const n = Number(count) || 0
  return n === 1 ? '1 divisa activa' : `${n} divisas activas`
}

function accountKindLabel(type) {
  return ACCOUNT_KIND_LABELS[type] || 'Cuenta'
}

function exposureKey(row) {
  return [row.account, row.party_type, row.party, row.currency]
    .filter(Boolean)
    .join('::')
}

function exposureSubtitle(row) {
  const parts = []
  if (row.party) parts.push(row.party)
  if (row.current_rate) {
    parts.push(
      `Tipo vigente ${formatRate(row.current_rate)} (registrado ${formatRate(row.booked_rate)})`,
    )
  }
  return parts.join(' · ') || row.currency
}

function fxTone(amount) {
  const n = Number(amount) || 0
  if (n > 0) return 'success'
  if (n < 0) return 'danger'
  return 'neutral'
}

function fxTextClass(amount) {
  const n = Number(amount) || 0
  if (n > 0) return 'text-ink-green-8'
  if (n < 0) return 'text-ink-red-7'
  return 'text-ink-gray-7'
}

function formatRate(value) {
  return formatNumber(value, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  })
}

function shortDate(value) {
  if (!value) return '—'
  return formatDate(value) || value
}

watch(activeTab, () => {
  reloadActive()
})

onMounted(() => {
  reloadActive()
})
</script>
