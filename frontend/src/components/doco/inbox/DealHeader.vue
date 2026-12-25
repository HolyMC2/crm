<!-- Inbox center top: deal header (identity/score/SLA/stage/call) + next-action bar. §5.1 -->
<template>
  <div
    class="flex-none border-b border-outline-gray-1 px-3 py-1.5 sm:px-4 sm:py-[11px]"
  >
    <!-- Phone: ONE row — ‹ back, identity, call and a ⋯ menu for the rest. -->
    <div class="flex flex-nowrap items-center gap-2 sm:gap-3">
      <!-- mobile: the screen's one back. On the deal record it follows the
           caller's return_to; in the Inbox it pops the history stack. -->
      <button
        v-if="isMobile"
        class="-ml-3 flex size-11 flex-none items-center justify-center text-ink-gray-6 hover:text-ink-gray-9"
        :aria-label="backLabel"
        data-testid="deal-header-back"
        @click="goBack"
      >
        <LucideChevronLeft class="h-6 w-6" />
      </button>
      <!-- identity: on mobile this whole block opens the customer/deal data pane
           (view 4), exactly like tapping the contact name in WhatsApp. -->
      <!-- grey initials, as every avatar in the shell; nothing while the name
           loads (never «?») -->
      <span
        class="flex size-10 flex-none items-center justify-center rounded-full bg-surface-gray-2 text-sm-semibold text-ink-gray-7 large-text:hidden sm:size-9.5"
        :class="isMobile ? 'cursor-pointer' : ''"
        aria-hidden="true"
        @click="isMobile && openContext()"
      >
        {{ name ? initials(name) : '' }}
      </span>
      <div
        class="flex min-w-0 flex-1 flex-col justify-center self-stretch overflow-hidden"
        :class="isMobile ? 'cursor-pointer' : ''"
        :role="isMobile ? 'button' : undefined"
        :tabindex="isMobile ? 0 : undefined"
        @click="isMobile && openContext()"
        @keydown.enter="isMobile && openContext()"
      >
        <div class="flex min-w-0 items-center gap-2 sm:flex-wrap">
          <!-- the record's name owns the header; never its id (CRM-DEAL-…),
               not even while it loads -->
          <span
            class="title-face truncate text-lg font-semibold text-ink-gray-9 max-sm:text-[1rem]"
            data-testid="deal-header-name"
            >{{ name }}</span
          >
          <ScoreExplainPopover
            v-if="grade"
            :doctype="activeDealDoctype"
            :name="activeDeal"
            :score="score"
            :grade="grade"
            variant="header"
          />
        </div>
        <!-- meta row wraps on narrow screens (was clipping the WA/saldo chips) -->
        <div
          class="mt-0.5 flex items-center gap-x-2.5 gap-y-1 overflow-hidden text-[0.75rem] text-ink-gray-6 sm:flex-wrap"
        >
          <span
            v-if="row.device"
            class="max-w-[52vw] truncate whitespace-nowrap sm:max-w-none"
            >{{ row.device }}</span
          >
          <span v-if="row.device" class="hidden text-ink-gray-4 sm:inline"
            >·</span
          >
          <!-- The number is the affordance: tapping it opens the composer with the
               message already rendered. On a WABA tenant the inbox below still owns
               sending; this is the tier 0/1 rail for everyone else. -->
          <button
            v-if="row.mobile_no"
            class="press whitespace-nowrap font-medium text-ink-gray-7 sm:text-ink-blue-link sm:underline sm:decoration-dotted sm:underline-offset-2"
            :title="__('Enviar mensaje')"
            @click.stop="composerOpen = true"
          >
            {{ formatPhone(row.mobile_no) }}
          </button>
          <template v-if="row.last_message_ts">
            <span class="text-ink-gray-4">·</span>
            <span
              class="whitespace-nowrap text-ink-gray-5"
              :title="__('Último mensaje')"
              >{{ chatWhen(row.last_message_ts) }}</span
            >
          </template>
          <span
            v-if="waWindow"
            class="flex-none whitespace-nowrap rounded-4 px-1.5 py-px text-[0.65625rem] font-semibold"
            :class="
              waWindow.open
                ? 'bg-surface-amber-1 text-ink-amber-9'
                : 'bg-surface-red-1 text-ink-red-8'
            "
            :title="
              waWindow.open
                ? __('Ventana de 24h de WhatsApp abierta')
                : __('Ventana cerrada — solo plantillas')
            "
          >
            {{ waWindow.open ? `WA ${waWindow.hoursLeft}h` : __('WA cerrada') }}
          </span>
          <span
            v-if="saldoChip"
            class="flex-none whitespace-nowrap rounded-4 bg-surface-red-1 px-1.5 py-px text-[0.65625rem] font-semibold text-ink-red-8"
            :title="__('Saldo pendiente en facturas del trato')"
          >
            💰 {{ __('Saldo') }} {{ saldoChip }}
          </span>
          <!-- the conversation's one due chip (the queue row's, same clock) rides the
               meta row, so the header's action cluster never squeezes the name -->
          <span
            v-if="due"
            class="order-first flex-none whitespace-nowrap rounded-4 px-1.5 py-px text-[0.65625rem] font-semibold sm:order-none"
            :class="CHIP_CLASS[due.tone]"
            data-testid="header-due-chip"
          >
            {{ due.text }}
          </span>
        </div>
      </div>
      <div class="flex flex-none items-center justify-end gap-1.5 sm:gap-2.5">
        <div
          v-if="responsible && !isMobile"
          class="hidden items-center gap-1.5 xl:flex"
          :title="__('Responsable') + ': ' + responsible.name"
        >
          <span
            class="flex h-6.5 w-6.5 flex-none items-center justify-center rounded-full bg-surface-gray-2 text-[0.625rem] font-semibold text-ink-gray-7"
          >
            {{ initials(responsible.name) }}
          </span>
          <span class="text-[0.75rem] font-medium text-ink-gray-7">{{
            responsible.name.split(' ')[0]
          }}</span>
        </div>
        <div
          v-if="!isMobile"
          class="hidden h-7.5 w-px bg-outline-gray-2 xl:block"
        />
        <!-- «Resolver»: primary once we answered last; the sheet says what happens next.
             Short label beside the other actions (the name keeps its room in the
             three-pane layout); the full «Resolver y siguiente» on wide screens and
             in the sheet's confirm button. -->
        <!-- the shell's buttons: filled when it is the next step, tonal when a
             due chip says something else comes first -->
        <button
          v-if="canResolve && !isMobile"
          class="press flex h-9 flex-none items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-sm font-medium"
          :class="
            due
              ? 'bg-surface-gray-2 text-ink-gray-9 hover:bg-surface-gray-3'
              : 'bg-surface-gray-10 text-ink-base hover:bg-surface-gray-9'
          "
          :title="headerResolveLabel(nextMode)"
          :aria-label="headerResolveLabel(nextMode)"
          data-testid="header-resolve"
          @pointerenter="prefetchPreview"
          @pointerdown="prefetchPreview"
          @click="resolveOpen = true"
        >
          <LucideCheckCheck class="h-4 w-4" />
          <span class="2xl:hidden">{{ headerResolveLabel(null) }}</span>
          <span class="hidden 2xl:inline">{{
            headerResolveLabel(nextMode)
          }}</span>
        </button>
        <!-- Desktop LEAD stage control: the plain dropdown — CRM Lead Status has
             no probability and no Won/Lost outcome pair to step through. A deal
             gets the stepper on its own row below this cluster: in here, seven
             stage segments plus Ganado / Perdido squeezed the customer name to
             a few characters at 1366px. Both routes end in requestStage, so the
             lost-reason prompt and the «Cambiar SIN avisar» guard keep working
             unchanged. Mobile is untouched: neither control renders there. -->
        <Dropdown v-if="!isMobile && !isDeal" :options="stageOptions">
          <button
            class="flex items-center gap-1.5 rounded-6 border border-outline-gray-2 bg-surface-gray-2 px-[11px] py-[7px] text-[0.78125rem] font-semibold text-ink-gray-8"
          >
            <span
              class="h-2 w-2 rounded-full"
              :style="`background:${stageColor}`"
            />
            {{ stageLabel(row.status, LEAD_STATUS) || __('Estado') }} ⌄
          </button>
        </Dropdown>
        <!-- The record's tools share one island (the shell's record header):
             tags, snooze, cadence and the log; a tool that holds a state wears
             its colour. -->
        <div
          v-if="!isMobile"
          class="flex flex-none items-center gap-0.5 rounded-full bg-surface-gray-2 p-0.5"
          data-deal-tools
        >
          <!-- 🏷 etiquetas (spec 2.2) -->
          <button
            class="press flex size-9 items-center justify-center rounded-full hover:bg-surface-gray-3"
            :class="
              (row.tags || []).length
                ? 'text-ink-violet-8'
                : 'text-ink-gray-7 hover:text-ink-gray-9'
            "
            :title="__('Etiquetas')"
            :aria-label="__('Etiquetas')"
            @click="openTags"
          >
            <LucideTag class="h-4 w-4" />
          </button>
          <!-- 💤 snooze/recordar (spec 2.1) -->
          <Dropdown :options="snoozeOptions">
            <button
              class="press flex size-9 items-center justify-center rounded-full hover:bg-surface-gray-3"
              :class="
                isSnoozed
                  ? 'text-ink-violet-8'
                  : 'text-ink-gray-7 hover:text-ink-gray-9'
              "
              :title="
                isSnoozed
                  ? __('Pospuesta — reaparece sola')
                  : __('Posponer conversación')
              "
              :aria-label="__('Posponer')"
            >
              <LucideAlarmClock class="h-4 w-4" />
            </button>
          </Dropdown>
          <!-- 📅 cadencia de seguimiento (spec 4.2) — self-hides for non-deals -->
          <!-- phone: no trigger chip; the ⋯ menu opens its dialog -->
          <CadencePicker
            ref="cadence"
            :doctype="activeDealDoctype"
            :name="activeDeal"
          />
          <button
            class="press flex size-9 items-center justify-center rounded-full hover:bg-surface-gray-3 text-ink-gray-7 hover:text-ink-gray-9"
            :title="__('Bitácora — historial en todos los canales')"
            :aria-label="__('Bitácora')"
            @click="openLedger"
          >
            <LucideScrollText class="h-4 w-4" />
          </button>
          <button
            class="press flex size-9 items-center justify-center rounded-full text-ink-gray-8 hover:bg-surface-gray-3"
            title="Al día"
            aria-label="Al día"
            data-al-dia-puerta
            @click="openAlDia"
          >
            <span class="lucide-layers size-4" aria-hidden="true" />
          </button>
        </div>
        <!-- CadencePicker draws its own trigger: on a phone it is hidden and
             the ⋯ menu opens its dialog -->
        <CadencePicker
          v-if="isMobile"
          ref="cadence"
          :doctype="activeDealDoctype"
          :name="activeDeal"
          hide-trigger
        />
        <!-- The ways to reach the person, on their own island (the record
             header's reach island): a call (the device's dialler when the shop
             has no phone integration) and a message. -->
        <div
          v-if="row.mobile_no"
          class="flex flex-none items-center gap-0.5 rounded-full p-0.5"
          :class="isMobile ? '' : 'bg-surface-gray-2'"
          data-deal-reach
        >
          <button
            class="press flex items-center justify-center rounded-full text-ink-gray-8"
            :class="
              isMobile
                ? 'size-11 hover:bg-surface-gray-2'
                : 'size-9 hover:bg-surface-gray-3'
            "
            :title="__('Llamar')"
            :aria-label="__('Llamar')"
            data-testid="deal-header-call"
            @click="call"
          >
            <LucidePhone :class="isMobile ? 'size-5' : 'h-4 w-4'" />
          </button>
          <button
            v-if="!isMobile"
            class="press flex size-9 items-center justify-center rounded-full text-ink-gray-8 hover:bg-surface-gray-3"
            :title="__('Enviar mensaje')"
            :aria-label="__('Enviar mensaje')"
            @click="composerOpen = true"
          >
            <span class="lucide-message-circle size-4" aria-hidden="true" />
          </button>
        </div>
        <Dropdown v-if="isMobile" :options="mobileMenu" align="end">
          <button
            class="press -mr-2 flex size-11 items-center justify-center rounded-full text-ink-gray-8 hover:bg-surface-gray-2"
            :class="
              isSnoozed || (row.tags || []).length ? 'text-ink-violet-8' : ''
            "
            :aria-label="__('Más opciones')"
            data-testid="deal-header-more"
            @pointerdown="prefetchPreview"
          >
            <LucideEllipsisVertical class="size-5" />
          </button>
        </Dropdown>
        <ConversationMedia
          v-if="isMobile && activeDeal && mediaUsed"
          v-model:open="mediaOpen"
          sheet-only
          :doctype="activeDealDoctype"
          :name="activeDeal"
        />
      </div>
    </div>

    <!-- Desktop DEAL stage row: flow stages in position order + Ganado / Perdido.
         Full width under the identity row; scrolls sideways when a tenant's
         labels run long instead of squeezing the title. -->
    <div
      v-if="!isMobile && isDeal"
      class="-mb-2 flex items-center gap-3 overflow-x-auto py-2"
    >
      <StageStepper
        :statuses="visibleStages"
        :current="row.status || ''"
        @change="changeStage"
      />
      <!-- The repair's own state, beside the sale and never as its stage (S1.4). -->
      <span
        v-for="ro in repairChips"
        :key="ro.name"
        class="inline-flex flex-none items-center gap-1 rounded-full bg-surface-gray-2 px-2 py-0.5 text-xs text-ink-gray-7"
        :title="ro.name"
      >
        {{ __('Reparación') }} · {{ __(ro.status) }}
      </span>
    </div>

    <!-- 🏷 etiquetas manager -->
    <Dialog v-model="showTagsDialog" :title="__('Etiquetas')">
      <template #default>
        <div v-if="localTags.length" class="mb-3 flex flex-wrap gap-1.5">
          <span
            v-for="tg in localTags"
            :key="tg"
            class="inline-flex items-center gap-1 rounded-full bg-surface-violet-2 px-2.5 py-1 text-[0.75rem] font-semibold text-ink-violet-8"
          >
            🏷 {{ tg }}
            <button
              class="press text-[0.8125rem] leading-none"
              :aria-label="__('Quitar') + ' ' + tg"
              @click="removeTag(tg)"
            >
              ×
            </button>
          </span>
        </div>
        <div v-else class="mb-3 text-[0.75rem] text-ink-gray-5">
          {{ __('Sin etiquetas') }}
        </div>
        <div v-if="tagSuggestions.length" class="mb-3">
          <div
            class="mb-1.5 text-[0.65625rem] font-bold uppercase tracking-[.07em] text-ink-gray-4"
          >
            {{ __('Sugerencias') }}
          </div>
          <div class="flex flex-wrap gap-1.5">
            <button
              v-for="tg in tagSuggestions"
              :key="tg"
              class="press rounded-full bg-surface-gray-2 px-2.5 py-1 text-[0.75rem] font-medium text-ink-gray-7 hover:bg-surface-gray-3"
              @click="addTag(tg)"
            >
              + {{ tg }}
            </button>
          </div>
        </div>
        <div class="flex gap-2">
          <input
            v-model="newTag"
            class="w-full rounded-6 border border-outline-gray-2 bg-surface-base px-3 py-2 text-base text-ink-gray-9"
            :aria-label="__('Nueva etiqueta')"
            :placeholder="__('Nueva etiqueta… (urgente, garantía, mayoreo)')"
            @keydown.enter.prevent="addTag(newTag)"
          />
          <Button
            variant="solid"
            :label="__('Añadir')"
            :disabled="!newTag.trim()"
            @click="addTag(newTag)"
          />
        </div>
      </template>
    </Dialog>

    <!-- custom snooze datetime -->
    <Dialog v-model="showSnoozeDialog" :title="__('Posponer hasta')">
      <template #default>
        <input
          v-model="snoozeCustom"
          type="datetime-local"
          :min="minLocal"
          class="w-full rounded-6 border border-outline-gray-2 bg-surface-base px-3 py-2 text-base text-ink-gray-9"
          :aria-label="__('Posponer hasta')"
        />
      </template>
      <template #actions>
        <Button
          variant="solid"
          :label="__('Posponer')"
          :disabled="!snoozeCustom"
          @click="confirmCustomSnooze"
        />
      </template>
    </Dialog>

    <!-- next action bar -->
    <div
      v-if="nextTask && !isDeal"
      class="mt-[11px] flex flex-wrap items-center gap-x-2.5 gap-y-1.5 rounded-[10px] border border-outline-amber-4 bg-surface-amber-1 px-[13px] py-[9px]"
    >
      <span
        class="flex-none text-[0.59375rem] font-bold uppercase tracking-[.08em] text-ink-amber-9"
      >
        ⏱ {{ __('Próxima acción') }}
      </span>
      <span class="truncate text-[0.8125rem] font-semibold text-ink-gray-9">{{
        nextTask.title
      }}</span>
      <span
        v-if="nextTask.due"
        class="flex-none text-[0.71875rem] text-ink-amber-6"
      >
        · {{ dueLabel }}
      </span>
      <div class="ml-auto flex flex-none gap-1.5">
        <button
          class="rounded-[7px] px-[11px] py-1.5 text-[0.71875rem] font-semibold bg-[var(--muelle-accent)] text-[var(--muelle-accent-ink)]"
          @click="markDone"
        >
          {{ __('Marcar hecho') }}
        </button>
        <button
          class="rounded-[7px] border border-outline-gray-2 bg-surface-base px-[11px] py-1.5 text-[0.71875rem] font-medium text-ink-gray-7 hover:bg-surface-gray-2"
          @click="reschedule"
        >
          {{ __('Reprogramar') }}
        </button>
      </div>
    </div>
    <ChannelComposer
      v-if="row.mobile_no && activeDeal"
      v-model="composerOpen"
      :doctype="activeDealDoctype"
      :docname="activeDeal"
      :phone="row.mobile_no"
      :contact-name="row.lead_name || row.first_name || ''"
    />
    <ResolveSheet
      v-if="canResolve"
      v-model="resolveOpen"
      :doctype="activeDealDoctype"
      :name="activeDeal"
      :next="nextMode"
      @resolved="onResolved"
      @reply="focusReply"
    />
  </div>
</template>

<script setup>
import {
  defineAsyncComponent,
  computed,
  inject,
  nextTick,
  reactive,
  ref,
  watch,
} from 'vue'
import { errorText } from '@/utils/errorText'
import { useRoute, useRouter } from 'vue-router'
import {
  Button,
  Dialog,
  Dropdown,
  createListResource,
  createResource,
  call as frappeCall,
  toast,
} from 'frappe-ui'
import LucidePhone from '~icons/lucide/phone'
import LucideScrollText from '~icons/lucide/scroll-text'
import LucideAlarmClock from '~icons/lucide/alarm-clock'
import LucideTag from '~icons/lucide/tag'
import LucideChevronLeft from '~icons/lucide/chevron-left'
import LucideEllipsisVertical from '~icons/lucide/ellipsis-vertical'
import LucideCheckCheck from '~icons/lucide/check-check'
import CadencePicker from '@/components/doco/inbox/CadencePicker.vue'
import ResolveSheet from '@/components/doco/inbox/ResolveSheet.vue'
import { safeReturn } from '@/composables/useCompras'
import {
  CHIP_CLASS,
  dueChip,
  goToReturn,
  headerResolveLabel,
} from '@/utils/atencion'
import StageStepper from '@/components/doco/StageStepper.vue'
import ChannelComposer from '@/components/doco/channel/ChannelComposer.vue'
import ScoreExplainPopover from '@/components/doco/ScoreExplainPopover.vue'
import { globalStore } from '@/stores/global'
import { statusesStore } from '@/stores/statuses'
import { usersStore } from '@/stores/users'
import { useDoctypeModal } from '@/composables/doctypeModal'
import { isMobile } from '@/composables/breakpoint'
import { DEAL_STATUS, LEAD_STATUS, stageLabel } from '@/utils/stageLabel'
import {
  activeDeal,
  activeDealDoctype,
  activeTab,
  queueRows,
  replyQueue,
  fromReplyQueue,
  openNextToAnswer,
  prefetchResolvePreview,
  isSnoozedNow,
  snoozeConversation,
  unsnoozeConversation,
  resolveRequest,
  resolveRequested,
  requestStage,
  stageChoices,
  shownStage,
  dealSaved,
  dealWrites,
  tagConversation,
  openContext,
  openLedger,
  openThreadSearch,
  openThreadTool,
  linkedConversation,
  mobileBackOr,
  mobileView,
  initials,
  salesDocsEnabled,
  conversationTags,
  hasTaller,
} from '@/composables/inbox'
import { pipelineStages } from '@/utils/pipelineStages'
import {
  DEAL_HEADER_FIELDS,
  LEAD_HEADER_FIELDS,
  pageRead,
} from '@/utils/recordPage'
import {
  ensureSalesSummary,
  salesOutstanding,
  salesRollup,
} from '@/composables/salesDocs'
import { formatMoney, formatPhone } from '@/composables/crmFormat'
import { useRecordActions } from '@/composables/recordActions'
import { dealRecordActions } from '@/utils/dealRecordActions'
import { chatWhen } from '@/utils/chatDays'
import { openNextStep } from '@/composables/useNextStep'
import { dealRepairs, loadDealRepairs } from '@/composables/dealRepairs'

// the sheet and its icons load on first use, not with every route that
// mounts the inbox
const ConversationMedia = defineAsyncComponent(
  () => import('@/components/doco/inbox/ConversationMedia.vue'),
)
const { showModal } = useDoctypeModal()

const { makeCall } = globalStore()
const { getUser } = usersStore()
const statusStore = statusesStore()
const { getDealStatus, getLeadStatus } = statusStore

const composerOpen = ref(false)
const router = useRouter()
// Deal 360 provides where its record returns to; the Inbox does not.
const dealBackRef = inject('dealBack', null)
const dealBack = computed(() => dealBackRef?.value || null)
// This conversation is the one another screen sent the worker to (Hoy's row, an
// Encuestas answer): its one back returns there. A conversation picked from the list
// goes back to the list, which carries the way back itself.
const backToCaller = computed(() => !!returnTo.value && !!route.query.deal)
function goBack() {
  if (dealBack.value) router.push(dealBack.value.to)
  else if (backToCaller.value) goToReturn(router, returnTo.value)
  // Deep-linked deal: no history to pop, so drop the deal and land on the list.
  else
    mobileBackOr(() => {
      activeDeal.value = null
      mobileView.value = 'list'
      router.replace({
        path: route.path,
        query: { ...route.query, deal: undefined, conversation: undefined },
      })
    })
}
const backLabel = computed(() => {
  if (dealBack.value) return dealBack.value.label
  if (backToCaller.value)
    return __('Back to {0}', [
      typeof route.query.return_label === 'string' && route.query.return_label
        ? route.query.return_label.slice(0, 40)
        : __('previous screen'),
    ])
  return __('Volver a la bandeja')
})
const cadence = ref(null)
const isDeal = computed(() => activeDealDoctype.value === 'CRM Deal')

// rich row from the inbox queue when present; otherwise (360° / deep-linked deal not in the
// queue) build an equivalent from a direct deal+lead fetch so the header isn't sparse.
const queueRow = computed(
  () => queueRows.value.find((r) => r.deal === activeDeal.value) || {},
)
// The conversation's row in «Por responder»: the header paints from it when «Resolver y
// siguiente» opens a conversation the list has not loaded.
const replyRow = computed(
  () =>
    (replyQueue.data?.conversations || []).find(
      (r) =>
        r.name === activeDeal.value &&
        (r.ref_doctype || 'CRM Deal') === activeDealDoctype.value,
    ) || null,
)
const dealFetch = createResource({ url: 'frappe.client.get_value' })
const leadFetch = createResource({ url: 'frappe.client.get_value' })
// The conversation dealFetch's data belongs to: another one's name never shows.
const fetchedFor = ref(null)
// Deal 360's page read (utils/recordPage) carries this read on the first open;
// after that, or anywhere else, the resource asks.
function seeded(resource, params) {
  const deal = activeDeal.value
  const landed = () => {
    if (resource === dealFetch && deal === activeDeal.value)
      fetchedFor.value = deal
  }
  resource.loading = true
  pageRead('frappe.client.get_value', {
    ...params,
    fieldname: JSON.parse(params.fieldname),
  }).then((hit) => {
    if (deal !== activeDeal.value) return
    if (hit) {
      resource.data = hit.data
      resource.loading = false
      landed()
    } else
      Promise.resolve(resource.submit(params))
        .then(landed)
        // the resource keeps its error; the header paints from the list row meanwhile
        .catch(() => {})
  })
}
watch(
  [activeDeal, queueRow],
  () => {
    if (!activeDeal.value) return // in queue → no fetch needed
    const isD = activeDealDoctype.value === 'CRM Deal'
    seeded(dealFetch, {
      doctype: activeDealDoctype.value,
      filters: activeDeal.value,
      fieldname: JSON.stringify(
        isD
          ? DEAL_HEADER_FIELDS
          : [
              'status',
              'mobile_no',
              'first_name',
              'last_name',
              'lead_name',
              'lead_score',
              'score_grade',
            ],
      ),
    })
  },
  { immediate: true },
)
watch(
  () => dealFetch.data?.lead,
  (lead) =>
    lead &&
    seeded(leadFetch, {
      doctype: 'CRM Lead',
      filters: lead,
      fieldname: JSON.stringify(LEAD_HEADER_FIELDS),
    }),
)
const fetched = computed(() => fetchedFor.value === activeDeal.value)
const row = computed(() => {
  const d = (fetched.value && dealFetch.data) || {}
  const l = (fetched.value && leadFetch.data) || {}
  const base = queueRow.value.deal
    ? queueRow.value
    : {
        deal: activeDeal.value,
        status: d.status,
        contact_name:
          d.lead_name ||
          d.first_name ||
          l.lead_name ||
          d.mobile_no ||
          l.mobile_no,
        mobile_no: d.mobile_no || l.mobile_no,
        lead_score: l.lead_score ?? d.lead_score,
        score_grade: l.score_grade ?? d.score_grade,
        deal_owner: d.deal_owner,
        ...replyRow.value,
      }
  // a stage picked and not answered yet shows over what was read (off the
  // Bandeja there is no list row to carry it)
  const status = shownStage(
    activeDealDoctype.value,
    activeDeal.value,
    base.status,
  )
  return status === base.status ? base : { ...base, status }
})
// A stage write answered: the header keeps its answer, no read of the deal after it.
watch(dealSaved, (saved) => {
  const data = dealFetch.data
  if (
    !saved ||
    !data ||
    !fetched.value ||
    saved.name !== activeDeal.value ||
    saved.doctype !== activeDealDoctype.value
  )
    return
  dealFetch.setData({ ...data, status: saved.doc.status })
})
// A chat is with a person, so the Bandeja names them, as its list does; the deal's
// own page (Deal 360) names the deal. The device is on the line under it.
const name = computed(() => {
  const deal =
    (isDeal.value && fetched.value && dealFetch.data?.deal_name) || ''
  const person = row.value.contact_name || ''
  return (
    (dealBackRef ? deal || person : person || deal) || row.value.mobile_no || ''
  )
})

// Responsible owner: the CRM Deal's deal_owner (rides the existing assignment /
// cascade — no parallel ACL). Resolved to a full name for the header chip.
const responsible = computed(() => {
  const u = row.value.deal_owner
  if (!u) return null
  return { user: u, name: getUser(u)?.full_name || u }
})
const grade = computed(() => row.value.score_grade)
const score = computed(() => row.value.lead_score ?? '')

// 💰 saldo chip (ERP_INTEGRATION_SPEC P1.3): shares the commercial panel's resource —
// one fetch per deal feeds panel + chip. Deal-only; flag can resolve after mount.
watch(
  [activeDeal, salesDocsEnabled],
  () =>
    isDeal.value && activeDeal.value && ensureSalesSummary(activeDeal.value),
  { immediate: true },
)
const saldoChip = computed(() => {
  if (!salesDocsEnabled.value || !isDeal.value || !(salesOutstanding.value > 0))
    return ''
  return formatMoney(salesOutstanding.value, salesRollup.value?.currency)
})

// guard: a deep-linked deal not in the queue gives an empty row → status undefined;
// getDealStatus(undefined) throws internally, so only call it when status is set.
const stageColor = computed(() => {
  if (!row.value.status) return '#9aa2ae'
  const s = isDeal.value
    ? getDealStatus(row.value.status)
    : getLeadStatus(row.value.status)
  return s?.color || '#9aa2ae'
})
// Visible = the tenant's ACTIVE language set; the store filters the hidden twins
// out. Read them OFF the store object rather than destructuring: a computed
// pulled out of a Pinia setup store is unwrapped once and stops updating.
// A deal moves through ITS pipeline's stages (S1.4): on the shop sales
// pipeline that is Nuevo … Ganado/Perdido, not the repair taxonomy. Without a
// known pipeline, the tenant's visible statuses as before.
const pipelines = createResource({
  url: 'crm.pipeline.api.get_pipelines',
  params: { include_archived: true },
  cache: 'crm-pipelines',
})
pageRead('crm.pipeline.api.get_pipelines', { include_archived: true }).then(
  (hit) => (hit ? pipelines.setData(hit.data) : pipelines.fetch()),
)
const visibleStages = computed(
  () =>
    (isDeal.value &&
      pipelineStages(pipelines.data, dealFetch.data?.pipeline)) ||
    (isDeal.value
      ? statusStore.visibleDealStatuses
      : statusStore.visibleLeadStatuses) ||
    [],
)
// The Resumen offers the same stages (a phone has no stepper up here).
watch(visibleStages, (stages) => (stageChoices.value = stages), {
  immediate: true,
})
// Shared with Resumen's list (composables/dealRepairs): one read per deal.
watch(
  [activeDeal, isDeal, hasTaller],
  () => {
    if (activeDeal.value && isDeal.value && hasTaller.value)
      loadDealRepairs(activeDeal.value)
  },
  { immediate: true },
)
const repairChips = computed(() =>
  activeDeal.value && isDeal.value && hasTaller.value
    ? (dealRepairs(activeDeal.value).data || [])
        .filter((ro) => ro.status)
        .slice(0, 3)
    : [],
)

// Lead stage dropdown (deals use the stepper above; same requestStage path).
const stageOptions = computed(() =>
  visibleStages.value.map((s) => ({
    label: stageLabel(s.name, isDeal.value ? DEAL_STATUS : LEAD_STATUS),
    onClick: () => changeStage(s.name),
  })),
)

// The stepper knows a status NAME only — resolve its type so requestStage can
// still route a Lost pick into the reason prompt.
function changeStage(status) {
  if (status === row.value.status) return
  const s = visibleStages.value.find((x) => x.name === status)
  requestStage(status, s?.type, { from: row.value.status })
}

// WhatsApp 24h customer-service window (free-form until 24h after last inbound;
// after that, template-only). Driven by the last Incoming WhatsApp Message.
const lastInbound = createListResource({
  doctype: 'WhatsApp Message',
  fields: ['creation'],
  orderBy: 'creation desc',
  pageLength: 1,
  onError: () => {},
})
watch(
  activeDeal,
  (d) => {
    if (!d) return
    const filters = {
      reference_doctype: activeDealDoctype.value,
      reference_name: d,
      type: 'Incoming',
    }
    lastInbound.filters = filters
    pageRead('frappe.client.get_list', {
      doctype: 'WhatsApp Message',
      fields: ['creation'],
      filters,
      order_by: 'creation desc',
      limit_page_length: 1,
    }).then((hit) => {
      if (d !== activeDeal.value) return
      if (hit) lastInbound.data = hit.data
      else lastInbound.reload()
    })
  },
  { immediate: true },
)
const waWindow = computed(() => {
  const ts = lastInbound.data?.[0]?.creation
  if (!ts) return null
  const left =
    24 -
    (Date.now() - new Date(String(ts).replace(' ', 'T')).getTime()) / 3600000
  return left > 0
    ? { open: true, hoursLeft: Math.max(1, Math.floor(left)) }
    : { open: false }
})

// The chip reads the inbox's response clock from the conversation's row (the reply
// queue when it is there, else the loaded queue page): no second clock on screen.
const route = useRoute()
const due = computed(() => dueChip(replyRow.value || queueRow.value))
const canResolve = computed(
  () =>
    !!activeDeal.value &&
    ['CRM Deal', 'CRM Lead'].includes(activeDealDoctype.value),
)
const returnTo = computed(() =>
  route.name === 'Inbox' ? safeReturn(route.query.return_to) : null,
)
const nextMode = computed(() =>
  fromReplyQueue.value ? 'queue' : returnTo.value ? 'return' : null,
)
const resolveOpen = ref(false)
// Back from a guard's screen (Contactos «Registrar cliente», Encuestas setup, ?resolve=1):
// the sheet opens again on this conversation and checks once more. The request lives in
// the inbox state until the sheet closes, so a header rebuilt meanwhile opens it again.
watch(
  () => [resolveRequest.value, activeDeal.value, activeDealDoctype.value],
  () => {
    if (
      canResolve.value &&
      resolveRequested(activeDealDoctype.value, activeDeal.value)
    )
      resolveOpen.value = true
  },
  { immediate: true },
)
watch(resolveOpen, (value) => {
  if (!value && resolveRequested(activeDealDoctype.value, activeDeal.value))
    resolveRequest.value = null
})
// «Resolver»'s preview is read with a conversation owed an answer (or walked from «Por
// responder»), and on the way to the button anywhere else, so the sheet draws at the tap.
function prefetchPreview() {
  if (canResolve.value)
    prefetchResolvePreview(activeDealDoctype.value, activeDeal.value)
}
watch(
  () => [activeDeal.value, activeDealDoctype.value, !!due.value],
  () => (fromReplyQueue.value || due.value) && prefetchPreview(),
  { immediate: true },
)
// The sheet closed at the tap and the write is on its way: the next conversation (or the
// screen the worker came from) opens now, from what is in memory.
function onResolved() {
  if (nextMode.value === 'queue')
    openNextToAnswer(activeDealDoctype.value, activeDeal.value)
  else if (nextMode.value === 'return') goToReturn(router, returnTo.value)
}
// «Responder» from the sheet: the conversation tab, with the cursor in the composer.
function focusReply() {
  activeTab.value = 'conversation'
  nextTick(() =>
    window.setTimeout(
      () => document.querySelector('.doco-convo textarea')?.focus(),
      150,
    ),
  )
}

function call() {
  if (row.value.mobile_no) makeCall(row.value.mobile_no)
}

// Ctrl+K and Alt+H: this deal's actions (l · w · q; won/lost from Ctrl+K).
// «Preparar cotización» is the Resumen link: the Artículos tab.
useRecordActions(() =>
  dealRecordActions({
    isDeal: isDeal.value && !!activeDeal.value,
    mobile: row.value.mobile_no,
    status: row.value.status,
    stages: visibleStages.value,
    call,
    focusReply,
    prepareQuote: () => (activeTab.value = 'items'),
    changeStage,
    scheduleNextStep: () =>
      openNextStep({ deal: activeDeal.value, mode: 'schedule' }),
  }),
)

// ── 🏷 etiquetas — the local list at the tap; the shared action saves it ──
const showTagsDialog = ref(false)
const newTag = ref('')
const localTags = ref([])
watch(
  () => row.value.tags,
  (t) => (localTags.value = [...(t || [])]),
  { immediate: true },
)
const tagSuggestions = computed(() =>
  (conversationTags.data || [])
    .filter((t) => !localTags.value.includes(t))
    .slice(0, 8),
)
function openTags() {
  localTags.value = [...(row.value.tags || [])]
  showTagsDialog.value = true
}
async function addTag(tag) {
  // as the server keeps it
  tag = (tag || '').trim().slice(0, 60)
  if (!tag || localTags.value.includes(tag)) return
  localTags.value.push(tag)
  newTag.value = ''
  if (!(await tagConversation(activeDealDoctype.value, activeDeal.value, tag)))
    localTags.value = localTags.value.filter((t) => t !== tag)
}
async function removeTag(tag) {
  localTags.value = localTags.value.filter((t) => t !== tag)
  const saved = await tagConversation(
    activeDealDoctype.value,
    activeDeal.value,
    tag,
    { add: false },
  )
  if (!saved && !localTags.value.includes(tag)) localTags.value.push(tag)
}

const isSnoozed = computed(() =>
  isSnoozedNow(activeDealDoctype.value, activeDeal.value, row.value),
)
const showSnoozeDialog = ref(false)
const snoozeCustom = ref('')
const minLocal = computed(() => {
  const d = new Date(Date.now() + 5 * 60000)
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
})
function _tomorrow9() {
  const d = new Date()
  d.setDate(d.getDate() + 1)
  d.setHours(9, 0, 0, 0)
  return d
}
function _nextMonday9() {
  const d = new Date()
  d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7))
  d.setHours(9, 0, 0, 0)
  return d
}
// At the tap: the row leaves the list (the phone goes back to it, as WhatsApp's archive
// does, a deep link included) and the toast offers «Deshacer»; the write follows (an
// absolute epoch, immune to device-tz vs site-tz drift).
function _snooze(untilDate) {
  snoozeConversation(activeDealDoctype.value, activeDeal.value, untilDate, {
    snoozed: isSnoozed.value,
  })
  if (isMobile.value) goBack()
}
function _unsnooze() {
  unsnoozeConversation(activeDealDoctype.value, activeDeal.value, {
    snoozed: isSnoozed.value,
    row: row.value,
  })
}
function confirmCustomSnooze() {
  if (!snoozeCustom.value) return
  showSnoozeDialog.value = false
  _snooze(new Date(snoozeCustom.value)) // datetime-local parses in device tz → absolute epoch
}
const snoozeOptions = computed(() => {
  const o = []
  if (isSnoozed.value)
    o.push({ label: __('Reactivar ahora'), onClick: _unsnooze })
  o.push(
    {
      label: __('1 hora'),
      onClick: () => _snooze(new Date(Date.now() + 3600e3)),
    },
    {
      label: __('3 horas'),
      onClick: () => _snooze(new Date(Date.now() + 3 * 3600e3)),
    },
    { label: __('Mañana 9:00'), onClick: () => _snooze(_tomorrow9()) },
    { label: __('Lunes 9:00'), onClick: () => _snooze(_nextMonday9()) },
    {
      label: __('Elegir fecha…'),
      onClick: () => (showSnoozeDialog.value = true),
    },
  )
  return o
})
/** «Al día» of this conversation's person: what waits about them, as a deck. */
function openAlDia() {
  router.push({
    path: '/decidir',
    query: { registro: `${activeDealDoctype.value}:${activeDeal.value}` },
  })
}
// Phone ⋮ menu, ordered as WhatsApp's chat menu: the contact, search and
// media first, then what the desktop header shows as icon buttons.
const mediaOpen = ref(false)
// the sheet fetches the chat's media, so it mounts on first use per chat
const mediaUsed = ref(false)
watch(activeDeal, () => (mediaUsed.value = mediaOpen.value))
const mobileMenu = computed(() => [
  {
    group: __('Conversation'),
    hideLabel: true,
    options: [
      {
        label: isDeal.value ? __('Ver trato y contacto') : __('Ver contacto'),
        icon: 'lucide-user-round',
        onClick: openContext,
      },
      {
        label: __('Buscar'),
        icon: 'lucide-search',
        onClick: openThreadSearch,
      },
      {
        label: __('Archivos, enlaces y docs'),
        icon: 'lucide-images',
        onClick: () => (mediaUsed.value = mediaOpen.value = true),
      },
      linkedConversation.value && {
        label: __('Quién atiende el chat'),
        icon: 'lucide-user-round-cog',
        onClick: () => openThreadTool('conversacion'),
      },
    ].filter(Boolean),
  },
  {
    group: __('Trato'),
    hideLabel: true,
    options: [
      canResolve.value && {
        label: headerResolveLabel(nextMode.value),
        icon: 'lucide-check-check',
        onClick: () => (resolveOpen.value = true),
      },
      {
        label: (row.value.tags || []).length
          ? __('Etiquetas ({0})', [row.value.tags.length])
          : __('Etiquetas'),
        icon: 'lucide-tag',
        onClick: openTags,
      },
      {
        label: isSnoozed.value
          ? __('Pospuesta — reaparece sola')
          : __('Posponer conversación'),
        icon: 'lucide-alarm-clock',
        submenu: snoozeOptions.value,
      },
      isDeal.value && {
        label: __('Cadencia de seguimiento'),
        icon: 'lucide-calendar-clock',
        onClick: () => cadence.value?.open(),
      },
      {
        label: __('Bitácora'),
        icon: 'lucide-scroll-text',
        onClick: openLedger,
      },
      {
        label: 'Al día',
        icon: 'lucide-layers',
        onClick: openAlDia,
      },
    ].filter(Boolean),
  },
])

// next action: earliest open task on this lead (the next ones wait in memory, so
// «Marcar hecho» shows the following task at the tap)
const TASKS_PAGE = 3
const tasks = createListResource({
  doctype: 'CRM Task',
  fields: ['name', 'title', 'status', 'due_date', 'priority'],
  orderBy: 'due_date asc',
  pageLength: TASKS_PAGE,
})
// tasks marked done here whose write the list has not read back
const doneHere = reactive(new Set())
watch(
  activeDeal,
  (d) => {
    if (!d || activeDealDoctype.value === 'CRM Deal') return
    tasks.filters = {
      reference_doctype: activeDealDoctype.value,
      reference_docname: d,
      status: ['not in', ['Done', 'Canceled']],
    }
    tasks.reload()
  },
  { immediate: true },
)
const openTasks = computed(() =>
  (tasks.data || []).filter((t) => !doneHere.has(t.name)),
)
const nextTask = computed(() => {
  const t = openTasks.value[0]
  return t ? { name: t.name, title: t.title, due: t.due_date } : null
})
const dueLabel = computed(() => {
  if (!nextTask.value?.due) return ''
  const d = new Date(String(nextTask.value.due).replace(' ', 'T'))
  return d.toLocaleDateString()
})

// «Marcar hecho»: the task leaves at the tap with «Deshacer»; the write runs on the
// lead's queue and a refusal brings the task back with the reason.
function setTaskStatus(task, status, { said } = {}) {
  const done = status === 'Done'
  if (done) doneHere.add(task.name)
  else doneHere.delete(task.name)
  dealWrites(activeDealDoctype.value, activeDeal.value).run(
    async () => {
      try {
        await frappeCall('frappe.client.set_value', {
          doctype: 'CRM Task',
          name: task.name,
          fieldname: 'status',
          value: status,
        })
      } catch (error) {
        if (done) doneHere.delete(task.name)
        else doneHere.add(task.name)
        // the refusal replaces «Tarea hecha»: without its «Deshacer» or its long stay
        toast.error(errorText(error, __('No se pudo guardar.')), {
          id: said,
          action: undefined,
          duration: undefined,
        })
        return
      }
      // every task read is done: one read shows the ones after them
      if (done && !openTasks.value.length && tasks.data?.length >= TASKS_PAGE)
        tasks.reload()
      // undone after the tasks were read again: only a read brings it back
      else if (!done && !(tasks.data || []).some((t) => t.name === task.name))
        tasks.reload()
    },
    { settle: false },
  )
}
function markDone() {
  const task = openTasks.value[0]
  if (!task) return
  const said = toast.success(__('Task done'), {
    duration: 8000,
    action: {
      label: __('Undo'),
      onClick: () => setTaskStatus(task, task.status, { said }),
    },
  })
  setTaskStatus(task, 'Done', { said })
}
function reschedule() {
  // open the real wired CRM Task modal (date/assignee/priority/reminder) for editing
  if (!nextTask.value) return
  showModal({
    name: nextTask.value.name,
    doctype: 'CRM Task',
    title: __('Task'),
    callbacks: { afterUpdate: () => tasks.reload() },
  })
}
</script>
