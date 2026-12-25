// One press of «Comprar»: at most one label. The press keeps its request id on
// a retry, a lost answer is read again and never bought again, and what the
// carrier has not settled is asked as often as the server says.
import { getCurrentScope, onScopeDispose, reactive } from 'vue'
import { newRequestId } from '@/composables/useTapWrites'
import { errorText, saidNo } from '@/utils/errorText'
import { enviosApi } from './api'

// After a lost answer: a purchase takes about a minute at most.
export const READ_AFTER_MS = [2000, 4000, 8000, 15000, 30000]
const LABEL_AFTER_MS = [2000, 3000, 5000, 10000, 20000]
const NO_ANSWER_MS = 15000

const KIND = {
  buying: 'pending',
  pending: 'pending',
  unknown: 'unknown',
  bought: 'bought',
  partial: 'partial',
  failed: 'failed',
  void_requested: 'void_requested',
  voided: 'voided',
}
const NEXT = {
  bought: 'print',
  partial: 'quote_again',
  failed: 'quote_again',
  pending: 'wait',
  void_requested: 'wait',
  unknown: 'resolve',
}
export const kindOf = (purchase) => KIND[purchase] || 'none'
/** Nobody knows yet how it ended, so nothing may be bought meanwhile. */
export const isOpenKind = (kind) =>
  [
    'buying',
    'reading',
    'offline',
    'pending',
    'unknown',
    'void_requested',
  ].includes(kind)

const waitsForFile = (row) =>
  ['bought', 'partial'].includes(row?.purchase) && !row.label?.files

/**
 * `reread()` answers the parcels of what the sheet is about, as rows;
 * `changed(row)` hears each new state, also after the sheet closed.
 */
export function usePurchase({ reread, changed = () => {} }) {
  const state = reactive({
    // '' while nothing was pressed, else a key of resultView
    kind: '',
    answer: null,
    // the open purchase: its candidates and whether «no se compró» may be said
    attempt: null,
    // the price the person accepted
    seen: null,
    said: '',
    looking: false,
    // null: the server no longer asks to look by itself
    againMs: null,
    deciding: false,
    refusal: '',
  })
  let press = null
  let before = new Map()
  let turn = 0
  let timer = 0
  let files = 0
  let gone = false
  let decision = null

  const later = (run, ms) => {
    clearTimeout(timer)
    timer = gone ? 0 : setTimeout(run, ms)
  }

  function start(quote, rows, price) {
    before = new Map(rows.map((row) => [row.shipment, row]))
    press = {
      quote_id: quote.quote_id,
      max_price: { amount: price.amount, currency: price.currency },
      request_id: newRequestId(),
    }
    state.seen = { amount: price.amount, currency: price.currency }
    return send()
  }
  /** Buys a price of the list; `rows` are the parcels known before the press. */
  const buy = (quote, rows = []) => start(quote, rows, quote)
  /** The new price of `price_changed`: another press, with what the person reads now. */
  function accept() {
    const answer = state.answer
    if (state.kind !== 'price_changed' || !answer?.quote_id) return
    return start(answer, answer.row ? [answer.row] : [], answer)
  }
  /** The same press again: the server never buys it twice. */
  const retry = () => (press && !isOpenKind(state.kind) ? send() : undefined)

  async function send() {
    const mine = ++turn
    clearTimeout(timer)
    Object.assign(state, {
      kind: 'buying',
      answer: null,
      attempt: null,
      said: '',
      refusal: '',
    })
    try {
      const answer = await enviosApi('buy', press)
      if (mine === turn) settle(answer)
    } catch (error) {
      if (mine !== turn) return
      if (saidNo(error)) {
        state.kind = 'error'
        state.said = errorText(
          error,
          __('It could not be bought. Try again.', null, 'Envios'),
        )
      } else await readAgain()
    }
  }

  function settle(answer) {
    state.answer = answer
    state.kind = answer.result
    if (answer.row) changed(answer.row)
    follow()
  }

  /** Reads what became of a press whose answer never arrived. */
  async function readAgain() {
    const mine = ++turn
    state.kind = 'reading'
    let read = false
    for (const ms of READ_AFTER_MS) {
      await new Promise((resolve) => setTimeout(resolve, ms))
      if (mine !== turn) return
      let rows = null
      try {
        rows = await reread()
      } catch {
        rows = null
      }
      if (mine !== turn) return
      read = Boolean(rows)
      const moved = rows?.find(isNews)
      if (moved) return adopt(moved)
    }
    state.kind = read ? 'unsent' : 'offline'
  }
  function isNews(row) {
    const was = before.get(row.shipment)
    if (!was) return row.purchase !== 'none'
    return (
      row.purchase !== was.purchase ||
      (row.purchase === 'failed' && row.modified !== was.modified)
    )
  }

  /** Shows a parcel as the server has it: one opened with its purchase under way, or one just read. */
  function adopt(row) {
    turn++
    const kind = kindOf(row.purchase)
    state.answer = {
      result: kind,
      shipment: row.shipment,
      reason: row.reason,
      message: row.message,
      next: NEXT[kind] || '',
      amount: row.amount,
      currency: row.currency,
      price_differs: row.price_differs,
      row,
    }
    state.kind = kind
    changed(row)
    follow()
  }

  /** What is not settled is asked now, and then as the server says. */
  function follow() {
    clearTimeout(timer)
    files = 0
    if (['pending', 'unknown', 'void_requested'].includes(state.kind)) look()
    else if (waitsForFile(state.answer?.row)) later(look, LABEL_AFTER_MS[0])
  }

  async function look() {
    const shipment = state.answer?.shipment
    if (!shipment || state.looking || gone) return
    clearTimeout(timer)
    const mine = turn
    state.looking = true
    try {
      const now = await enviosApi('refresh', { shipment })
      if (mine !== turn || gone) return
      take(now)
    } catch (error) {
      if (mine !== turn || gone) return
      if (saidNo(error)) state.refusal = errorText(error)
      else later(look, NO_ANSWER_MS)
    } finally {
      state.looking = false
    }
  }

  function take(now) {
    state.attempt = now.attempt || null
    state.againMs = now.again_ms
    const kind = kindOf(now.purchase)
    if (kind !== state.kind) return adoptQuietly(now, kind)
    state.answer = { ...state.answer, row: now.row }
    changed(now.row)
    if (now.again_ms) later(look, now.again_ms)
    else if (waitsForFile(now.row) && ++files < LABEL_AFTER_MS.length)
      later(look, LABEL_AFTER_MS[files])
  }
  function adoptQuietly(now, kind) {
    const next = now.next || NEXT[kind] || ''
    adopt(now.row)
    state.answer.next = next
    state.attempt = now.attempt || null
  }

  /** A person says what happened; the same decision sent again keeps its id. */
  async function decide(choice, more = {}) {
    const answer = state.answer
    const attempt = state.attempt?.attempt || ''
    if (!answer?.shipment || state.deciding) return false
    const key = JSON.stringify([answer.shipment, attempt, choice, more])
    if (decision?.key !== key) decision = { key, id: newRequestId() }
    state.deciding = true
    state.refusal = ''
    try {
      const said = await enviosApi('resolve_unknown', {
        shipment: answer.shipment,
        attempt,
        choice,
        request_id: decision.id,
        ...more,
      })
      if (said.result === 'refused') {
        state.refusal = said.message
        look()
        return false
      }
      decision = null
      turn++
      settle({
        ...said,
        amount: said.row?.amount,
        currency: said.row?.currency,
      })
      return true
    } catch (error) {
      state.refusal = saidNo(error)
        ? errorText(error)
        : __(
            'The answer got lost. Press again: it counts only once.',
            null,
            'Envios',
          )
      return false
    } finally {
      state.deciding = false
    }
  }

  /** Back to the prices: only from an answer that settled the press. */
  function clear() {
    if (isOpenKind(state.kind)) return
    turn++
    clearTimeout(timer)
    press = null
    Object.assign(state, {
      kind: '',
      answer: null,
      attempt: null,
      said: '',
      refusal: '',
    })
  }

  /** The sheet closed: nothing asks any more; a purchase on its way still answers `changed`. */
  function rest() {
    gone = true
    clearTimeout(timer)
  }
  function wake() {
    gone = false
  }
  if (getCurrentScope()) onScopeDispose(rest)

  return {
    state,
    buy,
    accept,
    retry,
    readAgain,
    adopt,
    look,
    decide,
    clear,
    rest,
    wake,
  }
}
