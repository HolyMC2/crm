// Desktop three-pane split: queue | reading (conversation or decision deck) |
// panel (Datos del trato / capture form, or Al día's record aside). The right
// panel sits beside the middle pane only while every pane keeps its minimum
// width; without that room the panel folds to a strip, and opening it folds
// the queue instead, so neither the middle pane nor the record shrinks to a
// narrow column.
export const QUEUE_W = 360
export const PANEL_W = 320
export const READING_W = 560
export const ROOM_W = QUEUE_W + PANEL_W + READING_W

export const DECIDIR_QUEUE_W = 288
export const DECIDIR_DECK_W = 432
// 320 px readable content inside AlDiaRegistro plus its 40 px horizontal padding
export const DECIDIR_PANEL_W = PANEL_W + 40
export const DECIDIR_ROOM_W = DECIDIR_QUEUE_W + DECIDIR_DECK_W + DECIDIR_PANEL_W

/**
 * @param {object} p
 * @param {boolean} p.room the panes' row is at least ROOM_W wide
 * @param {boolean} p.queueFolded the worker folded the queue
 * @param {boolean|null} p.panelChoice the worker's open (true) or fold (false)
 *   of the data pane at this width; null follows the room
 * @returns {{ queue: boolean, panel: boolean, fold: boolean }} which panes show,
 *   and whether the data pane's fold strip shows
 */
export function inboxPanes({ room, queueFolded, panelChoice }) {
  if (room) return { queue: !queueFolded, panel: true, fold: false }
  const panel = panelChoice === true
  return { queue: !queueFolded && !panel, panel, fold: true }
}
