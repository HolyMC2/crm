// «Pregúntale a Muelle» state (SHELL-S2, shell-program/design/ASSISTANT.md):
// one conversation per worker (doco's own, so closing the sheet loses
// nothing), the screen it is about, and the doors that open it. The server is
// doco's assistant through its shell adapter (doco.docoutils.assistant.
// shell_api): same principal and gates as the Desk, staff only. Replies
// arrive as user-addressed realtime events; history() is the backfill.
import { httpStatus, lost, errorText as sentenceOf } from '@/utils/errorText'
import { computed, reactive, toRaw, watch } from 'vue'
import { call } from 'frappe-ui'
import {
  discardOutbox,
  keepReply,
  keepReplyFile,
  onOutboxSent,
  outboxSending,
  outboxWaiting,
  retryOutbox,
  sendKept,
} from '@/composables/outbox'
import { useTapWrites } from '@/composables/useTapWrites'
import { noSignal, serverAnswers } from '@/utils/signal'
import {
  firstRecordLink,
  isProgress,
  mergeHistory,
  newClientId,
  normalizeRow,
} from './assistantText'
import {
  ASSISTANT_API,
  _resetAssistantDoor,
  assistantWanted,
  loadAssistantStatus,
} from './assistantDoor'
import {
  ASSISTANT_MAX_FILES,
  fileKind,
  fileSizeText,
  isImageFile,
  maxUpload,
} from './assistantFiles'
import {
  dropCachedList,
  readCachedList,
  writeCachedList,
} from '@/utils/listCache'
import { canvas, onCanvasEvent, takePendingCanvas } from './assistantCanvas'
import { answeredLocally, cardKey } from './decisionCardState'
import { onBtwEvent } from './assistantBtw'
import { answersAloud, readAloud } from './readAloud'
import { noteName } from './voiceNote'
import { currentPageContext, resetPageContexts } from './screenContext'
import {
  _resetActivity,
  loadActivity,
  missingSteps,
  onActivity,
  onUsage,
  resetActivity,
  restoreActivity,
  snapshotActivity,
} from './assistantActivity'

export { ASSISTANT_API }
// The screen registry, kept in its own light module: re-exported so a page has
// one import for «this is the record on screen».
export { useAssistantContext } from './screenContext'
// A turn that stays silent this long gets an honest line and a history check.
export const SILENCE_MS = 120000

export const assistant = reactive({
  status: null,
  open: false,
  /** Full screen instead of the sheet or the dock; kept from one open to the next. */
  full: false,
  messages: [],
  thinking: false,
  progress: '',
  error: '',
  draft: '',
  /** The files waiting in the composer, in the order picked: { id, blob, name, size, type, previewUrl, fileId, url }. */
  attachments: [],
  focus: 0,
  /** The screen the sheet is about; null when the worker removed the chip. */
  context: null,
  contextOn: true,
  /** card id → 'sending' | 'confirmed' | 'changed' | 'failed' | 'notApplied' */
  cards: {},
  /** The card whose receipt is the next reply. */
  awaitingReceipt: null,
  /** decision card (sid:di) → { state: 'sending' | 'failed', error } */
  decisions: {},
  loaded: false,
})

export const assistantEnabled = computed(() =>
  Boolean(assistant.status?.enabled),
)

// The server keeps 30 rows and 60 records of the open row (api.report_ctx); no more go out.
const REPORT_ROWS = 30
const REPORT_DETAIL = 60

function reportOf(report, clean) {
  const kind = clean(report?.kind, 40)
  if (!report || !/^[a-z][a-z0-9_]*$/.test(kind)) return undefined
  return {
    kind,
    title: clean(report.title, 80),
    params: { ...(report.params || {}) },
    rows: (report.rows || []).slice(0, REPORT_ROWS),
    detail: (report.detail || []).slice(0, REPORT_DETAIL),
  }
}

/** The context payload of the current screen: `{ route, doctype, name, title, filters, report? }`. */
export function screenContext(route, fallbackTitle = '') {
  const own = currentPageContext()
  const clean = (value, limit) =>
    typeof value === 'string' ? value.trim().slice(0, limit) : ''
  const filters = {}
  for (const key of ['company', 'status', 'query'])
    if (clean(own.filters?.[key], 140))
      filters[key] = clean(own.filters[key], 140)
  const context = {
    route: clean(route?.fullPath ? `/crm${route.fullPath}` : '', 140),
    doctype: clean(own.doctype, 140),
    name: clean(own.name, 140),
    title: clean(own.title, 140) || clean(fallbackTitle, 140),
    filters,
  }
  const report = reportOf(own.report, clean)
  if (report) context.report = report
  return context
}

export function loadStatus(options) {
  return loadAssistantStatus(options).then(
    (status) => (assistant.status = status),
  )
}

// «Nueva conversación» empties the log at once; the server's reset follows. A
// turn of the conversation that ended may still answer (a message sent before
// the reset is still the person's): its reply, its edits and its typing are
// the old conversation's and never land in the new one, and a history read
// that started before the reset is dropped when it arrives.
const retired = { clients: new Set(), mids: new Set(), busy: false }
let generation = 0
/** Our own reset: `pending` while the call runs, then the cutoff it returned. */
export const ownReset = { pending: false, cutoff: '' }

/** Empties the log for a new conversation; returns what `restoreConversation` puts back. */
export function retireConversation() {
  const before = {
    messages: assistant.messages,
    cards: assistant.cards,
    awaitingReceipt: assistant.awaitingReceipt,
    expected,
    thinking: assistant.thinking,
    progress: assistant.progress,
    busy: retired.busy,
    clients: [],
    mids: [],
    work: snapshotActivity(),
  }
  for (const m of assistant.messages) {
    if (m.role === 'user' && m.id && !retired.clients.has(m.id)) {
      retired.clients.add(m.id)
      before.clients.push(m.id)
    }
    if (m.mid && !retired.mids.has(m.mid)) {
      retired.mids.add(m.mid)
      before.mids.push(m.mid)
    }
  }
  // the conversation that ended is not painted again on the next open
  dropCachedList(HISTORY_CACHE)
  retired.busy =
    retired.busy ||
    assistant.thinking ||
    assistant.messages.some((m) => m.pending)
  generation += 1
  clearTimeout(silence)
  // what the old turn wrote to the Lienzo stays there, not under a new answer
  canvas.pending = []
  resetActivity()
  expected = []
  Object.assign(assistant, {
    messages: [],
    cards: {},
    decisions: {},
    awaitingReceipt: null,
    thinking: false,
    progress: '',
    error: '',
  })
  return before
}

/** The reset failed: the conversation comes back as it was. */
export function restoreConversation(before) {
  for (const id of before.clients) retired.clients.delete(id)
  for (const mid of before.mids) retired.mids.delete(mid)
  retired.busy = before.busy
  generation += 1
  expected = before.expected
  Object.assign(assistant, {
    messages: before.messages,
    cards: before.cards,
    awaitingReceipt: before.awaitingReceipt,
    thinking: before.thinking,
    progress: before.progress,
  })
  restoreActivity(before.work)
  armWatchdog()
}

function isRetired(payload) {
  if (payload.client_id && retired.clients.has(payload.client_id)) {
    if (payload.mid) retired.mids.add(payload.mid)
    return true
  }
  return Boolean(payload.edit && payload.mid && retired.mids.has(payload.mid))
}

// The conversation as it was last read, kept with the lists (utils/
// listCache.js, swept on logout): the sheet opens with it painted while the
// read runs, and the fresh answer replaces it.
const HISTORY_CACHE = 'assistant:history'
const HISTORY_LIMIT = 40
// A door's hover or press asks before the click lands (prefetchHistory);
// an ask this young is the open's own.
const PREFETCH_FRESH_MS = 20000
let prefetched = null

function askHistory() {
  return call(`${ASSISTANT_API}.history`, { limit: HISTORY_LIMIT })
}

/** A door is about to open the sheet: the history is on the wire before the click. */
export function prefetchHistory() {
  if (assistant.loaded || assistant.open) return
  if (prefetched && Date.now() - prefetched.at < PREFETCH_FRESH_MS) return
  prefetched = { at: Date.now(), generation, rows: askHistory() }
  // a failure is loadHistory's to show
  prefetched.rows.catch(() => {})
}

function paintCachedHistory() {
  if (assistant.loaded || assistant.messages.length) return
  const rows = readCachedList(HISTORY_CACHE)
  if (!Array.isArray(rows) || !rows.length) return
  assistant.messages = rows
    .filter((row) => !retired.mids.has(row.mid))
    .map((row) => ({ ...normalizeRow(row), cached: true }))
}

export async function loadHistory() {
  const asked = generation
  const early = prefetched
  prefetched = null
  paintCachedHistory()
  try {
    const rows = await (early &&
    early.generation === asked &&
    Date.now() - early.at < PREFETCH_FRESH_MS
      ? early.rows
      : askHistory())
    if (asked !== generation) return
    writeCachedList(HISTORY_CACHE, rows || [])
    const shown = new Set(assistant.messages.map((m) => m.mid).filter(Boolean))
    // the painted copy only held the place: what the server says replaces it
    const live = assistant.messages.filter((m) => !m.cached)
    const known = mergeHistory(
      (rows || [])
        .filter((row) => !retired.mids.has(row.mid))
        .map(normalizeRow),
      live,
    )
    // Sends the server has not logged yet stay at the end.
    const unsent = live.filter(
      (m) => m.role === 'user' && (m.pending || m.failed),
    )
    assistant.messages = [...known, ...unsent]
    assistant.loaded = true
    // replies that came while the socket was away: the oldest taps', in turn
    const missed = known.filter(
      (m) => m.role === 'bot' && m.mid && !shown.has(m.mid) && !isProgress(m),
    )
    for (const [i, ticket] of expected.slice(0, missed.length).entries())
      pay(ticket, replyOf(missed[i]))
    // the latest turns' steps: a running turn's line and the answers' «Trabajó …»
    loadActivity(() => asked === generation)
  } catch (error) {
    assistant.error = errorText(error)
    if (lost(error) && !(await serverAnswers()) && !assistant.loaded)
      assistant.error = __(
        'No signal. What you write or say here goes out when it returns.',
      )
  }
}

watch(noSignal, (none) => {
  if (none || !assistant.open) return
  assistant.error = ''
  loadHistory()
})

/** What waits on this device for doco, as the log shows it. */
export const waitingForMuelle = computed(() =>
  outboxWaiting.value
    .filter((m) => m._for === 'muelle')
    .map((m) => ({
      id: m._id,
      role: 'user',
      text: m.message,
      files: [],
      ...(m._file ? { voice: { ms: m.ms } } : {}),
      kept: true,
      pending: outboxSending.value === m._id,
      waits: !m._held && outboxSending.value !== m._id,
      failed: !!m._held,
      reason: m._reason || '',
    })),
)

function errorText(error) {
  const message = sentenceOf(error)
  return message && !/^\s*</.test(message)
    ? String(message)
    : __('Muelle did not answer. Check your connection and try again.')
}

let silence = null
function armWatchdog() {
  clearTimeout(silence)
  if (!assistant.thinking) return
  silence = setTimeout(async () => {
    assistant.thinking = false
    assistant.progress = ''
    assistant.error = __(
      'This is taking longer than usual. The answer will appear here when it is ready.',
    )
    await loadHistory()
    // no reply came, in the socket or the history: the cards stop spinning
    for (const ticket of expected)
      if (ticket.answered) settle(ticket, 'silence')
  }, SILENCE_MS)
}

/** A file in the composer or in a sent message; `fileId` and `url` are set once it is uploaded, so a retry sends the same File, not a second copy. */
function sentFile(file) {
  return {
    id: file.id || newClientId(),
    blob: file.blob,
    name: file.name,
    size: file.size,
    type: file.type,
    kind: file.kind || fileKind(file),
    previewUrl: file.previewUrl || '',
    fileId: file.fileId || '',
    url: file.url || '',
    trimmed: Boolean(file.trimmed),
  }
}

function objectUrl(blob) {
  return typeof URL.createObjectURL === 'function'
    ? URL.createObjectURL(blob)
    : ''
}

function revokePreview(file) {
  if (file?.previewUrl) URL.revokeObjectURL(file.previewUrl)
}

/** Puts picked files in the composer until they go with the next message. */
export function attachFiles(blobs) {
  const picked = Array.from(blobs || [])
  const room = ASSISTANT_MAX_FILES - assistant.attachments.length
  const kept = picked.slice(0, Math.max(0, room))
  const limit = maxUpload(assistant.status)
  const added = []
  let refused = null
  for (const blob of kept) {
    const kind = fileKind(blob)
    const shrink = kind === 'video' && blob.size > limit
    if (blob.size > limit && !shrink) {
      refused = refused || blob
      continue
    }
    added.push({
      ...sentFile({
        blob,
        name: blob.name || __('File'),
        size: blob.size,
        type: blob.type || '',
        kind,
        previewUrl: isImageFile(blob) ? objectUrl(blob) : '',
      }),
      preparing: shrink,
      progress: 0,
    })
  }
  assistant.attachments = [...assistant.attachments, ...added]
  for (const file of added) if (file.preparing) shrinkVideo(file.id, limit)
  if (refused)
    assistant.error = __('«{0}» weighs {1}. Muelle takes files up to {2}.', [
      refused.name || __('File'),
      fileSizeText(refused.size),
      fileSizeText(limit),
    ])
  else if (picked.length > kept.length)
    assistant.error = __(
      'A message takes up to {0} files. Remove one to add another.',
      [ASSISTANT_MAX_FILES],
    )
}

// the videos being made smaller, by attachment id: removing one stops it
const shrinking = new Map()

function waitingFile(id) {
  return assistant.attachments.find((file) => file.id === id)
}

async function shrinkVideo(id, limit) {
  const controller = new AbortController()
  shrinking.set(id, controller)
  try {
    const { prepareVideo } = await import('./assistantVideo')
    const original = waitingFile(id)
    if (!original || controller.signal.aborted) return
    const out = await prepareVideo(original.blob, {
      maxBytes: limit,
      signal: controller.signal,
      onProgress: (share) => {
        const file = waitingFile(id)
        if (file) file.progress = share
      },
    })
    const file = waitingFile(id)
    if (!file) return
    Object.assign(file, {
      blob: out.file,
      name: out.file.name,
      size: out.file.size,
      type: out.file.type,
      trimmed: out.trimmed,
      preparing: false,
      progress: 1,
    })
  } catch (error) {
    if (controller.signal.aborted || error?.reason === 'aborted') return
    const file = waitingFile(id)
    if (file) removeAttachment(file)
    assistant.error = videoRefusal(error?.reason, limit)
  } finally {
    shrinking.delete(id)
  }
}

function videoRefusal(reason, limit) {
  if (reason === 'too_big')
    return __(
      'The video is still over {0} after making it smaller. Send a shorter clip.',
      [fileSizeText(limit)],
    )
  if (reason === 'unreadable')
    return __(
      'This video does not play on this device, so it cannot be made smaller. Send a clip under {0} or a photo of the moment that matters.',
      [fileSizeText(limit)],
    )
  return __(
    'This browser cannot make the video smaller. Send a clip under {0} or a photo of the moment that matters.',
    [fileSizeText(limit)],
  )
}

/** Whether a file in the composer is still being made ready to send. */
export function attachmentsPreparing() {
  return assistant.attachments.some((file) => file.preparing)
}

export function removeAttachment(file) {
  shrinking.get(file.id)?.abort()
  assistant.attachments = assistant.attachments.filter((f) => f.id !== file.id)
  revokePreview(file)
}

export function clearAttachments() {
  const previous = assistant.attachments
  assistant.attachments = []
  for (const file of previous) {
    shrinking.get(file.id)?.abort()
    revokePreview(file)
  }
}

/** The composer hands its files to the message they go with; the bubble keeps the previews. */
export function takeAttachments() {
  const files = assistant.attachments
  assistant.attachments = []
  return files
}

/** Uploads a picked file as private, as the Desk's clip does; resolves to the File's { name, file_url }. */
async function uploadPrivateFile(blob) {
  const form = new FormData()
  form.append('file', blob)
  form.append('is_private', '1')
  try {
    const response = await fetch('/api/method/upload_file', {
      method: 'POST',
      body: form,
      credentials: 'same-origin',
      headers: { 'X-Frappe-CSRF-Token': window.csrf_token || '' },
    })
    const doc = response.ok ? (await response.json())?.message : null
    if (doc?.name && doc?.file_url) return doc
  } catch {
    // a dropped connection fails the same way a refused file does, below
  }
  throw new Error(
    __(
      'The file did not upload. Your message is still here: try again, or send a smaller file.',
    ),
  )
}

/** A private upload's file_url (the decision card's photo). */
export async function uploadAssistantFile(blob) {
  return (await uploadPrivateFile(blob)).file_url
}

/** Uploads the message's files together, each only once: the ones that went up keep their File when another fails, so «Reintentar» sends just the rest. */
async function uploadedFiles(id, files) {
  const results = await Promise.allSettled(
    files.map(async (file) => {
      if (file.fileId) return file
      const doc = await uploadPrivateFile(file.blob)
      return { ...file, fileId: doc.name, url: doc.file_url }
    }),
  )
  const done = results.map((r, i) =>
    r.status === 'fulfilled' ? r.value : files[i],
  )
  patchMessage(id, { files: done })
  const failed = results.find((r) => r.status === 'rejected')
  if (failed) throw failed.reason
  return done
}

/** The files as the Desk composer submits them (doco workspace_turns.submit): each its own File and send id, «Automático» so the server picks what each one is (a receipt, a price list, a product photo) with the message's words. */
function attachmentsOf(files) {
  return files.map((file) => ({
    file_id: file.fileId,
    attachment_id: file.id,
    owning_intent_id: '',
    purpose: 'auto',
    caption: '',
  }))
}

export async function send(text, { context = undefined, files = [] } = {}) {
  const value = String(text || '').trim()
  if (!value && !files.length) return
  const ctx =
    context !== undefined
      ? context
      : assistant.contextOn
        ? assistant.context
        : { route: assistant.context?.route || '' }
  const said = JSON.stringify(ctx || {})
  // Words alone are kept on this device until doco answers (composables/outbox);
  // with files the message stays in the conversation with «Reintentar».
  const kept = files.length
    ? ''
    : keepReply({ _for: 'muelle', message: value, context: said })
  const clientId = kept || newClientId()
  const message = {
    id: clientId,
    role: 'user',
    text: value,
    pending: true,
    files: files.map(sentFile),
  }
  assistant.messages = [...assistant.messages, message]
  assistant.error = ''
  assistant.thinking = true
  spokenTurn = false
  // from here a typing event may be this turn's
  retired.busy = false
  armWatchdog()
  try {
    if (kept) {
      const { waits } = await sendKept(kept)
      if (waits) return waitsHere(clientId)
      patchMessage(clientId, { pending: false })
      return
    }
    const uploaded = message.files.length
      ? await uploadedFiles(clientId, message.files)
      : []
    await call(`${ASSISTANT_API}.say`, {
      text: value,
      context: said,
      client_id: clientId,
      attachments: uploaded.length
        ? JSON.stringify(attachmentsOf(uploaded))
        : undefined,
    })
    patchMessage(clientId, { pending: false })
  } catch (error) {
    patchMessage(clientId, { pending: false, failed: true })
    assistant.thinking = false
    assistant.error = errorText(error)
    clearTimeout(silence)
  }
}

/** No answer came: the queue holds the message, and the log shows it from there. */
function waitsHere(id) {
  assistant.messages = assistant.messages.filter((m) => m.id !== id)
  assistant.thinking = false
  clearTimeout(silence)
}

// One that waited went out: it takes its place in the conversation, and its answer comes.
onOutboxSent((item, answer) => {
  if (item._for !== 'muelle') return
  assistant.messages = [
    ...assistant.messages.filter((m) => m.id !== item._id),
    {
      id: item._id,
      role: 'user',
      text: answer?.text || item.message || '',
      files: [],
      ...(item._file ? { voice: { ms: item.ms } } : {}),
    },
  ]
  retired.busy = false
  assistant.thinking = true
  armWatchdog()
})

const VOICE_API = 'doco.docoutils.assistant.voice_api'
const unheard = () => __('Muelle could not hear the note. Try again.')

/** A recorded note to doco's `method`, with the fields that go beside it → its answer, or null. */
async function postNote(method, blob, fields = {}) {
  const form = new FormData()
  form.append('audio', blob, noteName(blob.type))
  for (const [key, value] of Object.entries(fields)) form.append(key, value)
  try {
    const response = await fetch(`/api/method/${VOICE_API}.${method}`, {
      method: 'POST',
      body: form,
      credentials: 'same-origin',
      headers: { 'X-Frappe-CSRF-Token': window.csrf_token || '' },
    })
    return (await response.json())?.message || null
  } catch {
    return null
  }
}

/** A note's words for the composer: {text} or {wrong}. */
export async function hearNote(blob) {
  const out = await postNote('transcribe', blob)
  if (out?.ok) return { text: out.text }
  return {
    wrong:
      out?.message ||
      (noSignal.value
        ? __('No signal. The note stays here until you try again.')
        : unheard()),
  }
}

// the turn being answered was spoken: its answer may be read aloud
let spokenTurn = false

/**
 * A recorded note as the person's message: doco hears it, logs it as spoken and
 * answers it (voice_api.say). Its words take the bubble's place as soon as they
 * are known. With no signal it waits on this device (composables/outbox) and goes
 * by itself. Resolves to '' or to why it could not be sent.
 */
export async function sendVoice(blob, { ms = 0 } = {}) {
  const ctx = assistant.context || screenContext(currentRoute())
  const context = JSON.stringify(
    assistant.contextOn ? ctx : { route: ctx?.route || '' },
  )
  let kept = keepReply({
    _for: 'muelle',
    _file: { name: noteName(blob.type), type: blob.type },
    content_type: 'audio',
    message: '',
    context,
    ms,
  })
  if (kept && !(await keepReplyFile(kept, blob))) {
    discardOutbox(kept)
    kept = ''
  }
  const status = await loadStatus()
  if (!status?.enabled) {
    if (kept) discardOutbox(kept)
    return unheard()
  }
  const clientId = kept || newClientId()
  const message = {
    id: clientId,
    role: 'user',
    text: '',
    pending: true,
    files: [],
    voice: { ms },
  }
  const drop = () =>
    (assistant.messages = assistant.messages.filter((m) => m.id !== clientId))
  assistant.error = ''
  retired.busy = false
  // the sheet opens on the note while it is being heard
  assistantWanted.value = true
  assistant.open = true
  if (!assistant.loaded) {
    // the note does not wait for a conversation the network holds
    const read = loadHistory()
    if (!noSignal.value)
      await Promise.race([
        read,
        new Promise((resolve) => setTimeout(resolve, 4000)),
      ])
  }
  assistant.messages = [...assistant.messages, message]
  let out
  if (kept)
    try {
      const { waits, serverId } = await sendKept(kept, { file: blob })
      if (waits) {
        drop()
        return ''
      }
      out = serverId
    } catch (error) {
      drop()
      return sentenceOf(error, unheard())
    }
  else out = await postNote('say', blob, { context, client_id: clientId })
  if (!out?.ok) {
    drop()
    return out?.message || unheard()
  }
  patchMessage(clientId, { text: out.text, pending: false })
  assistant.thinking = true
  spokenTurn = true
  armWatchdog()
  return ''
}

export function retry(message) {
  if (message.kept) return retryOutbox(message.id)
  assistant.messages = assistant.messages.filter((m) => m.id !== message.id)
  return send(message.text, { files: message.files || [] })
}

/** «Reintentar» on a reply that failed: ask the question before it again. */
export function retryAnswer(message) {
  const at = assistant.messages.findIndex((m) => m.id === message.id)
  const question = assistant.messages
    .slice(0, at)
    .reverse()
    .find((m) => m.role === 'user')
  if (!question) return
  assistant.messages = assistant.messages.filter((m) => m.id !== message.id)
  return send(question.text, { files: question.files || [] })
}

function patchMessage(id, patch) {
  assistant.messages = assistant.messages.map((m) =>
    m.id === id ? { ...m, ...patch } : m,
  )
}

// The sheet's writes on one ordered queue: a tap answers on its card at once and
// its call goes behind the ones before it. doco's executors claim each proposal,
// so a tap that reaches them twice does nothing twice.
let writes = useTapWrites()

// The taps a card answers at once: a finding put off, silenced, seen, discarded,
// taken or started, and an approval declined. Any other tap may move money or
// reach someone outside (an approval, a parked proposal, a draft approved and
// sent, a transfer seen in the bank): «Aplicando…» until Muelle's reply about it.
const AT_THE_TAP = /^rda:[mnvdte]:|^agr:[^:]+:[^:]+:r$/

function setCard(id, state) {
  assistant.cards = { ...assistant.cards, [id]: state }
}

// Every tap on a card waits for Muelle's reply about it, oldest first: Muelle
// answers taps in turn, so a reply (progress lines and repaints aside) is the
// oldest waiting tap's, and one card's reply never settles another card. A
// ticket: { id (the card), state (what it says once the reply comes; null when
// it said it at the tap), answered (doco took the tap), lost (the callback's
// answer never came back), reply (Muelle's, when it came first) }.
let expected = []

function drop(ticket) {
  expected = expected.filter((t) => t !== ticket)
}

/**
 * A tap's reply came (or never will): its card says what happened. `by`:
 * 'reply' (Muelle's reply about it), 'failed' (that reply says the write did
 * not apply), 'next' (doco took a later tap) or 'silence' (no reply came). An
 * answer lost on the way that no reply settles reads not applied, with its
 * buttons back: a tap again does nothing twice.
 */
function settle(ticket, by = 'reply') {
  drop(ticket)
  if (!ticket.state || assistant.cards[ticket.id] !== 'sending') return
  if (by === 'failed') setCard(ticket.id, 'notApplied')
  else if (ticket.lost && by !== 'reply') {
    if (assistant.awaitingReceipt === ticket.id)
      assistant.awaitingReceipt = null
    setCard(ticket.id, 'failed')
  } else setCard(ticket.id, ticket.state)
}

/** The tap's callback answered (or its answer was lost) after Muelle's reply about it came: the card says it now, and an approved write's reply is its receipt. */
function settleEarly(ticket, approved) {
  const reply = ticket.reply
  settle(ticket, reply.failed ? 'failed' : 'reply')
  if (!approved || reply.failed) return
  patchMessage(reply.id, { receiptOf: ticket.id })
  if (!reply.linked) assistant.awaitingReceipt = ticket.id
}

/** What a reply says about the tap it answers: the message, whether the write did not apply, whether it names the saved record. */
function replyOf(message, payload = {}) {
  return {
    id: message.id,
    failed: payload.receipt === 'failed',
    linked: Boolean(firstRecordLink(message.text)),
  }
}

/** Muelle's reply about `ticket` came: its card settles now, or when its callback answers. */
function pay(ticket, reply) {
  if (ticket.answered) return settle(ticket, reply.failed ? 'failed' : 'reply')
  drop(ticket)
  ticket.reply = reply
}

/** Which waiting tap a reply is about: { ticket } for the oldest one's, { receipt } for an approved card's receipt that came after its first reply, {} for none. */
function replyAbout(incoming, payload) {
  const waiting = assistant.awaitingReceipt
  if (
    waiting &&
    !expected.some((t) => t.id === waiting) &&
    (payload.receipt === 'failed' || firstRecordLink(incoming.text))
  )
    return { receipt: waiting }
  return expected.length ? { ticket: expected[0] } : {}
}

/** A choice under a reply: the message closes at once with the option as its state (doco closes it too and tells every screen showing it); a refusal opens it again. */
export async function choose(message, choice) {
  patchMessage(message.id, { answered: choice.label })
  const ok = await tap(choice.data, null, message.mid)
  if (!ok) patchMessage(message.id, { answered: null })
  return ok
}

/** A tap on a card or a choice: the same callback strings as the Desk. The card shows at the tap the state doco will answer, or «Aplicando…» while a tap that may move money or reach someone waits for Muelle's reply; the callback waits its turn on the queue, and a refusal brings the buttons back with the reason. Answers true, false (refused) or null (the answer was lost: Muelle's reply settles the card). */
export function tap(data, cardId = null, mid = null) {
  const approved = /:a$|^act:/.test(data)
  const answer = approved ? 'confirmed' : 'changed'
  const now = Boolean(cardId) && AT_THE_TAP.test(data)
  const owed = Boolean(cardId) && !now
  if (cardId) setCard(cardId, now ? answer : 'sending')
  assistant.error = ''
  return writes.enqueue(async () => {
    const ticket = cardId ? { id: cardId, state: owed ? answer : null } : null
    if (ticket) expected.push(ticket)
    let lost = false
    try {
      await call(`${ASSISTANT_API}.callback`, mid ? { data, mid } : { data })
    } catch (error) {
      if (!owed || httpStatus(error)) {
        if (ticket) drop(ticket)
        if (cardId) setCard(cardId, 'failed')
        assistant.error = errorText(error)
        return false
      }
      // no answer came back: doco may have the tap, so the card keeps
      // «Aplicando…» until Muelle's reply, and a silence reads not applied
      lost = true
      ticket.lost = true
    }
    if (ticket?.reply) {
      // Muelle's reply came before this answer did: nothing left to wait for
      settleEarly(ticket, approved)
      return true
    }
    if (ticket) {
      ticket.answered = true
      // doco took this tap: an earlier one whose answer was lost and still has
      // no reply gets its buttons back
      const at = expected.indexOf(ticket)
      if (!lost && at > 0)
        for (const before of expected.slice(0, at))
          if (before.lost) settle(before, 'next')
    }
    if (cardId && approved) assistant.awaitingReceipt = cardId
    assistant.thinking = true
    armWatchdog()
    return lost ? null : true
  })
}

// No answer came back, or doco fell over: the same answer can go once more, and
// doco answers a resent one with what the first one did. A 4xx is its reasoned «no».
function answerLost(error) {
  const status = httpStatus(error)
  return !(status >= 400 && status < 500)
}

async function applyDecision(card, choice) {
  const args = { session_id: card.sid, choices: JSON.stringify([choice]) }
  try {
    return await call(`${ASSISTANT_API}.decision_apply`, args)
  } catch (error) {
    if (!answerLost(error)) throw error
    return call(`${ASSISTANT_API}.decision_apply`, args)
  }
}

/** An answer on a decision card (DecisionCard.vue): the card closes at the tap with what was asked (`asked`: { action, summary }), and doco's decision_apply (the same resolvers and gates as a tap) follows on the queue. Its row says what was done; a refusal opens the card again with the reason. */
export function answerCard(card, choice, asked = null) {
  const key = cardKey(card)
  const mark = (value) => {
    const next = { ...assistant.decisions }
    if (value) next[key] = value
    else delete next[key]
    assistant.decisions = next
  }
  const local = answeredLocally(card, asked)
  const before = new Map()
  assistant.messages = assistant.messages.map((m) => {
    if (!m.card || cardKey(m.card) !== key) return m
    before.set(m.id, toRaw(m.card))
    return { ...m, card: local }
  })
  mark({ state: 'sending' })
  // only the card this tap drew changes: doco's own edit of the message stays
  const swap = (to) => {
    assistant.messages = assistant.messages.map((m) =>
      toRaw(m.card) === local ? { ...m, card: to(m) } : m,
    )
  }
  const putBack = (error) => {
    swap((m) => before.get(m.id) || card)
    mark(error ? { state: 'failed', error } : null)
    return false
  }
  return writes.enqueue(async () => {
    let result
    try {
      result = await applyDecision(card, choice)
    } catch (error) {
      return putBack(errorText(error))
    }
    if (!result?.ok)
      return putBack(
        result?.reason === 'expired'
          ? __(
              'This question is closed. Send the document again if something is missing.',
            )
          : __('It was not applied. Try again.'),
      )
    if (result.errors?.length)
      return putBack(
        String(result.errors[0].summary || '') ||
          __('It was not applied. Try again.'),
      )
    const row =
      (result.rows || []).find((r) => r.n === choice.di + 1) || result.rows?.[0]
    // nothing applied and nothing refused: doco said why in the chat
    if (!row) return putBack('')
    swap(() => answeredLocally(card, row))
    mark(null)
    return true
  })
}

function ours(payload) {
  const chat = assistant.status?.chat_id
  return (
    Boolean(payload) && (!chat || !payload.chat_id || payload.chat_id === chat)
  )
}

export function onMessage(payload) {
  if (!ours(payload)) return
  if (isRetired(payload)) {
    if (!isProgress({ text: payload.text, buttons: payload.buttons }))
      retired.busy = false
    return
  }
  const incoming = normalizeRow({ ...payload, kind: 'bot' })
  const index = payload.edit
    ? assistant.messages.findIndex((m) => m.mid && m.mid === payload.mid)
    : -1
  if (payload.edit && payload.answered) {
    // a message closed by its answer: only that message changes; the turn the
    // tap started keeps its progress
    if (index >= 0) patchMessage(assistant.messages[index].id, incoming)
    return
  }
  // a repaint of a message already said (a card whose other proposals are
  // still open) is no reply; a progress line that becomes the answer is
  const reply =
    !isProgress(incoming) &&
    (index < 0 || isProgress(assistant.messages[index]))
  const about = reply ? replyAbout(incoming, payload) : {}
  if (reply && canvas.pending.length) incoming.canvas = takePendingCanvas()
  if (index >= 0) {
    const next = assistant.messages.slice()
    next[index] = {
      ...next[index],
      ...incoming,
      receiptOf: next[index].receiptOf,
    }
    assistant.messages = next
  } else {
    // The receipt is the reply that names the saved record; the agent's own
    // words may land first («Quedó ligado…»), so the card keeps waiting for
    // the line with the link (SHELL-S2c walk, 305px). Another card's reply
    // is not its receipt.
    const waiting = assistant.awaitingReceipt
    if (waiting && reply && (about.ticket?.id || waiting) === waiting) {
      incoming.receiptOf = waiting
      if (payload.receipt === 'failed') {
        // doco books/action_cards.receipt_markup: the approved write did not
        // apply, so the card must not read «Hecho»
        assistant.cards = {
          ...assistant.cards,
          [assistant.awaitingReceipt]: 'notApplied',
        }
        assistant.awaitingReceipt = null
      } else if (firstRecordLink(incoming.text))
        assistant.awaitingReceipt = null
    }
    assistant.messages = [...assistant.messages, incoming]
  }
  if (isProgress(incoming)) {
    assistant.progress = incoming.text
    assistant.thinking = true
  } else if (reply) {
    if (spokenTurn && answersAloud.value && incoming.text)
      readAloud(incoming.id, incoming.text)
    spokenTurn = false
    // the oldest waiting tap's reply; one whose callback has not answered yet
    // settles when it does
    if (about.ticket) pay(about.ticket, replyOf(incoming, payload))
    assistant.progress = ''
    // still thinking while a tap doco took waits for its reply
    assistant.thinking = expected.some((t) => t.answered)
    assistant.error = ''
  }
  armWatchdog()
}

/** canvas.py publishes once the turn commits, so the answer a file belongs to is usually on screen already and takes it now; while the turn still runs (the last line is the question or a progress line) it waits for the answer. */
export function onCanvasWritten(payload) {
  onCanvasEvent(payload)
  if (!canvas.pending.length) return
  const last = assistant.messages[assistant.messages.length - 1]
  if (!last) {
    takePendingCanvas()
    return
  }
  if (last.role !== 'bot' || isProgress(last)) return
  const files = takePendingCanvas()
  const kept = (last.canvas || []).filter(
    (f) => !files.some((n) => n.file === f.file),
  )
  assistant.messages = [
    ...assistant.messages.slice(0, -1),
    { ...last, canvas: [...kept, ...files] },
  ]
}

/** A step of a turn (doco_assistant_activity): the thinking line's detail. */
export function onActivityEvent(payload) {
  if (!ours(payload) || retired.clients.has(payload.client_id)) return
  const turn = onActivity(payload)
  if (turn && missingSteps(turn)) healSteps(turn)
}

// A step the socket lost comes back from doco's snapshot: once per turn, after
// a moment for an event that is only late (it may still arrive on its own).
export const HEAL_MS = 400
const healed = new Set()
function healSteps(turn) {
  if (healed.has(turn)) return
  healed.add(turn)
  const asked = generation
  setTimeout(() => {
    if (asked === generation && missingSteps(turn))
      loadActivity(() => asked === generation)
  }, HEAL_MS)
}

/** A turn's receipt (doco_assistant_usage): its model calls and tokens. */
export function onUsageEvent(payload) {
  if (!ours(payload) || retired.clients.has(payload.client_id)) return
  onUsage(payload)
}

export function onTyping(payload) {
  if (!ours(payload) || retired.busy) return
  assistant.thinking = true
  armWatchdog()
}

/** A reset from another tab or the Desk; our own one already emptied the log. */
export function onReset(payload) {
  if (!ours(payload) || ownReset.pending) return
  if (payload?.cutoff && payload.cutoff === ownReset.cutoff) return
  retireConversation()
  loadHistory()
}

let boundSocket = null
function onReconnected() {
  if (assistant.open) loadHistory()
}
/** Listen on the app's socket once; a reconnect reloads what was missed. */
export function bindSocket(socket) {
  if (!socket || boundSocket === socket) return
  boundSocket = socket
  socket.on('doco_assistant_message', onMessage)
  socket.on('doco_assistant_typing', onTyping)
  socket.on('doco_assistant_reset', onReset)
  socket.on('doco_assistant_canvas', onCanvasWritten)
  socket.on('doco_assistant_activity', onActivityEvent)
  socket.on('doco_assistant_usage', onUsageEvent)
  // «/btw»: answers on the side sheet, never in this conversation
  socket.on('doco_assistant_btw', (payload) =>
    onBtwEvent(payload, assistant.status?.chat_id),
  )
  window.addEventListener('socket:reconnected', onReconnected)
}

/** Open the sheet. `text` with `send: true` asks at once (a suggestion's prepared question); without it the text waits in the composer. */
export async function openAssistant({ text = '', send: ask = false } = {}) {
  const status = await loadStatus()
  if (!status?.enabled) return false
  assistantWanted.value = true
  assistant.open = true
  assistant.contextOn = true
  if (!assistant.loaded) await loadHistory()
  // The first door can ask before the sheet has mounted and named the screen.
  if (!assistant.context) assistant.context = screenContext(currentRoute())
  if (text && ask) await send(text)
  else if (text) assistant.draft = text
  assistant.focus += 1
  return true
}

function currentRoute() {
  const { pathname = '', search = '' } = globalThis.location || {}
  return { fullPath: `${pathname.replace(/^\/crm(?=\/|$)/u, '')}${search}` }
}

export function closeAssistant() {
  assistant.open = false
}

export function toggleAssistant() {
  return assistant.open ? closeAssistant() : openAssistant()
}

/** Tests only. */
export function _resetAssistant() {
  Object.assign(assistant, {
    status: null,
    open: false,
    full: false,
    messages: [],
    thinking: false,
    progress: '',
    error: '',
    draft: '',
    attachments: [],
    focus: 0,
    context: null,
    contextOn: true,
    cards: {},
    decisions: {},
    awaitingReceipt: null,
    loaded: false,
  })
  writes = useTapWrites()
  expected = []
  spokenTurn = false
  _resetAssistantDoor()
  _resetActivity()
  healed.clear()
  prefetched = null
  dropCachedList(HISTORY_CACHE)
  retired.clients.clear()
  retired.mids.clear()
  retired.busy = false
  generation = 0
  Object.assign(ownReset, { pending: false, cutoff: '' })
  boundSocket = null
  resetPageContexts()
  clearTimeout(silence)
}
