// A room's writes answer at the tap: a message shows in the thread as it goes
// (its files upload side by side), a card shows the answer asked for, and an
// archived room opens again at once. The writes run one after another in the
// tap queue (composables/useTapWrites); the server's answer replaces what was
// shown, and a refusal puts it back with the reason.
import { onBeforeUnmount, reactive, ref } from 'vue'
import { toast } from 'frappe-ui'
import { prepareImage } from '@/components/ui/imageFiles'
import { useTapWrites } from '@/composables/useTapWrites'
import { salasApi, uploadToRoom } from '@/salas/api'
import { nowAt } from '@/salas/when'
import { errorText, httpStatus } from '@/utils/errorText'

// A lost answer goes again with the same request (the post's `client_id`) after these waits.
export const RESEND_MS = [1500, 4000]
const REOPEN = 'reopen'
const NOT_SENT = 'No se mandó. Revisa tu conexión e inténtalo de nuevo.'
const NOT_DONE = 'No se aplicó. Inténtalo de nuevo.'

/** No answer came back (no connection, a server fault): the same request may go again. A 4xx is the server's reasoned «no». */
export function answerLost(error) {
  const status = httpStatus(error)
  return !status || status >= 500
}

async function kept(send) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await send()
    } catch (error) {
      if (!answerLost(error) || attempt >= RESEND_MS.length) throw error
      await new Promise((resolve) => setTimeout(resolve, RESEND_MS[attempt]))
    }
  }
}

function newClientId() {
  return (
    globalThis.crypto?.randomUUID?.() ||
    `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
  )
}

/** The words a card shows while its tap is on its way: the button's own, and whom or why it picked. */
export function askedAnswer(button, value, members = []) {
  const label = button?.label || button?.key || ''
  if (!value) return label
  const person =
    button?.pick === 'member' && members.find((m) => m.user === value)
  return `${label}: ${person ? person.name : value}`
}

/**
 * room()        the room's name now
 * header()      the room as read ({ status, record, members… }), or null
 * messages      the thread as read (a ref)
 * merge(list)   put the server's messages in the thread
 * readAgain()   read the room's newest page again (a promise that never
 *               rejects: a read that fails leaves the thread as it was)
 */
export function useSalaWrites({ room, header, messages, merge, readAgain }) {
  const writes = useTapWrites()
  // messages on their way or refused, in the order they were sent
  const outbox = ref([])
  // a card answered at the tap: message name → the card as it shows until the server answers
  const cardsAsked = reactive({})
  // message name → why its card's tap did not go
  const cardErrors = reactive({})
  // blob URLs of the files this page shows before the server has them
  const owned = new Set()
  let owed = false
  let gone = false

  function me() {
    return (header()?.members || []).find((m) => m.me) || {}
  }

  // After the run: the one read an event asked for while the writes were on their way.
  function afterRun() {
    if (gone || writes.queued || !owed) return
    owed = false
    readAgain()
  }

  /** A room event (a message, a card, someone in or out): read now, or once the writes on their way have answered. */
  function changed() {
    if (writes.queued) owed = true
    else readAgain()
  }

  function queue(task) {
    return writes.run(task, { settle: false }).finally(afterRun)
  }

  function fileUrl(item) {
    if (item.previewUrl) {
      owned.add(item.previewUrl)
      return item.previewUrl
    }
    const url = globalThis.URL?.createObjectURL?.(item.file) || ''
    if (url) owned.add(url)
    return url
  }

  /** The composer's draft ({ body, files, chosen, mentions, para, outside, toCustomer }) as a message in the thread now. */
  function send(draft) {
    const files = draft.files || []
    const last = messages.value.at(-1)?.at || ''
    const now = nowAt()
    const person = me()
    const clientId = newClientId()
    const message = reactive({
      name: `local-${clientId}`,
      client_id: clientId,
      kind: files.length && !draft.body.trim() ? 'File' : 'Text',
      sender: person.user || '',
      sender_name: person.name || '',
      mine: true,
      body: draft.body,
      files: files.map((item) => ({
        name: item.id,
        file_name: item.name,
        url: fileUrl(item),
        kind: item.kind,
      })),
      mentions: (draft.mentions || []).map((p) => ({ ...p, me: false })),
      at: last > now ? last : now,
      card: null,
      outside: null,
      room: room(),
      state: 'sending',
      lost: false,
      error: '',
      draft,
    })
    outbox.value = [...outbox.value, message]
    deliver(message)
    return message
  }

  function deliver(message) {
    message.state = 'sending'
    message.lost = false
    message.error = ''
    const { draft } = message
    const target = message.room
    // Every file uploads now, side by side; the post waits for all of them.
    const uploads = (draft.files || []).map(async (item) => {
      if (!item.uploaded) {
        const file = await prepareImage(item.file)
        item.uploaded = await kept(() => uploadToRoom(target, file))
      }
      return item.uploaded.name
    })
    // Promise.all in the task meets each failure; this only keeps one that
    // fails before the task runs from reading as unhandled.
    uploads.forEach((upload) => upload.catch(() => {}))
    return queue(async () => {
      try {
        const names = await Promise.all(uploads)
        const saved = await kept(() =>
          salasApi('post', {
            room: target,
            body: draft.body,
            files: JSON.stringify(names),
            mentions: JSON.stringify((draft.mentions || []).map((p) => p.user)),
            client_id: message.client_id,
            ...(draft.para?.length
              ? {
                  outside: JSON.stringify(draft.outside || []),
                  to_customer: draft.toCustomer ? 1 : 0,
                }
              : {}),
          }),
        )
        settle(message, saved)
      } catch (error) {
        const lost = answerLost(error)
        // Only the answer may be lost: the room says whether the message is in it.
        if (lost && !gone && (await inThread(message))) return
        if (gone) {
          toast.error(errorText(error, NOT_SENT))
          return
        }
        message.state = 'failed'
        message.lost = lost
        message.error = lost ? '' : errorText(error, NOT_SENT)
        // A refusal may come from the room itself (archived): one read after
        // the run shows it, with «Abrir de nuevo».
        if (!lost) owed = true
      }
    })
  }

  /** The room, read again, holds the message the tap sent (the server kept it and its answer was lost). */
  async function inThread(message) {
    await readAgain()
    if (!isKnown(message.client_id)) return false
    outbox.value = outbox.value.filter((m) => m !== message)
    return true
  }

  /** A message the thread already has from the server, by the request id the tap gave it. */
  function isKnown(clientId) {
    return !!clientId && messages.value.some((m) => m.client_id === clientId)
  }

  // The server's message takes the place of the one shown at the tap; its
  // photos keep the picture already on screen.
  function settle(message, saved) {
    outbox.value = outbox.value.filter((m) => m !== message)
    if (!saved?.name || message.room !== room()) return
    const local = message.files
    merge([
      {
        ...saved,
        files: (saved.files || []).map((file, i) =>
          file.kind === 'image' && local[i]?.kind === 'image' && local[i].url
            ? { ...file, preview: local[i].url }
            : file,
        ),
      },
    ])
  }

  /** «Reintentar» after a lost answer: the same message, the same request id. */
  function retry(message) {
    if (message.state !== 'failed' || !message.lost) return
    deliver(message)
  }

  /** «Editar» after a refusal: the message leaves the thread and its draft goes back to the box. */
  function edit(message) {
    if (message.state !== 'failed') return null
    outbox.value = outbox.value.filter((m) => m !== message)
    // The box shows the files again. One already filed in the room goes with
    // the next «Mandar» as it is; one whose upload was refused has no
    // `uploaded` and uploads again.
    for (const item of message.draft.files || [])
      if (item.previewUrl) owned.delete(item.previewUrl)
    return message.draft
  }

  function cardOf(name) {
    return messages.value.find((m) => m.name === name)?.card || null
  }

  /** A tap on a card's button: the card shows the answer asked for at once. */
  function answerCard(message, action, value) {
    const key = message.name
    const card = cardOf(key) || message.card
    if (!action || !card || writes.pending.has(key)) return
    const button = (card.actions || []).find((a) => a.key === action)
    const before = card.answer?.at || ''
    writes.pending.add(key)
    delete cardErrors[key]
    cardsAsked[key] = {
      ...card,
      actions: [],
      answer: {
        text: askedAnswer(button, value, header()?.members),
        by: me().name || '',
        at: '',
        asked: true,
      },
    }
    queue(async () => {
      try {
        const data = await salasApi('card_action', {
          message: key,
          action,
          ...(value ? { value } : {}),
        })
        // The card as it reads now: its answer and the buttons it keeps.
        if (data?.message) merge([data.message])
      } catch (error) {
        let reason = errorText(error, NOT_DONE)
        if (answerLost(error)) {
          // The answer was lost, not the tap: the room says whether it went.
          await readAgain()
          if ((cardOf(key)?.answer?.at || '') !== before) reason = ''
        }
        if (reason) cardErrors[key] = reason
      } finally {
        delete cardsAsked[key]
        writes.pending.delete(key)
      }
    })
  }

  /** «Abrir de nuevo»: the room shows open at once; the server's «opened again» line follows. */
  function reopen() {
    const row = header()
    const record = row?.record
    if (!record || writes.pending.has(REOPEN)) return
    writes.pending.add(REOPEN)
    queue(async () => {
      try {
        await salasApi('open_for_record', {
          doctype: record.doctype,
          name: record.name,
        })
        if (header() === row) row.status = 'Open'
        owed = true
      } catch (error) {
        let open = false
        if (answerLost(error)) {
          await readAgain()
          open = header()?.status === 'Open'
        }
        if (!open) toast.error(errorText(error, 'No se pudo abrir de nuevo.'))
      } finally {
        writes.pending.delete(REOPEN)
      }
    })
  }

  const reopening = () => writes.pending.has(REOPEN)

  /** Another room on the same page: nothing of the last one shows. */
  function reset() {
    for (const key of Object.keys(cardsAsked)) delete cardsAsked[key]
    for (const key of Object.keys(cardErrors)) delete cardErrors[key]
    owed = false
  }

  onBeforeUnmount(() => {
    gone = true
    for (const url of owned) globalThis.URL?.revokeObjectURL?.(url)
    owned.clear()
  })

  return {
    outbox,
    isKnown,
    cardsAsked,
    cardErrors,
    send,
    retry,
    edit,
    answerCard,
    reopen,
    reopening,
    changed,
    reset,
  }
}
