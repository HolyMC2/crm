// «Elegir varias» on «Al día» (/crm/decidir): many decisions at once over
// doco's door (preview, aplicar_lote, deshacer_lote). The chosen cards carry
// their option, note, person or time; «Revisar N» shows the preview and
// «Aplicar N» decides them; «Aplicar las N sugeridas» takes the ones the door
// recommends; a batch the bot left opens chosen. Only decisions: the other
// cards of the deck go one by one.
import {
  computed,
  getCurrentInstance,
  nextTick,
  onBeforeUnmount,
  reactive,
  ref,
} from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { toast } from 'frappe-ui'
import { mesaApi, passable, refusalOf, requestId } from '@/utils/decidir'
import {
  commonOptions,
  fromBatch,
  linesOf,
  noToAll,
  rangeOf,
  setAll,
  suggestedCount,
  tileFor,
  toggle,
} from '@/utils/lote'
import { masivoApi } from '@/components/masivo/masivo.js'
import { errorText } from '@/utils/errorText'

const FOLLOW_MS = [1500, 3000, 6000]

/**
 * views      ref of the decisions on the deck, in order (decision.ts cardView with `row`)
 * done       Set of the card ids this visit settled
 * sheet      the page's DecisionSheet state ({ mode, view, option, error, target })
 * deckBox()  the deck's element: the tiles fan out from it
 * say(text, undo)  the line, with a «Deshacer» that runs `undo`
 */
export function useLote({
  state,
  views,
  done,
  sugeridas,
  sheet,
  closeSheet,
  deckBox = () => null,
  say,
  load,
  refreshToday,
  bringUp,
  askMuelle,
  goTo,
}) {
  const route = useRoute()
  const router = useRouter()
  const batchBusy = ref(false)

  // the batch sheets' calls: the sheet waits for their answer
  async function batchCall(method, args) {
    batchBusy.value = true
    sheet.error = ''
    try {
      const result = await mesaApi(method, args)
      closeSheet()
      return result
    } catch (e) {
      sheet.error = refusalOf(e).message
      return null
    } finally {
      batchBusy.value = false
    }
  }

  const pick = ref(false)
  const selected = ref(new Set())
  const tiles = reactive({})
  const anchor = ref('')
  const batchName = ref('')
  const batchSeen = ref('')
  const grid = ref(null)
  const tileSheet = reactive({ view: null })
  const lote = reactive({
    mounted: false,
    open: false,
    plan: null,
    result: null,
    progress: null,
    busy: false,
    error: '',
    rid: '',
    lines: [],
    suggested: false,
    results: {},
  })
  // the cards on screen while choosing; a decided one keeps its tile with how it went
  const pickViews = computed(() =>
    views.value.filter((c) => !done.has(c.id) || lote.results[c.id]),
  )
  const suggested = computed(() =>
    state.view === 'mazo' ? suggestedCount(sugeridas.value, state) : 0,
  )
  const sharedOptions = computed(() =>
    commonOptions(pickViews.value, selected.value),
  )
  const hasRecords = computed(() =>
    pickViews.value.some((v) => selected.value.has(v.id) && passable(v)),
  )

  function enterPick(first = '', presets = null) {
    const from = deckBox()?.getBoundingClientRect?.() || null
    for (const view of views.value)
      tiles[view.id] = tileFor(view, presets?.[view.id] || null)
    const ids = presets ? Object.keys(presets) : first ? [first] : []
    selected.value = new Set(ids.filter((id) => tiles[id]))
    anchor.value = first || ids[0] || ''
    lote.results = {}
    lote.result = null
    pick.value = true
    nextTick(() => fan(from))
  }
  function leavePick() {
    const decided = Object.keys(lote.results).length > 0
    pick.value = false
    selected.value = new Set()
    lote.results = {}
    lote.result = null
    batchName.value = ''
    if (route.query.lote) {
      const rest = { ...route.query }
      delete rest.lote
      router.replace({ query: rest })
    }
    if (decided) load()
  }

  // the deck fans out from where the card was (transform only)
  function fan(from) {
    if (!from || !grid.value) return
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    const cx = from.left + from.width / 2
    const cy = from.top + Math.min(from.height, 320) / 2
    for (const el of grid.value.querySelectorAll('[data-lote-tile]')) {
      const r = el.getBoundingClientRect()
      const dx = cx - (r.left + r.width / 2)
      const dy = cy - (r.top + r.height / 2)
      el.animate?.(
        [
          { transform: `translate(${dx}px, ${dy}px) scale(0.92)` },
          { transform: 'none' },
        ],
        { duration: 280, easing: 'cubic-bezier(0.2, 0, 0, 1)' },
      )
    }
  }

  function choose(id, shift = false) {
    if (lote.results[id]) return
    const ids = pickViews.value.map((v) => v.id)
    selected.value = toggle(
      selected.value,
      rangeOf(ids, anchor.value, id, shift),
      id,
    )
    anchor.value = id
  }
  function setTile(id, patch) {
    const view = pickViews.value.find((v) => v.id === id)
    tiles[id] = { ...(tiles[id] || tileFor(view)), ...patch }
    if (!selected.value.has(id))
      selected.value = new Set([...selected.value, id])
  }
  // a field on the card the sheet is for ('tile'), or on every chosen card ('lote')
  function setChosen(patch) {
    if (sheet.target === 'tile' && sheet.view) setTile(sheet.view.id, patch)
    else
      Object.assign(
        tiles,
        setAll(pickViews.value, selected.value, tiles, patch),
      )
    closeSheet()
  }
  function openTile(id) {
    tileSheet.view = pickViews.value.find((v) => v.id === id) || null
  }
  function saveTile({ opcion, nota }) {
    const view = tileSheet.view
    if (view) setTile(view.id, { opcion, nota })
    tileSheet.view = null
  }
  function dropTile() {
    const view = tileSheet.view
    if (view) {
      const next = new Set(selected.value)
      next.delete(view.id)
      selected.value = next
    }
    tileSheet.view = null
  }
  function tileTo(mode) {
    const view = tileSheet.view
    tileSheet.view = null
    if (view)
      Object.assign(sheet, {
        mode,
        view,
        option: null,
        error: '',
        target: 'tile',
      })
  }

  // the bar's sheets speak for every chosen card
  function chosenView() {
    const n = selected.value.size
    return {
      title: n === 1 ? __('1 card') : __('{0} cards', [n]),
      primary: { key: 'lote', label: __('Save') },
      act: true,
      options: [],
      editable: [],
    }
  }
  function bulkAction(key) {
    const mode = {
      pasar: 'pass',
      despues: 'later',
      nota: 'note',
      tarea: 'task',
      reasignar: 'reassign',
      no: 'reason',
    }[key]
    if (!mode) return
    Object.assign(sheet, {
      mode,
      view: chosenView(),
      option: key === 'no' ? { key: 'no', label: __('No to all') } : null,
      error: '',
      target: 'lote',
    })
  }

  async function makeTask(args) {
    const cards = [...selected.value]
    const result = await batchCall('tarea_lote', {
      cards,
      usuario: args.usuario,
      modo: args.modo,
      fecha: args.fecha,
      nota: args.nota,
      request_id: requestId(),
    })
    if (!result) return
    say(
      __('Task for {0}', [args.nombre || '']),
      result.deshacer_todo
        ? () => mesaApi('deshacer_lote', { lote: result.lote })
        : null,
    )
  }

  // «Reasignar»: the records behind the chosen cards, assigned through the lists' bulk edit
  async function reassign({ usuario, nombre }) {
    const byType = {}
    for (const view of pickViews.value) {
      const row = view.row
      if (!selected.value.has(view.id) || !passable(view) || !row?.doctype)
        continue
      ;(byType[row.doctype] ||= []).push(row.name)
    }
    batchBusy.value = true
    const tokens = []
    let doneCount = 0
    const refused = []
    try {
      for (const [doctype, nombres] of Object.entries(byType)) {
        try {
          const got = await masivoApi('aplicar', {
            doctype,
            nombres,
            accion: 'asignar',
            datos: { usuarios: [usuario] },
            request_id: requestId(),
          })
          doneCount += got?.hechos || 0
          if (got?.deshacer) tokens.push(got.deshacer)
          refused.push(...(got?.rechazados || []).map((r) => r.motivo))
        } catch (e) {
          refused.push(errorText(e))
        }
      }
      closeSheet()
      say(
        refused.length
          ? __('Assigned to {0}: {1}. {2}', [nombre, doneCount, refused[0]])
          : __('Assigned to {0}: {1}', [nombre, doneCount]),
        tokens.length
          ? () =>
              Promise.all(
                tokens.map((token) => masivoApi('deshacer', { token })),
              )
          : null,
      )
    } finally {
      batchBusy.value = false
    }
  }

  function openLote() {
    Object.assign(lote, {
      mounted: true,
      error: '',
      result: null,
      progress: null,
      rid: requestId(),
    })
  }
  async function review() {
    if (lote.busy) return
    const lines = linesOf(pickViews.value, tiles, selected.value)
    if (!lines.length) return
    openLote()
    lote.suggested = false
    lote.lines = lines
    lote.busy = true
    try {
      lote.plan = await mesaApi('preview', { lineas: lines })
      lote.open = true
    } catch (e) {
      toast.error(errorText(e))
    } finally {
      lote.busy = false
    }
  }
  async function openSuggested() {
    if (lote.busy) return
    openLote()
    lote.suggested = true
    lote.busy = true
    try {
      const plan = await mesaApi('sugeridas', {
        kind: state.kind,
        area: state.area,
      })
      lote.plan = plan
      lote.lines = (plan?.lineas || []).map((l) => ({
        card: l.card,
        opcion: l.opcion,
        huella: l.huella || '',
      }))
      lote.open = true
    } catch (e) {
      toast.error(errorText(e))
    } finally {
      lote.busy = false
    }
  }
  let stopped = false
  let followTimer = 0
  let followWake = null

  function stopFollow() {
    stopped = true
    if (followTimer) {
      clearTimeout(followTimer)
      followTimer = 0
    }
    if (followWake) {
      const wake = followWake
      followWake = null
      wake()
    }
  }
  if (getCurrentInstance()) onBeforeUnmount(stopFollow)

  function waitFollow(ms) {
    return new Promise((resolve) => {
      if (stopped) return resolve()
      followWake = resolve
      followTimer = setTimeout(() => {
        followTimer = 0
        followWake = null
        resolve()
      }, ms)
    })
  }

  async function applyLote() {
    if (lote.busy) return
    lote.busy = true
    lote.error = ''
    try {
      let result = await mesaApi('aplicar_lote', {
        lineas: lote.lines,
        request_id: lote.rid,
        de_lote: batchName.value,
      })
      if (stopped) return
      if (result?.en_fondo) {
        lote.progress = result
        result = await follow(result.lote)
        if (stopped || !result) return
      }
      finishLote(result)
    } catch (e) {
      if (stopped) return
      lote.progress = null
      lote.error = errorText(e, __('Could not check how it went. Try again.'))
    } finally {
      lote.busy = false
    }
  }
  async function follow(name) {
    for (let step = 0; !stopped; step++) {
      const delay = FOLLOW_MS[Math.min(step, FOLLOW_MS.length - 1)]
      await waitFollow(delay)
      if (stopped) return null
      const now = await mesaApi('estado_lote', { lote: name })
      if (stopped) return null
      if (!now || typeof now !== 'object' || !Object.keys(now).length)
        throw new Error(__('Could not check how it went. Try again.'))
      if (now.fin) return now
      lote.progress = now
    }
    return null
  }
  function finishLote(result) {
    lote.progress = null
    lote.result = result
    const byCard = {}
    let decided = 0
    for (const line of result?.lineas || []) {
      byCard[line.card] = line
      if (line.estado && !['fuera', 'Fallida'].includes(line.estado)) {
        done.add(line.card)
        decided += 1
      }
    }
    lote.results = byCard
    if (!pick.value && Object.keys(byCard).length) pick.value = true
    selected.value = new Set()
    if (decided) refreshToday()
  }
  function closeLote() {
    lote.open = false
    if (lote.result) leavePick()
  }
  async function undoLote() {
    lote.busy = true
    try {
      await mesaApi('deshacer_lote', { lote: lote.result.lote })
      toast.success(__('Undone'))
      lote.open = false
      for (const card of Object.keys(lote.results)) done.delete(card)
      lote.results = {}
      lote.result = null
      leavePick()
      load()
    } catch (e) {
      lote.error = errorText(e)
    } finally {
      lote.busy = false
    }
  }
  function fixLine(line) {
    const fix = line.arreglo || {}
    if (fix.kind === 'route' && fix.target) return goTo(fix.target)
    lote.open = false
    if (fix.kind === 'pedir') {
      leavePick()
      return askMuelle(__('Ask the owner to approve: {0}', [line.titulo]))
    }
    if (fix.kind === 'nota' || fix.kind === 'opcion') {
      lote.result = null
      return openTile(line.card)
    }
    if (fix.kind === 'card') {
      leavePick()
      bringUp(fix.target || line.card)
    }
  }

  // a batch the bot left on the deck (doco pendientes/lote.armar): its cards chosen
  async function openBatch(name) {
    batchName.value = name
    try {
      const found = await mesaApi('lista', { lote: name, page_length: 100 })
      const { ids, presets } = fromBatch(found?.rows || [])
      if (ids.length) enterPick(ids[0], presets)
    } catch (e) {
      toast.error(errorText(e))
    }
  }
  /** The note or reason of a sheet opened for the chosen cards. */
  function sheetNote({ nota }) {
    if (sheet.target === 'lote' && sheet.mode === 'reason') {
      const got = noToAll(pickViews.value, selected.value, tiles, nota)
      Object.assign(tiles, got.tiles)
      if (got.left)
        toast.info(__('{0} have no «No»; they keep their option', [got.left]))
      return closeSheet()
    }
    return setChosen({ nota })
  }
  /** A link with a batch (`?lote=`) opens it once per visit. */
  function openLinked() {
    if (!route.query.lote || route.query.lote === batchSeen.value) return
    batchSeen.value = String(route.query.lote)
    openBatch(batchSeen.value)
  }

  return {
    pick,
    selected,
    tiles,
    grid,
    tileSheet,
    lote,
    batchBusy,
    pickViews,
    suggested,
    sharedOptions,
    hasRecords,
    enterPick,
    leavePick,
    choose,
    setTile,
    setChosen,
    openTile,
    saveTile,
    dropTile,
    tileTo,
    bulkAction,
    makeTask,
    reassign,
    review,
    openSuggested,
    applyLote,
    closeLote,
    undoLote,
    fixLine,
    sheetNote,
    openLinked,
  }
}
