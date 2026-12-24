<!--
  Deal workspace center (header + tab strip + Conversación/Actividad/Reparación) —
  shared by the Inbox (§5.1) and the standalone Deal 360° page (§5.4). Reads the
  selected deal from the inbox composable (activeDeal/activeTab).
-->
<template>
  <div class="flex min-h-0 min-w-0 flex-1 flex-col">
    <template v-if="activeDeal">
      <!-- header + tabs are flex-none atop a min-h-0 column, so they stay pinned
           while only the message area (FadedScrollableDiv) scrolls internally. -->
      <DealHeader :key="activeDealDoctype + activeDeal" />
      <!-- 👥 collision strip (spec 2.4): who else is in this conversation NOW -->
      <div
        v-if="activePresence.length"
        class="flex flex-none flex-wrap items-center gap-x-3 gap-y-1 border-b border-outline-gray-1 bg-surface-blue-1 px-4 py-1.5 text-[0.71875rem] font-medium text-ink-blue-9"
        role="status"
      >
        <span
          v-for="p in activePresence"
          :key="p.user"
          class="inline-flex items-center gap-1"
        >
          {{ p.state === 'typing' ? '✍️' : '👁' }}
          <b>{{ p.full_name || p.user }}</b>
          {{
            p.state === 'typing'
              ? __('está escribiendo…')
              : __('está viendo esta conversación')
          }}
        </span>
      </div>
      <LostStagePrompt />

      <!-- Phone: the tabs share the width (no sideways scroll that hid
           «Reparación», Marco 2026-10-28) and use short labels. The underline
           slides to the picked tab. -->
      <div
        class="relative flex h-11 flex-none items-center border-b border-outline-gray-1"
      >
        <div
          ref="tabListEl"
          role="tablist"
          class="relative flex h-11 min-w-0 flex-1 items-center text-[0.8125rem] max-sm:px-1 sm:gap-0.5 sm:overflow-x-auto sm:px-3 large-text:overflow-x-auto"
        >
          <button
            v-for="t in visibleTabs"
            :key="t.key"
            :ref="(el) => (tabEls[t.key] = el)"
            role="tab"
            :aria-selected="activeTab === t.key"
            :aria-label="t.label"
            class="press flex h-11 items-center justify-center whitespace-nowrap px-[11px] transition-colors duration-150 max-sm:min-w-0 max-sm:flex-1 max-sm:px-1 max-sm:text-[0.78125rem] sm:flex-none large-text:!min-w-fit large-text:!flex-none large-text:!px-3"
            :class="
              activeTab === t.key
                ? 'font-semibold text-ink-gray-9'
                : 'text-ink-gray-5'
            "
            @click="activeTab = t.key"
          >
            <span class="truncate whitespace-nowrap sm:hidden">{{
              t.short || t.label
            }}</span>
            <span class="max-sm:hidden">{{ t.label }}</span>
          </button>
          <span
            class="pointer-events-none absolute bottom-0 left-0 h-0.5 rounded-full bg-[var(--muelle-accent)] transition-[transform,width] duration-200 ease-out motion-reduce:transition-none"
            :style="indicator"
            aria-hidden="true"
          />
        </div>
        <!-- The chat's own tools at the end of the tabs, so the thread starts under
             one line. Their cards open over the thread's top: the messages never
             move. What Muelle does with the chat is behind the field's star. -->
        <div
          v-if="kept.conversation"
          v-show="activeTab === 'conversation'"
          class="flex flex-none items-center sm:pr-2"
          data-testid="convo-tools"
        >
          <!-- AI summary of the thread (P2 S3 / spec 5.2); hides itself when AI is off -->
          <ThreadSummary ref="threadSummary" bare />
          <!-- the customer writes in another language: «Traducir» (S46) -->
          <ThreadTranslate ref="threadTranslate" />
          <!-- Pregúntale a Muelle about this customer (S46) -->
          <ThreadAssistant ref="threadAssistant" />
          <template v-if="!isMobile">
            <button
              v-if="linkedConversation && !linked"
              type="button"
              class="chat-door press"
              :title="__('Quién atiende el chat')"
              :aria-label="__('Quién atiende el chat')"
              @click="dealConversations?.show()"
            >
              <span class="lucide-user-round-cog size-4.5" aria-hidden="true" />
            </button>
            <button
              v-if="canSendTemplate"
              type="button"
              class="chat-door press"
              :title="__('Enviar plantilla de WhatsApp')"
              :aria-label="__('Enviar plantilla de WhatsApp')"
              data-testid="convo-template"
              @click="convoTemplateOpen = true"
            >
              <span
                class="lucide-layout-template size-4.5"
                aria-hidden="true"
              />
            </button>
            <button
              type="button"
              class="chat-door press"
              :title="__('Buscar en la conversación')"
              :aria-label="__('Buscar en la conversación')"
              @click="threadSearch?.toggle()"
            >
              <LucideSearch class="size-4.5" aria-hidden="true" />
            </button>
          </template>
        </div>
      </div>

      <!-- Each tab stays mounted once opened for this record, so going back to it
           shows it at once and refreshes it quietly instead of loading it again. -->
      <DealOverview
        v-if="kept.overview && activeDealDoctype === 'CRM Deal'"
        v-show="activeTab === 'overview'"
        :key="activeDeal"
        ref="overviewPane"
        :name="activeDeal"
        @navigate="activeTab = $event"
      />
      <div
        v-if="kept.conversation"
        v-show="activeTab === 'conversation'"
        class="flex min-h-0 flex-1 flex-col"
        data-testid="pane-conversation"
      >
        <!-- A line of its own only while there is something to press in it: the
             record's native conversations and the intent chip. -->
        <div
          v-show="linked || intent"
          class="flex flex-none flex-wrap items-center gap-x-2 gap-y-1 border-b border-outline-gray-1 px-3 py-1 sm:px-4"
          data-testid="convo-bar"
        >
          <!-- the record's native conversation threads; hidden when none -->
          <DealConversations
            ref="dealConversations"
            :key="activeDealDoctype + activeDeal"
            compact
            :doctype="activeDealDoctype"
            :name="activeDeal"
            @shown="onLinked"
          />
          <!-- 💡 intent → one action chip (P2 S10 / spec 5.3); hides itself when AI
               is off or unsure. Chips NEVER send / NEVER auto-charge. -->
          <IntentChips
            :doctype="activeDealDoctype"
            :name="activeDeal"
            @shown="intent = $event"
            @catalogo="onIntentCatalogo"
            @cobrar="onIntentCobrar"
            @factura="onIntentFactura"
            @taller="onIntentTaller"
          />
        </div>

        <!-- Conversación = the real WhatsApp (WhatsAppArea + WhatsAppBox): private notes,
             templates, quick replies, catálogo, attachments and voice notes. The doco
             WhatsAppArea adds a sticky contact header (avatar+name+phone); hide it here
             since DealHeader already identifies the contact (avoids the duplicate). -->
        <div
          ref="convoRef"
          class="doco-convo relative flex min-h-0 flex-1 flex-col"
        >
          <!-- 🔎 búsqueda en el hilo (spec 2.7) — over the LOADED messages -->
          <ThreadSearch ref="threadSearch" :container="convoRef" />
          <Activities
            :key="'wa-' + activeDealDoctype + activeDeal"
            ref="convoActivities"
            v-model:showWhatsappTemplates="convoTemplateOpen"
            :doctype="activeDealDoctype"
            :docname="activeDeal"
            :tabs="convoTabs"
          />
          <!-- jump-to-latest: shows when scrolled up from the tail; floats just above
               the composer (bottom offset = live composer height) -->
          <button
            v-show="showJump"
            :style="{ bottom: jumpBottom + 'px' }"
            class="chat-look press absolute right-3 z-10 flex size-10 items-center justify-center rounded-full !bg-[var(--chat-chip)] !text-[var(--chat-meta)] shadow-md"
            :aria-label="__('Ir al último mensaje')"
            :title="__('Ir al último mensaje')"
            @click="jumpToBottom"
          >
            <span class="lucide-chevrons-down size-5" aria-hidden="true" />
          </button>
        </div>
      </div>

      <!-- Actividad = full upstream Activities (timeline/emails/comments/calls/tasks/notes) -->
      <div
        v-if="kept.activity"
        v-show="activeTab === 'activity'"
        class="flex min-h-0 flex-1 flex-col"
        data-testid="pane-activity"
      >
        <Tabs
          v-model="activityTabIndex"
          as="div"
          :tabs="dealTabs"
          class="flex flex-1 flex-col overflow-hidden [&_[role='tablist']]:min-h-10.5 [&_[role='tablist']]:gap-6 [&_[role='tablist']]:px-4 [&>[role='tabpanel']:not([hidden])]:flex [&>[role='tabpanel']:not([hidden])]:grow [&>[data-slot=tab-panel]]:min-h-0 [&>[data-slot=tab-panel]]:flex-col [&>[data-slot=tab-panel]]:overflow-auto"
        >
          <template #tab-panel>
            <Activities
              :key="activeDeal"
              ref="timelineActivities"
              v-model:tabIndex="activityTabIndex"
              :doctype="activeDealDoctype"
              :docname="activeDeal"
              :tabs="dealTabs"
            />
          </template>
        </Tabs>
      </div>

      <!-- Persistent ERP item lines and chronological sales documents. -->
      <div
        v-if="kept.items"
        v-show="activeTab === 'items'"
        class="flex min-h-0 flex-1 flex-col"
      >
        <ItemWorkspace
          :key="activeDealDoctype + activeDeal"
          ref="itemsPane"
          :deal="activeDeal"
          :doctype="activeDealDoctype"
          :enabled="salesDocsEnabled"
          :has-taller="hasTaller"
          @catalog="onIntentCatalogo"
          @documents="activeTab = 'overview'"
        />
      </div>

      <div
        v-if="kept.repair && hasTaller"
        v-show="activeTab === 'repair'"
        class="scb flex-1 overflow-y-auto p-3 sm:p-5"
      >
        <RepairOrdersSection ref="repairPane" :docname="activeDeal" chat />
      </div>
    </template>

    <div
      v-else
      class="flex flex-1 flex-col items-center justify-center gap-2 text-ink-gray-4"
    >
      <LucideMessagesSquare class="h-9 w-9" />
      <div class="text-sm-medium text-ink-gray-6">
        {{ __('Selecciona una conversación') }}
      </div>
      <div class="text-xs text-ink-gray-5">
        {{ __('Elige un equipo de la bandeja para ver el hilo') }}
      </div>
    </div>
  </div>
</template>

<script setup>
import {
  ref,
  reactive,
  computed,
  watch,
  watchEffect,
  nextTick,
  onMounted,
  onBeforeUnmount,
  defineAsyncComponent,
} from 'vue'
import { Tabs } from 'frappe-ui'
import { indexTabs } from '@/utils/tabs'
import { holdForThread } from '@/utils/threadGate'
import { whenIdle } from '@/utils/idleWarm'
import { constrainedLine } from '@/utils/prefetch'
import { isMobile } from '@/composables/breakpoint'
import LucideMessagesSquare from '~icons/lucide/messages-square'
import LucideSearch from '~icons/lucide/search'
import ActivityIcon from '@/components/Icons/ActivityIcon.vue'
import EmailIcon from '@/components/Icons/EmailIcon.vue'
import CommentIcon from '@/components/Icons/CommentIcon.vue'
import PhoneIcon from '@/components/Icons/PhoneIcon.vue'
import TaskIcon from '@/components/Icons/TaskIcon.vue'
import NoteIcon from '@/components/Icons/NoteIcon.vue'
import WhatsAppIcon from '@/components/Icons/WhatsAppIcon.vue'
import {
  activeDeal,
  activeDealDoctype,
  activeTab,
  convoTemplateOpen,
  hasTaller,
  activePresence,
  openCatalog,
  setComposerDraft,
  pulseSalesDocs,
  salesDocsEnabled,
  threadSearchRequest,
  threadToolRequest,
  threadTools,
  linkedConversation,
} from '@/composables/inbox'

// Everything below renders only for an open conversation; the inbox list and
// its «Selecciona una conversación» state load without it, and the timeline
// (composer, editor, every activity kind) likewise.
const ItemWorkspace = defineAsyncComponent(
  () => import('@/components/doco/inbox/ItemWorkspace.vue'),
)
const DealHeader = defineAsyncComponent(
  () => import('@/components/doco/inbox/DealHeader.vue'),
)
const LostStagePrompt = defineAsyncComponent(
  () => import('@/components/doco/inbox/LostStagePrompt.vue'),
)
const DealOverview = defineAsyncComponent(
  () => import('@/components/doco/inbox/DealOverview.vue'),
)
const ThreadTranslate = defineAsyncComponent(
  () => import('@/components/doco/inbox/ThreadTranslate.vue'),
)
const ThreadAssistant = defineAsyncComponent(
  () => import('@/components/doco/inbox/ThreadAssistant.vue'),
)
const ThreadSummary = defineAsyncComponent(
  () => import('@/components/doco/inbox/ThreadSummary.vue'),
)
const IntentChips = defineAsyncComponent(
  () => import('@/components/doco/inbox/IntentChips.vue'),
)
const ThreadSearch = defineAsyncComponent(
  () => import('@/components/doco/inbox/ThreadSearch.vue'),
)
const DealConversations = defineAsyncComponent(
  () => import('@/components/doco/inbox/DealConversations.vue'),
)
const RepairOrdersSection = defineAsyncComponent(
  () => import('@/components/doco/RepairOrdersSection.vue'),
)
const Activities = defineAsyncComponent(
  () => import('@/components/Activities/Activities.vue'),
)

const activityTabIndex = ref(0)

// Panes kept mounted for the open record (see the template). A new record
// starts with only the tab on screen, so nothing hidden loads for it; opening
// its conversation holds the extras around it until its messages are in
// (utils/threadGate).
const kept = reactive({
  overview: false,
  conversation: false,
  activity: false,
  items: false,
  repair: false,
})
watch(
  activeDeal,
  () => {
    for (const tab in kept) kept[tab] = false
    warmed.conversation = false
  },
  { flush: 'sync' },
)
// Keeps the tab the record settles on, before the render. selectDeal and the
// deal page set the record and then the tab more than once in one tick, and a
// tab passed on the way must not mount its pane. It is an effect because a
// record picked again in one tick (null, then the same name) changes no value
// but clears `kept` above.
watchEffect(() => {
  const tab = activeTab.value
  if (!activeDeal.value || !(tab in kept) || kept[tab]) return
  if (tab === 'conversation') holdForThread()
  kept[tab] = true
})
// Back on a kept tab of the same record: it shows as it was and refreshes
// quietly (what changed elsewhere, such as a comment or a stage, comes in).
const overviewPane = ref(null),
  convoActivities = ref(null),
  timelineActivities = ref(null),
  itemsPane = ref(null),
  repairPane = ref(null)
// «Plantilla» in the bar follows Activities: a WhatsApp API thread, not Messenger.
const canSendTemplate = computed(() => !!convoActivities.value?.canSendTemplate)
const panes = {
  overview: overviewPane,
  conversation: convoActivities,
  activity: timelineActivities,
  items: itemsPane,
  repair: repairPane,
}
// A pane mounted behind another tab (the warm conversation below) has fresh
// data when first shown: it only needs to show its newest message.
const warmed = reactive({ conversation: false })
watch(activeTab, (tab, before) => {
  if (tab === before) return
  const pane = panes[tab]?.value
  if (!pane) return
  if (warmed[tab]) {
    warmed[tab] = false
    nextTick(() => pane.toLatest?.())
  } else pane.refresh?.()
})

// Desktop opens a deal on Resumen. Once it has been open a moment, its
// conversation mounts behind it in idle time, so «Conversación» shows at once
// instead of loading its code and messages on the click. Phones open on the
// chat already.
const WARM_AFTER_MS = 1200
let warmTimer = null
watch(
  [activeDeal, activeTab],
  ([deal, tab]) => {
    clearTimeout(warmTimer)
    if (!deal || tab === 'conversation' || kept.conversation) return
    if (isMobile.value || constrainedLine()) return
    warmTimer = setTimeout(
      () =>
        whenIdle(() => {
          if (activeDeal.value !== deal || kept.conversation) return
          if (activeTab.value === 'conversation') return
          holdForThread()
          warmed.conversation = true
          kept.conversation = true
        }),
      WARM_AFTER_MS,
    )
  },
  { immediate: true },
)
onBeforeUnmount(() => clearTimeout(warmTimer))
const threadSearch = ref(null)
// the ⋮ menu's «Buscar»: the search bar mounts with the conversation tab, so
// the request waits for it
let searchPending = false
function showRequestedSearch() {
  if (!searchPending || !threadSearch.value?.show) return
  searchPending = false
  threadSearch.value.show()
}
// What the bar over the thread holds now, told by each piece.
// The record's only conversation is a button beside the tabs (a line of the header's
// ⋮ on a phone); two or more take the bar.
const linked = ref(false)
const intent = ref(false)
const dealConversations = ref(null)
function onLinked(count) {
  linkedConversation.value = count > 0
  linked.value = count > 1
}
watch([activeDeal, activeDealDoctype], () => {
  onLinked(0)
  intent.value = false
})
// The chat's star and the header's ⋮ open its tools (composables/inbox).
const threadSummary = ref(null)
const threadTranslate = ref(null)
const threadAssistant = ref(null)
// The field's one star lists what Muelle can do here, each by what it does.
watchEffect(() => {
  const translate = threadTranslate.value?.label
  threadTools.value = [
    threadSummary.value?.available && {
      key: 'resumir',
      label: __('Resumir el chat'),
      icon: 'lucide-align-left',
    },
    translate && {
      key: 'traducir',
      label: __('Traducir del {0}', [translate]),
      icon: 'lucide-languages',
    },
    ...(threadAssistant.value?.asks || []).map((a) => ({
      key: `pedir:${a.key}`,
      label: a.label,
      icon: a.icon,
      does: true,
    })),
  ].filter(Boolean)
})
onBeforeUnmount(() => (threadTools.value = []))
watch(threadToolRequest, (asked) => {
  if (!asked) return
  threadToolRequest.value = ''
  if (asked.startsWith('pedir:'))
    return threadAssistant.value?.ask?.(asked.slice(6))
  const tool = {
    resumir: threadSummary,
    traducir: threadTranslate,
    conversacion: dealConversations,
  }[asked]
  // the tools mount with the conversation's tab
  nextTick(() => tool?.value?.show?.())
})
watch(threadSearchRequest, () => {
  searchPending = true
  nextTick(showRequestedSearch)
})
watch(threadSearch, showRequestedSearch)

// ── P2 S10: intent chip → existing surface (chips never send / never auto-charge) ──
function onIntentCatalogo() {
  // 🏷 precio → catálogo picker on this conversation; `to` omitted — send_items
  // resolves the recipient from the reference (verified path in the S10 report).
  openCatalog({
    reference_doctype: activeDealDoctype.value,
    reference_name: activeDeal.value,
    channel: 'whatsapp',
  })
}
function onIntentCobrar() {
  // 💳 pago → reveal + pulse 💰 Documentos (on desktop the panel is already visible,
  // so the pulse/scroll is the visible response) — the charge stays a human tap.
  pulseSalesDocs()
}
function onIntentFactura() {
  // 🧾 factura → prefill the composer asking for fiscal data; operator edits + sends.
  setComposerDraft({
    text: 'Con gusto le facturamos 🧾. ¿Me comparte sus datos fiscales? RFC, razón social, uso de CFDI y el correo para enviarle la factura.',
    canned: 'factura',
  })
}
function onIntentTaller() {
  // 🔧 cotizar_reparacion → jump to Reparación (taller tenants only).
  if (hasTaller.value) activeTab.value = 'repair'
}

// The conversation's message list (Activities' FadedScrollableDiv, the only
// .overflow-y-auto inside .doco-convo) scrolls internally. Watch its scroll
// position; show a button when the user has scrolled up from the tail, and offset
// it above the composer (its height is dynamic — quick-replies wrap, input grows).
const convoRef = ref(null)
const showJump = ref(false)
const jumpBottom = ref(88)
let scrollEl = null

// Whether the reader is at the newest messages; measured on scroll, BEFORE a
// resize, because a shrinking list (keyboard, a growing composer, the reply
// bar) moves the tail out of view by exactly the height it lost.
let atTail = true
let lastTop = 0
let resizeObserver = null
function onScroll() {
  if (!scrollEl) return
  const composer = scrollEl.nextElementSibling // Activities' composer wrapper <div>
  jumpBottom.value = (composer?.offsetHeight || 76) + 12
  const distFromBottom =
    scrollEl.scrollHeight - scrollEl.scrollTop - scrollEl.clientHeight
  showJump.value = distFromBottom > 240
  // only a scroll up leaves the tail: a photo that loaded meanwhile moved it away
  if (distFromBottom < 120) atTail = true
  else if (scrollEl.scrollTop < lastTop) atTail = false
  lastTop = scrollEl.scrollTop
}
function onListResize() {
  if (scrollEl && atTail) scrollEl.scrollTop = scrollEl.scrollHeight
}
function jumpToBottom() {
  scrollEl?.scrollTo({ top: scrollEl.scrollHeight, behavior: 'smooth' })
}
function detachScroll() {
  if (scrollEl) scrollEl.removeEventListener('scroll', onScroll)
  resizeObserver?.disconnect()
  resizeObserver = null
  atTail = true
  lastTop = 0
  scrollEl = null
  showJump.value = false
}
function bindScroll() {
  detachScroll()
  if (activeTab.value !== 'conversation' || !activeDeal.value) return
  nextTick(() => {
    scrollEl = convoRef.value?.querySelector('.overflow-y-auto') || null
    if (!scrollEl) return
    scrollEl.addEventListener('scroll', onScroll, { passive: true })
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(onListResize)
      resizeObserver.observe(scrollEl)
      // a photo that loads makes the thread taller, not the list
      if (scrollEl.firstElementChild)
        resizeObserver.observe(scrollEl.firstElementChild)
    }
    setTimeout(onScroll, 400) // after the thread renders + auto-scrolls to bottom
  })
}
watch([activeDeal, activeTab], bindScroll)
onMounted(bindScroll)
onBeforeUnmount(detachScroll)

// When the on-screen keyboard opens the list loses ~40% of its height; a reader
// at the newest messages stays there (onListResize), so the composer never
// covers what they were answering.

const tabs = [
  { key: 'overview', label: __('Resumen') },
  { key: 'conversation', label: __('Conversación'), short: __('Chat') },
  { key: 'activity', label: __('Actividad') },
  { key: 'items', label: __('Artículos') },
  { key: 'repair', label: __('Reparación') },
]
// Reparación is a deal-only concept (repair orders) AND requires taller — hidden
// for leads and on tenants without reparaciones (e.g. mumu).
const visibleTabs = computed(() => {
  let t =
    activeDealDoctype.value === 'CRM Deal'
      ? tabs
      : tabs.filter((x) => !['repair', 'overview'].includes(x.key))
  if (!hasTaller.value) t = t.filter((x) => x.key !== 'repair')
  return t
})
// The sliding underline: measured from the picked tab, re-measured when the
// tab set or the strip's width changes.
const tabListEl = ref(null)
const tabEls = {}
const indicator = ref({ width: '0px' })
function placeIndicator() {
  const el = tabEls[activeTab.value]
  if (!el) return (indicator.value = { width: '0px' })
  const inset = window.matchMedia?.('(max-width: 639px)').matches ? 10 : 6
  indicator.value = {
    width: `${Math.max(el.offsetWidth - inset * 2, 12)}px`,
    transform: `translateX(${el.offsetLeft + inset}px)`,
  }
}
watch([activeTab, visibleTabs, activeDeal], () => nextTick(placeIndicator), {
  immediate: true,
})
const tabResize =
  typeof ResizeObserver === 'undefined'
    ? null
    : new ResizeObserver(() => placeIndicator())
watch(tabListEl, (el, prev) => {
  if (prev) tabResize?.unobserve(prev)
  if (el) tabResize?.observe(el)
})
onBeforeUnmount(() => tabResize?.disconnect())
// If the persisted tab is repair but this tenant has no taller, fall back.
watch(
  [hasTaller, activeTab],
  () => {
    if (!hasTaller.value && activeTab.value === 'repair')
      activeTab.value = 'conversation'
  },
  { immediate: true },
)
const dealTabs = indexTabs([
  { name: 'Activity', label: __('Activity'), icon: ActivityIcon },
  { name: 'Emails', label: __('Emails'), icon: EmailIcon },
  { name: 'Comments', label: __('Comments'), icon: CommentIcon },
  { name: 'Calls', label: __('Calls'), icon: PhoneIcon },
  { name: 'Tasks', label: __('Tasks'), icon: TaskIcon },
  { name: 'Notes', label: __('Notes'), icon: NoteIcon },
])
const convoTabs = [{ name: 'WhatsApp', label: 'WhatsApp', icon: WhatsAppIcon }]
</script>

<style scoped>
.chat-door {
  display: inline-flex;
  width: 2.25rem;
  height: 2.25rem;
  align-items: center;
  justify-content: center;
  border-radius: 999px;
  color: var(--ink-gray-7);
}

/* Hide the WhatsAppArea single-contact header inside the inbox — DealHeader already
   identifies the deal, and the per-contact chat strip (shown when a deal has >1
   WhatsApp contact) is the switcher here. Pinned notes + the strip stay visible.
   Scoped to this embedding; the upstream Deal page keeps the header. */
.doco-convo :deep(.wa-contact-header) {
  display: none;
}

/* The "WhatsApp" title + «Send Template» row repeats what the tab and the
   conversation bar say; the bar carries «Plantilla» instead. */
.doco-convo :deep(.activity-header) {
  display: none;
}

/* The sticky pinned notes sit at the top of the scroller; its edge fade would
   wash them out, so the conversation scrolls without it. */
.doco-convo :deep(.overflow-y-auto) {
  mask-image: none !important;
}
</style>
