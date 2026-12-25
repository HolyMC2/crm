// Inbox state + data layer for the FCRM redesign Phase 2 (handoff §5.1).
// Module-level reactive singletons (same pattern as composables/settings.js) so the
// 3-pane tree shares state without prop-drilling. Thin client over the B1 backend:
// doco_marketing.api.inbox.* — itself a read layer over crm WhatsApp + Communication.
import { errorText } from '@/utils/errorText'
import {
  ref,
  reactive,
  shallowRef,
  watch,
  computed,
  onMounted,
  onBeforeUnmount,
} from 'vue'
import { createResource, call, toast } from 'frappe-ui'
import { guardStatusChange, setStatusSilent } from '@/utils/statusGuard'
import { userScopedKey } from '@/utils/storageKeys'
import { ADDON_APP, hasApp, loadCapabilities } from '@/utils/crmCapabilities'
import { installNetworkRecovery } from '@/utils/networkRecovery'
import {
  REPLY_TAB,
  nextReplyRow,
  reloadThread,
  resolveRefused,
} from '@/utils/atencion'
import {
  isOwnEcho,
  newRequestId,
  useTapWrites,
} from '@/composables/useTapWrites'
import { formatLocaleDateTime } from '@/utils/tenantFormat'
import { displayName, parseServerDate } from '@/utils/display'
import { formatPhone } from '@/composables/crmFormat'
import { isUserId, orphanId, peerKey } from '@/utils/whatsappPeer'
import { filtersHideUnstatused } from '@/utils/inboxOrphans'
import { appRouter } from '@/utils/appRouter'
import { answerCache } from '@/utils/answerCache'
import { postKeepalive } from '@/utils/postKeepalive'
import { whenIdle } from '@/utils/idleWarm'
import { pageRead } from '@/utils/recordPage'
import { conversationKey, queueSends } from '@/composables/threadSends'
import { holdDone, isHold } from '@/components/doco/inbox/agentDraft'
// inboxPanes reaches the panes only through here, so it rides this chunk
// instead of splitting a file off every route that loads the inbox state.
import { inboxPanes, ROOM_W } from '@/utils/inboxPanes'
import { currentScope, refused } from '@/composables/muelleShell'
import {
  dropAbove,
  dropRows,
  keepAbove,
  keepRows,
  keptAbove,
  keptRows,
  sweepOldCopies,
  viewKey,
} from '@/utils/inboxKept'
export { ROOM_W }

export const activeDeal = ref(null) // selected record name (CRM Deal OR CRM Lead)
export const activeDealDoctype = ref('CRM Deal') // 'CRM Deal' | 'CRM Lead' — leads now share the queue
export const activeUnassigned = ref(null) // phone (WhatsApp) or PSID (Messenger) of the open "Sin asignar" orphan
export const activeUnassignedChannel = ref('whatsapp') // 'whatsapp' | 'messenger' — which orphan kind is open
export const activeUnassignedArchived = ref(false) // open orphan came from Archivados → header shows "Desarchivar"
export const activeTab = ref('conversation') // conversation|activity|repair
export const convoTemplateOpen = ref(false) // macro -> open the WhatsApp template review modal in the convo
export const queueChannel = ref(null) // null = Todas
export const queueSearch = ref('')
export const lastSendAt = ref(0) // epoch ms of our last outgoing send (suppress self-ping)
export const queueCollapsed = ref(false) // hide the left queue pane for a wider workspace
// Desktop panes (utils/inboxPanes): where queue, thread and data don't fit side
// by side, the data pane folds and opening it folds the queue instead.
export const paneRoom = ref(true) // measured by ConversationLegacyWorkspace
export const panelChoice = ref(null) // the worker's open/fold of the data pane without room
export const panes = computed(() =>
  inboxPanes({
    room: paneRoom.value,
    queueFolded: queueCollapsed.value,
    panelChoice: panelChoice.value,
  }),
)
export function showQueue() {
  queueCollapsed.value = false
  if (!paneRoom.value) panelChoice.value = false
}

// WhatsApp-style drill-down: list (queue) → thread (workspace) → context (deal/
// customer data). Desktop renders the 3 panes side-by-side and never reads this.
// Forward nav sets mobileView directly (here / selectDeal); Inbox.vue mirrors each
// drill-in as a history entry. Backward nav goes through mobileBack() → the browser
// back stack, so the in-app ← buttons and the hardware/gesture back behave identically.
import { mobileView } from './mobileView' // 'list' | 'thread' | 'context'
import { requestNextStep } from './useNextStep'
import { isMobile } from './breakpoint'
export { mobileView }
export function openContext() {
  mobileView.value = 'context'
}
// The chat's ⋮ «Buscar» (WhatsApp): show the conversation and open its search
// bar; DealWorkspace answers each bump.
export const threadSearchRequest = ref(0)
/** The open record has a native conversation behind it (DealConversations). */
export const linkedConversation = ref(false)
/**
 * What Muelle can do with the open conversation, told by its workspace and listed by
 * the field's one star (components/chat/ChatMuelle): `{ key, label, icon, does }`,
 * `does` for a job it prepares.
 */
export const threadTools = ref([])
/** One of them, asked for by its key, or 'conversacion' (who attends the chat). */
export const threadToolRequest = ref('')
export function openThreadTool(tool) {
  activeTab.value = 'conversation'
  mobileView.value = 'thread'
  threadToolRequest.value = tool
}
export function openThreadSearch() {
  activeTab.value = 'conversation'
  mobileView.value = 'thread'
  threadSearchRequest.value++
}
// One-shot attention pulse for 💰 Documentos (intent chip «pago» on desktop, where
// the context panel is already visible and openContext alone changes nothing).
export const salesDocsPulse = ref(0)
export function pulseSalesDocs() {
  openContext()
  salesDocsPulse.value++
}
export function mobileBack() {
  window.history.back()
}
// Deep links (no history entry) fall back to the list: see utils/historyBack.js.
export { mobileBackOr } from '@/utils/historyBack'

// A lost connection shows one retry notice instead of uncaught page errors
// from the many background reads below (utils/networkRecovery).
installNetworkRecovery({
  notify: (retry) =>
    toast.error(__('Connection lost. Your work is kept.'), {
      action: { label: __('Retry'), onClick: retry },
      duration: 8000,
    }),
})

export const queue = createResource({
  url: 'doco_marketing.api.inbox.get_conversation_queue',
  params: { limit: 50 },
})
// Per-tenant feature flags. has_taller gates the reparaciones surfaces so the inbox
// runs cleanly on a tenant without taller (e.g. mumu). Default false until loaded —
// safe: never request taller-only fields/endpoints before we know they exist.
// This module is imported by shell pieces (MobileTabBar) and the upstream detail
// pages, so the flags load only once doco_marketing is known to be installed —
// an unconditional auto-fetch would fire on every standalone page load.
export const features = createResource({
  url: 'doco_marketing.api.inbox.get_inbox_features',
  cache: 'inbox-features',
  auto: false,
})
loadCapabilities().then(() => {
  if (hasApp(ADDON_APP)) features.fetch()
})
// The addon's flag when it has loaded; otherwise crm's own installed-app list, so a
// tenant with taller but without doco_marketing still reaches taller's Intake.
export const hasTaller = computed(() =>
  features.data ? !!features.data.has_taller : hasApp('taller'),
)
export const messengerEnabled = computed(
  () => !!features.data?.enable_messenger,
)
export const forecastingEnabled = computed(
  () => !!features.data?.enable_forecasting,
)
// 💰 Documentos: neutral deal financial docs (doco crm_deal joins), flag-gated per tenant.
export const salesDocsEnabled = computed(
  () => !!features.data?.enable_sales_docs,
)
// ✨ suggested replies
export const aiEnabled = computed(() => !!features.data?.enable_ai)
// "Sin asignar": inbound WhatsApp from numbers with no Contact/Lead/Deal.
export const unassigned = createResource({
  url: 'doco_marketing.api.inbox.get_unassigned_conversations',
  params: { limit: 50 },
  auto: false,
  transform: (rows) => orphansShown('unassigned', rows),
})
export const unassignedThread = createResource({
  url: 'doco_marketing.api.inbox.get_unassigned_thread',
})
// "Archivados": orphans the operator closed-but-kept (no lead/deal worth opening). Out of
// "Sin asignar"/"Esperando respuesta" yet still reachable + replyable here; a newer inbound
// auto-resurfaces them server-side (no un-archive needed). Loaded on demand (toggle).
export const archived = createResource({
  url: 'doco_marketing.api.inbox.get_archived_orphans',
  params: { limit: 50 },
  auto: false,
  transform: (rows) => orphansShown('archived', rows),
})
// «Limpiados»: conversations an operator cleaned out by hand (the × on the Responder
// chip). The ledger answers "what did we mark as handled, and who did it" — the row
// itself stays reachable; a newer inbound re-raises its flag and it comes back.
// Each Bandeja load reads it once, in an idle slot after the queue's first page and
// only while its group is on screen (ledgersShown), so a tap on its header shows the
// rows at once and the folded header counts them; each open reads it again behind
// them unless the copy is under CLEARED_FRESH_MS old with no resolve since. A resolve
// reads nothing: its clear shows at the next load or open. A failed read keeps the
// rows it had and the group says so until a read answers (clearedFailed).
export const cleared = createResource({
  url: 'doco_marketing.api.inbox.get_cleared_conversations',
  params: { limit: 50 },
  auto: false,
})
export const showCleared = ref(false)
export const clearedFailed = ref(false)
const CLEARED_FRESH_MS = 30000
let clearedWanted = false // this load's read waits for the group to show
let clearedAt = 0 // when the read that answered last was asked
let clearedChangedAt = 0 // when a resolve last added a clear
export function readCleared() {
  clearedWanted = false
  const asked = Date.now()
  return cleared.submit({ limit: 50 }).then(
    () => {
      clearedAt = asked
      clearedFailed.value = false
    },
    () => (clearedFailed.value = true),
  )
}
function clearedFresh() {
  return (
    !clearedFailed.value &&
    clearedAt > clearedChangedAt &&
    Date.now() - clearedAt < CLEARED_FRESH_MS
  )
}
function clearedChanged() {
  clearedChangedAt = Date.now()
}
let clearedDue = false
function readClearedAtIdle() {
  if (clearedDue) return
  clearedDue = true
  whenIdle(() => {
    clearedDue = false
    if (!cleared.loading) readCleared()
  })
}
function readClearedWhenShown() {
  if (ledgersShown.value) readClearedAtIdle()
  else clearedWanted = true
}
export function toggleCleared() {
  showCleared.value = !showCleared.value
  // a read in flight (the idle one) already brings the rows
  if (showCleared.value && !cleared.loading && !clearedFresh()) readCleared()
}
export const showArchived = ref(false) // is the Archivados section expanded
export function reloadArchived() {
  // a read still out keeps the older generation, so its later answer is judged by it
  if (!archived.loading) orphanLists.archived.from = orphanWrites.readFrom()
  return archived.submit({ limit: 50 })
}
export function toggleArchived() {
  showArchived.value = !showArchived.value
  if (showArchived.value) reloadArchived()
}
// "Comentarios": comments on our Facebook Page posts — a warm-lead stream separate
// from PSID conversations. Reply public/private, convert to Lead, hide.
// The list is grouped by POST server-side (scales past hundreds of comments).
export const commentPosts = createResource({
  url: 'doco_marketing.api.comments.get_comment_post_groups',
  params: { status: 'New', limit: 60 },
  auto: false,
})
export const commentCounts = createResource({
  url: 'doco_marketing.api.comments.get_comment_counts',
  auto: false,
})
// Real per-channel conversation totals for the tab badges (across ALL convos, not the
// loaded queue page). Refreshed on init + on every thread update (a new message can
// flip a conversation's last_channel); NOT on search (search doesn't change totals).
export const channelCounts = createResource({
  url: 'doco_marketing.api.inbox.get_channel_counts',
  auto: false,
})
// The conversation header's writes («Resolver», «Posponer», «Reactivar»): the screen
// answers at the tap and each write queues behind the one before it. Their answers carry
// the counts, so no read follows them; a list read that started before a write ended
// keeps that write's row off the screen (hide / leaves / isHidden).
const tapWrites = useTapWrites()
// «Sin asignar»'s writes queue on their own (see «Sin asignar» at the tap below).
const orphanWrites = useTapWrites()
// «Por aprobar»'s too (see «Por aprobar» at the tap below).
const ackWrites = useTapWrites()
const REPLY_KEY = 'reply:'
const LIST_KEY = 'list:'
const convKey = (doctype, name) => `${doctype || 'CRM Deal'}:${name}`
const isRow = (doctype, name) => (row) =>
  row?.name === name && (row.ref_doctype || 'CRM Deal') === doctype

// A deal's own writes (its stage, assignees, tags, next step) answer at the tap and run
// one after another on that deal's queue; another deal never waits for them.
const dealQueues = new Map()
const DEAL_QUEUES_KEPT = 50
export function dealWrites(doctype, name) {
  const key = convKey(doctype, name)
  let writes = dealQueues.get(key)
  if (!writes) {
    writes = useTapWrites()
    dealQueues.set(key, writes)
    if (dealQueues.size > DEAL_QUEUES_KEPT)
      for (const [other, q] of dealQueues)
        if (other !== key && !q.queued) {
          dealQueues.delete(other)
          break
        }
  }
  return writes
}
// conversation → the stage the worker picked that the server has not answered yet: the
// header, the data pane, the Resumen and the list row show it over what they read.
/** The stages the open record may move to, told by its header (`{ name, type }`). */
export const stageChoices = shallowRef([])
export const stageShown = reactive(new Map())
export function shownStage(doctype, name, status) {
  const key = convKey(doctype, name)
  return stageShown.has(key) ? stageShown.get(key) : status
}
// The last stage write the server answered ({ doctype, name, doc, at }): each pane takes
// the answer's fields instead of reading the deal again.
export const dealSaved = shallowRef(null)

// «Por responder»: {count, overdue, mine, conversations} — every Deal/Lead conversation
// in this user's scope still owed an answer, most overdue first, then soonest due
// (doco_marketing's response clock, the one the escalation and the nav badge use).
// Same refresh cadence as channelCounts — a reply/inbound changes who is owed.
let replyReadFrom = 0
export const replyQueue = createResource({
  url: 'doco_marketing.api.inbox.get_reply_queue',
  auto: false,
  transform: (data) => withoutHidden(data, replyReadFrom),
})
export const replyMine = ref(false) // «Míos» chip on Por responder
// The open conversation came from Por responder: «Resolver y siguiente» opens the next one.
export const fromReplyQueue = ref(false)
export function reloadReplyQueue() {
  replyReadFrom = tapWrites.readFrom()
  return replyQueue.submit({ limit: 50, mine: replyMine.value ? 1 : 0 })
}
// A read of «Por responder» that started before a resolve or a snooze ended still lists
// that conversation: it stays off, and the counts with it.
function withoutHidden(data, from) {
  const rows = data?.conversations
  if (!Array.isArray(rows)) return data
  const gone = rows.filter((row) =>
    tapWrites.isHidden(REPLY_KEY + convKey(row.ref_doctype, row.name), from),
  )
  if (!gone.length) return data
  let out = {
    ...data,
    conversations: rows.filter((row) => !gone.includes(row)),
  }
  for (const row of gone) out = shiftCounts(out, row, -1)
  return out
}
function shiftCounts(data, row, by) {
  const n = (value, when = true) => Math.max(0, (value || 0) + (when ? by : 0))
  return {
    ...data,
    count: n(data.count),
    overdue: n(data.overdue, !!row.sla_overdue),
    mine: n(data.mine, !!row.mine_to_reply),
  }
}
export function setReplyMine(value) {
  replyMine.value = !!value
  return reloadReplyQueue()
}
// The tab badges and «Por responder» together, from one server read: each one
// alone reads every conversation in scope with its last message.
export async function reloadCounts() {
  const from = tapWrites.readFrom()
  try {
    const out = await call('doco_marketing.api.inbox.get_queue_counts', {
      limit: 50,
      mine: replyMine.value ? 1 : 0,
    })
    channelCounts.setData(out.channel_counts)
    replyReadFrom = from
    replyQueue.setData(out.reply_queue)
  } catch {
    // A server without get_queue_counts still answers the two reads.
    channelCounts.reload()
    reloadReplyQueue()
  }
}
// A burst of messages refreshes the counts once.
let _countsTimer = 0
export function scheduleCountsReload() {
  clearTimeout(_countsTimer)
  _countsTimer = setTimeout(reloadCounts, 400)
}
// Single "cosas sin atender" total across all four inbox surfaces: WhatsApp + Messenger
// orphans (Sin asignar) + overdue conversations (Por responder, past due) + new FB
// comments. The buckets are disjoint (orphans have no Lead/Deal so are never overdue;
// comments are a separate doctype), so they sum cleanly — derived from resources
// initInbox already fetches, no extra round-trip; it tracks them live as each refreshes.
export const unattendedTotal = computed(
  () =>
    (unassigned.data?.length || 0) +
    (replyQueue.data?.overdue || 0) +
    (commentCounts.data?.new || 0),
)
// "Por aprobar": review-gated auto-acuses (#22). Drafts the sweep made for unanswered
// inbound; a human approves (sends) or discards. NOTHING here has been sent yet. The
// count drives the tab badge; the list feeds the review panel.
export const autoAcks = createResource({
  url: 'doco_marketing.api.auto_reply.list_pending',
  params: { limit: 50 },
  auto: false,
  transform: (rows) => acksShown('list', rows),
})
// Read through readAckCount, written by the decisions' answers (see «Por aprobar» at the tap).
export const autoAckCount = createResource({
  url: 'doco_marketing.api.auto_reply.pending_count',
  auto: false,
})
// 💤 active snoozes (Deals+Leads) — «Pospuestas» tab chip, hidden at 0
export const snoozedCount = createResource({
  url: 'doco_marketing.api.inbox.get_snoozed_count',
  auto: false,
})
// 🏷 etiquetas in use (filter chips + tag-manager suggestions)
export const conversationTags = createResource({
  url: 'doco_marketing.api.inbox.get_conversation_tags',
  auto: false,
})
export const queueTag = ref(null) // active etiqueta filter (null = all)

// The tabs (Todos/WhatsApp/Vencidos/…) are channel+urgency views; these are the
// RECORD filters an operator asks for: estado del trato / del lead / de la
// reparación, plus a date range on the conversation's last activity. Naming a
// deal-side status also scopes the queue to deals (server-side rule) — filtering
// by "Completado" and still seeing every lead would be noise, not a filter.
export const queueFilterOptions = createResource({
  url: 'doco_marketing.api.inbox.get_queue_filter_options',
  cache: 'inbox-filter-options',
  auto: false,
})
export const queueDealStatus = ref([])
export const queueLeadStatus = ref([])
export const queueRepairStatus = ref([])
export const queueDateFrom = ref('')
export const queueDateTo = ref('')
// Coarse state: '' | 'open' | 'closed'. The server resolves it from the status
// TYPE, so "abiertos" means "everything except Ganados/Perdidos" and keeps
// meaning that when a shop adds a status — the thing an enumerated 22-checkbox
// list can never promise.
export const queueDealState = ref('')
export const queueLeadState = ref('')
// The record filters as the rows with no status (orphans, the ledgers, comments)
// are judged by them (utils/inboxOrphans).
export const queueRecordFilters = computed(() => ({
  tag: queueTag.value,
  dealStatus: queueDealStatus.value,
  leadStatus: queueLeadStatus.value,
  repairStatus: queueRepairStatus.value,
  dealState: queueDealState.value,
  leadState: queueLeadState.value,
  dateFrom: queueDateFrom.value,
  dateTo: queueDateTo.value,
}))
// «Medios sin atender»: only what holds a customer's file nobody could read or the
// assistant handed to people, unanswered since.
export const queueMedia = ref(false)
export const queueFilterCount = computed(() => {
  // deal_state + lead_state move together as ONE decision ("Abiertos") — counting
  // them twice makes the badge read 2 for a single tap.
  const states =
    queueDealState.value && queueDealState.value === queueLeadState.value
      ? 1
      : (queueDealState.value ? 1 : 0) + (queueLeadState.value ? 1 : 0)
  return (
    queueDealStatus.value.length +
    queueLeadStatus.value.length +
    queueRepairStatus.value.length +
    states +
    (queueDateFrom.value ? 1 : 0) +
    (queueDateTo.value ? 1 : 0) +
    (queueMedia.value ? 1 : 0)
  )
})
// The filter half of the queue params — one source of truth for both the first
// page and the keyset continuation (a mismatch silently paginates a DIFFERENT list).
function queueFilterParams() {
  return {
    deal_status: queueDealStatus.value.length
      ? JSON.stringify(queueDealStatus.value)
      : undefined,
    lead_status: queueLeadStatus.value.length
      ? JSON.stringify(queueLeadStatus.value)
      : undefined,
    repair_status: queueRepairStatus.value.length
      ? JSON.stringify(queueRepairStatus.value)
      : undefined,
    deal_state: queueDealState.value || undefined,
    lead_state: queueLeadState.value || undefined,
    date_from: queueDateFrom.value || undefined,
    date_to: queueDateTo.value || undefined,
    media: queueMedia.value ? 1 : undefined,
  }
}
const FILTERS_KEY = 'doco_inbox_filters'
// Filters persist per user: an operator who works "solo abiertos" should not have
// to re-say it after every reload. Restored by initInbox, saved on every change.
function persistQueueFilters() {
  try {
    window.localStorage.setItem(
      userScopedKey(FILTERS_KEY),
      JSON.stringify({
        deal_status: queueDealStatus.value,
        lead_status: queueLeadStatus.value,
        repair_status: queueRepairStatus.value,
        deal_state: queueDealState.value,
        lead_state: queueLeadState.value,
        date_from: queueDateFrom.value,
        date_to: queueDateTo.value,
        media: queueMedia.value,
      }),
    )
  } catch (e) {
    /* quota / private mode — filters just don't stick */
  }
}
export function restoreQueueFilters() {
  try {
    const s = JSON.parse(
      window.localStorage.getItem(userScopedKey(FILTERS_KEY)) || 'null',
    )
    // First run on this device: open the inbox on ABIERTOS. A finished deal has
    // nothing left to answer, so parking hundreds of them in the queue is noise —
    // the same reasoning as the close-out auto-discard. It is the default view,
    // so it shows no chip: the panel's «Abiertos» toggle turns it off (that
    // choice then persists) and «Limpiar» comes back to it.
    if (!s) {
      applyDefaultRecordFilters()
      persistQueueFilters()
      return true
    }
    queueDealStatus.value = s.deal_status || []
    queueLeadStatus.value = s.lead_status || []
    queueRepairStatus.value = s.repair_status || []
    queueDealState.value = s.deal_state || ''
    queueLeadState.value = s.lead_state || ''
    // The saved date range comes back too: dropping it changed what «Filtros»
    // counted after a reload. A stale range no longer empties the inbox silently
    // — it stays a chip beside «Limpiar» until cleared.
    queueDateFrom.value = s.date_from || ''
    queueDateTo.value = s.date_to || ''
    queueMedia.value = Boolean(s.media)
    return !!queueFilterCount.value
  } catch (e) {
    return false
  }
}
export function setQueueFilters(patch = {}) {
  if ('deal_status' in patch) queueDealStatus.value = patch.deal_status || []
  if ('lead_status' in patch) queueLeadStatus.value = patch.lead_status || []
  if ('repair_status' in patch)
    queueRepairStatus.value = patch.repair_status || []
  if ('deal_state' in patch) queueDealState.value = patch.deal_state || ''
  if ('lead_state' in patch) queueLeadState.value = patch.lead_state || ''
  if ('date_from' in patch) queueDateFrom.value = patch.date_from || ''
  if ('date_to' in patch) queueDateTo.value = patch.date_to || ''
  if ('media' in patch) queueMedia.value = Boolean(patch.media)
  // Explicit statuses and the coarse state answer the same question — keeping both
  // would show "Abiertos" while the list obeys a hand-picked status. Last one wins.
  if (patch.deal_status?.length) queueDealState.value = ''
  if (patch.deal_state) queueDealStatus.value = []
  if (patch.lead_status?.length) queueLeadState.value = ''
  if (patch.lead_state) queueLeadStatus.value = []
  persistQueueFilters()
  reloadQueue()
}
// The default record filter: «Abiertos» on both sides, nothing hand-picked, no
// date. A first run starts here and «Limpiar» comes back here.
function applyDefaultRecordFilters() {
  queueDealStatus.value = []
  queueLeadStatus.value = []
  queueRepairStatus.value = []
  queueDealState.value = 'open'
  queueLeadState.value = 'open'
  queueDateFrom.value = ''
  queueDateTo.value = ''
  queueMedia.value = false
}
// «Limpiar» and the panel's «Limpiar todo»: back to the default view, not just
// the record filters — a channel tab, a 🏷 tag or an in-list search narrows the
// list as much as a status does. One reload, whatever was narrowed.
export function clearQueueFilters() {
  applyDefaultRecordFilters()
  queueTag.value = null
  clearTimeout(_searchTimer) // a pending keystroke must not bring the search back
  queueSearch.value = ''
  persistQueueFilters()
  // back to Todos: setInboxTab reloads the queue itself (setQueueChannel)
  if (queueChannel.value) setInboxTab('all')
  else reloadQueue()
}

// Features (catálogo editable send, cobrar-en-el-chat, …) set a draft; WhatsAppBox
// applies it (text + optional pending attach) and clears it. The operator ALWAYS
// edits + sends manually — nothing auto-sends through this path.
export const composerDraft = ref(null) // {text, attach, content_type, canned}
export function setComposerDraft(d) {
  composerDraft.value = { ...d, _ts: Date.now() }
  mobileView.value = 'thread' // mobile: surface the composer (no-op on desktop)
}

// «Fotos del taller» handoff: the Reparación tab's «Enviar al chat» switches to
// the conversation; the WhatsAppBox of that same deal opens the photo sheet with
// {order, photo} preselected and clears the request. The seller still picks
// and sends.
export const tallerPhotosRequest = ref(null) // {deal, order, photo}
export function requestTallerPhotos({ deal, order = '', photo = '' }) {
  tallerPhotosRequest.value = { deal, order, photo }
  activeTab.value = 'conversation'
  mobileView.value = 'thread'
}

// Ephemeral map: deal → { user → {state, full_name, ts} }. Fed by the realtime
// 'doco_marketing:presence' event (Inbox.vue wires the socket); entries age out
// client-side. We heartbeat our own viewing while a thread is open + visible,
// and WhatsAppBox throttles typing pings through notifyTyping().
export const presenceMap = ref({})
// per-state TTL: viewing outlives its 20s heartbeat; typing fades fast
const PRESENCE_TTL = { viewing: 25000, typing: 6000 }
let _presencePrune = null
export function onPresenceEvent(payload) {
  if (!payload?.deal || !payload.user) return
  const me = document.cookie.match(/(?:^|;\s*)user_id=([^;]*)/)
  if (me && decodeURIComponent(me[1]) === payload.user) return // own echo
  const byDeal = { ...(presenceMap.value[payload.deal] || {}) }
  byDeal[payload.user] = {
    state: payload.state,
    full_name: payload.full_name,
    ts: Date.now(),
  }
  presenceMap.value = { ...presenceMap.value, [payload.deal]: byDeal }
  if (!_presencePrune) {
    _presencePrune = setInterval(() => {
      const now = Date.now()
      const next = {}
      let any = false
      for (const [deal, users] of Object.entries(presenceMap.value)) {
        const alive = Object.fromEntries(
          Object.entries(users).filter(
            ([, v]) => now - v.ts < (PRESENCE_TTL[v.state] || 8000),
          ),
        )
        if (Object.keys(alive).length) {
          next[deal] = alive
          any = true
        }
      }
      presenceMap.value = next
      if (!any) {
        clearInterval(_presencePrune)
        _presencePrune = null
      }
    }, 3000)
  }
}
// others present in the ACTIVE conversation (the strip's data)
export const activePresence = computed(() => {
  const users = presenceMap.value[activeDeal.value] || {}
  return Object.entries(users).map(([user, v]) => ({ user, ...v }))
})

function _pingPresence(state) {
  if (!hasApp(ADDON_APP) || !activeDeal.value) return
  call('doco_marketing.api.inbox.presence', {
    doctype: activeDealDoctype.value,
    name: activeDeal.value,
    state,
  }).catch(() => {})
}
let _typingLast = 0
export function notifyTyping() {
  const now = Date.now()
  if (now - _typingLast < 2500) return
  _typingLast = now
  _pingPresence('typing')
}
// viewing heartbeat: while a conversation is open and the tab is visible
let _viewTimer = null
watch(activeDeal, (d) => {
  clearInterval(_viewTimer)
  _viewTimer = null
  if (!d) return
  _pingPresence('viewing')
  _viewTimer = setInterval(() => {
    if (!document.hidden && activeDeal.value) _pingPresence('viewing')
  }, 20000)
})
export function setQueueTag(tag) {
  queueTag.value = queueTag.value === tag ? null : tag
  reloadQueue()
}
// Pending acuses for the OPEN conversation — drives the in-context review strip so a
// reviewer approves WITH the full thread/calls/items in view (not from the bare list).
export const autoAckForConvo = createResource({
  url: 'doco_marketing.api.auto_reply.pending_for_ref',
  auto: false,
  transform: (rows) => acksShown('convo', rows),
})
export function loadAutoAckForConvo(doctype, name) {
  if (!doctype || !name || !['CRM Deal', 'CRM Lead'].includes(doctype)) {
    autoAckForConvo.data = []
    return
  }
  const args = { reference_doctype: doctype, reference_name: name }
  if (!autoAckForConvo.loading) ackLists.convo.from = ackWrites.readFrom()
  fromPage(
    autoAckForConvo,
    'doco_marketing.api.auto_reply.pending_for_ref',
    args,
  )
}

// Deal 360's page read (utils/recordPage) may carry a read already: take it,
// else ask. A late answer for a conversation no longer open is dropped.
function fromPage(resource, method, args) {
  resource.loading = true
  pageRead(method, args).then((hit) => {
    if (
      args.reference_name !== activeDeal.value ||
      args.reference_doctype !== activeDealDoctype.value
    )
      return
    if (hit) {
      resource.setData(hit.data)
      resource.loading = false
    } else resource.submit(args)
  })
}
export const activeCommentPost = ref(null) // post_id of the open comment group (3rd middle-pane mode)
// Omnichannel inbox tabs (Meta-style): which channel view the left pane shows.
export const inboxTab = ref('all') // 'all' | 'whatsapp' | 'messenger' | 'comments'
// Limpiados and Archivados sit over the recency list only: not on Comentarios,
// Por aprobar, Pospuestas or Por responder, and not under a record filter.
export const ledgersShown = computed(
  () =>
    !['comments', 'aprobar', 'snoozed', REPLY_TAB].includes(inboxTab.value) &&
    !filtersHideUnstatused(queueRecordFilters.value),
)
// A load that found the group hidden reads «Limpiados» when the group shows.
watch(ledgersShown, (shown) => {
  if (!shown || !clearedWanted) return
  clearedWanted = false
  readClearedAtIdle()
})
export const commentStatus = ref('New') // 'New' | 'answered' | 'all' (Comentarios sub-filter)
export const commentSearch = ref('') // Comentarios search (commenter name / text)
// Editable contact/customer card for the active deal/lead (resolver names the
// exact doc+field each value lives on; edits go via frappe.client.set_value).
export const contactCard = createResource({
  url: 'doco_marketing.api.inbox.get_contact_card',
})

// Search in-stock items from a conversation and send a selection as media messages.
// catalogCtx carries the conversation target; the picker reads catalogResults.
export const catalogOpen = ref(false)
export const catalogCtx = ref(null) // { reference_doctype, reference_name, channel, to } OR { comment_name } for a FB comment DM
// browse → { items, groups, brands, store, offers }: items with sale price, «Quedan N»,
// their storefront link and the small copies of their photo (utils/catalogPhoto);
// groups/brands are the chips over the query's best matches.
// A search already answered paints at once from memory (a word erased, a filter toggled
// back, the picker opened again); one older than CATALOG_FRESH_MS is asked again and
// its fresh answer replaces it. A late answer never paints over a newer search.
export const catalogResults = reactive({
  data: null,
  loading: false,
  error: null,
})
const CATALOG_FRESH_MS = 60_000
const catalogAnswers = answerCache({ max: 40, keepMs: 10 * 60_000 })
let catalogAsked = 0
export const catalogQuery = ref('')
function emptyCatalogFilters() {
  return {
    group: '',
    brand: '',
    inStock: true,
    onSale: false,
    priceMin: '',
    priceMax: '',
  }
}
export const catalogFilters = reactive(emptyCatalogFilters())
// Catalog templates (Canned Reply «Catálogo») for the open conversation's channel.
export const catalogTemplates = createResource({
  url: 'doco_marketing.api.catalog.templates',
  auto: false,
})
export function catalogChannel(ctx = catalogCtx.value) {
  if (!ctx) return 'whatsapp'
  return ctx.comment_name ? 'messenger' : ctx.channel || 'whatsapp'
}
export function openCatalog(ctx, initialQuery = '') {
  catalogCtx.value = ctx
  catalogQuery.value = initialQuery || ''
  Object.assign(catalogFilters, emptyCatalogFilters())
  catalogOpen.value = true
  catalogTemplates.submit({ channel: catalogChannel(ctx) })
  runCatalogSearch()
}
export function closeCatalog() {
  catalogOpen.value = false
}
let _catTimer = null
export function onCatalogQuery(q) {
  catalogQuery.value = q
  clearTimeout(_catTimer)
  // An answer in memory needs no pause for the next key.
  if (catalogAnswers.get(catalogKey(catalogParams()))) return runCatalogSearch()
  _catTimer = setTimeout(runCatalogSearch, 300)
}
function catalogParams() {
  const f = catalogFilters
  return {
    query: catalogQuery.value || '',
    in_stock_only: f.inStock ? 1 : 0,
    item_group: f.group || undefined,
    brand: f.brand || undefined,
    on_sale: f.onSale ? 1 : 0,
    price_min: f.priceMin === '' ? undefined : f.priceMin,
    price_max: f.priceMax === '' ? undefined : f.priceMax,
    limit: 24,
  }
}
function catalogKey(params) {
  return JSON.stringify({ ...params, query: params.query.trim().toLowerCase() })
}
export function runCatalogSearch() {
  clearTimeout(_catTimer)
  const params = catalogParams()
  const key = catalogKey(params)
  const kept = catalogAnswers.get(key)
  const asked = ++catalogAsked
  if (kept) {
    catalogResults.data = kept.data
    catalogResults.error = null
  }
  if (kept && kept.age < CATALOG_FRESH_MS) {
    catalogResults.loading = false
    return
  }
  catalogResults.loading = true
  call('doco_marketing.api.catalog.browse', params).then(
    (data) => {
      catalogAnswers.set(key, data)
      if (asked !== catalogAsked) return
      catalogResults.data = data
      catalogResults.loading = false
    },
    (error) => {
      if (asked !== catalogAsked) return
      catalogResults.loading = false
      // A kept answer stays on screen; with none, the picker offers «Reintentar».
      if (!kept) catalogResults.error = error
    },
  )
}
// What the store link is made of: the picker's search and filters, as they are now.
export function catalogLinkParams() {
  const c = catalogCtx.value || {}
  const f = catalogFilters
  return {
    query: catalogQuery.value || '',
    item_group: f.group || undefined,
    brand: f.brand || undefined,
    price_min: f.priceMin === '' ? undefined : f.priceMin,
    price_max: f.priceMax === '' ? undefined : f.priceMax,
    channel: catalogChannel(c),
    reference_doctype: c.reference_name ? c.reference_doctype : undefined,
    reference_name: c.reference_name || undefined,
  }
}
// A short link to the store's catalog with the picker's search and filters set.
export async function catalogStoreLink(params = catalogLinkParams()) {
  return call('doco_marketing.api.catalog.store_link', params)
}
// Send the picked items into a conversation (one media message per item), the one
// the picker is open on unless a queued send names its own.
// texts: { captions: {item_code: text}, intro, closing } — what the picker shows.
export async function sendCatalogItems(
  itemCodes,
  texts = {},
  c = catalogCtx.value,
) {
  if (!c || !itemCodes?.length) return { sent_count: 0 }
  const words = {
    captions: texts.captions ? JSON.stringify(texts.captions) : undefined,
    intro: texts.intro || undefined,
    closing: texts.closing || undefined,
  }
  // A FB comment target sends as a PRIVATE DM (opens it if needed); a conversation target
  // sends into the existing thread. Both reuse the same per-item card send server-side.
  const res = c.comment_name
    ? await call('doco_marketing.api.catalog.send_to_comment', {
        comment_name: c.comment_name,
        item_codes: JSON.stringify(itemCodes),
        ...words,
      })
    : await call('doco_marketing.api.catalog.send_items', {
        reference_doctype: c.reference_doctype,
        reference_name: c.reference_name,
        channel: c.channel,
        item_codes: JSON.stringify(itemCodes),
        to: c.to || undefined,
        whatsapp_account: c.whatsapp_account || undefined,
        ...words,
      })
  lastSendAt.value = Date.now()
  return res
}

export function initInbox(opts = {}) {
  forgetAnotherPerson()
  restoreQueueFilters() // before the first fetch, so page 1 already obeys them
  drawKept()
  const waitFor = startOpening()
  reloadQueue({ opening: true }).then(readClearedWhenShown)
  waitFor(reloadUnassigned(), 'unassigned')
  waitFor(reloadComments(), 'comments')
  // The chips and their counts sit over the desktop's list; a phone keeps them
  // in the search panel, so its list never waits for them.
  const chips = [
    commentCounts.fetch(),
    readAckCount(), // "por aprobar" badge — count only on init; the list loads on tab open
    snoozedCount.fetch(), // «Pospuestas» chip
    conversationTags.fetch(), // 🏷 filter chips
    // the Messenger chip; its own read reports a failure
    Promise.resolve(features.promise).catch(() => {}),
  ]
  if (!isMobile.value) chips.forEach((read) => waitFor(read))
  const counts = reloadCounts()
  // «Por responder» lists what this read brings.
  if (!isMobile.value || inboxTab.value === REPLY_TAB) waitFor(counts)
  queueFilterOptions.fetch() // estado trato / lead / reparación (filter panel)
  // skipRestore: a ?deal= deep link owns the selection — restoreInbox() resolves
  // async and would clobber it with the previously-persisted conversation.
  if (!opts.skipRestore) restoreInbox()
}

export function reloadAutoAcks() {
  readAutoAcks()
  readAckCount()
}

// «Por aprobar» at the tap. A decided acuse leaves its card (the list's and the open
// conversation's strip) at the tap, the badge counts one less and a toast says what was
// asked. What reaches a customer («Aprobar y enviar», «Apartar», «No apartar») and a discard
// the server cannot take back wait ACK_UNDO_MS first: «Deshacer» inside that window takes
// the tap back before anything leaves. Any other discard goes at once and «Deshacer»
// restores it. Then each write waits its turn in ackWrites; its answer carries the count,
// so nothing is read again, and a read that started before a write ended keeps what the
// tap showed. A refusal brings the card back in its place with the server's reason.
export const ACK_UNDO_MS = 4000
const ACK_KEY = 'ack:'
const ACK_CAME = 'ackcame:'
// Each list: the write generation its last read started at, and the rows a restore brought back.
const ackLists = {
  list: { from: 0, came: new Map() },
  convo: { from: 0, came: new Map() },
}
const ackResource = (where) => (where === 'list' ? autoAcks : autoAckForConvo)
// name → { kind: 'approve' | 'discard', reason }: a refused tap, for its card
export const ackRefused = reactive(new Map())
// How many cards of each list are on screen (useAckCards).
const ackCards = { list: 0, convo: 0 }
// name → «send it now»: taps waiting out their undo window
const ackWaiting = new Map()
// conversation → until when its next thread ping is this tab's own acuse
const ackEchoes = new Map()
let ackCountRaw = null
let ackCountFrom = -1

export function readAutoAcks() {
  // a read still out keeps the older generation, so its later answer is judged by it
  if (!autoAcks.loading) ackLists.list.from = ackWrites.readFrom()
  return autoAcks.fetch()
}
export function readAckCount() {
  const from = ackWrites.readFrom()
  return call('doco_marketing.api.auto_reply.pending_count').then(
    (n) => takeAckCount(n, from),
    // a failed read keeps the badge's last count; the next ping reads it again
    () => {},
  )
}
/** A count the server gave at write generation `from` (a read, or a decision's answer); an older one than shown is dropped. */
function takeAckCount(n, from) {
  if (typeof n !== 'number' || from < ackCountFrom) return
  ackCountRaw = n
  ackCountFrom = from
  recount()
}
/** The badge: the server's count, less the taps it may still count and plus the restores it may not. */
function recount() {
  if (typeof ackCountRaw !== 'number') return
  let n = ackCountRaw
  for (const key of ackWrites.hidden.keys()) {
    if (!ackWrites.isHidden(key, ackCountFrom)) continue
    if (key.startsWith(ACK_CAME)) n++
    else if (key.startsWith(ACK_KEY)) n--
  }
  autoAckCount.setData(Math.max(0, n))
}
/** A read of a list with what the taps changed and it may not have yet. */
function acksShown(where, rows) {
  if (!Array.isArray(rows)) return rows
  const list = ackLists[where]
  let out = rows.filter(
    (row) => !ackWrites.isHidden(ACK_KEY + row.name, list.from),
  )
  for (const [name, kept] of list.came) {
    if (!ackWrites.isHidden(ACK_CAME + name, list.from)) list.came.delete(name)
    else if (!out.some((r) => r.name === name)) {
      out = out.slice()
      out.splice(Math.min(kept.at, out.length), 0, kept.row)
    }
  }
  return out
}
/** The card leaves both lists and the badge at the tap: `done` inside its write, `back` puts it in its place again. */
function leaveAck(name) {
  const key = ACK_KEY + name
  ackWrites.show(ACK_CAME + name)
  ackWrites.hide(key)
  const spots = []
  for (const where of ['list', 'convo']) {
    ackLists[where].came.delete(name)
    const res = ackResource(where)
    const rows = res.data || []
    const at = rows.findIndex((r) => r.name === name)
    if (at === -1) continue
    spots.push({ where, at, row: rows[at] })
    res.setData(rows.filter((_, i) => i !== at))
  }
  recount()
  return {
    spots,
    done: () => ackWrites.leaves(key),
    back: once(() => {
      ackWrites.show(key)
      for (const { where, at, row } of spots) {
        const res = ackResource(where)
        const now = res.data || []
        if (now.some((r) => r.name === name)) continue
        const next = now.slice()
        next.splice(Math.min(at, next.length), 0, row)
        res.setData(next)
      }
      recount()
    }),
  }
}
/** A restore brings the card back where it was at the tap: `done` inside its write, `back` takes it off again. */
function joinAck(name, spots) {
  const key = ACK_CAME + name
  ackWrites.show(ACK_KEY + name)
  ackWrites.hide(key)
  for (const { where, at, row } of spots) {
    ackLists[where].came.set(name, { at, row })
    const res = ackResource(where)
    if (res.data) res.setData(res.data)
  }
  recount()
  return {
    done: () => ackWrites.leaves(key),
    back: once(() => {
      ackWrites.show(key)
      ackWrites.hide(ACK_KEY + name)
      ackWrites.leaves(ACK_KEY + name)
      for (const { where } of spots) {
        ackLists[where].came.delete(name)
        const res = ackResource(where)
        if (res.data?.some((r) => r.name === name))
          res.setData(res.data.filter((r) => r.name !== name))
      }
      recount()
    }),
  }
}
/** The lists' cards count themselves while mounted, so a refusal with a card to show it needs no toast. */
export function useAckCards(where) {
  onMounted(() => ackCards[where]++)
  onBeforeUnmount(() => ackCards[where]--)
}
function ackOnScreen(name) {
  return ['list', 'convo'].some(
    (where) =>
      ackCards[where] > 0 &&
      (ackResource(where).data || []).some((r) => r.name === name),
  )
}
/** «Deshacer» for `ACK_UNDO_MS`, then `go()`; returns «take it back», false once it left. */
function afterUndoWindow(name, go) {
  let timer = null
  const fire = (opts) => {
    if (ackWaiting.get(name) !== fire) return
    clearTimeout(timer)
    ackWaiting.delete(name)
    go(opts)
  }
  ackWaiting.set(name, fire)
  timer = setTimeout(fire, ACK_UNDO_MS)
  return () => {
    if (ackWaiting.get(name) !== fire) return false
    clearTimeout(timer)
    ackWaiting.delete(name)
    return true
  }
}
// The page going away (hidden when a phone switches apps, or closed) does not take a
// decision with it: what waits out its window leaves now, in its turn, as a keepalive write.
function sendWaitingAcks() {
  for (const fire of [...ackWaiting.values()]) fire({ keepalive: true })
  sendWaitingStages()
}
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', sendWaitingAcks)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') sendWaitingAcks()
  })
}
/** One toast per tap: what was asked, then what came of it. Once the person closed it, only a problem shows again. */
function ackToast(words, { asked = true, undo = null } = {}) {
  const state = { closed: false }
  const opts = {
    action: undo
      ? {
          label: __('Undo'),
          onClick: () => {
            // the window had just ended: the outcome still shows
            if (!undo()) state.closed = false
          },
        }
      : undefined,
    onDismiss: () => (state.closed = true),
  }
  const id = asked
    ? toast.loading(words, opts)
    : toast.success(words, { ...opts, duration: 8000 })
  const again = (kind, text, extra = {}) =>
    toast[kind](text, { id, action: undefined, ...extra })
  return {
    asked: (text) => !state.closed && again('loading', text),
    done: (text) => !state.closed && again('success', text, { duration: 4000 }),
    info: (text) => again('info', text, { duration: 6000 }),
    problem: (text) => again('error', text, { duration: 8000 }),
    close: () => toast.dismiss(id),
  }
}
/** The server said no (`reason`; `final` when sending again gives the same answer), or its answer never came: the card is back with why. */
function ackRefusedWith(name, kind, error, fallback, said) {
  const reason = answerLost(error)
    ? __('No connection')
    : errorText(error, fallback)
  const final = error?.exc_type === 'ReplyNotSendable'
  ackRefused.set(name, { kind, reason, final })
  if (ackOnScreen(name)) said.close()
  else said.problem(reason)
}
/** The acuse as a bubble in the open conversation's thread until the thread shows it (WhatsApp, from its strip). */
function ackBubble(name, row, body) {
  const strip = (autoAckForConvo.data || []).some((r) => r.name === name)
  const text = (body || row.draft_body || '').trim()
  const channel = String(row.channel || '').toLowerCase()
  if (!strip || channel !== 'whatsapp' || !activeDeal.value || !text)
    return () => {}
  let settle = null
  const outcome = new Promise((resolve) => (settle = resolve))
  queueSends(
    conversationKey(activeDealDoctype.value, activeDeal.value),
    [
      {
        message: text,
        to: row.to || '',
        match: { message: text, attach: null },
      },
    ],
    () => outcome,
  )
  let ended = false
  return (sent) => {
    if (ended) return
    ended = true
    settle([sent ? { ok: true } : { drop: true }])
  }
}
/** The conversation the acuse answers (read at the tap, while the strip still shows it): while its send is out, the conversation's next thread ping is this tab's own. */
function ackEcho(row) {
  const deal =
    row.reference_name ||
    ((autoAckForConvo.data || []).some((r) => r.name === row.name)
      ? activeDeal.value
      : null)
  return {
    begin: () => deal && ackEchoes.set(deal, Date.now() + 15000),
    // nothing of this tab's reaches the thread: the next ping is someone else's
    end: () => deal && ackEchoes.delete(deal),
  }
}
function ownAckEcho(payload) {
  const until = ackEchoes.get(payload?.deal)
  if (!until) return false
  ackEchoes.delete(payload.deal)
  return Date.now() < until
}

/** The card's send button: «Reintentar» after a refused send, none when sending again gives the same answer («Descartar» is what is left). */
export function ackApproveLabel(row) {
  const refused = ackRefused.get(row.name)
  if (refused?.kind === 'approve') return refused.final ? '' : __('Retry')
  return isHold(row) ? __('Apartar') : __('Aprobar y enviar')
}

/**
 * «Aprobar y enviar» («Apartar» on a hold) at the tap: the card leaves, the strip's acuse
 * shows in the thread and the toast reads «Enviando… · Deshacer». After the undo window the
 * approve is sent (the only path that messages the customer, through the role-gated
 * controller); its answer says how it ended. A refusal (the window closed, an opt-out, a
 * failed send) brings the card back with the server's reason and «Reintentar». A resend is
 * safe: the server answers a row that already went out instead of sending it twice.
 */
export function approveAutoAck(row, body) {
  const name = row.name
  const hold = isHold(row)
  ackRefused.delete(name)
  const bubble = ackBubble(name, row, body)
  const echo = ackEcho(row)
  const leave = leaveAck(name)
  const asked = hold ? __('Placing the hold…') : __('Sending…')
  let cancel = () => false
  const said = ackToast(asked, {
    undo: () => {
      if (!cancel()) return false
      leave.back()
      bubble(false)
      return true
    },
  })
  cancel = afterUndoWindow(name, ({ keepalive } = {}) => {
    said.asked(asked)
    send(keepalive)
  })
  function send(keepalive = false) {
    echo.begin()
    return ackWrites.run(
      async () => {
        try {
          const out = await sendKept(
            'doco_marketing.api.auto_reply.approve',
            { name, body: body || undefined },
            { keepalive },
          )
          leave.done()
          takeAckCount(out?.pending, ackWrites.readFrom() + 1)
          const elsewhere = out?.settled && !out.done
          const sent = !elsewhere && out?.notified !== false
          bubble(sent)
          if (!sent) echo.end()
          if (elsewhere) said.info(out.message)
          else if (hold) {
            const end = holdDone(out)
            if (end.ok) said.done(end.text)
            else said.problem(end.text)
          } else said.done(row.room ? __('Enviado') : __('Acuse enviado'))
          return out
        } catch (error) {
          leave.back()
          bubble(false)
          echo.end()
          ackRefusedWith(
            name,
            'approve',
            error,
            hold ? __('No se pudo apartar') : __('No se pudo enviar el acuse'),
            said,
          )
          return null
        }
      },
      { settle: false },
    )
  }
}

/**
 * «Descartar» («No apartar» on a hold) at the tap: the card leaves with «Descartado ·
 * Deshacer». A discard the server can take back is sent at once and «Deshacer» restores it;
 * «No apartar» (it tells the customer) and a row whose app cannot hear it come back wait
 * out the undo window instead. A refusal brings the card back with the server's reason.
 */
export function discardAutoAck(row) {
  const name = row.name
  const hold = isHold(row)
  ackRefused.delete(name)
  const leave = leaveAck(name)
  const fallback = __('No se pudo descartar')
  const answered = (out, said) => {
    leave.done()
    takeAckCount(out?.pending, ackWrites.readFrom() + 1)
    if (out?.settled && !out.done) said.info(out.message)
    else if (hold && out?.notified) said.done(__('Le avisamos al cliente'))
    else if (hold)
      said.problem(__('No se pudo avisar al cliente, escríbele por el chat'))
  }
  const write = (said, keepalive = false) =>
    ackWrites.run(
      async () => {
        try {
          const out = await sendKept(
            'doco_marketing.api.auto_reply.discard',
            { name },
            { keepalive },
          )
          answered(out, said)
          return out
        } catch (error) {
          leave.back()
          ackRefusedWith(name, 'discard', error, fallback, said)
          return null
        }
      },
      { settle: false },
    )
  if (row.restorable && !hold) {
    const said = ackToast(__('Dismissed'), {
      asked: false,
      undo: () => {
        restoreAutoAck(name, leave.spots)
        return true
      },
    })
    return write(said)
  }
  const asked = hold ? __('Telling the customer…') : __('Dismissed')
  let cancel = () => false
  const said = ackToast(asked, {
    asked: hold,
    undo: () => {
      if (!cancel()) return false
      leave.back()
      return true
    },
  })
  cancel = afterUndoWindow(name, ({ keepalive } = {}) => {
    // the window is over: the toast keeps what was asked without «Deshacer»
    if (hold) said.asked(asked)
    else said.done(asked)
    write(said, keepalive)
  })
}

/** «Deshacer» on «Descartado»: the card is back at the tap and the restore queues behind the discard; a refusal takes it off again and says why, a lost answer offers it again. */
function restoreAutoAck(name, spots) {
  ackRefused.delete(name)
  const join = joinAck(name, spots)
  return ackWrites.run(
    async () => {
      try {
        const out = await sendKept('doco_marketing.api.auto_reply.restore', {
          name,
        })
        join.done()
        takeAckCount(out?.pending, ackWrites.readFrom() + 1)
        return out
      } catch (error) {
        join.back()
        if (!answerLost(error))
          toast.error(errorText(error, __('It could not be undone.')))
        else
          toast.error(__('No connection'), {
            action: {
              label: __('Retry'),
              onClick: () => restoreAutoAck(name, spots),
            },
          })
        return null
      }
    },
    { settle: false },
  )
}

// Opening a Contact / Deal-360 page is a real route nav, so App.vue's
// <router-view :key="$route.fullPath"> unmounts Inbox.vue; on back it remounts and
// runs initInbox again. The module singletons would survive the remount, but a full
// reload would not — so we snapshot to sessionStorage and rehydrate on init. Either
// way the user lands back on the same conversation and pane, not an empty inbox.
const PERSIST_KEY = 'doco_inbox_state'
function persistInbox() {
  try {
    sessionStorage.setItem(
      PERSIST_KEY,
      JSON.stringify({
        deal: activeDeal.value,
        doctype: activeDealDoctype.value,
        unassigned: activeUnassigned.value,
        unassignedChannel: activeUnassignedChannel.value,
        view: mobileView.value,
        tab: activeTab.value,
        // back from a «Resolver» hand-off: still walking «Por responder»
        fromReplyQueue: fromReplyQueue.value,
      }),
    )
  } catch (e) {
    /* private mode / quota — persistence is best-effort */
  }
}
// snapshot on every selection/pane/tab change
watch(
  [
    activeDeal,
    activeDealDoctype,
    activeUnassigned,
    mobileView,
    activeTab,
    fromReplyQueue,
  ],
  persistInbox,
)

function restoreInbox() {
  let s = null
  try {
    s = JSON.parse(sessionStorage.getItem(PERSIST_KEY) || 'null')
  } catch (e) {
    s = null
  }
  if (s?.unassigned) {
    activeUnassigned.value = null // force selectUnassigned to re-load the orphan thread
    selectUnassigned(s.unassigned, s.unassignedChannel || 'whatsapp')
    if (s.view) mobileView.value = s.view
  } else if (s?.deal) {
    // Guard: the saved record may have been deleted since (a 404 storm otherwise —
    // get_communications / get_contact_card / get all 404). Verify it exists first.
    const doctype = s.doctype || 'CRM Deal'
    call('frappe.client.get_value', {
      doctype,
      filters: { name: s.deal },
      fieldname: 'name',
    })
      .then((r) => {
        if (!r?.name) {
          sessionStorage.removeItem(PERSIST_KEY)
          resetInbox()
          return
        }
        activeDeal.value = null // force selectDeal to re-load (it early-returns on same id)
        selectDeal(s.deal, doctype, { fromReplyQueue: !!s.fromReplyQueue })
        if (s.tab) activeTab.value = s.tab
        if (s.view) mobileView.value = s.view // restore the pane (e.g. context) they were on
      })
      .catch(() => {
        sessionStorage.removeItem(PERSIST_KEY)
        resetInbox()
      })
  } else {
    resetInbox()
  }
}

export function resetInbox() {
  activeDeal.value = null
  activeDealDoctype.value = 'CRM Deal'
  activeUnassigned.value = null
  activeUnassignedArchived.value = false
  activeCommentPost.value = null
  activeTab.value = 'conversation'
  mobileView.value = 'list' // back to the queue on (re)entry
  unassignedThread.data = null
  contactCard.data = null
}

export function reloadUnassigned() {
  // a read still out keeps the older generation, so its later answer is judged by it
  if (!unassigned.loading) orphanLists.unassigned.from = orphanWrites.readFrom()
  return unassigned
    .submit({ limit: 50 })
    .catch((error) => forgetRefused(error, () => unassigned.setData([])))
}

// The backend pages via start/limit; the SPA never did, so the queue was capped at the
// 50 most-recent. Accumulate pages into queueRows and append on scroll. queueReqId
// guards against out-of-order responses when the filter (search/channel) changes mid-fetch.
export const QUEUE_PAGE = 50
export const queueRows = ref([])
export const queueHasMore = ref(false)
export const queueLoadingMore = ref(false)
// Moves each time a page or a reload is over, whatever came of it: the list looks again at
// how near its end is. Its observers only tell of the end coming into reach or leaving it,
// and a page that lands, fails or is dropped with the end in reach is neither.
export const queueSettled = ref(0)
const MORE_RETRY_MS = 5000
let _queueStart = 0
let _queueReqId = 0
let _tail = null // the last row of the last page scrolled to, as the server sent it
let _replacing = 0 // the reload that is changing the whole list, while it is out

// ── Opening the list ──
// A conversation's place depends on what sits over it: the groups (Sin asignar,
// Comentarios) and, on a desktop, the chips with their counts. Each comes from a read
// of its own, and answers landing one by one would push the rows down each time. So an
// opening puts them on screen in one go, once the conversations and everything over them
// have answered. Until then the screen keeps what this person read last (this tab's
// memory, or the device's copy: utils/inboxKept) or, with nothing read yet, the list's
// shape. After PLACE_WAIT_MS the conversations wait no longer: a group still out keeps a
// header row (lateGroups), so its count lands in place.
const PLACE_WAIT_MS = 1500
export const opening = ref(false)
export const queueKnown = ref(false) // some answer, or a copy of one, is in queueRows
export const lateGroups = reactive(new Set())
let _openingId = 0
let _rowsAnswered = () => {}
let _landing = [] // what the opening's reads put on screen together
let _stillOut = new Set()

/** Begins an opening; answers `waitFor(read, group)`, for each read that decides where the rows go. */
function startOpening() {
  endOpening()
  const id = ++_openingId
  const out = new Set()
  let answered = false
  let late = false
  opening.value = true
  lateGroups.clear()
  _stillOut = out
  const check = () => {
    if (id !== _openingId || !opening.value) return
    if (answered && (late || !out.size)) endOpening()
  }
  setTimeout(() => {
    late = true
    check()
  }, PLACE_WAIT_MS)
  _rowsAnswered = () => {
    answered = true
    check()
  }
  return (read, group = Symbol('read')) => {
    out.add(group)
    const done = () => {
      out.delete(group)
      check()
    }
    // A failure still reaches the page as before (networkRecovery's notice).
    Promise.resolve(read).then(done, (error) => {
      done()
      throw error
    })
  }
}
function endOpening() {
  if (!opening.value) return
  for (const group of _stillOut)
    if (typeof group === 'string') lateGroups.add(group)
  for (const land of _landing.splice(0)) land()
  opening.value = false
  keepWhatIsAbove()
}
/** Puts an answer on screen with the opening's others, or now when there is none. */
function landTogether(show) {
  if (!opening.value) return show()
  return new Promise((done) => {
    _landing.push(() => done(show()))
    _rowsAnswered()
  })
}

// The person whose conversations are in this tab's memory.
let _memoryOf = null
/** Someone else signed in on this tab, or what this person may see changed: nothing read before is theirs. */
function forgetAnotherPerson() {
  const scope = currentScope()
  if (_memoryOf !== null && _memoryOf !== scope) forgetInbox()
  _memoryOf = scope
}
/** Whether the memory is still the signed-in person's: signing out sweeps the device's copies and then takes the page down, which must not write them again. */
function stillTheirs() {
  return _memoryOf === null || _memoryOf === currentScope()
}
function forgetInbox() {
  queueRows.value = []
  queueKnown.value = false
  queueHasMore.value = false
  queueFromCache.value = false
  for (const read of [
    unassigned,
    archived,
    cleared,
    commentPosts,
    commentCounts,
    channelCounts,
    replyQueue,
    snoozedCount,
    autoAckCount,
    conversationTags,
  ])
    read.setData(null)
}
/** A refusal takes back what was on screen from before; any other failure keeps it. */
function forgetRefused(error, forget) {
  if (refused(error)) forget()
  throw error
}

function queueView() {
  return viewKey({
    search: queueSearch.value,
    channel: queueChannel.value,
    snoozed: inboxTab.value === 'snoozed',
    tag: queueTag.value,
    ...queueFilterParams(),
  })
}
export const queueFromCache = ref(false)
sweepOldCopies()
/** The first opening of this tab starts from the device's copy. */
function drawKept() {
  if (queueKnown.value) return
  const rows = keptRows(queueView())
  if (rows) {
    queueRows.value = rows
    queueKnown.value = true
    queueFromCache.value = true
  }
  const above = keptAbove()
  for (const [read, answer] of [
    [unassigned, above.orphans],
    [commentPosts, above.comments],
    [commentCounts, above.commentCounts],
    [channelCounts, above.channels],
    [replyQueue, above.reply],
    [snoozedCount, above.snoozed],
    [autoAckCount, above.acks],
    [conversationTags, above.tags],
  ])
    if (answer !== undefined && answer !== null && !read.data)
      read.setData(answer)
}
/** Saves what sits over the conversations, for the next opening on this device. */
export function keepWhatIsAbove() {
  if (!queueKnown.value || !stillTheirs()) return
  const reply = replyQueue.data
  keepAbove({
    orphans: unassigned.data,
    // the group on Todos: the new comments, unsearched
    comments:
      commentStatus.value === 'New' && !commentSearch.value
        ? commentPosts.data
        : null,
    commentCounts: commentCounts.data,
    channels: channelCounts.data,
    reply: reply && {
      count: reply.count,
      overdue: reply.overdue,
      mine: reply.mine,
    },
    snoozed: snoozedCount.data,
    acks: autoAckCount.data,
    tags: conversationTags.data,
  })
}

function _rowKey(r) {
  return (r.ref_doctype || 'CRM Deal') + ':' + r.name
}
// A page read that started before a snooze or a resolve ended: the snoozed row stays
// off the list and the resolved one keeps its chip cleared. A stage the worker picked
// and the server has not answered yet stays on its row.
function shownRows(rows, from) {
  return rows
    .filter((r) => !tapWrites.isHidden(LIST_KEY + _rowKey(r), from))
    .map((r) =>
      tapWrites.isHidden(REPLY_KEY + _rowKey(r), from)
        ? { ...r, unread: false, waiting_secs: null }
        : r,
    )
    .map((r) => {
      const key = _rowKey(r)
      return stageShown.has(key) && stageShown.get(key) !== r.status
        ? { ...r, status: stageShown.get(key) }
        : r
    })
}

let _searchTimer = null
let _lastQueueFetch = 0
// merge=false (filter/search/user actions): REPLACE the list with the fresh first
// page — deliberate context switch, truncating deep scroll is correct.
// merge=true (realtime/catch-up): fresh first page moves to the top, previously
// loaded rows not in it are KEPT below — an inbound message must not throw away
// the operator's scrolled-in tail (the queue is offset-paged over a live-reordering
// list; see loadMoreQueue for the companion dedupe).
// opening=true (initInbox): the page lands with what sits over it. Anything else the
// person asks for ends an opening: it waits for nothing.
export function reloadQueue(opts = {}) {
  const merge = !!opts.merge
  const myId = ++_queueReqId
  if (!merge) {
    _replacing = myId
    _queueStart = 0
    _tail = null
  }
  if (!merge && !opts.opening) endOpening()
  const from = tapWrites.readFrom()
  const fromOrphan = orphanWrites.readFrom()
  const view = queueView()
  _lastQueueFetch = Date.now()
  return queue
    .submit({
      channel: queueChannel.value || undefined,
      search: queueSearch.value || undefined,
      snoozed: inboxTab.value === 'snoozed' ? 1 : undefined,
      tag: queueTag.value || undefined,
      ...queueFilterParams(),
      limit: QUEUE_PAGE,
      start: 0,
    })
    .then(() => {
      if (myId !== _queueReqId) return // a newer reload superseded this page
      const page = queue.data || []
      return landTogether(() => {
        if (myId !== _queueReqId) return
        const read = shownRows(page, from)
        const fresh = withQueueCame(read, fromOrphan)
        if (merge) {
          const freshKeys = new Set(fresh.map(_rowKey))
          queueRows.value = fresh.concat(
            queueRows.value.filter((r) => !freshKeys.has(_rowKey(r))),
          )
        } else {
          queueRows.value = fresh
        }
        // the page as the server cut it: a row hidden here (just snoozed) is not the end
        queueHasMore.value = page.length === QUEUE_PAGE
        queueFromCache.value = false
        queueKnown.value = true
        if (stillTheirs()) keepRows(view, read)
      })
    })
    .catch((error) => {
      forgetRefused(error, () => {
        forgetInbox()
        dropRows(view)
        dropAbove()
      })
    })
    .finally(() => {
      // An opening whose conversations could not be read ends too.
      if (myId === _queueReqId) _rowsAnswered()
      if (_replacing === myId) _replacing = 0
      queueSettled.value++
    })
}

// Debounced realtime refresh: message bursts (send+ack, multi-webhook) collapse
// into ONE merge-reload, and a direct reload that just ran suppresses it.
export const QUEUE_RELOAD_DEBOUNCE_MS = 2000
let _qrTimer = null
let _qrWaiters = []
export function scheduleQueueReload(onDone) {
  if (typeof onDone === 'function') _qrWaiters.push(onDone)
  clearTimeout(_qrTimer)
  _qrTimer = setTimeout(() => {
    const waiters = _qrWaiters
    _qrWaiters = []
    const notify = () => {
      for (const fn of waiters) fn()
    }
    if (Date.now() - _lastQueueFetch < 500) {
      notify()
      return // a reload just covered this burst
    }
    reloadQueue({ merge: true }).then(notify)
  }, QUEUE_RELOAD_DEBOUNCE_MS)
}

/** Patch the matching queue row locally on a WhatsApp insert so the list updates before the debounced merge reload. */
export function patchQueueFromWa(payload) {
  const name = payload?.reference_name
  if (!name) return false
  const doctype = payload.reference_doctype || 'CRM Deal'
  const key = doctype + ':' + name
  const idx = queueRows.value.findIndex((r) => _rowKey(r) === key)
  if (idx === -1) return false
  const prev = queueRows.value[idx]
  const isOpen =
    activeDeal.value === name && activeDealDoctype.value === doctype
  const incoming = payload.type === 'Incoming'
  const d = new Date()
  const p = (n) => String(n).padStart(2, '0')
  const nowStr = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
  const patch = {
    last_message_ts: nowStr,
    sort_ts: nowStr,
    ...(incoming
      ? {
          unread_dot: !isOpen,
          unread: !isOpen,
          waiting_secs: isOpen ? null : prev.waiting_secs ?? 0,
        }
      : {
          unread_dot: false,
          unread: false,
          waiting_secs: null,
        }),
  }
  const updated = { ...prev, ...patch }
  const next = queueRows.value.slice()
  next.splice(idx, 1)
  next.unshift(updated)
  queueRows.value = next
  return true
}

/** Patch a status-only WhatsApp update in an open unassigned thread with no server read. */
export function patchUnassignedStatus(payload) {
  if (!payload?.name || !payload?.status) return false
  const msgs = unassignedThread.data?.messages
  if (!Array.isArray(msgs)) return false
  const idx = msgs.findIndex((m) => m.name === payload.name)
  if (idx === -1 || msgs[idx].status === payload.status) return false
  const next = msgs.slice()
  next[idx] = { ...msgs[idx], status: payload.status }
  unassignedThread.data = { ...unassignedThread.data, messages: next }
  return true
}

/** Whether the next page may come before the person reaches the end: not on a slow line that is busy with something they are waiting for. */
export function mayLoadAhead(connection = globalThis.navigator?.connection) {
  const slow =
    connection?.saveData ||
    (connection?.effectiveType && connection.effectiveType !== '4g')
  const busy =
    opening.value ||
    [queue, unassigned, unassignedThread].some((read) => read.loading)
  return !(slow && busy)
}

// Fetch + append the next page. No-op while one is in flight, while the list is being
// replaced (its last row belongs to the list that goes) or when it is exhausted; a filter
// change (reloadQueue) bumps _queueReqId and drops a stale page.
export function loadMoreQueue() {
  if (!queueHasMore.value || queueLoadingMore.value || _replacing) return
  queueLoadingMore.value = true
  const start = _queueStart + QUEUE_PAGE
  const myId = _queueReqId
  // Keyset continuation: echo the last row's sort key so the next page resumes
  // AFTER it in sort order — offset pages over the live-reordering queue could
  // MISS rows that moved across the boundary (dedupe only fixed the duplicate
  // half of that bug). Falls back to offset when the tail lacks keys.
  // The server's last row, not the list's: every page then goes further down, even one
  // whose rows were all here already.
  const tail = _tail || queueRows.value[queueRows.value.length - 1]
  const from = tapWrites.readFrom()
  return queue
    .submit({
      channel: queueChannel.value || undefined,
      search: queueSearch.value || undefined,
      snoozed: inboxTab.value === 'snoozed' ? 1 : undefined,
      tag: queueTag.value || undefined,
      ...queueFilterParams(),
      limit: QUEUE_PAGE,
      start,
      cursor_ts: tail?.sort_ts || undefined,
      cursor_name: tail?.sort_ts ? tail.name : undefined,
      cursor_rank: tail?.sort_ts ? tail.sort_rank || 1 : undefined,
    })
    .then(() => {
      queueLoadingMore.value = false
      queueSettled.value++
      if (myId !== _queueReqId) return // filter changed mid-flight — discard this page
      _queueStart = start
      _tail = queue.data?.at(-1) || tail
      // DEDUPE on append: pages are offset slices of a list that reorders live
      // (an inbound message moves its row up), so a row crossing the page
      // boundary between fetches arrives twice — showed as duplicated
      // conversations in prod.
      const seen = new Set(queueRows.value.map(_rowKey))
      queueRows.value = queueRows.value.concat(
        shownRows(queue.data || [], from).filter((r) => !seen.has(_rowKey(r))),
      )
      queueHasMore.value = (queue.data || []).length === QUEUE_PAGE
    })
    .catch((error) => {
      queueLoadingMore.value = false
      // asked again by itself while the end is still in reach; a refusal is an answer
      if (!refused(error)) setTimeout(() => queueSettled.value++, MORE_RETRY_MS)
    })
}
export function onSearchInput(v) {
  queueSearch.value = v
  clearTimeout(_searchTimer)
  _searchTimer = setTimeout(reloadQueue, 300)
}
// (x) on the searchbox: empty + reload NOW — skipping the 300ms debounce so the
// full queue is back before the user's eye returns to the list.
export function clearQueueSearch() {
  clearTimeout(_searchTimer)
  if (!queueSearch.value) return
  queueSearch.value = ''
  reloadQueue()
}
export function setQueueChannel(ch) {
  queueChannel.value = ch
  reloadQueue()
}

// «Resolver» to open again on a conversation when the worker comes back from a guard's
// screen (Contactos «Registrar cliente», Encuestas setup: ?resolve=1). It stays until the
// sheet closes, so a header rebuilt while the inbox settles still opens it.
export const resolveRequest = ref(null)
export function resolveRequested(doctype, name) {
  const asked = resolveRequest.value
  return !!asked && !!name && asked.name === name && asked.doctype === doctype
}

export function selectDeal(name, doctype = 'CRM Deal', opts = {}) {
  // a conversion still on its way: its row opens the chat it came from
  const moving = provisional.get(name)
  if (moving) {
    selectUnassigned(moving.id, moving.channel)
    return
  }
  activeUnassigned.value = null // leaving the triage view
  activeCommentPost.value = null
  mobileView.value = 'thread' // mobile: advance the stack to the conversation
  if (opts.resolve) resolveRequest.value = { doctype, name }
  else if (resolveRequest.value && !resolveRequested(doctype, name))
    resolveRequest.value = null
  // Opened from «Por responder»: the worker is there to answer, so the conversation
  // shows first and «Resolver y siguiente» walks the queue.
  fromReplyQueue.value = !!opts.fromReplyQueue
  if (activeDeal.value === name && activeDealDoctype.value === doctype) {
    if (opts.fromReplyQueue) activeTab.value = 'conversation'
    return
  }
  activeDeal.value = name
  activeDealDoctype.value = doctype
  // A chat opens on its messages, as WhatsApp does; on a desktop a deal nobody has
  // written in starts on its summary.
  const talked = queueRows.value.some(
    (x) =>
      x.name === name &&
      (x.ref_doctype || 'CRM Deal') === doctype &&
      x.last_message_ts,
  )
  activeTab.value =
    doctype === 'CRM Deal' && !opts.fromReplyQueue && !isMobile.value && !talked
      ? 'overview'
      : 'conversation'
  loadContactCard()
  loadAutoAckForConvo(doctype, name) // surface any pending auto-ack to approve in context
  // mark read: clear the red unread dot optimistically, persist in background.
  const r = queueRows.value.find(
    (x) => x.name === name && (x.ref_doctype || 'CRM Deal') === doctype,
  )
  if (r) {
    r.unread_dot = false
    r.reactivated = false // ⏰ chip clears on open, same read receipt
  }
  markRead(doctype, name)
}

export async function markRead(doctype, name) {
  if (!doctype || !name) return
  try {
    await call('doco_marketing.api.inbox.mark_read', {
      reference_doctype: doctype,
      reference_name: name,
    })
  } catch (e) {
    /* read-state is best-effort; never block the UI on it */
  }
}

// «Resolver sin preguntar» (the chip's × and the row swipe): close the reply flag without
// replying and without asking the customer anything. A later inbound message re-raises it.
export function clearResponder(doctype, name) {
  if (!doctype || !name) return Promise.resolve(null)
  return resolveConversation(doctype, name, { ask: false })
}

// What «Resolver» will do here: ask «¿Cómo te atendimos?», or why not and the way out.
export function resolvePreview(doctype, name) {
  return call('doco_marketing.api.inbox.resolve_preview', {
    reference_doctype: doctype,
    reference_name: name,
  })
}

// «Resolver»'s preview is read before the sheet opens (with a conversation owed an answer,
// or when a finger heads for «Resolver»), so the sheet draws it at the tap. A message in or
// out drops it; what is left stale the server's seen check refuses on «Resolver».
const PREVIEW_FRESH_MS = 60_000
const PREVIEWS_KEPT = 50
const previews = new Map()
/** The preview in memory for this conversation, or null. */
export function keptPreview(doctype, name) {
  return previews.get(convKey(doctype, name))?.data || null
}
/** The preview: from memory while fresh, else one read (shared with a read already on its way). */
export function readResolvePreview(doctype, name, { fresh = false } = {}) {
  const key = convKey(doctype, name)
  const kept = previews.get(key)
  if (kept?.asking) return kept.asking
  if (kept?.data && !fresh && Date.now() - kept.at < PREVIEW_FRESH_MS)
    return Promise.resolve(kept.data)
  const asking = resolvePreview(doctype, name).then(
    (data) => {
      if (previews.get(key)?.asking === asking)
        previews.set(key, { data, at: Date.now() })
      return data
    },
    (error) => {
      if (previews.get(key)?.asking === asking) {
        if (kept?.data) previews.set(key, { data: kept.data, at: kept.at })
        else previews.delete(key)
      }
      throw error
    },
  )
  previews.delete(key)
  previews.set(key, { data: kept?.data || null, at: kept?.at || 0, asking })
  if (previews.size > PREVIEWS_KEPT)
    previews.delete(previews.keys().next().value)
  return asking
}
/** Read the preview ahead of the tap; a failure waits for the sheet to say it. */
export function prefetchResolvePreview(doctype, name) {
  if (!doctype || !name) return
  readResolvePreview(doctype, name).catch(() => {})
}
/** The worker left for a guard's screen (Contactos, Encuestas): what it said there may change. */
export function forgetResolvePreview(doctype, name) {
  previews.delete(convKey(doctype, name))
}
// A message in or out of this conversation: its preview is read again while it is open.
function previewMoved(name) {
  for (const doctype of ['CRM Deal', 'CRM Lead']) {
    const had = previews.delete(convKey(doctype, name))
    if (had && activeDeal.value === name && activeDealDoctype.value === doctype)
      prefetchResolvePreview(doctype, name)
  }
}
watch(lastSendAt, () => activeDeal.value && previewMoved(activeDeal.value))

// A lost answer (no connection, a server fault) goes again with the same request id: the
// server answers a repeat from its receipt. A refusal with a reason never goes again.
const RESEND_MS = [1500, 4000]
function answerLost(error) {
  const status = Number(error?.status || 0)
  return (
    status >= 500 ||
    error instanceof TypeError ||
    globalThis.navigator?.onLine === false
  )
}
/** `keepalive`: the page is going away, so each try is a request that outlives it. */
async function sendKept(method, request, { keepalive = false } = {}) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await (keepalive
        ? postKeepalive(method, request)
        : call(method, request))
    } catch (error) {
      if (!answerLost(error) || attempt >= RESEND_MS.length) throw error
      await new Promise((resolve) => setTimeout(resolve, RESEND_MS[attempt]))
    }
  }
}
function once(fn) {
  let done = false
  return () => {
    if (done) return
    done = true
    fn()
  }
}

/** «Por responder» without the conversation and its counts one less → what puts it back in its place. */
function leaveReplyQueue(doctype, name) {
  const key = REPLY_KEY + convKey(doctype, name)
  const data = replyQueue.data
  const rows = data?.conversations || []
  const at = rows.findIndex(isRow(doctype, name))
  if (at === -1) return () => {}
  const row = rows[at]
  tapWrites.hide(key)
  replyQueue.setData(
    shiftCounts(
      { ...data, conversations: rows.filter((_, i) => i !== at) },
      row,
      -1,
    ),
  )
  return once(() => {
    tapWrites.show(key)
    const now = replyQueue.data
    const list = now?.conversations || []
    if (!now || list.some(isRow(doctype, name))) return
    const next = list.slice()
    next.splice(Math.min(at, next.length), 0, row)
    replyQueue.setData(shiftCounts({ ...now, conversations: next }, row, 1))
  })
}
/** The conversation's row in the list loses its «Responder» chip → what gives it back. */
function clearChip(doctype, name) {
  const row = queueRows.value.find(isRow(doctype, name))
  if (!row) return () => {}
  const before = { unread: row.unread, waiting_secs: row.waiting_secs }
  _patchQueueRow(doctype, name, { unread: false, waiting_secs: null })
  return once(() => _patchQueueRow(doctype, name, before))
}
/** The conversation leaves the list → what puts it back in its place. */
function leaveList(doctype, name) {
  const key = LIST_KEY + convKey(doctype, name)
  const at = queueRows.value.findIndex(isRow(doctype, name))
  tapWrites.hide(key)
  const row = at === -1 ? null : queueRows.value[at]
  if (row) queueRows.value = queueRows.value.filter((_, i) => i !== at)
  return once(() => {
    tapWrites.show(key)
    if (!row || queueRows.value.some(isRow(doctype, name))) return
    const next = queueRows.value.slice()
    next.splice(Math.min(at, next.length), 0, row)
    queueRows.value = next
  })
}

// After a resolve the counts come from its answer, unless another write is still to come.
function applyReplyCounts(counts) {
  const data = replyQueue.data
  if (!data || !counts || tapWrites.queued > 1) return
  replyQueue.setData({
    ...data,
    count: counts.count,
    overdue: counts.overdue,
    mine: counts.mine,
  })
}

/** The customer as the inbox lists them, cut to fit a toast: their name, else their number. */
function customerOf(doctype, name) {
  const row =
    (replyQueue.data?.conversations || []).find(isRow(doctype, name)) ||
    queueRows.value.find(isRow(doctype, name))
  const who =
    displayName(row?.contact_name, doctype, { fallback: '' }) ||
    (row?.mobile_no ? formatPhone(row.mobile_no) : '')
  return who.length > 24 ? who.slice(0, 23).trimEnd() + '…' : who
}

/**
 * «Ver el mensaje nuevo»: the conversation whose resolve was refused, open on its newest
 * messages, walked the way the worker was walking when they tapped «Resolver».
 */
export function openNewMessage(doctype, name, { walking = false } = {}) {
  const router = appRouter()
  if (router && router.currentRoute.value?.name !== 'Inbox') {
    router.push({
      name: 'Inbox',
      query: { deal: name, doctype, ...(walking ? { tab: REPLY_TAB } : {}) },
    })
    return
  }
  selectDeal(name, doctype, { fromReplyQueue: walking })
  activeTab.value = 'conversation'
  mobileView.value = 'thread'
  reloadThread(doctype, name)
}

/**
 * «Resolver» at the tap: the conversation leaves «Por responder» and its count, its chip
 * clears in the list, and the write queues behind the others (`announce` says so in a
 * toast). The answer carries «Por responder»'s counts. A refusal (the customer wrote
 * meanwhile, no permission) puts the row back with the server's reason; a lost answer
 * goes again with the same request id. Resolves to the answer, or null when nothing was
 * resolved.
 */
export function resolveConversation(doctype, name, opts = {}) {
  const ask = Boolean(opts.ask)
  const request = {
    reference_doctype: doctype,
    reference_name: name,
    ask: ask ? 1 : 0,
    request_id: opts.requestId || newRequestId(),
  }
  if (opts.seen) request.seen = opts.seen
  const key = REPLY_KEY + convKey(doctype, name)
  // a refusal may come once the worker is on the next customer: it names this one
  const who = customerOf(doctype, name)
  const walking = fromReplyQueue.value
  const putBack = [leaveReplyQueue(doctype, name), clearChip(doctype, name)]
  const back = () => putBack.forEach((fn) => fn())
  previews.delete(convKey(doctype, name))
  const said = opts.announce
    ? toast.success(
        ask
          ? __(
              'Resolved. We will ask how we did once a manager approves the message.',
            )
          : __('Conversation resolved.'),
      )
    : undefined
  return tapWrites.run(
    async () => {
      let out
      try {
        out = await sendKept('doco_marketing.api.inbox.resolve', request)
      } catch (error) {
        if (answerLost(error) && (await resolvedMeanwhile(doctype, name))) {
          tapWrites.leaves(key)
          clearedChanged()
          return { ok: true, cleared: true, asked: false, replayed: true }
        }
        back()
        toast.error(
          errorText(error, __('Could not resolve the conversation.')),
          {
            id: said,
            action: answerLost(error)
              ? {
                  label: __('Retry'),
                  onClick: () =>
                    resolveConversation(doctype, name, {
                      ...opts,
                      requestId: request.request_id,
                      announce: false,
                    }),
                }
              : undefined,
          },
        )
        return null
      }
      if (resolveRefused(out)) {
        back()
        const notice = out.notice || {}
        const step = (notice.actions || []).find((a) => a.kind === 'call')
        // the worker has moved on: who and why in a few words, the way back under it
        const wrote = who
          ? __('{0} wrote again.', [who])
          : __('The customer wrote again.')
        toast.error(
          notice.code === 'new_message'
            ? wrote
            : notice.message || __('Could not resolve the conversation.'),
          {
            id: said,
            duration: 10000,
            action: {
              label:
                step?.target === 'show_message'
                  ? step.label
                  : __('See the new message'),
              onClick: () => openNewMessage(doctype, name, { walking }),
            },
          },
        )
        return out
      }
      tapWrites.leaves(key)
      clearedChanged() // the next open of «Limpiados» reads it again
      applyReplyCounts(out?.reply_queue)
      // Another question to this number got in first: the toast says why none goes out.
      if (said !== undefined && ask && !out?.asked && out?.notice?.message)
        toast.info(out.notice.message, { id: said })
      return out
    },
    { settle: false },
  )
}
// A resolve whose answer was lost three times: «Por responder» read once more says
// whether it went in (the conversation is no longer owed an answer).
async function resolvedMeanwhile(doctype, name) {
  const from = tapWrites.readFrom()
  try {
    const out = await call('doco_marketing.api.inbox.get_reply_queue', {
      limit: 50,
      mine: replyMine.value ? 1 : 0,
    })
    const rows = out?.conversations || []
    if (rows.some(isRow(doctype, name)) || rows.length >= 50) return false
    replyReadFrom = from
    replyQueue.setData(out)
    return true
  } catch {
    return false
  }
}
/** After resolving, «Siguiente» at once: the next conversation still owed an answer from «Por responder» in memory, or back to the list when nobody else is waiting. */
export function openNextToAnswer(doctype, name) {
  const next = nextReplyRow(replyQueue.data?.conversations || [], doctype, name)
  if (next) {
    selectDeal(next.name, next.ref_doctype || 'CRM Deal', {
      fromReplyQueue: true,
    })
    return next
  }
  fromReplyQueue.value = false
  activeDeal.value = null
  if (inboxTab.value !== REPLY_TAB) setInboxTab(REPLY_TAB)
  else if ((replyQueue.data?.count || 0) > 0) reloadReplyQueue()
  mobileView.value = 'list'
  return null
}

// 💤 What the worker set and the server has not read back yet: conversation → when it
// comes back ('' when it was brought back now). The header's alarm reads it first.
export const snoozeShown = reactive(new Map())
/** When the conversation comes back (what the worker set, else its row's own date), or null when it is not snoozed now. */
function snoozedUntil(doctype, name, row = null) {
  const key = convKey(doctype, name)
  const until = snoozeShown.has(key)
    ? snoozeShown.get(key)
    : (row || queueRows.value.find(isRow(doctype, name)))?.snoozed_until
  const at = until ? parseServerDate(until) : null
  return at && at > new Date() ? at : null
}
/** The conversation is snoozed now: what the worker set, else its row's own date. */
export function isSnoozedNow(doctype, name, row = null) {
  return !!snoozedUntil(doctype, name, row)
}
/**
 * «10:41 a.m.» today, «lun 9:00 a.m.» this week, «21 dic, 9:00 a.m.» later, in the shop's
 * locale, with no-break spaces so a narrow toast wraps the sentence around the date whole.
 */
export function snoozeUntilLabel(until, now = new Date()) {
  const time = { hour: 'numeric', minute: '2-digit' }
  let label
  if (until.toDateString() === now.toDateString())
    label = formatLocaleDateTime(until, time)
  else if (until - now < 6 * 86400000)
    label = formatLocaleDateTime(until, { weekday: 'short', ...time })
  else
    label = formatLocaleDateTime(until, {
      day: 'numeric',
      month: 'short',
      ...time,
    })
  return label.replace(/ /g, '\u00a0')
}
function showSnooze(doctype, name, until) {
  const key = convKey(doctype, name)
  const had = snoozeShown.has(key)
  const before = snoozeShown.get(key)
  snoozeShown.set(key, until ? until.toISOString() : '')
  return once(() =>
    had ? snoozeShown.set(key, before) : snoozeShown.delete(key),
  )
}
function patchSnoozeRow(doctype, name, until) {
  const row = queueRows.value.find(isRow(doctype, name))
  if (!row) return () => {}
  const before = row.snoozed_until ?? null
  _patchQueueRow(doctype, name, {
    snoozed_until: until ? until.toISOString() : null,
  })
  return once(() => _patchQueueRow(doctype, name, { snoozed_until: before }))
}
function shiftSnoozed(by) {
  if (!by) return () => {}
  const move = (step) =>
    snoozedCount.setData(Math.max(0, (snoozedCount.data || 0) + step))
  move(by)
  return once(() => move(-by))
}
// After a (un)snooze the «Pospuestas» count comes from its answer, unless another write is still to come.
function applySnoozed(count) {
  if (typeof count === 'number' && tapWrites.queued <= 1)
    snoozedCount.setData(count)
}
function failed(error, fallback, said, retry) {
  toast.error(errorText(error, fallback), {
    id: said,
    action: answerLost(error)
      ? { label: __('Retry'), onClick: retry }
      : undefined,
  })
}

/**
 * «Posponer» at the tap: the conversation leaves the list and «Por responder», «Pospuestas»
 * counts it, and the toast offers «Deshacer». The write queues with its request id (its
 * realtime echo is skipped) and answers the count. A refusal (a past date, no permission)
 * brings the row back with the reason. «Deshacer» on «Conversación reactivada» comes here
 * with `undo`, which puts the rows back where the reactivation took them.
 */
export function snoozeConversation(doctype, name, until, opts = {}) {
  const key = convKey(doctype, name)
  const undo = opts.undo || null
  // `snoozed`: the caller's own reading (the header knows the row it shows)
  const was = opts.snoozed ?? isSnoozedNow(doctype, name)
  const inSnoozed = inboxTab.value === 'snoozed'
  const putBack = undo
    ? []
    : [
        inSnoozed
          ? patchSnoozeRow(doctype, name, until)
          : leaveList(doctype, name),
        leaveReplyQueue(doctype, name),
        shiftSnoozed(was ? 0 : 1),
        showSnooze(doctype, name, until),
      ]
  undo?.()
  const back = () => putBack.forEach((fn) => fn())
  const request = {
    doctype,
    name,
    until_epoch: until.getTime(),
    request_id: opts.requestId || newRequestId(),
  }
  // «Deshacer» says nothing more: the row coming back is the answer
  const said = undo
    ? undefined
    : toast.success(__('Snoozed until {0}', [snoozeUntilLabel(until)]), {
        duration: 8000,
        action: {
          label: __('Undo'),
          onClick: () => unsnoozeConversation(doctype, name, { undo: back }),
        },
      })
  return tapWrites.run(
    async () => {
      try {
        const out = await sendKept(
          'doco_marketing.api.inbox.snooze_conversation',
          request,
        )
        tapWrites.leaves(LIST_KEY + key)
        tapWrites.leaves(REPLY_KEY + key)
        applySnoozed(out?.snoozed)
        return out
      } catch (error) {
        back()
        // «Deshacer» has no picture of the reactivation to restore: the lists are read again.
        if (undo) {
          reloadQueue({ merge: true })
          snoozedCount.fetch()
        }
        failed(error, __('Could not snooze the conversation.'), said, () =>
          snoozeConversation(doctype, name, until, {
            requestId: request.request_id,
            snoozed: was,
          }),
        )
        return null
      }
    },
    { settle: false },
  )
}

/**
 * «Reactivar ahora», and the snooze toast's «Deshacer» (`undo` puts the rows back where the
 * snooze took them): at the tap, queued with its request id, answering the count. Its own
 * toast offers «Deshacer» back to the date the conversation had, while that is still ahead.
 * A refusal says why and reads the list again.
 */
export function unsnoozeConversation(doctype, name, opts = {}) {
  const key = convKey(doctype, name)
  const undo = opts.undo || null
  const was = opts.snoozed ?? isSnoozedNow(doctype, name, opts.row)
  const until = undo ? null : snoozedUntil(doctype, name, opts.row)
  const inSnoozed = inboxTab.value === 'snoozed'
  const putBack = undo
    ? []
    : [
        inSnoozed
          ? leaveList(doctype, name)
          : patchSnoozeRow(doctype, name, null),
        shiftSnoozed(was ? -1 : 0),
        showSnooze(doctype, name, null),
      ]
  undo?.()
  const back = () => putBack.forEach((fn) => fn())
  const request = {
    doctype,
    name,
    request_id: opts.requestId || newRequestId(),
  }
  // «Deshacer» says nothing more: the row coming back is the answer
  const said = undo
    ? undefined
    : toast.success(
        __('Conversation reactivated'),
        until
          ? {
              duration: 8000,
              action: {
                label: __('Undo'),
                onClick: () =>
                  snoozeConversation(doctype, name, until, {
                    undo: back,
                    snoozed: false,
                  }),
              },
            }
          : undefined,
      )
  return tapWrites.run(
    async () => {
      try {
        const out = await sendKept(
          'doco_marketing.api.inbox.unsnooze_conversation',
          request,
        )
        tapWrites.leaves(LIST_KEY + key)
        applySnoozed(out?.snoozed)
        return out
      } catch (error) {
        back()
        // «Deshacer» has no picture of the snooze to restore: the lists are read again.
        if (undo) {
          reloadQueue({ merge: true })
          snoozedCount.fetch()
        }
        failed(error, __('Could not reactivate the conversation.'), said, () =>
          unsnoozeConversation(doctype, name, {
            requestId: request.request_id,
            snoozed: was,
          }),
        )
        return null
      }
    },
    { settle: false },
  )
}

export function loadContactCard() {
  if (!activeDeal.value) {
    contactCard.data = null
    return
  }
  fromPage(contactCard, 'doco_marketing.api.inbox.get_contact_card', {
    reference_doctype: activeDealDoctype.value,
    reference_name: activeDeal.value,
  })
}

// Inline-save one field to the exact doc the resolver named (the deal/lead, the
// linked Customer, or its Address). Real wiring via the permission-checked
// frappe.client.set_value; then refresh the card + queue so the change shows.
export async function saveContactField(doctype, name, fieldname, value) {
  if (!doctype || !name || !fieldname) return
  await call('frappe.client.set_value', { doctype, name, fieldname, value })
  loadContactCard()
  reloadQueue()
}

export function selectUnassigned(id, channel = 'whatsapp', isArchived = false) {
  activeDeal.value = null // orphan threads have no deal/context panel
  activeCommentPost.value = null
  activeUnassigned.value = id
  activeUnassignedChannel.value = channel
  activeUnassignedArchived.value = isArchived // archived orphan → header offers Desarchivar
  mobileView.value = 'thread' // mobile: advance the stack to the orphan thread
  unassignedThread.submit(
    channel === 'messenger' ? { psid: id } : { phone: id },
  )
  loadSuggestions()
}

// Auto-suggested existing Contact/Lead/Deal matches for the open orphan (by name +
// number). Surfaced as one-tap link chips — NEVER auto-linked.
export const suggestions = createResource({
  url: 'doco_marketing.api.inbox.suggest_link_targets',
})
export function loadSuggestions() {
  if (!activeUnassigned.value) {
    suggestions.data = []
    return
  }
  suggestions.submit({
    channel: activeUnassignedChannel.value,
    identifier: activeUnassigned.value,
  })
}

// «+ Cliente»'s ERPNext choices (customer group, territory, SAT regime, CFDI use).
export const captureOptions = createResource({
  url: 'doco_marketing.api.inbox.get_capture_options',
  cache: 'inbox-capture-options',
  auto: false,
})

// «Sin asignar»: «Archivar», «Desarchivar», a conversion («+ Trato», «+ Prospecto»,
// «+ Cliente»), «Vincular» and a Messenger reply answer on the screen at the tap. Their
// writes queue one behind the other and no list is read after them: a list read that
// started before a write ended keeps what the tap showed (a row that left stays off, one
// that came stays on; the latest tap on a chat wins). A refusal puts the screen back and
// says why. (Their queue, orphanWrites, sits with the header's above.)

/** An orphan chat's key: its PSID, the number's last ten digits, or the user id of who hides it. */
export function orphanKeyOf(channel, id) {
  return channel === 'messenger'
    ? `messenger:${id || ''}`
    : `whatsapp:${peerKey(id)}`
}
function orphanRowKey(row) {
  return orphanKeyOf(
    row?.last_channel === 'messenger' ? 'messenger' : 'whatsapp',
    orphanId(row),
  )
}
const sameOrphan = (key) => (row) => orphanRowKey(row) === key
const openOrphanKey = () =>
  activeUnassigned.value
    ? orphanKeyOf(activeUnassignedChannel.value, activeUnassigned.value)
    : ''

// Each orphan list: the write generation its last read started at, and the rows taps brought in.
const orphanLists = {
  unassigned: { from: 0, came: new Map() },
  archived: { from: 0, came: new Map() },
}
const orphanList = (name) => (name === 'archived' ? archived : unassigned)
/** «Sin asignar» lists the newest message first; «Archivados» the one archived last. */
function placeOrphan(name, rows, row) {
  if (name === 'archived') return [row, ...rows]
  const ts = row.last_message_ts || ''
  const at = rows.findIndex((r) => (r.last_message_ts || '') < ts)
  return at === -1
    ? [...rows, row]
    : [...rows.slice(0, at), row, ...rows.slice(at)]
}
/** A read of an orphan list with the taps it does not have yet. */
function orphansShown(name, rows) {
  if (!Array.isArray(rows)) return rows
  const list = orphanLists[name]
  let out = rows.filter(
    (row) =>
      !orphanWrites.isHidden(`${name}:gone:${orphanRowKey(row)}`, list.from),
  )
  for (const [key, row] of list.came) {
    if (!orphanWrites.isHidden(`${name}:came:${key}`, list.from))
      list.came.delete(key)
    else if (!out.some(sameOrphan(key))) out = placeOrphan(name, out, row)
  }
  return out
}
/** The chat leaves list `name` at the tap: its row, `done` inside its write, `back` on a refusal. */
function leaveOrphans(name, key) {
  const res = orphanList(name)
  const tag = `${name}:gone:${key}`
  orphanLists[name].came.delete(key)
  orphanWrites.show(`${name}:came:${key}`)
  orphanWrites.hide(tag)
  const rows = res.data || []
  const at = rows.findIndex(sameOrphan(key))
  const row = at === -1 ? null : rows[at]
  if (row) res.setData(rows.filter((_, i) => i !== at))
  return {
    row,
    done: () => orphanWrites.leaves(tag),
    back: once(() => {
      orphanWrites.show(tag)
      const now = res.data
      if (!row || !now || now.some(sameOrphan(key))) return
      const next = now.slice()
      next.splice(Math.min(at, next.length), 0, row)
      res.setData(next)
    }),
  }
}
/** The chat joins list `name` at the tap (a list never read shows it once read). */
function joinOrphans(name, row) {
  if (!row) return { done: () => {}, back: () => {} }
  const key = orphanRowKey(row)
  const res = orphanList(name)
  const tag = `${name}:came:${key}`
  orphanWrites.show(`${name}:gone:${key}`)
  orphanWrites.hide(tag)
  orphanLists[name].came.set(key, row)
  if (res.data) res.setData(res.data)
  return {
    done: () => orphanWrites.leaves(tag),
    back: once(() => {
      orphanWrites.show(tag)
      orphanLists[name].came.delete(key)
      if (res.data?.some(sameOrphan(key)))
        res.setData(res.data.filter((r) => !sameOrphan(key)(r)))
    }),
  }
}
/** The chat's row in «Sin asignar» takes `patch` → what gives the row back. */
function patchOrphan(key, patch) {
  const rows = unassigned.data || []
  const at = rows.findIndex(sameOrphan(key))
  if (at === -1) return () => {}
  const before = rows[at]
  unassigned.setData(rows.map((r, i) => (i === at ? { ...r, ...patch } : r)))
  return once(() => {
    const now = unassigned.data || []
    const i = now.findIndex(sameOrphan(key))
    if (i !== -1) unassigned.setData(now.map((r, j) => (j === i ? before : r)))
  })
}
/** The open chat closes (back to the list) → what opens it again, while nothing else was opened. */
function closeOrphan(key) {
  if (openOrphanKey() !== key) return () => {}
  const was = {
    id: activeUnassigned.value,
    channel: activeUnassignedChannel.value,
    archived: activeUnassignedArchived.value,
    thread: unassignedThread.data,
    view: mobileView.value,
  }
  activeUnassigned.value = null
  activeUnassignedArchived.value = false
  unassignedThread.data = null
  mobileView.value = 'list'
  return once(() => {
    if (activeUnassigned.value || activeDeal.value || activeCommentPost.value)
      return
    activeUnassigned.value = was.id
    activeUnassignedChannel.value = was.channel
    activeUnassignedArchived.value = was.archived
    unassignedThread.data = was.thread
    mobileView.value = was.view
  })
}

/**
 * «Archivar» at the tap: the chat closes, its row leaves «Sin asignar» (and joins
 * «Archivados»), and the toast offers «Deshacer». The write queues; no list is read after
 * it. A refusal (a private number) puts the row back, opens the chat again and says why.
 */
export function archiveOrphan(channel, identifier) {
  const key = orphanKeyOf(channel, identifier)
  const live = leaveOrphans('unassigned', key)
  const kept = joinOrphans('archived', live.row)
  const putBack = [live.back, kept.back, closeOrphan(key)]
  const back = () => putBack.forEach((fn) => fn())
  const said = toast.success(__('Archived', null, 'Conversación'), {
    duration: 8000,
    action: {
      label: __('Undo'),
      onClick: () =>
        unarchiveOrphan(channel, identifier, { undo: back, row: live.row }),
    },
  })
  return orphanWrites.run(
    async () => {
      try {
        const out = await sendKept('doco_marketing.api.inbox.archive_orphan', {
          channel,
          identifier,
        })
        live.done()
        kept.done()
        return out
      } catch (error) {
        back()
        failed(error, __('Could not archive the conversation.'), said, () =>
          archiveOrphan(channel, identifier),
        )
        return null
      }
    },
    { settle: false },
  )
}

/**
 * «Desarchivar» at the tap: the row leaves «Archivados» for «Sin asignar» and the open chat
 * offers «Archivar» again. «Deshacer» on «Archivada» comes here with `undo`,
 * which puts the row and the chat back where the archive took them. A refusal says why.
 */
export function unarchiveOrphan(channel, identifier, opts = {}) {
  const key = orphanKeyOf(channel, identifier)
  const undo = opts.undo || null
  undo?.()
  const shelf = leaveOrphans('archived', key)
  const row =
    shelf.row ||
    opts.row ||
    (unassigned.data || []).find(sameOrphan(key)) ||
    null
  const live = joinOrphans('unassigned', row)
  const open = openOrphanKey() === key
  const wasArchived = open && activeUnassignedArchived.value
  if (open) activeUnassignedArchived.value = false
  const back = () => {
    shelf.back()
    live.back()
    if (open && openOrphanKey() === key)
      activeUnassignedArchived.value = wasArchived
  }
  return orphanWrites.run(
    async () => {
      try {
        const out = await sendKept(
          'doco_marketing.api.inbox.unarchive_orphan',
          { channel, identifier },
        )
        shelf.done()
        live.done()
        return out
      } catch (error) {
        back()
        // «Deshacer» has no picture of the archive to restore: the lists are read again.
        if (undo) {
          reloadUnassigned()
          if (archived.data) reloadArchived()
        }
        failed(
          error,
          __('Could not unarchive the conversation.'),
          undefined,
          () => unarchiveOrphan(channel, identifier, { row }),
        )
        return null
      }
    },
    { settle: false },
  )
}

// A conversion or a link on its way, by chat: { doctype, kind } (the chat offers no second one).
export const orphanMoving = reactive(new Map())
// A refused conversion or link, for its chat to bring the sheet back: { key, reason, at }.
export const orphanRefusal = ref(null)
// What a refused conversion was sent with, by chat, so the sheet shows it again.
export const orphanDrafts = new Map()
// Rows a conversion put on top of the queue before a read has them: conversation key → row.
const queueCame = new Map()
// Their provisional names, until the answer names the record: name → { id, channel }.
const provisional = new Map()

/** A queue read with the rows conversions put on top and a read started before them lacks. */
function withQueueCame(rows, from) {
  if (!queueCame.size) return rows
  let out = rows
  const top = []
  for (const [key, row] of queueCame) {
    if (!orphanWrites.isHidden(`queue:came:${key}`, from)) {
      queueCame.delete(key)
      continue
    }
    out = out.filter((r) => _rowKey(r) !== key)
    top.push(row)
  }
  return top.length ? [...top, ...out] : rows
}
/** The queue shows conversations of this channel now (not Pospuestas, Comentarios or a search). */
function queueTakes(channel) {
  if (queueSearch.value || ['snoozed', 'comments'].includes(inboxTab.value))
    return false
  return !queueChannel.value || queueChannel.value === channel
}
/** `row` on top of the queue at the tap: `swap` puts the answer's row in its place, `back` undoes. */
function joinQueue(row) {
  let key = _rowKey(row)
  const tag = (k) => `queue:came:${k}`
  const at = queueRows.value.findIndex((r) => _rowKey(r) === key)
  const before = at === -1 ? null : queueRows.value[at]
  orphanWrites.hide(tag(key))
  queueCame.set(key, row)
  queueRows.value = [row, ...queueRows.value.filter((_, i) => i !== at)]
  return {
    // inside the write: reads that start after it ends carry the record themselves
    swap(next) {
      const nextKey = _rowKey(next)
      orphanWrites.show(tag(key))
      queueCame.delete(key)
      queueRows.value = [
        next,
        ...queueRows.value.filter(
          (r) => _rowKey(r) !== key && _rowKey(r) !== nextKey,
        ),
      ]
      key = nextKey
      orphanWrites.hide(tag(key))
      queueCame.set(key, next)
      orphanWrites.leaves(tag(key))
    },
    back: once(() => {
      orphanWrites.show(tag(key))
      queueCame.delete(key)
      const rest = queueRows.value.filter((r) => _rowKey(r) !== key)
      if (before) rest.splice(Math.min(at, rest.length), 0, before)
      queueRows.value = rest
    }),
  }
}
/** The open chat's thread shows `contact` as its person → what gives the thread back. */
function showContact(key, contact) {
  if (openOrphanKey() !== key || !unassignedThread.data) return () => {}
  const before = unassignedThread.data.contact ?? null
  unassignedThread.data = { ...unassignedThread.data, contact }
  return once(() => {
    if (openOrphanKey() === key && unassignedThread.data)
      unassignedThread.data = { ...unassignedThread.data, contact: before }
  })
}
/** The chat's row as a conversation of the queue, until the answer's row replaces it. */
/** The number an unassigned chat is known by, when it has one. */
const phoneOf = (channel, id) =>
  channel === 'messenger' || isUserId(id) ? null : id
function queueRowFor(row, { name, doctype, title, id, channel }) {
  return {
    deal: name,
    name,
    ref_doctype: doctype,
    contact_name: title,
    mobile_no: phoneOf(channel, id),
    status: null,
    last_message: row?.last_message || '',
    last_message_ts: row?.last_message_ts || null,
    last_channel: channel,
    last_direction: row?.last_direction || 'in',
    unread: false,
    unread_dot: false,
    waiting_secs: null,
    sla_overdue: false,
    repair_count: 0,
    tags: [],
  }
}
/** A lost answer: the chat read again says whether its messages left «Sin asignar». */
async function placedMeanwhile(channel, id) {
  try {
    const out = await call(
      'doco_marketing.api.inbox.get_unassigned_thread',
      channel === 'messenger' ? { psid: id } : { phone: id },
    )
    return !(out?.messages || []).length
  } catch {
    return false
  }
}

/**
 * A conversion or a link at the tap. One that ends in a Lead or Deal moves the chat out of
 * «Sin asignar» to the top of the queue (a new record under a provisional name) and the
 * chat stays open until the answer names the record, which then opens. «+ Cliente» and a
 * link to a contact keep the chat here with the person's name and the «Contacto» chip. The
 * write queues with its request id (a lost answer goes again with it; the server answers a
 * repeat with the first record). A refusal puts the chat back and hands its sheet the reason.
 */
function moveOrphan({
  id,
  channel,
  request,
  doctype,
  title,
  existing,
  draft,
  requestId = newRequestId(),
}) {
  const key = orphanKeyOf(channel, id)
  const params = { ...request, request_id: requestId }
  if (channel === 'messenger') params.psid = id
  else params.phone = id
  const toQueue = doctype === 'CRM Deal' || doctype === 'CRM Lead'
  const live = (unassigned.data || []).find(sameOrphan(key)) || null
  const putBack = []
  // the chat's leaving «Sin asignar» and «Archivados» is kept (the answer named its record)
  let leftDone = () => {}
  let queued = null
  let name = existing || ''
  if (toQueue) {
    const gone = leaveOrphans('unassigned', key)
    const shelf = leaveOrphans('archived', key)
    putBack.push(gone.back, shelf.back)
    leftDone = () => {
      gone.done()
      shelf.done()
    }
    if (!name) {
      name = `nuevo-${requestId.slice(0, 8)}`
      provisional.set(name, { id, channel })
    }
    if (queueTakes(channel))
      queued = joinQueue(
        queueRowFor(gone.row || live, { name, doctype, title, id, channel }),
      )
    if (queued) putBack.push(queued.back)
    orphanMoving.set(key, { doctype, title })
  } else {
    putBack.push(
      patchOrphan(key, { registered: true, contact_name: title }),
      showContact(key, {
        contact: '',
        name: title,
        phone: phoneOf(channel, id),
        email: request.email || null,
      }),
    )
  }
  const back = () => {
    putBack.forEach((fn) => fn())
    if (!existing) provisional.delete(name)
    orphanMoving.delete(key)
  }
  const refuse = (reason, retry) => {
    back()
    orphanDrafts.set(key, draft || {})
    orphanRefusal.value = { key, reason, at: Date.now() }
    if (openOrphanKey() !== key)
      toast.error(reason, {
        action: retry ? { label: __('Retry'), onClick: retry } : undefined,
      })
  }
  // The answer's record: a Lead or Deal opens in the queue; a contact keeps the chat here.
  const settle = (out) => {
    orphanDrafts.delete(key)
    const ref = out?.reference || {}
    if (
      out?.kept_unassigned ||
      !['CRM Deal', 'CRM Lead'].includes(ref.doctype)
    ) {
      // a contact with no open deal: the chat stays, now with the person's record
      back()
      if (out?.contact) {
        patchOrphan(key, {
          registered: true,
          contact: out.contact,
          contact_name: title,
        })
        showContact(key, {
          contact: out.contact,
          name: title,
          phone: phoneOf(channel, id),
          email: request.email || null,
        })
      }
      return out
    }
    const row =
      out.queue_row ||
      queueRowFor(live, {
        name: ref.name,
        doctype: ref.doctype,
        title,
        id,
        channel,
      })
    if (toQueue) {
      leftDone()
      queued?.swap(row)
      provisional.delete(name)
      orphanMoving.delete(key)
    } else {
      // a contact link that found an open deal: the chat moves now
      back()
      leaveOrphans('unassigned', key).done()
      if (queueTakes(channel)) joinQueue(row).swap(row)
    }
    if (openOrphanKey() === key) {
      activeUnassigned.value = null
      activeUnassignedArchived.value = false
      selectDeal(ref.name, ref.doctype)
    }
    return out
  }
  // its messages left «Sin asignar» but no answer names the record: the queue read says it
  const placedUnnamed = () => {
    if (toQueue) {
      queued?.back()
      leftDone()
      if (!existing) provisional.delete(name)
      orphanMoving.delete(key)
    } else {
      back()
      leaveOrphans('unassigned', key).done()
    }
    closeOrphan(key)
    reloadQueue({ merge: true })
    return null
  }
  // «Reintentar» sends the same request again (the server answers a repeat with its record)
  const retry = () =>
    moveOrphan({
      id,
      channel,
      request,
      doctype,
      title,
      existing,
      draft,
      requestId,
    })
  return orphanWrites.run(
    async () => {
      try {
        return settle(
          await sendKept('doco_marketing.api.inbox.assign_unassigned', params),
        )
      } catch (error) {
        if (answerLost(error) && (await placedMeanwhile(channel, id))) {
          // it went in: the same request asked again names the record
          try {
            return settle(
              await call('doco_marketing.api.inbox.assign_unassigned', params),
            )
          } catch {
            return placedUnnamed()
          }
        }
        refuse(
          errorText(error, __('Could not convert the conversation.')),
          answerLost(error) ? retry : null,
        )
        return null
      }
    },
    { settle: false },
  )
}
/** «+ Trato», «+ Prospecto» or «+ Cliente» for an orphan chat, at the tap (moveOrphan). */
export function assignUnassigned(
  id,
  targetDoctype,
  fields = {},
  channel = 'whatsapp',
  { title = '', draft = null } = {},
) {
  return moveOrphan({
    id,
    channel,
    request: { target_doctype: targetDoctype, ...fields },
    doctype: targetDoctype,
    title,
    draft,
  })
}

/** «Vincular» an orphan chat to an existing contact, lead or deal, at the tap (moveOrphan). */
export function linkUnassignedToExisting(
  id,
  refDoctype,
  refName,
  channel = 'whatsapp',
  { title = '' } = {},
) {
  return moveOrphan({
    id,
    channel,
    request: { reference_doctype: refDoctype, reference_name: refName },
    doctype: refDoctype,
    title,
    existing: refDoctype === 'Contact' ? '' : refName,
  })
}

// Optimistic queue-row patch: apply locally, return an undo closure. Rows are
// keyed like _rowKey — a row that scrolled out of the loaded pages just returns
// null (nothing to patch; the reload covers it).
function _patchQueueRow(doctype, name, patch) {
  const key = doctype + ':' + name
  const idx = queueRows.value.findIndex((r) => _rowKey(r) === key)
  if (idx === -1) return null
  const prev = queueRows.value[idx]
  queueRows.value.splice(idx, 1, { ...prev, ...patch })
  return () => {
    const i = queueRows.value.findIndex((r) => _rowKey(r) === key)
    if (i !== -1) queueRows.value.splice(i, 1, prev)
  }
}

// A stage change on a deal asks for the next dated step once the server has it (not on
// Won/Lost: the server answers open=false and nothing opens), while the deal is still open.
function askNextStep(doctype, name) {
  if (
    doctype === 'CRM Deal' &&
    activeDeal.value === name &&
    activeDealDoctype.value === doctype
  )
    requestNextStep({ deal: name, reason: 'stage' })
}

/** The Bandeja's conversation list read again (merged, debounced) while it is on screen; off the Bandeja nothing shows it. */
export function reloadQueueOnBandeja() {
  if (appRouter()?.currentRoute.value?.name === 'Inbox') scheduleQueueReload()
}

// A stage the worker picks shows at once (stageShown, the list row) and waits
// STAGE_HOLD_MS before it is sent: entering a stage can message the customer (an
// Active «stage_entered» campaign), so a quick correction sends only the last stage
// picked, and back to where the deal was sends nothing. Writes run in order on the
// deal's queue; a refused stage comes back with the server's reason and is never
// sent again on its own.
export const STAGE_HOLD_MS = 1500
const stageSlots = new Map()

function pickStage(doctype, name, status, opts = {}) {
  if (!name || status == null) return
  const key = convKey(doctype, name)
  let slot = stageSlots.get(key)
  if (!slot) {
    const row = queueRows.value.find(isRow(doctype, name))
    slot = {
      doctype,
      name,
      // the stage the server has, as far as this tab knows
      base: opts.from !== undefined ? opts.from : row?.status,
      want: null,
      timer: null,
      queued: false,
    }
    stageSlots.set(key, slot)
  }
  slot.want = {
    status,
    silent: !!opts.silent,
    fields: opts.fields || null,
    said: opts.said,
  }
  stageShown.set(key, status)
  _patchQueueRow(doctype, name, { status })
  clearTimeout(slot.timer)
  slot.timer = setTimeout(() => sendStage(slot), STAGE_HOLD_MS)
}

function sendStage(slot, { keepalive = false } = {}) {
  clearTimeout(slot.timer)
  slot.timer = null
  // a send already waiting in the queue takes the latest pick when it starts
  if (slot.queued) return
  slot.queued = true
  dealWrites(slot.doctype, slot.name).run(() => writeStage(slot, keepalive), {
    settle: false,
  })
}

// The page going away (hidden or closed) does not take a picked stage with it.
function sendWaitingStages() {
  for (const slot of stageSlots.values())
    if (slot.timer) sendStage(slot, { keepalive: true })
}

function stageRequest({ doctype, name }, want, keepalive) {
  if (want.silent)
    return setStatusSilent(doctype, name, want.status, { keepalive })
  return (keepalive ? postKeepalive : call)('frappe.client.set_value', {
    doctype,
    name,
    fieldname: want.fields ? { status: want.status, ...want.fields } : 'status',
    value: want.fields ? undefined : want.status,
  })
}

// Nothing newer is picked or on its way.
const stageIdle = (slot) => !slot.want && !slot.timer && !slot.queued

function settleStage(slot) {
  if (!stageIdle(slot)) return
  const key = convKey(slot.doctype, slot.name)
  stageShown.delete(key)
  stageSlots.delete(key)
  // only a row that differs: a new row object makes the open header read the deal again
  const row = queueRows.value.find(isRow(slot.doctype, slot.name))
  if (slot.base !== undefined && row && row.status !== slot.base)
    _patchQueueRow(slot.doctype, slot.name, { status: slot.base })
}

async function writeStage(slot, keepalive) {
  slot.queued = false
  // a newer pick is still waiting out its hold: its own send takes it
  if (slot.timer) return null
  const want = slot.want
  slot.want = null
  if (!want) {
    settleStage(slot)
    return null
  }
  // picked and picked back: the server already has it
  if (want.status === slot.base && !want.fields) {
    settleStage(slot)
    return null
  }
  let doc
  try {
    const out = await stageRequest(slot, want, keepalive)
    doc = { status: out?.status || want.status }
    if (out?.modified) doc.modified = out.modified
  } catch (error) {
    // a lost answer: the deal read again says whether the stage went in
    const now = answerLost(error) ? await stageOnServer(slot) : null
    if (now?.status === want.status) doc = now
    else {
      if (now?.status) slot.base = now.status
      refuseStage(slot, want, error)
      settleStage(slot)
      return null
    }
  }
  slot.base = doc.status
  if (want.fields) Object.assign(doc, want.fields)
  dealSaved.value = {
    doctype: slot.doctype,
    name: slot.name,
    doc,
    at: Date.now(),
  }
  if (stageIdle(slot)) {
    settleStage(slot)
    reloadQueueOnBandeja()
    askNextStep(slot.doctype, slot.name)
  }
  return doc
}

async function stageOnServer({ doctype, name }) {
  try {
    return await call('frappe.client.get_value', {
      doctype,
      filters: name,
      fieldname: JSON.stringify(['status', 'modified']),
    })
  } catch {
    return null
  }
}

function refuseStage(slot, want, error) {
  const reason = errorText(error, __('No se pudo cambiar el estado'))
  const open =
    activeDeal.value === slot.name && activeDealDoctype.value === slot.doctype
  // the reason prompt comes back with what was typed and why it did not go in
  if (want.fields && open && stageIdle(slot)) {
    lostStagePrompt.value = {
      status: want.status,
      doctype: slot.doctype,
      name: slot.name,
      from: slot.base,
      reason: want.fields.lost_reason,
      notes: want.fields.lost_notes,
      error: reason,
    }
    return
  }
  const said = typeof want.said === 'function' ? want.said() : want.said
  toast.error(reason, {
    id: said,
    // the answer never came and the deal could not be read: the worker may send it again
    action:
      answerLost(error) && !want.fields
        ? {
            label: __('Retry'),
            onClick: () =>
              pickStage(slot.doctype, slot.name, want.status, {
                silent: want.silent,
              }),
          }
        : undefined,
  })
}

/** The open deal's stage, at the tap (see pickStage); `from` is the stage on screen before the tap, `said` a toast a refusal replaces. */
export function setStage(status, { from, said } = {}) {
  pickStage(activeDealDoctype.value, activeDeal.value, status, { from, said })
}

// Silent stage change ("Cambiar SIN avisar"): the server suppresses campaign
// auto-sends for this save — for stale orders closed late, so the customer
// doesn't get a confusing months-later WhatsApp.
export function setStageSilent(status, { from, said } = {}) {
  pickStage(activeDealDoctype.value, activeDeal.value, status, {
    from,
    said,
    silent: true,
  })
}

// Lost-stage capture. A status whose type is 'Lost' (Deal: Cancelado/Abandonado;
// Lead: Junk/Unqualified) can't be saved without a lost_reason — validate_lost_reason
// throws on BOTH CRM Deal and CRM Lead — so a bare setStage(status) is rejected and the
// inbox change silently no-ops. requestStage gates a Lost status behind a reason prompt;
// commitLostStage writes status + reason + notes together so validation passes.
// { status, doctype, name, from, reason?, notes?, error? } while awaiting a reason, else null
export const lostStagePrompt = ref(null)

export function requestStage(status, type, { from } = {}) {
  if (!activeDeal.value || status == null) return
  if (type === 'Lost') {
    lostStagePrompt.value = {
      status,
      doctype: activeDealDoctype.value,
      name: activeDeal.value,
      from,
    }
    return
  }
  // Completado/Entregado can auto-send WhatsApp to the customer — explicit
  // confirm before committing (wrong-WABA misclick guard, utils/statusGuard),
  // with the silent escape for stale orders.
  guardStatusChange(status, () => setStage(status, { from }), {
    onSilent: () => setStageSilent(status, { from }),
  })
}

/** «Guardar» on the reason prompt: it closes at the tap and the stage goes with its reason (a refusal opens it again). */
export function commitLostStage(reason, notes = '') {
  const p = lostStagePrompt.value
  const name = p?.name || activeDeal.value
  if (!p || !name) return
  lostStagePrompt.value = null
  pickStage(p.doctype || activeDealDoctype.value, name, p.status, {
    from: p.from,
    fields: { lost_reason: reason, lost_notes: notes || '' },
  })
}

export function cancelLostStage() {
  lostStagePrompt.value = null
}

/**
 * An etiqueta added to or taken off a deal or lead, at the tap: the list row shows it now
 * and the write runs on the deal's queue. Resolves true once saved; false when refused,
 * with the row put back and the reason told (the caller puts its own list back).
 */
export function tagConversation(doctype, name, tag, { add = true } = {}) {
  const flip = (on) => {
    const row = queueRows.value.find(isRow(doctype, name))
    if (!row) return
    const tags = (row.tags || []).filter((t) => t !== tag)
    _patchQueueRow(doctype, name, { tags: on ? [...tags, tag] : tags })
  }
  flip(add)
  return dealWrites(doctype, name).run(
    async () => {
      try {
        await call(
          add
            ? 'doco_marketing.api.inbox.tag_conversation'
            : 'doco_marketing.api.inbox.untag_conversation',
          { doctype, name, tag },
        )
      } catch (error) {
        flip(!add)
        toast.error(
          errorText(
            error,
            add ? __('No se pudo etiquetar') : __('No se pudo quitar'),
          ),
        )
        return false
      }
      // a new etiqueta joins the suggestions without reading them again
      const known = conversationTags.data
      if (add && Array.isArray(known) && !known.includes(tag))
        conversationTags.setData([...known, tag])
      return true
    },
    { settle: false },
  )
}

// Catch-up after a realtime gap (socket reconnect, tab back from a long hidden
// stretch): any event emitted meanwhile is gone forever, so refetch every inbox
// surface + the open thread. This is the F5 the operator used to do by hand.
export function catchUpInbox() {
  reloadQueue({ merge: true }) // gap recovery must not truncate the scrolled tail
  reloadUnassigned()
  if (activeDeal.value) reloadThread(activeDealDoctype.value, activeDeal.value)
  else if (activeUnassigned.value) reloadUnassignedThread()
  reloadCounts()
  readAckCount()
  commentCounts.reload()
}

// onThreadUpdate: wired to realtime in the page; reload if it's for the open deal.
export function onThreadUpdate(payload) {
  // This tab's own snooze or reactivation: its answer already moved the row and the counts.
  if (isOwnEcho(payload)) return
  if (payload?.deal) {
    previewMoved(payload.deal)
    // a teammate's snooze or reactivation: the rows read next say it
    for (const doctype of ['CRM Deal', 'CRM Lead'])
      snoozeShown.delete(convKey(doctype, payload.deal))
  }
  scheduleQueueReload() // debounced merge — bursts + the whatsapp_message reload coalesce
  // A new message may flip a conversation's channel and changes who is owed an answer.
  scheduleCountsReload()
  // A reply may resolve a pending draft and an inbound may add one; while the review list
  // is on screen it drops rows the server just auto-discarded (deal Completado / repair
  // Entregado close-out), not only the badge. An acuse this tab sent answered both already.
  if (!ownAckEcho(payload)) {
    readAckCount()
    if (inboxTab.value === 'aprobar') readAutoAcks()
  }
  snoozedCount.fetch() // snooze set/cleared elsewhere (or a cron wake) moves the chip
}

export function reloadComments() {
  return commentPosts
    .submit({
      status: commentStatus.value,
      search: commentSearch.value || undefined,
      limit: 60,
    })
    .catch((error) => forgetRefused(error, () => commentPosts.setData([])))
}
let _cSearchTimer = null
export function setCommentSearch(q) {
  commentSearch.value = q
  clearTimeout(_cSearchTimer)
  _cSearchTimer = setTimeout(reloadComments, 300)
}
export function clearCommentSearch() {
  clearTimeout(_cSearchTimer)
  if (!commentSearch.value) return
  commentSearch.value = ''
  reloadComments()
}
// Omnichannel tab switch: scope the deal queue by channel, surface the right sections.
export function setInboxTab(tab) {
  inboxTab.value = tab
  setQueueChannel(tab === 'whatsapp' || tab === 'messenger' ? tab : null)
  if (tab === REPLY_TAB) reloadReplyQueue() // refresh «Por responder» on open
  if (tab === 'aprobar') reloadAutoAcks() // refresh the drafts list on open
  if (tab === 'snoozed') snoozedCount.fetch() // refresh the chip on open
  // (setQueueChannel below always reloadQueue()s — the snoozed param reads inboxTab)
  if (tab === 'comments') {
    reloadComments()
    commentCounts.fetch()
  } else if (commentStatus.value !== 'New') {
    // leaving Comentarios — the blended 'Todos' compact section shows New again
    commentStatus.value = 'New'
    reloadComments()
  }
}
export function setCommentStatus(s) {
  commentStatus.value = s
  reloadComments()
}
// Open a POST group — the workspace shows the post + all its comments (FB-style).
export function selectCommentGroup(postId) {
  activeDeal.value = null
  activeUnassigned.value = null
  activeCommentPost.value = postId
  mobileView.value = 'thread'
}
// Reply under the comment publicly, or DM the commenter (private_replies → mints a
// Messenger thread that later surfaces in the inbox). Optimistic reload after.
export async function replyComment(name, message, mode = 'public') {
  const url =
    mode === 'private'
      ? 'doco_marketing.api.comments.reply_private'
      : 'doco_marketing.api.comments.reply_public'
  const res = await call(url, { comment_name: name, message })
  reloadComments()
  return res
}
export async function convertCommentToLead(name) {
  const lead = await call('doco_marketing.api.comments.create_lead', {
    comment_name: name,
  })
  reloadComments()
  reloadQueue() // the new lead joins the conversation queue
  return lead
}
export async function hideComment(name, hidden = true) {
  await call('doco_marketing.api.comments.hide_comment', {
    comment_name: name,
    hidden: hidden ? 1 : 0,
  })
  reloadComments()
}
// realtime: a new/changed comment arrived (Social Comment after_insert).
export function onCommentUpdate() {
  reloadComments()
  commentCounts.reload()
}
// Jump to the Messenger DM thread a private reply created (its Lead/Deal, or orphan).
export async function openMessengerForPsid(psid) {
  if (!psid) return
  try {
    const t = await call('doco_marketing.api.comments.dm_target', { psid })
    if (t?.doctype && t?.name) selectDeal(t.name, t.doctype)
    else selectUnassigned(psid, 'messenger')
  } catch (e) {
    selectUnassigned(psid, 'messenger')
  }
}

export function reloadUnassignedThread() {
  if (!activeUnassigned.value) return
  unassignedThread.submit(
    activeUnassignedChannel.value === 'messenger'
      ? { psid: activeUnassigned.value }
      : { phone: activeUnassigned.value },
  )
}

// A Messenger reply to an orphan chat (the PSID is the recipient, no record needed): its
// bubble shows at the tap and stays until the thread shows the stored row. The send queues
// behind the group's other writes; it is never sent twice, so a lost answer is settled by
// reading the thread. A refusal drops the bubble and the page gives the words back.
export const orphanSends = reactive(new Map()) // psid → bubbles, oldest first
const ownSends = new Map() // psid → when this tab last sent to it (its realtime echo)
let bubbles = 0

/** The bubbles of `psid` the thread `messages` does not show yet. */
export function pendingOrphanSends(psid, messages = []) {
  const list = orphanSends.get(psid) || []
  if (!list.length) return list
  const taken = new Set()
  return list.filter((b) => {
    const i = messages.findIndex(
      (m, at) =>
        !taken.has(at) &&
        m.direction === 'out' &&
        (b.serverId
          ? m.id === b.serverId
          : !b.known.has(m.id) &&
            (m.content || '') === (b.content || '') &&
            (m.attach || '') === (b.attach || '')),
    )
    if (i === -1) return true
    taken.add(i)
    return false
  })
}
function dropSend(psid, bubble) {
  const left = (orphanSends.get(psid) || []).filter((b) => b !== bubble)
  if (left.length) orphanSends.set(psid, left)
  else orphanSends.delete(psid)
}
// A read of the open Messenger chat lets go of the bubbles it shows.
watch(
  () => unassignedThread.data,
  (data) => {
    const psid = activeUnassigned.value
    if (activeUnassignedChannel.value !== 'messenger' || !orphanSends.has(psid))
      return
    const left = pendingOrphanSends(psid, data?.messages || [])
    if (left.length) orphanSends.set(psid, left)
    else orphanSends.delete(psid)
  },
)
/** The open orphan chat read again, when it is still `psid`. */
function readOrphanThread(psid) {
  if (
    activeUnassigned.value === psid &&
    activeUnassignedChannel.value === 'messenger'
  )
    reloadUnassignedThread()
}
/** A lost answer: the thread read again says whether the reply was stored. */
async function sentMeanwhile(psid, bubble) {
  try {
    const out = await call('doco_marketing.api.inbox.get_unassigned_thread', {
      psid,
    })
    const shown = !pendingOrphanSends(psid, out?.messages || []).includes(
      bubble,
    )
    if (shown && activeUnassigned.value === psid) unassignedThread.data = out
    return shown
  } catch {
    return false
  }
}

/** Reply to the open Messenger orphan chat: the bubble at the tap, the send queued (resolves to the answer, rejects with the refusal). */
export function sendUnassignedMessenger(content, attach, contentType = '') {
  const psid = activeUnassigned.value
  if (!psid || (!content?.trim() && !attach)) return Promise.resolve(null)
  const bubble = reactive({
    id: `tmp-${Date.now().toString(36)}-${++bubbles}`,
    _optimistic: true,
    channel: 'messenger',
    direction: 'out',
    content: content || '',
    content_type: attach ? contentType || 'file' : 'text',
    attach: attach || '',
    timestamp: new Date().toISOString(),
    serverId: null,
    known: new Set((unassignedThread.data?.messages || []).map((m) => m.id)),
  })
  orphanSends.set(psid, [...(orphanSends.get(psid) || []), bubble])
  lastSendAt.value = Date.now() // suppress the echo self-ping
  ownSends.set(String(psid), Date.now())
  return orphanWrites.run(
    async () => {
      try {
        const out = await call(
          'doco_marketing.api.inbox.send_unassigned_messenger',
          { psid, content: content || undefined, attach: attach || undefined },
        )
        bubble.serverId = out?.name || null
        readOrphanThread(psid)
        return out
      } catch (error) {
        if (answerLost(error) && (await sentMeanwhile(psid, bubble)))
          return { psid }
        dropSend(psid, bubble)
        throw error
      }
    },
    { settle: false },
  )
}

// Messenger inbound/echo realtime (webhook → publish_thread_update, which fires for orphans
// too). Refresh the queue and «Sin asignar», and the open orphan thread if its PSID matches;
// this tab's own reply to an orphan chat changes neither list, so only its thread is read.
// The OPEN ASSIGNED thread is refreshed by Activities.vue's own messenger listener.
export function onMessengerInbound(payload) {
  const psid = String(payload?.psid || '')
  const own =
    payload?.direction === 'Outgoing' &&
    !payload?.reference_name &&
    Date.now() - (ownSends.get(psid) || 0) < 30000
  if (!own) {
    reloadQueue()
    reloadUnassigned()
  }
  if (
    activeUnassigned.value &&
    activeUnassignedChannel.value === 'messenger' &&
    psid &&
    psid === String(activeUnassigned.value)
  ) {
    reloadUnassignedThread()
  }
}

// ── Bitácora: unified cross-channel ledger (WhatsApp + Messenger + FB comments) ──
export const ledger = createResource({
  url: 'doco_marketing.api.inbox.get_contact_ledger',
})
// consent timeline (manager-gated server-side; 403 for reps → section self-hides)
export const consentHistory = createResource({
  url: 'doco_marketing.api.consent.get_consent_history',
})
export const ledgerOpen = ref(false)
export function openLedger() {
  if (!activeDeal.value) return
  ledgerOpen.value = true
  const args = {
    reference_doctype: activeDealDoctype.value,
    reference_name: activeDeal.value,
  }
  ledger.submit(args)
  consentHistory.data = null
  consentHistory.submit(args)
}

// presentational helpers now live in crmFormat.js (shared with non-inbox surfaces)
export {
  avatarColor,
  initials,
  GRADE_COLORS,
  CHANNEL_META,
  timeAgo,
  hhmm,
} from '@/composables/crmFormat'
