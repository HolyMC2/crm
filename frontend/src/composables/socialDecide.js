// «Aprobar» and «Rechazar» of a post, the same from its card in «Te toca» and from the
// composer. «Aprobar» arms the publish and «Rechazar» has no way back on the server: the
// screen paints the post as asked at the tap, and the write waits out the undo window
// behind the toast's «Deshacer». Its answer is the post as the calendar shows it; a
// refusal paints it back and hands over the reason.
import { useTapWrites } from '@/composables/useTapWrites'
import { inputDialog } from '@/utils/dialogs'
import { errorText } from '@/utils/errorText'
import { afterUndo, answerLost, callKept, tapToast } from '@/utils/undoWindow'

/**
 * `paint(post)`: the post's new fields; `asked(post)`: the tap was taken;
 * `refused(post, why, toast)`: it did not go through.
 */
export function useDecidePost({ paint, refused, asked = () => {} }) {
  const writes = useTapWrites()

  function decide(post, kind, reason = '') {
    const { name, status } = post
    if (!name || writes.pending.has(name)) return
    const before = { name, status }
    const approve = kind === 'approve'
    asked(post)
    paint({ name, status: approve ? 'Scheduled' : 'Cancelado' })
    const words = approve ? __('Aprobando…') : __('Rechazado')
    let cancel = () => false
    const said = tapToast(words, {
      asked: approve,
      undo: () => {
        if (!cancel()) return false
        paint(before)
        return true
      },
    })
    cancel = afterUndo(({ keepalive } = {}) => {
      // the window is over: the toast keeps what was asked, without «Deshacer»
      if (approve) said.asked(words)
      else said.done(words)
      writes.pending.add(name)
      writes.run(
        async () => {
          try {
            const row = await callKept(
              `doco_marketing.api.social.${kind}`,
              approve ? { name } : { name, reason },
              { keepalive },
            )
            if (row?.name) paint(row)
            if (approve) said.done(__('Aprobado y programado'))
          } catch (error) {
            paint(before)
            const why = answerLost(error)
              ? __('No connection')
              : errorText(
                  error,
                  approve
                    ? __('No se pudo aprobar')
                    : __('No se pudo rechazar'),
                )
            refused(post, why, said)
          } finally {
            writes.pending.delete(name)
          }
        },
        { settle: false },
      )
    })
  }

  return {
    approve: (post) => decide(post, 'approve'),
    reject: (post) =>
      inputDialog({
        title: __('Rechazar publicación'),
        message: __('Motivo del rechazo (opcional):'),
        type: 'textarea',
        placeholder: __('Motivo…'),
        confirmLabel: __('Rechazar'),
        theme: 'red',
        onConfirm: (reason) => decide(post, 'reject', reason),
      }),
  }
}
