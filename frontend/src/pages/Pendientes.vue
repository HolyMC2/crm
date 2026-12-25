<template>
  <ModuleLayout title="Pendientes" :aside="false">
    <section
      v-if="guard"
      role="alert"
      class="mx-auto w-full max-w-xl space-y-4 p-6"
    >
      <h1 class="text-xl font-semibold">
        {{ __('Pendientes is not available') }}
      </h1>
      <p class="text-base text-ink-gray-7">{{ guard }}</p>
      <div class="flex flex-wrap gap-2">
        <Button :label="__('Retry permissions')" @click="retryBoot" />
        <Button :label="__('Copy access request')" @click="copyRequest" />
        <Button :label="__('Back')" @click="router.back()" />
      </div>
      <p v-if="copied" role="status" class="text-sm text-ink-gray-6">
        {{ copied }}
      </p>
    </section>
    <div v-else class="relative flex min-h-0 min-w-0 flex-1 flex-col">
      <!-- The title opens the scope sheet on both phone and desk; the smart
           views sit in one FilterChips row under it (beside search on desk). -->
      <AppBar
        v-model:search="search"
        v-model:search-open="searchOpen"
        :context="__('Pendientes')"
        :title="segmentLabel(state.segment)"
        :count="titleCount"
        :scopes="scopeEntries"
        :scope="state.segment"
        :scope-title="__('Choose a list')"
        :searchable="phone"
        :bell="phone"
        :search-label="__('Search pendientes')"
        @update:scope="selectSegment"
      >
        <template #actions>
          <RouterLink
            v-if="phone"
            to="/decidir?ver=pendiente"
            class="press flex size-12 flex-none items-center justify-center rounded-full text-ink-gray-8"
            aria-label="Al día"
            title="Al día"
            data-al-dia-puerta
          >
            <span class="lucide-layers size-6" aria-hidden="true" />
          </RouterLink>
          <Dropdown
            v-if="phone && !approvals"
            :options="listToHoja.dropdownItems.value"
            align="end"
          >
            <button
              type="button"
              class="press flex size-12 flex-none items-center justify-center rounded-full text-ink-gray-7"
              :aria-label="__('More actions', null, 'ListasAHojas')"
              data-testid="pendientes-list-actions"
            >
              <span
                class="lucide-ellipsis-vertical size-5"
                aria-hidden="true"
              />
            </button>
          </Dropdown>
          <div v-else-if="!approvals" class="flex items-center gap-2 pr-3">
            <Button
              label="Al día"
              :title="__('One by one, as cards')"
              data-al-dia-puerta
              @click="router.push('/decidir?ver=pendiente')"
            >
              <template #prefix>
                <span class="lucide-layers size-4" aria-hidden="true" />
              </template>
            </Button>
            <Segmented
              class="sm:w-56"
              :label="__('View', null, 'Pendientes')"
              :model-value="state.view || 'list'"
              :options="viewOptions"
              @update:model-value="
                (value) => update({ view: value === 'board' ? 'board' : '' })
              "
            />
            <!-- The one task editor creates sales tasks too (on a lead or deal);
                 CRM's own form is only for sellers without pendientes. -->
            <Button
              v-if="
                boot?.capabilities?.create_crm && !boot?.capabilities?.create
              "
              variant="solid"
              :icon-left="LucideBriefcase"
              :label="__('New sales task')"
              class="min-h-11 sm:min-h-8"
              @click="newSalesTask"
            />
            <Button
              v-if="boot?.capabilities?.create"
              variant="solid"
              :icon-left="LucidePlus"
              :label="__('New pendiente')"
              class="min-h-11 sm:min-h-8"
              @click="openCreate()"
            />
            <Dropdown :options="listToHoja.dropdownItems.value" align="end">
              <Button
                variant="ghost"
                class="min-h-11 sm:min-h-8"
                :aria-label="__('More actions', null, 'ListasAHojas')"
                data-testid="pendientes-list-actions"
              >
                <span
                  class="lucide-ellipsis-vertical size-4"
                  aria-hidden="true"
                />
              </Button>
            </Dropdown>
          </div>
        </template>
        <!-- Search opens the filters under it (ui/AppBar #search-panel). -->
        <template v-if="phone && !approvals" #search-panel>
          <ChipGroup
            v-if="personChips.length"
            :label="__('Person')"
            :options="personChips"
            :model-value="state.person || ''"
            data-pendientes-person
            @update:model-value="(value) => update({ person: value || '' })"
          />
          <FilterChips
            v-if="sourceChips.length"
            inline
            :label="__('Task source')"
            :model-value="state.source === 'all' ? '' : state.source"
            :chips="sourceChips"
            @update:model-value="(value) => update({ source: value || 'all' })"
          />
          <ChipGroup
            :label="__('Priority')"
            :options="priorityChips"
            :model-value="state.priority"
            data-pendientes-priority
            @update:model-value="(value) => update({ priority: value || '' })"
          />
          <button
            v-if="state.from || state.to"
            type="button"
            :class="chipClass(true)"
            @click="update({ from: '', to: '' })"
          >
            {{ rangeLabel }} <span aria-hidden="true">×</span
            ><span class="sr-only">{{ __('Remove date range') }}</span>
          </button>
        </template>
        <template v-if="phone && !approvals && activeChips.length" #active>
          <div class="flex flex-wrap gap-1.5">
            <button
              v-for="chip in activeChips"
              :key="chip.key"
              type="button"
              :class="chipClass(true)"
              :aria-label="__('Remove filter {0}', [chip.label])"
              @click="chip.clear"
            >
              {{ chip.label }}
              <span class="lucide-x size-3 flex-none" aria-hidden="true" />
            </button>
          </div>
        </template>
      </AppBar>
      <!-- Phone: the smart views as scrollable FilterChips («Todos» first),
           what waits for a decision under them when anything does. -->
      <div
        v-if="phone && !searchOpen"
        class="space-y-2 pb-2 pt-1"
        data-pendientes-views
      >
        <FilterChips
          :label="__('Smart lists')"
          :model-value="viewChipValue"
          :chips="viewChips"
          @update:model-value="selectViewChip"
        />
        <button
          v-if="approveWaiting && state.segment !== 'approve'"
          type="button"
          class="press mx-4 flex min-h-9 items-center gap-2 rounded-full bg-surface-amber-1 px-3 text-sm text-ink-amber-9"
          data-pendientes-approve-nudge
          @click="selectSegment('approve')"
        >
          <span class="num font-semibold">{{ approveWaiting }}</span>
          {{ __('waiting for your OK') }}
          <Icon icon="chevron-right" class="size-4" aria-hidden="true" />
        </button>
      </div>
      <!-- Desktop: one FilterChips row («Filtros», «Todos», smart views) beside
           the kit search pill; team/delegated person chips and active date
           range appear only when needed. -->
      <div
        v-if="!phone"
        class="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 pb-2 sm:px-6"
        data-pendientes-herramientas
      >
        <FilterChips
          class="min-w-0 [&>div]:px-0"
          :label="__('Smart lists')"
          :model-value="viewChipValue"
          :chips="viewChips"
          :filters-count="desktopFiltersCount"
          @update:model-value="selectViewChip"
          @clear-filters="clearDesktopFilters"
        >
          <template v-if="!approvals" #filters>
            <div class="space-y-4">
              <FilterChips
                v-if="sourceChips.length"
                inline
                :label="__('Task source')"
                :model-value="state.source === 'all' ? '' : state.source"
                :chips="sourceChips"
                @update:model-value="
                  (value) => update({ source: value || 'all' })
                "
              />
              <ChipGroup
                :label="__('Priority')"
                :options="priorityChips"
                :model-value="state.priority"
                data-pendientes-priority
                @update:model-value="
                  (value) => update({ priority: value || '' })
                "
              />
            </div>
          </template>
        </FilterChips>
        <label
          class="ui-focus ml-auto flex h-10 min-w-40 max-w-xs flex-1 items-center gap-2 rounded-full bg-surface-gray-4 px-4 text-[var(--muelle-on-surface-variant)]"
        >
          <span
            :class="[
              loading && search
                ? 'lucide-loader-circle animate-spin'
                : 'lucide-search',
              'size-4 flex-none',
            ]"
            aria-hidden="true"
          />
          <input
            v-model="search"
            data-list-search
            type="search"
            enterkeyhint="search"
            class="min-w-0 flex-1 border-0 bg-transparent p-0 text-[0.9375rem] text-ink-gray-9 placeholder:text-[var(--muelle-on-surface-variant)] focus:outline-none focus:ring-0 [&::-webkit-search-cancel-button]:hidden"
            :placeholder="__('Search pendientes')"
            :aria-label="__('Search pendientes')"
            :aria-keyshortcuts="'/'"
          />
          <button
            v-if="search"
            type="button"
            class="press -ml-1 -mr-3 flex size-10 flex-none items-center justify-center rounded-full"
            :aria-label="__('Clear search')"
            :title="__('Clear search')"
            @click.prevent="search = ''"
          >
            <span class="lucide-x size-4" aria-hidden="true" />
          </button>
        </label>
      </div>
      <div
        v-if="
          !phone && !approvals && (personChips.length || state.from || state.to)
        "
        class="flex flex-wrap items-center gap-2 px-4 pb-2 sm:px-6"
      >
        <FilterChips
          v-if="personChips.length"
          class="[&>div]:px-0"
          :label="__('Person')"
          :model-value="state.person || ''"
          :chips="personChips"
          data-pendientes-person
          @update:model-value="(value) => update({ person: value || '' })"
        />
        <button
          v-if="state.from || state.to"
          type="button"
          :class="chipClass(true)"
          data-pendientes-range
          @click="update({ from: '', to: '' })"
        >
          {{ rangeLabel }}
          <span class="lucide-x -mr-1 size-4 flex-none" aria-hidden="true" />
          <span class="sr-only">{{ __('Remove date range') }}</span>
        </button>
      </div>
      <div
        v-if="problem"
        role="alert"
        class="mx-4 mb-3 rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7 sm:mx-6"
      >
        <strong>{{ problem.title }}.</strong> {{ problem.detail }}
        <Button class="ml-2" :label="__('Retry')" @click="load()" />
      </div>
      <PendientesBoard
        v-if="board"
        :rows="boardRows"
        :today="today"
        :query="returnQuery"
        :show-assignee="assigneeShown"
        :movable-all="state.segment === 'delegated'"
        @move="actions.move"
      />
      <div v-else class="flex min-h-0 flex-1">
        <div
          ref="scroller"
          class="min-h-0 overflow-y-auto pb-24 sm:pb-6"
          :class="
            split
              ? 'w-[26rem] flex-none border-r border-outline-gray-1 xl:w-[30rem]'
              : 'flex-1'
          "
          @scroll.passive="rememberScroll"
        >
          <!-- «Por aprobar» / «Esperando respuesta»: the owners' rows (useAprobaciones). -->
          <ApprovalList
            v-if="approvals"
            :state="state"
            :restore="restoreScroll"
            @loaded="approvalLoaded"
            @decided="approvalDecided"
            @segment="selectSegment"
          />
          <template v-else>
            <!-- Desk: the line to add one sits on top of the list (Google Tasks). -->
            <QuickAdd
              v-if="!phone && canQuickAdd"
              ref="composer"
              :today="today"
              :me="boot?.user || ''"
              @add="quickAdd"
              @details="detailsFromComposer"
            />
            <!-- Skeleton rows while the first answer is on its way, never a spinner. -->
            <div
              v-if="loading && !loaded"
              role="status"
              :aria-label="__('Loading pendientes…')"
              class="px-4 pt-2 sm:px-6"
            >
              <div
                v-for="n in 5"
                :key="n"
                class="flex items-start gap-3 border-b border-outline-gray-1 py-3"
              >
                <span class="size-5 shrink-0 rounded-full bg-surface-gray-2" />
                <span class="min-w-0 flex-1 space-y-2">
                  <span
                    class="block h-3.5 rounded-full bg-surface-gray-2"
                    :style="{ width: `${88 - n * 9}%` }"
                  />
                  <span class="block h-3 w-24 rounded-full bg-surface-gray-1" />
                </span>
              </div>
            </div>
            <template v-else-if="sectioned">
              <EmptyState
                v-if="allClear"
                :title="
                  state.segment === 'hoy'
                    ? __('Nothing left for today')
                    : __('You are up to date')
                "
                :action="allClearAction"
                @action="onAllClearAction"
              />
              <!-- Open sections: a sticky heading with the count as a figure;
                   an empty one folds into its heading line. -->
              <section
                v-for="group in shownGroups"
                v-else
                :key="group"
                :aria-labelledby="`pendientes-${group}`"
              >
                <h2
                  :id="`pendientes-${group}`"
                  class="sticky top-0 z-10 flex items-baseline gap-2 bg-surface-base px-4 pb-1.5 pt-4 text-sm font-semibold text-ink-gray-8 sm:px-6"
                >
                  {{ groupLabel(group) }}
                  <span
                    v-if="
                      sections[group]?.rows?.length &&
                      countText(sections[group]?.count)
                    "
                    class="num font-medium"
                    :class="
                      group === 'overdue' ? 'text-ink-red-7' : 'text-ink-gray-5'
                    "
                    >{{ countText(sections[group]?.count) }}</span
                  >
                  <span
                    v-if="!sections[group]?.rows?.length"
                    class="font-normal text-ink-gray-5"
                    >{{ emptyText(group) }}</span
                  >
                </h2>
                <TransitionGroup
                  tag="div"
                  name="pd-list"
                  class="relative"
                  :data-reorder-list="group"
                >
                  <PendienteRow
                    v-for="row in sections[group]?.rows || []"
                    :key="row.doctype + row.name"
                    :data-scroll-key="row.doctype + row.name"
                    :data-row-key="rowKey(row)"
                    :row="row"
                    :today="today"
                    :query="returnQuery"
                    :link="split ? selectLink(row) : null"
                    :selected="isSelected(row)"
                    :fresh="fresh.has(rowKey(row))"
                    :completing="actions.completing.has(rowKey(row))"
                    :reorderable="canReorder(row)"
                    @complete="actions.complete"
                    @complete-next="openComplete"
                    @reschedule="actions.reschedule"
                    @star="actions.star"
                    @step="actions.step"
                    @outcome="openOutcome"
                  />
                </TransitionGroup>
                <div v-if="sections[group]?.has_more" class="px-4 py-2 sm:px-6">
                  <Button
                    :label="__('See all')"
                    @click="
                      selectSegment(group === 'upcoming' ? 'upcoming' : group)
                    "
                  />
                </div>
              </section>
            </template>
            <template v-else>
              <EmptyState
                v-if="!rows.length"
                :title="
                  narrowed
                    ? __('No pendientes with these filters.')
                    : emptyText(state.segment)
                "
                :action="!narrowed && canCreate ? __('Add a pendiente') : ''"
                @action="startCreate"
              />
              <!-- «Próximos»: a heading per day. -->
              <section
                v-for="block in flatBlocks"
                :key="block.day || 'all'"
                :aria-label="block.label || undefined"
              >
                <h2
                  v-if="block.label"
                  class="sticky top-0 z-10 flex items-baseline gap-2 bg-surface-base px-4 pb-1.5 pt-4 text-sm font-semibold text-ink-gray-8 sm:px-6"
                >
                  {{ block.label }}
                  <span class="num font-medium text-ink-gray-5">{{
                    block.rows.length
                  }}</span>
                </h2>
                <TransitionGroup
                  tag="div"
                  name="pd-list"
                  class="relative"
                  :data-reorder-list="`day:${block.day}`"
                >
                  <PendienteRow
                    v-for="row in block.rows"
                    :key="row.doctype + row.name"
                    :data-scroll-key="row.doctype + row.name"
                    :data-row-key="rowKey(row)"
                    :row="row"
                    :today="today"
                    :query="returnQuery"
                    :show-assignee="assigneeShown"
                    :link="split ? selectLink(row) : null"
                    :selected="isSelected(row)"
                    :fresh="fresh.has(rowKey(row))"
                    :completing="actions.completing.has(rowKey(row))"
                    :reorderable="canReorder(row)"
                    @complete="actions.complete"
                    @complete-next="openComplete"
                    @reschedule="actions.reschedule"
                    @star="actions.star"
                    @step="actions.step"
                    @outcome="openOutcome"
                  />
                </TransitionGroup>
              </section>
              <div v-if="hasMore" class="px-4 py-3 sm:px-6">
                <Button
                  :label="__('Load more')"
                  :loading="loading"
                  @click="load(rows.length)"
                />
              </div>
            </template>
            <!-- Done work folds under the open work (Google Tasks «Completadas (n)»);
                 a ticked row slides in here. -->
            <section
              v-if="doneShown"
              class="mt-4 border-t border-outline-gray-1"
              data-pendientes-done
            >
              <button
                type="button"
                class="state-layer flex min-h-14 w-full items-center gap-2 px-4 text-left text-base font-semibold text-ink-gray-8 sm:px-6"
                :aria-expanded="String(doneOpen)"
                aria-controls="pendientes-done"
                @click="toggleDone"
              >
                <Icon
                  icon="chevron-right"
                  class="size-5 text-ink-gray-5 transition-transform duration-150"
                  :class="doneOpen ? 'rotate-90' : ''"
                  aria-hidden="true"
                />
                {{ __('Completed', null, 'Pendientes') }}
                <Transition name="pd-bump" mode="out-in">
                  <span
                    :key="doneCount"
                    class="num font-medium text-ink-gray-5"
                    >{{ doneCount }}</span
                  >
                </Transition>
              </button>
              <ExpandTransition>
                <div v-if="doneOpen" id="pendientes-done">
                  <TransitionGroup tag="div" name="pd-list" class="relative">
                    <PendienteRow
                      v-for="row in doneRows"
                      :key="row.doctype + row.name"
                      :row="row"
                      :today="today"
                      :query="returnQuery"
                      :link="split ? selectLink(row) : null"
                      :selected="isSelected(row)"
                      @complete="actions.reopen"
                    />
                  </TransitionGroup>
                  <div class="px-4 py-2 sm:px-6">
                    <Button
                      variant="ghost"
                      class="min-h-11 sm:min-h-8"
                      :label="__('See all')"
                      @click="selectSegment('done')"
                    />
                  </div>
                </div>
              </ExpandTransition>
            </section>
          </template>
        </div>
        <!-- Desktop ≥1024: the chosen pendiente beside the list (?sel=). -->
        <section
          v-if="split"
          class="min-h-0 min-w-0 flex-1 overflow-y-auto px-6 pb-10 pt-2"
          :aria-label="__('Pendiente details')"
        >
          <PendienteDetail
            v-if="selection"
            :key="selection.doctype + selection.name"
            :doctype="selection.doctype"
            :name="selection.name"
            :wide="false"
            :primary="false"
            @changed="detailChanged"
            @redirect="(target) => router.replace(selectLink(target))"
          >
            <template #leave>
              <Button :label="__('Close')" @click="closeDetail" />
            </template>
          </PendienteDetail>
          <PaneState v-else state="empty" :title="__('Choose a pendiente')" />
        </section>
      </div>
      <Fab
        v-if="phone && !approvals && canCreate && !composerOpen"
        :label="__('New pendiente')"
        @click="fabCreate"
      />
      <!-- Phone: the line to add one rises over the command bar from the +. -->
      <QuickAdd
        v-if="phone && canQuickAdd"
        ref="composer"
        v-model:open="composerOpen"
        docked
        :today="today"
        :me="boot?.user || ''"
        @add="quickAdd"
        @details="detailsFromComposer"
      />
    </div>
    <CompleteDialog
      v-model="completeOpen"
      :row="selected"
      :today="today"
      :with-next="true"
      @done="afterComplete"
      @reload="reloadAfterConflict"
    />
    <OutcomeSheet
      v-if="outcomeRow"
      :open="outcomeOpen"
      :row="outcomeRow"
      return-to="/crm/pendientes"
      return-label="Pendientes"
      @close="outcomeOpen = false"
      @done="settleRead"
    />
    <CreateDialog
      v-model="createOpen"
      :today="today"
      :reference="createReference"
      :prefill="createPrefill"
      :sales-task="Boolean(boot?.capabilities?.create_crm)"
      @created="afterCreate"
      @sales-task="salesFromCreate"
    />
    <DoctypeModals v-if="nativeEditor" />
    <PinToTableroSheet
      v-if="listToHoja.pinMounted.value"
      v-model:open="listToHoja.pinOpen.value"
      :spec="listToHoja.pinSpec.value"
    />
  </ModuleLayout>
</template>
<script setup>
import {
  computed,
  defineAsyncComponent,
  getCurrentInstance,
  nextTick,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  watch,
} from 'vue'
import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router'
import { Button, Dropdown, toast } from 'frappe-ui'
import { PinToTableroSheet, useListToHoja } from '@/composables/useListToHoja'
import ModuleLayout from '@/components/shell/ModuleLayout.vue'
import {
  AppBar,
  EmptyState,
  Fab,
  FilterChips,
  PaneState,
  Segmented,
} from '@/components/ui'
import ChipGroup from '@/components/ui/ChipGroup.vue'
import ExpandTransition from '@/components/ui/ExpandTransition.vue'
import { chipClass } from '@/components/ui/chipClass'
import Icon from '@/components/Icon.vue'
import { useMediaQuery } from '@vueuse/core'
import { isMobile as phone } from '@/composables/breakpoint'
import { useListKeys } from '@/composables/pageKeys'
import { useLiveList } from '@/composables/liveList'
import { liveHub } from '@/composables/liveHub'
import { useLiveWatch } from '@/vendor/muelle-shell/live-sync/vue'
import { useReorder } from '@/composables/useReorder'
import PendienteRow from '@/components/pendientes/PendienteRow.vue'
import ApprovalList from '@/components/pendientes/ApprovalList.vue'
import CompleteDialog from '@/components/pendientes/CompleteDialog.vue'
import CreateDialog from '@/components/pendientes/CreateDialog.vue'
import QuickAdd from '@/components/pendientes/QuickAdd.vue'
import { loadShell, shellBoot } from '@/composables/muelleShell'
import {
  aprobacionesApi,
  countText as approvalCountText,
} from '@/composables/useAprobaciones'
import { useDoctypeModal } from '@/composables/doctypeModal'
import { safeIntendedRoute } from '@/utils/shellRoutes'
import { formatDay } from '@/utils/contactos'
import {
  captureScroll,
  readScroll,
  scrollTarget,
  sessionStore,
  settleScroll,
  writeScroll,
} from '@/utils/listScroll'
import {
  GROUPS,
  PEOPLE_SEGMENTS,
  byDay,
  canCreateOn,
  countText,
  dayHeading,
  groupOf,
  isApprovalSegment,
  parseQuery,
  parseSelection,
  pendienteError,
  pendienteRoute,
  pendientesApi,
  priorityLabel,
  queueArgs,
  requestId,
  rowKey,
  segmentEntries,
  segmentLabel,
  selectionKey,
  serverSegment,
  tempRow,
  toQuery,
  viewCounts,
  viewGroups,
} from '@/composables/usePendientes'
import {
  pendienteToast,
  usePendienteActions,
} from '@/composables/usePendienteActions'
import { createListCache } from '@/utils/listCache'
import LucideBriefcase from '~icons/lucide/briefcase'
import LucidePlus from '~icons/lucide/plus'

// Desktop only (the detail beside the list, the board): loaded when shown.
const PendienteDetail = defineAsyncComponent(
  () => import('@/components/pendientes/PendienteDetail.vue'),
)
const PendientesBoard = defineAsyncComponent(
  () => import('@/components/pendientes/PendientesBoard.vue'),
)
// «¿Qué pasó?» on a follow-up: loaded on its first tap.
const OutcomeSheet = defineAsyncComponent(
  () => import('@/components/hoy/OutcomeSheet.vue'),
)
const outcomeRow = ref(null)
const outcomeOpen = ref(false)
function openOutcome(row) {
  outcomeRow.value = row
  outcomeOpen.value = true
}
// CRM's own wired CRM Task editor, loaded only for workers who create sales tasks.
const DoctypeModals = defineAsyncComponent(
  () => import('@/components/Modals/DoctypeModals.vue'),
)
const { showModal } = useDoctypeModal()
const route = useRoute(),
  router = useRouter()
const state = computed(() => parseQuery(route.query))
const boot = computed(() => shellBoot.value?.modules?.pendientes || null)
const listToHoja = useListToHoja(
  () => ({
    source: 'pendientes',
    filters: {
      q: search.value?.trim() || undefined,
      segment: state.value.segment || undefined,
      allocated_to: state.value.person || undefined,
      priority: state.value.priority || undefined,
      from_date: state.value.from || undefined,
      to_date: state.value.to || undefined,
    },
    title: segmentLabel(state.value.segment),
  }),
  { router },
)
const today = computed(() => boot.value?.today || '')
const approvalCounts = ref(null)
// The smart lists' counts, from the last «Mis pendientes» answer.
const mineAnswer = ref(null)
const counts = computed(() => viewCounts(mineAnswer.value))
const countOf = (segment) =>
  isApprovalSegment(segment)
    ? approvalCountText(approvalCounts.value?.[segment])
    : countText(counts.value[segment])

// The lists in the order a worker reaches for them: «Mis pendientes» first.
const ORDER = [
  'mine',
  'hoy',
  'upcoming',
  'assigned',
  'approve',
  'waiting',
  'delegated',
  'team',
  'done',
  'overdue',
  'today',
  'undated',
]
const SCOPE_ICONS = {
  mine: 'lucide-check-square',
  hoy: 'lucide-sun',
  upcoming: 'lucide-calendar',
  assigned: 'lucide-user-check',
  approve: 'lucide-check-circle',
  waiting: 'lucide-clock',
  delegated: 'lucide-send',
  team: 'lucide-users',
  done: 'lucide-check',
  overdue: 'lucide-circle-alert',
  today: 'lucide-sun',
  undated: 'lucide-inbox',
}
const entries = computed(() =>
  segmentEntries({
    team: Boolean(boot.value?.capabilities?.team),
    delegated: Boolean(boot.value?.capabilities?.delegated),
    // A link to either list always opens it; the pills follow the capability.
    approve:
      Boolean(boot.value?.capabilities?.approve) ||
      state.value.segment === 'approve',
    waiting:
      Boolean(boot.value?.capabilities?.waiting) ||
      state.value.segment === 'waiting',
  })
    .concat(
      // An old link to one due section still names it in the lists.
      ['overdue', 'today', 'undated']
        .filter((segment) => segment === state.value.segment)
        .map((segment) => ({
          value: segment,
          label: segmentLabel(segment),
          icon: 'calendar',
        })),
    )
    .sort((a, b) => ORDER.indexOf(a.value) - ORDER.indexOf(b.value))
    .map((entry) => ({
      ...entry,
      icon: SCOPE_ICONS[entry.value],
      count: countOf(entry.value) || undefined,
    })),
)
const approvals = computed(() => isApprovalSegment(state.value.segment))
// «Hechos» is the «Completadas (n)» fold, not a list in the scope sheet
// (a «See all» link from that fold still opens it).
const scopeEntries = computed(() =>
  entries.value.filter(
    (entry) => entry.value !== 'done' || state.value.segment === 'done',
  ),
)
// A zero says nothing on a smart view chip; the list itself says it is empty.
const viewCount = (segment) => {
  const count = countOf(segment)
  return ['', '0'].includes(count) ? undefined : count
}
// The four smart views: «Todos» leads so the way back is never past the edge.
const viewChips = computed(() => [
  {
    value: '',
    label: __('All', null, 'Pendientes'),
    count: viewCount('mine'),
  },
  {
    value: 'hoy',
    label: segmentLabel('hoy'),
    count: viewCount('hoy'),
  },
  {
    value: 'upcoming',
    label: __('Upcoming', null, 'Pendientes short'),
    count: viewCount('upcoming'),
  },
  {
    value: 'assigned',
    label: segmentLabel('assigned'),
    count: viewCount('assigned'),
  },
])
const viewChipValue = computed(() =>
  state.value.segment === 'mine' ? '' : state.value.segment,
)
function selectViewChip(value) {
  selectSegment(value || 'mine')
}
const desktopFiltersCount = computed(
  () => (state.value.source !== 'all' ? 1 : 0) + (state.value.priority ? 1 : 0),
)
function clearDesktopFilters() {
  update({ source: 'all', priority: '' })
}
const approveWaiting = computed(() =>
  approvalCountText(approvalCounts.value?.approve),
)
const titleCount = computed(() => {
  if (approvals.value) return undefined
  const count = countOf(state.value.segment)
  return count || undefined
})
const searchOpen = ref(Boolean(state.value.q))
// Source chips only where sources mix (both lists readable, not the team list).
const sourceChips = computed(() =>
  boot.value?.sources?.['CRM Task'] && state.value.segment !== 'team'
    ? [
        { value: 'ToDo', label: __('Pendientes') },
        { value: 'CRM Task', label: __('Sales tasks') },
      ]
    : [],
)
// «Del equipo» / «Asignadas por mí»: whose work, most first (the server's
// `people`, with the chosen person kept even at zero).
const people = ref([])
const personChips = computed(() =>
  PEOPLE_SEGMENTS.includes(state.value.segment) &&
  (people.value.length > 1 || state.value.person)
    ? people.value.map((person) => ({
        value: person.user,
        label: person.name,
        count: person.count,
      }))
    : [],
)
// What narrows the phone list, as removable chips under the closed search.
const activeChips = computed(() => {
  const out = []
  const person = personChips.value.find((c) => c.value === state.value.person)
  if (person)
    out.push({
      key: 'person',
      label: person.label,
      clear: () => update({ person: '' }),
    })
  const source = sourceChips.value.find((c) => c.value === state.value.source)
  if (source)
    out.push({
      key: 'source',
      label: source.label,
      clear: () => update({ source: 'all' }),
    })
  const priority = priorityChips.value.find(
    (c) => c.value === state.value.priority,
  )
  if (priority)
    out.push({
      key: 'priority',
      label: priority.label,
      clear: () => update({ priority: '' }),
    })
  if (state.value.from || state.value.to)
    out.push({
      key: 'range',
      label: rangeLabel.value,
      clear: () => update({ from: '', to: '' }),
    })
  return out
})
const priorityChips = computed(() => [
  { value: 'High', label: __('High') },
  { value: 'Medium', label: priorityLabel('Medium') },
  { value: 'Low', label: __('Low') },
])
const viewOptions = computed(() => [
  { value: 'list', label: __('List') },
  { value: 'board', label: __('Board') },
])
// Desktop ≥1024: list + detail side by side; the board is its own view.
const wide = useMediaQuery('(min-width: 1024px)')
const board = computed(
  () => !phone.value && !approvals.value && state.value.view === 'board',
)
const split = computed(() => wide.value && !approvals.value && !board.value)
const selection = computed(() =>
  split.value ? parseSelection(route.query.sel) : null,
)
const assigneeShown = computed(() =>
  ['team', 'delegated'].includes(state.value.segment),
)
const canCreate = computed(() =>
  Boolean(
    boot.value?.capabilities?.create || boot.value?.capabilities?.create_crm,
  ),
)
// Quick add writes a ToDo: only for who may create one.
const canQuickAdd = computed(() => Boolean(boot.value?.capabilities?.create))
// «Mis pendientes» and «Hoy» are sections of one answer; the rest are flat.
const sectioned = computed(() => viewGroups(state.value.segment).length > 0)
const doneCount = ref(0),
  doneOpen = ref(false),
  doneRows = ref([])
const doneShown = computed(() => sectioned.value && doneCount.value > 0)
// Empty sections fold into one heading line; the phone hides them.
const shownGroups = computed(() =>
  viewGroups(state.value.segment).filter(
    (group) =>
      sections[group]?.rows?.length ||
      (!phone.value &&
        !(state.value.segment === 'mine' && group === 'overdue')),
  ),
)
const guard = ref(''),
  copied = ref(''),
  problem = ref(null),
  loading = ref(false),
  loaded = ref(false),
  sections = reactive({}),
  rows = ref([]),
  hasMore = ref(false),
  scroller = ref(null),
  composer = ref(null),
  composerOpen = ref(false),
  search = ref(state.value.q)
const completeOpen = ref(false),
  selected = ref(null),
  createOpen = ref(false),
  createReference = ref(null),
  createPrefill = ref(null),
  nativeEditor = ref(false)
// Keyboard standard: search, j/k rows, Enter opens, c adds (the quick line on
// the desk, else the editor). x completes and s stars the row under focus.
useListKeys({
  page: 'pendientes',
  search: true,
  rows: true,
  open: true,
  create: () => startCreate(),
  when: {
    create: () => canCreate.value,
  },
  extra: () => [
    {
      id: 'pendiente.complete',
      keys: ['x'],
      description: 'Complete',
      run: () => onFocusedRow(actions.complete),
    },
    {
      id: 'pendiente.star',
      keys: ['s'],
      description: 'Star',
      run: () => onFocusedRow(actions.star),
    },
  ],
})
// x and s act on the row under the focus (j/k move it), only on my own open work.
function onFocusedRow(action) {
  const row = findRow(
    document.activeElement?.closest?.('[data-row-key]')?.dataset?.rowKey,
  )
  if (!row || !row.mine || row.cancelled || row.status !== 'Open') return false
  action(row)
}

// Records return to exactly this list (segment, search and filters).
const returnQuery = computed(() => ({
  list: new URLSearchParams(toQuery(state.value)).toString(),
}))
// A search or a filter emptied the list, not the list itself.
const narrowed = computed(() =>
  Boolean(
    state.value.q ||
      state.value.person ||
      state.value.priority ||
      state.value.from ||
      state.value.to ||
      state.value.source !== 'all',
  ),
)
const allClear = computed(
  () =>
    loaded.value &&
    !state.value.q &&
    viewGroups(state.value.segment).every(
      (group) => !sections[group]?.rows?.length,
    ),
)
const allClearAction = computed(() =>
  state.value.segment === 'hoy' && counts.value.upcoming?.value
    ? __('See upcoming ({0})', [countText(counts.value.upcoming)])
    : canCreate.value
      ? __('Add a pendiente')
      : '',
)
function onAllClearAction() {
  if (state.value.segment === 'hoy' && counts.value.upcoming?.value)
    selectSegment('upcoming')
  else startCreate()
}
const rangeLabel = computed(() =>
  [state.value.from, state.value.to]
    .map((day) => (day ? formatDay(day) : '…'))
    .join(' – '),
)
// «Próximos» reads day by day; other flat lists are one block.
const flatBlocks = computed(() =>
  state.value.segment === 'upcoming'
    ? byDay(rows.value).map((block) => ({
        ...block,
        label: dayHeading(block.day, today.value),
      }))
    : [{ day: '', label: '', rows: rows.value }],
)

function groupLabel(group) {
  return (
    {
      overdue: __('Overdue', null, 'Pendientes section'),
      today: __('Today'),
      upcoming: __('Upcoming'),
    }[group] || segmentLabel(group)
  )
}
function emptyText(group) {
  return (
    {
      overdue: __('Nothing overdue.'),
      today: __('Nothing else due today.'),
      upcoming: __('Nothing planned yet.'),
      undated: __('Everything has a date.'),
      assigned: __('Nobody handed you anything open.'),
      team: __('Your team has no open work you can see.'),
      delegated: __('Nothing you handed to others is open.'),
      done: __('Nothing completed yet.'),
    }[group] || __('No pendientes with these filters.')
  )
}

function allLists() {
  return [
    rows.value,
    ...GROUPS.map((g) => sections[g]?.rows || []),
    doneRows.value,
  ]
}
function findRow(key) {
  if (!key) return null
  for (const list of allLists()) {
    const found = list.find((row) => rowKey(row) === key)
    if (found) return found
  }
  return null
}

function update(patch) {
  // Filters keep the open pendiente beside the list; a new list does not.
  const sel = typeof route.query.sel === 'string' ? route.query.sel : ''
  router.replace({
    name: 'Pendientes',
    query: {
      ...toQuery({ ...state.value, ...patch }),
      ...(sel ? { sel } : {}),
    },
  })
}
function selectLink(row) {
  return {
    name: 'Pendientes',
    query: { ...toQuery(state.value), sel: selectionKey(row) },
  }
}
function isSelected(row) {
  const open = selection.value
  return Boolean(
    open && open.doctype === row.doctype && open.name === String(row.name),
  )
}
function closeDetail() {
  router.replace({ name: 'Pendientes', query: toQuery(state.value) })
}
// The pendiente beside the list answered a tap: its row moves here at once, and
// the list is read once its run of taps has settled.
let detailTimer = null
function detailChanged(row) {
  if (row) placeRow(rowKey(row), row)
  clearTimeout(detailTimer)
  detailTimer = setTimeout(settleRead, SETTLE_MS)
}
function selectSegment(segment) {
  if (!segment || segment === state.value.segment) return
  router.push({
    name: 'Pendientes',
    query: toQuery({ ...state.value, segment }),
  })
}
let searchTimer
watch(search, (value) => {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(() => update({ q: value.trim() }), 250)
})

// The list's last answer paints at once on a visit or a filter change; a
// search is not kept, and approval lists load their own rows. «Hoy» and «Mis
// pendientes» share one answer.
const listCache = createListCache('pendientes', () =>
  state.value.q || approvals.value
    ? null
    : [
        serverSegment(state.value.segment),
        state.value.source,
        state.value.priority,
        state.value.from,
        state.value.to,
        state.value.person || '',
      ],
)
function showQueue(response, start = 0) {
  if (response.sections) {
    for (const group of GROUPS) sections[group] = response.sections[group]
    doneCount.value = response.done?.value || 0
    if (!state.value.q) mineAnswer.value = response
  } else {
    rows.value = start ? [...rows.value, ...response.rows] : response.rows
    hasMore.value = response.has_more
    if (!start) people.value = response.people || []
  }
  loaded.value = true
}
function paintCached() {
  listCache.paint((response) => {
    showQueue(response)
    restoreScroll()
  })
}

let generation = 0
async function load(start = 0, { quiet = false } = {}) {
  // Approval lists load their own rows (ApprovalList).
  if (guard.value || approvals.value) return
  const current = ++generation
  const listAt = start ? null : listCache.key()
  // The painted copy already holds the remembered place; the read keeps it.
  const fromCache = !start && listCache.showing()
  const before = quiet ? visibleKeys() : null
  const from = actions.writes.readFrom()
  loading.value = true
  if (!quiet) problem.value = null
  try {
    const response = await pendientesApi('queue', queueArgs(state.value, start))
    if (current !== generation) return
    // A tap since this read started: the read after its run paints the list.
    if (quiet && !actions.writes.isFresh(from)) return
    showQueue(response, start)
    if (before) live.mark(before, visibleKeys())
    if (response.sections && (doneOpen.value || board.value)) loadDone()
    if (!start) listCache.save(listAt, response)
    if (!start && !fromCache && !quiet) restoreScroll()
  } catch (error) {
    if (current === generation && !quiet) problem.value = pendienteError(error)
  } finally {
    if (current === generation) loading.value = false
  }
}
// The counts of the smart lists come with «Mis pendientes»; another view asks
// for them once, without touching what is on screen.
let countsGeneration = 0
async function loadCounts() {
  if (sectioned.value || state.value.q) return
  const current = ++countsGeneration
  try {
    const response = await pendientesApi(
      'queue',
      queueArgs({ ...state.value, segment: 'mine', q: '' }, 0),
    )
    if (current !== countsGeneration) return
    mineAnswer.value = response
  } catch {
    /* the island just shows no figures */
  }
}
function visibleKeys() {
  return [
    ...rows.value,
    ...GROUPS.flatMap((group) => sections[group]?.rows || []),
  ].map(rowKey)
}

// Live: a pendiente a teammate assigns appears without a reload,
// highlighted for a moment; the worker's own saves are already on screen.
const live = useLiveList(
  () =>
    guard.value || approvals.value
      ? ''
      : ['ToDo', ...(boot.value?.sources?.['CRM Task'] ? ['CRM Task'] : [])],
  () => load(0, { quiet: true }),
)
const fresh = computed(() => live.fresh.value)

// The pills («Por aprobar», «Esperando respuesta») are read again when what
// they count changes (an ask, the assistant's proposals), the tab comes back or
// the socket reconnects, never on the hub's minute check nor on the echo of
// this list's taps.
const APPROVAL_DOCTYPES = ['ToDo', 'Asistente Accion', 'Asistente Hallazgo']
const OWN_ECHO_MS = 4000
const COUNTS_FRESH_MS = 20000
let lastTap = 0,
  countsReadAt = 0
const socket = getCurrentInstance()?.appContext.config.globalProperties.$socket
useLiveWatch(socket ? liveHub(socket) : null, APPROVAL_DOCTYPES, (batch) => {
  const now = Date.now()
  if (batch.reason === 'change') {
    if (actions.writes.queued || now - lastTap < OWN_ECHO_MS) return
  } else if (
    !['connect', 'reconnect', 'resync'].includes(batch.reason) ||
    now - countsReadAt < COUNTS_FRESH_MS
  )
    return
  loadApprovalCounts()
})

// Back from a record (phone back gesture, browser back or «Back to
// Pendientes») returns to the same row. The position is saved when leaving and
// while scrolling, and restored only once the sections have rendered and the
// phone header has settled (utils/listScroll).
// Keyed by the list's normalized state, so «Back to Pendientes» (rebuilt from
// the record's `list` query) and browser back find the same entry.
const scrollKey = () => `muelle:pendientes:scroll:${returnQuery.value.list}`
let stopRestore = null
let leaving = false
// «Por aprobar» / «Esperando respuesta» load their own rows (ApprovalList): they
// are on screen once it says so, not when this page's own list has loaded.
const approvalReady = ref(false)
function rememberScroll() {
  // Not mid-restore (clamped in-between positions), nor while the rows are off
  // screen: a collapsed list would save the top and lose the place.
  const ready = approvals.value ? approvalReady.value : loaded.value
  if (leaving || stopRestore || !ready || !scroller.value) return
  writeScroll(sessionStore(), scrollKey(), captureScroll(scroller.value))
}
// Resolves once the list holds the place again (or there is none to restore),
// so the approval list moves its focus only after it (ApprovalList `restore`).
async function restoreScroll() {
  const saved = readScroll(sessionStore(), scrollKey())
  if (!saved?.top) return
  await nextTick()
  const el = scroller.value
  if (!el) return
  stopRestore?.()
  await new Promise((resolve) => {
    let stop = null,
      finished = false
    stop = settleScroll(el, () => scrollTarget(el, saved), {
      onDone: () => {
        finished = true
        if (stopRestore === stop) stopRestore = null
        rememberScroll()
        resolve()
      },
    })
    // Without frames (no rAF) nothing settles: nothing to wait for.
    if (finished || !globalThis.requestAnimationFrame) return resolve()
    stopRestore = stop
  })
}
onBeforeRouteLeave(() => {
  stopRestore?.()
  rememberScroll()
})
onBeforeUnmount(() => {
  // the route has already changed here: never save under the next page's key
  leaving = true
  stopRestore?.()
  clearTimeout(detailTimer)
  clearTimeout(searchTimer)
})

// Where a row sits now: its list, its index and the count it adds to.
function whereIs(key) {
  for (const group of GROUPS) {
    const list = sections[group]?.rows
    const index = list ? list.findIndex((row) => rowKey(row) === key) : -1
    if (index >= 0) return { list, index, group }
  }
  for (const [list, group] of [
    [doneRows.value, 'done'],
    [rows.value, ''],
  ]) {
    const index = list.findIndex((row) => rowKey(row) === key)
    if (index >= 0) return { list, index, group }
  }
  return null
}
// Where a row belongs in this view now (null: this view no longer shows it).
function homeOf(row) {
  const segment = state.value.segment
  if (sectioned.value) {
    if (row.status === 'Closed')
      return row.cancelled ? null : { list: doneRows.value, group: 'done' }
    const group = groupOf(row, today.value)
    if (!viewGroups(segment).includes(group)) return null
    sections[group] ||= { rows: [], has_more: false, count: null }
    sections[group].rows ||= []
    return { list: sections[group].rows, group }
  }
  if ((row.status === 'Closed') !== (segment === 'done')) return null
  if (
    ['overdue', 'today', 'undated', 'upcoming'].includes(segment) &&
    groupOf(row, today.value) !== segment
  )
    return null
  return { list: rows.value, group: '' }
}
function bump(group, by) {
  if (group === 'done') doneCount.value = Math.max(0, doneCount.value + by)
  else if (group) bumpCount(group, by)
}
// Into its day: the done fold takes it on top, a section by its date.
function slotIn(list, row, group) {
  if (group === 'done') return 0
  const day = String(row.date || '9999-12-31')
  const at = list.findIndex((item) => String(item.date || '9999-12-31') > day)
  return at < 0 ? list.length : at
}
// A tap's answer: the row takes its patch and moves to where it belongs now;
// the function returned puts it back where it was, as it was.
function placeRow(key, patch) {
  const from = whereIs(key)
  if (!from) return () => {}
  const before = from.list[from.index]
  const after = { ...before, ...patch }
  const to = homeOf(after)
  if (to && to.list === from.list) from.list[from.index] = after
  else {
    from.list.splice(from.index, 1)
    bump(from.group, -1)
    if (to) {
      to.list.splice(slotIn(to.list, after, to.group), 0, after)
      bump(to.group, 1)
    }
  }
  const kept = Object.fromEntries(Object.keys(patch).map((k) => [k, before[k]]))
  return () => {
    const now = whereIs(key)
    const back = { ...(now ? now.list[now.index] : after), ...kept }
    if (now) {
      now.list.splice(now.index, 1)
      bump(now.group, -1)
    }
    from.list.splice(Math.min(from.index, from.list.length), 0, back)
    bump(from.group, 1)
  }
}
function bumpCount(group, by) {
  const count = sections[group]?.count
  if (count) count.value = Math.max(0, count.value + by)
}

// One set of row actions (usePendienteActions): a tick, a star, a subtask, a
// reschedule or a move answers at the tap, Undo sits in the toast, a refusal
// puts the row back where it was with the reason; the writes queue and one
// read of the list follows a run of taps.
const SETTLE_MS = 800
const actions = usePendienteActions({
  locate: findRow,
  replace: (key, patch) => {
    lastTap = Date.now()
    return placeRow(key, patch)
  },
  place: placeNew,
  settle: settleRead,
  today: () => today.value,
  settleMs: SETTLE_MS,
})
// The read after a run: one in flight, and one more if a run ended meanwhile.
let settling = null,
  owed = false
async function settleRead() {
  if (settling) {
    owed = true
    return
  }
  settling = load(0, { quiet: true })
  try {
    await settling
  } finally {
    settling = null
  }
  if (owed) {
    owed = false
    settleRead()
  }
}

// ── new pendientes ──
// New work shows at once, still saving, on top of its day where this list
// shows it (Google Tasks) → a function that takes the server's row in its
// place, or takes it off (null).
function placeNew(temp) {
  const list = temp.mine ? listFor(temp) : null
  if (!list) return null
  list.unshift(temp)
  if (sectioned.value) bumpCount(temp.group, 1)
  lastTap = Date.now()
  const key = rowKey(temp)
  return (row) => {
    const index = list.findIndex((item) => rowKey(item) === key)
    if (index < 0) return
    if (row) {
      list.splice(index, 1, row)
      live.mark([], [rowKey(row)])
      return
    }
    list.splice(index, 1)
    if (sectioned.value) bumpCount(temp.group, -1)
  }
}
// The quick line becomes a row at once; a refusal gives the words back.
async function quickAdd({ values, parsed }) {
  const others = Boolean(values.assigned_to)
  const temp = tempRow(
    {
      doctype: 'ToDo',
      description: values.description,
      date: values.date || null,
      time: values.date && values.time ? values.time : null,
      priority: values.priority,
      repeat: values.repeat || null,
      mine: !others,
    },
    today.value,
  )
  const swap = placeNew(temp)
  lastTap = Date.now()
  await actions.writes.run(() => addRow({ values, parsed, swap, others }))
}
async function addRow({ values, parsed, swap, others }) {
  try {
    const response = await pendientesApi('create', {
      ...values,
      request_id: requestId(),
    })
    swap?.(response.row)
    if (others)
      toast.success(__('Handed to {0}', [parsed.person?.name || '']), {
        action: {
          label: __('See'),
          onClick: () => selectSegment('delegated'),
        },
      })
    else if (!swap)
      toast.success(
        __('Added for {0}', [
          values.date ? dayHeading(values.date, today.value) : __('No date'),
        ]),
        {
          action: {
            label: __('See'),
            onClick: () => selectSegment(values.date ? 'upcoming' : 'mine'),
          },
        },
      )
  } catch (error) {
    swap?.(null)
    if (!composer.value?.text)
      composer.value?.restore(parsed.title && textOf(parsed))
    pendienteToast(error)
  }
}
// The words as typed, to give back after a refusal.
function textOf(parsed) {
  return [parsed.title, ...parsed.tokens.map((token) => token.text)].join(' ')
}
// The list on screen a new row belongs in (null: another view shows it).
function listFor(row) {
  if (
    state.value.q ||
    state.value.priority ||
    state.value.source === 'CRM Task'
  )
    return null
  if (sectioned.value) {
    if (!viewGroups(state.value.segment).includes(row.group)) return null
    sections[row.group] ||= { rows: [], has_more: false, count: null }
    sections[row.group].rows ||= []
    return sections[row.group].rows
  }
  if (state.value.segment === 'upcoming' && row.group === 'upcoming')
    return rows.value
  return null
}
function detailsFromComposer(parsed) {
  composerOpen.value = false
  openCreate(null, {
    title: parsed.title,
    date: parsed.date || '',
    time: parsed.date ? parsed.time || '' : '',
    priority: parsed.priority || 'Medium',
    repeat: parsed.repeat || '',
    assigned_to: parsed.person?.user || '',
    assigned_name: parsed.person?.name || '',
  })
}

// ── my order: drag on the desk, long-press on the phone ──
const ordered = computed(
  () =>
    ['mine', 'hoy', 'upcoming'].includes(state.value.segment) &&
    !state.value.q &&
    !board.value,
)
function canReorder(row) {
  return (
    ordered.value &&
    row.mine &&
    !row.pending &&
    !row.cancelled &&
    row.status === 'Open'
  )
}
useReorder(scroller, { onDrop: dropped, enabled: () => ordered.value })
async function dropped({ list: name, key, keys }) {
  const target = name.startsWith('day:') ? rows.value : sections[name]?.rows
  if (!target) return
  const row = target.find((item) => rowKey(item) === key)
  if (!row) return
  // The new order on screen at once: the dragged rows take the slots the
  // draggable rows held (a row still saving keeps its place).
  const byKey = new Map(target.map((item) => [rowKey(item), item]))
  const inList = keys.map((k) => byKey.get(k)).filter(Boolean)
  const slots = inList.map((item) => target.indexOf(item)).sort((a, b) => a - b)
  slots.forEach((slot, index) => (target[slot] = inList[index]))
  // A row dropped among another day's rows of «Próximos» moves to that day.
  const at = target.indexOf(row)
  const neighbour =
    target[at - 1]?.date && name !== 'overdue' ? target[at - 1] : target[at + 1]
  let day = row.date
  if (
    (name === 'upcoming' || name.startsWith('day:')) &&
    neighbour?.date &&
    neighbour.date !== row.date
  )
    day = neighbour.date
  // Its new day goes as every reschedule does (Undo, the version chain); the
  // order follows it, and only if the day was taken.
  const moved = day !== row.date ? actions.reschedule(row, day) : null
  const sameDay = target
    .filter((item) => (item.date || '') === (day || '') && canReorder(item))
    .slice(0, 200)
  if (sameDay.length < 2) return
  lastTap = Date.now()
  await actions.writes.run(async () => {
    if (moved && !(await moved)) return
    try {
      await pendientesApi('reorder', {
        rows: sameDay.map((item) => ({
          doctype: item.doctype,
          name: String(item.name),
        })),
      })
    } catch (error) {
      // The read after this run puts the list back as the server has it.
      pendienteToast(error)
    }
  })
}

// The board shows the list's rows; «Mis pendientes» adds the recent done ones.
const boardRows = computed(() =>
  sectioned.value
    ? [
        ...viewGroups(state.value.segment).flatMap(
          (group) => sections[group]?.rows || [],
        ),
        ...doneRows.value,
      ]
    : rows.value,
)
let doneGeneration = 0
async function loadDone() {
  const current = ++doneGeneration
  try {
    const response = await pendientesApi(
      'queue',
      queueArgs({ ...state.value, segment: 'done' }, 0),
    )
    if (current !== doneGeneration) return
    doneRows.value = (response.rows || []).slice(0, 10)
  } catch (error) {
    if (current === doneGeneration) problem.value = pendienteError(error)
  }
}
function toggleDone() {
  doneOpen.value = !doneOpen.value
  if (doneOpen.value) loadDone()
}
// The + (and «c»): the quick line where it can write a pendiente, else the editor.
function startCreate() {
  if (canQuickAdd.value) {
    if (phone.value) composerOpen.value = true
    else composer.value?.focus()
    return
  }
  fabCreate()
}
function fabCreate() {
  if (canQuickAdd.value && phone.value) composerOpen.value = true
  else if (boot.value?.capabilities?.create) openCreate()
  else newSalesTask()
}
function salesFromCreate() {
  createOpen.value = false
  newSalesTask()
}
function openComplete(row) {
  selected.value = findRow(rowKey(row)) || row
  completeOpen.value = true
}
// The row was done at the tap; the read after the run brings the rest.
function afterComplete(response) {
  toast.success(
    response.created
      ? __('Done. Next pendiente scheduled.')
      : __('Pendiente completed'),
  )
}

// Contextual creation: /crm/pendientes?create=1&reference_type=…&return_to=…
// The quick line's words stay the sheet's prefill until its save answers.
function openCreate(reference = null, prefill = null) {
  createReference.value = reference
  createPrefill.value = prefill
  createOpen.value = true
}
// A sales task with assignee, activity and time: CRM's native create form.
function newSalesTask() {
  nativeEditor.value = true
  showModal({
    doctype: 'CRM Task',
    title: __('Task'),
    defaults: {
      status: 'Todo',
      priority: 'Medium',
      assigned_to: boot.value?.user,
      due_date: today.value ? `${today.value} 09:00:00` : undefined,
    },
    callbacks: { afterInsert: () => load() },
  })
}
function afterCreate(row) {
  const target = route.query.return_to
  if (typeof target === 'string' && target.startsWith('/crm/')) {
    const safe = safeIntendedRoute(target)
    const separator = safe.includes('?') ? '&' : '?'
    router.replace(
      safe.replace(/^\/crm/, '') +
        `${separator}done=${encodeURIComponent(`${row.doctype}:${row.name}`)}`,
    )
    return
  }
  // What the quick line held is now this pendiente.
  if (createPrefill.value && composer.value) composer.value.restore('')
  toast.success(__('Pendiente saved'), {
    action: {
      label: __('Open', null, 'Open a record'),
      onClick: () =>
        router.push(
          split.value
            ? selectLink(row)
            : pendienteRoute(row, returnQuery.value),
        ),
    },
  })
  if (route.query.create) update({})
}

async function handoffs() {
  const query = route.query
  if (typeof query.pendiente === 'string' && query.pendiente) {
    try {
      const found = await pendientesApi('locate', { name: query.pendiente })
      router.replace(pendienteRoute(found, returnQuery.value))
    } catch (error) {
      problem.value = pendienteError(error)
      update({})
    }
    return true
  }
  const reference =
    typeof query.reference_type === 'string' && query.reference_name
      ? {
          reference_type: query.reference_type,
          reference_name: String(query.reference_name),
          reference_label: String(query.reference_label || ''),
        }
      : null
  if (query.create === '1' && canCreateOn(reference, boot.value))
    openCreate(reference)
  return false
}

async function start() {
  guard.value = ''
  // The last answer shows before the boot and the read even start.
  paintCached()
  try {
    const shell = await loadShell()
    if (!shell?.modules?.pendientes?.enabled) {
      guard.value =
        shell?.modules?.pendientes?.reason ||
        __('Ask your manager for permission to read your pendientes.')
      return
    }
  } catch (error) {
    guard.value = pendienteError(error).detail
    return
  }
  if (await handoffs()) return
  load()
  loadCounts()
  loadApprovalCounts()
}
// The pills' counts: on open and when what they count changes (the live watch
// above); a decision moves its pill at the tap and the list's next read sets it.
let approvalCountsGeneration = 0
async function loadApprovalCounts() {
  const capabilities = boot.value?.capabilities || {}
  if (!capabilities.approve && !capabilities.waiting) return
  countsReadAt = Date.now()
  const current = ++approvalCountsGeneration
  try {
    const response = await aprobacionesApi('counts')
    if (current !== approvalCountsGeneration) return
    approvalCounts.value = response
  } catch {
    if (current === approvalCountsGeneration) approvalCounts.value = null
  }
}
// The approval list has its rows on screen (it restores the place itself through
// `restore` before moving the focus); from now on scrolling saves the place. Its
// read carries the view's total, so the pill takes it without a counts read.
function approvalLoaded(count) {
  approvalReady.value = true
  if (count)
    approvalCounts.value = {
      ...approvalCounts.value,
      [state.value.segment]: count,
    }
}
// A tap in the approval list: its row left (-1), came back (+1) or a write ended
// (0). The echo of its own write reads nothing, and a counts read from before the
// tap no longer lands.
function approvalDecided(delta) {
  lastTap = Date.now()
  const count = approvalCounts.value?.approve
  if (!delta || !count || count.capped) return
  approvalCountsGeneration++
  approvalCounts.value = {
    ...approvalCounts.value,
    approve: { ...count, value: Math.max(0, count.value + delta) },
  }
}
async function retryBoot() {
  await loadShell({ refresh: true }).catch(() => {})
  start()
}
async function copyRequest() {
  const text = __(
    'I need access to Pendientes: permission to read my ToDo (and Sales tasks, if I sell). Please review my user.',
  )
  try {
    await navigator.clipboard.writeText(text)
    copied.value = __('Request copied. Share it with your manager.')
  } catch {
    copied.value = text
  }
}

watch(
  () => [
    state.value.segment,
    state.value.q,
    state.value.source,
    state.value.priority,
    state.value.from,
    state.value.to,
    state.value.person,
  ],
  ([segment], [was]) => {
    if (search.value.trim() !== state.value.q) search.value = state.value.q
    // «Hoy» and «Mis pendientes» are one answer: switching keeps the rows.
    const same =
      serverSegment(segment) === serverSegment(was) && segment !== was
    if (!same) {
      loaded.value = false
      rows.value = []
    }
    // Another list names other people; a person's chip keeps the row in place.
    if (segment !== was) people.value = []
    if (boot.value?.enabled) {
      if (!same) paintCached()
      load(0, { quiet: same })
      loadCounts()
    }
  },
)
// Another approval list (segment, kind, search): its rows are not on screen yet.
watch(board, (on) => {
  if (on && sectioned.value) loadDone()
})
watch(
  () => [state.value.segment, state.value.kind, state.value.q],
  () => (approvalReady.value = false),
)
onMounted(start)
function reloadAfterConflict() {
  completeOpen.value = false
  load()
}
</script>
<style scoped>
/* A row that leaves (done, moved) lifts out while the rest close the gap. */
.pd-list-move {
  transition: transform 200ms cubic-bezier(0.2, 0.8, 0.2, 1);
}
.pd-list-enter-active {
  transition:
    opacity 180ms ease-out,
    transform 180ms cubic-bezier(0.2, 0.8, 0.2, 1);
}
.pd-list-leave-active {
  position: absolute;
  inset-inline: 0;
  transition:
    opacity 160ms ease-in,
    transform 160ms ease-in;
}
.pd-list-enter-from {
  opacity: 0;
  transform: translateY(-6px);
}
.pd-list-leave-to {
  opacity: 0;
  transform: translateY(12px);
}
.pd-bump-enter-active {
  transition:
    transform 180ms cubic-bezier(0.2, 0.8, 0.2, 1),
    opacity 180ms ease-out;
}
.pd-bump-enter-from {
  transform: translateY(-40%);
  opacity: 0;
}
@media (prefers-reduced-motion: reduce) {
  .pd-list-move,
  .pd-list-enter-active,
  .pd-list-leave-active,
  .pd-bump-enter-active {
    transition: opacity 120ms;
  }
  .pd-list-enter-from,
  .pd-list-leave-to,
  .pd-bump-enter-from {
    transform: none;
  }
}
</style>
