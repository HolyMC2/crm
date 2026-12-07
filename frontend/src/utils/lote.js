// «Decidir N» on /crm/decidir: many cards at once over doco's door
// (doco.pendientes.mesa preview / aplicar_lote). Pure helpers shared by the
// page, the grid, the bar, the preview sheet and their tests: what each chosen
// card carries (its option, a note, «Después», «Pasar a»), the lines the door
// takes, how a range is chosen with shift, and what the preview and the
// result say about each card.

const t = (text, replace) =>
  globalThis.window?.__
    ? globalThis.window.__(text, replace)
    : replace
      ? text.replace(/{(\d+)}/g, (match, index) => replace[index] ?? match)
      : text

// what the door does with each line (masivo.py `_veredicto`)
export const GOES = Object.freeze([
  'lista',
  'espera',
  'segunda',
  'despues',
  'programada',
  'pasada',
])

/** The option a chosen card starts with: what the bot left (a batch), else the recommended one. */
export function startOption(view, preset = null) {
  const keys = (view?.options || []).map((o) => o.key)
  if (preset?.opcion && keys.includes(preset.opcion)) return preset.opcion
  return view?.primary?.key || ''
}

/** A fresh tile for a card: its option, no note, nothing put off or passed. */
export function tileFor(view, preset = null) {
  return {
    opcion: startOption(view, preset),
    nota: preset?.nota || '',
    cambios: preset?.cambios || null,
    despues: '',
    programar: '',
    pasar: null,
  }
}

/**
 * The ids a click chooses: one id, or with shift every id between the last
 * one clicked (`anchor`) and this one, in the order on screen.
 */
export function rangeOf(ids, anchor, target, shift = false) {
  if (!shift || !anchor || anchor === target) return [target]
  const a = ids.indexOf(anchor)
  const b = ids.indexOf(target)
  if (a < 0 || b < 0) return [target]
  const [from, to] = a < b ? [a, b] : [b, a]
  return ids.slice(from, to + 1)
}

/** Choose or leave out `ids`: a range follows what the clicked card turned into. */
export function toggle(selected, ids, target) {
  const next = new Set(selected)
  const on = !selected.has(target)
  for (const id of ids) {
    if (on) next.add(id)
    else next.delete(id)
  }
  return next
}

/** The door's line for one chosen card (doco masivo.lineas_de). */
export function lineOf(view, tile) {
  const line = { card: view.id, huella: view.snapshot || '' }
  if (tile?.pasar?.usuario) {
    line.pasar_a = tile.pasar
    if (tile.nota) line.nota = tile.nota
    return line
  }
  if (tile?.despues) {
    line.despues = tile.despues
    return line
  }
  line.opcion = tile?.opcion || view.primary?.key || ''
  if (tile?.programar) line.programar = tile.programar
  if (tile?.nota) line.nota = tile.nota
  if (tile?.cambios && Object.keys(tile.cambios).length)
    line.cambios = tile.cambios
  return line
}

/** The lines of the chosen cards, in the order they show. */
export function linesOf(views, tiles, selected) {
  return views
    .filter((v) => selected.has(v.id))
    .map((v) => lineOf(v, tiles[v.id]))
}

/** The options every chosen card has (the bar's «Opción»), in the first card's order. */
export function commonOptions(views, selected) {
  const chosen = views.filter((v) => selected.has(v.id))
  if (!chosen.length) return []
  const [first, ...rest] = chosen
  return (first.options || []).filter((o) =>
    rest.every((v) => (v.options || []).some((x) => x.key === o.key)),
  )
}

/** «No a todas»: each chosen card's own «No» (its key differs per kind), with one reason. */
export function noToAll(views, selected, tiles, nota) {
  const next = { ...tiles }
  let left = 0
  for (const view of views) {
    if (!selected.has(view.id)) continue
    const no = view.negative || (view.options || []).find((o) => o.negative)
    if (!no) {
      left += 1
      continue
    }
    next[view.id] = {
      ...(next[view.id] || tileFor(view)),
      opcion: no.key,
      nota,
      despues: '',
      programar: '',
      pasar: null,
    }
  }
  return { tiles: next, left }
}

/** Set one field on every chosen tile (option, note, «Después», «Pasar a»). */
export function setAll(views, selected, tiles, patch) {
  const next = { ...tiles }
  for (const view of views) {
    if (!selected.has(view.id)) continue
    const tile = { ...(next[view.id] || tileFor(view)), ...patch }
    if (
      patch.opcion &&
      !(view.options || []).some((o) => o.key === patch.opcion)
    )
      tile.opcion = next[view.id]?.opcion || startOption(view)
    next[view.id] = tile
  }
  return next
}

/** «Aplicar las N sugeridas»: how many the door suggests for the chips on screen. */
export function suggestedCount(sugeridas = {}, state = {}) {
  if (state.kind) return sugeridas[state.kind] || 0
  return Object.values(sugeridas).reduce((n, v) => n + (Number(v) || 0), 0)
}

/** What a tile's line says it will do, before the preview. */
export function tileLabel(view, tile) {
  if (tile?.pasar?.usuario)
    return t('Pass to {0}', [tile.pasar.label || tile.pasar.usuario])
  if (tile?.despues) return t('Later')
  const option = (view.options || []).find((o) => o.key === tile?.opcion)
  const label = option?.label || view.primary?.label || ''
  return tile?.programar ? t('{0} at its time', [label]) : label
}

/** The preview's word for a line's verdict. */
export function verdictLabel(estado) {
  return (
    {
      lista: t('Goes now'),
      espera: t('Waits a few seconds'),
      segunda: t('Waits for the second signature'),
      despues: t('Comes back later'),
      programada: t('At its time'),
      pasada: t('Passed on'),
      dueno: t('Goes to the owner'),
      sola: t('Goes on its own'),
      bloqueada: t('Left out'),
      cambio: t('Changed'),
      decidida: t('Already decided'),
    }[estado] || ''
  )
}

/** The preview read: what goes (counted), what waits, what stays out and why. */
export function previewParts(plan) {
  const lines = plan?.lineas || []
  return {
    goes: lines.filter((l) => GOES.includes(l.estado)),
    out: lines.filter((l) => !GOES.includes(l.estado)),
    sends: lines.filter((l) => l.mensaje && GOES.includes(l.estado)),
    totals: plan?.totales || [],
    groups: plan?.grupos || [],
  }
}

/** A tile after the batch ran: done, waiting, failed or left out, with its receipt. */
export function resultState(line) {
  if (!line) return null
  const estado = line.estado
  if (estado === 'En espera') return 'espera'
  if (estado === 'Programada' || estado === 'Pospuesta') return 'pospuesta'
  if (estado === 'Pasada') return 'pasada'
  if (estado === 'Fallida' || estado === 'fallida') return 'fallida'
  if (estado === 'fuera' || !estado) return 'fuera'
  return 'hecha'
}

/** The batch's one line after it ran: «8 hechas, 1 no se pudo, 2 fuera». */
export function resultSummary(result) {
  const lines = result?.lineas || []
  const count = (state) => lines.filter((l) => resultState(l) === state).length
  const parts = []
  const done =
    count('hecha') + count('espera') + count('pospuesta') + count('pasada')
  if (done) parts.push(t('{0} done', [done]))
  if (count('fallida')) parts.push(t('{0} failed', [count('fallida')]))
  if (count('fuera')) parts.push(t('{0} left out', [count('fuera')]))
  return parts.join(', ')
}

/** The rows a batch the bot left on the deck brings (mesa.lista `lote`): chosen, with what it said. */
export function fromBatch(rows = []) {
  const tiles = {}
  const ids = []
  for (const row of rows) {
    if (!row?.id || !row.preseleccion) continue
    ids.push(row.id)
    tiles[row.id] = row.preseleccion
  }
  return { ids, presets: tiles }
}
