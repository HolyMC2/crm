// A deal quote as the customer's own page (/f/<link>): what the seller sees of it before
// it goes out, the open link with its state, and the shop's switches. Engine:
// doco.docoutils.quote_firma. The send itself is the composer's (as_page).
import { computed, onScopeDispose, ref, toValue, watch } from 'vue'
import { call, toast } from 'frappe-ui'
import { useTapWrites } from '@/composables/useTapWrites'
import { errorText, lost } from '@/utils/errorText'

// Deal write is the gate of each of these.
const QUOTE_FIRMA = 'doco.docoutils.quote_firma'
export function getQuoteFirma(deal, quotation) {
  return call(`${QUOTE_FIRMA}.deal_sheet`, { deal, quotation })
}
export function requestQuoteFirma(
  deal,
  quotation,
  request_uuid,
  expected_stamp,
) {
  return call(`${QUOTE_FIRMA}.deal_request`, {
    deal,
    quotation,
    request_uuid,
    expected_stamp,
  })
}
export function cancelQuoteFirma(deal, quotation, request) {
  return call(`${QUOTE_FIRMA}.deal_cancel`, { deal, quotation, request })
}
export function enableQuoteFirma(deal, quotation, payment = false) {
  return call(`${QUOTE_FIRMA}.deal_enable`, {
    deal,
    quotation,
    payment: payment ? 1 : 0,
  })
}
export function newRequestKey() {
  const c = globalThis.crypto
  if (c?.randomUUID) return c.randomUUID().replace(/-/g, '')
  return Array.from({ length: 32 }, () =>
    Math.floor(Math.random() * 16).toString(16),
  ).join('')
}

/**
 * @param deal the quote's deal (a value, a ref or a getter)
 * @param quotation the quote; '' reads nothing
 * @param onChange called after a link is made or cancelled
 */
export function usePageToSign(deal, quotation, onChange = () => {}) {
  const sheet = ref(null)
  const html = ref('')
  const loading = ref(false)
  const error = ref('')
  // The step whose button spins ('copy', 'cancel', 'enable', 'payment').
  const acting = ref('')
  const refusal = ref('')
  // One key per link asked for: a lost answer replays the same request.
  let key = newRequestKey()
  let gone = false
  onScopeDispose(() => (gone = true))
  const writes = useTapWrites({
    settle: () => load({ quiet: true }),
    settleMs: 0,
  })

  const request = computed(() => sheet.value?.request || null)
  const open = computed(() => request.value?.state === 'Pendiente')
  const on = computed(() => !!sheet.value && !sheet.value.off)
  const pays = computed(
    () => !!sheet.value?.payment_enabled && !!sheet.value?.ways?.length,
  )
  const problem = computed(() => sheet.value?.problems?.[0]?.message || '')
  const canSend = computed(
    () => !!sheet.value?.can_ask && on.value && (open.value || !problem.value),
  )

  const names = () => [toValue(deal), toValue(quotation)]
  let readId = 0
  async function load({ quiet = false } = {}) {
    const [d, q] = names()
    const id = ++readId
    if (!d || !q) {
      sheet.value = null
      html.value = ''
      return
    }
    const from = writes.readFrom()
    if (!quiet) {
      loading.value = true
      sheet.value = null
      html.value = ''
      refusal.value = ''
    }
    try {
      const out = await getQuoteFirma(d, q)
      if (id !== readId || !writes.isFresh(from)) return
      sheet.value = out
      error.value = ''
      draw(id)
    } catch (e) {
      if (id === readId && !quiet)
        error.value = errorText(
          e,
          __('No se pudo cargar la página de la cotización.'),
        )
    } finally {
      if (id === readId && !quiet) loading.value = false
    }
  }
  // The page as the customer opens it, drawn on the server with nothing sent.
  async function draw(id = readId) {
    const [d, q] = names()
    try {
      const out = await call('doco.docoutils.quote_firma.deal_page_preview', {
        deal: d,
        quotation: q,
      })
      if (id === readId) html.value = out?.html || ''
    } catch {
      if (id === readId) html.value = ''
    }
  }
  watch(names, () => load(), { immediate: true })

  const refuse = (reason) => {
    if (gone) toast.error(reason)
    else refusal.value = reason
  }

  /** The open link, or a new one for the quote as it is now. */
  async function link() {
    if (open.value && sheet.value?.share) return sheet.value.share
    const out = await requestQuoteFirma(...names(), key, sheet.value?.stamp)
    if (!out?.ok) {
      await load({ quiet: true })
      // the server answered: a refusal in its words, never a lost connection
      throw Object.assign(
        new Error(out?.refusal?.message || __('No se pudo crear el enlace.')),
        { status: 409 },
      )
    }
    key = newRequestKey()
    sheet.value = {
      ...sheet.value,
      request: { ...out.request, state: 'Pendiente' },
      share: out.share,
    }
    onChange()
    return out.share
  }

  function step(name, run, fallback) {
    if (acting.value) return
    acting.value = name
    refusal.value = ''
    return writes.run(
      async () => {
        try {
          await run()
        } catch (e) {
          refuse(lost(e) ? __('No connection') : errorText(e, fallback))
        } finally {
          acting.value = ''
        }
      },
      { settle: false },
    )
  }

  // An open link is copied at the tap. Without one, it is made first (the button
  // spins) and copied when it arrives.
  function copy() {
    refusal.value = ''
    if (open.value && sheet.value?.share)
      return navigator.clipboard.writeText(sheet.value.share.text).then(
        () => toast.success(__('Enlace copiado.')),
        () => refuse(__('No se pudo copiar el enlace.')),
      )
    if (acting.value) return
    acting.value = 'copy'
    const made = writes.run(link)
    const text = made.then((share) => share.text)
    // a clipboard item takes the text still to come inside the tap (Safari asks for it)
    const write =
      globalThis.ClipboardItem && navigator.clipboard.write
        ? navigator.clipboard.write([
            new ClipboardItem({
              'text/plain': text.then(
                (words) => new Blob([words], { type: 'text/plain' }),
              ),
            }),
          ])
        : text.then((words) => navigator.clipboard.writeText(words))
    return write
      .then(() => toast.success(__('Enlace copiado.')))
      .catch(async (e) => {
        const cause = await made.then(
          () => e,
          (refused) => refused,
        )
        refuse(errorText(cause, __('No se pudo copiar el enlace.')))
      })
      .finally(() => (acting.value = ''))
  }

  // The link stops at the tap; the server's sheet replaces this one, or the link
  // comes back with the reason.
  function cancel() {
    if (acting.value || !open.value) return
    const before = sheet.value
    sheet.value = {
      ...before,
      request: { ...before.request, state: 'Cancelada' },
      share: null,
    }
    return step(
      'cancel',
      async () => {
        try {
          sheet.value = await cancelQuoteFirma(...names(), before.request.name)
          onChange()
        } catch (e) {
          // the server may have cancelled it: its own sheet says
          const now = lost(e)
            ? await getQuoteFirma(...names()).catch(() => null)
            : null
          sheet.value = now || before
          if (now && now.request?.state !== 'Pendiente') return
          throw e
        }
      },
      __('No se pudo cancelar el enlace.'),
    )
  }

  const enable = () =>
    step(
      'enable',
      async () => {
        sheet.value = await enableQuoteFirma(...names())
        draw()
      },
      __('No se pudo encender.'),
    )
  const enablePayment = () =>
    step(
      'payment',
      async () => {
        sheet.value = await enableQuoteFirma(...names(), true)
        draw()
      },
      __('No se pudo encender.'),
    )

  return {
    acting,
    canSend,
    cancel,
    copy,
    enable,
    enablePayment,
    error,
    html,
    load,
    loading,
    on,
    open,
    pays,
    problem,
    refusal,
    request,
    sheet,
  }
}
