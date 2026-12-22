<template>
  <!-- Pólizas contables y Cierre contable (/crm/bancos/polizas & /crm/bancos/cierre):
       manual multi-line Journal Entry composer with live Cargo/Abono balance,
       1-tap reversal on submitted entries, and universal country-neutral period close. -->
  <div
    class="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto"
    data-polizas-cierre
  >
    <AppBar
      :title="appBarTitle"
      context="Contabilidad"
      :back="{ name: 'Bancos', query: companyQuery }"
      back-label="Volver a Bancos"
      :loading="appBarLoading"
    >
      <template #actions>
        <Button
          v-if="activeTab === 'polizas' && polizasData?.can_create"
          variant="solid"
          size="sm"
          icon-left="lucide-plus"
          label="Nueva póliza"
          data-polizas-new
          @click="openComposer"
        />
      </template>
    </AppBar>

    <div class="mx-auto w-full max-w-3xl flex-none px-4 pt-2">
      <Segmented
        :model-value="activeTab"
        :options="TABS"
        fit="content"
        label="Sección contable"
        @update:model-value="switchTab"
      />
    </div>

    <p
      v-if="banner"
      role="status"
      class="mx-auto mt-3 w-[calc(100%-2rem)] max-w-3xl rounded-6 bg-surface-green-2 px-4 py-3 text-sm font-medium text-ink-green-8"
      data-polizas-banner
    >
      {{ banner }}
    </p>

    <!-- ===================== TAB 1: PÓLIZAS ===================== -->
    <div
      v-if="activeTab === 'polizas'"
      class="mx-auto w-full max-w-3xl flex-none pb-24 lg:pb-10"
      data-tab-polizas
    >
      <div class="mt-2 flex flex-wrap items-center gap-2 px-4">
        <FilterChips
          class="flex-1 py-1"
          :model-value="estadoFilter"
          :chips="ESTADO_CHIPS"
          :deselectable="false"
          label="Estado de pólizas"
          @update:model-value="onEstadoChange"
        />
      </div>

      <div class="mt-2 flex items-center gap-2 px-4">
        <Field
          v-model="searchQuery"
          class="min-w-0 flex-1"
          label="Buscar pólizas"
          placeholder="Folio, concepto o tipo…"
          data-polizas-search
          @update:model-value="scheduleSearch"
        />
        <Button
          v-if="polizasData?.can_create"
          class="flex-none sm:hidden"
          variant="solid"
          size="lg"
          icon-left="lucide-plus"
          label="Nueva"
          @click="openComposer"
        />
      </div>

      <p
        v-if="polizasData?.acc_frozen_upto"
        class="mx-4 mt-2 text-xs text-ink-gray-7"
        data-polizas-frozen-note
      >
        Período contable bloqueado hasta
        <span class="font-medium text-ink-gray-8">{{
          polizasData.acc_frozen_upto
        }}</span
        >.
      </p>

      <p
        v-if="polizasError"
        role="alert"
        class="mx-4 my-3 rounded-6 bg-surface-red-1 p-4 text-sm text-ink-red-7"
        data-polizas-error
      >
        {{ polizasError }}
      </p>

      <div
        v-else-if="!polizasData"
        role="status"
        aria-label="Cargando pólizas…"
        class="space-y-3 px-4 py-4"
      >
        <div
          v-for="n in 4"
          :key="n"
          class="h-16 animate-pulse rounded-6 bg-surface-gray-2"
        />
      </div>

      <EmptyState
        v-else-if="!polizasData.polizas.length"
        class="py-10"
        state="empty"
        title="Sin pólizas para mostrar"
        message="Crea una póliza manual o cambia el filtro de estado."
      />

      <ul
        v-else
        class="mt-3 divide-y divide-outline-gray-1 border-y border-outline-gray-1"
        data-polizas-list
      >
        <li
          v-for="row in polizasData.polizas"
          :key="row.name"
          class="bg-surface-base"
          :data-poliza-row="row.name"
        >
          <div class="flex items-start gap-3 px-4 py-3">
            <button
              type="button"
              class="min-w-0 flex-1 text-left"
              :aria-expanded="String(expandedName === row.name)"
              @click="toggleExpand(row.name)"
            >
              <div class="flex flex-wrap items-center gap-2">
                <span class="font-semibold text-ink-gray-9">{{
                  row.name
                }}</span>
                <StatusChip
                  :label="row.status"
                  :tone="statusToneFor(row.status_key)"
                />
                <span
                  v-if="row.reversed_by"
                  class="text-xs text-ink-gray-6"
                  data-poliza-reversed-tag
                >
                  Revertida ({{ row.reversed_by }})
                </span>
                <span
                  v-else-if="row.is_reversal"
                  class="text-xs text-ink-gray-6"
                >
                  Reversión
                </span>
              </div>
              <p class="mt-0.5 truncate text-sm text-ink-gray-8">
                {{ row.user_remark || row.voucher_type }}
              </p>
              <p class="mt-0.5 text-xs text-ink-gray-7">
                {{ formatDate(row.posting_date) || row.posting_date }} ·
                {{ voucherTypeLabel(row.voucher_type) }} ·
                {{ row.line_count }} líneas
              </p>
            </button>

            <div class="flex flex-none flex-col items-end gap-1.5">
              <span
                class="whitespace-nowrap text-sm font-semibold tabular-nums text-ink-gray-9"
              >
                {{ money(row.total_debit, currency) }}
              </span>
              <Button
                v-if="row.reversible"
                variant="outline"
                size="xs"
                icon-left="lucide-rotate-ccw"
                label="Revertir"
                :data-poliza-revert="row.name"
                @click="openRevertSheet(row)"
              />
            </div>
          </div>

          <!-- Expanded account lines -->
          <div
            v-if="expandedName === row.name && row.accounts?.length"
            class="border-t border-outline-gray-1 bg-surface-gray-1 px-4 py-2.5"
            data-poliza-lines
          >
            <div
              class="grid grid-cols-[1fr_auto_auto] gap-x-3 gap-y-1 text-xs text-ink-gray-7"
            >
              <span class="font-medium text-ink-gray-6">Cuenta</span>
              <span class="text-right font-medium text-ink-gray-6">Cargo</span>
              <span class="text-right font-medium text-ink-gray-6">Abono</span>
              <template v-for="(line, i) in row.accounts" :key="i">
                <span class="truncate text-ink-gray-9">
                  {{ line.account }}
                  <span v-if="line.cost_center" class="text-ink-gray-6">
                    · {{ line.cost_center }}
                  </span>
                </span>
                <span class="text-right tabular-nums text-ink-gray-9">
                  {{ line.debit ? money(line.debit, currency) : '—' }}
                </span>
                <span class="text-right tabular-nums text-ink-gray-9">
                  {{ line.credit ? money(line.credit, currency) : '—' }}
                </span>
              </template>
            </div>
          </div>
        </li>
      </ul>
    </div>

    <ReglasBancoPanel
      v-else-if="activeTab === 'reglas'"
      :company="company"
      @banner="flashBanner"
      @loading="(v) => (reglasLoading = v)"
    />

    <PolizasRecurrentesPanel
      v-else-if="activeTab === 'recurrentes'"
      :company="company"
      @banner="flashBanner"
      @loading="(v) => (recurrentesLoading = v)"
    />

    <!-- ===================== TAB 2: CIERRE DE PERÍODO ===================== -->
    <div
      v-else
      class="mx-auto w-full max-w-3xl flex-none space-y-4 px-4 pb-24 pt-3 lg:pb-10"
      data-tab-cierre
    >
      <!-- Period Selector -->
      <section
        class="flex flex-wrap items-end gap-2 rounded-7 border border-outline-gray-2 bg-surface-base p-3"
        aria-label="Selector de período"
        data-cierre-period
      >
        <Button
          variant="subtle"
          size="md"
          icon="lucide-chevron-left"
          tooltip="Mes anterior"
          aria-label="Mes anterior"
          data-cierre-prev
          @click="shiftPeriod(-1)"
        />
        <Field
          :model-value="String(selectedMonth)"
          class="min-w-[9rem] flex-1"
          type="select"
          label="Mes"
          :options="MONTH_OPTIONS"
          @update:model-value="(v) => setPeriod(selectedYear, Number(v))"
        />
        <Field
          :model-value="String(selectedYear)"
          class="w-28 flex-none"
          type="select"
          label="Año"
          :options="yearOptions"
          @update:model-value="(v) => setPeriod(Number(v), selectedMonth)"
        />
        <Button
          variant="subtle"
          size="md"
          icon="lucide-chevron-right"
          tooltip="Mes siguiente"
          aria-label="Mes siguiente"
          data-cierre-next
          @click="shiftPeriod(1)"
        />
      </section>

      <p
        v-if="cierreError"
        role="alert"
        class="rounded-6 bg-surface-red-1 p-4 text-sm text-ink-red-7"
        data-cierre-error
      >
        {{ cierreError }}
      </p>

      <div
        v-else-if="!cierreData"
        role="status"
        aria-label="Cargando estado de cierre…"
        class="space-y-3"
      >
        <div class="h-28 animate-pulse rounded-7 bg-surface-gray-2" />
        <div class="h-20 animate-pulse rounded-7 bg-surface-gray-2" />
        <div class="h-20 animate-pulse rounded-7 bg-surface-gray-2" />
      </div>

      <template v-else>
        <!-- Readiness Hero -->
        <section
          class="rounded-7 border border-outline-gray-2 bg-surface-base p-4"
          aria-label="Resumen de cierre"
          data-cierre-hero
        >
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p class="text-xs font-medium text-ink-gray-7">
                Período {{ cierreData.period.start }} al
                {{ cierreData.period.end }}
              </p>
              <h2 class="mt-0.5 text-xl font-semibold text-ink-gray-9">
                {{ semaforoTitle(cierreData.semaforo) }}
              </h2>
            </div>
            <StatusChip
              :label="
                cierreData.freeze.is_locked
                  ? `Bloqueado hasta ${cierreData.freeze.acc_frozen_upto}`
                  : 'Período abierto'
              "
              :tone="cierreData.freeze.is_locked ? 'success' : 'warning'"
              data-cierre-lock-chip
            />
          </div>

          <p class="mt-1 text-sm text-ink-gray-6">
            {{ cierreData.progress.ok }} de
            {{ cierreData.progress.total }} controles en orden ({{
              cierreData.progress.pct
            }}%).
            <template v-if="cierreData.freeze.period_closing_voucher">
              Cierre anual registrado:
              <span class="font-medium text-ink-gray-8">{{
                cierreData.freeze.period_closing_voucher.name
              }}</span
              >.
            </template>
          </p>

          <!-- Trial Balance strip -->
          <div
            class="mt-3 grid grid-cols-3 gap-px overflow-hidden rounded-6 border border-outline-gray-2 bg-surface-gray-2"
            data-cierre-trial-balance
          >
            <div class="bg-surface-base p-2.5">
              <p class="text-xs text-ink-gray-7">Cargos</p>
              <p class="text-sm font-semibold tabular-nums text-ink-gray-9">
                {{ money(cierreData.trial_balance.debit, cierreCurrency) }}
              </p>
            </div>
            <div class="bg-surface-base p-2.5">
              <p class="text-xs text-ink-gray-7">Abonos</p>
              <p class="text-sm font-semibold tabular-nums text-ink-gray-9">
                {{ money(cierreData.trial_balance.credit, cierreCurrency) }}
              </p>
            </div>
            <div class="bg-surface-base p-2.5">
              <p class="text-xs text-ink-gray-7">Diferencia</p>
              <p
                class="text-sm font-semibold tabular-nums"
                :class="
                  cierreData.trial_balance.balanced
                    ? 'text-ink-green-8'
                    : 'text-ink-red-7'
                "
              >
                {{ money(cierreData.trial_balance.difference, cierreCurrency) }}
              </p>
            </div>
          </div>

          <!-- 1-tap Period Lock CTA -->
          <div
            v-if="cierreData.can_lock"
            class="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-outline-gray-1 pt-3"
          >
            <p class="text-xs text-ink-gray-7">
              {{
                cierreData.freeze.is_locked
                  ? 'Puedes ajustar la fecha de bloqueo contable.'
                  : 'Bloquea este período para evitar cambios retroactivos en libros.'
              }}
            </p>
            <Button
              variant="solid"
              :theme="cierreData.ready ? 'green' : 'gray'"
              size="md"
              icon-left="lucide-lock"
              :label="
                cierreData.freeze.is_locked
                  ? 'Actualizar bloqueo'
                  : `Bloquear hasta ${cierreData.period.end}`
              "
              data-cierre-lock-open
              @click="openLockSheet"
            />
          </div>
        </section>

        <!-- Universal Checklist -->
        <section
          aria-label="Lista de verificación de cierre"
          data-cierre-checklist
        >
          <h3 class="mb-2 text-base font-semibold text-ink-gray-8">
            Controles del período
          </h3>
          <ul
            class="divide-y divide-outline-gray-1 overflow-hidden rounded-7 border border-outline-gray-2 bg-surface-base"
          >
            <li
              v-for="item in cierreData.checks"
              :key="item.key"
              class="flex items-start gap-3 px-4 py-3"
              :data-cierre-check="item.key"
            >
              <StatusChip
                class="mt-0.5 flex-none"
                :label="checkBadge(item.estado)"
                :tone="checkTone(item.estado)"
              />
              <div class="min-w-0 flex-1">
                <p class="text-sm font-medium text-ink-gray-9">
                  {{ item.label }}
                </p>
                <p class="mt-0.5 text-xs text-ink-gray-7">
                  {{ item.detail }}
                </p>
              </div>
              <router-link
                v-if="item.route && item.estado !== 'ok'"
                :to="item.route"
                class="flex-none rounded-full px-2.5 py-1 text-xs font-medium text-[var(--muelle-accent)] hover:underline"
              >
                Revisar
              </router-link>
            </li>
          </ul>
        </section>

        <!-- Nested SAT Fiscal Checks (only when erpnext_mexico_compliance is installed) -->
        <section
          v-if="cierreData.sat_installed"
          aria-label="Validaciones fiscales SAT"
          data-cierre-sat
        >
          <div class="mb-2 flex items-center justify-between gap-2">
            <h3 class="text-base font-semibold text-ink-gray-8">
              Validaciones fiscales SAT
            </h3>
            <StatusChip
              v-if="cierreData.sat_cierre"
              :label="`SAT: ${cierreData.sat_cierre.semaforo || 'revisar'}`"
              :tone="satTone(cierreData.sat_cierre.semaforo)"
            />
          </div>

          <p
            v-if="cierreData.sat_error"
            class="rounded-6 bg-surface-amber-1 p-3 text-xs text-ink-amber-8"
            data-cierre-sat-error
          >
            {{ cierreData.sat_error }}
          </p>

          <ul
            v-else-if="cierreData.sat_cierre?.checks?.length"
            class="divide-y divide-outline-gray-1 overflow-hidden rounded-7 border border-outline-gray-2 bg-surface-base"
          >
            <li
              v-for="check in cierreData.sat_cierre.checks"
              :key="check.key"
              class="flex items-start gap-3 px-4 py-3"
              :data-cierre-sat-check="check.key"
            >
              <StatusChip
                class="mt-0.5 flex-none"
                :label="checkBadge(check.estado)"
                :tone="checkTone(check.estado)"
              />
              <div class="min-w-0 flex-1">
                <p class="text-sm font-medium text-ink-gray-9">
                  {{ check.label }}
                </p>
                <p class="mt-0.5 text-xs text-ink-gray-7">
                  {{ check.detail }}
                </p>
              </div>
            </li>
          </ul>

          <!-- The month's taxes close in Contador; here only the books do. -->
          <a
            href="/contador/impuestos?tab=cierre"
            class="press mt-2 inline-flex min-h-11 items-center rounded-full bg-surface-gray-2 px-4 text-base font-medium text-ink-gray-8"
            data-cierre-contador
            >Cierre fiscal en Contador</a
          >
        </section>
      </template>
    </div>

    <!-- ===================== COMPOSER SHEET ===================== -->
    <BottomSheet
      v-model:open="composerOpen"
      title="Nueva póliza contable"
      subtitle="Los cargos y abonos deben cuadrar al centavo."
      :dismissible="!composerSaving"
    >
      <div class="space-y-4" data-poliza-composer>
        <p
          v-if="composerError"
          role="alert"
          class="rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7"
          data-composer-error
        >
          {{ composerError }}
        </p>

        <DateField
          v-model="composer.posting_date"
          label="Fecha de póliza"
          mode="date"
          required
        />

        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field
            v-model="composer.voucher_type"
            type="select"
            label="Tipo de póliza"
            :options="voucherTypeOptions"
          />
          <Field
            v-model="composer.user_remark"
            label="Concepto"
            placeholder="Ej. Provisión de nómina, ajuste mensual…"
            data-composer-remark
          />
        </div>

        <!-- Live Cargo / Abono Balance Indicator -->
        <section
          class="rounded-6 border p-3"
          :class="
            isBalanced
              ? 'border-outline-green-3 bg-surface-green-1'
              : totalDebitCents > 0 || totalCreditCents > 0
                ? 'border-outline-red-2 bg-surface-red-1'
                : 'border-outline-gray-2 bg-surface-gray-1'
          "
          aria-live="polite"
          data-composer-balance
        >
          <div class="grid grid-cols-3 gap-2 text-center">
            <div>
              <p class="text-xs text-ink-gray-7">Cargos</p>
              <p
                class="text-sm font-semibold tabular-nums text-ink-gray-9"
                data-composer-total-debit
              >
                {{ money(totalDebitCents / 100, currency) }}
              </p>
            </div>
            <div>
              <p class="text-xs text-ink-gray-7">Abonos</p>
              <p
                class="text-sm font-semibold tabular-nums text-ink-gray-9"
                data-composer-total-credit
              >
                {{ money(totalCreditCents / 100, currency) }}
              </p>
            </div>
            <div>
              <p class="text-xs text-ink-gray-7">Diferencia</p>
              <p
                class="text-sm font-semibold tabular-nums"
                :class="
                  isBalanced
                    ? 'text-ink-green-8'
                    : diffCents > 0
                      ? 'text-ink-red-7'
                      : 'text-ink-gray-7'
                "
                data-composer-diff
              >
                {{ money(diffCents / 100, currency) }}
              </p>
            </div>
          </div>
          <p
            class="mt-1.5 text-center text-xs font-medium"
            :class="
              isBalanced
                ? 'text-ink-green-8'
                : diffCents > 0
                  ? 'text-ink-red-7'
                  : 'text-ink-gray-6'
            "
            data-composer-balance-text
          >
            {{
              isBalanced
                ? 'Cuadra al centavo: lista para guardar.'
                : diffCents > 0
                  ? `Falta cuadrar ${money(diffCents / 100, currency)} entre cargos y abonos.`
                  : 'Captura al menos un cargo y un abono.'
            }}
          </p>
        </section>

        <!-- Multi-line Accounts -->
        <div class="space-y-3" data-composer-lines>
          <div class="flex items-center justify-between">
            <h3 class="text-base font-semibold text-ink-gray-8">
              Partidas ({{ composer.lines.length }})
            </h3>
            <Button
              variant="subtle"
              size="xs"
              icon-left="lucide-plus"
              label="Agregar línea"
              data-composer-add-line
              @click="addLine"
            />
          </div>

          <div
            v-for="(line, idx) in composer.lines"
            :key="line.id"
            class="space-y-2 rounded-6 border border-outline-gray-2 bg-surface-base p-3"
            :data-composer-line="idx"
          >
            <div class="flex items-center justify-between gap-2">
              <span class="text-xs font-medium text-ink-gray-6">
                Línea {{ idx + 1 }}
              </span>
              <Button
                v-if="composer.lines.length > 2"
                variant="ghost"
                theme="red"
                size="xs"
                icon-left="lucide-trash-2"
                label="Quitar"
                :data-composer-remove-line="idx"
                @click="removeLine(idx)"
              />
            </div>

            <Field
              v-model="line.account"
              type="select"
              label="Cuenta contable"
              placeholder="Selecciona una cuenta…"
              :options="accountOptions"
              :data-line-account="idx"
            />

            <div class="grid grid-cols-2 gap-2">
              <Field
                :model-value="line.debit"
                type="money"
                :currency="currency"
                label="Cargo"
                placeholder="0.00"
                :data-line-debit="idx"
                @update:model-value="(v) => onDebitInput(idx, v)"
              />
              <Field
                :model-value="line.credit"
                type="money"
                :currency="currency"
                label="Abono"
                placeholder="0.00"
                :data-line-credit="idx"
                @update:model-value="(v) => onCreditInput(idx, v)"
              />
            </div>

            <Field
              v-model="line.user_remark"
              label="Nota de partida (opcional)"
              placeholder="Referencia o detalle"
            />
          </div>
        </div>

        <Switch
          v-if="polizasData?.can_submit"
          v-model="composer.submit"
          label="Contabilizar al guardar"
          description="Si lo desactivas, se guardará en borrador."
          data-composer-submit-switch
        />
      </div>

      <template #actions>
        <Button
          variant="solid"
          theme="green"
          size="lg"
          :disabled="!canSubmitComposer || composerSaving"
          :loading="composerSaving"
          :label="
            composer.submit && polizasData?.can_submit
              ? 'Contabilizar póliza'
              : 'Guardar borrador'
          "
          data-poliza-submit
          @click="submitComposer"
        />
      </template>
    </BottomSheet>

    <!-- ===================== REVERT CONFIRMATION SHEET ===================== -->
    <BottomSheet
      v-model:open="revertOpen"
      title="Revertir póliza"
      :subtitle="
        revertTarget
          ? `Se creará una póliza inversa de ${revertTarget.name} intercambiando cargos y abonos.`
          : ''
      "
      :dismissible="!revertSaving"
    >
      <div v-if="revertTarget" class="space-y-3" data-revert-sheet>
        <p
          v-if="revertError"
          role="alert"
          class="rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7"
          data-revert-error
        >
          {{ revertError }}
        </p>

        <div class="rounded-6 bg-surface-gray-1 p-3 text-sm">
          <p class="font-semibold text-ink-gray-9">{{ revertTarget.name }}</p>
          <p class="text-ink-gray-7">
            {{ revertTarget.user_remark || revertTarget.voucher_type }}
          </p>
          <p class="mt-1 font-medium tabular-nums text-ink-gray-9">
            Importe: {{ money(revertTarget.total_debit, currency) }}
          </p>
        </div>

        <DateField
          v-model="revertDate"
          label="Fecha de la póliza de reversión"
          mode="date"
          required
        />
      </div>

      <template #actions>
        <Button
          variant="solid"
          theme="red"
          size="lg"
          :disabled="!revertDate || revertSaving"
          :loading="revertSaving"
          label="Confirmar reversión"
          data-revert-confirm
          @click="confirmRevert"
        />
      </template>
    </BottomSheet>

    <!-- ===================== LOCK PERIOD CONFIRMATION SHEET ===================== -->
    <BottomSheet
      v-model:open="lockOpen"
      title="Bloquear período contable"
      subtitle="Nadie podrá registrar o modificar pólizas en fechas iguales o anteriores al bloqueo."
      :dismissible="!lockSaving"
    >
      <div class="space-y-3" data-lock-sheet>
        <p
          v-if="lockError"
          role="alert"
          class="rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7"
          data-lock-error
        >
          {{ lockError }}
        </p>

        <p
          v-if="cierreData && !cierreData.ready"
          class="rounded-6 bg-surface-red-1 p-3 text-xs text-ink-red-7"
        >
          Atención: la balanza de comprobación presenta un descuadre en este
          período. Verifica antes de bloquear.
        </p>
        <p
          v-else-if="cierreData && cierreData.semaforo === 'amarillo'"
          class="rounded-6 bg-surface-amber-1 p-3 text-xs text-ink-amber-8"
        >
          Aún hay movimientos o borradores pendientes de revisar en el período.
          Puedes bloquear si ya los validaste.
        </p>

        <DateField
          v-model="lockDate"
          label="Bloquear contabilidad hasta"
          mode="date"
          required
        />
      </div>

      <template #actions>
        <Button
          variant="solid"
          theme="green"
          size="lg"
          :disabled="!lockDate || lockSaving"
          :loading="lockSaving"
          label="Confirmar bloqueo"
          data-lock-confirm
          @click="confirmLock"
        />
      </template>
    </BottomSheet>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { call } from 'frappe-ui'
import {
  AppBar,
  BottomSheet,
  Button,
  DateField,
  EmptyState,
  Field,
  FilterChips,
  Segmented,
  StatusChip,
  Switch,
} from '@/components/ui'
import { errorText, money } from '@/components/bancos/bancos'
import PolizasRecurrentesPanel from '@/components/bancos/PolizasRecurrentesPanel.vue'
import ReglasBancoPanel from '@/components/bancos/ReglasBancoPanel.vue'
import { formatDate } from '@/utils/display'
import { tenantCurrency } from '@/utils/tenantFormat'

const SERVICE = 'doco.workspaces.polizas_cierre'

const TABS = [
  { value: 'polizas', label: 'Pólizas' },
  { value: 'reglas', label: 'Reglas bancarias' },
  { value: 'recurrentes', label: 'Recurrentes y diferidos' },
  { value: 'cierre', label: 'Cierre contable' },
]

const ESTADO_CHIPS = [
  { value: 'all', label: 'Todas' },
  { value: 'submitted', label: 'Contabilizadas' },
  { value: 'draft', label: 'Borrador' },
  { value: 'cancelled', label: 'Canceladas' },
]

const MONTH_OPTIONS = [
  { value: '1', label: 'Enero' },
  { value: '2', label: 'Febrero' },
  { value: '3', label: 'Marzo' },
  { value: '4', label: 'Abril' },
  { value: '5', label: 'Mayo' },
  { value: '6', label: 'Junio' },
  { value: '7', label: 'Julio' },
  { value: '8', label: 'Agosto' },
  { value: '9', label: 'Septiembre' },
  { value: '10', label: 'Octubre' },
  { value: '11', label: 'Noviembre' },
  { value: '12', label: 'Diciembre' },
]

const VOUCHER_LABELS = {
  'Journal Entry': 'Póliza de diario',
  'Opening Entry': 'Póliza de apertura',
  'Depreciation Entry': 'Depreciación',
  'Write Off Entry': 'Cancelación / Castigo',
  'Bank Entry': 'Póliza bancaria',
  'Cash Entry': 'Póliza de efectivo',
  'Credit Card Entry': 'Tarjeta de crédito',
  'Debit Note': 'Nota de débito',
  'Credit Note': 'Nota de crédito',
  'Contra Entry': 'Traspaso entre cuentas',
  'Deferred Revenue': 'Ingreso diferido',
  'Deferred Expense': 'Gasto diferido',
}

function api(method, args = {}) {
  const params = {}
  for (const [key, value] of Object.entries(args)) {
    if (value === undefined || value === null || value === '') continue
    params[key] = value
  }
  return call(`${SERVICE}.${method}`, params)
}

function todayIso() {
  const d = new Date()
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function newRequestId(prefix) {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function')
    return `${prefix}-${crypto.randomUUID()}`
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

function parseToCents(raw) {
  const cleaned = String(raw ?? '')
    .replace(/,/g, '')
    .trim()
  if (!cleaned) return 0
  const n = Number(cleaned)
  if (!Number.isFinite(n) || n < 0) return NaN
  return Math.round(n * 100)
}

const route = useRoute()
const router = useRouter()

const company = computed(() => String(route.query.empresa || ''))
const companyQuery = computed(() =>
  company.value ? { empresa: company.value } : {},
)
const activeTab = computed(() => {
  if (route.name === 'CierrePeriodo' || route.path.endsWith('/cierre')) {
    return 'cierre'
  }
  const section = String(route.query.seccion || '')
  if (section === 'reglas' || section === 'recurrentes') return section
  return 'polizas'
})

const reglasLoading = ref(false)
const recurrentesLoading = ref(false)

const appBarTitle = computed(() => {
  if (activeTab.value === 'cierre') return 'Cierre contable'
  if (activeTab.value === 'reglas') return 'Reglas bancarias'
  if (activeTab.value === 'recurrentes') return 'Recurrentes y diferidos'
  return 'Pólizas'
})

const appBarLoading = computed(() => {
  if (activeTab.value === 'cierre') return cierreLoading.value
  if (activeTab.value === 'reglas') return reglasLoading.value
  if (activeTab.value === 'recurrentes') return recurrentesLoading.value
  return polizasLoading.value
})

const banner = ref('')
let bannerTimer = 0
function flashBanner(msg) {
  banner.value = msg
  clearTimeout(bannerTimer)
  bannerTimer = setTimeout(() => {
    banner.value = ''
  }, 5000)
}

function switchTab(tab) {
  if (tab === 'cierre') {
    router.replace({ name: 'CierrePeriodo', query: companyQuery.value })
    return
  }
  const nextQuery = { ...companyQuery.value }
  if (tab === 'reglas' || tab === 'recurrentes') {
    nextQuery.seccion = tab
  }
  router.replace({ name: 'Polizas', query: nextQuery })
}

// Tab 1: Pólizas
const polizasData = ref(null)
const polizasLoading = ref(false)
const polizasError = ref('')
const estadoFilter = ref('all')
const searchQuery = ref('')
const expandedName = ref('')

const currency = computed(() => polizasData.value?.currency || tenantCurrency())

const voucherTypeOptions = computed(() =>
  (polizasData.value?.voucher_types || ['Journal Entry']).map((v) => ({
    value: v,
    label: VOUCHER_LABELS[v] || v,
  })),
)

const accountOptions = computed(() =>
  (polizasData.value?.accounts || []).map((a) => ({
    value: a.name,
    label: a.account_number ? `${a.account_number} · ${a.label}` : a.label,
  })),
)

function voucherTypeLabel(type) {
  return VOUCHER_LABELS[type] || type || 'Póliza de diario'
}

function statusToneFor(key) {
  if (key === 'submitted') return 'success'
  if (key === 'cancelled') return 'danger'
  return 'neutral'
}

function toggleExpand(name) {
  expandedName.value = expandedName.value === name ? '' : name
}

let polizasSeq = 0
async function loadPolizas() {
  const mine = ++polizasSeq
  polizasLoading.value = true
  polizasError.value = ''
  try {
    const res = await api('listar_polizas', {
      company: company.value,
      estado: estadoFilter.value === 'all' ? '' : estadoFilter.value,
      query: searchQuery.value.trim(),
    })
    if (mine === polizasSeq) polizasData.value = res
  } catch (err) {
    if (mine === polizasSeq) polizasError.value = errorText(err)
  } finally {
    if (mine === polizasSeq) polizasLoading.value = false
  }
}

function onEstadoChange(next) {
  if (!next) return
  estadoFilter.value = next
  loadPolizas()
}

let searchTimer = 0
function scheduleSearch() {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(() => {
    loadPolizas()
  }, 220)
}

// Composer state
let lineIdSeq = 1
function blankLine() {
  return {
    id: lineIdSeq++,
    account: '',
    debit: '',
    credit: '',
    user_remark: '',
  }
}

const composerOpen = ref(false)
const composerSaving = ref(false)
const composerError = ref('')
const composerRequestId = ref('')
const composer = reactive({
  posting_date: todayIso(),
  voucher_type: 'Journal Entry',
  user_remark: '',
  submit: true,
  lines: [blankLine(), blankLine()],
})

function openComposer() {
  composerError.value = ''
  composerRequestId.value = newRequestId('je')
  composer.posting_date = todayIso()
  composer.voucher_type = 'Journal Entry'
  composer.user_remark = ''
  composer.submit = Boolean(polizasData.value?.can_submit)
  composer.lines = [blankLine(), blankLine()]
  composerOpen.value = true
}

function addLine() {
  composer.lines.push(blankLine())
}

function removeLine(idx) {
  if (composer.lines.length <= 2) return
  composer.lines.splice(idx, 1)
}

function onDebitInput(idx, val) {
  composer.lines[idx].debit = val
  if (parseToCents(val) > 0) composer.lines[idx].credit = ''
}

function onCreditInput(idx, val) {
  composer.lines[idx].credit = val
  if (parseToCents(val) > 0) composer.lines[idx].debit = ''
}

const parsedLines = computed(() =>
  composer.lines.map((line) => ({
    account: String(line.account || '').trim(),
    debitCents: parseToCents(line.debit),
    creditCents: parseToCents(line.credit),
    user_remark: String(line.user_remark || '').trim(),
  })),
)

const totalDebitCents = computed(() =>
  parsedLines.value.reduce(
    (sum, l) => sum + (Number.isNaN(l.debitCents) ? 0 : l.debitCents),
    0,
  ),
)

const totalCreditCents = computed(() =>
  parsedLines.value.reduce(
    (sum, l) => sum + (Number.isNaN(l.creditCents) ? 0 : l.creditCents),
    0,
  ),
)

const diffCents = computed(() =>
  Math.abs(totalDebitCents.value - totalCreditCents.value),
)

const hasInvalidAmounts = computed(() =>
  parsedLines.value.some(
    (l) => Number.isNaN(l.debitCents) || Number.isNaN(l.creditCents),
  ),
)

const isBalanced = computed(
  () =>
    !hasInvalidAmounts.value &&
    totalDebitCents.value > 0 &&
    diffCents.value === 0,
)

const allLinesComplete = computed(
  () =>
    parsedLines.value.length >= 2 &&
    parsedLines.value.every(
      (l) =>
        Boolean(l.account) &&
        !Number.isNaN(l.debitCents) &&
        !Number.isNaN(l.creditCents) &&
        ((l.debitCents > 0 && l.creditCents === 0) ||
          (l.creditCents > 0 && l.debitCents === 0)),
    ),
)

const canSubmitComposer = computed(
  () =>
    Boolean(composer.posting_date) &&
    isBalanced.value &&
    allLinesComplete.value,
)

async function submitComposer() {
  if (!canSubmitComposer.value || composerSaving.value) return
  composerSaving.value = true
  composerError.value = ''
  try {
    const accountsPayload = parsedLines.value.map((l) => ({
      account: l.account,
      debit: l.debitCents / 100,
      credit: l.creditCents / 100,
      ...(l.user_remark ? { user_remark: l.user_remark } : {}),
    }))
    const res = await api('crear_poliza', {
      company: company.value || polizasData.value?.company || '',
      posting_date: composer.posting_date,
      user_remark: composer.user_remark,
      voucher_type: composer.voucher_type,
      accounts: JSON.stringify(accountsPayload),
      submit: composer.submit && polizasData.value?.can_submit ? 1 : 0,
      request_id: composerRequestId.value,
    })
    composerOpen.value = false
    flashBanner(
      res.docstatus === 1
        ? `Póliza ${res.name} contabilizada.`
        : `Borrador ${res.name} guardado.`,
    )
    await loadPolizas()
  } catch (err) {
    composerError.value = errorText(err)
  } finally {
    composerSaving.value = false
  }
}

// Revert sheet state
const revertOpen = ref(false)
const revertSaving = ref(false)
const revertError = ref('')
const revertTarget = ref(null)
const revertDate = ref(todayIso())
const revertRequestId = ref('')

function openRevertSheet(row) {
  revertTarget.value = row
  revertDate.value = todayIso()
  revertError.value = ''
  revertRequestId.value = newRequestId('rev')
  revertOpen.value = true
}

async function confirmRevert() {
  if (!revertTarget.value || !revertDate.value || revertSaving.value) return
  revertSaving.value = true
  revertError.value = ''
  try {
    const res = await api('revertir_poliza', {
      company: company.value || polizasData.value?.company || '',
      name: revertTarget.value.name,
      posting_date: revertDate.value,
      request_id: revertRequestId.value,
    })
    revertOpen.value = false
    flashBanner(`Póliza ${revertTarget.value.name} revertida con ${res.name}.`)
    await loadPolizas()
  } catch (err) {
    revertError.value = errorText(err)
  } finally {
    revertSaving.value = false
  }
}

// Tab 2: Cierre contable
const now = new Date()
const selectedYear = ref(now.getFullYear())
const selectedMonth = ref(now.getMonth() + 1)
const cierreData = ref(null)
const cierreLoading = ref(false)
const cierreError = ref('')

const cierreCurrency = computed(
  () => cierreData.value?.currency || currency.value,
)

const yearOptions = computed(() => {
  const base = now.getFullYear()
  const years = []
  for (let y = base + 1; y >= base - 5; y -= 1) {
    years.push({ value: String(y), label: String(y) })
  }
  return years
})

function setPeriod(y, m) {
  selectedYear.value = y
  selectedMonth.value = m
  loadCierre()
}

function shiftPeriod(delta) {
  let y = selectedYear.value
  let m = selectedMonth.value + delta
  if (m < 1) {
    m = 12
    y -= 1
  } else if (m > 12) {
    m = 1
    y += 1
  }
  setPeriod(y, m)
}

function semaforoTitle(semaforo) {
  if (semaforo === 'verde') return 'Listo para cerrar'
  if (semaforo === 'rojo') return 'Balanza descuadrada — requiere atención'
  return 'Pendientes por revisar antes del cierre'
}

function checkBadge(estado) {
  if (estado === 'ok') return 'Listo'
  if (estado === 'bad') return 'Error'
  return 'Revisar'
}

function checkTone(estado) {
  if (estado === 'ok') return 'success'
  if (estado === 'bad') return 'danger'
  return 'warning'
}

function satTone(semaforo) {
  if (semaforo === 'verde') return 'success'
  if (semaforo === 'rojo') return 'danger'
  return 'warning'
}

let cierreSeq = 0
async function loadCierre() {
  const mine = ++cierreSeq
  cierreLoading.value = true
  cierreError.value = ''
  try {
    const res = await api('cierre_estado', {
      company: company.value,
      year: selectedYear.value,
      month: selectedMonth.value,
    })
    if (mine === cierreSeq) cierreData.value = res
  } catch (err) {
    if (mine === cierreSeq) cierreError.value = errorText(err)
  } finally {
    if (mine === cierreSeq) cierreLoading.value = false
  }
}

// Lock period sheet state
const lockOpen = ref(false)
const lockSaving = ref(false)
const lockError = ref('')
const lockDate = ref('')
const lockRequestId = ref('')

function openLockSheet() {
  lockDate.value = cierreData.value?.period?.end || todayIso()
  lockError.value = ''
  lockRequestId.value = newRequestId('lock')
  lockOpen.value = true
}

async function confirmLock() {
  if (!lockDate.value || lockSaving.value) return
  lockSaving.value = true
  lockError.value = ''
  try {
    const res = await api('bloquear_periodo', {
      company: company.value || cierreData.value?.company || '',
      upto_date: lockDate.value,
      request_id: lockRequestId.value,
    })
    lockOpen.value = false
    flashBanner(`Período contable bloqueado hasta ${res.acc_frozen_upto}.`)
    await loadCierre()
  } catch (err) {
    lockError.value = errorText(err)
  } finally {
    lockSaving.value = false
  }
}

watch(
  () => `${activeTab.value}|${company.value}`,
  () => {
    if (activeTab.value === 'cierre') loadCierre()
    else if (activeTab.value === 'polizas') loadPolizas()
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  clearTimeout(searchTimer)
  clearTimeout(bannerTimer)
})
</script>
