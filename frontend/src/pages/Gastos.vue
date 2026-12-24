<template>
  <ModuleLayout
    title="Gastos"
    :entries="entries"
    :active-key="state.po ? '' : state.segment"
    @select="selectSegment"
  >
    <section
      v-if="guard"
      role="alert"
      class="mx-auto w-full max-w-xl space-y-4 p-6"
    >
      <h1 class="text-xl font-semibold">
        {{ __('Gastos is not available') }}
      </h1>
      <p class="text-base text-ink-gray-7">{{ guard }}</p>
      <div class="flex flex-wrap gap-2">
        <Button :label="__('Retry permissions')" @click="retryBoot" />
        <Button :label="__('Copy access request')" @click="copyRequest" />
        <Button :label="__('Back', null, 'Gastos')" @click="router.back()" />
      </div>
      <p v-if="copied" role="status" class="text-sm text-ink-gray-6">
        {{ copied }}
      </p>
    </section>
    <div
      v-else-if="!boot"
      role="status"
      class="px-6 py-8 text-sm text-ink-gray-6"
    >
      {{ __('Loading…', null, 'Gastos') }}
    </div>
    <template v-else-if="state.segment === 'empleados'">
      <PowerAppBar
        v-if="list.phone.value"
        :title="segmentLabel(state.segment)"
        :entries="phoneEntries"
        :active="state.segment"
        :searchable="false"
        @select="selectSegment"
      />
      <ClaimsQueue :boot="boot" @segment="selectSegment" />
    </template>
    <!-- relative: the phone's «Nueva factura» FAB sits at its bottom end. -->
    <div v-else class="relative flex min-h-0 flex-1 flex-col">
      <div
        :ref="(el) => (list.scroller.value = el)"
        class="flex min-h-0 flex-1 flex-col overflow-y-auto"
        data-gastos-scroller
        @scroll.passive="list.rememberScroll"
      >
        <PowerAppBar
          v-if="list.phone.value"
          v-model:search="list.search.value"
          v-model:search-open="list.searchOpen.value"
          :title="
            state.po
              ? __('Bills of order {0}', [state.po])
              : segmentLabel(state.segment)
          "
          :count="state.po ? undefined : countLabel(state.segment)"
          :loading="list.loading.value && rows.length > 0"
          :entries="phoneEntries"
          :active="state.segment"
          :search-label="__('Search supplier, bill or invoice number')"
          :selectable="rows.length > 0 && canSelect"
          :select-label="__('Select bills')"
          :selecting="list.selecting.value"
          :selected-count="list.selected.value.size"
          @select="selectSegment"
          @start-select="list.selecting.value = true"
          @select-all="list.selectAll"
          @clear-selection="list.clearSelection"
        >
          <template #actions>
            <CapturarDocumentoButton
              variant="appbar"
              :targets="['Purchase Invoice']"
              return-label="Gastos"
            />
          </template>
          <template v-if="owed.length && !finding" #summary>
            <span v-for="total in owed" :key="total.currency"
              >{{ __('Owed', null, 'Gastos') }}
              <strong class="tabular-nums">{{
                money(total.amount, total.currency)
              }}</strong></span
            >
            <span v-if="counts?.vencidas"
              >{{ __('Overdue', null, 'Gastos') }}
              <strong class="tabular-nums text-ink-red-7">{{
                countText(counts.vencidas)
              }}</strong></span
            >
          </template>
          <!-- Search opens the filters under it (ui/AppBar #search-panel). -->
          <template #search-panel>
            <FilterChips
              v-if="state.segment === 'por-pagar' && !state.po"
              inline
              data-gastos-chips
              :model-value="state.chip"
              :chips="dueChips"
              :label="__('Filter by due date')"
              @update:model-value="(value) => list.navigate({ chip: value })"
            />
            <section
              v-if="state.segment === 'por-registrar' && !state.po"
              :aria-label="__('Shortcuts')"
            >
              <button
                type="button"
                :class="chipClass(false)"
                data-gastos-cfdi
                @click="openCfdiImport"
              >
                <LucideUpload class="size-3.5" aria-hidden="true" />
                {{ __('Upload supplier CFDI (XML)') }}
              </button>
            </section>
            <RecentPicks
              :picks="recentBills.picks.value"
              @pick="openRecent"
              @clear="recentBills.clear()"
            />
          </template>
          <template v-if="state.segment === 'por-pagar' && !state.po" #active>
            <FilterChips
              summary
              :model-value="state.chip"
              :chips="dueChips"
              @update:model-value="(value) => list.navigate({ chip: value })"
            />
          </template>
        </PowerAppBar>
        <header
          v-else
          class="yields flex flex-wrap items-center gap-3 px-4 pb-2 pt-4 sm:px-6 sm:pt-6"
        >
          <div class="min-w-0 flex-1">
            <h1 class="truncate text-xl font-semibold text-ink-gray-9">
              {{
                state.po
                  ? __('Bills of order {0}', [state.po])
                  : segmentLabel(state.segment)
              }}
            </h1>
            <p class="text-sm text-ink-gray-6">{{ subtitle }}</p>
          </div>
          <button
            type="button"
            class="text-sm text-ink-gray-6 hover:text-ink-gray-8"
            :aria-keyshortcuts="'Alt+H'"
            @click="openShortcutSheet()"
          >
            <kbd
              class="rounded-4 border border-outline-gray-2 px-1.5 py-0.5 text-xs"
              >?</kbd
            >
            {{ __('Keyboard shortcuts') }}
          </button>
          <CapturarDocumentoButton
            :targets="['Purchase Invoice']"
            return-label="Gastos"
          />
          <Button
            v-if="door"
            variant="solid"
            :icon-left="LucidePlus"
            class="min-h-11 sm:min-h-8"
            :label="__('New bill')"
            data-testid="gastos-new"
            @click="router.push(door)"
          />
        </header>
        <!-- The month's budget, one row: how much of it the month has used. -->
        <RouterLink
          v-if="budgetOn && !state.po && !finding"
          to="/gastos/presupuesto"
          class="press mx-4 my-2 flex min-h-11 items-center gap-3 large-text:flex-wrap rounded-6 border border-outline-gray-2 px-3 py-2 text-sm active:bg-surface-gray-1 sm:mx-6 [@media(hover:hover)]:hover:bg-surface-gray-1"
          data-testid="gastos-presupuesto"
        >
          <span
            class="lucide-wallet size-5 flex-none text-ink-gray-6"
            aria-hidden="true"
          />
          <span
            class="min-w-0 flex-1 truncate text-ink-gray-9 large-text:min-w-32"
            >{{ budgetDoor.title }}</span
          >
          <span
            v-if="budgetDoor.meta"
            class="num flex-none tabular-nums"
            :class="
              budgetDoor.tone === 'danger'
                ? 'text-ink-red-7'
                : budgetDoor.tone === 'warning'
                  ? 'text-ink-amber-9'
                  : 'text-ink-gray-6'
            "
            >{{ budgetDoor.meta }}</span
          >
          <span
            class="lucide-chevron-right size-4 flex-none text-ink-gray-5"
            aria-hidden="true"
          />
        </RouterLink>
        <!-- The payments that repeat: each charge books itself and ties to
             its bank line and CFDI. -->
        <RouterLink
          v-if="subsDoor && !state.po && !finding"
          to="/gastos/suscripciones"
          class="press mx-4 my-2 flex min-h-11 items-center gap-3 large-text:flex-wrap rounded-6 border border-outline-gray-2 px-3 py-2 text-sm active:bg-surface-gray-1 sm:mx-6 [@media(hover:hover)]:hover:bg-surface-gray-1"
          data-testid="gastos-suscripciones"
        >
          <span
            class="lucide-repeat size-5 flex-none text-ink-gray-6"
            aria-hidden="true"
          />
          <span class="min-w-0 flex-1 truncate text-ink-gray-9">{{
            __('Subscriptions you pay', null, 'Suscripciones')
          }}</span>
          <span
            v-if="subsDoor.candidatas"
            class="num flex-none tabular-nums text-ink-amber-9"
            >{{
              __('{0} repeat', [subsDoor.candidatas], 'Suscripciones')
            }}</span
          >
          <span
            class="lucide-chevron-right size-4 flex-none text-ink-gray-5"
            aria-hidden="true"
          />
        </RouterLink>
        <CapturasPendientes
          v-if="!state.po && !finding"
          :targets="['Purchase Invoice', 'Payment Entry', 'Journal Entry']"
          return-label="Gastos"
        />
        <div
          v-if="state.po"
          class="mx-4 my-3 flex flex-wrap items-center gap-2 rounded-6 bg-surface-gray-2 p-3 text-sm sm:mx-6 sm:mt-0"
        >
          <span class="min-w-0 flex-1">{{
            __('Showing only the bills of this purchase order.')
          }}</span>
          <RouterLink
            class="min-h-11 py-2 text-ink-blue-link underline"
            :to="{ name: 'CompraOrden', params: { name: state.po } }"
            >{{ __('Back to the order') }}</RouterLink
          >
          <Button :label="__('See all bills')" @click="clearOrder" />
        </div>
        <!-- One chip row (S1 FilterChips), as Cobranza's: tap again for all. -->
        <FilterChips
          v-if="state.segment === 'por-pagar' && !state.po && !list.phone.value"
          class="yields pt-2 sm:pt-0"
          data-gastos-chips
          :model-value="state.chip"
          :chips="dueChips"
          :label="__('Filter by due date')"
          @update:model-value="(value) => list.navigate({ chip: value })"
        />
        <div
          class="flex flex-wrap items-center gap-2 px-4 pb-3 pt-2 empty:hidden sm:px-6 sm:pt-0"
        >
          <FormControl
            v-if="!list.phone.value"
            v-model="list.search.value"
            class="w-full min-w-0 sm:w-auto sm:max-w-xs sm:flex-1"
            type="search"
            :placeholder="__('Search supplier, bill or invoice number')"
            :aria-label="__('Search supplier, bill or invoice number')"
            :aria-keyshortcuts="'/'"
            data-power-search
          />
          <Button
            v-if="
              state.segment === 'por-registrar' &&
              !state.po &&
              !list.phone.value
            "
            :icon-left="LucideUpload"
            class="min-h-11 sm:min-h-8"
            :label="__('Upload supplier CFDI (XML)')"
            @click="openCfdiImport"
          />
        </div>
        <div
          v-if="problem"
          role="alert"
          class="mx-4 mb-3 rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7 sm:mx-6"
        >
          <strong>{{ problem.title }}.</strong> {{ problem.detail }}
          <Button
            class="ml-2"
            :label="__('Retry', null, 'Gastos')"
            @click="retry"
          />
        </div>
        <div
          class="flex-1"
          :class="door && list.phone.value ? 'pb-24' : 'pb-6'"
        >
          <div
            v-if="list.loading.value && !rows.length"
            role="status"
            class="px-6 py-8 text-sm text-ink-gray-6"
          >
            {{ __('Loading bills…') }}
          </div>
          <div
            v-else-if="!rows.length"
            class="mx-auto max-w-md px-6 py-10 text-center text-ink-gray-7"
          >
            <p class="text-lg font-semibold">{{ emptyTitle }}</p>
            <p class="mt-1 text-sm">{{ emptyBody }}</p>
            <Button
              v-if="state.chip"
              class="mt-3 min-h-11 sm:min-h-8"
              :label="__('Show every bill')"
              @click="list.navigate({ chip: '' })"
            />
            <Button
              v-if="door && !state.q && !list.phone.value"
              variant="solid"
              :icon-left="LucidePlus"
              class="mt-3 min-h-11 sm:min-h-8"
              :label="__('New bill')"
              @click="router.push(door)"
            />
            <a
              v-if="state.po && boot?.capabilities?.desk"
              class="mt-4 inline-block min-h-11 py-2 text-ink-blue-link underline"
              :href="`/app/purchase-order/${encodeURIComponent(state.po)}`"
              >{{ __('Open the full order form to bill it') }}</a
            >
          </div>
          <!-- Where the list has room the bills read as a table: one header, a
               column per fact. -->
          <div
            v-if="wide && rows.length"
            class="flex items-center border-b border-outline-gray-1 text-sm text-ink-gray-6"
            aria-hidden="true"
            data-gastos-columnas
          >
            <span v-if="canSelect" class="w-10 flex-none" />
            <span
              class="gastos-fila min-w-0 flex-1 px-4 py-2 sm:px-6"
              :class="[
                canSelect ? 'sm:pl-2' : '',
                draftDates ? 'gastos-borrador' : '',
              ]"
            >
              <span>{{ __('Supplier') }}</span>
              <span>{{ __('Status') }}</span>
              <span>{{ draftDates ? __('Date', null, CTX) : __('Due') }}</span>
              <span class="text-right">{{ __('Total') }}</span>
              <span v-if="!draftDates" class="text-right">{{
                __('Balance')
              }}</span>
            </span>
          </div>
          <ul
            v-if="rows.length"
            :ref="(el) => (list.listbox.value = el)"
            tabindex="0"
            class="divide-y divide-outline-gray-1 focus:outline-none"
            role="listbox"
            :aria-label="segmentLabel(state.segment)"
            :aria-multiselectable="true"
            :aria-activedescendant="
              list.focusKey.value ? list.domId(list.focusKey.value) : undefined
            "
          >
            <li
              v-for="row in rows"
              :id="list.domId(row.name)"
              :key="row.name"
              role="option"
              :aria-selected="list.selected.value.has(row.name)"
              :data-row-key="row.name"
              class="group relative"
              :class="[
                list.focusKey.value === row.name ? 'bg-surface-gray-2' : '',
                list.selected.value.has(row.name) ? 'bg-surface-blue-1' : '',
              ]"
            >
              <div class="flex items-start">
                <label
                  v-if="
                    canSelect && (!list.phone.value || list.selecting.value)
                  "
                  class="flex w-10 shrink-0 cursor-pointer items-center justify-end"
                  :class="wide ? 'min-h-12' : 'min-h-14'"
                  :aria-label="__('Select {0}', [row.bill_no || row.name])"
                >
                  <input
                    type="checkbox"
                    class="h-5 w-5 rounded-4"
                    :checked="list.selected.value.has(row.name)"
                    @change="list.toggleRow(row)"
                  />
                </label>
                <a
                  v-if="wide"
                  :href="recordHref(row)"
                  class="gastos-fila min-h-12 min-w-0 flex-1 px-4 py-2 hover:bg-surface-gray-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink-blue-link sm:px-6"
                  :class="[
                    canSelect ? 'sm:pl-2' : '',
                    draftDates ? 'gastos-borrador' : '',
                  ]"
                  data-gastos-fila
                  @click="onRowOpen($event, row)"
                >
                  <span class="min-w-0">
                    <span
                      class="block truncate font-medium text-ink-gray-9"
                      :title="row.party"
                      >{{ row.party || __('Supplier not visible') }}</span
                    >
                    <span class="block truncate text-sm text-ink-gray-6"
                      ><span class="num">{{ row.bill_no || row.name }}</span
                      ><template v-if="multiCompany && row.company">
                        · {{ row.company }}</template
                      ></span
                    >
                  </span>
                  <span class="break-words text-sm text-ink-gray-8">{{
                    stateCell(row)
                  }}</span>
                  <!-- Only the overdue words turn red; they wrap, never cut. -->
                  <span
                    class="break-words text-sm"
                    :class="
                      row.overdue
                        ? 'font-medium text-ink-red-7'
                        : 'text-ink-gray-8'
                    "
                    data-testid="gasto-due"
                    >{{ dateCell(row) }}</span
                  >
                  <!-- A draft owes nothing yet: its total is the figure. -->
                  <span
                    class="num text-right"
                    :class="
                      draftDates
                        ? 'text-base font-semibold text-ink-gray-9'
                        : 'text-sm text-ink-gray-8'
                    "
                    >{{ money(row.total, row.currency) }}</span
                  >
                  <span
                    v-if="!draftDates"
                    class="num text-right text-base"
                    :class="
                      paying.has(row.name)
                        ? 'text-ink-gray-6'
                        : 'font-semibold text-ink-gray-9'
                    "
                    data-gastos-saldo
                    >{{
                      Number(row.docstatus) === 1
                        ? money(
                            balanceOf(row),
                            row.owed_currency || row.currency,
                          )
                        : ''
                    }}</span
                  >
                </a>
                <a
                  v-else
                  :href="recordHref(row)"
                  class="flex min-h-14 min-w-0 flex-1 items-start gap-3 px-4 py-3 hover:bg-surface-gray-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink-blue-link sm:px-6"
                  :class="
                    canSelect && (!list.phone.value || list.selecting.value)
                      ? 'pl-2 sm:pl-2'
                      : ''
                  "
                  @click="onRowOpen($event, row)"
                >
                  <Icon
                    :icon="
                      Number(row.docstatus) === 0 ? 'file-text' : 'credit-card'
                    "
                    class="mt-0.5 h-4 w-4 shrink-0 text-ink-gray-5"
                  />
                  <span class="min-w-0 flex-1">
                    <span class="block truncate font-medium text-ink-gray-9">
                      {{ row.party || __('Supplier not visible') }}
                    </span>
                    <span class="block truncate text-sm text-ink-gray-6">
                      {{
                        // A payment saving leads the line: a long folio is
                        // cut, the state never is.
                        (paying.has(row.name)
                          ? [payingLabel(row), row.bill_no]
                          : [
                              row.bill_no,
                              // The due line already says «Vencida hace …».
                              row.overdue && Number(row.docstatus) === 1
                                ? ''
                                : registeringHere(row)
                                  ? __('Registering…')
                                  : statusLabel(row),
                            ]
                        )
                          .concat(multiCompany ? row.company : '')
                          .filter(Boolean)
                          .join(' · ')
                      }}
                    </span>
                    <!-- Only the due words turn red; «Pagado X de Y» shows only
                       when part is paid (the amount column already says
                       what is owed). -->
                    <span
                      v-if="Number(row.docstatus) === 1"
                      class="mt-0.5 block text-sm text-ink-gray-7"
                      data-testid="gasto-due"
                      ><span
                        :class="
                          row.overdue ? 'text-ink-red-7' : 'text-ink-gray-8'
                        "
                        >{{ dueLabel(row.due_date, boot?.today) }}</span
                      ><template v-if="partlyPaid(row)">
                        · {{ paidLabel(row) }}</template
                      ></span
                    >
                  </span>
                  <span
                    class="shrink-0 text-right text-lg tabular-nums"
                    :class="
                      paying.has(row.name)
                        ? 'text-ink-gray-6'
                        : 'font-semibold text-ink-gray-9'
                    "
                    data-gastos-saldo
                    >{{
                      money(
                        Number(row.docstatus) === 1
                          ? balanceOf(row)
                          : row.total,
                        Number(row.docstatus) === 1
                          ? row.owed_currency || row.currency
                          : row.currency,
                      )
                    }}</span
                  >
                </a>
              </div>
              <!-- The focused row's actions, each with its key (desktop; a phone opens the bill). -->
              <div
                v-if="!list.phone.value && list.focusKey.value === row.name"
                class="flex flex-wrap justify-end gap-1 px-4 pb-2"
                data-row-actions
              >
                <Button
                  v-for="action in rowActions(row)"
                  :key="action.key"
                  size="sm"
                  variant="ghost"
                  :label="`${action.label} · ${action.hint}`"
                  :aria-keyshortcuts="action.hint"
                  @click="runVerb(action.key, row)"
                >
                  <template #prefix>
                    <Icon :icon="action.icon" class="h-4 w-4" />
                  </template>
                </Button>
              </div>
            </li>
          </ul>
          <div v-if="list.hasMore.value" class="px-4 py-4 sm:px-6">
            <Button
              :label="__('Load more', null, 'Gastos')"
              :loading="list.loading.value"
              class="min-h-11 w-full sm:w-auto"
              @click="list.load({ more: true })"
            />
          </div>
        </div>

        <PowerBulkBar
          v-if="list.selected.value.size"
          :count="list.selected.value.size"
          :label="__('Selected bills')"
        >
          <Button
            v-if="caps.pay"
            variant="solid"
            class="min-h-12 sm:min-h-8"
            :label="__('Pay', null, 'Gastos')"
            @click="bulkOpen = true"
          >
            <template #prefix><LucideDollarSign class="h-4 w-4" /></template>
          </Button>
          <template v-else>
            <p class="w-full text-sm text-ink-gray-7 sm:w-auto">
              {{
                __(
                  'Payments are made by an accounts manager. Ask one to pay it.',
                )
              }}
            </p>
            <Button
              v-if="caps.draft_pay"
              variant="solid"
              class="min-h-12 sm:min-h-8"
              :label="__('Leave in draft', null, 'Gastos')"
              @click="bulkOpen = true"
            />
            <Button
              class="min-h-12 sm:min-h-8"
              :label="__('Copy request')"
              @click="copyPayRequest"
            />
          </template>
        </PowerBulkBar>
      </div>
      <Fab
        v-if="list.phone.value && door && !list.selecting.value"
        :label="__('New bill')"
        :to="door"
        data-testid="gastos-new"
      />
    </div>

    <XmlForBillSheet v-if="cfdiOpen" v-model:open="cfdiOpen" />
    <PayDialog
      v-model="payOpen"
      :name="sheetRow?.name || ''"
      :party="sheetRow?.party || ''"
      :version="sheetRow?.modified || ''"
      follows
      @paying="onPaying"
      @release="sheetRow && list.openRow(sheetRow)"
      @review="(reason) => ask(sheetRow, 'review', reason)"
      @setup="
        ask(
          sheetRow,
          'review',
          __('This company needs a bank or cash account to pay from.'),
        )
      "
    />
    <!-- A row shows nothing of an ask: its answer needs no read of the list. -->
    <ApprovalDialog
      v-model="approval.open"
      :name="approval.name"
      :label="approval.label"
      :action="approval.action"
      :reason="approval.reason"
    />
    <BulkPaySheet
      v-model="bulkOpen"
      :rows="list.selectedRows.value"
      @paying="onBulkPaying"
      @done="bulkDone"
      @open="openFromResult"
      @narrow="narrow"
    />
  </ModuleLayout>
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
import { Button, FormControl, toast } from 'frappe-ui'
import { Fab, FilterChips } from '@/components/ui'
import { chipClass } from '@/components/ui/chipClass'
import RecentPicks from '@/components/ui/RecentPicks.vue'
import { useRecentPicks } from '@/composables/useRecentPicks'
import ModuleLayout from '@/components/shell/ModuleLayout.vue'
import ApprovalDialog from '@/components/gastos/ApprovalDialog.vue'
import BulkPaySheet from '@/components/gastos/BulkPaySheet.vue'
import CapturarDocumentoButton from '@/components/captura/CapturarDocumentoButton.vue'
import { keyboardCramps } from '@/composables/keyboard'
import CapturasPendientes from '@/components/captura/CapturasPendientes.vue'
import ClaimsQueue from '@/components/gastos/ClaimsQueue.vue'
import PayDialog from '@/components/gastos/PayDialog.vue'
import PowerAppBar from '@/components/power/PowerAppBar.vue'
import PowerBulkBar from '@/components/power/PowerBulkBar.vue'
import { openShortcutSheet } from '@/composables/shellKeyboard'
import { offerUndo } from '@/composables/powerUndo'
import { usePowerList } from '@/composables/usePowerList'
import { hoyLive } from '@/composables/useHoy'
import { useLiveWatch } from '@/vendor/muelle-shell/live-sync/vue'
import { textParam } from '@/utils/powerList'
import {
  CHIPS,
  CTX,
  LIVE_DOCTYPES,
  QUEUE_KEYS,
  answerElsewhere,
  bulkPayPlan,
  countsAfterPayment,
  createTo,
  dueLabel,
  gastosApi,
  gastosBoot,
  isOwnPaymentEcho,
  listHref,
  listMemoryKey,
  loadGastosBoot,
  markOwn,
  money,
  normalizeSegment,
  paidLabel,
  paidMessage,
  paidSince,
  partlyPaid,
  paying,
  paymentReadFrom,
  payStep,
  prefetchPayOptions,
  problemOf,
  queueShortcuts,
  queueState,
  rowAfterPayment,
  savingWord,
  segmentLabel,
  statusLabel,
  undoMany,
  visibleSegments,
} from '@/composables/useGastos'
import Icon from '@/components/Icon.vue'
import LucidePlus from '~icons/lucide/plus'
import LucideUpload from '~icons/lucide/upload'
import LucideDollarSign from '~icons/lucide/dollar-sign'
import { registrationOf } from '@/composables/gastosRegistrations'
import { useTableWidth } from '@/composables/useTableWidth'
import { formatDay } from '@/utils/contactos'
import { API as PRESUPUESTO_API, gastosDoor } from '@/utils/presupuesto'
import { API as SUSCRIPCIONES_API } from '@/utils/suscripciones'

const XmlForBillSheet = defineAsyncComponent(
  () => import('@/components/gastos/XmlForBillSheet.vue'),
)

// A draft this tab sent to register in the background (the tray follows it).
const registeringHere = (row) =>
  Number(row.docstatus) === 0 && registrationOf(row.name)?.state === 'queued'

const route = useRoute()
const router = useRouter()
const boot = gastosBoot
const counts = ref(null)
const copied = ref('')
const sheetRow = ref(null)
const payOpen = ref(false)
const bulkOpen = ref(false)
const approval = reactive({
  open: false,
  name: '',
  label: '',
  action: '',
  reason: '',
})
// The URL is the state: list, due-date chip, order, search and focused bill.
const state = computed(() => queueState(route.query, boot.value))
const caps = computed(() => boot.value?.capabilities || {})
// The month's budget page, for whoever reads the plan.
const budgetOn = computed(() => Boolean(caps.value.presupuesto))
// The door's figures come after the queue, never before it.
const budget = ref(null)
// Gastos › Suscripciones, for whoever reads them on a site that has them.
const subsDoor = ref(null)
gastosApi(SUSCRIPCIONES_API + 'bootstrap')
  .then((b) => {
    if (b?.available && b?.can_read)
      subsDoor.value = { candidatas: (b.candidatas || []).length }
  })
  .catch(() => {})
const budgetDoor = computed(() => gastosDoor(budget.value))
watch(
  budgetOn,
  (on) => {
    if (!on || budget.value) return
    gastosApi(PRESUPUESTO_API + 'board', {})
      .then((board) => (budget.value = board))
      .catch(() => {})
  },
  { immediate: true },
)
const billSegment = computed(() => state.value.segment !== 'empleados')
// An order's bills are their own view: no door there (its bill comes from the order).
const door = computed(() =>
  createTo(state.value.po ? '' : state.value.segment, caps.value),
)
const canSelect = computed(
  () => state.value.segment === 'por-pagar' || Boolean(state.value.po),
)

const list = usePowerList({
  name: 'gastos',
  routeName: 'Gastos',
  filters: (query) => {
    const s = queueState(query, boot.value)
    return [s.segment, s.chip, s.po, s.q]
  },
  // The default segment waits for the boot; the URL names the saved list.
  cacheKey: (query) => [query.segment, query.chip, query.po].map(textParam),
  memoryKey: listMemoryKey,
  fetch: async ({ start, page_length }) => {
    const from = paymentReadFrom()
    const page = await gastosApi('queue', {
      segment: state.value.segment,
      chip: state.value.chip,
      purchase_order: state.value.po,
      search: state.value.q.trim(),
      start,
      page_length,
    })
    return keepAnswered(page, from)
  },
  onPage: (page) => (counts.value = page.counts || null),
  problemOf,
  open: (row, extra) => router.push(recordRoute(row, extra)),
  keys: QUEUE_KEYS,
  verbs: {
    pay: (row, { selectedRows }) =>
      selectedRows.length && caps.value.pay
        ? (bulkOpen.value = true)
        : runVerb('pay', row),
    register: (row) => runVerb('register', row),
    ask: (row) => runVerb('ask', row),
  },
  shortcuts: () => (billSegment.value ? queueShortcuts(caps.value) : []),
  enabled: () => Boolean(boot.value?.enabled),
  // «De empleados» is its own queue (ClaimsQueue): the bill keys rest there.
  paused: () => Boolean(guard.value) || !billSegment.value,
  // Paying several bills at once is the bulk action: only the bills to pay.
  selectable: () => canSelect.value,
})
const rows = list.rows
const problem = list.problem
// A payment or a teammate's change reloads the rows shown; this tab's own
// payments are already painted from their answers.
const socket = getCurrentInstance()?.appContext.config.globalProperties.$socket
useLiveWatch(
  hoyLive(socket),
  LIVE_DOCTYPES,
  (batch) => {
    if (isOwnPaymentEcho(batch)) return true
    if (!boot.value?.enabled || guard.value || !billSegment.value) return false
    if (route.name !== 'Gastos') return false
    return list.load({ quiet: true })
  },
  { minIntervalMs: 5000 },
)
const multiCompany = computed(
  () => new Set(rows.value.map((row) => row.company)).size > 1,
)
// Where the list has room the bills are a table (header and columns),
// elsewhere a list of rows.
const wide = useTableWidth(list.scroller)
// Drafts to register have no due date that matters yet: their column is the
// bill's date. Registered bills say when they are due.
const draftDates = computed(
  () => state.value.segment === 'por-registrar' && !state.value.po,
)
// The due column already says «Vencida hace …» in red: the state says
// what is paid of it.
function stateCell(row) {
  if (registeringHere(row)) return __('Registering…')
  if (paying.has(row.name)) return payingLabel(row)
  return statusLabel({ ...row, overdue: false })
}
// A payment saving here: «Pagando…» and what it leaves owing, marked pending.
const payingLabel = (row) => savingWord(paying.get(row.name)?.kind)
function balanceOf(row) {
  const saving = paying.get(row.name)
  return saving && saving.kind !== 'undo'
    ? saving.after
    : row.outstanding_amount
}
function dateCell(row) {
  if (draftDates.value) return row.date ? formatDay(row.date) : ''
  return Number(row.docstatus) === 1
    ? dueLabel(row.due_date, boot.value?.today)
    : ''
}

const countText = (n) => (counts.value?.capped && n >= 500 ? '500+' : String(n))
function countLabel(value) {
  return counts.value && counts.value[value] !== undefined
    ? countText(counts.value[value])
    : undefined
}
const entries = computed(() =>
  visibleSegments(boot.value).map((s) => ({
    ...s,
    label: segmentLabel(s.value),
    count: countLabel(s.value),
  })),
)
const phoneEntries = computed(() =>
  visibleSegments(boot.value).map((s) => ({
    ...s,
    title: segmentLabel(s.value),
    count: countLabel(s.value),
  })),
)
const owed = computed(() =>
  billSegment.value && !state.value.po ? counts.value?.totals || [] : [],
)
// «Vencida 3» as every chip row counts (FilterChips' trailing number).
const dueChips = computed(() =>
  CHIPS.filter((c) => c.value).map((c) => ({
    value: c.value,
    label: __(c.label, null, CTX),
    count:
      c.value === 'vencidas' && counts.value?.vencidas
        ? countText(counts.value.vencidas)
        : undefined,
  })),
)
const guard = computed(() =>
  boot.value && !boot.value.enabled
    ? boot.value.reason ||
      __('Ask your manager for permission to read supplier bills.')
    : '',
)
const subtitle = computed(() => {
  if (state.value.po)
    return __('Draft and registered bills linked to this order.')
  if (state.value.segment === 'por-registrar')
    return __('Draft bills to review and register before paying them.')
  const totals = (counts.value?.totals || [])
    .map((t) => money(t.amount, t.currency))
    .join(' + ')
  return totals
    ? __('Registered bills with a balance, soonest due first. Owed: {0}', [
        totals,
      ])
    : __('Registered bills with a balance, soonest due first.')
})
const emptyTitle = computed(() =>
  state.value.q
    ? __('No bills match')
    : state.value.po
      ? __('This order has no bill yet')
      : __('Nothing here', null, CTX),
)
const emptyBody = computed(() => {
  if (state.value.q) return __('Try another supplier or bill number.')
  if (state.value.po)
    return __(
      'When the supplier bill for this order is registered it appears here.',
    )
  if (state.value.segment === 'por-registrar')
    return __(
      'Draft bills from a supplier CFDI or a purchase order wait here until someone registers them.',
    )
  return state.value.chip
    ? __('No bills in this filter. Try All.')
    : __('Every registered bill is paid.')
})

/** The bill's route; going back lands on this row of this list. */
function recordRoute(row, extra = {}) {
  return {
    name: 'GastoFactura',
    params: { name: row.name },
    query: { list: listHref(list.returnQuery(row)), ...extra },
  }
}
// On a phone the keyboard leaves half the screen, and less on a tablet lying
// down: while there are words in the search, what is not a bill (the month's figures and its doors) gives its room.
const finding = computed(
  () =>
    (list.phone.value || keyboardCramps.value) &&
    Boolean(list.search.value.trim()),
)
// The bills opened lately on this device, in the search panel.
const recentBills = useRecentPicks('muelle:gastos-recent')
function onRowOpen(event, row) {
  if (row.party)
    recentBills.touch({
      name: row.name,
      doctype: 'Purchase Invoice',
      label: row.party,
    })
  list.onRowClick(event, row)
}
function openRecent(pick) {
  list.searchOpen.value = false
  router.push(recordRoute({ name: pick.name }))
}
function recordHref(row) {
  const { query } = recordRoute(row)
  return `/crm/gastos/factura/${encodeURIComponent(row.name)}?${new URLSearchParams(query)}`
}

function rowActions(row) {
  const draft = Number(row.docstatus) === 0
  return [
    !draft &&
      Number(row.outstanding_amount) > 0 &&
      !paying.has(row.name) && {
        key: 'pay',
        label: caps.value.pay
          ? __('Pay', null, CTX)
          : __('Ask someone to pay this bill'),
        icon: 'dollar-sign',
        hint: '$',
      },
    draft &&
      caps.value.submit && {
        key: 'register',
        label: __('Review and register'),
        icon: 'check-square',
        hint: 'R',
      },
    {
      key: 'ask',
      label: __('Ask for approval'),
      icon: 'user-plus',
      hint: 'A',
    },
  ].filter(Boolean)
}

function runVerb(action, row) {
  if (!row) return
  list.focusRow(row)
  sheetRow.value = row
  if (action === 'pay') {
    if (paying.has(row.name)) return
    const step = payStep(row, caps.value)
    if (step.kind === 'pay') return (payOpen.value = true)
    if (step.kind === 'ask') return ask(row, 'pay', step.text)
    if (step.kind === 'register')
      return toast.error(step.text, {
        action: {
          label: __('Review and register'),
          onClick: () => runVerb('register', row),
        },
      })
    if (step.kind === 'held')
      return toast.error(step.text, {
        action: { label: __('Open bill'), onClick: () => list.openRow(row) },
      })
    return toast.success(step.text)
  }
  if (action === 'register') {
    if (Number(row.docstatus) !== 0)
      return toast.success(__('This bill is already registered.'))
    if (!caps.value.submit)
      return ask(
        row,
        'submit',
        __(
          'Registering bills is for whoever may submit them. Ask for it to be reviewed.',
        ),
      )
    // The bill's own review: the record opens «Revisar y registrar» on it.
    return list.openRow(row, { accion: 'registrar' })
  }
  if (action === 'ask')
    return ask(row, Number(row.docstatus) === 0 ? 'submit' : 'pay', '')
}

function ask(row, action, reason) {
  if (!row) return
  Object.assign(approval, {
    open: true,
    name: row.name,
    label: row.party || '',
    action,
    reason: reason || '',
  })
}

// «Pagar» answers at the tap: the row reads «Pagando…» until its answer
// patches it (nothing is read again); a refusal reopens the sheet as typed,
// with the reason.
let gone = false
onBeforeUnmount(() => (gone = true))
function openBill(bill, query = {}) {
  router.push({ name: 'GastoFactura', params: { name: bill }, query })
}
async function onPaying(outcome) {
  const row = sheetRow.value
  const answer = await outcome
  const who = row?.party || answer.bill
  if (gone)
    return answerElsewhere(answer, {
      who,
      open: (bill) => openBill(bill, { accion: 'pagar' }),
    })
  if (answer.status === 'done') return paid(answer.result)
  // Another sheet is open by now: the reason, and the bill one tap away.
  if (payOpen.value || bulkOpen.value)
    return answerElsewhere(answer, {
      who,
      open: () => runVerb('pay', row),
    })
  sheetRow.value = row
  payOpen.value = true
}

// Rows a payment took out of Por pagar: «Deshacer» puts them back at the tap.
const leftRows = new Map()
// bill → the payment generation an answer painted its row at, here.
const paintedAt = new Map()
const PAINTED_KEPT = 50
/** The row as the answer leaves it: Por pagar lists what is owed, so a bill paid in full leaves it. The list's saved copy keeps it too. */
function patchRow(result) {
  const index = rows.value.findIndex((r) => r.name === result?.name)
  if (index < 0) return
  const row = rows.value[index]
  const owed = Number(result.outstanding_amount || 0)
  counts.value = countsAfterPayment(counts.value, row, owed)
  if (owed <= 0 && state.value.segment === 'por-pagar' && !state.value.po) {
    leftRows.set(row.name, { row, index })
    rows.value = rows.value.filter((r) => r.name !== result.name)
  } else rows.value[index] = rowAfterPayment(row, result)
  paintedAt.delete(row.name)
  paintedAt.set(row.name, paymentReadFrom())
  if (paintedAt.size > PAINTED_KEPT)
    paintedAt.delete(paintedAt.keys().next().value)
  markOwn(row.name, result.payment_entry)
  list.remember({ counts: counts.value })
}
// A row on screen misses a payment of its bill: one saving, or one ended
// since an answer here painted it.
const missesPayment = (name) => paidSince(name, paintedAt.get(name) ?? -1)
// Rows a read kept as shown while their payment saved: once it ends, a row no
// answer here painted (a bill page sent it, then left) is read again.
const behind = new Set()
/** A page read that started before a payment here ended: those bills stay as the answer left them (and the counts as patched). */
function keepAnswered(page, from) {
  if (!page?.rows?.some((row) => paidSince(row.name, from))) return page
  const shown = new Map(rows.value.map((row) => [row.name, row]))
  const kept = []
  for (const row of page.rows) {
    if (!paidSince(row.name, from)) kept.push(row)
    else {
      if (missesPayment(row.name)) behind.add(row.name)
      if (shown.has(row.name)) kept.push(shown.get(row.name))
      else if (!leftRows.has(row.name)) kept.push(row)
    }
  }
  catchUp()
  return { ...page, rows: kept, counts: counts.value || page.counts }
}
// After the answers' own handlers, which patch the rows they sent.
let catchUpTimer = 0
function catchUp() {
  if (!behind.size || catchUpTimer) return
  catchUpTimer = setTimeout(() => {
    catchUpTimer = 0
    let read = false
    for (const name of behind) {
      if (paying.has(name)) continue
      behind.delete(name)
      read ||= missesPayment(name)
    }
    if (read && !gone && boot.value?.enabled && billSegment.value)
      list.load({ quiet: true })
  })
}
watch(paying, catchUp)
function putBack(names) {
  const next = [...rows.value]
  for (const name of names) {
    const left = leftRows.get(name)
    leftRows.delete(name)
    if (left && !next.some((r) => r.name === name))
      next.splice(Math.min(left.index, next.length), 0, left.row)
  }
  rows.value = next
  list.remember({ counts: counts.value })
}

/** «Pagado · Deshacer» (the undo cancels the payment; only its author). */
function paid(result) {
  patchRow(result)
  const message = paidMessage(result)
  if (result.can_cancel) offerUndo(message, () => undoPayments([result]))
  else toast.success(message)
}

// «Pagar N facturas»: the sheet closed at the tap; each row flips as its
// payment answers, in the order they queued.
function onBulkPaying(outcomes) {
  list.clearSelection()
  for (const outcome of outcomes)
    outcome.then((answer) => {
      if (!gone && answer.status === 'done') patchRow(answer.result)
    })
}

function bulkDone(results) {
  const made = results
    .filter((entry) => entry.status === 'done' && entry.result)
    .map((entry) => entry.result)
  list.clearSelection()
  if (!made.length) return
  const message =
    made.length === 1 ? __('1 bill paid') : __('{0} bills paid', [made.length])
  const undoable = made.filter((r) => r.can_cancel)
  if (undoable.length === made.length)
    offerUndo(message, () => undoPayments(undoable))
  else toast.success(message)
}

// «Deshacer»: the rows read «Deshaciendo…» at the tap (every one at once; the
// queue sends them in turn); the list is read again after it (the bills come
// back owed).
function undoPayments(payments) {
  putBack(payments.map((p) => p.name))
  return undoMany(payments, { reload: () => list.load({ quiet: true }) })
}

function openFromResult(row) {
  bulkOpen.value = false
  list.openRow(row)
}
function narrow(group) {
  list.selected.value = new Set(group.map((row) => row.name))
}

function retry() {
  problem.value = null
  list.load({ quiet: true })
}

function selectSegment(value) {
  list.clearSelection()
  list.navigate({
    segment: normalizeSegment(value, boot.value),
    chip: '',
    po: '',
    scope: '',
    employee: '',
  })
}
function clearOrder() {
  list.navigate({ po: '' })
}

// A supplier's CFDI goes to the bill it fits (the bill's own CFDI check); with
// none, Archivos registers the purchase from it (doco.docoutils.documents.fiscal).
const cfdiOpen = ref(false)
function openCfdiImport() {
  cfdiOpen.value = true
}

async function retryBoot() {
  await loadGastosBoot({ refresh: true })
  if (boot.value?.enabled) list.load({ restore: true })
}
async function copyText(text, done) {
  try {
    await navigator.clipboard.writeText(text)
    done(__('Request copied. Share it with your manager.'))
  } catch {
    done(text)
  }
}
function copyRequest() {
  return copyText(
    __(
      'I need access to Gastos: read permission for Purchase Invoice so I can follow supplier bills and payments.',
    ),
    (text) => (copied.value = text),
  )
}
function copyPayRequest() {
  return copyText(
    __('Please pay these supplier bills: {0}.', [
      list.selectedRows.value
        .map((row) => `${row.bill_no || row.name} (${row.party || ''})`)
        .join(', '),
    ]),
    (text) => toast.success(text),
  )
}

// «Pagar» opens filled: its options are read once the worker rests on a row
// (not for each row j/k passes over), or selects bills to pay.
const DWELL_MS = 400
let dwell = 0
function prefetchRow(name) {
  const row = rows.value.find((r) => r.name === name)
  if (row && payStep(row, caps.value).kind === 'pay')
    prefetchPayOptions(row.name, row.modified)
}
watch(
  () => list.focusedRow.value?.name,
  (name) => {
    clearTimeout(dwell)
    if (name) dwell = setTimeout(() => prefetchRow(name), DWELL_MS)
  },
)
onBeforeUnmount(() => clearTimeout(dwell))
watch(
  () =>
    caps.value.pay ? bulkPayPlan(list.selectedRows.value).payable[0]?.name : '',
  (name) => name && prefetchRow(name),
)

onMounted(async () => {
  await loadGastosBoot()
  // «De empleados» loads its own queue (ClaimsQueue).
  if (boot.value?.enabled && billSegment.value) list.load({ restore: true })
})
</script>
<style scoped>
/* The desktop bills' columns: supplier and folio, status, due (or date),
   total, balance (not on drafts). Scoped, not Tailwind arbitrary values: keeps the global
   sheet in budget. */
.gastos-fila {
  display: grid;
  grid-template-columns:
    minmax(0, 2fr) minmax(0, 0.9fr) minmax(0, 1.6fr) 7rem
    7.5rem;
  column-gap: 1rem;
  align-items: center;
}
/* Drafts owe nothing yet: no balance column. */
.gastos-fila.gastos-borrador {
  grid-template-columns: minmax(0, 2fr) minmax(0, 0.9fr) minmax(0, 1.6fr) 7rem;
}
</style>
