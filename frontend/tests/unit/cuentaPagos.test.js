import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  checkoutUrl,
  createPagos,
  POLL_MS,
  safeContinuation,
  validateTopup,
} from '@/components/cuenta/pagos'
import {
  capable,
  clientKey,
  longDate,
  nextStep,
  refusalView,
  seamOff,
} from '@/components/cuenta/autoservicio'
import {
  appProgress,
  appRows,
  installing,
  mergeApp,
  seedChoices,
  siteNotice,
} from '@/components/cuenta/aplicaciones'
import {
  changeTitle,
  quoteFor,
  readSeats,
  seatAction,
  seatQuoteView,
  seatRows,
} from '@/components/cuenta/usuarios'
import {
  planDoneText,
  planQuoteView,
  scheduledPlanView,
} from '@/components/cuenta/cambioPlan'
import {
  fiscalView,
  fitUso,
  formGap,
  regimenChoices,
  replacesRfc,
  rfcPersona,
  savePayload,
  usoChoices,
} from '@/components/cuenta/fiscal'
import {
  cancelGap,
  cancelQuoteView,
  retentionLine,
  subscriptionView,
} from '@/components/cuenta/suscripcion'
import {
  loadStripe,
  setupIntentId,
  setupOutcome,
  setupReady,
  setupRefusal,
  STRIPE_JS,
  whenGone,
  withTimeout,
} from '@/components/cuenta/tarjeta'
import { downloadReceipt, txnRows } from '@/components/cuenta/facturacion'
import { receiptPath, seam } from '@/components/cuenta/api'
import { call } from 'frappe-ui'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

vi.mock('frappe-ui', () => ({ call: vi.fn() }))

// Mi cuenta's payment door (components/cuenta/pagos.js) keeps Mi plan's payment
// semantics (doco tests/miplan-payments.test.cjs): holds, the activation lock,
// polling, «Revisar estado», provisioning, continuations. Reads, payments,
// redirects and timers are recorded, never real.
describe('cuentaPagos', () => {
  function boatState(status, overrides = {}) {
    return {
      status,
      reason:
        status === 'checkout' ? 'checkout_open_unpaid' : 'no_pending_capture',
      message:
        status === 'checkout'
          ? 'Tu pago todavía no se completa.'
          : 'No hay un pago en proceso.',
      next_action:
        status === 'checkout'
          ? 'continue_checkout'
          : status === 'ready'
            ? 'pay'
            : 'refresh_or_support',
      checkout_url: null,
      invoice: 'INV-1',
      checkout_session:
        status === 'checkout'
          ? { status: 'open', payment_status: 'unpaid', capture_safe: true }
          : null,
      support_url: 'https://support.test/payments',
      authoritative: true,
      ...overrides,
    }
  }

  function boatEnvelope(state) {
    return {
      ...state,
      site_status: 'Active',
      is_trial: true,
      invoices: {
        [state.invoice || 'INV-1']: {
          ...state,
          next_action: state.status === 'ready' ? 'pay' : state.next_action,
          invoice_status: 'Draft',
          amount_mxn: 348,
        },
      },
    }
  }

  function setup(result, options = {}) {
    const calls = []
    const reads = []
    const redirects = []
    const timers = new Map()
    let timerId = 0
    let support = 0
    const bootstrap = options.bootstrap || {
      site: { name: 'trial-a', plan: 'Pro', is_trial: true },
      meters: { billing: { is_trial: true, monthly_price_mxn: 300 } },
      payment_state: boatEnvelope(
        boatState('ready', { next_action: 'activate' }),
      ),
    }
    const door = createPagos({
      read: async (method, params) => {
        reads.push({ method, params })
        if (method === 'payment_methods') return { ok: true, cards: [] }
        if (method === 'activation_quote')
          return options.quote ?? { ok: false, reason: 'unavailable' }
        if (options.readReject) throw new Error(options.readReject)
        if (method === 'payment_state') {
          const state = options.paymentState || bootstrap.payment_state
          return typeof state === 'function' ? state() : state
        }
        return typeof options.bootstrap === 'function'
          ? options.bootstrap()
          : bootstrap
      },
      mutate: async (method, params) => {
        calls.push({ method, params })
        if (options.reject) throw new Error(options.reject)
        return typeof result === 'function' ? result() : result
      },
      navigate: (url) => redirects.push(url),
      openSupport: () => {
        support++
        return options.support !== false
      },
      timers: {
        set: (fn) => {
          const id = ++timerId
          timers.set(id, fn)
          return id
        },
        clear: (id) => timers.delete(id),
      },
    })
    if (!options.initial) {
      door.boot.value = bootstrap
      door.loading.value = false
      door.resolvePaymentState(bootstrap.payment_state)
    }
    return {
      ...door,
      calls,
      reads,
      redirects,
      timers,
      support: () => support,
      poll: async () => {
        const [id, fn] = timers.entries().next().value
        timers.delete(id)
        await fn()
      },
    }
  }

  describe('checkout links', () => {
    it('only plain https leaves for the processor', () => {
      expect(checkoutUrl('https://pay.test/c')).toBe('https://pay.test/c')
      expect(checkoutUrl('http://pay.test/c')).toBe('')
      expect(checkoutUrl('https://user:pw@pay.test/c')).toBe('')
      expect(checkoutUrl('javascript:alert(1)')).toBe('')
    })

    it('a continuation needs Boat to say the same session is safe', () => {
      const state = boatState('checkout', {
        checkout_url: 'https://pay.test/s',
      })
      expect(safeContinuation(state)).toBe('https://pay.test/s')
      expect(safeContinuation({ ...state, authoritative: false })).toBe('')
      expect(
        safeContinuation({
          ...state,
          checkout_session: { ...state.checkout_session, capture_safe: false },
        }),
      ).toBe('')
    })

    it('a top-up amount must sit inside the platform bounds', () => {
      expect(validateTopup('', 50, 1000).ok).toBe(false)
      expect(validateTopup('20', 50, 1000, (v) => `$${v}`).error).toBe(
        'The minimum amount is $50.',
      )
      expect(validateTopup('2000', 50, 1000, (v) => `$${v}`).error).toBe(
        'The maximum amount is $1000.',
      )
      expect(validateTopup('200', 50, 1000)).toEqual({ ok: true, error: '' })
    })
  })

  describe('activation', () => {
    it('starts blocked and asks Boat for a fresh bootstrap first', async () => {
      const ui = setup(null, { initial: true })
      expect(ui.activationLocked.value).toBe(true)
      await ui.activatePlan()
      expect(ui.calls).toHaveLength(0)
      await ui.load()
      expect(ui.reads[0]).toEqual({
        method: 'bootstrap',
        params: { require_fresh: 1 },
      })
      expect(ui.activationLocked.value).toBe(false)
    })

    it('a hosted checkout opens once, returns to Mi cuenta and never resubmits', async () => {
      const ui = setup({ checkout_url: 'https://provider.test/checkout' })
      await ui.activatePlan()
      await ui.activatePlan()
      expect(ui.redirects).toEqual(['https://provider.test/checkout'])
      expect(ui.calls).toEqual([
        {
          method: 'activate_plan',
          params: { use_saved_card: 0, panel: 'cuenta' },
        },
      ])
    })

    it('sends the saved-card choice once and holds a captured payment', async () => {
      const ui = setup({ ok: false, code: 'captured_unsettled' })
      ui.chooseMethod('saved')
      await ui.activatePlan()
      await ui.activatePlan()
      expect(ui.calls).toHaveLength(1)
      expect(ui.calls[0].params.use_saved_card).toBe(1)
      expect(ui.activationLocked.value).toBe(true)
      expect(ui.activationMessage.value).toBe('Payment received, confirming…')
      expect(ui.redirects).toEqual([])
    })

    it('a declined card keeps the server reason and lets the owner choose again', async () => {
      const ui = setup({
        card_declined: true,
        error: 'Banco rechazó la tarjeta',
        checkout_url: 'https://provider.test/checkout',
      })
      await ui.activatePlan()
      expect(ui.activationLocked.value).toBe(false)
      expect(ui.redirects).toEqual([])
      expect(ui.activationMessage.value).toMatch(
        /Banco rechazó la tarjeta.*another payment method/,
      )
    })

    it('a legacy in_flight URL is discarded when Boat reports a capture hold', async () => {
      const held = boatEnvelope(
        boatState('captured_unsettled', { reason: 'capture_hold' }),
      )
      const ui = setup(
        { in_flight: true, checkout_url: 'https://provider.test/unsafe' },
        { paymentState: held },
      )
      await ui.activatePlan()
      expect(ui.activationCheckoutUrl.value).toBe('')
      expect(ui.activationMessage.value).toBe('Payment received, confirming…')
      ui.resumeActivation()
      await ui.activatePlan()
      expect(ui.redirects).toEqual([])
      expect(ui.calls).toHaveLength(1)
      expect(ui.reads.at(-1).method).toBe('payment_state')
    })

    it('a lost response keeps the lock through a fresh bootstrap', async () => {
      const ui = setup(null, {
        reject: 'Sin conexión',
        bootstrap: {
          site: { name: 'trial-a', plan: 'Pro', is_trial: true },
          payment_state: { status: 'indeterminate', message: 'Sin conexión' },
        },
      })
      await ui.activatePlan()
      await ui.load()
      expect(ui.activationLocked.value).toBe(true)
      expect(ui.activationMessage.value).toMatch(
        /Sin conexión.*before paying again/,
      )
    })

    it('an open session is continued, never minted again', async () => {
      const url = 'https://checkout.test/pay/cs_fixture'
      const ui = setup(null, {
        initial: true,
        bootstrap: {
          site: { name: 'trial-a', plan: 'Pro', is_trial: true },
          invoices: [{ name: 'INV-1', status: 'Draft' }],
          payment_state: boatEnvelope(
            boatState('checkout', { checkout_url: url }),
          ),
        },
      })
      await ui.load()
      expect(ui.activationLocked.value).toBe(true)
      expect(ui.activationCheckoutUrl.value).toBe(url)
      expect(ui.paymentBlockReason.value).toMatch(/Continue the same payment/)
      ui.resumeActivation()
      await ui.activatePlan()
      await ui.payInvoice({ name: 'INV-1', status: 'Draft' })
      expect(ui.redirects).toEqual([url, url])
      expect(ui.calls).toHaveLength(0)
    })

    it('a stale bootstrap cannot authorize a payment', async () => {
      const ui = setup(null, {
        bootstrap: {
          site: { name: 'trial-a', plan: 'Pro', is_trial: true },
          stale: true,
          payment_state: { status: 'ready' },
        },
      })
      await ui.load()
      expect(ui.activationLocked.value).toBe(true)
      expect(ui.error.value).toMatch(/Check status/)
      await ui.activatePlan()
      expect(ui.calls).toHaveLength(0)
    })

    it('unknown or missing payment status fails closed with a reason', async () => {
      for (const payment_state of [{ status: 'future_status' }, undefined]) {
        const ui = setup(null, {
          initial: true,
          bootstrap: {
            site: { name: 'trial-a', plan: 'Pro', is_trial: true },
            payment_state,
          },
        })
        await ui.load()
        expect(ui.activationLocked.value).toBe(true)
        expect(ui.paymentBlockReason.value).not.toBe('')
        expect(ui.activationCheckoutUrl.value).toBe('')
      }
    })

    it('a validation refusal allows an intentional retry; another refusal holds', async () => {
      const ui = setup({
        ok: false,
        code: 'validation_error',
        error: 'Elige plan',
      })
      await ui.activatePlan()
      expect(ui.activationLocked.value).toBe(false)
      expect(ui.activationMessage.value).toMatch(/Elige plan/)
      await ui.activatePlan()
      expect(ui.calls).toHaveLength(2)
      const held = setup({ ok: false, error: 'No pudimos confirmar' })
      await held.activatePlan()
      await held.activatePlan()
      expect(held.activationLocked.value).toBe(true)
      expect(held.calls).toHaveLength(1)
    })

    it('opening the sheet reads the cards and Boat’s quote', async () => {
      const quote = { ok: true, amount_mxn: 579.84, lines: [] }
      const ui = setup(null, { quote })
      expect(await ui.openActivation()).toBe(true)
      expect(ui.activationOpen.value).toBe(true)
      expect(ui.quote.value).toEqual(quote)
      expect(ui.quoteLoading.value).toBe(false)
      expect(ui.reads.map((r) => r.method)).toEqual([
        'payment_methods',
        'activation_quote',
      ])
      const fallback = setup(null)
      await fallback.openActivation()
      expect(fallback.quote.value).toBeNull()
    })
  })

  describe('provisioning and contract holds', () => {
    it('a site being prepared shuts every payment door until Boat says otherwise', async () => {
      const ui = setup(null, {
        bootstrap: {
          site: { name: 'trial-a', status: 'Pending', is_trial: true },
          payment_state: {
            status: 'provisioning',
            authoritative: true,
            site_status: 'Pending',
            invoices: {},
          },
        },
      })
      expect(ui.isProvisioning.value).toBe(true)
      expect(ui.paymentActionsBlocked()).toBe(true)
      expect(await ui.openActivation()).toBe(false)
      expect(ui.openTopup()).toBe(false)
      expect(ui.provisioningMessage.value).toMatch(/preparing your shop/)
    })

    it('a broken preparation leads with support', () => {
      const ui = setup(null, {
        bootstrap: {
          site: { name: 'trial-a', status: 'Broken' },
          payment_state: { status: 'provisioning', site_status: 'Broken' },
        },
      })
      expect(ui.provisioningBroken.value).toBe(true)
      expect(ui.provisioningMessage.value).toMatch(/needs help from support/)
    })

    it('a failed read keeps a known hold instead of inventing one', async () => {
      const ui = setup(null, {
        bootstrap: {
          site: { name: 'trial-a' },
          payment_state: { status: 'provisioning', site_status: 'Pending' },
        },
        readReject: 'down',
      })
      await ui.load()
      expect(ui.isProvisioning.value).toBe(true)
      expect(ui.error.value).not.toBe('')
    })

    it('an invalid contract blocks payments, and an uncertain read cannot lift it', () => {
      const ui = setup(null, {
        bootstrap: {
          site: { name: 'trial-a' },
          payment_state: {
            status: 'unconfirmed',
            reason: 'invalid_payment_state',
            authoritative: false,
            invoices: {},
          },
        },
      })
      expect(ui.paymentHold.value).toBe(true)
      ui.resolvePaymentState({ status: 'ready' })
      expect(ui.invalidPaymentState.value).toBe(true)
      ui.resolvePaymentState(boatEnvelope(boatState('ready')))
      expect(ui.paymentHold.value).toBe(false)
    })
  })

  describe('polling', () => {
    it('a captured payment polls read-only until Boat settles it', async () => {
      let state = boatEnvelope(boatState('captured_unsettled'))
      const ui = setup(null, {
        bootstrap: {
          site: { name: 'trial-a', plan: 'Pro', is_trial: true },
          meters: { billing: { is_trial: true } },
          invoices: [{ name: 'INV-1', status: 'Draft' }],
          payment_state: state,
        },
        paymentState: () => state,
      })
      expect(ui.timers.size).toBe(1)
      expect(POLL_MS).toBe(5000)
      state = {
        ...boatEnvelope(boatState('active')),
        is_trial: false,
        invoices: {
          'INV-1': {
            authoritative: true,
            status: 'paid',
            invoice_status: 'Paid',
          },
        },
      }
      await ui.poll()
      expect(ui.boot.value.invoices[0].status).toBe('Paid')
      expect(ui.boot.value.site.is_trial).toBe(false)
      expect(ui.boot.value.meters.billing.is_trial).toBe(false)
      expect(ui.timers.size).toBe(0)
      expect(ui.calls).toHaveLength(0)
    })

    it('leaving the page stops the poll and a late read cannot restart it', async () => {
      const ui = setup(null, {
        bootstrap: {
          site: { name: 'trial-a' },
          payment_state: boatEnvelope(boatState('in_flight')),
        },
      })
      expect(ui.timers.size).toBe(1)
      ui.dispose()
      expect(ui.timers.size).toBe(0)
      await ui.refreshPaymentState()
      expect(ui.timers.size).toBe(0)
    })
  })

  describe('invoices and top-ups', () => {
    const unpaid = {
      site: { name: 'shop', plan: 'Pro', is_trial: false },
      invoices: [{ name: 'INV-1', status: 'Overdue' }],
      payment_state: {
        ...boatEnvelope(boatState('ready')),
        is_trial: false,
      },
    }

    it('an invoice Boat calls ready opens its checkout; paid ones never pay', async () => {
      const ui = setup(
        { checkout_url: 'https://pay.test/inv' },
        { bootstrap: unpaid },
      )
      await ui.payInvoice({ name: 'INV-1', status: 'Overdue' })
      expect(ui.calls).toEqual([
        { method: 'pay_invoice', params: { invoice: 'INV-1' } },
      ])
      expect(ui.redirects).toEqual(['https://pay.test/inv'])
      await ui.payInvoice({ name: 'INV-1', status: 'Paid' })
      expect(ui.calls).toHaveLength(1)
    })

    it('a failed invoice payment explains the recovery and blocks a second charge', async () => {
      const ui = setup(null, { bootstrap: unpaid, reject: 'down' })
      const inv = { name: 'INV-1', status: 'Overdue' }
      await ui.payInvoice(inv)
      expect(ui.invoiceErrors.value['INV-1']).toMatch(/Check status/)
      expect(ui.invoiceBlocked(inv)).toBe(true)
      expect(ui.invoicePaymentReason(inv)).toMatch(/Check status/)
    })

    it('a top-up checks its bounds, then opens the processor with the way back', async () => {
      const ui = setup({ checkout_url: 'https://pay.test/topup' })
      ui.openTopup()
      ui.setTopupAmount('10')
      await ui.topup({ min: 50, max: 1000, money: (v) => `$${v}` })
      expect(ui.topupError.value).toBe(
        'The minimum amount is $50. Correct the amount and try again.',
      )
      expect(ui.calls).toHaveLength(0)
      ui.setTopupAmount(200)
      await ui.topup({ min: 50, max: 1000 })
      expect(ui.calls).toEqual([
        { method: 'topup_checkout', params: { amount: 200, panel: 'cuenta' } },
      ])
      expect(ui.redirects).toEqual(['https://pay.test/topup'])
    })

    it('support opens a report, else Boat’s support page, else says where', () => {
      const ui = setup(null)
      ui.contactSupport()
      expect(ui.support()).toBe(1)
      const none = setup(null, { support: false })
      none.contactSupport()
      expect(none.redirects).toEqual(['https://support.test/payments'])
      const nothing = setup(null, {
        support: false,
        bootstrap: {
          site: { name: 'x' },
          payment_state: { status: 'ready', authoritative: true },
        },
      })
      nothing.contactSupport()
      expect(nothing.supportError.value).toMatch(/Report a problem/)
    })
  })

  // Facturación and Tienda through the same door: the ledger, cards, add-ons and
  // plan requests keep Mi plan's guards (nothing runs while a payment is held).
  function door(replies = {}, options = {}) {
    const calls = []
    const reads = []
    const redirects = []
    const bootstrap = {
      site: { name: 'shop', plan: 'pro', is_trial: false },
      store: { plans: [], addons: [] },
      payment_state: { ...boatEnvelope(boatState('ready')), is_trial: false },
    }
    const pagos = createPagos({
      read: async (method, params) => {
        reads.push({ method, params })
        const reply = replies[method]
        if (reply instanceof Error) throw reply
        if (typeof reply === 'function') return reply(params)
        if (reply !== undefined) return reply
        if (method === 'bootstrap') return bootstrap
        return { ok: true, cards: [] }
      },
      mutate: async (method, params) => {
        calls.push({ method, params })
        const reply = replies[method]
        if (reply instanceof Error) throw reply
        return typeof reply === 'function' ? reply(params) : reply
      },
      navigate: (url) => redirects.push(url),
      openSupport: options.openSupport || (() => true),
      timers: { set: () => 0, clear: () => {} },
      tab: options.tab,
    })
    pagos.boot.value = bootstrap
    pagos.loading.value = false
    pagos.resolvePaymentState(options.state || bootstrap.payment_state)
    return { ...pagos, calls, reads, redirects }
  }

  const refusal = (message) =>
    Object.assign(
      new Error('doco.docoutils.miplan.topup_checkout ValidationError'),
      {
        exc_type: 'ValidationError',
        messages: [message],
      },
    )

  const held = {
    status: 'provisioning',
    authoritative: true,
    site_status: 'Pending',
    invoices: {},
  }

  describe('the way back after paying', () => {
    it('a top-up names the panel only: Boat appends its own query to the path', async () => {
      const ui = door(
        { topup_checkout: { checkout_url: 'https://pay.test/t' } },
        { tab: () => 'facturacion' },
      )
      ui.setTopupAmount(500)
      await ui.topup({ min: 50, max: 1000 })
      expect(ui.calls).toEqual([
        { method: 'topup_checkout', params: { amount: 500, panel: 'cuenta' } },
      ])
      expect(ui.redirects).toEqual(['https://pay.test/t'])
    })

    it('an activation names the section the owner paid from', async () => {
      const ui = door(
        { activate_plan: { checkout_url: 'https://pay.test/a' } },
        {
          tab: () => 'tienda',
          state: {
            ...boatEnvelope(boatState('ready')),
            is_trial: true,
            next_action: 'activate',
          },
        },
      )
      await ui.activatePlan()
      expect(ui.calls[0]).toEqual({
        method: 'activate_plan',
        params: { use_saved_card: 0, panel: 'cuenta', tab: 'tienda' },
      })
    })
  })

  describe('asking support', () => {
    it('writes the request into the report when the page names it', () => {
      const seen = []
      const ui = door({}, { openSupport: (text) => seen.push(text) > 0 })
      ui.contactSupport('Quiero pasar mi plan Pro al ciclo anual.')
      ui.contactSupport()
      expect(seen).toEqual(['Quiero pasar mi plan Pro al ciclo anual.', ''])
      expect(ui.supportError.value).toBe('')
    })
  })

  describe('a top-up Boat refuses', () => {
    it('says Boat’s reason when the wallet’s service is not ready, and opens nothing', async () => {
      const ui = door({
        topup_checkout: {
          status: 'provisioning',
          reason: 'wallet_service_not_delivered',
          message: 'Tu complemento aún se está preparando.',
          checkout_url: null,
        },
      })
      ui.setTopupAmount(200)
      await ui.topup({ min: 50, max: 1000 })
      expect(ui.topupError.value).toBe(
        'Tu complemento aún se está preparando. Check the status later or ask support.',
      )
      expect(ui.redirects).toEqual([])
      // A refusal is not a payment hold: the other doors stay as Boat left them.
      expect(ui.paymentHold.value).toBe(false)
    })

    it('a refusal Boat answered reads as Boat wrote it; a lost answer sends to the movements', async () => {
      const ui = door({
        topup_checkout: refusal('El monto mínimo de recarga es $50 MXN.'),
      })
      ui.setTopupAmount(200)
      await ui.topup({ min: 1, max: 1000 })
      expect(ui.topupError.value).toBe('El monto mínimo de recarga es $50 MXN.')
      const lost = door({ topup_checkout: new Error('Failed to fetch') })
      lost.setTopupAmount(200)
      await lost.topup({ min: 1, max: 1000 })
      expect(lost.topupError.value).toMatch(/Check the wallet movements/)
    })
  })

  describe('wallet movements', () => {
    it('reads 20 at a time from the newest and stops at a short page', async () => {
      const page = (n, from) =>
        Array.from({ length: n }, (_, i) => ({ name: `T${from + i}` }))
      const ui = door({
        wallet_txns: ({ start }) => (start === 0 ? page(20, 0) : page(3, 20)),
      })
      await ui.loadTxns({ reset: true })
      expect(ui.txns.value).toHaveLength(20)
      expect(ui.txnsDone.value).toBe(false)
      await ui.loadTxns()
      expect(ui.txns.value).toHaveLength(23)
      expect(ui.txnsDone.value).toBe(true)
      expect(ui.reads.map((r) => r.params)).toEqual([
        { limit: 20, start: 0 },
        { limit: 20, start: 20 },
      ])
    })

    it('a failed read says so and keeps what was there', async () => {
      const ui = door({ wallet_txns: new Error('Failed to fetch') })
      await ui.loadTxns({ reset: true })
      expect(ui.txnsError.value).toMatch(/could not read the wallet movements/)
      expect(ui.txnsLoaded.value).toBe(false)
    })
  })

  describe('saved cards', () => {
    it('removes one card through the relay, then reads the list again', async () => {
      const ui = door({
        remove_payment_method: { ok: true, id: 'pm_1' },
        payment_methods: { ok: true, cards: [] },
      })
      expect(await ui.removeCard({ id: 'pm_1' })).toBe(true)
      expect(ui.calls).toEqual([
        { method: 'remove_payment_method', params: { source_id: 'pm_1' } },
      ])
      expect(ui.reads.map((r) => r.method)).toEqual(['payment_methods'])
      expect(ui.busy.value).toBe('')
    })

    it('Boat’s refusal stays beside the card; a held payment removes nothing', async () => {
      const ui = door({
        remove_payment_method: {
          ok: false,
          error: 'Es tu única tarjeta y tienes cargos automáticos activos.',
        },
      })
      expect(await ui.removeCard({ id: 'pm_1' })).toBe(false)
      expect(ui.cardError.value).toBe(
        'Es tu única tarjeta y tienes cargos automáticos activos.',
      )
      const hold = door({}, { state: held })
      expect(await hold.removeCard({ id: 'pm_1' })).toBe(false)
      expect(hold.calls).toEqual([])
    })
  })

  describe('add-ons and plan requests', () => {
    it('an add-on changes through the toggle relay and the account is read again', async () => {
      const ui = door({
        toggle_addon: {
          status: 'Active',
          note: 'Solicitado. Se cobrará cuando esté listo.',
        },
      })
      const out = await ui.toggleAddon(
        { service_key: 'cfdi_timbres' },
        'activate',
      )
      expect(out).toEqual({
        ok: true,
        note: 'Solicitado. Se cobrará cuando esté listo.',
      })
      expect(ui.calls).toEqual([
        {
          method: 'toggle_addon',
          params: { service_key: 'cfdi_timbres', action: 'activate' },
        },
      ])
      expect(ui.reads.at(-1)).toEqual({
        method: 'bootstrap',
        params: { require_fresh: 1 },
      })
    })

    it('several taps on one add-on change send one request', async () => {
      const ui = door({ toggle_addon: { status: 'Active' } })
      const tap = () =>
        ui.toggleAddon({ service_key: 'cfdi_timbres' }, 'activate')
      const answers = await Promise.all([tap(), tap(), tap()])
      expect(answers.map((out) => out.ok)).toEqual([true, false, false])
      expect(ui.calls).toHaveLength(1)
    })

    it('an add-on change Boat refuses is not a success, and the account is read again', async () => {
      const ui = door({
        toggle_addon: { ok: false, reason: 'changed', message: 'Ya no está.' },
      })
      expect(
        await ui.toggleAddon({ service_key: 'cfdi_timbres' }, 'retry'),
      ).toEqual({ ok: false, reason: 'changed', error: 'Ya no está.' })
      expect(ui.calls).toEqual([
        {
          method: 'toggle_addon',
          params: { service_key: 'cfdi_timbres', action: 'retry' },
        },
      ])
      expect(ui.reads.at(-1).method).toBe('bootstrap')
    })

    it('a plan change is a request; a reply with a checkout leaves for it', async () => {
      const ui = door({
        request_plan: {
          requested_plan: 'premium',
          note: 'Recibimos tu solicitud.',
        },
      })
      expect(await ui.requestPlan('premium')).toEqual({
        ok: true,
        note: 'Recibimos tu solicitud.',
      })
      expect(ui.calls).toEqual([
        { method: 'request_plan', params: { target_plan: 'premium' } },
      ])
      const pay = door({
        toggle_addon: { checkout_url: 'https://pay.test/addon' },
      })
      await pay.toggleAddon({ service_key: 'whatsapp_waba' }, 'activate')
      expect(pay.redirects).toEqual(['https://pay.test/addon'])
    })

    it('a refusal comes back as words; a held payment changes nothing', async () => {
      const ui = door({
        request_plan: refusal('Ya tienes ese plan.'),
      })
      expect(await ui.requestPlan('pro')).toEqual({
        ok: false,
        error: 'Ya tienes ese plan.',
      })
      const hold = door({}, { state: held })
      expect(await hold.toggleAddon({ service_key: 'x' }, 'activate')).toEqual({
        ok: false,
      })
      expect(await hold.requestPlan('premium')).toEqual({ ok: false })
      expect(hold.calls).toEqual([])
    })
  })

  describe('the browser’s timers', () => {
    it('a poll schedules with setTimeout called plainly, never as a method', () => {
      // A browser throws «Illegal invocation» for setTimeout called on another object.
      const spy = vi
        .spyOn(globalThis, 'setTimeout')
        .mockImplementation(function () {
          if (this && this !== globalThis)
            throw new TypeError('Illegal invocation')
          return 1
        })
      try {
        const pagos = createPagos({
          read: async () => ({}),
          mutate: async () => ({}),
        })
        pagos.loading.value = false
        expect(() =>
          pagos.resolvePaymentState(
            boatEnvelope(boatState('captured_unsettled')),
          ),
        ).not.toThrow()
        expect(spy).toHaveBeenCalledTimes(1)
        pagos.dispose()
      } finally {
        spy.mockRestore()
      }
    })
  })
})

// Mi cuenta's self-service blocks in the owner's words, module by module: a
// block shows only when Boat names its capability; Boat's refusal is said with
// its next step; apps read their state and progress; users and cajas read
// Boat's quote (its numbers, never ours) and its effective dates; a plan
// change reads today's amount, the new price and when it applies; Datos
// fiscales filters the régimenes by the RFC's persona type and the usos by the
// régimen; «Agregar tarjeta» sends Muelle the SetupIntent id alone; «Tu
// suscripción» reads Boat's dates; a receipt downloads as «Comprobante».
describe('cuentaAutoservicio', () => {
  const NOW = new Date(2026, 10, 11, 10, 0)

  beforeEach(() => {
    window.__ = (text, values) =>
      String(text).replace(/{(\d+)}/g, (m, i) => values?.[i] ?? m)
  })

  describe('capabilities and refusals', () => {
    it('a block shows only for a capability Boat names; an older Boat names none', () => {
      const data = { capabilities: ['apps', 'cancel'] }
      expect(capable(data, 'apps')).toBe(true)
      expect(capable(data, 'seats')).toBe(false)
      expect(capable({}, 'apps')).toBe(false)
      expect(capable({ capabilities: 'apps' }, 'apps')).toBe(false)
    })

    it('Boat’s refusal is its sentence and the step that resolves it', () => {
      expect(
        refusalView({
          ok: false,
          reason: 'overdue_invoice',
          message: 'Tienes un pago vencido. Págalo para cambiar tu plan.',
          next: 'pay_invoice',
        }),
      ).toEqual({
        reason: 'overdue_invoice',
        text: 'Tienes un pago vencido. Págalo para cambiar tu plan.',
        next: { act: 'pay', label: 'See invoices' },
      })
      expect(nextStep('activate_plan').act).toBe('activate')
      expect(nextStep('plan_change').act).toBe('plans')
      expect(nextStep('resume_subscription').act).toBe('resume')
      // «Desactiva 2»: no screen here turns a login or a caja off (Equipo
      // invites and sets puestos only), so the step is support, never Equipo.
      expect(nextStep('deactivate')).toEqual({
        act: 'support',
        label: 'Ask support for help',
      })
      expect(nextStep('toString')).toBe(null)
      expect(refusalView({ ok: true })).toBe(null)
      expect(refusalView({ ok: false }).text).toBe(
        'The platform did not accept the change. Try again in a moment.',
      )
      expect(seamOff({ ok: false, reason: 'disabled' })).toBe(true)
    })

    it('dates read in words; each confirm gets its own key', () => {
      expect(longDate('2026-11-30', NOW)).toBe('30 de noviembre')
      expect(longDate('2027-01-15', NOW)).toBe('15 de enero de 2027')
      expect(longDate('', NOW)).toBe('')
      expect(clientKey({ randomUUID: () => 'k-1' })).toBe('k-1')
      expect(clientKey({})).not.toBe(clientKey({}))
    })

    it('a seam travels through miplan.call; the password beside the payload', () => {
      seam('cancel_subscription', { reason: 'closing' }, { password: 'pw' })
      expect(call).toHaveBeenLastCalledWith('doco.docoutils.miplan.call', {
        method: 'cancel_subscription',
        payload: { reason: 'closing' },
        password: 'pw',
      })
      seam('my_apps')
      expect(call).toHaveBeenLastCalledWith('doco.docoutils.miplan.call', {
        method: 'my_apps',
        payload: {},
      })
    })
  })

  const MY_APPS = {
    ok: true,
    site: 'shop.example',
    unavailable_reason: null,
    apps: [
      {
        app: 'crm_inmobiliaria',
        title_es: 'Inmobiliaria',
        status: 'unavailable',
        reason_es: 'Esta aplicación aún no llega a tu servidor.',
      },
      {
        app: 'taller',
        title_es: 'Taller',
        blurb_es: 'Órdenes de reparación',
        status: 'available',
        seed_options: ['clean', 'sample'],
        can_deactivate: false,
        deactivate_note: 'Se quita del menú del Escritorio.',
      },
      {
        app: 'escaner',
        title_es: 'Escáner',
        status: 'installing',
        progress: {
          phase: 'installing',
          label_es: 'Instalando Escáner',
          step: 2,
          steps: 4,
        },
      },
      {
        app: 'hrms',
        title_es: 'RRHH',
        status: 'active',
        can_deactivate: true,
        deactivate_note:
          'Se quita del menú del Escritorio. Tus datos se quedan.',
        manual_url: 'https://wiki.muelle.test/rrhh',
      },
    ],
  }

  describe('Aplicaciones', () => {
    it('each app with its state; the unavailable ones last with Boat’s reason; no price', () => {
      const rows = appRows(MY_APPS)
      expect(rows.map((r) => [r.app, r.status, r.chip])).toEqual([
        ['taller', 'available', ''],
        ['escaner', 'installing', 'Installing'],
        ['hrms', 'active', 'Active app'],
        ['crm_inmobiliaria', 'unavailable', 'Not available'],
      ])
      expect(rows[3].reason).toBe('Esta aplicación aún no llega a tu servidor.')
      expect([rows[0].canActivate, rows[2].canDeactivate]).toEqual([true, true])
      expect(rows[2].manualUrl).toBe('https://wiki.muelle.test/rrhh')
      expect(JSON.stringify(rows)).not.toMatch(/\$|price/i)
      expect(installing(rows)).toBe(true)
      expect(rows[1].progress).toEqual({
        label: 'Instalando Escáner',
        pct: 50,
        step: 'Step 2 of 4',
      })
      expect(appProgress(null)).toBe(null)
    })

    it('«con datos de ejemplo» only when the app ships them', () => {
      expect(
        seedChoices({ seed_options: ['clean'] }).map((c) => c.value),
      ).toEqual(['clean'])
      expect(
        seedChoices({ seed_options: ['clean', 'sample'] }).map((c) => c.label),
      ).toEqual(['Empty', 'With sample data'])
    })

    it('a site that cannot turn apps on says so once, not on every row', () => {
      const own = 'En este sistema las aplicaciones las activa soporte.'
      const answer = {
        unavailable_reason: own,
        apps: [{ app: 'taller', status: 'unavailable', reason_es: own }],
      }
      expect(siteNotice(answer)).toBe(own)
      expect(appRows(answer)[0].reason).toBe('')
    })

    it('Boat’s answer to a toggle replaces that row', () => {
      const merged = mergeApp(MY_APPS, {
        ok: true,
        app: 'taller',
        status: 'installing',
      })
      expect(merged.apps.find((a) => a.app === 'taller').status).toBe(
        'installing',
      )
      expect(mergeApp(MY_APPS, { ok: false, app: { app: 'taller' } })).toBe(
        MY_APPS,
      )
    })
  })

  function seatsQuote(overrides = {}) {
    return {
      ok: true,
      changed: false,
      users: {
        included: 2,
        extra: 1,
        extra_target: 1,
        cap: 3,
        cap_target: 3,
        unit_price_mxn: 99,
        max_total: 5,
        scheduled_extra: null,
      },
      sucursales: {
        included: 1,
        extra: 0,
        extra_target: 0,
        cap: 1,
        cap_target: 1,
        unit_price_mxn: 149,
        max_total: 3,
        scheduled_extra: null,
      },
      pending: null,
      message: 'No hay cambios: ya tienes esa cantidad de usuarios y cajas.',
      ...overrides,
    }
  }

  describe('Usuarios y cajas', () => {
    it('reads Boat’s counts with a quote for no extra users', async () => {
      const quote = seatsQuote({ changed: true })
      const ask = vi.fn(async () => quote)
      expect(await readSeats(ask, {})).toEqual({ quote })
      expect(ask).toHaveBeenCalledWith('seats_quote', { extra_users: 0 })
    })

    it('while more users are active than included, Boat’s count confirms the extras', async () => {
      const refusal = {
        ok: false,
        reason: 'seats_in_use',
        message: 'Tienes 3 usuarios activos. Desactiva 1 para bajar a 2.',
        next: 'deactivate',
        deactivate: { users: 1 },
        active: 3,
      }
      const quote = seatsQuote()
      const ask = vi
        .fn()
        .mockResolvedValueOnce(refusal)
        .mockResolvedValueOnce(quote)
      const data = { meters: { seats: { max_users: 3 } } }
      expect(await readSeats(ask, data)).toEqual({ quote })
      expect(ask).toHaveBeenLastCalledWith('seats_quote', { extra_users: 1 })
      // Boat answering other extras than derived: its refusal stands.
      const wrong = vi
        .fn()
        .mockResolvedValueOnce(refusal)
        .mockResolvedValueOnce(
          seatsQuote({ users: { ...quote.users, extra: 2 } }),
        )
      expect(await readSeats(wrong, data)).toEqual({ refusal })
      const trial = {
        ok: false,
        reason: 'trial',
        message: 'Activa tu plan para agregar usuarios o cajas.',
        next: 'activate_plan',
      }
      expect(await readSeats(async () => trial, data)).toEqual({
        refusal: trial,
      })
    })

    it('a row per kind: included, extra, in use, Boat’s unit price; sin límite without a cap', () => {
      const data = { seats_local: { users_used: 3, sucursales_used: 1 } }
      const [users, cajas] = seatRows(seatsQuote(), data)
      expect([users.label, users.summary, users.used, users.price]).toEqual([
        'Users',
        'Your plan includes 2, plus 1 user extra',
        '3 in use',
        '$99.00 a month for each extra user, IVA included',
      ])
      expect([cajas.summary, cajas.planned, cajas.sold]).toEqual([
        'Your plan includes 1',
        0,
        true,
      ])
      const scheduled = seatsQuote({
        users: { ...seatsQuote().users, scheduled_extra: 0 },
        pending: { seats: { extra_users: 0, effective_date: '2026-12-01' } },
      })
      expect(seatRows(scheduled, data)[0].scheduled).toBe(
        'Goes down to 0 extra on 1 de diciembre',
      )
      const limitless = seatsQuote({
        sucursales: { ...seatsQuote().sucursales, included: 0 },
      })
      expect(seatRows(limitless, data)[1]).toMatchObject({
        limitless: true,
        summary: 'No limit on your plan',
      })
    })

    it('a quote reads Boat’s amount, its invoice and when it applies; fewer wait for the period’s end', () => {
      const up = seatQuoteView(
        {
          ok: true,
          changed: true,
          increase: ['users'],
          decrease: [],
          charge_now_mxn: 49.5,
          charge_on: 'next_invoice',
          monthly_delta_mxn: 99,
          message:
            'Agregas 1 usuario por $99.00 al mes, IVA incluido. Tu próxima factura suma $49.50 por los días que faltan de este mes.',
        },
        NOW,
      )
      expect([up.amount, up.per, up.when]).toEqual([
        '$49.50',
        'Added to your next invoice for the rest of this month, IVA included',
        ['The increase applies today.'],
      ])
      // Boat's sentence carries the monthly price; no figure of ours repeats it.
      expect(up.message).toContain('Agregas 1 usuario por $99.00 al mes')
      const down = seatQuoteView(
        {
          ok: true,
          changed: true,
          increase: [],
          decrease: ['sucursales'],
          charge_now_mxn: 0,
          monthly_delta_mxn: -149,
          decrease_effective_date: '2026-12-01',
        },
        NOW,
      )
      expect([down.amount, down.per, down.when]).toEqual([
        '$149.00',
        'less a month, IVA included',
        ['The decrease applies on 1 de diciembre, when the period ends.'],
      ])
      expect(
        seatQuoteView({ ok: true, changed: false, message: 'Igual.' }),
      ).toEqual({ changed: false, message: 'Igual.' })
      expect(changeTitle('users', 1, 2)).toBe('Add 1 user')
      expect(changeTitle('sucursales', 2, 0)).toBe('Remove 2 registers')
    })

    it('with a decrease scheduled, «+» changes that decrease; the title never says «add» for less', () => {
      // 3 extra today, down to 1 at the period's end: «+» asks for 2.
      expect(changeTitle('users', 3, 2, 1)).toBe('Go down to 2 users extra')
      expect(changeTitle('users', 3, 3, 1)).toBe(
        'Cancel the scheduled decrease',
      )
      expect(changeTitle('users', 3, 4, 1)).toBe('Add 1 user')
      expect(changeTitle('users', 3, 2, 3)).toBe('Remove 1 user')
      expect(changeTitle('users', 3, 3)).toBe('Users and registers')
    })

    it('the confirm says what Boat’s quote does, and its toast repeats the verb', () => {
      const users = (extra, target) => ({
        ...seatsQuote().users,
        extra,
        extra_target: target,
      })
      const up = seatsQuote({
        changed: true,
        users: users(1, 3),
        increase: ['users'],
        decrease: [],
      })
      expect(seatAction('users', up, NOW)).toEqual({
        label: 'Add 2 users',
        done: 'You added 2 users',
      })
      const later = seatsQuote({
        changed: true,
        users: users(3, 2),
        increase: [],
        decrease: ['users'],
        decrease_effective_date: '2026-12-01',
      })
      expect(seatAction('users', later, NOW)).toEqual({
        label: 'Schedule the decrease',
        done: 'Decrease scheduled',
      })
      const today = { ...later, decrease_effective_date: '2026-11-11' }
      expect(seatAction('users', today, NOW)).toEqual({
        label: 'Remove 1 user',
        done: 'You removed 1 user',
      })
      const undo = seatsQuote({
        changed: true,
        users: users(3, 3),
        increase: [],
        decrease: [],
      })
      expect(seatAction('users', undo, NOW)).toEqual({
        label: 'Cancel the scheduled decrease',
        done: 'Scheduled decrease cancelled',
      })
      expect(seatAction('users', seatsQuote(), NOW)).toBe(null)
      // A quote answers the target it was asked for, or it confirms nothing.
      expect(quoteFor(up, 'users', 3)).toBe(true)
      expect(quoteFor(up, 'users', 2)).toBe(false)
      expect(quoteFor(null, 'users', 3)).toBe(false)
    })
  })

  describe('Cambiar de plan', () => {
    const QUOTE = {
      ok: true,
      changed: true,
      action: 'change',
      current: { plan: 'pro', plan_name: 'Pro', cycle: 'Mensual' },
      target: { plan: 'premium', plan_name: 'Premium', cycle: 'Mensual' },
      direction: 'upgrade',
      applies: 'now',
      effective_date: '2026-11-11',
      plan_effective_date: '2026-11-11',
      cycle_effective_date: null,
      charge_now_mxn: 266.67,
      charge_on: 'next_invoice',
      new_price_mxn: 899,
      new_cycle: 'Mensual',
      installs: [],
      message:
        'Cambias a Premium desde hoy. Precio: $899.00 al mes, IVA incluido.',
    }

    it('an upgrade: today’s amount on the next invoice, the new price, today', () => {
      const view = planQuoteView(QUOTE, NOW)
      expect([view.amount, view.per, view.price, view.when, view.verb]).toEqual(
        [
          '$266.67',
          'Added to your next invoice for the rest of the period, IVA included',
          'Then $899.00 a month, IVA included',
          ['Your plan changes today.'],
          'Change plan',
        ],
      )
      // Boat's sentence repeats the figures and the date: one fact in one place.
      expect([view.message, view.notes]).toEqual(['', []])
    })

    it('a downgrade later says which plan stays until then; a plan with apps says it installs them', () => {
      const view = planQuoteView(
        {
          ...QUOTE,
          target: { plan: 'basico', plan_name: 'Básico', cycle: 'Mensual' },
          direction: 'downgrade',
          applies: 'scheduled',
          plan_effective_date: '2026-12-01',
          charge_now_mxn: 0,
          new_price_mxn: 299,
          installs: ['hrms'],
        },
        NOW,
      )
      expect([view.when, view.notes]).toEqual([
        ['Your plan changes on 1 de diciembre.'],
        [
          'Until then you keep Pro.',
          'We install the plan’s apps; it takes a few minutes.',
        ],
      ])
    })

    it('a cheaper plan or a cycle switch waits, charges nothing today and says from when', () => {
      const view = planQuoteView(
        {
          ...QUOTE,
          direction: 'cycle',
          applies: 'scheduled',
          plan_effective_date: null,
          cycle_effective_date: '2027-01-01',
          charge_now_mxn: 0,
          new_price_mxn: 4990,
          new_cycle: 'Anual',
        },
        NOW,
      )
      expect([
        view.amount,
        view.nothingToday,
        view.price,
        view.when,
        view.verb,
      ]).toEqual([
        '',
        true,
        'Then $4,990.00 a year, IVA included',
        ['Your billing cycle changes on 1 de enero de 2027.'],
        'Schedule the change',
      ])
      expect(
        planQuoteView({ ok: true, changed: false, message: 'Ya.' }).verb,
      ).toBe('')
      const cancel = planQuoteView({
        ...QUOTE,
        action: 'cancel',
        message: 'Cancelas el cambio programado; tu plan sigue igual.',
      })
      expect([cancel.verb, cancel.message]).toEqual([
        'Cancel the scheduled change',
        'Cancelas el cambio programado; tu plan sigue igual.',
      ])
      expect(planDoneText({ applies: 'scheduled' })).toBe(
        'Plan change scheduled',
      )
      expect(planDoneText({ installing: true })).toBe(
        'We are installing your new plan’s apps.',
      )
    })
  })

  const OPTIONS = {
    regimenes: [
      {
        code: '601',
        label: 'General de Ley Personas Morales',
        personas: ['moral'],
      },
      {
        code: '612',
        label: 'Personas Físicas con Actividades Empresariales',
        personas: ['fisica'],
      },
      {
        code: '626',
        label: 'Régimen Simplificado de Confianza',
        personas: ['fisica', 'moral'],
      },
    ],
    usos: [
      {
        code: 'G01',
        label: 'Adquisición de mercancías',
        regimenes: ['601', '612'],
      },
      {
        code: 'G03',
        label: 'Gastos en general',
        regimenes: ['601', '612', '626'],
      },
      { code: 'S01', label: 'Sin efectos fiscales', regimenes: ['626'] },
    ],
  }

  describe('a plan change Boat scheduled', () => {
    const PLANS = [
      { name: 'basico', display: 'Básico' },
      { name: 'pro', display: 'Pro', current: true },
    ]
    // Boat's quote for today's plan and cycle while something is scheduled.
    const undo = (item) => ({
      ok: true,
      changed: true,
      action: 'cancel',
      current: { plan: 'pro', plan_name: 'Pro', cycle: 'Mensual' },
      target: { plan: 'pro', plan_name: 'Pro', cycle: 'Mensual' },
      pending: { plan: { effective_date: '2026-12-01', ...item } },
      message: 'Cancelas el cambio programado; tu plan sigue igual.',
    })

    it('names the plan, the cycle and the day, from Boat’s pending change', () => {
      expect(
        scheduledPlanView(undo({ plan: 'basico', cycle: null }), PLANS, NOW),
      ).toMatchObject({
        text: 'You switch to Básico on 1 de diciembre.',
        plan: 'basico',
        cycle: '',
        on: '1 de diciembre',
      })
      expect(
        scheduledPlanView(undo({ plan: null, cycle: 'Anual' }), PLANS, NOW)
          .text,
      ).toBe('You pay yearly from 1 de diciembre.')
      expect(
        scheduledPlanView(undo({ plan: 'basico', cycle: 'Anual' }), PLANS, NOW)
          .text,
      ).toBe('You switch to Básico and pay yearly from 1 de diciembre.')
      // A plan no longer in the store: no key on screen.
      expect(
        scheduledPlanView(undo({ plan: 'viejo', cycle: null }), PLANS, NOW)
          .text,
      ).toBe('Your plan changes on 1 de diciembre.')
      const waits = undo({
        plan: 'basico',
        blocked: {
          reason: 'seats_in_use',
          message: 'Esperamos a que dejes 3 usuarios activos.',
        },
      })
      expect(scheduledPlanView(waits, PLANS, NOW).waits).toBe(
        'Esperamos a que dejes 3 usuarios activos.',
      )
    })

    it('nothing scheduled, a refusal or a plain quote: no line', () => {
      expect(
        scheduledPlanView(
          { ok: false, reason: 'same_plan', message: 'Ya tienes ese plan.' },
          PLANS,
        ),
      ).toBe(null)
      expect(scheduledPlanView({ ...undo({}), action: 'change' }, PLANS)).toBe(
        null,
      )
      expect(scheduledPlanView({ ...undo({}), pending: null }, PLANS)).toBe(
        null,
      )
      expect(scheduledPlanView(undo({ plan: null, cycle: null }), PLANS)).toBe(
        null,
      )
      // Boat's cancel answer: its verb and the title that goes with it.
      expect(planQuoteView(undo({ plan: 'basico' }))).toMatchObject({
        cancel: true,
        verb: 'Cancel the scheduled change',
      })
    })
  })

  describe('Datos fiscales', () => {
    it('the RFC’s length names the persona; the régimenes follow it, the usos the régimen', () => {
      expect(rfcPersona('GODE561231GR8')).toBe('fisica')
      expect(rfcPersona('ABC 010101-AB1')).toBe('moral')
      expect(rfcPersona('ABC')).toBe('')
      expect(
        regimenChoices(OPTIONS, 'GODE561231GR8').map((r) => r.value),
      ).toEqual(['612', '626'])
      expect(regimenChoices(OPTIONS, '').map((r) => r.value)).toEqual([
        '601',
        '612',
        '626',
      ])
      expect(usoChoices(OPTIONS, '626').map((u) => u.value)).toEqual([
        'G03',
        'S01',
      ])
      expect(fitUso(OPTIONS, '626', 'G01')).toBe('G03')
      expect(fitUso(OPTIONS, '612', 'G01')).toBe('G01')
    })

    it('«Listo para facturar» from Boat, else what is missing in words', () => {
      const ready = fiscalView({
        ok: true,
        fiscal_ready: true,
        can_save: true,
        profile: {
          rfc: 'GODE561231GR8',
          razon_social: 'Dulces Godínez',
          regimen: '612',
          cp: '82000',
          uso_cfdi: 'G03',
        },
        options: OPTIONS,
      })
      expect(ready.status).toEqual({ ready: true, text: 'Ready to invoice' })
      expect(ready.rows.map((r) => r.value)).toEqual([
        'GODE561231GR8',
        'Dulces Godínez',
        'Personas Físicas con Actividades Empresariales',
        '82000',
        'Gastos en general',
      ])
      const partial = fiscalView({
        ok: true,
        fiscal_ready: false,
        profile: {
          rfc: 'GODE561231GR8',
          razon_social: 'Dulces',
          regimen: '',
          cp: '',
          uso_cfdi: 'G03',
        },
        options: OPTIONS,
      })
      expect(partial.status.text).toBe('Missing: tax regime, postal code.')
      const empty = fiscalView({
        ok: true,
        fiscal_ready: false,
        profile: {},
        options: OPTIONS,
      })
      expect([empty.empty, empty.status.text]).toEqual([
        true,
        'Add your tax details so we can issue your CFDI.',
      ])
      expect(
        fiscalView({ ok: true, can_save: false, profile: {} }).canSave,
      ).toBe(false)
    })

    it('the form says what it lacks; replacing an RFC on file asks for the password', () => {
      expect(
        formGap({
          rfc: '',
          razon_social: '',
          regimen: '',
          cp: '',
          uso_cfdi: 'G03',
        }),
      ).toBe('Fill in RFC, business name, tax regime, postal code.')
      expect(
        formGap({
          rfc: 'ABC',
          razon_social: 'X',
          regimen: '601',
          cp: '82000',
          uso_cfdi: 'G03',
        }),
      ).toBe('The RFC has 13 characters for a person or 12 for a company.')
      expect(
        formGap({
          rfc: 'GODE561231GR8',
          razon_social: 'X',
          regimen: '612',
          cp: '820',
          uso_cfdi: 'G03',
        }),
      ).toBe('The postal code has five digits.')
      expect(replacesRfc('', 'GODE561231GR8')).toBe(false)
      expect(replacesRfc('GODE561231GR8', 'gode-561231-gr8')).toBe(false)
      expect(replacesRfc('GODE561231GR8', 'XAXX010101000')).toBe(true)
      expect(
        savePayload({
          rfc: ' gode 561231gr8 ',
          razon_social: ' Dulces ',
          regimen: '612',
          cp: '82000 ',
          uso_cfdi: 'G03',
        }),
      ).toEqual({
        rfc: 'GODE561231GR8',
        razon_social: 'Dulces',
        regimen: '612',
        cp: '82000',
        uso_cfdi: 'G03',
      })
    })
  })

  describe('Tu suscripción', () => {
    const ON = { capabilities: ['cancel'], site: { is_trial: 0 } }

    it('only with the capability and never on a trial', () => {
      expect(subscriptionView({ site: { is_trial: 0 } })).toBe(null)
      expect(
        subscriptionView({
          capabilities: ['cancel'],
          meters: { billing: { is_trial: true } },
        }),
      ).toBe(null)
      expect(subscriptionView(ON, NOW)).toMatchObject({
        state: 'active',
        title: 'Your subscription',
        canCancel: true,
      })
    })

    it('a recorded cancel says when it ends and offers «Reanudar» while Boat allows it', () => {
      const view = subscriptionView(
        {
          ...ON,
          cancel: {
            state: 'scheduled',
            cancel_at: '2026-11-30',
            service_until: '2026-11-30',
            export_until: '2026-12-30',
            can_resume: true,
          },
        },
        NOW,
      )
      expect([view.title, view.lines, view.canResume]).toEqual([
        'Your subscription ends on 30 de noviembre',
        [
          'Until then everything keeps working, and nothing is charged afterwards.',
          'You can ask for a copy of your data until 30 de diciembre.',
        ],
        true,
      ])
      const ended = subscriptionView(
        { ...ON, cancel: { state: 'ended', service_until: '2026-10-31' } },
        NOW,
      )
      expect([ended.title, ended.canResume, ended.canCancel]).toEqual([
        'Your subscription ended on 31 de octubre',
        false,
        false,
      ])
    })

    it('the quote’s dates, what stays owed and Boat’s reasons', () => {
      const view = cancelQuoteView(
        {
          ok: true,
          state: 'active',
          service_until: '2026-11-30',
          export_until: '2026-12-30',
          archive_on: '2026-12-31',
          delete_after: '2027-12-31',
          ends_now: false,
          unpaid_invoice: { amount_mxn: 499, count: 1 },
          pending: { seats: { extra_users: 0 } },
          reasons: [
            { value: 'expensive', label: 'Es muy caro' },
            { value: 'closing', label: 'Cierro o vendo el negocio' },
          ],
        },
        NOW,
      )
      expect(view.rows.map((r) => [r.key, r.value])).toEqual([
        ['service', '30 de noviembre'],
        ['export', '30 de diciembre'],
        ['archive', '31 de diciembre'],
        // Archiving deletes nothing: how long Boat keeps the data, in its words.
        ['keep', '31 de diciembre de 2027'],
      ])
      expect(view.rows.at(-1).label).toBe('We keep your information until')
      expect(view.lines).toEqual([
        'You have $499.00 to pay; it stays owed even if you cancel.',
        'The changes you had scheduled to your plan are cancelled too.',
      ])
      expect(view.reasons.map((r) => r.label)).toEqual([
        'Es muy caro',
        'Cierro o vendo el negocio',
      ])
      expect(
        cancelQuoteView({ ok: true, state: 'scheduled', message: 'Ya.' }),
      ).toEqual({ recorded: true, message: 'Ya.' })
      expect(cancelQuoteView({ ok: false, reason: 'trial' })).toBe(null)
    })

    it('a retention line never blocks; the button says what is missing', () => {
      expect(retentionLine('expensive', { planChange: true })).toMatchObject({
        act: 'plans',
      })
      expect(retentionLine('expensive')).toBe(null)
      expect(retentionLine('missing_feature').act).toBe('')
      expect(retentionLine('closing')).toBe(null)
      expect(cancelGap({ reason: '', password: '' })).toBe(
        'Choose a reason and type your password to confirm.',
      )
      expect(cancelGap({ reason: 'closing', password: '' })).toBe(
        'Type your password to confirm.',
      )
      expect(cancelGap({ reason: 'closing', password: 'x' })).toBe('')
    })
  })

  describe('Agregar tarjeta', () => {
    it('the field opens only with Boat’s client secret and publishable key', () => {
      expect(
        setupReady({
          ok: true,
          mode: 'stripe',
          client_secret: 'seti_1_secret_2',
          publishable_key: 'pk_test_1',
        }),
      ).toBe(true)
      expect(setupReady({ ok: true, client_secret: 'seti_1_secret_2' })).toBe(
        false,
      )
      expect(
        setupRefusal({
          ok: false,
          reason: 'rail_unsupported',
          message: 'Por ahora no puedes agregar tu tarjeta desde el panel.',
        }),
      ).toBe('Por ahora no puedes agregar tu tarjeta desde el panel.')
      expect(setupRefusal({})).toMatch(/not available right now/)
    })

    it('a bank’s check, a late confirm and a timeout each read as what they are', async () => {
      const intent = (status) => ({ id: 'seti_ABC123', status })
      expect(setupOutcome({ setupIntent: intent('succeeded') })).toEqual({
        kind: 'confirmed',
        id: 'seti_ABC123',
      })
      // 3-D Secure: handleActions false hands it back instead of opening it.
      expect(setupOutcome({ setupIntent: intent('requires_action') })).toEqual({
        kind: 'challenge',
      })
      expect(
        setupOutcome({ error: { message: 'Tu tarjeta fue rechazada.' } }),
      ).toEqual({ kind: 'error', message: 'Tu tarjeta fue rechazada.' })
      // Confirmed by an earlier answer that came late: Stripe says so in an error.
      expect(
        setupOutcome({
          error: {
            code: 'setup_intent_unexpected_state',
            setup_intent: intent('succeeded'),
          },
        }),
      ).toEqual({ kind: 'confirmed', id: 'seti_ABC123' })
      expect(
        setupOutcome({ setupIntent: intent('requires_payment_method') }),
      ).toEqual({ kind: 'unconfirmed' })
      expect(setupOutcome({ timedOut: true })).toEqual({ kind: 'timeout' })
      const timers = []
      const never = withTimeout(new Promise(() => {}), 45000, {
        set: (fn, ms) => timers.push([fn, ms]),
        clear: () => {},
      })
      expect(timers[0][1]).toBe(45000)
      timers[0][0]()
      expect(await never).toEqual({ timedOut: true })
      expect(await withTimeout(Promise.resolve('listo'), 10)).toBe('listo')
      // The bank's window opens only once the sheet has left the page.
      const sheet = document.createElement('div')
      document.body.appendChild(sheet)
      let left = false
      const gone = whenGone(sheet, 1000, 5).then(() => (left = true))
      await new Promise((resolve) => setTimeout(resolve, 20))
      expect(left).toBe(false)
      sheet.remove()
      await gone
      expect(left).toBe(true)
    })

    it('Muelle receives the SetupIntent id, never its secret', () => {
      expect(setupIntentId({ setupIntent: { id: 'seti_123' } })).toBe(
        'seti_123',
      )
      expect(setupIntentId({ setupIntent: { id: 'seti_1_secret_2' } })).toBe('')
      expect(setupIntentId({})).toBe('')
    })

    it('Stripe.js loads from js.stripe.com once, on demand', async () => {
      const appended = []
      const win = {}
      const doc = {
        createElement: () => {
          const listeners = {}
          return {
            addEventListener: (type, fn) => (listeners[type] = fn),
            remove: vi.fn(),
            fire: (type) => listeners[type](),
          }
        },
        head: { appendChild: (el) => appended.push(el) },
      }
      const first = loadStripe({ doc, win })
      const again = loadStripe({ doc, win })
      expect(again).toBe(first)
      expect(appended).toHaveLength(1)
      expect(appended[0].src).toBe(STRIPE_JS)
      win.Stripe = function Stripe() {}
      appended[0].fire('load')
      await expect(first).resolves.toBe(win.Stripe)
      // Already on the page: nothing is injected.
      await expect(loadStripe({ doc, win })).resolves.toBe(win.Stripe)
      expect(appended).toHaveLength(1)
    })
  })

  describe('Comprobante', () => {
    it('a paid top-up offers its receipt; a debit does not', () => {
      const rows = txnRows([
        { name: 'TX1', txn_type: 'Top-up', amount_mxn: 500 },
        { name: 'TX2', txn_type: 'Debit', amount_mxn: -3 },
      ])
      expect(rows.map((r) => r.paidTopup)).toEqual([true, false])
    })

    it('downloads the PDF as «Comprobante», never «factura»; a refusal says Boat’s words', async () => {
      const save = vi.fn()
      const fetcher = vi.fn(async () => ({
        ok: true,
        headers: { get: () => 'application/pdf' },
        blob: async () => new Blob(['%PDF']),
      }))
      expect(
        await downloadReceipt(
          { type: 'invoice', name: 'INV-09' },
          { fetcher, save },
        ),
      ).toBe('')
      expect(fetcher.mock.calls[0][0]).toBe(receiptPath('invoice', 'INV-09'))
      expect(receiptPath('topup', 'TX 1')).toBe(
        '/api/method/doco.docoutils.miplan.download_receipt?txn=TX+1',
      )
      expect(save.mock.calls[0][1]).toBe('Comprobante-INV-09.pdf')
      const refused = vi.fn(async () => ({
        ok: false,
        headers: { get: () => 'application/json' },
        json: async () => ({
          _server_messages: JSON.stringify([
            JSON.stringify({
              message: 'Comprobante no encontrado para este sitio.',
            }),
          ]),
        }),
      }))
      expect(
        await downloadReceipt(
          { type: 'topup', name: 'TX1' },
          { fetcher: refused, save },
        ),
      ).toBe('Comprobante no encontrado para este sitio.')
    })
  })
})

// Mi cuenta adds no money endpoint, checked by reading the source. Every call it
// makes is one of doco's Mi plan relays as develop had them when the lane began
// (doco 9318c0b, docoutils/miplan.py) plus the read-only activation_quote, or
// one of the self-service seams doco's miplan.call allowlists, or doco's
// password reset link (no seam), each shown only where Boat names it in
// bootstrap's capabilities; only components/cuenta/api.js names the relay
// module, and crm's Python reaches no platform seam of its own. doco pins the
// relays themselves in tests/test_cuenta_money_seams.py. «Exportar mis datos» is
// doco's own data_export (no platform seam, no money): its three methods, named
// in api.js alone.
describe('cuentaRelays', () => {
  const here = dirname(fileURLToPath(import.meta.url))

  const SRC = resolve(here, '../../src')

  const APP = resolve(here, '../../../crm')

  const BASE_RELAYS = new Set([
    'payment_state',
    'bootstrap',
    'wallet_txns',
    'topup_checkout',
    'toggle_addon',
    'pay_invoice',
    'request_plan',
    'activate_plan',
    'payment_methods',
    'start_card_setup',
    'replace_payment_method',
    'remove_payment_method',
    'download_invoice_cfdi',
    'download_topup_cfdi',
  ])

  const BASE_WRITES = new Set([
    'topup_checkout',
    'toggle_addon',
    'pay_invoice',
    'request_plan',
    'activate_plan',
    'start_card_setup',
    'replace_payment_method',
    'remove_payment_method',
    'stamp_pack_buy',
  ])

  const ADDED_READS = new Set(['activation_quote'])

  // Not a relay: the password step-up's way on, Frappe's own reset link mailed to
  // the session user (doco miplan.password_reset, POST); it reaches no Boat seam.
  const ACCOUNT_HELP = new Set(['password_reset'])

  // doco miplan.RELAYED, the seams `call` relays (download_receipt downloads on its own).
  const SELF_SERVICE = new Set([
    'my_apps',
    'activate_app',
    'deactivate_app',
    'seats_quote',
    'set_seats',
    'plan_change_quote',
    'change_plan',
    'billing_profile',
    'set_billing_profile',
    'confirm_card_setup',
    'cancel_quote',
    'cancel_subscription',
    'resume_subscription',
    // Tienda's «Reanudar»: an add-on turned off that still runs through the month it paid.
    'resume_addon',
    'my_incidents',
    // Reads: one invoice in detail and the account's «Historial».
    'invoice_detail',
    'my_history',
    // «Facturar este pago» in an invoice's detail: Boat queues the CFDI; no money moves.
    'request_payment_cfdi',
    // A read: «Salud de tu sistema» in Resumen.
    'site_health',
    // «Contactos»: who else receives Muelle's emails, each new address verified by a code.
    'contacts_get',
    'contacts_add',
    'contacts_verify',
    'contacts_remove',
    'contacts_toggle',
    // «Almacenamiento»: Boat's space and its price, then the purchase or reduction.
    'storage_quote',
    'set_storage',
    // A read: one top-up's state for «Recarga acreditada» after paying it.
    'topup_state',
    // CFDI's «Cambiar paquete»: a read of Boat's packages and quote; the change is
    // toggle_addon, a base write.
    'stamp_package_quote',
    // CFDI prepaid 1-year stamp packs: live quote before stamp_pack_buy.
    'stamp_pack_quote',
    // «Dirección de tu tienda»: the address and its state, a name's check, then connecting it.
    'storefront_address_state',
    'storefront_address_check',
    'storefront_address_connect',
    // «Enciende tu tienda»: the store's name buyers see (Boat's branding).
    'storefront_shop_name',
    // «Respaldos»: a read of the site's copies, then one copy's 5-minute link after
    // the password (doco's step-up); no money moves.
    'my_backups',
    'download_backup',
  ])

  function walk(dir, keep) {
    const out = []
    for (const name of readdirSync(dir)) {
      const path = resolve(dir, name)
      if (statSync(path).isDirectory()) {
        if (!['node_modules', 'locale', 'public', 'tests'].includes(name))
          out.push(...walk(path, keep))
      } else if (keep(name)) out.push(path)
    }
    return out
  }

  const sources = walk(SRC, (name) => /\.(vue|[cm]?js|ts)$/.test(name))

  const cuentaFiles = sources.filter((path) =>
    /components\/cuenta\/|pages\/Cuenta\.vue$/.test(path),
  )

  const calls = (pattern) =>
    new Set(
      cuentaFiles.flatMap((path) =>
        [...readFileSync(path, 'utf8').matchAll(pattern)].map((m) => m[1]),
      ),
    )

  describe('Mi cuenta reaches the plan only through Mi plan’s relays', () => {
    it('one module names the relay module', () => {
      // A string that names it, not a comment that mentions it.
      const naming = sources
        .filter((path) =>
          /['"`]\/?(api\/method\/)?doco\.docoutils\.miplan/.test(
            readFileSync(path, 'utf8'),
          ),
        )
        .map((path) => relative(SRC, path))
      expect(naming).toEqual(['components/cuenta/api.js'])
    })

    it('every read is a base relay or an added read', () => {
      const reads = calls(/\bread\(\s*'(\w+)'/g)
      expect(reads.size).toBeGreaterThan(0)
      for (const name of reads)
        expect(BASE_RELAYS.has(name) || ADDED_READS.has(name), name).toBe(true)
    })

    it('every write is one Mi plan already had, or the reset link', () => {
      const writes = calls(/\bmutate\(\s*'(\w+)'/g)
      expect([...writes].sort()).toEqual(
        [
          'activate_plan',
          'password_reset',
          'pay_invoice',
          'remove_payment_method',
          'request_plan',
          'stamp_pack_buy',
          'start_card_setup',
          'toggle_addon',
          'topup_checkout',
        ].sort(),
      )
      for (const name of writes)
        expect(BASE_WRITES.has(name) || ACCOUNT_HELP.has(name), name).toBe(true)
    })

    it('every self-service seam goes through miplan.call and its table', () => {
      const seams = calls(/\bseam\(\s*'(\w+)'/g)
      expect([...seams].sort()).toEqual([...SELF_SERVICE].sort())
      // `call` is the one relay a seam reaches; the payload never names it.
      const api = readFileSync(resolve(SRC, 'components/cuenta/api.js'), 'utf8')
      expect(api).toMatch(/call\(RELAY \+ 'call', params\)/)
    })

    it('downloads use the existing CFDI relays and the receipt relay', () => {
      const api = readFileSync(resolve(SRC, 'components/cuenta/api.js'), 'utf8')
      const named = new Set(
        [...api.matchAll(/(download_\w+)/g)].map((m) => m[1]),
      )
      expect([...named].sort()).toEqual([
        'download_invoice_cfdi',
        'download_receipt',
        'download_topup_cfdi',
      ])
    })

    it('the data export is doco’s data_export, its three methods, named in api.js alone', () => {
      const naming = sources
        .filter((path) =>
          /doco\.docoutils\.data_export/.test(readFileSync(path, 'utf8')),
        )
        .map((path) => relative(SRC, path))
      expect(naming).toEqual(['components/cuenta/api.js'])
      const api = readFileSync(resolve(SRC, 'components/cuenta/api.js'), 'utf8')
      const named = new Set(
        [
          ...api.matchAll(
            /EXPORT \+ '(\w+)'|\$\{EXPORT\}(\w+)|data_export\.(\w+)/g,
          ),
        ].map((m) => m[1] || m[2] || m[3]),
      )
      expect([...named].sort()).toEqual([
        'download',
        'export_status',
        'request_export',
      ])
      // The status is a read: GET, as doco whitelists it.
      expect(api).toMatch(
        /frappeRequest\(\{ url: EXPORT \+ 'export_status', method: 'GET' \}\)/,
      )
    })

    it('«Enciende tu tienda» is doco’s storefront_readiness, its two methods, named in api.js alone', () => {
      const naming = sources
        .filter((path) =>
          /doco\.docoutils\.storefront_readiness/.test(
            readFileSync(path, 'utf8'),
          ),
        )
        .map((path) => relative(SRC, path))
      expect(naming).toEqual(['components/cuenta/api.js'])
      const api = readFileSync(resolve(SRC, 'components/cuenta/api.js'), 'utf8')
      const named = new Set(
        [...api.matchAll(/STORE \+ '(\w+)'/g)].map((m) => m[1]),
      )
      expect([...named].sort()).toEqual(['readiness', 'turn_on'])
    })

    it('crm’s Python whitelists nothing for the account and calls no platform seam', () => {
      const python = walk(APP, (name) => name.endsWith('.py')).filter(
        (path) => !/\/tests\/|\/test_[^/]*$/.test(path),
      )
      for (const path of python) {
        const text = readFileSync(path, 'utf8')
        expect(
          /_seam_call\(|_relay\(|tenant_portal|pay_link\./.test(text),
          path,
        ).toBe(false)
      }
      for (const name of ['api/cuenta.py', 'cuenta_routes.py']) {
        const text = readFileSync(resolve(APP, name), 'utf8')
        expect(text.includes('frappe.whitelist'), name).toBe(false)
        expect(/^\s*import requests|^\s*from requests/m.test(text), name).toBe(
          false,
        )
      }
    })
  })
})
