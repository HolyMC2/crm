<template>
  <div
    class="relative flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-surface-base"
    data-testid="suscripciones-ventas"
  >
    <AppBar
      title="Suscripciones de clientes"
      context="Ventas"
      :back="{ name: 'Ventas' }"
      back-label="Volver a Ventas"
      :scopes="companyScopes"
      :scope="activeCompany"
      scope-title="Empresa"
      :loading="loading && !!summary"
      @update:scope="setCompany"
    >
      <template #actions>
        <Button
          variant="subtle"
          size="sm"
          label="Precios"
          data-testid="suscripciones-go-precios"
          @click="goToPrecios"
        />
        <Button
          v-if="canCreate"
          variant="solid"
          size="sm"
          icon-left="lucide-plus"
          label="Nueva suscripción"
          data-testid="suscripciones-new"
          @click="openCreateSheet"
        />
        <button
          type="button"
          class="press flex size-11 flex-none items-center justify-center rounded-full text-ink-gray-7 active:bg-surface-gray-2 [@media(hover:hover)]:hover:bg-surface-gray-2"
          aria-label="Actualizar"
          title="Actualizar"
          data-testid="suscripciones-refresh"
          @click="refreshActiveView"
        >
          <span class="lucide-refresh-cw size-5" aria-hidden="true" />
        </button>
      </template>
    </AppBar>

    <div class="min-h-0 flex-1 overflow-y-auto pb-24 lg:pb-12">
      <div class="mx-auto w-full max-w-5xl space-y-4 px-4 pt-3 sm:px-6">
        <p
          v-if="notice"
          role="status"
          class="rounded-6 bg-surface-green-2 px-4 py-3 text-sm font-medium text-ink-green-8"
          data-testid="suscripciones-notice"
        >
          {{ notice }}
        </p>

        <EmptyState
          v-if="error"
          role="alert"
          state="error"
          title="No pudimos cargar las suscripciones"
          :message="error"
          action="Reintentar"
          @action="load"
        />

        <div
          v-else-if="loading && !summary"
          role="status"
          aria-label="Cargando suscripciones…"
          class="space-y-3"
          data-testid="suscripciones-loading"
        >
          <div class="grid grid-cols-2 gap-2 md:grid-cols-4">
            <div
              v-for="n in 4"
              :key="n"
              class="h-24 animate-pulse rounded-7 bg-surface-gray-2"
            />
          </div>
          <div class="h-32 animate-pulse rounded-7 bg-surface-gray-2" />
        </div>

        <EmptyState
          v-else-if="summary && !summary.available"
          title="Suscripciones no disponibles"
          message="Activa la gestión de suscripciones para administrar cobros recurrentes desde Ventas."
        />

        <template v-else-if="summary">
          <Segmented
            :model-value="activeTab"
            :options="TAB_OPTIONS"
            label="Secciones de suscripciones"
            data-testid="suscripciones-tabs"
            @update:model-value="setActiveTab"
          />

          <template v-if="activeTab === 'contratos'">
            <KpiGrid data-testid="suscripciones-kpis">
              <KpiTile
                label="Ingreso mensual recurrente"
                :value="money(metrics.mrr)"
                :hint="churnHint"
                tone="neutral"
              />
              <KpiTile
                label="Ingreso anual proyectado"
                :value="money(metrics.arr)"
                :hint="portfolioHint"
                tone="neutral"
              />
              <KpiTile
                label="Activas"
                :value="String(metrics.active_count || 0)"
                :hint="atRiskHint"
                :tone="metrics.at_risk_count > 0 ? 'warning' : 'success'"
              />
              <KpiTile
                label="Por renovar 30 días"
                :value="money(metrics.renewal_30d_revenue)"
                :hint="renewalHint"
                :tone="metrics.renewal_30d_count > 0 ? 'warning' : 'neutral'"
              />
            </KpiGrid>

            <div
              class="flex flex-col gap-3 md:flex-row md:items-center md:justify-between"
            >
              <div class="-mx-4 md:mx-0">
                <FilterChips
                  :model-value="statusFilter"
                  :chips="statusChips"
                  :deselectable="false"
                  label="Estado de suscripciones"
                  @update:model-value="(val) => val && setStatusFilter(val)"
                />
              </div>

              <div class="relative w-full md:w-72">
                <label class="sr-only" for="suscripciones-search">
                  Buscar cliente o plan
                </label>
                <span
                  class="lucide-search pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-gray-6"
                  aria-hidden="true"
                />
                <input
                  id="suscripciones-search"
                  v-model="searchQuery"
                  type="search"
                  placeholder="Buscar cliente o plan…"
                  class="min-h-10 w-full rounded-6 border border-outline-gray-2 bg-surface-gray-1 py-2 pl-9 pr-3 text-sm text-ink-gray-9 placeholder:text-ink-gray-6 focus:border-outline-gray-4 focus:outline-none"
                  data-testid="suscripciones-search"
                />
              </div>
            </div>

            <EmptyState
              v-if="!filteredSubscriptions.length"
              title="Sin suscripciones en esta vista"
              :message="emptyMessage"
              :action="canCreate ? 'Nueva suscripción' : ''"
              @action="openCreateSheet"
            />

            <ul
              v-else
              class="grid grid-cols-1 gap-3 md:grid-cols-2"
              data-testid="suscripciones-list"
            >
              <li
                v-for="sub in filteredSubscriptions"
                :key="sub.name"
                class="flex flex-col justify-between gap-3 rounded-7 bg-surface-gray-1 p-4"
                :data-subscription="sub.name"
              >
                <div class="space-y-2">
                  <div class="flex items-start justify-between gap-2">
                    <div class="min-w-0 flex-1">
                      <h2
                        class="truncate text-base font-semibold text-ink-gray-9"
                      >
                        {{ sub.customer_name || sub.customer }}
                      </h2>
                      <p class="truncate text-sm text-ink-gray-7">
                        {{ sub.plan_label }}
                      </p>
                    </div>
                    <StatusChip
                      :label="sub.status_label"
                      :tone="statusToneFor(sub.status_key)"
                    />
                  </div>

                  <div class="flex flex-wrap items-center gap-2">
                    <span
                      class="rounded-full bg-surface-gray-2 px-2.5 py-0.5 text-xs font-medium text-ink-gray-8"
                      data-testid="cycle-badge"
                    >
                      {{ sub.billing_cycle_label }}
                    </span>
                    <span
                      class="num text-base font-semibold text-ink-gray-9"
                      data-testid="sub-amount"
                    >
                      {{ money(sub.amount, sub.currency) }}
                    </span>
                    <span
                      v-if="sub.billing_cycle !== 'monthly'"
                      class="text-sm text-ink-gray-7"
                    >
                      ({{ money(sub.mrr_amount, sub.currency) }} / mes)
                    </span>
                  </div>

                  <p class="text-sm text-ink-gray-7" data-testid="renewal-info">
                    Próxima renovación:
                    <strong class="font-medium text-ink-gray-9">
                      {{ formatDate(sub.next_renewal_date) }}
                    </strong>
                    · {{ renewalDistanceLabel(sub) }}
                  </p>
                </div>

                <div
                  v-if="canWrite"
                  class="flex flex-wrap items-center gap-2 border-t border-outline-gray-1 pt-3"
                >
                  <Button
                    v-if="sub.can_pause"
                    variant="subtle"
                    size="sm"
                    label="Pausar"
                    :disabled="busySub === sub.name"
                    :data-pause="sub.name"
                    @click="runStatusAction(sub, 'pause')"
                  />
                  <Button
                    v-if="sub.can_resume"
                    variant="subtle"
                    size="sm"
                    label="Reanudar"
                    :disabled="busySub === sub.name"
                    :data-resume="sub.name"
                    @click="runStatusAction(sub, 'resume')"
                  />
                  <Button
                    v-if="sub.can_upgrade"
                    variant="subtle"
                    size="sm"
                    label="Simular cambio"
                    :disabled="busySub === sub.name"
                    :data-simulate="sub.name"
                    @click="openProrationSheet(sub)"
                  />
                  <Button
                    v-if="sub.can_upgrade && plans.length > 1"
                    variant="subtle"
                    size="sm"
                    label="Cambiar plan"
                    :disabled="busySub === sub.name"
                    :data-upgrade="sub.name"
                    @click="openUpgradeSheet(sub)"
                  />
                  <Button
                    v-if="sub.can_cancel"
                    variant="ghost"
                    size="sm"
                    label="Cancelar"
                    :disabled="busySub === sub.name"
                    :data-cancel="sub.name"
                    @click="openCancelSheet(sub)"
                  />
                </div>
              </li>
            </ul>
          </template>

          <template v-else>
            <div
              v-if="dunningState.loading && !dunningState.data"
              role="status"
              aria-label="Cargando renovaciones pendientes…"
              class="space-y-3"
              data-testid="dunning-loading"
            >
              <div class="grid grid-cols-2 gap-2 md:grid-cols-4">
                <div
                  v-for="n in 4"
                  :key="n"
                  class="h-24 animate-pulse rounded-7 bg-surface-gray-2"
                />
              </div>
              <div class="h-32 animate-pulse rounded-7 bg-surface-gray-2" />
            </div>

            <EmptyState
              v-else-if="dunningState.error"
              role="alert"
              state="error"
              title="No pudimos cargar las renovaciones pendientes"
              :message="dunningState.error"
              action="Reintentar"
              @action="loadDunning"
            />

            <template v-else>
              <KpiGrid data-testid="dunning-kpis">
                <KpiTile
                  label="Cobros pendientes"
                  :value="String(dunningSummary.total_count || 0)"
                  hint="Renovaciones vencidas o sin pago"
                  :tone="dunningSummary.total_count > 0 ? 'warning' : 'success'"
                />
                <KpiTile
                  label="Monto vencido"
                  :value="
                    money(dunningSummary.total_overdue_amount, dunningCurrency)
                  "
                  hint="Saldo pendiente de cobro"
                  :tone="
                    dunningSummary.total_overdue_amount > 0
                      ? 'danger'
                      : 'neutral'
                  "
                />
                <KpiTile
                  label="1er y 2do aviso"
                  :value="
                    String(
                      (dunningSummary.primer_aviso_count || 0) +
                        (dunningSummary.segundo_aviso_count || 0),
                    )
                  "
                  hint="1 a 15 días de atraso"
                  tone="warning"
                />
                <KpiTile
                  label="Riesgo de cancelación"
                  :value="String(dunningSummary.riesgo_cancelacion_count || 0)"
                  hint="Más de 15 días sin pago"
                  :tone="
                    dunningSummary.riesgo_cancelacion_count > 0
                      ? 'danger'
                      : 'success'
                  "
                />
              </KpiGrid>

              <div class="-mx-4 md:mx-0">
                <FilterChips
                  :model-value="dunningStageFilter"
                  :chips="dunningStageChips"
                  :deselectable="false"
                  label="Etapa de seguimiento"
                  @update:model-value="
                    (val) => val && (dunningStageFilter = val)
                  "
                />
              </div>

              <EmptyState
                v-if="!filteredDunningItems.length"
                title="Sin renovaciones vencidas"
                message="Todas las renovaciones de suscripciones están al corriente."
              />

              <ul v-else class="space-y-3" data-testid="dunning-list">
                <li
                  v-for="item in filteredDunningItems"
                  :key="`${item.subscription_name}-${item.invoice_name}`"
                  class="space-y-3 rounded-7 bg-surface-gray-1 p-4"
                  :data-dunning="item.subscription_name"
                >
                  <div class="flex flex-wrap items-start justify-between gap-2">
                    <div class="min-w-0 flex-1">
                      <h2
                        class="truncate text-base font-semibold text-ink-gray-9"
                      >
                        {{ item.customer_name || item.customer }}
                      </h2>
                      <p class="text-sm text-ink-gray-7">
                        {{ item.plan_label }}
                        <span v-if="item.invoice_name"
                          >· {{ item.invoice_name }}</span
                        >
                        · Venció el {{ formatDate(item.due_date) }} ({{
                          item.days_overdue
                        }}
                        días)
                      </p>
                    </div>
                    <StatusChip
                      :label="item.dunning_stage_label"
                      :tone="item.tone || 'warning'"
                    />
                  </div>

                  <div
                    class="flex flex-wrap items-center justify-between gap-3 border-t border-outline-gray-1 pt-3"
                  >
                    <span class="num text-base font-semibold text-ink-gray-9">
                      {{ money(item.outstanding_amount, item.currency) }}
                    </span>
                    <div class="flex flex-wrap items-center gap-2">
                      <Button
                        variant="solid"
                        size="sm"
                        label="Aviso WhatsApp"
                        :loading="
                          reminderSheet.loading &&
                          reminderSheet.targetSub === item.subscription_name &&
                          reminderSheet.channel === 'whatsapp'
                        "
                        :data-dunning-wa="item.subscription_name"
                        @click="prepareReminder(item, 'whatsapp')"
                      />
                      <Button
                        variant="subtle"
                        size="sm"
                        label="Aviso correo"
                        :loading="
                          reminderSheet.loading &&
                          reminderSheet.targetSub === item.subscription_name &&
                          reminderSheet.channel === 'email'
                        "
                        :data-dunning-email="item.subscription_name"
                        @click="prepareReminder(item, 'email')"
                      />
                    </div>
                  </div>
                </li>
              </ul>
            </template>
          </template>
        </template>
      </div>
    </div>

    <BottomSheet
      :open="createSheet.open"
      title="Nueva suscripción"
      subtitle="Programa cobros recurrentes para un cliente"
      @update:open="(v) => (createSheet.open = v)"
    >
      <div class="space-y-4">
        <div class="space-y-1">
          <label
            for="nueva-sub-cliente"
            class="block text-sm font-medium text-ink-gray-9"
          >
            Cliente
          </label>
          <select
            v-if="customers.length"
            id="nueva-sub-cliente"
            v-model="createForm.customer"
            class="min-h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-gray-1 px-3 py-2 text-sm text-ink-gray-9"
            data-testid="create-customer"
          >
            <option value="">Selecciona un cliente…</option>
            <option v-for="c in customers" :key="c.name" :value="c.name">
              {{ c.customer_name }}
            </option>
          </select>
          <input
            v-else
            id="nueva-sub-cliente"
            v-model="createForm.customer"
            type="text"
            placeholder="Nombre del cliente"
            class="min-h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-gray-1 px-3 py-2 text-sm text-ink-gray-9"
            data-testid="create-customer"
          />
        </div>

        <div class="space-y-1">
          <label
            for="nueva-sub-plan"
            class="block text-sm font-medium text-ink-gray-9"
          >
            Plan
          </label>
          <select
            v-if="plans.length"
            id="nueva-sub-plan"
            v-model="createForm.plan"
            class="min-h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-gray-1 px-3 py-2 text-sm text-ink-gray-9"
            data-testid="create-plan"
            @change="onCreatePlanChange"
          >
            <option value="">Selecciona un plan…</option>
            <option v-for="p in plans" :key="p.name" :value="p.name">
              {{ p.plan_name }} · {{ money(p.cost, p.currency) }} ({{
                p.billing_cycle_label
              }})
            </option>
          </select>
          <input
            v-else
            id="nueva-sub-plan"
            v-model="createForm.plan"
            type="text"
            placeholder="Nombre del plan"
            class="min-h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-gray-1 px-3 py-2 text-sm text-ink-gray-9"
            data-testid="create-plan"
          />
        </div>

        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div class="space-y-1">
            <label
              for="nueva-sub-ciclo"
              class="block text-sm font-medium text-ink-gray-9"
            >
              Ciclo de cobro
            </label>
            <select
              id="nueva-sub-ciclo"
              v-model="createForm.billing_cycle"
              class="min-h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-gray-1 px-3 py-2 text-sm text-ink-gray-9"
              data-testid="create-cycle"
            >
              <option
                v-for="opt in CYCLE_OPTIONS"
                :key="opt.value"
                :value="opt.value"
              >
                {{ opt.label }}
              </option>
            </select>
          </div>

          <div class="space-y-1">
            <label
              for="nueva-sub-inicio"
              class="block text-sm font-medium text-ink-gray-9"
            >
              Fecha de inicio
            </label>
            <input
              id="nueva-sub-inicio"
              v-model="createForm.start_date"
              type="date"
              class="min-h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-gray-1 px-3 py-2 text-sm text-ink-gray-9"
              data-testid="create-start-date"
            />
          </div>
        </div>

        <div class="space-y-1">
          <label
            for="nueva-sub-monto"
            class="block text-sm font-medium text-ink-gray-9"
          >
            Monto por ciclo
          </label>
          <input
            id="nueva-sub-monto"
            v-model="createForm.amount"
            type="number"
            min="0"
            step="0.01"
            placeholder="0.00"
            class="min-h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-gray-1 px-3 py-2 text-sm text-ink-gray-9"
            data-testid="create-amount"
          />
        </div>

        <p
          v-if="createSheet.error"
          role="alert"
          class="rounded-6 bg-surface-red-1 px-3 py-2 text-sm text-ink-red-7"
          data-testid="create-error"
        >
          {{ createSheet.error }}
        </p>
      </div>

      <template #actions>
        <Button
          variant="subtle"
          label="Cancelar"
          :disabled="createSheet.busy"
          @click="createSheet.open = false"
        />
        <Button
          variant="solid"
          label="Crear suscripción"
          :loading="createSheet.busy"
          :disabled="createSheet.busy"
          data-testid="create-submit"
          @click="submitCreate"
        />
      </template>
    </BottomSheet>

    <BottomSheet
      :open="upgradeSheet.open"
      title="Cambiar plan"
      :subtitle="
        upgradeSheet.sub
          ? `${upgradeSheet.sub.customer_name} · ${upgradeSheet.sub.plan_label}`
          : ''
      "
      @update:open="(v) => (upgradeSheet.open = v)"
    >
      <div v-if="upgradeSheet.sub" class="space-y-4">
        <div class="rounded-6 bg-surface-gray-1 p-3 text-sm text-ink-gray-7">
          Plan actual:
          <strong class="font-semibold text-ink-gray-9">
            {{ upgradeSheet.sub.plan_label }}
          </strong>
          · {{ money(upgradeSheet.sub.amount, upgradeSheet.sub.currency) }} ·
          Quedan {{ upgradeSheet.sub.remaining_days }} de
          {{ upgradeSheet.sub.cycle_days }} días del ciclo actual.
        </div>

        <div class="space-y-1">
          <label
            for="cambio-plan-nuevo"
            class="block text-sm font-medium text-ink-gray-9"
          >
            Nuevo plan
          </label>
          <select
            id="cambio-plan-nuevo"
            v-model="upgradeSheet.newPlan"
            class="min-h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-gray-1 px-3 py-2 text-sm text-ink-gray-9"
            data-testid="upgrade-plan-select"
            @change="loadUpgradePreview"
          >
            <option value="">Selecciona un plan…</option>
            <option
              v-for="p in availableTargetPlans"
              :key="p.name"
              :value="p.name"
            >
              {{ p.plan_name }} · {{ money(p.cost, p.currency) }} ({{
                p.billing_cycle_label
              }})
            </option>
          </select>
        </div>

        <div
          v-if="activeProration"
          class="space-y-2 rounded-6 bg-surface-gray-1 p-4"
          data-testid="proration-preview"
        >
          <h3 class="text-base font-semibold text-ink-gray-9">
            Ajuste proporcional del ciclo actual
          </h3>
          <div
            class="flex items-center justify-between text-sm text-ink-gray-7"
          >
            <span>Crédito por días sin usar</span>
            <span class="num font-medium text-ink-green-8">
              -{{
                money(activeProration.unused_credit, upgradeSheet.sub.currency)
              }}
            </span>
          </div>
          <div
            class="flex items-center justify-between text-sm text-ink-gray-7"
          >
            <span>Cargo proporcional del nuevo plan</span>
            <span class="num font-medium text-ink-gray-9">
              {{
                money(
                  activeProration.prorated_new_charge,
                  upgradeSheet.sub.currency,
                )
              }}
            </span>
          </div>
          <div
            class="flex items-center justify-between border-t border-outline-gray-2 pt-2 text-base font-semibold text-ink-gray-9"
          >
            <span>{{ prorationSummaryLabel }}</span>
            <span class="num" data-testid="proration-net">
              {{ prorationSummaryValue }}
            </span>
          </div>
        </div>

        <p
          v-if="upgradeSheet.error"
          role="alert"
          class="rounded-6 bg-surface-red-1 px-3 py-2 text-sm text-ink-red-7"
          data-testid="upgrade-error"
        >
          {{ upgradeSheet.error }}
        </p>
      </div>

      <template #actions>
        <Button
          variant="subtle"
          label="Cancelar"
          :disabled="upgradeSheet.busy"
          @click="upgradeSheet.open = false"
        />
        <Button
          variant="solid"
          label="Confirmar cambio"
          :loading="upgradeSheet.busy"
          :disabled="upgradeSheet.busy || !upgradeSheet.newPlan"
          data-testid="upgrade-confirm"
          @click="submitUpgrade"
        />
      </template>
    </BottomSheet>

    <BottomSheet
      :open="prorationSheet.open"
      title="Simular cambio de plan"
      :subtitle="
        prorationSheet.sub
          ? `${prorationSheet.sub.customer_name} · ${prorationSheet.sub.plan_label}`
          : ''
      "
      @update:open="(v) => (prorationSheet.open = v)"
    >
      <div v-if="prorationSheet.sub" class="space-y-4">
        <div class="rounded-6 bg-surface-gray-1 p-3 text-sm text-ink-gray-7">
          Tarifa actual:
          <strong class="num font-semibold text-ink-gray-9">
            {{ money(prorationSheet.sub.amount, prorationSheet.sub.currency) }}
          </strong>
          · Próxima renovación:
          {{ formatDate(prorationSheet.sub.next_renewal_date) }}
        </div>

        <div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div class="space-y-1">
            <label
              for="sim-plan-tarifa"
              class="block text-sm font-medium text-ink-gray-9"
            >
              Nueva tarifa por ciclo
            </label>
            <input
              id="sim-plan-tarifa"
              v-model="prorationSheet.newRate"
              type="number"
              min="0"
              step="0.01"
              class="min-h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-gray-1 px-3 py-2 text-sm text-ink-gray-9"
              data-testid="sim-plan-rate"
            />
          </div>

          <div class="space-y-1">
            <label
              for="sim-plan-fecha"
              class="block text-sm font-medium text-ink-gray-9"
            >
              Fecha efectiva
            </label>
            <input
              id="sim-plan-fecha"
              v-model="prorationSheet.effectiveDate"
              type="date"
              class="min-h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-gray-1 px-3 py-2 text-sm text-ink-gray-9"
              data-testid="sim-plan-date"
            />
          </div>

          <div class="space-y-1">
            <label
              for="sim-plan-dias"
              class="block text-sm font-medium text-ink-gray-9"
            >
              Días del ciclo
            </label>
            <input
              id="sim-plan-dias"
              v-model="prorationSheet.cycleDays"
              type="number"
              min="1"
              step="1"
              class="min-h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-gray-1 px-3 py-2 text-sm text-ink-gray-9"
              data-testid="sim-plan-days"
            />
          </div>
        </div>

        <p
          v-if="prorationSheet.error"
          role="alert"
          class="rounded-6 bg-surface-red-1 px-3 py-2 text-sm text-ink-red-7"
          data-testid="sim-plan-error"
        >
          {{ prorationSheet.error }}
        </p>

        <div
          v-if="prorationSheet.preview"
          class="space-y-2 rounded-6 bg-surface-gray-1 p-4"
          data-testid="sim-plan-result"
        >
          <h3 class="text-base font-semibold text-ink-gray-9">
            Desglose proporcional ({{
              prorationSheet.preview.remaining_days
            }}
            de {{ prorationSheet.preview.cycle_days }} días restantes)
          </h3>
          <div
            class="flex items-center justify-between text-sm text-ink-gray-7"
          >
            <span>Crédito por días sin usar</span>
            <span class="num font-medium text-ink-green-8">
              -{{
                money(
                  prorationSheet.preview.unused_credit,
                  prorationSheet.preview.currency,
                )
              }}
            </span>
          </div>
          <div
            class="flex items-center justify-between text-sm text-ink-gray-7"
          >
            <span>Cargo proporcional del nuevo plan</span>
            <span class="num font-medium text-ink-gray-9">
              {{
                money(
                  prorationSheet.preview.prorated_new_charge,
                  prorationSheet.preview.currency,
                )
              }}
            </span>
          </div>
          <div
            class="flex items-center justify-between border-t border-outline-gray-2 pt-2 text-base font-semibold text-ink-gray-9"
          >
            <span>
              {{
                prorationSheet.preview.net_delta > 0
                  ? 'Diferencia a cobrar hoy'
                  : prorationSheet.preview.net_delta < 0
                    ? 'Saldo a favor del cliente'
                    : 'Sin diferencia hoy'
              }}
            </span>
            <span class="num" data-testid="sim-plan-net">
              {{
                money(
                  Math.abs(prorationSheet.preview.net_delta || 0),
                  prorationSheet.preview.currency,
                )
              }}
            </span>
          </div>
          <div
            v-if="prorationSheet.preview.next_cycle_invoice"
            class="mt-2 rounded-6 border border-outline-gray-2 bg-surface-base p-3 text-sm text-ink-gray-7"
            data-testid="sim-plan-next-invoice"
          >
            <p class="font-semibold text-ink-gray-9">
              Próxima factura ({{
                formatDate(
                  prorationSheet.preview.next_cycle_invoice.billing_date,
                )
              }})
            </p>
            <p>
              Total estimado:
              <strong class="num font-semibold text-ink-gray-9">
                {{
                  money(
                    prorationSheet.preview.next_cycle_invoice.estimated_total,
                    prorationSheet.preview.currency,
                  )
                }}
              </strong>
              <span
                v-if="
                  prorationSheet.preview.next_cycle_invoice.applied_credit > 0
                "
              >
                (incluye crédito aplicado de
                {{
                  money(
                    prorationSheet.preview.next_cycle_invoice.applied_credit,
                    prorationSheet.preview.currency,
                  )
                }})
              </span>
            </p>
          </div>
        </div>
      </div>

      <template #actions>
        <Button
          variant="subtle"
          label="Cerrar"
          :disabled="prorationSheet.busy"
          @click="prorationSheet.open = false"
        />
        <Button
          variant="solid"
          label="Calcular ajuste"
          :loading="prorationSheet.busy"
          :disabled="prorationSheet.busy"
          data-testid="sim-plan-run"
          @click="runProrationPreview"
        />
      </template>
    </BottomSheet>

    <BottomSheet
      :open="reminderSheet.open"
      title="Borrador de aviso de renovación"
      :subtitle="
        reminderSheet.draft
          ? `${reminderSheet.draft.recipient_name} · ${reminderSheet.draft.channel_label}`
          : ''
      "
      @update:open="(v) => (reminderSheet.open = v)"
    >
      <div
        v-if="reminderSheet.draft"
        class="space-y-3"
        data-testid="dunning-draft-body"
      >
        <p
          class="rounded-6 bg-surface-amber-1 px-3 py-2 text-sm font-medium text-ink-amber-8"
        >
          {{ reminderSheet.draft.notice }}
        </p>

        <div class="text-sm text-ink-gray-7">
          <p>
            Etapa:
            <strong class="font-semibold text-ink-gray-9">
              {{ reminderSheet.draft.dunning_stage_label }}
            </strong>
            <span v-if="reminderSheet.draft.recipient_contact">
              · Contacto: {{ reminderSheet.draft.recipient_contact }}
            </span>
          </p>
          <p v-if="reminderSheet.draft.channel === 'email'" class="mt-1">
            Asunto:
            <strong class="font-semibold text-ink-gray-9">
              {{ reminderSheet.draft.subject }}
            </strong>
          </p>
        </div>

        <div class="space-y-1">
          <label
            for="dunning-draft-msg"
            class="block text-sm font-medium text-ink-gray-9"
          >
            Mensaje sugerido
          </label>
          <textarea
            id="dunning-draft-msg"
            v-model="reminderSheet.messageText"
            rows="5"
            class="w-full rounded-6 border border-outline-gray-2 bg-surface-gray-1 p-3 text-sm text-ink-gray-9"
            data-testid="dunning-draft-textarea"
          />
        </div>
      </div>

      <template #actions>
        <Button
          variant="subtle"
          label="Cerrar"
          @click="reminderSheet.open = false"
        />
        <Button
          variant="solid"
          label="Copiar borrador"
          data-testid="dunning-copy"
          @click="copyReminderDraft"
        />
      </template>
    </BottomSheet>

    <BottomSheet
      :open="cancelSheet.open"
      title="Cancelar suscripción"
      @update:open="(v) => (cancelSheet.open = v)"
    >
      <div v-if="cancelSheet.sub" class="space-y-3">
        <p class="text-base text-ink-gray-9">
          ¿Deseas cancelar la suscripción de
          <strong>{{ cancelSheet.sub.customer_name }}</strong>
          ({{ cancelSheet.sub.plan_label }})?
        </p>
        <p class="text-sm text-ink-gray-7">
          Ya no se generarán renovaciones automáticas para este contrato.
        </p>
      </div>
      <template #actions>
        <Button
          variant="subtle"
          label="Volver"
          :disabled="cancelSheet.busy"
          @click="cancelSheet.open = false"
        />
        <Button
          variant="solid"
          label="Confirmar cancelación"
          :loading="cancelSheet.busy"
          :disabled="cancelSheet.busy"
          data-testid="cancel-confirm"
          @click="submitCancel"
        />
      </template>
    </BottomSheet>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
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

const API = 'doco.workspaces.suscripciones_ventas.'
const router = useRouter()

const TAB_OPTIONS = [
  { value: 'contratos', label: 'Contratos' },
  { value: 'renovaciones', label: 'Renovaciones pendientes' },
]

const CYCLE_OPTIONS = [
  { value: 'monthly', label: 'Mensual' },
  { value: 'quarterly', label: 'Trimestral' },
  { value: 'semiannual', label: 'Semestral' },
  { value: 'annual', label: 'Anual' },
]

const activeTab = ref('contratos')
const loading = ref(false)
const error = ref('')
const notice = ref('')
const summary = ref(null)
const activeCompany = ref('')
const statusFilter = ref('all')
const searchQuery = ref('')
const busySub = ref('')
const dunningStageFilter = ref('all')

const dunningState = reactive({
  loading: false,
  error: '',
  data: null,
})

const prorationSheet = reactive({
  open: false,
  busy: false,
  error: '',
  sub: null,
  newRate: '',
  effectiveDate: '',
  cycleDays: 30,
  preview: null,
})

const reminderSheet = reactive({
  open: false,
  loading: false,
  targetSub: '',
  channel: 'whatsapp',
  draft: null,
  messageText: '',
})

const createSheet = reactive({
  open: false,
  busy: false,
  error: '',
  requestId: '',
})

const createForm = reactive({
  customer: '',
  plan: '',
  billing_cycle: 'monthly',
  start_date: '',
  amount: '',
})

const upgradeSheet = reactive({
  open: false,
  busy: false,
  previewLoading: false,
  error: '',
  sub: null,
  newPlan: '',
  serverProration: null,
  requestId: '',
})

const cancelSheet = reactive({
  open: false,
  busy: false,
  sub: null,
  requestId: '',
})

function newRequestId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID()
  return `sub-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

function todayIso() {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function errorMessage(err) {
  return errorText(err, 'Ocurrió un problema inesperado.')
}

const currency = computed(() => summary.value?.currency || tenantCurrency())
const metrics = computed(() => summary.value?.metrics || {})
const subscriptions = computed(() => summary.value?.subscriptions || [])
const plans = computed(() => summary.value?.plans || [])
const customers = computed(() => summary.value?.customers || [])
const companyScopes = computed(() => summary.value?.companies || [])
const canCreate = computed(() =>
  Boolean(summary.value?.permissions?.can_create),
)
const canWrite = computed(() => Boolean(summary.value?.permissions?.can_write))

const dunningCurrency = computed(
  () => dunningState.data?.currency || currency.value,
)
const dunningSummary = computed(() => dunningState.data?.summary || {})
const dunningItems = computed(() => dunningState.data?.items || [])

const dunningStageChips = computed(() => [
  { value: 'all', label: 'Todas', count: dunningItems.value.length },
  {
    value: 'primer_aviso',
    label: '1er aviso',
    count: dunningSummary.value.primer_aviso_count || 0,
  },
  {
    value: 'segundo_aviso',
    label: '2do aviso',
    count: dunningSummary.value.segundo_aviso_count || 0,
  },
  {
    value: 'riesgo_cancelacion',
    label: 'Riesgo de cancelación',
    count: dunningSummary.value.riesgo_cancelacion_count || 0,
  },
])

const filteredDunningItems = computed(() => {
  if (dunningStageFilter.value === 'all') return dunningItems.value
  return dunningItems.value.filter(
    (item) => item.dunning_stage === dunningStageFilter.value,
  )
})

function money(value, curr = currency.value) {
  return formatCurrency(value ?? 0, curr || currency.value)
}

function formatDate(iso) {
  if (!iso) return 'Sin fecha'
  const parts = String(iso).slice(0, 10).split('-').map(Number)
  if (parts.length !== 3 || parts.some(Number.isNaN)) return String(iso)
  return formatLocaleDate(new Date(parts[0], parts[1] - 1, parts[2]))
}

const churnHint = computed(() => {
  const rate = Number(metrics.value.monthly_churn_rate || 0)
  if (rate <= 0) return 'Sin bajas en los últimos 30 días'
  return `Bajas del mes: ${formatNumber(rate, { maximumFractionDigits: 1 })}%`
})

const portfolioHint = computed(() => {
  const trials = Number(metrics.value.trial_count || 0)
  const paused = Number(metrics.value.paused_count || 0)
  return `${trials} en prueba · ${paused} en pausa`
})

const atRiskHint = computed(() => {
  const risk = Number(metrics.value.at_risk_count || 0)
  return risk > 0 ? `${risk} con pago pendiente` : 'Todos los cobros al día'
})

const renewalHint = computed(() => {
  const count = Number(metrics.value.renewal_30d_count || 0)
  return count === 1
    ? '1 contrato por renovar'
    : `${count} contratos por renovar`
})

const renewingPillCount = computed(
  () =>
    Number(metrics.value.renewal_30d_count || 0) +
    Number(metrics.value.at_risk_count || 0),
)

const statusChips = computed(() => [
  { value: 'all', label: 'Todas', count: metrics.value.total_count ?? 0 },
  { value: 'active', label: 'Activas', count: metrics.value.active_count ?? 0 },
  {
    value: 'paused',
    label: 'En pausa',
    count: metrics.value.paused_count ?? 0,
  },
  { value: 'renewing', label: 'Por vencer', count: renewingPillCount.value },
])

const filteredSubscriptions = computed(() => {
  const q = searchQuery.value.trim().toLowerCase()
  if (!q) return subscriptions.value
  return subscriptions.value.filter((sub) => {
    const haystack = [
      sub.customer_name,
      sub.customer,
      sub.plan_label,
      sub.plan,
      sub.name,
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
    return haystack.includes(q)
  })
})

const emptyMessage = computed(() => {
  if (searchQuery.value.trim()) {
    return 'No encontramos contratos que coincidan con tu búsqueda.'
  }
  if (statusFilter.value !== 'all') {
    return 'No hay suscripciones con este filtro.'
  }
  return 'Crea la primera suscripción recurrente para comenzar a proyectar tus ingresos.'
})

const availableTargetPlans = computed(() => {
  const current = upgradeSheet.sub?.plan
  return plans.value.filter((p) => p.name !== current)
})

const localProration = computed(() => {
  const sub = upgradeSheet.sub
  const target = plans.value.find((p) => p.name === upgradeSheet.newPlan)
  if (!sub || !target) return null
  const cycleDays = Math.max(Number(sub.cycle_days || 30), 1)
  const remaining = Math.min(
    Math.max(Number(sub.remaining_days || 0), 0),
    cycleDays,
  )
  const ratio = remaining / cycleDays
  const roundCent = (v) => Math.round(v * 100) / 100
  const unusedCredit = roundCent(Number(sub.amount || 0) * ratio)
  const newCharge = roundCent(Number(target.cost || 0) * ratio)
  const netCharge = roundCent(newCharge - unusedCredit)
  return {
    unused_credit: unusedCredit,
    prorated_new_charge: newCharge,
    net_charge: netCharge,
    amount_due_now: netCharge > 0 ? netCharge : 0,
    credit_balance: netCharge < 0 ? Math.abs(netCharge) : 0,
  }
})

const activeProration = computed(
  () => upgradeSheet.serverProration || localProration.value,
)

const prorationSummaryLabel = computed(() => {
  const pr = activeProration.value
  if (!pr) return ''
  if (pr.net_charge > 0) return 'Cobro adicional hoy'
  if (pr.net_charge < 0) return 'Saldo a favor del cliente'
  return 'Sin diferencia por cobrar'
})

const prorationSummaryValue = computed(() => {
  const pr = activeProration.value
  const curr = upgradeSheet.sub?.currency || currency.value
  if (!pr) return ''
  if (pr.net_charge > 0) return money(pr.amount_due_now, curr)
  if (pr.net_charge < 0) return money(pr.credit_balance, curr)
  return money(0, curr)
})

function statusToneFor(statusKey) {
  if (statusKey === 'active') return 'success'
  if (statusKey === 'paused' || statusKey === 'trial') return 'warning'
  if (statusKey === 'past_due' || statusKey === 'cancelled') return 'danger'
  return 'neutral'
}

function renewalDistanceLabel(sub) {
  const days = Number(sub.days_to_renewal)
  if (Number.isNaN(days)) return 'Sin fecha programada'
  if (days < 0) return `Venció hace ${Math.abs(days)} día(s)`
  if (days === 0) return 'Renueva hoy'
  if (days === 1) return 'Renueva mañana'
  return `En ${days} días`
}

async function load() {
  loading.value = true
  error.value = ''
  try {
    const params = {}
    if (activeCompany.value) params.company = activeCompany.value
    if (statusFilter.value && statusFilter.value !== 'all') {
      params.status = statusFilter.value
    }
    const res = await call(API + 'resumen_suscripciones_ventas', params)
    summary.value = res
    if (res?.company) activeCompany.value = res.company
  } catch (err) {
    error.value = errorMessage(err)
  } finally {
    loading.value = false
  }
}

function setCompany(company) {
  activeCompany.value = company
  load()
  if (activeTab.value === 'renovaciones') {
    loadDunning()
  }
}

function goToPrecios() {
  router?.push?.({ name: 'VentasPrecios' })
}

function refreshActiveView() {
  load()
  if (activeTab.value === 'renovaciones') {
    loadDunning()
  }
}

function setActiveTab(next) {
  if (!next || next === activeTab.value) return
  activeTab.value = next
  if (next === 'renovaciones') {
    loadDunning()
  }
}

async function loadDunning() {
  dunningState.loading = true
  dunningState.error = ''
  try {
    const params = {}
    if (activeCompany.value) params.company = activeCompany.value
    dunningState.data = await call(API + 'cobros_renovacion_fallidos', params)
  } catch (err) {
    dunningState.error = errorMessage(err)
  } finally {
    dunningState.loading = false
  }
}

function openProrationSheet(sub) {
  prorationSheet.sub = sub
  prorationSheet.newRate = String(Number(sub.amount || 0))
  prorationSheet.effectiveDate = todayIso()
  prorationSheet.cycleDays = Number(sub.cycle_days || 30)
  prorationSheet.preview = null
  prorationSheet.error = ''
  prorationSheet.open = true
}

async function runProrationPreview() {
  if (!prorationSheet.sub) return
  prorationSheet.busy = true
  prorationSheet.error = ''
  try {
    prorationSheet.preview = await call(API + 'previsualizar_cambio_plan', {
      subscription_name: prorationSheet.sub.name,
      new_plan_rate: Number(prorationSheet.newRate || 0),
      effective_date: prorationSheet.effectiveDate || todayIso(),
      billing_cycle_days: Number(prorationSheet.cycleDays || 30),
    })
  } catch (err) {
    prorationSheet.preview = null
    prorationSheet.error = errorMessage(err)
  } finally {
    prorationSheet.busy = false
  }
}

async function prepareReminder(item, canal) {
  reminderSheet.loading = true
  reminderSheet.targetSub = item.subscription_name
  reminderSheet.channel = canal
  notice.value = ''
  error.value = ''
  try {
    const draft = await call(API + 'preparar_aviso_renovacion', {
      subscription_name: item.subscription_name,
      canal,
    })
    reminderSheet.draft = draft
    reminderSheet.messageText = draft?.message || ''
    reminderSheet.open = true
  } catch (err) {
    error.value = errorMessage(err)
  } finally {
    reminderSheet.loading = false
  }
}

async function copyReminderDraft() {
  try {
    if (globalThis.navigator?.clipboard?.writeText) {
      await globalThis.navigator.clipboard.writeText(reminderSheet.messageText)
    }
    notice.value = 'Borrador copiado al portapapeles.'
    reminderSheet.open = false
  } catch {
    notice.value = 'Selecciona y copia el mensaje antes de enviarlo.'
  }
}

function setStatusFilter(next) {
  statusFilter.value = next
  load()
}

function openCreateSheet() {
  createForm.customer = customers.value[0]?.name || ''
  createForm.plan = plans.value[0]?.name || ''
  createForm.billing_cycle = plans.value[0]?.billing_cycle || 'monthly'
  createForm.start_date = todayIso()
  createForm.amount =
    plans.value[0]?.cost !== undefined ? String(plans.value[0].cost) : ''
  createSheet.error = ''
  createSheet.requestId = newRequestId()
  createSheet.open = true
}

function onCreatePlanChange() {
  const selected = plans.value.find((p) => p.name === createForm.plan)
  if (!selected) return
  createForm.billing_cycle = selected.billing_cycle || 'monthly'
  createForm.amount = String(selected.cost ?? '')
}

async function submitCreate() {
  createSheet.error = ''
  if (!createForm.customer.trim()) {
    createSheet.error = 'Selecciona un cliente para continuar.'
    return
  }
  if (!createForm.plan.trim()) {
    createSheet.error = 'Selecciona o escribe un plan para continuar.'
    return
  }
  createSheet.busy = true
  try {
    const payload = {
      company: activeCompany.value,
      customer: createForm.customer.trim(),
      plan: createForm.plan.trim(),
      start_date: createForm.start_date || todayIso(),
      billing_cycle: createForm.billing_cycle,
      request_id: createSheet.requestId,
    }
    if (createForm.amount !== '' && createForm.amount !== null) {
      payload.amount = Number(createForm.amount)
    }
    const res = await call(API + 'crear_suscripcion_cliente', payload)
    createSheet.open = false
    notice.value = res?.message || 'Suscripción creada correctamente.'
    await load()
  } catch (err) {
    createSheet.error = errorMessage(err)
  } finally {
    createSheet.busy = false
  }
}

async function runStatusAction(sub, action) {
  busySub.value = sub.name
  notice.value = ''
  error.value = ''
  try {
    const res = await call(API + 'cambiar_estado_suscripcion', {
      name: sub.name,
      action,
      request_id: newRequestId(),
    })
    notice.value = res?.message || 'Suscripción actualizada.'
    await load()
  } catch (err) {
    error.value = errorMessage(err)
  } finally {
    busySub.value = ''
  }
}

function openUpgradeSheet(sub) {
  upgradeSheet.sub = sub
  const firstAlt = plans.value.find((p) => p.name !== sub.plan)
  upgradeSheet.newPlan = firstAlt?.name || ''
  upgradeSheet.serverProration = null
  upgradeSheet.error = ''
  upgradeSheet.requestId = newRequestId()
  upgradeSheet.open = true
  if (upgradeSheet.newPlan) {
    loadUpgradePreview()
  }
}

async function loadUpgradePreview() {
  if (!upgradeSheet.sub || !upgradeSheet.newPlan) {
    upgradeSheet.serverProration = null
    return
  }
  upgradeSheet.previewLoading = true
  upgradeSheet.error = ''
  try {
    const res = await call(API + 'cambiar_estado_suscripcion', {
      name: upgradeSheet.sub.name,
      action: 'preview_upgrade',
      new_plan: upgradeSheet.newPlan,
    })
    upgradeSheet.serverProration = res?.proration || null
  } catch (err) {
    upgradeSheet.serverProration = null
    upgradeSheet.error = errorMessage(err)
  } finally {
    upgradeSheet.previewLoading = false
  }
}

async function submitUpgrade() {
  if (!upgradeSheet.sub || !upgradeSheet.newPlan) return
  upgradeSheet.busy = true
  upgradeSheet.error = ''
  try {
    const res = await call(API + 'cambiar_estado_suscripcion', {
      name: upgradeSheet.sub.name,
      action: 'upgrade',
      new_plan: upgradeSheet.newPlan,
      request_id: upgradeSheet.requestId,
    })
    upgradeSheet.open = false
    notice.value = res?.message || 'Plan actualizado correctamente.'
    await load()
  } catch (err) {
    upgradeSheet.error = errorMessage(err)
  } finally {
    upgradeSheet.busy = false
  }
}

function openCancelSheet(sub) {
  cancelSheet.sub = sub
  cancelSheet.requestId = newRequestId()
  cancelSheet.open = true
}

async function submitCancel() {
  if (!cancelSheet.sub) return
  cancelSheet.busy = true
  try {
    const res = await call(API + 'cambiar_estado_suscripcion', {
      name: cancelSheet.sub.name,
      action: 'cancel',
      request_id: cancelSheet.requestId,
    })
    cancelSheet.open = false
    notice.value = res?.message || 'Suscripción cancelada.'
    await load()
  } catch (err) {
    error.value = errorMessage(err)
  } finally {
    cancelSheet.busy = false
  }
}

onMounted(load)
</script>
