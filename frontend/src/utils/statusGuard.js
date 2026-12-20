import { call } from 'frappe-ui'
import { createDialog } from '@/utils/dialogs'
import { postKeepalive } from '@/utils/postKeepalive'
import { stageLabel } from '@/utils/stageLabel'

// Statuses whose ENTRY can auto-send WhatsApp to the customer (taller tracker
// "entregado" template; doco_marketing campaign stage_entered enrollments).
// Every UI path that sets one of them passes through guardStatusChange so a
// human explicitly confirms first.
export const GUARDED_STATUSES = ['Completado', 'Entregado']
// Rename-tolerant matching: a cosmetic Desk rename («Entregado ✅», «Entregado
// al cliente») must NOT silently drop the guard. Fold accents/case and also
// stem-match — over-guarding just shows one extra confirm, which is the safe
// failure direction for a customer-facing auto-send.
const GUARD_STEMS = ['entregad', 'completad', 'deliver', 'complet']
const fold = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()

export function isGuardedStatus(status) {
  const f = fold(status)
  return (
    GUARDED_STATUSES.some((g) => fold(g) === f) ||
    GUARD_STEMS.some((st) => f.includes(st))
  )
}

/** `keepalive`: sent as the page goes away (hidden or closed), the request outlives it. */
export function setStatusSilent(
  referenceDoctype,
  referenceName,
  status,
  { keepalive = false } = {},
) {
  return (keepalive ? postKeepalive : call)(
    'doco_marketing.api.inbox.set_status',
    {
      reference_doctype: referenceDoctype,
      reference_name: referenceName,
      status,
      silent: 1,
    },
  )
}

// Wrap a status change: guarded statuses get an explicit dialog with TWO ways
// through — "Cambiar y avisar" (normal path, auto-sends fire) and, when the
// caller provides opts.onSilent, "Cambiar SIN avisar" (silent path for stale
// orders: status changes, customer gets nothing). Everything else runs straight
// through. Resolves 'changed' | 'silent' | false (cancelled) — callers that
// toast/refresh on success must await the outcome, not the call.
export function guardStatusChange(status, onConfirm, { onSilent } = {}) {
  if (!isGuardedStatus(status))
    return Promise.resolve(onConfirm()).then(() => 'changed')
  return new Promise((resolve, reject) => {
    let acted = false
    const run = (fn, outcome) => async (close) => {
      acted = true
      try {
        await fn()
        resolve(outcome)
      } catch (e) {
        reject(e)
      }
      close()
    }
    const message = onSilent
      ? __(
          'Este estado puede enviar un WhatsApp automático al cliente. Verifica que sea la conversación correcta. Para órdenes viejas/atrasadas usa «Cambiar SIN avisar» — el cliente no recibirá ningún mensaje.',
        )
      : __(
          'Este estado puede enviar un WhatsApp automático al cliente. Verifica que sea la conversación correcta.',
        )
    createDialog({
      title: __('¿Cambiar estado a «{0}»?', [stageLabel(status)]),
      message,
      onClose: () => {
        if (!acted) resolve(false)
      },
      actions: [
        {
          label: __('Cambiar y avisar al cliente'),
          variant: 'solid',
          theme: 'green',
          onClick: run(onConfirm, 'changed'),
        },
        ...(onSilent
          ? [
              {
                label: __('Cambiar SIN avisar'),
                variant: 'subtle',
                theme: 'gray',
                onClick: run(onSilent, 'silent'),
              },
            ]
          : []),
      ],
    })
  })
}
