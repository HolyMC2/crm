<template>
  <!-- A supplier bill, read like a chat with the supplier (Shell look,
       record-header): the bar names them with the state and the folio under
       it, the ways to reach them, the bolt with the bill's steps and «⋯» with
       every tool (print, share, mail…). The amount and the one next step are
       the hero; then the lines, totals, payments, the bill's data and its goods
       in the warehouse (Escáner). Creado desde, Conexiones, Actividad and
       Archivos follow, in the side column on a desk. -->
  <div class="relative flex h-full min-w-0 flex-1 flex-col overflow-hidden">
    <AppBar
      island
      :back="true"
      :back-label="backLabel"
      :title="title"
      :bell="phone"
      :loading="loading && loaded"
      @back="onBack"
    >
      <template v-if="loaded || preparing" #title>
        <div class="flex min-h-12 min-w-0 flex-col justify-center px-3">
          <span
            class="title-face line-clamp-2 break-words text-xl font-semibold leading-tight [text-wrap:balance]"
            data-appbar-title
            >{{ title }}</span
          >
          <span class="flex min-w-0 items-center gap-2 pt-0.5">
            <StatusChip
              :label="chip.label"
              :tone="chip.tone"
              data-testid="bill-status"
            />
            <span class="truncate text-sm leading-tight text-ink-gray-6">{{
              kindLine
            }}</span>
          </span>
        </div>
      </template>
      <template #actions>
        <RecordIsland
          v-if="loaded"
          :reach="kit.record.value?.header?.reach || {}"
          :who="doc.party || ''"
          :mail="kit.record.value?.actions?.email || null"
          :groups="boltGroups"
          :phone="phone"
          :subtitle="kit.scopeTitle.value"
          @mail="mail"
          @pick="onBolt"
          @tools="kit.openTools()"
        />
        <!-- Preparing on a phone: the island's place, so the title keeps
             its rows when the bill arrives (a desk's title never wraps). -->
        <span
          v-else-if="preparing && phone"
          class="flex gap-1"
          aria-hidden="true"
        >
          <span class="size-12" />
          <span class="size-12" />
        </span>
      </template>
    </AppBar>

    <div class="min-h-0 flex-1 overflow-y-auto pb-28 sm:pb-10">
      <EmptyState
        v-if="guard"
        role="alert"
        :state="guard.kind === 'permission' ? 'denied' : 'error'"
        :title="guard.title"
        :message="guard.detail"
        :action="__('Retry', null, 'Gastos')"
        @action="load"
      />
      <!-- «Facturar» opened it at the tap: the draft is made behind it; the
           amount's place waits under the kit's skeleton, so nothing moves. -->
      <div
        v-else-if="preparing && !loaded"
        class="mx-auto grid w-full max-w-6xl gap-x-6 lg:grid-cols-[minmax(0,1fr)_22rem]"
      >
        <div class="flex min-w-0 flex-col gap-5 pt-4">
          <section
            class="flex flex-col gap-2 px-4"
            role="status"
            :aria-label="__('Preparing', null, 'Gastos')"
            data-testid="bill-preparing"
          >
            <p
              class="num text-3xl font-semibold tabular-nums leading-tight text-ink-gray-9"
            >
              <span class="relative inline-block">
                <span class="invisible">{{
                  money(10000, seed?.currency || tenantCurrency())
                }}</span>
                <span class="absolute inset-0 py-1">
                  <span class="skel block h-full rounded-4" />
                </span>
              </span>
            </p>
            <p class="py-0.5 text-base">
              <span class="skel block h-5 w-2/3 rounded-4" />
            </p>
          </section>
        </div>
      </div>
      <EmptyState
        v-else-if="loading && !loaded"
        role="status"
        state="loading"
        :title="__('Loading bill…')"
      />

      <div
        v-else-if="loaded"
        class="mx-auto grid w-full max-w-6xl gap-x-6 lg:grid-cols-[minmax(0,1fr)_22rem]"
      >
        <div class="flex min-w-0 flex-col gap-5 pt-4">
          <!-- What was asked of me on this bill (Pendientes «Por aprobar»). -->
          <div class="px-4 empty:hidden">
            <ApprovalAsk
              ref="askBanner"
              doctype="Purchase Invoice"
              :name="props.name"
              @declined="decided"
            >
              <template #primary>
                <button
                  v-if="primaryAction"
                  type="button"
                  :class="['press', BTN.filled]"
                  @click="primaryAction.run"
                >
                  {{ primaryAction.label }}
                </button>
              </template>
            </ApprovalAsk>
          </div>

          <!-- The hero: how much, where it stands, when it is due, and the one
               next step (filled) with the bill's other doors (tonal). -->
          <section
            class="flex flex-col gap-2 px-4"
            :aria-label="__('Payment', null, 'Gastos')"
            data-testid="bill-hero"
          >
            <span v-if="doc.is_return" class="text-sm text-ink-gray-7">{{
              __('Credit note')
            }}</span>
            <p
              class="num text-3xl font-semibold tabular-nums leading-tight text-ink-gray-9"
            >
              {{ money(doc.total, doc.currency) }}
            </p>
            <StageSteps
              v-if="kit.stages.value"
              :stages="kit.stages.value"
              class="py-2"
            />
            <p class="flex flex-wrap gap-x-3 text-base text-ink-gray-7">
              <span v-if="doc.date">{{ formatDay(doc.date) }}</span>
              <span
                v-if="owed && doc.due_date"
                :class="doc.overdue ? 'text-ink-red-7' : ''"
                >{{ dueLabel(doc.due_date, boot?.today || localToday()) }}</span
              >
            </p>
            <p class="break-words text-base text-ink-gray-8">
              {{ stateLine }}
            </p>
            <p
              v-if="schedule"
              class="break-words text-sm text-ink-gray-7"
              data-testid="bill-schedule"
            >
              {{ scheduleLine(schedule, formatDay) }}
            </p>
            <PresupuestoChip
              v-if="budgetOn && doc.name"
              doctype="Purchase Invoice"
              :name="doc.name"
              :version="doc.modified"
            />
            <!-- The background registration was refused: what blocked it and
                 the fix, applied and registered in one step (RegistrationFix). -->
            <RegistrationFix
              v-if="registrationFailed"
              :name="props.name"
              :doc="doc"
              :registration="registrationFailed"
              :desk="!!boot?.capabilities?.desk"
              :problem="fixProblem"
              @fix="fixRegistration"
              @retry="reviewOpen = true"
              @ask="(note) => ask('review', note)"
            />
            <p
              v-for="action in actions.filter((a) => a.fallback)"
              :key="action.key"
              class="break-words text-sm text-ink-gray-7"
            >
              {{ action.reason }}
            </p>
            <p
              v-if="data.assignments?.length"
              class="break-words text-sm text-ink-gray-7"
            >
              {{
                __('Waiting on: {0}', [
                  data.assignments.map((a) => a.full_name).join(', '),
                ])
              }}
            </p>
            <div
              v-if="notice"
              role="status"
              class="rounded-6 bg-surface-green-1 p-3 text-sm text-ink-green-8"
            >
              {{ notice }}
            </div>
            <div
              v-if="problem"
              role="alert"
              class="space-y-2 rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7"
            >
              <p>
                <strong>{{ problem.title }}.</strong> {{ problem.detail }}
              </p>
              <div class="flex flex-wrap gap-2">
                <button
                  v-if="
                    problem.kind === 'conflict' || problem.kind === 'offline'
                  "
                  type="button"
                  :class="['press', BTN.tonal]"
                  @click="refresh"
                >
                  {{ problem.action }}
                </button>
                <button
                  type="button"
                  :class="['press', BTN.tonal]"
                  @click="ask('review', problem.detail)"
                >
                  {{ __('Ask for a review') }}
                </button>
              </div>
            </div>
            <div class="flex flex-wrap gap-2 pt-2" data-testid="bill-next">
              <!-- A payment, the registration, the release or a return saving:
                   where its step was, until the server says. -->
              <SavingPill
                v-if="savingLabel"
                :label="savingLabel"
                :data-bill-paying="saving ? '' : undefined"
              />
              <button
                v-if="registering"
                type="button"
                :class="['press', BTN.tonal]"
                @click="goBack()"
              >
                {{
                  back ? __('Back to {0}', [back.label]) : __('Back to Gastos')
                }}
              </button>
              <button
                v-for="(step, i) in nextSteps"
                :key="step.key"
                type="button"
                :class="['press', i === 0 ? BTN.filled : BTN.tonal]"
                :data-step="step.key"
                @pointerdown="step.key === 'pay' && warmPay()"
                @click="step.run()"
              >
                <span :class="[step.icon, 'size-5']" aria-hidden="true" />
                {{ step.label }}
              </button>
              <button
                v-if="canCapture"
                type="button"
                :class="['press', BTN.tonal]"
                data-step="capture"
                @click="captureOpen = true"
              >
                <span class="lucide-file-plus size-5" aria-hidden="true" />
                {{ __('Capture receipt') }}
              </button>
              <button
                v-if="canEdit"
                type="button"
                :class="['press', BTN.tonal]"
                data-step="edit"
                @click="editOpen = true"
              >
                <span class="lucide-pencil size-5" aria-hidden="true" />
                {{ __('Edit', null, 'Gastos') }}
              </button>
              <button
                v-if="canPrint"
                type="button"
                :class="['press', BTN.tonal]"
                data-step="print"
                @click="kit.onTool('print')"
              >
                <span class="lucide-printer size-5" aria-hidden="true" />
                {{ __('Print', null, 'Gastos') }}
              </button>
            </div>
            <CapturarDocumentoButton
              v-model:open="captureOpen"
              :trigger="false"
              :label="__('Capture receipt')"
              :targets="['Payment Entry']"
              :invoice="props.name"
              :return-label="props.name"
            />
          </section>

          <!-- The lines as cards and the totals with their taxes (the engine's
               bundle); until it arrives, the bill's own short list. -->
          <template v-if="kit.record.value?.items?.rows?.length">
            <ItemsCards
              :items="kit.record.value.items"
              :currency="doc.currency || tenantCurrency()"
              :limit="5"
            />
            <DocTotals
              :totals="kit.record.value.totals"
              :taxes="kit.record.value.taxes"
              :currency="doc.currency || tenantCurrency()"
              :docstatus="Number(doc.docstatus)"
              owed-label="Por pagar"
            />
          </template>
          <section
            v-else-if="doc.items?.length"
            class="px-4"
            aria-labelledby="bill-items"
          >
            <h2
              id="bill-items"
              class="pb-1 text-base font-semibold text-ink-gray-9"
            >
              {{ __('Items', null, 'Gastos') }}
            </h2>
            <ul class="divide-y divide-outline-gray-1 text-base">
              <li
                v-for="(item, i) in doc.items"
                :key="i"
                class="flex min-h-11 items-center justify-between gap-3 py-2"
              >
                <span class="min-w-0 break-words"
                  >{{ formatQty(item.qty, item.uom) }} ·
                  {{ item.item_name }}</span
                >
                <span class="num shrink-0 whitespace-nowrap tabular-nums">{{
                  money(item.amount, doc.currency)
                }}</span>
              </li>
              <li
                v-if="doc.item_count > doc.items.length"
                class="py-2 text-ink-gray-6"
              >
                {{ __('{0} more lines', [doc.item_count - doc.items.length]) }}
              </li>
            </ul>
          </section>

          <!-- Payments and their bank side (matched in Contador). -->
          <section
            v-if="data.payments?.length"
            class="px-4"
            aria-labelledby="bill-payments"
          >
            <h2
              id="bill-payments"
              class="pb-1 text-base font-semibold text-ink-gray-9"
            >
              {{ __('Payments', null, 'Gastos') }}
            </h2>
            <ul class="divide-y divide-outline-gray-1">
              <li
                v-for="p in data.payments"
                :key="p.name"
                class="flex min-w-0 items-start gap-3 py-2"
              >
                <span
                  class="flex size-10 flex-none items-center justify-center rounded-full bg-surface-gray-2 text-ink-gray-7"
                  aria-hidden="true"
                >
                  <span class="lucide-banknote size-5" />
                </span>
                <span class="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span class="flex items-baseline justify-between gap-3">
                    <span class="num text-base tabular-nums text-ink-gray-9">{{
                      money(p.amount, p.currency)
                    }}</span>
                    <span class="text-sm text-ink-gray-6">{{
                      formatDay(p.posting_date)
                    }}</span>
                  </span>
                  <span
                    v-if="paymentLine(p)"
                    class="break-words text-sm text-ink-gray-6"
                    >{{ paymentLine(p) }}</span
                  >
                  <span class="flex flex-wrap items-center gap-2 pt-0.5">
                    <StatusChip
                      :label="p.on_bill ? __('Paid on bill') : bankLabel(p)"
                      :tone="p.on_bill || p.reconciled ? 'success' : 'neutral'"
                    />
                    <a
                      v-if="bankAllowed && !p.on_bill"
                      class="inline-flex min-h-11 items-center text-sm text-ink-gray-8 underline decoration-outline-gray-3 underline-offset-4 sm:min-h-0"
                      :href="bankUrl(p.name, doc.name)"
                      >{{ __('See in bank') }}</a
                    >
                  </span>
                </span>
              </li>
            </ul>
            <p
              v-if="!bankAllowed && data.payments.some((p) => !p.on_bill)"
              class="pt-1 text-sm text-ink-gray-6"
            >
              {{
                __(
                  'Your accountant matches payments with the bank statement in Contador.',
                )
              }}
            </p>
          </section>

          <!-- The bill's own facts: its CFDI, folio, due terms, the orders it
               came from and the company that owes it. -->
          <section class="px-4" aria-labelledby="bill-details">
            <h2
              id="bill-details"
              class="pb-1 text-base font-semibold text-ink-gray-9"
            >
              {{ __('Bill details') }}
            </h2>
            <ul class="divide-y divide-outline-gray-1">
              <!-- The CFDI where a fiscal adapter applies: the same evidence as
                   Huecos fiscales, and «no da factura» for this bill or its
                   supplier (the owner or whoever keeps the books). -->
              <li
                v-if="fiscal"
                id="bill-fiscal"
                class="flex min-h-14 flex-wrap items-center gap-3 py-2"
                data-testid="bill-fiscal"
              >
                <span :class="ROW_ICON" aria-hidden="true">
                  <span class="lucide-code size-5" />
                </span>
                <span class="flex min-w-0 flex-1 flex-col">
                  <span class="text-base text-ink-gray-9">CFDI</span>
                  <span
                    class="text-sm"
                    :class="
                      fiscal.state === 'missing'
                        ? 'text-ink-red-7'
                        : 'text-ink-gray-6'
                    "
                    >{{ fiscalLabel }}</span
                  >
                  <span
                    v-if="fiscal.can_mark && fiscal.state !== 'evidence'"
                    class="flex flex-wrap gap-2 pt-1.5"
                  >
                    <button
                      type="button"
                      :class="chipClass(fiscal.bill_ticket)"
                      :aria-pressed="fiscal.bill_ticket"
                      data-sin-cfdi="factura"
                      @click="markTicket('factura', !fiscal.bill_ticket)"
                    >
                      {{ __('Came with a ticket') }}
                    </button>
                    <button
                      v-if="doc.party"
                      type="button"
                      :class="chipClass(fiscal.supplier_ticket)"
                      :aria-pressed="fiscal.supplier_ticket"
                      data-sin-cfdi="proveedor"
                      @click="markTicket('proveedor', !fiscal.supplier_ticket)"
                    >
                      {{ __('{0} never gives a CFDI', [doc.party]) }}
                    </button>
                  </span>
                </span>
                <button
                  type="button"
                  :class="['press', fiscalOpen ? BTN.tonal : BTN.text]"
                  data-fiscal-open
                  @click="sheet = 'fiscal'"
                >
                  {{ fiscalOpen ? __('Attach') : __('See') }}
                </button>
                <!-- A mark the server refused: back as it was, then why and the
                     way on, under the row at the text's edge. -->
                <span
                  v-if="fiscalProblem"
                  role="alert"
                  class="flex basis-full flex-col items-start pl-13 text-sm text-ink-red-7"
                  data-fiscal-problem
                >
                  <span class="break-words">{{ fiscalProblem.detail }}</span>
                  <button
                    type="button"
                    :class="['press -ml-4', BTN.text]"
                    @click="
                      fiscalProblem.kind === 'offline'
                        ? refresh()
                        : ask('review', fiscalProblem.detail)
                    "
                  >
                    {{
                      fiscalProblem.kind === 'offline'
                        ? fiscalProblem.action
                        : __('Ask for a review')
                    }}
                  </button>
                </span>
              </li>
              <li
                v-if="doc.bill_no"
                class="flex min-h-14 items-center gap-3 py-2"
              >
                <span :class="ROW_ICON" aria-hidden="true">
                  <span class="lucide-receipt size-5" />
                </span>
                <span class="flex min-w-0 flex-1 flex-col">
                  <span class="text-sm text-ink-gray-6">{{
                    fiscalFolio
                      ? __('Fiscal folio (UUID)')
                      : __('Supplier folio')
                  }}</span>
                  <span
                    class="text-base text-ink-gray-9"
                    :class="fiscalFolio ? 'break-all text-sm' : 'break-words'"
                    >{{ doc.bill_no }}</span
                  >
                </span>
              </li>
              <li
                v-for="(term, i) in data.schedule?.length > 1
                  ? data.schedule
                  : []"
                :key="`term${i}`"
                class="flex min-h-14 items-center gap-3 py-2"
              >
                <span :class="ROW_ICON" aria-hidden="true">
                  <span class="lucide-calendar-clock size-5" />
                </span>
                <span class="min-w-0 flex-1 text-base text-ink-gray-9">{{
                  __('Due {0}', [formatDay(term.due_date)])
                }}</span>
                <span class="num text-right text-base tabular-nums">
                  {{ money(term.amount, doc.currency) }}
                  <span
                    v-if="term.outstanding > 0"
                    class="block text-sm text-ink-gray-6"
                    >{{
                      __('{0} owed', [money(term.outstanding, doc.currency)])
                    }}</span
                  >
                </span>
              </li>
              <li v-for="o in data.orders || []" :key="o.name">
                <RouterLink
                  class="press flex min-h-14 items-center gap-3 rounded-6 py-2 [@media(hover:hover)]:hover:bg-surface-gray-1"
                  :to="{ name: 'CompraOrden', params: { name: o.name } }"
                >
                  <span :class="ROW_ICON" aria-hidden="true">
                    <span class="lucide-package size-5" />
                  </span>
                  <span class="flex min-w-0 flex-1 flex-col">
                    <span class="text-sm text-ink-gray-6">{{
                      __('From purchase order')
                    }}</span>
                    <span class="break-words text-base text-ink-gray-9">{{
                      displayName(o, 'Purchase Order', {
                        fallback: __('Orden de compra'),
                      })
                    }}</span>
                  </span>
                </RouterLink>
              </li>
              <li
                v-if="doc.company"
                class="flex min-h-14 items-center gap-3 py-2"
              >
                <span :class="ROW_ICON" aria-hidden="true">
                  <span class="lucide-store size-5" />
                </span>
                <span class="flex min-w-0 flex-1 flex-col">
                  <span class="text-sm text-ink-gray-6">{{
                    __('Company', null, 'Gastos')
                  }}</span>
                  <span class="break-words text-base text-ink-gray-9">{{
                    doc.company
                  }}</span>
                </span>
              </li>
            </ul>
          </section>
          <DatosList
            v-if="kit.record.value?.fields?.length"
            :fields="kit.record.value.fields"
            :hide="DATOS_SHOWN"
            :currency="doc.currency || tenantCurrency()"
            :boot="shellBoot"
          />
        </div>

        <aside class="flex min-w-0 flex-col gap-5 pt-5">
          <DocumentChainStrip
            v-if="doc.name"
            doctype="Purchase Invoice"
            :name="doc.name"
            class="px-4"
          />
          <!-- Escáner: receive, receipts, tasks and labels for its goods. -->
          <BillAlmacen
            :rows="almacenRows"
            :bill="props.name"
            @ask="(reason) => ask('review', reason)"
          />
          <div v-if="doc.name && archivosEnabled" class="px-4">
            <ArchivosRegistroPanel
              doctype="Purchase Invoice"
              :name="doc.name"
              :return-to="`/crm${route.fullPath}`"
              :return-label="__('Gastos', null, 'Gastos')"
            />
          </div>
          <!-- Shell SPEC §6 DD2: the engine's «Creado desde», Conexiones,
               Actividad and the sheets behind «⋯». -->
          <RecordKit
            v-if="doc.name"
            :kit="kit"
            :title="doc.party || ''"
            :match="pasos?.match || null"
          />
        </aside>
      </div>
    </div>

    <!-- «Revisar y registrar»: the bill's own submit, in the background. -->
    <ConfirmSheet
      v-model:open="reviewOpen"
      :copy="registerCopy"
      @confirm="submitBill"
    />
    <EditSheet
      v-if="canEdit && editOpen"
      v-model:open="editOpen"
      :record="kit.record.value"
      :edit-fields="kit.profile.value?.editFields || null"
      :subtitle="kit.scopeTitle.value"
      @saved="kit.after(__('Draft saved'))"
    />
    <PayDialog
      v-model="payOpen"
      :name="props.name"
      :party="doc.party || ''"
      :version="doc.modified || ''"
      with-bill
      follows
      @paying="onPaying"
      @release="releaseHold"
      @review="(reason) => ask('review', reason)"
      @setup="
        ask(
          'review',
          __('This company needs a bank or cash account to pay from.'),
        )
      "
    />
    <ApprovalDialog
      v-model="approval.open"
      :name="props.name"
      :label="doc.party || ''"
      :action="approval.action"
      :reason="approval.reason"
      @sent="onAsked"
    />
    <!-- The bill's other steps, in place (workspaces/factura_compra). -->
    <FiscalSheet
      v-if="sheet === 'fiscal'"
      :open="true"
      :name="props.name"
      :party="doc.party || ''"
      :currency="doc.currency || ''"
      :can-request="!!pasos?.can_request_cfdi"
      :send="sendCfdi"
      :settled="writesEnded"
      @update:open="(v) => !v && (sheet = '')"
      @request="sheet = 'request'"
    />
    <RequestCfdiSheet
      v-if="sheet === 'request'"
      :open="true"
      :name="props.name"
      :party="doc.party || ''"
      @update:open="(v) => !v && (sheet = '')"
      @sent="load"
    />
    <ScheduleSheet
      v-if="sheet === 'schedule'"
      :open="true"
      :name="props.name"
      :party="doc.party || ''"
      :kept="kept.schedule"
      @update:open="(v) => !v && (sheet = '')"
      @save="saveSchedule"
    />
    <ReturnSheet
      v-if="sheet === 'return'"
      :open="true"
      :name="props.name"
      :party="doc.party || ''"
      :kept="kept.return"
      @update:open="(v) => !v && (sheet = '')"
      @send="sendReturn"
    />
    <OrdenReparaciones
      v-if="sheet === 'repair'"
      :open="true"
      :order="props.name"
      @close="sheet = ''"
      @linked="load"
    />
  </div>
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
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { toast } from 'frappe-ui'
import { ArchivosRegistroPanel } from '@/components/archivos'
import { AppBar, EmptyState, StatusChip } from '@/components/ui'
import { chipClass } from '@/components/ui/chipClass'
import { scrollWithin } from '@/utils/scrollWithin'
import ApprovalDialog from '@/components/gastos/ApprovalDialog.vue'
import RegistrationFix from '@/components/gastos/RegistrationFix.vue'
import PayDialog from '@/components/gastos/PayDialog.vue'
import SavingPill from '@/components/gastos/SavingPill.vue'
import ApprovalAsk from '@/components/pendientes/ApprovalAsk.vue'
import { shellBoot } from '@/composables/muelleShell'
import { can } from '@/vendor/muelle-shell/contracts'
import { appleKeys, registerPageShortcuts } from '@/composables/shellKeyboard'
import { completeTo, goTo, ownerReturn } from '@/composables/useAprobaciones'
import { offerUndo, runUndo } from '@/composables/powerUndo'
import CapturarDocumentoButton from '@/components/captura/CapturarDocumentoButton.vue'
import { allowedTargets, capturaBoot } from '@/composables/useCaptura'
import ConfirmSheet from '@/components/documentos/ConfirmSheet.vue'
import DatosList from '@/components/documentos/DatosList.vue'
import DocTotals from '@/components/documentos/DocTotals.vue'
import ItemsCards from '@/components/documentos/ItemsCards.vue'
import RecordIsland from '@/components/documentos/RecordIsland.vue'
import StageSteps from '@/components/documentos/StageSteps.vue'
import RecordKit from '@/components/documentos/compras/RecordKit.vue'
import { useRecordKit } from '@/components/documentos/compras/recordKit'
import BillAlmacen from '@/components/gastos/BillAlmacen.vue'
import DocumentChainStrip from '@/components/common/DocumentChainStrip.vue'
import PresupuestoChip from '@/components/presupuesto/PresupuestoChip.vue'
import {
  loadBillWarehouse,
  warehouseRows,
} from '@/components/gastos/billAlmacen'
import { isMobile } from '@/composables/breakpoint'
import { etiquetasHref } from '@/composables/useEtiquetas'
import { preciosHref, sourceName } from '@/composables/preciosLink'
import { recordActionsFor } from '@/documentos/acciones'
import { localToday } from '@/documentos/profiles/_compras'
import { BTN } from '@/documentos/tools'
import { hoyLive } from '@/composables/useHoy'
import { registrationOf } from '@/composables/gastosRegistrations'
import {
  NEW_BILL,
  REGISTRATION_CHANGED,
  billedFor,
  fixAndRegister,
  refuseBilling,
  registerInBackground,
  startBilling,
} from '@/composables/useBillRegistrations'
import { useTapWrites } from '@/composables/useTapWrites'
import {
  LIVE_DOCTYPES,
  RECORD_KEYS,
  answerElsewhere,
  bankLabel,
  bankUrl,
  dueLabel,
  gastosApi,
  gastosBoot,
  isOwnPaymentEcho,
  loadGastosBoot,
  markOwn,
  money,
  outcomeUnknown,
  paidLabel,
  paidSince,
  paying,
  paymentReadFrom,
  prefetchPayOptions,
  problemOf,
  recordShortcuts,
  requestId,
  resendLost,
  savingWord,
  statusLabel,
  undoNow,
  warmPayOptions,
} from '@/composables/useGastos'
import {
  billDoors,
  facturaApi,
  nextDoor,
  scheduleLine,
} from '@/composables/useFacturaCompra'
import { isTypingTarget, moduleEnabled } from '@/vendor/muelle-shell/contracts'
import { useLiveWatch } from '@/vendor/muelle-shell/live-sync/vue'
import { modeOfPaymentLabel } from '@/utils/modeOfPayment'
import { keyAction } from '@/utils/powerList'
import { formatDay } from '@/utils/contactos'
import { displayName, formatQty } from '@/utils/display'
import { tenantCurrency } from '@/utils/tenantFormat'

const EditSheet = defineAsyncComponent(
  () => import('@/components/documentos/EditSheet.vue'),
)
const FiscalSheet = defineAsyncComponent(
  () => import('@/components/gastos/FiscalSheet.vue'),
)
const RequestCfdiSheet = defineAsyncComponent(
  () => import('@/components/gastos/RequestCfdiSheet.vue'),
)
const ScheduleSheet = defineAsyncComponent(
  () => import('@/components/gastos/ScheduleSheet.vue'),
)
const ReturnSheet = defineAsyncComponent(
  () => import('@/components/gastos/ReturnSheet.vue'),
)
const OrdenReparaciones = defineAsyncComponent(
  () => import('@/components/compras/OrdenReparaciones.vue'),
)

const props = defineProps({ name: { type: String, required: true } })
const route = useRoute()
const router = useRouter()
const boot = gastosBoot
const phone = isMobile
// Files on this record come from Archivos when the worker has it.
const archivosEnabled = computed(() =>
  moduleEnabled(shellBoot.value, 'archivos'),
)
// Datos lists the rest of the bill: what the page already shows stays out.
const DATOS_SHOWN = [
  'supplier',
  'supplier_name',
  'bill_no',
  'bill_date',
  'company',
  'posting_date',
  'due_date',
  'grand_total',
  'rounded_total',
  'outstanding_amount',
  'status',
  'currency',
  'is_return',
]
const ROW_ICON =
  'flex size-10 flex-none items-center justify-center rounded-full bg-surface-gray-2 text-ink-gray-7'
const data = ref({})
const loading = ref(false)
const loaded = ref(false)
const problem = ref(null)
const guard = ref(null)
const notice = ref('')
const reviewOpen = ref(false)
const payOpen = ref(false)
const approval = reactive({ open: false, action: '', reason: '' })
// «Facturar» opened it at the tap: the draft is still being made (`seed`:
// what the order or the list knew, its supplier and currency).
const preparing = computed(() => props.name === NEW_BILL)
const seed = ref(null)
// The bill's own writes answer at the tap (the CFDI marks and sheet, register,
// release, schedule, return): one queue, each settled from its own answer.
const writes = useTapWrites()
// The bill each of them is saving for (a bill opened meanwhile never reads
// it); `schedule` is { bill, schedule }: the typed plan, or null taken back.
const doing = reactive({
  register: '',
  release: '',
  return: '',
  schedule: null,
})
const submitting = computed(() => doing.register === props.name)
const releasing = computed(() => doing.release === props.name)
const returning = computed(() => doing.return === props.name)
// What a refused schedule or return had typed, and why: its sheet reopens on it.
const kept = reactive({ schedule: null, return: null })
const fixProblem = ref('')
const fiscalProblem = ref(null)
let releaseRequest = null

const doc = computed(() => data.value.document || {})
// The bill's steps beyond pay and register (payables.invoice().pasos).
const pasos = computed(() => data.value.pasos || null)
// The payment plan on screen: the one saving, else the bill's.
const schedule = computed(() =>
  doing.schedule?.bill === props.name
    ? doing.schedule.schedule
    : pasos.value?.schedule || null,
)
// The open step sheet: fiscal, request, schedule, return or repair.
const sheet = ref('')
// The engine's shared record parts (Shell SPEC §6 DD2/DD5): loaded after paint.
const kit = useRecordKit('Purchase Invoice', {
  name: () => (preparing.value ? '' : props.name),
  title: () => doc.value.party || '',
  modified: () => doc.value.modified,
  changed: () => load(),
})
const actions = computed(() => data.value.actions || [])
// A background registration: this tab's (tray) first, else what the server
// knows (another tab, a reload, a colleague's).
const registration = computed(() =>
  Number(doc.value.docstatus) === 0
    ? registrationOf(props.name) || data.value.registration || null
    : null,
)
// «Registrando…» from the tap: the server only queues it.
const registering = computed(
  () => submitting.value || registration.value?.state === 'queued',
)
const registrationFailed = computed(() =>
  !submitting.value && registration.value?.state === 'failed'
    ? registration.value
    : null,
)
const bankAllowed = computed(() =>
  actions.value.some((a) => a.key === 'bank' && a.allowed),
)
// The bar: the supplier, then the state and «Factura de proveedor <folio>».
const title = computed(() => {
  if (loaded.value) return doc.value.party || __('Supplier not visible')
  if (preparing.value)
    return seed.value?.party_label || __('Bill', null, 'Gastos')
  return __('Gastos', null, 'Gastos')
})
// A CFDI's folio fiscal is a UUID: it is no number to read in the bar.
const fiscalFolio = computed(() =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    String(doc.value.bill_no || '').trim(),
  ),
)
const kindLine = computed(() =>
  [
    __('Bill', null, 'Gastos'),
    doc.value.bill_no && !fiscalFolio.value
      ? doc.value.bill_no
      : doc.value.name,
  ]
    .filter(Boolean)
    .join(' '),
)
// A payment of this bill (or its undo) saving: «Pagando…» until it answers,
// never «Pagada» before; the balance it leaves reads as pending.
const saving = computed(() => paying.get(props.name) || null)
// What the hero reads while a write of the bill saves, until the server says.
const savingLabel = computed(() => {
  if (saving.value) return savingWord(saving.value.kind)
  if (registering.value) return __('Registering…')
  if (releasing.value) return __('Releasing…')
  if (returning.value) return __('Returning…')
  return ''
})
// Colour means state: amber waits on someone here, red is overdue.
const chip = computed(() => {
  if (preparing.value && !loaded.value)
    return { label: __('Preparing', null, 'Gastos'), tone: 'neutral' }
  if (saving.value || registering.value || releasing.value)
    return { label: savingLabel.value, tone: 'info' }
  const label = statusLabel(doc.value)
  const docstatus = Number(doc.value.docstatus)
  if (docstatus === 0) return { label, tone: 'warning' }
  if (docstatus === 2) return { label, tone: 'neutral' }
  if (Number(doc.value.outstanding_amount || 0) <= 0)
    return { label, tone: 'success' }
  if (doc.value.overdue) return { label, tone: 'danger' }
  return { label, tone: doc.value.on_hold ? 'warning' : 'neutral' }
})
const owed = computed(
  () =>
    Number(doc.value.docstatus) === 1 &&
    Number(doc.value.outstanding_amount || 0) > 0,
)
// Under the amount: what is paid, or what a draft needs.
// The month's budget this bill draws from, for whoever reads the plan.
const budgetOn = computed(() => can(shellBoot.value, 'gastos', 'presupuesto'))

const stateLine = computed(() => {
  const docstatus = Number(doc.value.docstatus)
  if (saving.value && saving.value.kind !== 'undo')
    return saving.value.after > 0
      ? __('{0} will be left', [
          money(
            saving.value.after,
            saving.value.currency || doc.value.currency,
          ),
        ])
      : __('Nothing will be left')
  if (docstatus === 1) return paidLabel(doc.value)
  if (registering.value)
    return __(
      'Registering in the background. You can keep working; you will be told when it is done.',
    )
  if (docstatus === 0)
    return __(
      'Draft: review supplier, amounts and taxes, then register it. «Pay» then asks which bank or cash account the money leaves from.',
    )
  return __('This bill is cancelled.')
})
function paymentLine(p) {
  return [
    p.reference_no,
    p.reference_date && p.reference_date !== p.posting_date
      ? __('bank date {0}', [formatDay(p.reference_date)])
      : '',
    modeOfPaymentLabel(p.mode_of_payment) || (p.on_bill ? p.account : ''),
  ]
    .filter(Boolean)
    .join(' · ')
}
const registerCopy = computed(() => ({
  title: __('Register this bill?'),
  message: [
    __(
      '{0} for {1}. Once registered it is owed to the supplier and can be paid; changing it later means cancelling it.',
      [
        doc.value.party || doc.value.name,
        money(doc.value.total, doc.value.currency),
      ],
    ),
    __(
      'It registers in the background: you can keep working and you will be told when it is done.',
    ),
    __('Then «Pay» asks which bank or cash account it is paid from.'),
  ].join(' '),
  confirm: __('Register', null, 'Gastos'),
  back: __('Cancel', null, 'Gastos'),
}))
const listPath = computed(() =>
  typeof route.query.list === 'string' &&
  (route.query.list.startsWith('/gastos') ||
    route.query.list.startsWith('/compras') ||
    route.query.list.startsWith('/documentos/'))
    ? route.query.list
    : '',
)
// Opened from Compras › Facturas (CompraFactura): back returns there.
const fromCompras = computed(() => listPath.value.startsWith('/compras'))
// Opened from another list (Pendientes «Por aprobar», Hoy): back goes there,
// and a decision taken here goes back with `done=Purchase Invoice:<name>`.
const back = computed(() => ownerReturn(route.query))
// A bill drafted from a capture (`captura`) keeps «Back to …» where the capture
// started, but registering or paying it stays here: that page (Compras, a
// supplier) does not list the bill, and the worker would lose it.
const backAfterDecision = computed(() =>
  route.query.captura ? null : back.value,
)
const backLabel = computed(() =>
  back.value
    ? __('Back to {0}', [back.value.label])
    : fromCompras.value
      ? __('Back to Compras')
      : __('Back to Gastos'),
)
function onBack(event) {
  event?.preventDefault?.()
  goBack()
}
const askBanner = ref(null)
// The bill's own decision, repeated in the phone bar of the ask banner.
// «Pagar» waits for a payment or a return saving: either changes what is owed.
const primaryAction = computed(() => {
  const allowed = (key) =>
    actions.value.some((action) => action.key === key && action.allowed)
  if (allowed('pay') && !saving.value && !returning.value)
    return {
      label: __('Pay', null, 'Gastos'),
      run: () => (payOpen.value = true),
    }
  if (allowed('submit') && !registering.value)
    return {
      label: __('Review and register'),
      run: () => (reviewOpen.value = true),
    }
  return null
})

// The hero's steps, in order: the bill's own decision first (filled), then
// what else this state allows; the bolt lists the same.
const nextSteps = computed(() => {
  const out = []
  for (const action of actions.value) {
    if (action.key === 'submit' && registering.value) continue
    if (action.key === 'submit' && action.allowed) {
      if (!registrationFailed.value)
        out.push({
          key: 'submit',
          label: __('Review and register'),
          icon: 'lucide-check',
          run: () => (reviewOpen.value = true),
        })
    } else if (action.key === 'pay' && action.allowed) {
      if (!saving.value && !returning.value)
        out.push({
          key: 'pay',
          label: __('Pay', null, 'Gastos'),
          icon: 'lucide-wallet',
          run: () => (payOpen.value = true),
        })
    } else if (action.fallback === 'release') {
      if (!releasing.value)
        out.push({
          key: 'release',
          label: __('Release hold'),
          icon: 'lucide-check',
          run: releaseHold,
        })
    } else if (action.fallback)
      out.push({
        key: `ask:${action.key}`,
        label:
          action.fallback === 'review'
            ? __('Ask for a review')
            : __('Ask for approval'),
        icon: 'lucide-send',
        run: () => ask(action.fallback, action.reason),
      })
  }
  // Nothing to pay or register: the step Compras › Facturas lit leads (the CFDI,
  // a repair), filled. The CFDI leads only while it is missing: a mark or a
  // link here settles it before the next read of the bill.
  const lit = nextDoor(pasos.value)
  const door = doors.value.find(
    (d) => d.key === lit && (lit !== 'fiscal' || fiscalOpen.value),
  )
  if (door && !out.length) out.push(door)
  return out
})
// The bill's other doors (the CFDI, asking for it, a repair, a return, the
// payment plan, a draft's lines), each one sheet.
const doors = computed(() =>
  billDoors(pasos.value, fiscal.value)
    // A draft's lines open its edit sheet, once the record allows editing.
    .filter((door) => door.key !== 'lines' || canEdit.value)
    // A return saving: the next one is offered from its answer's pieces.
    .filter((door) => door.key !== 'return' || !returning.value)
    .map((door) => ({ ...door, run: () => openDoor(door.key) })),
)
function openDoor(key) {
  if (key === 'lines') editOpen.value = true
  else sheet.value = key
}
const captureOpen = ref(false)
const canCapture = computed(
  () =>
    owed.value &&
    allowedTargets(capturaBoot.value, ['Payment Entry']).length > 0,
)
const editOpen = ref(false)
const canEdit = computed(
  () =>
    Number(doc.value.docstatus) === 0 &&
    !registering.value &&
    !!kit.record.value?.actions?.edit?.allowed,
)
const canPrint = computed(() => !!kit.record.value?.actions?.print?.allowed)

// «En el almacén»: Escáner's side of the bill, loaded after the page.
const almacen = ref(null)
const labelsOn = computed(() => moduleEnabled(shellBoot.value, 'productos'))
// «Revisar precios» on what the bill brought (not a return, not cancelled).
const pricesTo = computed(() =>
  labelsOn.value && !doc.value.is_return && Number(doc.value.docstatus) !== 2
    ? preciosHref({
        desde: `Purchase Invoice:${props.name}`,
        returnTo: `/crm${route.fullPath}`,
        returnLabel: sourceName('Purchase Invoice'),
      })
    : '',
)
const almacenRows = computed(() =>
  warehouseRows(almacen.value, {
    bill: props.name,
    back: { to: `/crm${route.fullPath}`, label: 'Gastos' },
    labels: labelsOn.value && !doc.value.is_return,
    prices: pricesTo.value,
  }),
)
async function loadAlmacen(name = props.name) {
  try {
    almacen.value = await loadBillWarehouse(name)
  } catch {
    // Without it the bill still works; the section stays out.
    almacen.value = null
  }
}

// The bolt: the hero's steps, Escáner's receive, prices and labels, «Editar»,
// then what keeps the bill in sight; «⋯» keeps print, share, mail and the rest.
const boltSteps = computed(() => {
  const out = [...nextSteps.value]
  for (const door of doors.value)
    if (!out.some((step) => step.key === door.key)) out.push(door)
  if (canCapture.value)
    out.push({
      label: __('Capture receipt'),
      icon: 'lucide-file-plus',
      run: () => (captureOpen.value = true),
    })
  for (const row of almacenRows.value.filter((r) => r.step))
    out.push({ label: row.title, icon: row.icon, href: row.href })
  if (pricesTo.value)
    out.push({
      label: __('Review prices'),
      icon: 'lucide-percent',
      run: () => router.push(pricesTo.value),
    })
  if (almacenRows.value.some((r) => r.labels))
    out.push({
      label: __('Print labels'),
      icon: 'lucide-tag',
      run: () =>
        router.push(
          etiquetasHref([], { desde: `Purchase Invoice:${props.name}` }),
        ),
    })
  if (canPrint.value)
    out.push({
      label: __('Print', null, 'Gastos'),
      icon: 'lucide-printer',
      run: () => kit.onTool('print'),
    })
  return out
})
const boltGroups = computed(() =>
  recordActionsFor({
    steps: boltSteps.value,
    canEdit: canEdit.value,
    tools: kit.tools.value,
  }),
)
function onBolt({ key }) {
  if (key === 'editar') editOpen.value = true
  else if (key.startsWith('paso:')) boltSteps.value[Number(key.slice(5))]?.run()
  else kit.onTool(key)
}
function mail() {
  const action = kit.record.value?.actions?.email
  if (action?.allowed) kit.onTool('correo')
  else toast.error(action?.reason || __('This bill cannot be sent by email.'))
}

// The payment generation the bill on screen covers: the read it came from, or
// the answer that painted it here.
let shownAt = -1
// The CFDI row as the server last said, and the marks still saving: a read
// while one saves keeps the row as tapped; the last answer settles it.
let fiscalServer = null
let marksSaving = 0
// Which bill the page shows (it moves with every other bill opened here): a
// mark sent for an earlier showing counts for nothing now, even on the same bill.
let billGen = 0
function paint(found) {
  fiscalServer = found.document?.fiscal || null
  data.value =
    marksSaving && found.document && doc.value.fiscal
      ? { ...found, document: { ...found.document, fiscal: doc.value.fiscal } }
      : found
}
// A write answered with the bill (`with_bill`): it paints it and nothing reads
// it again; its realtime echo (the bill, `own` too) is this tab's.
function paintBill(bill, ...own) {
  if (!bill) return load()
  paint(bill)
  shownAt = paymentReadFrom()
  markOwn(props.name, ...own)
  prefetchPay()
}
async function load() {
  if (preparing.value) return prepare()
  loading.value = true
  guard.value = null
  const name = props.name
  const from = paymentReadFrom()
  try {
    const found = await gastosApi('invoice', { name })
    // Read before this bill's payment ended, and the copy on screen is newer.
    if (
      loaded.value &&
      name === props.name &&
      paidSince(name, from) &&
      shownAt >= from
    )
      return catchUp()
    paint(found)
    shownAt = from
    loaded.value = true
    loadAlmacen()
    prefetchPay()
    catchUp()
  } catch (error) {
    const p = problemOf(error)
    if (!loaded.value || p.kind === 'permission') guard.value = p
    else problem.value = p
  } finally {
    loading.value = false
  }
}
function refresh() {
  problem.value = null
  fiscalProblem.value = null
  load()
}
// The draft «Facturar» asked for, painted from its answer: the route takes its
// name and nothing reads it again.
let painted = ''
let preparingFor = ''
/** «Facturar» opened this page at the tap: the supplier shows at once and the draft is made behind it, then shown as the bill. A refusal goes back to where it was tapped, which says why; a lost answer says so here and «Reintentar» asks again with the same request. */
function prepare() {
  const source = typeof route.query.desde === 'string' ? route.query.desde : ''
  if (!source) return goBack()
  if (preparingFor === source) return
  preparingFor = source
  guard.value = null
  const kind = route.query.de === 'recepcion' ? 'recepcion' : 'orden'
  const started = startBilling(source, kind)
  seed.value = started.seed || {}
  const away = () => gone || props.name !== NEW_BILL
  started.promise.then(
    (result) => {
      preparingFor = ''
      billedFor(source)
      if (away()) return
      const query = { ...route.query }
      delete query.desde
      delete query.de
      if (result.invoice) {
        painted = result.bill
        paint(result.invoice)
        shownAt = paymentReadFrom()
        loaded.value = true
        // The route still says «nueva» until the replace below lands.
        loadAlmacen(result.bill)
        prefetchPay(result.bill)
      }
      router.replace({ name: route.name, params: { name: result.bill }, query })
    },
    (error) => {
      preparingFor = ''
      if (outcomeUnknown(error)) {
        if (!away()) guard.value = problemOf(error)
        return
      }
      refuseBilling(source, problemOf(error))
      if (away()) return
      if (router.options.history.state?.back) router.back()
      else goBack()
    },
  )
}
// A payment of this bill ended that no answer here painted (sent from a copy
// of this page that has left, or never answered): the bill is read once more.
// It waits for the answer's own handler, which paints the bill it sent.
function catchUp() {
  setTimeout(() => {
    const name = props.name
    if (gone || loading.value || paying.has(name)) return
    if (paidSince(name, shownAt)) load()
  })
}
watch(saving, (now, was) => was && !now && catchUp())
// «Pagar» opens filled: its options are read once the bill is on screen, and
// after a payment as the finger lands on «Pagar».
const payAllowed = () => actions.value.some((a) => a.key === 'pay' && a.allowed)
function prefetchPay(name = props.name) {
  if (payAllowed()) prefetchPayOptions(name, doc.value.modified)
}
function warmPay() {
  if (payAllowed()) warmPayOptions(props.name, doc.value.modified)
}

function ask(action, reason) {
  approval.action = action
  approval.reason = reason || ''
  approval.open = true
}
// The ask's answer names who the bill now waits on: no read of the bill.
function onAsked(result) {
  if (!Array.isArray(result?.assignments)) return load()
  data.value = { ...data.value, assignments: result.assignments }
}

// One write of this bill in the page's queue: `call(rid)` asks the server and
// a lost answer is asked again with the same request id, as a payment is
// (`resend: false` for a write the server cannot replay).
function send(rid, call, { resend = true } = {}) {
  return writes.run(() => resendLost(() => call(rid), { resend }), {
    settle: false,
  })
}
// Resolves once every write already in the page's queue has ended.
const writesEnded = () => writes.enqueue(() => null)
let gone = false
onBeforeUnmount(() => (gone = true))
// The bill a write was for is still the one on screen.
const here = (bill) => !gone && props.name === bill
// A write refused or never answered: the hero says why (a lost one reads the
// bill as it stands); a page that moved on gets a toast.
function refused(bill, answer) {
  if (!here(bill)) return toast.error(answer.problem.detail)
  problem.value = answer.problem
  if (answer.status === 'unknown') load()
}

// The bill as a queued write sends it: its version is read when its turn
// comes (a mark before it moves it), from the tap's copy if the page moved on.
const asSent = (bill, typed) => (here(bill) ? doc.value : typed)

// «Registrar»: «Registrando…» at the tap; the server only queues the posting
// (the tray says when it is done) and the worker moves on.
async function submitBill() {
  const bill = props.name
  const typed = { ...doc.value }
  reviewOpen.value = false
  problem.value = null
  doing.register = bill
  const answer = await send(null, () =>
    registerInBackground({ ...asSent(bill, typed), name: bill }),
  )
  if (doing.register === bill) doing.register = ''
  if (answer.status !== 'done') return refused(bill, answer)
  // From a queue (Pendientes, Hoy): back to it, the next item is waiting.
  if (here(bill) && backAfterDecision.value) goBack()
}
// «Resolver» a refused registration: the fix and the registration in one
// step, «Registrando…» at the tap; refused, the card comes back with why.
async function fixRegistration({ kind, postingDate }) {
  const bill = props.name
  const typed = { ...doc.value }
  fixProblem.value = ''
  doing.register = bill
  const answer = await send(null, () =>
    fixAndRegister({ ...asSent(bill, typed), name: bill }, kind, {
      postingDate,
    }),
  )
  if (doing.register === bill) doing.register = ''
  if (answer.status === 'done') return
  if (!here(bill)) return toast.error(answer.problem.detail)
  fixProblem.value = answer.problem.detail
  if (answer.status === 'unknown') load()
}
// The outcome of this bill's registration: show the bill as it now stands.
function onRegistration(event) {
  if (event.detail?.name !== props.name) return
  fixProblem.value = ''
  load()
}

// «Liberar retención»: «Liberando…» at the tap; «Pagar» is offered once it
// answers (a held bill refuses a payment), from the bill the answer carries.
async function releaseHold() {
  const bill = props.name
  if (doing.release === bill) return
  doing.release = bill
  problem.value = null
  notice.value = ''
  releaseRequest ||= requestId()
  const answer = await send(releaseRequest, (rid) =>
    gastosApi('release_hold', { request_id: rid, name: bill, with_bill: 1 }),
  )
  if (answer.status !== 'unknown') releaseRequest = null
  if (doing.release === bill) doing.release = ''
  if (answer.status !== 'done') return refused(bill, answer)
  if (!here(bill)) return
  notice.value = __('Hold released. You can pay this bill now.')
  paintBill(answer.result.bill)
}

// «Programar»: the sheet closes at the tap and the hero reads the typed plan;
// refused, the sheet comes back as typed, with why.
async function saveSchedule({ clear, form, options, payerName, rid }) {
  const bill = props.name
  kept.schedule = null
  doing.schedule = {
    bill,
    schedule: clear
      ? null
      : { date: form.date, payer: form.payer, payer_name: payerName },
  }
  const id = rid || requestId()
  const answer = await send(id, (request) =>
    facturaApi('schedule_payment', {
      request_id: request,
      name: bill,
      date: clear ? '' : form.date,
      payer: clear ? '' : form.payer,
      note: clear ? '' : form.note,
      with_bill: 1,
    }),
  )
  if (doing.schedule?.bill === bill) doing.schedule = null
  if (answer.status === 'done') {
    toast.success(
      clear ? __('The payment plan was taken back') : __('Payment scheduled'),
    )
    return here(bill) ? paintBill(answer.result.bill) : null
  }
  if (!here(bill)) return toast.error(answer.problem.detail)
  kept.schedule = {
    options,
    form,
    problem: answer.problem.detail,
    rid: answer.status === 'unknown' ? id : null,
  }
  reopen('schedule', answer)
}
// A refused sheet comes back with what was typed and why; while another sheet
// or dialog is open, a toast says why and the sheet keeps it for its next open.
function reopen(key, answer) {
  const busyElsewhere =
    (sheet.value && sheet.value !== key) ||
    reviewOpen.value ||
    editOpen.value ||
    payOpen.value ||
    approval.open
  // Opened again before the answer: that sheet was read before the refusal.
  if (busyElsewhere || sheet.value === key) toast.error(answer.problem.detail)
  else sheet.value = key
  if (answer.status === 'unknown') load()
}
watch(sheet, (now, was) => {
  if (was === 'schedule' && now !== 'schedule') kept.schedule = null
  if (was === 'return' && now !== 'return') kept.return = null
})

// «Deshacer» of the payment just made: ERPNext cancels it (its author only).
function offerPaymentUndo(result) {
  if (!result?.can_cancel) return
  // A debit in the supplier's favour is applied, not paid: its words say so.
  const credit = Boolean(result.credit)
  offerUndo(
    credit
      ? __('{0} applied to the bill', [result.payment_entry])
      : __('Payment {0} saved', [result.payment_entry]),
    () =>
      runUndo(() => undoNow(gastosApi, result), {
        done: credit
          ? __('{0} taken off the bill', [result.payment_entry])
          : __('Payment {0} cancelled', [result.payment_entry]),
        describe: (error) => problemOf(error).detail,
        reload: load,
      }),
  )
}

// «Pagar» answers at the tap: the hero reads «Pagando…» and the balance it
// leaves; the answer paints the bill (it carries it), «Deshacer» comes with it.
// Paid in full: the next bill of the same list opens (read while it saved).
// Refused: the sheet reopens as typed, with the reason; if this page moved on,
// a toast says why and opens the bill.
async function onPaying(outcome) {
  const bill = props.name
  const who = doc.value.party || bill
  const typed = paying.get(bill)
  const next =
    typed && typed.after <= 0 && !back.value && !route.query.captura
      ? nextBill()
      : null
  next?.catch(() => {})
  const answer = await outcome
  if (gone || props.name !== bill)
    return answerElsewhere(answer, {
      who,
      open: (name) =>
        router.push({
          name: 'GastoFactura',
          params: { name },
          query: { accion: 'pagar' },
        }),
    })
  if (answer.status !== 'done') {
    // Another sheet is open by now: the reason, and «Pagar» one tap away.
    if (reviewOpen.value || editOpen.value || approval.open || sheet.value)
      return answerElsewhere(answer, {
        who,
        open: () => (payOpen.value = true),
      })
    payOpen.value = true
    return
  }
  const result = answer.result
  if (result.bill) {
    paint(result.bill)
    shownAt = paymentReadFrom()
    markOwn(bill, result.payment_entry)
  }
  offerPaymentUndo(result)
  if (Number(result.outstanding_amount) > 0) {
    notice.value = __('Saved. {0} still owed.', [
      money(result.outstanding_amount, result.currency),
    ])
    return result.bill ? null : load()
  }
  if (!result?.can_cancel) toast.success(__('Bill paid'))
  // From «Por aprobar»: the list shows it settled and moves on to the next request.
  // A captured bill stays here, paid, instead of opening another bill.
  if (back.value || route.query.captura) return decided(Boolean(result.bill))
  const found = await (next || nextBill())
  if (gone || props.name !== bill) return
  if (found)
    return router.replace({
      name: 'GastoFactura',
      params: { name: found },
      query: listPath.value ? { list: listPath.value } : {},
    })
  goBack()
}

const fiscal = computed(() => doc.value.fiscal || null)
const fiscalOpen = computed(() =>
  ['missing', 'grace'].includes(fiscal.value?.state),
)
const fiscalLabel = computed(
  () =>
    ({
      evidence: __('With CFDI'),
      ticket: fiscal.value?.supplier_ticket
        ? __('The supplier gives no CFDI')
        : __('No CFDI: ticket'),
      grace: __('Waiting for the CFDI'),
      missing: pasos.value?.cfdi_requested
        ? __('Asked of the supplier on {0}', [
            formatDay(pasos.value.cfdi_requested),
          ])
        : __('Missing CFDI'),
    })[fiscal.value?.state] || __('Without CFDI'),
)
/** The CFDI row after a mark, as the server will answer it: a mark makes it a ticket; with both off it is what it was without them (`unmarked`). */
function marked(fiscal, alcance, on) {
  const key = alcance === 'factura' ? 'bill_ticket' : 'supplier_ticket'
  const { unmarked, ...rest } = { ...fiscal, [key]: on }
  if (rest.state === 'evidence') return rest
  if (rest.bill_ticket || rest.supplier_ticket)
    return {
      ...rest,
      state: 'ticket',
      unmarked: fiscal.state === 'ticket' ? unmarked : fiscal.state,
    }
  return { ...rest, state: unmarked || 'missing' }
}
function showFiscal(fiscal, modified = '') {
  const document = data.value.document
  if (!document) return
  document.fiscal = fiscal
  // A mark or a link moves the bill's version: its next save compares it.
  if (modified) document.modified = modified
}
// «Llegó con ticket» / «{proveedor} nunca da CFDI»: the chip and the CFDI line
// flip at the tap; the answer's `fiscal` settles them (the last one, when
// several taps are saving). Refused, they go back and the row says why.
async function markTicket(alcance, on) {
  const bill = props.name
  const gen = billGen
  fiscalProblem.value = null
  showFiscal(marked(doc.value.fiscal, alcance, on))
  marksSaving++
  const answer = await send(requestId(), (rid) =>
    gastosApi('doco.workspaces.compras_facturas.sin_cfdi', {
      request_id: rid,
      name: bill,
      alcance,
      valor: on ? 1 : 0,
    }),
  )
  if (!here(bill) || gen !== billGen)
    return answer.status === 'done' ? null : toast.error(answer.problem.detail)
  marksSaving--
  let modified = ''
  if (answer.status === 'done') {
    const fiscal = answer.result.fiscal
    // An older server answers the state only: the tap stands for the rest.
    fiscalServer =
      fiscal && typeof fiscal === 'object'
        ? fiscal
        : marked(fiscalServer, alcance, on)
    modified = answer.result.modified || ''
    markOwn(bill)
  } else {
    fiscalProblem.value = answer.problem
    if (answer.status === 'unknown') load()
  }
  if (marksSaving) {
    if (modified) showFiscal(doc.value.fiscal, modified)
    return
  }
  // The last answer is in: an earlier refusal no longer stands under the row.
  if (answer.status === 'done') fiscalProblem.value = null
  showFiscal(fiscalServer, modified)
}
// The CFDI sheet's writes (link, unlink, upload) in the same queue: the sheet
// moves its row at the tap; the answer's options give the bill its CFDI state.
// They are not sent twice (an upload would attach twice): a lost one reads.
function sendCfdi(call) {
  const bill = props.name
  return send(null, call, { resend: false }).then((answer) => {
    if (!here(bill)) return answer
    if (answer.status === 'done' && answer.result?.applies) {
      const { state, bill_ticket, supplier_ticket, can_mark, unmarked } =
        answer.result
      fiscalServer = {
        state,
        bill_ticket,
        supplier_ticket,
        can_mark,
        ...(unmarked ? { unmarked } : {}),
      }
      showFiscal(
        marksSaving ? doc.value.fiscal : fiscalServer,
        answer.result.modified || '',
      )
      markOwn(bill)
    } else if (answer.status === 'unknown') load()
    else if (answer.status === 'refused' && sheet.value !== 'fiscal')
      toast.error(answer.problem.detail)
    return answer
  })
}

// A handoff in the address (`accion`, `seccion`) opens once: the address
// forgets it first. Every navigation closes the open sheets (the sheets'
// history guard), the one that cleans the address too, so the sheet opens
// after it has landed, never under it.
function forgetQuery(key) {
  const query = { ...route.query }
  delete query[key]
  return router.replace({ query })
}

// Compras › Facturas opens a bill on the step it lit (`seccion`): the CFDI or
// the repair sheet, over the bill's CFDI row or its lines.
const SECTIONS = {
  fiscal: ['bill-fiscal', 'fiscal'],
  reparacion: ['bill-items', 'repair'],
}
async function openSection() {
  const [target, door] = SECTIONS[route.query.seccion] || []
  if (!target) return
  await forgetQuery('seccion')
  await nextTick()
  const el = document.getElementById(target)
  if (el) scrollWithin(el)
  if (doors.value.some((d) => d.key === door)) sheet.value = door
}

// «Devolver»: the sheet closes at the tap and the hero reads «Devolviendo…»;
// the debit note and its «Deshacer» come with the answer, which carries the
// bill. Refused, the sheet comes back as typed, with why.
async function sendReturn({ lines, reason, typed, rid }) {
  const bill = props.name
  kept.return = null
  problem.value = null
  doing.return = bill
  const id = rid || requestId()
  const answer = await send(id, (request) =>
    facturaApi('return_goods', {
      request_id: request,
      name: bill,
      lines,
      reason,
      with_bill: 1,
    }),
  )
  if (doing.return === bill) doing.return = ''
  if (answer.status === 'done') {
    returned(bill, answer.result)
    if (!here(bill)) return
    loadAlmacen()
    return paintBill(answer.result.bill, ...(answer.result.debit_notes || []))
  }
  if (!here(bill)) return toast.error(answer.problem.detail)
  kept.return = {
    ...typed,
    problem: answer.problem.detail,
    rid: answer.status === 'unknown' ? id : null,
  }
  reopen('return', answer)
}
// A return made here: the debit note, and «Deshacer» while it is fresh.
function returned(bill, answer) {
  const notes = (answer?.debit_notes || []).join(', ')
  offerUndo(__('Returned: debit note {0}', [notes]), () =>
    runUndo(
      () =>
        facturaApi('cancel_return', {
          request_id: requestId(),
          name: bill,
          documents: answer.documents,
        }),
      {
        done: __('Return cancelled'),
        describe: (error) => problemOf(error).detail,
        reload: () => (here(bill) ? load() : null),
      },
    ),
  )
}
async function nextBill() {
  // Opened from a documentos list or Compras: back to that list, not Gastos' queue.
  if (
    !listPath.value ||
    listPath.value.startsWith('/documentos/') ||
    fromCompras.value
  )
    return null
  const url = new URL(listPath.value, 'https://muelle.invalid')
  const params = Object.fromEntries(url.searchParams)
  try {
    const page = await gastosApi('queue', {
      segment: params.segment || 'por-pagar',
      chip: params.po ? '' : params.chip || '',
      purchase_order: params.po || '',
      search: params.q || '',
      start: 0,
      page_length: 5,
    })
    const row = page.rows.find(
      (r) => r.name !== props.name && Number(r.outstanding_amount) > 0,
    )
    return row?.name || null
  } catch {
    return null
  }
}

function goBack(done = false) {
  if (back.value)
    return goTo(
      router,
      done
        ? completeTo(back.value.to, 'Purchase Invoice', props.name)
        : back.value.to,
    )
  if (listPath.value) return router.push(listPath.value)
  router.push({ name: 'Gastos' })
}
// A decision on this bill (paid, registered, not approved): back to the list it
// came from with `done`; without one, the bill shows its new state.
function decided(painted = false) {
  if (backAfterDecision.value) return goBack(true)
  askBanner.value?.reload()
  return painted ? null : load()
}

// «Revisar y registrar» handed over by the list (key R): opened once, then
// the URL forgets it so a reload does not ask again.
async function openFromList() {
  if (route.query.accion === 'pagar') {
    await forgetQuery('accion')
    const pay = actions.value.find((a) => a.key === 'pay')
    if (pay?.allowed && !saving.value && !returning.value) payOpen.value = true
    return
  }
  if (route.query.accion !== 'registrar') return
  await forgetQuery('accion')
  const submit = actions.value.find((a) => a.key === 'submit')
  if (submit?.allowed) reviewOpen.value = true
  // Not this worker's to register: the reason and «Pedir aprobación».
  else if (submit) ask(submit.fallback || 'submit', submit.reason)
}

registerPageShortcuts(null, () => recordShortcuts(boot.value?.capabilities))

function onKey(event) {
  if (event.defaultPrevented || !loaded.value) return
  if (document.querySelector('[aria-modal="true"], [role="dialog"]')) return
  const action = keyAction(event, RECORD_KEYS, { apple: appleKeys })
  if (!action || isTypingTarget(event.target)) return
  const allowed = (key) =>
    actions.value.find((entry) => entry.key === key) || null
  const run = {
    back: () => goBack(),
    pay: () => {
      const pay = allowed('pay')
      if (saving.value || returning.value) return
      if (pay?.allowed) payOpen.value = true
      else if (pay?.fallback === 'release') releaseHold()
      else if (pay) ask(pay.fallback || 'pay', pay.reason)
      else toast.success(paidLabel(doc.value) || statusLabel(doc.value))
    },
    register: () => {
      const submit = allowed('submit')
      if (registering.value)
        toast.success(__('This bill is registering in the background.'))
      else if (submit?.allowed) reviewOpen.value = true
      else if (submit) ask('submit', submit.reason)
      else toast.success(__('This bill is already registered.'))
    },
    ask: () => ask(Number(doc.value.docstatus) === 0 ? 'submit' : 'pay', ''),
  }[action]
  if (!run) return
  event.preventDefault()
  run()
}

const socket = getCurrentInstance()?.appContext.config.globalProperties.$socket
// A live batch that names this bill only.
const thisBillOnly = (batch) =>
  !!batch &&
  !batch.full &&
  batch.reason === 'change' &&
  batch.names?.length > 0 &&
  batch.names.every((name) => name === props.name)
function quietLoad(batch) {
  // Still being made: its answer paints it.
  if (preparing.value) return true
  // This tab's own payment or write: its answer paints the bill.
  if (isOwnPaymentEcho(batch)) return true
  if (writes.queued && thisBillOnly(batch)) return true
  // Never under the worker's hands: an open form keeps what is typed.
  if (
    writes.queued ||
    saving.value ||
    payOpen.value ||
    reviewOpen.value ||
    editOpen.value ||
    approval.open ||
    sheet.value
  )
    return false
  return load()
}
useLiveWatch(hoyLive(socket), LIVE_DOCTYPES, quietLoad, {
  minIntervalMs: 3000,
})
watch(
  () => props.name,
  (name) => {
    // «nueva» became the draft's own name: its answer already painted it.
    const was = painted
    painted = ''
    if (name && name === was) return
    loaded.value = false
    shownAt = -1
    almacen.value = null
    notice.value = ''
    problem.value = null
    fiscalProblem.value = null
    fixProblem.value = ''
    kept.schedule = null
    kept.return = null
    releaseRequest = null
    marksSaving = 0
    billGen++
    data.value = {}
    // Another bill in the same page (the next one, or «Abrir factura» from a
    // toast): its handoff in the address opens too.
    load().then(openFromList)
  },
)
onMounted(async () => {
  window.addEventListener('keydown', onKey)
  window.addEventListener(REGISTRATION_CHANGED, onRegistration)
  await loadGastosBoot()
  await load()
  await openFromList()
  openSection()
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey)
  window.removeEventListener(REGISTRATION_CHANGED, onRegistration)
})
</script>
