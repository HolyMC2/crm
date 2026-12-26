// The Bandeja's queue stacks groups above the conversations: Sin asignar,
// Limpiados, Archivados and, on Todos, Comentarios. With two or more of them
// Sin asignar and Comentarios start folded to their header row, so the first
// conversations with known customers show on the first screen. What the
// person opens or folds stays on this device per company (utils/pliegue.js);
// a search opens the groups it found and remembers nothing, and the group that
// holds the open chat shows its row until the person folds it.
import { createPliegue } from '@/utils/pliegue'

export const BANDEJA_PLIEGUE_STORAGE = 'muelle.bandeja.grupos.v1'
export const bandejaPliegue = createPliegue({
  key: BANDEJA_PLIEGUE_STORAGE,
  max: 10,
})

/** Whether group `key` shows its rows. `shown`: the groups above the conversations now; `matched`: the search found rows in it; `holdsSelection`: the open chat is one of its rows; `asked`: the person came by the link that names what waits; `toggled`: a tap made during this search or since the open chat changed. */
export function groupOpen(
  key,
  {
    shown = [],
    remembered = {},
    searching = false,
    matched = false,
    holdsSelection = false,
    asked = false,
    toggled,
  } = {},
) {
  if (typeof toggled === 'boolean') return toggled
  if (holdsSelection || asked || (searching && matched)) return true
  if (typeof remembered[key] === 'boolean') return remembered[key]
  return shown.length < 2
}
