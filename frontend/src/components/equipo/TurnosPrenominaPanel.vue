<template>
  <div class="space-y-6" data-testid="turnos-prenomina-panel">
    <!-- Section 1: Weekly Shift Roster Builder -->
    <section
      class="space-y-4 rounded-7 border border-outline-gray-2 bg-surface-base p-4"
      aria-label="Rol de turnos semanal"
      data-testid="turnos-section"
    >
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div class="space-y-1">
          <h2 class="text-base font-semibold text-ink-gray-9">
            Rol de turnos semanal
          </h2>
          <p class="text-sm text-ink-gray-7">
            Organiza la cobertura de lunes a domingo y detecta traslapes o días
            sin descanso antes de publicar.
          </p>
        </div>

        <div class="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            class="press flex size-10 items-center justify-center rounded-full text-ink-gray-7 active:bg-surface-gray-2 [@media(hover:hover)]:hover:bg-surface-gray-2"
            aria-label="Semana anterior"
            data-testid="week-prev"
            @click="shiftWeek(-7)"
          >
            <span class="lucide-chevron-left size-5" aria-hidden="true" />
          </button>
          <input
            v-model="weekStart"
            type="date"
            aria-label="Inicio de semana"
            data-testid="week-start-input"
            class="min-h-10 rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-sm font-medium text-ink-gray-9"
            @change="loadRoster"
          />
          <button
            type="button"
            class="press flex size-10 items-center justify-center rounded-full text-ink-gray-7 active:bg-surface-gray-2 [@media(hover:hover)]:hover:bg-surface-gray-2"
            aria-label="Semana siguiente"
            data-testid="week-next"
            @click="shiftWeek(7)"
          >
            <span class="lucide-chevron-right size-5" aria-hidden="true" />
          </button>
          <button
            type="button"
            class="press min-h-10 rounded-6 bg-surface-gray-2 px-3 text-sm font-medium text-ink-gray-8 hover:bg-surface-gray-3"
            data-testid="week-current"
            @click="goCurrentWeek"
          >
            Esta semana
          </button>
        </div>
      </div>

      <div
        v-if="rosterNotice"
        role="status"
        data-testid="roster-notice"
        class="rounded-6 bg-surface-green-1 px-3 py-2.5 text-sm text-ink-green-8"
      >
        {{ rosterNotice }}
      </div>
      <div
        v-if="rosterError"
        role="alert"
        data-testid="roster-error"
        class="rounded-6 bg-surface-red-1 px-3 py-2.5 text-sm text-ink-red-7"
      >
        {{ rosterError }}
      </div>

      <EmptyState
        v-if="loadingRoster && !roster"
        role="status"
        state="loading"
        title="Cargando rol de turnos…"
      />

      <template v-else-if="roster">
        <KpiGrid aria-label="Indicadores de turnos" data-testid="turnos-kpis">
          <KpiTile
            label="Equipo en rol"
            :value="roster.kpis.employees"
            :hint="`${roster.kpis.scheduled_cells} días cubiertos`"
            tone="neutral"
          />
          <KpiTile
            label="Días sin cobertura"
            :value="roster.kpis.coverage_gaps"
            :hint="
              roster.kpis.coverage_gaps > 0
                ? 'Revisar huecos en la semana'
                : 'Semana cubierta'
            "
            :tone="roster.kpis.coverage_gaps > 0 ? 'warning' : 'success'"
          />
          <KpiTile
            label="Sin descanso (7 días)"
            :value="roster.kpis.rest_warnings"
            :hint="
              roster.kpis.rest_warnings > 0
                ? 'Personas con 7 días seguidos'
                : 'Descansos en orden'
            "
            :tone="roster.kpis.rest_warnings > 0 ? 'danger' : 'neutral'"
          />
          <KpiTile
            label="Traslapes"
            :value="roster.kpis.overlaps"
            :hint="`${roster.kpis.draft_assignments} en borrador`"
            :tone="roster.kpis.overlaps > 0 ? 'danger' : 'neutral'"
          />
        </KpiGrid>

        <!-- Warning strips -->
        <div
          v-if="hasRosterWarnings"
          class="space-y-2"
          data-testid="roster-warnings"
        >
          <div
            v-if="roster.coverage_gaps.length"
            role="status"
            data-testid="coverage-gap-alert"
            class="rounded-6 border border-outline-amber-3 bg-surface-amber-1 px-3.5 py-2.5 text-sm text-ink-amber-8"
          >
            <strong class="font-semibold">Falta cobertura:</strong>
            {{
              roster.coverage_gaps
                .map((g) => `${g.day_label} ${g.date}`)
                .join(', ')
            }}
          </div>
          <div
            v-if="roster.rest_warnings.length"
            role="status"
            data-testid="rest-warning-alert"
            class="rounded-6 border border-outline-red-3 bg-surface-red-1 px-3.5 py-2.5 text-sm text-ink-red-8"
          >
            <strong class="font-semibold">Aviso de descanso:</strong>
            {{ roster.rest_warnings.map((w) => w.message).join(' · ') }}
          </div>
          <div
            v-if="roster.shift_overlaps.length"
            role="status"
            data-testid="overlap-warning-alert"
            class="rounded-6 border border-outline-red-3 bg-surface-red-1 px-3.5 py-2.5 text-sm text-ink-red-8"
          >
            <strong class="font-semibold">Turnos traslapados:</strong>
            {{ roster.shift_overlaps.map((o) => o.message).join(' · ') }}
          </div>
        </div>

        <!-- Draft shift assignment form -->
        <form
          v-if="roster.can_assign"
          class="grid grid-cols-1 gap-3 rounded-6 border border-outline-gray-2 bg-surface-gray-1 p-3.5 sm:grid-cols-2 lg:grid-cols-5 lg:items-end"
          data-testid="assign-shift-form"
          @submit.prevent="submitShiftAssignment"
        >
          <label class="space-y-1">
            <span class="block text-xs font-medium text-ink-gray-7">
              Persona
            </span>
            <select
              v-model="assignForm.employee"
              required
              aria-label="Persona para asignar turno"
              data-testid="assign-employee"
              class="min-h-10 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-2.5 text-sm text-ink-gray-9"
            >
              <option value="" disabled>Selecciona…</option>
              <option
                v-for="row in roster.rows"
                :key="row.employee"
                :value="row.employee"
              >
                {{ row.employee_name }}
              </option>
            </select>
          </label>

          <label class="space-y-1">
            <span class="block text-xs font-medium text-ink-gray-7">
              Turno
            </span>
            <select
              v-model="assignForm.shift_type"
              required
              aria-label="Tipo de turno"
              data-testid="assign-shift-type"
              class="min-h-10 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-2.5 text-sm text-ink-gray-9"
            >
              <option value="" disabled>Selecciona…</option>
              <option
                v-for="st in roster.shift_types"
                :key="st.name"
                :value="st.name"
              >
                {{ st.name }} ({{ st.start_time }} - {{ st.end_time }})
              </option>
            </select>
          </label>

          <label class="space-y-1">
            <span class="block text-xs font-medium text-ink-gray-7">
              Desde
            </span>
            <input
              v-model="assignForm.start_date"
              type="date"
              required
              aria-label="Fecha inicial del turno"
              data-testid="assign-start-date"
              class="min-h-10 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-2.5 text-sm text-ink-gray-9"
            />
          </label>

          <label class="space-y-1">
            <span class="block text-xs font-medium text-ink-gray-7">
              Hasta
            </span>
            <input
              v-model="assignForm.end_date"
              type="date"
              aria-label="Fecha final del turno"
              data-testid="assign-end-date"
              class="min-h-10 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-2.5 text-sm text-ink-gray-9"
            />
          </label>

          <button
            type="submit"
            class="press min-h-10 w-full rounded-6 bg-ink-gray-9 px-3.5 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50"
            :disabled="assigning"
            data-testid="assign-submit"
          >
            {{ assigning ? 'Guardando…' : 'Asignar borrador' }}
          </button>
        </form>

        <!-- 7-day employee x day roster grid -->
        <EmptyState
          v-if="!roster.rows.length"
          title="Sin personal activo en esta vista"
          message="Cuando haya personas activas podrás asignar sus turnos de la semana aquí."
        />

        <div
          v-else
          class="overflow-x-auto rounded-6 border border-outline-gray-2"
          data-testid="roster-grid-wrap"
        >
          <table class="w-full min-w-[680px] border-collapse text-left text-sm">
            <thead>
              <tr class="border-b border-outline-gray-2 bg-surface-gray-1">
                <th class="px-3 py-2.5 font-semibold text-ink-gray-8">
                  Persona
                </th>
                <th
                  v-for="day in roster.days"
                  :key="day.date"
                  class="px-2 py-2.5 text-center font-semibold text-ink-gray-8"
                >
                  <div>{{ day.label }}</div>
                  <div class="text-xs font-normal tabular-nums text-ink-gray-7">
                    {{ shortDay(day.date) }}
                  </div>
                </th>
                <th
                  class="px-3 py-2.5 text-right font-semibold text-ink-gray-8"
                >
                  Días
                </th>
              </tr>
            </thead>
            <tbody class="divide-y divide-outline-gray-1">
              <tr
                v-for="row in roster.rows"
                :key="row.employee"
                :data-roster-employee="row.employee"
              >
                <td class="px-3 py-2.5 align-top">
                  <div class="font-medium text-ink-gray-9">
                    {{ row.employee_name }}
                  </div>
                  <div class="mt-0.5 flex flex-wrap gap-1">
                    <span
                      v-if="row.rest_warning"
                      data-testid="row-rest-badge"
                      class="inline-flex rounded-full bg-surface-red-1 px-2 py-0.5 text-xs font-medium text-ink-red-8"
                    >
                      7 días sin descanso
                    </span>
                    <span
                      v-if="row.overlap_count > 0"
                      data-testid="row-overlap-badge"
                      class="inline-flex rounded-full bg-surface-amber-1 px-2 py-0.5 text-xs font-medium text-ink-amber-8"
                    >
                      Traslape
                    </span>
                  </div>
                </td>
                <td
                  v-for="cell in row.days"
                  :key="`${row.employee}-${cell.date}`"
                  class="px-1.5 py-2 text-center align-top"
                  :class="cell.overlap ? 'bg-surface-red-1' : ''"
                >
                  <div v-if="cell.shifts.length" class="space-y-1">
                    <span
                      v-for="(sh, sIdx) in cell.shifts"
                      :key="`${cell.date}-${sh.name || sIdx}`"
                      class="block rounded-5 px-2 py-1 text-xs font-medium"
                      :class="
                        sh.docstatus === 0
                          ? 'border border-outline-amber-3 bg-surface-amber-1 text-ink-amber-8'
                          : 'bg-surface-green-1 text-ink-green-8'
                      "
                    >
                      {{ sh.shift_type }}
                      <span v-if="sh.docstatus === 0" class="block font-normal">
                        Borrador
                      </span>
                    </span>
                  </div>
                  <span v-else class="text-xs text-ink-gray-7">—</span>
                </td>
                <td
                  class="px-3 py-2.5 text-right font-semibold tabular-nums text-ink-gray-9"
                >
                  {{ row.days_scheduled }}/7
                </td>
              </tr>
            </tbody>
            <tfoot>
              <tr class="border-t border-outline-gray-2 bg-surface-gray-1">
                <td class="px-3 py-2 text-xs font-semibold text-ink-gray-8">
                  Cobertura por día
                </td>
                <td
                  v-for="cov in roster.coverage_by_day"
                  :key="`cov-${cov.date}`"
                  class="px-2 py-2 text-center text-xs font-semibold tabular-nums"
                  :class="cov.gap ? 'text-ink-amber-8' : 'text-ink-green-8'"
                >
                  {{ cov.assigned_count }}
                  <span v-if="cov.gap" class="block font-normal">Hueco</span>
                </td>
                <td class="px-3 py-2 text-right text-xs text-ink-gray-7">
                  Borrador
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </template>
    </section>

    <!-- Section 2: Overtime & Late-Arrival Pre-Payroll Summary -->
    <section
      class="space-y-4 rounded-7 border border-outline-gray-2 bg-surface-base p-4"
      aria-label="Prenómina por asistencia"
      data-testid="prenomina-section"
    >
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div class="space-y-1">
          <h2 class="text-base font-semibold text-ink-gray-9">
            Prenómina de horas extra y retardos
          </h2>
          <p class="text-sm text-ink-gray-7">
            Borrador informativo para revisión de nómina con horas dobles (2x),
            triples (3x) y minutos de retardo sobre tolerancia.
          </p>
        </div>

        <button
          v-if="prenomina && prenomina.rows.length"
          type="button"
          class="press flex min-h-10 items-center gap-1.5 rounded-6 bg-surface-gray-2 px-3.5 text-sm font-semibold text-ink-gray-9 hover:bg-surface-gray-3"
          data-testid="prenomina-export-csv"
          @click="exportPrenominaCsv"
        >
          <span class="lucide-download size-4" aria-hidden="true" />
          <span>Exportar CSV prenómina</span>
        </button>
      </div>

      <!-- Configurable period & country overtime caps -->
      <form
        class="grid grid-cols-1 gap-3 rounded-6 border border-outline-gray-2 bg-surface-gray-1 p-3.5 sm:grid-cols-2 lg:grid-cols-6 lg:items-end"
        data-testid="prenomina-params-form"
        @submit.prevent="loadPrenomina"
      >
        <label class="space-y-1">
          <span class="block text-xs font-medium text-ink-gray-7">Desde</span>
          <input
            v-model="prenominaParams.from_date"
            type="date"
            required
            aria-label="Fecha inicial prenómina"
            data-testid="prenomina-from"
            class="min-h-10 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-2.5 text-sm text-ink-gray-9"
          />
        </label>

        <label class="space-y-1">
          <span class="block text-xs font-medium text-ink-gray-7">Hasta</span>
          <input
            v-model="prenominaParams.to_date"
            type="date"
            required
            aria-label="Fecha final prenómina"
            data-testid="prenomina-to"
            class="min-h-10 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-2.5 text-sm text-ink-gray-9"
          />
        </label>

        <label class="space-y-1">
          <span class="block text-xs font-medium text-ink-gray-7">
            Jornada diaria (h)
          </span>
          <input
            v-model.number="prenominaParams.standard_daily_hours"
            type="number"
            min="1"
            max="24"
            step="0.5"
            aria-label="Jornada diaria estándar"
            data-testid="prenomina-daily-hours"
            class="min-h-10 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-2.5 text-sm tabular-nums text-ink-gray-9"
          />
        </label>

        <label class="space-y-1">
          <span class="block text-xs font-medium text-ink-gray-7">
            Tope dobles / sem (h)
          </span>
          <input
            v-model.number="prenominaParams.double_cap_weekly"
            type="number"
            min="0"
            max="40"
            step="0.5"
            aria-label="Tope semanal de horas dobles"
            data-testid="prenomina-double-cap"
            class="min-h-10 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-2.5 text-sm tabular-nums text-ink-gray-9"
          />
        </label>

        <label class="space-y-1">
          <span class="block text-xs font-medium text-ink-gray-7">
            Tolerancia (min)
          </span>
          <input
            v-model.number="prenominaParams.late_grace_mins"
            type="number"
            min="0"
            max="120"
            step="1"
            aria-label="Tolerancia de retardo en minutos"
            data-testid="prenomina-grace-mins"
            class="min-h-10 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-2.5 text-sm tabular-nums text-ink-gray-9"
          />
        </label>

        <button
          type="submit"
          class="press min-h-10 w-full rounded-6 bg-ink-gray-9 px-3.5 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50"
          :disabled="loadingPrenomina"
          data-testid="prenomina-calc-btn"
        >
          {{ loadingPrenomina ? 'Calculando…' : 'Calcular' }}
        </button>
      </form>

      <div
        v-if="prenominaError"
        role="alert"
        data-testid="prenomina-error"
        class="rounded-6 bg-surface-red-1 px-3 py-2.5 text-sm text-ink-red-7"
      >
        {{ prenominaError }}
      </div>

      <EmptyState
        v-if="loadingPrenomina && !prenomina"
        role="status"
        state="loading"
        title="Calculando resumen de prenómina…"
      />

      <template v-else-if="prenomina">
        <KpiGrid aria-label="Resumen de prenómina" data-testid="prenomina-kpis">
          <KpiTile
            label="Horas ordinarias"
            :value="formatHours(prenomina.kpis.regular_hours)"
            :hint="`${prenomina.kpis.days_worked} días trabajados`"
            tone="neutral"
          />
          <KpiTile
            label="Horas dobles (2x)"
            :value="formatHours(prenomina.kpis.double_overtime_hours)"
            :hint="`Tope ${formatHours(prenomina.params.double_cap_weekly)} / sem`"
            :tone="
              prenomina.kpis.double_overtime_hours > 0 ? 'warning' : 'neutral'
            "
          />
          <KpiTile
            label="Horas triples (3x)"
            :value="formatHours(prenomina.kpis.triple_overtime_hours)"
            :hint="`${formatHours(prenomina.kpis.overtime_pay_units)} unidades pago extra`"
            :tone="
              prenomina.kpis.triple_overtime_hours > 0 ? 'danger' : 'neutral'
            "
          />
          <KpiTile
            label="Retardos"
            :value="prenomina.kpis.late_count"
            :hint="`${prenomina.kpis.late_minutes} min sobre tolerancia`"
            :tone="prenomina.kpis.late_count > 0 ? 'warning' : 'neutral'"
          />
        </KpiGrid>

        <div
          class="flex flex-wrap gap-1.5"
          role="group"
          aria-label="Filtrar prenómina"
          data-testid="prenomina-filters"
        >
          <button
            v-for="chip in PRENOMINA_FILTERS"
            :key="chip.value"
            type="button"
            class="press min-h-10 rounded-full px-3 text-xs font-medium"
            :class="
              prenominaFilter === chip.value
                ? 'bg-ink-gray-9 text-white'
                : 'bg-surface-gray-2 text-ink-gray-7'
            "
            :aria-pressed="String(prenominaFilter === chip.value)"
            :data-prenomina-filter="chip.value"
            @click="prenominaFilter = chip.value"
          >
            {{ chip.label }}
          </button>
        </div>

        <EmptyState
          v-if="!filteredPrenominaRows.length"
          title="Sin registros para este filtro"
          message="Cambia el filtro o selecciona otro rango de fechas."
        />

        <div
          v-else
          class="overflow-x-auto rounded-6 border border-outline-gray-2"
          data-testid="prenomina-table-wrap"
        >
          <table class="w-full min-w-[720px] border-collapse text-left text-sm">
            <thead>
              <tr class="border-b border-outline-gray-2 bg-surface-gray-1">
                <th class="px-3 py-2.5 font-semibold text-ink-gray-8">
                  Persona
                </th>
                <th
                  class="px-2.5 py-2.5 text-right font-semibold text-ink-gray-8"
                >
                  Días
                </th>
                <th
                  class="px-2.5 py-2.5 text-right font-semibold text-ink-gray-8"
                >
                  Faltas
                </th>
                <th
                  class="px-2.5 py-2.5 text-right font-semibold text-ink-gray-8"
                >
                  Retardos
                </th>
                <th
                  class="px-2.5 py-2.5 text-right font-semibold text-ink-gray-8"
                >
                  Ordinarias
                </th>
                <th
                  class="px-2.5 py-2.5 text-right font-semibold text-ink-gray-8"
                >
                  Dobles (2x)
                </th>
                <th
                  class="px-2.5 py-2.5 text-right font-semibold text-ink-gray-8"
                >
                  Triples (3x)
                </th>
                <th
                  class="px-2.5 py-2.5 text-right font-semibold text-ink-gray-8"
                >
                  Unid. extra
                </th>
                <th
                  class="px-3 py-2.5 text-right font-semibold text-ink-gray-8"
                >
                  Estado
                </th>
              </tr>
            </thead>
            <tbody class="divide-y divide-outline-gray-1">
              <tr
                v-for="row in filteredPrenominaRows"
                :key="row.employee"
                :data-prenomina-employee="row.employee"
              >
                <td class="px-3 py-2.5">
                  <div class="font-medium text-ink-gray-9">
                    {{ row.employee_name }}
                  </div>
                  <div class="text-xs text-ink-gray-7">
                    {{
                      [row.branch, row.department]
                        .filter(Boolean)
                        .join(' · ') || row.employee
                    }}
                  </div>
                </td>
                <td
                  class="px-2.5 py-2.5 text-right tabular-nums text-ink-gray-9"
                >
                  {{ row.days_worked }}
                </td>
                <td
                  class="px-2.5 py-2.5 text-right tabular-nums"
                  :class="
                    row.absences > 0
                      ? 'font-semibold text-ink-red-7'
                      : 'text-ink-gray-7'
                  "
                >
                  {{ row.absences }}
                </td>
                <td
                  class="px-2.5 py-2.5 text-right tabular-nums"
                  :class="
                    row.late_count > 0
                      ? 'font-semibold text-ink-amber-8'
                      : 'text-ink-gray-7'
                  "
                >
                  {{ row.late_count }}
                  <span
                    v-if="row.late_minutes > 0"
                    class="block text-xs font-normal"
                  >
                    +{{ row.late_minutes }} min
                  </span>
                </td>
                <td
                  class="px-2.5 py-2.5 text-right tabular-nums text-ink-gray-9"
                >
                  {{ formatHours(row.regular_hours) }}
                </td>
                <td
                  class="px-2.5 py-2.5 text-right tabular-nums"
                  :class="
                    row.double_overtime_hours > 0
                      ? 'font-semibold text-ink-amber-8'
                      : 'text-ink-gray-7'
                  "
                >
                  {{ formatHours(row.double_overtime_hours) }}
                </td>
                <td
                  class="px-2.5 py-2.5 text-right tabular-nums"
                  :class="
                    row.triple_overtime_hours > 0
                      ? 'font-semibold text-ink-red-7'
                      : 'text-ink-gray-7'
                  "
                >
                  {{ formatHours(row.triple_overtime_hours) }}
                </td>
                <td
                  class="px-2.5 py-2.5 text-right font-semibold tabular-nums text-ink-gray-9"
                >
                  {{
                    formatNumber(row.overtime_pay_units, {
                      maximumFractionDigits: 2,
                    })
                  }}
                </td>
                <td class="px-3 py-2.5 text-right">
                  <StatusChip label="Borrador" tone="warning" />
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <p class="text-sm text-ink-gray-7">
          Borrador para revisión de Nómina: las horas y unidades extra no se
          aplican ni timbran automáticamente.
        </p>
      </template>
    </section>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { EmptyState, KpiGrid, KpiTile, StatusChip } from '@/components/ui'
import { comprasApi } from '@/composables/useCompras'
import { errorText } from '@/utils/errorText'
import { formatNumber, tenantLocale } from '@/utils/tenantFormat'

const API = 'doco.workspaces.equipo_turnos_gastos.'

const PRENOMINA_FILTERS = Object.freeze([
  { value: 'todos', label: 'Todos' },
  { value: 'extra', label: 'Con horas extra' },
  { value: 'retardos', label: 'Con retardos' },
  { value: 'faltas', label: 'Con faltas' },
])

const props = defineProps({
  company: { type: String, default: '' },
  branch: { type: String, default: '' },
})

function localIsoDate(d = new Date()) {
  const year = d.getFullYear()
  const month = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function mondayIsoOf(iso) {
  const [y, m, d] = iso.split('-').map(Number)
  const dt = new Date(y, m - 1, d)
  const diff = (dt.getDay() + 6) % 7
  dt.setDate(dt.getDate() - diff)
  return localIsoDate(dt)
}

function addDaysIso(iso, delta) {
  const [y, m, d] = iso.split('-').map(Number)
  const dt = new Date(y, m - 1, d + delta)
  return localIsoDate(dt)
}

const initialMonday = mondayIsoOf(localIsoDate())
const weekStart = ref(initialMonday)
const roster = ref(null)
const loadingRoster = ref(false)
const rosterError = ref('')
const rosterNotice = ref('')
const assigning = ref(false)

const assignForm = reactive({
  employee: '',
  shift_type: '',
  start_date: initialMonday,
  end_date: addDaysIso(initialMonday, 4),
})

const prenomina = ref(null)
const loadingPrenomina = ref(false)
const prenominaError = ref('')
const prenominaFilter = ref('todos')

const prenominaParams = reactive({
  from_date: initialMonday,
  to_date: addDaysIso(initialMonday, 6),
  standard_daily_hours: 8,
  double_cap_weekly: 9,
  late_grace_mins: 10,
})

const hasRosterWarnings = computed(() => {
  if (!roster.value) return false
  return Boolean(
    roster.value.coverage_gaps?.length ||
      roster.value.rest_warnings?.length ||
      roster.value.shift_overlaps?.length,
  )
})

const filteredPrenominaRows = computed(() => {
  const list = prenomina.value?.rows || []
  if (prenominaFilter.value === 'extra') {
    return list.filter(
      (r) =>
        Number(r.double_overtime_hours || 0) > 0 ||
        Number(r.triple_overtime_hours || 0) > 0,
    )
  }
  if (prenominaFilter.value === 'retardos') {
    return list.filter((r) => Number(r.late_count || 0) > 0)
  }
  if (prenominaFilter.value === 'faltas') {
    return list.filter((r) => Number(r.absences || 0) > 0)
  }
  return list
})

function formatHours(value) {
  const num = Number(value || 0)
  if (!Number.isFinite(num) || num === 0) return '0 h'
  return `${formatNumber(num, { maximumFractionDigits: 2 })} h`
}

function shortDay(iso) {
  if (!iso) return ''
  const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number)
  if (!y || !m || !d) return iso
  return new Intl.DateTimeFormat(tenantLocale(), {
    day: '2-digit',
    month: 'short',
  }).format(new Date(y, m - 1, d))
}

function shiftWeek(deltaDays) {
  weekStart.value = addDaysIso(weekStart.value, deltaDays)
  assignForm.start_date = weekStart.value
  assignForm.end_date = addDaysIso(weekStart.value, 4)
  loadRoster()
}

function goCurrentWeek() {
  weekStart.value = mondayIsoOf(localIsoDate())
  assignForm.start_date = weekStart.value
  assignForm.end_date = addDaysIso(weekStart.value, 4)
  loadRoster()
}

async function loadRoster() {
  loadingRoster.value = true
  rosterError.value = ''
  try {
    const args = { week_start: weekStart.value }
    if (props.company) args.company = props.company
    if (props.branch) args.branch = props.branch
    roster.value = await comprasApi(`${API}listar_turnos_semana`, args)
    if (roster.value?.week_start) {
      weekStart.value = roster.value.week_start
    }
    if (!assignForm.employee && roster.value?.rows?.length) {
      assignForm.employee = roster.value.rows[0].employee
    }
    if (!assignForm.shift_type && roster.value?.shift_types?.length) {
      assignForm.shift_type = roster.value.shift_types[0].name
    }
  } catch (error) {
    rosterError.value = errorText(
      error,
      'No se pudo cargar el rol semanal de turnos.',
    )
  } finally {
    loadingRoster.value = false
  }
}

async function submitShiftAssignment() {
  assigning.value = true
  rosterError.value = ''
  rosterNotice.value = ''
  try {
    const res = await comprasApi(`${API}asignar_turno_empleado`, {
      employee: assignForm.employee,
      shift_type: assignForm.shift_type,
      start_date: assignForm.start_date,
      end_date: assignForm.end_date || assignForm.start_date,
      company: props.company || roster.value?.company || '',
    })
    rosterNotice.value =
      res?.message || 'Turno guardado en borrador para revisión.'
    await loadRoster()
  } catch (error) {
    rosterError.value = errorText(
      error,
      'No se pudo guardar la asignación de turno.',
    )
  } finally {
    assigning.value = false
  }
}

async function loadPrenomina() {
  loadingPrenomina.value = true
  prenominaError.value = ''
  try {
    const args = {
      from_date: prenominaParams.from_date,
      to_date: prenominaParams.to_date,
      standard_daily_hours: prenominaParams.standard_daily_hours,
      double_cap_weekly: prenominaParams.double_cap_weekly,
      late_grace_mins: prenominaParams.late_grace_mins,
    }
    if (props.company) args.company = props.company
    prenomina.value = await comprasApi(
      `${API}resumen_prenomina_asistencia`,
      args,
    )
  } catch (error) {
    prenominaError.value = errorText(
      error,
      'No se pudo calcular la prenómina de asistencia.',
    )
  } finally {
    loadingPrenomina.value = false
  }
}

function exportPrenominaCsv() {
  if (!prenomina.value?.csv) return
  const blob = new Blob([`\uFEFF${prenomina.value.csv}`], {
    type: 'text/csv;charset=utf-8;',
  })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download =
    prenomina.value.filename ||
    `prenomina_${prenominaParams.from_date}_${prenominaParams.to_date}.csv`
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

watch(
  () => [props.company, props.branch],
  () => {
    loadRoster()
    loadPrenomina()
  },
)

onMounted(() => {
  loadRoster()
  loadPrenomina()
})
</script>
