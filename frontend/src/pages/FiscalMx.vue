<template>
  <!-- Cumplimiento fiscal MX (/bancos/fiscal-mx): DIOT 54 columnas, Lista 69-B y Nómina e IMSS. -->
  <div
    class="relative flex h-full min-w-0 flex-1 flex-col overflow-hidden"
    data-testid="fiscal-mx-page"
  >
    <AppBar
      :back="{ name: 'Bancos' }"
      back-label="Volver a Bancos"
      context="Bancos"
      title="Cumplimiento fiscal MX"
      :loading="loading"
    >
      <template #actions>
        <Button
          label="Actualizar"
          variant="subtle"
          class="min-h-10"
          :loading="loading"
          data-testid="btn-refresh"
          @click="loadResumen"
        />
      </template>
    </AppBar>

    <div class="min-h-0 flex-1 overflow-y-auto pb-28 sm:pb-12">
      <div class="mx-auto w-full max-w-6xl space-y-5 px-4 pt-3 sm:px-6">
        <section
          class="space-y-4 rounded-7 border border-outline-gray-2 bg-surface-base p-4"
          aria-label="Periodo fiscal"
        >
          <div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label class="block">
              <span class="mb-1 block text-xs font-medium text-ink-gray-7"
                >Mes</span
              >
              <select
                v-model.number="selectedMonth"
                class="form-select block min-h-11 w-full rounded-6 text-sm"
                data-testid="select-month"
                @change="loadResumen"
              >
                <option
                  v-for="item in MONTHS"
                  :key="item.value"
                  :value="item.value"
                >
                  {{ item.label }}
                </option>
              </select>
            </label>
            <label class="block">
              <span class="mb-1 block text-xs font-medium text-ink-gray-7"
                >Ejercicio</span
              >
              <select
                v-model.number="selectedYear"
                class="form-select block min-h-11 w-full rounded-6 text-sm"
                data-testid="select-year"
                @change="loadResumen"
              >
                <option v-for="yr in years" :key="yr" :value="yr">
                  {{ yr }}
                </option>
              </select>
            </label>
            <div
              v-if="resumen"
              class="flex flex-col justify-center rounded-6 bg-surface-gray-1 px-3 py-2"
              data-testid="company-badge"
            >
              <span class="text-xs font-medium text-ink-gray-7">Empresa</span>
              <span class="truncate text-sm font-semibold text-ink-gray-9">
                {{ resumen.company }}
              </span>
              <span v-if="resumen.rfc" class="text-xs text-ink-gray-7">
                RFC {{ resumen.rfc }}
              </span>
            </div>
          </div>

          <div
            v-if="resumen?.contabilidad_electronica"
            class="flex flex-wrap items-center gap-2 border-t border-outline-gray-1 pt-3"
            data-testid="conta-electronica-strip"
          >
            <span class="text-xs font-medium text-ink-gray-7"
              >Contabilidad electrónica:</span
            >
            <StatusChip
              :label="
                resumen.contabilidad_electronica.catalogo?.listo
                  ? `Catálogo listo (${resumen.contabilidad_electronica.catalogo.cuentas_mapeadas}/${resumen.contabilidad_electronica.catalogo.cuentas_totales})`
                  : `Catálogo pendiente (${resumen.contabilidad_electronica.catalogo?.cuentas_mapeadas || 0}/${resumen.contabilidad_electronica.catalogo?.cuentas_totales || 0})`
              "
              :tone="
                resumen.contabilidad_electronica.catalogo?.listo
                  ? 'success'
                  : 'warning'
              "
            />
            <StatusChip
              :label="
                resumen.contabilidad_electronica.balanza?.listo
                  ? 'Balanza lista'
                  : 'Balanza sin movimientos'
              "
              :tone="
                resumen.contabilidad_electronica.balanza?.listo
                  ? 'success'
                  : 'neutral'
              "
            />
            <StatusChip
              :label="
                resumen.contabilidad_electronica.polizas?.listo
                  ? 'Pólizas listas'
                  : 'Pólizas sin movimientos'
              "
              :tone="
                resumen.contabilidad_electronica.polizas?.listo
                  ? 'success'
                  : 'neutral'
              "
            />
          </div>
        </section>

        <EmptyState
          v-if="error"
          role="alert"
          state="error"
          title="No pudimos cargar el resumen fiscal"
          :message="error"
          action="Intentar de nuevo"
          data-testid="fiscal-error"
          @action="loadResumen"
        />
        <EmptyState
          v-else-if="!resumen"
          role="status"
          state="loading"
          title="Consultando cumplimiento fiscal…"
          data-testid="fiscal-loading"
        />
        <template v-else>
          <KpiGrid data-testid="fiscal-kpis">
            <KpiTile
              label="Proveedores DIOT"
              :value="formatInt(resumen.diot?.proveedores_count || 0)"
              :hint="
                resumen.diot?.avisos_count
                  ? `${resumen.diot.avisos_count} aviso(s) por revisar`
                  : 'Sin avisos en el formato'
              "
              data-testid="kpi-diot-proveedores"
            />
            <KpiTile
              label="IVA acreditable"
              :value="money(resumen.diot?.iva_acreditable_total || 0)"
              :hint="`Retenido: ${money(resumen.diot?.iva_retenido_total || 0)}`"
              data-testid="kpi-iva-acreditable"
            />
            <KpiTile
              label="Alertas 69-B"
              :value="formatInt(alertas69bCount)"
              :tone="alertas69bCount > 0 ? 'danger' : 'success'"
              :hint="
                alertas69bCount > 0
                  ? 'Revisa proveedores en riesgo'
                  : 'Sin proveedores en riesgo'
              "
              data-testid="kpi-alertas-69b"
            />
            <KpiTile
              label="Empleados IMSS"
              :value="formatInt(resumen.nomina?.empleados_activos || 0)"
              :hint="`Patronal est.: ${money(resumen.nomina?.patronal_estimado || 0)}`"
              data-testid="kpi-empleados-imss"
            />
          </KpiGrid>

          <Segmented
            :model-value="activeTab"
            :options="TABS"
            label="Secciones de cumplimiento fiscal"
            fit="content"
            data-testid="fiscal-tabs"
            @update:model-value="switchTab"
          />

          <section
            v-if="activeTab === 'diot'"
            class="space-y-4 rounded-7 border border-outline-gray-2 bg-surface-base p-4"
            aria-label="DIOT 54 columnas"
            data-testid="panel-diot"
          >
            <div
              class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <div>
                <h2 class="text-base font-semibold text-ink-gray-9">
                  Declaración Informativa de Operaciones con Terceros (54
                  columnas)
                </h2>
                <p class="mt-0.5 text-sm text-ink-gray-7">
                  Base flujo pagado del periodo {{ periodLabel }}.
                </p>
              </div>
              <Button
                label="Descargar archivo DIOT (.txt)"
                variant="solid"
                class="min-h-10"
                :loading="downloadingDiot"
                data-testid="btn-download-diot"
                @click="downloadDiotTxt"
              />
            </div>

            <div
              v-if="diotWarnings.length"
              class="rounded-6 border border-outline-amber-2 bg-surface-amber-1 p-3.5"
              role="status"
              data-testid="diot-warnings"
            >
              <h3 class="text-base font-semibold text-ink-amber-8">
                Avisos antes de subir al portal del SAT ({{
                  diotWarnings.length
                }})
              </h3>
              <ul class="mt-2 space-y-1.5 text-sm text-ink-amber-9">
                <li
                  v-for="(warn, idx) in diotWarnings"
                  :key="`${warn.rfc}-${idx}`"
                >
                  <span class="font-semibold">{{ warn.rfc || 'Sin RFC' }}</span>
                  · {{ warn.nombre }}:
                  {{ (warn.avisos || []).join('; ') }}
                </li>
              </ul>
            </div>

            <EmptyState
              v-if="!diotRows.length"
              state="empty"
              title="Sin operaciones pagadas a proveedores en este mes"
              message="Cuando registres pagos a proveedores en el periodo aparecerán aquí para generar la DIOT."
              data-testid="diot-empty"
            />
            <div v-else class="overflow-x-auto">
              <table
                class="w-full min-w-[640px] border-collapse text-left text-sm"
                data-testid="diot-table"
              >
                <thead>
                  <tr
                    class="border-b border-outline-gray-2 text-xs font-medium text-ink-gray-7"
                  >
                    <th class="py-2 pr-3">RFC</th>
                    <th class="py-2 pr-3">Proveedor</th>
                    <th class="py-2 pr-3">Operación</th>
                    <th class="py-2 pr-3 text-right">Base 16%</th>
                    <th class="py-2 pr-3 text-right">Base 8%</th>
                    <th class="py-2 pr-3 text-right">IVA acreditable</th>
                    <th class="py-2 text-right">IVA retenido</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-outline-gray-1">
                  <tr
                    v-for="(row, idx) in diotRows"
                    :key="`${row.rfc}-${row.tipo_operacion}-${idx}`"
                  >
                    <td class="py-2.5 pr-3 font-mono text-xs text-ink-gray-9">
                      {{ row.rfc || '—' }}
                    </td>
                    <td class="py-2.5 pr-3 font-medium text-ink-gray-9">
                      {{ row.nombre }}
                    </td>
                    <td class="py-2.5 pr-3 text-ink-gray-7">
                      {{ row.tipo_tercero }} / {{ row.tipo_operacion }}
                    </td>
                    <td class="py-2.5 pr-3 text-right tabular-nums">
                      {{ money(row.base_16 || 0) }}
                    </td>
                    <td class="py-2.5 pr-3 text-right tabular-nums">
                      {{ money(row.base_8 || 0) }}
                    </td>
                    <td
                      class="py-2.5 pr-3 text-right font-semibold tabular-nums"
                    >
                      {{
                        money(
                          (row.iva_16 || 0) +
                            (row.iva_8 || 0) +
                            (row.iva_import_16 || 0),
                        )
                      }}
                    </td>
                    <td class="py-2.5 text-right tabular-nums">
                      {{ money(row.iva_retenido || 0) }}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          <section
            v-else-if="activeTab === 'efos'"
            class="space-y-4 rounded-7 border border-outline-gray-2 bg-surface-base p-4"
            aria-label="Lista 69-B"
            data-testid="panel-efos"
          >
            <div
              class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <div>
                <h2 class="text-base font-semibold text-ink-gray-9">
                  Revisión de proveedores contra lista 69-B (EFOS)
                </h2>
                <p class="mt-0.5 text-sm text-ink-gray-7">
                  Consulta local del padrón 69-B del SAT.
                  <span v-if="efosData?.ultima_actualizacion">
                    Última actualización: {{ efosData.ultima_actualizacion }}.
                  </span>
                </p>
              </div>
              <Button
                label="Verificar proveedores"
                variant="subtle"
                class="min-h-10"
                :loading="loadingEfos"
                data-testid="btn-verify-efos"
                @click="runEfosCheck()"
              />
            </div>

            <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label class="block">
                <span class="mb-1 block text-xs font-medium text-ink-gray-7"
                  >Buscar en resultados</span
                >
                <input
                  v-model="efosSearch"
                  type="search"
                  placeholder="Filtra por RFC o razón social…"
                  class="form-input block min-h-11 w-full rounded-6 text-sm"
                  data-testid="efos-search"
                />
              </label>
              <div class="flex items-end gap-2">
                <label class="block flex-1">
                  <span class="mb-1 block text-xs font-medium text-ink-gray-7"
                    >Revisar RFCs específicos</span
                  >
                  <input
                    v-model="manualRfcs"
                    type="text"
                    placeholder="Ej. AAA010101AAA, BBB020202BBB"
                    class="form-input block min-h-11 w-full rounded-6 text-sm"
                    data-testid="efos-manual-rfcs"
                  />
                </label>
                <Button
                  label="Revisar"
                  variant="solid"
                  class="min-h-11"
                  :loading="loadingEfos"
                  data-testid="btn-check-manual-rfcs"
                  @click="runEfosCheck(manualRfcs)"
                />
              </div>
            </div>

            <div class="flex flex-wrap gap-2" data-testid="efos-summary-chips">
              <StatusChip
                :label="`Revisados: ${formatInt(efosData?.total_revisados || 0)}`"
                tone="neutral"
              />
              <StatusChip
                :label="`Definitivos: ${formatInt(efosData?.definitivos_count || 0)}`"
                :tone="
                  (efosData?.definitivos_count || 0) > 0 ? 'danger' : 'neutral'
                "
              />
              <StatusChip
                :label="`Presuntos: ${formatInt(efosData?.presuntos_count || 0)}`"
                :tone="
                  (efosData?.presuntos_count || 0) > 0 ? 'warning' : 'neutral'
                "
              />
              <StatusChip
                :label="`Sin coincidencia: ${formatInt(efosData?.limpios_count || 0)}`"
                tone="success"
              />
            </div>

            <EmptyState
              v-if="efosError"
              role="alert"
              state="error"
              title="No pudimos verificar la lista 69-B"
              :message="efosError"
              action="Intentar de nuevo"
              @action="runEfosCheck()"
            />
            <EmptyState
              v-else-if="!filteredEfosRows.length"
              state="empty"
              title="Sin proveedores para mostrar"
              message="Ajusta la búsqueda o ingresa uno o más RFCs para verificar su situación en el padrón local 69-B."
              data-testid="efos-empty"
            />
            <div v-else class="overflow-x-auto">
              <table
                class="w-full min-w-[580px] border-collapse text-left text-sm"
                data-testid="efos-table"
              >
                <thead>
                  <tr
                    class="border-b border-outline-gray-2 text-xs font-medium text-ink-gray-7"
                  >
                    <th class="py-2 pr-3">RFC</th>
                    <th class="py-2 pr-3">Proveedor</th>
                    <th class="py-2 pr-3">Situación 69-B</th>
                    <th class="py-2">Publicación</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-outline-gray-1">
                  <tr
                    v-for="row in filteredEfosRows"
                    :key="`${row.rfc}-${row.supplier}`"
                    :data-efos-rfc="row.rfc"
                  >
                    <td class="py-2.5 pr-3 font-mono text-xs text-ink-gray-9">
                      {{ row.rfc }}
                    </td>
                    <td class="py-2.5 pr-3 font-medium text-ink-gray-9">
                      {{ row.nombre }}
                    </td>
                    <td class="py-2.5 pr-3">
                      <StatusChip
                        :label="row.situacion"
                        :tone="efosTone(row.nivel_riesgo)"
                      />
                    </td>
                    <td class="py-2.5 text-ink-gray-7">
                      {{ row.publicacion || '—' }}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          <section
            v-else
            class="space-y-4"
            aria-label="Nómina e IMSS"
            data-testid="panel-nomina"
          >
            <div
              class="space-y-4 rounded-7 border border-outline-gray-2 bg-surface-base p-4"
            >
              <div>
                <h2 class="text-base font-semibold text-ink-gray-9">
                  Resumen mensual de IMSS e Infonavit
                </h2>
                <p class="mt-0.5 text-sm text-ink-gray-7">
                  Estimación sobre {{ resumen.nomina?.dias_mes || 30 }} días del
                  mes · Prima de riesgo
                  {{ formatRate(resumen.nomina?.prima_riesgo_pct || 0.5) }}%
                  <span v-if="resumen.nomina?.uma_diaria">
                    · UMA diaria {{ money(resumen.nomina.uma_diaria) }}
                  </span>
                </p>
              </div>

              <div class="grid grid-cols-1 gap-3 sm:grid-cols-4">
                <div class="rounded-6 bg-surface-gray-1 p-3">
                  <span class="block text-xs font-medium text-ink-gray-7"
                    >Cuota patronal</span
                  >
                  <strong
                    class="mt-1 block text-base font-semibold tabular-nums text-ink-gray-9"
                    data-testid="nomina-patronal"
                  >
                    {{ money(resumen.nomina?.patronal_estimado || 0) }}
                  </strong>
                </div>
                <div class="rounded-6 bg-surface-gray-1 p-3">
                  <span class="block text-xs font-medium text-ink-gray-7"
                    >Cuota obrera</span
                  >
                  <strong
                    class="mt-1 block text-base font-semibold tabular-nums text-ink-gray-9"
                    data-testid="nomina-obrero"
                  >
                    {{ money(resumen.nomina?.obrero_estimado || 0) }}
                  </strong>
                </div>
                <div class="rounded-6 bg-surface-gray-1 p-3">
                  <span class="block text-xs font-medium text-ink-gray-7"
                    >Infonavit (5%)</span
                  >
                  <strong
                    class="mt-1 block text-base font-semibold tabular-nums text-ink-gray-9"
                    data-testid="nomina-infonavit"
                  >
                    {{ money(resumen.nomina?.infonavit_estimado || 0) }}
                  </strong>
                </div>
                <div class="rounded-6 bg-surface-gray-1 p-3">
                  <span class="block text-xs font-medium text-ink-gray-7"
                    >Total obrero-patronal</span
                  >
                  <strong
                    class="mt-1 block text-base font-semibold tabular-nums text-ink-gray-9"
                    data-testid="nomina-total"
                  >
                    {{ money(resumen.nomina?.total_estimado || 0) }}
                  </strong>
                </div>
              </div>

              <div
                v-if="nominaChecks.length"
                class="rounded-6 border border-outline-amber-2 bg-surface-amber-1 p-3.5"
                data-testid="nomina-checks"
              >
                <h3 class="text-base font-semibold text-ink-amber-8">
                  Revisiones rápidas de nómina
                </h3>
                <ul class="mt-2 space-y-1 text-sm text-ink-amber-9">
                  <li v-for="(item, idx) in nominaChecks" :key="idx">
                    {{ item }}
                  </li>
                </ul>
              </div>
            </div>

            <div
              v-if="resumen.nomina?.ptu"
              class="space-y-3 rounded-7 border border-outline-gray-2 bg-surface-base p-4"
              data-testid="nomina-ptu-card"
            >
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 class="text-base font-semibold text-ink-gray-9">
                    Preparación de PTU (utilidades
                    {{ resumen.nomina.ptu.anio_utilidad }})
                  </h2>
                  <p class="mt-0.5 text-sm text-ink-gray-7">
                    Reparto de ley {{ resumen.nomina.ptu.porcentaje_ley }}% ·
                    Exento hasta {{ resumen.nomina.ptu.exento_umas }} UMA.
                  </p>
                </div>
                <StatusChip
                  :label="
                    resumen.nomina.ptu.listo
                      ? 'Base salarial lista'
                      : 'Faltan salarios por capturar'
                  "
                  :tone="resumen.nomina.ptu.listo ? 'success' : 'warning'"
                />
              </div>
              <div class="grid grid-cols-1 gap-3 text-sm sm:grid-cols-3">
                <div class="rounded-6 bg-surface-gray-1 p-3">
                  <span class="block text-xs font-medium text-ink-gray-7"
                    >Empleados elegibles</span
                  >
                  <strong class="mt-0.5 block font-semibold text-ink-gray-9">
                    {{ formatInt(resumen.nomina.ptu.empleados_elegibles || 0) }}
                  </strong>
                </div>
                <div class="rounded-6 bg-surface-gray-1 p-3">
                  <span class="block text-xs font-medium text-ink-gray-7"
                    >Límite persona moral</span
                  >
                  <strong class="mt-0.5 block font-semibold text-ink-gray-9">
                    {{ resumen.nomina.ptu.fecha_limite_moral }}
                  </strong>
                </div>
                <div class="rounded-6 bg-surface-gray-1 p-3">
                  <span class="block text-xs font-medium text-ink-gray-7"
                    >Límite persona física</span
                  >
                  <strong class="mt-0.5 block font-semibold text-ink-gray-9">
                    {{ resumen.nomina.ptu.fecha_limite_fisica }}
                  </strong>
                </div>
              </div>
            </div>

            <div
              class="space-y-3 rounded-7 border border-outline-gray-2 bg-surface-base p-4"
            >
              <h2 class="text-base font-semibold text-ink-gray-9">
                Desglose por empleado activo
              </h2>
              <EmptyState
                v-if="!nominaEmpleados.length"
                state="empty"
                title="Sin empleados activos registrados"
                message="Agrega empleados activos con su salario base de cotización para estimar las cuotas mensuales."
                data-testid="nomina-empty"
              />
              <div v-else class="overflow-x-auto">
                <table
                  class="w-full min-w-[600px] border-collapse text-left text-sm"
                  data-testid="nomina-table"
                >
                  <thead>
                    <tr
                      class="border-b border-outline-gray-2 text-xs font-medium text-ink-gray-7"
                    >
                      <th class="py-2 pr-3">Empleado</th>
                      <th class="py-2 pr-3 text-right">SBC diario</th>
                      <th class="py-2 pr-3 text-right">Cuota patronal</th>
                      <th class="py-2 pr-3 text-right">Cuota obrera</th>
                      <th class="py-2 pr-3 text-right">Infonavit</th>
                      <th class="py-2">NSS</th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-outline-gray-1">
                    <tr v-for="emp in nominaEmpleados" :key="emp.employee">
                      <td class="py-2.5 pr-3 font-medium text-ink-gray-9">
                        {{ emp.employee_name }}
                      </td>
                      <td class="py-2.5 pr-3 text-right tabular-nums">
                        {{ emp.falta_sbc ? 'Sin capturar' : money(emp.sbc) }}
                      </td>
                      <td class="py-2.5 pr-3 text-right tabular-nums">
                        {{ money(emp.patronal) }}
                      </td>
                      <td class="py-2.5 pr-3 text-right tabular-nums">
                        {{ money(emp.obrero) }}
                      </td>
                      <td class="py-2.5 pr-3 text-right tabular-nums">
                        {{ money(emp.infonavit) }}
                      </td>
                      <td class="py-2.5">
                        <StatusChip
                          :label="emp.nss_capturado ? 'Capturado' : 'Faltante'"
                          :tone="emp.nss_capturado ? 'success' : 'warning'"
                        />
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        </template>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue'
import { call, toast } from 'frappe-ui'
import {
  AppBar,
  Button,
  EmptyState,
  KpiGrid,
  KpiTile,
  Segmented,
  StatusChip,
} from '@/components/ui'
import { errorText } from '@/components/bancos/bancos'
import {
  formatCurrency,
  formatNumber,
  tenantCurrency,
} from '@/utils/tenantFormat'

const API_BASE = 'erpnext_mexico_compliance.fiscal.workspace_mx'

const TABS = [
  { value: 'diot', label: 'DIOT 54 columnas' },
  { value: 'efos', label: 'Lista 69-B (EFOS)' },
  { value: 'nomina', label: 'Nómina e IMSS' },
]

const MONTHS = [
  { value: 1, label: 'Enero' },
  { value: 2, label: 'Febrero' },
  { value: 3, label: 'Marzo' },
  { value: 4, label: 'Abril' },
  { value: 5, label: 'Mayo' },
  { value: 6, label: 'Junio' },
  { value: 7, label: 'Julio' },
  { value: 8, label: 'Agosto' },
  { value: 9, label: 'Septiembre' },
  { value: 10, label: 'Octubre' },
  { value: 11, label: 'Noviembre' },
  { value: 12, label: 'Diciembre' },
]

const now = new Date()
const selectedYear = ref(now.getFullYear())
const selectedMonth = ref(now.getMonth() + 1)
const years = computed(() => {
  const current = now.getFullYear()
  return [current + 1, current, current - 1, current - 2, current - 3]
})

const activeTab = ref('diot')
const loading = ref(false)
const error = ref('')
const resumen = ref(null)

const downloadingDiot = ref(false)
const diotOverrideWarnings = ref(null)

const loadingEfos = ref(false)
const efosError = ref('')
const efosResult = ref(null)
const efosSearch = ref('')
const manualRfcs = ref('')

const currency = computed(() => resumen.value?.currency || tenantCurrency())

const periodLabel = computed(() => {
  const monthObj = MONTHS.find((m) => m.value === selectedMonth.value)
  return `${monthObj?.label || selectedMonth.value} ${selectedYear.value}`
})

const diotRows = computed(() => resumen.value?.diot?.rows || [])

const diotWarnings = computed(
  () => diotOverrideWarnings.value ?? resumen.value?.diot?.warnings ?? [],
)

const efosData = computed(() => efosResult.value || resumen.value?.sat_69b)

const alertas69bCount = computed(() => efosData.value?.alertas_count || 0)

const filteredEfosRows = computed(() => {
  const rows = efosData.value?.proveedores || []
  const query = efosSearch.value.trim().toLowerCase()
  if (!query) return rows
  return rows.filter((row) => {
    const rfc = String(row.rfc || '').toLowerCase()
    const nombre = String(row.nombre || '').toLowerCase()
    const situacion = String(row.situacion || '').toLowerCase()
    return (
      rfc.includes(query) || nombre.includes(query) || situacion.includes(query)
    )
  })
})

const nominaEmpleados = computed(() => resumen.value?.nomina?.empleados || [])

const nominaChecks = computed(() => {
  const nom = resumen.value?.nomina
  if (!nom) return []
  const items = []
  if (nom.datos_faltantes) items.push(nom.datos_faltantes)
  if (!nom.prima_riesgo_configurada) {
    items.push(
      'La prima de riesgo IMSS usa el mínimo legal (0.5%); captura la prima vigente de tu empresa para mayor precisión.',
    )
  }
  if (nom.sin_sbc_count > 0) {
    items.push(
      `${nom.sin_sbc_count} empleado(s) activo(s) sin salario base de cotización capturado.`,
    )
  }
  if (nom.sin_nss_count > 0) {
    items.push(
      `${nom.sin_nss_count} empleado(s) activo(s) sin número de seguro social capturado.`,
    )
  }
  return items
})

function money(value) {
  return formatCurrency(value, currency.value)
}

function formatInt(value) {
  return formatNumber(value, { maximumFractionDigits: 0 })
}

function formatRate(value) {
  return formatNumber(value, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 5,
  })
}

function efosTone(nivel) {
  if (nivel === 'critico') return 'danger'
  if (nivel === 'alerta') return 'warning'
  if (nivel === 'limpio') return 'success'
  return 'neutral'
}

let loadSeq = 0
async function loadResumen() {
  const seq = ++loadSeq
  loading.value = true
  error.value = ''
  diotOverrideWarnings.value = null
  try {
    const data = await call(`${API_BASE}.resumen_fiscal_mx`, {
      year: selectedYear.value,
      month: selectedMonth.value,
    })
    if (seq !== loadSeq) return
    resumen.value = data
    efosResult.value = data?.sat_69b || null
  } catch (err) {
    if (seq === loadSeq) error.value = errorText(err)
  } finally {
    if (seq === loadSeq) loading.value = false
  }
}

function switchTab(next) {
  activeTab.value = next
  if (next === 'efos' && !efosResult.value && resumen.value) {
    runEfosCheck()
  }
}

function triggerTxtDownload(filename, content) {
  const blob = new Blob([content || ''], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

async function downloadDiotTxt() {
  downloadingDiot.value = true
  try {
    const result = await call(`${API_BASE}.generar_diot_txt`, {
      company: resumen.value?.company || undefined,
      year: selectedYear.value,
      month: selectedMonth.value,
    })
    diotOverrideWarnings.value = result?.warnings || []
    triggerTxtDownload(
      result?.filename ||
        `DIOT_${selectedYear.value}${selectedMonth.value}.txt`,
      result?.content || '',
    )
    toast.success(`Archivo ${result?.filename || 'DIOT.txt'} descargado`)
  } catch (err) {
    toast.error(errorText(err))
  } finally {
    downloadingDiot.value = false
  }
}

async function runEfosCheck(rfcsInput = '') {
  loadingEfos.value = true
  efosError.value = ''
  try {
    const params = { company: resumen.value?.company || undefined }
    const cleaned = String(rfcsInput || '').trim()
    if (cleaned) params.rfcs = cleaned
    const result = await call(`${API_BASE}.verificar_proveedores_69b`, params)
    efosResult.value = result
  } catch (err) {
    efosError.value = errorText(err)
  } finally {
    loadingEfos.value = false
  }
}

onMounted(() => {
  loadResumen()
})
</script>
