<template>
  <div
    ref="scroller"
    class="relative min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-y-contain"
  >
    <div
      v-if="pull || refreshing"
      class="flex items-end justify-center overflow-hidden text-ink-gray-6"
      :style="{ height: `${refreshing ? 48 : pull}px` }"
      aria-hidden="true"
    >
      <span
        class="lucide-refresh-cw mb-3 size-5"
        :class="refreshing ? 'animate-spin' : ''"
        :style="refreshing ? null : { transform: `rotate(${pull * 4}deg)` }"
      />
    </div>
    <div
      class="mx-auto w-full max-w-6xl px-4 pb-24 pt-0.5 sm:px-6 sm:pb-10 sm:pt-6"
    >
      <header class="flex items-start gap-3 pb-4">
        <div class="min-w-0 flex-1">
          <!-- On a phone the greeting is the top bar's title (pageTitle). -->
          <h1
            v-if="!phone"
            class="title-face text-3xl font-semibold text-ink-gray-9 [text-wrap:balance] sm:text-5xl"
          >
            {{ hello }}
          </h1>
          <p class="text-sm text-ink-gray-6 sm:mt-0.5">
            <span class="first-letter:uppercase">{{ dateLine }}</span>
            <template v-if="summary"> · {{ summary }}</template>
            <!-- «Pregúntale a Muelle» (SHELL-S2.3): its one suggestion rides on
                 the summary it comes from instead of repeating a row below -->
            <template v-if="hint">
              ·
              <button
                type="button"
                class="-my-3 inline-flex min-h-11 items-center gap-1 py-3 font-semibold text-ink-gray-9 hover:underline"
                :aria-label="`${hint.verb}: ${hint.reason}`"
                :title="hint.reason"
                data-testid="assistant-suggestion"
                @click="askMuelle"
              >
                <span class="text-[var(--muelle-accent)]" aria-hidden="true"
                  >✦</span
                >{{ hint.verb }}
              </button>
            </template>
          </p>
        </div>
        <!-- No «Actualizar»: the page follows its records live (useLiveWatch). -->
      </header>

      <div
        v-if="problem && !data"
        role="alert"
        class="mb-4 space-y-3 rounded-7 bg-surface-red-1 p-4 text-ink-red-7"
      >
        <p>
          <strong>{{ __('We could not load your day.') }}</strong>
          {{ problem }}
        </p>
        <Button :label="__('Retry')" @click="refresh()" />
      </div>
      <p
        v-else-if="slow"
        role="status"
        class="mb-4 flex flex-wrap items-center gap-2 rounded-6 bg-surface-gray-2 px-3 py-2 text-sm text-ink-gray-7"
      >
        {{ __('This is taking longer than usual.') }}
        <Button variant="ghost" :label="__('Retry')" @click="refresh()" />
      </p>

      <!-- Mi cuenta's trial card: the days left and «Activar», which opens the
           activation sheet (/crm/cuenta?activar=1). A rule above it only: the
           section under it brings its own. -->
      <div
        v-if="trial"
        class="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-outline-gray-1 pt-3"
        data-testid="hoy-prueba"
      >
        <span
          class="lucide-clock size-5 flex-none text-ink-gray-6"
          aria-hidden="true"
        />
        <div class="min-w-0 flex-1 basis-48">
          <p class="text-base font-semibold text-ink-gray-9">
            {{ trial.title }}
          </p>
          <p v-if="trial.detail" class="text-sm text-ink-gray-6">
            {{ trial.detail }}
          </p>
        </div>
        <Button
          variant="solid"
          class="min-h-11 max-sm:w-full"
          :label="__('Activate', null, 'Cuenta')"
          data-testid="hoy-activar"
          @click="openTrial"
        />
      </div>
      <!-- «Del turno anterior» (crm.handover): the last shift's note and what it
           left open, until this person says «Enterado». -->
      <section
        v-if="handover"
        class="mb-4 rounded-7 bg-surface-amber-1 px-4 py-3 sm:px-5"
        aria-labelledby="hoy-turno-anterior"
        data-testid="hoy-turno-anterior"
      >
        <h2
          id="hoy-turno-anterior"
          class="flex items-center gap-2 text-base font-semibold text-ink-gray-9"
        >
          <span
            class="lucide-arrow-right-left size-5 shrink-0 text-ink-amber-8"
            aria-hidden="true"
          />
          {{ __('From the last shift') }}
        </h2>
        <p class="mt-0.5 text-sm text-ink-gray-7">
          {{ __('{0} handed it over {1}', [handover.by_name, handover.when]) }}
        </p>
        <p
          v-if="handover.note"
          class="mt-2 whitespace-pre-line text-base text-ink-gray-9"
          data-testid="hoy-turno-nota"
        >
          {{ handover.note }}
        </p>
        <ul
          v-if="handover.sections?.length"
          class="mt-2 space-y-1 text-sm text-ink-gray-8"
        >
          <li v-for="section in handover.sections" :key="section.key">
            <span class="font-medium">{{ section.title }}:</span>
            {{
              section.rows
                .slice(0, 3)
                .map((row) => row.title)
                .join(' · ')
            }}<span v-if="section.count > 3">
              · {{ __('and {0} more', [section.count - 3]) }}</span
            >
          </li>
        </ul>
        <div class="mt-3 flex items-center justify-end gap-3">
          <p
            v-if="turnoProblem"
            role="alert"
            class="min-w-0 flex-1 text-sm text-ink-red-7"
            data-testid="hoy-turno-problema"
          >
            {{ turnoProblem }}
          </p>
          <Button
            :variant="trial ? 'subtle' : 'solid'"
            class="min-h-11 shrink-0"
            :label="__('Got it')"
            data-testid="hoy-turno-enterado"
            @click="acknowledgeHandover"
          />
        </div>
      </section>
      <!-- Day-0 onboarding hero when setup steps remain and nothing is overdue. -->
      <OnboardingHero
        v-if="showOnboardingHero"
        :hero="onboarding"
        :primary="!trial"
        @hoja="openHoja"
        @all="openHoja(onboarding.allHoja)"
      />
      <!-- Nothing overdue, due today or on the agenda: one line instead of two empty cards. -->
      <p
        v-if="allClear"
        role="status"
        class="mb-4 flex items-center gap-2 text-base text-ink-gray-8"
      >
        <span
          class="lucide-circle-check size-5 shrink-0 text-ink-green-8"
          aria-hidden="true"
        />
        {{ __('All clear: nothing overdue, due today or on your agenda.') }}
      </p>
      <!-- Two columns when #muelle-content itself is at least 56rem (896px),
           each flowing on its own: the work on the left, the agenda, avisos
           and accesos on the right, so they are on the first desktop screen.
           When narrower (phone, tablet, or beside a docked assistant) both
           columns step aside (contents) and `order` shows the agenda second;
           the DOM (a screen reader, j/k) still reaches Continuar first, the
           price of independent columns. -->
      <div class="hoy-grid grid grid-cols-[minmax(0,1fr)] gap-x-8 gap-y-2">
        <div class="hoy-col-main contents min-w-0 gap-2">
          <!-- 1 · Para ahora, and the seller's deals without a next step -->
          <div class="order-1 flex min-w-0 flex-col gap-2">
            <!-- 0 · Al día: everything that waits, as one deck -->
            <div
              v-if="data"
              :class="alDiaRoom ? 'min-h-[5.75rem]' : ''"
              data-hoy-al-dia-lugar
            >
              <HoyAlDia @empty="alDiaRoom = false" />
            </div>
            <HoySection
              v-if="!dayEmpty"
              id="ahora"
              :title="__('For now')"
              icon="lucide-square-check-big"
              :count="dueCount"
              :more="
                pendientes?.available
                  ? { label: __('See all'), to: '/pendientes' }
                  : null
              "
              :skeleton="skeleton || Boolean(pendientes?.held)"
              :collapsed="dueCollapsed"
              :failed="Boolean(pendientes?.failed)"
              @retry="refresh()"
            >
              <HoyTask
                v-for="row in shownTasks"
                :key="row.doctype + row.name"
                :row="row"
                :today="today"
                :busy="actions.completing.has(rowKey(row))"
                @complete="actions.complete"
                @complete-next="openComplete"
                @reschedule="actions.reschedule"
                @outcome="openOutcome"
              />
            </HoySection>
            <!-- 2a · Ventas de hoy (managers): Resultados' own Ventas card -->
            <HoySection
              v-if="ventasSection?.available || ventasSection?.failed"
              id="ventas"
              :title="__('Today’s sales')"
              icon="lucide-receipt"
              :more="
                sales?.to ? { label: __('See sales'), to: sales.to } : null
              "
              :collapsed="sales?.empty ? __('No sales yet today.') : ''"
              :skeleton="Boolean(ventasSection?.held)"
              :skeleton-rows="1"
              :failed="Boolean(ventasSection?.failed)"
              @retry="refresh()"
            >
              <div v-if="sales" class="px-4 pb-3 sm:px-5">
                <p
                  class="text-2xl font-semibold tabular-nums text-ink-gray-9"
                  data-testid="hoy-ventas-total"
                >
                  {{ sales.total }}
                </p>
                <p
                  v-if="sales.facts.length || sales.yesterday"
                  class="mt-0.5 text-sm tabular-nums text-ink-gray-6"
                >
                  {{
                    [...sales.facts, sales.yesterday]
                      .filter(Boolean)
                      .join(' · ')
                  }}
                </p>
                <RouterLink
                  v-if="sales.attention?.to"
                  :to="sales.attention.to"
                  class="mt-1 flex min-h-11 items-center gap-2 text-sm font-medium text-ink-amber-8 hover:text-ink-gray-9 sm:min-h-8"
                >
                  <span
                    class="lucide-triangle-alert size-4 shrink-0"
                    aria-hidden="true"
                  />
                  {{ sales.attention.label }}
                </RouterLink>
              </div>
            </HoySection>
            <!-- 2a′ · Ventas a crédito (managers): what Payjoy and the like pay later -->
            <HoySection
              v-if="creditoSection?.available || creditoSection?.failed"
              id="credito"
              :title="credit?.label || __('Credit sales')"
              icon="lucide-hand-coins"
              :count="credit && !credit.empty ? credit.rows.length : null"
              :more="
                credit?.to ? { label: __('See all'), to: credit.to } : null
              "
              :collapsed="credit?.empty ? __('No credit sales today.') : ''"
              :skeleton="Boolean(creditoSection?.held)"
              :skeleton-rows="1"
              :failed="Boolean(creditoSection?.failed)"
              @retry="refresh()"
            >
              <div v-if="credit && !credit.empty">
                <div class="px-4 pb-2 sm:px-5">
                  <p
                    v-if="credit.total"
                    class="text-2xl font-semibold tabular-nums text-ink-gray-9"
                    data-testid="hoy-credito-total"
                  >
                    {{ credit.total }}
                    <span
                      v-if="credit.totalLabel"
                      class="text-sm font-normal text-ink-gray-6"
                      >{{ credit.totalLabel }}</span
                    >
                  </p>
                  <p
                    v-if="credit.facts.length"
                    class="mt-0.5 text-sm tabular-nums text-ink-gray-6"
                  >
                    {{ credit.facts.join(' · ') }}
                  </p>
                </div>
                <ul :aria-label="credit.label">
                  <li v-for="row in credit.rows" :key="row.name">
                    <component
                      :is="row.to ? 'RouterLink' : 'div'"
                      :to="row.to || undefined"
                      class="flex min-h-12 items-center gap-3 px-4 py-1.5 hover:bg-surface-gray-1 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink-blue-link sm:px-5"
                    >
                      <span class="min-w-0 flex-1">
                        <span
                          class="block text-base text-ink-gray-9 [text-wrap:balance]"
                          >{{ row.title }}</span
                        >
                        <span
                          class="line-clamp-2 block text-sm tabular-nums text-ink-gray-6"
                          >{{ row.detail }}</span
                        >
                      </span>
                      <span
                        v-if="row.missing"
                        class="shrink-0 rounded-full bg-surface-amber-1 px-2 py-0.5 text-sm font-medium text-ink-amber-8"
                        >{{ __('No credit price') }}</span
                      >
                      <span
                        v-else-if="row.pays"
                        class="shrink-0 text-base font-medium tabular-nums text-ink-gray-9"
                        >{{ row.pays }}</span
                      >
                    </component>
                  </li>
                </ul>
              </div>
              <RouterLink
                v-if="credit?.attention?.to"
                :to="credit.attention.to"
                class="mx-4 mt-1 flex min-h-11 items-center gap-2 text-sm font-medium text-ink-amber-8 hover:text-ink-gray-9 sm:mx-5 sm:min-h-8"
              >
                <span
                  class="lucide-triangle-alert size-4 shrink-0"
                  aria-hidden="true"
                />
                {{ credit.attention.label }}
              </RouterLink>
            </HoySection>
            <!-- 2a″ · Factura global (who sees the tax invoices): the period's public sales still without one -->
            <HoySection
              v-if="globalSection?.held || globalInvoice"
              id="factura-global"
              :title="__('Global invoice')"
              icon="lucide-file-text"
              :skeleton="Boolean(globalSection?.held)"
              :skeleton-rows="1"
            >
              <div v-if="globalInvoice" class="px-4 pb-3 sm:px-5">
                <p
                  v-if="globalInvoice.total"
                  class="text-2xl font-semibold tabular-nums text-ink-gray-9"
                  data-testid="hoy-factura-global-total"
                >
                  {{ globalInvoice.total }}
                </p>
                <p
                  v-if="globalInvoice.detail"
                  class="mt-0.5 text-sm tabular-nums text-ink-gray-6"
                >
                  {{ globalInvoice.detail }}
                </p>
                <p
                  v-if="globalInvoice.note"
                  class="mt-0.5 text-sm"
                  :class="
                    globalInvoice.due ? 'text-ink-amber-8' : 'text-ink-gray-6'
                  "
                  data-testid="hoy-factura-global-nota"
                >
                  {{ globalInvoice.note }}
                </p>
                <a
                  v-if="globalInvoice.href"
                  :href="globalInvoice.href"
                  class="mt-1 inline-flex min-h-11 items-center gap-1 text-sm font-medium text-ink-gray-8 hover:text-ink-gray-9 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink-blue-link sm:min-h-8"
                  data-testid="hoy-factura-global-abrir"
                >
                  {{ globalInvoice.action }}
                  <span
                    class="lucide-chevron-right size-4"
                    aria-hidden="true"
                  />
                </a>
                <component
                  :is="globalInvoice.attention.href ? 'a' : 'p'"
                  v-if="globalInvoice.attention"
                  :href="globalInvoice.attention.href || undefined"
                  class="mt-1 flex min-h-11 items-center gap-2 text-sm font-medium text-ink-amber-8 hover:text-ink-gray-9 sm:min-h-8"
                  data-testid="hoy-factura-global-revisar"
                >
                  <span
                    class="lucide-triangle-alert size-4 shrink-0"
                    aria-hidden="true"
                  />
                  {{ globalInvoice.attention.label }}
                </component>
              </div>
            </HoySection>
            <!-- 2b · Tratos sin seguimiento (sellers only) -->
            <HoySection
              v-if="data?.seguimiento?.available || data?.seguimiento?.failed"
              id="seguimiento"
              :title="__('Deals without a next step')"
              icon="lucide-calendar-clock"
              :count="followUpCount"
              :more="
                followUpQueue
                  ? { label: __('See all'), to: followUpQueue }
                  : null
              "
              :collapsed="followUpCollapsed"
              :failed="Boolean(data?.seguimiento?.failed)"
              @retry="refresh()"
            >
              <ul :aria-label="__('Deals without a next step')">
                <li v-for="row in followUps" :key="row.name">
                  <RouterLink
                    :to="row.to"
                    class="flex min-h-12 items-center gap-3 px-4 py-1.5 hover:bg-surface-gray-1 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink-blue-link sm:px-5"
                  >
                    <span class="min-w-0 flex-1">
                      <span
                        class="block text-base text-ink-gray-9 [text-wrap:balance]"
                        >{{ row.title }}</span
                      >
                      <span
                        v-if="row.status"
                        class="line-clamp-2 block text-sm text-ink-gray-6"
                        >{{ __(row.status) }}</span
                      >
                    </span>
                    <span class="shrink-0 text-sm text-ink-gray-7">{{
                      __('Schedule', null, 'Hoy')
                    }}</span>
                  </RouterLink>
                </li>
              </ul>
            </HoySection>
            <!-- 2c · Seguimientos vencidos del equipo (managers only) -->
            <HoySection
              v-if="data?.equipo?.available || data?.equipo?.failed"
              id="equipo"
              :title="__('Team follow-ups overdue')"
              icon="lucide-alarm-clock"
              :count="teamCount"
              :more="
                data?.equipo?.available
                  ? { label: __('See all'), to: teamQueue }
                  : null
              "
              :collapsed="teamCollapsed"
              :failed="Boolean(data?.equipo?.failed)"
              @retry="refresh()"
            >
              <ul :aria-label="__('Team follow-ups overdue')">
                <li v-for="row in teamRows" :key="row.owner || '-'">
                  <RouterLink
                    :to="row.to"
                    class="flex min-h-12 items-center gap-3 px-4 py-1.5 hover:bg-surface-gray-1 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink-blue-link sm:px-5"
                  >
                    <span
                      class="min-w-0 flex-1 text-base text-ink-gray-9 [text-wrap:balance]"
                      >{{ row.owner ? row.name : __('No owner') }}</span
                    >
                    <span
                      class="shrink-0 rounded-full bg-surface-red-1 px-2 py-0.5 text-sm font-medium text-ink-red-7"
                      >{{ row.count }}</span
                    >
                  </RouterLink>
                </li>
              </ul>
            </HoySection>
            <!-- 2d · Hoy llegó: what came in since yesterday and what waits for a tap -->
            <HoyLlego
              ref="llego"
              :initial="data?.llego"
              :pending="!data && loading"
              @changed="sectionChanged"
            />
            <!-- 2e · Hecho solo: what the owner's rules did alone, with Deshacer -->
            <HoyHechoSolo
              ref="hechoSolo"
              :initial="data?.hecho_solo"
              :pending="!data && loading"
              @changed="sectionChanged"
            />
          </div>

          <!-- 3 · Continuar -->
          <HoySection
            id="continuar"
            class="order-3"
            :title="__('Continue')"
            icon="lucide-history"
            :skeleton="skeleton || continuarWaiting"
            :skeleton-rows="2"
            :collapsed="continuarCollapsed"
            :failed="Boolean(continuar?.failed)"
            @retry="refresh()"
          >
            <div class="pb-1">
              <template v-for="(card, index) in cards" :key="card.key">
                <!-- A source with documents: one header row (its icon, its
                   name, the figure in one right-hand column) that opens its
                   rows in place; with two or more each starts folded, and an
                   open one sits on one step of tone. The way to the whole list
                   sits beside the toggle, never inside. A source with a count
                   and no documents is the same row, and the row is its link. -->
                <div
                  v-if="card.rows.length || card.count"
                  :data-hoy-grupo="card.key"
                  :data-hoy-plegado="
                    card.rows.length && !openCards.has(card.key)
                      ? ''
                      : undefined
                  "
                  class="transition-colors motion-reduce:transition-none"
                  :class="
                    openCards.has(card.key)
                      ? 'overflow-hidden bg-surface-gray-1 sm:rounded-7'
                      : ''
                  "
                >
                  <div
                    class="relative flex min-h-14 items-center gap-3 py-2 pl-4 pr-2 sm:pr-3"
                  >
                    <button
                      v-if="card.rows.length"
                      type="button"
                      class="state-layer absolute inset-0 size-full"
                      :aria-expanded="openCards.has(card.key)"
                      :aria-controls="`hoy-grupo-${index}`"
                      :aria-labelledby="`hoy-grupo-${index}-nombre hoy-grupo-${index}-cifra`"
                      :aria-describedby="
                        card.note ? `hoy-grupo-${index}-nota` : undefined
                      "
                      data-hoy-plegar
                      @click="toggleCard(card)"
                    />
                    <RouterLink
                      v-else-if="card.to"
                      :to="card.to"
                      class="state-layer absolute inset-0 size-full"
                      :aria-labelledby="`hoy-grupo-${index}-nombre hoy-grupo-${index}-cifra`"
                      :aria-describedby="
                        card.note ? `hoy-grupo-${index}-nota` : undefined
                      "
                      data-hoy-abrir
                    />
                    <a
                      v-else-if="card.href"
                      :href="card.href"
                      class="state-layer absolute inset-0 size-full"
                      :aria-labelledby="`hoy-grupo-${index}-nombre hoy-grupo-${index}-cifra`"
                      :aria-describedby="
                        card.note ? `hoy-grupo-${index}-nota` : undefined
                      "
                      data-hoy-abrir
                    />
                    <button
                      v-else-if="card.hoja"
                      type="button"
                      class="state-layer absolute inset-0 size-full"
                      :aria-labelledby="`hoy-grupo-${index}-nombre hoy-grupo-${index}-cifra`"
                      :aria-describedby="
                        card.note ? `hoy-grupo-${index}-nota` : undefined
                      "
                      data-hoy-abrir
                      @click="openHoja(card.hoja)"
                    />
                    <span
                      class="pointer-events-none relative -my-1 flex size-10 flex-none items-center justify-center rounded-full bg-surface-gray-4 text-ink-gray-7"
                      aria-hidden="true"
                    >
                      <span :class="[card.icon, 'size-5']" />
                    </span>
                    <span
                      class="pointer-events-none relative flex min-w-0 flex-1 flex-col"
                      aria-hidden="true"
                    >
                      <span class="flex items-baseline gap-3">
                        <!-- The chevron rides on the name's last word, so a
                             name that wraps at 305 px is never cut and the
                             chevron never sits alone on a line. -->
                        <span
                          :id="`hoy-grupo-${index}-nombre`"
                          class="min-w-0 flex-1 break-words text-md font-semibold leading-snug text-ink-gray-9"
                          >{{ nameParts(card.title)[0]
                          }}<span class="whitespace-nowrap"
                            >{{ nameParts(card.title)[1]
                            }}<span
                              v-if="card.rows.length"
                              :class="[
                                'lucide-chevron-down ml-1 inline-block size-4 align-middle text-ink-gray-6 transition-transform motion-reduce:transition-none',
                                openCards.has(card.key) ? 'rotate-180' : '',
                              ]" /></span
                        ></span>
                        <span
                          :id="`hoy-grupo-${index}-cifra`"
                          class="num w-12 flex-none text-right text-lg font-semibold leading-snug text-ink-gray-9"
                          data-hoy-cifra
                          >{{ card.count }}</span
                        >
                      </span>
                      <span
                        v-if="card.note"
                        :id="`hoy-grupo-${index}-nota`"
                        class="line-clamp-2 break-words text-sm leading-snug text-ink-gray-6"
                        data-hoy-nota
                        >{{ card.note }}</span
                      >
                    </span>
                    <template v-if="card.rows.length">
                      <RouterLink
                        v-if="card.to && card.action"
                        :to="card.to"
                        :class="GROUP_LINK"
                        :aria-label="`${card.action}: ${card.title}`"
                        :title="card.action"
                        data-hoy-ver-todos
                        ><span
                          class="lucide-chevron-right size-5"
                          aria-hidden="true"
                      /></RouterLink>
                      <a
                        v-else-if="card.href && card.action"
                        :href="card.href"
                        :class="GROUP_LINK"
                        :aria-label="`${card.action}: ${card.title}`"
                        :title="card.action"
                        data-hoy-ver-todos
                        ><span
                          class="lucide-chevron-right size-5"
                          aria-hidden="true"
                      /></a>
                      <button
                        v-else-if="card.hoja && card.action"
                        type="button"
                        :class="GROUP_LINK"
                        :aria-label="`${card.action}: ${card.title}`"
                        :title="card.action"
                        data-hoy-ver-todos
                        @click="openHoja(card.hoja)"
                      >
                        <span
                          class="lucide-chevron-right size-5"
                          aria-hidden="true"
                        />
                      </button>
                      <span
                        v-else
                        class="size-11 flex-none"
                        aria-hidden="true"
                      />
                    </template>
                    <!-- the row itself goes to the list: the same «›», in the same column -->
                    <span
                      v-else
                      class="pointer-events-none relative flex size-11 flex-none items-center justify-center text-ink-gray-7"
                      aria-hidden="true"
                    >
                      <span
                        v-if="card.to || card.href || card.hoja"
                        class="lucide-chevron-right size-5"
                      />
                    </span>
                  </div>
                  <ExpandTransition>
                    <div
                      v-if="openCards.has(card.key)"
                      :id="`hoy-grupo-${index}`"
                      class="pb-1"
                    >
                      <!-- A row with the provider's action: the row opens its record
                         and the action sits beside it (never inside the link). -->
                      <div
                        v-for="row in card.rows"
                        :key="card.key + row.key"
                        class="flex items-center"
                      >
                        <div class="min-w-0 flex-1">
                          <ListRow
                            :title="row.title"
                            :subtitle="rowSubtitle(card, row)"
                            :meta="rowReference(card, row)"
                            :subtitle-lines="2"
                            :icon="row.icon || card.icon"
                            :to="row.to"
                            :href="row.href"
                            v-on="
                              row.hoja
                                ? { click: () => openHoja(row.hoja) }
                                : {}
                            "
                          />
                        </div>
                        <template v-if="card.source?.action">
                          <Button
                            v-if="choicesFor(card, row)"
                            variant="subtle"
                            class="mr-4 min-h-11 shrink-0 sm:mr-5"
                            :label="row.actionLabel || card.source.action.label"
                            :disabled="!choicesFor(card, row).length"
                            @click="openAssign(card, row)"
                          />
                          <Button
                            v-else
                            variant="subtle"
                            class="min-h-11 shrink-0"
                            :class="
                              card.source.action.later ? 'mr-1' : 'mr-4 sm:mr-5'
                            "
                            :label="row.actionLabel || card.source.action.label"
                            :loading="busy.has(card.key + row.key)"
                            data-hoy-row-action
                            @click="sourceAction(card, row)"
                          />
                          <!-- the provider's second action (the round's «Mañana»): one tap puts it off -->
                          <button
                            v-if="card.source.action.later"
                            type="button"
                            class="press state-layer mr-3 flex size-11 shrink-0 items-center justify-center rounded-full text-ink-gray-7 sm:mr-4"
                            :aria-label="card.source.action.later.label"
                            :title="card.source.action.later.label"
                            :disabled="busy.has(card.key + row.key)"
                            data-hoy-row-later
                            @click="sourceLater(card, row)"
                          >
                            <span
                              class="lucide-alarm-clock size-5"
                              aria-hidden="true"
                            />
                          </button>
                        </template>
                      </div>
                    </div>
                  </ExpandTransition>
                </div>
                <!-- A card with no count and no documents: one row that opens its app. -->
                <ListRow
                  v-else
                  :title="card.title"
                  :subtitle="card.detail"
                  :subtitle-lines="2"
                  :icon="card.icon"
                  :to="card.to"
                  :href="card.to ? '' : card.href"
                  v-on="card.hoja ? { click: () => openHoja(card.hoja) } : {}"
                />
              </template>
            </div>
            <!-- The technician (or other choice) picker for a source action: a sheet, not a select. -->
            <BottomSheet
              v-model:open="assignOpen"
              :title="assignment?.row?.title || ''"
              :subtitle="assignField"
              flush
            >
              <ul class="px-2 pb-3" :aria-label="assignField">
                <li v-for="choice in assignChoices" :key="choice.value">
                  <button
                    type="button"
                    class="flex min-h-12 w-full items-center rounded-7 px-4 text-left text-base hover:bg-surface-gray-1"
                    @click="pickAssign(choice.value)"
                  >
                    {{ choice.label || choice.value }}
                  </button>
                </li>
              </ul>
              <p
                v-if="!assignChoices.length"
                class="px-4 pb-4 text-sm text-ink-gray-6"
              >
                {{ __('No one to assign yet.') }}
              </p>
            </BottomSheet>
          </HoySection>
        </div>

        <div class="hoy-col-side contents min-w-0 gap-2">
          <!-- 2 · Agenda de hoy -->
          <HoySection
            v-if="!dayEmpty"
            id="agenda"
            :class="agendaCollapsed ? 'hoy-agenda-empty' : 'order-2'"
            :title="__('Today’s agenda')"
            icon="lucide-calendar-days"
            :count="plan.total ? String(plan.total) : ''"
            :more="
              agenda?.available
                ? {
                    label: __('Open Agenda'),
                    to: eventLink(null, today, agenda?.sources),
                  }
                : null
            "
            :skeleton="skeleton || Boolean(agenda?.held)"
            :skeleton-rows="4"
            :collapsed="agendaCollapsed"
            :failed="Boolean(agenda?.failed)"
            @retry="refresh()"
          >
            <p
              v-if="plan.earlier"
              class="px-4 pb-1 text-sm text-ink-gray-6 sm:px-5"
            >
              {{
                plan.earlier === 1
                  ? __('1 earlier today')
                  : __('{0} earlier today', [plan.earlier])
              }}
            </p>
            <ul :aria-label="__('Today’s agenda')">
              <li v-for="event in plan.rows" :key="event.source + event.id">
                <RouterLink
                  :to="eventLink(event, today, agenda?.sources)"
                  data-key-row
                  class="flex min-h-12 items-center gap-3 px-4 py-1.5 hover:bg-surface-gray-1 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink-blue-link sm:px-5"
                >
                  <span
                    class="w-20 shrink-0 whitespace-nowrap text-sm tabular-nums text-ink-gray-7"
                  >
                    {{
                      event.allDay
                        ? __('All day')
                        : timeText(event.start, timeZone, locale)
                    }}
                  </span>
                  <span class="min-w-0 flex-1">
                    <span
                      class="block text-base text-ink-gray-9 [text-wrap:balance]"
                      >{{ event.title }}</span
                    >
                    <span
                      v-if="eventMeta(event)"
                      class="line-clamp-2 block text-sm text-ink-gray-6"
                      >{{ eventMeta(event) }}</span
                    >
                  </span>
                  <StatusChip
                    v-if="event.state === 'now' || event.state === 'next'"
                    class="shrink-0"
                    :label="event.state === 'now' ? __('Now') : __('Next')"
                    :tone="event.state === 'now' ? 'success' : 'info'"
                  />
                </RouterLink>
              </li>
            </ul>
            <p
              v-for="item in agenda?.problems || []"
              :key="item.source"
              role="status"
              class="px-4 py-1 text-sm text-ink-gray-6 sm:px-5"
            >
              {{ item.message }}
            </p>
          </HoySection>

          <!-- 4 · Avisos que piden acción -->
          <HoySection
            id="avisos"
            class="order-4"
            :title="__('Avisos that need you')"
            icon="lucide-bell"
            :count="avisosShown.total ? String(avisosShown.total) : ''"
            :more="
              avisos?.available ? { label: __('See all'), to: '/avisos' } : null
            "
            :skeleton="skeleton"
            :skeleton-rows="2"
            :collapsed="avisosCollapsed"
            :failed="Boolean(avisos?.failed)"
            @retry="refresh()"
          >
            <AvisosList
              :groups="avisosShown.groups"
              :label="__('Avisos that need you')"
              compact
              @open="openAviso"
              @warm="avisoActions.warm"
              @read="readAviso"
              @mute="muteAviso"
            />
            <p
              v-if="avisoActions.status.value"
              role="status"
              class="mx-4 mt-1 flex items-center gap-2 text-sm text-ink-gray-7 sm:mx-5"
            >
              <span class="flex-1">{{ avisoActions.status.value.text }}</span>
              <Button
                v-if="avisoActions.status.value.undo"
                variant="ghost"
                :label="__('Undo')"
                @click="undoAviso"
              />
            </p>
          </HoySection>

          <!-- 5 · Accesos: tiles of tone, «Resumen de ayer» and «Entregar turno» first -->
          <HoySection
            id="accesos"
            class="order-5"
            :title="__('Shortcuts')"
            icon="lucide-zap"
            :skeleton="!shellBoot"
            :skeleton-rows="1"
            :collapsed="
              shortcuts.length ||
              data?.resumen?.available ||
              data?.turno?.available
                ? ''
                : __('No quick actions for your puesto yet.')
            "
          >
            <div
              class="hoy-shortcuts grid grid-cols-2 gap-2 px-4 pb-2 pt-1 sm:grid-cols-3 sm:px-5"
            >
              <button
                v-if="data?.resumen?.available"
                type="button"
                :class="TILE"
                data-testid="hoy-ver-resumen"
                @click="openMorning"
              >
                <span
                  class="lucide-clipboard-list size-4 shrink-0 text-ink-gray-6"
                  aria-hidden="true"
                />
                <span class="line-clamp-2 min-w-0 [text-wrap:balance]">{{
                  __('Yesterday’s summary')
                }}</span>
              </button>
              <button
                v-if="data?.turno?.available"
                type="button"
                :class="TILE"
                data-testid="hoy-entregar-turno"
                @click="handoverOpen = true"
              >
                <span
                  class="lucide-arrow-right-left size-4 shrink-0 text-ink-gray-6"
                  aria-hidden="true"
                />
                <span class="flex min-w-0 flex-col">
                  <span class="line-clamp-2 [text-wrap:balance]">{{
                    __('Hand over the shift')
                  }}</span>
                  <span
                    v-if="lastHandoverText"
                    class="line-clamp-2 break-words font-normal text-ink-gray-6 [text-wrap:balance]"
                    data-testid="hoy-turno-ultima"
                    >{{ lastHandoverText }}</span
                  >
                </span>
              </button>
              <RouterLink
                v-for="item in shortcuts"
                :key="item.key"
                :to="item.to"
                :class="TILE"
              >
                <span
                  :class="item.icon"
                  class="size-4 shrink-0 text-ink-gray-6"
                  aria-hidden="true"
                />
                <span class="line-clamp-2 min-w-0 [text-wrap:balance]">{{
                  item.label
                }}</span>
              </RouterLink>
            </div>
          </HoySection>
        </div>
      </div>
      <!-- «Abrir Muelle en» lives in Más › Configuración (SHELL-S1.2), not on a work screen. -->
    </div>
    <!-- «Primeros pasos» sheets (abordo): ?paso=<key> or a row opens one in place. -->
    <NegocioSheet
      v-if="hojasMounted.has('negocio')"
      :open="hoja === 'negocio'"
      @close="closeHoja"
      @saved="afterHoja(__('Details saved', null, 'Primeros pasos'))"
    />
    <ProductoSheet
      v-if="hojasMounted.has('producto')"
      :open="hoja === 'producto'"
      @close="closeHoja"
      @saved="afterHoja(__('Product saved', null, 'Primeros pasos'))"
    />
    <InvitarSheet
      v-if="hojasMounted.has('invitar')"
      :open="hoja === 'invitar'"
      @close="closeHoja"
      @invited="refresh({ quiet: true })"
      @tecnico="router.push(withReturn('/equipo?alta=tecnico'))"
    />
    <PrimerosPasosSheet
      v-if="hojasMounted.has('todos')"
      :open="hoja === 'todos'"
      :known="onboardingSteps(continuar)"
      @close="closeHoja"
      @hoja="openHoja"
      @changed="sectionChanged"
    />
    <MorningSheet
      v-if="morningMounted"
      :open="morningOpen"
      :time-zone="timeZone"
      @close="morningOpen = false"
    />
    <HandoverSheet
      v-if="handoverOpen || handoverMounted"
      :open="handoverOpen"
      :giving="Boolean(giving)"
      :refused="handoverRefused"
      :last="giving || data?.turno?.last || null"
      @close="closeHandover"
      @give="giveHandover"
      @changed="sectionChanged"
    />
    <CompleteDialog
      v-if="completeMounted"
      v-model="completeOpen"
      :row="selected"
      :today="today"
      :with-next="true"
      @done="afterComplete"
      @reload="refresh()"
    />
    <OutcomeSheet
      v-if="outcomeRow"
      :open="outcomeOpen"
      :row="outcomeRow"
      @close="outcomeOpen = false"
      @done="refresh({ quiet: true })"
    />
  </div>
</template>
<script setup>
import {
  computed,
  defineAsyncComponent,
  getCurrentInstance,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  watch,
} from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { Button, call, toast } from 'frappe-ui'
import HoySection from '@/components/hoy/HoySection.vue'
import HoyTask from '@/components/hoy/HoyTask.vue'
import { listKey, readCachedList } from '@/utils/listCache'
import HoyLlego from '@/components/hoy/HoyLlego.vue'
import HoyHechoSolo from '@/components/hoy/HoyHechoSolo.vue'
import OnboardingHero from '@/components/primeros/OnboardingHero.vue'
import { hoySuggestion } from '@/components/assistant/suggestions'
// The door's answer (the boot asks shell_api.status once, assistantDoor.js)
// decides the suggestion; the assistant itself loads when the worker taps it.
import {
  assistantOn,
  loadAssistant,
} from '@/components/assistant/assistantDoor'
import { useListKeys } from '@/composables/pageKeys'
import AvisosList from '@/components/avisos/AvisosList.vue'
import { isMobile } from '@/composables/breakpoint'
import { pageTitle } from '@/composables/pageTitle'
import {
  BottomSheet,
  ExpandTransition,
  ListRow,
  StatusChip,
} from '@/components/ui'
import { hojaOf } from '@/components/primeros/primerosPasos'
import { currentScope, shellBoot } from '@/composables/muelleShell'
import {
  FRESH_READ_DOCTYPES,
  HANDOVER_IDLE_MS,
  HOY_HOME,
  LIVE_DOCTYPES,
  RESYNC_FRESH_MS,
  SALES_DOCTYPES,
  accesos,
  agendaPlan,
  continuarCards,
  continuarOpen,
  countLabel,
  creditToday,
  globalInvoiceToday,
  createReadGate,
  dayTitle,
  dueRows,
  eventLink,
  followUpQueueLink,
  followUpRows,
  greeting,
  hoyLive,
  hoyPliegue,
  keptHandover,
  loadHoy,
  loadHoyAvisos,
  loadHoyContinuar,
  loadHoyHandover,
  loadHoySales,
  loadHoySummary,
  onboardingHero,
  onboardingSteps,
  runSourceAction,
  runSourceLater,
  salesToday,
  scanDrafts,
  teamOverdueRows,
  timeText,
  trialCard,
  withReturn,
} from '@/composables/useHoy'
import { usePullRefresh } from '@/composables/usePullRefresh'
import {
  avisoWrites,
  avisosVersion,
  countedBack,
  startAvisosLive,
  useAvisosActions,
  withGroup,
} from '@/composables/useAvisos'
import { rowKey } from '@/composables/usePendientes'
import { useAsignar, useOwnEcho, useParaAhora } from '@/composables/useHoyTaps'
import { errorText, httpStatus } from '@/utils/errorText'
import {
  readCachedHoy,
  readCachedSummary,
  writeCachedHoy,
  writeCachedSummary,
} from '@/utils/hoyCache'
import { whenIdle } from '@/utils/idleWarm'
import { tenantLocale } from '@/utils/tenantFormat'
import { newRequestId, useTapWrites } from '@/composables/useTapWrites'
import { takeCarriedHoy, takeHoyContinuar } from '@/utils/hoyPrefetch'
import { useLiveWatch } from '@/vendor/muelle-shell/live-sync/vue'
import { afterWholeDictionary } from '@/utils/translationsReady'

const route = useRoute()
const router = useRouter()
// Keyboard standard: j/k walk every row of the day (pendientes, agenda,
// continuar, avisos) in reading order and Enter opens it. Hoy has no list
// search, selection or create of its own.
useListKeys({ page: 'hoy', rows: true, open: true })
const socket = getCurrentInstance()?.appContext.config.globalProperties.$socket
const phone = isMobile
const locale = globalThis.window?.lang || undefined

const data = ref(null)
const problem = ref('')
const loading = ref(true)
const skeleton = ref(false)
const slow = ref(false)
const busy = reactive(new Set())
const now = ref(Date.now())
const drafts = ref([])
const completeOpen = ref(false)
const selected = ref(null)
const scroller = ref(null)

const pendientes = computed(() => data.value?.pendientes)
const agenda = computed(() => data.value?.agenda)
const avisos = computed(() => data.value?.avisos)
// The aviso write generation Hoy's answer was read at: an aviso a tap marked
// read stays off until an answer read after its write ended.
const avisosFrom = ref(-1)
const avisosShown = computed(() => {
  const groups = avisos.value?.groups || []
  const shown = groups.filter(
    (g) => !avisoWrites.isHidden(g.key, avisosFrom.value),
  )
  const total = (avisos.value?.total || 0) - (groups.length - shown.length)
  return { groups: shown, total: Math.max(0, total) }
})
const today = computed(() => data.value?.today || '')
const timeZone = computed(
  () => data.value?.time_zone || globalThis.window?.timezone?.system,
)

const hello = computed(() => {
  const name = String(
    data.value?.full_name || shellBoot.value?.user?.full_name || '',
  ).split(' ')[0]
  const words = greeting(new Date(now.value), timeZone.value)
  return name ? `${words}, ${name}` : words
})
const dateLine = computed(() => dayTitle(today.value, locale) || '')
watch(
  [phone, hello],
  ([isPhone, words]) => (pageTitle.value = isPhone ? words : ''),
  { immediate: true },
)
onBeforeUnmount(() => (pageTitle.value = ''))

const tasks = computed(() => dueRows(pendientes.value))
const dueCount = computed(() => {
  const section = pendientes.value
  if (!section?.available) return ''
  const overdue = section.overdue?.count?.value || 0
  const due = section.today?.count?.value || 0
  const capped = section.overdue?.count?.capped || section.today?.count?.capped
  return overdue + due ? `${overdue + due}${capped ? '+' : ''}` : ''
})
const plan = computed(() =>
  agenda.value?.available
    ? agendaPlan(agenda.value.events, now.value)
    : { rows: [], earlier: 0, total: 0 },
)
// «Continuar» has its own read: until it lands the day keeps the one on screen,
// and with none a skeleton holds its place.
const early = ref(null)
const continuar = computed(
  () => early.value?.continuar ?? data.value?.continuar,
)
const continuarWaiting = computed(
  () => Boolean(data.value) && continuar.value === undefined,
)
// Hoy's taps (useHoyTaps) answer on screen and their writes queue; the live
// echo of the page's own write reads nothing.
const echo = useOwnEcho()
// «Continuar»'s own writes (a provider's «Asignar»): that provider alone is
// read again after a run; a pick for the worker reads the whole section.
const asignar = useAsignar({
  section: continuar,
  paint: patchContinuar,
  readSection: () => fetchContinuar(continuarSequence, true),
  me: () => data.value?.user || shellBoot.value?.user?.name || '',
  echo,
})
const shownContinuar = asignar.shown
const cards = computed(() =>
  shownContinuar.value?.available
    ? continuarCards(shownContinuar.value, {
        drafts: drafts.value,
        timeZone: timeZone.value,
        locale,
      })
    : [],
)
// Which groups show their rows: what this person opened, kept on the device
// per company (utils/pliegue.js), else folded when there are two or more.
const company = computed(() => shellBoot.value?.company || '')
const remembered = ref({ open: {} })
watch(company, (name) => (remembered.value = hoyPliegue.read(name)), {
  immediate: true,
})
const openCards = computed(() =>
  continuarOpen(cards.value, remembered.value.open),
)
// A group's name and its last word apart: the last word and the chevron wrap
// together.
function nameParts(title) {
  const text = String(title || '')
  const tail = text.match(/\S*$/)[0]
  return [text.slice(0, text.length - tail.length), tail]
}
function toggleCard(card) {
  remembered.value = hoyPliegue.write(company.value, {
    open: { [card.key]: !openCards.value.has(card.key) },
  })
}
const trial = computed(() =>
  continuar.value?.available ? trialCard(continuar.value) : null,
)
function openTrial() {
  if (trial.value?.to) router.push(trial.value.to)
  else if (trial.value?.href) window.location.assign(trial.value.href)
}
const followUps = computed(() => followUpRows(data.value?.seguimiento))
const followUpQueue = computed(() => followUpQueueLink(data.value?.seguimiento))
const followUpCount = computed(() => {
  const count = data.value?.seguimiento?.count
  return count?.value ? countLabel(count) : ''
})
const followUpCollapsed = computed(() => {
  const section = data.value?.seguimiento
  if (!section?.available) return ''
  return followUps.value.length
    ? ''
    : __('Every open deal of yours has a next step.')
})
const ventasSection = computed(() => early.value?.ventas ?? data.value?.ventas)
const creditoSection = computed(
  () => early.value?.credito ?? data.value?.credito,
)
const sales = computed(() => salesToday(ventasSection.value))
const credit = computed(() => creditToday(creditoSection.value))
const globalSection = computed(() => data.value?.factura_global)
const globalInvoice = computed(() =>
  globalInvoiceToday(globalSection.value, locale),
)
const teamRows = computed(() => teamOverdueRows(data.value?.equipo))
const teamQueue = withReturn('/deals?follow_up=overdue')
const teamCount = computed(() => {
  const count = data.value?.equipo?.count
  return count?.value ? countLabel(count) : ''
})
const teamCollapsed = computed(() =>
  data.value?.equipo?.available && !teamRows.value.length
    ? __('No follow-up of your team is overdue.')
    : '',
)
const overdueCount = computed(
  () =>
    Number(pendientes.value?.overdue?.count?.value) ||
    pendientes.value?.overdue?.rows?.length ||
    0,
)
const onboarding = computed(() => onboardingHero(continuar.value))
const showOnboardingHero = computed(
  () => Boolean(onboarding.value) && overdueCount.value === 0,
)
// Para ahora and Agenda both empty and both loaded: one «Al día» line instead,
// unless the Day-0 onboarding hero leads the screen.
const dayEmpty = computed(
  () =>
    Boolean(data.value) &&
    pendientes.value?.available === true &&
    agenda.value?.available === true &&
    !pendientes.value?.failed &&
    !agenda.value?.failed &&
    !pendientes.value?.held &&
    !agenda.value?.held &&
    !tasks.value.length &&
    !plan.value.rows.length,
)
const allClear = computed(() => dayEmpty.value && !showOnboardingHero.value)
const shortcuts = computed(() => accesos(shellBoot.value))

const hint = computed(() =>
  assistantOn.value && data.value ? hoySuggestion(data.value) : null,
)
function askMuelle() {
  const prompt = hint.value?.prompt
  if (!prompt) return
  loadAssistant().then((m) => m.openAssistant({ text: prompt, send: true }))
}

// «Completar» and its form widgets (about a third of this page's closure)
// load on the first tap that needs them, not with the page; on a cold load,
// once the whole dictionary is in (its words are not in the first part).
// The tile loads on its own: where this device's copy of the deck says it will
// show, its place is kept, so nothing moves when it does.
const alDiaRoom = ref(
  (readCachedList(listKey('al-dia', 'cartas'))?.total || 0) > 0,
)
const HoyAlDia = defineAsyncComponent(
  () => import('@/components/hoy/HoyAlDia.vue'),
)
const CompleteDialog = defineAsyncComponent(
  afterWholeDictionary(
    () => import('@/components/pendientes/CompleteDialog.vue'),
  ),
)
const completeMounted = ref(false)

// «Resultado» on a follow-up: loads on its first tap, not with the page.
const OutcomeSheet = defineAsyncComponent(
  afterWholeDictionary(() => import('@/components/hoy/OutcomeSheet.vue')),
)
const outcomeRow = ref(null)
const outcomeOpen = ref(false)
function openOutcome(row) {
  outcomeRow.value = row
  outcomeOpen.value = true
}

// «Resumen de ayer»: loads at idle once the day is on screen (warmSheets), or on
// its first open if that comes first; the morning notice opens it with ?resumen=1.
const loadMorningSheet = afterWholeDictionary(
  () => import('@/components/hoy/MorningSheet.vue'),
)
const MorningSheet = defineAsyncComponent(loadMorningSheet)
const morningOpen = ref(false)
const morningMounted = ref(false)
function openMorning() {
  morningMounted.value = true
  morningOpen.value = true
}
async function followMorning() {
  if (!route.query.resumen) return
  const query = { ...route.query }
  delete query.resumen
  // The URL first: the kit closes open sheets on a navigation (sheetHistory).
  await router.replace({ query }).catch(() => {})
  openMorning()
}
watch(() => route.query.resumen, followMorning)
onMounted(followMorning)

// «Entrega de turno»: the sheet loads at idle once the day is on screen
// (warmSheets), or on its first open if that comes first.
const loadHandoverSheet = afterWholeDictionary(
  () => import('@/components/hoy/HandoverSheet.vue'),
)
const HandoverSheet = defineAsyncComponent(loadHandoverSheet)
const handoverOpen = ref(false)
const handoverMounted = ref(false)
watch(handoverOpen, (open) => open && (handoverMounted.value = true))

// Both sheets open filled: once the day is on screen, the browser's next idle
// moment loads and mounts each sheet, closed, and reads what it shows (a read
// the sheet shares if it opens first), so a tap only opens it.
let sheetsWarm = false
function warmSheets() {
  if (sheetsWarm) return
  sheetsWarm = true
  whenIdle(() => {
    const scope = currentScope()
    if (data.value?.resumen?.available) {
      loadMorningSheet().then(
        () => (morningMounted.value = true),
        () => {},
      )
      // The sheet reads behind its copy on every open: Hoy reads the summary
      // only when the device has no copy of yesterday's (the day's first visit).
      if (!readCachedSummary(scope, timeZone.value))
        loadHoySummary((answer) => writeCachedSummary(scope, answer)).catch(
          () => {},
        )
    }
    if (data.value?.turno?.available) {
      loadHandoverSheet().then(
        () => (handoverMounted.value = true),
        () => {},
      )
      const kept = keptHandover(scope)
      if (!kept || Date.now() - kept.at >= HANDOVER_IDLE_MS)
        loadHoyHandover(scope).catch(() => {})
    }
  })
}

// «Entregar turno» and «Enterado» answer at the tap; their writes queue, each
// answer carries the «Turno» section, and nothing else is read.
const turnoWrites = useTapWrites()
let turnoGone = false
onBeforeUnmount(() => (turnoGone = true))
// The handover saved from this page a moment ago, until the server's answer.
const giving = ref(null)
// A refused handover: the sheet opens again with it ({ note, problem }).
const handoverRefused = ref(null)
// A handover sent again as typed after a lost answer goes with its first request id.
let handoverAgain = null
// The handovers this person said «Enterado» to here: off the screen at the tap.
const acknowledged = reactive(new Set())
const turnoProblem = ref('')
const handover = computed(() => {
  const pending = data.value?.turno?.pending
  return pending && !acknowledged.has(pending.name) ? pending : null
})
// A refused «Enterado» keeps its reason on its own notice: a newer one comes without it.
watch(
  () => data.value?.turno?.pending?.name,
  () => (turnoProblem.value = ''),
)
// The handover tile's one meta line: when the last one was given.
const lastHandoverText = computed(() => {
  const when = (giving.value || data.value?.turno?.last)?.when
  return when ? __('Last: {0}', [when], 'Handover') : ''
})
function patchTurno(turno) {
  if (!data.value || !turno) return
  data.value = { ...data.value, turno }
  keepDay()
}
/** «HH:MM» now in the shop's time zone, as the server writes a handover's time. */
function clockNow() {
  try {
    const parts = new Intl.DateTimeFormat(tenantLocale(), {
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
      numberingSystem: 'latn',
      timeZone: timeZone.value || undefined,
    }).formatToParts(new Date())
    const part = (type) => parts.find((p) => p.type === type)?.value || ''
    return `${part('hour')}:${part('minute')}`
  } catch {
    return ''
  }
}
// Only a lost answer may have saved: no answer at all, or the server's own fault.
const answerLost = (error) => {
  const status = httpStatus(error)
  return !status || status >= 500
}
/** A write that lost its answer goes once more, the same request: the server tells whether it was kept. */
async function sendTurno(method, args) {
  try {
    return await call(method, args)
  } catch (error) {
    if (!answerLost(error)) throw error
    return call(method, args)
  }
}
function closeHandover() {
  handoverOpen.value = false
  handoverRefused.value = null
}
function giveHandover(note) {
  const same = handoverAgain?.note === note ? handoverAgain : null
  handoverAgain = null
  const request_id = same?.request_id || newRequestId()
  giving.value = {
    by: data.value?.user || '',
    by_name: data.value?.full_name || shellBoot.value?.user?.full_name || '',
    when: __('today at {0}', [clockNow()]),
  }
  closeHandover()
  return turnoWrites.run(
    async () => {
      try {
        const answer = await sendTurno('crm.api.handover.hand_over', {
          note,
          request_id,
        })
        // The live echo of the note this page wrote reads nothing.
        echo.begin(answer?.last?.name)
        echo.end(answer?.last?.name)
        patchTurno(
          answer?.turno ||
            (answer?.last && { ...data.value?.turno, last: answer.last }),
        )
        toast.success(answer?.message || __('Saved.'))
      } catch (error) {
        if (answerLost(error)) handoverAgain = { note, request_id }
        const problem = errorText(
          error,
          __('The handover was not saved. Try again.'),
        )
        if (turnoGone) return toast.error(problem)
        handoverRefused.value = { note, problem }
        handoverOpen.value = true
      } finally {
        giving.value = null
      }
    },
    { settle: false },
  )
}
function acknowledgeHandover() {
  const name = handover.value?.name
  if (!name) return
  acknowledged.add(name)
  turnoProblem.value = ''
  return turnoWrites.run(
    async () => {
      try {
        const answer = await sendTurno('crm.api.handover.acknowledge', {
          name,
        })
        patchTurno(answer?.turno)
      } catch (error) {
        // A handover that no longer exists has nothing left to see.
        if (httpStatus(error) === 404) return
        acknowledged.delete(name)
        turnoProblem.value = errorText(
          error,
          __('Could not mark it as seen. Try again.'),
        )
      }
    },
    { settle: false },
  )
}

// «Primeros pasos»: the owner's first-hour steps finish here instead of the
// Desk wizard. Each sheet loads on its first open; /crm/hoy?paso=… opens one
// on the first screen, so their words are in the dictionary's first part
// (scripts/translation-keys.mjs FIRST_ROUTE).
const NegocioSheet = defineAsyncComponent(
  () => import('@/components/primeros/NegocioSheet.vue'),
)
const ProductoSheet = defineAsyncComponent(
  () => import('@/components/primeros/ProductoSheet.vue'),
)
const InvitarSheet = defineAsyncComponent(
  () => import('@/components/primeros/InvitarSheet.vue'),
)
const PrimerosPasosSheet = defineAsyncComponent(
  () => import('@/components/primeros/PrimerosPasosSheet.vue'),
)
const hoja = ref('')
const hojasMounted = reactive(new Set())
function openHoja(key) {
  if (!hojaOf(key)) return
  hojasMounted.add(key)
  hoja.value = key
}
function closeHoja() {
  hoja.value = ''
}
// Saved: the sheet closes on Hoy and the card re-reads, so the step ticks.
function afterHoja(message) {
  closeHoja()
  toast.success(message)
  refresh({ quiet: true })
}
// A link from elsewhere (the assistant, a notice) opens the sheet and leaves
// the URL clean, so back and a reload do not open it again. The URL is cleaned
// first: the kit closes every open sheet on a navigation (sheetHistory), so a
// sheet opened before the replace would close at once.
async function followHoja() {
  const key = hojaOf(route.query.paso)
  if (!key) return
  const query = { ...route.query }
  for (const name of ['paso', 'return_to', 'return_label']) delete query[name]
  await router.replace({ query }).catch(() => {})
  openHoja(key)
}
watch(() => route.query.paso, followHoja)

const summary = computed(() => {
  if (!data.value) return ''
  const parts = []
  const overdue = pendientes.value?.overdue?.count
  const due = pendientes.value?.today?.count
  const one = (count) => count.value === 1 && !count.capped
  if (overdue?.value)
    parts.push(
      one(overdue)
        ? __('1 overdue pendiente')
        : __('{0} overdue pendientes', [countLabel(overdue)]),
    )
  if (due?.value)
    parts.push(
      one(due) ? __('1 due today') : __('{0} due today', [countLabel(due)]),
    )
  const ahead = plan.value.rows.filter((row) => row.state !== 'allday').length
  if (ahead)
    parts.push(
      ahead === 1 ? __('1 event ahead') : __('{0} events ahead', [ahead]),
    )
  return parts.join(' · ')
})

function unavailable(section, label) {
  if (section?.failed) return __('This section could not load.')
  return section?.reason || __('{0} is not available for your puesto.', [label])
}
const dueCollapsed = computed(() => {
  const section = pendientes.value
  if (!section || section.held) return ''
  if (!section.available) return unavailable(section, 'Pendientes')
  return tasks.value.length
    ? ''
    : __('Nothing overdue or due today. You are up to date.')
})
const agendaCollapsed = computed(() => {
  const section = agenda.value
  if (!section || section.held) return ''
  if (!section.available) return unavailable(section, 'Agenda')
  if (plan.value.rows.length) return ''
  return plan.value.earlier
    ? __('Your agenda for today is done.')
    : __('Nothing on your agenda for today.')
})
const continuarCollapsed = computed(() => {
  const section = continuar.value
  if (!section) return ''
  if (!section.available && !drafts.value.length)
    return section.failed
      ? __('This section could not load.')
      : __('Nothing in progress in other apps.')
  return cards.value.length ? '' : __('Nothing in progress in other apps.')
})
const avisosCollapsed = computed(() => {
  const section = avisos.value
  if (!section) return ''
  if (!section.available) return unavailable(section, 'Avisos')
  return section.groups?.length ? '' : __('No avisos waiting for you.')
})

let sequence = 0
let salesRequest = 0
let continuarRequest = 0
// The day's read that last asked for «Continuar»: a read that leaves it as it
// is (withContinuar: false) never drops the «Continuar» read still on its way.
let continuarSequence = 0
// That read has not started its «Continuar» read yet: a newer read takes it over.
let continuarOwed = false
// The day's reads and the avisos' own, numbered as they start: an answer never
// replaces one from a read that started after it.
let reads = 0
let shownRead = 0
// The refresh whose own answer is on screen: only its day is saved as the copy.
let answered = 0
let avisosLanded = null
const gate = createReadGate()
const CONTINUAR_FAILED = Object.freeze({ available: false, failed: true })
/** `read`: the day's read number; `from`: the aviso write generation it was read at (-1 for the saved copy); `at`: the pendiente and «Continuar» write generations it was read at. */
function showAnswer(answer, read = 0, from = -1, at = null) {
  // A day without «Continuar» (it has its own read) keeps the one on screen.
  const kept = continuar.value
  // A pendiente write still on its way, or ended after this read began: «Para
  // ahora» on screen already shows it, and a read after the run brings the rest.
  const tasksKept =
    at && answer?.pendientes && !actions.writes.isFresh(at.tasks)
      ? pendientes.value
      : null
  early.value = null
  data.value =
    answer && !('continuar' in answer) && kept !== undefined
      ? { ...answer, continuar: kept }
      : answer
  if (answer && 'continuar' in answer)
    asignar.readAt(at ? at.sources : asignar.writes.readFrom())
  if (tasksKept) {
    data.value = { ...data.value, pendientes: tasksKept }
    paraAhora.owe()
  } else if (answer?.pendientes) paraAhora.readAs(answer.pendientes)
  avisosFrom.value = from
  if (data.value && avisosLanded?.read > read) {
    data.value = { ...data.value, avisos: avisosLanded.section }
    avisosFrom.value = avisosLanded.from
  }
  shownRead = read
  problem.value = ''
  drafts.value = scanDrafts(undefined, {
    user: answer?.user || shellBoot.value?.user?.name || '',
  })
}
function fetchEarlySales(forSequence) {
  const mine = ++salesRequest
  loadHoySales()
    .then((answer) => {
      if (mine !== salesRequest || !answer) return
      if (forSequence !== null && forSequence !== sequence) return
      const patch = {}
      if ('ventas' in answer) patch.ventas = answer.ventas
      if ('credito' in answer) patch.credito = answer.credito
      if (!Object.keys(patch).length) return
      if (data.value) {
        data.value = { ...data.value, ...patch }
        if (forSequence === null) writeCachedHoy(currentScope(), data.value)
      } else {
        early.value = { ...early.value, ...patch }
      }
    })
    .catch(() => {
      // Older server without sales_today, or transient error: hoy.page fills it.
    })
}
function patchContinuar(section, from = null) {
  if (from !== null) asignar.readAt(from)
  if (!data.value) {
    early.value = { ...early.value, continuar: section }
    return
  }
  data.value = { ...data.value, continuar: section }
  if (answered === sequence && !section.failed)
    writeCachedHoy(currentScope(), data.value)
}
function fetchContinuar(forSequence, fresh, started = null) {
  const mine = ++continuarRequest
  const from = asignar.writes.readFrom()
  loadHoyContinuar({ fresh, started })
    .then((answer) => {
      if (mine !== continuarRequest || forSequence !== continuarSequence) return
      if (answer?.continuar) patchContinuar(answer.continuar, from)
      else if (continuar.value === undefined) patchContinuar(CONTINUAR_FAILED)
    })
    .catch(() => {
      if (mine !== continuarRequest || forSequence !== continuarSequence) return
      // The «Continuar» on screen stays; with none, its place says it could not load.
      if (continuar.value === undefined) patchContinuar(CONTINUAR_FAILED)
    })
}
/** The day without «Continuar»: for a read that leaves the one on screen as it is. */
function withoutContinuar(answer) {
  if (!answer || !('continuar' in answer)) return answer
  const day = { ...answer }
  delete day.continuar
  return day
}
/** `withContinuar: false` leaves «Continuar» as it is, and its read still on the way (the read after a pendiente's own write), even when the day carries the server's kept copy. */
async function refresh({
  quiet = false,
  fresh = true,
  withContinuar = true,
} = {}) {
  const request = ++sequence
  const ownsContinuar = withContinuar || continuarOwed
  const own = (answer) => (ownsContinuar ? answer : withoutContinuar(answer))
  if (ownsContinuar) {
    continuarSequence = request
    continuarOwed = true
  }
  const read = ++reads
  lastReadAt = Date.now()
  gate.start()
  loading.value = true
  if (!quiet) problem.value = ''
  const avisosAt = avisoWrites.readFrom()
  const writesAt = {
    tasks: actions.writes.readFrom(),
    sources: asignar.writes.readFrom(),
  }
  // «Continuar» started in <head> on a first load: taken now, used if the day lacks it.
  const headContinuar = takeHoyContinuar()
  // The day the page's HTML carried paints at once, without a read.
  let answer = fresh ? null : own(takeCarriedHoy())
  if (answer) showAnswer(answer, read, avisosAt, writesAt)
  // A return visit paints its last answer at once; the read below replaces it.
  else if (!data.value && !fresh) {
    const saved = readCachedHoy(currentScope())
    if (saved) showAnswer(saved)
  }
  if (!data.value || data.value.ventas?.held || data.value.credito?.held)
    fetchEarlySales(request)
  // A fresh day never carries «Continuar»: its own fresh read runs beside it.
  if (fresh && ownsContinuar) {
    continuarOwed = false
    fetchContinuar(request, true)
  }
  const skeletonTimer = setTimeout(() => {
    if (request === sequence && !data.value) skeleton.value = true
  }, 150)
  const slowTimer = setTimeout(() => {
    if (request === sequence) slow.value = true
  }, 8000)
  try {
    if (!answer) {
      answer = own(await loadHoy({ fresh }))
      if (request !== sequence) return
      salesRequest++
      showAnswer(answer, read, avisosAt, writesAt)
    }
    answered = request
    writeCachedHoy(currentScope(), data.value)
    warmSheets()
    // The day carries «Continuar» when its copy is kept, or from a doco older than its read.
    if (answer && 'continuar' in answer) {
      continuarRequest++
      continuarOwed = false
    } else if (!fresh && ownsContinuar) {
      continuarOwed = false
      fetchContinuar(request, false, headContinuar)
    }
  } catch (error) {
    if (request !== sequence) return
    const reason =
      error?.messages?.[0] ||
      (navigator.onLine === false
        ? __('You are offline. Reconnect and retry.')
        : __('Check your connection and retry.'))
    if (data.value && !quiet)
      toast.error(__('Hoy could not refresh. {0}', [reason]))
    else if (!data.value) problem.value = reason
    // No «Continuar» read follows a failed day: its place says it could not load.
    if (ownsContinuar) continuarOwed = false
    if (!fresh && ownsContinuar && continuarWaiting.value)
      patchContinuar(CONTINUAR_FAILED)
  } finally {
    clearTimeout(skeletonTimer)
    clearTimeout(slowTimer)
    if (request === sequence) {
      loading.value = false
      skeleton.value = false
      slow.value = false
    }
    if (gate.end()) {
      const owed = owedFresh
      owedFresh = false
      refresh({ quiet: true, fresh: owed })
    }
  }
}

// A section's own write tells the page what changed: `{ section, rows }` puts
// that section's rows on screen as its write answered them; a plain `changed`
// reads the day again.
function sectionChanged(change) {
  const key = change?.section
  const section = key ? data.value?.[key] : null
  if (!section || typeof section !== 'object' || !Array.isArray(change.rows))
    return refresh({ quiet: true })
  data.value = { ...data.value, [key]: { ...section, rows: change.rows } }
  keepDay()
}

// «Hoy llegó» and «Hecho solo» ride on hoy.page() when the server sends them;
// a pull refreshes them through refresh(), or directly on an older server.
const llego = ref(null)
const hechoSolo = ref(null)
const { pull, refreshing } = usePullRefresh(scroller, () => {
  if (data.value?.llego === undefined) llego.value?.load()
  if (data.value?.hecho_solo === undefined) hechoSolo.value?.load()
  return refresh()
})

// Live pushes go through the gate: one read per render (see createReadGate).
// They read the server's copy of Hoy, which the change already dropped; a change
// to a record that does not drop it (FRESH_READ_DOCTYPES) reads fresh.
let owedFresh = false
function liveRefresh(batch, fresh = false) {
  // The echo of this page's own write: its answer and the read after its run show it.
  if (echo.isOwn(batch)) return true
  const change = !batch || batch.reason === 'change'
  if (gate.admit(batch)) refresh({ quiet: true, fresh: fresh && change })
  else if (change && fresh) owedFresh = true
}
useLiveWatch(
  hoyLive(socket),
  LIVE_DOCTYPES.filter((doctype) => !FRESH_READ_DOCTYPES.includes(doctype)),
  (batch) => liveRefresh(batch),
)
useLiveWatch(hoyLive(socket), [...FRESH_READ_DOCTYPES], (batch) =>
  liveRefresh(batch, true),
)

// A ticket anywhere moves «Ventas de hoy»: for whoever sees that card, a sale
// or a cancellation reads Hoy again, at most once per RESYNC_FRESH_MS (a busy
// counter must not turn every ticket into a page read).
let lastReadAt = 0
let salesTimer = null
function salesRefresh(batch) {
  if (batch && batch.reason !== 'change') return // the hub's resyncs reach liveRefresh
  if (!ventasSection.value?.available && !creditoSection.value?.available)
    return
  if (salesTimer) return
  const wait = Math.max(0, lastReadAt + RESYNC_FRESH_MS - Date.now())
  salesTimer = setTimeout(() => {
    salesTimer = null
    lastReadAt = Date.now()
    fetchEarlySales(null)
  }, wait)
}
useLiveWatch(hoyLive(socket), [...SALES_DOCTYPES], salesRefresh)
onBeforeUnmount(() => clearTimeout(salesTimer))

// An avisos change (a notification, a read, coming back to the app) re-reads
// only «Avisos que piden acción»; the hub's resync on return covers the rest of
// the day, at most once per RESYNC_FRESH_MS.
let avisosReading = false
let avisosOwed = false
function refreshAvisos() {
  if (avisosReading) {
    avisosOwed = true
    return
  }
  avisosReading = true
  const read = ++reads
  const from = avisoWrites.readFrom()
  loadHoyAvisos()
    .then((answer) => {
      const section = answer?.avisos
      if (!section || read < shownRead) return
      avisosLanded = { read, from, section }
      if (!data.value) return
      data.value = { ...data.value, avisos: section }
      avisosFrom.value = from
      if (answered === sequence) writeCachedHoy(currentScope(), data.value)
    })
    .catch(() => {
      // The avisos on screen stay until the next change or the day's next read.
    })
    .finally(() => {
      avisosReading = false
      if (avisosOwed) {
        avisosOwed = false
        refreshAvisos()
      }
    })
}
watch(avisosVersion, () => refreshAvisos())

let clock
onMounted(() => {
  startAvisosLive(socket)
  refresh({ fresh: false })
  handleDone()
  followHoja()
  // «Ahora» and «Siguiente» move with the clock.
  clock = setInterval(() => (now.value = Date.now()), 60000)
})
onBeforeUnmount(() => clearInterval(clock))

// A module that finished work started here comes back with ?done=.
function handleDone() {
  if (typeof route.query.done !== 'string') return
  toast.success(__('Saved. Back on Hoy.'))
  const query = { ...route.query }
  delete query.done
  router.replace({ query })
}
watch(() => route.query.done, handleDone)

// «Para ahora» as a tap leaves it (useHoyTaps).
const paraAhora = useParaAhora({
  section: pendientes,
  today,
  keep: keepDay,
  read: () => refresh({ quiet: true, fresh: false, withContinuar: false }),
  echo,
})
const actions = paraAhora.actions
const shownTasks = paraAhora.rows
/** The day as it is now is the copy a return visit paints: written once after a run of taps, never in the tap's frame. */
const KEEP_DAY_MS = 1000
let keepTimer = null
function keepDay() {
  if (keepTimer) return
  keepTimer = setTimeout(() => {
    keepTimer = null
    if (data.value && answered === sequence)
      writeCachedHoy(currentScope(), data.value)
  }, KEEP_DAY_MS)
}

function openComplete(row) {
  selected.value = row
  completeMounted.value = true
  completeOpen.value = true
}
function afterComplete(response) {
  toast.success(
    response?.created
      ? __('Done. Next pendiente scheduled.')
      : __('Pendiente completed'),
  )
  refresh({ quiet: true })
}

function eventMeta(event) {
  // A post (Redes) says where it stands: «Por aprobar», «Programada · a mano».
  if (event.kind === 'social') return event.status || ''
  return [
    event.appointmentType,
    event.practitionerName,
    event.serviceUnitLabel,
    event.location,
  ]
    .filter(Boolean)
    .join(' · ')
}

function choicesFor(card, row) {
  const choices = card.source?.action?.choices
  return choices ? choices[row.group] || [] : null
}
// Repair rows: the device and the job are the title, the repair order number is a
// small trailing reference (people quote it), and the detail line drops it, so it
// leads with the customer name taller puts first.
const REPAIR_SOURCE = 'taller.unassigned_repairs'
// A shortcut tile: tone instead of a border, the icon and the word.
const TILE =
  'state-layer flex min-h-12 items-center gap-2 rounded-7 bg-surface-gray-1 px-3 py-2 text-left text-sm font-medium text-ink-gray-8 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink-blue-link'
// A group's way to its whole list, beside its fold: one 44 px «›», so the
// figures stay in one column whatever the provider calls it.
const GROUP_LINK =
  'press relative flex size-11 flex-none items-center justify-center rounded-full text-ink-gray-7 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink-blue-link'
function rowReference(card, row) {
  return card.key === REPAIR_SOURCE && row.name ? String(row.name) : ''
}
function rowSubtitle(card, row) {
  const prefix = `${row.name} · `
  if (card.key !== REPAIR_SOURCE || !row.detail) return row.detail
  return row.detail.startsWith(prefix)
    ? row.detail.slice(prefix.length)
    : row.detail
}
// «Asignar» opens the choices (technicians) in a sheet; a pick is the action.
const assignment = ref(null)
const assignOpen = ref(false)
const assignChoices = computed(() =>
  assignment.value
    ? choicesFor(assignment.value.card, assignment.value.row) || []
    : [],
)
const assignField = computed(() => {
  const action = assignment.value?.card?.source?.action
  return action ? action.field_label || action.label : ''
})
function openAssign(card, row) {
  assignment.value = { card, row }
  assignOpen.value = true
}
function pickAssign(value) {
  const { card, row } = assignment.value || {}
  assignOpen.value = false
  if (!card || !row) return
  const choice = assignChoices.value.find((option) => option.value === value)
  asignar.pick(card, row, value, choice?.label || value)
}
async function sourceAction(card, row) {
  const key = card.key + row.key
  if (busy.has(key)) return
  busy.add(key)
  try {
    const result = await runSourceAction(card.source, row)
    if (result?.ok === false) toast.error(result.message)
    else toast.success(result?.message || __('Done'))
    refresh({ quiet: true })
  } catch (error) {
    toast.error(
      error?.messages?.[0] || __('That did not go through. Refresh and retry.'),
    )
  } finally {
    busy.delete(key)
  }
}

async function sourceLater(card, row) {
  const key = card.key + row.key
  if (busy.has(key)) return
  busy.add(key)
  try {
    const result = await runSourceLater(card.source, row)
    if (result?.ok === false) toast.error(result.message)
    else toast.success(result?.message || __('Done'))
    refresh({ quiet: true })
  } catch (error) {
    toast.error(
      error?.messages?.[0] || __('That did not go through. Refresh and retry.'),
    )
  } finally {
    busy.delete(key)
  }
}

// A tap answers at once; Hoy reads again with the read after the run of taps
// (avisosVersion), not after each write.
const avisoActions = useAvisosActions(router, {
  returnTo: () => HOY_HOME,
  returnLabel: 'Hoy',
  restore(group) {
    const section = data.value?.avisos
    if (!section?.groups) return
    const back = withGroup(section.groups, group)
    if (back === section.groups) return
    const { total } = countedBack(section, group)
    data.value = { ...data.value, avisos: { ...section, groups: back, total } }
  },
})
async function openAviso(group) {
  await avisoActions.open(group)
}
// Each of these changes the avisos (useAvisos bumps avisosVersion after the
// run of taps), which re-reads their section (refreshAvisos); the rest of the
// day is unchanged.
function readAviso(group) {
  return avisoActions.read(group)
}
async function muteAviso(group, muted) {
  await avisoActions.mute(group, muted)
}
function undoAviso() {
  return avisoActions.undo()
}
</script>
<style scoped>
/* Two columns switch on #muelle-content's own width (container-name: page,
   56rem = 896px), not the viewport's, so a docked assistant or expanded rail
   drops Hoy cleanly to one column instead of crushing «Para ahora». */
.hoy-agenda-empty {
  order: 9999;
}
@container page (min-width: 56rem) {
  .hoy-grid {
    grid-template-columns: minmax(0, 1fr) minmax(0, 24rem);
    align-items: start;
  }
  .hoy-col-main {
    grid-column-start: 1;
    grid-row-start: 1;
    display: flex;
    flex-direction: column;
  }
  .hoy-col-side {
    grid-column-start: 2;
    grid-row-start: 1;
    display: flex;
    flex-direction: column;
  }
  .hoy-agenda-empty {
    order: 2;
  }
  .hoy-shortcuts {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
