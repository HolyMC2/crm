<!--
  The Bandeja's deal space: the conversation queue, the open conversation and
  the record's data.
  Desktop: three panes in a row (queue | conversation | data).
  Phone (<640px): one pane at a time, WhatsApp-style: list → thread → context.
  The stack lives in the inbox composable (mobileView); hardware back pops a pane.
  Data via doco_marketing.api.inbox.*; realtime refresh on thread_update and the
  WhatsApp and Messenger events.
-->
<template>
  <!-- desktop: the three panes side by side where the thread keeps a reading
       width; narrower, the data pane folds to a strip (utils/inboxPanes) -->
  <div v-if="!isMobile" ref="paneRow" class="flex min-h-0 w-full flex-1">
    <LegacyConversationQueue v-if="panes.queue" />
    <PaneFold v-else :label="__('Mostrar bandeja')" @click="showQueue" />
    <UnassignedWorkspace v-if="activeUnassigned" />
    <CommentWorkspace v-else-if="activeCommentPost" />
    <DealWorkspace v-else />
    <template v-if="activeDeal">
      <PaneFold
        v-if="panes.fold"
        side="right"
        :open="panes.panel"
        :label="
          panes.panel
            ? __('Ocultar datos')
            : activeDealDoctype === 'CRM Deal'
              ? __('Datos del trato')
              : __('Datos del cliente')
        "
        data-testid="context-fold"
        @click="panelChoice = !panes.panel"
      />
      <DealContextPanel v-if="panes.panel" />
    </template>
  </div>

  <!-- mobile: one pane at a time. v-show (not v-if) keeps panes mounted so the
       thread scroll + composer survive drilling in/out, like a native app. -->
  <div v-else class="flex min-h-0 w-full flex-1 flex-col">
    <LegacyConversationQueue v-show="mobileView === 'list'" />
    <!-- edge swipe-back = same history.back() as the ← buttons (pane pop) -->
    <div
      v-show="mobileView === 'thread'"
      class="flex min-h-0 flex-1 flex-col"
      v-on="swipeBackHandlers"
    >
      <UnassignedWorkspace v-if="activeUnassigned" />
      <CommentWorkspace v-else-if="activeCommentPost" />
      <DealWorkspace v-else />
    </div>
    <div
      v-show="mobileView === 'context'"
      class="flex min-h-0 flex-1 flex-col"
      v-on="swipeBackHandlers"
    >
      <DealContextPanel v-if="activeDeal && contextOpened" />
    </div>
  </div>

  <!-- cross-channel ledger (Bitácora) — overlay, single instance -->
  <LedgerModal />

  <!-- post-call outcome sheet — opened by the doco_marketing:call_ended socket -->
  <PostCallSheet ref="postCallSheet" />
</template>

<script setup>
import { defineAsyncComponent, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useElementSize } from '@vueuse/core'
import { globalStore } from '@/stores/global'
import { isMobile } from '@/composables/breakpoint'
import { swipeBackHandlers } from '@/composables/swipeBack'
import LegacyConversationQueue from '@/components/doco/inbox/LegacyConversationQueue.vue'
import DealWorkspace from '@/components/doco/inbox/DealWorkspace.vue'
import PaneFold from '@/components/doco/inbox/PaneFold.vue'
import LedgerModal from '@/components/doco/inbox/LedgerModal.vue'
import PostCallSheet from '@/components/doco/inbox/PostCallSheet.vue'
import { shouldPingWa, shouldPingMessenger } from '@/utils/pingLogic'
import { RESOLVE_PARAM, cameForUnseen, withoutParam } from '@/utils/atencion'
import { warmChunks } from '@/utils/idleWarm'
import { peerKey } from '@/utils/whatsappPeer'
import {
  activeDeal,
  activeDealDoctype,
  activeUnassigned,
  activeCommentPost,
  activeUnassignedChannel,
  queueRows,
  ROOM_W,
  panes,
  paneRoom,
  panelChoice,
  showQueue,
  mobileView,
  lastSendAt,
  initInbox,
  resetInbox,
  scheduleQueueReload,
  patchQueueFromWa,
  patchUnassignedStatus,
  reloadUnassigned,
  reloadUnassignedThread,
  selectDeal,
  markRead,
  onThreadUpdate,
  onPresenceEvent,
  onCommentUpdate,
  onMessengerInbound,
  catchUpInbox,
} from '@/composables/inbox'
import { playPing } from '@/composables/notificationSound'
// The phone's context pane mounts the first time it opens (its reads stay off
// the conversation's open) and stays mounted after, under the v-show.
const contextOpened = ref(false)
watch(
  mobileView,
  (view) => {
    if (view === 'context') contextOpened.value = true
  },
  { immediate: true },
)

// Panes shown only for an open conversation load with it, not with the list
// (bundle budget, SPEC §4).
const UnassignedWorkspace = defineAsyncComponent(
  () => import('@/components/doco/inbox/UnassignedWorkspace.vue'),
)
const CommentWorkspace = defineAsyncComponent(
  () => import('@/components/doco/inbox/CommentWorkspace.vue'),
)
const DealContextPanel = defineAsyncComponent(
  () => import('@/components/doco/inbox/DealContextPanel.vue'),
)

// Before the first measurement (and where nothing is measured) all panes show.
const paneRow = ref(null)
const { width: paneRowWidth } = useElementSize(paneRow)
watch(
  paneRowWidth,
  (w) => {
    paneRoom.value = !w || w >= ROOM_W
  },
  { immediate: true },
)

const { $socket } = globalStore()

const postCallSheet = ref(null)
function onCallEnded(payload) {
  postCallSheet.value?.open(payload)
}
const route = useRoute()

// crm core (apps/crm/crm/api/whatsapp.py:on_update) emits one
// `whatsapp_message` event per WhatsApp Message insert or update, both
// directions, payload { name, type, status, inserted, reference_doctype,
// reference_name, phone, user_id? }:
// - Status-only updates (inserted === false) patch in place with zero reads.
// - Unassigned inserts (no reference_name) refresh Sin-asignar (and its open
//   thread if matching); assigned inserts never trigger reloadUnassigned.
// - Assigned inserts patch the queue row locally and coalesce into one
//   debounced merge reload per 2 s burst (scheduleQueueReload).
// playPing gates itself on the sound switch (composables/notificationSound) and
// fires only on a new inbound, so status echoes and our own sends never ping.
let prevUnread = 0
function syncActiveReadAndPing() {
  // the conversation you're actively viewing stays read
  if (activeDeal.value) {
    const r = (queueRows.value || []).find(
      (x) =>
        x.name === activeDeal.value &&
        (x.ref_doctype || 'CRM Deal') === activeDealDoctype.value,
    )
    if (r && r.unread_dot) {
      r.unread_dot = false
      markRead(activeDealDoctype.value, activeDeal.value)
    }
  }
  const now = (queueRows.value || []).filter((r) => r.unread_dot).length
  if (shouldPingWa(now, prevUnread, lastSendAt.value)) playPing()
  prevUnread = now
}
function onWaMessage(payload) {
  // Status-only ticks (sent/delivered/read): patch open orphan in place, read nothing.
  if (payload?.name && payload.inserted === false) {
    if (!payload.reference_name && activeUnassigned.value)
      patchUnassignedStatus(payload)
    return
  }
  // Un-linked message (Sin asignar): refresh orphans only when there is no reference_name.
  if (!payload?.reference_name) {
    reloadUnassigned()
    if (
      activeUnassigned.value &&
      activeUnassignedChannel.value !== 'messenger' &&
      [payload?.phone, payload?.user_id].some(
        (peer) => peer && peerKey(peer) === peerKey(activeUnassigned.value),
      )
    ) {
      reloadUnassignedThread()
    }
    if (payload?.type === 'Incoming' && shouldPingWa(1, 0, lastSendAt.value))
      playPing()
    // Legacy payloads with neither name nor reference_name fall through to debounced queue reload.
    if (payload?.name) return
  } else {
    patchQueueFromWa(payload)
    const refDoctype = payload.reference_doctype || 'CRM Deal'
    if (
      payload.type === 'Incoming' &&
      activeDeal.value === payload.reference_name &&
      activeDealDoctype.value === refDoctype
    ) {
      markRead(refDoctype, payload.reference_name)
    }
    syncActiveReadAndPing()
  }
  scheduleQueueReload(syncActiveReadAndPing)
}

// Messenger realtime (webhook → publish_thread_update, now fires for orphans too).
// Refresh queue + Sin-asignar + the open orphan thread; ping on a genuine inbound.
function onMessenger(payload) {
  onMessengerInbound(payload)
  if (shouldPingMessenger(payload?.direction, lastSendAt.value)) playPing()
}

// Treat each drill-in (list→thread→context) as a pushed history entry so the
// Android/gesture back button pops one pane instead of leaving the inbox.
// Forward transitions push; popstate is the SINGLE place that walks back, so
// the in-app back buttons (DealHeader / DealContextPanel) just call history.back().
const DEPTH = { list: 0, thread: 1, context: 2 }
const FROM_DEPTH = ['list', 'thread', 'context']
let suppressPush = false
let mounting = false // restoring state on mount drives mobileView itself; don't push then
// Epoch guard: pushState can't rewrite ancestor entries, so depth tags from a
// PREVIOUS inbox visit survive underneath this one's stack. Stamp every entry
// with a per-mount epoch and ignore foreign-epoch depth on popstate (treat as
// list) — stale entries can no longer drop the user back INTO a thread.
let paneEpoch = 0
// flush:'sync' so the guard is reliable — restore changes mobileView synchronously
// inside onMounted, and we rebuild the history stack explicitly afterwards.
watch(
  mobileView,
  (nv, ov) => {
    if (mounting || !isMobile.value || nv === ov) return
    if (suppressPush) {
      suppressPush = false
      return
    }
    // merge into the existing state so vue-router's own bookkeeping survives; URL
    // stays /inbox (empty url arg), so the router sees no route change on back.
    if (DEPTH[nv] > DEPTH[ov])
      history.pushState(
        { ...history.state, inboxDepth: DEPTH[nv], inboxEpoch: paneEpoch },
        '',
      )
  },
  { flush: 'sync' },
)
function onPopState(e) {
  if (!isMobile.value) return
  const depth = e.state?.inboxEpoch === paneEpoch ? e.state?.inboxDepth ?? 0 : 0
  const target = FROM_DEPTH[Math.min(2, Math.max(0, depth))]
  if (target !== mobileView.value) {
    suppressPush = true // this is a back-walk, don't re-push
    mobileView.value = target
  }
}

// Events fired while the socket was down or the tab slept never arrive, so the
// queue would miss messages until a reload. Two signals catch up: socket.js
// announces a reconnect after a real gap, and a tab back in the foreground after
// 60 s or more hidden (a locked phone can starve the socket without a clean
// disconnect). Each triggers one full inbox refetch.
function onSocketReconnected() {
  catchUpInbox()
}
let hiddenAt = 0
function onVisibility() {
  if (document.hidden) {
    hiddenAt = Date.now()
  } else if (hiddenAt && Date.now() - hiddenAt > 60_000) {
    hiddenAt = 0
    catchUpInbox()
  }
}

// The deal pane's code loads while the worker reads the list, so the first
// conversation they open does not wait for ~75 files. Desktop only; same
// specifiers as DealWorkspace and this file use.
let stopWarm = () => {}
onMounted(() => {
  if (!isMobile.value)
    stopWarm = warmChunks([
      () => import('@/components/doco/inbox/DealHeader.vue'),
      () => import('@/components/doco/inbox/DealOverview.vue'),
      () => import('@/components/doco/inbox/DealContextPanel.vue'),
      () => import('@/components/Activities/Activities.vue'),
      () => import('@/components/doco/inbox/ThreadSummary.vue'),
      () => import('@/components/doco/inbox/IntentChips.vue'),
      () => import('@/components/doco/inbox/DealConversations.vue'),
      () => import('@/components/doco/inbox/ThreadSearch.vue'),
      () => import('@/components/doco/inbox/LostStagePrompt.vue'),
      () => import('@/components/doco/inbox/UnassignedWorkspace.vue'),
    ])
})
onUnmounted(() => stopWarm())
onMounted(() => {
  mounting = true
  paneEpoch = Date.now() // a new epoch per mount: older depth tags no longer count
  // A deep link (?deal= from Tasks or a push notification) owns the selection:
  // skip the async restore, which would replace it with the remembered
  // conversation. ?doctype=CRM Lead opens a lead; anything else opens a deal.
  const deepLink = route.query.deal
  const unseen = cameForUnseen(route.query)
  if (unseen) resetInbox()
  initInbox({ skipRestore: !!deepLink || unseen })
  // Back from a «Resolver» hand-off (Contactos, Encuestas) on «Por responder»: the
  // conversation reopens with «Resolver y siguiente», as the worker left it, and with
  // ?resolve=1 the sheet opens again to check once more (the flag leaves the URL here,
  // so a reload does not reopen it).
  if (deepLink) {
    selectDeal(
      String(deepLink),
      route.query.doctype === 'CRM Lead' ? 'CRM Lead' : 'CRM Deal',
      {
        fromReplyQueue: route.query.tab === 'por-responder',
        resolve: route.query[RESOLVE_PARAM] === '1',
      },
    )
    if (route.query[RESOLVE_PARAM])
      history.replaceState(
        history.state,
        '',
        withoutParam(window.location.href, RESOLVE_PARAM),
      )
  }
  // The inbox is a long-lived tab: a push click while it is already open changes
  // only the query (pushNavigate → router.push), so the mount-time deep link above
  // never re-runs. Follow query changes the same way.
  watch(
    () => [route.query.deal, route.query.doctype],
    ([deal, doctype]) => {
      if (!deal || route.name !== 'Inbox') return
      selectDeal(String(deal), doctype === 'CRM Lead' ? 'CRM Lead' : 'CRM Deal')
    },
  )
  // Rebuild the mobile back-stack to match the restored pane so hardware-back
  // walks list ← thread ← context instead of jumping straight out of the inbox.
  if (isMobile.value) {
    const depth = DEPTH[mobileView.value] || 0
    history.replaceState(
      { ...history.state, inboxDepth: 0, inboxEpoch: paneEpoch },
      '',
    )
    for (let i = 1; i <= depth; i++)
      history.pushState(
        { ...history.state, inboxDepth: i, inboxEpoch: paneEpoch },
        '',
      )
  }
  mounting = false
  $socket?.on('doco_marketing:thread_update', onThreadUpdate)
  $socket?.on('doco_marketing:presence', onPresenceEvent)
  $socket?.on('doco_marketing:comment_update', onCommentUpdate)
  $socket?.on('messenger_message', onMessenger)
  $socket?.on('whatsapp_message', onWaMessage)
  $socket?.on('doco_marketing:call_ended', onCallEnded)
  window.addEventListener('popstate', onPopState)
  window.addEventListener('socket:reconnected', onSocketReconnected)
  window.addEventListener('online', onSocketReconnected) // dead-zone exit → same catch-up
  document.addEventListener('visibilitychange', onVisibility)
})
onUnmounted(() => {
  $socket?.off('doco_marketing:thread_update', onThreadUpdate)
  $socket?.off('doco_marketing:presence', onPresenceEvent)
  $socket?.off('doco_marketing:comment_update', onCommentUpdate)
  $socket?.off('messenger_message', onMessenger)
  $socket?.off('whatsapp_message', onWaMessage)
  $socket?.off('doco_marketing:call_ended', onCallEnded)
  window.removeEventListener('popstate', onPopState)
  window.removeEventListener('socket:reconnected', onSocketReconnected)
  window.removeEventListener('online', onSocketReconnected)
  document.removeEventListener('visibilitychange', onVisibility)
})
</script>
