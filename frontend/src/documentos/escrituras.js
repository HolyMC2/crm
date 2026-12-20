import { sendUntilAnswered } from '@/composables/useTapWrites'
import { httpStatus } from '@/utils/errorText'
import { docApi } from './api'

// A documentos write that answers at the tap goes behind the screen with a
// request id; an answer that never came goes again with the same id, and the
// server answers a repeat with what the first one did (crm.api.documentos
// _replayed), so nothing is made or confirmed twice.
export const RESEND_MS = [1500, 4000]

/** No answer came (offline, a gateway that gave up) or the first send is still saving (429): the same request may go again. A server error (500) rolled the write back and says why: it is a refusal. */
export function answerLost(error) {
  const status = httpStatus(error)
  return !status || [429, 502, 503, 504].includes(status)
}

/** `docApi(method, args)` sent until it answers; `onLost` hears each answer that never came. */
export function sendKept(method, args, { onLost = () => {} } = {}) {
  return sendUntilAnswered(() => docApi(method, args), {
    lost: (error) => {
      const lost = answerLost(error)
      if (lost) onLost(error)
      return lost
    },
    waits: RESEND_MS,
  })
}
