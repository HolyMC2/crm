// «Que lo haga Muelle» on a pendiente (doco pendientes/muelle.py): the hand-off
// to the assistant, which works it as an encargo in the person's own
// conversation, and how that encargo reads on the pendiente's page.
import { call } from 'frappe-ui'
import { pendientesApi, requestId } from '@/composables/usePendientes'

export const ENCARGO_ACTION =
  'doco.docoutils.assistant.shell_api.encargo_accion'
/** While Muelle works on it the page reads it again this often (visible only). */
export const WORKING_MS = 15000
/** While it waits on the person or a date, less often. */
export const WAITING_MS = 60000

const OPEN = ['Programado', 'En curso', 'Esperando', 'Pospuesto']

/** Muelle still has it: the page keeps following it. */
export function muelleOpen(muelle) {
  return OPEN.includes(muelle?.estado)
}

/** How often the page reads an open encargo again; 0 once it is over. */
export function muelleBeat(muelle) {
  if (!muelleOpen(muelle)) return 0
  return muelle.estado === 'En curso' ||
    (muelle.estado === 'Programado' && !muelle.ultimo_error)
    ? WORKING_MS
    : WAITING_MS
}

/** What the page says of the encargo: { tone, title, detail, action }, null without one. `action` is the one button besides opening the chat: 'answer', 'review' or 'continue'. */
export function muelleLine(muelle) {
  if (!muelle?.estado) return null
  const step = muelle.paso
    ? __('Step {0} of {1}: {2}', [
        muelle.paso,
        muelle.pasos,
        muelle.paso_texto || '',
      ])
    : ''
  switch (muelle.estado) {
    case 'En curso':
      return {
        tone: 'working',
        title: __('Muelle is working on it'),
        detail: step,
      }
    case 'Programado':
      if (muelle.ultimo_error)
        return {
          tone: 'stopped',
          title: __('Muelle stopped'),
          detail: muelle.ultimo_error,
          action: 'continue',
        }
      return {
        tone: 'working',
        title: muelle.cuando_es
          ? __('Muelle starts {0}', [muelle.cuando_es])
          : __('Muelle is starting'),
        detail: step,
      }
    case 'Esperando':
      if (muelle.espera === 'Respuesta')
        return {
          tone: 'ask',
          title: __('Muelle asked you'),
          detail: muelle.pregunta ? `«${muelle.pregunta}»` : step,
          action: 'answer',
        }
      if (muelle.espera === 'Tarjeta')
        return {
          tone: 'ask',
          title: __('Muelle is waiting for you to decide its proposal'),
          detail: step,
          action: 'review',
        }
      if (muelle.espera === 'Fecha')
        return {
          tone: 'waiting',
          title: __('Muelle continues {0}', [muelle.cuando_es || '']),
          detail: muelle.pregunta || step,
        }
      return {
        tone: 'waiting',
        title: __('Muelle is waiting for it to arrive'),
        detail: muelle.pregunta || step,
      }
    case 'Pospuesto':
      return {
        tone: 'stopped',
        title: __('Muelle paused it'),
        detail: muelle.ultimo_error || muelle.pregunta || '',
        action: 'continue',
      }
    case 'Hecho':
      return {
        tone: 'done',
        title: __('Muelle finished'),
        detail: muelle.resultado || '',
      }
    default:
      return null
  }
}

/** A list row's word for Muelle's encargo: { label, tone }, null without one. Same tones as the record's card (muelleLine). */
export function muelleChip(muelle) {
  switch (muelle?.estado) {
    case 'En curso':
    case 'Programado':
      return {
        label: __('Muelle is on it', null, 'Muelle chip'),
        tone: 'working',
      }
    case 'Esperando':
      return ['Respuesta', 'Tarjeta'].includes(muelle.espera)
        ? {
            label: __('Muelle is waiting for you', null, 'Muelle chip'),
            tone: 'ask',
          }
        : {
            label: __('Muelle is waiting', null, 'Muelle chip'),
            tone: 'waiting',
          }
    case 'Pospuesto':
      return {
        label: __('Muelle paused it', null, 'Muelle chip'),
        tone: 'stopped',
      }
    case 'Hecho':
      return { label: __('Muelle finished', null, 'Muelle chip'), tone: 'done' }
    default:
      return null
  }
}

/** The hand-off: { row, encargo, started } (doco pendientes.api.encargar). A hand-off sent again after a lost answer passes its first `request_id`. */
export function handToMuelle(target, request_id = requestId()) {
  return pendientesApi('encargar', {
    doctype: target.doctype,
    name: String(target.name),
    request_id,
  })
}

/** «Seguir»: the agenda's own action, so the encargo runs again within a minute. */
export function continueMuelle(encargo) {
  return call(ENCARGO_ACTION, { encargo, accion: 'seguir' })
}
