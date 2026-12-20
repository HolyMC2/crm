import { call, toast } from 'frappe-ui'
import { postKeepalive } from '@/utils/postKeepalive'

// A write that reaches a customer (a WhatsApp send, a post armed to publish) or
// a decline the server cannot take back waits UNDO_MS behind its toast's
// «Deshacer»: inside the window nothing has reached the server, so «Deshacer»
// only puts the screen back.
export const UNDO_MS = 4000

// «send it now» for every write still waiting out its window
const waiting = new Set()
let listening = false

// The page going away (a phone switching apps, the tab closed) does not take a
// decision with it: what waits leaves now, as a request that outlives the page.
function sendWaiting() {
  for (const fire of [...waiting]) fire({ keepalive: true })
}
function listen() {
  if (listening || typeof document === 'undefined') return
  listening = true
  globalThis.window?.addEventListener?.('pagehide', sendWaiting)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') sendWaiting()
  })
}

/** `go({ keepalive })` after the window (at once when the page goes away); returns «take it back», false once it left. */
export function afterUndo(go, ms = UNDO_MS) {
  listen()
  let timer = null
  const fire = (opts = {}) => {
    if (!waiting.delete(fire)) return
    clearTimeout(timer)
    go(opts)
  }
  waiting.add(fire)
  timer = setTimeout(fire, ms)
  return () => {
    if (!waiting.delete(fire)) return false
    clearTimeout(timer)
    return true
  }
}

/** One toast per tap: what was asked with «Deshacer» (`undo()` is false once the write left), then how it ended. Once the person closed it, only a problem shows again. */
export function tapToast(words, { asked = true, undo = null } = {}) {
  let closed = false
  const opts = {
    action: undo
      ? {
          label: __('Undo'),
          onClick: () => {
            // the window had just ended: the outcome still shows
            if (!undo()) closed = false
          },
        }
      : undefined,
    onDismiss: () => (closed = true),
  }
  const id = asked
    ? toast.loading(words, opts)
    : toast.success(words, { ...opts, duration: UNDO_MS })
  const again = (kind, text, extra = {}) =>
    toast[kind](text, { id, action: undefined, ...extra })
  return {
    asked: (text) => !closed && again('loading', text),
    done: (text) => !closed && again('success', text, { duration: 4000 }),
    info: (text) => again('info', text, { duration: 6000 }),
    problem: (text) => again('error', text, { duration: 8000 }),
    close: () => toast.dismiss(id),
  }
}

/** No answer came (no connection, a server fault): the same request may go again. A 4xx is the server's reasoned «no». */
export function answerLost(error) {
  const status = Number(error?.status || error?.httpStatus || 0)
  return (
    status >= 500 ||
    error instanceof TypeError ||
    globalThis.navigator?.onLine === false
  )
}

const RESEND_MS = [1500, 4000]

/** A write whose lost answer goes again with the same arguments (the server answers a repeat as it stands); `keepalive` when the page is going away. */
export async function callKept(method, args, { keepalive = false } = {}) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await (keepalive
        ? postKeepalive(method, args)
        : call(method, args))
    } catch (error) {
      if (!answerLost(error) || attempt >= RESEND_MS.length) throw error
      await new Promise((resolve) => setTimeout(resolve, RESEND_MS[attempt]))
    }
  }
}
