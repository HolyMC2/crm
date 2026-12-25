// The prices of a parcel: asked as soon as the data allows it, again while some
// carrier is late, and never sold once what they were asked for changed.
import { getCurrentScope, onScopeDispose, reactive } from 'vue'
import { errorText } from '@/utils/errorText'
import { enviosApi } from './api'

const MOST_AGAIN = 5

export function useQuotes() {
  const empty = () => ({
    quotes: [],
    loading: false,
    // answered at least once for what is on screen
    asked: false,
    // what is on screen changed since: these prices are of something else
    stale: false,
    late: [],
    missing: [],
    message: '',
    next: '',
    problem: '',
  })
  const state = reactive(empty())
  let ticket = 0
  let timer = 0

  const stop = () => {
    clearTimeout(timer)
    ticket++
  }

  /** Something the price depends on was edited. */
  function touch() {
    stop()
    state.loading = false
    state.stale = true
  }

  async function ask(args, times = 0) {
    stop()
    const mine = ticket
    state.loading = true
    if (!times) state.problem = ''
    try {
      const said = await enviosApi('quote', args)
      if (mine !== ticket) return
      const missing = said.missing || []
      Object.assign(state, {
        quotes: said.quotes || [],
        asked: true,
        stale: false,
        late: said.complete
          ? []
          : missing.filter((gap) => gap.where === 'account'),
        missing: missing.filter((gap) => gap.where !== 'account'),
        message: said.message || '',
        next: said.next || '',
      })
      const again = said.again_ms && times < MOST_AGAIN
      state.loading = Boolean(again)
      if (again) timer = setTimeout(() => ask(args, times + 1), said.again_ms)
    } catch (error) {
      if (mine !== ticket) return
      state.loading = false
      state.problem = errorText(
        error,
        __('The prices did not arrive. Try again.', null, 'Envios'),
      )
    }
  }

  /** The price of a chosen branch takes the place of the one without it. */
  function replace(quoteId, quote) {
    state.quotes = state.quotes.map((row) =>
      row.quote_id === quoteId ? quote : row,
    )
  }
  function reset() {
    stop()
    Object.assign(state, empty())
  }
  if (getCurrentScope()) onScopeDispose(stop)
  return { state, ask, touch, replace, reset }
}

/** The price to offer first: the one the buyer chose, else the cheapest that can be bought (the server sorts them). */
export function bestQuote(quotes) {
  const sold = quotes.filter((quote) => quote.can_buy)
  return (
    sold.find((quote) => quote.buyer_chose) ||
    sold.find((quote) => quote.reason !== 'no_rate') ||
    null
  )
}

/** Why a price of the list cannot be bought, in words. */
export const quoteReason = (reason) =>
  ({
    account_disabled: __('Its account is switched off', null, 'Envios'),
    account_unconfirmed: __(
      'Its account is waiting for the owner',
      null,
      'Envios',
    ),
    account_blocked: __('Its account is blocked', null, 'Envios'),
    platform_account: __(
      'Only the shop’s own account can buy it',
      null,
      'Envios',
    ),
    missing_data: __('Data is missing', null, 'Envios'),
    branch_missing: __('Choose the branch', null, 'Envios'),
    quote_expired: __('This price was already used', null, 'Envios'),
    no_rate: __('Without an exchange rate to compare it', null, 'Envios'),
  })[reason] || (reason ? __('Cannot be bought now', null, 'Envios') : '')
