<template>
  <div class="agenda-app" :class="{ 'is-phone': phone }">
    <!-- top bar: ☰ · Agenda · Today ‹ › · title ……… settings · view -->
    <header v-if="!phone" class="ag-top">
      <button
        type="button"
        class="ag-iconbtn"
        :aria-label="__('Main menu')"
        :aria-expanded="phone ? drawer : prefs.sidebar"
        @click="phone ? (drawer = true) : (prefs.sidebar = !prefs.sidebar)"
      >
        <span class="lucide-menu h-5 w-5" aria-hidden="true" />
      </button>
      <component
        :is="returnRoute ? RouterLink : 'a'"
        v-if="returnTo"
        v-bind="returnRoute ? { to: returnRoute } : { href: returnTo }"
        class="ag-back"
        ><span class="lucide-arrow-left h-4 w-4" aria-hidden="true" /><span
          class="truncate"
          >{{ __('Back to {0}', [returnLabel]) }}</span
        ></component
      >
      <span v-else-if="!phone" class="ag-brand">
        <span class="ag-brand__icon" aria-hidden="true">{{
          Number(todayDate.slice(8))
        }}</span>
        {{ __('Agenda') }}
      </span>
      <button
        type="button"
        class="ag-today"
        :title="todayLong"
        @click="setDate(todayDate)"
      >
        {{ __('Today') }}
      </button>
      <div class="flex items-center">
        <button
          type="button"
          class="ag-iconbtn"
          :aria-label="__('Previous')"
          @click="go(-1)"
        >
          <span class="lucide-chevron-left h-5 w-5" aria-hidden="true" />
        </button>
        <button
          type="button"
          class="ag-iconbtn"
          :aria-label="__('Next')"
          @click="go(1)"
        >
          <span class="lucide-chevron-right h-5 w-5" aria-hidden="true" />
        </button>
      </div>
      <h1 class="ag-title">{{ rangeTitle }}</h1>
      <span
        v-if="loading && !listSkeleton"
        class="ag-spinner"
        role="status"
        :aria-label="__('Loading')"
      />
      <AgendaSearch
        class="ml-auto"
        :locale="locale"
        :time-zone="timeZone"
        :window="searchRange"
        :color-of="colorOf"
        :fallback-color="calendarColors.Event"
        @pick="openFound"
      />
      <RouterLink
        to="/decidir?ver=agenda"
        class="ag-iconbtn"
        aria-label="Al día"
        title="Al día"
        data-al-dia-puerta
      >
        <span class="lucide-layers h-5 w-5" aria-hidden="true" />
      </RouterLink>
      <!-- citas en línea: book one, and the owner's setup -->
      <button
        v-if="citas.available && citas.canBook"
        type="button"
        class="ag-iconbtn"
        :aria-label="__('New appointment')"
        :title="__('New appointment')"
        @click="openCitaForm()"
      >
        <span class="lucide-calendar-plus h-5 w-5" aria-hidden="true" />
      </button>
      <button
        v-if="citas.available && citas.canSetUp"
        type="button"
        class="ag-iconbtn"
        :aria-label="__('Online appointments settings')"
        :title="__('Online appointments settings')"
        @click="citaSettingsOpen = true"
      >
        <span class="lucide-calendar-cog h-5 w-5" aria-hidden="true" />
      </button>
      <button
        type="button"
        class="ag-iconbtn"
        :aria-label="__('Agenda settings')"
        :title="__('Agenda settings')"
        @click="openSettings('general')"
      >
        <span class="lucide-settings h-5 w-5" aria-hidden="true" />
      </button>
      <div v-if="!phone" class="relative">
        <button
          type="button"
          class="ag-viewbtn"
          :aria-expanded="viewMenu"
          aria-haspopup="menu"
          @click="viewMenu = !viewMenu"
        >
          {{ currentViewLabel }}
          <span class="lucide-chevron-down h-4 w-4" aria-hidden="true" />
        </button>
        <div v-if="viewMenu" class="ag-viewmenu" role="menu">
          <button
            v-for="entry in viewEntries"
            :key="entry.value"
            type="button"
            role="menuitemradio"
            :aria-checked="state.view === entry.value"
            class="ag-viewmenu__item"
            @click="(viewMenu = false), setView(entry.value)"
          >
            <span>{{ entry.label }}</span>
            <kbd>{{ entry.key.toUpperCase() }}</kbd>
          </button>
          <hr class="my-1 border-outline-gray-1" />
          <button
            type="button"
            role="menuitemcheckbox"
            :aria-checked="prefs.showWeekends"
            class="ag-viewmenu__item"
            @click="prefs.showWeekends = !prefs.showWeekends"
          >
            <span class="flex items-center gap-2"
              ><span
                :class="prefs.showWeekends ? 'lucide-check' : ''"
                class="inline-block h-4 w-4"
                aria-hidden="true"
              />{{ __('Show weekends') }}</span
            >
          </button>
          <button
            type="button"
            role="menuitemcheckbox"
            :aria-checked="prefs.showDone"
            class="ag-viewmenu__item"
            @click="prefs.showDone = !prefs.showDone"
          >
            <span class="flex items-center gap-2"
              ><span
                :class="prefs.showDone ? 'lucide-check' : ''"
                class="inline-block h-4 w-4"
                aria-hidden="true"
              />{{ __('Show finished') }}</span
            >
          </button>
        </div>
      </div>
    </header>
    <!-- phone app bar: ☰ · month ▾ ……… bell · today -->
    <header v-else class="ag-ptop">
      <component
        :is="returnRoute ? RouterLink : 'a'"
        v-if="returnTo"
        v-bind="returnRoute ? { to: returnRoute } : { href: returnTo }"
        class="ag-iconbtn"
        :aria-label="__('Back to {0}', [returnLabel])"
        ><span class="lucide-arrow-left h-5 w-5" aria-hidden="true"
      /></component>
      <button
        v-else
        type="button"
        class="ag-iconbtn"
        :aria-label="__('Views and calendars')"
        :title="__('Views and calendars')"
        :aria-expanded="drawer"
        @click="drawer = true"
      >
        <span class="lucide-menu h-6 w-6" aria-hidden="true" />
      </button>
      <button
        type="button"
        class="ag-ptitle"
        :aria-expanded="picker"
        :aria-label="__('Choose a date')"
        @click="picker = !picker"
      >
        <span class="truncate whitespace-nowrap">{{ phoneTitle }}</span>
        <span
          class="lucide-chevron-down ag-ptitle__caret h-5 w-5"
          :class="{ 'is-open': picker }"
          aria-hidden="true"
        />
      </button>
      <span
        v-if="loading && !listSkeleton"
        class="ag-spinner"
        role="status"
        :aria-label="__('Loading')"
      />
      <!-- The shared bell, as in every shell bar (62 unread was missing here). -->
      <div class="ml-auto flex shrink-0 items-center">
        <AvisosBell />
        <button
          type="button"
          class="ag-todaybtn"
          :aria-label="__('Today')"
          :title="todayLong"
          @click="goToday"
        >
          <span class="lucide-calendar h-6 w-6" aria-hidden="true" />
          <span class="ag-todaybtn__num">{{ Number(todayDate.slice(8)) }}</span>
        </button>
      </div>
    </header>
    <AgendaSearch
      v-if="phone"
      dock
      :locale="locale"
      :time-zone="timeZone"
      :window="searchRange"
      :color-of="colorOf"
      :fallback-color="calendarColors.Event"
      @pick="openFound"
    />
    <ExpandTransition>
      <div v-if="phone && picker" class="ag-picker" data-no-swipe>
        <AgendaMonthStrip
          v-if="state.view === 'month'"
          :selected="state.date"
          :today="todayDate"
          :locale="locale"
          @pick="pickMonth"
        />
        <AgendaMiniMonth
          v-else
          class="ag-picker__mini"
          :selected="state.date"
          :today="todayDate"
          :range="sidebarProps.range"
          :busy-dates="busyDates"
          :week-starts-on="firstWeekday"
          :locale="locale"
          @pick="pickDate"
        />
      </div>
    </ExpandTransition>

    <div class="ag-main">
      <aside v-if="!phone && prefs.sidebar" class="ag-sidebar">
        <AgendaSidebar v-bind="sidebarProps" v-on="sidebarHandlers" />
      </aside>

      <section class="ag-view" :aria-busy="loading">
        <div v-if="notices" class="ag-notices">
          <p v-if="zoneNote" class="text-sm text-ink-gray-6">{{ zoneNote }}</p>
          <section
            v-if="capsError || (caps && !caps.enabled)"
            role="alert"
            class="rounded-6 border border-outline-gray-2 p-4"
          >
            <h2 class="text-lg font-semibold text-ink-gray-9">
              {{ __('We could not open the Agenda') }}
            </h2>
            <p class="mt-1 text-base text-ink-gray-7">
              {{ capsError || caps.reason || firstReason }}
            </p>
            <div class="mt-3 flex flex-wrap gap-2">
              <Button
                class="min-h-11"
                variant="solid"
                :label="__('Retry permissions')"
                @click="retryBoot"
              />
              <Button
                class="min-h-11"
                :label="__('Request access')"
                @click="copyAccessRequest"
              />
            </div>
            <p v-if="copied" role="status" class="mt-2 text-sm text-ink-gray-7">
              {{ copied }}
            </p>
          </section>
          <AgendaGuard
            v-for="problem in problems"
            :key="problem.source"
            :constraints="[problem.constraint]"
            :hint="__('Calendar: {0}', [calendarLabel(problem.source)])"
            @action="(id) => problemAction(id)"
            @dismiss="problems = problems.filter((row) => row !== problem)"
          />
          <AgendaGuard
            v-if="moveGuard && !panelOpen"
            :constraints="moveGuard.constraints"
            :busy="busy"
            :hint="moveHint"
            @action="guardAction"
            @dismiss="moveGuard = null"
          />
          <p v-if="slow" role="status" class="text-sm text-ink-gray-6">
            {{ __('This is taking longer than usual.') }}
            <button
              type="button"
              class="min-h-11 underline"
              @click="load({ again: true })"
            >
              {{ __('Try again') }}
            </button>
          </p>
        </div>

        <div ref="calendarRoot" class="ag-canvas" :class="`is-${state.view}`">
          <div :key="state.view" class="ag-viewin">
            <!-- Grids keep their frame while a range loads (no jump when data lands);
                 only the lists show skeleton rows. -->
            <div v-if="listSkeleton" class="space-y-3 p-4" aria-hidden="true">
              <div
                v-for="n in 6"
                :key="n"
                class="h-14 animate-pulse rounded-6 bg-surface-gray-1"
              />
            </div>
            <template v-else-if="timeZone">
              <!-- a day-number tap moves the date and keeps the span: week, 3 and 4 days stay (Marco, 2026-10-21) -->
              <AgendaTimeGrid
                v-if="gridView"
                :dates="gridDates"
                :events="visibleEvents"
                :color-of="colorOf"
                :time-zone="timeZone"
                :locale="locale"
                :hour12="hour12"
                :today="todayDate"
                :now="now"
                :hour-height="hourHeight"
                :scroll-hour="prefs.dayStartHour"
                :can-create="canCreate"
                :create-color="createColor"
                :default-duration="prefs.defaultDuration"
                :draft="draftShown"
                :selected-key="state.event"
                :dim-past="prefs.dimPast"
                :compact="phone"
                @select="select"
                @create="startCreate"
                @move="
                  (event, times) =>
                    event.kind === 'task'
                      ? moveTask(event, wallParts(times.start, timeZone))
                      : doMove(event, times)
                "
                @resize="(event, times) => doMove(event, times)"
                @move-days="moveDays"
                @open-day="(date) => setState({ date })"
              />
              <template v-else-if="state.view === 'month'">
                <AgendaMonthGrid
                  :date="state.date"
                  :events="visibleEvents"
                  :color-of="colorOf"
                  :time-zone="timeZone"
                  :locale="locale"
                  :hour12="hour12"
                  :today="todayDate"
                  :now="now"
                  :week-starts-on="firstWeekday"
                  :show-weekends="prefs.showWeekends"
                  :compact="phone"
                  :can-create="canCreate"
                  :create-color="createColor"
                  :draft="draftShown"
                  :selected-key="state.event"
                  :dim-past="prefs.dimPast"
                  @select="select"
                  @create="startCreate"
                  @create-day="createOnDay"
                  @move-days="moveDays"
                  @pick="setDate"
                  @open-day="(date) => setState({ date, view: 'day' })"
                />
              </template>
              <AgendaSchedule
                v-else-if="phone"
                :events="visibleEvents"
                :range="range"
                :time-zone="timeZone"
                :locale="locale"
                :hour12="hour12"
                :today="todayDate"
                :now="now"
                :selected="state.event"
                :can-create="canCreate"
                :color-of="colorOf"
                :week-starts-on="firstWeekday"
                :full="listDays >= LIST_MAX_DAYS"
                :waiting="loading"
                :read="rangeRead"
                :dim-past="prefs.dimPast"
                @select="select"
                @create="(date) => createOnDay(date)"
                @open-day="(date) => setState({ date, view: 'day' })"
                @more="moreDays"
                @later="laterDays"
                @earlier="earlierDays"
              />
              <AgendaList
                v-else
                class="ag-schedule"
                :events="visibleEvents"
                :range="range"
                :time-zone="timeZone"
                :locale="locale"
                :hour12="hour12"
                :today="todayDate"
                :now="now"
                :selected="state.event"
                :can-create="canCreate"
                :color-of="colorOf"
                @select="select"
                @create="(date) => createOnDay(date)"
              />
            </template>
          </div>
        </div>
      </section>
    </div>

    <!-- phone: «+» (a small menu when tasks can be created too), docked at
         the end of the shell's command bar like every page's create action -->
    <template v-if="canCreate && phone">
      <Transition name="ag-fade">
        <div v-if="fabOpen" class="ag-fabscrim" @click="fabOpen = false" />
      </Transition>
      <Teleport to="#shell-primary-action" :disabled="!primaryDock" defer>
        <div
          class="ag-dial"
          :class="{ 'is-open': fabOpen, 'is-docked': primaryDock }"
        >
          <Transition name="ag-dial">
            <div v-if="fabOpen" class="ag-dial__items" role="menu">
              <button
                v-if="tasksEnabled"
                type="button"
                role="menuitem"
                class="ag-dial__item"
                @click="fabCreate('task')"
              >
                <span class="ag-dial__label">{{ __('Task') }}</span>
                <span class="ag-dial__icon">
                  <span
                    class="lucide-circle-check h-5 w-5"
                    aria-hidden="true"
                  />
                </span>
              </button>
              <button
                type="button"
                role="menuitem"
                class="ag-dial__item"
                @click="fabCreate('event')"
              >
                <span class="ag-dial__label">{{ __('Event') }}</span>
                <span class="ag-dial__icon">
                  <span
                    class="lucide-calendar-plus h-5 w-5"
                    aria-hidden="true"
                  />
                </span>
              </button>
            </div>
          </Transition>
          <button
            type="button"
            class="ag-fab"
            :class="{ 'is-open': fabOpen }"
            :aria-label="fabOpen ? __('Close') : __('New event')"
            :aria-expanded="tasksEnabled ? fabOpen : undefined"
            @click="fabPress"
          >
            <span class="lucide-plus h-7 w-7" aria-hidden="true" />
          </button>
        </div>
      </Teleport>
    </template>

    <!-- phone: the menu drawer (views, refresh, calendars, settings) -->
    <Teleport to="body">
      <Transition name="ag-drawer" :duration="240">
        <div
          v-if="phone && drawer"
          class="ag-drawer"
          @click.self="drawer = false"
        >
          <div
            ref="drawerPanel"
            class="ag-drawer__panel ag-vars"
            role="dialog"
            :aria-label="__('Views and calendars')"
            @touchstart.passive="drawerStart"
            @touchmove.passive="drawerMove"
            @touchend="drawerEnd"
            @touchcancel="drawerEnd"
          >
            <div class="ag-drawer__brand">
              <span class="ag-drawer__logo" aria-hidden="true">{{
                Number(todayDate.slice(8))
              }}</span>
              {{ __('Agenda') }}
            </div>
            <nav class="ag-drawer__views" :aria-label="__('View')">
              <button
                v-for="entry in phoneViews"
                :key="entry.value"
                type="button"
                class="ag-drawer__item"
                :aria-current="state.view === entry.value ? 'page' : undefined"
                @click="pickPhoneView(entry.value)"
              >
                <span :class="entry.icon" class="h-5 w-5" aria-hidden="true" />
                {{ entry.label }}
              </button>
            </nav>
            <hr class="ag-drawer__rule" />
            <button type="button" class="ag-drawer__item" @click="refresh">
              <span class="lucide-refresh-cw h-5 w-5" aria-hidden="true" />
              {{ __('Refresh') }}
            </button>
            <hr class="ag-drawer__rule" />
            <AgendaSidebar
              v-bind="sidebarProps"
              compact
              v-on="sidebarHandlers"
            />
            <hr class="ag-drawer__rule" />
            <!-- citas en línea: the same two actions the top bar offers on a desktop -->
            <button
              v-if="citas.available && citas.canBook"
              type="button"
              class="ag-drawer__item"
              @click="(drawer = false), openCitaForm()"
            >
              <span class="lucide-calendar-plus h-5 w-5" aria-hidden="true" />
              {{ __('New appointment') }}
            </button>
            <button
              v-if="citas.available && citas.canSetUp"
              type="button"
              class="ag-drawer__item"
              @click="(drawer = false), (citaSettingsOpen = true)"
            >
              <span class="lucide-calendar-cog h-5 w-5" aria-hidden="true" />
              {{ __('Online appointments') }}
            </button>
            <button
              type="button"
              class="ag-drawer__item"
              @click="openSettings('general')"
            >
              <span class="lucide-settings h-5 w-5" aria-hidden="true" />
              {{ __('Agenda settings') }}
            </button>
          </div>
        </div>
      </Transition>
    </Teleport>

    <!-- desktop: quick create beside the selection -->
    <AgendaPopover
      v-if="quick && !phone"
      :anchor="quick.rect"
      :width="448"
      :label="__('New event')"
      keep-open-on=".ag-tg__col, .ag-tg__alldayarea, .ag-month__week"
      @close="closeQuick"
    >
      <div class="ag-vars">
        <AgendaQuickCreate
          :key="quick.key"
          :draft="quick.draft"
          :time-zone="timeZone"
          :calendar-color="calendarColors.Event"
          :can-create-task="tasksEnabled"
          :context="quick.context"
          :busy="busy"
          :constraints="quick.constraints"
          @change="(draft) => (quick.draft = { ...quick.draft, ...draft })"
          @save="saveQuick"
          @more="quickMore"
          @close="closeQuick"
          @guard-action="quickGuardAction"
          @dismiss-guard="quick.constraints = []"
        />
      </div>
    </AgendaPopover>

    <!-- phone: quick create in a sheet at the thumb -->
    <BottomSheet
      v-if="phone"
      :open="Boolean(quick)"
      :title="''"
      @update:open="(value) => !value && closeQuick()"
    >
      <div v-if="quick" class="ag-vars px-5 pb-6">
        <AgendaQuickCreate
          :key="quick.key"
          phone
          :draft="quick.draft"
          :time-zone="timeZone"
          :calendar-color="calendarColors.Event"
          :can-create-task="tasksEnabled"
          :context="quick.context"
          :busy="busy"
          :constraints="quick.constraints"
          @change="(draft) => (quick.draft = { ...quick.draft, ...draft })"
          @save="saveQuick"
          @more="quickMore"
          @close="closeQuick"
          @guard-action="quickGuardAction"
          @dismiss-guard="quick.constraints = []"
        />
      </div>
    </BottomSheet>

    <!-- «Más opciones» on a task: the shared pendiente sheet, prefilled from the
         card. It stays mounted once used: it closes at the tap and its save
         answers after, or opens it again refused. -->
    <CreateDialog
      v-if="taskSheetUsed"
      :model-value="Boolean(taskSheet)"
      :today="state.date"
      :prefill="taskSheet"
      @update:model-value="
        (value) => (taskSheet = value ? taskSheet || {} : null)
      "
      @created="afterTaskSheet"
    />

    <!-- event details: a card beside the chip (desktop), a sheet (phone) -->
    <AgendaPopover
      v-if="selectedEvent && !phone"
      :anchor="anchorRect"
      :width="448"
      :label="__('Event details')"
      keep-open-on=".ag-event, .ag-bar, .ag-month__item, .ag-schedule button, [role='dialog'], .toast, [data-sonner-toaster]"
      @close="closePanel"
    >
      <div class="ag-vars p-5 pt-3" :aria-label="__('Event details')">
        <AgendaEventPanel v-bind="panelProps" v-on="panelHandlers" />
      </div>
    </AgendaPopover>
    <BottomSheet
      v-if="phone"
      :open="Boolean(selectedEvent)"
      :title="''"
      @update:open="(value) => !value && closePanel()"
    >
      <div
        v-if="selectedEvent"
        class="ag-vars px-5 pb-6"
        :aria-label="__('Event details')"
      >
        <AgendaEventPanel v-bind="panelProps" v-on="panelHandlers" />
      </div>
    </BottomSheet>

    <component
      :is="phone ? BottomSheet : Dialog"
      v-if="form"
      v-bind="formContainerProps"
      @update:open="(open) => !open && closeForm(eventFormRef?.dirty)"
    >
      <template #default>
        <div :class="phone ? 'px-5 pb-4' : ''">
          <h2 v-if="phone" class="pb-3 text-xl font-semibold">
            {{ formTitle }}
          </h2>
          <div
            v-if="!form.initial && !form.loadError"
            class="space-y-3 py-2"
            aria-busy="true"
            role="status"
          >
            <p class="text-base text-ink-gray-7">
              {{ __('Loading the event…') }}
            </p>
            <div class="h-9 animate-pulse rounded-4 bg-surface-gray-2" />
            <div class="h-9 animate-pulse rounded-4 bg-surface-gray-2" />
          </div>
          <div v-else-if="!form.initial" role="alert" class="space-y-3 py-2">
            <p class="text-base text-ink-red-6">{{ form.loadError }}</p>
            <p class="text-sm text-ink-gray-7">
              {{
                __(
                  'We need the full event before editing it, so nothing is overwritten.',
                )
              }}
            </p>
            <div class="flex flex-wrap gap-2">
              <Button
                class="min-h-11"
                variant="solid"
                :label="__('Try again')"
                @click="loadEditForm(form)"
              />
              <Button
                class="min-h-11"
                variant="subtle"
                :label="__('Cancel')"
                @click="form = null"
              />
            </div>
          </div>
          <AgendaEventForm
            v-else
            ref="eventFormRef"
            :key="form.key"
            :initial="form.initial"
            :mode="form.mode"
            :time-zone="timeZone"
            :organizer-name="form.event?.organizerName || ''"
            :busy="busy"
            :constraints="form.constraints"
            :calendar-color="calendarColors.Event"
            @save="saveForm"
            @close="closeForm"
            @guard-action="formGuardAction"
            @dismiss-guard="form.constraints = []"
          />
          <div
            v-if="form.confirmDiscard"
            role="alertdialog"
            class="mt-3 rounded-6 border border-outline-gray-2 p-3"
          >
            <p class="text-base">{{ __('Discard your changes?') }}</p>
            <div class="mt-2 flex gap-2">
              <Button
                class="min-h-11"
                variant="subtle"
                :label="__('Keep editing')"
                @click="form.confirmDiscard = false"
              />
              <Button
                class="min-h-11"
                variant="solid"
                theme="red"
                :label="__('Discard')"
                @click="form = null"
              />
            </div>
          </div>
        </div>
      </template>
    </component>

    <AgendaSettings
      v-if="settings"
      :calendars="calendars"
      :sync="sync"
      :initial="settings"
      :busy="syncBusy"
      :error="syncError"
      :locale="locale"
      @close="settings = ''"
      @toggle="toggleCalendar"
      @color="setColor"
      @reset="resetPrefs"
      @google="googleAction"
      @ics="icsAction"
    />
    <component
      :is="phone ? BottomSheet : Dialog"
      v-if="citaForm"
      v-bind="sheetProps(__('New appointment'))"
      @update:open="(open) => !open && (citaForm = null)"
    >
      <template #default>
        <div :class="phone ? 'px-5 pb-4' : ''">
          <h2 v-if="phone" class="pb-3 text-xl font-semibold">
            {{ __('New appointment') }}
          </h2>
          <AgendaCitaForm
            :key="citaForm.key"
            :initial="citaForm.initial"
            :time-zone="timeZone"
            :locale="locale"
            :hour12="hour12"
            :busy="busy"
            :constraints="citaForm.constraints"
            @save="saveCita"
            @close="citaForm = null"
            @dismiss-guard="citaForm.constraints = []"
            @open-settings="openCitaSettings($event, true)"
          />
        </div>
      </template>
    </component>
    <component
      :is="phone ? BottomSheet : Dialog"
      v-if="citaSettingsOpen"
      v-bind="sheetProps(__('Online appointments'))"
      @update:open="(open) => !open && (citaSettingsOpen = false)"
    >
      <template #default>
        <div :class="phone ? 'px-5 pb-4' : ''">
          <h2 v-if="phone" class="pb-3 text-xl font-semibold">
            {{ __('Online appointments') }}
          </h2>
          <AgendaCitasSettings
            :section="citaSettingsSection"
            @close="citaSettingsOpen = false"
            @saved="savedCitaSettings"
          />
        </div>
      </template>
    </component>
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
import { BottomSheet, Button, Dialog, toast } from 'frappe-ui'
import AvisosBell from '@/components/avisos/AvisosBell.vue'
import ExpandTransition from '@/components/ui/ExpandTransition.vue'
import { primaryDock } from '@/components/ui/primaryDock'
import { reducedMotion } from '@/components/ui/swipe'
import AgendaEventPanel from '@/components/agenda/AgendaEventPanel.vue'
import AgendaGuard from '@/components/agenda/AgendaGuard.vue'
import AgendaList from '@/components/agenda/AgendaList.vue'
import AgendaMiniMonth from '@/components/agenda/AgendaMiniMonth.vue'
import AgendaMonthGrid from '@/components/agenda/AgendaMonthGrid.vue'
import AgendaMonthStrip from '@/components/agenda/AgendaMonthStrip.vue'
import AgendaPopover from '@/components/agenda/AgendaPopover.vue'
import AgendaQuickCreate from '@/components/agenda/AgendaQuickCreate.vue'
import AgendaSchedule from '@/components/agenda/AgendaSchedule.vue'
import AgendaSearch from '@/components/agenda/AgendaSearch.vue'
import AgendaSidebar from '@/components/agenda/AgendaSidebar.vue'
import AgendaTimeGrid from '@/components/agenda/AgendaTimeGrid.vue'
import {
  defaultCalendarColor,
  eventColor,
} from '@/components/agenda/agendaColors'
import {
  clockText,
  eventDates,
  wallInstant,
  wallParts,
} from '@/components/agenda/agendaGrid'
import { useSwipeNav } from '@/components/agenda/agendaSwipe'
import { isMobile } from '@/composables/breakpoint'
import { registerPageKeys } from '@/composables/shellKeyboard'
import { DENSITIES, useAgendaPrefs } from '@/composables/useAgendaPrefs'
import { RESYNC_FRESH_MS, hoyLive } from '@/composables/useHoy'
import { useOwnEcho } from '@/composables/useHoyTaps'
import {
  answerLost,
  usePendienteActions,
} from '@/composables/usePendienteActions'
import { tempRow } from '@/composables/usePendientes'
import { useLiveWatch } from '@/vendor/muelle-shell/live-sync/vue'
import { shiftCalendarDate } from '@/vendor/muelle-calendar/core'
import {
  CITAS,
  GOOGLE_RETURN_KEY,
  LIST_DAYS,
  LIST_MAX_DAYS,
  LIVE_DOCTYPES,
  MY_CALENDARS,
  PER_RESOURCE,
  TASKS,
  agendaLocale,
  agendaMemory,
  agendaShortcuts,
  calendarKey,
  calendarLabel,
  connectGoogle,
  createEvent,
  disconnectGoogle,
  errorText,
  eventDetail,
  eventKey,
  formatWhen,
  icsSubscription,
  isFresh,
  loadAgendaBoot,
  moveEvent,
  moveToDateTimes,
  parseEventKey,
  parseState,
  rangeFor,
  rangeKey,
  readAgendaCopy,
  readRange,
  readResourceCache,
  resourceCalendarKey,
  requestChange,
  requestId,
  safeReturn,
  searchWindow,
  setStatus,
  shareLink,
  sourcesFor,
  splitCalendarKey,
  stateQuery,
  step,
  syncGoogle,
  syncStatus,
  taskArgs,
  taskRoute,
  taskToEvent,
  today,
  touchedSpan,
  updateEvent,
  usesHour12,
  wallToInstant,
  weekStartsOn,
  writeAgendaCopy,
  writeResourceCache,
  zoneName,
} from '@/composables/useAgenda'
// The «Citas» calendar itself is mainline's (useAgenda's CITAS key and calendarKey);
// this lane only adds the booking, the panel actions and the owner's settings.
import {
  SETUP_SECTIONS,
  bookCita,
  citaAction,
  citaMessageLink,
  doneCita,
  getCita,
} from '@/composables/useCitas'

// The editors load on first use, so the route opens on the calendar alone.
const AgendaEventForm = defineAsyncComponent(
  () => import('@/components/agenda/AgendaEventForm.vue'),
)
const AgendaCitaForm = defineAsyncComponent(
  () => import('@/components/agenda/AgendaCitaForm.vue'),
)
const AgendaCitasSettings = defineAsyncComponent(
  () => import('@/components/agenda/AgendaCitasSettings.vue'),
)
const AgendaSettings = defineAsyncComponent(
  () => import('@/components/agenda/AgendaSettings.vue'),
)
const CreateDialog = defineAsyncComponent(
  () => import('@/components/pendientes/CreateDialog.vue'),
)
const route = useRoute()
const router = useRouter()
const socket = getCurrentInstance()?.appContext.config.globalProperties.$socket
const phone = isMobile
const locale = agendaLocale()
const hour12 = usesHour12(locale)
const {
  prefs,
  loadRemote,
  setColor: setPrefColor,
  toggleHidden,
  setHidden,
  remember,
  reset,
} = useAgendaPrefs()
const firstWeekday = computed(() => prefs.weekStart ?? weekStartsOn())

const caps = ref(null)
const capsError = ref('')
const copied = ref('')
const events = ref([])
const problems = ref([])
const loading = ref(false)
const showSkeleton = ref(false)
const slow = ref(false)
const busy = ref(false)
const now = ref(Date.now())
const moveGuard = ref(null)
const detail = ref(null)
const detailLoading = ref(false)
const detailError = ref('')
const panelConstraints = ref([])
const form = ref(null)
const quick = ref(null)
// «Más opciones» on a task: the shared pendiente sheet, prefilled from the card.
const taskSheet = ref(null)
const taskSheetUsed = ref(false)
const calendarRoot = ref(null)
const anchorRect = ref(null)
const drawer = ref(false)
const viewMenu = ref(false)
const settings = ref('')
const sync = ref(null)
const syncBusy = ref('')
const syncError = ref('')
const tasksEnabled = ref(false)
// This page load's reads (useAgenda agendaMemory): a revisit paints at once.
const kept = agendaMemory()
const cache = kept.cache
// Doctors and technicians per source (each one a calendar), remembered on this device.
const resources = ref(readResourceCache())
// Phone: the date dropdown under the title, the Create menu and how far the list reaches.
const picker = ref(false)
const fabOpen = ref(false)
const PHONE_LIST_DAYS = 14
const listDays = ref(phone.value ? PHONE_LIST_DAYS : LIST_DAYS)

const timeZone = computed(
  () =>
    caps.value?.sources?.find((row) => row.enabled)?.timeZone ||
    window.timezone?.system ||
    Intl.DateTimeFormat().resolvedOptions().timeZone,
)
const state = computed(() =>
  parseState(route.query, {
    phone: phone.value,
    timeZone: timeZone.value,
    defaultView: prefs.view,
  }),
)
const todayDate = computed(() => today(timeZone.value))
const range = computed(() =>
  rangeFor(state.value, timeZone.value, firstWeekday.value, listDays.value),
)
const searchRange = computed(() =>
  searchWindow(state.value.date, timeZone.value),
)
const gridView = computed(() =>
  ['day', '3day', '4day', 'week'].includes(state.value.view),
)
const isWeekend = (date) =>
  [0, 6].includes(new Date(`${date}T12:00:00Z`).getUTCDay())
const gridDates = computed(() => {
  const dates = range.value.dates
  if (state.value.view !== 'week' || prefs.showWeekends) return dates
  const work = dates.filter((date) => !isWeekend(date))
  return work.length ? work : dates
})
// Grids keep their frame while a range loads; only the lists swap in skeleton rows.
const listSkeleton = computed(
  () => showSkeleton.value && !gridView.value && state.value.view !== 'month',
)
const hourHeight = computed(
  () => DENSITIES[prefs.density] || DENSITIES.comfortable,
)
const viewEntries = computed(() => [
  { value: 'day', label: __('Day'), key: 'd' },
  { value: 'week', label: __('Week'), key: 'w' },
  { value: 'month', label: __('Month'), key: 'm' },
  { value: 'list', label: __('Schedule view'), key: 'a' },
  { value: '4day', label: __('4 days'), key: 'x' },
])
// The phone drawer's views, as a native calendar lists them.
const phoneViews = computed(() => [
  { value: 'list', label: __('Schedule view'), icon: 'lucide-rows-3' },
  { value: 'day', label: __('Day'), icon: 'lucide-square' },
  { value: '3day', label: __('3 days'), icon: 'lucide-columns-3' },
  { value: 'week', label: __('Week'), icon: 'lucide-columns-4' },
  { value: 'month', label: __('Month'), icon: 'lucide-layout-grid' },
])
const currentViewLabel = computed(
  () =>
    [...viewEntries.value, ...phoneViews.value].find(
      (entry) => entry.value === state.value.view,
    )?.label || '',
)

const enabledSources = computed(
  () => caps.value?.sources?.filter((row) => row.enabled) || [],
)
const sessionUser = () =>
  decodeURIComponent(
    document.cookie
      .split('; ')
      .find((part) => part.startsWith('user_id='))
      ?.slice(8) || '',
  )
const calendars = computed(() => {
  const rows = []
  const hidden = new Set(prefs.hidden)
  const linked = state.value.calendars
  const me = sessionUser()
  const shown = (key, parent) =>
    linked
      ? linked.includes(key) || Boolean(parent && linked.includes(parent))
      : !hidden.has(key) && !(parent && hidden.has(parent))
  const add = (key, extra = {}) => {
    const index = rows.length
    rows.push({
      key,
      label: extra.title || calendarLabel(key, extra.label),
      color: prefs.colors[key] || defaultCalendarColor(key, index),
      visible: shown(key, extra.parent),
      group: extra.group || (MY_CALENDARS.includes(key) ? 'mine' : 'other'),
      parent: extra.parent || '',
      blocked: Boolean(extra.blocked),
      reason: extra.reason || '',
      inactive: Boolean(extra.inactive),
      mine: Boolean(extra.mine),
    })
  }
  for (const source of caps.value?.sources || []) {
    if (PER_RESOURCE[source.key]) {
      // Role calendars (Clínica, Taller) only list for the people who work there.
      if (!source.enabled) continue
      const people = resources.value[source.key] || []
      if (!people.length) {
        add(source.key, { label: source.label, group: source.key })
        continue
      }
      for (const person of people)
        add(resourceCalendarKey(source.key, person.id), {
          title:
            person.id === '__unassigned__' ? __('Unassigned') : person.title,
          group: source.key,
          parent: source.key,
          inactive: person.active === false,
          mine: Boolean(me && person.id === me),
        })
      continue
    }
    if (!source.enabled && !source.reason) continue
    add(source.key, {
      label: source.label,
      blocked: !source.enabled,
      reason: source.reason,
    })
    if (source.key === 'Event' && source.enabled && prefs.seen.includes(CITAS))
      add(CITAS)
  }
  if (tasksEnabled.value) add(TASKS)
  return rows
})
const calendarColors = computed(() =>
  Object.fromEntries(calendars.value.map((row) => [row.key, row.color])),
)
const visibleCalendars = computed(() =>
  calendars.value
    .filter((row) => row.visible && !row.blocked)
    .map((row) => row.key),
)
const firstReason = computed(
  () => calendars.value.find((row) => row.blocked)?.reason || '',
)
const canCreate = computed(() =>
  Boolean(enabledSources.value.find((row) => row.key === 'Event')?.canCreate),
)
// Citas en línea (doco.citas): may this worker book one, may they set the service up.
const citas = computed(() => caps.value?.citas || {})
const createColor = computed(() => {
  const own = quick.value?.draft?.color
  if (own) return own
  return quick.value?.draft?.kind === 'task'
    ? calendarColors.value[TASKS] || '#3f51b5'
    : calendarColors.value.Event || '#039be5'
})
function colorOf(event) {
  const key = calendarKey(event)
  const color = calendarColors.value[key] || defaultCalendarColor(key)
  // A doctor's or technician's calendar color names the person: it wins over the
  // appointment type's color (an event's own color still wins).
  return PER_RESOURCE[event.source]
    ? eventColor({ color: event.color }, color)
    : eventColor(event, color)
}
const calendarName = (event) => {
  const key = calendarKey(event)
  return (
    calendars.value.find((row) => row.key === key)?.label || calendarLabel(key)
  )
}
const zoneNote = computed(() => {
  const own = caps.value?.user_time_zone
  return own && own !== timeZone.value
    ? __('Times shown in the business time zone: {0}.', [
        zoneName(timeZone.value, locale),
      ])
    : ''
})
const knownCalendars = computed(
  () => new Set(calendars.value.map((row) => row.key)),
)
const visibleEvents = computed(() => {
  const visible = new Set(visibleCalendars.value)
  return events.value.filter((event) => {
    const key = calendarKey(event)
    // Someone new on a doctor's/technician's source (not listed yet) shows with it.
    const shown =
      visible.has(key) ||
      (!knownCalendars.value.has(key) &&
        PER_RESOURCE[event.source] &&
        neededSources.value.includes(event.source))
    if (!shown) return false
    if (!prefs.showDone && event.status === 'Done') return false
    if (!prefs.showCancelled && event.status === 'Cancelled') return false
    return true
  })
})
const busyDates = computed(() => {
  const dates = new Set()
  for (const event of visibleEvents.value) {
    if (event.kind === 'task') dates.add(event.date)
    else {
      const span = eventDates(event, timeZone.value)
      for (
        let date = span.first;
        date <= span.last && dates.size < 400;
        date = shiftCalendarDate(date, 1)
      )
        dates.add(date)
    }
  }
  return [...dates]
})
const notices = computed(
  () =>
    zoneNote.value ||
    capsError.value ||
    (caps.value && !caps.value.enabled) ||
    problems.value.length ||
    (moveGuard.value && !panelOpen.value) ||
    slow.value,
)

const civil = (date, options) =>
  new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' }).format(
    new Date(`${date}T12:00:00Z`),
  )
const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1)
const todayLong = computed(() =>
  civil(todayDate.value, { weekday: 'long', day: 'numeric', month: 'long' }),
)
const rangeTitle = computed(() => {
  const view = state.value.view
  if (view === 'day')
    return capital(
      civil(
        state.value.date,
        phone.value
          ? { weekday: 'short', day: 'numeric', month: 'short' }
          : { day: 'numeric', month: 'long', year: 'numeric' },
      ),
    )
  if (view === 'month')
    return capital(civil(state.value.date, { month: 'long', year: 'numeric' }))
  const dates = view === 'list' ? range.value.dates : gridDates.value
  const first = dates[0]
  const last = dates[dates.length - 1]
  if (first.slice(0, 7) === last.slice(0, 7))
    return capital(
      civil(first, { month: phone.value ? 'short' : 'long', year: 'numeric' }),
    )
  if (first.slice(0, 4) === last.slice(0, 4))
    return capital(
      `${civil(first, { month: 'short' })} – ${civil(last, { month: 'short', year: 'numeric' })}`.replace(
        /\./g,
        '',
      ),
    )
  return capital(
    `${civil(first, { month: 'short', year: 'numeric' })} – ${civil(last, { month: 'short', year: 'numeric' })}`.replace(
      /\./g,
      '',
    ),
  )
})

// Phone: the month (and the year when it is not this one), as a native calendar titles it.
const phoneTitle = computed(() => {
  const date = gridView.value ? gridDates.value[0] : state.value.date
  const thisYear = date.slice(0, 4) === todayDate.value.slice(0, 4)
  return capital(
    civil(
      date,
      thisYear ? { month: 'long' } : { month: 'long', year: 'numeric' },
    ),
  )
})

const returnTo = computed(() => safeReturn(route.query.return_to))
const returnLabel = computed(() =>
  String(route.query.return_label || __('previous screen')).slice(0, 40),
)
const returnRoute = computed(() =>
  returnTo.value.startsWith('/crm/') ? returnTo.value.slice(4) : '',
)

function setState(patch) {
  const next = { ...state.value, ...patch }
  router.replace({ query: stateQuery(next, route.query) })
}
function setView(view) {
  picker.value = false
  if (phone.value && view === 'list') listDays.value = PHONE_LIST_DAYS
  setState({ view })
}
// Phone paging: a swipe on the calendar (not the list) moves a range, following the finger.
const swipe = useSwipeNav(calendarRoot, {
  onNavigate: (direction) => setState({ date: step(state.value, direction) }),
  enabled: () =>
    phone.value &&
    state.value.view !== 'list' &&
    !form.value &&
    !selectedEvent.value &&
    !drawer.value,
})
function setDate(date) {
  const before = state.value.date
  setState({ date })
  if (phone.value && date !== before) swipe.enter(date > before ? 1 : -1)
}
function go(direction) {
  setState({ date: step(state.value, direction) })
  if (phone.value) swipe.enter(direction)
}
function goToday() {
  picker.value = false
  if (state.value.view === 'list')
    listDays.value = phone.value ? PHONE_LIST_DAYS : LIST_DAYS
  if (state.value.date === todayDate.value) pointAtToday()
  setDate(todayDate.value)
}
// Already on today: the press answers on today's number, back in sight.
function pointAtToday() {
  if (state.value.view === 'list')
    calendarRoot.value?.scrollTo?.({ top: 0, behavior: 'smooth' })
  calendarRoot.value
    ?.querySelector(
      '.is-today :is(.ag-sch__num, .ag-tg__daynum, .ag-month__num)',
    )
    ?.animate?.(
      reducedMotion()
        ? { opacity: [1, 0.4, 1] }
        : { transform: ['scale(1)', 'scale(1.2)', 'scale(1)'] },
      { duration: 240, easing: 'ease-out' },
    )
}
function pickMonth(month) {
  setDate(
    month === todayDate.value.slice(0, 7) ? todayDate.value : `${month}-01`,
  )
}
function pickDate(date) {
  picker.value = false
  setDate(date)
}
// A deep link's calendar filter becomes the worker's own choice once they change it.
function adoptLinkedFilter() {
  if (!state.value.calendars) return
  const changes = calendars.value.map((row) => [row.key, !row.visible])
  for (const row of calendars.value)
    if (row.parent) changes.push([row.parent, false])
  setHidden(changes)
  setState({ calendars: null })
}
function toggleCalendar(key) {
  adoptLinkedFilter()
  const row = calendars.value.find((entry) => entry.key === key)
  // Turning one person on while their whole group was off: just that person.
  if (row?.parent && prefs.hidden.includes(row.parent)) {
    const changes = [[row.parent, false]]
    for (const other of calendars.value)
      if (other.parent === row.parent)
        changes.push([other.key, other.key !== key])
    return setHidden(changes)
  }
  toggleHidden(key)
}
/** A group's box: everyone off when anyone shows, else everyone on. */
function toggleGroup(group) {
  adoptLinkedFilter()
  const rows = calendars.value.filter((row) => row.group === group)
  const anyShown = rows.some((row) => row.visible)
  const changes = rows.map((row) => [row.key, anyShown])
  changes.push([group, anyShown])
  setHidden(changes)
}
function onlyCalendar(key) {
  const changes = calendars.value.map((row) => [row.key, row.key !== key])
  const parent =
    splitCalendarKey(key).resource !== null ? splitCalendarKey(key).source : ''
  for (const row of calendars.value)
    if (row.parent) changes.push([row.parent, row.parent !== parent])
  setHidden(changes)
  if (state.value.calendars) setState({ calendars: null })
}
const setColor = (key, hex) => setPrefColor(key, hex)
function resetPrefs() {
  reset()
  toast.success(__('Agenda settings restored'))
}

// The first load waits for the capabilities and the pendientes flag, so its
// range key is final and no second load starts for the same range.
let booting = false
async function boot({ refresh = false } = {}) {
  capsError.value = ''
  copied.value = ''
  booting = true
  // The worker's choices from other devices: once per page load.
  if (!kept.prefs) {
    kept.prefs = true
    loadRemote()
  }
  // Another access may read other rows: nothing kept stands.
  if (refresh) cache.clear()
  // This page load's answer, or the copy kept on this device: the Agenda
  // paints at once and reads quietly behind it.
  const painted = !refresh && paintKept()
  try {
    const answer = await loadAgendaBoot({ refresh })
    caps.value = answer.caps
    tasksEnabled.value = answer.tasks
  } catch (error) {
    // With capabilities on screen the range still loads (its own read says
    // what failed); without them there is nothing to load.
    if (refresh || !caps.value) {
      booting = false
      capsError.value = errorText(error)
      return
    }
  }
  booting = false
  // A copy painted for an Agenda this worker can no longer open goes.
  if (!caps.value?.enabled) {
    events.value = []
    problems.value = []
  }
  await load({ quiet: painted })
  if (kept.sync) sync.value = kept.sync
  else refreshSync()
}
const retryBoot = () => boot({ refresh: true })
/** Puts what this page load already read (or the copy kept on this device) on screen; true when it painted the range. */
function paintKept() {
  const copy = readAgendaCopy()
  const known = kept.answer || copy
  if (!known?.caps) return false
  caps.value = known.caps
  tasksEnabled.value = Boolean(known.tasks)
  const target = range.value
  if (keysShown().every((key) => cache.get(key, target))) {
    showKept(target)
    return true
  }
  if (copy?.key && copy.key === loadKey.value && Array.isArray(copy.events)) {
    onScreen = spanKey(target)
    events.value = copy.events
    problems.value = copy.problems || []
    syncSelection()
    return true
  }
  return false
}

const neededSources = computed(() =>
  sourcesFor(
    visibleCalendars.value,
    enabledSources.value.map((row) => row.key),
  ),
)
const wantTasks = computed(
  () => tasksEnabled.value && visibleCalendars.value.includes(TASKS),
)

/** The calendars this Agenda reads, pendientes last. */
const keysShown = () => [
  ...neededSources.value,
  ...(wantTasks.value ? [TASKS] : []),
]

/** One range of these calendars, kept for the next time it shows → { rows: calendar → its events, problems }. */
async function fetchRange(target, keys) {
  const heard = listening()
  const ends = new Map(
    keys.map((key) => [key, cache.begin(key, target, { heard })]),
  )
  const sources = keys.filter((key) => key !== TASKS)
  // One request for all the calendars where the server batches them, else
  // one each; the pendientes beside them.
  const { parts, tasks } = await readRange(target, {
    sources,
    batch: caps.value?.batch_query,
    tasks: keys.includes(TASKS),
    timeZone: timeZone.value,
  })
  const found = parts.flatMap((part) => part.problems)
  const failed = new Set(found.map((problem) => problem.source))
  const rows = new Map(sources.map((source) => [source, []]))
  for (const event of parts.flatMap((part) => part.events))
    rows.get(event.source)?.push(event)
  if (keys.includes(TASKS) && tasks) rows.set(TASKS, tasks)
  for (const [key, end] of ends)
    end((!failed.has(key) && rows.get(key)) || null)
  learnResources(parts)
  return { rows, problems: found }
}
// The people each per-resource source returned: they become (or stay) calendars.
function learnResources(parts) {
  let changed = false
  const next = { ...resources.value }
  for (const part of parts)
    for (const [source, rows] of Object.entries(part.resources || {})) {
      if (!PER_RESOURCE[source]) continue
      const clean = rows.slice(0, 100).map((row) => ({
        id: String(row.id),
        title: String(row.title || row.id),
        active: row.active !== false,
      }))
      if (JSON.stringify(clean) === JSON.stringify(next[source] || [])) continue
      next[source] = clean
      changed = true
    }
  if (!changed) return
  resources.value = next
  writeResourceCache(next)
}
let loadedKey = ''
const loadKey = computed(() =>
  rangeKey(range.value, neededSources.value, wantTasks.value),
)
// A plain /agenda (today, the default view) with the worker's own calendars:
// its range is the one kept on this device for the next first visit.
const plan = computed(() => ({
  view: parseState(
    {},
    {
      phone: phone.value,
      timeZone: timeZone.value,
      defaultView: prefs.view,
    },
  ).view,
  weekStart: firstWeekday.value,
  listDays: phone.value ? PHONE_LIST_DAYS : LIST_DAYS,
  timeZone: timeZone.value,
  sources: neededSources.value,
  tasks: wantTasks.value,
}))
function keepCopy(target) {
  if (state.value.calendars || state.value.date !== todayDate.value) return
  // A gap or a tap still saving is not today's Agenda.
  if (problems.value.length || touched.size) return
  if (!keysShown().every((key) => cache.get(key, target))) return
  const plain = plan.value
  if (state.value.view !== plain.view || listDays.value !== plain.listDays)
    return
  writeAgendaCopy({
    caps: caps.value,
    tasks: tasksEnabled.value,
    plan: plain,
    key: loadKey.value,
    events: events.value
      .filter((event) => !event.pending)
      .map((event) => (event.fresh ? { ...event, fresh: false } : event)),
    problems: [],
  })
}
// The range the rows on screen belong to, and the last read started for each
// calendar: a read paints only the calendars no later one has taken over.
let onScreen = ''
const lastRead = new Map()
// Every calendar shown was read for this range: only then is a day without rows a free day.
const rangeRead = ref(false)
const noteRead = (target) => {
  rangeRead.value = keysShown().every((key) => cache.get(key, target))
}
const spanKey = (target) => `${target.start}|${target.end}`

/** Another range takes the screen: what is kept of it paints at once, a calendar not kept yet leaves its rows until its read lands. */
function showKept(target) {
  onScreen = spanKey(target)
  const kept = new Map(
    keysShown().map((key) => [key, cache.get(key, target)?.value]),
  )
  const before = events.value
  events.value = [...kept].flatMap(
    ([key, rows]) => rows || before.filter((row) => row.source === key),
  )
  problems.value = problems.value.filter((row) => !kept.get(row.source))
  if ([...kept.values()].some(Boolean)) syncSelection()
}
/** A read's calendars take their places; the others stay as they are on screen. */
function paint(keys, { rows, problems: found }) {
  const read = new Set(keys)
  const shown = keysShown()
  const before = events.value
  events.value = shown.flatMap((key) =>
    read.has(key)
      ? rows.get(key) || []
      : before.filter((row) => row.source === key),
  )
  problems.value = [
    ...problems.value.filter(
      (row) => !read.has(row.source) && shown.includes(row.source),
    ),
    ...found.filter((row) => read.has(row.source)),
  ]
  if (events.value.some((event) => calendarKey(event) === CITAS))
    remember(CITAS)
  const selected = parseEventKey(state.value.event)
  if (!selected || read.has(selected.source)) syncSelection()
}
/** The spinner, the skeleton and «taking longer» follow the reads the screen still waits for. */
function showWaiting() {
  const open = [...lastRead.values()].filter(
    (read) => !read.done && read.span === onScreen,
  )
  loading.value = open.length > 0
  showSkeleton.value = open.some((read) => read.skeleton)
  slow.value = open.some((read) => read.slow)
}
/**
 * Puts the range in view on screen and reads what it needs: the calendars not
 * kept and the kept ones that may be stale (useAgenda isFresh). `only` reads
 * these calendars again, whatever is kept (they changed), `again` every one.
 */
async function load({ quiet = false, only = null, again = false } = {}) {
  if (!caps.value?.enabled) return
  loadedKey = loadKey.value
  loadedCalendars = calendarsRead.value
  const target = range.value
  const moved = onScreen !== spanKey(target)
  if (moved) showKept(target)
  noteRead(target)
  const heard = listening()
  const keys = keysShown().filter((key) => {
    const entry = cache.get(key, target)
    if (!entry || again) return true
    if (only) return only.includes(key)
    return !isFresh(entry, { source: key, listening: heard })
  })
  if (!keys.length) {
    showWaiting()
    return prefetch()
  }
  // A skeleton only where nothing of this range is on screen yet.
  const blank =
    !quiet &&
    (moved || !events.value.length) &&
    keys.some((key) => !cache.get(key, target))
  const read = { span: onScreen, at: Date.now(), done: false }
  for (const key of keys) lastRead.set(key, read)
  const late = (mark, ms) =>
    setTimeout(() => {
      read[mark] = true
      showWaiting()
    }, ms)
  const timers = [blank && late('skeleton', 250), late('slow', 8000)]
  showWaiting()
  try {
    const result = await fetchRange(target, keys)
    if (onScreen !== read.span) return
    paint(
      keys.filter(
        (key) =>
          lastRead.get(key) === read &&
          // A tap on this calendar since: the read after its run paints it.
          !(quiet && touched.has(key)),
      ),
      result,
    )
    keepCopy(target)
    prefetch()
  } finally {
    timers.forEach(clearTimeout)
    read.done = true
    if (onScreen === read.span) noteRead(target)
    showWaiting()
  }
}
// The next and previous ranges load in the background, so paging feels
// instant: only the calendars not kept yet.
let prefetchTimer
function prefetch() {
  clearTimeout(prefetchTimer)
  if (left) return
  prefetchTimer = setTimeout(() => {
    for (const direction of [1, -1]) {
      // The phone list grows in place instead of paging.
      if (state.value.view === 'list' && phone.value) continue
      const target = rangeFor(
        { ...state.value, date: step(state.value, direction) },
        timeZone.value,
        firstWeekday.value,
        listDays.value,
      )
      const missing = keysShown().filter((key) => !cache.has(key, target))
      if (missing.length) fetchRange(target, missing).catch(() => {})
    }
  }, 400)
}
/** This calendar as the server has it now; its other weeks are read again when they show. */
function readAgain(source) {
  cache.stale(source)
  return load({ only: [source] })
}
// Phone schedule: reaching the end loads two more weeks (up to six), then pages on.
function moreDays() {
  if (listDays.value >= LIST_MAX_DAYS) return
  listDays.value = Math.min(LIST_MAX_DAYS, listDays.value + PHONE_LIST_DAYS)
  load({ quiet: true })
}
function laterDays() {
  const date = shiftCalendarDate(state.value.date, listDays.value)
  listDays.value = PHONE_LIST_DAYS
  setState({ date })
  calendarRoot.value?.scrollTo?.({ top: 0 })
}
function earlierDays() {
  setState({ date: shiftCalendarDate(state.value.date, -LIST_DAYS) })
  calendarRoot.value?.scrollTo?.({ top: 0 })
}
async function refresh() {
  drawer.value = false
  cache.clear()
  await load()
  toast.success(__('Agenda updated'))
}
// Phone «+»: straight to a new event, or a small menu when tasks can be created too.
function fabPress() {
  if (!tasksEnabled.value) return sidebarHandlers.create('event')
  fabOpen.value = !fabOpen.value
}
function fabCreate(kind) {
  fabOpen.value = false
  sidebarHandlers.create(kind)
}
// The phone drawer follows a leftward swipe and closes past a third of its width.
const drawerPanel = ref(null)
let drawerTouch = null
function drawerStart(event) {
  const point = event.touches[0]
  drawerTouch = { x: point.clientX, y: point.clientY, dx: 0, axis: '' }
}
function drawerMove(event) {
  if (!drawerTouch) return
  const point = event.touches[0]
  const dx = point.clientX - drawerTouch.x
  const dy = point.clientY - drawerTouch.y
  if (!drawerTouch.axis) {
    if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return
    drawerTouch.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y'
  }
  if (drawerTouch.axis !== 'x') return
  drawerTouch.dx = Math.min(0, dx)
  if (drawerPanel.value) {
    drawerPanel.value.style.transition = 'none'
    drawerPanel.value.style.transform = `translateX(${drawerTouch.dx}px)`
  }
}
function drawerEnd() {
  const current = drawerTouch
  drawerTouch = null
  const panel = drawerPanel.value
  if (!current || !panel) return
  panel.style.transition = ''
  panel.style.transform = ''
  if (current.axis === 'x' && current.dx < -panel.clientWidth / 3)
    drawer.value = false
}
function pickPhoneView(view) {
  drawer.value = false
  setView(view)
}
// Range and calendar changes load (once: boot's own load already covers its
// key). Other calendars to read: nothing kept stands.
const calendarsRead = computed(() => keysShown().join())
let loadedCalendars = ''
watch(loadKey, (key) => {
  if (!caps.value || booting || key === loadedKey) return
  if (calendarsRead.value !== loadedCalendars) cache.clear()
  load()
})
// Someone (or another tab) changed something in these calendars: read them again, quietly.
async function liveReload(sources) {
  const shown = onScreen
  const before = new Set(events.value.map(eventKey))
  await load({ quiet: true, only: sources })
  if (onScreen === shown) markFresh(before)
}
// Changes that come together (a reconnection tells every calendar) share one read.
const due = new Set()
let duePass = null
function readSoon(keys, ms) {
  for (const key of keys) due.add(key)
  duePass ||= new Promise((resolve) => setTimeout(resolve, ms)).then(() => {
    const sources = [...due]
    due.clear()
    duePass = null
    return liveReload(sources)
  })
  return duePass
}
/** When the read behind this calendar's rows on screen (or the one on its way) began. */
function readAt(source) {
  const read = lastRead.get(source)
  if (read?.span === onScreen) return read.at
  return cache.get(source, range.value)?.at ?? -Infinity
}
const RESYNC_TOGETHER_MS = 300
// The echo of this page's own write reads nothing: the read after its run brings it.
const echo = useOwnEcho()
const hub = hoyLive(socket)
// The person left the Agenda: its last reads may still be on their way.
let left = false
/** Whether a change made now would reach this page. */
const listening = () =>
  !left && Boolean(hub?.status().connected) && !document.hidden
// A change names its record, never its days: that calendar's other weeks may be
// stale, and the one on screen is read again.
function onLive(source, batch) {
  cache.stale(source)
  if (echo.isOwn(batch)) return true
  const shown = keysShown()
  // The hub resyncs every view when the socket first connects and on a return
  // to the tab: a read this recent already answers it, unless a change came too.
  const old = (key) => Date.now() - readAt(key) >= RESYNC_FRESH_MS
  const change = batch.reason === 'change'
  const keys = []
  if (shown.includes(source) && (change || batch.names.length || old(source)))
    keys.push(source)
  // It speaks for no calendar the hub does not watch: those come along.
  if (!change)
    keys.push(...shown.filter((key) => !LIVE_DOCTYPES[key] && old(key)))
  const read = keys.length && readSoon(keys, change ? 0 : RESYNC_TOGETHER_MS)
  if (keys.includes(source)) return read
  return shown.includes(source) ? undefined : true
}
for (const [source, doctypes] of Object.entries(LIVE_DOCTYPES))
  useLiveWatch(hub, doctypes, (batch) => onLive(source, batch))
// What happened while nobody was listening is not announced later.
const stopReconnect = hub?.onReconnect(() => cache.stale())
const onHidden = () => document.hidden && cache.stale()

// Every tap here (a pendiente's «Hecha» or its move, an event's status, place,
// person or colour, a cita's outcome, the quick card, the event form) answers on
// screen at once; its write waits for the one before it on this one queue, and
// one quiet read of the range follows a run of taps.
const actions = usePendienteActions({
  locate: (key) => taskShown(key)?.task || null,
  replace: replaceTask,
  place: placeTask,
  settle: settleRead,
  around: (row, run) => withEcho(row.name, run),
  today: () => todayDate.value,
  slideMs: 0,
})
const writes = actions.writes
// What the run touched, by calendar: only the kept ranges that hold those days
// go, and the read after the run is of these calendars alone.
const touched = new Map()
/** A tap changes this calendar where each of these events was and will be ({ start, end }). */
function touch(source, ...places) {
  if (!touched.has(source)) touched.set(source, [])
  for (const place of places)
    if (place?.start) touched.get(source).push(touchedSpan(place))
}
function touchDay(...dates) {
  touch(
    TASKS,
    ...dates.filter(Boolean).map((date) => {
      const noon = wallToInstant(date, '12:00', timeZone.value)
      return { start: noon, end: noon }
    }),
  )
}
function settleRead() {
  // «Actualizar» on a refusal, with no tap behind it: everything on screen.
  if (!touched.size) return load({ quiet: true, again: true })
  const sources = [...touched.keys()]
  for (const [source, spans] of touched) cache.forget(source, spans)
  touched.clear()
  return load({ quiet: true, only: sources })
}
/** `name`'s live echo reads nothing from the tap until its write ends, and a moment after. */
function withEcho(name, run) {
  echo.begin(name)
  return Promise.resolve(run()).finally(() => echo.end(name))
}
/** One write of a tap on the queue; `name` is the record whose live echo it skips. */
function queue(name, task) {
  return withEcho(name, () => writes.run(task))
}
/** A record this page just made: its echo reads nothing either. */
function made(name) {
  echo.begin(name)
  echo.end(name)
}
const recordName = (event) =>
  String(event?.seriesId || event?.id || '').split('@')[0]
// The event as it is on screen now: a write whose turn came sends the version
// the write before it left.
function latest(event) {
  const shown = events.value.find((row) => eventKey(row) === eventKey(event))
  return shown ? { ...event, version: shown.version } : event
}
const unreachable = (error) => [
  { code: 'unavailable', message: errorText(error), severity: 'block' },
]
// A write refused after its tap: the reason in the event's own panel, or a
// toast when the panel shows something else by then.
function refuse(event, constraints) {
  if (selectedEvent.value && eventKey(selectedEvent.value) === eventKey(event))
    panelConstraints.value = constraints
  else toast.error(constraints.map((row) => row.message).join(' '))
}

function taskShown(key) {
  return (
    events.value.find((row) => row.kind === 'task' && row.id === key) || null
  )
}
// A pendiente drawn again from its row: the chip and, when open, its panel.
function setTask(key, row) {
  const next = taskToEvent(row, timeZone.value)
  if (row.pending) Object.assign(next, { pending: true, draggable: false })
  events.value = events.value.map((event) =>
    event.kind === 'task' && event.id === key ? next : event,
  )
  if (selectedEvent.value?.kind === 'task' && selectedEvent.value.id === key)
    selectedEvent.value = next
}
/** usePendienteActions' replace: the patch on screen → what puts it back. */
function replaceTask(key, patch) {
  const shown = taskShown(key)
  if (!shown) return () => {}
  const before = shown.task
  touchDay(before.date, patch.date)
  setTask(key, { ...before, ...patch })
  const kept = Object.fromEntries(
    Object.keys(patch).map((name) => [name, before[name]]),
  )
  return () => {
    const now = taskShown(key)
    if (now) setTask(key, { ...now.task, ...kept })
  }
}
/** usePendienteActions' place: a new pendiente of mine drawn still saving → what takes the server's row in its place. */
function placeTask(temp) {
  if (!wantTasks.value || !temp.mine || !temp.date) return null
  const event = {
    ...taskToEvent(temp, timeZone.value),
    pending: true,
    draggable: false,
  }
  touchDay(temp.date)
  events.value = [...events.value, event]
  return (real) => {
    const rows = events.value.filter((row) => row.id !== event.id)
    events.value = real?.name
      ? [
          ...rows,
          taskToEvent({ ...temp, ...real, pending: false }, timeZone.value),
        ]
      : rows
  }
}
// A teammate's new event shows marked for a moment, as a new row does in the lists.
let freshTimer = 0
function markFresh(before) {
  if (!before.size) return
  const added = events.value.filter(
    (row) => !row.pending && !before.has(eventKey(row)),
  )
  if (!added.length) return
  const keys = new Set(added.map(eventKey))
  events.value = events.value.map((row) =>
    keys.has(eventKey(row)) ? { ...row, fresh: true } : row,
  )
  clearTimeout(freshTimer)
  freshTimer = setTimeout(
    () =>
      (events.value = events.value.map((row) =>
        row.fresh ? { ...row, fresh: false } : row,
      )),
    4000,
  )
}

const selectedEvent = ref(null)
const panelOpen = computed(() => Boolean(selectedEvent.value))
// Sources with a panel projection (`doco.agenda.api.sources().canDetail`): Event always has
// one; a source from another app adds the fields and the way back to its record.
function canDetail(source) {
  if (source === 'Event') return true
  return Boolean(
    caps.value?.sources?.find((row) => row.key === source)?.canDetail,
  )
}
function select(event, rect = null) {
  closeQuick()
  anchorRect.value = rect
  setState({ event: eventKey(event) })
}
function closePanel() {
  if (state.value.event) setState({ event: '' })
}
let detailRequest = 0
// The event the detail on screen belongs to.
let detailKey = ''
async function syncSelection() {
  const key = state.value.event
  if (!key) {
    detailRequest++
    detailLoading.value = false
    selectedEvent.value = null
    detail.value = null
    detailKey = ''
    panelConstraints.value = []
    return
  }
  const found = events.value.find((event) => eventKey(event) === key)
  const parsed = parseEventKey(key)
  if (selectedEvent.value && eventKey(selectedEvent.value) !== key)
    panelConstraints.value = []
  selectedEvent.value =
    found ||
    (selectedEvent.value && eventKey(selectedEvent.value) === key
      ? selectedEvent.value
      : null)
  if (!parsed || !canDetail(parsed.source)) {
    detail.value = null
    detailKey = ''
    return
  }
  // Never render one source's detail under another source's event while it
  // loads; the same event's detail stays on screen while it is read again.
  const again = Boolean(detail.value) && detailKey === key
  if (!again) detail.value = null
  const request = ++detailRequest
  const from = writes.readFrom()
  detailLoading.value = !again
  detailError.value = ''
  try {
    const data = await eventDetail(parsed.source, parsed.id)
    if (request !== detailRequest) return
    // A tap on this event since the read started: the read after its run says.
    if (again && !writes.isFresh(from)) return
    if (data?.constraints) {
      detailError.value = data.constraints[0].message
      return
    }
    detail.value = data
    detailKey = key
    if (!selectedEvent.value) selectedEvent.value = data
  } catch (error) {
    // A read again that fails keeps what is on screen.
    if (request === detailRequest && !again)
      detailError.value = errorText(error)
  } finally {
    if (request === detailRequest) detailLoading.value = false
  }
}
watch(() => state.value.event, syncSelection)

const panelProps = computed(() => ({
  event: selectedEvent.value,
  detail: detail.value,
  loading: detailLoading.value,
  error: detailError.value,
  timeZone: timeZone.value,
  locale,
  hour12,
  busy: busy.value,
  color: selectedEvent.value ? colorOf(selectedEvent.value) : '',
  calendar: selectedEvent.value ? calendarName(selectedEvent.value) : '',
  people: reassignable(selectedEvent.value),
  returnTo: agendaPath(),
  constraints: panelConstraints.value.length
    ? panelConstraints.value
    : moveGuard.value && eventKey(moveGuard.value.event) === state.value.event
      ? moveGuard.value.constraints
      : [],
}))
const panelHandlers = {
  close: closePanel,
  reschedule: () => openEdit(selectedEvent.value, { focusTimes: true }),
  edit: () => openEdit(selectedEvent.value),
  status: (action) => changeStatus(selectedEvent.value, action),
  'request-change': () => openPropose(selectedEvent.value),
  'guard-action': (id) =>
    moveGuard.value ? guardAction(id) : panelGuardAction(id),
  'dismiss-guard': () => {
    panelConstraints.value = []
    moveGuard.value = null
  },
  'open-turnos': openTurnos,
  reload: syncSelection,
  'copy-link': copyLink,
  color: (hex) => recolor(selectedEvent.value, hex),
  'task-done': () => taskStatus(selectedEvent.value, 'complete'),
  'task-reopen': () => taskStatus(selectedEvent.value, 'reopen'),
  'open-task': () =>
    selectedEvent.value &&
    router.push(taskRoute(selectedEvent.value, agendaPath())),
  'open-native': () => commonAction('open_native', selectedEvent.value),
  reassign: (id) => reassign(selectedEvent.value, id),
  'cita-action': (id) => runCitaAction(id),
  'cita-move': (slot) => doMove(selectedEvent.value, slot),
  'cita-message': (purpose) => openCitaMessage(purpose),
  // a reschedule that hits a setup problem opens the settings at its section
  'cita-settings': (section) => openCitaSettings(section),
  'follow-up': () => followUp(selectedEvent.value),
}
// Who an event can go to: the other doctors of the clinic, or (for a workshop manager,
// who also sees «Sin asignar») the other technicians. The server still decides.
function reassignable(event) {
  if (!event || !PER_RESOURCE[event.source] || !event.draggable) return []
  const people = (resources.value[event.source] || []).filter(
    (row) => row.active !== false,
  )
  if (
    event.source === 'Taller' &&
    !people.some((row) => row.id === '__unassigned__')
  )
    return []
  return people.map((row) => ({
    id: row.id,
    label: row.id === '__unassigned__' ? __('Unassigned') : row.title,
  }))
}
// The event goes to the other person's calendar at the tap, and says so.
function reassign(event, id) {
  const current = (event?.sourceResourceIds || event?.resourceIds || [])[0]
  if (!event || !id || id === current) return
  const key = eventKey(event)
  const before = {
    sourceResourceIds: event.sourceResourceIds,
    resourceIds: event.resourceIds,
  }
  const name = reassignable(event).find((row) => row.id === id)?.label || id
  let saved = null
  patchLocal(event, { sourceResourceIds: [id], resourceIds: [id] })
  panelConstraints.value = []
  touch(event.source, event)
  const said = toast.success(__('Assigned to {0}', [name]), {
    action: {
      label: __('Undo'),
      onClick: () =>
        reassign(
          events.value.find((row) => eventKey(row) === key) ||
            (saved && { ...saved, source: event.source }) ||
            event,
          current,
        ),
    },
    duration: 8000,
  })
  const putBack = () => {
    toast.dismiss?.(said)
    patchLocal(event, before)
  }
  return queue(recordName(event), async () => {
    try {
      const result = await moveEvent(
        { ...latest(event), sourceResourceIds: [id], resourceIds: [id] },
        { start: event.start, end: event.end },
      )
      if (result?.constraints) {
        putBack()
        return refuse(event, result.constraints)
      }
      saved = result
      if (eventKey(result) === key)
        patchLocal(event, { version: result.version })
    } catch (error) {
      putBack()
      refuse(event, unreachable(error))
    }
  })
}

const citaForm = ref(null)
const citaSettingsOpen = ref(false)
const citaSettingsSection = ref('')
// Opened from the «Nueva cita» gate: once booking is possible, back to the form.
const citaSettingsReturn = ref(false)
watch(citaSettingsOpen, (open) => {
  if (open) return
  citaSettingsSection.value = ''
  citaSettingsReturn.value = false
})
function openCitaSettings(section = '', fromGate = false) {
  citaForm.value = null
  citaSettingsSection.value = section
  citaSettingsReturn.value = fromGate
  citaSettingsOpen.value = true
}
async function savedCitaSettings(result) {
  const back = citaSettingsReturn.value && !result?.problems?.length
  await refreshCitas()
  if (!back) return
  citaSettingsOpen.value = false
  openCitaForm()
}
let citaFormKey = 0
// Where Taller sends the worker back after «Recibir equipo» (this view, this cita).
function agendaPath() {
  const { done: _done, ...query } = route.query
  return `/crm${router.resolve({ path: route.path, query }).fullPath}`
}
// A pointer outside, Escape or a swipe-down closes the dialog through the same
// close path as its Cancel button: a pristine form closes, a draft asks first.
// While the form is saving (`busy`) a stray click must not throw the request away.
function sheetProps(title) {
  return phone.value
    ? { open: true, dismissible: !busy.value, title: '' }
    : { open: true, title, size: 'xl', dismissible: !busy.value }
}
function openCitaForm(initial = {}) {
  citaForm.value = reactive({
    key: ++citaFormKey,
    initial,
    constraints: [],
    requestId: requestId(),
  })
}
// A booking tells the customer: the form waits for the server's yes, and the
// read after it is the queue's one quiet read.
async function saveCita(payload) {
  const current = citaForm.value
  if (!current) return
  busy.value = true
  touch('Event')
  try {
    await writes.run(async () => {
      try {
        const result = await bookCita({
          ...payload,
          requestId: current.requestId,
        })
        if (result?.constraints)
          return (current.constraints = result.constraints)
        touch('Event', result)
        if (citaForm.value === current) citaForm.value = null
        if (result.event) setState({ event: `Event:${result.event}` })
        toast.success(__('Appointment booked for {0}', [result.customer]))
      } catch (error) {
        current.constraints = unreachable(error)
      }
    })
  } finally {
    busy.value = false
  }
}
// What a cita's outcome shows at the tap: its state and the event's chip.
const CITA_AFTER = {
  arrived: { state: 'done', status: 'Done' },
  no_show: { state: 'missed', status: 'Missed' },
  cancel: { state: 'cancelled', status: 'Cancelled' },
}
// «Llegó», «No vino», «Cancelar cita» (after its own confirmation) show at the
// tap; whatever the customer is told leaves only once the server takes it.
function runCitaAction(id) {
  const cita = detail.value?.cita
  const event = selectedEvent.value
  const after = CITA_AFTER[id]
  if (!cita || !event || !after) return
  const before = { cita, status: event.status }
  const showCita = (value) => {
    if (detail.value?.cita?.name === cita.name)
      detail.value = { ...detail.value, cita: value }
  }
  showCita({ ...cita, state: after.state, actions: [] })
  patchLocal(event, { status: after.status })
  panelConstraints.value = []
  touch(event.source, event)
  const putBack = () => {
    showCita(before.cita)
    patchLocal(event, { status: before.status })
  }
  return queue(recordName(event), async () => {
    try {
      const result = await citaAction(cita, id)
      if (result?.constraints) {
        putBack()
        return refuse(event, result.constraints)
      }
      showCita(result)
      const messages = {
        arrived: __('Marked as arrived'),
        no_show: __('Marked as did not come'),
        cancel: __('Appointment cancelled'),
      }
      toast.success(messages[id])
    } catch (error) {
      putBack()
      refuse(event, unreachable(error))
    }
  })
}
// A search result from any Agenda source: unhide its calendar if needed, jump to its day in the site zone, and open its card.
function openFound(row) {
  const key = calendarKey(row)
  const cal = calendars.value.find((entry) => entry.key === key)
  if (cal && !cal.visible && !cal.blocked) {
    const changes = [[key, false]]
    if (cal.parent) changes.push([cal.parent, false])
    setHidden(changes)
  }
  const date = row.start
    ? wallParts(row.start, timeZone.value).date
    : String(row.starts_on || '').slice(0, 10)
  const next = {
    ...(date ? { date } : {}),
    view: state.value.view === 'list' ? 'list' : state.value.view,
    event: row.source ? eventKey(row) : `Event:${row.name}`,
  }
  if (
    state.value.calendars &&
    !state.value.calendars.includes(key) &&
    !(cal?.parent && state.value.calendars.includes(cal.parent))
  ) {
    next.calendars = [...state.value.calendars, key]
  }
  anchorRect.value = null
  setState(next)
}
async function copyLink() {
  const link = shareLink(state.value, selectedEvent.value)
  try {
    await navigator.clipboard.writeText(link)
    toast.success(__('Link copied'))
  } catch {
    toast.info(link)
  }
}
async function openCitaMessage(purpose) {
  const cita = detail.value?.cita
  if (!cita) return
  try {
    const link = await citaMessageLink(cita.name, purpose)
    if (link?.constraints) return (panelConstraints.value = link.constraints)
    if (link?.url) window.open(link.url, '_blank', 'noopener')
    else if (link?.reason) toast.error(link.reason)
  } catch (error) {
    toast.error(errorText(error))
  }
}
async function refreshCitas() {
  const answer = await loadAgendaBoot({ refresh: true })
  cache.clear()
  caps.value = answer.caps
  tasksEnabled.value = answer.tasks
  await load()
}
// Context from other screens: ?new_cita=1&contact=&contact_label=&conversation=,
// ?cita=<Appointment> (the Desk list/form), Taller's return ?done=Appointment:<name>
// and ?settings=citas[&section=<SETUP_SECTIONS section>] (Taller's «Configurar citas»).
async function openCitaFromQuery() {
  const query = route.query
  const rest = { ...query }
  if (query.settings === 'citas') {
    const section = Object.values(SETUP_SECTIONS).find(
      (row) => row.section === query.section,
    )
    openCitaSettings(section?.section || '')
    delete rest.settings
    delete rest.section
  }
  if (query.new_cita === '1' && !citas.value.canBook) {
    delete rest.new_cita
    toast.error(
      citas.value.available
        ? __('You cannot book appointments. Ask your manager for access.')
        : __('Online appointments are not available on this site yet.'),
    )
  } else if (query.new_cita === '1') {
    openCitaForm({
      contact:
        typeof query.contact === 'string'
          ? {
              name: query.contact,
              label: String(query.contact_label || query.contact).slice(0, 140),
            }
          : null,
      conversation:
        typeof query.conversation === 'string' ? query.conversation : '',
    })
    for (const key of ['new_cita', 'contact', 'contact_label', 'conversation'])
      delete rest[key]
  }
  const done = doneCita(query)
  if (done) {
    delete rest.done
    toast.success(__('Device received. The appointment is marked as attended.'))
    await readAgain('Event')
  }
  if (typeof query.cita === 'string' && query.cita) {
    delete rest.cita
    try {
      const cita = await getCita(query.cita)
      if (cita?.event) {
        const date = cita.start
          ? new Intl.DateTimeFormat('en-CA', {
              timeZone: timeZone.value,
            }).format(new Date(cita.start))
          : state.value.date
        router.replace({
          query: stateQuery(
            { ...state.value, date, event: `Event:${cita.event}` },
            rest,
          ),
        })
        return
      }
    } catch (error) {
      toast.error(errorText(error))
    }
  }
  if (Object.keys(rest).length !== Object.keys(query).length)
    router.replace({ query: rest })
}

// The event as the tap leaves it, on the calendar and in its open panel.
function patchLocal(event, patch) {
  const key = eventKey(event)
  events.value = events.value.map((row) =>
    eventKey(row) === key ? { ...row, ...patch } : row,
  )
  if (selectedEvent.value && eventKey(selectedEvent.value) === key)
    selectedEvent.value = { ...selectedEvent.value, ...patch }
}
const moveHint = computed(() =>
  moveGuard.value
    ? __('«{0}» to {1}', [
        moveGuard.value.event.title,
        formatWhen(moveGuard.value.times.start, timeZone.value, locale, hour12),
      ])
    : '',
)
// The event stays where it was dropped; a refusal puts it back with the reason.
function doMove(
  event,
  times,
  { scope = 'single', confirm = 0, undo = false } = {},
) {
  const key = eventKey(event)
  const previous = { start: event.start, end: event.end }
  patchLocal(event, times)
  touch(event.source, event, { ...event, ...times })
  return queue(recordName(event), async () => {
    const target = latest(event)
    try {
      const result = event.allDay
        ? await updateEvent(
            target,
            { start: times.start, end: times.end, allDay: true },
            confirm,
          )
        : await moveEvent(target, times, { scope, confirm })
      if (result?.constraints) {
        patchLocal(event, previous)
        moveGuard.value = {
          event,
          times,
          scope,
          constraints: result.constraints,
        }
        return
      }
      moveGuard.value = null
      if (eventKey(result) === key)
        patchLocal(event, { version: result.version })
      else if (state.value.event === key) setState({ event: eventKey(result) })
      if (!undo)
        toast.success(
          __('Moved to {0}', [
            formatWhen(result.start, timeZone.value, locale, hour12),
          ]),
          {
            action: {
              label: __('Undo'),
              onClick: () =>
                doMove(
                  events.value.find((row) => eventKey(row) === key) || {
                    ...result,
                    source: event.source,
                  },
                  previous,
                  { scope, confirm: 1, undo: true },
                ),
            },
            duration: 8000,
          },
        )
    } catch (error) {
      patchLocal(event, previous)
      moveGuard.value = {
        event,
        times,
        scope,
        constraints: unreachable(error),
      }
    }
  })
}
function moveDays(event, delta) {
  if (event.kind === 'task')
    return moveTask(event, shiftCalendarDate(event.date, delta))
  if (event.allDay) {
    const span = eventDates(event, timeZone.value)
    return doMove(event, {
      start: wallInstant(
        shiftCalendarDate(span.first, delta),
        0,
        timeZone.value,
      ),
      end: wallInstant(
        shiftCalendarDate(span.last, delta),
        1440,
        timeZone.value,
      ),
    })
  }
  const target = shiftCalendarDate(
    wallParts(event.start, timeZone.value).date,
    delta,
  )
  const times = moveToDateTimes(event, target, timeZone.value)
  if (times) return doMove(event, times)
}
// A pendiente's tap goes through the shared pendiente actions (fila=0, the
// version chain, put back with the reason); its live echo reads nothing.
// `to` is a day, or {date, minutes} from the grid: the pendiente stays where it
// landed. A timed pendiente keeps its hour when only its day changes and goes
// through the editor's writer (it saves the time).
function moveTask(event, to) {
  const row = taskShown(event.id)?.task || event.task
  if (!row) return
  if (typeof to === 'string' && !event.timed) return actions.reschedule(row, to)
  const values =
    typeof to === 'string'
      ? { date: to }
      : { date: to.date, time: clockText(to.minutes) }
  return moveTimedTask(row, values)
}
function moveTimedTask(row, values, said = true) {
  const key = `${row.doctype}:${row.name}`
  const before = {
    date: row.date,
    time: String(row.time || '').slice(0, 5),
  }
  if (
    values.date === before.date &&
    (values.time ?? before.time) === before.time
  )
    return
  const back = 'time' in values ? before : { date: before.date }
  const shown = said
    ? toast.success(__('Task moved'), {
        action: {
          label: __('Undo'),
          onClick: () => {
            const now = taskShown(key)?.task
            if (now) moveTimedTask(now, back, false)
          },
        },
        duration: 8000,
      })
    : null
  // A refusal takes «Pendiente movido» with it; the actions' toast says why.
  return actions.edit(row, values, values, {
    refused: () => {
      if (shown != null) toast.dismiss?.(shown)
      return false
    },
  })
}
// «Marcar como hecha» / «Reabrir»: the panel answers at the tap; the server's
// reasoned «no» puts the pendiente back with the reason in its panel. A lost
// answer, or a panel on something else by then, gets the actions' own toast:
// its «Reintentar» sends the same request again.
function taskStatus(event, action) {
  const row = event?.task && (taskShown(event.id)?.task || event.task)
  if (!row) return
  panelConstraints.value = []
  const refused = (reason, error) => {
    if (
      !['conflict', 'permission', 'error'].includes(reason.kind) ||
      (error && answerLost(error, reason.kind)) ||
      selectedEvent.value?.id !== event.id
    )
      return false
    panelConstraints.value = [
      {
        code: TASK_REFUSAL[reason.kind] || 'refused',
        message: reason.detail || reason.title,
        severity: 'block',
      },
    ]
  }
  return action === 'complete'
    ? actions.complete(row, { refused, said: __('Marked as done') })
    : actions.reopen(row, { refused })
}
// A pendiente's refusal in its panel: someone saved it first (reload), no
// access (the reason alone: reloading cannot grant it), or another refusal.
const TASK_REFUSAL = { conflict: 'changed', permission: 'forbidden' }
// The swatch is picked at the tap.
function recolor(event, hex) {
  if (!event || event.kind === 'task' || event.source !== 'Event') return
  const key = eventKey(event)
  const before = event.color
  patchLocal(event, { color: hex || '' })
  panelConstraints.value = []
  touch(event.source, event)
  return queue(recordName(event), async () => {
    try {
      const result = await updateEvent(latest(event), { color: hex || '' })
      if (result?.constraints) {
        patchLocal(event, { color: before })
        return refuse(event, result.constraints)
      }
      if (eventKey(result) === key)
        patchLocal(event, { version: result.version })
      else if (state.value.event === key) setState({ event: eventKey(result) })
    } catch (error) {
      patchLocal(event, { color: before })
      refuse(event, unreachable(error))
    }
  })
}

async function guardAction(id) {
  const guard = moveGuard.value
  if (!guard) return
  if (id === 'confirm')
    return doMove(guard.event, guard.times, { scope: guard.scope, confirm: 1 })
  if (id === 'move_series')
    return doMove(guard.event, guard.times, { scope: 'series' })
  if (id === 'retry') {
    await readAgain(guard.event.source)
    const fresh = events.value.find(
      (event) => eventKey(event) === eventKey(guard.event),
    )
    if (!fresh) {
      moveGuard.value = null
      return toast.error(__('This event is no longer in the agenda.'))
    }
    return doMove(fresh, guard.times, { scope: guard.scope })
  }
  moveGuard.value = null
  if (id === 'pick_time' || id === 'edit')
    return openEdit(guard.event, { times: guard.times })
  if (id === 'request_change') return openPropose(guard.event, guard.times)
  if (id === 'open') return select(guard.event)
  return commonAction(id, guard.event)
}
function panelGuardAction(id) {
  panelConstraints.value = []
  if (id === 'retry' || id === 'refresh') return load({ again: true })
  if (id === 'request_change') return openPropose(selectedEvent.value)
  if (id === 'edit' || id === 'pick_time') return openEdit(selectedEvent.value)
  return commonAction(id, selectedEvent.value)
}
const shorterView = () => setView(state.value.view === 'month' ? 'week' : 'day')
function problemAction(id) {
  if (id === 'shorter_range') return shorterView()
  return load({ again: true })
}
function commonAction(id, event) {
  if (id === 'open_native' && event) {
    const name = (event.seriesId || event.id).split('@')[0]
    return window.open(
      `/app/event/${encodeURIComponent(name)}`,
      '_blank',
      'noopener',
    )
  }
  if (id === 'open_turnos') return openTurnos()
  if (id === 'request_access') return copyAccessRequest()
  if (id === 'shorter_range') return shorterView()
  return load({ again: true })
}
function openTurnos() {
  window.location.assign('/app/asistencia?v=turnos')
}
async function copyAccessRequest() {
  const text = __(
    'I need access to the Agenda (Event read and create) to schedule my work. Please review my permissions.',
  )
  try {
    await navigator.clipboard.writeText(text)
    copied.value = __('Request copied. Share it with your manager.')
  } catch {
    copied.value = text
  }
}

// Optimistic: the card turns done (or reopens) at once; a refusal puts it back.
const STATUS_AFTER = {
  complete: 'Done',
  cancel: 'Cancelled',
  reopen: 'Scheduled',
}
function changeStatus(event, action) {
  const key = eventKey(event)
  const before = event.status
  patchLocal(event, { status: STATUS_AFTER[action] || before })
  panelConstraints.value = []
  touch(event.source, event)
  return queue(recordName(event), async () => {
    try {
      const result = await setStatus(latest(event), action)
      if (result?.constraints) {
        patchLocal(event, { status: before })
        return refuse(event, result.constraints)
      }
      if (eventKey(result) === key)
        patchLocal(event, { version: result.version })
      if (action === 'cancel' && state.value.event === key) closePanel()
      const messages = {
        complete: __('Marked as done'),
        cancel: __('Event cancelled'),
        reopen: __('Event reopened'),
      }
      toast.success(messages[action], {
        ...(action !== 'reopen'
          ? {
              action: {
                label: __('Undo'),
                onClick: () =>
                  changeStatus(
                    events.value.find((row) => eventKey(row) === key) || {
                      ...result,
                      source: event.source,
                    },
                    'reopen',
                  ),
              },
            }
          : {}),
        duration: 8000,
      })
    } catch (error) {
      patchLocal(event, { status: before })
      refuse(event, unreachable(error))
    }
  })
}
// After a visit or a call: the next one, a week later at the same time, with the same
// person and record.
function followUp(event) {
  if (!event || !canCreate.value) return
  const week = 7 * 24 * 3600 * 1000
  const start = new Date(Date.parse(event.start) + week).toISOString()
  const end = new Date(Date.parse(event.end) + week).toISOString()
  const base = detail.value && eventKey(detail.value) === eventKey(event)
  const context = {
    title: __('Follow-up: {0}', [event.title]).slice(0, 140),
    reference: base ? detail.value.reference || null : null,
    attendees: base
      ? (detail.value.attendees || [])
          .filter((row) => ['Contact', 'User'].includes(row.doctype))
          .map((row) => ({
            doctype: row.doctype,
            name: row.name,
            label: row.label || row.name,
          }))
      : [],
    location: event.location || '',
  }
  closePanel()
  openQuick({ start, end, allDay: Boolean(event.allDay) }, context)
}

let quickKey = 0
const draftShown = computed(() => quick.value?.draft || null)
function startCreate(slot) {
  if (!canCreate.value) return
  closePanel()
  openQuick(slot)
}
// The quick card (a popover beside the slot on a desk, a sheet at the thumb on a
// phone): what was pressed sets the time, the screen it came from sets who and what.
function openQuick(slot, context = null, kind = 'event') {
  if (!canCreate.value && kind === 'event') return
  quick.value = reactive({
    key: ++quickKey,
    rect: phone.value ? null : slot.rect || null,
    draft: {
      start: slot.start,
      end: slot.end,
      allDay: Boolean(slot.allDay),
      kind,
      title: context?.title || '',
      location: context?.location || '',
    },
    context,
    constraints: [],
    requestId: requestId(),
    last: null,
  })
}
// A sensible start on a day: the next half hour today, 9:00 on another day, moved past
// whatever already takes that time.
function guessStart(date) {
  const duration = prefs.defaultDuration * 60000
  let start = Date.parse(
    date === todayDate.value
      ? nextHalfHour()
      : wallToInstant(date, '09:00', timeZone.value),
  )
  const busyRows = visibleEvents.value.filter(
    (row) =>
      row.kind !== 'task' &&
      !['shift', 'my_shift'].includes(row.kind) &&
      !row.allDay &&
      row.status !== 'Cancelled',
  )
  const dayEnd = Date.parse(wallToInstant(date, '21:00', timeZone.value))
  for (let step = 0; step < 24; step++) {
    const clash = busyRows.find(
      (row) =>
        Date.parse(row.start) < start + duration && Date.parse(row.end) > start,
    )
    if (!clash) break
    const quarter = 15 * 60000
    const next = Math.ceil(Date.parse(clash.end) / quarter) * quarter
    if (next + duration > dayEnd) break
    start = next
  }
  return {
    start: new Date(start).toISOString(),
    end: new Date(start + duration).toISOString(),
  }
}
function createOnDay(date, rect = null) {
  startCreate({ ...guessStart(date), allDay: false, rect })
}
function closeQuick() {
  quick.value = null
}
// The quick card closes at the tap with the event or the pendiente drawn, still
// saving; a refusal opens it again on what was typed, with the reason.
function reopenQuick(current, constraints) {
  if (quick.value && quick.value !== current)
    return toast.error(constraints.map((row) => row.message).join(' '))
  current.constraints = constraints
  current.key = ++quickKey
  quick.value = current
}
function saveQuick(payload, confirm = 0) {
  const current = quick.value
  if (!current) return
  current.last = payload
  current.draft = {
    ...current.draft,
    kind: payload.kind,
    title: payload.title,
    location: payload.location,
    color: payload.color,
    start: payload.start,
    end: payload.end,
    allDay: payload.allDay,
    priority: payload.priority,
    notes: payload.notes,
    assignedTo: payload.assignedTo,
    assignedName: payload.assignedName,
  }
  quick.value = null
  if (payload.kind === 'task') return saveQuickTask(current, payload)
  const pending = {
    id: `pending-${current.requestId}`,
    source: 'Event',
    kind: 'event',
    title: payload.title,
    start: payload.start,
    end: payload.end,
    allDay: payload.allDay,
    location: payload.location,
    color: payload.color || undefined,
    status: 'Scheduled',
    timeZone: timeZone.value,
    resourceIds: [],
    draggable: false,
    canEdit: false,
    pending: true,
  }
  const drop = () =>
    (events.value = events.value.filter((row) => row.id !== pending.id))
  events.value = [...events.value, pending]
  touch('Event', payload)
  return queue('', async () => {
    let result
    try {
      result = await createEvent('Event', {
        title: payload.title,
        start: payload.start,
        end: payload.end,
        allDay: payload.allDay,
        location: payload.location,
        attendees: current.context?.attendees || [],
        ...(current.context?.reference
          ? { reference: current.context.reference }
          : {}),
        reminders: [{ type: 'Notification', before: 10, interval: 'minutes' }],
        ...(payload.color ? { color: payload.color } : {}),
        ...(sync.value?.google?.connected && !prefs.syncGoogle
          ? { syncGoogle: false }
          : {}),
        requestId: current.requestId,
        confirm,
      })
    } catch (error) {
      drop()
      return reopenQuick(current, unreachable(error))
    }
    if (result?.constraints) {
      drop()
      return reopenQuick(current, result.constraints)
    }
    made(recordName(result))
    if (current.context?.fromRecord && returnTo.value) return returnDone(result)
    swapPending(pending.id, result)
    toast.success(__('Event saved'), {
      action: {
        label: __('Open', null, 'Open a record'),
        onClick: () => select(result),
      },
      duration: 6000,
    })
  })
}
// A saved event takes the place of the one drawn while it saved.
function swapPending(id, result) {
  const rows = events.value.filter((row) => row.id !== id)
  events.value = result?.id ? [...rows, { source: 'Event', ...result }] : rows
}
function saveQuickTask(current, payload) {
  const me = sessionUser()
  const temp = tempRow(
    {
      doctype: 'ToDo',
      description: payload.title,
      date: payload.date,
      time: payload.time || null,
      priority: payload.priority,
      mine: !payload.assignedTo || payload.assignedTo === me,
    },
    todayDate.value,
  )
  const args = taskArgs({
    title: payload.title,
    date: payload.date,
    time: payload.time,
    reference: current.context?.reference,
    assignedTo: payload.assignedTo,
    priority: payload.priority,
    notes: payload.notes,
  })
  return actions
    .create(args, temp, {
      ticket: { id: current.requestId },
      refused: (reason, error) => {
        // Only a lost answer goes again as the same request.
        if (!(error && answerLost(error, reason.kind)))
          current.requestId = requestId()
        reopenQuick(current, [
          {
            code: 'unavailable',
            message: reason.detail || reason.title,
            severity: 'block',
          },
        ])
      },
    })
    .then((answer) => {
      if (!answer) return
      made(answer.row?.name)
      toast.success(__('Task saved'), {
        action: {
          label: __('Open task'),
          onClick: () =>
            answer.row &&
            router.push(taskRoute({ task: answer.row }, agendaPath())),
        },
        duration: 6000,
      })
    })
}
function quickGuardAction(id) {
  const current = quick.value
  if (!current) return
  if (id === 'confirm') return saveQuick(current.last, 1)
  if (id === 'pick_time') return (current.constraints = [])
  if (id === 'retry') return saveQuick(current.last)
  return commonAction(id, null)
}
function quickMore(payload) {
  const current = quick.value
  quick.value = null
  if (payload.kind === 'task') {
    // The full sheet every other source uses, carrying what the card already knows.
    taskSheetUsed.value = true
    taskSheet.value = {
      title: payload.title,
      date: payload.date,
      time: payload.time || '',
      priority: payload.priority,
      notes: payload.notes,
      assigned_to: payload.assignedTo || '',
      assigned_name: payload.assignedName || '',
      reference_type: current?.context?.reference?.doctype || '',
      reference_name: current?.context?.reference?.name || '',
      reference_label: current?.context?.reference?.label || '',
    }
    return
  }
  openCreate({
    title: payload.title,
    start: payload.start,
    end: payload.end,
    allDay: payload.allDay,
    location: payload.location,
    color: payload.color,
    ...(current?.context || {}),
  })
}
// A pendiente saved from the full sheet: drawn at the tap on the page's queue
// (none when it went to a coworker), and its native record is one tap away.
function afterTaskSheet(row) {
  made(row?.name)
  taskSheet.value = null
  toast.success(__('Task saved'), {
    action: {
      label: __('Open task'),
      onClick: () => row && router.push(taskRoute({ task: row }, agendaPath())),
    },
    duration: 6000,
  })
}

let formKey = 0
function nextHalfHour() {
  const ms = 30 * 60 * 1000
  return new Date(Math.ceil(Date.now() / ms) * ms).toISOString()
}
function openForm(mode, initial, event = null) {
  form.value = reactive({
    key: ++formKey,
    mode,
    initial,
    event,
    constraints: [],
    requestId: requestId(),
    confirmDiscard: false,
    lastPayload: null,
    loadError: '',
    times: null,
  })
}
function openCreate(extra = {}) {
  closeQuick()
  const start = extra.start || nextHalfHour()
  const end =
    extra.end ||
    new Date(Date.parse(start) + prefs.defaultDuration * 60000).toISOString()
  openForm('create', {
    title: '',
    attendees: [],
    reminders: [{ type: 'Notification', before: 10, interval: 'minutes' }],
    ...extra,
    start,
    end,
  })
}
function openEdit(event, { times } = {}) {
  if (!event) return
  openForm('edit', null, event)
  form.value.times = times || null
  loadEditForm(form.value)
}
async function loadEditForm(current) {
  current.loadError = ''
  const event = current.event
  let base =
    detail.value && eventKey(detail.value) === eventKey(event)
      ? detail.value
      : null
  if (!base) {
    try {
      const data = await eventDetail(event.source, event.id)
      if (data?.constraints) throw new Error(data.constraints[0].message)
      if (eventKey({ ...data, source: event.source }) !== eventKey(event))
        throw new Error(__('This event changed. Refresh the agenda.'))
      base = data
    } catch (error) {
      if (form.value === current) current.loadError = errorText(error)
      return
    }
  }
  if (form.value !== current) return
  const times = current.times
  current.event = { ...event, version: base.version || event.version }
  current.initial = {
    title: base.title,
    start: times?.start || event.start,
    end: times?.end || event.end,
    allDay: base.allDay,
    location: base.location || '',
    description: base.description || '',
    attendees: base.attendees || [],
    reminders: base.reminders || [],
    reference: base.reference || null,
    repeat: base.repeat?.on || '',
    repeatTill: base.repeat?.till || '',
    repeatDays: base.repeat?.days || [],
    visibility: base.visibility || 'private',
    color: base.color || '',
  }
}
function openPropose(event, times) {
  if (!event) return
  openForm(
    'propose',
    {
      title: event.title,
      start: times?.start || event.start,
      end: times?.end || event.end,
    },
    event,
  )
}
const formTitle = computed(() =>
  form.value?.mode === 'edit'
    ? __('Edit event')
    : form.value?.mode === 'propose'
      ? __('Propose another time')
      : __('New event'),
)
// The dialog header's X emits update:open(false); each container wires it to
// the same close path as its in-form Close/Cancel button.
const eventFormRef = ref(null)
const formContainerProps = computed(() =>
  phone.value
    ? { open: true, dismissible: !busy.value, title: '' }
    : {
        open: true,
        title: formTitle.value,
        size: 'xl',
        dismissible: !busy.value,
      },
)
function closeForm(dirty) {
  if (dirty && form.value) form.value.confirmDiscard = true
  else form.value = null
}

// Created from another screen (?return_to=): back there, telling it what was made.
function returnDone(result) {
  const done = `Event:${(result.seriesId || result.id).split('@')[0]}`
  const url = new URL(returnTo.value, window.location.origin)
  url.searchParams.set('done', done)
  const target = `${url.pathname}${url.search}${url.hash}`
  if (target.startsWith('/crm/')) router.push(target.slice(4))
  else window.location.assign(target)
}
// «Guardar» closes the form at the tap with the event drawn, still saving; a
// refusal opens it again on what was typed, with the reason. A proposal to the
// organizer waits for the server.
function saveForm(payload, confirm = 0) {
  const current = form.value
  if (!current) return
  current.lastPayload = payload
  if (current.mode === 'propose') return sendProposal(current, payload)
  const editing = current.mode === 'edit'
  const body = { ...payload }
  if (!editing && sync.value?.google?.connected && !prefs.syncGoogle)
    body.syncGoogle = false
  // Plain values only: a structured clone refuses the reactive rows inside.
  current.typed = JSON.parse(JSON.stringify(eventFormRef.value?.form || null))
  current.confirmDiscard = false
  form.value = null
  const drawn = editing
    ? drawEdit(current.event, payload)
    : drawNew(current, payload)
  return queue(editing ? recordName(current.event) : '', async () => {
    try {
      const result = editing
        ? await updateEvent(latest(current.event), body, confirm)
        : await createEvent('Event', {
            ...body,
            requestId: current.requestId,
            confirm,
          })
      if (result?.constraints) {
        drawn.putBack()
        return reopenForm(current, result.constraints)
      }
      drawn.saved(result)
      if (!editing) made(recordName(result))
      if (!editing && returnTo.value) return returnDone(result)
      toast.success(
        editing ? __('Changes saved') : __('Event saved'),
        editing
          ? {}
          : {
              action: {
                label: __('Open', null, 'Open a record'),
                onClick: () => select(result),
              },
              duration: 6000,
            },
      )
    } catch (error) {
      drawn.putBack()
      reopenForm(current, unreachable(error))
    }
  })
}
// The edited event shows its new title, time and colour at once, greyed until saved.
function drawEdit(event, payload) {
  const key = eventKey(event)
  const shown = events.value.find((row) => eventKey(row) === key) || event
  const fields = ['title', 'start', 'end', 'allDay', 'location']
  if ('color' in payload) fields.push('color')
  const before = Object.fromEntries(fields.map((name) => [name, shown[name]]))
  touch(event.source, shown, { ...shown, ...payload })
  patchLocal(event, {
    ...Object.fromEntries(fields.map((name) => [name, payload[name]])),
    pending: true,
  })
  return {
    putBack: () => patchLocal(event, { ...before, pending: false }),
    saved: (result) => {
      if (eventKey(result) === key)
        patchLocal(event, { version: result.version, pending: false })
      else {
        patchLocal(event, { pending: false })
        if (state.value.event === key) setState({ event: eventKey(result) })
      }
    },
  }
}
// A new event is drawn where it goes, greyed until saved.
function drawNew(current, payload) {
  const id = `pending-${current.requestId}`
  events.value = [
    ...events.value,
    {
      id,
      source: 'Event',
      kind: 'event',
      title: payload.title,
      start: payload.start,
      end: payload.end,
      allDay: payload.allDay,
      location: payload.location,
      color: payload.color || undefined,
      status: 'Scheduled',
      timeZone: timeZone.value,
      resourceIds: [],
      draggable: false,
      canEdit: false,
      pending: true,
    },
  ]
  touch('Event', payload)
  return {
    putBack: () => swapPending(id, null),
    saved: (result) => swapPending(id, result),
  }
}
function reopenForm(current, constraints) {
  if (form.value && form.value !== current)
    return toast.error(constraints.map((row) => row.message).join(' '))
  current.constraints = constraints
  current.key = ++formKey
  form.value = current
}
// A form opened again after a refusal takes back what was typed; the form keeps
// its first values as the base, so an edit still sends only what changed.
watch(eventFormRef, (view) => {
  const typed = form.value?.typed
  if (!view?.restore || !typed) return
  view.restore(typed)
  form.value.typed = null
})
async function sendProposal(current, payload) {
  busy.value = true
  try {
    const result = await requestChange(current.event, payload, payload.note)
    if (result?.constraints) return (current.constraints = result.constraints)
    if (form.value === current) form.value = null
    toast.success(result.message)
  } catch (error) {
    current.constraints = unreachable(error)
  } finally {
    busy.value = false
  }
}
async function formGuardAction(id) {
  const current = form.value
  if (!current) return
  if (id === 'confirm') return saveForm(current.lastPayload, 1)
  if (id === 'pick_time') return (current.constraints = [])
  if (id === 'retry' && current.mode === 'edit') {
    await readAgain(current.event.source)
    const fresh = events.value.find(
      (event) => eventKey(event) === eventKey(current.event),
    )
    if (fresh) current.event = fresh
    current.constraints = []
    return saveForm(current.lastPayload)
  }
  if (id === 'retry') return saveForm(current.lastPayload)
  if (id === 'request_change') {
    const event = current.event
    const times = current.lastPayload
    form.value = null
    return openPropose(event, times)
  }
  return commonAction(id, current.event)
}

// Record context: ?create=1&ref_doctype=&ref_name=&ref_label=&attendee_doctype=&attendee_name=&attendee_label=&title=
function openFromQuery() {
  const query = route.query
  if (query.create !== '1' || !canCreate.value) return
  const reference =
    typeof query.ref_doctype === 'string' && typeof query.ref_name === 'string'
      ? {
          doctype: query.ref_doctype,
          name: query.ref_name,
          label: String(query.ref_label || query.ref_name).slice(0, 140),
        }
      : null
  const attendees =
    ['Contact', 'User'].includes(query.attendee_doctype) &&
    typeof query.attendee_name === 'string'
      ? [
          {
            doctype: query.attendee_doctype,
            name: query.attendee_name,
            label: String(query.attendee_label || query.attendee_name).slice(
              0,
              140,
            ),
          },
        ]
      : []
  const context = {
    title: typeof query.title === 'string' ? query.title.slice(0, 140) : '',
    reference,
    attendees,
  }
  // On a phone the quick sheet: the time guessed, the person and record carried over.
  if (phone.value)
    openQuick(
      { ...guessStart(state.value.date), allDay: false },
      { ...context, fromRecord: true },
    )
  else openCreate(context)
  const rest = { ...query }
  for (const key of [
    'create',
    'ref_doctype',
    'ref_name',
    'ref_label',
    'attendee_doctype',
    'attendee_name',
    'attendee_label',
    'title',
  ])
    delete rest[key]
  router.replace({ query: rest })
}

function openSettings(section) {
  drawer.value = false
  settings.value = section || 'general'
  if (section === 'sync') refreshSync()
}
async function refreshSync() {
  try {
    sync.value = kept.sync = await syncStatus()
  } catch {
    sync.value = {
      google: {
        available: false,
        reason: __('Sync is not available on this site yet.'),
      },
      ics: null,
    }
  }
}
async function googleAction(action) {
  syncBusy.value = action
  syncError.value = ''
  try {
    if (action === 'connect') {
      const result = await connectGoogle()
      if (result?.constraints) throw new Error(result.constraints[0].message)
      if (!result?.url) throw new Error(__('Google did not answer. Try again.'))
      localStorage.setItem(
        GOOGLE_RETURN_KEY,
        `/crm/agenda?${new URLSearchParams(stateQuery(state.value, {})).toString()}`,
      )
      window.location.assign(result.url)
      return
    }
    if (action === 'sync') {
      const result = await syncGoogle()
      if (result?.constraints) throw new Error(result.constraints[0].message)
      await readAgain('Event')
      toast.success(result?.message || __('Google Calendar synced'))
    }
    if (action === 'disconnect') {
      const result = await disconnectGoogle()
      toast.success(result?.message || __('Google Calendar disconnected'))
    }
    await refreshSync()
  } catch (error) {
    syncError.value = errorText(error)
    if (!settings.value) toast.error(syncError.value)
  } finally {
    syncBusy.value = ''
  }
}
async function icsAction(action) {
  syncBusy.value = action === 'rotate' ? 'rotate' : 'ics'
  syncError.value = ''
  try {
    const result = await icsSubscription(action === 'rotate' ? 1 : 0)
    sync.value = { ...(sync.value || {}), ics: result }
    if (action === 'rotate')
      toast.success(__('New link ready. The old one no longer works.'))
  } catch (error) {
    syncError.value = errorText(error)
  } finally {
    syncBusy.value = ''
  }
}
function googleReturn() {
  const outcome = route.query.google
  if (!['connected', 'error'].includes(outcome)) return
  const rest = { ...route.query }
  delete rest.google
  router.replace({ query: rest })
  if (outcome === 'error') {
    openSettings('sync')
    syncError.value = __(
      'Google did not grant access. Try connecting again and allow calendar access.',
    )
    return
  }
  toast.success(__('Google Calendar connected'))
  googleAction('sync')
}

const sidebarProps = computed(() => ({
  calendars: calendars.value,
  selected: state.value.date,
  today: todayDate.value,
  range: gridView.value
    ? gridDates.value
    : state.value.view === 'list'
      ? range.value.dates
      : null,
  busyDates: busyDates.value,
  weekStartsOn: firstWeekday.value,
  locale,
  canCreate: canCreate.value,
  canCreateTask: tasksEnabled.value,
  sync: sync.value,
}))
const sidebarHandlers = {
  create: (kind) => {
    drawer.value = false
    const date = state.value.date
    if (kind === 'task')
      return openQuick(
        {
          start: wallInstant(date, 0, timeZone.value),
          end: wallInstant(date, 1440, timeZone.value),
          allDay: true,
        },
        null,
        'task',
      )
    // The phone gets the quick sheet at the thumb, on the day it is looking at.
    if (phone.value) return openQuick({ ...guessStart(date), allDay: false })
    openCreate()
  },
  pick: (date) => {
    drawer.value = false
    setDate(date)
  },
  toggle: toggleCalendar,
  'toggle-group': toggleGroup,
  only: onlyCalendar,
  color: setColor,
  settings: openSettings,
}

// The Alt+H sheet lists these under «En esta página»; keep it in step with onKey.
// «c» is the shell's create key: the shell's listener asks this page first, so
// it opens this page's event form (never the shell's ?create=1 on top of a form).
registerPageKeys({
  extra: () => agendaShortcuts({ canCreate: canCreate.value }),
  keys: () =>
    canCreate.value
      ? {
          create: () => {
            if (!form.value) openCreate()
          },
        }
      : {},
})
function onKey(event) {
  if (
    event.defaultPrevented ||
    event.metaKey ||
    event.ctrlKey ||
    event.altKey ||
    form.value ||
    settings.value ||
    citaForm.value ||
    citaSettingsOpen.value
  )
    return
  const target = event.target
  if (target?.closest?.('input, textarea, select, [contenteditable="true"]'))
    return
  const actions = {
    c: () => canCreate.value && openCreate(),
    t: () => setDate(todayDate.value),
    d: () => setView('day'),
    w: () => setView('week'),
    m: () => setView('month'),
    a: () => setView('list'),
    l: () => setView('list'),
    x: () => setView('4day'),
    j: () => go(1),
    k: () => go(-1),
    n: () => go(1),
    p: () => go(-1),
    ArrowRight: () => go(1),
    ArrowLeft: () => go(-1),
    Escape: () =>
      fabOpen.value
        ? (fabOpen.value = false)
        : drawer.value
          ? (drawer.value = false)
          : picker.value
            ? (picker.value = false)
            : quick.value
              ? closeQuick()
              : state.value.event && closePanel(),
  }
  const action = actions[event.key]
  if (action) {
    event.preventDefault()
    action()
  }
}
function outsideViewMenu(event) {
  if (viewMenu.value && !event.target.closest?.('.ag-viewmenu, .ag-viewbtn'))
    viewMenu.value = false
}

let clock
onMounted(async () => {
  window.addEventListener('keydown', onKey)
  window.addEventListener('pointerdown', outsideViewMenu, true)
  document.addEventListener('visibilitychange', onHidden)
  clock = setInterval(() => (now.value = Date.now()), 60 * 1000)
  document.title = `${__('Agenda')} · Muelle`
  // The view is always in the URL, so a shared or reloaded link opens the same view.
  if (!route.query.view) setState({})
  await boot()
  openFromQuery()
  googleReturn()
  await openCitaFromQuery()
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey)
  window.removeEventListener('pointerdown', outsideViewMenu, true)
  document.removeEventListener('visibilitychange', onHidden)
  // Nobody listens until the next visit: it paints what is kept and reads it again.
  left = true
  stopReconnect?.()
  cache.stale()
  clearInterval(clock)
  clearTimeout(prefetchTimer)
  clearTimeout(freshTimer)
})
</script>
<style>
.agenda-app,
.ag-vars {
  --ag-accent: #1a73e8;
  --ag-on-accent: #ffffff;
  --ag-accent-ink: #0b57d0;
  --ag-select-tint: rgba(26, 115, 232, 0.12);
  --ag-select-strong: #d3e3fd;
  --ag-today-tint: transparent;
}
[data-theme='dark'] .agenda-app,
[data-theme='dark'] .ag-vars {
  --ag-accent: #a8c7fa;
  --ag-on-accent: #062e6f;
  --ag-accent-ink: #d3e3fd;
  --ag-select-tint: rgba(168, 199, 250, 0.14);
  --ag-select-strong: #004a77;
}
</style>
<style scoped>
.agenda-app {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  height: 100%;
  background: var(--surface-base);
  color: var(--ink-gray-9);
}
.ag-top {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 64px;
  padding: 8px 16px 8px 8px;
  border-bottom: 1px solid var(--outline-gray-1);
}
.is-phone .ag-top {
  min-height: 56px;
  gap: 4px;
  padding: 4px 8px;
}
.ag-iconbtn {
  display: grid;
  place-items: center;
  flex: none;
  width: 40px;
  height: 40px;
  border-radius: 999px;
  color: var(--ink-gray-7);
}
.ag-iconbtn:hover {
  background: var(--surface-gray-2);
}
.ag-brand {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  margin-right: 28px;
  font-size: 1.375rem;
  color: var(--ink-gray-8);
}
.ag-brand__icon {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: 7px;
  background: var(--ag-accent);
  color: var(--ag-on-accent);
  font-size: 0.9375rem;
  font-weight: 600;
}
.ag-back {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 220px;
  min-height: 40px;
  margin-right: 8px;
  font-size: 0.875rem;
  color: var(--ink-gray-7);
}
.ag-today {
  flex: none;
  height: 36px;
  padding: 0 16px;
  border: 1px solid var(--outline-gray-3);
  border-radius: 999px;
  font-size: 0.875rem;
  font-weight: 500;
  color: var(--ink-gray-8);
}
.ag-today:hover {
  background: var(--surface-gray-2);
}
.ag-title {
  min-width: 0;
  margin-left: 4px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 1.375rem;
  font-weight: 400;
  color: var(--ink-gray-9);
}
.is-phone .ag-title {
  font-size: 1.125rem;
  font-weight: 500;
}
.ag-spinner {
  width: 16px;
  height: 16px;
  border: 2px solid var(--outline-gray-2);
  border-top-color: var(--ag-accent);
  border-radius: 999px;
  animation: ag-spin 0.8s linear infinite;
}
@keyframes ag-spin {
  to {
    transform: rotate(360deg);
  }
}
.ag-viewbtn {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  height: 36px;
  padding: 0 12px 0 16px;
  border: 1px solid var(--outline-gray-3);
  border-radius: 999px;
  font-size: 0.875rem;
  font-weight: 500;
  color: var(--ink-gray-8);
}
.ag-viewbtn:hover {
  background: var(--surface-gray-2);
}
.ag-viewmenu {
  position: absolute;
  right: 0;
  top: calc(100% + 6px);
  z-index: 60;
  min-width: 220px;
  padding: 6px 0;
  border-radius: 10px;
  background: var(--surface-elevation-2, var(--surface-base));
  box-shadow:
    0 10px 30px -6px rgba(0, 0, 0, 0.35),
    0 0 0 1px var(--outline-gray-1);
}
.ag-viewmenu__item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  min-height: 36px;
  padding: 0 16px;
  font-size: 0.875rem;
  color: var(--ink-gray-8);
}
.ag-viewmenu__item:hover {
  background: var(--surface-gray-2);
}
.ag-viewmenu__item[aria-checked='true'][role='menuitemradio'] {
  background: var(--ag-select-tint);
  color: var(--ag-accent-ink);
  font-weight: 600;
}
.ag-viewmenu__item kbd {
  font-family: inherit;
  font-size: 0.75rem;
  color: var(--ink-gray-5);
}
.ag-main {
  display: flex;
  flex: 1 1 auto;
  min-height: 0;
}
.ag-sidebar {
  flex: 0 0 256px;
  overflow-y: auto;
  padding-top: 8px;
}
.ag-view {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  margin: 0 12px 12px 0;
  border-radius: 16px;
  background: var(--surface-base);
  box-shadow: 0 0 0 1px var(--outline-gray-1);
  overflow: hidden;
  /* Grid layers (events, the now line, drags) stay under dialogs and menus. */
  isolation: isolate;
}
.is-phone .ag-view {
  margin: 0;
  border-radius: 0;
  box-shadow: none;
}
.ag-notices {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 16px 0;
}
.ag-canvas {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-height: 0;
}
.ag-canvas.is-list,
.ag-canvas.is-month {
  overflow-y: auto;
}
.ag-canvas.is-list {
  padding: 8px 24px 24px;
}
.is-phone .ag-canvas.is-list {
  padding: 4px 12px 96px;
}
/* --- phone: app bar, date dropdown, views, «+», drawer (a native calendar's layout) --- */
.ag-ptop {
  position: relative;
  display: flex;
  align-items: center;
  gap: 2px;
  min-height: 56px;
  padding: 4px 6px 4px 4px;
  padding-top: max(4px, env(safe-area-inset-top));
}
.is-phone .ag-iconbtn {
  width: 44px;
  height: 44px;
}
.ag-ptitle {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  height: 44px;
  padding: 0 8px 0 10px;
  border-radius: 999px;
  /* the month keeps to its line between the icons */
  font-size: min(1.375rem, 7vw);
  font-weight: 400;
  color: var(--ink-gray-9);
}
/* 305px (text zoom): the month keeps its full name beside ☰, search, bell and today. */
@media (max-width: 360px) {
  .ag-ptitle {
    padding: 0 2px 0 6px;
    font-size: min(1.1875rem, 6vw);
  }
  .ag-ptop {
    gap: 0;
    padding-right: 2px;
  }
}
.ag-ptitle:active {
  background: var(--surface-gray-2);
}
.ag-ptitle__caret {
  flex: none;
  color: var(--ink-gray-7);
  transition: transform 0.22s cubic-bezier(0.2, 0.8, 0.2, 1);
}
.ag-ptitle__caret.is-open {
  transform: rotate(180deg);
}
.ag-todaybtn {
  position: relative;
  display: grid;
  place-items: center;
  flex: none;
  width: 44px;
  height: 44px;
  border-radius: 999px;
  color: var(--ink-gray-7);
}
.ag-todaybtn:active {
  background: var(--surface-gray-2);
}
.ag-todaybtn__num {
  position: absolute;
  top: 17px;
  left: 0;
  right: 0;
  font-size: 0.625rem;
  font-weight: 700;
  text-align: center;
  color: var(--ink-gray-8);
}
.ag-picker {
  overflow: hidden;
  border-bottom: 1px solid var(--outline-gray-1);
}
.ag-picker__mini {
  max-width: 360px;
  margin: 0 auto;
  padding: 0 12px 8px;
}
.ag-viewin {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-height: 0;
  animation: ag-viewin 0.16s cubic-bezier(0.2, 0.8, 0.2, 1);
}
@keyframes ag-viewin {
  from {
    opacity: 0;
    transform: scale(0.985);
  }
}
.is-phone .ag-canvas {
  will-change: transform;
}
.is-phone .ag-canvas.is-list {
  padding: 0;
}
.ag-dial {
  position: fixed;
  right: 16px;
  bottom: calc(4.5rem + env(safe-area-inset-bottom));
  z-index: 40;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 14px;
}
.ag-dial__items {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 14px;
  padding-right: 4px;
}
.ag-dial__item {
  display: flex;
  align-items: center;
  gap: 14px;
}
.ag-dial__label {
  padding: 6px 12px;
  border-radius: 8px;
  background: var(--surface-elevation-2, var(--surface-base));
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.25);
  font-size: 0.875rem;
  font-weight: 500;
  color: var(--ink-gray-9);
}
.ag-dial__icon {
  display: grid;
  place-items: center;
  width: 48px;
  height: 48px;
  border-radius: 14px;
  background: var(--surface-elevation-2, var(--surface-base));
  color: var(--ag-accent-ink);
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.25);
}
.ag-dial-enter-active,
.ag-dial-leave-active {
  transition:
    opacity 0.18s,
    transform 0.2s cubic-bezier(0.2, 0.8, 0.2, 1);
}
.ag-dial-enter-from,
.ag-dial-leave-to {
  opacity: 0;
  transform: translateY(16px) scale(0.92);
}
.ag-fab {
  display: grid;
  place-items: center;
  width: 56px;
  height: 56px;
  border-radius: 16px;
  background: var(--ag-select-strong);
  color: var(--ag-accent-ink);
  box-shadow:
    0 3px 6px rgba(0, 0, 0, 0.2),
    0 6px 16px -4px rgba(0, 0, 0, 0.3);
  transition:
    transform 0.15s,
    border-radius 0.2s;
}
.ag-fab:active {
  transform: scale(0.94);
}
.ag-fab .lucide-plus {
  transition: transform 0.22s cubic-bezier(0.2, 0.8, 0.2, 1);
}
.ag-fab.is-open .lucide-plus {
  transform: rotate(45deg);
}
.ag-dial.is-docked {
  position: relative;
  right: auto;
  bottom: auto;
  z-index: 41;
  margin-left: 2px;
}
.ag-dial.is-docked .ag-dial__items {
  position: absolute;
  right: 0;
  bottom: calc(100% + 18px);
}
.ag-dial.is-docked .ag-fab {
  width: 44px;
  height: 44px;
  border-radius: 9999px;
  background: var(--muelle-accent);
  color: var(--muelle-accent-ink);
  box-shadow: none;
}
.ag-dial.is-docked .ag-fab .lucide-plus {
  width: 24px;
  height: 24px;
}
.ag-fabscrim {
  position: fixed;
  inset: 0;
  z-index: 39;
  background: rgba(0, 0, 0, 0.32);
}
.ag-fade-enter-active,
.ag-fade-leave-active {
  transition: opacity 0.2s;
}
.ag-fade-enter-from,
.ag-fade-leave-to {
  opacity: 0;
}
.ag-drawer {
  position: fixed;
  inset: 0;
  z-index: 80;
  background: rgba(0, 0, 0, 0.4);
}
.ag-drawer__panel {
  position: absolute;
  inset: 0 auto 0 0;
  width: min(320px, 86vw);
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: max(12px, env(safe-area-inset-top)) 0
    calc(16px + env(safe-area-inset-bottom));
  border-radius: 0 16px 16px 0;
  background: var(--surface-base);
  box-shadow: 0 0 24px rgba(0, 0, 0, 0.3);
  transition: transform 0.24s cubic-bezier(0.2, 0.8, 0.2, 1);
}
.ag-drawer-enter-active,
.ag-drawer-leave-active {
  transition: background-color 0.24s;
}
.ag-drawer-enter-from,
.ag-drawer-leave-to {
  background-color: rgba(0, 0, 0, 0);
}
.ag-drawer-enter-from .ag-drawer__panel,
.ag-drawer-leave-to .ag-drawer__panel {
  transform: translateX(-100%);
}
.ag-drawer__brand {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px 24px 12px;
  font-size: 1.375rem;
  color: var(--ink-gray-9);
}
.ag-drawer__logo {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: 7px;
  background: var(--ag-accent);
  color: var(--ag-on-accent);
  font-size: 0.9375rem;
  font-weight: 600;
}
.ag-drawer__views {
  display: flex;
  flex-direction: column;
}
.ag-drawer__item {
  display: flex;
  align-items: center;
  gap: 20px;
  width: calc(100% - 12px);
  min-height: 52px;
  padding: 0 24px;
  border-radius: 0 999px 999px 0;
  font-size: 0.9375rem;
  font-weight: 500;
  color: var(--ink-gray-8);
  text-align: left;
}
.ag-drawer__item:active {
  background: var(--surface-gray-2);
}
.ag-drawer__item[aria-current='page'] {
  background: var(--ag-select-strong);
  color: var(--ag-accent-ink);
}
.ag-drawer__rule {
  margin: 8px 0;
  border-color: var(--outline-gray-1);
}
@media (prefers-reduced-motion: reduce) {
  .ag-viewin,
  .ag-drawer__panel,
  .ag-dial-enter-active,
  .ag-dial-leave-active {
    animation: none;
    transition: none;
  }
}
</style>
