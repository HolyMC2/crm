<template>
  <!-- Equipo › Pre-nómina: what each person worked in the pay period, who came
       late or was missing, and what is left to give them. The pay setup, the
       aguinaldo and the payments live here too. -->
  <div class="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto">
    <AppBar
      v-model:search-open="searching"
      :title="__('Pre-payroll')"
      :back="back"
      :back-label="__('Back to Equipo')"
      :searchable="Boolean((answer || last)?.rows?.length)"
      :search="search"
      :search-label="__('Search person', null, 'Asistencia')"
      @update:search="(value) => (search = value)"
    >
      <template v-if="(answer || last)?.rows?.length" #actions>
        <button
          type="button"
          class="press flex size-12 flex-none items-center justify-center rounded-full text-ink-gray-7"
          :aria-label="__('Export CSV', null, 'Asistencia')"
          :title="__('Export CSV', null, 'Asistencia')"
          :disabled="!answer"
          data-testid="prenomina-csv"
          @click="exportCsv"
        >
          <span class="lucide-download size-6" aria-hidden="true" />
        </button>
      </template>
    </AppBar>
    <div
      ref="column"
      class="mx-auto w-full px-4 pb-28 pt-1 sm:px-6 sm:pb-10"
      :class="paid ? 'max-w-7xl' : 'max-w-5xl'"
    >
      <!-- «¿Cómo pagas a tu equipo?»: only where doco offers the setup and to
           whom may save it (prenominaDoor); otherwise nothing renders here. -->
      <RouterLink
        v-if="door === 'card'"
        :to="comoPagoTo"
        class="press mb-4 flex min-h-16 items-center gap-3 rounded-8 border border-outline-gray-2 p-3 hover:bg-surface-gray-1"
        data-testid="prenomina-como-pago-card"
      >
        <span class="min-w-0 flex-1">
          <span class="block text-base font-semibold text-ink-gray-9">{{
            __('¿Cómo pagas a tu equipo?')
          }}</span>
          <span class="block text-sm text-ink-gray-6">{{
            __(
              'Contesta 4 preguntas para que Muelle te diga cuánto le toca a cada quien.',
            )
          }}</span>
        </span>
        <span
          class="lucide-chevron-right size-5 flex-none text-ink-gray-5"
          aria-hidden="true"
        />
      </RouterLink>
      <RouterLink
        v-else-if="door === 'link'"
        :to="comoPagoTo"
        class="press mb-3 flex min-h-11 w-fit items-center text-sm font-medium text-ink-gray-7 hover:text-ink-gray-9 sm:min-h-8"
        data-testid="prenomina-como-pago-link"
      >
        {{ __('Cómo pagas a tu equipo') }}
      </RouterLink>
      <!-- Aguinaldo: from 15 Nov to 20 Dec, only where doco answers its preview. -->
      <AguinaldoCard
        ref="aguinaldo"
        :ajustes="ajustes"
        @sueldo="onAguinaldoSueldo"
      />

      <div class="mb-4 flex flex-wrap items-center gap-3">
        <div v-if="periodOptions.length" class="w-full sm:w-64">
          <Segmented
            :label="__('Pay period')"
            :options="periodOptions"
            :model-value="wanted.period"
            @update:model-value="(value) => go(value, null)"
          />
        </div>
        <div v-if="period.start" class="-ml-3 flex items-center sm:ml-0">
          <button
            v-if="!free"
            type="button"
            class="press flex size-11 items-center justify-center rounded-full text-ink-gray-7"
            :aria-label="__('Previous period')"
            :title="__('Previous period')"
            data-testid="prenomina-anterior"
            @click="go(wanted.period, step('previous'))"
          >
            <span class="lucide-chevron-left size-5" aria-hidden="true" />
          </button>
          <button
            type="button"
            class="press num inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-full px-3 text-base text-ink-gray-8 large-text:whitespace-normal"
            :aria-label="__('Period and rules', null, 'Asistencia')"
            data-testid="prenomina-periodo"
            @click="choosing = true"
          >
            {{ periodRange(period) }}
            <span class="lucide-sliders-horizontal size-4" aria-hidden="true" />
          </button>
          <button
            v-if="!free"
            type="button"
            class="press flex size-11 items-center justify-center rounded-full text-ink-gray-7"
            :aria-label="__('Next period')"
            :title="__('Next period')"
            data-testid="prenomina-siguiente"
            @click="go(wanted.period, step('next'))"
          >
            <span class="lucide-chevron-right size-5" aria-hidden="true" />
          </button>
        </div>
      </div>

      <section v-if="refusal" role="alert" class="space-y-3 py-4">
        <p class="text-base text-ink-gray-8">
          {{ refusal.detail || refusal.message }}
        </p>
        <Button :label="__('Retry', null, 'Equipo')" @click="load" />
      </section>
      <div
        v-else-if="!answer"
        role="status"
        aria-busy="true"
        class="space-y-2"
        data-testid="prenomina-loading"
      >
        <span class="sr-only">{{ __('Loading…', null, 'Equipo') }}</span>
        <div
          v-for="row in Math.min(last?.rows?.length || 5, 8)"
          :key="row"
          class="h-16 animate-pulse rounded-6 bg-surface-gray-2 motion-reduce:animate-none"
        />
      </div>

      <template v-else>
        <p
          v-if="notice"
          role="status"
          class="mb-4 rounded-6 bg-surface-green-1 p-3 text-sm text-ink-green-8"
        >
          {{ notice }}
        </p>
        <p
          v-if="problem"
          role="alert"
          class="mb-4 rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7"
        >
          {{ problem }}
        </p>
        <p
          v-if="!answer.stamping?.enabled"
          role="status"
          class="mb-4 rounded-6 bg-surface-amber-1 p-3 text-sm text-ink-amber-8"
        >
          {{ answer.stamping?.message }}
        </p>
        <p
          v-if="!answer.hr"
          role="status"
          class="mb-4 rounded-6 bg-surface-amber-1 p-3 text-sm text-ink-amber-8"
        >
          {{ answer.hr_reason }}
        </p>
        <section
          v-if="answer.guard"
          role="status"
          class="mb-4 space-y-2 rounded-6 bg-surface-amber-1 p-3 text-sm text-ink-amber-8"
        >
          <p>{{ answer.guard.message }}</p>
          <div v-if="lift" class="flex flex-wrap gap-2">
            <Button
              v-if="!confirmingLift"
              :label="lift.label"
              @click="confirmingLift = true"
            />
            <template v-else>
              <p class="w-full">
                {{
                  __(
                    'Your user permission limited to your own employee record will be removed. Continue?',
                  )
                }}
              </p>
              <Button
                variant="solid"
                :label="__('Yes, remove the limit')"
                :loading="lifting"
                @click="liftLimit"
              />
              <Button
                :label="__('Cancel', null, 'Equipo')"
                @click="confirmingLift = false"
              />
            </template>
          </div>
        </section>

        <p
          v-else-if="answer.hr && !answer.rows.length"
          class="py-6 text-sm text-ink-gray-6"
        >
          {{ __('No active people to show.') }}
        </p>
        <template v-else-if="answer.rows.length">
          <dl
            v-if="paid"
            class="mb-4 flex flex-wrap gap-x-6 gap-y-2"
            data-testid="prenomina-totales"
          >
            <div v-if="owed" data-testid="prenomina-total-le-toca">
              <dt class="text-sm text-ink-gray-6">{{ __('Le toca') }}</dt>
              <dd class="text-xl font-semibold tabular-nums text-ink-gray-9">
                {{ money(totals.le_toca) }}
              </dd>
            </div>
            <div data-testid="prenomina-total-pagado">
              <dt class="text-sm text-ink-gray-6">{{ __('Ya se le dio') }}</dt>
              <dd class="text-xl font-semibold tabular-nums text-ink-gray-9">
                {{ money(totals.pagado) }}
              </dd>
              <dd class="text-xs text-ink-gray-6">
                {{
                  totals.pagos === 1
                    ? __('1 pago')
                    : __('{0} pagos', [totals.pagos])
                }}
              </dd>
            </div>
            <div v-if="owed" data-testid="prenomina-total-le-falta">
              <dt class="text-sm text-ink-gray-6">{{ __('Le falta') }}</dt>
              <dd class="text-xl font-semibold tabular-nums text-ink-gray-9">
                {{ money(totals.le_falta) }}
              </dd>
            </div>
          </dl>

          <p
            v-if="cutsAWeek(answer)"
            role="status"
            class="mb-3 text-sm text-ink-gray-7"
            data-testid="prenomina-semanas"
          >
            {{
              __(
                'Extra hours are those of the weeks that end in these dates.',
                null,
                'Equipo',
              )
            }}
          </p>
          <FilterChips
            v-if="chips.length > 1"
            class="-mx-4 mb-3"
            :model-value="view"
            :chips="chips"
            :label="__('Hours of the period', null, 'Asistencia')"
            data-testid="prenomina-vistas"
            @update:model-value="(value) => (view = value || '')"
          />
          <EmptyState
            v-if="!shown.length"
            :title="__('Nobody here', null, 'Asistencia')"
            :action="__('See everyone', null, 'Asistencia')"
            data-testid="prenomina-nadie"
            @action="seeEveryone"
          />

          <!-- Without room for the table (a phone, a tablet), one person per row. -->
          <ul
            v-else-if="!asTable"
            class="max-w-3xl divide-y divide-outline-gray-1 rounded-6 border border-outline-gray-2"
            data-testid="prenomina-personas"
          >
            <li
              v-for="row in shown"
              :key="row.employee"
              class="space-y-2 p-3"
              data-testid="prenomina-persona"
              :data-employee="row.employee"
            >
              <div>
                <RouterLink
                  :to="personRoute(row.employee, { list: route.fullPath })"
                  class="block text-base font-medium text-ink-gray-9 hover:underline"
                  >{{ row.employee_name }}</RouterLink
                >
                <span
                  v-if="row.designation"
                  class="block text-sm text-ink-gray-6"
                  >{{ row.designation }}</span
                >
              </div>
              <p class="text-sm text-ink-gray-6">
                {{ workedLine(row) }}
                <span
                  v-if="noticeText(row, owed)"
                  class="block text-ink-amber-8"
                  data-testid="prenomina-avisos"
                  >{{ noticeText(row, owed) }}</span
                >
              </p>
              <dl
                v-if="paid"
                class="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 text-sm"
              >
                <template v-if="rowAmount(row, 'le_toca') !== null">
                  <dt class="text-ink-gray-7">{{ __('Le toca') }}</dt>
                  <dd
                    class="text-right tabular-nums text-ink-gray-9"
                    data-testid="prenomina-le-toca"
                  >
                    {{ money(row.le_toca) }}
                  </dd>
                  <dd
                    v-for="line in reasons(row)"
                    :key="line"
                    class="col-span-2 text-xs text-ink-gray-6"
                  >
                    {{ line }}
                  </dd>
                </template>
                <dt class="text-ink-gray-7">{{ __('Ya se le dio') }}</dt>
                <dd
                  class="text-right tabular-nums text-ink-gray-9"
                  data-testid="prenomina-pagado"
                >
                  {{ money(row.pagado || 0) }}
                </dd>
                <dd
                  v-for="pago in paidPagos(row)"
                  :key="pago.name"
                  class="col-span-2 text-xs text-ink-gray-6"
                >
                  {{ conceptoLabel(pago.concepto) }}: {{ pagoLine(pago) }}
                </dd>
                <template v-if="porEntregar(row)">
                  <dt class="text-ink-gray-7">{{ __('Por entregar') }}</dt>
                  <dd
                    class="text-right tabular-nums text-ink-gray-9"
                    data-testid="prenomina-por-entregar"
                  >
                    {{ money(porEntregar(row)) }}
                  </dd>
                </template>
                <template v-if="rowAmount(row, 'le_falta') !== null">
                  <dt class="font-medium text-ink-gray-8">
                    {{ __('Le falta') }}
                  </dt>
                  <dd
                    class="text-right font-semibold tabular-nums"
                    :class="
                      payingOf(row.employee)
                        ? 'text-ink-gray-6'
                        : FALTA_TONE[falta(row).tone]
                    "
                    data-testid="prenomina-le-falta"
                  >
                    {{ falta(row).text }}
                  </dd>
                </template>
              </dl>
              <p
                v-if="payingOf(row.employee)"
                class="flex min-h-11 w-full items-center justify-center rounded-8 bg-surface-gray-1 px-4 text-base font-medium text-ink-gray-7"
                data-pagando
                data-testid="prenomina-pagando"
              >
                {{ __('Pagando {0}…', [money(payingOf(row.employee))]) }}
              </p>
              <button
                v-else-if="
                  pagarPersonaShown(pagar, row.employee, answer?.period)
                "
                type="button"
                class="press flex min-h-11 w-full items-center justify-center rounded-8 bg-surface-gray-2 px-4 text-base font-medium text-ink-gray-9 hover:bg-surface-gray-3 disabled:text-ink-gray-5"
                :disabled="paying.size > 0"
                data-testid="prenomina-pagar-persona"
                @click="openPagar(row.employee)"
              >
                {{ __('Pagar') }}
              </button>
              <button
                v-if="sueldoFalta(row)"
                type="button"
                class="press flex min-h-11 w-full items-center justify-center rounded-8 bg-surface-gray-2 px-4 text-base font-medium text-ink-gray-9 hover:bg-surface-gray-3"
                data-testid="prenomina-sueldo"
                @click="openSueldo(row)"
              >
                {{ __('How much do they earn?', null, 'Equipo') }}
              </button>
              <ul v-if="faltantesDe(row).length" class="space-y-1 text-sm">
                <li
                  v-for="(item, index) in faltantesDe(row)"
                  :key="`${item.key}-${index}`"
                  class="text-ink-amber-8"
                >
                  <span class="font-medium">{{ item.label }}</span>
                  <span class="block text-xs text-ink-gray-6">{{
                    item.detalle
                  }}</span>
                </li>
              </ul>
            </li>
          </ul>

          <div
            v-else
            class="overflow-x-auto rounded-6 border border-outline-gray-2"
            data-testid="prenomina-tabla"
          >
            <table class="w-full text-left text-sm" :class="tableWidth">
              <thead class="border-b border-outline-gray-2 text-ink-gray-6">
                <tr>
                  <th scope="col" class="p-3 font-medium">
                    {{ __('Person') }}
                  </th>
                  <th scope="col" class="p-3 text-right font-medium">
                    {{ __('Days present') }}
                  </th>
                  <th scope="col" class="p-3 text-right font-medium">
                    {{ __('Hours worked') }}
                  </th>
                  <th scope="col" class="p-3 text-right font-medium">
                    {{ __('Absences and lateness', null, 'Equipo') }}
                  </th>
                  <th scope="col" class="p-3 text-right font-medium">
                    {{ __('Vacation days') }}
                  </th>
                  <th scope="col" class="p-3 text-right font-medium">
                    {{ __('Open advances') }}
                  </th>
                  <th
                    v-if="answer.bonuses"
                    scope="col"
                    class="p-3 text-right font-medium"
                  >
                    <RouterLink
                      :to="{ name: 'EquipoBonos', query: bonosQuery }"
                      class="underline"
                      >{{ __('Bonuses') }}</RouterLink
                    >
                  </th>
                  <th
                    v-if="owed"
                    scope="col"
                    class="p-3 text-right font-medium"
                    data-testid="prenomina-col-le-toca"
                  >
                    {{ __('Le toca') }}
                  </th>
                  <th
                    v-if="paid"
                    scope="col"
                    class="p-3 text-right font-medium"
                    data-testid="prenomina-col-pagado"
                  >
                    {{ __('Ya se le dio') }}
                  </th>
                  <th
                    v-if="owed"
                    scope="col"
                    class="p-3 text-right font-medium"
                    data-testid="prenomina-col-le-falta"
                  >
                    {{ __('Le falta') }}
                  </th>
                  <th scope="col" class="p-3 font-medium">
                    {{ paid ? __('Por revisar') : __('Missing to pay') }}
                  </th>
                </tr>
              </thead>
              <tbody class="divide-y divide-outline-gray-1">
                <tr
                  v-for="row in shown"
                  :key="row.employee"
                  class="align-top"
                  data-testid="prenomina-fila"
                  :data-employee="row.employee"
                >
                  <th scope="row" class="p-3 font-normal">
                    <RouterLink
                      :to="personRoute(row.employee, { list: route.fullPath })"
                      class="block font-medium text-ink-gray-9 hover:underline"
                      >{{ row.employee_name }}</RouterLink
                    >
                    <span
                      v-if="row.designation"
                      class="block text-ink-gray-6"
                      >{{ row.designation }}</span
                    >
                  </th>
                  <td class="p-3 text-right tabular-nums text-ink-gray-9">
                    {{ daysText(row.days_present) }}
                    <span
                      v-if="row.days_from_checkins"
                      class="block text-xs text-ink-gray-6"
                      >{{
                        __('{0} from check-ins', [row.days_from_checkins])
                      }}</span
                    >
                  </td>
                  <td
                    class="p-3 text-right tabular-nums text-ink-gray-9"
                    :data-hours="row.employee"
                  >
                    {{ hoursText(row.hours) }}
                    <span
                      v-for="line in extraLines(row.hours, owed)"
                      :key="line"
                      class="block text-xs text-ink-gray-6"
                      >{{ line }}</span
                    >
                  </td>
                  <td
                    class="p-3 text-right tabular-nums text-ink-gray-9"
                    :data-faltas="row.employee"
                  >
                    {{ daysText(row.days_absent) }}
                    <span
                      v-for="line in lateLines(row.late)"
                      :key="line"
                      class="block whitespace-nowrap text-xs text-ink-gray-6"
                      >{{ line }}</span
                    >
                  </td>
                  <td class="p-3 text-right tabular-nums text-ink-gray-9">
                    {{ daysText(row.leave_days) }}
                  </td>
                  <td class="p-3 text-right tabular-nums text-ink-gray-9">
                    {{ advancesText(row.advances) }}
                  </td>
                  <td
                    v-if="answer.bonuses"
                    class="p-3 text-right tabular-nums text-ink-gray-9"
                    :data-bonus="row.employee"
                  >
                    {{ money(row.bonus?.amount || 0) }}
                    <span
                      v-for="bono in row.bonus?.bonos || []"
                      :key="`${bono.bono_name}-${bono.start}`"
                      class="block text-xs text-ink-gray-6"
                      >{{ bono.bono_name }}: {{ money(bono.amount) }}</span
                    >
                  </td>
                  <td
                    v-if="owed"
                    class="p-3 text-right tabular-nums text-ink-gray-9"
                    data-testid="prenomina-le-toca"
                  >
                    {{
                      rowAmount(row, 'le_toca') === null
                        ? '—'
                        : money(row.le_toca)
                    }}
                    <span
                      v-for="line in reasons(row)"
                      :key="line"
                      class="block whitespace-nowrap text-xs text-ink-gray-6"
                      >{{ line }}</span
                    >
                  </td>
                  <td
                    v-if="paid"
                    class="p-3 text-right tabular-nums text-ink-gray-9"
                    data-testid="prenomina-pagado"
                  >
                    {{ money(row.pagado || 0) }}
                    <span
                      v-for="pago in paidPagos(row)"
                      :key="pago.name"
                      class="block text-xs text-ink-gray-6"
                      >{{ conceptoLabel(pago.concepto) }}:
                      {{ pagoLine(pago, unbroken) }}</span
                    >
                  </td>
                  <td
                    v-if="owed"
                    class="p-3 text-right font-semibold tabular-nums"
                    :class="
                      payingOf(row.employee)
                        ? 'text-ink-gray-6'
                        : FALTA_TONE[falta(row).tone] || 'text-ink-gray-9'
                    "
                    data-testid="prenomina-le-falta"
                  >
                    {{ falta(row).text }}
                    <span
                      v-if="porEntregar(row)"
                      class="block text-xs font-normal text-ink-gray-6"
                      data-testid="prenomina-por-entregar"
                      ><span class="block whitespace-nowrap">{{
                        __('Por entregar')
                      }}</span
                      ><span class="block">{{
                        unbroken(porEntregar(row))
                      }}</span></span
                    >
                    <!-- An unseen «Pagar» (a button's width: not condensed) holds the column as at rest; the words wrap inside it. -->
                    <span
                      v-if="payingOf(row.employee)"
                      class="mt-1 inline-grid min-h-8 rounded-6 bg-surface-gray-1"
                    >
                      <span
                        aria-hidden="true"
                        class="invisible col-start-1 row-start-1 px-3 text-sm font-medium [font-stretch:100%]"
                        >{{ __('Pagar') }}</span
                      >
                      <span
                        class="col-start-1 row-start-1 w-0 min-w-full self-center px-2 text-xs font-medium leading-4 text-ink-gray-7"
                        data-pagando
                        data-testid="prenomina-pagando"
                        >{{
                          __('Pagando {0}…', [unbroken(payingOf(row.employee))])
                        }}</span
                      >
                    </span>
                    <button
                      v-else-if="
                        pagarPersonaShown(pagar, row.employee, answer?.period)
                      "
                      type="button"
                      class="press mt-1 inline-flex min-h-8 items-center rounded-6 bg-surface-gray-2 px-3 text-sm font-medium text-ink-gray-9 hover:bg-surface-gray-3 disabled:text-ink-gray-5"
                      :disabled="paying.size > 0"
                      data-testid="prenomina-pagar-persona"
                      @click="openPagar(row.employee)"
                    >
                      {{ __('Pagar') }}
                    </button>
                  </td>
                  <td class="p-3">
                    <button
                      v-if="sueldoFalta(row)"
                      type="button"
                      class="press mb-1 inline-flex min-h-8 items-center rounded-6 bg-surface-gray-2 px-3 text-sm font-medium text-ink-gray-9 hover:bg-surface-gray-3"
                      data-testid="prenomina-sueldo"
                      @click="openSueldo(row)"
                    >
                      {{ __('How much do they earn?', null, 'Equipo') }}
                    </button>
                    <ul v-if="faltantesDe(row).length" class="space-y-1">
                      <li
                        v-for="(item, index) in faltantesDe(row)"
                        :key="`${item.key}-${index}`"
                        class="text-ink-amber-8"
                      >
                        <span class="font-medium">{{ item.label }}</span>
                        <span class="block text-xs text-ink-gray-6">{{
                          item.detalle
                        }}</span>
                      </li>
                    </ul>
                    <span
                      v-else-if="!sueldoFalta(row)"
                      class="text-ink-green-8"
                      >{{ __('Nothing missing') }}</span
                    >
                  </td>
                </tr>
              </tbody>
              <!-- The period's totals are everyone's: not under a part of the table. -->
              <tfoot
                v-if="!narrowed"
                class="border-t border-outline-gray-2 text-ink-gray-8"
              >
                <tr>
                  <th scope="row" class="p-3 font-medium">
                    {{ __('Total') }}
                  </th>
                  <td class="p-3 text-right tabular-nums">
                    {{ daysText(answer.totals.days_present) }}
                  </td>
                  <td class="p-3 text-right tabular-nums">
                    {{
                      answer.totals.hours_worked === undefined
                        ? '—'
                        : hoursText({ worked: answer.totals.hours_worked })
                    }}
                  </td>
                  <td class="p-3 text-right tabular-nums">
                    {{ answer.totals.days_absent }}
                    <span
                      v-for="line in lateLines(lateTotal)"
                      :key="line"
                      class="block whitespace-nowrap text-xs text-ink-gray-6"
                      >{{ line }}</span
                    >
                  </td>
                  <td class="p-3 text-right tabular-nums">
                    {{ daysText(answer.totals.leave_days) }}
                  </td>
                  <td class="p-3 text-right tabular-nums">
                    {{ advancesText(answer.totals.advances) }}
                  </td>
                  <td
                    v-if="answer.bonuses"
                    class="p-3 text-right tabular-nums"
                    data-testid="prenomina-bonus-total"
                  >
                    {{ money(answer.totals.bonus || 0) }}
                  </td>
                  <td v-if="owed" class="p-3 text-right tabular-nums">
                    {{ unbroken(totals.le_toca) }}
                  </td>
                  <td v-if="paid" class="p-3 text-right tabular-nums">
                    {{ unbroken(totals.pagado) }}
                  </td>
                  <td v-if="owed" class="p-3 text-right tabular-nums">
                    {{ unbroken(totals.le_falta) }}
                  </td>
                  <td class="p-3">
                    {{
                      __('{0} of {1} people with something missing', [
                        answer.totals.with_faltantes,
                        answer.totals.people,
                      ])
                    }}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>

          <section
            v-if="paid && (payments.length || !narrowed)"
            class="mt-6 max-w-3xl"
            aria-labelledby="prenomina-pagos-titulo"
            data-testid="prenomina-pagos"
          >
            <h2
              id="prenomina-pagos-titulo"
              class="mb-2 text-lg font-semibold text-ink-gray-9"
            >
              {{ paymentsTitle(answer.period?.kind) }}
            </h2>
            <p
              v-if="!payments.length"
              class="text-sm text-ink-gray-6"
              data-testid="prenomina-pagos-vacio"
            >
              {{
                __(
                  'Aquí aparecen los pagos de la caja, la caja fuerte y Muelle desde que contestaste «¿Cómo pagas a tu equipo?». Lo que pagaste antes no se cuenta.',
                )
              }}
            </p>
            <ul
              v-else
              class="divide-y divide-outline-gray-1 rounded-6 border border-outline-gray-2"
            >
              <li
                v-for="pago in payments"
                :key="pago.name"
                class="flex items-start gap-3 p-3 text-sm"
                data-testid="prenomina-pago"
                :data-employee="pago.employee"
              >
                <span class="min-w-0 flex-1">
                  <span class="block font-medium text-ink-gray-9">{{
                    pago.employee_name
                  }}</span>
                  <span class="block text-ink-gray-6"
                    >{{ conceptoLabel(pago.concepto) }},
                    {{ origenLabel(pago.origen) }}</span
                  >
                </span>
                <span class="flex-none text-right">
                  <span
                    class="block font-medium tabular-nums text-ink-gray-9"
                    >{{ money(pago.monto) }}</span
                  >
                  <span class="block text-ink-gray-6">{{
                    payDay(pago.fecha)
                  }}</span>
                </span>
              </li>
            </ul>
          </section>

          <!-- The one announcement of a payment saving; the rows only show it. -->
          <p
            role="status"
            class="sr-only"
            data-testid="prenomina-pagando-aviso"
          >
            {{ paying.size ? __('Pagando {0}…', [money(payingTotal)]) : '' }}
          </p>
          <!-- «Pagar lo que falta»: only when doco's pay preview offers it. It
               pays everyone who is owed, so not under a part of the list. -->
          <div
            v-if="
              payingHere || (!narrowed && pagarShown(pagar, answer?.period))
            "
            class="sticky bottom-0 z-10 -mx-4 mt-4 border-t border-outline-gray-1 bg-surface-base px-4 pb-3 pt-2 sm:static sm:mx-0 sm:border-0 sm:px-0"
          >
            <Button
              variant="solid"
              size="lg"
              class="min-h-12 w-full sm:w-auto"
              :label="
                payingHere
                  ? __('Pagando {0}…', [money(payingTotal)])
                  : pagarButtonLabel(pagar)
              "
              :loading="payingHere"
              :disabled="paying.size > 0 && !payingHere"
              data-testid="prenomina-pagar"
              @click="openPagar(null)"
            />
          </div>
        </template>
      </template>
    </div>
    <PeriodoReglasSheet
      v-if="choosing || chose"
      v-model:open="choosing"
      :period="period"
      :policies="policiesOf(answer?.rows || [])"
      @range="(start, end) => go('range', start, end)"
    />
    <PagarSheet
      v-if="pagarOpened"
      v-model:open="pagarOpen"
      :preview="pagar"
      :employee="pagarFor"
      @pay="onPay"
    />
    <SueldoSheet
      v-if="sueldoFor"
      v-model:open="sueldoOpen"
      :employee="sueldoFor.employee"
      :who="sueldoFor.employee_name || ''"
      :ajustes="sueldoSetup(sueldoFor.employee)"
      :pago="sueldos[sueldoFor.employee]"
      @saved="onSueldo"
    />
  </div>
</template>
<script setup>
import {
  computed,
  defineAsyncComponent,
  h,
  onBeforeUnmount,
  reactive,
  ref,
  watch,
} from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useElementSize } from '@vueuse/core'
import { Button, toast } from 'frappe-ui'
import { AppBar, EmptyState, FilterChips, Segmented } from '@/components/ui'
import { isMobile as isPhone } from '@/composables/breakpoint'
import { useTapWrites } from '@/composables/useTapWrites'
import {
  PRENOMINA,
  AJUSTES_GET,
  PAGAR_APPLY,
  PAGAR_PREVIEW,
  pagarButtonLabel,
  pagarEnviar,
  pagarMontos,
  pagarPatchRows,
  pagarPersonaShown,
  pagarPorEntregar,
  pagarReceipt,
  pagarSamePeriod,
  pagarShown,
  pagarStale,
  COMO_PAGO_ROUTE,
  advancesText,
  daysText,
  equipoApi,
  hoursText,
  liftAction,
  conceptoLabel,
  faltaText,
  origenLabel,
  owedShown,
  pagoLine,
  paidPagos,
  paidShown,
  payDay,
  payTotals,
  paymentsTitle,
  periodPayments,
  rowAmount,
  periodFromQuery,
  periodQuery,
  periodRange,
  personRoute,
  prenominaDoor,
  problemOf,
  sinSueldo,
  sueldoAjustesDe,
  sueldoNota,
  sueldoShown,
  sueldosConAjustes,
} from '@/composables/useEquipo'
import { bonosPeriodQuery } from '@/composables/useBonos'
import { usePeriodRead } from '@/composables/usePeriodRead'
import AguinaldoCard from '@/components/equipo/AguinaldoCard.vue'
import {
  csvName,
  cutsAWeek,
  extraLines,
  inView,
  lateLines,
  noticeText,
  policiesOf,
  prenominaCsv,
  viewChips,
} from '@/components/equipo/prenomina'
// Any dates and the hour rules: a sheet that mounts on its first open.
const PeriodoReglasSheet = defineAsyncComponent(
  () => import('@/components/equipo/PeriodoReglasSheet.vue'),
)
// The pay sheet mounts on its first open.
const PagarSheet = defineAsyncComponent(
  () => import('@/components/equipo/PagarSheet.vue'),
)
// «¿Cuánto gana?» mounts on its first open.
const SueldoSheet = defineAsyncComponent(
  () => import('@/components/equipo/SueldoSheet.vue'),
)
import { downloadCsv } from '@/utils/csv'
import { money } from '@/utils/numberFormat'
import { matchTokens } from '@/vendor/muelle-shell/contracts'

const route = useRoute()
const router = useRouter()
const notice = ref('')
const problem = ref('')
const confirmingLift = ref(false)
const lifting = ref(false)

const wanted = computed(() => periodFromQuery(route.query))
const {
  answer,
  last,
  period: named,
  failure,
  load,
  step,
  forgetOthers,
  reads,
} = usePeriodRead({
  wanted,
  read: (asked) => equipoApi(PRENOMINA, asked),
})
const refusal = computed(() => failure.value && problemOf(failure.value))
const periodOptions = computed(() =>
  (last.value?.periods || []).map((p) => ({
    value: p.value,
    label: p.label,
  })),
)
const period = computed(() => named.value || {})
/** Two free dates: hours only, no pay period to pay in. */
const free = computed(() => period.value.kind === 'range')
/** The first day of the pay period on screen. */
const payStart = computed(() =>
  free.value ? undefined : answer.value?.period?.start,
)
const lift = computed(() => liftAction(answer.value?.guard))
// The bonuses column opens Bonos on the same pay period's first day.
const bonosQuery = computed(() =>
  bonosPeriodQuery(wanted.value.period, period.value.start || null),
)

// «Ya se le dio» and «Le toca / Le falta»: only when doco's read carries them.
const paid = computed(() => paidShown(answer.value))
const owed = computed(() => paid.value && owedShown(answer.value))
const totals = computed(() => payTotals(answer.value))

// What is on screen: a view of the period and the search, over the same rows.
const view = ref('')
const search = ref('')
const searching = ref(false)
const chips = computed(() => viewChips(answer.value?.rows || [], view.value))
const shown = computed(() =>
  (answer.value?.rows || []).filter(
    (row) =>
      inView(row, view.value) &&
      matchTokens(search.value, row.employee_name, row.designation),
  ),
)
const narrowed = computed(() => Boolean(view.value || search.value.trim()))
function seeEveryone() {
  view.value = ''
  search.value = ''
}
const lateTotal = computed(() => ({
  days: answer.value?.totals?.late_days,
  minutes: answer.value?.totals?.late_minutes,
}))
function exportCsv() {
  downloadCsv(csvName(answer.value.period), prenominaCsv(answer.value))
}
const choosing = ref(false)
const chose = ref(false)
watch(choosing, () => (chose.value = true))

const payments = computed(() => (paid.value ? periodPayments(shown.value) : []))
// Literal classes so the build keeps them: one step per extra column. With the
// money columns the page widens to max-w-7xl, so three extra fit at 1280 px.
const WIDTHS = [
  'min-w-[50rem]',
  'min-w-[56rem]',
  'min-w-[61rem]',
  'min-w-[63rem]',
  'min-w-[71rem]',
]
const extraColumns = computed(
  () =>
    (answer.value?.bonuses ? 1 : 0) +
    (paid.value ? 1 : 0) +
    (owed.value ? 2 : 0),
)
const tableWidth = computed(() => WIDTHS[extraColumns.value])
// The same steps in px. The page's own column decides, not the window (the rail
// takes its part); a laptop, 1000 px of column, keeps the table whatever it holds.
const ROOM = [800, 896, 976, 1008, 1136]
const LAPTOP = 1000
const column = ref(null)
const { width: room } = useElementSize(column)
const asTable = computed(
  () =>
    !isPhone.value &&
    (!room.value || room.value >= Math.min(ROOM[extraColumns.value], LAPTOP)),
)
const FALTA_TONE = {
  due: 'text-ink-gray-9',
  done: 'text-ink-green-8',
  over: 'text-ink-amber-8',
}
function falta(row) {
  return faltaText(rowAmount(row, 'le_falta'), unbroken)
}
/** An amount that never breaks across lines in a narrow column. */
const unbroken = (value) => money(value).replace(/ /g, '\u00a0')
/** The «porque» of each line behind «Le toca» (doco's `le_toca_lineas`). */
function reasons(row) {
  return Array.isArray(row.le_toca_lineas)
    ? row.le_toca_lineas
        .map((line) => line?.porque)
        .filter((text) => typeof text === 'string' && text)
    : []
}
/** The phone row's second line: what the table's other columns say. */
function workedLine(row) {
  const parts = []
  if (row.days_present !== null && row.days_present !== undefined)
    parts.push(window.__('{0} días', [daysText(row.days_present)]))
  if (row.hours) parts.push(hoursText(row.hours))
  if (Number(row.leave_days) > 0)
    parts.push(window.__('{0} de vacaciones', [daysText(row.leave_days)]))
  if (row.advances?.length)
    parts.push(window.__('adelantos {0}', [advancesText(row.advances)]))
  if (answer.value?.bonuses && row.bonus?.amount)
    parts.push(window.__('bonos {0}', [money(row.bonus.amount)]))
  return parts.join(', ')
}

// Opened from someone's page, the arrow goes back to it, whatever period is on screen.
const from = computed(() => {
  const { list } = route.query
  return typeof list === 'string' &&
    /^\/[a-z]/.test(list) &&
    !list.includes('//')
    ? list
    : ''
})
const back = computed(() => from.value || { path: '/equipo' })
function go(period, start, end) {
  const query = periodQuery(period, start, end)
  router.replace({ query: from.value ? { ...query, list: from.value } : query })
}

async function liftLimit() {
  lifting.value = true
  problem.value = ''
  try {
    notice.value = (
      await equipoApi('lift_own_limit', { employee: lift.value.employee })
    ).message
    confirmingLift.value = false
    load()
  } catch (error) {
    problem.value = problemOf(error).detail
  } finally {
    lifting.value = false
  }
}

// The pay setup's door: a site without doco.nomina, or a refusal, leaves it null.
const ajustes = ref(null)
// The aguinaldo card, read again after a pay saved from a row.
const aguinaldo = ref(null)
const door = computed(() => prenominaDoor(ajustes.value))
const comoPagoTo = computed(() => ({
  ...COMO_PAGO_ROUTE,
  query: { list: route.fullPath },
}))
equipoApi(AJUSTES_GET)
  .then((next) => (ajustes.value = next))
  .catch(() => (ajustes.value = null))

// «Pagar lo que falta»: asked only for a company with a saved pay setup, on the
// period on screen. A refusal (someone who may not pay) or an old doco leaves it
// null, and the page shows no button; so does a preview for another period
// (doco follows the company's pay calendar, the page may show another kind).
const pagar = ref(null)
const pagarOpen = ref(false)
const pagarOpened = ref(false)
const pagarFor = ref(null)
let pagarAsked = 0
async function loadPagar() {
  const ticket = ++pagarAsked
  const setup = ajustes.value
  const start = payStart.value
  if (!setup?.available || !setup.configured || !start) {
    pagar.value = null
    return
  }
  try {
    const next = await equipoApi(PAGAR_PREVIEW, {
      company: setup.company,
      period: start,
    })
    if (ticket === pagarAsked) pagar.value = next
  } catch {
    if (ticket === pagarAsked) pagar.value = null
  }
}
watch([ajustes, payStart], loadPagar)
function openPagar(employee) {
  if (paying.size) return
  pagarFor.value = employee
  pagarOpened.value = true
  pagarOpen.value = true
}
/** What waits at the register for a row, as doco's pay preview of the period on screen says. */
function porEntregar(row) {
  return pagarSamePeriod(pagar.value, answer.value?.period)
    ? pagarPorEntregar(pagar.value, row.employee)
    : 0
}

// «Pagar» answers at the tap: the sheet closes, each person in the plan reads
// «Pagando $X» and the payment queues; doco's answer carries the preview it
// leaves, so the rows are patched from it and nothing is read again. «Por
// entregar» comes only from that answer, never from the payment still saving.
const payWrites = useTapWrites()
/** employee → the amount saving for them. */
const paying = reactive(new Map())
// The period being paid: another week on screen shows its own rows, not «Pagando».
const payingPeriod = ref(null)
const payingHere = computed(
  () => paying.size > 0 && payStart.value === payingPeriod.value,
)
/** What a row of the period on screen is being paid now (0: nothing). */
function payingOf(employee) {
  return payingHere.value ? paying.get(employee) || 0 : 0
}
const payingTotal = computed(() =>
  [...paying.values()].reduce((acc, value) => acc + value, 0),
)
let gone = false
onBeforeUnmount(() => (gone = true))

function onPay(attempt) {
  if (paying.size) return
  const montos = pagarMontos(attempt.lineas)
  for (const [employee, monto] of montos)
    paying.set(employee, (paying.get(employee) || 0) + monto)
  payingPeriod.value = attempt.period
  // What the page read before the tap: a read started since may predate the payment.
  const seen = { rows: reads(), preview: pagarAsked }
  const back = route.fullPath
  const release = () => {
    for (const [employee, monto] of montos) {
      const left = (paying.get(employee) || 0) - monto
      if (left > 0.005) paying.set(employee, left)
      else paying.delete(employee)
    }
  }
  const send = () =>
    equipoApi(PAGAR_APPLY, {
      company: attempt.company,
      token: attempt.token,
      request_id: attempt.request_id,
      lineas: attempt.lineas,
      period: attempt.period,
      with_preview: 1,
    })
  payWrites.run(
    async () => {
      let sent = await pagarEnviar(send)
      // No answer after the resends: one last ask settles it. doco answers a
      // request id it kept with its receipt before it looks at the token, and
      // one it did not keep with the fresh preview, so nothing is guessed.
      if (sent.status === 'unknown') sent = await pagarEnviar(send, [])
      await settlePay(sent, attempt, { seen, back, montos, release })
    },
    { settle: false },
  )
}

async function settlePay(sent, attempt, { seen, back, montos, release }) {
  const here = !gone && payStart.value === attempt.period
  // The sheet comes back with why; over another open sheet, or once the worker
  // left the period, a notice says it and its button brings the sheet back
  // once no other payment is saving.
  const comeBack = (kind, said) => {
    release()
    if (here && !sueldoOpen.value && !aguinaldo.value?.sheetOpen)
      return attempt.reopen(said)
    toast[kind](said.problem || said.notice, {
      action: {
        label: window.__('Revisar'),
        onClick: () =>
          here
            ? payWrites.enqueue(() => {
                if (!gone && !pagarOpen.value) attempt.reopen(said)
              })
            : router.push(back),
      },
      duration: 8000,
    })
  }
  if (sent.status !== 'done')
    return comeBack('error', {
      problem:
        sent.status === 'unknown'
          ? window.__(
              'No supimos si se pagó. Vuelve a intentar: no se duplica.',
            )
          : sent.problem.detail || sent.problem.title,
    })
  const result = sent.result
  const previewRead = takePreview(result.preview, seen, here)
  if (pagarStale(result))
    return comeBack('warning', {
      notice:
        result.message ||
        window.__('Algo cambió desde la revisión. Revisa los pagos otra vez.'),
      fresh: true,
    })
  // Rows the answer cannot patch are read again while they still say «Pagando».
  const patched =
    !here ||
    (seen.rows === reads() &&
      pagarPatchRows(answer.value, result.preview, new Set(montos.keys())))
  await Promise.all([previewRead, patched ? null : load()])
  release()
  receiptNotice(result)
}

/** The preview the answer carries, unless a read started since the tap (then that one, read again). */
function takePreview(next, seen, here) {
  if (!here) return null
  if (next && typeof next === 'object' && seen.preview === pagarAsked) {
    pagarAsked++
    pagar.value = next
    return null
  }
  return loadPagar()
}

/** The receipt as a notice of the shell: doco's words and each line, cash «por entregar». */
function receiptNotice(result) {
  const receipt = pagarReceipt(result)
  if (!receipt) return
  const lines = [...receipt.pagados, ...receipt.porEntregar].map((fila) => {
    const who = fila.employee_name || fila.employee
    return fila.estado === 'Por entregar'
      ? window.__('{0}: {1} por entregar', [who, money(fila.monto)])
      : `${who}: ${money(fila.monto)}`
  })
  toast.success(receipt.message, {
    description: lines.length
      ? () =>
          h(
            'span',
            { class: 'block', 'data-testid': 'prenomina-recibo' },
            lines.map((line) => h('span', { class: 'block' }, line)),
          )
      : undefined,
    duration: 8000,
  })
}

// «¿Cuánto gana?» on a row: where the person's company has Muelle calculate or
// the aguinaldo on, for whoever may read pay (the others get the rows without
// it, so no row offers it). It replaces doco's «Escribe cuánto gana» note.
const sueldos = ref({})
// Pay setups by company: the page's own, and those of the other companies
// whose people are on the period.
const sueldoSetups = ref({})
const sueldoFor = ref(null)
const sueldoOpen = ref(false)
let sueldosAsked = 0
async function loadSueldos() {
  const ticket = ++sueldosAsked
  const names = (answer.value?.rows || []).map((row) => row.employee)
  let found = { pagos: {}, ajustes: {} }
  if (names.length)
    try {
      found = await sueldosConAjustes(names, ajustes.value, equipoApi)
    } catch {
      found = { pagos: {}, ajustes: {} }
    }
  if (ticket !== sueldosAsked) return
  sueldos.value = found.pagos
  sueldoSetups.value = found.ajustes
}
watch([ajustes, () => answer.value?.rows], loadSueldos)
function sueldoSetup(employee) {
  return sueldoAjustesDe(
    sueldos.value[employee],
    sueldoSetups.value,
    ajustes.value,
  )
}
function sueldoFalta(row) {
  return (
    sinSueldo(sueldos.value[row.employee]) &&
    sueldoShown(sueldoSetup(row.employee))
  )
}
function faltantesDe(row) {
  const list = row.faltantes || []
  return sueldoFalta(row) ? list.filter((item) => !sueldoNota(item)) : list
}
function openSueldo(row) {
  sueldoFor.value = row
  sueldoOpen.value = true
}
/** A pay saved from a row: the period, its payments and the aguinaldo read it again. */
function onSueldo(saved) {
  if (saved?.employee_name)
    notice.value = window.__(
      'Pay of {0} saved.',
      [saved.employee_name],
      'Equipo',
    )
  onAguinaldoSueldo()
  aguinaldo.value?.load()
}
/** A pay saved in the aguinaldo sheet, which reads its own preview again. */
function onAguinaldoSueldo() {
  forgetOthers()
  load()
  loadPagar()
}

watch(wanted, load, { immediate: true, deep: true })
</script>
