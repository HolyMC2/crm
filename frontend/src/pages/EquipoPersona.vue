<template>
  <!-- A person on the team (Shell look, record-header): the bar names them
       with their state and puesto; the island reaches them, the bolt holds
       the next steps and «⋯» every tool. The hero is the vacation request
       this page was opened for with its one decision, or else their days
       left and access. Then their week, their requests and Actividad. -->
  <div class="relative flex h-full min-w-0 flex-1 flex-col overflow-hidden">
    <AppBar
      island
      :back="true"
      :back-label="__('Back to Equipo')"
      :title="person ? shownName : ''"
      :bell="isPhone"
      @back="onBack"
    >
      <template v-if="person" #title>
        <!-- Name, then the state chip with the job title, then the company on
             its own line: each wraps, none is cut to «Grupo …». -->
        <div class="flex min-h-12 min-w-0 flex-col justify-center px-3 py-1.5">
          <span
            class="title-face line-clamp-2 break-words text-xl font-semibold leading-tight [text-wrap:balance]"
            data-appbar-title
            >{{ shownName }}</span
          >
          <span
            v-if="chip || kindLines.length"
            class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 pt-0.5"
          >
            <StatusChip
              v-if="chip"
              :label="chip.label"
              :tone="chip.tone"
              data-testid="equipo-status"
            />
            <span
              v-if="kindLines[0]"
              class="min-w-0 break-words text-sm leading-tight text-ink-gray-6"
              data-testid="equipo-kind"
              >{{ kindLines[0] }}</span
            >
          </span>
          <span
            v-for="line in kindLines.slice(1)"
            :key="line"
            class="min-w-0 break-words text-sm leading-tight text-ink-gray-6"
            data-testid="equipo-kind"
            >{{ line }}</span
          >
        </div>
      </template>
      <template #actions>
        <RecordIsland
          v-if="person"
          :reach="kit.record.value?.header?.reach || {}"
          :who="shownName"
          :groups="boltGroups"
          :phone="isPhone"
          :subtitle="kit.scopeTitle.value"
          @pick="onBolt"
          @tools="kit.openTools()"
        />
      </template>
    </AppBar>

    <div class="min-h-0 flex-1 overflow-y-auto pb-28 sm:pb-10">
      <EmptyState
        v-if="failure"
        role="alert"
        state="error"
        :title="failure.title"
        :message="failure.detail"
        :action="__('Retry', null, 'Equipo')"
        @action="load"
      />
      <EmptyState
        v-else-if="!person"
        role="status"
        state="loading"
        :title="__('Loading person…')"
      />

      <div
        v-else
        class="mx-auto grid w-full max-w-6xl gap-x-6 lg:grid-cols-[minmax(0,1fr)_22rem]"
      >
        <div class="flex min-w-0 flex-col gap-5 pt-4">
          <div
            v-if="notice"
            role="status"
            class="mx-4 flex items-start gap-2 rounded-6 bg-surface-green-1 p-3 text-base text-ink-green-8"
          >
            <span
              class="lucide-circle-check size-5 flex-none"
              aria-hidden="true"
            />
            {{ notice }}
          </div>
          <div
            v-if="problem"
            role="alert"
            class="mx-4 space-y-2 rounded-6 bg-surface-red-1 p-3 text-base text-ink-red-7"
          >
            <p>{{ problem.message }}</p>
            <div v-if="problem.lift" class="flex flex-wrap gap-2">
              <button
                v-if="!confirmingLift"
                type="button"
                :class="['press', BTN.filled]"
                @click="confirmingLift = true"
              >
                {{ problem.lift.label }}
              </button>
              <template v-else>
                <p class="w-full">
                  {{
                    __(
                      'Your user permission limited to your own employee record will be removed. Continue?',
                    )
                  }}
                </p>
                <button
                  type="button"
                  :class="['press', BTN.filled]"
                  :disabled="lifting"
                  @click="liftLimit"
                >
                  <span
                    v-if="lifting"
                    class="lucide-loader-circle size-5 animate-spin"
                    aria-hidden="true"
                  />
                  {{ __('Yes, remove the limit') }}
                </button>
                <button
                  type="button"
                  :class="['press', BTN.tonal]"
                  @click="confirmingLift = false"
                >
                  {{ __('Cancel', null, 'Equipo') }}
                </button>
              </template>
            </div>
            <div class="flex flex-wrap gap-2">
              <button type="button" :class="['press', BTN.tonal]" @click="load">
                <span class="lucide-refresh-cw size-5" aria-hidden="true" />
                {{ __('Refresh', null, 'Equipo') }}
              </button>
              <button
                v-if="problem.request"
                type="button"
                :class="['press', BTN.tonal]"
                @click="openAsistencia(problem.request)"
              >
                <span class="lucide-calendar-days size-5" aria-hidden="true" />
                {{ __('Open in Asistencia') }}
              </button>
            </div>
          </div>

          <!-- The hero: the request it was opened for and its one decision;
               else the days they have left. -->
          <section
            class="flex flex-col gap-2 px-4"
            :aria-label="__('Next step', null, 'Compras')"
            data-testid="equipo-hero"
          >
            <template v-if="!person.hr">
              <p class="break-words text-base text-ink-gray-8">
                {{ person.hr_reason }}
              </p>
              <p v-if="asked" class="text-base text-ink-gray-7">{{ asked }}</p>
            </template>
            <template v-else-if="current">
              <h2
                class="title-face text-2xl font-semibold leading-tight text-ink-gray-9"
              >
                {{ __('Vacation request: {0}', [current.label]) }}
              </h2>
              <p class="flex flex-wrap gap-x-3 text-base text-ink-gray-7">
                <span class="num tabular-nums">{{
                  __('{0} days', [current.days])
                }}</span>
                <span v-if="current.state_label">{{
                  current.state_label
                }}</span>
                <span v-if="current.next">{{ current.next }}</span>
              </p>
              <p
                v-if="current.reason"
                class="break-words text-base text-ink-gray-8"
              >
                {{ current.reason }}
              </p>
              <p v-if="vacationLine" class="text-base text-ink-gray-8">
                {{ vacationLine }}
              </p>
            </template>
            <template v-else>
              <p
                class="title-face text-2xl font-semibold leading-tight text-ink-gray-9"
              >
                {{
                  vacationLine || __('No vacation days assigned for this year.')
                }}
              </p>
              <!-- Their time here, then the next anniversary on its own line
                   (never «A · B» wrapping mid-phrase). -->
              <p
                v-if="vacation?.year !== undefined"
                class="text-base text-ink-gray-7"
                data-testid="equipo-service"
              >
                {{ serviceLine }}
              </p>
              <p
                v-if="vacation?.next_anniversary"
                class="text-base text-ink-gray-7"
                data-testid="equipo-anniversary"
              >
                {{
                  __('Next anniversary {0}: {1} days', [
                    dayLabel(vacation.next_anniversary),
                    vacation.next_days,
                  ])
                }}
              </p>
            </template>
            <div
              v-if="nextSteps.length"
              class="flex flex-wrap gap-2 pt-2"
              data-testid="equipo-next"
            >
              <button
                v-for="step in nextSteps"
                :key="step.key"
                type="button"
                :class="['press', step.filled ? BTN.filled : BTN.tonal]"
                :disabled="!!deciding"
                :data-step="step.key"
                @click="step.run()"
              >
                <span
                  :class="[
                    deciding === step.key
                      ? 'lucide-loader-circle animate-spin'
                      : step.icon,
                    'size-5',
                  ]"
                  aria-hidden="true"
                />
                {{ step.label }}
              </button>
            </div>
            <div
              v-if="rejecting && current"
              class="space-y-2 rounded-6 bg-surface-gray-1 p-3"
              data-testid="equipo-reject"
            >
              <FormControl
                v-model="note"
                type="textarea"
                :label="__('Why it is not approved (they will see it)')"
              />
              <div class="flex flex-wrap gap-2">
                <button
                  type="button"
                  :class="['press', BTN.danger]"
                  :disabled="!note.trim() || !!deciding"
                  @click="decide('reject')"
                >
                  <span
                    :class="[
                      deciding === 'reject'
                        ? 'lucide-loader-circle animate-spin'
                        : 'lucide-x',
                      'size-5',
                    ]"
                    aria-hidden="true"
                  />
                  {{ __('Reject request') }}
                </button>
                <button
                  type="button"
                  :class="['press', BTN.tonal]"
                  @click="rejecting = false"
                >
                  {{ __('Cancel', null, 'Equipo') }}
                </button>
              </div>
            </div>
          </section>

          <template v-if="person.hr">
            <!-- Vacations: what carries over, the law's row, what is missing. -->
            <section class="px-4" aria-labelledby="equipo-vacaciones">
              <h2
                id="equipo-vacaciones"
                class="pb-1 text-base font-semibold text-ink-gray-9"
              >
                {{ __('Vacations', null, 'Equipo') }}
              </h2>
              <ul class="divide-y divide-outline-gray-1">
                <li
                  v-for="row in vacationRows"
                  :key="row.key"
                  class="flex min-h-14 items-center gap-3 py-2"
                >
                  <span
                    class="flex size-10 flex-none items-center justify-center rounded-full bg-surface-gray-2 text-ink-gray-7"
                    aria-hidden="true"
                  >
                    <span :class="[row.icon, 'size-5']" />
                  </span>
                  <span class="flex min-w-0 flex-1 flex-col">
                    <span class="break-words text-base text-ink-gray-9">{{
                      row.text
                    }}</span>
                  </span>
                  <StatusChip
                    v-if="row.chip"
                    :label="row.chip.label"
                    :tone="row.chip.tone"
                  />
                </li>
              </ul>
            </section>

            <!-- The week: each day's shift, and «Asignar turno» where none is set. -->
            <section class="px-4" aria-labelledby="equipo-semana">
              <h2
                id="equipo-semana"
                class="pb-1 text-base font-semibold text-ink-gray-9"
              >
                {{ __('This week', null, 'Equipo') }}
              </h2>
              <ul class="divide-y divide-outline-gray-1">
                <li
                  v-for="day in person.week || []"
                  :key="day.date"
                  class="flex min-h-14 flex-wrap items-center gap-x-3 gap-y-1 py-2"
                >
                  <span class="min-w-0 flex-1">
                    <span class="block text-base text-ink-gray-9">{{
                      day.label
                    }}</span>
                    <span
                      v-if="dayLine(day)"
                      class="block break-words text-sm text-ink-gray-6"
                      >{{ dayLine(day) }}</span
                    >
                  </span>
                  <StatusChip
                    :label="weekLabel(day.status)"
                    :tone="TONE[weekTheme(day.status)]"
                  />
                  <button
                    v-if="day.status === 'sin_confirmar' && canAssign"
                    type="button"
                    class="press flex size-10 flex-none items-center justify-center rounded-full bg-surface-gray-2 text-ink-gray-8 [@media(hover:hover)]:hover:bg-surface-gray-3"
                    :aria-label="`${__('Assign shift')} · ${day.label}`"
                    :title="__('Assign shift')"
                    @click="openShift(day.date)"
                  >
                    <span
                      class="lucide-calendar-plus size-5"
                      aria-hidden="true"
                    />
                  </button>
                </li>
              </ul>
            </section>
          </template>

          <!-- «Errores»: for the owner or the encargado. -->
          <ErroresSection
            v-if="person.errores && person.user"
            :errores="person.errores"
            :user="person.user"
            :name="shownName"
            @update="(e) => (person.errores = e)"
          />
        </div>

        <aside class="flex min-w-0 flex-col gap-5 pt-5 lg:pt-4">
          <!-- «Sueldo»: how much they earn, where their company's pay setup
               has Muelle calculate or the aguinaldo on, for who may see pay. -->
          <section
            v-if="sueldoState !== 'off'"
            class="px-4"
            aria-labelledby="equipo-sueldo"
            data-testid="equipo-sueldo"
          >
            <h2
              id="equipo-sueldo"
              class="pb-1 text-base font-semibold text-ink-gray-9"
            >
              {{ __('Pay', null, 'Equipo') }}
            </h2>
            <div class="flex min-h-14 items-center gap-3 py-2">
              <span
                class="min-w-0 flex-1 break-words text-base"
                :class="
                  sueldoState === 'error' ? 'text-ink-red-7' : 'text-ink-gray-9'
                "
                data-testid="equipo-sueldo-actual"
                >{{
                  sueldoState === 'error'
                    ? __('Could not read their pay.', null, 'Equipo')
                    : sueldoLine(sueldo)
                }}</span
              >
              <button
                type="button"
                class="press flex size-10 flex-none items-center justify-center rounded-full bg-surface-gray-2 text-ink-gray-8 [@media(hover:hover)]:hover:bg-surface-gray-3"
                :aria-label="sueldoAction"
                :title="sueldoAction"
                data-testid="equipo-sueldo-cambiar"
                @click="sueldoState === 'error' ? loadSueldo() : openSueldo()"
              >
                <span
                  :class="[
                    sueldoState === 'error'
                      ? 'lucide-refresh-cw'
                      : sinSueldo(sueldo)
                        ? 'lucide-plus'
                        : 'lucide-pencil',
                    'size-5',
                  ]"
                  aria-hidden="true"
                />
              </button>
            </div>
            <p
              aria-live="polite"
              class="text-sm text-ink-green-8"
              data-testid="equipo-sueldo-dicho"
            >
              {{ sueldoSaid }}
            </p>
          </section>
          <!-- «Puede ver facturación»: the owner's switch for the «Mi Plan» role. -->
          <section
            v-if="person.billing"
            class="px-4"
            aria-labelledby="equipo-facturacion"
            data-testid="equipo-facturacion"
          >
            <h2
              id="equipo-facturacion"
              class="pb-1 text-base font-semibold text-ink-gray-9"
            >
              {{ __('Billing', null, 'Equipo') }}
            </h2>
            <div class="flex min-h-14 items-center gap-3 py-2">
              <label
                for="equipo-facturacion-switch"
                class="flex min-w-0 flex-1 flex-col"
              >
                <span class="text-base text-ink-gray-9">{{
                  __('Can see billing')
                }}</span>
                <span class="text-sm text-ink-gray-6">{{
                  __(
                    'Sees the plan and the invoices, and pays; changes nothing else.',
                  )
                }}</span>
              </label>
              <AjustesSwitch
                id="equipo-facturacion-switch"
                :model-value="person.billing.on"
                :label="__('Can see billing')"
                :disabled="!person.billing.can_change || billingBusy"
                :aria-describedby="
                  person.billing.reason
                    ? 'equipo-facturacion-motivo'
                    : undefined
                "
                @update:model-value="setBilling"
              />
            </div>
            <p
              v-if="person.billing.reason"
              id="equipo-facturacion-motivo"
              class="text-sm text-ink-gray-6"
            >
              {{ person.billing.reason }}
            </p>
            <!-- The switch's answer stays beside it: on the phone the page's
                 own notice is a screen away. -->
            <p
              v-if="billingSaid?.error"
              role="alert"
              class="text-sm text-ink-red-7"
              data-testid="equipo-facturacion-dicho"
            >
              {{ billingSaid.text }}
            </p>
            <p
              v-else
              aria-live="polite"
              class="text-sm text-ink-green-8"
              data-testid="equipo-facturacion-dicho"
            >
              {{ billingSaid?.text }}
            </p>
          </section>
          <!-- «Ve el dinero del negocio»: the owner's switch; off closes
               Bancos, Resultados, Hoy's sales and every cost for this person. -->
          <section
            v-if="person.dinero"
            class="px-4"
            aria-labelledby="equipo-dinero"
            data-testid="equipo-dinero"
          >
            <h2
              id="equipo-dinero"
              class="pb-1 text-base font-semibold text-ink-gray-9"
            >
              {{ __('Money', null, 'Equipo') }}
            </h2>
            <div class="flex min-h-14 items-center gap-3 py-2">
              <label
                for="equipo-dinero-switch"
                class="flex min-w-0 flex-1 flex-col"
              >
                <span class="text-base text-ink-gray-9">{{
                  __('Sees the money of the business')
                }}</span>
                <span class="text-sm text-ink-gray-6">{{
                  __(
                    'Bancos, Resultados, the sales of the day and costs. Off, they keep selling, buying and changing prices.',
                  )
                }}</span>
              </label>
              <AjustesSwitch
                id="equipo-dinero-switch"
                :model-value="person.dinero.on"
                :label="__('Sees the money of the business')"
                :disabled="!person.dinero.can_change || moneyBusy"
                :aria-describedby="
                  person.dinero.reason ? 'equipo-dinero-motivo' : undefined
                "
                @update:model-value="setMoney"
              />
            </div>
            <p
              v-if="person.dinero.reason"
              id="equipo-dinero-motivo"
              class="text-sm text-ink-gray-6"
            >
              {{ person.dinero.reason }}
            </p>
            <p
              v-if="moneySaid?.error"
              role="alert"
              class="text-sm text-ink-red-7"
              data-testid="equipo-dinero-dicho"
            >
              {{ moneySaid.text }}
            </p>
            <p
              v-else
              aria-live="polite"
              class="text-sm text-ink-green-8"
              data-testid="equipo-dinero-dicho"
            >
              {{ moneySaid?.text }}
            </p>
          </section>
          <!-- «Tienda»: the shops this person works in and at what level
               (doco get_person `tiendas`, owner only, on a tenant with
               shops). Without a shop they read no stock and no prices. -->
          <section
            v-if="person.tiendas"
            class="px-4"
            aria-labelledby="equipo-tienda"
            data-testid="equipo-tienda"
          >
            <h2
              id="equipo-tienda"
              class="pb-1 text-base font-semibold text-ink-gray-9"
            >
              {{ __('Shop', null, 'Equipo') }}
            </h2>
            <div class="flex min-h-14 items-center gap-3 py-2">
              <ul
                v-if="tiendaGrants.length"
                class="flex min-w-0 flex-1 flex-col gap-2"
                data-testid="equipo-tienda-actual"
              >
                <li
                  v-for="g in tiendaGrants"
                  :key="g.shop"
                  class="flex min-w-0 flex-col"
                  :data-tienda="g.shop"
                >
                  <span
                    class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5"
                  >
                    <span
                      class="break-words text-base text-ink-gray-9"
                      data-tienda-nombre
                      >{{ g.shop_label || g.shop }}</span
                    >
                    <StatusChip
                      v-if="g.is_default"
                      :label="__('Main', null, 'Equipo')"
                      tone="neutral"
                      data-testid="equipo-tienda-principal"
                    />
                  </span>
                  <span class="text-sm text-ink-gray-6" data-tienda-nivel>{{
                    shopLevelLabel(g.level)
                  }}</span>
                </li>
              </ul>
              <span
                v-else-if="tiendaRegions.length"
                class="min-w-0 flex-1 break-words text-base text-ink-gray-9"
                data-testid="equipo-tienda-actual"
                >{{
                  __('Runs the region {0}', [
                    tiendaRegions.map((r) => r.label).join(', '),
                  ])
                }}</span
              >
              <span
                v-else-if="person.tiendas.can_change || !person.tiendas.reason"
                class="min-w-0 flex-1 break-words text-base text-ink-gray-9"
                data-testid="equipo-tienda-actual"
                >{{ __('No shop: does not see stock or prices') }}</span
              >
              <button
                v-if="person.tiendas.can_change"
                type="button"
                class="press flex size-10 flex-none items-center justify-center rounded-full bg-surface-gray-2 text-ink-gray-8 [@media(hover:hover)]:hover:bg-surface-gray-3"
                :aria-label="tiendaAction"
                :title="tiendaAction"
                :aria-describedby="
                  person.tiendas.reason ? 'equipo-tienda-motivo' : undefined
                "
                data-testid="equipo-tienda-cambiar"
                @click="openTienda"
              >
                <span
                  :class="[
                    tiendaGrants.length ? 'lucide-pencil' : 'lucide-plus',
                    'size-5',
                  ]"
                  aria-hidden="true"
                />
              </button>
            </div>
            <p
              v-if="person.tiendas.reason"
              id="equipo-tienda-motivo"
              class="text-sm text-ink-gray-6"
            >
              {{ person.tiendas.reason }}
            </p>
            <!-- The sheet's answer stays beside the row it changed. -->
            <p
              aria-live="polite"
              class="text-sm text-ink-green-8"
              data-testid="equipo-tienda-dicho"
            >
              {{ tiendaSaid }}
            </p>
          </section>
          <!-- «Toma fotos de productos»: the owner's switch; on lets this
               person add and change product photos without editing products. -->
          <section
            v-if="person.fotos"
            class="px-4"
            aria-labelledby="equipo-fotos"
            data-testid="equipo-fotos"
          >
            <h2
              id="equipo-fotos"
              class="pb-1 text-base font-semibold text-ink-gray-9"
            >
              {{ __('Products', null, 'Equipo') }}
            </h2>
            <div class="flex min-h-14 items-center gap-3 py-2">
              <label
                for="equipo-fotos-switch"
                class="flex min-w-0 flex-1 flex-col"
              >
                <span class="text-base text-ink-gray-9">{{
                  __('Takes product photos')
                }}</span>
                <span class="text-sm text-ink-gray-6">{{
                  __(
                    'Adds and changes the photos of products, without editing the products or their prices.',
                  )
                }}</span>
              </label>
              <AjustesSwitch
                id="equipo-fotos-switch"
                :model-value="person.fotos.on"
                :label="__('Takes product photos')"
                :disabled="!person.fotos.can_change || photosBusy"
                :aria-describedby="
                  person.fotos.reason ? 'equipo-fotos-motivo' : undefined
                "
                @update:model-value="setPhotos"
              />
            </div>
            <p
              v-if="person.fotos.reason"
              id="equipo-fotos-motivo"
              class="text-sm text-ink-gray-6"
            >
              {{ person.fotos.reason }}
            </p>
            <p
              v-if="photosSaid?.error"
              role="alert"
              class="text-sm text-ink-red-7"
              data-testid="equipo-fotos-dicho"
            >
              {{ photosSaid.text }}
            </p>
            <p
              v-else
              aria-live="polite"
              class="text-sm text-ink-green-8"
              data-testid="equipo-fotos-dicho"
            >
              {{ photosSaid?.text }}
            </p>
          </section>
          <!-- «Supervisa la caja»: the owner's switch; on gives the register's
               supervisor role on top of the person's puesto. -->
          <section
            v-if="person.caja"
            class="px-4"
            aria-labelledby="equipo-caja"
            data-testid="equipo-caja"
          >
            <h2
              id="equipo-caja"
              class="pb-1 text-base font-semibold text-ink-gray-9"
            >
              {{ __('Register', null, 'Equipo') }}
            </h2>
            <div class="flex min-h-14 items-center gap-3 py-2">
              <label
                for="equipo-caja-switch"
                class="flex min-w-0 flex-1 flex-col"
              >
                <span class="text-base text-ink-gray-9">{{
                  __('Supervises the register')
                }}</span>
                <span class="text-sm text-ink-gray-6">{{
                  __(
                    "Sees every cashier's sales, continues their tickets, closes their shift and authorizes what the register asks a supervisor for.",
                  )
                }}</span>
              </label>
              <AjustesSwitch
                id="equipo-caja-switch"
                :model-value="person.caja.on"
                :label="__('Supervises the register')"
                :disabled="!person.caja.can_change || registerBusy"
                :aria-describedby="
                  person.caja.reason ? 'equipo-caja-motivo' : undefined
                "
                @update:model-value="setRegister"
              />
            </div>
            <p
              v-if="person.caja.reason"
              id="equipo-caja-motivo"
              class="text-sm text-ink-gray-6"
            >
              {{ person.caja.reason }}
            </p>
            <p
              v-if="registerSaid?.error"
              role="alert"
              class="text-sm text-ink-red-7"
              data-testid="equipo-caja-dicho"
            >
              {{ registerSaid.text }}
            </p>
            <p
              v-else
              aria-live="polite"
              class="text-sm text-ink-green-8"
              data-testid="equipo-caja-dicho"
            >
              {{ registerSaid?.text }}
            </p>
          </section>
          <!-- «Límites»: how far this person goes on their own (the discount at
               the register…), from the apps that enforce them; owner only. -->
          <section
            v-if="person.limites?.rows?.length"
            class="px-4"
            aria-labelledby="equipo-limites"
            data-testid="equipo-limites"
          >
            <h2
              id="equipo-limites"
              class="pb-1 text-base font-semibold text-ink-gray-9"
            >
              {{ __('Limits', null, 'Equipo') }}
            </h2>
            <div
              v-for="row in person.limites.rows"
              :key="row.provider + row.key"
              class="py-2"
              :data-limite="row.key"
            >
              <ChipGroup
                :model-value="row.value"
                :label="row.label"
                :options="row.choices"
                :clear-value="row.value"
                :testid="`equipo-limite-${row.key}`"
                @update:model-value="(value) => setLimit(row, value)"
              />
              <p class="mt-1 text-sm text-ink-gray-6">{{ row.said }}</p>
            </div>
            <p
              v-if="limitSaid?.error"
              role="alert"
              class="text-sm text-ink-red-7"
              data-testid="equipo-limites-dicho"
            >
              {{ limitSaid.text }}
            </p>
            <p
              v-else
              aria-live="polite"
              class="text-sm text-ink-green-8"
              data-testid="equipo-limites-dicho"
            >
              {{ limitSaid?.text }}
            </p>
          </section>
          <section
            v-if="person.hr"
            class="px-4"
            aria-labelledby="equipo-solicitudes"
          >
            <h2
              id="equipo-solicitudes"
              class="pb-1 text-base font-semibold text-ink-gray-9"
            >
              {{ __('Vacation requests') }}
            </h2>
            <p
              v-if="!(person.requests || []).length"
              class="flex min-h-11 items-center text-base text-ink-gray-6"
            >
              {{ __('No vacation requests yet. They ask from Asistencia.') }}
            </p>
            <ul v-else class="divide-y divide-outline-gray-1">
              <li v-for="r in person.requests" :key="r.name">
                <button
                  type="button"
                  class="press flex min-h-14 w-full items-center gap-3 rounded-6 py-2 text-left [@media(hover:hover)]:hover:bg-surface-gray-1"
                  :aria-current="current?.name === r.name ? 'true' : undefined"
                  @click="selectRequest(r.name)"
                >
                  <span
                    class="flex size-10 flex-none items-center justify-center rounded-full bg-surface-gray-2 text-ink-gray-7"
                    aria-hidden="true"
                  >
                    <span class="lucide-calendar-days size-5" />
                  </span>
                  <span class="flex min-w-0 flex-1 flex-col">
                    <span class="break-words text-base text-ink-gray-9">{{
                      r.label
                    }}</span>
                    <span class="text-sm text-ink-gray-6">{{
                      [__('{0} days', [r.days]), r.state_label]
                        .filter(Boolean)
                        .join(' · ')
                    }}</span>
                  </span>
                  <span
                    class="lucide-chevron-right size-4 flex-none text-ink-gray-5"
                    aria-hidden="true"
                  />
                </button>
              </li>
            </ul>
          </section>
          <!-- Shell SPEC §6 DD2: Actividad of their Employee record and the «⋯» sheets. -->
          <RecordKit :kit="kit" :title="shownName" :cadena="false" />
        </aside>
      </div>
    </div>
    <SeatStepSheet v-if="seatStep" :step="seatStep" />
    <TiendaSheet
      v-if="tiendaOpened && person?.tiendas"
      v-model:open="tiendaOpen"
      :user="person.user"
      :who="shownName"
      :tiendas="person.tiendas"
      @saved="onTiendaSaved"
    />
    <SueldoSheet
      v-if="sueldoOpened && sueldoState === 'ready'"
      v-model:open="sueldoOpen"
      :employee="props.employee"
      :who="shownName"
      :ajustes="sueldoAjustes"
      :pago="sueldo"
      @saved="onSueldoSaved"
    />
  </div>
</template>
<script setup>
import {
  computed,
  defineAsyncComponent,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
} from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { FormControl } from 'frappe-ui'
import { AppBar, ChipGroup, EmptyState, StatusChip } from '@/components/ui'
import AjustesSwitch from '@/components/ajustes/AjustesSwitch.vue'
import RecordIsland from '@/components/documentos/RecordIsland.vue'
import RecordKit from '@/components/documentos/compras/RecordKit.vue'
import { useRecordKit } from '@/components/documentos/compras/recordKit'
import { recordActionsFor } from '@/documentos/acciones'
import { BTN } from '@/documentos/tools'
import {
  AJUSTES_GET,
  AUSENCIAS,
  PERSON,
  balanceLine,
  dayLabel,
  decisions,
  equipoApi,
  equipoBoot,
  lazySeatStep,
  lftLabel,
  lftTheme,
  liftAction,
  loadEquipoBoot,
  loadSheet,
  nextRequest,
  personRoute,
  problemOf,
  requestId,
  shopGrants,
  shopRegions,
  shopLevelLabel,
  sinSueldo,
  sueldoLine,
  sueldoOf,
  sueldoShown,
  sueldosLeer,
  weekLabel,
  weekTheme,
} from '@/composables/useEquipo'
import { isMobile as isPhone } from '@/composables/breakpoint'
import { shellBoot } from '@/composables/muelleShell'
import { cuentaAllowed } from '@/utils/shellRoutes'

// Mi cuenta's quote sheet, on the first alta the plan's cap refuses.
const SeatStepSheet = defineAsyncComponent(
  () => import('@/components/cuenta/SeatStepSheet.vue'),
)
// «Errores» mounts only for the owner or the encargado.
const ErroresSection = defineAsyncComponent(
  () => import('@/components/equipo/ErroresSection.vue'),
)
// «Tienda»'s sheet mounts on its first open.
const TiendaSheet = defineAsyncComponent(
  () => import('@/components/equipo/TiendaSheet.vue'),
)
// «¿Cuánto gana?»'s sheet mounts on its first open.
const SueldoSheet = defineAsyncComponent(
  () => import('@/components/equipo/SueldoSheet.vue'),
)

// The week's and the law row's Badge themes, as StatusChip tones.
const TONE = {
  green: 'success',
  blue: 'info',
  orange: 'warning',
  amber: 'warning',
  red: 'danger',
  gray: 'neutral',
}

const props = defineProps({ employee: { type: String, required: true } })
const route = useRoute()
const router = useRouter()
const caps = computed(() => equipoBoot.value?.capabilities || {})
const person = ref(null)
const failure = ref(null)
const problem = ref(null)
const notice = ref('')
const asked = ref('')
const current = ref(null)
const revision = ref(null)
const deciding = ref('')
const rejecting = ref(false)
const note = ref('')
const confirmingLift = ref(false)
const lifting = ref(false)
const billingBusy = ref(false)
// The billing switch's last answer, said beside it: {text, error}.
const billingSaid = ref(null)
const moneyBusy = ref(false)
// The money switch's last answer, said beside it: {text, error}.
const moneySaid = ref(null)
const photosBusy = ref(false)
// The photos switch's last answer, said beside it: {text, error}.
const photosSaid = ref(null)
const registerBusy = ref(false)
// The register switch's last answer, said beside it: {text, error}.
const registerSaid = ref(null)
const limitBusy = ref(false)
// The limits' last answer, said under them: {text, error}.
const limitSaid = ref(null)
const tiendaOpened = ref(false)
const tiendaOpen = ref(false)
// The shop sheet's last answer, said under the «Tienda» row.
const tiendaSaid = ref('')
// «Sueldo»: off (no section), ready (their pay read) or error (the read failed).
const sueldoState = ref('off')
const sueldoAjustes = ref(null)
const sueldo = ref(null)
const sueldoOpened = ref(false)
const sueldoOpen = ref(false)
const sueldoSaid = ref('')
// A full plan in «Completar alta»: the owner adds one user in place.
const {
  step: seatStep,
  offer: seatOffer,
  dispose: disposeSeatStep,
} = lazySeatStep({
  allowed: () => cuentaAllowed(shellBoot.value),
  navigate: (to) => router.push(to),
})
onBeforeUnmount(disposeSeatStep)
// One key per decision the worker makes; a retry of the same click reuses it.
let decisionKey = null

const employee = computed(() => props.employee)
const vacation = computed(() => person.value?.vacation || null)
const vacationLine = computed(() => balanceLine(vacation.value))
// «Menos de un año de antigüedad», «1 año…», «3 años…»: never «0 años».
const serviceLine = computed(() => {
  const years = Number(vacation.value?.year) || 0
  if (years < 1) return __('Less than a year of service')
  if (years === 1) return __('1 year of service')
  return __('{0} years of service', [years])
})
const canAssign = computed(() => person.value?.asistencia?.can_assign !== false)
// «Tienda»: the shops they are in, the default first.
const tiendaGrants = computed(() => shopGrants(person.value?.tiendas))
const tiendaRegions = computed(() => shopRegions(person.value?.tiendas))
const tiendaAction = computed(() =>
  tiendaGrants.value.length
    ? __('Change shop', null, 'Equipo')
    : __('Add to a shop', null, 'Equipo'),
)
const sueldoAction = computed(() => {
  if (sueldoState.value === 'error') return __('Try again', null, 'Equipo')
  return sinSueldo(sueldo.value)
    ? __('How much do they earn?', null, 'Equipo')
    : __('Change pay', null, 'Equipo')
})
// An account nobody named yet reads «Sin nombre», never its login.
const shownName = computed(
  () => person.value?.full_name || __('No name', null, 'Equipo'),
)
// The engine's «⋯» tools, Conexiones and Actividad of their Employee record.
const kit = useRecordKit('Employee', {
  name: () => props.employee,
  title: () => (person.value ? shownName.value : ''),
  changed: () => load(),
})

// ── the bar: their name, whether they can work, their puesto ─────────────
// The employee record's state in the owner's words, never the stored status.
function employmentLabel(status) {
  if (status === 'Suspended') return __('Suspended', null, 'Equipo')
  if (status === 'Left') return __('No longer works here', null, 'Equipo')
  return __('Inactive', null, 'Equipo')
}
const chip = computed(() => {
  const p = person.value || {}
  if (p.user && !p.enabled)
    return { label: __('No access', null, 'Equipo'), tone: 'warning' }
  if (p.employment && p.employment !== 'Active')
    return { label: employmentLabel(p.employment), tone: 'warning' }
  return p.puesto ? { label: p.puesto, tone: 'neutral' } : null
})
// The job title and the company, each on its own line (never «A · B» cut short).
const kindLines = computed(() => {
  const p = person.value || {}
  return [p.designation, p.company].filter(Boolean)
})

// ── the hero's steps: the decision (filled), then access and the law's days
const nextSteps = computed(() => {
  const p = person.value
  if (!p) return []
  const out = []
  if (!p.hr) {
    out.push({
      key: 'ask-hr',
      label: __('Ask to turn it on'),
      icon: 'lucide-send',
      filled: true,
      run: askHr,
    })
    out.push({
      key: 'access',
      label: __('Continue with people and puestos'),
      icon: 'lucide-key',
      run: openPersonSheet,
    })
    return out
  }
  const choices = current.value ? decisions(current.value) : []
  if (choices.includes('approve'))
    out.push({
      key: 'approve',
      label: __('Approve', null, 'Equipo'),
      icon: 'lucide-check',
      filled: true,
      run: () => decide('approve'),
    })
  if (choices.includes('reject'))
    out.push({
      key: 'reject',
      label: __('Reject', null, 'Equipo'),
      icon: 'lucide-x',
      run: () => (rejecting.value = true),
    })
  if (vacation.value?.row?.status === 'ready' && caps.value.configure)
    out.push({
      key: 'statutory',
      label: __('Assign statutory days'),
      icon: 'lucide-calendar-plus',
      filled: !out.length,
      run: () =>
        router.push({
          name: 'EquipoVacaciones',
          query: { employee: employee.value, list: route.fullPath },
        }),
    })
  out.push({
    key: 'access',
    label: __('Access and puesto'),
    icon: 'lucide-key',
    run: openPersonSheet,
  })
  return out
})

const vacationRows = computed(() => {
  const v = vacation.value
  if (!v) return []
  return [
    // The balance is the hero's line; here only what it is missing.
    !v.leave_type && {
      key: 'leave-type',
      icon: 'lucide-calendar-days',
      text: __(
        'Choose which leave type counts as vacation in Statutory vacations.',
      ),
    },
    v.balance?.carried && {
      key: 'carried',
      icon: 'lucide-history',
      text: __('{0} days carried from last year, until {1}', [
        v.balance.carried,
        dayLabel(v.balance.carried_until),
      ]),
    },
    v.row?.message && {
      key: 'law',
      icon: 'lucide-file-text',
      text: v.row.message,
      chip: {
        label: lftLabel(v.row.status),
        tone: TONE[lftTheme(v.row.status)],
      },
    },
  ].filter(Boolean)
})
function dayLine(day) {
  return [day.shift_type, day.hours, day.holiday].filter(Boolean).join(' · ')
}

// ── the bolt: the hero's steps; «⋯» keeps share, print and the rest ──────
const boltGroups = computed(() =>
  recordActionsFor({ steps: nextSteps.value, tools: kit.tools.value }),
)
function onBolt({ key }) {
  if (key.startsWith('paso:')) nextSteps.value[Number(key.slice(5))]?.run()
  else kit.onTool(key)
}

const listPath = computed(() => {
  const list = typeof route.query.list === 'string' ? route.query.list : ''
  return list.startsWith('/equipo') ? list : '/equipo'
})

async function load() {
  failure.value = null
  try {
    person.value = await equipoApi(PERSON, { employee: props.employee })
    loadSueldo()
    await loadRequest()
  } catch (error) {
    failure.value = problemOf(error)
  }
}

/**
 * «Sueldo»: their company's pay setup decides whether it shows, then their pay
 * is read. A refusal of either (someone who may not see pay) leaves no section.
 */
let sueldoAsked = 0
async function loadSueldo() {
  const ticket = ++sueldoAsked
  const employee = props.employee
  let ajustes
  try {
    ajustes = await equipoApi(AJUSTES_GET, {
      company: person.value?.company || undefined,
    })
  } catch {
    ajustes = null
  }
  if (ticket !== sueldoAsked) return
  sueldoAjustes.value = ajustes
  if (!sueldoShown(ajustes)) {
    sueldoState.value = 'off'
    return
  }
  try {
    const found = (await sueldosLeer([employee], equipoApi))[employee] || null
    if (ticket !== sueldoAsked) return
    sueldo.value = found
    sueldoState.value = found ? 'ready' : 'off'
  } catch {
    if (ticket === sueldoAsked) sueldoState.value = 'error'
  }
}
function openSueldo() {
  if (sueldoState.value !== 'ready') return
  sueldoSaid.value = ''
  sueldoOpened.value = true
  sueldoOpen.value = true
}
function onSueldoSaved(answer) {
  const pago = sueldoOf(answer?.pago)
  if (pago) sueldo.value = pago
  sueldoSaid.value = __('Pay saved.', null, 'Equipo')
}

async function loadRequest() {
  current.value = null
  const name =
    typeof route.query.request === 'string' ? route.query.request : ''
  if (!name || !person.value?.hr) return
  const answer = await equipoApi(`${AUSENCIAS}.get_request`, { name })
  if (answer?.ok) {
    current.value = answer.request
    revision.value = answer.revision
  } else if (answer) {
    problem.value = { message: answer.message, request: name }
  }
}

function selectRequest(name) {
  router.replace({ query: { ...route.query, request: name } })
}

async function decide(decision) {
  if (!current.value) return
  deciding.value = decision
  problem.value = null
  decisionKey ??= requestId()
  try {
    const answer = await equipoApi(`${AUSENCIAS}.decide`, {
      name: current.value.name,
      decision,
      key: decisionKey,
      revision: revision.value,
      note: decision === 'reject' ? note.value.trim() : '',
    })
    if (!answer?.ok) {
      problem.value = {
        message: answer?.message,
        request: current.value.name,
        lift: liftAction(answer),
      }
      if (answer?.request) current.value = answer.request
      return
    }
    decisionKey = null
    rejecting.value = false
    note.value = ''
    await afterDecision(answer.message)
  } catch (error) {
    problem.value = {
      message: problemOf(error).detail,
      request: current.value?.name,
    }
  } finally {
    deciding.value = ''
  }
}

async function liftLimit() {
  lifting.value = true
  try {
    const answer = await equipoApi('lift_own_limit', {
      employee: problem.value.lift.employee,
    })
    problem.value = null
    confirmingLift.value = false
    notice.value = answer.message
    await loadRequest()
  } catch (error) {
    problem.value = { message: problemOf(error).detail }
  } finally {
    lifting.value = false
  }
}

/** Back to the queue's next request, or the queue itself when it is empty. */
async function afterDecision(message) {
  const decided = current.value.name
  let queue
  try {
    queue =
      (await equipoApi('list_people', { segment: 'por-revisar' })).rows || []
  } catch {
    queue = []
  }
  const next = nextRequest(queue, decided)
  if (next) {
    notice.value = message
    router.replace(
      personRoute(next.employee, { request: next.name, list: listPath.value }),
    )
    return
  }
  router.push({
    path: '/equipo',
    query: { segment: 'por-revisar', notice: message },
  })
}

async function openPersonSheet() {
  try {
    const sheet = await loadSheet()
    sheet.openPerson({
      user: person.value?.user,
      employee: props.employee,
      seatStep: seatOffer,
      onChange: load,
      onClose: load,
    })
  } catch (error) {
    problem.value = { message: problemOf(error).detail }
  }
}
async function openShift(date) {
  try {
    const sheet = await loadSheet()
    sheet.openShift({ employee: props.employee, date, onDone: load })
  } catch (error) {
    problem.value = { message: problemOf(error).detail }
  }
}
// The switch moves on the tap; a refusal puts it back and says why.
async function setBilling(allow) {
  const billing = person.value?.billing
  if (!billing?.can_change || billingBusy.value) return
  const before = billing.on
  billing.on = allow
  billingBusy.value = true
  billingSaid.value = null
  try {
    const answer = await equipoApi(
      'doco.erp_experience.equipo.set_billing_access',
      {
        user: person.value.user,
        allow: allow ? 1 : 0,
      },
    )
    if (answer?.billing) person.value.billing = answer.billing
    billingSaid.value = { text: answer?.message || '', error: false }
  } catch (error) {
    billing.on = before
    billingSaid.value = { text: problemOf(error).detail, error: true }
  } finally {
    billingBusy.value = false
  }
}
async function setMoney(allow) {
  const dinero = person.value?.dinero
  if (!dinero?.can_change || moneyBusy.value) return
  const before = dinero.on
  dinero.on = allow
  moneyBusy.value = true
  moneySaid.value = null
  try {
    const answer = await equipoApi(
      'doco.erp_experience.equipo.set_money_access',
      {
        user: person.value.user,
        allow: allow ? 1 : 0,
      },
    )
    if (answer?.dinero) person.value.dinero = answer.dinero
    moneySaid.value = { text: answer?.message || '', error: false }
  } catch (error) {
    dinero.on = before
    moneySaid.value = { text: problemOf(error).detail, error: true }
  } finally {
    moneyBusy.value = false
  }
}
async function setPhotos(allow) {
  const fotos = person.value?.fotos
  if (!fotos?.can_change || photosBusy.value) return
  const before = fotos.on
  fotos.on = allow
  photosBusy.value = true
  photosSaid.value = null
  try {
    const answer = await equipoApi(
      'doco.erp_experience.equipo.set_photo_access',
      {
        user: person.value.user,
        allow: allow ? 1 : 0,
      },
    )
    if (answer?.fotos) person.value.fotos = answer.fotos
    photosSaid.value = { text: answer?.message || '', error: false }
  } catch (error) {
    fotos.on = before
    photosSaid.value = { text: problemOf(error).detail, error: true }
  } finally {
    photosBusy.value = false
  }
}
async function setRegister(allow) {
  const caja = person.value?.caja
  if (!caja?.can_change || registerBusy.value) return
  const before = caja.on
  caja.on = allow
  registerBusy.value = true
  registerSaid.value = null
  try {
    const answer = await equipoApi(
      'doco.erp_experience.equipo.set_register_supervisor',
      {
        user: person.value.user,
        allow: allow ? 1 : 0,
      },
    )
    if (answer?.caja) person.value.caja = answer.caja
    registerSaid.value = { text: answer?.message || '', error: false }
  } catch (error) {
    caja.on = before
    registerSaid.value = { text: problemOf(error).detail, error: true }
  } finally {
    registerBusy.value = false
  }
}
async function setLimit(row, value) {
  if (limitBusy.value || value === row.value) return
  const before = row.value
  row.value = value
  limitBusy.value = true
  limitSaid.value = null
  try {
    const answer = await equipoApi('doco.erp_experience.equipo.set_limit', {
      user: person.value.user,
      provider: row.provider,
      key: row.key,
      value,
    })
    if (answer?.limites) person.value.limites = answer.limites
    limitSaid.value = { text: answer?.message || '', error: false }
  } catch (error) {
    row.value = before
    limitSaid.value = { text: problemOf(error).detail, error: true }
  } finally {
    limitBusy.value = false
  }
}
function openTienda() {
  if (!person.value?.tiendas?.can_change) return
  tiendaSaid.value = ''
  tiendaOpened.value = true
  tiendaOpen.value = true
}
// The server's view replaces the row; its message is said beside it.
function onTiendaSaved(answer) {
  if (answer?.tiendas !== undefined) person.value.tiendas = answer.tiendas
  tiendaSaid.value = answer?.message || ''
}
async function askHr() {
  try {
    asked.value = (await equipoApi('ask_hr_module')).message
  } catch (error) {
    asked.value = problemOf(error).detail
  }
}
function openAsistencia(request) {
  window.location.href = `/app/asistencia?v=ausencias&request=${encodeURIComponent(request)}`
}
function onBack(event) {
  event?.preventDefault?.()
  goBack()
}
function goBack() {
  router.push(listPath.value)
}

watch(
  () => [props.employee, route.query.request],
  ([emp], [before]) => (emp !== before ? load() : loadRequest()),
)
onMounted(async () => {
  await loadEquipoBoot()
  load()
})
</script>
