// Same-origin POS / Desk price-fix postMessage handshake.
// Never accepts or navigates to a return URL; only communicates with a retained
// same-origin opener whose path matches the declared source (POS or Desk).
import { computed, onBeforeUnmount, onMounted, watch } from 'vue'

const TOKEN_RE = /^[a-zA-Z0-9_-]{16,128}$/
const POS_OPENER_RE = /^\/(?:posapp(?:\/|$)|app\/posapp(?:\/|$))/
const DESK_OPENER_RE = /^\/(?:app|doco)(?:\/|$)/

export const PRICE_MSG_READY = 'mercado:price-ready'
export const PRICE_MSG_CHALLENGE = 'pos:price-challenge'
export const PRICE_MSG_PROOF = 'mercado:price-proof'
export const PRICE_MSG_RETURN = 'mercado:price-return'

function validToken(value) {
  return typeof value === 'string' && TOKEN_RE.test(value)
}

function defaultWindow() {
  return typeof window !== 'undefined' ? window : null
}

/** True when the route carries a POS price-fix handoff token. */
export function isPosPriceHandoff(query) {
  return query?.source === 'pos' && validToken(query?.context)
}

/**
 * Resolve the retained same-origin opener for a POS or Desk price handoff.
 * A cold link, cross-origin opener, wrong user/site/item, or unexpected opener
 * path returns null.
 */
export function retainedPriceOpener(query, user, item, win = defaultWindow()) {
  const token = query?.context
  if (
    !win ||
    !validToken(token) ||
    query?.site !== win.location?.host ||
    !user ||
    query?.user !== user ||
    typeof item !== 'string' ||
    !item
  )
    return null
  if (typeof query?.ver === 'string' && query.ver && query.ver !== item)
    return null
  try {
    const opener = win.opener
    if (
      !opener ||
      opener.closed ||
      opener.location.origin !== win.location.origin
    )
      return null
    const path = opener.location.pathname
    const source = query?.source
    if (source === 'pos') {
      if (!POS_OPENER_RE.test(path)) return null
    } else if (!source || source === 'doco') {
      if (!DESK_OPENER_RE.test(path) || POS_OPENER_RE.test(path)) return null
    } else {
      return null
    }
    return opener
  } catch {
    return null
  }
}

/**
 * Step 1 (`ready`): announce this window to the POS opener so popup-blocked
 * native fallback links can initiate the challenge/proof handshake.
 */
export function announcePriceHandoff(query, user, item, win = defaultWindow()) {
  const opener =
    query?.source === 'pos' ? retainedPriceOpener(query, user, item, win) : null
  if (!opener) return false
  try {
    opener.postMessage(
      {
        type: PRICE_MSG_READY,
        token: query.context,
        item_code: item,
        site: win.location.host,
        user,
      },
      win.location.origin,
    )
    return true
  } catch {
    return false
  }
}

/**
 * Step 2 & 3 (`challenge` → `proof`): validate the POS opener's same-origin
 * challenge (origin, source window, context token, item, site, user, nonce)
 * and reply with the matching proof.
 */
export function answerPriceChallenge(
  event,
  query,
  user,
  item,
  win = defaultWindow(),
) {
  const opener =
    query?.source === 'pos' ? retainedPriceOpener(query, user, item, win) : null
  const data = event?.data
  if (
    !opener ||
    event?.origin !== win.location.origin ||
    event?.source !== opener ||
    !data ||
    typeof data !== 'object' ||
    data.type !== PRICE_MSG_CHALLENGE ||
    data.token !== query.context ||
    data.item_code !== item ||
    data.site !== win.location.host ||
    data.user !== user ||
    !validToken(data.nonce)
  )
    return false
  try {
    opener.postMessage(
      {
        type: PRICE_MSG_PROOF,
        token: query.context,
        item_code: item,
        site: win.location.host,
        user,
        nonce: data.nonce,
      },
      win.location.origin,
    )
    return true
  } catch {
    return false
  }
}

/**
 * Step 4 (`return`): notify the POS or Desk opener that the price work is done.
 * For POS openers, ensures `ready` precedes `return` and focuses the register.
 */
export function returnPriceHandoff(
  query,
  user,
  item,
  win = defaultWindow(),
  { focus = true } = {},
) {
  const opener = retainedPriceOpener(query, user, item, win)
  if (!opener) return false
  try {
    if (query?.source === 'pos') announcePriceHandoff(query, user, item, win)
    opener.postMessage(
      {
        type: PRICE_MSG_RETURN,
        token: query.context,
        item_code: item,
        site: win.location.host,
        user,
      },
      win.location.origin,
    )
    if (focus && query?.source === 'pos') opener.focus?.()
    return true
  } catch {
    return false
  }
}

/**
 * Vue lifecycle helper for Producto / Productos pages:
 * announces `ready`, answers `challenge` with `proof`, and sends `return`
 * on save, explicit return, or tab close (`pagehide`).
 */
export function usePosPriceHandoff({
  query,
  user,
  item,
  ready = () => true,
  win = defaultWindow,
}) {
  let announcedKey = ''
  let returnedKey = ''

  const currentKey = () => {
    const q = query() || {}
    const u = user() || ''
    const it = item() || ''
    return q.context && u && it
      ? `${q.source || ''}|${q.context}|${u}|${it}`
      : ''
  }

  const fromPos = computed(() => query()?.source === 'pos')
  const hasOpener = computed(() =>
    Boolean(retainedPriceOpener(query(), user(), item(), win())),
  )
  const hasPosOpener = computed(() => fromPos.value && hasOpener.value)

  function announce() {
    if (!ready()) return false
    const key = currentKey()
    if (!key || key === announcedKey) return false
    const sent = announcePriceHandoff(query(), user(), item(), win())
    if (sent) announcedKey = key
    return sent
  }

  function returnToOpener(options = {}) {
    const sent = returnPriceHandoff(query(), user(), item(), win(), options)
    if (sent) returnedKey = currentKey()
    return sent
  }

  function onMessage(event) {
    answerPriceChallenge(event, query(), user(), item(), win())
  }

  function onPageHide() {
    if (!fromPos.value) return
    const key = currentKey()
    if (!key || key === returnedKey) return
    returnToOpener({ focus: false })
  }

  watch(
    () => [
      ready(),
      query()?.source,
      query()?.context,
      query()?.site,
      query()?.user,
      query()?.ver,
      user(),
      item(),
    ],
    () => {
      announce()
    },
    { immediate: true },
  )

  onMounted(() => {
    const target = win()
    target?.addEventListener?.('message', onMessage)
    target?.addEventListener?.('pagehide', onPageHide)
    announce()
  })

  onBeforeUnmount(() => {
    const target = win()
    target?.removeEventListener?.('message', onMessage)
    target?.removeEventListener?.('pagehide', onPageHide)
  })

  return {
    fromPos,
    hasOpener,
    hasPosOpener,
    announce,
    returnToOpener,
  }
}
