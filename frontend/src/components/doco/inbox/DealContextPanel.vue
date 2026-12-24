<!--
  Inbox right pane (320px): quick Acciones + doco Score, then the FULL upstream
  editable deal-field sidebar (SidePanelLayout) so no field is hidden. handoff §5.1.
-->
<template>
  <div
    class="scb flex flex-col overflow-y-auto bg-surface-base"
    :class="
      isMobile
        ? 'min-h-0 w-full flex-1'
        : 'w-[320px] flex-none border-l border-outline-gray-1'
    "
  >
    <!-- mobile: back to the conversation thread (← pops the history stack) -->
    <div
      v-if="isMobile"
      class="sticky top-0 z-10 flex flex-none items-center gap-2 border-b border-outline-gray-1 bg-surface-base px-3 py-2.5"
    >
      <button
        class="-ml-1 flex h-8 w-7 flex-none items-center justify-center text-ink-gray-6 hover:text-ink-gray-9"
        :aria-label="__('Volver a la conversación')"
        @click="mobileBack"
      >
        <LucideChevronLeft class="h-6 w-6" />
      </button>
      <span class="truncate text-[0.875rem] font-bold text-ink-gray-9">
        {{ isDeal ? __('Datos del trato') : __('Datos del cliente') }}
      </span>
    </div>

    <!-- ⚠ posible duplicado (spec 4.3, detection-only) -->
    <DuplicateBanner
      :doctype="activeDealDoctype"
      :name="activeDeal"
      @open="onOpenDuplicate"
      @merged="onMerged"
    />

    <!-- Phone: the contact on top, as WhatsApp's contact info: photo, name,
         number and the three things done from here. -->
    <div
      v-if="isMobile"
      class="flex flex-none flex-col items-center border-b border-outline-gray-1 px-4 pb-4 pt-5 text-center"
      data-testid="context-hero"
    >
      <span
        class="flex size-20 items-center justify-center rounded-full bg-surface-gray-2 text-[1.625rem] font-semibold text-ink-gray-7"
        aria-hidden="true"
      >
        {{ name ? initials(name) : '' }}
      </span>
      <h2
        class="title-face mt-3 max-w-full truncate text-[1.375rem] font-semibold leading-tight text-ink-gray-9"
      >
        {{ name }}
      </h2>
      <p v-if="row.mobile_no" class="num mt-1 text-[0.9375rem] text-ink-gray-6">
        {{ formatPhone(row.mobile_no) }}
      </p>
      <div class="mt-4 grid w-full grid-cols-3 gap-2">
        <button
          v-for="tile in heroTiles"
          :key="tile.key"
          type="button"
          class="press flex min-h-16 flex-col items-center justify-center gap-1 rounded-[14px] border border-outline-gray-2 text-[0.8125rem] text-ink-gray-8 hover:bg-surface-gray-2 disabled:opacity-50"
          :disabled="tile.disabled"
          @click="tile.run"
        >
          <component
            :is="tile.icon"
            class="size-5 text-ink-gray-7"
            aria-hidden="true"
          />
          {{ tile.label }}
        </button>
      </div>
    </div>

    <ConversationMedia
      v-if="activeDeal"
      :doctype="activeDealDoctype"
      :name="activeDeal"
    />

    <!-- Payment proofs the customer sent by chat (doco comprobantes_pago). -->
    <RecordProofs
      v-if="activeDeal"
      :doctype="activeDealDoctype"
      :name="activeDeal"
    />

    <!-- 🎓 notas de coaching (spec 7.4) — managers only; self-hides for everyone else -->
    <!-- Coaching is secondary to the worker's record and contact details. -->

    <!-- acciones -->
    <div class="flex-none border-b border-outline-gray-1 p-3.5">
      <div class="mb-2.5 flex items-center justify-between">
        <span class="text-sm font-medium text-ink-gray-7">{{
          __('Acciones')
        }}</span>
        <!-- on the 360° page → jump to the inbox conversation; in the inbox → open 360° -->
        <button
          v-if="onDeal360"
          class="text-[0.6875rem] text-ink-blue-link"
          @click="$router.push({ path: '/inbox', query: { deal: activeDeal } })"
        >
          {{ __('Abrir en Bandeja') }} →
        </button>
        <button
          v-else
          class="text-[0.6875rem] text-ink-blue-link"
          @click="
            $router.push(
              isDeal
                ? { name: 'Deal 360', params: { dealId: activeDeal } }
                : `/leads/${activeDeal}`,
            )
          "
        >
          {{ isDeal ? __('Abrir 360°') : __('Open lead') }} →
        </button>
      </div>
      <button
        v-if="!isMobile && row.mobile_no"
        type="button"
        class="press flex h-9 w-full items-center justify-center gap-2 rounded-full bg-surface-gray-2 text-sm font-medium text-ink-gray-9 hover:bg-surface-gray-3"
        @click="call"
      >
        <LucidePhone class="size-4" aria-hidden="true" />
        {{ __('Llamar') }}
      </button>

      <template v-if="isDeal">
        <PipelineSelector
          v-if="dealRes.data"
          :key="activeDeal"
          :doc="dealRes.data"
          class="mt-3"
          @change="changePipeline"
          @stages="pipelineStages = $event"
        />

        <!-- inline-editable deal controls -->
        <div class="mt-3 flex flex-col gap-2 text-[0.75rem]">
          <div class="flex items-center justify-between gap-2">
            <span class="flex-none text-ink-gray-5">{{ __('Estado') }}</span>
            <Dropdown :options="statusOpts" align="end">
              <button
                class="flex items-center gap-1 rounded-4 bg-surface-gray-2 px-2 py-1 text-[0.71875rem] font-semibold text-ink-gray-8 hover:bg-surface-gray-3"
              >
                {{ stageLabel(row.status) || '—' }} ⌄
              </button>
            </Dropdown>
          </div>
          <div class="flex items-center justify-between gap-2">
            <span class="flex-none text-ink-gray-5">{{ __('Asignado') }}</span>
            <div class="flex items-center gap-1">
              <span
                v-for="a in assignees"
                :key="a.name"
                class="group relative leading-none"
              >
                <Avatar :label="a.label" :image="a.image" size="sm" />
                <button
                  class="absolute -right-1 -top-1 flex h-3 w-3 items-center justify-center rounded-full bg-surface-red-1 text-[0.5rem] leading-none text-ink-red-8 transition-opacity focus:opacity-100 focus-visible:opacity-100"
                  :class="
                    isMobile
                      ? 'opacity-100'
                      : 'opacity-0 group-hover:opacity-100'
                  "
                  :title="__('Quitar asignado')"
                  :aria-label="__('Quitar asignado') + ' ' + a.label"
                  @click="removeAssignee(a.name)"
                >
                  ×
                </button>
              </span>
              <Dropdown :options="userOpts" align="end">
                <button
                  class="rounded-4 bg-surface-gray-2 px-1.5 py-1 text-[0.6875rem] text-ink-gray-5 hover:bg-surface-gray-3"
                  :aria-label="__('Asignar usuario')"
                >
                  +
                </button>
              </Dropdown>
            </div>
          </div>
          <div class="flex items-start justify-between gap-2">
            <span class="flex-none pt-1 text-ink-gray-5">{{
              __('Etiquetas')
            }}</span>
            <div class="flex flex-1 flex-wrap justify-end gap-1">
              <span
                v-for="t in tags"
                :key="t"
                class="inline-flex items-center gap-0.5 rounded-4 bg-surface-blue-1 px-1.5 py-px text-[0.65625rem] font-medium text-ink-blue-9"
              >
                {{ t
                }}<button
                  class="text-ink-gray-5 hover:text-ink-red-7"
                  :aria-label="__('Quitar etiqueta') + ' ' + t"
                  @click="removeTag(t)"
                >
                  ×
                </button>
              </span>
              <input
                v-if="addingTag"
                ref="tagInput"
                v-model="newTag"
                class="w-20 rounded-4 border border-outline-gray-2 bg-surface-gray-2 px-1.5 py-px text-[0.65625rem] text-ink-gray-8 focus:bg-surface-base focus:outline-none focus:ring-0"
                :placeholder="__('etiqueta')"
                @keyup.enter="addTag"
                @blur="addTag"
              />
              <button
                v-else
                class="rounded-4 bg-surface-gray-2 px-1.5 py-px text-[0.65625rem] text-ink-gray-5 hover:bg-surface-gray-3"
                :aria-label="__('Añadir etiqueta')"
                @click="startAddTag"
              >
                +
              </button>
            </div>
          </div>
        </div>

        <!-- macros rápidas: one-click status flip + open the WhatsApp template to review -->
        <div class="mt-3 border-t border-outline-gray-1 pt-2.5">
          <div class="mb-1.5 text-sm font-medium text-ink-gray-7">
            {{ __('Macros rápidas') }}
          </div>
          <div class="flex flex-col gap-1">
            <button
              class="rounded-5 px-2 py-1.5 text-left text-[0.71875rem] font-medium text-ink-green-8 hover:bg-surface-green-2"
              @click="macroListo"
            >
              → {{ __('Listo para entregar') }}
            </button>
            <button
              class="rounded-5 px-2 py-1.5 text-left text-[0.71875rem] font-medium text-ink-gray-7 hover:bg-surface-gray-2"
              @click="macroCompletado"
            >
              → {{ __('Marcar completado') }}
            </button>
            <button
              class="rounded-5 px-2 py-1.5 text-left text-[0.71875rem] font-medium text-ink-amber-9 hover:bg-surface-amber-1"
              @click="macroPago"
            >
              → {{ __('Recordatorio de pago')
              }}<span v-if="dealSummary.balance" class="text-ink-gray-5">
                · {{ dealSummary.balance }}</span
              >
            </button>
          </div>
        </div>
      </template>
    </div>

    <!-- compact contact card (name/phone/email + edit popup) -->
    <ContactCardEditable />

    <!-- «Cliente»: their deals and prospects, group, card, points, monedero,
         coupons and referral code; the register is one tap away. -->
    <ClientePanel
      v-if="activeDeal && (clientContact || !isDeal)"
      :contact="clientContact"
      :lead="isDeal ? '' : activeDeal"
      :deal="isDeal ? activeDeal : ''"
      :return-to="`/crm${route.fullPath}`"
      :return-label="__('Ventas')"
    />

    <!-- deal summary: read-only key facts of the trato -->
    <div v-if="isDeal" class="flex-none border-b border-outline-gray-1 p-3.5">
      <div class="mb-2 text-sm font-medium text-ink-gray-7">
        {{ __('Resumen del trato') }}
      </div>
      <div class="flex flex-col gap-1.5 text-[0.75rem]">
        <div class="flex items-center justify-between gap-2">
          <span class="flex-none text-ink-gray-5">{{ __('ID') }}</span>
          <span class="truncate font-mono text-ink-gray-8">{{
            dealSummary.id
          }}</span>
        </div>
        <div class="flex items-center justify-between gap-2">
          <span class="flex-none text-ink-gray-5">{{ __('Estado') }}</span>
          <span
            class="rounded-4 bg-surface-gray-2 px-1.5 py-px text-[0.65625rem] font-semibold text-ink-gray-7"
            >{{ stageLabel(dealSummary.status) || '—' }}</span
          >
        </div>
        <div
          v-if="dealSummary.device"
          class="flex items-center justify-between gap-2"
        >
          <span class="flex-none text-ink-gray-5">{{ __('Dispositivo') }}</span>
          <span class="truncate text-ink-gray-8">{{ dealSummary.device }}</span>
        </div>
        <div
          v-if="dealSummary.orders"
          class="flex items-center justify-between gap-2"
        >
          <span class="flex-none text-ink-gray-5">{{
            __('Órdenes de reparación')
          }}</span>
          <span class="font-semibold text-ink-gray-8">{{
            dealSummary.orders
          }}</span>
        </div>
        <div
          v-if="dealSummary.value"
          class="flex items-center justify-between gap-2"
        >
          <span class="flex-none text-ink-gray-5">{{ __('Valor') }}</span>
          <span
            class="font-semibold"
            :class="
              dealSummary.outlier ? 'text-ink-amber-9' : 'text-ink-gray-9'
            "
            :title="
              dealSummary.outlier
                ? __(
                    'Unusually large amount: left out of totals and averages. Check the value.',
                  )
                : undefined
            "
            >{{ dealSummary.value
            }}<span v-if="dealSummary.outlier"> ⚠</span></span
          >
        </div>
        <div
          v-if="dealSummary.weighted"
          class="flex items-center justify-between gap-2"
        >
          <span class="flex-none text-ink-gray-5">{{
            __('Pronóstico ponderado')
          }}</span>
          <span class="text-ink-gray-8">{{ dealSummary.weighted }}</span>
        </div>
        <div
          v-if="dealSummary.repairQuoted"
          class="flex items-center justify-between gap-2"
        >
          <span class="flex-none text-ink-gray-5">{{
            __('Cotizado en reparaciones')
          }}</span>
          <span class="text-ink-gray-8">{{ dealSummary.repairQuoted }}</span>
        </div>
        <div
          v-if="dealSummary.invoiced"
          class="flex items-center justify-between gap-2"
        >
          <span class="flex-none text-ink-gray-5">{{
            __('Facturado · cobrado')
          }}</span>
          <span class="text-ink-gray-8"
            >{{ dealSummary.invoiced }} · {{ dealSummary.collected }}</span
          >
        </div>
        <div
          v-if="dealSummary.source"
          class="flex items-center justify-between gap-2"
        >
          <span class="flex-none text-ink-gray-5">{{ __('Origen') }}</span>
          <span class="truncate text-ink-gray-8">{{ dealSummary.source }}</span>
        </div>
        <div class="flex items-center justify-between gap-2">
          <span class="flex-none text-ink-gray-5">{{ __('Creado') }}</span>
          <span class="text-ink-gray-8">{{ dealSummary.created }}</span>
        </div>
      </div>
    </div>

    <!-- Ventas: the shared commercial documents panel (same one as Deal 360
         Resumen and the Contactos ficha), flag-gated per tenant -->
    <DealCommercialDocs
      v-if="isDeal && salesDocsEnabled && activeDeal"
      :deal="activeDeal"
      compact
      payment-link
    />

    <!-- «No lo tenía»: the chat's asks without stock, the assistant's drafts first -->
    <InboxLostSales
      v-if="activeDeal"
      :doctype="activeDealDoctype"
      :name="activeDeal"
    />

    <!-- score (doco-specific; not in the upstream sidepanel) -->
    <div v-if="grade" class="flex-none border-b border-outline-gray-1 p-3.5">
      <div class="mb-2.5 text-sm font-medium text-ink-gray-7">
        {{ __('Score') }} · {{ name }}
      </div>
      <div
        class="flex items-center gap-2.5 rounded-[9px] border border-outline-gray-2 bg-surface-gray-2 p-2.5"
      >
        <div class="relative h-11 w-11 flex-none">
          <svg
            viewBox="0 0 44 44"
            width="44"
            height="44"
            style="transform: rotate(-90deg)"
          >
            <circle
              cx="22"
              cy="22"
              r="18"
              fill="none"
              style="stroke: var(--outline-gray-2)"
              stroke-width="4"
            />
            <circle
              cx="22"
              cy="22"
              r="18"
              fill="none"
              :stroke="gradeColor"
              stroke-width="4"
              stroke-linecap="round"
              stroke-dasharray="113.1"
              :stroke-dashoffset="dashOffset"
            />
          </svg>
          <div
            class="absolute inset-0 flex items-center justify-center text-[0.75rem] font-extrabold"
            :style="`color:${gradeColor}`"
          >
            {{ score }}
          </div>
        </div>
        <div>
          <div class="flex items-center gap-1.5">
            <span
              class="text-[1.0625rem] font-extrabold"
              :style="`color:${gradeColor}`"
              >{{ grade }}</span
            >
            <span
              class="rounded-4 px-1.5 py-px text-[0.625rem] font-semibold text-ink-green-8 bg-surface-green-2"
              >{{ gradeWord }}</span
            >
          </div>
          <div
            v-if="probability"
            class="mt-0.5 text-[0.625rem] text-ink-gray-5"
          >
            {{ probability }}% {{ __('prob. conversión') }}
          </div>
        </div>
      </div>
      <div class="mt-2.5 text-[0.6875rem]">
        <button
          type="button"
          class="text-ink-blue-link hover:underline"
          @click="$router.push('/score-rules')"
        >
          {{ __('Reglas de score') }} →
        </button>
      </div>
    </div>

    <!-- contacts (upstream SidePanelLayout only renders contacts_section via a
         parent slot, which this panel doesn't pass — render it standalone here
         and drop contacts_section from the field layout below to avoid a blank) -->
    <DealContactsSection
      v-if="activeDeal && isDeal"
      :deal="activeDeal"
      :hide-primary="true"
    />

    <details v-if="isManager()" class="border-b border-outline-gray-1">
      <summary class="cursor-pointer px-3.5 py-3 text-sm text-ink-gray-6">
        {{ __('Notas de coaching') }}
      </summary>
      <CoachingPanel :doctype="activeDealDoctype" :name="activeDeal" />
    </details>

    <!-- full editable record fields (upstream — nothing hidden), collapsed by
         default so the panel stays compact; expand for the complete field set -->
    <div
      v-if="dealSections.length"
      class="flex-none border-b border-outline-gray-1"
    >
      <button
        class="flex w-full items-center justify-between px-3.5 py-2.5 text-sm font-medium text-ink-gray-7 hover:bg-surface-gray-2"
        :aria-expanded="showAllFields"
        @click="showAllFields = !showAllFields"
      >
        {{ __('Todos los campos') }}
        <span class="text-ink-gray-5">{{ showAllFields ? '▾' : '▸' }}</span>
      </button>
      <div v-show="showAllFields">
        <SidePanelLayout
          :key="activeDealDoctype + ':' + activeDeal"
          :sections="dealSections"
          :doctype="activeDealDoctype"
          :docname="activeDeal"
          @reload="sections.reload"
        />
      </div>
    </div>

    <ArchivosRegistroPanel
      v-if="isDeal && activeDeal && archivosEnabled"
      class="m-3.5"
      doctype="CRM Deal"
      :name="activeDeal"
      :return-to="`/crm${route.fullPath}`"
      :return-label="name || activeDeal"
    />
  </div>
</template>

<script setup>
import { errorText } from '@/utils/errorText'
import PipelineSelector from '@/components/Pipeline/PipelineSelector.vue'
import { defineAsyncComponent, computed, ref, watch, nextTick } from 'vue'
import { useRoute } from 'vue-router'
import {
  createResource,
  call as frappeCall,
  toast,
  Dropdown,
  Avatar,
} from 'frappe-ui'
import { globalStore } from '@/stores/global'
import { statusesStore } from '@/stores/statuses'
import { usersStore } from '@/stores/users'
import { parseAssignees } from '@/utils'
import { guardStatusChange } from '@/utils/statusGuard'
import { repairReadyStage } from '@/utils/repairReadyStage'
import { stageLabel } from '@/utils/stageLabel'
import { displayName, personName } from '@/utils/display'
import LucideChevronLeft from '~icons/lucide/chevron-left'
import LucidePhone from '~icons/lucide/phone'
import LucideMessageCircle from '~icons/lucide/message-circle'
import LucideSearch from '~icons/lucide/search'
import { formatMoney, formatPhone } from '@/composables/crmFormat'
import { formatDay } from '@/utils/contactos'
import SidePanelLayout from '@/components/SidePanelLayout.vue'
import { ArchivosRegistroPanel } from '@/components/archivos'
import DealContactsSection from '@/components/doco/inbox/DealContactsSection.vue'
import ContactCardEditable from '@/components/doco/inbox/ContactCardEditable.vue'
import ClientePanel from '@/components/ventas/ClientePanel.vue'
import DealCommercialDocs from '@/components/ventas/DealCommercialDocs.vue'
import DuplicateBanner from '@/components/doco/inbox/DuplicateBanner.vue'
import CoachingPanel from '@/components/doco/inbox/CoachingPanel.vue'
import { shellBoot } from '@/composables/muelleShell'
import { moduleEnabled } from '@/vendor/muelle-shell/contracts'

// the sheet and its icons load on first use, not with every route that
// mounts the inbox
const ConversationMedia = defineAsyncComponent(
  () => import('@/components/doco/inbox/ConversationMedia.vue'),
)
const RecordProofs = defineAsyncComponent(
  () => import('@/components/doco/inbox/RecordProofs.vue'),
)
const InboxLostSales = defineAsyncComponent(
  () => import('@/components/doco/inbox/InboxLostSales.vue'),
)

// ⚠ duplicate banner → jump to the other open record (detect+navigate only)
// NB selectDeal arg order: (name, doctype)
function onOpenDuplicate(doctype, name) {
  selectDeal(name, doctype)
}

// merge landed: the record in view just absorbed the source's history, and the
// retired source must drop out of the queue.
function onMerged() {
  dealRes.reload()
  sections.reload()
  scheduleQueueReload()
}

import { isMobile } from '@/composables/breakpoint'
import {
  activeDeal,
  activeDealDoctype,
  activeTab,
  contactCard,
  convoTemplateOpen,
  queue,
  GRADE_COLORS,
  setStage,
  setStageSilent,
  requestStage,
  shownStage,
  dealSaved,
  dealWrites,
  tagConversation,
  mobileBack,
  openThreadSearch,
  initials,
  hasTaller,
  salesDocsEnabled,
  selectDeal,
  scheduleQueueReload,
} from '@/composables/inbox'

const { dealStatuses } = statusesStore()
// read off the store: a computed pulled out of a Pinia setup store is unwrapped once
const userStore = usersStore()
const { isManager } = userStore

const { makeCall } = globalStore()

const route = useRoute()
// On the standalone Deal 360° page (/ventas/deal/:id) the top action opens the
// inbox conversation instead of re-opening 360°.
const onDeal360 = computed(() => route.name === 'Deal 360')

const isDeal = computed(() => activeDealDoctype.value === 'CRM Deal')
const clientContact = computed(() => contactCard.data?.contact || '')
// Files on this record come from Archivos when the worker has it.
const archivosEnabled = computed(() =>
  moduleEnabled(shellBoot.value, 'archivos'),
)

// effective row: the rich inbox queue row when present; else (Deal 360° / deep link,
// deal not in the queue) a direct deal+lead fetch — same fallback as DealHeader, so
// the Score card + Llamar don't go blank/no-op on /deal/:id.
const queueRow = computed(
  () => (queue.data || []).find((r) => r.deal === activeDeal.value) || {},
)
const dealRes = createResource({ url: 'frappe.client.get_value' })
const leadRes = createResource({ url: 'frappe.client.get_value' })
watch(
  [activeDeal, hasTaller],
  () => {
    const d = activeDeal.value
    if (!d) return
    const isD = activeDealDoctype.value === 'CRM Deal'
    // repair_device / repair_orders_count are taller custom fields — requesting
    // them on a tenant without taller (mumu) is an unknown-column error, so only
    // include them when has_taller. The v-if guards hide the rows when absent.
    const dealFields = [
      'name',
      'pipeline',
      'sales_company',
      'currency',
      'modified',
      'status',
      'lead',
      'mobile_no',
      'first_name',
      'lead_name',
      'probability',
      'creation',
      'deal_value',
      'source',
      '_assign',
      '_user_tags',
    ]
    if (hasTaller.value) dealFields.push('repair_device', 'repair_orders_count')
    dealRes.submit({
      doctype: activeDealDoctype.value,
      filters: d,
      fieldname: JSON.stringify(
        isD
          ? dealFields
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
  () => dealRes.data?.lead,
  (lead) =>
    lead &&
    leadRes.submit({
      doctype: 'CRM Lead',
      filters: lead,
      fieldname: JSON.stringify([
        'lead_score',
        'score_grade',
        'lead_name',
        'mobile_no',
      ]),
    }),
)
const row = computed(() => {
  const d = dealRes.data || {}
  const l = leadRes.data || {}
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
      }
  // a stage picked and not answered yet shows over what was read
  const status = shownStage(
    activeDealDoctype.value,
    activeDeal.value,
    base.status,
  )
  return status === base.status ? base : { ...base, status }
})
// A stage write answered: the pane takes its fields (the stage, the deal's new
// «modified» for the next pipeline change) instead of reading the deal again.
watch(dealSaved, (saved) => {
  const data = dealRes.data
  if (
    !saved ||
    !data ||
    saved.name !== activeDeal.value ||
    saved.doctype !== activeDealDoctype.value
  )
    return
  const patch = {}
  for (const [field, value] of Object.entries(saved.doc))
    if (field in data) patch[field] = value
  dealRes.setData({ ...data, ...patch })
  // «Cambiar SIN avisar» answers without the deal's «modified»
  if ('modified' in data && !saved.doc.modified) dealRes.reload()
})
const name = computed(() => row.value.contact_name || row.value.mobile_no || '')
const grade = computed(() => row.value.score_grade)
const score = computed(() => row.value.lead_score ?? 0)
const gradeColor = computed(() => GRADE_COLORS[grade.value]?.[0] || '#9aa2ae')
const gradeWord = computed(
  () =>
    ({ A: __('Top tier'), B: __('Bueno'), C: __('Medio'), D: __('Bajo') })[
      grade.value
    ] || '',
)
const dashOffset = computed(
  () => (113.1 * (100 - Math.min(100, Number(score.value) || 0))) / 100,
)

// upstream side-panel field layout (all record fields, editable), per doctype
const sections = createResource({
  url: 'crm.fcrm.doctype.crm_fields_layout.crm_fields_layout.get_sidepanel_sections',
  auto: false,
})
watch(activeDealDoctype, (dt) => dt && sections.submit({ doctype: dt }), {
  immediate: true,
})
// contacts_section is rendered by DealContactsSection above (SidePanelLayout would
// show it blank here), so drop it from the field layout to avoid an empty section.
const dealSections = computed(() =>
  (sections.data || []).filter((s) => s.name !== 'contacts_section'),
)

// conversion probability for the Score card (from the deal fetch above)
const probability = computed(() => dealRes.data?.probability)

const showAllFields = ref(false)

// «Valor» is the metric contract's value for this deal (expected amount, or the
// recorded amount once won) — the same number as the list, board and totals.
// The Repair Orders' own quotes show beside it when they differ. Reuses the same
// taller endpoint the Reparación tab uses; on a tenant without taller it errors
// silently and that line is omitted.
const dealAmounts = createResource({
  url: 'crm.pipeline.api.get_deal_amounts',
  onError: () => {},
})
watch(
  [activeDeal, isDeal],
  () => {
    const d = activeDeal.value
    if (d && isDeal.value) dealAmounts.submit({ names: [d] })
    else dealAmounts.data = null
  },
  { immediate: true },
)
const contractAmounts = computed(
  () => dealAmounts.data?.deals?.[activeDeal.value] || null,
)
const repairOrders = createResource({
  url: 'taller.repair.repair_orders.get_deal_repair_orders',
  onError: () => {},
})
watch(
  [activeDeal, hasTaller],
  () => {
    const d = activeDeal.value
    if (d && isDeal.value && hasTaller.value)
      repairOrders.submit({ deal_name: d })
    else repairOrders.data = null
  },
  { immediate: true },
)
const repairQuoted = computed(
  () =>
    (repairOrders.data || []).reduce(
      (s, ro) => s + (Number(ro.quote_amount) || Number(ro.billing_total) || 0),
      0,
    ) || null,
)
// outstanding saldo (what the customer still owes) — for the payment-reminder macro
const dealBalance = computed(
  () =>
    (repairOrders.data || []).reduce(
      (s, ro) => s + (Number(ro.balance_due) || 0),
      0,
    ) || null,
)

// The shell's day and money (es-MX, the shop's currency), as in the header
// and Resumen: the browser's own locale wrote «11/13/2026» and «MX$1,800».
function fmtDate(ts) {
  return ts ? formatDay(ts) : '—'
}
function money(v, currency) {
  const n = Number(v)
  return n ? formatMoney(n, currency) : null
}
function contractSummary(amounts, quoted) {
  const currency = amounts?.currency
  // a flagged outlier still shows its own amount here, marked
  const own = amounts?.outlier ? amounts.size : amounts?.commercial_value
  const value = money(own, currency)
  const repair = money(quoted, currency)
  const invoiced = money(amounts?.invoiced_value, currency)
  return {
    value,
    outlier: !!amounts?.outlier,
    weighted: amounts?.open ? money(amounts.weighted_forecast, currency) : null,
    // the repair quotes as their own line only when they say something else
    repairQuoted: repair && Number(quoted) !== Number(own || 0) ? repair : null,
    invoiced,
    collected: invoiced
      ? money(amounts.collected_value, currency) || money0(currency)
      : null,
  }
}
function money0(currency) {
  return formatMoney(0, currency)
}
const dealSummary = computed(() => {
  const m = dealRes.data || {}
  return {
    id: activeDeal.value,
    status: row.value.status,
    device: m.repair_device || row.value.device,
    orders: m.repair_orders_count,
    ...contractSummary(contractAmounts.value, repairQuoted.value),
    balance: money(dealBalance.value),
    source: m.source,
    created: fmtDate(m.creation),
  }
})

function call() {
  if (row.value.mobile_no) makeCall(row.value.mobile_no)
}
// Mensaje and Buscar return to the chat through history, so back from the
// chat still goes to the list.
const heroTiles = computed(() => [
  {
    key: 'call',
    label: __('Llamar'),
    icon: LucidePhone,
    disabled: !row.value.mobile_no,
    run: call,
  },
  {
    // back to the thread on its conversation, not on whichever tab was open
    key: 'chat',
    label: __('Mensaje'),
    icon: LucideMessageCircle,
    run: () => {
      activeTab.value = 'conversation'
      mobileBack()
    },
  },
  {
    key: 'search',
    label: __('Buscar'),
    icon: LucideSearch,
    run: () => {
      mobileBack()
      openThreadSearch()
    },
  },
])

const pipelineStages = ref([])
async function changePipeline(values) {
  try {
    await frappeCall('crm.pipeline.api.change_deal_pipeline', {
      name: activeDeal.value,
      values,
      modified: dealRes.data.modified,
    })
    await dealRes.reload()
    scheduleQueueReload()
  } catch (error) {
    toast.error(errorText(error, __('That did not go through. Try again.')))
  }
}
const statusOpts = computed(() =>
  (dealRes.data?.pipeline
    ? pipelineStages.value.filter((stage) => !stage.archived)
    : dealStatuses.data || []
  )
    .filter((s) => !Number(s.hidden || 0))
    .map((s) => ({
      label: stageLabel(s.name),
      onClick: () => changeStatus(s.name, s.type),
    })),
)
// The chip shows the new stage at the tap; the write follows on the deal's queue and
// its answer patches the pane (no read after it). `said`: a toast a refusal replaces.
function changeStatus(status, type, { said } = {}) {
  if (!activeDeal.value || status === row.value.status) return
  const from = row.value.status
  // A Lost-type status needs a reason captured first (validate_lost_reason on Deal AND
  // Lead); requestStage opens the prompt and commitLostStage writes status + reason together.
  if (type === 'Lost') {
    requestStage(status, type, { from })
    return
  }
  // Completado/Entregado auto-send WhatsApp — explicit confirm first (statusGuard),
  // with the silent escape for stale orders. Resolves 'changed'/'silent'/false so
  // macros can skip their success toast on cancel.
  return guardStatusChange(status, () => setStage(status, { from, said }), {
    onSilent: () => setStageSilent(status, { from, said }),
  })
}

const assignees = computed(() => {
  try {
    return parseAssignees(JSON.parse(dealRes.data?._assign || '[]'))
  } catch {
    return []
  }
})
const userOpts = computed(() =>
  (userStore.crmUsers || [])
    .filter((u) => !assignees.value.some((a) => a.name === u.name))
    .map((u) => ({
      // a teammate without a full name reads as a name, never a login
      label: displayName(u, 'User', { fallback: personName(u.name) }),
      onClick: () => assignUser(u.name),
    })),
)
// Assignees and etiquetas change on screen at the tap; the writes run in order on the
// deal's queue, and a refusal puts that one change back with the reason.
function assignedNames() {
  try {
    return JSON.parse(dealRes.data?._assign || '[]')
  } catch {
    return []
  }
}
// `deal` is the conversation the change belongs to: the pane may show another by then
function patchDeal(deal, field, value) {
  if (dealRes.data && deal === activeDeal.value)
    dealRes.setData({ ...dealRes.data, [field]: value })
}
function setAssigned(deal, change) {
  if (dealRes.data && deal === activeDeal.value)
    patchDeal(deal, '_assign', JSON.stringify(change(assignedNames())))
}
const withUser = (user) => (list) =>
  list.includes(user) ? list : [...list, user]
const withoutUser = (user) => (list) => list.filter((u) => u !== user)

function assignUser(user) {
  if (!dealRes.data || assignees.value.some((a) => a.name === user)) return
  const doctype = activeDealDoctype.value
  const deal = activeDeal.value
  setAssigned(deal, withUser(user))
  const writes = dealWrites(doctype, deal)
  writes.run(
    async () => {
      let out
      try {
        out = await frappeCall('frappe.desk.form.assign_to.add', {
          doctype,
          name: deal,
          assign_to: [user],
        })
      } catch (error) {
        setAssigned(deal, withoutUser(user))
        toast.error(errorText(error, __('Could not assign.')))
        return
      }
      // the answer lists who is assigned now (at most five), unless more is on its way
      if (Array.isArray(out) && out.length < 5 && writes.queued <= 1)
        setAssigned(deal, () => out.map((a) => a.owner))
    },
    { settle: false },
  )
}
function removeAssignee(user) {
  const doctype = activeDealDoctype.value
  const deal = activeDeal.value
  setAssigned(deal, withoutUser(user))
  dealWrites(doctype, deal).run(
    async () => {
      try {
        await frappeCall('crm.api.doc.remove_assignments', {
          doctype,
          name: deal,
          assignees: JSON.stringify([user]),
        })
      } catch (error) {
        setAssigned(deal, withUser(user))
        toast.error(errorText(error, __('Could not remove.')))
      }
    },
    { settle: false },
  )
}

const tags = computed(() =>
  (dealRes.data?._user_tags || '')
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean),
)
const addingTag = ref(false)
const newTag = ref('')
const tagInput = ref(null)
function startAddTag() {
  addingTag.value = true
  nextTick(() => tagInput.value?.focus())
}
function setTags(deal, change) {
  patchDeal(deal, '_user_tags', change(tags.value).join(','))
}
const withTag = (tag) => (list) => (list.includes(tag) ? list : [...list, tag])
const withoutTag = (tag) => (list) => list.filter((t) => t !== tag)
// the shared etiqueta action (the header's dialog uses it too)
async function addTag() {
  // as the server keeps it
  const t = newTag.value.trim().slice(0, 60)
  newTag.value = ''
  addingTag.value = false
  if (!t || !dealRes.data || tags.value.includes(t)) return
  const deal = activeDeal.value
  setTags(deal, withTag(t))
  if (!(await tagConversation(activeDealDoctype.value, deal, t)))
    setTags(deal, withoutTag(t))
}
async function removeTag(t) {
  const deal = activeDeal.value
  setTags(deal, withoutTag(t))
  if (
    !(await tagConversation(activeDealDoctype.value, deal, t, { add: false }))
  )
    setTags(deal, withTag(t))
}

function openTemplate() {
  activeTab.value = 'conversation'
  nextTick(() => {
    convoTemplateOpen.value = true
  })
}
// The macros answer at the tap (after the guard's confirm): the template review opens
// while the stage write follows; a refusal replaces the toast with the reason.
async function macroListo() {
  const ready = repairReadyStage(dealStatuses.data || [])
  if (!ready) {
    toast.error(
      __(
        'Configura una etapa visible de reparación lista antes de usar esta acción.',
      ),
    )
    return
  }
  let said
  const changed = await changeStatus(ready.name, ready.type, {
    said: () => said,
  })
  if (changed === false) return
  openTemplate()
  said = toast.success(
    __('Estado actualizado: {0}. Revisa y envía la plantilla.', [
      stageLabel(ready.name),
    ]),
  )
}
async function macroCompletado() {
  let said
  const confirmed = await changeStatus('Completado', undefined, {
    said: () => said,
  })
  if (confirmed === false) return // user cancelled the WhatsApp-send guard
  said = toast.success(__('Trato marcado como completado.'))
}
function macroPago() {
  openTemplate()
  toast.info(__('Elige la plantilla de recordatorio de pago.'))
}
</script>
